// Chat Completions adapters. The installed app can use its host-only fixed
// DeepSeek endpoint. Other providers are contacted directly by the browser.
(() => {
  'use strict';
  const G = globalThis.GD ||= {};
  const badURL = '请输入以 /v1 或 /v1/chat/completions 结尾的服务地址，不能包含登录信息、查询参数或片段。';
  const unreachable = '无法连接模型服务。请检查网络和服务地址。直接打开本地网页时，服务端还需允许浏览器跨域请求（CORS）。可换用支持跨域的服务，或复制局面手动提问。';
  const cancelled = '已取消本次提问。';
  const timeout = '等待模型回复超时，请稍后再试。';
  const invalid = '服务返回的内容不是有效的 Chat Completions 回复，请检查接口地址和模型名称。';
  const controls = /[\u0000-\u001f\u007f-\u009f]/;
  const deepSeekURL='https://api.deepseek.com/chat/completions';
  function exposesCredential(text,key){
    // Reports can contain JSON strings with escaped characters.
    const decoded=text.replace(/\\u([a-f0-9]{4})/gi,(_,n)=>String.fromCharCode(parseInt(n,16)));
    return !!(key&&(text.includes(key)||decoded.includes(key)))||/\bsk-[a-z0-9_-]{16,}|\bbearer\s+[!-~]{8,}/i.test(decoded);
  }
  function chatBody({url,model},prompt,whole){
    const body={model,messages:[{role:'user',content:prompt}],stream:false};
    if(url===deepSeekURL&&whole){
      body.thinking={type:'enabled'};
      body.reasoning_effort='high';
      if(/\bjson\b/i.test(prompt)||prompt.includes('JSON'))body.response_format={type:'json_object'};
    }
    return body;
  }
  function validateProvider(config) {
    const {url,model,key=''} = config || {};
    if (typeof url!=='string' || controls.test(url)) throw new Error(badURL);
    const source = url.trim();
    const authority = /^https?:\/\/([^/]+)/i.exec(source)?.[1];
    if (!authority || authority.includes('@') || /[\\?#\s]/.test(source)) throw new Error(badURL);
    let endpoint;
    try { endpoint = new URL(source); } catch { throw new Error(badURL); }
    if (!endpoint.hostname || endpoint.username || endpoint.password || endpoint.search || endpoint.hash)
      throw new Error(badURL);
    // Check the literal host too. The URL parser accepts shorthand and
    // decimal representations of IP addresses that aren't in our allowlist.
    const local = /^(localhost|127\.0\.0\.1|\[::1\])(?::\d+)?$/i.test(authority) &&
      ['localhost','127.0.0.1','[::1]'].includes(endpoint.hostname);
    if (!local && endpoint.protocol!=='https:')
      throw new Error('远程模型服务必须使用 HTTPS。仅本机 localhost、127.0.0.1 或 [::1] 可以使用 HTTP。');
    let path = endpoint.pathname.replace(/\/+$/,'');
    if(endpoint.origin==='https://api.deepseek.com'&&['','/chat/completions','/v1','/v1/chat/completions'].includes(path)){
      path='/chat/completions';
    }else{
      if (path.endsWith('/v1')) path += '/chat/completions';
      if (!path.endsWith('/v1/chat/completions')) throw new Error(badURL);
    }
    endpoint.pathname=path;
    if (typeof model!=='string' || !model.trim() || controls.test(model))
      throw new Error('请输入有效的模型名称。');
    if (typeof key!=='string' || controls.test(key) || !/^[!-~]*$/.test(key.trim()))
      throw new Error('密钥格式有误，请检查是否包含空格、换行或其他无效字符。');
    if (!local && !key.trim()) throw new Error('请为远程模型服务填写 API 密钥。');
    if(exposesCredential(model,key.trim())||exposesCredential(endpoint.href,key.trim()))throw new Error('请勿将密钥填入模型名称或服务地址。');
    return {url:endpoint.href,model:model.trim(),key:key.trim()};
  }

  function statusError(status) {
    if (status===401 || status===403) return '服务拒绝访问，请检查 API 密钥和模型权限。';
    if (status===429) return '请求过于频繁或可用额度不足，请检查服务额度，稍后再试。';
    if (status>=500) return '模型服务暂时不可用，请稍后再试。';
    return '模型服务未接受请求，请检查接口地址、模型名称和服务权限。';
  }

  async function askProvider(config,prompt,{signal,whole=false,hostSession=null}={}) {
    const {url,model,key}=validateProvider(config);
    if (typeof prompt!=='string' || !prompt.trim()) throw new Error('请先填写要发送的局面或问题。');
    if (signal?.aborted) throw new Error(cancelled);
    if (exposesCredential(prompt,key)) throw new Error('提问中可能含有密钥，已取消发送。');
    const viaHost=url===deepSeekURL&&!!hostSession;
    const destination=viaHost?'/api/deepseek':url;
    const controller=new AbortController();
    const headers={'Content-Type':'application/json'};
    if (key) headers.Authorization='Bearer '+key;
    if (viaHost) headers['X-Table-Session']=hostSession;
    const options={
      method:'POST', headers, signal:controller.signal,
      redirect:'error', credentials:'omit', referrerPolicy:'no-referrer', cache:'no-store', mode:'cors',
      body:JSON.stringify(viaHost?{confirmed:true,prompt,model,whole}:chatBody({url,model},prompt,whole))
    };
    let timer, stop;
    // Bound the entire operation, including the time spent reading a body.
    const interrupted=new Promise((_,reject)=>{
      stop=()=>{reject(new Error(cancelled));controller.abort();};
      timer=setTimeout(()=>{reject(new Error(timeout));controller.abort();},(whole?285000:120000)+(viaHost?15000:0));
      signal?.addEventListener('abort',stop,{once:true});
    });
    async function request() {
      let response, data;
      try { response=await fetch(destination,options); }
      catch { throw new Error(unreachable); }
      if (!response?.ok) throw new Error(statusError(response?.status));
      try { data=await response.json(); }
      catch { throw new Error(invalid); }
      if(viaHost){
        if(typeof data?.error==='string'&&!exposesCredential(data.error,key))throw new Error(data.error);
        if(typeof data?.answer!=='string')throw new Error(invalid);
        data={choices:[{message:{content:data.answer}}]};
      }
      if (data?.error || !Array.isArray(data?.choices)) throw new Error(invalid);
      if(data.choices[0]?.finish_reason==='length')throw new Error('回复超过模型的输出上限，内容已截断。请换用支持长回复的模型或逐手复盘。');
      const content=data.choices[0]?.message?.content;
      const answer=Array.isArray(content)
        ? content.filter(x=>x?.type==='text' && typeof x.text==='string').map(x=>x.text).join('')
        : content;
      if (typeof answer!=='string' || !answer.trim())
        throw new Error('模型没有返回可显示的文字，请检查模型名称或换一个模型重试。');
      const text=answer.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/g,'').trim();
      if (!text) throw new Error(invalid);
      if (exposesCredential(text,key)) throw new Error('回复可能包含密钥，已停止显示。请检查所用服务。');
      return text;
    }
    try { return await Promise.race([request(),interrupted]); }
    finally {
      clearTimeout(timer);
      signal?.removeEventListener('abort',stop);
    }
  }
  Object.assign(G,{validateProvider,askProvider,deepSeekURL,chatBody,exposesCredential});
})();
