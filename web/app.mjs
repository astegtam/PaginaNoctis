import {comfort,ready as comfortReady,pending as comfortPending,comfortPanel,bindComfort,resetComfort,updateComfort,readElapsed} from './comfort.mjs';
export {comfort,updateComfort,readElapsed};
import {mountRank,rankActivity,pendingRank} from './rank.mjs';
import {openSubtitles,leaveSubtitles} from './subtitles.mjs';
import {presetForm,bindPresets} from './type-presets.mjs';
import { t, setLocale, getLocale, languages, localError } from './i18n.mjs';
import {flushFocus,mountFocus,paintFocusStatus} from './focus.mjs';
import {trackReading} from './stats.mjs';
import codes from './icons.mjs';
import { renderOrganizer, addSelection, organizerAction, pendingOrganizer } from './organizer.mjs';
import {resolveBookCover} from './formats.mjs';
import { Reader } from './reader.mjs';

import {appearance} from './motion.mjs';
const effects=appearance(getLocale,()=>state?.settings?.still,still=>save({settings:{...state.settings,still}}),()=>toast(t('Kayıt başarısız.')));
const app = document.querySelector('#app');
const dialog = document.querySelector('#dialog');
const upload = document.querySelector('#upload');
const demo = {id:'demo',title:'Welcome to Pagina Noctis',author:'Pagina Noctis',language:'en',format:'TXT',added:1,hasCover:true,marks:[],progress:{}};
export const colors = {amber:'#d9ab50',rose:'#da6a80',mint:'#61ad98',blue:'#7d9ed6'};
export const escapeHtml = (value='') => String(value).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
export const icon = (name) => `<span class="icon" aria-hidden="true">${String.fromCodePoint(codes[name] || codes.circle)}</span>`;
export const iconBtn = (name,label,action,extra='') => `<button type="button" class="icon-button" aria-label="${escapeHtml(t(label))}" title="${escapeHtml(t(label))}" data-action="${action}" ${extra}>${icon(name)}</button>`;
export const actionBtn = (name,label,action,kind='',extra='') => `<button type="button" class="action ${kind}" data-action="${action}" ${extra}>${name ? icon(name) : ''}${escapeHtml(t(label))}</button>`;
export async function api(route, body, options={}) {
 const response = await fetch(`api/${route}`, {
  ...options,
  ...(body === undefined ? {} : {method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}),
 });
 if (!response.ok) {
  const err = await response.json().catch(()=>({}));
  throw new Error(localError(err.error || 'İşlem tamamlanamadı.'));
 }
 return response.json();
}
export function toast(message) {
 const node=document.createElement('div');
 node.className='toast';
 node.textContent=localError(message);
 document.querySelector('#toasts').append(node);
 setTimeout(()=>node.remove(),5200);
}
export function modal(title, body, confirm='Kaydet') {
 if (dialog.open) dialog.close();
 dialog.innerHTML=`<form><div class="dialog-head"><h2 id="dialog-title">${escapeHtml(t(title))}</h2>${iconBtn('x','Kapat','dialog-close')}</div>${body}
 <div class="dialog-actions"><button type="button" class="action ghost" data-action="dialog-close">${escapeHtml(t('Vazgeç'))}</button><button class="action primary" type="submit">${escapeHtml(t(confirm))}</button></div></form>`;
 return new Promise(resolve=>{
  dialog.addEventListener('close',()=>resolve(null),{once:true});
  dialog.querySelectorAll('[data-action="dialog-close"]').forEach(b=>b.onclick=()=>dialog.close());
  dialog.querySelector('form').onsubmit=event=>{
   event.preventDefault();
   const fields=Object.fromEntries(new FormData(event.currentTarget));
   resolve(fields);
   dialog.close();
  };
  dialog.showModal();
 });
}
let state;
export const preferences=()=>state.settings;
let native = false;
let tab = 'library';
let query = '';
let filter = 'all';
let shelf = '';
let sort = 'added';
let syncing = false;
let writes = Promise.resolve();
let reader;
let timer;
let dragDepth = 0;
let loadingSerial = 0;
const nav = {
 library:['library-big','Kütüphane'],
 notes:['notebook-pen','Notlar ve vurgular'],
 study:['layers','Tekrar'],
 subtitles:['captions','Altyazı yakala'],
 focus:['clock','Odak'],
 habits:['calendar-days','Alışkanlıklar'],
 settings:['settings-2','Ayarlar'],
};
const titleOf = name => t(nav[name][1]);
const allBooks = () => Object.values(state.books).filter(book=>book.id!=='demo').concat(state.ignored.demo ? [] : [state.books.demo || demo]);
const getBook = id => state.books[id] || (id === 'demo' && !state.ignored.demo ? demo : undefined);
const percent = book => Math.floor((book.progress?.percent||0)*100);
const normalize = text => text.toLocaleLowerCase('tr').normalize('NFD').replace(/\p{M}/gu,'').replaceAll('ı','i');
const variants=['mono','night','day'];
 let palette='',paletteWrites=Promise.resolve();
 function storePalette(value){
  palette=value;
  paletteWrites=paletteWrites.then(()=>window.palette?.(value)).catch(()=>toast(t('Kayıt başarısız.')));
 }
 const currentTheme=()=>palette||state.settings.theme;
 const themes=[['classic','Klasik Açık'],['classic-dark','Klasik Koyu'],['ghoul','Ghoul'],['mono','Monochrome'],['night','Kontrast · Gece'],['day','Kontrast · Gün']];
