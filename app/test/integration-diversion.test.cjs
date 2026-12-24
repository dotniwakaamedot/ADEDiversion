const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { EventEmitter } = require('node:events');

const deferred = () => {
  let resolve;
  const promise = new Promise(done => { resolve = done; });
  return { promise, resolve };
};

async function harness(defaultPath = async () => undefined) {
  const handlers = new Map();
  const app = new EventEmitter();
  app.requestSingleInstanceLock = () => true;
  app.whenReady = () => Promise.resolve();
  app.getPath = () => 'C:\\profile';
  app.quit = () => {};
  app.exit = code => { app.exitCode = code; };
  const requests = [];
  const dialogs = [];
  let warning;
  let disposeResult = true;
  let saveResult;
  class FakeWindow extends EventEmitter {
    constructor() {
      super();
      this.webContents = new EventEmitter();
      this.webContents.mainFrame = {};
      this.webContents.setWindowOpenHandler = () => {};
      FakeWindow.instance = this;
    }
    loadFile() { return Promise.resolve(); }
    static getAllWindows() { return [FakeWindow.instance]; }
  }
  class FakeSettings {
    load() { return Promise.resolve({ status: 'valid', path: 'C:\\first' }); }
    save(folder) { return Promise.resolve(saveResult ?? { status: 'valid', path: folder }); }
  }
  class FakeClient {
    status(cwd) { const call = deferred(); requests.push({ cwd, call, kind: 'status' }); return call.promise; }
    changes(cwd) { const call = deferred(); requests.push({ cwd, call, kind: 'changes' }); return call.promise; }
    diff(cwd) { const call = deferred(); requests.push({ cwd, call, kind: 'diff' }); return call.promise; }
    listFiles(cwd, page) { const call = deferred(); requests.push({ cwd, page, call, kind: 'files' }); return call.promise; }
    diffFile(cwd, snapshot, entry) { const call = deferred(); requests.push({ cwd, call, kind: 'file-diff', snapshot, entry }); return call.promise; }
    dispose() { return Promise.resolve(disposeResult); }
  }
  const electron = {
    app, BrowserWindow: FakeWindow,
    ipcMain: { handle: (name, handler) => handlers.set(name, handler) },
    dialog: {
      showOpenDialog(_owner, options) { const dialog = deferred(); dialog.options = options; dialogs.push(dialog); return dialog.promise; },
      showMessageBox(options) { warning = options.message; return Promise.resolve({ response: 0 }); }
    }
  };
  const modules = {
    electron, 'node:path': require('node:path'), './settings': { Settings: FakeSettings },
    './reader-pool': require('../dist/reader-pool.js'),
    './workspace-coordinator': require('../dist/workspace-coordinator.js'),
    './dialog-default': { dialogDefaultPath: defaultPath },
    './diversion/client': { DiversionClient: FakeClient }
  };
  const source = fs.readFileSync(path.join(__dirname, '../dist/main.js'), 'utf8');
  vm.runInNewContext(source, { exports: {}, require: name => modules[name], __dirname: 'C:\\app' });
  await new Promise(resolve => setImmediate(resolve));
  const win = FakeWindow.instance;
  const event = { sender: win.webContents, senderFrame: win.webContents.mainFrame };
  return { handlers, app, event, requests, dialogs, get warning() { return warning; }, set disposeResult(value) { disposeResult = value; }, set saveResult(value) { saveResult = value; } };
}

test('default validation holds selection reservation and cancel/save failure preserves current workspace', async () => {
  const validation=deferred(); let calls=0;
  const h=await harness(async workspace => { calls++; assert.equal(workspace,'C:\\first'); return calls===1 ? validation.promise : workspace; });
  await h.handlers.get('workspace:load')(h.event);
  const first=h.handlers.get('workspace:select')(h.event);
  assert.equal((await h.handlers.get('workspace:select')(h.event)).status,'error');
  assert.equal((await h.handlers.get('diversion:status')(h.event)).kind,'unavailable');
  validation.resolve('C:\\first'); await new Promise(resolve=>setImmediate(resolve));
  assert.equal(h.dialogs[0].options.defaultPath,'C:\\first');
  h.dialogs[0].resolve({canceled:true,filePaths:[]}); assert.equal(await first,null);
  h.saveResult={status:'error',message:'save failed'};
  const second=h.handlers.get('workspace:select')(h.event); await new Promise(resolve=>setImmediate(resolve));
  h.dialogs[1].resolve({canceled:false,filePaths:['C:\\other']}); assert.equal((await second).status,'error');
  const read=h.handlers.get('diversion:status')(h.event); assert.equal(h.requests[0].cwd,'C:\\first');
  h.requests[0].call.resolve({kind:'unverified',status:'ok'}); await read;
});

test('IPC は選択済みパスだけを使い、不正な送信元と新しい選択前の結果を拒否する', async () => {
  const h = await harness();
  assert.equal((await h.handlers.get('workspace:load')(h.event)).status, 'valid');
  await assert.rejects(h.handlers.get('diversion:status')({ sender: {}, senderFrame: {} }), /Untrusted/);
  const first = h.handlers.get('diversion:status')(h.event, 'C:\\untrusted');
  assert.equal(h.requests[0].cwd, 'C:\\first');
  const select = h.handlers.get('workspace:select')(h.event);
  assert.equal((await h.handlers.get('diversion:diff')(h.event)).kind, 'unavailable');
  h.requests[0].call.resolve({ kind: 'unverified', status: '古い状態' });
  assert.equal((await first).kind, 'stale');
  await new Promise(resolve => setImmediate(resolve));
  h.dialogs[0].resolve({ canceled: false, filePaths: ['C:\\second'] });
  assert.equal((await select).path, 'C:\\second');
  const second = h.handlers.get('diversion:changes')(h.event);
  assert.equal(h.requests[1].cwd, 'C:\\second');
  h.requests[1].call.resolve({ kind: 'unverified', output: '変更' });
  assert.equal((await second).output, '変更');
});

