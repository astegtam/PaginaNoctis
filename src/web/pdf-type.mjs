// JunicodeWL's legacy small caps, oldstyle digits and discretionary ligatures.
// Substitution is restricted to the identified publisher font: private-use codes
// can mean entirely different things in a math or music font.
const unusual=/[\u0c17\ueeca-\ueece\uf1bc\uf730-\uf739\uf761-\uf77a]/u;
const ligatures=new Map([
 [0xeeca,'fr'],[0xeecb,'ft'],[0xeecc,'fü'],[0xeecd,'fy'],[0xeece,'fft'],[0xf1bc,'fö'],[0x0c17,'j'],
]);
function decodeJunicode(str){
 return str.replace(/[\u0c17\ueeca-\ueece\uf1bc\uf730-\uf739\uf761-\uf77a]/gu,char=>{
  const cp=char.codePointAt(0);
  return ligatures.get(cp)??String.fromCharCode(cp-0xf700);
 });
}
export function pdfTextReader(getPage){
 const cache=new Map();
 async function read(unit){
  const page=await getPage(unit),content=await page.getTextContent();
  const suspect=content.items.filter(item=>typeof item.str==='string'&&unusual.test(item.str));
  if(!suspect.length)return {content};
  const fonts=new Set();
  for(const item of suspect){
   const name=content.styles?.[item.fontName]?.pdfFontName;
   if(typeof name==='string'&&/^(?:[A-Z]{6}\+)?JunicodeWL(?:-|$)/i.test(name))fonts.add(item.fontName);
  }
  if(!fonts.size)return {content};
  let oldText='',newText='';
  const positions=[],deltas=[];
  const items=content.items.map(item=>{
   if(typeof item.str!=='string')return item;
   const str=fonts.has(item.fontName)?decodeJunicode(item.str):item.str;
   if(str!==item.str&&str.length!==item.str.length){
    let extra=newText.length-oldText.length;
    for(let i=0;i<item.str.length;i++){
     const add=decodeJunicode(item.str[i]).length-1;
     if(add){extra+=add;positions.push(oldText.length+i+1);deltas.push(extra);}
    }
   }
   oldText+=item.str;newText+=str;
   return str===item.str?item:{...item,str};
  });
  function displayOffset(n){
   let lo=0,hi=positions.length;
   while(lo<hi){const mid=(lo+hi)>>>1;if(positions[mid]<=n)lo=mid+1;else hi=mid;}
   return n+(lo?deltas[lo-1]:0);
  }
  // Keep highlights and card links created by previous releases anchored.
  function restore(mark){
   if(!mark?.quote||newText.slice(mark.start,mark.end)===mark.quote||oldText.slice(mark.start,mark.end)!==mark.quote)return mark;
   const start=displayOffset(mark.start),end=displayOffset(mark.end);
   return {...mark,start,end,quote:newText.slice(start,end),displayQuote:mark.displayQuote&&decodeJunicode(mark.displayQuote)};
  }
  return {content:{...content,items},restore};
 }
 return function textPage(unit){
  if(!cache.has(unit)){
   if(cache.size>=4)cache.delete(cache.keys().next().value);
   const promise=read(unit).catch(error=>{if(cache.get(unit)===promise)cache.delete(unit);throw error;});cache.set(unit,promise);
  }
  return cache.get(unit);
 };
}
