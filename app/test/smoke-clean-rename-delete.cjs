// Read-only GUI verification against two pre-existing, explicitly supplied worktrees.
// This script never creates, modifies or deletes files in either Diversion worktree.
const { spawn } = require('node:child_process');
const fs = require('node:fs/promises');
const path = require('node:path');
const assert = require('node:assert/strict');
const { observeChild } = require('./child-lifecycle.cjs');
const { createProfile } = require('./smoke-profile.cjs');
const { getPort, inspectPage, evaluate, waitForReady } = require('./smoke.cjs');

const pause = ms => new Promise(resolve => setTimeout(resolve, ms));

async function verifyInputs(cleanArg, changedArg, probeArg) {
  if (!cleanArg || !changedArg || !path.isAbsolute(cleanArg) || !path.isAbsolute(changedArg) ||
      !probeArg || path.isAbsolute(probeArg) || probeArg.split(/[\\/]/).some(part => !part || part === '.' || part === '..')) {
    throw new Error('Usage: node test/smoke-clean-rename-delete.cjs <absolute clean worktree> <absolute R/D worktree> <relative probe directory>');
  }
  const clean = await fs.realpath(cleanArg);
  const changed = await fs.realpath(changedArg);
  if (clean.toLowerCase() === changed.toLowerCase()) throw new Error('Worktrees must be different');
  for (const root of [clean, changed]) {
    if (!(await fs.stat(root)).isDirectory()) throw new Error('Worktree is not a directory');
    const probe = await fs.realpath(path.join(root, probeArg));
    const relative = path.relative(root, probe);
    if (!relative || relative === '..' || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative)) {
      throw new Error('Probe must remain inside its worktree');
    }
  }
  const after = path.join(changed, probeArg, 'after.txt');
  const afterInfo = await fs.lstat(after);
  if (!afterInfo.isFile() || afterInfo.isSymbolicLink() || afterInfo.size > 65536) throw new Error('Invalid renamed probe');
  const marker = (await fs.readFile(after, 'utf8')).split(/\r?\n/u).filter(Boolean).at(-1);
  if (!marker) throw new Error('Renamed probe has no text');
  return { clean, changed, probe: probeArg.split(/[\\/]/).join('/'), marker };
}

async function poll(url, lifecycle, expression, description, attempts = 600) {
  for (let attempt = 0; attempt < attempts; attempt++) {
    if (lifecycle.outcome) throw new Error(`Electron exited while ${description}`);
    const result = await evaluate(url, expression);
    if (result?.error) throw new Error(`${description}: ${result.error}`);
    if (result?.done) return result;
    await pause(100);
  }
  throw new Error(`Timed out while ${description}`);
}

async function withWorktree(root, run) {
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
    child.diagnostics = ''; // Never publish CLI output, file content, or environment in smoke logs.
    const url = await inspectPage(port, child, lifecycle);
    const initial = await waitForReady(url, lifecycle);
    assert.ok(initial.selected === root, 'Selected worktree was not restored');
    assert.equal(initial.node, 'undefined', 'Renderer unexpectedly exposes Node');
    await evaluate(url, `(() => { const button = document.querySelector('#refresh'); if (!button || button.disabled) throw new Error('Refresh unavailable'); button.click(); return true; })()`);
    await run(url, lifecycle);
  } finally {
    // Do not delete a profile if process termination is unconfirmed.
    if (lifecycle) await lifecycle.stop();
    console.error(`Smoke profile retained: ${owned.profile}`);
  }
}

async function main() {
  const input = await verifyInputs(process.argv[2], process.argv[3], process.argv[4]);
  await withWorktree(input.clean, async (url, lifecycle) => {
    const result = await poll(url, lifecycle, `(() => {
      const refresh = document.querySelector('#refresh');
      const status = document.querySelector('#read-status')?.textContent || '';
      if (!refresh || refresh.disabled || status.includes('取得中')) return { done: false };
      return { done: true,
        limited: status.includes('追跡対象について CLI は変更なしと報告') && status.includes('無視されたファイル') && status.includes('非原子的'),
        emptyList: document.querySelectorAll('#file-list button').length === 0,
        expectedRaw: /^No changes detected(?:\\r?\\n)?$/u.test(document.querySelector('#dv-changes')?.textContent || '') };
    })()`, 'クリーン領域を検証');
    assert.equal(result.limited, true, '限定された変更なし通知がありません');
    assert.equal(result.emptyList, true, '変更一覧が空ではありません');
    assert.equal(result.expectedRaw, true, 'CLI の変更一覧が期待と異なります');
  });

  await withWorktree(input.changed, async (url, lifecycle) => {
    const oldPath = `${input.probe}/before.txt`;
    const newPath = `${input.probe}/after.txt`;
    const deletedPath = `${input.probe}/delete.txt`;
    const renameLabel = `R ${oldPath} → ${newPath}`;
    const deleteLabel = `D ${deletedPath} （削除パス・元の型不明: 差分選択不可）`;
    const list = await poll(url, lifecycle, `(() => {
      const refresh = document.querySelector('#refresh');
      const status = document.querySelector('#read-status')?.textContent || '';
      if (!refresh || refresh.disabled || status.includes('取得中')) return { done: false };
      if (!status.startsWith('取得しました')) return { error: '変更一覧の取得が完了しませんでした' };
      const buttons = [...document.querySelectorAll('#file-list button')];
      const renamed = buttons.filter(b => b.textContent === ${JSON.stringify(renameLabel)});
      const deleted = buttons.filter(b => b.textContent === ${JSON.stringify(deleteLabel)});
      return { done: true, renameSelectable: renamed.length === 1 && !renamed[0].disabled,
        deleteDisabled: deleted.length === 1 && deleted[0].disabled };
    })()`, 'R/D 一覧を検証');
    assert.equal(list.renameSelectable, true, 'R 項目を選択できません');
    assert.equal(list.deleteDisabled, true, 'D 項目が選択不可ではありません');
    await evaluate(url, `(() => {
      const matches = [...document.querySelectorAll('#file-list button')].filter(b => b.textContent === ${JSON.stringify(renameLabel)} && !b.disabled);
      if (matches.length !== 1) throw new Error('R item unavailable');
      matches[0].click(); return true;
    })()`);
    const diff = await poll(url, lifecycle, `(() => {
      const status = document.querySelector('#file-diff-status')?.textContent || '';
      if (!status || status.includes('取得中')) return { done: false };
      const text = document.querySelector('#file-diff')?.textContent || '';
      return { done: true, expected: text.includes('diff --git ') && text.includes('rename from ' + ${JSON.stringify(oldPath)}) &&
        text.includes('rename to ' + ${JSON.stringify(newPath)}) && text.includes('@@ ') && text.includes('+' + ${JSON.stringify(input.marker)}) };
    })()`, 'R 差分を検証');
    assert.equal(diff.expected, true, 'R 差分の見出し、hunk または専用ファイルの追記がありません');
  });
  console.log('Electron GUI: clean の限定表示、R の個別差分、D の選択不可を確認');
}

if (require.main === module) main().catch(error => { console.error(error.message); process.exitCode = 1; });
module.exports = { verifyInputs };
