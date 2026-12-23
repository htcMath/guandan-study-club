// Local observations from completed games in the player's original seat.
// A fraction describes what happened in a stated set of opportunities. It
// does not estimate intent, win probability or the value of a decision.
(() => {
  'use strict';
  const G=globalThis.GD,cache=new WeakMap();
  const mine=a=>a?.seat===0&&a.actor==='human';
  const completed=r=>r?.id&&r.result&&!r.parent&&!r.observer&&!r._room?.observer&&
    !r.imported&&!r._imported&&!r.demo&&!r._demo&&
    !['demo','import','imported'].includes(r.source)&&Array.isArray(r.actions)&&r.actions.some(mine);
  const time=r=>r.ended??r.created??0;
  function profileDeals(records){
    const byId=new Map();
    for(const r of records){
      if(!completed(r))continue;
      const prior=byId.get(r.id);
      if(!prior||time(r)>time(prior)||time(r)===time(prior)&&r.revision>prior.revision)byId.set(r.id,r);
    }
    return [...byId.values()].sort((a,b)=>time(b)-time(a));
  }

  function newMetrics(){
    const row=(key,label,note)=>({key,label,n:0,d:0,note,examples:[]});
    return {
      shape:[
        row('openingCost','首次出牌增加手数','手里仍有 27 张牌时，首次实际出牌使最少手数增加的副数。过牌不算首出。'),
        row('leadCost','领牌增加手数','主动领牌时，计入本手后最少手数增加的次数。假定能连续领牌，未算出的局面略过。'),
        row('followCost','跟牌增加手数','跟牌时，计入本手后最少手数增加的次数。过牌不计，拆牌也可能换到牌权。'),
        row('wildAlternative','用配时也有天然组合','用逢人配的出牌中，能改用同型、同点、同长度天然牌的次数。还要看会拆掉什么。')
      ],
      memory:[
        row('quizCards','点数记牌答对','已答的王、级牌、逢人配和大牌数量题。跳过及揭开遮罩均不计。'),
        row('quizCount','他家余牌答对','已答的其他三家手牌张数题。可先记各家打出的总张数。')
      ],
      reading:[
        row('quizBomb','炸弹张数答对','已答的外面某点数加逢人配的张数题。三家合计不一定集中在一家。'),
        row('quizFlush','同花顺判断答对','已答的同花顺题。核对断点、花色和剩余逢人配。'),
        row('knownSingle','对手明牌可压的领单','领出单张时，对手仍有一张可压住它的已知牌。只看进还贡及亮牌，送牌给对家也可能这样出。'),
        row('topSingle','外面无更大单张','实际打出的单张里，扣除手牌和已出牌后，外面没有更大单张的次数。未计炸弹。')
      ],
      tempo:[
        row('answerBomb','能炸对手时出炸','对手在大且手里能炸的决策中，实际用炸弹、同花顺或四大天王的次数。'),
        row('bombLead','炸后己方领牌','出炸后，下一轮由自己或对家先出的次数。若牌局当轮结束则略过。'),
        row('splitLead','多走两手以上换到牌权','跟牌后计入本手，最少手数增加至少两手，且有下一轮时，己方领牌的次数。')
      ],
      team:[
        row('takeFromMate','能接对家时接管','对家在大且可以接牌时，实际压过对家的次数。还要看对家是否需要让出牌权。'),
        row('feedMate','对家报牌后直接接住','对家剩 1 至 10 张时，你领出的牌由对家第一个压过的次数。仅反映实际衔接。')
      ],
      ending:[
        row('finishNow','能一手走完时走完','有不同选择且能合法出完时，直接走完的次数。对家在大时也可考虑让牌。'),
        row('oneGroup','收尾留下一整手','手里不超过 10 张，出牌后还有余牌时，余牌能一次领完的次数。仍需考虑如何取得牌权。')
      ]
    };
  }
  const bomb=m=>m&&['bomb','flush','kings'].includes(m.type);
  const sameShape=(m,x)=>m.type===x.type&&m.rank===x.rank&&m.cards.length===x.cards.length&&
    m.suit===x.suit&&(m.type!=='full'||m.as[3]===x.as[3]);
  const face=c=>('♠♥♣♦'[G.suit(c)]||'')+G.face(G.rank(c));
  const who=['你','下家','对家','上家'];
  function record(row,yes,at,why,quiz=false){
    row.d++;
    if(yes)row.n++;
    if(why)row.examples.push(quiz?{at,why,quiz:true}:{at,why});
  }
  function quizzes(r,rows){
    const keys=new Map([['记牌','quizCards'],['余牌','quizCount'],['算牌','quizBomb'],['同花顺','quizFlush']]);
    for(const q of r.quizzes||[]){
      const key=keys.get(q?.kind);
      if(!key||!Number.isInteger(q.guess)||!Number.isInteger(q.answer)||
        !Number.isInteger(q.step)||q.step<0||q.step>r.actions.length)continue;
      const label=x=>q.kind==='同花顺'?(x?'能':'不能'):x+' 张';
      const correct=q.answer===q.guess;
      record(rows[key],correct,q.step,q.text+(correct?'答对了，':'回答了 '+label(q.guess)+'，')+
        '答案为 '+label(q.answer)+'。',true);
    }
  }
  function singles(v,m,at,rows){
    const bigger=c=>G.power(G.rank(c),v.level)>G.power(m.rank,v.level);
    const used=new Set([...v.hand,...v.history.flatMap(a=>a.move?.cards||[])]);
    let count=0;
    for(let c=0;c<108;c++)if(!used.has(c)&&bigger(c))count++;
    record(rows.topSingle,!count,at,!count?'出 '+face(m.cards[0])+' 时，外面已没有更大的单张。还要防炸弹。':'');
    if(v.target||!G.rivalPool)return;
    // Locked public faces expire as soon as that player uses a matching
    // copy. The unobservable pack identity cannot extend the inference.
    const rivals=[1,3].map(s=>G.rivalPool(v,s));
    if(!rivals.every(Boolean))return;
    const i=rivals.findIndex(r=>r.fixed.some(bigger));
    record(rows.knownSingle,i!==-1,at,i<0?'':'领出 '+face(m.cards[0])+' 时，'+who[1+2*i]+
      '仍有已知的 '+face(rivals[i].fixed.find(bigger))+' 可以接。若被接住，下一手怎么拿回牌权？');
  }
  function decision(r,at,v,m,moves,p,rows){
    const say=G.describe(m),play=v.target?'跟出':'领出',uses=x=>x.cards.some(c=>G.wild(c,v.level));
    const canFinish=moves.some(x=>x.cards.length===v.hand.length);
    if(canFinish){
      const out=m?.cards.length===v.hand.length;
      record(rows.finishNow,out,at,out?'用 '+say+' 一手走完。':'可以用 '+G.describe(moves.find(x=>x.cards.length===v.hand.length))+
        ' 直接走完，实战选择了'+say+'。先看谁会获得下一轮牌权。');
    }
    if(v.target&&v.owner===2){
      record(rows.takeFromMate,!!m,at,m?'对家出 '+G.describe(v.target)+'，你用 '+say+' 接管。看接回来能领什么。':'');
    }
    if(v.target&&[1,3].includes(v.owner)&&moves.some(bomb)){
      record(rows.answerBomb,bomb(m),at,bomb(m)?who[v.owner]+'出 '+G.describe(v.target)+'，你用 '+say+' 压过。':'');
    }
    if(!m)return;
    if(m.type==='single')singles(v,m,at,rows);
    if(uses(m)){
      const natural=moves.find(x=>sameShape(m,x)&&!uses(x));
      record(rows.wildAlternative,!!natural,at,natural?'实战 '+say+' 用了配，也可出 '+natural.cards.map(face).join(' ')+
        '。比较两条路线各保住了哪一组牌。':'');
    }
    if(p?.cost!=null){
      const change=p.cost>0;
      const why=change?play+' '+say+'，余牌最少手数 '+p.before+' → '+p.after+'，计入本手多走 '+p.cost+' 手。':'';
      if(v.hand.length===27)record(rows.openingCost,change,at,why);
      record(v.target?rows.followCost:rows.leadCost,change,at,why);
    }
    if(v.hand.length<=10&&m.cards.length<v.hand.length){
      const rest=v.hand.filter(c=>!m.cards.includes(c));
      const last=G.classify(rest,v.level)[0];
      record(rows.oneGroup,!!last,at,play+' '+say+' 后，'+(last?'再领一手 '+G.describe(last)+' 就能走完。':
        '还剩 '+rest.length+' 张，至少需要两手。先看哪一组最难走。'));
    }
    // Outcomes below describe only what happened after this decision.
    // Never use the next reply as evidence of what the player knew.
    const trick=r.actions[at].trick;
    if(!v.target&&v.counts[2]>=1&&v.counts[2]<=10){
      const next=r.actions.find((a,i)=>i>at&&a.move);
      const caught=next?.trick===trick&&next.seat===2;
      record(rows.feedMate,caught,at,caught?'对家还剩 '+v.counts[2]+' 张，你领 '+say+'，对家直接用 '+G.describe(next.move)+' 接住。':'');
    }
    const costly=v.target&&p?.cost>=2;
    if(!bomb(m)&&!costly)return;
    const next=r.actions.find(a=>a.trick===trick+1);
    if(!next)return;
    const ours=next.seat%2===0,leader='下一轮由'+who[next.seat]+'领牌。';
    if(costly)record(rows.splitLead,ours,at,'跟出 '+say+' 多走 '+p.cost+' 手，'+leader);
    if(bomb(m))record(rows.bombLead,ours,at,play+' '+say+' 后，'+leader);
  }
  function profileGame(r){
    if(!completed(r))return {id:r?.id,metrics:newMetrics()};
    const stamp=JSON.stringify([r.id,r.level,r.last,r.initial,r.exposed,r.tributeCard,r.returns,r.actions,r.quizzes]);
    const saved=cache.get(r);
    if(saved?.stamp===stamp)return saved.data;
    const metrics=newMetrics(),rows=Object.fromEntries(Object.values(metrics).flat().map(m=>[m.key,m]));
    quizzes(r,rows);
    const game=G.begin(r);
    const plays=new Map(G.reviewStructure(r).played.map(p=>[p.at,p]));
    for(const [at,a] of r.actions.entries()){
      if(mine(a)){
        const v=G.view(game,0),moves=G.moves(v.hand,v.level,v.target);
        if(moves.length+Number(!!v.target)>1)decision(r,at,v,a.move,moves,plays.get(at),rows);
      }
      G.step(game,a.move,a.ms,a.actor,true);
    }
    const data={id:r.id,metrics};
    cache.set(r,{stamp,data});
    return data;
  }
  Object.assign(G,{profileDeals,profileGame});
})();
