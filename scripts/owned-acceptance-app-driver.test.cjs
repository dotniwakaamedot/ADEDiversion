'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const vm = require('node:vm');
const { pathToFileURL } = require('node:url');
const { installOwnedAcceptanceAppDriver } = require('./owned-acceptance-app-driver.cjs');

const marker = 'ORCAVER0123456789ABCDEF01234567';
const realApp = 'D:\\Fixtures\\OrcaverDiversion\\app';
const realBase = 'C:\\Users\\TestUser\\AppData\\Local\\OrcaverDiversion-Acceptance-00000000000000000000000000000001';
const mockApp = 'C:\\Orca Worktrees\\acceptance child\\app';
const profileName = 'electron-job-0123456789abcdef0123456789abcdef';
const mockCase = 'mock-dialogue-evidence', issue8Case = 'codex-issue8-authenticated-manual', manualCase = 'codex-authenticated-manual';
const readyRows = ['ORCAVER-READONLY-7429', 'MOCK_DIALOGUE_READY'];
function generate(token, issue8) {
  const reply = 'Reply using only the uppercase letters and digits formed by joining these characters without spaces: ' + [...token].join(' ') + '.';
  return issue8 ? 'Append then reply: ' + reply : reply + ' Do not use tools or run commands.';
}

function renderer(caseName = mockCase, overrides = {}, promptFactory = generate) {
  const mock = caseName === mockCase, issue8 = caseName === issue8Case;
  const app = overrides.app ?? (mock ? mockApp : realApp);
  const url = pathToFileURL(app + '\\dist\\index.html', { windows: true }).href;
  const config = { caseName, app, profile: (mock ? app + '\\test-results' : realBase) + '\\' + profileName, url, ...overrides };
  const workspace = (mock ? config.profile : realBase) + '\\日本語 作業領域';
  const fixedPrompt = promptFactory(marker, issue8);
  const location = { href: url }, nodes = new Map(), handlers = new Map(), actions = [], inputWrites = [];
  let hit, modal = false, closed = 0, exitWaiting = false, delay;
  const document = {
    readyState: 'complete', activeElement: null, hasFocus: () => !mock,
    querySelector: () => modal ? {} : null,
    querySelectorAll: selector => nodes.get(selector) ?? [],
    elementFromPoint: () => hit,
  };
  function node(selector, textContent = '') {
    const element = {
      selector, textContent, disabled: false,
      contains: candidate => candidate === element,
      scrollIntoView: () => { hit = element; },
      getBoundingClientRect: () => ({ left: 10, width: 50, top: 20, height: 10 }),
    };
    nodes.set(selector, [element]);
    return element;
  }
  const lookup = selector => nodes.get(selector)?.[0];
  const selected = node('#selected', issue8 ? '未選択' : workspace);
  const container = node('#terminal-screen');
  const select = node('#select'), refresh = node('#refresh');
  const start = node('#terminal-start');
  node('#terminal-status', 'Codex を実行中です。');
  const input = node('#terminal-screen .xterm-helper-textarea');
  const element = { contains: candidate => candidate === input };
  container.contains = candidate => candidate === element;

  let lines = [], state = 'waiting', live = true, exitObserved = false;
  const paints = [];
  const buffer = {
    type: 'normal', baseY: 0, viewportY: 0, cursorX: 0, cursorY: 0,
    getLine(index) {
      const line = lines[index - buffer.baseY] ?? '';
      return { isWrapped: !!line.wrapped, translateToString: () => line.text ?? line };
    },
  };
  const screen = {
    element, rows: 14, cols: 40, buffer: { active: buffer },
    write: (_data, callback) => { paints.push(callback); },
    focus: () => { document.activeElement = input; },
    paste: text => { inputWrites.push(text); },
    input: (text, wasUserInput) => { assert.equal(wasUserInput, true); inputWrites.push(text); },
  };
  const observer = {
    live: () => live, state: () => state, exitObserved: () => exitObserved,
    showPrompt() {
      if (lookup('#owned-dialogue-prompt summary')) return false;
      node('#owned-dialogue-prompt summary');
      node('#owned-dialogue-prompt p', fixedPrompt);
      return true;
    },
  };
  const window = {
    close: () => { closed++; },
    addEventListener(type, listener, capture) {
      assert.equal(capture, true);
      handlers.set(type, listener);
    },
  };
  window.top = window;
  const context = vm.createContext({ window, location, document, URL, config, marker, promptFactory,
    setTimeout: callback => { delay = callback; },
    __ownedDialogue: observer,
    __ownedManualArmExit: () => { exitWaiting = true; return true; },
    __ownedManualExitWaiting: () => exitWaiting,
  });
  const installed = vm.runInContext('(' + installOwnedAcceptanceAppDriver + ')(config, marker, promptFactory)', context);
  const driver = context.__ownedAcceptanceApp;

  function fire(type, fields, effect) {
    const event = { type, isTrusted: true, preventDefault() { this.cancelled = true; }, stopImmediatePropagation() {}, ...fields };
    handlers.get(type)(event);
    if (!event.cancelled) effect?.();
    return !event.cancelled;
  }
  function mouse(type, ticket, target = hit) {
    return fire(type, { target, button: 0, clientX: ticket.x, clientY: ticket.y }, () => {
      if (type !== 'click') return;
      actions.push(target.selector);
      if (target.selector === '#owned-dialogue-prompt summary') {
        node('#owned-dialogue-prompt[open]');
        nodes.set('#owned-dialogue-prompt[open] p', [lookup('#owned-dialogue-prompt p')]);
        screen.focus();
      }
    });
  }
  return { installed, driver, fixedPrompt, workspace, location, selected, select, refresh, start, document,
    screen, observer, context, actions, inputWrites, mouse, node, lookup,
    modal(value) { modal = value; }, state(value) { state = value; }, live(value) { live = value; },
    exitObserved(value) { exitObserved = value; }, closed: () => closed, tick: () => delay(),
    data(id = 7, active = screen) {
      driver.onTerminalEvent(active, { id, type: 'data' });
      active.write('private PTY output');
    },
    draw(content = [...readyRows, ''], { x = 0, y = content.length - 1 } = {}) {
      lines = content;
      Object.assign(buffer, { cursorX: x, cursorY: y });
      paints.shift()?.();
    },
    click(action) {
      const ticket = driver.prepareClick(action);
      assert.ok(ticket);
      for (const type of ['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'click']) assert.equal(mouse(type, ticket), true);
      assert.equal(driver.takeDelivery(ticket.token), true);
      assert.equal(driver.takeDelivery(ticket.token), false);
    },
    enter(fields = {}) {
      return fire('keydown', { key: 'Enter', code: 'Enter', target: input, ...fields }, () => inputWrites.push('\r'));
    },
  };
}

function startReady(f) {
  f.click('start');
  f.data();
  assert.equal(f.driver.readiness(), 'waiting');
  f.draw();
  assert.equal(f.driver.readiness(), 'ready');
}

function enterPrompt(f) {
  startReady(f);
  f.click('prompt');
  assert.equal(f.driver.deliverInput(f.driver.prepareInput('paste')), true);
}

function wrap(text, cols, soft) {
  return Array.from({ length: Math.ceil(text.length / cols) }, (_, index) =>
    ({ text: text.slice(index * cols, (index + 1) * cols), wrapped: soft && index > 0 }));
}

test('binds the fixed real profile and the isolated mock checkout, rejecting mixed or malformed identities', () => {
  assert.equal(renderer().installed, true);
  assert.equal(renderer(issue8Case).installed, true);
  assert.equal(renderer(manualCase).installed, true);
  for (const f of [
    renderer(mockCase, { app: realApp }),
    renderer(mockCase, { app: 'C:\\child\\..\\app' }),
    renderer(mockCase, { profile: realBase + '\\' + profileName }),
    renderer(mockCase, { profile: mockApp + '\\test-results\\' + profileName + '\\extra' }),
    renderer(mockCase, { url: 'file:///C:/other/app/dist/index.html' }),
    renderer(mockCase, {}, () => marker + '\r'),
    renderer(issue8Case, { app: mockApp }),
    renderer('mock-dialogue-evidence-stale'),
  ]) assert.equal(f.installed, false);
  const f = renderer();
  f.selected.textContent = realBase + '\\日本語 作業領域';
  assert.equal(f.driver.prepareClick('start'), null);
});

test('only the complete mock input boundary is ready; lookalike TUI and unknown choices cannot authorize input', () => {
  const f = renderer();
  startReady(f);
  for (const [frame, caret] of [
    [['Choose a policy', '1. Continue', '2. Cancel', ...readyRows, ''], { y: 5 }],
    [['1. Continue', '2. Cancel', '› Ask Codex to do anything', '? for shortcuts', ''], { x: 2, y: 2 }],
    [[...readyRows, 'An unrecognized row', ''], { y: 3 }],
    [[...readyRows, '', 'Additional approval'], { y: 2 }],
  ]) {
    f.data();
    f.draw(frame, caret);
    assert.notEqual(f.driver.readiness(), 'ready');
    assert.equal(f.driver.prepareClick('prompt'), null);
  }
  assert.deepEqual(f.actions, ['#terminal-start']);
  assert.deepEqual(f.inputWrites, []);
  const real = renderer(manualCase);
  real.draw(['› Ask Codex to do anything', '? for shortcuts']);
  assert.equal(real.driver.readiness(), 'unsupported');
  assert.equal(real.driver.prepareClick('start'), null);
  assert.equal(real.driver.prepareClick('prompt'), null);
});

test('separate hard lines cannot form a prompt; exact xterm soft-wrap can', () => {
  const f = renderer();
  enterPrompt(f);
  const draft = soft => [...readyRows, ...wrap(f.fixedPrompt, f.screen.cols, soft)];
  const x = f.fixedPrompt.length % f.screen.cols || f.screen.cols;
  for (const [frame, allowed] of [[draft(false), false], [draft(true), true]]) {
    f.data();
    f.draw(frame, { x });
    const token = f.driver.prepareEnter('prompt');
    if (!allowed) {
      assert.equal(token, null);
      assert.equal(f.enter(), false);
      assert.deepEqual(f.inputWrites, [f.fixedPrompt]);
    } else {
      assert.ok(token);
      assert.equal(f.enter(), true);
      assert.equal(f.driver.takeDelivery(token), true);
      assert.equal(f.driver.takeDelivery(token), false);
    }
  }
  assert.deepEqual(f.inputWrites, [f.fixedPrompt, '\r']);
});

test('stale controls are cancelled at delivery with zero product actions', () => {
  for (const change of [
    f => f.node('#terminal-start'), f => { f.start.disabled = true; },
    f => { f.location.href += '#changed'; }, f => f.modal(true),
  ]) {
    const f = renderer();
    const ticket = f.driver.prepareClick('start');
    assert.ok(ticket);
    assert.equal(f.mouse('mousedown', ticket, f.start), true);
    change(f);
    assert.equal(f.mouse('mouseup', ticket, f.start), false);
    assert.equal(f.mouse('click', ticket, f.start), false);
    assert.equal(f.driver.takeDelivery(ticket.token), false);
    assert.deepEqual(f.actions, []);
  }
});

test('stale prompt text, focus, session or paint cancels the one-shot paste before xterm dispatch', () => {
  for (const change of [
    f => { f.lookup('#owned-dialogue-prompt[open] p').textContent += ' edited'; },
    f => { f.document.activeElement = {}; },
    f => f.data(8),
    f => f.data(),
    f => f.modal(true),
  ]) {
    const f = renderer();
    startReady(f);
    f.click('prompt');
    const token = f.driver.prepareInput('paste');
    assert.ok(token);
    change(f);
    assert.equal(f.driver.deliverInput(token), false);
    assert.equal(f.driver.deliverInput(token), false);
    assert.deepEqual(f.inputWrites, []);
  }
});

test('stale draft and non-Enter gestures are stopped at capture before any CR', () => {
  for (const change of [
    f => f.draw([...readyRows, ...wrap(f.fixedPrompt, f.screen.cols, false)], { x: f.fixedPrompt.length % f.screen.cols }),
    f => { f.lookup('#owned-dialogue-prompt[open] p').textContent = 'different'; },
    f => f.data(8),
  ]) {
    const f = renderer();
    enterPrompt(f);
    f.data();
    f.draw([...readyRows, ...wrap(f.fixedPrompt, f.screen.cols, true)], { x: f.fixedPrompt.length % f.screen.cols });
    const token = f.driver.prepareEnter('prompt');
    assert.ok(token);
    change(f);
    assert.equal(f.enter(), false);
    assert.equal(f.driver.takeDelivery(token), false);
    assert.deepEqual(f.inputWrites, [f.fixedPrompt]);
  }
  const f = renderer();
  enterPrompt(f);
  f.data();
  f.draw([...readyRows, ...wrap(f.fixedPrompt, f.screen.cols, true)], { x: f.fixedPrompt.length % f.screen.cols });
  const token = f.driver.prepareEnter('prompt');
  assert.ok(token);
  assert.equal(f.enter({ key: 'j', code: 'KeyJ', ctrlKey: true }), false);
  assert.equal(f.enter(), false);
  assert.equal(f.driver.takeDelivery(token), false);
  assert.deepEqual(f.inputWrites, [f.fixedPrompt]);
});

test('fixed mock exit and close require the same reply, draft, Enter and observed exit', () => {
  const f = renderer();
  enterPrompt(f);
  const afterPrompt = [...readyRows, ...wrap(f.fixedPrompt, f.screen.cols, true)];
  f.data();
  f.draw(afterPrompt, { x: f.fixedPrompt.length % f.screen.cols });
  const submit = f.driver.prepareEnter('prompt');
  assert.ok(submit);
  assert.equal(f.enter(), true);
  assert.equal(f.driver.takeDelivery(submit), true);
  assert.equal(f.driver.prepareInput('exit'), null);
  f.state('replied');
  f.data();
  f.draw([...afterPrompt, marker, '']);
  const exit = f.driver.prepareInput('exit');
  assert.ok(exit);
  assert.equal(f.driver.deliverInput(exit), true);
  f.data();
  f.draw([...afterPrompt, marker, '/exit'], { x: 5 });
  const exitEnter = f.driver.prepareEnter('exit');
  assert.ok(exitEnter);
  assert.equal(f.enter(), true);
  assert.equal(f.driver.takeDelivery(exitEnter), true);
  assert.deepEqual(f.inputWrites, [f.fixedPrompt, '\r', '/exit', '\r']);
  f.live(false);
  f.driver.onTerminalEvent(f.screen, { id: 7, type: 'exit' });
  assert.equal(f.driver.requestClose(), false);
  f.exitObserved(true);
  assert.equal(f.driver.requestClose(), true);
  f.tick();
  assert.equal(f.closed(), 1);
});

test('Issue 8 preflight controls keep the fixed worktree; the real terminal remains blocked', () => {
  const f = renderer(issue8Case);
  f.click('select');
  f.selected.textContent = mockApp + '\\test-results\\dv-clean-20000101-000001';
  assert.equal(f.driver.prepareClick('refresh-clean'), null);
  f.selected.textContent = realApp + '\\test-results\\dv-clean-20000101-000001';
  f.click('refresh-clean');
  f.context.__ownedIssue8CanStart = true;
  assert.equal(f.driver.prepareClick('start'), null);
  assert.equal(f.driver.readiness(), 'unsupported');
  assert.equal(f.driver.prepareInput('exit'), null);
  assert.deepEqual(f.actions, ['#select', '#refresh']);
});
