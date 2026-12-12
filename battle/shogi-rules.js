function parseSfen(sfen){
  const parts=String(sfen).trim().split(/\s+/);
  if(parts.length<3||!['b','w'].includes(parts[1]))throw Error('SFENの手番が不正です');
  const ranks=parts[0].split('/'); if(ranks.length!==9)throw Error('SFENの段数が不正です');
  const names={P:'歩',L:'香',N:'桂',S:'銀',G:'金',B:'角',R:'飛',K:'玉','+P':'と','+L':'成香','+N':'成桂','+S':'成銀','+B':'馬','+R':'龍'};
  const board=ranks.map(rank=>{
    let row=[];
    for(let i=0;i<rank.length;i++){
      let t=rank[i];
      if(/[1-9]/.test(t)){row.push(...Array(Number(t)).fill(null));continue;}
      if(t==='+')t+=rank[++i]||'';
      const name=names[t.toUpperCase()];
      if(!name)throw Error('不明な駒: '+t);
      const white=t===t.toLowerCase();
      row.push({name:white&&t.toUpperCase()==='K'?'王':name,white,promoted:t[0]==='+'});
    }
    if(row.length!==9)throw Error('SFENの列数が不正です');return row;
  });
  const hands={black:[],white:[]};
  if(parts[2]!=='-'){
    const tokens=parts[2].match(/\d*[RBGSNLPrbgsnlp]/g)||[];
    if(tokens.join('')!==parts[2])throw Error('持駒が不正です');
    for(const token of tokens){
      const p=token.slice(-1),n=Number(token.slice(0,-1)||'1');
      hands[p===p.toUpperCase()?'black':'white'].push(names[p.toUpperCase()]+(n>1?'×'+n:''));
    }
  }
  return {board,hands,turn:parts[1]==='b'?'black':'white',move:Number(parts[3])||null};
}

