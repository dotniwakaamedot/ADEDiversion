const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const files = [
  ['third_party/windows-terminal-1.23.251008001/LICENSE', 'licenses/windows-terminal-LICENSE.txt', true],
  ['third_party/windows-terminal-1.23.251008001/NOTICE.md', 'licenses/windows-terminal-NOTICE.md', true],
  // Preserve original notices for the app's runtime dependencies. The final
  // distribution still needs an audit against the files actually packaged.
  ['node_modules/@xterm/xterm/LICENSE', 'licenses/xterm-LICENSE.txt', true],
  ['node_modules/@xterm/addon-fit/LICENSE', 'licenses/addon-fit-LICENSE.txt', true],
  ['node_modules/node-pty/LICENSE', 'licenses/node-pty-LICENSE.txt', true],
  ['node_modules/node-pty/deps/winpty/LICENSE', 'licenses/winpty-LICENSE.txt', true],
  ['node_modules/node-addon-api/LICENSE.md', 'licenses/node-addon-api-LICENSE.md', true],
  ['src/index.html', 'index.html'],
  ['src/style.css', 'style.css'],
  ['node_modules/@xterm/xterm/lib/xterm.js', 'xterm.js'],
  ['node_modules/@xterm/xterm/css/xterm.css', 'xterm.css'],
  ['node_modules/@xterm/addon-fit/lib/addon-fit.js', 'addon-fit.js']
];

// Read and validate all inputs before copying anything. A missing or empty
// license is a build error, even when assets from an older build are present.
const contents = files.map(([source, target, license]) => {
  const content = fs.readFileSync(path.join(root, source));
  if (license && !content.toString('utf8').trim()) throw new Error(`Empty license: ${source}`);
  return { target, content };
});
for (const { target, content } of contents) {
  const destination = path.join(root, 'dist', target);
  fs.mkdirSync(path.dirname(destination), { recursive: true });
  fs.writeFileSync(destination, content);
}
