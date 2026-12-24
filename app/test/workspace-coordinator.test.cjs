const { test } = require('node:test');
const assert = require('node:assert/strict');
const { WorkspaceCoordinator } = require('../dist/workspace-coordinator.js');

test('A→B→A で最初の読み取りは失効し、最後の登録解除で世代が進む', () => {
  const coordinator = new WorkspaceCoordinator();
  select(coordinator, 'A');
  const old = coordinator.beginRead('changes');
  select(coordinator, 'B');
  select(coordinator, 'A');
  assert.equal(coordinator.isCurrentRead(old), false);
  const generation = coordinator.current().generation;
  assert.ok(coordinator.clearSelection(coordinator.reserveSelection()));
  assert.equal(coordinator.current().generation, generation + 1);
  assert.equal(coordinator.reserveStart(), null);
});

function select(coordinator, path) {
  const reservation = coordinator.reserveSelection();
  assert.ok(reservation);
  assert.equal(coordinator.finishSelection(reservation, path), true);
}

test('選択予約が先なら起動を拒否し、完了かキャンセル後に起動できる', () => {
  const coordinator = new WorkspaceCoordinator();
  select(coordinator, 'C:\\旧');
  const selection = coordinator.reserveSelection();
  assert.equal(coordinator.reserveStart(), null);
  assert.equal(coordinator.beginRead('status'), null);
  assert.equal(coordinator.finishSelection(selection, null), true);
  assert.equal(coordinator.current().workspace, 'C:\\旧');
  const session = coordinator.reserveStart();
  assert.equal(session.workspace, 'C:\\旧');
  assert.equal(coordinator.startFailed(session), true);
  const next = coordinator.reserveSelection();
  assert.equal(coordinator.finishSelection(next, 'C:\\新'), true);
  assert.equal(coordinator.reserveStart().workspace, 'C:\\新');
});

test('起動予約中だけ選択を待ち、A の終了通知と確認は B の端末に影響しない', () => {
  const c = new WorkspaceCoordinator();
  select(c, 'A');
  const a = c.reserveStart();
  assert.equal(c.reserveSelection(), null);
  assert.ok(c.startSucceeded(a));
  select(c, 'B');
  const b = c.reserveStart();
  assert.ok(c.startSucceeded(b));
  select(c, 'A');
  assert.equal(c.reserveStart(), null);
  const stop = c.reserveStop(a);
  assert.ok(stop);
  assert.equal(c.reserveStop(a), null);
  select(c, 'B');
  assert.ok(c.finishStop(stop, false));
  assert.ok(c.markPtyExited(a));
  assert.equal(c.current().terminal, 'running');
  assert.equal(c.current().ptyExited, false);
  assert.ok(c.acknowledgeRemainingChildren(a));
  assert.equal(c.reserveStart(), null);
  select(c, 'A');
  assert.ok(c.reserveStart());
});

test('古い選択・起動・終了の完了は新しい予約を解除しない', () => {
  const coordinator = new WorkspaceCoordinator();
  const oldSelection = coordinator.reserveSelection();
  assert.equal(coordinator.finishSelection(oldSelection, 'C:\\one'), true);
  const newSelection = coordinator.reserveSelection();
  assert.equal(coordinator.finishSelection(oldSelection, 'C:\\stale'), false);
  assert.equal(coordinator.reserveStart(), null);
  assert.equal(coordinator.finishSelection(newSelection, 'C:\\two'), true);
  const oldSession = coordinator.reserveStart();
  assert.equal(coordinator.terminalExited(oldSession), true);
  const newSession = coordinator.reserveStart();
  assert.equal(coordinator.startSucceeded(oldSession), false);
  assert.equal(coordinator.terminalExited(oldSession), false);
  assert.equal(coordinator.startSucceeded(newSession), true);
  const oldStop = coordinator.reserveStop(newSession);
  assert.equal(coordinator.finishStop(oldStop, false), true);
  const newStop = coordinator.reserveStop(newSession);
  assert.equal(coordinator.finishStop(oldStop, true), false);
  assert.equal(coordinator.reserveStart(), null);
  assert.equal(coordinator.finishStop(newStop, true), true);
});

test('初期位置の検証は現在の選択予約と世代にのみ有効', () => {
  const c=new WorkspaceCoordinator(); select(c,'C:\\old');
  const snap=c.current(), reservation=c.reserveSelection();
  assert.equal(c.isCurrentSelection(reservation,snap.workspace,snap.generation),true);
  assert.equal(c.isCurrentSelection({kind:'selection'},snap.workspace,snap.generation),false);
  c.finishSelection(reservation,'C:\\new');
  assert.equal(c.isCurrentSelection(reservation,snap.workspace,snap.generation),false);
});