test('ページ IPC は不正値を拒否し、有効な番号だけを選択済み領域に渡す', async () => {
  const h = await harness();
  await h.handlers.get('workspace:load')(h.event);
  for (const page of [-1, 1.5, 10001, NaN, '1', null]) {
    assert.equal((await h.handlers.get('diversion:files')(h.event, page)).kind, 'unavailable');
  }
  assert.equal(h.requests.length, 0);
  const request = h.handlers.get('diversion:files')(h.event, 2);
  assert.equal(h.requests[0].cwd, 'C:\\first'); assert.equal(h.requests[0].page, 2);
  h.requests[0].call.resolve({ kind: 'failure', reason: 'stale-selection' });
  assert.equal((await request).reason, 'stale-selection');
});

test('同じ種類の古い結果は新しい要求を上書きできず、終了未確認を通知する', async () => {
  const h = await harness();
  await h.handlers.get('workspace:load')(h.event);
  const oldRead = h.handlers.get('diversion:status')(h.event);
  const newRead = h.handlers.get('diversion:status')(h.event);
  h.requests[1].call.resolve({ kind: 'unverified', status: '新しい' });
  assert.equal((await newRead).status, '新しい');
  h.requests[0].call.resolve({ kind: 'unverified', status: '古い' });
  assert.equal((await oldRead).kind, 'stale');
  h.disposeResult = false;
  let prevented = false;
  h.app.emit('before-quit', { preventDefault() { prevented = true; } });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(prevented, true);
  assert.match(h.warning, /終了を確認できません/);
  assert.equal(h.app.exitCode, 0);
});

test('画面は生出力をテキストとして表示し、選択変更前の応答を破棄する', async () => {
  const elements = {};
  for (const id of ['#status', '#selected', '#select', '#refresh', '#read-status', '#dv-status', '#dv-changes', '#dv-diff']) {
    elements[id] = { textContent: '', dataset: {}, disabled: false, addEventListener(_event, handler) { this.click = handler; } };
  }
  const firstStatus = deferred();
  let readCount = 0;
  const context = {
    document: { querySelector: id => elements[id] },
    window: {
      workspace: { load: async () => ({ status: 'valid', path: 'C:\\first' }), select: async () => ({ status: 'valid', path: 'C:\\second' }) },
      diversion: {
        status: async () => { if (++readCount === 1) return firstStatus.promise; return { kind: 'unverified', status: '<img src=x>' }; },
        changes: async () => ({ kind: 'unverified', output: '' }),
        files: async () => ({ kind: 'unverified-list', snapshot: 's', entries: [], unsupportedLines: 0, omittedEntries: 0, metadataIncomplete: false, statusChanged: false, statusAtList: '<img src=x>', raw: '' }),
        diff: async () => ({ kind: 'failure', reason: 'timeout' })
      }
    }
  };
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../dist/renderer.js'), 'utf8'), context);
  await new Promise(resolve => setImmediate(resolve));
  elements['#refresh'].click();
  await elements['#select'].click();
  firstStatus.resolve({ kind: 'unverified', status: '古い状態' });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(elements['#dv-status'].textContent, '');
  elements['#refresh'].click();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(elements['#dv-status'].textContent, '<img src=x>');
  assert.match(elements['#dv-changes'].textContent, /変更なしの証拠ではありません/);
  assert.match(elements['#dv-diff'].textContent, /時間切れ/);
  assert.match(elements['#read-status'].textContent, /完了していません/);
});

test('状態取得の失敗や同期エラーと各 IPC の例外は不完全な一覧を残さない', async () => {
  for (const failureAt of ['status-result', 'status', 'files', 'diff', 'sync-error']) {
    const elements = {};
    const makeElement = () => ({ textContent: '', dataset: {}, disabled: false, children: [],
      addEventListener(_event, handler) { this.click = handler; },
      appendChild(child) { this.children.push(child); }, replaceChildren() { this.children = []; }
    });
    for (const id of ['#status', '#selected', '#select', '#refresh', '#read-status', '#dv-status', '#dv-changes', '#dv-diff', '#file-list', '#file-list-status', '#file-diff', '#file-diff-status']) elements[id] = makeElement();
    const context = {
      document: { querySelector: id => elements[id], createElement: () => makeElement() },
      window: {
        workspace: { load: async () => ({ status: 'valid', path: 'C:\\first' }), select: async () => null },
        diversion: {
          status: async () => {
            if (failureAt === 'status') throw new Error('IPC error');
            if (failureAt === 'status-result') return { kind: 'failure', reason: 'launch' };
            return { kind: 'unverified', status: 'status' };
          },
          files: async () => {
            if (failureAt === 'files') throw new Error('IPC error');
            return { kind: 'unverified-list', snapshot: 's', entries: [{ id: 'f', path: 'a', status: 'M', fileKind: 'file' }], unsupportedLines: 0, omittedEntries: 0, metadataIncomplete: false, statusChanged: false, statusAtList: 'status', raw: 'M\ta' };
          },
          diff: async () => {
            if (failureAt === 'sync-error') return { kind: 'failure', reason: 'sync-error', snapshotInvalidated: true };
            throw new Error('IPC error');
          }
        }
      }
    };
    vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../dist/renderer.js'), 'utf8'), context);
    await new Promise(resolve => setImmediate(resolve));
    elements['#refresh'].click();
    await new Promise(resolve => setImmediate(resolve));
    if (failureAt === 'sync-error') {
      assert.match(elements['#dv-diff'].textContent, /同期エラー/);
      assert.match(elements['#file-list-status'].textContent, /再取得/);
    } else {
      assert.match(elements['#file-list-status'].textContent, failureAt === 'status-result' ? /一覧を取得できません/ : /取得に失敗したため一覧を破棄しました/);
    }
    assert.notEqual(elements['#file-list-status'].textContent, '取得中です。');
    assert.equal(elements['#file-list'].children.length, 0);
    assert.equal(elements['#refresh'].disabled, false);
  }
});

