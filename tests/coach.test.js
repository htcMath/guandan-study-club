'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
require('../cards.js');
require('../player.js');
require('../table.js');
require('../coach.js');
const G = globalThis.GD;

// Synthetic positions only. The coach receives exactly one hand.
const c = (r,s=0,pack=0) => pack*54 + (r>14 ? r+37 : s*13+r-2);
const same = (r,n) => Array.from({length:n},(_,i)=>c(r,i%4,r>14 ? i : Math.floor(i/4)));
const jokers = [...same(15,2), ...same(16,2)];
const level = 9;
function move(cards,type) {
  const m = G.classify(cards,level).find(x=>!type || type===x.type);
  assert.ok(m,'valid synthetic move');
  return m;
}
const single = id => move([id]);
const view = (hand,patch={}) => ({hand,level,seat:0,counts:[hand.length,18,21,16],
  target:null,owner:null,finish:[],history:[],exchanges:[],...patch});
const follow = (hand,target,owner=3,patch={}) => view(hand,{target,owner,history:[{seat:owner,move:target}],...patch});

test('count printed cards, including wilds in other combinations, without discarding exchanged cards', () => {
  const w = c(9,1), h = [c(9,1,1), c(16), c(3)];
  const history = [{move:move([c(8),c(8,1),c(8,2),w],'bomb')},{move:null},{move:single(c(15))}];
  const v = view(h,{history,exchanges:[{from:1,to:3,card:c(16,0,1),back:c(9)}]});
  const facts = G.publicFacts(v).join(' ');
  assert.match(facts,/大王 1 张、小王 1 张/);
  assert.match(facts,/6 张级牌 9，含 0 张逢人配/);
});

test('one-play finish is checked against the current target and actual remaining cards', () => {
  const h = same(11,2), v = follow(h,move(same(7,2)));
  const missed = G.diagnose(v,null);
  assert.equal(missed[0].kind,'tip');
  assert.deepEqual(missed[0].alternative,move(h));
  assert.equal(G.diagnose(v,move(h))[0].kind,'good');
  assert.equal(G.diagnose(view(h),single(h[0]))[0].kind,'tip');
  assert.deepEqual(G.diagnose(follow(h,move(same(14,2))),null),[]);
  assert.deepEqual(G.diagnose(follow(h,single(c(3))),null),[]);
  assert.match(G.diagnose({...v,finish:[2]},null)[0].reason,/包揽前两名/);
});

test('a personal first can be worth fewer levels than feeding the partner and finishing second',()=>{
  // At level 7 the heart seven can complete a pair of twos or a bomb of fives.
  const hands=[[3,16,29,18,0],[39],[43],[4,17,30,13,26]];
  function start() {
    return G.begin({initial:hands,level:7,levels:[7,7],exposed:3,last:[],returns:[],actions:[]});
  }
  const give=start(), direct=start(), lead=single(0);
  const note=G.diagnose(G.view(give),lead)[0];
  assert.equal(note.kind,'tip');
  assert.equal(note.alternative.type,'full');
  for(const m of [lead,null,single(43),null,G.classify([3,16,29,18],7).find(x=>x.type==='bomb')])
    G.step(give,m);
  for(const m of [note.alternative,null,null,move(hands[3],'full'),null,null,single(39)])
    G.step(direct,m);
  assert.deepEqual(give.finish,[2,0]);
  assert.equal(give.result.gain,3);
  assert.deepEqual(direct.finish,[0,3,1,2]);
  assert.equal(direct.result.gain,1);
});

test('a locked team placing warrants a warning but a guaranteed relay preserves that placing',()=>{
  const h=same(11,2), top=move(same(7,2));
  const v=follow(h,top,2,{finish:[2],counts:[2,5,0,8]});
  const risk=G.diagnose(v,null)[0];
  assert.equal(risk.kind,'risk');
  assert.match(risk.title,/双上/);
  const safe=G.diagnose({...v,counts:[2,1,0,8]},null)[0];
  assert.equal(safe.kind,'good');
  assert.match(safe.reason,/下家也无法压住/);
  const closed=G.diagnose({...v,finish:[1,2],counts:[2,0,0,8]},null)[0];
  assert.equal(closed.kind,'good');
  assert.match(closed.title,/接风/);
  const third=G.diagnose(view(h,{finish:[1,2],counts:[2,0,0,8]}),single(h[0]))[0];
  assert.match(third.reason,/三游/);
  assert.equal(third.kind,'risk');
});

test('passing to an opponent guaranteed the next lead with a sole card forfeits a certain finish',()=>{
  const h=same(11,2), v=follow(h,move(same(7,2)),1,{counts:[2,1,12,16]});
  assert.equal(G.diagnose(v,null)[0].kind,'error');
  assert.equal(G.diagnose({...v,owner:3},null)[0].kind,'tip');
  assert.equal(G.diagnose({...v,counts:[2,2,12,16]},null)[0].kind,'tip');
});

