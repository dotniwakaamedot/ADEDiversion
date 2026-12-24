const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { isolatedEnvironment, summarizeView } = require('./smoke-diversion-missing.cjs');

test('子プロセスだけの PATH を空ディレクトリに限定する', () => {
  const source = { Path: 'original', PATH: 'second', pAtH: 'third', ELECTRON_RUN_AS_NODE: '1', SYSTEMROOT: 'system' };
  const isolated = path.resolve('test-results', 'isolated-empty');
  const env = isolatedEnvironment(source, isolated);
  assert.deepEqual(Object.keys(env).filter(key => key.toLowerCase() === 'path'), ['PATH']);
  assert.equal(env.PATH, isolated);
  assert.equal(env.SYSTEMROOT, 'system');
  assert.equal(env.ELECTRON_RUN_AS_NODE, undefined);
  assert.equal(source.Path, 'original');
  assert.throws(() => isolatedEnvironment(source, 'relative'), /absolute/);
});

test('不在・未完了と誤った変更なし表示を別々に検出する', () => {
  const result = summarizeView('Diversion CLI を起動できません。インストールと PATH を確認してください。', '取得は完了していません。', '取得中です。');
  assert.deepEqual(result, { missingNotice: true, incomplete: true, cleanShown: false });
  assert.equal(summarizeView('', 'CLI は変更なしと報告しました。', '').cleanShown, true);
  assert.equal(summarizeView('', '', 'CLI は変更なしと報告しました。').cleanShown, true);
});
