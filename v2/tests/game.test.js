'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
for (const module of ['cards','table','drill','player','coach','share','report']) require('../../' + module);
const G = globalThis.GD;
const {Game} = require('../game');
const seats = [0,1,2,3];

// Replace only the deal's randomness. All decisions, exchanges, turns and
// results must go through the same rules used in a multiplayer game.
function fixed(t, seed, options={}) {
  const name = !options.previous && options.level > 2 ? 'drill' : 'deal';
  const fn = G[name];
  const mock = t.mock.method(G, name, arg => fn(arg, () => (seed=seed*16807%2147483647)/2147483647));
  try { return new Game(options); }
  finally { mock.mock.restore(); }
}

function finish(game, autoSeat=-1) {
  const g = game.g;
  while (!g.result) {
    assert.ok(g.history.length < 432);
    const s = g.turn;
    const actor = !game.humans.includes(s) ? 'standard' : s === autoSeat ? 'auto-standard' : 'human';
    game.play(s, G.choose(game.view(s), 'standard'), actor);
  }
  return game;
}

function verify(game, review=false) {
  const g = game.g, before = structuredClone(g.record), ids = new Set();
  for (const seat of seats) {
    const rel = s => (s+4-seat)%4;
    const record = game.recordFor(seat, [0, g.history.length]);
    ids.add(record.id);
    assert.equal(game.recordFor(seat).id, record.id);
    assert.deepEqual(record.marks, [0, g.history.length]);
    assert.deepEqual(record.initial[0], g.record.initial[seat]);
    assert.deepEqual(record.levels, [g.levels[seat%2], g.levels[1-seat%2]]);
    assert.deepEqual(record.last, g.record.last.map(rel));
    assert.deepEqual(record.result.finish, g.finish.map(rel));
    assert.equal(record.result.team, g.result.team ^ (seat%2));
    assert.equal(record.first, rel(g.first));
    const own = g.history.flatMap((a,i) => a.seat === seat && a.actor === 'human' ? [i] : []);
    assert.deepEqual(record.actions.flatMap((a,i) => a.actor === 'human' ? [i] : []), own);
    assert.deepEqual(record.actions, g.history.map(a => ({...a, seat:rel(a.seat),
      actor:a.seat !== seat && a.actor === 'human' ? '' : a.actor})));
    const clean = G.validateRecord(record);
    const decoded = G.decodeReplay(G.encodeReplay(record, own[0] ?? 0, own.length > 0));
    assert.equal(decoded.focus, own.length > 0);
    assert.deepEqual(decoded.record.result, clean.result);
    assert.deepEqual(decoded.record.actions, clean.actions.map(a => ({...a, ms:0})));
    if (review) assert.deepEqual(G.scanRecord(clean, true).map(row => row.at), own);
    const replay = G.restore(clean);
    for (const s of seats) assert.deepEqual(replay.hands[rel(s)], g.hands[s]);
    const view = game.view(seat);
    assert.deepEqual(view.result, {...g.result, finish:g.finish});
    assert.deepEqual(view.hand, g.hands[seat]);
    record.initial[0].fill(0);
    record.actions[0].move.cards.length = 0;
    record.result.levels.reverse();
  }
  assert.equal(ids.size, 4);
  assert.deepEqual(g.record, before);
  assert.throws(() => game.play(g.turn, null, 'human'), /结束/);
}

test('absolute seat views contain exactly the public state plus one detached hand', t => {
  const game = fixed(t, 7, {level:10, humans:seats});
  const g = game.g;
  assert.equal(g.level, 10);
  assert.deepEqual(g.levels, [10,10]);
  assert.equal(g.record.drill.tribute, 'none');
  assert.deepEqual(g.pending, []);
  assert.throws(() => game.recordFor(0), /结束/);
  const move = G.classify([g.hands[g.turn][0]], g.level)[0];
  const saved = structuredClone(move);
  game.play(g.turn, move, 'human');
  move.cards.fill(107);
  move.as.fill(16);
  assert.deepEqual(g.target, saved);
  for (const seat of seats) {
    const view = game.view(seat);
    assert.deepEqual(view, {...G.view(g, seat), number:1, turn:g.turn, trick:g.trick, result:null});
    for (const name of ['hands','initial','record','returns','id','seed']) assert.ok(!(name in view));
    view.hand.length = 0;
    view.levels[0] = 2;
    view.history[0].move.cards.length = 0;
    view.target.as.length = 0;
    assert.equal(game.view(seat).hand.length, g.hands[seat].length);
    assert.deepEqual(g.target, saved);
    assert.deepEqual(g.levels, [10,10]);
  }
});

