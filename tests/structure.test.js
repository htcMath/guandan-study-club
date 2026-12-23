'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
require('../cards.js');
require('../coach.js');
const G = globalThis.GD;
const hand = Object.freeze([8,22,23,24,11,65,12,20]); // ♠10 ♥J ♥Q ♥K ♠K ♠K ♠A ♥9
function explain(cards, played, level=9) {
  const move = G.classify([played].flat(),level)[0];
  assert.ok(move);
  const notes = G.structureFacts(cards,level,move);
  assert.ok(notes.length<=3);
  if(notes.length)assert.match(notes[0],/^出.+后，/);
  return notes.join('');
}

test('the last heart nine can replace the queen or complete a king bomb', () => {
  const text = explain(hand,23);
  assert.match(text,/出 ♥Q 后，.*天然 10–A 顺子.*♥9 作 Q/);
  assert.match(text,/三张 K.*♥9.*K 炸/);
  assert.match(text,/只剩一张 ♥9.*不能再补 K 炸/);
});

test('playing a king keeps the natural straight but breaks the triple', () => {
  const text = explain(hand,24);
  assert.match(text,/出 ♥K 后，.*同点的 K.*天然 10–A 顺子/);
  assert.match(text,/三张 K.*一对 K.*不够补成炸弹/);
  assert.doesNotMatch(text,/作 K/);
  assert.match(explain([...hand,74],24),/一对 K.*两张 ♥9 才能补成炸弹/);
  assert.match(explain([24,11,65,3],24),/^出 ♥K 后，三张 K.*一对 K/);
});

test('distinguish losing a run from keeping it with another copy', () => {
  assert.match(explain(hand.slice(0,-1),23),/凑不出.*天然 10–A 顺子/);
  assert.match(explain([...hand,77],23),/同点的 Q.*仍能组成天然 10–A 顺子/);
  assert.match(explain(hand,20),/用完了 ♥9.*三张 K 无法再补成炸弹/);
});

test('ace-low flush needs the specific suit, a mixed straight can survive separately', () => {
  const low = [12,0,1,2,3,13];
  assert.match(explain(low,0),/凑不出.*♠A–5 同花顺.*普通顺子仍在/);
  assert.match(explain([...low,20],0),/♠A–5 同花顺.*♥9 作 ♠2.*普通顺子仍在/);
  assert.match(explain([...low,54],0),/另一张 ♠2.*天然 ♠A–5 同花顺/);
  assert.match(explain(low,13),/可以组成天然 ♠A–5 同花顺/);
});

test('account for two missing ranks and do not double-count the same king', () => {
  const two = [...hand,74];
  const both = explain(two.filter(c=>c!==22),23);
  assert.match(both,/两张 ♥9 分别作 J、Q/);
  assert.match(both,/不能再补 K 炸/);
  assert.match(explain(two,23),/顺子还需要一张 K.*余牌不够再凑 K 炸/);
  const disjoint = [8,22,23,24,12,1,14,27,20,74];
  assert.doesNotMatch(explain(disjoint,23),/只剩一张 ♥9|不能再补|不够再凑/);
});

test('a full house splitting another triple keeps the wildcard conflict in the short summary', () => {
  const text = explain([...hand,77,10,1,14,27],[23,77,10,1,14]);
  assert.match(text,/天然 10–A 顺子.*三张 3.*不能再补 K 炸/);
});

test('passes, unrelated cards and playing the entire run have no incidental warning', () => {
  assert.deepEqual(G.structureFacts(hand,9,null),[]);
  assert.equal(explain([...hand,53],53),'');
  assert.equal(explain([0,1,2,3,12],[0,1,2,3,12]),'');
  assert.equal(explain([0,1,2,3,12,53],[0,1,2,3,12]),'');
});
