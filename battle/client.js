// Keep online duel separate from solo records and screens.
const $=id=>document.getElementById(id),STORE="kigan-battle-v1",GOAL=10000;
const DEFAULT_ENDPOINT="https://kigan-battle.businesswar-play-7f2.workers.dev";
const read=()=>{try{return JSON.parse(sessionStorage.getItem(STORE)||"{}")}catch{return {}}};
let saved=read(),token=saved.token||crypto.randomUUID(),room=saved.room||"",endpoint=DEFAULT_ENDPOINT,state=null,clockOffset=0,selected=0,renderKey="",busy=false,pollTimer=null,polling=false,generation=0;
let answerAudio=null,lastFeedbackRound=0;
const preferences=()=>{try{return JSON.parse(localStorage.getItem("kigan-v5")||"{}")||{};}catch{return {};}};
function applyTheme(){const p=preferences();document.body.dataset.board=["plain","ivory","wood","dark"].includes(p.boardTheme)?p.boardTheme:"plain";document.body.dataset.pieces=["single","double","modern"].includes(p.pieceTheme)?p.pieceTheme:"single";}
applyTheme();window.addEventListener("pageshow",applyTheme);window.addEventListener("storage",e=>{if(e.key==="kigan-v5"){applyTheme();if(state&&!$("battle").hidden){const old=selected;if(state.phase==="pick"&&state.picker===state.me){selected=old;renderHand();}else render();}}});
function enableFeedback(){try{if(JSON.parse(localStorage.getItem("kigan-v5")||"{}").sound===false)return;answerAudio ||= new (window.AudioContext||window.webkitAudioContext)();if(answerAudio.state!=="running")answerAudio.resume().catch(()=>{});}catch{}}
function answerCue(ok){try{if(JSON.parse(localStorage.getItem("kigan-v5")||"{}").sound===false)return;if(answerAudio?.state==="running")window.ShogiBossAudio?.playEffect(answerAudio,ok?"answer_correct":"answer_wrong",{volume:ok?.78:1});}catch{}}
document.addEventListener("pointerdown",enableFeedback,{passive:true});document.addEventListener("keydown",enableFeedback);
const syncViewport=()=>{const v=window.visualViewport, height=v?.height||window.innerHeight;document.documentElement.style.setProperty("--screen-height",Math.floor(height)+"px");document.querySelector("main").classList.toggle("keyboard-open",height<window.innerHeight-100);};window.addEventListener("resize",syncViewport);window.visualViewport?.addEventListener("resize",syncViewport);syncViewport();
Promise.all([0,1,2].map(i=>fetch("../assets/frog-forms.part"+i).then(r=>{if(!r.ok)throw Error("asset");return r.arrayBuffer();}))).then(parts=>document.documentElement.style.setProperty("--frog-forms",`url("${URL.createObjectURL(new Blob(parts,{type:"image/png"}))}")`)).catch(()=>{});
const persist=()=>sessionStorage.setItem(STORE,JSON.stringify({token,room}));
const message=t=>$("status").textContent=t;
const friendly=e=>{const m=e?.message||"";return /[\u3000-\u9fff]/.test(m)&&!(/サーバー|Cloudflare|HTTPS|Worker|JSON|HTTP/i.test(m))?m:"通信できませんでした。もう一度お試しください。";};
const el=(tag,cls,text)=>{const e=document.createElement(tag);if(cls)e.className=cls;if(text!=null)e.textContent=text;return e;};
async function api(path,body,method="POST"){
 if(!endpoint)throw Error("現在対戦できません。しばらくしてからお試しください。");
 const r=await fetch(endpoint+path,{method,headers:{Authorization:"Bearer "+token,...(method==="POST"?{"Content-Type":"application/json"}:{})},body:method==="POST"?JSON.stringify(body||{}):undefined,cache:"no-store",signal:AbortSignal.timeout(12000)});
 const data=await r.json();if(!r.ok){if(data.state)apply(data.state);const msg=typeof data.error==="string"?data.error:"";const safe=["このパスワードは使用中です。別の4桁を入力してください","部屋が満員か、待機時間が終了しています","ルームがありません","古いターンです","現在は操作できません","好きな数字4桁を入力してください"];throw Error(r.status===404?"部屋が見つかりません。パスワードをご確認ください。":safe.includes(msg)?msg:"通信できませんでした。もう一度お試しください。");}return data;
}
function showFriend(open){$("duelMenu").hidden=open;$("friendPanel").hidden=!open;$("homeLink").textContent=open?"‹ 戻る":"‹ 棋眼";if(!open)$("code").blur();}
$("friend").onclick=()=>showFriend(true);
function lobby(){clearAttack();showFriend(false);generation++;clearTimeout(pollTimer);state=null;renderKey="";busy=false;polling=false;$("lobby").hidden=false;$("battle").hidden=true;$("quit").hidden=true;$("resume").hidden=!room;message("");}
function battle(){clearAttack();applyTheme();$("homeLink").textContent="‹ 棋眼";$("feedback").className="feedback";$("feedback").textContent="";$("arena").replaceChildren();lastFeedbackRound=0;generation++;clearTimeout(pollTimer);renderKey="";state=null;$("lobby").hidden=true;$("battle").hidden=false;$("quit").hidden=false;poll();}
async function poll(){
 const gen=generation;if(polling)return;polling=true;
 try{const s=await api("/rooms/"+room+"/state",null,"GET");if(gen!==generation||busy)return;apply(s);message("");}
 catch(e){if(gen!==generation)return;message("通信が途切れました。再接続しています。");}
 finally{if(gen===generation){polling=false;if(state?.phase!=="end")pollTimer=setTimeout(poll,1100);}}
}
function showRoom(id){room=id;persist();battle();}
async function start(action){
 if(busy)return;busy=true;message("");try{
 const code=$("code").value.trim();
 if(action!=="match"&&!/^\d{4}$/.test(code))throw Error("数字4桁のパスワードを入力してください");
 if(action!=="match"){const check=await fetch(endpoint+"/health",{cache:"no-store",signal:AbortSignal.timeout(8000)});const health=await check.json();if(!check.ok||health.roomCodeDigits!==4)throw Error("現在、友達対戦を利用できません。しばらくしてからお試しください。");}
 $("code").blur();
 const r=action==="join"?await api("/rooms/"+code+"/join"):action==="create"?await api("/rooms",{code}):await api("/match");
 if(action==="create"&&r.room!==code){if(typeof r.room==="string")await api("/rooms/"+r.room+"/leave").catch(()=>{});throw Error("現在、友達対戦を利用できません。しばらくしてからお試しください。");}
 showRoom(r.room);
 }catch(e){message(friendly(e));}finally{busy=false;}
}
$("random").onclick=()=>start("match");$("create").onclick=()=>start("create");$("join").onclick=()=>start("join");
$("code").addEventListener("input",()=>{$("code").value=$("code").value.replace(/[０-９]/g,c=>String.fromCharCode(c.charCodeAt(0)-65248)).replace(/\D/g,"").slice(0,4);});
$("resume").onclick=()=>battle();
$("quit").onclick=async()=>{if(state?.phase!=="end"&&!confirm("対戦から退出しますか？"))return;try{if(state?.phase!=="end")await api("/rooms/"+room+"/leave");}catch(e){message(friendly(e));return;}room="";persist();lobby();};
$("homeLink").onclick=e=>{if(!$("lobby").hidden&&!$("friendPanel").hidden){e.preventDefault();showFriend(false);message("");return;}if(!$("battle").hidden&&state?.phase!=="end"&&!confirm("ホームに戻りますか？ 20秒以内なら復帰可能です。"))e.preventDefault();};
const names={P:"歩",L:"香",N:"桂",S:"銀",G:"金",B:"角",R:"飛",K:"玉","+P":"と","+L":"杏","+N":"圭","+S":"全","+B":"馬","+R":"龍"};
const doubleNames={P:"歩兵",L:"香車",N:"桂馬",S:"銀将",G:"金将",B:"角行",R:"飛車",K:"玉将","+P":"と","+L":"成香","+N":"成桂","+S":"成銀","+B":"馬","+R":"龍"};
function pieceName(p){const white=p===p.toLowerCase(),key=p.toUpperCase(),two=document.body.dataset.pieces==="double";return white&&key==="K"?(two?"王将":"王"):(two?doubleNames[key]:names[key]);}
function board(sfen){
 const [layout,turn,hand]=sfen.split(" "),wrap=el("div","boardWrap"),hands={black:[],white:[]};
 for(const t of hand.match(/\d*[RBGSNLPrbgsnlp]/g)||[]){const p=t.slice(-1),n=t.slice(0,-1);hands[p===p.toUpperCase()?"black":"white"].push(names[p.toUpperCase()]+(n?"×"+n:""));}
 const handEl=side=>{const h=el("div","hands");const list=el("div","heldList");for(const item of hands[side])list.append(el("span","heldPiece",item));if(!list.children.length)list.append(el("span","noHand","—"));h.append(el("b","",side==="black"?"▲":"△"),list);return h;};
 wrap.append(handEl("white"));const coords=el("div","coords");for(let n=9;n;n--)coords.append(el("span","",n));wrap.append(coords);const row=el("div","boardRow"),grid=el("div","board");grid.setAttribute("aria-label","将棋盤");
 for(const rank of layout.split("/"))for(let i=0;i<rank.length;i++){let p=rank[i];if(/[1-9]/.test(p)){for(let j=0;j<Number(p);j++)grid.append(el("div","cell"));continue;}if(p==="+")p+=rank[++i];const cell=el("div","cell"),white=p===p.toLowerCase(),piece=el("span","piece"+(white?" white":"")+(p[0]==="+"?" promoted":""));const name=pieceName(p),glyph=el("span","glyph"+(name.length>1?" two":""));for(const ch of name)glyph.append(el("span","",ch));piece.append(glyph);cell.append(piece);grid.append(cell);}
 const ranks=el("div","ranks");for(const ch of "一二三四五六七八九")ranks.append(el("span","",ch));row.append(grid,ranks);wrap.append(row,handEl("black"));return wrap;
}

