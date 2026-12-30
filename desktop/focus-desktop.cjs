const {BrowserWindow,ipcMain,screen}=require('electron');
const path=require('node:path');

module.exports=function attachFocusDesktop(reader,endpoint,setTimerActive){
 let mini,state,loaded=false;
 const owns=(event,window,url)=>window&&!window.isDestroyed()&&event.sender===window.webContents&&event.senderFrame===window.webContents.mainFrame&&event.sender.getURL()===url;
 const miniURL=endpoint+'focus-mini.html';
 function update(status){
  if(!status||!['running','paused','idle'].includes(status.status)||!Number.isFinite(status.progress))return;
  const text=String(status.text||'').slice(0,20);
  if(!/^\d{1,10}:\d{2}$/.test(text))return;
  const theme=['classic','classic-dark','ghoul'].includes(status.theme)?status.theme:'classic';
  const progress=Math.max(0,Math.min(1,status.progress));
  state={text,theme,warmth:Math.max(0,Math.min(100,+status.warmth||0)),motion:!!status.motion,palette:['mono','night','day'].includes(status.palette)?status.palette:'',progress,status:status.status,phase:String(status.phase||'').slice(0,80),
   command:String(status.command||'').slice(0,100),restore:String(status.restore||'').slice(0,100),close:String(status.close||'').slice(0,80)};
  reader.setProgressBar(status.status==='idle'?-1:progress,{mode:status.status==='paused'?'paused':'normal'});
  setTimerActive(status.status==='running');
  if(loaded&&mini&&!mini.isDestroyed())mini.webContents.send('focus-mini-status',state);
 }
 ipcMain.on('focus-status',(event,status)=>{if(owns(event,reader,endpoint))update(status);});
 ipcMain.handle('focus-mini-open',async(event,status)=>{
  if(!owns(event,reader,endpoint))return;
  update(status);
  if(mini&&!mini.isDestroyed()){if(loaded)mini.show();return;}
  const area=screen.getDisplayMatching(reader.getBounds()).workArea,width=296,height=166;
  const win=new BrowserWindow({icon:require('./branding.cjs').windowIcon,width,height,x:area.x+area.width-width-24,y:area.y+area.height-height-24,
   show:false,frame:false,resizable:false,alwaysOnTop:true,skipTaskbar:true,title:'Pagina Noctis · Focus',
   transparent:true,hasShadow:false,backgroundColor:'#00000000',webPreferences:{preload:path.join(__dirname,'focus-mini.cjs'),backgroundThrottling:false,sandbox:true,contextIsolation:true,nodeIntegration:false}});
  mini=win;
  win.webContents.setWindowOpenHandler(()=>({action:'deny'}));
  win.webContents.on('will-navigate',event=>event.preventDefault());
  let leaving=false;
  win.on('close',e=>{
   if(!loaded||!state?.motion||reader.isDestroyed())return;
   e.preventDefault();
   if(leaving)return;
   leaving=true;
   win.webContents.send('focus-mini-dismiss');
   setTimeout(()=>{if(!win.isDestroyed())win.destroy();},430);
  });
  win.on('closed',()=>{if(mini===win){mini=null;loaded=false;}});
  try{await win.loadURL(miniURL);}
  catch(error){if(!win.isDestroyed())win.destroy();throw error;}
  if(win.isDestroyed())return;
  loaded=true;
  if(state)win.webContents.send('focus-mini-status',state);
  win.showInactive();
 });
 ipcMain.on('focus-mini-command',(event,command)=>{
  if(!owns(event,mini,miniURL))return;
  if(command==='toggle')reader.webContents.send('focus-mini-toggle');
  if(command==='close')mini.close();
  if(command==='restore'){reader.show();reader.focus();mini.close();}
 });
 reader.webContents.on('render-process-gone',()=>{
  if(!reader.isDestroyed())reader.setProgressBar(-1);
  setTimerActive(false);
  if(mini&&!mini.isDestroyed())mini.destroy();
 });
 reader.on('closed',()=>{if(mini&&!mini.isDestroyed())mini.destroy();});
};
