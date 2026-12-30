const {app,BrowserWindow}=require('electron');
const delay=ms=>new Promise(resolve=>setTimeout(resolve,ms));
let reader;
app.on('web-contents-created',(_,wc)=>wc.on('console-message',e=>{if(e.level==='error')console.log('renderer',e.message.replace(/\/[0-9a-f]{36}\//g,'/…/').slice(0,200))}));
require('../desktop/main.cjs');
async function wait(test){
 for(let i=0;i<80;i++){if(await test())return;await delay(100)}
 throw Error('Timed out '+String(test));
}
app.whenReady().then(async()=>{
 await wait(()=>reader=BrowserWindow.getAllWindows()[0]);
 const run=s=>reader.webContents.executeJavaScript(s);
 const find=s=>'document.querySelector('+JSON.stringify(s)+')';
 const exists=s=>wait(()=>run('!!'+find(s)));
 const click=async s=>{await exists(s);await run(find(s)+'.click()')};
 await exists('.book-card');
 const clean=await run("(async()=>{const {default:p}=await import('./vendor/purify.mjs');return p.version==='3.5.2'&&p.sanitize('<p onclick=bad>Safe</p><script>bad</script>')==='<p>Safe</p>'})()");
 if(!clean)throw Error('Sanitizer check failed');
 console.log('PASS DOMPurify');
 for(const [tab,el] of Object.entries({focus:'.rank-summary',study:'.page-title',habits:'.page-title',subtitles:'#sub-target',settings:'#ui-language',library:'.book-open'})){
  await click('.nav-button[data-value='+tab+']');await delay(400);
  await exists(el);
  if(tab==='subtitles'){
   const model=await run("(async()=>{const {captionOCR}=await import('./subtitle-ocr.mjs');const w=await captionOCR('auto');await w.terminate();return true})()");
   if(!model)throw Error('English OCR failed');
   console.log('PASS English OCR initialization');
   if(!await run("!!document.querySelector('[data-sub=choose]')&&!document.querySelector('.capture-controls details, [data-sub=chrome], [data-sub=browser], #pairing')&&!window.subtitleCapture.browserStart&&!window.subtitleCapture.copyCode"))throw Error('Unexpected browser capture');
   console.log('PASS manual-only controls');
  }
  console.log('PASS',tab);
 }
 await click('.book-open[data-id=demo]');
 await wait(()=>run('document.body.innerText.includes("Use the plus button")'));
 console.log('PASS reader');
 reader.close();
}).catch(async e=>{console.error(e);if(reader)console.error(await reader.webContents.executeJavaScript('document.body.innerText.slice(0,400)'));app.exit(1)});
