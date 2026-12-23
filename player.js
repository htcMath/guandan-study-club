// All agents receive a seat's observation, never the game's four hands.
(() => {
  'use strict';
  const GD = globalThis.GD ||= {};
  const bomb = m => ['bomb', 'flush', 'kings'].includes(m.type);
  const strength = (m, l) => ['straight', 'flush', 'pairs', 'plate'].includes(m.type)
    ? m.rank : GD.power(m.rank, l);
  const without = (hand, m) => hand.filter(c => !m.cards.includes(c));
  const partner = seat => (seat + 2) % 4;
  // If the same last cards admit several declarations, maximize the chance
  // that the partner receives the next lead.
  function finishMove(legal, n, level) {
    let best = null;
    for (const m of legal) {
      if (m.cards.length !== n) continue;
      if (!best || GD.beats(m, best, level) ||
          (!bomb(best) && !bomb(m) && m.type !== best.type &&
           strength(m, level) > strength(best, level))) best = m;
    }
    return best;
  }

  // Estimate the number of turns left, discounting cards that can win the lead.
  // Try all natural runs. Once the runs are removed, disjoint triples and pairs
  // can be matched directly. Memoization shares work across different leads.
  const runs = [];
  for (const [n, copies] of [[5, 1], [3, 2], [2, 3]]) {
    for (let a = 1; a <= 15 - n; a++) {
      runs.push({ ranks: Array.from({length: n}, (_, i) => a + i === 1 ? 14 : a + i), copies });
    }
  }
  function evaluator(level, budget = 4000) {
    const cache = new Map();
    function cost(v) {
      const key = v.join('');
      if (cache.has(key)) return cache.get(key);
      let total = 0, triples = 0, pairs = 0;
      for (let r = 2; r <= 16; ++r) {
        const k = v[r];
        if (!k) continue;
        const power = GD.power(r, level);
        if (k >= 4) { total += 0.04; continue; }
        if (k === 3) triples++;
        if (k === 2 && power < 15) pairs++;
        total += (k === 1 ? 1.16 : 1.04) - (power >= 15 ? 0.54 : power >= 13 ? 0.18 : 0);
      }
      if (v[15] === 2 && v[16] === 2) total -= 0.83;
      let best = total - 0.8 * Math.min(triples, pairs);
      if (cache.size >= budget) return best;
      for (const { ranks, copies } of runs) {
        if (ranks.some(r => v[r] < copies || v[r] >= 4)) continue;
        for (const r of ranks) v[r] -= copies;
        best = Math.min(best, 1 + cost(v));
        for (const r of ranks) v[r] += copies;
      }
      cache.set(key, best);
      return best;
    }
    return hand => {
      if (!hand.length) return 0;
      const v = new Array(17).fill(0), suits = [0, 0, 0, 0];
      let wilds = 0;
      for (const id of hand) {
        if (GD.wild(id, level)) { ++wilds; continue; }
        const r = GD.rank(id);
        v[r]++;
        if (r <= 14) suits[GD.suit(id)] |= (1 << r) | (r === 14 ? 2 : 0);
      }
      let flushes = 0;
      for (const s of suits) if (s & (s >> 1) & (s >> 2) & (s >> 3) & (s >> 4)) flushes++;
      const natural = cost(v);
      // A flexible wild may complete a run or a bomb. Don't count it as
      // an ordinary singleton, or spending it on a small pair looks too good.
      const result = natural - 0.84 * flushes - (hand.length > 5 ? .58 : .25) * wilds;
      return Math.max(.04, result);
    };
  }

  GD.handCost = (hand, level) => evaluator(level)(hand);

  function unseen(v) {
    const known = new Set(v.hand);
    for (const entry of v.history || []) {
      if (entry.move) for (const id of entry.move.cards) known.add(id);
    }
    return Array.from({length: 108}, (_, i) => i).filter(id => !known.has(id));
  }
  // The player immediately after us has already won first place, so our
  // partner can answer a lead before the other opponent. Equal ranks cannot
  // follow. Require a strict win for every possible last card of our partner.
  GD.guaranteedFeed = function guaranteedFeed(v, legal, outsideCards) {
    const {seat, hand, level, counts, finish} = v;
    const next = (seat + 1) % 4, other = (seat + 3) % 4;
    if (v.target || finish?.length !== 1 || finish[0] !== next || counts[next] !== 0 ||
        counts[partner(seat)] !== 1 || counts[other] < 1 || counts[seat] !== hand.length ||
        outsideCards.length !== 1 + counts[other] || finishMove(legal,hand.length,level)) return null;
    const known = new Set(hand);
    for (const a of v.history || []) if (a.move) for (const id of a.move.cards) known.add(id);
    if (new Set(outsideCards).size !== outsideCards.length ||
        outsideCards.some(c=>!Number.isInteger(c) || c<0 || c>=108 || known.has(c))) return null;

    const limit = Math.min(...outsideCards.map(c=>GD.power(GD.rank(c),level)));
    const estimate = evaluator(level);
    let best = null, cost = Infinity;
    for (const m of legal) {
      if (m.type !== 'single' || GD.power(m.rank,level) >= limit) continue;
      const left = without(hand,m);
      const n = hand.filter(c=>GD.rank(c) === m.rank).length;
      // Prefer leaving a one-play finish, otherwise protect combinations.
      const shape = GD.classify(left,level).length ? -1 : estimate(left);
      const price = shape + (n >= 4 ? .8 : n > 1 ? .1 : 0) + .005 * GD.power(m.rank,level);
      if (price < cost) { best = m; cost = price; }
    }
    return best;
  };

  function publicControl(v, unknown) {
    const dist = new Array(18).fill(0);
    let wilds = 0;
    for (const id of unknown) {
      if (GD.wild(id, v.level)) wilds++;
      else dist[GD.power(GD.rank(id), v.level)]++;
    }
    // The strongest possible ordinary reply, without assuming that a pass
    // proves absence or that all these cards really belong to one player.
    const top = [0, 0, 0, 0];
    for (let p = 2; p <= 17; p++) {
      for (let n = 1; n <= 3; n++) {
        if (dist[p] + (p <= 15 && (p === 15 || dist[p]) ? wilds : 0) >= n) top[n] = p;
      }
    }
    return m => {
      const n = m.cards.length;
      return n <= 3 && strength(m, v.level) >= top[n];
    };
  }

  // Passing over an opponent's play is weak evidence, not a hard constraint.
  // A player could be keeping a combination intact, especially on a high lead.
  function passSignals(v) {
    const signals = [new Map(), new Map(), new Map(), new Map()];
    let previous;
    for (const entry of (v.history || []).slice(-32)) {
      if (entry.move) previous = entry;
      else if (previous && previous.seat % 2 !== entry.seat % 2 &&
               entry.trick === previous.trick && !bomb(previous.move)) {
        const rank = strength(previous.move, v.level);
        const s = signals[entry.seat], type = previous.move.type;
        s.set(type, Math.min(rank, s.get(type) ?? 18));
      }
    }
    return signals;
  }

  // Low-cost play policy, also used for simulated players in sampled deals.
  function simple(v, legal) {
    const { seat, hand, counts, owner, target, level } = v;
    const mate = partner(seat);
    const win = finishMove(legal, hand.length, level);
    if (win) return win;
    if (target && owner === mate) return null;
    const a = counts[(seat + 1) % 4], b = counts[(seat + 3) % 4];
    const danger = (a && a <= 3) || (b && b <= 3);
    const histogram = new Array(17).fill(0);
    for (const id of hand) histogram[GD.rank(id)]++;
    let best = null, max = target ? 0 : -Infinity;
    for (const m of legal) {
      const n = m.cards.length, high = strength(m, level);
      const isBomb = bomb(m), left = hand.length - n;
      let value = 1.2 + .25 * n - .044 * high;
      if (isBomb) value -= 3.6 + n * .2;
      for (const id of m.cards) {
        if (GD.wild(id, level)) value -= 0.68;
        else if (!isBomb && histogram[GD.rank(id)] >= 4) value -= 1.8;
      }
      if (n <= 3 && histogram[m.rank] > n) value -= 0.62;
      if (!target) {
        if (n === a || n === b) value -= 1.6;
        if (counts[mate] === n && n <= 3 && a !== n) value += 1.3;
      }
      if (danger && (a === n || b === n)) value += .18 * high;
      if (isBomb && (danger || left <= 2)) value += 4.8;
      if (left === 1) value += 0.6;
      if (value > max) { max = value; best = m; }
    }
    return best;
  }

  function rankChoices(v, legal, unknown, signals) {
    const { seat, hand, counts, owner, target, level } = v;
    const mate = partner(seat), next = counts[(seat + 1) % 4], prev = counts[(seat + 3) % 4];
    const friend = counts[mate], allyLeads = target && owner === mate;
    const threat = Math.min(next || 99, prev || 99);
    const estimate = evaluator(level);
    const control = publicControl(v, unknown);
    const start = estimate(hand);
    const printed=Array(17).fill(0);
    for(const c of hand)printed[GD.rank(c)]++;
    const ranked = target ? [{move:null, score:0}] : [];
    const seen = new Set();
    for (const m of legal) {
      const n = m.cards.length, p = strength(m, level), isBomb = bomb(m);
      const key = m.type + '/' + m.rank + '/' + m.cards.join(',');
      if (seen.has(key)) continue;
      seen.add(key);
      const rest = without(hand, m);
      const one = rest.length <= 10 && (rest.length === 1 || GD.classify(rest, level).length > 0);
      const sure = control(m);
      let score = start - estimate(rest) + .078 * n - .024 * p;
      if (target) score -= .16;
      // Conserve high cards, particularly on lead, unless they bridge to a finish.
      if (isBomb) score -= 1 + .13 * (n - 4) + (m.type === 'kings' ? .35 : 0);
      else if (p >= 15) score -= target ? .04 : .46;
      // Only the triple sets the strength. A long, unpressured lead should
      // not spend a control pair or break a natural bomb just for length.
      if(!isBomb&&!target&&!one&&threat>5&&friend>5){
        if(m.type==='full'&&GD.power(m.as[3],level)>=15)score-=.75;
        if(m.cards.some(c=>{
          const r=GD.rank(c);
          return printed[r]>=4&&printed[r]-m.cards.filter(id=>GD.rank(id)===r).length<4;
        }))score-=1.1;
      }
      if (one) {
        score += .62;
        if (sure || isBomb) score += 2.46;
        else if (n <= 3) score += p * .055;
      }
      if (sure && target && !allyLeads && !one) score += .24;
      if (!target) {
        // Feed a nearly-out partner, avoid leading into the enemy's last card.
        if (friend === n && friend <= 3 && next !== n && !isBomb) score += 2.05 - .10 * p;
        if ((next === n || prev === n) && n <= 6 && !isBomb && !sure) score -= 2.2;
        if ((next === n || prev === n) && n <= 3) score += .10 * p;
        for (const s of [(seat + 1) % 4, (seat + 3) % 4]) {
          if (counts[s] && signals[s].get(m.type) <= p) score += .12;
        }
      } else if (allyLeads && (target.cards.length !== next || next > 3 || control(target))) {
        // A partner's unchallenged last trick passes the lead to us for free.
        score -= (!friend || friend <= 2 || bomb(target)) ? 8 : 2.4;
        if (one && !isBomb && friend > 4 && (sure || rest.length === 1)) score += 1;
      } else {
        // Stop an opponent who can go out on the next lead. A pass over an
        // opponent's last play may also give their partner a free lead.
        const urgent = threat <= 2 || (!counts[owner] && counts[partner(owner)] <= 5);
        if (urgent) score += isBomb ? 2.24 : 1.65;
        else if (threat <= 5 || hand.length <= 5) score += isBomb ? .83 : .42;
        if (n === next && n <= 3 && !isBomb) score += .21 * p + (sure ? .7 : 0);
        if (isBomb && !one && !urgent && threat > 5 && hand.length > 7) score -= .55;
        if (isBomb && !one && !urgent && threat <= 5 && bomb(target)) score += .8;
      }
      ranked.push({move:m, score});
    }
    ranked.sort((a, b) => b.score - a.score);
    return ranked;
  }

  // A deterministic shuffle makes a saved position reproducible. Only public
  // cards and the observation at the root can affect the sampled distribution.
  function randomFor(v) {
    let seed = 31 + v.seat + v.level * 17;
    for (const c of v.hand) seed = (Math.imul(seed, 31) + c) >>> 0;
    return () => {
      seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
      return seed / 4294967296;
    };
  }
  function sampler(v, unknown, random) {
    const known = [[], [], [], []];
    known[v.seat] = v.hand;
    const fixed = new Map();
    if (v.exposed != null && v.first != null) fixed.set(v.exposed, v.first);
    const hi = [17, 17, 17, 17], lo = [0, 0, 0, 0];
    for (const x of v.exchanges || []) {
      fixed.set(x.card, x.to);
      fixed.set(x.back, x.from);
      hi[x.from] = GD.power(GD.rank(x.card), v.level);
      const returned = GD.power(GD.rank(x.back), v.level);
      if (returned > 10) lo[x.to] = returned;
    }
    const pool = [], eligible = [new Set(), new Set(), new Set(), new Set()];
    for (const c of unknown) {
      if (fixed.has(c)) {
        if (fixed.get(c) === v.seat) return () => null;
        known[fixed.get(c)].push(c);
      } else {
        pool.push(c);
        const p = GD.power(GD.rank(c), v.level);
        for (let s = 0; s < 4; s++) {
          if (p >= lo[s] && (p <= hi[s] || GD.wild(c, v.level))) eligible[s].add(c);
        }
      }
    }
    const others = [0,1,2,3].filter(s => s !== v.seat)
      .sort((a,b) => eligible[a].size - eligible[b].size);
    return () => {
      for (let attempt = 0; attempt < 6; attempt++) {
        const hands = known.map(h => h.slice());
        for (let i = pool.length - 1; i > 0; --i) {
          const j = Math.floor(random() * (i + 1));
          [pool[i], pool[j]] = [pool[j], pool[i]];
        }
        for (const c of pool) {
          const s = others.find(s => hands[s].length < v.counts[s] && eligible[s].has(c));
          if (s === undefined) break;
          hands[s].push(c);
        }
        if (others.every(s => hands[s].length === v.counts[s])) return hands;
      }
      return null;
    };
  }
  function rollout(v, deal, first, cache) {
    const hands = deal.slice(), counts = v.counts.slice();
    const finish = (v.finish || []).slice();
    let { seat, target, owner, level } = v, move = first;
    for (let t = 0; t < 120; t++) {
      if (move) {
        hands[seat] = without(hands[seat], move);
        target = move;
        owner = seat;
        counts[seat] = hands[seat].length;
        if (!counts[seat]) {
          finish.push(seat);
          if (finish.length >= 3 || (finish.length === 2 && finish[1] === partner(finish[0]))) {
            const place = finish.indexOf(partner(finish[0]));
            const gain = place === 1 ? 3 : place === 2 ? 2 : 1;
            return (finish[0] % 2 === v.seat % 2 ? 1 : -1) * gain;
          }
        }
      }
      do { seat = (seat + 1) % 4; } while (!counts[seat] && seat !== owner);
      if (seat === owner) {
        if (!counts[seat]) seat = partner(seat);
        owner = target = null;
      }
      const hand = hands[seat], key = hand.join(',');
      let all = cache.get(key);
      if (!all) {
        all = GD.moves(hand, level);
        cache.set(key, all);
      }
      const legal = target ? all.filter(m => GD.beats(m, target, level)) : all;
      move = simple({seat, hand, counts, target, owner, level}, legal);
    }
    return 0;
  }
  function search(v, ranked, unknown, signals) {
    const candidates = ranked.slice(0, 5);
    for (const x of [ranked.find(x => !x.move), ranked.find(x => x.move && bomb(x.move))]) {
      if (x && !candidates.includes(x)) candidates.push(x);
    }
    if (candidates.length < 2) return ranked[0].move;
    const draw = sampler(v, unknown, randomFor(v)), cache = new Map(), sums = candidates.map(() => 0);
    const trials = unknown.length < 12 ? 36 : 18;
    let mass = 0;
    for (let i = 0; i < trials; i++) {
      const deal = draw();
      if (!deal) return ranked[0].move;
      let weight = 1;
      for (let s = 0; s < 4; s++) {
        if (s === v.seat || !signals[s].size) continue;
        const threshold = signals[s].get('single');
        if (threshold != null && deal[s].some(id => {
          const p = GD.power(GD.rank(id), v.level);
          return p > threshold && p <= 13 && !deal[s].some(c => c !== id && GD.rank(c) === GD.rank(id));
        })) weight *= .72;
      }
      mass += weight;
      for (let j = 0; j < candidates.length; j++) sums[j] += weight * rollout(v, deal, candidates[j].move, cache);
    }
    // Retain a small positional prior when several choices simulate similarly.
    let best = -Infinity, choice = null;
    candidates.forEach((x, j) => {
      const q = sums[j] / mass + .115 * x.score;
      if (q > best) { best = q; choice = x.move; }
    });
    return choice;
  }

  GD.choose = function choose(view, mode = 'standard') {
    const {hand, level, target, counts} = view;
    if (!hand.length) return null;
    const legal = GD.moves(hand, level, target || null);
    if (!legal.length) return null;
    const out = finishMove(legal, hand.length, level);
    if (out) return out;
    if (mode === 'basic') return simple(view, legal);
    const unknown = unseen(view);
    const feed = GD.guaranteedFeed(view, legal, unknown);
    if (feed) return feed;
    const signals = passSignals(view);
    const ranked = rankChoices(view, legal, unknown, signals);
    const total = counts.reduce((a, b) => a + b, 0);
    if (mode === 'advanced' && total <= 26 && total === unknown.length + hand.length) {
      return search(view, ranked, unknown, signals);
    }
    return ranked[0].move;
  };

  GD.returnCard = function returnCard(hand, options, level) {
    const estimate = evaluator(level);
    let best = Infinity, choice = options[0];
    for (const id of options) {
      const score = estimate(hand.filter(c => c !== id)) + .04 * GD.power(GD.rank(id), level) +
        (GD.wild(id, level) ? 4 : 0);
      if (score < best) { best = score; choice = id; }
    }
    return choice;
  };
})();
