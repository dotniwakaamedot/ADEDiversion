const { test } = require('node:test');
const assert = require('node:assert/strict');
const { assessDialog } = require('../../scripts/native-dialog-guard.cjs');
const root = { hwnd: '0x10', pid: 100, startedAt: 't1', inJob: true };
const dialog = { hwnd: '0x20', pid: 100, startedAt: 't1', inJob: true, kind: 'folder-picker', ownerChain: [root] };
const expected = { root };
const good = () => ({ root, dialogs: [{ ...dialog, ownerChain: [{ ...root }] }] });
test('owned single dialog yields candidate only and performs no UI input', () => {
  assert.deepEqual(assessDialog(good(), expected), {status: 'candidate-only'});
});
test('missing, duplicate, non-picker or unrelated windows are refused', () => {
  for (const dialogs of [[], [dialog, dialog], [{...dialog, kind:'other'}], [{...dialog, ownerChain:[]}], [{...dialog, inJob:false}]])
    assert.deepEqual(assessDialog({root, dialogs}, expected), {status:'rejected'});
});
test('wrong PID, PID reuse, wrong job, and owner cycles are refused', () => {
  for (const snapshot of [
    {...good(), root:{...root,pid:101}},
    {...good(), root:{...root,startedAt:'new'}},
    {...good(), root:{...root,inJob:false}},
    {root,dialogs:[{...dialog,ownerChain:[{...root,pid:101}]}]},
    {root,dialogs:[{...dialog,ownerChain:[{...root,inJob:false}]}]},
    {root,dialogs:[{...dialog,ownerChain:[{...root,hwnd:dialog.hwnd},root]}]}
  ]) assert.deepEqual(assessDialog(snapshot, expected), {status:'rejected'});
});
test('intermediate owner must be within job and must reach exact owner', () => {
  const mid = {hwnd:'0x30',pid:102,startedAt:'t2',inJob:true};
  assert.equal(assessDialog({root,dialogs:[{...dialog,ownerChain:[mid,root]}]},expected).status,'candidate-only');
  assert.equal(assessDialog({root,dialogs:[{...dialog,ownerChain:[{...mid,inJob:false},root]}]},expected).status,'rejected');
});