test('選択変更前の遅延した失敗や例外で新しい一覧表示を上書きしない', async () => {
  for (const reject of [false, true]) {
    const elements = {};
    for (const id of ['#status', '#selected', '#select', '#refresh', '#read-status', '#dv-status', '#dv-changes', '#dv-diff', '#file-list-status']) {
      elements[id] = { textContent: '', dataset: {}, disabled: false, addEventListener(_event, handler) { this.click = handler; } };
    }
    let resolveOld, rejectOld;
    const oldStatus = new Promise((resolve, rejectPromise) => { resolveOld = resolve; rejectOld = rejectPromise; });
    const context = {
      document: { querySelector: id => elements[id] },
      window: {
        workspace: { load: async () => ({ status: 'valid', path: 'C:\\first' }), select: async () => ({ status: 'valid', path: 'C:\\second' }) },
        diversion: { status: () => oldStatus }
      }
    };
    vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../dist/renderer.js'), 'utf8'), context);
    await new Promise(resolve => setImmediate(resolve));
    elements['#refresh'].click();
    await elements['#select'].click();
    const newListMessage = elements['#file-list-status'].textContent;
    if (reject) rejectOld(new Error('late IPC error'));
    else resolveOld({ kind: 'failure', reason: 'launch' });
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(elements['#file-list-status'].textContent, newListMessage);
    assert.doesNotMatch(elements['#file-list-status'].textContent, /一覧を取得できません|一覧を破棄しました/);
  }
});

test('管理外フォルダーの状態取得失敗を理由付きで表示し、差分取得へ進まない', async () => {
  const elements = {};
  for (const id of ['#status', '#selected', '#select', '#refresh', '#read-status', '#dv-status', '#dv-changes', '#dv-diff']) {
    elements[id] = { textContent: '', dataset: {}, disabled: false, addEventListener(_event, handler) { this.click = handler; } };
  }
  let filesCalls = 0;
  const context = {
    document: { querySelector: id => elements[id] },
    window: {
      workspace: { load: async () => ({ status: 'valid', path: 'C:\\not-a-repository' }), select: async () => null },
      diversion: {
        status: async () => ({ kind: 'failure', reason: 'not-repository', exitCode: 3 }),
        files: async () => { filesCalls++; throw new Error('must not read diff'); }
      }
    }
  };
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../dist/renderer.js'), 'utf8'), context);
  await new Promise(resolve => setImmediate(resolve));
  elements['#refresh'].click();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(elements['#dv-status'].textContent, '選択したフォルダーは Diversion の作業領域ではありません。');
  assert.match(elements['#read-status'].textContent, /取得は完了していません/);
  assert.equal(elements['#dv-changes'].textContent, '');
  assert.equal(filesCalls, 0);
});

test('未分類 CLI 失敗は原因を断定せず確認先を示し、終了未確認とは区別する', async () => {
  for (const reason of ['exit', 'diagnostic', 'termination-unconfirmed']) {
    const elements = {};
    for (const id of ['#status', '#selected', '#select', '#refresh', '#read-status', '#dv-status', '#dv-changes', '#dv-diff']) {
      elements[id] = { textContent: '', dataset: {}, disabled: false, addEventListener(_event, handler) { this.click = handler; } };
    }
    let filesCalls = 0;
    const context = {
      document: { querySelector: id => elements[id] },
      window: {
        workspace: { load: async () => ({ status: 'valid', path: 'C:\\workspace' }), select: async () => null },
        diversion: {
          status: async () => ({ kind: 'failure', reason, exitCode: 23, stderr: 'SECRET_TOKEN_SHOULD_NOT_BE_VISIBLE' }),
          files: async () => { filesCalls++; throw new Error('must not read diff'); }
        }
      }
    };
    vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../dist/renderer.js'), 'utf8'), context);
    await new Promise(resolve => setImmediate(resolve));
    elements['#refresh'].click();
    await new Promise(resolve => setImmediate(resolve));
    const message = elements['#dv-status'].textContent;
    assert.doesNotMatch(message, /SECRET_TOKEN_SHOULD_NOT_BE_VISIBLE/);
    assert.match(elements['#read-status'].textContent, /取得は完了していません/);
    assert.equal(filesCalls, 0);
    if (reason === 'termination-unconfirmed') {
      assert.match(message, /終了を確認できません/);
      assert.doesNotMatch(message, /再試行|再取得|サインイン/);
    } else {
      assert.match(message, /原因は特定できません/);
      assert.match(message, /サインイン状態/);
      assert.match(message, /ネットワーク接続/);
      assert.match(message, /アクセス権/);
      assert.doesNotMatch(message, /認証不足|サインインしてください/);
      if (reason === 'exit') assert.match(message, /終了コード 23/);
    }
  }
});

test('ルートを確認できない一般・子フォルダーは理由を表示し一覧を取得しない', async () => {
  for (const selectedPath of ['C:\\ordinary-folder', 'C:\\workspace\\child']) {
    const elements = {};
    for (const id of ['#status', '#selected', '#select', '#refresh', '#read-status', '#dv-status', '#dv-changes', '#dv-diff']) {
      elements[id] = { textContent: '', dataset: {}, disabled: false, addEventListener(_event, handler) { this.click = handler; } };
    }
    let filesCalls = 0;
    const context = {
      document: { querySelector: id => elements[id] },
      window: {
        workspace: { load: async () => ({ status: 'valid', path: selectedPath }), select: async () => null },
        diversion: {
          status: async () => ({ kind: 'failure', reason: 'unconfirmed-workspace-root' }),
          files: async () => { filesCalls++; throw new Error('must not read diff'); }
        }
      }
    };
    vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../dist/renderer.js'), 'utf8'), context);
    await new Promise(resolve => setImmediate(resolve));
    elements['#refresh'].click();
    await new Promise(resolve => setImmediate(resolve));
    assert.match(elements['#dv-status'].textContent, /ルートと確認できません/);
    assert.match(elements['#read-status'].textContent, /取得は完了していません/);
    assert.equal(elements['#dv-changes'].textContent, '');
    assert.equal(filesCalls, 0);
  }
});

