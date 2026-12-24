'use strict';
// Read-only checks around the real, manually operated Issue #8 scenario.
const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { spawnSync } = require('node:child_process');

const repo = path.join(__dirname, '..');
const results = path.join(repo, 'app', 'test-results');
const trial = path.join(results, 'dv-clean-20000101-000001');
const fixture = '__codex_issue6_baseline_20000101_000002';
const target = fixture + '/before.txt';
const marker = 'ORCAVER-MVP-20261128';
const original = Buffer.from('baseline before\n');
const changed = Buffer.from('baseline before\n' + marker + '\n');
const dv = path.join(process.env.USERPROFILE ?? '', '.diversion', 'bin', 'dv.exe');
const retained = {
  original: path.join(repo, '..', 'DiversionSample'),
  renameDelete: path.join(results, 'dv-worktree-20000101-000002'),
  branchA: path.join(results, 'dv-merge-a-20000101-000004'),
  branchB: path.join(results, 'dv-merge-b-20000101-000004'),
};
const sha = bytes => createHash('sha256').update(bytes).digest('hex');

function check(ok, message) {
  if (!ok) throw new Error(message);
}

function inspectDirectory(directory) {
  let current = path.resolve(directory);
  for (;;) {
    const info = fs.lstatSync(current);
    check(info.isDirectory() && !info.isSymbolicLink(), 'Unsafe directory chain');
    const parent = path.dirname(current);
    if (parent === current) break;
    current = parent;
  }
}

function runDv(cwd, args) {
  const result = spawnSync(dv, args, {
    cwd, windowsHide: true, timeout: 15000, maxBuffer: 2 * 1024 * 1024,
  });
  check(!result.error && result.status === 0 && result.stderr?.length === 0,
    'Diversion read failed for ' + args[0]);
  return result.stdout;
}

function lines(bytes) {
  return bytes.toString('utf8').split(/\r?\n/u).filter(Boolean);
}

function workspaceRef(status) {
  const refs = status.filter(line => /^(?:On branch |Detached from branch$|Cloud workspace is over commit dv\.commit\.\d+$)/u.test(line));
  check(refs.length === 2 && /^(?:Detached from branch$|On branch )/u.test(refs[0]) &&
    /^Cloud workspace is over commit dv\.commit\.\d+$/u.test(refs[1]), 'Unrecognized workspace reference');
  return refs;
}

function workspaceView(cwd) {
  inspectDirectory(path.join(cwd, '.diversion'));
  const status = lines(runDv(cwd, ['status', '--nowait', '--no-limit']));
  const diff = runDv(cwd, ['diff', '--name-status', '--color', 'never']);
  return { status, diff, refs: workspaceRef(status) };
}

function fixtureFiles() {
  inspectDirectory(path.join(trial, fixture));
  const rootNames = fs.readdirSync(trial).sort();
  check(JSON.stringify(rootNames) === JSON.stringify(['.diversion', '.dvignore', 'AGENTS.md', 'CLAUDE.md', fixture].sort()),
    'Dedicated workspace contains unexpected entries');
  check(JSON.stringify(fs.readdirSync(path.join(trial, fixture)).sort()) === JSON.stringify(['before.txt', 'delete.txt']),
    'Probe directory contains unexpected entries');
  const files = {};
  for (const relative of ['.dvignore', 'AGENTS.md', 'CLAUDE.md', target, fixture + '/delete.txt']) {
    const file = path.join(trial, relative);
    const info = fs.lstatSync(file);
    check(info.isFile() && info.nlink === 1 && info.size <= 64 * 1024, 'Unexpected fixture file type or size');
    files[relative] = sha(fs.readFileSync(file));
  }
  return files;
}

