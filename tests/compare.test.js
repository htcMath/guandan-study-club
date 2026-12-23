'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
require('../cards.js');
require('../table.js');
require('../player.js');
require('../compare.js');
const G = globalThis.GD;
const card = id => G.classify([id], 7)[0];
const deck = Array.from({length:108}, (_,i) => i);
function fixture(hands) {
  return {
    seat:0, hand:hands[0], counts:hands.map(h => h.length), level:7, levels:[7,5],
    first:0, target:null, owner:null, finish:[], history:[], exchanges:[]
  };
}

// All known and unobserved cards are synthetic, including the history.
function publicView(hand, unseen, counts) {
  const remaining = new Set([...hand, ...unseen]);
  const history = deck.filter(c => !remaining.has(c)).map((c,i) =>
    ({seat:i%4, move:card(c), trick:i+1}));
  return {...fixture([hand,[],[],[]]), counts, history};
}

async function rootDeals(view, lines, opts) {
  const seen = [];
  const step = G.step;
  G.step = (g, ...args) => {
    if (g.history.length === view.history.length) seen.push(structuredClone(g.hands));
    return step(g, ...args);
  };
  try {
    const result = await G.compareLines(view, lines, opts);
    assert.equal(seen.length, result.samples * lines.length);
    return seen;
  } finally {
    G.step = step;
  }
}

test('a last pair hands the lead to our partner, a single loses both first places', async () => {
  const hands = [[1,14], [53], [2], [3]];
  const view = fixture(hands);
  const lines = [G.classify(hands[0],7)[0], card(1)];
  const original = structuredClone({hands, view, lines});
  assert.deepEqual(await G.compareLines(view,lines,{hands, samples:100}), {
    samples:1, results:[
      {wins:1, firsts:1, net:3, wind:1, losses:[0,0,0]},
      {wins:0, firsts:0, net:-3, wind:0, losses:[0,0,1]}
    ]
  });
  assert.deepEqual({hands, view, lines}, original);
});

test('passing takes prior passes into account and keeps the revealed card in each view', async () => {
  const hands = [[53],[1],[2],[3]];
  const view = {...fixture(hands), first:1, exposed:1, target:card(12), owner:1,
    history:[{seat:1,move:card(12),trick:4},{seat:2,move:null,trick:4},{seat:3,move:null,trick:4}]};
  const choose = G.choose;
  const turns = [];
  G.choose = (v, mode) => {
    assert.equal(mode, 'standard');
    assert.equal('hands' in v || 'record' in v || 'initial' in v, false);
    assert.equal(v.exposed, 1);
    turns.push([v.seat,v.target]);
    return choose(v,mode);
  };
  try {
    const out = await G.compareLines(view,[null,card(53)],{hands});
    assert.deepEqual(turns[0], [1,null]);
    assert.equal(out.results[0].firsts,0);
    assert.equal(out.results[1].firsts,1);
  } finally {
    G.choose = choose;
  }
});

test('each lead receives the same hidden cards, independent of option ordering or stored hands', async () => {
  const v = publicView([1,14],[53,2,3,4,6,7],[2,2,2,2]);
  v.exposed = 4;
  v.first = 2;
  Object.defineProperty(v,'hands',{get(){throw Error('leaked hands');}});
  Object.defineProperty(v,'record',{get(){throw Error('leaked record');}});
  const lines = [card(1), G.classify(v.hand,7)[0], card(14)];
  const samples = await rootDeals(v,lines,{});
  assert.equal(samples.length, 24 * lines.length);
  assert.ok(new Set(samples.map(h => h[1].join(','))).size > 1);
  for (let i=0; i<samples.length; i+=3) {
    assert.deepEqual(samples[i],samples[i+1]);
    assert.deepEqual(samples[i],samples[i+2]);
    assert.ok(samples[i][2].includes(4));
    assert.deepEqual(samples[i].map(h=>h.length),v.counts);
    assert.equal(new Set([...samples[i].flat(),...v.history.flatMap(a=>a.move.cards)]).size,108);
  }
  const a = await G.compareLines(v,lines);
  const b = await G.compareLines(v,lines.slice().reverse());
  assert.deepEqual(a.results,b.results.reverse());
});

