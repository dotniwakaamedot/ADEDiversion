// Isolated, unauthenticated Codex GUI smoke. Never sends a prompt or changes a real project.
const fs = require('node:fs/promises');
const { createReadStream } = require('node:fs');
const { createHash } = require('node:crypto');
const path = require('node:path');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const { execFile } = require('node:child_process');
const { promisify } = require('node:util');
const { observeChild } = require('./child-lifecycle.cjs');
const { createProfile } = require('./smoke-profile.cjs');
const { getPort, inspectPage, evaluate, waitForReady } = require('./smoke.cjs');

const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
const isolatedConfig = 'cli_auth_credentials_store = "file"\n';

function isConfirmedExit(state) {
  return !!state && typeof state.status === 'string' &&
    state.status.startsWith('端末は終了しました（コード 0）。') &&
    state.status.includes('子プロセスの終了は未確認です。') && state.ackEnabled === true;
}

function classifyTerminalSnapshot(state) {
  const status = typeof state?.status === 'string' ? state.status : '';
  const screen = typeof state?.screen === 'string' ? state.screen : '';
  const statusKind = status.startsWith('端末は終了しました') ? 'exited' :
    status.includes('起動しています') ? 'starting' : status.includes('実行中') ? 'running' :
    /起動できません|見つかりません|未確認/.test(status) ? 'error-or-unconfirmed' : 'other';
  return { statusKind, characters: screen.length, rows: Number.isSafeInteger(state?.rows) ? state.rows : null,
    login: /log\s*in|sign\s*in|api\s*key|authentication/i.test(screen),
    trust: /trust|trusted|信頼/i.test(screen), welcome: /welcome|ようこそ/i.test(screen),
    exitNotice: statusKind === 'exited' };
}

// Installed through CDP only in this isolated smoke; the UI does not expose this hook.
// Inspect only the currently displayed terminal's parsed buffer after xterm completes a write.
function installOutputProbe() {
  const TerminalClass = globalThis.Terminal;
  if (!TerminalClass || typeof TerminalClass.prototype.write !== 'function' || globalThis.__orcaverOutputProbe) {
    throw new Error('Terminal output probe unavailable');
  }
  const original = TerminalClass.prototype.write;
  let writes = 0, callbacks = 0, loginRelated = false, probeFailed = false;
  TerminalClass.prototype.write = function (data, callback) {
    const terminal = this;
    const screen = document.querySelector('#terminal-screen');
    if (!screen || !terminal.element || !screen.contains(terminal.element)) return original.call(terminal, data, callback);
    writes++;
    return original.call(terminal, data, () => {
      try {
        callbacks++;
        const active = terminal.buffer.active;
        const end = Math.min(active.length, active.viewportY + terminal.rows);
        const start = Math.max(0, active.viewportY, end - 100);
        let text = '';
        for (let i = start; i < end; i++) text += (active.getLine(i)?.translateToString(true) || '') + '\n';
        loginRelated = /log\s*in|sign\s*in|api\s*key|authentication/i.test(text);
      } catch { probeFailed = true; }
      finally { if (typeof callback === 'function') callback(); }
    });
  };
  Object.defineProperty(globalThis, '__orcaverOutputProbe', { configurable: true, value: () => ({ writes, callbacks, loginRelated, probeFailed }) });
  return true;
}

// Exit 1 is also used for failures checking auth, so require the exact marker and no error marker.
function isExplicitlyUnauthenticated(code, stdout, stderr) {
  if (code !== 1 || typeof stdout !== 'string' || typeof stderr !== 'string') return false;
  return stdout === '' && (stderr === 'Not logged in\n' || stderr === 'Not logged in\r\n');
}

async function fileHash(file) {
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(file)) hash.update(chunk);
  return hash.digest('hex');
}

async function verifyCopiedDistribution(source, destination, profile) {
  const profileReal = await fs.realpath(profile);
  for (const relative of [path.join('codex', 'bin', 'codex.js'), path.join('codex-win32-x64', 'vendor', 'x86_64-pc-windows-msvc', 'bin', 'codex.exe')]) {
    const src = path.join(source, relative), dst = path.join(destination, relative);
    const stat = await fs.lstat(dst), actual = await fs.realpath(dst);
    const rel = path.relative(profileReal, actual);
    if (!stat.isFile() || stat.isSymbolicLink() || !rel || rel === '..' || rel.startsWith(`..${path.sep}`) || path.isAbsolute(rel)) throw new Error('Unsafe Codex executable path');
    if (await fileHash(src) !== await fileHash(dst)) throw new Error('Isolated Codex distribution does not match source');
  }
  const pkg = JSON.parse(await fs.readFile(path.join(destination, 'codex', 'package.json'), 'utf8'));
  if (pkg.name !== '@openai/codex' || pkg.version !== '0.170.0') throw new Error('Unexpected Codex package');
}