test('CLI の変更なし報告は限定的に表示し、未確認・変化・古い結果では表示しない', async () => {
  const elements = {};
  for (const id of ['#status', '#selected', '#select', '#refresh', '#read-status', '#dv-status', '#dv-changes', '#dv-diff', '#file-list-status', '#file-diff-status']) {
    elements[id] = { textContent: '', dataset: {}, disabled: false, addEventListener(_event, handler) { this.click = handler; } };
  }
  let reported = true;
  let changed = false;
  let diffOutput = 'No changes detected';
  let diffBeforeStatus = 'status';
  let delayed;
  const context = {
    document: { querySelector: id => elements[id] },
    window: {
      workspace: { load: async () => ({ status: 'valid', path: 'C:\\first' }), select: async () => ({ status: 'valid', path: 'C:\\second' }) },
      diversion: {
        status: async () => ({ kind: 'unverified', status: 'status' }),
        files: async () => delayed ? delayed.promise : ({ kind: 'unverified-list', snapshot: 's', entries: [], unsupportedLines: 0, omittedEntries: 0, metadataIncomplete: false, statusChanged: false, cliReportsNoChanges: reported, statusAtList: 'status', raw: 'No changes detected' }),
        diff: async () => ({ kind: 'unverified', output: diffOutput, beforeStatus: diffBeforeStatus, statusChanged: changed })
      }
    }
  };
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../dist/renderer.js'), 'utf8'), context);
  await new Promise(resolve => setImmediate(resolve));
  const run = async () => { elements['#refresh'].click(); await new Promise(resolve => setImmediate(resolve)); };
  await run();
  for (const id of ['#read-status', '#file-list-status']) {
    assert.match(elements[id].textContent, /一覧取得時、追跡対象について CLI は変更なしと報告/);
    assert.match(elements[id].textContent, /無視されたファイルや取得後の変更は含まず、結果は非原子的/);
  }
  reported = false;
  await run();
  assert.doesNotMatch(elements['#read-status'].textContent, /CLI は変更なしと報告/);
  assert.doesNotMatch(elements['#file-list-status'].textContent, /CLI は変更なしと報告/);
  reported = true;
  changed = true;
  await run();
  assert.match(elements['#read-status'].textContent, /状態が変化/);
  assert.doesNotMatch(elements['#file-list-status'].textContent, /CLI は変更なしと報告/);
  changed = false;
  diffOutput = 'diff --git a/file b/file';
  await run();
  assert.match(elements['#read-status'].textContent, /状態が変化/);
  assert.doesNotMatch(elements['#file-list-status'].textContent, /CLI は変更なしと報告/);
  diffOutput = 'No changes detected';
  diffBeforeStatus = '異なる状態';
  await run();
  assert.match(elements['#read-status'].textContent, /状態が変化/);
  assert.doesNotMatch(elements['#file-list-status'].textContent, /CLI は変更なしと報告/);
  diffBeforeStatus = 'status';
  delayed = deferred();
  elements['#refresh'].click();
  await new Promise(resolve => setImmediate(resolve));
  await elements['#select'].click();
  delayed.resolve({ kind: 'unverified-list', snapshot: 's', entries: [], unsupportedLines: 0, omittedEntries: 0, metadataIncomplete: false, statusChanged: false, cliReportsNoChanges: true, raw: 'No changes detected' });
  await new Promise(resolve => setImmediate(resolve));
  assert.doesNotMatch(elements['#read-status'].textContent, /CLI は変更なしと報告/);
  assert.doesNotMatch(elements['#file-list-status'].textContent, /CLI は変更なしと報告/);
});

test('状態と後続一覧が異なる場合、clean と変更一覧を表示せず再取得できる', async () => {
  const elements = {};
  const makeElement = () => ({ textContent: '', dataset: {}, disabled: false, children: [],
    addEventListener(_event, handler) { this.click = handler; },
    appendChild(child) { this.children.push(child); }, replaceChildren() { this.children = []; }
  });
  for (const id of ['#status', '#selected', '#select', '#refresh', '#read-status', '#dv-status', '#dv-changes', '#dv-diff', '#file-list', '#file-list-status', '#file-diff', '#file-diff-status']) elements[id] = makeElement();
  let listStatus = 'new status', clean = true, diffCalls = 0;
  const context = {
    document: { querySelector: id => elements[id], createElement: () => makeElement() },
    window: {
      workspace: { load: async () => ({ status: 'valid', path: 'C:\\first' }), select: async () => null },
      diversion: {
        status: async () => ({ kind: 'unverified', status: 'old status' }),
        files: async () => ({ kind: 'unverified-list', snapshot: 's',
          entries: clean ? [] : [{ id: 'f', path: 'file.txt', status: 'M', fileKind: 'file' }],
          unsupportedLines: 0, omittedEntries: 0, metadataIncomplete: false, statusChanged: false,
          cliReportsNoChanges: clean, statusAtList: listStatus, raw: clean ? 'No changes detected' : 'M\tfile.txt' }),
        diff: async () => { diffCalls++; return { kind: 'unverified', output: 'No changes detected', beforeStatus: 'old status', statusChanged: false }; }
      }
    }
  };
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../dist/renderer.js'), 'utf8'), context);
  await new Promise(resolve => setImmediate(resolve));
  for (const isClean of [true, false]) {
    clean = isClean;
    elements['#refresh'].click();
    await new Promise(resolve => setImmediate(resolve));
    assert.match(elements['#read-status'].textContent, /一致しません/);
    assert.match(elements['#file-list-status'].textContent, /一致しません/);
    assert.equal(elements['#dv-status'].textContent, '');
    assert.equal(elements['#dv-changes'].textContent, '');
    assert.equal(elements['#file-list'].children.length, 0);
    assert.equal(diffCalls, 0);
    assert.equal(elements['#refresh'].disabled, false);
  }
  listStatus = 'old status';
  clean = true;
  elements['#refresh'].click();
  await new Promise(resolve => setImmediate(resolve));
  assert.match(elements['#read-status'].textContent, /CLI は変更なしと報告/);
  assert.equal(diffCalls, 1);
});

