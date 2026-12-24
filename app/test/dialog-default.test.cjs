const { test } = require('node:test');
const assert = require('node:assert/strict');
const { dialogDefaultPath } = require('../dist/dialog-default.js');
const path = require('node:path');
const fs = require('node:fs/promises');
const workspace = path.resolve('test-workspace');

test('valid current directory is used; invalid, changed, and rejected results are ignored', async () => {
  assert.equal(await dialogDefaultPath(null, () => { throw Error('must not validate'); }), undefined);
  assert.equal(await dialogDefaultPath(workspace, async value => ({ status:'valid', path:value })), workspace);
  assert.equal(await dialogDefaultPath(workspace, async () => ({ status:'valid', path:path.resolve('different') })), undefined);
  assert.equal(await dialogDefaultPath(workspace, async () => ({ status:'invalid' })), undefined);
  assert.equal(await dialogDefaultPath(workspace, async () => { throw Error('unavailable'); }), undefined);
});
test('timed out old validation cannot affect a newer selection', async () => {
  let finish;
  const old=dialogDefaultPath(workspace, () => new Promise(resolve => { finish=resolve; }), 10);
  assert.equal(await old, undefined);
  const next=path.resolve('next-workspace');
  assert.equal(await dialogDefaultPath(next,async value=>({ status:'valid', path:value })),next);
  finish({status:'valid',path:workspace});
  await new Promise(resolve => setImmediate(resolve));
});

test('dialog deadline prevents late stat from starting a directory open', async () => {
  const stat = fs.stat;
  const opendir = fs.opendir;
  let finishStat;
  let opened = false;
  fs.stat = () => new Promise(resolve => { finishStat = resolve; });
  fs.opendir = () => { opened = true; throw Error('unexpected open'); };
  try {
    assert.equal(await dialogDefaultPath(workspace, undefined, 20), undefined);
    assert.equal(typeof finishStat, 'function');
    finishStat({ isDirectory: () => true });
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(opened, false);
  } finally { fs.stat = stat; fs.opendir = opendir; }
});
