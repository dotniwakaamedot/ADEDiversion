const { test } = require('node:test');
const assert = require('node:assert/strict');
const { matchesOwnedProcess } = require('./owned-process-policy.cjs');
const profile = 'C:\\isolated\\smoke-123';
const expected = { pid: 123, startTime: '2026-11-20T00:00:00Z', executable: 'C:\\isolated\\smoke-123\\bin\\codex.exe' };
test('process identity requires PID, creation time and executable under the owned profile', () => {
  assert.equal(matchesOwnedProcess(expected, {...expected}, profile), true);
  for (const observed of [{...expected, pid: 124}, {...expected, startTime: 'later'}, {...expected, executable: 'C:\\Windows\\codex.exe'}, {...expected, startTime: ''}, null])
    assert.equal(matchesOwnedProcess(expected, observed, profile), false);
  assert.equal(matchesOwnedProcess({...expected, executable: 'C:\\isolated\\smoke-123-other\\codex.exe'}, {...expected, executable: 'C:\\isolated\\smoke-123-other\\codex.exe'}, profile), false);
  assert.equal(matchesOwnedProcess(expected, expected, 'relative'), false);
});
