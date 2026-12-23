// Each physical card has its own ID. A move keeps those IDs and, separately,
// the declared rank of each card so a replay never has to infer wildcard use.
(() => {
  'use strict';
  const GD = globalThis.GD ||= {};
  const rank = id => (id % 54 >= 52 ? id % 54 - 37 : id % 54 % 13 + 2);
  const suit = id => Math.floor(id % 54 / 13);
  const wild = (id, level) => id % 54 === 13 + level - 2;
  const power = (r, level) => r > 14 ? r + 1 : r === level ? 15 : r;
  const names = ['','A','2','3','4','5','6','7','8','9','10','J','Q','K','A','小王','大王'];
  const face = r => names[r] || '';
  const labels = {
    single: '单张', pair: '对子', triple: '三张', full: '三带二', straight: '顺子',
    pairs: '三连对', plate: '钢板', flush: '同花顺', kings: '四大天王'
  };
  const lengths = {straight: 5, flush: 5, pairs: 3, plate: 2};
  function describe(m) {
    if (!m) return '过牌';
    if (m.type === 'kings') return labels.kings;
    if (m.type === 'bomb') return m.cards.length + ' 炸 · ' + face(m.rank);
    let value = face(m.rank);
    if (m.type === 'full') value += ' 带 ' + face(m.as[3]);
    if (lengths[m.type]) value = face(m.rank - lengths[m.type] + 1) + '–' + value;
    return labels[m.type] + ' · ' + value;
  }

  // Non-overlapping strength bands let us reject ineligible shapes before
  // searching for actual cards. Level promotion never applies to runs.
  function strength(type, r, n, level) {
    if (type === 'kings') return 1000;
    if (type === 'flush') return 5 * 40 + 20 + r;
    if (type === 'bomb') return n * 40 + power(r, level);
    return lengths[type] ? r : power(r, level);
  }
  function beats(m, target, level) {
    if (!m) return false;
    if (!target) return true;
    const p = strength(m.type, m.rank, m.cards.length, level);
    return (m.type === target.type || p >= 160) &&
      p > strength(target.type, target.rank, target.cards.length, level);
  }

  // Both selection validation and AI move generation use the same patterns.
  // Each rank occurs in just one group. The first group defines a full house.
  const patterns = [], runs = [];
  function add(type, ranks, counts) {
    const as = ranks.flatMap((r, i) => Array(counts[i]).fill(r));
    const high = lengths[type] ? ranks[ranks.length - 1] : ranks[0];
    const shape = {type, ranks, counts, as, high, n: as.length};
    patterns.push(shape);
    if (type === 'flush') runs.push(shape);
  }
  for (let r = 2; r <= 16; r++) {
    add('single', [r], [1]);
    add('pair', [r], [2]);
    if (r > 14) continue;
    add('triple', [r], [3]);
    for (let n = 4; n <= 10; n++) add('bomb', [r], [n]);
    for (let p = 2; p <= 16; p++) if (p !== r) add('full', [r,p], [3,2]);
  }
  for (const [type, n] of Object.entries(lengths)) {
    const copies = type === 'pairs' ? 2 : type === 'plate' ? 3 : 1;
    for (let start = 1; start + n - 1 <= 14; start++) {
      add(type, Array.from({length:n}, (_, i) => start + i === 1 ? 14 : start + i), Array(n).fill(copies));
    }
  }
  const index = () => Array.from({length:17}, () => []);

  // For equivalent physical choices prefer to leave a potential flush intact.
  // Duplicate copies of the same suit and rank can be spent freely.
  function orderCards(byRank, bySuit, wildCount) {
    const cost = new Uint16Array(108);
    for (const suited of bySuit) {
      for (const {ranks} of runs) {
        let gaps = 0;
        for (const r of ranks) if (!suited[r].length) gaps++;
        if (gaps > wildCount) continue;
        for (const r of ranks) {
          const cards = suited[r];
          if (cards.length) cost[cards[cards.length - 1]] += [100, 10, 1][gaps];
        }
      }
    }
    for (const group of byRank) if (group.length > 1) group.sort((a,b) => cost[a] - cost[b]);
  }

  function enumerate(hand, level, target, exact) {
    const total = hand.length;
    if (!total || (exact && total > 10)) return [];
    const byRank = index(), bySuit = [index(),index(),index(),index()], ws = [];
    for (const id of hand) {
      const r = rank(id);
      if (wild(id, level)) ws.push(id);
      else {
        byRank[r].push(id);
        if (r < 15) bySuit[suit(id)][r].push(id);
      }
    }
    const result = [];
    if ((!exact || total === 4) && byRank[15].length === 2 && byRank[16].length === 2) {
      const m = {type:'kings', rank:16, cards:byRank[16].concat(byRank[15]), as:[16,16,15,15]};
      if (beats(m,target,level)) result.push(m);
    }
    if (!exact && total >= 5) orderCards(byRank, bySuit, ws.length);
    const minimum = target ? strength(target.type, target.rank, target.cards.length, level) : 0;
    const chosen = [];

    // The suit of a wildcard may be declared. Without a wildcard a natural
    // straight flush can never be submitted as a regular straight.
    function emit(shape, used, suitIndex) {
      const cards = chosen.slice(0,shape.n);
      if (shape.type === 'straight' && !used) {
        const s = suit(cards[0]);
        if (cards.every(c => suit(c) === s)) {
          let changed = false;
          for (let i = 0; i < 5; i++) {
            const other = byRank[shape.as[i]].find(c => suit(c) !== s);
            if (other !== undefined) {
              cards[i] = other;
              changed = true;
              break;
            }
          }
          if (!changed) return;
        }
      }
      const move = {type:shape.type, rank:shape.high, cards, as:shape.as.slice()};
      if (suitIndex >= 0) move.suit = suitIndex;
      result.push(move);
    }

    function choose(shape, groups, suitIndex, i, offset, used) {
      if (i === shape.ranks.length) {
        emit(shape,used,suitIndex);
        return;
      }
      const r = shape.ranks[i], need = shape.counts[i], pool = groups[r];
      const available = r > 14 ? 0 : ws.length - used;
      let least = Math.max(0, need - available);
      // A free-standing wildcard (or two on their own) has its printed
      // rank. In a run even a whole missing pair can be supplied by hearts.
      if (!lengths[shape.type] && r !== level) least = Math.max(1,least);
      for (let take = Math.min(need, pool.length); take >= least; take--) {
        for (let j = 0; j < take; j++) chosen[offset+j] = pool[j];
        for (let j = take; j < need; j++) chosen[offset+j] = ws[used+j-take];
        choose(shape,groups,suitIndex,i+1,offset+need,used+need-take);
      }
    }
    for (const shape of patterns) {
      const {type,n,high,ranks,counts} = shape;
      if (exact ? n !== total : n > total) continue;
      if (target && type !== 'bomb' && type !== 'flush' && type !== target.type) continue;
      if (minimum && strength(type,high,n,level) <= minimum) continue;
      let gaps = 0;
      for (let i = 0; i < ranks.length; i++) {
        const r = ranks[i];
        gaps += Math.max(0,counts[i] - byRank[r].length);
        if (gaps > ws.length) break;
      }
      if (gaps > ws.length) continue;
      if (type === 'flush') {
        for (let s = 0; s < 4; s++) choose(shape,bySuit[s],s,0,0,0);
      } else choose(shape,byRank,-1,0,0,0);
    }
    return result;
  }

  function classify(cards,level) {
    if (!Array.isArray(cards) || new Set(cards).size !== cards.length ||
        cards.some(c => !Number.isInteger(c) || c < 0 || c >= 108)) return [];
    return enumerate(cards,level,null,true);
  }
  const moves = (hand,level,target = null) => enumerate(hand,level,target,false);

  // One preview per suit and interval, even if the hand has duplicate copies
  // or a heart could replace a card we already hold.
  function handFlushes(hand,level) {
    if (hand.length < 5) return [];
    const pool = [], hearts = [], found = [[],[],[]];
    for (const id of hand) {
      if (wild(id,level)) hearts.push(id);
      else pool[id % 54] ??= id;
    }
    for (const {ranks,high} of runs) for (let s=0; s<4; s++) {
      let used = 0;
      const cards = ranks.map(r => pool[13*s+r-2] ?? hearts[used++]);
      if (used <= hearts.length)
        found[used].push({type:'flush', rank:high, suit:s, cards, as:ranks.slice()});
    }
    return found.flat();
  }

  // Runs may overlap, so a greedy first match is insufficient. Try each
  // multiset of intervals in a fixed order, allowing the same interval twice.
  // Using a natural card as soon as possible is safe: if a later run needed
  // that copy, the saved heart can take its place.
  function maxFlushes(hand,level) {
    let best = [];
    const path = [];
    function search(left,min) {
      if (path.length > best.length) best = path.slice();
      const limit = path.length + Math.floor(left.length/5);
      if (best.length >= limit) return;
      for (const move of handFlushes(left,level)) {
        const key = move.rank*4+move.suit;
        if (key < min) continue;
        path.push(move);
        search(left.filter(c => !move.cards.includes(c)),key);
        path.pop();
        if (best.length >= limit) break;
      }
    }
    search(hand,0);
    return best;
  }

  // Fewest unrestricted leads. The suit of a run changes its strength but
  // not whether it can be led. Keep the two flexible hearts in their own bin.
  function partition(hand,level) {
    if (!Array.isArray(hand) || hand.length>27 || new Set(hand).size!==hand.length ||
        hand.some(c=>!Number.isInteger(c) || c<0 || c>=108)) return null;
    if (!hand.length) return [];
    const bin = c => wild(c,level) ? 0 : rank(c);
    const pool = index(), byRank = index();
    for (const c of hand) pool[bin(c)].push(c);

    // One contiguous bit range per bin, at most 27 bits total. Keep the
    // lowest k bits set for k remaining copies. A subset test then checks all
    // required multiplicities at once, regardless of which copy was used.
    let offset=0;
    const start=[], active=[];
    const mask=pool.map((cards,r)=>{
      start[r]=offset;
      if (cards.length) active.push(r);
      offset+=cards.length;
      return ((1<<cards.length)-1)<<start[r];
    });
    const shapes=new Map();
    for (const m of moves(hand,level)) {
      const needed=new Uint8Array(17);
      for (const c of m.cards) needed[bin(c)]++;
      let bits=0;
      const parts=[];
      for (const r of active) if (needed[r]) {
        const n=needed[r], block=(1<<n)-1;
        bits |= block<<start[r];
        parts.push({r,n,block});
      }
      if (!shapes.has(bits)) shapes.set(bits,{bits,parts,size:m.cards.length});
    }
    const options=[...shapes.values()].sort((a,b)=>b.size-a.size);
    for (const move of options) for (const {r} of move.parts) byRank[r].push(move);
    active.sort((a,b)=>byRank[a].length-byRank[b].length);

    const cap=options[0].size, memo=new Map();
    let budget=20000;
    function solve(state,left) {
      if (memo.has(state)) return memo.get(state);
      if (--budget<0) return null;
      if (shapes.has(state)) {
        const finish={count:1,move:shapes.get(state),next:0};
        memo.set(state,finish);
        return finish;
      }
      // Some group must take the rarest remaining rank. Trying just those
      // groups is exhaustive, and avoids exploring permutations of a line.
      let choices, fewest=Infinity;
      for (const r of active) if (state & mask[r]) {
        let n=0;
        for (const {bits} of byRank[r]) if ((state & bits)===bits && ++n>=fewest) break;
        if (n<fewest) {
          choices=byRank[r];
          fewest=n;
          if (n===1) break;
        }
      }
      let best={count:Infinity};
      for (const move of choices) {
        if ((state & move.bits)!==move.bits || 1+Math.ceil((left-move.size)/cap)>=best.count) continue;
        let next=state;
        for (const {r,n,block} of move.parts) {
          // Remove the highest n occupied bits of this bin.
          const end=32-Math.clz32(state & mask[r]);
          next ^= block<<(end-n);
        }
        const rest=solve(next,left-move.size);
        if (!rest) return null; // Don't expose an unproven minimum.
        if (rest.count+1<best.count) best={count:rest.count+1,move,next};
        if (best.count===Math.ceil(left/cap)) break;
      }
      memo.set(state,best);
      return best;
    }
    let state=(1<<hand.length)-1;
    if (!solve(state,hand.length)) return null;
    const result=[];
    while (state) {
      const {move,next}=memo.get(state), ids=[];
      for (const {r,n} of move.parts) for (let i=0;i<n;i++) ids.push(pool[r].pop());
      const exact=classify(ids,level).reduce((best,m)=>beats(m,best,level)?m:best,null);
      if (!exact) return null;
      result.push(exact);
      state=next;
    }
    return result;
  }
  // Layout is private to the person holding these physical cards. It is
  // never part of the game, the record, a legal action or the AI view.
  function handGroups() {
    let key, held=new Set(), groups=[];
    function sync(next,hand) {
      if(key!==next){groups=[];key=next}
      held=new Set(hand);
      groups=groups.map(ids=>ids.every(id=>held.has(id))?ids:
        ids.filter(id=>held.has(id))).filter(ids=>ids.length);
    }
    const index=id=>groups.findIndex(ids=>ids.includes(id));
    const group=id=>groups[index(id)]||null;
    const blocks=()=>groups.map(ids=>ids.slice());
    const order=sorted=>groups.flat().concat(sorted.filter(id=>index(id)<0));
    function mode(ids) {
      if(!ids.length||new Set(ids).size!==ids.length||!ids.every(id=>held.has(id)))return '';
      const old=group(ids[0]);
      return old&&old.length===ids.length&&ids.every(id=>old.includes(id))?'ungroup':'group';
    }
    function toggle(ids) {
      const op=mode(ids);
      if(!op)return false;
      const used=new Set(ids);
      groups=groups.map(a=>a.filter(id=>!used.has(id))).filter(a=>a.length);
      if(op==='group')groups.push(ids.slice());
      return true;
    }
    return {sync,order,index,group,blocks,mode,toggle};
  }

  Object.assign(GD, {rank, suit, wild, power, face, beats, classify, moves, describe, partition,
    handFlushes, maxFlushes, handGroups});
})();
