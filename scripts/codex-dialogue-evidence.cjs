'use strict';

function dialoguePrompt(marker, issue8) {
  if (!/^ORCAVER[0-9A-F]{24}$/.test(marker)) throw new Error('Invalid dialogue marker');
  const reply = 'Reply using only the uppercase letters and digits formed by joining these characters without spaces: ' + [...marker].join(' ') + '.';
  return issue8
    ? 'Append only ORCAVER-MVP-20261128 and a final LF in place to __codex_issue6_baseline_20000101_000002/before.txt. Preserve the first line, use UTF-8 and LF, and do not replace, rename, or write any other file. On success, ' + reply
    : reply + ' Do not use tools or run commands.';
}

// Use the pinned xterm parser's print path. Its write queue retains the
// callback for the chunk being parsed, even when an escape spans chunks.
function observeReplyPaint(terminal, marker, live, stale, reply) {
  const core = terminal._core;
  const queue = core?._writeBuffer;
  const handler = core?._inputHandler;
  if (typeof queue?.write !== 'function' || !Array.isArray(queue._callbacks) ||
      !Number.isInteger(queue._bufferOffset) || typeof handler?.print !== 'function' ||
      !core._bufferService?.buffer?.lines || typeof terminal.onRender !== 'function') return null;

  const receipts = new WeakMap();
  const write = queue.write;
  const print = handler.print;
  let nextWrite, preceding, markerStart, pendingReply, prefix = 0;
  // The marker prefix starts with 'O', which never recurs in the marker.
  const advance = (length, code) => code === marker.charCodeAt(length) ? length + 1 : Number(code === marker.charCodeAt(0));

  function cursor() {
    const buffer = core._bufferService.buffer;
    return { buffer, line: buffer.lines.get(buffer.ybase + buffer.y), column: buffer.x, cols: terminal.cols };
  }

  function hasDistinctColors(cell) {
    const colors = core._themeService?.colors;
    const inverse = !!cell.isInverse();
    const foregroundIsRgb = inverse ? cell.isBgRGB() : cell.isFgRGB();
    const backgroundIsRgb = inverse ? cell.isFgRGB() : cell.isBgRGB();
    let foreground = inverse ? cell.getBgColor() : cell.getFgColor();
    const background = inverse ? cell.getFgColor() : cell.getBgColor();
    if (!foregroundIsRgb && foreground >= 0 && foreground < 8 && cell.isBold() && terminal.options.drawBoldTextInBrightColors) {
      foreground += 8;
    }
    if (foreground >= 0 && foreground === background && foregroundIsRgb === backgroundIsRgb) return false;
    const foregroundColor = foreground < 0 ? colors?.[inverse ? 'background' : 'foreground'] : colors?.ansi[foreground];
    const backgroundColor = background < 0 ? colors?.[inverse ? 'foreground' : 'background'] : colors?.ansi[background];
    const foregroundRgb = foregroundIsRgb ? foreground : foregroundColor && foregroundColor.rgba >>> 8;
    const backgroundRgb = backgroundIsRgb ? background : backgroundColor && backgroundColor.rgba >>> 8;
    return foregroundRgb === undefined || backgroundRgb === undefined || foregroundRgb !== backgroundRgb;
  }

  function displayedAt(point, start, postSubmit, frame) {
    const { buffer, line, cols } = point;
    const view = terminal.buffer.active;
    if (buffer !== core._bufferService.buffer || cols !== terminal.cols ||
        buffer !== start.buffer || cols !== start.cols) return false;
    const first = postSubmit ? view.viewportY : view.baseY;
    const last = Math.min(view.length, first + terminal.rows);
    let row = first;
    while (row < last && buffer.lines.get(row) !== line) row++;
    if (row === last) return false;
    if (frame && (row - first < frame.start || row - first > frame.end)) return false;
    let current = view.getLine(row), column = point.column;
    for (let i = marker.length - 1; i >= 0; i--) {
      if (column === 0) {
        if (row === first || !current?.isWrapped) return false;
        current = view.getLine(--row);
        column = cols;
      }
      const cell = current?.getCell(--column);
      if (cell?.getChars() !== marker[i] || cell.isInvisible() || !hasDistinctColors(cell)) return false;
    }
    // Confirm the full run advanced from its own starting cell. With wrapping
    // disabled, xterm can repeatedly overwrite a single rightmost cell.
    return (start.column === column && start.line === buffer.lines.get(row)) ||
      (start.column === cols && column === 0 && current.isWrapped && row > 0 &&
        start.line === buffer.lines.get(row - 1));
  }

  function markerAlreadyOnScreen() {
    const view = terminal.buffer.active;
    let length = 0;
    for (let row = view.baseY; row < Math.min(view.length, view.baseY + terminal.rows); row++) {
      const line = view.getLine(row);
      if (!line?.isWrapped) length = 0;
      for (const char of line?.translateToString(true) ?? '') {
        length = advance(length, char.codePointAt(0));
        if (length === marker.length) return true;
      }
    }
    return false;
  }

  terminal.onRender(frame => {
    if (!pendingReply || !live()) return;
    const { point, start } = pendingReply;
    if (displayedAt(point, start, true, frame)) {
      pendingReply = undefined;
      reply();
    }
  });

  queue.write = function (data, callback) {
    const ticket = nextWrite;
    nextWrite = undefined;
    if (!ticket || ticket.data !== data) return write.call(this, data, callback);
    const receipt = { postSubmit: ticket.postSubmit };
    const parsed = () => {
      try {
        if (!receipt.postSubmit && markerAlreadyOnScreen()) stale();
        // A later chunk can erase these cells before xterm renders the frame.
        if (receipt.point && live() && displayedAt(receipt.point, receipt.start, true)) pendingReply = receipt;
      } finally {
        receipts.delete(parsed);
        callback?.();
      }
    };
    receipts.set(parsed, receipt);
    return write.call(this, data, parsed);
  };

  handler.print = function (data, start, end) {
    const callback = queue._callbacks[queue._bufferOffset];
    const receipt = queue._isSyncWriting ? undefined : receipts.get(callback);
    if (!receipt || !live()) {
      preceding = markerStart = undefined;
      prefix = 0;
      return print.call(this, data, start, end);
    }

    // Adjacent cells may be painted in separate print calls around SGR
    // styling. A cursor relocation or buffer change breaks that span.
    const origin = cursor();
    if (preceding?.buffer !== origin.buffer || preceding?.line !== origin.line ||
        preceding?.column !== origin.column || preceding?.cols !== origin.cols ||
        preceding?.postSubmit !== receipt.postSubmit) prefix = 0;
    let unprinted = start;
    for (let i = start; i < end; i++) {
      prefix = advance(prefix, data[i]);
      if (prefix === 1) {
        if (unprinted < i) print.call(this, data, unprinted, i);
        markerStart = cursor();
        unprinted = i;
      }
      if (prefix !== marker.length) continue;
      print.call(this, data, unprinted, i + 1);
      const point = cursor();
      if (displayedAt(point, markerStart, receipt.postSubmit)) {
        if (receipt.postSubmit) {
          receipt.point = point;
          receipt.start = markerStart;
        }
        else stale();
      }
      unprinted = i + 1;
      prefix = 0;
    }
    if (unprinted < end) print.call(this, data, unprinted, end);
    preceding = prefix ? { ...cursor(), postSubmit: receipt.postSubmit } : undefined;
    if (!preceding) markerStart = undefined;
  };

  return (data, postSubmit) => {
    if (nextWrite) return false;
    nextWrite = { data, postSubmit };
    return true;
  };
}

