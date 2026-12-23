// All non-determinism (the deal and the first exposed card) lives in the record.
(() => {
  'use strict';
  const G = globalThis.GD;
  const seats = [0,1,2,3];
  const deck = () => Array.from({length:108}, (_,i)=>i);
  const mate = s => (s+2)%4;
  const value = (c,l) => G.power(G.rank(c),l);
  function deal(previous=null, random=Math.random) {
    const cards = deck();
    for (let i=107;i>0;i--) {
      const j=Math.floor(random()*(i+1));
      [cards[i],cards[j]]=[cards[j],cards[i]];
    }
    const hands=seats.map(s=>cards.slice(s*27,s*27+27));
    const next = previous?.result && !previous.result.win ? previous.result : null;
    const level=next ? next.levels[next.team] : 2;
    const valid=cards.filter(c=>G.rank(c)<15 && !G.wild(c,level));
    const exposed=next ? null : valid[Math.floor(random()*valid.length)];
    const id=Date.now().toString(36)+'-'+Math.random().toString(36).slice(2,10);
    return {version:1,id,created:Date.now(),number:next?previous.record.number+1:1,
      levels:next?.levels.slice()||[2,2],level,exposed,initial:hands,
      last:next?previous.finish.slice():[],returns:[],actions:[],marks:[],quizzes:[]};
  }
  function tributeOptions(hand,level) {
    const eligible=hand.filter(c=>!G.wild(c,level));
    const highest=Math.max(...eligible.map(c=>value(c,level)));
    return eligible.filter(c=>value(c,level)===highest);
  }
  function tribute(hands,level,last,tributeCard) {
    const [top,second]=last;
    const from=!last.length?[]:mate(top)===second?[(top+1)%4,(top+3)%4]:[last[3]];
    const resist=from.flatMap(s=>hands[s]).filter(c=>G.rank(c)===16).length===2;
    if (tributeCard!==undefined) {
      if (resist || !from.includes(0)) throw new RangeError('本副无需本人进贡');
      if (!Number.isInteger(tributeCard) || tributeCard<0 || tributeCard>=108 ||
          !tributeOptions(hands[0],level).includes(tributeCard))
        throw new RangeError('请选择本人手中除逢人配以外最大的牌进贡');
    }
    if (!from.length || resist) return {pairs:[],resist};
    // Older records always paid the first highest card in the original hand.
    const pay=from.map(s=>({from:s,card:s===0 && tributeCard!==undefined ?
      tributeCard : tributeOptions(hands[s],level)[0]}));
    // In a tie, the seat immediately after top pays top (clockwise transfer).
    pay.sort((a,b)=>value(b.card,level)-value(a.card,level));
    return {pairs:pay.map((x,i)=>({...x,to:last[i]})),resist:false};
  }
  function returnOptions(hand,level) {
    const cheap=hand.filter(c=>value(c,level)<=10);
    if(cheap.length) return cheap;
    const min=Math.min(...hand.map(c=>value(c,level)));
    return hand.filter(c=>value(c,level)===min);
  }
  function begin(record) {
    const hands=record.initial.map(h=>h.slice());
    const chosen=Object.hasOwn(record,'tributeCard') ? record.tributeCard??null : undefined;
    const {pairs,resist}=tribute(hands,record.level,record.last,chosen);
    const first=record.last.length ? (resist?record.last[0]:pairs[0].from) :
      hands.findIndex(h=>h.includes(record.exposed));
    const game={record,hands,level:record.level,levels:record.levels,exchanges:pairs,resist,
      turn:first,first,owner:null,target:null,passes:0,trick:1,history:[],finish:[],result:null};
    for(const pair of pairs) {
      const opts=returnOptions(hands[pair.to],game.level);
      const back=record.returns.find(r=>r.to===pair.to)?.card;
      if(!opts.includes(back)) continue;
      pair.back=back;
      const a=hands[pair.from], b=hands[pair.to];
      a[a.indexOf(pair.card)]=back;
      b[b.indexOf(back)]=pair.card;
    }
    game.pending=pairs.filter(p=>p.back==null);
    return game;
  }
  function nextSeat(g,s) {
    for(let i=1;i<=4;i++) if(g.hands[(s+i)%4].length) return (s+i)%4;
    throw Error('没有可出牌的座位');
  }
  function score(finish, levels,level) {
    const team=finish[0]%2, position=finish.indexOf(mate(finish[0]))+1;
    const gain=5-position, updated=levels.slice();
    const win=level===14 && levels[team]===14 && position<4;
    updated[team]=Math.min(14,levels[team]+gain);
    return {team,gain,levels:updated,win,position};
  }
  const same=(a,b)=>a.type===b.type && a.rank===b.rank &&
    (a.type!=='full'||a.as[3]===b.as[3]) && (a.type!=='flush'||a.suit===b.suit);
  function legal(g,move) {
    if(!move) return !!g.target;
    const h=g.hands[g.turn];
    if(!Array.isArray(move.cards)||!move.cards.length||move.cards.length>10||
       new Set(move.cards).size!==move.cards.length||!move.cards.every(c=>h.includes(c))) return false;
    return G.classify(move.cards,g.level).some(m=>same(m,move)) &&
      (!g.target||G.beats(move,g.target,g.level));
  }
  function step(g,move,ms=0,actor='',replay=false) {
    if(g.result||g.pending.length||(!replay&&!legal(g,move))) throw Error('当前不能这样出牌');
    const seat=g.turn, entry={seat,move,ms,actor,trick:g.trick};
    g.history.push(entry);
    if(!replay) g.record.actions.push(entry);
    if(move) {
      g.hands[seat]=g.hands[seat].filter(c=>!move.cards.includes(c));
      g.owner=seat; g.target=move; g.passes=0;
      if(!g.hands[seat].length) {
        g.finish.push(seat);
        if(g.finish.length===2 && mate(g.finish[0])===seat || g.finish.length===3) {
          if(g.finish.length===3) g.finish.push(seats.find(s=>!g.finish.includes(s)));
          g.result=score(g.finish,g.levels,g.level);
          if(!replay) g.record.result={...g.result,finish:g.finish.slice()};
          return g;
        }
      }
    } else g.passes++;
    const needed=4-g.finish.length-(g.hands[g.owner].length?1:0);
    if(g.passes>=needed) {
      g.turn=g.hands[g.owner].length ? g.owner : mate(g.owner);
      g.owner=null; g.target=null; g.passes=0; g.trick++;
    } else g.turn=nextSeat(g,seat);
    return g;
  }
  function restore(record,at=record.actions.length) {
    const g=begin(record);
    for(const a of record.actions.slice(0,at)) step(g,a.move,a.ms,a.actor,true);
    return g;
  }
  function branch(record,at) {
    const r=JSON.parse(JSON.stringify(record));
    r.parent={id:r.id,at}; r.id=Date.now().toString(36)+'-'+Math.random().toString(36).slice(2,10);
    r.created=Date.now();r.actions.length=at;r.marks=[];r.quizzes=[];
    delete r.result;delete r.ended;
    return restore(r);
  }
  // Keep work done before this decision. A saved source already owns its
  // quiz attempts, so they should not count again in the training statistics.
  function resumeAt(record,at,archived) {
    if(!Number.isInteger(at)||at<0||at>=record.actions.length)throw Error('回退位置无效');
    const next=branch(record,at);
    next.record.marks=record.marks.filter(i=>i<=at);
    if(!archived)next.record.quizzes=record.quizzes.filter(q=>q.step<=at).map(q=>({...q}));
    return next;
  }
  function view(g,seat=g.turn) {
    // Everything below can be reconstructed by this player. No deal, RNG seed or other hands.
    return {seat,hand:g.hands[seat].slice(),counts:g.hands.map(h=>h.length),level:g.level,
      levels:g.levels.slice(),owner:g.owner,target:g.target,exchanges:g.exchanges.map(p=>({...p})),
      history:g.history.slice(),finish:g.finish.slice(),exposed:g.record.exposed,first:g.first,
      last:g.record.last.slice(),resist:g.resist};
  }
  function question(g,index=0) {
    const played=g.history.flatMap(a=>a.move?.cards||[]);
    const level=g.level, mine=g.hands[0];
    const normal=[14,13,12,11,10,9,8,7,6,5,4,3,2].filter(r=>r!==level);
    const topics=[16,15,0,level,normal[0],normal[1],'count','bomb'];
    const t=topics[index%topics.length];
    const count=(cards,r)=>cards.filter(c=>r===0?G.wild(c,level):G.rank(c)===r).length;
    const outside=r=>(r===0||r>14?2:8)-count(mine,r)-count(played,r);
    if(t==='count') {
      const s=1+Math.floor(index/8)%3, used=g.history.filter(a=>a.seat===s).reduce((n,a)=>n+(a.move?.cards.length||0),0);
      return {kind:'余牌',text:['','下家','对家','上家'][s]+'手里还剩多少张牌？',answer:27-used,max:27,
        note:'起手 27 张，已经打出 '+used+' 张。'};
    }
    if(t==='bomb') {
      const r=normal[Math.floor(index/8)%normal.length],n=outside(r),w=outside(0);
      return {kind:'算牌',text:'另外三家合计还有几张可用于炸 '+G.face(r)+' 的牌？',answer:n+w,max:10,
        note:'只算牌张总数，不考虑分布。剩余 '+n+' 张 '+G.face(r)+' 和 '+w+' 张逢人配。'};
    }
    const name=t===0?'逢人配（♥'+G.face(level)+'）':t===level?'级牌 '+G.face(t)+'（含红桃）':G.face(t);
    const max=t===0||t>14?2:8;
    return {kind:'记牌',text:'另外三家手里合计还剩几张'+name+'？',answer:outside(t),max,
      note:'共有 '+max+' 张，你手中有 '+count(mine,t)+' 张，场上已出 '+count(played,t)+' 张。按实际牌面计数。'};
  }
  function flushCounter(g) {
    const counts=Array.from({length:4},()=>[0,0,...Array(13).fill(2)]);
    function remove(id) {
      const s=G.suit(id);
      if(s<4) counts[s][G.rank(id)]--;
    }
    g.hands[0].forEach(remove);
    for(const a of g.history) a.move?.cards.forEach(remove);
    const wilds=counts[1][g.level], runs=[];
    for(let suit=0;suit<4;suit++) {
      for(let start=1;start<=10;start++) {
        const ranks=Array.from({length:5},(_,i)=>start+i===1?14:start+i);
        const missing=ranks.filter(r=>!counts[suit][r]);
        // A printed heart-level card is part of the wildcard pool. Its own
        // position costs one wildcard even if it is not physically missing.
        const need=ranks.filter(r=>!counts[suit][r] || (suit===1 && r===g.level)).length;
        runs.push({suit,ranks,missing,need,possible:need<=wilds});
      }
    }
    return {counts,wilds,runs};
  }
  function flushQuestion(g,index=0) {
    const {wilds,runs}=flushCounter(g);
    const {suit,ranks,missing,need,possible}=runs[index%runs.length];
    const label=r=>'♠♥♣♦'[suit]+G.face(r);
    const wild='♥'+G.face(g.level);
    const gap=missing.length?'缺 '+missing.map(label).join('、'):'五张牌面都齐';
    const reserve=suit===1 && ranks.includes(g.level)?wild+' 这个位置本身就要占用 1 张配。':'';
    return {kind:'同花顺',max:1,answer:Number(possible),
      text:'另外三家的牌合在一起，允许用逢人配，能凑出 '+ranks.map(label).join(' ')+' 同花顺吗？',
      note:gap+'。外面还有 '+wilds+' 张逢人配（'+wild+'）。'+reserve+
        '最少需要 '+need+' 张配，'+(possible?'能凑齐':'凑不齐')+'。'};
  }
  Object.assign(G,{deal,begin,tribute,tributeOptions,returnOptions,legal,step,score,restore,branch,resumeAt,view,question,
    flushCounter,flushQuestion});
})();

