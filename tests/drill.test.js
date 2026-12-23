'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
require('../cards.js');
require('../table.js');
require('../drill.js');
const G = globalThis.GD;
const deck = Array.from({length:108},(_,i)=>i);
const seats = [0,1,2,3];
function rng(seed) {
  return () => (seed = (Math.imul(seed,1664525)+1013904223) >>> 0) / 2**32;
}
function check(config,random) {
  const r=G.drill(config,random);
  assert.deepEqual(r.drill,config);
  assert.notEqual(r.drill,config);
  assert.equal(r.number,config.number);
  if (config.level) assert.equal(r.level,config.level);
  assert.ok(r.level>=2 && r.level<=14);
  assert.deepEqual(r.levels,[r.level,r.level]);
  assert.deepEqual(r.initial.map(h=>h.length),[27,27,27,27]);
  assert.deepEqual(r.initial.flat().sort((a,b)=>a-b),deck);
  assert.deepEqual(r.actions,[]);
  assert.deepEqual(r.returns,[]);
  const g=G.begin(r);
  assert.deepEqual(G.restore(JSON.parse(JSON.stringify(r))),g);
  if (!r.last.length) {
    assert.ok(config.tribute==='none'||config.tribute==='random');
    assert.equal(g.pending.length,0);
    assert.ok(g.hands[g.turn].includes(r.exposed));
    assert.ok(G.rank(r.exposed)<15 && !G.wild(r.exposed,r.level));
    return 'none';
  }
  assert.equal(r.exposed,null);
  const [first,second]=r.last;
  const double = second === (first+2)%4;
  if (double) assert.equal(r.last.length,2);
  else assert.deepEqual(r.last.slice().sort(),seats);
  const give = double ? seats.filter(s=>!r.last.includes(s)) : [r.last[3]];
  const take = double ? r.last : [first];
  if (config.role!=='any') {
    assert.equal(config.role,give.includes(0)?'give':take.includes(0)?'take':'other');
  }
  const kings = give.flatMap(s=>r.initial[s]).filter(c=>G.rank(c)===16).length;
  assert.equal(g.resist,kings===2);
  if (g.resist) {
    assert.ok(['resist','random'].includes(config.tribute));
    assert.equal(g.turn,first);
    assert.equal(g.pending.length,0);
    return double?'double-resist':'single-resist';
  }
  assert.ok(['random',double?'double':'single'].includes(config.tribute));
  assert.deepEqual(g.pending.map(p=>p.from).sort(),give.slice().sort());
  assert.deepEqual(g.pending.map(p=>p.to),take);
  assert.equal(g.turn,g.pending[0].from);
  return double?'double':'single';
}

test('fixed rank or randomized rank, independent number and valid exposed first card',()=>{
  const random=rng(21);
  const levels=new Set();
  for(let i=0;i<200;i++) {
    const config={level:0,tribute:'none',role:'any',number:i+1};
    assert.equal(check(config,random),'none');
    const r=G.drill(config,random);
    levels.add(r.level);
    assert.equal(r.drill.level,0);
  }
  assert.equal(levels.size,13);
});

test('all fixed tribute roles match the previous ranking and never accidentally resist',()=>{
  const random=rng(22);
  for (const tribute of ['single','double']) {
    for (const role of ['any','give','take','other']) {
      if (role==='other' && tribute==='double') continue;
      for (let level=2;level<=14;level++) {
        const config={level,tribute,role,number:3};
        assert.equal(check(config,random),tribute);
        assert.equal(check(config,()=>0),tribute);
      }
    }
  }
});

test('forced resistance admits both a single payer and a pair of payers, even with constant randomness',()=>{
  const random=rng(23);
  for (const role of ['any','give','take']) {
    const config={level:14,tribute:'resist',role,number:1};
    const kinds=new Set();
    for(let i=0;i<100;i++) kinds.add(check(config,random));
    assert.deepEqual(kinds,new Set(['double-resist','single-resist']));
    check(config,()=>0);
    check(config,()=>0.999);
  }
});

test('random deals include all natural scenarios and each possible partner finish',()=>{
  const random=rng(24), kinds=new Set(), positions=new Set();
  const config={level:0,tribute:'random',role:'any',number:2};
  for(let i=0;i<400;i++) {
    kinds.add(check(config,random));
    const r=G.drill(config,random);
    if (r.last.length) positions.add(r.last.indexOf((r.last[0]+2)%4)+1);
  }
  assert.deepEqual(kinds,new Set(['none','single','double','single-resist','double-resist']));
  assert.deepEqual(positions,new Set([2,3,4]));
});

test('exchange, play, replay, and redeal retain the distinction between requested and actual conditions',()=>{
  const config={level:0,tribute:'double',role:'take',number:6};
  const random=rng(25);
  const r=G.drill(config,random);
  const before=G.begin(r);
  for (const x of before.pending) {
    r.returns.push({to:x.to,card:G.returnOptions(before.hands[x.to],r.level)[0]});
  }
  const g=G.begin(r);
  assert.equal(g.pending.length,0);
  assert.deepEqual(g.hands.flat().sort((a,b)=>a-b),deck);
  G.step(g,G.moves(g.hands[g.turn],r.level)[0]);
  assert.deepEqual(G.restore(JSON.parse(JSON.stringify(r))),g);
  const next=G.drill({...r.drill,number:r.number+1},random);
  assert.notDeepEqual(next.initial,r.initial);
  assert.equal(next.drill.level,0);
  assert.equal(next.number,7);
  assert.ok(G.begin(next).pending.some(x=>x.to===0));
  assert.deepEqual(r.drill,config);
  assert.equal(r.actions.length,1);
});

function rankExercise(t,hand,level=7){
  const act=op=>assert.ok(G.practiceAction('p-'+op),op);
  act('mode-min');
  act('size-10');
  act('level-'+level);
  const stack=deck.slice();
  let next=0;
  t.mock.method(Math,'random',()=>{
    const idx=stack.indexOf(hand[next++]);
    assert.ok(idx>=0);
    const draw=(idx+.5)/stack.length;
    stack.splice(idx,1);
    return draw;
  });
  act('next');
  return act;
}

test('rank completion groups the joker, four queens and two nines in one click and undoes the batch',t=>{
  const act=rankExercise(t,[53,10,23,36,49,7,20,1,14,27]);
  for(const c of [1,14,27])act('card-'+c);
  act('add');
  act('sort');
  const before=G.practicePage();
  act('ranks');
  const result=G.practicePage().split('最少手数示例')[0];
  assert.match(result,/你的方案 4 手/);
  assert.match(result,/三张 · 3[^]*单张 · 大王[^]*4 炸 · Q[^]*对子 · 9/);
  act('undo');
  assert.equal(G.practicePage(),before);
  act('ranks');act('back-2');
  assert.equal(G.practicePage().match(/data-action="p-card-/g).length,4);
});
test('rank completion keeps printed hearts at level, separates big and small jokers, and supports eight-card bombs',t=>{
  const act=rankExercise(t,[53,52,5,18,31,44,59,72,85,98]);
  act('ranks');
  const result=G.practicePage().split('最少手数示例')[0];
  assert.match(result,/单张 · 大王[^]*单张 · 小王[^]*8 炸 · 7/);
  act('undo');
  assert.equal(G.practicePage().match(/data-action="p-card-/g).length,10);
});
