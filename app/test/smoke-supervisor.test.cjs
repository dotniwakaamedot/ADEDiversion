const { test } = require('node:test');
const assert = require('node:assert/strict');
const { supervise } = require('./smoke-supervisor.cjs');
function fixture() {
  const job = {}, calls = [];
  return { job, calls, adapter: {
    kind: 'verified-atomic-job', startAssigned() { calls.push('start'); return job; },
    async terminate(value) { assert.equal(value, job); calls.push('terminate'); },
    async waitEmpty(value) { assert.equal(value, job); calls.push('empty'); return true; }
  }};
}
test('missing atomic job adapter refuses to launch', async () => {
  let ran = false;
  assert.deepEqual(await supervise(null, () => { ran = true; }), {status: 'unavailable', preserveProfile: true});
  assert.equal(ran, false);
});
test('success confirms job empty after terminating only the owned job', async () => {
  const f = fixture();
  assert.deepEqual(await supervise(f.adapter, job => { assert.equal(job, f.job); }, {operationMs: 50, cleanupMs: 50}), {status: 'ok', preserveProfile: false});
  assert.deepEqual(f.calls, ['start', 'terminate', 'empty']);
});
test('operation timeout still terminates and confirms owned job', async () => {
  const f = fixture();
  assert.deepEqual(await supervise(f.adapter, () => new Promise(() => {}), {operationMs: 10, cleanupMs: 50}), {status: 'timeout', preserveProfile: true});
  assert.deepEqual(f.calls, ['start', 'terminate', 'empty']);
});
test('unconfirmed job exit preserves profile', async () => {
  const f = fixture(); f.adapter.waitEmpty = async () => false;
  assert.deepEqual(await supervise(f.adapter, () => {}, {operationMs: 50, cleanupMs: 50}), {status: 'termination-unconfirmed', operationStatus: 'ok', preserveProfile: true});
});
test('stuck termination is bounded and reported unconfirmed', async () => {
  const f = fixture(); f.adapter.terminate = () => new Promise(() => {});
  assert.deepEqual(await supervise(f.adapter, () => {}, {operationMs: 50, cleanupMs: 10}), {status: 'termination-unconfirmed', operationStatus: 'ok', preserveProfile: true});
});
test('failed or asynchronous start never invokes the run callback', async () => {
  for (const startAssigned of [() => { throw Error(); }, () => Promise.resolve({})]) {
    const f = fixture(); f.adapter.startAssigned = startAssigned; let ran = false;
    assert.deepEqual(await supervise(f.adapter, () => { ran = true; }), {status: 'launch-unconfirmed', preserveProfile: true});
    assert.equal(ran, false);
  }
});
test('operation timeout aborts cooperative work before terminating job', async () => {
  const f = fixture(); let observedSignal;
  f.adapter.terminate = async value => { assert.equal(value, f.job); assert.equal(observedSignal.aborted, true); };
  const result = await supervise(f.adapter, (_job, signal) => { observedSignal = signal; return new Promise(() => {}); }, {operationMs: 10, cleanupMs: 50});
  assert.equal(result.status, 'timeout');
});
test('rejected asynchronous launch is handled and remains unconfirmed', async () => {
  const f = fixture(); f.adapter.startAssigned = () => Promise.reject(new Error('launch failed'));
  let ran = false;
  assert.deepEqual(await supervise(f.adapter, () => { ran = true; }), {status: 'launch-unconfirmed', preserveProfile: true});
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(ran, false);
  assert.deepEqual(f.calls, []);
});
