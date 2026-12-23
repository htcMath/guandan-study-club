'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
require('../../cards');
require('../../table');
require('../tempo');
const G=globalThis.GD;

// A synthetic game made from two decks. The first 24 actions set up the
// counts using unrelated combinations. No replay files or player data.
function position(){
  const pool=Array.from({length:108},(_,i)=>i);
  const take=r=>pool.splice(pool.findIndex(c=>G.rank(c)===r&&(!G.wild(c,6))),1)[0];
  const group=(r,n)=>Array(n).fill(r);
  const actions=[
    group(2,4),group(3,4),null,group(4,4),null,null,null,group(7,5),
    group(9,5),null,null,null,group(12,6),null,null,group(13,6),
    null,null,null,[4,4,4,2,2],null,[5,5,5,2,2],null,null,
    group(5,4),[8,8,8,0],null,null,
    null,[3],[6],null,null,[15],null,null,null,[9,10,11,12,13],null,null
  ];
  const initial=[[],[],[],[]];
  const plays=actions.map((ranks,i)=>{
    if(!ranks)return null;
    const cards=ranks.map(r=>r?take(r):pool.splice(pool.indexOf(17),1)[0]);
    initial[i%4].push(...cards);
    return G.classify(cards,6)[0];
  });
  initial[0].push(...[7,9,9,10,11,11,11,11].map(take));
  for(const h of initial)h.push(...pool.splice(0,27-h.length));
  const g=G.begin({...G.deal(),initial,level:6,levels:[6,6],exposed:initial[0][0]});
  const until=step=>{
    while(g.history.length<step-1)G.step(g,plays[g.history.length]);
    return G.view(g);
  };
  return {g,until};
}

test('steps 29 and 41 close the same way but the holder has shed seven more cards',()=>{
  const {g,until}=position();
  const before=until(29);
  assert.deepEqual(before.counts,[8,14,27,7]);
  assert.equal(before.target.type,'bomb');
  assert.deepEqual(G.tempoFacts(before),['你若过牌，本圈立即结束，由下家领出下一圈（余 14 张）。']);
  assert.equal(G.step(g,null).turn,1);
  const later=until(41);
  assert.equal(later.target.type,'straight');
  assert.deepEqual(later.counts,[8,7,26,7]);
  assert.deepEqual(later.hand,before.hand);
  const fields=new Set(['seat','owner','target','history','finish','counts']);
  const restricted=new Proxy(later,{get(obj,key){
    assert.ok(fields.has(key),'unexpected access to '+String(key));
    return obj[key];
  }});
  assert.deepEqual(G.tempoFacts(restricted),[
    '你若过牌，本圈立即结束，由下家领出下一圈（余 7 张）。',
    '从第 29 步过牌至今，你的 8 张牌没变，下家从 14 张减到 7 张，少了 7 张。'
  ]);
  G.step(g,null);
  assert.equal(g.turn,1);
  assert.equal(g.target,null);
});

test('names are relative, the latest successful response resets the order, and earlier passes do not bind',()=>{
  const {until}=position();
  assert.match(G.tempoFacts(until(26))[0],/尚未结束.*下家、搭档.*上家领出/);
  assert.match(G.tempoFacts(until(27))[0],/尚未结束.*下家、搭档.*上家领出/);
  assert.match(G.tempoFacts(until(28))[0],/尚未结束.*等下家表态.*搭档领出/);
  // The holder has shed only one card since our first pass.
  const later=until(33);
  assert.equal(later.owner,2);
  assert.equal(G.tempoFacts(later).length,1);
  assert.match(G.tempoFacts(until(35))[0],/下家、搭档.*上家领出/);
  assert.equal(G.tempoFacts(until(37)).length,1);
});

test('an exhausted owner hands off to the partner only after the last active responder passes',()=>{
  const g=G.begin({...G.deal(),initial:[[1],[2,6],[3,7],[0]],exposed:0,level:6});
  G.step(g,G.classify([0],6)[0]);
  assert.match(G.tempoFacts(G.view(g))[0],/尚未结束.*下家、搭档.*下家接风/);
  G.step(g,G.classify([1],6)[0]);
  assert.deepEqual(g.finish,[3,0]);
  assert.match(G.tempoFacts(G.view(g))[0],/尚未结束.*等下家表态.*下家接风/);
  G.step(g,null);
  assert.match(G.tempoFacts(G.view(g))[0],/立即结束.*搭档已出完.*由你接风/);
  G.step(g,null);
  assert.equal(g.turn,2);
  assert.deepEqual(G.tempoFacts(G.view(g)),[]);
});

test('incomplete, inconsistent or out-of-turn views never claim a certain handover',()=>{
  const {until}=position(),v=until(29);
  for(const value of [undefined,null,{}, {...v,seat:2}, {...v,owner:0}, {...v,finish:[3]},
    {...v,history:v.history.slice(0,-1)}, {...v,target:v.history[0].move}, {...v,counts:[8,14,27]}])
    assert.deepEqual(G.tempoFacts(value),[]);
  for(const key of ['seat','owner','target','history','finish','counts'])
    assert.deepEqual(G.tempoFacts({...v,[key]:undefined}),[]);
});
