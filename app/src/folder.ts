import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import type { Project } from './settings';
import { ReaderPool, unconfirmed } from './reader-pool';
import { decodeEntry, openSearch, type Entry } from './search-reader';

type Page = { parent: string; remaining: Entry[]; expires: number; timer: NodeJS.Timeout };
const root: Entry = { relative: '', ids: [], type: 'd' };
const stale = '項目が失効しました。再取得してください。';
const requireCurrent = (valid: boolean) => { if (!valid) throw new Error(stale); };
function summarize(paths: string[]) {
  const more = paths.length > 3 ? ' ほか ' + (paths.length - 3) + ' 件' : '';
  return paths.slice(0, 3).join('、') + more;
}

export class Folder {
  private items = new Map<string, Entry>([['', root]]);
  private pages = new Map<string, Page>();
  private pending = new Map<string, AbortController>();
  private search?: AbortController;
  private results = new Map<string, Entry>();
  constructor(readonly project: Project, private readers = new ReaderPool()) {}

  dispose() {
    this.invalidate('');
    this.items.clear();
  }

  private dropPage(key: string) {
    const page = this.pages.get(key);
    if (page) clearTimeout(page.timer);
    this.pages.delete(key);
  }

  private invalidate(relative: string) {
    const below = (name: string) => !relative || name.startsWith(relative + '\\');
    for (const [key, entry] of this.items) {
      if (entry.relative === relative || below(entry.relative)) {
        this.pending.get(key)?.abort();
        this.pending.delete(key);
        if (entry.relative !== relative) this.items.delete(key);
      }
    }
    for (const [key, page] of this.pages) {
      const parent = this.items.get(page.parent);
      if (!parent || parent.relative === relative || page.expires <= Date.now()) this.dropPage(key);
    }
    if (!relative) this.cancel();
  }

  private async run(entry: Entry, operation: string, signal: AbortSignal): Promise<Buffer> {
    if (!this.project.identity || !/^[A-Z]:\\/.test(this.project.path)) throw new Error('閲覧にはローカル NTFS の登録先を再指定してください。');
    let result: Buffer | undefined;
    let failure: number | string | null | undefined;
    const reader = await this.readers.start(false, signal, () =>
      execFile(join(__dirname, 'FolderReader.exe'),
        [operation, this.project.path, this.project.identity!, entry.relative, entry.ids.join(',')],
        { windowsHide: true, encoding: 'buffer', maxBuffer: 16 << 20 },
        (err, data) => {
          if (err) failure = err.code;
          else result = data;
        }));
    const timer = setTimeout(reader.stop, 5000);
    const confirmed = await reader.closed;
    clearTimeout(timer);
    if (!confirmed) throw new Error(unconfirmed);
    requireCurrent(!signal.aborted);
    if (!result) throw new Error(failure === 2 ? '項目が消失しました。' : failure === 5 ? 'アクセス権限がありません。'
      : '安全に取得できません。再解析ポイント、登録先の変更、使用中、上限超過などを確認してください。');
    return result;
  }

  private async children(parent: Entry, signal: AbortSignal) {
    const raw = await this.run(parent, 'list', signal);
    return raw.toString('latin1').split(/\r?\n/).filter(Boolean).map(line => decodeEntry(parent, line));
  }

  async list(id: string, cursor?: string) {
    const entry = this.items.get(id);
    if (entry?.type !== 'd') throw new Error(stale);
    let items: Entry[];
    if (cursor) {
      const page = this.pages.get(cursor);
      if (!page || page.parent !== id || page.expires <= Date.now()) throw new Error(stale);
      this.dropPage(cursor);
      items = page.remaining;
    } else {
      this.invalidate(entry.relative);
      const controller = new AbortController();
      this.pending.set(id, controller);
      try {
        items = await this.children(entry, controller.signal);
        requireCurrent(this.pending.get(id) === controller && this.items.get(id) === entry);
      } finally { if (this.pending.get(id) === controller) this.pending.delete(id); }
    }
    if (this.items.size > 50000) throw new Error('展開上限です。ルートを更新してください。');
    const rows = items.splice(0, 200).map(item => {
      const key = randomUUID();
      this.items.set(key, item);
      return { id: key, relative: item.relative, type: item.type };
    });
    const next = items.length ? randomUUID() : undefined;
    if (next) {
      let retained = items.length;
      for (const page of this.pages.values()) retained += page.remaining.length;
      while (this.pages.size >= 16 || retained > 50000) {
        const oldest = this.pages.keys().next().value!;
        retained -= this.pages.get(oldest)!.remaining.length;
        this.dropPage(oldest);
      }
      const timer = setTimeout(() => this.dropPage(next), 120000).unref();
      this.pages.set(next, { parent: id, remaining: items, expires: Date.now() + 120000, timer });
    }
    return { rows, next };
  }

