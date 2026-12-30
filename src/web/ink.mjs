import {t} from './i18n.mjs';
// Fixed viewBox coordinates keep strokes aligned at every window size and DPI.
const svgNS='http://www.w3.org/2000/svg';
export function sketchPad(host,stored,changed){
 const lines=(stored||[]).slice();
 const details=document.createElement('details');details.className='insert-sketch';details.open=lines.length>0;
 const summary=document.createElement('summary');summary.textContent=t('Çizim alanı');details.append(summary);host.append(details);
 const svg=document.createElementNS(svgNS,'svg');svg.setAttribute('viewBox','0 0 800 320');svg.setAttribute('aria-label',t('Çizim alanı'));
 const undo=document.createElement('button');undo.type='button';undo.className='action ghost';undo.textContent=t('Son çizgiyi geri al');
 const status=document.createElement('small');status.setAttribute('role','status');
 let active=null,last='',used=lines.reduce((n,s)=>n+s.length,0);
 function add(points){
  const line=document.createElementNS(svgNS,'polyline');line.setAttribute('points',points);svg.append(line);return line;
 }
 for(const points of lines)add(points);
 function sync(){undo.disabled=!lines.length;changed();}
 function append(e){
  const rect=svg.getBoundingClientRect();if(!rect.width||!rect.height)return;
  const x=Math.max(0,Math.min(800,Math.round((e.clientX-rect.x)*800/rect.width)));
  const y=Math.max(0,Math.min(320,Math.round((e.clientY-rect.y)*320/rect.height)));
  const point=x+','+y;if(point===last)return;
  if(used>260000){status.textContent=t('Çizim alanı doldu. Yeni bir not sayfası ekleyebilirsin.');return;}
  const i=lines.length-1;
  if(!last){lines[i]=point+' '+point;used+=lines[i].length;}
  else {lines[i]+=' '+point;used+=point.length+1;}
  last=point;svg.lastElementChild.setAttribute('points',lines[i]);changed();
 }
 svg.onpointerdown=e=>{
  if(active!==null||e.button!==0||used>260000){if(used>260000)status.textContent=t('Çizim alanı doldu. Yeni bir not sayfası ekleyebilirsin.');return;}
  e.preventDefault();active=e.pointerId;last='';lines.push('');add('');svg.setPointerCapture(active);append(e);sync();
 };
 svg.onpointermove=e=>{if(e.pointerId===active)append(e);};
 svg.onpointerup=e=>{if(e.pointerId===active){append(e);active=null;}};
 svg.onlostpointercapture=svg.onpointercancel=()=>{active=null;};
 undo.disabled=!lines.length;undo.onclick=()=>{if(active!==null||!lines.length)return;used-=lines.pop().length;svg.lastElementChild.remove();status.textContent='';sync();};
 details.append(svg,undo,status);return ()=>lines.slice();
}
