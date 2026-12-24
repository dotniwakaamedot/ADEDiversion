import { promises as fs } from 'node:fs';
import * as path from 'node:path';
import { randomUUID } from 'node:crypto';

export type Selection =
  | { status: 'empty' }
  | { status: 'valid'; path: string; projectId?: string }
  | { status: 'invalid'; path?: string; message: string }
  | { status: 'error'; message: string };

const VALIDATION_TIMEOUT_MS = 5000;

export async function validateDirectory(value: unknown, timeoutMs = VALIDATION_TIMEOUT_MS, outerDeadline = Infinity, signal?: AbortSignal): Promise<Selection> {
  if (typeof value !== 'string' || !path.isAbsolute(value) || value.includes('\0')) {
    return { status: 'invalid', message: '絶対パスのフォルダーを選択してください。' };
  }
  let expired = false;
  const deadlineAt = Math.min(performance.now() + timeoutMs, outerDeadline);
  let timer: ReturnType<typeof setTimeout> | undefined;
  const work = (async (): Promise<Selection> => {
    try {
      if (performance.now() >= deadlineAt) return { status: 'invalid', path: value, message: 'フォルダーの確認がタイムアウトしました。' };
      const info = await fs.stat(value);
      if (expired || signal?.aborted || performance.now() >= deadlineAt) return { status: 'invalid', path: value, message: 'フォルダーの確認がタイムアウトしました。' };
      if (!info.isDirectory()) return { status: 'invalid', path: value, message: '選択された場所はフォルダーではありません。' };
      // Opening a directory checks access and may initiate OS-level enumeration.
      // A handle that arrives after the deadline still needs to be closed.
      const directory = await fs.opendir(value);
      await directory.close();
      if (expired || signal?.aborted || performance.now() >= deadlineAt) return { status: 'invalid', path: value, message: 'フォルダーの確認がタイムアウトしました。' };
      return { status: 'valid', path: path.normalize(value) };
    } catch {
      return { status: 'invalid', path: value, message: 'フォルダーが存在しないか、アクセスできません。' };
    }
  })();
  const deadline = new Promise<Selection>(resolve => {
    timer = setTimeout(() => {
      expired = true;
      resolve({ status: 'invalid', path: value, message: 'フォルダーの確認がタイムアウトしました。' });
    }, Math.max(0, deadlineAt - performance.now()));
  });
  try { return await Promise.race([work, deadline]); }
  finally { if (timer !== undefined) clearTimeout(timer); }
}

export type Project = { id: string; path: string; name?: string; identity?: string };
export type Registry = { version: 2; projects: Project[]; activeProjectId: string | null };

function validPath(value: unknown): value is string {
  return typeof value === 'string' && path.isAbsolute(value) && !value.includes('\0')
    && (process.platform !== 'win32' || /^(?:[a-z]:|[\\/])[\\/]/i.test(value));
}

function parseRegistry(raw: string, legacyId: string): { state: Registry; legacy?: string } {
  const value = JSON.parse(raw);
  if (!value || typeof value !== 'object') throw new Error('Invalid settings');
  if (!('version' in value) && Object.keys(value).length === 1 && validPath(value.lastDirectory)) {
    return { state: { version: 2, projects: [{ id: legacyId, path: path.normalize(value.lastDirectory) }], activeProjectId: legacyId }, legacy: raw };
  }
  if (value.version !== 2 || !Array.isArray(value.projects)) throw new Error('Unsupported settings');
  const ids = new Set<string>();
  const paths = new Set<string>();
  const projects: Project[] = value.projects.map((p: Project) => {
    if (!p || typeof p.id !== 'string' || !p.id.trim() || ids.has(p.id) || !validPath(p.path)
      || (p.name !== undefined && typeof p.name !== 'string')) throw new Error('Invalid project');
    const directory = path.normalize(p.path);
    if (paths.has(directory)) throw new Error('Duplicate path');
    paths.add(directory);
    ids.add(p.id);
    if (p.identity !== undefined && (typeof p.identity !== 'string' || !/^\d+:\d+$/.test(p.identity))) throw new Error('Invalid identity');
    return { id: p.id, path: directory, name: p.name, identity: p.identity };
  });
  if (value.activeProjectId !== null && !ids.has(value.activeProjectId)) throw new Error('Unknown project');
  return { state: { version: 2, projects, activeProjectId: value.activeProjectId } };
}

async function identity(directory: string) {
  const stat = await fs.stat(directory, { bigint: true });
  return stat.ino ? stat.dev + ':' + stat.ino : await fs.realpath(directory);
}

