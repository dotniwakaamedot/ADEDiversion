const { test } = require('node:test');
const assert = require('node:assert/strict');
const { mkdtemp, writeFile, mkdir, realpath, rm, symlink } = require('node:fs/promises');
const { spawn } = require('node:child_process');
const os = require('node:os');
const path = require('node:path');
const { DiversionClient, parseChangeNames } = require('../dist/diversion/client.js');

test('実測した A/M/D と明確な R 行を解析し、曖昧なパスを未対応として数える', () => {
  const result = parseChangeNames('A\tprobe/日本語 sample.txt\nM\tother.txt\nR\told\tnew\nD\tremoved\nA\t../outside\nA\tC:/outside\nA\tbad\\path\nA\ttab\tname\nA\tCON.txt\n');
  assert.deepEqual(result.entries, [
    { status: 'A', path: 'probe/日本語 sample.txt' }, { status: 'M', path: 'other.txt' }, { status: 'D', path: 'removed' }
  ]);
  assert.equal(result.unsupportedLines, 6);
  assert.deepEqual(parseChangeNames(''), { entries: [], unsupportedLines: 0, omittedEntries: 0 });
});

test('R は区切りが一つで旧新両パスが安全な場合のみ認識する', () => {
  const result = parseChangeNames('R\tprobe/old.txt -> probe/new.txt\nR\t../old -> probe/new\nR\tprobe/a -> probe/b -> probe/c\nR\tprobe/a -> probe/a\nD\t../outside\n');
  assert.deepEqual(result.entries, [{ status: 'R', previousPath: 'probe/old.txt', path: 'probe/new.txt' }]);
  assert.equal(result.unsupportedLines, 4);
});

test('一覧を 500 件に制限し、省略数と未対応数を区別する', () => {
  const many = Array.from({ length: 503 }, (_, i) => `A\tfile-${i}.txt`).join('\n') + '\nR\told\tnew\n';
  const result = parseChangeNames(many);
  assert.equal(result.entries.length, 500);
  assert.equal(result.omittedEntries, 3);
  assert.equal(result.unsupportedLines, 1);
});

test('曖昧な diff header の区切りを含む名前は選択しない', () => {
  const parsed = parseChangeNames('A\tfoo b/bar.txt\nR\tfoo b/old -> new.txt\n');
  assert.equal(parsed.entries.length, 0);
  assert.equal(parsed.unsupportedLines, 2);
});

async function fixture(run) {
  const parent = await realpath(os.tmpdir());
  const dir = await mkdtemp(path.join(parent, 'diversion-file-test-'));
  try {
    await mkdir(path.join(dir, 'probe'));
    await writeFile(path.join(dir, 'probe', '日本語 sample.txt'), 'x');
    await writeFile(path.join(dir, 'probe', 'sample.bin'), Buffer.from([0, 1, 2]));
    await run(dir);
  } finally {
    const target = await realpath(dir);
    assert.equal(path.dirname(target), parent);
    assert.ok(path.basename(target).startsWith('diversion-file-test-'));
    await rm(target, { recursive: true, force: true });
  }
}

test('子フォルダーと偽 marker の二重配置は CLI 呼出前に拒否する', async () => fixture(async dir => {
  await mkdir(path.join(dir, '.diversion'));
  const child = path.join(dir, 'probe');
  let calls = 0;
  const client = new DiversionClient({ executable: process.execPath, spawnProcess: () => { calls++; throw new Error('must not run'); } });
  for (const createFake of [false, true]) {
    if (createFake) await mkdir(path.join(child, '.diversion'));
    assert.deepEqual(await client.status(child), { kind: 'failure', reason: 'unconfirmed-workspace-root' });
    assert.deepEqual(await client.listFiles(child), { kind: 'failure', reason: 'unconfirmed-workspace-root' });
    assert.deepEqual(await client.diff(child), { kind: 'failure', reason: 'unconfirmed-workspace-root' });
  }
  assert.equal(calls, 0);
}));

