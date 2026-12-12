import {parseSfen,shogiLegal,applyShogi,bestMoveLabel,owner,toUSI,toSfen} from "./shogi-rules.js?v=10.18";
// Keep online duel separate from solo records and screens.
const $=id=>document.getElementById(id),STORE="kigan-battle-v1",GOAL=5;
const sharedMode=m=>m==="race"||m==="exact";
const DEFAULT_ENDPOINT="https://kigan-battle.businesswar-play-7f2.workers.dev";
const read=()=>{try{return JSON.parse(sessionStorage.getItem(STORE)||"{}")}catch{return {}}};
let saved=read(),token=saved.token||crypto.randomUUID(),room=saved.room||"",endpoint=DEFAULT_ENDPOINT,state=null,clockOffset=0,selected=0,renderKey="",busy=false,pollTimer=null,polling=false,generation=0;
let chosenMode="move",decoys=[],peerPhoto="",editorOpen=false;
let watchPerspective=0,watchSwipe=null;let watchRoom="",watchState=null,watchKey="",watchLast=0,watchMatch=null,watchRevealUntil=0,watchGen=0,watchTimer=null;let raceSeen="",raceAnimating=false,racePending=null,watchRaceSeen="",watchAnimating=false;
let answerAudio=null,lastFeedbackRound=Number(saved.lastFeedbackRound)||0;
const preferences=()=>{try{return JSON.parse(localStorage.getItem("kigan-v5")||"{}")||{};}catch{return {};}};
function applyTheme(){const p=preferences();document.body.dataset.board=["plain","ivory","wood","dark"].includes(p.boardTheme)?p.boardTheme:"plain";document.body.dataset.pieces=["single","double","modern"].includes(p.pieceTheme)?p.pieceTheme:"single";for(const portrait of document.querySelectorAll('.scoreboard .self .portrait,#lobbyAvatar')){let photo='';try{photo=localStorage.getItem('kigan-profile-photo-v1')||'';}catch{}if(/^data:image\/(jpeg|png|webp);base64,/.test(photo)){portrait.style.backgroundImage='url("'+photo+'")';portrait.style.backgroundSize='cover';portrait.style.backgroundPosition='center';}else{portrait.style.removeProperty('background-image');portrait.style.removeProperty('background-size');portrait.style.removeProperty('background-position');}}}
applyTheme();window.addEventListener("pageshow",applyTheme);window.addEventListener("storage",e=>{if(e.key==="kigan-player-name"){try{nameInput.value=localStorage.getItem("kigan-player-name")||"";}catch{}return;}if(e.key==="kigan-v5"||e.key==="kigan-profile-photo-v1"){applyTheme();if(state&&!watchRoom&&!raceAnimating&&!$("battle").hidden&&!fxRunning){if(state.phase==="pick"&&state.picker===state.me&&editorOpen)return;render();}}});
function enableFeedback(){try{if(JSON.parse(localStorage.getItem("kigan-v5")||"{}").sound===false)return;answerAudio ||= new (window.AudioContext||window.webkitAudioContext)();if(answerAudio.state!=="running")answerAudio.resume().catch(()=>{});}catch{}}
// Local selection sound only: no server event or remote playback.
function selectionCue(){try{if(preferences().sound===false)return;enableFeedback();const ctx=answerAudio;if(!ctx)return;const play=()=>{if(ctx.state!=="running")return;const at=ctx.currentTime,o=ctx.createOscillator(),g=ctx.createGain();o.type="triangle";o.frequency.setValueAtTime(850,at);o.frequency.exponentialRampToValueAtTime(290,at+.055);g.gain.setValueAtTime(.0001,at);g.gain.linearRampToValueAtTime(.13,at+.003);g.gain.exponentialRampToValueAtTime(.0001,at+.065);o.connect(g);g.connect(ctx.destination);o.start(at);o.stop(at+.07);};if(ctx.state==="running")play();else ctx.resume().then(play).catch(()=>{});}catch{}}
function answerCue(ok){try{if(JSON.parse(localStorage.getItem("kigan-v5")||"{}").sound===false)return;if(answerAudio?.state==="running")window.ShogiBossAudio?.playEffect(answerAudio,ok?"answer_correct":"answer_wrong",{volume:ok?.65:.09});}catch{}}
document.addEventListener("pointerdown",enableFeedback,{passive:true});document.addEventListener("keydown",enableFeedback);
const syncViewport=()=>{const v=window.visualViewport, height=v?.height||window.innerHeight;document.documentElement.style.setProperty("--screen-height",Math.floor(height)+"px");document.querySelector("main").classList.toggle("keyboard-open",height<window.innerHeight-100);};window.addEventListener("resize",syncViewport);window.visualViewport?.addEventListener("resize",syncViewport);syncViewport();
const persist=()=>{try{sessionStorage.setItem(STORE,JSON.stringify({token,room,lastFeedbackRound}));}catch{}};
const message=t=>$("status").textContent=t;
const friendly=e=>{const m=e?.message||"";if(m==="観戦できる部屋がありません"||m==="対戦サーバー更新待ちです"||m==="新しい対戦モードはサーバー更新待ちです")return m;return /[\u3000-\u9fff]/.test(m)&&!(/サーバー|Cloudflare|HTTPS|Worker|JSON|HTTP/i.test(m))?m:"通信できませんでした。もう一度お試しください。";};
const el=(tag,cls,text)=>{const e=document.createElement(tag);if(cls)e.className=cls;if(text!=null)e.textContent=text;return e;};
async function api(path,body,method="POST"){
 if(!endpoint)throw Error("現在対戦できません。しばらくしてからお試しください。");
 const r=await fetch(endpoint+path,{method,headers:{Authorization:"Bearer "+token,...(method==="POST"?{"Content-Type":"application/json"}:{})},body:method==="POST"?JSON.stringify(body||{}):undefined,cache:"no-store",signal:AbortSignal.timeout(12000)});
 const data=await r.json();if(!r.ok){if(data.state)apply(data.state);const msg=typeof data.error==="string"?data.error:"";const safe=["観戦できる部屋がありません","対戦モードが違います","異なる合法手を2つまで選んでください","選択肢が無効です","非合法手","このパスワードは使用中です。別の4桁を入力してください","部屋が満員か、待機時間が終了しています","ルームがありません","古いターンです","現在は操作できません","好きな数字4桁を入力してください"];throw Error(r.status===404?"部屋が見つかりません。パスワードをご確認ください。":safe.includes(msg)?msg:"通信できませんでした。もう一度お試しください。");}return data;
}
let profileSent=null,profileBusy=false,peerVersion="",peerBusy=false,profileEpoch=0;
function localPhoto(){try{return localStorage.getItem("kigan-profile-photo-v1")||"";}catch{return "";}}
function paintPeerPhoto(frame){
 if(peerPhoto)frame.style.backgroundImage='url("'+peerPhoto+'")';
 else frame.style.removeProperty("background-image");
}
function setPeerPhoto(photo){
 peerPhoto=typeof photo==="string"&&photo.length<=120000&&/^data:image\/jpeg;base64,\/9j\/[A-Za-z0-9+/]*={0,2}$/.test(photo)?photo:"";
 for(const frame of document.querySelectorAll(".scoreboard .opponent .portrait,.waitingPortrait,.cinematicPortrait")){
  paintPeerPhoto(frame);
 }
}
function resetProfiles(){profileEpoch++;profileSent=null;profileBusy=false;peerVersion="";peerBusy=false;setPeerPhoto("");}
async function preparePhoto(photo){if(!photo)return "";if(/^data:image\/jpeg;base64,/.test(photo)&&photo.length<=110000)return photo;const img=new Image();await new Promise((resolve,reject)=>{img.onload=resolve;img.onerror=reject;img.src=photo;});const c=document.createElement("canvas");c.width=c.height=256;const ctx=c.getContext("2d"),side=Math.min(img.naturalWidth,img.naturalHeight);if(!ctx||!side)throw Error("photo");ctx.fillStyle="#13251c";ctx.fillRect(0,0,256,256);ctx.drawImage(img,(img.naturalWidth-side)/2,(img.naturalHeight-side)/2,side,side,0,0,256,256);for(const q of [.8,.65,.5,.35]){const v=c.toDataURL("image/jpeg",q);if(v.length<=110000)return v;}throw Error("photo size");}
function syncProfiles(s){if(typeof s.peerPhotoVersion!=="string")return;const epoch=profileEpoch,id=room,photo=localPhoto();
 if(!profileBusy&&profileSent!==photo&&s.phase!=="end"){profileBusy=true;(async()=>{try{const value=await preparePhoto(photo);if(epoch!==profileEpoch)return;await api("/rooms/"+id+"/profile",{photo:value});if(epoch===profileEpoch)profileSent=photo;}catch{}finally{if(epoch===profileEpoch)profileBusy=false;}})();}
 const desired=s.peerPhotoVersion;if(!desired){peerVersion="";setPeerPhoto("");return;}if(!peerBusy&&peerVersion!==desired){peerBusy=true;(async()=>{try{const r=await api("/rooms/"+id+"/peer-profile",null,"GET");if(epoch===profileEpoch&&state?.peerPhotoVersion===r.version){setPeerPhoto(r.photo||"");peerVersion=r.version;}}catch{}finally{if(epoch===profileEpoch)peerBusy=false;}})();}
}

