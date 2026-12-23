'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
require('../cards.js');
require('../table.js');
require('../drill.js');
require('../player.js');
require('../share.js');
const G=globalThis.GD;
const rng=seed=>()=> (seed=(Math.imul(seed,1664525)+1013904223)>>>0)/2**32;

// Generated fixtures only. Use the normal engine throughout, including returns.
function play(record,opening) {
  const start=G.begin(record);
  for (const {to} of start.pending) {
    record.returns.push({to,card:G.returnOptions(start.hands[to],record.level)[0]});
  }
  const g=G.begin(record);
  record.created=1731234567890;
  record.strength='standard';
  Object.assign(record,{first:g.first,exchanges:g.exchanges,resist:g.resist});
  if (opening) G.step(g,opening,127,'human');
  while (!g.result) {
    const m=G.choose(G.view(g),'standard');
    G.step(g,m,123+g.history.length,g.turn?'standard':'human');
  }
  record.ended=record.created+60000;
  return g;
}
function roundTrip(record,at=0,focus=false) {
  const original=structuredClone(record);
  const text=G.encodeReplay(record,at,focus);
  assert.match(text,/^GD1-[a-zA-Z0-9_-]+$/);
  const result=G.decodeReplay(text);
  const r=result.record;
  assert.equal(result.at,at);
  assert.equal(result.focus,focus);
  assert.notEqual(r.id,record.id);
  assert.equal(r.revision,1);
  assert.deepEqual(r.marks,[]);
  assert.deepEqual(r.quizzes,[]);
  assert.equal(r.parent,undefined);
  assert.equal(r.ended,undefined);
  for (const key of ['level','levels','number','created','drill','initial','exposed','last','returns',
                     'first','resist','exchanges','tributeCard','strength','result']) {
    assert.deepEqual(r[key],record[key],key);
  }
  assert.deepEqual(r.actions,record.actions.map(a=>({...a,ms:0})));
  assert.deepEqual(G.restore(r,at).hands,G.restore(record,at).hands);
  assert.equal(G.encodeReplay(r,at,focus),text);
  assert.deepEqual(record,original);
  return text;
}

test('short code round-trips full games and locates a manual decision before the action',()=>{
  const g=play(G.deal(null,rng(6))), r=g.record;
  const at=r.actions.findIndex(a=>a.seat===0 && !a.move);
  assert.ok(at>=0);
  const text=roundTrip(r,at,true);
  assert.ok(text.length>=300 && text.length<=500,'typical length '+text.length);
  const spaced=' \r\n'+text.split('').join(' \t')+'\n ';
  const a=G.decodeReplay(spaced), b=G.decodeReplay(text);
  assert.equal(a.at,at);
  assert.equal(a.focus,true);
  assert.notEqual(a.record.id,b.record.id);
  assert.deepEqual(a.record.actions,b.record.actions);
  const continuation=play(G.deal(g,rng(222))).record;
  roundTrip(continuation,continuation.actions.length);
  assert.deepEqual(G.decodeReplay(G.encodeReplay(r)).at,0);
});

test('practice settings, tribute, returns and resistance are reconstructed from public fields',()=>{
  for (const [i,tribute] of ['single','double','resist','none','random'].entries()) {
    const role=['other','take','give','any','any'][i];
    const {record}=play(G.drill({number:137+i,level:i===4?0:14,tribute,role},rng(71+i)));
    if (i===1) record.returns.reverse();
    if (i===2) delete record.strength;
    roundTrip(record,2);
  }
});

function tributeDeal(tribute) {
  const r=G.drill({level:2,tribute,role:'give'},rng(122));
  // Seat 0 holds two tied non-heart level cards (26, 0), with 26 first.
  // The heart 2 (13) is present but must never be paid. Jokers are split.
  const deck=Array.from({length:108},(_,i)=>i);
  [deck[0],deck[26]]=[26,0];
  r.initial=[0,1,2,3].map(s=>deck.slice(27*s,27*s+27));
  return r;
}

test('chosen physical tribute, including card ID zero, survives JSON, single and double tribute codes',()=>{
  for (const kind of ['single','double']) {
    const r=tributeDeal(kind);
    assert.equal(G.begin(r).exchanges.find(p=>p.from===0).card,26);
    r.tributeCard=0;
    play(r);
    const json=G.validateRecord(JSON.stringify(r));
    assert.equal(json.tributeCard,0);
    assert.equal(json.exchanges.find(p=>p.from===0).card,0);
    const text=roundTrip(r,1);
    const flag=18+r.last.length;
    const data=Buffer.from(text.slice(4),'base64url');
    assert.equal(data[flag],0x80+r.returns.length);
    assert.equal(data[flag+1],0);
    assert.throws(()=>G.decodeReplay(altered(text,b=>{b[flag+1]=13})));
  }
});

test('legacy GD1 records retain the original layout without the optional tribute byte',()=>{
  const r=play(tributeDeal('single')).record;
  const legacy=roundTrip(r);
  assert.ok(!Object.hasOwn(G.decodeReplay(legacy).record,'tributeCard'));
  const original=Buffer.from(legacy.slice(4),'base64url').subarray(0,-4);
  const explicit=roundTrip({...r,tributeCard:26});
  const extended=Array.from(Buffer.from(explicit.slice(4),'base64url').subarray(0,-4));
  const flag=18+r.last.length;
  assert.equal(extended.splice(flag+1,1)[0],26);
  extended[flag]&=0x7f;
  assert.deepEqual(extended,Array.from(original));
});

