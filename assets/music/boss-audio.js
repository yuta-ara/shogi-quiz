/* Shogi boss audio library: 24 original synthesized tracks and 24 effects.
 * Standalone; no dependencies, no sampled recordings. Call ctx.resume() from a user gesture.
 * ShogiBossAudio.playTrack(ctx,id) returns {stop,setVolume}; playEffect(ctx,id) same.
 * renderWav(id,{effect:true/false}) returns a WAV Blob; use tracks/effects for catalog.
 * Music: 16 bars, two phases, seamless timing; browser synthesis, not the previous MP3 recordings.
 */
(function(root){root.ShogiBossAudio=(function factory(){
"use strict";
const definitions=[
["eight_crowns","八冠王、降臨","orchestra",142,50,[0,7,8,7,3,2,3,7,12,11,7,8,3,2,0,7],[0,8,3,7,0,5,8,7]],
["black_castle","黒の天守閣","japan",120,48,[0,1,5,7,8,7,5,1,0,5,8,12,11,8,7,1],[0,1,0,8,5,1,8,7]],
["dragon_king","竜王の逆鱗","rock",164,52,[0,0,3,7,6,5,3,0,12,10,7,6,5,3,2,7],[0,3,5,6,0,8,5,7]],
["demon_board","鬼神の盤上","japan",156,45,[0,5,1,0,8,7,5,1,12,13,17,19,17,13,12,7],[0,8,1,5,0,1,8,7]],
["fate_general","宿命の王将","orchestra",132,53,[0,3,7,12,10,8,7,3,5,7,8,12,14,12,11,7],[0,8,3,10,5,8,2,7]],
["cathedral","王たちの大聖堂","choir",100,47,[0,7,3,2,0,8,7,5,3,7,12,14,15,14,11,7],[0,5,8,7,3,5,8,7]],
["judgment","審判の一手","choir",128,50,[0,0,6,7,8,7,3,2,0,3,6,12,11,8,7,2],[0,6,8,7,0,5,6,7]],
["abyss","奈落の棋譜","dark",110,43,[0,1,0,6,5,1,0,-2,0,8,7,6,1,0,-2,7],[0,1,6,0,8,5,1,7]],
["coronation","最後の戴冠","orchestra",148,55,[0,7,12,15,14,12,10,7,8,12,15,17,15,14,12,11],[0,8,10,3,5,8,10,7]],
["eternal_mate","永遠の詰み","choir",116,48,[0,3,6,8,7,6,3,1,0,7,11,12,15,14,11,7],[0,6,8,1,0,5,8,7]],
["kingbreaker","王殺しの旋律","rock",172,50,[0,0,7,0,3,5,6,7,12,12,10,7,6,5,3,2],[0,0,3,5,6,8,5,7]],
["rook_rage","飛車、暴走","rock",184,45,[0,3,0,7,0,10,8,7,5,3,5,6,7,10,12,7],[0,3,0,6,5,8,3,7]],
["zero_mercy","慈悲なき定跡","industrial",150,46,[0,1,0,6,0,7,6,3,0,0,12,11,8,6,3,1],[0,1,0,6,8,1,5,7]],
["second_form","第二形態","industrial",178,52,[0,7,6,3,0,12,11,7,8,7,6,5,3,2,1,0],[0,6,3,8,0,1,6,7]],
["one_move","残された一手","orchestra",160,57,[0,2,3,7,8,10,12,14,15,14,12,10,8,7,3,2],[0,3,8,10,5,3,8,7]],
["pixel_emperor","電脳の帝王","chip",170,52,[0,7,12,7,3,7,10,7,8,15,12,8,7,11,14,11],[0,3,8,7,0,5,10,7]],
["eight_bit_doom","八ビットの絶望","chip",158,48,[0,1,3,6,7,6,3,1,0,8,12,15,14,11,7,1],[0,1,6,7,8,5,1,7]],
["hidden_boss","裏ボス出現","chip",190,49,[0,12,7,3,6,7,10,12,15,14,12,10,7,6,3,1],[0,6,3,10,8,5,6,7]],
["last_save","最後のセーブ地点","dark",94,53,[0,3,7,10,8,7,5,3,0,5,8,12,10,8,7,2],[0,8,3,10,5,8,2,7]],
["impossible_king","勝てるわけがない","choir",144,44,[0,6,7,1,0,8,7,6,3,1,0,12,11,8,7,6],[0,6,1,8,0,5,6,7]],
["final_shogun","終焉の将軍","japan",138,50,[0,1,5,8,7,5,1,0,7,8,12,13,12,8,7,5],[0,1,5,8,0,5,1,7]],
["checkmate_storm","詰みの嵐","industrial",166,47,[0,3,7,6,0,1,7,8,12,11,7,6,5,3,1,0],[0,6,8,1,5,6,3,7]],
["divine_move","神の一手","orchestra",154,54,[0,7,12,19,15,14,12,7,8,12,17,15,14,12,11,7],[0,8,3,10,5,8,10,7]],
["final_crown","最後の八冠","rock",180,50,[0,7,12,10,8,7,3,5,6,7,12,15,14,12,11,7],[0,8,3,5,6,8,10,7]]
];
const tracks=Object.freeze(definitions.map(([id,title,style,bpm,key,motif,roots])=>Object.freeze({id,title,style,bpm,key,motif:Object.freeze(motif),roots:Object.freeze(roots),seconds:64*60/bpm})));
const fxNames=Object.freeze({answer_correct:"正解チャイム",answer_wrong:"不正解ブザー",boss_appear:"ボス降臨",phase_two:"第二形態",check:"王手",checkmate:"詰み",critical:"会心の一手",shockwave:"衝撃波",dragon_roar:"竜王の咆哮",sword:"斬撃",thunder:"雷撃",dark_charge:"闇の蓄積",power_up:"覚醒",victory:"勝利",defeat:"敗北",rank_up:"昇段",crown:"戴冠",time_alarm:"秒読み警告",counter:"反撃",impact:"重撃",seal:"封印",perfect:"完全一致",danger:"危険",final_blow:"とどめ",gate:"門の開放",reversal:"逆転"});
const hz=n=>440*2**((n-69)/12);
function score(id){
 const d=tracks.find(x=>x.id===id);if(!d)throw new Error("Unknown track: "+id);
 const b=60/d.bpm, events=[],j=d.style==="japan",chip=d.style==="chip",rock=d.style==="rock",industrial=d.style==="industrial",choir=d.style==="choir",dark=d.style==="dark";
 const add=(type,t,len,vol,n,extra={})=>events.push({type,t:t*b,len:len*b,vol,n,...extra});
 for(let bar=0;bar<16;bar++){
  const t=bar*4, root=d.roots[bar%8], phase=bar>=8, climax=bar>=12, power=phase?1:.82;
  const chord=[0,root===7?4:([3,8,10].includes(root)?4:3),7];
  if(root===6||root===1)chord[2]=6;
  const bass=d.key-24+root;
  for(let k=0;k<4;k++){
   const off=t+k;
   add(j?"taiko":"kick",off,(j?.65:.45),(.17+(k===0?.08:0))*power,36);
   if(k%2===1) add(j?"taiko":"snare",off,.26,(j?.10:.13)*power,43);
   if(!dark)for(let h=0;h<(climax?4:2);h++)add("hat",off+h/(climax?4:2),.085,.035+(h===0?.015:0),0);
   if(rock||industrial||chip){
    for(let h=0;h<2;h++){const n=bass+(h===1&&k===3?7:0);add(chip?"chipbass":"bass",off+h*.5,.42,.12*power,n);}
   }else{
    add("bass",off,.83,.12*power,bass+(k===3?7:0));
    if(j&&k===2)add("taiko",off+.5,.4,.10,38);
   }
  }
  if(!chip)for(const n of chord)add(choir||dark?"choir":"strings",t,3.85,(choir?.075:.044)*power,d.key-12+root+n);
  if(!dark)for(let k=0;k<8;k++){
    if(!phase&&k%4===3)continue;
    let n=d.motif[(bar*4+k+(phase?4:0))%16];
    if(phase&&k===7)n+=12;
    const len=j?.38:rock?.43:chip?.36:.44;
    add(j?"pluck":chip?"chip":rock?"guitar":industrial?"brass":choir?"organ":"brass",t+k*.5,len,.087*power,d.key+12+n);
    if(climax&&k%2===0)add(chip?"chip":"strings",t+k*.5,.44,.033,d.key+n+7);
  }else for(let k=0;k<4;k++)add("organ",t+k,.8,.060,d.key+12+d.motif[(bar*3+k)%16]);
  if(chip||rock||j||phase)for(let k=0;k<8;k++)add(j?"pluck":chip?"chip":"strings",t+k*.5,.32,.027*power,d.key+root+chord[k%3]+(k%4===3?12:0));
  if(bar%4===0||bar===15){add("crash",t,1.45,.13,0);if(phase)add("taiko",t,.9,.22,31);}
 }
 events.sort((a,b)=>a.t-b.t);
 return {id,seconds:d.seconds,events};
}
function effectScore(id){
 if(!Object.hasOwn(fxNames,id))throw new Error("Unknown effect: "+id);
 const events=[],add=(type,t,len,vol,n,extra={})=>events.push({type,t,len,vol,n,...extra});
 const hit=(t=0,vol=.48)=>{add("taiko",t,.65,vol,30);add("crash",t,.48,vol*.55,0);add("bass",t,.45,vol*.52,26,{end:15});};
 const sweep=(t,len,from,to,vol=.22)=>{add("sweep",t,len,vol,from,{end:to});add("whoosh",t,len,vol*.65,0);};
 const phrase=(notes,t=0,step=.105,type="brass",vol=.19)=>notes.forEach((n,i)=>add(type,t+i*step,step*2.2,vol,n));
 switch(id){
 case "answer_correct":add("bell",0,.36,.34,84);add("bell",.19,.58,.37,79);break;
 case "answer_wrong":add("buzzer",0,.24,.72,52);add("buzzer",.31,.43,.78,49);break;
 case "boss_appear":sweep(0,.95,35,76);hit(.95);phrase([38,45,50,53],.96,.16);break;
 case "phase_two":sweep(0,.66,40,90);hit(.64);hit(.92,.36);phrase([48,54,60,66,72],.7,.09,"guitar");break;
 case "check":phrase([60,66],0,.09,"brass");hit(.08,.2);break;
 case "checkmate":hit();phrase([43,50,55,58,62],.05,.15,"organ");hit(.72,.33);break;
 case "critical":sweep(0,.18,54,96);hit(.16);phrase([72,84],.17,.07,"chip");break;
 case "shockwave":hit();sweep(.03,.7,70,24,.28);break;
 case "dragon_roar":sweep(0,.48,33,43,.3);sweep(.45,.9,43,24,.35);hit(.22,.3);break;
 case "sword":sweep(0,.23,92,35,.28);add("snare",.1,.13,.23,0);break;
 case "thunder":add("crash",0,1.7,.5,0);hit(0);hit(.24,.25);break;
 case "dark_charge":sweep(0,1.5,29,76,.25);phrase([36,42,48,54,60],0,.25,"organ",.1);break;
 case "power_up":phrase([48,55,60,64,67,72,79],0,.09,"chip");hit(.62,.23);break;
 case "victory":phrase([60,64,67,72,76,79,84],0,.115);add("strings",.7,1.0,.13,72);break;
 case "defeat":phrase([60,55,51,48,36],0,.17,"organ");add("bass",.7,.7,.14,31);break;
 case "rank_up":phrase([55,60,64,67,72,76],0,.11);hit(.55,.2);break;
 case "crown":phrase([48,55,60,67,72,76,79,84],0,.12,"brass");hit(.83,.32);break;
 case "time_alarm":phrase([84,84,84],0,.15,"chip",.16);break;
 case "counter":sweep(0,.19,90,45);hit(.18,.29);phrase([55,67,74],.18,.07);break;
 case "impact":hit();hit(.12,.25);break;
 case "seal":phrase([76,72,66,60,48],0,.12,"organ");hit(.48,.27);break;
 case "perfect":phrase([72,76,79,84,88],0,.08,"pluck");add("strings",.35,.55,.11,84);break;
 case "danger":phrase([60,66,60,66],0,.13,"brass",.15);break;
 case "final_blow":sweep(0,.32,45,100);hit(.3,.55);hit(.48,.35);phrase([36,48,55,60],.32,.11,"guitar");break;
 case "gate":sweep(0,1.2,31,55,.28);hit(1.15,.35);break;
 case "reversal":phrase([48,54,60,67,72,79],0,.08,"guitar");hit(.48,.3);break;
 }
 return {id,seconds:Math.max(...events.map(e=>e.t+e.len))+.08,events:events.sort((a,b)=>a.t-b.t)};
}
const noiseCache=new WeakMap();
function noise(ctx){if(noiseCache.has(ctx))return noiseCache.get(ctx);const buf=ctx.createBuffer(1,Math.ceil(ctx.sampleRate*2),ctx.sampleRate),x=buf.getChannelData(0);let seed=713;for(let i=0;i<x.length;i++){seed=(Math.imul(seed,1664525)+1013904223)>>>0;x[i]=seed/2147483648-1;}noiseCache.set(ctx,buf);return buf;}
function bus(ctx,volume){const gain=ctx.createGain(),comp=ctx.createDynamicsCompressor();gain.gain.value=Math.max(0,Math.min(1,volume));comp.threshold.value=-18;comp.knee.value=16;comp.ratio.value=6;comp.attack.value=.008;comp.release.value=.16;gain.connect(comp);comp.connect(ctx.destination);return {gain,comp};}
function voice(ctx,out,e,at,active){
 const end=at+e.len, g=ctx.createGain();g.connect(out);
 const floor=.00001, attack=Math.min(e.len*.2,["strings","choir"].includes(e.type)?.09:.012);
 g.gain.setValueAtTime(floor,at);g.gain.exponentialRampToValueAtTime(Math.max(floor,e.vol),at+attack);
 if(e.type==="buzzer"){g.gain.setValueAtTime(Math.max(floor,e.vol),end-.055);g.gain.exponentialRampToValueAtTime(floor,end);}else g.gain.exponentialRampToValueAtTime(floor,end);
 const nodes=[];
 const osc=(wave,n,weight=1,detune=0,to=null)=>{const o=ctx.createOscillator(),v=ctx.createGain();o.type=wave;o.frequency.setValueAtTime(Math.max(16,hz(n)),at);if(to!==null)o.frequency.exponentialRampToValueAtTime(Math.max(16,hz(to)),end);o.detune.value=detune;v.gain.value=weight;o.connect(v);v.connect(g);nodes.push(o);};
 const ns=(type,f,q=1)=>{const s=ctx.createBufferSource(),filt=ctx.createBiquadFilter();s.buffer=noise(ctx);filt.type=type;filt.frequency.value=Math.min(ctx.sampleRate*.45,f);filt.Q.value=q;s.connect(filt);filt.connect(g);nodes.push(s);};
 switch(e.type){
 case "fire_hit":osc("sine",e.n,.68,0,e.n-18);osc("triangle",e.n+12,.24,0,e.n-4);ns("bandpass",e.heavy?580:950,.65);break;
 case "kick":osc("sine",44,1,0,19);break;
 case "taiko":osc("sine",e.n+14,.8,0,e.n-9);osc("triangle",e.n+21,.17,0,e.n);break;
 case "snare":ns("bandpass",1900,.7);break;
 case "hat":ns("highpass",6500,.7);break;
 case "crash":ns("highpass",3100,.5);break;
 case "whoosh":ns("bandpass",1250,.6);break;
 case "sweep":osc("sawtooth",e.n,.56,0,e.end);osc("sine",e.n-12,.44,0,e.end-12);break;
 case "bass":osc("triangle",e.n,.66,0,e.end??null);osc("sine",e.n-12,.34,0,e.end==null?null:e.end-12);break;
 case "chipbass":osc("square",e.n,.40);osc("triangle",e.n-12,.60);break;
 case "chip":osc("square",e.n,.72);osc("triangle",e.n+12,.28);break;
 case "bell":osc("sine",e.n,.78);osc("sine",e.n+12,.16);osc("sine",e.n+19,.06);break;
 case "buzzer":osc("square",e.n,.44);osc("triangle",e.n,.30);osc("sawtooth",e.n+12,.18);osc("sine",e.n+19,.08);break;
 case "pluck":osc("triangle",e.n,.7);osc("sine",e.n+12,.23);osc("sine",e.n+19,.07);break;
 case "guitar":osc("sawtooth",e.n,.45,-8);osc("sawtooth",e.n,.35,8);osc("triangle",e.n+7,.2);break;
 case "brass":osc("sawtooth",e.n,.50);osc("triangle",e.n,.38,6);osc("sine",e.n+12,.12);break;
 case "strings":osc("triangle",e.n,.45,-9);osc("triangle",e.n,.45,9);osc("sine",e.n+12,.1);break;
 case "choir":osc("sine",e.n,.55,-6);osc("triangle",e.n,.29,6);osc("sine",e.n+19,.16);break;
 case "organ":osc("sine",e.n,.5);osc("triangle",e.n+12,.32);osc("sine",e.n+19,.18);break;
 }
 for(const n of nodes){if(active)active.add(n);n.onended=()=>{if(active)active.delete(n);try{n.disconnect();}catch{}};n.start(at);n.stop(end+.005);}
 if(nodes.length)nodes[nodes.length-1].addEventListener("ended",()=>{try{g.disconnect();}catch{}},{once:true});
}
function play(ctx,s,{volume=.65,loop=false,lead=.08}={}){
 if(!ctx||typeof ctx.createGain!=="function")throw new Error("AudioContext required");
 const {gain,comp}=bus(ctx,volume),active=new Set();let stopped=false,index=0,cycle=0,start=ctx.currentTime+lead,timer=null;
 function stop(){if(stopped)return;stopped=true;if(timer!==null)clearInterval(timer);for(const n of active){try{n.stop();}catch{}}active.clear();gain.disconnect();comp.disconnect();}
 function tick(){if(stopped)return;if(ctx.state!=="running")return;const now=ctx.currentTime,until=now+.24;while(true){if(index>=s.events.length){if(!loop){if(now>=start+s.seconds+.12)stop();return;}cycle++;index=0;}const e=s.events[index],at=start+cycle*s.seconds+e.t;if(at>until)return;if(at>=now-.1)voice(ctx,gain,e,Math.max(now+.005,at),active);index++;}}
 timer=setInterval(tick,45);tick();return {stop,setVolume(v){gain.gain.setTargetAtTime(Math.max(0,Math.min(1,v)),ctx.currentTime,.03);}};
}
function playTrack(ctx,id,options={}){return play(ctx,score(id),{loop:true,...options});}
function playEffect(ctx,id,options={}){return play(ctx,effectScore(id),{...options,loop:false});}
function impactScore(count,{first=.72,interval=.11,heavy=false}={}){const n=Math.max(1,Math.min(13,Math.trunc(count)||1));const events=Array.from({length:n},(_,i)=>({type:"fire_hit",t:first+i*interval,len:heavy&&i===n-1?.25:.105,vol:heavy&&i===n-1?.42:.24,n:heavy&&i===n-1?39:47+(i%3),heavy:heavy&&i===n-1}));return {id:"fire_volley",events,seconds:events[n-1].t+events[n-1].len+.08};}
function playImpactVolley(ctx,count,options={}){return play(ctx,impactScore(count,options),{volume:options.volume??.4,lead:.01});}
async function renderWav(id,{effect=false,sampleRate=44100,volume=.65}={}){
 if(!Number.isInteger(sampleRate)||sampleRate<8000||sampleRate>96000)throw new Error("Invalid sample rate");
 const s=effect?effectScore(id):score(id),C=globalThis.OfflineAudioContext||globalThis.webkitOfflineAudioContext;if(!C)throw new Error("OfflineAudioContext unavailable");
 const ctx=new C(1,Math.ceil(sampleRate*(s.seconds+(effect?.03:0))),sampleRate),{gain}=bus(ctx,volume);
 for(const e of s.events)voice(ctx,gain,e,e.t,null);
 const audio=await ctx.startRendering(),data=audio.getChannelData(0),buffer=new ArrayBuffer(44+data.length*2),v=new DataView(buffer);
 const str=(p,s)=>{for(let i=0;i<s.length;i++)v.setUint8(p+i,s.charCodeAt(i));};
 str(0,"RIFF");v.setUint32(4,36+data.length*2,true);str(8,"WAVE");str(12,"fmt ");v.setUint32(16,16,true);v.setUint16(20,1,true);v.setUint16(22,1,true);v.setUint32(24,sampleRate,true);v.setUint32(28,sampleRate*2,true);v.setUint16(32,2,true);v.setUint16(34,16,true);str(36,"data");v.setUint32(40,data.length*2,true);
 for(let i=0;i<data.length;i++){const x=Math.max(-1,Math.min(1,data[i]));v.setInt16(44+i*2,x*(x<0?32768:32767),true);}
 return new Blob([buffer],{type:"audio/wav"});
}
return Object.freeze({tracks,effects:fxNames,score,effectScore,playTrack,playEffect,impactScore,playImpactVolley,renderWav});
})();})(globalThis);
