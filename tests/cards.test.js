'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
require('../cards.js');
const {rank, suit, wild, power, face, classify, moves, beats, describe} = globalThis.GD;

const deck = Array.from({length:108}, (_,i) => i);
const card = (r, s = 0) => r - 2 + s * 13;
const copies = (r,n) => deck.filter(id => rank(id) === r).slice(0,n);
const spread = (...rs) => rs.map((r,i) => card(r,i % 4));
const w = card(7,1), ww = [w,w+54];
function as(cards, type, level = 7) {
  const m = classify(cards,level).find(m => m.type === type);
  assert.ok(m, cards + ' should be ' + type);
  return m;
}
const types = (cards,level = 7) => classify(cards,level).map(m => m.type);
const key = m => [m.type,m.rank,m.suit,m.as.join(','),[...m.cards].sort((a,b)=>a-b).join(',')].join('/');

test('108 distinct physical IDs, two copies of each, and level promotion', () => {
  for (const id of deck.slice(0,54)) {
    assert.equal(rank(id),rank(id+54));
    assert.equal(suit(id),suit(id+54));
  }
  for (let r = 2; r <= 14; r++) {
    assert.equal(deck.filter(c => rank(c) === r).length,8);
    const wilds = deck.filter(c => wild(c,r));
    assert.deepEqual(wilds,[card(r,1),card(r,1)+54]);
    assert.ok(power(16,r) > power(15,r) && power(15,r) > power(r,r));
    assert.ok(power(r,r) > power(r === 14 ? 13 : 14,r));
  }
  assert.deepEqual([52,53,106,107].map(rank), [15,16,15,16]);
  assert.deepEqual([52,53].map(suit), [4,4]);
  assert.deepEqual([10,11,12,13,14,15,16].map(face), ['10','J','Q','K','A','小王','大王']);
});

test('wildcards cannot represent jokers and isolated hearts retain their rank', () => {
  assert.deepEqual(types([w]),['single']);
  assert.equal(as([w],'single').rank,7);
  assert.deepEqual(types(ww),['pair']);
  assert.equal(as(ww,'pair').rank,7);
  assert.deepEqual(types([w,52]),[]);
  assert.deepEqual(types([w,53,107]),[]);
  assert.deepEqual(types([52,53]),[]);
  assert.deepEqual(types([52,106]),['pair']);
  assert.deepEqual(types([52,106,53,107]),['kings']);
  assert.deepEqual(types([...copies(9,3),53,107]),['full']);
  assert.deepEqual(types([...copies(9,3),52,53]),[]);
  assert.deepEqual(types([...copies(9,3),52,w]),[]);
  assert.deepEqual(types([card(5),...ww]),['triple']);
  for (const invalid of [[1,1],[0,108],[-1],[1.5],['2'],[]]) assert.deepEqual(types(invalid),[]);
});

test('exact-length runs use natural order including low or high A and never wrap', () => {
  const low = as(spread(14,2,3,4,5),'straight');
  const high = as(spread(10,11,12,13,14),'straight');
  assert.equal(low.rank,5);
  assert.deepEqual(low.as,[14,2,3,4,5]);
  assert.equal(high.rank,14);
  assert.deepEqual(types(spread(11,12,13,14,2)),[]);
  assert.deepEqual(types(spread(2,3,4,5)),[]);
  assert.deepEqual(types(spread(2,3,4,5,6,7)),[]);
  assert.equal(as([...copies(14,2),...copies(2,2),...copies(3,2)],'pairs').rank,3);
  assert.equal(as([...copies(14,3),...copies(2,3)],'plate').rank,2);
  assert.deepEqual(types([...copies(13,2),...copies(14,2),...copies(2,2)]),[]);
  assert.ok(beats(as(spread(5,6,7,8,9),'straight'),as(spread(3,4,5,6,7),'straight'),7));
  assert.ok(!beats(as(spread(3,4,5,6,7),'straight'),high,7));
  assert.ok(beats(as([card(7)],'single'),as([card(14)],'single'),7));
});

test('all plausible declarations for a selected set of cards are retained', () => {
  const fulls = classify([...copies(4,2),...copies(5,2),w],7);
  assert.deepEqual(fulls.map(m => [m.rank,m.as[3]]),[[4,5],[5,4]]);
  assert.equal(describe(fulls[0]),'三带二 · 4 带 5');
  assert.ok(beats(fulls[1],fulls[0],7));
  assert.ok(!beats(as([...copies(4,3),...copies(14,2)],'full'),fulls[0],7));
  const runs = classify([...copies(2,2),...copies(3,2),...ww],7);
  assert.deepEqual(runs.map(m => [m.type,m.rank]),[['pairs',3],['pairs',4],['plate',3]]);
  const alternatives = classify([card(3),card(4),card(5),card(6),w],7);
  assert.deepEqual(alternatives.map(m => [m.type,m.rank]),[
    ['straight',6],['straight',7],['flush',6],['flush',7]
  ]);
  assert.ok(alternatives.filter(m => m.type === 'flush').every(m => m.suit === 0));
  assert.deepEqual(types([0,1,2,3,4]),['flush']);
  assert.deepEqual(types([...copies(3,3),...ww]).sort(),['bomb','full']);
});