function showFriend(open,kind="friend"){$("watchPanel").hidden=true;$("duelMenu").hidden=open;$("friendPanel").hidden=!open;$("homeLink").textContent=open?"‹ 戻る":"‹ 棋眼";$("lobbyTitle").textContent=kind==="friend"?"友達対戦":"ランダム対戦";$("friendFields").hidden=kind!=="friend";$("findMatch").hidden=kind!=="random";if(!open)$("code").blur();}
$("friend").onclick=()=>showFriend(true,"friend");
const nameInput=$("playerName");try{nameInput.value=localStorage.getItem("kigan-player-name")||"";}catch{}nameInput.oninput=()=>{try{localStorage.setItem("kigan-player-name",nameInput.value);}catch{}};for(const x of document.querySelectorAll("[data-duel-mode]"))x.onclick=()=>{chosenMode=x.dataset.duelMode;for(const y of document.querySelectorAll("[data-duel-mode]"))y.classList.toggle("active",y===x);};
function lobby(){stopWatch();raceSeen="";raceAnimating=false;racePending=null;clearAttack();resetProfiles();showFriend(false);generation++;clearTimeout(pollTimer);state=null;renderKey="";busy=false;polling=false;$("lobby").hidden=false;$("battle").hidden=true;$("quit").hidden=true;$("resume").hidden=!room;message("");}
function battle(snapshot){stopWatch();raceSeen="";raceAnimating=false;racePending=null;clearAttack();resetProfiles();applyTheme();$("homeLink").textContent="‹ 棋眼";$("arena").replaceChildren();generation++;clearTimeout(pollTimer);renderKey="";state=null;$("lobby").hidden=true;$("battle").hidden=false;$("quit").hidden=false;if(snapshot&&Number.isInteger(snapshot.me)&&Array.isArray(snapshot.scores))apply(snapshot);poll();}
async function poll(){
 const gen=generation;if(polling)return;polling=true;
 try{const s=await api("/rooms/"+room+"/state",null,"GET");if(gen!==generation)return;apply(s);message("");}
 catch(e){if(gen!==generation)return;message("通信が途切れました。再接続しています。");}
 finally{if(gen===generation){polling=false;if(state?.phase!=="end")pollTimer=setTimeout(poll,state?.phase==="answer"?750:1100);}}
}
function showRoom(id,snapshot){lastFeedbackRound=0;room=id;persist();battle(snapshot);}
async function start(action){
 if(busy)return;busy=true;message("");try{
 const code=$("code").value.trim();
 if(action!=="match"&&!/^\d{4}$/.test(code))throw Error("数字4桁のパスワードを入力してください");
 {const check=await fetch(endpoint+"/health",{cache:"no-store",signal:AbortSignal.timeout(8000)});const health=await check.json();if(!check.ok||health.roomCodeDigits!==4)throw Error("現在、友達対戦を利用できません。しばらくしてからお試しください。");if((health.goal!==GOAL||health.rules!=="five")||!health.modes?.includes(chosenMode))throw Error("新しい対戦モードはサーバー更新待ちです");}
 $("code").blur();
 const payload={mode:chosenMode,name:Array.from(nameInput.value.trim()).slice(0,16).join("")};const r=action==="join"?await api("/rooms/"+code+"/join",payload):action==="create"?await api("/rooms",{code,...payload}):await api("/match",payload);
 if(action==="create"&&r.room!==code){if(typeof r.room==="string")await api("/rooms/"+r.room+"/leave").catch(()=>{});throw Error("現在、友達対戦を利用できません。しばらくしてからお試しください。");}
 showRoom(r.room,r);
 }catch(e){message(friendly(e));}finally{busy=false;}
}
$("random").onclick=()=>showFriend(true,"random");$("findMatch").onclick=()=>start("match");$("create").onclick=()=>start("create");$("join").onclick=()=>start("join");
$("code").addEventListener("input",()=>{$("code").value=$("code").value.replace(/[０-９]/g,c=>String.fromCharCode(c.charCodeAt(0)-65248)).replace(/\D/g,"").slice(0,4);});
$("resume").onclick=()=>battle();
$("quit").onclick=async()=>{if(watchRoom){lobby();return;}if(state?.phase!=="end"&&!confirm("対戦から退出しますか？"))return;try{if(state?.phase!=="end")await api("/rooms/"+room+"/leave");}catch(e){message(friendly(e));return;}room="";persist();lobby();};
$("homeLink").onclick=e=>{if(watchRoom){e.preventDefault();lobby();return;}if(!$("lobby").hidden&&(!$("friendPanel").hidden||!$("watchPanel").hidden)){e.preventDefault();showFriend(false);message("");return;}if(!$("battle").hidden&&state?.phase!=="end"&&!confirm("ホームに戻りますか？ 20秒以内なら復帰可能です。"))e.preventDefault();};
const names={P:"歩",L:"香",N:"桂",S:"銀",G:"金",B:"角",R:"飛",K:"玉","+P":"と","+L":"杏","+N":"圭","+S":"全","+B":"馬","+R":"龍"};
const doubleNames={P:"歩兵",L:"香車",N:"桂馬",S:"銀将",G:"金将",B:"角行",R:"飛車",K:"玉将","+P":"と","+L":"成香","+N":"成桂","+S":"成銀","+B":"馬","+R":"龍"};
function pieceName(p){const white=p===p.toLowerCase(),key=p.toUpperCase(),two=document.body.dataset.pieces==="double";return white&&key==="K"?(two?"王将":"王"):(two?doubleNames[key]:names[key]);}
const isWhiteTurn=sfen=>sfen.split(/\s+/)[1]==="w";
const viewEval=(score,sfen)=>isWhiteTurn(sfen)?-score:score;
function board(sfen,viewTurn=null){
 const [layout,turn,hand]=sfen.split(" "),wrap=el("div","boardWrap"),hands={black:[],white:[]};
 for(const t of hand.match(/\d*[RBGSNLPrbgsnlp]/g)||[]){const p=t.slice(-1),n=t.slice(0,-1);hands[p===p.toUpperCase()?"black":"white"].push(names[p.toUpperCase()]+(n?"×"+n:""));}
 const handEl=side=>{const h=el("div","hands");const list=el("div","heldList");for(const item of hands[side]){const [name,n]=item.split("×");const p=el("span","heldPiece");p.dataset.side=side;p.dataset.piece=name;p.setAttribute("aria-label",name+" "+(n||1)+"枚");p.append(el("span","heldGlyph",name),el("span","heldCount",n||"1"));list.append(p);}if(!list.children.length)list.append(el("span","noHand","—"));const active=side===(turn==="b"?"black":turn==="w"?"white":null);const mark=el("b",active?"turnMark activeTurn":"turnMark",side==="black"?"▲ 先手":"△ 後手");mark.setAttribute("aria-label",active?(side==="black"?"▲ 先手番":"△ 後手番"):mark.textContent);h.append(mark,list);return h;};
 const flipped=viewTurn?viewTurn==="white":turn==="w";const far=handEl(flipped?"black":"white"),near=handEl(flipped?"white":"black");far.classList.add("farStand");near.classList.add("nearStand");const center=el("div","boardCenter");const coords=el("div","coords");for(let n=0;n<9;n++)coords.append(el("span","",flipped?n+1:9-n));center.append(coords);const row=el("div","boardRow"),grid=el("div","board");grid.setAttribute("aria-label","将棋盤 "+(turn==="b"?"先手番":turn==="w"?"後手番":"手番不明"));
 const rows=layout.split("/").map(rank=>rank.match(/\+[a-zA-Z]|[a-zA-Z1-9]/g)||[]);if(flipped){rows.reverse();rows.forEach(r=>r.reverse());}for(const rank of rows)for(let i=0;i<rank.length;i++){let p=rank[i];if(/[1-9]/.test(p)){for(let j=0;j<Number(p);j++)grid.append(el("div","cell"));continue;}if(p==="+")p+=rank[++i];const cell=el("div","cell"),white=p===p.toLowerCase(),piece=el("span","piece"+(white!==flipped?" white":"")+(p[0]==="+"?" promoted":""));const name=pieceName(p),glyph=el("span","glyph"+(name.length>1?" two":""));for(const ch of name)glyph.append(el("span","",ch));piece.append(glyph);cell.append(piece);grid.append(cell);}
 [...grid.children].forEach((cell,i)=>cell.dataset.square=String(flipped?80-i:i));const ranks=el("div","ranks");for(const ch of (flipped?"九八七六五四三二一":"一二三四五六七八九"))ranks.append(el("span","",ch));row.append(grid,ranks);center.append(row);wrap.append(far,center,near);return wrap;
}