function setTheme(){
 const root=document.documentElement;
 const theme=reader&&state.settings.readerTheme||state.settings.theme;
 root.dataset.theme=theme==='classic'?'classic':theme==='ghoul'&&!reader?'ghoul':'classic-dark';
 root.dataset.palette=reader&&state.settings.readerTheme?'':palette;
 effects.apply();
 window.windowTint?.(getComputedStyle(root).getPropertyValue('--side').trim(),getComputedStyle(root).getPropertyValue('--ink').trim());
}
export const updateSubtitleSettings=options=>save({settings:{...state.settings,...options}});
function save(patch) {
 if (patch.settings) state.settings=patch.settings;
 if(patch.reading){state.reading??={};state.reading[patch.reading.session+'/'+patch.reading.day]=patch.reading;}
 const book=patch.bookId && getBook(patch.bookId);
 if (book) {
  const changed={...book};
  if (patch.opened) changed.opened=Date.now();
  if (patch.progress) changed.progress=patch.progress;
  if(patch.sheet)changed.sheets=[...(book.sheets||[]).filter(s=>s.id!==patch.sheet.id),patch.sheet];
  if(patch.deleteSheet)changed.sheets=(book.sheets||[]).filter(s=>s.id!==patch.deleteSheet);
  if (patch.favorite!==undefined) changed.favorite=patch.favorite;
  if (patch.mark) changed.marks=[...book.marks.filter(m=>m.id!==patch.mark.id),patch.mark];
  if (patch.deleteMark) changed.marks=book.marks.filter(m=>m.id!==patch.deleteMark);
  if (patch.hide) {
   delete state.books[changed.id];
   state.ignored[changed.id]=true;
  } else {
   state.books[changed.id]=changed;
  }
 }
 const settingsOnly=patch.settings&&Object.keys(patch).length===1;
 const request=writes.then(async()=>{
  if(settingsOnly&&patch.settings!==state.settings)return;
  if(!patch.sheet)return api('patch',patch,{keepalive:true});
  // Newer edits and deletions already have their own place in the write queue.
  const current=()=>getBook(patch.bookId)?.sheets?.find(s=>s.id===patch.sheet.id)===patch.sheet;
  if(!current())return;
  try{return await api('patch',patch);}
  catch(error){
   if(!(error instanceof TypeError))throw error;
   await new Promise(resolve=>setTimeout(resolve,150));
   if(current())return api('patch',patch);
  }
 });
 writes=request.catch(err=>toast(err.message));
 return writes;
}
async function persistAndReload(patch) {
 const result=writes.then(()=>api('patch',patch));
 writes=result.catch(()=>{});
 await result;
 await reload();
}
async function reload() {
 await writes;
 const payload=await api('state');
 state=payload.state;
 if(state.books.demo)Object.assign(state.books.demo,{title:demo.title,author:demo.author,language:demo.language});
 if(!state.shelves?.[shelf])shelf='';
 native=payload.native;
 setTheme();
 setLocale(state.settings.locale);
}
const themeName = () => t(themes.find(([id])=>id===currentTheme())?.[1]||'Klasik Açık');

