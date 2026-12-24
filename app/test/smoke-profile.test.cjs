const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { createProfile, removeProfile } = require('./smoke-profile.cjs');

test('所有した profile のみ削除し、隣のデータは保持する', async () => {
  const temp = await fs.realpath(os.tmpdir());
  const root = await fs.mkdtemp(path.join(temp, 'orcaver-profile-test-'));
  try {
    const owned = await createProfile(root);
    const sibling = path.join(owned.base, 'preserved');
    await fs.mkdir(sibling);
    await fs.writeFile(path.join(sibling, 'data'), 'keep');
    await removeProfile(owned);
    assert.equal(await fs.readFile(path.join(sibling, 'data'), 'utf8'), 'keep');
    await assert.rejects(fs.stat(owned.profile), { code: 'ENOENT' });
    await assert.rejects(removeProfile({ base: owned.base, profile: sibling }), /Unsafe/);
  } finally {
    if (path.dirname(root) !== temp || !path.basename(root).startsWith('orcaver-profile-test-')) throw new Error('Unsafe test cleanup');
    await fs.rm(root, { recursive: true });
  }
});
