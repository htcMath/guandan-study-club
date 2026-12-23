'use strict';
// Desktop-only sidecars. Canonical IDs and seats always refer to the
// original record on disk, even when the UI is replaying a rotated view.
const fs=require('node:fs');
const path=require('node:path');
const {randomUUID}=require('node:crypto');
require('../cards');
require('../table');
require('../share');

const maxBytes=8_000_000;
// The original top-level pair remains the Codex/legacy channel. Never
// infer the channel from an old display label or a provider model name.
const extraChannels=['api','custom'];
const stat=file=>fs.lstatSync(file,{throwIfNoEntry:false});
const validID=id=>typeof id==='string'&&/^[a-z0-9-]{6,48}$/.test(id);
const object=x=>x&&typeof x==='object'&&!Array.isArray(x);
function check(ok,message='讲评格式无效'){
  if(!ok)throw Error(message);
}
function folder(dir,create=false){
  const entry=stat(dir);
  if(entry)check(entry.isDirectory(),'讲评目录无效');
  else if(create)fs.mkdirSync(dir,{mode:0o700});
  return !!entry||create;
}
function read(file,limit){
  check(stat(file)?.isFile(),'讲评或牌谱文件无效');
  const fd=fs.openSync(file,fs.constants.O_RDONLY|fs.constants.O_NOFOLLOW);
  try{
    const info=fs.fstatSync(fd);
    check(info.isFile()&&info.size<=limit,'讲评或牌谱文件无效');
    return JSON.parse(fs.readFileSync(fd,'utf8'));
  }finally{fs.closeSync(fd)}
}

// Construct fresh objects for both input and disk data. Never copy a
// provider configuration, request, private session, or unknown property.
function text(value,max,empty=false){
  check(typeof value==='string'&&value.length<=max&&(empty||value.trim())&&
    !/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f\ud800-\udfff]/u.test(value),'讲评内容无效或过长');
  check(!/(?:https?:\/\/|\bsk-[a-z0-9_-]{6,}|\bbearer\s+\S+|\bapi[_-]?key\s*[:=])/i.test(value),
    '请勿在讲评中保存服务地址或密钥');
  return value;
}
function source(value){
  check(/^[\p{L}\p{N} ._·:/()+\-（）]+$/u.test(text(value,128))&&!value.includes('://'),
    '讲评来源无效');
  return value;
}
function withUsage(item,usage){
  if(usage==null)return item;
  check(object(usage),'讲评用量无效');
  const {input_tokens,output_tokens}=usage;
  check([input_tokens,output_tokens].every(n=>n===null||(Number.isSafeInteger(n)&&n>=0)),
    '讲评用量无效');
  item.usage={input_tokens,output_tokens};
  return item;
}
function normalize(record,seat){
  check(Number.isInteger(seat)&&seat>=0&&seat<=3,'讲评座位无效');
  function entry(x,max){
    const step=x?.step;
    check(Number.isInteger(step)&&step>=0&&(step===0?
      record.exchanges.some(p=>p.from===seat||p.to===seat):
      record.actions[step-1]?.seat===seat),'此步不属于该座位');
    return {step,comment:text(x.comment,max)};
  }
  function metadata(x){
    check(Number.isSafeInteger(x.at)&&x.at>=0&&x.at<=8640000000000000,'讲评时间无效');
    return withUsage({source:source(x.source),at:x.at},x.usage);
  }
  function unique(items,parse){
    check(Array.isArray(items)&&items.length<=record.actions.length+1);
    const values=Array.from(items,parse).sort((a,b)=>a.step-b.step);
    check(values.every((x,i)=>!i||x.step!==values[i-1].step),'讲评步数重复');
    return values;
  }
  function single(x){
    const item={...entry(x,24000),...metadata(x)};
    if(x.blind!=null){
      const b=x.blind;
      check(object(b)&&['Codex','API','OpenAI'].includes(b.service),'盲评服务无效');
      item.blind=withUsage({text:text(b.text,24000),source:source(b.source),service:b.service},b.usage);
    }
    return item;
  }
  function whole(x){
    check(object(x));
    const summary=text(x.summary??'',24000,true);
    const steps=unique(x.steps??[],row=>entry(row,4000));
    check(summary.trim()||steps.length,'整副讲评为空');
    return {summary,steps,...metadata(x)};
  }
  function channelData(x){
    check(object(x));
    return {whole:x.whole===null?null:whole(x.whole),singles:unique(x.singles,single)};
  }
  return {single,whole,seatData(x){
    const result=channelData(x);
    for(const channel of extraChannels){
      if(Object.hasOwn(x,channel))result[channel]=channelData(x[channel]);
    }
    return result;
  }};
}

