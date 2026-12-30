import {ghoulMask,playGhoulScene} from './ghoul.mjs';
import {api,escapeHtml as esc,toast,preferences} from './app.mjs';
import {focusBusy,pendingFocus} from './focus.mjs';
import {advance,dateKey,focusTimeline,fromKey} from './focus-model.mjs';
import {canStartExam,examProgress,initialRank,level,rankTotals,rules,settleRank} from './rank-model.mjs';
import {getLocale,t} from './i18n.mjs';
const h=(key,...args)=>esc(t(key,...args));
const number=value=>new Intl.NumberFormat(getLocale(),{maximumFractionDigits:2}).format(value);
export const rankName=rule=>[rule.grade,t(rule.name)].filter(Boolean).join(' · ');
let profile, queued=Promise.resolve(), snapshot, galleryOpen=false, playing=false, pendingGate;

async function updateRank(edit){
 const operation=queued.then(async()=>{
  await pendingFocus();
  const organizer=await api('organizer');
  for(let attempt=0;attempt<5;attempt++){
   const data=await api('focus');
   const days=focusTimeline(data.sessions),today=dateKey(new Date());
   const totals=rankTotals(days,organizer.dueReviews||{},data.goal,data.goalHistory,today);
   const previous=data.rank||initialRank();
   let rank=settleRank({...previous,disabled:false},totals,days,today);
   if(edit)rank=edit(rank,totals,today)||rank;
   if(JSON.stringify(previous)!==JSON.stringify(rank)){
    const response=await fetch('api/focus',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({revision:data.revision,rank})});
    if(response.status===409)continue;
    if(!response.ok)throw Error(t('Kayıt başarısız.'));
   }
   return {rank,totals,days,today};
  }
  throw Error(t('Kayıt başarısız.'));
 });
 queued=operation.catch(()=>{});
 return operation;
}
export async function pendingRank(){await queued;}
function ladderForTheme(){return preferences().theme==='ghoul'?'ghoul':'simple';}

export function paintRank(result){
 snapshot=result;
 const {rank,totals,days,today}=result;
 const root=document.documentElement;
 root.dataset.ghoulTier=rank.disabled?0:rank.ghoul;
 root.dataset.hungry=String(!rank.disabled&&totals.hungry);
 if(!profile?.isConnected)return;
 const ladder=ladderForTheme(),current=rules[ladder][rank[ladder]],next=rules[ladder][rank[ladder]+1];
 const text=`<strong>${esc(rankName(current))}</strong><p>${h('Seviye {0}',level(totals.xp))} · ${number(totals.xp)} XP · ${h('{0} aktif gün',totals.active)}</p>`;
 const remaining=next?`<p>${h('Sonraki rank · {0}',rankName(next))}</p><progress value="${Math.max(0,Math.min(next.xp-current.xp,totals.xp-current.xp))}" max="${next.xp-current.xp}"></progress><p class="muted">${h('Kalan XP · {0}',number(Math.max(0,next.xp-totals.xp)))}${ladder==='ghoul'?` · ${h('Kalan aktif gün · {0}',Math.max(0,next.days-totals.active))}`:''}</p>`:`<p>${h('En yüksek ranka ulaştın.')}</p>`;
 let exam='';
 if(ladder==='ghoul'&&next?.exam){
  const {days:window,hits,minutes}=next.exam;
  exam=`<p>${h('Sınav hedefi · {0} gün içinde {1} gün, günde {2} dk',window,hits,minutes)}</p>`;
  if(rank.exam){
   const progress=examProgress(rank.exam,days,today);
   exam+=`<p>${h('Sınav ilerlemesi · {0} / {1}',progress.hits,hits)} · ${h('Son gün · {0}',new Intl.DateTimeFormat(getLocale()).format(advance(fromKey(progress.end),-1)))}</p>`;
  }else if(rank.retry&&rank.retry>today)exam+=`<p>${h('Tekrar deneme · {0}',rank.retry)}</p>`;
  else if(canStartExam(rank,totals,today))exam+=`<button class="action primary" data-rank="exam">${h('Sınavı başlat')}</button>`;
 }
 const summary=`<div class="rank-summary">${text}${remaining}${exam}</div>`;
 const available=rules.ghoul.slice(0,rank.ghoul+1);
 const replayButtons=list=>list.map((rule,i)=>`<button class="action ghost" data-rank="replay" data-tier="${i}">${esc(rankName(rule))}</button>`).join('');
 const history=ladder==='ghoul'?`<details class="rank-history"><summary>${h('Rank animasyonlarını izle')}</summary><div>${replayButtons(available)}</div></details>`:'';
 const ghoulInfo=totals.hungry?`<p class="muted">${h('Açlık · Çalışmaya dönünce maske canlanır.')}</p>`:'';
 const emblem=ladder==='ghoul'?ghoulMask(rank.ghoul):seal(rank.simple);
 const wasOpen=!!profile.querySelector('.rank-gallery');
 profile.innerHTML=`<h2>Rank</h2><div class="rank-profile-art"><figure aria-hidden="true">${emblem}</figure>${summary}</div>${ladder==='ghoul'?ghoulInfo:''}${galleryOpen?gallery(ladder,rank):history}`;
 if(galleryOpen&&!wasOpen)profile.querySelector('.rank-gallery')?.scrollIntoView({block:'nearest'});
}

