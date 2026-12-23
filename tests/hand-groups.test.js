'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
require('../cards.js');
const G=globalThis.GD;

test('non-playable selections, duplicates across decks, stable order and undo',()=>{
  const source=Object.freeze([0,54,4,32,21,7,8,11,14]);
  const groups=G.handGroups();
  groups.sync('deal',source);
  assert.equal(G.classify([32,0,21],6).length,0);
  assert.ok(groups.toggle([32,0,21]));
  assert.ok(groups.toggle([54,4,11,14]));
  assert.deepEqual(groups.order(source),[32,0,21,54,4,11,14,7,8]);
  assert.equal(groups.mode([21,32,0]),'ungroup');
  assert.equal(groups.index(0),0);
  assert.equal(groups.index(54),1);
  groups.toggle([21,0,32]);
  assert.deepEqual(groups.order(source),[54,4,11,14,0,32,21,7,8]);
  groups.toggle([4,11,54,14]);
  assert.deepEqual(groups.order([...source].reverse()),[...source].reverse());
});

test('single cards, split, merge, play a card and start another deal',()=>{
  const g=G.handGroups();
  const hand=[1,2,3,4,5,6];
  g.sync(1,hand);
  g.toggle([1,2,3]);
  g.toggle([4]);
  g.toggle([2,4,5]);
  assert.deepEqual(g.blocks(),[[1,3],[2,4,5]]);
  g.sync(1,[1,2,4,5]);
  assert.deepEqual(g.blocks(),[[1],[2,4,5]]);
  g.sync(1,[2,4,5]);
  assert.deepEqual(g.blocks(),[[2,4,5]]);
  g.sync(2,hand);
  assert.deepEqual(g.blocks(),[]);
});

test('reject invalid edits and keep snapshots isolated',()=>{
  const g=G.handGroups(), selection=[1,3];
  g.sync(1,[1,2,3]);
  g.toggle(selection);
  selection.length=0;
  g.blocks()[0].pop();
  for(const ids of [[],[1,1],[1,4],['2']])assert.equal(g.toggle(ids),false);
  assert.deepEqual(g.blocks(),[[1,3]]);
});
