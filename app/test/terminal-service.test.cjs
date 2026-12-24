const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { TerminalService } = require('../dist/terminal/terminal-service.js');

function mockPty() {
  const listeners = {};
  const calls = [];
  const pty = {
    onData(fn) { listeners.data = fn; return { dispose() { delete listeners.data; } }; },
    onExit(fn) { listeners.exit = fn; return { dispose() { delete listeners.exit; } }; },
    write(value) { calls.push(['write', value]); },
    resize(cols, rows) { calls.push(['resize', cols, rows]); },
    kill() { calls.push(['kill']); }
  };
  return { pty, listeners, calls };
}

async function fixture(t, createFactory) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'terminal-'));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const cwd = path.join(root, '日本語 空白');
  await fs.mkdir(cwd);
  const executable = path.join(root, 'test.exe');
  await fs.writeFile(executable, 'fake');
  const fake = mockPty();
  const calls = [];
  const factory = createFactory ? createFactory(fake) : { spawn(...args) { calls.push(args); return fake.pty; } };
  return { root, cwd, executable, fake, calls, service: new TerminalService(factory, 'win32') };
}

test('PTY を選択した cwd で直接起動し入出力・サイズ・終了を転送する', async t => {
  const f = await fixture(t);
  const data = []; const exits = [];
  const result = await f.service.start({ cwd: f.cwd, executable: f.executable, args: ['a b'], cols: 80, rows: 24, env: { PATH: 'p' } }, { data: x => data.push(x), exit: x => exits.push(x) });
  assert.equal(result.ok, true);
  result.session.activate();
  assert.equal(f.calls[0][0], f.executable);
  assert.deepEqual(f.calls[0][1], ['a b']);
  assert.equal(f.calls[0][2].cwd, f.cwd);
  assert.deepEqual(f.calls[0][2].env, { PATH: 'p' });
  f.fake.listeners.data('\x1b[31m日本語');
  assert.deepEqual(data, ['\x1b[31m日本語']);
  assert.equal(result.session.write('こんにちは\r'), true);
  assert.equal(result.session.resize(100, 30), true);
  assert.equal(result.session.resize(0, 30), false);
  assert.equal(result.session.write('x'.repeat(65537)), false);
  f.fake.listeners.exit({ exitCode: 7 });
  assert.deepEqual(exits, [{ exitCode: 7 }]);
  assert.equal(result.session.write('after'), false);
  assert.equal(result.session.close(), false);
  assert.deepEqual(f.fake.calls, [['write', 'こんにちは\r'], ['resize', 100, 30]]);
});

test('終了要求は自身の PTY だけに送られ、実際の終了通知までは実行中とする', async t => {
  const f = await fixture(t); const exits = [];
  const options = { cwd: f.cwd, executable: f.executable, cols: 80, rows: 24 };
  const result = await f.service.start(options, { data() {}, exit: x => exits.push(x) });
  assert.equal(result.ok, true);
  result.session.activate();
  assert.equal(result.session.close(), true);
  assert.equal(result.session.close(), false);
  assert.equal(result.session.write('x'), false);
  assert.equal((await f.service.start(options, { data() {}, exit() {} })).error, 'busy');
  assert.deepEqual(exits, []);
  f.fake.listeners.exit({ exitCode: 1, signal: 9 });
  assert.deepEqual(exits, [{ exitCode: 1, signal: 9 }]);
  assert.equal((await f.service.start(options, { data() {}, exit() {} })).ok, true);
  assert.deepEqual(f.fake.calls, [['kill']]);
});

test('無効な cwd、未存在 exe、batch、起動失敗を区別する', async t => {
  const f = await fixture(t, () => ({ spawn() { throw Object.assign(new Error('denied'), { code: 'EACCES' }); } }));
  const events = { data() {}, exit() {} };
  const opts = { cwd: f.cwd, executable: f.executable, cols: 80, rows: 24 };
  assert.equal((await f.service.start({ ...opts, cwd: path.join(f.root, 'missing') }, events)).error, 'invalid-workspace');
  assert.equal((await f.service.start({ ...opts, executable: path.join(f.root, 'missing.exe') }, events)).error, 'executable-not-found');
  assert.equal((await f.service.start({ ...opts, executable: path.join(f.root, 'codex.cmd') }, events)).error, 'unsupported-executable');
  assert.equal((await f.service.start({ ...opts, executable: 'codex.exe' }, events)).error, 'unsupported-executable');
  assert.equal((await f.service.start(opts, events)).error, 'spawn-unconfirmed');
  assert.equal((await f.service.start(opts, events)).error, 'busy');
});

test('spawn が副作用の後に例外を出したらプロセス不明として再起動しない', async t => {
  let processMayExist = false;
  const f = await fixture(t, () => ({ spawn() {
    processMayExist = true;
    throw Object.assign(new Error('native failure after side effect'), { code: 'ENOENT' });
  } }));
  const options = { cwd: f.cwd, executable: f.executable, cols: 80, rows: 24 };
  assert.equal((await f.service.start(options, { data() {}, exit() {} })).error, 'spawn-unconfirmed');
  assert.equal(processMayExist, true);
  assert.equal(f.service.currentSession, null);
  assert.equal((await f.service.start(options, { data() {}, exit() {} })).error, 'busy');
});

