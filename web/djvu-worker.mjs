import init,{WasmDocument} from './vendor/djvu/djvu_rs.js';
let doc;
onmessage=async({data})=>{
 const {id,book,unit,fit,width,height}=data;
 try{
  if(book){
   await init();const response=await fetch('./api/book/'+book).catch(()=>null);
   // The worker is served beside the application modules under the session URL.
   if(!response?.ok)throw Error('DjVu file unavailable');
   doc=WasmDocument.from_bytes(new Uint8Array(await response.arrayBuffer()));
   postMessage({id,count:doc.page_count()});return;
  }
  const page=doc.page(unit);
  try{
   const w=page.width_at(72),h=page.height_at(72);
   const ratio=fit==='width'?width/w:Math.min(width/w,height/h);
   const dpi=Math.max(1,Math.floor(72*Math.min(ratio*1.6,Math.sqrt(10e6/(w*h)),8192/Math.max(w,h))));
   const pixels=page.render(dpi);
   postMessage({id,w:page.width_at(dpi),h:page.height_at(dpi),pixels,text:page.text()||'',cssWidth:w*ratio},[pixels.buffer]);
  }finally{page.free();}
 }catch(error){postMessage({id,error:String(error?.message||error)});}
};
