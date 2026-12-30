import {supportsLatin} from './latin-ocr.mjs';
import {liveCaptions} from './live-captions.mjs';
import {comfort,updateComfort,updateSubtitleSettings,api,escapeHtml as esc,modal,toast,preferences,icon} from './app.mjs';
import {composeCard} from './organizer.mjs';
import {languages,t,getLocale} from './i18n.mjs';
import {captionOCR,subtitleFrame,readSubtitle,sentences} from './subtitle-ocr.mjs';
const h=s=>esc(t(s));
const button=(id,label,symbol='',style='ghost')=>`<button type="button" class="action ${style}" data-sub="${id}">${symbol?icon(symbol):''}${h(label)}</button>`;
const delay=ms=>new Promise(r=>setTimeout(r,ms));
const locales='en tr de es fr it pt ru ja ko zh-CN zh-TW ar hi nl pl uk id vi th fa sv el ro cs hu da fi no he bn ur ta ms az la'.split(' ');
function choices(selected,auto=false){
 const names=new Intl.DisplayNames([getLocale()],{type:'language'});
 return locales.map(id=>`<option value="${id}" ${id===selected?'selected':''}>${esc(names.of(id))}</option>`).join('')+(auto?`<option value="auto" ${selected==='auto'?'selected':''}>${h('Diğer (otomatik algıla)')}</option>`:'');
}
const original=id=>id==='auto'||languages.some(([code])=>code===id);
let dispose;
export function leaveSubtitles(){dispose?.();dispose=null;}
export function openSubtitles(view){
 leaveSubtitles();
 view.innerHTML=`<section class="subtitle-panel"><div class="page-title"><h1>${h('Altyazı yakala')}</h1></div>
 <div class="capture-controls">
 <div class="org-tools">${button('choose','Altyazı alanını seç','scan-line','primary')}${button('stop','Durdur','square')}
 <span role="status" id="sub-state"></span></div>
 <small class="muted">${l('privacy')}</small>
 <div class="org-tools"><label>${h('Kaynak dil')} <select id="sub-source">${choices(comfort.source,true)}</select></label>
 <label>${h('Hedef dil')} <select id="sub-target">${choices(comfort.target||preferences().translationTarget||'tr')}</select></label>
 <label>${h('Geçmiş süresi')} <select id="sub-life">${[[0,'Süresiz'],[5,'5 min'],[10,'10 min'],[60,'1 h'],[600,'10 h'],[-1,'Özel dakika']].map(([n,k])=>`<option value="${n}">${h(k)}</option>`).join('')}</select></label><input type="number" min="1" max="5256000" id="sub-min" hidden aria-label="Minutes"><button class="action" id="sub-apply" hidden>${h('Kaydet')}</button>
</div>
 <div class="org-tools"><label>${h('Yazı tanıma')} <select id="sub-mode">${[['auto','Otomatik'],['light','Açık renkli yazı'],['dark','Koyu renkli yazı']].map(([id,k])=>`<option value="${id}">${h(k)}</option>`).join('')}</select></label>
 <label><input id="sub-pos" type="checkbox" checked> ${h('Çeviriyi altyazının üstüne yerleştir')}</label></div>
 <small class="muted">${l('hint')}</small>
 <section class="ocr-tools" id="improve-ocr" hidden>
 <strong>${l('improve')}</strong>
 <small>PaddleOCR Mobile · 8 MB · ${l('local')}</small>
 <div class="org-tools"><button class="action primary" data-ocr="download">${l('download')}</button>
 <button class="action primary" data-ocr="enable" hidden>${l('enable')}</button>
 <button class="action" data-ocr="disable" hidden>${l('disable')}</button>
 <button class="action" data-ocr="delete" hidden>${l('remove')}</button>
 <small id="ocr-status" role="status"></small></div></section>
 <section class="caption-style"><strong>${h('Çeviri penceresi')}</strong><label>${h('Yazı boyutu')} <input type="range" min="14" max="42" id="sub-size"><output></output></label><label>${h('Arka plan şeffaflığı')} <input type="range" min="0" max="100" id="sub-alpha"><output></output></label><div class="caption-sample"><span>${h('Çeviri önizlemesi')}</span></div></section></div>
 <h2>${h('Cümle geçmişi')}</h2><div id="sub-history"></div>${button('more','Daha fazla göster')}</section>`;
 const ui=view.querySelector('.subtitle-panel'),query=s=>ui.querySelector(s),state=query('#sub-state'),history=query('#sub-history');
 const choose=query('[data-sub=choose]'),stopBtn=query('[data-sub=stop]'),more=query('[data-sub=more]'),target=query('#sub-target'),mode=query('#sub-mode');
 const bridge=window.subtitleCapture,rows=new Map(),source=query('#sub-source');
 source.onchange=target.onchange=()=>{updateComfort({source:source.value,target:target.value});renderAI();};
 const extended=row=>bridge?.history&&(!original(row.target)||!original(row.source||'auto'));
 const saveRow=(j,text)=>{
  const row={text,target:j.target,source:j.source};
  return extended(row)?bridge.history({op:'add',row}):api('captions',row);
 };
 const saveAnswer=row=>extended(row)?bridge.history({op:'update',row}):api('captions?translation=1',row);
 const size=query('#sub-size'),alpha=query('#sub-alpha'),sample=query('.caption-sample span');
 const prefs=preferences();mode.value=prefs.captionMode||'auto';size.value=prefs.captionFont||22;alpha.value=prefs.captionTransparency??0;
 const appearance=()=>({font:Number(size.value),transparency:Number(alpha.value)});
 function preview(live){
  size.nextElementSibling.value=size.value+' px';alpha.nextElementSibling.value=alpha.value+'%';
  sample.style.fontSize=size.value+'px';sample.style.backgroundColor='rgba(25,33,41,'+(1-alpha.value/100)+')';
  if(live)bridge?.style(appearance());
 }
 function persistStyle(){updateSubtitleSettings({captionFont:+size.value,captionTransparency:+alpha.value,captionMode:mode.value});}
 for(const input of [size,alpha]){input.oninput=()=>preview(true);input.onchange=persistStyle;}
 mode.onchange=persistStyle;preview(false);
 let job=null,before=0,dead=false,loading=false;
 let ai={installed:false,enabled:false},changing=false;
 const panel=query('#improve-ocr'),aiStatus=query('#ocr-status');
 function renderAI(){
  panel.hidden=!bridge?.improve;
  for(const b of panel.querySelectorAll('button')){
   const op=b.dataset.ocr;
   b.hidden=op==='download'?ai.installed:op==='enable'?(!ai.installed||ai.enabled):op==='disable'?!ai.enabled:!ai.installed;
   b.disabled=changing;
  }
  aiStatus.textContent=changing?l('working'):!ai.enabled?l('standard'):!supportsLatin(source.value)?l('standard')+' · '+l('unsupported'):'PaddleOCR · '+l('on');
 }
 async function changeAI(op){
  if(changing||!bridge?.improve)return;
  changing=true;renderAI();
  try{
   ai=await bridge.improve(op);
   if(dead)return;
   if(job?.video&&op!=='status'&&op!=='download'){
    stop(l('restart'));
   }
  }catch(e){if(!dead)toast(e.message);}
  finally{changing=false;renderAI();}
 }
 for(const b of panel.querySelectorAll('button'))b.onclick=()=>changeAI(b.dataset.ocr);
 const aiReady=changeAI('status');
 const life=query('#sub-life'),mins=query('#sub-min'),apply=query('#sub-apply');
 let ttl=0;
 function prune(){if(!ttl)return;for(const [key,el] of rows){if(Number(el.dataset.time)+ttl*60000<=Date.now()){el.remove();rows.delete(key);}}}
 const clock=setInterval(prune,2000);
 function controls(){mins.hidden=apply.hidden=life.value!=='-1';}
 const retention=api('captions?retention').then(n=>{ttl=n;bridge?.history?.({op:'life',minutes:n}).catch(e=>toast(e.message));life.value=[0,5,10,60,600].includes(n)?String(n):'-1';mins.value=n||30;controls();prune();}).catch(e=>toast(e.message));
 async function persist(n){try{ttl=await api('captions?retention',{minutes:n});await bridge?.history?.({op:'life',minutes:ttl});prune();before=0;}catch(e){toast(e.message);}}
 life.onchange=()=>{controls();if(life.value!=='-1')persist(Number(life.value));};
 apply.onclick=()=>{if(mins.value&&mins.reportValidity())persist(Number(mins.value));};
 const setStatus=text=>{state.textContent=text;};
 function stop(message=''){
  const old=job;job=null;
  if(old){
   old.live?.stop();
   old.stream?.getTracks().forEach(tr=>tr.stop());
   old.worker?.terminate();
   if(old.video){old.video.pause();old.video.srcObject=null;}
   bridge?.end();
  }
  choose.disabled=!bridge;stopBtn.hidden=true;source.disabled=target.disabled=false;setStatus(message);
 }
 const unsubscribe=bridge?.onStop(()=>stop());
 dispose=()=>{clearInterval(clock);dead=true;stop();unsubscribe?.();};
 stop();more.hidden=true;
 if(!bridge)setStatus(t('Bu araç masaüstü uygulamasında kullanılabilir.'));
 function addRow(row,first,pending=false){
  const key=JSON.stringify([row.time,row.text,row.target]);
  if(rows.has(key))return rows.get(key);
  const el=document.createElement('article');el.dataset.time=row.time;el.className='sub-line';rows.set(key,el);
  el.innerHTML=`<div><time>${esc(new Intl.DateTimeFormat(getLocale(),{dateStyle:'short',timeStyle:'short'}).format(row.time))}</time>
   <div class="sub-source"></div><p class="sub-answer"></p></div><div class="sub-row-actions">${button('send','Tekrara gönder','layers')}${row.translation?'':button('retry','Çevir')}</div>`;
  for(const item of new Intl.Segmenter(row.source==='auto'?undefined:row.source,{granularity:'word'}).segment(row.text)){
   if(!item.isWordLike){el.querySelector('.sub-source').append(item.segment);continue;}
   const b=document.createElement('button');b.type='button';b.className='sub-word';b.dataset.sub='word';b.textContent=item.segment;b.title=t('Kelimeyi çevir');el.querySelector('.sub-source').append(b);
  }
  el.querySelector('.sub-answer').textContent=row.translation||t(pending?'Aranıyor…':'Çeviri şu anda kullanılamıyor.');
  const retry=el.querySelector('[data-sub=retry]');if(retry)retry.hidden=pending;
  el.updateAnswer=value=>{row.translation=value;el.querySelector('.sub-answer').textContent=value||t('Çeviri şu anda kullanılamıyor.');if(retry)retry.hidden=!!value;};
  el.onclick=async event=>{
   const b=event.target.closest('[data-sub]');if(!b)return;
   try{
    if(b.dataset.sub==='send')await composeCard({front:row.text,answer:row.translation,origin:'caption'});
    if(b.dataset.sub==='word'){
     const word=b.textContent;let answer='';
     try{b.disabled=true;answer=await translate(word,row.target,row.source);}finally{b.disabled=false;}
     if(!dead)await composeCard({front:word,answer,origin:'caption'});
    }
    if(b.dataset.sub==='retry'){b.disabled=true;try{const value=await translate(row.text,row.target,row.source);await saveAnswer({...row,translation:value});el.updateAnswer(value);}finally{b.disabled=false;}}
   }catch(e){toast(e.message);}
  };
  if(first)history.prepend(el);else history.append(el);return el;
 }
 async function loadMore(){
  if(loading)return;loading=true;more.disabled=true;
  try{const data=await api('captions'+(before?'?before='+before:''));if(dead)return;
   await retention;
   const extra=await bridge?.history?.({op:'list',before})||[];
   if(dead)return;
   const end=Math.max(data.before||0,extra.length>50?extra[49].time:0);
   for(const row of data.rows.concat(extra).sort((a,b)=>b.time-a.time))if(row.time>=end)addRow(row,false);
   before=end;more.hidden=!before;
  }finally{loading=false;more.disabled=false;}
 }
 more.onclick=()=>loadMore().catch(e=>toast(e.message));loadMore().catch(e=>toast(e.message));
 stopBtn.onclick=()=>stop(t('Yakalama durdu.'));
 function alive(j){return !dead&&job===j;}
 async function translate(word,target,source){
  return bridge.translate(word,target,source);
 }
 async function listen(j,crop){
  const canvas=document.createElement('canvas'),thumb=document.createElement('canvas');thumb.width=96;thumb.height=26;
  const ctx=thumb.getContext('2d',{willReadFrequently:true});
  let previousMode,previous=null;
  j.live=liveCaptions({
   show:text=>{if(alive(j))bridge.text(text);},
   cancel:()=>bridge.cancel(),
   translate:text=>bridge.translate(text,j.target,j.source,true),
   async record(text,answer){
    const row=await saveRow(j,text);
    const el=dead?null:addRow(row,true,true);
    const translation=await answer;
    el?.updateAnswer(translation);
    if(translation)await saveAnswer({...row,translation});
   },
   error:e=>{if(alive(j))setStatus(e.message);}
  });
  while(alive(j)){
   if(!subtitleFrame(j.video,crop,canvas)){await delay(400);continue;}
   ctx.drawImage(canvas,0,0,96,26);const data=ctx.getImageData(0,0,96,26).data;
   let changed=0;if(previous)for(let i=0;i<data.length;i+=4)changed+=Math.abs(previous[i]-data[i])>14?1:0;
   if(!previous||changed>3||previousMode!==mode.value||(j.worker.retryAt&&Date.now()>=j.worker.retryAt)){
    previous=data;previousMode=mode.value;
    let text;
    try{
     text=await readSubtitle(j.worker,canvas,mode.value,()=>alive(j));
     j.errors=0;
    }catch(error){
     if(!alive(j))return;
     if(++j.errors>2)throw error;
     j.live.push([]);
     setStatus(t('Yazı tanıma hazırlanıyor…'));
     await j.worker.terminate();
     await delay(400*j.errors);
     if(!alive(j))return;
     const replacement=await captionOCR(j.source,j.improved);
     if(!alive(j)){await replacement.terminate();return;}
     j.worker=replacement;previous=null;continue;
    }
    if(!alive(j))return;
    if(text===null){previous=null;await delay(160);continue;}
    if(!j.improved)setStatus(l('standard'));
    if(j.improved){
     const reason=j.worker.reason;
     setStatus(j.worker.usedAI?'PaddleOCR':reason==='empty'?t('Altyazı bekleniyor…'):l('standard')+' · '+l(reason));
    }
    j.live.push(sentences(text,j.source));
   }
   await delay(170);
  }
 }
 async function start(){
  if(job||!bridge)return;
  const j={errors:0,target:target.value,source:source.value};job=j;
  choose.disabled=source.disabled=target.disabled=true;stopBtn.hidden=false;
  try{
   await aiReady;if(!alive(j))return;j.improved=ai.enabled&&supportsLatin(j.source);
   const choices=await bridge.sources();if(!alive(j))return;
   if(!choices.length)throw Error(t('Paylaşılabilecek pencere bulunamadı.'));
   const pick=await modal('Pencere seç',`<label class="org-field">${h('Pencere veya ekran')}<select name="source">${choices.map(s=>`<option value="${esc(s.id)}">${esc(s.name)}</option>`).join('')}</select></label>`,'Altyazı alanını seç');
   if(!alive(j))return;if(!pick){stop();return;}
   await bridge.arm(pick.source);if(!alive(j))return;
   const stream=await navigator.mediaDevices.getDisplayMedia({audio:false,video:{frameRate:{ideal:3,max:5}}});
   if(!alive(j)){stream.getTracks().forEach(t=>t.stop());return;}
   j.stream=stream;stream.getVideoTracks()[0].onended=()=>{if(alive(j))stop(t('Yakalama durdu.'));};
   const video=document.createElement('video');j.video=video;video.muted=true;video.srcObject=stream;await video.play();
   if(!alive(j))return;
   const crop=await chooseRegion(video);if(!alive(j))return;if(!crop){stop();return;}
   setStatus(t('Yazı tanıma hazırlanıyor…'));
   const worker=await captionOCR(j.source,j.improved);
   if(!alive(j)){await worker.terminate();return;}
   j.worker=worker;
   await bridge.overlay({style:appearance(),above:query('#sub-pos').checked?crop.y:undefined,title:t('Altyazı yakala'),stop:t('Durdur'),wait:t('Altyazı bekleniyor…')});
   if(!alive(j))return;
   setStatus(j.improved?'PaddleOCR':l('standard'));
   await listen(j,crop);
  }catch(e){if(alive(j))stop(e.message||t('İşlem tamamlanamadı.'));}
 }
 choose.onclick=()=>start();
}
async function chooseRegion(video){
 const pending=modal('Altyazı alanını seç',`<p>${esc(t('Altyazının göründüğü satırları çerçeveye al.'))}</p><div class="sub-crop"><canvas></canvas><i></i></div>`,'Başlat');
 const box=document.querySelector('.sub-crop'),canvas=box.querySelector('canvas'),rect=box.querySelector('i');
 canvas.width=video.videoWidth;canvas.height=video.videoHeight;canvas.getContext('2d').drawImage(video,0,0);
 let region={x:.06,y:.72,w:.88,h:.24},start=null,pointer;
 const paint=()=>Object.assign(rect.style,{left:region.x*100+'%',top:region.y*100+'%',width:region.w*100+'%',height:region.h*100+'%'});
 function point(e){const r=box.getBoundingClientRect();return [Math.max(0,Math.min(1,(e.clientX-r.left)/r.width)),Math.max(0,Math.min(1,(e.clientY-r.top)/r.height))];}
 box.onpointerdown=e=>{if(e.button!==0)return;pointer=e.pointerId;start=point(e);box.setPointerCapture(pointer);};
 box.onpointermove=e=>{if(!start||e.pointerId!==pointer)return;const [x,y]=point(e);region={x:Math.min(start[0],x),y:Math.min(start[1],y),w:Math.abs(start[0]-x),h:Math.abs(start[1]-y)};paint();};
 box.onpointerup=e=>{box.onpointermove(e);start=null;};paint();
 if(!await pending)return null;if(region.w*canvas.width<30||region.h*canvas.height<8)throw Error(t('Daha geniş bir altyazı alanı seç.'));return region;
}

