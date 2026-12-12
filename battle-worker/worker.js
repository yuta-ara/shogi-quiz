import {parseSfen,verifiedBest,toUSI,bestMoveLabel} from "./shogi-rules.js";
// Server-authoritative room state. No answer or hand leaks to the other player.
const GOAL=10000, PICK_MS=20000, ANSWER_MS=15000, GRACE=20000, WAIT_MS=300000;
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
async function deal(env,used){
 const choices=Array.from({length:5},()=>bands[rand(bands.length)]);
 const hand=[];
 for(const range of choices){
  const bin=range[0]+100*rand((range[1]-range[0])/100+1);
  const a=await rows(env,bin);const start=rand(a.length);
  for(let i=0;i<a.length;i++){const q=a[(start+i)%a.length];if(q&&Number.isInteger(q.eval_black)&&typeof q.sfen==="string"&&typeof q.best_move==="string"&&!used.includes(q.id)&&!hand.some(c=>c.source===q.id)){let move;try{move=verifiedBest(parseSfen(q.sfen),q.best_move);}catch{}if(!move)continue;const best=toUSI(move);hand.push({card:crypto.randomUUID(),source:q.id,sfen:q.sfen,eval:q.eval_black,best,points:pointsFor(q.eval_black)});break;}}
  if(hand.length===0)throw Error("問題が不足しています");
 }
 if(hand.length!==5)throw Error("問題が不足しています");
 for(let i=hand.length-1;i>0;i--){const j=rand(i+1);[hand[i],hand[j]]=[hand[j],hand[i]];}
 return hand;
}
const publicCard=c=>({card:c.card,sfen:c.sfen,points:c.points});
const MAX_PHOTO=120000;
function validPhoto(v){if(v==="")return true;if(typeof v!=="string"||v.length>MAX_PHOTO||!/^data:image\/jpeg;base64,\/9j\/[A-Za-z0-9+/]*={0,2}$/.test(v))return false;try{const b=atob(v.slice(23));return b.length>4&&b.charCodeAt(0)===255&&b.charCodeAt(1)===216&&b.charCodeAt(b.length-2)===255&&b.charCodeAt(b.length-1)===217;}catch{return false;}}
function recordResult(s,result){s.last=result;const entry={...result};delete entry.sfen;s.results=[...(s.results||[]),entry].slice(-32);}
function view(s,i,now){
 const own=s.phase==="pick"&&s.picker===i;
 return {rules:"best-move",room:s.room,me:i,phase:s.phase,picker:s.picker,scores:[GOAL-s.scores[1],GOAL-s.scores[0]],round:s.round,deadline:s.deadline,now,winner:s.winner??null,reason:s.reason??null,connected:s.players.length,hand:own?s.hand.map(c=>({...publicCard(c),eval:c.eval,best:c.best})):[],question:s.phase==="answer"&&s.question?{...publicCard(s.question),...(s.picker===i?{best:s.question.best}: {})}:null,last:s.last??null,results:s.results||[],peerPhotoVersion:s.players[1-i]?.photoVersion||"",peerRemaining:s.players.length===2?Math.max(0,GRACE-(now-s.players[1-i].seen)):null};
}
function finish(s,winner,reason){s.phase="end";s.winner=winner;s.reason=reason;s.deadline=null;s.hand=[];s.question=null;}
async function startPick(s,env,picker,now){const hand=await deal(env,s.used);s.round++;s.picker=picker;s.hand=hand;s.question=null;s.phase="pick";s.deadline=Date.now()+PICK_MS;}
function pick(s,c,now){s.question=c;s.used.push(c.source);s.hand=[];s.phase="answer";s.deadline=now+ANSWER_MS;}
async function answer(s,env,move,now){
 const q=s.question,i=1-s.picker,correct=move===q.best,side=parseSfen(q.sfen).turn;
 if(correct)s.scores[1-i]=Math.max(0,s.scores[1-i]-q.points);recordResult(s,{round:s.round,player:i,correct,side,move,best:q.best,bestLabel:bestMoveLabel(parseSfen(q.sfen),q.best),eval:q.eval,points:correct?q.points:0,sfen:q.sfen,reason:move===null?"answer_timeout":"answer"});
 if(s.scores[1-i]===0){finish(s,i,"goal");return;}
 await startPick(s,env,i,now);
}
async function pickTimeout(s,env,now){
 const i=1-s.picker,points=Math.max(0,...s.hand.map(c=>c.points));
 s.scores[1-i]=Math.max(0,s.scores[1-i]-points);recordResult(s,{round:s.round,player:i,correct:null,points,reason:"pick_timeout"});
 if(s.scores[1-i]===0){finish(s,i,"goal");return;}
 await startPick(s,env,i,now);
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
   const pending=await this.ctx.storage.get("queue");
   if(pending&&now-pending.at<WAIT_MS){
    if(pending.token===token)return json({room:pending.room});
    const joined=await roomStub(this.env,pending.room).fetch("https://room/join",{method:"POST",headers:{Authorization:"Bearer "+token},body:"{}"});
    if(joined.ok){await this.ctx.storage.delete("queue");return json({room:pending.room});}
    await this.ctx.storage.delete("queue");
   }
   const room=roomId(),created=await roomStub(this.env,room).fetch("https://room/create",{method:"POST",headers:{Authorization:"Bearer "+token},body:JSON.stringify({room})});
   if(!created.ok)return created;
   await this.ctx.storage.put("queue",{room,token,at:now});return json({room});
  }
  let s=await this.ctx.storage.get("state");
  if(action==="create"){
   if(!validRoom(body.room))return fail("無効なルーム");
   if(s){
    const reusable=validCode(body.room)&&(s.phase==="end"||(s.phase==="wait"&&(now>=s.deadline||now-s.players[0].seen>GRACE))||(s.players.length===2&&s.players.every(p=>now-p.seen>GRACE)));
    if(!reusable){if(s.players[0].token===token&&s.phase==="wait")return json(view(s,0,now));return fail("このパスワードは使用中です。別の4桁を入力してください",409);}
   }
   s={protocol:3,room:body.room,players:[{token,seen:now}],scores:[GOAL,GOAL],phase:"wait",picker:null,round:0,used:[],hand:[],question:null,deadline:now+WAIT_MS};
   await this.ctx.storage.put("state",s);return json(view(s,0,now));
  }
  if(!s)return fail("ルームがありません",404);
  if(s.protocol!==3){finish(s,null,"upgrade");s.scores=[GOAL,GOAL];s.protocol=3;await this.ctx.storage.put("state",s);}
  let i=s.players.findIndex(p=>p.token===token);
  if(action==="join"&&i<0){
   if(s.phase!=="wait"||s.players.length!==1||now>=s.deadline||now-s.players[0].seen>GRACE)return fail("部屋が満員か、待機時間が終了しています",409);
   s.players.push({token,seen:now});i=1;await startPick(s,this.env,rand(2),now);s.players[0].seen=Date.now();s.players[1].seen=Date.now();
  }
  if(i<0)return fail("参加者ではありません",403);
  if(action==="peer-profile"){const p=s.players[1-i];return json({version:p?.photoVersion||"",photo:p?.photo||""});}
  if(action==="profile"){if(s.phase==="end")return fail("対局終了",409);if(!validPhoto(body.photo))return fail("画像形式が無効です",400);const p=s.players[i];if((p.photo||"")!==body.photo){p.photo=body.photo;p.photoVersion=body.photo?crypto.randomUUID():"";await this.ctx.storage.put("state",s);if(body.photo)await this.ctx.storage.setAlarm(Date.now()+15*60*1000);}return json({ok:true});}
  if(s.phase!=="end"){
   if(s.phase==="wait"&&now>=s.deadline)finish(s,null,"expired");
   else if(s.players.length===2){
    const a=now-s.players[0].seen>GRACE,b=now-s.players[1].seen>GRACE;
    if(a||b)finish(s,a&&b?null:a?1:0,"disconnect");
    else if(s.phase==="pick"&&now>=s.deadline)await pickTimeout(s,this.env,now);
    else if(s.phase==="answer"&&now>=s.deadline)await answer(s,this.env,null,now);
   }
  }
  s.players[i].seen=Date.now();
  let error=null;
  if(action==="leave"&&s.phase!=="end")finish(s,s.players.length===2?1-i:null,"leave");
  else if(action==="pick"||action==="answer"){
   if(body.round!==s.round||body.round<1)error="古いターンです";
   else if(action==="pick"&&s.phase==="pick"&&s.picker===i){const c=s.hand.find(c=>c.card===body.card);if(c)pick(s,c,Date.now());else error="無効なカード";}
   else if(action==="answer"&&s.phase==="answer"&&s.picker!==i&&typeof (body.move??body.side)==="string"){const m=verifiedBest(parseSfen(s.question.sfen),body.move??body.side);if(!m)error="非合法手";else await answer(s,this.env,toUSI(m),Date.now());}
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
  if(p[0]==="health"&&req.method==="GET")res=json({ok:true,roomCodeDigits:4,profileVersion:1,resultHistory:1,rules:"best-move",initialHP:GOAL,release:"10.21"});
  else if(!validToken(token))res=fail("認証が無効です",401);
  else if(p[0]==="match"&&p.length===1&&req.method==="POST")res=await roomStub(env,"matchmaking").fetch("https://room/match",{method:"POST",headers:{Authorization:"Bearer "+token},body:"{}"});
  else if(p[0]==="rooms"&&p.length===1&&req.method==="POST"){
   const raw=await req.text();let body;try{body=raw?JSON.parse(raw):{};}catch{return new Response(JSON.stringify({error:"無効なリクエスト"}),{status:400,headers:{...cors,"Content-Type":"application/json"}});}
   if(!body||!validCode(body.code))res=fail("好きな数字4桁を入力してください");
   else{const room=body.code;res=await roomStub(env,room).fetch("https://room/create",{method:"POST",headers:{Authorization:"Bearer "+token},body:JSON.stringify({room})});}
  }
  else if(p[0]==="rooms"&&validRoom(p[1])&&p.length===3&&((["state","peer-profile"].includes(p[2])&&req.method==="GET")||(["join","pick","answer","leave","profile"].includes(p[2])&&req.method==="POST")))res=await roomStub(env,p[1]).fetch("https://room/"+p[2],{method:req.method,headers:{Authorization:"Bearer "+token},body:req.method==="POST"?await req.text():undefined});
  else res=fail("Not found",404);
  const h=new Headers(res.headers);for(const [k,v] of Object.entries(cors))h.set(k,v);return new Response(res.body,{status:res.status,headers:h});
 }catch(e){return new Response(JSON.stringify({error:"サーバー通信エラー"}),{status:503,headers:{...cors,"Content-Type":"application/json"}});}
}};
