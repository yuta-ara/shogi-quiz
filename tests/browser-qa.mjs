import { chromium, webkit } from 'playwright';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFile, mkdir } from 'node:fs/promises';

await mkdir('qa-screenshots',{recursive:true});
const html=await readFile(new URL('../index.html',import.meta.url));
const rows=Array.from({length:180},(_,i)=>{
 const f=i%9, g=Math.floor(i/9)%9, h=Math.floor(i/81);
 const grid=Array.from({length:9},()=>Array(9).fill(null));
 grid[0][4]='k';grid[8][4]='K';grid[2][f]='+B';grid[5][g]='+r';grid[6][h]='P';
 const ranks=grid.map(row=>{let s='',n=0;for(const p of row){if(p){if(n)s+=n;n=0;s+=p;}else n++;}return s+(n||'');});
 return {sfen:ranks.join('/')+' b 2Pp '+(i+1),eval_black:i%2?500+i:-500-i};
});
const server=createServer((req,res)=>{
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
    const page=await browser.newPage({viewport:{width,height:780},hasTouch:true,isMobile:true});
    const errors=[];page.on('pageerror',e=>errors.push(String(e)));
    await page.goto(url);await page.screenshot({path:'qa-screenshots/'+name+'-'+width+'-home.png',fullPage:true});
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
    await page.locator('#aboutBtn').click();
    await page.locator('#pieceTheme').selectOption('double');
    await page.locator('#musicToggle').click();await page.locator('#soundToggle').click();await page.locator('#aboutClose').click();
    await page.getByRole('button',{name:/棋力認定戦/}).click();await page.locator('#confirmStart').click();
    await page.locator('#choices button').first().waitFor();
    assert.equal(await page.locator('#choices button').count(),2);
    assert.equal(await page.locator('#boards .glyph').filter({hasText:'龍馬'}).count(),0);
    assert.equal(await page.locator('#boards .glyph').filter({hasText:'馬'}).count(),1);
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
    await page.screenshot({path:'qa-screenshots/'+name+'-'+width+'-question.png',fullPage:true});
    const geometry=await page.locator('#boards .piece .glyph').evaluateAll(nodes=>nodes.every(g=>{const a=g.getBoundingClientRect(),b=g.closest('.piece').getBoundingClientRect();return a.left>=b.left-1&&a.right<=b.right+1&&a.top>=b.top-1&&a.bottom<=b.bottom+1;}));assert.equal(geometry,true);
    const board=await page.locator('#boards .board').boundingBox();
    await page.mouse.move(board.x+board.width/2,board.y+board.height/2);
    await page.mouse.down();await page.mouse.move(board.x+board.width/2-5,board.y+board.height/2,{steps:3});await page.mouse.up();
    assert.equal(await page.locator('#result').isVisible(),false);
    await page.mouse.move(board.x+board.width*.7,board.y+board.height/2);
    await page.mouse.down();await page.mouse.move(board.x+board.width*.2,board.y+board.height/2,{steps:8});await page.mouse.up();
    await page.locator('#result').waitFor();await page.locator('#hold').click();
    await page.screenshot({path:'qa-screenshots/'+name+'-'+width+'-result.png',fullPage:true});
    const result=await page.locator('#delta').innerText();
    assert.match(result,/評価値/);await page.waitForTimeout(1800);
    assert.equal(await page.locator('#delta').innerText(),result);
    await page.locator('#hold').click();await page.locator('#result').waitFor({state:'hidden'});
    await page.locator('#choices button').first().waitFor();
    for(let i=0;i<(width===375?5:1);i++){
     await page.locator('#choices button').last().click();await page.locator('#result').waitFor();await page.locator('#result').waitFor({state:'hidden'});await page.locator('#choices button').first().waitFor();
    }
    assert.equal(await page.locator('#next').count(),0);
    assert.equal(await page.evaluate(()=>JSON.parse(localStorage.getItem('kigan-v5')).total),width===375?6:2);
    await page.locator('#back').click();await page.getByRole('button',{name:/形勢判断/}).click();await page.locator('#confirmStart').click();
    await page.locator('#choices button').first().waitFor();
    assert.deepEqual(await page.locator('#choices button').allTextContents(),['先手','後手']);
    await page.locator('#choices button').first().click();await page.locator('#result').waitFor();
    assert.match(await page.locator('#delta').innerText(),/^[+-]\d+$/);
    assert.deepEqual(errors,[]);await page.close();console.log(name,width,'PASS');
   }
  }finally{await browser.close();}
 }
}finally{server.close();}
