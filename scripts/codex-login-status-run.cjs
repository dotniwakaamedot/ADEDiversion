'use strict';
// Fixed, supervised login status observation. Never prints the CLI's output.
const { spawn } = require('node:child_process');
const path = require('node:path');
if (process.argv.length !== 2) { console.error('Unexpected arguments'); process.exitCode = 1; }
else {
  const child = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command',
    "Invoke-Expression (Get-Content -Raw -LiteralPath 'scripts/codex-login-status-owned.ps1')"],
  { cwd: path.resolve(__dirname, '..'), windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
  let output = '', finished = false, expired = false;
  child.stdout.on('data', data => { output = (output + data.toString()).slice(-4096); });
  child.stderr.resume();
  const deadline = setTimeout(() => { expired = true; child.kill(); }, 30000);
  const hard = setTimeout(() => {
    if (finished) return;
    finished = true; child.stdout.destroy(); child.stderr.destroy(); child.unref();
    console.error('Status supervisor exit unconfirmed; test workspace retained.'); process.exitCode = 1;
  }, 40000);
  const finish = code => {
    if (finished) return;
    finished = true; clearTimeout(deadline); clearTimeout(hard);
    const lines = output.split(/\r?\n/).filter(line => line === 'Isolated status workspace retained.' ||
      /^Owned status job: exit (?:confirmed|unconfirmed)$/.test(line) ||
      /^Status classification: (?:authenticated|unauthenticated|unknown|probe-failed|timeout-or-descendants-unconfirmed)$/.test(line));
    for (const line of lines) console.log(line);
    if (expired) console.error('Status supervisor deadline elapsed; exit unconfirmed.');
    if (expired || code !== 0 || !lines.includes('Owned status job: exit confirmed') ||
        !lines.some(line => line === 'Status classification: authenticated' || line === 'Status classification: unauthenticated')) process.exitCode = 1;
  };
  child.once('error', () => finish(null)); child.once('close', finish);
}