test('clean 一覧直後の全体差分の出力や状態が矛盾した場合は一覧権限ごと失効する', async () => {
  for (const raw of [
    { beforeStatus: 'clean-status', output: 'diff --git a/file b/file' },
    { beforeStatus: 'changed-status', output: 'No changes detected' }
  ]) {
    const h = await harness();
    await h.handlers.get('workspace:load')(h.event);
    const list = h.handlers.get('diversion:files')(h.event);
    // A contradictory mocked entry is intentional: verify that capability revocation
    // also protects an in-flight request if any entries were already authorized.
    h.requests[0].call.resolve({ kind: 'unverified-list', snapshot: 's', entries: [{ id: 'f', path: 'a', status: 'M', fileKind: 'file' }], statusChanged: false, cliReportsNoChanges: true, statusAtList: 'clean-status', raw: 'No changes detected', unsupportedLines: 0, omittedEntries: 0, metadataIncomplete: false });
    await list;
    const detail = h.handlers.get('diversion:file-diff')(h.event, 's', 'f');
    const diff = h.handlers.get('diversion:diff')(h.event);
    h.requests[2].call.resolve({ kind: 'unverified', ...raw, afterStatus: raw.beforeStatus, statusChanged: false });
    assert.equal((await diff).kind, 'stale');
    h.requests[1].call.resolve({ kind: 'unverified-file-diff', output: 'old', statusChanged: false, format: 'unverified' });
    assert.equal((await detail).kind, 'stale');
    assert.equal((await h.handlers.get('diversion:file-diff')(h.event, 's', 'f')).kind, 'stale');
  }
});

test('dirty 一覧の後に未解決 merge が現れたら詳細取得中でも一覧権限を失効する', async () => {
  const h = await harness();
  await h.handlers.get('workspace:load')(h.event);
  const list = h.handlers.get('diversion:files')(h.event);
  h.requests[0].call.resolve({ kind: 'unverified-list', snapshot: 's', entries: [{ id: 'f', path: 'a', status: 'M', fileKind: 'file' }], statusChanged: false, cliReportsNoChanges: false, statusAtList: 'dirty', raw: 'M\ta', unsupportedLines: 0, omittedEntries: 0, metadataIncomplete: false });
  await list;
  const detail = h.handlers.get('diversion:file-diff')(h.event, 's', 'f');
  const diff = h.handlers.get('diversion:diff')(h.event);
  h.requests[2].call.resolve({ kind: 'unverified', beforeStatus: 'dirty\nunresolved merge', afterStatus: 'dirty\nunresolved merge', output: 'diff', statusChanged: false });
  assert.equal((await diff).kind, 'stale');
  h.requests[1].call.resolve({ kind: 'unverified-file-diff', output: 'old', statusChanged: false, format: 'unverified' });
  assert.equal((await detail).kind, 'stale');
  assert.equal((await h.handlers.get('diversion:file-diff')(h.event, 's', 'f')).kind, 'stale');
});

test('ファイル差分は最新一覧の file ID のみ受け付け、選択が始まると古い結果を破棄する', async () => {
  const h = await harness();
  await h.handlers.get('workspace:load')(h.event);
  const listing = h.handlers.get('diversion:files')(h.event);
  h.requests[0].call.resolve({ kind: 'unverified-list', snapshot: 's1', statusChanged: false, entries: [
    { id: 'f', path: 'x.txt', status: 'A', fileKind: 'file' },
    { id: 'd', path: 'folder', status: 'A', fileKind: 'directory' },
    { id: 'u', path: 'unknown', status: 'M', fileKind: 'unknown' }
  ], raw: '', unsupportedLines: 1, omittedEntries: 2, metadataIncomplete: true });
  assert.equal((await listing).kind, 'unverified-list');
  for (const id of ['d', 'u', 'x.txt', 'unknown']) {
    assert.equal((await h.handlers.get('diversion:file-diff')(h.event, 's1', id)).kind, 'stale');
  }
  assert.equal(h.requests.length, 1);
  await assert.rejects(h.handlers.get('diversion:file-diff')({ sender: {}, senderFrame: {} }, 's1', 'f'), /Untrusted/);
  const detail = h.handlers.get('diversion:file-diff')(h.event, 's1', 'f');
  assert.equal(h.requests[1].cwd, 'C:\\first');
  assert.equal(h.requests[1].entry, 'f');
  const select = h.handlers.get('workspace:select')(h.event);
  h.requests[1].call.resolve({ kind: 'unverified-file-diff', output: 'old', statusChanged: false, format: 'unverified' });
  assert.equal((await detail).kind, 'stale');
  await new Promise(resolve => setImmediate(resolve));
  h.dialogs[0].resolve({ canceled: true, filePaths: [] });
  await select;
  assert.equal((await h.handlers.get('diversion:file-diff')(h.event, 's1', 'f')).kind, 'stale');
});