function shell() {
 disconnectShelf();
 app.className='';
 const navButtons=Object.entries(nav).map(([id,[glyph,label]])=>`<button class="nav-button" data-action="nav" data-value="${id}" title="${escapeHtml(t(label))}" aria-label="${escapeHtml(t(label))}" ${tab===id?'aria-current="page"':''}>${icon(glyph)}<span>${escapeHtml(t(label))}</span></button>`).join('');
 app.innerHTML=`<div class="app-shell"><aside class="sidebar">
  <button class="brand" data-action="nav" data-value="library" title="Pagina Noctis"><span class="brand-symbol">${icon('book-open')}</span><span class="brand-name">Pagina <i>Noctis</i></span></button>
  <nav class="nav-list" aria-label="${escapeHtml(t('Ana menü'))}">${navButtons}</nav>
  <div class="side-footer"><button type="button" class="focus-footer" data-action="nav" data-value="focus" hidden><span>${icon('clock')} <span>${escapeHtml(t('Odak'))}</span></span><output></output><progress max="1"></progress></button><button class="theme-swap" data-action="toggle-theme" title="${escapeHtml(t('Temayı değiştir'))}" aria-label="${escapeHtml(t('Temayı değiştir'))}">
   <span class="theme-indicator">${icon(state.settings.theme==='classic'?'sun':'moon-star')}</span><span class="theme-copy"><strong>${themeName()}</strong><small>${escapeHtml(t('Temayı değiştir'))}</small></span>${icon('chevrons-up-down')}
  </button></div>
 </aside><main class="workspace">
  <header class="topbar"><div class="crumb">${icon(nav[tab][0])}<strong>${titleOf(tab)}</strong></div>
   <div class="top-actions"><label class="searchbox">${icon('search')}<input id="library-search" type="search" placeholder="${escapeHtml(t('Kitap ara…'))}" aria-label="${escapeHtml(t('Kütüphanede ara'))}" value="${escapeHtml(query)}"><kbd>Ctrl K</kbd></label>
   ${iconBtn('sunset','Gece ışığı','night-light',`aria-pressed="${comfort.night}"`)}
   ${iconBtn('refresh-cw','Klasörleri tara','scan',syncing?'disabled':'')}
   ${iconBtn('plus','Kitap ekle','add-books')}</div>
  </header><div class="view" id="view"></div>
 </main></div>`;
 renderView();
 paintFocusStatus();
 const search=app.querySelector('#library-search');
 search.addEventListener('input',()=>{
  query=search.value;
  if (tab!=='library') {
   tab='library';
   filter='all';
   shell();
   app.querySelector('#library-search').focus();
  } else {
   renderBooks();
  }
 });
}
function empty(glyph,text) {return `<div class="empty">${icon(glyph)}${escapeHtml(t(text))}</div>`;}
function renderView() {
 leaveSubtitles();
 const view=app.querySelector('#view');
 if (tab==='library') {
  const current=allBooks().filter(b=>b.opened && percent(b)<100).sort((a,b)=>b.opened-a.opened)[0];
  view.innerHTML=`<section class="hero" aria-label="${escapeHtml(t('Kütüphane'))}">
   <div class="hero-copy"><h1>${escapeHtml(t('Okuma↵köşen.'))}</h1><p>${escapeHtml(t('Kitapların, notların ve kaldığın yer.'))}</p>
   <div class="hero-actions">${actionBtn('plus','Kitap ekle','add-books','primary')}${actionBtn('folder-sync','Klasör eşitle','go-folders','ghost')}</div></div></section>
   ${current?`<div class="continue">${icon('book-open')}<div><strong>${escapeHtml(current.title)}</strong><span class="muted">${escapeHtml(t('Okuma ilerlemesi'))} · ${percent(current)}%</span></div>${actionBtn('arrow-right','Okumaya devam et','open-book','ghost',`data-id="${current.id}"`)}</div>`:''}
   <section class="section" id="collection"></section>`;
  renderBooks();
 } else if(tab==='subtitles'){openSubtitles(view);
 } else if(tab==='focus'){
  view.innerHTML='<section class="focus-panel" id="focus-panel"></section><section class="settings-group rank-panel" id="focus-rank"></section>';
  const focus=view.querySelector('#focus-panel');
  mountRank(view.querySelector('#focus-rank'));
  api('organizer').then(db=>{if(focus.isConnected)mountFocus(focus,db.habits);}).catch(error=>toast(error.message));
 } else if (tab==='study'||tab==='habits') {
  renderOrganizer(view,tab).catch(err=>toast(err.message));
 } else if (tab==='notes') {
  renderNotes(view);
 } else {
  view.innerHTML=`<div class="page-title"><h1>${escapeHtml(t('Ayarlar'))}</h1></div><div class="stack">
   <section class="settings-group"><div class="setting-row"><label for="ui-language">${escapeHtml(t('Arayüz dili'))}</label>
    <select class="preference" id="ui-language" data-key="locale">${languages.map(([id,label])=>`<option value="${id}" ${getLocale()===id?'selected':''}>${escapeHtml(label)}</option>`).join('')}</select></div></section>
<div class="page-title" id="sync-folders"><h2>${escapeHtml(t('Eşitleme klasörleri'))}</h2>${actionBtn('folder-plus','Klasör ekle','add-folder','primary')}</div>
   <div class="stack">${state.folders.length ? state.folders.map(folder=>`<div class="entry-row">${icon('folder')}
    <div class="grow path">${escapeHtml(folder)}</div>${iconBtn('x','Klasörü eşitlemeden kaldır','remove-folder',`data-value="${escapeHtml(folder)}"`)}</div>`).join('') : ''}
   <div class="settings-group"><div class="setting-row"><label for="auto-sync">${escapeHtml(t('Klasörleri otomatik tara'))}</label>
    <input id="auto-sync" class="preference" type="checkbox" data-key="auto" ${state.settings.auto?'checked':''}></div>
   <p class="muted">${escapeHtml(t('Alt klasörler de taranır. Kitaplar yerel kitaplığa kopyalanır. OneDrive veya Dropbox kullanıyorsan bilgisayarındaki eşitlenen klasörü seçebilirsin.'))}</p>
   <div class="row" style="margin-top:14px">${actionBtn('refresh-cw','Şimdi tara','scan','',syncing?'disabled':'')}</div></div></div>
   ${comfortPanel(state.settings)}
   ${experiments(state.settings)}
   <section class="settings-group"><h2>${escapeHtml(t('Okuma görünümü'))}</h2>${settingsForm(state.settings)}</section>
   <section class="settings-group"><h2>${escapeHtml(t('Yedekleme'))}</h2><div class="org-tools">${actionBtn('download','Yedeği indir','backup-export')}${actionBtn('upload','Yedekten geri yükle','backup-import')}</div></section>
   <section class="settings-group"><h2>${escapeHtml(t('Klavye kısayolları'))}</h2><div class="stack"><div class="row"><kbd>Ctrl K</kbd> ${escapeHtml(t('Kitap ara'))}</div><div class="row"><kbd>←</kbd><kbd>→</kbd> ${escapeHtml(t('Önceki veya sonraki sayfa'))}</div><div class="row"><kbd>F11</kbd> ${escapeHtml(t('Odak modu'))}</div><div class="row"><kbd>Esc</kbd> ${escapeHtml(t('Açık paneli kapat'))}</div></div></section>
   <div>${actionBtn('rotate-ccw','Tüm ayarları sıfırla','reset-settings','ghost')} ${actionBtn('info','Lisanslar','licenses','ghost')}</div>
   <section class="settings-group" id="palettes"><h2>${escapeHtml(t('Uygulama teması'))}</h2><div class="theme-choices">
    ${themes.map(([value,label])=>`<button type="button" class="theme-choice" aria-pressed="${currentTheme()===value}" data-action="choose-theme" data-value="${value}"><span class="theme-preview ${value}"></span><strong>${escapeHtml(t(label))}</strong></button>`).join('')}
   </div></section>
   ${effects.controls()}</div>`;
 }
 connectSettings(view);
 effects.bind(view);

 rankActivity();
}
const coverResults=new Map(),coverPending=new Set();
let coverQueue=Promise.resolve();
function displayCover(id,has){
 coverResults.set(id,has);
 const book=state.books[id];
 if(book){book.coverVersion=1;book.hasCover=has;}
 if(!has)return;
 const box=document.querySelector(`[data-action="open-book"][data-id="${id}"] .cover`);
 if(box){box.className='cover has-art';const img=new Image();img.alt='';img.src='api/cover/'+id+'?v=6';box.replaceChildren(img);}
}
window.addEventListener('book-cover-ready',e=>displayCover(e.detail,true));
const coverObserver=new IntersectionObserver(entries=>{
 for(const entry of entries){
  if(!entry.isIntersecting)continue;
  coverObserver.unobserve(entry.target);
  const id=entry.target.dataset.id,book=state.books[id];
  if(!book||book.coverVersion===1&&book.format!=='PDF'||book.format==='PDF'&&book.hasCover||coverPending.has(id)||coverResults.has(id))continue;
  coverPending.add(id);
  coverQueue=coverQueue.then(async()=>{
   try{if(entry.target.isConnected&&!reader)displayCover(id,await resolveBookCover(book));}catch{/* An encrypted PDF can supply its cover once opened. */}
   finally{coverPending.delete(id);}
  });
 }
},{rootMargin:'120px'});
function card(book) {
 const hasArt=coverResults.get(book.id)??book.hasCover;
 const src=book.id==='demo' ? 'assets/cover.webp' : `api/cover/${book.id}`;
 const palettes=[['#423943','#1e2028'],['#585040','#282520'],['#334944','#192526'],['#55414e','#261d2a']];
 const palette=palettes[parseInt(book.id.slice(0,1),16)%palettes.length]||palettes[0];
 return `<article class="book-card"><button class="book-open" data-action="open-book" data-id="${book.id}" title="${escapeHtml(book.title)}">
  <div class="cover ${hasArt?'has-art':'fallback'}" style="--cover-light:${palette[0]};--cover-dark:${palette[1]}">
   ${hasArt?`<img src="${src}" alt="" loading="lazy">${book.id==='demo'?'<span class="cover-caption">The Last<br>Lantern</span>':''}`:`<span class="cover-inner">${escapeHtml(book.title)}</span>`}</div>
  <div class="book-info"><strong>${escapeHtml(book.title)}</strong><small>${escapeHtml(book.author||book.format)}${book.id==='demo'?' · '+t('Örnek kitap'):book.author?' · '+book.format:''}</small>
  ${book.opened?`<div class="book-progress" title="%${percent(book)}"><i style="width:${percent(book)}%"></i></div>`:''}</div></button>
  ${tab==='library'&&filter==='all'?`<button type="button" class="icon-button move-book" data-action="move-book" data-id="${book.id}" aria-label="${escapeHtml(t('Klasöre taşı'))}" title="${escapeHtml(t('Klasöre taşı'))}">${icon('folder-input')}</button>`:''}
  <button type="button" class="icon-button remove-book" data-action="delete-book" data-id="${book.id}" aria-label="${escapeHtml(t('Kitabı kaldır'))}" title="${escapeHtml(t('Kitabı kaldır'))}">${icon('trash-2')}</button>
  <button type="button" class="icon-button favorite-card" aria-pressed="${!!book.favorite}" aria-label="${escapeHtml(t('Favori'))}" title="${escapeHtml(t('Favori'))}" data-action="favorite" data-id="${book.id}">${icon('heart')}</button></article>`;
}
function shelfNameInput(value){
 return `<label class="org-field">${escapeHtml(t('Klasör adı'))}<input name="name" class="dialog-text" required maxlength="80" value="${escapeHtml(value)}"></label>`;
}
async function moveBook(id){
 const book=getBook(id);
 const folders=Object.entries(state.shelves||{}).sort((a,b)=>a[1].localeCompare(b[1],getLocale()));
 const options=folders.map(([key,name])=>`<option value="${escapeHtml(key)}" ${key===book.shelf?'selected':''}>${escapeHtml(name)}</option>`).join('');
 const result=modal('Klasöre taşı',`<p>${escapeHtml(book.title)}</p><label class="org-field">${escapeHtml(t('Kitap klasörü'))}<select name="target"><option value="">${escapeHtml(t('Klasörsüz'))}</option>${options}<option value="new">${escapeHtml(t('Yeni kitap klasörü'))}</option></select></label><div class="new-shelf-name">${shelfNameInput('')}</div>`);
 const field=dialog.querySelector('.new-shelf-name'),select=dialog.querySelector('[name=target]');
 if(!folders.length)select.value='new';
 const sync=()=>{field.hidden=select.value!=='new';field.querySelector('input').disabled=field.hidden;};
 select.onchange=sync;sync();
 const form=await result;if(!form)return;
 const patch={bookId:id,moveTo:form.target};
 if(form.target==='new'){
  patch.moveTo=crypto.randomUUID();patch.shelfEdit={id:patch.moveTo,name:form.name};
 }
 await persistAndReload(patch);renderBooks();
}
let shelfObserver;
function disconnectShelf(){
 shelfObserver?.disconnect();
 coverObserver.disconnect();
}
function renderBooks() {
 const collection=app.querySelector('#collection');
 if (!collection) return;
 let books=allBooks();
 const isFav=filter==='favorites';
 if (isFav) books=books.filter(b=>b.favorite);
 if (filter==='reading'&&!isFav) books=books.filter(b=>b.opened && percent(b)<100);
 if (filter==='finished'&&!isFav) books=books.filter(b=>percent(b)>=100);
 const term=normalize(query.trim());
 if (term) books=books.filter(b=>normalize(b.title+' '+b.author+' '+b.format).includes(term));
 books.sort((a,b)=>sort==='title'?a.title.localeCompare(b.title,getLocale()):sort==='opened'?(b.opened||0)-(a.opened||0):b.added-a.added);
 const folderMode=!isFav && filter==='all';
 const shelves=Object.entries(state.shelves||{}).sort((a,b)=>a[1].localeCompare(b[1],getLocale()));
 const openShelf=folderMode&&shelf;
 const total=books.length;
 if(folderMode&&(openShelf||!term))books=books.filter(b=>(b.shelf||'')===shelf);
 const add=folderMode&&!term&&!shelf;
 const folders=folderMode&&!shelf?shelves.filter(([,name])=>!term||normalize(name).includes(term)):[];
 const folderCount=new Map();
 if(folders.length)for(const b of allBooks())if(b.shelf)folderCount.set(b.shelf,(folderCount.get(b.shelf)||0)+1);
 const folderTools=openShelf?actionBtn('arrow-left','Tüm kitaplar','shelf-root','ghost')+iconBtn('pencil','Yeniden adlandır','rename-shelf')+iconBtn('trash-2','Kitap klasörünü sil','delete-shelf'):folderMode?actionBtn('folder-plus','Yeni kitap klasörü','new-shelf','ghost'):'';
 const folderList=folders.length?`<div class="book-folders">${folders.map(([id,name])=>`<button class="action ghost book-folder" data-action="open-shelf" data-id="${escapeHtml(id)}">${icon('folder')}<strong>${escapeHtml(name)}</strong><small>${folderCount.get(id)||0}</small></button>`).join('')}</div>`:'';
 const batch=48;
 let shown=Math.min(batch,books.length);
 collection.innerHTML=`<div class="${isFav?'page-title':'section-title'}"><${isFav?'h1':'h2'}>${escapeHtml(openShelf?state.shelves[shelf]:t(isFav?'Favoriler':'Kitaplar'))}${!isFav?` <small>${folderMode&&!shelf?total:books.length}</small>`:''}</${isFav?'h1':'h2'}>
 <div class="filter-tools">${folderTools}<div class="segment">${[['all','Tümü'],['reading','Okunuyor'],['finished','Bitti'],['favorites','Favoriler']].map(([id,label])=>`<button data-action="filter" data-value="${id}" aria-pressed="${filter===id}">${escapeHtml(t(label))}</button>`).join('')}</div>
 <select class="sort" aria-label="${escapeHtml(t('Kitapları sırala'))}">${[['added','Son eklenen'],['opened','Son okunan'],['title','Alfabetik']].map(([id,label])=>`<option value="${id}" ${sort===id?'selected':''}>${escapeHtml(t(label))}</option>`).join('')}</select></div></div>
 ${folderList}${books.length||add?`<div class="books">${books.slice(0,shown).map(card).join('')}${add?`<button class="add-card" data-action="add-books">${icon('circle-plus')}<strong>${escapeHtml(t('Kitap ekle'))}</strong><small>${escapeHtml(t('Dosyayı buraya da bırakabilirsin'))}</small></button>`:''}</div>`:empty(isFav?'heart':'search',term?'Aramana uyan kitap bulunamadı.':isFav?'Henüz favori kitap yok.':'Bu listede kitap yok.')}`;
 disconnectShelf();
 function observeCover(el){
  const b=state.books[el.dataset.id];
  if(b&&['PDF','EPUB','CBZ'].includes(b.format)&&(!b.coverVersion||b.format==='PDF'&&!b.hasCover))coverObserver.observe(el);
 }
 for(const el of collection.querySelectorAll('.book-open'))observeCover(el);
 if(shown<books.length){
  const grid=collection.querySelector('.books'),addCard=grid.querySelector('.add-card');
  const more=document.createElement('button');more.type='button';more.className='action shelf-more';more.textContent=t('Daha fazla kitap');collection.append(more);
  function append(){
   if(!more.isConnected)return;
   const template=document.createElement('template');template.innerHTML=books.slice(shown,shown+batch).map(card).join('');
   for(const el of template.content.querySelectorAll('.book-open'))observeCover(el);
   grid.insertBefore(template.content,addCard);shown+=batch;
   if(shown>=books.length){shelfObserver.disconnect();more.remove();}
  }
  more.onclick=append;
  shelfObserver=new IntersectionObserver(entries=>{if(entries.some(e=>e.isIntersecting))append();},{rootMargin:'240px'});
  shelfObserver.observe(more);
 }
 collection.querySelector('.sort').onchange=event=>{sort=event.target.value;renderBooks();};
}
export function settingsForm(settings) {
 settings={wordSpace:0,tracking:0,...settings,translationSource:settings.sourceOverride?settings.translationSource:''};
 const select=(key,items)=>`<select class="preference" data-key="${key}" id="setting-${key}">${items.map(([v,l])=>`<option value="${v}" ${settings[key]===v?'selected':''}>${escapeHtml(t(l))}</option>`).join('')}</select>`;
 const row=(key,label,control)=>reader?.book.format==='CBZ'&&['tracking','wordSpace','width','layout','font','line','size','rate','language','sharpText','translationSource','translationTarget','hoverTranslation'].includes(key)?'':`<div class="setting-row"><label for="setting-${key}">${escapeHtml(t(label))}</label>${control}</div>`;
 const range=(key,min,max,step)=>`<div class="row"><output for="setting-${key}">${settings[key]}</output><input id="setting-${key}" class="preference" data-key="${key}" type="range" min="${min}" max="${max}" step="${step}" value="${settings[key]}"></div>`;
 const advanced=html=>settings.advanced?html:'';
 const comic=advanced((!reader||reader.book.format==='CBZ')?row('comicMode','Çizgi roman düzeni',select('comicMode',[['','Tek sayfa'],['spread','Çift sayfa'],['manga','Manga · sağdan sola']])):'');
 const pdf=!reader?row('pdfFit','PDF görünümü',select('pdfFit',[['page','Tüm sayfayı sığdır'],['reading','Okuma boyutu'],['width','Genişliğe sığdır'],['flow','Akıcı metin']])):'';
 return (reader?.book.format==='CBZ'?'':presetForm(settings))+pdf+comic+row('sharpText','Keskin metin',`<input class="preference" type="checkbox" id="setting-sharpText" data-key="sharpText" ${settings.sharpText?'checked':''}>`)+row('hoverTranslation','Çevrimiçi çeviri',`<input class="preference" id="setting-hoverTranslation" data-key="hoverTranslation" type="checkbox" ${settings.hoverTranslation?'checked':''}>`)+
 (reader?.book.format==='CBZ'?'':'<p class="muted">'+escapeHtml(t('İmleç bir sözcükte beklediğinde Google Translate o sözcüğü çevirir.'))+'</p>')+
 advanced(row('translationSource','Çeviri kaynak dili',select('translationSource',[['','Metinden otomatik algıla'],...languages])))+
 row('translationTarget','Çeviri hedef dili',select('translationTarget',languages))+
 row('readerTheme','Okuyucu teması',select('readerTheme',[['','Temaya göre'],...themes.filter(([id])=>id!=='ghoul'&&!variants.includes(id))]))+
 (reader?row('still','Hareketi kapat',`<input class="preference" id="setting-still" data-key="still" type="checkbox" ${settings.still?'checked':''}>`):'')+row('paper','Sayfa rengi',select('paper',[['auto','Temaya göre'],['white','Açık'],['sepia','Sepya'],['night','Gece']]))+
 row('font','Yazı tipi',select('font',[['serif','Georgia'],['noto','Noto Serif'],['sans','Manrope'],['mono','Consolas']]))+
 row('layout','Sütun düzeni',select('layout',[['single','Tek sütun'],['two','İki sütun']]))+
 advanced(row('language','Sözlük ve sesli okuma dili',select('language',[['auto','Kitaba göre'],...languages])))+
 row('size','Yazı boyutu',range('size',14,42,1))+row('line','Satır aralığı',range('line',1.2,2.4,.05))+
 row('wordSpace','Sözcük aralığı',range('wordSpace',0,.48,.02))+row('tracking','Harf aralığı',range('tracking',0,.14,.01))+row('width','Metin genişliği',range('width',440,1080,20))+advanced(row('rate','Sesli okuma hızı',range('rate',.6,1.6,.1)));
}
function experiments(settings){
 const toggle=(key,label)=>`<div class="setting-row"><label for="exp-${key}">${escapeHtml(t(label))}</label><input type="checkbox" id="exp-${key}" class="preference" data-key="${key}" ${settings[key]?'checked':''}></div>`;
 return `<section class="settings-group experiments"><h2>${escapeHtml(t('Gelişmiş mod'))}</h2>${toggle('advanced','Deneysel araçları göster')}${settings.advanced?`<div class="lab-options"><div class="setting-row"><label for="reading-pace">${escapeHtml(t('Bölüm süresi tahmini'))}</label><select id="reading-pace" class="preference" data-key="readingWpm">${[0,120,180,240,300].map(n=>`<option value="${n}" ${(settings.readingWpm||0)===n?'selected':''}>${escapeHtml(n?t('{0} sözcük/dk',n):t('Kapalı'))}</option>`).join('')}</select></div>${toggle('typedRecall','Kart yanıtını yazarak çalış')}${toggle('contextFirst','Kartın yanında kaynak cümleyi göster')}<div class="setting-row"><label for="session-length">${escapeHtml(t('Odak sayacı'))}</label><select id="session-length" class="preference" data-key="sessionMinutes">${[0,5,10,15,25,40].map(n=>`<option value="${n}" ${(settings.sessionMinutes||0)===n?'selected':''}>${n?n+' '+escapeHtml(t('dk')):escapeHtml(t('Kapalı'))}</option>`).join('')}</select></div></div>`:''}</section>`;
}
function connectSettings(root){
 bindComfort(root);
 root.querySelectorAll('.preference').forEach(input=>input.addEventListener(input.type==='range'?'input':'change',()=>updateSetting(input)));
 bindPresets(root,()=>state.settings,patch=>{
  const settings={...state.settings,...patch};

  save({settings});
  for(const input of root.querySelectorAll('.preference')){
   if(input.type==='checkbox')continue;
   const key=input.dataset.key;
   if(key in patch||key==='pdfFit'){
    input.value=settings[key]??'';
    if(input.type==='range')input.parentElement.querySelector('output').value=input.value;
   }
  }

  reader?.applyStyle(true);
 });
}
function updateSetting(input) {
 const key=input.dataset.key;
 let value=input.value;
 if(key==='sessionMinutes'||key==='readingWpm')value=Number(value);
 if (input.type==='checkbox') value=input.checked;
 if (input.type==='range') {
  value=Number(input.value);
  input.parentElement.querySelector('output').value=value;
 }
 const settings={...state.settings,[key]:value};
 if(key==='translationSource')settings.sourceOverride=Boolean(value);
 save({settings});
 if(key==='advanced'){if(!reader)renderView();else reader.applyStyle();}
 else if (key==='locale') {setLocale(value);shell();app.querySelector('#ui-language')?.focus();}
 else if(['readerTheme','still'].includes(key)) {setTheme();reader?.applyStyle(true);}
 else reader?.applyStyle(true);
}
function theme(theme) {
 storePalette(variants.includes(theme)?theme:'');
 if(palette)theme=palette==='day'?'classic':'classic-dark';
 const scroll=app.querySelector('.workspace').scrollTop;
 save({settings:{...state.settings,theme}});
 setTheme();
 if (!reader){shell();app.querySelector(".workspace").scrollTop=scroll;}
}
function setTab(next) {
 if (!nav[next]) return;
 const from=effects.navY();
 tab=next;
 shelf='';
 filter='all';
 query='';
 shell();
 effects.navigate(from);
}
async function openBook(id,mark,peek=false) {
 const book=getBook(id);
 if (!book) return;
 disconnectShelf();
 const serial=++loadingSerial;
 timer?.stop();timer=null;
 reader?.dispose();
 reader=new Reader(app,{id,getBook:()=>getBook(id),getSettings:()=>state.settings,save:patch=>peek&&patch.progress?undefined:save(patch),peek,
  addSelection,openSettings:()=>showReaderSettings(),close:()=>leaveReader(),native});
 try {
  setTheme();
  await reader.open(mark);
  if(serial===loadingSerial&&!reader.loading){if(!peek)timer=trackReading(id,save,book.title);if(!peek)save({bookId:id,opened:true});}
 } catch(err) {
  if (serial===loadingSerial) reader.showError(err.message);
 }
}
function leaveReader() {
 timer?.stop();timer=null;
 loadingSerial++;
 reader?.dispose();
 reader=undefined;
 setTheme();shell();
}
async function showReaderSettings() {
 const label=reader?.settings.advanced&&reader?.pageLanguage?`<p class="muted">${escapeHtml(t('Algılanan dil'))} · ${escapeHtml(new Intl.DisplayNames([getLocale()],{type:'language'}).of(reader.pageLanguage))}</p>`:'';
 const help=reader?.book.format==='PDF'?`<p class="muted">${escapeHtml(t('Yazı tipi ve aralıklar Akıcı metin görünümünde uygulanır.'))}</p>`:'';
 const pending=modal('Okuma ayarları',label+help+comfortPanel(state.settings)+settingsForm(state.settings),'Kapat');
 connectSettings(dialog);
 await pending;
}
async function reportImport(report, scan=false) {
 if (!report) return;
 await reload();
 if (!reader) renderView();
 if (report.added) toast(t('{0} kitap eklendi.',report.added));
 if (!report.added && !report.errors.length) toast(scan?'Klasörler güncel.':'Yeni kitap eklenmedi.');
 for (const error of report.errors.slice(0,4)) toast(error);
}
async function runScan(manual=true) {
 if (syncing) return;
 if (!state.folders.length) {
  if (manual){setTab('settings');app.querySelector('#sync-folders')?.scrollIntoView({block:'start'});}
  return;
 }
 syncing=true;
 app.querySelectorAll('[data-action="scan"]').forEach(btn=>btn.disabled=true);
 try {
  const report=await api('scan',{force:manual});
  if (manual||report.added) await reportImport(manual?report:{...report,errors:[]},true);
 } catch (err) {
  if (manual) toast(err.message);
 } finally {
  syncing=false;
  app.querySelectorAll('[data-action="scan"]').forEach(btn=>btn.disabled=false);
 }
}
async function addFolder() {
 let path='';
 if (!native) {
  const value=await modal('Klasör ekle',`<label for="folder-path">${escapeHtml(t('Klasörün tam yolu'))}</label><input autofocus required name="path" id="folder-path" class="dialog-text" placeholder="/kitaplar">`,'Klasör ekle');
  if (!value) return;
  path=value.path;
 }
 await reportImport(await api('folder',{path,title:t('Eşitlenecek klasörü seç')}),true);
}
async function addBooks() {
 if (native) return reportImport(await api('choose',{title:t('Kütüphaneye kitap ekle'),filter:t('E-kitaplar')}));
 upload.click();
}
async function importFiles(list) {
 if (!list.length) return;
 let added=0;
 const errors=[];
 for (const file of list) {
  try {
   if (await api('upload?name='+encodeURIComponent(file.name),undefined,{method:'POST',body:file})) added++;
  } catch(err) {errors.push(`${file.name}: ${err.message}`);}
 }
 await reportImport({added,errors});
}
let noteFilter={book:'',kind:'',query:''};
function annotationEntries(){
 const books=allBooks();
 if(noteFilter.book&&!books.some(b=>b.id===noteFilter.book))noteFilter.book='';
 const advanced=state.settings.advanced;
 const query=normalize(noteFilter.query.trim());
 return books.flatMap(book=>book.marks.map(mark=>({book,mark}))).filter(({book,mark})=>{
  if(!advanced)return true;
  const kind=mark.kind==='bookmark'?'bookmark':mark.note?'note':'highlight';
  return (!noteFilter.book||book.id===noteFilter.book)&&(!noteFilter.kind||kind===noteFilter.kind)&&
   (!query||normalize([book.title,mark.displayQuote||mark.quote,mark.note,mark.unitLabel].join(' ')).includes(query));
 }).sort((a,b)=>b.mark.created-a.mark.created);
}
function renderNotes(view){
 const advanced=state.settings.advanced;
 const options=(items,selected)=>items.map(([id,label])=>`<option value="${escapeHtml(id)}" ${selected===id?'selected':''}>${escapeHtml(label)}</option>`).join('');
 const entries=annotationEntries();
 const books=allBooks().filter(b=>b.marks.length||b.id===noteFilter.book);
 const filters=advanced?`<div class="note-filters">
  <input type="search" id="notes-query" aria-label="${escapeHtml(t('Notlarda ara'))}" placeholder="${escapeHtml(t('Notlarda ara'))}" value="${escapeHtml(noteFilter.query)}">
  <select id="notes-book" aria-label="${escapeHtml(t('Tüm kitaplar'))}">${options([['',t('Tüm kitaplar')],...books.map(b=>[b.id,b.title])],noteFilter.book)}</select>
  <select id="notes-kind" aria-label="${escapeHtml(t('Tüm işaretler'))}">${options([['',t('Tüm işaretler')],['note',t('Not')],['highlight',t('Vurgu')],['bookmark',t('Yer imi')]],noteFilter.kind)}</select></div>`:'';
 view.innerHTML=`<div class="page-title"><h1>${escapeHtml(t('Notlar ve vurgular'))}</h1>${actionBtn('download',advanced?'Görünenleri dışa aktar':'Dışa aktar','export-marks')}</div>${filters}<div class="stack" id="notes-list"></div>`;
 function paint(entries){
  const list=view.querySelector('#notes-list');
  list.innerHTML=entries.length?entries.map(({book,mark})=>`<div class="entry-row" style="border-left:3px solid ${colors[mark.color]||'var(--line2)'}">
     ${icon(mark.kind==='bookmark'?'bookmark':mark.note?'sticky-note':'highlighter')}
     <div class="grow"><div class="note-quote"><strong>${escapeHtml(mark.note||mark.displayQuote||mark.quote||t('Yer imi'))}</strong></div>
     <small>${escapeHtml(book.title)} · ${escapeHtml(mark.unitLabel)}</small></div>
     ${state.settings.advanced&&mark.quote?iconBtn('image',t('Alıntı baskısı'),'print-mark',`data-id="${book.id}" data-value="${escapeHtml(mark.id)}"`):''}
     ${iconBtn('arrow-up-right','Metne git','open-mark',`data-id="${book.id}" data-value="${escapeHtml(mark.id)}"`)}
     ${iconBtn('trash-2','İşareti sil','delete-library-mark',`data-id="${book.id}" data-value="${escapeHtml(mark.id)}"`)}</div>`).join(''):empty('notebook-pen',advanced&&(noteFilter.query||noteFilter.book||noteFilter.kind)?'Sonuç bulunamadı.':'Okurken eklediğin not, vurgu ve yer imleri burada görünür.');
  view.querySelector('[data-action=export-marks]').disabled=!entries.length;
 }
 paint(entries);
 if(advanced)for(const [id,key,event] of [['notes-query','query','input'],['notes-book','book','change'],['notes-kind','kind','change']]){
  view.querySelector('#'+id).addEventListener(event,e=>{noteFilter[key]=e.target.value;paint(annotationEntries());});
 }
}
function exportMarks() {
 const lines=['# Pagina Noctis · '+t('Notlar ve vurgular'),''];
 const included=new Set(annotationEntries().map(entry=>entry.mark));
 for (const book of allBooks()) {
  const marks=book.marks.filter(mark=>included.has(mark));
  if (!marks.length) continue;
  lines.push('## '+book.title,'');
  for (const mark of marks) {
   lines.push('- '+mark.unitLabel+' · '+t(mark.kind==='bookmark'?'Yer imi':mark.note?'Not':'Vurgu'));
   if (mark.quote) lines.push('  > '+(mark.displayQuote||mark.quote).replaceAll('\n',' '));
   if (mark.note) lines.push('  '+mark.note.replaceAll('\n','\n  '));
   lines.push('');
  }
 }
 const href=URL.createObjectURL(new Blob([lines.join('\n')],{type:'text/markdown;charset=utf-8'}));
 const anchor=document.createElement('a');
 anchor.href=href;
 anchor.download='PaginaNoctis-Notlar.md';
 anchor.click();
 setTimeout(()=>URL.revokeObjectURL(href),2000);
}
app.addEventListener('click',async event=>{
 const button=event.target.closest('[data-action]');
 if (!button) return;
 const {action, id, value}=button.dataset;
 if(action==='night-light'){updateComfort({night:!comfort.night,warm:comfort.warm||35});paintFocusStatus();return;}
 if (reader) {reader.handleAction(action,value,id).catch(err=>toast(err.message));return;}
 try {
  if(action==='org-source'){
   const db=await api('organizer'),card=db.cards.find(c=>c.id===id);
   const matches=card.source?[getBook(card.source.book)].filter(Boolean):allBooks().filter(b=>b.title===card.book);
   if(matches.length!==1){toast(t('Kaynak bulunamadı.'));return;}
   if(card.image){await openBook(matches[0].id,{unit:card.source.unit,fraction:card.source.fraction,kind:'bookmark'},true);return;}
   await openBook(matches[0].id,{...card.source,legacyUnit:card.unit,quote:card.source?.quote||card.front,left:card.left,right:card.right},true);return;
  }
  if(action.startsWith('org-')) {await organizerAction(action,id,value,app.querySelector('#view'),tab);return;}
  switch(action) {
   case 'nav': setTab(value); break;
   case 'go-folders': setTab('settings');app.querySelector('#sync-folders')?.scrollIntoView({block:'start'}); break;
   case 'add-folder': await addFolder(); break;
   case 'remove-folder':
    await api('folder',{path:value,remove:true});
    await reload(); renderView(); break;
   case 'add-books': await addBooks(); break;
   case 'scan': await runScan(); break;
   case 'open-shelf': shelf=id;query='';shell();break;
   case 'shelf-root': shelf='';query='';shell();break;
   case 'new-shelf':
   case 'rename-shelf':{
    const current=action==='rename-shelf'?shelf:'';
    const form=await modal(current?'Yeniden adlandır':'Yeni kitap klasörü',shelfNameInput(state.shelves?.[current]||''));
    if(form){await persistAndReload({shelfEdit:{id:current||crypto.randomUUID(),name:form.name}});renderBooks();}
    break;
   }
   case 'delete-shelf':{
    const message=t('“{0}” klasörü kaldırılacak. Kitapları Tümü altında bulabilirsin.',state.shelves[shelf]);
    if(await modal('Kitap klasörünü sil',`<p>${escapeHtml(message)}</p>`,'Sil')){
     await persistAndReload({shelfEdit:{id:shelf,remove:true}});renderBooks();
    }
    break;
   }
   case 'move-book': await moveBook(id);break;
   case 'filter': shelf='';filter=value; renderBooks(); break;
   case 'toggle-theme': setTab('settings');app.querySelector('#palettes')?.scrollIntoView({block:'start'}); break;
   case 'choose-theme': theme(value); break;
   case 'open-book': await openBook(id); break;
   case 'print-mark':{
    const book=getBook(id),mark=book.marks.find(m=>m.id===value);
    if(state.settings.advanced&&mark?.quote){const {quotePrint}=await import('./quote-print.mjs');await quotePrint(mark.displayQuote||mark.quote,book.title,mark.unitLabel,state.settings.theme);}
    break;
   }
   case 'open-mark': await openBook(id,getBook(id).marks.find(mark=>mark.id===value)); break;
   case 'delete-book':{
    const book=getBook(id);if(!book)break;
    if(await modal('Kitabı kaldır',`<p>${escapeHtml(t('“{0}” kitaplıktan notlarıyla birlikte kaldırılacak. Orijinal dosya korunur.',book.title))}</p>`,'Sil')){
     await persistAndReload({bookId:id,hide:true});renderView();
    }break;
   }
   case 'favorite':{
    const favorite=!getBook(id).favorite;save({bookId:id,favorite});
    if(filter==='favorites')renderBooks();else button.setAttribute('aria-pressed',String(favorite));
    break;
   }
   case 'delete-library-mark':
    if (await modal('İşareti sil',`<p>${escapeHtml(t('Bu işaret bu kitaptan kaldırılacak.'))}</p>`,'Sil')) {save({bookId:id,deleteMark:value});renderView();}
    break;
   case 'export-marks': exportMarks(); break;
   case 'backup-export': {
    await Promise.all([writes,pendingOrganizer(),flushFocus(),pendingRank()]);const a=document.createElement('a');a.href='api/backup';a.download='PaginaNoctis-backup.zip';a.click();break;
   }
   case 'backup-import':document.querySelector('#backup-file').click();break;
   case 'reset-settings':{
    if(await modal('Tüm ayarları sıfırla',`<p>${escapeHtml(t('Dil, tema, okuma ayarları ve yazı profilleri sıfırlanacak. Kitapların, klasörlerin, notların ve çalışma kayıtların korunur.'))}</p>`,'Sıfırla')){
     await persistAndReload({resetSettings:true});storePalette('');resetComfort();effects.reset();setTheme();shell();
    }
    break;
   }
   case 'licenses': await modal('Lisanslar', `<p>${escapeHtml(t('Uygulama kodu MIT lisanslıdır. Kütüphaneler ve yazı tipleri kendi lisanslarını kullanır.'))}</p><p><a href="assets/MIT.txt" download="LICENSE">Pagina Noctis · MIT</a></p><p><a href="assets/notices.txt" download="PaginaNoctis-Lisanslar.txt">${escapeHtml(t('Üçüncü taraf lisanslarını indir'))}</a></p>`,'Kapat'); break;
  }
 } catch(err) {toast(err.message);}
});
document.querySelector('#backup-file').addEventListener('change',async event=>{
 const file=event.target.files[0];event.target.value='';if(!file)return;
 if(!await modal('Yedekten geri yükle',`<p>${escapeHtml(t('Kitaplık ve çalışma kayıtları seçtiğin yedekteki sürüme dönecek.'))}</p>`,'Geri yükle'))return;
 try{await Promise.all([writes,pendingOrganizer(),flushFocus(),pendingRank()]);const r=await fetch('api/backup',{method:'POST',body:file});if(!r.ok)throw Error(t('Yedek geri yüklenemedi.'));location.reload();}catch(e){toast(e.message)}
});
upload.addEventListener('change',()=>{
 const list=Array.from(upload.files);
 upload.value='';
 importFiles(list).catch(err=>toast(err.message));
});
document.addEventListener('dragenter',event=>{
 if (reader || !event.dataTransfer?.types.includes('Files')) return;
 event.preventDefault();
 if (dragDepth++===0) app.insertAdjacentHTML('beforeend',`<div class="drop-frame">${escapeHtml(t('Kitapları bırak'))}</div>`);
});
document.addEventListener('dragover',event=>{if(event.dataTransfer?.types.includes('Files')) event.preventDefault();});
document.addEventListener('dragleave',()=>{if(dragDepth && --dragDepth===0) app.querySelector('.drop-frame')?.remove();});
document.addEventListener('drop',event=>{
 event.preventDefault();
 dragDepth=0;
 app.querySelector('.drop-frame')?.remove();
 if (!reader) importFiles(Array.from(event.dataTransfer?.files||[])).catch(err=>toast(err.message));
});
document.addEventListener('keydown',event=>{
 if (dialog.open) return;
 if (reader) { reader.handleKey(event); return;}
 if (event.ctrlKey && event.key.toLowerCase()==='k') {event.preventDefault();app.querySelector('#library-search')?.focus();}
});
// The desktop window awaits this queue before releasing the local server.
window.flushReaderForClose=async () => {
 leaveSubtitles();
 timer?.flush();
 reader?.flushInk?.();
 reader?.stopAudio();
 reader?.flushSheet?.();
 reader?.persist();
 await Promise.all([writes,pendingOrganizer(),flushFocus(),pendingRank(),effects.pending(),paletteWrites,comfortPending()]);
};
window.addEventListener('pagehide',()=>reader?.persist());
try {
 await Promise.all([effects.ready,comfortReady]);updateComfort({},false);
 const saved=await window.palette?.();
 if(variants.includes(saved))palette=saved;
 await reload();
 shell();
 app.removeAttribute('aria-busy');
 if (state.settings.auto) runScan(false);
 setInterval(()=>{if(state.settings.auto) runScan(false);},45000);
} catch(err) {
 app.innerHTML=`<div class="boot">${escapeHtml(err.message)}</div>`;
}
