// Run after build. Optional real Codex checks use a fresh, unauthenticated CODEX_HOME.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const net = require('node:net');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { setTimeout: delay } = require('node:timers/promises');
const { stripVTControlCharacters } = require('node:util');
const root = process.argv[2] ? path.resolve(process.argv[2]) : path.resolve(__dirname, '..');
const { jobFactory } = require(path.join(root, 'dist/terminal/job-pty.js'));
const { resolveCodex } = require(path.join(root, 'dist/terminal/resolve-codex.js'));
const pty = require(path.join(root, 'node_modules/node-pty'));
fs.mkdirSync(path.join(__dirname, '../test-results'), { recursive: true });
const base = fs.mkdtempSync(path.join(__dirname, '../test-results/job-'));
const cwd = path.join(base, '日本語 workspace');
fs.mkdirSync(cwd);
const env = { PATH: [path.dirname(process.execPath), path.join(process.env.SystemRoot, 'System32')].join(';') };
for (const key of ['SystemRoot', 'WINDIR', 'COMSPEC', 'PATHEXT']) env[key] = process.env[key];
for (const key of ['APPDATA', 'LOCALAPPDATA', 'USERPROFILE', 'TEMP', 'TMP', 'CODEX_HOME']) {
  env[key] = path.join(base, key);
  fs.mkdirSync(env[key]);
}
fs.writeFileSync(path.join(env.CODEX_HOME, 'config.toml'), 'cli_auth_credentials_store = "file"\n');
const options = { cwd, cols: 100, rows: 30, env };

async function until(predicate, label) {
  const end = Date.now() + 12000;
  while (!predicate()) {
    if (Date.now() > end) throw new Error('Timeout ' + label);
    await delay(30);
  }
}

async function probe(file, args, { restricted, disconnect, interactive, argsCheck, version } = {}) {
  let warnings = 0, channel, text = '', result, lastData;
  const createServer = net.createServer;
  if (disconnect) net.createServer = function (...args) {
    return createServer(...args).once('connection', socket => { channel = socket; });
  };
  const factory = jobFactory(restricted ? { spawn: (_, argv, options) => pty.spawn(restricted, argv, options) } : pty,
    () => warnings++);
  const session = factory.spawn(file, args, options);
  net.createServer = createServer;
  session.onData(data => { lastData = Date.now(); text = (text + data).slice(-65536); });
  session.onExit(info => { result = info.job; });
  try {
    const ready = await session.ready;
    if (interactive) {
      assert.equal(ready, true);
      await until(() => /log\s*in|sign\s*in|api\s*key|authentication/i.test(stripVTControlCharacters(text)), 'Codex onboarding');
      // Wait for the initial frame to settle so its tail cannot count as a redraw.
      await until(() => Date.now() - lastData > 300, 'initial frame');
      text = '';
      session.resize(72, 22);
      try {
        await until(() => /log\s*in|sign\s*in|api\s*key|authentication/i.test(stripVTControlCharacters(text)), 'Codex redraw');
      } finally { console.log('redraw bytes', Buffer.byteLength(text), 'exited', result); }
      session.write('\x03');
    }
    if (disconnect) {
      await until(() => text.includes('CHILD='), 'child');
      channel.destroy();
    }
    await until(() => result, 'PTY exit');
    console.log({ ready, warnings, result });
    assert.equal(warnings, disconnect ? 1 : 0);
    assert.equal(ready, !['failed'].includes(result.status));
    if (disconnect) {
      assert.equal(result.status, 'unconfirmed');
      const pid = Number(text.match(/CHILD=(\d+)/)[1]);
      await until(() => {
        try { process.kill(pid, 0); return false; } catch (e) { return e.code === 'ESRCH'; }
      }, 'disconnected child exit');
    } else if (version) assert.match(text, /codex-cli \d+\.\d+\.\d+/);
    else if (argsCheck) assert.ok(text.includes('ARGS_OK'));
    return result;
  } finally { if (!result) session.kill(); }
}