// Cosmetic effects only. No changes to deadlines, scoring or the authoritative match state.
const attackTier=points=>points>=2400?{count:13,size:196,burst:30,level:4}:points>=1500?{count:8,size:129.5,burst:16,level:3}:points>=700?{count:5,size:84,burst:9,level:2}:{count:2,size:49,burst:5,level:1};
const volleyPlan=points=>{const t=attackTier(points),duration=720,step=t.level>=3?85:130;return {...t,duration,step};};
const REVEAL_MS=2000;
let fxEpoch=0,fxQueue=[],fxRunning=false,impactHandle=null,revealUntil=0;
function clearAttack(){document.querySelectorAll(".cinematicHit").forEach(e=>e.classList.remove("cinematicHit"));fxEpoch++;fxQueue=[];fxRunning=false;if(impactHandle){impactHandle.stop();impactHandle=null;}$("attackFx").replaceChildren();$("scoreboard").classList.remove("hitSelf","hitOther");}
function enqueueResult(last,own){fxQueue.push({last,own});if(!fxRunning)nextAttack();}
function renderLatest(){if(!state||fxRunning)return;const key=[state.phase,state.round,state.picker,state.winner,state.attempt,state.submitted?.[state.me]].join(":");if(key!==renderKey){renderKey=key;selected=Math.max(0,state.hand?.findIndex(c=>c.card===state.draft?.card)??0);decoys=Array.isArray(state.draft?.decoys)?state.draft.decoys.slice(0,2):[];editorOpen=state.phase==="pick"&&!!state.draft;render();}tick();}
function cinematic(last,own){
 const a=$("arena"),scene=el("div","cinematicScene"),portrait=el("div","cinematicPortrait");a.replaceChildren();a.dataset.layout="cinematic";scene.dataset.outcome=last.points>0?(own?"attack":"defend"):"neutral";
 paintPeerPhoto(portrait);
 portrait.setAttribute("aria-label","相手のプロフィール画像");scene.append(portrait);
 if(sharedMode(last.mode)){const result=el("div","roundReveal");result.append(el("strong","",last.player==null?(last.reason==="answer_timeout"?"時間切れ":"引き分け"):own?"獲得 +1":"相手 +1"));if(last.mode==="exact"){result.append(el("span","","正解 "+last.eval));for(const i of [state.me,1-state.me])result.append(el("span","",(i===state.me?"あなた":"相手")+"："+(last.answers?.[i]==null?"未回答":last.answers[i]+" ／ 誤差 "+last.errors[i])));}result.append(el("span","","最善手 "+(last.bestLabel||"—")));scene.append(result);a.append(scene);$("phase").textContent="第"+last.round+"問 結果";$("clock").textContent="";$("timebar").style.width="0%";return;}
 {const result=el("div","roundReveal");const answerer=last.answerer===state.me?"あなた":state.names?.[last.answerer]||"相手";
 result.append(el("strong","",last.reason==="pick_timeout"?"出題時間切れ":last.reason==="answer_timeout"?"時間切れ・不正解":last.correct?"○ 正解":"× 不正解"));
 if(last.reason!=="pick_timeout"){const picked=last.mode==="move"?last.moveLabel:last.move==="black"?"先手有利":last.move==="white"?"後手有利":null;result.append(el("span","",answerer+"："+(picked||"時間切れ")));result.append(el("span","","正解："+(last.mode==="eval"?(last.eval>0?"先手有利":"後手有利")+" "+last.eval:last.bestLabel||"—")));if(last.mode==="eval")result.append(el("span","","最善手 "+(last.bestLabel||"—")));}
 result.append(el("strong","",(state.names?.[last.player]||(own?"あなた":"相手"))+(last.reason==="pick_timeout"?" 勝利":last.points?" +"+last.points+" pt":"")));scene.append(result);}
 a.append(scene);
 $("phase").textContent=last.mode==="move"?(last.correct?"正解":last.reason==="pick_timeout"?"出題時間切れ":last.reason==="answer_timeout"?"回答時間切れ":"不正解"):last.correct===true?(own?"攻撃":"被弾"):last.reason==="pick_timeout"?"出題時間切れ":last.reason==="answer_timeout"?"回答時間切れ":"不正解";$("clock").textContent="";$("timebar").style.width="0%";
}
function finishScene(){
 const remaining=revealUntil-performance.now();
 if(remaining>0){
  const epoch=fxEpoch;
  setTimeout(()=>{if(epoch===fxEpoch)finishScene();},remaining);
  return;
 }
 document.querySelectorAll(".cinematicHit").forEach(e=>e.classList.remove("cinematicHit"));$("attackFx").replaceChildren();$("scoreboard").classList.remove("hitSelf","hitOther");if(impactHandle){impactHandle.stop();impactHandle=null;}nextAttack();}
function nextAttack(){if(!fxQueue.length){fxRunning=false;renderKey="";renderLatest();return;}fxRunning=true;const {last,own}=fxQueue.shift(),epoch=++fxEpoch;cinematic(last,own);revealUntil=performance.now()+REVEAL_MS;answerCue(last.reason==="pick_timeout"?own:!!last.correct);
 if(Number.isFinite(last.points)&&last.points>0){setTimeout(()=>{if(epoch===fxEpoch)attackEffect(last,own);},180);}
 else setTimeout(()=>{if(epoch===fxEpoch)finishScene();},REVEAL_MS);
}