test('予約なしの null や構造が同じ偽造トークンは正本を変更しない', () => {
  const coordinator = new WorkspaceCoordinator();
  assert.equal(coordinator.finishSelection(null, 'C:\\forged'), false);
  assert.equal(coordinator.terminalExited(null), false);
  assert.equal(coordinator.current().workspace, null);
  const reservation = coordinator.reserveSelection();
  assert.equal(coordinator.finishSelection({ kind: 'selection' }, 'C:\\forged'), false);
  assert.equal(coordinator.current().workspace, null);
  assert.equal(coordinator.finishSelection(reservation, 'C:\\real'), true);
  const session = coordinator.reserveStart();
  assert.equal(coordinator.terminalExited({ ...session }), false);
  assert.equal(coordinator.reserveStart(), null);
  assert.equal(coordinator.startFailed(session), true);
});

test('取得結果は要求順と選択世代を照合し、キャンセルされた選択前の応答も破棄する', () => {
  const coordinator = new WorkspaceCoordinator();
  assert.equal(coordinator.beginRead('status'), null);
  select(coordinator, 'C:\\one');
  const first = coordinator.beginRead('status');
  const second = coordinator.beginRead('status');
  const changes = coordinator.beginRead('changes');
  assert.equal(coordinator.isCurrentRead(first), false);
  assert.equal(coordinator.isCurrentRead(second), true);
  assert.equal(coordinator.isCurrentRead(changes), true);
  const selection = coordinator.reserveSelection();
  assert.equal(coordinator.isCurrentRead(second), false);
  assert.equal(coordinator.finishSelection(selection, null), true);
  assert.equal(coordinator.isCurrentRead(second), false);
  const previous = coordinator.beginRead('diff');
  select(coordinator, 'C:\\two');
  assert.equal(coordinator.isCurrentRead(previous), false);
  assert.equal(coordinator.beginRead('diff').workspace, 'C:\\two');
});

test('起動結果が未確認なら同じ領域での再起動を許可せず、実終了通知後に解除する', () => {
  const coordinator = new WorkspaceCoordinator();
  select(coordinator, 'C:\\work');
  const session = coordinator.reserveStart();
  assert.equal(coordinator.startUncertain(session), true);
  assert.equal(coordinator.reserveStart(), null);
  assert.equal(coordinator.terminalExited(session), true);
  assert.equal(coordinator.current().terminal, 'idle');
  assert.ok(coordinator.reserveSelection());
});

test('PTY 本体の終了確認前や監視不能時は子孫リスクの確認だけで解除できない', () => {
  const coordinator = new WorkspaceCoordinator();
  select(coordinator, 'C:\\work');
  const session = coordinator.reserveStart();
  assert.equal(coordinator.acknowledgeRemainingChildren(session), false);
  assert.equal(coordinator.startUncertain(session), true);
  assert.equal(coordinator.acknowledgeRemainingChildren(session), false);
  assert.equal(coordinator.reserveStart(), null);
  assert.deepEqual(coordinator.unverifiedHistory(), []);
  assert.equal(coordinator.markPtyExited(session), true);
  assert.equal(coordinator.current().ptyExited, true);
  assert.equal(coordinator.reserveStart(), null);
  assert.equal(coordinator.acknowledgeRemainingChildren(session), true);
  assert.equal(coordinator.current().terminal, 'idle');
  assert.deepEqual(coordinator.unverifiedHistory(), [{ workspace: 'C:\\work', generation: 1, sequence: 1 }]);
});

test('旧 PTY の終了と確認は新セッションを解除せず、未確認履歴は領域切替後も保持される', () => {
  const coordinator = new WorkspaceCoordinator();
  select(coordinator, 'C:\\old');
  const old = coordinator.reserveStart();
  assert.equal(coordinator.startSucceeded(old), true);
  const oldStop = coordinator.reserveStop(old);
  assert.equal(coordinator.markPtyExited(old), true);
  assert.equal(coordinator.finishStop(oldStop, true), false);
  assert.equal(coordinator.acknowledgeRemainingChildren(old), true);
  const returned = coordinator.unverifiedHistory();
  returned.pop();
  select(coordinator, 'C:\\new');
  const current = coordinator.reserveStart();
  assert.equal(coordinator.markPtyExited(old), false);
  assert.equal(coordinator.acknowledgeRemainingChildren(old), false);
  assert.equal(coordinator.reserveStart(), null);
  assert.deepEqual(coordinator.unverifiedHistory(), [{ workspace: 'C:\\old', generation: 1, sequence: 1 }]);
  assert.equal(coordinator.markPtyExited(current), true);
  assert.equal(coordinator.acknowledgeRemainingChildren(current), true);
  assert.deepEqual(coordinator.unverifiedHistory().map(x => x.sequence), [1, 2]);
});

test('例外時は呼び出し側の finally で選択予約を解放し、正本を保つ', async () => {
  const coordinator = new WorkspaceCoordinator();
  select(coordinator, 'C:\\元');
  async function failedSelection() {
    const reservation = coordinator.reserveSelection();
    try { throw new Error('保存失敗'); }
    finally { coordinator.finishSelection(reservation, null); }
  }
  await assert.rejects(failedSelection(), /保存失敗/);
  assert.equal(coordinator.current().workspace, 'C:\\元');
  assert.ok(coordinator.reserveStart());
});
