import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import { StartCancelled, waitForStart } from './abortable';
import type { JobResult } from './job-pty';

/** Minimal node-pty compatible boundary. The main process owns the factory and executable. */
export interface TerminalPty {
  ready?: Promise<boolean>;
  onData(listener: (data: string) => void): { dispose(): void };
  onExit(listener: (event: TerminalExit) => void): { dispose(): void };
  write(data: string): void;
  resize(cols: number, rows: number): void;
  kill(): void;
}

export interface TerminalPtyFactory {
  spawn(file: string, args: string[], options: {
    name: string; cwd: string; cols: number; rows: number;
    env: Record<string, string>;
  }): TerminalPty;
}

export type TerminalError = 'busy' | 'invalid-workspace' | 'executable-not-found' | 'unsupported-executable' | 'launch-failed' | 'cancelled' | 'spawn-unconfirmed';
export type StartResult = { ok: true; session: TerminalSession } | {
  ok: false; error: TerminalError; session?: TerminalSession;
};
export type TerminalExit = { exitCode?: number; signal?: number; job?: JobResult };

export interface TerminalEvents {
  data(data: string): void;
  exit(event: TerminalExit): void;
  /** Initial output exceeded the queue bound and was discarded. */
  overflow?(): void;
}

function validSize(cols: number, rows: number): boolean {
  return Number.isInteger(cols) && Number.isInteger(rows) && cols >= 1 && cols <= 500 && rows >= 1 && rows <= 500;
}

/** A session controls only its own PTY. kill() does not prove descendants have exited. */
export class TerminalSession {
  private exited = false;
  private outcome?: TerminalExit;
  private complete!: () => void;
  readonly completion = new Promise<void>(resolve => { this.complete = resolve; });
  private closing = false;
  private subscriptions: Array<{ dispose(): void }> = [];
  private activated = false;
  private flushing = false;
  private queuedCharacters = 0;
  private queue: Array<{ type: 'data'; data: string } | { type: 'exit'; event: TerminalExit } | { type: 'overflow' }> = [];
  private overflowed = false;
  private observingExit = false;

  constructor(private readonly pty: TerminalPty, private readonly events: TerminalEvents, private readonly done: () => void) {}

  get state(): 'running' | 'termination-requested' | 'exit-unconfirmed' | 'exited' {
    if (this.exited) return 'exited';
    if (!this.observingExit) return 'exit-unconfirmed';
    return this.closing ? 'termination-requested' : 'running';
  }

  get outputTruncated(): boolean { return this.overflowed; }
  get exitInfo(): TerminalExit | undefined { return this.outcome; }
  get treeConfirmed(): boolean {
    const status = this.outcome?.job?.status;
    return status === 'exit' || status === 'stopped' || status === 'failed';
  }

  /** Call after the consumer is ready; synchronous and early events are buffered until then. */
  activate(): void {
    if (this.activated) return;
    this.activated = true;
    this.flushing = true;
    try {
      while (this.queue.length) {
        const event = this.queue.shift()!;
        if (event.type === 'data') { this.queuedCharacters -= event.data.length; this.events.data(event.data); }
        else if (event.type === 'exit') this.events.exit(event.event);
        else this.events.overflow?.();
      }
    } finally { this.flushing = false; }
  }

  private onData(data: string): void {
    if (this.exited) return;
    if (this.activated && !this.flushing) { this.events.data(data); return; }
    if (this.overflowed) return;
    if (this.queuedCharacters + data.length > 1024 * 1024) {
      this.overflowed = true;
      this.queue.push({ type: 'overflow' });
      return;
    }
    this.queuedCharacters += data.length;
    this.queue.push({ type: 'data', data });
  }

  attach(): void {
    // Observe exit first. If later data subscription fails, retain ownership and the exit subscription.
    const exitSubscription = this.pty.onExit(event => {
      if (this.exited) return;
      this.exited = true;
      this.outcome = event;
      this.complete();
      this.done();
      for (const subscription of this.subscriptions) { try { subscription.dispose(); } catch { /* keep exit notification */ } }
      this.subscriptions = [];
      if (this.activated && !this.flushing) this.events.exit(event);
      else this.queue.push({ type: 'exit', event });
    });
    // Accommodate an adapter which notifies exit synchronously during subscription.
    if (this.exited) { exitSubscription.dispose(); return; }
    this.observingExit = true;
    this.subscriptions.push(exitSubscription);
    const dataSubscription = this.pty.onData(data => this.onData(data));
    if (this.exited) dataSubscription.dispose();
    else this.subscriptions.push(dataSubscription);
  }

