'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const {randomUUID} = require('node:crypto');
const {setTimeout:delay} = require('node:timers/promises');
const {setup} = require('../rooms');
const {Game} = require('../game');
const {openArchive} = require('../archive');
const G = globalThis.GD;

function workspace(t) {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'guandan-archive-'));
  t.after(() => fs.rmSync(temp, {recursive:true, force:true}));
  return path.join(temp, 'records');
}

function packet() {
  const game = new Game({level:8, humans:[0,2]});
  while (!game.g.result) {
    const seat = game.g.turn;
    game.play(seat, G.choose(game.view(seat), 'standard'), seat%2 ? 'standard' : 'human');
  }
  const record = game.recordFor(2);
  record.marks = [record.actions.findIndex(a => a.actor === 'human')];
  return {record, roster:['小红','小福 · AI','小青','阿橘 · AI'], code:'123456', observer:false};
}

test('lazy shared archive stores a flat v1 record, retains UUID and reopens newest first', t => {
  const dir = workspace(t), archive = openArchive(dir);
  assert.throws(() => openArchive('local'), /绝对路径/);
  assert.deepEqual(archive.list(), []);
  assert.equal(archive.count(), 0);
  assert.equal(archive.remove(randomUUID()), false);
  assert.equal(fs.existsSync(dir), false);
  const recent = packet(), old = packet();
  old.record.created = recent.record.created - 5000;
  old.record.ended = old.record.created + 1000;
  old.code = '';
  old.observer = true;
  const input = structuredClone(recent);
  const saved = archive.save(input);
  assert.deepEqual(saved, recent);
  input.record.marks.length = 0;
  input.roster[0] = '改名';
  assert.deepEqual(saved, recent);
  const file = path.join(dir, recent.record.id + '.json');
  assert.equal(fs.statSync(file).mode & 0o077, 0);
  const {_room, ...record} = JSON.parse(fs.readFileSync(file, 'utf8'));
  assert.deepEqual(record, recent.record);
  assert.deepEqual(_room, {code:recent.code, roster:recent.roster, observer:false});
  assert.deepEqual(G.validateRecord(record).result, recent.record.result);
  assert.deepEqual(G.decodeReplay(G.encodeReplay(record)).record.result, record.result);
  assert.deepEqual(archive.save(input), recent);
  assert.deepEqual(archive.save(old), old);
  assert.equal(archive.count(), 2);
  assert.equal(fs.readdirSync(dir).length, 2);
  const reopened = openArchive(dir);
  assert.deepEqual(reopened.list(), [recent,old]);
  const copy = reopened.list();
  copy[0].record.initial[0].length = 0;
  copy[1].roster[0] = '';
  assert.deepEqual(reopened.list(), [recent,old]);
});

test('invalid metadata, fake results and impossible actions cannot create a file', t => {
  const dir = workspace(t), archive = openArchive(dir), p = packet();
  for (const data of [
    null, {}, {...p, roster:['one']}, {...p, roster:['a','b','c',null]},
    {...p, roster:['a','b','c','\n']}, {...p, code:123456}, {...p, code:'abcdef'},
    {...p, observer:1}, {...p, record:{...p.record, result:null}},
    {...p, record:{...p.record, actions:[]}},
    {...p, record:{...p.record, id:'../outside'}},
    {...p, record:{...p.record, id:'some-single-player-id'}},
  ]) assert.throws(() => archive.save(data));
  p.record.actions[0].move.rank = 99;
  assert.throws(() => archive.save(p));
  assert.throws(() => archive.remove('../outside'));
  assert.equal(fs.existsSync(dir), false);
});

test('removal preserves both sidecars, survives restart, and can be recovered by moving files back', t => {
  const dir = workspace(t), archive = openArchive(dir), p = packet(), other = packet();
  archive.save(p);
  archive.save(other);
  const id = p.record.id, name = id + '.json', folder = path.join(dir, '.trash', id);
  const files = [name];
  for (const sub of ['reviews','notes']) {
    fs.mkdirSync(path.join(dir, sub));
    fs.writeFileSync(path.join(dir, sub, name), JSON.stringify({test:sub}));
    files.push(path.join(sub, name));
  }
  const original = files.map(file => fs.readFileSync(path.join(dir, file)));
  assert.equal(archive.remove(id), true);
  assert.equal(archive.remove(id), false);
  assert.deepEqual(archive.list(), [other]);
  files.forEach((file,i) => {
    assert.ok(!fs.existsSync(path.join(dir, file)));
    assert.deepEqual(fs.readFileSync(path.join(folder, file)), original[i]);
  });
  const restarted = openArchive(dir);
  assert.equal(restarted.save(p), null);
  assert.equal(restarted.count(), 1);
  assert.ok(!fs.existsSync(path.join(dir, name)));
  for (const file of files) fs.renameSync(path.join(folder, file), path.join(dir, file));
  assert.equal(restarted.count(), 2);
  assert.deepEqual(restarted.save(p), p);
});

