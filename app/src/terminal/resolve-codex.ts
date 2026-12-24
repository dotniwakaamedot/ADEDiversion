import { realpath, stat } from 'node:fs/promises';
import * as path from 'node:path';

/** Resolve fixed executable candidates without invoking a shell or a command shim. */
export async function resolveCodex(workspace: string, env: NodeJS.ProcessEnv = process.env): Promise<{ executable: string; args: string[] } | null> {
  const root = await realpath(workspace);
  const safeFile = async (candidate: string): Promise<string | null> => {
    try {
      if (!path.isAbsolute(candidate)) return null;
      const real = await realpath(candidate);
      const relative = path.relative(root.toLowerCase(), real.toLowerCase());
      if (!relative || (!relative.startsWith('..' + path.sep) && relative !== '..' && !path.isAbsolute(relative))) return null;
      return (await stat(real)).isFile() ? real : null;
    } catch { return null; }
  };
  const dirs = (env.PATH ?? '').split(path.delimiter).filter(dir => path.isAbsolute(dir));
  for (const dir of dirs) {
    const executable = await safeFile(path.join(dir, 'codex.exe'));
    if (executable) return { executable, args: [] };
  }
  // Preserve the existing default npm wrapper precedence before trying PATH prefixes.
  const prefixes = [env.APPDATA && path.isAbsolute(env.APPDATA) ? path.join(env.APPDATA, 'npm') : undefined, ...dirs];
  for (const prefix of prefixes) {
    if (!prefix) continue;
    const wrapper = await safeFile(path.join(prefix, 'node_modules', '@openai', 'codex', 'bin', 'codex.js'));
    if (!wrapper) continue;
    for (const dir of dirs) {
      const executable = await safeFile(path.join(dir, 'node.exe'));
      if (executable) return { executable, args: [wrapper] };
    }
    return null;
  }
  return null;
}