async function preflightLoginStatus(wrapper, env, cwd) {
  try {
    await promisify(execFile)(process.execPath, [wrapper, 'login', 'status'], { env, cwd, windowsHide: true, timeout: 15000, maxBuffer: 16384 });
    throw new Error('Isolated Codex is not confirmed unauthenticated');
  } catch (error) {
    // Do not print stdout/stderr: an unexpected response could contain account information.
    if (!isExplicitlyUnauthenticated(error.code, error.stdout, error.stderr) || error.killed || error.signal) {
      throw new Error('Isolated Codex login status was not explicitly unauthenticated');
    }
  }
}

function failureMessage(stage, primaryError, cleanupError, processState) {
  const uncertainty = processState && (processState.matching || processState.unreadable)
    ? `; process ownership unconfirmed (profile matches: ${processState.matching}, inaccessible paths: ${processState.unreadable})` : '';
  if (primaryError) return `${stage}: ${primaryError.message}${cleanupError ? `; cleanup: ${cleanupError.message}` : ''}${uncertainty}`;
  return cleanupError ? `Cleanup inspection failed: ${cleanupError.message}${uncertainty}` : null;
}

// Informational only: inaccessible process paths prevent proving process-tree exit.
async function inspectProfileProcesses(profile) {
  const script = "$p = $env:ORCAVER_PROBE_PROFILE; $a = @(Get-Process -Name codex -ErrorAction SilentlyContinue); $m = 0; $u = 0; foreach ($x in $a) { try { $q = $x.Path; if (-not $q) { $u++ } elseif ($q.StartsWith($p + [IO.Path]::DirectorySeparatorChar, [StringComparison]::OrdinalIgnoreCase)) { $m++ } } catch { $u++ } }; Write-Output ($m.ToString() + ',' + $u.ToString())";
  const command = Buffer.from(script, 'utf16le').toString('base64');
  const result = await promisify(execFile)('powershell.exe', ['-NoProfile', '-NonInteractive', '-EncodedCommand', command], {
    timeout: 5000, env: { ...process.env, ORCAVER_PROBE_PROFILE: profile }, windowsHide: true
  });
  const match = /^\s*(\d+),(\d+)\s*$/.exec(result.stdout);
  if (!match) throw new Error('Process ownership inspection returned invalid output');
  return { matching: Number(match[1]), unreadable: Number(match[2]) };
}

async function waitFor(url, lifecycle, expression, description, attempts = 200, accept = Boolean) {
  for (let i = 0; i < attempts; i++) {
    if (lifecycle.outcome) throw new Error(`Electron exited while ${description}`);
    const result = await evaluate(url, expression);
    if (accept(result)) return result;
    await pause(100);
  }
  throw new Error(`Timed out while ${description}`);
}

