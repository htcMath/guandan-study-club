// Paired simulations. The default path sees one player's observation only.
(() => {
  'use strict';
  const G = globalThis.GD;
  const seats = [0, 1, 2, 3];
  const validCard = c => Number.isInteger(c) && c >= 0 && c < 108;
  const pause = () => new Promise(resolve => setTimeout(resolve, 0));

  function generator(seed) {
    let x = seed >>> 0;
    return () => {
      x = (Math.imul(1664525, x) + 1013904223) >>> 0;
      return x / 4294967296;
    };
  }

  // Public facts constrain ownership after the exchange. Returned cards
  // weren't in the payer's hand when they had to give their highest card.
  function restrictions(v) {
    const fixed = new Map();
    const exchanges = v.exchanges || [];
    const power = c => G.power(G.rank(c), v.level);
    function mark(c, s) {
      if (!validCard(c) || !seats.includes(s) || fixed.has(c)) return false;
      fixed.set(c, s);
      return true;
    }
    if (v.exposed != null && !mark(v.exposed, v.first)) return null;
    let paidBigJokers = 0;
    for (const x of exchanges) {
      if (x.from === x.to || !mark(x.card, x.to) || !mark(x.back, x.from) ||
          G.wild(x.card, v.level)) return null;
      if (G.rank(x.card) === 16 && ++paidBigJokers > 1) return null;
    }
    const last = v.last || [];
    let resisting = null;
    if (v.resist) {
      if (exchanges.length) return null;
      if (last.length && (last[0] + 2) % 4 === last[1]) {
        resisting = seats.filter(s => s % 2 !== last[0] % 2);
      } else if (last.length === 4) {
        resisting = [last[3]];
      } else {
        resisting = seats.filter(s => s !== v.first);
      }
    }
    return (c, s) => {
      if (fixed.has(c)) return fixed.get(c) === s;
      if (resisting && G.rank(c) === 16 && !resisting.includes(s)) return false;
      for (const x of exchanges) {
        // A second big joker on the paying side would have cancelled tribute.
        if (s === x.from && (G.rank(c) === 16 ||
            (!G.wild(c, v.level) && power(c) > power(x.card)))) return false;
        if (s === x.to && power(x.back) > 10 && power(c) < power(x.back)) return false;
      }
      return true;
    };
  }

  function makeDraw(v, hands, random) {
    const allowed = restrictions(v);
    const me = v.seat;
    if (!allowed || !seats.includes(me) || v.hand.length !== v.counts[me] ||
        !seats.every(s => Number.isInteger(v.counts[s]) && v.counts[s] >= 0 && v.counts[s] <= 27))
      return null;
    const seen = new Set();
    function take(c, s) {
      if (!validCard(c) || seen.has(c) || !allowed(c, s)) return false;
      seen.add(c);
      return true;
    }
    for (const row of v.history) {
      if (row.move && !row.move.cards.every(c => take(c, row.seat))) return null;
    }
    if (hands != null) {
      if (!seats.every(s => hands[s]?.length === v.counts[s] &&
          hands[s].every(c => take(c, s))) || !v.hand.every(c => hands[me].includes(c))) return null;
      const snapshot = hands.map(h => h.slice());
      return () => snapshot;
    }
    if (!v.hand.every(c => take(c, me))) return null;
    const other = seats.filter(s => s !== me);
    const counts = other.map(s => v.counts[s]);
    const pool = [];
    for (let c = 0; c < 108; c++) {
      if (seen.has(c)) continue;
      let mask = 0;
      for (let i = 0; i < 3; i++) if (allowed(c, other[i])) mask |= 1 << i;
      if (!mask) return null;
      pool.push({c, mask});
    }
    if (pool.length !== counts[0] + counts[1] + counts[2]) return null;
    pool.sort((a,b) => a.mask - b.mask);

    // Count completions for each triple of remaining seat sizes. Weighting a
    // destination by its completion count avoids bias from greedy dealing,
    // even when one payer can receive very few of the remaining cards.
    const memo = new Float64Array(28 ** 3).fill(-1);
    function ways(a, b, c) {
      if (!a && !b && !c) return 1;
      const key = (a * 28 + b) * 28 + c;
      if (memo[key] >= 0) return memo[key];
      const {mask} = pool[pool.length - a - b - c];
      const n = (a && (mask & 1) ? ways(a-1, b, c) : 0) +
                (b && (mask & 2) ? ways(a, b-1, c) : 0) +
                (c && (mask & 4) ? ways(a, b, c-1) : 0);
      memo[key] = n;
      return n;
    }
    if (!ways(...counts)) return null;
    return () => {
      const sample = seats.map(s => s === me ? v.hand.slice() : []);
      let [a,b,c] = counts;
      for (const {c: card, mask} of pool) {
        const r = random() * ways(a, b, c);
        const left = a && (mask & 1) ? ways(a-1, b, c) : 0;
        const middle = b && (mask & 2) ? ways(a, b-1, c) : 0;
        if (r < left) { sample[other[0]].push(card); a--; }
        else if (r < left + middle) { sample[other[1]].push(card); b--; }
        else { sample[other[2]].push(card); c--; }
      }
      // Equivalent choices in the policy can depend on hand order.
      for (const s of other) {
        const h = sample[s];
        for (let i = h.length - 1; i > 0; i--) {
          const j = Math.floor(random() * (i+1));
          [h[i],h[j]] = [h[j],h[i]];
        }
      }
      return sample;
    };
  }

  // Both G.choose and the DanKS adapter take any legal whole-hand finish,
  // even over a partner. A pass alone says nothing about smaller replies.
  const bots = new Set(['basic', 'standard', 'advanced', 'danks']
    .flatMap(name => [name, 'auto-' + name]));
  function historyFilter(v) {
    const later = seats.map(() => []);
    const checks = [];
    for (let i = v.history.length - 1; i >= 0; i--) {
      const {seat, move, trick, actor} = v.history[i];
      const cards = later[seat];
      if (!cards) continue;
      const left = v.counts[seat] + cards.length;
      // Restore this play too, regardless of who controlled the seat.
      if (move) cards.push(...move.cards);
      const size = v.counts[seat] + cards.length;
      if (!left || size > 10 || !bots.has(actor) || !Number.isInteger(trick) || trick < 1) continue;
      let target = null;
      for (let j = i - 1; j >= 0 && v.history[j].trick === trick; j--) {
        if (v.history[j].move) { target = v.history[j].move; break; }
      }
      if (!move && !target) continue; // Missing lead, no reliable inference.
      if (target && size < 4 && size !== target.cards.length) continue;
      checks.push({seat, cards:cards.slice(), target});
    }
    if (!checks.length) return null;
    return hands => checks.every(({seat, cards, target}) =>
      !G.classify(hands[seat].concat(cards), v.level).some(m => G.beats(m, target, v.level)));
  }

  function position(v, hands) {
    let passes = 0;
    if (v.target) {
      for (let i = v.history.length - 1; i >= 0 && !v.history[i].move; i--) passes++;
    }
    const last = v.history.at(-1);
    return {
      record: {exposed:v.exposed, last:(v.last || []).slice(), actions:[]},
      hands:hands.map(h => h.slice()), turn:v.seat, level:v.level,
      levels:(v.levels || [v.level, v.level]).slice(), first:v.first,
      exchanges:v.exchanges || [], resist:!!v.resist, pending:[], result:null,
      history:v.history.slice(), finish:v.finish.slice(), owner:v.owner,
      target:v.target, passes, trick:(last?.trick || 1) + (last && !v.target ? 1 : 0)
    };
  }

  G.compareLines = async function compareLines(view, lines, opts = {}) {
    lines = lines.slice();
    const results = lines.map(() => ({wins:0, firsts:0, net:0, wind:0, losses:[0,0,0]}));
    const summary = {samples:0, results};
    const limit = opts.hands != null ? 1 : Math.floor(opts.samples ?? 24);
    if (!lines.length || !Number.isFinite(limit) || limit < 1 || opts.cancelled?.()) return summary;
    const draw = makeDraw(view, opts.hands, generator(opts.seed ?? 20261222));
    if (!draw) return summary;
    const me = view.seat;
    const start = {turn:me, target:view.target, level:view.level, hands:{[me]:view.hand}};
    if (!lines.every(m => G.legal(start, m))) return summary;

    const accepts = opts.hands == null ? historyFilter(view) : null;
    const deadline = opts.hands == null ? performance.now() + 20000 : Infinity;
    let rejected = 0;
    await pause();
    let due = performance.now() + 10;
    while (summary.samples < limit) {
      if (opts.cancelled?.() || performance.now() >= deadline) return summary;
      const deal = draw(), outcomes = [];
      if (accepts && !accepts(deal)) {
        // Contradictory or very rare observations must not stall the UI.
        if (++rejected >= 2048) return summary;
        if (performance.now() > due) {
          await pause();
          due = performance.now() + 10;
        }
        continue;
      }
      for (const lead of lines) {
        const g = position(view, deal);
        let wind = 0;
        G.step(g, lead);
        while (!g.result) {
          if (performance.now() > due) {
            await pause();
            if (opts.cancelled?.() || performance.now() >= deadline) return summary;
            due = performance.now() + 10;
          }
          const move = G.choose(G.view(g), 'standard');
          const inheriting = !move && g.owner === me && !g.hands[me].length;
          G.step(g, move);
          if (inheriting && !g.target && g.turn === (me + 2) % 4) wind = 1;
        }
        const won = g.result.team === me % 2;
        outcomes.push({wins:+won, firsts:+(g.finish[0] === me),
                       net:won ? g.result.gain : -g.result.gain, wind});
      }
      // Commit only complete pairs so a cancelled run stays comparable.
      outcomes.forEach((o, i) => {
        for (const key of Object.keys(o)) results[i][key] += o[key];
        if (o.net < 0) results[i].losses[-o.net - 1]++;
      });
      summary.samples++;
    }
    return summary;
  };
})();
