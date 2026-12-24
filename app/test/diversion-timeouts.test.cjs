const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const { EventEmitter } = require('node:events');
const { PassThrough } = require('node:stream');
const { DiversionClient } = require('../dist/diversion/client.js');
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));

test('stalled directory I/O times out and late completion never starts stat or CLI', async () => {
  const originalRealpath = fs.realpath, originalStat = fs.stat;
  let release, stats = 0, spawns = 0;
  fs.realpath = () => new Promise(resolve => { release = resolve; });
  fs.stat = async (...args) => { stats++; return originalStat(...args); };
  try {
    const client = new DiversionClient({ operationTimeoutMs: 30, executable: process.execPath, rootGuard: async () => true, spawnProcess: () => { spawns++; throw Error(); } });
    assert.deepEqual(await client.status(process.cwd()), { kind: 'failure', reason: 'timeout' });
    release(process.cwd());
    await delay(20);
    assert.equal(stats, 0);
    assert.equal(spawns, 0);
  } finally { fs.realpath = originalRealpath; fs.stat = originalStat; }
});

test('dispose interrupts stalled guard and its late completion cannot launch CLI', async () => {
  let release, cancelled, spawns = 0;
  const client = new DiversionClient({ executable: process.execPath, rootGuard: (_, check) => { cancelled = check; return new Promise(resolve => { release = resolve; }); }, spawnProcess: () => { spawns++; throw Error(); } });
  const result = client.status(process.cwd());
  while (!release) await delay(1);
  assert.equal(await client.dispose(), true);
  assert.deepEqual(await result, { kind: 'failure', reason: 'disposed' });
  assert.equal(cancelled(), true);
  release(true);
  await delay(20);
  assert.equal(spawns, 0);
});

test('root guard budget cancels its continuation', async () => {
  let release, cancelled;
  const client = new DiversionClient({ metadataTimeBudgetMs: 20, rootGuard: (_, check) => { cancelled = check; return new Promise(resolve => { release = resolve; }); } });
  assert.deepEqual(await client.status(process.cwd()), { kind: 'failure', reason: 'unconfirmed-workspace-root' });
  assert.equal(cancelled(), true);
  release(true);
});

test('operation deadline requires child close before allowing another CLI', async () => {
  let count = 0, child;
  const client = new DiversionClient({ operationTimeoutMs: 30, terminationGraceMs: 30, timeoutMs: 5000, executable: process.execPath, rootGuard: async () => true, spawnProcess: () => {
    count++; child = new EventEmitter(); child.stdin = new PassThrough(); child.stdout = new PassThrough(); child.stderr = new PassThrough(); child.pid = 1; child.kill = () => true; return child;
  } });
  assert.deepEqual(await client.status(process.cwd()), { kind: 'failure', reason: 'termination-unconfirmed' });
  assert.deepEqual(await client.status(process.cwd()), { kind: 'failure', reason: 'termination-unconfirmed' });
  assert.equal(count, 1);
  child.emit('close', null, 'SIGTERM');
});

test('new list cancels older pending list and cannot issue a stale snapshot', async () => {
  let release, started;
  const ready = new Promise(resolve => { started = resolve; });
  const client = new DiversionClient({ executable: process.execPath, rootGuard: () => { started(); return new Promise(resolve => { release = resolve; }); } });
  const first = client.listFiles(process.cwd());
  await ready;
  assert.deepEqual(await client.listFiles(process.cwd()), { kind: 'failure', reason: 'busy' });
  assert.deepEqual(await first, { kind: 'failure', reason: 'stale-selection' });
  release(true);
  await delay(20);
});

test('root marker traversal stops after a stalled lstat returns past its budget', async () => {
  const original = fs.lstat;
  let release, calls = 0;
  fs.lstat = () => { calls++; return new Promise(resolve => { release = resolve; }); };
  try {
    const client = new DiversionClient({ metadataTimeBudgetMs: 20 });
    assert.deepEqual(await client.status(process.cwd()), { kind: 'failure', reason: 'unconfirmed-workspace-root' });
    release({ isSymbolicLink: () => false, isDirectory: () => true });
    await delay(20);
    assert.equal(calls, 1);
  } finally { fs.lstat = original; }
});

test('stalled executable resolution never proceeds to stat or spawn after timeout', async () => {
  const originalRealpath = fs.realpath, originalStat = fs.stat;
  let release, executableStats = 0, spawns = 0;
  fs.realpath = p => p === process.execPath ? new Promise(resolve => { release = resolve; }) : originalRealpath(p);
  fs.stat = async p => { if (p === process.execPath) executableStats++; return originalStat(p); };
  try {
    const client = new DiversionClient({ operationTimeoutMs: 30, executable: process.execPath, rootGuard: async () => true, spawnProcess: () => { spawns++; throw Error(); } });
    assert.deepEqual(await client.status(process.cwd()), { kind: 'failure', reason: 'timeout' });
    release(process.execPath);
    await delay(20);
    assert.equal(executableStats, 0);
    assert.equal(spawns, 0);
  } finally { fs.realpath = originalRealpath; fs.stat = originalStat; }
});

test('operation deadline stops a real running child and observes its close', async () => {
  const { spawn } = require('node:child_process');
  let child;
  const client = new DiversionClient({ operationTimeoutMs: 100, terminationGraceMs: 1000, timeoutMs: 5000, executable: process.execPath, rootGuard: async () => true, spawnProcess: (file, args, options) => {
    child = spawn(file, ['-e', 'setTimeout(() => {}, 10000)'], options); return child;
  } });
  assert.deepEqual(await client.status(process.cwd()), { kind: 'failure', reason: 'timeout' });
  assert.ok(child);
  assert.notEqual(child.exitCode === null && child.signalCode === null, true);
});

test('dispose scheduled as executable lookup completes prevents spawn', async () => {
  const original = fs.stat;
  let client, spawns = 0;
  fs.stat = async p => {
    const info = await original(p);
    if (p === process.execPath) queueMicrotask(() => { void client.dispose(); });
    return info;
  };
  try {
    client = new DiversionClient({ executable: process.execPath, rootGuard: async () => true, spawnProcess: () => { spawns++; throw Error(); } });
    assert.deepEqual(await client.status(process.cwd()), { kind: 'failure', reason: 'disposed' });
    assert.equal(spawns, 0);
  } finally { fs.stat = original; }
});

test('reentrant dispose during spawn waits for child ownership and requests stop only once', async () => {
  let client, disposal, child, kills = 0;
  client = new DiversionClient({ executable: process.execPath, rootGuard: async () => true, terminationGraceMs: 50, spawnProcess: () => {
    disposal = client.dispose();
    child = new EventEmitter(); child.stdin = new PassThrough(); child.stdout = new PassThrough(); child.stderr = new PassThrough(); child.pid = 1;
    child.kill = () => { kills++; queueMicrotask(() => child.emit('close', null, 'SIGTERM')); return true; };
    return child;
  } });
  assert.deepEqual(await client.status(process.cwd()), { kind: 'failure', reason: 'disposed' });
  assert.equal(await disposal, true);
  assert.equal(kills, 1);
});
