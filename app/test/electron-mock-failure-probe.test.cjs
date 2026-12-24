const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

test('mock failure probe recognizes the intended UI and rejects private stderr', () => {
  const source = fs.readFileSync(path.join(__dirname, '../../scripts/electron-job-smoke.ps1'), 'utf8');
  const line = source.split('\n').find(value => value.includes('MOCK_PRIVATE_DIAGNOSTIC_47'));
  const expression = JSON.parse(line.match(/string verify=("(?:\\.|[^"\\])*");/)[1]);
  const elements = {
    '#refresh': { disabled: false },
    '#dv-status': { textContent: '\u7d42\u4e86\u30b3\u30fc\u30c9 23 \u539f\u56e0\u306f\u7279\u5b9a\u3067\u304d\u307e\u305b\u3093' },
    '#read-status': { textContent: '\u5b8c\u4e86\u3057\u3066\u3044\u307e\u305b\u3093' },
    '#file-list-status': { textContent: '\u4e00\u89a7\u3092\u53d6\u5f97\u3067\u304d\u307e\u305b\u3093' },
    '#dv-changes': { textContent: '' }, '#dv-diff': { textContent: '' }
  };
  const document = { querySelector: id => elements[id], querySelectorAll: () => [], body: { textContent: '' } };
  assert.equal(vm.runInNewContext(expression, { document }), true);
  document.body.textContent = 'MOCK_PRIVATE_DIAGNOSTIC_47';
  assert.equal(vm.runInNewContext(expression, { document }), false);
  document.body.textContent = '';
  elements['#dv-status'].textContent = '??????????';
  assert.equal(vm.runInNewContext(expression, { document }), false);
});
