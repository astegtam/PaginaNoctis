const {contextBridge,ipcRenderer}=require('electron');
contextBridge.exposeInMainWorld('murekkepCapture',rect=>ipcRenderer.invoke('capture-book-region',rect));

contextBridge.exposeInMainWorld('murekkepCopy',text=>ipcRenderer.invoke('copy-book-selection',text));
contextBridge.exposeInMainWorld('subtitleCapture',{
 improve:op=>ipcRenderer.invoke('caption-improve',op),
 lines:rows=>ipcRenderer.invoke('caption-lines',rows),
 history:request=>ipcRenderer.invoke('caption-history',request),model:(id,offline=false)=>ipcRenderer.invoke('caption-model',id,offline),
 translate:(word,target,source,visible=false)=>ipcRenderer.invoke('subtitle-translate',{word,target,source,visible}),
 cancel:()=>ipcRenderer.send('subtitle-cancel'),
 sources:()=>ipcRenderer.invoke('subtitle-sources'),arm:id=>ipcRenderer.invoke('subtitle-arm',id),
 style:options=>ipcRenderer.send('subtitle-style',options),overlay:labels=>ipcRenderer.invoke('subtitle-overlay',labels),text:v=>ipcRenderer.send('subtitle-text',v),
 end:()=>ipcRenderer.send('subtitle-end'),onStop:fn=>{const handler=()=>fn();ipcRenderer.on('subtitle-stop',handler);return ()=>ipcRenderer.removeListener('subtitle-stop',handler);}
});

contextBridge.exposeInMainWorld('focusDesktop',{
 update:state=>ipcRenderer.send('focus-status',state),
 open:state=>ipcRenderer.invoke('focus-mini-open',state),
 onToggle:fn=>{ipcRenderer.on('focus-mini-toggle',()=>fn());}
});

contextBridge.exposeInMainWorld('appearance',value=>ipcRenderer.invoke('appearance',value));

contextBridge.exposeInMainWorld('palette',value=>ipcRenderer.invoke('palette',value));
contextBridge.exposeInMainWorld('windowTint',(a,b)=>ipcRenderer.send('window-tint',a,b));
window.addEventListener('DOMContentLoaded',()=>{
 if(process.platform==='win32'){
  const bar=document.createElement('header');
  bar.id='window-bar';bar.textContent='Pagina Noctis';
  document.body.prepend(bar);
 }
});
contextBridge.exposeInMainWorld('comfortStore',value=>ipcRenderer.invoke('comfort',value));
