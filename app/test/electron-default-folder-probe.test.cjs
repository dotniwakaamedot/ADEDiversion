const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { fixedOptions } = require('../../scripts/electron-default-folder-probe.cjs');
const { parseCase } = require('../../scripts/electron-job-run.cjs');
const parent = path.join('D:', 'Projects', 'fixture', 'test-results');
const profile = path.join(parent, 'electron-job-' + 'a'.repeat(32));
const info = { isSymbolicLink: () => false, isDirectory: () => true };
test('dialog options use only the fixed empty child of the runner profile', async () => {
  const calls = [];
  const io = { async lstat(p) { calls.push(p); return info; }, async readdir(p) { calls.push(p); return []; } };
  const result = await fixedOptions(profile, profile, parent, io);
  assert.equal(result.defaultPath, path.join(profile, 'default-folder-empty'));
  assert.deepEqual(result.properties, ['openDirectory']);
  assert.equal(calls.length, 3);
  assert.equal(parseCase(['--case=default-folder']), 'default-folder');
});
test('unexpected profile, symlink and nonempty directory fail closed', async () => {
  let calls = 0;
  const io = { async lstat() { calls++; return info; }, async readdir() { return []; } };
  await assert.rejects(fixedOptions(profile, profile + '-other', parent, io));
  assert.equal(calls, 0);
  await assert.rejects(fixedOptions(profile, profile, parent, { lstat: async () => ({ isSymbolicLink: () => true, isDirectory: () => true }), readdir: async () => [] }));
  await assert.rejects(fixedOptions(profile, profile, parent, { lstat: async () => info, readdir: async () => ['existing'] }));
});
test('a junction profile is rejected before the child is inspected', async () => {
  const calls = [];
  const io = {
    async lstat(p) { calls.push(p); return { isSymbolicLink: () => true, isDirectory: () => true }; },
    async readdir(p) { calls.push(p); return []; }
  };
  await assert.rejects(fixedOptions(profile, profile, parent, io));
  assert.deepEqual(calls, [profile]);
});
