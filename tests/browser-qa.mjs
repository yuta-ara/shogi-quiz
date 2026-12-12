import { chromium, webkit } from 'playwright';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFile, mkdir } from 'node:fs/promises';

await mkdir('qa-screenshots',{recursive:true});
const html=await readFile(new URL('../index.html',import.meta.url));
const battleHtml=await readFile(new URL('../battle/index.html',import.meta.url));
const rows=Array.from({length:728},(_,i)=>{
 const f=i%9, g=Math.floor(i/9)%9, h=Math.floor(i/81);
 const grid=Array.from({length:9},()=>Array(9).fill(null));
 grid[0][4]='k';grid[8][4]='K';grid[2][f]='+B';grid[5][g]='+r';grid[6][h]='P';
 const ranks=grid.map(row=>{let s='',n=0;for(const p of row){if(p){if(n)s+=n;n=0;s+=p;}else n++;}return s+(n||'');});
 return {sfen:ranks.join('/')+' b 2Pp '+(i+1),eval_black:(-2999+Math.floor(i/2)*137%2999)+(i%2?3000:0),best_move:g===5?'5i6i':'5i4i'};
});
const server=createServer(async(req,res)=>{
 const path=req.url.split('?')[0];if(path==='/battle/'||path==='/battle/index.html'){res.setHeader('Content-Type','text/html; charset=utf-8');res.end(battleHtml);return;}if(path==='/battle/shogi-rules.js'){res.setHeader('Content-Type','application/javascript; charset=utf-8');res.end(await readFile(new URL('../battle/shogi-rules.js',import.meta.url)));return;}if(path==='/battle/client.js'){res.setHeader('Content-Type','application/javascript; charset=utf-8');res.end(await readFile(new URL('../battle/client.js',import.meta.url)));return;}
 if(path==='/assets/board-shared.css'){res.setHeader('Content-Type','text/css; charset=utf-8');res.end(await readFile(new URL('../assets/board-shared.css',import.meta.url)));return;}
 if(/^\/assets\/frog-(title\.png|forms\.part[012])$/.test(req.url)){try{res.setHeader('Content-Type',req.url.endsWith('.png')?'image/png':'application/octet-stream');res.end(await readFile(new URL('..'+req.url.split('?')[0],import.meta.url)));}catch{res.statusCode=404;res.end();}return;}
 if(req.url.split('?')[0]==='/assets/music/boss-audio.js'){try{res.setHeader('Content-Type','application/javascript; charset=utf-8');res.end(await readFile(new URL('..'+req.url,import.meta.url)));}catch{res.statusCode=404;res.end();}return;}
 if(req.url.startsWith('/data/')){res.setHeader('Content-Type','application/json');res.end(JSON.stringify(rows));}
 else{res.setHeader('Content-Type','text/html; charset=utf-8');res.end(html);}
});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const url='http://127.0.0.1:'+server.address().port;
try{
 for(const [engine,name] of [[chromium,'chromium'],[webkit,'webkit']]){
  const browser=await engine.launch({headless:true});
  try{
   for(const width of [320,360,375,390,430]){
    const page=await browser.newPage({viewport:{width,height:width===320?568:780},hasTouch:true,isMobile:true});
    const errors=[];page.on('pageerror',e=>errors.push(String(e)));
    const fits=async(selector)=>{const rects=await page.locator(selector).evaluateAll(nodes=>nodes.filter(n=>n.getClientRects().length).map(n=>{const r=n.getBoundingClientRect();return {name:n.id||n.className,x:r.x,y:r.y,right:r.right,bottom:r.bottom,w:innerWidth,h:window.visualViewport?.height||innerHeight};}));assert.ok(rects.every(r=>r.x>=-2&&r.y>=-2&&r.right<=r.w+2&&r.bottom<=r.h+2),JSON.stringify(rects));};
    await page.goto(url);await page.screenshot({path:'qa-screenshots/'+name+'-'+width+'-home.png',fullPage:true});
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
    assert.deepEqual(await page.locator('#home button').allTextContents(),['対戦モード','修練の間','設定']);
    await page.locator('#versusMock').click();await page.waitForURL('**/battle/');
    // Exercise the actual selection UI at every viewport, using mocked room responses.
    {
     const pattern='https://kigan-battle.businesswar-play-7f2.workers.dev/**';
     const hand=Array.from({length:5},(_,i)=>({card:'test-'+i,sfen:'4k4/'+[i,'p',8-i].filter(Boolean).join('')+'/9/9/9/9/9/9/4K4 b S 1',best:'S*7d',eval:200,points:1}));
     const snap={rules:'five',mode:'move',room:'1234',me:0,phase:'pick',picker:0,scores:[0,0],round:1,deadline:Date.now()+30000,names:['甲','乙'],sente:0,hand,draft:null,question:null,results:[]};
     const calls=[];
     await page.route(pattern,async route=>{
      const req=route.request(),path=new URL(req.url()).pathname,method=req.method();
      const headers={'access-control-allow-origin':'*','access-control-allow-headers':'authorization, content-type','access-control-allow-methods':'GET, POST, OPTIONS'};
      if(method==='OPTIONS'){await route.fulfill({status:204,headers});return;}
      const body=method==='POST'?(req.postDataJSON()||{}):{};let out={...snap,now:Date.now()};
      if(path==='/health')out={ok:true,roomCodeDigits:4,goal:5,rules:'five',modes:['move','eval','race','exact']};
      else if(path.endsWith('/pick')){calls.push(body);if(body.draft)snap.draft={card:body.card,decoys:body.decoys};else{snap.phase='answer';snap.question={...hand[0],options:[hand[0].best,...body.decoys]};}out={...snap,now:Date.now()};}
      await route.fulfill({status:200,contentType:'application/json',headers,body:JSON.stringify(out)});
     });
     await page.locator('#friend').click();await page.locator('#code').fill('1234');await page.locator('#create').click();
     const picker=page.locator('.boardPicker .board');
     await picker.waitFor();
     const pickerRect=await picker.boundingBox();
     assert.ok(pickerRect.width>=width*.60,JSON.stringify(pickerRect));assert.equal(await page.locator('#mySide').innerText(),'▲ 先手');assert.equal(await page.locator('#peerSide').innerText(),'△ 後手');assert.equal(await page.locator('#feedback').count(),0);
     await fits('.boardPicker .boardWrap,.boardPickerControls');
     const count=page.locator('.boardPickerCount');
     assert.equal(await count.textContent(),'1 / 3');
     const swipe=async(direction)=>{
      const {x,y,width,height}=await picker.boundingBox();
      const start=x+width*(direction<0?.75:.25), end=x+width*(direction<0?.25:.75);
      await page.mouse.move(start,y+height/2);
      await page.mouse.down();
      await page.mouse.move(end,y+height/2,{steps:4});
      await page.mouse.up();
     };
     const occupied=()=>picker.locator('.cell:has(.piece)').evaluateAll(cells=>cells.map(cell=>cell.dataset.square));
     const firstBoard=await occupied();
     await swipe(-1);assert.equal(await count.textContent(),'2 / 3');
     assert.notDeepEqual(await occupied(),firstBoard);
     await swipe(-1);assert.equal(await count.textContent(),'3 / 3');
     await swipe(-1);assert.equal(await count.textContent(),'1 / 3');
     assert.deepEqual(await occupied(),firstBoard);
     await swipe(1);assert.equal(await count.textContent(),'3 / 3');
     await page.getByRole('button',{name:'次の局面',exact:true}).click();
     assert.equal(await count.textContent(),'1 / 3');
     await page.getByRole('button',{name:'この局面を選ぶ',exact:true}).click();
     await page.locator('.moveStage .board').waitFor();
     assert.equal(await picker.count(),0);
     assert.equal(await page.locator('.decoyChip').count(),2);
     const board=page.locator('.moveStage .board'),rect=await board.boundingBox();const left=await page.locator('.moveStage .farStand').boundingBox(),right=await page.locator('.moveStage .nearStand').boundingBox();assert.ok(left.y+left.height<=rect.y+1&&right.y>=rect.y+rect.height-1);const tile=await page.locator('.moveStage .heldPiece').first().boundingBox(),square=await page.locator('.moveStage .cell').first().boundingBox();assert.ok(Math.abs(tile.width-square.width)<=2&&Math.abs(tile.height-square.height)<=2,JSON.stringify({tile,square}));
     await board.evaluate(el=>window.__qaOriginalBoard=el);
     const sameBoard=async()=>{assert.ok(await board.evaluate(el=>el===window.__qaOriginalBoard));const now=await board.boundingBox();for(const k of ['x','y','width','height'])assert.ok(Math.abs(rect[k]-now[k])<=0.5,k+' changed '+JSON.stringify([rect,now]));};
     const chooseSquare=async sq=>{
      await page.locator('.moveStage .heldPiece[data-side="black"][data-piece="銀"]').click();
      await sameBoard();
      await page.locator('.moveStage [data-square="'+sq+'"]').click();
      await page.getByRole('dialog',{name:'この手を登録しますか？'}).waitFor();
      await sameBoard();
     };
     await chooseSquare(30);
     assert.equal(await page.locator('.decoyChip:not(.emptyDecoy)').count(),0);
     await page.getByRole('button',{name:'いいえ',exact:true}).click();
     assert.equal(await page.locator('.decoyChip:not(.emptyDecoy)').count(),0);
     for(const [i,sq] of [30,31].entries()){
      await chooseSquare(sq);
      assert.equal(await page.locator('.decoyChip:not(.emptyDecoy)').count(),i);
      await page.getByRole('button',{name:'はい',exact:true}).click();
      await sameBoard();
     }
     assert.equal(await page.locator('.decoyChip:not(.emptyDecoy)').count(),2);
     assert.equal(await page.locator('.editorHead .panelBack').isDisabled(),true);
     await fits('.moveStage .boardWrap,.fixedPickFooter');await page.locator('.editorSubmit .send').click();
     await page.waitForFunction(()=>document.querySelector('#phase').textContent==='相手の回答');
     assert.ok(calls.some(x=>!x.draft&&x.decoys.length===2));
     await page.unroute(pattern);await page.evaluate(()=>sessionStorage.removeItem('kigan-battle-v1'));
 if(width===375){
  for(const mode of ['eval','race','exact']){
   await page.goto(url+'/battle/');
   const q={...hand[0]},shot={...snap,mode,phase:mode==='eval'?'pick':'answer',round:1,picker:0,attempt:0,readyAt:Date.now()-100,deadline:Date.now()+30000,scores:[0,0],hand:mode==='eval'?hand:[],question:mode==='eval'?null:{card:q.card,sfen:q.sfen,points:2},submitted:[false,false],draft:null};
   const sent=[];
   await page.route(pattern,async route=>{
    const req=route.request(),path=new URL(req.url()).pathname,method=req.method(),headers={'access-control-allow-origin':'*','access-control-allow-headers':'authorization, content-type','access-control-allow-methods':'GET, POST, OPTIONS'};
    if(method==='OPTIONS'){await route.fulfill({status:204,headers});return;}
    let out={...shot,now:Date.now()};const body=method==='POST'?(req.postDataJSON()||{}):{};
    if(path==='/health')out={ok:true,roomCodeDigits:4,goal:5,rules:'five',modes:['eval','move','race','exact']};
    else if(path.endsWith('/answer')){sent.push(body);if(mode==='exact')shot.submitted=[true,false];else{shot.raceMove={round:shot.round,attempt:shot.attempt,player:0,sfen:q.sfen,move:body.side,correct:false,at:Date.now()};shot.picker=1;shot.attempt++;}out={...shot,now:Date.now()};}
    else if(path.endsWith('/pick')){sent.push(body);shot.phase='answer';shot.question={...q};out={...shot,now:Date.now()};}
    await route.fulfill({status:200,contentType:'application/json',headers,body:JSON.stringify(out)});
   });
   await page.locator('#friend').click();await page.locator('[data-duel-mode="'+mode+'"]').click();await page.locator('#code').fill('1234');await page.locator('#create').click();
   if(mode==='eval'){
    await page.locator('.boardPicker .board').waitFor();assert.equal(await page.locator('.boardPickerCount').textContent(),'1 / 5');
    for(let i=2;i<=5;i++){await page.getByRole('button',{name:'次の局面',exact:true}).click();assert.equal(await page.locator('.boardPickerCount').textContent(),i+' / 5');}
    await page.getByRole('button',{name:'この局面を選ぶ',exact:true}).click();await page.locator('.arena[data-layout="evalEdit"] .board').waitFor();await page.locator('.send').click();await page.waitForFunction(()=>document.querySelector('#phase').textContent==='相手の回答');assert.ok(sent.some(x=>x.card==='test-4'));
   }else if(mode==='race'){
    await page.locator('.moveStage .board').waitFor();await page.locator('.moveStage .heldPiece[data-side="black"][data-piece="銀"]').click();await page.locator('.moveStage [data-square="30"]').click();await page.locator('.arena[data-layout="raceMotion"] .raceMotionLabel').waitFor();await page.locator('.arena[data-layout="raceMotion"] [data-square="30"].raceLanded .piece').waitFor();await page.waitForFunction(()=>document.querySelector('.sharedTurn')?.textContent==='相手の手番');assert.ok(sent.some(x=>x.attempt===0&&x.side));assert.equal(await page.locator('.movePrompt[open]').count(),0);
   }else{
    await page.locator('.exactGauge').waitFor();await fits('.exactGauge,.exactGaugeTools,.exactSend');await page.getByRole('button',{name:'+100',exact:true}).click();await page.getByRole('button',{name:'+10',exact:true}).click();assert.equal(await page.locator('.exactGaugeValue').textContent(),'+110');await page.locator('.exactSend').click();await page.waitForFunction(()=>document.querySelector('.exactSend')?.disabled===true);assert.ok(sent.some(x=>x.value===110));
   }
   await page.unroute(pattern);await page.evaluate(()=>sessionStorage.removeItem('kigan-battle-v1'));
  }
  await page.goto(url+'/battle/');
  let watchCalls=[],watchSnap={watch:true,room:'1234',matchId:'watch-test',mode:'exact',phase:'answer',round:1,picker:0,sente:0,scores:[1,2],names:['甲','乙'],connected:2,deadline:Date.now()+30000,submitted:[true,false],answers:[100,null],live:{round:1,values:[100,70]},question:{sfen:hand[0].sfen,points:2,eval:110,best:hand[0].best,bestLabel:'▲７四銀打'},last:null};
  await page.route(pattern,async route=>{
   const req=route.request(),path=new URL(req.url()).pathname;const headers={'access-control-allow-origin':'*','access-control-allow-headers':'authorization, content-type','access-control-allow-methods':'GET, POST, OPTIONS'};
   if(req.method()==='OPTIONS'){await route.fulfill({status:204,headers});return;}
   watchCalls.push([req.method(),path]);await route.fulfill({status:200,contentType:'application/json',headers,body:JSON.stringify({...watchSnap,now:Date.now()})});
  });
  await page.locator('#watchOpen').click();await page.locator('#watchCode').fill('1234');await page.locator('#watchStart').click();await page.locator('.arena[data-layout="watchBoard"] .board').waitFor();assert.equal(await page.locator('#myName').textContent(),'甲');assert.equal(await page.locator('#peerName').textContent(),'乙');assert.equal(await page.locator('#mine').textContent(),'1/5');assert.equal(await page.locator('#arena button,#arena input').count(),0);assert.match(await page.locator('.watchFooter').textContent(),/確定.*\+100/);assert.match(await page.locator('.watchFooter').textContent(),/入力中.*\+70/);assert.match(await page.locator('.watchTruth').textContent(),/正解 \+110/);await page.locator('#watchB').click();assert.equal(await page.locator('#watchB').getAttribute('aria-pressed'),'true');assert.match(await page.locator('.watchValue.focused').textContent(),/乙.*\+70/);await page.locator('#watchA').click();assert.match(await page.locator('.watchValue.focused').textContent(),/甲.*\+100/);
  watchSnap={...watchSnap,phase:'end',winner:1,last:{round:1,mode:'exact',player:1,points:1,reason:'answer',eval:110,bestLabel:'▲７四銀打',answers:[100,110],errors:[10,0]}};
  await page.locator('.watchReveal').waitFor();assert.match(await page.locator('.watchReveal').textContent(),/最善手/);await page.waitForFunction(()=>document.querySelector('#phase').textContent==='対局終了');
  await page.locator('#quit').click();assert.equal(await page.locator('#watchOpen').isVisible(),true);assert.ok(watchCalls.every(([method,path])=>method==='GET'&&path==='/rooms/1234/watch'));await page.unroute(pattern);
 }
    }
    await page.goto(url);
    if(width===375){
     assert.equal(await page.evaluate(()=>window.ShogiBossAudio.tracks.length),24);assert.deepEqual(await page.evaluate(()=>['answer_correct','answer_wrong'].map(id=>window.ShogiBossAudio.effectScore(id).events.map(e=>e.type))),[['bell','bell'],['buzzer','buzzer']]);
     await page.evaluate(()=>{const base=window.ShogiBossAudio,log=window.audioQA=[];window.ShogiBossAudio={...base,playTrack(ctx,id,options){const handle=base.playTrack(ctx,id,options);log.push(['track',id]);return {stop(){log.push(['stop',id]);handle.stop();},setVolume(v){log.push(['volume',v]);handle.setVolume(v);}};},playEffect(ctx,id,options){log.push(['fx',id]);return base.playEffect(ctx,id,options);}};});
     await page.locator('#otherModes').click();
     const modes=[['天下棋戦',['eight_crowns','divine_move','final_shogun']],['電光石火',['rook_rage','kingbreaker','second_form']],['不撓不屈',['zero_mercy','final_crown','abyss']],['刹那見切',['demon_board','checkmate_storm','dragon_king']],['大局眼力',['one_move','final_shogun','fate_general']]];
     for(const [label,tracks] of modes){
      await page.locator('#modeGrid').getByRole('button',{name:label==='天下棋戦'?/^評価値/:new RegExp(label)}).click();if(label==='天下棋戦'){await page.locator('#rankAuto').click();await page.locator('#rankStart').click();}
      await page.waitForFunction(ids=>window.audioQA.some(x=>x[0]==='track'&&ids.includes(x[1])),tracks);
      const track=await page.evaluate(()=>window.audioQA.filter(x=>x[0]==='track').at(-1)[1]);assert.ok(tracks.includes(track));
      await page.locator('#back').click();
      assert.ok(await page.evaluate(id=>window.audioQA.some(x=>x[0]==='stop'&&x[1]===id),track));
     }
     await page.locator('#modeBack').click();assert.ok(await page.evaluate(()=>window.audioQA.some(x=>x[0]==='fx'&&x[1]==='boss_appear')));
    }
    await page.locator('#aboutBtn').click();await page.locator('#aboutDialog #analysisBtn').waitFor();await page.locator('#aboutDialog #historyBtn').waitFor();await page.locator('#analysisBtn').click();assert.equal(await page.locator('#analysisList .abilityRadar').count(),1);assert.equal(await page.locator('#analysisList .bar').count(),0);assert.match(await page.locator('#analysisList .abilityScale').innerText(),/八冠王.*3000/);await page.locator('#analysisBack').click();await page.locator('#aboutDialog').waitFor();assert.equal(await page.locator('#aboutDialog #difficulty,#aboutDialog #aboutHelp').count(),0);assert.equal(await page.locator('#photoChange').isVisible(),true);await page.locator('#profileName').fill('棋眼テスト');assert.equal(await page.evaluate(()=>localStorage.getItem('kigan-player-name')),'棋眼テスト');const png=await page.evaluate(()=>{const c=document.createElement('canvas');c.width=c.height=64;const g=c.getContext('2d');g.fillStyle='#e0ab55';g.fillRect(0,0,64,64);return c.toDataURL('image/png').split(',')[1];});await page.locator('#profileFile').setInputFiles({name:'profile.png',mimeType:'image/png',buffer:Buffer.from(png,'base64')});await page.locator('#profilePreview').waitFor();assert.match(await page.evaluate(()=>localStorage.getItem('kigan-profile-photo-v1')),/^data:image\/jpeg;base64,/);assert.equal(await page.locator('#photoStatus').innerText(),'写真を登録しました');await page.locator('#photoReset').click();assert.equal(await page.evaluate(()=>localStorage.getItem('kigan-profile-photo-v1')),null);
    await page.locator('#pieceTheme').selectOption('double');
    if(width===375){await page.locator('#musicVolume').fill('35');assert.equal(await page.locator('#musicVolumeValue').innerText(),'35%');assert.equal(await page.evaluate(()=>JSON.parse(localStorage.getItem('kigan-v5')).musicVolume),35);}
    await page.locator('#musicToggle').click();await page.locator('#soundToggle').click();await page.locator('#aboutClose').click();
    await page.locator('#otherModes').click();assert.equal(await page.locator('#modeGrid button').count(),6);assert.equal(await page.locator('.trainingMode .trainingChevron').count(),6);assert.equal(await page.locator('.recordDot').count(),8);await page.locator('.recordDot').nth(0).click();assert.equal(await page.locator('#recordPage').textContent(),'1 / 8');await fits('#modeGrid button,#rate,#peak,#rankGoal,#rankRemain,#recordPage');await page.locator('#recordNext').click();assert.match(await page.locator('#recordTitle').innerText(),/最善手/);await page.locator('#recordNext').click();assert.equal(await page.locator('#recordTitle').innerText(),'大局眼力');await page.locator('#recordPrev').click();await page.locator('#recordPrev').click();await page.waitForFunction(()=>document.documentElement.style.getPropertyValue('--frog-forms').includes('blob:'));await page.getByRole('button',{name:/^評価値/}).click();await page.locator('#rankAuto').waitFor();assert.equal(await page.locator('#rankChoices button').count(),22);await fits('#rankChoices,#rankStart,#rankWheelDetail');await page.locator('#rankChoices').focus();await page.keyboard.press('End');await page.waitForFunction(()=>document.querySelector('#rankChoices .active')?.textContent==='八冠王');assert.equal(await page.locator('#rankStart').textContent(),'八冠王で開始');await page.keyboard.press('Home');await page.waitForFunction(()=>document.querySelector('#rankChoices .active')?.textContent==='自動');await page.locator('#rankChoices').evaluate(e=>e.scrollTop=e.scrollHeight);await page.waitForFunction(()=>document.querySelector('#rankChoices .active')?.textContent==='八冠王');await page.keyboard.press('Home');await page.locator('#rankStart').click();
    await page.locator('#choices button').first().waitFor();
    assert.equal(await page.locator('#choices button').count(),2);assert.match(await page.locator('#instruction').innerText(),/^問題 R\d+/);assert.equal(await page.locator('#boards .activeTurn').innerText(),'▲ 先手');assert.equal(await page.locator('#boards .activeTurn').getAttribute('aria-label'),'▲ 先手番');assert.deepEqual(await page.locator('#boards .turnMark').allTextContents(),['△ 後手','▲ 先手']);await fits('#boards .boardCard,#choices button');const tile=await page.locator('#boards .handPiece').first().boundingBox(),square=await page.locator('#boards .cell').first().boundingBox();assert.ok(Math.abs(tile.width-square.width)<=2&&Math.abs(tile.height-square.height)<=2,JSON.stringify({tile,square}));
    assert.equal(await page.locator('#boards .glyph').filter({hasText:'龍馬'}).count(),0);
    assert.equal(await page.locator('#boards .glyph').filter({hasText:'馬'}).count(),1);
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
    await page.screenshot({path:'qa-screenshots/'+name+'-'+width+'-question.png',fullPage:true});
    const geometry=await page.locator('#boards .piece .glyph').evaluateAll(nodes=>nodes.every(g=>{const a=g.getBoundingClientRect(),b=g.closest('.piece').getBoundingClientRect();return a.left>=b.left-1&&a.right<=b.right+1&&a.top>=b.top-1&&a.bottom<=b.bottom+1;}));assert.equal(geometry,true);
    const swipeRank=async dy=>{const r=await page.locator('#boards .board').boundingBox();const x=r.x+r.width/2,y=r.y+r.height/2;await page.mouse.move(x,y);await page.mouse.down();await page.mouse.move(x,y+dy,{steps:8});await page.mouse.up();};
    const board=await page.locator('#boards .board').boundingBox();
    await page.mouse.move(board.x+board.width/2,board.y+board.height/2);
    await page.mouse.down();await page.mouse.move(board.x+board.width/2-5,board.y+board.height/2,{steps:3});await page.mouse.up();
    assert.equal(await page.locator('#result').isVisible(),false);
    await page.mouse.move(board.x+board.width*.7,board.y+board.height/2);
    await page.mouse.down();await page.mouse.move(board.x+board.width*.2,board.y+board.height/2,{steps:8});await page.mouse.up();
    await page.locator('#result').waitFor();assert.equal(await page.locator('#choices #result').count(),1);assert.equal(await page.locator('#choices button:visible').count(),0);assert.equal(await page.locator('#feedbackTools').isVisible(),false);assert.match(await page.locator('#instruction').innerText(),/^最善手 ▲/);
    if(width===375){
     await swipeRank(90);await page.locator('#studyDialog').waitFor();assert.equal(await page.locator('#studyBoard .cell').count(),81);assert.equal(await page.locator('#studyEval,.studyNote').count(),0);
     const king=page.locator('#studyBoard [data-square="76"]');assert.equal(await king.getAttribute('aria-disabled'),'true');await king.dispatchEvent('click');assert.equal(await page.locator('#studyBoard .studyTarget').count(),0);
     const handGeometry=()=>page.locator('#studyBoard .hand').evaluateAll(els=>els.map(e=>({mark:e.querySelector('.turnMark').getBoundingClientRect().width,start:e.querySelector('.handList').getBoundingClientRect().x})));const beforeHands=await handGeometry();assert.equal(beforeHands[0].mark,beforeHands[1].mark);await page.locator('#studyBest').click();assert.equal(await king.locator('.glyph').count(),0);assert.equal(await page.locator('#studyBoard .activeTurn').innerText(),'△ 後手');assert.deepEqual(await handGeometry(),beforeHands);assert.equal(await page.locator('#studyApply').getAttribute('aria-pressed'),'true');
     await page.locator('#studyBoard [data-square="4"]').click();assert.ok(await page.locator('#studyBoard .studyTarget').count()>0);
     await page.locator('#studyUndo').click();assert.match(await king.locator('.glyph').innerText(),/玉/);await page.locator('#studyReset').click();assert.equal(await page.locator('#studyApply').getAttribute('aria-pressed'),'false');
     await king.dispatchEvent('click');assert.equal(await page.locator('#studyBoard .studyTarget').count(),0);await page.locator('#studyApply').click();await king.click();assert.ok(await page.locator('#studyBoard .studyTarget').count()>0);await page.locator('#studyBoard .studyTarget').first().click();assert.equal(await king.locator('.glyph').count(),0);
     await page.locator('#studyReset').click();assert.match(await king.locator('.glyph').innerText(),/玉/);await page.locator('#studyClose').click();
    }
    await page.waitForFunction(()=>getComputedStyle(document.querySelector('#boards')).transform==='none');await fits('#boards .boardCard,#result');
    await page.screenshot({path:'qa-screenshots/'+name+'-'+width+'-result.png',fullPage:true});
    const result=await page.locator('#delta').innerText();
    assert.match(result,/評価値/);await page.waitForTimeout(2800);
    assert.equal(await page.locator('#delta').innerText(),result);
    await swipeRank(-90);await page.locator('#result').waitFor({state:'hidden'});
    await page.locator('#choices button').first().waitFor();
    for(let i=0;i<(width===375?5:1);i++){
     await page.locator('#choices button').last().click();await page.locator('#result').waitFor();await swipeRank(-90);await page.locator('#result').waitFor({state:'hidden'});await page.locator('#choices button').first().waitFor();
    }
    assert.equal(await page.locator('#next').count(),0);
    assert.equal(await page.evaluate(()=>JSON.parse(localStorage.getItem('kigan-v5')).total),width===375?6:2);
    await page.locator('#back').click();await page.locator('#modeGrid [data-mode=side]').click();
    await page.locator('#choices button').first().waitFor();
    assert.deepEqual(await page.locator('#choices button').allTextContents(),['先手','後手']);
    await page.locator('#choices button').first().click();await page.locator('#result').waitFor();
    assert.match(await page.locator('#delta').innerText(),/^[+-]\d+ ／ \+\d+ pt$/);
    if(width===375){
     const helpers=await page.evaluate(()=>({side:[1,100,101,300,301,600,601,1200,1201].map(sidePoints),score:modeValue('survival',{correct:3,points:900}),flash:modeValue('flash',{correct:2,points:400}),exact:modeValue('exact',{n:2,error:51}),speed:modeValue('speed',{correct:7,points:1234}),levels:[advanceLevel(0,false),advanceLevel(0,true),advanceLevel(1,false),advanceLevel(20,true)],gaps:[[0,3000],[0,2500],[0,1]].map(gapPoints),bands:[-3000,-2400,-1,0,599,600,3000].map(exactBand),schedule:exactSchedule(()=>.5).sort((a,b)=>a-b),white:validateQuestion({sfen:'lnsgkgsnl/1r5b1/ppppppppp/9/9/9/PPPPPPPPP/1B5R1/LNSGKGSNL w - 1',eval_black:500}).score,opening:phaseOf(parseSfen('lnsgkgsnl/1r5b1/ppppppppp/9/9/9/PPPPPPPPP/1B5R1/LNSGKGSNL b - 1')),phaseBoundaries:['-','4P','3P2p','4P5p','4P6p','5p5P'].map(hand=>phaseOf(parseSfen('4k4/9/9/9/9/9/9/9/4K4 b '+hand+' 1'))),abilityFlags:questionFlags(parseSfen('4k4/9/9/9/9/9/9/9/4K4 w 3P2p 1'),-600),abilityTop:abilityEstimate({'3000':{n:100,c:100}}),forms:[0,500,2999,3000].map(rankFrogForm)}));
     assert.deepEqual(helpers,{side:[1000,1000,700,700,400,400,200,200,100],score:900,flash:400,exact:26,speed:1234,levels:[0,1,0,20],gaps:[100,301,10000],bands:[0,0,4,5,5,6,9],schedule:[0,1,2,3,4,5,6,7,8,9],white:-500,opening:'opening',phaseBoundaries:['opening','opening','middle','middle','end','end'],abilityFlags:['middle','disadvantage'],abilityTop:3000,forms:[0,1,5,6]});
     page.on('dialog',dialog=>dialog.accept());
     await page.locator('#back').click();
     assert.equal(await page.locator('#modeGrid [data-mode="exact"]').count(),0);
     assert.equal(await page.locator('#modeGrid [data-mode="side"]').count(),1);
     await page.getByRole('button',{name:/不撓不屈/}).click();
     const actual=async()=>page.locator('#boards .cell').evaluateAll(cells=>{const find=t=>cells.findIndex(c=>c.querySelector('.glyph')?.textContent===t);const f=find('馬')%9,g=find('龍')%9,h=find('歩兵')%9;const i=f+9*g+81*h;return (-2999+Math.floor(i/2)*137%2999)+(i%2?3000:0);});
     for(let i=0;i<4;i++){
      await page.locator('#choices button').first().waitFor();const truth=await actual(),options=await page.locator('#choices button').allTextContents();
      const index=options.findIndex(v=>Number(v)===truth);assert.ok(index>=0);
      await page.locator('#choices button').nth(i===0?index:1-index).click();await page.locator('#result').waitFor();
      const points=Number((await page.locator('#delta').innerText()).match(/\+(\d+) pt$/)[1]);assert.equal(points,i===0?await page.evaluate(o=>gapPoints(o.map(Number)),options):0);assert.match(await page.locator('#instruction').innerText(),i===1?/9級/:/10級/);
      if(i<3)await page.locator('#result').waitFor({state:'hidden'});
     }
     await page.locator('#summaryValue').waitFor();assert.match(await page.locator('#summaryValue').innerText(),/pt$/);
     await page.locator('#summaryHome').click();await page.locator('#otherModes').click();await page.locator('#modeGrid [data-mode=flash]').click();
     await page.locator('#boards .board').waitFor();assert.equal(await page.locator('#choices button').count(),0);
     await page.locator('#choices button').first().waitFor();assert.equal(await page.locator('#boards').isVisible(),false);assert.match(await page.locator('#instruction').innerText(),/先手番/);
     await page.locator('#choices button').first().click();await page.locator('#result').waitFor();assert.match(await page.locator('#delta').innerText(),/\+\d+ pt$/);
    }
    if(width===375){
     await page.goto(url);await page.locator('#otherModes').click();await page.locator('#modeGrid [data-mode="rankMove"]').click();
     await page.locator('#boards .cell').first().waitFor();assert.equal(await page.locator('#choices button').count(),0);assert.match(await page.locator('#instruction').innerText(),/^局面評価値 [+-]?\d+/);assert.equal(await page.locator('#result').isVisible(),false);
     // The fixture records 5i6i only when the dragon is on column 5.
     const dragonSquare=await page.locator('#boards .glyph').filter({hasText:/^龍$/}).evaluate(el=>Number(el.closest('.cell').dataset.square));
     const destination=dragonSquare%9===5?75:77;
     await page.locator('#boards [data-square="76"]').click();
     await page.locator('#boards [data-square="'+destination+'"]').click();
     await page.locator('#result').waitFor();assert.match(await page.locator('#verdict').innerText(),/正解/);assert.match(await page.locator('#delta').innerText(),/^最善手 /);assert.match(await page.locator('#instruction').innerText(),/^局面評価値 /);assert.equal(await page.locator('#hud').innerText(),(await page.evaluate(()=>JSON.parse(localStorage.getItem('kigan-v5')).moveStats.c))+'問正解');assert.equal(await page.locator('#choices #result').count(),1);await page.locator('#back').click();await page.locator('.recordDot').nth(1).click();assert.match(await page.locator('#recordTitle').innerText(),/最善手/);assert.equal(await page.locator('#recordUnit').innerText(),'問正解');await page.locator('.recordDot').nth(0).click();
     await page.goto(url+'/battle/');await page.locator('#friend').click();assert.equal(await page.locator('[data-duel-mode]').count(),4);await page.locator('#playerName').fill('テスト棋士');await page.locator('[data-duel-mode="eval"]').click();assert.equal(await page.locator('[data-duel-mode="eval"]').evaluate(e=>e.classList.contains('active')),true);
    }
    assert.deepEqual(errors,[]);await page.close();console.log(name,width,'PASS');
   }
  }finally{await browser.close();}
 }
}finally{server.close();}
