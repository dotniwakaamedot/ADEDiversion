const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const tick = () => new Promise(resolve => setImmediate(resolve));

async function setup(write, clock = { Date, setTimeout }, stop = async () => true, start, resize = async () => true) {
  const elements = {};
  for (const id of ['status', 'selected', 'select', 'terminal-start', 'terminal-stop', 'terminal-acknowledge', 'terminal-status', 'terminal-screen']) {
    elements[`#${id}`] = { textContent: '', dataset: {}, disabled: false, addEventListener(_event, handler) { this.click = handler; } };
  }
  elements['#terminal-acknowledge'].disabled = true; // Matches the initial HTML.
  let screen, listener, resizeHandler, nextId = 0;
  class FakeTerminal {
    constructor() { screen = this; this.cols = 80; this.rows = 24; }
    loadAddon() {} open() {} write() {} reset() {} dispose() {}
    onData(callback) { this.input = callback; }
    attachCustomKeyEventHandler(callback) { this.handleKey = callback; }
  }
  const context = {
    document: { querySelector: id => elements[id] },
    window: {
      addEventListener(type, handler) { if (type === 'resize') resizeHandler = handler; },
      workspace: { load: async () => ({ status: 'valid', path: 'C:\\test' }), select: async () => null },
      terminal: {
        start: (...args) => start ? start(...args) : Promise.resolve({ ok: true, id: ++nextId }), activate: async () => true,
        write, resize, stop, acknowledge: async () => true,
        onEvent(callback) { listener = callback; }
      }
    },
    Terminal: FakeTerminal, FitAddon: { FitAddon: class { fit() {} } },
    setTimeout: clock.setTimeout, clearTimeout, Date: clock.Date
  };
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../dist/renderer.js'), 'utf8'), context);
  await tick();
  await elements['#terminal-start'].click();
  return { elements, get screen() { return screen; }, event: value => listener(value), resize: () => resizeHandler() };
}

test('出力完了が届かなくても確認後に再起動でき、旧画面の遅延通知は新しい出力待ちを解除しない', async () => {
  let timeout, late, finish;
  const h = await setup(async () => true, { Date, setTimeout: fn => { timeout = fn; } });
  const old = h.screen;
  old.write = (_, done) => { late = done; };
  h.event({ id: 1, type: 'data', payload: 'old' });
  h.event({ id: 1, type: 'exit' });
  const ack = h.elements['#terminal-acknowledge'];
  const start = h.elements['#terminal-start'];
  const first = ack.click();
  assert.ok(start.disabled);
  timeout();
  await first;
  assert.match(h.elements['#terminal-status'].textContent, /出力の一部.*未確認/);
  await start.click();
  assert.notEqual(h.screen, old);
  h.screen.write = (_, done) => { finish = done; };
  h.event({ id: 2, type: 'data', payload: 'new' });
  h.event({ id: 2, type: 'exit' });
  const second = ack.click();
  late();
  await tick();
  assert.ok(start.disabled);
  finish();
  await second;
  assert.equal(start.disabled, false);
  assert.doesNotMatch(h.elements['#terminal-status'].textContent, /出力の一部/);
});

test('Ctrl+V だけをブラウザーの貼り付け処理に委ねる', async () => {
  const { screen } = await setup(async () => true);
  const paste = { key: 'v', ctrlKey: true, shiftKey: false, altKey: false, metaKey: false };
  assert.equal(screen.handleKey(paste), false);
  for (const key of [
    { key: 'c' }, { ctrlKey: false }, { shiftKey: true }, { altKey: true }, { metaKey: true },
    { key: 'Insert', ctrlKey: false, shiftKey: true },
  ]) {
    assert.equal(screen.handleKey({ ...paste, ...key }), true);
  }
});

for (const failure of ['false', 'reject']) test(`端末リサイズの ${failure} を通知し成功後に解除する`, async () => {
  let fail = true;
  const h = await setup(async () => true, undefined, undefined, undefined, async () => {
    if (!fail) return true;
    if (failure === 'reject') throw new Error('IPC unavailable');
    return false;
  });
  h.resize();
  await tick();
  assert.match(h.elements['#terminal-status'].textContent, /端末サイズの反映を確認できません/);
  h.screen.input('input');
  await tick();
  assert.match(h.elements['#terminal-status'].textContent, /端末サイズの反映を確認できません/);
  fail = false;
  h.resize();
  await tick();
  assert.doesNotMatch(h.elements['#terminal-status'].textContent, /端末サイズの反映を確認できません/);
});

test('遅延した旧リサイズの失敗は新しい成功や新セッションに影響しない', async () => {
  const pending = [];
  const h = await setup(async () => true, undefined, undefined, undefined, () => new Promise(resolve => pending.push(resolve)));
  h.resize();
  h.resize();
  pending[1](true);
  await tick();
  pending[0](false);
  await tick();
  assert.doesNotMatch(h.elements['#terminal-status'].textContent, /端末サイズの反映を確認できません/);
  h.resize();
  h.event({ id: 1, type: 'exit', payload: { exitCode: 0 } });
  await h.elements['#terminal-acknowledge'].click();
  await h.elements['#terminal-start'].click();
  pending[2](false);
  await tick();
  assert.match(h.elements['#terminal-status'].textContent, /Codex を実行中/);
  assert.doesNotMatch(h.elements['#terminal-status'].textContent, /端末サイズの反映を確認できません/);
});

