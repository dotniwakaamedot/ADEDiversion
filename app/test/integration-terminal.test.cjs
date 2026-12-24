const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const Module = require('node:module');
const { EventEmitter } = require('node:events');
const { execFile } = require('node:child_process');
const { promisify } = require('node:util');

async function integration() {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'orcaver-terminal-'));
  const workspace = path.join(base, '日本語 workspace');
  const binaries = path.join(base, 'bin');
  fs.mkdirSync(workspace); fs.mkdirSync(binaries);
  fs.copyFileSync(process.execPath, path.join(binaries, 'codex.exe'));
  const previousPath = process.env.PATH;
  process.env.PATH = binaries + path.delimiter + (previousPath || '');
  const handlers = new Map();
  const app = new EventEmitter();
  app.requestSingleInstanceLock = () => true;
  app.whenReady = () => Promise.resolve();
  app.getPath = () => base;
  app.quit = () => {}; app.exit = code => { app.exitCode = code; };
  const events = [];
  const warnings = [];
  class FakeWindow extends EventEmitter {
    constructor() {
      super();
      this.webContents = new EventEmitter();
      this.webContents.mainFrame = {};
      this.webContents.setWindowOpenHandler = () => {};
      this.webContents.isDestroyed = () => false;
      this.webContents.send = (_channel, event) => events.push(event);
      FakeWindow.instance = this;
    }
    loadFile() { return Promise.resolve(); }
    static getAllWindows() { return [FakeWindow.instance]; }
  }
  const fakeElectron = {
    app, BrowserWindow: FakeWindow, ipcMain: { handle: (name, handler) => handlers.set(name, handler) },
    dialog: { showMessageBox: (...args) => {
      const warning = args.at(-1);
      warnings.push(warning);
      if (process.env.ORCAVER_TERMINAL_RACE === 'throw-pending' && warning.message.includes('起動状態を確認できません')) return new Promise(() => {});
      if (process.env.ORCAVER_TERMINAL_RACE === 'throw-dialog-sync' && warning.message.includes('起動状態を確認できません')) throw new Error('dialog failed synchronously');
      return Promise.resolve({ response: 1 });
    }, showOpenDialog: async () => ({ canceled: true, filePaths: [] }) }
  };
  const oldLoad = Module._load;
  Module._load = function(request, parent, isMain) {
    if (request === 'electron') return fakeElectron;
    if (request === './settings' && parent?.filename.endsWith(path.join('dist', 'main.js'))) {
      return { Settings: class { async load() { return { status: 'valid', path: workspace }; } } };
    }
    return oldLoad.apply(this, arguments);
  };
  let ended = false;
  try {
    require('../dist/main.js');
    await new Promise(resolve => setImmediate(resolve));
    const win = FakeWindow.instance;
    const event = { sender: win.webContents, senderFrame: win.webContents.mainFrame };
    await handlers.get('workspace:load')(event);
    const race = process.env.ORCAVER_TERMINAL_RACE;
    if (race === 'throw' || race === 'throw-pending' || race === 'throw-dialog-sync') {
      const pty = require('node-pty');
      let sideEffect = false;
      pty.spawn = () => { sideEffect = true; throw new Error('spawn failed after side effect'); };
      const result = await handlers.get('terminal:start')(event, 80, 24, 0);
      assert.equal(sideEffect, true);
      assert.equal(result.error, 'spawn-unconfirmed');
      assert.ok(warnings.some(w => w.message.includes('起動状態を確認できません')));
      assert.equal((await handlers.get('terminal:start')(event, 80, 24, 0)).error, 'unavailable');
      assert.equal(await handlers.get('workspace:select')(event), null);
      app.emit('before-quit', { preventDefault() {} });
      const deadline = Date.now() + 3000;
      while (app.exitCode === undefined && Date.now() < deadline) await new Promise(resolve => setTimeout(resolve, 10));
      assert.equal(app.exitCode, 1);
      assert.ok(warnings.some(w => w.message.includes('終了は確認できません')));
      ended = true;
      return;
    }
    if (race) {
      let spawned = false, killed = false, childExited = false;
      const fsPromises = require('node:fs/promises');
      const originalRealpath = fsPromises.realpath;
      let releaseLookup;
      if (race === 'lookup') fsPromises.realpath = async (...args) => {
        if (args[0] === workspace) await new Promise(resolve => { releaseLookup = resolve; });
        return originalRealpath(...args);
      };
      if (race === 'spawn' || race === 'lookup') {
        const pty = require('node-pty');
        const originalSpawn = pty.spawn;
        pty.spawn = function(...args) {
          const child = originalSpawn(...args);
          spawned = true;
          child.onExit(() => { childExited = true; });
          const kill = child.kill.bind(child);
          child.kill = () => { killed = true; return kill(); };
          if (race === 'spawn') {
            app.emit('before-quit', { preventDefault() {} });
            assert.equal(app.exitCode, undefined);
          }
          return child;
        };
      }
      const start = handlers.get('terminal:start')(event, 80, 24, 0);
      if (race === 'pre' || race === 'lookup') {
        if (race === 'lookup') {
          const deadline = Date.now() + 3000;
          while (!releaseLookup && Date.now() < deadline) await new Promise(resolve => setTimeout(resolve, 5));
          assert.equal(typeof releaseLookup, 'function');
        }
        let prevented = 0;
        app.emit('before-quit', { preventDefault() { prevented++; } });
        app.emit('before-quit', { preventDefault() { prevented++; } });
        assert.equal(prevented, 2);
        assert.equal(app.exitCode, undefined);
      }
      const result = await start;
      const deadline = Date.now() + 8000;
      while ((app.exitCode === undefined || (spawned && !childExited)) && Date.now() < deadline) await new Promise(resolve => setTimeout(resolve, 30));
      assert.equal(app.exitCode, 0);
      if (race === 'pre' || race === 'lookup') {
        assert.equal(result.ok, false); assert.equal(spawned, false);
        if (releaseLookup) { releaseLookup(); fsPromises.realpath = originalRealpath; await new Promise(resolve => setTimeout(resolve, 50)); }
        assert.equal(spawned, false);
      }
      else { assert.equal(spawned, true); assert.equal(killed, false); assert.equal(childExited, true); }
      ended = true;
      return;
    }
    await assert.rejects(handlers.get('terminal:start')({ sender: {}, senderFrame: {} }, 80, 24), /Untrusted/);
    assert.equal((await handlers.get('terminal:start')(event, 80, 24, -1)).error, 'unavailable');
    const started = await handlers.get('terminal:start')(event, 80, 24, 0);
    assert.equal(started.ok, true);
    assert.equal(await handlers.get('workspace:select')(event), null);
    assert.equal(await handlers.get('terminal:write')(event, started.id + 1, 'x'), false);
    assert.equal(await handlers.get('terminal:activate')(event, started.id), true);
    assert.equal(await handlers.get('terminal:write')(event, started.id, 'console.log(process.cwd())\r'), true);
    const waitFor = async predicate => {
      const deadline = Date.now() + 8000;
      while (!predicate() && Date.now() < deadline) await new Promise(resolve => setTimeout(resolve, 30));
      assert.ok(predicate(), '端末イベントが時間内に届きません');
    };
    await waitFor(() => events.some(item => item.type === 'data' && String(item.payload).includes('日本語 workspace')));
    assert.equal(await handlers.get('terminal:write')(event, started.id, '.exit\r'), true);
    await waitFor(() => events.some(item => item.type === 'exit'));
    assert.deepEqual(events.find(item => item.type === 'exit').payload.job, { status: 'exit', exitCode: 0 });
    assert.equal(await handlers.get('terminal:acknowledge')(event, started.id), true);
    assert.equal(warnings.length, 0);
    assert.equal(await handlers.get('terminal:write')(event, started.id, 'x'), false);
    assert.equal(await handlers.get('workspace:select')(event), null);
    ended = true;
  } finally {
    Module._load = oldLoad;
    process.env.PATH = previousPath;
    if (ended) {
      fs.unlinkSync(path.join(binaries, 'codex.exe'));
      fs.rmdirSync(binaries); fs.rmdirSync(workspace); fs.rmdirSync(base);
    }
  }
}

if (process.env.ORCAVER_TERMINAL_INTEGRATION_CHILD === '1') {
  integration().then(() => process.exit(0), error => { console.error(error); process.exit(1); });
} else {
  test('端末 IPC は選択先を使用し、追加の取消後も入力・終了・確認を続けられる', { skip: process.platform !== 'win32', timeout: 30000 }, async () => {
    await promisify(execFile)(process.execPath, [__filename], {
      timeout: 20000, env: { ...process.env, ORCAVER_TERMINAL_INTEGRATION_CHILD: '1' }
    });
  });
  for (const race of ['pre', 'lookup', 'spawn', 'throw', 'throw-pending', 'throw-dialog-sync']) test(`アプリ終了は端末起動の ${race} と競合しても所有 PTY を処理する`, { skip: process.platform !== 'win32', timeout: 30000 }, async () => {
    await promisify(execFile)(process.execPath, [__filename], {
      timeout: 20000, env: { ...process.env, ORCAVER_TERMINAL_INTEGRATION_CHILD: '1', ORCAVER_TERMINAL_RACE: race }
    });
  });
}
