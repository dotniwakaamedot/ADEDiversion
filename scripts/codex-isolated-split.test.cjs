'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { parseCase, filterDiagnostics } = require('./electron-job-run.cjs');

test('split case is explicit and its fixed result is accepted without arbitrary output', () => {
  assert.equal(parseCase(['--case=codex-isolated-split']), 'codex-isolated-split');
  assert.throws(() => parseCase(['--case=codex-isolated-split', '--extra']));
  assert.deepEqual(filterDiagnostics('Workspace case:codex-isolated-split:matched\nsecret fixture\n'),
    ['Workspace case:codex-isolated-split:matched']);
});
