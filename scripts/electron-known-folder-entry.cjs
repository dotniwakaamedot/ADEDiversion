'use strict';
// Launched only by the isolated owned-Job test runner; no application changes.
const path = require('node:path');
const { app, BrowserWindow } = require('electron');
const { observeKnownFolders } = require('./electron-known-folder-probe.cjs');
app.whenReady().then(async () => {
  const profile = app.getPath('userData');
  const expectedParent = path.join(__dirname, '..', 'app', 'test-results');
  if (path.normalize(path.dirname(profile)).toLowerCase() !== path.normalize(expectedParent).toLowerCase() ||
      !/^electron-job-[0-9a-f]{32}$/i.test(path.basename(profile)) ||
      path.normalize(process.env.USERPROFILE || '').toLowerCase() !== path.normalize(profile).toLowerCase()) throw Error('profile');
  const result = await observeKnownFolders(app, profile);
  const accepted = /^(?:inside|outside)-(?:directory|nondirectory|missing|unknown)$|^unknown-unknown$/;
  if (!accepted.test(result.home) || !accepted.test(result.downloads)) throw Error('classification');
  const win = new BrowserWindow({ show: false, webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false } });
  await win.loadFile(path.join(__dirname, '..', 'app', 'test', 'known-folder-probe.html'));
  // Only fixed enum strings cross into the isolated renderer.
  await win.webContents.executeJavaScript(`document.querySelector('#home').textContent=${JSON.stringify(result.home)};document.querySelector('#downloads').textContent=${JSON.stringify(result.downloads)};`);
}).catch(() => app.exit(1));
