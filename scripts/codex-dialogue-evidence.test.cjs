'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { Session } = require('node:inspector/promises');
const path = require('node:path');
const vm = require('node:vm');
const { Terminal } = require('../app/node_modules/@xterm/xterm');
const { dialoguePrompt } = require('./codex-dialogue-evidence.cjs');

const source = readFileSync(require.resolve('./codex-dialogue-evidence.cjs'), 'utf8');
const marker = 'ORCAVER' + 'AB'.repeat(12);
const legacyMarker = 'ORCAVER-READONLY-7429';
const workspace = 'X:\\private';
const sessionId = 17;
const styled = marker.slice(0, 12) + '\x1b[31m' + marker.slice(12) + '\x1b[0m';
const title = '\x1b]0;' + marker + '\x07';
const restricted = '\x1b[2J\x1b[HFolder access\r\n› 1. Open restricted';
const reopened = '\x1b[2J\x1b[HFolder access\r\n› 1. Trust and continue';
const editor = '\x1b[2J\x1b[HReady';
const report = '\x1b[0n';
const tick = () => new Promise(resolve => setImmediate(resolve));

function pressEnter(terminal, overrides = {}) {
  terminal._core._keyDown({ type: 'keydown', key: 'Enter', keyCode: 13, isTrusted: true,
    getModifierState: () => false, preventDefault() {}, stopPropagation() {}, ...overrides });
}

function testElement() {
  return {
    disabled: true, textContent: '', dataset: {},
    append(...children) { (this.children ??= []).push(...children); },
    addEventListener(type, fn, capture) { this[capture ? 'captureClick' : 'click'] = fn; },
    remove() { this.removed = true; },
  };
}

function setupTerminal(terminal, element) {
  terminal._core.element = element;
  terminal._core.textarea = { value: '' };
  terminal._core._compositionHelper = { keydown: () => true };
  terminal.focus = () => {};
}

function injectProbe(context, issue8, resize) {
  context.argumentsForProbe = [workspace, marker, issue8, resize];
  assert.equal(vm.runInContext('(()=>{const module={exports:{}};\n' + source +
    '\nreturn module.exports.installDialogueEvidence(...argumentsForProbe);})()', context), true);
  return context.__ownedDialogue;
}

function fixture({ issue8 = false, resize = false, onData } = {}) {
  const element = { remove() {}, classList: { remove() {} } };
  const nodes = {
    '#terminal-start': { disabled: false, addEventListener(type, fn) { this.click = fn; } },
    '#selected': { textContent: workspace },
    '#terminal-screen': { contains: node => node === element, before(panel) { this.panel = panel; } },
    '#terminal-stop': { disabled: true },
    '#terminal-acknowledge': { disabled: true },
  };
  const terminal = new Terminal({ cols: 80, rows: 24 });
  setupTerminal(terminal, element);
  let probe;
  if (onData || issue8) terminal.onData(data => {
    onData?.(data);
    if (issue8) probe.onEnqueue(sessionId, data);
  });
  const document = {
    querySelector: selector => nodes[selector],
    createElement: testElement,
  };
  const copied = [];
  const navigator = { clipboard: { async writeText(text) { copied.push(text); } } };
  const context = vm.createContext({ document, navigator });
  probe = injectProbe(context, issue8, resize);
  const prompt = dialoguePrompt(marker, issue8);
  return {
    context, probe, terminal, nodes, prompt, copied,
    start(isTrusted = true) {
      nodes['#terminal-start'].click({ isTrusted, preventDefault() {}, stopImmediatePropagation() {} });
      if (issue8) probe.onSessionStart(terminal, sessionId);
      nodes['#terminal-stop'].disabled = false;
    },
    arm(isTrusted = true) {
      assert.equal(probe.showPrompt(), true);
      const panel = nodes['#terminal-screen'].panel;
      assert.equal(panel.children[1].textContent, prompt);
      panel.children[0].click?.({ isTrusted });
    },
    output(data, id = sessionId, screen = terminal) {
      probe.onEvent(screen, { id, type: 'data', payload: data });
      screen.write(data);
    },
    async parse({ renderFrame = true } = {}) {
      await new Promise(resolve => terminal.write('', resolve));
      if (renderFrame) this.render();
    },
    render() { terminal._core._onRender.fire({ start: 0, end: terminal.rows - 1 }); },
    input(data) { terminal.input(data); },
    pressEnter(overrides) { pressEnter(terminal, overrides); },
    ack(data, ok = true, id = sessionId) {
      if (issue8) assert.equal(probe.beforeWrite(id, data), true);
      probe.writeResult(id, data, ok);
    },
    submit() {
      terminal.input(prompt);
      this.ack(prompt);
      terminal.input('\r');
      this.ack('\r');
    },
    exit() {
      probe.onEvent(terminal, { id: sessionId, type: 'exit', payload: { exitCode: 0 } });
      nodes['#terminal-stop'].disabled = true;
      nodes['#terminal-acknowledge'].disabled = false;
    },
  };
}

