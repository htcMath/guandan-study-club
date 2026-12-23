'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {MODELS, review} = require('../openai-review');

const key = 'sk-' + 'offline_fake_'.repeat(2);
const secret = 'PRIVATE RESPONSE ' + key;
const prompt = '打 6，现有四个 J，该如何保留逢人配？';
const message = (text, extra) => ({
  type: 'message', role: 'assistant', status: 'completed',
  content: [{type: 'output_text', text}], ...extra
});
const completed = (...output) => ({
  status: 'completed', model: secret, output,
  usage: {input_tokens: 45, output_tokens: 127, details: secret}
});
function failed(result, expected = /[\u4e00-\u9fff]/) {
  assert.deepEqual(Object.keys(result), ['error']);
  assert.match(result.error, expected);
  assert.ok(!result.error.includes(key) && !result.error.includes('PRIVATE RESPONSE'));
}

// Always inject a stub, including for input validation and transport failures.
async function request(opts, reply, status = 200) {
  const calls = [];
  const result = await review({key, prompt, ...opts}, async (url, options) => {
    calls.push({url, ...options});
    if (reply instanceof Error) throw reply;
    if (reply instanceof Response) return reply;
    return typeof reply === 'string' ? new Response(reply, {status}) : Response.json(reply, {status});
  });
  assert.equal(calls.length, 1);
  return {result, call: calls[0], body: JSON.parse(calls[0].body)};
}

test('单手只向固定地址发一次请求，只返回最终讲评和可信用量', async t => {
  const signal = new AbortController().signal;
  const timeout = t.mock.method(AbortSignal, 'timeout', () => signal);
  const {result, call, body} = await request({}, completed(
    {type: 'reasoning', summary: secret}, {type: 'function_call', arguments: secret},
    message(secret, {phase: 'commentary'}), message(secret, {role: 'user'}),
    message('  先看搭档。 '), message('  再看手牌。', {phase: 'final_answer'})
  ));
  assert.deepEqual(result, {answer: '先看搭档。\n\n再看手牌。', model: 'gpt-6.3-astra',
    usage: {input_tokens: 45, output_tokens: 127}});
  assert.deepEqual(timeout.mock.calls[0].arguments, [260000]);
  assert.equal(call.signal, signal);
  assert.equal(call.url, 'https://api.openai.com/v1/responses');
  assert.equal(call.method, 'POST');
  assert.equal(call.redirect, 'error');
  assert.equal(call.credentials, 'omit');
  assert.equal(call.referrerPolicy, 'no-referrer');
  assert.deepEqual(call.headers, {'Content-Type': 'application/json', Authorization: 'Bearer ' + key});
  assert.ok(!call.body.includes(key));
  assert.equal(body.input, prompt);
  assert.equal(body.model, result.model);
  assert.equal(body.store, false);
  assert.deepEqual(body.tools, []);
  assert.equal(body.reasoning.effort, 'medium');
  assert.equal(body.max_output_tokens, 5500);
  assert.equal(body.text, undefined);
});

test('备用模型沿用 low，缺失或异常用量不从上游原样传回', async () => {
  assert.deepEqual(MODELS, ['gpt-6.3-astra', 'gpt-5.4-mini', 'gpt-5.4']);
  for (const model of MODELS.slice(1)) {
    const reply = completed(message('可以过牌。'));
    reply.usage = {input_tokens: secret, output_tokens: -1};
    const {result, body} = await request({model}, reply);
    assert.deepEqual(result, {answer: '可以过牌。', model, usage: {input_tokens: null, output_tokens: null}});
    assert.equal(body.reasoning.effort, 'low');
    assert.equal(body.model, model);
  }
});

test('整副所有内置模型都使用高推理，留足完整讲评和返回错误的时间', async t => {
  const timeout = t.mock.method(AbortSignal, 'timeout', () => new AbortController().signal);
  for (const model of MODELS) {
    const {body, result} = await request({model, whole: true}, completed(
      {type: 'reasoning', summary: secret}, message('{"summary":"先看顺子。","steps":[]}')));
    assert.equal(body.model, model);
    assert.deepEqual(body.reasoning, {effort: 'high'});
    assert.equal(body.max_output_tokens, 28000);
    assert.deepEqual(timeout.mock.calls.at(-1).arguments, [285000]);
    assert.equal(body.store, false);
    assert.deepEqual(body.tools, []);
    assert.equal(result.answer, '{"summary":"先看顺子。","steps":[]}');
  }
});

