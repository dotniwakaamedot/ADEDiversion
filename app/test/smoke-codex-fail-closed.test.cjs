const { test } = require('node:test');
const assert = require('node:assert/strict');
test('Codex GUI smoke refuses before any preflight child process or profile preparation', async () => {
  const childProcess = require('node:child_process');
  const fs = require('node:fs/promises');
  const originalSpawn = childProcess.spawn, originalExec = childProcess.execFile, originalAccess = fs.access;
  let children = 0, accesses = 0;
  childProcess.spawn = () => { children++; throw Error('unexpected spawn'); };
  childProcess.execFile = () => { children++; throw Error('unexpected exec'); };
  fs.access = async () => { accesses++; throw Error('unexpected filesystem access'); };
  try {
    const { main } = require('./smoke-codex.cjs');
    await assert.rejects(main(), /CDP endpoint ownership is unverified/);
    assert.equal(children, 0);
    assert.equal(accesses, 0);
  } finally {
    childProcess.spawn = originalSpawn; childProcess.execFile = originalExec; fs.access = originalAccess;
  }
});
