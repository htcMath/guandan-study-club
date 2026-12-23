'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
require('../cards.js');
require('../table.js');
const G = globalThis.GD;
const id = (suit,rank) => 13*suit+rank-2;
const both = (suit,rank) => [id(suit,rank),id(suit,rank)+54];

// Any access to a private hand or to the full record fails the test.
function position(level,hand=[],history=[]) {
  const hands=[hand];
  for(let s=1;s<4;s++) Object.defineProperty(hands,s,{get(){assert.fail('private hand')}});
  return {level,hands,history,get record(){assert.fail('full record')}};
}

test('physical cards come only from my hand and played IDs, ignoring jokers, passes and wildcard declarations',()=>{
  const [ace1,ace2]=both(0,14), [heart7]=both(1,7);
  const g=position(7,[ace1,52,107],[
    {seat:3,move:{cards:[ace2],as:[14]}},
    {seat:0,move:null},
    {seat:1,move:{cards:[heart7,id(2,10)],as:[10,10]}},
    {seat:2,move:{cards:[53,106],as:[16,15]}}
  ]);
  const {counts,wilds}=G.flushCounter(g);
  assert.equal(counts.length,4);
  for(let s=0;s<4;s++) for(let r=2;r<=14;r++){
    const expected=s===0&&r===14?0:(s===1&&r===7)||(s===2&&r===10)?1:2;
    assert.equal(counts[s][r],expected);
  }
  assert.equal(wilds,1);
  assert.equal(G.flushQuestion(g).answer,1);
});

test('40 ordered runs and questions include both ace endpoints, with no wrapping',()=>{
  const g=position(14);
  const {runs,wilds}=G.flushCounter(g);
  assert.equal(wilds,2);
  assert.equal(runs.length,40);
  const order=[14,2,3,4,5,6,7,8,9,10,11,12,13,14];
  const prompts=new Set();
  runs.forEach((run,i)=>{
    const suit=Math.floor(i/10), ranks=order.slice(i%10,i%10+5);
    const need=suit===1&&ranks.includes(14)?1:0;
    assert.deepEqual(run,{suit,ranks,need,missing:[],possible:true});
    const q=G.flushQuestion(g,i);
    assert.equal(q.kind,'同花顺');
    assert.equal(q.max,1);
    assert.equal(q.answer,1);
    assert.ok(q.text.includes(ranks.map(r=>'♠♥♣♦'[suit]+G.face(r)).join(' ')));
    prompts.add(q.text);
    assert.deepEqual(G.flushQuestion(g,i+40),q);
  });
  assert.equal(prompts.size,40);
});

test('two wildcards can cover two different gaps but never three, regardless of duplicate cards',()=>{
  const gaps=[...both(0,14),...both(0,3)];
  const g=position(7,gaps);
  const run=G.flushCounter(g).runs[0];
  assert.deepEqual(run.missing,[14,3]);
  assert.equal(run.need,2);
  assert.equal(run.possible,true);
  assert.equal(G.flushQuestion(g).answer,1);
  const blocked=position(7,[...gaps,...both(0,2)]);
  assert.equal(G.flushCounter(blocked).runs[0].need,3);
  const q=G.flushQuestion(blocked);
  assert.equal(q.answer,0);
  assert.match(q.note,/♠A、♠2、♠3/);
  assert.match(q.note,/2 张逢人配/);
});

test('a heart-level slot consumes exactly one wildcard, including when that face is missing',()=>{
  // Hearts 3–7, missing both copies of the four.
  const missing=both(1,4), hearts=both(1,7);
  for(let wilds=0;wilds<=2;wilds++) {
    const g=position(7,[...missing,...hearts.slice(wilds)]);
    const out=G.flushCounter(g);
    assert.equal(out.wilds,wilds);
    assert.equal(out.counts[1][7],wilds);
    assert.deepEqual(out.runs[12],{suit:1,ranks:[3,4,5,6,7],
      missing:wilds?[4]:[4,7],need:2,possible:wilds===2});
    const q=G.flushQuestion(g,12);
    assert.equal(q.answer,Number(wilds===2));
    assert.match(q.note,/缺 ♥4/);
    assert.match(q.note,/♥7 这个位置/);
    assert.match(q.note,/需要 2 张配/);
    // In hearts 2–6 the same wildcard is free to fill the missing four.
    assert.equal(out.runs[11].need,1);
    assert.equal(out.runs[11].possible,wilds>=1);
  }
});

test('aggregate possibilities match the move generator for all levels and all numbers of wildcards',()=>{
  const deck=Array.from({length:108},(_,i)=>i);
  for(let level=2;level<=14;level++) for(let n=0;n<=2;n++){
    const outside=deck.filter(c=>c<52 && !G.wild(c,level) && (c+level)%5>1)
      .concat(both(1,level).slice(0,n));
    const known=deck.filter(c=>!outside.includes(c));
    const g=position(level,known.slice(0,12),known.slice(12).map(c=>({move:{cards:[c]}})));
    const legal=G.moves(outside,level).filter(m=>m.type==='flush');
    for(const run of G.flushCounter(g).runs){
      const matches=legal.filter(m=>m.suit===run.suit && m.rank===run.ranks[4]);
      assert.equal(run.possible,matches.length>0);
      if(matches.length) assert.equal(run.need,Math.min(...matches.map(m=>m.cards.filter(c=>G.wild(c,level)).length)));
    }
  }
});
