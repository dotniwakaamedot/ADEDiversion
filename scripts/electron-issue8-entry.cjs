'use strict';

const fs = require('node:fs');
const { isatty } = require('node:tty');
const path = require('node:path').win32;
const { buildIssue8CodexLaunch } = require('./codex-issue8-launch.cjs');

const testCase = 'codex-issue8-authenticated-manual';
const imageSha256 = '3F42B12274B353ECB3EC555E6C8D0A43F6C6CB29C3A546179BC12DEE4855DEB6';
const userHome = 'C:\\Users\\TestUser';
const nonce = process.env.ORCAVER_ISSUE8_LAUNCH_NONCE;
if (process.platform !== 'win32' || process.type !== 'browser' || process.env.ORCAVER_GUI_CASE !== testCase ||
    !/^[0-9a-f]{64}$/u.test(nonce ?? '') || isatty(0)) {
  throw new Error('Issue #8 requires the owned launch context');
}

const { app } = require('electron');
const userData = app.getPath('userData');
const plan = buildIssue8CodexLaunch(process.env.SystemRoot);
const diversionBin = path.join(userHome, '.diversion', 'bin');

function isExactPath(filename, isDirectory) {
  const info = fs.lstatSync(filename);
  return !info.isSymbolicLink() && (isDirectory ? info.isDirectory() : info.isFile() && info.nlink === 1) &&
    fs.realpathSync.native(filename) === filename;
}

if (path.dirname(userData) !== path.dirname(plan.env.CODEX_HOME) ||
    !/^electron-job-[0-9a-f]{32}$/u.test(path.basename(userData)) || !isExactPath(userData, true) ||
    fs.existsSync(path.join(userData, 'settings.json')) || process.env.USERPROFILE !== userHome ||
    process.env.PATH !== `${diversionBin};${plan.env.PATH}`) {
  throw new Error('Invalid Issue #8 Electron profile or environment');
}

// The supervisor creates a fresh userData, verifies the workspace and the exact
// plan (effective permissions, managed requirements and authentication), and
// checks the pinned executable's signature and SHA-256. It holds the profile
// exclusion and the read guards on the verified config/image for the Job's
// lifetime. It gives this owned Electron only the read end of an anonymous
// stdin pipe and writes the following UTF-8 receipt with LF delimiters, then
// closes the private writer. Write after the checks and after CreateProcess
// supplies the child PID; the owner bounds startup. The nonce is unique to this
// launch and is supplied in ORCAVER_ISSUE8_LAUNCH_NONCE. There is no env-only
// attestation. This trusts the owner of the private pipe, not an arbitrary
// caller with control over the supervisor or its process handles.
// The owner's CreatePipe and restricted handle inheritance establish the pipe.
// Electron and Node expose different JavaScript types for the inherited input.
const expected = Buffer.from([testCase, process.pid, nonce, userData, plan.workspace, plan.executable, imageSha256, ''].join('\n'));
const receipt = Buffer.alloc(expected.length + 1);
let received = 0;
try {
  while (received < receipt.length) {
    const bytes = fs.readSync(0, receipt, received, receipt.length - received, null);
    if (bytes === 0) break;
    received += bytes;
  }
} catch {
  throw new Error('Invalid Issue #8 launch receipt');
}
if (received !== expected.length || !receipt.subarray(0, received).equals(expected)) {
  throw new Error('Invalid Issue #8 launch receipt');
}
delete process.env.ORCAVER_ISSUE8_LAUNCH_NONCE;

// Leave the product resolver and Diversion client in place. Only the test
// entry replaces the CJS export before main imports the terminal service.
const service = require('../app/dist/terminal/terminal-service.js');
let used = false;
service.TerminalService = class extends service.TerminalService {
  async start(options, events) {
    if (used || options?.cwd !== plan.workspace || options.executable !== plan.executable ||
        !Array.isArray(options.args) || options.args.length !== 0 || options.env !== undefined) {
      return { ok: false, error: 'launch-failed' };
    }
    try {
      if (!isExactPath(plan.workspace, true) || !isExactPath(plan.target, false) || !isExactPath(plan.executable, false)) {
        return { ok: false, error: 'launch-failed' };
      }
    } catch {
      return { ok: false, error: 'launch-failed' };
    }
    used = true;
    return super.start({ ...options, args: plan.args, env: plan.env }, events);
  }
};

require('../app/dist/main.js');
