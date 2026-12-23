'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
require('../cards.js');
const G = globalThis.GD;

function resetModule() {
  delete require.cache[require.resolve('../drill.js')];
  require('../drill.js');
}
const render=()=>G.practicePage();
const act=name=>assert.equal(G.practiceAction('p-'+name),true,name);
const pick=ids=>ids.forEach(id=>act('card-'+id));
const cards=()=>[...render().matchAll(/data-action="p-card-(\d+)"/g)].map(x=>Number(x[1]));
function makeRandom(t,seed) {
  return t.mock.method(Math,'random',()=>{
    seed=(Math.imul(seed,1664525)+1013904223)>>>0;
    return seed/2**32;
  });
}

// Padding from three other suits cannot make a run, even with one heart.
// Specify random draws instead of adding a test-only hook to the UI.
function realOpening(t,spades) {
  resetModule();
  const rng=makeRandom(t,98);
  act('mode-flush');
  act('level-7');
  const fillers=[1,2,3].flatMap(s=>[2,5,8,11].flatMap(r=>[13*s+r-2,13*s+r-2+54]));
  const hand=[...spades,...fillers,52,53,106,107].slice(0,27);
  const deck=Array.from({length:108},(_,i)=>i);
  let index=0;
  rng.mock.mockImplementation(()=>{
    const slot=deck.indexOf(hand[index++]);
    assert.notEqual(slot,-1);
    const value=(slot+0.5)/deck.length;
    deck.splice(slot,1);
    return value;
  });
  act('kind-random');
  assert.equal(index,27);
  assert.deepEqual(new Set(cards()),new Set(hand));
}

test('default and multi-flush drills guarantee disjoint runs at every level with bounded draws',t=>{
  resetModule();
  const rng=makeRandom(t,2026);
  act('mode-flush');
  assert.match(render(),/data-action="p-kind-one"[^>]*aria-pressed="true"/);
  for(const kind of ['one','multi']) {
    act('kind-'+kind);
    for(let level=2;level<=14;level++) {
      const start=rng.mock.callCount();
      act('level-'+level);
      const ids=cards();
      assert.equal(new Set(ids).size,27);
      assert.equal(ids.length,27);
      assert.ok(rng.mock.callCount()-start<50);
      const runs=G.maxFlushes(ids,level);
      assert.ok(runs.length>=(kind==='one'?1:2));
      assert.doesNotMatch(render(),/所有单独选法|最多副数示例|data-id=|<script/);
      for(const m of runs){
        pick(m.cards);
        act('add');
      }
      assert.equal(cards().length,27-5*runs.length);
      act('reveal');
      assert.match(render(),/已达到最多副数/);
      assert.ok(render().includes('你摆了 '+runs.length+' 副'));
      act('reset');
      assert.deepEqual(cards(),ids);
    }
  }
  for(const value of [0,0.5,0.999]){
    rng.mock.mockImplementation(()=>value);
    const before=rng.mock.callCount();
    act('next');
    assert.ok(rng.mock.callCount()-before<50);
    assert.ok(G.maxFlushes(cards(),14).length>=2);
  }
});

test('an unconditioned opening may have zero runs, and a zero answer is valid',t=>{
  realOpening(t,[]);
  assert.equal(G.handFlushes(cards(),7).length,0);
  pick([52,53,106,13,16]);
  assert.match(render(),/不能组成同花顺/);
  assert.equal(G.practiceAction('p-add'),false);
  assert.equal(G.practiceAction('p-reveal'),false);
  assert.equal(G.practiceAction('p-card-19'),false);
  act('clear');
  act('reveal');
  assert.match(render(),/判断正确，没有同花顺/);
  assert.match(render(),/单独看有 0 种选法/);
});

test('switching a wildcard interpretation changes its declaration, not the cards consumed',t=>{
  const ids=[1,2,3,4,18];
  realOpening(t,ids);
  pick(ids);
  assert.match(render(),/切换解释 1\/2/);
  assert.match(render(),/♥7 作 ♠2/);
  act('cycle');
  assert.match(render(),/♥7 作 ♠7/);
  act('add');
  assert.equal(cards().length,22);
  assert.ok(!cards().some(id=>ids.includes(id)));
  assert.equal(G.practiceAction('p-card-18'),false);
  act('reveal');
  assert.match(render(),/最多同时摆 <strong>1 副/);
  assert.match(render(),/单独看有 2 种选法/);
  assert.match(render(),/♥7 作 ♠2/);
  assert.match(render(),/♥7 作 ♠7/);
  act('undo');
  assert.equal(cards().length,27);
  assert.doesNotMatch(render(),/所有单独选法/);
});

test('two copies of one interval can be played twice but appear once in the catalogue',t=>{
  const first=[0,1,2,3,4], second=first.map(c=>c+54);
  realOpening(t,[...first,...second]);
  pick(first);
  act('add');
  act('reveal');
  assert.match(render(),/还能多摆 1 副/);
  assert.match(render(),/单独看有 1 种选法/);
  act('reveal');
  pick(second);
  act('add');
  act('reveal');
  assert.match(render(),/已达到最多副数/);
  assert.match(render(),/你摆了 2 副/);
  act('back-0');
  assert.ok(first.every(id=>cards().includes(id)));
  assert.ok(!second.some(id=>cards().includes(id)));
});

test('overlapping runs are separate choices and cannot share a physical card',t=>{
  realOpening(t,[0,1,2,3,4,5]);
  pick([0,1,2,3,4]);
  act('add');
  assert.equal(G.practiceAction('p-card-1'),false);
  act('reveal');
  assert.match(render(),/单独看有 2 种选法/);
  assert.match(render(),/最多同时摆 <strong>1 副/);
});

test('switching exercises preserves both hands, sorting, selections and previously formed groups',t=>{
  resetModule();
  makeRandom(t,200);
  act('size-10');
  const mine=cards();
  pick([mine[0]]);
  act('add');
  pick([mine[1]]);
  const normal=render();
  act('mode-flush');
  act('level-8');
  const unsorted=cards();
  act('sort');
  assert.deepEqual(new Set(cards()),new Set(unsorted));
  pick(G.maxFlushes(unsorted,8)[0].cards);
  act('add');
  const exercise=render();
  act('mode-min');
  assert.equal(render(),normal);
  act('mode-flush');
  assert.equal(render(),exercise);
  act('next');
  assert.equal(cards().length,27);
  assert.notDeepEqual(new Set(cards()),new Set(unsorted));
});