test('個別 diff は単一の一致 header 以外を返さず権限を破棄する', async () => fixture(async dir => {
  for (const output of [
    '',
    'diff --git a/probe/other.txt b/probe/other.txt\n',
    'diff --git "a/probe/sample.bin" "b/probe/sample.bin"\n',
    'diff --git a/probe/sample.bin b/probe/sample.bin\ndiff --git a/other b/other\n',
    '+diff --git a/probe/sample.bin b/probe/sample.bin\n'
  ]) {
    const client = new DiversionClient({ rootGuard: async () => true, executable: process.execPath,
      spawnProcess: fakeCli('A\tprobe/sample.bin\n', output, []) });
    const list = await client.listFiles(dir);
    assert.equal(list.kind, 'unverified-list');
    assert.deepEqual(await client.diffFile(dir, list.snapshot, list.entries[0].id), { kind: 'failure', reason: 'unsupported-path', snapshotInvalidated: true });
    assert.deepEqual(await client.diffFile(dir, list.snapshot, list.entries[0].id), { kind: 'failure', reason: 'stale-selection' });
  }
}));

function fakeCli(names, output, calls) {
  return (file, args, options) => {
    calls.push([...args]);
    const body = args[0] === 'status' ? 'same status' : args.includes('--name-status') ? names : output;
    return spawn(process.execPath, ['-e', `process.stdout.write(${JSON.stringify(body)})`], options);
  };
}

test('待機付き状態と diff の既知形式が前後一致した場合だけ CLI の変更なし報告を返す', async () => fixture(async dir => {
  const clean = 'In repo sample dv.repo.12345678-1234-1234-1234-123456789abc\nOn branch main dv.branch.1\nCloud workspace is over commit dv.commit.1\nWorking in workspace example (dv.ws.12345678-1234-1234-1234-123456789abc)\nYour workspace has no changes.\n\n';
  const noChanges = 'No changes detected\n';
  const cleanModes = ['clean', 'current-version', '1945-clean', '1977-clean', 'detached', 'different-nowait'];
  for (const mode of [...cleanModes, 'different-version', 'paused', 'unresolved-merge', 'current-unresolved-merge', '1945-unresolved-merge', '1977-unresolved-merge', 'unknown-line', 'changed-status', 'diff-changed', 'empty-diff']) {
    const calls = [];
    let waitingCount = 0;
    let diffCount = 0;
    const spawnProcess = (file, args, options) => {
      calls.push([...args]);
      let body;
      if (args[0] === '--version') {
        if (mode === 'different-version') body = 'v1.7.0\n';
        else if (mode.startsWith('1945-')) body = 'v1.6.1945\n';
        else if (mode.startsWith('1977-')) body = 'v1.6.1977\n';
        else body = mode.startsWith('current-') ? 'v1.6.1469\r\n' : 'v1.6.1300\n';
      }
      else if (args[0] === 'status') {
        if (!args.includes('--nowait')) waitingCount++;
        body = mode === 'detached' ? clean.replace('On branch main dv.branch.1', 'Detached from branch') : clean;
        if (mode === 'different-nowait' && args.includes('--nowait')) body = 'preliminary status';
        if (mode === 'paused' && !args.includes('--nowait')) body += 'Workspace sync is paused.\n';
        if (mode.endsWith('unresolved-merge') && !args.includes('--nowait')) body = body.replace('Your workspace has no changes.', '1 unresolved merge(s)\nYour workspace has no changes.');
        if (mode === 'unknown-line' && !args.includes('--nowait')) body += 'unexpected diagnostic\n';
        if (mode === 'changed-status' && waitingCount > 1) body = clean.replace('dv.commit.1', 'dv.commit.2');
      } else {
        diffCount++;
        body = mode === 'empty-diff' ? '' : mode === 'diff-changed' && diffCount > 1 ? 'A\tother.txt\n' : noChanges;
      }
      return spawn(process.execPath, ['-e', `process.stdout.write(${JSON.stringify(body)})`], options);
    };
    const result = await new DiversionClient({ rootGuard: async () => true, executable: process.execPath, spawnProcess }).listFiles(dir);
    assert.equal(result.kind, 'unverified-list');
    assert.equal(result.cliReportsNoChanges, cleanModes.includes(mode), mode);
    if (cleanModes.includes(mode)) {
      assert.equal(result.raw, noChanges);
      assert.equal(result.unsupportedLines, 0);
      assert.equal(result.entries.length, 0);
      assert.equal(result.statusAtList, mode === 'detached' ? clean.replace('On branch main dv.branch.1', 'Detached from branch') : clean);
      assert.deepEqual(calls.filter(args => args[0] === 'status' && !args.includes('--nowait')), [['status', '--no-limit'], ['status', '--no-limit']]);
    } else if (mode !== 'empty-diff') {
      assert.equal(result.unsupportedLines, 1, mode);
    }
  }
}));

