'use strict';

const fs = require('node:fs');
const path = require('node:path');
const {randomUUID} = require('node:crypto');

const uuid = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/;
const stat = file => fs.lstatSync(file, {throwIfNoEntry:false});
const validID = id => typeof id === 'string' && uuid.test(id);

function normalize(packet) {
  const {record, roster, code, observer} = packet ?? {};
  if (!validID(record?.id) || !record.result) throw Error('只能保存已结算的同桌牌谱');
  if (typeof code !== 'string' || (code !== '' && !/^\d{6}$/.test(code)) ||
      typeof observer !== 'boolean' || !Array.isArray(roster) || roster.length !== 4)
    throw Error('同桌信息无效');
  for (const name of roster) {
    if (typeof name !== 'string' || !name.trim() || [...name].length > 32 || /[\x00-\x1f\x7f]/.test(name))
      throw Error('牌友名称无效');
  }
  // v1 normally assigns an import ID. A room record already has a permanent ID.
  const clean = globalThis.GD.validateRecord(record);
  if (!clean.result) throw Error('牌局未结束');
  clean.id = record.id;
  if (record.revision !== undefined) clean.revision = record.revision;
  return {record:clean, roster:roster.slice(), code, observer};
}

function openArchive(dir) {
  if (typeof dir !== 'string' || !path.isAbsolute(dir)) throw Error('牌谱目录必须是绝对路径');
  dir = path.normalize(dir);
  const trash = path.join(dir, '.trash');
  const file = (id, folder=dir) => path.join(folder, id + '.json');
  const verified = new Map();

  function directory(folder, create=false) {
    const entry = stat(folder);
    if (entry && !entry.isDirectory()) throw Error('牌谱目录无效');
    if (!entry && create) fs.mkdirSync(folder, {recursive:true, mode:0o700});
    return !!entry || create;
  }

  // The desktop service uses this exact main-file location as a tombstone.
  function removed(id) {
    const folder = path.join(trash, id);
    return directory(trash) && directory(folder) && !!stat(file(id, folder));
  }

  function read(id, info) {
    if (!info.isFile() || info.size > 2_000_000) throw Error('牌谱文件无效');
    const fd = fs.openSync(file(id), fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW);
    try {
      const {_room, ...record} = JSON.parse(fs.readFileSync(fd, 'utf8'));
      if (!_room) return null;
      const packet = normalize({..._room, record});
      if (packet.record.id !== id) throw Error('牌谱编号不匹配');
      return packet;
    } finally { fs.closeSync(fd); }
  }

  function existing(id, info) {
    if (!info) return null;
    const packet = read(id, info);
    if (!packet) throw Error('同编号已有单人牌谱');
    return packet;
  }

  function save(packet) {
    const id = packet?.record?.id;
    if (!validID(id)) throw Error('牌谱编号无效');
    if (directory(dir)) {
      if (removed(id)) return null;
      const saved = existing(id, stat(file(id)));
      if (saved) return saved;
    }
    const clean = normalize(packet), {record, ..._room} = clean;
    directory(dir, true);
    const temp = path.join(dir, '.' + randomUUID() + '.tmp');
    const fd = fs.openSync(temp, 'wx', 0o600);
    try {
      fs.writeFileSync(fd, JSON.stringify({...record, _room}));
      fs.fsyncSync(fd);
      if (removed(id)) return null;
      // Publish the entire file at once without replacing a concurrent save.
      fs.linkSync(temp, file(id));
    } catch (error) {
      if (error.code === 'EEXIST') return existing(id, stat(file(id)));
      throw error;
    } finally {
      fs.closeSync(fd);
      fs.rmSync(temp, {force:true});
    }
    return clean;
  }

  function remove(id) {
    if (!validID(id)) throw Error('牌谱编号无效');
    if (!directory(dir) || removed(id)) return false;
    const info = stat(file(id));
    if (!info?.isFile() || !read(id, info)) return false;
    directory(trash, true);
    const folder = path.join(trash, id);
    directory(folder, true);
    // Match server.py: preserve sidecars, publish the deletion marker last
    // and put sidecars back if the operation cannot finish.
    const moves = [];
    for (const name of ['notes', 'reviews', 'deep']) {
      const source = path.join(dir, name), target = path.join(folder, name);
      if (!directory(source)) continue;
      const sidecar = stat(file(id, source));
      if (!sidecar) continue;
      if (!sidecar.isFile()) throw Error('牌谱附属文件无效');
      directory(target, true);
      if (stat(file(id, target))) throw Error('回收站已有同名附属文件');
      moves.push([file(id, source), file(id, target)]);
    }
    moves.push([file(id), file(id, folder)]);
    const moved = [];
    try {
      for (const [source, target] of moves) {
        fs.renameSync(source, target);
        moved.push([source, target]);
      }
    } catch (error) {
      for (const [source, target] of moved.reverse()) fs.renameSync(target, source);
      throw error;
    }
    verified.delete(id);
    return true;
  }

  function scan(countOnly) {
    if (!directory(dir)) return countOnly ? 0 : [];
    const hasTrash = directory(trash);
    const packets = [];
    let count = 0;
    for (const name of fs.readdirSync(dir)) {
      if (!name.endsWith('.json')) continue;
      const id = name.slice(0,-5);
      if (!validID(id)) continue;
      try {
        if (hasTrash && removed(id)) continue;
        const info = stat(file(id));
        if (!info?.isFile()) continue;
        // Lobby polls need only a count. Never retain complete hands in a cache.
        const version = [info.ino, info.ctimeMs, info.mtimeMs, info.size].join('/');
        if (!countOnly || verified.get(id) !== version) {
          const packet = read(id, info);
          if (!packet) continue;
          verified.set(id, version);
          if (!countOnly) packets.push(packet);
        }
        count++;
      } catch {
        // Keep a damaged file available for recovery without hiding other games.
        verified.delete(id);
      }
    }
    return countOnly ? count : packets.sort((a,b) =>
      b.record.created-a.record.created || b.record.ended-a.record.ended);
  }

  return {save, list:() => scan(false), remove, count:() => scan(true)};
}

module.exports = {openArchive};