test('tribute ownership and maximum, including cards that have already been played', async () => {
  // Construct a real 108-card deal. Seat 1 paid a king to seat 2 and received a three.
  const me = deck.filter(c=>![11,1,53,107,18,72,12].includes(c)).slice(0,27);
  const v = {...fixture([me,[],[],[]]), counts:[27,27,27,27],
    exchanges:[{from:1,to:2,card:11,back:1}]};
  const lines = me.slice(0,2).map(card);
  const deals = await rootDeals(v,lines,{samples:4});
  assert.equal(deals.length,8);
  for (const h of deals) {
    assert.ok(h[1].includes(1) && h[2].includes(11));
    assert.ok(h[1].every(c => G.wild(c,7) || G.power(G.rank(c),7) <= 13));
  }
  const history = [{seat:2, move:card(11), trick:1}];
  const later = {...v,history,counts:[27,27,26,27]};
  const after = await rootDeals(later,lines,{samples:1});
  assert.equal(after.length,2);
  assert.ok(!after[0].flat().includes(11));
  history[0].seat = 3;
  assert.equal((await G.compareLines(later,lines)).samples,0);
});

test('two big jokers must belong to the resisting seat or pair', async () => {
  const v = publicView([1,14],[53,107,2,3,4,6],[2,2,2,2]);
  v.resist = true;
  const lines = [card(1),card(14)];
  for (const last of [[0,2],[0,1,2,3]]) {
    const draws = await rootDeals({...v,last},lines,{samples:4});
    assert.equal(draws.length,8);
    for (const hands of draws) {
      const paying = last.length === 2 ? hands[1].concat(hands[3]) : hands[3];
      assert.ok(paying.includes(53) && paying.includes(107));
    }
  }
});

test('insufficient capacity, an impossible opening pass or a mismatched hand returns zero', async () => {
  const v = publicView([1,14],[53,107,2],[2,1,1,1]);
  const lines = [card(1),card(14)];
  const impossible = {...v, resist:true, last:[0,1,2,3]};
  assert.equal((await G.compareLines(impossible,lines)).samples,0);
  assert.equal((await G.compareLines(v,[null,card(1)])).samples,0);
  assert.equal((await G.compareLines(v,lines,{hands:[[1,2],[14],[53],[107]]})).samples,0);
});

test('yield to the event loop before running and cancel without partial results', async () => {
  const v = publicView([1,14],[53,107,2],[2,1,1,1]);
  let stop = false;
  const result = G.compareLines(v,[card(1),card(14)],{cancelled:()=>stop});
  stop = true;
  const summary = await result;
  assert.equal(summary.samples,0);
  assert.deepEqual(summary.results,Array.from({length:2},()=>({wins:0,firsts:0,net:0,wind:0,losses:[0,0,0]})));
});

function ending(unseen, counts, rows) {
  const played = rows.flatMap(r => r.move?.cards || []);
  const v = publicView([1,14], unseen.concat(played), counts);
  v.history.push(...rows);
  return v;
}

function afterPass(actor, unseen = [2,8,53]) {
  return ending(unseen, [2,1,1,1], [
    {seat:0, move:card(7), trick:200}, // nine
    {seat:1, move:null, actor, trick:200},
    {seat:2, move:null, trick:200},
    {seat:3, move:null, trick:200}
  ]);
}

test('a bot passing a single on its last card rules out every higher single', async () => {
  for (const name of ['basic','standard','advanced','danks']) {
    for (const actor of [name, 'auto-' + name]) {
      const v = afterPass(actor);
      const deals = await rootDeals(v,[card(1),card(14)],{samples:4});
      assert.equal(deals.length,8);
      for (let i = 0; i < deals.length; i += 2) {
        assert.deepEqual(deals[i][1],[2],actor);
        assert.deepEqual(deals[i],deals[i+1]);
      }
    }
  }
});

test('human and unknown passes impose no constraints, exact hands bypass bot inference', async () => {
  const hands = [[1,14],[8],[9],[53]]; // every unseen single beats the nine
  for (const actor of ['human','',undefined,'auto-external']) {
    const v = afterPass(actor,hands.slice(1).flat());
    assert.equal((await G.compareLines(v,[card(1)],{samples:2})).samples,2);
  }
  const v = afterPass('standard',hands.slice(1).flat());
  assert.deepEqual(await rootDeals(v,[card(1)],{hands}),[hands]);
  let attempts = 0;
  const out = await G.compareLines(v,[card(1)],{cancelled:() => ++attempts > 5000});
  assert.ok(attempts < 5000);
  assert.deepEqual(out,{samples:0,results:[{wins:0,firsts:0,net:0,wind:0,losses:[0,0,0]}]});
});