test('一覧の ID だけで個別 diff を取得し、固定 argv とオプション終端を使う', async () => fixture(async dir => {
  const names = 'A\tprobe\nA\tprobe/日本語 sample.txt\nA\tprobe/sample.bin\n';
  const calls = [];
  const client = new DiversionClient({ rootGuard: async () => true, executable: process.execPath, spawnProcess: fakeCli(names, 'diff --git a/probe/sample.bin b/probe/sample.bin\nBinary files /dev/null and b/probe/sample.bin differ\n', calls) });
  const list = await client.listFiles(dir);
  assert.equal(list.kind, 'unverified-list');
  assert.equal(list.entries.length, 3);
  assert.equal(list.unsupportedLines, 0);
  assert.equal(list.omittedEntries, 0);
  assert.equal(list.metadataIncomplete, false);
  assert.equal(list.entries[0].fileKind, 'directory');
  assert.equal(list.entries[1].fileKind, 'file');
  assert.deepEqual(await client.diffFile(dir, list.snapshot, list.entries[0].id), { kind: 'failure', reason: 'unsupported-path' });
  assert.deepEqual(await client.diffFile(dir, list.snapshot, '../outside'), { kind: 'failure', reason: 'unsupported-path' });
  const result = await client.diffFile(dir, list.snapshot, list.entries[2].id);
  assert.equal(result.kind, 'unverified-file-diff');
  assert.equal(result.format, 'binary-unsupported');
  assert.equal(result.statusChanged, false);
  assert.deepEqual(calls.at(-2), ['diff', '--color', 'never', '--', 'probe/sample.bin']);
}));

test('削除対象は未確認バージョンを拒否し、R は新名から個別取得する', async () => fixture(async dir => {
  const names = 'D\tprobe/deleted.txt\nR\tprobe/old.txt -> probe/日本語 sample.txt\n';
  const calls = [];
  const client = new DiversionClient({ rootGuard: async () => true, executable: process.execPath, spawnProcess: fakeCli(names, 'diff --git a/probe/old.txt b/probe/日本語 sample.txt\n', calls) });
  const list = await client.listFiles(dir);
  assert.equal(list.kind, 'unverified-list');
  assert.deepEqual(list.entries.map(({ status, path, previousPath, fileKind }) => ({ status, path, previousPath, fileKind })), [
    { status: 'D', path: 'probe/deleted.txt', previousPath: undefined, fileKind: 'deleted' },
    { status: 'R', path: 'probe/日本語 sample.txt', previousPath: 'probe/old.txt', fileKind: 'file' }
  ]);
  assert.deepEqual(await client.diffFile(dir, list.snapshot, list.entries[0].id), { kind: 'failure', reason: 'unsupported-path' });
  assert.equal((await client.diffFile(dir, list.snapshot, list.entries[1].id)).kind, 'unverified-file-diff');
  assert.deepEqual(calls.at(-2), ['diff', '--color', 'never', '--', 'probe/日本語 sample.txt']);
}));

test('削除対象の親が不明、または取得前に対象が復活した場合は拒否する', async () => fixture(async dir => {
  const names = 'D\tmissing/child.txt\nD\tprobe/deleted.txt\nD\tprobe/sample.bin\n';
  const client = new DiversionClient({ rootGuard: async () => true, executable: process.execPath, spawnProcess: fakeCli(names, 'text', []) });
  const list = await client.listFiles(dir);
  assert.deepEqual(list.entries.map(entry => entry.fileKind), ['unknown', 'deleted', 'unknown']);
  await writeFile(path.join(dir, 'probe', 'deleted.txt'), 'restored');
  assert.deepEqual(await client.diffFile(dir, list.snapshot, list.entries[1].id), { kind: 'failure', reason: 'stale-selection' });
}));

