let audio;
export function armFocusSound(){
 try{
  audio??=new AudioContext();
  if(audio.state==='suspended')audio.resume().catch(()=>{});
 }catch{}
}
export function ringFocusBell(){
 if(!audio||audio.state!=='running')return;
 const start=audio.currentTime;
 // A quiet two-note chime with one short attack and a naturally fading tail.
 for(const [frequency,delay,peak] of [[660,0,.14],[880,.18,.09]]){
  const tone=audio.createOscillator(),gain=audio.createGain(),now=start+delay;
  tone.type='sine';tone.frequency.value=frequency;
  gain.gain.setValueAtTime(.0001,now);
  gain.gain.exponentialRampToValueAtTime(peak,now+.025);
  gain.gain.exponentialRampToValueAtTime(.0001,start+2.35);
  tone.connect(gain);gain.connect(audio.destination);
  tone.start(now);tone.stop(start+2.4);
 }
}
