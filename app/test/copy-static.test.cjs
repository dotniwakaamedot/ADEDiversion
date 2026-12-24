const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const licenses = [
  ['third_party/windows-terminal-1.23.251008001/LICENSE', 'licenses/windows-terminal-LICENSE.txt', 'terminal license\n'],
  ['third_party/windows-terminal-1.23.251008001/NOTICE.md', 'licenses/windows-terminal-NOTICE.md', 'terminal notice\n'],
  ['node_modules/@xterm/xterm/LICENSE', 'licenses/xterm-LICENSE.txt', 'original xterm notice\n'],
  ['node_modules/@xterm/addon-fit/LICENSE', 'licenses/addon-fit-LICENSE.txt', 'original addon notice\n'],
  ['node_modules/node-pty/LICENSE', 'licenses/node-pty-LICENSE.txt', 'original node-pty notice\n'],
  ['node_modules/node-pty/deps/winpty/LICENSE', 'licenses/winpty-LICENSE.txt', 'original winpty notice\n'],
  ['node_modules/node-addon-api/LICENSE.md', 'licenses/node-addon-api-LICENSE.md', 'original node-addon-api notice\n']
];

function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'orcaver-copy-static-'));
  t.after(() => {
    const actual = fs.realpathSync(root);
    const temp = fs.realpathSync(os.tmpdir());
    if (path.dirname(actual) !== temp || !path.basename(actual).startsWith('orcaver-copy-static-')) {
      throw new Error('Refusing to remove an unexpected fixture path');
    }
    fs.rmSync(actual, { recursive: true, force: true });
  });
  function write(relative, value) {
    const target = path.join(root, relative);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, value);
  }
  write('scripts/copy-static.cjs', fs.readFileSync(path.join(__dirname, '../scripts/copy-static.cjs')));
  write('src/index.html', 'html');
  write('src/style.css', 'css');
  for (const [source, , content] of licenses) write(source, content);
  write('node_modules/@xterm/xterm/lib/xterm.js', 'xterm');
  write('node_modules/@xterm/xterm/css/xterm.css', 'xterm css');
  write('node_modules/@xterm/addon-fit/lib/addon-fit.js', 'addon');
  return { root, write, run: () => spawnSync(process.execPath, [path.join(root, 'scripts/copy-static.cjs')], { encoding: 'utf8' }) };
}

test('runtime assets and their distinct original licenses are copied', t => {
  const f = fixture(t);
  const result = f.run();
  assert.equal(result.status, 0, result.stderr);
  for (const [, destination, content] of licenses) {
    assert.equal(fs.readFileSync(path.join(f.root, 'dist', destination), 'utf8'), content);
  }
  assert.equal(fs.readFileSync(path.join(f.root, 'dist/xterm.js'), 'utf8'), 'xterm');
  assert.equal(fs.readFileSync(path.join(f.root, 'dist/addon-fit.js'), 'utf8'), 'addon');
});

for (const [source] of licenses) {
  test(`missing or empty ${source} fails before copying assets`, t => {
    const f = fixture(t);
    fs.unlinkSync(path.join(f.root, source));
    assert.notEqual(f.run().status, 0);
    assert.equal(fs.existsSync(path.join(f.root, 'dist/xterm.js')), false);
    f.write(source, '  \n');
    assert.notEqual(f.run().status, 0);
    assert.equal(fs.existsSync(path.join(f.root, 'dist/xterm.js')), false);
  });
}
