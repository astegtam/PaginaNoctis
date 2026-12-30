import {armFocusSound,ringFocusBell} from './focus-sound.mjs';
import {api,escapeHtml as esc,modal,toast} from './app.mjs';
import {getLocale,t} from './i18n.mjs';
import {advance,completedHabits,dateKey,focusTimeline,fromKey,monday,minute,reportPeriods} from './focus-model.mjs';

const h=key=>esc(t(key));
const duration=ms=>t('{0} sa {1} dk',Math.floor(ms/3600000),Math.floor(ms/minute)%60);
const dateLabel=(date,options)=>new Intl.DateTimeFormat(getLocale(),options).format(date);
const clockLabel=ms=>{
 const seconds=Math.max(0,Math.ceil(ms/1000));
 return [Math.floor(seconds/60),seconds%60].map(n=>String(n).padStart(2,'0')).join(':');
};
const button=(text,action,style='ghost')=>`<button type="button" class="action ${style}" data-focus="${action}">${h(text)}</button>`;

let writes=Promise.resolve(), running=null, timerInterval, panel, habits=[], data, report=false;
let mode='pomodoro', phase='work', selected='', work=1500, rest=300, elapsed=0, anchor=dateKey(new Date()), filter='week';
let timerReady=false, desktopKey='';
const focusWindow=window.focusDesktop;
const tasks=()=>Object.values(data?.tasks||{}).sort((a,b)=>a.created-b.created);
const selectedTask=()=>tasks().find(task=>task.id===selected)||habits.find(habit=>habit.id===selected);
const canAdjust=()=>mode==='pomodoro'&&!running&&!elapsed;
const bounds={work:10800,rest:3600};
export const focusBusy=()=>Boolean(running);
export function pendingFocus(){return writes;}
export function newFocusSegment(source,task='',label='',start=Date.now()){
 return {id:crypto.randomUUID(),source,task,label,start};
}
export function recordFocus(segment,end){
 if(end<=segment.start)return Promise.resolve();
 return saveFocus({session:{...segment,end}});
}
function saveFocus(patch){
 const operation=writes.then(()=>api('focus',patch,{keepalive:true}));
 writes=operation.catch(e=>toast(e.message));
 return operation;
}
export async function focusData(){await pendingFocus();return api('focus');}

