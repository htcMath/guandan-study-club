'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
require('../cards.js');
require('../player.js');
require('../table.js');
const G = globalThis.GD;
const position = (hand, other = {}) => ({
  hand, seat: 0, level: 7, counts: [hand.length, 14, 9, 14], history: [],
  owner: null, target: null, finish: [], exchanges: [], ...other
});
const single = id => G.classify([id], 7)[0];
const modes = ['basic', 'standard', 'advanced'];

test('all agents finish immediately and prefer a straight flush declaration for the partner', () => {
  const v = position([1, 2, 3, 4, 18]); // 3–6 of spades plus wild
  for (const mode of modes) {
    const m = G.choose(v, mode);
    assert.equal(m.type, 'flush');
    assert.equal(m.rank, 7);
    assert.equal(m.cards.length, 5);
  }
});

test('preserve a natural bomb early but regain the lead before an opponent goes out', () => {
  const h = [1, 14, 27, 40, 7, 20, 10, 11, 12];
  const v = position(h, {owner: 3, target: single(53)});
  assert.equal(G.choose(v), null);
  assert.equal(G.choose({...v, counts: [9,1,9,4]}).type, 'bomb');
  assert.equal(G.choose(position(h)).type, 'pair');
});

test('pass over the partner, feed them a single, or block the next player with one card', () => {
  const hand = [2,6,19,32,11,52];
  const follow = position(hand, {owner: 2, target: single(1)});
  assert.equal(G.choose(follow), null);
  assert.equal(G.choose({...follow, counts: [6,1,9,14]}).rank, 15);
  const feed = G.choose(position(hand, {counts: [6,14,1,14]}));
  assert.equal(feed.type, 'single');
  assert.equal(feed.rank, 4);
  assert.equal(G.choose(position(hand, {counts: [6,1,9,14]})).type, 'triple');
});

test('remembering both big jokers reveals a controlling small joker', () => {
  const v = position([1,52]);
  assert.equal(G.choose(v).rank, 3);
  v.history.push({seat: 1, move: G.classify([53,107],7)[0]});
  assert.equal(G.choose(v).rank, 15);
});

// Synthetic late game. The seat to our left in turn order still has two
// cards, our partner has one, and the intervening opponent has gone out.
function relayPosition(hand, outside, seat = 0) {
  const counts = [hand.length, 0, 1, outside.length - 1];
  const history = [];
  for (let id = 0; id < 108; id++) {
    if (!hand.includes(id) && !outside.includes(id)) history.push({seat:0, move:single(id)});
  }
  return position(hand, {seat, finish:[(seat+1)%4], history,
    counts:counts.map((_,s)=>counts[(s+4-seat)%4])});
}

test('feed the next partner below every unseen single, including a possible tie and a level card', () => {
  const pool = [21,18,31]; // 10, wild 7, ordinary 7 (both sevens are level cards).
  for (const seat of [0,1,2,3]) {
    const v = relayPosition([0,13,5,8,10,23],pool,seat); // 22, 7, 10, QQ
    const copy = structuredClone(v);
    const legal = G.moves(v.hand,v.level);
    const feed = G.guaranteedFeed(v,legal,pool);
    assert.equal(feed.type,'single');
    assert.equal(feed.rank,2);
    for (const id of pool) assert.ok(G.beats(single(id),feed,v.level));
    for (const mode of ['standard','advanced']) assert.deepEqual(G.choose(v,mode),feed);
    assert.deepEqual(v,copy);
  }
});

test('a guaranteed feed preserves pairs if possible and never overrides an immediate finish', () => {
  const pool = [21,18,31];
  const v = relayPosition([0,13,4,5,8,10,23],pool);
  const out = relayPosition([0,13],pool);
  for (const mode of ['standard','advanced']) {
    assert.equal(G.choose(v,mode).rank,6); // Keep the pair of twos.
    assert.equal(G.choose(out,mode).type,'pair');
  }
  assert.equal(G.guaranteedFeed(out,G.moves(out.hand,out.level),pool),null);
});

test('no guaranteed feed on a tie, wrong seats, an ongoing trick or an inconsistent public pool', () => {
  const pool = [21,18,31];
  const v = relayPosition([0,13,8,10,23],pool);
  const feed = (obs,cards=pool) => G.guaranteedFeed(obs,G.moves(obs.hand,obs.level,obs.target),cards);
  assert.equal(feed(relayPosition([5,8,10,23],pool)),null);
  assert.equal(feed({...v,finish:[3],counts:[5,2,1,0]}),null);
  assert.equal(feed({...v,counts:[5,0,2,1]}),null);
  assert.equal(feed({...v,target:single(12),owner:3}),null);
  assert.equal(feed(v,pool.slice(1)),null);
  assert.equal(feed(v,[21,18,18]),null);
  assert.equal(feed(v,[21,18,52]),null);
  assert.equal(feed(v,[21,18,23]),null);
});

