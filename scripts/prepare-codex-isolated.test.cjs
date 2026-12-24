'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { isolatedEnvironment, config } = require('./prepare-codex-isolated.cjs');

test('test environment retains no user credentials or unrelated environment variables', () => {
  const profile = path.resolve('test-profile');
  const original = { SystemRoot: path.parse(profile).root, OPENAI_API_KEY: 'secret', CODEX_HOME: 'real-home',
    USERPROFILE: 'real-profile', APPDATA: 'real-data', PATH: 'untrusted', NODE_OPTIONS: 'untrusted', HOME: 'real-home' };
  const env = isolatedEnvironment(profile, original);
  assert.equal(env.CODEX_HOME, path.join(profile, 'codex'));
  assert.equal(env.USERPROFILE, path.join(profile, 'home'));
  assert.equal(env.APPDATA, path.join(profile, 'roaming'));
  assert.equal(env.LOCALAPPDATA, path.join(profile, 'local'));
  assert.equal(env.TEMP, path.join(profile, 'temp'));
  for (const name of ['OPENAI_API_KEY', 'NODE_OPTIONS', 'HOME']) assert.equal(Object.hasOwn(env, name), false);
  assert.equal(env.PATH.split(path.delimiter)[0], path.join(profile, 'bin'));
  assert.equal(config, 'cli_auth_credentials_store = "file"\n');
});
test('a relative profile or missing system directory is rejected', () => {
  assert.throws(() => isolatedEnvironment('relative', { SystemRoot: path.parse(process.cwd()).root }));
  assert.throws(() => isolatedEnvironment(process.cwd(), {}));
});
