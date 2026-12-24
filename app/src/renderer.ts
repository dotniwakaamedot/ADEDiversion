type ProjectInfo = {
  id: string; path: string; name?: string; busy: boolean; replacement?: number;
  terminal?: { id: number; state: string; exit?: TerminalOutcome };
};

﻿type WorkspaceSelection =
  | { status: 'empty' }
  | { status: 'valid'; path: string }
  | { status: 'invalid'; path?: string; message: string }
  | { status: 'error'; message: string };

type TerminalEventMessage = { id: number; type: string; payload?: unknown };
type TerminalOutcome = { exitCode?: number; job?: { status: string; win32Error?: number } };

interface Window {
  workspace: { load(): Promise<WorkspaceSelection>; select(action?: string, id?: string, name?: string): Promise<WorkspaceSelection | null>;
    folder(version: number, action: string, id?: string, value?: string): Promise<{result?: unknown; error?: string}>;
    projects(): Promise<{ projects: ProjectInfo[]; activeProjectId: string | null; workspace: string | null; revision: number }> };
  diversion: {
    status(): Promise<DiversionResult>;
    changes(): Promise<DiversionResult>;
    diff(): Promise<DiversionResult>;
    files(page?: number): Promise<DiversionResult>;
    fileDiff(snapshot: string, entry: string): Promise<DiversionResult>;
  };
  terminal: {
    start(cols: number, rows: number, revision: number): Promise<{ ok: boolean; id?: number; error?: string }>;
    activate(id: number): Promise<boolean>;
    write(id: number, data: string): Promise<boolean>;
    resize(id: number, cols: number, rows: number): Promise<boolean>;
    stop(id: number): Promise<boolean>;
    acknowledge(id: number): Promise<boolean>;
    onEvent(callback: (event: TerminalEventMessage) => void): () => void;
  };
}

declare const Terminal: new (options: { cursorBlink: boolean; scrollback: number }) => {
  cols: number; rows: number; open(element: HTMLElement): void; write(data: string, callback?: () => void): void;
  reset(): void; dispose(): void; onData(callback: (data: string) => void): void; loadAddon(addon: unknown): void;
  attachCustomKeyEventHandler(handler: (event: KeyboardEvent) => boolean): void;
};
declare const FitAddon: { FitAddon: new () => { fit(): void } };

type DiversionResult =
  | { kind: 'failure'; reason: string; exitCode?: number; snapshotInvalidated?: true }
  | { kind: 'stale' | 'unavailable' }
  | { kind: 'unverified'; status?: string; output?: string; statusChanged?: boolean; beforeStatus?: string }
  | { kind: 'unverified-list'; snapshot: string; entries: Array<{ id: string; path: string; previousPath?: string; status: 'A' | 'M' | 'R' | 'D'; fileKind: 'file' | 'directory' | 'unknown' | 'deleted' }>; unsupportedLines: number; omittedEntries: number; totalEntries: number; page: number; pageCount: number; metadataIncomplete: boolean; raw: string; statusChanged: boolean; cliReportsNoChanges: boolean; statusAtList: string }
  | { kind: 'unverified-file-diff'; output: string; format: 'binary-unsupported' | 'unverified' | 'deleted-text-unverified'; statusChanged: boolean };

const statusElement = document.querySelector<HTMLElement>('#status')!;
const selected = document.querySelector<HTMLElement>('#selected')!;
const button = document.querySelector<HTMLButtonElement>('#select')!;
const refresh = document.querySelector<HTMLButtonElement>('#refresh');
const readStatus = document.querySelector<HTMLElement>('#read-status');
const statusOutput = document.querySelector<HTMLElement>('#dv-status');
const changesOutput = document.querySelector<HTMLElement>('#dv-changes');
const diffOutput = document.querySelector<HTMLElement>('#dv-diff');
const fileList = document.querySelector<HTMLElement>('#file-list');
const fileListStatus = document.querySelector<HTMLElement>('#file-list-status');
const fileDiff = document.querySelector<HTMLElement>('#file-diff');
const fileDiffStatus = document.querySelector<HTMLElement>('#file-diff-status');
const pagePrev = document.querySelector<HTMLButtonElement>('#file-page-prev');
const pageNext = document.querySelector<HTMLButtonElement>('#file-page-next');
const pageLabel = document.querySelector<HTMLElement>('#file-page-label');
let selectedWorkspace = false;
const projectsBox = document.querySelector<HTMLFieldSetElement>('#projects');
let projectRevision = 0;
let workspaceSelectionPending = true;
let readGeneration = 0;
let reading = false;
let displayedSnapshot: string | undefined;
let fileButtons: HTMLButtonElement[] = [];
let jumpButtons: HTMLButtonElement[] = [];
let currentPage = 0;
let totalPages = 0;

