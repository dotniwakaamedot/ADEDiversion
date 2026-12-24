import type { ChildProcess } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';

export const unconfirmed = 'ファイル閲覧プロセスの終了を確認できませんでした。';

// A timed-out stop finishes the caller's wait, but only close releases capacity.
type Active = { search: boolean; stop: () => Promise<boolean> };

export class ReaderPool {
  private active = new Set<Active>();
  private closing = false;

  constructor(private warn: () => void = () => {}, private stopMs = 1000) {}

  async start<T extends ChildProcess>(search: boolean, signal: AbortSignal, launch: () => T) {
    const deadline = performance.now() + 5000;
    while (this.active.size >= 2 || (search && [...this.active].some(item => item.search))) {
      if (this.closing || signal.aborted) throw new Error('操作を取り消しました。');
      if (performance.now() >= deadline) throw new Error('ファイル閲覧プロセスの空きを確認できません。');
      await delay(25);
    }
    if (this.closing || signal.aborted) throw new Error('操作を取り消しました。');

    // No await between checking capacity, spawning, and registering ownership.
    const child = launch();
    let finish!: (confirmed: boolean) => void;
    const closed = new Promise<boolean>(resolve => { finish = resolve; });
    let timeout: NodeJS.Timeout | undefined;
    let stopping = false;
    const stop = () => {
      if (!stopping) {
        stopping = true;
        timeout = setTimeout(() => {
          finish(false);
          if (!this.closing) this.warn();
        }, this.stopMs);
        if (child.pid && child.exitCode === null && child.signalCode === null) {
          try { child.kill(); } catch { /* wait for close or report uncertainty */ }
        }
      }
      return closed;
    };
    const item = { search, stop };
    this.active.add(item);
    signal.addEventListener('abort', stop, { once: true });
    child.once('close', () => {
      stopping = true;
      clearTimeout(timeout);
      signal.removeEventListener('abort', stop);
      this.active.delete(item);
      finish(true);
    });
    return { child, closed, stop };
  }

  async shutdown() {
    this.closing = true;
    const results = await Promise.all([...this.active].map(item => item.stop()));
    return results.every(Boolean);
  }
}
