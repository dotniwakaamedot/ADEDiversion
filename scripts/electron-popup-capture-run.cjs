'use strict';
// Dedicated one-shot capture transport. No file writes and no arbitrary diagnostics.
// The caller must handle stdout as potentially private image data and must not log it.
const { spawn } = require('node:child_process');
const path = require('node:path');
function extract(output, code, expired) {
  if (expired || code !== 0 || typeof output !== 'string' || output.length > 6 * 1024 * 1024) return null;
  const lines = output.split(/\r?\n/);
  if (!lines.includes('Workspace case:dialog-popup-capture:matched') || !lines.includes('Owned job: active zero') || !lines.includes('PASS:owned renderer') || lines.some(x => x.startsWith('Owned watchdog:'))) return null;
  const matches = lines.filter(x => x.startsWith('Popup image:'));
  if (matches.length !== 1 || !/^Popup image:[A-Za-z0-9+/]+={0,2}$/.test(matches[0])) return null;
  const data = Buffer.from(matches[0].slice('Popup image:'.length), 'base64');
  if (data.length < 24 || data.length > 4 * 1024 * 1024 || !data.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10])) || data.toString('ascii',12,16) !== 'IHDR') return null;
  const w=data.readUInt32BE(16), h=data.readUInt32BE(20);
  if (w<100 || w>2048 || h<50 || h>1536) return null;
  return data;
}
function main() {
  if (process.argv.length!==2) { process.exitCode=1; return; }
  const root=path.resolve(__dirname,'..');
  const p=spawn('powershell.exe',['-NoProfile','-NonInteractive','-Command',"Invoke-Expression (Get-Content -Raw -LiteralPath 'scripts/electron-job-smoke.ps1')"],
    {cwd:root,windowsHide:true,stdio:['ignore','pipe','pipe'],env:{...process.env,ORCAVER_GUI_CASE:'dialog-popup-capture'}});
  let output='',expired=false,done=false;
  p.stdout.on('data',chunk => { output+=chunk.toString('ascii'); if(output.length>6*1024*1024) { expired=true; p.kill(); } });
  p.stderr.resume();
  const timer=setTimeout(() => {expired=true;p.kill();},55000);
  const hard=setTimeout(() => {if(done)return;done=true;p.stdout.destroy();p.stderr.destroy();p.unref();process.exitCode=1;},65000);
  const finish=code => {if(done)return;done=true;clearTimeout(timer);clearTimeout(hard);const png=extract(output,code,expired);if(!png){process.exitCode=1;return;}process.stdout.write(png.toString('base64'));};
  p.once('error',()=>finish(null));p.once('close',finish);
}
if(require.main===module)main();
module.exports={extract};
