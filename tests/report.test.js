
'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
for(const module of ['cards','player','table','share','compare','coach','report'])require('../'+module);
const G=globalThis.GD;
function sample(){
  let seed=189;
  const r=G.deal(null,()=>((seed=seed*16807%2147483647)/2147483647)),g=G.begin(r);
  while(!g.result){
    const v=G.view(g);
    G.step(g,G.choose(v),100,g.turn===0?'human':'standard');
  }
  return r;
}
test('analysis uses exactly the human decisions and their pre-action views',async()=>{
  const r=sample(),snap=JSON.stringify(r),rows=G.scanRecord(r);
  assert.ok(rows.length>1);
  assert.deepEqual(rows.map(d=>d.at),r.actions.flatMap((a,i)=>a.actor==='human'?[i]:[]));
  for(const row of rows) {
    const g=G.restore(r,row.at);
    assert.equal(g.turn,0);
    assert.equal(row.candidates[0],r.actions[row.at].move);
    const legal=G.moves(g.hands[g.turn],g.level,g.target);
    assert.equal(row.legalCount,legal.length+Number(!!g.target));
    assert.equal(row.forced,!!g.target&&!legal.length&&!row.move);
    assert.equal(row.defend,[1,3].includes(g.finish[0]));
    if(row.legalCount>1)assert.ok(row.candidates.length>=2);
    assert.equal(new Set(row.candidates.map(G.compareKey)).size,row.candidates.length);
    for(const m of row.candidates)assert.ok(G.legal(g,m));
  }
  await G.evaluateReport(r,rows.slice(-2));
  for(const row of rows.slice(-2)){
    assert.equal(row.out.samples,24);
    assert.equal(row.head,row.out.results[0].wins/24);
    assert.equal(row.net,row.out.results[0].net/24);
    const {losses,wins}=row.out.results[0];
    assert.equal(24,wins+losses.reduce((a,b)=>a+b,0));
    assert.equal(row.safe,1-losses[2]/24);
    assert.ok(row.gap>=0);
  }
  assert.equal(JSON.stringify(r),snap);
});
test('whole-deal prompts omit private metadata and other hands',()=>{
  const r=sample(),rows=G.scanRecord(r),text=G.summaryText(r,rows);
  assert.ok(text.includes('我的手牌'));
  for(const secret of [r.id,'下家的手牌','上家的手牌','对家的手牌','本副已结束'])assert.ok(!text.includes(secret));
  assert.ok(text.includes(rows.map(x=>x.at+1).join('、')));
  const prefix=structuredClone(r);
  prefix.actions.length=rows.at(-1).at+1;
  assert.equal(G.summaryText(prefix,rows),text);
});
test('commentary can only attach to the human decisions in this review',()=>{
  const rows=[{at:3},{at:8}],raw='~~~json\\n{"summary":"回顾","steps":[{"step":4,"comment":"评语"},{"step":7,"comment":"错误"}]}\\n~~~';
  const out=G.parseComments(raw,rows);
  assert.deepEqual([...out.notes],[[4,'评语']]);
  assert.equal(out.summary,'回顾');
  assert.equal(G.parseComments('纯文字',rows).summary,'纯文字');
});

const single=id=>G.classify([id],7)[0];
function position(top,mine,logged){
  const r={...G.deal(),level:7,initial:[mine,[13,14],[15,16],top],exposed:top[0]??mine[0]};
  const g=G.begin(r);
  if(top.length)G.step(g,single(top[0]),0,'standard');
  G.step(g,logged,0,'human');
  return G.scanRecord(r)[0];
}
test('the sole forced action is a pass, distinct from a voluntary pass or a lone legal lead',()=>{
  const row=position([12],[1,3],null);
  assert.ok(row.forced && row.defend);
  assert.equal(row.legalCount,1);
  assert.deepEqual(row.candidates,[null]);
  assert.deepEqual(G.assess(row),{kind:'forced',label:'要不起',alt:0,metric:'safe',change:null});
  const lead=position([],[3],single(3));
  assert.equal(lead.legalCount,1);
  assert.equal(lead.forced,false);
  assert.equal(G.assess(lead).kind,'good');
});

