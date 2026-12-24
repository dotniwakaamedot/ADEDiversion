'use strict';
const readline=require('node:readline');
let initialized=false,initResponseSent=false;
readline.createInterface({input:process.stdin}).on('line',line=>{
 const x=JSON.parse(line);
 if(x.method==='initialize'){
  if(process.env.AUDIT_FAKE_FAILURE==='eof')return process.exit(0);
  if(process.env.AUDIT_FAKE_FAILURE==='nonjson')return process.stdout.write('not-json\n');
  setTimeout(()=>{initResponseSent=true;process.stdout.write(JSON.stringify(process.env.AUDIT_FAKE_FAILURE==='init-error'?{id:x.id,error:{code:-32000}}:{id:x.id,result:{}})+'\n')},100);return;}
 if(x.method==='initialized'){initialized=initResponseSent;return;}
 if(x.id===undefined)return;
 if(!initialized){process.stdout.write(JSON.stringify({id:x.id,error:{code:-32000}})+'\n');return;}
 if(process.env.AUDIT_FAKE_FAILURE==='list-error'){process.stdout.write(JSON.stringify({id:x.id,error:{code:-32000}})+'\n');return;}
 let result={};
 if(x.method==='hooks/list'){
  const dirs=process.env.AUDIT_FAKE_FAILURE==='duplicate'?[x.params.cwds[0],x.params.cwds[0]]:x.params.cwds;
  result={data:dirs.map((cwd,i)=>({cwd,hooks:i===0?[process.env.AUDIT_FAKE_FAILURE==='missing-enabled'?{isManaged:true}:{isManaged:true,enabled:true},{isManaged:false,enabled:true}]:[],warnings:[],errors:[]}))};
 }
 process.stdout.write(JSON.stringify({id:x.id,result})+'\n');
});
