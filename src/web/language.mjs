import profiles from './vendor/language-profiles.mjs';
const vocabulary={
 en:'hello english the and is were with from they of had was into this that his her have she he you my not there as their it',
 de:'hallo guten morgen danke deutsch haus der die das mit ein eine einer eines und ich sie ist sind nicht wir ihm ihr daß dass den dem sich zur wie aus über auf doch als hatte war zum',
 es:'hola buenos días gracias el los las una unos que del con para por como pero había sus estaba muy ellos este esta es',
 tr:'merhaba teşekkürler günaydın bir bu için ile gibi daha ve ama çok onun ben sen diye sonra kadar çünkü değil hiçbir nasıl',
 fr:'bonjour merci salut suis les des une pour avec était dans aux elle leur mais pas ce ces sur qui',
 it:'ciao buongiorno grazie gli delle dello degli una con nel nella non che per lui era sono più come anche',
 la:'est sunt erat erant esse atque autem quod quid quae qui quem mihi tibi eius enim etiam puella puer pueri puellae cum non sed ut ad per et in omnia omnium gallia divisa partes tres veni vidi vici homines librum legit dixit',
};
const ranks=Object.fromEntries(Object.entries(profiles).map(([lang,list])=>[lang,new Map(list.split('|').map((v,i)=>[v,1-i/400]))]));
const dictionaries=Object.fromEntries(Object.entries(vocabulary).map(([k,v])=>[k,new Set(v.split(' '))]));
export function knownLanguage(tag){
 const code=(typeof tag==='string'?tag:'').toLowerCase().split(/[-_]/)[0];
 return code&&(code in vocabulary||code==='ru'||code==='ja')?code:'';
}
export function detectLanguage(text,fallback=''){
 const sample=text.slice(0,3500).normalize('NFC').toLowerCase();
 const tokens=sample.match(/[\p{L}\p{M}]+/gu)||[];
 if(!tokens.length)return knownLanguage(fallback);
 if(/[ぁ-ヿ]/u.test(sample))return 'ja';
 const cyr=sample.match(/\p{Script=Cyrillic}/gu)?.length||0;
 if(cyr>=3&&cyr>tokens.join('').length*.35)return 'ru';
 const plain=' '+tokens.join(' ')+' ';
 const scores=[];
 for(const [lang,dict] of Object.entries(dictionaries)){
  let score=0;
  for(const w of tokens)if(dict.has(w))score+=w.length>2?7:4;
  const model=ranks[lang];
  if(model)for(let i=0;i<plain.length-2;i++)score+=(model.get(plain.slice(i,i+3))||0)*.48;
  if(lang===knownLanguage(fallback))score+=2;
  scores.push([lang,score]);
 }
 scores.sort((a,b)=>b[1]-a[1]);
 const [best,second]=scores;
 return best[1]>2&&best[1]-second[1]>Math.max(1,best[1]*.025)?best[0]:knownLanguage(fallback);
}