test('when all advice agrees, contrast a pass with the cheapest natural reply or another lead',t=>{
  const mine=[2,4,6,8,9];
  let actual=null;
  t.mock.method(G,'choose',()=>actual);
  t.mock.method(G,'diagnose',()=>[]);
  const pass=position([1,11],mine,actual);
  assert.ok(!pass.defend && !pass.forced);
  assert.deepEqual(pass.candidates,[null,single(2)]);
  actual=single(4);
  const follow=position([1,11],mine,actual);
  assert.deepEqual(follow.candidates,[actual,null]);
  const lead=position([],mine,actual);
  assert.equal(lead.candidates.length,2);
  assert.ok(lead.candidates[1]);
  assert.notEqual(G.compareKey(actual),G.compareKey(lead.candidates[1]));
});

function assessedRow(wins,net){
  return {notes:[],defend:false,candidates:[single(1),single(3)],out:{samples:24,results:[
    {wins:12,net:-12,losses:[0,12,0]},{wins,net,losses:[24-wins,0,0]}
  ]}};
}
test('problems require a large paired improvement without regression on the other metric',()=>{
  const row=assessedRow(17,-12);
  row.head=0.01;row.gap=7;row.delta=0.95;
  const before=structuredClone(row);
  assert.deepEqual(G.assess(row),{kind:'problem',label:'问题手',alt:1,metric:'head',change:5/24});
  assert.deepEqual(row,before);
  assert.deepEqual(G.assess(assessedRow(14,12)),
    {kind:'problem',label:'问题手',alt:1,metric:'net',change:1});
  assert.equal(G.assess(assessedRow(17,-13)).kind,'normal');
  assert.equal(G.assess(assessedRow(11,12)).kind,'normal');
  assert.equal(G.assess(assessedRow(15,-12)).kind,'tip');
  assert.equal(G.assess(assessedRow(12,0)).kind,'tip');
  assert.equal(G.assess(assessedRow(14,-1)).kind,'normal');
  assert.equal(G.assess({candidates:[null],notes:[]}).change,null);
});

test('rule risks keep their own candidate even when a different line wins the net comparison',()=>{
  const row={defend:true,candidates:[single(1),single(3),single(5)],
    notes:[{kind:'risk',alternative:single(5)}],
    out:{samples:24,results:[
      {wins:0,losses:[18,0,6],net:-36},
      {wins:0,losses:[24,0,0],net:-24},
      {wins:0,losses:[0,24,0],net:-48}
    ]}};
  assert.deepEqual(G.assess(row),{kind:'risk',label:'风险',alt:2,metric:'safe',change:0.25});
  row.notes=[];
  assert.deepEqual(G.assess(row),{kind:'problem',label:'问题手',alt:1,metric:'safe',change:0.25});
  row.notes=[{kind:'tip',alternative:single(3)},{kind:'error',alternative:single(5)}];
  assert.equal(G.assess(row).kind,'error');
  assert.equal(G.assess(row).alt,2);
  delete row.out;
  assert.equal(G.assess(row).alt,2);
  assert.equal(G.assess(row).change,null);
});

test('a rule alternative can itself be a pass and zero-sample rows have no estimated change',()=>{
  const row=assessedRow(12,-12);
  row.candidates.push(null);
  row.notes=[{kind:'tip',alternative:null}];
  row.out.samples=0;
  assert.deepEqual(G.assess(row),{kind:'tip',label:'建议',alt:2,metric:'head',change:null});
});


