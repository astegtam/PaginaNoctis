// Fixed mapping: no arbitrary paths or network targets from the renderer.
const codes={en:'eng',tr:'tur',de:'deu',es:'spa',fr:'fra',it:'ita',pt:'por',ru:'rus',ja:'jpn',ko:'kor','zh-CN':'chi_sim','zh-TW':'chi_tra',ar:'ara',hi:'hin',nl:'nld',pl:'pol',uk:'ukr',id:'ind',vi:'vie',th:'tha',fa:'fas',sv:'swe',el:'ell',ro:'ron',cs:'ces',hu:'hun',da:'dan',fi:'fin',no:'nor',he:'heb',bn:'ben',ur:'urd',ta:'tam',ms:'msa',az:'aze',la:'lat'};
const fs=require('node:fs/promises'),path=require('node:path');
const {randomUUID,createHash}=require('node:crypto');
const pins=require('./ocr-pins.json');
const allowed=name=>typeof name==='string'&&Object.hasOwn(codes,name);
const url=code=>'https://cdn.jsdelivr.net/npm/@tesseract.js-data/'+code+'@1.0.0/4.0.0_best_int/'+code+'.traineddata.gz';
const pending=new Map();

async function verified(stream,pin){
 const data=Buffer.alloc(pin.size);
 let position=0;
 const digest=createHash('sha256');
 for await(const chunk of stream){
  if(position+chunk.byteLength>pin.size)throw Error('Oversized OCR model');
  data.set(chunk,position);position+=chunk.byteLength;digest.update(chunk);
 }
 if(position!==pin.size||digest.digest('hex')!==pin.sha256)throw Error('OCR model integrity check failed');
 return data;
}

async function load(code,session,dir,endpoint,offline){
 const pin=pins[code],file=path.join(dir,code+'.traineddata.gz');
 if(!pin||!Number.isSafeInteger(pin.size)||pin.size<=0||pin.size>20000000)throw Error('Missing OCR pin');
 const bundled=code==='eng';
 if(!bundled){
  try{
   const info=await fs.lstat(file);
   if(info.isFile()&&info.size===pin.size){
    const stream=require('node:fs').createReadStream(file,{end:pin.size});
    return await verified(stream,pin);
   }
  }catch{/* Only verified cache hits are usable. */}
 }
 if(!bundled&&offline)return null;
 const source=bundled?new URL('vendor/ocr/eng.traineddata.gz',endpoint).href:url(code);
 const r=await session.fetch(source,{credentials:'omit',cache:'no-store',redirect:'error',signal:AbortSignal.timeout(24000)});
 const length=r.headers.get('content-length');
 if(r.status!==200||!r.body||(length!==null&&Number(length)!==pin.size)){
  await r.body?.cancel().catch(()=>{});
  throw Error('Invalid OCR response · '+code+' · HTTP '+r.status);
 }
 const data=await verified(r.body,pin);
 if(!bundled){
  await fs.mkdir(dir,{recursive:true});
  const tmp=file+'.'+randomUUID()+'.tmp';
  try{
   await fs.writeFile(tmp,data,{flag:'wx',mode:0o600});
   await fs.rename(tmp,file);
  }finally{await fs.unlink(tmp).catch(()=>{});}
 }
 return data;
}
async function model(id,session,dir,endpoint,offline=false){
 if(!allowed(id))throw Error('Unknown language');
 const code=codes[id],key=path.join(dir,code)+(offline?':offline':'');
 if(!pending.has(key))pending.set(key,load(code,session,dir,endpoint,offline).finally(()=>pending.delete(key)));
 const bytes=await pending.get(key);
 return bytes?{code,data:new Uint8Array(bytes)}:null;
}
module.exports={codes,allowed,url,model};
