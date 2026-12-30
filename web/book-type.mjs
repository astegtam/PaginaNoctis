// EPUB documents can declare their own encoding; fetch().text() always uses UTF-8.
export function decodeBookText(raw, markup=false) {
 const bytes=new Uint8Array(raw);
 const head=new TextDecoder('windows-1252').decode(bytes.subarray(0,1024));
 let encoding;
 if(bytes[0]===0xff&&bytes[1]===0xfe)encoding='utf-16le';
 else if(bytes[0]===0xfe&&bytes[1]===0xff)encoding='utf-16be';
 else if(markup&&bytes[0]===60&&bytes[1]===0)encoding='utf-16le';
 else if(markup&&bytes[0]===0&&bytes[1]===60)encoding='utf-16be';
 else if(markup&&!(bytes[0]===0xef&&bytes[1]===0xbb&&bytes[2]===0xbf)){
  encoding=head.match(/^\s*<\?xml\b[^>]*?\bencoding\s*=\s*["']([^"']+)/i)?.[1]
   ||head.match(/<meta\b[^>]*?\bcharset\s*=\s*["']?([\w-]+)/i)?.[1];
 }
 if(encoding){try{return new TextDecoder(encoding).decode(raw);}catch{}}
 try{return new TextDecoder('utf-8',{fatal:true}).decode(raw);}
 catch{return new TextDecoder('windows-1254').decode(raw);}
}

const privateGlyph=/[\uE000-\uF8FF\u{F0000}-\u{FFFFD}\u{100000}-\u{10FFFD}]/u;
const familyKey=s=>s.trim().replace(/^["']|["']$/g,'').toLowerCase();
const fontSources=/url\(\s*(?:"([^"]+)"|'([^']+)'|([^)'"]+))\s*\)/gi;

// Preserve publisher glyphs used for initials, ornaments and phonetic notation.
// The only styles taken from a book are font choices, never its layout or colours.
export function bookGlyphs({resolve,loadText,loadBytes,packageDoc,encrypted}){
 const records=new Map(),faces=new Set(),styles=new Map();
 let closed=false,keys;
 async function keyFor(path){
  if(!encrypted)return null;
  keys??=loadText('META-INF/encryption.xml').then(async raw=>{
   const doc=new DOMParser().parseFromString(raw,'text/xml'),map=new Map();
   const uid=packageDoc.documentElement.getAttribute('unique-identifier');
   const identifier=Array.from(packageDoc.getElementsByTagNameNS('*','identifier')).find(x=>x.id===uid)?.textContent||'';
   for(const item of doc.getElementsByTagNameNS('*','EncryptedData')){
    const method=item.getElementsByTagNameNS('*','EncryptionMethod')[0]?.getAttribute('Algorithm');
    const ref=item.getElementsByTagNameNS('*','CipherReference')[0]?.getAttribute('URI');
    if(!ref)continue;
    const file=resolve('',ref);if(!file)continue;
    if(method==='http://www.idpf.org/2008/embedding'&&identifier){
     const digest=await crypto.subtle.digest('SHA-1',new TextEncoder().encode(identifier.replace(/[\t\n\r ]/g,'')));
     map.set(file,{key:new Uint8Array(digest),length:1040});
    }else if(method==='http://ns.adobe.com/pdf/enc#RC'){
     const hex=identifier.trim().replace(/^urn:uuid:/i,'').replaceAll('-','');
     if(/^[\da-f]{32}$/i.test(hex))map.set(file,{key:Uint8Array.from(hex.match(/../g),v=>parseInt(v,16)),length:1024});
    }
   }return map;
  }).catch(()=>new Map());
  return (await keys).get(path);
 }
 function faceFor(path,style){
  const key=path+'|'+style;
  if(!records.has(key)){
   const alias='BookGlyph'+crypto.randomUUID().replaceAll('-','');
   records.set(key,(async()=>{
    const bytes=new Uint8Array(await loadBytes(path)),mask=await keyFor(path);
    if(mask)for(let i=0;i<Math.min(mask.length,bytes.length);i++)bytes[i]^=mask.key[i%mask.key.length];
    const face=await new FontFace(alias,bytes,{style}).load();
    if(closed)return null;
    document.fonts.add(face);faces.add(face);return alias;
   })().catch(()=>null));
  }return records.get(key);
 }
 function parse(css,path){
  const sheet=new CSSStyleSheet();sheet.replaceSync(css);
  const families=[],assignments=[];
  for(const rule of sheet.cssRules){
   if(rule.type===CSSRule.FONT_FACE_RULE){
    const name=familyKey(rule.style.fontFamily);
    for(const match of rule.style.getPropertyValue('src').matchAll(fontSources)){
     const file=resolve(path,(match[1]||match[2]||match[3]).trim());
     if(file){families.push({name,file,style:rule.style.fontStyle||'normal'});break;}
    }
   }else if(rule.type===CSSRule.STYLE_RULE&&rule.style.fontFamily){
    assignments.push([rule.selectorText,rule.style.fontFamily]);
   }
  }return {families,assignments};
 }
 async function annotate(doc,path){
  const privateText=privateGlyph.test(doc.body.textContent);
  const sheets=await Promise.all(Array.from(doc.querySelectorAll('style,link[rel~=stylesheet]'),async el=>{
   if(el.localName==='style')return parse(el.textContent,path);
   const file=resolve(path,el.getAttribute('href'));
   if(!file)return;
   if(!styles.has(file))styles.set(file,loadText(file).then(css=>parse(css,file)).catch(()=>null));
   return styles.get(file);
  }));
  const families=new Map(),byElement=new WeakMap();
  for(const sheet of sheets.filter(Boolean)){
   for(const face of sheet.families){const list=families.get(face.name)||[];list.push(face);families.set(face.name,list);}
   for(const [selector,name] of sheet.assignments){
    try{for(const el of doc.querySelectorAll(selector))byElement.set(el,name);}catch{}
   }
  }
  const result=new Map();
  if(!families.size||!privateText&&![...families.keys()].some(name=>/(symbol|dingbat|wingding|webding)/i.test(name)))return result;
  // These temporary ids are minted here and stripped by the caller before display.
  for(const el of doc.body.querySelectorAll('[data-reader-glyph]'))el.removeAttribute('data-reader-glyph');
  const walker=doc.createTreeWalker(doc.body,NodeFilter.SHOW_TEXT);
  const targets=[];
  while(walker.nextNode()){
   const node=walker.currentNode,el=node.parentElement;
   if(!node.textContent.trim()||el.closest('script,style'))continue;
   let name='';
   for(let parent=el;parent&&!name;parent=parent.parentElement){
    name=parent.style?.fontFamily||parent.getAttribute('face')||byElement.get(parent)||'';
   }
   const list=name.split(',').flatMap(n=>families.get(familyKey(n))||[]);
   if(!list.length||!privateGlyph.test(node.textContent)&&!/(symbol|dingbat|wingding|webding)/i.test(name))continue;
   targets.push([node,list]);
  }
  for(const [node,list] of targets){
   const aliases=(await Promise.all(list.map(f=>faceFor(f.file,f.style)))).filter(Boolean);
   if(!aliases.length)continue;
   const span=doc.createElement('span'),id=String(result.size);
   span.setAttribute('data-reader-glyph',id);node.replaceWith(span);span.append(node);
   result.set(id,aliases.join(','));
  }
  return result;
 }
 return {annotate,close(){closed=true;for(const face of faces)document.fonts.delete(face);faces.clear();}};
}
