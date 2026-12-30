export const minute=60000;
export const dateKey=date=>[date.getFullYear(),String(date.getMonth()+1).padStart(2,'0'),String(date.getDate()).padStart(2,'0')].join('-');
export const fromKey=key=>new Date(key+'T00:00:00');
export function advance(date,n){const next=new Date(date);next.setDate(next.getDate()+n);return next;}
export function monday(date){
 const start=new Date(date.getFullYear(),date.getMonth(),date.getDate());
 return advance(start,-((start.getDay()+6)%7));
}
export function habitTarget(habit,day){
 return habit.plans.filter(p=>p.from<=day).at(-1)?.days[(fromKey(day).getDay()+6)%7]||0;
}

// A running timer owns overlapping minutes, followed by reading and manual logs.
// Split at the actual local midnight so a change of time zone offset is handled.
export function focusTimeline(sessions){
 const priorities={timer:0,reading:1,manual:2};
 const events=Object.values(sessions).flatMap(row=>[[row.start,true,row],[row.end,false,row]]).sort((a,b)=>a[0]-b[0]);
 const active=[new Map(),new Map(),new Map()],days=new Map();
 let previous=events[0]?.[0];
 for(const [stamp,starting,row] of events){
  const current=active.find(group=>group.size)?.values().next().value;
  if(current&&previous<stamp){
   let start=previous;
   while(start<stamp){
    const date=new Date(start),key=dateKey(date);
    const end=Math.min(stamp,+advance(fromKey(key),1));
    if(!days.has(key))days.set(key,{total:0,tracked:0,tasks:new Map(),spans:[]});
    const day=days.get(key),duration=end-start;
    day.total+=duration;
    if(current.source!=='manual')day.tracked+=duration;
    const task=current.task||'';
    const bucket=day.tasks.get(task)||{label:current.label,total:0};
    bucket.total+=duration;day.tasks.set(task,bucket);
    const last=day.spans.at(-1);
    if(last?.end===start&&last.id===current.id)last.end=end;
    else day.spans.push({...current,start,end});
    start=end;
   }
  }
  const group=active[priorities[row.source]];
  if(starting)group.set(row.id,row);else group.delete(row.id);
  previous=stamp;
 }
 return days;
}

export function completedHabits(habits,key,day){
 return habits.filter(habit=>{
  const target=habitTarget(habit,key);
  const timed=(day?.tasks.get(habit.id)?.total||0)/minute;
  return target>0&&Math.max(timed,habit.logs[key]||0)>=target;
 }).length;
}

export function reportPeriods(anchor,filter){
 const date=fromKey(anchor);
 const day=n=>advance(date,n);
 const week=monday(date);
 const month=n=>new Date(date.getFullYear(),date.getMonth()+n,1);
 const year=n=>new Date(date.getFullYear()+n,0,1);
 const step=filter==='day'?day:filter==='week'?n=>advance(week,7*n):filter==='month'?month:year;
 const start=step(0),end=step(1);
 const size=filter==='day'?14:filter==='week'?7:12;
 const bins=filter==='year'?Array.from({length:12},(_,i)=>new Date(date.getFullYear(),i,1)):
  filter==='month'?Array.from({length:new Date(end.getFullYear(),end.getMonth(),0).getDate()},(_,i)=>advance(start,i)):
  Array.from({length:size},(_,i)=>filter==='day'?day(i-13):advance(start,i));
 return {start,end,bins,previous:dateKey(step(-1)),next:dateKey(end)};
}
