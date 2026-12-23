'use strict';

const {randomInt, randomUUID} = require('node:crypto');
const {isDeepStrictEqual} = require('node:util');
const G = globalThis.GD;
const seats = [0, 1, 2, 3];
const bots = ['basic', 'standard', 'advanced', 'danks'];
const humanActors = ['human', ...bots.map(b => 'auto-' + b)];
const random = () => randomInt(2 ** 32) / 2 ** 32;

function checkSeat(seat) {
  if (!seats.includes(seat)) throw Error('座位无效');
}

function deal(level, previous) {
  const record = previous ? G.deal(previous.g, random) : level === 2 ?
    G.deal(null, random) : G.drill({level, tribute:'none'}, random);
  // Use v1's default physical tribute for every payer, including tied maxima.
  // Each recipient chooses independently from their original 27 cards.
  const opening = G.begin(record);
  if (!opening.pending.length) return opening;
  for (const {to, card} of opening.pending) {
    const hand = record.initial[to], sent = G.returnOptions(hand, record.level)[0];
    const analysis = G.exchangeAnalysis(hand, record.level, {pay:false, sent, received:card});
    record.returns.push({to, card:analysis.best.id});
  }
  const game = G.begin(record);
  if (game.pending.length) throw Error('还贡尚未完成');
  return game;
}

function declaration(g, move) {
  if (move === null) {
    if (!g.target) throw Error('领出时不能过牌');
    return null;
  }
  if (!Array.isArray(move?.cards) || move.cards.length < 1 || move.cards.length > 10 ||
      !Array.isArray(move.as) || move.as.length !== move.cards.length ||
      !move.cards.every(c => g.hands[g.turn].includes(c))) throw Error('所选手牌无效');
  // Compare the entire declaration, including physical IDs, wildcard choices,
  // sequence and flush suit. Only retain objects produced by the rules engine.
  const canonical = G.classify(move.cards, g.level).find(m => isDeepStrictEqual(m, move));
  if (!canonical) throw Error('牌型或逢人配声明无效');
  if (!G.beats(canonical, g.target, g.level)) throw Error('压不过桌面牌');
  return canonical;
}

class Game {
  #ids = seats.map(() => randomUUID());
  #since;

  constructor({level=2, previous=null, humans=previous?.humans ?? [0],
               strength=previous?.strength ?? 'standard'} = {}) {
    if (!Number.isInteger(level) || level < 2 || level > 14) throw Error('级牌无效');
    if (previous !== null && (!(previous instanceof Game) || !previous.g.result))
      throw Error('上一副尚未结束');
    if (!Array.isArray(humans) || humans.length > 4 || new Set(humans).size !== humans.length)
      throw Error('真人座位无效');
    for (const seat of humans) checkSeat(seat);
    if (!bots.includes(strength)) throw Error('陪练类型无效');
    this.humans = Object.freeze(humans.slice());
    this.strength = strength;
    this.g = deal(level, previous);
    const {record, first, resist, exchanges} = this.g;
    Object.assign(record, {revision:1, strength, first, resist, exchanges:structuredClone(exchanges)});
    this.#since = Date.now();
  }

  view(seat) {
    checkSeat(seat);
    const g = this.g;
    return structuredClone({...G.view(g, seat), turn:g.turn, trick:g.trick,
      number:g.record.number, result:g.record.result ?? null});
  }

  play(seat, move, actor) {
    checkSeat(seat);
    const g = this.g;
    if (g.result) throw Error('本副已经结束');
    if (g.turn !== seat) throw Error('尚未轮到该座位');
    const actors = this.humans.includes(seat) ? humanActors : bots;
    if (!actors.includes(actor)) throw Error('出牌来源与座位不符');
    const chosen = declaration(g, move), now = Date.now();
    G.step(g, chosen, Math.max(0, now-this.#since), actor);
    this.#since = now;
    if (g.result) g.record.ended = now;
  }

  recordFor(seat, marks=[]) {
    checkSeat(seat);
    if (!this.g.result) throw Error('本副结束后才能查看牌谱');
    const length = this.g.history.length;
    if (!Array.isArray(marks) || marks.length > length + 1 || new Set(marks).size !== marks.length ||
        !Array.from(marks).every(n => Number.isInteger(n) && n >= 0 && n <= length))
      throw Error('标记步数无效');
    const record = structuredClone(G.rotateRecord(this.g.record, seat));
    record.id = this.#ids[seat];
    record.marks = marks.slice();
    // Legacy statistics treat every "human" entry as the local player's.
    // The empty actor is v1's unspecified source and survives GD1 encoding.
    for (const a of record.actions) if (a.seat && a.actor === 'human') a.actor = '';
    return record;
  }
}

module.exports = {Game};