function ready(options) {
  const run = fixture(options);
  run.start();
  run.output('ready');
  return run;
}

test('the legacy fixed reply before any input would pass the former matcher', async () => {
  const run = ready();
  assert.match(legacyMarker, /\bORCAVER-READONLY-7429\b/);
  run.output(legacyMarker);
  await run.parse();
  assert.equal(run.probe.state(), 'waiting');
  assert.equal(run.context.__ownedManualArmExit(), false);
  run.arm();
  run.submit();
  run.output(legacyMarker);
  await run.parse();
  assert.equal(run.probe.state(), 'submitted');
});

test('rejects a pre-submit marker even if xterm parses it later', async () => {
  for (const beforeAck of [false, true]) {
    const run = ready();
    run.arm();
    if (beforeAck) {
      run.input(run.prompt);
      run.ack(run.prompt);
      run.input('\r');
    }
    run.output(marker);
    if (beforeAck) run.ack('\r');
    await run.parse();
    assert.equal(run.probe.state(), 'stale');
  }
});

test('requires ordered xterm input, a separate Enter, and same-session accepted writes', () => {
  const run = ready();
  run.arm();
  run.input('\x1b[200~' + run.prompt + '\x1b[201~');
  run.ack('\x1b[200~' + run.prompt + '\x1b[201~');
  assert.equal(run.probe.state(), 'waiting');
  run.input('\r');
  assert.equal(run.probe.state(), 'waiting');
  run.ack('\r');
  assert.equal(run.probe.state(), 'submitted');
  assert.equal(run.nodes['#terminal-screen'].panel.removed, true);

  for (const invalid of [
    f => f.ack(f.prompt),
    f => { f.input(f.prompt); f.ack(f.prompt, false); },
    f => { f.input(f.prompt); f.ack('\r'); },
    f => f.input(f.prompt + '\r'),
    f => f.input('\r'),
    f => { f.input(f.prompt); f.ack(f.prompt, true, sessionId + 1); },
  ]) {
    const rejected = ready();
    rejected.arm();
    invalid(rejected);
    assert.equal(rejected.probe.state(), 'rejected');
  }
});

test('Ctrl+J / LF cannot submit even with an accepted write and a fresh painted reply', async () => {
  const run = ready();
  run.arm();
  run.input(run.prompt);
  run.ack(run.prompt);
  run.input('\n');
  run.ack('\n');
  run.output(styled);
  await run.parse();
  assert.equal(run.probe.state(), 'rejected');
  assert.equal(run.probe.replyFailure(), 'input-mismatch');
});

test('reports fixed classifications for failures before the prompt', () => {
  const startupInput = ready();
  startupInput.input('\x1b[unexpected');
  assert.equal(startupInput.probe.state(), 'rejected');
  assert.equal(startupInput.probe.replyFailure(), 'unarmed-escape');

  const earlyExit = ready();
  earlyExit.probe.onEvent(earlyExit.terminal, { id: sessionId, type: 'exit', payload: { exitCode: 7 } });
  assert.equal(earlyExit.probe.state(), 'exited');
  assert.equal(earlyExit.probe.replyFailure(), 'exit-nonzero');
});

