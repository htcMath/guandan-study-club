// A teaching point is a comparison, not a verdict. Use only the player's
// view immediately before this turn, plus the action being reviewed.
(() => {
  'use strict';
  const G=globalThis.GD;
  const {rank,face,suit,wild,power}=G;
  const print=c=>('♠♥♣♦'[suit(c)]||'')+face(rank(c));
  const cards=(m,level)=>m.cards.map((c,i)=>print(c)+
    (wild(c,level)&&rank(c)!==m.as[i]?'作'+face(m.as[i]):'')).join(' ');
  const name=m=>m.type==='bomb'?m.cards.length+' 张 '+face(m.rank)+' 炸':
    m.type==='flush'?'♠♥♣♦'[m.suit]+face(m.rank-4)+'–'+face(m.rank)+' 同花顺':
    G.describe(m).replace(' · ',' ');
  const left=(h,m)=>h.filter(c=>!m.cards.includes(c));
  const bombs=m=>['bomb','flush','kings'].includes(m.type);
  const run=m=>['straight','pairs','plate'].includes(m.type);
  const count=(h,r,l)=>h.filter(c=>!wild(c,l)&&rank(c)===r).length;
  const special=(m,l)=>m.cards.some(c=>wild(c,l));
  const naturalRuns=(h,l)=>G.handFlushes(h,l).filter(m=>!special(m,l));

  // A received face is still guaranteed if its recipient has never played
  // that printed face. A matching play from *either* deck ends our certainty.
  function knownCard(v,seat){
    for(const x of v.exchanges||[]){
      const c=x.to===seat?x.card:x.from===seat?x.back:null;
      if(c==null||x.back==null)continue;
      if(!v.history.some(a=>a.seat===seat&&a.move?.cards.some(t=>t%54===c%54)))return c;
    }
    return null;
  }
  function nextPlayer(v,actual){
    const {seat,counts,hand,level,target}=v;
    const down=(seat+1)%4,n=counts[down];
    if(!n||n>6||target&&v.owner===(seat+2)%4)return null;
    const c=knownCard(v,down);
    if(c==null&&n!==1||c!=null&&power(rank(c),level)<=power(actual.rank,level))return null;
    const moves=G.moves(hand,level,target);
    // A known high card can be kept out by an equal or higher single.
    // With one unknown card, changing the shape is more informative.
    const safe=m=>m.type!=='single'||c!=null&&power(m.rank,level)>=power(rank(c),level);
    const flush=naturalRuns(hand,level).length;
    const cost=m=>{
      const rest=left(hand,m);
      if(!rest.length)return -100;
      const split=m.cards.some(t=>count(hand,rank(t),level)>=4&&count(rest,rank(t),level));
      return Number(bombs(m))*50+Number(special(m,level))*8+
        Number(split)*30+Number(flush&&!naturalRuns(rest,level).length)*15+
        Number(m.type!=='single'&&c!=null)*8-m.cards.length;
    };
    const alt=moves.filter(safe).map(m=>({m,cost:cost(m)})).sort((a,b)=>a.cost-b.cost)[0]?.m;
    if(!alt)return null;
    const risk=c==null?'若下家仅剩的牌更大，就能直接走完。':
      '下家进还贡时拿到的 '+print(c)+' 还没出过，能压住你的 '+print(actual.cards[0])+'。';
    const option=alt.type==='single'?'用 '+print(alt.cards[0])+' 能挡住这张牌。':
      '换成'+name(alt)+'，下家就不能只用一张牌接。';
    return {title:n===1?'小心下家最后一张':'出单前先核对进还贡',
      topic:'进还贡记牌',priority:n===1?95:67,alternative:alt,
      why:'下家还剩 '+n+' 张。'+risk+option,
      exercise:'记下下家收到的牌。准备出单张时，先回忆这张牌是否已经出现。'};
  }

  // Compare a voluntary pass to one legal reply. In particular, passing can
  // be useful when it gives the partner a lead or preserves the wind.
  function shortHand(v){
    const {seat,owner,hand,target,counts,level}=v;
    if(owner==null||owner===seat||counts[owner]>6)return null;
    const partner=owner===(seat+2)%4,n=counts[owner];
    if(!partner&&!n)return null;
    const moves=G.moves(hand,level,target);
    if(!moves.length||moves.some(m=>m.cards.length===hand.length))return null;
    const flush=naturalRuns(hand,level).length;
    const simple=m=>!special(m,level)&&!bombs(m)&&m.cards.every(c=>
      rank(c)<15&&count(hand,rank(c),level)===m.cards.filter(x=>rank(x)===rank(c)).length)&&
      (!flush||naturalRuns(left(hand,m),level).length);
    const reply=moves.filter(simple).sort((a,b)=>power(a.rank,level)-power(b.rank,level))[0];
    if(partner){
      const alt=reply||moves.find(m=>!bombs(m))||moves[0];
      const next=n?'对家还剩 '+n+' 张。若无人再接，对家能继续领牌。':
        '对家刚走完。若其他人也过，就由你接风，下一轮可自由领牌。';
      return {title:n?'把领牌机会留给对家':'接风前先别抢对家',topic:'搭档配合',priority:n?37:52,
        alternative:alt,why:next+'你能用'+name(alt)+'压住对家，但过牌可以把这手留到下一轮。'+
          (n?'若对手接过去，再判断是否需要抢回来。':''),
        exercise:'对家占着牌权时，先看他还剩几张。若他已出完，想好接风后第一手怎么领。'};
    }
    if(!reply)return null;
    const who=owner===(seat+1)%4?'下家':'上家';
    return {title:'对手快走完时，别漏看普通接法',topic:'争夺牌权',priority:n===1?64:49,
      alternative:reply,why:who+'还剩 '+n+' 张，若没人再接，'+who+'可以继续领牌。用 '+cards(reply,level)+
        ' 能压住'+name(target)+'，无需动炸或用配。代价是现在就用掉这手，后面未必能再接回来。',
      exercise:'若对手只剩几张，先想他再领一次能不能走完，再看自己有没有合适的接法。'};
  }

  function bombWindow(v,legal,reply,pressure){
    const {level,hand,target}=v;
    const alt=legal.find(m=>m.type==='bomb'&&!special(m,level)&&m.cards.length===count(hand,m.rank,level))||
      legal.find(m=>m.type==='flush'&&!special(m,level));
    if(!alt||alt.cards.length===hand.length)return null;
    const rest=left(hand,alt);
    const lead=G.moves(rest,level).filter(m=>run(m)&&!special(m,level))
      .find(m=>naturalRuns(left(rest,m),level).length)||G.partition(rest,level)?.find(m=>!bombs(m));
    if(!lead)return null;
    const backup=naturalRuns(left(rest,lead),level)[0];
    let cost='手里没有更大的'+({straight:'顺子',plate:'钢板',pairs:'三连对'})[target.type]+'。';
    if(reply){
      const split=reply.split.find(x=>x.n>=4);
      cost='用'+name(reply.m)+' 来接，要拆开 '+split.n+' 张 '+face(split.rank)+
        (special(reply.m,level)?'，还要动用逢人配':'')+'。';
    }
    return {title:'过牌留炸，还是现在打断？',priority:55,topic:'炸牌时机',alternative:alt,
      why:pressure+cost+'过牌保留 '+name(alt)+' 是合理选择。若用它抢回牌权，可领'+
        name(lead)+(backup?'，留'+name(backup)+'应对反压':'')+'。',
      exercise:'想炸时先说出下一手领什么，再看打掉这副炸弹后还有什么能收回牌权。'};
  }
  function passedRun(v){
    const {hand,level,owner,seat,counts,target,history}=v;
    if(owner==null||owner%2===seat%2||!counts[owner])return null;
    const who=owner===(seat+1)%4?'下家':'上家';
    const legal=G.moves(hand,level,target);
    if(!legal.length||legal.some(m=>m.cards.length===hand.length))return null;
    const runs=legal.filter(m=>m.type===target.type);
    // A choice that retains a natural flush may be a much better teaching
    // example than the lowest legal straight. Never count overlapping runs
    // as independent bombs.
    const hasFlush=naturalRuns(hand,level).length>0;
    const examples=runs.map(m=>{
      const rest=left(hand,m);
      const split=[...new Set(m.cards.filter(c=>!wild(c,level)).map(rank))]
        .filter(r=>count(rest,r,level)>0).map(r=>({rank:r,n:count(hand,r,level)}));
      const keep=hasFlush&&naturalRuns(rest,level)[0];
      const score=(hasFlush&&!keep?15:0)+split.reduce((s,x)=>s+(x.n>=4?24:1),0)+
        m.cards.filter(c=>wild(c,level)).length*6;
      return {m,split,keep,score:rest.length?score:-1};
    }).sort((a,b)=>a.score-b.score||a.m.rank-b.m.rank);
    const n=counts[owner];
    let passes=0,streak=0,played=0;
    for(let i=history.length-1;i>=0;i--){
      const a=history[i];
      if(!a.move){if(!streak)passes++;continue}
      if(a.seat!==owner)break;
      streak++;played+=a.move.cards.length;
    }
    const final=passes+1===counts.filter(k=>k>0).length-1;
    const pressure=(streak>=2?who+'已连续走了 '+played+' 张，':who)+'还剩 '+n+' 张。'+
      (final?'你再过，'+who+'就能继续领牌。':'');
    if(!examples.length||examples.every(e=>e.split.some(x=>x.n>=4)))
      return streak>=2&&n>6?bombWindow(v,legal,examples[0],pressure):null;
    const {m,split,keep}=examples.find(e=>!e.split.some(x=>x.n>=4));
    const splitText=split.map(x=>x.n+' 张 '+face(x.rank)).join('、');
    const cost=split.length?'代价是拆开 '+splitText+'。':'';
    const keepText=keep?'，还能保留'+name(keep):'';
    return {title:'先看能否用'+({straight:'顺子',pairs:'三连对',plate:'钢板'})[target.type]+'接回来',
      topic:'争夺牌权',priority:Math.min(89,61+(final?11:0)+(streak>=2?8:0)+(n<=12?10:0)),
      alternative:m,why:pressure+'用 '+cards(m,level)+' 就能接住'+name(target)+keepText+'。'+cost+
        '能接住这一手，不代表一定能拿到牌权。',
      exercise:'准备过牌时先数对手还剩几张，再找一手不用炸就能接的牌。'};
  }

  // Limit the search to a few intact natural bombs and flushes. Compare
  // only proven minima. If the bounded solver times out, skip the claim.
  function wildBomb(v,actual){
    const {hand,level,target}=v;
    const natural=G.moves(hand,level,target).filter(m=>bombs(m)&&!special(m,level)&&
      (m.type!=='bomb'||m.cards.length===count(hand,m.rank,level)));
    if(!natural.length)return null;
    const old=left(hand,actual),before=G.partition(old,level);
    if(!before||before.length<2)return null;
    const examples=natural.sort((a,b)=>Number(b.type==='bomb')-Number(a.type==='bomb')||
      b.cards.length-a.cards.length).slice(0,4);
    let best;
    for(const m of examples){
      const rest=left(hand,m),plan=G.partition(rest,level);
      if(!plan||!plan.length||plan.length>=before.length)continue;
      const connected=plan.find(a=>run(a)&&special(a,level));
      if(!best||plan.length<best.plan.length||plan.length===best.plan.length&&connected&&!best.connected)
        best={m,plan,rest,connected};
    }
    if(!best)return null;
    const {m,plan,rest,connected}=best;
    const saved=connected?connected.cards.flatMap((c,i)=>wild(c,level)?
      [print(c)+' 补 '+face(connected.as[i])]:[]).join('、'):'';
    const link=connected?'留配后可用 '+saved+'，接成'+name(connected)+'。':'';
    const spread=plan.length<=5?'可排为'+plan.map(name).join('、')+'。':'';
    const defend=v.finish?.length===1&&v.finish[0]%2!==v.seat%2?'对方已拿头游，这里要防双下。':'';
    return {title:connected?'这张配还能连成'+name(connected):'换一种炸法，少留 '+(before.length-plan.length)+' 手',
      priority:before.length-plan.length>=2?97:81,topic:'逢人配与收官',alternative:m,
      why:defend+'实战用 '+name(actual)+'，余 '+old.length+' 张最少 '+before.length+' 手。改用天然 '+name(m)+
        '，余 '+rest.length+' 张最少 '+plan.length+' 手。'+link+spread+
        '手数按能连续领牌计算，能否收回牌权还要看对手的应牌。',
      exercise:'先把逢人配从炸弹里拿出来，找它能补的顺子或连对。再比较两种炸法各剩几手。'};
  }
  G.decisionLesson=(v,actual)=>{
    if(!v?.hand?.length||actual?.cards.length===v.hand.length)return null;
    if(actual&&bombs(actual)&&special(actual,v.level))return wildBomb(v,actual);
    if(!Number.isInteger(v.seat)||!v.counts||!Array.isArray(v.history))return null;
    if(!actual&&v.target)return run(v.target)&&v.owner%2!==v.seat%2?passedRun(v):shortHand(v);
    if(actual?.type==='single')return nextPlayer(v,actual);
    return null;
  };
})();
