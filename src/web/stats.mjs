import {newFocusSegment,recordFocus} from './focus.mjs';
import { t,getLocale } from './i18n.mjs';
import {readElapsed} from './app.mjs';

const dayKey=date=>[date.getFullYear(),String(date.getMonth()+1).padStart(2,'0'),String(date.getDate()).padStart(2,'0')].join('-');
export function trackReading(book,save,title){
 const session=crypto.randomUUID(), totals=new Map(), sent=new Map();
 let last=Date.now(),active=false,stopped=false,segment,recorded=0;
 function tick(){
  const now=Date.now();
  if(active&&now>=last&&now-last<30000){
   if(!stopped)readElapsed(now-last);
   const midnight=new Date(now);midnight.setHours(0,0,0,0);
   const split=Math.max(last,midnight.getTime());
   const add=(time,ms)=>{if(ms>0){const key=dayKey(new Date(time));totals.set(key,(totals.get(key)||0)+ms)}};
   add(last,split-last);add(now,now-split);
  }
  const nextActive=!stopped&&document.hasFocus()&&!document.hidden&&!document.querySelector('dialog[open]');
  if(segment&&(!nextActive||now-last>=30000||now-segment.start>=3600000||now<last)){
   const end=now-last>=30000||now<last?last:now;
   if(end>recorded)recordFocus(segment,end).catch(()=>{});
   segment=null;
  }
  if(nextActive&&!segment){segment=newFocusSegment('reading','book:'+book,title,now);recorded=now;}
  last=now;active=nextActive;
 }
 function flush(){tick();if(segment&&last>recorded){recorded=last;recordFocus(segment,last).catch(()=>{});}for(const [day,millis] of totals){if(sent.get(day)!==millis){sent.set(day,millis);save({reading:{session,book,day,millis}});}}}
 function changed(){tick();if(!active)flush()}
 const observer=new MutationObserver(changed);
 observer.observe(document.querySelector('#dialog'),{attributes:true,attributeFilter:['open']});
 window.addEventListener('focus',changed);window.addEventListener('blur',changed);document.addEventListener('visibilitychange',changed);
 const timer=setInterval(flush,10000);tick();
 return {flush,stop(){stopped=true;flush();clearInterval(timer);observer.disconnect();window.removeEventListener('focus',changed);window.removeEventListener('blur',changed);document.removeEventListener('visibilitychange',changed);}};
}