test('rename と削除は確認済みの組合せだけ許可し、不明な対象は拒否する', async () => {
  const h = await harness();
  await h.handlers.get('workspace:load')(h.event);
  const listing = h.handlers.get('diversion:files')(h.event);
  h.requests[0].call.resolve({ kind: 'unverified-list', snapshot: 's', statusChanged: false, entries: [
    { id: 'r', path: 'new', previousPath: 'old', status: 'R', fileKind: 'file' },
    { id: 'd', path: 'removed', status: 'D', fileKind: 'deleted' },
    { id: 'r-missing', path: 'new', status: 'R', fileKind: 'file' },
    { id: 'd-unknown', path: 'removed', status: 'D', fileKind: 'unknown' },
    { id: 'wrong', path: 'a', status: 'A', fileKind: 'deleted' }
  ], raw: '', unsupportedLines: 0, omittedEntries: 0, metadataIncomplete: false, cliReportsNoChanges: false, statusAtList: 'status' });
  await listing;
  for (const id of ['r-missing', 'd-unknown', 'wrong']) {
    assert.equal((await h.handlers.get('diversion:file-diff')(h.event, 's', id)).kind, 'stale');
  }
  assert.equal(h.requests.length, 1);
  for (const id of ['r', 'd']) {
    const detail = h.handlers.get('diversion:file-diff')(h.event, 's', id);
    const request = h.requests.at(-1);
    assert.equal(request.entry, id);
    request.call.resolve({ kind: 'unverified-file-diff', output: 'diff', statusChanged: false, format: 'unverified' });
    assert.equal((await detail).kind, 'unverified-file-diff');
  }
});

test('個別差分で一覧が失効したとき同じ一覧の他項目を IPC で拒否する', async () => {
  const h = await harness(); await h.handlers.get('workspace:load')(h.event);
  const listing = h.handlers.get('diversion:files')(h.event);
  h.requests[0].call.resolve({ kind: 'unverified-list', snapshot: 's', statusChanged: false, entries: [
    { id: 'd', path: 'removed', status: 'D', fileKind: 'deleted' },
    { id: 'm', path: 'changed', status: 'M', fileKind: 'file' }
  ], raw: '', unsupportedLines: 0, omittedEntries: 0, metadataIncomplete: false, statusAtList: 'status' });
  await listing;
  const detail = h.handlers.get('diversion:file-diff')(h.event, 's', 'd');
  h.requests[1].call.resolve({ kind: 'failure', reason: 'unsupported-path', snapshotInvalidated: true });
  assert.equal((await detail).snapshotInvalidated, true);
  assert.equal((await h.handlers.get('diversion:file-diff')(h.event, 's', 'm')).kind, 'stale');
  assert.equal(h.requests.length, 2);
});

test('古い個別差分の失効通知は後から取得したページの権限を失効させない', async () => {
  const h = await harness(); await h.handlers.get('workspace:load')(h.event);
  const first = h.handlers.get('diversion:files')(h.event, 0);
  h.requests[0].call.resolve({ kind: 'unverified-list', snapshot: 's1', statusChanged: false, entries: [{ id: 'd', path: 'removed', status: 'D', fileKind: 'deleted' }], raw: '', unsupportedLines: 0, omittedEntries: 0, metadataIncomplete: false, statusAtList: 'status' });
  await first;
  const detail = h.handlers.get('diversion:file-diff')(h.event, 's1', 'd');
  const second = h.handlers.get('diversion:files')(h.event, 1);
  h.requests[2].call.resolve({ kind: 'unverified-list', snapshot: 's2', statusChanged: false, entries: [{ id: 'm', path: 'changed', status: 'M', fileKind: 'file' }], raw: '', unsupportedLines: 0, omittedEntries: 0, metadataIncomplete: false, statusAtList: 'status' });
  assert.equal((await second).kind, 'unverified-list');
  h.requests[1].call.resolve({ kind: 'failure', reason: 'unsupported-path', snapshotInvalidated: true });
  assert.equal((await detail).kind, 'stale');
  const newer = h.handlers.get('diversion:file-diff')(h.event, 's2', 'm');
  h.requests[3].call.resolve({ kind: 'unverified-file-diff', output: 'diff', format: 'unverified', statusChanged: false });
  assert.equal((await newer).kind, 'unverified-file-diff');
});

