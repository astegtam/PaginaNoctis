const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const {setTimeout:pause}=require('node:timers/promises');
const create=require('../desktop/translation.cjs');
const req={word:'Wait!',source:'en',target:'tr',visible:true};
const google=text=>Response.json([[[text]]]);

test('short cues render immediately, retain originals, ignore late replies, clear and repeat',async()=>{
 const {liveCaptions}=await import('../web/live-captions.mjs');
 const log=[],display=[],pending=[];
 const feed=liveCaptions({
  show:text=>display.push(text),cancel(){},error:assert.fail,
  translate:()=>new Promise(resolve=>pending.push(resolve)),
  async record(line,answer){log.push(line);await answer;}
 });
 feed.push(['Wait!']);feed.push(['Wait!']);feed.push(['Go!']);
 assert.deepEqual(display,['Wait!','Go!']);
 pending[1]('Git!');await pause(0);pending[0]('Bekle!');await pause(0);
 assert.equal(display.at(-1),'Git!');
 feed.push([]);feed.push(['Wait!']);feed.stop();pending[2]('Bekle!');await pause(0);
 assert.deepEqual(log,['Wait!','Go!','Wait!']);
 assert.deepEqual(display,['Wait!','Go!','Git!','','Wait!']);
});
test('new frames cancel only live requests, cache is scoped and resets',async()=>{
 let calls=0;
 const manager=create(async(url,{signal})=>{
  calls++;
  if(calls===1)return new Promise((_,reject)=>signal.addEventListener('abort',()=>reject(signal.reason)));
  await pause(2,undefined,{signal});return google('Bekle!');
 });
 const previous=manager.translate(req),history=manager.translate({...req,visible:false});
 manager.cancel();
 await assert.rejects(previous,{name:'AbortError'});
 assert.equal(await history,'Bekle!');
 assert.equal(await manager.translate(req),'Bekle!');assert.equal(calls,2);
 await manager.translate({...req,target:'fr'});assert.equal(calls,3);
 manager.reset();await manager.translate(req);assert.equal(calls,4);
 await assert.rejects(manager.translate({...req,target:'evil'}),/Invalid/);
 await assert.rejects(manager.translate({...req,word:'x'.repeat(4001)}),/Invalid/);
});
test('translation timeout cancels provider, retries once then leaves original usable',async()=>{
 let count=0;
 const t=create(async(url,{signal})=>{
  count++;await pause(1000,undefined,{signal});
 },[20,20]);
 const start=Date.now();
 await assert.rejects(t.translate(req),/unavailable/);
 assert.equal(count,2);assert.ok(Date.now()-start<600);
});
test('Paddle resumes after a transient worker error on the same caption',async()=>{
 const {recognizeLatin}=await import('../web/subtitle-ocr.mjs');
 let now=0,calls=0;
 const w={},run=()=>recognizeLatin(w,[{}],async()=>{
  if(++calls===1)throw Error('busy');
  return {results:[{text:'Go!',confidence:.97}]};
 },()=>true,()=>now);
 assert.equal(await run(),'');assert.equal(w.reason,'retry');
 now=200;assert.equal(await run(),'');assert.equal(calls,1);
 now=1100;assert.equal(await run(),'Go!');assert.equal(w.retryAt,0);
});
test('only an armed reader frame receives a screen once, no audio or browser channel',async()=>{
 const handlers={},frame={},session={
  setPermissionRequestHandler(){},setDisplayMediaRequestHandler(fn){this.grant=fn;}
 };
 const electron={app:{getPath:()=>'.'},desktopCapturer:{getSources:async()=>[{id:'screen:1',name:'test'}]},
  ipcMain:{handle:(k,v)=>handlers[k]=v,on:(k,v)=>handlers[k]=v}};
 const reader={isDestroyed:()=>false,getMediaSourceId:()=>'',on(){},webContents:{session,mainFrame:frame,getURL:()=>'local',on(){}}};
 const event={sender:reader.webContents,senderFrame:frame};
 const requireLocal=require('node:module').createRequire(require.resolve('../desktop/captions.cjs'));
 const entry={};
 require('node:vm').runInNewContext(fs.readFileSync('desktop/captions.cjs','utf8'),{module:entry,require:k=>k==='electron'?electron:requireLocal(k)});
 entry.exports(reader,'local',()=>{});
 assert.ok(!Object.keys(handlers).some(k=>/browser|pair|copy|store|window-line/.test(k)));
 const arm=async()=>{await handlers['subtitle-sources'](event);handlers['subtitle-arm'](event,'screen:1');};
 const grant=(f=frame,audioRequested=false)=>new Promise(resolve=>session.grant({frame:f,audioRequested,videoRequested:true},resolve));
 await assert.rejects(handlers['subtitle-sources']({...event,senderFrame:{}}));
 assert.throws(()=>handlers['subtitle-arm'](event,'screen:1'));
 assert.ok(!(await grant()).video);
 await arm();assert.ok(!(await grant({})).video);
 await arm();assert.ok(!(await grant(frame,true)).video);
 await arm();assert.equal((await grant()).video.id,'screen:1');
 assert.ok(!(await grant()).video);
});
