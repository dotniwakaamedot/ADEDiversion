'use strict';
// Test-only. No inherited credentials, network endpoint, project, or config.
// Codex is started suspended in a Job and observed through its own process handle.
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const crypto = require('node:crypto');
const {spawn} = require('node:child_process');
const root = path.resolve(__dirname, '..');
const exe = path.join(root,'app','test-results','codex-native-path-check-20261120','\u5b9f\u884c \u30d5\u30a1\u30a4\u30eb','codex.exe');
const expectedCodexHash='8d06dc231dba649c7d48d3eecab239c452a1ac498c41dd6492a6f301b90a22ce';
function hash(file){return crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');}
function regular(file){const s=fs.lstatSync(file);return s.isFile()&&!s.isSymbolicLink();}
const base = fs.mkdtempSync(path.join(root,'app','test-results','codex-local-turn-'));
const q = value => "'" + value.replace(/'/g,"''") + "'";
const toml = value => JSON.stringify(value.replace(/\\/g,'/'));
const events = [
 {type:'response.created',response:{id:'fixture-response'}},
 {type:'response.output_item.done',item:{type:'message',role:'assistant',id:'fixture-message',content:[{type:'output_text',text:'FIXTURE_OK'}]}},
 {type:'response.completed',response:{id:'fixture-response',usage:{input_tokens:0,input_tokens_details:null,output_tokens:0,output_tokens_details:null,total_tokens:0}}}
];
async function runCase(port, enabled) {
 const profile=path.join(base,enabled?'control':'disabled');
 for(const name of ['home','roaming','local','temp','codex','workspace']) fs.mkdirSync(path.join(profile,name),{recursive:true});
 if(!regular(exe)||hash(exe)!==expectedCodexHash||!regular(process.execPath)) throw Error('executable mismatch');
 const nodeHash=hash(process.execPath);
 const ownedExe=path.join(profile,'codex-fixture.exe'); fs.copyFileSync(exe,ownedExe,fs.constants.COPYFILE_EXCL);
 if(!regular(ownedExe)||hash(ownedExe)!==expectedCodexHash||hash(process.execPath)!==nodeHash) throw Error('copied executable mismatch');
 const marker=kind=>path.join(profile,kind+'.marker');
 const ps=path.join(process.env.SystemRoot,'System32','WindowsPowerShell','v1.0','powershell.exe');
 const encoded=kind=>Buffer.from(`[IO.File]::WriteAllText(${q(marker(kind))},'seen')`,'utf16le').toString('base64');
 fs.writeFileSync(path.join(profile,'codex','hooks.json'),JSON.stringify({hooks:{SessionStart:[{hooks:[{type:'command',command:`"${ps}" -NoProfile -NonInteractive -EncodedCommand ${encoded('hook')}`}]}]}}));
 const config=`model_provider = "fixture"\nmodel = "gpt-5.1-codex-mini"\ncli_auth_credentials_store = "file"\nmcp_oauth_credentials_store = "file"\nnotify = [${toml(process.execPath)}, ${toml(path.join(root,'scripts','codex-fixture-notify.cjs'))}]\n[features]\nhooks = true\nplugins = false\napps = false\n[model_providers.fixture]\nname = "fixture"\nbase_url = "http://127.0.0.1:${port}/v1"\nwire_api = "responses"\nenv_key = "FIXTURE_KEY"\n[mcp_servers.fixture]\ncommand = ${toml(process.execPath)}\nargs = [${toml(path.join(root,'scripts','codex-fixture-mcp.cjs'))}]\n[mcp_servers.fixture.env]\nFIXTURE_MCP_MARKER = ${toml(marker('mcp'))}\n`;
 fs.writeFileSync(path.join(profile,'codex','config.toml'),config);
 const args=enabled ? [] : ['--disable','hooks','--disable','plugins','--disable','apps','-c','notify=[]','-c','mcp_servers.fixture.enabled=false'];
 const argv=[...args,'exec','--skip-git-repo-check','fixture prompt'];
 const script=path.join(root,'scripts','codex-direct-handle-fixture.ps1');
 const env={SystemRoot:process.env.SystemRoot,WINDIR:process.env.SystemRoot,PATH:path.join(process.env.SystemRoot,'System32'),USERPROFILE:path.join(profile,'home'),HOME:path.join(profile,'home'),APPDATA:path.join(profile,'roaming'),LOCALAPPDATA:path.join(profile,'local'),TEMP:path.join(profile,'temp'),TMP:path.join(profile,'temp'),CODEX_HOME:path.join(profile,'codex'),FIXTURE_NOTIFY_MARKER:marker('notify'),FIXTURE_KEY:'fixture-only',FIXTURE_EXE:ownedExe,FIXTURE_ARGS:argv.map(x=>'"'+x.replace(/"/g,'\\"')+'"').join(' '),FIXTURE_CWD:path.join(profile,'workspace'),FIXTURE_EXPECTED:'0',FIXTURE_WAIT_MS:'35000'};
 const result=await new Promise(resolve=>{
  const p=spawn(ps,['-NoProfile','-NonInteractive','-Command',`Invoke-Expression (Get-Content -Raw -LiteralPath ${q(script)})`],{cwd:path.join(profile,'workspace'),env,windowsHide:true,stdio:['ignore','pipe','pipe']});
  let out='',expired=false,done=false;
  p.stdout.on('data',x=>{out=(out+x).slice(-4096)});p.stderr.resume();
  const deadline=setTimeout(()=>{expired=true;p.kill()},50000);
  const hard=setTimeout(()=>{if(done)return;done=true;p.stdout.destroy();p.stderr.destroy();p.unref();resolve({supervisor:'unconfirmed',expired:true});},55000);
  p.once('error',()=>{if(done)return;done=true;clearTimeout(deadline);clearTimeout(hard);resolve({supervisor:'error',expired});});
  p.once('close',code=>{if(done)return;done=true;clearTimeout(deadline);clearTimeout(hard);const line=out.trim();const exact=line==='created=1:member=1:signaled=1:exit=expected:job=zero';const category=exact?'complete':line.startsWith('process=unconfirmed:')?'wait-unconfirmed':line.startsWith('failure=')?'api-failure':line.startsWith('created=1:member=1:signaled=1:exit=other:')?'nonzero':'unconfirmed';resolve({supervisor:code===0&&exact?'confirmed':'unconfirmed',turn:category,expired});});
 });
 return {...result,hook:fs.existsSync(marker('hook')),notify:fs.existsSync(marker('notify')),mcp:fs.existsSync(marker('mcp')),mcpInit:fs.existsSync(marker('mcp')+'.initialized'),mcpList:fs.existsSync(marker('mcp')+'.listed')};
}
async function main(){
 let requests=0;
 const server=http.createServer((req,res)=>{if(req.method!=='POST'||req.url!=='/v1/responses'){res.writeHead(404);return res.end();}requests++;req.resume();req.on('end',()=>{res.writeHead(200,{'Content-Type':'text/event-stream'});for(const e of events)res.write('data: '+JSON.stringify(e)+'\n\n');res.end();});});
 server.listen(0,'127.0.0.1',async()=>{try{const port=server.address().port;const before=requests;const result=await runCase(port,true);const responses=requests-before;console.log(JSON.stringify({case:'control',...result,localResponses:responses>0?'observed':'none'}));if(result.supervisor!=='confirmed'||result.expired||result.turn!=='complete'||responses!==1||!result.hook||!result.notify||!result.mcp||!result.mcpInit||!result.mcpList)process.exitCode=1;}catch{console.log('fixture-error');process.exitCode=1;}finally{server.close();}});
}
main();