test('bad configuration, actors, seats, stolen cards and forged declarations are atomic', t => {
  for (const options of [{humans:[0,0]}, {humans:[1,4]}, {humans:'12'}, {level:15}, {strength:'?'}])
    assert.throws(() => new Game(options), /[座位级牌陪练]/);
  const game = fixed(t, 4, {humans:seats}), g = game.g, s = g.turn;
  assert.throws(() => new Game({previous:game}), /上一副/);
  assert.throws(() => game.view(-1), /座位/);
  const top = G.moves(g.hands[s], g.level).find(m => m.type === 'single');
  const other = (s+1)%4, stolen = G.classify([g.hands[other][0]], g.level)[0];
  const original = structuredClone(g);
  for (const move of [null, undefined, false, '', {}, stolen, {...top, rank:0}, {...top, type:'pair'},
    {...top, as:[0]}, {...top, as:undefined}, {...top, cards:[-1]}, {...top, suit:0},
    {...top, cards:[...top.cards,...top.cards], as:[...top.as,...top.as], type:'pair'},
    {...top, actor:'human'}]) assert.throws(() => game.play(s, move, 'human'), /[过牌牌型手牌]/);
  assert.throws(() => game.play(other, top, 'human'), /轮到/);
  assert.throws(() => game.play(s, top, 'standard'), /出牌来源/);
  assert.throws(() => game.play(s, top, 'auto-unknown'), /出牌来源/);
  assert.deepEqual(g, original);
  const pair = G.moves(g.hands[s], g.level).find(m => m.type === 'pair');
  game.play(s, pair, 'human');
  assert.throws(() => game.play(other, stolen, 'human'), /压不过/);
  game.play(other, null, 'human');
  assert.equal(g.history.length, 2);
  const ai = fixed(t, 3, {humans:[]});
  assert.throws(() => ai.play(ai.g.turn, null, 'human'), /出牌来源/);
});

test('four manual seats and a delegated seat produce accurate individual decision lists', t => {
  const all = finish(fixed(t, 8, {level:9, humans:seats}));
  assert.ok(all.g.history.every(h => h.actor === 'human'));
  verify(all, true);
  const mixed = finish(fixed(t, 5, {humans:[0,2,3]}), 3);
  assert.ok(mixed.g.history.some(h => h.actor === 'auto-standard'));
  assert.ok(mixed.g.history.some(h => h.actor === 'standard'));
  verify(mixed, true);
  for (const marks of [[-1], [0,0], ['1'], [1.5], [mixed.g.history.length+1], null])
    assert.throws(() => mixed.recordFor(2, marks), /标记/);
});

test('carry scores and reconstruct single, tied double and resisted tributes from every seat', t => {
  for (const [firstSeed, nextSeed, count] of [[2,1,1], [1,13,2], [1,4,0], [2,4,0]]) {
    const previous = finish(fixed(t, firstSeed, {humans:[0,2]}));
    const game = fixed(t, nextSeed, {previous});
    const g = game.g;
    assert.deepEqual(game.humans, [0,2]);
    assert.deepEqual(g.levels, previous.g.result.levels);
    assert.equal(g.level, g.levels[previous.g.result.team]);
    assert.deepEqual(g.record.last, previous.g.finish);
    assert.equal(game.view(1).number, 2);
    assert.equal(g.exchanges.length, count);
    assert.equal(g.resist, count === 0);
    assert.equal(g.pending.length, 0);
    if (count === 2) {
      assert.equal(G.rank(g.exchanges[0].card), G.rank(g.exchanges[1].card));
      assert.equal(g.first, (g.record.last[0]+1)%4);
    }
    for (const {from, to, card, back} of g.exchanges) {
      assert.ok(G.tributeOptions(g.record.initial[from], g.level).includes(card));
      assert.ok(G.returnOptions(g.record.initial[to], g.level).includes(back));
      assert.ok(g.hands[from].includes(back));
      assert.ok(g.hands[to].includes(card));
    }
    verify(finish(game));
  }
});

test('after passing aces a new match starts at two with no tribute', t => {
  const previous = finish(fixed(t, 1, {level:14}));
  assert.ok(previous.g.result.win);
  const game = fixed(t, 2, {previous});
  assert.equal(game.g.record.number, 1);
  assert.deepEqual(game.g.levels, [2,2]);
  assert.equal(game.g.record.drill, undefined);
  assert.deepEqual(game.g.exchanges, []);
  verify(finish(game));
});
