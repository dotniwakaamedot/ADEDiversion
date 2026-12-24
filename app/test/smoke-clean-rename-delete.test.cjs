const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { verifyInputs } = require('./smoke-clean-rename-delete.cjs');

test('異なる既存 worktree 内の probe のみ受理し、ディレクトリ外を拒否する', async () => {
  const base = await fs.realpath(os.tmpdir());
  const root = await fs.mkdtemp(path.join(base, 'orcaver-rd-input-'));
  try {
    const clean = path.join(root, 'clean');
    const changed = path.join(root, 'changed');
    await fs.mkdir(path.join(clean, 'probe'), { recursive: true });
    await fs.mkdir(path.join(changed, 'probe'), { recursive: true });
    await fs.writeFile(path.join(changed, 'probe', 'after.txt'), 'fixture added line\n');
    const input = await verifyInputs(clean, changed, 'probe');
    assert.equal(input.probe, 'probe');
    assert.equal(input.marker, 'fixture added line');
    await assert.rejects(verifyInputs(clean, clean, 'probe'), /different/);
    await assert.rejects(verifyInputs(clean, changed, '../probe'), /Usage/);
    await assert.rejects(verifyInputs(clean, changed, path.join(root, 'probe')), /Usage/);
  } finally {
    if (path.dirname(root) !== base || !path.basename(root).startsWith('orcaver-rd-input-')) throw new Error('Unsafe test cleanup');
    await fs.rm(root, { recursive: true });
  }
});