function gallery(ladder,rank){
 const entries=rules[ladder].map((rule,i)=>{
  const name=esc(rankName(rule));
  const art=ladder==='ghoul'?ghoulMask(i):seal(i);
  return `<button type="button" class="rank-tile" data-rank="replay" data-tier="${i}" ${i===rank[ladder]?'aria-current="true"':''}>
   <span aria-hidden="true">${art}</span><strong>${name}</strong><small>${number(rule.xp)} XP</small>
   ${rule.days?`<small>${h('{0} aktif gün',rule.days)}</small>`:''}</button>`;
 }).join('');
 return `<details class="rank-gallery" open><summary>${h('Geliştirici · Rank önizleme')}</summary>
  <div class="rank-grid" data-ladder="${ladder}">${entries}</div></details>`;
}

function showSeal(tier,promotion=false){
 const rule=rules.simple[tier];
 if(!rule)return;
 const dialog=document.createElement('dialog');
 dialog.className='seal-dialog';
 if(promotion)dialog.dataset.promotion='true';
 dialog.setAttribute('aria-labelledby','seal-name');
 dialog.innerHTML=`<div class="seal-stage" aria-hidden="true"><div class="seal-in">${seal(tier)}</div>${tier?`<div class="seal-out">${seal(tier-1)}</div>`:''}</div>
  <h2 id="seal-name">${esc(rankName(rule))}</h2><p>${number(rule.xp)} XP</p>
  <button type="button" class="action ghost">${h('Kapat')}</button>`;
 dialog.querySelector('button').onclick=()=>{dialog.close();dialog.remove();};
 document.body.append(dialog);
 dialog.showModal();
 return new Promise(resolve=>{
  const timeout=promotion?setTimeout(()=>dialog.close(),3400):null;
  dialog.onclose=()=>{clearTimeout(timeout);dialog.remove();resolve();};
 });
}