test('the next player cannot finish on cards publicly fixed to another seat',()=>{
  const h=[c(15),...same(3,2)], small=single(h[0]);
  const v=view(h,{first:2,last:[2,1,0,3],resist:true,counts:[3,1,1,2]});
  // The previous last place is the only possible holder of either big joker.
  assert.deepEqual(G.diagnose(v,small),[]);
  const big=c(16), other=c(16,0,1);
  const paid=view(h,{counts:[3,1,8,4],history:[{seat:3,move:single(other)}],
    exchanges:[{from:3,to:2,card:big,back:c(2)}]});
  assert.deepEqual(G.diagnose(paid,small),[]);
  const kings=[c(13),...same(3,2)];
  const outside=[c(8),c(14),c(4)];
  const history=Array.from({length:108},(_,i)=>i).filter(id=>!kings.includes(id)&&!outside.includes(id))
    .map(id=>({move:single(id)}));
  const exposed=view(kings,{history,counts:[3,1,1,1],exposed:c(14),first:2});
  assert.deepEqual(G.diagnose(exposed,single(kings[0])),[]);
});

test('a low single guarantees second place for a partner acting next, a tie does not', () => {
  const h = [...same(4,2),c(8),c(13)];
  const outside = [c(8,3),c(9),c(9,1)];
  const history = Array.from({length:108},(_,i)=>i)
    .filter(id=>!h.includes(id)&&!outside.includes(id)).map(id=>({move:single(id)}));
  const v = view(h,{counts:[4,0,1,2],finish:[1],history});
  const n = G.diagnose(v,single(c(8)))[0];
  assert.equal(n.kind,'risk');
  assert.equal(n.alternative.rank,4);
  assert.match(n.reason,/1 张 8、2 张 9/);
  assert.match(G.publicFacts(v).join(' '),/已出 6 张 − 自己 1 张 = 外面 1 张/);
  assert.equal(G.diagnose(v,n.alternative)[0].kind,'good');
  assert.equal(G.diagnose(v,move(h.slice(0,2)))[0].kind,'risk');
  assert.deepEqual(G.diagnose({...v,counts:[4,2,1,0],finish:[3]},single(c(8))),[]);
  assert.deepEqual(G.diagnose({...v,history:[]},single(c(8))),[]);
});

test('choosing a stronger declaration can help the partner only when play continues', () => {
  const h = [c(3),c(4),c(5),c(6),c(9,1)];
  const plain = move(h,'straight');
  const note = G.diagnose(view(h),plain)[0];
  assert.equal(note.alternative.type,'flush');
  assert.equal(note.kind,'tip');
  assert.equal(G.diagnose(view(h,{finish:[2]}),plain)[0].kind,'good');
});

test('four jokers can finish second in a two-play line, with exact higher-single count', () => {
  const ace = c(14,2), h = [...jokers,ace], v = view(h);
  const n = G.diagnose(v,move(jokers))[0];
  assert.equal(n.kind,'risk');
  assert.match(n.title,/接风/);
  assert.match(n.reason,/超过 10 张/);
  assert.match(n.reason,/8 张能单压 ♣A（8 张 9）/);
  assert.deepEqual(n.alternative,single(ace));
  assert.equal(G.diagnose(v,single(ace))[0].kind,'good');
  const withHistory = {...v,history:[{move:move([c(11),c(9,1)],'pair')}]};
  assert.match(G.diagnose(withHistory,move(jokers))[0].reason,/7 张能单压/);
});

test('do not promise a relay if the alternative cannot follow or someone might finish earlier', () => {
  const h = [...jokers,...same(11,2)], kings = move(jokers);
  assert.deepEqual(G.diagnose(follow(h,move(same(12,2))),kings),[]);
  assert.deepEqual(G.diagnose(view(h,{counts:[6,5,20,20]}),kings),[]);
  assert.deepEqual(G.diagnose(view(h,{counts:[6,22,0,22],finish:[2]}),kings),[]);
  assert.equal(G.diagnose(follow(h,move(same(8,2))),kings)[0].alternative.type,'pair');
});

test('flag immediate feed only with a safer legal action and a plausible reply', () => {
  const h = [c(3), c(7), c(7,1), c(12),c(16)];
  const v = view(h,{counts:[5,1,15,12]});
  const note = G.diagnose(v,single(h[0]))[0];
  assert.equal(note.kind,'risk');
  assert.match(note.reason,/若有/);
  assert.equal(note.alternative.type,'pair');
  assert.equal(G.diagnose({...v,counts:[5,2,15,12]},move(h.slice(1,3)))[0].alternative.type,'single');
  assert.deepEqual(G.diagnose(v,single(c(16))),[]);
  assert.deepEqual(G.diagnose({...v,first:1,exposed:c(2)},single(h[0])),[]);
  const pass = follow(h,single(c(4)),3,{counts:v.counts});
  assert.equal(G.diagnose(pass,null)[0].alternative.rank,16);
  assert.deepEqual(G.diagnose({...pass,owner:1},null),[]);
});

