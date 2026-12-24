'use strict';
const {test}=require('node:test');const assert=require('node:assert/strict');const fs=require('node:fs');const path=require('node:path');const os=require('node:os');const {spawnSync}=require('node:child_process');
test('audit summarizes fake RPC responses without exposing contents',t=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'hooks-audit-'));t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 const script=path.resolve(__dirname,'../../scripts/codex-hooks-audit-child.ps1');const ps=path.join(process.env.SystemRoot,'System32','WindowsPowerShell','v1.0','powershell.exe');
 const second=path.join(dir,'second');fs.mkdirSync(second);const output=path.join(dir,'summary.json');const env={...process.env,AUDIT_TEST_MODE:'fixture',AUDIT_EXE:process.execPath,AUDIT_FAKE_SCRIPT:path.join(__dirname,'fake-hooks-appserver.cjs'),AUDIT_CWD_A:dir,AUDIT_CWD_B:second,AUDIT_OUTPUT:output};
 const escaped=script.replace(/'/g,"''");const p=spawnSync(ps,['-NoProfile','-NonInteractive','-Command',`Invoke-Expression (Get-Content -Raw -LiteralPath '${escaped}')`],{env,timeout:10000,windowsHide:true,encoding:'utf8'});
 assert.equal(p.status,0);const value=JSON.parse(fs.readFileSync(output,'utf8'));
 assert.equal(value.process,'running');assert.deepEqual({...value,process:'running'},{state:'complete',stage:'done',readFailure:'none',process:'running',groups:2,managed:1,enabledManaged:1,other:1,warnings:0,errors:0,requirements:'unknown',feature:'unknown',notify:'unknown'});
 for(const failure of ['duplicate','missing-enabled','init-error','list-error','eof','nonjson']){
  const r=spawnSync(ps,['-NoProfile','-NonInteractive','-Command',`Invoke-Expression (Get-Content -Raw -LiteralPath '${escaped}')`],{env:{...env,AUDIT_FAKE_FAILURE:failure},timeout:10000,windowsHide:true,encoding:'utf8'});
  assert.equal(r.status,0);const v=JSON.parse(fs.readFileSync(output,'utf8'));assert.equal(v.state,'unavailable');assert.equal(v.stage,({duplicate:'cwd','missing-enabled':'boolean','init-error':'init-error','list-error':'list-error',eof:'read-init',nonjson:'read-init'})[failure]);assert.equal(v.readFailure,(['eof','nonjson'].includes(failure)?failure:'none'));
 }
});
