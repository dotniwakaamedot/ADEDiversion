const {test}=require('node:test');
const assert=require('node:assert/strict');
const {EventEmitter}=require('node:events');
const {installLifecycleProbe}=require('../../scripts/electron-lifecycle-probe-helper.cjs');
test('test-only lifecycle listener emits only fixed events and never prevents close',()=>{
  const app=new EventEmitter(),win=new EventEmitter(),lines=[];
  installLifecycleProbe(app,x=>lines.push(x));
  app.emit('browser-window-created',{},win); win.emit('close',{}); win.emit('closed');
  app.emit('window-all-closed');app.emit('before-quit',{});app.emit('quit',{},0);
  assert.deepEqual(lines,['window-close','window-closed','window-all-closed','before-quit','quit'].map(x=>`ORCAVER_LIFECYCLE:${x}\n`));
});
test('listener failures do not block other lifecycle handlers',()=>{
  const app=new EventEmitter(),win=new EventEmitter();let reached=false;
  installLifecycleProbe(app,()=>{throw Error('test');});app.on('before-quit',()=>{reached=true;});
  app.emit('browser-window-created',{},win); win.emit('close',{});app.emit('before-quit',{});assert.equal(reached,true);
});
