'use strict';
const test=require('node:test'), assert=require('node:assert/strict');
for(const file of ['cards','table','drill','player','coach','share','report'])require('../../'+file);
require('../tempo');
require('../routes');
require('../lesson');
const {checkedDecision}=require('../ai'), G=globalThis.GD;
const copies=(rank,n)=>Array.from({length:n},(_,i)=>rank-2+13*(i%4)+54*Math.floor(i/4));
function choice(){
  const hand=[...copies(11,5),...copies(2,4),...copies(5,4),...copies(9,2),...copies(10,2),13+4,11,12+26,5+39];
  const target=G.classify(copies(7,3).concat(copies(8,3)),6).find(m=>m.type==='plate');
  return {hand,target,level:6,history:[]};
}
test('same physical-card correction in play and replay, raw rating retained',()=>{
  const v=choice();
  const move=G.moves(v.hand,6,v.target).find(m=>m.type==='bomb'&&m.rank===11&&m.cards.length===4&&m.cards.includes(17));
  const raw={move,reason:'model',choices:[{move,probability:1,score:0}],value:-0.2};
  const expected=structuredClone(raw);
  const coach=checkedDecision(v,raw);
  assert.deepEqual(raw,expected);
  assert.equal(coach.audit.apply,true);
  assert.deepEqual(coach.choices,raw.choices);
  assert.ok(coach.move.cards.every(c=>G.rank(c)===11));
  assert.deepEqual(coach.move,checkedDecision(v,{move}).move);
  assert.equal(coach.value,raw.value);
  assert.equal(checkedDecision(v,{move:null}).move,null);
  assert.equal(checkedDecision(v,{...raw,reason:'finish'}).move,move);
});
test('single-step evidence uses only public history, hand, target and level',()=>{
  const v=choice();
  for(const name of ['hands','record','move','policy','choices','candidates','result'])
    Object.defineProperty(v,name,{get(){throw Error('private or future field '+name)}});
  const text=G.turnEvidence(v);
  assert.match(text,/过牌/);
  assert.match(text,/♥6作J/);
  assert.equal(text.split('本地验算')[0].match(/4 炸 · J/g).length,2);
  assert.match(text,/用 ♥6 补 Q/);
  assert.doesNotMatch(text,/DanKS|实战选择|分差|首选/);
  assert.match(G.turnEvidence({...v,hand:[1]}),/唯一合法动作是过牌/);
  assert.match(G.turnEvidence({...v,target:null,hand:[0,1,2,3,17]}),/最多同时组成 1 副/);
});
test('full lesson keeps public plays, never consults the policy or the fallback suggestion',()=>{
  let n=5;
  const r=G.deal(null,()=>((n=n*16807%2147483647)/2147483647));
  const g=G.begin(r);
  while(!g.result)G.step(g,G.choose(G.view(g),'standard'),0,g.turn===0?'human':'standard');
  const rows=G.scanRecord(r,true,true).filter(a=>a.legalCount>1);
  assert.ok(rows.length);
  for(const row of rows)for(const key of ['policy','candidates'])Object.defineProperty(row,key,{get(){throw Error(key)}});
  const prompt=G.summaryText(r,rows,{independent:true});
  assert.doesNotMatch(prompt,/DanKS|网络首选|分差|偏好占比/);
  assert.ok(prompt.includes('只讲这些步数（含过牌） '+rows.map(a=>a.at+1).join('、')+'。'));
  assert.ok(prompt.length<=24000);
});