function attackEffect(last,own,watchDone=null){
 const tier=volleyPlan(3000),side="white",layer=$("attackFx"),token=++fxEpoch;
 layer.replaceChildren();layer.dataset.side=side;layer.dataset.direction=own?"out":"in";
 const bounds=layer.getBoundingClientRect(),w=bounds.width,h=bounds.height;if(w<=0||h<=0){if(watchDone)watchDone();else finishScene();return;}
 const center=selector=>{const r=document.querySelector(selector).getBoundingClientRect();return {x:r.left+r.width/2-bounds.left,y:r.top+r.height/2-bounds.top};};
 const large=center(watchDone?".scoreboard .opponent":".cinematicPortrait"),self=center(watchDone?".scoreboard .self":".scoreboard .self .portrait"),source=own?self:large,target=own?large:self;
 const reduced=matchMedia("(prefers-reduced-motion: reduce)").matches,{duration,step}=tier;
 if(preferences().sound!==false&&answerAudio?.state==="running"){try{impactHandle=window.ShogiBossAudio?.playImpactVolley(answerAudio,tier.count,{first:duration/1000,interval:step/1000,heavy:tier.level===4,volume:.40})||null;}catch{}}
 const impact=(n)=>{if(token!==fxEpoch)return;const final=n===tier.count-1,big=final&&tier.level===4;const x=target.x,y=target.y,diameter=Math.min(w*(big?1.12:.62),tier.size*(big?2:.9)),blast=el("div","spellBlast"+(big?" massive":""));blast.style.cssText="left:"+x+"px;top:"+y+"px;--blast:"+diameter+"px";layer.append(blast);const ring=el("div","spellRing");ring.style.cssText="left:"+x+"px;top:"+y+"px;--blast:"+diameter+"px";layer.append(ring);
 const hitTarget=document.querySelector(own?".cinematicPortrait":".scoreboard .self .portrait");if(hitTarget){hitTarget.classList.remove("cinematicHit");void hitTarget.offsetWidth;hitTarget.classList.add("cinematicHit");}
 if(final&&!reduced){for(let k=0;k<tier.burst;k++){const spark=el("i","spellSpark"),theta=k/tier.burst*Math.PI*2,reach=Math.min(w*.6,tier.size)*(.45+(k%5)*.15);spark.style.cssText="left:"+x+"px;top:"+y+"px;--dx:"+Math.cos(theta)*reach+"px;--dy:"+Math.sin(theta)*reach+"px;--spark:"+Math.max(4,Math.min(12,tier.size*.05))+"px";layer.append(spark);}}};
 for(let n=0;n<tier.count;n++){if(!reduced){const ball=el("i","spellOrb"),spread=(n%5-2)*Math.min(w*.06,22),size=tier.size*(.9+(n%3)*.1),sx=source.x,sy=source.y,tx=target.x,ty=target.y,mx=(sx+tx)/2+spread*(own?1:-1),my=(sy+ty)/2+Math.sin(n)*22;
 ball.style.cssText="--sx:"+sx+"px;--sy:"+sy+"px;--ex:"+tx+"px;--ey:"+ty+"px;--mx:"+mx+"px;--my:"+my+"px;--orb:"+size+"px;--delay:"+n*step+"ms;--duration:"+duration+"ms;--start-scale:"+(own?.95:.14)+";--mid-scale:1;--end-scale:"+(own?.14:.95)+";--angle:"+Math.atan2(my-sy,mx-sx)*180/Math.PI+"deg";layer.append(ball);}
 setTimeout(()=>impact(n),duration+n*step);}
 const delay=duration+(tier.count-1)*step;setTimeout(()=>{if(token!==fxEpoch)return;if(watchDone){layer.replaceChildren();if(impactHandle){impactHandle.stop();impactHandle=null;}watchDone();}else finishScene();},delay+(tier.level===4?850:600));
}

const isOwn=s=>s.picker===s.me;
function saveOnlineResult(s){if(s.phase!=="end"||!s.matchId||![0,1].includes(s.winner)||s.connected!==2||!["move","eval","race","exact"].includes(s.mode))return;try{const key="kigan-online-results-v1",records=JSON.parse(localStorage.getItem(key)||"{}");if(Object.prototype.hasOwnProperty.call(records,s.matchId))return;records[s.matchId]={mode:s.mode,win:s.winner===s.me};localStorage.setItem(key,JSON.stringify(records));}catch{}}
function apply(s){if(s.room!==room||watchRoom)return;if(state&&(s.round<state.round||s.now<state.now||(s.round===state.round&&state.phase==="answer"&&s.phase==="pick")))return;if(raceAnimating){if(!racePending||s.now>=racePending.now)racePending=s;return;}if(s.mode==="race"&&s.raceMove){const e=s.raceMove,key=e.round+":"+e.attempt;if(key!==raceSeen){raceSeen=key;if(state?.phase==="answer"&&state.round===e.round&&!fxRunning){raceAnimating=true;racePending=s;const gen=generation;showRaceMove(e,state.names).catch(()=>{}).finally(()=>{if(gen!==generation)return;raceAnimating=false;const next=racePending;racePending=null;if(next)apply(next);});return;}}}if(state&&(s.round<state.round||s.now<state.now||(s.round===state.round&&state.phase==="answer"&&s.phase==="pick")))return;state=s;saveOnlineResult(s);clockOffset=s.now-Date.now();const point=true,goal=GOAL,mine=s.scores[s.me],theirs=s.scores[1-s.me];const role=i=>Number.isInteger(s.sente)?(i===s.sente?"▲ 先手":"△ 後手"):"—";$("mySide").textContent=role(s.me);$("peerSide").textContent=role(1-s.me);$("myName").textContent=s.names?.[s.me]||"あなた";$("peerName").textContent=s.names?.[1-s.me]||"相手";$("mine").textContent=mine.toLocaleString()+(point?"/"+goal:"");$("theirs").textContent=theirs.toLocaleString()+(point?"/"+goal:"");$("mybar").style.width=(point?mine/goal*100:mine/100)+"%";$("theirbar").style.width=(point?theirs/goal*100:theirs/100)+"%";$("roundNumber").textContent=s.round>0?"第"+s.round+"問":"";
 const pending=new Map();for(const l of [...(Array.isArray(s.results)?s.results:[]),...(s.last?[s.last]:[])])if(Number.isInteger(l.round)&&l.round>lastFeedbackRound)pending.set(l.round,l);
 const events=[...pending.values()].sort((a,b)=>a.round-b.round);
 for(const l of events){lastFeedbackRound=l.round;persist();}
 for(const l of events)enqueueResult(l,l.player===s.me);syncProfiles(s);if(!fxRunning)renderLatest();else tick();
}

