'use strict';
// Test-only helper. The caller must use a freshly owned isolated profile.
const fs = require('node:fs');
const path = require('node:path');
function installDialogStub(electron, base, env) {
  const profile = path.resolve(electron.app.getPath('userData'));
  const parent = path.resolve(base);
  if (path.dirname(profile).toLowerCase() !== parent.toLowerCase() ||
      !/^electron-job-[0-9a-f]{32}$/i.test(path.basename(profile)) ||
      path.resolve(env.USERPROFILE || '').toLowerCase() !== profile.toLowerCase()) throw new Error('invalid test profile');
  const workspace = path.join(profile, 'workspace-present');
  for (const item of [parent, profile, workspace]) {
    const st = fs.lstatSync(item);
    if (!st.isDirectory() || st.isSymbolicLink() || fs.realpathSync(item).toLowerCase() !== path.resolve(item).toLowerCase()) throw new Error('invalid test directory');
  }
  let used = false;
  Object.defineProperty(electron.dialog, 'showOpenDialog', { configurable: true, value: async (owner, options) => {
    if (used || !owner || !options || !Array.isArray(options.properties) || options.properties.length !== 1 || options.properties[0] !== 'openDirectory') throw new Error('unexpected dialog');
    used = true;
    return { canceled: false, filePaths: [workspace] };
  } });
}
module.exports = { installDialogStub };
