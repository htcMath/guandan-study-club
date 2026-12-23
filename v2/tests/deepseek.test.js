'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {reviewService}=require('../deepseek');
const G=globalThis.GD;
const key='synthetic_value_for_local_test',auth='Bearer '+key;
const input={confirmed:true,whole:true,prompt:'只输出 JSON 讲评。',model:'deepseek-flash'};
const settings={model:input.model,url:'https://api.deepseek.com',key};
const message=content=>Response.json({choices:[{message:{content,reasoning_content:'internal-only'}}]});

test('only official DeepSeek endpoints use the optional host adapter',async t=>{
  for(const path of ['','/','/v1','/v1/chat/completions','/chat/completions']){
    assert.equal(G.validateProvider({...settings,url:settings.url+path}).url,G.deepSeekURL);
  }
  assert.throws(()=>G.validateProvider({...settings,url:'https://api.deepseek.com.example.invalid/chat/completions'}));
  const request=t.mock.method(globalThis,'fetch',async url=>url==='/api/deepseek'?Response.json({answer:'合成回答'}):message('普通接口'));
  const opts={hostSession:'synthetic-session',whole:true};
  assert.equal(await G.askProvider(settings,input.prompt,opts),'合成回答');
  const [url,options]=request.mock.calls[0].arguments;
  assert.equal(url,'/api/deepseek');
  assert.equal(options.headers['X-Table-Session'],opts.hostSession);
  assert.equal(options.headers.Authorization,auth);
  assert.equal(options.redirect,'error');
  assert.deepEqual(JSON.parse(options.body),input);
  const custom={...settings,url:'https://example.invalid/v1'};
  assert.equal(await G.askProvider(custom,input.prompt,opts),'普通接口');
  const [actual,other]=request.mock.calls[1].arguments;
  assert.equal(actual,custom.url+'/chat/completions');
  assert.equal(other.headers['X-Table-Session'],undefined);
  assert.deepEqual(JSON.parse(other.body),{model:input.model,messages:[{role:'user',content:input.prompt}],stream:false});
  await assert.rejects(G.askProvider(settings,key,opts),/密钥/);
  assert.equal(request.mock.callCount(),2);
});
test('the desktop adapter sends only an explicitly confirmed payload to a fixed destination',async()=>{
  const calls=[];
  const remote=reviewService(async(url,opts)=>{calls.push([url,opts]);return message('只看内容')});
  for(const data of [{confirmed:false},{key},{url:'https://example.invalid/'},{prompt:key},{model:key},{whole:1},{prompt:'a'.repeat(24001)}]){
    assert.ok((await remote({...input,...data},auth)).error);
  }
  assert.ok((await remote(input,'')).error);
  assert.equal(calls.length,0);
  assert.deepEqual(await remote(input,auth),{answer:'只看内容'});
  assert.equal(calls[0][0],'https://api.deepseek.com/chat/completions');
  const opts=calls[0][1];
  assert.equal(opts.redirect,'error');assert.equal(opts.headers.Authorization,auth);
  assert.deepEqual(JSON.parse(opts.body),{model:'deepseek-flash',messages:[{role:'user',content:input.prompt}],stream:false,
    thinking:{type:'enabled'},reasoning_effort:'high',response_format:{type:'json_object'}});
  await remote({...input,model:'deepseek-v4-pro',whole:false},auth);
  assert.deepEqual(JSON.parse(calls[1][1].body),{model:'deepseek-v4-pro',messages:[{role:'user',content:input.prompt}],stream:false});
});
test('errors, echoed keys, encoded credentials, and empty answers are suppressed without retries',async()=>{
  for(const submit of [()=>{throw Error(key)},()=>message(key),()=>message(key.replace('s','\\u0073')),
    ()=>message(''),()=>Response.json({error:key}),()=>Response.json({error:key},{status:402}),
    ()=>new Response(key,{status:503}),()=>message('a'.repeat(2*1024*1024))]){
    let count=0;
    const remote=reviewService(async()=>{count++;return submit()});
    const data=await remote(input,auth);
    assert.ok(data.error);assert.ok(!JSON.stringify(data).includes(key));assert.equal(count,1);
  }
});
test('an outstanding request blocks a second billable operation',async()=>{
  let resolve;
  const remote=reviewService(()=>new Promise(done=>{resolve=done}));
  const first=remote(input,auth);
  assert.match((await remote(input,auth)).error,/仍在进行/);
  resolve(message('完成'));
  assert.equal((await first).answer,'完成');
});
