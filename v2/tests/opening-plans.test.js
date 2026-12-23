'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
require('../../cards');
require('../../table');
require('../opening-plans');
const G=globalThis.GD;
const byId=(a,b)=>a-b;
const types=p=>p.groups.map(m=>m.type);
function check(hand,level,plans){
  assert.ok(plans.length>0&&plans.length<=3);
  for(const p of plans){
    assert.ok(p.title&&p.why);
    assert.deepEqual(p.groups.flatMap(m=>m.cards).sort(byId),hand.slice().sort(byId));
    for(const m of p.groups)assert.ok(G.classify(m.cards,level).some(x=>
      x.type===m.type&&x.rank===m.rank&&x.suit===m.suit&&
      x.as.every((r,i)=>m.as[i]===r&&x.cards[i]===m.cards[i])));
  }
}
test('two overlapping straights vs an extra flush with two wild hearts',()=>{
  // Synthetic level Q. Both spade 7s and 8s are available, plus clubs 3–7.
  const hand=Object.freeze([27,28,29,30,31,42,4,5,6,23,59,60,46,47,9,11,65,24,37,50,77]);
  const plans=G.openingPlans(hand,12);
  check(hand,12,plans);
  const [few,more]=plans;
  assert.equal(few.groups.length,4);
  assert.equal(types(few).filter(t=>t==='straight').length,2);
  assert.equal(few.groups.find(m=>m.type==='bomb').cards.length,6);
  assert.match(few.why,/一张 7、一张 8/);
  assert.equal(more.groups.length,5);
  assert.equal(types(more).filter(t=>t==='flush').length,2);
  assert.equal(more.groups.find(m=>m.type==='bomb').cards.length,5);
  assert.match(more.why,/♥Q.*♠9、♠10.*♦5/);
  assert.deepEqual(plans,G.openingPlans(hand.slice().reverse(),12));
});
test('repeated flushes consume both physical copies, not the same five IDs twice',()=>{
  const hand=[0,1,2,3,4,54,55,56,57,58];
  const plans=G.openingPlans(hand,12);
  check(hand,12,plans);
  assert.deepEqual(types(plans[0]),['flush','flush']);
});
test('a connected run of three pairs can also be reserved for separate replies',()=>{
  const hand=[0,13,1,14,2,15,53];
  const plans=G.openingPlans(hand,7);
  check(hand,7,plans);
  assert.deepEqual(types(plans[0]),['pairs','single']);
  assert.equal(types(plans[1]).filter(t=>t==='pair').length,3);
});
test('malformed cards are rejected and one legal lead does not need a contrived alternative',()=>{
  for(const hand of [null,[],[0,0],[1,108],[0,-1],[0,'1'],Array.from({length:28},(_,i)=>i)])
    assert.deepEqual(G.openingPlans(hand,7),[]);
  assert.deepEqual(G.openingPlans([5,11],15),[]);
  assert.equal(G.openingPlans([52,106,53,107],7).length,1);
});
test('complete, legal alternatives across deterministic opening hands',()=>{
  let seed=7043;
  const draw=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/2**32);
  for(let level=2;level<=14;level++){
    const hand=G.deal(null,draw).initial[0];
    const plans=G.openingPlans(hand,level);
    check(hand,level,plans);
    assert.equal(plans[0].groups.length,G.partition(hand,level).length);
    assert.ok(plans.length>=2);
    assert.notDeepEqual(plans[0].groups.map(G.describe),plans[1].groups.map(G.describe));
  }
});
