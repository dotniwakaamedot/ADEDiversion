const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { isSafeDiagnostic, filterDiagnostics, parseCase, manualCodexSucceeded, issue8Succeeded, terminalLaunchSucceeded, cycleSucceeded, singleInstanceSucceeded, permissionPreflight } = require('../../scripts/electron-job-run.cjs');
test('Issue 8 requires before, live preflight, GUI evidence, normal exit and after in order', () => {
  const testCase = 'codex-issue8-authenticated-manual';
  assert.equal(parseCase([`--case=${testCase}`]), testCase);
  assert.throws(() => parseCase([`--case=${testCase}`, '--postauth-preflight=passed']), /Unsupported/);
  const evidence = [
    'Issue8:baseline=before', 'Issue8:postauth=verified:job=zero', 'Issue8:unselected=1', 'Issue8:picker=owned', 'Issue8:selected=1',
    'Issue8:clean=1', 'Issue8:restricted-open=ready', 'Issue8:prompt=ready', 'Issue8:submit=xterm-pty', 'Issue8:edited=1', 'Issue8:list=1', 'Issue8:diff=1', 'Issue8:exit-arm=ready', 'Issue8:exit-input=xterm',
    'Issue8:terminal-exit=zero', 'Issue8:app-close:process=signaled:job=zero', 'Issue8:app-exit=zero:job=zero:normal=1',
    'Issue8:baseline=after', `Workspace case:${testCase}:matched`, 'Owned process before-termination:exited:0',
    'Owned job: active zero', 'PASS:owned renderer',
  ];
  assert.deepEqual(filterDiagnostics([...evidence, ...evidence.map(line => line + ' arbitrary data')].join('\n')), evidence);
  assert.equal(issue8Succeeded(evidence), true);
  for (const required of evidence) assert.equal(issue8Succeeded(evidence.filter(line => line !== required)), false);
  assert.equal(issue8Succeeded([...evidence, evidence[0]]), false);
  assert.equal(issue8Succeeded([evidence[1], evidence[0], ...evidence.slice(2)]), false);
  for (const fault of ['FAIL:issue8 postauth config:mismatch:0', 'FAIL:issue8 baseline after:nonzero:0', 'Owned termination:succeeded', 'Issue8:terminal-state=exit-before-input', 'Issue8:terminal-state=input-unconfirmed', 'Issue8:reply-failed=exit-nonzero']) {
    assert.equal(isSafeDiagnostic(fault), true);
    assert.equal(issue8Succeeded([...evidence, fault]), false);
  }
  assert.equal(isSafeDiagnostic('Issue8:reply-failed=exit-nonzero with unexpected terminal text'), false);
});
test('manual authenticated case requires live postauth evidence and ordered normal exit', () => {
  const name = 'codex-authenticated-manual';
  assert.equal(parseCase([`--case=${name}`]), name);
  assert.throws(() => parseCase([`--case=${name}`, '--postauth-preflight=passed']), /Unsupported/);
  const lines = ['Manual Codex:postauth=verified:job=zero', 'Manual Codex:probe-ready=1', 'Manual Codex:submit=xterm-pty', 'Manual Codex:reply=1', 'Manual Codex:resize-baseline=xterm-pty-match', 'Manual Codex:resize-pty=matched:same-child=1:changed=1', 'Manual Codex:exit-arm=ready', 'Manual Codex:exit-input=xterm', 'Manual Codex:terminal-exit=zero', 'Manual Codex:app-close:process=signaled:job=zero', 'Manual Codex:app-exit=zero:job=zero:normal=1', `Workspace case:${name}:matched`, 'Owned process before-termination:exited:0', 'Owned job: active zero', 'PASS:owned renderer'];
  assert.deepEqual(filterDiagnostics([...lines, ...lines.map(line => `${line} private`)].join('\r\n')), lines);
  assert.equal(manualCodexSucceeded(lines), true);
  for (const evidence of lines) assert.equal(manualCodexSucceeded(lines.filter(line => line !== evidence)), false);
  assert.equal(manualCodexSucceeded([...lines, 'Owned termination:succeeded']), false);
  assert.equal(manualCodexSucceeded([...lines, 'Owned watchdog: active zero']), false);
  for (const state of ['exit-before-input', 'input-unconfirmed', 'exit-code-other']) {
    const contradiction = `Manual Codex:terminal-state=${state}`;
    assert.equal(isSafeDiagnostic(contradiction), true);
    assert.equal(manualCodexSucceeded([...lines, contradiction]), false);
  }
  const attested = 'Manual Codex:postauth-attested=1:fixture-verified=1';
  assert.equal(isSafeDiagnostic(attested), false);
  assert.equal(manualCodexSucceeded([attested, ...lines.slice(1)]), false);
  assert.equal(manualCodexSucceeded([lines[1], lines[0], ...lines.slice(2)]), false);
  assert.equal(manualCodexSucceeded([...lines.slice(0, 5), lines[6], lines[5], ...lines.slice(7)]), false);
  assert.equal(manualCodexSucceeded([...lines, lines[4]]), false);
  assert.equal(manualCodexSucceeded([...lines, 'Manual Codex:resize-failed=console-clients']), false);
  assert.equal(manualCodexSucceeded([...lines, 'Manual Codex:reply-failed=exit-nonzero']), false);
});
test('manual diagnostics distinguish postauth and exit failures using fixed lines', () => {
  const lines = [
    'FAIL:manual codex lock:other:0',
    'FAIL:manual codex postauth requirements:mismatch:0',
    'FAIL:manual codex postauth account:rpc:0',
    'FAIL:manual codex postauth exit:timeout:0',
    'Manual Codex:reply-failed=unarmed-escape',
    'Manual Codex:reply-failed=exit-nonzero',
    'FAIL:manual codex exit input:timeout:0',
    'Manual Codex:terminal-state=no-exit-notification',
    'Manual Codex:terminal-state=input-unconfirmed',
    'Manual Codex:terminal-state=exit-code-other',
    'FAIL:manual codex terminal exit:timeout:0',
    'Manual Codex:app-close:process=signaled:job=nonzero',
    'FAIL:manual codex app exit:nonzero:0',
    'FAIL:manual codex resize setup:other:0',
    'FAIL:manual codex resize compare:unconfirmed:0',
    'Manual Codex:resize-failed=target-changed',
  ];
  const rejected = ['FAIL:renderer check:mismatch:0', 'Manual Codex:resize-pty=unobserved:child=unverified', 'Manual Codex:resize-failed=PID 123'];
  assert.deepEqual(filterDiagnostics([...lines, ...rejected, ...lines.map(line => line + ' private')].join('\n')), lines);
});
test('manual terminal exit with pending input fails even when the PTY reports code zero', () => {
  const source = readFileSync(path.join(__dirname, '../../scripts/electron-job-smoke.ps1'), 'utf8');
  const method = source.match(/static string ManualTerminalStateProbe\(\) \{\r?\n([\s\S]*?)\r?\n \}/)[1];
  const expression = [...method.matchAll(/"(?:\\.|[^"\\])*"/g)].map(([part]) => JSON.parse(part)).join('');
  const elements = {
    '#terminal-status': { textContent: '端末は終了しました（コード 0）。子プロセスの終了は未確認です。' },
    '#terminal-stop': { disabled: true },
    '#terminal-acknowledge': { disabled: false },
  };
  const context = vm.createContext({ document: { querySelector: id => elements[id] } });
  assert.equal(vm.runInContext(expression, context), 'zero');
  elements['#terminal-status'].textContent = '端末は終了しました（コード 0）。送信中または未送信の入力は確認できません。子プロセスの終了は未確認です。';
  assert.equal(vm.runInContext(expression, context), 'input-unconfirmed');
});
test('Issue 8 admits one trusted picker request and rechecks live clean on trusted start', () => {
  const source = readFileSync(path.join(__dirname, '../../scripts/electron-job-smoke.ps1'), 'utf8');
  const method = source.match(/static string Issue8SelectionProbe\(string workspace\) \{\r?\n([\s\S]*?)\r?\n \}/)[1];
  const pieces = [...method.matchAll(/"(?:\\.|[^"\\])*"/g)].map(([part]) => JSON.parse(part));
  const expression = pieces.slice(0, -1).join('') + 'globalThis.cleanCheck()' + pieces.at(-1);
  const button = () => ({ disabled: false, addEventListener(type, listener) { this.click = listener; } });
  const elements = { '#select': button(), '#terminal-start': button() };
  let clean = false;
  const context = vm.createContext({ document: { querySelector: id => elements[id] }, cleanCheck: () => clean });
  function click(selector, isTrusted) {
    let allowed = true;
    elements[selector].click({ isTrusted, preventDefault() { allowed = false; }, stopImmediatePropagation() {} });
    return allowed;
  }
  assert.equal(vm.runInContext(expression, context), true);
  assert.equal(click('#select', false), false);
  assert.equal(context.__ownedIssue8PickerOpened(), false);
  assert.equal(click('#terminal-start', true), false);
  assert.equal(click('#select', true), true);
  assert.equal(context.__ownedIssue8PickerOpened(), true);
  assert.equal(click('#select', true), false);
  assert.equal(click('#terminal-start', true), false);
  assert.equal(context.__ownedIssue8ArmStart(), false);
  clean = true;
  assert.equal(context.__ownedIssue8ArmStart(), true);
  clean = false;
  assert.equal(click('#terminal-start', true), false);
  clean = true;
  assert.equal(click('#terminal-start', false), false);
  assert.equal(click('#terminal-start', true), true);
  assert.equal(click('#terminal-start', true), false);
});
test('isolated GUI dialogue diagnostics contain only the fixed outcomes', () => {
  for (const [name, result] of [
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
  ]) {
    assert.equal(parseCase(['--case=' + name]), name);
    const matched = 'Workspace case:' + name + ':matched';
    assert.deepEqual(filterDiagnostics([result, matched, result + ' arbitrary output'].join('\n')), [result, matched]);
  }
});
test('terminal launch errors require ordered fixture, specific notification, and owned cleanup', () => {
  const cases = [
    ['terminal-executable-not-found', 'Terminal launch fixture:missing:isolated=1', 'Terminal launch notification:executable-not-found:controls-locked=0'],
    ['terminal-spawn-failure', 'Terminal launch fixture:bad-image=193:isolated=1', 'Terminal launch notification:spawn-unconfirmed:controls-locked=1'],
  ];
  for (const [name, fixture, notification] of cases) {
    assert.equal(parseCase([`--case=${name}`]), name);
    const lines = [fixture, notification, `Workspace case:${name}:matched`, 'Owned job: active zero', 'PASS:owned renderer'];
    assert.deepEqual(filterDiagnostics([...lines, ...lines.map(line => `${line} C:\\private`)].join('\n')), lines);
    assert.equal(terminalLaunchSucceeded(lines, name), true);
    for (let i = 0; i < lines.length; i++) assert.equal(terminalLaunchSucceeded(lines.filter((_, index) => index !== i), name), false);
    assert.equal(terminalLaunchSucceeded([notification, fixture, ...lines.slice(2)], name), false);
    assert.equal(terminalLaunchSucceeded([...lines, 'Owned watchdog: active zero'], name), false);
    const wrongNotification = cases.find(([other]) => other !== name)[2];
    assert.equal(terminalLaunchSucceeded([fixture, wrongNotification, ...lines.slice(2)], name), false);
    if (name === 'terminal-spawn-failure') {
      assert.equal(terminalLaunchSucceeded(filterDiagnostics([fixture.replace('193', '216'), ...lines.slice(1)].join('\n')), name), true);
      assert.equal(terminalLaunchSucceeded(filterDiagnostics([fixture.replace('193', '217'), ...lines.slice(1)].join('\n')), name), false);
    }
  }
  const failures = ['FAIL:terminal launch fixture:binary-image:5', 'FAIL:terminal launch click:cdp:0', 'FAIL:terminal launch notification:timeout:0'];
  assert.deepEqual(filterDiagnostics([...failures, 'FAIL:terminal launch click:binary-image:5', 'Terminal launch notification:launch-failed:controls-locked=0'].join('\n')), failures);
});
test('mock failure case emits only its fixed result', () => {
  assert.equal(parseCase(['--case=mock-failure']), 'mock-failure');
  const result = 'Mock failure:exit=23:unclassified=1:list-empty=1:stderr-hidden=1';
  assert.deepEqual(filterDiagnostics([result, result + ' private', 'Workspace case:mock-failure:matched'].join('\n')), [result, 'Workspace case:mock-failure:matched']);
});
test('permission preflight requires an existing directory and an access-denied open', () => {
  const dir = { isDirectory: () => true };
  const denied = code => ({ statSync: () => dir, opendirSync: () => { throw Object.assign(new Error('private'), { code }); } });
  assert.equal(parseCase(['--case=permission-denied']), 'permission-denied');
  assert.equal(permissionPreflight(denied('EPERM')), true);
  assert.equal(permissionPreflight(denied('EACCES')), true);
  assert.equal(permissionPreflight(denied('ENOENT')), false);
  assert.equal(permissionPreflight({ statSync: () => ({ isDirectory: () => false }) }), false);
  assert.equal(permissionPreflight({ statSync: () => { throw Error('private'); } }), false);
  assert.equal(permissionPreflight({ statSync: () => dir, opendirSync: () => ({ closeSync() { throw Object.assign(Error('private'), { code: 'EPERM' }); } }) }), false);
  assert.deepEqual(filterDiagnostics(['Workspace case:permission-denied:matched', 'Workspace case:permission-denied:matched C:\\secret'].join('\n')), ['Workspace case:permission-denied:matched']);
});
test('lifecycle timing outputs only bounded fixed categories', () => {
  const values=['Lifecycle wait:quit-observed-prior=no:quit-observed-during=yes','Lifecycle after-wait-target:absent','Lifecycle before-termination:process=running:job=nonzero:watchdog=not-fired'];
  assert.deepEqual(filterDiagnostics([...values,'Lifecycle after-wait-target:absent C:\\secret','Lifecycle wait:quit-observed-prior=no:quit-observed-during=secret'].join('\n')),values);
});
test('lifecycle diagnostics expose fixed bits and target states only',()=>{
  const allowed=['Lifecycle events:10101:state=complete','Lifecycle events:00000:state=incomplete','Lifecycle target:absent','Lifecycle target:unavailable'];
  assert.deepEqual(filterDiagnostics([...allowed,'Lifecycle events:10101:state=complete C:\\private','Lifecycle target:secret','Lifecycle events:111111:state=complete'].join('\n')),allowed);
});
test('dialog close accepts only fixed state classifications and stages', () => {
  const lines=['Dialog close:process=signaled:job=zero','Dialog close:process=running:job=unavailable','Dialog close:exit=nonzero','FAIL:dialog close request:cdp:0','FAIL:dialog close wait:other:0','FAIL:dialog close exit:other:0'];
  assert.deepEqual(filterDiagnostics([...lines,'Dialog close:process=running:job=zero C:\\secret','Dialog close:exit=42','FAIL:dialog close wait:other:0 secret'].join('\n')),lines);
});
test('single instance requires both process exits and a responsive original target', () => {
  assert.equal(parseCase(['--case=single-instance']), 'single-instance');
  const lines=['Single instance:second-exited=1:first-responsive=1:one-target=1','Single instance:both-exited=1:job-empty=1','Workspace case:single-instance:matched','Owned second process:exited','Owned job: active zero','PASS:owned renderer'];
  assert.equal(singleInstanceSucceeded(filterDiagnostics(lines.join('\n'))),true);
  for (let i=0;i<lines.length;i++) assert.equal(singleInstanceSucceeded(lines.filter((_,j)=>i!==j)),false);
  assert.equal(singleInstanceSucceeded([...lines,'Owned second process:exit unconfirmed']),false);
  assert.equal(singleInstanceSucceeded([...lines.slice(1),lines[0]]),false);
});
test('native selector diagnostics admit only bounded fixed labels', () => {
  const lines=['Native stage:dialog-clicked','Native selector:selection-unconfirmed','Native selector:invoke-unconfirmed','Native controls:folder=21111:button=1:complete=1','FAIL:native selector:other:0'];
  assert.deepEqual(filterDiagnostics([...lines,'Native selector:invoked C:\\secret','Native controls:folder=99999:button=1:complete=1','Native stage:arbitrary'].join('\n')),lines);
});
test('seeded dialog accepts its fixed case marker only', () => {
  assert.equal(parseCase(['--case=dialog-seeded-observe']), 'dialog-seeded-observe');
  const line='Workspace case:dialog-seeded-observe:matched';
  assert.deepEqual(filterDiagnostics(`${line}\n${line} C:\\private`), [line]);
});
test('mock invalidation case emits only fixed diagnostics', () => {
  assert.equal(parseCase(['--case=mock-invalidated']), 'mock-invalidated');
  const line = 'Mock invalidation:dm-visible=1:list-discarded=1:refresh-hint=1:old-m-rejected=1';
  assert.deepEqual(filterDiagnostics(`${line}\n${line} C:\\private`), [line]);
});
test('owned popup match allows fixed classifications and no text or paths', () => {
  assert.equal(parseCase(['--case=dialog-owned-match']), 'dialog-owned-match');
  const allowed = ['Popup match:unknown', 'Popup match:system-5:profile=1:workspace=0'];
  assert.deepEqual(filterDiagnostics([...allowed, 'Popup match:system-5:profile=1:workspace=0 C:\\private', 'Popup match:system-999:profile=1:workspace=0'].join('\n')), allowed);
});
test('dialog cycle needs two ordered clean process completions', () => {
  assert.equal(parseCase(['--case=dialog-stub-cycle']), 'dialog-stub-cycle');
  const lines=['Dialog stub:select-saved=1:graceful-exit=1','Workspace case:dialog-stub-select:matched','Owned job: active zero','PASS:owned renderer','Dialog stub:settings-verified=1','Dialog stub:restored=1:graceful-exit=1','Workspace case:dialog-stub-restore:matched','Owned job: active zero','PASS:owned renderer'];
  assert.equal(cycleSucceeded(lines), true);
  assert.equal(cycleSucceeded(lines.filter((_,i) => i!==2)), false);
  assert.equal(cycleSucceeded([...lines.slice(4),...lines.slice(0,4)]), false);
});
test('native dialog cycle requires both exits and exact saved/restored markers', () => {
  assert.equal(parseCase(['--case=dialog-native-cycle']), 'dialog-native-cycle');
  const lines=['Dialog native:select-saved=1:graceful-exit=1','Workspace case:dialog-native-select:matched','Owned job: active zero','PASS:owned renderer','Dialog native:settings-verified=1','Dialog native:restored=1:graceful-exit=1','Workspace case:dialog-native-restore:matched','Owned job: active zero','PASS:owned renderer'];
  assert.equal(cycleSucceeded(filterDiagnostics(lines.join('\n')),'native'),true);
  assert.equal(cycleSucceeded(lines.filter((_,i)=>i!==4),'native'),false);
  assert.equal(cycleSucceeded(lines,'stub'),false);
});
test('seeded native cycle requires its own select phase and both completed processes', () => {
  assert.equal(parseCase(['--case=dialog-native-seeded-cycle']), 'dialog-native-seeded-cycle');
  const lines=['Dialog native:select-saved=1:graceful-exit=1','Workspace case:dialog-native-seeded-select:matched','Owned job: active zero','PASS:owned renderer','Dialog native:settings-verified=1','Dialog native:restored=1:graceful-exit=1','Workspace case:dialog-native-restore:matched','Owned job: active zero','PASS:owned renderer'];
  assert.equal(cycleSucceeded(filterDiagnostics(lines.join('\n')),'native',true),true);
  assert.equal(cycleSucceeded(lines,'native'),false);
  assert.equal(cycleSucceeded(lines.filter((_,i)=>i!==7),'native',true),false);
  assert.equal(cycleSucceeded([...lines.slice(4),...lines.slice(0,4)],'native',true),false);
});
test('missing native cycle requires safe removal and the missing notification after first exit', () => {
  assert.equal(parseCase(['--case=dialog-native-missing-cycle']), 'dialog-native-missing-cycle');
  const lines=['Dialog native:select-saved=1:graceful-exit=1','Workspace case:dialog-native-seeded-select:matched','Owned job: active zero','PASS:owned renderer','Dialog native:settings-verified=1','Dialog native:empty-target-removed=1','Dialog native:missing-notified=1:graceful-exit=1','Workspace case:dialog-native-missing-restore:matched','Owned job: active zero','PASS:owned renderer'];
  assert.equal(cycleSucceeded(filterDiagnostics(lines.join('\n')),'native',true,true),true);
  for (let i=0;i<lines.length;i++) assert.equal(cycleSucceeded(lines.filter((_,j)=>j!==i),'native',true,true),false);
  assert.equal(cycleSucceeded(lines,'native',true),false);
});
test('mock terminal resize accepts fixed diagnostics only', () => {
  assert.equal(parseCase(['--case=mock-terminal-resize']), 'mock-terminal-resize');
  const line = 'Mock terminal resize:viewport-changed=1:child-size-changed=1:xterm-match=1:exit-event=1';
  assert.deepEqual(filterDiagnostics(`${line}\n${line} secret`), [line]);
});