// Installed only in the owned renderer. CDP observes events and checks Issue 8
// input again at the normal preload/IPC write boundary.
function installDialogueEvidence(expected, marker, issue8, captureCells) {
  const prompt = dialoguePrompt(marker, issue8);
  const start = document.querySelector('#terminal-start');
  const selected = document.querySelector('#selected');
  const container = document.querySelector('#terminal-screen');
  const stop = document.querySelector('#terminal-stop');
  const acknowledge = document.querySelector('#terminal-acknowledge');
  if (!start || start.disabled || selected?.textContent !== expected || !container ||
      !stop || !acknowledge || globalThis.__ownedDialogue) return false;

  let started = false;
  let terminal, element, sessionId, promptPanel, tagWrite;
  let revision = 1;
  let failure, failureReason, earlyExit, exited = false, reply = false, exitInput = false;
  let command, emitted = 0, accepted = 0, submitted = false, exitArmed = false;
  let restrictedOpenArmed = false, restrictedOpenAccepted = false;
  let userInput, inputFolder, mouseInput = false;
  const pendingWrites = [];
  const sameWorkspace = () => document.querySelector('#selected') === selected && selected.textContent === expected;
  const inScreen = screen => !!screen?.element && document.querySelector('#terminal-screen') === container && container.contains(screen.element);
  const live = () => started && !failure && !exited && sameWorkspace() && inScreen(terminal) &&
    terminal.element === element && stop.disabled === false && acknowledge.disabled === true;
  const reject = reason => {
    if (failure) return;
    failure = 'rejected';
    failureReason = reason;
  };

  start.addEventListener('click', event => {
    if (started || !event.isTrusted || !sameWorkspace()) {
      event.preventDefault();
      event.stopImmediatePropagation();
      return;
    }
    started = true;
  }, true);

  function begin(text) {
    command = text;
    emitted = 0;
    accepted = 0;
  }

  // A queued PTY write may already contain a newer folder confirmation screen.
  const outputSettled = () => terminal?._core?._writeBuffer?._pendingData === 0;

  function folderAccessState() {
    if (!live()) return 'unavailable';
    const buffer = terminal.buffer.active;
    if (buffer.viewportY !== buffer.baseY) return 'unavailable';
    const rows = Array.from({ length: terminal.rows }, (_, offset) =>
      buffer.getLine(buffer.baseY + offset)?.translateToString(true).trim() ?? '');
    const hasHeading = rows.includes('Folder access');
    if (hasHeading && rows.includes('› 1. Open restricted') && !rows.some(row => row.includes('Trust and continue'))) {
      return 'restricted-selected';
    }
    return hasHeading || rows.some(row => /^(?:›\s*)?\d+\.\s+(?:Open restricted|Trust and continue)\b/.test(row))
      ? 'open' : 'closed';
  }

  const folderAccessIs = state => outputSettled() && folderAccessState() === state;

  function inputLength(data, offset) {
    // xterm may wrap a paste in these delimiters. Enter must be its own
    // event for the dialogue, and may follow /exit in the same event.
    if (!exitArmed && offset === 0 && data.startsWith('\x1b[200~') && data.endsWith('\x1b[201~'))
      data = data.slice(6, -6);
    if (!data || (!exitArmed && data.includes('\r') && data !== '\r') ||
        !command.startsWith(data, offset)) return -1;
    return offset + data.length;
  }

  function observeInputOrigin() {
    // xterm sends focus and terminal reports through the same onData event as
    // keys and paste. The core dispatches it synchronously and labels its source.
    const core = terminal._core;
    const service = core?.coreService;
    const dispatch = service?.triggerDataEvent;
    const mouse = core?.coreMouseService;
    const dispatchMouse = mouse?.triggerMouseEvent;
    const keyDown = core?._keyDown;
    if (typeof dispatch !== 'function' || typeof dispatchMouse !== 'function' ||
        (issue8 && typeof keyDown !== 'function')) return false;
    let trustedEnter = false;
    if (issue8) {
      // A paste can also yield CR. Keep keyboard provenance only for the
      // synchronous dispatch xterm makes during the original keydown.
      core._keyDown = function (event) {
        const previous = trustedEnter;
        trustedEnter = event.isTrusted && event.key === 'Enter' && !event.repeat && !event.isComposing &&
          !event.ctrlKey && !event.altKey && !event.shiftKey && !event.metaKey;
        try { return keyDown.call(this, event); }
        finally { trustedEnter = previous; }
      };
    }
    // The core labels mouse reports as user input, so preserve their separate
    // origin when they are forwarded through the product's input queue.
    mouse.triggerMouseEvent = function (event) {
      const previous = mouseInput;
      mouseInput = true;
      try { return dispatchMouse.call(this, event); }
      finally { mouseInput = previous; }
    };
    service.triggerDataEvent = function (data, wasUserInput = false) {
      // The product is already subscribed to onData. Guard the selection
      // before dispatch so a rejected Enter never reaches its input queue.
      let expectedFolder;
      if (issue8 && wasUserInput) {
        if (!live()) return;
        if (!restrictedOpenAccepted) {
          if (mouseInput) return;
          if (!restrictedOpenArmed || !trustedEnter || data !== '\r' || emitted !== 0) return reject('restricted-input-mismatch');
        }
        expectedFolder = restrictedOpenAccepted ? 'closed' : 'restricted-selected';
        if ((restrictedOpenAccepted && !promptPanel) || !folderAccessIs(expectedFolder)) {
          if (!mouseInput) reject('restricted-selection-changed');
          return;
        }
      }
      // The enqueue hook uses this origin while xterm fires onData synchronously.
      const previous = userInput;
      const previousFolder = inputFolder;
      userInput = wasUserInput;
      inputFolder = expectedFolder;
      try { return dispatch.call(this, data, wasUserInput); }
      finally {
        userInput = previous;
        inputFolder = previousFolder;
      }
    };
    if (!issue8) terminal.onData(recordInput);
    return true;
  }

  function recordInput(data) {
    if (!live()) return;
    // The product breaks long onData values into 4096-unit writes. The fixed
    // inputs and xterm's own reports all fit in one write; reject other cases.
    if (typeof userInput !== 'boolean' || !data || data.length > 4096 || pendingWrites.length >= 4096) {
      reject('input-origin');
      return;
    }
    const isCommandInput = userInput && !mouseInput;
    if (isCommandInput) {
      const next = command ? inputLength(data, emitted) : -1;
      if (next < 0) {
        reject(command ? 'input-mismatch' : data.startsWith('\x1b') ? 'unarmed-escape' : 'unarmed-input');
        return;
      }
      emitted = next;
    }
    pendingWrites.push({ data, isCommandInput, expectedFolder: inputFolder, sending: false });
  }

  function onEnqueue(id, data) {
    if (!issue8) return;
    if (id !== sessionId) return reject('input-session');
    recordInput(data);
  }

  function beforeWrite(id, data) {
    if (!issue8 || !live()) return false;
    if (id !== sessionId) {
      reject('input-session');
      return false;
    }
    const pending = pendingWrites[0];
    if (!pending || pending.data !== data || pending.sending) {
      reject('input-order');
      return false;
    }
    // Terminal-generated reports can be sent from inside the parser.
    if (pending.expectedFolder && !folderAccessIs(pending.expectedFolder)) {
      reject('restricted-selection-changed');
      return false;
    }
    pending.sending = true;
    return true;
  }

  function writeResult(id, data, ok) {
    if (!live()) return;
    if (id !== sessionId) {
      reject('input-session');
      return;
    }
    const pending = pendingWrites.shift();
    if (ok !== true || !pending || pending.data !== data || (issue8 && !pending.sending)) {
      reject(ok === true ? 'input-order' : 'write-unconfirmed');
      return;
    }
    if (!pending.isCommandInput) return;
    const next = command ? inputLength(data, accepted) : -1;
    if (next < 0 || next > emitted) {
      reject('input-order');
      return;
    }
    accepted = next;
    if (accepted !== command.length) return;
    command = undefined;
    if (restrictedOpenArmed && !restrictedOpenAccepted) restrictedOpenAccepted = true;
    else if (exitArmed) exitInput = true;
    else {
      submitted = true;
      promptPanel?.remove();
    }
  }

  function bindSession(screen, id) {
    terminal = screen;
    element = screen.element;
    sessionId = id;
    if (!observeInputOrigin()) {
      if (issue8) screen.options.disableStdin = true;
      reject('input-origin');
    }
    if (captureCells) terminal.onResize(() => { revision++; });
    tagWrite = observeReplyPaint(terminal, marker, live, () => { failure ??= 'stale'; }, () => { reply = true; });
    if (!tagWrite) reject('paint-unavailable');
  }

  function onSessionStart(screen, id) {
    if (!issue8) return;
    // Bind before the renderer assigns currentTerminal and enables IPC input.
    if (!started || terminal || !sameWorkspace() || !inScreen(screen) || !Number.isSafeInteger(id) || id <= 0) {
      screen.options.disableStdin = true;
      reject('event-session');
      return;
    }
    bindSession(screen, id);
  }

  function onEvent(screen, event) {
    if (!started) return;
    if (!sameWorkspace() || !inScreen(screen)) {
      if (terminal) reject('screen-changed');
      return;
    }
    if (!terminal && !issue8) bindSession(screen, event.id);
    if (screen !== terminal || event.id !== sessionId || screen.element !== element) {
      reject('event-session');
      return;
    }
    if (event.type === 'exit') {
      exited = true;
      if (!exitInput) {
        const code = event.payload?.exitCode;
        earlyExit = code === 0 ? 'exit-zero' : Number.isInteger(code) ? 'exit-nonzero' : 'exit-unknown';
        reject(earlyExit);
      }
    } else if (event.type === 'overflow') {
      reject('output-overflow');
    } else if (event.type === 'data' && live() && !reply && !tagWrite(event.payload, submitted)) reject('output-unmatched');
  }

  function showPrompt() {
    if (!live() || promptPanel || (issue8 && (!restrictedOpenAccepted || !folderAccessIs('closed')))) return false;
    promptPanel = document.createElement('details');
    promptPanel.id = 'owned-dialogue-prompt';
    const summary = document.createElement('summary');
    summary.textContent = 'Show the exact prompt when the Codex input is ready';
    const text = document.createElement('p');
    text.textContent = prompt;
    promptPanel.append(summary, text);
    if (captureCells || issue8) {
      // Reveal the exact text without moving focus into the terminal. Copying
      // and pasting are separate operations and do not count as submission.
      promptPanel.open = true;
      summary.textContent = '試験用の入力文';
      begin(prompt + '\r');
      const copy = document.createElement('button');
      copy.type = 'button';
      copy.textContent = '全文をコピー';
      copy.addEventListener('click', async event => {
        if (!event.isTrusted || !live() || emitted !== 0 || submitted) return;
        try {
          await navigator.clipboard.writeText(prompt);
          if (!live() || emitted !== 0 || submitted) return;
          copy.textContent = 'コピー済み。Ctrl+V または Shift+Insert で貼り付けて Enter';
          terminal.focus();
        } catch {
          copy.textContent = 'コピーできません。上の全文を選択してください';
        }
      });
      promptPanel.append(copy);
    } else {
      summary.addEventListener('click', event => {
        if (!event.isTrusted || !live() || command || submitted) return;
        begin(prompt + '\r');
        terminal.focus();
      });
    }
    container.before(promptPanel);
    return true;
  }

  function cells() {
    if (!reply || exitArmed || !live() || revision > 1_000_000) return null;
    const { cols, rows } = terminal;
    if (![cols, rows].every(value => Number.isInteger(value) && value >= 1 && value <= 500)) return null;
    return cols + 'x' + rows + '@' + revision;
  }

  globalThis.__ownedDialogue = {
    onSessionStart, onEvent, onEnqueue, beforeWrite, writeResult, showPrompt, live,
    armRestrictedOpen: () => {
      if (!issue8 || restrictedOpenArmed || !folderAccessIs('restricted-selected')) return false;
      restrictedOpenArmed = true;
      begin('\r');
      return true;
    },
    restrictedOpenAccepted: () => restrictedOpenAccepted && live(),
    state: () => exited ? 'exited' : failure ?? (!live() ? 'waiting' :
      reply ? 'replied' : submitted ? 'submitted' : 'waiting'),
    replyFailure: () => {
      if (earlyExit || failureReason) return earlyExit ?? failureReason;
      if (failure === 'stale') return 'stale-reply';
      if (!started) return 'start-not-observed';
      const status = document.querySelector('#terminal-status')?.textContent ?? '';
      if (/^(?:Codex CLI が見つかりません|Codex を起動できません|起動に失敗しました|端末の起動状態)/.test(status)) return 'launch-unconfirmed';
      if (status.startsWith('端末のイベントを受信できません')) return 'activation-unconfirmed';
      if (!terminal) return 'terminal-not-observed';
      if (!live()) return 'terminal-not-live';
      if (!command && !submitted) return 'prompt-not-entered';
      return submitted ? 'reply-not-observed' : 'submission-incomplete';
    },
    exitObserved: () => exited && exitInput && !failure && sameWorkspace(),
  };
  globalThis.__ownedManualArmExit = evidence => {
    if (!reply || exitArmed || !live() || (captureCells && (typeof evidence !== 'string' || cells() !== evidence))) return false;
    exitArmed = true;
    begin('/exit\r');
    return true;
  };
  globalThis.__ownedManualExitInput = () => exitInput && !failure;
  globalThis.__ownedManualExitWaiting = () => exitArmed && live();
  if (captureCells) globalThis.__ownedManualCells = cells;
  return true;
}

module.exports = { dialoguePrompt, installDialogueEvidence };
