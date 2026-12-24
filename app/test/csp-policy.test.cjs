const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

test('xterm style elements are allowed without enabling inline scripts or inline style attributes', () => {
  const html = fs.readFileSync(path.join(__dirname, '../src/index.html'), 'utf8');
  const match = /<meta\s+http-equiv="Content-Security-Policy"\s+content="([^"]+)"/i.exec(html);
  assert.ok(match, 'CSP meta is required');
  const directives = new Map();
  for (const part of match[1].split(';')) {
    const [name, ...values] = part.trim().split(/\s+/);
    if (!name) continue;
    assert.equal(directives.has(name), false, `duplicate ${name}`);
    directives.set(name, values);
  }
  assert.deepEqual(directives.get('script-src'), ["'self'"]);
  assert.deepEqual(directives.get('default-src'), ["'self'"]);
  // More specific directives override their fallback, so they must not weaken it.
  if (directives.has('script-src-elem')) assert.deepEqual(directives.get('script-src-elem'), ["'self'"]);
  if (directives.has('script-src-attr')) assert.deepEqual(directives.get('script-src-attr'), ["'none'"]);
  assert.deepEqual(directives.get('style-src'), ["'self'"]);
  assert.deepEqual(directives.get('style-src-elem'), ["'self'", "'unsafe-inline'"]);
  if (directives.has('style-src-attr')) assert.deepEqual(directives.get('style-src-attr'), ["'none'"]);
  assert.deepEqual(directives.get('object-src'), ["'none'"]);
  assert.deepEqual(directives.get('base-uri'), ["'none'"]);
  assert.deepEqual(directives.get('form-action'), ["'none'"]);
});