test('reject lower, wild, foreign or malformed tribute and any choice by a non-paying seat',()=>{
  const paid=play(tributeDeal('single')).record;
  for (const card of [1,13,39,-1,108,26.5,'26',null,false]) {
    assert.throws(()=>G.validateRecord({...paid,tributeCard:card}),/牌谱无效/);
  }
  for (const [tribute,role] of [['none','any'],['single','take'],['single','other'],
                                ['double','take'],['resist','give']]) {
    const r=play(G.drill({tribute,role},rng(24))).record;
    r.tributeCard=G.tributeOptions(r.initial[0],r.level)[0];
    assert.throws(()=>G.validateRecord(r),/本副无需本人进贡/);
    assert.throws(()=>G.encodeReplay(r),/本副无需本人进贡/);
  }
});

test('same physical wildcard cards retain different rank, suit and full-house declarations',()=>{
  for (const ids of [[1,2,3,4,18],[6,19,22,35,18]]) {
    const declarations=G.classify(ids,7);
    assert.ok(declarations.length>=2);
    const texts=new Set();
    for (const m of declarations) {
      const r=G.drill({level:7,tribute:'none'},rng(22));
      const deck=ids.concat(r.initial.flat().filter(c=>!ids.includes(c)));
      r.initial=[0,1,2,3].map(s=>deck.slice(27*s,27*s+27));
      r.exposed=ids[0];
      play(r,m);
      texts.add(roundTrip(r,0,true));
    }
    assert.equal(texts.size,declarations.length);
  }
});

test('private history fields never change the code, but each action source survives',()=>{
  const r=play(G.deal(null,rng(52))).record;
  r.actions.slice(0,10).forEach((a,i)=>{
    a.actor=['','human','basic','standard','advanced','danks','auto-basic','auto-standard',
      'auto-advanced','auto-danks'][i];
  });
  r.created=8640000000000000;
  const text=roundTrip(r);
  r.id='private-local-game';
  r.parent={id:'private-parent',at:5};
  r.revision=3302;
  r.ended=817263;
  r.marks=[0,4];
  r.quizzes=[{...G.question(G.restore(r,3),0),step:3,guess:0,ts:121,ms:750}];
  for (const a of r.actions) a.ms=666;
  assert.equal(roundTrip(r),text);
});

test('reject invalid focus, incomplete or forged source records, corrupt, truncated or oversized text',()=>{
  const r=play(G.deal(null,rng(15))).record, text=G.encodeReplay(r);
  const firstGuest=r.actions.findIndex(a=>a.seat!==0);
  for (const [at,focus] of [[-1,false],[2.5,false],[r.actions.length+1,false],
                           [firstGuest,true],[r.actions.length,true],[1,1]]) {
    assert.throws(()=>G.encodeReplay(r,at,focus),/分享码/);
  }
  r.actions[firstGuest].actor='human';
  assert.throws(()=>G.encodeReplay(r,firstGuest,true),/本人手动/);
  const mine=r.actions.findIndex(a=>a.seat===0);
  r.actions[mine].actor='auto-danks';
  assert.throws(()=>G.encodeReplay(r,mine,true),/本人手动/);
  assert.throws(()=>G.encodeReplay(G.deal()),/已经结束/);
  assert.throws(()=>G.encodeReplay({...r,result:null}),/已经结束/);
  assert.throws(()=>G.encodeReplay({...r,result:{...r.result,gain:0}}),/牌谱无效/);
  const change=text[50]==='A'?'B':'A';
  for (const bad of [null,[],42,'','GD1-',text.replace('GD1-','GD2-'),text+'=',
    text.slice(0,-4),text+'AAAA',text.slice(0,50)+change+text.slice(51),text+' '.repeat(5000),
    'GD1-'+'Q'.repeat(1500)]) {
    assert.throws(()=>G.decodeReplay(bad),/分享码/);
  }
});

// Simulate a client with a bad encoder that still calculated its checksum.
function altered(text,fn) {
  const data=Buffer.from(text.slice(4),'base64url');
  fn(data);
  let sum=-1;
  for (const b of data.subarray(0,-4)) {
    sum^=b;
    for (let i=0;i<8;i++) sum=(sum>>>1)^((sum&1)?0xedb88320:0);
  }
  data.writeUInt32BE((~sum)>>>0,data.length-4);
  return 'GD1-'+data.toString('base64url');
}

test('an otherwise well-formed code must pass both cursor checks and final record validation',()=>{
  const r=play(G.deal(null,rng(182))).record, text=G.encodeReplay(r);
  const validate=G.validateRecord;
  let calls=0;
  try {
    G.validateRecord=input=>{ calls++;return validate(input); };
    const {record}=G.decodeReplay(text);
    assert.equal(calls,1);
    assert.deepEqual(record.result,r.result);
  } finally { G.validateRecord=validate; }
  const alter=fn=>altered(text,fn);
  const other=r.actions.findIndex(a=>a.seat!==0);
  assert.throws(()=>G.decodeReplay(alter(d=>d.writeUInt16BE(other*2+1,10))),/本人手动/);
  assert.throws(()=>G.decodeReplay(alter(d=>d.writeUInt16BE(5000,10))),/定位步数/);
  assert.throws(()=>G.decodeReplay(alter(d=>{d[20]=d[21]})),/分享码/);
  assert.throws(()=>G.decodeReplay(alter(d=>{d[128]=0})),/第 1 步不合法/);
  assert.throws(()=>G.decodeReplay(alter(d=>{d[14]=7})),/牌谱无效|分享码/);
});
