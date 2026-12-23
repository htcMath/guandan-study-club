// Alternative layouts, not play scripts. Inputs are only one player's
// post-exchange cards and the level. No hidden hands or future moves.
(() => {
  'use strict';
  const G=globalThis.GD, suits='♠♥♣♦';
  const explosive=m=>['flush','bomb','kings'].includes(m.type);
  const suitCard=c=>(suits[G.suit(c)]||'')+G.face(G.rank(c));
  const remove=(ids,m)=>ids.filter(c=>!m.cards.includes(c));
  const interval=m=>G.face(m.rank-4)+'–'+G.face(m.rank);
  const name=m=>m.type==='flush'?suits[m.suit]+interval(m)+' 同花顺':
    m.type==='bomb'?m.cards.length+' 张 '+G.face(m.rank)+' 炸弹':G.describe(m).replace(' · ',' ');
  const idsKey=ids=>ids.slice().sort((a,b)=>a-b).join(',');
  // A full house, plate or three pairs can also be held back to answer
  // smaller groups. Only use this fallback if there is no better comparison.
  function splitExample(groups,level){
    const source=groups.find(m=>m.type==='full')||groups.find(m=>m.type==='plate'||m.type==='pairs');
    if(!source)return null;
    const step=source.type==='pairs'?2:3;
    const parts=[];
    for(let i=0;i<source.cards.length;i+=step){
      const move=G.classify(source.cards.slice(i,i+step),level).find(m=>m.type==='pair'||m.type==='triple');
      if(!move)return null;
      parts.push(move);
    }
    const options=parts.map(m=>m.type==='pair'?'一对 '+G.face(m.rank):'三张 '+G.face(m.rank));
    return {title:'拆开跟牌',groups:groups.filter(m=>m!==source).concat(parts),
      why:'将 '+name(source)+' 拆成'+options.join('、')+'，接牌更灵活。若能自己领，合起来可少走 '+(parts.length-1)+' 手。'};
  }
  function insight(m,level){
    const fills=m.as.flatMap((r,i)=>G.wild(m.cards[i],level)&&
      (m.type==='flush'&&m.suit!==1||r!==level)?[(m.type==='flush'?suits[m.suit]:'')+G.face(r)]:[]);
    if(fills.length)return (fills.length===2?'用两张 ':'用 ')+'♥'+G.face(level)+' 补 '+fills.join('、')+'，凑成 '+name(m)+'。';
    if(m.type==='bomb'&&m.cards.length>=6)return name(m)+'能压住任何同花顺。';
    if(explosive(m))return '保留 '+name(m)+'，等需要抢回牌权时再用。';
    if(m.type==='full')return '三张 '+G.face(m.rank)+' 带走一对 '+G.face(m.as[3])+'，接牌时只比较三张的大小。';
    if(m.type==='pair')return '单留一对 '+G.face(m.rank)+'，可以领对子，也可以等三张来带。';
    return '组成 '+name(m)+'，领出时能一次走 '+m.cards.length+' 张。';
  }

  function explainFirst(plan,level){
    const runs=plan.groups.filter(m=>m.type==='straight');
    const natural=m=>m.cards.filter(c=>!G.wild(c,level)).map(G.rank);
    for(let i=0;i<runs.length;i++)for(const second of runs.slice(i+1)){
      const first=runs[i], shared=natural(first).filter(r=>natural(second).includes(r));
      if(shared.length>=2){
        const large=plan.bombs.find(m=>m.type==='bomb'&&m.cards.length>=6);
        return interval(first)+' 和 '+interval(second)+' 两条顺子各用一张 '+shared.map(G.face).join('、一张 ')+'。'+
          (large?'保留的 '+name(large)+'能压住任何同花顺。':plan.singles.length?'先别把这些点数固定成对子。':'这样整手牌没有散单。');
      }
    }
    const focus=plan.groups.find(m=>m.type==='bomb'&&m.cards.length>=6)||
      plan.groups.find(m=>m.type==='flush')||plan.groups.find(m=>m.cards.length>=5)||plan.groups[0];
    const note=plan.singles.length?'还要单走 '+plan.singles.map(m=>suitCard(m.cards[0])).join('、')+'。':'没有散单，留意能否整组走。';
    return insight(focus,level)+note;
  }

  function openingPlans(hand,level){
    if(!Array.isArray(hand)||!hand.length||hand.length>27||new Set(hand).size!==hand.length||
      hand.some(c=>!Number.isInteger(c)||c<0||c>=108)||!Number.isInteger(level)||level<2||level>14)return [];
    const cards=hand.slice().sort((a,b)=>a-b), plans=new Map(), tails=new Map();
    const wilds=m=>m.cards.filter(c=>G.wild(c,level)).length;
    // Ignore interchangeable copies and ordinary suits when comparing layouts.
    const shape=m=>[m.type,m.rank,m.suit,m.as[3],m.cards.length,wilds(m)].join('/');
    const order=(a,b)=>Number(explosive(a))-Number(explosive(b))||
      b.cards.length-a.cards.length||a.rank-b.rank;
    function add(parts){
      const groups=parts.slice().sort(order), keys=groups.map(shape);
      const key=keys.join('|');
      if(plans.has(key))return;
      const used=groups.flatMap(m=>m.cards);
      if(idsKey(used)!==cards.join(',')||!groups.every(m=>G.classify(m.cards,level)
        .some(x=>x.type===m.type&&x.rank===m.rank&&x.suit===m.suit&&
          x.as.every((rank,i)=>rank===m.as[i]&&x.cards[i]===m.cards[i]))))return;
      const bombs=groups.filter(explosive), singles=groups.filter(m=>m.type==='single');
      // A lone joker needs less help than a low singleton.
      const loose=singles.filter(m=>G.power(m.rank,level)<14).length;
      const high=bombs.filter(m=>m.type!=='bomb'||m.cards.length>=6).length;
      plans.set(key,{groups,keys,bombs,singles,loose,high});
    }
    function tryLayout(fixed){
      const left=fixed.reduce(remove,cards), key=left.join(',');
      if(!tails.has(key))tails.set(key,G.partition(left,level));
      const tail=tails.get(key);
      if(tail)add(fixed.concat(tail));
    }
    tryLayout([]);
    const legal=G.moves(cards,level);
    const intact=legal.filter(m=>explosive(m)&&m.type!=='flush'&&
      !wilds(m)&&!cards.some(c=>G.rank(c)===m.rank&&!G.wild(c,level)&&!m.cards.includes(c)));
    if(intact.length)tryLayout(intact);

    // Partition ignores suits when solving for the fewest leads. Reserve real
    // flushes before solving the rest, including a second disjoint flush.
    // When several heights use identical physical cards keep the highest.
    function flushChoices(ids){
      const seen=new Map();
      for(const m of G.handFlushes(ids,level))seen.set(idsKey(m.cards),m);
      return [...seen.values()].sort((a,b)=>wilds(a)-wilds(b)||b.rank-a.rank);
    }
    const firsts=flushChoices(cards).slice(0,14);
    const pairs=new Set();
    for(const m of firsts){
      tryLayout([m]);
      for(const n of flushChoices(remove(cards,m))){
        const key=idsKey(m.cards.concat(n.cards));
        if(pairs.has(key)||pairs.size>=12)continue;
        pairs.add(key);
        tryLayout([m,n]);
      }
    }
    // Try alternative anchors even on hands with no flushes or wildcards.
    const priority=(a,b)=>wilds(a)-wilds(b)||b.cards.length-a.cards.length||a.rank-b.rank;
    for(const kind of ['bomb','pairs','plate','straight','full']){
      const seeds=legal.filter(m=>m.type===kind).sort(priority);
      for(const m of seeds.slice(0,kind==='bomb'?4:3))tryLayout([m]);
    }
    const pairSeeds=legal.filter(m=>m.type==='pair'&&!wilds(m))
      .sort((a,b)=>G.power(b.rank,level)-G.power(a.rank,level));
    for(const m of pairSeeds.slice(0,2))tryLayout([m]);
    const compact=(a,b)=>a.groups.length-b.groups.length||a.loose-b.loose||
      a.singles.length-b.singles.length||b.bombs.length-a.bombs.length||b.high-a.high;
    const [base,...rest]=[...plans.values()].sort(compact);
    if(!base)return [];
    const output=[{title:'少手优先',groups:base.groups,why:explainFirst(base,level)}];
    if(base.groups.length===1)return output;
    // Favor an instructive trade over cosmetics. Compare plans by group shapes
    // and explain the card(s) newly freed or tied up by the alternative.
    const changed=(p,original=base)=>{
      const old=original.keys.slice();
      return p.groups.filter(m=>{
        const at=old.indexOf(shape(m));
        if(at===-1)return true;
        old.splice(at,1);
        return false;
      });
    };
    const candidates=rest.filter(p=>p.groups.length<=base.groups.length+2&&changed(p).length);
    const controls=candidates.filter(p=>p.bombs.length>base.bombs.length||
      p.bombs.length===base.bombs.length&&p.high>base.high);
    const fewer=candidates.filter(p=>p.loose<base.loose||p.singles.length<base.singles.length);
    const controlCost=p=>p.groups.length+p.loose-2*p.bombs.length;
    const alternative=controls.sort((a,b)=>controlCost(a)-controlCost(b)||
      a.groups.length-b.groups.length||changed(a).length-changed(b).length||compact(a,b))[0]||
      fewer.sort((a,b)=>a.loose-b.loose||a.singles.length-b.singles.length||compact(a,b))[0]||
      candidates.find(p=>p.groups.length<=base.groups.length+1&&p.loose<=base.loose+1);
    if(!alternative){
      const split=splitExample(base.groups,level);
      if(split)output.push(split);
      return output;
    }
    const more=alternative.bombs.length-base.bombs.length;
    const additions=changed(alternative);
    const pair=additions.find(m=>m.type==='pair');
    const title=more>0?'多留炸弹':controls.includes(alternative)?'保留大炸':
      fewer.includes(alternative)?'少留散单':pair?'单留对子':'换种组合';
    const focus=additions.find(m=>m.type==='flush')||additions.find(explosive)||
      pair||additions.find(m=>m.cards.length>1)||additions[0];
    const extra=additions.filter(m=>m.type==='single').map(m=>suitCard(m.cards[0]));
    const removed=changed(base,alternative);
    const lost=removed.find(explosive)||removed.find(m=>m.cards.length>1);
    const smaller=lost?.type==='bomb'&&additions.find(m=>m.type==='bomb'&&m.rank===lost.rank&&m.cards.length<lost.cards.length);
    const detail=(smaller?G.face(lost.rank)+' 炸从 '+lost.cards.length+' 张减到 '+smaller.cards.length+' 张，':'')+
      (extra.length?'要另走单张 '+extra.join('、')+'。':
      alternative.singles.length<base.singles.length?'比第一套少 '+(base.singles.length-alternative.singles.length)+' 张散单。':
      lost?'原来的 '+name(lost)+' 也要改拆。':'留意各组是否占用了同一张配牌。');
    output.push({title,groups:alternative.groups,why:insight(focus,level)+detail});
    return output;
  }
  G.openingPlans=openingPlans;
})();