test('PTY 起動状態が未確認なら警告を残して同じプロジェクトの再起動だけを禁止する', async () => {
  let starts = 0;
  const harness = await setup(async () => true, undefined, undefined, async () => {
    starts++;
    return { ok: false, error: 'spawn-unconfirmed' };
  });
  assert.match(harness.elements['#terminal-status'].textContent, /起動状態は未確認/);
  assert.match(harness.elements['#terminal-status'].textContent, /終了・再起動ではプロセスの終了は保証されません/);
  assert.equal(harness.elements['#select'].disabled, false);
  assert.equal(harness.elements['#terminal-start'].disabled, true);
  await harness.elements['#terminal-start'].click();
  assert.equal(starts, 1);
});

test('長い入力を Unicode の組を分けずに順序通り送る', async () => {
  const writes = [];
  const harness = await setup(async (_id, data) => { writes.push(data); return true; });
  const input = 'a'.repeat(4095) + '😀' + '日本語'.repeat(2500);
  harness.screen.input(input);
  await tick();
  assert.equal(writes.join(''), input);
  assert.ok(writes.every(data => data.length <= 4096));
  assert.ok(writes.every(data => !/[\uD800-\uDBFF]$/.test(data) && !/^[\uDC00-\uDFFF]/.test(data)));
});

test('高頻度入力を制限内で直列化し、待機後も順序を保持する', async () => {
  const writes = [];
  const timers = [];
  let now = 10000;
  const harness = await setup(async (_id, data) => { writes.push(data); return true; }, {
    Date: { now: () => now }, setTimeout: (callback, delay) => { timers.push({ callback, delay }); }
  });
  const input = 'x'.repeat(70000);
  harness.screen.input(input);
  await tick();
  assert.ok(writes.join('').length <= 60000);
  assert.equal(timers.length, 1);
  assert.equal(timers[0].delay, 1000);
  now += 999;
  timers[0].callback();
  await tick();
  assert.ok(writes.join('').length <= 60000);
  assert.equal(timers[1].delay, 1);
  now++;
  timers[1].callback();
  await tick();
  assert.equal(writes.join(''), input);
});

for (const failure of ['reject', 'exception']) test(`入力 ${failure} を通知し後続入力を送らない`, async () => {
  const writes = [];
  const harness = await setup(async (_id, data) => {
    writes.push(data);
    if (failure === 'exception') throw new Error('IPC unavailable');
    return false;
  });
  harness.screen.input('a'.repeat(5000));
  await tick();
  harness.screen.input('b');
  await tick();
  assert.equal(writes.length, 1);
  assert.match(harness.elements['#terminal-status'].textContent, /入力を確認できません/);
});

test('入力拒否の通知は遅延した停止応答と終了通知で消えない', async () => {
  let finishStop, finishWrite;
  const harness = await setup(
    () => new Promise(resolve => { finishWrite = resolve; }),
    { Date, setTimeout: () => {} },
    () => new Promise(resolve => { finishStop = resolve; })
  );
  harness.screen.input('送信されない入力');
  const stopping = harness.elements['#terminal-stop'].click();
  finishWrite(false);
  await tick();
  assert.match(harness.elements['#terminal-status'].textContent, /入力を確認できません/);
  finishStop(true);
  await stopping;
  assert.match(harness.elements['#terminal-status'].textContent, /入力を確認できません/);
  harness.event({ id: 1, type: 'exit', payload: { exitCode: 0 } });
  assert.match(harness.elements['#terminal-status'].textContent, /入力を確認できません/);
});

test('停止要求の例外を通知し、同じ稼働中セッションを再度停止できる', async () => {
  const calls = [];
  const harness = await setup(async () => true, undefined, async id => {
    calls.push(id);
    if (calls.length === 1) throw new Error('IPC unavailable');
    return true;
  });
  await harness.elements['#terminal-stop'].click();
  assert.match(harness.elements['#terminal-status'].textContent, /終了要求と終了状態を確認できません/);
  assert.equal(harness.elements['#terminal-stop'].disabled, false);
  await harness.elements['#terminal-stop'].click();
  assert.deepEqual(calls, [1, 1]);
  assert.equal(harness.elements['#terminal-stop'].disabled, true);
});