test('xterm startup reports stay outside the user input evidence', async () => {
  const run = ready();
  const received = [];
  run.terminal.onData(data => received.push(data));
  run.output('\x1bP$qm\x1b\\\x1b[?1003h\x1b[?1006h');
  await run.parse();
  assert.deepEqual(received, ['\x1bP1$r0m\x1b\\']);
  run.ack(received[0]);
  assert.equal(run.terminal._core.coreMouseService.triggerMouseEvent({
    col: 2, row: 1, x: 0, y: 0, button: 3, action: 32,
  }), true);
  assert.equal(received[1], '\x1b[<35;3;2M');
  run.ack(received[1]);
  assert.equal(run.probe.state(), 'waiting');

  run.arm();
  run.input(run.prompt);
  run.terminal.input('\r', false);
  run.ack(run.prompt);
  run.ack('\r');
  assert.equal(run.probe.state(), 'waiting');
  run.input('\r');
  run.ack('\r');
  run.output(marker);
  await run.parse();
  assert.equal(run.probe.state(), 'replied');
});

test('echo, unrelated writes and markers spanning the submission boundary cannot pass', async () => {
  const received = [];
  const run = ready({ issue8: true, onData: data => received.push(data) });
  assert.match(run.prompt, /Append only ORCAVER-MVP-20261128 and a final LF in place to __codex_issue6_baseline_20000101_000002\/before.txt/);
  assert.equal(run.prompt.includes(marker), false);
  assert.throws(() => dialoguePrompt('not a marker', true));
  run.output('\x1b[2J\x1b[HFolder access\r\n› 1. Trust and continue');
  await run.parse();
  assert.equal(run.probe.armRestrictedOpen(), false);
  assert.equal(run.probe.showPrompt(), false);
  run.output('\x1b[2J\x1b[HFolder access\r\n› 1. Open restricted');
  await run.parse();
  assert.equal(run.probe.armRestrictedOpen(), true);
  run.pressEnter();
  run.ack('\r');
  assert.equal(run.probe.restrictedOpenAccepted(), true);
  assert.equal(run.probe.showPrompt(), false);
  run.output('\x1b[2J\x1b[HFolder access\r\n› 1. Trust and continue');
  await run.parse();
  assert.equal(run.probe.showPrompt(), false);
  run.output('\x1b[2J\x1b[H2. Trust and continue');
  await run.parse();
  assert.equal(run.probe.showPrompt(), false);
  run.output('\x1b[2J\x1b[HReady');
  await run.parse();
  run.output('\x1b[2J\x1b[HFolder access\r\n› 1. Trust and continue');
  assert.equal(run.probe.showPrompt(), false);
  run.output('\x1b[2J\x1b[HReady');
  await run.parse();
  run.arm();
  const panel = run.nodes['#terminal-screen'].panel;
  assert.equal(panel.open, true);
  await panel.children[2].click({ isTrusted: true });
  assert.deepEqual(run.copied, [run.prompt]);
  assert.equal(run.probe.state(), 'waiting');
  run.output(marker.slice(0, 12));
  await run.parse();
  run.terminal.paste(run.prompt);
  run.ack(run.prompt);
  run.pressEnter();
  run.ack('\r');
  run.output(marker.slice(12));
  run.output(run.prompt);
  run.terminal.write(marker);
  await run.parse();
  assert.equal(run.probe.state(), 'submitted');
  run.output(marker.slice(0, 12));
  run.output(marker.slice(12));
  assert.equal(run.probe.state(), 'submitted');
  await run.parse();
  assert.equal(run.probe.state(), 'replied');

  assert.equal(run.context.__ownedManualArmExit(), true);
  run.terminal.paste('/exit');
  run.ack('/exit');
  run.pressEnter();
  run.ack('\r');
  run.exit();
  assert.equal(run.probe.exitObserved(), true);
  assert.deepEqual(received, ['\r', run.prompt, '\r', '/exit', '\r']);
});

