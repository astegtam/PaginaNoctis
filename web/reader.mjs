import {mountInk,changeInk,captureArea} from './page-tools.mjs';
import {adjacentInsert,editSheet,insertPage} from './inserts.mjs';
import {readingTools} from './reading-tools.mjs';
import {detectLanguage,knownLanguage} from './language.mjs';
import { t, getLocale } from './i18n.mjs';
import {hoverTranslator} from './hover.mjs';
import { openFormat } from './formats.mjs';
import { actionBtn, api, colors, escapeHtml, icon, iconBtn, modal, toast } from './app.mjs';

const clamp=(n,min,max)=>Math.min(max,Math.max(min,n));
const frame=()=>new Promise(resolve=>requestAnimationFrame(resolve));
const markLabel=mark=>mark.kind==='ink'?t('Çizim alanı'):mark.kind==='bookmark'?t('Yer imi'):mark.note?t('Not'):t('Vurgu');

function textNodes(root) {
 if (!root) return [];
 const walker=document.createTreeWalker(root,NodeFilter.SHOW_TEXT);
 const nodes=[];
 let offset=0;
 while (walker.nextNode()) {
  const node=walker.currentNode;
  if (!node.length) continue;
  nodes.push({node,start:offset,end:offset+node.length});
  offset+=node.length;
 }
 return nodes;
}
function rangeAt(nodes,start,end) {
 const left=nodes.find(x=>x.end>start)||nodes.at(-1);
 const right=nodes.find(x=>x.end>=end)||nodes.at(-1);
 if (!left||!right||start<0||end<start) return null;
 const range=new Range();
 range.setStart(left.node,clamp(start-left.start,0,left.node.length));
 range.setEnd(right.node,clamp(end-right.start,0,right.node.length));
 return range;
}
function offsetAt(root,node,offset) {
 const range=new Range();
 range.selectNodeContents(root);
 range.setEnd(node,offset);
 return range.toString().length;
}
function matches(root,x,y) {
 return Array.from(root.getClientRects()).some(rect=>x>=rect.left-1&&x<=rect.right+1&&y>=rect.top-1&&y<=rect.bottom+1);
}
function readPercent(amount) {return Math.floor((amount||0)*100);}
export class Reader {
 constructor(app,context) {
  this.app=app;
  this.context=context;
  this.unit=0;
  this.panel='';
  this.serial=0;this.jumps=[];
  this.loading=true;
  this.closed=false;
  this.resultText='';
  this.results=[];
  this.searchSerial=0;
  this.noteTargets=[];
  this.completed=false;
  this.audio=null;
  this.tooltip=document.querySelector('#note-tooltip');
 }
 get pageFit() {
  return (this.book.format==='PDF'&&this.settings.pdfFit)||this.settings.pageFit||'page';
 }
 get comicMode(){return this.book.format==='CBZ'&&this.settings.advanced?this.settings.comicMode||'':'';}
 get spreads(){return !!this.comicMode&&!this.book.sheets?.length&&this.view.clientWidth>=720;}
 get book() {return this.context.getBook();}
 get settings() {return this.context.getSettings();}
 readLanguage() {
  const option=this.settings.language;
  return option && option!=='auto' ? option : this.pageLanguage || this.doc?.language || getLocale();
 }
 async open(mark) {
  this.build();
  const doc=await openFormat(this.book,async wrong=>{
   const value=await modal(t('PDF parolası'),`<label for="password">${wrong?t('Parola yanlış. Tekrar dene.'):t('Bu PDF’i açmak için parolayı gir.')}</label><input autofocus required type="password" name="password" id="password" class="dialog-text">`,t('PDF’i aç'));
   return value?.password??null;
  });
  if(this.closed) {doc.close?.();return;}
  this.doc=doc;
  const position=this.book.progress||{};
  this.completed=(position.percent||0)>=1;
  if(this.context.peek&&mark){
   let unit=Number.isInteger(mark.unit)?mark.unit:doc.labels.indexOf(mark.legacyUnit);
   if(unit<0&&doc.getText){
    for(let i=0;i<doc.labels.length;i++){if(this.closed)return;if((await doc.getText(i)).includes(mark.quote)){unit=i;break;}}
   }
   if(unit<0){this.showError(t('Kaynak bulunamadı.'));return;}mark={...mark,unit};
  }
  await this.go(mark?.unit??position.unit??0,mark?{offset:mark.start,fraction:mark.fraction,highlight:['bookmark','ink'].includes(mark.kind)?null:mark}:position);
 }
 build(){
  const book=this.book;
  this.app.innerHTML=`<div class="reader">
   ${book.format==='PDF'?'<svg width="0" height="0" class="reader-filters" aria-hidden="true" focusable="false"><defs><filter id="pdf-ink-sharpen" x="0%" y="0%" width="100%" height="100%" color-interpolation-filters="sRGB"><feConvolveMatrix order="3" kernelMatrix="0 -0.14 0 -0.14 1.56 -0.14 0 -0.14 0" edgeMode="duplicate" preserveAlpha="true"/></filter></defs></svg>':''}
   <header class="reader-top">${iconBtn('arrow-left',t(this.context.peek?'Karta dön':'Kütüphaneye dön'),'reader-close')}
   ${this.context.peek?actionBtn('','Karta dön','reader-close','ghost'):''}<div class="reader-book" title="${escapeHtml(book.title)}">${escapeHtml(book.title)}<small>${escapeHtml(book.author||book.format)}</small></div>
   <div class="tools">
   ${actionBtn('file-plus','Not sayfası','reader-sheet-new','ghost')}
   ${book.format==='PDF'?iconBtn('pencil','Sayfaya çiz','reader-draw','aria-pressed="false"')+iconBtn('undo-2','Son çizgiyi geri al','reader-ink-undo'):''}
   ${iconBtn('scan','Alanı karta gönder','reader-crop')}
   ${iconBtn('list',t('İçindekiler'),'reader-panel','data-value="toc" aria-pressed="false"')}
   ${iconBtn('search',t('Kitapta ara'),'reader-panel','data-value="search" aria-pressed="false"')}
   ${iconBtn('notebook-pen',t('Notlar ve yer imleri'),'reader-panel','data-value="marks" aria-pressed="false"')}
   ${iconBtn('bookmark-plus',t('Yer imi ekle'),'reader-bookmark')}
   ${iconBtn('headphones',t('Sesli oku'),'reader-audio','aria-pressed="false"')}
   ${iconBtn('languages',t('Çevrimiçi çeviri'),'reader-translate',`aria-pressed="${!!this.settings.hoverTranslation}"`)}
   ${iconBtn('sunset',t('Gece ışığı'),'night-light',`aria-pressed="${+document.documentElement.dataset.warmth>0}"`)}
   ${iconBtn('type',t('Okuma ayarları'),'reader-settings')}
   ${iconBtn('maximize',t('Odak modu'),'reader-focus','aria-pressed="false"')}
   </div></header>
   <main class="reader-main"><aside class="reader-panel" aria-label="${escapeHtml(t('Kitap paneli'))}" hidden></aside>
   <div class="viewport" aria-busy="true" tabindex="0" aria-label="${escapeHtml(t('Kitap sayfası'))}"><div class="reader-status">${escapeHtml(t('Kitap açılıyor…'))}</div></div></main>
   <footer class="reader-footer"><div class="location"></div><div class="bar" aria-hidden="true"><i></i></div>
   <div class="footer-controls">${iconBtn('undo-2',t('Önceki okuma yerine dön'),'reader-return','hidden')}${['PDF','CBZ','DJVU'].includes(book.format)?`<select class="fit-choice" aria-label="${escapeHtml(t('Sayfa ölçeği'))}"><option value="page">${escapeHtml(t('Tüm sayfayı sığdır'))}</option>${book.format==='PDF'?`<option value="reading">${escapeHtml(t('Okuma boyutu'))}</option><option value="flow">${escapeHtml(t('Akıcı metin'))}</option>`: ''}<option value="width">${escapeHtml(t('Genişliğe sığdır'))}</option></select>`:''}${iconBtn('chevron-left',t('Önceki sayfa'),'reader-prev')}${iconBtn('hash',t('Sayfaya veya bölüme git'),'reader-jump')}${iconBtn('chevron-right',t('Sonraki sayfa'),'reader-next')}</div></footer>
   ${iconBtn('minimize',t('Odak modundan çık'),'reader-focus','hidden')}
   <div class="selection-popover" hidden></div></div>`;
  this.root=this.app.querySelector('.reader');
  this.view=this.root.querySelector('.viewport');
  const fit=this.root.querySelector('.fit-choice');
  if(fit){
   fit.value=this.pageFit;
   fit.onchange=()=>{this.context.save({settings:{...this.settings,[book.format==='PDF'?'pdfFit':'pageFit']:fit.value}});if(this.doc)this.go(this.unit,this.position());};
  }
  this.panelNode=this.root.querySelector('.reader-panel');
  this.popover=this.root.querySelector('.selection-popover');
  this.popover.onpointerdown=e=>e.preventDefault();
  this.view.addEventListener('copy',e=>{
   if(!getSelection()?.isCollapsed){this.showSelection();if(!this.popover.hidden&&this.markSelected){e.clipboardData.setData('text/plain',this.markSelected.displayQuote||this.markSelected.quote);e.preventDefault();}}
  });
  const exit=this.root.querySelector('.reader > [data-action="reader-focus"]');
  exit.classList.add('exit-focus');
  this.exit=exit;
  this.applyStyle();
  this.view.addEventListener('scroll',()=>{
   this.hideTooltip();
   this.popover.hidden=true;
   if(this.loading||this.closed) return;
   this.updateFooter();
   clearTimeout(this.saveTimer);
   this.saveTimer=setTimeout(()=>this.persist(),160);
  },{passive:true});
  this.selectionChanged=()=>{clearTimeout(this.selectionTimer);this.selectionTimer=setTimeout(()=>{if(!this.closed&&!document.querySelector('dialog[open]'))this.showSelection();},85)};
  document.addEventListener('selectionchange',this.selectionChanged);
  this.view.addEventListener('pointerup',()=>requestAnimationFrame(()=>this.showSelection()));
  this.view.addEventListener('keyup',()=>this.showSelection());
  this.view.addEventListener('pointermove',event=>this.noteHover(event));
  this.view.addEventListener('pointerleave',()=>this.hideTooltip());
  this.view.addEventListener('click',event=>{
   const link=event.target.closest('a[data-chapter]');
   if (link) {
    event.preventDefault();
    this.jumpTo(Number(link.dataset.chapter),{anchor:link.dataset.anchor});
    return;
   }
   if (!window.getSelection()?.isCollapsed) return;
   const target=this.hitNote(event);
   if (target) this.editMark(target.mark);
  });
  this.popover.addEventListener('pointerdown',event=>event.preventDefault());
  this.resize=new ResizeObserver(entries=>{
   this.view.style.setProperty("--viewport-height",this.view.clientHeight+"px");
   if(!this.sheet&&['comic','pdf'].includes(this.doc?.type)&&this.renderedArea!==this.areaKey()&&!this.loading){
    clearTimeout(this.resizeTimer);
    this.resizeTimer=setTimeout(()=>{if(!this.closed&&!this.loading&&this.renderedArea!==this.areaKey())this.go(this.unit,this.position());},90);
   }
  });
  this.resize.observe(this.view);
  this.translator=hoverTranslator(this);
 }
 areaKey(){
  return [this.view.clientWidth,this.view.clientHeight,devicePixelRatio,this.comicMode,this.pageFit,this.pageFit==='reading'?this.settings.size:0,this.doc?.type==='pdf'&&!!this.settings.sharpText].join('/');
 }
 applyStyle(restore=false) {
  if (!this.view) return;
  const position=restore&&!this.loading?this.position():null;
  const setting=this.settings;
  if(setting.ruler||(setting.advanced&&setting.sessionMinutes)){
   this.labs??=readingTools(this);this.labs.sync(setting);
  }else if(this.labs){this.labs.dispose();this.labs=null;}
  this.view.dataset.sharp=String(!!setting.sharpText);
  this.translator?.hide();
  this.root.querySelector('[data-action=reader-translate]')?.setAttribute('aria-pressed',String(!!setting.hoverTranslation));
  this.view.dataset.paper=setting.paper;
  const families={serif:'Georgia,"Reader Serif"',noto:'"Reader Serif",Georgia',sans:'Manrope,"Reader Sans"',mono:'Consolas,"Reader Mono"'};
  const generic={sans:'sans-serif',mono:'monospace'}[setting.font]||'serif';
  this.view.style.setProperty('--read-font',(families[setting.font]||families.serif)+',var(--glyph-fallback),'+generic);
  this.view.style.setProperty('--read-size',setting.size+'px');
  this.view.style.setProperty('--read-width',setting.width+'px');
  this.view.style.setProperty('--word-space',(setting.wordSpace||0)+'em');
  this.view.style.setProperty('--tracking',(setting.tracking||0)+'em');
  this.view.style.setProperty('--read-line',setting.line);
  const article=this.view.querySelector('.article');
  if(article) article.dataset.layout=setting.layout;
  if(position&&['comic','pdf'].includes(this.doc?.type)&&this.renderedArea!==this.areaKey()){
   this.go(this.unit,position);
  }else if(position)this.seek(position);
 }
 showError(message){
  if(this.closed) return;
  this.view.setAttribute('aria-busy','false');
  this.view.innerHTML=`<div class="reader-status">${escapeHtml(message)}</div>`;
  this.loading=true;
 }
 async go(nearest,position={}) {
  if(!this.doc||this.closed) return;
  this.flushInk?.();this.flushInk=null;this.cancelCapture?.();
  this.flushSheet?.();this.flushSheet=null;
  this.pageWork?.abort();
  this.pageWork=new AbortController();
  const signal=this.pageWork.signal;
  const token=++this.serial;
  this.view.setAttribute('aria-busy','true');
  this.loading=true;
  this.hideTooltip();
  this.popover.hidden=true;
  this.markSelected=null;
  this.searchRange=null;
  this.noteTargets=[];
  this.content=null;
  clearTimeout(this.saveTimer);
  this.clearHighlights();
  this.translator?.hide();
  this.unit=clamp(nearest,0,this.doc.labels.length-1);
  if(this.spreads&&this.unit>0&&this.unit%2===0)this.unit--;
  const unit=this.unit;
  this.pageCount=this.spreads&&unit>0&&unit+1<this.doc.labels.length?2:1;
  this.sheet=position.sheet&&(this.book.sheets||[]).find(s=>s.id===position.sheet);
  this.root.classList.toggle('on-insert',!!this.sheet);
  for(const canvas of this.view.querySelectorAll('.pdf-page canvas')){canvas.width=0;canvas.height=0;}
  this.view.replaceChildren();this.nodes=[];
  if(this.sheet){
   this.unit=this.sheet.unit;this.renderedArea=this.areaKey();this.loading=false;
   this.flushSheet=editSheet(this,this.sheet);this.view.scrollTop=0;
   this.view.setAttribute('aria-busy','false');
   this.refreshNavigationPanel();
   this.updateFooter();return;
  }
  const flow=this.doc.type==='pdf'&&this.pageFit==='flow';
  const holder=document.createElement(this.doc.type==='text'||flow?'article':'div');
  holder.className=this.doc.type==='text'||flow?'article':'page-wrap';
  holder.dataset.layout=this.settings.layout;holder.dataset.fit=this.pageFit;
  if(this.doc.type==='comic'){
   holder.dataset.spread=String(this.pageCount===2);
   holder.dir=this.comicMode==='manga'?'rtl':'ltr';
  }
  this.view.append(holder);
  this.updateFooter(position.percent);
  this.refreshNavigationPanel();
  try {
   const area=this.areaKey();
   let result;
   if(flow){
    result=await this.doc.reflow(unit);
    if(this.closed||token!==this.serial)return;
    if(!result){
     holder.className='page-wrap';holder.dataset.fit='page';
     result=await this.doc.render(unit,holder,'page',this.settings.size,1,this.settings.sharpText,signal);
     if(this.closed||token!==this.serial)return;
     const notice=document.createElement('small');notice.className='scan-notice';notice.textContent=t('Bu sayfa görsel olarak gösteriliyor.');holder.append(notice);
    }
   }else result=await this.doc.render(unit,holder,this.pageFit,this.settings.size,this.pageCount,this.settings.sharpText,signal);
   if (this.closed||token!==this.serial) return;
   if(holder.className==='article') {
    holder.replaceChildren(result);
    holder.getBoundingClientRect(); // Start font layout before restoring the saved passage.
    await Promise.race([Promise.allSettled([document.fonts.ready,...[...holder.querySelectorAll('img[src]')].map(img=>img.decode())]),new Promise(resolve=>setTimeout(resolve,550))]);
    this.content=holder;
   } else {
    this.content=result;
   }
   await frame();
   if(this.closed||token!==this.serial) return;
   this.renderedArea=area;
   if(['comic','pdf'].includes(this.doc.type)&&area!==this.areaKey()){await this.go(unit,position);return;}
   this.restorePDFMark=this.doc.textPage?(await this.doc.textPage(unit)).restore:null;
   if(this.closed||token!==this.serial)return;
   if(position.highlight&&this.restorePDFMark){const mark=this.restorePDFMark(position.highlight);position={...position,highlight:mark,offset:mark.start};}
   if(this.doc.type==='pdf')mountInk(this);
   this.nodes=textNodes(this.content);
   const sample=this.nodes.slice(0,400).map(x=>x.node.data).join(' ');
   this.pageLanguage=detectLanguage(sample,knownLanguage(this.doc.chapterLanguage?.(unit))||knownLanguage(this.doc.language)||this.lastLanguage);
   if(this.pageLanguage)this.lastLanguage=this.pageLanguage;
   this.chapterWords=0;
   if(this.settings.advanced&&this.settings.readingWpm&&this.content&&this.doc.type!=='comic'){
    const text=this.content.innerText||'';
    const segmenter=new Intl.Segmenter(this.pageLanguage||undefined,{granularity:'word'});
    for(const segment of segmenter.segment(text))if(segment.isWordLike)this.chapterWords++;
   }
   this.loading=false;
   if(this.context.peek&&position.highlight){
    const m=position.highlight, text=this.content?.textContent||'';
    if(typeof m.start!=='number'||text.slice(m.start,m.end)!==m.quote){
     let match=text.indexOf((m.left||'')+m.quote+(m.right||''));
     if(match>=0)match+=(m.left||'').length;
     else match=text.indexOf(m.quote);
     if(match>=0){m.start=match;m.end=match+m.quote.length;}else{position.highlight=null;toast(t('Kaynak bulunamadı.'));}
    }
   }
   this.seek(position);
   if(position.highlight) this.searchRange=rangeAt(this.nodes,position.highlight.start,position.highlight.end);
   this.paintMarks();
   this.updateFooter();
   this.view.setAttribute('aria-busy','false');
   this.translator?.refresh();
  } catch(error) {
   if(!this.closed&&token===this.serial) this.showError(error.message||t('Bu bölüm açılamadı.'));
  }
 }
 jumpTo(unit,position={}){
  if(!this.loading){this.jumps.push(this.position());if(this.jumps.length>24)this.jumps.shift();}
  this.navigateTo(unit,position);
 }
 navigateTo(unit,position={}) {
  this.stopAudio();
  if (!this.loading) this.persist();
  this.go(unit,position).then(()=>{if(!this.closed&&this.unit===unit)this.persist();});
 }
 scrollRange(range) {
  const box=range?.getBoundingClientRect();
  if(!box||(!box.width&&!box.height)) return false;
  const top=this.view.getBoundingClientRect().top;
  this.view.scrollTop+=box.top-top-38;
  return true;
 }
 seek(position) {
  this.view.scrollTop=0;
  const extent=this.maxScroll();
  if (!position.highlight && position.fraction && Math.abs(position.extent-extent)<3) {
   this.view.scrollTop=position.fraction*extent;
   return;
  }
  if (position.anchor && this.content) {
   const el=[...this.content.querySelectorAll('[id],[name]')].find(node=>node.id===position.anchor||node.getAttribute('name')===position.anchor);
   if(el) {this.view.scrollTop=el.getBoundingClientRect().top-this.view.getBoundingClientRect().top-24;return;}
  }
  if (this.content?.classList.contains('article') && position.offset>0 && position.fraction<.98) {
   const range=rangeAt(this.nodes,position.offset,position.offset+1);
   if(this.scrollRange(range)) return;
  }
  if(position.highlight && this.scrollRange(rangeAt(this.nodes,position.highlight.start,position.highlight.end))) return;
  this.view.scrollTop=position.fraction*this.maxScroll() || 0;
 }
 maxScroll() {return Math.max(0,this.view.scrollHeight-this.view.clientHeight);}
 firstOffset() {
  if(!this.view.scrollTop||!this.content?.classList.contains('article')||!this.nodes.length) return 0;
  const rect=this.content.getBoundingClientRect();
  const viewport=this.view.getBoundingClientRect();
  const left=Math.max(rect.left,viewport.left)+6;
  for (const y of [16,27,42,58,80]) {
   const caret=document.caretRangeFromPoint?.(left,viewport.top+y);
   if(caret?.startContainer.nodeType===Node.TEXT_NODE && this.content.contains(caret.startContainer)) {
    const entry=this.nodes.find(x=>x.node===caret.startContainer);
    if(entry) return entry.start+caret.startOffset;
   }
  }
  for(const item of this.nodes) {
   const range=new Range();
   range.selectNode(item.node);
   if(range.getBoundingClientRect().bottom>=viewport.top+12) return item.start;
  }
  return 0;
 }
 position(){
  const extent=this.maxScroll();
  const fraction=extent>0?clamp(this.view.scrollTop/extent,0,1):0;
  const offset=this.firstOffset();
  const count=this.doc?.labels.length||1;
  const percent=this.completed?1:Math.min(.999,(this.unit+fraction*.99)/count);
  return {unit:this.unit,sheet:this.sheet?.id,offset,fraction,percent,extent};
 }
 persist(){
  if (this.loading||!this.doc||this.closed) return;
  const position=this.position();
  if (position.unit===this.doc.labels.length-1&&position.fraction>=.997&&this.maxScroll()>5) {
   this.completed=true;
   position.percent=1;
  }
  const key=JSON.stringify(position);
  if (this.previous===key) return;
  this.previous=key;
  this.context.save({bookId:this.book.id,progress:position});
  this.updateFooter(position.percent);
 }
 updateFooter(percent) {
  if(!this.doc) return;
  const extent=this.maxScroll();
  const count=this.doc.labels.length||1;
  percent??=this.completed?1:Math.min(.999,(this.unit+(extent?this.view.scrollTop/extent:0)*.99)/count);
  this.root.querySelector('[data-action=reader-return]').hidden=!this.jumps.length;
  const pageType=this.doc.type==='text'?t('Bölüm'):t('Sayfa');
  const location=this.root.querySelector('.location');
  const lastUnit=this.unit+(this.pageCount||1)-1;
  const pageLabel=lastUnit===this.unit?String(this.unit+1):`${this.unit+1}–${lastUnit+1}`;
  location.textContent=`${pageType} ${pageLabel} / ${this.doc.labels.length}  ·  ${readPercent(percent??this.position().percent)}%`;
  if(this.sheet)location.textContent=t('Not sayfası')+' · '+this.doc.labels[this.unit];
  if(!this.sheet&&!this.loading&&this.settings.advanced&&this.settings.readingWpm&&this.chapterWords){
   const remaining=1-this.view.scrollTop/Math.max(1,this.view.scrollHeight);
   const minutes=Math.max(1,Math.ceil(this.chapterWords*remaining/this.settings.readingWpm));
   const estimate=document.createElement('span');estimate.className='reader-estimate';
   estimate.textContent=t(this.doc.type==='pdf'?'Sayfada yaklaşık {0} dk':'Bölümde yaklaşık {0} dk',minutes);
   location.append(estimate);
  }
  const bar=this.root.querySelector('.bar i');
  bar.style.width=readPercent(percent??this.position().percent)+'%';
  this.root.querySelector('[data-action="reader-prev"]').disabled=this.unit===0&&this.view.scrollTop<1;
  const next=this.root.querySelector('[data-action="reader-next"]');
  const done=lastUnit===this.doc.labels.length-1&&this.view.scrollTop+2>=this.maxScroll();
  next.title=done?t('Okumayı tamamla'):t('Sonraki sayfa');
  next.setAttribute('aria-label',next.title);
  next.innerHTML=icon(done?'check':'chevron-right');
  next.disabled=done&&this.completed;
  if(this.book.sheets?.length){
   const previous=adjacentInsert(this.book.sheets,this.unit,this.sheet,-1),ahead=adjacentInsert(this.book.sheets,this.unit,this.sheet,1);
   const valid=x=>x&&x.unit>=0&&x.unit<this.doc.labels.length;
   if(valid(previous))this.root.querySelector('[data-action=reader-prev]').disabled=false;
   if(this.sheet)this.root.querySelector('[data-action=reader-prev]').disabled=!valid(previous);
   if(valid(ahead)){next.disabled=false;next.title=t('Sonraki sayfa');next.setAttribute('aria-label',next.title);next.innerHTML=icon('chevron-right');}
  }
  if(this.doc.type==='comic'){
   const rtl=this.comicMode==='manga',controls=this.root.querySelector('.footer-controls');
   controls.classList.toggle('manga-order',rtl);
   this.root.querySelector('[data-action="reader-prev"]').innerHTML=icon(rtl?'chevron-right':'chevron-left');
   if(!done)next.innerHTML=icon(rtl?'chevron-left':'chevron-right');
  }
 }
 step(direction) {
  if(!this.doc||this.closed) return;
  const top=this.view.scrollTop;
  const limit=this.maxScroll();
  const step=Math.max(50,this.view.clientHeight-66);
  if(!this.loading&&((direction>0&&top+2<limit)||(direction<0&&top>2))) {
   this.view.scrollTop+=step*direction;
   return;
  }
  if(this.book.sheets?.length){
   const dest=adjacentInsert(this.book.sheets,this.unit,this.sheet,direction);
   if(dest&&dest.unit>=0&&dest.unit<this.doc.labels.length){this.navigateTo(dest.unit,{...dest,fraction:direction<0?1:0});return;}
   if(this.sheet){if(direction>0){this.completed=true;this.persist();this.updateFooter();}return;}
  }
  let next=this.unit+direction;
  if(this.spreads){
   next=direction>0?this.unit+(this.pageCount||1):this.unit===0?-1:Math.max(0,this.unit-2);
  }
  if(next>=0&&next<this.doc.labels.length) {
   this.navigateTo(next,{fraction:direction<0?1:0});
  } else if (direction>0&&!this.completed&&!this.loading) {
   this.completed=true;
   this.persist();
   toast(t('Okuma tamamlandı.'));
  }
 }
 clearHighlights(){
  if(CSS.highlights) for(const name of [...Object.keys(colors),'search']) CSS.highlights.delete('ink-'+name);
 }
 paintMarks(){
  this.clearHighlights();
  this.noteTargets=[];
  if(!this.content||!this.nodes.length) return;
  const grouped={};
  for(const saved of this.book.marks) {
   const mark=this.restorePDFMark?this.restorePDFMark(saved):saved;
   if(mark.unit!==this.unit||['bookmark','ink'].includes(mark.kind)) continue;
   let {start,end}=mark;
   if(this.content.textContent.slice(start,end)!==mark.quote) {
    const match=this.content.textContent.indexOf(mark.quote,Math.max(0,start-40));
    if(match<0) continue;
    start=match;end=match+mark.quote.length;
   }
   const range=rangeAt(this.nodes,start,end);
   if(!range) continue;
   (grouped[mark.color]??=[]).push(range);
   if(mark.note) this.noteTargets.push({range,mark});
  }
  if (this.searchRange) grouped.search=[this.searchRange];
  if(CSS.highlights) for(const [color,ranges] of Object.entries(grouped)) CSS.highlights.set('ink-'+color,new Highlight(...ranges));
 }
 showSelection(){
  if(this.loading||!this.content) return;
  const selection=window.getSelection();
  if(!selection?.rangeCount||selection.isCollapsed) {this.popover.hidden=true;return;}
  const range=selection.getRangeAt(0);
  if(!this.content.contains(range.startContainer)||!this.content.contains(range.endContainer)) {this.popover.hidden=true;return;}
  const start=offsetAt(this.content,range.startContainer,range.startOffset);
  const end=offsetAt(this.content,range.endContainer,range.endOffset);
  const quote=this.content.textContent.slice(start,end);
  if(!quote.trim()) {this.popover.hidden=true;return;}
  const rect=range.getBoundingClientRect();
  if(!rect.width) return;
  let displayQuote;
  if(this.doc.type==='pdf'||this.content.classList.contains('article')){
   const fragment=range.cloneContents();
   for(const br of fragment.querySelectorAll('br,.pdf-word-break'))br.replaceWith(' ');
   for(const p of fragment.querySelectorAll('p'))p.append(' ');
   const visible=fragment.textContent.replace(/\s+/gu,' ').trim();
   if(visible&&visible!==quote.trim())displayQuote=visible;
  }
  this.markSelected={start,end,quote,displayQuote,unit:this.unit};
  this.hideTooltip();
  this.popover.innerHTML=`${actionBtn('copy','Kopyala','reader-copy')}${actionBtn('languages','Çevir','reader-selection-translate')}${actionBtn('highlighter',t('Vurgula'),'reader-highlight')}${actionBtn('sticky-note',t('Not ekle'),'reader-note')}${actionBtn('layers',t('Tekrara gönder'),'reader-study')}
   ${this.settings.advanced?actionBtn('file-plus',t('Araya not sayfası ekle'),'reader-sheet-quote'):''}
   ${this.settings.advanced?actionBtn('image',t('Alıntı baskısı'),'reader-print'):''}
   ${this.settings.advanced&&quote.trim().length<=120?actionBtn('search',t('Diğer kullanımlar'),'reader-concordance'):''}
   ${quote.trim().length<=80&&!/\s/.test(quote.trim())?actionBtn('book-open',t('Sözlük'),'reader-dictionary'):''}`;
  this.popover.hidden=false;
  this.popover.style.left=clamp(rect.left+rect.width/2-this.popover.offsetWidth/2,7,innerWidth-this.popover.offsetWidth-7)+'px';
  this.popover.style.top=clamp(rect.top-45,7,innerHeight-this.popover.offsetHeight-7)+'px';
 }
 hitNote(event) {
  return this.noteTargets.find(({range})=>matches(range,event.clientX,event.clientY));
 }
 noteHover(event) {
  if(!this.popover.hidden) return;
  const target=this.hitNote(event);
  if(!target) {this.hideTooltip();return;}
  this.tooltip.textContent=target.mark.note;
  this.tooltip.hidden=false;
  this.tooltip.style.left=clamp(event.clientX+13,4,innerWidth-this.tooltip.offsetWidth-6)+'px';
  this.tooltip.style.top=clamp(event.clientY+16,4,innerHeight-this.tooltip.offsetHeight-6)+'px';
 }
 hideTooltip(){this.tooltip.hidden=true; this.tooltip.textContent="";}
 markBase(kind,selected) {
  const pos=this.position();
  return {id:crypto.randomUUID(),kind,color:kind==='bookmark'?'':'amber',quote:selected?.quote||'',displayQuote:selected?.displayQuote,note:'',
   unit:this.unit,unitLabel:this.doc.labels[this.unit],start:selected?.start??pos.offset,end:selected?.end??pos.offset,
   fraction:pos.fraction,created:Date.now()};
 }
 updateMark(mark){
  this.context.save({bookId:this.book.id,mark});
  this.paintMarks();
  if(this.panel==='marks')this.renderPanel();
 }
 async editMark(mark,addNote=!!mark.note) {
  this.hideTooltip();
  this.popover.hidden=true;
  window.getSelection()?.removeAllRanges();
  let chosen=mark.color||'amber';
  const bookmark=mark.kind==='bookmark';
  const choose=bookmark?'':`<div class="row" aria-label="${escapeHtml(t('Vurgu rengi'))}">${Object.entries(colors).map(([key,value],i)=>`<button type="button" data-color="${key}" class="color-option" title="${[t('Altın'),t('Gül'),t('Nane'),t('Mavi')][i]}" aria-label="${[t('Altın'),t('Gül'),t('Nane'),t('Mavi')][i]}" aria-pressed="${key===chosen}" style="--swatch:${value}"></button>`).join('')}</div>`;
  const pending=modal(bookmark?t('Yer imi'):addNote?t('Not'):t('Vurgu'),`
   ${mark.quote?`<blockquote class="dialog-quote">${escapeHtml(mark.displayQuote||mark.quote)}</blockquote>`:''}${choose}
   <label for="note-text">${bookmark?t('Yer imi adı'):t('Not veya anlam')}</label>
   <textarea id="note-text" name="note" class="dialog-text" rows="${bookmark?2:4}" maxlength="8000" ${addNote?'autofocus':''}>${escapeHtml(mark.note)}</textarea>`);
  document.querySelectorAll('#dialog [data-color]').forEach(button=>button.onclick=()=>{
   chosen=button.dataset.color;
   button.parentNode.querySelectorAll('button').forEach(x=>x.setAttribute('aria-pressed',String(x===button)));
  });
  const value=await pending;
  if(!value||this.closed) return;
  const note=value.note.trim();
  this.updateMark({...mark,color:bookmark?'':chosen,note,kind:bookmark?'bookmark':note?'note':'highlight'});
  toast(bookmark?t('Yer imi kaydedildi.'):note?t('Not kaydedildi.'):t('Vurgu kaydedildi.'));
 }
 changePanel(panel) {
  this.panel=this.panel===panel?'':panel;
  this.panelNode.hidden=!this.panel;
  this.root.querySelector('.reader-main').classList.toggle('with-panel',!!this.panel);
  this.root.querySelectorAll('.reader-top [data-action="reader-panel"]').forEach(btn=>btn.setAttribute('aria-pressed',String(btn.dataset.value===this.panel)));
  if(this.panel) this.renderPanel();
  if(this.panel==='search') this.panelNode.querySelector('input')?.focus();
 }
 refreshNavigationPanel(){
  if(!this.panel)return;
  if(this.panel!=='toc'||!this.panelNode.querySelector('[data-action=reader-unit]')){this.renderPanel();return;}
  for(const old of this.panelNode.querySelectorAll('[aria-current=true]'))old.removeAttribute('aria-current');
  for(const current of this.panelNode.querySelectorAll('[data-action=reader-unit][data-value="'+this.unit+'"]'))current.setAttribute('aria-current','true');
 }
 renderPanel(){
  if(!this.panel) return;
  const tabs=[['toc',t('İçerik')],['marks',t('İşaretler')],['search',t('Arama')]];
  const header=`<div class="panel-tabs">${tabs.map(([id,label])=>`<button data-action="reader-panel-tab" data-value="${id}" aria-pressed="${this.panel===id}">${escapeHtml(t(label))}</button>`).join('')}</div>`;
  let content='';
  if (!this.doc) content=`<p class="muted">${escapeHtml(t('Kitap açılıyor…'))}</p>`;
  else if (this.panel==='toc') {
   const entries=this.doc.toc?.length?this.doc.toc:this.doc.labels.map((label,unit)=>({label,unit}));
   content=entries.map(({label,unit,anchor,level})=>`<button class="panel-link" style="padding-left:${8+Math.min(level||0,6)*10}px" data-action="reader-unit" data-value="${unit}" data-id="${escapeHtml(anchor||'')}" ${this.unit===unit?'aria-current="true"':''}>${escapeHtml(label)}</button>`).join('');
  } else if (this.panel==='marks') {
   const marks=[...this.book.marks].sort((a,b)=>a.unit-b.unit||a.start-b.start);
   const sheets=(this.book.sheets||[]).slice().sort((a,b)=>a.unit-b.unit||Number(b.before)-Number(a.before)||a.created-b.created);
   const listing=sheets.map(s=>`<div class="mark-line"><button class="panel-link" data-action="reader-sheet-open" data-id="${escapeHtml(s.id)}">${escapeHtml(s.title||t('Not sayfası'))}<small>${escapeHtml(this.doc.labels[s.unit]||'')}</small></button>${iconBtn('trash-2',t('Sil'),'reader-sheet-delete',`data-id="${escapeHtml(s.id)}"`)}</div>`).join('');
   content=actionBtn('plus',t('Araya not sayfası ekle'),'reader-sheet-new')+listing+(marks.map(mark=>`<div class="mark-line" style="--swatch:${colors[mark.color]||'var(--bright)'}">
    <button class="panel-link" data-action="reader-mark-jump" data-id="${escapeHtml(mark.id)}">${escapeHtml(mark.note||mark.quote||markLabel(mark))}<small>${escapeHtml(mark.unitLabel)} · ${markLabel(mark)}</small></button>
    ${mark.quote?iconBtn('layers',t('Tekrara gönder'),'reader-mark-study',`data-id="${escapeHtml(mark.id)}"`):''}
    ${iconBtn('pencil',t('İşareti düzenle'),'reader-mark-edit',`data-id="${escapeHtml(mark.id)}"`)}
    ${iconBtn('trash-2',t('İşareti sil'),'reader-mark-delete',`data-id="${escapeHtml(mark.id)}"`)}</div>`).join('')||`<p class="muted">${escapeHtml(t('Metin seçerek işaret ekle. Yer imi için üstteki yer imi düğmesini kullan.'))}</p>`);
  } else {
   content=this.doc.type==='comic'?`<p class="muted">${escapeHtml(t('Bu çizgi romanda aranabilir metin katmanı yok.'))}</p>`:`<form class="panel-search"><input type="search" required maxlength="120" aria-label="${escapeHtml(t('Kitapta ara'))}" placeholder="${escapeHtml(t('Sözcük veya ifade'))}" value="${escapeHtml(this.resultText)}">
    <button class="icon-button" type="submit" aria-label="${escapeHtml(t('Ara'))}">${icon('search')}</button></form>
    <div class="stack" id="book-results"></div>`;
  }
  this.panelNode.innerHTML=header+`<div class="panel-body">${content}</div>`;
  this.panelNode.querySelector('form')?.addEventListener('submit',event=>{
   event.preventDefault();
   this.find(event.currentTarget.querySelector('input').value);
  });
  this.renderResults();
 }
 renderResults() {
  const node=this.panelNode.querySelector('#book-results');
  if(!node) return;
  node.innerHTML=this.searching?`<p class="muted">${escapeHtml(t('Aranıyor…'))}</p>`:!this.resultText?'':this.results.length?
   this.results.map((item,index)=>`<button class="panel-link" data-action="reader-result" data-value="${index}">${escapeHtml(item.snippet)}<small>${escapeHtml(this.doc.labels[item.unit])}</small></button>`).join(''):
   `<p class="muted">${escapeHtml(t('Sonuç bulunamadı.'))}</p>`;
 }
 async find(text){
  const term=text.trim();
  if(!term||!this.doc?.getText) return;
  const serial=++this.searchSerial;
  this.resultText=term;
  this.results=[];
  this.searching=true;
  this.renderResults();
  const escaped=term.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
  const re=new RegExp(escaped,'giu');
  for(let unit=0;unit<this.doc.labels.length&&this.results.length<100;unit++){
   if(this.closed||this.searchSerial!==serial) return;
   let text,anchor;
   try {
    if(this.doc.passage){({text,anchor}=await this.doc.passage(unit));}
    else text=await this.doc.getText(unit);
   }catch{continue;}
   if(this.closed||this.searchSerial!==serial) return;
   for(const match of text.matchAll(re)){
    const start=match.index;
    const end=start+match[0].length;
    this.results.push({unit,start:anchor?anchor(start):start,end:anchor?anchor(end):end,snippet:text.slice(Math.max(0,start-33),Math.min(text.length,end+36)).replace(/\s+/g,' ')});
    if(this.results.length>=100)break;
   }
  }
  this.searching=false;
  this.renderResults();
 }
 toggleFocus(){
  const active=this.root.classList.toggle('focus');
  this.exit.hidden=!active;
  this.root.querySelector('.reader-top [data-action="reader-focus"]').setAttribute('aria-pressed',String(active));
 }
 async toggleAudio(){
  if(this.audio){this.stopAudio();return;}
  if(!this.doc?.getText||this.loading) {toast(t('Bu sayfada sesli okunabilecek metin yok.'));return;}
  const controller=new AbortController();
  this.audio=controller;
  const button=this.root.querySelector('[data-action="reader-audio"]');
  button.setAttribute('aria-pressed','true');
  button.setAttribute('aria-label',t('Sesli okumayı durdur'));
  button.title=t('Sesli okumayı durdur');
  const language=this.readLanguage();
  const voices=window.speechSynthesis?.getVoices().filter(voice=>voice.localService)||[];
  const preferred=voices.find(x=>x.lang.toLowerCase().startsWith(language.toLowerCase().split('-')[0]));
  const voice=preferred;
  let unit=this.unit;
  const selected=window.getSelection()?.toString().trim();
  try {
   while(unit<this.doc.labels.length&&!controller.signal.aborted) {
    const offset=this.position().offset;
    let text=selected;
    if(!text&&this.doc.passage)text=(await this.doc.passage(unit)).text;
    else if(!text&&this.doc.type==='text'&&this.content)text=offset?this.content.textContent.slice(offset):this.content.innerText;
    else if(!text)text=await this.doc.getText(unit);
    if(controller.signal.aborted) break;
    if(!text.trim()) {toast(t('Bu sayfada sesli okunabilecek metin yok.'));break;}
    const pieces=text.match(/[\s\S]{1,360}(?:[.!?…]\s+|\s|$)|[\s\S]{1,360}/gu)||[];
    for(const piece of pieces) {
     if(controller.signal.aborted)break;
     if(voice) {
      await new Promise((resolve,reject)=>{
       const item=new SpeechSynthesisUtterance(piece);
       item.voice=voice;
       item.lang=voice.lang;
       item.rate=this.settings.rate;
       const finish=(error)=>{
        controller.signal.removeEventListener('abort',cancelled);
        if(error&&!controller.signal.aborted)reject(new Error(t('Sistem sesi başlatılamadı.')));
        else resolve();
       };
       const cancelled=()=>finish(false);
       item.onend=()=>finish(false);
       item.onerror=()=>finish(true);
       controller.signal.addEventListener('abort',cancelled,{once:true});
       speechSynthesis.speak(item);
      });
     } else if (this.context.native) {
      await api('speech',{text:piece,lang:language,rate:this.settings.rate},{signal:controller.signal});
     } else {throw new Error(t('Çevrimdışı konuşma sesi bulunamadı.'));}
    }
    if(selected||controller.signal.aborted)break;
    unit++;
    if(unit<this.doc.labels.length){this.persist();await this.go(unit);}
    else {this.completed=true;this.persist();}
   }
  } catch(error) {
   if(!controller.signal.aborted) toast(error.message);
  } finally {
   if(this.audio===controller)this.stopAudio();
  }
 }
 stopAudio(){
  this.audio?.abort();
  this.audio=null;
  window.speechSynthesis?.cancel();
  const button=this.root?.querySelector('[data-action="reader-audio"]');
  button?.setAttribute('aria-pressed','false');
  button?.setAttribute('aria-label',t('Sesli oku'));
  if(button)button.title=t('Sesli oku');
 }
 async handleAction(action,value,id){
  const mark=id&&this.book.marks.find(m=>m.id===id);
  switch(action) {
  case 'reader-copy':{
   const text=this.markSelected?.displayQuote||this.markSelected?.quote;
   if(text){await (window.murekkepCopy?window.murekkepCopy(text):navigator.clipboard.writeText(text));this.popover.hidden=true;}break;
  }
  case 'reader-selection-translate':{
   const text=this.markSelected?.displayQuote||this.markSelected?.quote;if(!text)break;
   const target=this.settings.translationTarget||'tr',source=this.settings.sourceOverride&&this.settings.translationSource||'auto';
   const pending=modal('Çevir',`<blockquote class="dialog-quote">${escapeHtml(text)}</blockquote><p><small>Google Translate → ${escapeHtml(target.toUpperCase())}</small></p><p class="selection-result" role="status">${escapeHtml(t('Aranıyor…'))}</p>`,'Kapat');
   const result=document.querySelector('.selection-result');
   try{if([...text].length>4000)throw Error(t('En fazla 4000 karakter seç.'));result.textContent=await api('translate',{word:text,source,target,selection:true});}catch(e){result.textContent=e.message||t('Çeviri şu anda kullanılamıyor.');}
   await pending;break;
  }
  case 'reader-draw':await changeInk(this);break;
  case 'reader-ink-undo':{
   const last=this.book.marks.filter(m=>m.kind==='ink'&&m.unit===this.unit).at(-1);
   if(last){await this.context.save({bookId:this.book.id,deleteMark:last.id});this.view.querySelector('.page-ink polyline:last-child')?.remove();}break;
  }
  case 'reader-crop':if(!this.loading)captureArea(this);break;
  case 'reader-sheet-new':case 'reader-sheet-quote':
   if(this.doc&&!this.loading)await insertPage(this,action==='reader-sheet-quote'?this.markSelected:null);
   break;
  case 'reader-sheet-open':{
   const sheet=this.book.sheets?.find(s=>s.id===id);if(sheet)this.jumpTo(sheet.unit,{sheet:id});break;
  }
  case 'reader-sheet-source':if(this.sheet)this.jumpTo(this.unit,{offset:this.sheet.start,highlight:this.sheet});break;
  case 'reader-sheet-delete':{
   const sheet=this.book.sheets?.find(s=>s.id===id);if(!sheet||!await modal('Not sayfasını sil?',escapeHtml(sheet.title||t('Not sayfası')),'Sil'))break;
   this.flushInk?.();this.flushInk=null;this.cancelCapture?.();
  this.flushSheet?.();
   await this.context.save({bookId:this.book.id,deleteSheet:id});
   if(this.sheet?.id===id)this.navigateTo(sheet.unit);else this.renderPanel();
   break;
  }
  case 'reader-return':{
   const prev=this.jumps.pop();if(prev)this.navigateTo(prev.unit,prev);break;
  }
  case 'reader-close': this.context.close();break;
  case 'reader-panel': this.changePanel(value); break;
  case 'reader-panel-tab': if(value!==this.panel)this.changePanel(value); break;
  case 'reader-translate':this.context.save({settings:{...this.settings,hoverTranslation:!this.settings.hoverTranslation}});this.applyStyle();toast(t(this.settings.hoverTranslation?'Çevrimiçi çeviri açık.':'Çevrimiçi çeviri kapalı.'));break;
  case 'reader-settings': await this.context.openSettings(); break;
  case 'reader-focus': this.toggleFocus(); break;
  case 'reader-prev': this.step(-1); break;
  case 'reader-next': this.step(1); break;
  case 'reader-unit': this.jumpTo(Number(value),{anchor:id}); break;
  case 'reader-jump': {
   if (!this.doc) break;
   const name=this.doc.type==='text'?t('Bölüm'):t('Sayfa');
   const result=await modal(t('{0} seç',name),`<label for="jump">${name} (1–${this.doc.labels.length})</label><input autofocus required id="jump" name="jump" class="dialog-text" type="number" min="1" max="${this.doc.labels.length}" value="${this.unit+1}">`,t('Git'));
   if(result) this.jumpTo(Number(result.jump)-1);
   break;
  }
  case 'reader-bookmark':
   if (!this.loading) {this.updateMark(this.markBase('bookmark'));toast(t('Yer imi eklendi.'));}
   break;
  case 'reader-note':
  case 'reader-highlight':
   if(this.markSelected?.unit===this.unit) await this.editMark(this.markBase(action==='reader-note'?'note':'highlight',this.markSelected),action==='reader-note');
   break;
  case 'reader-print':{
   const quote=this.markSelected?.displayQuote||this.markSelected?.quote;
   if(quote&&this.settings.advanced){
    this.popover.hidden=true;
    const {quotePrint}=await import('./quote-print.mjs');
    await quotePrint(quote,this.book.title,this.doc.labels[this.unit],this.settings.readerTheme||this.settings.theme);
   }
   break;
  }
  case 'reader-concordance':{
   const term=(this.markSelected?.displayQuote||this.markSelected?.quote)?.trim();
   if(this.settings.advanced&&term){
    this.popover.hidden=true;getSelection()?.removeAllRanges();
    if(this.panel!=='search')this.changePanel('search');
    const input=this.panelNode.querySelector('input');if(input)input.value=term;
    await this.find(term);
   }
   break;
  }
  case 'reader-study':
  case 'reader-dictionary':
  case 'reader-mark-study': {
   let selected=action==='reader-mark-study'?mark:this.markSelected;
   if(!selected)break;
   if(action==='reader-mark-study'&&selected.unit!==this.unit)await this.go(selected.unit);
   if(selected.unit!==this.unit||!this.content)break;
   if(this.restorePDFMark)selected=this.restorePDFMark(selected);
   this.popover.hidden=true;
   const text=this.content.textContent, original=selected.quote.trim(),front=selected.displayQuote||original;
   const left=text.slice(Math.max(0,selected.start-240),selected.start).split(/[.!?。！？\n]/u).pop();
   const right=/[.!?。！？]\s*$/u.test(front)?'':text.slice(selected.end,selected.end+240).split(/(?<=[.!?。！？])|\n/u)[0];
   const note=this.book.marks.find(m=>m.unit===this.unit&&m.quote===selected.quote&&m.note)?.note||this.translator?.cached(front)||'';
   const start=selected.start+selected.quote.indexOf(original);
   await this.context.addSelection({front,left,right,book:this.book.title,unit:this.doc.labels[this.unit],note,
    source:{book:this.book.id,unit:this.unit,start,end:start+original.length,quote:original,fraction:this.position().fraction},language:detectLanguage(left+' '+front+' '+right,this.pageLanguage)||this.readLanguage(),lookup:action==='reader-dictionary'});
   break;
  }
  case 'reader-mark-jump':
   if(mark)this.jumpTo(mark.unit,{offset:mark.start,fraction:mark.fraction,highlight:['bookmark','ink'].includes(mark.kind)?null:mark});
   break;
  case 'reader-mark-edit': if(mark) await this.editMark(mark);break;
  case 'reader-mark-delete':
   if (mark&&await modal(t('İşareti sil'),`<p>${escapeHtml(t('Bu işaret bu kitaptan kaldırılacak.'))}</p>`,t('Sil'))) {
    this.context.save({bookId:this.book.id,deleteMark:mark.id});
    this.paintMarks();
    this.renderPanel();
   }
   break;
  case 'reader-result': {
   const result=this.results[Number(value)];
   if(result)this.jumpTo(result.unit,{offset:result.start,highlight:result});
   break;
  }
  case 'reader-audio': await this.toggleAudio();break;
  }
 }
 handleKey(event){
  if(event.key==='Escape'){
   if(!this.popover.hidden){this.popover.hidden=true;return;}
   if(this.root.classList.contains('focus')){this.toggleFocus();return;}
   if(this.panel)this.changePanel(this.panel);
   return;
  }
  if(/^(INPUT|TEXTAREA|SELECT)$/.test(event.target.tagName)) return;
  if(event.altKey&&event.key==='ArrowLeft'&&this.jumps.length){event.preventDefault();this.handleAction('reader-return');return;}
  if(event.key==='F11'){event.preventDefault();this.toggleFocus();}
  else if(event.ctrlKey&&['f','k'].includes(event.key.toLowerCase())){
   event.preventDefault();
   if(this.panel!=='search')this.changePanel('search');
   else this.panelNode.querySelector('input')?.focus();
  } else if (['ArrowLeft','ArrowRight','PageDown','PageUp'].includes(event.key)&&!event.shiftKey&&!event.ctrlKey) {
   event.preventDefault();
   const forward=this.comicMode==='manga'?'ArrowLeft':'ArrowRight';
   this.step(event.key===forward||event.key==='PageDown'?1:-1);
  }
 }
 dispose(){
  this.flushInk?.();this.flushInk=null;this.cancelCapture?.();
  this.flushSheet?.();this.pageWork?.abort();
  this.persist();
  this.closed=true;
  clearTimeout(this.saveTimer);
  clearTimeout(this.resizeTimer);
  this.stopAudio();
  document.removeEventListener('selectionchange',this.selectionChanged);clearTimeout(this.selectionTimer);
  this.translator?.dispose();this.resize?.disconnect();
  this.hideTooltip();
  this.clearHighlights();
  this.labs?.dispose();
  this.doc?.close?.();
 }
}
