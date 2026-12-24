'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { installDialogStub } = require('../../scripts/electron-dialog-proxy-helper.cjs');

test('dynamic import runs the isolated stub before the product entry', async () => {
  const Module = require('node:module');
  const { pathToFileURL } = require('node:url');
  const entry = path.resolve(__dirname, '../../scripts/electron-dialog-proxy-entry.cjs');
  const original = Module._load;
  const fakeElectron = {};
  const calls = [];
  Module._load = function (request, parent, isMain) {
    if (parent && parent.filename === entry) {
      if (request === 'electron') return fakeElectron;
      if (request === './electron-dialog-proxy-helper.cjs') return { installDialogStub(electron, base, env) {
        assert.equal(electron, fakeElectron);
        assert.equal(base, path.resolve(__dirname, '../test-results'));
        assert.equal(env, process.env);
        calls.push('stub');
      } };
      if (request === '../app/dist/main.js') { calls.push('product'); return {}; }
    }
    return original.apply(this, arguments);
  };
  try { await import(pathToFileURL(entry).href); }
  finally { Module._load = original; }
  assert.deepEqual(calls, ['stub', 'product']);
});
test('test-only dialog returns only the fixed isolated workspace once', async t => {
  const parent = fs.mkdtempSync(path.join(os.tmpdir(), 'dialog-proxy-fixture-'));
  t.after(() => fs.rmSync(parent, { recursive: true, force: true }));
  const profile = path.join(parent, 'electron-job-0123456789abcdef0123456789abcdef');
  const workspace = path.join(profile, 'workspace-present'); fs.mkdirSync(workspace, { recursive: true });
  const electron = { app: { getPath: () => profile }, dialog: {} };
  installDialogStub(electron, parent, { USERPROFILE: profile });
  await assert.rejects(electron.dialog.showOpenDialog({}, { properties: ['openFile'] }));
  assert.deepEqual(await electron.dialog.showOpenDialog({}, { properties: ['openDirectory'] }), { canceled: false, filePaths: [workspace] });
  await assert.rejects(electron.dialog.showOpenDialog({}, { properties: ['openDirectory'] }));
});
test('test-only dialog rejects unrelated profile', t => {
  const parent = fs.mkdtempSync(path.join(os.tmpdir(), 'dialog-proxy-fixture-'));
  t.after(() => fs.rmSync(parent, { recursive: true, force: true }));
  const profile = path.join(parent, 'unrelated'); fs.mkdirSync(profile);
  assert.throws(() => installDialogStub({ app: { getPath: () => profile }, dialog: {} }, parent, { USERPROFILE: profile }));
});
