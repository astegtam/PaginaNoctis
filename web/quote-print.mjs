import {modal,escapeHtml} from './app.mjs';
import {t} from './i18n.mjs';

function wrapped(ctx,text,width){
 const lines=[];
 for(const paragraph of text.split(/\r?\n/)){
  let current='';
  for(const token of paragraph.match(/\S+/gu)||[]){
   const line=current?current+' '+token:token;
   if(ctx.measureText(line).width<=width){current=line;continue;}
   if(current){lines.push(current);current='';}
   if(ctx.measureText(token).width<=width){current=token;continue;}
   for(const ch of token){
    if(current&&ctx.measureText(current+ch).width>width){lines.push(current);current='';}
    current+=ch;
   }
  }
  lines.push(current);
 }
 return lines;
}
const styles={
 paper:{name:'Kâğıt',bg:'#f2eddf',fg:'#25221d',trim:'#816d4f'},
 'classic-dark':{name:'Klasik Koyu',bg:'#17171b',fg:'#f2eee5',trim:'#bab5a8'},
};
async function loadArt(file){
 if(!file)return null;
 const img=new Image();img.src=new URL('./assets/'+file,import.meta.url).href;
 try{await img.decode();return img;}catch{return null;}
}
export async function quotePrint(quote,title,location,theme){
 const dialog=modal('Alıntı baskısı',`<label class="org-field">${escapeHtml(t('Baskı stili'))}<select id="print-style">${Object.entries(styles).map(([id,s])=>`<option value="${id}">${escapeHtml(t(s.name))}</option>`).join('')}</select></label><canvas id="print-canvas" width="1080" height="1080"></canvas><div class="org-tools print-pages"><button type="button" class="action" id="print-prev" aria-label="${escapeHtml(t('Önceki sayfa'))}">←</button><output id="print-page"></output><button type="button" class="action" id="print-next" aria-label="${escapeHtml(t('Sonraki sayfa'))}">→</button></div>`,'PNG indir');
 const box=document.querySelector('#dialog'),canvas=box.querySelector('canvas'),ctx=canvas.getContext('2d');
 const select=box.querySelector('#print-style'),submit=box.querySelector('[type=submit]');
 select.value=theme in styles?theme:'paper';let page=0,epoch=0;
 async function draw(){
  const seq=++epoch;submit.disabled=true;
  const style=styles[select.value];
  const [art]=await Promise.all([loadArt(style.art),document.fonts.load('46px "Reader Serif"'),document.fonts.load('700 26px Manrope')]);
  if(!canvas.isConnected||seq!==epoch)return;
  const width=1080,height=1080,inset=90,bodyWidth=width-2*inset;
  ctx.fillStyle=style.bg;ctx.fillRect(0,0,width,height);
  if(art){
   const crop=Math.min(art.width,art.height);
   ctx.globalAlpha=.36;ctx.drawImage(art,art.width-crop,0,crop,crop,0,0,width,height);ctx.globalAlpha=1;
   const shade=ctx.createLinearGradient(0,0,width,height);shade.addColorStop(0,style.bg);shade.addColorStop(1,style.bg+'b8');ctx.fillStyle=shade;ctx.fillRect(0,0,width,height);
  }
  ctx.strokeStyle=style.trim;ctx.lineWidth=2;ctx.strokeRect(36,36,width-72,height-72);
  ctx.fillStyle=style.trim;ctx.font='118px "Reader Serif",serif';ctx.fillText('“',inset,165);
  ctx.fillStyle=style.fg;const fontSize=quote.length>560?37:quote.length>200?44:54;
  ctx.font=fontSize+'px "Reader Serif",serif';const lines=wrapped(ctx,quote.trim(),bodyWidth);
  const lineHeight=fontSize*1.48,perPage=Math.max(1,Math.floor(655/lineHeight)),count=Math.max(1,Math.ceil(lines.length/perPage));
  page=Math.max(0,Math.min(page,count-1));const visible=lines.slice(page*perPage,(page+1)*perPage);
  let y=202+Math.max(0,(615-visible.length*lineHeight)*.35);
  for(const line of visible){ctx.fillText(line,inset,y);y+=lineHeight;}
  ctx.fillStyle=style.trim;ctx.font='82px "Reader Serif",serif';if(page===count-1)ctx.fillText('”',width-inset-44,864);ctx.font='700 30px Manrope,"Reader Sans",sans-serif';ctx.fillStyle=style.fg;ctx.fillText(title,inset,931,bodyWidth);
  ctx.font='25px Manrope,"Reader Sans",sans-serif';ctx.fillStyle=style.trim;ctx.fillText(location+(count>1?'  ·  '+(page+1)+' / '+count:''),inset,981,bodyWidth);
  box.querySelector('.print-pages').hidden=count===1;box.querySelector('#print-page').value=(page+1)+' / '+count;
  box.querySelector('#print-prev').disabled=page===0;box.querySelector('#print-next').disabled=page===count-1;
  submit.disabled=false;
 }
 select.onchange=()=>{page=0;draw();};box.querySelector('#print-prev').onclick=()=>{page--;draw();};box.querySelector('#print-next').onclick=()=>{page++;draw();};
 await draw();
 if(!await dialog)return;
 const png=await new Promise(resolve=>canvas.toBlob(resolve,'image/png'));if(!png)return;
 const a=document.createElement('a'),url=URL.createObjectURL(png);a.href=url;a.download='PaginaNoctis-'+(title.replace(/[<>:"/\\|?*\x00-\x1f]/g,' ').trim().slice(0,55)||'Quote')+'-'+(page+1)+'.png';a.click();setTimeout(()=>URL.revokeObjectURL(url),3000);
}
