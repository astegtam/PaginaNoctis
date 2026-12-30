const fs=require('node:fs/promises');
const path=require('node:path');
const {randomUUID,createHash}=require('node:crypto');
const pin=require('./latin-pin.json');
const digest=data=>createHash('sha256').update(data).digest('hex');
const maxRSS=320*1024*1024;
const minimumInterval=600;

async function verified(file){
 try{
  const stat=await fs.lstat(file);
  if(!stat.isFile()||stat.size!==pin.size)return false;
  return digest(await fs.readFile(file))===pin.sha256;
 }catch{return false;}
}
async function download(session,file){
 const response=await session.fetch(pin.url,{credentials:'omit',cache:'no-store',signal:AbortSignal.timeout(90000)});
 const length=response.headers.get('content-length');
 if(!response.body||response.status!==200||(length!==null&&Number(length)!==pin.size)||
    (response.url&&!response.url.startsWith('https://'))){
  await response.body?.cancel().catch(()=>{});
  throw Error('Model download failed · HTTP '+response.status);
 }
 const tmp=file+'.'+randomUUID()+'.part';
 const handle=await fs.open(tmp,'wx',0o600);
 try{
  let n=0;
  const hash=createHash('sha256');
  try{
   for await(const bytes of response.body){
    n+=bytes.length;
    if(n>pin.size)throw Error('Oversized model');
    hash.update(bytes);
    await handle.writeFile(bytes);
   }
   if(n!==pin.size||hash.digest('hex')!==pin.sha256)throw Error('OCR model integrity check failed');
   await handle.sync();
  }finally{await handle.close();}
  if(!await verified(tmp))throw Error('OCR model write failed');
  await fs.rename(tmp,file);
 }finally{await fs.unlink(tmp).catch(()=>{});}
}

function valid(lines){
 return Array.isArray(lines)&&lines.length>0&&lines.length<=2&&lines.every(line=>
  Number.isInteger(line?.width)&&line.width>=160&&line.width<=960&&line.width%8===0&&
  line.pixels instanceof Uint8Array&&line.pixels.byteLength===48*line.width);
}

function create(dir,session,spawn,monitor=()=>{}){
 const file=path.join(dir,'latin-v5.onnx'),flag=path.join(dir,'latin-v5.enabled');
 let lastCpu=0;
 let active=false,changing=false,busy=false,child,pending,timer,idle,pausedUntil=0,epoch=0;
 function finish(value){
  clearTimeout(timer);
  const cb=pending;pending=null;
  cb?.(value);
 }
 function stop(){
  epoch++;
  clearTimeout(idle);
  const proc=child;child=null;
  finish(null);
  proc?.kill();
 }
 function wait(ms){
  return new Promise(resolve=>{pending=resolve;timer=setTimeout(stop,ms);});
 }
 async function start(){
  const proc=child=spawn(path.join(__dirname,'latin-worker.mjs'),file);
  proc.on('message',m=>{
   if(proc!==child)return;
   monitor(m);
   if(m.ready)lastCpu=m.cpu.user+m.cpu.system;
   if(m.error||m.rss>maxRSS||m.peak>maxRSS){stop();return;}
   finish(m);
  });
  const loss=()=>{if(child===proc){child=null;stop();}};
  proc.once('exit',loss);
  proc.once('error',loss);
  const message=await wait(15000);
  return !!message?.ready;
 }
 async function read(lines){
  if(!active||changing||!valid(lines))return null;
  if(busy||performance.now()<pausedUntil)return {skip:true};
  busy=true;
  const generation=epoch;
  clearTimeout(idle);
  try{
   if(!child&&!await start())return null;
   if(generation!==epoch||!active||!child)return null;
   const startTime=performance.now();
   const reply=wait(4000);
   child.postMessage(lines);
   const answer=await reply;
   if(!answer?.results||generation!==epoch)return null;
   // Track CPU time including runtime overhead, independently of wall time.
   const cpu=answer.cpu.user+answer.cpu.system;
   const work=Math.max(0,cpu-lastCpu)/1000;
   lastCpu=cpu;
   pausedUntil=startTime+Math.max(minimumInterval,4*work,3*(performance.now()-startTime));
   return {results:answer.results};
  }catch{stop();return null;}
  finally{
   busy=false;
   if(child)idle=setTimeout(stop,30000);
  }
 }
 async function control(op){
  if(changing)throw Error('OCR busy');
  changing=true;
  try{
   if(!['status','download','enable','disable','delete'].includes(op))throw Error('Invalid OCR control');
   await fs.mkdir(dir,{recursive:true});
   if(op==='disable'||op==='delete'){
    active=false;stop();
    await fs.rm(flag,{force:true});
    if(op==='delete')await fs.rm(file,{force:true});
   }
   let installed=await verified(file);
   if(!installed){
    active=false;stop();
    await fs.rm(flag,{force:true});
    if(await fs.lstat(file).then(s=>s.isFile()||s.isSymbolicLink(),()=>false))await fs.rm(file,{force:true});
    if(op==='download'){await download(session,file);installed=true;}
    if(op==='enable')throw Error('Download a verified model first');
   }
   if(op==='enable')await fs.writeFile(flag,pin.sha256,{mode:0o600});
   active=installed&&(await fs.readFile(flag,'utf8').catch(()=>''))===pin.sha256;
   return {installed,enabled:active};
  }finally{changing=false;}
 }
 return {control,read,stop};
}
module.exports={create,valid,download,verified};