// Cut-metal insignia. Each plate has a lit bevel, a mid face and a recessed face.
let crestSerial=0;
function seal(tier){
 // Local paint IDs keep a preview, the current rank and a promotion independent.
 const id='steel-'+(++crestSerial)+'-';
 const accent=['#8aadac','#c68c67','#9dbad5','#d9b670','#74bfbd','#b497df',
  '#62b395','#da666e','#bd9b70','#77a2da','#ef915c'][tier];
 const ramp=(name,colors,reverse=false)=>
  `<linearGradient id="${id+name}" x1="${reverse?1:0}" y1="0" x2="${reverse?0:1}" y2="1">${colors.map((color,i)=>`<stop offset="${i/(colors.length-1)}" stop-color="${color}"/>`).join('')}</linearGradient>`;
 const defs=ramp('shadow',['#15181d','#31373c','#1c2026'],true)+
  ramp('plate',['#626a70','#363b42','#202429','#464b51'])+
  ramp('edge',['#abb3b9','#676e78','#363d47','#646e7a'],true)+
  ramp('silver',['#e2e6e8','#afb8c0','#666e78','#a0a9af'])+
  ramp('inlay',['#f1ebdc',accent,accent,'#17191e']);
 const metal=name=>'url(#'+id+name+')';
 // A continuous surface and a single folded edge give each silhouette depth.
 const plate=(d,m='edge')=>`<path d="${d}" fill="${metal(m)}"/>`;
 const mirror=face=>face+'<g transform="translate(200 0) scale(-1 1)">'+face+'</g>';
 const fold=(face,lip)=>plate(face)+plate(lip,'silver');
 const [x,y]=[[100,65],[100,51],[100,74],[100,86],[100,78],[100,83],
  [100,79],[100,92],[100,64],[122,62],[100,52]][tier];
 const radiance=tier<3?15:21;
 const heart=`<g transform="translate(${x} ${y})"><path d="M0 -10Q1 -2 6 0Q1 2 0 10Q-1 2 -6 0Q-1 -2 0 -10" fill="${metal('inlay')}"/>
 <circle r="2" fill="#fffffa" class="spark"/></g>`;
 const render=[
  // One folded chevron.
  ()=>mirror(fold('M46 59Q63 73 100 90V124Q62 102 46 59Z','M46 59Q65 78 100 90V100Q65 85 46 59Z')),
  // Two nested chevrons.
  ()=>mirror(fold('M38 43Q68 67 100 74V98Q57 81 38 43Z','M38 43Q67 65 100 74V82Q65 71 38 43Z')+
    plate('M53 88Q77 105 100 111V136Q70 120 53 88Z','silver')),
  // Falcon.
  ()=>mirror(fold('M19 48C48 58 86 43 94 98C69 78 42 95 19 48Z','M19 48C48 58 86 43 94 98C78 57 43 74 19 48Z')+
    plate('M55 92Q80 92 100 111V138Q93 119 55 92Z','silver')),
  // Eclipse.
  ()=>plate('M100 18C110 60 124 76 162 86C123 95 110 112 100 154C90 112 77 95 38 86C76 76 90 60 100 18Z','silver')+
    plate('M100 49Q108 78 132 86Q108 94 100 123Q92 94 68 86Q92 78 100 49Z','shadow')+
    `<circle cx="100" cy="86" r="48" stroke="${accent}" stroke-opacity=".72" stroke-width="2"/>`,
  // Twin fins framing a needle.
  ()=>mirror(fold('M34 36Q47 107 92 117L70 70Q50 56 34 36Z','M34 36Q51 76 92 117L70 70Q50 56 34 36Z'))+
    fold('M100 13Q127 77 100 155Q73 77 100 13Z','M100 13Q127 77 100 155Z'),
  // A hollow gem cut from one ribbon.
  ()=>mirror(fold('M100 12L159 76L100 156V127L133 76L100 34Z','M100 12L159 76H133L100 34Z'))+
    plate('M100 51L119 77L100 112L81 77Z','plate'),
  // Crossing blades.
  ()=>mirror(fold('M41 25Q48 107 147 139Q81 100 41 25Z','M41 25Q61 102 147 139Q81 100 41 25Z')+
    plate('M47 120L80 140L78 149L40 124Z','silver'))+
    plate('M100 19L118 53L100 68L82 53Z','silver'),
  // Swept kabuto.
  ()=>mirror(fold('M24 28Q45 74 100 69V83Q38 99 24 28Z','M24 28Q45 74 100 69V79Q41 81 24 28Z')+
    plate('M55 90Q84 98 100 124V151L77 126L54 134Q64 111 55 90Z','silver')+
    plate('M70 56Q78 36 100 28V62Z','edge')),
  // Diadem.
  ()=>mirror(fold('M24 48Q71 104 100 17V108Q64 108 49 116Z','M24 48Q71 104 100 17Q87 98 42 83Z')+
    plate('M52 127Q68 119 100 119V135Q70 135 58 139Z','silver')),
  // A moon and its pole star.
  ()=>fold('M96 16A68 68 0 1 0 166 94Q131 139 87 99Q55 62 96 16Z','M96 16Q34 43 57 103Q91 164 166 94A68 68 0 1 1 96 16Z')+
    plate('M122 22Q129 55 159 62Q129 69 122 102Q115 69 85 62Q115 55 122 22Z','silver'),
  // A phoenix in flight.
  ()=>mirror(fold('M17 25C55 58 86 28 94 111C75 76 25 96 17 25Z','M17 25C55 58 86 28 94 111C76 51 35 80 17 25Z')+
    plate('M36 87Q68 85 89 113Q63 105 51 134Q51 106 36 87Z','silver'))+
    fold('M100 20Q113 46 104 76Q125 112 100 162Q75 112 96 76Q87 46 100 20Z','M100 76Q125 112 100 162Z')
 ];
 // The halo is drawn from lit facets only. Keep the unblurred cut on top.
 const gleam=`<filter id="${id}bloom" x="-42%" y="-42%" width="184%" height="184%" color-interpolation-filters="sRGB">
  <feColorMatrix type="matrix" values="1 0 0 0 0  0 1 0 0 0  0 0 1 0 0  .68 2.3 .22 0 -1.32" result="lights"/>
  <feGaussianBlur in="lights" stdDeviation="3" result="rim"/>
  <feGaussianBlur in="lights" stdDeviation="10" result="mist"/>
  <feMerge><feMergeNode in="mist"/><feMergeNode in="rim"/><feMergeNode in="SourceGraphic"/></feMerge>
 </filter>
 <radialGradient id="${id}glow"><stop stop-color="#fff" stop-opacity=".96"/><stop offset=".14" stop-color="${accent}" stop-opacity=".82"/><stop offset=".42" stop-color="${accent}" stop-opacity=".38"/><stop offset="1" stop-color="${accent}" stop-opacity="0"/></radialGradient>`;
 const hotspots=`<circle cx="${x}" cy="${y}" r="${radiance}" fill="${metal('glow')}"/>`;
 return `<svg class="seal crest-${tier}" viewBox="0 0 200 172" fill="none" aria-hidden="true" stroke-linejoin="round" stroke-linecap="round" style="--shine:url(#${id}bloom);--gem:${accent}"><defs>${defs}${gleam}</defs><g class="steel-faces">${render[tier]()}${heart}</g><g class="gem-glow">${hotspots}</g></svg>`;
}