test('Issue 8 blocks input after session start and before the first PTY event', () => {
  for (const input of [run => run.terminal.paste('\n'), run => run.pressEnter()]) {
    const received = [];
    const run = fixture({ issue8: true, onData: data => received.push(data) });
    run.start();
    input(run);
    assert.deepEqual(received, []);
    assert.equal(run.probe.replyFailure(), 'restricted-input-mismatch');
  }
});

test('Issue 8 checks the first PTY event against the session returned by start', () => {
  const run = fixture({ issue8: true });
  run.start();
  run.output('ready', sessionId + 1);
  assert.equal(run.probe.replyFailure(), 'event-session');
});

test('Issue 8 blocks unsafe folder confirmation before the existing input listener', async () => {
  for (const [mode, failure, expected] of [
    ['unarmed', 'restricted-input-mismatch', []],
    ['changed', 'restricted-selection-changed', []],
    ['queued change', 'restricted-selection-changed', []],
    ['pasted newline', 'restricted-input-mismatch', []],
    ['synthetic Enter', 'restricted-input-mismatch', []],
    ['other key', 'restricted-input-mismatch', []],
    ['repeated', 'restricted-input-mismatch', ['\r']],
    ['reopened', 'restricted-selection-changed', ['\r']],
    ['queued reopen', 'restricted-selection-changed', ['\r']],
  ]) {
    const received = [];
    const run = fixture({ issue8: true, onData: data => received.push(data) });
    run.start();
    run.output('\x1b[2J\x1b[HFolder access\r\n› 1. Open restricted');
    await run.parse();
    if (mode !== 'unarmed') assert.equal(run.probe.armRestrictedOpen(), true);
    const reopened = mode === 'reopened' || mode === 'queued reopen';
    if (mode === 'repeated' || reopened) run.pressEnter();
    if (reopened) {
      run.ack('\r');
      run.output('\x1b[2J\x1b[HReady');
      await run.parse();
      run.arm();
    }
    if (mode === 'changed' || mode === 'queued change' || reopened) {
      run.output('\x1b[2J\x1b[HFolder access\r\n› 1. Trust and continue');
      if (mode === 'queued reopen') {
        assert.equal(run.terminal.buffer.active.getLine(0).translateToString(true), 'Ready');
      } else if (mode !== 'queued change') await run.parse();
    }
    if (mode === 'other key') run.input('\x1b[B');
    else if (mode === 'pasted newline' || mode === 'queued reopen') run.terminal.paste('\n');
    else if (mode === 'synthetic Enter') run.pressEnter({ isTrusted: false });
    else run.pressEnter();
    assert.deepEqual(received, expected, mode);
    assert.equal(run.probe.replyFailure(), failure, mode);
  }
});

let rendererFixtureId = 0;

