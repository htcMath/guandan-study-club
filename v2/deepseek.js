'use strict';
// This adapter accepts neither a base URL nor arbitrary request options. It
// receives a single, user-approved request on the host-only loopback server.
require('../provider');
const {deepSeekURL,chatBody,exposesCredential}=globalThis.GD;
const failure='DeepSeek 未返回有效的讲评，未自动重试。';
const maxBytes=2*1024*1024;
async function readReply(response){
  if(!response.body)return null;
  const chunks=[];
  let length=0;
  for await(const chunk of response.body){
    length+=chunk.byteLength;
    if(length>maxBytes)return null;
    chunks.push(chunk);
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}
function reviewService(fetchImpl=globalThis.fetch){
  let busy=false;
  return async function review(input,authorization){
    if(busy)return {error:'上一次 DeepSeek 讲评仍在进行，请稍后重试。'};
    const key=typeof authorization==='string'&&/^Bearer ([!-~]{1,512})$/.exec(authorization)?.[1];
    if(!key)return {error:'DeepSeek 需要本次输入的 API 密钥。'};
    const {prompt,model,whole,confirmed}=input||{};
    if(confirmed!==true||typeof whole!=='boolean'||typeof prompt!=='string'||!prompt.trim()||
       prompt.length>24000||typeof model!=='string'||!/^[a-zA-Z0-9_.-]{1,128}$/.test(model)||
       Object.keys(input).some(k=>!['prompt','model','whole','confirmed'].includes(k))||
       exposesCredential(prompt,key)||exposesCredential(model,key))
      return {error:'请确认 DeepSeek 模型名称和提问内容有效，提问中不能包含密钥。'};
    const signal=AbortSignal.timeout(whole?285000:120000);
    busy=true;
    try{
      const response=await fetchImpl(deepSeekURL,{
        method:'POST',headers:{Authorization:authorization,'Content-Type':'application/json'},
        signal,redirect:'error',credentials:'omit',
        body:JSON.stringify(chatBody({url:deepSeekURL,model},prompt,whole))
      });
      if(!response.ok){
        try{await response.body?.cancel()}catch{}
        if(response.status===401||response.status===403)return {error:'请检查 DeepSeek API 密钥和模型权限。'};
        if(response.status===402)return {error:'DeepSeek 余额不足，请检查账户。'};
        if(response.status===429)return {error:'DeepSeek 暂时限制请求，请稍后再试。'};
        if(response.status===400||response.status===422)return {error:'DeepSeek 未接受请求，请检查模型名称及内容。'};
        return {error:failure};
      }
      const data=await readReply(response),choice=data?.choices?.[0];
      if(choice?.finish_reason==='length')return {error:'DeepSeek 回复被截断。请缩短提问，未自动重试。'};
      const answer=choice?.message?.content;
      // Suppress diagnostics, reasoning_content, IDs and all unknown fields.
      if(data?.error||typeof answer!=='string'||!answer.trim()||exposesCredential(answer,key))return {error:failure};
      return {answer:answer.trim()};
    }catch{
      return {error:signal.aborted?'等待 DeepSeek 超时，未自动重试。':'未能获取 DeepSeek 讲评，请检查网络，未自动重试。'};
    }finally{busy=false}
  };
}
module.exports={reviewService};