test('削除対象の親が作業領域外への junction なら選択しない', async t => fixture(async dir => {
  try { await symlink(path.dirname(dir), path.join(dir, 'probe', 'junction'), 'junction'); }
  catch (error) {
    if (['EPERM', 'EACCES', 'ENOSYS'].includes(error.code)) { t.skip('junction を作成できない環境'); return; }
    throw error;
  }
  const client = new DiversionClient({ rootGuard: async () => true, executable: process.execPath, spawnProcess: fakeCli('D\tprobe/junction/missing.txt\n', 'text', []) });
  const list = await client.listFiles(dir);
  assert.equal(list.entries[0].fileKind, 'unknown');
  assert.deepEqual(await client.diffFile(dir, list.snapshot, list.entries[0].id), { kind: 'failure', reason: 'unsupported-path' });
}));

test('メタデータが時間内に応答しない場合、残りを unknown とし取得を続けない', async () => fixture(async dir => {
  const names = 'A\tprobe/日本語 sample.txt\nA\tprobe/sample.bin\n';
  let inspected = 0;
  const client = new DiversionClient({ rootGuard: async () => true, executable: process.execPath, spawnProcess: fakeCli(names, '', []), metadataTimeBudgetMs: 25,
    inspectPath: () => { inspected++; return new Promise(() => {}); } });
  const result = await client.listFiles(dir);
  assert.equal(result.kind, 'unverified-list');
  assert.equal(result.metadataIncomplete, true);
  assert.deepEqual(result.entries.map(entry => entry.fileKind), ['unknown', 'unknown']);
  assert.equal(inspected, 1);
  assert.deepEqual(await client.diffFile(dir, result.snapshot, result.entries[0].id), { kind: 'failure', reason: 'unsupported-path' });
}));

test('消失や権限不足に相当する metadata エラーは unknown とし選択できない', async () => fixture(async dir => {
  const names = 'A\tprobe/日本語 sample.txt\n';
  const client = new DiversionClient({ rootGuard: async () => true, executable: process.execPath, spawnProcess: fakeCli(names, '', []),
    inspectPath: async () => { throw new Error('unavailable'); } });
  const result = await client.listFiles(dir);
  assert.equal(result.kind, 'unverified-list');
  assert.equal(result.entries[0].fileKind, 'unknown');
  assert.deepEqual(await client.diffFile(dir, result.snapshot, result.entries[0].id), { kind: 'failure', reason: 'unsupported-path' });
}));

test('metadata 待機中に新規一覧要求または dispose があれば古い結果を返さない', async () => fixture(async dir => {
  for (const operation of ['list', 'dispose']) {
    let release;
    let started;
    const entered = new Promise(resolve => { started = resolve; });
    const client = new DiversionClient({ rootGuard: async () => true, executable: process.execPath, spawnProcess: fakeCli('A\tprobe/sample.bin\n', '', []),
      inspectPath: () => { started(); return new Promise(resolve => { release = resolve; }); } });
    const first = client.listFiles(dir);
    await entered;
    if (operation === 'list') assert.deepEqual(await client.listFiles(dir), { kind: 'failure', reason: 'busy' });
    else assert.equal(await client.dispose(), true);
    release('file');
    assert.deepEqual(await first, { kind: 'failure', reason: operation === 'list' ? 'stale-selection' : 'disposed' });
  }
}));

test('新しい一覧・別作業領域・途中で変化した一覧は旧選択を無効にする', async () => fixture(async dir => {
  let names = 'A\tprobe/日本語 sample.txt\n';
  const calls = [];
  const spawnProcess = (file, args, options) => fakeCli(names, 'text', calls)(file, args, options);
  const client = new DiversionClient({ rootGuard: async () => true, executable: process.execPath, spawnProcess });
  const first = await client.listFiles(dir);
  const second = await client.listFiles(dir);
  assert.deepEqual(await client.diffFile(dir, first.snapshot, first.entries[0].id), { kind: 'failure', reason: 'stale-selection' });
  assert.deepEqual(await client.diffFile(path.dirname(dir), second.snapshot, second.entries[0].id), { kind: 'failure', reason: 'stale-selection' });
  names = 'A\tprobe/sample.bin\n';
  assert.deepEqual(await client.diffFile(dir, second.snapshot, second.entries[0].id), { kind: 'failure', reason: 'stale-selection' });
}));
