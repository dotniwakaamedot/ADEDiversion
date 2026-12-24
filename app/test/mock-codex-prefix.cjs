'use strict';

// Test-only wrapper. It never reads credentials, accesses the network or writes files.
const path = require('node:path');
const readline = require('node:readline');
if (process.argv.length !== 2 || path.basename(process.cwd()) !== '日本語 作業領域') {
  process.exitCode = 2;
} else {
  process.stdout.write('PREFIX_MOCK_READY_42\r\n');
  const input = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });
  input.once('line', line => {
    process.stdout.write(line === 'probe-42' ? 'PREFIX_MOCK_ACK_42\r\n' : 'PREFIX_MOCK_REJECT_42\r\n');
    process.exitCode = line === 'probe-42' ? 0 : 3;
    input.close();
  });
}
