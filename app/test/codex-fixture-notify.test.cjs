'use strict';
const {test}=require('node:test');const assert=require('node:assert/strict');const fs=require('node:fs');const os=require('node:os');const path=require('node:path');const {spawnSync}=require('node:child_process');
test('notify accepts the dummy JSON argument and rejects unrelated input',t=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'fixture-notify-'));t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));const marker=path.join(dir,'marker');const script=path.resolve(__dirname,'../../scripts/codex-fixture-notify.cjs');const env={...process.env,FIXTURE_NOTIFY_MARKER:marker};
 let r=spawnSync(process.execPath,[script,'{"type":"agent-turn-complete","turn-id":"fixture"}'],{env,timeout:5000});assert.equal(r.status,0);assert.equal(fs.readFileSync(marker,'utf8'),'seen');fs.unlinkSync(marker);
 r=spawnSync(process.execPath,[script,'{"type":"other"}'],{env,timeout:5000});assert.equal(r.status,3);assert.equal(fs.existsSync(marker),false);
});
