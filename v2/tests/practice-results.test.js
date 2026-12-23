'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
require('../../cards.js');
require('../../player.js');
const G=globalThis.GD;
const act=op=>assert.equal(G.practiceAction('p-'+op),true,op);
const add=ids=>{for(const id of ids)act('card-'+id);act('add')};
const picks=()=>G.practiceResults().map(r=>[r.dim,r.key,r.n,r.d]);
function load(storage={}){
  delete require.cache[require.resolve('../../drill.js')];
  require('../../drill.js');
  G.practiceStore({
    read:(key,def)=>structuredClone(storage[key]??def),
    put:(key,data)=>{
      if(storage.full)return false;
      storage[key]=structuredClone(data);
      return true;
    },
    desktopSaved:(key,ok)=>storage.ok=ok
  });
  return storage;
}
function min(t){
  t.mock.method(Math,'random',()=>0);
  act('size-10');act('level-7');
  // The first ten spades can leave in two hands.
  return ()=>{add([0,1,2,3,4]);add([5,6,7,8,9])};
}

test('only a first independent layout counts, including the same-rank shortcut',t=>{
  const storage=load(), finish=min(t);
  act('reveal');act('reset');finish();
  assert.deepEqual(picks(),[]);
  act('next');act('ranks');
  assert.deepEqual(picks(),[['shape','min',0,1]]);
  act('undo');finish();
  act('reset');finish();
  assert.equal(G.practiceResults().length,1);
  act('next');finish();
  assert.deepEqual(picks(),[['shape','min',1,1],['shape','min',0,1]]);
  const records=G.practiceResults();
  assert.notEqual(records[0].id,records[1].id);
  assert.equal(storage.ok,true);
  assert.equal(storage['practiceResults.v1'][0].length,4);
  load(storage);
  assert.deepEqual(G.practiceResults(),records);
  G.practiceResults()[0].n=0;
  assert.deepEqual(G.practiceResults(),records);
});

test('submitting flushes counts once even when changing modes and editing after grading',t=>{
  load();
  t.mock.method(Math,'random',()=>0);
  act('mode-flush');act('level-7');act('kind-random');
  const runs=G.maxFlushes(Array.from({length:27},(_,i)=>i),7);
  assert.ok(runs.length>0);
  act('card-0');
  assert.equal(G.practiceAction('p-reveal'),false);
  act('clear');
  for(const move of runs)add(move.cards);
  assert.deepEqual(picks(),[]);
  act('reveal');act('mode-min');act('mode-flush');
  act('reset');act('reveal');
  assert.deepEqual(picks(),[['shape','flush',1,1]]);
  act('next');act('reveal');act('reveal');act('reveal');
  assert.deepEqual(picks(),[['shape','flush',0,1],['shape','flush',1,1]]);
});

test('zero flushes is a valid first answer in the random exercise',t=>{
  load();
  act('mode-flush');act('level-7');
  const fixed=[0,1,2,3].flatMap(s=>[2,5,8,11].flatMap(r=>[13*s+r-2,13*s+r-2+54]));
  const deck=Array.from({length:108},(_,i)=>i);
  t.mock.method(Math,'random',()=>{
    const slot=deck.indexOf(fixed.shift());
    assert.ok(slot>=0);
    const ratio=(slot+.5)/deck.length;
    deck.splice(slot,1);
    return ratio;
  });
  act('kind-random');act('reveal');
  assert.deepEqual(picks(),[['shape','flush',1,1]]);
});

test('subjective strength never affects the objective flush-count estimate',t=>{
  load();
  t.mock.method(Math,'random',()=>0);
  act('mode-strength');act('level-7');
  assert.equal(G.practiceAction('p-reveal'),false);
  const n=G.maxFlushes(Array.from({length:27},(_,i)=>i),7).length;
  act('estimate-'+n);act('score-0');act('reveal');act('sort');
  assert.equal(G.practiceAction('p-reveal'),false);
  act('next');act('score-100');act('estimate-'+n);act('reveal');
  act('next');act('estimate-'+(n?0:1));act('reveal');
  assert.deepEqual(picks(),[['shape','estimate',0,1],['shape','estimate',1,1],['shape','estimate',1,1]]);
});

test('malformed entries do not count and a failed write can be retried without duplication',t=>{
  const storage=load({'practiceResults.v1':[null,['p-bad',1,'min',2],['p-fake',1,'constructor',1]],full:true});
  const finish=min(t);finish();
  assert.equal(storage.ok,false);
  assert.deepEqual(picks(),[['shape','min',1,1]]);
  assert.match(G.practicePage(),/暂存/);
  storage.full=false;act('next');act('ranks');
  assert.equal(storage.ok,true);
  load(storage);
  assert.deepEqual(picks(),[['shape','min',0,1],['shape','min',1,1]]);
});
