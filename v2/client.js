// A random, per-browser identity. Invitations are separate, revocable and
// carried in URL fragments so they are not logged in HTTP request targets.
(() => {
  'use strict';
  const get=k=>localStorage.getItem('gd2.'+k);
  const set=(k,v)=>localStorage.setItem('gd2.'+k,v);
  let id=get('player');
  if(!id){
    id=Array.from(crypto.getRandomValues(new Uint8Array(24)),x=>x.toString(16).padStart(2,'0')).join('');
    set('player',id);
  }
  const match=/^#join=([A-Za-z0-9_-]{27})(?:\.(\d{6}))?$/.exec(location.hash);
  if(match){set('invite',match[1]);history.replaceState(null,'',location.pathname)}
  async function call(type,data={},timeout=10000){
    const r=await fetch('/api/v2',{method:'POST',headers:{'Content-Type':'application/json','X-Player':id,
      'X-Invite':get('invite')||''},body:JSON.stringify({type,data}),signal:AbortSignal.timeout(timeout)});
    const result=await r.json();
    if(!r.ok)throw Error(result.error||'请刷新页面后重试');
    return result;
  }
  async function receive(packets){
    if(!packets?.length)return;
    const archive=JSON.parse(get('archive')||'[]'),ids=[];
    for(const {record,roster,code} of packets){
      if(JSON.stringify(record.id)===get('removedRoomRecord')){ids.push(record.id);continue}
      const clean=GD.validateRecord(record);
      clean.id=record.id;
      if(!archive.some(r=>r.id===clean.id))archive.unshift(clean);
      set('roster.'+clean.id,JSON.stringify(roster));
      if(code)set('code.'+clean.id,JSON.stringify(code));
      ids.push(clean.id);
    }
    set('archive',JSON.stringify(archive.sort((a,b)=>b.created-a.created).slice(0,100)));
    for(let i=0;i<ids.length;i+=12)await call('ack',{ids:ids.slice(i,i+12)});
  }
  const host=!!document.querySelector('meta[name="desktop"]');
  const modes=[['table','table','打牌','/solo'],['practice','star','练习','/solo#practice'],
    ['online','online','联机','/online'],['library','archive','复盘','/solo#library']];
  function header(section,tools,sub=''){
    const tabs=modes.map(([key,icon,text,href])=>{
      const attrs='class="tab'+(key===section?' on':'')+(key==='online'?' back-lobby':'')+'"'+
        (key===section?' aria-current="page"':'');
      const label=GD.icon(icon,18)+text;
      return section==='online'||key==='online'?`<a ${attrs} href="${href}">${label}</a>`:
        `<button type="button" ${attrs} data-action="nav-${key}">${label}</button>`;
    }).join('');
    return `<header class="app-header unified ${section==='online'?'in-lobby':''}">
      <div class="brand"><img src="/icon.svg" alt="">掼蛋研习社<small class="app-version">2.4.0</small></div>
      <nav class="main-modes" aria-label="主模式">${tabs}</nav>
      <div class="tools">${tools}</div>${sub}</header>`;
  }
  globalThis.GuandanLAN={call,host,header,status:()=>call('status',{},16000),model:call,receive,code:match?.[2]};
})();
