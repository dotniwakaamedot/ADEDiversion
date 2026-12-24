import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { lstat, realpath, stat } from 'node:fs/promises';
import * as path from 'node:path';
import { TextDecoder } from 'node:util';
import { randomUUID } from 'node:crypto';

/** Process failures never include stdout or stderr, which may contain private data. */
export type Failure = {
  kind: 'failure';
  reason: 'invalid-directory' | 'unconfirmed-workspace-root' | 'not-repository' | 'authentication-required' | 'launch' | 'timeout' | 'output-limit' | 'encoding' | 'exit' | 'signal' | 'diagnostic' | 'sync-error' | 'busy' | 'disposed' | 'termination-unconfirmed' | 'stale-selection' | 'unsupported-path';
  exitCode?: number;
  /** The listing capability was revoked; callers must discard its UI and IDs. */
  snapshotInvalidated?: true;
};

/** Output is deliberately not parsed until real Diversion output has been verified. */
export type StatusResult = Failure | { kind: 'unverified'; status: string };
export type ReadResult = Failure | {
  kind: 'unverified';
  beforeStatus: string;
  output: string;
  afterStatus: string;
  /** A false value does not prove an atomic snapshot. */
  statusChanged: boolean;
};

export type ChangeEntry = { id: string; status: 'A' | 'M' | 'D' | 'R'; path: string; previousPath?: string; fileKind: 'file' | 'directory' | 'deleted' | 'unknown' };
export type ChangeList = Failure | {
  kind: 'unverified-list'; snapshot: string; entries: ChangeEntry[];
  unsupportedLines: number; omittedEntries: number; metadataIncomplete: boolean; raw: string; statusChanged: boolean;
  /** Zero-based page and total recognized entries from this particular bounded CLI output. */
  page: number; totalEntries: number; pageCount: number;
  /** Limited CLI report; ignored files and later changes are outside its scope. */
  cliReportsNoChanges: boolean;
  /** Status observed at the list snapshot, or the waiting status used for a confirmed clean report. */
  statusAtList: string;
};
export type FileDiff = Failure | {
  kind: 'unverified-file-diff'; output: string;
  /** Only the observed binary marker is recognized. Other output remains unverified. */
  format: 'binary-unsupported' | 'unverified' | 'deleted-text-unverified';
  statusChanged: boolean;
};

/** Conservative subset observed on Windows: A/M/D and unambiguous R with plain relative paths. */
const MAX_CHANGE_ENTRIES = 500;
// Clean status and deleted-file output are verified independently.
const OBSERVED_CLEAN_VERSION = /^v1\.6\.(?:1300|1469|1945|1977)(?:\r?\n)?$/u;
const OBSERVED_DELETION_VERSION = /^v1\.6\.(?:1300|1469)(?:\r?\n)?$/u;
// Exact stdout from unauthenticated status and diff in Windows dv v1.6.1469.
const AUTHENTICATION_REQUIRED = Buffer.from(
  'no credentials found for the account. User is logged out\nYou are not logged in. Please run login command.\n',
  'utf8'
);

/** The regular-mode textual deletion shape observed with the supported versions.
 * This validates output scope and syntax, not the deleted object's original type. */
function isObservedDeletedTextDiff(output: string, relative: string): boolean {
  if (!output.endsWith('\n') || /\r(?!\n)/u.test(output) || /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/u.test(output)) return false;
  const lines = output.replace(/\r\n/gu, '\n').split('\n');
  if (lines.at(-1) === '') lines.pop();
  if (lines.length < 6 || lines[0] !== `diff --git a/${relative} b/${relative}` ||
      lines[1] !== 'deleted file mode 100644' || lines[2] !== `--- a/${relative}` || lines[3] !== '+++ /dev/null') return false;
  const hunk = /^@@ -1(?:,([1-9][0-9]*))? \+0,0 @@$/u.exec(lines[4]);
  if (!hunk) return false;
  const expected = hunk[1] ? Number(hunk[1]) : 1;
  if (!Number.isSafeInteger(expected) || expected > lines.length) return false;
  let removed = 0;
  for (let i = 5; i < lines.length; i++) {
    if (lines[i] === '\\ No newline at end of file') {
      if (i !== lines.length - 1 || removed !== expected) return false;
    } else if (lines[i].startsWith('-')) removed++;
    else return false;
  }
  return removed === expected;
}

