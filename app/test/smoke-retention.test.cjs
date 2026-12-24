const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
test('GUI smoke entry points retain profiles without verified process-tree exit', () => {
  for (const name of ['smoke.cjs','smoke-diversion.cjs','smoke-diversion-missing.cjs','smoke-clean-rename-delete.cjs','smoke-unresolved-merge.cjs','smoke-terminal-csp.cjs','smoke-codex.cjs']) {
    const source = fs.readFileSync(path.join(__dirname, name), 'utf8');
    assert.doesNotMatch(source, /await\s+removeProfile\s*\(/, name);
    assert.match(source, /profile retained/i, name);
  }
});
