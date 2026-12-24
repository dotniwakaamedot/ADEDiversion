'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {extract}=require('./electron-popup-capture-run.cjs');
function fixture() {
  const png=Buffer.alloc(24); Buffer.from([137,80,78,71,13,10,26,10]).copy(png);png.write('IHDR',12);png.writeUInt32BE(200,16);png.writeUInt32BE(100,20);
  return ['Popup image:'+png.toString('base64'),'Workspace case:dialog-popup-capture:matched','Owned job: active zero','PASS:owned renderer'].join('\n');
}
test('capture transport requires one bounded PNG and owned clean completion',()=>{
  const lines=fixture(); assert.ok(extract(lines,0,false));
  assert.equal(extract(lines,1,false),null); assert.equal(extract(lines,0,true),null);
  assert.equal(extract(lines.replace('Owned job: active zero','Owned job: exit unconfirmed'),0,false),null);
  assert.equal(extract(lines+'\nPopup image:YWJj',0,false),null);
  assert.equal(extract(lines+'\nOwned watchdog: exit unconfirmed',0,false),null);
  assert.equal(extract(lines.replace('Popup image:','Popup image:secret!'),0,false),null);
});
