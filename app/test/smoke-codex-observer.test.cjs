const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createObserver } = require('./smoke-codex-observer.cjs');

function fixture({ write = true, close = true } = {}) {
  const timers = [];
  const observer = createObserver({ schedule(fn) { const t = { fn, cancelled: false }; timers.push(t); return t; }, cancel(t) { t.cancelled = true; } });
  const session = { state: 'running', writes: [], closeCount: 0,
    write(data) { this.writes.push(data); return write; },
    close() { this.closeCount++; this.state = 'termination-requested'; return close; } };
  observer.attach(session);
  return { observer, session, timers, tick() { const t = timers.find(t => !t.cancelled); assert.ok(t); t.cancelled = true; t.fn(); } };
}

test('関連語の分割受信、入力受理、実終了を別々に確認し本文を返さない', async () => {
  const f = fixture();
  f.observer.data('private sign '); f.observer.data('in');
  assert.deepEqual(f.session.writes, ['\x03']);
  f.session.state = 'exited'; f.observer.exit({ exitCode: 0 });
  const r = await f.observer.done;
  assert.equal(r.reason, 'observed-related-output-and-exit');
  assert.equal(r.dataEvents, 2); assert.equal(r.characters, 15);
  assert.equal(r.writeAccepted, true); assert.equal(r.exitObserved, true);
  assert.equal(r.promptSemanticsConfirmed, false); assert.equal(JSON.stringify(r).includes('private'), false);
});

test('関連語を待つ期限と停止後に終了を待つ期限を分ける', async () => {
  const f = fixture(); f.observer.data('private output'); f.tick();
  assert.equal(f.session.closeCount, 1); f.tick();
  const r = await f.observer.done;
  assert.equal(r.reason, 'output-timeout-exit-unconfirmed');
  assert.equal(r.loginRelated, false); assert.equal(r.closeRequested, true);
  assert.equal(r.closeAccepted, true); assert.equal(r.exitObserved, false);
});

test('入力拒否時は成功とせず停止要求と終了通知を区別する', async () => {
  const f = fixture({ write: false }); f.observer.data('sign in');
  assert.equal(f.session.closeCount, 1); f.session.state = 'exited'; f.observer.exit({ exitCode: 0 });
  const r = await f.observer.done;
  assert.equal(r.reason, 'interrupt-rejected-exit-observed'); assert.equal(r.writeAccepted, false);
  assert.equal(r.exitObserved, true); assert.equal(r.closeAccepted, true);
});

test('入力受理後も終了しない場合の状態を報告する', async () => {
  const f = fixture({ close: false }); f.observer.data('log in'); f.tick(); f.tick();
  const r = await f.observer.done;
  assert.equal(r.reason, 'interrupt-timeout-exit-unconfirmed');
  assert.equal(r.writeAccepted, true); assert.equal(r.closeAccepted, false); assert.equal(r.exitObserved, false);
});

test('write 中の同期終了も入力受理と終了コードに基づき判定する', async () => {
  const f = fixture();
  f.session.write = () => { f.session.state = 'exited'; f.observer.exit({ exitCode: 0 }); return false; };
  f.observer.data('sign in');
  const r = await f.observer.done;
  assert.equal(r.reason, 'unexpected-exit'); assert.equal(r.writeAccepted, false);
});
