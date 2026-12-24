// Read-only GUI check: the explicitly supplied worktree must already have an unresolved merge.
// The CLI output and file contents are never printed by this script.
const { spawn } = require('node:child_process');
const fs = require('node:fs/promises');
const path = require('node:path');
const assert = require('node:assert/strict');
const { observeChild } = require('./child-lifecycle.cjs');
const { createProfile } = require('./smoke-profile.cjs');
const { getPort, inspectPage, evaluate, waitForReady } = require('./smoke.cjs');
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));

// This pure function is also serialized into the renderer: it returns only booleans,
// never the contents of the user's status or the diff.
function summarizeView(status, readStatus, listStatus, changes, visible) {
  const cleanNotice = 'CLI は変更なしと報告';
  return {
    unresolved: /\b[1-9]\d* unresolved merge\(s\)/u.test(status),
    statusVisible: visible,
    cleanShown: readStatus.includes(cleanNotice) || listStatus.includes(cleanNotice),
    noChangesRaw: /^No changes detected(?:\r?\n)?$/u.test(changes),
    completed: readStatus.startsWith('取得しました')
  };
}

async function main() {
  const argument = process.argv[2];
  if (!argument || !path.isAbsolute(argument)) throw new Error('Usage: node test/smoke-unresolved-merge.cjs <absolute worktree path>');
  const root = await fs.realpath(argument);
  if (!(await fs.stat(root)).isDirectory()) throw new Error('Worktree is not a directory');
  const owned = await createProfile(path.join(__dirname, '..'));
  let lifecycle;
  try {
    await fs.writeFile(path.join(owned.profile, 'settings.json'), JSON.stringify({ lastDirectory: root }));
    const port = await getPort();
    const env = { ...process.env };
    delete env.ELECTRON_RUN_AS_NODE;
    const child = spawn(require('electron'), ['.', `--user-data-dir=${owned.profile}`, `--remote-debugging-port=${port}`], {
      cwd: path.join(__dirname, '..'), windowsHide: true, stdio: ['ignore', 'ignore', 'ignore'], env
    });
    lifecycle = observeChild(child);
    child.diagnostics = '';
    const url = await inspectPage(port, child, lifecycle);
    const initial = await waitForReady(url, lifecycle);
    assert.ok(initial.selected === root, 'Worktree was not restored');
    assert.equal(initial.node, 'undefined', 'Renderer unexpectedly exposes Node');
    await evaluate(url, `(() => { const button = document.querySelector('#refresh'); if (!button || button.disabled) throw new Error('Refresh unavailable'); button.click(); return true; })()`);
    let result;
    for (let attempt = 0; attempt < 600; attempt++) {
      if (lifecycle.outcome) throw new Error('Electron exited while loading Diversion status');
      result = await evaluate(url, `(() => {
        const refresh = document.querySelector('#refresh');
        const readStatus = document.querySelector('#read-status')?.textContent || '';
        const element = document.querySelector('#dv-status');
        const list = document.querySelector('#file-list-status');
        const changes = document.querySelector('#dv-changes');
        if (!refresh || refresh.disabled || readStatus.includes('取得中') || !element || !list || !changes) return { done: false };
        const style = getComputedStyle(element);
        const summary = (${summarizeView.toString()})(element.textContent || '', readStatus, list.textContent || '', changes.textContent || '', style.display !== 'none' && style.visibility !== 'hidden');
        return { done: true, ...summary };
      })()`);
      if (result?.done) break;
      await pause(100);
    }
    assert.ok(result?.done, 'Diversion status did not become ready');
    assert.equal(result.completed, true, 'Status retrieval was not completed');
    assert.equal(result.unresolved, true, 'Unresolved merge was not present in status');
    assert.equal(result.statusVisible, true, 'Unresolved status was not visible');
    assert.equal(result.noChangesRaw, true, 'Expected empty raw diff was not present');
    assert.equal(result.cleanShown, false, 'The UI incorrectly reported a clean workspace');
    console.log('Electron GUI: 未解決 merge を表示し、変更なしとは表示しないことを確認');
  } finally {
    // Leave profile intact if the owned Electron process cannot be confirmed stopped.
    if (lifecycle) await lifecycle.stop();
    console.error(`Smoke profile retained: ${owned.profile}`);
  }
}

if (require.main === module) main().catch(error => { console.error(error.message); process.exitCode = 1; });
module.exports = { summarizeView };
