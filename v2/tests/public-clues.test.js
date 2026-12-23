'use strict';
const assert=require('node:assert/strict'), test=require('node:test');
require('../../cards');
require('../../table');
require('../public-clues');
const G=globalThis.GD;
const deck=Array.from({length:108},(_,c)=>c);
const single=(seat,id)=>({seat,move:{cards:[id]}});

test('tribute identifies the opposing team with all jokers, including from a rotated seat',()=>{
  for(const seat of [0,1,2,3]){
    const mate=(seat+2)%4,next=(seat+1)%4;
    const v={seat,hand:[18,72],level:7,history:[],
      exchanges:[{from:mate,to:next,card:31,back:32}]};
    for(const k of ['record','hands','actions','result','policy'])
      Object.defineProperty(v,k,{get(){throw Error('private or future property '+k)}});
    const clues=G.publicClues(v).join(' ');
    assert.match(clues,/对家贡了 ♣7/);
    assert.match(clues,/四张王都在对方/);
    assert.match(clues,/两张 ♥7/);
    assert.match(clues,/下家的 ♣7/);
    assert.match(clues,/对家的 ♣8/);
    v.history.push(single(next,85),single(seat,18));
    v.hand=[72];
    const later=G.publicClues(v).join(' ');
    assert.doesNotMatch(later,/下家的 ♣7/);
    assert.match(later,/最后一张配/);
    for(const x of [{card:52},{back:53},{back:undefined}]){
      const changed={...v,exchanges:[{...v.exchanges[0],...x}]};
      assert.doesNotMatch(G.publicClues(changed).join(' '),/四张王都在对方/);
    }
  }
});

// Synthetic visible inventory. Only the set of printed faces still outside
// the viewer's hand is relevant to these counting tests.
function ending(outside,n,extra={}){
  const hand=[0],history=deck.filter(c=>!hand.includes(c)&&!outside.includes(c)).map(c=>single(0,c));
  return {seat:0,level:7,hand,counts:[1,n,outside.length-n,0],history,...extra};
}
test('rival pool reserves known transfers, without tracking pack identity',()=>{
  const outside=[31,85,32,10,23,36,49,64,77];
  const v=ending(outside,6,{exchanges:[{from:2,to:1,card:31,back:32}]});
  const p=G.rivalPool(v,1);
  assert.deepEqual(p.fixed,[31]);
  assert.deepEqual(p.pool,[10,23,36,49,64,77,85]);
  assert.match(G.publicBound(v,1),/5 张 Q/);
  assert.doesNotMatch(G.publicBound(v,1),/6 张 Q/);
  const swap=ending(outside,6,{exchanges:[{from:2,to:1,card:85,back:32}]});
  assert.deepEqual(G.rivalPool(swap,1),p);
  v.history.push(single(1,85));
  v.counts[1]--;
  assert.equal(G.rivalPool(v,1).fixed.length,0);
  assert.equal(G.rivalPool(v,1).pool.length,7);
  assert.equal(G.rivalPool({...v,counts:[1,6,3,0]},1),null);
  assert.equal(G.rivalPool(v,0),null);
});
test('bound handles joker locks, wilds, ace low and all relative strengths',()=>{
  assert.match(G.publicBound(ending([52,53,106,107,1],4),1),/四大天王/);
  assert.match(G.publicBound(ending([52,53,106,107,1],4,{first:1,exposed:1}),1),/凑不出/);
  assert.match(G.publicBound(ending([12,54,1,2,3],5),1),/A–5 同花顺/);
  assert.match(G.publicBound(ending([3,4,6,18,72],5),1),/5–9 同花顺/);
  assert.match(G.publicBound(ending([12,25,38,51,18,72],6),1),/6 张 A/);
  assert.match(G.publicBound(ending([10,23,36,49,64,1,2,3,4,5],5),1),/3–7 同花顺/);
  assert.match(G.publicBound(ending([12,25,38,51,5,31,44,59],4),1),/4 张 7/);
  assert.equal(G.publicBound(ending([1,2,3,4],4),3),'');
  assert.match(G.publicBound(ending([1,2,3],3),1),/不够四张/);
});
test('a reserved card can break the only outside straight flush',()=>{
  const outside=[31,32,33,34,35,10,23,36,49,64];
  const v=ending(outside,6);
  assert.match(G.publicBound(v,1),/同花顺，不代表/);
  v.exchanges=[{from:2,to:1,card:31,back:32}];
  assert.match(G.publicBound(v,1),/5 张 Q/);
  assert.deepEqual(G.rivalPool(v,2).fixed,[32]);
});
