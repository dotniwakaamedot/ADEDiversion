'use strict';
// Loaded only as the isolated missing-cycle test entry.
const { app } = require('electron');
const { installLifecycleProbe } = require('./electron-lifecycle-probe-helper.cjs');
installLifecycleProbe(app, value => process.stderr.write(value));
require('../app/dist/main.js');
