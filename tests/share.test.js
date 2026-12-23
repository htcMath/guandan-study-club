'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
require('../cards.js');
require('../table.js');
require('../drill.js');
require('../share.js');
const G=globalThis.GD;
function rng(seed) {
  return ()=> (seed=(Math.imul(seed,1664525)+1013904223)>>>0)/2**32;
}
function fixture(record=G.deal(null,rng(9)),length=8) {
  const initial=G.begin(record);
  for (const {to} of initial.pending)
    record.returns.push({to,card:G.returnOptions(initial.hands[to],initial.level)[0]});
  const game=G.begin(record);
  Object.assign(record,{first:game.first,exchanges:game.exchanges,resist:game.resist,
    strength:'advanced',revision:9});
  while(!game.result && game.history.length<length) {
    const move=G.moves(game.hands[game.turn],game.level,game.target)[0]||null;
    G.step(game,move,58,game.turn===0?'human':'advanced');
  }
  if (game.result) record.ended=Date.now();
  return game;
}

test('blind questions reveal only public events and my own hand, with independent opt-ins',()=>{
  const g=fixture();
  const at=G.restore(g.record,1);
  const text=G.askText(at);
  assert.ok(text.includes('我的手牌'));
  assert.ok(text.includes('共 1 步'));
  assert.ok(!text.includes(at.record.id));
  assert.doesNotMatch(text,/下家的手牌|对家的手牌|上家的手牌|实战选择|暂时选中/);
  const altered=structuredClone(at);
  [altered.hands[1],altered.hands[2]]=[altered.hands[2],altered.hands[1]];
  altered.record.actions=altered.record.actions.slice(0,1);
  delete altered.record.initial;
  assert.equal(G.askText(altered),text);
  const known=G.askText(at,{all:true});
  assert.match(known,/下家的手牌/);
  assert.doesNotMatch(known,/实战选择/);
  assert.notEqual(G.askText(altered,{all:true}),known);
  const actual=G.askText(at,{actual:true,question:'该如何配合对家？'});
  assert.match(actual,/这一步的实战选择/);
  assert.doesNotMatch(actual,/下家的手牌/);
  assert.ok(actual.endsWith('该如何配合对家？\n'+G.shortAnswerFormat));
  assert.match(G.askText(at,{selection:at.hands[0].slice(0,2)}),/暂时选中/);
  assert.doesNotMatch(G.askText(at,{selection:at.hands[1].slice(0,2)}),/暂时选中/);
});

test('single decisions put public evidence and the original question before the compact phone template',()=>{
  const at=G.restore(fixture().record,1);
  const context='可选 ♠K 与 ♥7\n示例数值 -0.34 与 +1.2%';
  const question='请详细解释为什么要留 ♥7，分两段说明。';
  const text=G.askText(at,{context,question});
  assert.ok(text.endsWith([context,question,G.shortAnswerFormat].join('\n')));
  assert.ok(text.indexOf('我的手牌')<text.indexOf(context));
  assert.doesNotMatch(text,/下家的手牌|对家的手牌|上家的手牌|实战选择/);
  const format=G.shortAnswerFormat;
  assert.match(format,/以问题为准/);
  assert.match(format,/220–350 字.*原理/);
  assert.match(format,/只有一个合法动作.*一句话/);
  assert.match(format,/不用 Markdown、表格/);
  assert.match(format,/全角空格.*不加冒号/);
  assert.match(format,/共用一张牌/);
  assert.match(format,/三家合计/);
  const lines=format.split('\n').slice(-4);
  assert.deepEqual(lines.map(x=>x.slice(0,3)),['建议　','取舍　','记牌　','变招　']);
  for(const line of lines)assert.doesNotMatch(line,/[:：]|　\s/);
  assert.ok(G.askText(at).endsWith(format));
});

test('the public sequence includes the actual wildcard, its interpretation and passes',()=>{
  const r=G.drill({level:7,tribute:'none'},rng(21));
  const opening=[12,25,38,18], rest=Array.from({length:108},(_,i)=>i).filter(c=>!opening.includes(c));
  r.initial=[opening.concat(rest.slice(0,23)),rest.slice(23,50),rest.slice(50,77),rest.slice(77)];
  r.exposed=12;
  const g=G.begin(r);
  G.step(g,G.classify(opening,7).find(m=>m.type==='bomb'));
  G.step(g,null);
  const text=G.askText(g);
  assert.match(text,/♥7（配作A）/);
  assert.match(text,/下家　过牌/);
  assert.match(text,/轮到对家/);
  assert.match(text,/我出过 1 手，余 23 张/);
  assert.deepEqual(G.validateRecord(r).actions,r.actions);
});

