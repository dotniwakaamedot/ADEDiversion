'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { createOwnedCdp, attachOwnedPage } = require('./owned-cdp-pipe.cjs');

function childWithLabel(label) {
  const program = `const fs=require('node:fs'); let b=''; const r=fs.createReadStream(null,{fd:3}); r.on('data',x=>{b+=x;let i;while((i=b.indexOf('\\0'))>=0){let m=JSON.parse(b.slice(0,i));b=b.slice(i+1);if(m.method==='hang')continue; let a=JSON.stringify({id:m.id,sessionId:m.method==='wrong-session'?'wrong':m.sessionId,result:{label:${JSON.stringify(label)}}})+'\\0';fs.writeSync(4,a)}});`;
  return spawn(process.execPath, ['-e', program], { windowsHide: true, stdio: ['ignore', 'ignore', 'ignore', 'pipe', 'pipe'] });
}
async function stop(child) {
  if (child.exitCode !== null || child.signalCode !== null) return;
  const done = new Promise(resolve => { child.once('close', resolve); child.once('error', resolve); });
  child.kill();
  let timer;
  try { await Promise.race([done, new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('Fixture exit unconfirmed')), 2000); })]); }
  finally { clearTimeout(timer); }
}
test('responses remain bound to each owned child, even with identical request IDs', async () => {
  const a = childWithLabel('A'), b = childWithLabel('B');
  const ca = createOwnedCdp(a), cb = createOwnedCdp(b);
  try {
    const [ra, rb] = await Promise.all([ca.send('test', {}, 'session-A'), cb.send('test', {}, 'session-B')]);
    assert.equal(ra.label, 'A'); assert.equal(rb.label, 'B');
  } finally { ca.close(); cb.close(); await Promise.all([stop(a), stop(b)]); }
});
test('timeout closes the channel and rejects future requests', async () => {
  const a = childWithLabel('A'), c = createOwnedCdp(a, { timeoutMs: 200 });
  try {
    await assert.rejects(c.send('hang'), /timed out/);
    await assert.rejects(c.send('test'), /closed/);
  } finally { c.close(); await stop(a); }
});
test('rejects a child without its dedicated pipes', () => {
  assert.throws(() => createOwnedCdp({ stdio: [] }), /unavailable/);
});
test('unexpected session identity closes the channel', async () => {
  const a = childWithLabel('A'), c = createOwnedCdp(a);
  try {
    await assert.rejects(c.send('wrong-session', {}, 'expected'), /closed/);
    await assert.rejects(c.send('test'), /closed/);
  } finally { c.close(); await stop(a); }
});
test('attach requires exactly one expected page from the owned transport', async () => {
  const url = 'file:///test/index.html';
  const make = targetInfos => ({ send: async (method, params) => method === 'Target.getTargets'
    ? { targetInfos } : { sessionId: params.targetId === 'one' ? 'owned-session' : '' } });
  const target = { type: 'page', url, targetId: 'one' };
  assert.deepEqual(await attachOwnedPage(make([target]), url), { targetId: 'one', sessionId: 'owned-session' });
  await assert.rejects(attachOwnedPage(make([]), url), /uniquely/);
  await assert.rejects(attachOwnedPage(make([target, { ...target, targetId: 'two' }]), url), /uniquely/);
});
test('closing immediately after a failed spawn still consumes its asynchronous error', async () => {
  const missing = path.join(process.cwd(), `missing-cdp-fixture-${randomUUID()}.exe`);
  const child = spawn(missing, [], { windowsHide: true, stdio: ['ignore', 'ignore', 'ignore', 'pipe', 'pipe'] });
  const c = createOwnedCdp(child);
  c.close();
  assert.equal(child.listenerCount('error'), 1, 'transport must own the pending child error');
  let observed = false;
  child.on('error', () => { observed = true; });
  let timer;
  try {
    await Promise.race([
      new Promise(resolve => child.once('close', resolve)),
      new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('Failed spawn close unconfirmed')), 2000); })
    ]);
  } finally { clearTimeout(timer); }
  assert.equal(observed, true);
});
