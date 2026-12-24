const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

test('非標準 prefix 用の試験 wrapper は固定入力だけに応答する', async t => {
  const base = await fs.mkdtemp(path.join(os.tmpdir(), 'orcaver-prefix-fixture-'));
  t.after(() => fs.rm(base, { recursive: true, force: true }));
  const cwd = path.join(base, '日本語 作業領域');
  await fs.mkdir(cwd);
  const fixture = path.join(__dirname, 'mock-codex-prefix.cjs');
  const run = (dir, input, args = []) => spawnSync(process.execPath, [fixture, ...args], {
    cwd: dir, input, encoding: 'utf8', timeout: 5000, env: { SystemRoot: process.env.SystemRoot || '' }
  });
  const success = run(cwd, 'probe-42\n');
  assert.equal(success.status, 0);
  assert.match(success.stdout, /PREFIX_MOCK_READY_42/);
  assert.match(success.stdout, /PREFIX_MOCK_ACK_42/);
  const badInput = run(cwd, 'other\n');
  assert.equal(badInput.status, 3);
  assert.match(badInput.stdout, /PREFIX_MOCK_REJECT_42/);
  assert.equal(run(base, 'probe-42\n').status, 2);
  assert.equal(run(cwd, 'probe-42\n', ['unexpected']).status, 2);
});
