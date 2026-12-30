const {ipcRenderer}=require('electron');
window.addEventListener('DOMContentLoaded',()=>{
 const stop=document.querySelector('button'),title=document.querySelector('strong'),caption=document.querySelector('p');
 ipcRenderer.on('subtitle-message',(_event,data)=>{
  if(data.title)title.textContent=data.title;if(data.stop)stop.textContent=data.stop;if(typeof data.text==='string')caption.textContent=data.text;
  if(data.style){const {font,transparency}=data.style;caption.style.fontSize=Math.max(14,Math.min(42,font))+'px';document.body.style.backgroundColor='rgba(25,33,41,'+(1-Math.max(0,Math.min(100,transparency))/100)+')';}
 });
 stop.onclick=()=>ipcRenderer.send('subtitle-close');
});
