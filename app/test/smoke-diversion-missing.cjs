// Read-only GUI check. All PATH changes and files are confined to this child and its profile.
const { spawn } = require('node:child_process');
const fs = require('node:fs/promises');
const path = require('node:path');
const assert = require('node:assert/strict');
const { observeChild } = require('./child-lifecycle.cjs');
const { createProfile } = require('./smoke-profile.cjs');
const { getPort, inspectPage, evaluate, waitForReady } = require('./smoke.cjs');
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));

function isolatedEnvironment(source, emptyDirectory) {
  if (!path.isAbsolute(emptyDirectory)) throw new Error('Isolated PATH must be absolute');
  const env = {};
  for (const [key, value] of Object.entries(source)) {
    if (key.toLowerCase() !== 'path' && key.toLowerCase() !== 'electron_run_as_node') env[key] = value;
  }
  env.PATH = emptyDirectory;
  return env;
}

// Evaluated inside the renderer; only booleans return to the caller.
function summarizeView(status, readStatus, listStatus) {
  return {
    missingNotice: status.includes('Diversion CLI を起動できません') && status.includes('PATH'),
    incomplete: readStatus.includes('取得は完了していません'),
    cleanShown: readStatus.includes('CLI は変更なしと報告') || listStatus.includes('CLI は変更なしと報告')
  };
}

async function main() {
  const argument = process.argv[2];
  if (!argument || !path.isAbsolute(argument)) throw new Error('Usage: node test/smoke-diversion-missing.cjs <absolute Diversion worktree path>');
  const root = await fs.realpath(argument);
  if (!(await fs.stat(root)).isDirectory()) throw new Error('Worktree is not a directory');
  const owned = await createProfile(path.join(__dirname, '..'));
  let lifecycle;
  try {
    await fs.writeFile(path.join(owned.profile, 'settings.json'), JSON.stringify({ lastDirectory: root }));
    const emptyDirectory = path.join(owned.profile, 'empty-bin');
    await fs.mkdir(emptyDirectory);
    assert.deepEqual(await fs.readdir(emptyDirectory), [], 'Isolated PATH is not empty');
    const env = isolatedEnvironment(process.env, emptyDirectory);
    const port = await getPort();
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
      if (lifecycle.outcome) throw new Error('Electron exited while checking missing CLI');
      result = await evaluate(url, `(() => {
        const refresh = document.querySelector('#refresh');
        const status = document.querySelector('#dv-status');
        const readStatus = document.querySelector('#read-status');
        const listStatus = document.querySelector('#file-list-status');
        if (!refresh || refresh.disabled || !status || !readStatus || !listStatus || readStatus.textContent.includes('取得中')) return { done: false };
        return { done: true, ...(${summarizeView.toString()})(status.textContent || '', readStatus.textContent || '', listStatus.textContent || '') };
      })()`);
      if (result?.done) break;
      await pause(100);
    }
    assert.ok(result?.done, 'Missing CLI result did not become ready');
    assert.equal(result.missingNotice, true, 'Missing CLI notice was not shown');
    assert.equal(result.incomplete, true, 'Failed retrieval was not reported');
    assert.equal(result.cleanShown, false, 'Failed retrieval was reported as clean');
    console.log('Electron GUI: Diversion CLI 不在の通知と変更なし表示の抑止を確認');
  } finally {
    // A profile is retained if termination cannot be confirmed.
    if (lifecycle) await lifecycle.stop();
    console.error(`Smoke profile retained: ${owned.profile}`);
  }
}

if (require.main === module) main().catch(error => { console.error(error.message); process.exitCode = 1; });
module.exports = { isolatedEnvironment, summarizeView };
