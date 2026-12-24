const path = require('node:path');
const root = path.join(__dirname, '..');
if (process.platform === 'win32' && process.arch === 'x64') {
  for (const name of ['FolderReader', 'TerminalLauncher']) require('node:child_process').execFileSync(
    path.join(process.env.SystemRoot, 'Microsoft.NET/Framework64/v4.0.30319/csc.exe'),
    ['/nologo', '/platform:x64', '/out:' + path.join(root, 'dist', name + '.exe'), path.join(__dirname, name + '.cs')],
    { cwd: root, windowsHide: true, stdio: 'inherit' });
}
