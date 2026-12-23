'use strict';

const MODELS = Object.freeze(['gpt-6.3-astra', 'gpt-5.4-mini', 'gpt-5.4']);
const LIMIT = 1024 * 1024;
const INVALID = '未收到有效的 OpenAI 讲评。';
const REFUSED = '模型未能回答这个问题，请调整提问后再试。';
const TRUNCATED = '讲评未生成完整。请缩短附加问题后再试，未自动重试。';
const FORMAT = {
  type: 'json_schema', name: 'guandan_review', strict: true,
  schema: {
    type: 'object', additionalProperties: false, required: ['summary', 'steps'],
    properties: {
      summary: {type: 'string'},
      steps: {type: 'array', items: {
        type: 'object', additionalProperties: false, required: ['step', 'comment'],
        properties: {step: {type: 'integer'}, comment: {type: 'string'}}
      }}
    }
  }
};

// Upstream messages may contain credentials. Only use known codes and HTTP statuses.
function apiError(status, error) {
  const code = error?.code;
  if (code === 'credit_balance_exhausted') return 'OpenAI API 余额不足，请检查计费账户。';
  if (['organization_spend_limit_exceeded', 'project_spend_limit_exceeded',
       'api_key_spend_limit_exceeded', 'organization_usage_limit_exceeded',
       'billing_hard_limit_reached'].includes(code)) return 'OpenAI API 已达到用量或消费上限，请检查额度设置。';
  if (code === 'insufficient_quota' || error?.type === 'insufficient_quota')
    return 'OpenAI API 可用额度不足，请检查余额和用量上限。';
  if (status === 401 || code === 'invalid_api_key') return 'OpenAI API 密钥验证失败，请检查密钥。';
  if (status === 403 || status === 404 || code === 'model_not_found')
    return '此项目无法使用所选模型，请检查权限或切换模型。';
  if (code === 'context_length_exceeded' || code === 'max_output_tokens') return TRUNCATED;
  if (code === 'content_filter' || code === 'content_policy_violation') return REFUSED;
  if (status === 429 || code === 'rate_limit_exceeded') return 'OpenAI API 请求过于频繁，请稍后再试。';
  if (status >= 500) return 'OpenAI API 暂时不可用，请稍后再试。';
  return 'OpenAI API 未能完成讲评，请检查请求设置。';
}

// Bound the decoded response even if there is no Content-Length or the body is compressed.
async function readResponse(response) {
  if (!response.body) return null;
  const chunks = [];
  let bytes = 0;
  for await (const chunk of response.body) {
    bytes += chunk.byteLength;
    if (bytes > LIMIT) return null;
    chunks.push(chunk);
  }
  try {
    return JSON.parse(new TextDecoder('utf-8', {fatal: true}).decode(Buffer.concat(chunks)));
  } catch {
    return null;
  }
}

function validText(text) {
  return typeof text === 'string' && text.isWellFormed() &&
    !/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]|sk-[A-Za-z0-9_-]{16,}/.test(text);
}

// Check decoded strings too, since JSON escapes can conceal a credential.
// Leave the set of expected steps (including tribute at 0) to the report reader.
function validReport(answer) {
  let data;
  try { data = JSON.parse(answer); } catch { return false; }
  return validText(data?.summary) && Array.isArray(data.steps) && Object.keys(data).length === 2 &&
    (data.summary.trim() || data.steps.length) &&
    data.steps.every(item => Number.isSafeInteger(item?.step) && item.step >= 0 &&
      validText(item.comment) && item.comment.trim() && Object.keys(item).length === 2);
}

function parse(status, data, model, whole) {
  if (status !== 200 || data?.error != null) return {error: apiError(status, data?.error)};
  if (data?.status === 'incomplete')
    return {error: data.incomplete_details?.reason === 'content_filter' ? REFUSED : TRUNCATED};
  if (data?.status !== 'completed' || !Array.isArray(data.output)) return {error: INVALID};
  const paragraphs = [];
  for (const item of data.output) {
    if (item?.type !== 'message' || item.role !== 'assistant' || item.phase === 'commentary') continue;
    if (item.status !== undefined && item.status !== 'completed') return {error: TRUNCATED};
    if (!Array.isArray(item.content)) return {error: INVALID};
    for (const part of item.content) {
      if (part?.type === 'refusal') return {error: REFUSED};
      if (part?.type !== 'output_text') continue;
      if (!validText(part.text)) return {error: INVALID};
      if (part.text.trim()) paragraphs.push(part.text.trim());
    }
  }
  const answer = paragraphs.join('\n\n');
  if (!answer || (whole && !validReport(answer))) return {error: INVALID};
  const tokens = n => Number.isSafeInteger(n) && n >= 0 ? n : null;
  return {answer, model, usage: {
    input_tokens: tokens(data.usage?.input_tokens),
    output_tokens: tokens(data.usage?.output_tokens)
  }};
}

async function review(options, fetchImpl = globalThis.fetch) {
  const {prompt, key, model = MODELS[0], whole = false} = options ?? {};
  if (!MODELS.includes(model)) return {error: '请选择可用的 OpenAI 讲评模型。'};
  if (typeof key !== 'string' || !/^sk-[A-Za-z0-9_-]{16,500}$/.test(key))
    return {error: '请检查 OpenAI API 密钥是否完整且不含空格。'};
  if (typeof whole !== 'boolean' || !validText(prompt) || !prompt.trim())
    return {error: '请提供有效的牌局和问题，不要附带密钥。'};
  const body = {
    model, input: prompt, store: false, tools: [],
    instructions: whole ? '用简体中文按提问指定的编号和 JSON 格式讲评。能力分析使用维度编号，牌局复盘使用出牌步数。文字内容使用纯文本。' :
      '按提问要求用简体中文纯文本讲评。段落之间空一行，不使用 Markdown、表格或 HTML。',
    reasoning: {effort: whole ? 'high' : model === MODELS[0] ? 'medium' : 'low'},
    // The Responses API counts both reasoning and the complete JSON report.
    max_output_tokens: whole ? 28000 : 5500
  };
  if (whole) body.text = {format: FORMAT};
  // Leave time for a fixed error to reach the UI before its 310 s deadline.
  const signal = AbortSignal.timeout(whole ? 285_000 : 260_000);
  try {
    // One billable attempt, including when the reply times out or fails to parse.
    const response = await fetchImpl('https://api.openai.com/v1/responses', {
      method: 'POST', redirect: 'error', credentials: 'omit', referrerPolicy: 'no-referrer', signal,
      headers: {'Content-Type': 'application/json', Authorization: 'Bearer ' + key},
      body: JSON.stringify(body)
    });
    return parse(response.status, await readResponse(response), model, whole);
  } catch (err) {
    if (signal.aborted || err?.name === 'TimeoutError' || err?.name === 'AbortError')
      return {error: 'OpenAI API 请求超时，未自动重试。'};
    return {error: '无法连接 OpenAI API，请检查网络后再试。'};
  }
}

module.exports = {MODELS, review};
