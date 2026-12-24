const { test } = require('node:test');
const assert = require('node:assert/strict');
const { evaluate, inspectPage } = require('./smoke.cjs');
test('CDP connection deadline closes a socket that never opens', async () => {
  let socket;
  class NeverOpen { constructor() { socket = this; } close() { this.closed = true; } }
  await assert.rejects(evaluate('ws://isolated', '1', { WebSocketClass: NeverOpen, timeoutMs: 20 }), /timed out/);
  assert.equal(socket.closed, true);
});
test('CDP evaluation deadline closes a socket that never replies', async () => {
  let socket;
  class NoReply { constructor() { socket = this; queueMicrotask(() => this.onopen()); } send() {} close() { this.closed = true; } }
  await assert.rejects(evaluate('ws://isolated', '1', { WebSocketClass: NoReply, timeoutMs: 20 }), /timed out/);
  assert.equal(socket.closed, true);
});
test('CDP success returns the requested response', async () => {
  class Respond { constructor() { queueMicrotask(() => this.onopen()); } send() { queueMicrotask(() => this.onmessage({data: JSON.stringify({id: 1, result: {result: {value: 42}}})})); } close() {} }
  assert.equal(await evaluate('ws://isolated', '1', { WebSocketClass: Respond, timeoutMs: 100 }), 42);
});
test('page discovery refuses to connect without process-bound transport', async () => {
  let contacted = false;
  const fetchPage = async () => { contacted = true; throw new Error('unexpected request'); };
  await assert.rejects(inspectPage(1, {diagnostics: ''}, {outcome: null}, fetchPage, 20), /ownership is unverified/);
  assert.equal(contacted, false);
});
test('port allocation refuses before opening any network listener', async () => {
  const net = require('node:net');
  const original = net.createServer;
  let opened = false;
  net.createServer = () => { opened = true; throw new Error('unexpected listener'); };
  try {
    await assert.rejects(require('./smoke.cjs').getPort(), /ownership is unverified/);
    assert.equal(opened, false);
  } finally { net.createServer = original; }
});
