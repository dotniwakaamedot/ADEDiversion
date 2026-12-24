const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path').win32;
const vm = require('node:vm');
const { buildIssue8CodexLaunch } = require('../../scripts/codex-issue8-launch.cjs');

const entry = fs.readFileSync(require.resolve('../../scripts/electron-issue8-entry.cjs'), 'utf8');
const plan = buildIssue8CodexLaunch('C:\\Windows');
const profile = path.join(path.dirname(plan.env.CODEX_HOME), `electron-job-${'a'.repeat(32)}`);
const testCase = 'codex-issue8-authenticated-manual';
const nonce = 'b'.repeat(64);
const pid = 2600;
const receipt = [testCase, pid, nonce, profile, plan.workspace, plan.executable,
  '3F42B12274B353ECB3EC555E6C8D0A43F6C6CB29C3A546179BC12DEE4855DEB6', ''].join('\n');

function harness(settings = {}) {
  const starts = [];
  const TerminalService = class {
    async start(options, events) { starts.push({ options, events }); return { ok: true }; }
  };
  const service = { TerminalService };
  const productModules = [];
  const data = Buffer.from(settings.receipt ?? receipt);
  let offset = 0;
  const fileSystem = {
    existsSync: () => !!settings.seeded,
    lstatSync: file => ({
      isDirectory: () => file === profile || file === plan.workspace,
      isFile: () => file === plan.target || file === plan.executable,
      isSymbolicLink: () => false,
      nlink: file === settings.hardlink ? 2 : 1,
    }),
    realpathSync: { native: file => file === settings.redirected ? `${file}.other` : file },
    readSync(fd, output, start, max) {
      assert.equal(fd, 0);
      if (settings.readError) throw Object.assign(new Error('Unavailable descriptor'), { code: 'EBADF' });
      const count = data.copy(output, start, offset, Math.min(data.length, offset + max, offset + 17));
      offset += count;
      return count;
    },
  };
  const modules = {
    'node:fs': fileSystem, 'node:tty': { isatty(fd) { assert.equal(fd, 0); return !!settings.tty; } }, 'node:path': require('node:path'),
    './codex-issue8-launch.cjs': { buildIssue8CodexLaunch },
    electron: { app: { getPath(key) { assert.equal(key, 'userData'); return settings.profile ?? profile; } } },
    '../app/dist/terminal/terminal-service.js': service,
    '../app/dist/main.js': {},
  };
  const env = {
    ORCAVER_GUI_CASE: testCase, ORCAVER_ISSUE8_LAUNCH_NONCE: nonce, SystemRoot: 'C:\\Windows',
    USERPROFILE: 'C:\\Users\\TestUser', PATH: `C:\\Users\\TestUser\\.diversion\\bin;${plan.env.PATH}`,
    ...settings.env,
  };
  const context = {
    Buffer,
    process: { env, pid, platform: 'win32', type: 'browser', stdin: {} },
    require(id) {
      if (id.startsWith('../app/')) productModules.push(id);
      assert.ok(Object.hasOwn(modules, id), id);
      return modules[id];
    },
  };
  return { starts, service, productModules, env, run: () => vm.runInNewContext(entry, context) };
}

test('Issue #8 entry は専用プロファイルと所有プロセス宛ての private receipt がなければ製品を読み込まない', () => {
  for (const settings of [
    { env: { ORCAVER_GUI_CASE: 'codex-authenticated-manual' } },
    { env: { ORCAVER_ISSUE8_LAUNCH_NONCE: '' } },
    { tty: true }, { readError: true }, { receipt: '' }, { receipt: receipt.slice(0, -1) }, { receipt: receipt + 'x' },
    { receipt: receipt.replace(`${pid}`, `${pid + 1}`) }, { receipt: receipt.replace(nonce, 'c'.repeat(64)) },
    { profile: 'C:\\Users\\TestUser\\AppData\\Roaming\\OrcaverDiversion' }, { seeded: true },
    { env: { USERPROFILE: plan.env.USERPROFILE } }, { env: { PATH: plan.env.PATH } },
  ]) {
    const fixture = harness(settings);
    assert.throws(fixture.run, /Issue #8/u);
    assert.deepEqual(fixture.productModules, []);
  }
});

test('製品の専用領域・固定実体・空 argv の起動だけに1回、分離した Codex 設定を渡す', async () => {
  const fixture = harness();
  const diversionEnv = { PATH: fixture.env.PATH, USERPROFILE: fixture.env.USERPROFILE };
  fixture.run();
  assert.deepEqual(fixture.productModules, ['../app/dist/terminal/terminal-service.js', '../app/dist/main.js']);
  assert.equal(fixture.env.ORCAVER_ISSUE8_LAUNCH_NONCE, undefined);
  assert.equal(fixture.env.PATH, diversionEnv.PATH);
  assert.equal(fixture.env.USERPROFILE, diversionEnv.USERPROFILE);
  const service = new fixture.service.TerminalService();
  const options = { cwd: plan.workspace, executable: plan.executable, args: [], cols: 80, rows: 24, signal: new AbortController().signal };
  const events = {};
  for (const changes of [
    { cwd: `${plan.workspace}\\.` }, { cwd: 'D:\\Fixtures\\other' },
    { executable: `${plan.executable}.other` }, { args: undefined }, { args: ['--sandbox', 'workspace-write'] },
    { env: { CODEX_HOME: 'C:\\Users\\TestUser\\.codex' } },
  ]) {
    assert.equal((await service.start({ ...options, ...changes }, events)).error, 'launch-failed');
  }
  for (const settings of [{ redirected: plan.executable }, { hardlink: plan.target }]) {
    const unsafe = harness(settings);
    unsafe.run();
    assert.equal((await new unsafe.service.TerminalService().start(options, events)).error, 'launch-failed');
    assert.deepEqual(unsafe.starts, []);
  }
  assert.deepEqual(fixture.starts, []);
  assert.equal((await service.start(options, events)).ok, true);
  const [start] = fixture.starts;
  assert.equal(start.options.cwd, options.cwd);
  assert.equal(start.options.executable, options.executable);
  assert.equal(start.options.cols, options.cols);
  assert.equal(start.options.rows, options.rows);
  assert.equal(start.options.signal, options.signal);
  assert.equal(start.events, events);
  assert.deepEqual(start.options.args, plan.args);
  assert.deepEqual(start.options.env, plan.env);
  assert.equal((await service.start(options, events)).error, 'launch-failed');
  assert.equal(fixture.starts.length, 1);
});