async function refresh(){
 const view=panel;
 const next=await focusData();
 if(view!==panel||!view?.isConnected)return;
 data=next;
 if(!timerReady){work=data.durations?.work||work;rest=data.durations?.rest||rest;timerReady=true;}
 if(selected&&!selectedTask()&&!running&&!elapsed)selected='';
 render();
}
function totalAt(now=Date.now()){
 return elapsed+(running?Math.max(0,now-running.start):0);
}
function limit(){return (phase==='work'?work:rest)*1000;}
function recordTimer(now){
 if(running?.source==='timer')return recordFocus(running,Math.min(now,mode==='pomodoro'?running.start+limit()-elapsed:now));
}
export function flushFocus(){if(running)recordTimer(Date.now())?.catch(()=>{});return writes;}
function pause(now=Date.now()){
 const segment=running;
 if(!segment)return;
 recordTimer(now)?.catch(()=>{});
 elapsed=mode==='pomodoro'?Math.min(limit(),totalAt(now)):totalAt(now);
 running=null;clearInterval(timerInterval);
 document.dispatchEvent(new Event('focus-idle'));
}
function tick(){
 if(!running)return;
 const now=Date.now();
 if(mode==='pomodoro'&&totalAt(now)>=limit()){
  pause(now);phase=phase==='work'?'rest':'work';elapsed=0;
  ringFocusBell();render();paintFocusStatus();
  refresh().catch(e=>toast(e.message));
  return;
 }
 if(now-running.checkpoint>=15000){running.checkpoint=now;recordTimer(now)?.catch(()=>{});}
 updateClock();
}
function clockState(){
 const passed=totalAt(),remaining=mode==='pomodoro'?limit()-passed:passed;
 return {text:clockLabel(remaining),progress:Math.min(1,mode==='pomodoro'?passed/limit():passed%(60*minute)/(60*minute)),
  status:running?'running':elapsed?'paused':'idle',phase:t(phase==='rest'?'Mola':'Odak'),
  command:t(running?'Sayacı duraklat':'Sayacı başlat'),restore:t('Ana pencereye dön'),close:t('Kapat'),
  warmth:+document.documentElement.dataset.warmth,motion:!!document.documentElement.dataset.motion,palette:document.documentElement.dataset.palette,theme:document.documentElement.dataset.theme||'classic'};
}
export function paintFocusStatus(){
 const state=clockState(),footer=document.querySelector('.focus-footer');
 if(footer){
  footer.hidden=state.status==='idle';
  footer.querySelector('output').value=state.text;footer.querySelector('progress').value=state.progress;
 }
 const key=[state.text,state.status,state.phase,state.theme,state.command,state.motion,state.palette,state.warmth].join('|');
 if(focusWindow&&key!==desktopKey){desktopKey=key;focusWindow.update(state);}
}
function updateClock(){
 paintFocusStatus();
 const display=panel?.isConnected&&panel.querySelector('.focus-clock output');
 if(!display)return;
 const {text,progress}=clockState();
 if(display.childElementCount){
  const [minutes,seconds]=text.split(':');
  const numbers=[[minutes,'minutes'],[seconds,'seconds']];
  for(const [value,name] of numbers){
   const digit=display.querySelector('[data-dial='+name+']');
   digit.textContent=value;digit.setAttribute('aria-valuenow',Number(value));
  }
 }else display.textContent=text;
 display.parentElement.style.setProperty('--sweep',progress);
}
function start(){
 armFocusSound();
 const task=selectedTask();
 running=newFocusSegment(phase==='rest'?'break':'timer',task?.id,task?.name);
 running.checkpoint=running.start;
 timerInterval=setInterval(tick,250);
 render();paintFocusStatus();
}
async function toggleFocus(){
 if(running){pause();render();paintFocusStatus();await refresh();}
 else start();
}
focusWindow?.onToggle(()=>{armFocusSound();toggleFocus().catch(e=>toast(e.message));});

