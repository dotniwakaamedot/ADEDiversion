import { spawn } from 'node:child_process';
import { join } from 'node:path';
import type { Project } from './settings';
import type { ReaderPool } from './reader-pool';

export type Entry = { relative: string; ids: string[]; type: string };
type Reply = Entry[] | 'skipped' | 'denied' | 'interrupted' | 'invalid';

export function decodeEntry(parent: Entry, line: string): Entry {
  const fields = line.split('\t');
  const [type, id, encoded] = fields;
  if (fields.length !== 3 || !/^[dfx]$/.test(type) || !/^\d{1,20}$/.test(id) || encoded.length > 680)
    throw new Error('不正な列挙応答です。');
  const bytes = Buffer.from(encoded, 'base64');
  const name = bytes.toString('utf16le');
  if (!name || name === '.' || name === '..' || /[\\/\0]/.test(name) ||
      bytes.length % 2 || bytes.toString('base64') !== encoded)
    throw new Error('不正な項目名です。');
  return { type, ids: [...parent.ids, id], relative: parent.relative ? parent.relative + '\\' + name : name };
}

// One sequential channel per search. No row escapes until its matching ok.
export async function openSearch(pool: ReaderPool, project: Project, signal: AbortSignal) {
  let number = 0;
  let failed: 'interrupted' | 'invalid' | undefined;
  let receive: ((chunk: Buffer) => void) | undefined;
  let complete: ((reply: Reply) => void) | undefined;
  function fail(reason: 'interrupted' | 'invalid') {
    failed ??= reason;
    complete?.(failed);
  }
  const job = await pool.start(true, signal, () => {
    const child = spawn(join(__dirname, 'FolderReader.exe'), ['search', project.path, project.identity!],
      { windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'] });
    const interrupted = () => fail('interrupted');
    child.on('error', interrupted);
    child.stdin.on('error', interrupted);
    child.stdout.on('error', interrupted);
    child.stdout.on('end', interrupted);
    child.stdout.on('data', (chunk: Buffer) => receive ? receive(chunk) : fail('invalid'));
    return child;
  });
  const { child } = job;
  void job.closed.then(() => fail('interrupted'));
  if (!child.pid) {
    await job.stop();
    throw new Error('検索プロセスを起動できません。');
  }

  async function list(parent: Entry): Promise<Reply> {
    if (failed || signal.aborted) return failed ?? 'interrupted';
    const prefix = ++number + '\t';
    const rows: Entry[] = [];
    let bytes = 0, tail = '';
    return new Promise(resolve => {
      const timeout = setTimeout(() => fail('interrupted'), 5000);
      complete = reply => {
        clearTimeout(timeout);
        receive = complete = undefined;
        resolve(reply);
      };
      receive = chunk => {
        bytes += chunk.length;
        if (bytes > 16 << 20) return fail('invalid');
        const lines = (tail + chunk.toString('latin1')).split('\n');
        tail = lines.pop()!;
        if (tail.length > 1024) return fail('invalid');
        for (const [i, line] of lines.entries()) {
          if (!line.startsWith(prefix)) return fail('invalid');
          const body = line.slice(prefix.length).replace(/\r$/, '');
          if (body === 'ok' || body === 'error' || body === 'denied') {
            if (i !== lines.length - 1 || tail) return fail('invalid');
            return complete!(body === 'ok' ? rows : body === 'denied' ? 'denied' : 'skipped');
          }
          if (rows.length >= 20000) return fail('invalid');
          try { rows.push(decodeEntry(parent, body)); }
          catch { return fail('invalid'); }
        }
      };
      const relative = Buffer.from(parent.relative, 'utf16le').toString('base64');
      child.stdin.write(prefix + relative + '\t' + parent.ids.join(',') + '\n');
    });
  }

  async function close() {
    if (failed || signal.aborted) return job.stop();
    child.stdin.end();
    const timeout = setTimeout(job.stop, 500);
    try { return await job.closed; }
    finally { clearTimeout(timeout); }
  }
  return { list, close };
}