// Rotation is a view of a record. Keep owner-specific information outside the
// serialized format so returning to the original seat can restore it exactly.
(() => {
  'use strict';
  const G=globalThis.GD, views=new WeakMap();
  G.rotateRecord=function rotateRecord(record,seat) {
    if(!Number.isInteger(seat)||seat<0||seat>3)throw Error('座位无效');
    if(seat===0)return record;
    const r=JSON.parse(JSON.stringify(record));
    const relative=s=>(s+4-seat)%4;
    const original=views.get(record);
    const owner=relative(original?.owner??0);
    const meta=original||{role:r.drill?.role,quizzes:r.quizzes,tribute:r.tributeCard};
    // v1 only stores an explicit tied tribute for seat zero. Other seats
    // always pay the first maximum in their own original hand.
    function swap(a,b) {
      const hand=r.initial[0], i=hand.indexOf(a), j=hand.indexOf(b);
      [hand[i],hand[j]]=[hand[j],hand[i]];
    }
    if(r.tributeCard!=null){
      meta.first=G.tributeOptions(r.initial[0],r.level)[0];
      swap(meta.first,r.tributeCard);
      delete r.tributeCard;
    }
    r.initial=r.initial.slice(seat).concat(r.initial.slice(0,seat));
    if(owner===0){
      if(meta.tribute!=null){
        swap(meta.first,meta.tribute);
        r.tributeCard=meta.tribute;
      }
      r.quizzes=meta.quizzes;
      if(r.drill)r.drill.role=meta.role;
    }else{
      // Quiz answers depend on the original player's private hand.
      r.quizzes=[];
      if(r.drill)r.drill.role='any';
      views.set(r,{...meta,owner});
    }
    if(seat%2)r.levels.reverse();
    r.last=r.last.map(relative);
    if(r.first!=null)r.first=relative(r.first);
    for(const p of r.returns)p.to=relative(p.to);
    for(const p of r.exchanges||[]){
      p.from=relative(p.from);
      p.to=relative(p.to);
    }
    for(const a of r.actions)a.seat=relative(a.seat);
    if(r.result){
      r.result.team^=seat%2;
      if(seat%2)r.result.levels.reverse();
      r.result.finish=r.result.finish.map(relative);
    }
    return r;
  };
})();