function snapshot(phase) {
  check(process.platform === 'win32' && path.isAbsolute(dv) && fs.statSync(dv).isFile(), 'Native Windows Diversion CLI required');
  inspectDirectory(path.dirname(dv));
  inspectDirectory(path.join(trial, '.diversion'));
  check(runDv(trial, ['--version']).toString('utf8').trim() === 'v1.6.1469', 'Revalidate the installed Diversion version');
  const [sync, recent, ...extraSyncLines] = lines(runDv(trial, ['status', '--sync-only']));
  const recentTarget = `Recently synced: ${target} (modified locally) at `;
  // This version adds a timestamped receipt after syncing the edited test file.
  check(sync === 'Sync complete' && extraSyncLines.length === 0 &&
    (recent === undefined || recent.startsWith(recentTarget) &&
      /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}(?:\.\d{1,9})?$/u.test(recent.slice(recentTarget.length))),
    'Dedicated workspace sync is not complete');
  const files = fixtureFiles();
  const view = workspaceView(trial);
  check(view.refs[0] === 'Detached from branch' && view.refs[1] === 'Cloud workspace is over commit dv.commit.2',
    'Dedicated workspace reference changed');
  const after = phase === 'after';
  if (!after) check(view.status.length === 5 && view.status[4] === 'Your workspace has no changes.',
    'Dedicated workspace status is not clean');
  const expectedList = after ? 'M\t' + target : 'No changes detected';
  check(lines(view.diff).join('\n') === expectedList, 'Unexpected full Diversion change list');
  check(files[target] === sha(after ? changed : original), 'Unexpected probe file content');
  if (after) {
    const diff = lines(runDv(trial, ['diff', '--color', 'never', '--', target]));
    check(diff[0] === 'diff --git a/' + target + ' b/' + target && diff.includes('+' + marker),
      'Expected probe diff was not reported');
  }
  const outside = {};
  for (const [name, cwd] of Object.entries(retained)) {
    const other = workspaceView(cwd);
    outside[name] = { reference: sha(other.refs.join('\n')), diff: sha(other.diff) };
  }
  const branchHeads = {};
  for (const branch of ['a', 'b']) {
    const name = 'codex-merge-' + branch + '-20000101-000004';
    const refs = lines(runDv(trial, ['show', name, '--name-status']))
      .map(line => /^commit (dv\.commit\.\d+)(?:\s|$)/u.exec(line))
      .filter(Boolean);
    const expected = branch === 'a' ? 'dv.commit.6' : 'dv.commit.7';
    check(refs.length === 1 && refs[0][1] === expected, 'Existing test branch head changed');
    branchHeads[branch] = refs[0][1];
  }
  return { schema: 1, files, outside, branchHeads };
}

function main(args) {
  const [phase, id] = args;
  const before = phase === 'before' && args.length === 1;
  check(before || phase === 'after' && args.length === 2 && /^mvp-dv-[a-zA-Z0-9]{6}$/u.test(id),
    'Use before or after <baseline-id>');
  if (before) {
    const baseline = snapshot(phase);
    inspectDirectory(results);
    const directory = fs.mkdtempSync(path.join(results, 'mvp-dv-'));
    fs.writeFileSync(path.join(directory, 'baseline.json'), JSON.stringify(baseline) + '\n', { flag: 'wx' });
    console.log('PASS: clean baseline ' + path.basename(directory));
    return;
  }
  const directory = path.join(results, id);
  inspectDirectory(directory);
  const record = path.join(directory, 'baseline.json');
  const info = fs.lstatSync(record);
  check(info.isFile() && info.nlink === 1 && info.size < 4096, 'Invalid baseline file');
  const baseline = JSON.parse(fs.readFileSync(record, 'utf8'));
  check(baseline?.schema === 1, 'Capture a baseline using the current script');
  const observed = snapshot(phase);
  observed.files[target] = sha(original);
  check(JSON.stringify(observed) === JSON.stringify(baseline), 'A non-target file or retained workspace changed');
  console.log('PASS: expected probe modification and unchanged retained workspace references and lists');
}

try {
  main(process.argv.slice(2));
} catch (error) {
  console.error(error.code ? 'FAIL: baseline input unavailable (' + error.code + ')' : 'FAIL: ' + error.message);
  process.exitCode = 1;
}
