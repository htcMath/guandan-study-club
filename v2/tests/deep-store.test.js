'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {randomUUID}=require('node:crypto');
const {openDeepStore}=require('../deep-store');
require('../../drill');
require('../../player');
const G=globalThis.GD;

function fixture(t,room=false){
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'gd-deep-'));
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  let seed=3241;
  const rng=()=>((seed=seed*16807%2147483647)/2147483647);
  const record=G.drill({level:6,tribute:'single',role:'give'},rng);
  const first=G.begin(record);
  for(const {to} of first.pending)
    record.returns.push({to,card:G.returnOptions(first.hands[to],6)[0]});
  const game=G.begin(record);
  while(!game.result)G.step(game,G.choose(G.view(game),'standard'),12,'auto-standard');
  if(room){
    record.id=randomUUID();
    record._room={code:'012345',roster:['甲','乙','丙','丁'],observer:true};
  }
  const id=record.id,file=path.join(dir,id+'.json');
  fs.writeFileSync(file,JSON.stringify(record));
  const deep=path.join(dir,'deep',id+'.json');
  const step=record.actions.findIndex(a=>a.seat===0)+1;
  const single={id,seat:0,kind:'single',step,comment:'留下 ♥6。',source:'Codex'};
  return {dir,record,file,id,deep,single,store:openDeepStore(dir)};
}

test('single, independent assessment and whole review survive restart separately',t=>{
  const {store,dir,id,file,deep,single}=fixture(t);
  const original=fs.readFileSync(file,'utf8');
  const legacy=path.join(dir,'reviews',id+'.json');
  fs.mkdirSync(path.dirname(legacy));
  fs.writeFileSync(legacy,'{"summary":"旧讲评"}');
  assert.deepEqual(store.list(),{});
  const blind={text:'先出 ♣7。',source:'Codex · 独立',service:'Codex'};
  const first=store.save({...single,blind});
  assert.equal(first.whole,null);
  assert.deepEqual(first.singles[0].blind,blind);
  assert.ok(Number.isSafeInteger(first.singles[0].at));
  const whole={id,seat:0,kind:'whole',summary:'重视牌权。',source:'自选 API · gpt-5.4',
    steps:[{step:single.step,comment:'整副简评'},{step:0,comment:'进贡'}]};
  const second=store.save(whole);
  assert.deepEqual(second.singles,first.singles);
  assert.deepEqual(second.whole.steps,whole.steps.slice().reverse());
  const third=store.save({...single,comment:'对照实战再看。'});
  assert.equal(third.singles.length,1);
  assert.equal(third.singles[0].comment,'对照实战再看。');
  assert.deepEqual(third.singles[0].blind,blind);
  assert.deepEqual(third.whole,second.whole);
  third.singles[0].comment='改动返回值';
  const next=store.save({...whole,summary:'新总评。'});
  assert.equal(next.singles[0].comment,'对照实战再看。');
  assert.equal(next.whole.summary,'新总评。');
  assert.deepEqual(openDeepStore(dir).list(),{[id]:{0:next}});
  assert.equal(fs.readFileSync(file,'utf8'),original);
  assert.equal(fs.readFileSync(legacy,'utf8'),'{"summary":"旧讲评"}');
  assert.equal(fs.statSync(deep).mode&0o077,0);
});

test('Codex, OpenAI and custom reviews stay independent on the same step and seat',t=>{
  const {store,dir,id,record,single}=fixture(t,true);
  const usage={input_tokens:123,output_tokens:0};
  const channels=[
    ['codex','Codex','Codex'],
    ['api','OpenAI','OpenAI API · gpt-5.4'],
    ['custom','API','自选 API · model-v3']
  ];
  const expected={};
  for(const [channel,service,source] of channels){
    const blind={text:service+' 盲评',source,service,usage};
    const first=store.save({...single,channel,source,comment:blind.text,blind,usage});
    const group=channel==='codex'?first:first[channel];
    assert.deepEqual(group.singles[0].blind,blind);
    assert.deepEqual(group.singles[0].usage,usage);
    assert.equal(group.whole,null);
    const summary=service+' 总评',steps=[{step:single.step,comment:service+' 简评'}];
    store.save({id,seat:0,channel,kind:'whole',source,summary,steps,
      usage:{input_tokens:null,output_tokens:729}});
    const after=store.save({...single,channel,source,comment:service+' 对照'});
    const saved=channel==='codex'?after:after[channel];
    assert.equal(saved.whole.summary,summary);
    assert.deepEqual(saved.whole.steps,steps);
    assert.deepEqual(saved.whole.usage,{input_tokens:null,output_tokens:729});
    assert.equal(saved.singles.length,1);
    assert.deepEqual(saved.singles[0].blind,blind);
    assert.equal(saved.singles[0].comment,service+' 对照');
    assert.ok(!Object.hasOwn(saved.singles[0],'usage'));
    if(channel==='codex')Object.assign(expected,saved);
    else expected[channel]=saved;
    assert.deepEqual(after,expected);
  }
  const other=store.save({...single,channel:'api',seat:1,
    step:record.actions.findIndex(a=>a.seat===1)+1,comment:'另一席位'});
  assert.deepEqual(Object.keys(other).sort(),['api','singles','whole']);
  assert.deepEqual(other.singles,[]);
  assert.equal(other.whole,null);
  assert.equal(other.api.singles[0].comment,'另一席位');
  assert.deepEqual(openDeepStore(dir).list(),{[id]:{0:expected,1:other}});
});

