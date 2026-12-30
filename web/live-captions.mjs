// Display the entire frame immediately. A delayed history write or an older
// translation can never delay recognition or replace a more recent frame.
export function liveCaptions({show,cancel,translate,record,error}){
 let revision=0,last='',closed=false;
 function push(lines){
  const original=lines.join(' ');
  if(closed||last===original)return;
  last=original;
  const generation=++revision;
  cancel();
  show(original);
  const display=lines.slice();
  for(const [index,line] of lines.entries()){
   const answer=Promise.resolve(translate(line)).catch(()=>'');
   answer.then(value=>{
    if(!value||closed||generation!==revision)return;
    display[index]=value;
    show(display.join(' '));
   });
   record(line,answer).catch(error);
  }
 }
 return {push,stop(){closed=true;revision++;cancel();}};
}