/** Accept only the complete five-line clean status shape observed in the test workspaces. */
function isObservedCleanStatus(output: string): boolean {
  if (/\r(?!\n)/u.test(output)) return false;
  const lines = output.replace(/\r\n/gu, '\n').split('\n');
  while (lines.length && lines.at(-1) === '') lines.pop();
  if (lines.length !== 5 || lines.some(line => /[\x00-\x1f\x7f]/u.test(line))) return false;
  return /^In repo .+ dv\.repo\.[0-9a-f-]+$/iu.test(lines[0]) &&
    (/^On branch .+ dv\.branch\.[0-9]+$/u.test(lines[1]) || lines[1] === 'Detached from branch') &&
    /^Cloud workspace is over commit dv\.commit\.[0-9]+$/u.test(lines[2]) &&
    /^Working in workspace .+ \(dv\.ws\.[0-9a-f-]+\)$/iu.test(lines[3]) &&
    lines[4] === 'Your workspace has no changes.';
}

function isObservedNoChangesDiff(output: string): boolean {
  return /^No changes detected(?:\r?\n)?$/u.test(output);
}
type ParsedEntry = { status: 'A' | 'M' | 'D' | 'R'; path: string; previousPath?: string };
export function parseChangeNames(output: string): { entries: ParsedEntry[]; unsupportedLines: number; omittedEntries: number } {
  const { entries, unsupportedLines, omittedEntries } = parseChangeNamesPage(output, 0);
  return { entries, unsupportedLines, omittedEntries };
}
function parseChangeNamesPage(output: string, page: number): { entries: ParsedEntry[]; unsupportedLines: number; omittedEntries: number; totalEntries: number } {
  const entries: ParsedEntry[] = [];
  let unsupportedLines = 0;
  let totalEntries = 0;
  // Avoid allocating one array element per newline in a multi-megabyte response.
  let position = 0;
  while (position < output.length) {
    const end = output.indexOf('\n', position);
    const input = output.slice(position, end < 0 ? output.length : end);
    position = end < 0 ? output.length : end + 1;
    const line = input.endsWith('\r') ? input.slice(0, -1) : input;
    const match = /^([AMDR])\t([^\t]+)$/u.exec(line);
    let entry: ParsedEntry | undefined;
    if (match && match[1] === 'R') {
      const paths = match[2].split(' -> ');
      if (paths.length === 2 && safeRelativePath(paths[0]) && safeRelativePath(paths[1]) && paths[0] !== paths[1]) {
        entry = { status: 'R', previousPath: paths[0], path: paths[1] };
      }
    } else if (match && safeRelativePath(match[2])) {
      entry = { status: match[1] as 'A' | 'M' | 'D', path: match[2] };
    }
    if (!entry) { unsupportedLines++; continue; }
    const index = totalEntries++;
    if (index >= page * MAX_CHANGE_ENTRIES && entries.length < MAX_CHANGE_ENTRIES) entries.push(entry);
  }
  return { entries, unsupportedLines, omittedEntries: totalEntries - entries.length, totalEntries };
}

