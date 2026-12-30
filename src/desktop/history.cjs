// The built-in catalog only accepts the original language pairs. Store additional
// pairs in a profile-scoped, indexed database and use the same expiry preference.
module.exports=function history(dir,allowed){
 let db,life=0,last=0;
 function prune(){
  if(life&&db)db.prepare('DELETE FROM cues WHERE time<=?').run(Date.now()-life*60000);
 }
 function open(){
  if(db)return;
  const {DatabaseSync}=require('node:sqlite');
  db=new DatabaseSync(require('node:path').join(dir,'multilingual.sqlite'));
  db.exec('CREATE TABLE IF NOT EXISTS cues(time INTEGER PRIMARY KEY, source TEXT, target TEXT, text TEXT, translation TEXT)');
  last=db.prepare('SELECT max(time) AS at FROM cues').get().at||0;
  prune();
 }
 setInterval(prune,10000).unref();
 return function chat({op,minutes,row,before}){
  if(op==='life'){
   if(!Number.isInteger(minutes)||minutes<0||minutes>5256000)throw Error('Invalid retention');
   life=minutes;prune();return;
  }
  open();
  if(op==='list'){
   prune();
   return db.prepare('SELECT * FROM cues WHERE time<? ORDER BY time DESC LIMIT 51').all(before||Number.MAX_SAFE_INTEGER);
  }
  const {source,target,text,translation,time}=row;
  if(!allowed(target)||!(allowed(source)||source==='auto')||typeof text!=='string'||!text.trim()||text.length>4000)throw Error('Invalid caption');
  if(op==='add'){
   last=Math.max(last+1,Date.now());
   db.prepare('INSERT INTO cues VALUES(?,?,?,?,?)').run(last,source,target,text,'');
   return {time:last,source,target,text,translation:''};
  }
  if(op==='update'&&typeof translation==='string'&&translation.length<16000)db.prepare('UPDATE cues SET translation=? WHERE time=? AND text=?').run(translation,time,text);
 };
};
