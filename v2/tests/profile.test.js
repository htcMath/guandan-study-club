'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
for(const file of ['cards','table','player'])require('../../'+file);
for(const file of ['structure','public-clues','profile'])require('../'+file);
const G=globalThis.GD;

function game(hands,first){
  return G.begin({id:'example',level:11,levels:[11,2],initial:hands,exposed:first,
    last:[],returns:[],actions:[],quizzes:[]});
}
function play(g,cards,actor=g.turn===0?'human':'standard',type){
  const m=cards?G.classify(cards,g.level).find(x=>(!type||x.type===type)&&G.beats(x,g.target,g.level)):null;
  if(cards)assert.ok(m);
  G.step(g,m,100,actor);
}
// Finish the fixture with automated moves which must never add opportunities.
function finish(g){
  while(!g.result){
    const choices=G.moves(g.hands[g.turn],g.level,g.target);
    G.step(g,choices[0]||null,100,g.turn?'standard':'auto-standard');
  }
  return g.record;
}
const rows=r=>Object.fromEntries(Object.values(G.profileGame(r).metrics).flat().map(m=>[m.key,m]));
const count=(item,n,d)=>assert.deepEqual([item.n,item.d],[n,d],item.key);

test('newest completed original games include drills and exclude imports, observers, other seats and duplicate IDs',()=>{
  const base={result:{},actions:[{seat:0,actor:'human'}]};
  const earlier={...base,id:'a',created:30,ended:40};
  const later={...base,id:'b',created:20,ended:50,drill:{}};
  const exclude=[{parent:{}},{_room:{observer:true}},{demo:true},{imported:true},{source:'import'},
    {result:null},{actions:[{seat:0,actor:'auto-danks'},{seat:1,actor:'human'}]}];
  const list=[earlier,later,{...later,ended:25},null,
    ...exclude.map((row,i)=>({...base,id:'skip'+i,ended:70,...row}))];
  assert.deepEqual(G.profileDeals(list),[later,earlier]);
  assert.equal(list[0],earlier);
});

test('manual costly follow counts the actual next leader and ignores autoplay, unplayable hands and forced moves',()=>{
  for(const regain of [true,false]){
    const g=game([[0,1,2,3,4],[12,8],[5,6],[13,14]],13);
    play(g,[13]);
    play(g,[2]); // Hand was entirely a straight flush.
    play(g,regain?null:[12]);
    play(g,null);play(g,null);
    if(!regain)play(g,null);
    const r=finish(g),m=rows(r);
    count(m.followCost,1,1);
    count(m.splitLead,regain?1:0,1);
    assert.equal(m.splitLead.examples[0].at,1);
    assert.match(m.splitLead.examples[0].why,/多走 4 手/);
    count(m.leadCost,0,0);
    count(m.answerBomb,0,1);
    count(m.finishNow,0,1);
    count(m.oneGroup,0,1);
    count(m.openingCost,0,0);
  }
});

test('bomb gains possession, teammate direct catch, and passing over a partner are distinct events',()=>{
  const g=game([[0,13,26,39,1,10],[18,19],[7,6],[14,15]],14);
  play(g,[14]);play(g,[0,13,26,39]);
  play(g,null);play(g,null);play(g,null);
  play(g,[1]);play(g,null);play(g,[6]);play(g,null);
  play(g,null); // Can overtake partner, choose to pass.
  const m=rows(finish(g));
  count(m.answerBomb,1,1);
  count(m.bombLead,1,1);
  count(m.feedMate,1,1);
  count(m.takeFromMate,0,1);
  count(m.oneGroup,1,2);
  assert.equal(m.feedMate.examples[0].at,5);
});

