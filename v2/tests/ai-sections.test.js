'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
for(const file of ['cards','table','player','coach','drill','share','compare','report'])require('../../'+file);
const G=globalThis.GD;
const blank={opening:'',turns:'',training:'',overview:''};

test('the saved report stays plain text and can be split after a partial retry',()=>{
  const summary='开局理牌　保留 ♥Q。\n\n关键决策　第 4 步先不拆 K。\n\n下次练什么　数大牌。';
  const first=G.readDeepReport(JSON.stringify({summary,steps:[{step:0,comment:'还小牌。'}]}),[0,4]);
  const saved=G.readDeepReport('{"steps":[{"step":4,"comment":"先过。"}]}',[0,4],first);
  assert.deepEqual(G.reviewSections(saved.summary),{
    opening:'保留 ♥Q。',turns:'第 4 步先不拆 K。',training:'数大牌。',overview:''
  });
  assert.deepEqual(saved,{summary,steps:[{step:0,comment:'还小牌。'},{step:4,comment:'先过。'}]});
});

test('legacy text, incomplete and repeated sections keep their content',()=>{
  for(const empty of [null,undefined,{},'  '])assert.deepEqual(G.reviewSections(empty),blank);
  const old='开局理牌时先找顺子。\n第 4 步才是关键决策。';
  assert.deepEqual(G.reviewSections(old),{...blank,overview:old});
  const partial='旧讲评\r\n## 一、开局理牌\r\n留一手。\r\n还有一对。\r\n**关键决策：** 第 7 步。\r\n【关键决策】第 9 步。';
  assert.deepEqual(G.reviewSections(partial),{...blank,overview:'旧讲评',opening:'留一手。\n还有一对。',turns:'第 7 步。\n\n第 9 步。'});
  assert.deepEqual(G.reviewSections('**开局理牌**：**保留顺子**\\n\\n### 下次练什么: 数 K < 3'),{
    ...blank,opening:'**保留顺子**',training:'数 K < 3'
  });
});

test('deep comparison requests verifiable card evidence within the original teaching lengths',()=>{
  const r=G.deal(null,()=>.63),g=G.begin(r);
  while(!r.actions.some(a=>a.seat===0)){
    const move=g.target?null:G.classify([g.hands[g.turn][0]],g.level)[0];
    G.step(g,move,1,'auto-standard');
  }
  const prompt=G.summaryText(r,[{at:r.actions.length-1}],{independent:true,teaching:'教学素材'});
  assert.match(prompt,/先深入比较.*验证.*精炼结论/);
  assert.match(prompt,/开局理牌　.*同花顺.*普通顺子.*炸弹.*逢人配.*代价/);
  assert.match(prompt,/进还贡.*公开牌.*推测.*失效/);
  assert.match(prompt,/炸与不炸.*晚一轮.*条件/);
  assert.match(prompt,/关键残局.*总数.*扣除.*余张.*算例/);
  assert.match(prompt,/下次练什么　.*小题.*核对/);
  assert.match(prompt,/350–750 字/);
  assert.match(prompt,/140–320 字/);
  assert.doesNotMatch(prompt,/思维链|内部推理过程/);
});

test('long teaching prompts preserve the JSON example, decision IDs and public perspective for every seat',()=>{
  const r=G.deal(null,()=>.63),game=G.begin(r);
  while(!game.result){
    const move=game.target?null:G.classify([game.hands[game.turn][0]],game.level)[0];
    G.step(game,move,1,'auto-standard');
  }
  for(let seat=0;seat<4;seat++){
    const view=G.rotateRecord(r,seat);
    const rows=view.actions.flatMap((a,at)=>a.seat===0?[{at,legalCount:2}]:[]);
    const prompt=G.summaryText(view,rows,{independent:true,teaching:'教学材料'.repeat(8000),verify:()=>'证明'.repeat(200)});
    const ids=G.reviewSteps(view,rows);
    assert.ok(prompt.length<=24000);
    assert.ok(prompt.includes('只讲这些步数（含过牌） '+ids.join('、')+'。'));
    assert.doesNotMatch(prompt,/DanKS|下家的手牌|上家的手牌|搭档的手牌/);
    assert.match(prompt,/每条 comment .*说明为什么/);
    const sample=JSON.parse(prompt.match(/格式 (\{.*\})。/)[1]);
    assert.equal(sample.steps[0].step,ids[0]);
    assert.match(sample.summary,/^开局理牌　.+\n\n关键决策　.+\n\n下次练什么　.+$/);
    const sections=G.reviewSections(sample.summary);
    assert.ok(sections.opening&&sections.turns&&sections.training&&!sections.overview);
  }
});
