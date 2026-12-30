// Use only a fresh profile. PN_MODEL_FIXTURE can point to the official pinned file.
const {app,BrowserWindow,session}=require('electron');
const {performance}=require('node:perf_hooks');
const fs=require('node:fs');
const factory=require('../desktop/latin.cjs');
const original=factory.create;
let control;
const metrics=[];
const pin=require('../desktop/latin-pin.json');
const fixture=process.env.PN_MODEL_FIXTURE;
factory.create=(dir,network,spawn)=>{
 const offlineModel={fetch:async url=>{
  if(url!==pin.url)throw Error('wrong model');
  return new Response(fs.readFileSync(fixture));
 }};
 control=original(dir,fixture?offlineModel:network,spawn,m=>metrics.push(m));
 return control;
};
// Exercise the real Electron IPC and overlay without sending fixture text online.
if(process.env.PN_CAPTURE_FIXTURE==='1'){
 const create=require('../desktop/translation.cjs');
 require.cache[require.resolve('../desktop/translation.cjs')].exports=()=>create(async(url,{signal})=>{
  const params=new URL(url).searchParams;
  if(params.get('q')!=='Come with me.'||params.get('tl')!=='tr')throw Error('wrong text or language');
  await pause(250);signal.throwIfAborted();
  return Response.json([[['Benimle gel.']]]);
 });
}
require('../desktop/main.cjs');
const pause=ms=>new Promise(r=>setTimeout(r,ms));
async function wait(fn,n=150){
 for(let i=0;i<n;i++){if(await fn())return;await pause(100);}
 throw Error('Timed out '+fn.toString());
}
app.whenReady().then(async()=>{
 let win;
 await wait(()=>win=BrowserWindow.getAllWindows()[0]);
 const run=s=>win.webContents.executeJavaScript(s);
 const click=async selector=>{
  const q='document.querySelector('+JSON.stringify(selector)+')';
  await wait(()=>run('!!'+q+' && !'+q+'.disabled && !'+q+'.hidden'));
  await run(q+'.click()');
 };
 const button=name=>'[data-ocr='+name+']';
 const selected=name=>run("!document.querySelector('"+button(name)+"').hidden");
 await click('.nav-button[data-value=subtitles]');
 await wait(()=>run("!!document.querySelector('#improve-ocr:not([hidden])')"));

 await click(button('download'));
 await wait(()=>selected('enable'),950);
 console.log('PASS download and default off',fixture?'fixture':'official endpoint');
 await click(button('enable'));await wait(()=>selected('disable'));
 let blocked=0;
 session.defaultSession.webRequest.onBeforeRequest({urls:['https://*/*','http://*/*']},(req,done)=>{
  if(new URL(req.url).hostname==='127.0.0.1')return done({});
  blocked++;done({cancel:true});
 });
 const samples=[
  ['Come with me.',32,'Arial',true],
  ['I was rudely staring at him!',34,'Arial',true],
  ['Do you have more information?',32,'Arial',true],
  ['Yarın görüşürüz.',34,'Arial',true],
  ['Keep moving.',34,'Georgia',false],
  ['The last train',36,'Arial',false],
  ['The moon is bright.','32','Arial',true],
  ['Just a moment.\nI will be there.',30,'Arial',true]
 ];
 const start=performance.now();
 const stamps=[];
 for(const sample of samples){
  const lines=await run(`(async()=>{
   const [label,px,font,light]=${JSON.stringify(sample)};
   const c=document.createElement('canvas'),g=c.getContext('2d');
   const rows=label.split('\\n');c.width=860;c.height=rows.length*46+6;
   const grad=g.createLinearGradient(0,0,c.width,0);grad.addColorStop(0,'#556673');grad.addColorStop(1,'#ae8264');
   g.fillStyle=grad;g.fillRect(0,0,c.width,c.height);
   g.fillStyle=light?'rgba(0,0,0,.68)':'rgba(255,255,255,.82)';g.fillRect(0,0,c.width,c.height);
   g.textAlign='center';g.fillStyle=light?'white':'black';g.font=px+'px '+font;
   rows.forEach((v,i)=>g.fillText(v,430,36+46*i));
   const {captionLines}=await import('./latin-ocr.mjs');
   return captionLines(c,'auto').map(x=>({width:x.width,pixels:[...x.pixels]}));
  })()`);
  const input=lines.map(r=>({...r,pixels:new Uint8Array(r.pixels)}));
  let answer;
  do{
   if(answer)await pause(60);
   answer=await control.read(input);
  }while(answer?.skip);
  if(!answer?.results)throw Error('AI unavailable for '+sample[0]+'; lines '+input.length);
  const text=answer.results.map(r=>r.text).join(' ');
  stamps.push(performance.now());
  console.log('OCR',JSON.stringify({input:sample[0],text,confidence:answer.results.map(r=>+r.confidence.toFixed(3)),width:input.map(r=>r.width),ms:Math.round(metrics.at(-1).ms)}));
 }
 const cpu=m=>(m.cpu.user+m.cpu.system)/1000;
 const elapsed=performance.now()-start;
 console.log('METRICS',JSON.stringify({elapsed,peakMiB:Math.max(...metrics.map(m=>m.peak))/1048576,
  cpuMs:cpu(metrics.at(-1)),steadyOneCorePct:100*(cpu(metrics.at(-1))-cpu(metrics[1]))/(stamps.at(-1)-stamps[0]),blocked}));
 if(blocked!==0)throw Error('External requests during recognition');
 if(process.env.PN_CAPTURE_FIXTURE==='1'){
  const scene=new BrowserWindow({title:'Fixture Manual',width:920,height:560,frame:false,webPreferences:{sandbox:true}});
  const title='Fixture Manual';
  await scene.loadURL('data:text/html,'+encodeURIComponent('<title>'+title+'</title><style>body{background:#242d34;color:white;text-align:center;font:32px Arial;padding-top:410px}</style>Come with me.'));
  scene.show();
  await pause(500);
  const own=await run("window.subtitleCapture.sources().then(a=>a.filter(v=>v.name.endsWith('Fixture Manual')).map(v=>v.id))");
  if(own.length!==1||own[0]!==scene.getMediaSourceId())throw Error('Use an isolated display');
  await run("document.querySelector('#sub-source').value='auto';document.querySelector('#sub-target').value='tr'");
  async function begin(){
   await click('[data-sub=choose]');
   await wait(()=>run("!!document.querySelector('dialog[open] [name=source]')"));
   await run("document.querySelector('dialog [name=source]').value="+JSON.stringify(own[0])+";document.querySelector('dialog form').requestSubmit()");
   await wait(()=>run("!!document.querySelector('dialog[open] .sub-crop canvas')"));
   await run("document.querySelector('dialog form').requestSubmit()");
  }
  await begin();
  try{
   await wait(()=>run("!!document.querySelector('.sub-source')"),190);
   const live=await run("document.querySelector('.sub-source').textContent");
   const status=await run("document.querySelector('#sub-state').textContent");
   console.log('Captured',live,status);
   if(live!=='Come with me.'||!status.includes('PaddleOCR'))throw Error('Capture mismatch');
   await wait(()=>run("document.querySelector('.sub-answer')?.textContent==='Benimle gel.'"));
   const overlay=BrowserWindow.getAllWindows().find(w=>w.webContents.getURL().endsWith('subtitle-overlay.html'));
   if(!overlay)throw Error('No subtitle window');
   await wait(()=>overlay.webContents.executeJavaScript("document.querySelector('p')?.textContent==='Benimle gel.'"));
   console.log('PASS manual capture with Auto and PaddleOCR, Turkish fixture in overlay and history');
   await click('[data-sub=stop]');
   await run("document.querySelector('#sub-source').value='en';document.querySelector('#sub-target').value='en'");
   await scene.webContents.executeJavaScript("document.body.innerText='Keep moving.'");
   await begin();
   await wait(()=>run("document.querySelector('.sub-source')?.textContent==='Keep moving.'"));
   console.log('PASS stop, restart and English capture');
  }finally{
   console.log('Status',await run("document.querySelector('#sub-state').textContent"),'requests',blocked);
   await run("document.querySelector('[data-sub=stop]').click()");
   scene.destroy();
  }
 }
 await click(button('disable'));await wait(()=>selected('enable'));
 if(await control.read([{pixels:new Uint8Array(160*48),width:160}]))throw Error('Disabled worker accepted input');
 await click(button('delete'));await wait(()=>selected('download'));
 if(fs.existsSync(require('node:path').join(app.getPath('userData'),'optional-ocr','latin-v5.onnx')))throw Error('Not deleted');
 console.log('PASS isolated inference, disable, delete');
 win.close();
}).catch(e=>{console.error(e);app.exit(1)});
