import { randomUUID } from 'node:crypto';
import { createServer, Socket } from 'node:net';
import { release } from 'node:os';
import * as path from 'node:path';
import type { spawn } from 'node-pty';
import type { TerminalPtyFactory } from './terminal-service';

export type JobResult =
  | { status: 'exit'; exitCode: number }
  | { status: 'stopped' }
  | { status: 'failed'; win32Error: number }
  | { status: 'unconfirmed' };

/** One private channel per PTY. No control or status bytes travel through the console. */
export function jobFactory(pty: { spawn: typeof spawn }, warn: () => void): TerminalPtyFactory {
  return {
    spawn(file, args, options) {
      // node-pty falls back to console PID enumeration on older Windows.
      if (process.platform !== 'win32' || process.arch !== 'x64' || !(Number(release().split('.')[2]) >= 18309)) {
        throw new Error('Windows x64 with ConPTY required');
      }
      const launcher = path.join(__dirname, '..', 'TerminalLauncher.exe');
      const name = 'orcaver-' + randomUUID();
      const token = randomUUID();
      let peer: Socket | undefined;
      let phase: 'connecting' | 'starting' | 'running' = 'connecting';
      let stopping = false;
      let finished = false;
      let ptyExited = false;
      let flushInitial = () => {};
      let started!: (ok: boolean) => void;
      const ready = new Promise<boolean>(resolve => { started = resolve; });
      let resolveResult!: (result: JobResult) => void;
      const result = new Promise<JobResult>(resolve => { resolveResult = resolve; });
      const server = createServer(socket => {
        if (finished || peer) { socket.destroy(); return; }
        peer = socket;
        server.close();
        let pending = '';
        socket.setEncoding('utf8');
        socket.on('data', chunk => {
          pending += chunk;
          while (!finished && pending.includes('\n')) {
            const end = pending.indexOf('\n');
            const line = pending.slice(0, end);
            pending = pending.slice(end + 1);
            if (phase === 'connecting' && line === token) {
              phase = 'starting';
              flushInitial();
              socket.write(Buffer.from([stopping ? 2 : 1]));
            } else if (phase === 'starting' && line === 'running') {
              phase = 'running';
              if (!stopping) clearTimeout(deadline);
              started(true);
            } else if (phase === 'starting' && /^failed \d+$/.test(line)) {
              finish({ status: 'failed', win32Error: Number(line.slice(7)) });
            } else if (phase === 'running' && /^exit -?\d+$/.test(line)) {
              finish({ status: 'exit', exitCode: Number(line.slice(5)) });
            } else if (phase !== 'connecting' && stopping && line === 'stopped') {
              finish({ status: 'stopped' });
            } else lost();
          }
          if (pending.length > 128) lost();
        });
        socket.on('error', lost).once('close', lost);
      });
      function finish(outcome: JobResult) {
        if (finished) return;
        finished = true;
        clearTimeout(deadline);
        if (server.listening) server.close();
        peer?.destroy();
        started(false);
        resolveResult(outcome);
        if (!ptyExited && outcome.status !== 'unconfirmed') deadline = setTimeout(warn, 2500);
      }
      function lost() {
        if (finished) return;
        finish({ status: 'unconfirmed' });
        warn();
      }
      function requestStop() {
        if (finished) return;
        stopping = true;
        if (phase !== 'connecting') peer?.write(Buffer.from([2]));
        clearTimeout(deadline);
        deadline = setTimeout(lost, 3500);
      }
      let deadline = setTimeout(lost, 5000);
      server.on('error', lost);
      try {
        server.listen('\\\\.\\pipe\\' + name);
        const terminal = pty.spawn(launcher, [name, String(process.pid), token, options.cwd, file, ...args], {
          ...options, cwd: path.dirname(launcher), useConpty: true, useConptyDll: true
        });
        // node-pty 1.1.0 skips disposal on DLL exit. Calling kill() after
        // exit could target a recycled native handle. Release only I/O.
        const agent = (terminal as unknown as {
          _agent?: { inSocket: Socket; _conoutSocketWorker: { dispose(): void } }
        })._agent;
        agent?.inSocket.on('error', lost);
        return {
          ready,
          onData(listener) {
            // OpenConsole waits up to 3 s for Primary Device Attributes before
            // starting the launcher. xterm cannot answer until start() returns.
            // Respond once as xterm 6 would, only before granting launch.
            let initial = '';
            let answered = false;
            flushInitial = () => { if (initial) listener(initial); initial = ''; };
            return terminal.onData(data => {
              if (phase !== 'connecting' || answered) return listener(data);
              initial += data;
              if (initial.includes('\x1b[c')) {
                answered = true;
                initial = initial.replace('\x1b[c', '');
                try { terminal.write('\x1b[?1;2c'); } catch { lost(); }
                flushInitial();
              } else if (initial.length > 256) flushInitial();
            });
          },
          onExit(listener) {
            return terminal.onExit(() => {
              ptyExited = true;
              clearTimeout(deadline);
              agent?.inSocket.destroy();
              agent?._conoutSocketWorker.dispose();
              // Pipe delivery and PTY closure can arrive in either order.
              if (!finished) {
                deadline = setTimeout(lost, 500);
              }
              void result.then(job => listener({ exitCode: job.status === 'exit' ? job.exitCode : undefined, job }));
            });
          },
          write: terminal.write.bind(terminal),
          resize: terminal.resize.bind(terminal),
          kill: requestStop
        };
      } catch (error) {
        finish({ status: 'unconfirmed' });
        throw error;
      }
    }
  };
}
