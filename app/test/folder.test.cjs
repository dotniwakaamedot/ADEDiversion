const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { Folder } = require('../dist/folder.js');
const { Settings } = require('../dist/settings.js');
const { ReaderPool } = require('../dist/reader-pool.js');
const { EventEmitter } = require('node:events');
const { openSearch } = require('../dist/search-reader.js');
const processes = require('node:child_process');

test('a late search close blocks only the search slot across selections', async () => {
  let warnings = 0;
  const pool = new ReaderPool(() => ++warnings, 20);
  const old = new AbortController();
  const delayed = new EventEmitter();
  const a = await pool.start(true, old.signal, () => delayed);
  old.abort();
  const current = new AbortController();
  let starts = 0;
  const pending = pool.start(true, current.signal, () => { ++starts; return new EventEmitter(); });
  const manual = await pool.start(false, current.signal, () => new EventEmitter());
  manual.child.emit('close');
  assert.equal(await manual.closed, true);
  assert.equal(await a.closed, false);
  assert.equal(warnings, 1);
  assert.equal(starts, 0);
  delayed.emit('close');
  const b = await pending;
  assert.equal(starts, 1);
  const shutdown = pool.shutdown();
  await assert.rejects(pool.start(false, current.signal, () => new EventEmitter()));
  b.child.emit('close');
  assert.equal(await shutdown, true);
});

test('Windows tree, sibling refresh, search, handle checks and preview bounds', {
  skip: process.platform !== 'win32' || process.arch !== 'x64'
}, async t => {
  const base = await fs.mkdtemp(path.join(os.tmpdir(), 'orcaver-test-'));
  t.after(() => fs.rm(base, { recursive: true, force: true }));
  const root = path.join(base, '日本語 空白');
  const a = path.join(root, '0a'), b = path.join(root, 'b'), other = path.join(base, 'outside');
  for (const dir of [a,b,other]) await fs.mkdir(dir, { recursive: true });
  const name = '本文.txt';
  const html = '<script>alert(1)</script>日本語';
  await fs.writeFile(path.join(other, name), 'outside');
  await fs.writeFile(path.join(other, 'external'), '');
  await fs.writeFile(path.join(a, name), html);
  await fs.writeFile(path.join(b, name), '');
  await fs.writeFile(path.join(b, 'limit'), Buffer.alloc(1048576, 65));
  await fs.writeFile(path.join(b, 'large'), Buffer.alloc(1048577, 65));
  await fs.writeFile(path.join(b, 'invalid'), Buffer.from([255]));
  await fs.writeFile(path.join(b, 'binary'), Buffer.from([65, 0, 66]));
  for (let i = 0; i < 201; i++) await fs.writeFile(path.join(root, String(i)), '');
  const settings = new Settings(path.join(base, 'settings.json'));
  assert.equal((await settings.save(root)).status, 'valid');
  const pool = new ReaderPool();
  const project = (await settings.registry()).projects[0];
  const view = new Folder(project, pool);
  const first = await view.list('');
  const left = first.rows.find(r => r.relative === '0a').id;
  // Hold the previous selection's search slot until after manual expansion.
  const old = new AbortController();
  const previous = await pool.start(true, old.signal, () => new EventEmitter());
  old.abort();
  const stopped = view.find(name);
  const opened = await view.list(left);
  view.cancel();
  previous.child.emit('close');
  assert.equal((await stopped).matches.length, 0);
  assert.equal(await view.verify(opened.rows[0].id, true), html);
  // Pause a real search after its root reply. A manual expansion must still
  // complete, and a cancelled child must not be restarted on the next request.
  const spawn = processes.spawn;
  const paused = Promise.withResolvers();
  let starts = 0;
  const hook = t.mock.method(processes, 'spawn', (file, args, options) => {
    const child = spawn(file, args, options);
    if (args[0] === 'search' && ++starts === 1) {
      const write = child.stdin.write.bind(child.stdin);
      child.stdin.write = data => {
        if (!data.startsWith('2\t')) return write(data);
        paused.resolve();
        return true;
      };
    }
    return child;
  });
  const interrupted = view.find(name);
  await Promise.race([paused.promise, interrupted.then(() => assert.fail('not paused'))]);
  const page = await view.list(left);
  view.cancel();
  const superseded = view.find(name);
  view.cancel();
  const search = view.find(name);
  const second = await view.list('', first.next);
  assert.deepEqual((await interrupted).matches, []);
  assert.deepEqual((await superseded).matches, []);
  assert.equal((await search).matches.length, 2);
  assert.equal(starts, 2);
  hook.mock.restore();
  assert.equal(await view.verify(page.rows[0].id, true), html);
  const all = first.rows.concat(second.rows);
  assert.equal(new Set(all.map(r => r.relative)).size, 203);
  const right = all.find(r => r.relative === 'b').id;
  const [pageA, pageB] = await Promise.all([view.list(left), view.list(right)]);
  const read = n => view.verify(pageB.rows.find(r => r.relative === 'b\\' + n).id, true);
  const id = pageA.rows[0].id;
  assert.equal(await view.verify(id, true), html);
  await fs.link(path.join(other, name), path.join(a, 'hardlink'));
  const links = await view.list(left);
  const linked = links.rows.find(r => r.relative.endsWith('hardlink'));
  await assert.rejects(view.verify(linked.id, true));
  const originalId = links.rows.find(r => r.relative.endsWith(name)).id;
  assert.equal(await read(name), '');
  assert.equal((await read('limit')).length, 1048576);
  await assert.rejects(read('large'), /1 MiB/);
  await assert.rejects(read('invalid'), /UTF-8/);
  await assert.rejects(read('binary'), /NUL/);
  await fs.unlink(path.join(b, 'binary'));
  await assert.rejects(read('binary'), /消失/);
  assert.equal(await fs.readFile(path.join(a, name), 'utf8'), html);
  const channel = await openSearch(pool, project, new AbortController().signal);
  try {
    const rows = await channel.list({ relative: '', ids: [], type: 'd' });
    const parent = rows.find(item => item.relative === '0a');
    await fs.rename(a, a + '-original');
    await fs.symlink(other, a, 'junction');
    assert.equal(await channel.list(parent), 'skipped');
    assert.ok(Array.isArray(await channel.list(rows.find(item => item.relative === 'b'))));
  } finally { assert.equal(await channel.close(), true); }
  await assert.rejects(view.verify(originalId, true));
  await assert.rejects(view.list(left));
  await fs.unlink(a);
  await fs.rename(a + '-original', a);
  await assert.rejects(view.verify(originalId, true), /失効/);
  assert.equal(await read(name), '');
  await fs.rename(root, root + '-saved');
  await fs.mkdir(root);
  await assert.rejects(view.list(''));
  await fs.rmdir(root);
  await fs.symlink(other, root, 'junction');
  await assert.rejects(view.list(''));
  await fs.unlink(root);
  await fs.rename(root + '-saved', root);
  const pending = view.list('');
  view.dispose();
  await assert.rejects(pending);
  await fs.rename(root, root + '-released');
});
