'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
for(const file of ['cards','table','player'])require('../../'+file);
require('../structure');
const G=globalThis.GD;

function position(cards) {
  return {level:11,levels:[11,2],initial:[cards,[12],[38],[51]],exposed:cards[0],
    last:[],returns:[],actions:[]};
}
function lead(g,cards,actor='human',type) {
  const move=G.classify(cards,g.level).find(m=>!type||m.type===type);
  assert.ok(move);
  G.step(g,move,0,actor);
  return move;
}

test('actual groups preserve wildcard declarations, physical copies, skips and global indices',()=>{
  const r=position([0,1,22,3,4,54,55,76,57,58]),g=G.begin(r);
  const first=lead(g,[0,1,76,3,4],'human','straight');
  for(let i=0;i<3;i++)G.step(g,null);
  const s=G.reviewStructure(r);
  assert.equal(s.start,2);
  assert.deepEqual(s.played,[{at:0,move:first,before:2,after:1,cost:0,auto:false}]);
  assert.deepEqual(s.left,[22,54,55,57,58]);
  assert.deepEqual(new Set(s.remaining[0].cards),new Set(s.left));
  const second=lead(g,[54,55,22,57,58],'auto-danks','flush');
  const done=G.reviewStructure(r);
  assert.deepEqual(done.played[1],{at:4,move:second,before:1,after:0,cost:0,auto:true});
  assert.deepEqual([done.end,done.extra,done.remaining,done.left],[0,0,[],[]]);
});

test('same-length edits invalidate cached structure and a broken run can cost multiple leads',()=>{
  const r=position([0,1,2,3,4]),g=G.begin(r);
  lead(g,[2]);
  const s=G.reviewStructure(r);
  assert.equal(s.extra,4);
  assert.deepEqual([s.start,s.end,s.played[0].cost],[1,4,4]);
  assert.equal(G.reviewStructure(r),s);
  r.actions[0].move=G.classify([3],r.level)[0];
  assert.deepEqual(G.reviewStructure(r).left,[0,1,2,4]);
  r.actions.push(r.actions[0]);
  assert.throws(()=>G.reviewStructure(r),/出牌与手牌不符/);
});

test('all four perspectives start after the chosen tribute and return, and account for every card',()=>{
  let seed=178;
  const r=G.deal(null,()=>((seed=seed*16807%2147483647)/2147483647));
  // Make the two small jokers seat zero’s joint maximum. Pay the second copy.
  const deck=r.initial.flat().filter(c=>![52,53,106,107].includes(c));
  r.initial=[[52,106,...deck.slice(0,25)],[53,107,...deck.slice(25,50)],deck.slice(50,77),deck.slice(77)];
  r.last=[1,2,3,0];r.exposed=null;r.tributeCard=106;
  assert.equal(G.reviewStructure(r).start,null);
  const back=G.returnOptions(r.initial[1],r.level)[0];
  r.returns=[{to:1,card:back}];
  const g=G.begin(r),initial=g.hands.map(h=>h.slice());
  assert.ok(initial[0].includes(52)&&initial[0].includes(back)&&initial[1].includes(106));
  while(!g.result)G.step(g,G.choose(G.view(g),'standard'),300,g.turn===0?'human':'standard');
  for(let seat=0;seat<4;seat++){
    const view=G.rotateRecord(r,seat),snapshot=JSON.stringify(view);
    const s=G.reviewStructure(view);
    assert.equal(JSON.stringify(view),snapshot);
    assert.deepEqual(s.played.map(p=>p.at),r.actions.flatMap((a,at)=>a.seat===seat&&a.move?[at]:[]));
    assert.deepEqual(s.left,g.hands[seat]);
    assert.equal(s.start,G.partition(initial[seat],r.level).length);
    assert.equal(s.end,G.partition(s.left,r.level).length);
    assert.equal(s.extra,s.played.reduce((n,p)=>n+p.cost,0));
    const ids=s.played.flatMap(p=>p.move.cards).concat(s.remaining.flatMap(m=>m.cards));
    assert.equal(ids.length,27);
    assert.deepEqual(new Set(ids),new Set(initial[seat]));
  }
});

test('a solver limit leaves costs unknown without losing plays, residual cards or later exact totals',()=>{
  const r=position([0,1,2,3,4]),g=G.begin(r),partition=G.partition;
  try{
    G.partition=(ids,level)=>ids.length===4?null:partition(ids,level);
    lead(g,[0]);
    const s=G.reviewStructure(r);
    assert.deepEqual([s.end,s.extra,s.played[0].cost],[null,null,null]);
    assert.deepEqual(s.left,[1,2,3,4]);
    assert.deepEqual(s.remaining,[]);
    for(let i=0;i<3;i++)G.step(g,null);
    lead(g,[1]);
    const next=G.reviewStructure(r);
    assert.equal(next.played[1].before,null);
    assert.equal(next.played[1].cost,null);
    assert.equal(next.end,3);
    assert.equal(next.extra,4);
  }finally{G.partition=partition}
});
