'use strict';
// Test-only: derives exactly one expected folder from a fresh runner profile.
const path = require('node:path');
const fs = require('node:fs/promises');
async function fixedOptions(profile, userProfile, expectedParent, io = fs) {
  if (typeof profile !== 'string' || typeof userProfile !== 'string' || typeof expectedParent !== 'string' ||
      path.normalize(path.dirname(profile)).toLowerCase() !== path.normalize(expectedParent).toLowerCase() ||
      !/^electron-job-[0-9a-f]{32}$/i.test(path.basename(profile)) ||
      path.normalize(userProfile).toLowerCase() !== path.normalize(profile).toLowerCase()) throw Error('fixture');
  const folder = path.join(profile, 'default-folder-empty');
  // The child must not be touched until the profile itself passes inspection.
  const rootInfo = await io.lstat(profile);
  if (rootInfo.isSymbolicLink() || !rootInfo.isDirectory()) throw Error('fixture');
  const folderInfo = await io.lstat(folder);
  if (folderInfo.isSymbolicLink() || !folderInfo.isDirectory() || (await io.readdir(folder)).length !== 0) throw Error('fixture');
  return { defaultPath: folder, properties: ['openDirectory'], title: 'プロジェクトフォルダーを選択' };
}
module.exports = { fixedOptions };
