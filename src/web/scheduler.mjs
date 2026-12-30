// Each side of a card carries its own interval. Early practice earns only the
// fraction of an interval actually elapsed; a forgotten answer shortens it.
const minute=60000, day=1440;
const clamp=(n,min,max)=>Math.min(max,Math.max(min,n));
export function dueTime(p){
 if(Number.isFinite(p.dueAt))return p.dueAt;
 return Date.parse((p.due||'1970-01-01')+'T00:00:00');
}
export function nextReview(p,grade,now=Date.now()){
 const previous=Math.max(5,p.intervalMinutes||day);
 const ease=clamp(p.ease||2.2,1.4,3.2);
 const step=p.lastGrade===grade?p.relearnStep||0:0;
 const elapsed=p.lastReviewed?Math.max(0,(now-p.lastReviewed)/minute):previous;
 const credit=clamp(elapsed/previous,0,1.25);
 let gapCards=0,interval;
 if(grade==='bad'){
  if(step<5){gapCards=Math.min(5,2+step);interval=5+gapCards;}
  else{
   // Advance failed trials to another day after five learning steps. Early
   // voluntary practice keeps the remaining delay instead of adding days.
   const days=[1,3,7,14,30];
   interval=step===5?day:Math.max(day,credit>=.8?days[Math.min(step-5,days.length-1)]*day:(dueTime(p)-now)/minute);
  }
 }else if(grade==='ok'&&(!p.reviews||p.gapCards)&&step<3){
  gapCards=Math.min(8,4+step);interval=30;
 }else{
  const base=grade==='perfect'?3*day:grade==='good'?day:Math.round(day/2);
  const multiplier=grade==='perfect'?ease*1.7:grade==='good'?ease:1.35;
  const remaining=Math.max(0,(dueTime(p)-now)/minute);
  interval=!p.reviews||p.gapCards?base:Math.max(base,remaining+previous*credit*multiplier);
 }
 interval=clamp(Math.round(interval),5,day*3650);
 const dueAt=now+interval*minute,date=new Date(dueAt);
 const due=[date.getFullYear(),String(date.getMonth()+1).padStart(2,'0'),String(date.getDate()).padStart(2,'0')].join('-');
 return {lastGrade:grade,intervalMinutes:interval,gapCards,relearnStep:(grade==='bad'||gapCards)?(grade==='bad'&&step>5&&credit<.8?step:step+1):0,ease:clamp(ease+({bad:-.18,ok:-.04,good:.06,perfect:.14}[grade]||0),1.4,3.2),lastReviewed:now,lapses:(p.lapses||0)+(grade==='bad'?1:0),dueAt,due};
}
export function intervalLabel(n,locale){
 const [value,unit]=n<60?[n,'minute']:n<day?[Math.round(n/60),'hour']:[Math.round(n/day),'day'];
 return new Intl.RelativeTimeFormat(locale,{numeric:'always',style:'short'}).format(value,unit);
}
