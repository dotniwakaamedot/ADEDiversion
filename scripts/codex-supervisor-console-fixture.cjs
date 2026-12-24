'use strict';
// Harmless diagnostic of the PowerShell/Job supervision path; never launches Codex.
const fs=require('node:fs');
const path=require('node:path');
const {spawn}=require('node:child_process');
const crypto=require('node:crypto');
if(process.argv.length>3 || (process.argv[2] && process.argv[2]!=='--codex-version'))throw Error('unsupported case');
const version=process.argv[2]==='--codex-version';
const root=path.resolve(__dirname,'..');
const profile=fs.mkdtempSync(path.join(root,'app','test-results','owned-console-'));
const source=fs.readFileSync(path.join(root,'scripts','job-object-smoke.ps1'),'utf8');
const q=s=>"'"+s.replace(/'/g,"''")+"'";
const cmd=path.join(process.env.SystemRoot,'System32','cmd.exe');
let program=cmd,args='/d /c exit 17';
if(version){
 const sourceExe=path.join(root,'app','test-results','codex-native-path-check-20261120','\u5b9f\u884c \u30d5\u30a1\u30a4\u30eb','codex.exe');
 const expected='8d06dc231dba649c7d48d3eecab239c452a1ac498c41dd6492a6f301b90a22ce';
 const hash=file=>crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
 if(!fs.lstatSync(sourceExe).isFile()||fs.lstatSync(sourceExe).isSymbolicLink()||hash(sourceExe)!==expected)throw Error('invalid executable');
 program=path.join(profile,'codex-fixture.exe');fs.copyFileSync(sourceExe,program,fs.constants.COPYFILE_EXCL);if(hash(program)!==expected)throw Error('invalid copy');
 args='--version';
}
const before=path.join(profile,'before'),after=path.join(profile,'after'),exit=path.join(profile,'exit');
const stderr=path.join(profile,'stderr');
const command=`$ErrorActionPreference='Stop'; try { [IO.File]::WriteAllText(${q(before)},'1'); & ${q(program)} ${args} 2> ${q(stderr)}; [IO.File]::WriteAllText(${q(exit)},[string]$LASTEXITCODE); [IO.File]::WriteAllText(${q(after)},'1'); } catch { [IO.File]::WriteAllText(${q(path.join(profile,'exception'))},$_.Exception.GetType().Name); } `;
const inject='Start-Sleep -Seconds 20";';
const gate='      Check(a.active >= 2, "No child observed in job");';
if(!source.includes(inject)||!source.includes(gate))throw Error('fixture mismatch');
const escaped=command.replace(/\\/g,'\\\\').replace(/"/g,'\\"');
const script=source.replace(inject,escaped+'$w.WriteByte(79);$w.Flush();Start-Sleep -Seconds 60";').replace(gate,gate+`
      until=DateTime.UtcNow.AddSeconds(15); available=0;
      do { Check(PeekNamedPipe(parentRead,IntPtr.Zero,0,IntPtr.Zero,out available,IntPtr.Zero),"Peek completion"); if(available>0)break; Thread.Sleep(50); } while(DateTime.UtcNow<until);
      Check(available>0,"Completion deadline"); byte[] done=new byte[1]; Check(ReadFile(parentRead,done,1,out read,IntPtr.Zero)&&read==1&&done[0]==79,"Completion response");`);
const scriptFile=path.join(profile,'supervisor.ps1');fs.writeFileSync(scriptFile,script);
const ps=path.join(process.env.SystemRoot,'System32','WindowsPowerShell','v1.0','powershell.exe');
for(const name of ['home','roaming','local','temp','codex'])fs.mkdirSync(path.join(profile,name));
const env={SystemRoot:process.env.SystemRoot,WINDIR:process.env.SystemRoot,PATH:path.join(process.env.SystemRoot,'System32'),USERPROFILE:path.join(profile,'home'),HOME:path.join(profile,'home'),APPDATA:path.join(profile,'roaming'),LOCALAPPDATA:path.join(profile,'local'),TEMP:path.join(profile,'temp'),TMP:path.join(profile,'temp'),CODEX_HOME:path.join(profile,'codex')};
const child=spawn(ps,['-NoProfile','-NonInteractive','-Command',`Invoke-Expression (Get-Content -Raw -LiteralPath ${q(scriptFile)})`],{cwd:profile,env,windowsHide:true,stdio:['ignore','pipe','pipe']});
let out='',expired=false,done=false;
child.stdout.on('data',data=>{out=(out+data).slice(-4096)});child.stderr.resume();
const timer=setTimeout(()=>{expired=true;child.kill()},25000);
const hard=setTimeout(()=>{if(done)return;done=true;child.stdout.destroy();child.stderr.destroy();child.unref();console.log('supervisor=unconfirmed');process.exitCode=1},30000);
child.once('error',()=>{if(done)return;done=true;clearTimeout(timer);clearTimeout(hard);console.log('supervisor=error');process.exitCode=1});
child.once('close',code=>{
 if(done)return;done=true;clearTimeout(timer);clearTimeout(hard);
 const exitValue=fs.existsSync(exit)&&fs.statSync(exit).size<=16?fs.readFileSync(exit,'utf8').trim():'';
 const result={supervisor:code===0&&out.includes('job-active-zero')?'confirmed':'unconfirmed',expired,before:fs.existsSync(before),after:fs.existsSync(after),exit:exitValue===(version?'0':'17')?'expected':exitValue===''?'empty':'other'};
 console.log(JSON.stringify(result)); if(result.supervisor!=='confirmed'||expired||!result.before||!result.after||result.exit!=='expected')process.exitCode=1;
});
