import {gunzipSync} from 'node:zlib';
// Separate CPU process. Only the fixed local WASM binary and model may be opened.
import {readFileSync,lstatSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {setPriority,constants} from 'node:os';
import {createRequire} from 'node:module';
import {performance} from 'node:perf_hooks';
const require=createRequire(import.meta.url);
const {size,sha256}=require('./latin-pin.json');
const chars=require('./ort/latin.json');
const port=process.parentPort;
const send=msg=>port?port.postMessage(msg):process.send(msg);
const offline=()=>{throw Error('Network disabled for recognition');};
globalThis.fetch=offline;
globalThis.WebSocket=class{constructor(){offline();}};
for(const name of ['node:net','node:tls','node:http','node:https','node:dgram']){
 const mod=require(name);
 for(const key of ['connect','createConnection','request','get','createSocket'])if(typeof mod[key]==='function')mod[key]=offline;
}
try{setPriority(0,constants.priority.PRIORITY_BELOW_NORMAL);}catch{}
const ort=await import('./ort/ort.wasm.min.mjs');
ort.env.wasm.numThreads=1;
ort.env.wasm.proxy=false;
ort.env.logLevel='error';
ort.env.wasm.wasmBinary=gunzipSync(readFileSync(new URL('./ort/ort-wasm-simd-threaded.wasm.gz',import.meta.url)),{maxOutputLength:14848852});
async function open(){
 const info=lstatSync(process.argv[2]);
 if(!info.isFile()||info.size!==size)throw Error('Invalid model size');
 const bytes=readFileSync(process.argv[2]);
 if(bytes.length!==size||createHash('sha256').update(bytes).digest('hex')!==sha256)throw Error('Invalid model');
 return ort.InferenceSession.create(bytes,{executionProviders:['wasm'],enableCpuMemArena:false,enableMemPattern:false,logSeverityLevel:3});
}
const session=await open();
function decode(output){
 const [batch,steps,n]=output.dims;
 if(n!==chars.length||batch!==1||steps>120)throw Error('Unexpected shape');
 const data=output.data;
 let last=0,sum=0,count=0,text='';
 for(let i=0;i<steps;i++){
  const start=i*n;
  let best=0;
  for(let j=1;j<n;j++)if(data[start+j]>data[start+best])best=j;
  if(best&&best!==last){
   text+=chars[best];sum+=data[start+best];count++;
  }
  last=best;
 }
 text=text.replace(/\s+/gu,' ').trim();
 return {text,confidence:sum/Math.max(1,count)};
}
async function recognize({width,pixels}){
 if(!Number.isInteger(width)||width<160||width>960||width%8||pixels?.length!==width*48)throw Error('Invalid caption line');
 const plane=width*48;
 const data=new Float32Array(plane*3);
 for(let i=0;i<plane;i++)data[i]=pixels[i]/127.5-1;
 data.copyWithin(plane,0,plane);data.copyWithin(2*plane,0,plane);
 const input=new ort.Tensor('float32',data,[1,3,48,width]);
 const result=await session.run({x:input});
 const out=result[session.outputNames[0]];
 try{return decode(out);}finally{input.dispose();out.dispose();}
}
function stats(){return {rss:process.memoryUsage().rss,peak:process.resourceUsage().maxRSS*1024,cpu:process.cpuUsage()};}
async function handle(lines){
 try{
  const start=performance.now(),results=[];
  for(const line of lines)results.push(await recognize(line));
  send({results,ms:performance.now()-start,...stats()});
 }catch{send({error:true});}
}
if(port)port.on('message',e=>handle(e.data));else process.on('message',handle);
send({ready:true,...stats()});
