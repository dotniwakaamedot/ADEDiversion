'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
function setup() {
  const source = fs.readFileSync(path.join(__dirname, '../../scripts/electron-job-smoke.ps1'), 'utf8');
  const literals = [...source.matchAll(/string probe=("(?:\\.|[^"\\])*");/g)].map(m => JSON.parse(m[1]));
  const probe = literals.find(s => s.includes('MOCK_SIZE_READY_42:'));
  assert.ok(probe, 'actual resize probe must be present');
  class Terminal { write(_data, callback) { callback?.(); } }
  const screen = { contains: () => true };
  const context = vm.createContext({ Terminal, window: { innerWidth: 900 }, document: { querySelector: () => screen } });
  assert.equal(vm.runInContext(probe, context), true);
  let lines = [];
  const t = new Terminal(); t.element = {}; t.cols = 80; t.rows = 24;
  t.buffer = { active: { get length() { return lines.length; }, getLine(i) { return { translateToString: () => lines[i] }; } } };
  return { context, t, output(line) { lines.push(line); t.write('ignored'); } };
}
test('viewport change or stale child dimensions cannot prove PTY resize', () => {
  const h = setup(); h.output('MOCK_SIZE_READY_42:80x24');
  assert.equal(h.context.__captureBefore(), true);
  h.context.window.innerWidth = 620;
  h.output('MOCK_SIZE_CHANGED_42:90x24');
  assert.equal(h.context.__mockSizeProbe().changed, false);
  h.t.cols = 90;
  h.output('no new child result');
  assert.equal(h.context.__mockSizeProbe().changed, true);
});
test('layout change before viewport override rejects initial baseline', () => {
  const h = setup(); h.output('MOCK_SIZE_READY_42:80x24'); h.t.cols = 90;
  assert.equal(h.context.__captureBefore(), false);
  h.output('MOCK_SIZE_CHANGED_42:90x24');
  assert.equal(h.context.__mockSizeProbe().changed, false);
});
