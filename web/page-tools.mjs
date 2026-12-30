import {api,toast} from './app.mjs';
import {t} from './i18n.mjs';
const ns='http://www.w3.org/2000/svg';
export function mountInk(reader){
 const page=reader.view.querySelector('.pdf-page');
 if(!page)return;
 const svg=document.createElementNS(ns,'svg');
 svg.setAttribute('viewBox','0 0 1000 1000');svg.setAttribute('preserveAspectRatio','none');
 svg.classList.add('page-ink');svg.classList.toggle('enabled',!!reader.drawing);
 page.append(svg);
 function line(points){
  const node=document.createElementNS(ns,'polyline');node.setAttribute('points',points);svg.append(node);return node;
 }
 for(const mark of reader.book.marks)if(mark.kind==='ink'&&mark.unit===reader.unit)line(mark.points);
 let active=null,stroke,points=[];
 function append(e){
  const r=svg.getBoundingClientRect();
  const clamp=n=>Math.min(1000,Math.max(0,Math.round(n)));
  const point=clamp(1000*(e.clientX-r.left)/r.width)+','+clamp(1000*(e.clientY-r.top)/r.height);
  if(points.at(-1)!==point&&points.length<8000)points.push(point);
  stroke.setAttribute('points',points.length===1?point+' '+point:points.join(' '));
 }
 svg.onpointerdown=e=>{
  if(e.button!==0||active!==null)return;e.preventDefault();active=e.pointerId;svg.setPointerCapture(active);points=[];stroke=line('');append(e);
 };
 svg.onpointermove=e=>{if(e.pointerId===active)append(e);};
 function commit(){
  if(active===null)return;active=null;
  reader.context.save({bookId:reader.book.id,mark:{...reader.markBase('ink'),points:stroke.getAttribute('points')}});
 }
 svg.onpointerup=e=>{if(e.pointerId===active){append(e);commit();}};
 svg.onpointercancel=svg.onlostpointercapture=commit;
 reader.flushInk=commit;
}
export async function changeInk(reader){
 if(reader.sheet)return;
 if(reader.pageFit==='flow'){
  await reader.context.save({settings:{...reader.settings,pdfFit:'page'}});
  reader.root.querySelector('.fit-choice').value='page';await reader.go(reader.unit,reader.position());
 }
 const svg=reader.view.querySelector('.page-ink');if(!svg)return;
 reader.drawing=!reader.drawing;svg.classList.toggle('enabled',reader.drawing);
 reader.root.querySelector('[data-action=reader-draw]').setAttribute('aria-pressed',String(reader.drawing));
}
export function captureArea(reader){
 const view=reader.view;
 if(!window.murekkepCapture){toast(t('Bu araç masaüstü uygulamasında kullanılabilir.'));return;}
 reader.cancelCapture?.();
 const box=view.getBoundingClientRect(),overlay=document.createElement('div'),rect=document.createElement('div'),hint=document.createElement('span');
 overlay.className='crop-layer';Object.assign(overlay.style,{left:box.x+'px',top:box.y+'px',width:box.width+'px',height:box.height+'px'});
 hint.textContent=t('Kart için bir alan sürükle · Esc');overlay.append(hint,rect);document.body.append(overlay);
 let start,id;
 function cancel(){overlay.remove();window.removeEventListener('keydown',key,true);reader.cancelCapture=null;}
 function key(e){if(e.key==='Escape'){e.preventDefault();e.stopPropagation();cancel();}}
 reader.cancelCapture=cancel;window.addEventListener('keydown',key,true);
 overlay.onpointerdown=e=>{if(e.button!==0)return;start=[e.clientX,e.clientY];id=e.pointerId;overlay.setPointerCapture(id);hint.hidden=true;};
 function bounds(e){
  const x=Math.min(box.right,Math.max(box.left,e.clientX)),y=Math.min(box.bottom,Math.max(box.top,e.clientY));
  return {x:Math.round(Math.min(start[0],x)),y:Math.round(Math.min(start[1],y)),width:Math.round(Math.abs(x-start[0])),height:Math.round(Math.abs(y-start[1]))};
 }
 overlay.onpointermove=e=>{if(!start||id!==e.pointerId)return;const r=bounds(e);Object.assign(rect.style,{left:r.x-box.x+'px',top:r.y-box.y+'px',width:r.width+'px',height:r.height+'px'});};
 overlay.onpointercancel=cancel;
 overlay.onpointerup=async e=>{
  if(!start||id!==e.pointerId)return;const region=bounds(e);const unit=reader.unit;cancel();if(region.width<6||region.height<6)return;
  try{
   await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
   const shot=await window.murekkepCapture(region);if(reader.closed||reader.unit!==unit)return;
   const label=reader.doc.labels[unit],front=reader.book.title+' · '+label;
   await reader.context.addSelection({front,image:shot,book:reader.book.title,unit:label,source:{book:reader.book.id,unit,fraction:reader.position().fraction},note:''});
  }catch(error){toast(error.message);}
 };
}