function clearFileList(message: string): void {
  displayedSnapshot = undefined;
  fileButtons = [];
  jumpButtons = [];
  currentPage = 0; totalPages = 0;
  if (pagePrev) pagePrev.disabled = true;
  if (pageNext) pageNext.disabled = true;
  if (pageLabel) pageLabel.textContent = '一覧を取得してください。';
  fileList?.replaceChildren();
  if (fileListStatus) fileListStatus.textContent = message;
  if (fileDiff) fileDiff.textContent = '';
  if (fileDiffStatus) fileDiffStatus.textContent = 'ファイルを選択してください。';
}

function canReadDiversion(): boolean {
  return selectedWorkspace && !workspaceSelectionPending && !reading;
}

function clearOutputs(message: string): void {
  if (statusOutput) statusOutput.textContent = '';
  if (changesOutput) changesOutput.textContent = '';
  if (diffOutput) diffOutput.textContent = '';
  if (readStatus) readStatus.textContent = message;
}

function updateControls(): void {
  button.disabled = workspaceSelectionPending || !!foreground?.starting;
  if (projectsBox) projectsBox.disabled = button.disabled;
  const readDisabled = !canReadDiversion();
  if (refresh) refresh.disabled = readDisabled;
  if (pagePrev) pagePrev.disabled = readDisabled || totalPages === 0 || currentPage === 0;
  if (pageNext) pageNext.disabled = readDisabled || totalPages === 0 || currentPage + 1 >= totalPages;
  for (const item of fileButtons) item.disabled = readDisabled || item.dataset.selectable !== 'true';
  for (const jump of jumpButtons) jump.disabled = readDisabled || !displayedSnapshot;
  if (terminalStart) terminalStart.disabled = !selectedWorkspace || button.disabled || !foreground || foreground.busy;
  if (terminalStop) terminalStop.disabled = button.disabled || !foreground?.canStop;
  if (terminalAcknowledge) {
    terminalAcknowledge.disabled = button.disabled || !foreground?.canConfirm;
    terminalAcknowledge.textContent = foreground?.risk ? '終了後のリスクを確認' : '端末を閉じる';
  }
  if (terminalStatus) terminalStatus.textContent = foreground?.message ?? '作業領域を選択してください。';
  for (const [id, controls] of projectControls) {
    const view = terminalViews.get(id);
    const label = view ? view.label : controls.initial;
    controls.badge.textContent = label;
    controls.badge.hidden = !label;
    for (const control of controls.locked) {
      control.disabled = !!label;
      control.title = label ? '端末の終了とリスク確認を済ませると変更できます。' : '';
    }
  }
}

function failureMessage(result: DiversionResult): string {
  if (result.kind === 'unavailable') return '作業領域が未選択か、選択中です。';
  if (result.kind === 'stale') return '作業領域または要求が変更されたため結果を破棄しました。';
  if (result.kind !== 'failure') return '';
  const messages: Record<string, string> = {
    'invalid-directory': '作業領域にアクセスできません。',
    'unconfirmed-workspace-root': '選択先が Diversion 作業領域のルートと確認できません。ルートを選択してください。',
    'not-repository': '選択したフォルダーは Diversion の作業領域ではありません。',
    'authentication-required': 'Diversion にサインインが必要です。Diversion CLI または Desktop アプリでサインインし、再取得してください。',
    launch: 'Diversion CLI を起動できません。インストールと PATH を確認してください。',
    timeout: 'Diversion の取得が時間切れになりました。',
    'output-limit': '出力が上限を超えたため取得を中止しました。',
    encoding: '出力の文字形式に対応できません。',
    exit: `Diversion の取得に失敗しました（終了コード ${result.exitCode ?? '不明'}）。原因は特定できません。サインイン状態、ネットワーク接続、作業領域へのアクセス権を確認してください。`,
    signal: 'Diversion の取得は中断されました。',
    diagnostic: 'Diversion が診断を出力したため取得を完了できません。原因は特定できません。サインイン状態、ネットワーク接続、作業領域へのアクセス権を確認してください。',
    'sync-error': 'Diversion が同期エラーを報告したため取得を中断しました。Diversion 側で同期状態を確認してください。',
    busy: '別の Diversion 読み取りが進行中です。',
    disposed: 'Diversion の読み取りは終了処理中です。',
    'termination-unconfirmed': '読み取りプロセスの終了を確認できません。',
    'stale-selection': '変更一覧が古くなりました。再取得してください。',
    'unsupported-path': 'このファイルは安全に選択できません。'
  };
  return messages[result.reason] ?? 'Diversion の取得に失敗しました。';
}

