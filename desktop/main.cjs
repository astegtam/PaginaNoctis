const { app, BrowserWindow, Menu, session, dialog, ipcMain, shell, clipboard } = require('electron');
const path = require('node:path');
const argValue = prefix => process.argv.find(arg => arg.startsWith(prefix))?.slice(prefix.length);
const endpoint = argValue('--murekkep-session=') || process.env.MUREKKEP_SESSION;
const profile = argValue('--murekkep-profile=') || process.env.MUREKKEP_PROFILE;
if (!/^http:\/\/127\.0\.0\.1:\d+\/[0-9a-f]{36}\/$/.test(endpoint || '')) {
  app.quit();
} else {
  if(!profile)app.setPath('userData',path.join(app.getPath('appData'),'Mürekkep'));
  app.setName('Pagina Noctis');
  // Software compositing for Wine or machines with incompatible display drivers.
  const compatibility=process.env.PAGINA_SOFTWARE_RENDERING==='1'||(process.platform==='win32'&&!!process.env.WINEPREFIX);
  if(compatibility){
    app.disableHardwareAcceleration();
  }
  const launcher=argValue('--murekkep-launcher=');
  const {appId,windowIcon,registerWindowsShell}=require('./branding.cjs');
  if(process.platform==='win32')app.setAppUserModelId(appId);
  if (profile) app.setPath('userData', profile);
  let reader;
  app.whenReady().then(async () => {
    Menu.setApplicationMenu(null);

    reader = new BrowserWindow({
      title: 'Pagina Noctis', width: 1280, height: 840, minWidth: 790, minHeight: 600,
      ...(process.platform==='win32'&&!compatibility?{titleBarStyle:'hidden',titleBarOverlay:{height:34,color:'#101013',symbolColor:'#ffffff'},roundedCorners:true}:{}),
      backgroundColor: '#101013', show: false, autoHideMenuBar: true,
      icon: windowIcon,
      webPreferences: {preload:path.join(__dirname,"preload.cjs"),sandbox: true, contextIsolation: true, nodeIntegration: false, devTools: false}
    });
    // Keep visual preferences independent of the random per-launch web origin.
    const fxPath=path.join(app.getPath('userData'),'appearance-v1.json');
    const fs=require('node:fs');
    ipcMain.handle('appearance',(event,value)=>{
      if(reader.isDestroyed()||event.sender!==reader.webContents||event.senderFrame!==reader.webContents.mainFrame||event.sender.getURL()!==endpoint)throw Error('Invalid window');
      if(value===undefined){
        try{value=JSON.parse(fs.readFileSync(fxPath,'utf8'));}catch{return 14;}
        return Number.isInteger(value)&&value>=0&&value<=15?value:14;
      }
      if(!Number.isInteger(value)||value<0||value>15)throw Error('Invalid preference');
      fs.writeFileSync(fxPath+'.tmp',JSON.stringify(value));
      fs.renameSync(fxPath+'.tmp',fxPath);
    });
    const palettePath=path.join(app.getPath('userData'),'palette.json');
    const owns=e=>!reader.isDestroyed()&&e.sender===reader.webContents&&e.senderFrame===reader.webContents.mainFrame&&e.sender.getURL()===endpoint;
    ipcMain.handle('palette',(e,value)=>{
      if(!owns(e))throw Error('Invalid window');
      if(value===undefined){
        try{return JSON.parse(fs.readFileSync(palettePath,'utf8'));}catch{return '';}
      }
      if(!['','mono','night','day'].includes(value))throw Error('Unknown palette');
      fs.writeFileSync(palettePath+'.tmp',JSON.stringify(value));
      fs.renameSync(palettePath+'.tmp',palettePath);
    });
    ipcMain.on('window-tint',(e,color,symbolColor)=>{
      if(compatibility||!owns(e)||process.platform!=='win32'||![color,symbolColor].every(s=>/^#[0-9a-f]{6}$/i.test(s)))return;
      reader.setTitleBarOverlay({height:34,color,symbolColor});
    });
    const comfortPath=path.join(app.getPath('userData'),'comfort.json');
    ipcMain.handle('comfort',(e,value)=>{
      if(!owns(e))throw Error('Invalid window');
      const read=value===undefined;
      if(read)try{value=JSON.parse(fs.readFileSync(comfortPath,'utf8'));}catch{return {};}
      const {night,warm,dim,rest,source,target}=value;
      if(typeof night!=='boolean'||!Number.isInteger(warm)||warm<0||warm>100||!Number.isInteger(dim)||dim<0||dim>50||![0,15,20,30,45,60].includes(rest)||![source,target].every(x=>typeof x==='string'&&/^(?:[a-z]{2,3}|auto|zh-CN|zh-TW)?$/.test(x)))throw Error('Invalid options');
      const prefs={night,warm,dim,rest,source,target};
      if(read)return prefs;
      fs.writeFileSync(comfortPath+'.tmp',JSON.stringify(prefs));
      fs.renameSync(comfortPath+'.tmp',comfortPath);
    });
    let focusActive=false,captionsActive=false;
    const syncBackground=()=>{if(!reader.isDestroyed())reader.webContents.setBackgroundThrottling(!focusActive&&!captionsActive);};
    require('./captions.cjs')(reader,endpoint,active=>{captionsActive=active;syncBackground();});
    require('./focus-desktop.cjs')(reader,endpoint,active=>{
      if(focusActive===active)return;
      focusActive=active;syncBackground();
    });
    if(process.platform==='win32'&&launcher&&path.isAbsolute(launcher)){
      registerWindowsShell(reader,shell,app.getPath('appData'),launcher);
    }
    ipcMain.handle('copy-book-selection',(event,text)=>{
      if(event.sender!==reader.webContents||event.senderFrame!==reader.webContents.mainFrame||event.sender.getURL()!==endpoint||typeof text!=='string')throw Error('Invalid selection');
      return clipboard.writeText(text);
    });
    ipcMain.handle('capture-book-region',async(event,r)=>{
      if(event.sender!==reader.webContents||event.senderFrame!==reader.webContents.mainFrame||event.sender.getURL()!==endpoint)throw Error('Invalid window');
      const [w,h]=reader.getContentSize();
      if(!r||!['x','y','width','height'].every(k=>Number.isSafeInteger(r[k]))||r.x<0||r.y<0||r.width<1||r.height<1||r.x+r.width>w+1||r.y+r.height>h+1)throw Error('Invalid selection');
      let image=await reader.webContents.capturePage(r);
      const size=image.getSize();const scale=Math.min(1,1400/Math.max(size.width,size.height));
      if(scale<1)image=image.resize({width:Math.max(1,Math.round(size.width*scale))});
      return 'data:image/jpeg;base64,'+image.toJPEG(84).toString('base64');
    });
    session.defaultSession.on('will-download', (_event, item) => {
      if(item.getURL()===endpoint+'api/backup'){
        item.setSaveDialogOptions({title:'Pagina Noctis',defaultPath:path.join(app.getPath('downloads'),'PaginaNoctis-backup.zip'),filters:[{name:'ZIP',extensions:['zip']}]});
      }
    });
    reader.webContents.setWindowOpenHandler(() => ({action:'deny'}));
    reader.webContents.on('will-navigate', (event, target) => {
      const next = event.url || (typeof target === 'string' ? target : '');
      if (next.split('#')[0] !== endpoint) event.preventDefault();
    });
    let closing = false;
    let lastRecovery = 0;
    reader.webContents.on('render-process-gone', (_event, details) => {
      if (closing || reader.isDestroyed() || details.reason === 'clean-exit') return;
      const now = Date.now();
      if (now - lastRecovery < 60000) {
        dialog.showErrorBox('Pagina Noctis', 'The reader could not recover. Open Pagina Noctis again to access your saved library.');
        app.exit(1);
        return;
      }
      lastRecovery = now;
      reader.loadURL(endpoint).catch(() => { if (!closing) app.exit(1); });
    });
    reader.on('close', event => {
      event.preventDefault();
      if (closing) return;
      closing = true;
      // Flush progress and queued preference writes, even when the user is in a book.
      const finish = () => {
        if (!reader.isDestroyed()) reader.destroy();
        app.exit(0);
      };
      const deadline = setTimeout(finish, 2500);
      reader.webContents.executeJavaScript('window.flushReaderForClose?.()')
        .catch(() => {}).finally(() => { clearTimeout(deadline); finish(); });
    });
    reader.once('ready-to-show', () => reader.show());
    await reader.loadURL(endpoint);
  }).catch(error => {
    dialog.showErrorBox('Pagina Noctis',error.message);
    app.exit(1);
  });
  app.on('window-all-closed', () => app.exit(0));
}
