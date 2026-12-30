const {ipcRenderer}=require('electron');

window.addEventListener('DOMContentLoaded',()=>{
 const clock=document.querySelector('output'),phase=document.querySelector('strong'),bar=document.querySelector('progress');
 const toggle=document.querySelector('[data-command=toggle]'),close=document.querySelector('[data-command=close]'),restore=document.querySelector('[data-command=restore]');
 ipcRenderer.on('focus-mini-dismiss',()=>document.body.classList.add('leaving'));
 ipcRenderer.on('focus-mini-status',(_event,state)=>{
  document.documentElement.dataset.theme=state.theme;
  document.documentElement.style.setProperty('--warmth',String(state.warmth*.0052));
  document.documentElement.dataset.palette=state.palette;
  document.documentElement.dataset.still=String(!state.motion);
  if(!document.body.classList.contains('ready')){document.body.offsetWidth;document.body.classList.add('ready');}
  clock.value=state.text;phase.textContent=state.phase;bar.value=state.progress;
  const running=state.status==='running';
  toggle.textContent=running?'Ⅱ':'▶';toggle.title=state.command;toggle.setAttribute('aria-label',state.command);
  restore.title=state.restore;restore.setAttribute('aria-label',state.restore);
  close.title=state.close;close.setAttribute('aria-label',state.close);
  bar.setAttribute('aria-label',state.phase);
 });
 for(const button of [toggle,restore,close])button.onclick=()=>ipcRenderer.send('focus-mini-command',button.dataset.command);
});
