const { test } = require('node:test');
const assert = require('node:assert/strict');
const { buildTestLaunch } = require('../../scripts/codex-auth-gui-test-plan.cjs');

test('認証済み GUI 試験の固定 argv は各 MCP を個別に無効化する', () => {
  const result = buildTestLaunch(['alpha', 'beta_2']);
  assert.deepEqual(result.args, [
    '--sandbox', 'read-only', '--ask-for-approval', 'on-request',
    '--disable', 'hooks', '--disable', 'plugins', '--disable', 'apps',
    '-c', 'notify=[]', '-c', 'mcp_servers.alpha.enabled=false',
    '-c', 'mcp_servers.beta_2.enabled=false'
  ]);
  assert.equal(result.prompt, 'ツールを使わずに、PROBE_REPLY_42 とだけ返答してください。');
});

test('設定項目の注入や重複を含むサーバー名は拒否する', () => {
  for (const value of [null, ['ok', 'ok'], ['a.b'], ['a\nb'], ['a"b'], [''], [42], Array(101).fill('a')]) {
    assert.throws(() => buildTestLaunch(value), /Invalid MCP names/);
  }
});
