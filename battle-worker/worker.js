import {parseSfen,verifiedBest,toUSI,bestMoveLabel,shogiLegal,owner} from "./shogi-rules.js";
// Server-authoritative room state. No answer or hand leaks to the other player.
const GOAL=10000, MOVE_GOAL=10, PICK_MS=30000, MOVE_PICK_MS=30000, ANSWER_MS=30000, GRACE=20000, WAIT_MS=300000;
const modeOf=x=>["move","eval","race","exact"].includes(x)?x:"move";
const RACE_TURN_MS=10000, RACE_MAX_TURNS=3;
const sharedMode=m=>m==="race"||m==="exact",SHARED_GOAL=5;
const cleanName=x=>typeof x==="string"?Array.from(x.trim()).slice(0,16).join(""):"";
const bands=[[2400,2900],[1200,2300],[500,1100],[200,400],[0,100]];
// Absolute AI evaluation difference is a difficulty proxy, not measured player accuracy.
export function pointsFor(score){
 const a=Math.abs(score),anchors=[[1,3000],[10,2900],[50,2700],[100,2400],[300,1800],[600,1300],[1200,800],[2400,350],[3000,150]];
 if(a<=1)return 3000;
 for(let i=1;i<anchors.length;i++){const [x,y]=anchors[i-1],[u,v]=anchors[i];if(a<=u)return Math.round((y+(v-y)*(a-x)/(u-x))/10)*10;}
 return 150;
}
const cache=new Map();
const json=(data,status=200)=>Response.json(data,{status,headers:{"Cache-Control":"no-store"}});
const fail=(message,status=400)=>json({error:message},status);
const rand=n=>crypto.getRandomValues(new Uint32Array(1))[0]%n;
const validToken=t=>typeof t==="string"&&/^[a-f0-9-]{36}$/i.test(t);
const validCode=r=>typeof r==="string"&&/^\d{4}$/.test(r);
const validRoom=r=>typeof r==="string"&&(validCode(r)||/^[a-f0-9]{12}$/.test(r));
const roomId=()=>crypto.randomUUID().replaceAll("-","").slice(0,12);
const tokenOf=r=>r.headers.get("Authorization")?.replace(/^Bearer /,"");
const roomStub=(env,id)=>env.ROOMS.get(env.ROOMS.idFromName(id));
async function rows(env,bin){
 const file="black_"+String(bin).padStart(4,"0")+"_01.json";
 const url=new URL(file,env.DATA_BASE).href;
 if(!cache.has(url)){
  const p=fetch(url,{cf:{cacheTtl:3600,cacheEverything:true}}).then(async r=>{if(!r.ok)throw Error("問題データを取得できません");const a=await r.json();if(!Array.isArray(a))throw Error("invalid data");return a;});
  cache.set(url,p);p.catch(()=>cache.delete(url));if(cache.size>12)cache.delete(cache.keys().next().value);
 }
 return cache.get(url);
}
async function deal(env,used,mode){
 const count=sharedMode(mode)?1:5,choices=Array.from({length:count},()=>bands[rand(bands.length)]);
 const hand=[];
 for(const range of choices){
  const bin=range[0]+100*rand((range[1]-range[0])/100+1);
  const a=await rows(env,bin);const start=rand(a.length);
  for(let i=0;i<a.length;i++){const q=a[(start+i)%a.length];if(q&&Number.isInteger(q.eval_black)&&typeof q.sfen==="string"&&!used.includes(q.id)&&!hand.some(c=>c.source===q.id)){if(mode==="eval"&&q.eval_black===0)continue;let move=null;try{{const pos=parseSfen(q.sfen);move=verifiedBest(pos,q.best_move);if(!move||(mode==="move"&&!hasThreeMoves(pos)))continue;if(mode==="exact"&&Math.abs(q.eval_black)>3000)continue;}}catch{continue;}hand.push({card:crypto.randomUUID(),source:q.id,sfen:q.sfen,eval:q.eval_black,best:move?toUSI(move):null,points:mode==="eval"?pointsFor(q.eval_black):2});break;}}
  if(hand.length===0)throw Error("問題が不足しています");
 }
 if(hand.length!==count)throw Error("問題が不足しています");
 for(let i=hand.length-1;i>0;i--){const j=rand(i+1);[hand[i],hand[j]]=[hand[j],hand[i]];}
 return hand;
}
function allMoves(pos,limit=Infinity){const out=[];for(const [i,p] of pos.board.flat().entries())if(p&&owner(p)===pos.turn){out.push(...shogiLegal(pos,i).map(toUSI));if(out.length>=limit)return out;}for(const item of pos.hands[pos.turn]){out.push(...shogiLegal(pos,null,item.split("×")[0]).map(toUSI));if(out.length>=limit)return out;}return out;}
function hasThreeMoves(pos){return allMoves(pos,3).length>=3;}
function buildOptions(q,decoys,shuffle=rand){if(!Array.isArray(decoys)||decoys.length>2||new Set(decoys).size!==decoys.length||decoys.includes(q.best))return null;const pos=parseSfen(q.sfen);for(const m of decoys)if(typeof m!=="string"||!verifiedBest(pos,m))return null;const opts=[q.best,...decoys];for(let i=opts.length-1;i>0;i--){const j=shuffle(i+1);[opts[i],opts[j]]=[opts[j],opts[i]];}return opts;}
const publicCard=c=>({card:c.card,sfen:c.sfen,points:c.points});
const MAX_PHOTO=120000;
function validPhoto(v){if(v==="")return true;if(typeof v!=="string"||v.length>MAX_PHOTO||!/^data:image\/jpeg;base64,\/9j\/[A-Za-z0-9+/]*={0,2}$/.test(v))return false;try{const b=atob(v.slice(23));return b.length>4&&b.charCodeAt(0)===255&&b.charCodeAt(1)===216&&b.charCodeAt(b.length-2)===255&&b.charCodeAt(b.length-1)===217;}catch{return false;}}
function recordResult(s,result){s.last=result;const entry={...result};delete entry.sfen;s.results=[...(s.results||[]),entry].slice(-32);}
function view(s,i,now){
 const own=s.phase==="pick"&&s.picker===i,mode=modeOf(s.mode),q=s.question,shared=sharedMode(mode);
 return {rules:"dual",mode,room:s.room,matchId:s.matchId||null,me:i,phase:s.phase,picker:s.picker,scores:mode==="eval"?[GOAL-s.scores[1],GOAL-s.scores[0]]:s.scores,round:s.round,deadline:s.deadline,now,winner:s.winner??null,reason:s.reason??null,connected:s.players.length,raceMove:mode==="race"?s.raceMove||null:null,attempt:shared?s.attempt||0:0,readyAt:shared?s.readyAt||0:0,submitted:mode==="exact"?(s.answers||[null,null]).map(v=>v!==null):null,sente:Number.isInteger(s.sente)?s.sente:null,names:s.players.map((p,j)=>p.name||("棋士"+(j+1))),hand:own?s.hand.map(c=>({...publicCard(c),eval:c.eval,best:c.best})):[],draft:own?s.draft||null:null,question:s.phase==="answer"&&q?{...publicCard(q),...(mode==="move"?{options:q.options}:{}),...(!shared&&s.picker===i?{best:q.best,eval:q.eval}:{})}:null,last:s.last??null,results:s.results||[],peerPhotoVersion:s.players[1-i]?.photoVersion||"",peerRemaining:s.players.length===2?Math.max(0,GRACE-(now-s.players[1-i].seen)):null};
}
// Read-only projection: neither access tokens, private choices nor pending numeric answers leave the room.
function watchView(s,now){
 const mode=modeOf(s.mode),q=s.question,shown=s.phase==="answer"&&q&&(!sharedMode(mode)||now>=(s.readyAt||0));
 const l=s.last,live=s.watchLive?.round===s.round?s.watchLive:null;
 return {watch:true,live,hand:s.phase==="pick"?s.hand.map(c=>({...publicCard(c),eval:c.eval,best:c.best,bestLabel:choiceLabel(parseSfen(c.sfen),c.best)})):[],draft:s.phase==="pick"?s.draft||null:null,answers:mode==="exact"?(s.answers||[null,null]).slice():null,room:s.room,matchId:s.matchId||null,mode,phase:s.phase,round:s.round,picker:s.picker,sente:s.sente??null,attempt:s.attempt||0,readyAt:s.readyAt||0,now,deadline:s.deadline,connected:s.players.length,names:s.players.map((p,i)=>p.name||("棋士"+(i+1))),scores:s.scores.slice(),winner:s.winner??null,reason:s.reason??null,submitted:mode==="exact"?(s.answers||[null,null]).map(v=>v!==null):null,question:shown?{sfen:q.sfen,points:q.points,eval:q.eval,best:q.best,bestLabel:choiceLabel(parseSfen(q.sfen),q.best),...(mode==="move"?{options:(q.options||[]).slice()}: {})}:null,raceMove:s.raceMove||null,last:l?{round:l.round,mode:l.mode,player:l.player,answerer:l.answerer,correct:l.correct,reason:l.reason,points:l.points,eval:l.eval,bestLabel:l.bestLabel,moveLabel:l.moveLabel,move:l.move,options:l.options,answers:l.answers,errors:l.errors,sfen:l.sfen}:null};
}
function finish(s,winner,reason){s.phase="end";s.winner=winner;s.reason=reason;s.deadline=null;s.hand=[];s.question=null;}
async function startPick(s,env,picker,now){s.watchLive=null;if(sharedMode(s.mode)){const [q]=await deal(env,s.used,s.mode);const previous=s.round;s.round++;s.picker=picker;s.question=q;s.used.push(q.source);s.hand=[];s.draft=null;s.attempt=0;s.answers=[null,null];s.phase="answer";s.readyAt=Date.now()+(previous?(s.mode==="race"?3200:2400):0);s.deadline=s.readyAt+(s.mode==="race"?RACE_TURN_MS:ANSWER_MS);return;}const hand=await deal(env,s.used,s.mode);const revealDelay=s.round?2000:0;s.round++;s.picker=picker;s.hand=hand;s.question=null;s.draft=null;s.phase="pick";s.deadline=Date.now()+revealDelay+(s.mode==="move"?MOVE_PICK_MS:PICK_MS);}
function pick(s,c,now,options){s.question={...c,options};s.watchLive=null;s.draft=null;s.used.push(c.source);s.hand=[];s.phase="answer";s.deadline=now+ANSWER_MS;}
function choiceLabel(pos,usi){const label=bestMoveLabel(pos,usi);if(!label||typeof usi!=="string"||usi.includes("*"))return label;return label+"（"+usi.slice(0,1)+"一二三四五六七八九"[usi.charCodeAt(1)-97]+"）";}
function applyRound(s,move,now){
 const q=s.question,i=1-s.picker,mode=s.mode,correct=mode==="move"?move===q.best:move===(q.eval>0?"black":"white"),side=parseSfen(q.sfen).turn;
 let player=i,points=0;
 if(mode==="move"){player=correct?i:s.picker;points=correct?2:1;s.scores[player]=Math.min(MOVE_GOAL,s.scores[player]+points);}
 else{player=correct?i:s.picker;const target=1-player;points=correct?q.points:Math.ceil(s.scores[target]/2);points=Math.min(s.scores[target],points);s.scores[target]=Math.max(0,s.scores[target]-points);}
 recordResult(s,{round:s.round,player,answerer:i,correct,side,move,best:q.best,bestLabel:q.best?choiceLabel(parseSfen(q.sfen),q.best):null,moveLabel:mode==="move"&&move?choiceLabel(parseSfen(q.sfen),move):null,eval:q.eval,points,options:mode==="move"?(q.options||[]).slice():null,sfen:q.sfen,reason:move===null?"answer_timeout":"answer",mode});
 if(mode==="move"?s.scores[player]>=MOVE_GOAL:s.scores[1-player]===0){finish(s,player,"goal");return true;}return false;
}
async function settleShared(s,env,player,reason,move=null){
 const q=s.question,mode=s.mode,points=player===null?0:1;
 if(player!==null)s.scores[player]=Math.min(SHARED_GOAL,s.scores[player]+1);
 const extra={best:q.best,bestLabel:q.best?choiceLabel(parseSfen(q.sfen),q.best):null,...(mode==="exact"?{answers:s.answers.slice(),errors:s.answers.map(v=>v===null?null:Math.abs(v-q.eval))}:{move,attempt:s.attempt})};
 recordResult(s,{round:s.round,mode,player,answerer:player,correct:player!==null,eval:q.eval,points,reason,sfen:q.sfen,...extra});
 if(player!==null&&s.scores[player]>=SHARED_GOAL){finish(s,player,"goal");return;}
 const first=s.round%2===0?s.sente:1-s.sente;await startPick(s,env,first,Date.now());
}
async function nextRaceTurn(s,env,now,delay=0){
 s.attempt++;
 if(s.attempt>=RACE_MAX_TURNS){
  await settleShared(s,env,null,"answer_timeout");
  return;
 }
 s.picker=1-s.picker;
 s.readyAt=now+delay;
 s.deadline=s.readyAt+RACE_TURN_MS;
}
async function settleExact(s,env,reason){
 const [a,b]=s.answers,q=s.question;let player=null;
 if(a!==null||b!==null){if(a===null)player=1;else if(b===null)player=0;else{const x=Math.abs(a-q.eval),y=Math.abs(b-q.eval);if(x!==y)player=x<y?0:1;}}
 await settleShared(s,env,player,reason);
}
async function answer(s,env,move,now){const i=1-s.picker;if(!applyRound(s,move,now))await startPick(s,env,i,now);}
async function pickTimeout(s,env,now){
 if(s.mode==="eval"){const i=1-s.picker,points=s.scores[s.picker];s.scores[s.picker]=0;recordResult(s,{round:s.round,player:i,answerer:null,correct:null,points,reason:"pick_timeout",mode:s.mode});finish(s,i,"pick_timeout");return;}
 if(s.mode==="move"&&s.hand.length){const c=s.hand.find(x=>x.card===s.draft?.card)||s.hand[0];const options=buildOptions(c,s.draft?.card===c.card?s.draft.decoys:[])||buildOptions(c,[]);pick(s,c,now,options);return;}const i=1-s.picker,points=s.mode==="move"?1:Math.max(0,...s.hand.map(c=>c.points));
 if(s.mode==="move")s.scores[i]=Math.min(MOVE_GOAL,s.scores[i]+points);else s.scores[1-i]=Math.max(0,s.scores[1-i]-points);
 recordResult(s,{round:s.round,player:i,answerer:null,correct:null,points,reason:"pick_timeout",mode:s.mode});
 if(s.mode==="move"?s.scores[i]>=MOVE_GOAL:s.scores[1-i]===0){finish(s,i,"goal");return;}await startPick(s,env,i,now);
}
export class BattleRoom {
 constructor(ctx,env){this.ctx=ctx;this.env=env;this.tail=Promise.resolve();}
 fetch(req){const task=this.tail.then(()=>this.handle(req));this.tail=task.catch(()=>{});return task.catch(e=>fail(e.message||"サーバーエラー",503));}
 async alarm(){const task=this.tail.then(async()=>{const s=await this.ctx.storage.get("state");if(!s)return;if(s.phase!=="end"&&s.players.some(p=>Date.now()-p.seen<GRACE)){await this.ctx.storage.setAlarm(Date.now()+15*60*1000);return;}for(const p of s.players){delete p.photo;delete p.photoVersion;}await this.ctx.storage.put("state",s);});this.tail=task.catch(()=>{});return task;}
 async handle(req){
  const url=new URL(req.url),action=url.pathname.slice(1),token=tokenOf(req),now=Date.now();
  if(!validToken(token))return fail("認証が無効です",401);
  const raw=req.method==="POST"?await req.text():"";if(raw.length>(action==="profile"?MAX_PHOTO+256:4096))return fail("Request too large",413);const body=raw?JSON.parse(raw):{};
  if(action==="match"){
   const mode=modeOf(body.mode),queue="queue-"+mode,name=cleanName(body.name);const pending=await this.ctx.storage.get(queue);
   if(pending&&now-pending.at<WAIT_MS){
    if(pending.token===token)return json({room:pending.room});
    const joined=await roomStub(this.env,pending.room).fetch("https://room/join",{method:"POST",headers:{Authorization:"Bearer "+token},body:JSON.stringify({mode,name})});
    if(joined.ok){await this.ctx.storage.delete(queue);return json({room:pending.room});}
    await this.ctx.storage.delete(queue);
   }
   const room=roomId(),created=await roomStub(this.env,room).fetch("https://room/create",{method:"POST",headers:{Authorization:"Bearer "+token},body:JSON.stringify({room,mode,name})});
   if(!created.ok)return created;
   await this.ctx.storage.put(queue,{room,token,at:now});return json({room});
  }
  let s=await this.ctx.storage.get("state");
  if(action==="create"){
   if(!validRoom(body.room))return fail("無効なルーム");
   if(s){
    const reusable=validCode(body.room)&&(s.phase==="end"||(s.phase==="wait"&&(now>=s.deadline||now-s.players[0].seen>GRACE))||(s.players.length===2&&s.players.every(p=>now-p.seen>GRACE)));
    if(!reusable){if(s.players[0].token===token&&s.phase==="wait")return json(view(s,0,now));return fail("このパスワードは使用中です。別の4桁を入力してください",409);}
   }
   const mode=modeOf(body.mode);s={protocol:4,mode,room:body.room,matchId:crypto.randomUUID(),players:[{token,seen:now,name:cleanName(body.name)}],scores:mode==="eval"?[GOAL,GOAL]:[0,0],phase:"wait",picker:null,round:0,used:[],hand:[],question:null,deadline:now+WAIT_MS};
   await this.ctx.storage.put("state",s);return json(view(s,0,now));
  }
  if(!s)return fail("ルームがありません",404);
  if(action==="watch"){if(req.method!=="GET"||!validCode(s.room)||s.protocol!==4)return fail("観戦できる部屋がありません",404);return json(watchView(s,now));}
  if(s.protocol!==4){finish(s,null,"upgrade");s.mode="eval";s.scores=[GOAL,GOAL];s.protocol=4;await this.ctx.storage.put("state",s);}
  if(s.phase==="pick"&&s.mode==="move"&&s.draft?.decoys?.length>2){s.draft.decoys=s.draft.decoys.slice(0,2);await this.ctx.storage.put("state",s);}
  let i=s.players.findIndex(p=>p.token===token);
  if(action==="join"&&i<0){
   if(s.phase!=="wait"||s.players.length!==1||now>=s.deadline||now-s.players[0].seen>GRACE)return fail("部屋が満員か、待機時間が終了しています",409);
   if(body.mode&&modeOf(body.mode)!==s.mode)return fail("対戦モードが違います",409);s.players.push({token,seen:now,name:cleanName(body.name)});i=1;s.sente=rand(2);await startPick(s,this.env,s.sente,now);s.players[0].seen=Date.now();s.players[1].seen=Date.now();
  }
  if(i<0)return fail("参加者ではありません",403);
  if(s.players.length===2&&!Number.isInteger(s.sente)&&Number.isInteger(s.picker)&&s.round>0){s.sente=(s.round%2===1?s.picker:1-s.picker);await this.ctx.storage.put("state",s);}
  if(action==="peer-profile"){const p=s.players[1-i];return json({version:p?.photoVersion||"",photo:p?.photo||""});}
  if(action==="profile"){if(s.phase==="end")return fail("対局終了",409);if(!validPhoto(body.photo))return fail("画像形式が無効です",400);const p=s.players[i];if((p.photo||"")!==body.photo){p.photo=body.photo;p.photoVersion=body.photo?crypto.randomUUID():"";await this.ctx.storage.put("state",s);if(body.photo)await this.ctx.storage.setAlarm(Date.now()+15*60*1000);}return json({ok:true});}
  if(s.phase!=="end"){
   if(s.phase==="wait"&&now>=s.deadline)finish(s,null,"expired");
   else if(s.players.length===2){
    const a=now-s.players[0].seen>GRACE,b=now-s.players[1].seen>GRACE;
    if(a||b)finish(s,a&&b?null:a?1:0,"disconnect");
    else if(s.phase==="pick"&&now>=s.deadline)await pickTimeout(s,this.env,now);
    else if(s.phase==="answer"&&now>=s.deadline){if(s.mode==="race")await nextRaceTurn(s,this.env,now);else if(s.mode==="exact")await settleExact(s,this.env,"answer_timeout");else await answer(s,this.env,null,now);}
   }
  }
  s.players[i].seen=Date.now();
  let error=null;
  if(action==="watch-live"){
   if(!validCode(s.room)||s.phase==="end"||body.round!==s.round)error="現在は操作できません";
   else if(s.phase==="pick"&&s.picker===i&&["move","eval"].includes(s.mode)&&s.hand.some(c=>c.card===body.card)){
    const card=s.hand.find(c=>c.card===body.card),prev=s.watchLive?.round===s.round?s.watchLive:{};s.watchLive={...prev,round:s.round,card:card.card,editing:body.editing===true};
   }else if(s.phase==="answer"&&s.mode==="exact"&&s.answers[i]===null&&Number.isInteger(body.value)&&Math.abs(body.value)<=3000){const prev=s.watchLive?.round===s.round?s.watchLive:{round:s.round,values:[null,null]};const values=(prev.values||[null,null]).slice();values[i]=body.value;s.watchLive={round:s.round,values};}
   else error="現在は操作できません";
  }
  else if(action==="leave"&&s.phase!=="end")finish(s,s.players.length===2?1-i:null,"leave");
  else if(action==="pick"||action==="answer"){
   if(body.round!==s.round||body.round<1)error="古いターンです";
   else if(action==="pick"&&s.phase==="pick"&&s.picker===i){const c=s.hand.find(c=>c.card===body.card);if(!c)error="無効なカード";else{const options=s.mode==="move"?buildOptions(c,body.decoys):null;const prev=s.draft;const rewrites=s.mode==="move"&&prev?.decoys?.length&&(prev.card!==c.card||!Array.isArray(body.decoys)||prev.decoys.some((m,j)=>body.decoys[j]!==m));if(s.mode==="move"&&(!options||rewrites))error="異なる合法手を2つまで選んでください";else if(s.mode==="move"&&body.draft===true)s.draft={card:c.card,decoys:body.decoys.slice()};else pick(s,c,Date.now(),options);}}
   else if(action==="answer"&&s.phase==="answer"&&s.mode==="race"){const m=body.move??body.side;if(now<s.readyAt||s.picker!==i||body.attempt!==s.attempt)error="現在は操作できません";else if(typeof m!=="string"||!verifiedBest(parseSfen(s.question.sfen),m))error="選択肢が無効です";else{s.raceMove={round:s.round,attempt:s.attempt,player:i,sfen:s.question.sfen,move:m,correct:m===s.question.best,at:Date.now()};if(m===s.question.best){s.attempt++;await settleShared(s,this.env,i,"answer",m);}else await nextRaceTurn(s,this.env,Date.now(),750);}}
   else if(action==="answer"&&s.phase==="answer"&&s.mode==="exact"){const v=body.value;if(now<s.readyAt||s.answers[i]!==null)error="現在は操作できません";else if(!Number.isInteger(v)||v < -3000||v > 3000)error="選択肢が無効です";else{s.answers[i]=v;if(s.answers.every(v=>v!==null))await settleExact(s,this.env,"answer");}}
   else if(action==="answer"&&s.phase==="answer"&&!sharedMode(s.mode)&&s.picker!==i&&typeof (body.move??body.side)==="string"){const m=body.move??body.side;if(s.mode==="move"?!s.question.options.includes(m):!["black","white"].includes(m))error="選択肢が無効です";else await answer(s,this.env,m,Date.now());}
   else error="現在は操作できません";
  }else if(!["state","join","leave"].includes(action))error="無効な操作";
  await this.ctx.storage.put("state",s);if(s.phase==="end"&&s.players.some(p=>p.photo)){const alarm=await this.ctx.storage.getAlarm();if(alarm===null||alarm>Date.now()+5*60*1000)await this.ctx.storage.setAlarm(Date.now()+5*60*1000);}return error?json({error,state:view(s,i,Date.now())},409):json(view(s,i,Date.now()));
 }
}
export default {async fetch(req,env){
 const origin=req.headers.get("Origin"),allowed=(env.ALLOWED_ORIGINS||"").split(",").map(s=>s.trim());
 const cors={"Access-Control-Allow-Origin":origin&&allowed.includes(origin)?origin:allowed[0]||"","Access-Control-Allow-Headers":"Authorization, Content-Type","Access-Control-Allow-Methods":"GET, POST, OPTIONS","Vary":"Origin"};
 if(origin&&!allowed.includes(origin))return fail("Origin not allowed",403);
 if(req.method==="OPTIONS")return new Response(null,{status:204,headers:cors});
 try{
  const p=new URL(req.url).pathname.split("/").filter(Boolean),token=tokenOf(req);
  let res;
  if(p[0]==="health"&&req.method==="GET")res=json({ok:true,roomCodeDigits:4,profileVersion:1,resultHistory:1,rules:"dual",initialHP:GOAL,moveGoal:MOVE_GOAL,release:"10.31",spectatorVersion:2,raceTurnMs:RACE_TURN_MS,modes:["move","eval","race","exact"],sharedGoal:SHARED_GOAL});
  else if(!validToken(token))res=fail("認証が無効です",401);
  else if(p[0]==="match"&&p.length===1&&req.method==="POST")res=await roomStub(env,"matchmaking").fetch("https://room/match",{method:"POST",headers:{Authorization:"Bearer "+token},body:await req.text()});
  else if(p[0]==="rooms"&&p.length===1&&req.method==="POST"){
   const raw=await req.text();let body;try{body=raw?JSON.parse(raw):{};}catch{return new Response(JSON.stringify({error:"無効なリクエスト"}),{status:400,headers:{...cors,"Content-Type":"application/json"}});}
   if(!body||!validCode(body.code))res=fail("好きな数字4桁を入力してください");
   else{const room=body.code;res=await roomStub(env,room).fetch("https://room/create",{method:"POST",headers:{Authorization:"Bearer "+token},body:JSON.stringify({room,mode:modeOf(body.mode),name:cleanName(body.name)})});}
  }
  else if(p[0]==="rooms"&&validRoom(p[1])&&p.length===3&&((["state","peer-profile","watch"].includes(p[2])&&req.method==="GET")||(["join","pick","answer","leave","profile","watch-live"].includes(p[2])&&req.method==="POST")))res=await roomStub(env,p[1]).fetch("https://room/"+p[2],{method:req.method,headers:{Authorization:"Bearer "+token},body:req.method==="POST"?await req.text():undefined});
  else res=fail("Not found",404);
  const h=new Headers(res.headers);for(const [k,v] of Object.entries(cors))h.set(k,v);return new Response(res.body,{status:res.status,headers:h});
 }catch(e){return new Response(JSON.stringify({error:"サーバー通信エラー"}),{status:503,headers:{...cors,"Content-Type":"application/json"}});}
}};