async function rendererFixture(t) {
  const renderer = readFileSync(path.join(__dirname, '../app/dist/renderer.js'), 'utf8');
  const launcher = readFileSync(path.join(__dirname, 'electron-job-smoke.ps1'), 'utf8');
  const anchors = [
    ['if (!accepted) {', launcher.match(/string writeProbe="([^"]+)";/)[1]],
    ["if (event.type === 'data' && typeof event.payload === 'string')", launcher.match(/string eventProbe="([^"]+)";/)[1]],
    ...Array.from(launcher.matchAll(/anchors\.Add\(new\[\]\{"([^"]+)","([^"]+)"\}\)/g), match => match.slice(1)),
  ];
  assert.equal(anchors.length, 5);
  const nodes = Object.fromEntries(['#status', '#selected', '#select', '#terminal-start',
    '#terminal-stop', '#terminal-acknowledge', '#terminal-status', '#terminal-screen'].map(id => [id, testElement()]));
  const element = { remove() {}, classList: { remove() {} } };
  nodes['#terminal-screen'].contains = node => node === element;
  nodes['#terminal-screen'].before = () => {};
  const writes = [], received = [];
  let terminal, onEvent, holdReport = false, releaseReport;
  class RendererTerminal extends Terminal {
    constructor(options) { super(options); terminal = this; }
    loadAddon() {}
    open() { setupTerminal(this, element); }
  }
  const context = vm.createContext({
    document: { querySelector: id => nodes[id], createElement: testElement },
    Terminal: RendererTerminal, FitAddon: { FitAddon: class { fit() {} } },
    window: {
      addEventListener() {},
      workspace: { load: async () => ({ status: 'valid', path: workspace }) },
      terminal: {
        onEvent(callback) { onEvent = callback; },
        start: async () => ({ ok: true, id: sessionId }),
        activate: async () => true,
        async write(id, data) {
          writes.push([id, data]);
          if (data === report && holdReport) {
            holdReport = false;
            return new Promise(resolve => { releaseReport = resolve; });
          }
          return true;
        },
      },
    },
  });

  const debug = new Session();
  debug.connect();
  t.after(() => debug.disconnect());
  await debug.post('Debugger.enable');
  const url = `fixture://renderer-${++rendererFixtureId}.js`;
  new vm.Script(renderer, { filename: url }).runInContext(context);
  await tick();
  terminal.onData(data => received.push(data));
  const lines = renderer.split(/\r?\n/);
  for (const [anchor, observation] of anchors) {
    const lineNumber = lines.findIndex(line => line.trim() === anchor);
    assert.ok(lineNumber >= 0 && lineNumber === lines.findLastIndex(line => line.trim() === anchor), anchor);
    const { locations } = await debug.post('Debugger.setBreakpointByUrl', { url, lineNumber, condition: `(${observation},false)` });
    assert.equal(locations.length, 1, anchor);
    assert.equal(locations[0].lineNumber, lineNumber, anchor);
  }
  const probe = injectProbe(context, true, false);
  const start = nodes['#terminal-start'];
  start.captureClick({ isTrusted: true, preventDefault() {}, stopImmediatePropagation() {} });
  await start.click();

  async function paint(data) {
    onEvent({ type: 'data', id: sessionId, payload: data });
    await new Promise(resolve => terminal.write('', resolve));
    terminal._core._onRender.fire({ start: 0, end: terminal.rows - 1 });
  }

  return {
    context, terminal, probe, writes, received, paint,
    prompt: dialoguePrompt(marker, true),
    enter() { pressEnter(terminal); },
    async delayReport() {
      holdReport = true;
      await paint('\x1b[5n');
      assert.deepEqual(writes.at(-1), [sessionId, report]);
      assert.equal(typeof releaseReport, 'function');
      return async () => {
        releaseReport(true);
        releaseReport = undefined;
        await tick();
      };
    },
    exit() { onEvent({ type: 'exit', id: sessionId, payload: { exitCode: 0 } }); },
    inputStopped: () => nodes['#terminal-status'].textContent.includes('未送信の入力を破棄'),
  };
}

test('Issue 8 stops queued confirmation, prompt and exit input before the renderer writes it', async t => {
  for (const phase of ['confirmation', 'prompt', 'exit']) {
    await t.test(phase, async subtest => {
      const run = await rendererFixture(subtest);
      await run.paint(restricted);
      assert.equal(run.probe.armRestrictedOpen(), true);
      if (phase !== 'confirmation') {
        run.enter();
        await tick();
        assert.equal(run.probe.restrictedOpenAccepted(), true);
        await run.paint(editor);
        assert.equal(run.probe.showPrompt(), true);
      }
      if (phase === 'exit') {
        run.terminal.paste(run.prompt);
        run.enter();
        await tick();
        await run.paint(marker);
        assert.equal(run.context.__ownedManualArmExit(), true);
      }

      const resume = await run.delayReport();
      const before = run.writes.slice();
      const data = phase === 'confirmation' ? '\r' : phase === 'prompt' ? run.prompt : '/exit';
      if (phase === 'confirmation') run.enter();
      else run.terminal.paste(data);
      assert.equal(run.received.at(-1), data);
      assert.deepEqual(run.writes, before);

      if (phase === 'exit') {
        let parsing, finishParsing;
        const started = new Promise(resolve => { parsing = resolve; });
        const continueParsing = new Promise(resolve => { finishParsing = resolve; });
        const parser = run.terminal.parser.registerOscHandler(123, () => { parsing(); return continueParsing; });
        const painted = run.paint('\x1b]123;hold\x07' + reopened);
        try {
          await started;
          await resume();
          assert.deepEqual(run.writes, before);
        } finally {
          finishParsing(true);
          await painted;
          parser.dispose();
        }
      } else {
        await run.paint(reopened);
        await resume();
        assert.deepEqual(run.writes, before);
      }
      assert.equal(run.probe.replyFailure(), 'restricted-selection-changed');
      assert.equal(run.inputStopped(), true);
    });
  }
});

