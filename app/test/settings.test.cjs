const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { Settings, validateDirectory } = require('../dist/settings.js');

test('旧設定を保全して同名の登録を直列に保存し、再指定の重複を拒否する', async t => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'orcaver-migrate-'));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const [a, b] = ['A', 'B'].map(key => path.join(root, key, '同名'));
  for (const dir of [a, b]) await fs.mkdir(dir, { recursive: true });
  const file = path.join(root, 'settings.json');
  const original = JSON.stringify({ lastDirectory: a.replaceAll('\\', '/') });
  await fs.writeFile(file, original);
  const settings = new Settings(file);
  const id = (await settings.registry()).activeProjectId;
  assert.equal(await fs.readFile(file, 'utf8'), original);
  await fs.writeFile(file + '.v1.bak', 'conflict');
  assert.equal((await settings.save(b)).status, 'error');
  assert.equal(await fs.readFile(file, 'utf8'), original);
  await fs.unlink(file + '.v1.bak');
  const rename = fs.rename;
  fs.rename = async () => { throw new Error('interrupted migration'); };
  try { assert.equal((await settings.save(b)).status, 'error'); }
  finally { fs.rename = rename; }
  assert.equal(await fs.readFile(file, 'utf8'), original);
  assert.equal((await settings.registry()).activeProjectId, id);
  const [, selected] = await Promise.all([settings.save(b), settings.save(a + path.sep)]);
  assert.equal(selected.path, a);
  assert.equal(await fs.readFile(file + '.v1.bak', 'utf8'), original);
  const state = await new Settings(file).registry();
  assert.deepEqual(state.projects.map(p => p.path), [a, b]);
  assert.equal(state.activeProjectId, id);
  assert.equal((await settings.save(b, id)).status, 'error');
  await fs.rename(a, a + '-saved');
  await fs.mkdir(a);
  assert.equal((await settings.save(a)).status, 'invalid');
  assert.deepEqual(await settings.registry(), state);
  assert.equal((await settings.save(a, id)).projectId, id);
  assert.notEqual((await settings.registry()).projects[0].identity, state.projects[0].identity);
  await settings.edit(id, 'remove');
  assert.equal((await settings.load()).status, 'empty');
  await settings.edit(state.projects[1].id, 'remove');
  assert.deepEqual((await settings.registry()).projects, []);
  assert.ok((await fs.stat(a)).isDirectory());
  for (const invalid of [{ ...state, version: 3 }, { ...state, activeProjectId: 'missing' },
    { ...state, projects: [state.projects[0], { ...state.projects[1], id }] }]) {
    const raw = JSON.stringify(invalid);
    await fs.writeFile(file, raw);
    assert.equal((await settings.save(a)).status, 'error');
    assert.equal(await fs.readFile(file, 'utf8'), raw);
  }
});

test('選択した日本語と空白を含むフォルダーを保存し再起動時に再検証する', async t => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'orcaver-settings-'));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const workspace = path.join(root, '日本語 空白');
  await fs.mkdir(workspace);
  const filename = path.join(root, 'settings', 'settings.json');
  const first = new Settings(filename);
  assert.deepEqual(await first.load(), { status: 'empty' });
  const firstProject = await first.save(workspace);
  assert.deepEqual(firstProject, { status: 'valid', path: workspace, projectId: (await first.registry()).activeProjectId });
  assert.deepEqual(await new Settings(filename).load(), firstProject);
  const other = await first.save(root);
  assert.deepEqual(other, { status: 'valid', path: root, projectId: (await first.registry()).activeProjectId });
  assert.notEqual(firstProject.projectId, other.projectId);
  assert.deepEqual(await first.save(workspace), firstProject);
  await fs.rmdir(workspace);
  assert.equal((await new Settings(filename).load()).status, 'invalid');
});

test('相対パス、存在しない場所、通常ファイルと不正な設定を区別する', async t => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'orcaver-settings-'));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const file = path.join(root, 'file');
  await fs.writeFile(file, 'not a directory');
  assert.equal((await validateDirectory('relative')).status, 'invalid');
  assert.equal((await validateDirectory(path.join(root, 'missing'))).status, 'invalid');
  assert.equal((await validateDirectory(file)).status, 'invalid');
  const settings = new Settings(file);
  assert.equal((await settings.load()).status, 'error');
  // Decoding with U+FFFD would produce valid JSON and silently migrate a different path.
  const damaged = Buffer.from(JSON.stringify({ lastDirectory: path.join(root, 'x') }));
  damaged[damaged.lastIndexOf(0x78)] = 0xff;
  await fs.writeFile(file, damaged);
  assert.equal((await settings.save(root)).status, 'error');
  assert.deepEqual(await fs.readFile(file), damaged);
  assert.deepEqual(await fs.readdir(root), ['file']);
});

