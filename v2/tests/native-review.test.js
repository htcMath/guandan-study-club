'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const {PassThrough} = require('node:stream');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {nativePipe, desktopReview} = require('../native-review');
const {MODELS, review} = require('../openai-review');

const fakeKey = 'sk-' + 'synthetic_'.repeat(3);
const question = {action:'review', confirmed:true, prompt:'先领哪一手？', model:MODELS[0], whole:false};

test('the native channel accepts only serial commands, discards unsolicited lines and handles EOF', async t => {
  const input = new PassThrough(), output = new PassThrough();
  t.after(() => { input.destroy(); output.destroy(); });
  const request = nativePipe(input, output);
  let sent = '';
  output.on('data', chunk => { sent += chunk; });
  input.write('STALE\n');
  assert.throws(() => request('HAS\nGD:READ'));
  assert.throws(() => request('DELETE'));
  const has = request('HAS');
  assert.throws(() => request('READ'));
  input.write('YE');
  input.write('S\nEXTRA\n');
  assert.equal(await has, 'YES');
  const edit = request('EDIT');
  input.write('CANCEL\n');
  assert.equal(await edit, 'CANCEL');
  const read = request('READ');
  input.write(fakeKey + '\n');
  assert.equal(await read, fakeKey);
  const oversized = request('READ');
  input.write('x'.repeat(511) + '\n');
  assert.equal(await oversized, '');
  const last = request('HAS');
  input.end();
  assert.equal(await last, '');
  assert.throws(() => request('READ'));
  assert.equal(sent, 'GD:HAS\nGD:EDIT\nGD:READ\nGD:READ\nGD:HAS\n');
});

test('status checks existence only, editing and review require explicit confirmation', async () => {
  const calls = [], replies = ['NO', 'CANCEL', 'OK', 'YES'];
  let sent = 0;
  const ask = desktopReview(op => { calls.push(op); return replies.shift(); }, () => { sent++; });
  assert.deepEqual(await ask({action:'status'}), {saved:false});
  for (const action of ['edit','review']) {
    for (const confirmed of [undefined, false, 1, 'true'])
      assert.match((await ask({...question, action, confirmed})).error, /确认/);
  }
  assert.deepEqual(await ask({action:'edit',confirmed:true}), {changed:false});
  assert.deepEqual(await ask({action:'edit',confirmed:true}), {changed:true});
  assert.deepEqual(await ask({action:'status'}), {saved:true});
  for (const bad of [{action:'read'}, {model:'unknown'}, {whole:1}, {prompt:null},
    {prompt:'  '}, {prompt:'题'.repeat(24001)}]) {
    assert.ok((await ask({...question, ...bad})).error);
  }
  assert.deepEqual(calls, ['HAS','EDIT','EDIT','HAS']);
  assert.equal(sent, 0);
});

test('only the native key reaches the injected sender and failures do not echo it or retry', async () => {
  const keys = ['', 'NO', 'bad', fakeKey+'\nextra', 'sk-'+'x'.repeat(501), fakeKey, fakeKey];
  const sent = [], calls = [];
  const ask = desktopReview(op => {
    calls.push(op);
    if (!keys.length) throw Error(fakeKey);
    return keys.shift();
  }, data => {
    sent.push(data);
    if (sent.length === 1) throw Error(fakeKey);
    return {answer:'保留炸弹。'};
  });
  for (let i=0; i<5; i++) assert.match((await ask(question)).error, /密钥/);
  assert.equal(sent.length, 0);
  const first = await ask(question);
  assert.ok(first.error && !JSON.stringify(first).includes(fakeKey));
  assert.equal(sent.length, 1);
  const answer = await ask({...question, key:'ignored', whole:true, url:'ignored'});
  assert.deepEqual(answer, {answer:'保留炸弹。'});
  assert.deepEqual(sent[1], {key:fakeKey, whole:true, model:question.model, prompt:question.prompt});
  const failed = await ask(question);
  assert.ok(failed.error && !JSON.stringify(failed).includes(fakeKey));
  assert.deepEqual(calls, Array(8).fill('READ'));
  assert.equal(sent.length, 2);
});

test('a simulated upstream echo is suppressed even in an otherwise successful message', async () => {
  // Exercise the real parser, with a local response in place of fetch.
  const ask = desktopReview(() => fakeKey, data => review(data, async () => Response.json({
    status:'completed', output:[{type:'message', role:'assistant', content:[{type:'output_text', text:fakeKey}]}]
  })));
  const reply = await ask(question);
  assert.ok(reply.error && !JSON.stringify(reply).includes(fakeKey));
});

