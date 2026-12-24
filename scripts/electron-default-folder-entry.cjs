'use strict';
// Isolated test entry, not product code. Errors are never printed.
const path = require('node:path');
const { app, BrowserWindow, ipcMain, dialog } = require('electron');
const { fixedOptions } = require('./electron-default-folder-probe.cjs');
app.whenReady().then(async () => {
  const profile = app.getPath('userData');
  const parent = path.join(__dirname, '..', 'app', 'test-results');
  const options = await fixedOptions(profile, process.env.USERPROFILE, parent);
  const win = new BrowserWindow({ webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false, preload: path.join(__dirname, 'electron-default-folder-preload.cjs') } });
  let requested = false;
  ipcMain.handle('fixture:open', async event => {
    if (requested || event.sender !== win.webContents || event.senderFrame !== win.webContents.mainFrame) return;
    requested = true;
    await dialog.showOpenDialog(win, options);
  });
  await win.loadFile(path.join(__dirname, '..', 'app', 'test', 'default-folder-probe.html'));
}).catch(() => app.exit(1));