const copy={
 improve:['Altyazı algılamayı iyileştir','Untertitelerkennung verbessern','Improve subtitle detection','Subtitulos melius agnosce','Mejorar detección de subtítulos','Улучшить распознавание субтитров'],
 local:['Latin harfleri için çevrimdışı. Yalnızca altyazı alanını okur. Çeviri internet kullanır.','Offline für lateinische Schrift. Nur der Untertitelbereich wird gelesen. Übersetzung benötigt Internet.','Offline for Latin scripts. Only the subtitle region is read. Translation uses the internet.','Litterae Latinae sine interreti. Solum subtituli leguntur. Interpretatio interrete requirit.','OCR local para el alfabeto latino. Solo se lee la zona de subtítulos. La traducción usa internet.','Латиница, офлайн. Только область субтитров. Для перевода нужен интернет.'],
 download:['İndir','Herunterladen','Download','Depone','Descargar','Скачать'],
 enable:['Etkinleştir','Aktivieren','Enable','Activa','Activar','Включить'],
 disable:['Devre dışı bırak','Deaktivieren','Disable','Inactiva','Desactivar','Отключить'],
 remove:['Modeli sil','Modell löschen','Delete model','Exemplar dele','Eliminar modelo','Удалить модель'],
 working:['İşleniyor…','In Arbeit…','Working…','Exspecta…','Procesando…','Обработка…'],
 standard:['Standart OCR','Standard-OCR','Standard OCR','OCR ordinarium','OCR estándar','Обычный OCR'],
 on:['Etkin','Aktiv','Enabled','Activum','Activo','Включено'],
 restart:['Ayar değişti. Yakalamayı yeniden başlat.','Einstellung geändert. Aufnahme neu starten.','Setting changed. Start capture again.','Iterum incipe.','Reinicia la captura.','Перезапустите захват.'],
 unsupported:['Bu dil Latin alfabesi kullanmıyor veya modelde yok','Sprache nicht unterstützt','Language outside this model','Lingua non sustentatur','Idioma no compatible','Язык не поддерживается'],
 retry:['PaddleOCR yeniden denenecek','PaddleOCR versucht es erneut','Retrying PaddleOCR','PaddleOCR iterum conabitur','Reintentando PaddleOCR','Повтор PaddleOCR'],
 uncertain:['PaddleOCR sonucu belirsiz','PaddleOCR unsicher','Low PaddleOCR confidence','PaddleOCR incertum','Baja confianza de PaddleOCR','Низкая уверенность PaddleOCR'],
 hint:['Otomatik mod Latin harfleriyle başlar. Diğer yazılar için kaynak dili seç.','Automatik beginnt mit lateinischer Schrift. Sonst Sprache wählen.','Auto starts with Latin letters. Select the source language for other scripts.','Modus automaticus litteris Latinis incipit.','Automático empieza con letras latinas. Elige el idioma para otros alfabetos.','Автоматический режим начинает с латиницы. Для других алфавитов выбери язык.'],
 privacy:['Seçtiğin alan bilgisayarında okunur. OCR hata yapabilir. Çeviri için algılanan metin Google Translate’e, gerekirse MyMemory’ye gönderilir.','Untertiteltext wird zur Übersetzung an Google Translate und ggf. MyMemory gesendet.','The selected area is read locally. OCR may make mistakes. Detected text is sent to Google Translate and, if needed, MyMemory.','Subtituli ad Google Translate et, si necesse, ad MyMemory mittuntur.','El texto se envía a Google Translate y, si es necesario, a MyMemory.','Текст отправляется в Google Translate и при необходимости в MyMemory.'],
};
function l(id){return copy[id][languages.findIndex(([code])=>code===getLocale())]||copy[id][2];}
