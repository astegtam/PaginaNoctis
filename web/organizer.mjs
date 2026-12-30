import {preferences,api,escapeHtml as esc,actionBtn,icon,modal,toast} from './app.mjs';
import {rankActivity} from './rank.mjs';
import {dueTime,nextReview,intervalLabel} from './scheduler.mjs';
import {t,getLocale,languages} from './i18n.mjs';

const h=key=>esc(t(key));
const id=()=>crypto.randomUUID();
const btn=(label,action,object='',value='',style='ghost',disabled=false)=>actionBtn('',label,'org-'+action,style,`data-id="${esc(object)}" data-value="${esc(value)}" ${disabled?'disabled':''}`);
const dateKey=date=>[date.getFullYear(),String(date.getMonth()+1).padStart(2,'0'),String(date.getDate()).padStart(2,'0')].join('-');
const today=()=>dateKey(new Date());
const parseDate=day=>new Date(day+'T12:00:00');
function plusDays(day,days){const date=parseDate(day);date.setDate(date.getDate()+days);return dateKey(date);}
const monday=day=>plusDays(day,-((parseDate(day).getDay()+6)%7));
const fmt=(day,options={day:'numeric',month:'short'})=>new Intl.DateTimeFormat(getLocale()==='la'?'la':getLocale(),options).format(parseDate(day));
const minutes=n=>`${n} ${t('dk')}`;
let queue=Promise.resolve(), version=0, selectedDeck='', session=null, week=monday(today());
let dueTimer;
let lastDeck='', lastView='', sessionBusy=false, habitPeriod='week';
export const pendingOrganizer=()=>queue;
function change(edit){
 const op=queue.then(async()=>{
  for(let attempt=0;attempt<4;attempt++){
   const data=await api('organizer');edit(data);
   const response=await fetch('api/organizer',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)});
   if(response.status===409)continue;
   if(!response.ok)throw Error(t('Kayıt başarısız.'));
   return data;
  }
  throw Error(t('Kayıt başarısız.'));
 });
 queue=op.catch(()=>{});return op;
}
const input=(name,label,value='',required=false,max=240)=>`<label class="org-field">${h(label)}<input class="dialog-text" name="${name}" value="${esc(value)}" maxlength="${max}" ${required?'required':''}></label>`;
const meter=(value,max,label)=>`<progress aria-label="${esc(label)}" value="${value}" max="${max}"></progress>`;
const heading=(title,actions='')=>`<div class="page-title"><h1>${esc(title)}</h1><div class="row">${actions}</div></div>`;
function newDeck(db,name,uid){
 name=name.trim();
 if(!name)throw Error(t('Bir ad gir.'));
 const found=db.decks.find(d=>d.name.toLocaleLowerCase()===name.toLocaleLowerCase());
 if(found)return found.id;
 db.decks.push({id:uid,name});return uid;
}
export async function addSelection(pick){
 const data=await api('organizer');
 const choose=data.decks.length?`<label class="org-field">${h('Deste')}<select class="dialog-text" name="deck">${data.decks.map(d=>`<option value="${esc(d.id)}" ${d.id===lastDeck?'selected':''}>${esc(d.name)}</option>`).join('')}<option value="">＋ ${h('Yeni deste')}</option></select></label>`:'';
 const lookupAllowed=!pick.image&&!/\s/u.test(pick.front)&&pick.front.length<=80;
 const senses=lookupAllowed?`<div class="org-field" id="senses"><label>${h('Sözcüğün dili')} <select name="lookupLanguage">${languages.map(([code,label])=>`<option value="${code}" ${code===pick.language?.split('-')[0]?'selected':''}>${esc(label)}</option>`).join('')}</select></label> <button type="button" class="action ghost" id="get-senses">${h('Wiktionary anlamları (İngilizce)')}</button><div id="gloss-list" aria-live="polite"></div></div>`:'';
 const prefs=preferences(),target=prefs.translationTarget||'tr';
 const source=prefs.advanced&&prefs.sourceOverride&&prefs.translationSource||pick.language||'auto';
 const canTranslate=!pick.image&&source!==target&&[...pick.front].length<=4000;
 const translate=canTranslate?`<div class="org-tools"><button type="button" class="action ghost" id="translate-front">${h('Seçimi Google Translate ile çevir')}</button><small>${esc(source.toUpperCase())} → ${esc(target.toUpperCase())}</small></div><small id="translate-status" role="status"></small>`:'';
 const result=modal('Tekrara gönder',`<blockquote class="dialog-quote">${esc(pick.front)}</blockquote>${pick.image?`<img class="card-snapshot" src="${esc(pick.image)}" alt="">`: ''}${choose}<div id="new-deck-field">${input('name','Deste adı','',!data.decks.length,80)}</div><label class="org-field">${h('Anlam veya cevap (isteğe bağlı)')}<textarea class="dialog-text" rows="2" name="answer" maxlength="8000">${esc(pick.note)}</textarea></label>${translate}${senses}`);
 const form=document.querySelector('#dialog form'),field=form.querySelector('#new-deck-field');
 if(form.elements.deck){const toggle=()=>{field.hidden=!!form.elements.deck.value;form.elements.name.required=!field.hidden};form.elements.deck.onchange=toggle;toggle();}
 let attribution=null,translated=false;
 if(canTranslate){
  const button=form.querySelector('#translate-front'),status=form.querySelector('#translate-status');
  const controller=new AbortController();form.closest('dialog').addEventListener('close',()=>controller.abort(),{once:true});
  button.onclick=async()=>{
   button.disabled=true;status.textContent=t('Aranıyor…');const initial=form.elements.answer.value;
   try{
    const answer=await api('translate',{word:pick.front,source,target,selection:true},{signal:controller.signal});
    if(form.elements.answer.value===initial){form.elements.answer.value=answer;translated=true;attribution=null;status.textContent='Google Translate';}
    else{status.textContent=answer;}
   }catch{if(!controller.signal.aborted)status.textContent=t('Çeviri şu anda kullanılamıyor.');}
   finally{button.disabled=false;}
  };
 }

 if(lookupAllowed){
  const trigger=form.querySelector('#get-senses'),list=form.querySelector('#gloss-list');
  trigger.onclick=async()=>{
   trigger.disabled=true;list.textContent=t('Aranıyor…');
   try{
    const definitions=await api('lookup',{word:pick.front,language:form.elements.lookupLanguage.value});
    list.replaceChildren();
    if(!definitions.length)list.textContent=t('Sonuç bulunamadı.');
    for(const sense of definitions){
     const b=document.createElement('button');b.className='panel-link';b.type='button';b.textContent=sense;
     b.onclick=()=>{form.elements.answer.value=sense;attribution=pick.front;translated=false;list.replaceChildren();form.elements.answer.focus();};list.append(b);
    }
   }catch{list.textContent=t('Sözlüğe ulaşılamadı.');}finally{trigger.disabled=false;}
  };
  if(pick.lookup)trigger.click();
 }
 const values=await result;if(!values)return;
 let image='';
 if(pick.image){
  const bytes=Uint8Array.from(atob(pick.image.split(',')[1]),v=>v.charCodeAt(0));
  const response=await fetch('api/card-image',{method:'POST',body:bytes});
  if(!response.ok)throw Error(t('Kayıt başarısız.'));image=await response.json();
 }
 const uid=id(),deckId=id();
 await change(db=>{
  const deck=values.deck||newDeck(db,values.name||'',deckId);
  if(!db.decks.some(d=>d.id===deck))throw Error(t('Deste bulunamadı.'));
  lastDeck=deck;
  const existing=db.cards.find(c=>(c.image||'')===image&&c.deck===deck&&c.front===pick.front&&c.book===pick.book&&c.unit===pick.unit&&(!c.source||c.source.start===pick.source?.start&&c.source.book===pick.source?.book));
  if(existing){if(values.answer.trim())existing.answer=values.answer.trim();existing.source=pick.source;if(translated){existing.dictionary='';existing.translationProvider='Google Translate';existing.translationPair=[source,target];}
   if(attribution){existing.dictionary=attribution;delete existing.translationPair;}return;}
  db.cards.push({id:uid,deck,image,translationProvider:translated?'Google Translate':undefined,source:pick.source,dictionary:attribution,translationPair:translated?[source,target]:undefined,front:pick.front,left:pick.left,right:pick.right,book:pick.book,unit:pick.unit,answer:values.answer.trim(),due:today(),level:0,reviews:0});
 });
 toast(t('Kart desteye kaydedildi.'));
}
export async function composeCard({deck='',front='',answer='',origin='manual'}={}){
 const db=await api('organizer');
 const options=db.decks.map(d=>`<option value="${esc(d.id)}" ${d.id===(deck||lastDeck)?'selected':''}>${esc(d.name)}</option>`).join('');
 const choose=deck?'':`<label class="org-field">${h('Deste')}<select name="deck">${options}<option value="">＋ ${h('Yeni deste')}</option></select></label><div class="compose-new">${input('name','Deste adı','',false,80)}</div>`;
 const pending=modal(deck?'Kart ekle':'Tekrara gönder',`${choose}<label class="org-field">${h('Ön yüz')}<textarea class="dialog-text" rows="2" name="front" required maxlength="2500" autofocus>${esc(front)}</textarea></label><label class="org-field">${h('Arka yüz')}<textarea class="dialog-text" rows="3" name="answer" required maxlength="8000">${esc(answer)}</textarea></label>`);
 const form=document.querySelector('#dialog form');
 if(!deck){const field=form.querySelector('.compose-new');const sync=()=>{field.hidden=!!form.elements.deck.value;form.elements.name.required=!field.hidden;};form.elements.deck.onchange=sync;sync();}
 const v=await pending;if(!v)return false;
 const question=v.front.trim(),response=v.answer.trim();
 if(!question||!response)throw Error(t('Her iki yüzü de doldur.'));
 const cardId=id(),newId=id();
 await change(data=>{
  const selected=deck||v.deck||newDeck(data,v.name||'',newId);
  if(!data.decks.some(d=>d.id===selected))throw Error(t('Deste bulunamadı.'));
  lastDeck=selected;
  if(origin==='caption'&&data.cards.some(c=>c.deck===selected&&c.origin===origin&&c.front===question&&c.answer===response))return;
  data.cards.push({id:cardId,deck:selected,front:question,answer:response,origin,book:'',unit:'',due:today(),reviews:0,level:0});
 });
 toast(t('Kart desteye kaydedildi.'));return true;
}
const sourceLink=c=>c.source?.book||c.book?btn('Kitapta göster','source',c.id):'';
const sourceLabel=c=>c.origin==='caption'?h('Altyazı yakala'):esc([c.book,c.unit].filter(Boolean).join(' · '));
function cardsFor(db,deck){return db.cards.filter(c=>c.deck===deck);}
function snapshot(card){return /^[0-9a-f]{64}$/.test(card.image||'')?`<img class="card-snapshot" loading="lazy" src="api/card-image/${card.image}" alt="${h('Alanı karta gönder')}">`:'';}
function deckOverview(db){
 const tiles=decks=>decks.map(deck=>{
  const cards=cardsFor(db,deck.id),due=cards.filter(isDue).length;
  const total=cards.reduce((v,c)=>v+c.level,0);
  return `<button type="button" class="org-deck" data-action="org-deck" data-id="${esc(deck.id)}"><span class="deck-emblem">${icon('layers')}</span><strong>${esc(deck.name)}</strong><span>${esc(t('{0} kart · {1} bekliyor',cards.length,due))}</span>${meter(total,Math.max(1,cards.length*5),t('Kart düzeyi'))}</button>`;
 }).join('');
 const groups=Map.groupBy(db.decks,d=>d.group||'');
 const sections=[...groups].sort(([a],[b])=>a.localeCompare(b,getLocale())).map(([group,decks])=>`<section>${groups.size>1||group?`<h2>${esc(group||t('Grupsuz'))}</h2>`:''}<div class="org-decks">${tiles(decks)}</div></section>`).join('');
 return heading(t('Tekrar'),btn('Yeni deste','deck-new','','','primary'))+sections+`${!db.decks.length?`<p class="org-hint">${h('Bir deste oluştur veya kitapta metin seçip Tekrara gönder düğmesine bas.')}</p>`:''}`;
}
const scheduleFields=['level','reviews','due','last','baseline','intervalMinutes','ease','lastReviewed','lapses','dueAt','lastGrade','relearnStep','gapCards'];
function scheduleSnapshot(side){
 return Object.fromEntries(scheduleFields.filter(key=>Object.hasOwn(side,key)).map(key=>[key,side[key]]));
}
function progressFor(card,reverse){return reverse?(card.reverse||{level:0,reviews:0,due:today()}):card;}
function difficulty(side){
 if(!side?.lapses)return 0;
 if(side.lastGrade==='perfect'||side.lastGrade==='easy'||(side.lastGrade==='good'&&side.intervalMinutes>=1440))return 0;
 return side.lapses;
}
function isDue(card){return dueTime(card)<=Date.now()||!!card.answer&&dueTime(progressFor(card,true))<=Date.now();}
function level(card){return [false,...(card.answer?[true]:[])].map(reverse=>{
 const p=progressFor(card,reverse),label=t(reverse?'Anlam → Metin':'Metin → Anlam');
 return `<div class="org-level"><span>${esc(label)} · ${p.level}/5</span>${meter(p.level,5,label)}<small>${h('Sonraki tekrar')} · ${esc(new Intl.DateTimeFormat(getLocale(),{dateStyle:'medium',...(p.dueAt?{timeStyle:'short'}:{})}).format(dueTime(p)))}</small></div>`;
 }).join('');}
