// Inputs are already clipped by subtitleFrame. Only one or two 48px-high
// grayscale lines ever cross the recognition process boundary.
const supported=new Set('auto en tr de es fr it pt nl pl id vi sv ro cs hu da fi no ms az la'.split(' '));
export function supportsLatin(language){return supported.has(language);}

export function captionLines(crop,mode){
 const w=crop.width,h=crop.height;
 if(w<12||h<8||w>1920||h>480)return [];
 const ctx=crop.getContext('2d',{willReadFrequently:true});
 const rgba=ctx.getImageData(0,0,w,h).data;
 let light=0,dark=0;
 for(let i=0;i<rgba.length;i+=16){
  const v=rgba[i+1];light+=v>205;dark+=v<50;
 }
 const inverted=mode==='light'||(mode==='auto'&&light<dark);
 const mask=new Uint8Array(w*h),activity=new Uint16Array(h);
 for(let y=0;y<h;y++)for(let x=1;x<w-1;x++){
  const p=y*w+x,i=p*4,v=rgba[i+1];
  if(inverted?v<155:v>110)continue;
  const delta=Math.max(Math.abs(rgba[i-4+1]-v),Math.abs(rgba[i+4+1]-v));
  if(delta>32){activity[y]++;mask[p]=1;}
 }
 const runs=[];
 const min=Math.max(2,Math.min(10,w*.005));
 for(let y=0;y<h;y++)if(activity[y]>=min){
  const prev=runs.at(-1);
  if(prev&&y-prev.bottom<=3)prev.bottom=y;else runs.push({top:y,bottom:y});
 }
 const rows=runs.filter(r=>r.bottom-r.top>=6);
 if(!rows.length||rows.length>2)return [];
 const out=[];
 for(const {top,bottom} of rows){
  const size=bottom-top+1;
  let left=w,right=0;
  for(let y=top;y<=bottom;y++)for(let x=0;x<w;x++)if(mask[y*w+x]){left=Math.min(left,x);right=Math.max(right,x);}
  if(right-left<5)continue;
  const pad=Math.ceil(size*.22),height=size+pad*2;
  const width=Math.min(960,Math.max(160,8*Math.ceil((right-left+2*pad)*6/height)));
  const target=document.createElement('canvas');
  target.width=width;target.height=48;
  const g=target.getContext('2d',{willReadFrequently:true});
  g.fillStyle=inverted?'#000':'#fff';g.fillRect(0,0,width,48);
  const dw=Math.min(width,Math.ceil((right-left+2*pad)*48/height));
  g.drawImage(crop,left-pad,top-pad,right-left+2*pad,height,0,0,dw,48);
  const bytes=g.getImageData(0,0,width,48).data;
  const pixels=new Uint8Array(width*48);
  for(let i=0;i<pixels.length;i++){
   const k=i*4;
   const v=(bytes[k]+2*bytes[k+1]+bytes[k+2])>>2;
   pixels[i]=inverted?255-v:v;
  }
  out.push({width,pixels});
 }
 return out;
}

export function confident(results){
 if(!results?.length||results.some(r=>r.confidence<.86||!Number.isFinite(r.confidence)||
  !/\p{L}{2}/u.test(r.text)||r.text.length>140))return '';
 return results.map(r=>r.text).join(' ');
}