  write(data: string): boolean {
    if (this.exited || this.closing || typeof data !== 'string' || data.length > 65536) return false;
    try { this.pty.write(data); return true; } catch { return false; }
  }

  resize(cols: number, rows: number): boolean {
    if (this.exited || this.closing || !validSize(cols, rows)) return false;
    try { this.pty.resize(cols, rows); return true; } catch { return false; }
  }

  /** Returns whether a termination request was accepted, not whether the tree exited. */
  close(): boolean {
    if (this.exited || this.closing) return false;
    this.closing = true;
    try { this.pty.kill(); return true; } catch { this.closing = false; return false; }
  }
}

/**
 * Main-process service. `executable` and `args` are trusted application configuration,
 * never arbitrary renderer input. Only direct absolute executables are supported; Windows
 * batch launch needs a separately reviewed quoting strategy and is deliberately rejected.
 */
export class TerminalService {
  private busy = false;
  private owned: TerminalSession | null = null;
  constructor(private readonly factory: TerminalPtyFactory, private readonly platform: NodeJS.Platform = process.platform) {}

  /** Retains a session even if startup partially failed and the caller discarded the result. */
  get currentSession(): TerminalSession | null { return this.owned; }

  async start(options: {
    cwd: string; executable: string; args?: readonly string[]; cols: number; rows: number;
    env?: NodeJS.ProcessEnv; signal?: AbortSignal;
  }, events: TerminalEvents): Promise<StartResult> {
    if (this.busy) return { ok: false, error: 'busy' };
    this.busy = true;
    let handedOff = false;
    const signal = options.signal ?? new AbortController().signal;
    try {
      if (signal.aborted) return { ok: false, error: 'cancelled' };
      if (!path.isAbsolute(options.cwd) || options.cwd.includes('\0')) return { ok: false, error: 'invalid-workspace' };
      try { if (!(await waitForStart(fs.stat(options.cwd), signal)).isDirectory()) return { ok: false, error: 'invalid-workspace' }; }
      catch (error) { return { ok: false, error: error instanceof StartCancelled ? 'cancelled' : 'invalid-workspace' }; }

      if (!path.isAbsolute(options.executable) || options.executable.includes('\0') ||
          (this.platform === 'win32' && path.extname(options.executable).toLowerCase() !== '.exe')) {
        return { ok: false, error: 'unsupported-executable' };
      }
      try { if (!(await waitForStart(fs.stat(options.executable), signal)).isFile()) return { ok: false, error: 'executable-not-found' }; }
      catch (error) {
        return { ok: false, error: error instanceof StartCancelled ? 'cancelled' : (error as NodeJS.ErrnoException).code === 'ENOENT' ? 'executable-not-found' : 'launch-failed' };
      }
      if (!validSize(options.cols, options.rows) || (options.args ?? []).some(arg => typeof arg !== 'string' || arg.includes('\0'))) {
        return { ok: false, error: 'launch-failed' };
      }
      const env: Record<string, string> = {};
      for (const [key, value] of Object.entries(options.env ?? process.env)) if (typeof value === 'string') env[key] = value;
      let pty: TerminalPty;
      // No async boundary exists between this check, spawn, and ownership transfer.
      if (signal.aborted) return { ok: false, error: 'cancelled' };
      try {
        pty = this.factory.spawn(options.executable, [...(options.args ?? [])], {
          name: 'xterm-256color', cwd: options.cwd, cols: options.cols, rows: options.rows, env
        });
      } catch {
        // A native adapter can throw after creating a process. Without a returned
        // PTY handle there is no safe way to prove or control what remains.
        handedOff = true;
        return { ok: false, error: 'spawn-unconfirmed' };
      }
      const session = new TerminalSession(pty, events, () => {
        if (this.owned === session) { this.owned = null; this.busy = false; }
      });
      this.owned = session;
      // Once spawned, do not release ownership until an exit notification is observed.
      handedOff = true;
      try { session.attach(); }
      catch { session.close(); return { ok: false, error: 'launch-failed', session }; }
      if (pty.ready) {
        try {
          if (!await waitForStart(pty.ready, signal)) return { ok: false, error: 'launch-failed', session };
        } catch {
          session.close();
          return { ok: false, error: 'cancelled', session };
        }
      }
      return { ok: true, session };
    } finally {
      if (!handedOff) this.busy = false;
    }
  }
}