test('wildcard replacement compares identical bombs and does not invent a following trick at game end',()=>{
  const g=game([[0,13,26,39,22],[5],[7],[12]],0);
  play(g,[0,13,26,22],'human','bomb');
  const r=finish(g),m=rows(r);
  count(m.wildAlternative,1,1);
  assert.match(m.wildAlternative.examples[0].why,/天然|也可出/);
  const last=game([[0,13,26,39],[5],[7],[12]],7);
  play(last,[7]);play(last,null);
  play(last,[0,13,26,39]);
  const end=rows(finish(last));
  count(end.finishNow,1,1);
  count(end.bombLead,0,0);
  count(end.feedMate,0,0);
});

test('quiz statistics use submitted answers only and preserve the exact pre-answer timeline position',()=>{
  const g=game([[0,1,2],[5],[7],[12]],0);
  play(g,[0]);
  const r=finish(g);
  r.quizzes=[
    {...G.question(G.begin(r),0),step:0,guess:2},
    {...G.question(G.begin(r),2),step:0}, // no submission
    {...G.question(g,6),step:r.actions.length,guess:0},
    {...G.question(g,7),step:r.actions.length,guess:0},
    {...G.flushQuestion(g),step:r.actions.length,guess:1}
  ];
  const saved=structuredClone(r),first=G.profileGame(r),m=rows(r);
  assert.equal(G.profileGame(r),first);
  assert.deepEqual(r,saved);
  count(m.quizCards,1,1);
  count(m.quizCount,0,1);
  count(m.quizBomb,0,1);
  count(m.quizFlush,1,1);
  assert.equal(m.quizCount.examples[0].at,r.actions.length);
  assert.equal(m.quizCards.examples[0].quiz,true);
  r.quizzes[0].guess=0;
  assert.notEqual(G.profileGame(r),first);
  count(rows(r).quizCards,0,1);
  assert.equal(Object.values(rows({...r,parent:{id:'other'}})).every(item=>item.d===0),true);
});

test('public deduction expires an exposed face if the other physical copy is played',()=>{
  for(const spent of [false,true]){
    const r=G.deal(null,()=>.9999);
    r.level=11;r.levels=[11,2];r.exposed=101; // ♦10, seat 3
    [r.initial[1][20],r.initial[3][2]]=[r.initial[3][2],r.initial[1][20]]; // other ♦10 to seat 3
    assert.ok(r.initial[3].includes(47));
    const g=G.begin(r);
    play(g,spent?[47]:[93]);
    play(g,[12]);
    play(g,null);play(g,null);play(g,null);
    play(g,[0]);
    const m=rows(finish(g));
    count(m.knownSingle,spent?0:1,1);
    count(m.openingCost,Number(G.reviewStructure(r).played[0].cost>0),1);
    count(m.topSingle,0,2);
    if(!spent)assert.match(m.knownSingle.examples[0].why,/上家.*♦10/);
  }
});

test('all six dimensions have stable, bounded counters and examples only from manual decisions',()=>{
  let seed=231;
  const random=()=>((seed=seed*16807%2147483647)/2147483647);
  for(let n=0;n<5;n++){
    const r=G.deal(null,random),g=G.begin(r);
    while(!g.result)G.step(g,G.choose(G.view(g),'standard'),300,g.turn===0?(random()>.2?'human':'auto-standard'):'standard');
    const {id,metrics}=G.profileGame(r);
    assert.equal(id,r.id);
    assert.deepEqual(Object.keys(metrics),['shape','memory','reading','tempo','team','ending']);
    const keys=new Set();
    for(const items of Object.values(metrics)){
      assert.ok(items.length>=2&&items.length<=4);
      for(const m of items){
        assert.ok(!keys.has(m.key)&&m.label&&m.note);
        keys.add(m.key);
        assert.ok(Number.isInteger(m.n)&&Number.isInteger(m.d)&&m.n>=0&&m.n<=m.d);
        for(const e of m.examples){
          assert.ok(e.why);
          const a=r.actions[e.at],v=G.view(G.restore(r,e.at));
          assert.equal(a.actor,'human');
          assert.equal(a.seat,0);
          assert.ok(G.moves(v.hand,v.level,v.target).length+Number(!!v.target)>1);
        }
      }
    }
  }
});
