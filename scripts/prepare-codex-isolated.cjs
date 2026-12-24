'use strict';
// Preparation only: never executes Codex, Electron, or any other process.
// The resulting profile is intentionally retained, including on failure.
const fs = require('node:fs/promises');
const { createReadStream, constants } = require('node:fs');
const { createHash } = require('node:crypto');
const path = require('node:path');
const { createProfile } = require('../app/test/smoke-profile.cjs');

const appRoot = path.resolve(__dirname, '..', 'app');
const source = path.join(appRoot, 'test-results', 'codex-cli-probe-20261120', 'node_modules', '@openai', 'codex-win32-x64');
const expectedHash = '8d06dc231dba649c7d48d3eecab239c452a1ac498c41dd6492a6f301b90a22ce';
const config = 'cli_auth_credentials_store = "file"\n';

function isolatedEnvironment(profile, original) {
  if (!path.isAbsolute(profile)) throw new Error('Expected an absolute profile');
  const env = {};
  for (const name of ['SystemRoot', 'WINDIR', 'COMSPEC', 'PATHEXT']) if (typeof original[name] === 'string') env[name] = original[name];
  const system = original.SystemRoot || original.WINDIR;
  if (!system || !path.isAbsolute(system)) throw new Error('System directory unavailable');
  Object.assign(env, { PATH: [path.join(profile, 'bin'), path.join(system, 'System32')].join(path.delimiter),
    USERPROFILE: path.join(profile, 'home'), APPDATA: path.join(profile, 'roaming'), LOCALAPPDATA: path.join(profile, 'local'),
    TEMP: path.join(profile, 'temp'), TMP: path.join(profile, 'temp'), CODEX_HOME: path.join(profile, 'codex') });
  return env;
}
async function hash(file) {
  const h = createHash('sha256');
  for await (const chunk of createReadStream(file)) h.update(chunk);
  return h.digest('hex');
}
async function prepare() {
  if (process.platform !== 'win32' || process.argv.length !== 2) throw new Error('Unsupported preparation request');
  const executable = path.join(source, 'vendor', 'x86_64-pc-windows-msvc', 'bin', 'codex.exe');
  const sourceStat = await fs.lstat(executable);
  if (!sourceStat.isFile() || sourceStat.isSymbolicLink() || await hash(executable) !== expectedHash) throw new Error('Test Codex distribution does not match the pinned observation');
  const pkg = JSON.parse(await fs.readFile(path.join(source, 'package.json'), 'utf8'));
  if (pkg.name !== '@openai/codex' || pkg.version !== '0.170.0-win32-x64') throw new Error('Unexpected test package version');
  const owned = await createProfile(appRoot);
  console.log('Isolated profile retained.');
  const profile = owned.profile;
  const env = isolatedEnvironment(profile, process.env);
  for (const dir of ['home', 'roaming', 'local', 'temp', 'codex', 'bin', 'workspace']) await fs.mkdir(path.join(profile, dir));
  const target = path.join(profile, 'bin', 'codex.exe');
  await fs.copyFile(executable, target, constants.COPYFILE_EXCL);
  const targetStat = await fs.lstat(target);
  if (!targetStat.isFile() || targetStat.isSymbolicLink() || await hash(target) !== expectedHash) throw new Error('Copied Codex verification failed');
  await fs.writeFile(path.join(env.CODEX_HOME, 'config.toml'), config, { flag: 'wx' });
  try { await fs.lstat(path.join(env.CODEX_HOME, 'auth.json')); throw new Error('Isolated auth file already exists'); }
  catch (error) { if (error.code !== 'ENOENT') throw error; }
  await fs.writeFile(path.join(profile, 'settings.json'), JSON.stringify({ lastDirectory: path.join(profile, 'workspace') }), { flag: 'wx' });
  // Only non-secret paths and a hash of the test executable are stored.
  await fs.writeFile(path.join(profile, 'preparation.json'), JSON.stringify({ version: pkg.version, executableSha256: expectedHash, state: 'prepared-not-executed' }), { flag: 'wx' });
  console.log('Codex test preparation complete; no process was started and no credentials were copied.');
}
if (require.main === module) prepare().catch(() => { console.error('Codex preparation failed; any created profile was retained.'); process.exitCode = 1; });
module.exports = { isolatedEnvironment, config };