function disagreement(gap=6,prob=.85,pass=false){
  const play=G.classify([12],6)[0];
  const top=pass?play:null,move=pass?null:play;
  return {direct:true,legalCount:2,notes:[],move,candidates:[move,top],policy:{
    value:-3,reason:'model',move:top,choices:[
      {move:top,score:0,probability:prob},{move,score:-gap,probability:1-prob}
    ]
  }};
}
test('review reminders compare only ranked moves including voluntary passes, independent of value',()=>{
  for(const pass of [true,false]){
    const x=disagreement(6,.70,pass);
    assert.equal(G.reviewGrade(x).label,'疑问手');
    assert.equal(G.assess(x).kind,'normal');
    x.policy.value=3;
    assert.equal(G.reviewGrade(x).label,'疑问手');
    assert.equal(G.reviewGrade(disagreement(5.99,.96,pass)).label,'可商榷');
    assert.equal(G.reviewGrade(disagreement(1,.60,pass)).label,'可商榷');
    assert.equal(G.reviewGrade(disagreement(.99,.61,pass)).kind,'normal');
    assert.equal(G.reviewGrade(disagreement(20,.55,pass)).kind,'normal');
    for(const p of [{reason:'forced'},{error:true},{reason:'finish'},{choices:x.policy.choices.slice(0,1)},{move:x.move}]){
      assert.equal(G.reviewGrade({...x,policy:{...x.policy,...p}}).kind,'normal');
    }
    assert.equal(G.reviewGrade({...x,legalCount:1}).kind,'normal');
    assert.equal(G.reviewGrade({...x,forced:true}).kind,'forced');
    assert.equal(G.reviewGrade({...x,notes:[{kind:'error'}]}).kind,'error');
  }
});
test('no red flags for another copy, a suit swap, unknown score or a correction the user followed',()=>{
  for(const id of [12+54,12+13]){
    const x=disagreement();
    x.policy.move=x.policy.choices[0].move=G.classify([id],6)[0];
    assert.equal(G.reviewGrade(x).kind,'normal');
  }
  const x=disagreement();
  x.policy.choices[1].score=NaN;
  assert.equal(G.reviewGrade(x).kind,'normal');
  const v=choice();
  const move=G.moves(v.hand,6,v.target).find(m=>m.type==='bomb'&&m.rank===11&&m.cards.length===4&&m.cards.includes(17));
  const p=checkedDecision(v,{move,reason:'model',choices:[{move,score:0,probability:1},{move:null,score:-15,probability:0}]});
  assert.equal(G.reviewGrade({...x,move:p.move,policy:p}).kind,'normal');
  assert.equal(G.reviewGrade({...x,move,policy:p}).label,'可省配');
  assert.equal(G.reviewGrade({...x,move:null,policy:p}).label,'疑问手');
});