test('the network distinguishes absent moves, another suit, equivalent packs, passes, and declared ranks',()=>{
  const p={choices:[{move:null,probability:.7,score:0},{move:single(1),probability:.3,score:-.85}]};
  assert.equal(G.policyMatch(p,null).index,0);
  assert.equal(G.policyMatch(p,single(55)).match.score,-.85);
  const altSuit=G.policyMatch(p,single(14));
  assert.equal(altSuit.index,-1);
  assert.equal(altSuit.match,undefined);
  assert.equal(altSuit.similar,p.choices[1]);
  assert.equal(G.policyMatch(p,single(2)).similar,undefined);
  const [low,high]=G.classify([1,2,3,4,18],7).filter(m=>m.type==='flush');
  assert.equal(G.policyMatch({choices:[{move:low}]},high).index,-1);
});
test('direct review uses no endgame rollout and never converts simulation gaps or low preference into errors',t=>{
  const r=sample(),choose=G.choose;
  const spy=t.mock.method(G,'choose',(v,mode)=>choose(v,mode));
  const rows=G.scanRecord(r,true);
  assert.ok(rows.length);
  assert.ok(spy.mock.calls.every(c=>c.arguments[1]!=='advanced'));
  const row={...assessedRow(24,24),direct:true,margin:-40,choice:1e-10};
  assert.equal(G.assess(row).kind,'normal');
  row.notes=[{kind:'error'}];
  assert.equal(G.assess(row).kind,'error');
  assert.equal(G.assess({...assessedRow(12,12),out:{samples:0,results:[]}}).kind,'unknown');
});

test('single-decision evidence is independent of the actual choice, marks, simulation and later values',()=>{
  const policy={reason:'finish',move:single(12),value:-.345,choices:[
    {move:null,probability:.8,score:0},{move:single(12),probability:.2,score:-1.386}
  ]};
  const hidden=()=>assert.fail('read information outside the policy');
  const row={policy,get move(){return hidden()},get candidates(){return hidden()},get out(){return hidden()}};
  const text=G.comparisonText(row,7);
  assert.match(text,/偏好不是胜率/);
  assert.match(text,/局面值 -0\.34/);
  assert.match(text,/优先一手走完.*♠A/);
  assert.match(text,/网络首选 过牌.*80\.0%/);
  assert.match(text,/♠A.*20\.0%.*-1\.39/);
  assert.doesNotMatch(text,/实战|未选择|标记/);
  assert.equal(text,G.comparisonText({policy,move:single(2),candidates:[single(1)]},7));
  assert.match(G.comparisonText({policy:{reason:'forced',move:null,choices:[]}},7),/合法动作.*过牌/);
  assert.equal(G.comparisonText({policy:{error:true}},7),'');
  assert.equal(G.comparisonText(undefined,7),'');
});

