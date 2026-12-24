'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const path = require('node:path');
function boundedExit(p) {
  return new Promise(resolve => {
    let settled = false;
    const finish = value => { if (settled) return; settled = true; clearTimeout(hard); resolve(value); };
    const hard = setTimeout(() => { p.stdout.destroy(); p.stderr.destroy(); p.unref(); finish('close-unconfirmed'); }, 17000);
    p.once('error', () => finish('error'));
    p.once('close', code => finish(code));
  });
}

test('owned suspended process and its child are contained and stopped', { skip: process.platform !== 'win32', timeout: 20000 }, async () => {
  const cwd = path.resolve(__dirname, '..');
  const p = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command',
    "Invoke-Expression (Get-Content -Raw -LiteralPath 'scripts/job-object-smoke.ps1')"],
  { cwd, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
  let out = '', expired = false;
  p.stdout.on('data', data => { out += data; });
  p.stderr.resume();
  const timer = setTimeout(() => { expired = true; p.kill(); }, 15000);
  const result = await boundedExit(p);
  clearTimeout(timer);
  assert.equal(expired, false, 'supervisor exceeded the external deadline');
  assert.equal(result, 0, 'supervisor failed');
  assert.match(out, /assigned-before-resume; stderr-drained; observed-two-members; job-active-zero/);
});

test('external deadline closes the job and its observed members exit', { skip: process.platform !== 'win32', timeout: 20000 }, async () => {
  const p = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command',
    "Invoke-Expression (Get-Content -Raw -LiteralPath 'scripts/job-object-smoke.ps1')"],
  { cwd: path.resolve(__dirname, '..'), windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'],
    env: { ...process.env, ORCAVER_JOB_SMOKE_HOLD: '1' } });
  let output = '', members = [], stopped = false;
  p.stderr.resume();
  p.stdout.on('data', data => {
    output += data;
    const match = /OWNED_JOB_MEMBERS:(\d+(?:,\d+)+)/.exec(output);
    if (match && !members.length) members = match[1].split(',').map(Number);
  });
  const timer = setTimeout(() => { stopped = true; p.kill(); }, 4000);
  const result = await boundedExit(p);
  clearTimeout(timer);
  assert.notEqual(result, 'error');
  assert.notEqual(result, 'close-unconfirmed');
  assert.equal(stopped, true, 'supervisor exited before external deadline');
  assert.ok(members.length >= 2, 'did not observe the owned job members before termination');
  const exists = id => { try { process.kill(id, 0); return true; } catch (error) { if (error.code === 'ESRCH') return false; throw error; } };
  const deadline = Date.now() + 5000;
  while (members.some(exists) && Date.now() < deadline) await new Promise(resolve => setTimeout(resolve, 50));
  assert.equal(members.some(exists), false, 'one or more observed job members remain or their PID was reused');
});