test('avoid an accidental split, but no warning for a spare fifth or a necessary play', () => {
  const four = same(12,4), extra = [c(3),c(8),c(10)];
  const h = four.concat(extra), first = single(four[0]);
  const note = G.diagnose(view(h),first)[0];
  assert.equal(note.kind,'tip');
  assert.equal(note.alternative.rank,3);
  assert.deepEqual(G.diagnose(view([...h,c(12,0,1)]),first),[]);
  assert.deepEqual(G.diagnose(follow(h,single(c(11))),first),[]);
  assert.deepEqual(G.diagnose(view([...h,c(9,1)]),first),[]);
  assert.deepEqual(G.diagnose(view(h),move(four)),[]);
});

test('suggest a different suit to retain a straight flush at identical trick strength', () => {
  const h = [2,3,4,5,6].map(r=>c(r)).concat(c(2,2),c(11));
  const n = G.diagnose(view(h),single(h[0]))[0];
  assert.match(n.reason,/同花顺/);
  assert.equal(n.alternative.cards[0],c(2,2));
  assert.deepEqual(G.diagnose(view(h),n.alternative),[]);
});

test('suggest passing only if the partner has finished and the last other seat has already passed', () => {
  const h = [...same(7,4),c(11),c(14)];
  const v = follow(h,single(c(3)),2,{finish:[1,2],counts:[6,0,0,10]});
  assert.equal(G.diagnose(v,move(same(7,4)))[0].alternative,null);
  assert.deepEqual(G.diagnose({...v,counts:[6,5,0,10],finish:[2]},move(same(7,4))),[]);
});

test('normal commentary explains costs, differentiates agreement, no alternative, and pass', () => {
  const h = [c(10),c(10,1),c(11),c(11,1),c(12),c(9,1),c(14),c(3)];
  const v = view(h), pair = move(h.slice(0,2)), run = move(h.slice(0,6),'pairs');
  const sameAdvice = G.explain(v,pair,pair);
  assert.match(sameAdvice,/最小天然对子/);
  assert.equal(sameAdvice,G.explain(v,pair));
  assert.match(G.explain(v,pair,run),/多走 4 张，但要用掉 1 张逢人配/);
  assert.match(G.explain(v,run),/♥9 补出 Q/);
  const ctx = follow(h,move(same(6,2)),1);
  assert.match(G.explain(ctx,pair,null),/过牌.*本圈就结束.*下圈由下家先出/);
  assert.doesNotMatch(G.explain(ctx,pair,undefined),/过牌/);
});

test('pass commentary identifies an unbeatable target, partner relay and a costly response', () => {
  const h = [c(3),c(4),c(11)];
  assert.match(G.explain(follow(h,move(jokers)),null,null),/只能过牌/);
  const v = follow(h,single(c(8)),2,{counts:[3,10,0,20],finish:[2]});
  assert.match(G.explain(v,null,single(c(11))),/若后面也没人压，你就能接风/);
  const triple = same(12,3);
  const f = follow(triple.concat(c(5)),single(c(10)));
  assert.match(G.explain(f,null,single(c(12))),/会拆开三张 Q/);
});

test('all suggested alternatives are legal and reproducible across entirely synthetic deals', () => {
  require('../player.js');
  let seed=19871, n=0;
  const rng=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296);
  for (let i=0;i<5;i++) {
    const game = G.begin(G.deal(null,rng));
    while (!game.result) {
      const v = G.view(game), copy = structuredClone(v);
      const legal = G.moves(v.hand,v.level,v.target);
      if(v.target) legal.push(null);
      const actual = legal[Math.floor(rng()*legal.length)];
      const notes = G.diagnose(v,actual);
      for(const x of notes) if ('alternative' in x) {
        assert.ok(G.legal(game,x.alternative));
        n++;
      }
      const text = G.explain(v,actual,G.choose(v));
      assert.ok(text.length>5);
      assert.doesNotMatch(text,/undefined|null|NaN/);
      assert.deepEqual(v,copy);
      G.step(game,actual);
    }
  }
  assert.ok(n>0);
});

test('a full house can both break a natural bomb and spend a level pair without raising the triple',()=>{
  const fours=[c(4,2),c(4,2,1)], fives=same(5,4);
  const hand=[...fives,...fours,c(6,3),c(12,1),c(12,0),c(11,0),c(10,0),c(8,3),c(14,1),c(15)];
  const ctx=view(hand,{level:4});
  const full=G.classify([...fives.slice(0,3),...fours],4).find(m=>m.type==='full');
  const loose=G.classify([c(6,3)],4)[0];
  assert.match(G.moveCost(ctx,full),/拆开 5 的炸弹.*级牌 4.*只比三张 5/);
  assert.match(G.explain(ctx,loose,full),/拆开 5 的炸弹.*级牌 4/);
  for(const policy of ['standard','advanced']){
    const found=G.choose(ctx,policy);
    assert.ok(found.type!=='full'||found.rank!==5||found.as[3]!==4);
    const finish=view(full.cards,{level:4});
    assert.equal(G.choose(finish,policy).cards.length,5);
    assert.equal(G.moveCost(finish,full),'');
  }
});
