import {t} from './i18n.mjs';
const defaults={night:false,warm:35,dim:0,rest:0,source:'auto',target:''};
export const comfort={...defaults};
const io=window.comfortStore;
export const ready=io?.().then(v=>Object.assign(comfort,v)).catch(()=>{});
let writing=Promise.resolve(),elapsed=0,reminder,interval;
export const pending=()=>writing;
function clearBreak(){
 clearInterval(interval);reminder?.remove();reminder=null;
}
export function readElapsed(ms){
 if(!comfort.rest||reminder)return;
 elapsed+=ms;
 if(elapsed<comfort.rest*60000||document.hidden||!document.hasFocus()||document.querySelector('dialog[open]'))return;
 elapsed=0;
 const el=reminder=document.createElement('aside');
 el.className='rest-note';el.role='status';
 const clock=document.createElement('strong'),dismiss=document.createElement('button');
 dismiss.textContent='×';dismiss.title=t('Kapat');dismiss.onclick=clearBreak;
 el.append(clock,t('Yaklaşık 6 metre uzağa bak.'),dismiss);
 document.body.append(el);
 const end=Date.now()+20000;
 function tick(){
  const s=Math.ceil((end-Date.now())/1000);
  if(s<=0)clearBreak();else clock.textContent='0:'+String(s).padStart(2,'0');
 }
 interval=setInterval(tick,250);tick();
}
export function updateComfort(patch,save=true){
 Object.assign(comfort,patch);
 if('rest' in patch){elapsed=0;clearBreak();}
 const root=document.documentElement;
 root.style.setProperty('--warmth',String(comfort.night?comfort.warm*.0052:0));
 root.style.setProperty('--page-filter',comfort.dim?'brightness('+(100-comfort.dim)+'%)':'none');
 root.dataset.warmth=String(comfort.night?comfort.warm:0);
 document.querySelectorAll('[data-action=night-light]').forEach(x=>x.setAttribute('aria-pressed',String(comfort.night)));
 document.querySelectorAll('[data-comfort=night]').forEach(x=>x.checked=comfort.night);
 if(save&&io){
  const copy={...comfort};
  writing=writing.then(()=>io(copy)).catch(()=>import('./app.mjs').then(m=>m.toast(t('Kayıt başarısız.'))));
 }
}
export function resetComfort(){updateComfort(defaults);}
export function comfortPanel(settings){
 const check=(name,label,checked,klass='')=>`<label class="setting-row">${t(label)}<input type="checkbox" ${klass||'data-comfort='+name} ${checked?'checked':''}></label>`;
 const slider=(name,label,max)=>`<label class="setting-row">${t(label)}<span class="row"><output>${comfort[name]}%</output><input type="range" min="0" max="${max}" value="${comfort[name]}" data-comfort="${name}"></span></label>`;
 return `<section class="settings-group comfort"><h2>${t('Göz konforu')}</h2>
 ${check('night','Gece ışığı',comfort.night)}
 ${slider('warm','Sıcaklık',100)}${slider('dim','Sayfayı karart',50)}
 ${check('ruler','Satır kılavuzu',settings.ruler,'class="preference" data-key="ruler"')}
 <label class="setting-row">${t('Göz molası · 20 sn')}<select data-comfort="rest">${[0,15,20,30,45,60].map(n=>`<option value="${n}" ${comfort.rest===n?'selected':''}>${n?n+' '+t('dk'):t('Kapalı')}</option>`).join('')}</select></label></section>`;
}
export function bindComfort(view){
 for(const el of view.querySelectorAll('[data-comfort]')){
  function change(save){
   const key=el.dataset.comfort,value=el.type==='checkbox'?el.checked:Number(el.value);
   if(el.type==='range')el.previousElementSibling.value=value+'%';
   if(key==='night'&&value&&!comfort.warm){
    const slider=view.querySelector('[data-comfort=warm]');
    slider.value=comfort.warm=35;slider.previousElementSibling.value='35%';
   }
   updateComfort(key==='warm'?{warm:value,night:value>0}:{[key]:value},save);
  }
  if(el.type==='range')el.oninput=()=>change(false);
  el.onchange=()=>change(true);
 }
}