async function refreshDiversion(page = 0): Promise<void> {
  if (!canReadDiversion()) return;
  const generation = ++readGeneration;
  reading = true;
  updateControls();
  clearOutputs('取得中です。');
  clearFileList('取得中です。');
  try {
    const status = await window.diversion.status();
    if (generation !== readGeneration) return;
    if (status.kind !== 'unverified') {
      if (statusOutput) statusOutput.textContent = failureMessage(status);
      if (readStatus) readStatus.textContent = '取得は完了していません。';
      clearFileList('一覧を取得できません。');
      return;
    }
    if (statusOutput) statusOutput.textContent = status.status || '（出力は空です。変更なしの証拠ではありません。）';
    const list = await window.diversion.files(page);
    if (generation !== readGeneration) return;
    if (list.kind !== 'unverified-list') {
      if (changesOutput) changesOutput.textContent = failureMessage(list);
      if (fileListStatus) fileListStatus.textContent = '一覧を取得できません。';
      if (readStatus) readStatus.textContent = '取得は完了していません。表示済みの内容も未検証です。';
      return;
    }
    if (typeof status.status !== 'string' || status.status !== list.statusAtList) {
      const message = '状態と変更一覧の取得結果が一致しません。状態と変更を再取得してください。';
      clearOutputs(message);
      clearFileList(message);
      return;
    }
    if (changesOutput) changesOutput.textContent = list.raw || '（出力は空です。変更なしの証拠ではありません。）';
    if (!list.statusChanged) displayedSnapshot = list.snapshot;
    currentPage = Number.isSafeInteger(list.page) ? list.page : 0;
    totalPages = Number.isSafeInteger(list.pageCount) ? list.pageCount : 1;
    if (pageLabel) pageLabel.textContent = `${currentPage + 1} / ${totalPages} ページ`;
    if (fileListStatus) fileListStatus.textContent = `このページ: ${list.entries.length} 件。他ページ: ${list.omittedEntries} 件。未対応の行: ${list.unsupportedLines} 件。${list.metadataIncomplete ? '種類を確認できなかった項目があります。' : ''}${list.statusChanged ? '取得中に状態が変わったためファイルを選択できません。' : ''}各ページは再取得され、形式・同期状態と同一時点の結果は未保証です。`;
    if (fileList) for (const entry of list.entries) {
      const item = document.createElement('button');
      item.type = 'button';
      const rename = entry.status === 'R' && typeof entry.previousPath === 'string' ? `${entry.previousPath} → ${entry.path}` : entry.path;
      const suffix = entry.fileKind === 'directory' ? ' （ディレクトリ: 非対応）' : entry.fileKind === 'unknown' ? ' （種類未確認: 非対応）' : entry.fileKind === 'deleted' ? ' （削除パス・元の型未確認）' : '';
      item.textContent = `${entry.status} ${rename}${suffix}`;
      const selectable = (entry.status === 'A' || entry.status === 'M') && entry.fileKind === 'file' ||
        entry.status === 'R' && entry.fileKind === 'file' && typeof entry.previousPath === 'string' ||
        entry.status === 'D' && entry.fileKind === 'deleted';
      item.dataset.selectable = String(selectable && !list.statusChanged);
      item.disabled = true;
      item.addEventListener('click', () => { void showFileDiff(list.snapshot, entry.id, generation); });
      fileButtons.push(item);
      fileList.appendChild(item);
      if (selectable && entry.status !== 'D' && !list.statusChanged && typeof explorer !== 'undefined') {
        const jump = document.createElement('button');
        jump.textContent = 'ツリーで表示';
        jump.disabled = true;
        jumpButtons.push(jump);
        jump.addEventListener('click', () => void explorer.fromChange(entry.id, list.snapshot));
        fileList.appendChild(jump);
      }
    }
    if (typeof explorer !== 'undefined') explorer.filterChanges();
    const rawDiff = await window.diversion.diff();
    if (generation !== readGeneration) return;
    if (rawDiff.kind !== 'unverified') {
      if (diffOutput) diffOutput.textContent = failureMessage(rawDiff);
      const invalidated = rawDiff.kind === 'failure' && rawDiff.snapshotInvalidated === true;
      const syncFailure = '全体差分の取得を完了できなかったため一覧を破棄しました。状態と変更を再取得してください。';
      if (invalidated) clearFileList(syncFailure);
      else if (rawDiff.kind === 'stale') clearFileList('取得中に状態が変わった可能性があります。状態と変更を再取得してください。');
      if (readStatus) readStatus.textContent = invalidated ? syncFailure
        : rawDiff.kind === 'stale' ? '結果に整合しない情報があるため破棄しました。状態と変更を再取得してください。'
          : '全体差分の取得は完了していません。表示済みの内容も未検証です。';
      return;
    }
    if (diffOutput) diffOutput.textContent = rawDiff.output || '（出力は空です。変更なしの証拠ではありません。）';
    const inconsistentStatus = rawDiff.beforeStatus !== list.statusAtList;
    const inconsistentClean = list.cliReportsNoChanges === true && !/^No changes detected(?:\r?\n)?$/u.test(rawDiff.output ?? '');
    if (rawDiff.statusChanged || inconsistentStatus || inconsistentClean) clearFileList('全体差分の取得中に状態が変わった可能性があります。状態と変更を再取得してください。');
    const changed = list.statusChanged || rawDiff.statusChanged === true || inconsistentStatus || inconsistentClean;
    const cliNoChanges = list.cliReportsNoChanges === true && !changed && list.entries.length === 0 &&
      list.unsupportedLines === 0 && list.omittedEntries === 0 && !list.metadataIncomplete;
    const noChangesNotice = '一覧取得時、追跡対象について CLI は変更なしと報告しました。無視されたファイルや取得後の変更は含まず、結果は非原子的です。';
    if (cliNoChanges && fileListStatus) fileListStatus.textContent = noChangesNotice;
    if (readStatus) readStatus.textContent = changed
      ? '取得中に状態が変化しました。結果は未検証で、一貫した内容ではない可能性があります。'
      : cliNoChanges ? noChangesNotice
      : '取得しました。形式と同期状態は未検証であり、一貫した内容は保証されません。';
  } catch {
    if (generation === readGeneration) {
      if (readStatus) readStatus.textContent = 'Diversion の取得に失敗しました。';
      clearFileList('取得に失敗したため一覧を破棄しました。再取得してください。');
    }
  } finally {
    if (generation === readGeneration) reading = false;
    updateControls();
  }
}