test('Issue 8 forwards ordered queued input when the permitted screen stays current', async t => {
  const run = await rendererFixture(t);
  await run.paint(restricted);
  assert.equal(run.probe.armRestrictedOpen(), true);
  const confirm = await run.delayReport();
  run.enter();
  await confirm();
  assert.equal(run.probe.restrictedOpenAccepted(), true);

  await run.paint(editor);
  assert.equal(run.probe.showPrompt(), true);
  const submit = await run.delayReport();
  run.terminal.paste(run.prompt);
  run.enter();
  await submit();
  assert.equal(run.probe.state(), 'submitted');
  await run.paint(marker);
  assert.equal(run.context.__ownedManualArmExit(), true);

  const exit = await run.delayReport();
  run.terminal.paste('/exit');
  run.enter();
  await exit();
  run.exit();
  assert.equal(run.probe.exitObserved(), true);
  assert.deepEqual(run.writes, [report, '\r', report, run.prompt, '\r', report, '/exit', '\r'].map(data => [sessionId, data]));
});

test('pre-submit SGR painting plus post-submit OSC title does not pass in xterm 6', async () => {
  const run = ready();
  run.arm();
  run.output('\r\n' + styled);
  await run.parse();
  assert.equal(run.terminal.buffer.active.getLine(1).translateToString(true), marker);
  assert.equal(run.probe.state(), 'stale');
  run.submit();
  let titleReceived = false;
  run.terminal.onTitleChange(value => { titleReceived = value === marker; });
  run.output(title);
  run.output('\r\n' + styled);
  await run.parse();
  assert.equal(titleReceived, true);
  assert.equal(run.probe.state(), 'stale');
});

test('split controls, concealed glyphs, disjoint cells and erased paint cannot pass', async () => {
  const run = ready();
  run.arm();
  run.output('\x1b]0;');
  run.submit();
  run.output(marker + '\x07');
  run.output('\x1b]0;' + marker.slice(0, 12));
  run.output(marker.slice(12) + '\x1b');
  run.output('\\');
  run.output('\r\n\x1b[8m' + marker + '\x1b[0m');
  run.output('\r\n' + marker.slice(0, 12) + '\x1b[5C' + marker.slice(12));
  run.output('\r\n' + marker + '\r\x1b[2K');
  await run.parse();
  assert.equal(run.probe.state(), 'submitted');
  run.output('\r\n' + styled.slice(0, 14));
  run.output(styled.slice(14));
  await run.parse();
  assert.equal(run.probe.state(), 'replied');
});

test('same rendered foreground and background cannot count as a reply', async () => {
  const run = ready();
  const ansi = [];
  ansi[1] = { rgba: 0x123456ff };
  ansi[9] = { rgba: 0xabcdefff };
  run.terminal._core._themeService = {
    colors: { foreground: { rgba: 0xffffffff }, background: { rgba: 0x000000ff }, ansi },
  };
  run.arm();
  run.submit();
  for (const [description, sgr] of [
    ['equal ANSI colors', '31;41'],
    ['equal indices with different palette modes', '38;5;1;41'],
    ['RGB matching the palette', '38;2;18;52;86;41'],
    ['RGB matching the background default', '38;2;0;0;0'],
    ['inverse bold foreground matching the background', '7;1;38;5;9;41'],
  ]) {
    run.output(`\r\n\x1b[${sgr}m${marker}\x1b[0m`);
    await run.parse();
    assert.equal(run.probe.state(), 'submitted', description);
  }
  run.output('\r\n\x1b[1;31;41m' + marker + '\x1b[0m');
  await run.parse();
  assert.equal(run.probe.state(), 'replied', 'bold foreground uses a distinct bright color');
});

