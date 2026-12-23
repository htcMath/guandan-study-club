// The default single-step request is built without a recorded move, any
// policy data, or the rest of the deal. The same view produces the same facts.
(() => {
  'use strict';
  const G=globalThis.GD;
  const face=c=>('♠♥♣♦'[G.suit(c)]||'')+G.face(G.rank(c));
  const label=(m,level)=>!m?'过牌':G.describe(m)+'［'+m.cards.map((c,i)=>
    face(c)+(G.wild(c,level)?'作'+G.face(m.as[i]):'')).join(' ')+'］';
  const special=m=>['bomb','kings','flush'].includes(m.type);
  function options(view){
    const {hand,level,target}=view;
    const legal=G.moves(hand,level,target);
    // For a broad free lead include examples that leave intact groups, plus
    // a contrasting example per shape. Do not imply this is a ranking.
    const cost=m=>{
      const touched=new Set(m.cards.map(G.rank));
      const split=[...touched].filter(r=>hand.some(c=>!m.cards.includes(c)&&G.rank(c)===r));
      return split.length+2*m.cards.filter(c=>G.wild(c,level)).length;
    };
    const groups=new Map();
    for(const m of legal){
      if(!groups.has(m.type))groups.set(m.type,[]);
      groups.get(m.type).push(m);
    }
    const moves=target?[null]:[];
    for(const group of groups.values()){
      if(legal.length<=20||group.length<=2)moves.push(...group);
      else{
        const stable=group.map(m=>({m,cost:cost(m)})).sort((a,b)=>a.cost-b.cost);
        const first=stable[0].m;
        const other=group.find(m=>first.type==='bomb'&&first.cards.length===m.cards.length&&
          first.rank===m.rank&&m.cards.some(c=>G.wild(c,level))&&m!==first)||
          stable.find(e=>e.m!==first&&e.m.rank!==first.rank)?.m||stable[1].m;
        moves.push(first,other);
      }
    }
    return {moves,partial:moves.length<legal.length+Number(!!target)};
  }
  function turnEvidence(view,checked=undefined){
    const {moves,partial}=options(view);
    const lines=[G.countingFacts(view).summary];
    if(moves.length===1)return [...lines,'唯一合法动作是'+label(moves[0],view.level)+'，只解释规则。'].join('\n');
    const acts=moves.map(m=>label(m,view.level)).sort();
    lines.push((partial?'部分合法示例，可另选':'合法打法示例')+'，按文字排列，未作优劣排序。',acts.join(' / '));
    const runs=G.handFlushes(view.hand,view.level);
    if(runs.length)lines.push('手中同花顺举例，可能共用实体牌，最多同时组成 '+G.maxFlushes(view.hand,view.level).length+' 副。'+
      runs.slice(0,4).map(m=>label(m,view.level)).join(' / '));
    const proof=G.evidenceLines(view,checked||G.checkedRoutes(view));
    if(proof.length)lines.push('本地验算，以下只列部分路线，排列顺序不代表建议。',...proof);
    if(view.target&&moves.some(m=>m&&special(m)))
      lines.push('先判断要不要争这一轮，把过牌也纳入比较。出炸后若拿回牌权，具体领什么？另一家再压时还剩什么？同点同长度的炸弹威力一样，分开比较能否省配与是否该炸。');
    else if(!view.target)
      lines.push('比较两种起手各能清掉哪些难走的牌。一轮后若失去牌权，还要靠什么接回？若要分两轮领出，说明第二次机会从哪来。');
    return lines.join('\n');
  }
  // These are navigation hints based on a single pre-action policy. No
  // future values, simulated outcomes or other players' replies enter here.
  const strong=6, moderate=1, high=.70, clear=.60;
  G.reviewLegend='红色「疑问手」表示实战比网络首选低至少 '+strong+' 分，且首选偏好至少 '+Math.round(high*100)+'%。橙色「可商榷」的门槛为 '+moderate+' 分和 '+Math.round(clear*100)+'%。这是筛选提醒，不能当成胜率损失。「明确失误」由规则单独判定。';
  function reviewGrade(row){
    const base=G.assess(row),p=row.policy;
    if(row.forced||row.legalCount<=1||!p||p.error||p.reason==='forced'||
       !p.choices?.length||base.kind==='error'||base.kind==='problem')return base;
    const {index,match,top}=G.policyMatch(p,row.move);
    const same=(a,b)=>G.compareKey(a)===G.compareKey(b);
    const final=Object.hasOwn(p,'move')?p.move:top.move;
    if(same(final,row.move)||p.reason==='finish')return base;
    if(p.audit?.apply&&index===0){
      if(base.kind==='risk')return base;
      return {...base,kind:'risk',label:'可省配',reason:p.audit.reason};
    }
    if(index<1||!Number.isFinite(match.score)||!Number.isFinite(top.score)||
      !Number.isFinite(top.probability)||top.probability>1)return base;
    // Distinct suits, packs or payment cards alone do not establish a
    // strategic disagreement. The separate audit covers wildcard savings.
    if(row.move&&[top.move,final].some(m=>m&&G.describe(m)===G.describe(row.move)))return base;
    const gap=top.score-match.score;
    const red=gap>=strong&&top.probability>=high;
    if(!red&&(gap<moderate||top.probability<clear||base.kind==='risk'))return base;
    const label=red?'疑问手':'可商榷';
    const reason='DanKS 对实战的偏好分比原始首选低 '+gap.toFixed(2)+'。'+
      (p.audit?.apply?'用牌已另行复核，分差仍按原始排序。':'')+
      '这手值得对比，分差不能换算成实际掉分。';
    return {...base,kind:red?'problem':'risk',label,reason,policyGap:gap};
  }
  Object.assign(G,{turnEvidence,reviewGrade});
})();
