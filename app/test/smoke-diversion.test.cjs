const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { validateInputs } = require('./smoke-diversion.cjs');

test('指定済み repository と検証ファイルだけを読み取り、逸脱パスを拒否する', async () => {
  const temp = await fs.realpath(os.tmpdir());
  const root = await fs.mkdtemp(path.join(temp, 'orcaver-diversion-smoke-'));
  try {
    const probe = path.join(root, 'probe');
    await fs.mkdir(probe);
    await fs.writeFile(path.join(probe, '日本語 sample.txt'), 'fixture text\n');
    await fs.writeFile(path.join(probe, 'sample.bin'), Buffer.from([0, 255]));
    const result = await validateInputs(root, 'probe');
    assert.equal(result.probeRelative, 'probe');
    assert.equal(result.marker, 'fixture text');
    await assert.rejects(validateInputs(root, '../probe'), /Usage/);
    await assert.rejects(validateInputs(root, path.join(root, 'probe')), /Usage/);
    await assert.rejects(validateInputs(root, 'missing'), { code: 'ENOENT' });
    assert.equal(await fs.readFile(path.join(probe, '日本語 sample.txt'), 'utf8'), 'fixture text\n');
  } finally {
    if (path.dirname(root) !== temp || !path.basename(root).startsWith('orcaver-diversion-smoke-')) throw new Error('Unsafe test cleanup');
    await fs.rm(root, { recursive: true });
  }
});
