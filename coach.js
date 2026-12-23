// Offline review. Accept only the observation immediately BEFORE the decision.
// No hidden hands, later actions, simulation result or model vote are needed.
(() => {
  'use strict';
  const G = globalThis.GD ||= {};
  const bomb = m => ['bomb', 'flush', 'kings'].includes(m.type);
  const short = m => m.type === 'single'
    ? ('♠♥♣♦'[G.suit(m.cards[0])] || '') + G.face(m.rank) : G.describe(m);
  const rest = (hand, move) => hand.filter(c => !move.cards.includes(c));
  const partner = v => (v.seat + 2) % 4;
  const next = v => (v.seat + 1) % 4;
  const seatName = (v,s) => ['你','下家','搭档','上家'][(s-v.seat+4)%4];
  const typography = text => text.replace(/([\u4e00-\u9fff])([A-Z0-9♠♥♣♦])/g,'$1 $2')
    .replace(/([A-Z0-9])([\u4e00-\u9fff])/g,'$1 $2').replace(/ ([大小]王)/g,'$1');
  function playName(m) {
    const f = G.face, r = m.rank;
    switch (m.type) {
      case 'single': return short(m);
      case 'pair': return '一对 ' + f(r);
      case 'triple': return '三张 ' + f(r);
      case 'full': return '三张 ' + f(r) + ' 带一对 ' + f(m.as[3]);
      case 'pairs': return f(r-2) + ' 到 ' + f(r) + ' 的三连对';
      case 'plate': return f(r-1) + ' 和 ' + f(r) + ' 组成的钢板';
      case 'straight': return f(r-4) + ' 到 ' + f(r) + ' 的顺子';
      case 'flush': return f(r-4) + ' 到 ' + f(r) + ' 的同花顺';
      case 'bomb': return m.cards.length + ' 张 ' + f(r) + ' 组成的炸弹';
      default: return '四大天王';
    }
  }

  // Exposed and exchanged cards are still in play. Only hand and discards
  // come out of the pool, always at their printed rank (including wildcards).
  function outside(v) {
    const removed = new Set(v.hand);
    for (const a of v.history || []) if (a.move) for (const id of a.move.cards) removed.add(id);
    const cards = [], counts = Array(17).fill(0);
    let wilds = 0;
    for (let c = 0; c < 108; ++c) if (!removed.has(c)) {
      cards.push(c);
      ++counts[G.rank(c)];
      if (G.wild(c, v.level)) ++wilds;
    }
    return {cards, counts, wilds};
  }
  function higherSingles(pool, level, move) {
    let n = 0;
    const groups = [];
    for (let r = 2; r <= 16; ++r) {
      if (pool.counts[r] && G.power(r,level) > G.power(move.rank,level)) {
        groups.push({r, n:pool.counts[r]});
        n += pool.counts[r];
      }
    }
    groups.sort((a,b) => G.power(a.r,level) - G.power(b.r,level));
    const breakdown = groups.length > 0 && groups.length <= 4
      ? '（' + groups.map(x => x.n + ' 张 ' + G.face(x.r)).join('、') + '）' : '';
    return '其他三家合计有 ' + n + ' 张能单压 ' + short(move) + breakdown + '，不计炸弹。';
  }
  function outsideRanks(pool,level) {
    return pool.counts.map((n,r)=>({n,r})).filter(x=>x.n)
      .sort((a,b)=>G.power(a.r,level)-G.power(b.r,level));
  }
  G.publicFacts = function publicFacts(v) {
    const pool = outside(v), n = pool.counts;
    const facts = [
      '其他三家合计剩大王 ' + n[16] + ' 张、小王 ' + n[15] + ' 张。',
      '外面还剩 ' + n[v.level] + ' 张级牌 ' + G.face(v.level) +
        '，含 ' + pool.wilds + ' 张逢人配。'
    ];
    if (v.target?.type === 'single') facts.push(higherSingles(pool,v.level,v.target));
    if (pool.cards.length <= 10) {
      for (const {r,n} of outsideRanks(pool,v.level)) {
        const total = r>14 ? 2 : 8, mine = v.hand.filter(c=>G.rank(c)===r).length;
        facts.push(G.face(r)+'　共 '+total+' 张 − 已出 '+(total-mine-n)+' 张 − 自己 '+mine+' 张 = 外面 '+n+' 张。');
      }
    }
    return facts;
  };

  // Proof uses the lowest printed single outside the hand, irrespective of
  // who actually holds it. The partner acts before the last opponent.
  function feedPartner(v, actual, pool, legal) {
    const lead = G.guaranteedFeed?.(v,legal,pool.cards);
    if (!lead || !actual) return;
    const ranks = outsideRanks(pool,v.level);
    const low = ranks[0].r;
    const proof = '下家已拿头游，你出牌后就轮到只剩一张的搭档。' +
      (ranks.length<=5 ? '外面只剩 '+ranks.map(x=>x.n+' 张 '+G.face(x.r)).join('、')+'。' :
        '外面最小的单牌是 '+G.face(low)+'。');
    if (actual.type==='single' && G.power(actual.rank,v.level)<G.power(low,v.level)) {
      return {kind:'good', title:'搭档一定能接走', reason:proof + short(actual)+' 比所有余牌都小，搭档接牌即可拿二游。'};
    }
    const caution = actual.type==='single' ? '如果搭档拿着 '+G.face(low)+'，就压不住你出的 '+short(actual)+'。' :
      '搭档接不了这个张数。';
    return {kind:'risk',title:'有机会稳送搭档拿二游',alternative:lead,
      reason:proof+caution+'领单张 '+short(lead)+'，搭档拿哪张都能接走，避免双下。'};
  }

  function bestFinish(cards, level, target) {
    let best = null;
    for (const m of G.classify(cards,level)) {
      if (G.beats(m,target,level) && (!best || G.beats(m,best,level))) best = m;
    }
    return best;
  }
  // A pass ends the trick when every seat between us and the last
  // successful player is already out, even if that player is out too.
  function passCloses(v) {
    for (let s = next(v); s !== v.owner && s !== v.seat; s = (s+1)%4) {
      if (v.counts[s]) return false;
    }
    return true;
  }
  function guaranteedRelay(v) {
    if (!v.target || v.owner !== partner(v) || v.counts[v.owner]) return false;
    // Only the next seat can still answer a partner's last move.
    const n = v.counts[next(v)];
    return !n || !G.moves(outside(v).cards,v.level,v.target).some(m=>m.cards.length<=n);
  }
  function finishChoice(v, actual, finish, award) {
    const place = (v.finish || []).length, mate = partner(v);
    const ourTop = v.finish?.[0] === mate;
    const offer = '现在打出 ' + short(finish) + ' 就能' + award + '。';
    if (!actual && guaranteedRelay(v)) {
      const end = passCloses(v) ? '你过牌后本圈立即结束。' : '下家也无法压住这一手。';
      return {kind:'good', title:'过牌后接风，仍能直接走完',
        reason:'搭档已出完，' + end + '接风后领出 ' + short(finish) + '，名次与现在出完相同。',
        alternative:finish};
    }
    if (!actual && v.target && passCloses(v)) {
      // At our A, second and third can both end the match for our side.
      const thirdWins = ourTop && place === 1 && v.level === 14 && v.levels?.[v.seat%2] === 14;
      if (v.owner !== mate && v.counts[v.owner] === 1 && !thirdWins) {
        return {kind:'error', title:'过牌让只剩一张的对手拿到先手',
          reason:offer + '你一过，本圈就结束。' + seatName(v,v.owner) + '只剩一张，下一圈可以直接走完。',
          alternative:finish};
      }
    }
    // Locking a personal place and maximizing the team's score are distinct.
    // Once the partner is out, a finish locks our best remaining placing,
    // but another continuation may still give the same result.
    if (ourTop || place === 2) {
      const result = place === 1 ? '可以锁定双上' :
        ourTop ? '可以锁定头游和三游' : '可以让头游的搭档垫底';
      return {kind:'risk', title:result, alternative:finish,
        reason:offer + '搭档已经出完，这是我方目前能取得的最好名次组合。继续打可能让对方抢先出完。'};
    }
    return {kind:'tip', title:'也可以一手走完', alternative:finish,
      reason:offer + '搭档还在场，先送搭档走和自己先走，可能带来不同的升级结果。'};
  }
  // With everyone else above 10, nobody can finish during one trip round
  // the table. An unanswerable final play then hands the lead to the partner.
  function kingsLast(v, actual, pool) {
    if (!actual || v.hand.length <= 4 || v.hand.length > 14 ||
        v.counts.some((n,s) => s !== v.seat && n <= 10)) return;
    const tail = v.hand.filter(c => G.rank(c) < 15);
    if (v.hand.length - tail.length !== 4) return;
    const lead = bestFinish(tail,v.level,v.target);
    if (!lead) return;
    const proof = '其余三家都超过 10 张，一人一次最多出 10 张。';
    if (actual.type === 'kings') {
      // A second unanswerable play already guarantees the same result.
      if (!G.moves(pool.cards,v.level,lead).length) return;
      const count = lead.type === 'single' ? higherSingles(pool,v.level,lead) : '';
      return {kind:'risk', title:'留四王收尾，保证搭档接风',
        reason:proof + '先出 ' + short(lead) + '，无论有没有人压，下次都能用四大天王拿头游，搭档必定接风。先出四王则最后一手可能被压。' + count,
        alternative:lead};
    }
    if (actual.cards.length === tail.length && actual.cards.every(c => G.rank(c) < 15)) {
      return {kind:'good', title:'留四王收尾，搭档能接风',
        reason:proof + '你留下的四大天王能压住任何回牌。下次出完可拿头游并把下一圈交给搭档。'};
    }
  }

  // Natural bombs, one identifier per rank or suited run. A fifth matching
  // card can be spent without destroying the four. Count A at either end.
  function intact(cards, level) {
    const result = new Map(), ranks = Array(17).fill(0), suits = [0,0,0,0];
    for (const c of cards) {
      const r = G.rank(c);
      ranks[r]++;
      if (r <= 14 && !G.wild(c,level)) suits[G.suit(c)] |= (1 << r) | (r === 14 ? 2 : 0);
    }
    if (ranks[15] + ranks[16] === 4) result.set('kings','四大天王');
    for (let r = 2; r <= 14; r++) if (ranks[r] >= 4) result.set('r'+r, G.face(r)+' 的炸弹');
    for (let s = 0; s < 4; s++) for (let low = 1; low <= 10; low++) {
      if (((suits[s] >> low) & 31) === 31)
        result.set('s'+s+'-'+low, '♠♥♣♦'[s]+G.face(low)+'–'+G.face(low+4)+' 同花顺');
    }
    return result;
  }
  function keepsAll(v, m, before) {
    if (bomb(m) || m.cards.some(c => G.wild(c,v.level))) return false;
    if (!before.size) return true;
    const after = intact(rest(v.hand,m),v.level);
    return [...before.keys()].every(k => after.has(k));
  }

  // A spare card of the same rank may protect a straight flush at no cost
  // in trick strength. Also compare loose cards when there is no time pressure.
  function splitBomb(v, actual, legal, before) {
    if (!actual || bomb(actual) || !before.size || actual.cards.some(c => G.wild(c,v.level))) return;
    const left = rest(v.hand,actual), after = intact(left,v.level);
    const lost = [...before.keys()].find(k => !after.has(k));
    if (!lost || bestFinish(left,v.level,null)) return;
    const name = before.get(lost);
    const choices = legal.filter(m => m.type === actual.type && keepsAll(v,m,before));
    const equal = choices.find(m => m.rank === actual.rank);
    if (equal) return {kind:'tip',title:'同样大小也能保住炸弹',
      reason:'这手拆开了 ' + name + '。换成 ' + playName(equal) + '，这手大小不变，也能保留原来的炸弹。',
      alternative:equal};
    if (!['single','pair','triple'].includes(actual.type) || v.hand.length <= 6 ||
        v.counts.some((n,s) => s !== v.seat && n <= 5) || v.owner === partner(v)) return;
    if (lost[0] === 'r') {
      const r = Number(lost.slice(1));
      if (left.filter(c => G.rank(c) === r || G.wild(c,v.level)).length >= 4) return;
    }
    const loose = choices.filter(m => v.hand.filter(c => G.rank(c) === m.rank).length === m.cards.length &&
      G.power(m.rank,v.level) < G.power(actual.rank,v.level))
      .sort((a,b) => G.power(a.rank,v.level)-G.power(b.rank,v.level))[0];
    if (loose) return {kind:'tip',title:'可以保留' + name,
      reason:'出了 ' + short(actual) + ' 会拆开' + name + '。' + short(loose) +
        ' 也能出，不用拆牌。想省下炸弹时可以选它，但这手的牌力会低一些。',
      alternative:loose};
  }

  // Suppress a speculative warning when known cards or tribute restrictions
  // constrain the last one or two cards. The aggregate outside pool alone
  // does not prove which player can beat a play.
  function feedRisk(v, actual, pool, legal, before) {
    const seat = next(v), n = v.counts[seat], offer = actual || v.target;
    if (!offer || (!actual && v.owner === seat) ||
        !((n === 1 && offer.type === 'single') || (n === 2 && offer.type === 'pair'))) return;
    if (v.exposed != null && v.first === seat && pool.cards.includes(v.exposed)) return;
    if ((v.exchanges || []).some(x => x.from === seat || x.to === seat)) return;
    // Even when this seat was not in an exchange, some higher cards can
    // be known to belong to other seats. A resist fixes both big jokers.
    const unavailable = new Set([v.exposed]);
    for (const x of v.exchanges || []) {
      unavailable.add(x.card);
      unavailable.add(x.back);
    }
    const noBigJoker = v.resist && (v.last?.length === 4 ? v.last[3] !== seat :
      v.last?.length === 2 && v.last.includes(seat));
    const available = pool.cards.filter(c => !unavailable.has(c) && !(noBigJoker && G.rank(c) === 16));
    const replies = G.moves(available,v.level,offer).filter(m => m.cards.length === n);
    if (!replies.length) return;
    // A different length prevents an immediate exit (bombs need >= 4).
    // With a forced shape, accept only an alternative nobody can beat in n.
    const safe = legal.filter(m => !bomb(m) && m.cards.length !== n && keepsAll(v,m,before))
      .sort((a,b) => b.cards.length - a.cards.length || a.rank-b.rank)[0] ||
      legal.find(m => !bomb(m) && m.cards.length === n && keepsAll(v,m,before) &&
        !replies.some(r => G.beats(r,m,v.level)) && G.beats(m,offer,v.level));
    if (!safe) return;
    const why = safe.cards.length !== n ? '换个张数，下家这次就不能直接走完。' :
      '改出 ' + short(safe) + '，下家就没有更大的同型牌。';
    const what = n === 1 ? '一张比 ' + short(offer) + ' 大的单牌' : '比这手大的对子';
    return {kind:'risk',title:'下家只剩 ' + n + ' 张，留意送走对手',
      reason:(actual ? '这样出' : '你过牌') + '后，下家若有' + what + '，就能直接出完。' + why,
      alternative:safe};
  }

  G.diagnose = function diagnose(v, actual) {
    if (!v.hand.length) return [];
    const finish = bestFinish(v.hand, v.level, v.target);
    if (finish) {
      const place = (v.finish || []).length;
      const award = place === 0 ? '拿到头游' : place === 1 ?
        (v.finish[0] === partner(v) ? '与搭档包揽前两名' : '拿到二游，避免双下') : '拿到三游，避免垫底';
      if (!actual || actual.cards.length !== v.hand.length) {
        return [finishChoice(v,actual,finish,award)];
      }
      if ((place === 0 || (place === 1 && v.finish[0] !== partner(v))) &&
          G.beats(finish,actual,v.level)) {
        return [{kind:'tip',title:'同一手牌可以声明得更大',
          reason:'你已能' + award + '。这组牌也能当作 ' + short(finish) + '，更有机会让搭档接风。',
          alternative:finish}];
      }
      return [{kind:'good',title:'及时出完，' + award,
        reason:'这一手已经确定了你的名次。' + (place === 0 ? '接下来还要看搭档的名次才能确定升级数。' : '')}];
    }
    const pool = outside(v);
    const relay = kingsLast(v,actual,pool);
    if (relay) return [relay];
    const legal = G.moves(v.hand,v.level,v.target);
    if (!legal.length) return [];
    const feed = feedPartner(v,actual,pool,legal);
    if (feed) return [feed];
    if (actual && bomb(actual) && guaranteedRelay(v)) {
      const end = passCloses(v) ? '下家也已出完。你若过牌，本圈立即结束，' : '下家也压不住这一手。你若过牌，';
      return [{kind:'tip',title:'这里过牌也能接风',
        reason:'搭档已走，' + end + '下圈由你先出，可以把炸弹留在手里。',
        alternative:null}];
    }
    const before = intact(v.hand,v.level);
    return [feedRisk(v,actual,pool,legal,before), splitBomb(v,actual,legal,before)].filter(Boolean)
      .map(x=>({...x,title:typography(x.title),reason:typography(x.reason)}));
  };

  // Cards with the same printed face in the two packs are interchangeable.
  function samePlay(a,b) {
    if (!a || !b) return a === b;
    const faces = m => m.cards.map(c => c%54).sort((x,y)=>x-y).join(',');
    return a.type === b.type && a.rank === b.rank && faces(a) === faces(b) &&
      (a.type !== 'full' || a.as[3] === b.as[3]);
  }
  function passOutcome(v) {
    const won = v.counts[v.owner] ? v.owner : (v.owner+2)%4;
    const prefix = passCloses(v) ? '你一过，本圈就结束，' : '若后面也没人压，';
    return prefix + (won === v.owner ? '下圈由' + seatName(v,won) + '先出。' : seatName(v,won) + '就能接风。');
  }
  function expense(v, m, before) {
    const after = intact(rest(v.hand,m),v.level);
    const lost = [...before.keys()].find(k => !after.has(k));
    const costs=[];
    if (lost && !bomb(m)) costs.push('会拆开' + before.get(lost));
    if (m.type==='full' && G.power(m.as[3],v.level)>=15) {
      const pair=m.as[3]===v.level?'一对级牌 '+G.face(v.level):'一对'+G.face(m.as[3]);
      costs.push('要带走'+pair+'，三带二只比三张 '+G.face(m.rank)+'，这对牌不能提高牌力');
    }
    if(costs.length)return costs.join('，还');
    const w = m.cards.filter(c => G.wild(c,v.level)).length;
    if (w) return '要用掉 ' + w + ' 张逢人配';
    if (bomb(m)) return '要用掉一组炸弹';
    if (m.type === 'full' && v.hand.filter(c=>G.rank(c)===m.as[3]).length === 3) {
      return '会把手里的三张 ' + G.face(m.as[3]) + ' 拆成一对带走，留下单张 ' + G.face(m.as[3]);
    }
    if (m.type === 'single' || m.type === 'pair') {
      const n = v.hand.filter(c=>G.rank(c)===m.rank).length;
      if (n === 2 && m.type === 'single') return '会拆开一对 ' + G.face(m.rank);
      if (n === 3) return '会拆开三张 ' + G.face(m.rank);
    }
    return '';
  }
  function compare(v, m, alt, before) {
    if (alt === undefined || samePlay(m,alt)) return '';
    if (!alt) return '另一种选择是过牌，留住' + playName(m) + '。' + passOutcome(v);
    const name = playName(alt), left = rest(v.hand,alt);
    if (!left.length) return '改出' + name + '可以直接走完。';
    const cost = expense(v,alt,before);
    const one = bestFinish(left,v.level,null);
    if (one) return '换成' + name + '，手里只剩' + playName(one) + '，再有先手就能出完。';
    if (alt.cards.length > m.cards.length) return '改出' + name + '能多走 ' +
      (alt.cards.length - m.cards.length) + ' 张' + (cost ? '，但' + cost : '') + '。';
    if (cost) return '也可以出' + name + '，但' + cost + '。';
    if (alt.type === 'single' && alt.cards.length < m.cards.length && m.cards.every(c=>left.includes(c)))
      return '另一条路是先处理' + name + '，留着' + playName(m) + '争取下一次牌权。';
    if (G.beats(m,alt,v.level)) return '改出' + name + '也合法，能省下更大的牌，但这手更容易被压。';
    if (G.beats(alt,m,v.level)) return '若想提高这一手的点数，还可以出' + name + '。';
    return '也可以先打' + name + '，之后还剩 ' + left.length + ' 张。';
  }
  function shape(v,m,left,before) {
    const one = bestFinish(left,v.level,null);
    if (one) return '手里只剩' + playName(one) + '，再拿到先手就能走完。';
    const substitutions = m.cards.flatMap((id,i) =>
      G.wild(id,v.level) && m.as[i] !== v.level ? [G.face(m.as[i])] : []);
    if (substitutions.length) return '用' + (substitutions.length===2 ? '两张' : '') +
      '♥' + G.face(v.level) + ' 补出 ' + substitutions.join('、') + '，这一手走了 ' + m.cards.length +
      ' 张，手里还剩 ' + left.length + ' 张。';
    if (!bomb(m)) {
      const cost = expense(v,m,before);
      if (cost) return '这样出' + cost + '，手里还剩 ' + left.length + ' 张。';
      if (m.type === 'single' && !left.some(c => G.rank(c) === m.rank)) {
        if (G.power(m.rank,v.level)>=15)
          return '你用掉了一张' + (m.rank === v.level ? '级牌' : '王') + '争牌权，手里还剩 ' + left.length + ' 张。';
        const protectedCards=[...before.values()];
        if(v.hand.filter(c=>G.rank(c)===v.level&&!G.wild(c,v.level)).length===2)
          protectedCards.push('一对级牌 '+G.face(v.level));
        if(!v.target&&protectedCards.length>1)
          return '这张 '+G.face(m.rank)+' 没有同点搭子。先出它可以保留'+protectedCards.join('、')+'，之后还有机会争回牌权。';
        const runs=G.moves(v.hand,v.level).filter(x => x.type === 'straight' &&
          x.cards.includes(m.cards[0]) && !x.cards.some(c=>G.wild(c,v.level)));
        const run=runs.find(x=>keepsAll(v,x,before))||runs[0];
        if (run) return '这张 ' + G.face(m.rank) + ' 没有同点搭子，不过也可以留着拼' + playName(run) +
          (expense(v,run,before) ? '。这样拼' + expense(v,run,before) : '') + '。';
        if (G.power(m.rank,v.level) >= 13 && v.target) return '这是手里唯一的 ' + G.face(m.rank) + '，可以不拆对子就接住上手。';
        return '这张 ' + G.face(m.rank) + ' 没有同点搭子，先走掉就不用留到残局单独处理。';
      }
      if (m.type === 'full') {
        return '三带二只比三张的点数。带走一对 ' + G.face(m.as[3]) +
          (G.power(m.as[3],v.level) >= 14 ? ' 不会抬高这手牌的大小，也少了一对以后能用的大牌。' : '，省下了单独出这对牌的一次机会。');
      }
      if (m.type === 'pair' && !v.target && G.power(m.rank,v.level) <= 11) {
        const pairs = G.moves(v.hand,v.level).filter(x=>x.type==='pair' && !x.cards.some(c=>G.wild(c,v.level)));
        if (pairs.every(x=>!G.beats(m,x,v.level))) return '这是你能打出的最小天然对子，先处理掉它，就少一手需要送走的小牌。';
      }
    }
    const saved = [...intact(left,v.level).values()];
    if (saved.length) return '打完还剩 ' + left.length + ' 张，手里保留了' + saved.slice(0,2).join('和') + '，以后还能争牌权。';
    return '你一次走了 ' + m.cards.length + ' 张，手里还剩 ' + left.length + ' 张。';
  }
  function explanation(v, actual, alternative) {
    const before = intact(v.hand,v.level), target = v.target;
    const owner = target ? seatName(v,v.owner) : '';
    const ally = target && v.owner === partner(v);
    if (!actual) {
      if (!target) return '这一圈由你先出，可以先看哪些散牌需要单独处理。';
      const legal = G.moves(v.hand,v.level,target);
      const lead = owner + '出了' + playName(target) + '。';
      if (!legal.length) return lead + '你手中没有能压住这手的牌，只能过牌。' + passOutcome(v);
      const option = alternative || legal.find(m => !expense(v,m,before)) || legal[0];
      const cost = expense(v,option,before);
      const choice = ally ? (v.counts[v.owner] ? '你让搭档继续占先。' : '搭档已经走完。') : '你选择先不压。';
      return lead + choice + passOutcome(v) +
        (legal.every(bomb) ? '若要接，只能动炸弹。' :
          '也可以用' + playName(option) + '接' + (cost ? '，但' + cost : '') + '。');
    }
    const left = rest(v.hand,actual);
    const intro = target ? '你用' + playName(actual) + '压过了' + owner + '的' + playName(target) + '。' :
      '你先出' + playName(actual) + '。';
    if (!left.length) return intro + '这手刚好出完，即使有人再压，也不会改变你的名次。';
    const pool = outside(v), maxOther = Math.max(...v.counts.filter((_,s)=>s!==v.seat));
    const replies = G.moves(pool.cards,v.level,actual).filter(m=>m.cards.length<=maxOther);
    const higher = new Set(replies.filter(m=>!bomb(m)).map(m=>m.rank));
    let note = '';
    if (!replies.length) note = '按已出牌和各家余牌，没人能压住这手，你下圈仍能先出。';
    else if (!bomb(actual) && replies.every(bomb)) note = '其他三家没有更大的同型牌，想接只能用炸弹。';
    else if (ally) note = v.counts[v.owner] ? '搭档原本占先，你现在接手争牌权，也要考虑他是否还想继续领出。' :
      '搭档已经走完。若你选择过牌，后面也没人再压，你就能接风。';
    else if (actual.type === 'single' && G.power(actual.rank,v.level) >= 13)
      note = higherSingles(pool,v.level,actual);
    else if (higher.size === 1 && (actual.type === 'pair' || actual.type === 'triple')) {
      const rank = [...higher][0];
      note = '若不用炸弹，想压这手就得凑出' + (actual.type==='pair' ? '一对' : '三张') + G.face(rank) + '。';
    }
    else if (v.counts[next(v)] > 0 && v.counts[next(v)] <= 2 && actual.cards.length > v.counts[next(v)])
      note = '下家只剩 ' + v.counts[next(v)] + ' 张，接不了这个张数。';
    return intro + shape(v,actual,left,before) + note + compare(v,actual,alternative,before);
  }
  // Compare legal five-card runs by interval and suit. Keep the reading
  // requiring the fewest wildcards, including low aces and duplicate decks.
  function runReadings(cards,level) {
    const runs=new Map();
    if(cards.length<5)return runs;
    for(const m of G.moves(cards,level)){
      if(m.type!=='straight'&&m.type!=='flush')continue;
      const key=m.rank*5+(m.suit??4);
      const needs=m.as.filter((_,i)=>G.wild(m.cards[i],level));
      if(!runs.has(key)||needs.length<runs.get(key).needs.length)
        runs.set(key,{...m,needs});
    }
    return runs;
  }
  const runName=m=>(m.suit==null?'':'♠♥♣♦'[m.suit])+G.face(m.rank-4)+'–'+G.face(m.rank)+
    (m.suit==null?' 顺子':' 同花顺');
  function affectedRun(hand,left,level,move) {
    if(hand.length<5)return;
    const before=runReadings(hand,level),after=runReadings(left,level);
    const spent=move.cards.filter(c=>!G.wild(c,level));
    const candidates=[];
    for(const [key,old] of before){
      if((move.type==='straight'||move.type==='flush')&&move.rank===old.rank)continue;
      const hit=spent.find(c=>old.as.includes(G.rank(c))&&(old.suit==null||G.suit(c)===old.suit));
      if(hit==null&&(!old.needs.length||spent.length===move.cards.length))continue;
      const now=after.get(key);
      if(old.needs.length&&now&&now.needs.length===old.needs.length)continue;
      const changed=!now||now.needs.length>old.needs.length;
      candidates.push({old,now,hit,changed});
    }
    // One concrete example is more useful than listing overlapping windows.
    candidates.sort((a,b)=>a.old.needs.length-b.old.needs.length||b.changed-a.changed||
      (b.old.type==='flush')-(a.old.type==='flush')||b.old.rank-a.old.rank);
    if(!candidates.length)return;
    const {old,now,hit}=candidates[0];
    const name=(old.needs.length?' ':'天然 ')+runName(old);
    const wild='♥'+G.face(level);
    if(now&&!now.needs.length){
      const spare=(old.suit==null?'同点的 ':'另一张 '+'♠♥♣♦'[old.suit])+G.face(G.rank(hit));
      return {text:'还有'+spare+'，仍能组成'+name+'。'};
    }
    // Removing the only off-suit card can leave a natural flush instead
    // of a plain straight. Never describe this interval as lost.
    const other=[...after.values()].find(m=>m.rank===old.rank&&!m.needs.length&&m.type!==old.type);
    if(other&&old.type==='straight')
      return {text:'同一区间还可以组成天然 '+runName(other)+'。'};
    const plain=other?'普通顺子仍在。':'';
    if(!now)return {text:'余牌已凑不出原来的'+name+'。'+plain};
    const missing=now.needs.map(r=>(now.suit==null?'':'♠♥♣♦'[now.suit])+G.face(r)).join('、');
    const use=now.needs.length===1?wild+' 作 ':'两张 '+wild+' 分别作 ';
    return {text:'原来的'+name+'现在要用 '+use+missing+' 才能补齐。'+plain,
      missing,needs:now.needs,ranks:now.as};
  }

  G.structureFacts = (hand,level,move) => {
    if(!move?.cards?.length||move.cards.length===hand.length)return [];
    const left=rest(hand,move),wild='♥'+G.face(level);
    const count=(cards,r)=>cards.filter(c=>!G.wild(c,level)&&G.rank(c)===r).length;
    const wilds=left.filter(c=>G.wild(c,level)).length;
    const used=move.cards.some(c=>G.wild(c,level));
    const run=affectedRun(hand,left,level,move);
    const lead='出'+(move.type==='single'?' '+short(move):playName(move))+' 后，';
    const facts=run?[run.text]:[];
    // A triple's three natural cards and the hearts are separate resources.
    // Check them after removing the exact physical cards of this move.
    const ranks=[...new Set(hand.map(G.rank))].filter(r=>r<=14)
      .sort((a,b)=>G.power(b,level)-G.power(a,level));
    for(const r of ranks){
      const n=count(left,r);
      if(!n||n>=3||count(hand,r)!==3)continue;
      const face=G.face(r),remain=(n===2?'一对 ':'一张 ')+face;
      if(!wilds&&!used)facts.push('三张 '+face+' 拆开后还剩'+remain+'。');
      else facts.push('原来三张 '+face+' 加一张 '+wild+' 能成 '+face+' 炸，现在只剩'+remain+
        (n+wilds<4?'，配牌也不够补成炸弹。':'，要用两张 '+wild+' 才能补成炸弹。'));
      break;
    }
    if(run?.missing||used){
      const r=ranks.find(rank=>count(left,rank)===3);
      if(r!=null){
        const face=G.face(r);
        if(!wilds)facts.push('这手用完了 '+wild+'，余下三张 '+face+' 无法再补成炸弹。');
        else {
          const bombFact='余下三张 '+face+' 加一张 '+wild+' 能组成 '+face+' 炸。';
          let conflict='';
          if(run?.needs?.length===wilds)
            conflict=(wilds===1?'只剩一张 '+wild+'，补了 '+run.missing+' 就':'两张 '+wild+
              ' 都要用来补 '+run.missing+'，')+'不能再补 '+face+' 炸。';
          else if(run?.needs&&run.ranks.includes(r)&&!run.needs.includes(r))
            conflict='顺子还需要一张 '+face+' 或另一张配，余牌不够再凑 '+face+' 炸。';
          if(conflict&&facts.length<2)facts.push(bombFact,conflict);
          else facts.push(bombFact+conflict);
        }
      }
    }
    if(facts.length)facts[0]=lead+facts[0];
    return facts;
  };

  // The payer cannot yet know the return. A recipient already knows which
  // tribute is coming in, but may only send one of the original 27 cards.
  G.exchangeAnalysis = (hand,level,{pay,sent,received}) => {
    const legal=(pay?G.tributeOptions:G.returnOptions)(hand,level);
    if(!legal.includes(sent)||(!pay&&received==null))return null;
    const pool=pay?hand:hand.concat(received);
    const options=new Map(legal.map(c=>[c%54,c]));
    options.set(sent%54,sent);
    const flushes=G.handFlushes(pool,level), capacity=G.maxFlushes(pool,level).length;
    const signature=m=>m.suit*16+m.rank;
    const need=m=>m.cards.filter(c=>G.wild(c,level)).length;
    const run=m=>'♠♥♣♦'[m.suit]+G.face(m.rank-4)+'–'+G.face(m.rank);
    const count=(cards,r)=>cards.filter(c=>G.rank(c)===r).length;
    const kings=count(pool,15)+count(pool,16)===4;
    // Suit changes the value of a flush but not the number of unrestricted
    // leads. Reuse the count for duplicate ranks with the same wildcard status.
    const minimum=new Map();
    const rows=[...options.values()].map(id=>{
      const left=pool.filter(c=>c!==id), rank=G.rank(id), copies=count(pool,rank);
      const key=G.wild(id,level)?0:rank;
      if(!minimum.has(key))minimum.set(key,G.partition(left,level)?.length??null);
      const turns=minimum.get(key);
      const available=G.handFlushes(left,level);
      const kept=new Map(available.map(m=>[signature(m),m]));
      const lost=flushes.filter(m=>!kept.has(signature(m)));
      const needMore=flushes.filter(m=>kept.has(signature(m))&&need(kept.get(signature(m)))>need(m));
      const max=G.maxFlushes(left,level).length;
      const breakBomb=copies===4||(kings&&rank>14);
      const shape=kings&&rank>14?'拆四大天王':copies===1?'去掉单张 '+G.face(rank):
        copies===2?'拆一对 '+G.face(rank):copies===3?'三张 '+G.face(rank)+' 留一对':
        copies===4?'拆掉四张 '+G.face(rank)+' 的炸弹':copies+' 张 '+G.face(rank)+' 炸留 '+(copies-1)+' 张';
      const facts=[shape];
      if(G.wild(id,level))facts.push('交出一张逢人配');
      if(lost.length)facts.push('失去 '+lost.slice(0,2).map(run).join('、')+(lost.length>2?' 等 '+lost.length+' 种':'')+' 同花顺选法');
      if(needMore.length)facts.push(run(needMore[0])+' 需要多用一张配');
      if(capacity>max)facts.push('可同时摆的同花顺从 '+capacity+' 副减到 '+max+' 副');
      const risk=breakBomb||capacity>max;
      const cost=G.handCost(left,level)+(pay?0:.04*G.power(rank,level));
      return {id,turns,max,risk,cost,lost:lost.map(run),needMore:needMore.map(run),
        shape,reason:facts.join('，')+'。',weakens:copies>4,wild:G.wild(id,level)};
    });
    // First avoid losing whole groups, then preserve flexibility. The local
    // player's estimate only breaks ties within those structural priorities.
    rows.sort((a,b)=>a.risk-b.risk||a.wild-b.wild||a.weakens-b.weakens||
      a.lost.length-b.lost.length||a.needMore.length-b.needMore.length||
      a.cost-b.cost||(a.turns??99)-(b.turns??99)||G.rank(a.id)-G.rank(b.id)||G.suit(a.id)-G.suit(b.id));
    const actual=rows.find(x=>x.id===sent),best=rows[0];
    const same=actual.risk===best.risk&&actual.wild===best.wild&&actual.weakens===best.weakens&&
      actual.lost.length===best.lost.length&&actual.needMore.length===best.needMore.length&&
      actual.turns===best.turns&&Math.abs(actual.cost-best.cost)<1e-6;
    const risk=actual.risk&&!best.risk;
    const verdict=rows.length===1?'唯一牌面':risk?'可避免拆牌':same?'符合参考':'可比较';
    return {rows,actual,best,capacity,same,risk,verdict};
  };
  G.explain = (v,actual,alternative) => typography(explanation(v,actual,alternative));
  G.moveCost=(v,m)=>m&&m.cards.length<v.hand.length?typography(expense(v,m,intact(v.hand,v.level))):'';
})();
