'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {setTimeout:delay} = require('node:timers/promises');
const {setup} = require('../rooms');
const G = globalThis.GD;
const names = ['甲','乙','丙','丁'];
const ids = names.map((_,i) => 'synthetic-player-' + i);
const [host, guest] = ids;

function roomStore(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'guandan-rooms-'));
  let store;
  t.after(() => {
    store?.close();
    fs.rmSync(dir, {recursive:true, force:true});
  });
  return () => {
    store?.close();
    store = setup({dir, model:{enabled:false}, pace:2});
    return store;
  };
}

function lobby(store, count) {
  const {code} = store.action(host, 'create', {name:names[0], level:7, strength:'standard'});
  for (let i=1; i<count; i++) store.action(ids[i], 'join', {code, name:names[i]});
  return code;
}

async function until(check) {
  const deadline = Date.now() + 8000;
  while (Date.now() < deadline) {
    const state = check();
    if (state) return state;
    await delay(8);
  }
  assert.fail('Timed out waiting for a room transition');
}

test('a pair starts opposite, may change seats before play, and cannot act as host', t => {
  const store = roomStore(t)();
  assert.throws(() => store.action(host, 'create', {strength:'danks'}), /AI/);
  const code = lobby(store, 2);
  const first = store.snapshot(host);
  assert.equal(first.me, 0);
  assert.equal(store.snapshot(guest).me, 2);
  assert.equal(first.phase, 'waiting');
  assert.equal(first.game, null);
  assert.equal(first.view, null);
  assert.deepEqual(first.people.map(p => p.bot), [false,true,false,true]);
  assert.throws(() => store.action(guest, 'seat', {code,seat:0}), /座位/);
  assert.throws(() => store.action(guest, 'seat', {code:'other',seat:1}), /另一间房/);
  assert.throws(() => store.action(guest, 'start', {code,version:first.version}), /座位/);
  assert.throws(() => store.action(guest, 'remove', {code,seat:0}), /移除/);
  assert.throws(() => store.action(host, 'remove', {code,seat:2}), /离线/);
  assert.throws(() => store.action('outsider', 'seat', {code,seat:3}), /离开/);
  const moved = store.action(guest, 'seat', {code,seat:1});
  assert.equal(moved.me, 1);
  assert.ok(moved.people[2].bot);
  assert.equal(store.snapshot(host).people[1].name, names[1]);
  assert.throws(() => store.action(host, 'start', {code,version:first.version}), /更新/);
  store.action(host, 'leave', {code});
  assert.equal(store.snapshot(host), null);
  assert.equal(store.snapshot(guest).owner, true);
  assert.equal(store.snapshot(guest).people[1].owner, true);
});

test('a host changing seats before the first join still gets an opposite partner', t => {
  const store = roomStore(t)();
  const code = lobby(store, 1);
  assert.equal(store.action(host, 'seat', {code,seat:1}).me, 1);
  assert.equal(store.action(guest, 'join', {code,name:names[1]}).me, 3);
  assert.deepEqual(store.snapshot(host).people.map(p => p.bot), [true,false,true,false]);
});

test('only the player on turn may mark or play, and cancelling a pending bot is final', async t => {
  const store = roomStore(t)();
  const code = lobby(store, 4);
  assert.throws(() => store.action('fifth', 'join', {code}), /已满/);
  const start = store.action(host, 'start', {code, version:store.snapshot(host).version});
  const active = ids.find(id => store.snapshot(id).me === start.view.turn);
  const other = ids.find(id => id !== active);
  const first = store.snapshot(active), {game,me,view} = first;
  const move = G.choose(view, 'standard');
  const request = {code,game,at:0,move,seat:me};
  assert.throws(() => store.action(guest, 'seat', {code,seat:3}), /座位/);
  assert.throws(() => store.action(host, 'leave', {code}), /对局中/);
  assert.throws(() => store.action('fifth', 'join', {code}), /开局/);
  assert.throws(() => store.action(other, 'mark', request), /自己/);
  assert.throws(() => store.action(other, 'play', request), /轮到/);
  assert.throws(() => store.action(active, 'play', {...request, move:null}), /过牌/);
  assert.throws(() => store.action(active, 'play', {...request, at:1}), /更新/);
  assert.throws(() => store.action(active, 'play', {...request, game:'old'}), /更新/);
  assert.throws(() => store.action(active, 'auto', {code,game,on:1}), /托管/);
  assert.deepEqual(store.action(active, 'mark', request).marked, [0]);
  assert.deepEqual(store.snapshot(other).marked, []);
  assert.deepEqual(store.action(active, 'mark', request).marked, []);
  store.action(active, 'auto', {code,game,on:true});
  assert.throws(() => store.action(active, 'play', request), /更新/);
  assert.throws(() => store.action(active, 'mark', request), /自己/);
  store.action(active, 'auto', {code,game,on:false});
  await delay(30);
  assert.deepEqual(store.snapshot(active).view, view);
  const played = store.action(active, 'play', request);
  assert.equal(played.view.history[0].actor, 'human');
  assert.throws(() => store.action(active, 'play', request), /更新/);
});