/** Reject ambiguous Windows names, traversal and paths whose encoding is unverified. */
function safeRelativePath(value: string): boolean {
  if (!value || value.includes(' b/') || /[\x00-\x1f\x7f\\<>:"|?*]/u.test(value) || value.startsWith('/') || path.win32.isAbsolute(value)) return false;
  return value.split('/').every(part => part !== '' && part !== '.' && part !== '..' &&
    !/[. ]$/u.test(part) && !/^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/iu.test(part));
}

type CommandResult = Failure | { kind: 'ok'; stdout: string };
type Spawn = (file: string, args: readonly string[], options: {
  cwd: string; shell: false; windowsHide: true; stdio: ['pipe', 'pipe', 'pipe'];
}) => ChildProcessWithoutNullStreams;

export interface ClientOptions {
  /** Main-process configuration only; never accept this from a renderer. */
  executable?: string;
  timeoutMs?: number;
  maxOutputBytes?: number;
  /** Maximum wait for an interrupted child to close. */
  terminationGraceMs?: number;
  /** Test seam, not an IPC-facing option. */
  spawnProcess?: Spawn;
  /** Total time budget for listing metadata; never supplied by renderer. */
  metadataTimeBudgetMs?: number;
  /** Test seam for bounded metadata work. */
  inspectPath?: (cwd: string, relative: string, isCancelled: () => boolean) => Promise<ChangeEntry['fileKind']>;
  /** Overall operation deadline, independent of individual process deadlines. */
  operationTimeoutMs?: number;
  /** Test seam only; never supplied by renderer or production configuration. */
  rootGuard?: (cwd: string, isCancelled: () => boolean) => Promise<boolean>;
}

/** A fixed read-only command set. Methods return raw output, not a claim of clean state. */
export class DiversionClient {
  private readonly executable: string;
  private readonly timeoutMs: number;
  private readonly maxOutputBytes: number;
  private readonly terminationGraceMs: number;
  private readonly spawnProcess: Spawn;
  private readonly metadataTimeBudgetMs: number;
  private readonly inspectPath: (cwd: string, relative: string, isCancelled: () => boolean) => Promise<ChangeEntry['fileKind']>;
  private readonly rootGuard: (cwd: string, isCancelled: () => boolean) => Promise<boolean>;
  private readonly operationTimeoutMs: number;
  private operationAbort: AbortController | null = null;
  private activeList = false;
  private activeSelection = false;
  private launchPending: Promise<void> | null = null;
  private readonly stopRequested = new WeakSet<ChildProcessWithoutNullStreams>();
  private busy = false;
  private disposed = false;
  private activeChild: ChildProcessWithoutNullStreams | null = null;
  private snapshot: { id: string; cwd: string; names: string; status: string; files: Map<string, ParsedEntry> } | null = null;
  private listGeneration = 0;

  constructor(options: ClientOptions = {}) {
    this.executable = options.executable ?? 'dv.exe';
    if (this.executable !== 'dv.exe' && !path.isAbsolute(this.executable)) {
      throw new TypeError('Executable must be an absolute path');
    }
    this.timeoutMs = options.timeoutMs ?? 15_000;
    this.operationTimeoutMs = options.operationTimeoutMs ?? 120_000;
    this.maxOutputBytes = options.maxOutputBytes ?? 4 * 1024 * 1024;
    this.terminationGraceMs = options.terminationGraceMs ?? 2_000;
    this.metadataTimeBudgetMs = options.metadataTimeBudgetMs ?? 3_000;
    if (!Number.isSafeInteger(this.operationTimeoutMs) || this.operationTimeoutMs < 1 || this.operationTimeoutMs > 600_000 ||
        !Number.isSafeInteger(this.timeoutMs) || this.timeoutMs < 1 || this.timeoutMs > 120_000 ||
        !Number.isSafeInteger(this.maxOutputBytes) || this.maxOutputBytes < 1 || this.maxOutputBytes > 32 * 1024 * 1024 ||
        !Number.isSafeInteger(this.terminationGraceMs) || this.terminationGraceMs < 1 || this.terminationGraceMs > 10_000 ||
        !Number.isSafeInteger(this.metadataTimeBudgetMs) || this.metadataTimeBudgetMs < 1 || this.metadataTimeBudgetMs > 10_000) {
      throw new RangeError('Invalid process limits');
    }
    this.spawnProcess = options.spawnProcess ?? ((file, args, spawnOptions) => spawn(file, args, spawnOptions));
    this.inspectPath = options.inspectPath ?? inspectChangePath;
    this.rootGuard = options.rootGuard ?? hasUnambiguousRootMarker;
  }

  async status(directory: string): Promise<StatusResult> {
    return this.exclusive<StatusResult>(async (signal): Promise<StatusResult> => {
      const cwd = await checked(validDirectory(directory, () => signal.aborted), signal);
      if (cwd === null) return { kind: 'failure', reason: 'invalid-directory' };
      if (!await checked(this.isRoot(cwd, signal), signal)) return { kind: 'failure', reason: 'unconfirmed-workspace-root' };
      const result = await checked(this.run(signal, cwd, ['status', '--nowait', '--no-limit']), signal);
      return result.kind === 'failure' ? result : { kind: 'unverified', status: result.stdout };
    });
  }

  async changes(directory: string): Promise<ReadResult> {
    return this.exclusive((signal) => this.read(signal, directory, ['diff', '--name-status']));
  }

  async diff(directory: string): Promise<ReadResult> {
    return this.exclusive((signal) => this.read(signal, directory, ['diff', '--color', 'never']));
  }

  /** A fresh listing replaces previous capabilities; unsupported lines remain available as raw text. */
  async listFiles(directory: string, page = 0): Promise<ChangeList> {
    if (!Number.isSafeInteger(page) || page < 0 || page > 10000) return { kind: 'failure', reason: 'stale-selection' };
    const generation = ++this.listGeneration;
    this.snapshot = null;
    if (this.activeList || this.activeSelection) this.operationAbort?.abort();
    return this.exclusive<ChangeList>(async (signal) => {
      this.activeList = true;
      const cwd = await checked(validDirectory(directory, () => signal.aborted), signal);
      if (cwd === null) return { kind: 'failure', reason: 'invalid-directory' };
      if (!await checked(this.isRoot(cwd, signal), signal)) return { kind: 'failure', reason: 'unconfirmed-workspace-root' };
      const result = await checked(this.read(signal, cwd, ['diff', '--name-status']), signal);
      if (result.kind === 'failure') return result;
      if (this.disposed) return { kind: 'failure', reason: 'disposed' };
      if (generation !== this.listGeneration) return { kind: 'failure', reason: 'stale-selection' };
      const parsed = parseChangeNamesPage(result.output, page);
      const pageCount = Math.max(1, Math.ceil(parsed.totalEntries / MAX_CHANGE_ENTRIES));
      if (page >= pageCount) return { kind: 'failure', reason: 'stale-selection' };
      let cliReportsNoChanges = false;
      let statusAtList = result.afterStatus;
      if (!result.statusChanged && isObservedNoChangesDiff(result.output)) {
        // `--nowait` can precede filesystem-event propagation. Confirm the
        // observed sentinel with waiting status, a second diff and status.
        // This reports what this CLI version said, not atomic completeness.
        const version = await checked(this.run(signal, cwd, ['--version']), signal);
        if (version.kind === 'failure' && version.reason === 'termination-unconfirmed') return version;
        if (version.kind === 'ok' && OBSERVED_CLEAN_VERSION.test(version.stdout)) {
          const before = await checked(this.run(signal, cwd, ['status', '--no-limit']), signal);
          if (before.kind === 'failure') return before;
          if (isObservedCleanStatus(before.stdout)) {
            const confirmedDiff = await checked(this.run(signal, cwd, ['diff', '--name-status']), signal);
            if (confirmedDiff.kind === 'failure') return confirmedDiff;
            if (isObservedNoChangesDiff(confirmedDiff.stdout) && confirmedDiff.stdout === result.output) {
              const after = await checked(this.run(signal, cwd, ['status', '--no-limit']), signal);
              if (after.kind === 'failure') return after;
              cliReportsNoChanges = before.stdout === after.stdout && isObservedCleanStatus(after.stdout);
              if (cliReportsNoChanges) statusAtList = after.stdout;
            }
          }
        }
        if (this.disposed) return { kind: 'failure', reason: 'disposed' };
        if (generation !== this.listGeneration) return { kind: 'failure', reason: 'stale-selection' };
        // Only a fully confirmed sentinel is known not to be an unsupported row.
        if (cliReportsNoChanges) parsed.unsupportedLines = 0;
      }
      const id = randomUUID();
      // Metadata is only a hint: a filesystem entry can change after this call.
      const entries: ChangeEntry[] = [];
      const deadline = Date.now() + this.metadataTimeBudgetMs;
      let metadataIncomplete = false;
      // CLI status accepts children, but name-status is workspace-root relative and
      // diff path arguments are cwd relative. Never issue capabilities unless the
      // selected directory has exactly one observed marker in its ancestry. The
      // marker is an undocumented guard, not proof; diff headers are checked too.
      for (const item of parsed.entries) {
        if (this.disposed) return { kind: 'failure', reason: 'disposed' };
        if (generation !== this.listGeneration) return { kind: 'failure', reason: 'stale-selection' };
        let fileKind: ChangeEntry['fileKind'] = 'unknown';
        const remaining = deadline - Date.now();
        if (!metadataIncomplete && remaining > 0) {
          let timer: NodeJS.Timeout | undefined;
          try {
            const result = await checked(Promise.race([
              (item.status === 'D'
                ? inspectDeletedPath(cwd, item.path, () => signal.aborted || this.disposed || generation !== this.listGeneration || Date.now() >= deadline)
                : this.inspectPath(cwd, item.path, () => signal.aborted || this.disposed || generation !== this.listGeneration || Date.now() >= deadline)
              ).catch(() => 'unknown' as const),
              new Promise<'timed-out'>(resolve => { timer = setTimeout(() => resolve('timed-out'), remaining); })
            ]), signal);
            if (this.disposed) return { kind: 'failure', reason: 'disposed' };
            if (generation !== this.listGeneration) return { kind: 'failure', reason: 'stale-selection' };
            if (result === 'timed-out') metadataIncomplete = true;
            else fileKind = result;
          } finally { if (timer) clearTimeout(timer); }
        } else metadataIncomplete = true;
        entries.push({ ...item, id: randomUUID(), fileKind });
      }
      // A changing status cannot authorize a file selection.
      // Deleted-path capabilities do not assert the original type; their CLI output is checked separately.
      if (!result.statusChanged && generation === this.listGeneration && !this.disposed && !signal.aborted) this.snapshot = { id, cwd, names: result.output, status: result.afterStatus, files: new Map(entries.filter(entry => entry.fileKind === 'file' && entry.status !== 'D' || entry.status === 'D' && entry.fileKind === 'deleted').map(entry => [entry.id, { status: entry.status, path: entry.path, previousPath: entry.previousPath }])) };
      return { kind: 'unverified-list', snapshot: id, entries, unsupportedLines: parsed.unsupportedLines, omittedEntries: parsed.omittedEntries, totalEntries: parsed.totalEntries, page, pageCount, metadataIncomplete, raw: result.output, statusChanged: result.statusChanged, cliReportsNoChanges, statusAtList };
    }, () => generation !== this.listGeneration);
  }

  /** IDs are bound to the latest successful listing, not paths supplied by the renderer. */
  async diffFile(directory: string, snapshotId: string, entryId: string): Promise<FileDiff> {
    const generation = this.listGeneration;
    return this.exclusive<FileDiff>(async (signal) => {
      this.activeSelection = true;
      const selected = this.snapshot;
      const cwd = await checked(validDirectory(directory, () => signal.aborted), signal);
      if (!selected || typeof snapshotId !== 'string' || selected.id !== snapshotId || !cwd || selected.cwd !== cwd) return { kind: 'failure', reason: 'stale-selection' };
      const entry = selected.files.get(entryId);
      if (!entry || !safeRelativePath(entry.path) || (entry.status === 'R' && (!entry.previousPath || !safeRelativePath(entry.previousPath)))) return { kind: 'failure', reason: 'unsupported-path' };
      if (!await checked(this.isRoot(cwd, signal), signal)) { this.snapshot = null; return { kind: 'failure', reason: 'unconfirmed-workspace-root', snapshotInvalidated: true }; }
      const relative = entry.path;
      if (entry.status === 'D') {
        if (await checked(inspectDeletedPath(cwd, relative, () => signal.aborted || this.disposed), signal) !== 'deleted') {
          this.snapshot = null; return { kind: 'failure', reason: 'stale-selection' };
        }
      } else try {
        const file = await checked(realpath(path.resolve(cwd, ...relative.split('/'))), signal);
        const inside = path.relative(cwd, file);
        if (!inside || inside === '..' || inside.startsWith(`..${path.sep}`) || path.isAbsolute(inside) || !(await checked(stat(file), signal)).isFile()) return { kind: 'failure', reason: 'unsupported-path' };
      } catch { if (signal.aborted) throw new OperationCancelled(); return { kind: 'failure', reason: 'unsupported-path' }; }
      const before = await checked(this.run(signal, cwd, ['status', '--nowait', '--no-limit']), signal);
      if (before.kind === 'failure') return before;
      const names = await checked(this.run(signal, cwd, ['diff', '--name-status']), signal);
      if (names.kind === 'failure') return names;
      if (names.stdout !== selected.names || before.stdout !== selected.status || this.snapshot !== selected) {
        this.snapshot = null;
        return { kind: 'failure', reason: 'stale-selection' };
      }
      if (entry.status === 'D') {
        const version = await checked(this.run(signal, cwd, ['--version']), signal);
        if (version.kind === 'failure') return version;
        if (!OBSERVED_DELETION_VERSION.test(version.stdout)) return { kind: 'failure', reason: 'unsupported-path' };
      }
      const diff = await checked(this.run(signal, cwd, ['diff', '--color', 'never', '--', relative]), signal);
      if (diff.kind === 'failure') return diff;
      // The CLI returns root-relative headers even when paths were interpreted
      // relative to cwd. Reject empty, quoted, multiple or mismatched headers.
      const headers = diff.stdout.split(/\r?\n/u).filter(line => line.startsWith('diff --git '));
      const oldPath = entry.status === 'R' ? entry.previousPath! : entry.path;
      if (headers.length !== 1 || headers[0] !== `diff --git a/${oldPath} b/${entry.path}`) {
        this.snapshot = null;
        return { kind: 'failure', reason: 'unsupported-path', snapshotInvalidated: true };
      }
      if (entry.status === 'D' && !isObservedDeletedTextDiff(diff.stdout, relative)) {
        this.snapshot = null; return { kind: 'failure', reason: 'unsupported-path', snapshotInvalidated: true };
      }
      const after = await checked(this.run(signal, cwd, ['status', '--nowait', '--no-limit']), signal);
      if (after.kind === 'failure') return after;
      const changed = before.stdout !== after.stdout || this.snapshot !== selected || entry.status === 'D' &&
        await checked(inspectDeletedPath(cwd, relative, () => signal.aborted || this.disposed), signal) !== 'deleted';
      if (changed) this.snapshot = null;
      if (changed && entry.status === 'D') return { kind: 'failure', reason: 'stale-selection' };
      return { kind: 'unverified-file-diff', output: diff.stdout, format: entry.status === 'D' ? 'deleted-text-unverified' : /^Binary files .+ and .+ differ\r?$/mu.test(diff.stdout) ? 'binary-unsupported' : 'unverified', statusChanged: changed };
    }, () => generation !== this.listGeneration);
  }

  private async exclusive<T extends StatusResult | ReadResult | ChangeList | FileDiff>(operation: (signal: AbortSignal) => Promise<T>, stale: () => boolean = () => false): Promise<T | Failure> {
    if (this.disposed) return { kind: 'failure', reason: 'disposed' };
    if (this.busy) return { kind: 'failure', reason: 'busy' };
    if (this.activeChild !== null) return { kind: 'failure', reason: 'termination-unconfirmed' };
    this.busy = true;
    const controller = new AbortController();
    this.operationAbort = controller;
    const timer = setTimeout(() => controller.abort(), this.operationTimeoutMs);
    try {
      return await checked(operation(controller.signal), controller.signal);
    } catch (error) {
      if (!(error instanceof OperationCancelled)) throw error;
      // The request is bounded even if OS I/O remains outstanding. A running
      // child must still be asked to stop and given a bounded chance to close.
      const child = this.activeChild as ChildProcessWithoutNullStreams | null;
      if (child !== null) {
        const closed = await new Promise<boolean>(resolve => {
          const onClose = (): void => { clearTimeout(grace); resolve(true); };
          const grace = setTimeout(() => { child.removeListener('close', onClose); resolve(false); }, this.terminationGraceMs);
          child.once('close', onClose);
          this.requestStop(child);
        });
        if (!closed) return { kind: 'failure', reason: 'termination-unconfirmed' };
      }
      return { kind: 'failure', reason: this.disposed ? 'disposed' : stale() ? 'stale-selection' : 'timeout' };
    } finally {
      clearTimeout(timer);
      if (this.operationAbort === controller) this.operationAbort = null;
      this.activeList = false;
      this.activeSelection = false;
      this.busy = false;
    }
  }

  /** Stop accepting work and request termination of our current direct child. */
  async dispose(): Promise<boolean> {
    this.disposed = true;
    this.snapshot = null;
    this.operationAbort?.abort();
    if (this.launchPending) await this.launchPending;
    const child = this.activeChild;
    if (child === null) return true;
    return new Promise(resolve => {
      let complete = false;
      const finish = (closed: boolean): void => {
        if (complete) return;
        complete = true;
        clearTimeout(timer);
        child.removeListener('close', onClose);
        resolve(closed);
      };
      const onClose = (): void => finish(true);
      const timer = setTimeout(() => finish(false), this.terminationGraceMs);
      child.once('close', onClose);
      this.requestStop(child);
    });
  }

  private requestStop(child: ChildProcessWithoutNullStreams): void {
    if (this.stopRequested.has(child)) return;
    this.stopRequested.add(child);
    try { child.kill(); } catch { /* Wait for close; otherwise report unconfirmed. */ }
  }

  private async read(signal: AbortSignal, directory: string, args: readonly string[]): Promise<ReadResult> {
    const cwd = await checked(validDirectory(directory, () => signal.aborted), signal);
    if (cwd === null) return { kind: 'failure', reason: 'invalid-directory' };
    if (!await checked(this.isRoot(cwd, signal), signal)) return { kind: 'failure', reason: 'unconfirmed-workspace-root' };
    const before = await checked(this.run(signal, cwd, ['status', '--nowait', '--no-limit']), signal);
    if (before.kind === 'failure') return before;
    const result = await checked(this.run(signal, cwd, args), signal);
    if (result.kind === 'failure') return result;
    const after = await checked(this.run(signal, cwd, ['status', '--nowait', '--no-limit']), signal);
    if (after.kind === 'failure') return after;
    return { kind: 'unverified', beforeStatus: before.stdout, output: result.stdout, afterStatus: after.stdout, statusChanged: before.stdout !== after.stdout };
  }

  private async isRoot(cwd: string, signal: AbortSignal): Promise<boolean> {
    let cancelled = false;
    let timer: NodeJS.Timeout | undefined;
    try {
      return await Promise.race([
        this.rootGuard(cwd, () => cancelled || signal.aborted).catch(() => false),
        new Promise<false>(resolve => { timer = setTimeout(() => resolve(false), this.metadataTimeBudgetMs); })
      ]);
    } finally { cancelled = true; if (timer) clearTimeout(timer); }
  }

  private async run(signal: AbortSignal, cwd: string, args: readonly string[]): Promise<CommandResult> {
    // Recheck before every CLI invocation; this cannot eliminate a subsequent
    // filesystem replacement race, so header verification remains mandatory.
    if (!await checked(this.isRoot(cwd, signal), signal)) return { kind: 'failure', reason: 'unconfirmed-workspace-root' };
    // Resolve from absolute PATH entries ourselves. Never let the chosen working
    // directory silently supply the executable through the OS search order.
    const executable = await checked(resolveExecutable(this.executable, cwd, () => signal.aborted), signal);
    if (signal.aborted) throw new OperationCancelled();
    if (this.disposed) return { kind: 'failure', reason: 'disposed' };
    if (executable === null) return { kind: 'failure', reason: 'launch' };
    return new Promise(resolve => {
      let child: ChildProcessWithoutNullStreams;
      let finishLaunch!: () => void;
      this.launchPending = new Promise<void>(resolve => { finishLaunch = resolve; });
      try {
        child = this.spawnProcess(executable, args, {
          cwd, shell: false, windowsHide: true, stdio: ['pipe', 'pipe', 'pipe']
        });
      } catch {
        finishLaunch();
        this.launchPending = null;
        resolve({ kind: 'failure', reason: 'launch' });
        return;
      }
      this.activeChild = child;
      finishLaunch();
      this.launchPending = null;

      let settled = false;
      let bytes = 0;
      let stderrBytes = 0;
      let stopReason: Failure['reason'] | null = null;
      let graceTimer: NodeJS.Timeout | undefined;
      const stdout: Buffer[] = [];
      const finish = (result: CommandResult): void => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        signal.removeEventListener('abort', onAbort);
        if (graceTimer) clearTimeout(graceTimer);
        resolve(result);
      };
      const stop = (reason: Failure['reason']): void => {
        if (settled || stopReason !== null) return;
        stopReason = reason;
        clearTimeout(timer);
        graceTimer = setTimeout(() => finish({ kind: 'failure', reason: 'termination-unconfirmed' }), this.terminationGraceMs);
        this.requestStop(child);
      };
      const timer = setTimeout(() => stop('timeout'), this.timeoutMs);
      const onAbort = (): void => stop('timeout');
      child.stdin.on('error', () => { /* a closed stdin is normal */ });
      child.stdin.end();
      const receive = (store: boolean, chunk: Buffer): void => {
        if (settled || stopReason !== null) return;
        bytes += chunk.length;
        if (bytes > this.maxOutputBytes) return stop('output-limit');
        if (store) stdout.push(chunk);
        else stderrBytes += chunk.length;
      };
      child.stdout.on('data', (chunk: Buffer) => receive(true, chunk));
      child.stderr.on('data', (chunk: Buffer) => receive(false, chunk));
      child.stdout.on('error', () => stop('launch'));
      child.stderr.on('error', () => stop('launch'));
      child.on('error', () => {
        if (child.pid === undefined) {
          if (this.activeChild === child) this.activeChild = null;
          finish({ kind: 'failure', reason: 'launch' });
        } else stop('launch');
      });
      child.on('close', (code, signal) => {
        if (this.activeChild === child) this.activeChild = null;
        if (this.disposed) return finish({ kind: 'failure', reason: 'disposed' });
        if (stopReason !== null) return finish({ kind: 'failure', reason: stopReason });
        if (signal !== null) return finish({ kind: 'failure', reason: 'signal' });
        if (code === null) return finish({ kind: 'failure', reason: 'launch' });
        if (code !== 0) {
          if (code === 3 && stderrBytes === 0) {
            const output = Buffer.concat(stdout);
            if ((args[0] === 'status' || args[0] === 'diff') && output.equals(AUTHENTICATION_REQUIRED)) {
              this.snapshot = null;
              return finish({ kind: 'failure', reason: 'authentication-required', exitCode: code, snapshotInvalidated: true });
            }
            // dv v1.6.1300 is known to write this exact status failure to stdout.
            const known = 'Current directory is not a diversion repository (neither is any of its parent directories).';
            if (args.length === 3 && args[0] === 'status' && args[1] === '--nowait' && args[2] === '--no-limit' &&
                [known, `${known}\n`, `${known}\r\n`].some(text => output.equals(Buffer.from(text, 'utf8')))) {
              return finish({ kind: 'failure', reason: 'not-repository', exitCode: code });
            }
          }
          return finish({ kind: 'failure', reason: 'exit', exitCode: code });
        }
        if (stderrBytes !== 0) return finish({ kind: 'failure', reason: 'diagnostic' });
        try {
          const value = new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(stdout));
          // dv status documents this diagnostic after the pause line. Its body
          // can contain private information and does not identify the cause reliably.
          if (args[0] === 'status' && /^Workspace sync is paused\.\r?\nLast error: [^\r\n]*\S/mu.test(value)) {
            this.snapshot = null;
            return finish({ kind: 'failure', reason: 'sync-error', snapshotInvalidated: true });
          }
          finish({ kind: 'ok', stdout: value });
        } catch {
          finish({ kind: 'failure', reason: 'encoding' });
        }
      });
      signal.addEventListener('abort', onAbort, { once: true });
      if (signal.aborted) onAbort();
    });
  }
}

