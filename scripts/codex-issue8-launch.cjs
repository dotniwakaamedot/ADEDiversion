'use strict';

const path = require('node:path').win32;

const workspace = 'D:\\Fixtures\\OrcaverDiversion\\app\\test-results\\dv-clean-20000101-000001';
const target = path.join(workspace, '__codex_issue6_baseline_20000101_000002', 'before.txt');
const profile = 'C:\\Users\\TestUser\\AppData\\Local\\OrcaverDiversion-Acceptance-00000000000000000000000000000001';
const executable = 'C:\\Users\\TestUser\\.codex\\packages\\standalone\\releases\\0.172.0-x86_64-pc-windows-msvc\\bin\\codex.exe';
const permissionProfile = 'orcaver-issue8-file';

// Private plan for the owned Issue #8 runner. The runner verifies path and image
// identity, effective settings and managed requirements before using the plan.
function buildIssue8CodexLaunch(windowsDirectory) {
  if (typeof windowsDirectory !== 'string' || !/^[a-z]:\\[^\\]/i.test(windowsDirectory) ||
      /[<>:"|?*;\x00-\x1f]/u.test(windowsDirectory.slice(2)) || path.normalize(windowsDirectory) !== windowsDirectory) {
    throw new Error('Invalid Windows directory');
  }
  const system32 = path.join(windowsDirectory, 'System32');
  const temp = path.join(profile, 'temp');
  const env = {
    SystemRoot: windowsDirectory,
    WINDIR: windowsDirectory,
    SystemDrive: path.parse(windowsDirectory).root.slice(0, -1),
    COMSPEC: path.join(system32, 'cmd.exe'),
    PATHEXT: '.COM;.EXE;.BAT;.CMD',
    PATH: `${path.dirname(executable)};${system32}`,
    USERPROFILE: path.join(profile, 'home'),
    APPDATA: path.join(profile, 'roaming'),
    LOCALAPPDATA: path.join(profile, 'local'),
    TEMP: temp,
    TMP: temp,
    CODEX_HOME: path.join(profile, 'codex'),
  };
  const overrides = [
    `projects={${JSON.stringify(workspace)}={trust_level="untrusted"}}`,
    'windows.sandbox="mxc"',
    `default_permissions="${permissionProfile}"`,
    `permissions.${permissionProfile}.extends=":read-only"`,
    `permissions.${permissionProfile}.filesystem={${JSON.stringify(target.replaceAll('\\', '/'))}="write"}`,
    `permissions.${permissionProfile}.network.enabled=false`,
    'approval_policy="never"',
    'cli_auth_credentials_store="file"',
    'features.daemon_auto_start=false',
    'features.hooks=false',
    'features.plugins=false',
    'features.apps=false',
    'web_search="disabled"',
    'notify=[]',
    'analytics.enabled=false',
  ].flatMap(value => ['-c', value]);

  return {
    executable, workspace, target, permissionProfile, env,
    args: ['--no-daemon', ...overrides],
    preflightArgs: [...overrides, 'app-server', '--listen', 'stdio://'],
  };
}

module.exports = { buildIssue8CodexLaunch };
