'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
for(const f of ['cards','table','player','coach','drill','share','compare','report'])require('../../'+f);
for(const f of ['structure','tutorial','public-clues','profile','abilities'])require('../'+f);
const G=globalThis.GD,A=G.abilities;
const exercise=(i,n)=>({id:'p-'+i,ts:i,dim:'shape',key:'min',label:'达到最少手数',n,d:1,note:'首次交卷'});
const quiz=(i,n=1,text='还剩几张大王？')=>({step:i,ts:10+i,guess:n,answer:1,kind:'记牌',text,ms:1100});
const live={id:'live',initial:[[],[],[],[]],quizzes:[quiz(0),quiz(0,0),quiz(1,0,'几张逢人配'),{...quiz(1),guess:null}],actions:[{}]};
const build=(extra={})=>A.build({records:[],...extra});
test('quiz and drill windows are independent, compare equal type aggregates, and only include first submissions',()=>{
  const exercises=Array.from({length:22},(_,i)=>exercise(i,i>=12?1:0));
  const p=build({limit:10,records:[live,{...live,parent:'other'},{...live,imported:true}],exercises});
  assert.equal(p.now.length,0);
  assert.deepEqual(p.dims[0].tests,{n:10,d:10});assert.deepEqual(p.dims[0].prior,{n:0,d:10});
  assert.deepEqual(p.dims[1].tests,{n:1,d:2});
  assert.deepEqual(p.dims[1].breakdown.map(q=>q.topic),['逢人配','大小王']);
  assert.equal(p.dims[1].seconds,'1.1');assert.equal(p.questions,12);
  assert.equal(A.rate(p.dims[3].primary),'—');
  assert.ok(!A.prompt(p,'memory').includes('最少手数 10/10'));
  assert.equal(build({exercises,limit:0}).questions,22);
  assert.notEqual(A.signature(p),A.signature(build({exercises,limit:20,records:[live]})));
});
function fixture(){
  const r={id:'fixture-long-uuid',number:10,level:11,levels:[11,2],exposed:2,
    initial:[[2,8,14],[9,16],[17,15],[25,32]],last:[],returns:[],quizzes:[],actions:[]};
  const g=G.begin(r);
  while(!g.result)G.step(g,G.moves(g.hands[g.turn],g.level,g.target)[0]||null,200,g.turn===0?'human':'standard');
  return r;
}
test('rolling games, topic excerpts and prompt scope use only seat zero and preceding public evidence',()=>{
  const game=fixture(),records=Array.from({length:16},(_,i)=>({...game,id:game.id+i,ended:i+1}));
  const review=()=>({summary:'先考虑配合。',steps:[{step:1,comment:'观察公开信息，保留牌权。'},{step:2,comment:'不要发送这个对手角度的牌权分析'}]});
  const p=build({limit:10,records,review});
  assert.equal(p.now.length,10);assert.equal(p.prev.length,6);assert.equal(p.reviewed,10);
  assert.equal(p.dims[3].lessons.length,10);
  const text=A.prompt(p);
  assert.match(text,/保留牌权/);assert.doesNotMatch(text,/不要发送|fixture-long-uuid/);
  assert.ok(text.length<24000);assert.ok(A.prompt(p,'tempo').includes('只分析这些维度（含样本不足的维度） 4。'));
  assert.notEqual(A.signature(p),A.signature(build({limit:10,records})));
});
test('AI responses need every requested dimension exactly once',()=>{
  const report=steps=>JSON.stringify({summary:'总结',steps:steps.map(step=>({step,comment:'评语'+step}))});
  assert.equal(A.parse(report([1,2,3,4,5,6]),'all').sections.team,'评语5');
  assert.equal(A.parse(report([3]),'reading').sections.reading,'评语3');
  for(const invalid of ['未生成',report([1,2,2,4,5,6]),report([1,2])])assert.throws(()=>A.parse(invalid,'all'),/保留/);
  assert.throws(()=>A.parse(report([2]),'shape'));
});
