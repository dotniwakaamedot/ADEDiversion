const { test } = require('node:test');
const assert = require('node:assert/strict');
const { SelectionGate } = require('../dist/selection-gate.js');

test('選択中の重複要求を抑制し、終了・失敗後は次の要求を許可する', async () => {
  const gate = new SelectionGate();
  let finish;
  const first = gate.run(() => new Promise(resolve => { finish = resolve; }));
  let called = false;
  assert.equal(await gate.run(async () => { called = true; }), null);
  assert.equal(called, false);
  finish('done');
  assert.equal(await first, 'done');
  await assert.rejects(gate.run(async () => { throw new Error('failure'); }));
  assert.equal(await gate.run(async () => 'next'), 'next');
});
