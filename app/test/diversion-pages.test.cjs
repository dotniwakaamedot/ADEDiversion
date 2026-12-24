const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { DiversionClient } = require('../dist/diversion/client.js');

async function fixture(run) {
  const parent = await fs.realpath(os.tmpdir());
  const root = await fs.mkdtemp(path.join(parent, 'dv-pages-'));
  try { await fs.mkdir(path.join(root, 'probe')); await fs.writeFile(path.join(root, 'probe', 'file-1000.txt'), 'x'); await run(root); }
  finally { assert.equal(path.dirname(await fs.realpath(root)), parent); await fs.rm(root, { recursive: true }); }
}
function fake(names, options = {}) {
  let statusCount = 0;
  return (_exe, args, spawnOptions) => {
    let body;
    if (args[0] === 'status') { statusCount++; body = options.changeAt && statusCount >= options.changeAt ? 'changed' : 'stable'; }
    else if (args.includes('--name-status')) body = names;
    else body = 'diff --git a/probe/file-1000.txt b/probe/file-1000.txt\n';
    return spawn(process.execPath, ['-e', `process.stdout.write(${JSON.stringify(body)})`], spawnOptions);
  };
}
const names = Array.from({ length: 1001 }, (_, i) => `A\tprobe/file-${i}.txt\n`).join('') + 'unknown format\n';
test('1001件の最終ページを選択でき、旧ページの権限は失効する', async () => fixture(async root => {
  const client = new DiversionClient({ rootGuard: async () => true, executable: process.execPath, spawnProcess: fake(names), inspectPath: async () => 'file' });
  const first = await client.listFiles(root, 0);
  assert.equal(first.kind, 'unverified-list');
  assert.equal(first.entries.length, 500); assert.equal(first.totalEntries, 1001);
  assert.equal(first.pageCount, 3); assert.equal(first.omittedEntries, 501); assert.equal(first.unsupportedLines, 1);
  const last = await client.listFiles(root, 2);
  assert.equal(last.kind, 'unverified-list'); assert.equal(last.entries.length, 1);
  assert.equal(last.page, 2); assert.equal(last.entries[0].path, 'probe/file-1000.txt');
  assert.equal(last.omittedEntries, 1000); assert.equal(last.unsupportedLines, 1);
  assert.equal((await client.diffFile(root, first.snapshot, first.entries[0].id)).reason, 'stale-selection');
  assert.equal((await client.diffFile(root, last.snapshot, last.entries[0].id)).kind, 'unverified-file-diff');
  assert.equal((await client.listFiles(root, 3)).reason, 'stale-selection');
}));
test('ページ取得中に状態が変われば選択を発行しない', async () => fixture(async root => {
  const client = new DiversionClient({ rootGuard: async () => true, executable: process.execPath, spawnProcess: fake(names, { changeAt: 2 }), inspectPath: async () => 'file' });
  const page = await client.listFiles(root, 2);
  assert.equal(page.kind, 'unverified-list'); assert.equal(page.statusChanged, true);
  assert.equal((await client.diffFile(root, page.snapshot, page.entries[0].id)).reason, 'stale-selection');
}));
test('重なったページ要求は安全に拒否し、古い完了は再取得後の権限を壊さない', async () => fixture(async root => {
  let release, calls = 0;
  const client = new DiversionClient({ rootGuard: async () => true, executable: process.execPath, spawnProcess: fake(names), inspectPath: async () => {
    if (++calls === 1) return new Promise(resolve => { release = resolve; });
    return 'file';
  }});
  const old = client.listFiles(root, 0);
  while (!release) await new Promise(resolve => setTimeout(resolve, 1));
  const newer = client.listFiles(root, 2);
  const oldResult = await old;
  const newResult = await newer;
  assert.equal(oldResult.reason, 'stale-selection');
  assert.equal(newResult.reason, 'busy');
  const retried = await client.listFiles(root, 2);
  release('file');
  assert.equal(retried.kind, 'unverified-list');
  assert.equal((await client.diffFile(root, retried.snapshot, retried.entries[0].id)).kind, 'unverified-file-diff');
}));
