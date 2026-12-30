import {t} from './i18n.mjs';
const words=/[\p{L}\p{M}]+(?:['’-][\p{L}\p{M}]+)*/gu;
const cache=new Map();
import {detectLanguage,knownLanguage} from './language.mjs';
function underPointer(event,root){
 if(!root?.contains(event.target))return '';
 const {clientX:x,clientY:y}=event;
 const caret=document.caretPositionFromPoint?.(x,y)||document.caretRangeFromPoint?.(x,y);
 const node=caret?.offsetNode||caret?.startContainer, offset=caret?.offset??caret?.startOffset;
 if(node?.nodeType!==Node.TEXT_NODE||!root.contains(node))return '';
 for(const m of node.data.matchAll(words)){
  if(offset<m.index)break;
  if(offset>m.index+m[0].length||m[0].length>80)continue;
  const range=new Range();range.setStart(node,m.index);range.setEnd(node,m.index+m[0].length);
  if(Array.from(range.getClientRects()).some(b=>x>=b.left&&x<=b.right&&y>=b.top&&y<=b.bottom))return m[0];
 }
 return '';
}
export function hoverTranslator(reader){
 const tip=document.querySelector('#translation-tip');
 let current='',timer,request,point,blockedUntil=0,focus=true;
 let activeSource='',paragraph=null,paragraphLang='',pointer;
 function source(node){
  if(reader.settings.advanced&&reader.settings.sourceOverride&&reader.settings.translationSource)return reader.settings.translationSource;
  const el=node?.closest?.('p,blockquote,li,td,article');
  const tagged=node?.closest?.('[lang]');
  const tag=reader.content?.contains(tagged)?knownLanguage(tagged.lang):'';
  if(el&&el!==reader.content&&el!==paragraph){
   paragraph=el;paragraphLang=detectLanguage(el.textContent,reader.pageLanguage);
  }
  return tag||(el&&el===paragraph&&paragraphLang)||reader.pageLanguage||knownLanguage(reader.doc?.language)||'';
 }
 const target=()=>reader.settings.translationTarget||'tr';
 const key=(word,lang)=>JSON.stringify([lang,target(),word]);
 function hide(){clearTimeout(timer);current='';request?.abort();tip.hidden=true;}
 function show(word,value){
  tip.replaceChildren();
  const label=document.createElement('small');label.textContent=activeSource.toUpperCase()+' → '+target().toUpperCase()+' · Google Translate';
  const line=document.createElement('strong');line.textContent=word+' · '+value;
  tip.append(label,line);tip.hidden=false;
  tip.style.left=Math.max(4,Math.min(innerWidth-tip.offsetWidth-5,point.x+14))+'px';
  tip.style.top=(point.y+tip.offsetHeight+22<innerHeight?point.y+18:Math.max(4,point.y-tip.offsetHeight-10))+'px';
 }
 async function translate(word,k){
  if(!reader.settings.hoverTranslation||!focus||document.hidden||document.querySelector('dialog[open]'))return;
  let value=cache.get(k);
  if(!value){
   if(Date.now()<blockedUntil){show(word,t('Çeviri şu anda kullanılamıyor.'));return}
   const controller=new AbortController();request=controller;
   try{
    const res=await fetch('api/translate',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({word,source:activeSource,target:target()}),signal:controller.signal});
    if(res.status===429)blockedUntil=Date.now()+60000;
    if(!res.ok)throw Error();
    value=await res.json();if(cache.size>=600)cache.delete(cache.keys().next().value);cache.set(k,value);
   }catch{if(controller.signal.aborted||current!==k)return;value=t('Çeviri şu anda kullanılamıyor.');}
  }
  if(k===current&&reader.settings.hoverTranslation&&!document.hidden&&!document.querySelector('dialog[open]')&&getSelection()?.isCollapsed)show(word,value);
 }
 function move(ev){
  pointer={clientX:ev.clientX,clientY:ev.clientY,pointerType:ev.pointerType,buttons:ev.buttons};
  if(!reader.settings.hoverTranslation||ev.buttons||ev.pointerType==='touch'||reader.loading||!reader.tooltip.hidden||!getSelection()?.isCollapsed){hide();return}
  const word=underPointer(ev,reader.content);const lang=source(ev.target)||'auto';if(!word||lang===target()){hide();return}
  const k=key(word,lang);activeSource=lang;point={x:ev.clientX,y:ev.clientY};
  if(k===current)return;hide();current=k;timer=setTimeout(()=>translate(word,k),650);
 }
 function blur(){focus=false;hide()}function gain(){focus=true}
 const events=new AbortController(),on=(el,type,cb)=>el.addEventListener(type,cb,{signal:events.signal});
 on(reader.view,'pointermove',move);on(reader.view,'pointerdown',hide);on(reader.view,'pointerleave',()=>{pointer=null;hide()});on(reader.view,'scroll',hide);
 on(window,'blur',blur);on(window,'focus',gain);on(document,'visibilitychange',hide);
 function refresh(){if(pointer&&focus){const target=document.elementFromPoint(pointer.clientX,pointer.clientY);if(reader.view.contains(target))move({...pointer,target});}}
 return {hide,refresh,cached:word=>cache.get(key(word,activeSource||source(null)))||'',dispose(){hide();events.abort();}};
}
