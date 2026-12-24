'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const vm = require('node:vm');
const path = require('node:path');
const { parseCase, isSafeDiagnostic } = require('./electron-job-run.cjs');

test('only the fixed workspace cases can be selected', () => {
  assert.equal(parseCase([]), 'invalid');
  assert.equal(parseCase(['--case=valid']), 'valid');
  assert.equal(parseCase(['--case=invalid']), 'invalid');
  assert.equal(parseCase(['--case=diversion']), 'diversion');
  assert.throws(() => parseCase(['--case=valid', 'anything']));
  assert.throws(() => parseCase(['--case=other']));
  assert.equal(isSafeDiagnostic('Workspace case:valid:matched'), true);
  assert.equal(isSafeDiagnostic('Workspace case:diversion:matched'), true);
  assert.equal(isSafeDiagnostic('Workspace case:other:matched'), false);
});

test('workspace expressions verify the selected path, status and enabled state', { skip: process.platform !== 'win32' }, () => {
  const result = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command',
    "Invoke-Expression (Get-Content -Raw -LiteralPath 'scripts/electron-workspace-fixture.ps1')"],
  { cwd: path.resolve(__dirname, '..'), windowsHide: true, encoding: 'utf8', timeout: 10000 });
  assert.equal(result.status, 0, 'fixture compile failed');
  const expressions = JSON.parse(result.stdout);
  const invalid = { '#selected': { textContent: 'C:\\fixture\\missing-workspace' }, '#select': { disabled: false },
    '#status': { textContent: 'フォルダーが存在しないか、アクセスできません。', dataset: { kind: 'error' } }, '#terminal-start': { disabled: true } };
  const valid = { '#selected': { textContent: 'C:\\fixture\\workspace-present' }, '#select': { disabled: false },
    '#status': { textContent: 'フォルダーを選択しました。', dataset: { kind: 'success' } }, '#terminal-start': { disabled: false } };
  const evaluate = (expr, elements) => vm.runInNewContext(expr, { document: { readyState: 'complete', querySelector: key => elements[key] } });
  assert.equal(evaluate(expressions.invalid, invalid), true);
  assert.equal(evaluate(expressions.valid, valid), true);
  assert.equal(evaluate(expressions.invalid, valid), false);
  assert.equal(evaluate(expressions.valid, invalid), false);
  assert.equal(evaluate(expressions.valid, { ...valid, '#selected': { textContent: 'C:\\elsewhere' } }), false);
  assert.equal(evaluate(expressions.valid, { ...valid, '#select': { disabled: true } }), false);
  assert.equal(evaluate(expressions.valid, { ...valid, '#terminal-start': { disabled: true } }), false);
  const prefix = '__codex_issue6_baseline_20000101_000002/';
  const view = { '#dv-status': { textContent: '1 unresolved merge(s)' },
    '#dv-changes': { textContent: `R\t${prefix}before.txt -> ${prefix}after.txt\nD\t${prefix}delete.txt` },
    '#dv-diff': { textContent: `rename from ${prefix}before.txt\nrename to ${prefix}after.txt` },
    '#read-status': { textContent: '取得しました' }, '#file-list-status': { textContent: '取得しました' }, '#refresh': { disabled: false },
    '#file-diff': { textContent: `rename from ${prefix}before.txt\nrename to ${prefix}after.txt` }, '#file-diff-status': { textContent: 'CLI' } };
  let items = [{ textContent: `R ${prefix}before.txt → ${prefix}after.txt`, disabled: false }, { textContent: `D ${prefix}delete.txt （削除パス）`, disabled: true }];
  const document = { querySelector: key => view[key], querySelectorAll: () => items };
  assert.equal(vm.runInNewContext(expressions.diversionList, { document }), true);
  assert.equal(vm.runInNewContext(expressions.diversionFile, { document }), true);
  view['#read-status'].textContent = 'CLI は変更なしと報告';
  assert.equal(vm.runInNewContext(expressions.diversionList, { document }), false);
  view['#read-status'].textContent = '取得しました';
  items = [{ textContent: `R ${prefix}before.txt → ${prefix}after.txt`, disabled: false }, { textContent: `D ${prefix}delete.txt （削除パス）`, disabled: false }];
  assert.equal(vm.runInNewContext(expressions.diversionList, { document }), false);
});
