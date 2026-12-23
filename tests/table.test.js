'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
require('../cards.js');
require('../table.js');
const G = globalThis.GD;
const deck = Array.from({length:108},(_,i) => i);
function rng(seed) {
  return () => (seed = (Math.imul(seed,1664525)+1013904223) >>> 0) / 2**32;
}
// Small hands specify the exact seats of a late-game position. Tests for
// card counting and replay below use complete 108-card deals instead.
function fixture(hands,last = [],returns = []) {
  return {...G.deal(null,rng(1)),initial:hands,last,returns,level:7,levels:[7,4],
    exposed:last.length ? null : hands[0][0]};
}
function play(g, id) {
  return G.step(g,id == null ? null : G.classify([id],g.level)[0],125,'test');
}
function assertDeck(g) {
  const used = g.history.flatMap(a=>a.move?.cards || []);
  assert.deepEqual(g.hands.flat().concat(used).sort((a,b)=>a-b),deck);
}

test('a fresh deal has 27 cards per seat and exposes a non-joker, non-wild first card', () => {
  const random = rng(191);
  for (let i=0; i<48; i++) {
    const r=G.deal(null,random), g=G.begin(r);
    assertDeck(g);
    assert.deepEqual(g.hands.map(h=>h.length),[27,27,27,27]);
    assert.deepEqual(g.levels,[2,2]);
    assert.equal(g.level,2);
    assert.ok(G.rank(r.exposed)<15 && !G.wild(r.exposed,g.level));
    assert.ok(g.hands[g.turn].includes(r.exposed));
    assert.deepEqual(g.exchanges,[]);
    assert.equal(g.trick,1);
    assert.equal(g.first,g.turn);
  }
});

test('single tribute excludes the heart, promotes the level above A, and waits for a valid return', () => {
  const r=fixture([[0,8,11],[2,3],[1,4],[18,12,5,9]],[0,1,2,3]);
  const initial=structuredClone(r.initial);
  const before=G.begin(r);
  assert.deepEqual(before.pending,[{from:3,to:0,card:5}]);
  assert.throws(()=>play(before,12));
  assert.deepEqual(G.returnOptions(r.initial[0],7),[0,8]);
  assert.deepEqual(G.returnOptions([10,23,11,12,52,53],7),[10,23]);
  assert.equal(G.begin({...r,returns:[{to:0,card:11}]}).pending.length,1);
  r.returns.push({to:0,card:0});
  const g=G.begin(r);
  assert.equal(g.pending.length,0);
  assert.deepEqual(g.exchanges,[{from:3,to:0,card:5,back:0}]);
  assert.deepEqual(g.hands,[[5,8,11],[2,3],[1,4],[18,12,0,9]]);
  assert.deepEqual(r.initial,initial);
  assert.equal(g.turn,3);
  assert.deepEqual(G.restore(structuredClone(r)).hands,g.hands);
});

test('double tribute gives the highest to first place, with the correct first lead and two returns', () => {
  const r=fixture([[1,8],[10,12],[3,4],[5,19]],[0,2],[{to:2,card:3}]);
  assert.deepEqual(G.begin(r).pending,[{from:3,to:0,card:5}]);
  r.returns.push({to:0,card:1});
  const g=G.begin(r);
  assert.equal(g.first,3);
  assert.deepEqual(g.exchanges,[{from:3,to:0,card:5,back:1},{from:1,to:2,card:12,back:3}]);
  assert.deepEqual(g.hands,[[5,8],[10,3],[12,4],[1,19]]);
  assert.equal(g.pending.length,0);
});

test('tied double tribute goes clockwise regardless of which seat finished first', () => {
  for (let top=0; top<4; top++) {
    const next=(top+1)%4, mate=(top+2)%4, prev=(top+3)%4;
    const hands=[[0],[1],[2],[3]];
    hands[next].push(52);
    hands[prev].push(106);
    const g=G.begin(fixture(hands,[top,mate]));
    assert.deepEqual(g.pending,[{from:next,to:top,card:52},{from:prev,to:mate,card:106}]);
    assert.equal(g.first,next);
  }
});

test('two big jokers resist tribute only when held by the paying seat(s)', () => {
  const both=[[53,107],[1],[2],[3]], split=[[53],[1],[107],[3]];
  for(const [hands,last] of [[both,[1,2,3,0]],[both,[1,3]],[split,[1,3]]]) {
    const g=G.begin(fixture(hands,last));
    assert.ok(g.resist);
    assert.equal(g.turn,1);
    assert.deepEqual(g.exchanges,[]);
    assert.deepEqual(g.hands,hands);
  }
  const g=G.begin(fixture(split,[1,2,3,0]));
  assert.ok(!g.resist);
  assert.deepEqual(g.pending,[{from:0,to:1,card:53}]);
  assert.equal(g.turn,0);
});

