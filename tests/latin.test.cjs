const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs/promises');
const os=require('node:os');
const path=require('node:path');
const {EventEmitter}=require('node:events');
const {create,valid,download}=require('../desktop/latin.cjs');
const pin=require('../desktop/latin-pin.json');
const {model}=require('../desktop/ocr-data.cjs');
const line={pixels:new Uint8Array(48*320),width:320};
async function fresh(t){
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),'latin-test-'));
 t.after(()=>fs.rm(dir,{recursive:true,force:true}));
 return dir;
}
test('only one or two bounded 48px lines enter inference',()=>{
 assert.ok(valid([line,line]));
 for(const example of [[],[line,line,line],[{width:320,pixels:new Uint8Array(1920*1080)}],[{width:1024,pixels:new Uint8Array(48*1024)}],[{...line,width:319}],null])assert.equal(valid(example),false);
});
test('cache-only fallback does not download and rejects invalid model bytes',async t=>{
 const dir=await fresh(t);
 let requests=0;
 const net={fetch:()=>{requests++;throw Error('offline')}};
 assert.equal(await model('tr',net,dir,null,true),null);
 assert.equal(requests,0);
 const control=create(dir,net,()=>assert.fail('must not launch'));
 assert.deepEqual(await control.control('status'),{installed:false,enabled:false});
 assert.equal(await control.read([line]),null);
 await assert.rejects(control.control('enable'));
 await assert.rejects(control.control('other'));
 assert.equal(requests,0);
});
test('wrong, incomplete and oversized downloads fail closed and clean temporary files',async t=>{
 const dir=await fresh(t);
 const file=path.join(dir,'model');
 for(const size of [pin.size,pin.size-1,pin.size+1]){
  const network={fetch:url=>{assert.equal(url,pin.url);return new Response(Buffer.alloc(size));}};
  await assert.rejects(download(network,file));
  assert.deepEqual(await fs.readdir(dir),[]);
 }
 let canceled=false;
 const body=new ReadableStream({pull:controller=>controller.enqueue(new Uint8Array(1024)),cancel:()=>{canceled=true;}});
 await assert.rejects(download({fetch:()=>new Response(body,{headers:{'content-length':pin.size+2}})},file));
 assert.ok(canceled);
});
test('language selection and uncertain results use standard OCR',async()=>{
 const {supportsLatin,confident}=await import('../web/latin-ocr.mjs');
 assert.ok(supportsLatin('tr')&&supportsLatin('en'));
 assert.ok(!supportsLatin('ja')&&!supportsLatin('ar'));
 assert.equal(confident([{text:'Hello',confidence:.95},{text:'world',confidence:.25}]),'');
 assert.equal(confident([{text:'Hello',confidence:.98}]),'Hello');
});
test('persistent opt-in, memory watchdog, corruption recovery and deletion',{skip:!process.env.PN_MODEL_FIXTURE},async t=>{
 const dir=await fresh(t);
 const net={fetch:async()=>new Response(await fs.readFile(process.env.PN_MODEL_FIXTURE))};
 let killed=false;
 const spawn=()=>{
  const fake=new EventEmitter();
  fake.kill=()=>{killed=true;};
  setImmediate(()=>fake.emit('message',{ready:true,cpu:{user:0,system:0},rss:321*1024*1024}));
  return fake;
 };
 const first=create(dir,net,spawn);
 assert.deepEqual(await first.control('download'),{installed:true,enabled:false});
 await first.control('enable');
 const restored=create(dir,net,spawn);
 assert.equal((await restored.control('status')).enabled,true);
 assert.equal(await restored.read([line]),null);assert.ok(killed);
 await fs.writeFile(path.join(dir,'latin-v5.onnx'),Buffer.alloc(pin.size));
 assert.deepEqual(await restored.control('status'),{installed:false,enabled:false});
 assert.deepEqual(await fs.readdir(dir),[]);
 await restored.control('download');
 await restored.control('delete');
 assert.deepEqual(await fs.readdir(dir),[]);
});