function exchangeRecord(pay) {
  const r={...G.deal(),level:7,levels:[7,7],exposed:null,
    ...(pay?{initial:[[31,5,12,18],[0,1],[52,3],[2,4]],last:[1,3],tributeCard:5,
      returns:[{to:1,card:0},{to:3,card:2}]}:
      {initial:[[0,2,12],[53,6],[1,3],[7,11]],last:[0,2],returns:[{to:0,card:0},{to:2,card:3}]})};
  const g=G.begin(r);
  r.exchanges=g.exchanges;
  return r;
}
test('opening advice shares the short answer template while full reviews only format JSON content',()=>{
  const question='请详细说明不同花色的取舍。';
  for(const pay of [true,false]){
    const r=exchangeRecord(pay);
    assert.ok(G.exchangeText(r,{question}).endsWith(question+'\n'+G.shortAnswerFormat));
    assert.ok(G.exchangeText(r,{actual:false}).endsWith(G.shortAnswerFormat));
  }
  const played=sample();
  for(const text of [G.summaryText(exchangeRecord(true),[]),G.summaryText(played,G.scanRecord(played,true))]){
    assert.match(text,/只返回合法 JSON 对象/);
    assert.match(text,/summary 最多 150 字/);
    assert.match(text,/comment 关键步最多 180 字，一般步最多 60 字/);
    assert.match(text,/仅适用于 summary 和 comment/);
    assert.match(text,/Markdown、表格/);
    assert.doesNotMatch(text,/建议　|取舍　|变招　|按以下三行|220–350 字/);
    const example=JSON.parse(text.match(/格式 (\{.*\})。/)[1]);
    assert.ok(example.summary && example.steps[0].comment);
    assert.ok(Number.isInteger(example.steps[0].step));
  }
});
test('a payment prompt is blind to both returns, the other payment and any future actions',()=>{
  const r=exchangeRecord(true);
  const blind=G.exchangeText(r,{actual:false});
  assert.match(blind,/第 0 步.*进贡/);
  assert.match(blind,/可选进贡牌面 ♣7、♠7/);
  assert.doesNotMatch(blind,/实战|♠2|♠4|小王/);
  const text=G.exchangeText(r,{question:'保留哪种花色？'});
  assert.match(text,/实战进贡 ♠7/);
  assert.match(text,/保留哪种花色/);
  assert.doesNotMatch(text,/♠2|♠4|小王/);
  const alternate=exchangeRecord(true);
  alternate.tributeCard=31;
  alternate.returns=[{to:1,card:1},{to:3,card:4}];
  alternate.exchanges=G.begin(alternate).exchanges;
  assert.equal(G.exchangeText(alternate,{actual:false}),blind);
  for(const s of [1,2,3])Object.defineProperty(r.initial,s,{get(){assert.fail('read another hand')}});
  Object.defineProperty(r,'actions',{get(){assert.fail('read subsequent play')}});
  assert.equal(G.exchangeText(r,{actual:false}),blind);
});
test('a return prompt includes public payments, never a simultaneous return',()=>{
  const r=exchangeRecord(false);
  const blind=G.exchangeText(r,{actual:false});
  assert.match(blind,/下家向我进贡 大王/);
  assert.match(blind,/上家向搭档进贡 ♠K/);
  assert.match(blind,/可选还贡牌面 ♠2、♠4/);
  assert.doesNotMatch(blind,/实战|♠5/);
  assert.match(G.exchangeText(r),/实战还贡 ♠2/);
  assert.doesNotMatch(G.exchangeText(r),/♠5/);
  assert.equal(G.exchangeText(sample()),'');
  assert.equal(G.exchangeText({...r,exchanges:[{from:1,to:2,card:53,back:1}]}),'');
});
test('a separate opening comment must be explicitly allowed and precede any post-exchange context',()=>{
  const r=exchangeRecord(true),g=G.begin(r);
  while(g.turn!==0)G.step(g,g.target?null:single(g.hands[g.turn][0]),42,'standard');
  G.step(g,null,78,'human');
  const rows=G.scanRecord(r,true), prompt=G.summaryText(r,rows);
  const [opening,after]=prompt.split('【出牌阶段】');
  assert.match(opening,/第 0 步.*进贡/);
  assert.doesNotMatch(opening,/♠2|♠4|小王/);
  assert.match(after,/还贡 ♠4/);
  assert.ok(after.includes('0、'+(rows[0].at+1)));
  const raw=JSON.stringify({steps:[{step:0,comment:'开局建议'},{step:rows[0].at+1,comment:'出牌建议'},
    {step:1,comment:'不能写入他人步骤'}]});
  assert.deepEqual([...G.parseComments(raw,rows).notes],[[rows[0].at+1,'出牌建议']]);
  assert.deepEqual([...G.parseComments(raw,rows,true).notes],[[0,'开局建议'],[rows[0].at+1,'出牌建议']]);
  assert.equal(G.parseComments(raw,[{at:-1}]).notes.size,0);
  assert.doesNotMatch(G.summaryText(r,[]),/♠4|小王/);
});

test('whole review separates actual preference, absent suit choices, forced turns and fallback alternatives',()=>{
  const r={...G.deal(),level:7,initial:[[0,1,13],[2,3],[4,6],[9,12]],exposed:0};
  const g=G.begin(r);
  G.step(g,single(0),99,'human');
  const [row]=G.scanRecord(r,true);
  row.policy={reason:'model',move:single(1),value:.25,choices:[
    {move:single(1),probability:.6,score:0},{move:single(13),probability:.4,score:-.41}
  ]};
  row.candidates=[row.move,single(13)];
  const absent=G.summaryText(r,[row]);
  assert.match(absent,/实战 ♠2/);
  assert.match(absent,/实战未入围（同型异牌）/);
  assert.match(absent,/首选及候选 ♠3.*60\.0%/);
  assert.match(absent,/条件性反例.*何时实战更优/);
  assert.match(absent,/不要盲从模型/);
  row.policy.choices[1].move=single(0);
  assert.match(G.summaryText(r,[row]),/实战第 2 名.*40\.0%/);
  row.policy={error:true};
  assert.match(G.summaryText(r,[row]),/DanKS 未评估.*本地备选.*♥2/);
  row.policy={reason:'forced',choices:[],move:row.move};
  assert.match(G.summaryText(r,[row]),/唯一合法动作/);
});