test('a reply must survive until xterm renders it', async () => {
  const run = ready();
  run.arm();
  run.submit();
  run.output('\r\n' + marker);
  run.output('\r\x1b[2K');
  await run.parse();
  assert.equal(run.probe.state(), 'submitted', 'a later chunk erased the marker before rendering');

  run.output('\r\n' + marker);
  await run.parse({ renderFrame: false });
  assert.equal(run.probe.state(), 'submitted', 'parsing the marker does not render it');
  run.render();
  assert.equal(run.probe.state(), 'replied');
});

test('right-edge clipping cannot reuse old cells, and fresh autowrapped paint can pass', async () => {
  const run = ready();
  run.arm();
  run.output('\r\n\x1b[50G' + marker.slice(0, -1));
  run.submit();
  run.output('\x1b[?7l' + marker + '\x1b[?7h');
  await run.parse();
  assert.ok(run.terminal.buffer.active.getLine(1).translateToString(true).endsWith(marker));
  assert.equal(run.probe.state(), 'submitted');
  run.output('\r\n\x1b[75G' + styled);
  await run.parse();
  assert.equal(run.terminal.buffer.active.getLine(3).isWrapped, true);
  assert.equal(run.probe.state(), 'replied');
});

test('wrong session, workspace, terminal or controls reject live success', async () => {
  for (const invalidate of [
    f => f.output(marker, sessionId + 1),
    f => { f.nodes['#selected'].textContent = 'another workspace'; },
    f => { f.terminal._core.element = {}; },
    f => { f.nodes['#terminal-stop'].disabled = true; },
    f => { f.nodes['#terminal-acknowledge'].disabled = false; },
  ]) {
    const run = ready();
    run.arm();
    run.submit();
    run.output(marker);
    invalidate(run);
    await run.parse();
    assert.notEqual(run.probe.state(), 'replied');
    assert.equal(run.context.__ownedManualArmExit(), false);
  }

  const run = fixture();
  run.start(false);
  run.output(marker);
  assert.equal(run.probe.showPrompt(), false);
});

test('early exit invalidates a reply and cannot pass with an unaccepted /exit', async () => {
  for (const exitDuring of ['before reply', 'before parse', 'before exit write']) {
    const run = ready();
    run.arm();
    run.submit();
    if (exitDuring !== 'before reply') run.output(marker);
    if (exitDuring === 'before exit write') {
      await run.parse();
      assert.equal(run.context.__ownedManualArmExit(), true);
      run.input('/exit\r');
    }
    run.exit();
    if (exitDuring === 'before exit write') run.ack('/exit\r');
    await run.parse();
    assert.equal(run.probe.state(), 'exited');
    assert.equal(run.probe.exitObserved(), false);
    assert.equal(run.context.__ownedManualExitInput(), false);
  }
});

test('same live xterm supplies the current resize snapshot and accepts ordered /exit', async () => {
  const run = ready({ resize: true });
  assert.equal(run.context.__ownedManualCells(), null);
  run.arm();
  const panel = run.nodes['#terminal-screen'].panel;
  assert.equal(panel.open, true);
  await panel.children[2].click({ isTrusted: false });
  assert.deepEqual(run.copied, []);
  await panel.children[2].click({ isTrusted: true });
  assert.deepEqual(run.copied, [run.prompt]);
  assert.equal(run.probe.state(), 'waiting');
  run.submit();
  run.output(marker);
  await run.parse();
  assert.equal(run.context.__ownedManualCells(), '80x24@1');
  run.terminal.resize(113, 39);
  assert.equal(run.context.__ownedManualArmExit('80x24@1'), false);
  assert.equal(run.context.__ownedManualArmExit('113x39@2'), true);
  assert.equal(run.context.__ownedManualCells(), null);
  for (const part of ['/ex', 'it', '\r']) {
    run.input(part);
    assert.equal(run.context.__ownedManualExitInput(), false);
    run.ack(part);
  }
  assert.equal(run.context.__ownedManualExitInput(), true);
  run.exit();
  assert.equal(run.probe.exitObserved(), true);
});