async function checkFailures() {
  const spawnMarker = ['-e', "require('fs').writeFileSync('ran','')"];
  const cancelled = jobFactory(pty, () => assert.fail('cancel was not confirmed')).spawn(process.execPath, spawnMarker, options);
  let closed;
  cancelled.onExit(info => { closed = info.job; });
  cancelled.onData(() => {});
  cancelled.kill();
  assert.equal(await cancelled.ready, false);
  await until(() => closed, 'cancel');
  assert.equal(closed.status, 'stopped');
  assert.equal(fs.existsSync(path.join(cwd, 'ran')), false);
  let warned = false;
  const silent = jobFactory({ spawn(_, [name, , token]) {
    const peer = net.connect('\\\\.\\pipe\\' + name, () => peer.write(token + '\n'));
    peer.once('data', () => peer.end('running\nexit 0\n'));
    return { onData() {}, write() {}, resize() {}, onExit() {} };
  } }, () => { warned = true; }).spawn(process.execPath, ['-e', 'process.exit(0)'], options);
  silent.onData(() => {});
  silent.onExit(() => assert.fail('synthetic PTY exit'));
  assert.equal(await silent.ready, true);
  await until(() => warned, 'missing PTY notification');
  const restricted = path.join(base, 'Restricted.exe');
  execFileSync(path.join(env.SystemRoot, 'Microsoft.NET/Framework64/v4.0.30319/csc.exe'),
    ['/nologo', '/platform:x64', '/out:' + restricted, '/main:RestrictedLauncher',
      path.join(__dirname, 'restricted-launcher.cs'), path.join(__dirname, '../scripts/TerminalLauncher.cs')]);
  const denied = await probe(process.execPath, spawnMarker, { restricted });
  assert.deepEqual(denied, { status: 'failed', win32Error: 1816 });
  assert.equal(fs.existsSync(path.join(cwd, 'ran')), false);
  assert.deepEqual(await probe(path.join(base, 'missing.exe'), []), { status: 'failed', win32Error: 2 });
  const script = path.join(base, 'args test.js');
  fs.writeFileSync(script, "if (JSON.stringify(process.argv.slice(2)) === " +
    JSON.stringify(JSON.stringify(['', 'a b\\', 'a"b', '日本語'])) + ") console.log('ARGS_OK'); process.exit(82)");
  assert.deepEqual(await probe(process.execPath, [script, '', 'a b\\', 'a"b', '日本語'], { argsCheck: true }),
    { status: 'exit', exitCode: 82 });
  await probe(process.execPath, ['-e',
    "const child=require('child_process').spawn(process.execPath,['-e','setTimeout(()=>{},60000)'],{windowsHide:true,stdio:'ignore'});console.log('CHILD='+child.pid)"],
    { disconnect: true });
}

async function main() {
  console.log('Starting Job probes');
  const resources = () => process.getActiveResourcesInfo().filter(r => ['MessagePort', 'PipeWrap'].includes(r)).sort();
  const before = resources();
  if (!process.argv.includes('--real-only')) await checkFailures();
  if (process.argv[3]) {
    const direct = path.resolve(process.argv[3]);
    for (const prefix of [path.dirname(direct), path.resolve(process.argv[4])]) {
      const command = await resolveCodex(cwd, { ...env, PATH: prefix + ';' + env.PATH });
      assert.equal(command?.executable.toLowerCase(), fs.realpathSync.native(prefix === path.dirname(direct) ? direct : process.execPath).toLowerCase());
      console.log(command.args.length ? 'npm' : 'direct');
      for (const interactive of [false, true]) {
        const args = interactive ? [] : ['--version'];
        assert.deepEqual(await probe(command.executable, [...command.args, ...args], { interactive, version: !interactive }),
          { status: 'exit', exitCode: 0 });
      }
    }
  }
  await delay(1500);
  assert.deepEqual(resources(), before, 'worker or pipe left behind');
  console.log('PASS');
}
main().then(() => process.exit(0), e => { console.error(e); process.exit(1); });
