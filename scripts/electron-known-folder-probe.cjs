'use strict';
// Test-only: the caller is responsible for an owned, isolated Electron process.
// Comparison is lexical; stat follows links and is subject to filesystem races.
const path = require('node:path').win32;
const fs = require('node:fs/promises');
function driveAbsolute(value) {
  return typeof value === 'string' && /^[A-Za-z]:[\\/]/.test(value) && !value.includes('\0');
}
async function classifyPath(value, profile, io = fs) {
  if (!driveAbsolute(value) || !driveAbsolute(profile)) return 'unknown-unknown';
  const root = path.resolve(profile), candidate = path.resolve(value);
  const relative = path.relative(root, candidate);
  const relation = relative === '..' || relative.startsWith('..\\') || path.isAbsolute(relative) ? 'outside' : 'inside';
  let existence;
  try { existence = (await io.stat(candidate)).isDirectory() ? 'directory' : 'nondirectory'; }
  catch (error) { existence = error && error.code === 'ENOENT' ? 'missing' : 'unknown'; }
  return `${relation}-${existence}`;
}
async function observeKnownFolders(electronApp, profile, io = fs) {
  if (!electronApp || typeof electronApp.getPath !== 'function') return { home: 'unknown-unknown', downloads: 'unknown-unknown' };
  const result = {};
  for (const name of ['home', 'downloads']) {
    try { result[name] = await classifyPath(electronApp.getPath(name), profile, io); }
    catch { result[name] = 'unknown-unknown'; }
  }
  return result;
}
module.exports = { classifyPath, observeKnownFolders };
