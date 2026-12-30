const {BrowserWindow,desktopCapturer,ipcMain,screen}=require('electron');
const path=require('node:path');
module.exports=function captionCapture(reader,endpoint,setActive){
 const session=reader.webContents.session;
 let choices=new Map(),armed,overlay,lastText='',stopping=false;
 const own=event=>!reader.isDestroyed()&&event.sender===reader.webContents&&event.senderFrame===reader.webContents.mainFrame&&event.sender.getURL()===endpoint;
 const {model,allowed}=require('./ocr-data.cjs');
 const dir=require('electron').app.getPath('userData');
 const store=require('./history.cjs')(dir,allowed);
 ipcMain.handle('caption-history',(event,request)=>{
  if(!own(event))throw Error('Invalid window');
  return store(request);
 });
 ipcMain.handle('caption-model',(event,id,offline)=>{
  if(!own(event))throw Error('Invalid window');
  return model(id,session,path.join(dir,'ocr'),endpoint,offline===true);
 });
 let videoActive=false;
 const latin=require('./latin.cjs').create(path.join(dir,'optional-ocr'),session,(script,file)=>
  require('electron').utilityProcess.fork(script,[file],{
   serviceName:'Subtitle OCR',execArgv:['--max-old-space-size=64','--wasm-num-compilation-tasks=1']
  }));
 ipcMain.handle('caption-improve',(event,op)=>{
  if(!own(event))throw Error('Invalid capture window');
  return latin.control(op);
 });
 ipcMain.handle('caption-lines',(event,lines)=>{
  if(!own(event)||!videoActive)return null;
  return latin.read(lines);
 });
 const translator=require('./translation.cjs')((url,opts)=>session.fetch(url,opts));
 ipcMain.on('subtitle-cancel',event=>{if(own(event))translator.cancel();});
 ipcMain.handle('subtitle-translate',(event,request)=>{
  if(!own(event)||request?.visible&&!videoActive)throw Error('Invalid capture window');
  const response=translator.translate(request);
  return request.visible?response.catch(()=>''):response;
 });
 let displayId;
 const stop=()=>{
  videoActive=false;latin.stop();
  translator.reset();armed=null;choices.clear();lastText='';
  setActive(false);
  if(overlay&&!overlay.isDestroyed()){stopping=true;overlay.destroy();stopping=false;}
  overlay=null;
 };
 ipcMain.handle('subtitle-sources',async (event)=>{
  if(!own(event))throw Error('Invalid capture window');
  const list=await desktopCapturer.getSources({types:['window','screen'],thumbnailSize:{width:0,height:0},fetchWindowIcons:false});
  const skip=[reader,overlay].filter(w=>w&&!w.isDestroyed()).map(w=>w.getMediaSourceId());
  choices=new Map(list.filter(v=>!skip.includes(v.id)).map(v=>[v.id,v]));
  return [...choices.values()].map(v=>({id:v.id,name:v.name}));
 });
 ipcMain.handle('subtitle-arm',(event,id)=>{
  if(!own(event)||!choices.has(id))throw Error('Choose a window again.');
  displayId=choices.get(id).display_id;
  armed={source:choices.get(id),until:Date.now()+15000};choices.clear();
 });
 session.setPermissionRequestHandler((contents,permission,done)=>done(permission==='display-capture'&&contents===reader.webContents&&!!armed));
 session.setDisplayMediaRequestHandler((request,done)=>{
  const pending=armed;armed=null;
  if(!pending||pending.until<Date.now()||reader.isDestroyed()||request.frame!==reader.webContents.mainFrame||request.audioRequested||!request.videoRequested){done({});return;}
  videoActive=true;done({video:pending.source});
 });
 ipcMain.handle('subtitle-overlay',async(event,labels)=>{
  if(!own(event)||!videoActive)throw Error('Invalid capture window');
  setActive(true);
  if(overlay&&!overlay.isDestroyed())return;
  const display=screen.getAllDisplays().find(d=>String(d.id)===displayId)||screen.getDisplayNearestPoint(screen.getCursorScreenPoint());
  const area=display.workArea,width=Math.min(570,area.width);
  const fraction=Number(labels.above);
  const y=Number.isFinite(fraction)?Math.round(Math.max(area.y,Math.min(area.y+area.height-116,display.bounds.y+display.bounds.height*fraction-122))):area.y+14;
  overlay=new BrowserWindow({icon:require('./branding.cjs').windowIcon,width,height:116,x:Math.round(area.x+(area.width-width)/2),y,frame:false,show:false,skipTaskbar:true,resizable:true,minWidth:280,minHeight:88,alwaysOnTop:true,transparent:true,backgroundColor:'#00000000',webPreferences:{preload:path.join(__dirname,'subtitle-overlay.cjs'),sandbox:true,contextIsolation:true,nodeIntegration:false}});
  const win=overlay;win.setContentProtection(true);win.setAlwaysOnTop(true,'floating');
  win.webContents.setWindowOpenHandler(()=>({action:'deny'}));win.webContents.on('will-navigate',e=>e.preventDefault());
  win.on('closed',()=>{overlay=null;if(!stopping&&!reader.isDestroyed())reader.webContents.send('subtitle-stop');});
  await win.loadURL(endpoint+'subtitle-overlay.html');
  if(!win.isDestroyed()){win.webContents.send('subtitle-message',{style:labels.style,title:String(labels.title),stop:String(labels.stop),text:lastText||String(labels.wait)});win.showInactive();}
 });
 ipcMain.on('subtitle-style',(event,style)=>{if(own(event)&&overlay&&!overlay.isDestroyed())overlay.webContents.send('subtitle-message',{style});});
 ipcMain.on('subtitle-text',(event,text)=>{if(own(event)&&typeof text==='string'&&text.length<=10000){lastText=text;if(overlay&&!overlay.isDestroyed())overlay.webContents.send('subtitle-message',{text});}});
 ipcMain.on('subtitle-close',(event)=>{if(overlay&&event.sender===overlay.webContents)reader.webContents.send('subtitle-stop');});
 ipcMain.on('subtitle-end',event=>{if(own(event))stop();});
 reader.webContents.on('render-process-gone',stop);reader.on('closed',stop);
}