function openDeepStore(dir){
  check(typeof dir==='string'&&path.isAbsolute(dir),'牌谱目录必须是绝对路径');
  dir=path.normalize(dir);
  const deep=path.join(dir,'deep'),trash=path.join(dir,'.trash');
  const file=(id,base=dir)=>path.join(base,id+'.json');
  function deleted(id){
    const bin=path.join(trash,id);
    return folder(trash)&&folder(bin)&&!!stat(file(id,bin));
  }
  function load(id){
    check(validID(id),'牌谱编号无效');
    check(folder(dir)&&!deleted(id),'牌谱不存在或已删除');
    const info=stat(file(id));
    check(info?.isFile(),'找不到对应牌谱');
    const {_room,...raw}=read(file(id),2_000_000);
    check(raw.id===id&&raw.result,'请先完成并保存这副牌');
    // Replay the authoritative record; a client-provided result or seat
    // number is insufficient to establish a legal decision at this step.
    const record=globalThis.GD.validateRecord(raw);
    check(record.result,'牌谱尚未结算');
    const seats={};
    if(folder(deep)&&stat(file(id,deep))){
      const saved=read(file(id,deep),maxBytes);
      check(saved?.id===id&&object(saved.seats),'讲评与牌谱不匹配');
      for(const [s,data] of Object.entries(saved.seats)){
        check(/^[0-3]$/.test(s));
        seats[s]=normalize(record,Number(s)).seatData(data);
      }
    }
    return {record,seats,info};
  }
  function list(){
    const result={};
    if(!folder(dir)||!folder(deep))return result;
    for(const name of fs.readdirSync(deep)){
      if(!name.endsWith('.json'))continue;
      const id=name.slice(0,-5);
      if(!validID(id))continue;
      try{result[id]=load(id).seats}
      catch{/* Keep corrupt or orphaned files out of the read API. */}
    }
    return result;
  }
  function save(data){
    check(object(data)&&['whole','single'].includes(data.kind));
    const {id,seat,kind,channel='codex'}=data;
    check(channel==='codex'||extraChannels.includes(channel),'讲评渠道无效');
    const {record,seats,info}=load(id);
    const parse=normalize(record,seat);
    const current=seats[seat]??={whole:null,singles:[]};
    const target=channel==='codex'?current:(current[channel]??={whole:null,singles:[]});
    const item=parse[kind]({...data,at:Date.now()});
    if(kind==='whole')target.whole=item;
    else{
      const old=target.singles.find(x=>x.step===item.step);
      if(old?.blind&&!item.blind)item.blind=old.blind;
      target.singles=target.singles.filter(x=>x.step!==item.step).concat(item)
        .sort((a,b)=>a.step-b.step);
    }
    const content=JSON.stringify({id,seats});
    check(Buffer.byteLength(content)<=maxBytes,'本副讲评过长');
    folder(deep,true);
    const temp=path.join(deep,'.'+randomUUID()+'.tmp');
    const fd=fs.openSync(temp,'wx',0o600);
    try{
      try{fs.writeFileSync(fd,content);fs.fsyncSync(fd)}
      finally{fs.closeSync(fd)}
      // The desktop core may concurrently move the main record to trash.
      const now=stat(file(id));
      check(now?.isFile()&&now.ino===info.ino&&now.ctimeMs===info.ctimeMs&&!deleted(id),
        '牌谱已删除或更新，请刷新');
      fs.renameSync(temp,file(id,deep));
    }finally{fs.rmSync(temp,{force:true})}
    return current;
  }
  function remove(id){
    check(validID(id),'牌谱编号无效');
    if(!folder(dir)||!deleted(id)||!folder(deep))return false;
    const src=file(id,deep),entry=stat(src);
    if(!entry)return false;
    check(entry.isFile(),'讲评文件无效');
    const target=path.join(trash,id,'deep');
    folder(target,true);
    const dst=file(id,target);
    check(!stat(dst),'回收目录已有同名讲评');
    fs.renameSync(src,dst);
    return true;
  }
  return {list,save,remove};
}

module.exports={openDeepStore};
