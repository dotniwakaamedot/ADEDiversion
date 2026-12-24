// Test-only Electron entry. Production settings remain in the actual app entry.
// `electron .` and this bootstrap may differ in app.getAppPath(); compare both.
const { app } = require('electron');
const path = require('node:path');

const shouldShow = process.argv.includes('--orcaver-observe-show');
const disableThrottling = process.argv.includes('--orcaver-observe-disable-throttling');
app.on('browser-window-created', (_event, window) => {
  // Diagnostic opt-in only. This deliberately differs from production runtime settings.
  if (disableThrottling) window.webContents.setBackgroundThrottling(false);
  let samples = 0;
  const report = (event) => {
    if (window.isDestroyed() || samples++ >= 30) return;
    try {
      const bounds = window.getBounds();
      const facts = { event, disableThrottling, visible: window.isVisible(), minimized: window.isMinimized(),
        focused: window.isFocused(), bounds: { x: bounds.x, y: bounds.y, width: bounds.width, height: bounds.height } };
      process.stderr.write(`ORCAVER_WINDOW ${JSON.stringify(facts)}\n`);
      if (!window.webContents.isDestroyed()) {
        void window.webContents.executeJavaScript(`({ visibility: document.visibilityState, focus: document.hasFocus() })`)
          .then(renderer => process.stderr.write(`ORCAVER_RENDERER ${JSON.stringify({ event, ...renderer })}\n`))
          .catch(() => {});
      }
    } catch { /* diagnostic only */ }
  };
  for (const event of ['show', 'hide', 'minimize', 'restore', 'focus', 'blur']) window.on(event, () => report(event));
  window.webContents.on('did-finish-load', () => {
    report('did-finish-load');
    if (shouldShow && !window.isDestroyed()) {
      if (window.isMinimized()) window.restore();
      window.show();
      report('explicit-test-show');
    }
  });
  report('created');
  const timer = setInterval(() => report('sample'), 1000);
  timer.unref();
  window.once('closed', () => clearInterval(timer));
});

require(path.join(__dirname, '..', 'dist', 'main.js'));
