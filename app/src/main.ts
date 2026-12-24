import { app, BrowserWindow, clipboard, dialog, ipcMain, shell } from 'electron';
import { Folder } from './folder';
import { ReaderPool, unconfirmed } from './reader-pool';
import * as path from 'node:path';
import { Settings } from './settings';
import { WorkspaceCoordinator, type ReadKind, type Session } from './workspace-coordinator';
import { DiversionClient } from './diversion/client';
import type { TerminalSession } from './terminal/terminal-service';
import { waitForStart } from './terminal/abortable';
import { dialogDefaultPath } from './dialog-default';
import { resolveCodex } from './terminal/resolve-codex';
import { jobFactory } from './terminal/job-pty';

let mainWindow: BrowserWindow | null = null;

async function createWindow(): Promise<void> {
  const window = new BrowserWindow({
    width: 1340, height: 820, minWidth: 640, minHeight: 480,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true
    }
  });
  mainWindow = window;
  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  window.webContents.on('will-navigate', event => event.preventDefault());
  window.on('closed', () => { if (mainWindow === window) mainWindow = null; });
  await window.loadFile(path.join(__dirname, 'index.html'));
}

const hasLock = app.requestSingleInstanceLock();
if (!hasLock) app.quit();
if (hasLock) app.on('second-instance', () => {
  if (!mainWindow) return;
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.focus();
});