async function showFileDiff(snapshot: string, entry: string, generation: number): Promise<void> {
  if (!canReadDiversion() || generation !== readGeneration) return;
  reading = true;
  updateControls();
  if (fileDiff) fileDiff.textContent = '';
  if (fileDiffStatus) fileDiffStatus.textContent = '差分を取得中です。';
  try {
    const result = await window.diversion.fileDiff(snapshot, entry);
    if (generation !== readGeneration) return;
    if (result.kind !== 'unverified-file-diff') {
      const message = failureMessage(result);
      if (result.kind === 'stale' || result.kind === 'failure' && (result.reason === 'stale-selection' || result.snapshotInvalidated === true)) {
        reading = false;
        ++readGeneration;
        clearFileList('一覧を破棄しました。状態と変更を再取得してください。');
        if (fileDiffStatus) fileDiffStatus.textContent = `${message} 状態と変更を再取得してください。`;
      } else if (fileDiffStatus) fileDiffStatus.textContent = message;
      return;
    }
    if (result.statusChanged) {
      reading = false;
      ++readGeneration;
      clearFileList('取得中に状態が変わりました。状態と変更を再取得してください。');
      return;
    }
    if (fileDiff) fileDiff.textContent = result.output || '（出力は空です。差分がないことの証拠ではありません。）';
    if (fileDiffStatus) fileDiffStatus.textContent = result.format === 'deleted-text-unverified'
      ? '削除差分の CLI 生出力です。元の型・形式・同期状態は未確認です。'
      : result.format === 'binary-unsupported'
      ? 'バイナリ差分は表示に対応していません。以下は CLI の生出力です。'
      : 'CLI の生出力です。形式・同期状態は未検証で、同一時点の結果は保証されません。';
  } catch {
    if (generation === readGeneration && fileDiffStatus) fileDiffStatus.textContent = '差分の取得に失敗しました。';
  } finally {
    if (generation === readGeneration) reading = false;
    updateControls();
  }
}

function show(result: WorkspaceSelection, retainSelection = false): void {
  if (result.status === 'valid') {
    selectedWorkspace = true;
    selected.textContent = result.path;
    statusElement.textContent = 'フォルダーを選択しました。';
    statusElement.dataset.kind = 'success';
  } else if (result.status === 'empty') {
    selectedWorkspace = false;
    selected.textContent = '未選択';
    statusElement.textContent = 'プロジェクトフォルダーを選択してください。';
    statusElement.dataset.kind = 'info';
  } else {
    if (!retainSelection) selectedWorkspace = false;
    if (!retainSelection) selected.textContent = result.status === 'invalid' && result.path ? result.path : '未選択';
    statusElement.textContent = result.message;
    statusElement.dataset.kind = 'error';
  }
}