test('full deal, next deal, and a partially played branch can be imported into a new local namespace',()=>{
  const done=fixture(undefined,432);
  assert.ok(done.result);
  const next=fixture(G.deal(done,rng(15)));
  const branch=G.branch(done.record,4);
  for (const g of [done,next,branch]) {
    const r=g.record, before=structuredClone(r);
    const clean=G.validateRecord(JSON.stringify(r));
    assert.notEqual(clean.id,r.id);
    assert.deepEqual(clean.parent,r.parent);
    assert.deepEqual(clean.result,r.result);
    assert.deepEqual(G.restore(clean).hands,g.hands);
    assert.deepEqual(clean.actions,r.actions);
    assert.equal(clean.revision,1);
    clean.initial[0].length=0;
    clean.actions[0].move.cards.length=0;
    assert.deepEqual(r,before);
  }
  const text=G.askText(done);
  assert.match(text,/本副已结束/);
  assert.match(text,/报 [1-9]/);
});

test('both directions of tribute, resistance and random practice records survive a round trip',()=>{
  for (const tribute of ['single','double','resist','none','random']) {
    for (const role of ['give','take','other','any']) {
      if (role==='other'&&tribute!=='single') continue;
      if ((tribute==='none'||tribute==='random') && role!=='any') continue;
      const r=G.drill({level:10,number:6,tribute,role},rng(3));
      const game=fixture(r);
      const imported=G.validateRecord(r);
      assert.deepEqual(imported.drill,r.drill);
      assert.deepEqual(imported.returns,r.returns);
      assert.deepEqual(imported.exchanges,r.exchanges);
      assert.equal(G.askText(G.restore(imported)),G.askText(game));
    }
  }
});

test('player marks and quiz prompts are revalidated against the historical step',()=>{
  const g=fixture();
  g.record.marks=[3,0];
  for (let i=0;i<96;i++) {
    const step=Math.floor(i/12);
    const q=G.question(G.restore(g.record,step),i);
    g.record.quizzes.push({...q,step,ts:Date.now(),ms:200,guess:1});
  }
  const clean=G.validateRecord(g.record);
  assert.deepEqual(clean.quizzes,g.record.quizzes);
  assert.deepEqual(clean.marks,g.record.marks);
  g.record.quizzes[3].answer++;
  assert.throws(()=>G.validateRecord(g.record));
});

test('malformed imports and illegal actions are rejected before storage',()=>{
  const source=fixture(G.drill({level:5,tribute:'double',role:'take'},rng(9)),432).record;
  const bad=[
    r=>{r.version=2}, r=>{r.id='<bad>'}, r=>{r.unrecognized=true}, r=>{r.strength='invalid'},
    r=>{r.initial[2][0]=r.initial[0][0]}, r=>{r.initial[1].pop()}, r=>{r.level='5'},
    r=>{r.initial[3][0]=108}, r=>{r.last.reverse()}, r=>{r.first=(r.first+1)%4},
    r=>{r.drill.level=10},r=>{r.drill.tribute='single'},r=>{r.returns.pop()},
    r=>{r.returns[1]=r.returns[0]},r=>{r.exchanges[0].card=-1},
    r=>{r.actions[0].actor='<bad>'}, r=>{r.actions[0].ms=-1},r=>{r.actions[0].move=null},
    r=>{r.actions[0].move.as[0]=-1},r=>{r.actions[0].move.rank=17},
    r=>{r.actions[0].move.cards[0]=r.initial[(r.first+1)%4][0]},
    r=>{r.actions[1].seat=r.actions[0].seat},r=>{r.actions[1].trick++},
    r=>{r.actions.push(r.actions[0])},r=>{r.marks=[0,0]},r=>{r.result.gain=0},
    r=>{r.result.finish.reverse()},r=>{r.actions[0].move.extra='unexpected'},
    r=>{r.parent={id:'bad id',at:0}},r=>{r.actions.length=433}
  ];
  for (const alter of bad) {
    const modified=structuredClone(source);
    alter(modified);
    assert.throws(()=>G.validateRecord(modified),String(alter));
  }
  for (const value of [null,undefined,{},'not-json','[]',true,123,'{}'])
    assert.throws(()=>G.validateRecord(value));
});

test('flush guesses survive import and cannot supply forged answers or explanations',()=>{
  const g=fixture();
  g.record.quizzes=Array.from({length:40},(_,i)=>({...G.flushQuestion(g,i),step:g.history.length,ts:10,ms:4,guess:i%2}));
  assert.deepEqual(G.validateRecord(g.record).quizzes,g.record.quizzes);
  g.record.quizzes[17].answer^=1;
  assert.throws(()=>G.validateRecord(g.record));
  g.record.quizzes[17].answer^=1;g.record.quizzes[9].note='incorrect';
  assert.throws(()=>G.validateRecord(g.record));
});