test('illegal turns cannot mutate a hand or its history', () => {
  const g=G.begin(fixture([[1,14],[0,2],[3,4],[5,6]]));
  assert.throws(()=>play(g,null));
  assert.throws(()=>play(g,3));
  assert.throws(()=>G.step(g,{type:'pair',rank:3,cards:[1,1],as:[3,3]}));
  assert.throws(()=>G.step(g,{type:'single',rank:14,cards:[1],as:[14]}));
  assert.deepEqual(g.history,[]);
  assert.deepEqual(g.hands,g.record.initial);
  play(g,1);
  assert.throws(()=>play(g,0));
  assert.equal(g.turn,1);
  assert.equal(g.record.actions.length,1);
});

test('passing does not lock a seat out after a new play, and three consecutive passes reset the trick', () => {
  const g=G.begin(fixture([[1,11],[6,10],[3,9],[4,8]]));
  for (const id of [1,null,3,null,null]) play(g,id);
  assert.equal(g.turn,1);
  assert.equal(g.passes,2);
  assert.equal(g.owner,2);
  play(g,6);
  assert.equal(g.passes,0);
  assert.equal(g.owner,1);
  for(let i=0;i<3;i++) play(g,null);
  assert.equal(g.trick,2);
  assert.equal(g.turn,1);
  assert.equal(g.target,null);
  assert.equal(g.owner,null);
  assert.equal(g.passes,0);
});

test('first and second place both give their partner the next lead after an unbeaten exit', () => {
  const g=G.begin(fixture([[0],[1,2],[3,4],[5,6]]));
  for(const id of [0,null,null,null]) play(g,id);
  assert.deepEqual(g.finish,[0]);
  assert.equal(g.turn,2);
  assert.equal(g.target,null);
  for(const id of [3,5,null,null]) play(g,id);
  assert.equal(g.turn,3);
  assert.equal(g.trick,3);
  for(const id of [6,null,null]) play(g,id);
  assert.deepEqual(g.finish,[0,3]);
  assert.equal(g.turn,1);
  assert.equal(g.trick,4);
  play(g,1);
  play(g,4);
  assert.deepEqual(g.finish,[0,3,2,1]);
  assert.deepEqual(g.result,{team:0,gain:2,levels:[9,4],win:false,position:3});
  assert.throws(()=>play(g,null));
  assert.deepEqual(G.restore(structuredClone(g.record)).result,g.result);
});

test('an exit can still be beaten, and top two partners end the deal immediately', () => {
  const g=G.begin(fixture([[0],[1,5],[2],[3,4]]));
  for (const id of [0,null,2]) play(g,id);
  assert.deepEqual(g.finish,[0,2]);
  assert.equal(g.result.gain,3);
  assert.equal(g.trick,1);
  const next=G.deal(g,rng(30));
  assert.deepEqual(next.last,[0,2]);
  assert.equal(next.level,10);
  assert.equal(next.number,2);
  assert.equal(next.exposed,null);
  const newGame=G.begin(next);
  for (const p of newGame.pending) {
    next.returns.push({to:p.to,card:G.returnOptions(newGame.hands[p.to],next.level)[0]});
  }
  const ready=G.begin(next);
  assert.equal(ready.pending.length,0);
  assertDeck(ready);
  assert.deepEqual(ready.hands.map(h=>h.length),[27,27,27,27]);
});

test('teams level independently, A cannot be skipped, and last place prevents passing A', () => {
  const levels=[13,8];
  assert.deepEqual(G.score([0,2],levels,13),{team:0,gain:3,levels:[14,8],win:false,position:2});
  assert.deepEqual(G.score([1,0,3,2],levels,13),{team:1,gain:2,levels:[13,10],win:false,position:3});
  assert.deepEqual(G.score([3,0,2,1],levels,13),{team:1,gain:1,levels:[13,9],win:false,position:4});
  assert.deepEqual(levels,[13,8]);
  const atA=[14,12];
  assert.ok(!G.score([0,2],atA,12).win);
  assert.ok(!G.score([1,3],atA,14).win);
  assert.ok(G.score([0,2],atA,14).win);
  assert.ok(G.score([2,1,0,3],atA,14).win);
  const failed=G.score([0,1,3,2],atA,14);
  assert.equal(failed.win,false);
  assert.deepEqual(failed.levels,atA);
  const previous={result:G.score([2,0],atA,14),finish:[2,0],record:{number:9}};
  const fresh=G.deal(previous,rng(2));
  assert.equal(fresh.number,1);
  assert.deepEqual(fresh.levels,[2,2]);
  assert.deepEqual(fresh.last,[]);
});

