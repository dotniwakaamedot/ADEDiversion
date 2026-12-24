'use strict';
// Test-only Electron entry. Electron 45 imports this file as the entry module.
const electron = require('electron');
const path = require('node:path');
const { installDialogStub } = require('./electron-dialog-proxy-helper.cjs');
installDialogStub(electron, path.join(__dirname, '..', 'app', 'test-results'), process.env);
require('../app/dist/main.js');
