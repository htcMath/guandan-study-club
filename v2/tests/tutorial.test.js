'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
for(const file of ['cards','table','player','coach','drill','share','compare','report'])require('../../'+file);
for(const file of ['strategy','tempo','routes','lesson','public-clues','opening-plans','decision-lessons','tutorial','structure'])require('../'+file);
const G=globalThis.GD,T=G.tutorial;

function synthetic(){
  let seed=178;
  const r=G.deal(null,()=>((seed=seed*16807%2147483647)/2147483647));
  const g=G.begin(r);
  while(!g.result)G.step(g,G.choose(G.view(g),'standard'),300,g.turn===0?'human':'standard');
  return r;
}
test('study and coaching prompt use only the public prefix, preserving turn IDs and question',()=>{
  const r=synthetic(), rows=G.scanRecord(r,true,true);
  const first=rows.find(x=>x.legalCount>1);
  const preview=record=>{
    const subset=G.scanRecord(record,true,true).filter(x=>x.at<=first.at);
    const chosen=G.reviewDecisions(record,subset);
    const teaching=T.briefing(record,subset,'刚才我为什么没看到这条顺子？');
    return G.summaryText(record,chosen,{independent:true,verify:G.compactEvidence,teaching});
  };
  const prompt=preview(r);
  const prefix=structuredClone(r);
  prefix.actions.length=first.at+1;
  delete prefix.result;
  assert.equal(preview(prefix),prompt);
  assert.ok(prompt.includes('刚才我为什么没看到这条顺子'));
  assert.match(prompt,/开局理牌/);
  assert.match(prompt,/关键决策/);
  assert.match(prompt,/下次练什么/);
  assert.ok(prompt.includes('只讲这些步数（含过牌） '+(first.at+1)+'。'));
  assert.doesNotMatch(prompt,/DanKS|summary 最多 150 字|下家的手牌/);
  assert.ok(prompt.length<=24000);
  // Exchange two unseen cards. Neither the opening explanation nor the
  // response suggestions may change.
  const seen=new Set([prefix.exposed,...prefix.actions.flatMap(x=>x.move?.cards||[])]);
  const a=prefix.initial[1].findIndex(c=>!seen.has(c)),b=prefix.initial[3].findIndex(c=>!seen.has(c));
  [prefix.initial[1][a],prefix.initial[3][b]]=[prefix.initial[3][b],prefix.initial[1][a]];
  assert.equal(preview(prefix),prompt);
});
test('the generated review is stable on every rotated seat and each proof is bound to a legal response',()=>{
  const r=synthetic();
  for(let seat=0;seat<4;seat++){
    const view=G.rotateRecord(r,seat),rows=G.scanRecord(view,true,true);
    const study=T.study(view,rows);
    assert.equal(T.study(view,rows),study);
    assert.equal(study.start.plans[0].groups.flatMap(m=>m.cards).length,27);
    assert.ok(study.main.length<=3);
    for(const lesson of study.all)assert.ok(G.legal(G.restore(view,lesson.at),lesson.alternative));
    const prompt=G.summaryText(view,G.reviewDecisions(view,rows),{independent:true,verify:G.compactEvidence,teaching:T.briefing(view,rows,'x'.repeat(300))});
    assert.ok(prompt.length<=24000);
    assert.match(prompt,/x{300}/);
    assert.ok(prompt.includes('只讲这些步数（含过牌） '+G.reviewSteps(view,G.reviewDecisions(view,rows)).join('、')+'。'));
  }
});
function closing(pool,n){
  // Artificial reduced position, no card IDs or actions from a real deal.
  const hand=[8,21,34,47,0,1,2,3,4,9,22,38];
  const cards=Array.from({length:108},(_,i)=>i).filter(x=>!pool.includes(x)&&!hand.includes(x));
  const history=cards.map(c=>({seat:3,move:{type:'single',rank:G.rank(c),cards:[c],as:[G.rank(c)]}}));
  const v={seat:0,level:14,finish:[3],history,hand,counts:[hand.length,n,pool.length-n,0],target:history.at(-1).move,exchanges:[]};
  const m=G.classify(hand.slice(0,4),14)[0];
  return [v,m];
}
test('a closing certificate checks every plausible reply, rejects a possible finish and larger bomb',()=>{
  const [v,m]=closing([6,19,7,20,11,24,37,10],3);
  const proof=T.closingLine(v,m);
  assert.equal(proof.total,56);
  assert.deepEqual(proof.order.map(x=>x.type),['bomb','pair','flush','single']);
  assert.equal(T.closingLine({...v,finish:[]},m),null);
  assert.equal(T.closingLine({...v,counts:[12,2,6,0]},m),null);
  assert.equal(T.closingLine(...closing([11,24,37,50,6,19,41],4)),null);
  assert.equal(T.closingLine(...closing([25,7,20,11,24],3)),null);
  assert.equal(T.closingLine(v,{...m,rank:14}),null);
});
