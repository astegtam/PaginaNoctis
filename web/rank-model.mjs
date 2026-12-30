import rules from './rank-rules.json' with {type:'json'};
import {advance,dateKey,fromKey,minute} from './focus-model.mjs';
export {rules};

export const initialRank=()=>({disabled:false,simple:0,ghoul:0,exam:null,retry:'',notices:[]});
export const level=xp=>Math.floor(Math.sqrt(xp/rules.levelFactor));

export function rankTotals(days,reviewDays,goal,goalHistory={},today=dateKey(new Date())){
 const keys=[...new Set([...days.keys(),...Object.keys(reviewDays)])].sort();
 const targets=Object.keys(goalHistory).sort();
 let xp=0,active=0,lastWork='';
 for(const day of keys){
  if(day>today)break;
  const minutes=Math.floor((days.get(day)?.tracked||0)/minute);
  if(minutes>=rules.activeMinutes)active++;
  if(days.get(day)?.tracked>0)lastWork=day;
  const target=goalHistory[targets.findLast(key=>key<=day)]??goal;
  const raw=minutes*rules.trackedMinuteXP+Object.values(reviewDays[day]||{}).filter(Boolean).length*rules.dueReviewXP+(minutes>=target?rules.goalXP:0);
  xp+=Math.min(raw,rules.dailyFullXP)+Math.max(0,raw-rules.dailyFullXP)*rules.dailyExtraRate;
 }
 return {xp,active,lastWork,hungry:!!lastWork&&today>=dateKey(advance(fromKey(lastWork),rules.hungerDays))};
}

export function examProgress(exam,days,today){
 const rule=rules.ghoul[exam.rank].exam;
 const end=dateKey(advance(fromKey(exam.start),rule.days));
 let hits=0;
 for(const [key,day] of days){
  if(key>=exam.start&&key<end&&key<=today&&day.tracked>=rule.minutes*minute)hits++;
 }
 return {hits,end,passed:hits>=rule.hits,expired:today>=end};
}

export function canStartExam(rank,totals,today){
 const next=rules.ghoul[rank.ghoul+1];
 return !rank.disabled&&!rank.exam&&!!next?.exam&&(!rank.retry||today>=rank.retry)&&totals.xp>=next.xp&&totals.active>=next.days;
}

export function settleRank(previous,totals,days,today){
 const next={...previous,notices:[...(previous.notices||[])]};
 if(next.disabled)return next;
 function promote(ladder,rank){
  next[ladder]=rank;
  next.notices.push({ladder,rank});
 }
 while(rules.simple[next.simple+1]?.xp<=totals.xp)promote('simple',next.simple+1);
 if(next.ghoul===0&&totals.xp>=rules.ghoul[1].xp&&totals.active>=rules.ghoul[1].days)promote('ghoul',1);
 if(next.exam){
  const progress=examProgress(next.exam,days,today);
  if(progress.passed){
   promote('ghoul',next.exam.rank);
   next.exam=null;next.retry='';
  }else if(progress.expired){
   next.exam=null;next.retry=dateKey(advance(fromKey(progress.end),rules.retryDays));
  }
 }
 return next;
}