test('one lock covers the entire edit, key lookup and pending billable request', async () => {
  const edit = Promise.withResolvers(), read = Promise.withResolvers(), send = Promise.withResolvers();
  const started = Promise.withResolvers();
  const calls = [];
  const ask = desktopReview(op => {
    calls.push(op);
    return op === 'EDIT' ? edit.promise : op === 'READ' ? read.promise : 'YES';
  }, () => { calls.push('send'); started.resolve(); return send.promise; });
  const busy = async () => {
    for (const action of ['status', 'edit', 'review'])
      assert.match((await ask({...question, action})).error, /进行中/);
  };
  const saving = ask({action:'edit', confirmed:true});
  await busy();
  edit.resolve('OK');
  assert.deepEqual(await saving, {changed:true});
  const first = ask(question);
  await busy();
  read.resolve(fakeKey);
  await started.promise;
  await busy();
  send.resolve({answer:'完成'});
  assert.deepEqual(await first, {answer:'完成'});
  assert.deepEqual(await ask({action:'status'}), {saved:true});
  assert.deepEqual(calls, ['EDIT','READ','send','HAS']);
});

// Explicit opt-in for environments that allow binding local TCP sockets.
// GD_TEST_NATIVE_HTTP=1 node --test v2/tests/native-review.test.js
test('only the host listener exposes native reviews and private annotations',
  {skip:process.env.GD_TEST_NATIVE_HTTP !== '1'}, async t => {
    const {launch} = require('../server');
    const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'gd-native-test-'));
    t.after(() => fs.rmSync(profile, {recursive:true, force:true}));
    const session = 'test-session', calls = [];
    const model = {
      enabled:false, ready:Promise.resolve(true), stop(){},
      async desktop(op, method) {
        assert.deepEqual([op,method], ['status','GET']);
        return {status:200, data:{session}};
      }
    };
    const openai = async data => { calls.push(data); return {saved:true}; };
    const seek=[];
    const deepseek=async (body,authorization)=>{seek.push([body,authorization]);return {answer:'合成回答'}};
    const app = await launch({profile, port:0, model, openai, deepseek,
      interfaces:() => [{name:'test',address:'127.0.0.1'}]});
    t.after(() => app.close());
    const host = new URL(app.url).origin;
    async function http(origin, op, expected, data, headers={}) {
      assert.equal(new URL(origin).hostname, '127.0.0.1');
      const reply = await fetch(origin+'/api/'+op, {
        method:data ? 'POST' : 'GET', redirect:'error', signal:AbortSignal.timeout(5000),
        headers:{Origin:origin,'Content-Type':'application/json',...headers},
        body:JSON.stringify(data)
      });
      assert.equal(reply.status, expected, op);
      return reply.json();
    }
    const auth = {'X-Table-Session':session};
    assert.equal((await http(host,'status',200)).apiReview, true);
    const player = {'X-Player':'a'.repeat(48)};
    const shared = await http(host,'v2',200,{type:'sharing',data:{address:'127.0.0.1'}},player);
    const guest = new URL(shared.invite.link).origin;
    assert.notEqual(guest, host);
    const guestAuth = {...player, 'X-Invite':shared.invite.link.split('#join=')[1], ...auth};
    assert.equal((await http(guest,'v2',200,{type:'status'},guestAuth)).host, false);
    for (const op of ['openai','deep-reviews','deepseek']) {
      await http(host,op,403,question);
      await http(host,op,403,question,{'X-Table-Session':'wrong'});
      await http(host,op,403,question,{...auth, Origin:guest});
      await http(host,op,403,question,{...auth, 'Content-Type':'text/plain'});
      await http(guest,op,404,question,guestAuth);
      await http(guest,op,404,undefined,guestAuth);
    }
    assert.deepEqual(seek, []);
    assert.deepEqual(await http(host,'deepseek',200,question,{...auth,Authorization:'Bearer test-only'}),{answer:'合成回答'});
    assert.deepEqual(seek, [[question,'Bearer test-only']]);
    await http(guest,'status',404,undefined,guestAuth);
    await http(host,'openai',403);
    assert.deepEqual(calls, []);
    assert.deepEqual(await http(host,'openai',200,{action:'status'},auth), {saved:true});
    assert.deepEqual(calls, [{action:'status'}]);

    // A local synthetic game, using only singles and passes. No bot or model.
    const G = globalThis.GD, record = G.deal(null, () => 0.4);
    const game = G.begin(record);
    while (!game.result) {
      const single = G.classify([game.hands[game.turn][0]], game.level)[0];
      G.step(game, game.target ? null : single, 1, 'human');
    }
    const dir = path.join(profile,'Library','Application Support','GuandanStudyClub','records');
    fs.mkdirSync(dir,{recursive:true});
    fs.writeFileSync(path.join(dir,record.id+'.json'),JSON.stringify(record));
    const data = {kind:'whole', channel:'api', seat:0, id:record.id, source:'OpenAI',
      summary:'合成总评', steps:[]};
    assert.deepEqual(await http(host,'deep-reviews',200,data,auth), {ok:true});
    const saved = await http(host,'deep-reviews',200);
    assert.equal(saved[record.id][0].api.whole.summary, data.summary);
    await http(guest,'deep-reviews',404,{...data,summary:'改动'},guestAuth);
    await http(guest,'deep-reviews',404,undefined,guestAuth);
    assert.deepEqual(await http(host,'deep-reviews',200),saved);
  });
