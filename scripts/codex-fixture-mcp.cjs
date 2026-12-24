'use strict';
// Harmless test-only stdio MCP endpoint; no access to user settings or network.
const fs=require('node:fs');
const readline=require('node:readline');
fs.writeFileSync(process.env.FIXTURE_MCP_MARKER,'started');
readline.createInterface({input:process.stdin}).on('line',line=>{
 let message; try { message=JSON.parse(line); } catch { return; }
 if(message.id===undefined) return;
 let result;
 if(message.method==='initialize') { fs.writeFileSync(process.env.FIXTURE_MCP_MARKER+'.initialized','seen'); result={protocolVersion:message.params?.protocolVersion||'2025-03-26',capabilities:{tools:{}},serverInfo:{name:'fixture',version:'1'}}; }
 else if(message.method==='tools/list') { fs.writeFileSync(process.env.FIXTURE_MCP_MARKER+'.listed','seen'); result={tools:[]}; }
 else if(message.method==='resources/list') result={resources:[]};
 else if(message.method==='prompts/list') result={prompts:[]};
 else return process.stdout.write(JSON.stringify({jsonrpc:'2.0',id:message.id,error:{code:-32601,message:'unsupported'}})+'\n');
 process.stdout.write(JSON.stringify({jsonrpc:'2.0',id:message.id,result})+'\n');
});
