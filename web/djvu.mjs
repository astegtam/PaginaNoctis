import {t} from './i18n.mjs';
export async function openDjvu(book){
 const worker=new Worker(new URL('./djvu-worker.mjs',import.meta.url),{type:'module'});
 let seq=0;const pending=new Map();
 function stop(error){worker.terminate();for(const job of pending.values())job.reject(error);pending.clear();}
 worker.onerror=e=>stop(Error(e.message));
 worker.onmessage=({data})=>{
  const job=pending.get(data.id);if(!job)return;pending.delete(data.id);
  if(data.error)job.reject(Error(data.error));else job.resolve(data);
 };
 function send(args){return new Promise((resolve,reject)=>{const id=++seq;pending.set(id,{resolve,reject});worker.postMessage({...args,id});});}
 try{
  const {count}=await send({book:book.id});
  if(!count)throw Error('Empty or unsupported DjVu document.');
  return {type:'comic',labels:Array.from({length:count},(_,i)=>t('Sayfa')+' '+(i+1)),
   async render(unit,wrap,fit){
    const area=wrap.parentElement;
    const page=await send({unit,fit,width:Math.max(32,area.clientWidth-32),height:Math.max(32,area.clientHeight-24)});
    const canvas=document.createElement('canvas');canvas.width=page.w;canvas.height=page.h;canvas.style.width=page.cssWidth+'px';canvas.style.maxWidth='100%';canvas.style.height='auto';canvas.style.alignSelf='start';
    canvas.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(page.pixels),page.w,page.h),0,0);
    wrap.append(canvas);return null;
   },close:()=>stop(new DOMException('Closed','AbortError'))};
 }catch(e){stop(e);throw e;}
}
