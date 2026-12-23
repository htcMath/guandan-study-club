'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
require('../provider.js');
const {validateProvider,askProvider}=globalThis.GD;
const settings={url:'https://model.example.invalid/v1',model:'example-model',key:'mock-token-12345'};
const prompt='我手里的 ♥7 应该留到哪一步？';
const reply=content=>({ok:true,status:200,json:async()=>({choices:[{message:{content}}]})});
// Never let a missing test stub fall through to the network.
const original=globalThis.fetch;
globalThis.fetch=()=>assert.fail('test must provide a fetch stub');
test.after(()=>{globalThis.fetch=original;});

test('normalizes only v1 or its Chat Completions endpoint, leaving the input untouched',()=>{
  const input=Object.freeze({url:' https://Model.example.invalid:443/gateway/v1/ ',model:' model/name ',key:' token '});
  const clean=validateProvider(input);
  assert.notEqual(clean,input);
  assert.deepEqual(clean,{url:'https://model.example.invalid/gateway/v1/chat/completions',model:'model/name',key:'token'});
  assert.deepEqual(validateProvider(clean),clean);
  assert.equal(validateProvider({...clean,url:clean.url+'/'}).url,clean.url);
});

test('only explicit loopback services may use HTTP or omit a key',()=>{
  for (const host of ['localhost','LOCALHOST:11434','127.0.0.1:8000','[::1]:1234']) {
    for (const scheme of ['http','https']) {
      const input={url:scheme+'://'+host+'/v1',model:'本地模型'};
      assert.equal(validateProvider(input).key,'');
    }
  }
  for (const host of ['localhost.example.invalid','127.0.0.2','127.1','2130706433','0.0.0.0','[::2]']) {
    assert.throws(()=>validateProvider({...settings,url:'http://'+host+'/v1'}));
  }
  assert.throws(()=>validateProvider({...settings,key:' '}),/密钥/);
});

test('invalid URLs, credentials, parameters, fragments, models and headers are rejected locally',async t=>{
  const request=t.mock.method(globalThis,'fetch',async()=>reply('mock'));
  const addresses=[
    'file:///v1','https:///v1','/v1','https://service.example.invalid',
    'https://service.example.invalid/v2','https://service.example.invalid/v1/messages',
    'https://user@service.example.invalid/v1','https://user:secret@service.example.invalid/v1',
    'https://@service.example.invalid/v1','https://service.example.invalid/v1?',
    'https://service.example.invalid/v1?data=mock','https://service.example.invalid/v1#',
    'https://service.example.invalid/v1#part','https://service.example.invalid\\v1',
    'https://service.example.invalid/\nv1'
  ];
  for(const url of addresses) await assert.rejects(askProvider({...settings,url},prompt));
  for(const fields of [{model:''},{model:2},{key:1},{key:'a b'},{key:'ab\ncd'},{model:'a\rb'}])
    await assert.rejects(askProvider({...settings,...fields},prompt));
  await assert.rejects(askProvider(settings,'  '));
  assert.equal(request.mock.callCount(),0);
});

test('one isolated POST carries only the visible prompt and required request fields',async t=>{
  const request=t.mock.method(globalThis,'fetch',async()=>reply('  留给对家接风。\n再看看余牌。 \n'));
  const text=await askProvider({...settings,unrelated:'ignored'},prompt);
  assert.equal(text,'留给对家接风。\n再看看余牌。');
  assert.equal(request.mock.callCount(),1);
  const [url,options]=request.mock.calls[0].arguments;
  assert.equal(url,settings.url+'/chat/completions');
  assert.equal(options.method,'POST');
  assert.equal(options.credentials,'omit');
  assert.equal(options.redirect,'error');
  assert.equal(options.referrerPolicy,'no-referrer');
  assert.equal(options.cache,'no-store');
  assert.equal(options.mode,'cors');
  assert.ok(options.signal instanceof AbortSignal);
  assert.deepEqual(options.headers,{'Content-Type':'application/json',Authorization:'Bearer '+settings.key});
  assert.deepEqual(JSON.parse(options.body),{model:settings.model,messages:[{role:'user',content:prompt}],stream:false});
});

test('an anonymous local request has no authorization header and returns text parts only',async t=>{
  const request=t.mock.method(globalThis,'fetch',async()=>reply([
    {type:'text',text:'先过。'},{type:'ignored',text:'skip'},{type:'text',text:'\n等对家走。'}
  ]));
  const local={url:'http://localhost:11434/v1',model:'example'};
  assert.equal(await askProvider(local,prompt),'先过。\n等对家走。');
  assert.deepEqual(request.mock.calls[0].arguments[1].headers,{'Content-Type':'application/json'});
});

test('server errors, body errors, invalid and empty answers and echoed keys never expose upstream text',async t=>{
  const privateText='untrusted '+settings.key;
  const mock=t.mock.method(globalThis,'fetch',async()=>reply('mock'));
  const invalid=[
    ...[400,401,403,429,500].map(status=>async()=>({status,ok:false,statusText:privateText})),
    async()=>({ok:true,json:async()=>{throw Error(privateText);}}),
    async()=>({ok:true,json:async()=>({error:{message:privateText}})}),
    async()=>({ok:true,json:async()=>({choices:[]})}),
    ...[null,' ','\x00',[],{},privateText].map(x=>async()=>reply(x)),
  ];
  for(const response of invalid){
    mock.mock.mockImplementation(response);
    await assert.rejects(askProvider(settings,prompt),e=>/[\u4e00-\u9fa5]/.test(e.message) &&
      !e.message.includes(settings.key) && !e.message.includes('untrusted'));
  }
  mock.mock.mockImplementation(async()=>{throw Error(privateText);});
  await assert.rejects(askProvider(settings,prompt),e=>e.message.includes('CORS') && !e.message.includes(settings.key));
});

test('abort is respected both before dispatch and while waiting for a reply',async t=>{
  const request=t.mock.method(globalThis,'fetch',async()=>new Promise(()=>{}));
  const before=new AbortController();
  before.abort(settings.key);
  await assert.rejects(askProvider(settings,prompt,{signal:before.signal}),/已取消/);
  assert.equal(request.mock.callCount(),0);
  const during=new AbortController();
  const pending=askProvider(settings,prompt,{signal:during.signal});
  during.abort(settings.key);
  await assert.rejects(pending,e=>e.message.includes('已取消')&&!e.message.includes(settings.key));
  assert.equal(request.mock.calls[0].arguments[1].signal.aborted,true);
});

test('the deadline covers body reads and aborts the request without using a live timer',async t=>{
  let expire, duration;
  t.mock.method(globalThis,'setTimeout',(fn,ms)=>{expire=fn;duration=ms;return 1;});
  const cleanup=t.mock.method(globalThis,'clearTimeout',()=>{});
  const request=t.mock.method(globalThis,'fetch',async()=>({ok:true,json:()=>new Promise(()=>{})}));
  const pending=askProvider(settings,prompt);
  await Promise.resolve();
  assert.equal(duration,120000);
  expire();
  await assert.rejects(pending,/超时/);
  assert.equal(request.mock.calls[0].arguments[1].signal.aborted,true);
  assert.equal(cleanup.mock.callCount(),1);
});
