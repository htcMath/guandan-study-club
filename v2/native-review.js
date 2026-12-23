'use strict';
const {createInterface}=require('node:readline');
const {review,MODELS}=require('./openai-review');

// The launcher's only channel for secrets is the inherited anonymous pipe.
// Accept replies only for one outstanding operation. Never log pipe data.
function nativePipe(input=process.stdin,output=process.stdout){
  const lines=createInterface({input,terminal:false,crlfDelay:Infinity});
  let waiting=null,closed=false;
  function resolve(text){
    const callback=waiting;
    waiting=null;
    callback?.(text);
  }
  lines.on('line',line=>resolve(line.length<=510?line:''));
  lines.once('close',()=>{closed=true;resolve('')});
  return function request(op){
    if(!['HAS','EDIT','READ'].includes(op)||waiting||closed)throw Error('本机钥匙串暂不可用');
    return new Promise(done=>{
      waiting=done;
      output.write('GD:'+op+'\n');
    });
  };
}

function desktopReview(request,send=review){
  let busy=false;
  return async data=>{
    if(busy)return {error:'已有 API 讲评或密钥操作进行中，请稍后再试。'};
    busy=true;
    try{
      if(data?.action==='status')return {saved:await request('HAS')==='YES'};
      if(data?.confirmed!==true)return {error:'请先确认本次操作。'};
      if(data.action==='edit')return {changed:await request('EDIT')==='OK'};
      const {prompt,model,whole}=data;
      if(data.action!=='review'||!MODELS.includes(model)||typeof whole!=='boolean'||
          typeof prompt!=='string'||!prompt.trim()||prompt.length>24000)
        return {error:'请检查讲评模型和提问内容，问题不能超过 24000 字。'};
      const key=await request('READ');
      if(!/^sk-[A-Za-z0-9_-]{16,500}$/.test(key||''))return {error:'尚未读取到密钥。请点「API 设置」保存密钥或允许访问钥匙串。本次未发送。'};
      return await send({prompt,model,whole,key});
    }catch{return {error:'API 讲评未完成，请检查本机服务。未自动重试。'}}
    finally{busy=false}
  };
}
module.exports={desktopReview,nativePipe};
