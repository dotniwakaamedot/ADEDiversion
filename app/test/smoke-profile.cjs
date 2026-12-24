const fs = require('node:fs/promises');
const path = require('node:path');

// Test profiles are direct, owned children of this application's test-results.
async function createProfile(appRoot) {
  const app = await fs.realpath(appRoot);
  const basePath = path.join(app, 'test-results');
  await fs.mkdir(basePath, { recursive: true });
  const baseStat = await fs.lstat(basePath);
  const base = await fs.realpath(basePath);
  if (!baseStat.isDirectory() || baseStat.isSymbolicLink() || path.relative(app, base) !== 'test-results') {
    throw new Error('Unsafe smoke profile parent');
  }
  const profile = await fs.mkdtemp(path.join(base, 'smoke-'));
  return { base, profile };
}

async function removeProfile(owned) {
  const { base, profile } = owned;
  if (!path.isAbsolute(base) || !path.isAbsolute(profile) || path.dirname(profile) !== base || !path.basename(profile).startsWith('smoke-')) {
    throw new Error('Unsafe smoke profile path');
  }
  const baseStat = await fs.lstat(base);
  const profileStat = await fs.lstat(profile);
  const realBase = await fs.realpath(base);
  const realProfile = await fs.realpath(profile);
  if (!baseStat.isDirectory() || baseStat.isSymbolicLink() || !profileStat.isDirectory() || profileStat.isSymbolicLink() ||
      path.relative(realBase, realProfile) !== path.basename(profile) || path.relative(base, realBase) !== '') {
    throw new Error('Smoke profile ownership could not be verified');
  }
  await fs.rm(profile, { recursive: true });
}

module.exports = { createProfile, removeProfile };
