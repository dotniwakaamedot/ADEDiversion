const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { resolveCodex } = require('../dist/terminal/resolve-codex.js');

test('resolves fixed npm prefix candidates without executing them', async t => {
  const base = await fs.mkdtemp(path.join(os.tmpdir(), 'orcaver-resolve-'));
  t.after(() => fs.rm(base, { recursive: true, force: true }));
  const workspace = path.join(base, 'workspace'), prefix = path.join(base, 'custom prefix'), nodeDir = path.join(base, 'node'), appdata = path.join(base, 'appdata');
  const wrapper = prefix => path.join(prefix, 'node_modules', '@openai', 'codex', 'bin', 'codex.js');
  const makeFile = async file => { await fs.mkdir(path.dirname(file), { recursive: true }); await fs.writeFile(file, 'fixture'); };
  await fs.mkdir(workspace); await makeFile(wrapper(prefix)); await makeFile(path.join(nodeDir, 'node.exe'));
  const env = { PATH: [prefix, nodeDir].join(path.delimiter), APPDATA: appdata };
  const canonical = file => fs.realpath(file);
  assert.deepEqual(await resolveCodex(workspace, env), { executable: await canonical(path.join(nodeDir, 'node.exe')), args: [await canonical(wrapper(prefix))] });
  // The existing default wrapper wins over a nonstandard prefix.
  await makeFile(wrapper(path.join(appdata, 'npm')));
  assert.deepEqual((await resolveCodex(workspace, env)).args, [await canonical(wrapper(path.join(appdata, 'npm')))]);
  // All direct executables retain precedence over every wrapper.
  await makeFile(path.join(nodeDir, 'codex.exe'));
  assert.deepEqual(await resolveCodex(workspace, env), { executable: await canonical(path.join(nodeDir, 'codex.exe')), args: [] });
  await fs.unlink(path.join(nodeDir, 'codex.exe'));
  await fs.unlink(wrapper(path.join(appdata, 'npm')));
  await makeFile(wrapper(workspace));
  const alias = path.join(base, 'linked-workspace');
  await fs.symlink(workspace, alias, 'junction');
  assert.equal(await resolveCodex(workspace, { PATH: [alias, nodeDir].join(path.delimiter), APPDATA: path.join(base, 'none') }), null);
  await fs.unlink(path.join(nodeDir, 'node.exe'));
  assert.equal(await resolveCodex(workspace, env), null);
  // A wrapper or node within the selected workspace cannot grant execution.
  await makeFile(path.join(workspace, 'node.exe'));
  assert.equal(await resolveCodex(workspace, { PATH: workspace, APPDATA: path.join(base, 'none') }), null);
  assert.equal(await resolveCodex(workspace, { PATH: 'relative-prefix', APPDATA: 'relative-appdata' }), null);
});