if (hasLock) void app.whenReady().then(async () => {
  const settings = new Settings(path.join(app.getPath('userData'), 'settings.json'));
  const coordinator = new WorkspaceCoordinator();
  // A confirmed replacement can keep both the registration ID and the path.
  // The renderer must discard the previous terminal even if the IPC reply is lost.
  const replacements = new Map<string, number>();
  const warnReader = () => dialog.showMessageBox({ type: 'warning', message: unconfirmed,
    detail: '処理が残っている可能性があります。終了が確認されるまで新しい操作を制限します。' }).catch(() => {});
  const readers = new ReaderPool(warnReader);
  let folder: Folder | undefined;
  let revision = 0;
  const resetFolder = () => { ++revision; folder?.dispose(); folder = undefined; };
  app.on('web-contents-created', (_, contents) => {
    contents.on('destroyed', resetFolder);
    contents.on('did-start-loading', resetFolder);
  });
  const diversion = new DiversionClient();
  const terminals = new Map<string, { id: number; session: TerminalSession; reservation: Session; owner: Electron.WebContents; writes: number; windowStart: number }>();
  let terminalId = 0;
  let starting: Promise<void> | null = null;
  let startingAbort: AbortController | null = null;
  let quitting = false;
  let loaded = false;
  let selectionDone: Promise<void> = Promise.resolve();
  // Capabilities are scoped to the latest list request and selected workspace generation.
  let listEpoch = 0;
  let permittedList: { snapshot: string; generation: number; entries: Set<string>; statusAtList: string; reportsClean: boolean } | null = null;
  const locations = new Map<string, string>();
  const invalidateList = () => { ++listEpoch; permittedList = null; locations.clear(); };
  app.on('before-quit', event => {
    event.preventDefault();
    if (quitting) return;
    quitting = true;
    resetFolder();
    const readersClosed = readers.shutdown();
    startingAbort?.abort();
    void (async () => {
      // A cancelled start may still hand off a PTY. A late handoff also checks quitting.
      if (starting) {
        const pending = starting;
        await new Promise<void>(resolve => {
          const timer = setTimeout(resolve, 2000);
          void pending.then(() => { clearTimeout(timer); resolve(); });
        });
      }
      const pending = [...terminals.values()].map(entry => entry.session).filter(session => session.state !== 'exited');
      for (const session of pending) session.close();
      const terminalWait = pending.length ? new Promise<void>(resolve => {
        const timer = setTimeout(resolve, 4500);
        void Promise.all(pending.map(session => session.completion)).then(() => { clearTimeout(timer); resolve(); });
      }) : undefined;
      const closed = await diversion.dispose();
      if (terminalWait) await terminalWait;
      const terminalUncertain = starting !== null || coordinator.unverifiedHistory().length > 0 ||
        coordinator.terminalCount !== terminals.size ||
        [...terminals.values()].some(entry => !entry.session.treeConfirmed);
      if (!await readersClosed) await warnReader();
      if (!closed) {
        await dialog.showMessageBox({ type: 'warning', message: 'Diversion の読み取りプロセスの終了を確認できませんでした。', detail: 'アプリを終了しますが、プロセスが残っている可能性があります。' }).catch(() => {});
      }
      if (terminalUncertain) await dialog.showMessageBox({ type: 'warning', message: '端末のプロセスの終了は確認できません。', detail: '起動・終了処理中のエラーや子プロセスの残存により、旧作業領域を変更するプロセスが残る可能性があります。未表示の端末出力は失われます。' }).catch(() => {});
      else if (pending.length) await dialog.showMessageBox({ type: 'info', message: '端末を終了しました。', detail: '未表示の端末出力は失われます。' }).catch(() => {});
      app.exit(terminalUncertain ? 1 : 0);
    })().catch(() => { app.exit(1); });
  });
  const trusted = (event: Electron.IpcMainInvokeEvent): boolean =>
    mainWindow !== null && event.sender === mainWindow.webContents && event.senderFrame === mainWindow.webContents.mainFrame;

  ipcMain.handle('workspace:load', async event => {
    if (!trusted(event)) throw new Error('Untrusted sender');
    if (loaded) {
      await selectionDone;
      const { workspace } = coordinator.current();
      return workspace ? { status: 'valid', path: workspace } : { status: 'empty' };
    }
    const reservation = coordinator.reserveSelection();
    if (!reservation) return { status: 'error', message: '別の操作が進行中です。' };
    loaded = true;
    let release!: () => void;
    selectionDone = new Promise(resolve => { release = resolve; });
    try {
      const result = await settings.load();
      coordinator.finishSelection(reservation, result.status === 'valid' ? result.path : null, result.status === 'valid' ? result.projectId : undefined);
      return result;
    } finally { coordinator.finishSelection(reservation, null); release(); }
  });
  ipcMain.handle('workspace:projects', async event => {
    if (!trusted(event)) throw new Error('Untrusted sender');
    await selectionDone;
    const { projects, activeProjectId } = await settings.registry();
    const { projectId, workspace, selecting } = coordinator.current();
    if (selecting || !trusted(event)) throw new Error('Selection pending');
    const current = projects.find(p => p.id === activeProjectId && p.id === projectId && path.normalize(p.path) === workspace);
    if (workspace && !current) throw new Error('Project selection changed');
    if (current && !folder) folder = new Folder(current, readers);
    return { projects: projects.map(({ id, path, name }) => {
      const entry = terminals.get(id);
      return { id, path, name, replacement: replacements.get(id), busy: coordinator.hasTerminal(id),
        terminal: entry && { id: entry.id, state: entry.session.state, exit: entry.session.exitInfo } };
    }), activeProjectId: current?.id ?? null, workspace, revision };
  });
  ipcMain.handle('folder', async (event, version, action, id = '', value = '') => {
    const view = folder;
    const valid = () => trusted(event) && !quitting && view === folder && version === revision &&
      !coordinator.current().selecting && view?.project.path === coordinator.current().workspace;
    const expired = { error: '再取得してください。' };
    if (!view || !valid() || typeof id !== 'string' || typeof value !== 'string') return expired;
    try {
      let result;
      if (action === 'list') result = await view.list(id, value);
      else if (action === 'find') result = await view.find(value);
      else if (action === 'cancel') view.cancel();
      else if (action === 'read') result = await view.verify(id, true);
      else if (action === 'change' || action === 'tree') {
        const list = permittedList;
        const missing = { error: '現在の変更ページで対応を確認できません。再取得してください。' };
        if (!list || value !== list.snapshot || list.generation !== coordinator.current().generation) return missing;
        const relative = action === 'tree' ? locations.get(id) : await view.verify(id);
        if (!relative || list !== permittedList) return missing;
        const matches = [...locations].filter(([, p]) => p === relative);
        if (matches.length !== 1) return missing;
        result = { relative, snapshot: list.snapshot, entry: matches[0][0] };
      }
      else if (['copy', 'reveal', 'locate', 'check'].includes(action)) {
        const relative = await view.verify(id, false, action === 'locate');
        if (!valid()) return expired;
        if (action === 'copy') clipboard.writeText(relative);
        if (action === 'reveal') shell.showItemInFolder(path.join(view.project.path, relative));
        result = relative;
      } else return expired;
      return valid() ? { result } : expired;
    } catch (error) {
      return { error: valid() && error instanceof Error && !('code' in error) ? error.message : expired.error };
    }
  });
  ipcMain.handle('workspace:select', async (event, action = 'add', id?: string, name?: string) => {
    if (!trusted(event) || !mainWindow) throw new Error('Untrusted sender');
    const owner = mainWindow;
    const reservation = coordinator.reserveSelection();
    if (!reservation) return { status: 'error', message: '別の操作が進行中のため選択できません。' };
    invalidateList();
    resetFolder();
    let release!: () => void;
    selectionDone = new Promise(resolve => { release = resolve; });
    try {
      const snapshot = coordinator.current();
      if (!['add', 'activate', 'remove', 'rename', 'replace'].includes(action)) throw new Error('Invalid action');
      const registry = action === 'add' ? undefined : await settings.registry();
      const project = registry?.projects.find(p => p.id === id);
      if (action !== 'add' && !project) throw new Error('Unknown project');
      if (project && (action === 'replace' || action === 'remove') && coordinator.hasTerminal(project.id)) {
        return { status: 'error', message: 'このプロジェクトの端末を終了し、終了結果を確認してください。' };
      }
      if (project && action !== 'replace') {
        if (quitting || !trusted(event)) return null;
        const result = await settings.edit(project.id, action, name);
        if (result.status === 'valid') coordinator.finishSelection(reservation, result.path, project.id);
        if (result.status === 'empty') {
          if (action === 'remove') replacements.delete(project.id);
          if (action === 'remove' && project.id === registry?.activeProjectId) coordinator.clearSelection(reservation);
          else return null;
        }
        return result;
      }
      const defaultPath = snapshot.workspace === null ? undefined : await dialogDefaultPath(snapshot.workspace);
      if (quitting || !trusted(event) || mainWindow !== owner || !coordinator.isCurrentSelection(reservation, snapshot.workspace, snapshot.generation)) {
        return { status: 'error', message: 'フォルダー選択を開始できません。' };
      }
      const result = await dialog.showOpenDialog(owner, { properties: ['openDirectory'], title: 'プロジェクトフォルダーを選択', ...(defaultPath ? { defaultPath } : {}) });
      if (quitting || !trusted(event) || mainWindow !== owner || !coordinator.isCurrentSelection(reservation, snapshot.workspace, snapshot.generation)) {
        return { status: 'error', message: 'フォルダー選択を確定できません。' };
      }
      if (result.canceled || result.filePaths.length !== 1) return null;
      if (project) {
        const confirm = await dialog.showMessageBox(owner, { message: '登録先を変更して選択しますか？',
          detail: '変更前　' + project.path + '\n変更後　' + result.filePaths[0],
          buttons: ['取消', '変更して選択'], cancelId: 0, defaultId: 0 });
        if (confirm.response !== 1 || quitting || !trusted(event)) return null;
      }
      const selection = await settings.save(result.filePaths[0], project?.id);
      if (selection.status === 'valid' && project) replacements.set(project.id, revision);
      coordinator.finishSelection(reservation, selection.status === 'valid' ? selection.path : null, selection.status === 'valid' ? selection.projectId : undefined);
      return selection;
    } finally { coordinator.finishSelection(reservation, null); release(); }
  });
  const read = async (event: Electron.IpcMainInvokeEvent, kind: ReadKind) => {
    if (!trusted(event)) throw new Error('Untrusted sender');
    const reservation = coordinator.beginRead(kind);
    if (!reservation) return { kind: 'unavailable' as const };
    if (kind === 'status' || kind === 'changes') invalidateList();
    const listAtStart = kind === 'diff' ? permittedList : null;
    const result = await diversion[kind](reservation.workspace);
    if (!coordinator.isCurrentRead(reservation) || !trusted(event)) return { kind: 'stale' as const };
    if (kind === 'diff' && listAtStart && permittedList === listAtStart &&
        result.kind === 'failure' && result.snapshotInvalidated === true) invalidateList();
    if (kind === 'diff' && listAtStart && permittedList === listAtStart &&
        result.kind === 'unverified' && 'beforeStatus' in result &&
        (result.beforeStatus !== listAtStart.statusAtList ||
          listAtStart.reportsClean && !/^No changes detected(?:\r?\n)?$/u.test(result.output))) {
      invalidateList();
      return { kind: 'stale' as const };
    }
    if (kind === 'diff' && result.kind === 'unverified' && 'statusChanged' in result && result.statusChanged) invalidateList();
    return result;
  };
  ipcMain.handle('diversion:status', event => read(event, 'status'));
  ipcMain.handle('diversion:changes', event => read(event, 'changes'));
  ipcMain.handle('diversion:diff', event => read(event, 'diff'));
  ipcMain.handle('diversion:files', async (event, page: unknown = 0) => {
    if (!trusted(event)) throw new Error('Untrusted sender');
    if (typeof page !== 'number' || !Number.isSafeInteger(page) || page < 0 || page > 10000) return { kind: 'unavailable' as const };
    const reservation = coordinator.beginRead('changes');
    if (!reservation) return { kind: 'unavailable' as const };
    invalidateList();
    const epoch = listEpoch;
    const result = await diversion.listFiles(reservation.workspace, page);
    if (!coordinator.isCurrentRead(reservation) || !trusted(event) || epoch !== listEpoch) return { kind: 'stale' as const };
    if (result.kind === 'unverified-list' && !result.statusChanged) {
      permittedList = { snapshot: result.snapshot, generation: reservation.generation,
        entries: new Set(result.entries.filter(entry =>
          (entry.status === 'A' || entry.status === 'M') && entry.fileKind === 'file' ||
          entry.status === 'R' && entry.fileKind === 'file' && typeof entry.previousPath === 'string' ||
          entry.status === 'D' && entry.fileKind === 'deleted'
        ).map(entry => entry.id)),
        statusAtList: result.statusAtList, reportsClean: result.cliReportsNoChanges };
      for (const entry of result.entries) {
        if (entry.status !== 'D' && permittedList.entries.has(entry.id)) locations.set(entry.id, entry.path.replaceAll('/', '\\'));
      }
    }
    return result;
  });
  ipcMain.handle('diversion:file-diff', async (event, snapshot: unknown, entry: unknown) => {
    if (!trusted(event)) throw new Error('Untrusted sender');
    if (typeof snapshot !== 'string' || typeof entry !== 'string' || snapshot.length > 128 || entry.length > 128) return { kind: 'unavailable' as const };
    const list = permittedList;
    const reservation = coordinator.beginRead('diff');
    if (!list || !reservation || list.snapshot !== snapshot || list.generation !== reservation.generation || !list.entries.has(entry)) return { kind: 'stale' as const };
    const result = await diversion.diffFile(reservation.workspace, snapshot, entry);
    if (!coordinator.isCurrentRead(reservation) || !trusted(event) || permittedList !== list) return { kind: 'stale' as const };
    if (result.kind === 'failure' && (result.reason === 'stale-selection' || result.snapshotInvalidated === true) || result.kind === 'unverified-file-diff' && result.statusChanged) invalidateList();
    return result;
  });

  const ownedTerminal = (event: Electron.IpcMainInvokeEvent, id: unknown) => {
    const { projectId, selecting } = coordinator.current();
    if (!trusted(event) || quitting || selecting || !projectId || !Number.isSafeInteger(id)) return;
    const active = terminals.get(projectId);
    return active && active.owner === event.sender && active.id === id ? active : undefined;
  };
  ipcMain.handle('terminal:start', async (event, cols: unknown, rows: unknown, version: unknown) => {
    if (!trusted(event)) throw new Error('Untrusted sender');
    if (version !== revision) return { ok: false, error: 'unavailable' };
    if (quitting || !Number.isInteger(cols) || !Number.isInteger(rows) || (cols as number) < 1 || (cols as number) > 500 || (rows as number) < 1 || (rows as number) > 500) return { ok: false, error: 'invalid-request' };
    const reservation = coordinator.reserveStart();
    if (!reservation) return { ok: false, error: 'unavailable' };
    let finishStarting!: () => void;
    const started = new Promise<void>(resolve => { finishStarting = resolve; });
    starting = started;
    const abort = new AbortController();
    startingAbort = abort;
    let handedOff = false;
    try {
      const command = await waitForStart(resolveCodex(reservation.workspace), abort.signal);
      if (quitting) return { ok: false, error: 'unavailable' };
      if (!command) return { ok: false, error: 'executable-not-found' };
      const { TerminalService } = await waitForStart(import('./terminal/terminal-service.js'), abort.signal);
      const pty = await waitForStart(import('node-pty'), abort.signal);
      if (quitting) return { ok: false, error: 'unavailable' };
      const terminal = new TerminalService(jobFactory(pty, () => {
        if (!quitting && mainWindow) void dialog.showMessageBox(mainWindow, {
          type: 'warning', message: '端末の終了を確認できません。',
          detail: reservation.workspace + '\n端末との通信または終了通知が途切れました。Codex と子プロセスの状態を確認してください。'
        }).catch(() => {});
      }));
      const id = ++terminalId;
      const owner = event.sender;
      const emit = (type: string, payload?: unknown) => {
        if (terminals.get(reservation.projectId)?.id === id && mainWindow?.webContents === owner && !owner.isDestroyed()) owner.send('terminal:event', { id, type, payload });
      };
      const result = await terminal.start({ cwd: reservation.workspace, executable: command.executable, args: command.args, cols: cols as number, rows: rows as number, signal: abort.signal }, {
        data: data => emit('data', data),
        overflow: () => emit('overflow'),
        exit: info => {
          // Keep the reservation through the renderer's bounded output drain.
          coordinator.markPtyExited(reservation);
          emit('exit', info);
        }
      });
      if (!result.ok && !result.session) {
        if (result.error === 'spawn-unconfirmed') {
          // Keep the reservation: spawn may have created a process without
          // returning its handle, so this registration must remain reserved.
          coordinator.startUncertain(reservation);
          handedOff = true;
          // Do not make app shutdown wait on this warning's response. The
          // independent shutdown warning still reports the uncertain process.
          if (!quitting && mainWindow) {
            const owner = mainWindow;
            void Promise.resolve().then(() => dialog.showMessageBox(owner, {
              type: 'warning', message: '端末の起動状態を確認できません。',
              detail: '作業領域を変更するプロセスが残っている可能性があります。このプロジェクトでは端末の再起動・再指定・登録解除はできません。'
            })).catch(() => {});
          }
        }
        return { ok: false, error: result.error };
      }
      const session = result.session!;
      terminals.set(reservation.projectId, { id, session, reservation, owner, writes: 0, windowStart: Date.now() });
      handedOff = true;
      if (result.ok) coordinator.startSucceeded(reservation);
      else coordinator.startUncertain(reservation);
      if (quitting) session.close();
      return { ok: result.ok, id, error: result.ok ? undefined : result.error };
    } catch { return { ok: false, error: 'launch-failed' }; }
    finally {
      if (!handedOff) coordinator.startFailed(reservation);
      if (starting === started) starting = null;
      if (startingAbort === abort) startingAbort = null;
      finishStarting();
    }
  });
  ipcMain.handle('terminal:activate', (event, id: unknown) => {
    const active = ownedTerminal(event, id);
    if (!active) return false;
    active.session.activate();
    return true;
  });
  ipcMain.handle('terminal:write', (event, id: unknown, data: unknown) => {
    const active = ownedTerminal(event, id);
    if (!active || typeof data !== 'string' || data.length > 4096) return false;
    const now = Date.now();
    if (now - active.windowStart >= 1000) { active.windowStart = now; active.writes = 0; }
    active.writes += data.length;
    return active.writes <= 65536 && active.session.write(data);
  });
  ipcMain.handle('terminal:resize', (event, id: unknown, cols: unknown, rows: unknown) => {
    const active = ownedTerminal(event, id);
    return active && typeof cols === 'number' && typeof rows === 'number' ? active.session.resize(cols, rows) : false;
  });
  ipcMain.handle('terminal:stop', (event, id: unknown) => {
    const active = ownedTerminal(event, id);
    if (!active) return false;
    const stop = coordinator.reserveStop(active.reservation);
    if (!stop) return false;
    const requested = active.session.close();
    coordinator.finishStop(stop, false);
    return requested;
  });
  let confirmingChildren = false;
  ipcMain.handle('terminal:acknowledge', async (event, id: unknown) => {
    const active = ownedTerminal(event, id);
    if (!active || active.session.state !== 'exited' || confirmingChildren || !mainWindow) return false;
    if (active.session.treeConfirmed) {
      if (!coordinator.terminalExited(active.reservation)) return false;
      terminals.delete(active.reservation.projectId);
      return true;
    }
    confirmingChildren = true;
    try {
      const answer = await dialog.showMessageBox(mainWindow, {
        type: 'warning', buttons: ['戻る', 'リスクを確認して続行'], defaultId: 0, cancelId: 0,
        message: '端末本体は終了しましたが、子プロセスの終了は確認できません。',
        detail: active.reservation.workspace + '\n残ったプロセスがこのフォルダーを変更し続ける可能性があります。未確認の履歴はアプリ終了後に消えます。確認して続行しますか？'
      });
      if (answer.response !== 1 || ownedTerminal(event, id) !== active || active.session.state !== 'exited') return false;
      if (!coordinator.acknowledgeRemainingChildren(active.reservation)) return false;
      terminals.delete(active.reservation.projectId);
      return true;
    } finally { confirmingChildren = false; }
  });
  await createWindow();
  app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) void createWindow(); });
}).catch(() => { app.quit(); });

app.on('window-all-closed', () => { app.quit(); });
