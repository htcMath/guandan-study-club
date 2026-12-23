'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
require('../../cards');
require('../../table');
require('../strategy');
const G = globalThis.GD;

const card = (r,s=0) => r-2+(s%4)*13+Math.floor(s/4)*54;
const copies = (r,n) => Array.from({length:n},(_,i) => card(r,i));
const left = (hand,m) => hand.filter(id => !m.cards.includes(id));
const hearts = (m,l) => m.cards.filter(c => G.wild(c,l)).length;
const bomb = (cards,l) => G.classify(cards,l).find(m => m.type==='bomb');
function deal({r=9, level=13, natural=5, used=1, size=4, rest}={}) {
  const core = copies(r,natural);
  const wilds = [card(level,1),card(level,5)].slice(0,used);
  const extra = rest ?? [...copies(r-2,2),...copies(r-1,2),card(r+2,3),card(r+3,2),
    ...copies(2,4),...copies(5,4),card(3,3)];
  const hand = [...core,...wilds,...extra];
  assert.equal(new Set(hand).size, hand.length);
  return [{hand,level},bomb([...core.slice(0,size-used),...wilds],level)];
}

function verify(view,move) {
  const before = structuredClone({view,move});
  const result = G.reviewChoice(view,move);
  assert.ok(result);
  assert.deepEqual({view,move},before);
  const alt = result.move;
  assert.equal(alt.type, 'bomb');
  assert.equal(alt.rank, move.rank);
  assert.equal(alt.cards.length, move.cards.length);
  assert.ok(hearts(alt,view.level)<hearts(move,view.level));
  assert.ok(!G.beats(move,alt,view.level) && !G.beats(alt,move,view.level));
  assert.ok(G.legal({turn:0,hands:[view.hand],level:view.level,target:view.target},alt));
  assert.deepEqual(bomb(alt.cards,view.level),alt);
  assert.doesNotMatch([result.reason,...result.facts].join(''), /胜率|必胜|百分比/);
  return result;
}

test('a legal alternative outside the suggested play preserves a pair run and opens other uses', () => {
  for (const [r,level] of [[11,6],[9,13],[8,14]]) {
    const [view,move] = deal({r,level});
    view.target = bomb(copies(4,4),level);
    for (const name of ['hands','history','policy','initial','record'])
      Object.defineProperty(view,name,{get() { throw Error('unneeded field '+name); }});
    const result = verify(view,move);
    assert.equal(result.apply,true);
    assert.ok(result.move.cards.every(id=>G.rank(id)===r));
    const old = G.moves(left(view.hand,move),level);
    const next = G.moves(left(view.hand,result.move),level);
    for (const choices of [old,next])
      assert.ok(choices.some(m => m.type==='pairs' && m.rank===r));
    assert.ok(!old.some(m => m.type==='straight' && m.rank===r+3));
    assert.ok(next.some(m => m.type==='straight' && m.rank===r+3));
    for (const t of [2,5])
      assert.ok(next.some(m => m.type==='bomb' && m.rank===t && m.cards.length===5));
    const facts = result.facts.join(' ');
    assert.ok(facts.includes([r-2,r-1,r].map(n=>G.face(n).repeat(2)).join(' ')));
    assert.ok(facts.includes(G.face(r-1)+' 到 '+G.face(r+3)));
    assert.match(facts,/三连对/);
    assert.match(facts,/4 张 2 补成 5 炸/);
    assert.match(facts,/4 张 5 补成 5 炸/);
    assert.match(facts,/只能用一次/);
  }
});

test('two wildcards may save one or two, without losing the last natural card', () => {
  for (const [natural,size,expected] of [[4,4,1],[5,4,0],[6,5,0],[7,6,0]]) {
    const [view,move]=deal({natural,size,used:2});
    const result=verify(view,move);
    assert.equal(result.apply,true);
    assert.equal(hearts(result.move,view.level),expected);
    assert.ok(left(view.hand,result.move).some(c=>G.rank(c)===move.rank));
  }
});

test('the last single of a rank, natural bombs and short finishes are protected', () => {
  for (const [config,reason] of [
    [{natural:4},/单独/],
    [{natural:7},/天然炸/],
    [{rest:[]},/一手出完/],
    [{rest:[card(3),card(5),card(7)]},/收尾/],
    [{rest:[...copies(7,2),...copies(8,2),...copies(2,4)]},/收尾/]
  ]) {
    const result = verify(...deal(config));
    assert.equal(result.apply,false);
    assert.match(result.reason,reason);
  }
});

test('use the correct physical copy to retain a natural flush, or decline if both are needed', () => {
  const level=13, paid=[card(8,2),card(8,3),card(8,6),card(level,1)];
  const move=bomb(paid,level);
  const neighbours=suit=>[6,7,9,10].map(r=>card(r,suit));
  const core=[...paid,card(8),card(8,1),...neighbours(0)];
  const view={level, hand:[...core,card(2,3),card(4),card(11,2),card(14)]};
  const safe=verify(view,move);
  assert.equal(safe.apply,true);
  assert.ok(safe.move.cards.includes(card(8,1)));
  assert.ok(!safe.move.cards.includes(card(8)));
  const both=verify({level,hand:[...core,...neighbours(1)]},move);
  assert.equal(both.apply,false);
  assert.match(both.reason,/天然.*同花顺/);
});

test('ignore non-bombs, illegal declarations, insufficient naturals, level bombs and finishing moves', () => {
  const [view,move]=deal();
  const grade=copies(view.level,5);
  assert.equal(G.reviewChoice({level:view.level,hand:[...grade,...copies(5,3)]},
    bomb(grade.slice(0,4),view.level)),null);
  assert.equal(G.reviewChoice(view,bomb(copies(9,4),view.level)),null);
  assert.equal(G.reviewChoice({hand:move.cards,level:view.level},move),null);
  assert.equal(G.reviewChoice(...deal({natural:3})),null);
  assert.equal(G.reviewChoice({...view,target:bomb(copies(12,4),view.level)},move),null);
  for (const wrong of [null,{},G.classify([view.hand[0]],view.level)[0],{...move,rank:10},
    {...move,as:[8,8,8,8]},{...move,cards:[card(10),...move.cards.slice(1)]},
    {...move,cards:[...move.cards.slice(0,3),move.cards[0]]}])
    assert.equal(G.reviewChoice(view,wrong),null);
});
