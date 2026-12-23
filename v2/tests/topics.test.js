'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
for(const file of ['cards','table','player','coach','drill','share','compare','report'])require('../../'+file);
for(const file of ['strategy','tempo','routes','lesson','public-clues','opening-plans','decision-lessons','tutorial','structure','topics'])require('../'+file);
const G=globalThis.GD;

function start(hand,level=6,exclude=[]) {
  let seed=708;
  const r=G.deal(null,()=>((seed=seed*16807%2147483647)/2147483647));
  const deck=r.initial.flat().filter(c=>!hand.includes(c));
  hand=hand.concat(deck.filter(c=>!G.wild(c,level)&&!exclude.includes(G.rank(c))).slice(0,27-hand.length));
  const rest=deck.filter(c=>!hand.includes(c));
  r.initial=[hand,rest.slice(0,27),rest.slice(27,54),rest.slice(54)];
  r.level=level;r.levels=[level,level];r.exposed=hand.find(c=>!G.wild(c,level));
  return G.begin(r);
}
function play(g,cards,type,rank){
  const move=G.classify(cards,g.level).find(m=>m.type===type&&(!rank||rank===m.rank));
  assert.ok(move);G.step(g,move,100,'human');
}
function review(r){
  return G.reviewTopics(r,G.scanRecord(r,true,true),G.reviewStructure(r));
}
test('two identical hearts are separate, including use as a printed rank and an unused copy',()=>{
  const g=start([0,17,71]);
  play(g,[71],'single');
  const {wilds}=review(g.record);
  assert.deepEqual(wilds.map(x=>[x.id,x.at]),[[71,0],[17,null]]);
  assert.match(wilds[0].usage,/级牌本点/);
  assert.match(wilds[1].usage,/未打出/);
  for(const x of wilds)assert.ok(x.alternative&&x.why);
});
test('same rank with a declared different suit is a substitution, and two substitutions stay distinct',()=>{
  const g=start([0,1,2,3,17,71]);
  play(g,[0,1,2,17,71],'flush',6);
  const {wilds}=review(g.record);
  assert.deepEqual(wilds.map(x=>x.at),[0,0]);
  assert.match(wilds[0].usage,/作 ♠5/);
  assert.match(wilds[1].usage,/作 ♠6/);
});
test('the same natural bomb can save a wild without changing strength',()=>{
  const g=start([9,22,35,48,17]);
  play(g,[9,22,35,17],'bomb');
  const [x]=review(g.record).wilds;
  assert.match(x.usage,/4 张 J 炸.*作 J/);
  assert.match(x.alternative,/4 张 J 炸/);
  assert.doesNotMatch(x.alternative,/♥6/);
});
test('a natural substitution can be costly if it breaks a straight flush',()=>{
  // Make the spade four the only natural four and keep the other ranks
  // available in different suits for a regular straight.
  const game=start([0,1,2,3,4,13,40,22,29,43],11,[4]);
  play(game,[13,40,22,29,43],'straight',6);
  const [wild]=review(game.record).wilds;
  assert.match(wild.why,/保住了天然 ♠2–6 同花顺/);
  assert.match(wild.alternative,/♠4/);
});
test('topics have distinct global anchors and survive exchanging hidden cards',()=>{
  const g=start([0,1,2,3,4,17,71]);
  while(!g.result)G.step(g,G.choose(G.view(g),'standard'),300,g.turn===0?'human':'standard');
  for(const s of [0,1,2,3]){
    const r=G.rotateRecord(g.record,s),rows=G.scanRecord(r,true,true),structure=G.reviewStructure(r);
    const report=G.reviewTopics(r,rows,structure), {topics,wilds}=report;
    assert.equal(G.reviewTopics(r,rows,structure),report);
    assert.ok(topics.length>=2&&topics.length<=3);
    assert.equal(new Set(topics.map(x=>x.at)).size,topics.length);
    for(const t of topics){
      assert.equal(r.actions[t.at].seat,0);
      assert.ok(t.title&&t.why&&t.exercise);
      assert.doesNotMatch(t.why,/undefined|NaN|null/);
    }
    for(const x of wilds)if(x.at!==null)assert.ok(r.actions[x.at].move.cards.includes(x.id));
    const prefix=structuredClone(r);
    prefix.actions.length=rows[0].at+1;
    delete prefix.result;
    const before=review(prefix),seen=new Set([prefix.exposed,...prefix.actions.flatMap(a=>a.move?.cards||[])]);
    const a=prefix.initial[1].findIndex(c=>!seen.has(c)),b=prefix.initial[3].findIndex(c=>!seen.has(c));
    [prefix.initial[1][a],prefix.initial[3][b]]=[prefix.initial[3][b],prefix.initial[1][a]];
    assert.deepEqual(review(structuredClone(prefix)),before);
  }
});
test('empty reviews do not fabricate a decision or a wildcard',()=>{
  assert.deepEqual(G.reviewTopics(null,[]),{topics:[],wilds:[]});
  assert.deepEqual(review(start([0,1]).record),{topics:[],wilds:[]});
});