  async verify(id: string, read = false, result = false) {
    const source = result ? this.results : this.items;
    const entry = source.get(id);
    if (!entry || !id || entry.type === 'x' || (read && entry.type !== 'f')) throw new Error(stale);
    this.pending.get(id)?.abort();
    const controller = new AbortController();
    this.pending.set(id, controller);
    try {
      const bytes = await this.run(entry, read ? 'read' : entry.type === 'f' ? 'file' : 'directory', controller.signal);
      requireCurrent(source.get(id) === entry && !controller.signal.aborted);
      if (!read) return entry.relative;
      if (bytes.length > 1048576) throw new Error('1 MiB を超えるため表示できません。');
      if (bytes.includes(0)) throw new Error('NUL を含むためテキストとして表示できません。');
      try { return new TextDecoder('utf-8', { fatal: true }).decode(bytes); }
      catch { throw new Error('UTF-8 として表示できません。'); }
    } finally { if (this.pending.get(id) === controller) this.pending.delete(id); }
  }

  cancel() {
    this.search?.abort();
    this.search = undefined;
    for (const id of this.results.keys()) this.pending.get(id)?.abort();
    this.results.clear();
  }

  async find(query: string) {
    this.cancel();
    if (!query.trim() || query.length > 128) throw new Error('検索語は1〜128文字で入力してください。');
    if (!this.project.identity || !/^[A-Z]:\\/.test(this.project.path)) throw new Error('閲覧にはローカル NTFS の登録先を再指定してください。');
    const controller = this.search = new AbortController();
    const { signal } = controller;
    const deadline = performance.now() + 10000;
    const timer = setTimeout(() => controller.abort(), 10000);
    const queue = [root];
    const found: Entry[] = [];
    const omitted: string[] = [];
    const denied: string[] = [];
    const excluded: string[] = [];
    let reader: Awaited<ReturnType<typeof openSearch>> | undefined;
    let restarted = false, count = 0, dirs = 0, reason = '';
    const expired = () => signal.aborted || performance.now() >= deadline;
    try {
      outer: while (queue.length && dirs++ < 100 && !expired()) {
        try { reader ??= await openSearch(this.readers, this.project, signal); }
        catch {
          reason = '検索プロセスを開始できませんでした。';
          break;
        }
        const parent = queue.shift()!;
        const entries = await reader.list(parent);
        if (entries === 'denied') {
          denied.push(parent.relative || 'ルート');
          continue;
        }
        if (expired() || !Array.isArray(entries)) {
          omitted.push(parent.relative || 'ルート');
          if (expired()) break;
          if (entries === 'skipped') continue;
          const confirmed = await reader.close();
          reader = undefined;
          if (!confirmed) { reason = unconfirmed; break; }
          // Never replay a failed directory or reset the search budgets.
          if (entries !== 'interrupted' || restarted || !queue.length || dirs >= 100) {
            reason = '列挙に失敗したため検索を打ち切りました。';
            break;
          }
          restarted = true;
          continue;
        }
        for (const item of entries) {
          if (++count > 10000 || found.length >= 200) {
            omitted.push((parent.relative || 'ルート') + ' の残り');
            reason = '件数上限に達しました。';
            break outer;
          }
          const name = item.relative.split('\\').pop()!;
          if (item.type === 'x') excluded.push(item.relative);
          else if (item.type === 'd') {
            if (item.ids.length >= 32 || ['.git', 'node_modules'].includes(name.toLowerCase())) excluded.push(item.relative);
            else queue.push(item);
          } else if (name.toLowerCase().includes(query.toLowerCase())) {
            found.push(item);
          }
        }
      }
      if (expired()) reason = '制限時間に達しました。';
      else if (queue.length && !reason) reason = '階層の走査上限に達しました。';
    } finally {
      if (reader && !await reader.close()) reason = unconfirmed;
      clearTimeout(timer);
    }
    if (this.search !== controller) return { matches: [], partial: true };
    const matches = found.map(item => {
      const id = randomUUID();
      this.results.set(id, item);
      return { id, relative: item.relative };
    });
    for (const item of queue) omitted.push(item.relative || 'ルート');
    const notice = [
      reason,
      denied.length ? '未検索（アクセス権限不足） ' + summarize(denied) : '',
      omitted.length ? '未検索（取得不可・打ち切り） ' + summarize(omitted) : '',
      excluded.length ? '未検索（対象外・深さ上限） ' + summarize(excluded) : ''
    ].filter(Boolean).join('　');
    return { matches, partial: !!notice, notice };
  }
}