test('起動途中の同時要求を拒否し、終了要求が失敗したら再試行できる', async t => {
  const f = await fixture(t); const events = { data() {}, exit() {} };
  const options = { cwd: f.cwd, executable: f.executable, cols: 80, rows: 24 };
  const first = f.service.start(options, events);
  assert.equal((await f.service.start(options, events)).error, 'busy');
  const result = await first;
  assert.equal(result.ok, true);
  let attempts = 0;
  f.fake.pty.kill = () => { if (++attempts === 1) throw new Error('failure'); };
  assert.equal(result.session.close(), false);
  assert.equal(result.session.close(), true);
});

test('ファイル検証が停止中でも取消は完了し、遅れて戻っても PTY を起動しない', async t => {
  const f = await fixture(t);
  const original = fs.stat;
  let release;
  let invoked;
  const called = new Promise(resolve => { invoked = resolve; });
  fs.stat = async (...args) => {
    if (args[0] === f.cwd) {
      invoked();
      await new Promise(resolve => { release = resolve; });
    }
    return original(...args);
  };
  t.after(() => { fs.stat = original; if (release) release(); });
  const controller = new AbortController();
  const pending = f.service.start({ cwd: f.cwd, executable: f.executable, cols: 80, rows: 24, signal: controller.signal }, { data() {}, exit() {} });
  await called;
  controller.abort();
  assert.equal((await pending).error, 'cancelled');
  assert.equal(f.calls.length, 0);
  release();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(f.calls.length, 0);
});

test('登録中の同期終了を保持し、開始応答後の activate で一度だけ通知する', async t => {
  const f = await fixture(t, fake => ({ spawn() {
    fake.pty.onExit = fn => { fn({ exitCode: 9 }); return { dispose() {} }; };
    fake.pty.onData = () => { throw new Error('終了後は購読しない'); };
    return fake.pty;
  } }));
  const exits = [];
  const options = { cwd: f.cwd, executable: f.executable, cols: 80, rows: 24 };
  const result = await f.service.start(options, { data() {}, exit: x => exits.push(x) });
  assert.equal(result.ok, true);
  assert.equal(result.session.state, 'exited');
  assert.deepEqual(exits, []);
  result.session.activate(); result.session.activate();
  assert.deepEqual(exits, [{ exitCode: 9 }]);
  assert.equal((await f.service.start(options, { data() {}, exit() {} })).ok, true);
});

test('早期出力を activate まで保持し、上限超過は明示する', async t => {
  const f = await fixture(t, fake => ({ spawn() {
    fake.pty.onData = fn => { fn('early'); fn('x'.repeat(1024 * 1024)); return { dispose() {} }; };
    return fake.pty;
  } }));
  const received = [];
  const result = await f.service.start({ cwd: f.cwd, executable: f.executable, cols: 80, rows: 24 }, {
    data: x => received.push(x), exit() {}, overflow: () => received.push('overflow')
  });
  assert.equal(result.ok, true);
  assert.equal(result.session.outputTruncated, true);
  assert.deepEqual(received, []);
  result.session.activate();
  assert.deepEqual(received, ['early', 'overflow']);
});

test('データ購読失敗でも exit 購読と所有権を保ち、終了確認まで再起動を拒否する', async t => {
  const f = await fixture(t, fake => ({ spawn() {
    fake.pty.onData = () => { throw new Error('attach failed'); };
    return fake.pty;
  } }));
  const events = { data() {}, exit() {} };
  const options = { cwd: f.cwd, executable: f.executable, cols: 80, rows: 24 };
  const result = await f.service.start(options, events);
  assert.equal(result.ok, false);
  assert.equal(result.error, 'launch-failed');
  assert.equal(result.session.state, 'termination-requested');
  assert.deepEqual(f.fake.calls, [['kill']]);
  assert.equal((await f.service.start(options, events)).error, 'busy');
  f.fake.listeners.exit({ exitCode: 1 });
  assert.equal(result.session.state, 'exited');
  assert.notEqual((await f.service.start(options, events)).error, 'busy');
});

test('終了監視の登録に失敗した場合は終了未確認として所有権を維持する', async t => {
  const f = await fixture(t, fake => ({ spawn() {
    fake.pty.onExit = () => { throw new Error('attach failed'); };
    return fake.pty;
  } }));
  const events = { data() {}, exit() {} };
  const options = { cwd: f.cwd, executable: f.executable, cols: 80, rows: 24 };
  const result = await f.service.start(options, events);
  assert.equal(result.ok, false);
  assert.equal(result.session.state, 'exit-unconfirmed');
  assert.equal(f.service.currentSession, result.session);
  assert.deepEqual(f.fake.calls, [['kill']]);
  assert.equal((await f.service.start(options, events)).error, 'busy');
});
