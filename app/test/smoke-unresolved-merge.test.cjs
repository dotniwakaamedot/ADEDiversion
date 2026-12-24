const { test } = require('node:test');
const assert = require('node:assert/strict');
const { summarizeView } = require('./smoke-unresolved-merge.cjs');

test('競合あり・空 diff と限定 clean 表示の有無を個別に判定する', () => {
  const raw = '1 unresolved merge(s). Run the CLI to inspect them.\nYour workspace has no changes.\n';
  const good = summarizeView(raw, '取得しました。', '認識した項目: 0 件。', 'No changes detected\n', true);
  assert.deepEqual(good, { unresolved: true, statusVisible: true, cleanShown: false, noChangesRaw: true, completed: true });
  assert.equal(summarizeView(raw, '一覧取得時、追跡対象について CLI は変更なしと報告しました。', '', 'No changes detected\n', true).cleanShown, true);
  assert.equal(summarizeView('0 unresolved merge(s)', '取得しました。', '', 'No changes detected\n', true).unresolved, false);
  assert.equal(summarizeView(raw, '取得しました。', '', '', false).statusVisible, false);
  assert.equal(summarizeView(raw, '取得は完了していません。', '', 'No changes detected\n', true).completed, false);
});