test('legacy labels stay at the root and new API entries do not inherit earlier blind advice',t=>{
  const {store,dir,id,single}=fixture(t);
  const source='自选 API · gpt-5.4';
  const legacy=store.save({...single,source,blind:{source,service:'API',text:'历史盲评'}});
  assert.deepEqual(Object.keys(legacy).sort(),['singles','whole']);
  const added=store.save({...single,channel:'api',comment:'新渠道',source});
  assert.equal(added.api.singles[0].blind,undefined);
  assert.deepEqual(added.singles,legacy.singles);
  const updated=store.save({...single,comment:'旧渠道后续'});
  assert.deepEqual(updated.api,added.api);
  assert.deepEqual(updated.singles[0].blind,legacy.singles[0].blind);
  assert.deepEqual(openDeepStore(dir).list(),{[id]:{0:updated}});
});

test('reject unknown channels and invalid token counts, drop unrecognized usage metadata',t=>{
  const {store,single,deep}=fixture(t);
  const usage={input_tokens:0,output_tokens:Number.MAX_SAFE_INTEGER};
  const result=store.save({...single,channel:'api',usage:{...usage,key:'unused-secret'}});
  assert.deepEqual(result.api.singles[0].usage,usage);
  const before=fs.readFileSync(deep,'utf8');
  assert.ok(!before.includes('unused-secret'));
  for(const channel of ['other','__proto__','constructor',null,1,{}])
    assert.throws(()=>store.save({...single,channel}),/渠道/);
  for(const invalid of [-1,2.5,Number.MAX_SAFE_INTEGER+1,NaN,Infinity,'23',true,{},undefined]){
    assert.throws(()=>store.save({...single,channel:'api',usage:{...usage,input_tokens:invalid}}),/用量/);
    assert.throws(()=>store.save({...single,channel:'custom',kind:'whole',summary:'整副',
      usage:{...usage,output_tokens:invalid}}),/用量/);
  }
  assert.throws(()=>store.save({...single,usage:'another-secret'}),/用量/);
  assert.equal(fs.readFileSync(deep,'utf8'),before);
});

test('global actions, passes and exchanges belong to their canonical seats, including room records',t=>{
  const {store,record,id,single}=fixture(t,true);
  const picked={};
  for(const seat of [0,1,2,3]){
    const step=record.actions.findIndex(a=>a.seat===seat&&!a.move)+1;
    assert.ok(step>0);
    const change={...single,seat,step,comment:'第 '+seat+' 席'};
    picked[seat]=store.save(change);
    assert.throws(()=>store.save({...change,seat:(seat+1)%4}),/座位/);
    const opening={...change,step:0};
    if(seat===0||seat===record.last[0]){
      picked[seat]=store.save(opening);
      assert.deepEqual(picked[seat].singles.map(s=>s.step),[0,step]);
    }else assert.throws(()=>store.save(opening),/座位/);
  }
  assert.deepEqual(store.list(),{[id]:picked});
  assert.throws(()=>store.save({...single,id:id+'-view2'}));
  assert.throws(()=>store.save({...single,kind:'whole',steps:[
    {step:record.actions.findIndex(a=>a.seat===1)+1,comment:'错位'}]}));
  assert.deepEqual(store.list(),{[id]:picked});
});

test('only display fields persist, never provider settings or raw credentials',t=>{
  const {store,deep,single}=fixture(t);
  const secret={url:'https://example.invalid/v1',key:'test-secret',request:'unsent-prompt'};
  const blind={text:'保留这一对。',source:'自选 API · model-v3',service:'API'};
  store.save({...single,...secret,blind:{...blind,...secret}});
  store.save({...single,kind:'whole',steps:[{step:single.step,comment:'可以过牌',...secret}]});
  const bytes=fs.readFileSync(deep,'utf8');
  for(const value of Object.values(secret))assert.ok(!bytes.includes(value));
  for(const value of [
    {source:'<img onerror=alert(1)>'},{source:secret.url},{source:'sk-syntheticfake'},
    {blind:{...blind,service:secret.url}},{blind:{...blind,service:'unknown'}},
    {blind:{...blind,text:''}},{comment:'Bearer test-secret'}
  ])assert.throws(()=>store.save({...single,...value}));
  assert.equal(fs.readFileSync(deep,'utf8'),bytes);
});