for (const count of [2,3,4]) {
  test(count + ' humans finish by delegation, each keep their own replay, and all must ready', async t => {
    const reopen = roomStore(t), store = reopen();
    const code = lobby(store, count);
    const members = ids.slice(0,count);
    const bySeat = new Map(members.map(id => [store.snapshot(id).me,id]));
    assert.equal(bySeat.size, count);
    const start = store.action(host, 'start', {code,version:store.snapshot(host).version});
    const {game} = start;
    assert.equal(start.phase, 'playing');
    assert.equal(start.people.filter(p => p.bot).length, 4-count);
    const cards = [];
    for (const id of members) {
      const s = store.snapshot(id);
      assert.equal(s.packet, null);
      assert.deepEqual(store.pending(id), []);
      assert.equal(s.view.seat, s.me);
      assert.equal(s.view.hand.length, 27);
      assert.equal(s.view.level, 7);
      for (const key of ['record','initial','hands']) assert.ok(!(key in s.view));
      cards.push(...s.view.hand);
    }
    assert.equal(new Set(cards).size, 27*count);

    // One real manual decision per player before all seats delegate.
    const marks = new Map();
    while (marks.size < count) {
      const turn = await until(() => {
        const {view} = store.snapshot(host);
        return bySeat.get(view.turn);
      });
      const {view} = store.snapshot(turn), at = view.history.length;
      assert.ok(at < 4 && !marks.has(turn));
      marks.set(turn, at);
      assert.deepEqual(store.action(turn, 'mark', {code,game,at}).marked, [at]);
      const move = G.choose(view, 'standard');
      const played = store.action(turn, 'play', {code,game,at,move});
      assert.equal(played.view.history[at].actor, 'human');
    }
    for (const id of members) store.action(id, 'auto', {code,game,on:true});
    const ended = await until(() => {
      const s = store.snapshot(host);
      return s.phase === 'ended' && s;
    });
    assert.equal(ended.writeError, false);
    assert.ok(ended.view.result);
    assert.ok(ended.view.history.some(a => a.actor === 'auto-standard'));
    assert.ok(ended.people.every(p => p.bot || (!p.ready && !p.auto)));
    const packets = new Map();
    for (const id of members) {
      const {me, packet, view} = store.snapshot(id);
      const {record, roster} = packet;
      const relative = s => (s+4-me)%4;
      const at = marks.get(id);
      assert.equal(packet.code, code);
      assert.deepEqual(roster, [0,1,2,3].map(i => ended.people[(me+i)%4].name));
      assert.deepEqual(record.marks, [at]);
      assert.deepEqual(record.result.finish, view.result.finish.map(relative));
      assert.equal(record.result.team, view.result.team ^ (me%2));
      assert.deepEqual(record.actions, view.history.map(a => ({...a,seat:relative(a.seat),
        actor:a.seat !== me && a.actor === 'human' ? '' : a.actor})));
      assert.equal(record.actions[at].seat, 0);
      assert.equal(record.actions[at].actor, 'human');
      const replay = G.restore(G.validateRecord(record));
      assert.deepEqual(replay.hands[0], view.hand);
      const decoded = G.decodeReplay(G.encodeReplay(record, at, true));
      assert.equal(decoded.at, at);
      assert.deepEqual(decoded.record.result, record.result);
      assert.deepEqual(store.pending(id), [packet]);
      packets.set(id, packet);
    }
    assert.equal(new Set([...packets.values()].map(p => p.record.id)).size, count);
    assert.deepEqual(store.pending('outsider'), []);
    store.ack(host, [packets.get(guest).record.id]);
    assert.deepEqual(store.pending(guest), [packets.get(guest)]);
    assert.deepEqual(store.pending(host), [packets.get(host)]);
    store.ack(host, [packets.get(host).record.id]);
    assert.deepEqual(store.pending(host), []);

    for (const id of members.slice(0,-1)) {
      const ready = store.action(id, 'next', {code,game});
      assert.equal(ready.phase, 'ended');
      assert.ok(ready.people[ready.me].ready);
    }
    const next = store.action(members.at(-1), 'next', {code,game});
    assert.equal(next.phase, 'playing');
    assert.notEqual(next.game, game);
    assert.equal(next.view.number, 2);
    assert.deepEqual(next.view.last, ended.view.finish);
    assert.deepEqual(next.view.levels, ended.view.result.levels);
    assert.equal(next.level, ended.view.result.levels[ended.view.result.team]);
    assert.ok(next.people.every(p => p.bot || (!p.ready && !p.auto)));
    assert.throws(() => store.action(host, 'auto', {code,game,on:true}), /更新/);
    for (const id of members) {
      assert.equal(store.snapshot(id).packet, null);
      assert.deepEqual(store.snapshot(id).marked, []);
    }
    const restarted = reopen();
    assert.equal(restarted.snapshot(host), null);
    assert.deepEqual(restarted.pending(host), []);
    for (const id of members.slice(1)) {
      const packet = packets.get(id);
      assert.deepEqual(restarted.pending(id), [packet]);
      restarted.ack(id, [packet.record.id]);
      assert.deepEqual(restarted.pending(id), []);
    }
  });
}
