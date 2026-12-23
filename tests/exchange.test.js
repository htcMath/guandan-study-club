'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
require('../cards.js');
require('../player.js');
require('../table.js');
require('../coach.js');
const G = globalThis.GD;

// Synthetic pre-exchange hands. A return decision includes the incoming
// tribute in its evaluation, but only original cards can be sent back.
test('receiving the spade ace makes returning the heart nine preserve A2345', () => {
  const hand = Object.freeze([0,1,2,3,20,104,31,78,19,101,107,36,88,22,6,59,45,73,34,75,35,10,98,76,49,47,32]);
  const out = G.exchangeAnalysis(hand,7,{pay:false,sent:0,received:12});
  assert.equal(out.best.id,20);
  assert.equal(out.capacity,1);
  assert.deepEqual(out.actual.lost,['♠A–5']);
  assert.deepEqual([out.actual.turns,out.best.turns],[10,6]);
  assert.deepEqual([out.actual.max,out.best.max],[0,1]);
  assert.equal(out.risk,true);
  const kept = G.exchangeAnalysis(hand,7,{pay:false,sent:20,received:12});
  assert.equal(kept.same,true);
  assert.equal(kept.risk,false);
  assert.deepEqual(kept.actual.lost,[]);
});

test('equal-cost twos differ in suit, two runs sharing the same wildcard count as one', () => {
  const hand = [0,26,1,2,3,18,106,87,64,103,104,49,24,65,76,17,52,30,43,37,6,22,77,31,102,63,84];
  const out = G.exchangeAnalysis(hand,7,{pay:false,sent:0,received:38});
  assert.equal(out.actual.id,0); // spade two
  assert.equal(out.best.id,26); // club two
  assert.equal(out.actual.cost,out.best.cost);
  assert.deepEqual([out.actual.turns,out.best.turns],[5,5]);
  assert.deepEqual(new Set(out.actual.lost),new Set(['♠A–5','♠2–6']));
  assert.deepEqual([out.capacity,out.best.max,out.actual.max],[1,1,0]);
  assert.equal(out.same,false);
  assert.equal(out.risk,true);
});

test('the payer preserves the spade ace without using a future return', () => {
  const hand = [0,1,2,3,12,25];
  const compare = received => G.exchangeAnalysis(hand,7,{pay:true,sent:12,received});
  const out = compare(undefined);
  assert.deepEqual(compare(5),out);
  assert.deepEqual(compare(6),out);
  assert.equal(out.best.id,25);
  assert.deepEqual(out.actual.lost,['♠A–5']);
  assert.equal(out.best.max,1);
  assert.equal(out.best.turns,1);
  assert.equal(out.risk,true);
});

test('duplicate copies collapse to one face, preserving the exact ID and the remaining copy', () => {
  const hand = [0,54,1,2,3,12];
  for (const sent of [0,54]) {
    const out = G.exchangeAnalysis(hand,7,{pay:false,sent,received:53});
    assert.equal(out.actual.id,sent);
    assert.equal(out.rows.filter(row=>row.id%54===0).length,1);
    assert.equal(out.rows.length,4);
    assert.equal(out.actual.max,1);
    assert.deepEqual(out.actual.lost,[]);
  }
});

test('a forced sacrifice and an incoming low tribute cannot create phantom alternatives', () => {
  const forced = G.exchangeAnalysis([0,1,2,3,12],7,{pay:true,sent:12});
  assert.deepEqual(forced.actual.lost,['♠A–5']);
  assert.equal(forced.risk,false);
  assert.equal(forced.verdict,'唯一牌面');
  const hand = [0,9,10,11,12];
  const back = G.exchangeAnalysis(hand,7,{pay:false,sent:0,received:8});
  assert.deepEqual(back.rows.map(row=>row.id),[0]);
  assert.equal(back.verdict,'唯一牌面');
  assert.equal(G.exchangeAnalysis(hand,7,{pay:false,sent:8,received:8}),null);
  assert.equal(G.exchangeAnalysis(hand,7,{pay:false,sent:0}),null);
});