test('a long round keeps every step, the response contract and network evidence under the prompt budget',()=>{
  const r=G.deal(null,()=>.63);
  r.exposed=r.initial[1].find(c=>G.rank(c)<15&&!G.wild(c,r.level));
  const g=G.begin(r),rows=[];
  while(!g.result){
    const move=g.target?null:G.classify([g.hands[g.turn][0]],g.level)[0];
    if(g.turn===0){
      const choices=G.moves(g.hands[0],g.level,g.target).slice(0,10)
        .map((m,i)=>({move:m,probability:.1,score:-i}));
      rows.push({at:g.history.length,move,candidates:[move],policy:{choices,reason:'model'}});
    }
    G.step(g,move,1,g.turn===0?'human':'standard');
  }
  const prompt=G.summaryText(r,rows);
  assert.ok(prompt.length<=24000);
  assert.ok(prompt.includes(rows.map(r=>r.at+1).join('、')));
  assert.ok(prompt.includes('网络首选及候选'));
  assert.ok(prompt.includes('"comment"'));
});

test('single-hand comparison checks actual vs model on the current hand, including a pass',()=>{
  const level=7,hand=[0,1,2,3,4,19];
  const play=G.classify([19],level)[0];
  const row={move:play,candidates:[play],policy:{choices:[{move:null}]}};
  const before=JSON.stringify(row);
  const text=G.routeText({hand,level},row);
  assert.match(text,/余 5 张，最多 1 副同花顺，最少 1 手/);
  assert.match(text,/过牌 后，余 6 张/);
  assert.doesNotMatch(G.routeText({hand,level},row,false),/过牌/);
  assert.equal(G.routeText({hand,level},{...row,forced:true}),'');
  assert.equal(JSON.stringify(row),before);
});

test('the extra replies against Q are exactly the unseen kings, not all held by the next player',()=>{
  const level=9,hand=[8,22,23,24,11,65,12,20,53,107,52];
  const play=(ids,type)=>G.classify(ids,level).find(x=>!type||x.type===type);
  const v={seat:0,level,hand,counts:[11,14,7,26],history:[
    {seat:2,move:play([78,37])},{seat:1,move:play([66,51])},{seat:3,move:null},
    {seat:1,move:play([3,4,74,6,7],'flush')},{seat:2,move:play([61])},{seat:2,move:play([33,46])}
  ]};
  const queen=play([23]),king=play([24]);
  const options=[queen,king],m=G.countingFacts(v,options);
  assert.match(m.summary,/K 3\/2\/3/);
  assert.match(m.summary,/9 1\/5\/2/);
  assert.match(m.summary,/含 0 张逢人配/);
  assert.match(m.lines.join(''),/单压 ♥Q 的有 11 张.*单压 ♥K 的有 8 张.*3 张 K/);
  assert.deepEqual(m,G.countingFacts({...v,hands:[[0],[15],[16],[17]],result:{team:1}},[king,queen]));
  const comparison=G.routeText(v,{move:king,candidates:[king,queen]});
  assert.match(comparison,/仍能组成天然 10–A 顺子/);
  assert.match(comparison,/♥9 作 Q/);
  assert.doesNotMatch(comparison,/出 ♥[KQ] 后，出/);
  const ranked=G.countingFacts({...v,level:13},[queen,king]);
  assert.doesNotMatch(ranked.lines.join(''),/相差 3 张 K/);
});
