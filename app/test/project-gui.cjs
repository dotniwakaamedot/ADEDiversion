const { app, dialog, clipboard, ipcMain, shell } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const base = process.cwd();
const stage = process.env.ORCAVER_FIXTURE;
const testLayout = process.env.ORCAVER_TEST_LAYOUT === '1';
if (testLayout) {
  app.disableHardwareAcceleration();
  app.commandLine.appendSwitch('disable-backgrounding-occluded-windows');
}
assert.match(path.basename(base), /^orcaver-gui-[a-f0-9]{32}$/);
const lifecycle = ['life-natural', 'life-stop', 'life-quit', 'life-crash', 'life-disconnect'].includes(stage);
assert.ok(lifecycle || ['register', 'verify', 'benchmark'].includes(stage));
assert.equal(process.env.CODEX_HOME, base);
const log = message => fs.appendFileSync(path.join(base, stage + '.log'), message + '\n');
log(JSON.stringify({electron: process.versions.electron, node: process.versions.node}));
const appRoot = process.env.ORCAVER_TEST_APP;
let control;
if (lifecycle) {
  const pty = require(path.join(appRoot, 'node_modules/node-pty'));
  const spawn = pty.spawn;
  let count = 0;
  pty.spawn = (file, args, options) => {
    assert.equal(options.useConptyDll, true);
    const child = spawn(file, args, options);
    fs.writeFileSync(path.join(base, stage + '.launcher' + 'AB'[count++]), String(child.pid));
    return child;
  };
  if (stage === 'life-disconnect') {
    const { Server } = require('node:net');
    const listen = Server.prototype.listen;
    Server.prototype.listen = function (name, ...args) {
      if (typeof name === 'string' && name.startsWith('\\\\.\\pipe\\orcaver-')) {
        this.once('connection', socket => { control ??= socket; });
      }
      return listen.call(this, name, ...args);
    };
  }
}
const dirs = ['A', 'B'].map(key => path.join(base, key, '同名 空白'));
if (stage === 'register') for (const [i, dir] of dirs.entries()) {
  fs.mkdirSync(path.join(dir, '.diversion'), { recursive: true });
  fs.writeFileSync(path.join(dir, '未変更.txt'), 'plain-' + 'AB'[i] + '<b>日本語</b>');
  fs.writeFileSync(path.join(dir, 'changed.txt'), 'changed-' + 'AB'[i]);
  fs.mkdirSync(path.join(dir, 'nested'));
  fs.writeFileSync(path.join(dir, 'added.txt'), 'added-' + 'AB'[i]);
  fs.writeFileSync(path.join(dir, 'old.txt'), 'unrelated');
  fs.writeFileSync(path.join(dir, 'nested', 'new.txt'), 'renamed');
  fs.writeFileSync(path.join(dir, 'nested', 'search 日本語.txt'), 'fixture-only');
  fs.mkdirSync(path.join(dir, 'node_modules'));
  fs.writeFileSync(path.join(dir, 'node_modules', 'search excluded.txt'), '');
}
if (stage === 'verify') {
  // Both the renamed file and the search hit are beyond the first tree page.
  for (let i = 0; i < 201; ++i) fs.writeFileSync(path.join(dirs[0], 'nested', '0-' + i), '');
}
let copied;
const record = value => { copied = value; };
clipboard.writeText = record;
assert.equal(clipboard.writeText, record);
let next = stage === 'verify' ? 1 : 0;
let releaseStart;
let startingCols;
if (stage === 'register' || stage === 'verify') {
  const handle = ipcMain.handle.bind(ipcMain);
  ipcMain.handle = (channel, listener) => handle(channel, channel !== 'workspace:select' ? listener : async (...args) => {
    const response = await listener(...args);
    if (args[1] === (stage === 'register' ? 'activate' : 'replace') && response?.status === 'valid') {
      log('Simulated dropped selection response after commit');
      throw new Error('fixture: response lost');
    }
    return response;
  });
}
if (testLayout && stage !== 'register') {
  // Allow a real drag between the first PTY's creation and delivery of its id.
  const handle = ipcMain.handle.bind(ipcMain);
  ipcMain.handle = (channel, listener) => handle(channel, channel !== 'terminal:start' ? listener : async (...args) => {
    const response = await listener(...args);
    if (response.ok && startingCols === undefined) {
      startingCols = args[1];
      await new Promise(resolve => { releaseStart = resolve; });
    }
    return response;
  });
}
dialog.showOpenDialog = async () => next < dirs.length
  ? { canceled: false, filePaths: [dirs[next++]] }
  : { canceled: true, filePaths: [] };