// Cosmetic effects only. No changes to deadlines, scoring or the authoritative match state.
const attackTier=points=>points>=2400?{count:13,size:56,burst:30,level:4}:points>=1500?{count:8,size:37,burst:16,level:3}:points>=700?{count:5,size:24,burst:9,level:2}:{count:2,size:14,burst:5,level:1};
let fxEpoch=0;
function clearAttack(){fxEpoch++;$("attackFx").replaceChildren();$("scoreboard").classList.remove("hitSelf","hitOther");}
function attackEffect(last,own){
 if(!last.correct||!Number.isFinite(last.points)||last.points<=0)return;
 const tier=attackTier(last.points),side=last.side==="black"||last.side==="white"?last.side:last.eval>0?"black":"white";
 const layer=$("attackFx"),token=++fxEpoch;layer.replaceChildren();layer.dataset.side=side;layer.dataset.direction=own?"out":"in";
 const reduced=matchMedia("(prefers-reduced-motion: reduce)").matches;
 const bounds=layer.getBoundingClientRect(),target=document.querySelector(own?".scoreboard .opponent":".scoreboard .self").getBoundingClientRect();
 const w=bounds.width,h=bounds.height;if(w<=0||h<=0)return;
 const tx=own?target.left+target.width/2-bounds.left:w*.48,ty=own?target.top+target.height/2-bounds.top:h*.64;
 const sx=own?w*.46:w*.78,sy=own?h*.73:h*.19;
 const hit=()=>{if(token!==fxEpoch)return;const blast=el("div","spellBlast"+(tier.level===4?" massive":""));blast.style.left=tx+"px";blast.style.top=ty+"px";blast.style.setProperty("--blast",Math.min(w*.86,tier.size*(tier.level===4?5:2.6))+"px");layer.append(blast);
 const ring=el("div","spellRing");ring.style.cssText="left:"+tx+"px;top:"+ty+"px;--blast:"+Math.min(w*.92,tier.size*(tier.level===4?5:2.6))+"px";layer.append(ring);
 if(!reduced){for(let n=0;n<tier.burst;n++){const spark=el("i","spellSpark"),theta=n/tier.burst*Math.PI*2,reach=tier.size*(1.1+Math.random()*1.8);spark.style.cssText="left:"+tx+"px;top:"+ty+"px;--dx:"+Math.cos(theta)*reach+"px;--dy:"+Math.sin(theta)*reach+"px;--spark:"+Math.max(3,tier.size*(.07+Math.random()*.12))+"px";layer.append(spark);}}
 const hud=$("scoreboard");hud.classList.remove("hitSelf","hitOther");void hud.offsetWidth;hud.classList.add(own?"hitOther":"hitSelf");};
 if(reduced){hit();setTimeout(()=>{if(token===fxEpoch)clearAttack();},350);return;}
 for(let n=0;n<tier.count;n++){const ball=el("i","spellOrb"),offset=(n-(tier.count-1)/2),spread=Math.min(w*.055,22),size=tier.size*(.77+Math.random()*.40),endX=tx+offset*spread*.63,endY=ty+Math.sin(n*1.7)*tier.size*.45,startX=sx+offset*spread*.66,startY=sy+Math.cos(n)*18;
 const delay=n*(tier.level>=3?28:65),duration=own?560:630;
 ball.style.cssText="--sx:"+startX+"px;--sy:"+startY+"px;--ex:"+endX+"px;--ey:"+endY+"px;--mx:"+((startX+endX)/2+Math.sin(n)*45)+"px;--my:"+((startY+endY)/2-25)+"px;--orb:"+size+"px;--delay:"+delay+"ms;--duration:"+duration+"ms;--start-scale:"+(own?1.15:.24)+";--end-scale:"+(own?.36:1.8)+";--angle:"+Math.atan2(endY-startY,endX-startX)*180/Math.PI+"deg";layer.append(ball);}
 const delay=(own?560:630)+(tier.count-1)*(tier.level>=3?28:65);
 setTimeout(hit,delay);setTimeout(()=>{if(token===fxEpoch)clearAttack();},delay+(tier.level===4?850:550));
}