test('reject malformed and incomplete games, invalid IDs, seats, steps, text and duplicates',t=>{
  const {dir,store,record,file,single}=fixture(t);
  assert.throws(()=>openDeepStore('relative'));
  for(const change of [
    {id:'../bad'}, {id:'missing-123'}, {seat:'0'}, {seat:4}, {seat:-1}, {seat:0.5},
    {step:-1}, {step:1.5}, {step:record.actions.length+1}, {step:String(single.step)},
    {kind:'other'}, {kind:'whole',summary:'',steps:[]}, {comment:'  '}, {comment:'\u0000'},
    {comment:'\udfff'}, {comment:'字'.repeat(24001)}, {kind:'whole',summary:'字'.repeat(24001)},
    {kind:'whole',steps:[{step:0,comment:'字'.repeat(4001)}]},
    {kind:'whole',steps:[{step:0,comment:'甲'},{step:0,comment:'乙'}]}
  ])assert.throws(()=>store.save({...single,...change}));
  for(const change of [{id:'mismatch'}, {result:null}, {actions:record.actions.slice(0,-1)}]){
    fs.writeFileSync(file,JSON.stringify({...record,...change}));
    assert.throws(()=>store.save(single));
  }
  assert.deepEqual(store.list(),{});
  assert.equal(fs.existsSync(path.join(dir,'deep')),false);
});

test('deletion hides the sidecar before cleanup and cannot be undone by a stale client',t=>{
  const {store,dir,id,file,deep,single}=fixture(t);
  store.save(single);
  const original=fs.readFileSync(deep);
  assert.equal(store.remove(id),false);
  const bin=path.join(dir,'.trash',id);
  fs.mkdirSync(bin,{recursive:true});
  fs.renameSync(file,path.join(bin,id+'.json'));
  assert.deepEqual(store.list(),{});
  assert.throws(()=>store.save(single));
  assert.equal(store.remove(id),true);
  assert.equal(store.remove(id),false);
  assert.equal(fs.existsSync(deep),false);
  assert.deepEqual(fs.readFileSync(path.join(bin,'deep',id+'.json')),original);
  fs.copyFileSync(path.join(bin,id+'.json'),file);
  fs.writeFileSync(deep,original);
  assert.deepEqual(openDeepStore(dir).list(),{});
  assert.throws(()=>store.save(single));
  assert.throws(()=>store.remove('../outside'));
});

test('a failed rename keeps the last good version and cleans up temporary files',t=>{
  const {store,dir,id,deep,single}=fixture(t);
  const saved=store.save(single);
  const rename=fs.renameSync;
  t.mock.method(fs,'renameSync',(from,to)=>{
    if(to===deep)throw Error('mock write failure');
    return rename(from,to);
  });
  assert.throws(()=>store.save({...single,comment:'未写入'}),/mock write failure/);
  assert.deepEqual(store.list(),{[id]:{0:saved}});
  assert.deepEqual(fs.readdirSync(path.join(dir,'deep')),[id+'.json']);
});

test('corrupt or linked files cannot leak through list or be overwritten',t=>{
  const {store,dir,file,deep,single}=fixture(t);
  store.save(single);
  const original=fs.readFileSync(deep);
  fs.writeFileSync(deep,'{');
  assert.deepEqual(store.list(),{});
  assert.throws(()=>store.save(single));
  assert.equal(fs.readFileSync(deep,'utf8'),'{');
  fs.unlinkSync(deep);
  fs.symlinkSync(file,deep);
  assert.deepEqual(store.list(),{});
  assert.throws(()=>store.save(single));
  fs.unlinkSync(deep);
  fs.writeFileSync(deep,original);
  fs.renameSync(file,file+'.backup');
  fs.symlinkSync(file+'.backup',file);
  assert.deepEqual(store.list(),{});
  assert.throws(()=>store.save(single));
  fs.unlinkSync(file);
  fs.renameSync(file+'.backup',file);
  fs.renameSync(path.join(dir,'deep'),path.join(dir,'hidden'));
  fs.symlinkSync(path.join(dir,'hidden'),path.join(dir,'deep'));
  assert.throws(()=>store.save(single));
});
