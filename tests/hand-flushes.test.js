'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
require('../cards');
const G=globalThis.GD;
const suited=(s,...ranks)=>ranks.map(r=>13*s+r-2);
const w=18; // ♥7
const key=m=>[m.suit,m.rank].join('/');
const same=(a,b)=>a.type===b.type && key(a)===key(b) &&
  a.cards.every(c=>b.cards.includes(c)) && a.as.every((r,i)=>r===b.as[i]);
function verify(hand,level=7){
  const original=hand.slice(), options=G.handFlushes(hand,level), plan=G.maxFlushes(hand,level);
  const used=plan.flatMap(m=>m.cards);
  assert.equal(used.length,new Set(used).size);
  for(const m of options.concat(plan)){
    assert.ok(m.cards.every(c=>hand.includes(c)));
    assert.ok(G.classify(m.cards,level).some(x=>same(m,x)));
    assert.ok(m.cards.every((c,i)=>G.wild(c,level)||(G.suit(c)===m.suit&&G.rank(c)===m.as[i])));
  }
  const legal=G.moves(hand,level).filter(m=>m.type==='flush');
  assert.deepEqual(options.map(key).sort(),Array.from(new Set(legal.map(key))).sort());
  const hearts=m=>m.cards.filter(c=>G.wild(c,level)).length;
  assert.deepEqual(options.map(hearts),options.map(hearts).sort());
  for(const m of options)assert.equal(hearts(m),Math.min(...legal.filter(x=>key(m)===key(x)).map(hearts)));
  assert.deepEqual(original,hand);
  return {options,plan};
}

test('two overlapping previews may only make one flush, duplicate packs can make two',()=>{
  const six=suited(0,3,4,5,6,7,8), five=six.slice(0,5);
  assert.deepEqual(verify(six).options.map(key),['0/7','0/8']);
  assert.equal(verify(six).plan.length,1);
  const {options,plan}=verify(five.concat(five.map(c=>c+54)));
  assert.equal(options.length,1);
  assert.equal(plan.length,2);
});
test('ace may be low or high, never in the middle, and jokers cannot fill a gap',()=>{
  assert.deepEqual(verify([...suited(0,14,2,3,4,5),...suited(2,10,11,12,13,14)]).options.map(key),['0/5','2/14']);
  assert.deepEqual(verify([...suited(0,12,13,14,2,3),52,53]).options,[]);
  assert.deepEqual(verify([]).plan,[]);
});
test('preview alternative declarations using the same five cards and avoid redundant hearts',()=>{
  const hand=suited(0,3,4,5,6);
  assert.deepEqual(verify([...hand,w]).options.map(key),['0/6','0/7']);
  const opts=verify([...hand,w,...suited(0,7)]).options;
  assert.deepEqual(opts.map(key),['0/7','0/6','0/8']);
  assert.ok(!opts[0].cards.includes(w));
  assert.deepEqual(verify([...suited(1,3,5,6),w,w+54]).options.map(key),['1/6','1/7']);
  assert.equal(verify([...suited(1,3,5,6),w,52]).options.length,0);
});
test('a greedy natural run can block two flushes, one wild heart cannot cover two holes',()=>{
  // There is one ace, shared by A2345 and 10JQKA.
  const loose=[...suited(0,14,2,3,4,5,6,10,11,12,13)];
  assert.deepEqual(verify(loose).plan.map(key),['0/6','0/14']);
  const gaps=[...suited(0,2,3,5,6),...suited(2,2,3,5,6)];
  assert.equal(verify([...gaps,w]).plan.length,1);
  assert.equal(verify([...gaps,w,w+54]).plan.length,2);
  const doubled=suited(3,2,3,4,5,6);
  assert.equal(verify([...doubled,...doubled.slice(1).map(c=>c+54),w]).plan.length,2);
});
test('seeded 27-card hands agree with exhaustive legal flush search',()=>{
  let seed=79;
  const random=n=>Math.floor((seed=seed*16807%2147483647)/2147483647*n);
  const brute=(left,level)=>{
    const seen=new Set();
    let best=0;
    for(const m of G.moves(left,level)){
      if(m.type!=='flush')continue;
      const ids=m.cards.slice().sort().join(',');
      if(seen.has(ids))continue;
      seen.add(ids);
      best=Math.max(best,1+brute(left.filter(c=>!m.cards.includes(c)),level));
    }
    return best;
  };
  for(let t=0;t<70;t++){
    const deck=Array.from({length:108},(_,i)=>i);
    const level=random(13)+2, hand=Array.from({length:27},()=>deck.splice(random(deck.length),1)[0]);
    assert.equal(verify(hand,level).plan.length,brute(hand,level));
  }
});
