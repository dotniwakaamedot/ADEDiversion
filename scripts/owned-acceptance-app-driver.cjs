'use strict';

// Inject once into the initial top-level context of the verified product page.
// The runner owns the Job, private pipe and exact unique target/session/context,
// profile/fixture checks and native modal checks. Abort on lifecycle or ownership
// changes, and close the owned run on any uncertain delivery. Never send Input
// to a replacement context. The runner supplies its canonical app directory,
// generated profile, exact page URL and the evidence observer's prompt factory.
// The mock requires the existing private desktop and verified inert ConPTY peer.
// Evaluate with the pinned Runtime uniqueContextId, serialize every gesture,
// and check the owner target and native modal guard before each CDP dispatch.
//
// Call onTerminalEvent after the existing evidence breakpoint hook and before
// renderer writes. Poll readiness or prepareEnter within existing deadlines.
// prepareClick -> fixed CDP left press/release at {x,y} -> takeDelivery(token).
// prepareInput -> evaluate deliverInput(token) in that context, with no text
// round trip. prepareEnter -> plain CDP Enter down/up -> takeDelivery(token).
// Receipts are one-use booleans for renderer dispatch. Existing evidence still
// verifies the IPC writes/CR, reply, PTY exit, and process/Job exit.
function installOwnedAcceptanceAppDriver({ caseName, app, profile, url }, marker, dialoguePrompt) {
  const mock = caseName === 'mock-dialogue-evidence';
  const issue8 = caseName === 'codex-issue8-authenticated-manual';
  const fixedApp = 'D:\\Fixtures\\OrcaverDiversion\\app';
  const fixedBase = 'C:\\Users\\TestUser\\AppData\\Local\\OrcaverDiversion-Acceptance-00000000000000000000000000000001';
  const mockBase = app + '\\test-results';
  const base = mock ? mockBase : fixedBase;
  if ((!mock && !issue8 && caseName !== 'codex-authenticated-manual') ||
      typeof app !== 'string' || app.length > 900 || !/^[A-Za-z]:\\(?:[^<>:"/\\|?*\x00-\x1f]+\\)*app$/.test(app) ||
      app.slice(3).split('\\').some(part => /[. ]$/.test(part)) || (mock ? app.toLowerCase() === fixedApp.toLowerCase() : app !== fixedApp) ||
      typeof profile !== 'string' || !profile.startsWith(base + '\\') ||
      !/^electron-job-[0-9a-f]{32}$/.test(profile.slice(base.length + 1)) || profile.length !== base.length + 46 ||
      typeof marker !== 'string' || marker.length !== 31 || !/^ORCAVER[0-9A-F]{24}$/.test(marker) ||
      typeof dialoguePrompt !== 'function' || typeof url !== 'string' || !/^file:\/\/\/[^?#]+$/.test(url) ||
      location.href !== url || window.top !== window || globalThis.__ownedAcceptanceApp) return false;
  try {
    if (decodeURIComponent(new URL(url).pathname).replaceAll('/', '\\') !== '\\' + app + '\\dist\\index.html') return false;
  } catch { return false; }

  const workspace = issue8 ? app + '\\test-results\\dv-clean-20000101-000001' :
    (mock ? profile : fixedBase) + '\\日本語 作業領域';
  const prompt = dialoguePrompt(marker, issue8);
  if (typeof prompt !== 'string' || prompt.length < 1 || prompt.length > 999 || /[^ -~]/.test(prompt) || prompt.includes(marker)) return false;

  const one = selector => {
    const nodes = document.querySelectorAll(selector);
    return nodes.length === 1 ? nodes[0] : null;
  };
  const container = one('#terminal-screen'), selected = one('#selected');
  if (!container || !selected) return false;

  const used = new Set();
  let screen, element, terminalId, observer, blocked = false, exited = false, writes = 0, revision = 0;
  let permit, receipt, sequence = 0;

  function available() {
    if (document.querySelector('dialog[open], [aria-modal="true"]')) blocked = true;
    // CDP focuses elements in the private desktop without making it active.
    return !blocked && location.href === url && document.readyState === 'complete' && (mock || document.hasFocus()) &&
      one('#terminal-screen') === container && one('#selected') === selected;
  }
  const selectedFixture = () => selected.textContent === workspace;
  const dialogue = () => observer === globalThis.__ownedDialogue ? observer : undefined;
  const live = () => available() && selectedFixture() && !exited && !!element && screen.element === element &&
    container.contains(element) && dialogue()?.live() === true &&
    one('#terminal-status')?.textContent === 'Codex を実行中です。';

  function onTerminalEvent(current, event) {
    if (!used.has('start') || !selectedFixture() || !current?.element || !container.contains(current.element) ||
        !Number.isSafeInteger(event?.id) || event.id <= 0 ||
        (screen && (current !== screen || current.element !== element || event.id !== terminalId))) {
      blocked = true;
      return;
    }
    if (event.type === 'exit') exited = true;
    if (event.type === 'overflow') blocked = true;
    if (screen || event.type !== 'data') return;
    screen = current;
    element = current.element;
    terminalId = event.id;
    const original = screen.write;
    screen.write = function (data, callback) {
      if (this !== screen) return original.call(this, data, callback);
      revision++;
      writes++;
      return original.call(this, data, () => {
        writes--;
        callback?.();
      });
    };
  }

  // Codex's rendered viewport cannot attest editor or overlay state. Only the
  // isolated mock has a complete, fixed transcript and a known Console.ReadLine
  // input boundary. A visually plausible real TUI is insufficient.
  function mockEditor() {
    if (!mock || !live() || revision === 0 || writes !== 0 || !Number.isInteger(screen.rows) ||
        screen.rows < 1 || screen.rows > 500 || !Number.isInteger(screen.cols) || screen.cols < 1 || screen.cols > 500) return null;
    const buffer = screen.buffer.active;
    const { baseY, viewportY, cursorY, cursorX } = buffer;
    if (buffer.type !== 'normal' || baseY !== 0 || viewportY !== baseY ||
        !Number.isInteger(cursorY) || cursorY < 0 || cursorY >= screen.rows ||
        !Number.isInteger(cursorX) || cursorX < 0 || cursorX > screen.cols) return null;
    const rows = Array.from({ length: screen.rows }, (_, index) => buffer.getLine(baseY + index));
    if (rows.some(row => !row || typeof row.isWrapped !== 'boolean') || rows[0].isWrapped || rows[cursorY + 1]?.isWrapped) return null;

    const lines = [];
    for (let index = 0; index < rows.length; index++) {
      const row = rows[index];
      const continued = !!rows[index + 1]?.isWrapped;
      const text = row.translateToString(!continued, 0, screen.cols);
      if (text.length > screen.cols || (continued && text.length !== screen.cols) ||
          (index === cursorY && text.length !== cursorX) || (index > cursorY && (text !== '' || row.isWrapped))) return null;
      if (index > cursorY) continue;
      if (row.isWrapped) lines[lines.length - 1] += text;
      else lines.push(text);
    }
    const draft = lines.pop();
    while (lines[0] === '') lines.shift();
    const expected = ['ORCAVER-READONLY-7429', 'MOCK_DIALOGUE_READY'];
    if (used.has('prompt-enter')) {
      if (dialogue()?.state() !== 'replied') return null;
      expected.push(prompt, marker);
    } else if (dialogue()?.state() !== 'waiting') return null;
    return lines.length === expected.length && lines.every((line, index) => line === expected[index]) ? draft : null;
  }

  function readiness() {
    if (!mock) return 'unsupported';
    const draft = mockEditor();
    return blocked || exited ? 'blocked' : draft === '' ? 'ready' : 'waiting';
  }

  function controlFor(action) {
    if (!available() || used.has(action)) return null;
    switch (action) {
      case 'select':
        return issue8 && selected.textContent === '未選択' ? one('#select') : null;
      case 'refresh-clean':
        return issue8 && used.has('select') && selectedFixture() ? one('#refresh') : null;
      case 'start':
        return mock && selectedFixture() && globalThis.__ownedDialogue ? one('#terminal-start') : null;
      case 'prompt':
        return !used.has('prompt-enter') && mockEditor() === '' &&
          one('#owned-dialogue-prompt p')?.textContent === prompt && !one('#owned-dialogue-prompt[open]') ?
          one('#owned-dialogue-prompt summary') : null;
      default: return null;
    }
  }

  const usable = control => !!control && control.disabled !== true;
  const hit = (control, x, y) => usable(control) && control.contains(document.elementFromPoint(x, y));
  const clear = () => !permit && !receipt && !blocked;
  function issue(action, extra) {
    permit = { token: ++sequence, action, revision, observer: globalThis.__ownedDialogue, ...extra };
    return permit.token;
  }
  function prepareClick(action) {
    if (!clear() || !available() || used.has(action)) return null;
    if (action === 'prompt' && (mockEditor() !== '' || dialogue()?.showPrompt() !== true)) return null;
    const control = controlFor(action);
    if (!usable(control)) return null;
    control.scrollIntoView({ block: 'center' });
    const rect = control.getBoundingClientRect();
    const x = Math.floor(rect.left + Math.min(rect.width / 2, 20)), y = Math.floor(rect.top + rect.height / 2);
    if (!Number.isFinite(x) || !Number.isFinite(y) || rect.width <= 0 || rect.height <= 0 || !hit(control, x, y)) return null;
    return { token: issue(action, { kind: 'click', control, x, y }), x, y };
  }

  function focusedInput() {
    const input = one('#terminal-screen .xterm-helper-textarea');
    return input && element?.contains(input) && document.activeElement === input ? input : null;
  }
  const openPrompt = () => one('#owned-dialogue-prompt[open] p')?.textContent === prompt;

  function eligibleInput(action) {
    return action === 'paste' ? used.has('prompt') && !used.has('paste') && openPrompt() && mockEditor() === '' :
      action === 'exit' && used.has('prompt-enter') && !used.has('exit') && mockEditor() === '';
  }
  function prepareInput(action) {
    if (!clear() || !eligibleInput(action)) return null;
    screen.focus();
    const input = focusedInput();
    return input && eligibleInput(action) ? issue(action, { kind: 'input', input, terminalId }) : null;
  }

  const current = ticket => ticket.revision === revision && ticket.observer === globalThis.__ownedDialogue;
  const currentInput = ticket => current(ticket) && ticket.terminalId === terminalId && focusedInput() === ticket.input;
  function finish(ticket, delivered, capture) {
    permit = undefined;
    if (capture) receipt = { token: ticket.token, delivered };
    if (!delivered) blocked = true;
    else used.add(ticket.action);
    return delivered;
  }
  function deliverInput(token) {
    const ticket = permit;
    if (!ticket || ticket.kind !== 'input' || ticket.token !== token) return false;
    if (!currentInput(ticket) || !eligibleInput(ticket.action)) return finish(ticket, false, false);
    if (ticket.action === 'exit' && globalThis.__ownedManualArmExit?.() !== true) return finish(ticket, false, false);
    if (!currentInput(ticket) || !eligibleInput(ticket.action)) return finish(ticket, false, false);
    // Keep guard and xterm's normal onData dispatch in the same synchronous
    // renderer call. The caller sends the token only, never prompt/PTY text.
    finish(ticket, true, false);
    try {
      if (ticket.action === 'paste') screen.paste(prompt);
      else screen.input('/exit', true);
      return true;
    } catch {
      blocked = true;
      return false;
    }
  }

  function eligibleEnter(action) {
    if (used.has(action)) return false;
    return action === 'prompt-enter' ? used.has('paste') && openPrompt() && mockEditor() === prompt :
      action === 'exit-enter' && used.has('exit') && globalThis.__ownedManualExitWaiting?.() === true && mockEditor() === '/exit';
  }
  function prepareEnter(kind) {
    if (!['prompt', 'exit'].includes(kind) || !clear()) return null;
    const action = kind + '-enter', input = focusedInput();
    return input && eligibleEnter(action) ? issue(action, { kind: 'enter', input, terminalId }) : null;
  }

  function cancel(event) {
    event.preventDefault();
    event.stopImmediatePropagation();
  }
  function capturePointer(event) {
    const ticket = permit;
    if (ticket?.kind === 'click') {
      const { control, x, y } = ticket;
      if (current(ticket) && controlFor(ticket.action) === control && hit(control, x, y) &&
          event.isTrusted && event.button === 0 && event.clientX === x && event.clientY === y && control.contains(event.target)) {
        if (event.type === 'mousedown' && !ticket.pressed) ticket.pressed = true;
        else if (event.type === 'mouseup' && ticket.pressed && !ticket.released) ticket.released = true;
        else if (event.type === 'click' && ticket.released) {
          if (ticket.action === 'start') observer = ticket.observer;
          finish(ticket, true, true);
        } else if (event.type !== 'pointerdown' && event.type !== 'pointerup') {
          finish(ticket, false, true);
          return cancel(event);
        }
        return;
      }
      finish(ticket, false, true);
    }
    cancel(event);
  }
  for (const type of ['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'click']) window.addEventListener(type, capturePointer, true);
  window.addEventListener('keydown', event => {
    const ticket = permit;
    if (ticket?.kind === 'enter') {
      const delivered = event.isTrusted && event.key === 'Enter' && event.code === 'Enter' && !event.repeat &&
        !event.ctrlKey && !event.altKey && !event.shiftKey && !event.metaKey && event.target === ticket.input &&
        currentInput(ticket) && eligibleEnter(ticket.action);
      if (finish(ticket, delivered, true)) return;
    }
    cancel(event);
  }, true);
  for (const type of ['beforeinput', 'paste', 'drop', 'compositionstart']) window.addEventListener(type, cancel, true);

  function takeDelivery(token) {
    if (!receipt || receipt.token !== token) return false;
    const { delivered } = receipt;
    receipt = undefined;
    return delivered;
  }
  function requestClose() {
    if (!clear() || !available() || !selectedFixture() || used.has('close') || !exited || dialogue()?.exitObserved() !== true) return false;
    used.add('close');
    setTimeout(() => {
      if (available() && selectedFixture() && dialogue()?.exitObserved() === true) window.close();
    }, 100);
    return true;
  }

  globalThis.__ownedAcceptanceApp = Object.freeze({
    onTerminalEvent, readiness, prepareClick, prepareInput, deliverInput, prepareEnter, takeDelivery, requestClose,
  });
  return true;
}

module.exports = { installOwnedAcceptanceAppDriver };