const isOwn=s=>s.picker===s.me;
function apply(s){if(state&&(s.round<state.round||s.now<state.now||(s.round===state.round&&state.phase==="answer"&&s.phase==="pick")))return;const hadState=!!state;state=s;clockOffset=s.now-Date.now();$("mine").textContent=s.scores[s.me].toLocaleString();$("theirs").textContent=s.scores[1-s.me].toLocaleString();$("mybar").style.width=Math.min(100,s.scores[s.me]/100)+"%";$("theirbar").style.width=Math.min(100,s.scores[1-s.me]/100)+"%";
 if(s.last){const l=s.last,f=$("feedback"),own=l.player===s.me;if(l.round!==lastFeedbackRound){lastFeedbackRound=l.round;
 f.className="feedback "+(l.reason==="pick_timeout"?"penalty":l.correct?"good":"bad");
 f.textContent=l.reason==="pick_timeout"?(own?"相手の出題時間切れ":"出題時間切れ")+" ／ "+(own?"あなた":"相手")+" ＋"+l.points.toLocaleString()+"pt":l.reason==="answer_timeout"?(own?"あなた":"相手")+" 回答時間切れ ／ 0pt":(l.correct?"○ ":"× ")+(own?"あなた":"相手")+(l.correct?" 正解 ＋"+l.points.toLocaleString()+"pt":" 不正解")+" ／ "+(l.eval>0?"+":"")+l.eval;
 if(hadState){answerCue(l.reason==="pick_timeout"?own:!!l.correct);if(l.correct===true)attackEffect(l,own);}void f.offsetWidth;f.classList.add("verdictFlash");
 }} 
 const key=[s.phase,s.round,s.picker,s.winner].join(":");if(key!==renderKey){renderKey=key;selected=0;render();}tick();
}
function tick(){if(!state)return;const remain=state.deadline?Math.max(0,state.deadline-Date.now()-clockOffset):0;$("clock").textContent=state.phase==="end"||state.phase==="wait"?"":Math.ceil(remain/1000)+"秒";$("timebar").style.width=(state.phase==="pick"?Math.min(100,remain/200):state.phase==="answer"?Math.min(100,remain/150):0)+"%";if(state.peerRemaining!=null&&state.peerRemaining<13000&&state.phase!=="end")message("相手の再接続待ち");}setInterval(tick,150);
function gesture(stage,kind,commit){
 let g=null;const reset=()=>{g=null;stage.classList.remove("dragging");stage.style.transform="";};
 stage.addEventListener("pointerdown",e=>{if(busy||!e.isPrimary||e.button!==0)return;g={x:e.clientX,y:e.clientY,id:e.pointerId};stage.setPointerCapture(e.pointerId);stage.classList.add("dragging");});
 stage.addEventListener("pointermove",e=>{if(!g||g.id!==e.pointerId)return;let dx=e.clientX-g.x,dy=e.clientY-g.y;stage.style.transform=kind==="pick"?"translateY("+Math.min(0,dy*.65)+"px) scale(.98)":"translateX("+dx*.65+"px) rotate("+dx*.035+"deg)";});
 stage.addEventListener("pointerup",e=>{if(!g||g.id!==e.pointerId)return;const dx=e.clientX-g.x,dy=e.clientY-g.y;reset();if(kind==="pick"&&dy<-50&&Math.abs(dy)>Math.abs(dx)*1.1)commit();else if(kind==="answer"&&Math.abs(dx)>45&&Math.abs(dx)>Math.abs(dy)*1.15)commit(dx<0?"black":"white");});
 stage.addEventListener("pointercancel",reset);stage.addEventListener("lostpointercapture",()=>{if(g)reset();});
}
async function action(kind,value,stage){
 if(busy||!state||state.phase!==kind)return;const round=state.round;busy=true;const gen=generation;stage.classList.add("flying");stage.style.transform=kind==="pick"?"translateY(-70vh) scale(.3)":value==="black"?"translateX(-100vw) rotate(-15deg)":"translateX(100vw) rotate(15deg)";stage.style.opacity="0";
 try{const s=await api("/rooms/"+room+"/"+kind,kind==="pick"?{round,card:value}:{round,side:value});await new Promise(resolve=>setTimeout(resolve,280));if(gen===generation)apply(s);}
 catch(e){if(gen===generation){stage.classList.remove("flying");stage.style.transform="";stage.style.opacity="";message(friendly(e));}}finally{if(gen===generation)busy=false;}
}
function wait(title,desc){const w=el("div","waiting");w.append(el("h2","",title),el("p","",desc));return w;}
function render(){
 const s=state,a=$("arena");a.replaceChildren();a.dataset.layout="wait";if(s.phase==="wait"){$("phase").textContent="対戦相手待ち";const friend=/^\d{4}$/.test(s.room),w=wait(friend?"対戦相手待ち":"対戦相手を検索中","");if(friend){w.append(el("div","roomCode",s.room));const b=el("button","primary","パスワードをコピー");b.onclick=async()=>{try{await navigator.clipboard.writeText(s.room);b.textContent="コピー済み";}catch{message("表示された4桁を相手に伝えてください");}};w.append(b);}a.append(w);return;}
 if(s.phase==="end"){$("phase").textContent="対局終了";const w=wait(s.winner==null?"対局終了":s.winner===s.me?"勝利":"敗北",({goal:"10,000点到達",disconnect:"通信切断",leave:"退出",expired:"待機期限終了"})[s.reason]||"");w.firstChild.className="win";w.dataset.outcome=s.winner===s.me?"win":"loss";const b=el("button","primary","ロビーに戻る");b.onclick=()=>{room="";persist();lobby();};w.append(b);a.append(w);return;}
 if(s.phase==="pick"&&isOwn(s)){$("phase").textContent="あなたの出題";renderHand();return;}
 if(s.phase==="answer"&&!isOwn(s)){a.dataset.layout="answer";$("phase").textContent="回答";const q=s.question,h=el("div","cardHead");h.append(el("span","","獲得点"),el("strong","",q.points.toLocaleString()+" pt"));const stage=el("div","cardStage");stage.append(board(q.sfen));const buttons=el("div","actions"),left=el("button","blackAnswer","← 先手有利"),right=el("button","whiteAnswer","後手有利 →");left.onclick=()=>action("answer","black",stage);right.onclick=()=>action("answer","white",stage);buttons.append(left,right);gesture(stage,"answer",side=>action("answer",side,stage));a.append(h,stage,buttons);return;}
 $("phase").textContent=s.phase==="pick"?"相手の出題":"相手の回答";if(s.phase==="answer"&&s.question){a.dataset.layout="observe";const stage=el("div","cardStage");stage.append(board(s.question.sfen));a.append(stage);}else a.append(wait("相手の出題待ち",""));
}
function renderHand(){const a=$("arena"),q=state.hand[selected];a.replaceChildren();a.dataset.layout="pick";if(!q){a.dataset.layout="wait";a.append(wait("準備中",""));return;}const h=el("div","cardHead");h.append(el("span",q.eval>0?"blackSide":"whiteSide",(q.eval>0?"先手 +":"後手 −")+Math.abs(q.eval)+" ｜ 評価値"),el("strong","",q.points.toLocaleString()+" pt"));const stage=el("div","cardStage");stage.append(board(q.sfen));gesture(stage,"pick",()=>action("pick",q.card,stage));const rail=el("div","handrail");state.hand.forEach((c,i)=>{const b=el("button",i===selected?"selected":"");b.setAttribute("aria-label","カード "+(i+1)+"、"+c.points+"点");b.append(el("strong","",c.points.toLocaleString()),el("small","",c.eval>0?"+"+c.eval:String(c.eval)));b.onclick=()=>{if(busy)return;selected=i;renderHand();};rail.append(b);});const b=el("button","primary send","↑ 出題");b.onclick=()=>action("pick",q.card,stage);a.append(h,stage,rail,b);}
persist();lobby();
