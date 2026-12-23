'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
require('../../cards');
require('../../table');
require('../decision-lessons');
const G=globalThis.GD;
const card=(r,i=0)=>r-2+13*(i%4)+54*Math.floor(i/4);
const copies=(r,n)=>Array.from({length:n},(_,i)=>card(r,i));
const move=(cards,type)=>G.classify(cards,6).find(m=>m.type===type);
const single=id=>move([id],'single');
const straight=(start,s)=>move(Array.from({length:5},(_,i)=>card(start+i,(s+i)%4)+54),'straight');
function check(v,actual){
  const old=structuredClone(v);
  for(const name of ['hands','record','policy','result','opening','future'])
    Object.defineProperty(v,name,{get(){throw Error('not public: '+name)},configurable:true});
  const lesson=G.decisionLesson(v,actual);
  assert.deepEqual(v,old);
  assert.ok(lesson);
  const {alternative,title,why,exercise,topic,priority}=lesson;
  assert.ok(title&&why&&topic&&exercise&&priority>0&&priority<=100);
  assert.doesNotMatch(why,/胜率|必胜|必赢|保证拿到/);
  assert.ok(G.legal({turn:0,hands:[v.hand],level:v.level,target:v.target},alternative));
  return lesson;
}

test('the last responder has a natural straight available despite a lower overlapping flush',()=>{
  const target=straight(2,2);
  const hand=[2,3,4,5,6].map(r=>card(r)).concat(card(7,2),card(8,2),card(9,3),card(10),card(11,3),card(14,2));
  const v={seat:2,owner:3,counts:[27,27,hand.length,12],level:6,hand,target,history:[
    {seat:3,move:move(copies(12,3),'triple')},{seat:0,move:null},{seat:1,move:null},{seat:2,move:null},
    {seat:3,move:target},{seat:0,move:null},{seat:1,move:null}]};
  const lesson=check(v,null);
  assert.equal(lesson.alternative.type,'straight');
  assert.equal(lesson.alternative.rank,11);
  assert.match(lesson.why,/下家已连续走了 8 张，还剩 12 张/);
  assert.match(lesson.why,/继续领牌/);
  assert.match(lesson.why,/保留♠2–6 同花顺/);
  assert.equal(G.decisionLesson({...v,owner:0},null),null);
  assert.equal(G.decisionLesson({...v,hand:[card(3)]},null),null);
  assert.doesNotMatch(check({...v,history:v.history.slice(0,-1)},null).why,/继续领牌/);
});

test('compare proven counts after a wild bomb and an intact natural bomb, without simulations',t=>{
  const hand=[...copies(8,3),card(6,1),card(10),card(11),card(12,3),...copies(14,5),card(4)];
  const target=move(copies(3,2),'pair');
  const v={hand,level:6,target,seat:2,finish:[1]},actual=move(hand.slice(0,4),'bomb');
  const solver=t.mock.method(G,'partition');
  const lesson=check(v,actual);
  assert.ok(solver.mock.callCount()<=5);
  assert.equal(lesson.alternative.rank,14);
  assert.equal(lesson.alternative.cards.length,5);
  assert.match(lesson.why,/防双下/);
  assert.match(lesson.why,/9 张最少 5 手.*8 张最少 3 手/);
  assert.match(lesson.why,/♥6 补 9/);
  assert.match(lesson.why,/8–Q/);
  assert.equal(G.decisionLesson({...v,hand:actual.cards},actual),null);
  solver.mock.mockImplementation(()=>null);
  assert.equal(G.decisionLesson(v,actual),null);
});

test('a known high transfer is useful until its recipient plays the same face from either deck',()=>{
  const c=card(9,3),hand=[card(3),card(9),card(11)];
  const v={seat:3,counts:[4,13,27,3],hand,level:6,target:null,history:[],
    exchanges:[{from:1,to:0,card:c,back:card(7)}]};
  const actual=single(hand[0]);
  const lesson=check(v,actual);
  assert.match(lesson.why,/♦9/);
  assert.equal(lesson.alternative.rank,9);
  assert.equal(G.decisionLesson(v,lesson.alternative),null);
  assert.equal(G.decisionLesson({...v,history:[{seat:0,move:single(c+54)}]},actual),null);
  assert.match(check({...v,history:[{seat:1,move:single(c+54)}]},actual).why,/♦9/);
  assert.equal(G.decisionLesson({...v,exchanges:[]},actual),null);
});

test('an unknown last card is a conditional risk, not an inferred face',()=>{
  const hand=[card(3),...copies(10,2)];
  const v={seat:0,counts:[3,1,18,19],level:6,hand,target:null,history:[]};
  const lesson=check(v,single(hand[0]));
  assert.equal(lesson.alternative.type,'pair');
  assert.match(lesson.why,/若下家/);
  assert.doesNotMatch(lesson.why,/进还贡/);
});

test('holding a bomb while an opponent runs multiple hands can be a reasonable choice',()=>{
  const target=move([...copies(10,2),...copies(11,2),...copies(12,2)],'pairs');
  const hand=[...copies(8,4),...copies(3,2),card(4),card(9)];
  const v={seat:0,owner:3,counts:[8,19,14,11],hand,level:6,target,
    history:[{seat:3,move:straight(4,2)},{seat:0,move:null},{seat:1,move:null},
      {seat:2,move:null},{seat:3,move:target}]};
  const lesson=check(v,null);
  assert.equal(lesson.alternative.type,'bomb');
  assert.ok(lesson.priority<70);
  assert.match(lesson.why,/过牌保留 .*合理选择/);
  assert.match(lesson.why,/可领/);
  assert.equal(G.decisionLesson({...v,history:v.history.slice(-1)},null),null);
});

test('a voluntary pass can let a partner finish or retain the wind',()=>{
  const hand=[card(9),card(11),...copies(7,4)];
  const v={hand,seat:1,owner:3,counts:[10,6,9,0],target:single(card(4)),level:6,history:[]};
  const lesson=check(v,null);
  assert.match(lesson.why,/你接风/);
  assert.match(check({...v,counts:[10,6,9,4]},null).why,/对家能继续领牌/);
  const rival=check({...v,owner:0,counts:[1,6,9,4]},null);
  assert.equal(rival.alternative.rank,9);
  assert.match(rival.why,/上家还剩 1 张/);
  assert.equal(G.decisionLesson({...v,owner:0,counts:[1,6,9,4],hand:copies(7,4)},null),null);
});