test('only compatible shapes compare, with the correct bomb hierarchy', () => {
  const kings = as([52,53,106,107],'kings');
  const ordered = [
    as([53],'single'),
    as(copies(2,4),'bomb'),
    as(copies(14,4),'bomb'),
    as(copies(7,4),'bomb'),
    as(copies(2,5),'bomb'),
    as(copies(7,5),'bomb'),
    as([12,0,1,2,3],'flush'),
    as([8,9,10,11,12],'flush'),
    ...[6,7,8].map(n => as(copies(2,n),'bomb')),
    as([...copies(2,8),w],'bomb'),
    as([...copies(2,8),...ww],'bomb'),
    kings
  ];
  ordered.forEach((m,i) => {
    assert.ok(beats(m,null,7));
    ordered.forEach((target,j) => assert.equal(beats(m,target,7),i > j));
  });
  assert.ok(!beats(as([52,106],'pair'),as([0],'single'),7));
  assert.ok(!beats(as([53],'single'),as([0,13],'pair'),7));
  assert.deepEqual(moves(deck.slice(0,27),7,kings),[]);
});

test('AI representatives preserve natural flushes and allow different wildcard costs', () => {
  const hand = [0,1,2,3,4,13,26,39,54,...ww];
  const legal = moves(hand,7);
  const find = type => legal.filter(m => m.type === type && m.rank === 2);
  assert.ok(legal.some(m => m.type === 'flush' && m.rank === 6));
  assert.ok(legal.some(m => m.type === 'straight' && m.rank === 6));
  assert.ok(!moves([0,1,2,3,4,13],7).find(m => m.type === 'single' && m.rank === 2).cards.includes(0));
  const costs = find('bomb').filter(m => m.cards.length === 4).map(m => m.cards.filter(c => wild(c,7)).length);
  assert.deepEqual(costs,[0,1,2]);
  assert.ok(find('single').length);
  assert.equal(legal.filter(m => m.type === 'single' && m.rank === 7).length,1);
});

test('generated moves are legal physical subsets and round-trip through selection checks', () => {
  let seed = 202607;
  const random = () => (seed = (1664525 * seed + 1013904223) >>> 0) / 2**32;
  for (let t=0; t<52; t++) {
    const shuffled = deck.slice(), level = 2 + t % 13;
    for (let i=107; i>0; i--) {
      const j = Math.floor(random() * (i+1));
      [shuffled[i],shuffled[j]] = [shuffled[j],shuffled[i]];
    }
    const hand = shuffled.slice(0,27), original = hand.slice();
    const actions = moves(hand,level);
    assert.deepEqual(hand,original);
    assert.equal(new Set(actions.map(key)).size,actions.length);
    for (const m of actions) {
      assert.ok(m.cards.every((c,i) => hand.includes(c) && (wild(c,level) || rank(c) === m.as[i])));
      assert.equal(new Set(m.cards).size,m.cards.length);
      assert.ok(classify(m.cards,level).some(x => key(x) === key(m)));
    }
    const target = actions[Math.floor(random() * actions.length)];
    assert.deepEqual(moves(hand,level,target), actions.filter(m => beats(m,target,level)));
  }
});

function assertPartition(hand,level,minimum) {
  const original=hand.slice();
  const plan=globalThis.GD.partition(hand,level);
  assert.deepEqual(hand,original);
  assert.ok(Array.isArray(plan));
  const sorted=ids=>ids.slice().sort((a,b)=>a-b);
  assert.deepEqual(sorted(plan.flatMap(m=>m.cards)),sorted(hand));
  for (const move of plan) {
    assert.ok(classify(move.cards,level).some(m=>key(m)===key(move)));
  }
  assert.equal(plan.length,minimum);
  return plan;
}

test('minimum lead groupings use every physical card once and allow a non-greedy split',()=>{
  assertPartition([],7,0);
  assertPartition([52,53,106,107],7,1);
  assertPartition([...copies(9,8),...ww],7,1);
  assertPartition([card(4),card(6),card(8),52,53],7,5);
  // Two 5-card runs beat the greedy longest play (three consecutive pairs).
  const runs=[2,3,4,5,6].flatMap(r=>copies(r,2));
  assertPartition(runs,7,2);
  const doubled=[0,1,2,3,4,54,55,56,57,58];
  assert.ok(assertPartition(doubled,7,2).every(m=>m.type==='flush'));
  // Four plates and a triple reach the lower bound of ceil(27/6).
  const long=Array.from({length:9},(_,i)=>i+2).flatMap(r=>copies(r,3));
  assertPartition(long,14,5);
  assert.equal(globalThis.GD.partition([0,0],7),null);
  assert.equal(globalThis.GD.partition(deck,7),null);
});

// Small oracle independent of move enumeration and rank compression. Try
// every subset of physical IDs, then every possible last play for each set.
function bruteMinimum(hand,level) {
  const total=1<<hand.length;
  const cost=new Uint8Array(total);
  for (let bits=1;bits<total;bits++) {
    const selected=hand.filter((_,i)=>bits&(1<<i));
    if (classify(selected,level).length) { cost[bits]=1; continue; }
    cost[bits]=selected.length;
    for (let cut=(bits-1)&bits; cut; cut=(cut-1)&bits) {
      if (cost[cut]===1) cost[bits]=Math.min(cost[bits],1+cost[bits^cut]);
    }
  }
  return cost[total-1];
}

test('compressed partition agrees with exhaustive physical-card search for all levels and wild counts',()=>{
  let seed=193;
  function random() {
    seed=(Math.imul(seed,1664525)+1013904223)>>>0;
    return seed/2**32;
  }
  for (let level=2;level<=14;level++) for (let j=0;j<=2;j++) {
    const hand=deck.filter(c=>wild(c,level)).slice(0,j);
    const rest=deck.filter(c=>!wild(c,level));
    while (hand.length<9) hand.push(rest.splice(Math.floor(random()*rest.length),1)[0]);
    assertPartition(hand,level,bruteMinimum(hand,level));
  }
});
