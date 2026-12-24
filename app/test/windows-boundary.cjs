// Isolated counterexample for path-based reads. Never run on a selected workspace.
const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const assert = require('node:assert/strict');

async function probe() {
  assert.equal(process.platform, 'win32');
  console.log(process.arch, os.release(), process.versions.node, process.versions.electron);
  const base = await fs.mkdtemp(path.join(os.tmpdir(), 'orcaver-boundary-'));
  const root = path.join(base, '日本語 空白');
  const child = path.join(root, '親');
  const external = path.join(base, '外');
  const filename = '本文.txt';
  const key = async handle => (await handle.stat({ bigint: true })).ino;
  try {
    for (const [dir, marker] of [[child, 'inside'], [path.join(external, '親'), 'outside']]) {
      await fs.mkdir(dir, { recursive: true });
      await fs.writeFile(path.join(dir, filename), marker);
      await fs.writeFile(path.join(dir, marker), '');
    }
    const file = path.join(child, filename);
    const original = await fs.stat(file, { bigint: true });
    assert.equal(await fs.readFile(file, 'utf8'), 'inside');
    assert.ok((await fs.readdir(child)).includes('inside'));
    for (const part of [root, child]) {
      const saved = part + '-saved';
      const target = part === root ? external : path.join(external, '親');
      const swap = async () => {
        await fs.rename(part, saved);
        await fs.symlink(target, part, 'junction');
        assert.ok((await fs.lstat(part)).isSymbolicLink());
      };
      const restore = async () => {
        await fs.unlink(part);
        await fs.rename(saved, part);
      };
      const before = await fs.realpath(file);
      await swap();
      const dir = await fs.opendir(child);
      const handle = await fs.open(file, 'r').catch(async error => { await dir.close(); throw error; });
      try {
        await restore();
        assert.equal(await fs.realpath(file), before);
        assert.notEqual(await key(handle), original.ino);
        assert.equal(await handle.readFile('utf8'), 'outside');
        let entry, found = false;
        while ((entry = await dir.read())) if (entry.name === 'outside') found = true;
        assert.ok(found);
      } finally {
        await Promise.all([dir.close(), handle.close()]);
      }
      await assert.rejects(dir.read(), { code: 'ERR_DIR_CLOSED' });
      await assert.rejects(handle.stat(), { code: 'EBADF' });
      console.log(part === root ? 'root' : 'parent', 'path checks missed both substitutions, handles closed');
    }
  } finally {
    await fs.rm(base, { recursive: true, force: true });
  }
}
probe().catch(error => { console.error(error); process.exitCode = 1; });
