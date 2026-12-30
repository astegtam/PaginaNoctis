import {t} from './i18n.mjs';


// Two inks and the paper colour. The cuts are kept broad enough to read at 64px.
const paper='#efe0cd',ink='#170f16',red='#ed4655';
const cut=(d,c=paper)=>`<path fill="${c}" d="${d}"/>`;
const dark=d=>cut(d,ink);
const blood=d=>`<g class="blood-mark">${cut(d,red)}</g>`;
const mirror=part=>part+`<g transform="translate(160 0) scale(-1 1)">${part}</g>`;
const crests=[
 // Hare
 cut('M36 143Q56 123 55 95C37 86 31 63 18 21Q45 32 61 67C49 34 56 19 63 6Q83 24 83 63Q107 60 119 82L140 103L135 113L112 119L94 118L88 128L101 124L85 146L87 134L67 150L70 137Z')+
 dark('M60 75Q42 47 28 36Q43 70 60 75M75 64Q78 35 63 17Q63 43 75 64M70 84Q85 79 103 85Q84 102 70 84M106 111L136 106L129 112Z M61 130L79 105L70 126Z')+
 blood('M78 85Q91 81 96 87Q86 96 78 85M103 122L108 131L103 139L99 132Z'),
 // Raven
 cut('M15 130L45 96L20 106L43 78L23 87Q39 51 59 45L40 44Q72 22 107 49L136 58Q151 66 150 88Q135 71 102 78L129 82Q113 88 95 87L83 101L99 95L70 132L71 112L39 146L47 121Z')+
 dark('M56 52L103 58L93 71L76 66Z M111 54L104 73L116 63L139 70Z M35 118L72 81L59 103Z M38 79L57 62L59 68Z')+
 blood('M74 58L97 60Q86 73 74 58 M37 19Q76 5 102 39Q75 16 37 19Z'),
 // Wolf
 cut('M9 123L33 88L12 94L38 64L29 14L67 43L87 23L90 47L107 57L114 73L149 82L140 99L128 101L119 115L118 100L105 105L98 117L95 104L81 102L100 124L128 113L115 132L88 139L66 119L68 136L47 121L40 149L35 115Z')+
 dark('M40 33L49 66L61 53Z M64 56L107 68L99 78L84 77Z M107 85L145 84L134 95L133 88Z M40 87L65 69L55 87L65 84L35 111L49 86Z M90 94L116 91L109 96Z')+
 blood('M75 63L103 69L94 75L85 72Z M69 82L75 91L51 111Z'),
 // Viper
 mirror(cut('M80 34L54 26L14 12L27 49L42 61L26 59L39 95L50 87Q47 115 67 132L63 97L72 90L80 96Z')+
 dark('M26 27L58 42L48 46L67 67L39 49Z M39 58L67 69L75 82L53 79L46 84Z M55 94L60 99L60 114Z M68 49L78 62L76 46Z')+
 blood('M38 40L60 53L65 61L47 54Z'))+
 dark('M66 79L80 73L94 79L80 90Z')+
 blood('M80 94L83 126L96 148L80 136L64 148L77 126Z M80 9L86 21L80 32L74 21Z'),
 // Death's-head moth
 mirror(cut('M77 64Q52 32 6 27L12 55L29 68L13 66L23 81L48 82Q23 88 28 107L41 103L38 138L62 113L77 89Z')+
 dark('M17 37L47 44L69 66L44 51Z M28 56L50 59L64 75L39 72Z M39 96L68 86L46 119L53 96Z')+
 blood('M35 61L49 63L53 69L42 68Z M56 108L68 96L58 119Z')+
 cut('M78 60Q75 29 55 16Q74 22 80 46L80 60Z'))+
 cut('M80 45L97 63L91 79L88 95H72L69 79L63 63Z',ink)+
 cut('M80 51Q101 56 89 76L86 88H74L71 76Q59 56 80 51M74 98L80 147L86 98Z')+
 dark('M70 65L78 68L76 74L72 73Z M90 65L82 68L84 74L88 73Z M80 74L84 81H76Z'),
 // Ram
 mirror(cut('M72 54C50 1 4 22 6 64C8 103 43 112 46 79C47 63 34 53 24 67Q34 64 35 79C31 90 18 78 20 57Q31 28 53 66L39 67L55 102L67 110L71 141L80 150V52Z')+
 dark('M16 43L34 32L36 38Z M36 27L50 31L43 40Z M53 35L61 45L51 47Z M43 72L67 77L73 100L58 92Z M61 101L67 104L72 125Z M74 122L79 110L78 138Z')+
 blood('M51 79L65 83L68 91L58 88Z M27 104L40 99L22 126Z'))+
 blood('M80 6L87 30L80 65L73 30Z'),
 // Eclipse
 `<circle cx="80" cy="73" r="44" stroke="${red}" stroke-width="8" fill="${ink}"/>`+
 mirror(cut('M68 73Q25 50 6 15Q4 45 32 65L7 53Q17 74 46 81L18 79L52 98L34 100L63 113L53 109L41 140L77 109Z')+
 dark('M14 37Q37 69 57 70L43 68Z M21 68L52 80L55 85Z M54 103L70 109L55 119L61 109Z'))+
 cut('M80 4L88 48L80 70L72 48Z M80 153L70 97H90Z')+
 dark('M28 74Q80 25 132 74Q80 130 28 74')+
 cut('M39 74Q80 42 121 74Q80 111 39 74')+
 blood('M80 54Q107 74 80 97Q53 74 80 54')+dark('M80 57L86 74L80 94L74 74Z')
];
export function ghoulMask(rank){
 return `<svg class="ghoul-mask" viewBox="0 0 160 160" aria-hidden="true">${crests[rank]}</svg>`;
}

function sceneText(dialogNode,name){
 dialogNode.querySelector('[data-scene-name]').textContent=name;
 dialogNode.querySelector('button').textContent=t('Geç');
}
let scene;
export function playGhoulScene(rank,name,{trial=false}={}){
 scene?.close();
 const dialog=document.createElement('dialog');
 scene=dialog;dialog.className='ghoul-scene';dialog.dataset.tier=rank;dialog.dataset.trial=String(trial);
 dialog.setAttribute('aria-label',name);
 const motes=rank<4?'':Array.from({length:rank*5},(_,i)=>`<i style="--x:${(i*137)%100}%;--y:${(i*71)%100}%;--delay:${(i%8)*55}ms;--rise:${-35-(i%10)*9}px"></i>`).join('');
 const effect=trial?'<div class="ghoul-gate" aria-hidden="true"><i></i><i></i></div>':`<div class="ghoul-motes" aria-hidden="true">${motes}</div>${rank?`<div class="ghoul-old" aria-hidden="true">${ghoulMask(rank-1)}</div>`:''}`;
 dialog.innerHTML=`<div class="ghoul-projection">${effect}<div class="ghoul-reveal">${ghoulMask(rank)}</div><strong data-scene-name></strong></div><button class="action ghost"></button>`;
 sceneText(dialog,name);
 const still=matchMedia('(prefers-reduced-motion: reduce)').matches||document.documentElement.dataset.still==='true';
 const length=trial?3200:3400;
 dialog.dataset.still=String(still);dialog.style.setProperty('--scene-time',length+'ms');
 document.body.append(dialog);dialog.showModal();
 return new Promise(resolve=>{
  const timeout=setTimeout(()=>dialog.close(),still?3000:length);
  dialog.querySelector('button').onclick=()=>dialog.close();
  dialog.addEventListener('close',()=>{clearTimeout(timeout);if(scene===dialog)scene=null;dialog.remove();resolve();},{once:true});
 });
}