test('return an eligible low loose card and avoid ruining a bomb', () => {
  const hand = [1,14,27,40,6,18];
  assert.equal(G.returnCard(hand, G.returnOptions(hand,7), 7), 6);
  assert.equal(G.returnCard(hand, [14], 7), 14);
});

test('sampled endgames respect public locations and tribute bounds', () => {
  // Test the known location in an opening hand, then the exchange in another.
  // The unseen K cannot still be held by East because it outranks its tribute.
  const hand = [2, 52, 32], others = [8, 6, 1, 11, 0, 23];
  const history = [];
  for (let id = 0; id < 108; id++) if (![...hand, ...others].includes(id)) {
    history.push({seat: 1, move: single(id)});
  }
  const v = position(hand, {
    counts: [3,2,2,2], history, exchanges: [{from:1,to:2,card:6,back:1}]
  });
  const copy = structuredClone(v);
  const original = G.moves;
  let observed = 0;
  G.moves = (cards, ...args) => {
    if (cards.includes(1) && cards.length === 2) {
      observed++;
      assert.ok(!cards.includes(8) && !cards.includes(6));
      assert.ok(cards.every(c => G.wild(c,7) || G.power(G.rank(c),7) <= 8));
    }
    return original(cards, ...args);
  };
  try {
    const a = G.choose(v, 'advanced');
    assert.ok(a && observed > 0);
    assert.deepEqual(a, G.choose(v, 'advanced'));
    assert.deepEqual(v, copy);
    observed = 0;
    G.moves = (cards, ...args) => {
      if (cards.length === 5) {
        observed++;
        assert.ok(cards.includes(8));
      }
      return original(cards, ...args);
    };
    const open = {...v, counts:[3,1,0,5], finish:[2], exchanges:[], exposed:8, first:3};
    assert.ok(G.choose(open, 'advanced') && observed > 0);
  } finally { G.moves = original; }
});

function seeded(seed) {
  return () => ((seed = (Math.imul(1664525,seed) + 1013904223) >>> 0) / 4294967296);
}
test('all levels produce legal plays throughout seeded games and tribute rounds', () => {
  const random = seeded(103);
  let previous = null;
  for (let i = 0; i < 10; i++) {
    const record = G.deal(previous, random);
    let game = G.begin(record);
    for (const {to} of game.pending) {
      const hand = game.hands[to], opts = G.returnOptions(hand, game.level);
      record.returns.push({to, card: G.returnCard(hand,opts,game.level)});
    }
    game = G.begin(record);
    while (!game.result) {
      const view = G.view(game);
      for (const key of ['hands','record','initial']) assert.equal(key in view, false);
      const m = G.choose(view, modes[(i + game.turn) % modes.length]);
      assert.ok(G.legal(game,m));
      G.step(game,m);
      assert.ok(game.history.length < 440);
    }
    previous = game;
  }
});

// Optional paired-deal experiment. Run GD_BENCHMARK=300 node --test tests/player.test.js.
// Both partnerships play the same original deal once on each side.
if (Number(process.env.GD_BENCHMARK) > 0) {
  const n = Number(process.env.GD_BENCHMARK);
  for (const [a,b] of [['standard','basic'], ['advanced','standard']]) {
    test(a + ' vs ' + b, t => {
      const random = seeded(12577);
      let wins = 0, points = 0, moves = 0;
      for (let i = 0; i < n; i++) {
        const record = G.deal(null, random);
        record.level = 2 + (i % 13);
        const eligible = record.initial.flat().filter(c => G.rank(c) <= 14 && !G.wild(c, record.level));
        record.exposed = eligible[Math.floor(random()*eligible.length)];
        for (const side of [0,1]) {
          const game = G.begin({...record, actions: []});
          while (!game.result) {
            G.step(game, G.choose(G.view(game), game.turn % 2 === side ? a : b));
            moves++;
          }
          const won = game.result.team === side;
          wins += Number(won);
          points += game.result.gain * (won ? 1 : -1);
        }
      }
      t.diagnostic(JSON.stringify({games: 2*n, wins, averageGain: points/(2*n), moves}));
    });
  }
}