test('mock prefix case accepts only its fixed diagnostics', () => {
  assert.equal(parseCase(['--case=mock-prefix']), 'mock-prefix');
  const line = 'Mock prefix:cwd-japanese-space=1:ready=1:reply=1:exit-event=1';
  assert.equal(isSafeDiagnostic(line), true);
  assert.equal(isSafeDiagnostic(line + ':secret'), false);
  assert.equal(isSafeDiagnostic('Workspace case:mock-prefix:matched'), true);
});
test('mock terminal case accepts fixed diagnostics only', () => {
  assert.equal(parseCase(['--case=mock-terminal']), 'mock-terminal');
  const line = 'Mock terminal:cwd-japanese-space=1:ready=1:reply=1:exit-event=1';
  assert.deepEqual(filterDiagnostics(`${line}\n${line} secret`), [line]);
  assert.deepEqual(filterDiagnostics('FAIL:mock terminal:other:0\nFAIL:mock terminal:other:0 secret'), ['FAIL:mock terminal:other:0']);
});
test('mock page case allows fixed diagnostics only', () => {
  assert.equal(parseCase(['--case=mock-pages']), 'mock-pages');
  const line = 'Mock pages:first=500:middle=500:last=1:diff=1:previous=1';
  assert.deepEqual(filterDiagnostics(`${line}\n${line} C:\\private`), [line]);
});
test('deleted file case accepts fixed output only', () => {
  assert.equal(parseCase(['--case=diversion-deleted']), 'diversion-deleted');
  const line = 'Deleted diff:selectable=1:text-diff=1:unverified-note=1';
  assert.deepEqual(filterDiagnostics(`${line}\n${line} C:\\private`), [line]);
});
test('clean Diversion case accepts only its fixed success evidence', () => {
  assert.equal(parseCase(['--case=diversion-clean']), 'diversion-clean');
  const lines = ['Diversion clean:detached=1:limited=1:list-empty=1:sentinels=1', 'Workspace case:diversion-clean:matched'];
  assert.deepEqual(filterDiagnostics([...lines, ...lines.map(line => `${line} C:\\private`), lines[0].replace('sentinels=1', 'sentinels=0')].join('\n')), lines);
});
test('Japanese file case accepts fixed output only', () => {
  assert.equal(parseCase(['--case=diversion-japanese']), 'diversion-japanese');
  const line = 'Diversion japanese:list=1:text-diff=1:binary-unsupported=1';
  assert.deepEqual(filterDiagnostics([line, `${line} C:\\private`, line.replace('binary-unsupported=1', 'merge-visible=1')].join('\n')), [line]);
});
test('Diversion authentication case accepts fixed output only', () => {
  assert.equal(parseCase(['--case=diversion-unauthenticated']), 'diversion-unauthenticated');
  const line = 'Diversion authentication:signin-required=1:results-empty=1:diagnostic-hidden=1';
  const matched = 'Workspace case:diversion-unauthenticated:matched';
  assert.deepEqual(filterDiagnostics([line, matched, `${line} private`, line.replace('results-empty=1', 'results-empty=0')].join('\n')), [line, matched]);
});
test('dedicated child workspace emits fixed diagnostics only', () => {
  assert.equal(parseCase(['--case=diversion-child']), 'diversion-child');
  const allowed = ['Diversion child:root-unconfirmed=1:clean-suppressed=1', 'Workspace case:diversion-child:matched'];
  assert.deepEqual(filterDiagnostics([...allowed, `${allowed[0]} C:\\private`].join('\n')), allowed);
});
test('isolated Codex case accepts fixed classifications only', () => {
  assert.equal(parseCase(['--case=codex-isolated']), 'codex-isolated');
  const lines = ['Owned status job: exit confirmed', 'Isolated Codex status:unauthenticated', 'Isolated Codex status:authenticated', 'Isolated Codex status:unknown', 'Isolated Codex status:probe-failed', 'Isolated Codex status:timeout-or-descendants-unconfirmed', 'Isolated Codex status:unrecognized', 'Codex status diagnostic:exit=one:stdout=empty:stderr-presence=nonempty:stderr=config-error', 'Codex status diagnostic:exit=other:stdout=nonempty:stderr-presence=nonempty:stderr=auth-check-error', 'Codex status diagnostic:exit=one:stdout=empty:stderr-presence=empty:stderr=other', 'Isolated Codex GUI:output=1:input-dispatched=1:exit-event=1', 'Workspace case:codex-isolated:matched'];
  assert.deepEqual(filterDiagnostics([...lines, 'Codex status diagnostic:exit=123:stdout=empty:stderr-presence=nonempty:stderr=other', 'Codex status diagnostic:exit=one:stdout=empty:stderr-presence=nonempty:stderr=config-error C:\\private', 'Codex status diagnostic:exit=one:stdout=empty:stderr-presence=empty:stderr=config-error', 'Isolated Codex status:unauthenticated C:\\private', 'Isolated Codex status:arbitrary-42', 'Isolated Codex GUI:secret'].join('\n')), lines);
});
test('supervisor diagnostics only allow exact fixed categories and numeric codes', () => {
  const allowed = ['Isolated profile retained.', 'PASS:owned renderer', 'FAIL:job exit unconfirmed', 'FAIL:owned pipe handshake:write:5', 'FAIL:owned target:parse:0', 'FAIL:renderer check:cdp:0', 'FAIL:setup:timeout:0', 'Owned process before-termination:running', 'Owned process after-termination:exited:7', 'Owned process after-termination:unavailable:6', 'Owned process before-termination:not-created', 'Owned job: active zero', 'Owned watchdog: exit unconfirmed', 'Dialog observed:root-win=1:dialog-win=1:uia-root=1:c-v=10:c-e=1:c-b=2:c-1148=1111:c-1001=0000:c-1=1111:c-2=0000:c-host=0000:c-a=00000000:c-b1=000000:c-b2=000000:c-w1=00000:c-w2=00000:c-names=0000000000000000:c-text=0:c-words=00000:c-text-limit=0:c-sys=0000000000:c-sys-available=0:c-cap=0:r-v=20:r-e=1:r-b=2:r-1148=1111:r-1001=0000:r-1=1111:r-2=0000:r-host=0000:r-a=00000000:r-b1=000000:r-b2=000000:r-w1=00000:r-w2=00000:r-names=0000000000000000:r-text=0:r-words=00000:r-text-limit=0:r-sys=0000000000:r-sys-available=0:r-cap=0:m-d=0000:m-r=0000:m-chain=0000:m-other=0000:m-incomplete=0:m-joint=0:m-popup=2:upper=0:pc-v=0:pc-e=0:pc-b=0:pc-1148=0000:pc-1001=0000:pc-1=0000:pc-2=0000:pc-host=0000:pc-a=00000000:pc-b1=000000:pc-b2=000000:pc-w1=00000:pc-w2=00000:pc-names=0000000000000000:pc-text=0:pc-words=00000:pc-text-limit=0:pc-sys=0000000000:pc-sys-available=0:pc-cap=1:pr-v=0:pr-e=0:pr-b=0:pr-1148=0000:pr-1001=0000:pr-1=0000:pr-2=0000:pr-host=0000:pr-a=00000000:pr-b1=000000:pr-b2=000000:pr-w1=00000:pr-w2=00000:pr-names=0000000000000000:pr-text=0:pr-words=00000:pr-text-limit=0:pr-sys=0000000000:pr-sys-available=0:pr-cap=1:counts-stable=1:samples=3', 'Workspace case:dialog-observe:matched', 'Owned stderr:present=1:install-dir-access=1:fatal=1:install-fatal-same-line=1:access-denied=1:state=complete', 'Owned stderr:present=0:install-dir-access=0:fatal=0:install-fatal-same-line=0:access-denied=0:state=unavailable', 'Owned stderr:present=1:install-dir-access=0:fatal=0:install-fatal-same-line=0:access-denied=1:state=incomplete', 'Owned stderr:unavailable', 'Owned termination:succeeded', 'Owned termination:failed:6', 'Owned termination:failure-recorded:6'];
  const rejected = ['Dialog observed:root-win=1:dialog-win=1:uia-root=1:c-v=10:c-e=1:c-b=2:c-1148=1111:c-1001=0000:c-1=1111:c-2=0000:c-host=0000:c-a=00000000:c-b1=000000:c-b2=000000:c-w1=00000:c-w2=00000:c-names=0000000000000000:c-text=0:c-words=00000:c-text-limit=0:c-sys=0000000000:c-sys-available=0:c-cap=0:r-v=20:r-e=1:r-b=2:r-1148=1111:r-1001=0000:r-1=1111:r-2=0000:r-host=0000:r-a=00000000:r-b1=000000:r-b2=000000:r-w1=00000:r-w2=00000:r-names=0000000000000000:r-text=0:r-words=00000:r-text-limit=0:r-sys=0000000000:r-sys-available=0:r-cap=0:m-d=0000:m-r=0000:m-chain=0000:m-other=0000:m-incomplete=0:m-joint=0:m-popup=2:upper=0:pc-v=0:pc-e=0:pc-b=0:pc-1148=0000:pc-1001=0000:pc-1=0000:pc-2=0000:pc-host=0000:pc-a=00000000:pc-b1=000000:pc-b2=000000:pc-w1=00000:pc-w2=00000:pc-names=0000000000000000:pc-text=0:pc-words=00000:pc-text-limit=0:pc-sys=0000000000:pc-sys-available=0:pc-cap=1:pr-v=0:pr-e=0:pr-b=0:pr-1148=0000:pr-1001=0000:pr-1=0000:pr-2=0000:pr-host=0000:pr-a=00000000:pr-b1=000000:pr-b2=000000:pr-w1=00000:pr-w2=00000:pr-names=0000000000000000:pr-text=0:pr-words=00000:pr-text-limit=0:pr-sys=0000000000:pr-sys-available=0:pr-cap=1:counts-stable=1:samples=3 C:\\secret', 'Isolated profile retained: C:\\secret', 'FAIL:owned pipe handshake:write:5 C:\\secret', 'FAIL:owned pipe handshake:secret:5', 'FAIL:secret:write:5', 'FAIL:setup:write:4294967296', 'Owned process after-termination:exited:4294967296', 'Owned process after-termination:exited:7 C:\\secret', 'Owned stderr:sandbox:complete C:\\secret', 'Owned stderr:secret:complete', 'Owned termination:failed:6 C:\\secret', 'Owned termination:failed:4294967296', 'Owned job: active zero secret', 'PASS:owned renderer secret'];
  assert.deepEqual(filterDiagnostics([...allowed, ...rejected].join('\r\n')), allowed);
});
test('cleanup diagnostics permit only bounded fixed data', () => {
  const allowed=['Owned cleanup first:job=active-2:process=running','Owned cleanup last:job=error-5:process=signaled','Owned cleanup last:job=active-0:process=error-6'];
  const rejected=['Owned cleanup first:job=active-4294967296:process=running','Owned cleanup last:job=error-5:process=signaled secret','Owned cleanup last:job=active-0:process=error-4294967296'];
  assert.deepEqual(filterDiagnostics([...allowed,...rejected].join('\n')),allowed);
});
