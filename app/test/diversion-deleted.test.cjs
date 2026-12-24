const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const { spawn } = require('node:child_process');
const { DiversionClient } = require('../dist/diversion/client.js');

const rel = 'probe/deleted.txt';
const good = `diff --git a/${rel} b/${rel}\ndeleted file mode 100644\n--- a/${rel}\n+++ /dev/null\n@@ -1 +0,0 @@\n-old text\n`;
async function fixture(fn) {
  const parent = await fsp.realpath(os.tmpdir());
  const root = await fsp.mkdtemp(path.join(parent, 'dv-deleted-'));
  try { await fsp.mkdir(path.join(root, 'probe')); await fn(root); }
  finally { assert.equal(path.dirname(await fsp.realpath(root)), parent); await fsp.rm(root, { recursive: true }); }
}
function makeClient(root, output, opts = {}) {
  let statuses = 0;
  const calls = [];
  const spawnProcess = (_file, args, options) => {
    calls.push([...args]);
    let text;
    if (args[0] === 'status') { statuses++; text = statuses >= (opts.changeAt ?? Infinity) ? 'changed' : 'stable'; }
    else if (args[0] === '--version') text = opts.version ?? 'v1.6.1300\n';
    else if (args.includes('--name-status')) text = opts.names ?? `D\t${rel}\n`;
    else { if (opts.resurrectDuringDiff) fs.writeFileSync(path.join(root, ...rel.split('/')), 'restored'); text = output; }
    return spawn(process.execPath, ['-e', `process.stdout.write(${JSON.stringify(text)})`], options);
  };
  return { client: new DiversionClient({ rootGuard: async () => true, executable: process.execPath, spawnProcess }), calls };
}
test('実測形式の削除は旧型未確認の CLI 生差分として返す', async () => fixture(async root => {
  for (const version of ['v1.6.1300\n', 'v1.6.1469\n']) {
    const { client, calls } = makeClient(root, good, { version });
    const list = await client.listFiles(root);
    assert.equal(list.entries[0].fileKind, 'deleted');
    const result = await client.diffFile(root, list.snapshot, list.entries[0].id);
    assert.deepEqual(result, { kind: 'unverified-file-diff', output: good, format: 'deleted-text-unverified', statusChanged: false });
    assert.ok(calls.some(args => args[0] === '--version'));
    assert.ok(calls.some(args => args.join('|') === `diff|--color|never|--|${rel}`));
  }
}));
test('バイナリ・リンク・複数・曖昧・不正な hunk は返さない', async () => fixture(async root => {
  const outputs = [
    good.replace('100644', '120000'),
    `diff --git a/${rel} b/${rel}\ndeleted file mode 100644\nBinary files a/${rel} and /dev/null differ\n`,
    good + 'diff --git a/other b/other\n',
    good.replace(`--- a/${rel}`, '--- a/other'),
    good.replace('@@ -1 +0,0 @@', '@@ -1,2 +0,0 @@'),
    good.replace('-old text', '+unexpected addition'),
    good.replace('old text', 'old\u0000text'),
    good.slice(0, -1),
    good.replace('-old text\n', '-old text\n\n'),
    '',
  ];
  for (const output of outputs) {
    const { client } = makeClient(root, output); const list = await client.listFiles(root);
    assert.deepEqual(await client.diffFile(root, list.snapshot, list.entries[0].id), { kind: 'failure', reason: 'unsupported-path', snapshotInvalidated: true });
  }
}));
test('未対応削除差分は失効を通知し、他の項目の旧 ID も拒否する', async () => fixture(async root => {
  await fsp.writeFile(path.join(root, 'probe', 'changed.txt'), 'x');
  const names = `D\t${rel}\nM\tprobe/changed.txt\n`;
  const unsupported = `diff --git a/${rel} b/${rel}\ndeleted file mode 100644\nBinary files a/${rel} and /dev/null differ\n`;
  const { client, calls } = makeClient(root, unsupported, { names });
  const list = await client.listFiles(root);
  assert.deepEqual(list.entries.map(e => e.status), ['D', 'M']);
  assert.deepEqual(await client.diffFile(root, list.snapshot, list.entries[0].id), { kind: 'failure', reason: 'unsupported-path', snapshotInvalidated: true });
  const count = calls.length;
  assert.deepEqual(await client.diffFile(root, list.snapshot, list.entries[1].id), { kind: 'failure', reason: 'stale-selection' });
  assert.equal(calls.length, count);
}));
test('バージョン違い、一覧の変更、差分取得中の復活を拒否する', async () => fixture(async root => {
  for (const opts of [{ version: 'v1.7.0\n' }, { version: 'v1.6.1945\n' }, { version: 'v1.6.1977\n' }, { changeAt: 3 }, { changeAt: 4 }, { resurrectDuringDiff: true }]) {
    const { client } = makeClient(root, good, opts); const list = await client.listFiles(root);
    const result = await client.diffFile(root, list.snapshot, list.entries[0].id);
    assert.deepEqual(result, { kind: 'failure', reason: opts.version ? 'unsupported-path' : 'stale-selection' });
    if (opts.resurrectDuringDiff) await fsp.unlink(path.join(root, ...rel.split('/')));
  }
}));