const shogiPromote={'歩':'と','香':'成香','桂':'成桂','銀':'成銀','角':'馬','飛':'龍'};
const shogiBase=Object.fromEntries(Object.entries(shogiPromote).map(([k,v])=>[v,k]));
const handNames={P:'歩',L:'香',N:'桂',S:'銀',G:'金',B:'角',R:'飛'};
const opposite=s=>s==='black'?'white':'black';
const owner=p=>p.white?'white':'black';
const inBoard=i=>Number.isInteger(i)&&i>=0&&i<81;
const zone=(i,side)=>side==='black'?Math.floor(i/9)<=2:Math.floor(i/9)>=6;
const deadRank=(name,i,side)=>{const r=side==='black'?Math.floor(i/9):8-Math.floor(i/9);return (name==='歩'||name==='香')?r===0:name==='桂'?r<=1:false;};
function handCounts(pos,side){const result={};for(const item of pos.hands[side]){const [name,n]=item.split('×');result[name]=(result[name]||0)+Number(n||1);}return result;}
function handList(counts){return ['飛','角','金','銀','桂','香','歩'].filter(n=>counts[n]>0).map(n=>n+(counts[n]>1?'×'+counts[n]:''));}
function attacksSquare(pos,from,to){
 if(!inBoard(from)||!inBoard(to)||from===to)return false;const p=pos.board.flat()[from];if(!p)return false;
 const dy=Math.floor(to/9)-Math.floor(from/9),dx=to%9-from%9,forward=p.white?1:-1,y=dy*forward,ax=Math.abs(dx),ay=Math.abs(dy),king=ax<=1&&ay<=1;
 const gold=(y===1&&ax<=1)||(y===0&&ax===1)||(y===-1&&dx===0),silver=(y===1&&ax<=1)||(y===-1&&ax===1);
 let slide=false;switch(p.name){
 case '玉':case '王':return king;
 case '歩':return y===1&&dx===0;
 case '桂':return y===2&&ax===1;
 case '銀':return silver;
 case '金':case 'と':case '成香':case '成桂':case '成銀':return gold;
 case '香':slide=dx===0&&y>0;break;
 case '角':slide=ax===ay;break;
 case '飛':slide=dx===0||dy===0;break;
 case '馬':if(king)return true;slide=ax===ay;break;
 case '龍':if(king)return true;slide=dx===0||dy===0;break;
 }
 if(!slide)return false;const dr=Math.sign(dy),dc=Math.sign(dx);for(let r=Math.floor(from/9)+dr,c=from%9+dc;r!==Math.floor(to/9)||c!==to%9;r+=dr,c+=dc){if(pos.board[r][c])return false;}return true;
}
function shogiCheck(pos,side){const flat=pos.board.flat(),king=flat.findIndex(p=>p&&owner(p)===side&&['玉','王'].includes(p.name));return king<0||flat.some((p,i)=>p&&owner(p)!==side&&attacksSquare(pos,i,king));}
function applyShogi(pos,m){
 const board=pos.board.map(r=>r.map(p=>p?{...p}:null)),side=pos.turn,hands={black:[...pos.hands.black],white:[...pos.hands.white]},counts=handCounts(pos,side),at=i=>board[Math.floor(i/9)][i%9],put=(i,p)=>board[Math.floor(i/9)][i%9]=p;
 if(m.drop){counts[m.drop]--;put(m.to,{name:m.drop,white:side==='white',promoted:false});}
 else{const piece=at(m.from),capture=at(m.to);if(capture){const name=shogiBase[capture.name]||capture.name;counts[name]=(counts[name]||0)+1;}put(m.from,null);put(m.to,m.promote?{...piece,name:shogiPromote[piece.name],promoted:true}:piece);}
 hands[side]=handList(counts);return {board,hands,turn:opposite(side),move:(pos.move||1)+1};
}
function shogiLegal(pos,from,drop=null,skipPawnMate=false){
 const flat=pos.board.flat(),side=pos.turn,p=drop?null:flat[from],moves=[];
 if(drop){if(!handCounts(pos,side)[drop])return moves;}
 else if(!inBoard(from)||!p||owner(p)!==side)return moves;
 for(let to=0;to<81;to++){
  const target=flat[to];if(target&&(owner(target)===side||['玉','王'].includes(target.name)))continue;
  if(drop){if(target||deadRank(drop,to,side))continue;if(drop==='歩'&&flat.some((q,i)=>q&&owner(q)===side&&q.name==='歩'&&i%9===to%9))continue;}
  else if(!attacksSquare(pos,from,to))continue;
  const can=!drop&&shogiPromote[p.name]&&(zone(from,side)||zone(to,side)),must=!drop&&deadRank(p.name,to,side),variants=must?(can?[true]:[]):can?[false,true]:[false];
  for(const promote of variants){const m={from:drop?null:from,to,drop,promote};const next=applyShogi(pos,m);if(shogiCheck(next,side))continue;
   if(drop==='歩'&&!skipPawnMate){const king=next.board.flat().findIndex(q=>q&&owner(q)===next.turn&&['玉','王'].includes(q.name));if(attacksSquare(next,to,king)&&!hasShogiMove(next,true))continue;}
   moves.push(m);
  }
 }
 return moves;
}
function hasShogiMove(pos,skipPawnMate=false){return pos.board.flat().some((p,i)=>p&&owner(p)===pos.turn&&shogiLegal(pos,i,null,skipPawnMate).length)||Object.keys(handCounts(pos,pos.turn)).some(n=>shogiLegal(pos,null,n,skipPawnMate).length);}
function parseBestMove(usi){if(typeof usi!=='string')return null;const sq=s=>(s.charCodeAt(1)-97)*9+9-Number(s[0]);if(/^[PLNSGBR]\*[1-9][a-i]$/.test(usi))return {from:null,to:sq(usi.slice(2)),drop:handNames[usi[0]],promote:false};if(/^[1-9][a-i][1-9][a-i]\+?$/.test(usi))return {from:sq(usi.slice(0,2)),to:sq(usi.slice(2,4)),drop:null,promote:usi.endsWith('+')};return null;}
function verifiedBest(pos,usi){const m=parseBestMove(usi);return m&&shogiLegal(pos,m.from,m.drop).find(x=>x.to===m.to&&x.promote===m.promote)||null;}
function bestMoveLabel(pos,usi){const m=parseBestMove(usi);if(!m)return '';const piece=m.drop||pos.board.flat()[m.from]?.name;if(!piece)return '';const file='１２３４５６７８９'[8-m.to%9],rank='一二三四五六七八九'[Math.floor(m.to/9)];return (pos.turn==='black'?'▲':'△')+file+rank+piece+(m.drop?'打':m.promote?'成':'');}

function toUSI(m){const sq=i=>String(9-i%9)+String.fromCharCode(97+Math.floor(i/9));return m.drop?Object.keys(handNames).find(k=>handNames[k]===m.drop)+'*'+sq(m.to):sq(m.from)+sq(m.to)+(m.promote?'+':'');}
function toSfen(pos){const codes={'歩':'P','香':'L','桂':'N','銀':'S','金':'G','角':'B','飛':'R','玉':'K','王':'K','と':'+P','成香':'+L','成桂':'+N','成銀':'+S','馬':'+B','龍':'+R'};const rows=pos.board.map(row=>{let s='',empty=0;for(const p of row){if(!p){empty++;continue;}if(empty){s+=empty;empty=0;}const v=codes[p.name];s+=p.white?v.toLowerCase():v;}return s+(empty||'');});let h='';for(const side of ['black','white']){const counts=handCounts(pos,side);for(const k of ['R','B','G','S','N','L','P']){const n=counts[handNames[k]]||0;if(n)h+=(n>1?n:'')+(side==='black'?k:k.toLowerCase());}}return rows.join('/')+' '+(pos.turn==='black'?'b':'w')+' '+(h||'-')+' '+(pos.move||1);}
export {parseSfen,shogiLegal,applyShogi,verifiedBest,bestMoveLabel,owner,toUSI,toSfen};