test('画面は未確認の項目を選択不可にし、バイナリと一覧の制限を明示する', async () => {
  const elements = {};
  const makeElement = () => ({ textContent: '', dataset: {}, disabled: false, children: [],
    addEventListener(_event, handler) { this.click = handler; },
    appendChild(child) { this.children.push(child); }, replaceChildren() { this.children = []; }
  });
  for (const id of ['#status', '#selected', '#select', '#refresh', '#read-status', '#dv-status', '#dv-changes', '#dv-diff', '#file-list', '#file-list-status', '#file-diff', '#file-diff-status']) elements[id] = makeElement();
  let seen;
  let changedDiff = false, diffBeforeStatus = 'status';
  const context = {
    document: { querySelector: id => elements[id], createElement: () => makeElement() },
    window: {
      workspace: { load: async () => ({ status: 'valid', path: 'C:\\first' }), select: async () => null },
      diversion: {
        status: async () => ({ kind: 'unverified', status: 'status' }),
        files: async () => ({ kind: 'unverified-list', snapshot: 'snapshot', entries: [
          { id: 'file-id', path: '<b>日本語.bin</b>', status: 'A', fileKind: 'file' },
          { id: 'dir-id', path: 'folder', status: 'A', fileKind: 'directory' },
          { id: 'unknown-id', path: 'unknown', status: 'M', fileKind: 'unknown' },
          { id: 'rename-id', path: '新.txt', previousPath: '旧.txt', status: 'R', fileKind: 'file' },
          { id: 'delete-id', path: '削除.txt', status: 'D', fileKind: 'deleted' },
          { id: 'invalid-rename', path: 'x', status: 'R', fileKind: 'file' },
          { id: 'invalid-deleted', path: 'y', status: 'A', fileKind: 'deleted' }
        ], unsupportedLines: 2, omittedEntries: 3, metadataIncomplete: true, statusChanged: false, statusAtList: 'status', raw: 'raw' }),
        diff: async () => ({ kind: 'unverified', output: 'raw diff', beforeStatus: diffBeforeStatus, statusChanged: changedDiff }),
        fileDiff: async (snapshot, entry) => { seen = [snapshot, entry]; return entry === 'delete-id'
          ? { kind: 'unverified-file-diff', format: 'deleted-text-unverified', statusChanged: false, output: 'deleted CLI output' }
          : { kind: 'unverified-file-diff', format: 'binary-unsupported', statusChanged: false, output: 'Binary files differ' }; }
      }
    }
  };
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../dist/renderer.js'), 'utf8'), context);
  await new Promise(resolve => setImmediate(resolve));
  elements['#refresh'].click();
  await new Promise(resolve => setImmediate(resolve));
  const items = elements['#file-list'].children;
  assert.equal(items.length, 7);
  assert.equal(items[0].textContent, 'A <b>日本語.bin</b>');
  assert.equal(items[0].disabled, false);
  assert.equal(items[1].disabled, true);
  assert.equal(items[2].disabled, true);
  assert.equal(items[3].textContent, 'R 旧.txt → 新.txt');
  assert.equal(items[3].disabled, false);
  assert.equal(items[4].textContent, 'D 削除.txt （削除パス・元の型未確認）');
  assert.equal(items[4].disabled, false);
  assert.equal(items[5].disabled, true);
  assert.equal(items[6].disabled, true);
  assert.match(elements['#file-list-status'].textContent, /他ページ: 3 件。未対応の行: 2 件/);
  assert.match(elements['#file-list-status'].textContent, /種類を確認できなかった/);
  items[0].click();
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(seen, ['snapshot', 'file-id']);
  assert.match(elements['#file-diff-status'].textContent, /バイナリ差分は表示に対応していません/);
  assert.equal(elements['#file-diff'].textContent, 'Binary files differ');
  items[3].click();
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(seen, ['snapshot', 'rename-id']);
  items[4].click();
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(seen, ['snapshot', 'delete-id']);
  assert.match(elements['#file-diff-status'].textContent, /元の型・形式・同期状態は未確認/);
  assert.equal(elements['#file-diff'].textContent, 'deleted CLI output');
  diffBeforeStatus = 'status\nunresolved merge';
  elements['#refresh'].click();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(elements['#file-list'].children.length, 0);
  assert.match(elements['#file-list-status'].textContent, /再取得/);
  assert.match(elements['#read-status'].textContent, /状態が変化/);
  diffBeforeStatus = 'status';
  changedDiff = true;
  elements['#refresh'].click();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(elements['#file-list'].children.length, 0);
  assert.match(elements['#file-list-status'].textContent, /状態が変わった可能性/);
});

test('端末セッション中もフォルダー追加の取消後に、再取得・ページ移動・最新の個別差分を許可する', async () => {
  const elements = {};
  const makeElement = () => ({ textContent: '', dataset: {}, disabled: false, children: [],
    addEventListener(_event, handler) { this.click = handler; },
    appendChild(child) { this.children.push(child); }, replaceChildren() { this.children = []; }
  });
  for (const id of ['#status', '#selected', '#select', '#refresh', '#read-status', '#dv-status', '#dv-changes', '#dv-diff', '#file-list', '#file-list-status', '#file-diff', '#file-diff-status', '#file-page-prev', '#file-page-next', '#file-page-label']) elements[id] = makeElement();
  for (const id of ['#terminal-start', '#terminal-stop', '#terminal-acknowledge', '#terminal-status', '#terminal-screen']) elements[id] = makeElement();
  const pages = [], details = [];
  const started = deferred();
  let selections = 0, onTerminalEvent;
  class Screen {
    cols = 80;
    rows = 24;
    open() {} loadAddon() {} onData() {} reset() {} attachCustomKeyEventHandler() {}
  }
  const context = {
    document: { querySelector: id => elements[id], createElement: () => makeElement() },
    window: {
      addEventListener() {},
      workspace: { load: async () => ({ status: 'valid', path: 'C:\\first' }), select: async () => { selections++; return null; } },
      terminal: {
        start: () => started.promise,
        activate: async () => true,
        onEvent(handler) { onTerminalEvent = handler; }
      },
      diversion: {
        status: async () => ({ kind: 'unverified', status: 'stable' }),
        files: async page => { pages.push(page); return { kind: 'unverified-list', snapshot: `s${page}`, entries: [{ id: `id${page}`, path: `file${page}`, status: 'M', fileKind: 'file' }], page, pageCount: 2, totalEntries: 2, unsupportedLines: 0, omittedEntries: 1, metadataIncomplete: false, statusChanged: false, statusAtList: 'stable', raw: 'names' }; },
        diff: async () => ({ kind: 'unverified', output: 'diff', beforeStatus: 'stable', statusChanged: false }),
        fileDiff: async (snapshot, id) => { details.push([snapshot, id]); return { kind: 'unverified-file-diff', format: 'unverified', statusChanged: false, output: 'diff' }; }
      }
    },
    Terminal: Screen, FitAddon: { FitAddon: class { fit() {} } }
  };
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../dist/renderer.js'), 'utf8'), context);
  await new Promise(resolve => setImmediate(resolve));
  const start = elements['#terminal-start'].click();
  assert.equal(elements['#select'].disabled, true);
  started.resolve({ ok: true, id: 7 });
  await start;
  assert.match(elements['#terminal-status'].textContent, /Codex を実行中/);
  assert.equal(elements['#select'].disabled, false);
  await elements['#select'].click();
  assert.equal(selections, 1);
  assert.equal(elements['#selected'].textContent, 'C:\\first');
  assert.equal(elements['#refresh'].disabled, false);
  elements['#refresh'].click();
  assert.equal(elements['#refresh'].disabled, true);
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(pages, [0]); assert.equal(elements['#file-page-next'].disabled, false);
  const oldButton = elements['#file-list'].children[0];
  elements['#file-page-next'].click(); await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(pages, [0, 1]); assert.equal(elements['#file-page-label'].textContent, '2 / 2 ページ');
  assert.equal(elements['#file-page-next'].disabled, true);
  oldButton.click(); await new Promise(resolve => setImmediate(resolve));
  assert.equal(details.length, 0);
  const item = elements['#file-list'].children[0];
  assert.equal(item.disabled, false);
  item.click(); await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(details, [['s1', 'id1']]);
  assert.equal(elements['#file-diff'].textContent, 'diff');
  onTerminalEvent({ id: 7, type: 'exit', payload: { exitCode: 0 } });
  assert.equal(elements['#select'].disabled, false);
});