function setDuration(which,value){
 const seconds=Math.max(1,Math.min(bounds[which],value));
 if(which==='work')work=seconds;else rest=seconds;
 updateClock();
}
function storeDurations(){return saveFocus({durations:{work,rest}});}
function attachDial(root){
 let drag;
 const digit=target=>target.closest('[data-dial]');
 root.onpointerdown=event=>{
  const part=digit(event.target);
  if(!canAdjust()||!part||event.button!==0)return;
  drag={id:event.pointerId,startY:event.clientY,phase,initial:phase==='work'?work:rest,unit:part.dataset.dial==='minutes'?60:1};
  part.setPointerCapture(event.pointerId);
 };
 root.onpointermove=event=>{
  if(drag?.id!==event.pointerId)return;
  setDuration(drag.phase,drag.initial+Math.round((drag.startY-event.clientY)/9)*drag.unit);
 };
 function finish(event){
  if(drag?.id!==event.pointerId)return;
  const previous=drag;drag=null;
  if((previous.phase==='work'?work:rest)!==previous.initial)storeDurations().catch(()=>{});
 }
 root.onpointerup=finish;root.onlostpointercapture=finish;
 root.onkeydown=event=>{
  const part=digit(event.target);
  if(!canAdjust()||!part||!['ArrowUp','ArrowDown'].includes(event.key))return;
  event.preventDefault();
  const unit=part.dataset.dial==='minutes'?60:1;
  setDuration(phase,(phase==='work'?work:rest)+(event.key==='ArrowUp'?unit:-unit));
  storeDurations().catch(()=>{});
 };
}
function control(name,options,value,disabled=false){
 return `<select data-config="${name}" ${disabled?'disabled':''}>${options.map(([id,label])=>`<option value="${esc(id)}" ${id===value?'selected':''}>${esc(label)}</option>`).join('')}</select>`;
}
function timerView(days){
 const today=dateKey(new Date()),day=days.get(today);
 const locked=Boolean(running||elapsed);
 const dial=canAdjust()?['minutes','seconds'].map((part,i)=>`<span tabindex="0" role="spinbutton" data-dial="${part}" aria-valuemin="0" aria-valuemax="${i===0?bounds[phase]/60:59}" aria-label="${h(i===0?'Dakika':'Saniye')}"></span>`).join('<span aria-hidden="true">:</span>'):'';
 const list=tasks().filter(task=>!task.doneDay||task.doneDay===today);
 const taskOptions=[['',t('Görev seçilmedi')],...tasks().filter(x=>!x.doneDay||x.id===selected).map(x=>[x.id,x.name]),...habits.map(x=>[x.id,x.name])];
 return `<div class="focus-grid"><section class="focus-timer settings-group">
 <div class="focus-mode">${button('Pomodoro','pomodoro',mode==='pomodoro'?'primary':'ghost')}${button('Kronometre','stopwatch',mode==='stopwatch'?'primary':'ghost')}</div>
 <div class="focus-clock">${mode==='pomodoro'?'<div class="focus-phases">'+phaseButton('Odak','work',locked)+phaseButton('Mola','rest',locked)+'</div>':`<span>${h('Kronometre')}</span>`}<output>${dial||'00:00'}</output></div>
 <div class="focus-actions">${button(running?'Sayacı duraklat':'Sayacı başlat','toggle','primary')}${button('Oturumu bitir','end')}${phase==='rest'&&locked?button('Molayı geç','skip'):''}</div>
 <div class="focus-config"><label>${h('Görev')}${control('task',taskOptions,selected,locked)}</label></div></section>
 <aside class="settings-group focus-day"><h2>${h('Bugün')}</h2><strong>${esc(duration(day?.total||0))}</strong>
 <progress aria-label="${h('Günlük ilerleme')}" value="${Math.min(data.goal,(day?.total||0)/minute)}" max="${data.goal}"></progress>
 <p class="muted">${h('Günlük süre hedefi')} · ${data.goal} ${h('dk')}</p>
 <div class="focus-day-log">${(day?.spans||[]).slice(-8).reverse().map(span=>`<div><time>${esc(dateLabel(new Date(span.start),{hour:'2-digit',minute:'2-digit'}))}</time><span>${esc(span.label||t(sourceLabel[span.source]))}</span><b>${esc(duration(span.end-span.start))}</b></div>`).join('')||`<p class="muted">${h('Bugün oturum yok.')}</p>`}</div>
 <div class="focus-task-list">${list.map(task=>`<button type="button" class="focus-task" data-focus="complete" data-task="${esc(task.id)}" aria-pressed="${!!task.doneDay}"><span aria-hidden="true">${task.doneDay?'✓':'○'}</span><span>${esc(task.name)}</span></button>`).join('')}</div>
 ${button('Görev ekle','add-task')}</aside></div>`;
}
function phaseButton(label,value,locked){
 return `<button type="button" data-focus="${value}" aria-pressed="${phase===value}" ${locked?'disabled':''}>${h(label)}</button>`;
}
const sourceLabel={timer:'Odak sayacı',reading:'Okuma',manual:'Elle giriş'};
function barChart(bins,label,format){
 const max=Math.max(1,...bins.map(bin=>bin.value)),average=bins.reduce((sum,bin)=>sum+bin.value,0)/Math.max(1,bins.length);
 return `<section class="settings-group"><h2>${h(label)}</h2><p class="muted">${h('En yüksek')} · ${esc(format(Math.max(0,...bins.map(b=>b.value))))} &nbsp; ${h('Ortalama')} · ${esc(format(average))}</p>
 <div class="focus-bars" aria-label="${h(label)}">${bins.map(bin=>`<div title="${esc(bin.label+' · '+format(bin.value))}"><i style="--height:${bin.value/max*100}%"></i><small>${esc(bin.label)}</small></div>`).join('')}</div></section>`;
}
function reportView(days){
 const now=new Date(),today=dateKey(now),week=dateKey(monday(now));
 const completions=new Map();
 for(const task of tasks())if(task.doneDay)completions.set(task.doneDay,(completions.get(task.doneDay)||0)+1);
 const keys=new Set([...days.keys(),...habits.flatMap(habit=>Object.keys(habit.logs)),...completions.keys()]);
 const completed=key=>completedHabits(habits,key,days.get(key))+(completions.get(key)||0);
 const rows=[...keys].filter(key=>key<=today).sort().map(key=>({key,day:days.get(key),completed:completed(key)}));
 const aggregate=items=>items.reduce((acc,row)=>({time:acc.time+(row.day?.total||0),done:acc.done+row.completed}),{time:0,done:0});
 const metrics=[['Toplam',rows],['Bu hafta',rows.filter(r=>r.key>=week)],['Bugün',rows.filter(r=>r.key===today)]];
 const period=reportPeriods(anchor,filter),start=dateKey(period.start),end=dateKey(period.end);
 const ranged=rows.filter(row=>row.key>=start&&row.key<end);
 let bins=period.bins.map(date=>{
  const key=dateKey(date),group=filter==='year'?rows.filter(row=>row.key.startsWith(key.slice(0,7))):rows.filter(row=>row.key===key);
  return {...aggregate(group),label:dateLabel(date,filter==='year'?{month:'short'}:{day:'numeric',month:filter==='day'?'short':undefined})};
 });
 if(filter==='day'){
  const spans=days.get(anchor)?.spans||[],start=+period.start,end=+period.end;
  bins=Array.from({length:Math.ceil((end-start)/3600000)},(_,i)=>{
   const from=start+i*3600000,to=Math.min(end,from+3600000);
   const time=spans.reduce((sum,span)=>sum+Math.max(0,Math.min(span.end,to)-Math.max(span.start,from)),0);
   return {time,label:dateLabel(new Date(from),{hour:'2-digit',minute:'2-digit'})};
  });
 }
 const taskBins=filter==='day'?period.bins.map(date=>{
  const key=dateKey(date);
  return {value:completed(key),label:dateLabel(date,{day:'numeric',month:'short'})};
 }):bins.map(b=>({...b,value:b.done}));
 const taskTotals=new Map();
 for(const row of ranged)for(const [id,bucket] of row.day?.tasks||[]){
  const previous=taskTotals.get(id);
  taskTotals.set(id,{label:habits.find(h=>h.id===id)?.name||bucket.label||t('Görev seçilmedi'),total:bucket.total+(previous?.total||0)});
 }
 const taskSlices=[...taskTotals.values()].sort((a,b)=>b.total-a.total),sum=aggregate(ranged).time;
 let sweep=0;
 const colors=['var(--bright)','#8eb1be','#ce9e63','#9488bd','#77a788'];
 const taskColor=i=>colors[i%colors.length];
 const stops=taskSlices.map((task,i)=>{const previous=sweep;sweep+=task.total/sum*100;return `${taskColor(i)} ${previous}% ${sweep}%`;});
 const first=new Date(period.start.getFullYear(),period.start.getMonth(),1),monthDays=new Date(first.getFullYear(),first.getMonth()+1,0).getDate();
 const calendar=Array.from({length:monthDays},(_,i)=>{const key=dateKey(advance(first,i));return {key,ms:days.get(key)?.total||0};});
 const targetDays=calendar.filter(row=>row.key<=today),hit=targetDays.filter(row=>row.ms>=data.goal*minute).length;
 const timelineKeys=filter==='year'?Array.from({length:Math.round((period.end-period.start)/86400000)},(_,i)=>dateKey(advance(period.start,i))):period.bins.map(dateKey);
 return `<div class="focus-metrics">${metrics.map(([label,items])=>{const a=aggregate(items);return `<article><span>${h(label)}</span><strong>${esc(duration(a.time))}</strong><small>${h('Biten görev')} · ${a.done}</small></article>`;}).join('')}</div>
 <div class="focus-report-nav">${button('Önceki','previous')}<strong>${esc(dateLabel(period.start,{dateStyle:'medium'}))}</strong>${button('Sonraki','next')}
 <label>${h('Dönem')}${control('filter',[['day',t('Günlük')],['week',t('Haftalık')],['month',t('Aylık')],['year',t('Yıllık')]],filter)}</label>${button('Günlük süre hedefi','goal')}</div>
 <div class="focus-report">
 <section class="settings-group focus-wide"><h2>${h('24 saatlik zaman çizelgesi')}</h2><div class="focus-hours">${[0,4,8,12,16,20,24].map(n=>`<span>${n}:00</span>`).join('')}</div>
 <div class="focus-timeline-scroll" tabindex="0" aria-label="${h('24 saatlik zaman çizelgesi')}">${timelineKeys.map(key=>{const start=+fromKey(key),length=+advance(fromKey(key),1)-start;return `<div class="focus-timeline"><small>${esc(dateLabel(fromKey(key),{day:'numeric',month:'short'}))}</small><div>${(days.get(key)?.spans||[]).map(span=>`<i class="${span.source}" title="${esc((span.label||t(sourceLabel[span.source]))+' · '+duration(span.end-span.start))}" style="left:${(span.start-start)/length*100}%;width:${(span.end-span.start)/length*100}%"></i>`).join('')}</div></div>`;}).join('')}</div></section>
 <section class="settings-group"><h2>${h('Göreve göre dağılım')}</h2><div class="focus-distribution"><div class="focus-donut" style="--distribution:${stops.length?'conic-gradient('+stops.join(',')+')':'var(--raised2)'}"><strong>${esc(duration(sum))}</strong></div><ul>${taskSlices.map((task,i)=>`<li><i style="background:${taskColor(i)}"></i><span>${esc(task.label)}</span><b>${esc(duration(task.total))}</b></li>`).join('')}</ul></div></section>
 <section class="settings-group"><h2>${esc(dateLabel(first,{month:'long',year:'numeric'}))}</h2><p class="muted">${h('Günlük süre hedefi')} · ${data.goal} ${h('dk')} · ${hit}/${targetDays.length} (${targetDays.length?Math.round(hit/targetDays.length*100):0}%)</p><div class="focus-calendar">${Array.from({length:7},(_,i)=>`<small>${esc(dateLabel(advance(monday(first),i),{weekday:'short'}))}</small>`).join('')}${Array.from({length:(first.getDay()+6)%7},()=>'<span></span>').join('')}${calendar.map((day,i)=>`<span class="focus-date" title="${esc(day.key+' · '+duration(day.ms))}" style="--day-progress:${Math.min(1,day.ms/(data.goal*minute))}"><b>${i+1}</b></span>`).join('')}</div></section>
 ${barChart(bins.map(b=>({...b,value:b.time})),'Odak süresi',duration)}
 ${barChart(taskBins,'Biten görev',n=>new Intl.NumberFormat(getLocale(),{maximumFractionDigits:1}).format(n))}
 </div>`;
}
async function addTask(){
 const form=await modal('Görev ekle',`<label class="org-field">${h('Görev')}<input name="name" required autofocus maxlength="90"></label>`);
 const name=form?.name.trim();
 if(!name)return;
 const id=crypto.randomUUID();
 await saveFocus({task:{id,name,created:Date.now(),doneDay:''}});
 if(!running&&!elapsed)selected=id;
 await refresh();
}
async function durations(){
 if(!canAdjust())return;
 const field=(name,label,seconds)=>`<fieldset class="focus-duration"><legend>${h(label)}</legend>
 <label>${h('Dakika')}<input name="${name}Minutes" type="number" required min="0" max="${bounds[name]/60}" value="${Math.floor(seconds/60)}"></label>
 <label>${h('Saniye')}<input name="${name}Seconds" type="number" required min="0" max="59" value="${seconds%60}"></label></fieldset>`;
 const form=await modal('Sayaç ayarları',field('work','Odak',work)+field('rest','Mola',rest));
 if(!form||!canAdjust())return;
 for(const name of ['work','rest'])setDuration(name,Number(form[name+'Minutes'])*60+Number(form[name+'Seconds']));
 await storeDurations();
}
function render(){
 if(!panel?.isConnected||!data)return;
 const days=focusTimeline(data.sessions);
 panel.innerHTML=`<header class="focus-header"><h2>${h('Odak')}</h2><div class="focus-actions">${button('Odak sayacı','timer',!report?'primary':'ghost')}${button('Rapor','report',report?'primary':'ghost')}${!report&&canAdjust()?button('Sayaç ayarları','durations'):''}${focusWindow?button('Küçük pencere','mini'):''}</div></header>${report?reportView(days):timerView(days)}`;
 updateClock();
}
export function mountFocus(element,items){
 panel=element;habits=items;
 element.onclick=async event=>{
  const action=event.target.closest('[data-focus]')?.dataset.focus;
  try{
   switch(action){
    case 'timer':report=false;render();break;
    case 'report':report=true;await refresh();break;
    case 'toggle':await toggleFocus();break;
    case 'work':case 'rest':if(canAdjust()&&phase!==action){
     phase=action;
     for(const b of panel.querySelectorAll('.focus-phases button'))b.setAttribute('aria-pressed',String(b.dataset.focus===action));
     panel.querySelector('[data-dial=minutes]').setAttribute('aria-valuemax',bounds[phase]/60);
     const controls=panel.querySelector('.focus-timer .focus-actions');
     controls.querySelector('[data-focus=skip]')?.remove();

     updateClock();
    }break;
    case 'durations':await durations();break;
    case 'mini':armFocusSound();await focusWindow.open(clockState());break;
    case 'add-task':await addTask();break;
    case 'complete':{
     const task=tasks().find(row=>row.id===event.target.closest('[data-task]').dataset.task);
     if(!task)break;
     await saveFocus({task:{...task,doneDay:task.doneDay?'':dateKey(new Date())}});
     if(!running&&!elapsed&&!task.doneDay&&selected===task.id)selected='';
     await refresh();
     break;
    }
    case 'skip':case 'end':pause();elapsed=0;phase='work';render();paintFocusStatus();await refresh();break;
    case 'pomodoro':case 'stopwatch':if(!running&&!elapsed){mode=action;phase='work';render();}break;
    case 'goal':{
     const form=await modal('Günlük süre hedefi',`<label class="org-field">${h('Hedef (dakika)')}<input required name="goal" type="number" min="1" max="1440" value="${data.goal}"></label>`);
     if(form){const today=dateKey(new Date()),tracked=focusTimeline(data.sessions).get(today)?.tracked||0;
      const priorKey=Object.keys(data.goalHistory||{}).sort().findLast(key=>key<=today);
      const priorGoal=data.goalHistory?.[priorKey]??data.goal;
      const goalDay=tracked>=priorGoal*minute?dateKey(advance(new Date(),1)):today;
      await saveFocus({goal:Number(form.goal),goalDay});document.dispatchEvent(new Event('focus-idle'));await refresh();}
     break;
    }
    case 'previous':case 'next':anchor=reportPeriods(anchor,filter)[action];render();break;
   }
  }catch(error){toast(error.message);}
 };
 element.onchange=event=>{
  const input=event.target;
  switch(input.dataset.config){
   case 'task':selected=input.value;break;
   case 'filter':filter=input.value;render();break;
  }
 };
 attachDial(element);
 refresh().catch(e=>toast(e.message));
}
