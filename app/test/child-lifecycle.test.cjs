const { test } = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const { EventEmitter } = require('node:events');
const { observeChild } = require('./child-lifecycle.cjs');

test('起動エラーを捕捉して終了待機を完了する', async () => {
  const child = spawn('orcaver-executable-that-does-not-exist');
  const lifecycle = observeChild(child);
  const result = await lifecycle.stop();
  assert.equal(result.error.code, 'ENOENT');
});

test('動作中の子プロセスを停止して終了を受け取る', async () => {
  const child = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)']);
  const lifecycle = observeChild(child);
  const result = await lifecycle.stop();
  assert.ok('code' in result);
});

test('終了イベントを受信できない場合は無期限に待たない', async () => {
  const child = new EventEmitter();
  child.kill = () => true;
  const lifecycle = observeChild(child);
  await assert.rejects(lifecycle.stop(20), /timed out/);
});