test('削除差分の安全確認失敗で一覧を閉じ、古い他項目やページ操作を拒否する', async () => {
  const elements = {};
  const makeElement = () => ({ textContent: '', dataset: {}, disabled: false, children: [],
    addEventListener(_event, handler) { this.click = handler; },
    appendChild(child) { this.children.push(child); }, replaceChildren() { this.children = []; }
  });
  for (const id of ['#status', '#selected', '#select', '#refresh', '#read-status', '#dv-status', '#dv-changes', '#dv-diff', '#file-list', '#file-list-status', '#file-diff', '#file-diff-status', '#file-page-prev', '#file-page-next', '#file-page-label']) elements[id] = makeElement();
  const details = [], pages = [];
  const context = {
    document: { querySelector: id => elements[id], createElement: () => makeElement() },
    window: {
      workspace: { load: async () => ({ status: 'valid', path: 'C:\\first' }), select: async () => null },
      diversion: {
        status: async () => ({ kind: 'unverified', status: 'stable' }),
        files: async page => { pages.push(page); return { kind: 'unverified-list', snapshot: 's', entries: [
          { id: 'd', path: 'deleted', status: 'D', fileKind: 'deleted' },
          { id: 'm', path: 'changed', status: 'M', fileKind: 'file' }
        ], page, pageCount: 2, totalEntries: 3, unsupportedLines: 0, omittedEntries: 1, metadataIncomplete: false, statusChanged: false, statusAtList: 'stable', raw: 'names' }; },
        diff: async () => ({ kind: 'unverified', output: 'diff', beforeStatus: 'stable', statusChanged: false }),
        fileDiff: async (snapshot, id) => { details.push([snapshot, id]); return { kind: 'failure', reason: 'unsupported-path', snapshotInvalidated: true }; }
      }
    }
  };
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../dist/renderer.js'), 'utf8'), context);
  await new Promise(resolve => setImmediate(resolve)); elements['#refresh'].click(); await new Promise(resolve => setImmediate(resolve));
  const [deleted, other] = elements['#file-list'].children;
  assert.equal(deleted.disabled, false); assert.equal(other.disabled, false);
  deleted.click(); await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(details, [['s', 'd']]);
  assert.equal(elements['#file-list'].children.length, 0);
  assert.match(elements['#file-list-status'].textContent, /再取得/);
  assert.match(elements['#file-diff-status'].textContent, /安全に選択できません.*再取得/);
  assert.equal(elements['#file-page-next'].disabled, true);
  other.click(); elements['#file-page-next'].click(); await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(details, [['s', 'd']]); assert.deepEqual(pages, [0]);
});

test('全体差分の取得中に状態が変化するか同期エラーが出たら一覧の許可を取り消す', async () => {
  for (const result of [
    { kind: 'unverified', output: '', statusChanged: true },
    { kind: 'failure', reason: 'sync-error', snapshotInvalidated: true },
  ]) {
    const h = await harness();
    await h.handlers.get('workspace:load')(h.event);
    const list = h.handlers.get('diversion:files')(h.event);
    h.requests[0].call.resolve({ kind: 'unverified-list', snapshot: 's1', entries: [{ id: 'f', path: 'a', status: 'M', fileKind: 'file' }], statusChanged: false, raw: '', unsupportedLines: 0, omittedEntries: 0, metadataIncomplete: false });
    await list;
    const raw = h.handlers.get('diversion:diff')(h.event);
    h.requests[1].call.resolve(result);
    assert.deepEqual(await raw, result);
    assert.equal((await h.handlers.get('diversion:file-diff')(h.event, 's1', 'f')).kind, 'stale');
    assert.equal(h.requests.length, 2);
  }
});

test('一覧の再取得は旧一覧と処理中の詳細を無効にし、状態変化した一覧は選択を許可しない', async () => {
  const h = await harness();
  await h.handlers.get('workspace:load')(h.event);
  const first = h.handlers.get('diversion:files')(h.event);
  h.requests[0].call.resolve({ kind: 'unverified-list', snapshot: 's1', entries: [{ id: 'old', path: 'a', status: 'M', fileKind: 'file' }], statusChanged: false, raw: '', unsupportedLines: 0, omittedEntries: 0, metadataIncomplete: false });
  await first;
  const detail = h.handlers.get('diversion:file-diff')(h.event, 's1', 'old');
  const second = h.handlers.get('diversion:files')(h.event);
  h.requests[1].call.resolve({ kind: 'unverified-file-diff', output: 'old', statusChanged: false, format: 'unverified' });
  assert.equal((await detail).kind, 'stale');
  h.requests[2].call.resolve({ kind: 'unverified-list', snapshot: 's2', entries: [{ id: 'new', path: 'b', status: 'M', fileKind: 'file' }], statusChanged: true, raw: '', unsupportedLines: 0, omittedEntries: 0, metadataIncomplete: false });
  assert.equal((await second).statusChanged, true);
  assert.equal((await h.handlers.get('diversion:file-diff')(h.event, 's1', 'old')).kind, 'stale');
  assert.equal((await h.handlers.get('diversion:file-diff')(h.event, 's2', 'new')).kind, 'stale');
  assert.equal(h.requests.length, 3);
});
