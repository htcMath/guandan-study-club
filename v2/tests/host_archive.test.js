'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {setup} = require('../rooms');
const {openArchive} = require('../archive');
const G = globalThis.GD;
const ids = ['creator','guest','third','fourth'].map(s => 'synthetic-private-session-' + s);
const names = ['甲','乙','丙','丁'];
const [owner, guest] = ids;

function storage(t) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'guandan-host-archive-'));
  const dir = path.join(tmp, 'inbox'), library = path.join(tmp, 'library');
  let rooms;
  t.after(() => {
    rooms?.close();
    fs.rmSync(tmp, {recursive:true, force:true});
  });
  return () => {
    rooms?.close();
    const archive = openArchive(library);
    rooms = setup({dir, model:{enabled:false}, pace:2, archive});
    return {rooms, archive};
  };
}

function start(rooms, local) {
  // Only the trusted fourth argument identifies the Mac. A remote owner's
  // client-supplied "local" field must not grant that role.
  const {code} = rooms.action(owner, 'create', {name:names[0],local:true}, local===owner);
  rooms.action(owner, 'seat', {code,seat:1});
  for(let i=1;i<ids.length;i++) {
    rooms.action(ids[i], 'join', {code,name:names[i]}, local===ids[i]);
    if(i===1) rooms.action(guest, 'seat', {code,seat:2});
  }
  assert.equal(rooms.snapshot(owner).me, 1);
  assert.equal(rooms.snapshot(guest).me, 2);
  return rooms.action(owner, 'start', {code,version:rooms.snapshot(owner).version});
}

// Drive four distinct members synchronously, from each member's own view.
// All four mark a different decision, so any sharing of marks is observable.
function finish(rooms, archive, local, number) {
  let state = rooms.snapshot(owner);
  const {code,game} = state;
  const bySeat = new Map(ids.map(id => [rooms.snapshot(id).me,id]));
  const marks = new Map();
  assert.equal(state.view.number, number);
  assert.equal(archive.list().length, number-1);
  while(state.phase==='playing') {
    const id = bySeat.get(state.view.turn);
    const {view,packet,marked} = rooms.snapshot(id);
    const at = view.history.length;
    assert.ok(at<432);
    assert.equal(packet, null);
    assert.deepEqual(marked, marks.get(id) || []);
    if(!marks.has(id)) {
      rooms.action(id, 'mark', {code,game,at});
      marks.set(id,[at]);
    }
    if(at===4) assert.equal(archive.list().length, number-1);
    state = rooms.action(id, 'play', {code,game,at,move:G.choose(view,'standard')});
  }
  assert.equal(marks.size, 4);
  assert.equal(state.phase, 'ended');
  assert.equal(state.writeError, false);
  const list = archive.list();
  assert.equal(list.length, number, 'one permanent copy per completed deal');
  const saved = list.find(p => p.record.number===number);
  const expected = rooms.snapshot(local || owner);
  const {record,roster,observer} = saved;
  assert.equal(saved.code, code);
  assert.equal(observer, local===null);
  assert.deepEqual(roster, expected.packet.roster);
  assert.equal(roster[0], names[ids.indexOf(local || owner)]);
  assert.deepEqual(record.initial, expected.packet.record.initial);
  assert.deepEqual(record.result, expected.packet.record.result);
  assert.deepEqual(record.marks, local ? marks.get(local) : []);
  assert.deepEqual(G.restore(G.validateRecord(record)).hands[0], expected.view.hand);
  for(const id of ids) {
    assert.ok(!JSON.stringify(saved).includes(id), 'private session identifier in host archive');
    const {packet} = rooms.snapshot(id);
    assert.deepEqual(packet.record.marks, marks.get(id));
    assert.deepEqual(rooms.pending(id), [packet]);
    rooms.ack(id, [packet.record.id]);
    assert.deepEqual(rooms.pending(id), []);
  }
  assert.deepEqual(archive.list(), list, 'inbox acknowledgements must leave the host copy alone');
  return {code,game};
}

for(const [title,local] of [
  ['an unseated Mac keeps the room owner perspective without any private marks',null],
  ['a Mac joining a remote room keeps its own chosen seat and marks',guest],
  ['a Mac creating the room keeps its own marks after changing seats',owner],
]) {
  test(title, t => {
    const reopen = storage(t);
    const {rooms,archive} = reopen();
    start(rooms,local);
    const first = finish(rooms,archive,local,1);
    const [original] = archive.list();
    for(const id of ids) rooms.action(id,'next',first);
    finish(rooms,archive,local,2);
    const saved = archive.list();
    assert.deepEqual(saved.find(p => p.record.number===1), original);
    assert.equal(new Set(saved.map(p => p.record.id)).size, 2);

    const restarted = reopen();
    for(const id of ids) {
      assert.equal(restarted.rooms.snapshot(id), null);
      assert.deepEqual(restarted.rooms.pending(id), []);
    }
    const byDeal = (a,b) => a.record.number-b.record.number;
    assert.deepEqual(restarted.archive.list().slice().sort(byDeal), saved.slice().sort(byDeal));
  });
}
