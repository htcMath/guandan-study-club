'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
require('../cards.js');
require('../table.js');
require('../player.js');
require('../compare.js');
const G = globalThis.GD;

function single() {
  return {level:7,levels:[3,7],last:[1,2,3,0],exposed:null,
    initial:[[31,18,5,44,12],[0,1],[2,3],[4,6]],returns:[{to:1,card:0}],actions:[]};
}

test('tribute options preserve both physical copies and order, promote the level and exclude wildcards',()=>{
  const hand=Object.freeze([31,18,5,44,12,59,72]);
  assert.deepEqual(G.tributeOptions(hand,7),[31,5,44,59]);
  assert.deepEqual(G.tributeOptions([...hand,106,52],7),[106,52]);
  assert.deepEqual(G.tributeOptions([52,...hand,107],7),[107]);
  assert.deepEqual(G.tributeOptions([18,72],7),[]);
  assert.deepEqual(G.tributeOptions([25,38,12,79],14),[38,12]);
});

test('without an explicit choice old records use the first maximum, even when another suit is available',()=>{
  const r=single();
  const original=structuredClone(r);
  const g=G.begin(r);
  assert.deepEqual(g.exchanges,[{from:0,to:1,card:31,back:0}]);
  assert.deepEqual(G.begin({...r,tributeCard:31}).hands,g.hands);
  assert.deepEqual(G.restore(r).hands,g.hands);
  assert.deepEqual(r,original);
});

test('the chosen physical card survives returns, play, JSON replay, public projections and branches',()=>{
  const r={...single(),tributeCard:5};
  const g=G.begin(r);
  assert.deepEqual(g.exchanges,[{from:0,to:1,card:5,back:0}]);
  assert.equal(g.first,0);
  assert.deepEqual(g.hands,[[31,18,0,44,12],[5,1],[2,3],[4,6]]);
  for(let s=0;s<4;s++) assert.deepEqual(G.view(g,s).exchanges,g.exchanges);
  G.step(g,G.classify([0],7)[0]);
  G.step(g,G.classify([5],7)[0]);
  const restored=G.restore(JSON.parse(JSON.stringify(r)));
  assert.deepEqual(restored.hands,g.hands);
  assert.deepEqual(restored.exchanges,g.exchanges);
  const branch=G.branch(r,1);
  assert.equal(branch.record.tributeCard,5);
  assert.deepEqual(branch.hands[1],[5,1]);
  assert.equal(r.actions.length,2);
});

test('card ID zero is a valid override and the unselected identical copy stays in the hand',()=>{
  const r={...single(),level:2,tributeCard:0,initial:[[54,0,13],[1,2],[3],[4]],returns:[{to:1,card:1}]};
  const g=G.begin(r);
  assert.deepEqual(g.exchanges,[{from:0,to:1,card:0,back:1}]);
  assert.deepEqual(g.hands[0],[54,1,13]);
});

test('equal double tribute preserves the clockwise tie break for either position of the human',()=>{
  const hands=[[31,5],[1],[59,44],[3]];
  for(const top of [1,3]) {
    const last=[top,(top+2)%4];
    const initial=G.tribute(hands,7,last);
    const selected=G.tribute(hands,7,last,5);
    assert.deepEqual(selected.pairs,initial.pairs.map(p=>p.from===0?{...p,card:5}:p));
    assert.equal(selected.pairs[0].from,(top+1)%4);
    assert.equal(selected.pairs[0].to,top);
    const g=G.begin({initial:hands,last,level:7,tributeCard:5,returns:[]});
    assert.equal(g.first,(top+1)%4);
    assert.deepEqual(g.pending,selected.pairs);
  }
  const otherHigher=[[31,5],[1],[59,52],[3]];
  assert.deepEqual(G.tribute(otherHigher,7,[3,1],5).pairs,
    [{from:2,to:3,card:52},{from:0,to:1,card:5}]);
});

test('reject invalid choices, including lower, wild, foreign, non-integer and out-of-range cards',()=>{
  const r=single();
  for(const tributeCard of [12,18,1,59,null,'5',false,5.1,NaN,-1,108]){
    assert.throws(()=>G.tribute(r.initial,7,r.last,tributeCard),RangeError);
    assert.throws(()=>G.begin({...r,tributeCard}),RangeError);
  }
  assert.throws(()=>G.begin({...r,tributeCard:undefined}),RangeError);
});

test('reject a tribute choice in no-tribute, other payer, single resist and split resist deals',()=>{
  const hands=single().initial;
  for(const [last,initial,tributeCard] of [
    [[],hands,31], [[0,1,2,3],hands,6], [[0,2],hands,31], [[0,2],hands,6],
    [[1,2,3,0],[[53,107],[1],[2],[3]],53], [[3,1],[[107],[1],[53],[3]],107]
  ]){
    assert.throws(()=>G.tribute(initial,7,last,tributeCard),RangeError);
    assert.throws(()=>G.begin({...single(),last,initial,tributeCard}),RangeError);
  }
});

test('simulation accepts the actual tribute and an equally strong card retained in the payer hand',async()=>{
  const deck=Array.from({length:108},(_,i)=>i);
  [deck[26],deck[31]]=[deck[31],deck[26]];
  const initial=[0,1,2,3].map(s=>deck.slice(s*27,s*27+27));
  const g=G.begin({...single(),initial,tributeCard:31,returns:[{to:1,card:26}]});
  const view=G.view(g,0);
  assert.equal(view.exchanges[0].card,31);
  const lines=[5,26].map(c=>G.classify([c],7)[0]);
  assert.equal((await G.compareLines(view,lines,{hands:g.hands})).samples,1);
  assert.equal((await G.compareLines(view,lines,{samples:1})).samples,1);
  const wrong=G.begin({...single(),initial,returns:[{to:1,card:26}]});
  assert.equal((await G.compareLines(view,lines,{hands:wrong.hands})).samples,0);
});
