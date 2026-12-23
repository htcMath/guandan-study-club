'use strict';
const test=require('node:test'), assert=require('node:assert/strict');
for(const file of ['cards','table','player'])require('../../'+file);
require('../counter');
const G=globalThis.GD;

test('every prefix accounts for all physical cards, irrespective of seat or tribute',()=>{
  let seed=178;
  const r=G.deal(null,()=>((seed=seed*16807%2147483647)/2147483647));
  const deck=r.initial.flat().filter(c=>![52,53,106,107].includes(c));
  r.initial=[[52,106,...deck.slice(0,25)],[53,107,...deck.slice(25,50)],deck.slice(50,77),deck.slice(77)];
  r.last=[1,2,3,0];r.exposed=null;r.tributeCard=106;
  r.returns=[{to:1,card:G.returnOptions(r.initial[1],r.level)[0]}];
  const game=G.begin(r);
  for(;;){
    for(let seat=0;seat<4;seat++){
      const view=G.view(game,seat);
      const data=G.counterData(view);
      assert.equal(data.rs.length,16);
      assert.equal(new Set(data.rs).size,16);
      const outside=game.hands.flatMap((h,s)=>s===seat?[]:h);
      assert.deepEqual(new Set(data.unknown),new Set(outside));
      for(const r of data.rs){
        const match=c=>r?G.rank(c)===r:G.wild(c,view.level);
        assert.equal(data.left[r],outside.filter(match).length);
        for(let s=0;s<4;s++){
          const n=game.history.reduce((sum,a)=>sum+(a.seat===s&&a.move?a.move.cards.filter(match).length:0),0);
          assert.equal(data.played[s][r],n);
        }
      }
    }
    if(game.result)break;
    G.step(game,G.choose(G.view(game),'standard'),300,game.turn===0?'human':'standard');
  }
});

test('a heart-level used in a run counts once under its printed face and in the wildcard subset',()=>{
  const run=G.classify([0,1,76,3,4],11).find(x=>x.type==='straight');
  const view={level:11,seat:1,hand:[52,22],history:[{seat:3,move:null},{seat:0,move:run},{seat:1,move:null}]};
  const {left,played,recent}=G.counterData(view);
  assert.equal(recent.move,run);
  assert.equal(left[0],0);
  assert.equal(left[11],6);
  assert.equal(left[4],8);
  assert.deepEqual([played[0][11],played[0][0],played[0][4]],[1,1,0]);
  assert.equal(left[15],1);
  const details=G.counterDetails(view,3,0);
  assert.match(details.title,/上家已出.*1 张/);
  assert.match(details.html,/第 2 步.*上家.*顺子/);
  assert.match(details.html,/♥J→4/);
  assert.doesNotMatch(G.counterDetails(view,1,0).html,/第 2 步/);
  assert.equal(G.counterGrid(view,true).match(/class="count-cell/g).length,64);
  assert.equal(G.counterGrid(view,false).match(/class="count-cell/g).length,16);
  assert.doesNotMatch(G.counterGrid(view,true),/counter-cell-1-0"[^>]*count-changed/);
  assert.match(G.counterGrid(view,true),/counter-cell-3-0"[^>]*count-changed/);
  assert.equal(G.counterGrid({...view,history:null},true),'');
});

test('seat-relative details preserve duplicate faces and never include later plays',()=>{
  const pair=G.classify([8,62],2).find(x=>x.type==='pair');
  const base={level:2,seat:2,hand:[],history:[{seat:1,move:pair}]};
  const early={...base,history:[]};
  assert.equal(G.counterData(early).left[10],8);
  assert.equal(G.counterData(base).left[10],6);
  const details=G.counterDetails(base,3,10);
  assert.match(details.title,/上家已出 · 10 2 张/);
  assert.match(details.html,/第 1 步.*上家.*对子/);
  assert.doesNotMatch(G.counterDetails(early,3,10).html,/第 1 步/);
  assert.equal((details.html.match(/ct-hit/g)||[]).length,2);
});
