// The existing "still" preference is the master switch. Keep the last combination
// of light effects when the user turns motion off and on.
const labels={
 tr:['Hareket ve ışık','Kapalı','Hafif','Önizle','Windows hareketi azalttı','Arka planı bulanıklaştır','Işık parlaması','Temas gölgesi'],
 en:['Motion & light','Off','Soft','Preview','Reduced motion is on','Blur behind dialogs','Soft glow','Contact shadows'],
 de:['Bewegung & Licht','Aus','Sanft','Vorschau','Bewegung reduziert','Hintergrund weichzeichnen','Lichtschein','Kontaktschatten'],
 la:['Motus et lux','Iners','Lenis','Proba','Motus deminutus','Fundum obscura','Fulgor','Umbrae'],
 es:['Movimiento y luz','No','Suave','Probar','Movimiento reducido','Desenfoque del fondo','Resplandor','Sombras de contacto'],
 ru:['Движение и свет','Выкл.','Мягко','Проба','Движение уменьшено','Размытие фона','Свечение','Контактные тени']
};
const presets=['off','soft','jelly'];
const lights=[[4,'Lens Blur'],[2,'Bloom'],[8,'Ambient Occlusion']];
export function appearance(locale,still,setStill,warn){
 const root=document.documentElement;
 const reduced=matchMedia('(prefers-reduced-motion: reduce)');
 const io=window.appearance;
 let bits=14,saving=Promise.resolve(),strength=0;
 const ready=io?.().then(v=>{if(Number.isInteger(v))bits=v;}).catch(()=>{});
 const selected=()=>still()?0:(bits&1?1:2);
 const words=()=>labels[locale()]||labels.en;
 const playing=new Set();
 function apply(){
  const choice=selected();
  strength=choice&&!reduced.matches?(choice===2?1:.4):0;
  if(strength)root.dataset.motion=presets[choice];
  else delete root.dataset.motion;
  root.dataset.still=String(!choice||reduced.matches);
  for(const [mask,name] of [[4,'lens'],[2,'bloom'],[8,'depth']])root.toggleAttribute('data-'+name,!!(choice&&(bits&mask)));
  if(!strength)for(const animation of playing)animation.cancel();
  const panel=document.querySelector('#appearance');
  if(!panel)return;
  panel.querySelectorAll('[data-level]').forEach(b=>b.setAttribute('aria-pressed',String(+b.dataset.level===choice)));
  panel.querySelectorAll('[data-light]').forEach(b=>{
   b.disabled=!choice;b.setAttribute('aria-pressed',String(!!(choice&&(bits&+b.dataset.light))));
  });
  panel.querySelector('small').hidden=!reduced.matches;
 }
 reduced.addEventListener('change',apply);
 function store(v){
  bits=v;
  if(io)saving=saving.then(()=>io(v)).catch(warn);
  apply();
 }
 function controls(){
  const [title,off,soft,preview,notice,...hints]=words();
  return `<section class="settings-group" id="appearance">
    <button class="blob-stage" type="button" aria-label="${preview}" title="${preview}"><i></i><b></b></button>
    <div class="fx-panel"><div class="fx-line"><h2>${title}</h2><div class="segment" role="group" aria-label="${title}">
     ${[off,soft,'Jelly'].map((label,i)=>`<button type="button" data-level="${i}">${label}</button>`).join('')}
    </div></div>
    <div class="fx-lights">${lights.map(([mask,name],i)=>`<button type="button" data-light="${mask}" title="${hints[i]}"><i></i>${name}</button>`).join('')}</div>
    <small class="muted" hidden>${notice}</small></div></section>`;
 }
 function play(el,frames,duration,opts={}){
  if(!strength||!el?.isConnected)return;
  // Symmetric acceleration and braking, including at each change of direction.
  const path=frames.map(frame=>({easing:'cubic-bezier(.5,0,.5,1)',...frame}));
  const anim=el.animate(path,{duration:duration*(strength===1?1:.8),...opts});
  playing.add(anim);
  anim.oncancel=anim.onfinish=()=>playing.delete(anim);
  return anim;
 }
 function bounce(el){
  const k=strength;
  play(el,[
   {transform:'none',offset:0},
   {transform:`scale(${1+.24*k},${1-.32*k})`,offset:.16},
   {transform:`translateY(${-16*k}px) scale(${1-.16*k},${1+.25*k}) rotate(-8deg)`,offset:.42},
   {transform:`translateY(0) scale(${1+.16*k},${1-.17*k}) rotate(6deg)`,offset:.65},
   {transform:`translateY(${-4*k}px) scale(.96,1.05) rotate(-3deg)`,offset:.8},
   {transform:'none'}],640);
 }
 function bind(view){
  const panel=view.querySelector('#appearance');
  if(!panel)return;
  apply();
  panel.onclick=e=>{
   const b=e.target.closest('button');
   if(!b||b.disabled)return;
   if(b.hasAttribute('data-level')){
    const level=+b.dataset.level;
    if(still()!==!level)setStill(!level);
    store(level===0?bits:level===1?bits|1:bits&~1);
   }else if(b.dataset.light)store(bits^+b.dataset.light);
   bounce(panel.querySelector('.blob-stage i'));
  };
 }

 // Animate the pressed control and its return separately so a long press
 // feels held. Never scale the reading surface, range inputs or timer digits.
 let pressed;
 const target='.action,.icon-button,.nav-button,.segment button,.theme-swap,.theme-choice,.add-card,.org-deck,.book-card,.agenda-add,.fx-lights button,.brand-symbol';
 function control(e){
  const el=e.target.closest(target);
  return el&&!el.matches(':disabled')&&el.closest('.app-shell,#dialog,.reader-top,.reader-footer')?el:null;
 }
 function release(){
  if(!pressed)return;
  const {el,anim,s}=pressed;
  pressed=null;
  anim?.cancel();
  const scale=x=>[1-x*s*.067,1+x*s*.115].join(' ');
  play(el,[
   {scale:scale(-1),offset:0},{scale:scale(.62),offset:.32},{scale:scale(-.25),offset:.57},
   {scale:scale(.09),offset:.8},{scale:'1',offset:1}
  ],430);
 }
 function press(e){
  if(!strength)return;
  const el=control(e);if(!el)return;
  release();
  const s=strength*(el.matches('.org-deck,.book-card,.theme-choice') ? .38 : 1);
  const anim=play(el,[{scale:'1'},{scale:`${1+.067*s} ${1-.115*s}`}],92,{fill:'forwards'});
  pressed={el,anim,s};
 }
 document.addEventListener('pointerdown',e=>{if(e.isPrimary&&e.button===0)press(e);},true);
 for(const name of ['pointerup','pointercancel','blur'])window.addEventListener(name,release);
 document.addEventListener('keydown',e=>{if(!e.repeat&&['Enter',' '].includes(e.key))press(e);});
 document.addEventListener('keyup',e=>{if(['Enter',' '].includes(e.key))release();});
 document.addEventListener('pointerover',e=>{
  if(!strength||e.pointerType!=='mouse')return;
  const el=control(e);
  if(!el||el.contains(e.relatedTarget))return;
  if(el.matches('.nav-button,.book-card,.org-deck,.theme-swap,.add-card')){
   const wobble=strength*(el.matches('.nav-button,.theme-swap') ? .46 : .59);
   play(el,[0,-1,.58,-.16,0].map((v,i)=>({rotate:(v*wobble)+'deg',offset:[0,.22,.52,.78,1][i]})),254);
  }
  const glyph=el.matches('.book-card')?null:el.querySelector('.icon,.deck-emblem');
  if(glyph){
   const a=strength*7;
   play(glyph,[{transform:'none'},{transform:`rotate(-${a}deg) scale(${1+.14*strength})`},{transform:`rotate(${a*.55}deg)`},{transform:'none'}],385);
  }
 });
 // Local light follows the pointer, without an idle animation loop.
 document.addEventListener('pointermove',event=>{
  if(!strength||!(bits&2)||event.pointerType!=='mouse')return;
  const item=event.target.closest('.nav-button,.theme-swap,.book-card');
  if(!item)return;
  const r=item.getBoundingClientRect();
  item.style.setProperty('--light-x',((event.clientX-r.left)/r.width*100).toFixed(1)+'%');
  if(item.matches('.book-card'))item.style.setProperty('--light-y',Math.min(100,(event.clientY-r.top)/(item.querySelector('.cover')?.offsetHeight||r.height)*100)+'%');
 },{passive:true});
 const active=()=>document.querySelector('.nav-button[aria-current]');
 function navY(){return strength?active()?.getBoundingClientRect().top:null;}
 function navigate(from){
  const el=active();
  if(!strength||from==null||!el)return;
  const dist=from-navY(),k=strength;
  const y=Math.sign(dist)*6*k;
  play(el,[{transform:`translateY(${dist}px) scaleY(.66)`},
   {transform:`translateY(${-y}px) scaleY(${1+.36*k})`,offset:.69},
   {transform:`translateY(${y*.37}px) scaleY(.92)`,offset:.86},
   {transform:'none'}],438,{pseudoElement:'::before'});
  play(el.querySelector('.icon'),[{scale:'.84'},{scale:String(1+.26*k)},{scale:'1'}],355);
  const view=document.querySelector('#view');
  play(view,[{opacity:.42,translate:`0 ${-y*2}px`,scale:String(1-.014*k)},
   {opacity:1,translate:'0 0',scale:'1'}],350);
 }
 return {ready,pending:()=>saving,reset:()=>store(14),apply,controls,bind,navY,navigate};
}