test('保存に失敗した場合は成功と扱わない', async t => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'orcaver-settings-'));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const parentFile = path.join(root, 'not-a-directory');
  await fs.writeFile(parentFile, 'x');
  assert.equal((await new Settings(path.join(parentFile, 'settings.json')).save(root)).status, 'error');
});

test('フォルダーが存在しても読み取れない場合は保存・復元で無効とする', async t => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'orcaver-settings-'));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const workspace = path.join(root, 'workspace');
  await fs.mkdir(workspace);
  const filename = path.join(root, 'settings.json');
  const settings = new Settings(filename);
  assert.equal((await settings.save(root)).status, 'valid');
  const original = await fs.readFile(filename, 'utf8');
  const opendir = fs.opendir;
  fs.opendir = async (candidate, ...args) => {
    if (candidate === workspace) throw Object.assign(new Error('access denied'), { code: 'EACCES' });
    return opendir(candidate, ...args);
  };
  try {
    assert.equal((await validateDirectory(workspace)).status, 'invalid');
    assert.equal((await settings.save(workspace)).status, 'invalid');
    assert.equal(await fs.readFile(filename, 'utf8'), original);
    await fs.writeFile(filename, JSON.stringify({ lastDirectory: workspace }));
    assert.equal((await new Settings(filename).load()).status, 'invalid');
  } finally { fs.opendir = opendir; }
});

test('遅延したフォルダーオープンは期限後に閉じ、設定を変更しない', async t => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'orcaver-settings-'));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const filename = path.join(root, 'settings.json');
  const settings = new Settings(filename, 20);
  await fs.writeFile(filename, JSON.stringify({ lastDirectory: root }));
  const original = await fs.readFile(filename, 'utf8');
  const opendir = fs.opendir;
  let completeOpen;
  let confirmClose;
  const closed = new Promise(resolve => { confirmClose = resolve; });
  fs.opendir = () => new Promise(resolve => { completeOpen = resolve; });
  try {
    assert.equal((await settings.save(root)).status, 'invalid');
    assert.equal(await fs.readFile(filename, 'utf8'), original);
    assert.equal(typeof completeOpen, 'function');
    completeOpen({ close: async () => confirmClose() });
    await closed;
    assert.equal(await fs.readFile(filename, 'utf8'), original);
    assert.equal((await settings.load()).status, 'invalid');
    completeOpen({ close: async () => {} });
  } finally { fs.opendir = opendir; }
});

test('stat が期限後に完了した場合はフォルダーを開かない', async t => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'orcaver-settings-'));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const stat = fs.stat;
  const opendir = fs.opendir;
  let completeStat;
  let opened = false;
  fs.stat = () => new Promise(resolve => { completeStat = resolve; });
  fs.opendir = () => { opened = true; throw new Error('unexpected open'); };
  try {
    assert.equal((await validateDirectory(root, 20)).status, 'invalid');
    completeStat({ isDirectory: () => true });
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(opened, false);
  } finally { fs.stat = stat; fs.opendir = opendir; }
});

test('終了処理が期限を超えた場合はタイマー発火前でも選択を保存しない', async t => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'orcaver-settings-'));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const filename = path.join(root, 'settings.json');
  const existing = JSON.stringify({ lastDirectory: root });
  await fs.writeFile(filename, existing);
  const opendir = fs.opendir;
  const stat = fs.stat;
  let closed = false;
  fs.stat = async () => ({ isDirectory: () => true });
  fs.opendir = async () => ({ close: async () => {
    closed = true;
    const until = performance.now() + 40;
    while (performance.now() < until) { /* delay the event loop beyond the deadline */ }
  } });
  try {
    assert.equal((await new Settings(filename, 20).save(root)).status, 'invalid');
    assert.equal(closed, true);
    assert.equal(await fs.readFile(filename, 'utf8'), existing);
  } finally { fs.opendir = opendir; fs.stat = stat; }
});

test('既存の設定は書き換え失敗時にも保持され、一時ファイルは残らない', async t => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'orcaver-settings-'));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const settings = new Settings(path.join(root, 'settings.json'));
  assert.equal((await settings.save(root)).status, 'valid');
  const originalRename = fs.rename;
  fs.rename = async () => { throw new Error('simulated write failure'); };
  try { assert.equal((await settings.save(root)).status, 'error'); }
  finally { fs.rename = originalRename; }
  assert.deepEqual(await new Settings(path.join(root, 'settings.json')).load(), { status: 'valid', path: root, projectId: (await settings.registry()).activeProjectId });
  assert.deepEqual(await fs.readdir(root), ['settings.json']);
});
