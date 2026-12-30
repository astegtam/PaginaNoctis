import {t} from './i18n.mjs';
import {newFocusSegment,recordFocus} from './focus.mjs';
import {toast} from './app.mjs';

export function readingTools(reader){
 const view=reader.view;
 const ruler=document.createElement('div');ruler.className='line-ruler';ruler.hidden=true;ruler.setAttribute('aria-hidden','true');
 reader.root.append(ruler);
 const clock=document.createElement('button');clock.type='button';clock.className='session-clock';clock.hidden=true;
 reader.root.querySelector('.reader-footer').insertBefore(clock,reader.root.querySelector('.footer-controls'));
 let enabled=false,limit=0,remaining=0,timer=0,last=0,segment,segmentEnd=0;
 function hideRuler(){ruler.hidden=true;}
 function move(e){
  if(!enabled||e.pointerType==='touch'||!view.contains(e.target))return hideRuler();
  const area=view.getBoundingClientRect();
  const size=Math.min(80,Math.max(18,reader.settings.line*reader.settings.size));
  const y=Math.min(area.bottom-size,Math.max(area.top,e.clientY-size*.5));
  Object.assign(ruler.style,{top:y+'px',left:area.left+'px',width:area.width+'px',height:size+'px'});ruler.hidden=false;
 }
 function paint(){
  const sec=Math.ceil(remaining/1000);
  clock.textContent=(timer?'Ⅱ ':remaining<limit*60000?'▷ ':'◷ ')+Math.floor(sec/60)+':'+String(sec%60).padStart(2,'0');
  clock.title=t(timer?'Sayacı duraklat':'Sayacı başlat');clock.setAttribute('aria-label',clock.title+' '+clock.textContent);
 }
 function pause(){
  clearInterval(timer);timer=0;
  if(segment&&segmentEnd>segment.start)recordFocus(segment,segmentEnd).catch(()=>{});
  segment=null;paint();
  document.dispatchEvent(new Event('focus-idle'));
 }
 function tick(){
  const now=performance.now(),delta=now-last;last=now;
  if(document.hidden||!document.hasFocus()||document.querySelector('dialog[open]'))return pause();
  const counted=Math.min(remaining,1500,delta);
  remaining-=counted;segmentEnd+=Math.floor(counted);
  if(segmentEnd-segment.start>=15000){recordFocus(segment,segmentEnd).catch(()=>{});segment=newFocusSegment('timer',segment.task,segment.label,segmentEnd);}
  if(!remaining){pause();toast(t('Odak süresi tamamlandı.'));}paint();
 }
 clock.onclick=()=>{if(timer)return pause();if(!remaining)remaining=limit*60000;last=performance.now();segment=newFocusSegment('timer','book:'+reader.book.id,reader.book.title);segmentEnd=segment.start;timer=setInterval(tick,300);paint();};
 view.addEventListener('pointermove',move);view.addEventListener('pointerleave',hideRuler);
 window.addEventListener('blur',pause);
 return {sync(settings){
  enabled=settings.ruler;if(!enabled)hideRuler();
  const next=settings.advanced?Number(settings.sessionMinutes)||0:0;
  if(next!==limit){pause();limit=next;remaining=limit*60000;}
  clock.hidden=!limit;paint();
 },dispose(){pause();view.removeEventListener('pointermove',move);view.removeEventListener('pointerleave',hideRuler);window.removeEventListener('blur',pause);ruler.remove();clock.remove();}};
}
