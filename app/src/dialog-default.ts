import * as path from 'node:path';
import { validateDirectory, type Selection } from './settings';

/** In-flight filesystem calls cannot be cancelled. Do not start another after timeout. */
export async function dialogDefaultPath(
  workspace: string | null,
  validate: (value: string, timeoutMs: number, deadlineAt: number, signal: AbortSignal) => Promise<Selection> = validateDirectory,
  timeoutMs = 750
): Promise<string | undefined> {
  if (workspace === null) return undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const controller = new AbortController();
  const deadlineAt = performance.now() + timeoutMs;
  try {
    const candidate = await Promise.race([
      Promise.resolve().then(() => validate(workspace, Math.max(0, deadlineAt - performance.now()), deadlineAt, controller.signal)),
      new Promise<undefined>(resolve => { timer = setTimeout(() => { controller.abort(); resolve(undefined); }, timeoutMs); })
    ]);
    if (performance.now() >= deadlineAt || candidate?.status !== 'valid' || candidate.path !== path.normalize(workspace)) return undefined;
    return candidate.path;
  } catch { return undefined; }
  finally { if (timer !== undefined) clearTimeout(timer); }
}