test('a passed pair rules out a winning natural or wild pair, but allows two strong singles', async () => {
  const v = ending([8,21,18,53], [2,2,1,1], [
    {seat:3, move:G.classify([7,20],7)[0], trick:200}, // pair of nines
    {seat:0, move:null, trick:200},
    {seat:1, move:null, actor:'danks', trick:200},
    {seat:2, move:null, trick:200},
    {seat:3, move:card(11), trick:201}
  ]);
  Object.assign(v,{exposed:8,first:1,owner:3,target:card(11)});
  const deals = await rootDeals(v,[null],{samples:12});
  assert.equal(deals.length,12);
  for (const h of deals) assert.deepEqual(h[1].sort((a,b)=>a-b),[8,53]);
});

test('a pass is judged against the last play of the trick, not the lead', async () => {
  const v = ending([8,5,53], [2,1,1,1], [
    {seat:3, move:card(2), trick:200}, // four
    {seat:0, move:card(11), trick:200}, // king
    {seat:1, move:null, actor:'standard', trick:200},
    {seat:2, move:null, trick:200},
    {seat:3, move:null, trick:200}
  ]);
  const deals = await rootDeals(v,[card(1)],{samples:4});
  assert.equal(deals.length,4);
  for (const h of deals) assert.deepEqual(h[1],[8]); // ten, not a level card or joker
});

test('a genuine bot single lead precludes holding its matching pair at the time', async () => {
  const hands = [[1,14],[8,11],[21],[24]];
  const v = publicView(hands[0],hands.slice(1).flat(),[2,2,1,1]);
  const g = {...v, hands, turn:1, trick:200, pending:[], record:{actions:[],last:[]}};
  const lead = G.choose(G.view(g),'basic');
  assert.equal(lead.type,'single');
  G.step(g,lead,0,'basic');
  G.step(g,null,0,'human');
  G.step(g,null);
  const observed = G.view(g);
  const draws = await rootDeals(observed,[null],{samples:16});
  assert.equal(draws.length,16);
  for (const h of draws) assert.notEqual(G.rank(h[1][0]),lead.rank);
  assert.ok(draws.some(h=>h[1][0] === g.hands[1][0]));
});

test('rewind cards played after a bot pass even when the seat later changed control', async () => {
  const v = ending([8,53,11], [2,1,1,1], [
    {seat:0, move:G.classify([7,20],7)[0], trick:200},
    {seat:1, move:null, actor:'standard', trick:200},
    {seat:2, move:null, trick:200},
    {seat:3, move:null, trick:200},
    {seat:0, move:card(2), trick:201},
    {seat:1, move:card(21), actor:'human', trick:201}, // a ten
    {seat:2, move:null, trick:201},
    {seat:3, move:null, trick:201}
  ]);
  Object.assign(v,{target:card(21),owner:1});
  const deals = await rootDeals(v,[null],{samples:16});
  assert.equal(deals.length,16);
  assert.deepEqual(new Set(deals.map(h=>h[1][0])),new Set([11,53]));
});

test('a bot leading a seven after inheriting the lead could not have held 34567', async () => {
  const v = ending([27,15,3,4,11], [2,4,1,0], [
    {seat:3, move:card(53), actor:'standard', trick:200},
    {seat:0, move:null, trick:200},
    {seat:1, move:null, actor:'advanced', trick:200},
    {seat:2, move:null, trick:200},
    {seat:1, move:card(5), actor:'advanced', trick:201},
    {seat:2, move:null, trick:201}
  ]);
  Object.assign(v,{target:card(5),owner:1,finish:[3]});
  const deals = await rootDeals(v,[null],{samples:24});
  assert.equal(deals.length,24);
  for (const h of deals) assert.ok(h[1].includes(11)); // must hold the king
});

test('time limit stops a simulation without committing half a paired draw', async t => {
  const v = afterPass('standard');
  let now = 0;
  t.mock.method(performance,'now',()=>now);
  const step = G.step;
  t.mock.method(G,'step',(g,...args)=>{
    if (g.history.length === v.history.length && args[0].cards[0] === 14) now = 60000;
    return step(g,...args);
  });
  const out = await G.compareLines(v,[card(1),card(14)],{samples:1});
  assert.equal(now,60000);
  assert.equal(out.samples,0);
  assert.ok(out.results.every(row => !row.wins && !row.net && !row.losses.some(Boolean)));
});
