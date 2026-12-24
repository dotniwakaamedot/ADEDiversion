const { test } = require('node:test');
const assert = require('node:assert/strict');
const { isConfirmedExit, isExplicitlyUnauthenticated, failureMessage, classifyTerminalSnapshot, installOutputProbe, isolatedConfig } = require('./smoke-codex.cjs');

test('PTY の実終了通知と確認ボタンの両方が揃う場合だけ成功と扱う', () => {
  assert.equal(isConfirmedExit({ status: '端末は終了しました（コード 0）。子プロセスの終了は未確認です。', ackEnabled: true }), true);
  for (const status of [
    '終了を要求しました。終了通知を待っています。',
    '端末の終了状態は未確認です。',
    '起動に失敗しました。端末の終了を確認しています。',
    '端末は終了しました（コード 1）。子プロセスの終了は未確認です。',
    '端末は終了しました（コード 不明）。子プロセスの終了は未確認です。',
    '端末は終了しました（コード 0）。'
  ]) assert.equal(isConfirmedExit({ status, ackEnabled: true }), false);
  assert.equal(isConfirmedExit({ status: '端末は終了しました（コード 0）。子プロセスの終了は未確認です。', ackEnabled: false }), false);
  assert.equal(isConfirmedExit(null), false);
});

test('主例外を後処理エラーで上書きしない', () => {
  assert.equal(failureMessage('login', new Error('primary'), new Error('cleanup')), 'login: primary; cleanup: cleanup');
  assert.equal(failureMessage('login', new Error('primary'), new Error('cleanup'), { matching: 2, unreadable: 1 }), 'login: primary; cleanup: cleanup; process ownership unconfirmed (profile matches: 2, inaccessible paths: 1)');
  assert.equal(failureMessage('login', new Error('primary'), null), 'login: primary');
  assert.equal(failureMessage('login', null, new Error('cleanup')), 'Cleanup inspection failed: cleanup');
  assert.equal(failureMessage('login', null, null), null);
});

test('隔離 Codex 設定はファイル型の認証ストアだけを指定する', () => {
  assert.equal(isolatedConfig, 'cli_auth_credentials_store = "file"\n');
});

test('ログイン状態の確認失敗を未認証と混同しない', () => {
  assert.equal(isExplicitlyUnauthenticated(1, '', 'Not logged in\n'), true);
  assert.equal(isExplicitlyUnauthenticated(1, '', 'Not logged in\r\n'), true);
  assert.equal(isExplicitlyUnauthenticated(1, 'extra', 'Not logged in\n'), false);
  assert.equal(isExplicitlyUnauthenticated(1, 'Not logged in\n', ''), false);
  assert.equal(isExplicitlyUnauthenticated(0, '', 'Not logged in\n'), false);
  assert.equal(isExplicitlyUnauthenticated(1, '', 'Error checking login status: unavailable\n'), false);
  assert.equal(isExplicitlyUnauthenticated(1, '', 'Not logged in\nError checking login status: unavailable\n'), false);
  assert.equal(isExplicitlyUnauthenticated(1, '', 'Logged in using API key\n'), false);
  assert.equal(isExplicitlyUnauthenticated(1, '', 'Not logged in\nUnexpected policy applied\n'), false);
  assert.equal(isExplicitlyUnauthenticated(1, '', ''), false);
});

test('診断は端末本文を含めず固定カテゴリだけを返す', () => {
  const secret = '非公開の内容';
  const result = classifyTerminalSnapshot({ status: 'Codex を実行中です。', screen: `Welcome, sign in. ${secret}`, rows: 5 });
  assert.deepEqual(result, { statusKind: 'running', characters: `Welcome, sign in. ${secret}`.length, rows: 5, login: true, trust: false, welcome: true, exitNotice: false });
  assert.equal(JSON.stringify(result).includes(secret), false);
});

test('対象 terminal の解析後 buffer だけを確認し本文を外部へ公開しない', () => {
  const callbacks = [], data = [];
  const selected = {}, unrelated = {};
  class FakeTerminal {
    constructor(element) { this.element = element; this.rows = 1; this.buffer = { active: { length: 1, viewportY: 0, getLine: () => ({ translateToString: () => 'private sign in' }) } }; }
    write(value, callback) { data.push(value); callbacks.push(callback); return 'original'; }
  }
  globalThis.Terminal = FakeTerminal;
  globalThis.document = { querySelector: () => ({ contains: element => element === selected }) };
  try {
    assert.equal(installOutputProbe(), true);
    const term = new FakeTerminal(selected), other = new FakeTerminal(unrelated);
    let called = false;
    other.write('sign in');
    assert.equal(term.write('unparsed', () => { called = true; }), 'original');
    assert.deepEqual(globalThis.__orcaverOutputProbe(), { writes: 1, callbacks: 0, loginRelated: false, probeFailed: false });
    callbacks[1]();
    assert.equal(called, true);
    assert.deepEqual(data, ['sign in', 'unparsed']);
    const stats = globalThis.__orcaverOutputProbe();
    assert.deepEqual(stats, { writes: 1, callbacks: 1, loginRelated: true, probeFailed: false });
    assert.equal(JSON.stringify(stats).includes('private'), false);
  } finally { delete globalThis.__orcaverOutputProbe; delete globalThis.Terminal; delete globalThis.document; }
});
