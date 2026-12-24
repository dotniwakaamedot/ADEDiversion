const { test } = require('node:test');
const assert = require('node:assert/strict');
const { classifyPath, observeKnownFolders } = require('../../scripts/electron-known-folder-probe.cjs');
const root = 'C:\\isolated\\profile';
const dir = { isDirectory: () => true };
test('inside and outside paths are distinguished without returning paths', async () => {
  const io = { stat: async () => dir };
  assert.equal(await classifyPath(root + '\\Downloads', root, io), 'inside-directory');
  assert.equal(await classifyPath('C:\\isolated\\profile-other\\secret', root, io), 'outside-directory');
  assert.equal(await classifyPath('C:relative', root, io), 'unknown-unknown');
});
test('missing, nondirectory and errors have fixed classifications', async () => {
  assert.equal(await classifyPath(root, root, { stat: async () => ({ isDirectory: () => false }) }), 'inside-nondirectory');
  assert.equal(await classifyPath(root, root, { stat: async () => { throw Object.assign(Error(), { code: 'ENOENT' }); } }), 'inside-missing');
  assert.equal(await classifyPath(root, root, { stat: async () => { throw Error('private path'); } }), 'inside-unknown');
});
test('known-folder results and thrown errors cannot reveal paths', async () => {
  const app = { getPath(name) { if (name === 'home') return root; throw Error('private path'); } };
  const result = await observeKnownFolders(app, root, { stat: async () => dir });
  assert.deepEqual(result, { home: 'inside-directory', downloads: 'unknown-unknown' });
  assert.doesNotMatch(JSON.stringify(result), /private|isolated|profile/i);
});
test('owned launcher accepts only fixed known-folder classifications', () => {
  const { filterDiagnostics, parseCase } = require('../../scripts/electron-job-run.cjs');
  const good = 'Known folders:home=inside-directory:downloads=outside-missing';
  assert.equal(parseCase(['--case=known-folder']), 'known-folder');
  assert.deepEqual(filterDiagnostics(`${good}\n${good} C:\\private\nKnown folders:home=secret:downloads=outside-missing`), [good]);
});
