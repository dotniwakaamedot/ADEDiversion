const { test } = require('node:test');
const assert = require('node:assert/strict');
const { findExpectedPage, waitForReady } = require('./smoke.cjs');

test('CDP の対象は正確なアプリ URL のページだけを選ぶ', () => {
  const pages = [
    { type: 'page', url: 'file:///unexpected.html', webSocketDebuggerUrl: 'wrong' },
    { type: 'service_worker', url: 'file:///app/index.html', webSocketDebuggerUrl: 'worker' },
    { type: 'page', url: 'file:///app/index.html', webSocketDebuggerUrl: 'correct' }
  ];
  assert.equal(findExpectedPage(pages, 'file:///app/index.html').webSocketDebuggerUrl, 'correct');
  assert.equal(findExpectedPage(pages, 'file:///missing.html'), undefined);
});

test('文書の要素未生成と初期化中を待ち、準備完了後の実状態を返す', async () => {
  const results = [null, { disabled: true }, { disabled: false, text: '完了', selected: 'path', node: 'undefined' }];
  let calls = 0;
  const state = await waitForReady('test', { outcome: null }, async (_url, expression) => {
    assert.match(expression, /readyState/);
    calls++;
    return results.shift();
  }, async () => {}, 4);
  assert.equal(calls, 3);
  assert.deepEqual(state, { disabled: false, text: '完了', selected: 'path', node: 'undefined' });
});

test('必要要素が現れない場合は成功せず期限切れになる', async () => {
  await assert.rejects(waitForReady('test', { outcome: null }, async () => null, async () => {}, 2), /did not become ready/);
});

test('実行エラーと早期終了は隠さず失敗する', async () => {
  await assert.rejects(waitForReady('test', { outcome: null }, async () => { throw new Error('evaluation failed'); }, async () => {}, 2), /evaluation failed/);
  await assert.rejects(waitForReady('test', { outcome: { code: 1 } }, async () => { throw new Error('must not call'); }, async () => {}, 2), /exited before/);
});
