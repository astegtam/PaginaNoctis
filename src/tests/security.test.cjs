const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs/promises');
const os=require('node:os');
const path=require('node:path');
const {createHash}=require('node:crypto');
const {model,codes}=require('../desktop/ocr-data.cjs');
const pins=require('../desktop/ocr-pins.json');
test('all OCR language pins present and bundled English validated',async()=>{
 assert.deepEqual(Object.values(codes).sort(),Object.keys(pins).sort());
 for(const pin of Object.values(pins))assert.match(pin.sha256,/^[a-f0-9]{64}$/);
 const bytes=await fs.readFile('web/vendor/ocr/eng.traineddata.gz');
 const en=()=>model('en',{fetch:async()=>new Response(bytes)},'.','http://127.0.0.1/');
 assert.equal((await en()).data.length,bytes.length);
 bytes[20]^=1;
 await assert.rejects(en(),/integrity/);
 await assert.rejects(model('../en',{},'.'),/Unknown/);
});
test('OCR rejects bad cache and corrupt or oversized streams, publishes only verified bytes',async t=>{
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),'pn-ocr-'));
 t.after(()=>fs.rm(dir,{recursive:true,force:true}));
 const file=path.join(dir,'tur.traineddata.gz');
 const invalid=Buffer.alloc(pins.tur.size);
 await fs.writeFile(file,invalid);
 const attempt=(body,headers)=>model('tr',{fetch:async()=>new Response(body,{headers})},dir);
 await assert.rejects(attempt(invalid),/integrity/);
 await assert.rejects(attempt(invalid.subarray(0,100)),/integrity/);
 await assert.rejects(attempt(invalid,{'Content-Length':String(invalid.length+1)}),/Invalid/);
 let cancelled=false;
 await assert.rejects(attempt(new ReadableStream({pull(c){c.enqueue(invalid)},cancel(){cancelled=true}})),/Oversized/);
 assert.equal(cancelled,true);
 assert.deepEqual(await fs.readdir(dir),['tur.traineddata.gz']);
 const real=pins.tur;
 try{
  // Tiny synthetic pin for a fully offline successful replacement.
  const bytes=Buffer.from('test fixture');
  pins.tur={size:bytes.length,sha256:createHash('sha256').update(bytes).digest('hex')};
  await attempt(bytes);
  const cached=await model('tr',{fetch:()=>assert.fail('cache miss')},dir);
  assert.deepEqual(Buffer.from(cached.data),bytes);
 }finally{pins.tur=real;}
});
