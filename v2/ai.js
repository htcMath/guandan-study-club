'use strict';
// The standalone desktop core stays on loopback. The LAN server can only
// request card decisions. The desktop-only bridge reuses v1's local library.
const {spawn}=require('node:child_process');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
require('../cards');
require('../table');
require('./strategy');
// Preserve network choices and scores verbatim for the report. Use the
// same physical cards for both live play and the replay's coach suggestion.
function checkedDecision(view,raw){
  if(!raw?.move || raw.reason==='finish' || raw.reason==='forced')return raw;
  const G=globalThis.GD;
  const audit=G.reviewChoice(view,raw.move);
  if(!audit||!G.legal({turn:0,hands:[view.hand],target:view.target,level:view.level},audit.move))return raw;
  return {...raw,move:audit.apply?audit.move:raw.move,audit};
}
function startModel(profile=os.homedir()){
  let address='',child,home,enabled=false;
  function stop(){
    address='';
    if(child&&!child.killed)child.stdin.end();
  }
  const ready=new Promise(resolve=>{
    if(process.env.GD_NO_AI==='1')return resolve(false);
    const core=process.env.GD_CORE;
    home=fs.mkdtempSync(path.join(os.tmpdir(),'guandan-model-'));
    child=spawn(core||'python3',core?[]:['-B',path.resolve(__dirname,'../friends_core.py')],{
      cwd:home,env:{HOME:profile,PATH:process.env.PATH,LANG:'en_US.UTF-8',TMPDIR:home},
      stdio:['pipe','pipe','ignore']
    });
    child.stdin.on('error',()=>{});
    const timeout=setTimeout(()=>resolve(false),10000);
    child.once('error',()=>resolve(false));
    child.once('close',()=>{
      address='';clearTimeout(timeout);resolve(false);
      fs.rmSync(home,{recursive:true,force:true});
    });
    let data='';
    child.stdout.on('data',async chunk=>{
      if(address||data.length>128)return;
      data+=chunk;
      if(!data.includes('\n'))return;
      const url=data.split('\n')[0].trim();
      if(!/^http:\/\/127\.0\.0\.1:\d+\/$/.test(url))return resolve(false);
      try{
        const info=await (await fetch(url+'api/status',{signal:AbortSignal.timeout(5000)})).json();
        if(info.app==='guandan-local-v1')address=url;
        enabled=!!(info.model&&info.policy);
        clearTimeout(timeout);resolve(!!address);
      }catch{resolve(false)}
    });
  });
  let queued=0;
  async function request(op,view){
    if(!address||!['choose','policy'].includes(op)||queued>=12)throw Error('本机模型繁忙或暂不可用');
    if(!Array.isArray(view?.hand)||view.hand.length>27||!Array.isArray(view.history)||
       view.history.length>432||!Array.isArray(view.legal)||view.legal.length>2048)throw Error('无效局面');
    queued++;
    try{
      const r=await fetch(address+'api/'+op,{method:'POST',headers:{Origin:address.slice(0,-1),
        'Content-Type':'application/json'},body:JSON.stringify(view),signal:AbortSignal.timeout(30000)});
      if(r.ok)return checkedDecision(view,await r.json());
    }finally{queued--}
    throw Error('模型评估失败');
  }
  // Called only after server.js matches an explicit local route and method.
  async function desktop(op,method,session,body){
    await ready;
    if(!address)throw Error('本机服务暂不可用');
    const headers={Origin:address.slice(0,-1),'Content-Type':'application/json'};
    if(session)headers['X-Table-Session']=session;
    const response=await fetch(address+'api/'+op,{method,headers,body,redirect:'error',
      signal:AbortSignal.timeout(op==='ask'?300000:15000)});
    return {status:response.status,data:await response.json()};
  }
  return {stop,ready,request,desktop,get enabled(){return !!address&&enabled}};
}
module.exports={startModel,checkedDecision};
