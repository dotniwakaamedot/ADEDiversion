'use strict';
// Explicit, one-shot GUI diagnostic. The launcher owns the supervisor only.
const { spawn } = require('node:child_process');
const { createHash } = require('node:crypto');
const { createInterface } = require('node:readline');
const path = require('node:path');
const fs = require('node:fs');
const deniedFolder = 'C:\\System Volume Information';
function permissionPreflight(io = fs) {
  try {
    if (!io.statSync(deniedFolder).isDirectory()) return false;
    let dir;
    try { dir = io.opendirSync(deniedFolder); }
    catch (error) { return !!error && (error.code === 'EPERM' || error.code === 'EACCES'); }
    try { dir.closeSync(); } catch { /* the preflight still fails */ }
    return false;
  } catch { return false; }
}
const allowedFailures = new Set(['write', 'peek', 'read', 'short-write', 'short-read', 'frame-limit', 'parse', 'session', 'cdp', 'timeout', 'other']);
const manualFailures = new Set(['mismatch', 'rpc', 'unconfirmed', 'nonzero']);
const allowedStages = new Set(['setup', 'electron launch', 'late success fixture', 'owned pipe handshake', 'owned target', 'renderer check', 'renderer verified', 'diversion refresh', 'diversion file', 'dialog observe', 'dialog stub', 'dialog close request', 'dialog close wait', 'dialog close exit', 'native click', 'native selector', 'native result', 'native close', 'second instance', 'known folder', 'codex interaction', 'mock terminal', 'terminal launch fixture', 'terminal launch click', 'terminal launch notification']);
for (const phase of ['lock', 'fixture', 'postauth policy', 'postauth start', 'postauth initialize', 'postauth account', 'postauth requirements', 'postauth config', 'postauth exit', 'preflight', 'probe', 'reply', 'resize setup', 'resize baseline', 'resize compare', 'exit input', 'terminal exit', 'app exit']) allowedStages.add(`manual codex ${phase}`);
const manualCase = 'codex-authenticated-manual';
const issue8Case = 'codex-issue8-authenticated-manual';
const japaneseDiffEvidence = 'Diversion japanese:list=1:text-diff=1:binary-unsupported=1';
const diversionAuthenticationEvidence = 'Diversion authentication:signin-required=1:results-empty=1:diagnostic-hidden=1';
const issue8Guidance = new Map([
  ['Issue8:unselected=1', 'Open the native folder picker. Wait for the owned-picker confirmation before choosing the folder.'],
  ['Issue8:picker=owned', 'Select D:\\Fixtures\\OrcaverDiversion\\app\\test-results\\dv-clean-20000101-000001 in the open picker.'],
  ['Issue8:selected=1', 'Click Refresh to verify the dedicated worktree is clean.'],
  ['Issue8:clean=1', 'Click Codex start. Wait for the restricted folder opening confirmation before typing.'],
  ['Issue8:restricted-open=ready', 'Confirm the highlighted Open restricted option with Enter once. Do not choose Trust and continue.'],
  ['Issue8:prompt=ready', 'When the Codex input is ready, copy the exact prompt using the button above the terminal, paste with Ctrl+V or Shift+Insert and press Enter once. Stop if asked to sign in or approve access.'],
  ['Issue8:submit=xterm-pty', 'The fixed prompt and Enter reached the owned terminal. Wait for the edit confirmation.'],
  ['Issue8:edited=1', 'Leave Codex running while the runner refreshes the change list.'],
  ['Issue8:list=1', 'The runner found one modified file and requested its diff.'],
  ['Issue8:diff=1', 'The expected file diff was observed.'],
  ['Issue8:exit-arm=ready', 'At the idle Codex input, type /exit one key at a time and press Enter once. Keep the window open.'],
  ['Issue8:exit-input=xterm', 'The xterm input event was observed. Wait for the terminal exit notice.'],
  ['Issue8:terminal-exit=zero', 'Close the Electron window normally and dismiss its expected terminal-exit warning if shown.'],
]);
const issue8Stages = [
  'Issue8:baseline=before', 'Issue8:postauth=verified:job=zero', ...issue8Guidance.keys(),
  'Issue8:app-close:process=signaled:job=zero', 'Issue8:app-exit=zero:job=zero:normal=1', 'Issue8:baseline=after',
  `Workspace case:${issue8Case}:matched`, 'Owned process before-termination:exited:0', 'Owned job: active zero', 'PASS:owned renderer',
];
const issue8Allowed = new Set(issue8Stages.filter(line => line.startsWith('Issue8:') || line.startsWith('Workspace case:')));
for (const phase of ['lock', 'fixture', 'plan', 'baseline before', 'postauth policy', 'postauth start', 'postauth initialize', 'postauth account', 'postauth requirements', 'postauth config', 'postauth exit', 'receipt', 'unselected', 'selection', 'clean', 'folder access', 'edit', 'list', 'diff', 'exit input', 'terminal exit', 'app exit', 'baseline after']) allowedStages.add(`issue8 ${phase}`);
const manualGuidance = new Map([
  ['Manual Codex:probe-ready=1', 'Click Codex start. When its input is ready, copy the exact prompt using the button above the terminal, paste with Ctrl+V or Shift+Insert and press Enter once. Stop if asked to sign in or approve access.'],
  ['Manual Codex:submit=xterm-pty', 'The fixed prompt and Enter reached the owned terminal. Wait for the reply confirmation.'],
  ['Manual Codex:reply=1', 'The expected reply was observed. Keep the terminal open and wait for the resize instruction.'],
  ['Manual Codex:resize-baseline=xterm-pty-match', 'Resize the Electron window yourself so the terminal gains or loses cells, then leave it steady. Wait for the exit-input instruction.'],
  ['Manual Codex:resize-pty=matched:same-child=1:changed=1', 'Resize confirmed. Wait for the exit-input instruction.'],
  ['Manual Codex:exit-arm=ready', 'At the idle Codex input, type /exit one key at a time, then press Enter once. Keep the window open. Pasting and line editing are not part of this check.'],
  ['Manual Codex:exit-input=xterm', 'The xterm input event was observed. Keep the Electron window open until the terminal exit is confirmed.'],
  ['Manual Codex:terminal-exit=zero', 'Terminal exit observed. Close the Electron window normally and dismiss its expected terminal-exit warning if shown.'],
]);
const manualStages = ['Manual Codex:postauth=verified:job=zero', ...manualGuidance.keys(), 'Manual Codex:app-close:process=signaled:job=zero', 'Manual Codex:app-exit=zero:job=zero:normal=1'];
const manualResizeFailure = /^Manual Codex:resize-failed=(?:attach|console-clients|detach|read|job|identity|ambiguous-target|target-absent|target-changed|observer|observer-exit|observer-timeout|observer-protocol|observer-console|unstable|renderer|dimensions|mismatch|no-change)$/;
const dialogueReplyFailure = /^(?:Manual Codex|Issue8):reply-failed=(?:observer-unavailable|app-stopped|start-not-observed|launch-unconfirmed|activation-unconfirmed|terminal-not-observed|terminal-not-live|prompt-not-entered|submission-incomplete|reply-not-observed|input-mismatch|restricted-selection-changed|restricted-input-mismatch|unarmed-escape|unarmed-input|input-origin|input-session|input-order|write-unconfirmed|screen-changed|paint-unavailable|event-session|exit-zero|exit-nonzero|exit-unknown|output-overflow|output-unmatched|stale-reply)$/;
const manualWorkspace = `Workspace case:${manualCase}:matched`;
const mockDialogueCases = new Map([
  ['mock-dialogue-evidence', 'Mock dialogue:submit=xterm-pty:reply=fresh:terminal-exit=zero'],
  ['mock-dialogue-evidence-stale', 'Mock dialogue:stale-rejected=1'],
  ['mock-dialogue-evidence-sgr-osc', 'Mock dialogue:styled-stale-osc-rejected=1'],
  ['mock-dialogue-evidence-lf', 'Mock dialogue:accepted-lf-rejected=1'],
  ['mock-dialogue-evidence-order', 'Mock dialogue:early-enter-rejected=1'],
  ['mock-dialogue-evidence-wrong-session', 'Mock dialogue:wrong-session-rejected=1'],
  ['mock-dialogue-evidence-early-exit', 'Mock dialogue:echo-ignored=1:early-exit-rejected=1'],
  ['mock-owned-app', 'Owned mock:reply=1:terminal-exit=zero:electron-exit=zero:job=zero'],
  ['mock-owned-app-unknown', 'Owned mock:unknown-readiness-blocked=1'],
  ['mock-owned-app-stale', 'Owned mock:stale-delivery-blocked=1'],
  ['mock-owned-app-dirty-start', 'Owned mock:dirty-start-blocked=1'],
]);
allowedStages.add('owned mock driver');
const mockDialogueDiagnostics = new Set([...mockDialogueCases].flatMap(([name, result]) => [result, 'Workspace case:' + name + ':matched']));
const terminalLaunchCases = new Map([
  ['terminal-executable-not-found', { fixtures: ['Terminal launch fixture:missing:isolated=1'], notification: 'Terminal launch notification:executable-not-found:controls-locked=0' }],
  ['terminal-spawn-failure', { fixtures: [193, 216].map(code => `Terminal launch fixture:bad-image=${code}:isolated=1`), notification: 'Terminal launch notification:spawn-unconfirmed:controls-locked=1' }],
]);
const terminalLaunchDiagnostics = new Set([...terminalLaunchCases].flatMap(([name, { fixtures, notification }]) => [...fixtures, notification, `Workspace case:${name}:matched`]));
// Fixed numeric-only output; names, IDs and window handles never pass through.
function viewPattern(label) {
  return label + '-v=\\d{1,3}:' + label + '-e=[012]:' + label + '-b=[012]:' + label + '-1148=[012]{4}:' + label + '-1001=[012]{4}:' + label + '-1=[012]{4}:' + label + '-2=[012]{4}:' + label + '-host=[012]{4}:' + label + '-a=[012]{8}:' + label + '-b1=[012]{6}:' + label + '-b2=[012]{6}:' + label + '-w1=[012]{5}:' + label + '-w2=[012]{5}:' + label + '-names=[012]{16}:' + label + '-text=[012]:' + label + '-words=[01]{5}:' + label + '-text-limit=[01]:' + label + '-sys=[01]{10}:' + label + '-sys-available=(?:[0-9]|10):' + label + '-cap=[01]';
}
const dialogPattern = new RegExp('^Dialog observed:root-win=[01]:dialog-win=[01]:uia-root=[01]:' + viewPattern('c') + ':' + viewPattern('r') + ':m-d=[012]{4}:m-r=[012]{4}:m-chain=[012]{4}:m-other=[012]{4}:m-incomplete=[01]:m-joint=[012]:m-popup=[012]:upper=[012]:' + viewPattern('pc') + ':' + viewPattern('pr') + ':counts-stable=[012]:samples=(?:[1-9]|10)$');
const terminalStateFailure = /^(?:Manual Codex|Issue8):terminal-state=(?:exit-before-input|no-exit-notification|exit-code-other|exit-ui-unconfirmed|input-unconfirmed|unavailable)$/;
function isSafeDiagnostic(line) {
  if (mockDialogueDiagnostics.has(line)) return true;
  if (issue8Allowed.has(line)) return true;
  if (line === manualWorkspace || manualStages.includes(line)) return true;
  if (terminalLaunchDiagnostics.has(line)) return true;
  const cleanup = /^Owned cleanup (?:first|last):job=(?:active-(\d{1,10})|error-(\d{1,10}|unknown)):process=(?:signaled|running|not-created|error-(\d{1,10}|unknown)|unexpected-(\d{1,10}))$/.exec(line);
  if (cleanup) return cleanup.slice(1).every(value => !value || value === 'unknown' || Number(value) <= 0xffffffff);
  if (line === 'Isolated profile retained.' || line === 'PASS:owned renderer' || line === 'FAIL:job exit unconfirmed' || line === 'Owned termination:succeeded' || line === 'Owned stderr:unavailable' || line === 'Owned status job: exit confirmed' || line === 'Owned status job: exit unconfirmed' || /^Isolated Codex status:(?:authenticated|unauthenticated|unknown|probe-failed|timeout-or-descendants-unconfirmed|unrecognized)$/.test(line) || line === 'Isolated Codex GUI:output=1:input-dispatched=1:exit-event=1' ||
      /^Codex status diagnostic:exit=(?:zero|one|other):stdout=(?:empty|nonempty):(?:stderr-presence=empty:stderr=other|stderr-presence=nonempty:stderr=(?:config-error|auth-check-error|other))$/.test(line) ||
      /^Single instance:(?:second-exited=1:first-responsive=1:one-target=1|both-exited=1:job-empty=1)$/.test(line) ||
      /^Owned second process:(?:exited|exit unconfirmed)$/.test(line) ||
      line === 'Nonworkspace:root-unconfirmed=1:clean-suppressed=1' ||
      line === 'Diversion child:root-unconfirmed=1:clean-suppressed=1' ||
      line === japaneseDiffEvidence ||
      line === diversionAuthenticationEvidence ||
      line === 'Diversion clean:detached=1:limited=1:list-empty=1:sentinels=1' ||
      line === 'Deleted diff:selectable=1:text-diff=1:unverified-note=1' ||
      line === 'Mock pages:first=500:middle=500:last=1:diff=1:previous=1' ||
      line === 'Mock invalidation:dm-visible=1:list-discarded=1:refresh-hint=1:old-m-rejected=1' ||
      line === 'Mock failure:exit=23:unclassified=1:list-empty=1:stderr-hidden=1' ||
      line === 'Mock terminal:cwd-japanese-space=1:ready=1:reply=1:exit-event=1' ||
      line === 'Mock terminal resize:viewport-changed=1:child-size-changed=1:xterm-match=1:exit-event=1' ||
      line === 'Mock prefix:cwd-japanese-space=1:ready=1:reply=1:exit-event=1' ||
      line === 'Dialog stub:select-saved=1:graceful-exit=1' || line === 'Dialog stub:settings-verified=1' || line === 'Dialog stub:restored=1:graceful-exit=1' ||
      line === 'Dialog native:empty-target-removed=1' || line === 'Dialog native:missing-notified=1:graceful-exit=1' ||
      line === 'Dialog native:select-saved=1:graceful-exit=1' || line === 'Dialog native:settings-verified=1' || line === 'Dialog native:restored=1:graceful-exit=1' ||
      /^Dialog close:process=(?:signaled|running|unavailable):job=(?:zero|nonzero|unavailable)$/.test(line) ||
      /^Dialog close:exit=(?:zero|nonzero|unavailable)$/.test(line) ||
      /^Lifecycle events:[01]{5}:state=(?:complete|incomplete)$/.test(line) ||
      /^Lifecycle target:(?:present|absent|unavailable)$/.test(line) ||
      /^Lifecycle after-wait-target:(?:present|absent|unavailable)$/.test(line) ||
      /^Lifecycle wait:quit-observed-prior=(?:yes|no|unknown):quit-observed-during=(?:yes|no|unknown)$/.test(line) ||
      /^Lifecycle before-termination:process=(?:signaled|running|unavailable):job=(?:zero|nonzero|unavailable):watchdog=(?:already-fired|not-fired)$/.test(line) ||
      /^Native stage:(?:dialog-clicked|selection-rendered|checking-settings|starting-restore)$/.test(line) ||
      /^Native selector:(?:rejected|selection-unconfirmed|invoke-unconfirmed|invoked|unrecognized)$/.test(line) ||
      /^Native controls:folder=[012]{5}:button=[012]:complete=[01]$/.test(line) ||
      /^Popup match:(?:unknown|system-(?:2|3|5|32|53|67|87|123|161|267):profile=[01]:workspace=[01])$/.test(line) ||
      terminalStateFailure.test(line) ||
      /^(?:Manual Codex|Issue8):app-close:process=(?:signaled|running|unavailable):job=(?:zero|nonzero|unavailable)$/.test(line) ||
      manualResizeFailure.test(line) || dialogueReplyFailure.test(line) ||
      /^Workspace case:(?:invalid|permission-denied|valid|diversion|diversion-deleted|diversion-clean|dialog-observe|dialog-seeded-observe|dialog-owned-match|known-folder|default-folder|codex-isolated|codex-isolated-split|nonworkspace|diversion-child|diversion-japanese|diversion-unauthenticated|mock-pages|mock-invalidated|mock-failure|mock-terminal|mock-terminal-resize|mock-prefix|dialog-stub-select|dialog-stub-restore|dialog-native-select|dialog-native-seeded-select|dialog-native-restore|dialog-native-missing-restore|single-instance):matched$/.test(line) ||
      dialogPattern.test(line) ||
      /^Known folders:home=(?:(?:inside|outside)-(?:directory|nondirectory|missing|unknown)|unknown-unknown):downloads=(?:(?:inside|outside)-(?:directory|nondirectory|missing|unknown)|unknown-unknown)$/.test(line) ||
      /^Owned stderr:present=[01]:install-dir-access=[01]:fatal=[01]:install-fatal-same-line=[01]:access-denied=[01]:state=(?:truncated|complete|incomplete|unavailable)$/.test(line) ||
      /^Owned (?:job|watchdog): (?:active zero|exit unconfirmed)$/.test(line)) return true;
  let m = /^Owned termination:(?:failed|failure-recorded):(\d{1,10})$/.exec(line);
  if (m) return Number(m[1]) <= 0xffffffff;
  m = /^Owned process (?:before-termination|after-termination):(not-created|running|exited:(\d{1,10})|unavailable:(\d{1,10}))$/.exec(line);
  if (m) return !m[2] && !m[3] || Number(m[2] || m[3]) <= 0xffffffff;
  m = /^FAIL:([^:]+):([^:]+):(\d{1,10})$/.exec(line);
  return !!m && allowedStages.has(m[1]) && (allowedFailures.has(m[2]) || ((m[1].startsWith('manual codex ') || m[1].startsWith('issue8 ')) && manualFailures.has(m[2])) || (m[1] === 'terminal launch fixture' && m[2] === 'binary-image')) && Number(m[3]) <= 0xffffffff;
}
function filterDiagnostics(output) { return output.split(/\r?\n/).filter(isSafeDiagnostic); }
function hasManualFailure(lines) {
  return lines.some(line => /^(?:FAIL:|Owned (?:watchdog|termination):)/.test(line) || terminalStateFailure.test(line) || dialogueReplyFailure.test(line));
}
function manualCodexSucceeded(lines) {
  if (hasManualFailure(lines) || lines.some(line => manualResizeFailure.test(line))) return false;
  const expected = [...manualStages, manualWorkspace, 'Owned process before-termination:exited:0', 'Owned job: active zero', 'PASS:owned renderer'];
  const evidence = lines.filter(line => expected.includes(line));
  return evidence.length === expected.length && evidence.every((line, i) => line === expected[i]);
}
function issue8Succeeded(lines) {
  if (hasManualFailure(lines)) return false;
  const evidence = lines.filter(line => issue8Stages.includes(line));
  return evidence.length === issue8Stages.length && evidence.every((line, i) => line === issue8Stages[i]);
}
function terminalLaunchSucceeded(lines, testCase) {
  const markers = terminalLaunchCases.get(testCase);
  if (!markers || lines.some(line => line.startsWith('FAIL:') || line.startsWith('Owned watchdog:'))) return false;
  const fixtureIndex = lines.findIndex(line => markers.fixtures.includes(line));
  if (fixtureIndex < 0) return false;
  const expected = [markers.notification, `Workspace case:${testCase}:matched`, 'Owned job: active zero', 'PASS:owned renderer'];
  let next = 0;
  for (const line of lines.slice(fixtureIndex + 1)) if (line === expected[next]) next++;
  return next === expected.length;
}
function singleInstanceSucceeded(lines) {
  const expected=['Single instance:second-exited=1:first-responsive=1:one-target=1','Single instance:both-exited=1:job-empty=1','Workspace case:single-instance:matched','Owned second process:exited','Owned job: active zero','PASS:owned renderer'];
  let next=0;
  for (const line of lines) if (line===expected[next]) next++;
  return next===expected.length && !lines.includes('Owned second process:exit unconfirmed');
}
function cycleSucceeded(lines, kind='stub', seeded=false, missing=false) {
  if (!['stub','native'].includes(kind)) return false;
  if ((seeded || missing) && kind !== 'native' || missing && !seeded) return false;
  const required=[`Dialog ${kind}:select-saved=1:graceful-exit=1`,`Workspace case:dialog-${kind}-${seeded ? 'seeded-' : ''}select:matched`,'Owned job: active zero','PASS:owned renderer',`Dialog ${kind}:settings-verified=1`,...(missing ? ['Dialog native:empty-target-removed=1'] : []),`Dialog ${kind}:${missing ? 'missing-notified' : 'restored'}=1:graceful-exit=1`,`Workspace case:dialog-${kind}-${missing ? 'missing-' : ''}restore:matched`,'Owned job: active zero','PASS:owned renderer'];
  let next=0;
  for (const line of lines) if(line===required[next]) next++;
  return next===required.length;
}
function parseCase(args) {
  if (args.length === 1 && args[0].startsWith('--case=') && mockDialogueCases.has(args[0].slice(7))) return args[0].slice(7);
  if (args.length === 0) return 'invalid';
  if (args.length === 1 && args[0] === `--case=${manualCase}`) return manualCase;
  if (args.length === 1 && args[0] === `--case=${issue8Case}`) return issue8Case;
  if (args.length === 1 && args[0].startsWith('--case=')) {
    const testCase = args[0].slice('--case='.length);
    if (terminalLaunchCases.has(testCase)) return testCase;
  }
  if (args.length === 1 && args[0] === '--case=invalid') return 'invalid';
  if (args.length === 1 && args[0] === '--case=permission-denied') return 'permission-denied';
  if (args.length === 1 && args[0] === '--case=valid') return 'valid';
  if (args.length === 1 && args[0] === '--case=diversion') return 'diversion';
  if (args.length === 1 && args[0] === '--case=diversion-deleted') return 'diversion-deleted';
  if (args.length === 1 && args[0] === '--case=diversion-clean') return 'diversion-clean';
  if (args.length === 1 && args[0] === '--case=mock-pages') return 'mock-pages';
  if (args.length === 1 && args[0] === '--case=mock-invalidated') return 'mock-invalidated';
  if (args.length === 1 && args[0] === '--case=mock-failure') return 'mock-failure';
  if (args.length === 1 && args[0] === '--case=mock-terminal') return 'mock-terminal';
  if (args.length === 1 && args[0] === '--case=mock-terminal-resize') return 'mock-terminal-resize';
  if (args.length === 1 && args[0] === '--case=mock-prefix') return 'mock-prefix';
  if (args.length === 1 && args[0] === '--case=dialog-stub-cycle') return 'dialog-stub-cycle';
  if (args.length === 1 && args[0] === '--case=single-instance') return 'single-instance';
  if (args.length === 1 && args[0] === '--case=dialog-native-cycle') return 'dialog-native-cycle';
  if (args.length === 1 && args[0] === '--case=dialog-native-missing-cycle') return 'dialog-native-missing-cycle';
  if (args.length === 1 && args[0] === '--case=dialog-native-seeded-cycle') return 'dialog-native-seeded-cycle';
  if (args.length === 1 && args[0] === '--case=dialog-observe') return 'dialog-observe';
  if (args.length === 1 && args[0] === '--case=dialog-seeded-observe') return 'dialog-seeded-observe';
  if (args.length === 1 && args[0] === '--case=dialog-owned-match') return 'dialog-owned-match';
  if (args.length === 1 && args[0] === '--case=known-folder') return 'known-folder';
  if (args.length === 1 && args[0] === '--case=default-folder') return 'default-folder';
  if (args.length === 1 && args[0] === '--case=codex-isolated') return 'codex-isolated';
  if (args.length === 1 && args[0] === '--case=codex-isolated-split') return 'codex-isolated-split';
  if (args.length === 1 && args[0] === '--case=nonworkspace') return 'nonworkspace';
  if (args.length === 1 && args[0] === '--case=diversion-child') return 'diversion-child';
  if (args.length === 1 && args[0] === '--case=diversion-japanese') return 'diversion-japanese';
  if (args.length === 1 && args[0] === '--case=diversion-unauthenticated') return 'diversion-unauthenticated';
  throw new Error('Unsupported GUI case');
}
function main() {
  let testCase;
  try { testCase = parseCase(process.argv.slice(2)); }
  catch { console.error('Unsupported GUI case'); process.exitCode = 1; return; }
  if (testCase === 'permission-denied' && !permissionPreflight()) { console.error('Permission preflight failed.'); process.exitCode = 1; return; }
  const root = path.resolve(__dirname, '..');
  const manual = testCase === manualCase;
  const issue8 = testCase === issue8Case;
  const planEnvironment = {};
  if (issue8) {
    try {
      // Load the declarative plan only. Electron loads its entry after receiving a private receipt.
      const planPath = path.join(__dirname, 'codex-issue8-launch.cjs');
      for (const filename of [planPath, path.join(__dirname, 'electron-issue8-entry.cjs')]) {
        const info = fs.lstatSync(filename);
        if (!info.isFile() || info.isSymbolicLink() || info.nlink !== 1) throw new Error();
      }
      const planHash = () => createHash('sha256').update(fs.readFileSync(planPath)).digest('hex').toUpperCase();
      const digest = planHash();
      const { buildIssue8CodexLaunch } = require(planPath);
      planEnvironment.ORCAVER_ISSUE8_PLAN = JSON.stringify(buildIssue8CodexLaunch(process.env.SystemRoot));
      if (planHash() !== digest) throw new Error();
      planEnvironment.ORCAVER_ISSUE8_PLAN_SHA256 = digest;
      planEnvironment.ORCAVER_ISSUE8_NODE = process.execPath;
    } catch { console.error('FAIL:issue8 plan:other:0'); process.exitCode = 1; return; }
  }
  const supervisor = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command',
    "Invoke-Expression (Get-Content -Raw -LiteralPath 'scripts/electron-job-smoke.ps1')"],
  { cwd: root, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, ORCAVER_GUI_CASE: testCase, ...planEnvironment } });
  let output = '', expired = false, done = false;
  supervisor.stdout.on('data', chunk => { output = (output + chunk.toString()).slice(-8192); });
  const shown = new Set();
  const guidance = issue8 ? issue8Guidance : manualGuidance;
  if (manual || issue8) createInterface({ input: supervisor.stdout, crlfDelay: Infinity }).on('line', line => {
    if (!guidance.has(line) || shown.has(line)) return;
    shown.add(line);
    console.log(line);
    console.log(guidance.get(line));
  });
  supervisor.stderr.resume(); // Errors can include paths or other private data; do not log them.
  const longRun = ['diversion','diversion-deleted','diversion-clean','diversion-japanese','codex-isolated','codex-isolated-split','mock-pages'].includes(testCase);
  const deadline = setTimeout(() => { expired = true; supervisor.kill(); }, issue8 ? 850000 : manual ? 500000 : ['dialog-stub-cycle','dialog-native-cycle','dialog-native-seeded-cycle','dialog-native-missing-cycle'].includes(testCase) ? 100000 : longRun ? 75000 : 55000);
  const hard = setTimeout(() => {
    if (done) return;
    done = true; supervisor.stdout.destroy(); supervisor.stderr.destroy(); supervisor.unref();
    console.error('Supervisor close unconfirmed; isolated profile retained.'); process.exitCode = 1;
  }, issue8 ? 860000 : manual ? 510000 : ['dialog-stub-cycle','dialog-native-cycle','dialog-native-seeded-cycle','dialog-native-missing-cycle'].includes(testCase) ? 110000 : longRun ? 85000 : 65000);
  function finish(code) {
    if (done) return;
    done = true; clearTimeout(deadline); clearTimeout(hard);
    const lines = filterDiagnostics(output);
    for (const line of lines) if (!shown.has(line)) console.log(line);
    if (expired) console.error('External deadline elapsed; supervisor termination requested.');
    const codexIncomplete = ['codex-isolated','codex-isolated-split'].includes(testCase) && (!lines.includes('Owned status job: exit confirmed') || !lines.includes('Isolated Codex status:unauthenticated') || !lines.includes('Isolated Codex GUI:output=1:input-dispatched=1:exit-event=1'));
    const cycleComplete = testCase === 'dialog-stub-cycle' ? cycleSucceeded(lines,'stub') : testCase === 'dialog-native-cycle' ? cycleSucceeded(lines,'native') : testCase === 'dialog-native-seeded-cycle' ? cycleSucceeded(lines,'native',true) : testCase === 'dialog-native-missing-cycle' && cycleSucceeded(lines,'native',true,true);
    if (terminalLaunchCases.has(testCase) && !terminalLaunchSucceeded(lines, testCase)) process.exitCode = 1;
    if (mockDialogueCases.has(testCase) && !lines.includes(mockDialogueCases.get(testCase))) process.exitCode = 1;
    if (testCase === 'mock-owned-app' && (hasManualFailure(lines) || !lines.includes('Owned process before-termination:exited:0'))) process.exitCode = 1;
    if (manual && !manualCodexSucceeded(lines)) {
      if (!lines.some(line => line.startsWith('FAIL:'))) console.error('Manual Codex: required evidence incomplete.');
      process.exitCode = 1;
    }
    if (issue8 && !issue8Succeeded(lines)) {
      if (!lines.some(line => line.startsWith('FAIL:'))) console.error('Issue8: required evidence incomplete.');
      process.exitCode = 1;
    }
    if (testCase === 'diversion-clean' && !lines.includes('Diversion clean:detached=1:limited=1:list-empty=1:sentinels=1')) process.exitCode = 1;
    if (testCase === 'diversion-japanese' && !lines.includes(japaneseDiffEvidence)) process.exitCode = 1;
    if (testCase === 'diversion-unauthenticated' && !lines.includes(diversionAuthenticationEvidence)) process.exitCode = 1;
    if (expired || code !== 0 || lines.some(line => line.startsWith('Owned watchdog:')) || !lines.includes('PASS:owned renderer') || !lines.includes('Owned job: active zero') || !(cycleComplete || lines.includes(`Workspace case:${testCase}:matched`)) || codexIncomplete || (testCase === 'single-instance' && !singleInstanceSucceeded(lines)) || (testCase === 'nonworkspace' && !lines.includes('Nonworkspace:root-unconfirmed=1:clean-suppressed=1')) || (testCase === 'diversion-child' && !lines.includes('Diversion child:root-unconfirmed=1:clean-suppressed=1')) || (testCase === 'diversion-deleted' && !lines.includes('Deleted diff:selectable=1:text-diff=1:unverified-note=1')) || (testCase === 'mock-pages' && !lines.includes('Mock pages:first=500:middle=500:last=1:diff=1:previous=1')) || (testCase === 'mock-invalidated' && !lines.includes('Mock invalidation:dm-visible=1:list-discarded=1:refresh-hint=1:old-m-rejected=1')) || (testCase === 'mock-failure' && !lines.includes('Mock failure:exit=23:unclassified=1:list-empty=1:stderr-hidden=1')) || (testCase === 'mock-terminal' && !lines.includes('Mock terminal:cwd-japanese-space=1:ready=1:reply=1:exit-event=1')) || (testCase === 'mock-terminal-resize' && !lines.includes('Mock terminal resize:viewport-changed=1:child-size-changed=1:xterm-match=1:exit-event=1')) || (testCase === 'mock-prefix' && !lines.includes('Mock prefix:cwd-japanese-space=1:ready=1:reply=1:exit-event=1'))) process.exitCode = 1;
  }
  supervisor.once('error', () => finish(null));
  supervisor.once('close', finish);
}
if (require.main === module) main();
module.exports = { isSafeDiagnostic, filterDiagnostics, parseCase, manualCodexSucceeded, issue8Succeeded, terminalLaunchSucceeded, cycleSucceeded, singleInstanceSucceeded, permissionPreflight };