dialog.showMessageBox = async (...args) => {
  const options = args.at(-1);
  if (lifecycle && options.message === '端末のプロセスの終了は確認できません。') log('QUIT_WARNING');
  if (lifecycle && options.message === '端末の終了を確認できません。') log('PIPE_WARNING');
  if (lifecycle && options.message === '端末を終了しました。') log('OUTPUT_NOTICE');
  return { response: ['リスクを確認して続行', '変更して選択'].includes(options.buttons?.[1]) ? 1 : 0 };
};
app.once('browser-window-created', (_, window) => {
  if (!testLayout) window.hide();
  window.webContents.setBackgroundThrottling(false);
  window.webContents.once('did-finish-load', async () => {
    try {
      assert.equal(app.getPath('userData'), path.join(base, 'profile'));
      const run = expression => window.webContents.executeJavaScript(expression);
      const wait = async (expression, label) => {
        for (let i = 0; i < 100; ++i) {
          if (await run(expression)) return;
          await new Promise(resolve => setTimeout(resolve, 75));
        }
        throw new Error(label + ' ' + await run("['status','terminal-status','tree-info','dv-status','read-status','file-list-status'].map(x=>document.getElementById(x).textContent).join(' / ')"));
      };
      const click = id => run("document.getElementById('" + id + "').click()");
      const widths = () => run("['project-panel','terminal-panel','tools-panel'].map(id => document.getElementById(id).offsetWidth)");
      const drag = async (id, dx) => {
        const [x, y] = await run(`(() => {
          const r = document.getElementById('${id}').getBoundingClientRect();
          return [Math.round(r.x + r.width / 2), Math.round(r.y + r.height / 2)];
        })()`);
        window.webContents.sendInputEvent({ type: 'mouseDown', x, y, button: 'left', clickCount: 1 });
        window.webContents.sendInputEvent({ type: 'mouseMove', x: x + dx, y, modifiers: ['leftButtonDown'] });
        window.webContents.sendInputEvent({ type: 'mouseUp', x: x + dx, y, button: 'left', clickCount: 1 });
        await wait(`document.getElementById('${id}').matches(':focus:not(.dragging)')`, 'drag ' + id);
      };
      const ready = i => wait("!document.querySelector('#select').disabled && document.querySelector('#selected').textContent === " + JSON.stringify(dirs[i]), 'selection ' + i);
      const choose = async i => {
        await run("document.querySelectorAll('#projects .project-name')[" + i + "].click()");
        await ready(i);
      };
      await wait("!document.querySelector('#select').disabled", 'initialize');
      if (lifecycle) {
        await require('./terminal-lifecycle.cjs')({ stage, base, dirs, run, wait, click, choose, log, disconnect: () => control.destroy() });
        return;
      } else if (stage === 'benchmark') {
        await require('./terminal-benchmark.cjs')({ dirs, run, wait, click, ready, choose, log });
      } else if (stage === 'register') {
        await click('select'); await ready(0);
        await click('select'); await ready(1);
        await choose(0);
        if (testLayout) {
          const [left, center, right] = await widths();
          await drag('left-divider', 32);
          assert.deepEqual(await widths(), [left + 32, center - 32, right]);
          fs.writeFileSync(path.join(base, 'widths.json'), JSON.stringify([left, center, right]));
        }
        log('Registered A/B and reselected A');
      } else {
        await ready(0);
        let defaults;
        if (testLayout) {
          defaults = JSON.parse(fs.readFileSync(path.join(base, 'widths.json'), 'utf8'));
          assert.equal((await widths())[0], defaults[0] + 32);
          const size = window.getSize();
          window.setContentSize(640, 500);
          await wait("innerWidth <= 641 && document.body.scrollWidth <= innerWidth && document.querySelector('#tools-panel').getBoundingClientRect().right <= innerWidth", 'narrow layout');
          assert.ok((await widths()).every(width => width > 100));
          fs.writeFileSync(path.join(base, 'narrow.png'), (await window.webContents.capturePage()).toPNG());
          window.setSize(...size);
          await wait("document.querySelector('#project-panel').offsetWidth === " + (defaults[0] + 32), 'restore width');
          await click('reset-widths');
          assert.deepEqual(await widths(), defaults);
          log('Left divider, restart, narrow layout and reset');
        }
        await run(`(() => {
          const screens = new Set();
          window.activeScreen = () => [...screens].find(t => document.querySelector('#terminal-screen').contains(t.element));
          const write = Terminal.prototype.write;
          Terminal.prototype.write = function (...args) {
            screens.add(this);
            window.hasMarker = (key, prefix = 'PTY-') => {
              const buffer = window.activeScreen()?.buffer.active;
              if (!buffer) return false;
              for (let i = 0; i < buffer.length; i++) {
                if (buffer.getLine(i)?.translateToString(true).includes(prefix + key)) return true;
              }
              return false;
            };
            return write.apply(this, args);
          };
        })()`);
        // Re-add B through the real button while A's PTY is running.
        await run("document.querySelectorAll('#projects [data-action=remove]')[1].click()");
        await wait("document.querySelectorAll('#projects > div').length === 1 && !document.querySelector('#select').disabled", 'remove idle B');
        for (const key of ['A','B']) {
          if (key === 'B') {
            await click('select');
            await ready(1);
            assert.ok(await run("!document.querySelector('#terminal-start').disabled && !window.hasMarker('A')"));
            const blocked = await run(`(async () => {
              const {projects} = await window.workspace.projects();
              const a = projects[0];
              return [await window.terminal.write(a.terminal.id, 'wrong'),
                await window.terminal.stop(a.terminal.id),
                (await window.workspace.select('remove', a.id)).status,
                (await window.workspace.select('replace', a.id)).status];
            })()`);
            assert.deepEqual(blocked, [false, false, 'error', 'error']);
            await choose(1);
          }
          await click('files-tab');
          await wait("document.querySelector('#tree').textContent.includes('未変更.txt')", 'tree');
          if (key === 'A') {
            await run("document.querySelector('#query').value = 'changed'");
            await click('search-files');
            await run("document.querySelector('#query').value = 'search'; document.querySelector('#query').dispatchEvent(new Event('input'))");
            await click('search-files');
            await wait("!!document.querySelector('#matches button')", 'search');
            assert.deepEqual(await run("[...document.querySelectorAll('#matches button')].map(b=>b.textContent)"),
              [path.join('nested', 'search 日本語.txt')]);
            assert.ok(await run("document.querySelector('#search-info').textContent.includes('未検索') && document.querySelector('#search-info').textContent.includes('node_modules')"));
            await run("document.querySelector('#matches button').click()");
            await wait("!!document.querySelector('.located')", 'search location');
            await run("[...document.querySelectorAll('.located button')].find(b=>b.textContent==='コピー').click()");
            await wait("document.querySelector('#tree-info').textContent.includes('コピーしました')", 'copy');
            assert.equal(copied, path.join('nested','search 日本語.txt'));
            if (process.env.ORCAVER_TEST_REVEAL === '1') {
              await run("[...document.querySelectorAll('.located button')].find(b=>b.textContent==='場所を表示').click()");
              await wait("document.querySelector('#tree-info').textContent.includes('依頼しました')", 'reveal');
              log('Explorer request dispatched');
            }
            log('Nested search and intercepted relative copy');
          }
          await run("for (const name of ['changed.txt','未変更.txt']) [...document.querySelectorAll('#tree button')].find(b=>b.textContent===name).click()");
          await wait("document.querySelector('#preview-body').textContent === 'plain-" + key + "<b>日本語</b>' && !document.querySelector('#preview-body b')", 'preview');
          await click('terminal-start');
          if (key === 'A' && testLayout) {
            for (let i = 0; !releaseStart && i < 100; i++) await new Promise(resolve => setTimeout(resolve, 50));
            assert.ok(releaseStart);
            await drag('left-divider', 48);
            releaseStart();
          }
          await wait("window.hasMarker?.('" + key + "')", 'terminal');
          assert.ok(fs.existsSync(path.join(dirs[key === 'A' ? 0 : 1], 'created-' + key + '.txt')));
          assert.ok(await run("!document.querySelector('#projects').disabled && !document.querySelector('#select').disabled"));
          await run("window.activeScreen().input('first\\r', true)");
          await wait("window.hasMarker('" + key + "-first','ACK-')", 'input in ' + key);
          if (key === 'A' && testLayout) {
            const cols = await run("window.activeScreen().cols");
            assert.ok(cols < startingCols);
            await run("window.activeScreen().input('size\\r', true)");
            await wait("window.hasMarker(window.activeScreen().cols+'x'+window.activeScreen().rows,'SIZE-')", 'resize during start');
            await drag('right-divider', -72);
            await wait("window.activeScreen().cols < " + cols, 'xterm resize');
            assert.deepEqual(await widths(), [defaults[0] + 48, defaults[1] - 120, defaults[2] + 72]);
            await run("window.activeScreen().input('size\\r', true)");
            await wait("window.hasMarker(window.activeScreen().cols+'x'+window.activeScreen().rows,'SIZE-')", 'ConPTY size');
            log('Both dividers resized xterm and ConPTY during startup and while running');
          }
          if (key === 'B' && testLayout) {
            assert.ok(await run("document.querySelector('#terminal-status').getBoundingClientRect().bottom <= innerHeight"));
            fs.writeFileSync(path.join(base, 'layout.png'), (await window.webContents.capturePage()).toPNG());
          }
          await click('reload-tree');
          await wait("document.querySelector('#tree').textContent.includes('created-" + key + ".txt')", 'refresh');
          assert.ok(await run("document.querySelector('#preview').hidden && !document.querySelector('#preview-body').textContent"));
          await click('changes-tab'); await click('refresh');
          await wait("!document.querySelector('#refresh').disabled && document.querySelector('#dv-status').textContent.includes('status-" + key + "')", 'changes');
          await run("[...document.querySelectorAll('#file-list button')].find(b=>b.textContent==='ツリーで表示').click()");
          await wait("document.querySelector('.located')?.textContent.includes('changed.txt')", 'link');
          await run("[...document.querySelectorAll('.located button')].find(b=>b.textContent==='差分').click()");
          await wait("document.querySelector('#file-diff').textContent.includes('+changed-" + key + "')", 'diff');
          if (key === 'A') {
            assert.equal(await run("[...document.querySelectorAll('#file-list button')].filter(b=>b.textContent==='ツリーで表示').length"), 3);
            for (const [kind, name, marker] of [['A', 'added.txt', '+added-A'], ['R', 'new.txt', 'rename to nested/new.txt']]) {
              await run("[...document.querySelectorAll('#file-list button')].find(b=>b.textContent.startsWith('" + kind + " ')).nextElementSibling.click()");
              await wait("document.querySelector('.located')?.textContent.includes('" + name + "')", kind + ' location');
              await run("[...document.querySelectorAll('.located button')].find(b=>b.textContent==='差分').click()");
              await wait("document.querySelector('#file-diff').textContent.includes('" + marker + "')", kind + ' diff');
            }
            await click('files-tab');
            await run("[...document.querySelectorAll('#tree button')].find(b=>b.textContent==='old.txt').nextElementSibling.click()");
            await wait("document.querySelector('#tree-info').textContent.includes('対応を確認できません')", 'old name rejected');
            log('A/M/R round trips, D excluded and old name rejected');
            fs.writeFileSync(path.join(dirs[0], 'mismatch.mock'), '');
            await click('changes-tab'); await click('refresh');
            await wait("document.querySelector('#file-list-status').textContent.includes('一致しません') && !document.querySelector('#file-list button')", 'discarded page');
            await click('files-tab');
            await run("[...document.querySelectorAll('#tree button')].find(b=>b.textContent==='changed.txt').nextElementSibling.click()");
            await wait("document.querySelector('#tree-info').textContent.includes('変更一覧を再取得')", 'discarded page refused');
            assert.ok(await run("!document.querySelector('#file-diff').textContent && document.querySelector('#changes-pane').hidden"));
            log('Refused diff after discarding a mismatched change page');
          }
          if (key === 'B') {
            const signal = path.join(dirs[0], 'notify.mock');
            fs.writeFileSync(signal, '');
            for (let i = 0; i < 100 && fs.existsSync(signal); i++) await new Promise(resolve => setTimeout(resolve, 50));
            assert.ok(!fs.existsSync(signal));
            assert.ok(!await run("window.hasMarker('A','BACKGROUND-')"));
          }
          log(key + ' preview, PTY, input, refresh, list, jump and diff');
        }
        await choose(0);
        await wait("document.querySelector('#tree').textContent.includes('created-A.txt') && window.hasMarker('A','BACKGROUND-') && window.hasMarker('A-first','ACK-') && !window.hasMarker('B') && !/created-B|changed-B|plain-B/.test(document.body.textContent)", 'return A');
        assert.ok(await run("document.querySelector('#terminal-start').disabled && document.querySelectorAll('.terminal-badge:not([hidden])').length === 2"));
        fs.writeFileSync(path.join(dirs[1], 'finish.mock'), '');
        await wait("document.querySelectorAll('.terminal-badge')[1].textContent.includes('終了') && !document.querySelector('#terminal-stop').disabled", 'background B exit');
        await run("window.activeScreen().input('again\\r', true)");
        await wait("window.hasMarker('A-again','ACK-') && !window.hasMarker('B')", 'resumed input on A');
        await choose(1);
        assert.ok(await run("window.hasMarker('B-first','ACK-') && !window.hasMarker('A') && !document.querySelector('#terminal-acknowledge').disabled"));
        await click('terminal-acknowledge');
        await wait("!document.querySelector('#terminal-start').disabled", 'B acknowledged');
        await choose(0);
        assert.ok(await run("!window.hasMarker('B') && !/created-B|changed-B|plain-B/.test(document.body.textContent)"));
        fs.writeFileSync(path.join(dirs[0], 'finish.mock'), '');
        await wait("!document.querySelector('#terminal-acknowledge').disabled", 'A exit');
        await click('terminal-acknowledge');
        await wait("!document.querySelector('#terminal-start').disabled", 'A acknowledged');
        log('Concurrent A/B, retained input and history, rejected background commands, independent exit and acknowledgement');
        const beforeCancel = await run(`(async () => {
          const { revision, activeProjectId } = await window.workspace.projects();
          const { result } = await window.workspace.folder(revision, 'list');
          return { revision, activeProjectId, item: result.rows.find(r => r.relative === 'changed.txt').id };
        })()`);
        await click('select');
        await wait("!document.querySelector('#select').disabled && document.querySelector('#tree').textContent.includes('created-A.txt')", 'cancelled selection');
        const afterCancel = await run("window.workspace.projects()");
        assert.equal(afterCancel.activeProjectId, beforeCancel.activeProjectId);
        assert.notEqual(afterCancel.revision, beforeCancel.revision);
        assert.ok(await run(`window.workspace.folder(${afterCancel.revision}, 'read', '${beforeCancel.item}').then(r => !!r.error)`));
        log('Cancellation kept A, reloaded its tree and revoked previous item IDs');
        copied = 'unchanged';
        // Intercept even a mistaken reveal so negative cases cannot open other locations.
        let reveals = 0;
        const intercept = () => { ++reveals; };
        shell.showItemInFolder = intercept;
        assert.equal(shell.showItemInFolder, intercept);
        const rejectActions = async id => {
          for (const action of ['copy', 'reveal']) {
            const response = await run(`window.workspace.projects().then(p => window.workspace.folder(p.revision, '${action}', '${id}'))`);
            assert.ok(response.error);
          }
          assert.equal(copied, 'unchanged');
          assert.equal(reveals, 0);
        };
        const link = path.join(dirs[0], 'junction-test');
        const removed = path.join(dirs[0], 'removed.txt');
        fs.mkdirSync(link);
        fs.writeFileSync(removed, 'fixture');
        const list = () => run(`window.workspace.folder(${afterCancel.revision}, 'list').then(r => r.result.rows)`);
        const stale = (await list()).find(r => r.relative === 'changed.txt');
        const rows = await list();
        await rejectActions(stale.id);
        fs.unlinkSync(removed);
        await rejectActions(rows.find(r => r.relative === 'removed.txt').id);
        fs.rmdirSync(link);
        fs.symlinkSync(dirs[1], link, 'junction');
        try { await rejectActions(rows.find(r => r.relative === 'junction-test').id); }
        finally { fs.unlinkSync(link); }
        await choose(1);
        await rejectActions(rows.find(r => r.relative === 'changed.txt').id);
        log('Stale, missing, substituted and other-project items refused before copy or reveal');
        const original = await run("window.workspace.projects().then(p => p.activeProjectId)");
        assert.ok(await run("window.hasMarker('B')"));
        await wait("document.querySelector('#tree').textContent.includes('created-B.txt')", 'B before replacement');
        fs.renameSync(dirs[1], dirs[1] + '-old');
        fs.mkdirSync(dirs[1]);
        fs.writeFileSync(path.join(dirs[1], 'replacement.txt'), 'new');
        next = 1;
        await run("document.querySelectorAll('#projects [data-action=replace]')[1].click()");
        await wait("document.querySelector('#tree').textContent.includes('replacement.txt') && !document.querySelector('#select').disabled", 'replacement');
        assert.equal(await run("window.workspace.projects().then(p => p.activeProjectId)"), original);
        assert.ok(await run("!window.hasMarker('B')"));
        log('Rebound same path and ID after lost response without previous terminal output');
        for (const file of ['profile/settings.json', 'register.log', 'verify.log']) {
          assert.doesNotMatch(fs.readFileSync(path.join(base, file), 'utf8'), /plain-[AB]|changed-[AB]|ACK-[AB]/);
        }
      }
      log('PASS');
      app.quit();
    } catch (error) { log(stage === 'benchmark' || lifecycle ? 'Failed at ' + error.message.split(' ')[0] : error.message); app.exit(1); }
  });
});
require(path.join(appRoot, 'dist/main.js'));