function deckPage(db,deck){
 const cards=cardsFor(db,deck.id),due=cards.filter(isDue);
 return btn('Desteler','decks')+heading(deck.name,actionBtn('plus','Kart ekle','org-add-card','primary',`data-id="${esc(deck.id)}"`)+btn('Deste grubu','group',deck.id)+btn('Desteyi sil','delete-deck',deck.id))+`<div class="org-tools">${btn('Zamanı gelenleri çalış','start',deck.id,'due','primary',!due.length)}${btn('Tümünü çalış','start',deck.id,'all','ghost',!cards.length)}${btn('Sürekli çalış','start',deck.id,'loop','ghost',!cards.length)}${preferences().advanced?btn('Kısa tekrar · 5 kart','start',deck.id,'quick','ghost',!due.length)+btn('Zor kartları çalış','start',deck.id,'hard','ghost',!cards.some(c=>difficulty(c)||(c.answer&&difficulty(c.reverse))))+btn('Anki için dışa aktar','anki',deck.id,'','ghost',!cards.length):''}</div><p class="muted">${esc(t('{0} kart · {1} bekliyor',cards.length,due.length))}</p><div class="stack">${cards.map(c=>`<div class="entry-row"><div class="grow"><strong>${esc(c.front)}</strong>${snapshot(c)}<small>${sourceLabel(c)}</small>${level(c)}</div>${sourceLink(c)}${btn('Düzenle','edit-card',c.id)}${btn('Kartı sil','delete-card',c.id)}</div>`).join('')}</div>`;
}
function practice(db,deck){
 const undo=preferences().advanced&&session.undo?btn('Son puanı geri al','undo',session.undo.id):'';
 const card=db.cards.find(c=>c.id===session.ids[session.index]);
 if(!card)return heading(deck.name)+`<section class="org-practice"><h2>${h('Tur tamamlandı')}</h2><p>${esc(t('{0} kart çalıştın.',session.index))}</p>${btn('Desteye dön','deck',deck.id,'','primary')}${undo}</section>`;
 const context=(card.left||'')+card.front+(card.right||'');
 const reverse=session.directions[session.index];
 const progress=progressFor(card,reverse);
 const grades=[['bad','Kötü'],['ok','Orta'],['good','İyi'],['perfect','Mükemmel']].map(([grade,label])=>{
  const plan=nextReview(progress,grade);
  const gap=Math.min(plan.gapCards,session.ids.length-session.index-1);
  const span=plan.gapCards?(gap?t('{0} kart sonra',gap):t('Sıradaki kart')):intervalLabel(plan.intervalMinutes,getLocale());
  return `<button class="action grade-choice" data-action="org-grade" data-id="${esc(card.id)}" data-value="${grade}">${icon(({bad:'frown',ok:'meh',good:'smile',perfect:'laugh'})[grade])}<strong>${esc(t(label))}</strong><small>${esc(span)}</small></button>`;
 }).join('');
 const prefs=preferences(),typing=prefs.advanced&&prefs.typedRecall&&!!card.answer;
 const answerInput=typing?`<label class="org-field">${h('Yanıtın')}<input class="dialog-text" id="recall-input" autocomplete="off" maxlength="8000"></label>`:'';
 const prompt=reverse?card.answer:card.front;
 const response=reverse?card.front:card.answer||context;
 return btn('Desteye dön','deck',deck.id)+heading(deck.name)+`<section class="org-practice study-face"><p class="muted">${session.index+1} / ${session.ids.length} · ${h(reverse?'Anlam → Metin':'Metin → Anlam')}</p>${meter(session.index,session.ids.length,t('Tur ilerlemesi'))}<h2>${esc(prompt)}</h2>${!reverse?snapshot(card):''}
 ${!session.reveal&&prefs.advanced&&prefs.contextFirst&&!reverse&&context!==prompt?`<blockquote>${esc(context)}</blockquote>`:''}
 ${session.reveal?`<div class="org-answer">${typing&&session.typed?`<small>${h('Yanıtın')}</small><div class="typed-result">${esc(session.typed)} ${session.typed.trim().normalize('NFC').toLocaleLowerCase()===response.trim().normalize('NFC').toLocaleLowerCase()?'✓':''}</div>`:''}<strong>${esc(response)}</strong>${reverse?snapshot(card):''}${context!==response?`<blockquote>${esc(context)}</blockquote>`:''}<small>${sourceLabel(card)}</small>${card.translationPair?`<small>${esc(card.translationProvider||'MyMemory')} · ${esc(card.translationPair.join(' → '))}</small>`:''}${card.dictionary?`<small>Wiktionary · ${esc(card.dictionary)} · CC BY-SA 4.0</small>`:''}</div>${level(card)}<div class="org-tools">${grades}</div>`:answerInput+btn('Cevabı göster','reveal','','','primary')}${sourceLink(card)}${undo}</section>`;
}
function targets(habit,day){const plan=habit.plans.filter(p=>p.from<=day).at(-1);return plan?.days[(parseDate(day).getDay()+6)%7]||0;}
function habitPage(db){
 const daily=habitPeriod==='day',days=daily?[today()]:Array.from({length:7},(_,i)=>plusDays(week,i));
 const headingTools=btn('Bugün','period','','day',daily?'primary':'ghost')+btn('Haftalık','period','','week',daily?'ghost':'primary');
 const nav=daily?'':`<div class="org-tools">${btn('Önceki hafta','week','','-7')}${btn('Bu hafta','week','','0')}${btn('Sonraki hafta','week','','7')}<strong>${esc(fmt(week))} – ${esc(fmt(days[6]))}</strong></div>`;
 return heading(t('Alışkanlıklar'),headingTools)+nav+'<div class="agenda">'+days.map(day=>{
  const habits=db.habits.filter(item=>targets(item,day)>0||item.logs[day]>0);
  const rows=habits.map(item=>{
   const target=targets(item,day),done=item.logs[day]||0;
   return `<div class="agenda-item"><button class="agenda-log" data-action="org-log" data-id="${esc(item.id)}" data-value="${day}" ${day>today()?'disabled':''}><span>${esc(item.name)}</span><small>${esc(minutes(done))} / ${esc(minutes(target))}</small>${meter(done,Math.max(1,target,done),t('Günlük ilerleme'))}</button>${daily&&target&&day<=today()?`<button class="action habit-check" data-action="org-check" data-id="${esc(item.id)}" data-value="${day}" aria-label="${h('Tamamlandı')}" aria-pressed="${done>=target}">${done>=target?'☑':'☐'}</button>`:''}${btn('Düzenle','habit-edit',item.id,day)}</div>`;
  }).join('');
  return `<section class="agenda-day ${day===today()?'current':''}"><header><h2>${esc(fmt(day,{weekday:'long'}))}</h2><small>${esc(fmt(day))}</small><button class="agenda-add" data-action="org-day-add" data-value="${day}" aria-label="${esc(t('Bu güne ekle'))} · ${esc(fmt(day,{weekday:'long'}))}">＋</button></header>${rows}</section>`;
 }).join('')+'</div>';
}
async function addToDay(day){
 const weekday=(parseDate(day).getDay()+6)%7,from=monday(day);
 const checks=Array.from({length:7},(_,i)=>`<label><input type="checkbox" name="weekday${i}" ${i===weekday?'checked':''}>${esc(fmt(plusDays(from,i),{weekday:'short'}))}</label>`).join('');
 const form=modal('Bu güne ekle',`<strong>${esc(fmt(day,{weekday:'long'}))}</strong><label class="org-field">${h('Her satıra bir alışkanlık yaz')}<textarea required rows="4" maxlength="3000" name="names"></textarea></label><label class="org-field">${h('Hedef (dakika)')}<input required type="number" min="1" max="1440" value="30" name="duration"></label><fieldset class="week-checks"><legend>${h('Her hafta')}</legend>${checks}</fieldset><div class="org-tools"><button type="button" class="action ghost" id="weekdays">${h('Hafta içi')}</button><button type="button" class="action ghost" id="all-days">${h('Her gün')}</button></div>`);
 const inputs=[...document.querySelectorAll('.week-checks input')];
 for(const [selector,count] of [['#weekdays',5],['#all-days',7]]){
  document.querySelector(selector).onclick=()=>inputs.forEach((input,i)=>input.checked=i<count);
 }
 const result=await form;
 if(!result)return;
 const selectedDays=inputs.map((input,i)=>result['weekday'+i]?i:-1).filter(i=>i>=0);
 if(!selectedDays.length)throw Error(t('En az bir gün seç.'));
 const names=[...new Set(result.names.split(/\r?\n/).map(x=>x.trim()).filter(Boolean))];
 if(!names.length||names.some(x=>x.length>90))throw Error(t('Bir ad gir.'));
 await change(db=>{
  for(const name of names){
   let item=db.habits.find(x=>x.name.toLocaleLowerCase()===name.toLocaleLowerCase());
   if(!item){item={id:id(),name,logs:{},plans:[]};db.habits.push(item);}
   const applicable=item.plans.filter(p=>p.from<=from).at(-1);
   const days=[...(applicable?.days||[0,0,0,0,0,0,0])];for(const i of selectedDays)days[i]=Number(result.duration);
   item.plans=item.plans.filter(p=>p.from!==from).concat({from,days}).sort((a,b)=>a.from.localeCompare(b.from));
  }
 });
}
function paint(view,tab,db){
 if(!view?.isConnected||!['habits','study'].includes(tab))return;
 if(tab==='habits'){view.innerHTML=habitPage(db);return;}
 const deck=db.decks.find(d=>d.id===selectedDeck);
 view.innerHTML=deck?(session?practice(db,deck):deckPage(db,deck)):deckOverview(db);
 const answer=view.querySelector('#recall-input');
 if(answer){answer.focus();answer.onkeydown=e=>{if(e.key==='Enter'&&!e.isComposing)view.querySelector('[data-action=org-reveal]')?.click();};}
}
export async function renderOrganizer(view,tab){
 clearTimeout(dueTimer);
 const seq=++version;
 if(lastView!==tab)session=null;
 lastView=tab;
 const db=await api('organizer');
 if(seq!==version||!view.isConnected)return;
 paint(view,tab,db);
 if(tab!=='study'||session)return;
 const now=Date.now();
 let earliest=Infinity;
 for(const card of db.cards){
  if(selectedDeck&&card.deck!==selectedDeck)continue;
  const due=Math.min(dueTime(card),card.answer?dueTime(progressFor(card,true)):Infinity);
  if(due>now)earliest=Math.min(earliest,due);
 }
 if(Number.isFinite(earliest)){
  dueTimer=setTimeout(()=>{
   if(view.isConnected)renderOrganizer(view,tab).catch(err=>toast(err.message));
  },Math.min(earliest-now+20,2147483647));
 }
}
async function habitEditor(db,existing,day=today()){
 const from=day||today();
 const base=existing?.plans.filter(p=>p.from<=from).at(-1)?.days||[0,0,0,0,0,0,0];
 const days=base.map((val,i)=>`<label class="org-field">${esc(fmt(plusDays(monday(today()),i),{weekday:'long'}))}<input aria-label="${esc(fmt(plusDays(monday(today()),i),{weekday:'long'}))}" class="dialog-text" type="number" min="0" max="1440" step="1" required name="d${i}" value="${val}"></label>`).join('');
 const v=await modal(existing?'Planı düzenle':'Yeni alışkanlık',input('name','Ad',existing?.name||'',true,90)+`<p>${h('Günlük hedef (dakika). Boş gün için 0 gir.')}</p><div class="habit-fields">${days}</div>`);
 if(!v)return;
 const name=v.name.trim();if(!name)throw Error(t('Bir ad gir.'));
 const values=base.map((_,i)=>Number(v['d'+i]));if(!existing&&!values.some(n=>n>0))throw Error(t('En az bir güne hedef gir.'));
 const uid=existing?.id||id();
 await change(state=>{
  let item=state.habits.find(x=>x.id===uid);
  if(!item){item={id:uid,name,plans:[],logs:{}};state.habits.push(item);}

  item.name=name;item.plans=item.plans.filter(p=>p.from!==from).concat({from,days:values}).sort((a,b)=>a.from.localeCompare(b.from));
 });
}
export async function organizerAction(action,uid,value,view,tab){
 const db=await api('organizer');
 switch(action){
 case 'org-check':{
  if(value>today())break;
  await change(d=>{const h=d.habits.find(x=>x.id===uid);if(!h)return;
   const target=targets(h,value);if(!target)return;
   h.beforeCheck??={};
   if((h.logs[value]||0)>=target){h.logs[value]=Math.min(target-1,h.beforeCheck[value]||0);delete h.beforeCheck[value];}
   else {h.beforeCheck[value]=h.logs[value]||0;h.logs[value]=target;}
  });break;
 }
 case 'org-group':{
  const deck=db.decks.find(d=>d.id===uid);if(!deck)break;
  const options=[...new Set(db.decks.map(d=>d.group).filter(Boolean))].map(n=>`<option value="${esc(n)}"></option>`).join('');
  const form=await modal('Deste grubu',`<label class="org-field">${h('Grup adı (isteğe bağlı)')}<input class="dialog-text" name="group" list="group-names" maxlength="80" value="${esc(deck.group||'')}"></label><datalist id="group-names">${options}</datalist>`);
  if(form)await change(d=>{const target=d.decks.find(x=>x.id===uid);if(target)target.group=form.group.trim();});break;
 }
 case 'org-delete-card':{
  const card=db.cards.find(c=>c.id===uid);
  if(card&&await modal('Kartı sil',`<p>${esc(card.front)}</p>`,'Sil'))await change(d=>{d.cards=d.cards.filter(c=>c.id!==uid);});
  break;
 }
 case 'org-add-card':await composeCard({deck:uid});break;
 case 'org-deck-new':{
  const form=await modal('Yeni deste',input('name','Deste adı','',true,80));
  if(form)await change(d=>{selectedDeck=newDeck(d,form.name,id())});session=null;break;
 }
 case 'org-delete-deck':{
  const deck=db.decks.find(item=>item.id===uid);
  if(!deck)break;
  const cards=new Set(cardsFor(db,uid).map(card=>card.id));
  const message=t('“{0}” destesi ve içindeki {1} kart silinecek.',deck.name,cards.size);
  if(!await modal('Desteyi sil',`<p>${esc(message)}</p>`,'Sil'))break;
  await change(data=>{
   if(cardsFor(data,uid).some(card=>!cards.has(card.id)))throw Error(t('Deste değişti. Tekrar dene.'));
   data.cards=data.cards.filter(card=>card.deck!==uid);
   data.decks=data.decks.filter(item=>item.id!==uid);
  });
  if(lastDeck===uid)lastDeck='';
  selectedDeck='';session=null;break;
 }
 case 'org-deck':selectedDeck=uid;session=null;break;
 case 'org-decks':selectedDeck='';session=null;break;
 case 'org-start':{
  const dueOnly=value==='due'||value==='quick';
  let list=cardsFor(db,uid).map(card=>{
   const back=progressFor(card,true);
   let reverse=!!card.answer&&(dueOnly&&dueTime(card)>Date.now()?true:dueOnly&&dueTime(back)>Date.now()?false:back.reviews<card.reviews);
   if(value==='hard')reverse=!!card.answer&&difficulty(back)>difficulty(card);
   return {id:card.id,reverse,lapses:difficulty(progressFor(card,reverse)),due:dueTime(progressFor(card,reverse))};
  }).filter(x=>value==='hard'?x.lapses>0:(value==='all'||value==='loop')||x.due<=Date.now()).sort((a,b)=>a.due-b.due);
  if(value==='quick')list=list.slice(0,5);
  if(list.length)session={loop:value==='loop',pool:list,ids:list.map(x=>x.id),directions:list.map(x=>x.reverse),index:0,reveal:false};break;
 }
 case 'org-reveal':if(session){session.typed=view.querySelector('#recall-input')?.value||'';session.reveal=true;}break;
 case 'org-anki':{
  const field=v=>'"'+String(v||'').replaceAll('"','""').replace(/[\r\n\t]+/g,' ')+'"';
  const lines=cardsFor(db,uid).map(c=>[c.front,c.answer||c.note||[c.left,c.front,c.right].join(''),c.book,c.unit].map(field).join('\t'));
  const url=URL.createObjectURL(new Blob([['#separator:Tab','#html:false','#columns:Front\tAnswer\tBook\tLocation',...lines].join('\n')],{type:'text/plain;charset=utf-8'}));
  const a=document.createElement('a');a.href=url;a.download='PaginaNoctis-Anki.tsv';a.click();setTimeout(()=>URL.revokeObjectURL(url),3000);break;
 }
 case 'org-grade':{
  if(sessionBusy||!session?.reveal||session.ids[session.index]!==uid)return;
  sessionBusy=true;
  try{
   const day=today(),round=session,index=round.index,reverse=round.directions[index];
   let undo;
   await change(d=>{
    const card=d.cards.find(x=>x.id===uid);
    if(!card)throw Error(t('Kart daha sonra değiştirildi.'));
    const hadReverse=!!card.reverse;
    const c=reverse?(card.reverse??={level:0,reviews:0,due:today()}):card;
    undo={id:uid,reverse,hadReverse,before:scheduleSnapshot(c),index,typed:round.typed};
    if(dueTime(c)<=Date.now()){
     d.dueReviews??={};d.dueReviews[day]??={};
     if(!d.dueReviews[day][uid]){d.dueReviews[day][uid]=true;undo.awardDay=day;}
    }
    if(c.last!==day||!Number.isFinite(c.baseline))c.baseline=c.level;
    c.level=Math.max(0,Math.min(5,c.level+({bad:-1,ok:0,good:1,perfect:2}[value]||0)));
    Object.assign(c,nextReview(c,value));c.last=day;c.reviews++;undo.after=scheduleSnapshot(c);
   });
   rankActivity();
   if(session===round){
    const gap=undo.after.gapCards;
    if(gap){undo.insert=Math.min(round.ids.length,index+1+gap);round.ids.splice(undo.insert,0,uid);round.directions.splice(undo.insert,0,reverse);}
    if(round.loop&&index+1>=round.ids.length){
     round.ids=round.pool.map(x=>x.id);round.directions=round.pool.map(x=>x.reverse);round.index=0;round.undo=null;round.reveal=false;round.typed='';break;
    }
    session.undo=preferences().advanced?undo:null;session.index++;if(session.index>256){session.ids.splice(0,session.index-1);session.directions.splice(0,session.index-1);if(session.undo){if(session.undo.insert!=null)session.undo.insert-=session.index-1;session.undo.index=0;}session.index=1;}session.reveal=false;session.typed='';}
  }finally{sessionBusy=false}
  break;
 }
 case 'org-undo':{
  const round=session,undo=round?.undo;
  if(sessionBusy||!preferences().advanced||!undo||undo.id!==uid||round.index!==undo.index+1)return;
  sessionBusy=true;
  try{
   await change(d=>{
    const card=d.cards.find(x=>x.id===uid),side=undo.reverse?card?.reverse:card;
    if(!side||JSON.stringify(scheduleSnapshot(side))!==JSON.stringify(undo.after))throw Error(t('Kart daha sonra değiştirildi.'));
    if(undo.awardDay&&d.dueReviews?.[undo.awardDay])delete d.dueReviews[undo.awardDay][uid];
    for(const key of scheduleFields){
     if(Object.hasOwn(undo.before,key))side[key]=undo.before[key];else delete side[key];
    }
    if(undo.reverse&&!undo.hadReverse){
     for(const key of scheduleFields)delete side[key];
     if(!Object.keys(side).length)delete card.reverse;
    }
   });
   rankActivity();
   if(session===round){if(undo.insert!=null){round.ids.splice(undo.insert,1);round.directions.splice(undo.insert,1);}round.index=undo.index;round.typed=undo.typed;round.reveal=true;round.undo=null;}
  }finally{sessionBusy=false;}
  break;
 }
 case 'org-edit-card':{
  const c=db.cards.find(x=>x.id===uid);
  const v=await modal('Düzenle',`<blockquote class="dialog-quote">${esc(c.front)}</blockquote><label>${h('Anlam veya cevap (isteğe bağlı)')}<textarea class="dialog-text" rows="3" maxlength="8000" name="answer">${esc(c.answer)}</textarea></label>`);
  if(v)await change(d=>{d.cards.find(x=>x.id===uid).answer=v.answer.trim()});break;
 }
 case 'org-day-add':await addToDay(value);break;
 case 'org-habit-new':await habitEditor(db);break;
 case 'org-habit-edit':await habitEditor(db,db.habits.find(x=>x.id===uid),value);break;
 case 'org-period':habitPeriod=value;break;
 case 'org-week':week=value==='0'?monday(today()):plusDays(week,Number(value));break;
 case 'org-log':{
  const item=db.habits.find(x=>x.id===uid);if(value>today())return;
  const v=await modal(item.name,`<p>${esc(fmt(value,{dateStyle:'full'}))} · ${h('Hedef')} ${esc(minutes(targets(item,value)))}</p><label class="org-field">${h('Tamamlanan toplam dakika')}<input type="number" name="total" class="dialog-text" min="0" max="1440" required step="1" value="${item.logs[value]||0}"></label>`);
  if(v)await change(d=>{d.habits.find(x=>x.id===uid).logs[value]=Number(v.total)});break;
 }
 }
 await renderOrganizer(view,tab);
}
