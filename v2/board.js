// The board only receives one player's public view. Keep all server seat numbers
// intact and translate to left / partner / right only at the display boundary.
(() => {
  'use strict';
  const G = window.GD;
  const {face, rank, suit, icon} = G;
  const suits = ['♠','♥','♣','♦'];
  const seats = ['我','下家','对家','上家'];
  const places = ['头游','二游','三游','末游'];
  const sorts = ['按点数','按花色','按张数'];
  const esc = value => String(value).replace(/[&<>"']/g, c =>
    ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const label = id => (suits[suit(id)] || '') + face(rank(id));
  const red = id => [1,3].includes(suit(id)) || rank(id) === 16;
  const caption = m => (m?.type === 'flush' ? suits[m.suit] : '') + G.describe(m);
  const btn = (action, text, cls, disabled=false, attrs='') =>
    `<button type="button" data-action="${action}" class="${cls}" ${disabled?'disabled':''} ${attrs}>${text}</button>`;

  function card(id, level, as, mine=false, attrs='', group=0) {
    const r=rank(id), joker=r>14, wild=G.wild(id,level);
    const tag=mine?'button':'span';
    const classes=['card',red(id)&&'red',wild&&'wild',joker&&'joker',r===10&&'ten'].filter(Boolean).join(' ');
    const name=label(id)+(wild?' 逢人配':r===level?' 级牌':'')+(as&&as!==r?' 配作 '+face(as):'')+
      (group?' · 第 '+group+' 组，点选整组，按住 Shift 可单选':'');
    const corner=joker?`<b>${r===16?'大':'小'}</b><b>王</b>`:`<b>${face(r)}</b><i>${suits[suit(id)]}</i>`;
    return `<${tag} class="${classes}" aria-label="${name}" title="${name}"
      ${mine?`type="button" data-id="${id}" aria-pressed="false" ${attrs}`:''}>
      <span class="corner">${corner}${mine&&r===level?`<em>${wild?'配':'级'}</em>`:''}</span>
      ${mine?`<span class="pip">${joker?'♛':suits[suit(id)]}</span>`:''}
      ${as&&as!==r?`<small>${face(as)}</small>`:''}</${tag}>`;
  }

  function order(hand, level, mode) {
    const counts=Array(17).fill(0);
    for(const c of hand)counts[rank(c)]++;
    return hand.slice().sort((a,b)=>{
      if(mode===1)return suit(a)-suit(b)||rank(b)-rank(a);
      return (mode===2?counts[rank(b)]-counts[rank(a)]:0) ||
        G.power(rank(b),level)-G.power(rank(a),level) ||
        Number(G.wild(b,level))-Number(G.wild(a,level)) || suit(a)-suit(b);
    });
  }

  function mount(el, initial, send) {
    const root=document.createElement('section');
    root.className='gd-live';
    root.setAttribute('aria-label','联机牌桌');
    root.innerHTML=`<div class="felt gb-felt">
      ${G.landscape()}<div class="inlay"></div>
      <div class="gb-head"></div>
      <div class="gb-zone"></div>
      <div class="gb-controls"></div>
      <div class="gb-hand" aria-label="我的手牌"></div>
      <div class="gb-rail"></div>
      <dialog class="gb-dialog" aria-label="公开牌局">
        <div class="gb-bar"><strong></strong>${btn('dismiss',icon('close'),'gb-close',false,'aria-label="关闭"')}</div>
        <div class="gb-live-note" role="status"></div>
        <div class="gb-log"></div>
      </dialog>
    </div>`;
    el.replaceChildren(root);
    const find=cls=>root.querySelector('.gb-'+cls);
    const dialog=find('dialog'), hand=find('hand'), log=find('log');
    const rendered=new Map();
    function paint(name,html) {
      if(rendered.get(name)===html)return;
      find(name).innerHTML=html;
      rendered.set(name,html);
    }

    const groups=G.handGroups(), declarations=new WeakMap();
    let room, v, me, selected=[], sort=0, chosen='', ids=[], drag=null;
    let pending=false, destroyed=false, panel='';
    let advanced=false,detail='',showRuns=false;
    try{
      const mode=localStorage.getItem('gd2.liveCounter')||JSON.parse(localStorage.getItem('gd2.settings'))?.counter;
      advanced=mode==='advanced';
    }catch{}
    const seat=d=>(me+d)%4;
    const position=s=>seats[(s-me+4)%4];
    const name=s=>esc(room.people[s]?.name || position(s));
    const auto=()=>!!room.people[me].auto;
    const mine=()=>!v.result && !auto() && v.turn===me && v.hand.length>0;
    const opening=()=>v.resist?'抗贡':v.exchanges.length===2?'双贡':v.exchanges.length?'单贡':'明牌';
    const isMarked=at=>(v.marked??room.marked)?.includes(at);
    const actionLabel=()=>v.turn===me?(auto()?'托管中':v.target?'轮到你了':'请你领出'):
      position(v.turn)+(v.target?'出牌':'领出');

    function portrait(s) {
      const faces=room.people[s].bot?[7,3,2,1]:[4,5,6,8];
      return `<span class="avatar">${G.portrait(faces[s])}</span>`;
    }
    function player(d) {
      const s=seat(d), p=room.people[s], place=v.finish.indexOf(s);
      const status=p.bot?'电脑':p.auto?'托管':p.online===false?'离线':'';
      const detail=place>=0?places[place]:v.counts[s]<=10?v.counts[s]+' 张':status;
      return `<div class="gb-player gb-seat-${d} ${v.turn===s?'gb-active':''} ${place>=0?'gb-out':''}" data-seat="${s}">
        ${portrait(s)}<div class="gb-name"><b title="${name(s)}">${name(s)}</b>
        <span>${seats[d]}${detail?' · '+detail:''}</span></div>
        ${status&&status!==detail&&place<0?`<small>${status}</small>`:''}</div>`;
    }
    function heading() {
      const team=me%2;
      return `<div class="gb-score"><div><small>第 ${v.number} 副</small><b>打 ${face(v.level)}</b></div>
        <div><span>我方 <b>${face(v.levels[team])}</b></span><span>对方 <b>${face(v.levels[1-team])}</b></span></div></div>
        ${player(2)}
        <div class="gb-tools">
        ${btn('opening',icon('swap',16)+opening()+icon('down',13),'glass gb-tool',false,'title="开局与进还贡"')}
        ${btn('history',icon('archive',16)+'回看','glass gb-tool',false,'title="回看公开出牌"')}</div>`;
    }
    function zone() {
      const last=[];
      for(let i=v.history.length-1;i>=0;i--){
        const entry=v.history[i];
        if(entry.trick!==v.trick)break;
        last[entry.seat]??=entry;
      }
      const piles=[0,1,2,3].map(d=>{
        const a=last[seat(d)];
        if(!a)return '';
        const m=a.move;
        const content=m?`<div class="spread gb-cards" style="--n:${m.cards.length}">
          ${m.cards.map((c,i)=>card(c,v.level,m.as[i])).join('')}</div><small>${caption(m)}</small>`:
          '<span class="gb-pass">过</span>';
        return `<div class="gb-pile gb-pile-${d} ${v.owner===a.seat?'gb-best':''}" aria-label="${seats[d]}">${content}</div>`;
      }).join('');
      const wind=!v.target && v.history.length && v.history.findLast(a=>a.move)?.seat!==v.turn;
      const note=wind?'接风领出':'第 '+v.trick+' 圈';
      return `${player(3)}${player(1)}${piles}<div class="gb-turn ${mine()?'gb-mine':''}" role="status">
        <small>${note}</small><b>${actionLabel()}</b></div>`;
    }

    // A set of physical cards may support more than one declaration. Keep the
    // chosen declaration by identity even when a new target filters the list.
    const key=m=>[m.type,m.rank,m.suit,...m.as].join('/');
    function choices() {
      const all=selected.length && selected.length<=10 ? G.classify(selected,v.level) : [];
      const moves=mine()?all.filter(m=>G.beats(m,v.target,v.level)):all;
      const index=Math.max(0,moves.findIndex(m=>key(m)===chosen));
      return {all,moves,index,move:moves[index]};
    }
    function controls() {
      if(!v.hand.length)return `<b class="gb-ended">${places[v.finish.indexOf(me)]||'已出完'} · 等待本副结束</b>`;
      if(auto())return `<div class="gb-managed">${icon('bot',20)}正在托管</div>`+
        btn('auto','取消托管','gold',pending,'aria-pressed="true"');
      const {all,moves,index,move}=choices();
      let detail='';
      if(selected.length){
        if(!move)detail=all.length?'压不过桌面牌':groups.mode(selected)==='ungroup'?'这组不能一起出，可拆回再选':'不能一起出，可单独分组';
        else if(moves.length>1)detail=btn('cycle',caption(move)+' · 切换 '+(index+1)+'/'+moves.length,'gb-cycle');
        else detail=caption(move);
      }
      return `<div class="gb-declare" aria-live="polite">${detail}</div>
        ${btn('clear','撤选','glass',!selected.length||pending)}
        ${btn('pass','不出','glass',!mine()||!v.target||pending)}
        ${btn('play','出牌','gold',!mine()||!move||pending)}`;
    }
    function rail() {
      const marked=isMarked(v.history.length),mode=groups.mode(selected);
      const undo=mode==='ungroup';
      return `<div class="gb-self">${portrait(me)}<b>我<span> · </span>${v.hand.length} 张</b></div>
        ${v.hand.length?btn('sort',icon('swap',15)+sorts[sort],'gb-option',pending):''}
        ${v.hand.length&&!auto()?btn('hand-group',undo?'拆回':'单独分组','gb-option gb-group',!mode||pending,
          undo?'title="把这组牌放回散牌中"':'title="选任意手牌放到左边，点整组可拆回"'):''}
        <span class="gb-space"></span>
        ${G.counterGrid&&Array.isArray(v.history)?btn('counter','记牌器','gb-option gb-counter-open'):''}
        ${btn('mark',icon('flag',16)+(marked?'已标记':'标记此手'),'gb-option',pending||!mine(),`aria-pressed="${!!marked}"`)}
        ${!auto()&&v.hand.length?btn('auto',icon('bot',17)+'托管','gb-option',pending,'aria-pressed="false"'):''}`;
    }
    function refresh() {
      for(const b of hand.querySelectorAll('[data-id]')){
        const on=selected.includes(Number(b.dataset.id));
        b.classList.toggle('picked',on);
        b.setAttribute('aria-pressed',String(on));
        b.disabled=auto()||pending||!!v.result;
      }
      paint('controls',controls());
      paint('rail',rail());
    }
    function drawHand() {
      ids=groups.order(order(v.hand,v.level,sort));
      hand.style.setProperty('--n',ids.length);
      hand.hidden=!ids.length;
      // The narrow layout wraps after 14 cards. Count separators independently
      // on each line so a rotation needs no JS measurement or selection reset.
      let gaps=0;
      const rows=[0,0];
      const html=ids.map((id,i)=>{
        const group=groups.index(id)+1,row=i<14?0:1;
        const attrs=[`style="--before:${gaps};--row-before:${rows[row]}"`];
        if(group){
          attrs.push(`data-group="${group}" data-tone="${(group-1)%4}"`);
          if(i+1<ids.length&&groups.index(ids[i+1])+1!==group){
            attrs.push('data-group-end');
            gaps++;
            if(i!==13)rows[row]++;
          }
        }
        return card(id,v.level,null,true,attrs.join(' '),group);
      }).join('');
      hand.style.setProperty('--gaps',gaps);
      hand.style.setProperty('--row-gaps',Math.max(...rows));
      paint('hand',html);
    }
    function draw() {
      paint('head',heading());
      paint('zone',zone());
      drawHand();
      refresh();
      if(dialog.open)drawPanel();
    }
    function select(list) {
      selected=list;
      chosen=groups.mode(list)==='ungroup'?declarations.get(groups.group(list[0]))||'':'';
      refresh();
    }

    // The log intentionally uses only public actions, never a record or any
    // other player's hand. Keep the scroll position on the same older action.
    const token=(id,as,symbol='')=>`<span class="gb-token ${red(id)?'gb-red':''}">${label(id)}${as&&as!==rank(id)?'→'+symbol+face(as):''}</span>`;
    function startInfo() {
      const first=position(v.first);
      const previous=v.last.length?`<p>上副名次　${v.last.map(position).join('、')}${v.last.length===2?'，另两家双下':''}</p>`:'';
      const note=v.resist?'进贡方合持两张大王，抗贡成功。上副头游先出。':
        !v.exchanges.length?(v.exposed!=null?first+'抓到明牌 '+token(v.exposed)+'，先出。':first+'先出。'):
        v.exchanges.length===1?'本副由进贡方先出。':
        rank(v.exchanges[0].card)===rank(v.exchanges[1].card)?
          '两张贡牌同大，上副头游的下家先出。':'进贡较大的一家先出。';
      return `<div class="gb-opening"><b>${opening()} · ${first}先出</b>${previous}
        ${v.exchanges.map(p=>`<p>${position(p.from)}向${position(p.to)}进贡 ${token(p.card)}${p.back!=null?'，还贡 '+token(p.back):''}</p>`).join('')}
        <p>${note}</p><p>出牌顺序　${[0,1,2,3].map(i=>position((v.first+i)%4)).join(' → ')}</p></div>`;
    }
    function history() {
      if(!v.history.length)return '<p>还没有人出牌。</p>';
      return v.history.map(({seat:s,move:m,trick},i)=>{
        const cards=m?.cards.map((c,j)=>token(c,m.as[j],suits[m.suit])).join('')||'';
        return `<div class="gb-entry"><small>${i+1}</small><b>${position(s)}${isMarked(i)?icon('flag',13):''}</b>
          <div>${caption(m)}${cards?`<div class="gb-tokens">${cards}</div>`:''}</div><small>第 ${trick} 圈</small></div>`;
      }).reverse().join('');
    }
    function countPanel(){
      const screen=G.counterGrid(v,advanced);
      if(!screen)return '<p>暂无可用的公开记录。</p>';
      const mode=btn('ct-simple','简单','gb-option',false,`aria-pressed="${!advanced}"`)+
        btn('ct-advanced','高级','gb-option',false,`aria-pressed="${advanced}"`)+
        btn('ct-runs','同花顺','gb-option',false,`aria-pressed="${showRuns}"`);
      let extra='';
      if(detail){
        const [d,r]=detail.split('-').map(Number);
        const found=G.counterDetails(v,d,r);
        if(found)extra='<b>'+found.title+'</b>'+found.html;
      }else if(showRuns){
        const {wilds,runs}=G.flushCounter({hands:[v.hand],history:v.history,level:v.level});
        extra='<b>三家合计 · 配牌 '+wilds+' 张</b><p>这里只看合计能否凑齐，实际可能分散在不同人手中。</p>'+
          suits.map((s,i)=>{
            const options=runs.filter(x=>x.suit===i&&x.possible).map(x=>
              face(x.ranks[0])+'–'+face(x.ranks[4])+(x.need?'（用 '+x.need+' 配）':''));
            return '<p>'+s+'　'+(options.join('、')||'都已断')+'</p>';
          }).join('');
      }
      return `<div class="gb-count"><div>${mode}</div>${screen}</div>
        <p>级牌含红桃，配另列。点击数字查看花色和出牌记录。</p>${extra}`;
    }
    function drawPanel() {
      const review=panel==='history';
      const counter=panel==='counter';
      dialog.classList.toggle('gb-counting',counter);
      dialog.querySelector('strong').textContent=counter?'记牌器':review?'出牌回看':'开局与进还贡';
      find('live-note').textContent='牌局进行中 · '+actionLabel();
      const top=log.scrollTop, before=log.scrollHeight;
      paint('log',counter?countPanel():review?history():startInfo());
      if(top>0)log.scrollTop=top+log.scrollHeight-before;
    }

    function update(next) {
      if(destroyed)return;
      // A poll started before an action can resolve after its newer reply.
      if(room&&next.code===room.code&&next.version<room.version)return;
      const nv=next.view;
      if(nv.seat!==next.me)throw new Error('牌桌座位与本人视角不符');
      const reset=!v||next.code!==room.code||next.game!==room.game||next.me!==me||nv.number!==v.number||
        nv.history.length<v.history.length||nv.history.slice(v.history.length).some(a=>a.seat===me);
      if(reset||next.people[next.me].auto){
        selected=[]; chosen=''; drag=null;
      }else selected=selected.filter(c=>nv.hand.includes(c));
      if(reset&&dialog.open)dialog.close();
      room=next; me=room.me; v=nv;
      groups.sync(JSON.stringify([room.code,room.game,v.number,me]),v.hand);
      draw();
    }
    async function submit(type,payload) {
      if(pending||destroyed)return;
      pending=true;
      drag=null;
      refresh();
      try{await send(type,payload);}
      catch{/* The room controller reports failures and refreshes the view. */}
      finally{
        pending=false;
        if(!destroyed)refresh();
      }
    }
    root.addEventListener('click',event=>{
      const b=event.target.closest('button');
      event.stopPropagation();
      if(!b){
        if(event.target===dialog)dialog.close();
        else if(event.target.closest('.gb-zone')&&selected.length)select([]);
        return;
      }
      if(b.disabled)return;
      if(b.hasAttribute('data-id')){
        if(event.detail===0&&!event.pointerType&&!event.sourceCapabilities?.firesTouchEvents){
          const id=Number(b.dataset.id);
          pickRange(id,id,selected,event.shiftKey||event.altKey);
        }
        return;
      }
      const action=b.dataset.action;
      if(action==='history'||action==='opening'||action==='counter'){
        detail='';showRuns=false;
        panel=action;
        log.scrollTop=0;
        drawPanel();
        dialog.showModal();
        log.scrollTop=0;
      }else if(action==='dismiss')dialog.close();
      else if(action==='ct-simple'||action==='ct-advanced'){
        advanced=action==='ct-advanced';detail='';showRuns=false;
        try{localStorage.setItem('gd2.liveCounter',advanced?'advanced':'simple')}catch{}
        drawPanel();
      }else if(action==='ct-runs'){
        detail='';showRuns=!showRuns;drawPanel();
      }else if(action?.startsWith('counter-cell-')){
        const cell=action.slice('counter-cell-'.length);
        detail=detail===cell?'':cell;showRuns=false;
        drawPanel();log.scrollTop=0;
      }
      else if(action==='sort'){sort=(sort+1)%sorts.length;draw();}
      else if(action==='hand-group'){
        if(pending||auto())return;
        const selection=ids.filter(id=>selected.includes(id));
        const move=choices().move;
        if(groups.toggle(selection)){
          const block=groups.group(selection[0]);
          if(block&&move)declarations.set(block,key(move));
          drag=null;
          drawHand();
          select([]);
        }
      }
      else if(action==='clear')select([]);
      else if(action==='cycle'){
        const {moves,index}=choices();
        if(moves.length){chosen=key(moves[(index+1)%moves.length]);refresh();}
      }else if(action==='auto')submit('auto',{on:!auto()});
      else if(mine()){
        if(action==='mark')submit('mark',{at:v.history.length});
        if(action==='pass'&&v.target)submit('play',{move:null});
        if(action==='play'){
          const {move}=choices();
          if(move&&G.beats(move,v.target,v.level))submit('play',{move});
        }
      }
    });

    function pickRange(start,id,initial,single=false) {
      const a=ids.indexOf(start),b=ids.indexOf(id);
      if(a<0||b<0)return;
      const part=new Set(ids.slice(Math.min(a,b),Math.max(a,b)+1).flatMap(c=>single?[c]:groups.group(c)||[c]));
      select(initial.includes(start)?initial.filter(c=>!part.has(c)):[...new Set([...initial,...part])]);
    }
    function range(id) {
      if(drag.last===id)return;
      drag.last=id;
      pickRange(drag.start,id,drag.initial,drag.single);
    }
    hand.addEventListener('pointerdown',e=>{
      const b=e.target.closest('[data-id]');
      if(!b||b.disabled||e.button!==0||drag)return;
      e.preventDefault();
      const start=Number(b.dataset.id);
      drag={pointer:e.pointerId,start,initial:selected,single:e.shiftKey||e.altKey};
      hand.setPointerCapture(e.pointerId);
      range(start);
    });
    hand.addEventListener('pointermove',e=>{
      if(drag?.pointer!==e.pointerId)return;
      const b=document.elementFromPoint(e.clientX,e.clientY)?.closest('[data-id]');
      if(b&&hand.contains(b))range(Number(b.dataset.id));
    });
    hand.addEventListener('pointercancel',e=>{
      if(drag?.pointer===e.pointerId){select(drag.initial);drag=null;}
    });
    hand.addEventListener('lostpointercapture',e=>{if(drag?.pointer===e.pointerId)drag=null;});
    update(initial);
    return {update,destroy(){
      destroyed=true;
      if(dialog.open)dialog.close();
      root.remove();
    }};
  }
  window.GDBoard={mount};
})();
