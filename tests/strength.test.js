'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
require('../cards.js');
require('../player.js');
const G=globalThis.GD;
const page=()=>G.practicePage();
const act=a=>assert.equal(G.practiceAction('p-'+a),true,a);
const score=()=>Number(page().match(/参考牌力<\/span><b>(\d+) 分/)[1]);
function reset() {
  delete require.cache[require.resolve('../drill.js')];
  require('../drill.js');
}
function setup(t,level=8){
  let seed=27581;
  const random=t.mock.method(Math,'random',()=>{
    seed=(Math.imul(seed,1664525)+1013904223)>>>0;
    return seed/2**32;
  });
  reset();
  act('mode-strength');
  act('level-'+level);
  return random;
}
function fixed(t,hand,level) {
  const rng=setup(t,level);
  let index=0;
  const deck=Array.from({length:108},(_,i)=>i);
  rng.mock.mockImplementation(()=>{
    const slot=deck.indexOf(hand[index++]);
    assert.notEqual(slot,-1);
    const v=(slot+0.5)/deck.length;
    deck.splice(slot,1);
    return v;
  });
  act('next');
}

test('the public evaluator is deterministic, order independent, and never mutates the hand',()=>{
  const cards=Object.freeze([0,1,2,3,4,5,8,21,34,47,52,53]);
  assert.equal(G.handCost([],7),0);
  assert.equal(G.handCost(cards,7),G.handCost([...cards].reverse(),7));
  assert.ok(G.handCost([53],7)<G.handCost([1],7));
  assert.ok(G.handCost([2,15,28,41],7)<G.handCost([2,15,28],7));
});

test('score and flush estimates stay blind until submission, then expose a defensive copy only',t=>{
  setup(t);
  assert.equal(G.strengthHand(),null);
  assert.match(page(),/50 中等/);
  assert.doesNotMatch(page(),/参考牌力|strength-policy|所有单独选法|组成一手/);
  for(const invalid of ['p-score-101','p-score--1','p-score-3.5','p-estimate-6','p-reveal'])
    assert.equal(G.practiceAction(invalid),false);
  act('score-0');
  act('estimate-0');
  act('sort');
  assert.match(page(),/value="0"/);
  assert.equal(G.strengthHand(),null);
  act('reveal');
  const result=page(), original=G.strengthHand();
  assert.match(result,/自评 0 分/);
  assert.match(result,/估计 0 副/);
  assert.match(result,/不能预测实战胜率/);
  assert.match(result,/<div id="strength-policy"><\/div>/);
  assert.equal(original.level,8);
  assert.equal(new Set(original.hand).size,27);
  assert.ok(original.hand.every(c=>Number.isInteger(c)&&c>=0&&c<108));
  G.strengthHand().hand.length=0;
  assert.deepEqual(G.strengthHand(),original);
  assert.equal(G.practiceAction('p-estimate-3'),false);
  act('sort');
  assert.deepEqual(G.strengthHand(),original);
  act('level-2');
  assert.equal(G.strengthHand(),null);
  act('estimate-5');
  act('score-100');
  act('reveal');
  assert.match(page(),/自评 100 分/);
  assert.equal(G.strengthHand().level,2);
  act('next');
  assert.equal(G.strengthHand(),null);
});

test('percentiles give half credit to ties, reward a lower cost and reuse 400 same-level reference hands',t=>{
  setup(t,13);
  const seen=[];
  t.mock.method(G,'handCost',(hand,level)=>{
    assert.equal(level,13);
    assert.equal(new Set(hand).size,27);
    const i=seen.length;
    seen.push(hand);
    if(!i)return 5;
    if(i===401)return 0;
    if(i===402)return 12;
    return i<=100?8:i<=300?5:1;
  });
  const submit=()=>{act('estimate-1');act('reveal');};
  submit();
  assert.equal(seen.length,401);
  assert.equal(score(),50);
  assert.match(page(),/100 副估计值更高，200 副相同/);
  assert.equal(new Set(seen.slice(1).map(h=>h.join(','))).size,400);
  assert.deepEqual(G.strengthHand().hand,seen[0]);
  act('next');
  submit();
  assert.equal(score(),100);
  act('next');
  submit();
  assert.equal(score(),0);
  assert.equal(seen.length,403);
});

test('score is independent of the personal rating, sorting and other practice sessions',t=>{
  setup(t);
  act('score-71');
  act('estimate-2');
  const first=page();
  act('mode-min');
  act('size-10');
  const mini=page();
  act('mode-strength');
  assert.equal(page(),first);
  act('reveal');
  const hand=G.strengthHand(), grade=score();
  act('mode-flush');
  assert.equal(G.strengthHand(),null);
  act('kind-multi');
  act('mode-min');
  assert.equal(page(),mini);
  act('mode-strength');
  assert.deepEqual(G.strengthHand(),hand);
  assert.equal(score(),grade);
  act('sort');
  assert.equal(score(),grade);
});

test('the revealed breakdown shows actual card counts, wildcard assignments and disjoint flush capacity',t=>{
  const hand=[1,2,3,4,18,52,53,106,107,7,20,33,46,5,9,10,22,23,26,27,30,31,32,39,40,41,42];
  fixed(t,hand,7);
  act('estimate-2');
  act('reveal');
  assert.deepEqual(G.strengthHand(),{hand,level:7});
  const html=page();
  assert.match(html,/大王 \/ 小王<\/th>\s*<td>2 \/ 2<small>四大天王/);
  assert.match(html,/4 张 9/);
  assert.match(html,/♥7 作/);
  assert.ok(html.includes('最多副数示例<strong>'+G.maxFlushes(hand,7).length+' 副'));
  assert.ok(html.includes('所有单独选法<strong>'+G.handFlushes(hand,7).length+' 种'));
  assert.ok(score()>=0 && score()<=100);
});

test('the slider updates its label without an intervening full redraw',t=>{
  let handler;
  const output={};
  globalThis.document={addEventListener:(name,fn)=>{if(name==='input')handler=fn;}};
  t.after(()=>{delete globalThis.document;});
  setup(t);
  handler({target:{id:'strength-score',value:'83',ownerDocument:{getElementById:()=>output}}});
  assert.equal(output.value,'83 分');
  act('estimate-0');
  assert.match(page(),/value="83"/);
});
