import {captionLines,confident,supportsLatin} from './latin-ocr.mjs';
const asset=file=>new URL('./vendor/ocr/'+file,import.meta.url).href;
export async function captionOCR(id='auto',improved=false,offline=false){
 if(improved&&supportsLatin(id)){
  let fallback,stopped=false;
  return {script:id,improved:true,
   async standard(){
    if(!fallback)fallback=captionOCR(id,false,true).catch(()=>{fallback=null;return null;});
    return fallback;
   },
   terminate(){if(stopped)return;stopped=true;fallback?.then(w=>w?.terminate()).catch(()=>{});}
  };
 }
 const {default:Tesseract}=await import('./vendor/ocr/tesseract.esm.min.js');
 const pack=await window.subtitleCapture.model(id==='auto'?'en':id,offline);
 if(!pack)return null;
 const model=[pack];
 const worker=await Tesseract.createWorker(model,1,{
  workerPath:asset('worker.min.js'),corePath:asset('tesseract-core-lstm.js'),langPath:asset(''),
  workerBlobURL:false,cacheMethod:'none'
 });
 worker.script=id;
 try{await worker.setParameters({tessedit_pageseg_mode:Tesseract.PSM.SINGLE_BLOCK,user_defined_dpi:'150'});return worker;}
 catch(error){await worker.terminate();throw error;}
}
export function subtitleFrame(video,crop,canvas){
 const w=video.videoWidth,h=video.videoHeight;if(!w||!h)return false;
 const sw=Math.max(1,crop.w*w),sh=Math.max(1,crop.h*h);
 const scale=Math.min(3,1920/sw,480/sh,crop.lineHeight?38/crop.lineHeight:3);
 canvas.width=Math.max(4,Math.round(scale*sw));canvas.height=Math.max(4,Math.round(scale*sh));
 const ctx=canvas.getContext('2d',{willReadFrequently:true});
 ctx.drawImage(video,crop.x*w,crop.y*h,sw,sh,0,0,canvas.width,canvas.height);
 return true;
}
// Preserve antialiased letter edges on the first pass. For difficult scenes,
// compare local light/dark strokes against their surroundings in each RGB channel.
function contrastFrame(source,light){
 const w=source.width,h=source.height,canvas=document.createElement('canvas');
 canvas.width=w;canvas.height=h;
 const ctx=canvas.getContext('2d',{willReadFrequently:true});
 const img=source.getContext('2d').getImageData(0,0,w,h),pixels=img.data;
 const blur=document.createElement('canvas');blur.width=w;blur.height=h;
 const bg=blur.getContext('2d',{willReadFrequently:true});bg.filter='blur(8px)';bg.drawImage(source,0,0);
 const background=bg.getImageData(0,0,w,h).data;
 for(let i=0;i<pixels.length;i+=4){
  const direction=light?1:-1;
  const delta=Math.max(direction*(pixels[i]-background[i]),direction*(pixels[i+1]-background[i+1]),direction*(pixels[i+2]-background[i+2]));
  const value=Math.max(0,Math.min(255,255-(delta-8)*6));pixels[i]=pixels[i+1]=pixels[i+2]=value;
 }
 ctx.putImageData(img,0,0);return canvas;
}
export async function readSubtitle(worker,source,mode,active=()=>true){
 if(worker.improved){
  const lines=captionLines(source,mode);
  const text=await recognizeLatin(worker,lines,window.subtitleCapture.lines,active);
  if(text===null)return null;
  if(text){worker.usedAI=true;return text;}
  worker.usedAI=false;
  const base=await worker.standard();
  if(!active()||!base)return '';
  return readSubtitle(base,source,mode,active);
 }
 const passes=mode==='light'?['light','raw']:mode==='dark'?['dark','raw']:['raw','light','dark'];
 let best={score:0,words:[]};
 for(const pass of passes){
  if(!active())return '';
  const frame=pass==='raw'?source:contrastFrame(source,pass==='light');
  const {data}=await worker.recognize(frame,{}, {blocks:true});
  const all=(data.blocks||[]).flatMap(b=>b.paragraphs).flatMap(p=>p.lines).flatMap(l=>l.words);
  // A standalone vertical stroke before an English verb is often a misread pronoun.
  if(['en','auto'].includes(worker.script))for(let i=0;i<all.length-1;i++){
   const token=all[i];
   if((token.text==='I'&&token.confidence>=30||/^[|l]$/.test(token.text)&&token.confidence>=50)&&/^(am|was|have|had|can|could|will|would|do|did|should|must|might|want|think|know|need|feel|see|hope|wish|believe|guess|mean|thought|saw|never|just)\b/i.test(all[i+1].text)){token.text='I';token.confidence=Math.max(65,token.confidence);}
  }
  const words=all.filter(w=>/[\p{L}\p{N}]/u.test(w.text)&&!/[¥<>_=|~]/.test(w.text)&&w.confidence>=45);
  if(!words.length)continue;
  const avg=words.reduce((n,w)=>n+w.confidence,0)/words.length;
  const score=avg-18*(all.length-words.length)/Math.max(1,all.length);
  if(score>=72 && score+Math.min(words.length,12)>best.score)best={score:score+Math.min(words.length,12),words};
  if(words.length===all.length&&score>=90&&words.every(w=>w.confidence>=78))break;
 }
 // OCR may merge a one-letter English word with its neighbour. Split
 // only when the glyph spacing matches other word gaps on this line.
 if(['en','auto'].includes(worker.script)){
  for(const [i,w] of best.words.entries()){
   if(!/^[AIa][a-z]{2,}$/.test(w.text)||w.symbols?.length!==w.text.length)continue;
   const [first,second]=w.symbols;
   const gap=second.bbox.x0-first.bbox.x1;
   const height=w.bbox.y1-w.bbox.y0;
   const next=best.words[i+1]?.bbox;
   if(!next||next.y1<w.bbox.y0||next.y0>w.bbox.y1)continue;
   const between=next.x0-w.bbox.x1;
   if(between>0&&gap>height*.31&&gap>=between*.75)w.text=w.text[0]+' '+w.text.slice(1);
  }
 }
 return best.words.map(w=>w.text).join(['zh-CN','zh-TW','ja'].includes(worker.script)?'':' ');
}
export function sentences(raw,id='auto'){
 const line=raw.replace(/(\p{L})-\n(\p{Ll})/gu,'$1$2').replace(/\s+/gu,' ').trim();
 return [...new Intl.Segmenter(id==='auto'?undefined:id,{granularity:'sentence'}).segment(line)].map(s=>s.segment.trim()).filter(s=>s.length<=700&&/\p{L}[\p{L}\p{M}]/u.test(s));
}

export async function recognizeLatin(worker,lines,recognize,active,now=Date.now){
 if(!lines.length){worker.reason='empty';worker.retryAt=0;return '';}
 if(now()<worker.retryAt){worker.reason='retry';return '';}
 let answer;
 try{answer=await recognize(lines);}catch{answer=null;}
 if(!active())return '';
 if(answer?.skip)return null;
 if(!answer){
  worker.failures=(worker.failures||0)+1;
  worker.retryAt=now()+Math.min(8000,500*2**Math.min(worker.failures,4));
  worker.reason='retry';
  return '';
 }
 worker.failures=worker.retryAt=0;
 const text=confident(answer.results);
 worker.reason=text?'':'uncertain';
 return text;
}
