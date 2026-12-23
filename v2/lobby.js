(() => {
'use strict';
const {icon,portrait,face}=GD, net=GuandanLAN;
const hall=document.getElementById('hall'),dialog=document.getElementById('options'),toast=document.getElementById('toast');
const $=s=>document.querySelector(s);
const esc=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const button=(act,txt,cls='soft',attrs='')=>`<button type="button" data-act="${act}" class="${cls}" ${attrs}>${txt}</button>`;
const labels=['我','下家','对家','上家'],places=['头游','二游','三游','末游'];
const levels={standard:'策略',advanced:'推演',basic:'入门',danks:'DanKS'};
let info,room,board,timer,epoch=0,offline=false,locked=false,parked=false,lastScreen='',saved='',saveError=false;
const nick=()=>localStorage.getItem('gd2.name')||'';
function message(s){
  toast.textContent=s;toast.classList.add('visible');clearTimeout(timer);
  timer=setTimeout(()=>toast.classList.remove('visible'),3200);
}
function modal(title,inside){
  dialog.innerHTML=`<div class="dialog-title"><h2>${title}</h2>${button('close',icon('close'),'plain','aria-label="关闭"')}</div>${inside}`;
  dialog.showModal();
}
const avatar=(s,bot)=>portrait((bot?[7,3,2,1]:[4,5,6,8])[s]);
function top(live=false){
  const status=info.host?(info.invite?'共享中':'仅本机'):'已连接';
  if(!live)return net.header('online',`<span class="network-state" id="network">${status}</span>`);
  return `<div class="hall-top"><div class="hall-brand"><img src="/icon.svg" alt=""><b>掼蛋研习社</b><small>2.4.0</small></div>
    ${live?`<span class="hall-code">房间 <b>${room.code}</b></span>`:''}
    <div class="hall-tools"><span class="network-state" id="network">${status}</span>
    ${live?button('park','暂离','plain'):`<a class="hall-link" href="/solo#library">${icon('archive',17)}牌谱库</a>`}</div></div>`;
}
function invitePanel(){
  if(!info.host)return `<section class="connect"><h2>${icon('check',20)} 已连接主机</h2>
    <p>一人建房，其他人输入房间号即可入座。电脑可只做主机，让四部手机一起玩。</p>
    <div class="hall-divider"></div><h3>本机牌谱</h3><p>同桌打完后，完整牌谱自动存入主机。手机可以回看自己参加的对局。个人练习只留在本设备。</p></section>`;
  if(info.invite){
    const {link,qr}=info.invite;
    const d=qr.map((row,y)=>Array.from(row,(c,x)=>c==='1'?`M${x} ${y}h1v1h-1Z`:'').join('')).join('');
    return `<section class="connect open"><h2>扫码${room?.phase==='waiting'?'加入本桌':info.waiting?'加入 '+info.waiting.code:'进入大厅'}</h2>
      <p>${room?.phase==='waiting'?'手机与这台 Mac 连接同一 Wi-Fi':info.waiting?info.waiting.count+' 人已入座 · 其他手机扫码即可加入':'电脑可以不入座。第一部手机扫码建房后，其余手机再扫这里。'}</p>
      <svg class="invite-qr" viewBox="-4 -4 ${qr.length+8} ${qr.length+8}" shape-rendering="crispEdges" role="img" aria-label="联机邀请二维码"><path fill="#11372e" d="${d}"/></svg>
      <div class="invite-tools">${button('copy','复制邀请链接','soft')}${button('stop','关闭共享','plain stop-share')}</div>
      <small>仅发给信任的牌友 · 使用期间保持 Mac 唤醒</small></section>`;
  }
  const addr=info.interfaces;
  return `<section class="connect"><div class="wifi-mark">${icon('table',30)}</div><h2>邀请身边的朋友</h2>
    <p>同一 Wi-Fi 下扫码即可加入。也可以让朋友在手机上建房，电脑只负责运行 AI 和保存牌谱。</p>
    ${addr.length>1?`<select id="address" aria-label="共享网卡">${addr.map(a=>`<option value="${a.address}">${esc(a.name)} · ${a.address}</option>`).join('')}</select>`:''}
    ${addr.length?button('enable','开启局域网共享','green main'):button('refresh','重新检测网络','soft main')}
    <small>${addr.length?'仅在可信的家庭网络使用 · 不共享 Codex':'未检测到局域网地址，请连接 Wi-Fi'}</small></section>`;
}
function shortcuts(){
  const n=JSON.parse(localStorage.getItem('gd2.archive')||'[]').length;
  return `<div class="shortcuts">
    <a href="/solo" id="solo">${icon('star',24)}<div><b>独立训练</b><small>个人牌桌、专项练习与记牌自测</small></div>${icon('right')}</a>
    <a href="/solo#library" id="archive">${icon('archive',24)}<div><b>牌谱库</b><small>${info.host?'已保存 '+info.archived+' 副联机牌谱':'本设备 '+n+' 副牌谱'} · 可切换四家视角</small></div>${icon('right')}</a></div>`;
}
function welcome(){
  return `<section class="shared-table welcome-hall">${GD.landscape()}
    <div class="hall-animals">${[4,2,1].map(i=>portrait(i)).join('')}</div>
    <h1>${room?'牌局进行中':'一起打掼蛋'}</h1>
    <p>${room?'房间 '+room.code+' · 暂离时由 AI 托管':'两人自动组队，空座由 AI 补齐'}</p>
    <div class="hall-buttons">${room?button('resume','返回牌桌','gold'):
       button('create','创建房间 '+icon('arrow'),'gold')+button('join','加入房间','glass')}</div>
    <small>${info.model?'DanKS 本机模型':'本地策略 AI'}　·　每副结束自动保存牌谱</small></section>`;
}
function waiting(){
  const {people,owner,code,me}=room;
  const slots=people.map((p,s)=>{
    const label=labels[(s+4-me)%4];
    return `<div class="lobby-slot ${s===me?'is-me':''}">
      <div>${avatar(s,p.bot)}<div><strong>${esc(p.name)}</strong>
      <small>${label}${p.bot?' · 可入座':p.owner?' · 房主':!p.online?' · 离线':' · 已入座'}</small></div></div>
      ${p.bot?button('seat-'+s,'坐这里','glass slim'):!p.online&&owner?button('remove-'+s,'移除','glass slim'):''}</div>`;
  });
  return `<section class="shared-table waiting-hall">${GD.landscape()}
    <div class="hall-title"><h2>房间 <span>${code}</span></h2>${button('leave','离开房间','glass slim')}</div>
    <p>打 ${face(room.level)}　·　${levels[room.strength]} 陪练　·　${people.filter(p=>!p.bot).length} 人入座</p>
    <div class="lobby-slots">${[0,2,1,3].map(s=>slots[s]).join('')}</div>
    <small>第一排和第二排各为一队。点「坐这里」可以换座。</small>
    ${owner?button('start','开始对局 '+icon('arrow'),'gold'):'<b class="ready-label">等待房主开局…</b>'}
    </section>`;
}
function ended(){
  const {view,people,me,packet}=room,result=view.result;
  const mine=result.team===me%2;
  const rank=result.finish.map((s,i)=>`<div class="podium">${avatar(s,people[s].bot)}<b>${places[i]}</b>
    <span>${esc(people[s].name)}${s===me?'（我）':''}</span></div>`).join('');
  const deleted=localStorage.getItem('gd2.removedRoomRecord')===JSON.stringify(packet.record.id);
  const savedOk=!deleted&&!saveError&&saved===packet.record.id;
  return `<section class="shared-table ended-hall">${GD.landscape()}<small>第 ${view.number} 副 · 打 ${face(view.level)}</small>
    <h1>${mine?'我方':'对方'}${result.win?'过 A':('升 '+result.gain+' 级')}</h1>
    <div class="podiums">${rank}</div>
    <p>${room.archiveError?'主机存档失败，请下载牌谱备份。':savedOk?'已存入电脑牌谱库，可从任意一家的视角复盘。':deleted?'本机牌谱已删除，本页仍可下载备份。':'自动存档未完成，请先下载牌谱备份。'}</p>
    <div class="hall-buttons">${savedOk?`<a class="gold" id="review-game" href="/solo#review/${packet.record.id}">从我的视角复盘</a>`:button('download','下载牌谱','gold')}
    ${room.archiveError&&savedOk?button('download','下载牌谱','glass'):''}${button('next',people[me].ready?'等待牌友':'准备下一副','glass',people[me].ready&&people.every(p=>p.bot||p.online)?'disabled':'')}</div>
    ${button('leave','离开房间','plain hall-leave')}</section>`;
}
function draw(){
  const live=room?.phase==='playing'&&!parked;
  const phase=live?'live':room?.phase==='waiting'?'waiting':room?.phase==='ended'?'ended':'hall';
  if(!live&&board){board.destroy();board=null}
  const signature=JSON.stringify([phase,room?.code,room?.version,room?.people,info.invite?.link,info.model,
    info.interfaces,info.waiting,info.archived,saveError,saved,localStorage.getItem('gd2.archive')?.length]);
  if(signature===lastScreen)return;
  lastScreen=signature;
  if(live){
    if(!board){
      hall.innerHTML=top(true)+'<div id="play-surface"></div>';
      board=GDBoard.mount($('#play-surface'),room,send);
    }else board.update(room);
    if(room.fallback&&!$('#network').dataset.fallback){
      $('#network').dataset.fallback='yes';message('模型暂不可用，已由本地策略接打');
    }
    return;
  }
  hall.innerHTML=top()+`<main class="hall-main"><div class="hall-grid">${phase==='waiting'?waiting():phase==='ended'?ended():welcome()}
    ${phase==='ended'?`<section class="connect"><h2>下一副</h2><p>全员准备好后自动发牌，系统会处理进还贡。</p>
      ${room.people.map((p,i)=>p.bot?'':`<div class="ready-player"><b>${esc(p.name)}</b>${!p.online&&room.owner?button('remove-'+i,'移除离线玩家','soft'):p.ready?'已准备':p.online?'未准备':'离线'}</div>`).join('')}
      ${info.invite?button('stop','关闭共享','plain stop-share'):''}</section>`:invitePanel()}</div>${shortcuts()}</main>`;
}
function showForm(create){
  const choice=(v,t)=>`<option value="${v}">${t}</option>`;
  modal(create?'创建房间':'加入房间',`<form id="room-form" data-mode="${create?'create':'join'}">
    <label>你的昵称<input name="name" maxlength="10" value="${esc(nick())}" required placeholder="例如 小橘" autocomplete="off"></label>
    ${create?`<label>首副级牌<select name="level">${Array.from({length:13},(_,i)=>choice(i+2,face(i+2))).join('')}</select></label>
      <label>AI 陪练<select name="strength">${(info.model?['danks','standard','advanced','basic']:['standard','advanced','basic']).map(k=>choice(k,levels[k])).join('')}</select></label>
      <label>AI 出牌速度<select name="speed">${choice(900,'正常')+choice(250,'快速')+choice(1600,'慢速')}</select></label>
      <p>空座由 AI 补齐，开局后不再加人。每副结束后，主机自动存档，主机和本桌玩家都能回看四家手牌。</p>`:
      `<label>六位房间号<input name="code" inputmode="numeric" pattern="[0-9]{6}" maxlength="6" value="${net.code||''}" placeholder="请输入房间号" required></label>
      <p>第二位默认与房主组队，开局前可换座。每副结束后，主机自动存档，主机和本桌玩家都能回看四家手牌。</p>`}
    <button class="green main">${create?'创建房间':'入座'}</button></form>`);
}
async function load(full=false){
  const serial=++epoch;
  const data=await (full?net.status():net.call('state'));
  if(serial!==epoch)return;
  if(full)info=data;
  room=data.room;
  if(room?.phase!=='playing')parked=false;
  const packets=full?data.pending:[];
  if(room?.packet&&saved!==room.packet.record.id&&!packets.some(p=>p.record.id===room.packet.record.id))
    packets.push(room.packet);
  if(packets.length){
    try{
      await net.receive(packets);
      if(room?.packet){saved=room.packet.record.id;if(info.host)info.archived=(await net.status()).archived}
      saveError=false;
    }catch{
      saveError=true;message('自动存档未完成，请下载牌谱备份');
    }
  }
  if(serial!==epoch)return;
  if(offline){offline=false;lastScreen='';message('连接已恢复')}
  draw();
}
async function send(type,data={}){
  if(locked)return;
  locked=true;epoch++;
  try{
    const payload={code:room?.code,game:room?.game,at:room?.view?.history.length,version:room?.version,...data};
    await net.call(type,payload);
    await load(['create','join','leave','sharing','start'].includes(type));
    return true;
  }catch(e){
    message(e.message);await load(true).catch(()=>{});return false;
  }finally{locked=false}
}
dialog.addEventListener('submit',async e=>{
  e.preventDefault();
  const form=e.target,values=Object.fromEntries(new FormData(form));
  values.name=values.name.trim();
  if(!values.name)return message('请填写昵称');
  if(values.level){values.level=+values.level;values.speed=+values.speed}
  localStorage.setItem('gd2.name',values.name);
  if(await send(form.dataset.mode,values))dialog.close();
});
document.addEventListener('click',async e=>{
  const act=e.target.closest('[data-act]')?.dataset.act;
  if(!act||locked)return;
  if(act==='close')return dialog.close();
  if(act==='refresh')return load(true).catch(e=>message(e.message));
  if(['create','join'].includes(act))return showForm(act==='create');
  if(act==='enable')return send('sharing',{address:$('#address')?.value||info.interfaces[0].address});
  if(act==='copy'){
    try{await navigator.clipboard.writeText(info.invite.link);message('邀请链接已复制')}
    catch{modal('邀请链接',`<input aria-label="邀请链接" readonly value="${info.invite.link}">`);dialog.querySelector('input').select()}
    return;
  }
  if(act==='park'||act==='stop'){
    const park=act==='park';
    return modal(park?'暂时离开牌桌？':'关闭局域网共享？',`<p>${park?'AI 会代打本副。回到牌桌后，点「取消托管」即可继续自己打。':'其他设备会立即断开，需要重新扫码才能连接。'}</p>
      ${button(park?'confirm-park':'confirm-stop',park?'托管并暂离':'确认关闭','green main')}`);
  }
  if(act==='confirm-stop'){dialog.close();return send('sharing',{address:null})}
  if(act==='confirm-park'){
    dialog.close();parked=true;
    if(!await send('auto',{on:true})){parked=false;draw()}
    return;
  }
  if(act==='resume'){parked=false;draw();return}
  if(act==='download'){
    if(info.host&&window.webkit?.messageHandlers?.saveReplay){
      window.webkit.messageHandlers.saveReplay.postMessage(JSON.stringify(room.packet.record,null,2));
      return;
    }
    const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([JSON.stringify(room.packet.record)],{type:'application/json'}));
    a.download='guandan-'+room.packet.record.id+'.json';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),500);return;
  }
  if(act.startsWith('seat-')||act.startsWith('remove-'))return send(act.split('-')[0],{seat:+act.split('-')[1]});
  if(['leave','start','next'].includes(act))return send(act);
});
async function boot(){
  try{
    await load(true);
    if(net.code&&!room)showForm(false);
  }catch(e){
    hall.innerHTML=`<p class="startup">${esc(e.message)}<br><br>${button('refresh','重试')}</p>`;
  }
  async function poll(){
    try{if(!locked&&info){if(room)await load(room.phase==='ended'&&saved!==room.packet?.record.id);else if(info.host&&info.invite)await load(true)}}
    catch{if(!offline){offline=true;message('主机连接中断，正在重连…')}}
    setTimeout(poll,room?.phase==='playing'?650:room?1550:4000);
  }
  poll();
}
// The Mac keeps this view alive while the solo table or a review is visible.
if(window.webkit?.messageHandlers?.saveReplay){
  window.GuandanLobby={
    resume(){if(!locked)load(true).catch(()=>{})},
    canLeave(){
      if(dialog.open||locked)return false;
      if(!parked&&room?.phase==='playing'){
        message('请先点击右上方的「暂离」，托管后再切换。');
        return false;
      }
      return true;
    },
    quitWarning(){
      if(info?.invite)return '局域网共享已开启，退出会断开其他设备。';
      return room&&room.phase!=='ended'?'退出会结束当前联机房间。':'';
    }
  };
}
window.addEventListener('pageshow',e=>{if(e.persisted)load(true).catch(()=>{})});
boot();
})();
