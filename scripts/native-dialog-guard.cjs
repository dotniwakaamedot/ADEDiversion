'use strict';
// Guard contract for a future Windows UI Automation adapter. This module does
// not enumerate windows, load UIA, send input, or provide a production adapter.
// A caller must establish ownership from OS handles and prevent handle reuse;
// ordinary PID, HWND, string and boolean snapshots alone are not proof of it.
function sameIdentity(a, b) {
  return !!a && !!b && a.hwnd === b.hwnd && a.pid === b.pid && a.startedAt === b.startedAt;
}
function validSnapshot(snapshot, expected) {
  if (!snapshot || !expected || !Array.isArray(snapshot.dialogs) || snapshot.dialogs.length !== 1 ||
      !sameIdentity(snapshot.root, expected.root) || snapshot.root.inJob !== true ||
      !Number.isSafeInteger(expected.root.pid) || expected.root.pid < 1 ||
      typeof expected.root.hwnd !== 'string' || !expected.root.hwnd ||
      typeof expected.root.startedAt !== 'string' || !expected.root.startedAt) return false;
  const dialog = snapshot.dialogs[0];
  if (!dialog || dialog.kind !== 'folder-picker' || dialog.inJob !== true ||
      !Number.isSafeInteger(dialog.pid) || dialog.pid < 1 || typeof dialog.hwnd !== 'string' || !dialog.hwnd ||
      typeof dialog.startedAt !== 'string' || !dialog.startedAt || !Array.isArray(dialog.ownerChain) ||
      dialog.ownerChain.length < 1 || dialog.ownerChain.length > 32) return false;
  const handles = new Set([dialog.hwnd]);
  for (const owner of dialog.ownerChain) {
    if (!owner || owner.inJob !== true || !Number.isSafeInteger(owner.pid) || owner.pid < 1 ||
        typeof owner.hwnd !== 'string' || !owner.hwnd || typeof owner.startedAt !== 'string' || !owner.startedAt || handles.has(owner.hwnd)) return false;
    handles.add(owner.hwnd);
  }
  return sameIdentity(dialog.ownerChain.at(-1), expected.root);
}

// Validates an injected test observation only. Enabling actual UIA input needs a
// separately reviewed adapter and a durable, process-bound identity mechanism.
// This intentionally cannot invoke an adapter or send input.
function assessDialog(snapshot, expected) {
  return validSnapshot(snapshot, expected) ? { status: 'candidate-only' } : { status: 'rejected' };
}
module.exports = { assessDialog };