test('ignore solo records, corrupt or mismatched files and links without overwriting any of them', t => {
  const dir = workspace(t), archive = openArchive(dir), p = packet(), solo = packet();
  archive.save(p);
  const name = id => path.join(dir, id + '.json');
  const soloText = JSON.stringify(solo.record);
  fs.writeFileSync(name(solo.record.id), soloText);
  fs.writeFileSync(name('v1-local-123'), soloText);
  fs.writeFileSync(name(randomUUID()), '{"bad":');
  fs.copyFileSync(name(p.record.id), name(randomUUID()));
  const linkID = randomUUID();
  fs.symlinkSync(name(p.record.id), name(linkID));
  assert.deepEqual(archive.list(), [p]);
  assert.equal(archive.count(), 1);
  assert.equal(archive.remove(solo.record.id), false);
  assert.throws(() => archive.save(solo), /单人/);
  assert.throws(() => archive.save({...p, record:{...p.record, id:linkID}}));
  assert.equal(fs.readFileSync(name(solo.record.id), 'utf8'), soloText);
  assert.equal(fs.lstatSync(name(linkID)).isSymbolicLink(), true);
  assert.deepEqual(archive.list(), [p]);
  fs.writeFileSync(name(p.record.id), 'broken');
  assert.equal(archive.count(), 0);
  assert.deepEqual(archive.list(), []);
});

test('a failed publication leaves no partial packet and a failed deletion rolls sidecars back', t => {
  const dir = workspace(t), archive = openArchive(dir), p = packet();
  const link = t.mock.method(fs, 'linkSync', () => { throw Error('test publication failure'); });
  assert.throws(() => archive.save(p), /publication/);
  link.mock.restore();
  assert.deepEqual(fs.readdirSync(dir), []);
  archive.save(p);
  const id = p.record.id, name = id + '.json';
  const main = path.join(dir, name), note = path.join(dir, 'notes', name);
  fs.mkdirSync(path.dirname(note));
  fs.writeFileSync(note, 'note');
  const rename = fs.renameSync;
  const move = t.mock.method(fs, 'renameSync', (src, dest) => {
    if (src === main) throw Error('test deletion failure');
    return rename(src, dest);
  });
  assert.throws(() => archive.remove(id), /deletion/);
  move.mock.restore();
  assert.deepEqual(archive.list(), [p]);
  assert.equal(fs.readFileSync(note, 'utf8'), 'note');
  assert.equal(archive.remove(id), true);
});

test('desktop trash markers block re-delivery and symlinked storage is never used', t => {
  const dir = workspace(t), archive = openArchive(dir), p = packet();
  const id = p.record.id, tomb = path.join(dir, '.trash', id);
  fs.mkdirSync(tomb, {recursive:true});
  fs.writeFileSync(path.join(tomb, id + '.json'), 'deleted');
  assert.equal(archive.save(p), null);
  assert.equal(archive.count(), 0);
  const symbolicDir = path.join(path.dirname(dir), 'indirect');
  fs.symlinkSync(dir, symbolicDir);
  assert.throws(() => openArchive(symbolicDir).save(p), /目录/);
  const next = packet();
  archive.save(next);
  fs.symlinkSync(tomb, path.join(dir, 'notes'));
  assert.throws(() => archive.remove(next.record.id), /目录/);
  assert.deepEqual(archive.list(), [next]);
});

for (const local of [false,true]) {
  test('one durable copy for a four-person table ' + (local ? 'with a local guest' : 'hosted remotely'), async t => {
    const dir = workspace(t), archive = openArchive(dir);
    const rooms = setup({dir:path.join(path.dirname(dir), 'mail'), archive, model:{enabled:false}, pace:2});
    t.after(() => rooms.close());
    const users = ['甲','乙','丙','丁'];
    const {code} = rooms.action('甲', 'create', {name:'甲'});
    for (const name of users.slice(1))
      rooms.action(name, 'join', {code,name}, local && name === '丁');
    const {game} = rooms.action('甲', 'start', {code,version:rooms.snapshot('甲').version});
    for (let at=0; at<4; at++) {
      const turn = rooms.snapshot('甲').view.turn;
      const user = users.find(name => rooms.snapshot(name).me === turn);
      const {view} = rooms.action(user, 'mark', {code,game,at});
      rooms.action(user, 'play', {code,game,at,move:G.choose(view,'standard')});
    }
    assert.equal(archive.count(), 0);
    for (const id of users) rooms.action(id, 'auto', {code,game,on:true});
    const deadline = Date.now()+8000;
    while (rooms.snapshot('甲').phase !== 'ended' && Date.now()<deadline) await delay(10);
    const end = rooms.snapshot(local ? '丁' : '甲');
    assert.equal(end.phase, 'ended');
    assert.equal(end.archiveError, false);
    const saved = openArchive(dir).list();
    assert.equal(saved.length, 1);
    assert.equal(saved[0].observer, !local);
    assert.deepEqual(saved[0].roster, end.packet.roster);
    assert.equal(saved[0].code, code);
    assert.equal(end.packet.record.marks.length, 1);
    assert.deepEqual(saved[0].record, {...end.packet.record, marks:local ? end.packet.record.marks : []});
    for (const id of users) rooms.ack(id, [rooms.snapshot(id).packet.record.id]);
    assert.deepEqual(archive.list(), saved);
  });
}
