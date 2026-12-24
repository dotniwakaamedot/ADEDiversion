'use strict';
// Read-only RPCs in a new owned Job. Never starts a Codex thread or a turn.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const {spawn}=require('node:child_process');
const root=path.resolve(__dirname,'..');const profile=fs.mkdtempSync(path.join(root,'app','test-results','hooks-audit-'));
const exe=path.join(root,'app','test-results','codex-native-path-check-20261120','\u5b9f\u884c \u30d5\u30a1\u30a4\u30eb','codex.exe');
const expected='8d06dc231dba649c7d48d3eecab239c452a1ac498c41dd6492a6f301b90a22ce';
if(!fs.lstatSync(exe).isFile()||fs.lstatSync(exe).isSymbolicLink()||crypto.createHash('sha256').update(fs.readFileSync(exe)).digest('hex')!==expected)throw Error('unverified executable');
const output=path.join(profile,'summary.json');const q=s=>"'"+s.replace(/'/g,"''")+"'";
const childScript=path.join(root,'scripts','codex-hooks-audit-child.ps1');
const command=`Invoke-Expression (Get-Content -Raw -LiteralPath ${q(childScript)}); `;
const source=fs.readFileSync(path.join(root,'scripts','job-object-smoke.ps1'),'utf8');
const inject='Start-Sleep -Seconds 20";';const gate='      Check(a.active >= 2, "No child observed in job");';
if(!source.includes(inject)||!source.includes(gate))throw Error('fixture mismatch');
const escaped=command.replace(/\\/g,'\\\\').replace(/"/g,'\\"');
const script=source.replace(inject,escaped+'$w.WriteByte(79);$w.Flush();Start-Sleep -Seconds 60";').replace(gate,gate+`
      until=DateTime.UtcNow.AddSeconds(35); available=0;
      do { Check(PeekNamedPipe(parentRead,IntPtr.Zero,0,IntPtr.Zero,out available,IntPtr.Zero),"Peek completion"); if(available>0)break; Thread.Sleep(50); } while(DateTime.UtcNow<until);
      Check(available>0,"Completion deadline"); byte[] done=new byte[1]; Check(ReadFile(parentRead,done,1,out read,IntPtr.Zero)&&read==1&&done[0]==79,"Completion response");`);
const supervisor=path.join(profile,'supervisor.ps1');fs.writeFileSync(supervisor,script);
const ps=path.join(process.env.SystemRoot,'System32','WindowsPowerShell','v1.0','powershell.exe');
const env={...process.env,AUDIT_TEST_MODE:'off',AUDIT_EXE:exe,AUDIT_CWD_A:'D:\\Fixtures\\DiversionSample',AUDIT_CWD_B:root,AUDIT_OUTPUT:output};
const p=spawn(ps,['-NoProfile','-NonInteractive','-Command',`Invoke-Expression (Get-Content -Raw -LiteralPath ${q(supervisor)})`],{cwd:root,env,windowsHide:true,stdio:['ignore','pipe','pipe']});
let out='',done=false,expired=false;p.stdout.on('data',x=>out=(out+x).slice(-4096));p.stderr.resume();
const deadline=setTimeout(()=>{expired=true;p.kill()},50000);const hard=setTimeout(()=>{if(done)return;done=true;p.stdout.destroy();p.stderr.destroy();p.unref();console.log('audit=unconfirmed:job=unconfirmed');process.exitCode=1},55000);
p.once('error',()=>{if(done)return;done=true;clearTimeout(deadline);clearTimeout(hard);console.log('audit=unavailable:job=unconfirmed');process.exitCode=1});
p.once('close',code=>{if(done)return;done=true;clearTimeout(deadline);clearTimeout(hard);const job=code===0&&!expired&&out.includes('job-active-zero');if(!job){console.log('audit=unconfirmed:job=unconfirmed');process.exitCode=1;return;}
 try {if(fs.statSync(output).size>2048)throw Error();const d=JSON.parse(fs.readFileSync(output,'utf8'));const counts=['groups','managed','enabledManaged','other','warnings','errors'];if(!counts.every(k=>Number.isSafeInteger(d[k])&&d[k]>=0&&d[k]<=10000)||!['complete','incomplete','unavailable'].includes(d.state)||!['spawn','send-init','read-init','init-error','send-list','read-list','list-error','schema-group','cwd','boolean','done'].includes(d.stage)||!['none','timeout','eof','oversize','nonjson','read-error','unmatched-limit'].includes(d.readFailure)||!['unknown','running','exited-zero','exited-nonzero'].includes(d.process)||!['none','hooks-present','hooks-absent','unknown'].includes(d.requirements)||!['enabled','disabled','unknown'].includes(d.feature)||!['none','configured','unknown'].includes(d.notify))throw Error();console.log(JSON.stringify({state:d.state,stage:d.stage,readFailure:d.readFailure,process:d.process,groups:d.groups,managed:d.managed,enabledManaged:d.enabledManaged,other:d.other,warnings:d.warnings,errors:d.errors,requirements:d.requirements,feature:d.feature,notify:d.notify,job:'confirmed'}));if(d.state!=='complete')process.exitCode=1;}
 catch{console.log('audit=unavailable:job=confirmed');process.exitCode=1;}
});