async function main() {
  // Refuse before profile preparation or Codex preflight can start a child.
  const port = await getPort();
  const source = path.resolve(__dirname, '..', 'test-results', 'codex-cli-probe-20261120', 'node_modules', '@openai');
  const wrapper = path.join(source, 'codex', 'bin', 'codex.js');
  await fs.access(wrapper);
  const owned = await createProfile(path.join(__dirname, '..'));
  let lifecycle;
  let primaryError;
  let cleanupError;
  let stage = 'preparing isolated profile';
  let processState;
  try {
    const home = path.join(owned.profile, 'home');
    const roam = path.join(owned.profile, 'roaming');
    const local = path.join(owned.profile, 'local');
    const temp = path.join(owned.profile, 'temp');
    const work = path.join(owned.profile, '日本語 作業領域');
    const codexHome = path.join(owned.profile, 'codex');
    const packages = path.join(roam, 'npm', 'node_modules');
    for (const dir of [home, local, work, codexHome, packages, temp]) await fs.mkdir(dir, { recursive: true });
    const codexStat = await fs.lstat(codexHome);
    if (!codexStat.isDirectory() || codexStat.isSymbolicLink() ||
        path.dirname(await fs.realpath(codexHome)) !== await fs.realpath(owned.profile)) {
      throw new Error('Unsafe isolated CODEX_HOME');
    }
    // Request file-backed credentials. A machine-level enforced policy could override this.
    await fs.writeFile(path.join(codexHome, 'config.toml'), isolatedConfig, { flag: 'wx' });
    assert.equal(await fs.readFile(path.join(codexHome, 'config.toml'), 'utf8'), isolatedConfig);
    assert.equal(await fs.stat(path.join(codexHome, 'auth.json')).then(() => true, error => {
      if (error.code === 'ENOENT') return false;
      throw error;
    }), false, 'Isolated credential file unexpectedly exists');
    await fs.cp(source, path.join(packages, '@openai'), { recursive: true, errorOnExist: true, force: false });
    await fs.writeFile(path.join(owned.profile, 'settings.json'), JSON.stringify({ lastDirectory: work }));
    const env = {};
    for (const key of ['SystemRoot', 'WINDIR', 'COMSPEC', 'PATHEXT']) if (process.env[key]) env[key] = process.env[key];
    env.PATH = [path.dirname(process.execPath), path.join(process.env.SystemRoot || 'C:\\Windows', 'System32')].join(path.delimiter);
    env.USERPROFILE = home;
    env.APPDATA = roam;
    env.LOCALAPPDATA = local;
    env.TEMP = temp;
    env.TMP = temp;
    env.CODEX_HOME = codexHome;
    const destination = path.join(packages, '@openai');
    const isolatedWrapper = path.join(destination, 'codex', 'bin', 'codex.js');
    await verifyCopiedDistribution(source, destination, owned.profile);
    // App resolver checks direct codex.exe in PATH before the isolated npm wrapper.
    for (const dir of env.PATH.split(path.delimiter)) {
      try { await fs.lstat(path.join(dir, 'codex.exe')); throw new Error('Unexpected codex.exe in isolated PATH'); }
      catch (error) { if (error.code !== 'ENOENT') throw error; }
    }
    const resolvedNode = await fs.realpath(path.join(env.PATH.split(path.delimiter)[0], 'node.exe'));
    if (resolvedNode.toLowerCase() !== (await fs.realpath(process.execPath)).toLowerCase()) throw new Error('Unexpected node.exe in isolated PATH');
    if (env.TEMP !== temp || env.TMP !== temp || env.CODEX_HOME !== codexHome || env.APPDATA !== roam) throw new Error('Isolated environment was changed');
    stage = 'checking isolated authentication state';
    await preflightLoginStatus(isolatedWrapper, env, work);
    // Repeat immediately before spawning Electron: paths and environment must still match.
    await verifyCopiedDistribution(source, destination, owned.profile);
    if (await fs.readFile(path.join(codexHome, 'config.toml'), 'utf8') !== isolatedConfig) throw new Error('Isolated Codex configuration changed');
    if (env.TEMP !== temp || env.TMP !== temp || env.CODEX_HOME !== codexHome || env.APPDATA !== roam) throw new Error('Isolated environment was changed');
    stage = 'starting isolated Electron';
    const child = spawn(require('electron'), ['.', `--user-data-dir=${owned.profile}`, `--remote-debugging-port=${port}`], {
      cwd: path.join(__dirname, '..'), windowsHide: true, stdio: ['ignore', 'ignore', 'pipe'], env
    });
    lifecycle = observeChild(child);
    child.diagnostics = '';
    child.stderr.on('data', chunk => { child.diagnostics = (child.diagnostics + chunk.toString()).slice(-8192); });
    const url = await inspectPage(port, child, lifecycle);
    const initial = await waitForReady(url, lifecycle);
    assert.equal(initial.selected, work);
    assert.equal(initial.node, 'undefined');
    // Patch only the isolated renderer after xterm is loaded and before the agent starts.
    await evaluate(url, `(${installOutputProbe.toString()})()`);
    stage = 'starting Codex';
    await evaluate(url, `(() => { const b = document.querySelector('#terminal-start'); if (!b || b.disabled) throw new Error('Start unavailable'); b.click(); return true; })()`);
    stage = 'waiting for login prompt';
    try {
      await waitFor(url, lifecycle, `(() => {
        const status = document.querySelector('#terminal-status')?.textContent || '';
        if (status.includes('見つかりません') || status.includes('起動できません')) throw new Error('Codex start failed');
        return globalThis.__orcaverOutputProbe?.().loginRelated === true;
      })()`, 'waiting for isolated Codex login prompt', 300);
    } catch (error) {
      try {
        const snapshot = await evaluate(url, `(() => ({ ...(${classifyTerminalSnapshot.toString()})({ status: document.querySelector('#terminal-status')?.textContent || '', screen: document.querySelector('.xterm-rows')?.textContent || '', rows: document.querySelector('.xterm-rows')?.children.length ?? null }), pty: globalThis.__orcaverOutputProbe?.() ?? null }))()`);
        console.error(`Terminal diagnostics: ${JSON.stringify(snapshot)}`);
      } catch { console.error('Terminal diagnostics unavailable'); }
      throw error;
    }
    // A keyword alone could be an error message, not a login prompt. Do not claim
    // a successful prompt or send input until actual screen structure is validated.
    throw new Error('Login-related terminal output observed; prompt semantics are not verified');
  } catch (error) {
    primaryError = error;
  } finally {
    try { if (lifecycle) await lifecycle.stop(); }
    catch (error) { cleanupError = error; }
    try { processState = await inspectProfileProcesses(owned.profile); }
    catch (error) { cleanupError ??= error; }
    // Electron termination does not prove the Codex daemon/process tree exited.
    // Preserve the isolated profile until process ownership can be verified.
    console.error(`Isolated profile retained: ${owned.profile}`);
  }
  const message = failureMessage(stage, primaryError, cleanupError, processState);
  if (message) throw new Error(message);
  if (processState.matching || processState.unreadable) throw new Error(`Codex process termination unconfirmed (profile matches: ${processState.matching}, inaccessible paths: ${processState.unreadable})`);
  console.log('Electron GUI: diagnostic completed; descendants are not verified');
}

if (require.main === module) main().catch(error => { console.error(error.message); process.exitCode = 1; });
module.exports = { main, isConfirmedExit, isExplicitlyUnauthenticated, failureMessage, classifyTerminalSnapshot, installOutputProbe, isolatedConfig };
