'use strict';
// Test-only observation. Never calls preventDefault or changes app lifecycle.
function installLifecycleProbe(app, emit) {
  const send = name => { try { emit(`ORCAVER_LIFECYCLE:${name}\n`); } catch {} };
  app.on('browser-window-created', (_event, win) => {
    win.on('close', () => send('window-close'));
    win.on('closed', () => send('window-closed'));
  });
  app.on('window-all-closed', () => send('window-all-closed'));
  app.on('before-quit', () => send('before-quit'));
  app.on('quit', () => send('quit'));
}
module.exports = { installLifecycleProbe };
