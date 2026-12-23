// Evidence for a single decision. No deal, later actions or opponent hands.
(() => {
  'use strict';
  const G=globalThis.GD;
  const card=c=>('♠♥♣♦'[G.suit(c)]||'')+G.face(G.rank(c));
  const name=(v,s)=>['你','下家','对家','上家'][(s-v.seat+4)%4];
  const seat=s=>Number.isInteger(s)&&s>=0&&s<4;
  const valid=c=>Number.isInteger(c)&&c>=0&&c<108;
  const joker=c=>G.rank(c)>14;
  const played=v=>(v.history||[]).flatMap(a=>a.move?.cards||[]);

  // Two packs have the same faces. If a recipient has played that face,
  // we no longer know they hold it, even if the engine used the other ID.
  function transfers(v){
    const known=[];
    for(const {from,to,card,back} of v.exchanges||[]){
      if(!valid(back)||!valid(card))continue;
      known.push({s:to,c:card,via:'进贡'},{s:from,c:back,via:'还贡'});
    }
    if(valid(v.exposed)&&seat(v.first))known.push({s:v.first,c:v.exposed,via:'明牌'});
    for(const {seat:s,move} of v.history||[])for(const c of move?.cards||[]){
      const i=known.findIndex(e=>e.s===s&&e.c%54===c%54);
      if(i>=0)known.splice(i,1);
    }
    return known.filter(e=>e.s!==v.seat);
  }

  function publicClues(v){
    if(!v||!seat(v.seat)||!Array.isArray(v.hand))return [];
    const out=[], seen=played(v), mate=(v.seat+2)%4;
    const paid=(v.exchanges||[]).find(e=>e.from===mate&&valid(e.card)&&valid(e.back));
    const left=4-v.hand.filter(joker).length-seen.filter(joker).length;
    if(paid&&!joker(paid.card)&&!joker(paid.back)&&left>0&&!v.hand.some(joker)){
      const count=left===4?'四张王':left===1?'最后一张王':'剩下的 '+left+' 张王';
      out.push('对家贡了 '+card(paid.card)+'，收到的还牌也不是王。你手里没有王，'+count+'都在对方，留小单前先想好怎么接回。');
    }
    const wild=c=>G.wild(c,v.level),held=v.hand.filter(wild).length;
    const heart='♥'+G.face(v.level);
    if(held===2)out.push('两张 '+heart+' 都在你手里，另外三家只能靠天然牌成炸。');
    else if(held===1&&seen.filter(wild).length===1)
      out.push('一张 '+heart+' 已出，最后一张配在你手里。');
    const known=transfers(v);
    for(const role of ['进贡','还贡','明牌']){
      const lines=known.filter(e=>e.via===role).map(e=>name(v,e.s)+'的 '+card(e.c));
      if(lines.length)out.push((role==='明牌'?'开局明牌中':role+'后')+'，'+lines.join('、')+' 还没打出。');
    }
    return out;
  }

  // Conservative superset of possible holdings. Allocate indistinguishable
  // copies afresh. The IDs merely allow the existing move generator to run.
  function rivalPool(v,s){
    if(!v||!seat(v.seat)||!seat(s)||s===v.seat||!Array.isArray(v.hand)||
       v.counts?.length!==4||!v.counts.every(n=>Number.isInteger(n)&&n>=0&&n<=27)||
       v.hand.length!==v.counts[v.seat]||v.exchanges?.some(e=>!valid(e.back)))return null;
    const seen=[...v.hand,...played(v)],spent=new Set(seen);
    if(!seen.every(valid)||spent.size!==seen.length||
       v.counts.reduce((a,b)=>a+b,0)+seen.length-v.hand.length!==108)return null;
    const pool=Array.from({length:108},(_,i)=>i).filter(c=>!spent.has(c));
    const locked=[[],[],[],[]];
    for(const e of transfers(v)){
      const i=pool.findIndex(c=>c%54===e.c%54);
      if(i<0||!seat(e.s)||locked[e.s].length>=v.counts[e.s])return null;
      locked[e.s].push(...pool.splice(i,1));
    }
    return {fixed:locked[s],pool};
  }

  // Upper bound, not a claim about how the unknown cards are distributed.
  function publicBound(v,s){
    if(!v?.counts||v.counts[s]<1||v.counts[s]>10)return '';
    const supply=rivalPool(v,s);
    if(!supply)return '';
    const {fixed,pool}=supply,free=v.counts[s]-fixed.length;
    const who=name(v,s)+'剩 '+v.counts[s]+' 张';
    if(v.counts[s]<4)return who+'，已不够四张成炸。';
    const prefix=who+(fixed.length?'，其中确定有 '+fixed.map(card).join('、'):'')+'。';
    if(fixed.filter(joker).length+Math.min(free,pool.filter(joker).length)===4)
      return prefix+'按余牌还不能排除四大天王。';
    const wild=c=>G.wild(c,v.level);
    let best=null;
    const offer=(type,rank,n)=>{
      const m={type,rank,cards:{length:n}};
      if(G.beats(m,best,v.level))best=m;
    };
    for(let r=2;r<=14;r++){
      const matches=c=>wild(c)||G.rank(c)===r;
      const n=fixed.filter(matches).length+Math.min(free,pool.filter(matches).length);
      if(n>=4)offer('bomb',r,n);
    }
    const fw=fixed.filter(wild).length,pw=pool.filter(wild).length;
    const faces=ids=>new Set(ids.filter(c=>!wild(c)).map(c=>c%54));
    const held=faces(fixed),available=faces(pool);
    let flush=false;
    for(let suit=0;suit<4;suit++)for(let high=5;high<=14;high++){
      // Take each matching fixed natural first. Missing ranks must fit
      // both the wild-card budget and the number of remaining hand slots.
      let missing=0,holes=0;
      for(let r=high-4;r<=high;r++){
        const c=13*suit+(r===1?14:r)-2;
        if(held.has(c))continue;
        missing++;
        if(!available.has(c))holes++;
      }
      if(holes<=fw+pw&&missing<=fw+free){
        flush=true;offer('flush',high,5);
      }
    }
    if(!best)return prefix+'扣掉已知位置的牌，凑不出炸弹或同花顺。';
    const label=best.type==='flush'?G.face(best.rank-4)+'–'+G.face(best.rank)+' 同花顺':
      best.cards.length+' 张 '+G.face(best.rank);
    let reason=!flush&&v.counts[s]>=5?'排除同花顺后，':'';
    if(reason&&!fw&&!pw){
      const possible=new Set(fixed.concat(pool).map(G.rank)),missing=[];
      let run=possible.has(14)?1:0,longest=run;
      for(let r=2;r<=14;r++){
        if(!possible.has(r))missing.push(G.face(r));
        run=possible.has(r)?run+1:0;
        longest=Math.max(longest,run);
      }
      if(longest<5&&missing.length<=6)
        reason='缺 '+missing.join('、')+' 且没有配，连不出五张顺子。';
    }
    return prefix+reason+'炸弹上限是 '+label+'，不代表一定有。';
  }
  Object.assign(G,{publicClues,rivalPool,publicBound});
})();
