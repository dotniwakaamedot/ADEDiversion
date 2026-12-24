// Run only on fixed NTFS, once per position in the old/new, new/old comparison.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { ChildProcess } = require('node:child_process');
const { Settings } = require('../dist/settings.js');
const { Folder } = require('../dist/folder.js');

async function measure(base, name, query, expected) {
  const root = path.join(base, name);
  const settings = new Settings(path.join(base, name + '.json'));
  assert.equal((await settings.save(root)).status, 'valid');
  const view = new Folder((await settings.registry()).projects[0]);
  const children = [];
  const spawn = ChildProcess.prototype.spawn;
  ChildProcess.prototype.spawn = function(options) {
    if (path.basename(options.file) === 'FolderReader.exe') children.push(this);
    return spawn.call(this, options);
  };
  try {
    const start = performance.now();
    const { matches, partial } = await view.find(query);
    const ms = performance.now() - start;
    const remaining = children.filter(c => c.exitCode === null && c.signalCode === null).length;
    console.log({ name, ms, starts: children.length, remaining, partial, count: matches.length });
    assert.ok(children.length > 0);
    assert.equal(remaining, 0);
    assert.equal(partial, false);
    assert.deepEqual(matches.map(m => m.relative), expected);
  } finally {
    ChildProcess.prototype.spawn = spawn;
    view.dispose();
  }
}

async function main() {
  const results = path.resolve('test-results');
  fs.mkdirSync(results, { recursive: true });
  const base = fs.mkdtempSync(path.join(results, 'search-'));
  try {
    for (let i = 1; i <= 99; ++i) fs.mkdirSync(path.join(base, 'empty', String(i)), { recursive: true });
    const expected = [];
    for (let i = 0; i < 8; ++i) {
      let dir = '日本語 ' + i;
      for (let depth = 1; depth <= 8; ++depth) {
        const full = path.join(base, 'tree', dir);
        fs.mkdirSync(full, { recursive: true });
        for (let j = 0; j < 10; ++j) fs.writeFileSync(path.join(full, j + '.txt'), '');
        if (depth === 1 || depth === 8) fs.writeFileSync(path.join(full, '対象.txt'), '');
        dir += '\\深';
      }
    }
    for (const depth of [1, 8]) for (let i = 0; i < 8; ++i) {
      expected.push('日本語 ' + i + '\\深'.repeat(depth - 1) + '\\対象.txt');
    }
    await measure(base, 'empty', 'missing', []);
    await measure(base, 'tree', '対象', expected);
  } finally { fs.rmSync(base, { recursive: true, force: true }); }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