test('both four-J payments keep six hands and all 17 cards, with different uses of the saved heart',()=>{
  const v=choice(), before=structuredClone(v);
  const {plans,facts}=G.checkedRoutes(v);
  const j=plans.filter(p=>p.move?.rank===11&&p.move.type==='bomb'&&p.move.cards.length===4);
  assert.equal(j.length,2);
  for(const p of j){
    assert.equal(p.min,6);
    assert.equal(p.left.length,17);
    const natural=!p.move.cards.includes(17);
    assert.equal(p.left.filter(c=>G.rank(c)===11).length,natural?1:2);
    assert.equal(p.left.includes(17),natural);
  }
  assert.match(facts.join(''),/三连对.*补 Q.*10 到 A.*同一张逢人配只能用一次/);
  for(const p of plans){
    for(const layout of [p.groups,p.kept].filter(Boolean)){
      const ids=[...p.move?.cards||[],...layout.flatMap(m=>m.cards)];
      assert.deepEqual(ids.sort((a,b)=>a-b),v.hand.slice().sort((a,b)=>a-b));
      for(const m of layout)assert.ok(G.classify(m.cards,6).some(a=>G.compareKey(a)===G.compareKey(m)));
    }
  }
  assert.deepEqual(v,before);
});
test('ties preserve a natural bomb, no false minimum when the solver returns no proof',()=>{
  const v={hand:[5,...copies(9,2),8,...copies(11,4)],target:G.classify(copies(8,4),6)[0],level:6};
  const plans=G.checkedRoutes(v).plans;
  assert.equal(plans.length,2);
  const pass=plans.find(p=>p.move===null),play=plans.find(p=>p.move);
  assert.equal(pass.min,4);
  assert.ok(pass.groups.some(m=>m.type==='bomb'&&m.rank===11));
  assert.equal(play.min,3);
  assert.equal(G.planAfter(v,G.classify([5],6)[0]),null);
  assert.equal(G.planAfter({...v,target:null},null),null);
  assert.equal(G.planAfter(v,{...play.move,cards:[9,9,9,9]}),null);
  const f=G.partition;
  try{
    G.partition=()=>null;
    assert.equal(G.planAfter(v,null),null);
  }finally{G.partition=f}
});
test('verified full review uses action prefixes, with no rankings or future actions',()=>{
  let n=123;
  const r=G.deal(null,()=>((n=n*16807%2147483647)/2147483647)),g=G.begin(r);
  while(!g.result)G.step(g,G.choose(G.view(g),'standard'),0,g.turn===0?'human':'standard');
  const rows=G.scanRecord(r,true,true).filter(x=>x.legalCount>1).slice(0,6);
  for(const row of rows)for(const k of ['policy','candidates'])Object.defineProperty(row,k,{get(){throw Error(k)}});
  let count=0;
  const verify=(v,move)=>{
    const expected=G.view(G.restore(r,rows[count++].at));
    for(const k of Object.keys(v))assert.deepEqual(v[k],expected[k]);
    return G.compactEvidence(v,move);
  };
  const input=G.summaryText(r,rows,{independent:true,verify});
  assert.equal(count,rows.length);
  assert.ok(input.length<=24000);
  assert.match(input,/验算　/);
  assert.doesNotMatch(input,/DanKS|偏好分差/);
  const prefix={...r,actions:r.actions.slice(0,rows.at(-1).at+1)};
  assert.equal(input,G.summaryText(prefix,rows,{independent:true,verify:G.compactEvidence}));
});
test('prior text is an optional, bounded reference and can never become a hidden play',()=>{
  assert.equal(G.priorComparison(''),'');
  const ref=G.priorComparison('建议过牌。'+'手'.repeat(1600)+'后段不会显示');
  assert.match(ref,/建议过牌/);
  assert.doesNotMatch(ref,/后段不会显示/);
  assert.ok(ref.length<1350);
});

test('deep review only accepts requested steps and merges partial retries',()=>{
  for(const reply of ['',[1],'我建议先出单张','{"steps":[{"step":9,"comment":"只评了别家"}]}',
    '{"summary":"  ","steps":[{"step":0,"comment":" "}]}','{"summary":"字被截断']){
    assert.throws(()=>G.readDeepReport(reply,[0,4]),/未|没有/);
  }
  const first=G.readDeepReport('报告\n{"summary":"全局","steps":[{"step":"0","comment":"开局"},{"step":3,"comment":"其他玩家"}]}',[0,4]);
  assert.deepEqual(first,{summary:'全局',steps:[{step:0,comment:'开局'}]});
  const next=G.readDeepReport('{"steps":[{"step":4,"comment":"跟牌"},{"step":4,"comment":"补充"}]}',[0,4],first);
  assert.deepEqual(next,{summary:'全局',steps:[{step:0,comment:'开局'},{step:4,comment:'补充'}]});
  assert.throws(()=>G.readDeepReport('{}',[0,4],next));
});
test('the required steps on restart agree with each rotated player’s actual report prompt',()=>{
  let seed=945;
  const r=G.drill({level:6,tribute:'double',role:'give'},()=>((seed=seed*16807%2147483647)/2147483647));
  for(const {to} of G.begin(r).pending)r.returns.push({to,card:G.returnOptions(r.initial[to],6)[0]});
  const g=G.begin(r);
  while(!g.result)G.step(g,G.choose(G.view(g),'standard'),0,'auto-standard');
  for(let seat=0;seat<4;seat++){
    const view=G.rotateRecord(r,seat),rows=G.reviewDecisions(view,G.scanRecord(view,true,true));
    const expected=G.reviewSteps(view,rows);
    assert.deepEqual(G.reviewSteps(view,G.reviewDecisions(view)),expected);
    assert.ok(G.summaryText(view,rows,{independent:true}).includes('只讲这些步数（含过牌） '+expected.join('、')+'。'));
  }
});