/** False on missing, nested, linked or unreadable markers. Never follows a marker link. */
async function hasUnambiguousRootMarker(cwd: string, isCancelled: () => boolean): Promise<boolean> {
  let current = cwd;
  let found = false;
  for (let depth = 0; depth < 128; depth++) {
    if (isCancelled()) return false;
    try {
      const marker = await lstat(path.join(current, '.diversion'));
      if (isCancelled()) return false;
      if (current !== cwd || found || marker.isSymbolicLink() || !marker.isDirectory()) return false;
      found = true;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') return false;
    }
    if (isCancelled()) return false;
    const parent = path.dirname(current);
    if (parent === current) return found;
    current = parent;
  }
  return false;
}

async function resolveExecutable(executable: string, cwd: string, isCancelled: () => boolean): Promise<string | null> {
  const candidates = executable === 'dv.exe'
    ? (process.env.PATH ?? process.env.Path ?? '').split(path.delimiter)
      .filter(entry => path.isAbsolute(entry))
      .map(entry => path.join(entry, 'dv.exe'))
    : [executable];
  for (const candidate of candidates) {
    if (isCancelled()) return null;
    try {
      const resolved = await realpath(candidate);
      if (isCancelled()) return null;
      const relative = path.relative(cwd, resolved);
      if (relative === '' || (!relative.startsWith(`..${path.sep}`) && relative !== '..' && !path.isAbsolute(relative))) continue;
      const info = await stat(resolved);
      if (isCancelled()) return null;
      if (info.isFile()) return resolved;
    } catch { /* Try another trusted PATH entry. */ }
  }
  return null;
}

