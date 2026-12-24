'use strict';
// Test-only notification handler. Ignore the JSON body and write no user data.
const fs=require('node:fs');
if(process.argv.length!==3 || !process.env.FIXTURE_NOTIFY_MARKER)process.exit(2);
try { const event=JSON.parse(process.argv[2]); if(event.type!=='agent-turn-complete')process.exit(3); }
catch { process.exit(4); }
fs.writeFileSync(process.env.FIXTURE_NOTIFY_MARKER,'seen');