function tick(){if(watchRoom){watchTick();return;}if(raceAnimating){$("clock").textContent="";return;}if(!state)return;if(fxRunning){$("clock").textContent="";$("timebar").style.width="0%";return;}const duration=state.mode==="race"&&state.phase==="answer"?10000:30000;const remain=state.deadline?Math.min(duration,Math.max(0,state.deadline-Date.now()-clockOffset)):0;const peerReady=$("sharedPeerStatus");if(peerReady)peerReady.textContent=state.submitted?.[1-state.me]?"相手：回答済み":"相手：考慮中";$("clock").textContent=state.phase==="end"||state.phase==="wait"?"":Math.ceil(remain/1000)+"秒";$("timebar").style.width=(["pick","answer"].includes(state.phase)?Math.min(100,remain/duration*100):0)+"%";if(state.peerRemaining!=null&&state.peerRemaining<13000&&state.phase!=="end")message("相手の再接続待ち");}setInterval(tick,150);
function gesture(stage,kind,commit){
 let g=null;const reset=()=>{g=null;stage.classList.remove("dragging");stage.style.transform="";};
 stage.addEventListener("pointerdown",e=>{if(busy||fxRunning||!e.isPrimary||e.button!==0)return;g={x:e.clientX,y:e.clientY,id:e.pointerId};stage.setPointerCapture(e.pointerId);stage.classList.add("dragging");});
 stage.addEventListener("pointermove",e=>{if(!g||g.id!==e.pointerId)return;let dx=e.clientX-g.x,dy=e.clientY-g.y;/* Swipe is optional; keep the board stationary. */});
 stage.addEventListener("pointerup",e=>{if(!g||g.id!==e.pointerId)return;const dx=e.clientX-g.x,dy=e.clientY-g.y;reset();if(kind==="pick"&&dy<-50&&Math.abs(dy)>Math.abs(dx)*1.1)commit();else if(kind==="answer"&&Math.abs(dx)>45&&Math.abs(dx)>Math.abs(dy)*1.15)commit(dx<0?"black":"white");});
 stage.addEventListener("pointercancel",reset);stage.addEventListener("lostpointercapture",()=>{if(g)reset();});
}
async function action(kind,value,stage){
 if(busy||fxRunning||raceAnimating||watchRoom||!state||state.phase!==kind)return;if(sharedMode(state.mode)&&(Date.now()+clockOffset<state.readyAt||Date.now()+clockOffset>=state.deadline))return;const round=state.round;busy=true;const gen=generation;selectionCue();stage.classList.add("submitting");
 try{const s=await api("/rooms/"+room+"/"+kind,kind==="pick"?{round,card:value,decoys:state.mode==="move"?decoys.slice():undefined}:state.mode==="exact"?{round,value}:state.mode==="race"?{round,attempt:state.attempt,side:value}:{round,side:value});if(gen===generation)apply(s);}
 catch(e){if(gen===generation){stage.classList.remove("submitting");message(friendly(e));}}finally{if(gen===generation){busy=false;stage.classList.remove("submitting");}}
}
function wait(title,desc){const w=el("div","waiting");w.append(el("h2","",title),el("p","",desc));return w;}
function choiceLabel(pos,usi){const label=bestMoveLabel(pos,usi);if(!label||typeof usi!=="string"||usi.includes("*"))return label;return label+"（"+usi.slice(0,1)+"一二三四五六七八九"[usi.charCodeAt(1)-97]+"）";}
function moveEditor(q,stage,dialog,commit,race=false){
 const pos=parseSfen(q.sfen), pieces=pos.board.flat();
 let moves=[],from=null,drop=null;
 stage.append(board(q.sfen,pos.turn));
 const cells=[...stage.querySelectorAll(".cell")];
 const held=[...stage.querySelectorAll(".heldPiece")].filter(p=>p.dataset.side===pos.turn);

 function paint(){
  for(const cell of cells)cell.classList.toggle("moveSelected",Number(cell.dataset.square)===from);
  for(const piece of held)piece.classList.toggle("moveSelected",drop===piece.dataset.piece);
 }
 function reset(){
  from=null;
  drop=null;
  moves=[];
  paint();
 }
 function prompt(title){
  const heading=el("h3","",title);
  heading.id="movePrompt";
  const options=el("div","movePromptButtons");
  dialog.replaceChildren(heading,options);
  if(!dialog.open)dialog.showModal();
  return options;
 }
 function confirmMove(move){
  const usi=toUSI(move);
  if(race){if(dialog.open)dialog.close();reset();commit(usi);return;}
  if(usi===q.best||decoys.includes(usi)){
   dialog.close();
   reset();
   message(usi===q.best?"正解以外の手を選んでください":"同じ手は選べません");
   return;
  }
  const options=prompt("この手を登録しますか？");
  options.before(el("p","",choiceLabel(pos,usi)));
  const no=el("button","","いいえ"),yes=el("button","primary","はい");
  no.onclick=()=>dialog.close();
  yes.onclick=()=>{
   if(!busy&&!fxRunning&&stage.isConnected&&decoys.length<2){
    commit(usi);
    selectionCue();
   }
   dialog.close();
  };
  options.append(no,yes);
  no.focus();
 }
 dialog.onclose=reset;
 for(const cell of cells){
  const i=Number(cell.dataset.square);
  cell.onclick=()=>{
   if(busy||fxRunning||dialog.open||(!race&&decoys.length>=2))return;
   const found=moves.filter(m=>m.to===i);
   if(found.length===1){confirmMove(found[0]);return;}
   if(found.length===2){
    const options=prompt("駒を成りますか？");
    for(const move of found){
     const button=el("button","",move.promote?"成る":"成らない");
     button.onclick=()=>confirmMove(move);
     options.append(button);
    }
    const cancel=el("button","","戻る");
    cancel.onclick=()=>dialog.close();
    options.append(cancel);
    return;
   }
   from=pieces[i]&&owner(pieces[i])===pos.turn?i:null;
   drop=null;
   moves=from===null?[]:shogiLegal(pos,from);
   paint();
  };
 }
 for(const piece of held){
  piece.onclick=()=>{
   if(busy||fxRunning||dialog.open||(!race&&decoys.length>=2))return;
   from=null;
   drop=piece.dataset.piece;
   moves=shogiLegal(pos,null,drop);
   paint();
  };
 }
}
function chooseMoveBoard(arena){
 const candidates=state.hand.slice(0,state.mode==="eval"?5:3);
 if(selected>=candidates.length)selected=0;
 arena.dataset.layout="boardSelect";
 $("phase").textContent="局面を選ぶ";
 const stage=el("div","cardStage boardPicker");
 const controls=el("div","boardPickerControls");
 const prev=el("button","","‹"),next=el("button","","›"),choose=el("button","primary","この局面を選ぶ");
 const count=el("span","boardPickerCount");
 prev.setAttribute("aria-label","前の局面");
 next.setAttribute("aria-label","次の局面");
 count.setAttribute("aria-live","polite");
 choose.setAttribute("aria-label","この局面を選ぶ");

 function draw(){
  stage.replaceChildren(board(candidates[selected].sfen));if(state.mode==="eval"){const card=candidates[selected];$("phase").textContent="局面を選ぶ · "+(card.eval>0?"+":"")+card.eval;}
  count.textContent=(selected+1)+" / "+candidates.length;sendWatchLive({card:candidates[selected].card,editing:false});
 }
 function step(direction){
  if(busy||fxRunning)return;
  selected=(selected+direction+candidates.length)%candidates.length;
  draw();
 }
 prev.onclick=()=>step(-1);
 next.onclick=()=>step(1);
 choose.onclick=()=>{
  if(busy||fxRunning)return;
  selectionCue();
  editorOpen=true;
  sendWatchLive({card:candidates[selected].card,editing:true},true);
  if(state.mode==="move")saveDraft(candidates[selected]);
  renderHand();
 };
 let pointer=null;
 stage.onpointerdown=e=>{
  if(!e.isPrimary||e.button!==0)return;
  pointer={id:e.pointerId,x:e.clientX,y:e.clientY};
  stage.setPointerCapture(e.pointerId);
 };
 stage.onpointerup=e=>{
  if(pointer?.id!==e.pointerId)return;
  const dx=e.clientX-pointer.x,dy=e.clientY-pointer.y;
  pointer=null;
  if(Math.abs(dx)>=40&&Math.abs(dx)>Math.abs(dy)*1.25)step(dx<0?1:-1);
 };
 stage.onlostpointercapture=stage.onpointercancel=()=>{pointer=null;};
 prev.disabled=next.disabled=candidates.length<2;
 choose.append(count);
 controls.append(prev,choose,next);
 arena.append(stage,controls);
 draw();
}
function renderShared(s,a){
 const q=s.question;if(!q){a.append(wait("準備中",""));return;}
 a.dataset.layout="sharedAnswer";
 const stage=el("div","cardStage"),footer=el("div","sharedFooter"),status=el("div","sharedStatus");
 const note=el("span","sharedNote");
 status.append(note);
 footer.append(status);
 $("phase").textContent=s.mode==="race"?"早押し":"絶対感覚";
 if(s.mode==="race"){
  const own=s.picker===s.me;
  const dialog=el("dialog","movePrompt");dialog.setAttribute("aria-labelledby","movePrompt");
  if(own){stage.classList.add("moveStage");moveEditor(q,stage,dialog,m=>action("answer",m,stage),true);}
  else stage.append(board(q.sfen));
  note.textContent=own?"最善手を指す":"相手の指し手を待つ";
  status.append(el("strong","sharedTurn",own?"あなたの手番":"相手の手番"));
  footer.append(dialog);
 }else{
  stage.append(board(q.sfen));
  const peer=el("div","exactPeerStatus",s.submitted?.[1-s.me]?"相手：回答済み":"相手：考慮中");peer.id="sharedPeerStatus";
  const locked=!!s.submitted?.[s.me];let value=0;
  const readout=el("strong","exactGaugeValue","0");
  const sign=note;
  sign.textContent="互角";
  status.append(readout,peer);
  const range=el("input","exactGauge");range.type="range";range.min="-3000";range.max="3000";range.step="1";range.value="0";range.setAttribute("aria-label","先手基準の評価値");
  const gaugeRow=el("div","exactGaugeRow");
  gaugeRow.append(el("span","","−3000"),range,el("span","","+3000"));
  const tools=el("div","exactGaugeTools");
  const update=n=>{value=Math.max(-3000,Math.min(3000,Math.round(n)));range.value=String(value);readout.textContent=(value>0?"+":"")+value;sign.textContent=value>0?"先手有利":value<0?"後手有利":"互角";sendWatchLive({value});};
  range.oninput=()=>update(Number(range.value));
  for(const n of [-100,-10,10,100]){const x=el("button","",n>0?"+"+n:String(n));x.onclick=()=>update(value+n);tools.append(x);}
  const send=el("button","primary exactSend","回答確定");send.onclick=()=>action("answer",value,stage);
  if(!locked)sendWatchLive({value:0});
  if(locked){readout.textContent="回答済み";sign.textContent="";range.disabled=true;for(const x of tools.children)x.disabled=true;send.disabled=true;send.textContent="回答済み";}
  const actions=el("div","exactActions");
  actions.append(tools,send);
  footer.append(gaugeRow,actions);
 }
 a.append(stage,footer);
}
// Animate the submitted legal move on the original board before showing its verdict.
async function showRaceMove(e,names){
 const arena=$("arena"),pos=parseSfen(e.sfen),match=String(e.move),from=/^[1-9][a-i]/.test(match)?(match.charCodeAt(1)-97)*9+9-Number(match[0]):null;
 const drop=from===null?({P:"歩",L:"香",N:"桂",S:"銀",G:"金",B:"角",R:"飛"}[match[0]]):null;
 const m=shogiLegal(pos,from,drop).find(x=>toUSI(x)===match);if(!m)return;
 const stage=el("div","cardStage"),label=el("div","raceMotionLabel",(names?.[e.player]||"棋士")+"： "+choiceLabel(pos,match));stage.append(board(e.sfen,pos.turn));
 arena.replaceChildren(stage,label);arena.dataset.layout="raceMotion";$("phase").textContent="指し手";$("clock").textContent="";
 const target=stage.querySelector('[data-square="'+m.to+'"]'),source=from===null?stage.querySelector('.heldPiece[data-side="'+pos.turn+'"][data-piece="'+drop+'"]'):stage.querySelector('[data-square="'+from+'"] .piece');
 if(source&&target){const sr=source.getBoundingClientRect(),tr=target.getBoundingClientRect(),ghost=source.cloneNode(true);ghost.classList.add("raceGhost");ghost.style.cssText="position:fixed;left:"+sr.left+"px;top:"+sr.top+"px;width:"+sr.width+"px;height:"+sr.height+"px;z-index:50;pointer-events:none;margin:0";document.body.append(ghost);source.style.opacity="0";try{await ghost.animate([{transform:"translate(0,0)"},{transform:"translate("+(tr.left+tr.width/2-sr.left-sr.width/2)+"px,"+(tr.top+tr.height/2-sr.top-sr.height/2)+"px)"}],{duration:330,easing:"ease-out",fill:"forwards"}).finished;}catch{}finally{ghost.remove();}}
 if(!stage.isConnected)return;
 stage.replaceChildren(board(toSfen(applyShogi(pos,m)),pos.turn));stage.querySelector('[data-square="'+m.to+'"]')?.classList.add("raceLanded");
 await new Promise(resolve=>setTimeout(resolve,210));if(!stage.isConnected)return;
 label.textContent=e.correct?"正解":"不正解";await new Promise(resolve=>setTimeout(resolve,180));
}
function stopWatch(){if(watchRoom)clearAttack();$("watchPerspective").hidden=true;watchPerspective=0;watchSwipe=null;watchGen++;clearTimeout(watchTimer);watchRoom="";watchState=null;watchKey="";watchLast=0;watchMatch=null;watchRevealUntil=0;watchRaceSeen="";watchAnimating=false;document.querySelectorAll(".scoreboard .watchActive").forEach(e=>e.classList.remove("watchActive"));document.body.removeAttribute("data-watching");document.querySelector("header h1").textContent="対戦モード";}
$("watchOpen").onclick=()=>{showFriend(false);$("duelMenu").hidden=true;$("watchPanel").hidden=false;$("homeLink").textContent="‹ 戻る";message("");};
$("watchCode").oninput=()=>{$("watchCode").value=$("watchCode").value.replace(/[０-９]/g,x=>String.fromCharCode(x.charCodeAt(0)-65248)).replace(/\D/g,"").slice(0,4);};
$("watchStart").onclick=async()=>{if(busy)return;const code=$("watchCode").value.trim();if(!/^\d{4}$/.test(code)){message("数字4桁のパスワードを入力してください");return;}busy=true;try{const s=await api("/rooms/"+code+"/watch",null,"GET");if(!s.watch)throw Error("観戦できる部屋がありません");clearAttack();resetProfiles();generation++;clearTimeout(pollTimer);state=null;polling=false;stopWatch();watchRoom=code;watchMatch=s.matchId;document.body.dataset.watching="true";$("watchPerspective").hidden=false;document.querySelector("header h1").textContent="観戦モード";$("lobby").hidden=true;$("battle").hidden=false;$("quit").hidden=false;$("homeLink").textContent="‹ 戻る";$("watchCode").blur();message("");await watchApply(s,true);if(s.phase!=="end")watchTimer=setTimeout(watchPoll,750);}catch(e){message(friendly(e));}finally{busy=false;}};
async function watchPoll(){const gen=watchGen,id=watchRoom;if(!id)return;try{const s=await api("/rooms/"+id+"/watch",null,"GET");if(gen!==watchGen)return;if(watchMatch&&s.matchId!==watchMatch){message("観戦していた対戦は終了しました");watchState={...watchState,phase:"end"};return;}await watchApply(s);message("");}catch(e){if(gen===watchGen)message("観戦を再接続しています");}finally{if(gen===watchGen&&watchRoom&&watchState?.phase!=="end")watchTimer=setTimeout(watchPoll,750);}}
function selectWatchPerspective(i){if(!watchRoom||watchAnimating)return;watchPerspective=i;watchKey="";renderWatch();updateWatchPerspective();}
function updateWatchPerspective(){for(const [i,id] of [[0,"watchA"],[1,"watchB"]]){const x=$(id);x.textContent=(watchState?.names?.[i]||("棋士"+(i+1)))+" 視点";x.setAttribute("aria-pressed",String(i===watchPerspective));}}
$("watchA").onclick=()=>selectWatchPerspective(0);$("watchB").onclick=()=>selectWatchPerspective(1);
$("arena").addEventListener("pointerdown",e=>{if(watchRoom&&e.isPrimary)watchSwipe={id:e.pointerId,x:e.clientX,y:e.clientY};});
$("arena").addEventListener("pointerup",e=>{if(!watchRoom||watchSwipe?.id!==e.pointerId)return;const dx=e.clientX-watchSwipe.x,dy=e.clientY-watchSwipe.y;watchSwipe=null;if(Math.abs(dx)>45&&Math.abs(dx)>Math.abs(dy)*1.3)selectWatchPerspective(dx<0?1:0);});
$("arena").addEventListener("pointercancel",()=>watchSwipe=null);
async function watchApply(s,initial=false){
 if(!s.watch)return;const move=s.raceMove;if(move){const key=move.round+":"+move.attempt;if(key!==watchRaceSeen){watchRaceSeen=key;if(!initial&&watchState?.round===move.round){const gen=watchGen;watchAnimating=true;try{await showRaceMove(move,s.names);}catch{}finally{if(gen===watchGen)watchAnimating=false;}if(gen!==watchGen)return;watchKey="";}}}watchState=s;watchOffset=s.now-Date.now();updateWatchPerspective();const goal=GOAL;
 for(const [i,name,side,score,bar,cls] of [[0,"myName","mySide","mine","mybar",".self"],[1,"peerName","peerSide","theirs","theirbar",".opponent"]]){
  $(name).textContent=s.names?.[i]||"参加待ち";$(side).textContent=s.sente==null?"—":s.sente===i?"▲ 先手":"△ 後手";$(score).textContent=(s.scores[i]??0).toLocaleString()+("/"+goal);$(bar).style.width=100*(s.scores[i]??0)/goal+"%";document.querySelector(".scoreboard "+cls).classList.toggle("watchActive",s.phase==="pick"&&s.picker===i||s.phase==="answer"&&s.mode!=="exact"&&(s.mode==="race"?s.picker===i:s.picker!==i));
 }
 $("roundNumber").textContent=s.round?"第"+s.round+"問":"";
 if(s.last&&s.last.round>watchLast){watchLast=s.last.round;if(!initial||s.phase==="end"){watchRevealUntil=Date.now()+(s.last.points>0?2900:2000);watchKey="";renderWatch();if(s.last.points>0)attackEffect(s.last,s.last.player===0,()=>{});return;}}
 renderWatch();
}
function watchTick(){if(!watchState||watchAnimating)return;const s=watchState,duration=s.mode==="race"&&s.phase==="answer"?10000:30000;
 const ms=s.deadline?Math.min(duration,Math.max(0,s.deadline-Date.now()-watchOffset)):0;
 $("clock").textContent=watchRevealUntil>Date.now()||!["pick","answer"].includes(s.phase)?"":Math.ceil(ms/1000)+"秒";$("timebar").style.width=(watchRevealUntil>Date.now()?0:ms/duration*100)+"%";if(watchRevealUntil&&Date.now()>=watchRevealUntil){watchRevealUntil=0;watchKey="";renderWatch();}}
