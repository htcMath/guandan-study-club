
(() => {
'use strict';
const G=globalThis.GD, {face,rank,suit,power,icon,describe}=G;
const app=document.querySelector('#app'), modal=document.querySelector('#modal'), toast=document.querySelector('#toast');
const positions=['本人','下家','对家','上家'],defaultNames=['我',...positions.slice(1)];
const bots={basic:'入门',standard:'策略',advanced:'推演',danks:'DanKS'};
const suits=['♠','♥','♣','♦'], places=['头游','二游','三游','末游'];
// Static builds must never probe the host for a desktop API, even on localhost.
const portable=!!document.querySelector('meta[name="guandan-mode"][content="portable"]');
const hosted=location.protocol==='http:'||location.protocol==='https:';
const lan=hosted&&!portable&&globalThis.GuandanLAN;
const local=hosted&&!portable&&(lan?lan.host:['127.0.0.1','localhost'].includes(location.hostname));
const desktopWindow=!!(lan&&local&&window.webkit?.messageHandlers?.saveReplay);
let desktopSuspended=false;
const desktopSaveErrors=new Set();
function desktopSaved(key,ok){
  if(!desktopWindow)return;
  if(ok)desktopSaveErrors.delete(key);else desktopSaveErrors.add(key);
}
const guest=lan&&!local;
const storagePrefix=lan?'gd2.':hosted&&!local?'gd.web.'+location.pathname.replace(/index\.html$/,'')+'.':'gd.';
const read=(k,def)=>{try{return JSON.parse(localStorage.getItem(storagePrefix+k))??def}catch{return def}};
const put=(k,obj)=>{try{localStorage.setItem(storagePrefix+k,JSON.stringify(obj));return true}catch{return false}};
if(lan&&local)G.practiceStore?.({read,put,desktopSaved});
const nameLimit=12, savedNames=read('playerNames',[]);
const playerName=(s,value)=>s&&typeof value==='string'?
  Array.from(value.trim().replace(/\s+/g,' ')).slice(0,nameLimit).join('').trim()||defaultNames[s]:defaultNames[s];
const names=defaultNames.map((_,s)=>playerName(s,Array.isArray(savedNames)?savedNames[s]:null));
const themes={jade:'青山碧水',moon:'江南月夜',maple:'枫桥秋色'};
const frames={round:'圆形',soft:'圆角方形',gold:'描金'};
function tableStyle(saved){
  const theme=Object.hasOwn(themes,saved?.theme)?saved.theme:'jade';
  const seats=[null,...[1,2,3].map(s=>{
    const {face,frame}=saved?.seats?.[s]||{};
    return {face:Number.isInteger(face)&&face>0&&face<G.portraitNames.length?face:s,
      frame:Object.hasOwn(frames,frame)?frame:'round'};
  })];
  return {theme,seats};
}
let appearance=tableStyle(read('appearance',null));
const prefs={strength:'danks',speed:1150,pauseFinish:true,autoLast:true,reviewMask:false,show:false,counter:false,quiz:0,sort:'point',saving:'finish',...read('settings',{})};
const saveLabels={auto:'逐手保存',finish:'打完再存',off:'不保存'};
let saving=prefs.saving,series=null,storageSession='';
const removed=new Set(),pendingWrites=new Set();
const forget=k=>{try{localStorage.removeItem(storagePrefix+k)}catch{}};
let g,model=false,page='table',phase='ready',paused=false,selection=[],selectedMove=0;
let review=null,index=0,openHands=false,autoplay=false,records=read('archive',[]),offline=false;
let lastTime=0,elapsed=0,timer,serial=0,toastTimer,afterClose=null,quiz=null,hint=null,actorError=false;
let lastQuizStep=-1,autoSeat=false,hintIdx=0,flushPick=null;
let rewound=null;
// These private arrangements follow the live deal, never its replay or AI input.
// Only explicit edits need a snapshot. Intervening plays filter out spent cards.
const arrangements=new WeakMap();
function layoutFor(game){
  const groups=G.handGroups(), flushes=new Map();
  const hand=game.hands[0], edits=arrangements.get(game.record);
  groups.sync(game.record,hand);
  let snapshot=[];
  if(edits)for(const [at,blocks] of edits)if(at<=game.history.length)snapshot=blocks;
  for(const {ids,flush} of snapshot){
    const left=ids.filter(id=>hand.includes(id));
    if(!left.length)continue;
    groups.toggle(left);
    if(flush&&left.length===ids.length)flushes.set(left[0],flush);
  }
  return {groups,flushes};
}
const canArrange=()=>page==='table'&&!rewound&&!autoSeat&&!paused&&!g.result&&
  (phase==='playing'||phase==='ready'&&!g.pending.length);
const stepPace=()=>prefs.speed===0&&!autoSeat;
function justFinished(game){
  const last=game.history.at(-1);
  return last?.move&&!game.hands[last.seat].length?last:null;
}
function stopAtFinish(game){
  const last=justFinished(game);
  return !!(prefs.pauseFinish&&!autoSeat&&!game.result&&last&&last.seat!==0);
}
const now=()=>performance.now();
const label=c=>rank(c)>14?face(rank(c)):suits[suit(c)]+face(rank(c));
const pad=x=>String(x).padStart(2,'0');
const date=ts=>{const d=new Date(ts);return `${d.getMonth()+1} 月 ${d.getDate()} 日　${pad(d.getHours())}:${pad(d.getMinutes())}`};
const escape=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const btn=(a,text,cls='',attrs='')=>`<button type="button" class="${cls}" data-action="${a}" ${attrs}>${text}</button>`;
const tooltip=(s)=>`title="${s}" aria-label="${s}"`;
const disabled=b=>b?'disabled':'';
const api=async (path,obj,timeout=12000)=>{
  if(lan&&(path==='choose'||path==='policy'))return lan.model(path,obj,timeout);
  if(!local)throw Error('当前版本不连接桌面服务。');
  const response=await fetch('/api/'+path,{signal:AbortSignal.timeout(timeout),...(obj?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(obj)}:{})});
  if(!response.ok) throw Error('HTTP '+response.status);
  return response.json();
};
// Track desktop imports too, including older records recovered from local storage.
function writeImportedRecord(record){
  const write=api('record',record);
  if(desktopWindow){
    const tracked=write.then(result=>desktopSaved(record.id,result.ok),()=>desktopSaved(record.id,false))
      .finally(()=>pendingWrites.delete(tracked));
    pendingWrites.add(tracked);
  }
  return write;
}
function notify(s) {
  toast.textContent=s;toast.classList.add('visible');clearTimeout(toastTimer);
  toastTimer=setTimeout(()=>toast.classList.remove('visible'),3000);
}
function persist(force=false) {
  const r=g.record;
  r.revision=(r.revision||0)+1;
  r.strength=actorError?'advanced':prefs.strength;
  r.first=g.first;r.resist=g.resist;
  r.exchanges=g.exchanges.map(x=>({...x}));
  if(saving==='off'&&!force)return;
  const saved=saving!=='off'&&put('current',{r,phase,series,saving});
  if(saving!=='off')desktopSaved('current',saved||phase==='ready'||!!r.result);
  if(phase==='ready'||exchanging()||removed.has(r.id))return;
  if(!force&&!r.result&&(saving==='finish'||!(r.actions.length||r.marks.length||r.quizzes.length)))return;
  records=[r,...records.filter(x=>x.id!==r.id)];
  if(!local || offline) {
    desktopSaved(r.id,false);
    if(!put('archive',records.slice(0,100))&&!saved)notify('浏览器存储空间不足，请导出牌谱。');
  } else {
    const write=api('record',r).then(result=>{
      desktopSaved(r.id,result.ok);
      if(result.removed)notify('本副已在其他窗口删除，尚未保存。');
    }).catch(()=>{
      desktopSaved(r.id,false);
      if(!offline)notify('本地服务暂时不可用，牌谱暂存在浏览器。');
      offline=true;put('archive',records.slice(0,100));
    }).finally(()=>pendingWrites.delete(write));
    pendingWrites.add(write);
  }
}
function useSaveMode(){
  saving=prefs.saving;
  if(saving==='off'){forget('current');desktopSaved('current',true)}
}
function resetChoice() {
  selection=[];selectedMove=0;hint=null;hintIdx=0;flushPick=null;elapsed=0;lastTime=0;
}
function stopTimer(){
  if(lastTime){elapsed+=now()-lastTime;lastTime=0}
  clearTimeout(timer);serial++;
}
function openBox(title,content,cb=null,wide=false) {
  stopTimer();afterClose=cb;
  modal.className=wide?'wide':'';
  modal.innerHTML=`<div class="dialog-title"><h2>${title}</h2>${btn('close',icon('close',21),'plain',tooltip('关闭'))}</div>${content}`;
  if(!modal.open) modal.showModal();
  modal.scrollTop=0;
}
function closeBox(){
  if(!modal.open||removing)return;
  if(modal.querySelector('#key'))modal.querySelector('#key').value='';
  modal.close();const cb=afterClose;afterClose=null;quiz=null;
  if(cb)cb();else render();
}

let draft;
function modeDialog(reset=false,mode='drill'){
  if(reset) draft={level:0,tribute:'random',role:'any',limit:0,...read('single',{}),...g.record.drill,mode};
  const single=draft.mode==='drill';
  const choose=(key,k,v)=>btn('option-'+key+'-'+k,v,draft[key]===k?'chosen':'',`aria-pressed="${draft[key]===k}"`);
  const line=(key,title,opts)=>`<div class="option"><b>${title}</b><div class="option-buttons">${opts.map(([k,v])=>choose(key,k,v)).join('')}</div></div>`;
  const roles=draft.tribute==='resist'?[['any','随机'],['give','我在抗贡席'],['take','我在收贡席']]:
    [['any','随机'],['give','我进贡'],['take','我收贡'],...(draft.tribute==='single'?[['other','我旁观']]:[])];
  const descriptions={none:'模拟首副，由拿到明牌的人先出。',single:'末游向头游进贡，本副保证发生单贡。',double:'双下各进贡一张，本副保证发生双贡。',resist:'保证进贡席合计拿到两张大王。单抗或双抗由发牌决定。',random:'四分之一概率无贡，其余按随机上副名次与实际手牌决定单贡、双贡或抗贡。'};
  openBox('选择对局',`<div class="mode-choice">
    ${choose('mode','match','连续升级<small>从 2 打到过 A</small>')}
    ${choose('mode','drill','专项对局<small>自选打几、进贡和副数</small>')}</div>
    ${single?`<div class="drill-options"><b class="mode-label">本副打几</b>
      <div class="levels">${[0,2,3,4,5,6,7,8,9,10,11,12,13,14].map(k=>choose('level',k,k?face(k):'随机')).join('')}</div>
      ${line('tribute','进贡',[['random','随机'],['none','无贡'],['single','单贡'],['double','双贡'],['resist','抗贡']])}
      ${['single','double','resist'].includes(draft.tribute)?line('role','我的位置',roles):''}
      ${line('limit','练习副数',[[0,'不限'],[1,'1 副'],[3,'3 副'],[5,'5 副'],[10,'10 副']])}
      <p class="desc">${descriptions[draft.tribute]} 重练时沿用设置，随机项会重新抽取。</p></div>`:
      '<p>从打 2 重新开始，按名次升级和进贡，先过 A 的一方获胜。</p>'}
    ${phase==='playing'||exchanging()?'<p class="desc">将结束当前对局。'+(records.some(r=>r.id===g.record.id)?'已经保存的牌谱会保留。':'本副未保存的进度会丢失。')+'</p>':''}
    <p class="desc">新牌记录 · ${saveLabels[prefs.saving]}　可在设置中调整</p>
    ${btn('deal-mode',single?'开始专项练习':'开始连续升级','green main')}`);
}
function dealDrill(config){
  stopTimer();resetChoice();autoSeat=false;paused=false;page='table';lastQuizStep=-1;
  useSaveMode();
  g=G.begin(G.drill(config));startDeal();
}
function modeAction(a){
  if(a==='mode')return modeDialog(true);
  if(a==='deal-mode'){
    modal.close();
    if(draft.mode==='match'){newDeal();startDeal();return}
    const {level,tribute,role,limit}=draft;
    series=limit?{limit,wins:0}:null;
    put('single',{level,tribute,role,limit});
    return dealDrill({level,tribute,role,number:1});
  }
  const [,key,value]=a.split('-');
  draft[key]=key==='level'||key==='limit'?+value:value;
  if(key==='tribute')draft.role='any';
  modeDialog();
}
function dealTitle(record){
  if(!record.drill)return '第 '+record.number+' 副';
  const kind=record.last.length===0?'无贡':G.tribute(record.initial,record.level,record.last).resist?'抗贡':record.last.length===2?'双贡':'单贡';
  return '专项 '+record.number+' · '+kind;
}


function newDeal(previous=null) {
  stopTimer();resetChoice();autoSeat=false;
  series=null;useSaveMode();
  g=G.begin(G.deal(previous));phase='ready';paused=false;page='table';lastQuizStep=-1;
  persist();render();
}
const exchanging=()=>phase==='pay'||phase==='tribute';
function exchangeOptions(){
  return phase==='pay'?G.tributeOptions(g.hands[0],g.level):G.returnOptions(g.hands[0],g.level);
}
function startDeal() {
  drag=null;resetChoice();
  if(g.record.tributeCard==null&&g.exchanges.some(x=>x.from===0)){
    phase='pay';
    const options=exchangeOptions();
    if(options.length===1)selection=options;
    persist();render();return;
  }
  phase='playing';
  for (const p of g.pending) {
    if(p.to===0)continue;
    const hand=g.hands[p.to],options=G.returnOptions(hand,g.level);
    const analysis=G.exchangeAnalysis(hand,g.level,{pay:false,sent:options[0],received:p.card});
    g.record.returns.push({to:p.to,card:analysis.best.id});
  }
  g=G.begin(g.record);
  if(g.pending.length){phase='tribute';persist();render();return}
  showOpeningAfterExchange();
}
function exchangeInfo(game) {
  if(game.resist){
    const last=game.record.last,who=last.length===2?[0,1,2,3].filter(s=>!last.includes(s)).map(s=>displayName(s)).join('和'):displayName(last[3]);
    return who+'持有两张大王，抗贡成功。';
  }
  return game.exchanges.map(p=>`${displayName(p.from)} 进贡 ${label(p.card)} 给 ${displayName(p.to)}${p.back!=null?'，'+displayName(p.to)+'还 '+label(p.back):''}`).join('　');
}
function openingKind(game){
  return game.resist?'抗贡':game.exchanges.length===2?'双贡':game.exchanges.length?'单贡':'无贡';
}
function openingSeat(s){
  return escape(displayName(s))+(s&&displayName(s)!==positions[s]?' <small>'+positions[s]+'</small>':'');
}
function faceToken(c){
  const red=rank(c)===16||suit(c)===1||suit(c)===3;
  return `<b class="face-token${red?' red':''}">${label(c)}</b>`;
}
function openingSummary(game){
  const {first,exchanges,resist,record:r}=game;
  const reason=resist?'抗贡成功，由上副头游先出':exchanges.length===0?'拿到明牌的人先出':
    exchanges.length===1?'单贡由进贡方先出':
    power(rank(exchanges[0].card),game.level)===power(rank(exchanges[1].card),game.level)?
      '两张贡牌一样大，由上副头游的下家先出':'双贡由进贡牌较大的一方先出';
  const exchange=(from,to,c,word)=>`<div class="exchange-line"><span>${openingSeat(from)}</span>
    <div><small>${word}</small>${c==null?'<em>待选</em>':faceToken(c)}${icon('arrow',16)}</div><span>${openingSeat(to)}</span></div>`;
  let content='';
  if(resist)content=`<p class="explain-tribute">${escape(exchangeInfo(game))}本副不用进贡、还贡。</p>`;
  else if(!exchanges.length)content=`<p class="explain-tribute">本副不用进贡、还贡。<br>${openingSeat(first)} 拿到明牌 ${faceToken(r.exposed)}</p>`;
  else content=exchanges.map(x=>`<div class="exchange-pair">${exchange(x.from,x.to,x.card,'进贡')}${exchange(x.to,x.from,game.pending.length?null:x.back,'还贡')}</div>`).join('');
  return `<section class="opening-summary">
    <div class="opening-meta"><strong>打 ${face(game.level)}</strong><span>${r.drill?'专项练习':'连续升级'} · 第 ${r.number}${r===g.record&&series?'/'+series.limit:''} 副</span><span>${openingKind(game)}</span></div>
    ${content}
    <div class="opening-lead"><b>${openingSeat(first)} 先出</b><p>${reason}</p></div>
    </section>`;
}
function openingDialog(game,fresh=false){
  const label=fresh?'进入牌桌':page!=='table'?'返回回放':game.pending.length?'去还贡':'返回牌桌';
  const intro=page==='table'&&!game.result?'<p class="desc">点牌桌左上角的开局按钮，可随时核对进还贡和先出顺序。</p>':'';
  openBox(fresh?'本副开局':'开局回顾',openingSummary(game)+intro+btn('close',label+' '+icon('arrow'),'green main'));
  modal.classList.add('opening-dialog');
  if(fresh){
    // Keep the opening visible until an explicit confirmation. A double click
    // on the previous screen must never start play underneath this dialog.
    modal.classList.add('confirm-deal');
    modal.querySelector('.dialog-title button').remove();
    modal.querySelector('.main').focus();
  }
}
function showOpeningAfterExchange(){
  phase='playing';persist();
  openingDialog(g,true);
  render();
}
function commit(move,actor) {
  stopTimer();
  const keep=g.turn!==0&&!hint&&selection.length;
  const previous=selection,preview=flushPick;
  G.step(g,move,Math.round(elapsed),actor);resetChoice();
  if(keep&&!g.result){
    selection=previous;flushPick=preview;preferGroupedFlush();
  }else drag=null;
  // Trigger only on the transition to one card. Cancelling, passing, reviewing
  // or returning to the table must never silently hand control back to the AI.
  if(!g.result&&actor==='human'&&move&&g.hands[0].length===1&&prefs.autoLast&&!stepPace()){
    autoSeat='last';
  }
  if(stopAtFinish(g))paused=true;
  if(g.result){
    phase='ended';g.record.ended=Date.now();autoSeat=false;
    if(series&&g.result.team===0)series.wins++;
  }
  persist();render();
}
function activate(oneStep=false) {
  if(desktopSuspended||modal.open||paused||rewound||page!=='table'||phase!=='playing')return;
  const myTurn=g.turn===0&&!autoSeat;
  if(myTurn && prefs.quiz && g.history.length!==lastQuizStep) {
    const mine=g.history.filter(h=>h.seat===0).length;
    if(mine>0&&mine%prefs.quiz===0) {
      lastQuizStep=g.history.length;askQuiz();return;
    }
  }
  const token=serial;
  if(myTurn){lastTime=now();return}
  if(stepPace()&&!oneStep)return;
  const view=G.view(g),engine=actorError?'advanced':prefs.strength;
  const handoff=autoSeat==='last'&&g.history.at(-1)?.actor==='human';
  const delay=oneStep?0:Math.max(handoff?1300:0,(prefs.speed||1150)*(g.target===null&&g.history.length>0?1.25:1));
  lastTime=now();
  let ready=Promise.resolve(null);
  if(engine==='danks'&&model&&!actorError) {
    const legal=G.moves(view.hand,view.level,view.target);
    const preparing=setTimeout(()=>{
      if(serial===token)notify('正在准备本机 DanKS 模型，首次加载可能需要一点时间。');
    },2800);
    ready=api('choose',{...view,legal},45000).catch(()=>null).finally(()=>clearTimeout(preparing));
  }
  timer=setTimeout(async()=>{
    if(serial!==token)return;
    let move,actor=engine;
    if(engine==='danks') {
      const result=await ready;
      if(serial!==token)return;
      if(result && Object.hasOwn(result,'move') && G.legal(g,result.move)) move=result.move;
      else {
        if(!actorError)notify('模型暂不可用，已切换到本地推演策略。');
        actorError=true;actor='advanced';
      }
    }
    if(actor!=='danks')move=G.choose(view,actor);
    if(!G.legal(g,move)){
      actor='basic';move=G.moves(view.hand,g.level,g.target)[0]||null;
    }
    commit(move,autoSeat&&view.seat===0?'auto-'+actor:actor);
  },delay);
}
const practicePages=['practice','study','blind'],reviewPages=['library','replay','marks','profile'];
let trainingPage='practice',reviewPage='library';
const modeFor=key=>practicePages.includes(key)?'practice':reviewPages.includes(key)?'library':'table';
function navigate(next){
  autoplay=false;drag=null;page=next;
  render();window.scrollTo(0,0);
  if(next==='library'||next==='profile')refreshLibrary();
}
// Keep the review playhead separate from the live game's public-only history.
function reviewTarget(whole=false){
  const eligible=r=>r&&!removed.has(r.id)&&(!whole||(r===review&&inspection.length)||roomInfo(r.id)||r.actions.some(a=>a.actor==='human'));
  if(eligible(review))return review;
  return records.filter(r=>r.result&&eligible(r)).sort((a,b)=>b.created-a.created)[0];
}
function subModes(section){
  const item=(key,text,current=false,blocked=false,hint='')=>btn(key,text,'mode-item'+(current?' active':''),
    (current?'aria-current="page" ':'')+disabled(blocked)+(hint?' '+tooltip(hint):''));
  if(section==='table'){
    const live=page==='history',locked=!!rewound||phase==='ready'||phase==='pay';
    return item('game-match','连续升级',!live&&!g.record.drill)+
      item('game-drill','专项对局',!live&&!!g.record.drill)+
      item('history','本局回放',live,locked,locked?'进入牌桌后可回放公开出牌':'回放当前对局');
  }
  if(section==='practice')return [['min','最少手数'],['flush','找同花顺'],['strength','牌力自评']]
    .map(([key,name])=>item('p-mode-'+key,name,page==='practice'&&G.practiceMode()===key)).join('')+
    item('nav-study','记牌自测',page==='study')+item('nav-blind','牌谱盲练',page==='blind');
  const tape=reviewTarget(),whole=reviewTarget(true);
  return item('show-library','牌谱库',page==='library')+item('nav-marks','我的标记',page==='marks')+
    (deepDesktop?item('nav-profile','能力档案',page==='profile'):'')+
    item('continue-review',unified?'本副复盘':'逐手回放',page==='replay',!tape,tape?'查看当前或最近的牌谱':'请先完成或导入一副牌')+
    (unified?'':item('whole-review','整副复盘',false,!whole,whole?'分析当前或最近一副有本人出牌的牌谱':'需要有本人决策的牌谱'));
}
function header(){
  const section=modeFor(page);
  const nav=[['table','table','打牌'],['practice','star','练习'],['library','archive','复盘']];
  if(section==='practice')trainingPage=page;
  if(section==='library')reviewPage=page;
  const tools=(nativeAPI?btn('api-settings','API 设置','plain api-access'):'')+btn('rules',icon('book')+'<span>规则</span>','plain',tooltip('玩法规则'))+btn('settings',icon('settings')+'<span>设置</span>','plain',tooltip('牌桌设置'));
  const sub=`<nav class="sub-modes sub-${section}" aria-label="子模式">${subModes(section)}</nav>`;
  if(lan)return lan.header(section,tools,sub);
  return `<header class="app-header"><div class="brand"><img src="icon.svg" alt="">掼蛋研习社<small class="app-version">1.1</small></div>
    <nav class="main-modes" aria-label="主模式">${nav.map(([key,i,t])=>btn('nav-'+key,icon(i,18)+t,section===key?'tab on':'tab',section===key?'aria-current="page"':'')).join('')}</nav>
    <div class="tools">${tools}</div>${sub}
  </header>`;
}
function card(id,level,style='',as=null,select=false,allowed=null,group=null) {
  const r=rank(id),joker=r>14,red=suit(id)===1||suit(id)===3||r===16;
  const isWild=G.wild(id,level),up=select&&selection.includes(id);
  const fill=group?.fill;
  const name=label(id)+(isWild?' 逢人配':r===level?' 级牌':'')+
    (fill?' 配作 '+fill:'')+(group?' · 第 '+group.number+' 组，点选整组，按住 Shift 可单选':'');
  const tag=select?'button':'span';
  return `<${tag} class="card ${style} ${red?'red':''} ${up?'picked':''} ${isWild?'wild':''} ${joker?'joker':''} ${r===10?'ten':''}" ${select?`${disabled(allowed&&!allowed.includes(id))} data-id="${id}" aria-pressed="${up}"`:''} ${group?`data-group="${group.number}"`:""} ${tooltip(name)}>
    <span class="corner">${joker?`<b>${r===16?'大':'小'}</b><b>王</b>`:`<b>${face(r)}</b><i>${suits[suit(id)]}</i>`}${isWild?'<em>'+(fill||'配')+'</em>':r===level?'<em>级</em>':''}</span>
    <span class="pip">${joker?'♛':suits[suit(id)]}</span>${as&&r!==as?`<small>${face(as)}</small>`:''}</${tag}>`;
}
function spread(cards,level,kind,as=[],click=false,allowed=null){
  return `<div class="spread ${kind}" style="--n:${cards.length}">${cards.map((c,i)=>card(c,level,'',as[i],click,allowed)).join('')}</div>`;
}
function sorted(hand,level) {
  const a=hand.slice(),freq=Array(17).fill(0);
  for(const c of hand)freq[rank(c)]++;
  return a.sort((a,b)=>{
    const r=rank(a),s=rank(b);
    if(prefs.sort==='suit')return suit(a)-suit(b)||s-r;
    const d=prefs.sort==='amount'?freq[s]-freq[r]:0;
    return d||power(s,level)-power(r,level)||Number(G.wild(b,level))-Number(G.wild(a,level))||suit(a)-suit(b);
  });
}
function organizedHand(game,interactive) {
  const {groups,flushes}=layoutFor(game), sortedIds=sorted(game.hands[0],game.level);
  const blocks=groups.blocks(), all=groups.order(sortedIds);
  if(!blocks.length)return spread(sortedIds,game.level,'hand',[],interactive);
  const seams=blocks.length-Number(groups.index(all.at(-1))>=0);
  const tiles=all.map(id=>{
    const block=groups.group(id);
    if(!block)return card(id,game.level,'',null,interactive);
    const number=groups.index(id)+1,m=flushes.get(block[0]);
    const fill=m&&G.wild(id,game.level)?suits[m.suit]+face(m.as[m.cards.indexOf(id)]):'';
    const cls='packed pack-'+((number-1)%4)+(id===block.at(-1)?' pack-end':'');
    return card(id,game.level,cls,null,interactive,null,{number,fill});
  });
  return `<div class="spread hand has-groups" style="--n:${all.length};--seams:${seams}">${tiles.join('')}</div>`;
}
function groupButton(){
  const mode=layoutFor(g).groups.mode(selection), split=mode==='ungroup';
  const title=split?'将这一组放回手牌，按当前方式排序':'把选中的牌放到左边，无需凑成牌型';
  return btn('hand-group',split?'拆回':'单独分组','rail-btn hand-group'+(split?' split':''),disabled(!mode)+` title="${title}"`);
}
function toggleHandGroup(){
  if(!canArrange())return;
  const {groups,flushes}=layoutFor(g);
  const ids=groups.order(sorted(g.hands[0],g.level)).filter(id=>selection.includes(id));
  if(!groups.mode(ids))return;
  const choice=flushPick?.move||choices()[selectedMove];
  const flush=choice?.type==='flush'?choice:null;
  if(!groups.toggle(flush?flush.cards:ids))return;
  const snapshot=groups.blocks().map(ids=>{
    const m=flush&&flush.cards[0]===ids[0]?flush:flushes.get(ids[0]);
    return {ids,flush:m&&m.cards.length===ids.length&&m.cards.every(id=>ids.includes(id))?m:null};
  });
  const edits=arrangements.get(g.record)||new Map();
  edits.set(g.history.length,snapshot);
  arrangements.set(g.record,edits);
  drag=null;
  app.querySelector('.hand-area').innerHTML=organizedHand(g,true);
  selectCards([]);
}
function preferGroupedFlush(){
  if(!canArrange()||flushPick||selection.length!==5)return;
  const {groups,flushes}=layoutFor(g);
  if(groups.mode(selection)!=='ungroup')return;
  const m=flushes.get(groups.group(selection[0])[0]);
  if(m)selectedMove=Math.max(0,choices().findIndex(c=>c.type==='flush'&&c.rank===m.rank&&c.suit===m.suit));
}
function info(game,s,all) {
  const n=game.hands[s].length,place=game.finish.indexOf(s);
  if(place!==-1)return places[place];
  if(game.result&&game.finish.length===2)return '双下';
  return prefs.show||n<=10||all||s===0?n+' 张':'未报牌';
}
function seat(game,s,replay){
  const out=!game.hands[s].length&&game.finish.includes(s);
  const active=(replay||game===rewound||phase==='playing')&&!game.result&&game.turn===s;
  const all=replay&&openHands&&page==='replay';
  const seatId=page==='replay'?(s+reviewSeat)%4:s;
  const {face,frame}=appearance.seats[seatId]||{face:2,frame:'round'};
  const portrait=G.portrait(face),cls='avatar frame-'+frame;
  const avatar=replay||game===rewound?`<div class="${cls}">${portrait}</div>`:
    btn('look-seat-'+s,portrait,cls,tooltip('更换'+positions[s]+'头像与牌桌背景'));
  return `<div class="seat seat-${s} ${active?'active':''}${out?' finished':''}">${avatar}<div class="seat-text"><b title="${escape(displayName(s))}">${escape(displayName(s))}</b>
    <span class="${s===2?'ally':''}">${displayName(s)===positions[s]?'':positions[s]+' · '}${info(game,s,all)}</span></div></div>`;
}
function center(game,replay){
  if(page==='replay'&&openingTurn()){
    const {verb,sent,received}=exchangeDecision();
    if(concealed())return `<div class="welcome exchange-replay"><h2>开局 · ${verb}</h2><p>你会选哪一张？</p><small>下方是交换前的手牌</small></div>`;
    return `<div class="welcome exchange-replay"><h2>开局 · ${verb}</h2>
      <p>我${verb} ${faceToken(sent)}　收到 ${faceToken(received)}</p><small>下方是交换前的手牌</small></div>`;
  }
  if(!replay&&phase==='ready'){
    return `<div class="welcome">
      <div class="deck">${G.back()}${G.back()}${card(13+game.level-2,game.level,'featured')}</div>
      ${btn('start',game.record.parent?'继续推演':'开始对局 '+icon('arrow',20),'gold start')}
      <small>${game.record.last.length?'本副'+(game.resist?'抗贡':game.exchanges.length===2?'双贡':'单贡'):'连续升级 · 从 2 打到过 A'}</small>
      ${btn('mode',icon('aim',16)+'专项对局 · 自选级牌、进贡和副数'+icon('right',14),'mode-button')}</div>`;
  }
  if(!replay&&phase==='pay'){
    const options=exchangeOptions();
    const rule=options.length===1?'只有这张能进贡，确认后继续。':'请在亮牌中选一张，点数相同时可以挑花色。';
    return `<div class="welcome"><h2>选择进贡</h2><p>${openingKind(game)} · 须进最大的非逢人配牌。<br>${rule}</p></div>`;
  }
  if(!replay&&phase==='tribute'){
    const p=game.pending[0];
    return `<div class="welcome"><h2>选择还贡</h2><p>${escape(displayName(p.from))} 向你进贡 ${label(p.card)}。<br>选一张不大于 10 的亮牌还贡，没有则还最小牌。</p></div>`;
  }
  if(game.result){
    const r=game.result,last=justFinished(game);
    const n=game.record.number,training=!replay&&series,done=training&&n>=series.limit;
    const next=training?(done?'再练一组':'下一副'):game.record.drill?'按原条件再练':r.win?'重新开局':'下一副';
    const caption=training?(done?'本组完成':'专项 '+n+' / '+series.limit)+' · 我方 '+series.wins+' 胜 '+(n-series.wins)+' 负':game.record.drill?'专项单副结束':r.win?'全局结束':'第 '+n+' 副结算';
    return `<div class="welcome result"><div class="ornament">♦　${caption}　♦</div>
      <h2>${r.team?'对方':'我方'}${game.record.drill?'获胜':r.win?'打过 A':game.levels[r.team]===14?'守在 A':'升至 '+face(r.levels[r.team])}</h2>
      <p>${game.finish.map((s,i)=>escape(displayName(s))+' · '+places[i]).join('　')}${game.finish.length===2?'　另一方双下':''}</p>
      ${last?`<small class="last-finish">最后一手　${escape(displayName(last.seat))} · ${describe(last.move)}　${last.move.cards.map(label).join(' ')}</small>`:''}
      ${replay?'':`<div class="row">${btn('review-now',unified?'复盘':'逐手回放','glass')}${!unified&&game.record.actions.some(a=>a.actor==='human')?btn('report-now','整副复盘','glass'):''}${btn('next',next+icon('arrow'),'gold')}</div>${btn('mode','更换练习条件 '+icon('right',15),'mode-button')}`}</div>`;
  }
  const recent=game.history.filter(h=>h.trick===game.trick);
  const plays=[0,1,2,3].map(s=>{
    const a=recent.findLast(a=>a.seat===s);
    if(!a)return '';
    const m=a.move;
    return `<div class="played played-${s} ${a===recent.at(-1)?'latest':''}">${m?
       spread(m.cards,game.level,'played-cards',m.as)+'<small>'+describe(m)+'</small>':'<span class="pass">过</span>'}</div>`;
  }).join('');
  const isLead=game.owner===null;
  const note=game.history.length?(isLead?(game.history.findLast(a=>a.move)?.seat!==game.turn?'接风领出':'新一圈'):'第 '+game.trick+' 圈'):
    (game.record.last.length?game.resist?'抗贡':game.exchanges.length===2?'双贡':'单贡':'明牌 '+label(game.record.exposed));
  const preview=game===rewound,finish=justFinished(game);
  if(finish&&(preview||replay||paused||game.turn!==0)){
    const who=finish.seat===0?'你':positions[finish.seat];
    return `<div class="signal finish-signal" role="status"><small>已出完</small><b>${who} · ${places[game.finish.indexOf(finish.seat)]}</b></div>${plays}`;
  }
  const waiting=preview||!replay&&(paused||stepPace());
  const actionText=page==='history'?(game.pending.length?'等待还贡':escape(displayName(game.turn))+(isLead?'领出':'行动')):game.turn===0?(autoSeat&&!replay&&!preview?'托管中':isLead?'请你领出':'轮到你了'):'<span class="acting-name">'+escape(displayName(game.turn))+'</span>'+(replay||waiting?'行动':isLead?'领出':'思考中');
  return `<div class="signal"><small>${preview?'已回退':note}</small><b>${actionText}</b></div>${plays}`;
}
function outsideCounts(game) {
  if(G.counterData)return G.counterData(G.view(game,0));
  const left=Array(17).fill(8);left[16]=left[15]=left[0]=2;
  for(const c of game.hands[0].concat(game.history.flatMap(e=>e.move?.cards||[]))) {
    left[rank(c)]--;if(G.wild(c,game.level))left[0]--;
  }
  const rs=[16,15,game.level,0,...Array.from({length:13},(_,i)=>14-i).filter(r=>r!==game.level)];
  return {left,rs};
}
function tracker(game) {
  if(G.counterGrid){
    const advanced=prefs.counter==='advanced';
    const mode=advanced?'简单':'高级';
    return `<section class="tracker count-shell">${G.counterGrid(G.view(game,0),advanced)}
      <div class="count-tools">
      ${btn('counter-mode',mode,'count-tool',tooltip('切换为'+mode+'记牌器'))}
      ${btn('flush','同花顺','count-tool',tooltip('按花色查看同花顺'))}
      ${btn('counter',icon('close',15),'count-tool count-close',tooltip('收起记牌器'))}
      </div></section>`;
  }
  const {left,rs}=outsideCounts(game);
  return `<div class="tracker" title="另外三家手里的牌张合计。级牌含红桃，配单列，按实际牌面统计。"><span>外面<br>剩余</span>${rs.map(r=>`<div class="${!left[r]?'gone':r===0||r===game.level?'hot':''}"><small>${r===0?'配':face(r)}</small><strong>${left[r]}</strong></div>`).join('')}${btn('flush','同花顺 '+icon('right',14),'flush-open',tooltip('按花色查看同花顺'))}${btn('counter',icon('close',15),'plain',tooltip('收起记牌器'))}</div>`;
}

function counterGame(){
  if(page==='history')return G.restore(g.record,historyAt);
  if(page==='replay')return concealed()||openingTurn()||openHands?null:G.restore(review,Math.max(0,index));
  if(page==='table'&&(phase==='playing'||rewound))return rewound||g;
  return null;
}
function counterDetail(action){
  const game=counterGame();
  if(!game)return;
  const [seat,column]=action.slice('counter-cell-'.length).split('-').map(Number);
  const info=G.counterDetails(G.view(game,0),seat,column);
  if(info)openBox(info.title,info.html+btn('close','回到牌桌','green main'));
}
function flushDialog(){
  const game=counterGame();
  if(!game)return;
  const {counts,wilds,runs}=G.flushCounter(game);
  const ranks=Array.from({length:13},(_,i)=>i+2);
  const suitNames=['黑桃','红桃','梅花','方块'];
  const key=i=>i===1||i===3?' crimson':'';
  const state=x=>!x.possible?'已断':x.need?'用 '+x.need+' 配':'已齐';
  const cardFace=(s,r)=>suits[s]+face(r);
  const start=runs.find(x=>x.missing.length&&x.possible)||runs.find(x=>!x.possible)||runs[0];
  openBox('同花顺记牌器',`<div id="flush-panel"></div>
    <p class="flush-help">先找同花色中剩 <b>0</b> 张的点数，再数连续五张里有几个缺口。外面的配不够补，这条同花顺就断了。只看三家合计，牌齐也可能分在不同人手里。</p>
    ${btn('close','回到牌桌','green main')}`,null,true);
  const panel=modal.querySelector('#flush-panel');
  function paint(run){
    const s=run.suit;
    const cells=counts.map((row,i)=>`<button type="button" class="suit-count${key(i)}" data-suit="${i}" aria-pressed="${i===s}" aria-label="${suitNames[i]}">
      <b>${suits[i]}</b>${ranks.map(r=>`<span class="${row[r]?'':'missing'} ${i===s&&run.ranks.includes(r)?'inside':''} ${i===1&&r===game.level?'is-wild':''}">${row[r]}</span>`).join('')}</button>`).join('');
    const options=runs.map((x,i)=>x.suit===s?`<button type="button" data-run="${i}" class="${x.possible?x.need?'need-wild':'complete':'broken'}" aria-pressed="${run===x}"><b>${face(x.ranks[0])}–${face(x.ranks[4])}</b><span>${state(x)}</span></button>`:'').join('');
    const faces=run.ranks.map(r=>`<b class="face-token${key(s)} ${counts[s][r]?'':'absent'}">${cardFace(s,r)}</b>`).join('');
    panel.innerHTML=`<div class="flush-head">外面剩余 · 点击花色切换<b>♥${face(game.level)} 配　${wilds} 张</b></div>
      <div class="suit-matrix"><div><span></span>${ranks.map(r=>'<b>'+face(r)+'</b>').join('')}</div>${cells}</div>
      <div class="flush-head"><strong class="${key(s)}">${suits[s]} ${suitNames[s]}</strong>点一组看缺哪几张</div>
      <div class="run-options">${options}</div>
      <div class="flush-detail"><div>${faces}</div><p>${G.flushQuestion(game,runs.indexOf(run)).note}</p></div>`;
  }
  panel.onclick=e=>{
    const choice=e.target.closest('button');
    if(!choice)return;
    if(choice.dataset.run)paint(runs[+choice.dataset.run]);
    else if(choice.dataset.suit){
      const n=Number(panel.querySelector('[data-run][aria-pressed=true]').dataset.run)%10;
      paint(runs[10*Number(choice.dataset.suit)+n]);
    }
  };
  paint(start);
}

function choices(){
  if(!selection.length||selection.length>10)return [];
  // The same five cards can also name an ordinary straight or a different
  // flush. Keep the declaration visible in the finder until the user edits it.
  if(flushPick)return G.beats(flushPick.move,g.target,g.level)?[flushPick.move]:[];
  return G.classify(selection,g.level).filter(m=>G.beats(m,g.target,g.level));
}
function flushPreview(playable){
  const {move:m,index,total}=flushPick, suit=suits[m.suit];
  const fill=m.as.flatMap((r,i)=>G.wild(m.cards[i],g.level)?[suit+face(r)]:[]);
  return `<span role="status">${suit}${face(m.rank-4)}–${face(m.rank)} · ${index+1}/${total}${fill.length?' · 配作 '+fill.join(' '):''}${playable?'':' · 压不过'}</span>`+
    btn('clear-flush',icon('close',16),'clear-flush',tooltip('取消选择'));
}
function decisions(){
  if(exchanging()){
    const ok=selection.length===1&&exchangeOptions().includes(selection[0]);
    return btn('give','确认'+(phase==='pay'?'进贡':'还贡')+(ok?'　'+label(selection[0]):''),'gold',disabled(!ok));
  }
  if(phase!=='playing')return '';
  const cancel=btn('auto','取消托管','glass cancel-auto');
  const takeOver=btn('table-auto',icon('bot',18)+'托管','glass table-auto',
    tooltip('托管本副，由当前陪练替你出牌，随时可以取消'));
  if(paused){
    const f=justFinished(g);
    const lead=f?`<div class="detail finish-stop" role="status">${escape(displayName(f.seat))}已出完 · ${describe(f.move)}</div>`:'';
    return lead+btn('pause',icon('play')+'继续对局','gold')+(autoSeat?cancel:g.hands[0].length?takeOver:'');
  }
  if(autoSeat){
    const status=autoSeat==='last'&&g.hands[0].length?'最后一张 · 自动托管中':bots[actorError?'advanced':prefs.strength]+' 托管中';
    return `<span class="auto-state" role="status">${icon('bot',18)}${status}</span>`+cancel;
  }
  if(stepPace()&&g.turn!==0)return (g.hands[0].length?takeOver:'')+btn('ai-step',icon('right')+'下一手 · '+positions[g.turn],'gold',tooltip('下一手，仅让'+positions[g.turn]+'行动一次（→）'));
  if(!g.hands[0].length)return btn('speed',prefs.speed<=250?'正常速度':'快速看完','glass');
  const turn=g.turn===0, moves=choices();
  const reason=()=>{
    if(selection.length<=10&&G.classify(selection,g.level).length)return '压不过桌面牌';
    return layoutFor(g).groups.mode(selection)==='ungroup'?'不能一起出，可拆回再选':'可分组，暂不能出牌';
  };
  let detail=flushPick?flushPreview(moves.length>0):selection.length ? !moves.length?reason():
    moves.length>1?btn('cycle',describe(moves[selectedMove]||moves[0])+' · 切换 '+(selectedMove+1)+'/'+moves.length,'cycle'):describe(moves[0]):'';
  if(hint)detail=(hintIdx<=1?'推演建议':'其他选法')+' · '+(hint==='pass'?'过牌':detail);
  return `${detail?'<div class="detail">'+detail+'</div>':''}
    ${takeOver}${btn('pass','不出','glass',disabled(!turn||!g.target))}
    ${btn('hint',icon('idea')+'提示','glass',disabled(!turn))}
    ${btn('play','出牌','gold',disabled(!turn||!moves.length))}`;
}
// Keep an independent, read-only playhead on the live table. The original
// game, including any unplayed card selection, stays intact until confirmation.
function rewindControls(game){
  const at=game.history.length, last=game.history.at(-1);
  const played=last?positions[last.seat]+' '+describe(last.move):'开局';
  return `<div class="detail rewind-caption" role="status">第 ${at} / ${g.history.length} 步　${played}</div>
    <div class="rewind-actions">
      ${btn('rewind-mine','上次我出牌前','glass',disabled(!game.history.some(a=>a.seat===0&&a.actor==='human')))}
      ${btn('rewind-latest','回到最新','glass')}
      ${btn('rewind-play','从这里重打','gold')}
    </div>`;
}
function movePlayhead(at){
  if(page!=='table'||modal.open||!['playing','ended'].includes(phase)||at<0||at>g.history.length)return;
  stopTimer();drag=null;
  if(at===g.history.length){
    rewound=null;
    // Reaching the latest position with → should never skip the next AI.
    if(!g.result&&(g.turn!==0||autoSeat)&&!stepPace())paused=true;
  }else rewound=G.restore(g.record,at);
  render();
}
function replayFromHere(confirm){
  if(!rewound||page!=='table'||rewound.record!==g.record)return;
  const at=rewound.history.length, saved=records.some(r=>r.id===g.record.id);
  if(!confirm){
    const status=saved?'已保存的原谱会保留。':'原局还没保存，重打后将舍弃后面的进度。';
    return openBox('从这里重打？',`<p>回到第 ${at+1} 步，轮到${escape(displayName(rewound.turn))}。${status}本副仍按「${saveLabels[saving]}」处理。</p>
      <div class="row foot">${btn('close','取消','soft')}${btn('rewind-ok','确认重打','green')}</div>`);
  }
  const next=G.resumeAt(g.record,at,saved);
  const edits=arrangements.get(g.record);
  if(edits)arrangements.set(next.record,new Map([...edits].filter(([step])=>step<=at)));
  modal.close();stopTimer();resetChoice();
  if(series&&g.result?.team===0)series.wins=Math.max(0,series.wins-1);
  g=next;rewound=null;autoSeat=false;paused=false;phase='playing';lastQuizStep=at;
  persist();render();
}
function table(game,replay=false){
  const r=game.record;
  const live=page==='history';
  const hand=sorted(game.hands[0],game.level);
  const preview=game===rewound;
  const interactive=!preview&&!replay&&(canArrange()||exchanging())&&!autoSeat&&!paused;
  const selectable=exchanging()&&!replay?exchangeOptions():null;
  const myCards=!replay&&!selectable?organizedHand(game,interactive):spread(hand,game.level,'hand'+(selectable?' returning':''),[],interactive,selectable);
  const levelText='本局打 '+face(game.level);
  const openingText=openingKind(game)+' · '+(game.exchanges.length?'查看进还贡':'查看开局');
  const infoLabel=`<div class="round"><div><small>${r.drill?'专项 '+r.number+(!replay&&series?'/'+series.limit:''):'第 '+r.number+' 副'}</small><b class="round-level">${levelText}</b></div>
    <div><span>我方 <b>${face(game.levels[0])}</b></span><span>对方 <b>${face(game.levels[1])}</b></span></div>
    ${replay&&openingTurn()&&concealed()?'':(phase!=='ready'&&phase!=='pay')||replay?btn('opening',openingText+icon('down',13),'open-deal',tooltip(openingText+'和先出顺序')):''}</div>`;
  const rewindButton=btn('rewind',icon('undo',15)+'回退','glass slim rewind-btn',tooltip('回退一步（←）')+' '+disabled(!game.history.length));
  const menu=preview?`<div class="pace-controls">${rewindButton}${btn('rewind-next','前进'+icon('right',15),'glass slim',tooltip('前进一步（→）'))}</div>`:
    live?btn('back-table','回到实战','gold slim'):replay&&concealed()?'':replay?btn('all',openHands?'切换本人视角':'查看四家手牌','glass slim'):
    btn('bot',icon('bot')+bots[actorError?'advanced':prefs.strength]+' 陪练 '+icon('down',14),'glass slim')+
    (phase==='ended'?(saving==='off'&&!records.some(x=>x.id===r.id)?btn('save-once','保存本副','glass slim'):''):btn('redeal',icon('refresh',15)+'换一副','glass slim redeal'))+
    (phase==='playing'||phase==='ended'?`<div class="pace-controls">${rewindButton}${phase==='playing'?btn('pause',icon(paused?'play':'pause'),'glass circle',tooltip(paused?'继续':'暂停')):''}</div>`:'');
  const counterReady=live||page==='replay'&&!concealed()&&!openingTurn()&&!openHands;
  const showCounter=!!(G.counterGrid&&(preview||counterReady));
  const tracked=prefs.counter&&(showCounter||!replay&&(phase==='playing'||preview));
  const counterSwitch=btn('counter','记牌器 <i class="switch '+(prefs.counter?'on':'')+'"></i>','rail-btn counter-switch',
    `aria-pressed="${!!prefs.counter}" `+tooltip(prefs.counter?'收起记牌器':'显示记牌器'));
  const marked=r.marks.includes(game.history.length);
  const cardsShown=openHands&&replay&&!live?`<div class="all-hands">${[3,2,1].map(s=>`<div><b><span title="${escape(displayName(s))}">${escape(displayName(s))}</span> · ${game.hands[s].length}</b>${spread(sorted(game.hands[s],game.level),game.level,'mini')}</div>`).join('')}</div>`:'';
  return `<div class="felt theme-${appearance.theme} ${tracked?'tracked':''} ${replay?'replay':''} ${tracked&&G.counterGrid?(prefs.counter==='advanced'?'count-advanced':'count-simple'):''}">
    ${appearance.theme==='jade'?G.landscape():''}<div class="inlay"></div>
    <div class="arena">${infoLabel}<div class="table-menu">${menu}</div>
    ${[1,2,3].map(s=>seat(game,s,replay)).join('')}
    <div class="ground">${center(game,replay)}</div></div>
    ${cardsShown}
    ${tracked?tracker(game):''}
    <div class="actions">${preview?rewindControls(game):replay?timeline(game):decisions()}</div>
    <div class="hand-area">${hand.length?myCards:'<span class="empty-hand">'+info(game,0,true)+' · 已出完</span>'}</div>
    <div class="rail"><div class="hand-label"><strong class="hand-level">本局打 <b>${face(game.level)}</b></strong> <span aria-label="我的手牌 ${hand.length} 张">${hand.length} 张</span></div>
    <div class="sort">${btn('sort',icon('swap',15)+({point:'按点数',amount:'按张数',suit:'按花色'}[prefs.sort]),'rail-btn',tooltip('切换理牌顺序'))}</div>
    ${interactive&&phase==='playing'&&hand.length?btn('find-flush',icon('star',15)+'找同花顺','rail-btn find-flush',tooltip('找同花顺，再点切换下一组')):''}
    ${!replay&&canArrange()&&hand.length?groupButton():''}
    <div class="rail-end">${preview?'<b class="history-tag">回退中 · 实战已暂停</b>':live?'<b class="history-tag">回放中 · 实战已暂停</b>':replay?btn('branch',icon('refresh',16)+(openingTurn()?'重新选贡牌':'从这里重打'),'rail-btn',disabled(!!game.result)):
      (phase==='playing'&&g.turn===0&&!autoSeat?btn('ask',aiButton(),'rail-btn live-ask'):'')+
      btn('mark',icon('flag',16)+(marked?'已标记':'标记此手'),'rail-btn '+(marked?'on':''),disabled(phase!=='playing'))+
      btn('quiz',icon('aim',16)+'记牌自测','rail-btn',disabled(phase!=='playing'))+
      (phase!=='ready'&&phase!=='pay'?btn('history',icon('archive',16)+'回放','rail-btn history-btn',tooltip('回放本局已出牌和开局')):'')+
      counterSwitch}
      ${showCounter?counterSwitch:''}
    </div></div></div>`;
}
// In the personal list the table stops just BEFORE the selected decision.
// In the full log index remains the number of actions already played.
// The live history has its own playhead. Never attach the full review's
// hands, advice, export or branch controls to a running game.
let historyAt=0;
function liveHistory(){
  const game=G.restore(g.record,historyAt);
  const exits=new Map(g.finish.filter(s=>!g.hands[s].length).map(s=>
    [g.history.findLastIndex(a=>a.seat===s&&a.move),places[g.finish.indexOf(s)]]));
  const log=g.history.map(({seat,move,trick},i)=>{
    const divider=i===0||g.history[i-1].trick!==trick?`<div class="trick-no">第 ${trick} 圈</div>`:'';
    const cards=move?.cards.map((c,j)=>faceToken(c)+(G.wild(c,g.level)&&move.as[j]!==g.level?'作'+face(move.as[j]):'')).join(' ')||'';
    const rankTag=exits.has(i)?`<em class="exit-tag">${exits.get(i)} · 出完</em>`:'';
    const row=`<small>${i+1}</small><b>${escape(displayName(seat))}</b><span>${describe(move)} ${rankTag}</span>${cards?`<div>${cards}</div>`:''}`;
    return divider+btn('jump-'+(i+1),row,'history-row '+(i+1===historyAt?'current':''),`aria-current="${i+1===historyAt?'step':'false'}"`);
  }).join('');
  const count=g.history.length;
  return `<main class="live-layout">${table(game,true)}
    <aside class="log live-log">
    <div class="live-title"><b>本局回放</b><small>${count} 步 · 仅显示公开记录</small></div>
    ${openingSummary(game)}
    <div class="steps">${btn('jump-0','回到开局 · '+openingKind(game),'history-row first-row '+(!historyAt?'current':''))}
      ${log||'<p class="history-empty">还没有人出牌。<br>出牌和过牌都会按圈记录在这里。</p>'}
    </div>
    <div class="log-bottom">${btn('back-table','回到实战 '+icon('arrow',16),'green')}</div></aside>
    </main>`;
}
// Opening decisions precede action 1. Never shift a saved move, note, or
// analysis index. In the personal list -1 is reserved for this extra row.
function myExchange(){
  return review?.exchanges?.find(x=>x.back!=null&&(x.from===0||x.to===0));
}
function openingTurn(){return selectedStep()===0&&!!myExchange()}
const exchangeCache=new WeakMap();
function exchangeDecision(){
  const p=myExchange(),pay=p.from===0;
  const sent=pay?p.card:p.back,received=pay?p.back:p.card;
  let analysis=exchangeCache.get(review);
  if(!analysis){
    analysis=G.exchangeAnalysis(review.initial[0],review.level,{pay,sent,received});
    if(analysis)exchangeCache.set(review,analysis);
  }
  return {pay,verb:pay?'进贡':'还贡',sent,received,analysis};
}
function exchangeAdvice(){
  const {pay,verb,sent,received,analysis:a}=exchangeDecision();
  if(!a)return;
  autoplay=false;
  const rows=a.rows.map(x=>`<tr class="${x.id===sent?'real':''}">
    <td>${faceToken(x.id)}${x.id===sent?'<small>实战</small>':''}${x===a.best&&a.rows.length>1?'<small>参考</small>':''}</td>
    <td>${x.reason}</td><td>${x.max} 副</td><td>${x.turns==null?'—':x.turns+' 手'}</td></tr>`).join('');
  openBox(verb+'分析 · 打 '+face(review.level),`<div class="analysis-body">
    <p class="desc">${pay?'只看送牌前的 27 张牌，无法预知对方还什么。':'已收到 '+label(received)+'。只能从原手牌选，逐一对比换完后的 27 张。'}</p>
    <table class="exchange-table"><thead><tr><th>${verb}</th><th>余牌变化</th><th>同花顺</th><th>最少</th></tr></thead><tbody>${rows}</tbody></table>
    <p class="desc">本地策略先看能否保住炸弹和同花顺，再比较配牌、同花顺选法及余牌结构。相同牌面合并显示。同花顺按不重复用牌的最多副数计算。最少手数假设每次都能领出，未算出时留空。各项只供对照。</p>
    <div class="row foot">${btn('close','返回','soft')}${unified?'':btn('ask',aiSource()?'追问 '+aiSource():'复制提问','green')}</div></div>`,null,true);
}
function exchangePanel(){
  const {pay,verb,sent,received,analysis:a}=exchangeDecision();
  const {rows,actual,best,verdict,same}=a;
  const prior=shownReview()?.notes.get(0);
  const different=actual!==best&&!same;
  const metrics=x=>'同花顺最多 '+x.max+' 副'+(x.turns==null?'':' · 最少 '+x.turns+' 手');
  const rule=pay?'进最大的非逢人配牌。只分析送走后剩的 26 张，未计事后收到的还牌。':'按牌力还不大于 10 的原手牌，没有则还最小牌。对照已算上收到的 '+label(received)+'。';
  return `<aside class="insights"><div class="insight-body">
    <div class="comment-title">开局 · 我的${verb}<em class="pill ${a.risk?'risk':'tip'}">${verdict}</em></div>
    <div class="comment-caption">实际交换</div><p class="comment-copy">${verb} ${faceToken(sent)}　收到 ${faceToken(received)}</p>
    ${deepText(0,prior)}<section class="exchange-brief"><b>本地牌型分析</b>
      <p>${actual.reason}</p><small>${metrics(actual)}</small>
      ${different?`<p>可比较${pay?'进':'还'} ${faceToken(best.id)}，${best.reason}</p><small>${metrics(best)}</small>`:
        rows.length===1?'<p>按规则只有这一种牌面可选。</p>':'<p>这张牌符合本地策略的优先选择。</p>'}
    </section>
    <div class="comment-caption">当时可选 · ${rows.length} 种牌面</div>
    <div class="exchange-options">${rows.map(x=>`<span class="${x===actual?'chosen':''}">${faceToken(x.id)}</span>`).join('')}</div>
    <p class="desc">${rule}${pay&&review.tributeCard==null?'这副牌由程序自动进贡。':''}</p>
    <div class="row exchange-more">${btn('opening','全部进还贡','soft')}${btn('branch','重新选择'+verb,'soft')}</div></div>
    <div class="log-bottom">${stepControls(0,btn('exchange-advice',verb+'分析','soft'))}</div></aside>`;
}
function exchangeReportRow(){
  if(!myExchange())return '';
  const {verb,sent,analysis:a}=exchangeDecision();
  if(!a)return '';
  const c=shownReview()?.notes.get(0);
  return btn('inspect-exchange',`<span>开局 · ${verb}</span><span class="report-move"><b>实战 ${label(sent)}${a.same?'':'　参考 '+label(a.best.id)}</b><small>${a.actual.reason}</small></span>
    <em class="pill ${a.risk?'risk':'tip'}">${a.verdict}</em>${icon('right',16)}${c?`<span class="quote"><b>${sourceLabel(0)}</b>${G.lessonHTML(c,'excerpt')}</span>`:''}`,'report-item exchange-item'+(a.risk?' grade-risk':''));
}
function visibleTurns(){
  if(focusList==='issues')return issueRows();
  return focusList==='choices'?inspection.filter(r=>r.legalCount>1):inspection;
}
function showExchange(){
  return focusList!=='issues'&&myExchange()&&(focusList!=='choices'||exchangeDecision().analysis?.rows.length>1);
}
function cursor(){
  if(page==='history')return historyAt;
  return focusList?visibleTurns().findIndex(d=>d.at===index)+(showExchange()?1:0):index;
}
function endOfList(){return page==='history'?g.history.length:focusList?visibleTurns().length-(showExchange()?0:1):review.actions.length}
function seek(pos){
  pos=Math.max(0,Math.min(endOfList(),pos));
  if(page==='history'){historyAt=pos;return}
  index=focusList?(visibleTurns()[pos-(showExchange()?1:0)]?.at??-1):pos;
}
function timeline(){
  const n=endOfList(),pos=cursor(), offset=page==='replay'&&focusList&&!showExchange()?1:0;
  return `<div class="timeline">${btn('first',icon('first'),'plain',disabled(!pos)+' '+tooltip(offset?'首次决策':'初始手牌'))}
    ${btn('prev',icon('left'),'plain',disabled(!pos)+' '+tooltip('上一手 ↑ 或 ←'))}
    ${btn('autoplay',icon(autoplay?'pause':'play',16),'gold circle',disabled(!n)+' '+tooltip('播放或暂停'))}
    ${btn('next-step',icon('right'),'plain',disabled(pos>=n)+' '+tooltip('下一手 ↓ 或 →'))}
    ${btn('last',icon('last'),'plain',disabled(pos>=n)+' '+tooltip('最后一手'))}
    <input type="range" id="scrub" min="0" max="${n}" value="${pos}" aria-label="回放进度"><span>${pos+offset} / ${n+offset}</span></div>`;
}

let codexSession='',focusList=false,inspection=[],analysisRun=0;
const severity={error:'明确失误',risk:'风险',tip:'建议',good:'好牌'};
function gradeFor(row){
  if(!lan)return G.assess(row);
  const grade=G.reviewGrade(row);
  if(!G.tutorial||!review||!inspection.includes(row)||row.legalCount<2||warning(grade.kind))return grade;
  const lesson=G.tutorial.atStep(review,row);
  if(!lesson||lesson.priority<80)return grade;
  return {...grade,kind:'risk',label:lesson.proof?'收官提醒':'战术提醒',
    reason:lesson.proof?'有一条可以保二游的备选路线。展开下方推演查看成立条件。':'值得对照另一种选择，下面列出了具体用牌和代价。'};
}
const critical=k=>k==='error'||k==='problem';
const warning=k=>critical(k)||k==='risk';
function priority(decisions){
  return decisions.find(d=>gradeFor(d).kind==='error')||
    decisions.filter(d=>gradeFor(d).kind==='problem').sort((a,b)=>
      (gradeFor(b).policyGap||b.gap||0)-(gradeFor(a).policyGap||a.gap||0))[0]||
    decisions.find(d=>d.marked)||decisions.find(d=>gradeFor(d).kind==='risk')||
    decisions.find(d=>gradeFor(d).kind==='tip')||decisions[0];
}
function verdict(n){
  return n?`<em class="pill ${n.kind}">${severity[n.kind]}</em>`:'';
}
function badge(assessment){
  const {kind,label}=assessment;
  return kind==='normal'||kind==='forced'?'':`<em class="pill ${kind}">${escape(label)}</em>`;
}
function selectedStep(){return focusList?index+1:index}
function selectedRow(){return inspection.find(d=>d.at===selectedStep()-1)}
function impactText(grade){
  const {change,metric}=grade;
  if(change==null||!grade.alt||Math.abs(change)<0.001)return '';
  const diff=metric==='net'?Math.abs(change).toFixed(2)+' 级':(Math.abs(change)*100).toFixed(1)+' 个百分点';
  return (metric==='head'?'我方头游率':metric==='safe'?'避免双下概率':'平均净升级')+
    '比备选'+(change>0?'低 ':'高 ')+diff;
}
function navRow(row){
  if(page==='replay'&&masked&&(row.at!==index||concealed())){
    const current=row.at===index;
    const title=current?'轮到你了':row.at>index?'待揭开':describe(row.move);
    return btn('focus-'+row.at,`<span class="focus-line"><small>${row.at+1}</small><b>${title}</b></span>`,
      'focus-item covered-turn'+(current?' current':''),'aria-current="'+(current?'step':'false')+'"');
  }
  const {at,move,marked}=row,grade=gradeFor(row);
  const info=hasPolicy?policySummary(row):impactText(grade);
  return btn('focus-'+at,`<span class="focus-line"><small>${at+1}</small><b>${describe(move)}</b>${review.actions[at].actor.startsWith('auto-')?'<small>托管</small>':''}${(shownReview()?.sources?.has(at+1)||shownReview()?.wholeNotes?.has(at+1))?'<em class="deep-flag">AI</em>':''}${marked?icon('flag',13):''}${badge(grade)}</span>
    ${info&&(hasPolicy||warning(grade.kind))?`<small class="diff${differs(row)?' differs':''}">${info}</small>`:''}`,
    'focus-item grade-'+grade.kind+(at===index?' current':''),`aria-current="${at===index?'step':'false'}"`);
}
function stepRows(){
  const ex=showExchange()?exchangeDecision():null;
  const opening=ex?'开局 · 我'+ex.verb+' '+label(ex.sent):'发牌后 · 开局';
  if(focusList)return (ex?btn('jump-0',opening,'log-step exchange-row '+(openingTurn()?'current':'')):'')+visibleTurns().map(navRow).join('');
  const mine=new Map(inspection.map(row=>[row.at,row]));
  return btn('jump-0',opening,'log-step '+(index===0?'current':''))+
    review.actions.map((a,i)=>allStep(a,i,mine.get(i))).join('');
}
function allStep(a,i,row){
  const grade=row?gradeFor(row):null;
  const tag=lan&&grade&&warning(grade.kind)?badge(grade):'';
  return btn('jump-'+(i+1),`<small>${i+1}</small><b title="${escape(displayName(a.seat))}">${escape(displayName(a.seat))}</b><span>${describe(a.move)}${tag}</span>${review.marks.includes(i)?icon('flag',14):''}`,
    'log-step '+(i+1===index?'current ':'')+(grade?'grade-'+grade.kind:''),
    tooltip((grade?grade.label+' · ':'')+(a.move?a.move.cards.map(label).join(' ')+' · ':'')+(bots[a.actor]||a.actor.startsWith('auto-')&&'托管'||'真人')+(a.ms?' · '+(a.ms/1000).toFixed(1)+' 秒':'')));
}
function reviewScore(){
  const n=inspection.filter(d=>critical(gradeFor(d).kind)).length;
  const risks=inspection.filter(d=>gradeFor(d).kind==='risk').length;
  const pending=hasPolicy&&inspection.some(d=>!d.policy);
  const issues=inspection.filter(d=>warning(gradeFor(d).kind));
  const differences=inspection.filter(differs);
  if(lan&&issues.length)return `<span class="review-counts" title="${escape(G.reviewLegend)}"><b>${n} 重点</b> · <strong>${risks} 提醒</strong></span>${btn('next-issue','看重点 '+icon('right',12),'text-link')}`;
  if(!issues.length&&differences.length)return `<span>${differences.length} 手与首选不同</span>${btn('next-diff','看分歧 '+icon('right',12),'text-link')}`;
  return `<span>${n} 问题手 · ${risks} 风险</span>${issues.length?btn('next-issue','看重点 '+icon('right',12),'text-link'):pending?'评估中…':hasPolicy?'模型复盘':'规则复盘'}`;
}
function decisionSwitch(){
  if(!lan||!focusList)return '';
  const count=inspection.filter(r=>r.legalCount>1).length+Number(!!myExchange()&&exchangeDecision().analysis?.rows.length>1);
  return btn('review-choices','只看有选择的手 · '+count,'choice-filter',disabled(!count)+' aria-pressed="'+(focusList==='choices')+'"');
}
function reviewControls(game) {
  const lead=game.record.exposed!=null?displayName(game.first)+' 抓到明牌 '+label(game.record.exposed):exchangeInfo(game);
  return `<aside class="log"><div class="log-top">${btn('show-library',icon('left',16)+'牌谱','plain')}${review.result?btn('share-step','分享码','plain share-step',tooltip('分享整副牌并定位到当前一步')):''}${btn('download',icon('save'),'plain',tooltip('导出含四家手牌的 JSON'))}</div>
    <div class="report-head">
    <label class="perspective">复盘视角<select id="review-seat" aria-label="复盘视角">${reviewRoster.map((name,s)=>`<option value="${s}" ${s===reviewSeat?'selected':''}>${s===0&&roomInfo(reviewBase.id)?.observer?'房主':positions[s]}${name===defaultNames[s]?'':' · '+escape(name)}</option>`).join('')}</select></label>
    ${inspection.length?btn('report',icon('aim',16)+(lan?'整副复盘 · 拆牌与重点':'整副复盘 · 走势与重点'),'whole-action'):''}
    <div class="switcher">${btn('review-focus',(reviewSeat?'只看'+positions[reviewSeat]+' ':roomInfo(reviewBase.id)?.observer?'只看房主 ':'只看我 ')+inspection.length,focusList?'chosen':'',disabled(!inspection.length))}
        ${btn('review-steps','全部出牌',!focusList?'chosen':'')}</div>
    ${decisionSwitch()}${focusList?`<div class="scoreline">${reviewScore()}</div>`:`<small>${escape(lead)}</small>`}</div>
    <form id="step-picker"><label>第 <input type="number" min="0" max="${review.actions.length}" value="${selectedStep()}" required aria-label="全局步数"> / ${review.actions.length} 步</label><button type="submit">跳转</button></form>
    <div class="steps">${stepRows()}</div>
    <div class="step-nav">${btn('prev','↑ 上一手','plain',disabled(!cursor()))}${btn('next-step','↓ 下一手','plain',disabled(cursor()>=endOfList()))}</div></aside>`;
}
const personal=Object.create(null),writing=new Map();
let noteSession='';
function noteKey(id,step){return 'note.'+id+'.'+step}
function noteText(id,step){
  return read(noteKey(id,step),personal[id]?.[step]??'');
}
function noteStatus(id,step,msg){
  const status=app.querySelector('.note-status');
  if(status&&reviewBase?.id===id&&step===selectedStep())status.textContent=msg;
}
function saveWriting(id,step,text){
  if(removed.has(id))return;
  if(saving==='off'&&id===g.record.id&&!records.some(r=>r.id===id)){
    (personal[id]??={})[step]=text;
    noteStatus(id,step,'仅本次查看期间保留');return;
  }
  const key=noteKey(id,step), saved=put(key,text);
  (personal[id]??={})[step]=text;
  if(!local||!noteSession){
    desktopSaved(key,false);
    noteStatus(id,step,saved?'已存到浏览器':'存储空间不足');
    return;
  }
  // Stage edits immediately for reloads, then serialize per-step updates.
  let entry=writing.get(key);
  if(!entry){entry={chain:Promise.resolve()};writing.set(key,entry)}
  clearTimeout(entry.timer);
  noteStatus(id,step,'保存中…');
  entry.text=text;
  entry.flush=()=>{
    clearTimeout(entry.timer);entry.flush=null;
    entry.chain=entry.chain.then(async()=>{
      try{
        const res=await fetch('/api/note',{method:'POST',headers:{'Content-Type':'application/json','X-Table-Session':noteSession},
          body:JSON.stringify({id,step,text}),keepalive:true,signal:AbortSignal.timeout(10000)});
        if(!res.ok||!(await res.json()).ok)throw Error();
        if(entry.text===text&&!entry.flush){
          desktopSaved(key,true);
          if(read(key,null)===text)forget(key);
          noteStatus(id,step,'已保存');
        }
      }catch{if(entry.text===text){
        desktopSaved(key,false);
        noteStatus(id,step,saved?'暂存于浏览器':'未保存，请复制备份');
      }}
    });
  };
  entry.timer=setTimeout(entry.flush,400);
}
app.addEventListener('input',e=>{
  if(e.target.id==='my-note')saveWriting(reviewBase.id,selectedStep(),e.target.value);
});
app.addEventListener('focusin',e=>{
  if(e.target.id==='my-note'&&autoplay){
    stopTimer();autoplay=false;app.querySelector('.actions').innerHTML=timeline();
  }
});
app.addEventListener('focusout',e=>{
  if(e.target.id==='my-note')writing.get(e.target.dataset.key)?.flush?.();
});
window.addEventListener('pagehide',()=>{for(const edit of writing.values())edit.flush?.()});
function noteBox(step){
  const value=noteText(reviewBase.id,step);
  const status=value?(read(noteKey(reviewBase.id,step),null)!=null?'已存到浏览器':'已保存'):'自动保存';
  return `<details class="note-box" ${value?'open':''}><summary>我的笔记 <small class="note-status">${status}</small></summary>
    <textarea rows="3" id="my-note" data-key="${escape(noteKey(reviewBase.id,step))}" maxlength="2000" placeholder="记下这手的想法…" aria-label="第 ${step} 步笔记">${escape(value)}</textarea></details>`;
}


let hasPolicy=false;
const signed=x=>!Number.isFinite(x)?'—':Math.abs(x)<.005?'0.00':(x>0?'+':'')+x.toFixed(2);
const preference=p=>p<.001?'&lt;0.1%':p>.999?'&gt;99.9%':(100*p).toFixed(1)+'%';
const relativeScore=x=>x<0&&x>-.005?'≈0':x.toFixed(2);
function requestPolicy(row,v) {
  if(row.policy)return Promise.resolve(row.policy);
  if(!row.request){
    const legal=G.moves(v.hand,v.level,v.target);
    row.request=api('policy',{...v,legal},25000).then(data=>{
      const ok=m=>G.legal({hands:{[v.seat]:v.hand},turn:v.seat,level:v.level,target:v.target},m);
      if(!ok(data.move)||!Array.isArray(data.choices)||!data.choices.every(x=>
        ok(x.move)&&Number.isFinite(x.score)&&x.probability>=0&&x.probability<=1))throw Error('模型返回无效');
      row.value=data.value;
      const {match}=G.policyMatch(data,row.move);
      row.choice=match?.probability;
      row.margin=match?.score;
      return row.policy=data;
    }).catch(()=>row.policy={error:true}).finally(()=>delete row.request);
  }
  return row.request;
}
function differs(row){
  return !!row.policy?.choices?.length&&G.policyMatch(row.policy,row.move).index>0&&
    (!lan||moveKey(row.move)!==moveKey(row.policy.move));
}
function policySummary(row){
  const p=row.policy;
  if(!p?.choices?.length)return '';
  const m=G.policyMatch(p,row.move);
  if(p.audit?.apply&&moveKey(row.move)===moveKey(p.move))return '与复核后的用牌一致';
  if(p.audit?.apply&&m.index===0)return '同强度炸弹 · 可省配';
  return m.index===0?'与首选一致':m.index>0?'实战第 '+(m.index+1)+' · 分差 '+relativeScore(m.match.score):
    m.similar?'同型异牌':'实战未入围';
}
function auditPanel(p){
  const a=p.audit;
  if(!a)return '';
  const message=a.apply?'陪练会改用':'另一种用牌';
  return `<div class="audit-note"><b>同强度炸弹 · ${a.apply?'保留逢人配':'保留原选择'}</b>
    <p>网络选了 ${escape(moveName(p.choices[0].move))}。${message} ${escape(moveName(a.move))}。</p>
    <p>${escape(a.reason)}</p>${a.facts.map(t=>'<p>'+escape(t)+'</p>').join('')}
    <small>只比较这两副炸弹的用牌。是否值得炸，仍要与过牌及其他接法比较。</small></div>`;
}
function policyPanel(row,full=false,opening=false){
  const p=row.policy;
  if(!p)return '<p class="pending">DanKS 正在评估出牌前的局面…</p>';
  if(p.error)return '<p class="pending">本手模型评估未完成。可继续看本地规则分析。</p>';
  const {top,match,similar,index:i}=G.policyMatch(p,row.move);
  const location=inspection.indexOf(row);
  const next=opening||location<0?null:inspection[location+1];
  const change=Number.isFinite(p.value)&&Number.isFinite(next?.policy?.value)?
    `<small>至第 ${next.at+1} 步　${signed(next.policy.value-p.value)}（含其他人的应对）</small>`:'';
  const heading=`<div class="policy-head"><b>本机 DanKS${opening?' · 假设你首出':''}</b><span>局面分 ${signed(p.value)}</span></div>${change}`;
  if(!top)return `<section class="policy-panel">${heading}<small>${row.forced?'要不起':'只有一种合法打法'}</small></section>`;
  const override=p.reason==='finish'&&moveKey(p.move)!==moveKey(top.move);
  const badge=opening?'':i===0?'与模型首选一致':match?'你的选择排第 '+(i+1)+'，偏好分差 '+relativeScore(match.score):
    similar?'实战用牌未入围，模型选了同牌型、同点数的另一组牌。':'实战未进这 '+p.choices.length+' 个候选，无法给出分差。';
  const list=p.choices.map((entry,j)=>{
    const actual=!opening&&i===j;
    return `<div class="policy-choice${actual?' actual':''}">
      <div><span>${j+1}</span><b>${escape(moveName(entry.move))}</b>${actual?'<em>实战</em>':''}</div>
      <div class="policy-bars"><span><i style="width:${100*entry.probability}%"></i></span>
        <strong>${preference(entry.probability)}</strong><small>${relativeScore(entry.score)}</small></div></div>`;
  });
  const fold=full?3:1;
  const visible=list.filter((_,j)=>j<fold||j===i);
  const rest=list.filter((_,j)=>j>=fold&&j!==i);
  return `<section class="policy-panel">
    ${auditPanel(p)}${heading}${badge?'<p>'+badge+'</p>':''}
    <div class="policy-legend">${p.audit?'网络原始排序':'出牌排序'} <span>偏好　　分差</span></div>
    ${visible.join('')}
    ${rest.length?'<details><summary>查看其余 '+rest.length+' 个候选</summary>'+rest.join('')+'</details>':''}
    ${override?'<p>本机陪练优先走完，会出 '+escape(moveName(p.move))+'。上方保留网络原始排序。</p>':''}
    <small>偏好按入围打法分配，不能当作胜率。分差以首选为 0，和局面分的单位不同。</small>
    ${full?'<small>局面分是出牌前的团队收益估值。分差来自模型给各打法的原始打分，不能用来推算出牌后能升几级。</small>':''}
  </section>`;
}
let practicePolicy=null;
function showOpeningPolicy(){
  const el=app.querySelector('#strength-policy'),opening=G.strengthHand?.();
  if(!el||!opening||!hasPolicy)return;
  const key=opening.level+'|'+opening.hand.join(',');
  if(practicePolicy?.key!==key)practicePolicy={key};
  const row=practicePolicy;
  const view={...opening,seat:0,owner:null,target:null,counts:[27,27,27,27],history:[]};
  el.innerHTML=policyPanel(row,true,true);
  requestPolicy(row,view).then(()=>{if(el.isConnected)el.innerHTML=policyPanel(row,true,true)});
}
function rateBar(title,value,n,other){
  return `<div class="rate-row"><small>${title}</small><div><i class="${other?'other':''}" style="width:${100*value/n}%"></i></div><b>${Math.round(100*value/n)}%</b></div>`;
}
function comparisonPanel(row,grade){
  if(row.candidates.length<2)return '';
  const i=grade.alt||1,other=row.candidates[i];
  const name=other?moveName(other):'过牌';
  const title=`<div class="other-play"><span>备选</span><b>${name}</b></div>`;
  if(!row.out)return title+'<p class="pending">'+(model?'请退出并重开桌面研习社以启用模型评分。':'本地策略备选。桌面版可显示 DanKS 评分。')+'</p>';
  const {samples:n,results}=row.out;
  if(n<24)return title+'<p class="pending">有效样本不足，可切换到真实手牌比较。</p>';
  const a=results[0],b=results[i],value=x=>row.defend?n-x.losses[2]:x.wins;
  const diff=(value(a)-value(b))*100/n;
  const metric=row.defend?'避免双下概率':'我方头游率';
  const same=diff===0;
  const unit=same?'持平':(diff<0?'低 ':'高 ')+Math.abs(diff).toFixed(1)+' 个百分点';
  return `<div class="compare-panel">${title}
    <div class="rate-caption">${metric} <strong>实战${unit}</strong></div>
    ${rateBar('实战',value(a),n,false)}${rateBar('备选',value(b),n,true)}
    <div class="net-caption">平均净升级　实战 ${fmt(a.net/n,'net')}　备选 ${fmt(b.net/n,'net')}</div>
    <small>同一局面 · ${n} 组暗牌推演，仅供参考</small></div>`;
}
const checkedCache=new WeakMap();
function turnRoutes(row,v,withPlay=false){
  // Cache independently. A preview with the "actual play" switch off
  // must not reuse a list built for the public comparison panel.
  if(!row)return G.checkedRoutes(v);
  let cache=checkedCache.get(row);
  if(!cache){cache={};checkedCache.set(row,cache)}
  const slot=withPlay?'actual':'blind';
  return cache[slot]??=G.checkedRoutes(v,withPlay?[row.move]:[]);
}
function localRoutes(row,v){
  if(!lan||row.legalCount<2)return '';
  const {plans,facts}=turnRoutes(row,v,true);
  if(!plans.length)return '';
  const examples=plans.map(p=>{
    const {action,text}=G.describeRoute(p,v.level);
    return `<div><b>${G.compareKey(row.move)===G.compareKey(p.move)?'实战 · ':''}${escape(action)}</b><br>${escape(text)}</div>`;
  });
  return `<details class="facts checked-routes"><summary>出牌后还剩什么？</summary>
    ${facts.map(t=>'<div>'+escape(t)+'</div>').join('')}
    <div>${escape(G.routeCaveat)}</div>${examples.join('')}</details>`;
}
function commentary(){
  const step=selectedStep(),a=review.actions[step-1],row=selectedRow();
  if(!a)return `<div class="comment-title">开局</div><p class="comment-copy">${escape(review.exposed!=null?displayName(review.first)+' 抓到明牌 '+label(review.exposed):exchangeInfo(G.begin(review)))}</p>`;
  const grade=row?gradeFor(row):null;
  const head=`<div class="comment-title"><span>第 ${step} 步 · ${escape(displayName(a.seat))}</span>${grade?badge(grade):''}</div>
    <div class="played-move">${describe(a.move)}</div>${a.move?`<div class="play-faces">${a.move.cards.map(label).join('　')}</div>`:''}
    ${grade?.reason?`<div class="review-why ${grade.kind}">${escape(grade.reason)}</div>`:''}`;
  if(!row)return head+`<p class="comment-copy">${escape(displayName(a.seat))}${a.move?'打出 '+describe(a.move):'选择过牌'}，还剩 ${G.restore(review,step).hands[a.seat].length} 张。</p>`;
  const modelNote=hasPolicy?policyPanel(row):'';
  const c=shownReview()?.notes.get(step);
  if(row.forced)return head+deepText(step,c)+(modelNote||'<p class="forced-text">要不起</p>');
  const note=row.notes[0], v=G.view(G.restore(review,row.at));
  const best=row.policy?.audit?.apply?row.policy:row.policy?.choices?.[0];
  const alt=best&&moveKey(best.move)!==moveKey(row.move)?best.move:row.candidates[grade.alt||1];
  const facts=G.routeFacts(v,[row.move,alt]);
  let explanation=note?.reason||G.explain(v,row.move,alt);
  if(!row.at&&!v.target&&!note&&alt&&G.moveCost(v,alt)){
    const keep=row.candidates.slice(1).find(m=>m&&m!==alt&&m.type==='straight'&&!G.moveCost(v,m));
    if(keep)explanation+=' 想保留炸弹，还可比较'+moveName(keep)+'。';
  }
  return head+deepText(step,c)+teachingAside(row,v)+localRoutes(row,v)+modelNote+`<div class="comment-caption">本地规则分析</div>
    <p class="comment-copy">${escape(explanation)}</p>
    ${facts.length?`<details class="facts route-facts"><summary>记牌与牌型对比</summary>${facts.map(t=>`<div>${escape(t)}</div>`).join('')}</details>`:''}
    ${hasPolicy?'':comparisonPanel(row,grade)}`;
}
function sidePanel(game){
  if(openingTurn()&&exchangeDecision().analysis)return exchangePanel();
  const step=selectedStep(), row=selectedRow();
  const can=row||!game.result&&game.turn===0;
  return `<aside class="insights" aria-label="本手讲评">
    <div class="insight-body"><div id="commentary" aria-live="polite">${commentary()}</div>
    ${step?noteBox(step):''}</div>
    <div class="log-bottom">${can?stepControls(row?row.at+1:null,btn('advice',icon('idea',16)+'本手分析','soft')):
      btn('go-next-decision',inspection.some(d=>d.at>=index)?'下一次本人出牌':'回到首次决策','soft',disabled(!inspection.length))}</div>
    </aside>`;
}

// The v2 desktop and its LAN view share a single report. Keep the live
// playhead separate from the report so an arriving analysis cannot seek it.
const unified=!!(lan&&G.tutorial);
// Temporary choices belong to this viewing session only. Reopening a record
// applies the saved default. A seat change clears each revealed answer.
let masked=false,lastViewed=null;
const revealed=new Set();
function maskInit(enabled){
  masked=!!(unified&&enabled);
  revealed.clear();lastViewed=null;
  if(!masked)return;
  openHands=false;autoplay=false;
  maskFocus(selectedStep());
}
function maskFocus(step){
  focusList=!!(inspection.length||myExchange());
  index=!focusList?0:step===0&&myExchange()?-1:(inspection.find(x=>x.at>=step-1)||inspection.at(-1))?.at??-1;
}
function concealed(id='step'){
  return page==='replay'&&masked&&!revealed.has(id);
}
function maskButton(id,title){
  return !masked?'':btn('unmask-'+id,concealed(id)?'揭开'+title:'重新遮住','mask-reveal',
    'aria-expanded="'+!concealed(id)+'"');
}
function maskedMemory(){
  if(!masked||!selectedRow())return '';
  const game=G.restore(review,index);
  const {left,rs}=outsideCounts(game);
  return `<details class="mask-memory"><summary>核对记牌 · 三家合计</summary>
    <div>${rs.map(r=>`<span>${r===0?'配':face(r)}<b>${left[r]}</b></span>`).join('')}</div>
    <small>按出牌前已知的牌计算。级牌含红桃，配另列。</small></details>`;
}
function maskAction(a){
  if(a==='mask-toggle'){
    maskInit(!masked);
    app.querySelector('.study-nav').outerHTML=teachingHeader();
    refreshReport(true);
    scrollStepList();
    return;
  }
  const id=a.slice(7);
  if(!masked||!['opening','turns','training','step'].includes(id))return;
  if(revealed.has(id))revealed.delete(id);else revealed.add(id);
  if(id==='step'){
    openHands=false;autoplay=false;
    render();
  }else refreshReport(true);
}
const deepSeekChosen=()=>provider?.url===G.deepSeekURL&&!!provider;
const sourceNames={codex:'Codex',api:'OpenAI API',get custom(){return deepSeekChosen()?'DeepSeek API':'自选 API'}};
const channelTitle=k=>k==='custom'&&!provider?'DeepSeek / 自选 API':sourceNames[k];
const readySource=k=>k==='api'?nativeAPI:k==='codex'?!!codexSession:!!provider;
function reportSource(){
  const saved=currentChannel();
  if(selectedChannels.has(review.id)||channelData(saved)?.full||channelData(saved)?.notes.size)return saved;
  return provider?'custom':codexSession?'codex':'custom';
}
function aiCopy(text,source){
  return text?`<div class="u-ai"><b>${escape(source||shownReview()?.source||'AI 讲评')}</b>${G.lessonHTML(text)}</div>`:'';
}
function uFold(title,html,cls=''){
  return html?`<details class="u-fold ${cls}"><summary>${title}</summary>${html}</details>`:'';
}
function reportBanner(){
  const key=reportSource(), c=channelData(key), busy=!!deepJob, same=busy&&deepJob.id===review.id;
  const outcome=review.result?(review.result.finish.length===2?(review.result.team?'我方双下':'对方双下'):(review.result.team?'对方头游':'我方头游')):'未结束';
  const count=G.reviewSteps(review,G.reviewDecisions(review,inspection)).length;
  const options=channels.filter(k=>readySource(k)||channelData(k)?.full||channelData(k)?.notes.size||k==='custom'&&!guest);
  const label=key==='api'?'确认后发送 · 高推理单独计费':key==='custom'?(provider?'点击后发往 '+escape(new URL(provider.url).host)+' · '+escape(provider.model)+'，使用该服务额度':'可选 DeepSeek 或兼容 API'):'点击后使用所选服务的额度';
  const available=readySource(key);
  const failed=deepError?.id===review.id&&deepError.channel===key;
  const status=busy?(same?jobLabel()+' · 可以继续浏览，请保留此窗口。':'另一副牌或视角正在讲评，请稍候。'):
    failed?`<span class="deep-error" role="alert">${escape(deepError.message)}</span>`:'';
  const control=busy?btn('ai-whole',same?'正在深度复盘…':'正在讲评其他牌局','green','disabled'):
    c?.whole?'<b class="u-done">✓ 已深度复盘</b>':
    guest?btn('preview-whole','复制整副提问','soft'):
    btn('ai-whole',available?(c?.full?'重试深度复盘':'AI 深度复盘'):key==='custom'?'设置 DeepSeek / API':'当前来源未接入','green',disabled(!count||!available&&key!=='custom'));
  const meta=c?.whole?c.total+' 个决策 · '+saveLabel(c):c?.full?partialLabel(c)+' · 暂用本机分析 · '+saveLabel(c):
    count?('本机分析 · '+count+' 个决策'+(guest||busy?'':' · '+label)):'本机分析 · 没有需要选择的出牌';
  const redo=c?.whole&&available&&!busy?`<details class="study-repeat"><summary>重新讲评</summary>
    <span>将再次使用 ${sourceNames[key]} 额度，完整返回后替换此视角的同来源讲评。</span>
    ${btn('redo-whole-'+key,'确认重新讲评','soft')}</details>`:'';
  return `<div class="u-heading">
    <div class="u-title">${btn('show-library',icon('left',16)+'牌谱库','text-link')}<h2>第 ${review.number} 副 <span>打 ${face(review.level)}</span></h2>
    <span class="u-outcome">${masked?'自测中':outcome}</span><label class="u-seat">视角 <select id="review-seat" aria-label="复盘视角">${reviewRoster.map((name,s)=>`<option value="${s}" ${s===reviewSeat?'selected':''}>${s===0&&roomInfo(reviewBase.id)?.observer?'房主':positions[s]}${name===defaultNames[s]?'':' · '+escape(name)}</option>`).join('')}</select></label></div>
    <div id="deep-whole">${options.length?`<select id="u-source" aria-label="讲评来源" ${disabled(same)}>${options.map(k=>`<option value="${k}" ${k===key?'selected':''}>${channelTitle(k)}${channelData(k)?.whole?' · 已完成':''}</option>`).join('')}</select>`:''}${control}</div>
    </div><div id="deep-info"><span>${meta}${c?.full?usageText(c.full.usage):''}</span>
    <span role="status">${status}</span>${redo}</div>
    <details class="u-options"><summary>补充问题与提问预览</summary>
      ${teachingQuestion()}<div class="u-use"><span>只附当前视角的手牌、实战和公开信息。${key==='api'?'整副使用高推理，可能增加耗时和费用。':''}</span>
      ${btn('preview-whole','预览提问','text-link')}${!guest&&key==='custom'?btn('provider','设置 DeepSeek / 自选 API','text-link'):''}</div>
    </details>`;
}
function requestReport(replace=false){
  const k=reportSource();
  if(deepJob||guest)return;
  if(k==='custom'&&!provider)return action('provider');
  if(!readySource(k))return;
  return deepReview(true,k==='api',replace,k);
}
function reportGraph(){
  if(!inspection.length)return '';
  const metrics=[...(hasPolicy?[['value','局面分'],['margin','偏好分差'],['choice','实战偏好']]:[]),
    ['head','模拟头游率'],['safe','模拟避双下'],['net','模拟净升级']];
  return `<details class="u-chart" ${hasPolicy?'open':''}><summary>${hasPolicy?'DanKS 走势与模拟':'策略模拟'}<small id="progress"></small></summary>
    <div class="switcher chart-metrics">${metrics.map(([k,n])=>btn('metric-'+k,n)).join('')}</div>
    <div id="plot"></div><div id="method" class="study-intro"></div>
    ${hasPolicy?uFold('红色与橙色标记的依据','<p>'+escape(G.reviewLegend)+' 战术和收官提醒来自本机可验证的备选路线。</p>'):''}</details>`;
}
function paintGraph(){
  const graph=app.querySelector('.u-chart');
  if(!graph)return;
  const sim=simulationMetric(), rules=chartMetric==='rules';
  const done=inspection.filter(x=>sim?x.out:x.policy).length;
  const failed=inspection.filter(x=>sim?x.out&&!x.out.samples:x.policy?.error).length;
  graph.querySelector('#progress').textContent=rules?'':(sim?'策略模拟 ':'DanKS ')+done+' / '+inspection.length+(failed?' · '+failed+' 手无数据':'');
  for(const b of graph.querySelectorAll('button'))b.classList.toggle('chosen',b.dataset.action==='metric-'+chartMetric);
  graph.querySelector('#plot').innerHTML=rules?'':chartHTML();
  graph.querySelector('#method').textContent=({
    value:'点选曲线回到出牌前。分值越高，模型越看好我方。相邻两点之间也包含其他人的应对。',
    margin:'首选为 0，实战分差越负，模型越偏向其他打法。分差不代表失去的局面分。',
    choice:'实战在模型候选中的偏好，不能当作胜率。只有一种打法和未入围的步骤留空。',
    rules:'选择一项模拟后开始计算。各打法共用同一批可能的暗牌，由策略 AI 接打。',
    net:'我方拿头游记正，对方拿头游记负，按升 1 至 3 级计算。',
    safe:'我方至少一人拿到前两名的模拟比例。',head:'我方拿头游的模拟比例。'
  })[chartMetric]+(sim?' 按可能的暗牌由策略 AI 接打，实心点为实战，空心点为备选最高值。':'');
}
function issueRows(){
  const main=G.tutorial.study(review,inspection).main;
  return inspection.filter(r=>r.marked||warning(gradeFor(r).kind)||main.some(m=>m.at===r.at));
}
function localReason(row){
  const grade=gradeFor(row);
  return grade.reason?`<p class="review-why ${grade.kind}">${escape(grade.reason)}</p>`:'';
}
function stepComment(){
  const step=selectedStep(), row=selectedRow(), c=shownReview();
  const text=c?.whole&&c.wholeNotes.get(step);
  const previous=c?.sources?.has(step)?aiCopy(c.notes.get(step),c.sources.get(step))+(c.blind?.get(step)?uFold('之前的独立判断',G.lessonHTML(c.blind.get(step).text)):''):'';
  let main=text?aiCopy(text):'', evidence='', extra='';
  if(openingTurn()&&exchangeDecision().analysis){
    const {verb,sent,received,analysis:a}=exchangeDecision();
    main=`<p>${verb} ${faceToken(sent)}　收到 ${faceToken(received)}</p>`+main;
    const detail=`<p>${escape(a.actual.reason)}</p>${a.actual!==a.best&&!a.same?`<p>可以比较 ${faceToken(a.best.id)}。${escape(a.best.reason)}</p>`:''}
      <p>可选牌面　${a.rows.map(x=>faceToken(x.id)).join(' ')}</p>`;
    if(text)evidence=detail;else main+=detail;
    extra=btn('exchange-advice','比较可选贡牌','text-link')+'　'+btn('opening','查看全部进还贡','text-link');
  }else if(row){
    const v=G.view(G.restore(review,row.at)), grade=gradeFor(row);
    const idea=row.forced?null:G.tutorial.atStep(review,row);
    const alt=row.policy?.choices?.[0]?.move;
    const other=alt!==undefined&&moveKey(alt)!==moveKey(row.move)?alt:row.candidates[grade.alt||1];
    const rule=row.forced?'要不起。':row.legalCount===1?'只有这一种合法出法。':row.notes[0]?.reason||G.explain(v,row.move,other);
    const lesson=idea?`<div class="study-aside"><h4>${escape(idea.title)}</h4>
      <p>${escape(idea.why)}</p><p class="study-principle">下次试试　${escape(idea.exercise)}</p></div>`:'';
    if(!text)main=lesson||`<p>${escape(rule)}</p>`;
    main+=studyProof(idea?.proof,v.level)+uFold('当时能记住什么？',idea?.clues.map(x=>'<p>'+escape(x)+'</p>').join(''));
    if(text||lesson)evidence=`${text?lesson:''}<p>${escape(rule)}</p>`;
    if(!row.forced&&row.legalCount>1){
      evidence+=localRoutes(row,v);
      if(!hasPolicy)evidence+=comparisonPanel(row,grade);
      extra=btn('advice','比较打法与余牌','text-link');
    }
    evidence=`<div id="u-reason">${localReason(row)}</div>`+evidence;
    if(hasPolicy)evidence+=`<div id="u-policy">${policyPanel(row)}</div>`;
  }else main=commentary();
  const cost=row?.move&&G.reviewStructure?stepCost(G.reviewStructure(review).played.find(p=>p.at===row.at)):'';
  return `<div id="commentary">${cost}${main}${uFold('查看本机分析与评分',evidence,'u-evidence')}
    ${uFold('已保存的单手讲评',previous)}${extra}</div>`;
}
function stepList(){
  const focus=focusList, rows=focus?visibleTurns():inspection;
  const ex=showExchange()?exchangeDecision():null;
  const current=btnHtml=>`<div class="u-current">${btnHtml}${maskButton('step','本手')}${maskedMemory()}
    ${concealed()?'':stepComment()+(selectedStep()?noteBox(selectedStep()):'')}</div>`;
  const first=btn('jump-0',ex?'开局 · '+ex.verb+(selectedStep()===0&&concealed()?'':' '+label(ex.sent)):'发牌后 · 开局','log-step exchange-row '+(selectedStep()===0?'current':''));
  const start=!focus||ex?selectedStep()===0?current(first):first:'';
  if(masked&&!focus)return '<p class="study-intro">这个视角没有可回看的决策，可切换视角。</p>';
  if(focus)return start+rows.map(row=>row.at===index?current(navRow(row)):navRow(row)).join('');
  const mine=new Map(rows.map(r=>[r.at,r]));
  return start+review.actions.map((a,i)=>{
    const b=allStep(a,i,mine.get(i));
    return i+1===index?current(b):b;
  }).join('');
}
function stepView(){
  if(lastViewed!==selectedStep()){
    revealed.delete('step');
    if(masked)openHands=false;
    lastViewed=selectedStep();
  }
  const game=G.restore(review,Math.max(0,index));
  if(openingTurn()){game.hands=review.initial;game.turn=null}
  const n=issueRows().length, what=reviewSeat?positions[reviewSeat]:roomInfo(reviewBase.id)?.observer?'房主':'我';
  return `<div class="u-step-top"><h3><i>03</i>逐手复盘</h3>
    <div class="switcher">${btn('review-focus','只看'+what,focusList===true?'chosen':'',disabled(!inspection.length))}
      ${masked?'':btn('review-steps','全部出牌',!focusList?'chosen':'')+btn('review-issues','重点 '+n,focusList==='issues'?'chosen':'',disabled(!n))}
      ${masked?'':decisionSwitch()}</div>
    <form id="step-picker"><label>第 <input type="number" min="0" max="${review.actions.length}" value="${selectedStep()}" required aria-label="全局步数"> / ${review.actions.length} 步</label><button type="submit">跳转</button></form></div>
    <div class="u-steps-body">${table(game,true)}
      <div class="u-study"><div class="u-step-list" aria-label="出牌记录">${stepList()}</div>
      <div class="u-foot"><small>↑ ↓ 切换出牌</small>${review.result?btn('share-step','分享此步','text-link'):''}${btn('download','导出牌谱','text-link')}</div></div></div>`;
}
function unifiedPage(){
  const data=G.tutorial.study(review,inspection);
  return `<main id="report" class="u-report"><div id="u-banner">${reportBanner()}</div>${teachingHeader()}${studyGuide(data)}</main>`;
}
function scrollStepList(){
  const list=app.querySelector('.u-step-list'), item=list?.querySelector('.u-current');
  if(item)list.scrollTop+=item.getBoundingClientRect().top-list.getBoundingClientRect().top-Math.max(0,Math.min(46,(list.clientHeight-item.offsetHeight)/2));
}
function setupReport(){
  const root=app.querySelector('.u-report');
  if(!root)return;
  root._record=review;
  root._comments=shownReview()?.full;
  root._channel=currentChannel();
  const question=root.querySelector('#study-question');
  question.disabled=deepJob?.id===review.id;
  question.oninput=()=>reportQuestions.set(review.id,question.value);
  root.querySelector('#u-source')?.addEventListener('change',e=>{
    selectedChannels.set(review.id,e.target.value);
    refreshDeep();
  });
  paintGraph();
  scrollStepList();
  chapterHighlight();
}
function chapterHighlight(){
  if(page!=='replay'||!unified)return;
  const links=app.querySelectorAll('.study-link');
  let active=0;
  links.forEach((el,i)=>{
    if(app.querySelector('#study-'+el.dataset.action.slice(8))?.getBoundingClientRect().top<120)active=i;
  });
  if(window.innerHeight+window.scrollY>=document.documentElement.scrollHeight-2)active=links.length-1;
  links.forEach((el,i)=>{if(i===active)el.setAttribute('aria-current','location');else el.removeAttribute('aria-current')});
}
window.addEventListener('scroll',chapterHighlight,{passive:true});
function refreshReport(force=false){
  const root=app.querySelector('.u-report');
  if(!root||root._record!==review)return;
  // Preserve reading position, open evidence, and any note in progress.
  const replace=force||root._comments!==shownReview()?.full||root._channel!==currentChannel();
  const anchor=[...root.querySelectorAll('.study-guide>section')].reverse().find(el=>el.getBoundingClientRect().top<160);
  const top=anchor?.getBoundingClientRect().top;
  const wasOpen=[...root.querySelectorAll('.by-turn[open],#study-steps details[open],#study-training details[open],.u-chart[open],#study-turns .study-proof[open]')].map(el=>{
    const parent=el.closest('section[id]');
    return {id:parent.id,title:el.querySelector('summary')?.textContent};
  });
  const active=document.activeElement, edit=active?.matches('#my-note,#study-question')?active:null;
  const start=edit?.selectionStart,end=edit?.selectionEnd;
  const options=root.querySelector('.u-options').open;
  const list=root.querySelector('.u-step-list'), offset=list.scrollTop;
  const graph=root.querySelector('.u-chart')?.open;
  const pos=root.querySelector('.u-current')?.getBoundingClientRect().top-list.getBoundingClientRect().top;
  if(replace){
    root.querySelector('.study-guide').outerHTML=studyGuide(G.tutorial.study(review,inspection));
    const chart=root.querySelector('.u-chart');
    if(chart)chart.open=!!graph;
    for(const {id,title} of wasOpen){
      const detail=[...root.querySelectorAll('#'+id+' details')].find(d=>d.querySelector('summary')?.textContent===title);
      if(detail){
        detail.open=true;
        const fold=detail.parentElement.closest('.u-fold');
        if(fold)fold.open=true;
      }
    }
  }
  root.querySelector('#u-banner').innerHTML=reportBanner();
  root.querySelector('.u-options').open=options;
  setupReport();
  if(!replace)list.scrollTop=offset;
  else{
    const updated=root.querySelector('.u-step-list'),item=updated.querySelector('.u-current');
    if(item&&Number.isFinite(pos))updated.scrollTop+=item.getBoundingClientRect().top-updated.getBoundingClientRect().top-Math.max(-item.offsetHeight+40,pos);
  }
  if(edit){
    const field=root.querySelector('#'+edit.id);
    if(field){field.value=edit.value;field.focus({preventScroll:true});field.setSelectionRange(start,end)}
  }
  if(anchor&&window.scrollY>30)window.scrollBy(0,root.querySelector('#'+anchor.id).getBoundingClientRect().top-top);
  chapterHighlight();
}
function reportAnalysis(row){
  const button=app.querySelector('[data-action="'+(focusList?'focus-'+row.at:'jump-'+(row.at+1))+'"]');
  if(button)button.outerHTML=focusList?navRow(row):allStep(review.actions[row.at],row.at,row);
  if(focusList==='issues'&&!button&&issueRows().includes(row)){
    const list=app.querySelector('.u-step-list');
    const next=[...list.children].find(el=>Number((el.matches('button')?el:el.querySelector('button')).dataset.action.slice(6))>row.at);
    if(next)next.insertAdjacentHTML('beforebegin',navRow(row));
    else list.insertAdjacentHTML('beforeend',navRow(row));
  }
  const issue=app.querySelector('[data-action="review-issues"]');
  if(issue){
    const n=issueRows().length;
    issue.disabled=!n;issue.textContent='重点 '+n;
  }
  const current=selectedRow(),panel=app.querySelector('#u-policy');
  if(panel&&current&&(row===current||inspection[inspection.indexOf(current)+1]===row)){
    const expanded=panel.querySelector('details')?.open;
    const reason=app.querySelector('#u-reason');
    if(reason)reason.innerHTML=localReason(current);
    panel.innerHTML=policyPanel(current);
    if(expanded&&panel.querySelector('details'))panel.querySelector('details').open=true;
  }
  paintGraph();
}


function replayPage(){
  if(unified)return unifiedPage();
  const game=G.restore(review,Math.max(0,index));
  if(openingTurn()){game.hands=review.initial;game.turn=null}
  return `<main class="replay-layout">${table(game,true)}${reviewControls(game)}${sidePanel(game)}</main>`;
}
const moveName=m=>m?(m.type==='single'?label(m.cards[0]):describe(m)+'　'+m.cards.map(label).join(' ')):'过牌';
const moveKey=G.compareKey;
function advice(){
  autoplay=false;
  const game=G.restore(review,index);
  if(game.result||game.turn!==0)return;
  const view=G.view(game), legal=G.moves(view.hand,game.level,game.target);
  const orig=review.actions[index],notes=orig?G.diagnose(view,orig.move):[];
  const lines=[],origins=[];
  const add=(source,m)=>{
    if(m===undefined||!G.legal(game,m))return;
    const i=lines.findIndex(x=>moveKey(x)===moveKey(m));
    if(i>=0){if(!origins[i].includes(source))origins[i].push(source)}
    else{lines.push(m);origins.push([source])}
  };
  if(orig)add(orig.actor.startsWith('auto-')?'托管':'实战',orig.move);
  for(const note of notes)add('建议',note.alternative);
  add('策略',G.choose(view,'standard'));
  for(const candidate of inspection.find(d=>d.at===index)?.candidates||[]){
    if(!lines.some(m=>moveKey(m)===moveKey(candidate)))add('备选',candidate);
  }
  const options=game.target?[null,...legal]:legal;
  const more=Array.from(new Map(options.map(m=>[moveKey(m),m])).values());
  const comment=shownReview()?.notes.get(index+1);
  const policy=inspection.find(d=>d.at===index)?.policy;
  if(policy?.audit){
    add('网络原选',policy.choices[0].move);
    add('同强度对照',policy.audit.move);
    if(game.target)add('保留炸弹',null);
  }
  const first=policy?.choices?.[0];
  const alternative=first&&moveKey(orig?.move)!==moveKey(first.move)?first.move:lines[1];
  const facts=orig?G.routeFacts(view,[orig.move,alternative]):[];
  const brief=notes.length?notes.map(n=>`<section class="lesson ${n.kind}"><b>${verdict(n)} ${escape(n.title)}</b><p>${escape(n.reason)}</p></section>`).join(''):
    '<p class="desc">这一步没有触发明确的失误或风险提示。可以选另一手牌，对照两条路线。</p>';
  openBox('本手分析 · 第 '+(index+1)+' 步',`<div class="analysis-body">
    <div class="position-info">打 ${face(game.level)}　${game.target?positions[game.owner]+'出了 '+describe(game.target):'你领出'}　·　下家 ${view.counts[1]}　对家 ${view.counts[2]}　上家 ${view.counts[3]}</div>
    ${comment?`<div class="ai-text"><b>${sourceLabel(index+1)}</b>${G.lessonHTML(comment)}</div>`:''}
    <div id="model-line"></div>
    ${brief}
    <details class="facts"><summary>当时可以算出的信息</summary>${orig&&!notes.length?'<div>'+escape(G.explain(view,orig.move,lines[1]))+'</div>':''}<div>我的手牌　${sorted(view.hand,game.level).map(label).join(' ')}</div>
      ${[...facts,...G.publicFacts(view)].map(t=>`<div>${escape(t)}</div>`).join('')}</details>
    <details id="simulator" class="facts"><summary>补充模拟 · 比较不同打法</summary>
    <div class="analysis-top"><b>策略重打</b><div class="switcher">
      ${btn('sample','按公开信息','chosen')}${btn('exact','按真实手牌')}</div></div>
    <div id="compare-result"></div>
    <div id="compare-info" class="desc" role="status"></div>
    <label class="extra-choice">加入另一种打法<select id="extra"><option value="">选择一手牌</option>${more.map((m,i)=>`<option value="${i}">${moveName(m)}</option>`).join('')}</select></label>
    </details>
    <details class="facts" id="grouping"><summary>余牌最少能分几手？</summary>
      <div>按每手都能领出来理牌。组数少不一定更好，还要看牌权和搭档剩几张。</div>
      <div id="groups"></div></details>
    <div class="row foot">${unified?btn('close','返回复盘','soft'):btn('report','整副复盘','soft',disabled(!inspection.length))}${btn('reveal-step','看四家手牌','soft')}${btn('branch',icon('refresh',16)+'从这里重打','green')}${unified?'':btn('ask',aiSource()?'自定义提问':'复制提问','soft')}</div></div>`,null,true);
  const area=modal.querySelector('#compare-result'),caption=modal.querySelector('#compare-info');
  const defend=view.finish[0]%2===1;
  const grouping=modal.querySelector('#grouping'), plans=new Map();
  let exact=false,extra,choicesShown=[];
  function showGroups(){
    if(!grouping.open)return;
    grouping.querySelector('#groups').innerHTML=choicesShown.map(m=>{
      const key=moveKey(m);
      if(!plans.has(key))plans.set(key,G.partition(view.hand.filter(c=>!m?.cards.includes(c)),view.level));
      const groups=plans.get(key);
      if(!groups)return '<div>'+describe(m)+'　组合较多，暂未算出最少手数。</div>';
      return `<div><b>${describe(m)} 后 · 最少 ${groups.length} 手</b><br>${groups.map(describe).join('，')||'直接走完'}</div>`;
    }).join('');
  }
  grouping.ontoggle=showGroups;
  async function run(){
    const seq=++analysisRun;
    const stale=()=>seq!==analysisRun||!area.isConnected||!modal.open;
    modal.querySelector('[data-action="sample"]').classList.toggle('chosen',!exact);
    modal.querySelector('[data-action="exact"]').classList.toggle('chosen',exact);
    const list=lines.slice(),texts=origins.map(arr=>arr.join(' / '));
    if(extra!==undefined&&!list.some(m=>moveKey(m)===moveKey(extra))){list.push(extra);texts.push('自选')}
    choicesShown=list;showGroups();
    function display(result){
      const n=result?.samples||0;
      const show=x=>n?(exact?(x?'是':'否'):x+'/'+n):'–';
      const columns=defend?['对方升 1 级','升 2 级','升 3 级']:['我方头游','本人头游','队友接风'];
      area.innerHTML=`<table class="comparison"><thead><tr><th>出牌与来源</th>${columns.map(c=>'<th>'+c+'</th>').join('')}<th>净升级</th></tr></thead>
        <tbody>${list.map((m,i)=>{
          const row=result?.results[i];
          const cells=defend?(row?.losses||[0,0,0]):[row?.wins,row?.firsts,row?.wind];
          const cost=G.moveCost(view,m);
          return `<tr><td><b>${moveName(m)}</b><small>${texts[i]}</small>${cost?'<small class="play-cost">'+escape(cost)+'</small>':''}</td>${cells.map(x=>'<td>'+show(x)+'</td>').join('')}<td>${n?fmt(row.net/n,'net'):'–'}</td></tr>`;
        }).join('')}</tbody></table>`;
    }
    display();
    caption.textContent=exact?'使用真实手牌，在本机推演一次…':'根据已知信息分配未知牌，在本机推演…';
    try {
      const out=await G.compareLines(view,list,{hands:exact?game.hands:undefined,samples:G.reviewSamples(view),cancelled:stale});
      if(stale())return;
      display(out);
      caption.textContent=(defend?'对方已拿头游，升 3 级代表我方双下。':'')+(!out.samples?'没有找到满足已知信息的样本，请切换到真实手牌。':
        (exact?'使用本副真实手牌各模拟 1 次，后续由本地策略重打，结果可能与原谱不同。':
        `每种打法共用 ${out.samples} 组可能的发牌，后续由本地策略重打。净升级取平均值。模拟只供比较，不代表真实胜率或最优解。`));
    }catch(err){if(!stale())caption.textContent='本次模拟未完成，可用「从这里重打」自行验证。'}
  }
  modal.querySelector('[data-action="sample"]').onclick=()=>{exact=false;run()};
  modal.querySelector('[data-action="exact"]').onclick=()=>{exact=true;run()};
  modal.querySelector('#extra').onchange=e=>{extra=e.target.value===''?undefined:more[+e.target.value];run()};
  const net=modal.querySelector('#model-line');
  const simulator=modal.querySelector('#simulator');
  simulator.ontoggle=()=>{
    if(simulator.open){add('推演',G.choose(view,'advanced'));run()}
    else analysisRun++;
  };
  choicesShown=lines.slice();
  if(hasPolicy){
    const row=inspection.find(d=>d.at===index)||{move:orig?.move};
    net.innerHTML=policyPanel(row,true);
    requestPolicy(row,view).then(data=>{
      if(!net.isConnected||!modal.open)return;
      net.innerHTML=policyPanel(row,true);
      if(data.error)return;
      add('网络首选',data.choices[0]?.move);
      add('陪练',data.move);
      if(simulator.open)run();else {choicesShown=lines.slice();showGroups()}
    });
  }else if(model)api('choose',{...view,legal},20000).then(({move})=>{
    if(!net.isConnected||!modal.open||!G.legal(game,move))return;
    net.textContent='DanKS 建议　'+moveName(move)+'。退出并重开桌面研习社可启用评分。';
    add('DanKS',move);if(simulator.open)run();
  }).catch(()=>net.textContent='DanKS 暂不可用。');
}
function stepPrompt(game,row,{actual=!lan,question='',all=false,model=!lan,prior=''}={}){
  const view=G.view(game);
  if(lan){
    const previous=actual?G.priorComparison(prior):'';
    const facts=[G.turnEvidence(view,turnRoutes(row,view,actual)),promptStudy(game,row,actual)].filter(Boolean).join('\n');
    const ranking=model&&row?G.comparisonText(row,game.level):'';
    const ask=[
      previous?'以本手实战和上次建议为比较对象。先讲实战最有力的理由，再指出代价。两者相同时才对比备选。若上次有错，直接纠正并给出依据。':
        actual?'评价本手实战，比较最有竞争力的另一种选择。':'独立选择这一手，比较最有竞争力的另一种选择。',
      '先解释两条路线打完各留下什么，点明最难走的牌和能收回牌权的手段。说清拿到牌权准备领什么、被压时有什么代价。用一条会改变判断的条件收尾。',
      '分清可验算的事实和有条件的战术判断。只有一种合法动作时只说原因。不要照抄拆牌表，不要把最少手数直接当成优劣。不要捏造胜率、对手底牌或模型的理由。',
      '把关键原理教给刚学会规则的玩家。若在开局，指出怎样从手牌找出另一套拆法。若在残局，说明哪些公开线索排除了什么应对。最后留一个下次可先问自己的具体问题。只从牌局说明练习方向，不断言玩家没想到什么。',
      ranking?'排名只用于对照，允许不同意。':'',
      all?'区分当时判断和事后明牌。':'',question
    ].filter(Boolean).join('\n');
    return G.askText(game,{question:ask,actual,all,context:[facts,ranking,previous].filter(Boolean).join('\n')});
  }
  const evidence=model&&row?G.comparisonText(row,game.level):'';
  const prompt=[
    '只评当前这手，先独立选牌。'+(actual?'与实战对照。':'')+(evidence?'参考 DanKS，不盲从。':''),
    '围绕最关键的分歧解释牌权、牌型和搭档配合。如果要拆顺、拆三张或占用逢人配，举出两种选择分别还剩什么组合。验算的最少手数可能拆炸或用王作带牌，不凭手数直接判优。不要虚构胜率。',
    all?'区分当时判断与事后明牌。':'',question
  ].filter(Boolean).join('\n');
  const facts=actual&&row?G.routeText(view,row,model):'';
  const memory=G.countingFacts(view).summary;
  return G.askText(game,{question:prompt,all,actual,context:[memory,evidence,facts].filter(Boolean).join('\n')});
}
function ask(comparePlay=false){
  const isReview=page==='replay',exchange=isReview&&openingTurn();
  const game=isReview?G.restore(review,exchange?0:index):g;
  if(!exchange&&(game.result||game.turn!==0||(!isReview&&phase!=='playing')))return;
  autoplay=false;
  const selectedRecord=review,location=isReview?deepLocation():null,stepNumber=exchange?0:index+1;
  const actual=exchange||isReview&&review.actions[index];
  const row=isReview&&!exchange?inspection.find(d=>d.at===index):null;
  const compare=hasPolicy&&row&&!row.forced&&row.legalCount!==1;
  const source=aiSource();
  const independent=lan&&comparePlay?shownReview()?.blind?.get(stepNumber):null;
  const sameService=independent&&independent.service===reviewService(provider);
  const verb=exchange?exchangeDecision().verb:'';
  const top=`${independent?'<details class="facts"><summary>查看上一次独立判断</summary>'+G.lessonHTML(independent.text)+'</details>':''}<p class="desc">${exchange?'只附做选择时的手牌和已知贡牌。':'默认只附本人的手牌和当时的公开信息。'}${comparePlay?'已勾选实战，可按需取消。只有点击发送才会再次使用额度。':actual&&lan?'默认独立判断，勾选后才会附上对应信息。':actual?(compare?'可取消实战和模型选项，让 AI 独立判断。':'可取消实战选项，让 AI 独立判断。'):''}</p>
    <input id="question" maxlength="400" aria-label="想问的问题" placeholder="${exchange?'不同'+verb+'选择会怎样影响后续？':'可补充你的想法，例如我想保住级牌对，值得吗？'}">
    <div class="share-options">${actual?'<label><input type="checkbox" id="with-play" '+(!lan||comparePlay?'checked':'')+'> 附上实战'+verb+'</label>':''}
    ${independent?'<label><input type="checkbox" id="with-prior" '+(sameService?'checked':'')+'> 附上上次独立判断</label>':''}
    ${compare?'<label><input type="checkbox" id="with-model" '+(lan?'':'checked')+'> 附上 DanKS 候选与分差</label>':''}
    ${isReview&&!exchange?'<label><input type="checkbox" id="with-hands"> 附上其余三家手牌</label>':''}</div>
    <textarea readonly id="preview" aria-label="将发送的局面"></textarea>
    <div class="row foot">${btn('copy-prompt','复制局面与问题','soft')}${source?btn('send-prompt','发送给 '+source,'green'):''}${guest?'':btn('question-provider',provider?'更换 API':'DeepSeek / 自选 API','soft')}${nativeAPI?btn('send-native','API 讲评','api-action'):''}</div>
    <small class="send-info">${provider?'在此窗口点击发送会连接 '+escape(new URL(provider.url).origin)+'，使用 '+escape(provider.model)+'。':codexSession?'在此窗口点击发送会使用本机 Codex 登录和额度。回答显示在这里。':'复制后可粘贴到 Codex。复制不会发送数据。'}</small>
    <div class="response" id="answer" role="status"></div>`;
  openBox(aiButton()+(exchange?' · 开局'+verb:' · 第 '+(game.history.length+1)+' 步'),top,null,true);
  const el=id=>modal.querySelector('#'+id);
  const preview=el('preview'),answer=el('answer'),send=modal.querySelector('[data-action="send-prompt"]');
  const copy=modal.querySelector('[data-action="copy-prompt"]'),native=modal.querySelector('[data-action="send-native"]');
  if(independent)el('question').placeholder='可以补充你对上一次建议的疑问。';
  const update=()=>{
    const actual=!!el('with-play')?.checked,question=el('question').value.trim();
    const priorBox=el('with-prior');
    if(priorBox)priorBox.disabled=!actual;
    const prior=actual&&priorBox?.checked?independent.text:'';
    if(exchange){
      preview.value=G.exchangeText(selectedRecord,{actual,question})+(prior?G.priorComparison(prior):'');
      return;
    }
    const model=!!el('with-model')?.checked,all=!!el('with-hands')?.checked;
    const pending=!!model&&!row.policy;
    copy.disabled=pending;if(send)send.disabled=pending;if(native)native.disabled=pending;
    answer.textContent=pending?'正在读取本机 DanKS 候选…':model&&row.policy.error?'本手模型不可用，预览中已略去模型数据。':'';
    preview.value=isReview?stepPrompt(game,row,{actual,question,all,model,prior}):
      G.askText(game,{question,selection:choices()[selectedMove]||selection,context:G.countingFacts(G.view(game)).summary});
  };
  const configure=modal.querySelector('[data-action="question-provider"]');
  if(configure)configure.onclick=()=>{
    const fields=[...modal.querySelectorAll('input')].map(x=>[x.id,x.type==='checkbox'?'checked':'value',x.type==='checkbox'?x.checked:x.value]);
    providerDialog(()=>{
      if(isReview&&review!==selectedRecord)return;
      ask(comparePlay);
      for(const [id,property,value] of fields){
        // Never carry opt-ins for hidden hands or prior model answers across services.
        const item=modal.querySelector('#'+id);
        if(item&&id!=='with-hands'&&id!=='with-prior')item[property]=value;
      }
      modal.querySelector('#question')?.dispatchEvent(new Event('input'));
    });
  };
  for(const item of modal.querySelectorAll('input'))item.oninput=update;
  update();
  if(compare&&!row.policy)requestPolicy(row,G.view(game)).then(()=>{
    if(modal.open&&preview.isConnected&&el('with-model')?.checked)update();
  });
  attachCopy(preview,copy);
  const sendQuestion=async official=>{
    const button=official?native:send;
    if(button.disabled)return;
    const question=preview.value;
    if(send)send.disabled=true;if(native)native.disabled=true;if(configure)configure.disabled=true;
    const inputs=[...modal.querySelectorAll('input')];inputs.forEach(e=>e.disabled=true);
    try{
      const sentBlind=lan&&isReview&&!el('with-play')?.checked&&!el('with-model')?.checked&&!el('with-hands')?.checked;
      const service=official?await apiDialog(question,isReview?'复盘追问':'实战提问'):provider;
      if(official&&(!service||!modal.open||!preview.isConnected||preview.value!==question||isReview&&review!==selectedRecord))return;
      const label=official?'API · '+service.model:source;
      answer.textContent='正在等待 '+label+' 回答…';
      const response=await sendAI(question,service);
      answer.innerHTML='<b>'+escape(label)+usageText(service?.usage)+'</b>'+G.lessonHTML(response);
      if(isReview){
        await rememberStep(selectedRecord,{...location,channel:channelOf(service)},stepNumber,label,response,sentBlind,service);
        if(lan)refreshDeep();
      }
    }catch(e){answer.textContent=e.message||'暂时无法连接。局面仍可复制到聊天。'}
    finally{if(send)send.disabled=false;if(native)native.disabled=false;if(configure)configure.disabled=false;inputs.forEach(e=>e.disabled=false);if(answer.isConnected){if(el('with-prior'))el('with-prior').disabled=!el('with-play').checked;answer.scrollIntoView({block:'nearest'})}}
  };
  if(send)send.onclick=()=>sendQuestion(false);
  if(native)native.onclick=()=>sendQuestion(true);
}
async function storeImport(r){
  if(deepDesktop){
    importIds.add(r.id);
    desktopSaved(importKey,put(importKey,[...importIds]));
  }
  records=[r,...records];
  if(local&&!offline){
    try{if((await writeImportedRecord(r)).ok)return true}catch{}
  }
  desktopSaved(r.id,false);
  return put('archive',records.slice(0,100));
}
async function importRecord(file){
  if(!file)return;
  try{
    if(file.size>1000000)throw Error('过大的牌谱');
    const r=G.validateRecord(JSON.parse(await file.text()));
    const saved=await storeImport(r);
    loadReview(r,0,true);
    notify(saved?'牌谱已导入，原对局保持不变。':'存储空间不足，本次可临时查看。');
  }catch{notify('无法导入，请选择研习社导出的有效 JSON 牌谱。')}
}

function shareReplay(r,at=0,focus=false){
  if(!r?.result)return;
  autoplay=false;
  let code;
  try{code=G.encodeReplay(r,at,focus)}
  catch{notify('这副牌暂时无法生成分享码，请检查牌谱是否完整。');return}
  const start=focus?'第 '+(at+1)+' 步出牌前 · 只看我':at?'第 '+at+' 步出牌后 · 全部出牌':'开局 · 全部出牌';
  openBox('分享这副牌',`<div class="code-meta">打 ${face(r.level)} · 共 ${r.actions.length} 步<span>${start}</span></div>
    <p>朋友打开「复盘 → 牌谱库 → 输入分享码」，粘贴后就能从这里看。两边可以各自翻看，也可以按步数跳转。</p>
    <textarea class="share-text" id="out-code" aria-label="牌谱分享码" readonly spellcheck="false"></textarea>
    <p class="desc">分享码含<b>四家底牌</b>和整副出牌记录。昵称、笔记、自测和 AI 讲评留在本机。</p>
    ${btn('copy-code','复制分享码','green main')}`);
  const output=modal.querySelector('#out-code');
  output.value=code;
  output.onclick=()=>output.select();
  attachCopy(output,modal.querySelector('[data-action="copy-code"]'));
}
function receiveReplay(){
  openBox('输入分享码',`<p class="desc">粘贴朋友发来的完整分享码，在本机打开整副牌。复盘中的「我」是原牌手，当前实战进度会保留。</p>
    <textarea class="share-text" id="in-code" aria-label="输入分享码" placeholder="GD1-…" autocapitalize="off" autocomplete="off" spellcheck="false"></textarea>
    <p role="alert" class="code-error"></p>${btn('read-code','打开牌谱','green main')}`);
  const input=modal.querySelector('#in-code'),button=modal.querySelector('[data-action="read-code"]'),error=modal.querySelector('.code-error');
  input.focus();
  input.oninput=()=>error.textContent='';
  button.onclick=async()=>{
    let parsed;
    try{parsed=G.decodeReplay(input.value)}
    catch(e){error.textContent=e.message||'分享码无效，请重新复制完整内容。';input.focus();return}
    const {record,at,focus}=parsed;
    // Compare canonical public payloads, so a second position in the same
    // game reuses the recipient's local notes without replacing the record.
    const canonical=G.encodeReplay(record);
    const same=records.find(r=>{
      if(!r.result||r.created!==record.created||r.actions.length!==record.actions.length)return false;
      try{return G.encodeReplay(r)===canonical}catch{return false}
    });
    modal.close();
    const saved=same?null:storeImport(record);
    loadReview(same||record,at,false,focus);
    window.scrollTo(0,0);
    if(same)notify('已定位到本机已有的牌谱。');
    else notify(await saved?'分享牌谱已保存到本机。':'空间不足，这次只能临时查看。');
  };
}


let provider=null, chartMetric='head';
const comments=new Map(), reports=new WeakMap();
const aiSource=()=>provider?sourceNames.custom:codexSession?'Codex':'';
const aiButton=()=>provider?'问 AI':codexSession?'问 Codex':guest?'复制提问':'问 AI';
const hasExchange=r=>!!r.exchanges?.some(x=>x.back!=null&&(x.from===0||x.to===0));
function sourceLabel(step){
  const c=shownReview();
  return escape(c?.sources?.get(step)||((step==null||c?.wholeNotes?.has(step))&&c?.source)||'已保存的讲评');
}
const fmt=(x,k)=>x==null?'—':k==='net'||k==='value'?signed(x):k==='margin'?relativeScore(x):k==='choice'?preference(x):Math.round(100*x)+'%';
const simulationMetric=()=>['head','safe','net'].includes(chartMetric);
function chartHTML(){
  const width=704,x=i=>inspection.length<2?365:48+i*635/(inspection.length-1);
  const numeric=['net','value','margin'].includes(chartMetric);
  const bound=chartMetric==='net'?3:Math.ceil(Math.max(1,...inspection.map(r=>Math.abs(r.value||0))));
  const step=Math.ceil(Math.max(1,...inspection.map(r=>Math.abs(r.margin||0)))/4);
  const values=chartMetric==='margin'?[0,-step,-2*step,-3*step,-4*step]:
    numeric?[bound,bound/2,0,-bound/2,-bound]:[1,.75,.5,.25,0];
  const y=v=>18+(values[0]-v)/(values[0]-values[4])*112;
  const ticks=values.map(v=>`<text x="36" y="${y(v)+4}" text-anchor="end">${numeric?v:Math.round(v*100)+'%'}</text><path d="M43 ${y(v)}h647" stroke="#d9e4d8" stroke-dasharray="3 3"/>`).join('');
  const line=[],dots=[],alternates=[];
  inspection.forEach((r,i)=>{
    const v=r[chartMetric],kind=gradeFor(r).kind,highlight=warning(kind);
    const at=x(i);
    if(v!=null){
      line.push(`${i>0&&inspection[i-1][chartMetric]!=null?'L':'M'}${at} ${y(v)}`);
      if(simulationMetric()&&r.out?.samples&&r.candidates.length>1){
        const proposal=r.out.results.slice(1).map(o=>chartMetric==='safe'?1-o.losses[2]/r.out.samples:
          (chartMetric==='head'?o.wins:o.net)/r.out.samples);
        const compare=Math.max(...proposal);
        if(compare!==v)alternates.push(`<path d="M${at} ${y(v)}V${y(compare)}" stroke="#b7883c" stroke-width="1.8" stroke-dasharray="3 2"/><circle cx="${at}" cy="${y(compare)}" r="4.2" stroke="#b17c2a" stroke-width="2" fill="#fff9e8"/>`);
      }
      dots.push(`<circle cx="${at}" cy="${y(v)}" r="${highlight?5.5:4}" fill="${critical(kind)?'#c3382d':kind==='risk'?'#dd810d':'#16705a'}" stroke="white" stroke-width="1.4"/>`);
    }
    if(i%Math.ceil(inspection.length/13)===0)dots.push(`<text x="${at}" y="149" text-anchor="middle">${r.at+1}</text>`);
    const w=Math.min(52,635/Math.max(1,inspection.length-1));
    dots.push(`<rect class="plot-hit" x="${at-w/2}" y="4" width="${w}" height="148" data-plot="${r.at}" fill="transparent"><title>第 ${r.at+1} 步 · ${describe(r.move)} · ${fmt(v,chartMetric)}${highlight?' · '+escape(gradeFor(r).label):''}</title></rect>`);
  });
  return `<svg class="plot" viewBox="0 0 ${width} 155" aria-label="我的决策走势，横轴为牌谱步数">${ticks}<path d="${line.join(' ')}" stroke="#16705a" stroke-width="2.6" fill="none" stroke-linejoin="round"/>${alternates.join('')}${dots.join('')}</svg>`;
}
function reportRow(r){
  const grade=gradeFor(r),alt=r.candidates[grade.alt];
  const first=r.policy?.audit?.apply?r.policy:r.policy?.choices?.[0];
  const detail=[policySummary(r),r.notes[0]?.title].filter(Boolean).join(' · ');
  const vs=first&&moveKey(first.move)!==moveKey(r.move)?(r.policy?.audit?.apply?'　陪练复核 ':'　首选 ')+moveName(first.move):
    !first&&grade.alt&&grade.kind!=='normal'?'　参考 '+describe(alt):'';
  const c=shownReview()?.notes.get(r.at+1);
  return btn('inspect-'+r.at,`<span class="report-title">第 ${r.at+1} 步 ${badge(grade)}</span>
    <span class="report-move"><b>${r.forced?'要不起':moveName(r.move)}${vs}</b>
      ${detail?`<small>${escape(detail)}</small>`:''}</span>
    <span class="report-number">${fmt(r[chartMetric],chartMetric)}</span>${icon('right',16)}
    ${c?`<span class="quote"><b>${sourceLabel(r.at+1)}</b>${G.lessonHTML(c,'excerpt')}</span>`:''}`,'report-item grade-'+grade.kind);
}
// Display the local analysis and the external lesson separately. Repainting
// the policy chart should never reset a question or a reading position.
const reportQuestions=new Map();
const reportQuestion=r=>reportQuestions.get(r.id)||'';
function studyCard(c,value=''){
  return `<i data-card-id="${c}" class="${[1,3].includes(suit(c))||rank(c)===16?'red-suit':''}${value?' study-wild':''}">${escape(label(c)+value)}</i>`;
}
function studyMove(m,l,play=null){
  const name=escape(G.tutorial.name(m));
  const cards=m.cards.map((c,i)=>{
    const fill=G.wild(c,l)&&(m.as[i]!==rank(c)||m.type==='flush'&&m.suit!==1);
    return studyCard(c,fill?'→'+(m.type==='flush'?suits[m.suit]:'')+face(m.as[i]):'');
  }).join('');
  const prefix=play?`<small>${play.at+1}${play.auto?' 托管':''}</small>`:'';
  const change=play?.cost>0?`<em title="算上这手，多走 ${play.cost} 手">+${play.cost}</em>`:'';
  const html=`<b>${prefix}${name}${change}</b><span>${cards}</span>`;
  return play?btn('inspect-'+play.at,html,'study-shape',tooltip('回看第 '+(play.at+1)+' 步')):
    `<div class="study-shape">${html}</div>`;
}
function looseCards(cards,l){
  return `<div class="study-shape mask-hand"><span>${sorted(cards,l).map(c=>studyCard(c)).join('')}</span></div>`;
}
function actualPlan(s,l){
  if(!s)return '';
  const rest=s.end==null?'余牌 '+s.left.length+' 张待拆':'余牌 '+s.end+' 手';
  const extra=s.extra==null?'':s.extra?' · 多 '+s.extra+' 手':' · 与最少手数相同';
  return `<article class="study-plan actual-plan"><h4><b>C</b>实战拆牌</h4>
    <div class="actual-stat">已出 ${s.played.length} 手 · ${rest}${extra}</div>
    <div class="study-shapes">${s.played.map(p=>studyMove(p.move,l,p)).join('')}
      ${s.left.length?`<div class="unplayed"><small>未打出 · ${s.left.length} 张${s.end==null?'':'，按最少手数示例分组'}</small>
      ${s.remaining.length?s.remaining.map(m=>studyMove(m,l)).join(''):looseCards(s.left,l)}</div>`:''}
    </div><p>${s.start==null?'':('开局最少 '+s.start+' 手。')}点一组回看。加号表示算上本次出牌，多走了几手。过牌不计，临场调整也可能值得。</p></article>`;
}
function costLabel(p){
  return p.cost==null?'未算出':p.cost?'+'+p.cost:'持平';
}
function stepCost(p){
  if(!p||p.cost==null)return '';
  return `<div class="study-cost"><span>余牌最少手数 <b>${p.before} → ${p.after}</b></span><strong>${costLabel(p)}</strong>
    <small>${p.cost?'算上本次出牌，多走 '+p.cost+' 手。再看是否换到了牌权或保住了关键组合。':'算上本次出牌，仍能按原来的最少手数走完。'}</small></div>`;
}
function costList(s){
  if(!s?.played.length)return '';
  const changes=s.played.filter(p=>p.cost>0);
  return `<details class="by-turn"><summary>逐手拆牌代价 · ${changes.length?'有 '+changes.length+' 手增加了手数':'查看 '+s.played.length+' 次出牌'}</summary>
    <p>每行比较出牌前后，余牌最少还需几手。变化量计入本次出牌，忽略对手阻拦和牌权。多走几手不一定吃亏。</p>
    ${s.played.map(p=>btn('inspect-'+p.at,`<span>第 ${p.at+1} 步${p.auto?' · 托管':''}</span>
      <b>${escape(G.tutorial.name(p.move))}</b><span>${p.before??'—'} → ${p.after??'—'}</span>
      <strong>${costLabel(p)}</strong>`,'cost-row'+(p.cost>0?' more':''))).join('')}</details>`;
}
function topicCard(item,wild=false){
  const heading=wild?label(item.id)+' · '+item.usage:item.title;
  const action=item.at==null?'':btn('inspect-'+item.at,'第 '+(item.at+1)+' 步 '+icon('right',13),'study-jump');
  return `<article class="${wild?'wild-item':'tactic-item'}"><div class="study-heading">${action}<b>${escape(heading)}</b></div>
    <p>${escape(item.why)}</p><p>${escape(wild?item.alternative:item.exercise)}</p></article>`;
}
// Compare the same physical copy in all three layouts, including duplicate faces.
function linkCard(e,show){
  const card=e.target.closest?.('.study-plans [data-card-id]');
  if(!card)return;
  const id=card.dataset.cardId;
  for(const el of card.closest('.study-plans').querySelectorAll('[data-card-id]'))
    el.classList.toggle('linked-card',show&&el.dataset.cardId===id);
}
app.addEventListener('pointerover',e=>linkCard(e,true));
app.addEventListener('pointerout',e=>linkCard(e,false));
function studyPlan(p,i,l,compact=false){
  return `<article class="study-plan"><h4><b>${'ABC'[i]}</b>${escape(p.title)}</h4>
    <div class="study-stat">${escape(G.tutorial.stats(p))}</div>
    <div class="study-shapes">${p.groups.map(m=>studyMove(m,l)).join('')}</div>
    ${compact?'':'<p>'+escape(p.why)+'</p>'}</article>`;
}
function studyProof(check,l,open=false){
  if(!check)return '';
  return `<details class="study-proof" ${open?'open':''}><summary>可保二游 · 看应对顺序</summary>
    <p>${escape(check.why[0])}</p>
    <div class="study-proof-line">${check.order.map(m=>studyMove(m,l)).join('')}</div>
    ${check.why.slice(1).map(t=>'<p>'+escape(t)+'</p>').join('')}
    <small>按公开牌面检查了 ${check.total.toLocaleString('zh-CN')} 种可能的实体牌分配，包含相同牌面的不同副本。假定对家配合让牌。</small></details>`;
}
function teachingAside(row,v){
  if(!lan||!G.tutorial)return '';
  const t=G.tutorial, idea=t.atStep(review,row);
  let first='';
  if(row.at===inspection[0]?.at){
    const plans=t.opening(review).plans;
    if(plans.length)first=`<div class="study-first"><b>开局理牌</b><p>${escape(plans[0].why)}</p>${btn('study-open','看完整拆法 '+icon('right',13),'text-link')}</div>`;
  }
  if(!idea)return first;
  return first+`<section class="study-aside"><h4>${escape(idea.title)}</h4>
    <p>${escape(idea.why)}</p>${studyProof(idea.proof,v.level)}
    ${idea.clues.length?`<details class="study-clues"><summary>当时能记住什么？</summary>${idea.clues.map(c=>'<p>'+escape(c)+'</p>').join('')}</details>`:''}
    <p class="study-principle">下一次　${escape(idea.exercise)}</p>
    ${btn('study-exercises','看本副训练重点 '+icon('right',13),'text-link')}</section>`;
}
function teachingItem(item,l){
  const t=G.tutorial;
  return `<article class="study-item"><div class="study-heading">${btn('inspect-'+item.at,'第 '+(item.at+1)+' 步 '+icon('right',13),'study-jump')}
    <b>${escape(item.title)}</b></div>
    <div class="study-versus"><span>实战　${escape(t.line(item.actual,l))}</span><span>可选　${escape(t.line(item.alternative,l))}</span></div>
    <p>${escape(item.why)}</p>
    ${item.proof?studyProof(item.proof,l):''}</article>`;
}
function openingContrast(r,plans){
  const first=r.actions[0],t=G.tutorial;
  if(!plans.length||!first?.move||first.seat!==0)return '';
  const rest=G.begin(r).hands[0].filter(c=>!first.move.cards.includes(c));
  const best=G.partition(rest,r.level);
  if(!best)return '';
  const n=best.length+1,gap=n-plans[0].groups.length;
  return `<p class="study-contrast"><b>${btn('inspect-0','实战首出 '+icon('right',13),'text-link')}</b>
    ${escape(t.line(first.move,r.level))}。余牌至少还要 ${best.length} 手，连首出共 ${n} 手。${gap>0?'比方案 A 多 '+gap+' 手，回看时想想你保住了哪组牌，值得多走一手吗？':'再比较留下了哪些拿回牌权的牌。'}</p>`;
}
function studyGuide(data){
  const r=data.record,l=r.level,t=G.tutorial,{plans,clues}=data.start;
  const main=data.main, extras=data.all.filter(x=>!main.includes(x)).sort((a,b)=>a.at-b.at);
  const questions=[];
  const cardQuestion=(title,prompt,answer,at=null)=>`<details class="study-task"><summary><b>${escape(title)}</b>${escape(prompt)}</summary>
    <p>${escape(answer)}</p>${at===null?'':btn('inspect-'+at,'回到第 '+(at+1)+' 步','text-link')}</details>`;
  if(plans.length){
    const runs=plans[0].groups.filter(m=>m.type==='straight');
    const overlap=runs.find((m,i)=>runs.slice(i+1).some(q=>q.as.filter(x=>m.as.includes(x)).length>=2));
    const focus=plans[0].groups.find(m=>m.type==='flush')||plans[0].groups.find(m=>m.type==='bomb')||plans[0].groups[0];
    questions.push(cardQuestion('理牌',overlap?'两条顺子重叠的点数，能不能各分一张？':
      '先圈出'+t.name(focus)+'，其他牌还可以怎么分？',plans[0].why+(plans[1]?' 换个目标再试。'+plans[1].why:'')));
  }
  if(clues.length)questions.push(cardQuestion('记牌','只看进还贡、明牌和自己的牌，开局能确定什么？',clues.join(' ')));
  for(const item of main)questions.push(cardQuestion('第 '+(item.at+1)+' 步 · '+item.topic,item.exercise,item.why,item.at));
  const link=main.find(x=>x.proof)||main.find(x=>x.priority>70)||main[0];
  const run=link?.proof?.order.find(m=>m.type==='straight'&&m.cards.some(c=>G.wild(c,l)));
  const overlap=plans[0]?.groups.filter(m=>m.type==='straight')||[];
  const shared=overlap.flatMap((first,i)=>overlap.slice(i+1).map(other=>[...new Set(first.cards
    .filter(c=>!G.wild(c,l)&&other.cards.some(d=>!G.wild(d,l)&&rank(c)===rank(d))).map(rank))])).find(ranks=>ranks.length>=2);
  const habit=shared&&run?
    '开局的 '+shared.map(face).join('、')+' 可以拆开分给两条顺子。到第 '+(link.at+1)+' 步，'+t.faces(run,l)+' 又能接成一条。下次定下对子或炸弹前，先从中抽出一张，看看它能连起哪几张散牌。':
    link?'第 '+(link.at+1)+' 步，先练「'+link.topic+'」。'+link.exercise:
    plans[0]?'先重排一次开局。'+plans[0].why:'试着根据已出牌判断哪些牌可以收回牌权。';
  const c=shownReview(), notes=G.reviewSections(c?.whole?c.summary:'');
  const memory=clues.length?`<section class="study-memory"><b>开局能确定的事</b>${clues.map(c=>'<p>'+escape(c)+'</p>').join('')}</section>`:'';
  const contrast=openingContrast(r,plans);
  const structure=G.reviewStructure?.(r);
  const {topics,wilds}=G.reviewTopics?.(r,inspection,structure)||{topics:[],wilds:[]};
  const maskOpening=concealed('opening'), maskTurns=concealed('turns'), maskTraining=concealed('training');
  const opening=G.begin(r);
  const local=`${main.map(i=>teachingItem(i,l)).join('')}
    ${extras.length?`<details class="study-extra"><summary>另有 ${extras.length} 处可以对照</summary>${extras.map(i=>teachingItem(i,l)).join('')}</details>`:''}`;
  const jumps=notes.turns?[...new Set([...notes.turns.matchAll(/第\s*(\d+)\s*步/g)].map(m=>+m[1]-1).filter(n=>inspection.some(row=>row.at===n)))]:[];
  return `<section class="study-guide">
    ${masked?'':aiCopy(notes.overview)}
    ${!masked&&c?.full&&!c.whole?uFold('查看已收到的部分讲评',aiCopy(c.summary)+[...c.wholeNotes].map(([n,text])=>'<b>第 '+n+' 步</b>'+G.lessonHTML(text)).join('')):''}
    <section id="study-opening"><h3><i>01</i>开局理牌${maskButton('opening','拆牌')}</h3>
      ${maskOpening?`<div class="study-intro">打 ${face(l)}，先看看能排成几手，能保留哪些炸弹。</div>${looseCards(opening.hands[0],l)}`:`
      ${aiCopy(notes.opening)||'<div class="study-intro">进还贡后，先看可选拆法，再看实战。鼠标移到牌面上，对照同一张牌的去向。</div>'}
      <div class="study-plans">${plans.map((p,i)=>studyPlan(p,i,l,!!notes.opening)).join('')||'<p>未找到完整拆法，暂不比较手数。</p>'}${opening.pending.length?'':actualPlan(structure,l)}</div>
      ${notes.opening?uFold('对照本机拆法与进还贡线索',plans.map((p,i)=>'<p>'+'ABC'[i]+'　'+escape(p.why)+'</p>').join('')+contrast+memory):contrast+memory}`}
    </section>
    <section id="study-turns"><h3><i>02</i>关键决策${maskButton('turns','关键点')}</h3>
      ${maskTurns?'':`
      ${costList(structure)}
      ${wilds.length?`<div class="study-wilds"><h4>逢人配怎么用 · ${wilds.length} 张</h4>
        <div class="topic-grid">${wilds.map(item=>topicCard(item,true)).join('')}</div></div>`:''}
      ${notes.turns?aiCopy(notes.turns)+'<div class="u-jumps">'+(jumps.length?jumps:main.map(i=>i.at)).map(n=>btn('inspect-'+n,'第 '+(n+1)+' 步 '+icon('right',13),'study-jump')).join('')+'</div>'+
        (main.length?uFold('对照本机推演与备选打法',local):''):
        `<div class="study-intro">${main.length?'点步数回到当时的牌桌，比较两种出法留下的牌和牌权。':'这副没有触发专项提示，可到逐手复盘里对照其他出法。'}</div>${local}`}
      ${reportGraph()}`}
    </section>
    <section id="study-steps">${stepView()}</section>
    <section id="study-training"><h3><i>04</i>下次练什么${maskButton('training','专题')}</h3>
      ${maskTraining?'':`
      ${topics.length?`<h4 class="topic-title">本副战术专题</h4><div class="topic-grid">${topics.map(item=>topicCard(item)).join('')}</div>`:''}
      ${aiCopy(notes.training)||`<div class="study-memory study-habit"><b>这副先练一件事</b><p>${escape(habit)}</p></div>`}
      <div class="study-intro">先自己回答，再展开对照。没想到这手就重排，想过但没选就比较两条路线。</div>
      ${questions.join('')}`}
    </section></section>`;
}
function teachingHeader(){
  if(!lan||!G.tutorial)return '';
  return `<nav class="study-nav" aria-label="复盘章节">${[['opening','开局理牌'],['turns','关键决策'],['steps','逐手复盘'],['training','下次练什么']].map(([id,text])=>btn('section-'+id,text,'study-link')).join('')}
    ${btn('mask-toggle','自测遮罩 · '+(masked?'开':'关'),'mask-toggle','aria-pressed="'+masked+'" '+tooltip('只切换本次复盘，默认状态可在设置中调整'))}</nav>`;
}
function teachingQuestion(){
  return lan&&G.tutorial?`<label class="study-question"><span>这副牌你想弄懂什么？</span>
    <input id="study-question" type="text" maxlength="300" autocomplete="off" placeholder="选填，例如我没看出第二条顺子，什么时候该炸？" value="${escape(reportQuestion(review))}"></label>`:'';
}
function scrollSection(section){
  const block=(unified?app:modal).querySelector('#study-'+section);
  if(block)block.scrollIntoView({block:'start'});
}
function promptStudy(game,row,actual){
  if(!G.tutorial)return '';
  const t=G.tutorial,v=G.view(game),parts=G.publicClues(v);
  if(!v.history.some(a=>a.seat===v.seat)&&v.hand.length===27){
    const start=t.opening(game.record);
    parts.push('完整开局拆法。各套分别计算，不代表先后次序。',t.openingText({...start,clues:[]},v.level));
  }
  if(actual&&row){
    const lesson=t.atStep(game.record,row);
    if(lesson)parts.push(t.exampleText(lesson,v.level));
  }
  return parts.join('\n');
}

function fullReport(){
  if(unified){if(modal.open)modal.close();return scrollSection('opening')}
  if(!inspection.length){notify('本副没有本人手动出牌的记录。');return}
  autoplay=false;
  chartMetric=hasPolicy?'value':'rules';
  const metrics=[...(hasPolicy?[['value','局面分'],['margin','偏好分差'],['choice','实战偏好']]:[['rules','规则分析']]),
    ['head','模拟头游率'],['safe','模拟避双下'],['net','模拟净升级']];
  const tutorial=lan&&G.tutorial?G.tutorial.study(review,inspection):null;
  openBox('整副复盘 · 打 '+face(review.level),`<div id="report">
    ${teachingHeader()}
    <div class="report-intro"><b>${nativeAPI?'整副深度复盘 · '+G.reviewDecisions(review,inspection).length+' 手':'我的决策 · '+inspection.length+' 手'}${myExchange()?' ＋ 开局':''}</b>
      <div id="deep-whole">${wholeButton()}</div></div>
    ${teachingQuestion()}
    <div id="deep-info">${wholeStatus()}</div>
    <div class="ai-text" id="summary"></div>
    ${tutorial?studyGuide(tutorial):''}
    <div class="analysis-top"><div class="switcher chart-metrics">${metrics.map(([key,name])=>btn('metric-'+key,name)).join('')}</div>
      <small id="progress"></small></div>
    <div id="plot"></div><div class="legend"><span>● 实战</span><span id="alternate">○ 备选最高值</span><span style="color:#a25708">● ${lan?'可商榷 / 风险':'风险'}</span><span>● ${lan?'疑问手 / 明确失误':'明确失误'}</span></div>
    ${lan&&hasPolicy?'<details class="review-guide"><summary>红色和橙色是怎么标的？</summary>'+escape(G.reviewLegend)+'「战术提醒」和「收官提醒」来自独立的手牌与牌权检查，表示值得比较，不代表必然失误。</details>':''}
    <div class="desc" id="method"></div>
    <div id="strongest"></div>
    <div id="report-list"></div></div>`,null,true);
  modal.classList.add('report-modal');
  if(tutorial){
    modal.classList.add('study-modal');
    const field=modal.querySelector('#study-question'),id=review.id;
    field.oninput=()=>reportQuestions.set(id,field.value);
  }
  const root=modal.querySelector('#report'), el=id=>root.querySelector('#'+id);
  function paint(){
    const sim=simulationMetric(),rules=chartMetric==='rules';
    const done=inspection.filter(x=>sim?x.out:rules||x.policy).length;
    const failed=inspection.filter(x=>sim?x.out&&!x.out.samples:x.policy?.error).length;
    for(const [key] of metrics)root.querySelector('[data-action="metric-'+key+'"]').classList.toggle('chosen',chartMetric===key);
    el('progress').textContent=(sim?'模拟 ':rules?'本地规则 ':'DanKS ')+done+' / '+inspection.length+(failed?' · '+failed+' 手无数据':'');
    el('plot').innerHTML=rules?'':chartHTML();
    el('alternate').hidden=!sim;
    el('method').textContent=rules?'当前显示本地规则讲评。桌面版安装 DanKS 后可直接看模型评分。':
      chartMetric==='value'?'DanKS 对每次出牌前的局面打分。分值越高，模型越看好我方。相邻两点之间包含其他人的应对，变化不能只归因于你的一手。':
      chartMetric==='margin'?'每一步都以模型首选为 0。实战分数越低，模型越偏向其他选择。它与局面分的单位不同，不能据此计算损失了几级。未入围和只有一种选择的步骤留空。':
      chartMetric==='choice'?'实战打法在模型候选中的选择概率，不能当作胜率。只有一种打法、未入围或模型不可用的步骤留空。':
      '各打法共用同一批暗牌，开局首出最多 96 组，其余步骤最多 24 组。后续由策略 AI 接打。'+
        (chartMetric==='net'?'我方拿头游记正，对方拿头游记负，按升 1 至 3 级计算。':
        chartMetric==='safe'?'纵轴是我方至少一人拿到前两名的模拟比例。':'纵轴是我方拿头游的模拟比例。');
    const gap=inspection.filter(differs).sort((a,b)=>a.margin-b.margin)[0];
    const chosen=priority(inspection.filter(d=>warning(gradeFor(d).kind)||d.marked))||gap||
      inspection.find(d=>gradeFor(d).kind==='tip');
    el('strongest').innerHTML=chosen?btn('inspect-'+chosen.at,
      '重点回看　 第 '+(chosen.at+1)+' 步 · '+escape(gradeFor(chosen).policyGap?gradeFor(chosen).label+' · 模型偏好分差 '+relativeScore(-gradeFor(chosen).policyGap):chosen.notes[0]?.title|| (chosen.marked?'你标记的局面':chosen===gap?'与模型首选分差最大，值得对照':'比较其他打法'))+' '+icon('right',14),'highlight'):
      '<div class="desc">'+(done===inspection.length?'未检出明确失误。可点任一手查看候选打法。':'正在逐手比较…')+'</div>';
    el('report-list').innerHTML=exchangeReportRow()+inspection.map(reportRow).join('');
    const summary=shownReview()?.summary;
    const content=summary?'<b>'+sourceLabel()+'</b>'+G.lessonHTML(summary):'';
    if(el('summary')._content!==content){
      el('summary').innerHTML=content;el('summary')._content=content;
    }
  }
  for(const [key] of metrics)root.querySelector('[data-action="metric-'+key+'"]').onclick=()=>{
    chartMetric=key;paint();updateAnalysis(simulationMetric());
  };
  root.querySelector('#plot').onclick=e=>{if(e.target.hasAttribute('data-plot'))inspectStep(+e.target.getAttribute('data-plot'))};
  repaintReport=paint;paint();updateAnalysis();
}
function inspectStep(at,locate=true){
  if(modal.open)modal.close();
  autoplay=false;
  if(!['issues','choices'].includes(focusList)||!visibleTurns().some(row=>row.at===at))
    focusList=inspection.some(row=>row.at===at);
  index=at;
  if(masked&&!focusList)maskFocus(at+1);
  render();
  if(unified&&locate)scrollSection('steps');
}
let nativeAPI=false;
async function nativeRequest(data){
  let result;
  try{
    const res=await fetch('/api/openai',{method:'POST',headers:{'Content-Type':'application/json','X-Table-Session':storageSession},
      body:JSON.stringify(data),signal:AbortSignal.timeout(310000)});
    result=await res.json();
  }catch{throw Error('本机 API 服务连接中断或等待超时，请检查应用状态。未自动重试。')}
  if(result.error)throw Error(result.error);
  return result;
}
// A separate dialog leaves the report and any custom question intact on cancel.
// Only the signed Mac launcher displays the secure input. No secret is sent here.
function apiDialog(prompt='',title='',whole=false){
  if(!nativeAPI||document.querySelector('#api-dialog'))return Promise.resolve(null);
  const box=document.createElement('dialog');
  box.id='api-dialog';
  box.setAttribute('aria-labelledby','api-title');
  box.innerHTML=`<div class="dialog-title"><h2 id="api-title">${prompt?'API 讲评 · '+escape(title):'API 设置'}</h2></div>
    <p>${prompt?'确认后仅发送下方提问给 OpenAI，按你的 API 账户单独计费。'+(whole?'本次使用高推理，耗时和费用可能增加。':'')+'失败后不会自动重试或改用 Codex。':'只需填写一次 OpenAI API Key。密钥保存在这台 Mac 的钥匙串，掼蛋和德州各自保存，手机不会收到。'}</p>
    <div class="native-setting"><span id="api-state" role="status">正在检查本机设置…</span>
      <button type="button" class="soft" id="edit-key">设置密钥</button></div>
    ${prompt?`<label class="native-setting">讲评模型<select id="api-model"><option value="gpt-6.3-astra">GPT-6.3 Astra</option><option value="gpt-5.4-mini">GPT-5.4 mini</option><option value="gpt-5.4">GPT-5.4</option></select></label>
      <details class="facts"><summary>查看本次提问</summary><pre id="api-preview"></pre></details>`:
      '<p class="desc">点「设置密钥」后在 Mac 安全输入框按 ⌘V 粘贴。保存不会调用 API。更换密钥可在这里操作，删除请用掼蛋研习社应用菜单。</p>'}
    <div class="row foot"><button type="button" class="soft" id="api-cancel" autofocus>${prompt?'取消':'完成'}</button>
    ${prompt?'<button type="button" class="green" id="api-confirm" disabled>确认讲评一次</button>':''}</div>`;
  const pick=id=>box.querySelector('#'+id),edit=pick('edit-key'),state=pick('api-state'),confirm=pick('api-confirm');
  if(prompt)pick('api-preview').textContent=prompt;
  document.body.append(box);
  function keyUI(saved){
    state.textContent=saved?'已在本机设置密钥':'首次使用请先设置密钥';
    edit.textContent=saved?'更换密钥':'设置密钥';
    if(confirm)confirm.disabled=!saved;
  }
  async function setup(change){
    edit.disabled=true;
    if(confirm)confirm.disabled=true;
    try{
      if(change){
        state.textContent='请在 Mac 安全输入框中粘贴密钥';
        if((await nativeRequest({action:'edit',confirmed:true})).changed)return keyUI(true);
      }
      const reply=await nativeRequest({action:'status'});
      if(typeof reply.saved!=='boolean')throw Error('请重新打开研习社。');
      keyUI(reply.saved);
    }catch(e){state.textContent=e.message}
    finally{edit.disabled=false}
  }
  box.addEventListener('click',e=>e.stopPropagation());
  edit.onclick=()=>setup(true);
  return new Promise(resolve=>{
    let selection=null;
    pick('api-cancel').onclick=()=>box.close();
    if(confirm)confirm.onclick=()=>{
      confirm.disabled=true;
      selection={openai:true,model:pick('api-model').value};
      box.close();
    };
    box.onclose=()=>{box.remove();resolve(selection)};
    box.showModal();
    setup(false);
  });
}
async function sendAI(prompt,service=provider,whole=false){
  if(G.exposesCredential(prompt,provider?.key))throw Error('提问中可能含有密钥，已取消发送。');
  if(service?.openai){
    const data=await nativeRequest({action:'review',confirmed:true,model:service.model,prompt,whole});
    if(!data.answer)throw Error('API 未返回讲评，请检查应用和密钥设置。');
    service.usage=data.usage;
    return data.answer;
  }
  if(service)return G.askProvider(service,prompt,{whole,hostSession:deepDesktop?storageSession:null});
  if(!local||!codexSession)throw Error('请先设置 AI 接入，或复制局面自行提问。');
  let data;
  try{
    const res=await fetch('/api/ask',{method:'POST',headers:{'Content-Type':'application/json','X-Table-Session':codexSession},
      body:JSON.stringify({confirmed:true,prompt}),signal:AbortSignal.timeout(310000)});
    data=await res.json();
  }catch(e){
    throw Error(e.name==='TimeoutError'?'等待本机 Codex 超时，请稍后重试。':'与本机服务的连接中断，请检查研习社是否仍在运行。');
  }
  if(!data.answer)throw Error(data.error||'服务已重启，请刷新页面后重试。');
  return data.answer;
}
function attachCopy(preview,button){
  button.onclick=async()=>{
    try{await navigator.clipboard.writeText(preview.value);button.textContent='已复制'}
    catch{preview.focus();preview.select();button.textContent=document.execCommand('copy')?'已复制':'请手动复制选区'}
  };
}
let deepJob=null,deepError=null;
const reviewService=service=>service?.openai?'OpenAI':service?service.url+' '+service.model:'Codex';
const deepDesktop=!!(lan&&local);
const viewKey=(id,seat)=>seat?id+'-view'+seat:id;
const channels=['codex','api','custom'],selectedChannels=new Map();
const channelOf=service=>service?.openai?'api':service?'custom':'codex';
const channelKey=(id,channel)=>channel==='codex'?id:id+'/'+channel;
const channelData=(channel,id=review?.id)=>comments.get(channelKey(id,channel));
function currentChannel(id=review?.id){
  return selectedChannels.get(id)||channels.find(k=>channelData(k,id)?.whole)||channels.find(k=>channelData(k,id)?.full)||
    channels.find(k=>channelData(k,id)?.notes.size)||channelOf(provider);
}
const shownReview=()=>channelData(currentChannel());
const deepLocation=(channel=channelOf(provider))=>({id:reviewBase.id,seat:reviewSeat,channel});
function usageText(usage){
  return Number.isInteger(usage?.input_tokens)&&Number.isInteger(usage?.output_tokens)?
    ' · 输入 '+usage.input_tokens+' / 输出 '+usage.output_tokens+' tokens':'';
}
const deepState=key=>{
  if(!comments.has(key))comments.set(key,{notes:new Map(),summary:''});
  return comments.get(key);
};
function applySingle(c,item){
  c.sources??=new Map();c.sources.set(item.step,item.source);
  c.notes.set(item.step,item.comment);
  c.usage??=new Map();c.usage.set(item.step,item.usage);
  if(item.blind){
    c.blind??=new Map();
    c.blind.set(item.step,item.blind);
  }
}
function applyWhole(c,item,expected){
  c.full=item;
  c.summary=item.summary;
  c.source=item.source;
  c.wholeNotes=new Map(item.steps.map(x=>[x.step,x.comment]));
  c.total=expected.length;
  c.covered=expected.filter(n=>c.wholeNotes.has(n)).length;
  c.whole=!!item.summary.trim()&&c.total>0&&c.covered===c.total;
  for(const [n,note] of c.wholeNotes)if(!c.sources?.has(n))c.notes.set(n,note);
}
function restoreDeep(records,saved){
  for(const r of records)for(const [seat,data] of Object.entries(saved[r.id]||{})){
    try{
      let expected;
      for(const channel of channels){
        const savedChannel=channel==='codex'?data:data[channel];
        if(!savedChannel?.whole&&!savedChannel?.singles?.length)continue;
        const c=deepState(channelKey(viewKey(r.id,+seat),channel));
        if(savedChannel.whole){
          if(!expected){
            const view=G.rotateRecord(r,+seat);
            expected=G.reviewSteps(view,G.reviewDecisions(view));
          }
          applyWhole(c,savedChannel.whole,expected);
        }
        for(const item of savedChannel.singles)applySingle(c,item);
      }
    }catch{notify('有一份讲评暂时无法读取，原文件仍在本机。')}
  }
}
// Never serialize a provider config or its in-memory endpoint fingerprint.
// A failed write can be replayed here without asking the AI a second time.
async function saveDeep(c,entry){
  if(!deepDesktop||removed.has(entry.id))return;
  const key=entry.kind==='whole'?'whole':entry.step;
  c.unsaved??=new Map();
  const attempt={entry};
  c.unsaved.set(key,attempt);
  const write=(async()=>{
    try{
      const res=await fetch('/api/deep-reviews',{method:'POST',headers:{'Content-Type':'application/json','X-Table-Session':storageSession},
        body:JSON.stringify(entry),signal:AbortSignal.timeout(15000)});
      const data=await res.json();
      if(!res.ok||!data.ok){
        attempt.error=res.status===403?'本机服务已重启，请先复制讲评再刷新。':data.error||'本机写入失败。';
        return;
      }
      if(c.unsaved.get(key)===attempt)c.unsaved.delete(key);
    }catch{attempt.error='未能连接本机存档服务。'}
  })();
  pendingWrites.add(write);
  try{await write}finally{pendingWrites.delete(write)}
}
async function retrySave(){
  const c=shownReview();
  if(!c?.unsaved?.size)return;
  const retries=[...c.unsaved.values()].filter(item=>item.error).map(item=>saveDeep(c,item.entry));
  refreshDeep();
  await Promise.all(retries);
  refreshDeep();
  notify(c.unsaved.size?'仍有讲评未保存，请先保留这个页面。':'讲评已保存到本机。');
}
function saveLabel(c){
  if(!deepDesktop||!review.result)return '仅本页保留';
  if(!c?.unsaved?.size)return '已保存到本机';
  const failed=[...c.unsaved.values()].find(x=>x.error);
  return failed?`<span class="deep-error" role="alert">仅本页保留 · ${escape(failed.error)}</span> ${btn('retry-save','重试保存','text-link',tooltip('只写入本机，不调用 AI'))}`:'正在保存到本机…';
}
async function rememberStep(r,location,step,source,text,blind=false,service=provider){
  if(removed.has(location.id))return;
  selectedChannels.set(r.id,location.channel);
  const c=deepState(channelKey(r.id,location.channel));
  const item={step,source:source+(source.endsWith('独立')?'讲评':' 讲评'),comment:text,usage:service?.usage};
  if(blind)item.blind={source,text,service:reviewService(service),usage:service?.usage};
  applySingle(c,item);
  if(!r.result)return;
  const prior=c.blind?.get(step);
  if(prior)item.blind={source:prior.source,text:prior.text,service:['Codex','OpenAI'].includes(prior.service)?prior.service:'API',usage:prior.usage};
  await saveDeep(c,{...location,kind:'single',...item});
}
function deepText(step,text){
  const c=shownReview(),initial=c?.blind?.get(step),whole=c?.wholeNotes?.get(step);
  const before=initial&&initial.text!==text?`<details class="facts"><summary>之前的独立判断</summary>${G.lessonHTML(initial.text)}</details>`:'';
  const extra=whole&&whole!==text?`<details class="facts"><summary>整副复盘中的讲评</summary>${G.lessonHTML(whole)}</details>`:'';
  return text?`<section class="deep-text">${before}<b>${sourceLabel(step)}</b>${c?.usage?.get(step)?'<small class="usage">'+usageText(c.usage.get(step)).slice(3)+'</small>':''}${G.lessonHTML(text,'fold')}${extra}</section>`:'';
}
function isStep(job,step){return job?.id===review.id&&job.step===step}
function jobLabel(){
  return escape(deepJob.source)+' · '+deepJob.phase+' <span class="deep-seconds">'+Math.floor((Date.now()-deepJob.started)/1000)+'</span> 秒';
}
function channelButtons(step){
  const whole=step===null;
  return channels.map(channel=>{
    const c=channelData(channel),chosen=currentChannel()===channel;
    const name=channel==='api'?'API':channel==='custom'?channelTitle(channel):'Codex';
    const done=whole?c?.whole:c?.sources?.has(step);
    const can=channel==='api'?nativeAPI:channel===channelOf(provider)&&!!aiSource();
    const busy=deepJob?.channel===channel&&isStep(deepJob,step);
    if(done){
      if(chosen&&whole)return '<span class="deep-flag">已整副深度复盘</span>';
      return btn(chosen?'read-deep':'view-channel-'+channel,nativeAPI||!chosen?'查看 '+name:'查看深度讲评',chosen?'green':'soft',tooltip('查看已生成的讲评，不消耗额度'));
    }
    if(!can){
      if(!chosen&&!whole&&c?.wholeNotes?.has(step))return btn('view-channel-'+channel,'查看 '+name,'soft');
      return '';
    }
    const retry=whole&&c?.full||isStep(deepError,step)&&deepError.channel===channel;
    const label=nativeAPI?name+' 讲评':whole?'整副深度复盘':'AI 深度复盘';
    const action=channel==='api'?(whole?'api-whole':'api-step'):(whole?'ai-whole':'deep-step');
    return btn(action,busy?'分析中…':(retry?'重试':'')+label,channel==='api'?'api-action':'green',
      disabled(!!deepJob)+' '+tooltip(channel==='api'?'预览并确认一次 API 讲评':'点击发送至 '+name+'，使用额度'));
  }).join('');
}
function stepControls(step,localButton){
  const source=aiSource(),c=shownReview(),done=c?.sources?.has(step);
  const choices=step===null?'':channelButtons(step);
  if(!choices)return `<div class="review-buttons">${localButton}${btn('ask',source?'追问 '+source:'复制提问','green')}</div>`;
  const caption=deepJob?jobLabel():done?saveLabel(c):nativeAPI?'独立判断 · API 需确认':source+(lan?' · 独立判断':' · 仅本手')+' · 使用额度';
  return `<div class="review-buttons">${localButton}${choices}</div>
    <div class="deep-info"><span role="status">${caption}</span>${done&&lan&&(source||nativeAPI)?btn('compare-play','对照实战','text-link'):btn('ask',done?'自定义提问':'预览提问','text-link')}</div>
    ${isStep(deepError,step)?`<p class="deep-error" role="alert">${escape(deepError.message)}</p>`:''}`;
}
function wholeButton(){
  return channelButtons(null)||btn('ai-whole','复制整副提问','green');
}
const partialLabel=c=>'整副讲评 '+c.covered+' / '+c.total+' 手'+(!c.summary?' · 缺总评':'');
function wholeStatus(){
  const c=shownReview(),source=aiSource();
  const service=provider?'自选 API · '+escape(provider.model):'本机 Codex';
  const summary=c?.full?(c.whole?'本次指定的 '+c.total+' 个决策均有讲评':partialLabel(c)+' · 未完成')+' · '+saveLabel(c)+usageText(c.full.usage):'';
  let message='';
  if(deepJob)message=jobLabel()+(isStep(deepJob,null)?'。可关闭报告看其他步骤，请保留本页。':'。请等待上一条讲评完成。');
  else if(nativeAPI&&!c?.whole)message='附本人手牌、实战、公开记录和所填问题。'+(source?service+' 直接发送。':'')+'API 单独计费，确认后发送。';
  else if(!c?.whole)message=source?`${service}　点击后发送本副牌面、实战、公开记录和所填问题，使用额度。${lan?'重点讲有选择的手，不附 DanKS 排名。':''}`:
    (guest?'手机可复制提问。':'当前未接入 AI，可设置 API 或复制提问。');
  const channel=currentChannel();
  const repeat=lan&&!deepJob&&c?.whole&&(channel==='api'?nativeAPI:channel===channelOf(provider)&&source);
  const links=(!guest&&!deepJob&&(!c?.whole||nativeAPI)?btn('setup-report',nativeAPI?'其他接入':'AI 接入','text-link'):'')+
    ((source||nativeAPI)&&!deepJob?btn('preview-whole','预览提问','text-link'):'');
  const other=channels.filter(k=>k!==currentChannel()&&channelData(k)?.full&&!channelData(k).whole)
    .map(k=>btn('view-channel-'+k,'查看未完成的'+(k==='api'?' API ':k==='codex'?' Codex ':'自选 API ')+'讲评','text-link')).join('');
  return `${summary?`<div class="deep-info saved-status">${summary}</div>`:''}
    <div class="deep-info"><span role="status">${message}</span><span>${other}${links}</span></div>
    ${repeat?`<details class="study-repeat"><summary>用新问题重新讲评</summary>
      <p>会把本副手牌、公开记录、实战和上面的问题再次发送给 ${channel==='api'?'OpenAI API':service}，使用额度。仅在收到完整回复后替换这个来源的整副讲评，单独保存的逐手讲评不变。</p>
      ${btn('redo-whole-'+channel,channel==='api'?'预览 API 重评':'确认重新讲评','soft')}</details>`:''}
    ${isStep(deepError,null)?`<p class="deep-error" role="alert">${escape(deepError.message)}</p>`:''}`;
}
function refreshDeep(){
  if(page==='library'||page==='profile')return render();
  if(page!=='replay'||!review)return;
  if(unified)return refreshReport();
  if(!deepJob&&focusList)for(const row of inspection){
    const nav=app.querySelector('[data-action="focus-'+row.at+'"]');
    if(nav)nav.outerHTML=navRow(row);
  }
  const side=app.querySelector('.insights');
  if(side){
    const holder=document.createElement('div');
    holder.innerHTML=sidePanel(G.restore(review,Math.max(0,index)));
    // Replace only the commentary and buttons, leaving drafts and focus intact.
    const body=side.querySelector('#commentary');
    if(body&&holder.querySelector('#commentary')){
      body.replaceWith(holder.querySelector('#commentary'));
      side.querySelector('.log-bottom').replaceWith(holder.querySelector('.log-bottom'));
    }else side.replaceWith(holder.firstElementChild);
  }
  if(modal.open&&modal.querySelector('#report')){
    const question=modal.querySelector('#study-question');
    if(question)question.disabled=!!deepJob;
    modal.querySelector('#deep-whole').innerHTML=wholeButton();
    modal.querySelector('#deep-info').innerHTML=wholeStatus();
    repaintReport?.();
  }
}
async function prepareWhole(r,rows,active,progress,question=reportQuestion(r)){
  if(lan){
    const selected=G.reviewDecisions(r,rows);
    const teaching=G.tutorial?.briefing(r,rows,question)||'';
    return G.summaryText(r,selected,{independent:true,verify:G.compactEvidence,teaching});
  }
  if(hasPolicy)for(const row of rows){
    if(row.policy)continue;
    progress?.('正在整理本机 DanKS 的候选打法… '+rows.filter(d=>d.policy).length+' / '+rows.length);
    await requestPolicy(row,G.view(G.restore(r,row.at)));
    if(!active())return null;
  }
  return G.summaryText(r,rows);
}
// Only explicit deep-review buttons reach this path. Capture the selected
// position and service before yielding so navigation cannot redirect a request.
async function deepReview(whole,official=false,replace=false,requested=null){
  const channel=requested||(official?'api':channelOf(provider));
  if(deepJob||!readySource(channel)||!review)return;
  const r=review,rows=inspection,location=deepLocation(channel),question=reportQuestion(review);
  let source=sourceNames[channel],service=channel==='custom'?provider:null;
  const step=whole?null:selectedStep(),row=whole?null:selectedRow();
  if(!whole&&!(step===0?myExchange():row))return;
  if(replace&&(!whole||!channelData(channel)?.whole||currentChannel()!==channel))return;
  if(whole?channelData(channel)?.whole&&!replace:channelData(channel)?.sources?.has(step))return;
  autoplay=false;stopTimer();
  deepError=null;
  const job=deepJob={id:r.id,step,channel,started:Date.now(),source,phase:'正在整理牌局'};
  const timer=setInterval(()=>{
    for(const clock of document.querySelectorAll('.deep-seconds'))clock.textContent=Math.floor((Date.now()-job.started)/1000);
  },1000);
  const active=()=>!removed.has(location.id);
  const warnOnExit=e=>{if(active()){e.preventDefault();e.returnValue=''}};
  if(unified)window.addEventListener('beforeunload',warnOnExit);
  try{
    refreshDeep();
    let prompt;
    if(whole){
      // Yield to paint the busy state before evaluating the legal routes.
      await new Promise(resolve=>setTimeout(resolve,30));
      prompt=await prepareWhole(r,rows,active,null,question);
    }else if(step===0)prompt=G.exchangeText(r,{actual:!lan});
    else {
      const game=G.restore(r,row.at);
      if(!lan&&hasPolicy&&!row.policy)await requestPolicy(row,G.view(game));
      prompt=stepPrompt(game,row,{model:!lan&&hasPolicy&&!row.forced&&row.legalCount!==1});
    }
    if(!active()||!prompt)return;
    if(official){
      if(review!==r||page!=='replay')return;
      if(whole?!unified&&(!modal.querySelector('#report')||!modal.open):step!==selectedStep())return;
      service=await apiDialog(prompt,whole?'整副深度复盘':step?'第 '+step+' 步':'开局进还贡',whole);
      if(!service||!active()||review!==r||page!=='replay'||(!whole&&step!==selectedStep()))return;
      job.source=source='API · '+service.model;
    }
    job.phase='等待回复';
    job.started=Date.now();
    refreshDeep();
    const answer=await sendAI(prompt,service,whole);
    if(!active())return;
    const c=deepState(channelKey(r.id,channel));
    if(whole){
      const expected=G.reviewSteps(r,lan?G.reviewDecisions(r,rows):rows);
      const report=G.readDeepReport(answer,expected,replace?null:c.full);
      if(replace&&(!report.summary.trim()||report.steps.length!==expected.length))
        throw Error('本次回复不完整，已保留原来的整副讲评。');
      selectedChannels.set(r.id,channel);
      report.source=source+' 讲评';
      if(service?.usage)report.usage=service.usage;
      if(!replace&&c.full&&c.full.source!==report.source&&c.full.steps.some(item=>!report.steps.some(n=>n.step===item.step&&n.comment!==item.comment)))
        report.source='多次合并讲评';
      applyWhole(c,report,expected);
      if(r.result)await saveDeep(c,{...location,kind:'whole',...report});
    }else await rememberStep(r,location,step,source+(lan?' · 独立':''),answer,!!lan,service);
    if(!active())return;
    notify(c.unsaved?.size?'讲评已生成，本机保存未完成。':whole&&!c.whole?partialLabel(c)+'，可重试。':
      source+' 已完成'+(whole?'整副':step?'第 '+step+' 步':'开局')+'讲评。');
  }catch(e){
    if(active()){
      deepError={id:r.id,step,channel,message:source+' · '+(e.message||'请求未完成，可稍后重试。')};
      notify('深度复盘未完成，本地分析仍然可用。');
    }
  }finally{
    clearInterval(timer);
    window.removeEventListener('beforeunload',warnOnExit);
    deepJob=null;refreshDeep();
    if(page==='replay'&&review?.id===r.id){
      if(whole&&modal.open&&!deepError&&shownReview()?.summary)modal.querySelector('#summary')?.scrollIntoView({block:'nearest'});
      if(!whole&&step===selectedStep()&&!deepError&&document.activeElement?.id!=='my-note'){
        const body=app.querySelector('.insight-body');if(body)body.scrollTop=0;
      }
    }
  }
}
async function wholeAI(){
  const r=review,rows=inspection,source=unified?(readySource(reportSource())?sourceNames[reportSource()]:''):aiSource();
  const explanation=source?(deepDesktop&&r.result?'讲评会自动保存到本机牌谱库。':'讲评仅在本页保留。'):guest?'复制后可粘贴到自己的聊天窗口。':'复制后可粘贴到聊天，也可配置自己的 API。';
  openBox('整副提问 · '+(source||'复制提问'),`<p class="desc">附上${hasExchange(r)?'进还贡、':''}本人起手牌及截至最后一次本人决策的公开记录，不附其他三家手牌。${explanation}</p>
    <textarea id="preview" readonly aria-label="整副复盘的提问内容"></textarea>
    <div class="row foot">${btn('report','返回整副复盘','soft')}${btn('copy-prompt','复制提问','soft')}${source||guest?'':btn('setup-whole','设置 API','green')}</div>`,null,true);
  const preview=modal.querySelector('#preview'),copy=modal.querySelector('[data-action="copy-prompt"]');
  copy.disabled=true;
  const prompt=await prepareWhole(r,rows,()=>preview.isConnected&&modal.open,t=>preview.value=t);
  if(!prompt)return;
  preview.value=prompt;copy.disabled=false;attachCopy(preview,copy);
}
function providerDialog(done=null){
  if(guest)return openBox('手机复盘','<p>联机版使用本地分析，不共享主机的 Codex 和密钥。你可以复制局面，粘贴到自己的聊天窗口提问。</p>');
  if(hosted&&!local&&!window.isSecureContext)return openBox('离线复盘', '<p>当前连接不支持填写密钥。可以继续在本地分析或复制提问，在受信任的 HTTPS 页面使用自己的服务。</p>'+btn('close','知道了','green main'));
  openBox('DeepSeek / 自选 API',`<p class="desc">离线训练和本机复盘无需配置。选择预设可自动填写地址和模型，确认设置不会调用服务。</p>
    <div class="provider-presets" aria-label="选择兼容服务">
      ${btn('preset-flash','DeepSeek Flash','soft')}${btn('preset-pro','DeepSeek Pro','soft')}${btn('preset-custom','其他兼容服务','soft')}
    </div><div class="api-fields">
    <label>Chat Completions 服务地址<input id="url" type="url" placeholder="https://服务地址/v1" autocomplete="off" spellcheck="false"></label>
    <label>模型名称<input id="model" placeholder="可填写服务商提供的其他模型 ID" autocomplete="off" spellcheck="false"></label>
    <label>API 密钥<input id="key" type="password" placeholder="输入所选服务的密钥" autocomplete="off" spellcheck="false"></label></div>
    <p class="desc" id="provider-dest"></p>
    <p class="desc">密钥仅本次运行有效，刷新或退出即清除。点击发送或深度复盘时才提交提问，可能产生费用。${nativeAPI?'钥匙串中的 OpenAI 密钥不会用于这里。':''}</p>
    <div class="provider-error" role="status"></div>
    <div class="row foot">${btn('disconnect',codexSession?'断开并切回 Codex':'断开自选 API','soft')}${btn('save-provider','本次使用 API','green')}</div>`);
  const field=k=>modal.querySelector('#'+k);
  const urlField=field('url'),modelField=field('model'),keyField=field('key');
  const presets={flash:'deepseek-flash',pro:'deepseek-v4-pro',custom:''};
  if(provider){urlField.value=provider.url;modelField.value=provider.model}
  const update=()=>{
    const known=urlField.value===G.deepSeekURL;
    urlField.readOnly=known;
    field('provider-dest').textContent=known?
      (deepDesktop?'由本机转发至 api.deepseek.com。':'浏览器直连 api.deepseek.com。')+'请填写你自己的 DeepSeek API 密钥。':
      '自选服务由浏览器直连，须允许跨域请求（CORS）。请核对收件地址并使用限额密钥。';
    keyField.placeholder=provider?.url===urlField.value?'已配置，留空沿用当前密钥':'输入所选服务的密钥';
    modal.querySelector('.provider-error').textContent='';
    for(const [preset,id] of Object.entries(presets)){
      const selected=id?known&&modelField.value===id:!known;
      modal.querySelector('[data-action="preset-'+preset+'"]').setAttribute('aria-pressed',String(selected));
    }
  };
  for(const [preset,id] of Object.entries(presets)){
    modal.querySelector('[data-action="preset-'+preset+'"]').onclick=()=>{
      const next=id?G.deepSeekURL:'';
      if(urlField.value!==next)keyField.value='';
      urlField.value=next;modelField.value=id;update();
      (id?keyField:urlField).focus();
    };
  }
  urlField.oninput=()=>{keyField.value='';update()};
  modelField.oninput=update;
  update();
  const exit=()=>{keyField.value='';modal.close();modal.innerHTML='';afterClose=null;render();if(done)done()};
  modal.querySelector('[data-action="disconnect"]').onclick=()=>{provider=null;abilitySource='';exit()};
  modal.querySelector('[data-action="save-provider"]').onclick=()=>{
    try{
      const url=urlField.value.trim(),model=modelField.value.trim();
      const key=keyField.value.trim()||(url===provider?.url?provider.key:'');
      provider=G.validateProvider({url,model,key});
      abilitySource='custom';
      if(unified&&page==='replay'&&review)selectedChannels.set(review.id,'custom');
      exit();
    }catch(e){modal.querySelector('.provider-error').textContent=e.message}
  };
}

async function copyGame(r){
  if(!r?.result)return;
  try{
    const code=G.encodeReplay(r);
    await navigator.clipboard.writeText(code);
    notify('已复制整副分享码，包含四家手牌。');
  }catch{shareReplay(r)}
}
async function removeRecord(r){
  const id=r.id;
  if(local){
    await Promise.all([...pendingWrites]);
    const response=await fetch('/api/remove',{method:'POST',headers:{'Content-Type':'application/json','X-Table-Session':storageSession},
      body:JSON.stringify({id,revision:r.revision||0}),signal:AbortSignal.timeout(10000)});
    if(response.status===409)throw Error('牌谱刚有更新，请刷新后再操作。');
    if(!response.ok||!(await response.json()).ok)throw Error('本地服务未能移除牌谱，请重启研习社再刷新。');
  }
  const next=records.filter(item=>item.id!==id);
  const cache=read('archive',[]);
  if(cache.some(item=>item.id===id)&&!put('archive',cache.filter(item=>item.id!==id)))throw Error('浏览器未能清除本地副本。');
  if(lan&&roomInfo(id)){
    rooms.delete(id);forget('code.'+id);
    forget('roster.'+id);put('removedRoomRecord',id);
  }
  removed.add(id);records=next;
  if(deepDesktop)discardProfileRefs(id);
  desktopSaveErrors.delete(id);
  if(read('current',null)?.r?.id===id)forget('current');
  if(reviewBase?.id===id){reviewBase=review=null;reviewSeat=0;inspection=[]}
  for(let seat=0;seat<4;seat++){
    const key=viewKey(id,seat);
    if(deepError?.id===key)deepError=null;
    for(const channel of channels)comments.delete(channelKey(key,channel));
    selectedChannels.delete(key);
  }
  delete personal[id];
  for(let step=0;step<=r.actions.length;step++){
    const key=noteKey(id,step);
    desktopSaveErrors.delete(key);
    if(writing.has(key)){clearTimeout(writing.get(key).timer);writing.delete(key)}
    forget(key);
  }
}
let removing=false;
async function confirmRemove(r,after){
  if(removing||!r)return;
  removing=true;
  const buttons=[...modal.querySelectorAll('button')];
  buttons.forEach(b=>b.disabled=true);
  try{
    if(records.some(x=>x.id===r.id))await removeRecord(r);
    modal.close();after();
  }catch(e){
    buttons.forEach(b=>b.disabled=false);
    notify(e.message||'删除未完成，请检查本地服务。');
  }finally{removing=false}
}
function deleteDialog(r){
  if(!r)return;
  const active=r.id===g.record.id;
  openBox('删除这副牌谱？',`<div class="code-meta">${dealTitle(r)} · 打 ${face(r.level)} · ${r.actions.length} 步<span>${date(r.created)}</span></div>
    <p>${local?'这副牌和关联的笔记、讲评会移到本机回收目录。':'这副牌和关联的笔记会从当前浏览器删除，无法撤销。'}${active?'当前牌桌也会回到待开局状态。':''}其他牌谱和分支会保留。</p>
    <div class="row foot">${btn('close','取消','soft')}${btn('delete-confirm',icon('trash',17)+'确认删除','green danger')}</div>`);
  modal.querySelector('[data-action="delete-confirm"]').onclick=()=>confirmRemove(r,()=>{
    if(active)newDeal();
    page='library';render();notify('已从牌谱列表移除。');
  });
}
function redealDialog(){
  const r=g.record,canKeep=phase==='playing'&&(r.actions.length||r.marks.length||r.quizzes.length);
  openBox('换一副牌？',`<p>${r.drill?'按当前专项条件重新发牌，随机项重新抽取。':'保留本副等级和上副名次，重新发牌。'}${series?'放弃的这副不计入进度。':''}</p>
    <p class="desc">新牌记录 · ${saveLabels[prefs.saving]}${records.some(x=>x.id===r.id)?'。不留记录会同时移除本副已经保存的进度。':''}</p>
    ${btn('discard-redeal','不留记录，换一副','green main')}
    ${canKeep?btn('keep-redeal','保存当前进度，换一副','soft main'):''}
    ${btn('close','继续这副','plain main')}`);
}
function reshuffle(){
  const r=g.record;
  if(r.drill)return dealDrill(r.drill);
  const fresh=G.deal();
  if(r.last.length)Object.assign(fresh,{last:r.last.slice(),levels:r.levels.slice(),level:r.level,number:r.number,exposed:null});
  stopTimer();resetChoice();autoSeat=false;paused=false;lastQuizStep=-1;useSaveMode();
  g=G.begin(fresh);page='table';
  if(phase==='ready'){persist();render()}else startDeal();
}
// Room metadata is local to this installation. Keep v1 exports and GD1 share codes unchanged.
const rooms=new Map();
let libraryMode='all',syncing=false;
function roomInfo(id){
  if(rooms.has(id))return rooms.get(id);
  if(lan&&id){
    const roster=read('roster.'+id,null);
    if(Array.isArray(roster)&&roster.length===4){
      const info={roster,code:read('code.'+id,''),observer:false};
      rooms.set(id,info);return info;
    }
  }
}
function unpackRecord(raw){
  if(raw._room){
    const {_room,...record}=raw;
    if(Array.isArray(_room.roster)&&_room.roster.length===4)rooms.set(record.id,_room);
    return record;
  }
  return raw;
}
async function refreshLibrary(){
  if(!lan?.host||syncing||document.hidden||!['library','profile'].includes(page))return;
  syncing=true;
  try{
    const batch=await api('records');
    if(!['library','profile'].includes(page))return;
    const ids=new Set(records.map(r=>r.id));
    const fresh=batch.filter(r=>r._room&&!removed.has(r.id)&&!ids.has(r.id)).map(unpackRecord);
    if(fresh.length){records.push(...fresh);render()}
  }catch{ /* Keep the loaded library available through a temporary disconnect. */ }
  finally{syncing=false}
}
if(lan?.host){
  setInterval(refreshLibrary,5000);
  window.addEventListener('focus',refreshLibrary);
}
// The unified library has one review entry. Summarize each seat once, even
// when several providers have analyzed the same hand.
function libraryReviewStatus(r,room){
  const badges=[];
  for(let s=0;s<4;s++){
    const key=viewKey(r.id,s),who=escape(room?.roster?.[s]||positions[s]);
    if(deepJob?.id===key){
      badges.push('<span class="review-status busy">'+who+' · 正在分析</span>');
      continue;
    }
    const saved=channels.map(k=>channelData(k,key)).filter(c=>c?.full||c?.notes?.size);
    const c=saved.find(c=>c.whole)||saved.find(c=>c.full)||saved[0];
    if(!c)continue;
    const label=c.whole?'已整副深度复盘':c.full?'深度复盘未完成':c.sources?.size?'已讲评 '+c.sources.size+' 手':'已有讲评';
    const temporary=c.unsaved?.size||!deepDesktop||!r.result;
    const style=c.full&&(!c.whole||temporary)?'partial':c.whole?'complete':'';
    badges.push('<span class="review-status '+style+'">'+who+' · '+label+(temporary?' · 仅本页':'')+'</span>');
  }
  return badges.length?'<div class="deep-badges">'+badges.join('')+'</div>':'';
}
function deepBadges(r,room){
  if(lan)return libraryReviewStatus(r,room);
  const badges=[];
  for(let s=0;s<4;s++)for(const channel of channels){
    const c=channelData(channel,viewKey(r.id,s));
    if(!c?.full&&!c?.sources?.size)continue;
    const who=room?.roster?.[s]||positions[s];
    const name=c.full?c.whole?'已整副深度复盘':partialLabel(c)+' · 未完成':'已深度复盘 '+c.sources.size+' 手';
    const source=c.full?.source||[...c.sources.values()].at(-1);
    const origin=channel==='api'?'OpenAI API':source?.includes('Codex')?'Codex':source?.includes('DeepSeek')?'DeepSeek API':source?.includes('API')?'自选 API':'多次讲评';
    const saved=c.unsaved?.size||!deepDesktop||!r.result?' · 仅本页':'';
    const label=escape(who)+' · '+name+' · '+origin+saved;
    badges.push(btn('read-saved-'+s+'_'+escape(r.id)+(channel==='codex'?'':'_'+channel),label+icon('right',13),
      'saved-deep '+(c.unsaved?.size?'partial':c.whole?'complete':c.full?'partial':'individual'),tooltip('查看讲评，无需再次调用 AI')));
  }
  return badges.length?'<div class="deep-badges">'+badges.join('')+'</div>':comments.has(r.id)&&comments.get(r.id).notes.size?'<small>已有讲评</small>':'';
}
function showSaved(id,seat,channel='codex'){
  const r=records.find(r=>r.id===id),c=channelData(channel,viewKey(id,seat));
  selectedChannels.set(viewKey(id,seat),channel);
  if(!r||!c)return;
  if(!r.result)return openReview(r);
  loadReview(r);
  if(seat)switchReviewSeat(seat);
  if(c.full)return fullReport();
  const n=[...c.sources.keys()].sort((a,b)=>a-b)[0];
  if(n===0)return action('inspect-exchange');
  inspectStep(n-1);
}
function savedList(){
  const all=records.filter(r=>r.actions.length||r.result||r.quizzes.length||r.marks.length).sort((a,b)=>b.created-a.created);
  const online=all.filter(r=>roomInfo(r.id)).length;
  const games=all.filter(r=>libraryMode==='all'||!!roomInfo(r.id)===(libraryMode==='room'));
  const filter=lan?`<div class="library-filter" aria-label="牌谱来源">${[['all','全部',all.length],['single','单人',all.length-online],['room','联机',online]].map(([key,label,n])=>
    btn('filter-'+key,label+' '+n,key===libraryMode?'chosen':'','aria-pressed="'+(key===libraryMode)+'"')).join('')}</div>`:'';
  const rows=games.map(r=>{
    const winning=r.result?.team===0,id=escape(r.id),room=roomInfo(r.id);
    const state=room?.observer?escape(room.roster[r.result.finish[0]])+' 头游':
      r.result?(winning?'我方':'对方')+(r.result.win&&!r.drill?'过 A':'头游'):(r.id===g.record.id?'进行中':'未结束');
    const human=r.actions.some(a=>a.actor==='human');
    const title=room?'第 '+r.number+' 副':dealTitle(r);
    const tag=lan?`<em class="record-kind ${room?'network':''}">${room?'联机':'单人'}</em> `:'';
    const roster=room?`<small class="game-roster">${escape(room.roster[0])}、${escape(room.roster[2])} <i>对阵</i> ${escape(room.roster[1])}、${escape(room.roster[3])}</small>`:'';
    const details=room?(room.code?'房间 '+escape(room.code):'联机记录')+(room.observer?' · 主机未入座':''):(bots[r.strength]||'本地')+' 陪练';
    return `<article class="record library-item">
      <div class="seal">${face(r.level)}</div>
      <div class="rec-info"><b>${tag}${title} · 打 ${face(r.level)} ${r.parent?' · 分支':''}</b>
        <small>${date(r.created)}　${details}</small>${roster}${deepBadges(r,room)}
        <span><span class="outcome ${winning?'win':''}">${state}</span>　${r.actions.length} 步　${icon('flag',13)} ${r.marks.length}</span></div>
      <div class="record-actions">
      ${r.result?btn('copy-game-'+id,'复制分享码','soft scan',tooltip('复制分享码，含四家底牌')):''}
      ${human&&r.result?btn('practice-'+id,'盲练','soft scan'):''}
      ${lan?btn('review-'+id,'复盘','green scan'):
        (human||room?btn('scan-'+id,'整副复盘','green scan'):'')+btn('review-'+id,'逐手回放 '+icon('right',15),'soft scan')}
      ${btn('delete-game-'+id,icon('trash',16)+'删除','plain scan delete-one')}</div></article>`;
  }).join('');
  const note=lan?(local?(offline?'电脑存档暂不可用，当前仅显示浏览器里的牌谱。':'单人和联机牌谱保存在这台 Mac 上。'):'仅显示本设备保存的牌谱。')+'分享码包含四家底牌。':
    all.length+' 副本地牌谱 · 分享码含四家底牌，逐手回放中可分享指定步骤。';
  return `<main class="paper"><div class="intro library-intro"><div><h1>牌谱库</h1><p>${note}</p></div>
     <div class="row">${btn('import',icon('save',16)+'导入牌谱','soft')}${btn('receive-code','输入分享码','green')}<input id="load-json" type="file" hidden accept=".json,application/json"></div></div>
     ${filter}${rows||empty(libraryMode==='room'?'还没有联机牌谱。同桌打完一副后会自动保存。':'还没有保存的牌谱。可在设置中选择保存方式。','archive')}</main>`;
}
function empty(msg,i){
  return `<div class="empty">${icon(i,44)}<p>${msg}</p>${btn('nav-table','去牌桌','soft')}</div>`;
}
function availableRecords(){
  const all=records.some(r=>r.id===g.record.id)?records.slice():[g.record,...records];
  return all.sort((a,b)=>b.created-a.created);
}
// The desktop and its guests never share an ability history. A local profile
// references the original seat only, including when review was rotated.
let abilityRange=read('abilityRange',20),abilityDim='shape',abilitySource='',abilityError='',abilityData=null;
if(![10,20,50,0].includes(abilityRange))abilityRange=20;
const profilesKey='abilityReports.v1',importKey='importedRecords.v1';
const oldImports=read(importKey,[]),importIds=new Set(Array.isArray(oldImports)?oldImports:[]);
const oldProfiles=read(profilesKey,[]);
let abilityReports=Array.isArray(oldProfiles)?oldProfiles.filter(x=>x?.sections&&Array.isArray(x.ref)&&typeof x.summary==='string'):[];
function discardProfileRefs(id){
  if(importIds.delete(id))put(importKey,[...importIds]);
  const retained=abilityReports.filter(x=>!x.ref.includes(id));
  if(retained.length!==abilityReports.length){
    abilityReports=retained;
    desktopSaved(profilesKey,put(profilesKey,retained));
  }
  abilityData=null;
}
function abilityInputs(){
  const candidates=availableRecords().filter(r=>!removed.has(r.id)&&!importIds.has(r.id)&&!roomInfo(r.id)?.observer);
  // The live record may be newer than the last archive write.
  const list=candidates.map(r=>r.id===g.record.id?g.record:r);
  return G.abilities.build({records:list,exercises:G.practiceResults?.()||[],limit:abilityRange,review:id=>{
    const keys=[currentChannel(id),...channels];
    return keys.map(k=>channelData(k,id)).find(c=>c?.whole)?.full;
  }});
}
function abilityPage(){
  const p=abilityData=abilityInputs(),stamp=G.abilities.signature(p);
  if(!abilitySource)abilitySource=provider?'custom':codexSession?'codex':'custom';
  const history=abilityReports.filter(x=>x.limit===abilityRange&&!x.ref.some(id=>removed.has(id))).map(x=>({...x,current:x.stamp===stamp}));
  return G.abilityView({profile:p,active:abilityDim,source:abilitySource,
    sources:channels.map(k=>[k,channelTitle(k),readySource(k)]),history,error:abilityError,
    pending:deepJob?.ability?deepJob.source+' 正在分析'+deepJob.ability:'',busy:!!deepJob,
    btn,escape,date,icon});
}
function abilityChannel(channel){
  if(!channels.includes(channel)||page!=='profile')return;
  abilitySource=channel;abilityError='';render();
}
function beginDiagnosis(scope){
  if(deepJob||!abilityData)return;
  const channel=abilitySource;
  if(!readySource(channel)){
    if(channel==='custom')return providerDialog(()=>abilityChannel(channel));
    abilityError=channel==='api'?'本机 API 暂不可用，请在桌面版检查 API 设置。':'本机 Codex 暂未接入，可切换到 API。';
    return render();
  }
  const profile=abilityData;
  const dim=profile.dims.find(d=>d.id===scope);
  const title=dim?dim.label+'能力':'六维能力';
  let prompt;
  try{prompt=G.abilities.prompt(profile,scope)}
  catch(err){abilityError=err.message;return render()}
  const request={channel,scope,title,prompt,profile,service:channel==='custom'?provider:null};
  if(channel==='api')return runDiagnosis(request);
  const name=sourceNames[channel];
  openBox('确认'+title+'分析',`<p class="desc">本次调用一次 ${name}，使用相应服务的额度。仅发送下方统计、牌例和相关讲评摘录。可先检查内容，取消不会调用。</p>
    ${channel==='custom'?`<p class="desc">${escape(provider.model)}　${escape(new URL(provider.url).host)}</p>`:''}
    <details class="ability-preview"><summary>查看本次提问</summary><pre>${escape(prompt)}</pre></details>
    <div class="row foot">${btn('close','取消','soft')}${btn('ability-send','确认分析一次','green')}</div>`);
  modal.querySelector('[data-action=ability-send]').onclick=()=>{
    if(!modal.open||deepJob||page!=='profile')return;
    modal.close();afterClose=null;runDiagnosis(request);
  };
}
async function runDiagnosis({channel,scope,title,prompt,profile,service}){
  if(deepJob)return;
  const job=deepJob={id:'@profile',ability:title,step:null,source:sourceNames[channel],channel,started:Date.now(),phase:'能力分析'};
  const guard=e=>{e.preventDefault();e.returnValue=''};
  window.addEventListener('beforeunload',guard);
  abilityError='';
  try{
    if(channel==='api'){
      service=await apiDialog(prompt,title+'分析',true);
      if(!service||page!=='profile')return;
      job.source='API · '+service.model;
    }
    if(page==='profile')render();
    const answer=await sendAI(prompt,service,true);
    if(profile.ref.some(id=>removed.has(id)))throw Error('分析所用的牌谱已删除，未保存本次结果。');
    const report={...G.abilities.parse(answer,scope),ts:Date.now(),channel,scope,limit:profile.limit,
      stamp:G.abilities.signature(profile),ref:profile.ref,source:job.source};
    // Never store the model connection, prompts, raw hands or keys.
    abilityReports=[report,...abilityReports.filter(x=>x.limit!==report.limit||x.scope!==scope||x.channel!==channel)].slice(0,36);
    const ok=put(profilesKey,abilityReports);
    desktopSaved(profilesKey,ok);
    if(!ok)report.unsaved=true;
    notify(ok?title+'分析已保存在能力档案。':'存储空间不足，报告仅在本次打开期间可见。');
  }catch(err){
    abilityError=sourceNames[channel]+' · '+(err.message||'分析未完成，未自动重试。');
    notify('能力分析未完成，原来的记录仍可查看。');
  }finally{
    window.removeEventListener('beforeunload',guard);
    deepJob=null;refreshDeep();
  }
}
function abilityAction(key){
  if(key.startsWith('window-')){
    const n=Number(key.slice(7));
    if([0,10,20,50].includes(n)){abilityRange=n;abilityError='';put('abilityRange',n);render()}
    return;
  }
  if(key==='all'||key==='single')return beginDiagnosis(key==='all'?'all':abilityDim);
  if(key==='train-memory'||key==='train-reading'){
    const math=key==='train-reading';
    navigate('study');
    return topicDialog(false,quizTopics.filter(([id])=>math===['bomb','flush'].includes(id)).map(([id])=>id));
  }
  if(key==='config')return providerDialog(()=>abilityChannel('custom'));
  if(key.startsWith('case-')){
    const [id,step,quiz]=key.slice(5).split('_');
    const r=abilityData?.samples.get(id);
    if(!r||removed.has(id))return;
    return step==='start'?openReview(r):openReview(r,+step,false,!quiz);
  }
  if(G.abilities.dimensions.some(x=>x.id===key)){
    abilityDim=key;render();
    const block=app.querySelector('#ability-detail');
    if(block&&block.getBoundingClientRect().top>innerHeight*.78)block.scrollIntoView({block:'start'});
  }
}
app.addEventListener('change',e=>{if(e.target.id==='ability-source')abilityChannel(e.target.value)});


function markedSteps(){
  const entries=availableRecords().flatMap(r=>r.marks.filter(at=>at<r.actions.length).map(at=>({r,at})));
  return `<main class="paper"><div class="intro"><div><h1>我的标记</h1>
    <p>共 ${entries.length} 处 · 从做决定前的牌面开始回看。</p></div></div>
    ${entries.length?entries.map(({r,at})=>{
      const action=r.actions[at],id=escape(r.id),mine=action.actor==='human';
      return `<article class="record library-item">
        <div class="seal">${face(r.level)}</div>
        <div class="rec-info"><b>${dealTitle(r)} · 打 ${face(r.level)} · 第 ${at+1} 步</b>
          <small>${date(r.created)}　${escape(names[action.seat])}${mine?'的决策':'行动前'}</small></div>
        <div class="record-actions">${mine&&r.result?btn('blind-at-'+id+'_'+at,'盲练这手','soft scan'):''}
          ${btn('mark-at-'+id+'_'+at,'回看 '+icon('right',15),'green scan')}</div></article>`;
    }).join(''):empty('在牌桌上点「标记此手」，行动后就可以在这里回看。','flag')}</main>`;
}
function blindList(){
  const entries=availableRecords().filter(r=>r.result&&r.actions.some(a=>a.actor==='human'));
  return `<main class="paper"><div class="intro"><div><h1>牌谱盲练</h1>
    <p>选一副打过的牌，隐藏原来的打法和结果，从关键手再打一次。</p></div></div>
    ${entries.length?entries.map(r=>`<article class="record library-item">
      <div class="seal">${face(r.level)}</div>
      <div class="rec-info"><b>${dealTitle(r)} · 打 ${face(r.level)}</b>
        <small>${date(r.created)}　本人 ${r.actions.filter(a=>a.actor==='human').length} 手</small></div>
      ${btn('practice-'+escape(r.id),'选择起点 '+icon('right',15),'green scan')}</article>`).join(''):
      empty('打完并保存一副有本人出牌的对局，即可在这里盲练。','aim')}</main>`;
}
function study(){
  const recent=availableRecords();
  const qs=recent.flatMap(r=>r.quizzes.map(q=>({...q,id:r.id}))).sort((a,b)=>b.ts-a.ts);
  const pct=n=>n.length?Math.round(n.filter(q=>q.guess===q.answer).length*100/n.length)+'%':'—';
  return `<main class="paper"><div class="intro quiz-intro"><div><h1>记牌自测</h1><p>训练记录 · 按实战当前进度出题，每次答完都能核对。</p></div>
    <div class="row">${btn('topics','选择题型','soft')}${phase==='playing'&&!rewound?btn('quiz','本局自测 '+icon('aim',16),'green'):btn('nav-table','去牌桌 '+icon('right',16),'green')}</div></div>
    <div class="metrics">${[['已答题数',qs.length],['总正确率',pct(qs)],['近 20 题正确率',pct(qs.slice(0,20))],['平均用时',qs.length?(qs.reduce((s,q)=>s+q.ms,0)/1000/qs.length).toFixed(1)+' 秒':'—']].map(([k,v])=>`<div>${k}<b>${v}</b></div>`).join('')}</div>
    ${qs.length?qs.map(q=>`<article class="record quiz-row"><span class="outcome ${q.guess===q.answer?'win':'miss'}">${q.guess===q.answer?'正确':'错题'}</span>
      <div class="rec-info"><b>${escape(q.text)}</b><small>${date(q.ts)} · 第 ${q.step} 步 · ${(q.ms/1000).toFixed(1)} 秒</small></div>
      <span>回答 ${quizValue(q,q.guess)}　正确 ${quizValue(q,q.answer)}</span>${btn('locate-'+escape(q.id)+'_'+q.step,'回看 '+icon('right',15),'soft')}</article>`).join(''):
      '<div class="empty">'+icon('aim',42)+'<p>暂时还没有自测记录。打牌时可以随时测一题。</p></div>'}</main>`;
}
// Model comparisons and optional redeals run independently. Keep keyboard
// focus and unsaved note text intact while individual positions arrive.
let evaluation=null,simulation=null,repaintReport=null;
function updateAnalysis(simulate=false){
  const rows=inspection, r=review;
  const stale=()=>page!=='replay'||inspection!==rows||review!==r;
  const changed=row=>{
    if(stale())return;
    if(unified)return reportAnalysis(row);
    const button=app.querySelector('[data-action="'+(focusList?'focus-'+row.at:'jump-'+(row.at+1))+'"]');
    if(button){
      if(focusList)button.outerHTML=navRow(row);
      else button.outerHTML=allStep(r.actions[row.at],row.at,row);
    }
    const counter=app.querySelector('.scoreline');
    if(counter)counter.innerHTML=reviewScore();
    const current=selectedRow(),panel=app.querySelector('#commentary');
    if(panel&&current&&(row===current||rows[rows.indexOf(current)+1]===row)){
      const expanded=panel.querySelector('.policy-panel details')?.open;
      const reading=['.lesson-more','.route-facts','.checked-routes','.study-proof','.study-clues'].filter(s=>panel.querySelector(s)?.open);
      panel.innerHTML=commentary();
      for(const selector of reading){
        const block=panel.querySelector(selector);
        if(block)block.open=true;
      }
      const details=panel.querySelector('.policy-panel details');
      if(details&&expanded)details.open=true;
    }
    if(modal.open&&modal.querySelector('#report'))repaintReport?.();
  };
  if(simulate&&simulation!==rows&&rows.some(d=>!d.out)){
    simulation=rows;
    G.evaluateReport(r,rows,changed,stale).catch(()=>{
      if(!stale())notify('有步骤未能完成模拟。');
    }).finally(()=>{if(simulation===rows)simulation=null});
  }
  if(!hasPolicy||evaluation===rows||rows.every(d=>d.policy))return;
  evaluation=rows;
  (async()=>{
    while(!stale()){
      const selected=selectedRow(), next=selected&&rows[rows.indexOf(selected)+1];
      const row=selected&&!selected.policy?selected:next&&!next.policy?next:rows.find(d=>!d.policy);
      if(!row)break;
      const view=G.view(G.restore(r,row.at));
      await requestPolicy(row,view);
      changed(row);
    }
  })().catch(()=>{if(!stale())notify('有步骤未能完成模型评估。')})
    .finally(()=>{if(evaluation===rows)evaluation=null});
}
function render(){
  stopTimer();
  if(rewound&&rewound.record!==g.record)rewound=null;
  const inline=page==='replay'&&unified;
  const reuse=inline&&app.querySelector('.u-report')?._record===review;
  if(reuse)app.querySelector('#study-steps').innerHTML=stepView();
  else app.innerHTML=header()+(page==='table'?`<main class="board">${table(rewound||g)}</main>`:page==='practice'?G.practicePage():page==='history'?liveHistory():page==='library'?savedList():page==='replay'?replayPage():page==='blind'?blindList():page==='marks'?markedSteps():page==='profile'?abilityPage():study());
  if(inline&&!reuse)setupReport();
  if(page==='table')activate();
  if(page==='practice'){
    app.querySelector('.gp-board')?.classList.add('theme-'+appearance.theme);
    showOpeningPolicy();
  }
  if(page==='replay'||page==='history'){
    centerCurrent();
    if(page==='replay')updateAnalysis();
    if(!desktopSuspended&&autoplay&&cursor()<endOfList())timer=setTimeout(()=>{seek(cursor()+1);if(cursor()>=endOfList())autoplay=false;render()},Math.max(620,prefs.speed));
  }
}
function centerCurrent(){
  if(page==='replay'&&unified)return scrollStepList();
  const current=app.querySelector('.steps .current');
  if(current)current.parentNode.scrollTop=current.offsetTop-(current.parentNode.clientHeight-current.offsetHeight)/2;
}
window.addEventListener('resize',centerCurrent);
let lookDraft,lookSeat;
function editLook(a){
  const [,key,value]=a.split('-');
  const start=key==='open'||key==='seat'&&(!modal.open||!modal.classList.contains('look-dialog'));
  const previousScroll=start?0:modal.scrollTop;
  if(start){
    lookDraft=tableStyle(appearance);
    lookSeat=key==='seat'?Number(value):3;
  }else if(key==='reset')lookDraft=tableStyle(null);
  else if(key==='seat')lookSeat=Number(value);
  else if(key==='theme')lookDraft.theme=value;
  else if(key==='face')lookDraft.seats[lookSeat].face=Number(value);
  else if(key==='frame')lookDraft.seats[lookSeat].frame=value;
  else if(key==='save'){
    appearance=tableStyle(lookDraft);
    const saved=put('appearance',appearance);
    closeBox();
    if(!saved)notify('浏览器暂时无法保存外观，本次使用仍然生效。');
    return;
  }
  const current=lookDraft.seats[lookSeat];
  const choice=(id,content,selected,cls='',label='')=>btn('look-'+id,content,'look-pick '+cls,
    `aria-pressed="${selected}" ${label?tooltip(label):''}`);
  const backgrounds=Object.entries(themes).map(([id,name])=>
    choice('theme-'+id,`<span class="look-sample theme-${id}">${id==='jade'?G.landscape():''}</span>${name}`,
           lookDraft.theme===id,'look-theme')).join('');
  const seats=[3,2,1].map(s=>{
    const {face,frame}=lookDraft.seats[s];
    return choice('seat-'+s,`<span class="look-avatar frame-${frame}">${G.portrait(face)}</span>${positions[s]}`,
                  lookSeat===s,'look-seat');
  }).join('');
  const animals=G.portraitNames.map((name,i)=>i?choice('face-'+i,G.portrait(i),current.face===i,'look-face',name):'').join('');
  const borders=Object.entries(frames).map(([id,name])=>choice('frame-'+id,name,current.frame===id)).join('');
  openBox('牌桌外观',`<div class="looks">
    <b>牌桌背景</b><div class="look-grid">${backgrounds}</div>
    <b>陪练头像</b><div class="look-grid">${seats}</div>
    <div class="look-animals" aria-label="${positions[lookSeat]}的头像">${animals}</div>
    <div class="look-frames"><b>头像框</b>${borders}</div>
    <div class="option-footer">${btn('look-reset','恢复默认','plain')}${btn('look-save','应用','green')}</div>
  </div>`);
  modal.classList.add('look-dialog');
  if(!start){
    modal.querySelector(`[data-action="${a}"]`)?.focus({preventScroll:true});
    modal.scrollTop=previousScroll;
  }
}
function namesDialog(a){
  if(a==='edit-names'){
    openBox('陪练名称',`<p class="desc">每个名称最多 ${nameLimit} 个字符，留空则使用默认名称。设置仅保存在当前浏览器。</p>
      <div class="name-fields">${[1,2,3].map(s=>`<label for="seat-name-${s}">
        <span aria-hidden="true">${G.portrait(appearance.seats[s].face)}</span><b>${positions[s]}</b>
        <input id="seat-name-${s}" maxlength="${nameLimit}" placeholder="${defaultNames[s]}" value="${escape(names[s])}" autocomplete="off" spellcheck="false">
      </label>`).join('')}</div>
      <div class="option-footer">${btn('reset-names','恢复默认','plain')}${btn('save-names','保存','green')}</div>`);
    modal.querySelector('.name-fields').onkeydown=e=>{
      if(e.key==='Enter'&&!e.isComposing){e.preventDefault();namesDialog('save-names')}
    };
    modal.querySelector('#seat-name-1').select();
    return;
  }
  const fields=modal.querySelectorAll('.name-fields input');
  if(fields.length!==3)return;
  if(a==='reset-names'){
    fields.forEach((input,i)=>input.value=defaultNames[i+1]);
    fields[0].select();return;
  }
  fields.forEach((input,i)=>names[i+1]=playerName(i+1,input.value));
  const saved=put('playerNames',names);
  closeBox();
  if(!saved)notify('浏览器无法保存名称，本次使用仍然生效。');
}
function showSettings(focus=false){
  const descriptions={basic:'优先打出组合，适合熟悉规则。',standard:'估计剩余手数，保留炸弹，判断何时让队友走。',advanced:'残局抽样分配未知牌，模拟几种走法后再选择。',danks:'本地运行的 DanKS-Train v0.1.1，按公开牌局和手牌为候选出牌评分。'};
  const row=(key,title,options)=>`<div class="option"><b>${title}</b><div class="option-buttons">${options.map(([k,v])=>btn('set-'+key+'-'+k,v,prefs[key]===k?'chosen':'')).join('')}</div></div>`;
  openBox(focus?'选择陪练':'牌桌设置',`<div class="settings">
    ${row('strength','三位 AI',Object.entries(bots).filter(([k])=>k!=='danks'||model))}
    <p class="desc">${descriptions[prefs.strength]}${!model?' 当前使用浏览器内置策略。':''}</p>
    <div class="option name-option"><b>牌桌外观</b><span>${themes[appearance.theme]}</span>
      ${btn('look-open','背景与头像'+icon('right',15),'soft')}</div>
    <div class="option name-option"><b>陪练名称</b><span>${names.slice(1).map(escape).join(' · ')}</span>
      ${btn('edit-names','修改名称'+icon('right',15),'soft')}</div>
    ${row('speed','出牌节奏',[[200,'快速'],[1150,'正常'],[2200,'慢速'],[0,'逐手']])}
    ${row('pauseFinish','他人出完',[[true,'暂停提醒'],[false,'自动继续']])}
    ${row('autoLast','剩一张牌',[[true,'自动托管'],[false,'自己出牌']])}
    <p class="desc">手动打到剩一张时可自动托管。逐手模式仅在点击「托管」后连续出牌，平时按 → 或点「下一手」让一家 AI 行动。</p>
    ${focus?'':row('show','他家余牌',[[false,'10 张以内报数'],[true,'始终显示']])+
      row('saving','牌谱保存',Object.entries(saveLabels))+
      `<p class="desc">${prefs.saving==='off'?'刷新后无法续打，打完可单独保存。':prefs.saving==='finish'?'仅在浏览器暂存进度，打完才加入牌谱。':'打出第一手后存入牌谱，也记录未结束的对局。'}${saving!==prefs.saving?' 从下一副开始生效。':''}</p>`+
      (unified?row('reviewMask','复盘自测遮罩',[[false,'默认关闭'],[true,'默认开启']])+
        '<p class="desc">打开一副牌谱时生效。复盘中可临时切换，按需揭开答案，不用填空。</p>':'')+
      row('counter','记牌器',G.counterGrid?[[false,'关闭'],[true,'简单'],['advanced','高级']]:[[false,'隐藏'],[true,'显示']])+
      (G.counterGrid?'<p class="desc">简单模式显示另外三家合计剩余。高级模式再列出各家已出的牌。点击数字可查看花色、步数和牌型。级牌含红桃，配另列。</p>':'')+
      `<div class="option topic-row"><b>自测题型</b>${btn('topics',topicSummary()+' · 选择题型'+icon('right',15),'soft')}</div>`+
      row('quiz','自动自测',[[0,'关闭'],[3,'每 3 手'],[6,'每 6 手']])+
      '<p class="desc">按你的行动次数出题，包含过牌。关闭自动自测后仍可手动练习。打开记牌器可按花色查看同花顺。</p>'}
    ${focus||guest?'':`<div class="option api-option"><b>AI 文字讲评</b><div class="option-buttons">${nativeAPI?btn('api-settings','API 设置','soft'):''}${btn('provider',(provider?sourceNames.custom:'DeepSeek / 自选 API')+icon('right',15),'soft')}</div></div>`}
    <div class="option-footer">${!focus&&page==='table'?btn('mode',icon('refresh',16)+'选择对局','plain'):''}
    ${!focus&&page==='table'&&!rewound&&phase==='playing'?btn('auto',autoSeat?'取消托管':'本副托管','plain'):''}
    ${btn('close','完成','green')}</div></div>`);
}
// Slots 0–7 retain the historic question numbering for existing records.
const quizTopics=[
  ['kings','大小王','分别记大王和小王',[0,1]],
  ['wild','逢人配','红桃级牌还剩几张',[2]],
  ['level','级牌','含红桃在内的全部级牌',[3]],
  ['high','大牌','除级牌外最大的两种点数',[4,5]],
  ['count','他家余牌','分别记三家还剩几张',[6]],
  ['bomb','炸弹','同点数加上可用的配',[7]],
  ['flush','同花顺','按花色找断点，算配够不够',[8]]
];
const quizSets=[
  ['只练王',['kings']],
  ['大牌入门',['kings','wild','level','high']],
  ['常规训练',quizTopics.slice(0,6).map(x=>x[0])],
  ['全部',quizTopics.map(x=>x[0])]
];
function selectedTopics(){
  const topics=quizTopics.filter(([id])=>Array.isArray(prefs.topics)&&prefs.topics.includes(id));
  return topics.length?topics:quizTopics.slice(0,6);
}
function topicSummary(){
  const topics=selectedTopics();
  const match=quizSets.find(([,ids])=>ids.length===topics.length&&topics.every(([id])=>ids.includes(id)));
  return match?match[0]:topics.length<=2?topics.map(x=>x[1]).join('、'):'已选 '+topics.length+' 类';
}
function topicDialog(fromSettings,preset=null){
  const selected=new Set(preset||selectedTopics().map(x=>x[0]));
  openBox('自测题型',`<p class="desc">可以单练，也可以多选。手动自测和自动出题都按这里的选择轮换。</p>
    <div class="topic-sets">${quizSets.map(([title],i)=>`<button type="button" data-preset="${i}">${title}</button>`).join('')}</div>
    <div class="topic-options">${quizTopics.map(([id,title,help])=>`<label><input type="checkbox" value="${id}" ${selected.has(id)?'checked':''}><span><b>${title}</b><small>${help}</small></span><button type="button" data-only="${id}" aria-label="只练${title}">只练</button></label>`).join('')}</div>
    <div class="option-footer"><span class="topic-total"></span>${btn('save-topics','保存题型','green')}</div>`);
  const fields=[...modal.querySelectorAll('.topic-options input')],save=modal.querySelector('[data-action="save-topics"]');
  const update=()=>{
    const count=fields.filter(f=>f.checked).length;
    save.disabled=!count;
    modal.querySelector('.topic-total').textContent=count?'已选 '+count+' 类':'请至少选一类';
    modal.querySelectorAll('[data-preset]').forEach((b,i)=>b.setAttribute('aria-pressed',fields.every(f=>f.checked===quizSets[i][1].includes(f.value))));
  };
  const pick=ids=>{fields.forEach(f=>f.checked=ids.includes(f.value));update()};
  fields.forEach(f=>f.onchange=update);
  modal.querySelectorAll('[data-preset]').forEach((b,i)=>b.onclick=()=>pick(quizSets[i][1]));
  modal.querySelectorAll('[data-only]').forEach(b=>b.onclick=()=>pick([b.dataset.only]));
  save.onclick=()=>{
    prefs.topics=fields.filter(f=>f.checked).map(f=>f.value);
    put('quizCursor',0);
    if(!put('settings',prefs))notify('浏览器无法保存，本次选择仍然生效。');
    if(fromSettings)showSettings();else closeBox();
  };
  update();
}
function quizValue(q,n){
  return q.kind==='同花顺'?(n?'能凑齐':'凑不齐'):n+' 张';
}
function askQuiz() {
  const slots=selectedTopics().flatMap(x=>x[3]);
  const cursor=Number(read('quizCursor',0))||0,round=Math.floor(cursor/slots.length),slot=slots[cursor%slots.length];
  // Rotate both suit and start rank before repeating any of the 40 runs.
  const q=slot===8?G.flushQuestion(g,round*13):G.question(g,8*round+slot);
  quiz={...q,ts:Date.now(),step:g.history.length};
  put('quizCursor',cursor+1);
  const flush=quiz.kind==='同花顺';
  openBox('记牌自测 · '+quiz.kind,`<div class="quiz"><h3>${quiz.text}</h3>
    <div class="numbers${flush?' yes-no':''}">${Array.from({length:quiz.max+1},(_,n)=>btn('answer-'+n,flush?quizValue(quiz,n):n,'soft')).join('')}</div>
    <p>计时已开始，关闭可跳过本题。</p></div>`);
  modal.classList.add('quiz-modal');
}
function answer(n) {
  if(!quiz||quiz.guess!=null)return;
  quiz.ms=Date.now()-quiz.ts;quiz.guess=n;
  g.record.quizzes.push(quiz);persist();
  openBox(quiz.answer===n?'答对了':'再核对一下',`<div class="quiz"><p>${quiz.text}</p><h3>正确答案　${quizValue(quiz,quiz.answer)}</h3>
    <p>你的回答　${quizValue(quiz,n)} · 用时 ${(quiz.ms/1000).toFixed(1)} 秒</p><p>${quiz.note}</p>
    <div class="row">${btn('quiz','再来一题','soft')}${btn('close',page==='study'?'返回记录':'继续对局','green')}</div></div>`);
}
function rules() {
  openBox('掼蛋规则',`<div class="prose">
    <h3>四人对家，逆时针出牌</h3><p>两副牌共 108 张，每人 27 张。右手是下家，对面是队友。第一副由抓到翻明牌的人先出。同圈过牌后，若有人再压，轮到你仍能出。最后一手无人压，由搭档接风。</p>
    <h3>牌型与大小</h3><p>大王 ＞ 小王 ＞ 级牌 ＞ A 至 2。红桃级牌可代替大小王以外的牌，单独打按级牌计。普通牌型有单张、对子、三张、三带二、五张顺子、三连对与钢板。三带二只比三张。连续牌型按原点数，A 可放在 2 前或 K 后，不能环绕。</p>
    <p>四王 ＞ 六张及以上炸弹 ＞ 同花顺 ＞ 五炸 ＞ 四炸 ＞ 普通牌型。相同张数的炸弹比点数。逢人配有多种用法时，点出牌键上方的牌型切换。</p>
    <h3>升级、进贡与过 A</h3><p>头游的搭档第 2、3、4 名时分别升 3、2、1 级。双上立即结束。下一副末游向头游进贡最大牌（除逢人配），还 10 或以下的牌，没有则还最小的。双下各贡一张，头游拿较大的，同大按顺时针。向头游进贡的人先出。进贡方共拿两张大王可抗贡，由头游先出。</p>
    <p>双方各记等级。A 必打，打 A 方拿头游且搭档不垫底即获胜。失败保留 A。</p>
    <h3>单独分组</h3><p>选中任意几张牌，点「单独分组」把它们排到左边。每组底部有色条。点组内任意一张即可选中整组，再点「拆回」恢复排序。按住 Shift 点牌可单选。分组只影响自己看到的手牌，换副后清空。</p>
    <h3>找同花顺</h3><p>实战中点「找同花顺」会抬起五张手牌。再次点击切换下一种。点「单独分组」后，再找只会用未分组的牌。每个花色和起止点只展示一次，优先少用配。点 × 或按 Esc 取消。</p>
    <h3>快捷键</h3><p>单击或滑过手牌选牌，回车出牌，空格过牌，Esc 取消选择。实战按 ← 回退，→ 前进，Esc 回到最新。设置为逐手时，→ 让下一家 AI 行动。复盘时 ↑ 或 ← 看上一手，↓ 或 → 看下一手。「只看我」会跳过其他人的出牌。写笔记时按 Esc 退出输入框。</p></div>`,null,true);
}


function findFlush(){
  const {groups}=layoutFor(g);
  const rest=g.hands[0].filter(id=>!groups.group(id));
  const list=G.handFlushes(rest,g.level);
  if(!list.length)return notify(rest.length===g.hands[0].length?'手里没有同花顺，已算上逢人配。':'未分组的牌里没有同花顺，可先拆回再找。');
  const index=flushPick?(flushPick.index+1)%list.length:0;
  selectCards(list[index].cards.slice(),{move:list[index],index,total:list.length});
}
function selectCards(ids,preview=null){
  flushPick=preview;
  selection=ids;selectedMove=0;hint=null;hintIdx=0;
  preferGroupedFlush();
  refreshSelection();
}
function refreshSelection(){
  const cards=app.querySelectorAll('[data-id]');
  for(const el of cards){
    const on=selection.includes(+el.dataset.id);
    el.classList.toggle('picked',on);el.setAttribute('aria-pressed',String(on));
  }
  const bar=app.querySelector('.actions');
  if(bar)bar.innerHTML=decisions();
  const group=app.querySelector('[data-action="hand-group"]');
  if(group)group.outerHTML=groupButton();
}
function suggest(){
  flushPick=null;
  const best=G.choose(G.view(g),'advanced');
  const options=[best,...G.moves(g.hands[0],g.level,g.target).filter(m=>!best||m.type!==best.type||m.rank!==best.rank||m.cards.length!==best.cards.length)];
  const m=options[hintIdx++%options.length];
  selection=m?m.cards.slice():[];
  selectedMove=m?Math.max(0,choices().findIndex(x=>describe(x)===describe(m))):0;
  hint=m?'move':'pass';refreshSelection();
}
function openReview(r,at=null,full=false,focusAt=false){
  if(!r)return;
  if(r.id===g.record.id&&!g.result&&phase==='playing'){
    openBox('本副尚未结束','<p>复盘可以查看所有人的手牌。要现在进入复盘吗？</p><div class="row">'+btn('close','继续打牌','soft')+btn('reveal','进入复盘','green')+'</div>');
    modal.querySelector('[data-action="reveal"]').onclick=()=>{
      modal.close();loadReview(r,at,full,focusAt);
    };return;
  }
  loadReview(r,at,full,focusAt);
}
let reviewBase=null,reviewSeat=0,reviewRoster=names;
function displayName(s){
  if(page!=='replay')return names[s];
  const original=(s+reviewSeat)%4;
  if(!reviewSeat&&s===0)return roomInfo(reviewBase?.id)?.observer?reviewRoster[0]:'我';
  if(reviewSeat&&original===0)return reviewRoster[0]==='我'?'原来的我':reviewRoster[0];
  const name=reviewRoster[original];
  return reviewSeat&&name===defaultNames[original]?'原'+name:name;
}
function useView(s){
  reviewSeat=s;
  review=G.rotateRecord(reviewBase,s);
  // Keep model reports and generated commentary isolated by viewpoint.
  // Notes and exported files always use the canonical game's ID and step.
  if(s)review.id=viewKey(reviewBase.id,s);
  const cache=reports.get(review);
  if(!cache||cache.revision!==review.revision)
    reports.set(review,{revision:review.revision,rows:G.scanRecord(review,true,!!lan||!!s||reviewRoster!==names)});
  inspection=reports.get(review).rows;
}
function switchReviewSeat(s){
  if(page!=='replay'||!reviewBase||![0,1,2,3].includes(s)||s===reviewSeat)return;
  const step=selectedStep(),single=focusList;
  useView(s);
  if(unified)chartMetric=hasPolicy?'value':'rules';
  autoplay=false;openHands=false;analysisRun++;
  focusList=!!single&&inspection.length>0;
  if(!focusList)index=step;
  else if(step===0&&myExchange())index=-1;
  else index=(inspection.find(x=>x.at>=step-1)||inspection.at(-1)).at;
  if(masked){maskInit(true);maskFocus(step)}
  render();
}
function loadReview(r,at,full=false,focusAt=false) {
  reviewBase=r;
  const roster=roomInfo(r.id)?.roster;
  reviewRoster=Array.isArray(roster)&&roster.length===4?roster.map((n,s)=>playerName(s||1,n)):names;
  useView(0);
  const locate=at!=null&&!full;
  if(unified){
    chartMetric=hasPolicy?'value':'rules';
    if(!channelData(currentChannel())?.whole&&channels.some(k=>channelData(k)?.whole))selectedChannels.delete(review.id);
  }
  focusList=(full||at==null)&&inspection.length>0;
  if(focusList)at=inspection[0].at;
  if(focusAt)focusList=inspection.some(d=>d.at===at);
  page='replay';openHands=false;index=Math.max(0,Math.min(at??0,r.actions.length));autoplay=false;
  maskInit(prefs.reviewMask);
  render();
  if(unified){if(locate)scrollSection('steps');else window.scrollTo(0,0)}
  else if(full&&focusList)fullReport();
}
function practice(r,at){
  if(!r?.result)return;
  const rows=G.scanRecord(r,true);
  if(!rows.length)return;
  const selected=rows.find(x=>x.at===at)||priority(rows);
  autoplay=false;
  openBox('盲练 · 打 '+face(r.level),`<p class="desc">从你出牌之前开始，不显示原来的选择、讲评和其他三家的手牌。后续按当前陪练设置重打，另存为分支，原谱保留。</p>
    ${!g.result&&phase!=='ready'&&!records.some(x=>x.id===g.record.id)?'<p class="desc">开始盲练会替换牌桌上尚未保存的这一副。</p>':''}
    <label class="extra-choice">起点<select id="practice-step">${rows.map(row=>{
      const pos=G.restore(r,row.at);
      return `<option value="${row.at}" ${row===selected?'selected':''}>第 ${row.at+1} 步 · ${pos.target?'跟牌':'领出'} · 手里 ${pos.hands[0].length} 张</option>`;
    }).join('')}</select></label>
    <div class="row foot">${btn('close','取消','soft')}${btn('start-practice','开始盲练','green')}</div>`);
  modal.querySelector('[data-action="start-practice"]').onclick=()=>{
    startBranch(r,Number(modal.querySelector('#practice-step').value));
  };
}
function startBranch(r,at,redoExchange=false){
  series=null;useSaveMode();
  modal.close();g=G.branch(r,at);resetChoice();lastQuizStep=at;
  if(r===review&&reviewSeat){
    g.record.parent.id=reviewBase.id;
    for(const a of g.record.actions)if(a.seat&&a.actor==='human')a.actor='';
  }
  if(local&&/^#(review|practice)\//.test(location.hash))history.replaceState(null,'',location.pathname+location.search);
  page='table';phase='playing';paused=false;autoSeat=false;autoplay=false;
  if(redoExchange){
    delete g.record.tributeCard;
    g.record.returns=[];g=G.begin(g.record);
    return startDeal();
  }
  persist();render();
}
function download(){
  if(desktopWindow){
    window.webkit.messageHandlers.saveReplay.postMessage(JSON.stringify(reviewBase,null,2));
    return;
  }
  const a=document.createElement('a');
  a.href=URL.createObjectURL(new Blob([JSON.stringify(reviewBase,null,2)],{type:'application/json'}));
  a.download='guandan-'+reviewBase.id+'.json';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1000);
}
function action(a){
  if(!a)return;
  if(a.startsWith('p-mode-')){
    if(G.practiceAction(a))navigate('practice');
    return;
  }
  if(page==='practice'&&a.startsWith('p-')){G.practiceAction(a);render();return}
  if(page==='table'){
    if(a==='rewind')return movePlayhead((rewound||g).history.length-1);
    if(rewound){
      if(a==='rewind-next')return movePlayhead(rewound.history.length+1);
      if(a==='rewind-latest')return movePlayhead(g.history.length);
      if(a==='rewind-mine')return movePlayhead(rewound.history.findLastIndex(h=>h.seat===0&&h.actor==='human'));
      if(a==='rewind-play'||a==='rewind-ok')return replayFromHere(a==='rewind-ok');
      if(['pass','play','hint','mark','quiz','auto','history','pause','ai-step'].includes(a))return;
    }
    if(a==='ai-step'&&stepPace()&&g.turn!==0&&!paused&&phase==='playing'&&!modal.open){
      const button=app.querySelector('[data-action="ai-step"]');
      if(!button||button.disabled)return;
      button.disabled=true;button.textContent='思考中…';return activate(true);
    }
  }
  if(a==='redeal'&&page==='table')return redealDialog();
  if(a==='discard-redeal')return confirmRemove(g.record,reshuffle);
  if(a==='keep-redeal'){modal.close();persist(true);return reshuffle()}
  if(a==='save-once'&&g.result){persist(true);render();notify('已加入牌谱库。');return}
  if(a.startsWith('filter-')){libraryMode=a.slice(7);render();return}
  if(a.startsWith('copy-game-'))return copyGame(records.find(r=>r.id===a.slice(10)));
  if(a.startsWith('delete-game-'))return deleteDialog(records.find(r=>r.id===a.slice(12)));
  if(a==='delete-confirm')return;
  if(a==='opening'){
    autoplay=false;
    return openingDialog(page==='replay'?G.begin(review):g);
  }
  if(a==='history'&&page==='history')return;
  if(a==='history'&&page==='table'&&!rewound&&phase!=='ready'&&phase!=='pay'){
    autoplay=false;historyAt=g.history.length;page='history';render();return;
  }
  if(a==='back-table'&&page==='history'){
    autoplay=false;page='table';render();window.scrollTo(0,0);return;
  }
  if(a.startsWith('look-'))return editLook(a);
  if(a==='edit-names'||a==='reset-names'||a==='save-names')return namesDialog(a);
  if(a==='topics')return topicDialog(modal.open);
  if(a==='save-topics')return;
  if(a==='flush')return flushDialog();
  if(a.startsWith('counter-cell-'))return counterDetail(a);
  if(a==='mode'||a==='deal-mode'||a.startsWith('option-'))return modeAction(a);
  if(a==='close')return closeBox();
  if(a==='settings'||a==='bot')return showSettings(a==='bot');
  if(a==='rules')return rules();
  if(a.startsWith('set-')){
    const [,key,val]=a.split('-');
    prefs[key]=val==='true'?true:val==='false'?false:/^\d+$/.test(val)?Number(val):val;
    if(key==='counter'&&prefs.counter)prefs.lastCounter=prefs.counter;
    if(key==='strength')actorError=false;
    if(autoSeat==='last'&&(!prefs.autoLast||prefs.speed===0))autoSeat=false;
    if(key==='saving'&&!g.result&&!records.some(r=>r.id===g.record.id)){
      useSaveMode();persist();
    }
    put('settings',prefs);return showSettings(modal.querySelector('h2').textContent==='选择陪练');
  }
  if(a==='game-match'||a==='game-drill'){
    const special=a==='game-drill';
    if(page==='history'&&!!g.record.drill===special)return navigate('table');
    autoplay=false;return modeDialog(true,special?'drill':'match');
  }
  if(page==='profile'&&a.startsWith('ability-'))return abilityAction(a.slice(8));
  if(a==='show-library'||a==='nav-library'&&reviewPages.includes(page))return navigate('library');
  if(a.startsWith('mark-at-')||a.startsWith('blind-at-')){
    const blind=a.startsWith('blind-at-');
    const [id,at]=a.slice(blind?9:8).split('_');
    const r=availableRecords().find(item=>item.id===id);
    if(!r||!r.actions[+at])return;
    return blind?practice(r,+at):openReview(r,+at,false,true);
  }
  if(a==='continue-review'||a==='whole-review'){
    const whole=a==='whole-review',r=reviewTarget(whole);
    if(!r)return;
    if(review===r&&reports.get(r)?.revision===r.revision){
      if(page!=='replay')navigate('replay');
      if(whole)fullReport();
    }else openReview(r,null,whole);
    return;
  }
  if(a.startsWith('nav-')){
    const to=a.slice(4);
    const next=to==='practice'?trainingPage:to==='library'?
      (reviewPage==='replay'&&!review?'library':reviewPage):to;
    if(next===page)return;
    if(next==='replay')return action('continue-review');
    if(next==='profile'&&deepDesktop||['table','practice','study','blind','library','marks'].includes(next))return navigate(next);
    return;
  }
  if(a==='branch'&&page==='replay'&&openingTurn()){
    return openBox('重新选择'+exchangeDecision().verb+'？','<p>用原来的四家起手牌重新进还贡，另存为分支。原谱会保留。</p><div class="row">'+btn('close','取消','soft')+btn('redo-exchange','确认','green')+'</div>');
  }
  if(a==='redo-exchange'&&page==='replay')return startBranch(review,0,true);
  if(a==='branch'){
    return openBox('从这一步重打？',`<p>将保留原始牌谱，用相同手牌从当前步骤开始新的分支。${!g.result&&g.history.length?(records.some(x=>x.id===g.record.id)?'当前实战会保留在牌谱中。':'牌桌上尚未保存的进度将被替换。'):''}</p><div class="row">${btn('close','取消','soft')}${btn('branch-ok','确认','green')}</div>`);
  }
  if(a==='branch-ok')return startBranch(review,index);
  if(a==='table-auto'||a==='auto'){
    if(page!=='table'||phase!=='playing'||rewound)return;
    if(modal.open)modal.close();
    if(autoSeat)autoSeat=false;
    else {autoSeat='manual';paused=false}
    drag=null;resetChoice();return render();
  }
  if(a==='start')return startDeal();
  if(a==='next'){
    if(!g.record.drill)return newDeal(g);
    const again=series&&g.record.number>=series.limit;
    if(again)series.wins=0;
    return dealDrill({...g.record.drill,number:again?1:g.record.number+1});
  }
  if(a==='give'){
    if(!exchanging()||!exchangeOptions().includes(selection[0]))return;
    if(phase==='pay'){
      g.record.tributeCard=selection[0];resetChoice();
      g=G.begin(g.record);return startDeal();
    }
    g.record.returns.push({to:0,card:selection[0]});resetChoice();
    g=G.begin(g.record);showOpeningAfterExchange();return;
  }
  if(a==='speed'){prefs.speed=prefs.speed<=250?1150:200;put('settings',prefs);return render()}
  if(a==='pause'){paused=!paused;return render()}
  if(a==='sort'||a==='counter'||a==='counter-mode'){
    if(a==='sort')prefs.sort=({point:'amount',amount:'suit',suit:'point'})[prefs.sort];
    else {
      // Keep boolean settings from older builds. true means simple.
      if(a==='counter-mode')prefs.counter=prefs.counter==='advanced'?true:'advanced';
      else if(prefs.counter){prefs.lastCounter=prefs.counter;prefs.counter=false}
      else prefs.counter=G.counterGrid&&prefs.lastCounter==='advanced'?'advanced':true;
      if(page==='table'&&phase!=='playing'&&!rewound)notify('对局中的记牌器已'+(prefs.counter?'开启':'关闭'));
    }
    put('settings',prefs);return render();
  }
  if(a==='mark'){
    const marks=g.record.marks,i=g.history.length;
    if(marks.includes(i))marks.splice(marks.indexOf(i),1);else marks.push(i);
    persist();return render();
  }
  if(a==='quiz')return askQuiz();
  if(a==='hand-group')return toggleHandGroup();
  if(a==='find-flush'&&page==='table'&&phase==='playing'&&!autoSeat&&!paused)return findFlush();
  if(a==='clear-flush')return selectCards([]);
  if(a.startsWith('answer-'))return answer(+a.slice(7));
  if(a==='cycle'){selectedMove=(selectedMove+1)%choices().length;return refreshSelection()}
  if(a==='review-now')return openReview(g.record);
  if(a==='report-now')return openReview(g.record,0,true);
  if(a==='import')return app.querySelector('#load-json').click();
  if(a==='receive-code')return receiveReplay();
  if(a==='share-step'&&page==='replay'){
    const focus=!reviewSeat&&focusList&&reviewBase.actions[index]?.actor==='human';
    return shareReplay(reviewBase,focus?index:selectedStep(),focus);
  }
  if(a==='copy-code'||a==='read-code')return;
  if(a==='api-settings')return apiDialog();
  if(a==='question-provider'||a.startsWith('preset-'))return;
  if(a==='provider')return providerDialog(unified&&page==='replay'?()=>{
    if(provider)selectedChannels.set(review.id,'custom');else selectedChannels.delete(review.id);
    refreshDeep();
  }:null);
  if(a.startsWith('view-channel-')&&page==='replay'){
    const channel=a.slice(13);
    if(channels.includes(channel)){
      selectedChannels.set(review.id,channel);deepError=null;refreshDeep();
    }
    return;
  }
  if(page==='replay'&&!focusList&&(a==='ask'||a==='advice')&&selectedRow())inspectStep(selectedRow().at);
  if(a==='ask')return ask();
  if(a==='compare-play')return ask(true);
  if(a==='reveal-step'){modal.close();openHands=true;return render()}
  if(unified&&page==='replay'&&a.startsWith('metric-')){
    chartMetric=a.slice(7);paintGraph();return updateAnalysis(simulationMetric());
  }
  if(['metric-head','metric-safe','metric-net','start-practice','copy-prompt','send-prompt','save-provider','disconnect','sample','exact'].includes(a))return;
  if(page==='replay'&&unified){
    if(a==='mask-toggle'||a.startsWith('unmask-'))return maskAction(a);
    if(a==='ai-whole')return requestReport();
    if(a==='redo-whole-'+reportSource()&&app.querySelector('.study-repeat[open]'))return requestReport(true);
    if(a.startsWith('section-'))return scrollSection(a.slice(8));
    if(a==='review-issues'){
      const rows=issueRows();if(!rows.length)return;
      const prior=selectedStep()-1;
      focusList='issues';autoplay=false;index=(rows.find(r=>r.at>=prior)||rows.at(-1)).at;
      return render();
    }
  }
  if(a==='review-choices'&&focusList){
    const at=index;
    focusList=focusList==='choices'?true:'choices';
    const rows=visibleTurns();
    index=at<0&&showExchange()?-1:(rows.find(r=>r.at>=at)||rows.at(-1))?.at??-1;
    autoplay=false;return render();
  }
  if(a==='review-focus'){
    if(focusList==='issues'||focusList==='choices')focusList=true;
    if(openingTurn()){focusList=true;index=-1;autoplay=false;return render()}
    const row=selectedRow()||inspection.find(d=>d.at>=index)||inspection.at(-1);
    if(row)inspectStep(row.at,false);return;
  }
  if(a==='review-steps'){if(focusList)index++;focusList=false;autoplay=false;return render()}
  if(a==='next-issue'||a==='next-diff'){
    const issues=inspection.filter(d=>a==='next-diff'?differs(d):warning(gradeFor(d).kind));
    const next=issues.find(d=>d.at>index)||issues[0];
    if(next)inspectStep(next.at);return;
  }
  if(a==='report'){if(unified&&modal.open){modal.close();return}return fullReport()}
  if(page==='replay'&&a.startsWith('section-')&&modal.open&&modal.querySelector('#report'))return scrollSection(a.slice(8));
  if(page==='replay'&&(a==='study-open'||a==='study-exercises')){
    fullReport();return scrollSection(a==='study-open'?'opening':'training');
  }
  if(a==='deep-step'&&page==='replay')return deepReview(false);
  if((a==='api-step'||a==='api-whole')&&page==='replay')return deepReview(a==='api-whole',true);
  if(a.startsWith('redo-whole-')&&page==='replay'&&modal.open&&modal.querySelector('.study-repeat[open]')){
    const channel=a.slice('redo-whole-'.length);
    if(channel===currentChannel()&&(channel==='api'||channel===channelOf(provider)))return deepReview(true,channel==='api',true);
    return;
  }
  if(a==='ai-whole'&&page==='replay')return aiSource()?deepReview(true):wholeAI();
  if(a==='preview-whole')return wholeAI();
  if(a==='read-deep'){
    const box=app.querySelector('.deep-text'),more=box?.querySelector('.lesson-more');
    if(more)more.open=true;
    return box?.scrollIntoView({block:'start'});
  }
  if(a==='setup-whole')return providerDialog(wholeAI);
  if(a==='setup-report')return providerDialog(fullReport);
  if(a==='retry-save')return retrySave();
  if(a.startsWith('read-saved-')){
    const [seat,id,channel]=a.slice(11).split('_');
    return showSaved(id,+seat,channel);
  }
  if(a.startsWith('scan-'))return openReview(records.find(r=>r.id===a.slice(5)),0,true);
  if(a.startsWith('practice-'))return practice(availableRecords().find(r=>r.id===a.slice(9)));
  if(a==='inspect-exchange'&&page==='replay'&&myExchange()){
    modal.close();focusList=true;index=-1;autoplay=false;return render();
  }
  if(a==='exchange-advice'&&page==='replay'&&openingTurn())return exchangeAdvice();
  if(a.startsWith('inspect-'))return inspectStep(+a.slice(8));
  if(a.startsWith('focus-'))return inspectStep(+a.slice(6),false);
  if(a==='go-next-decision'){
    const next=inspection.find(d=>d.at>=index)||inspection[0];
    if(next)inspectStep(next.at);return;
  }
  if(a.startsWith('review-'))return openReview(records.find(r=>r.id===a.slice(7)));
  if(a.startsWith('locate-')){
    const [id,pos]=a.slice(7).split('_');
    return openReview(id===g.record.id?g.record:records.find(r=>r.id===id),+pos);
  }
  if(page==='replay'||page==='history'){
    if(page==='replay'&&a==='download')return download();
    if(page==='replay'&&a==='advice')return advice();
    if(a==='autoplay'){
      autoplay=!autoplay&&endOfList()>0;if(autoplay&&cursor()===endOfList())seek(0);
    }else{
      autoplay=false;
      if(page==='replay'&&a==='all')openHands=!openHands;
      if(a==='prev')seek(cursor()-1);
      if(a==='next-step')seek(cursor()+1);
      if(a==='first')seek(0);
      if(a==='last')seek(endOfList());
      if(a.startsWith('jump-'))seek(+a.slice(5));
    }
    return render();
  }
  if(page!=='table'||g.turn!==0||phase!=='playing'||paused||autoSeat||modal.open)return;
  if(a==='hint')return suggest();
  if(a==='pass'&&g.target)return commit(null,'human');
  if(a==='play'){
    const move=choices()[selectedMove];
    if(move)return commit(move,'human');
  }
}
let drag=null;
function expandSelection(part,single){
  if(single||!canArrange())return part;
  const {groups}=layoutFor(g);
  return [...new Set(part.flatMap(id=>groups.group(id)||[id]))];
}
function selectRange(el){
  const cards=[...el.parentNode.children].map(e=>+e.dataset.id);
  const a=cards.indexOf(drag.first),b=cards.indexOf(+el.dataset.id);
  const part=expandSelection(cards.slice(Math.min(a,b),Math.max(a,b)+1),drag.single);
  selectCards(exchanging()?[+el.dataset.id]:drag.remove?drag.initial.filter(id=>!part.includes(id)):[...new Set([...drag.initial,...part])]);
}
app.addEventListener('pointerdown',e=>{
  const el=e.target.closest('[data-id]');
  if(!el||el.disabled||e.button!==0)return;
  const first=+el.dataset.id;
  drag={first,initial:selection,remove:selection.includes(first),single:e.shiftKey||e.altKey};
  e.preventDefault();selectRange(el);
});
window.addEventListener('pointermove',e=>{
  if(!drag)return;
  const el=document.elementFromPoint(e.clientX,e.clientY)?.closest('[data-id]');
  if(el&&!el.disabled)selectRange(el);
});
for(const name of ['pointerup','pointercancel','blur'])window.addEventListener(name,()=>drag=null);
document.addEventListener('click',e=>{
  if(!desktopWindow&&deepJob&&unified&&e.target.closest('a.back-lobby')){
    const link=e.target.closest('a.back-lobby');
    link.target='_blank';link.rel='noopener';
    setTimeout(()=>{link.removeAttribute('target');link.removeAttribute('rel')},0);
  }
  if(unified&&page==='replay'&&e.target.matches('.u-chart [data-plot]'))return inspectStep(+e.target.dataset.plot);
  const b=e.target.closest('button');
  if(b?.disabled)return;
  if(b?.dataset.id){
    if(e.detail!==0||e.pointerType||e.sourceCapabilities?.firesTouchEvents)return;
    const id=+b.dataset.id,part=expandSelection([id],e.shiftKey||e.altKey);
    return selectCards(exchanging()?[id]:selection.includes(id)?selection.filter(c=>!part.includes(c)):[...new Set([...selection,...part])]);
  }
  if(b?.dataset.action==='reveal')return;
  if(b){if(e.detail>0)b.blur();action(b.dataset.action)}
  else if(e.target.closest('.arena')&&page==='table'&&!rewound&&selection.length)selectCards([]);
});
document.addEventListener('submit',e=>{
  if(e.target.id!=='step-picker')return;
  e.preventDefault();
  const step=e.target.querySelector('input').valueAsNumber;
  if(step===0&&myExchange())return action('inspect-exchange');
  if(masked&&page==='replay'){maskFocus(step);autoplay=false;return render()}
  if(focusList&&inspection.some(d=>d.at===step-1))return inspectStep(step-1);
  focusList=false;autoplay=false;index=step;render();
});
document.addEventListener('change',e=>{if(e.target.id==='review-seat')return switchReviewSeat(+e.target.value);if(e.target.id==='scrub')action('jump-'+e.target.value);if(e.target.id==='load-json')importRecord(e.target.files[0])});
document.addEventListener('keydown',e=>{
  if(desktopSuspended||e.metaKey||e.ctrlKey||e.altKey||e.isComposing||document.querySelector('#api-dialog'))return;
  if(e.target.id==='my-note'&&e.key==='Escape'){e.preventDefault();return e.target.blur()}
  if(e.target.closest('input,textarea,select,[contenteditable="true"]'))return;
  if(page==='history'&&!modal.open&&e.key==='Escape'){e.preventDefault();return action('back-table')}
  if((page==='replay'||page==='history')&&['ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].includes(e.key)){
    if(modal.open&&!modal.querySelector('#report,.analysis-body'))return;
    e.preventDefault();
    if(modal.open)modal.close();
    action(e.key==='ArrowLeft'||e.key==='ArrowUp'?'prev':'next-step');
    if(page==='replay'&&unified){
      const bounds=app.querySelector('#study-steps').getBoundingClientRect();
      if(bounds.top>150||bounds.bottom<innerHeight*.6)scrollSection('steps');
    }
    return;
  }
  if(modal.open||e.repeat)return;
  if(page!=='table')return;
  if(e.key==='ArrowLeft'){e.preventDefault();return action('rewind')}
  if(rewound){
    if(e.key==='ArrowRight'||e.key==='Escape'){
      e.preventDefault();action(e.key==='Escape'?'rewind-latest':'rewind-next');
    }
    return;
  }
  if(e.key==='ArrowRight'&&stepPace()&&g.turn!==0){e.preventDefault();return action('ai-step')}
  if(e.key==='Escape')selectCards([]);
  if(['Enter',' '].includes(e.key)&&phase==='playing'&&e.target.tagName!=='BUTTON'){
    e.preventDefault();action(e.key===' '?'pass':'play');
  }
});
modal.addEventListener('cancel',e=>{e.preventDefault();if(!modal.classList.contains('confirm-deal'))closeBox()});
modal.addEventListener('click',e=>{
  if(modal.classList.contains('confirm-deal'))return;
  const box=modal.getBoundingClientRect();
  if(e.target===modal&&(e.clientX<box.left||e.clientX>box.right||e.clientY<box.top||e.clientY>box.bottom))closeBox();
});
async function init(){
  const current=read('current',null);
  if(local) {
    try {
      const [status,stored,saved,notes,deep]=await Promise.all([api('status'),api('records'),api('reviews').catch(()=>({})),api('notes').catch(()=>null),
        deepDesktop?api('deep-reviews',null,30000).catch(()=>null):{}]);
      if(status.app!=='guandan-local-v1')throw Error('无法识别本机服务');
      storageSession=status.session;
      nativeAPI=!!(deepDesktop&&status.apiReview);
      for(const id of status.removed||[])removed.add(id);
      if(notes){noteSession=status.session;Object.assign(personal,notes)}
      model=status.model;hasPolicy=!!status.policy;codexSession=status.codex?status.session:'';
      const byId=new Map(stored.filter(r=>!removed.has(r.id)).map(r=>[r.id,unpackRecord(r)]));
      records=records.filter(r=>!removed.has(r.id));
      for(const r of records)if(!byId.has(r.id)||byId.get(r.id).revision<r.revision){
        const info=roomInfo(r.id);
        if(lan&&info){
          // A 2.0 Mac kept its copy only in this browser. Import once, retaining
          // its UUID, seat and local notes. Never import a phone's private cache.
          try{
            const result=await lan.call('legacy',{record:r,roster:info.roster,code:info.code});
            if(!result.ok){removed.add(r.id);continue}
          }catch{notify('一副旧联机牌谱暂时只保存在浏览器里。')}
        }else writeImportedRecord(r).catch(()=>{});
        byId.set(r.id,r);
      }
      records=Array.from(byId.values());
      for(const r of records)if(r.result && saved[r.id]?.steps){
        const rows=r.actions.flatMap((a,at)=>a.actor==='human'||(lan&&a.seat===0&&a.actor.startsWith('auto-'))?[{at}]:[]);
        const parsed=G.parseComments(JSON.stringify(saved[r.id]),rows,hasExchange(r));
        if(parsed.notes.size)comments.set(r.id,parsed);
      }
      if(deep)restoreDeep(records,deep);
      else notify('暂时无法读取已保存的深度讲评。请稍后刷新。');
    } catch{offline=true}
  }
  if(guest){try{model=hasPolicy=!!(await lan.status()).model}catch{offline=true}}
  if(!model&&prefs.strength==='danks')prefs.strength='standard';
  if(current?.r?.version===1&&!removed.has(current.r.id)){
    try{
      const disk=records.find(x=>x.id===current.r.id);
      const r=disk?.revision>current.r.revision?disk:current.r;
      saving=current.saving||(disk?'auto':prefs.saving);
      series=r.drill&&current.series||null;
      g=G.restore(r);phase=g.result?'ended':current.phase;
      if(phase==='playing'&&g.pending.length)phase='tribute';
      if(phase==='pay'&&exchangeOptions().length===1)selection=exchangeOptions();
      paused=phase==='playing'&&(g.turn!==0||stopAtFinish(g));
      lastQuizStep=g.history.length;
      if(phase==='playing'&&!g.history.length&&!g.record.parent&&!/^#(review|practice)\//.test(location.hash)&&!(lan&&['#library','#practice'].includes(location.hash))){
        paused=false;openingDialog(g,true);
      }
      render();return;
    }catch(error){console.warn('无法恢复上一副',error)}
  }
  newDeal();
}
function openLinkedReview(){
  if(lan&&location.hash==='#library')return navigate('library');
  if(lan&&location.hash==='#practice')return navigate('practice');
  const match=/^#(review|practice)\/([a-z0-9-]+)(?:\/(\d+))?$/.exec(location.hash);
  if(!match)return;
  const record=records.find(r=>r.id===match[2]&&r.result);
  if(!record)return;
  const at=Number(match[3])-1;
  if(match[1]==='practice')return practice(record,at);
  if(lan&&!match[3])return loadReview(record);
  if(record.actions[at]?.seat===0){
    loadReview(record,at);inspectStep(at);
  }else if(unified)loadReview(record,at+1);
  else loadReview(record,0,true);
}
window.addEventListener('hashchange',openLinkedReview);
const initialized=init().then(openLinkedReview);
if(desktopWindow){
  // The lobby has its own retained WebView. Stop only the table/playback
  // timers. An in-flight model move is invalidated by stopTimer's serial.
  function suspend(){
    desktopSuspended=true;
    drag=null;
    stopTimer();
  }
  function resume(){
    if(!desktopSuspended)return;
    desktopSuspended=false;
    if(page==='library')refreshLibrary();
    else if(!modal.open&&(page==='table'||autoplay))render();
  }
  async function switchMode(mode){
    if(!g)await initialized;
    if(mode==='resume'){resume();return true}
    const id=typeof mode==='string'&&/^review\/([a-z0-9-]{6,48})$/.exec(mode)?.[1];
    if(!id&&!['table','practice','library','import'].includes(mode))return false;
    // Avoid dismissing an unconfirmed deal, a key dialog, or a pending deletion.
    if(modal.open||document.querySelector('#api-dialog')){
      resume();
      notify('请先关闭当前对话框。');
      return false;
    }
    desktopSuspended=false;
    if(!id){
      navigate(mode==='import'?'library':mode);
      if(mode==='import')action('import');
      return true;
    }
    // A game may have ended in the other view since this one loaded. A
    // later navigation must not be undone by an older network response.
    const find=()=>records.find(r=>r.id===id&&r.result&&!removed.has(id));
    if(!find()){
      stopTimer();
      const token=serial;
      let raw;
      try{raw=(await api('records',null,5000)).find(r=>r.id===id&&r.result)}catch{}
      if(token!==serial||desktopSuspended)return false;
      if(!raw)raw=read('archive',[]).find(r=>r.id===id&&r.result);
      if(raw&&!removed.has(id)&&!find())records.push(unpackRecord(raw));
    }
    const record=find();
    if(record){loadReview(record);return true}
    navigate('library');
    notify('暂时没有找到这副联机牌谱，请在牌谱库中查看。');
    return false;
  }
  async function prepareQuit(){
    // Notes are debounced separately from records. Flush queued changes but
    // never opt the player into saving or initiate a second AI request.
    const edits=[...writing.values()];
    for(const edit of edits)edit.flush?.();
    let timeout;
    const finished=await Promise.race([
      Promise.allSettled([...pendingWrites,...edits.map(edit=>edit.chain)]).then(()=>true),
      new Promise(resolve=>{timeout=setTimeout(()=>resolve(false),1500)})
    ]);
    clearTimeout(timeout);
    const warnings=[];
    if(deepJob)warnings.push('深度复盘仍在生成，退出会中止本次讲评。');
    if(!finished||pendingWrites.size||removing)warnings.push('本机存档尚未完成，退出可能丢失最近的更改。');
    else if(desktopSaveErrors.size||[...comments.values()].some(c=>c.unsaved?.size))
      warnings.push('有牌谱、练习成绩、笔记或讲评未能写入本机，请先检查保存状态。');
    if(saving==='off'&&(phase==='playing'||exchanging()))
      warnings.push('本副设置为不保存，退出后无法继续当前对局。');
    return warnings.join('\n');
  }
  window.GuandanDesktop=Object.freeze({switchMode,suspend,prepareQuit});
}
})();
