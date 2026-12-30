const {allowed}=require('./ocr-data.cjs');

// One generation per visible caption. Manual history lookups are independent.
module.exports=function translation(fetch, budgets=[1200,800]){
 let live=new AbortController();
 const cache=new Map();
 function cancel(){
  live.abort();
  live=new AbortController();
 }
 async function translate({word,source,target,visible=false}){
  if(typeof word!=='string'||!word.trim()||word.length>4000||
    !(source==='auto'||allowed(source))||!allowed(target))throw Error('Invalid translation request');
  if(source===target)return word;
  const key=JSON.stringify([source,target,word]);
  const hit=cache.get(key);
  if(hit&&Date.now()<hit.until)return hit.text;
  const owner=visible?live.signal:null;
  for(let i=0;i<budgets.length;i++){
   owner?.throwIfAborted();
   const timeout=AbortSignal.timeout(budgets[i]);
   const signal=owner?AbortSignal.any([owner,timeout]):timeout;
   const fallback=i>0&&source!=='auto'&&Buffer.byteLength(word)<=500;
   const url=fallback?'https://api.mymemory.translated.net/get?'+new URLSearchParams({q:word,langpair:source+'|'+target})
    :'https://translate.googleapis.com/translate_a/single?'+new URLSearchParams({client:'gtx',dt:'t',sl:source,tl:target,q:word});
   try{
    const response=await fetch(url,{signal,credentials:'omit',redirect:'error'});
    if(!response.ok)throw Error('Provider unavailable');
    const data=await response.json();
    signal.throwIfAborted();
    const text=fallback?(Number(data.responseStatus)===200&&!data.quotaFinished&&data.responseData?.translatedText)
      :data[0].map(part=>part[0]||'').join('');
    if(typeof text!=='string'||!text.trim()||text.length>9000)throw Error('Invalid translation');
    if(cache.size>=128)cache.delete(cache.keys().next().value);
    cache.set(key,{text:text.trim(),until:Date.now()+60000});
    return text.trim();
   }catch{owner?.throwIfAborted();}
  }
  throw Error('Translation unavailable');
 }
 return {translate,cancel,reset(){cancel();cache.clear();}};
};