async function syncProjects(recover = false): Promise<void> {
  if (!projectsBox) {
    if (selectedWorkspace) selectTerminal({ id: selected.textContent!, path: selected.textContent!, busy: false });
    return;
  }
  const { projects, activeProjectId, workspace, revision } = await window.workspace.projects();
  projectRevision = revision;
  projectControls.clear();
  for (const [id, view] of terminalViews) {
    const project = projects.find(p => p.id === id);
    if (!project || project.path !== view.path || project.replacement !== view.replacement || project.terminal?.id !== view.sessionId) {
      view.dispose();
      terminalViews.delete(id);
    }
  }
  selectTerminal(projects.find(project => project.id === activeProjectId));
  explorer.reset(activeProjectId, revision);
  if (recover) show(workspace ? { status: 'valid', path: workspace } : { status: 'empty' });
  projectsBox.replaceChildren();
  projectsBox.hidden = projects.length === 0;
  for (const project of projects) {
    const row = document.createElement('div');
    if (project.id === activeProjectId) row.className = 'current';
    const label = document.createElement('button');
    label.className = 'project-name';
    label.textContent = project.name || project.path.split(/[\\/]/).filter(Boolean).pop() || project.path;
    label.title = project.path;
    label.setAttribute('aria-current', String(project.id === activeProjectId));
    label.addEventListener('click', () => void changeProject('activate', project.id));
    const location = document.createElement('div');
    location.className = 'project-path';
    location.textContent = project.path;
    const actions = document.createElement('details');
    const summary = document.createElement('summary');
    summary.textContent = '登録を編集';
    const input = document.createElement('input');
    input.placeholder = '表示名';
    input.setAttribute('aria-label', 'プロジェクトの表示名');
    input.maxLength = 100;
    input.value = project.name ?? '';
    const badge = document.createElement('span');
    badge.className = 'terminal-badge';
    const locked: HTMLButtonElement[] = [];
    projectControls.set(project.id, { badge, locked, initial: terminalLabel(project) });
    actions.append(summary, input);
    row.append(label, badge, location, actions);
    for (const [action, title] of [['rename','名前を保存'], ['replace','再指定'], ['remove','登録解除']]) {
      const control = document.createElement('button');
      control.textContent = title;
      control.dataset.action = action;
      if (action === 'remove' || action === 'replace') {
        locked.push(control);
      }
      control.addEventListener('click', () => void changeProject(action, project.id, action === 'rename' ? input.value : undefined));
      actions.append(control);
    }
    projectsBox.append(row);
  }
}

async function initialize(): Promise<void> {
  updateControls();
  try {
    const selection = await window.workspace.load();
    show(selection);
    await syncProjects();
    if (selection.status === 'invalid') {
      selected.textContent = '未選択';
      statusElement.textContent = selection.message + ' 登録一覧で再指定できます。';
    }
  }
  catch { show({ status: 'error', message: '設定を読み取れません。' }); }
  finally { workspaceSelectionPending = false; updateControls(); }
}

button.addEventListener('click', () => changeProject());
async function changeProject(action?: string, id?: string, name?: string): Promise<void> {
  if (button.disabled) return;
  workspaceSelectionPending = true;
  foreground?.suspend();
  if (projectsBox) explorer.reset(null, -1);
  ++readGeneration;
  reading = false;
  clearOutputs('状態と変更を再取得してください。');
  clearFileList('状態と変更を再取得してください。');
  updateControls();
  try {
    const result = await window.workspace.select(action, id, name);
    if (result) show(result, true);
    await syncProjects();
  } catch {
    try {
      if (!projectsBox) throw new Error('Project list unavailable');
      await syncProjects(true);
    }
    catch { selectTerminal(undefined); show({ status: 'error', message: '選択を確認できません。再読み込みしてください。' }); }
  }
  finally { workspaceSelectionPending = false; updateControls(); }
}

refresh?.addEventListener('click', () => { void refreshDiversion(); });
pagePrev?.addEventListener('click', () => { if (currentPage > 0) void refreshDiversion(currentPage - 1); });
pageNext?.addEventListener('click', () => { if (currentPage + 1 < totalPages) void refreshDiversion(currentPage + 1); });

const terminalStart = document.querySelector<HTMLButtonElement>('#terminal-start');
const terminalStop = document.querySelector<HTMLButtonElement>('#terminal-stop');
const terminalAcknowledge = document.querySelector<HTMLButtonElement>('#terminal-acknowledge');
const terminalStatus = document.querySelector<HTMLElement>('#terminal-status');
const terminalScreen = document.querySelector<HTMLElement>('#terminal-screen');
const projectControls = new Map<string, { badge: HTMLElement; locked: HTMLButtonElement[]; initial: string }>();
type TerminalView = ReturnType<typeof createTerminalView>;
const terminalViews = new Map<string, TerminalView>();
const terminalHandlers = new Map<number, (event: TerminalEventMessage) => void>();
let foreground: TerminalView | undefined;

function exitLabel(value?: TerminalOutcome): string {
  switch (value?.job?.status) {
    case 'failed': return '起動失敗';
    case 'exit': case 'stopped': return '終了済み';
    default: return '終了・要確認';
  }
}

function exitMessage(value?: TerminalOutcome): string {
  switch (value?.job?.status) {
    case 'failed': return `Codex の起動に失敗しました（Windows エラー ${value.job.win32Error}）。`;
    case 'stopped': return '端末を停止しました。子プロセスの終了を確認しました。';
    case 'exit': return `端末は終了しました（コード ${value.exitCode}）。子プロセスの終了を確認しました。`;
    default: return `端末は終了しました（コード ${value?.exitCode ?? '不明'}）。子プロセスの終了は未確認です。`;
  }
}

