// SPDX-License-Identifier: MIT
// Regenerate the Windows and browser icons from a self-contained SVG.
const {execFileSync}=require('node:child_process');
const fs=require('node:fs');
const path=require('node:path');
const assert=require('node:assert/strict');
const root=path.resolve(__dirname,'..');
const sizes=[16,24,32,48,64,128,256];
const header=Buffer.alloc(6+sizes.length*16);
header.writeUInt16LE(1,2);
header.writeUInt16LE(sizes.length,4);
let offset=header.length;
const layers=sizes.map((size,index)=>{
  const png=execFileSync('inkscape',[
    path.join(root,'artwork/book.svg'),'--export-type=png','--export-filename=-',
    '--export-area-page','--export-png-color-mode=RGBA_8','--export-width='+size
  ],{env:{...process.env,SOURCE_DATE_EPOCH:'0'}});
  assert.equal(png.readUInt32BE(0),0x89504e47);
  assert.equal(png.readUInt32BE(16),size);
  assert.equal(png.readUInt32BE(20),size);
  assert.equal(png[25],6);
  const pos=6+index*16;
  header[pos]=header[pos+1]=size===256?0:size;
  header.writeUInt16LE(1,pos+4);
  header.writeUInt16LE(32,pos+6);
  header.writeUInt32LE(png.length,pos+8);
  header.writeUInt32LE(offset,pos+12);
  offset+=png.length;
  return png;
});
const outputs=[
  ['desktop/PaginaNoctis.ico',Buffer.concat([header,...layers])],
  ['desktop/icon.png',layers.at(-1)],
  ['web/assets/icon.png',layers.at(-1)]
];
for(const [file,data] of outputs){
  const dest=path.join(root,file);
  if(process.argv.includes('--check'))assert.ok(data.equals(fs.readFileSync(dest)),file+' differs from rendered source');
  else fs.writeFileSync(dest,data);
}
