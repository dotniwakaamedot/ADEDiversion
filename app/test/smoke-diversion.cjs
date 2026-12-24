// Read-only GUI smoke: repo and probe must already exist. No repository files are created or changed.
const { spawn } = require('node:child_process');
const fs = require('node:fs/promises');
const path = require('node:path');
const assert = require('node:assert/strict');
const { observeChild } = require('./child-lifecycle.cjs');
const { createProfile } = require('./smoke-profile.cjs');
const { getPort, inspectPage, evaluate, waitForReady } = require('./smoke.cjs');

const pause = ms => new Promise(resolve => setTimeout(resolve, ms));

async function validateInputs(repoArgument, probeArgument) {
  if (!repoArgument || !path.isAbsolute(repoArgument) || !probeArgument || path.isAbsolute(probeArgument) ||
      probeArgument.split(/[\\/]/).some(part => !part || part === '.' || part === '..')) {
    throw new Error('Usage: smoke:diversion -- <absolute repository path> <relative probe directory>');
  }
  const repo = await fs.realpath(repoArgument);
  if (!(await fs.stat(repo)).isDirectory()) throw new Error('Repository is not a directory');
  const probe = await fs.realpath(path.join(repo, probeArgument));
  const relative = path.relative(repo, probe);
  if (!relative || relative === '..' || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative)) throw new Error('Probe must remain inside repository');
  const textFile = path.join(probe, '日本語 sample.txt');
  const binaryFile = path.join(probe, 'sample.bin');
  for (const file of [textFile, binaryFile]) {
    const stat = await fs.lstat(file);
    if (!stat.isFile() || stat.isSymbolicLink()) throw new Error('Probe file is not a regular file');
  }
  const contents = await fs.readFile(textFile, 'utf8');
  if (contents.length > 65536) throw new Error('Probe text is too large');
  const marker = contents.split(/\r?\n/).find(line => line.length > 0);
  if (!marker) throw new Error('Probe text must have a nonempty line');
  return { repo, probeRelative: relative.split(path.sep).join('/'), marker };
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

async function main() {
  const inputs = await validateInputs(process.argv[2], process.argv[3]);
  const owned = await createProfile(path.join(__dirname, '..'));
  let lifecycle;
  try {
    await fs.writeFile(path.join(owned.profile, 'settings.json'), JSON.stringify({ lastDirectory: inputs.repo }));
    const port = await getPort();
    const environment = { ...process.env };
    delete environment.ELECTRON_RUN_AS_NODE;
    const child = spawn(require('electron'), ['.', `--user-data-dir=${owned.profile}`, `--remote-debugging-port=${port}`], {
      cwd: path.join(__dirname, '..'), windowsHide: true, stdio: ['ignore', 'ignore', 'ignore'], env: environment
    });
    lifecycle = observeChild(child);
    child.diagnostics = ''; // Do not expose repository data or CLI output through diagnostic logs.
    const url = await inspectPage(port, child, lifecycle);
    const initial = await waitForReady(url, lifecycle);
    assert.equal(initial.selected, inputs.repo, 'The selected repository was not restored');
    assert.equal(initial.node, 'undefined', 'Renderer unexpectedly exposes Node');
    await evaluate(url, `(() => { const button = document.querySelector('#refresh'); if (!button || button.disabled) throw new Error('Refresh unavailable'); button.click(); return true; })()`);
    const textPath = `${inputs.probeRelative}/日本語 sample.txt`;
    const binaryPath = `${inputs.probeRelative}/sample.bin`;
    const list = await poll(url, lifecycle, `(() => {
      const refresh = document.querySelector('#refresh');
      const result = document.querySelector('#read-status')?.textContent || '';
      if (!refresh || refresh.disabled || result.includes('取得中')) return { done: false };
      if (!result.startsWith('取得しました')) return { error: 'Diversion の取得が完了しませんでした' };
      const items = [...document.querySelectorAll('#file-list button')];
      const text = items.filter(item => item.textContent === ${JSON.stringify(`A ${textPath}`)} && !item.disabled);
      const binary = items.filter(item => item.textContent === ${JSON.stringify(`A ${binaryPath}`)} && !item.disabled);
      return { done: true, statusVisible: !!document.querySelector('#dv-status')?.textContent,
        changesVisible: !!document.querySelector('#dv-changes')?.textContent, textCount: text.length, binaryCount: binary.length };
    })()`, '変更一覧を取得');
    assert.equal(list.statusVisible, true);
    assert.equal(list.changesVisible, true);
    assert.equal(list.textCount, 1, 'Text probe is not uniquely selectable');
    assert.equal(list.binaryCount, 1, 'Binary probe is not uniquely selectable');

    async function selectProbe(relative, binary) {
      await evaluate(url, `(() => {
        const items = [...document.querySelectorAll('#file-list button')].filter(item => item.textContent === ${JSON.stringify(`A ${relative}`)} && !item.disabled);
        if (items.length !== 1) throw new Error('Probe unavailable'); items[0].click(); return true;
      })()`);
      const result = await poll(url, lifecycle, `(() => {
        const status = document.querySelector('#file-diff-status')?.textContent || '';
        if (!status || status.includes('取得中')) return { done: false };
        const output = document.querySelector('#file-diff')?.textContent || '';
        return { done: true, nonempty: output.includes('diff --git '),
          marker: output.includes(${JSON.stringify(inputs.marker)}), binary: status.includes('バイナリ差分は表示に対応していません') && output.includes('Binary files ') };
      })()`, binary ? 'バイナリ差分を取得' : 'テキスト差分を取得');
      assert.equal(result.nonempty, true, 'Expected diff header was absent');
      if (binary) assert.equal(result.binary, true, 'Binary unsupported indicator was absent');
      else assert.equal(result.marker, true, 'Expected text probe was absent from diff');
    }
    await selectProbe(textPath, false);
    await selectProbe(binaryPath, true);
    console.log('Electron GUI: 状態・変更一覧・専用テキスト差分・バイナリ非対応を確認');
  } finally {
    if (lifecycle) await lifecycle.stop();
    console.error(`Smoke profile retained: ${owned.profile}`);
  }
}

if (require.main === module) main().catch(error => { console.error(error.message); process.exitCode = 1; });
module.exports = { validateInputs };
