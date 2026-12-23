// Compare two declarations from the player's current hand, without relying
// on a policy shortlist or on any other player's private information.
(() => {
  'use strict';
  const G = globalThis.GD;
  const face = G.face;
  const key = m => [m.type,m.rank,m.cards.length,m.suit,m.type==='full' ? m.as[3] : ''].join('/');
  const rest = (hand, played) => hand.filter(id => !played.includes(id));
  const count = (hand, rank) => hand.filter(c => G.rank(c)===rank).length;
  const suits = '♠♥♣♦';

  // Only two hearts can be released. Try each physical choice, since using
  // the wrong copy of an otherwise identical rank can break a suited run.
  function replacements(pool, n) {
    if (n===1) return pool.map(id => [id]);
    return pool.flatMap((a,i) => pool.slice(i+1).map(b => [a,b]));
  }

  function naturalFlushes(hand, level) {
    const cards = hand.filter(c => !G.wild(c,level));
    const runs = G.handFlushes(cards,level);
    return {keys:new Set(runs.map(key)), runs, max:G.maxFlushes(cards,level).length};
  }

  // Rebuild one whole optimal layout with disjoint physical cards. Proving
  // individual options alone can miss two groups needing the same real card.
  // Four or more natural cards are protected as a bomb by the caller.
  function rebuild(plan, pool, extra, saved, level) {
    const groups = plan.filter(m => m.cards.some(c => pool.includes(c)));
    const choices = rest(pool,extra).concat(saved);
    function place(used) {
      if (used.length < choices.length)
        return choices.some(c => !used.includes(c) && place(used.concat(c)));
      return groups.every(m => {
        const cards = m.cards.map(c => pool.includes(c) ? used[pool.indexOf(c)] : c);
        return G.classify(cards,level).some(x => key(x)===key(m));
      });
    }
    return place([]);
  }

  function explain(oldHand, newHand, oldMoves, newMoves, rank, level) {
    const wild = c => G.wild(c,level);
    const heart = '♥'+face(level);
    const remaining = cards => count(cards,rank)+' 张 '+face(rank)+'、'+cards.filter(wild).length+' 张 '+heart;
    const facts = ['原出后余 '+remaining(oldHand)+'，改出后余 '+remaining(newHand)+'。'];
    const known = new Set(oldMoves.map(key));
    const common = newMoves.find(m => m.type==='pairs' && m.as.includes(rank) && known.has(key(m)));
    if (common) {
      const groups = [0,2,4].map(i => face(common.as[i]).repeat(2)).join(' ');
      const fill = common.cards.some((id,i) => wild(id) && common.as[i]===rank);
      facts.push('两边都能组 '+groups+' 三连对。'+(fill?'改出后用 '+heart+' 补 '+face(rank)+'。':''));
    } else if (count(oldHand,rank)>=2 && count(newHand,rank)===1) {
      facts.push('留下的 '+face(rank)+' 和 '+heart+' 仍可配成一对 '+face(rank)+'。');
    }

    const added = newMoves.filter(m => m.cards.some(wild) && !known.has(key(m)));
    const run = added.filter(m => m.type==='straight' || m.type==='flush')
      .sort((a,b) => b.rank-a.rank || a.cards.filter(wild).length-b.cards.filter(wild).length)[0];
    if (run) {
      const missing = run.as.filter((_,i) => wild(run.cards[i])).map(face);
      const type = run.type==='flush' ? suits[run.suit]+' 同花顺' : '顺子';
      facts.push('用 '+(missing.length===2?'两张 ':'')+heart+' 补 '+missing.join('、')+
        '，可新组 '+face(run.rank-4)+' 到 '+face(run.rank)+' 的'+type+'。');
    }
    const bombs = new Map();
    for (const m of added) {
      if (m.type!=='bomb' || m.rank===rank) continue;
      const n = m.cards.length;
      if (n>(bombs.get(m.rank)||0)) bombs.set(m.rank,n);
    }
    if (bombs.size) {
      const options = [...bombs].slice(0,2).map(([r,n]) => {
        const real = newHand.filter(c => !wild(c) && G.rank(c)===r).length;
        return '把 '+real+' 张 '+face(r)+' 补成 '+n+' 炸';
      });
      facts.push('还可'+options.join('，或')+'。');
    }
    if (run || bombs.size) facts.push('以上是不同选法，同一张逢人配只能用一次。');
    return facts;
  }

  G.reviewChoice = function reviewChoice(view, move) {
    if (move?.type!=='bomb') return null;
    const {hand,level,target} = view || {}, {cards,rank,as} = move;
    if (rank===level || !Number.isInteger(level) || level<2 || level>14 ||
        !Array.isArray(hand) || hand.length>27 || new Set(hand).size!==hand.length ||
        Array.from(hand).some(c => !Number.isInteger(c) || c<0 || c>=108) ||
        !Array.isArray(cards) || cards.length<4 || cards.length>10 || cards.length>=hand.length ||
        !Array.isArray(as) || as.length!==cards.length || Array.from(as).some(r => r!==rank) ||
        !Array.from(cards).every(c => hand.includes(c))) return null;
    const wild = c => G.wild(c,level), hearts = cards.filter(wild);
    if (!hearts.length || !G.classify(cards,level).some(m => m.type==='bomb' && m.rank===rank) ||
        !G.beats(move,target,level)) return null;
    const oldHand = rest(hand,cards);
    const pool = oldHand.filter(c => G.rank(c)===rank);
    if (!pool.length) return null;

    const oldMoves = G.moves(oldHand,level);
    const oldRuns = naturalFlushes(oldHand,level);
    const oldPlan = G.partition(oldHand,level);
    const label = face(rank), heart = '♥'+face(level);
    let comparison = null;
    // If spending both replacement cards would leave no real card to pair
    // with a heart, still consider saving just one of the two hearts.
    for (let n=Math.min(hearts.length,pool.length); n>0; n--) {
      const saved = hearts.slice(0,n);
      const choices = replacements(pool,n).map(extra => {
        const hand = rest(oldHand,extra).concat(saved);
        const runs = naturalFlushes(hand,level);
        const lost = oldRuns.runs.find(m => !runs.keys.has(key(m)));
        const keeps = pool.length<4 && !!oldPlan && rebuild(oldPlan,pool,extra,saved,level);
        return {extra, hand, lost, keeps, max:runs.max, runs:runs.keys.size};
      });
      choices.sort((a,b) => Number(!!a.lost)-Number(!!b.lost) || b.max-a.max ||
        Number(b.keeps)-Number(a.keeps) || b.runs-a.runs);
      const best = choices[0];
      const ids = rest(cards,saved).concat(best.extra);
      const alternative = G.classify(ids,level).find(m => m.type==='bomb' && m.rank===rank);
      if (!alternative || !G.beats(alternative,target,level)) continue;
      const newMoves = G.moves(best.hand,level);
      const available = new Set(newMoves.map(key));
      const facts = explain(oldHand,best.hand,oldMoves,newMoves,rank,level);
      let risk;
      if (pool.length===n)
        risk = '改出后没有真 '+label+'，'+heart+' 单独出只能算级牌，不能当 '+label+'。';
      else if (best.lost)
        risk = '改出会拆掉天然 '+suits[best.lost.suit]+face(best.lost.rank-4)+' 到 '+face(best.lost.rank)+' 同花顺。';
      else if (best.max<oldRuns.max)
        risk = '改出后能同时组成的天然同花顺会减少。';
      else if (pool.length>=4)
        risk = '原出能保留 '+pool.length+' 张 '+label+' 的天然炸，改出要靠配牌还原。';
      else if (oldPlan?.length===1)
        risk = '原出后余牌已能一手出完，先看收尾顺序。';
      else if (oldHand.length<=6 || oldPlan?.length===2)
        risk = '已到收尾阶段，先看哪一手能接回牌权。';
      else if (oldMoves.some(m => !available.has(key(m))))
        risk = '改出后无法保留原余牌的全部牌型。';
      else if (!oldPlan) risk = '未能核实余牌的最少手数，保留原选择。';
      else if (!best.keeps) risk = '改出后未能把原来的最少手数方案完整摆回。';
      const reason = risk || '同样是 '+cards.length+' 张 '+label+' 炸，省下 '+n+' 张 '+heart+
        '，仍能补 '+label+'，也可改配别处。';
      const result = {move:alternative, apply:!risk, reason, facts};
      if (!risk) return result;
      comparison ||= result;
    }
    return comparison;
  };
})();
