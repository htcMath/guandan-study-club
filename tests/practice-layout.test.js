'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
require('../cards.js');
const G=globalThis.GD;
const page=()=>G.practicePage();
const act=op=>assert.equal(G.practiceAction('p-'+op),true,op);
const pick=ids=>ids.forEach(id=>act('card-'+id));
const cards=()=>[...page().matchAll(/data-action="p-card-(\d+)"/g)].map(m=>+m[1]);
const selected=()=>[...page().matchAll(/data-action="p-card-(\d+)"[^>]*aria-pressed="true"/g)].map(m=>+m[1]);

function start(t,mode) {
  let seed=1482;
  t.mock.method(Math,'random',()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/2**32));
  delete require.cache[require.resolve('../drill.js')];
  require('../drill.js');
  act('mode-'+mode);
  act('level-7');
}

test('arbitrary practice cards move left, select as a block and return to the current sort without scoring',t=>{
  start(t,'min');
  const original=page(), all=cards();
  const ids=all.slice(-3).reverse();
  assert.equal(G.practiceAction('p-group'),false);
  pick(ids);
  assert.equal(G.practiceAction('p-add'),false);
  act('group');
  assert.deepEqual(cards().slice(0,3),ids);
  assert.deepEqual(selected(),[]);
  assert.equal(page().match(/data-group="1"/g).length,3);
  assert.match(page(),/我的分组<strong>0 手/);
  assert.doesNotMatch(page(),/最少手数示例/);
  act('sort');
  assert.deepEqual(cards().slice(0,3),ids);
  pick([ids[0]]);
  assert.deepEqual(selected(),ids);
  assert.match(page(),/>拆回</);
  pick([ids[2]]);
  assert.deepEqual(selected(),[]);
  pick([ids[1]]);
  act('group');
  assert.doesNotMatch(page(),/data-group=/);
  act('sort');
  assert.equal(page(),original);
});

test('rank completion still uses printed ranks, and undo restores the unscored layout',t=>{
  start(t,'min');
  const all=cards();
  act('ranks');
  const scored=page();
  act('undo');
  for(const ids of [all.slice(-3),all.slice(2,4)]){
    pick(ids);
    act('group');
  }
  const arranged=page();
  assert.match(arranged,/data-group="2"/);
  act('ranks');
  assert.equal(page(),scored);
  act('undo');
  assert.equal(page(),arranged);
  act('mode-strength');
  assert.doesNotMatch(page(),/data-group=|p-group|单独分组/);
  assert.equal(G.practiceAction('p-group'),false);
  act('mode-min');
  assert.equal(page(),arranged);
  act('reset');
  assert.deepEqual(cards(),all);
  assert.doesNotMatch(page(),/data-group=/);
  pick([all[6]]);
  act('group');
  act('next');
  assert.doesNotMatch(page(),/data-group=/);
});

test('flush groups enforce the five-card limit without revealing answers or scoring until submitted',t=>{
  start(t,'flush');
  const hand=cards(), run=G.maxFlushes(hand,7)[0].cards;
  const other=hand.find(id=>!run.includes(id));
  pick(run);
  act('group');
  assert.deepEqual(cards().slice(0,5),run);
  assert.match(page(),/已摆 0 副/);
  assert.doesNotMatch(page(),/所有单独选法|最多副数示例/);
  pick([other]);
  assert.equal(G.practiceAction('p-card-'+run[1]),false);
  assert.deepEqual(selected(),[other]);
  act('clear');
  pick([run[3]]);
  assert.deepEqual(selected(),run);
  assert.equal(G.practiceAction('p-card-'+other),false);
  assert.equal(G.practiceAction('p-reveal'),false);
  act('add');
  assert.equal(cards().length,22);
  assert.doesNotMatch(page(),/data-group=|所有单独选法/);
  assert.match(page(),/已摆 1 副/);
  act('reveal');
  assert.match(page(),/你摆了 1 副/);
  act('undo');
  assert.deepEqual(cards(),hand);
  assert.doesNotMatch(page(),/所有单独选法/);
});
