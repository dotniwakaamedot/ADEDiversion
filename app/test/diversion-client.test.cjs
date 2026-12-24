const { test } = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const { realpath, mkdtemp, writeFile, rm } = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const { EventEmitter } = require('node:events');
const { PassThrough } = require('node:stream');
const { DiversionClient } = require('../dist/diversion/client.js');

// The stub is a real child process; only the fixed Diversion command arguments are intercepted.
function childStub(script, calls = []) {
  return (file, args, options) => {
    calls.push({ file, args: [...args], options });
    return spawn(process.execPath, ['-e', script, ...args], options);
  };
}

test('固定の読み取りコマンドだけを選択ディレクトリで実行し、生の結果を未検証として返す', async () => {
  const calls = [];
  const spawnProcess = childStub("process.stdout.write(process.argv[1] === 'status' ? 'status raw' : 'M\\t日本語.txt\\n')", calls);
  const client = new DiversionClient({ rootGuard: async () => true, executable: process.execPath, spawnProcess });
  const result = await client.changes(process.cwd());
  assert.deepEqual(result, { kind: 'unverified', beforeStatus: 'status raw', output: 'M\t日本語.txt\n', afterStatus: 'status raw', statusChanged: false });
  assert.deepEqual(calls.map(call => call.args), [
    ['status', '--nowait', '--no-limit'], ['diff', '--name-status'], ['status', '--nowait', '--no-limit']
  ]);
  for (const call of calls) {
    assert.equal(call.file, await realpath(process.execPath));
    assert.equal(call.options.cwd, await realpath(process.cwd()));
    assert.equal(call.options.shell, false);
    assert.equal(call.options.windowsHide, true);
  }
});

test('空の差分でも変更なしと判定しない', async () => {
  const calls = [];
  const client = new DiversionClient({ rootGuard: async () => true, executable: process.execPath, spawnProcess: childStub('', calls) });
  const result = await client.diff(process.cwd());
  assert.equal(result.kind, 'unverified');
  assert.equal(result.output, '');
  assert.deepEqual(calls[1].args, ['diff', '--color', 'never']);
});

test('status が前後で変わった場合を通知する', async () => {
  let count = 0;
  const spawnProcess = (file, args, options) => spawn(process.execPath, ['-e', `process.stdout.write(${JSON.stringify(String(++count))})`], options);
  const result = await new DiversionClient({ rootGuard: async () => true, executable: process.execPath, spawnProcess }).diff(process.cwd());
  assert.equal(result.kind, 'unverified');
  assert.equal(result.statusChanged, true);
});

test('status の失敗時には空の diff を取得せず、エラーを空結果にしない', async () => {
  const calls = [];
  const client = new DiversionClient({ rootGuard: async () => true, executable: process.execPath, spawnProcess: childStub("process.stdout.write('private error'); process.exit(3)", calls) });
  assert.deepEqual(await client.changes(process.cwd()), { kind: 'failure', reason: 'exit', exitCode: 3 });
  assert.equal(calls.length, 1);
});

test('同期停止の診断が status に出た場合、終了コード 0 でも取得を中断する', async () => {
  const calls = [];
  const stdout = 'Workspace sync is paused.\r\nLast error: private diagnostic\r\n';
  const client = new DiversionClient({
    rootGuard: async () => true, executable: process.execPath,
    spawnProcess: childStub(`process.stdout.write(${JSON.stringify(stdout)})`, calls),
  });
  const expected = { kind: 'failure', reason: 'sync-error', snapshotInvalidated: true };
  assert.deepEqual(await client.status(process.cwd()), expected);
  assert.deepEqual(await client.listFiles(process.cwd()), expected);
  assert.ok(calls.every(call => call.args[0] === 'status'));
});

test('同期停止の診断の判定は status に限り、停止だけの場合と diff の本文を保持する', async () => {
  const stdout = 'Workspace sync is paused.\nLast error: plain file text\n';
  const client = new DiversionClient({
    rootGuard: async () => true, executable: process.execPath,
    spawnProcess: childStub(`process.stdout.write(process.argv[1] === 'status' ?
      'Workspace sync is paused.\\n' : ${JSON.stringify(stdout)})`),
  });
  assert.deepEqual(await client.status(process.cwd()), {
    kind: 'unverified', status: 'Workspace sync is paused.\n',
  });
  const result = await client.diff(process.cwd());
  assert.equal(result.kind, 'unverified');
  assert.equal(result.output, stdout);
});

