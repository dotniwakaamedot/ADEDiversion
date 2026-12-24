// Reproducible isolated CLI observation. No credentials or terminal text leave this process.
// Profiles are retained because a PTY exit does not prove that all descendants exited.
const fs = require('node:fs/promises');
const path = require('node:path');
const { execFile } = require('node:child_process');
const { promisify } = require('node:util');
const { createProfile } = require('./smoke-profile.cjs');
const { isExplicitlyUnauthenticated, isolatedConfig } = require('./smoke-codex.cjs');
const { createObserver } = require('./smoke-codex-observer.cjs');
const { TerminalService } = require('../dist/terminal/terminal-service.js');
const pty = require('node-pty');

async function main() {
  const wrapper = path.resolve(__dirname, '../test-results/codex-cli-probe-20261120/node_modules/@openai/codex/bin/codex.js');
  await fs.access(wrapper);
  const { profile } = await createProfile(path.join(__dirname, '..'));
  console.error(`Isolated profile retained: ${profile}`);
  const dirs = Object.fromEntries(['home', 'roaming', 'local', 'tmp', 'work', 'codex'].map(x => [x, path.join(profile, x)]));
  for (const dir of Object.values(dirs)) await fs.mkdir(dir);
  await fs.writeFile(path.join(dirs.codex, 'config.toml'), isolatedConfig, { flag: 'wx' });
  const env = {};
  for (const key of ['SystemRoot', 'WINDIR', 'COMSPEC', 'PATHEXT']) if (process.env[key]) env[key] = process.env[key];
  env.PATH = [path.dirname(process.execPath), path.join(process.env.SystemRoot || 'C:\\Windows', 'System32')].join(path.delimiter);
  Object.assign(env, { USERPROFILE: dirs.home, APPDATA: dirs.roaming, LOCALAPPDATA: dirs.local,
    TEMP: dirs.tmp, TMP: dirs.tmp, CODEX_HOME: dirs.codex });
  try {
    await promisify(execFile)(process.execPath, [wrapper, 'login', 'status'], { env, cwd: dirs.work, windowsHide: true, timeout: 15000, maxBuffer: 16384 });
    throw new Error('Authentication was not confirmed absent');
  } catch (error) {
    if (!isExplicitlyUnauthenticated(error.code, error.stdout, error.stderr) || error.killed || error.signal) {
      throw new Error('Authentication was not confirmed absent');
    }
  }
  const observer = createObserver();
  const service = new TerminalService(pty);
  const started = await service.start({ cwd: dirs.work, executable: process.execPath,
    args: [wrapper, '--no-alt-screen', '--no-daemon'], cols: 100, rows: 30, env },
  { data: observer.data, exit: observer.exit });
  if (!started.ok && !started.session) throw new Error(`PTY startup failed: ${started.error}`);
  observer.attach(started.session);
  if (!started.ok) observer.stop('startup-unconfirmed');
  started.session.activate();
  const result = await observer.done;
  console.log(JSON.stringify(result));
  // node-pty may retain handles; the profile remains even if process-tree exit is unknown.
  process.exit(result.reason === 'observed-related-output-and-exit' ? 0 : 1);
}
if (require.main === module) main().catch(error => { console.error(error.message); process.exitCode = 1; });
