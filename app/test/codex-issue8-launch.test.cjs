const { test } = require('node:test');
const assert = require('node:assert/strict');
const { buildIssue8CodexLaunch } = require('../../scripts/codex-issue8-launch.cjs');

test('#8 の対話と事前確認は同じ1ファイル権限と分離環境を使う', () => {
  const launch = buildIssue8CodexLaunch('C:\\Windows');
  const target = 'D:/Fixtures/OrcaverDiversion/app/test-results/dv-clean-20000101-000001/__codex_issue6_baseline_20000101_000002/before.txt';
  assert.equal(launch.workspace, 'D:\\Fixtures\\OrcaverDiversion\\app\\test-results\\dv-clean-20000101-000001');
  assert.equal(launch.target.replaceAll('\\', '/'), target);
  assert.match(launch.executable, /\\0\.172\.0-x86_64-pc-windows-msvc\\bin\\codex\.exe$/u);
  assert.equal(launch.permissionProfile, 'orcaver-issue8-file');
  const overrides = [
    '-c', `projects={${JSON.stringify(launch.workspace)}={trust_level="untrusted"}}`,
    '-c', 'windows.sandbox="mxc"',
    '-c', 'default_permissions="orcaver-issue8-file"',
    '-c', 'permissions.orcaver-issue8-file.extends=":read-only"',
    '-c', `permissions.orcaver-issue8-file.filesystem={"${target}"="write"}`,
    '-c', 'permissions.orcaver-issue8-file.network.enabled=false',
    '-c', 'approval_policy="never"',
    '-c', 'cli_auth_credentials_store="file"',
    '-c', 'features.daemon_auto_start=false',
    '-c', 'features.hooks=false',
    '-c', 'features.plugins=false',
    '-c', 'features.apps=false',
    '-c', 'web_search="disabled"',
    '-c', 'notify=[]',
    '-c', 'analytics.enabled=false',
  ];
  assert.deepEqual(launch.args, ['--no-daemon', ...overrides]);
  assert.deepEqual(launch.preflightArgs, [...overrides, 'app-server', '--listen', 'stdio://']);
  const profile = 'C:\\Users\\TestUser\\AppData\\Local\\OrcaverDiversion-Acceptance-00000000000000000000000000000001';
  assert.deepEqual(launch.env, {
    SystemRoot: 'C:\\Windows', WINDIR: 'C:\\Windows', SystemDrive: 'C:',
    COMSPEC: 'C:\\Windows\\System32\\cmd.exe', PATHEXT: '.COM;.EXE;.BAT;.CMD',
    PATH: 'C:\\Users\\TestUser\\.codex\\packages\\standalone\\releases\\0.172.0-x86_64-pc-windows-msvc\\bin;C:\\Windows\\System32',
    USERPROFILE: `${profile}\\home`, APPDATA: `${profile}\\roaming`, LOCALAPPDATA: `${profile}\\local`,
    TEMP: `${profile}\\temp`, TMP: `${profile}\\temp`, CODEX_HOME: `${profile}\\codex`,
  });
});

test('MXC の SystemDrive は Windows ディレクトリから導出し、曖昧なディレクトリを拒否する', () => {
  assert.equal(buildIssue8CodexLaunch('E:\\Windows').env.SystemDrive, 'E:');
  for (const invalid of [undefined, 'C:Windows', 'C:\\Windows;C:\\extra', 'C:\\parent\\..\\Windows', '\\\\host\\share']) {
    assert.throws(() => buildIssue8CodexLaunch(invalid), /Invalid Windows directory/u);
  }
});