test('実測した管理外エラーだけを分類し、未知の診断を漏らさない', async () => {
  const message = 'Current directory is not a diversion repository (neither is any of its parent directories).';
  for (const suffix of ['', '\n', '\r\n']) {
    const script = `process.stdout.write(${JSON.stringify(message + suffix)}); process.exit(3)`;
    const result = await new DiversionClient({ rootGuard: async () => true, executable: process.execPath, spawnProcess: childStub(script) }).status(process.cwd());
    assert.deepEqual(result, { kind: 'failure', reason: 'not-repository', exitCode: 3 });
  }
  for (const [output, code, stderr] of [[message + '\nprivate', 3, ''], [message, 2, ''], [message, 3, 'private']]) {
    const script = `process.stdout.write(${JSON.stringify(output)}); process.stderr.write(${JSON.stringify(stderr)}); process.exit(${code})`;
    const result = await new DiversionClient({ rootGuard: async () => true, executable: process.execPath, spawnProcess: childStub(script) }).status(process.cwd());
    assert.deepEqual(result, { kind: 'failure', reason: 'exit', exitCode: code });
  }
});

test('認証不足は実測と一致する出力だけを通知し、古い差分の選択を無効にする', async () => {
  const message = 'no credentials found for the account. User is logged out\nYou are not logged in. Please run login command.\n';
  const options = { rootGuard: async () => true, executable: process.execPath };
  const expected = { kind: 'failure', reason: 'authentication-required', exitCode: 3, snapshotInvalidated: true };
  const names = 'M\tpackage.json\n';
  let failingCommand;
  const client = new DiversionClient({ ...options, spawnProcess: (file, args, spawnOptions) => {
    const script = args[0] === failingCommand ? `process.stdout.write(${JSON.stringify(message)}); process.exit(3)`
      : `process.stdout.write(${JSON.stringify(args[0] === 'status' ? 'status' : names)})`;
    return childStub(script)(file, args, spawnOptions);
  } });
  const directory = path.join(__dirname, '..');
  const list = await client.listFiles(directory);
  assert.equal(list.kind, 'unverified-list');
  failingCommand = 'status';
  assert.deepEqual(await client.status(directory), expected);
  assert.deepEqual(await client.diffFile(directory, list.snapshot, list.entries[0].id), { kind: 'failure', reason: 'stale-selection' });
  failingCommand = 'diff';
  assert.deepEqual(await client.diff(directory), expected);

  for (const [output, code, stderr] of [[message + 'private', 3, ''], [message, 2, ''], [message, 3, 'private']]) {
    const script = `process.stdout.write(${JSON.stringify(output)}); process.stderr.write(${JSON.stringify(stderr)}); process.exit(${code})`;
    const result = await new DiversionClient({ ...options, spawnProcess: childStub(script) }).status(directory);
    assert.deepEqual(result, { kind: 'failure', reason: 'exit', exitCode: code });
  }
});

test('不正なディレクトリと実行ファイル不在を失敗として返す', async () => {
  const calls = [];
  const client = new DiversionClient({ rootGuard: async () => true, executable: path.join(process.cwd(), 'not-an-existing-diversion-cli-123.exe'), spawnProcess: (file, args, options) => { calls.push(args); return spawn(file, args, options); } });
  assert.deepEqual(await client.status('relative'), { kind: 'failure', reason: 'invalid-directory' });
  assert.equal(calls.length, 0);
  assert.deepEqual(await client.status(process.cwd()), { kind: 'failure', reason: 'launch' });
});

