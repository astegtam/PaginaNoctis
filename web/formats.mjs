import {pdfTextReader} from './pdf-type.mjs';
import { t } from './i18n.mjs';
import {decodeBookText,bookGlyphs} from './book-type.mjs';
import DOMPurify from './vendor/purify.mjs';

const bounds = new Intl.Collator('tr',{numeric:true,sensitivity:'base'});
const archivePath=(id,path)=>`api/entry/${id}?path=${encodeURIComponent(path)}`;
const nextFrame = () => new Promise(resolve=>requestAnimationFrame(resolve));
async function read(url,kind='text') {
 const response=await fetch(url);
 if (!response.ok) throw new Error(t('Kitap içeriği açılamadı.'));
 return response[kind]();
}
function localURL(base,relative,entries) {
 if (!relative || /^(?:[a-z][a-z0-9+.-]*:|\/\/)/i.test(relative)) return null;
 const basePath=base.split('/').map(encodeURIComponent).join('/');
 let url,name,anchor;
 try {
  url=new URL(relative,'https://book.invalid/'+basePath);
  name=decodeURIComponent(url.pathname.slice(1));
  anchor=decodeURIComponent(url.hash.slice(1));
 } catch { return null; }
 return entries.has(name)?{name,anchor}:null;
}
function xml(text){
 const doc=new DOMParser().parseFromString(text,'text/xml');
 if(doc.querySelector('parsererror')) throw new Error(t('Kitap dizini okunamadı.'));
 return doc;
}
const nodes=(doc,name)=>Array.from(doc.getElementsByTagNameNS('*',name));
let pdfEngine;
function pdfLibrary() {
 pdfEngine ||= import('./vendor/pdf.mjs').then(lib=>{
  lib.GlobalWorkerOptions.workerSrc=new URL('./vendor/pdf.worker.mjs',import.meta.url).href;
  return lib;
 });
 return pdfEngine;
}
async function epub(book) {
 const entries=new Set(await read('api/archive/'+book.id,'json'));
 const loadBytes=path=>read(archivePath(book.id,path),'arrayBuffer');
 const fromArchive=async path=>decodeBookText(await loadBytes(path),true);
 const container=xml(await fromArchive('META-INF/container.xml'));
 const packageName=nodes(container,'rootfile')[0]?.getAttribute('full-path');
 if (!packageName) throw new Error(t('EPUB kitap dizini bulunamadı.'));
 const packageDoc=xml(await fromArchive(packageName));
 const items=nodes(packageDoc,'item').map(item=>({
  id:item.getAttribute('id'),href:item.getAttribute('href'),media:item.getAttribute('media-type')||'',props:item.getAttribute('properties')||'',
 }));
 const manifest=new Map(items.map(item=>[item.id,item]));
 const units=nodes(packageDoc,'itemref').map(item=>({item:manifest.get(item.getAttribute('idref')),linear:item.getAttribute('linear')}));
 const linear=units.filter(x=>x.linear!=='no');
 const paths=(linear.length?linear:units).map(({item})=>item&&localURL(packageName,item.href,entries)?.name).filter(Boolean);
 if (!paths.length) throw new Error(t('EPUB içinde okunabilir bölüm bulunamadı.'));
 const titleByPath=new Map();
 let toc=[];
 try {
  const nav=items.find(item=>item.props.split(/\s+/).includes('nav'));
  if (nav) {
   const navPath=localURL(packageName,nav.href,entries)?.name;
   const doc=new DOMParser().parseFromString(await fromArchive(navPath),'text/html');
   const elements=Array.from(doc.querySelectorAll('nav'));
   const menu=elements.find(item=>item.getAttribute('epub:type')==='toc'||item.getAttribute('role')==='doc-toc')||elements[0];
   toc=Array.from(menu?.querySelectorAll('a[href]')||[],a=>({...localURL(navPath,a.getAttribute('href'),entries),label:a.textContent.trim()}));
  } else {
   const spine=nodes(packageDoc,'spine')[0];
   const item=manifest.get(spine?.getAttribute('toc'))||items.find(x=>x.media==='application/x-dtbncx+xml');
   if (item) {
    const navPath=localURL(packageName,item.href,entries)?.name;
    const doc=xml(await fromArchive(navPath));
    toc=nodes(doc,'navPoint').map(point=>({
     ...localURL(navPath,nodes(point,'content')[0]?.getAttribute('src'),entries),
     label:nodes(point,'text')[0]?.textContent.trim(),
    }));
   }
  }
 } catch { toc=[]; }
 toc=toc.map(entry=>({...entry,unit:paths.indexOf(entry.name)})).filter(entry=>entry.unit>=0&&entry.label);
 for (const entry of toc) if (!titleByPath.has(entry.name)) titleByPath.set(entry.name,entry.label);
 const labels=paths.map((path,i)=>titleByPath.get(path)||t('Bölüm')+' '+(i+1));
 const cache=new Map(), chapterLanguages=new Map();
 const glyphs=bookGlyphs({resolve:(base,href)=>localURL(base,href,entries)?.name,loadText:fromArchive,loadBytes,
  packageDoc,encrypted:entries.has('META-INF/encryption.xml')});
 async function chapter(unit) {
  if (cache.has(unit)) return cache.get(unit).cloneNode(true);
  const file=paths[unit];
  const raw=await fromArchive(file);
  const doc=new DOMParser().parseFromString(raw,'text/html');
  chapterLanguages.set(unit,doc.body.lang||doc.documentElement.lang||doc.documentElement.getAttribute('xml:lang')||'');
  const glyphMap=await glyphs.annotate(doc,file);
  const part=DOMPurify.sanitize(doc.body.innerHTML,{
   RETURN_DOM_FRAGMENT:true,
   FORBID_TAGS:['script','style','link','meta','iframe','object','embed','video','audio','form','input','button','foreignObject','use'],
   FORBID_ATTR:['style','class','srcset','target','ping','download','autofocus','tabindex'],
   SANITIZE_DOM:true,
   ALLOW_DATA_ATTR:false, ADD_ATTR:['data-reader-glyph'],
  });
  for(const el of part.querySelectorAll('[data-reader-glyph]')){
   const families=glyphMap.get(el.getAttribute('data-reader-glyph'));
   el.removeAttribute('data-reader-glyph');
   if(families)el.style.fontFamily=families+',var(--read-font)';
  }
  for(const el of part.querySelectorAll('font,[bgcolor],[color],[background]')){
   if(el.namespaceURI!=='http://www.w3.org/1999/xhtml')continue;
   for(const attr of ['color','bgcolor','background','face','size'])el.removeAttribute(attr);
  }
  part.querySelectorAll('img,svg image').forEach(img=>{
   const src=img.getAttribute('src')||img.getAttribute('href')||img.getAttribute('xlink:href');
   const target=localURL(file,src,entries);
   if(!target || !/\.(?:jpe?g|png|gif|webp|avif|bmp|svg)$/i.test(target.name)) {img.remove();return;}
   const attr=img.localName==='img'?'src':'href';
   img.setAttribute(attr,archivePath(book.id,target.name));
   img.removeAttribute('xlink:href');
  });
  part.querySelectorAll('[width],[height],[nowrap]').forEach(el=>{
   if(el.closest('svg')||el.localName==='img')return;
   for(const attr of ['width','height','nowrap'])el.removeAttribute(attr);
  });
  part.querySelectorAll('svg:not([viewBox])').forEach(el=>{
   const w=parseFloat(el.getAttribute('width')),h=parseFloat(el.getAttribute('height'));
   if(w>0&&h>0)el.setAttribute('viewBox',`0 0 ${w} ${h}`);
  });
  part.querySelectorAll('a').forEach(a=>{
   const relative=localURL(file,a.getAttribute('href'),entries);
   a.removeAttribute('href');
   if (!relative) return;
   const index=paths.indexOf(relative.name);
   if (index<0) return;
   a.href='#';
   a.dataset.chapter=String(index);
   a.dataset.anchor=relative.anchor;
  });
  if (!part.textContent?.trim() && !part.querySelector('img,svg')) throw new Error(t('Bu EPUB bölümü boş veya korumalı.'));
  if(cache.size>=12) cache.delete(cache.keys().next().value);
  cache.set(unit,part.cloneNode(true));
  return part;
 }
 return {
  type:'text', labels, toc, chapterLanguage:unit=>chapterLanguages.get(unit), language:book.language, close:glyphs.close,
  render:chapter, getText:async i=>(await chapter(i)).textContent,
 };
}
function splitText(text) {
 const clean=text.replace(/^\uFEFF/,'').replaceAll('\r\n','\n').replaceAll('\r','\n').trim();
 const paragraphs=clean.split(/\n\s*\n/);
 const parts=[];
 let group=[];
 let size=0;
 for (const raw of paragraphs) {
  let para=raw.trim();
  if (!para) continue;
  while (para.length>8500) {
   let cut=para.lastIndexOf(' ',8400);
   if (cut<3000) cut=8400;
   if (group.length) {parts.push(group);group=[];size=0;}
   parts.push([para.slice(0,cut)]);
   para=para.slice(cut).trim();
  }
  if ((para.startsWith('# ')||size+para.length>8500) && group.length) {
   parts.push(group);group=[];size=0;
  }
  group.push(para);
  size+=para.length;
 }
 if(group.length) parts.push(group);
 return parts;
}
async function txt(book) {
 const text=decodeBookText(await read('api/book/'+book.id,'arrayBuffer'));
 const units=splitText(text);
 if(!units.length) throw new Error(t('Bu metin dosyası boş.'));
 const labels=units.map((part,i)=>part[0].startsWith('# ')?part[0].slice(2):t('Bölüm')+' '+(i+1));
 const render=async unit=>{
  const fragment=document.createDocumentFragment();
  for (const para of units[unit]) {
   const heading=para.startsWith('# ');
   const p=document.createElement(heading?'h1':'p');
   if(heading) p.className='demo-heading';
   p.textContent=heading?para.slice(2):para;
   if(!heading && para.includes('\n')) p.style.whiteSpace='pre-line';
   fragment.append(p);
  }
  return fragment;
 };
 return {type:'text',labels,language:book.language,render,getText:async i=>(await render(i)).textContent};
}
function pdfTask(lib,book){
 return lib.getDocument({
  url:'api/book/'+book.id,
  cMapUrl:new URL('./vendor/cmaps/',import.meta.url).href,cMapPacked:true,
  standardFontDataUrl:new URL('./vendor/standard_fonts/',import.meta.url).href,
  isEvalSupported:false,enableXfa:false,
 });
}
async function thumbnail(doc,id){
 const page=await doc.getPage(1);
 const natural=page.getViewport({scale:1});
 const view=page.getViewport({scale:640/Math.max(natural.width,natural.height)});
 const canvas=document.createElement('canvas');canvas.width=Math.max(1,Math.ceil(view.width));canvas.height=Math.max(1,Math.ceil(view.height));
 await page.render({canvasContext:canvas.getContext('2d',{alpha:false}),viewport:view,background:'#fff'}).promise;
 const data=await new Promise(resolve=>canvas.toBlob(resolve,'image/jpeg',.9));
 if(!data)return false;
 const res=await fetch('api/resolve-cover/'+id,{method:'POST',body:data});if(!res.ok)throw Error('Cover write failed');
 const saved=await res.json();
 if(saved)window.dispatchEvent(new CustomEvent('book-cover-ready',{detail:id}));
 return saved;
}
export async function resolveBookCover(book){
 if(book.format!=='PDF'){
  const res=await fetch('api/resolve-cover/'+book.id,{method:'POST'});if(!res.ok)throw Error('Cover unavailable');return res.json();
 }
 const task=pdfTask(await pdfLibrary(),book);
 try{return await thumbnail(await task.promise,book.id)}
 finally{await task.destroy().catch(()=>{});}
}
async function pdf(book,askPassword) {
 const lib=await pdfLibrary();
 const task=pdfTask(lib,book);
 task.onPassword=(accept,reason)=>{
  askPassword(reason===lib.PasswordResponses.INCORRECT_PASSWORD).then(password=>{
   if(password===null) task.destroy().catch(()=>{});
   else accept(password);
  });
 };
 let doc;
 try {doc=await task.promise;} catch(error) {
  task.destroy().catch(()=>{});
  throw new Error(t('PDF açılamadı. Dosyayı veya parolayı kontrol et.'));
 }
 if(!book.hasCover)thumbnail(doc,book.id).catch(()=>{});
 const metadata=await doc.getMetadata().catch(()=>null);
 const pdfLanguage=metadata?.info?.Language||metadata?.metadata?.get('dc:language');
 const labels=Array.from({length:doc.numPages},(_,i)=>t('Sayfa')+' '+(i+1));
 const toc=[];
 try {
  const flatten=async(list,level=0)=>{
   for(const item of list||[]) {
    const destination=typeof item.dest==='string'?await doc.getDestination(item.dest):item.dest;
    if(destination?.length) {
     const page=typeof destination[0]==='number'?destination[0]:await doc.getPageIndex(destination[0]).catch(()=>-1);
     if(page>=0) toc.push({unit:page,label:item.title,level});
    }
    if(item.items?.length) await flatten(item.items,level+1);
   }
  };
  await flatten(await doc.getOutline());
 } catch {}
 const getPage=i=>doc.getPage(i+1);
 const textPage=pdfTextReader(getPage);
 async function passage(unit){
  const items=(await textPage(unit)).content.items;
  let text='',breakAtEnd=false;
  const spaces=[];
  for(const item of items){
   if(typeof item.str!=='string')continue;
   if(item.str){
    if(breakAtEnd&&text&&!/[-\s]$/u.test(text)&&!/^\s/u.test(item.str)){
     spaces.push(text.length);text+=' ';
    }
    text+=item.str;breakAtEnd=false;
   }
   if(item.hasEOL)breakAtEnd=true;
  }
  // Map display-space positions back to the original PDF text-layer offsets.
  function anchor(offset){
   let lo=0,hi=spaces.length;
   while(lo<hi){const mid=(lo+hi)>>>1;if(spaces[mid]<offset)lo=mid+1;else hi=mid;}
   return offset-lo;
  }
  return {text,anchor};
 }
 // Estimate body size by character count so a heading or a page number cannot dominate.
 const bodySizes=new Map();
 async function bodySize(page){
  if(!bodySizes.has(page.pageNumber)){
   const counts=new Map();
   let total=0;
   for(const item of (await page.getTextContent()).items){
    const n=item.str?.trim().length;
    if(!n)continue;
    const size=Math.round(Math.hypot(item.transform[2],item.transform[3])*page.userUnit*10)/10;
    if(!(size>0))continue;
    counts.set(size,(counts.get(size)||0)+n);total+=n;
   }
   let median=0,seen=0;
   for(const [size,count] of [...counts].sort((a,b)=>a[0]-b[0])){
    seen+=count;if(seen>=total/2){median=size;break;}
   }
   bodySizes.set(page.pageNumber,median);
  }
  return bodySizes.get(page.pageNumber);
 }
 async function render(unit,wrap,fit='page',readingSize=23,_pages=1,sharp=false,signal){
  const page=await getPage(unit);
  signal?.throwIfAborted();
  const natural=page.getViewport({scale:1});
  const area=wrap.parentElement,css=getComputedStyle(wrap);
  const width=Math.max(1,area.clientWidth-parseFloat(css.paddingLeft)-parseFloat(css.paddingRight)-1);
  const height=Math.max(1,area.clientHeight-parseFloat(css.paddingTop)-parseFloat(css.paddingBottom)-1);
  const fitWidth=width/natural.width;
  const whole=Math.min(fitWidth,height/natural.height);
  let scale=fit==='width'?fitWidth:whole;
  if(fit==='reading'){
   const body=await bodySize(page);
   scale=Math.min(fitWidth,Math.max(whole,body?readingSize/body:whole*1.7));
  }
  signal?.throwIfAborted();
  const view=page.getViewport({scale});
  // Rasterize at extra resolution on 1× displays as well as fractional Windows DPI.
  const density=Math.max(2,devicePixelRatio||1);
  const output=Math.min(sharp?Math.max(3,density*1.45):density,sharp?4:3,Math.sqrt((sharp?22e6:14e6)/(view.width*view.height)),16384/Math.max(view.width,view.height));
  const holder=document.createElement('div');
  holder.className='pdf-page';
  holder.style.width=view.width+'px';
  holder.style.height=view.height+'px';
  holder.style.setProperty('--scale-factor',scale*page.userUnit);
  const canvas=document.createElement('canvas');
  canvas.width=Math.ceil(view.width*output);
  canvas.height=Math.ceil(view.height*output);
  canvas.setAttribute('aria-label',labels[unit]);
  const layer=document.createElement('div');
  layer.className='textLayer';
  holder.append(canvas,layer);
  wrap.append(holder);
  const {content}=await textPage(unit);signal?.throwIfAborted();
  const textLayer=new lib.TextLayer({textContentSource:content,container:layer,viewport:view});
  const raster=page.render({canvasContext:canvas.getContext('2d',{alpha:false}),viewport:view,transform:[canvas.width/view.width,0,0,canvas.height/view.height,0,0]});
  const cancel=()=>{raster.cancel();textLayer.cancel();};
  signal?.addEventListener('abort',cancel,{once:true});
  try{await Promise.all([raster.promise,textLayer.render()]);}
  finally{signal?.removeEventListener('abort',cancel);}
  return layer;
 }
 // Retain the PDF text layer's character offsets for notes, search and flashcards.
 async function reflow(unit){
  const items=(await textPage(unit)).content.items.filter(x=>typeof x.str==='string');
  if(!items.some(x=>x.str.trim())||items.some(x=>/[\uE000-\uF8FF\uFFFD]/u.test(x.str)))return null;
  const page=await getPage(unit),bottom=page.view[1],height=page.view[3]-bottom;
  let footStart=items.length;
  // A short trailing line near the bottom containing a page number, separated from body text.
  for(let i=items.length-1;i>=0;i--){
   const y=items[i].transform[5];
   if(y>bottom+height*.13)break;
   if(i>0 && items[i-1].transform[5]-y>Math.max(13,items[i].height*1.6)){
    const tail=items.slice(i).map(x=>x.str).join('').trim();
    if(tail.length<120&&/(?:^|\D)\d{1,5}$/u.test(tail))footStart=i;
    break;
   }
  }
  const fragment=document.createDocumentFragment();
  let paragraph,previous;
  for(const [index,item] of items.entries()){
   const size=Math.hypot(item.transform[2],item.transform[3])||12;
   const line=previous?.hasEOL;
   const gap=previous?previous.transform[5]-item.transform[5]:0;
   if(!paragraph||index===footStart||line&&(gap>size*1.65||gap< -size*2)){
    paragraph=document.createElement('p');paragraph.dir='auto';if(index>=footStart)paragraph.className='pdf-running-footer';fragment.append(paragraph);
   }else if(line){
    const boundary=document.createElement('span');boundary.className='pdf-word-break';paragraph.append(boundary,document.createElement('wbr'));
   }
   paragraph.append(document.createTextNode(item.str));
   if(item.str||item.hasEOL)previous=item;
  }
  return fragment;
 }
 return {
  type:'pdf',language:typeof pdfLanguage==='string'?pdfLanguage:'',labels,toc,render,reflow,passage,textPage,
  getText:async unit=>(await textPage(unit)).content.items.map(item=>item.str||'').join(''),
  close:()=>task.destroy().catch(()=>{}),
 };
}
async function cbz(book) {
 const images=(await read('api/archive/'+book.id,'json')).filter(path=>!/(^|\/)__(?:MACOSX)(\/|$)/.test(path)).sort(bounds.compare);
 if(!images.length) throw new Error(t('Bu çizgi roman arşivinde görsel bulunamadı.'));
 return {
  type:'comic',labels:images.map((_,i)=>t('Sayfa')+' '+(i+1)),
  render:async(unit,wrap,fit,size,count=1)=>{
   const loads=images.slice(unit,unit+count).map((path,i)=>{
    const img=new Image();img.className='comic-page';img.alt=t('Sayfa')+' '+(unit+i+1);
    img.src=archivePath(book.id,path);wrap.append(img);return img.decode();
   });
   await Promise.all(loads);
   await nextFrame();
   return null;
  },
 };
}
export function openFormat(book,askPassword) {
 if(book.format==='DJVU')return import('./djvu.mjs').then(m=>m.openDjvu(book));
 if (book.format==='TXT') return txt(book);
 if (book.format==='EPUB') return epub(book);
 if (book.format==='PDF') return pdf(book,askPassword);
 return cbz(book);
}