export class Settings {
  private readonly legacyId = randomUUID();
  private pending = Promise.resolve();
  constructor(private readonly filename: string, private readonly validationTimeoutMs = VALIDATION_TIMEOUT_MS) {}

  private async read(): Promise<{ state: Registry; legacy?: string }> {
    let raw: string;
    try {
      // Replacement characters could silently change a registered path during migration.
      raw = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(await fs.readFile(this.filename));
    }
    catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
      return { state: { version: 2, projects: [], activeProjectId: null } };
    }
    return parseRegistry(raw, this.legacyId);
  }

  async registry(): Promise<Registry> {
    await this.pending;
    return (await this.read()).state;
  }

  async load(): Promise<Selection> {
    try {
      const state = await this.registry();
      const current = state.projects.find(p => p.id === state.activeProjectId);
      if (!current) return { status: 'empty' };
      const result = await validateDirectory(current.path, this.validationTimeoutMs);
      return result.status === 'valid' ? { ...result, projectId: current.id } : result;
    } catch {
      return { status: 'error', message: '保存された設定を読み取れません。' };
    }
  }

  private update(change: (state: Registry) => Promise<Selection>): Promise<Selection> {
    const result = this.pending.then(async (): Promise<Selection> => {
      try {
        const { state, legacy } = await this.read();
        const selection = await change(state);
        if (selection.status === 'valid' || selection.status === 'empty') await this.persist(state, legacy);
        return selection;
      } catch {
        return { status: 'error', message: '設定を保存できません。フォルダーの選択は確定されていません。' };
      }
    });
    this.pending = result.then(() => {});
    return result;
  }

  save(directory: string, replaceId?: string): Promise<Selection> {
    return this.update(async state => {
      const selection = await validateDirectory(directory, this.validationTimeoutMs);
      if (selection.status !== 'valid') return selection;
      if (!validPath(selection.path)) throw new Error('Unsupported path');
      const key = await identity(selection.path);
      let match: Project | undefined;
      for (const project of state.projects) {
        try {
          if (await identity(project.path) === key) {
            if (match) throw new Error('Ambiguous identity');
            match = project;
          }
        } catch (error) {
          if (!['ENOENT', 'ENOTDIR'].includes((error as NodeJS.ErrnoException).code ?? '')) throw error;
        }
      }
      if (replaceId !== undefined) {
        const target = state.projects.find(p => p.id === replaceId);
        if (!target || (match && match !== target)) throw new Error('Invalid replacement');
        target.path = selection.path;
        match = target;
      } else if (match?.identity && match.identity !== key) {
        return { status: 'invalid', path: match.path, message: '登録時と異なるフォルダーです。登録一覧から再指定してください。' };
      }
      if (!match) {
        match = { id: randomUUID(), path: selection.path };
        state.projects.push(match);
      }
      state.activeProjectId = match.id;
      match.identity = /^\d+:\d+$/.test(key) ? key : undefined;
      return { status: 'valid', path: match.path, projectId: match.id };
    });
  }

  edit(id: string, action: 'rename' | 'remove' | 'activate', name?: string): Promise<Selection> {
    return this.update(async state => {
      const project = state.projects.find(p => p.id === id);
      if (!project) throw new Error('Unknown project');
      if (action === 'activate') {
        const selection = await validateDirectory(project.path, this.validationTimeoutMs);
        if (selection.status !== 'valid') return selection;
        state.activeProjectId = id;
        return { ...selection, projectId: id };
      }
      if (action === 'remove') {
        state.projects.splice(state.projects.indexOf(project), 1);
        if (id === state.activeProjectId) state.activeProjectId = null;
      } else {
        if (typeof name !== 'string' || name.length > 100 || /[\u0000-\u001f]/.test(name)) throw new Error('Invalid name');
        project.name = name.trim() || undefined;
      }
      return { status: 'empty' };
    });
  }

  private async persist(state: Registry, legacy?: string) {
    const folder = path.dirname(this.filename);
    await fs.mkdir(folder, { recursive: true });
    if (legacy !== undefined) {
      const backup = this.filename + '.v1.bak';
      try { await fs.writeFile(backup, legacy, { flag: 'wx' }); }
      catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'EEXIST' || !(await fs.readFile(backup)).equals(Buffer.from(legacy))) throw error;
      }
    }
    const temporary = path.join(folder, `.settings-${randomUUID()}.tmp`);
    try {
      await fs.writeFile(temporary, JSON.stringify(state), { flag: 'wx' });
      await fs.rename(temporary, this.filename);
    } finally { await fs.unlink(temporary).catch(() => {}); }
  }
}
