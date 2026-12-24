// Launch an isolated Electron profile and observe its renderer through the local debugging protocol.
const { spawn } = require('node:child_process');
const fs = require('node:fs/promises');
const path = require('node:path');
const assert = require('node:assert/strict');
const { observeChild } = require('./child-lifecycle.cjs');
const { createProfile } = require('./smoke-profile.cjs');

const wait = ms => new Promise(resolve => setTimeout(resolve, ms));

// Disabled until the debugger transport is bound to the launched test process.
// Reserving and releasing a TCP port cannot establish endpoint ownership.
async function getPort() {
  throw new Error('GUI smoke disabled: CDP endpoint ownership is unverified');
}

function findExpectedPage(pages, expectedUrl) {
  return pages.find(item => item.type === 'page' && item.url === expectedUrl && item.webSocketDebuggerUrl);
}

async function inspectPage() {
  // Never connect, even when the endpoint has the expected page URL: another
  // process can claim the port and impersonate that page.
  throw new Error('GUI smoke disabled: CDP endpoint ownership is unverified');
}

async function evaluate(webSocketUrl, expression, options = {}) {
  const { WebSocketClass = WebSocket, timeoutMs = 5000 } = options;
  const socket = new WebSocketClass(webSocketUrl);
  try {
    return await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('CDP connection or evaluation timed out')), timeoutMs);
      const finish = (error, value) => {
        clearTimeout(timer);
        if (error) reject(error); else resolve(value);
      };
      socket.onopen = () => {
        try { socket.send(JSON.stringify({ id: 1, method: 'Runtime.evaluate', params: { expression, returnByValue: true, awaitPromise: true } })); }
        catch { finish(new Error('CDP send failed')); }
      };
      socket.onerror = () => finish(new Error('CDP connection failed'));
      socket.onclose = () => finish(new Error('CDP connection closed'));
      socket.onmessage = event => {
        try {
          const data = JSON.parse(event.data);
          if (data.id !== 1) return;
          if (data.error || data.result?.exceptionDetails) finish(new Error('CDP evaluation failed'));
          else finish(null, data.result.result.value);
        } catch { finish(new Error('Invalid CDP response')); }
      };
    });
  } finally { try { socket.close(); } catch { /* best effort */ } }
}

// CDP can expose the file target before the document and deferred scripts are ready.
// Missing elements are a pending state, never a successful smoke result.
async function waitForReady(url, lifecycle, evaluatePage = evaluate, pause = wait, attempts = 50) {
  let lastState;
  for (let attempt = 0; attempt < attempts; attempt++) {
    if (lifecycle.outcome) throw new Error(`Electron exited before the UI was ready: ${lifecycle.outcome.error || lifecycle.outcome.code}`);
    lastState = await evaluatePage(url, `(() => {
      const status = document.querySelector('#status');
      const selected = document.querySelector('#selected');
      const select = document.querySelector('#select');
      if (document.readyState !== 'complete' || !status || !selected || !select) return null;
      return { text: status.textContent, selected: selected.textContent, disabled: select.disabled, node: typeof require };
    })()`);
    if (lastState && lastState.disabled === false) return lastState;
    await pause(100);
  }
  throw new Error(`Electron UI did not become ready; last state: ${JSON.stringify(lastState)}`);
}

async function main() {
  const owned = await createProfile(path.join(__dirname, '..'));
  const { profile } = owned;
  const missing = path.join(profile, '日本語 空白', 'deleted');
  let child;
  let lifecycle;
  try {
    await fs.writeFile(path.join(profile, 'settings.json'), JSON.stringify({ lastDirectory: missing }));
    const port = await getPort();
    const environment = { ...process.env };
    delete environment.ELECTRON_RUN_AS_NODE;
    child = spawn(require('electron'), ['.', `--user-data-dir=${profile}`, `--remote-debugging-port=${port}`], {
      cwd: path.join(__dirname, '..'), windowsHide: true, stdio: ['ignore', 'ignore', 'pipe'], env: environment
    });
    lifecycle = observeChild(child);
    child.diagnostics = '';
    child.stderr.on('data', chunk => { child.diagnostics = (child.diagnostics + chunk.toString()).slice(-8192); });
    const url = await inspectPage(port, child, lifecycle);
    const state = await waitForReady(url, lifecycle);
    assert.match(state.text, /存在しないか/);
    assert.equal(state.selected, missing);
    assert.equal(state.disabled, false);
    assert.equal(state.node, 'undefined');
    console.log('Electron 起動・無効な保存先の通知・renderer の Node 非公開を確認');
  } catch (error) {
    if (child?.diagnostics) error.message += `\nElectron stderr (末尾):\n${child.diagnostics}`;
    throw error;
  } finally {
    if (lifecycle) await lifecycle.stop();
    console.error(`Smoke profile retained: ${owned.profile}`);
  }
}

if (require.main === module) main().catch(error => { console.error(error); process.exitCode = 1; });
module.exports = { findExpectedPage, waitForReady, inspectPage, evaluate, getPort };