test('JSON replay restores every step, branches keep the original line intact, and views hide other hands', () => {
  const g=G.begin(G.deal(null,rng(5)));
  const view=G.view(g);
  assert.deepEqual(view.hand,g.hands[g.turn]);
  assert.ok(!('hands' in view || 'record' in view || 'initial' in view));
  view.hand.pop();
  assert.equal(g.hands[g.turn].length,27);
  const snapshots=[];
  const snapshot=game=>({
    hands:structuredClone(game.hands),finish:game.finish.slice(),result:game.result,
    target:game.target,owner:game.owner,turn:game.turn,trick:game.trick,passes:game.passes
  });
  while(!g.result) {
    assert.ok(g.history.length<450);
    snapshots.push(snapshot(g));
    const move=G.moves(g.hands[g.turn],g.level,g.target)[0] || null;
    G.step(g,move,250,'test');
    assertDeck(g);
  }
  snapshots.push(snapshot(g));
  const saved=JSON.stringify(g.record), copy=JSON.parse(saved);
  snapshots.forEach((state,i)=>assert.deepEqual(snapshot(G.restore(copy,i)),state));
  const fork=G.branch(copy,1);
  assert.deepEqual(fork.record.parent,{id:copy.id,at:1});
  assert.notEqual(fork.record.id,copy.id);
  assert.equal(fork.record.result,undefined);
  assert.deepEqual(snapshot(fork),snapshots[1]);
  play(fork,null);
  assert.equal(fork.record.actions.length,2);
  assert.equal(JSON.stringify(copy),saved);
});

test('memory and calculation drills count actual cards, not the ranks declared by wildcards', () => {
  const r=G.deal(null,rng(3));
  const opening=[12,25,38,18]; // three aces + the heart seven
  const rest=deck.filter(id=>!opening.includes(id));
  r.level=7;
  r.levels=[7,6];
  r.initial=[rest.slice(0,27),opening.concat(rest.slice(27,50)),rest.slice(50,77),rest.slice(77)];
  r.exposed=12;
  const g=G.begin(r);
  const m=G.classify(opening,7).find(m=>m.type==='bomb');
  assert.deepEqual(m.as,[14,14,14,14]);
  G.step(g,m);
  assertDeck(g);
  const others=g.hands.slice(1).flat();
  const count=r=>others.filter(id=>r===0?G.wild(id,7):G.rank(id)===r).length;
  [16,15,0,7,14,13].forEach((r,i)=>assert.equal(G.question(g,i).answer,count(r)));
  assert.equal(G.question(g,6).answer,23);
  assert.equal(G.question(g,14).answer,27);
  assert.equal(G.question(g,22).answer,27);
  assert.equal(G.question(g,7).answer,count(14)+count(0));
  assert.equal(G.question(g,15).answer,count(13)+count(0));
});

test('live rewind restores the previous player and hand, including a pass before a wind transfer',()=>{
  const r=fixture([[0],[1,4],[2,5],[3,6]]);
  const g=G.begin(r);
  play(g,0);play(g);play(g);play(g);
  assert.equal(g.turn,2);
  assert.equal(g.target,null);
  r.marks=[0,2,3,4];
  r.quizzes=[{step:1},{step:3},{step:4}];
  const original=structuredClone(r);
  const round=G.resumeAt(r,3,false);
  assert.equal(round.turn,3);
  assert.equal(round.passes,2);
  assert.equal(round.target.rank,2);
  assert.deepEqual(round.finish,[0]);
  assert.deepEqual(round.record.marks,[0,2,3]);
  assert.deepEqual(round.record.quizzes,[{step:1},{step:3}]);
  assert.deepEqual(round.record.parent,{id:r.id,at:3});
  play(round,3);
  assert.notEqual(round.target,g.target);
  assert.deepEqual(original,r);
  assert.deepEqual(G.resumeAt(r,2,true).record.quizzes,[]);
  const start=G.resumeAt(r,0,false);
  assert.deepEqual(start.hands,r.initial);
  assert.equal(start.turn,0);
  for(const at of [-1,1.2,4,5])assert.throws(()=>G.resumeAt(r,at,true));
});
test('a finish can be undone from settlement without overwriting the old result',()=>{
  const r=fixture([[0],[14,15],[3],[17,18]]);
  const g=G.begin(r);
  play(g,0);play(g);play(g,3);r.ended=17;
  assert.equal(g.result.gain,3);
  const original=structuredClone(r);
  const back=G.resumeAt(r,2,true);
  assert.deepEqual(back.finish,[0]);
  assert.deepEqual(back.hands[2],[3]);
  assert.equal(back.record.result,undefined);
  assert.equal(back.record.ended,undefined);
  assert.equal(back.turn,2);
  play(back,3);
  assert.equal(back.result.gain,3);
  assert.deepEqual(r,original);
});
