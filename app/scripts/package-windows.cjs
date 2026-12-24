// Unpacked Windows x64 candidate. Build into a fresh directory and verify the
// bytes actually shipped, including Microsoft's matching LICENSE and NOTICE.
const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const assert = require('node:assert/strict');
const root = path.join(__dirname, '..');
const manifest = require('../package.json');
assert.equal(process.platform, 'win32');
assert.equal(process.arch, 'x64');
const electron = path.join(root, 'node_modules/electron/dist');
// Electron 45 installs its binary on first require, which a fresh build skips.
// Keep stdout reserved for the candidate path, even during installation.
if (!fs.existsSync(path.join(electron, 'electron.exe'))) {
  const env = { ...process.env, ELECTRON_INSTALL_PLATFORM: 'win32', ELECTRON_INSTALL_ARCH: 'x64' };
  delete env.ELECTRON_OVERRIDE_DIST_PATH;
  require('node:child_process').execFileSync(process.execPath, ['-e', "require('electron')"], {
    cwd: root, env, stdio: ['ignore', 2, 2]
  });
}
assert.equal(fs.readFileSync(path.join(electron, 'version'), 'utf8').trim(), '45.4.1');
assert.equal(require('../node_modules/node-pty/package.json').version, '1.1.0');
const output = path.join(root, 'test-results');
fs.mkdirSync(output, { recursive: true });
const target = fs.mkdtempSync(path.join(output, 'Orcaver-win32-x64-'));
const app = path.join(target, 'resources/app');
const pty = 'node_modules/node-pty';
const native = pty + '/prebuilds/win32-x64';
const sha = file => createHash('sha256').update(fs.readFileSync(file)).digest('hex');
function copy(source, destination) {
  if (fs.statSync(source).isDirectory()) {
    for (const item of fs.readdirSync(source)) copy(path.join(source, item), path.join(destination, item));
    return;
  }
  assert.ok(fs.statSync(source).size > 0, source);
  fs.mkdirSync(path.dirname(destination), { recursive: true });
  fs.copyFileSync(source, destination, fs.constants.COPYFILE_EXCL);
  assert.equal(sha(destination), sha(source), source);
}
for (const item of fs.readdirSync(electron)) {
  if (item === 'resources') continue; // default_app.asar is the development loader.
  copy(path.join(electron, item), path.join(target, item === 'electron.exe' ? 'Orcaver.exe' : item));
}
for (const item of ['LICENSE', 'LICENSES.chromium.html', 'Orcaver.exe']) assert.ok(fs.existsSync(path.join(target, item)));
const entries = [
  // Derive emitted modules from sources so stale dist files cannot enter a package.
  ...fs.readdirSync(path.join(root, 'src'), { recursive: true }).filter(item =>
    item.endsWith('.ts') && !item.endsWith('.d.ts')).map(item => 'dist/' + item.slice(0, -3) + '.js'),
  ...['index.html', 'style.css', 'xterm.css', 'xterm.js', 'addon-fit.js',
    'TerminalLauncher.exe', 'FolderReader.exe'].map(item => 'dist/' + item),
  ...['xterm-LICENSE.txt', 'addon-fit-LICENSE.txt', 'node-pty-LICENSE.txt', 'node-addon-api-LICENSE.md',
    'windows-terminal-LICENSE.txt', 'windows-terminal-NOTICE.md'].map(item => 'dist/licenses/' + item),
  pty + '/package.json', ...['index', 'terminal', 'eventEmitter2', 'utils', 'windowsConoutConnection',
    'windowsPtyAgent', 'windowsTerminal', 'worker/conoutSocketWorker', 'shared/conout'].map(item => pty + '/lib/' + item + '.js'),
  native + '/conpty.node', native + '/conpty/conpty.dll', native + '/conpty/OpenConsole.exe'
];
for (const item of entries) copy(path.join(root, item), path.join(app, item));
copy(path.join(root, 'third_party/Apache-2.0.txt'), path.join(app, 'dist/licenses/Apache-2.0.txt'));
const { name, version, main } = manifest;
fs.writeFileSync(path.join(app, 'package.json'), JSON.stringify({ name, version, main }));
assert.ok(fs.existsSync(path.join(app, main)));
for (const [item, hash] of Object.entries({
  'dist/licenses/Apache-2.0.txt': 'cfc7749b96f63bd31c3c42b5c471bf756814053e847c10f3eb003417bc523d30',
  [native + '/conpty.node']: 'ee8f4e6f4dad71939eecfda11de249400e34bfefe4c8b48af13f3b5476f4035b',
  [native + '/conpty/conpty.dll']: '7c7430632052ff703540b68371ec43821820aa1335d8e11dfbcd9ff00e9daaed',
  [native + '/conpty/OpenConsole.exe']: 'd1fe7faa62f9e955e2ac2371f95d7e5513df4d496255097158f979c94782c5fc',
  'dist/licenses/windows-terminal-LICENSE.txt': '5d177f23ecfeb0ea8e050b6a5a16355e1ae9a0b286436ca8f83ed08b3795be6b',
  'dist/licenses/windows-terminal-NOTICE.md': '224973ca2057b99324c6bf2ac40320c11938e3a2efd53dabbbce61bb66547281'
})) assert.equal(sha(path.join(app, item)), hash, item);
fs.writeFileSync(path.join(target, 'Third-party notices.txt'),
  'Electron: LICENSE\r\nChromium: LICENSES.chromium.html\r\n' +
  'Windows Terminal (ConPTY, OpenConsole), node-pty, node-addon-api, xterm.js, addon-fit: resources/app/dist/licenses/\r\n');
console.log(target);