test('出力過多、標準エラー、壊れた UTF-8、時間切れは部分結果を返さない', async () => {
  const cases = [
    ["process.stdout.write('123456789')", { maxOutputBytes: 8 }, 'output-limit'],
    ["process.stderr.write('warning')", {}, 'diagnostic'],
    ["process.stdout.write(Buffer.from([255]))", {}, 'encoding'],
    ["setTimeout(() => {}, 10000)", { timeoutMs: 100 }, 'timeout']
  ];
  for (const [script, options, reason] of cases) {
    const client = new DiversionClient({ rootGuard: async () => true, ...options, executable: process.execPath, spawnProcess: childStub(script) });
    assert.deepEqual(await client.status(process.cwd()), { kind: 'failure', reason });
  }
});

test('ディレクトリ以外や不正な制限は拒否する', async () => {
  assert.throws(() => new DiversionClient({ rootGuard: async () => true, timeoutMs: 0 }), RangeError);
  assert.throws(() => new DiversionClient({ rootGuard: async () => true, maxOutputBytes: Infinity }), RangeError);
  assert.throws(() => new DiversionClient({ rootGuard: async () => true, executable: 'relative.exe' }), TypeError);
  assert.deepEqual(await new DiversionClient().status(__filename), { kind: 'failure', reason: 'invalid-directory' });
});

test('作業領域の内部にある実行ファイルは許可しない', async () => {
  const calls = [];
  const client = new DiversionClient({ rootGuard: async () => true, executable: process.execPath, spawnProcess: childStub('', calls) });
  assert.deepEqual(await client.status(path.dirname(await realpath(process.execPath))), { kind: 'failure', reason: 'launch' });
  assert.equal(calls.length, 0);
});

test('PATH に作業領域があってもその偽 dv.exe を起動しない', async () => {
  const parent = await realpath(os.tmpdir());
  const directory = await mkdtemp(path.join(parent, 'diversion-path-test-'));
  const previous = process.env.PATH;
  try {
    await writeFile(path.join(directory, 'dv.exe'), 'not an executable');
    process.env.PATH = directory;
    const calls = [];
    const result = await new DiversionClient({ rootGuard: async () => true, spawnProcess: childStub('', calls) }).status(directory);
    assert.deepEqual(result, { kind: 'failure', reason: 'launch' });
    assert.equal(calls.length, 0);
  } finally {
    if (previous === undefined) delete process.env.PATH; else process.env.PATH = previous;
    const resolved = await realpath(directory);
    assert.equal(path.dirname(resolved), parent);
    assert.ok(path.basename(resolved).startsWith('diversion-path-test-'));
    await rm(resolved, { recursive: true, force: true });
  }
});

test('並行要求を抑止し、終了が未確認なら次の起動を塞ぐ', async () => {
  const child = new EventEmitter();
  child.pid = 111;
  child.stdin = new PassThrough(); child.stdout = new PassThrough(); child.stderr = new PassThrough();
  child.kill = () => false;
  const client = new DiversionClient({ rootGuard: async () => true, executable: process.execPath, timeoutMs: 20, terminationGraceMs: 20, spawnProcess: () => child });
  const first = client.status(process.cwd());
  assert.deepEqual(await client.status(process.cwd()), { kind: 'failure', reason: 'busy' });
  assert.deepEqual(await first, { kind: 'failure', reason: 'termination-unconfirmed' });
  assert.deepEqual(await client.status(process.cwd()), { kind: 'failure', reason: 'termination-unconfirmed' });
  assert.equal(await client.dispose(), false);
  assert.deepEqual(await client.status(process.cwd()), { kind: 'failure', reason: 'disposed' });
  child.emit('close', 0, null);
});

test('dispose で起動済み子に終了を要求し、以後の起動を拒む', async () => {
  let child;
  const client = new DiversionClient({ rootGuard: async () => true, executable: process.execPath, spawnProcess: (file, args, options) => {
    child = spawn(process.execPath, ['-e', 'setTimeout(() => {}, 10000)'], options);
    return child;
  } });
  const pending = client.status(process.cwd());
  while (!child) await new Promise(resolve => setTimeout(resolve, 5));
  assert.equal(await client.dispose(), true);
  assert.deepEqual(await pending, { kind: 'failure', reason: 'disposed' });
  assert.deepEqual(await client.status(process.cwd()), { kind: 'failure', reason: 'disposed' });
});
