'use strict';
// Two fixed, noninteractive cases. Never runs a Codex turn or reads user config.
const fs=require('node:fs');const path=require('node:path');const crypto=require('node:crypto');const {spawn}=require('node:child_process');
const root=path.resolve(__dirname,'..');const profile=fs.mkdtempSync(path.join(root,'app','test-results','direct-handle-'));
for(const x of ['home','roaming','local','temp','codex'])fs.mkdirSync(path.join(profile,x));
const original=path.join(root,'app','test-results','codex-native-path-check-20261120','\u5b9f\u884c \u30d5\u30a1\u30a4\u30eb','codex.exe');
const expected='8d06dc231dba649c7d48d3eecab239c452a1ac498c41dd6492a6f301b90a22ce';
const hash=file=>crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
if(!fs.lstatSync(original).isFile()||fs.lstatSync(original).isSymbolicLink()||hash(original)!==expected)throw Error('unverified source');
const codex=path.join(profile,'codex-fixture.exe');fs.copyFileSync(original,codex,fs.constants.COPYFILE_EXCL);if(hash(codex)!==expected)throw Error('unverified copy');
const ps=path.join(process.env.SystemRoot,'System32','WindowsPowerShell','v1.0','powershell.exe');
const q=s=>"'"+s.replace(/'/g,"''")+"'";
const baseEnv={SystemRoot:process.env.SystemRoot,WINDIR:process.env.SystemRoot,PATH:path.join(process.env.SystemRoot,'System32'),USERPROFILE:path.join(profile,'home'),HOME:path.join(profile,'home'),APPDATA:path.join(profile,'roaming'),LOCALAPPDATA:path.join(profile,'local'),TEMP:path.join(profile,'temp'),TMP:path.join(profile,'temp'),CODEX_HOME:path.join(profile,'codex')};
function run(label,exe,args,expectedExit){return new Promise(resolve=>{
 const env={...baseEnv,FIXTURE_EXE:exe,FIXTURE_ARGS:args,FIXTURE_CWD:profile,FIXTURE_EXPECTED:String(expectedExit)};
 const child=spawn(ps,['-NoProfile','-NonInteractive','-Command',`Invoke-Expression (Get-Content -Raw -LiteralPath ${q(path.join(root,'scripts','codex-direct-handle-fixture.ps1'))})`],{cwd:profile,env,windowsHide:true,stdio:['ignore','pipe','pipe']});
 let data='',expired=false,done=false;child.stdout.on('data',x=>data=(data+x).slice(-1024));child.stderr.resume();
 const deadline=setTimeout(()=>{expired=true;child.kill()},25000);const hard=setTimeout(()=>{if(done)return;done=true;child.stdout.destroy();child.stderr.destroy();child.unref();resolve(false)},30000);
 child.once('error',()=>{if(done)return;done=true;clearTimeout(deadline);clearTimeout(hard);resolve(false)});
 child.once('close',code=>{if(done)return;done=true;clearTimeout(deadline);clearTimeout(hard);const fixed=data.trim();const valid=/^(?:created=1:member=1:signaled=1:exit=(?:expected|other):job=(?:zero|unconfirmed)|process=unconfirmed:wait=\d{1,10}|failure=(?:setup|create|membership|resume|wait|exit|job):win32=(?:\d{1,10}|unknown))$/.test(fixed);console.log(label+':'+(valid?fixed:'unavailable')+':deadline='+(expired?'expired':'ok'));resolve(code===0&&!expired&&fixed==='created=1:member=1:signaled=1:exit=expected:job=zero');});
});}
(async()=>{if(!await run('console',path.join(process.env.SystemRoot,'System32','cmd.exe'),'/d /c exit 17',17)){process.exitCode=1;return;}if(!await run('version',codex,'--version',0))process.exitCode=1;})().catch(()=>{console.log('fixture=failed');process.exitCode=1});