export function mountRank(element){
 profile=element;
 galleryOpen=false;
 element.onclick=async event=>{
  if(event.target.closest('.rank-gallery summary')){
   event.preventDefault();galleryOpen=false;paintRank(snapshot);return;
  }
  const button=event.target.closest('button[data-rank]');
  if(!button)return;
  try{
   if(button.dataset.rank==='replay'){
    const rank=Number(button.dataset.tier);
    if(ladderForTheme()==='simple'){showSeal(rank);return;}
    if(focusBusy()){toast(t('Önizleme için sayacı duraklat.'));return;}
    // Preview uses the same scene without writing rank or XP.
    await playGhoulScene(rank,rankName(rules.ghoul[rank]));
   }
   if(button.dataset.rank==='exam'){
    let started=false;
    const result=await updateRank((rank,totals,today)=>{
     started=canStartExam(rank,totals,today);
     return started?{...rank,retry:'',exam:{rank:rank.ghoul+1,start:today}}:rank;
    });
    if(started)pendingGate=result.rank.exam.rank;
    paintRank(result);rankActivity();
   }
  }catch(error){toast(error.message);}
 };
 rankActivity();
}

const sceneBlocked=()=>Boolean(document.querySelector('.reader, dialog[open]'))||focusBusy();
let debounce;
export function rankActivity(){
 clearTimeout(debounce);
 debounce=setTimeout(async()=>{
  if(playing)return;
  try{
   const result=await updateRank();
   paintRank(result);
   if(result.rank.disabled||sceneBlocked())return;
   const ladder=ladderForTheme();
   if(pendingGate!=null&&ladder==='ghoul'){
    playing=true;
    const target=pendingGate;pendingGate=null;
    try{await playGhoulScene(target,t('Sınav kapısı · {0}',rankName(rules.ghoul[target])),{trial:true});}
    finally{playing=false;rankActivity();}
    return;
   }
   // An existing save may unlock several new tiers in one update.
   const notice=ladder==='simple'?result.rank.notices.findLast(item=>item.ladder===ladder):result.rank.notices.find(item=>item.ladder===ladder);
   if(!notice)return;
   playing=true;
   try{
    const name=rankName(rules[ladder][notice.rank]);
    if(ladder==='ghoul')await playGhoulScene(notice.rank,name);
    else await showSeal(notice.rank,true);
    await updateRank(rank=>({...rank,notices:rank.notices.filter(item=>item.ladder!==ladder||(ladder==='simple'?item.rank>notice.rank:item.rank!==notice.rank))}));
   }finally{playing=false;rankActivity();}
  }catch(error){toast(error.message);}
 },400);
}
document.addEventListener('focus-idle',rankActivity);
document.addEventListener('close',rankActivity,true);
document.addEventListener('keydown',event=>{
 if(!event.ctrlKey||!event.altKey||!event.shiftKey||event.code!=='KeyG'||!profile?.isConnected)return;
 if(event.repeat||document.querySelector('dialog[open]'))return;
 event.preventDefault();
 galleryOpen=!galleryOpen;
 if(snapshot)paintRank(snapshot);
});