test('終了要求後に通知がなければ所有を保ち手動確認の案内を示す', async () => {
  const timers = [], calls = [];
  const h = await setup(async () => true, { Date, setTimeout: (callback, delay) => timers.push({ callback, delay }) }, async id => { calls.push(id); return true; });
  await h.elements['#terminal-stop'].click();
  assert.match(h.elements['#terminal-status'].textContent, /終了を要求しました/);
  assert.equal(h.elements['#terminal-stop'].disabled, true);
  timers.find(x => x.delay === 5000).callback();
  assert.match(h.elements['#terminal-status'].textContent, /終了を確認できません/);
  assert.match(h.elements['#terminal-status'].textContent, /アプリの終了だけではプロセスの終了は保証されません/);
  assert.equal(h.elements['#terminal-start'].disabled, true);
  assert.equal(h.elements['#terminal-acknowledge'].disabled, true);
  assert.deepEqual(calls, [1]);
});

test('停止の応答自体が失われても時間内に未確認を表示し、遅い応答で覆さない', async () => {
  let expire, reply;
  const h = await setup(async () => true, { Date, setTimeout: fn => { expire = fn; } },
    () => new Promise(resolve => { reply = resolve; }));
  const stopping = h.elements['#terminal-stop'].click();
  expire();
  await stopping;
  reply(true);
  await tick();
  assert.match(h.elements['#terminal-status'].textContent, /終了を確認できません/);
  assert.ok(h.elements['#terminal-start'].disabled);
  assert.ok(h.elements['#terminal-acknowledge'].disabled);
});

test('旧セッションの停止タイマーは新セッションに影響しない', async () => {
  const timers = [];
  const h = await setup(async () => true, { Date, setTimeout: (callback, delay) => timers.push({ callback, delay }) });
  await h.elements['#terminal-stop'].click();
  const oldTimer = timers.find(x => x.delay === 5000);
  h.event({ id: 1, type: 'exit', payload: { exitCode: 0 } });
  oldTimer.callback();
  assert.match(h.elements['#terminal-status'].textContent, /端末は終了しました/);
  await h.elements['#terminal-acknowledge'].click();
  await h.elements['#terminal-start'].click();
  const message = h.elements['#terminal-status'].textContent;
  oldTimer.callback();
  assert.equal(h.elements['#terminal-status'].textContent, message);
  assert.equal(h.elements['#terminal-stop'].disabled, false);
});

test('終了通知後に停止要求が例外となっても、終了表示と停止不可を維持する', async () => {
  let rejectStop;
  const harness = await setup(async () => true, undefined, () => new Promise((_resolve, reject) => { rejectStop = reject; }));
  const stopping = harness.elements['#terminal-stop'].click();
  harness.event({ id: 1, type: 'exit', payload: { exitCode: 0 } });
  rejectStop(new Error('IPC unavailable'));
  await stopping;
  assert.match(harness.elements['#terminal-status'].textContent, /端末は終了しました/);
  assert.equal(harness.elements['#terminal-stop'].disabled, true);
  assert.equal(harness.elements['#terminal-acknowledge'].disabled, false);
});

test('旧セッションの遅延した停止例外は新セッションの表示や停止ボタンに影響しない', async () => {
  let rejectOld, resolveNew;
  const harness = await setup(async () => true, undefined, id => id === 1
    ? new Promise((_resolve, reject) => { rejectOld = reject; })
    : new Promise(resolve => { resolveNew = resolve; }));
  const oldStop = harness.elements['#terminal-stop'].click();
  harness.event({ id: 1, type: 'exit', payload: { exitCode: 0 } });
  await harness.elements['#terminal-acknowledge'].click();
  await harness.elements['#terminal-start'].click();
  const newStop = harness.elements['#terminal-stop'].click();
  const currentMessage = harness.elements['#terminal-status'].textContent;
  rejectOld(new Error('late IPC failure'));
  await oldStop;
  assert.equal(harness.elements['#terminal-status'].textContent, currentMessage);
  assert.equal(harness.elements['#terminal-stop'].disabled, true);
  resolveNew(true);
  await newStop;
});

test('セッション終了時に残る入力を破棄し、旧応答を新セッションへ送らない', async () => {
  const writes = [];
  let complete;
  const harness = await setup((id, data) => {
    writes.push({ id, data });
    return id === 1 ? new Promise(resolve => { complete = resolve; }) : Promise.resolve(true);
  });
  harness.screen.input('a'.repeat(5000));
  harness.event({ id: 1, type: 'exit', payload: { exitCode: 0 } });
  assert.match(harness.elements['#terminal-status'].textContent, /未送信の入力/);
  await harness.elements['#terminal-acknowledge'].click();
  await harness.elements['#terminal-start'].click();
  harness.screen.input('新しい入力');
  complete(false);
  await tick();
  assert.deepEqual(writes, [{ id: 1, data: 'a'.repeat(4096) }, { id: 2, data: '新しい入力' }]);
  assert.doesNotMatch(harness.elements['#terminal-status'].textContent, /入力を確認できません/);
});

test('入力キューの上限超過を通知し、超過した入力を送らない', async () => {
  const writes = [];
  const harness = await setup(async (_id, data) => { writes.push(data); return true; });
  harness.screen.input('x'.repeat(262145));
  await tick();
  assert.equal(writes.length, 0);
  assert.match(harness.elements['#terminal-status'].textContent, /送信されませんでした/);
});
