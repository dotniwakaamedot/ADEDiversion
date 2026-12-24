// Isolated diagnostic: mock Codex is a copy of Node, never the user's CLI.
// This script deliberately retains its dedicated profile, including on failure.
const fs = require('node:fs/promises');
const path = require('node:path');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const { createProfile } = require('./smoke-profile.cjs');
const { observeChild } = require('./child-lifecycle.cjs');
const { getPort, inspectPage, evaluate, waitForReady } = require('./smoke.cjs');

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
async function waitUntil(url, lifecycle, expression, label) {
  for (let i = 0; i < 150; i++) {
    if (lifecycle.outcome) throw new Error(`Electron exited while waiting for ${label}`);
    if (await evaluate(url, expression)) return;
    await sleep(100);
  }
  throw new Error(`Timed out waiting for ${label}`);
}
async function key(url, method, params) {
  const socket = new WebSocket(url);
  try {
    await new Promise((resolve, reject) => { socket.onopen = resolve; socket.onerror = reject; });
    const response = new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('CDP input timed out')), 5000);
      socket.onmessage = event => {
        const message = JSON.parse(event.data);
        if (message.id !== 1) return;
        clearTimeout(timer);
        if (message.error) reject(new Error('CDP input rejected')); else resolve();
      };
    });
    socket.send(JSON.stringify({ id: 1, method, params }));
    await response;
  } finally { socket.close(); }
}
async function typeCommand(url, command) {
  await evaluate(url, `(() => { const e = document.querySelector('.xterm-helper-textarea'); if (!e) throw new Error('Missing xterm input'); e.focus(); return true; })()`);
  await key(url, 'Input.insertText', { text: command });
  await key(url, 'Input.dispatchKeyEvent', { type: 'keyDown', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 });
  await key(url, 'Input.dispatchKeyEvent', { type: 'keyUp', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 });
}
async function main() {
  // Explicit opt-in: visible mode is needed to test actual DOM rendering and may focus the window.
  const visible = process.argv.includes('--visible');
  const observeWindow = process.argv.includes('--observe-window');
  const explicitShow = process.argv.includes('--show-window');
  const disableThrottling = process.argv.includes('--disable-throttling');
  if (explicitShow && !observeWindow) throw new Error('--show-window requires --observe-window');
  if (disableThrottling && !observeWindow) throw new Error('--disable-throttling requires --observe-window');
  const owned = await createProfile(path.join(__dirname, '..'));
  const profile = owned.profile;
  let lifecycle, child, url, primary;
  try {
    const workspace = path.join(profile, '日本語 作業領域');
    const bin = path.join(profile, 'mock-bin');
    await fs.mkdir(workspace);
    await fs.mkdir(bin);
    await fs.copyFile(process.execPath, path.join(bin, 'codex.exe'), require('node:fs').constants.COPYFILE_EXCL);
    await fs.writeFile(path.join(profile, 'settings.json'), JSON.stringify({ lastDirectory: workspace }), { flag: 'wx' });
    const env = {};
    for (const name of ['SystemRoot', 'WINDIR', 'COMSPEC', 'PATHEXT']) if (process.env[name]) env[name] = process.env[name];
    env.PATH = [bin, path.join(process.env.SystemRoot || 'C:\\Windows', 'System32')].join(path.delimiter);
    env.USERPROFILE = profile;
    env.APPDATA = profile;
    env.LOCALAPPDATA = profile;
    env.TEMP = profile;
    env.TMP = profile;
    const port = await getPort();
    const entry = observeWindow ? path.join(__dirname, 'window-observer.cjs') : '.';
    const args = [entry, `--user-data-dir=${profile}`, `--remote-debugging-port=${port}`];
    if (explicitShow) args.push('--orcaver-observe-show');
    if (disableThrottling) args.push('--orcaver-observe-disable-throttling');
    child = spawn(require('electron'), args, {
      cwd: path.join(__dirname, '..'), windowsHide: !visible, stdio: ['ignore', 'ignore', 'pipe'], env
    });
    lifecycle = observeChild(child);
    child.diagnostics = '';
    child.stderr.on('data', chunk => { child.diagnostics = (child.diagnostics + chunk.toString()).slice(-8192); });
    url = await inspectPage(port, child, lifecycle);
    const initial = await waitForReady(url, lifecycle);
    assert.equal(initial.selected, workspace);
    // Only booleans/counts from the mock terminal are retained, never output text.
    await evaluate(url, `(() => {
      window.__cspProbe = { violations: 0, dataEvents: 0, markerFromPty: false, tail: '', rafObserved: false,
        writes: 0, writeCallbacks: 0, markerWritten: false, markerCallback: false, writeTail: '', intersection: null };
      document.addEventListener('securitypolicyviolation', e => { if (e.effectiveDirective.startsWith('style-src')) window.__cspProbe.violations++; });
      if (typeof Terminal === 'undefined' || typeof Terminal.prototype.write !== 'function') throw new Error('Missing terminal write method');
      const originalWrite = Terminal.prototype.write;
      Terminal.prototype.write = function(data, callback) {
        const probe = window.__cspProbe;
        probe.writes++;
        probe.termRef = this;
        const combined = probe.writeTail + (typeof data === 'string' ? data : '');
        const markerHere = combined.includes('ORCAVER_CSP_RENDER_MARKER');
        if (markerHere) probe.markerWritten = true;
        probe.writeTail = combined.slice(-64);
        return originalWrite.call(this, data, () => {
          probe.writeCallbacks++;
          if (markerHere) probe.markerCallback = true;
          if (typeof callback === 'function') callback();
        });
      };
      const xtermScreen = document.querySelector('.xterm-screen');
      if (xtermScreen) {
        window.__cspProbe.observer = new IntersectionObserver(entries => {
          const entry = entries.find(item => item.target === xtermScreen);
          if (entry) window.__cspProbe.intersection = { isIntersecting: entry.isIntersecting, ratio: entry.intersectionRatio };
        });
        window.__cspProbe.observer.observe(xtermScreen);
      }
      window.terminal.onEvent(e => {
        if (e.type === 'data' && typeof e.payload === 'string') {
          window.__cspProbe.dataEvents++;
          const combined = window.__cspProbe.tail + e.payload;
          if (combined.includes('ORCAVER_CSP_RENDER_MARKER')) window.__cspProbe.markerFromPty = true;
          window.__cspProbe.tail = combined.slice(-64);
        }
      });
      // A fixed harmless style checks style-src-elem without enabling inline scripts.
      const style = document.createElement('style');
      style.textContent = '.orcaver-csp-probe { color: rgb(1, 2, 3); }';
      document.head.appendChild(style);
      window.__cspProbe.harmlessStyleAccepted = !!style.sheet;
      style.remove();
      return true;
    })()`);
    if (visible) {
      // In observation mode avoid activating/showing the window unless explicitly requested.
      if (!observeWindow || explicitShow) await key(url, 'Page.bringToFront', {});
      // The throttling experiment intentionally proceeds even if the host reports hidden.
      if (!disableThrottling) await waitUntil(url, lifecycle, `document.visibilityState === 'visible'`, 'visible Electron window');
    }
    await evaluate(url, `(() => { const b = document.querySelector('#terminal-start'); if (!b || b.disabled) throw new Error('Terminal start unavailable'); b.click(); return true; })()`);
    await waitUntil(url, lifecycle, `document.querySelector('#terminal-status')?.textContent?.includes('実行中') === true`, 'mock terminal start');
    await evaluate(url, `(() => {
      const screen = document.querySelector('#terminal-screen');
      if (!screen) throw new Error('Missing terminal screen');
      const rect = screen.getBoundingClientRect(), style = getComputedStyle(screen);
      window.__cspProbe.beforeScroll = { top: rect.top, bottom: rect.bottom, width: rect.width, height: rect.height,
        viewportHeight: innerHeight, display: style.display, visibility: style.visibility,
        intersectsViewport: rect.bottom > 0 && rect.top < innerHeight && rect.right > 0 && rect.left < innerWidth };
      screen.scrollIntoView({ block: 'center' });
      return true;
    })()`);
    // Hidden/throttled Electron windows may never deliver requestAnimationFrame.
    await sleep(500);
    await evaluate(url, `(() => {
      const screen = document.querySelector('#terminal-screen');
      if (!screen) throw new Error('Missing terminal screen');
      const rect = screen.getBoundingClientRect(), style = getComputedStyle(screen);
      window.__cspProbe.afterScroll = { top: rect.top, bottom: rect.bottom, width: rect.width, height: rect.height,
        viewportHeight: innerHeight, display: style.display, visibility: style.visibility,
        intersectsViewport: rect.bottom > 0 && rect.top < innerHeight && rect.right > 0 && rect.left < innerWidth };
      requestAnimationFrame(() => { window.__cspProbe.rafObserved = true; });
      return true;
    })()`);
    // Observe rAF from the Node process with a deadline, never await a renderer timer.
    await sleep(1500);
    // The contiguous marker must come from REPL output, not terminal input echo.
    await typeCommand(url, "console.log('ORCAVER_'+'CSP_RENDER_MARKER')");
    await waitUntil(url, lifecycle, `document.querySelector('.xterm-rows')?.textContent?.includes('ORCAVER_CSP_RENDER_MARKER') === true`, 'mock output');
    const styles = await evaluate(url, `(() => {
      const node = document.querySelector('.xterm-rows');
      const styles = [...document.querySelectorAll('#terminal-screen .xterm style')];
      const rect = node?.getBoundingClientRect();
      const buffer = window.__cspProbe?.termRef?.buffer?.active;
      let markerInBuffer = false;
      if (buffer) for (let i = Math.max(0, buffer.length - 5000); i < buffer.length; i++) {
        if (buffer.getLine(i)?.translateToString(true).includes('ORCAVER_CSP_RENDER_MARKER')) { markerInBuffer = true; break; }
      }
      return { count: styles.length, blocked: styles.filter(s => !s.sheet).length,
        width: rect?.width ?? 0, height: rect?.height ?? 0,
        foreground: node ? getComputedStyle(node).color : null,
        cspViolations: window.__cspProbe?.violations ?? null,
        harmlessStyleAccepted: window.__cspProbe?.harmlessStyleAccepted ?? null,
        dataEvents: window.__cspProbe?.dataEvents ?? null, markerFromPty: window.__cspProbe?.markerFromPty ?? null,
        beforeScroll: window.__cspProbe?.beforeScroll ?? null, afterScroll: window.__cspProbe?.afterScroll ?? null,
        visibilityState: document.visibilityState, hasFocus: document.hasFocus(), rafObserved: window.__cspProbe?.rafObserved ?? null,
        writes: window.__cspProbe?.writes ?? null, writeCallbacks: window.__cspProbe?.writeCallbacks ?? null,
        markerWritten: window.__cspProbe?.markerWritten ?? null, markerCallback: window.__cspProbe?.markerCallback ?? null, markerInBuffer,
        intersection: window.__cspProbe?.intersection ?? null };
    })()`);
    assert.ok(styles.count > 0, 'Expected xterm runtime style elements');
    await typeCommand(url, '.exit');
    await waitUntil(url, lifecycle, `document.querySelector('#terminal-status')?.textContent?.startsWith('端末は終了しました（コード 0）') === true`, 'mock PTY exit');
    if (!styles.harmlessStyleAccepted || styles.blocked || styles.cspViolations) throw new Error('CSP blocked one or more required style elements');
    if (!styles.width || !styles.height) throw new Error('xterm rendering area is empty');
    const scope = disableThrottling ? 'test bootstrap: background throttling disabled; not production-rendering proof' : 'normal application settings';
    console.log(`Mock terminal input/output and PTY exit confirmed (${scope}); ${JSON.stringify(styles)}`);
  } catch (error) {
    primary = error;
    if (observeWindow && child?.diagnostics) {
      // Only test observer's fixed-category data; discard arbitrary Electron stderr.
      for (const line of child.diagnostics.split(/\r?\n/)) {
        if (/^ORCAVER_(?:WINDOW|RENDERER) \{/.test(line)) console.error(line);
      }
    }
    if (url && lifecycle && !lifecycle.outcome) {
      try {
        const facts = await evaluate(url, `(() => {
          const rows = document.querySelector('.xterm-rows');
          const screen = document.querySelector('.xterm-screen');
          const styles = [...document.querySelectorAll('#terminal-screen .xterm style')];
          const box = rows?.getBoundingClientRect();
          const status = document.querySelector('#terminal-status')?.textContent || '';
          const buffer = window.__cspProbe?.termRef?.buffer?.active;
          let markerInBuffer = false;
          if (buffer) for (let i = Math.max(0, buffer.length - 5000); i < buffer.length; i++) {
            if (buffer.getLine(i)?.translateToString(true).includes('ORCAVER_CSP_RENDER_MARKER')) { markerInBuffer = true; break; }
          }
          return { styleCount: styles.length, blockedStyles: styles.filter(s => !s.sheet).length,
            rowCount: rows?.children.length ?? 0, rowWidth: box?.width ?? 0, rowHeight: box?.height ?? 0,
            markerInRows: !!rows?.textContent?.includes('ORCAVER_CSP_RENDER_MARKER'),
            inputEchoInRows: !!rows?.textContent?.includes("console.log('ORCAVER_'"),
            screenDisplay: screen ? getComputedStyle(screen).display : null,
            screenColor: screen ? getComputedStyle(screen).color : null,
            statusRunning: status.includes('実行中'), statusExited: status.startsWith('端末は終了しました'),
            cspViolations: window.__cspProbe?.violations ?? null, dataEvents: window.__cspProbe?.dataEvents ?? null,
            harmlessStyleAccepted: window.__cspProbe?.harmlessStyleAccepted ?? null,
            beforeScroll: window.__cspProbe?.beforeScroll ?? null, afterScroll: window.__cspProbe?.afterScroll ?? null,
            visibilityState: document.visibilityState, hasFocus: document.hasFocus(), rafObserved: window.__cspProbe?.rafObserved ?? null,
            markerFromPty: window.__cspProbe?.markerFromPty ?? null,
            writes: window.__cspProbe?.writes ?? null, writeCallbacks: window.__cspProbe?.writeCallbacks ?? null,
            markerWritten: window.__cspProbe?.markerWritten ?? null, markerCallback: window.__cspProbe?.markerCallback ?? null,
            markerInBuffer, intersection: window.__cspProbe?.intersection ?? null };
        })()`);
        console.error(`Mock terminal diagnostic: ${JSON.stringify(facts)}`);
      } catch { console.error('Mock terminal diagnostic unavailable'); }
    }
  } finally {
    if (url && lifecycle && !lifecycle.outcome) {
      try {
        await evaluate(url, `(() => { const b = document.querySelector('#terminal-stop'); if (b && !b.disabled) b.click(); return true; })()`);
        for (let i = 0; i < 50; i++) {
          if (await evaluate(url, `!!document.querySelector('#terminal-acknowledge') && !document.querySelector('#terminal-acknowledge').disabled`)) break;
          await sleep(100);
        }
      } catch { /* Retain profile: terminal shutdown is not proven. */ }
    }
    if (lifecycle) await lifecycle.stop();
    console.error(`Diagnostic profile retained: ${profile}`);
  }
  if (primary) throw primary;
}
main().catch(error => { console.error(error.message); process.exitCode = 1; });
