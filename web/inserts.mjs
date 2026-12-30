import {sketchPad} from './ink.mjs';
import {actionBtn,escapeHtml as esc,modal} from './app.mjs';
import {t} from './i18n.mjs';
const papers=[['plain','Düz'],['ruled','Çizgili'],['grid','Kareli']];
const label=s=>esc(t(s));
const options=value=>papers.map(([id,name])=>`<option value="${id}" ${value===id?'selected':''}>${label(name)}</option>`).join('');
export function adjacentInsert(sheets,unit,current,direction){
 // Only the two adjoining units are relevant. Source page numbers never shift.
 const boundary=current?current.unit+(current.before?0:1):unit+(direction>0?1:0);
 const group=(sheets||[]).filter(s=>s.unit+(s.before?0:1)===boundary)
  .sort((a,b)=>Number(a.before)-Number(b.before)||a.created-b.created||a.id.localeCompare(b.id));
 const index=current?group.findIndex(s=>s.id===current.id)+direction:direction>0?0:group.length-1;
 const next=group[index];
 if(next)return {unit:next.unit,sheet:next.id};
 if(current)return {unit:direction>0?boundary:boundary-1};
 return null;
}
export async function insertPage(reader,pick){
 const result=await modal('Araya not sayfası ekle',`<label class="org-field">${label('Başlık')}<input class="dialog-text" name="title" maxlength="120" autofocus></label><label class="org-field">${label('Konum')}<select name="place"><option value="after">${label('Bu sayfadan sonra')}</option><option value="before">${label('Bu sayfadan önce')}</option></select></label><label class="org-field">${label('Kâğıt')}<select name="paper">${options('ruled')}</select></label>`);
 if(!result||reader.closed)return;
 const sheet={id:crypto.randomUUID(),unit:reader.unit,before:result.place==='before',created:Date.now(),paper:result.paper,title:result.title.trim(),text:''};
 if(pick){sheet.quote=(pick.displayQuote||pick.quote).slice(0,4000);sheet.start=pick.start;sheet.end=pick.end;}
 await reader.context.save({bookId:reader.book.id,sheet});
 if(reader.closed)return;
 reader.navigateTo(sheet.unit,{sheet:sheet.id});
}
export function editSheet(reader,sheet){
 const wrap=document.createElement('article');wrap.className='insert-page';wrap.dataset.paper=sheet.paper;
 wrap.innerHTML=`<div class="insert-head"><input class="insert-title" aria-label="${label('Başlık')}" maxlength="120" placeholder="${label('Not sayfası')}"><select aria-label="${label('Kâğıt')}">${options(sheet.paper)}</select></div>
 ${sheet.quote?`<blockquote>${esc(sheet.quote)} ${actionBtn('',t('Metne git'),'reader-sheet-source','ghost')}</blockquote>`:''}
 <textarea class="insert-body" aria-label="${label('Not sayfası')}" placeholder="${label('Buraya yaz…')}" maxlength="32000" spellcheck="true"></textarea>`;
 const title=wrap.querySelector('input'),paper=wrap.querySelector('select'),body=wrap.querySelector('textarea');
 title.value=sheet.title;body.value=sheet.text;reader.view.replaceChildren(wrap);
 let timer,dirty=false;
 function flush(){
  clearTimeout(timer);if(!dirty)return;
  dirty=false;
  const updated={...sheet,title:title.value,text:body.value,paper:paper.value,ink:getInk()};
  reader.sheet=updated;return reader.context.save({bookId:reader.book.id,sheet:updated});
 }
 function changed(){dirty=true;wrap.dataset.paper=paper.value;clearTimeout(timer);timer=setTimeout(flush,350);}
 const getInk=sketchPad(wrap,sheet.ink,changed);
 wrap.addEventListener('input',changed);paper.addEventListener('change',changed);
 return flush;
}
