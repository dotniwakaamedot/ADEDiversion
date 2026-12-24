const { test } = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const { PassThrough } = require('node:stream');
const processes = require('node:child_process');
const { Folder } = require('../dist/folder.js');

// The first directory emits a plausible match before failing. Only complete
// replies may be committed, even if the next process starts its numbering at 1.
for (const [fault, launches, visited, accepted] of [
  ['error', 1, 'abc', 'bc'],
  ['denied', 1, 'abc', 'bc'],
  ['disconnect', 2, 'abc', 'bc'],
  ['twice', 2, 'ab', ''],
  ['wrong-number', 1, 'a', ''],
  ['bad-row', 1, 'a', '']
]) test('search coverage after ' + fault, async t => {
  const requests = [];
  let starts = 0;
  t.mock.method(processes, 'spawn', () => {
    ++starts;
    const child = new EventEmitter();
    child.pid = 1;
    child.exitCode = child.signalCode = null;
    child.stdin = new PassThrough();
    child.stdout = new PassThrough();
    child.kill = () => {
      child.exitCode = 1;
      queueMicrotask(() => child.emit('close'));
    };
    child.stdin.on('end', () => child.emit('close'));
    child.stdin.on('data', data => {
      const [seq, encoded] = data.toString().split('\t');
      const dir = Buffer.from(encoded, 'base64').toString('utf16le');
      requests.push(dir);
      const send = body => child.stdout.write(seq + '\t' + body + '\r\n');
      const row = (kind, name) => send(kind + '\t1\t' + Buffer.from(name, 'utf16le').toString('base64'));
      if (!dir) for (const d of 'abc') row('d', d);
      row('f', 'match.txt');
      if (dir === 'a' || (fault === 'twice' && dir === 'b')) {
        if (fault === 'error' || fault === 'denied') return send(fault);
        if (fault === 'wrong-number') return child.stdout.write('999\tok\n');
        if (fault === 'bad-row') return send('f\t1\t???');
        return child.kill();
      }
      send('ok');
    });
    return child;
  });
  const view = new Folder({ path: 'C:\\fixture', identity: '1:1' });
  const result = await view.find('match');
  assert.deepEqual(requests, ['', ...visited]);
  assert.equal(starts, launches);
  assert.equal(result.partial, true);
  assert.match(result.notice, /未検索.*a/);
  if (fault === 'denied') assert.match(result.notice, /アクセス権限不足.*a/);
  if (!accepted) assert.match(result.notice, /打ち切り.*b、c/);
  assert.deepEqual(result.matches.map(m => m.relative),
    ['match.txt', ...[...accepted].map(dir => dir + '\\match.txt')]);
});
