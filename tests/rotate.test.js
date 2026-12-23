'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
for (const name of ['cards', 'table', 'drill', 'player', 'share']) require('../' + name);
const G = globalThis.GD;
const seats = [0, 1, 2, 3];
const sorted = hand => hand.slice().sort((a,b) => a-b);

function play(r, steps=432) {
  const opening = G.begin(r);
  for (const {to} of opening.pending)
    r.returns.push({to, card:G.returnOptions(r.initial[to], r.level)[0]});
  const g = G.begin(r);
  r.quizzes.push({...G.question(g), step:0, guess:0, ts:r.created, ms:420});
  r.marks.push(1);
  Object.assign(r, {first:g.first, exchanges:g.exchanges, resist:g.resist});
  while (!g.result && g.history.length < steps) {
    G.step(g, G.choose(G.view(g), 'standard'), 200, g.turn ? 'standard' : 'human');
  }
  return g;
}

function verify(g) {
  const r = g.record, original = structuredClone(r);
  G.validateRecord(r);
  for (const seat of seats) {
    const rel = s => (s+4-seat)%4;
    const rotated = G.rotateRecord(r, seat);
    assert.equal(rotated.id, r.id);
    assert.deepEqual(rotated.marks, r.marks);
    assert.deepEqual(rotated.quizzes, seat ? [] : r.quizzes);
    assert.deepEqual(rotated.actions, r.actions.map(a => ({...a, seat:rel(a.seat)})));
    if (seat && r.drill) assert.equal(rotated.drill.role, 'any');
    const replay = G.restore(G.validateRecord(rotated));
    assert.deepEqual(replay.finish, g.finish.map(rel));
    assert.equal(replay.turn, rel(g.turn));
    assert.equal(replay.first, rel(g.first));
    assert.equal(replay.resist, g.resist);
    assert.deepEqual(replay.exchanges, g.exchanges.map(p => ({...p, from:rel(p.from), to:rel(p.to)})));
    for (const s of seats) assert.deepEqual(sorted(replay.hands[rel(s)]), sorted(g.hands[s]));
    if (g.result) {
      assert.equal(replay.result.team, g.result.team ^ (seat%2));
      assert.deepEqual(G.decodeReplay(G.encodeReplay(rotated)).record.result, rotated.result);
    }
    assert.deepEqual(G.rotateRecord(rotated, rel(0)), original);
  }
  let next = r;
  for (let i=0; i<4; i++) next = G.rotateRecord(next, 1);
  assert.deepEqual(next, original);
  assert.deepEqual(r, original);
}

test('each seat can view and reverse a live position with public actions intact', () => {
  let x = 30;
  const r = G.deal(null, () => (x=x*16807%2147483647)/2147483647);
  const g = play(r, 17);
  assert.equal(g.result, null);
  verify(g);
  for (const seat of [4, -1, 0.5, null, '0']) assert.throws(() => G.rotateRecord(r, seat), /座位/);
});

for (const tribute of ['single','double']) {
  test(tribute + ' tribute retains the chosen physical tied card even when it is ID zero', () => {
    let x = 81;
    const r = G.drill({level:2, tribute, role:'give'}, () => (x=x*16807%2147483647)/2147483647);
    const deck = Array.from({length:108}, (_,i) => i);
    [deck[0],deck[26]] = [26,0];
    r.initial = seats.map(s => deck.slice(27*s, 27*s+27));
    assert.deepEqual(G.tributeOptions(r.initial[0], r.level), [26,0]);
    r.tributeCard = 0;
    const g = play(r);
    assert.ok(g.result);
    assert.equal(g.exchanges.find(p => p.from===0).card, 0);
    verify(g);
  });
}

test('resistance and the lead rotate together without creating a tribute', () => {
  let x = 79;
  const g = play(G.drill({level:11, tribute:'resist', role:'take'},
    () => (x=x*16807%2147483647)/2147483647), 5);
  assert.equal(g.resist, true);
  assert.equal(g.first, 0);
  verify(g);
});