async function inspectChangePath(cwd: string, relative: string, isCancelled: () => boolean): Promise<ChangeEntry['fileKind']> {
  try {
    if (isCancelled()) return 'unknown';
    const candidate = path.resolve(cwd, ...relative.split('/'));
    const info = await lstat(candidate);
    if (isCancelled()) return 'unknown';
    const real = await realpath(candidate);
    if (isCancelled()) return 'unknown';
    const inside = path.relative(cwd, real);
    if (inside && inside !== '..' && !inside.startsWith(`..${path.sep}`) && !path.isAbsolute(inside)) {
      if (info.isFile()) return 'file';
      if (info.isDirectory()) return 'directory';
    }
  } catch { /* missing/inaccessible paths are unknown, not files */ }
  return 'unknown';
}

/** Classify a missing path for display only; its original file/directory type remains unknown.
 * This is a point-in-time check and does not authorize individual diff selection. */
async function inspectDeletedPath(cwd: string, relative: string, isCancelled: () => boolean): Promise<ChangeEntry['fileKind']> {
  if (!safeRelativePath(relative)) return 'unknown';
  const parts = relative.split('/');
  let parent = cwd;
  try {
    for (const part of parts.slice(0, -1)) {
      if (isCancelled()) return 'unknown';
      parent = path.join(parent, part);
      const info = await lstat(parent);
      if (isCancelled() || info.isSymbolicLink() || !info.isDirectory()) return 'unknown';
      const resolved = await realpath(parent);
      if (isCancelled()) return 'unknown';
      const inside = path.relative(cwd, resolved);
      if (!inside || inside === '..' || inside.startsWith(`..${path.sep}`) || path.isAbsolute(inside)) return 'unknown';
    }
    if (isCancelled()) return 'unknown';
    try { await lstat(path.join(parent, parts.at(-1)!)); return 'unknown'; }
    catch (error) {
      return !isCancelled() && (error as NodeJS.ErrnoException).code === 'ENOENT' ? 'deleted' : 'unknown';
    }
  } catch { return 'unknown'; }
}

async function validDirectory(directory: string, isCancelled: () => boolean): Promise<string | null> {
  if (typeof directory !== 'string' || !path.isAbsolute(directory) || directory.includes('\0')) return null;
  try {
    const resolved = await realpath(directory);
    if (isCancelled()) return null;
    const info = await stat(resolved);
    if (isCancelled()) return null;
    return info.isDirectory() ? resolved : null;
  } catch {
    return null;
  }
}

/** Abort waiting, without claiming to cancel already submitted OS I/O. */
class OperationCancelled extends Error {}
function checked<T>(pending: Promise<T>, signal: AbortSignal): Promise<T> {
  if (signal.aborted) { void pending.catch(() => {}); return Promise.reject(new OperationCancelled()); }
  return new Promise((resolve, reject) => {
    const abort = (): void => { signal.removeEventListener('abort', abort); reject(new OperationCancelled()); };
    signal.addEventListener('abort', abort, { once: true });
    pending.then(value => { signal.removeEventListener('abort', abort); if (signal.aborted) reject(new OperationCancelled()); else resolve(value); }, error => { signal.removeEventListener('abort', abort); reject(error); });
  });
}