function terminalLabel(project: ProjectInfo): string {
  if (!project.busy) return '';
  if (project.terminal?.state === 'exited') return exitLabel(project.terminal.exit);
  return project.terminal?.state === 'running' ? '実行中' : '端末を確認';
}

function selectTerminal(project?: ProjectInfo): void {
  if (!terminalScreen || !window.terminal || typeof Terminal === 'undefined' || typeof FitAddon === 'undefined') return;
  foreground = project && terminalViews.get(project.id);
  if (!project) { terminalScreen.replaceChildren(); return; }
  if (!foreground) {
    const host = projectsBox ? document.createElement('div') : terminalScreen;
    if (host !== terminalScreen) terminalScreen.replaceChildren(host);
    foreground = createTerminalView(project, host);
    terminalViews.set(project.id, foreground);
  } else if (foreground.host !== terminalScreen) {
    terminalScreen.replaceChildren(foreground.host);
    foreground.resize();
  }
}

// Each project keeps its own xterm parser, scrollback, input queue and exit state.
// Only the selected view is mounted. Detached views continue to process PTY output.
function createTerminalView(project: ProjectInfo, host: HTMLElement) {
  let currentTerminal = project.terminal?.id ?? null;
  let terminalBusy = project.busy;
  let terminalExited = project.terminal?.state === 'exited';
  let outcome = project.terminal?.exit;
  let starting = false;
  let stopping = project.terminal?.state === 'termination-requested';
  let confirming = false;
  let stopRequestGeneration = 0;
  let terminalMessage = terminalBusy ? (terminalExited ? exitMessage(outcome) : terminalLabel(project) + '。') +
    '再読み込み前の出力は復元できません。' : 'Codex は起動していません。';
  let inputNotice = '';
  let resizeNotice = '';
  let resizeGeneration = 0;
  let pendingOutput = 0;
  let drained: (() => void) | undefined;
  const showTerminalMessage = (message: string): void => {
    terminalMessage = message;
    updateControls();
  };
  const showInputNotice = (message: string): void => {
    inputNotice = message;
    showTerminalMessage(terminalMessage);
  };
  // Keep input ordered and below the main process's 65,536 UTF-16 units / second limit.
  // A rejected write is never retried: delivery may be ambiguous after an IPC error.
  let inputQueue: string[] = [];
  let inputUnits = 0;
  let inputInFlight = false;
  let inputVersion = 0;
  let inputBlocked = false;
  let recentInput: Array<{ at: number; units: number }> = [];
  const resetInput = (): boolean => {
    const pending = inputUnits > 0 || inputInFlight;
    ++inputVersion;
    inputQueue = [];
    inputUnits = 0;
    inputInFlight = false;
    inputBlocked = false;
    recentInput = [];
    return pending;
  };
  const sendInput = async (id: number, version: number): Promise<void> => {
    if (inputInFlight) return;
    inputInFlight = true;
    try {
      while (version === inputVersion && currentTerminal === id && !terminalExited && !inputBlocked && inputQueue.length) {
        const chunk = inputQueue[0];
        const now = Date.now();
        // Record completion rather than invocation: main has already processed the
        // write by then, so IPC latency cannot compress two bursts past its limit.
        recentInput = recentInput.filter(item => now < item.at || now - item.at < 1000);
        if (recentInput.reduce((total, item) => total + item.units, 0) + chunk.length > 60_000) {
          await new Promise<void>(resolve => setTimeout(resolve, Math.max(1, 1000 - (now - recentInput[0].at))));
          continue;
        }
        let accepted = false;
        // The owned runner can block a queued chunk at this write boundary.
        if (!inputBlocked) {
          try { accepted = await window.terminal.write(id, chunk); } catch { /* delivery is unknown */ }
        }
        if (version !== inputVersion || currentTerminal !== id || terminalExited) return;
        if (!accepted) {
          inputQueue = [];
          inputUnits = 0;
          inputBlocked = true;
          showInputNotice('端末への入力を確認できません。未送信の入力を破棄し、このセッションへの入力を停止しました。端末の状態を確認してください。');
          return;
        }
        recentInput.push({ at: Date.now(), units: chunk.length });
        inputQueue.shift();
        inputUnits -= chunk.length;
      }
    } finally {
      if (version === inputVersion) inputInFlight = false;
    }
  };
  const enqueueInput = (data: string): void => {
    if (foreground !== view || workspaceSelectionPending || currentTerminal === null || terminalExited || inputBlocked || !data) return;
    if (inputUnits + data.length > 262_144) {
      showInputNotice('入力待ちの上限を超えたため、今回の入力は送信されませんでした。');
      return;
    }
    for (let offset = 0; offset < data.length;) {
      let end = Math.min(offset + 4096, data.length);
      // Do not split a surrogate pair between IPC calls.
      if (end < data.length && data.charCodeAt(end - 1) >= 0xd800 && data.charCodeAt(end - 1) <= 0xdbff &&
          data.charCodeAt(end) >= 0xdc00 && data.charCodeAt(end) <= 0xdfff) end--;
      inputQueue.push(data.slice(offset, end));
      inputUnits += end - offset;
      offset = end;
    }
    void sendInput(currentTerminal, inputVersion);
  };
  const openScreen = () => {
    const screen = new Terminal({ cursorBlink: true, scrollback: 5000 });
    const fit = new FitAddon.FitAddon();
    screen.loadAddon(fit);
    screen.open(host);
    // Let Chromium dispatch its normal paste event before xterm turns Ctrl+V into a control character.
    screen.attachCustomKeyEventHandler(event => !(
      event.ctrlKey && !event.shiftKey && !event.altKey && !event.metaKey && event.key.toLowerCase() === 'v'
    ));
    fit.fit();
    screen.onData(enqueueInput);
    return { screen, fit };
  };
  let { screen, fit } = openScreen();
  const writeOutput = (data: string) => {
    const target = screen;
    ++pendingOutput;
    target.write(data, () => { if (target === screen && --pendingOutput === 0) drained?.(); });
  };
  const onTerminalEvent = (event: TerminalEventMessage) => {
    if (event.id !== currentTerminal) return;
    if (event.type === 'data' && typeof event.payload === 'string') writeOutput(event.payload);
    else if (event.type === 'overflow') showTerminalMessage('初期出力の一部を表示できませんでした。');
    else if (event.type === 'exit') {
      terminalExited = true;
      resizeNotice = '';
      ++resizeGeneration;
      const pendingInput = resetInput();
      outcome = event.payload as TerminalOutcome | undefined;
      showTerminalMessage(exitMessage(outcome) + (pendingInput ? '送信中または未送信の入力は確認できません。' : ''));
    }
  };
  const resize = (onlyIfChanged = false) => {
    // Keep the requested grid until start returns a PTY that can receive a resize.
    if (starting && currentTerminal === null) return;
    const { cols, rows } = screen;
    fit.fit();
    if (onlyIfChanged && cols === screen.cols && rows === screen.rows && !resizeNotice) return;
    if (currentTerminal === null || terminalExited) return;
    const requestedId = currentTerminal;
    const generation = ++resizeGeneration;
    void (async () => {
      let accepted = false;
      try { accepted = await window.terminal.resize(requestedId, screen.cols, screen.rows); } catch { /* result is unknown */ }
      if (generation !== resizeGeneration || currentTerminal !== requestedId || terminalExited) return;
      resizeNotice = accepted ? '' : '端末サイズの反映を確認できません。ウィンドウのサイズを変更して再試行してください。';
      showTerminalMessage(terminalMessage);
    })();
  };
  const start = async () => {
    starting = true;
    terminalBusy = true;
    updateControls();
    inputNotice = '';
    resizeNotice = '';
    ++resizeGeneration;
    showTerminalMessage('Codex を起動しています。');
    try {
      // reset() alone cannot isolate an old parser with unfinished writes.
      if (pendingOutput) {
        screen.dispose();
        ({ screen, fit } = openScreen());
        pendingOutput = 0;
      }
      fit.fit();
      const result = await window.terminal.start(screen.cols, screen.rows, projectRevision);
      if (typeof result.id === 'number') {
        resetInput();
        screen.reset();
        currentTerminal = result.id;
        outcome = undefined;
        terminalHandlers.set(result.id, onTerminalEvent);
        terminalExited = false;
        stopping = false;
        showTerminalMessage(result.ok ? 'Codex を実行中です。' : '起動に失敗しました。端末の終了を確認しています。');
        if (result.ok) resize(true);
        if (!await window.terminal.activate(result.id)) showTerminalMessage('端末のイベントを受信できません。終了状態は未確認です。');
      } else {
        if (result.error === 'spawn-unconfirmed') {
          showTerminalMessage('端末の起動状態は未確認です。作業領域を変更するプロセスが残っている可能性があります。このプロジェクトでは端末の再起動・再指定・登録解除はできません。アプリの終了・再起動ではプロセスの終了は保証されません。');
          return;
        }
        showTerminalMessage(result.error === 'executable-not-found'
          ? 'Codex CLI が見つかりません。インストールと PATH を確認してください。'
          : 'Codex を起動できません。作業領域と実行環境を確認してください。');
        terminalBusy = false;
      }
    } catch {
      showTerminalMessage('端末の起動状態を確認できません。アプリを終了する前にプロセスを確認してください。');
    } finally {
      starting = false;
      updateControls();
    }
  };
  const stop = async () => {
    if (currentTerminal === null) return;
    stopping = true;
    showTerminalMessage('終了を要求しています。');
    const requestedId = currentTerminal;
    const generation = ++stopRequestGeneration;
    try {
      // The same deadline covers both a lost IPC reply and a missing PTY exit.
      const deadline = new Promise<void>(resolve => {
        setTimeout(() => {
          if (stopping && !terminalExited && currentTerminal === requestedId && generation === stopRequestGeneration) {
            showTerminalMessage('端末の終了を確認できません。タスク マネージャーなどで、この端末の Codex と子プロセスの終了を確認してください。確認できたらアプリを終了して再起動できます。アプリの終了だけではプロセスの終了は保証されません。');
          }
          resolve();
        }, 5000);
      });
      const requested = await Promise.race([window.terminal.stop(requestedId), deadline]);
      if (requested === undefined || terminalExited || currentTerminal !== requestedId) return;
      showTerminalMessage(requested ? '終了を要求しました。終了通知を待っています。' : '終了を要求できません。終了状態は未確認です。');
      if (!requested) stopping = false;
    } catch {
      if (terminalExited || currentTerminal !== requestedId) return;
      showTerminalMessage('終了要求と終了状態を確認できません。再度停止を要求できます。');
      stopping = false;
    } finally { updateControls(); }
  };
  const acknowledge = async () => {
    if (currentTerminal === null) return;
    confirming = true;
    updateControls();
    try {
      // Keep the main-process reservation until the bounded drain finishes.
      if (pendingOutput) {
        await new Promise<void>(resolve => {
          const timer = setTimeout(resolve, 2000);
          drained = () => { clearTimeout(timer); resolve(); };
        });
        drained = undefined;
        if (pendingOutput) showTerminalMessage('出力の一部を表示できなかった可能性があります。' + exitMessage(outcome));
      }
      if (await window.terminal.acknowledge(currentTerminal)) {
        resetInput();
        terminalHandlers.delete(currentTerminal);
        currentTerminal = null;
        terminalBusy = false;
        terminalExited = false;
        showTerminalMessage((pendingOutput ? '出力の一部を表示できなかった可能性があります。' : '') +
          (exitLabel(outcome) === '終了・要確認' ? '子プロセスの終了は未確認です。' : '') + '新しい端末を起動できます。');
      }
    } catch { showTerminalMessage('確認結果を取得できません。もう一度確認してください。'); }
    finally { confirming = false; updateControls(); }
  };

  const view = {
    host, path: project.path, replacement: project.replacement, start, stop, acknowledge, resize,
    get sessionId() { return currentTerminal ?? undefined; },
    get starting() { return starting; },
    get busy() { return terminalBusy; },
    get canStop() { return currentTerminal !== null && !terminalExited && !stopping; },
    get canConfirm() { return terminalExited && !confirming; },
    get risk() { return terminalExited && exitLabel(outcome) === '終了・要確認'; },
    get message() { return [terminalMessage, inputNotice, resizeNotice].filter(Boolean).join(' '); },
    get label() {
      if (!terminalBusy) return '';
      if (starting) return '起動中';
      if (terminalExited) return exitLabel(outcome);
      if (stopping) return '終了要求中';
      return currentTerminal === null ? '端末を確認' : '実行中';
    },
    suspend() {
      ++resizeGeneration;
      if (inputInFlight || inputUnits) {
        ++inputVersion;
        inputQueue = [];
        inputUnits = 0;
        inputInFlight = false;
        showInputNotice('切替時に未送信の入力を破棄しました。送信中だった入力を確認してください。');
      }
    },
    dispose() {
      resetInput();
      if (currentTerminal !== null) terminalHandlers.delete(currentTerminal);
      screen.dispose();
    }
  };
  if (currentTerminal !== null && !terminalExited) {
    terminalHandlers.set(currentTerminal, onTerminalEvent);
    void window.terminal.activate(currentTerminal).catch(() => showTerminalMessage('端末に再接続できません。'));
  }
  return view;
}

terminalStart?.addEventListener('click', () => !terminalStart.disabled && foreground?.start());
terminalStop?.addEventListener('click', () => !terminalStop.disabled && foreground?.stop());
terminalAcknowledge?.addEventListener('click', () => !terminalAcknowledge.disabled && foreground?.acknowledge());
if (terminalScreen && window.terminal) {
  window.terminal.onEvent(event => terminalHandlers.get(event.id)?.(event));
  if (typeof ResizeObserver !== 'undefined') {
    new ResizeObserver(() => {
      if (!workspaceSelectionPending) foreground?.resize(true);
    }).observe(terminalScreen);
  } else {
    window.addEventListener('resize', () => foreground?.resize());
  }
}

void initialize();