let watchOffset=0;
const signed=v=>Number.isFinite(v)?(v>0?"+":"")+v:"—";
function renderWatch(){
 const s=watchState;if(!s||watchAnimating)return;const a=$("arena"),reveal=watchRevealUntil>Date.now(),key=[watchPerspective,s.matchId,s.phase,s.round,s.picker,s.attempt,s.submitted?.join(),!!s.question,reveal,JSON.stringify(s.live),JSON.stringify(s.draft),JSON.stringify(s.answers)].join(":");if(key===watchKey)return;watchKey=key;a.replaceChildren();a.dataset.layout="wait";
 const n=i=>s.names?.[i]||"棋士";
 if(reveal&&s.last){const l=s.last,p=el("div","watchReveal");$("phase").textContent="第"+l.round+"問 結果";p.append(el("strong","",l.reason==="pick_timeout"?"出題時間切れ":l.reason==="answer_timeout"?"時間切れ":l.mode==="exact"||l.mode==="race"?(l.player==null?"引き分け":n(l.player)+" 獲得"):l.correct?"正解":"不正解"));if(l.eval!=null)p.append(el("span","","評価値 "+(l.eval>0?"+":"")+l.eval));if(l.bestLabel)p.append(el("span","","最善手 "+l.bestLabel));if(l.mode==="exact")for(const i of [0,1])p.append(el("span","",n(i)+"："+(l.answers?.[i]==null?"未回答":l.answers[i]+" ／ 誤差 "+l.errors[i])));else if(l.mode==="eval"&&l.answerer!=null)p.append(el("span","",n(l.answerer)+"："+(l.move==="black"?"先手有利":l.move==="white"?"後手有利":"未回答")));else if(l.moveLabel)p.append(el("span","",n(l.answerer)+"："+l.moveLabel));if(l.player!=null&&l.points>0)p.append(el("span","watchRevealScore",n(l.player)+" +"+l.points+" pt"));a.append(p);return;}
 if(s.phase==="end"){$("phase").textContent="対局終了";a.append(wait(s.winner==null?"対局終了":n(s.winner)+" の勝利","観戦終了"));return;}
 if(s.phase==="wait"){$("phase").textContent="対戦相手待ち";a.append(wait("対戦開始待ち",""));return;}
 if(s.phase==="pick"){$("phase").textContent=n(s.picker)+" が出題中";const hand=(s.hand||[]).slice(0,s.mode==="move"?3:5),card=hand.find(c=>c.card===s.live?.card)||hand.find(c=>c.card===s.draft?.card)||hand[0];if(!card){a.append(wait(n(s.picker)+" が局面を選択中",""));return;}if(watchPerspective!==s.picker){const panel=wait(n(s.picker)+" が出題中","回答者視点");panel.append(el("span","watchWaitingDetail","出題者視点に切り替えると局面・誤答候補を確認できます"));a.append(panel);return;}a.dataset.layout="watchBoard";const stage=el("div","cardStage"),footer=el("div","watchFooter");stage.append(board(card.sfen));const index=hand.indexOf(card);footer.append(el("span","watchPickStatus",(s.live?.editing?"出題準備":"候補閲覧")+" "+(index+1)+" / "+hand.length+"　評価値 "+signed(card.eval)),el("span","watchTruth","最善手 "+(card.bestLabel||"—")+""));if(s.mode==="move"){const ds=s.draft?.card===card.card?s.draft.decoys||[]:[];footer.append(el("span","watchDecoys","誤答候補："+(ds.length?ds.map(m=>choiceLabel(parseSfen(card.sfen),m)).join(" ／ "):"未選択")));}a.append(stage,footer);return;}
 $("phase").textContent=s.mode==="exact"?"絶対感覚":s.mode==="race"?(watchPerspective===s.picker?"自分の手番":"相手の手番"):watchPerspective===s.picker?"相手の回答":s.mode==="move"?"次の一手":"どちらが有利？";
 if(!s.question){a.append(wait("局面準備中",""));return;}
 a.dataset.layout="watchBoard";const stage=el("div","cardStage");stage.append(board(s.question.sfen));const footer=el("div","watchFooter");
 if((s.mode==="move"||s.mode==="eval")&&watchPerspective===s.picker){footer.append(el("span","watchPerspectiveNote",n(1-s.picker)+" の回答待ち"));if(s.mode==="move"){const pos=parseSfen(s.question.sfen);footer.append(el("span","watchDecoys","出題した選択肢："+(s.question.options||[]).map(m=>choiceLabel(pos,m)).join(" ／ ")));}}else if(s.mode==="move"){const list=el("div","watchChoices"),pos=parseSfen(s.question.sfen);for(const m of s.question.options||[])list.append(el("span",m===s.question.best?"watchCorrectChoice":"",choiceLabel(pos,m)));footer.append(list);}
 else if(s.mode==="eval"){const list=el("div","watchChoices");list.append(el("span",s.question.eval>0?"watchCorrectChoice":"","← 先手有利"),el("span",s.question.eval<0?"watchCorrectChoice":"","後手有利 →"));footer.append(list);}
 else if(s.mode==="exact"){const values=el("div","watchValues");for(const i of [0,1]){const v=s.answers?.[i]??s.live?.values?.[i],item=el("div","watchValue"+(i===watchPerspective?" focused":""));item.append(el("small","",n(i)+(s.submitted?.[i]?"・確定":"・入力中")),el("strong","",signed(v)));values.append(item);}const current=s.answers?.[watchPerspective]??s.live?.values?.[watchPerspective]??0,track=el("div","watchGaugeTrack"),mark=el("i");mark.style.left=(100*(current+3000)/6000)+"%";track.append(mark);footer.append(values,track);}
 else footer.append(el("span","watchPerspectiveNote",watchPerspective===s.picker?"最善手を指す":"相手の指し手を待つ"));
 if(s.question.bestLabel)footer.append(el("span","watchTruth","正解 "+signed(s.question.eval)+" ／ 最善手 "+s.question.bestLabel));
 a.append(stage,footer);
}
function peerWaiting(title){
 const panel=wait(title,""),frame=el("div","waitingPortrait");
 paintPeerPhoto(frame);
 panel.prepend(frame);
 return panel;
}
function render(){
 if(fxRunning)return;const s=state,a=$("arena");a.replaceChildren();a.dataset.layout="wait";
 if(s.phase==="wait"){$("phase").textContent="対戦相手待ち";const friend=/^\d{4}$/.test(s.room),w=wait(friend?"対戦相手待ち":"対戦相手を検索中","");if(friend){w.append(el("div","roomCode",s.room));const x=el("button","primary","パスワードをコピー");x.onclick=async()=>{try{await navigator.clipboard.writeText(s.room);x.textContent="コピー済み";}catch{message("表示された4桁を相手に伝えてください");}};w.append(x);}a.append(w);return;}
 if(s.phase==="end"){$("phase").textContent="対局終了";const reason={goal:"5点先取",pick_timeout:"出題時間切れ・即敗北",upgrade:"対戦ルール更新",disconnect:"通信切断",leave:"退出",expired:"待機期限終了"};const w=wait(s.winner==null?"対局終了":s.winner===s.me?"勝利":"敗北",reason[s.reason]||"");w.firstChild.className="win";w.dataset.outcome=s.winner===s.me?"win":"loss";const x=el("button","primary","ロビーに戻る");x.onclick=()=>{room="";persist();lobby();};w.append(x);a.append(w);return;}
 if(s.rules!=="five"){$("phase").textContent="対戦ルール更新待ち";a.append(wait("サーバー更新待ち","接続は成功しています"));return;}
 if(s.phase==="pick"&&isOwn(s)){$("phase").textContent="あなたの出題";renderHand();return;}
 if(s.phase==="answer"&&sharedMode(s.mode)){renderShared(s,a);return;}
 if(s.phase==="answer"&&!isOwn(s)){
  a.dataset.layout="answer";$("phase").textContent=s.mode==="move"?"次の一手":"どちらが有利？";const q=s.question,h=el("div","cardHead");h.append(el("span","","正解 +1 pt"),el("strong","",s.mode==="move"?(q.options||[]).length+"択":"1 pt"));const stage=el("div","cardStage"),buttons=el("div","actions "+(s.mode==="move"?"fourChoices":""));stage.append(board(q.sfen));
  if(s.mode==="move"){const pos=parseSfen(q.sfen);for(const m of q.options||[]){const x=el("button","primary",choiceLabel(pos,m));x.onclick=()=>{if(busy||fxRunning)return;for(const btn of buttons.children)btn.classList.toggle("chosenAnswer",btn===x);action("answer",m,stage);};buttons.append(x);}}
  else{const left=el("button","blackAnswer","← 先手有利"),right=el("button","whiteAnswer","後手有利 →");left.onclick=()=>action("answer","black",stage);right.onclick=()=>action("answer","white",stage);buttons.append(left,right);gesture(stage,"answer",side=>action("answer",side,stage));}a.append(h,stage,buttons);return;
 }
 $("phase").textContent=s.phase==="pick"?"相手の出題":"相手の回答";if(s.phase==="answer"&&s.question){a.dataset.layout="observe";const stage=el("div","cardStage");stage.append(board(s.question.sfen));a.append(stage);}else a.append(peerWaiting((s.names?.[1-s.me]||"相手")+"が出題中"));
}
let watchLiveTimer=null,watchLivePayload=null;
function sendWatchLive(payload,immediate=false){if(!state||!/^\d{4}$/.test(room)||watchRoom)return;const id=room,round=state.round,gen=generation,phase=state.phase;watchLivePayload={id,round,gen,phase,payload};const flush=()=>{watchLiveTimer=null;const job=watchLivePayload;watchLivePayload=null;if(job&&job.gen===generation&&room===job.id&&state?.round===job.round&&state.phase===job.phase)api("/rooms/"+job.id+"/watch-live",{round:job.round,...job.payload}).catch(()=>{});};if(immediate){clearTimeout(watchLiveTimer);flush();}else if(!watchLiveTimer)watchLiveTimer=setTimeout(flush,180);}
let draftTail=Promise.resolve();
function saveDraft(q){const id=room,round=state.round,body={round,card:q.card,decoys:decoys.slice(),draft:true};draftTail=draftTail.catch(()=>{}).then(()=>{if(room===id&&state?.phase==="pick"&&state.round===round)return api("/rooms/"+id+"/pick",body);}).catch(()=>{});}
function renderHand(){
 if(fxRunning)return;const a=$("arena"),q=state.hand[selected],move=state.mode==="move";a.replaceChildren();
 if(!q){a.dataset.layout="wait";a.append(wait("準備中",""));return;}
 if(!editorOpen){chooseMoveBoard(a);return;}
 a.dataset.layout=move?"moveEdit":"evalEdit";$("phase").textContent=move?"惑わす手を指す":"出題する";
 const pos=parseSfen(q.sfen),h=el("div","cardHead editorHead"),back=el("button","panelBack","‹ 局面");
 back.disabled=decoys.length>0;back.onclick=()=>{if(busy||decoys.length)return;editorOpen=false;renderHand();};
 const correct=el("span","editorCorrect",move?"正解 "+choiceLabel(pos,q.best):(q.eval>0?"先手有利 ":"後手有利 ")+q.eval);
 const count=el("strong","",move?decoys.length+"/2":q.points.toLocaleString()+" pt");h.append(back,correct,count);
 const stage=el("div","cardStage"+(move?" moveStage":"")),footer=el("div","pickFooter"+(move?" fixedPickFooter":"")),x=el("button","primary send","↑ 出題"),dialog=el("dialog","movePrompt"),chips=el("div","decoyList");
 const refresh=()=>{back.disabled=decoys.length>0;if(move){for(let i=0;i<2;i++){let chip=chips.children[i];if(!chip){chip=el("span","decoyChip");chips.append(chip);}const m=decoys[i];chip.className="decoyChip"+(m?(" filledDecoy"):" emptyDecoy");chip.textContent=m?choiceLabel(pos,m):"—";chip.title=m?choiceLabel(pos,m):"未選択";}count.textContent=decoys.length+"/2";x.textContent="↑ "+(decoys.length+1)+"択で出題";}};
 x.onclick=()=>action("pick",q.card,stage);
 if(move){
  dialog.setAttribute("aria-labelledby","movePrompt");
  moveEditor(q,stage,dialog,m=>{
   decoys.push(m);
   message("");
   refresh();
   saveDraft(q);
  });
  const row=el("div","editorSubmit");
  row.append(x);
  footer.append(chips,row,dialog);
 }
 else{stage.append(board(q.sfen));gesture(stage,"pick",()=>action("pick",q.card,stage));footer.append(x);}refresh();a.append(h,stage,footer);
}
persist();lobby();