test('整副被截断或超时时不自动重发，不返回残缺报告', async () => {
  const data = completed(message('{"summary":"部分讲评","steps":[]}'));
  data.status = 'incomplete';
  data.incomplete_details = {reason: 'max_output_tokens'};
  failed((await request({whole: true}, data)).result, /未生成完整/);
  failed((await request({whole: true}, new DOMException(secret, 'TimeoutError'))).result, /未自动重试/);
});

test('整副使用严格 schema，接受第 0 步和可继续补齐的讲评', async () => {
  const data = {summary: '保留牌权。', steps: [{step: 0, comment: '还小牌。'}, {step: 8, comment: '可过。'}]};
  const {result, body} = await request({whole: true}, completed(message(JSON.stringify(data))));
  assert.deepEqual(JSON.parse(result.answer), data);
  assert.deepEqual(body.text.format, {
    type: 'json_schema', name: 'guandan_review', strict: true,
    schema: {type: 'object', required: ['summary', 'steps'], additionalProperties: false,
      properties: {summary: {type: 'string'}, steps: {type: 'array', items: {
        type: 'object', required: ['step', 'comment'], additionalProperties: false,
        properties: {step: {type: 'integer'}, comment: {type: 'string'}}
      }}}}
  });
  const partial = {summary: '回顾关键轮。', steps: []};
  assert.deepEqual(JSON.parse((await request({whole: true},
    completed(message(JSON.stringify(partial))))).result.answer), partial);
});

test('整副拒绝畸形结构、额外字段和经 JSON 转义的密钥', async () => {
  for (const answer of ['不是 JSON', '{}', '{"summary":"","steps":[]}',
    '{"summary":"总评","steps":[],"extra":1}',
    '{"summary":"总评","steps":[{"step":"1","comment":"可过。"}]}',
    '{"summary":"总评","steps":[{"step":1,"comment":"可过。","extra":1}]}',
    JSON.stringify({summary: key, steps: []}).replace('sk-', '\\u0073k-')]) {
    failed((await request({whole: true}, completed(message(answer)))).result);
  }
});

test('输入不合法时完全不联网', async () => {
  let calls = 0;
  for (const opts of [{model: 'other'}, {model: []}, {key: ''}, {key: null}, {key: 'bad-' + key},
    {key: 'sk-'+'a'.repeat(15)}, {key: 'sk-'+'a'.repeat(501)}, {key: key + '\r\nX: data'},
    {key: '含中文'}, {prompt: '  '}, {prompt: null}, {prompt: '\ud800'}, {prompt: secret}, {whole: 'yes'}])
    failed(await review({key, prompt, ...opts}, async () => { calls++; }));
  assert.equal(calls, 0);
});

test('按错误码区分余额、额度和限流，忽略原始消息，不重试', async () => {
  for (const [status, code, phrase] of [
    [401, 'invalid_api_key', /密钥/], [403, 'access_denied', /权限/],
    [429, 'insufficient_quota', /额度/], [429, 'credit_balance_exhausted', /余额不足/],
    [429, 'project_spend_limit_exceeded', /上限/], [429, 'slow_down', /频繁/],
    [503, 'overload', /暂时不可用/], [200, 'model_not_found', /模型/]
  ]) failed((await request({}, {error: {code, message: secret}}, status)).result, phrase);
  failed((await request({}, secret, 307)).result);
  failed((await request({}, secret, 429)).result, /频繁/);
  failed((await request({}, new TypeError(secret))).result, /网络/);
  failed((await request({}, new DOMException(secret, 'TimeoutError'))).result, /超时/);
});

test('不展示被截断、被拒绝或非法的响应', async () => {
  for (const reason of ['max_output_tokens', 'content_filter']) {
    const reply = {...completed(message(secret)), status: 'incomplete', incomplete_details: {reason}};
    failed((await request({}, reply)).result, reason === 'content_filter' ? /调整提问/ : /未生成完整/);
  }
  const refusal = message('', {content: [{type: 'refusal', refusal: secret}]});
  failed((await request({}, completed(message('部分回答'), refusal))).result, /调整提问/);
  for (const reply of [secret, {}, [], completed(), completed(message(secret)),
    completed(message('  ')), completed(message('\ud800')), completed(message('\0')),
    completed(message('内容', {content: null})), completed(message('部分回答', {status: 'incomplete'})),
    completed(message('大'.repeat(400000))),
    new Response(Buffer.from(JSON.stringify(completed(message('!')))).map(c => c === 33 ? 255 : c))])
    failed((await request({}, reply)).result);
});
