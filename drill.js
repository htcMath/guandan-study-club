// Generate the starting point of a single, independent practice deal.
// Only the normal record is needed to replay it. The requested settings
// separately describe what to randomize again on the next deal.
(() => {
  'use strict';
  const G = globalThis.GD;
  const pick = (xs,rng) => xs[Math.floor(rng()*xs.length)];
  const seats = [0,1,2,3];
  const rankings = [];
  for (const top of seats) for (const second of seats) for (const third of seats) {
    if (new Set([top,second,third]).size !== 3) continue;
    const fourth = 6-top-second-third;
    const double = (top+2)%4 === second;
    // As in a real record, the order of the two losing seats is not
    // recorded in a double. Both permutations retain their natural weight.
    const give = double ? [third,fourth] : [fourth];
    const take = double ? [top,second] : [top];
    rankings.push({
      last: double ? [top,second] : [top,second,third,fourth],
      give, kind: double ? 'double' : 'single',
      role: give.includes(0) ? 'give' : take.includes(0) ? 'take' : 'other'
    });
  }

  function previous(tribute,role,rng) {
    if (tribute === 'none') return null;
    if (tribute === 'random') return rng() < 0.25 ? null : pick(rankings,rng);
    const options = rankings.filter(x =>
      (tribute === 'resist' || tribute === x.kind) && (role === 'any' || role === x.role));
    if (!options.length) throw new RangeError('此贡牌情形与指定位置不匹配');
    if (tribute !== 'resist') return pick(options,rng);
    // Condition the choice of previous ranking on both big jokers landing
    // in the paying seats. There are n*(n-1) such ordered placements.
    const weight = x => (27*x.give.length)*(27*x.give.length-1);
    let cursor = rng()*options.reduce((sum,x)=>sum+weight(x),0);
    return options.find(x => (cursor -= weight(x)) < 0) || options.at(-1);
  }

  function conditionedDeal(hands,give,resist,rng) {
    // The relative order of the 106 other cards is still uniform after
    // removing the jokers. Sample just the two slots under the requested
    // condition, avoiding an unbounded reshuffle for a rare single resist.
    const pay = [], other = [];
    for (let i=0; i<108; i++) (give.includes(Math.floor(i/27)) ? pay : other).push(i);
    const draw = xs => xs.splice(Math.floor(rng()*xs.length),1)[0];
    const jokers = rng() < 0.5 ? [53,107] : [107,53];
    // Given no resist, the valid ordered slots are (other,other),
    // (pay,other) and (other,pay). The latter two have equal weight.
    const mixed = !resist && rng() < 2*pay.length/(2*pay.length+other.length-1);
    const a = draw(resist || mixed ? pay : other);
    const b = draw(resist ? pay : other);
    const cards = hands.flat().filter(id => G.rank(id)!==16);
    let next = 0;
    return hands.map((hand,s) => hand.map((_,i) => {
      const slot = 27*s+i;
      return slot===a ? jokers[0] : slot===b ? jokers[1] : cards[next++];
    }));
  }

  G.drill = function drill(config = {}, rng = Math.random) {
    const settings = {level:0, tribute:'random', role:'any', number:1, ...config};
    const {tribute,role,number} = settings;
    const level = settings.level === 0 ? 2+Math.floor(rng()*13) : settings.level;
    if (!Number.isInteger(level) || level<2 || level>14 || !Number.isInteger(number) || number<1)
      throw new RangeError('级牌或训练副数无效');
    const prior = previous(tribute,role,rng);
    const record = G.deal(null,rng);
    record.drill = settings;
    record.level = level;
    record.levels = [level,level];
    record.number = number;
    if (prior) {
      record.last = prior.last.slice();
      record.exposed = null;
      if (tribute !== 'random') {
        record.initial = conditionedDeal(record.initial,prior.give,tribute==='resist',rng);
      }
    } else {
      const valid = record.initial.flat().filter(c => G.rank(c)<15 && !G.wild(c,level));
      record.exposed = pick(valid,rng);
    }
    return record;
  };
})();

(function practiceModule() {
  'use strict';
  const G = globalThis.GD;
  const sizes=[10,18,27], levels=[0,2,3,4,5,6,7,8,9,10,11,12,13,14];
  const suits=['♠','♥','♣','♦'];
  const icon=(name,size=17)=>G.icon?.(name,size)||'';
  const button=(action,text,style='',attrs='')=>
    `<button type="button" data-action="p-${action}" class="${style}" ${attrs}>${text}</button>`;
  const disabled=condition=>condition?'disabled':'';
  const red=id=>G.rank(id)===16 || G.suit(id)===1 || G.suit(id)===3;
  const face=id=>(suits[G.suit(id)]||'')+G.face(G.rank(id));
  // This exercise never reads the live table, creates a record or saves a deal.
  let mode='min';
  const sessions={min:null,flush:null,strength:null};
  // Use the host's per-origin storage namespace. Persist only the first
  // unassisted result, never the hand, declared groups, or subjective rating.
  const practiceKey='practiceResults.v1', historyLimit=5000;
  const measures={
    min:{label:'达到最少手数',note:'首次分完全部手牌时达到最少手数。提前看答案的题目不计。'},
    flush:{label:'摆出最多同花顺',note:'首次交卷时摆齐可同时组成的最多副数。确实没有同花顺时，交 0 副也算答对。'},
    estimate:{label:'估准同花顺副数',note:'牌力自评中首次估准最多能同时组成几副同花顺。主观牌力分不计对错。'}
  };
  let store=null, unsaved=[], sequence=0;
  G.practiceStore=adapter=>{store=adapter};
  function resultRows(){
    const saved=store?.read(practiceKey,[]);
    const rows=[], seen=new Set();
    for(const row of unsaved.concat(Array.isArray(saved)?saved:[])){
      if(!Array.isArray(row))continue;
      const [id,ts,key,n]=row;
      if(typeof id!=='string'||!/^p-[a-z0-9-]{1,48}$/.test(id)||seen.has(id)||
        !Number.isSafeInteger(ts)||ts<0||typeof key!=='string'||!Object.hasOwn(measures,key)||
        (n!==1&&n!==0))continue;
      rows.push([id,ts,key,n]);
      seen.add(id);
      if(rows.length===historyLimit)break;
    }
    return rows;
  }
  G.practiceResults=()=>resultRows().map(([id,ts,key,n])=>({
    id,ts,dim:'shape',key,...measures[key],n,d:1
  }));
  function submit(s,key,correct){
    // Re-sorting, editing, resetting or leaving this exercise keeps the
    // session object. Only a genuinely new question can earn a new sample.
    if(s.submitted)return;
    s.submitted=true;
    const ts=Date.now();
    const id='p-'+(globalThis.crypto?.randomUUID?.()??(ts.toString(36)+'-'+(++sequence)));
    unsaved.unshift([id,ts,key,Number(correct)]);
    if(unsaved.length>historyLimit)unsaved.length=historyLimit;
    if(!store)return;
    const ok=store.put(practiceKey,resultRows());
    if(ok)unsaved=[];
    store.desktopSaved?.(practiceKey,ok);
  }
  // The layout arranges physical cards only. s.groups holds scored moves.
  function resetLayout(s) {
    s.layout=G.handGroups();
    s.layout.sync(s.cards,s.cards);
    return s;
  }
  function fresh(size=18,setting=0,bySuit=false) {
    const level=setting || 2+Math.floor(Math.random()*13);
    const s={size,setting,level,bySuit,cards:[],plan:null,
      groups:[],selected:[],choice:0,show:false};
    for(let attempt=0;attempt<3&&!s.plan;attempt++){
      const deck=Array.from({length:108},(_,i)=>i);
      s.cards=Array.from({length:size},()=>deck.splice(Math.floor(Math.random()*deck.length),1)[0]);
      s.plan=G.partition(s.cards,level);
    }
    return resetLayout(s);
  }
  const kinds={random:'真实开局',one:'有同花顺',multi:'多副强化'};
  function freshFlush(kind='one',setting=0,bySuit=false) {
    const level=setting || 2+Math.floor(Math.random()*13);
    const deck=Array.from({length:108},(_,i)=>i);
    const draw=list=>list.splice(Math.floor(Math.random()*list.length),1)[0];
    // Plant zero, one or two runs. There are two packs, so even completely
    // overlapping runs fit. Reserve physical hearts before filling gaps.
    const faces=[];
    const count=kind==='multi'?2:kind==='one'?1:0;
    for(let i=0;i<count;i++) {
      const suit=Math.floor(Math.random()*4), low=1+Math.floor(Math.random()*10);
      for(let r=low;r<low+5;r++)faces.push(13*suit+(r===1?14:r)-2);
    }
    const heart=13+level-2;
    const free=faces.flatMap((f,i)=>f===heart?[]:[i]);
    let hearts=2-(faces.length-free.length);
    while(free.length && hearts>0 && Math.random()<0.5) {
      faces[draw(free)]=heart;
      hearts--;
    }
    const cards=faces.map(f=>{
      const first=f+(Math.random()<0.5?54:0);
      const id=deck.includes(first)?first:(first===f?f+54:f);
      return deck.splice(deck.indexOf(id),1)[0];
    });
    while(cards.length<27)cards.push(draw(deck));
    return resetLayout({kind,size:27,setting,level,bySuit,cards,groups:[],selected:[],choice:0,show:false,
      plan:G.maxFlushes(cards,level),all:G.handFlushes(cards,level)});
  }
  const benchmarks=new Map();
  function opening(random) {
    const deck=Array.from({length:108},(_,i)=>i);
    return Array.from({length:27},()=>deck.splice(Math.floor(random()*deck.length),1)[0]);
  }
  function freshStrength(setting=0,bySuit=false) {
    return {strength:true,setting,bySuit,level:setting||2+Math.floor(Math.random()*13),
      cards:opening(Math.random),groups:[],selected:[],score:50,estimate:null,answer:null};
  }
  function profile(hand,level) {
    const counts=Array(17).fill(0);
    for(const c of hand)counts[G.rank(c)]++;
    const ordinary=counts.slice(2,15);
    const bombs=ordinary.flatMap((n,i)=>n>=4?[i+2]:[]);
    const loose=ordinary.flatMap((n,i)=>n===1?[i+2]:[]);
    const plan=G.maxFlushes(hand,level), all=G.handFlushes(hand,level);
    const metrics={
      big:counts[16],small:counts[15],level:counts[level],
      wild:hand.filter(id=>G.wild(id,level)).length,bombs:bombs.length,
      together:plan.length,options:all.length,distinct:ordinary.filter(n=>n>0).length,loose:loose.length
    };
    return {counts,bombs,loose,plan,all,metrics,cost:Math.round(100*G.handCost(hand,level))};
  }
  function reference(level) {
    if(!benchmarks.has(level)) {
      // Private PRNG for the reference population. It never consumes live deal
      // randomness. Store only aggregates, not the hands or player estimates.
      let seed=20261222+level;
      const rng=()=> (seed=(Math.imul(seed,1664525)+1013904223)>>>0)/2**32;
      const costs=[], totals={};
      for(let i=0;i<400;i++){
        const {metrics,cost}=profile(opening(rng),level);
        costs.push(cost);
        for(const [k,v] of Object.entries(metrics))totals[k]=(totals[k]||0)+v;
      }
      benchmarks.set(level,{costs,totals});
    }
    return benchmarks.get(level);
  }
  function resultFor(s) {
    const mine=profile(s.cards,s.level);
    const {costs,totals}=reference(s.level);
    const weaker=costs.filter(c=>c>mine.cost).length;
    const tied=costs.filter(c=>c===mine.cost).length;
    const score=Math.round(100*(weaker+tied/2)/costs.length);
    return {...mine,totals,weaker,tied,score,samples:costs.length};
  }
  function strengthAction(s,op,n) {
    if(op==='next')sessions.strength=freshStrength(s.setting,s.bySuit);
    else if(op==='level'&&levels.includes(n)){
      if(s.setting!==n)sessions.strength=freshStrength(n,s.bySuit);
    } else if(op==='sort')s.bySuit=!s.bySuit;
    else if(s.answer)return false;
    else if(op==='score'&&Number.isInteger(n)&&n>=0&&n<=100)s.score=n;
    else if(op==='estimate'&&Number.isInteger(n)&&n>=0&&n<=5)s.estimate=n;
    else if(op==='reveal'&&s.estimate!==null){
      s.answer=resultFor(s);
      submit(s,'estimate',s.estimate===s.answer.plan.length);
    }
    else return false;
    return true;
  }
  function strengthTip(s) {
    const {counts,plan,all,bombs,loose,metrics}=s.answer;
    const spent=plan.flatMap(m=>m.cards);
    const lost=bombs.find(r=>counts[r]-spent.filter(c=>G.rank(c)===r).length<4);
    if(lost)return `示例会拆开 ${G.face(lost)} 炸。试着保留这组炸弹，再看看同花顺还能摆几副。`;
    if(all.length>plan.length)return `单独看有 ${all.length} 种同花顺，但会共用手牌。先摆选择较少的花色，再检查每张逢人配能补哪一段。`;
    if(metrics.big+metrics.small===4)return '先把四大天王留在一旁，看看能用哪些小牌组合先走，再决定何时抢回牌权。';
    if(plan.length)return `先把${moveName({kind:'flush'},plan[0])} 圈出来，再看剩下的对子能否和三张配成三带二。`;
    if(metrics.wild)return `先留住 ♥${G.face(s.level)}，比较用它补炸弹和补顺子后，哪种方案留下的散张更少。`;
    if(bombs.length)return `先保留 ${G.face(bombs[0])} 炸，再从剩下的牌里找顺子和三连对。`;
    if(loose.length)return `先看 ${loose.slice(0,3).map(G.face).join('、')} 这些只有一张的点数，试着把它们放进顺子里。`;
    return '先找相邻的对子和三张，再比较组合成三连对、钢板或三带二之后的余牌。';
  }
  function strengthForm(s) {
    const counts=Array.from({length:6},(_,n)=>button('estimate-'+n,n,'',`aria-pressed="${n===s.estimate}"`));
    return `<div class="gs-form">
      <div class="gs-judge">
        <label for="strength-score">自评牌力 <output id="strength-value" for="strength-score">${s.score} 分</output></label>
        <input id="strength-score" type="range" min="0" max="100" step="1" value="${s.score}" aria-describedby="gs-scale">
        <div id="gs-scale"><span>0 弱</span><span>50 中等</span><span>100 强</span></div>
      </div>
      <div class="gs-estimate">
        <b id="gs-count">最多同时摆几副同花顺？</b>
        <div role="group" aria-labelledby="gs-count">${counts.join('')}</div>
      </div>
      ${button('reveal','揭晓答案','gold',disabled(s.estimate===null))}</div>`;
  }
  function strengthResult(s) {
    const a=s.answer, delta=s.score-a.score, diff=s.estimate-a.plan.length;
    const level=G.face(s.level);
    const units=(n,unit)=>!n?'一致':`${n>0?'高':'低'} ${Math.abs(n)} ${unit}`;
    const average=k=>(a.totals[k]/a.samples).toFixed(2);
    const detail=(label,k,j,note='')=>`<tr><th scope="row">${label}</th>
      <td>${a.metrics[k]}${j?' / '+a.metrics[j]:''}${note}</td>
      <td>${average(k)}${j?' / '+average(j):''}</td></tr>`;
    const bombList=a.bombs.map(r=>`${a.counts[r]} 张 ${G.face(r)}`).join('、');
    const sample={...s,kind:'flush'};
    return `<section class="gs-answer">
      <div class="gs-outcomes" role="status">
        <div><span>参考牌力</span><b>${a.score} 分</b>
          <p>自评 ${s.score} 分，${delta?'比参考分'+units(delta,'分'):'与参考分一致'}。</p></div>
        <div><span>同花顺最多同时摆</span><b>${a.plan.length} 副</b>
          <p>你估计 ${s.estimate} 副，${diff?'比实际'+units(diff,'副'):'判断正确'}。</p></div>
      </div>
      <p class="gs-advice">${strengthTip(s)}</p>
      <p class="gs-caption">参考分来自策略 AI 对 ${a.samples} 副同级开局的比较，50 分代表中等。它衡量起手结构，不能预测实战胜率。</p>
      <details class="gs-method"><summary>参考分怎么算？</summary>
        <p>策略 AI 估计处理这些牌的难度。它会尝试顺子、三连对、钢板和三带二，并给王、级牌、炸弹、逢人配和天然同花顺一定优势。估计值越低，牌越容易处理。</p>
        <p>本手估计值为 ${(a.cost/100).toFixed(2)}。用固定种子发 ${a.samples} 副同级的 27 张起手牌，${a.weaker} 副估计值更高，${a.tied} 副相同。把相同的算一半，参考分按 (${a.weaker} + ${a.tied} ÷ 2) ÷ ${a.samples} × 100 四舍五入。</p>
        <p>这项估计没有模拟出牌、座次、进贡或搭档配合。同花顺按有天然同花顺的花色计入估值，逢人配单独估算。下表只作对照，各项可能共用同一张牌。</p>
      </details>
      <div id="strength-policy"></div>
      <div class="gs-detail">
        <section class="gp-column gs-stats"><h2>牌型对照</h2>
          <table><thead><tr><th scope="col">项目</th><th scope="col">本手</th><th scope="col">同级平均</th></tr></thead>
          <tbody>${detail('大王 / 小王','big','small',a.metrics.big+a.metrics.small===4?'<small>四大天王</small>':'')}
          ${detail('级牌 / 其中逢人配','level','wild')}
          ${detail('天然同点炸弹','bombs',null,bombList?'<small>'+bombList+'</small>':'')}
          ${detail('同花顺副数 / 单独选法','together','options')}
          ${detail('不同点数 / 只出现一次','distinct','loose')}</tbody></table>
          <p>点数按 2 到 A 的牌面统计。天然炸按同点至少四张计一组，♥${level} 在这里按原点数计。炸弹和同花顺可能共用牌。</p>
        </section>
        ${grouped(sample,a.plan,false)}
      </div>
      ${a.all.length?grouped(sample,a.all,false,true):''}
    </section>`;
  }
  function strengthPage(s,title,left) {
    const level=G.face(s.level);
    return `<main class="gp-practice gs-practice">${title}${settings(s)}
      <section class="gp-board" aria-label="牌力自评起手牌">
        ${G.landscape?.()||''}
        <div class="gp-top"><span><b>打 ${level}</b><span>♥${level} 逢人配</span></span>
          <span>27 张 ${button('sort',icon('swap',15)+(s.bySuit?'按点数':'按花色'),'gp-link')}</span></div>
        <div class="gp-fan gp-size-27">${left.map(id=>tile(s,id)).join('')}</div>
        ${s.answer?'':strengthForm(s)}
      </section>
      ${s.answer?strengthResult(s):''}
    </main>`;
  }
  G.strengthHand=function strengthHand() {
    const s=sessions.strength;
    return mode==='strength' && s?.answer ? {hand:s.cards.slice(),level:s.level} : null;
  };
  // Update just the slider label while dragging, without replacing the focused input.
  globalThis.document?.addEventListener?.('input',event=>{
    const input=event.target;
    if(mode!=='strength'||input.id!=='strength-score')return;
    if(G.practiceAction('p-score-'+input.value)){
      const output=input.ownerDocument.getElementById('strength-value');
      if(output)output.value=input.value+' 分';
    }
  });
  const current=()=>sessions[mode] ||= mode==='strength'?freshStrength():mode==='flush'?freshFlush():fresh();
  function interpretations(s) {
    const moves=G.classify(s.selected,s.level);
    return s.kind?moves.filter(m=>m.type==='flush'):moves;
  }
  function remaining(s) {
    const used=new Set(s.groups.flatMap(m=>m.cards));
    const rankOrder=(a,b)=>G.rank(b)-G.rank(a);
    const suitOrder=(a,b)=>G.suit(a)-G.suit(b);
    return s.cards.filter(id=>!used.has(id)).sort((a,b)=>s.bySuit ?
      suitOrder(a,b)||rankOrder(a,b) : rankOrder(a,b)||suitOrder(a,b));
  }
  function resetPick(s) {
    s.choice=0;
    s.selected=[];
  }
  function overLimit(s,id) {
    return s.kind && !s.selected.includes(id) &&
      s.selected.length+(s.layout.group(id)?.length||1)>5;
  }
  // Finish the groups the player left behind, using each printed rank as-is.
  // Never spend a heart to complete a different rank in this shortcut.
  function groupByRank(left,level) {
    const groups=new Map();
    for(const id of left){
      const rank=G.rank(id);
      if(!groups.has(rank))groups.set(rank,[]);
      groups.get(rank).push(id);
    }
    return [...groups].sort(([a],[b])=>b-a).map(([rank,ids])=>
      G.classify(ids,level).find(m=>m.rank===rank&&['single','pair','triple','bomb'].includes(m.type)));
  }
  G.practiceAction=function practiceAction(action) {
    if(typeof action!=='string'||!action.startsWith('p-'))return false;
    const [,op,arg]=action.split('-'), n=Number(arg);
    if(op==='mode' && Object.hasOwn(sessions,arg)) {
      mode=arg;
      return true;
    }
    const s=current();
    if(mode==='strength'){
      if(!/^p-(?:(?:score|level|estimate)-\d{1,3}|reveal|sort|next)$/.test(action))return false;
      return strengthAction(s,op,n);
    }
    const deal=(setting=s.setting)=>s.kind?freshFlush(s.kind,setting,s.bySuit):fresh(s.size,setting,s.bySuit);
    if(op==='next')sessions[mode]=deal();
    else if(op==='kind' && s.kind && Object.hasOwn(kinds,arg)) {
      if(s.kind!==arg)sessions[mode]=freshFlush(arg,s.setting,s.bySuit);
    } else if(op==='size'&&!s.kind&&sizes.includes(n)) {
      if(s.size!==n)sessions[mode]=fresh(n,s.setting,s.bySuit);
    } else if(op==='level'&&levels.includes(n)) {
      if(s.setting!==n)sessions[mode]=deal(n);
    } else if(!s.plan)return false;
    else if(op==='sort')s.bySuit=!s.bySuit;
    else if(op==='reset') {
      s.groups=[];s.batch=null;s.show=false;resetPick(s);resetLayout(s);
    } else if(op==='undo'||op==='back') {
      const i=op==='undo'?s.groups.length-1:n;
      if(!s.groups[i])return false;
      if(op==='undo'&&s.batch){
        s.groups.length=s.batch.start;
        s.show=s.batch.show;
        s.layout=s.batch.layout;
      }else s.groups.splice(i,1);
      s.layout.sync(s.cards,remaining(s));
      s.batch=null;
      if(s.kind)s.show=false;
      resetPick(s);
    } else if(op==='reveal') {
      if(s.kind && s.selected.length)return false;
      s.show=!s.show;
      if(s.kind&&s.show)submit(s,'flush',s.groups.length===s.plan.length);
      if(!s.kind&&s.show)s.submitted=true; // Viewing an example disqualifies this hand.
    }
    else if(op==='clear')resetPick(s);
    else if(op==='group'){
      if(!s.layout.toggle(s.selected))return false;
      resetPick(s);
    }
    else if(op==='card'&&remaining(s).includes(n)){
      if(overLimit(s,n))return false;
      if(s.kind)s.show=false;
      const block=s.layout.group(n)||[n];
      s.selected=s.selected.includes(n)?s.selected.filter(id=>!block.includes(id)):s.selected.concat(block);
      s.choice=0;
    } else if(op==='add'||op==='cycle'||op==='ranks') {
      const legal=interpretations(s);
      if(op==='ranks') {
        if(s.kind || s.selected.length || !remaining(s).length)return false;
        s.batch={start:s.groups.length,show:s.show,layout:s.layout};
        resetLayout(s);
        s.groups.push(...groupByRank(remaining(s),s.level));
      } else if(!legal.length)return false;
      else if(op==='cycle'){
        s.choice=(s.choice+1)%legal.length;
        return true;
      } else s.groups.push(legal[s.choice]);
      resetPick(s);
      const left=remaining(s);
      s.layout.sync(s.cards,left);
      if(!left.length){
        s.show=true;
        if(!s.kind)submit(s,'min',s.groups.length===s.plan.length);
      }
    } else return false;
    return true;
  };

  function settings(s) {
    const options=(list,op,value,label)=>list.map(n=>button(op+'-'+n,label(n),'',
      `aria-pressed="${n===value}"`)).join('');
    return `<div class="gp-options">
      ${s.strength?'<strong>本副级牌</strong>':s.kind?`<div class="gp-counts gp-kinds" role="group" aria-label="同花顺题型">
        ${options(Object.keys(kinds),'kind',s.kind,k=>kinds[k])}</div>`:
        `<div class="gp-counts" role="group" aria-label="起手张数">
          ${options(sizes,'size',s.size,n=>n+' 张')}</div>`}
      <div class="gp-levels" role="group" aria-label="本副级牌">
        ${options(levels,'level',s.setting,n=>n?G.face(n):'随机')}</div></div>`;
  }
  function tile(s,id) {
    const rank=G.rank(id), joker=rank>14, picked=s.selected.includes(id);
    const badge=G.wild(id,s.level)?'配':rank===s.level?'级':'';
    const label=face(id)+(badge==='配'?' 逢人配':badge?' 级牌':'');
    const style='gp-card'+(red(id)?' gp-red':'')+(badge==='配'?' gp-wild':'')+(joker?' gp-joker':'');
    const content=`<b>${joker?(rank===16?'大':'小'):G.face(rank)}</b><span>${joker?'王':suits[G.suit(id)]}</span>`+
      (badge?`<em>${badge}</em>`:'');
    if(s.strength)return `<span class="${style}" aria-label="${label}" title="${label}">${content}</span>`;
    const index=s.layout.index(id);
    const hint=index<0?label:label+' · 第 '+(index+1)+' 组，点击整组选取或取消';
    return button('card-'+id,content,style+(index<0?'':' gp-tint-'+index%4),
      `aria-label="${hint}" aria-pressed="${picked}" title="${hint}" ${index<0?'':'data-group="'+(index+1)+'"'} ${disabled(overLimit(s,id))}`);
  }
  function declaration(s,m) {
    const subs=m.cards.flatMap((id,i)=>G.wild(id,s.level)&&
      (m.as[i]!==s.level || (m.type==='flush'&&m.suit!==1)) ?
      [face(id)+' 作 '+(m.type==='flush'?suits[m.suit]:'')+G.face(m.as[i])]:[]);
    return subs.length?`<small>${subs.join('，')}</small>`:'';
  }
  function moveName(s,m) {
    return s.kind?suits[m.suit]+' '+m.as.map(G.face).join(' '):G.describe(m);
  }
  function table(s,left) {
    const choices=interpretations(s), move=choices[s.choice];
    const arranging=s.layout.mode(s.selected);
    const status=move?moveName(s,move):s.kind?
      (left.length<5?'不足 5 张，可以交卷了':s.selected.length===5?'这 5 张不能组成同花顺':
        s.selected.length?'还需选 '+(5-s.selected.length)+' 张':'选出 5 张同花顺'):
      s.selected.length?'选中的牌不能组成一手':'点选要放在一起的牌';
    const level=G.face(s.level);
    const toolbar=`<div class="gp-top">
      <span><b>打 ${level}</b><span>♥${level} 逢人配</span></span>
      <span>余 ${left.length} 张 ${button('sort',icon('swap',15)+(s.bySuit?'按点数':'按花色'),'gp-link')}</span>
    </div>`;
    const actionBar=`<div class="gp-decide">
      <div class="gp-choice" aria-live="polite">
        <span>${s.selected.length?'已选 '+s.selected.length+' 张':'未选牌'}</span>
        <div><b>${status}</b>${move?declaration(s,move):''}</div>
        ${choices.length>1?button('cycle',(s.kind?'切换解释 ':'切换牌型 ')+(s.choice+1)+'/'+choices.length,'gp-link'):''}
      </div>
      <div class="gp-tools">
        ${s.selected.length?button('clear','取消选择','gp-link'):s.kind?
          '<span>已摆 '+s.groups.length+' 副</span>':button('ranks','剩余按点数分组','gp-link','title="相同点数归成一手，逢人配按原点数计算"')}
        ${button('group',arranging==='ungroup'?'拆回':'单独分组','gp-link',
          'title="只调整手牌位置，不计成绩" '+disabled(!arranging))}
        ${button('add',s.kind?'摆成一副':'组成一手','gold',disabled(!move))}
      </div></div>`;
    const delta=s.groups.length-s.plan.length;
    const done=`<div class="gp-done">
      <div><strong>${delta===0?'已达到最少手数':'还可以少 '+delta+' 手'}</strong>
      <p>你的方案 ${s.groups.length} 手，最少 ${s.plan.length} 手。${delta?'可以撤销分组再试一次。':'最优分法可能有多种。'}</p></div>
      ${button('reset',icon('refresh')+'再试一次','glass')}</div>`;
    return `<section class="gp-board" aria-label="练习手牌">
      ${G.landscape?.()||''}${toolbar}
      ${left.length?`<div class="gp-fan gp-size-${s.size}">${s.layout.order(left).map(id=>tile(s,id)).join('')}</div>${actionBar}`:done}
      </section>`;
  }
  function grouped(s,plan,own,all=false) {
    const html=plan.map((m,i)=>{
      const cards=m.cards.map(id=>`<span class="gp-mini${red(id)?' gp-red':''}${G.wild(id,s.level)?' gp-wild':''}">${face(id)}</span>`).join('');
      const found=all && s.groups.some(x=>x.suit===m.suit&&x.rank===m.rank);
      return `<li><div class="gp-combo"><div class="gp-combo-label">
        <b class="${s.kind && (m.suit===1||m.suit===3)?'gp-red':''}">${moveName(s,m)}</b>${declaration(s,m)}
        ${found?'<span class="gp-found">已摆过</span>':''}
        ${own?button('back-'+i,'退回','gp-return',`aria-label="退回第 ${i+1} ${s.kind?'副':'手'}"`):''}
        </div><div class="gp-minis">${cards}</div></div></li>`;
    }).join('');
    const name=all?'所有单独选法':own?'我的分组':s.kind?'最多副数示例':'最少手数示例';
    const unit=all?'种':s.kind?'副':'手';
    const empty=!s.kind?'选好牌后点「组成一手」。已分好的牌可以单独退回。':
      !own?'没有能组成的同花顺。':s.show?'你提交了 0 副。':'选好 5 张牌后点「摆成一副」。如果找不到，可以直接交卷。';
    return `<section class="gp-column${all?' gp-all-flushes':''}"><h2>${name}<strong>${plan.length} ${unit}</strong></h2>
      ${all?'<p>同花色、同起止点只列一次，优先展示用配最少的选法。不同选法可能共用牌，同一种也可能用两套牌摆出两副。</p>':''}
      ${html?`<ol class="gp-groups">${html}</ol>`:`<p class="gp-empty">${empty}</p>`}
      </section>`;
  }
  function flushResult(s) {
    const max=s.plan.length, count=s.groups.length;
    const title=!max?'判断正确，没有同花顺':count===max?'已达到最多副数':'还能多摆 '+(max-count)+' 副';
    return `<div class="gp-flush-result" role="status">
      <b>${title}</b><span>你摆了 ${count} 副，最多同时摆 <strong>${max} 副</strong>。单独看有 ${s.all.length} 种选法。</span></div>`;
  }
  G.practiceMode=()=>mode;
  G.practicePage=function practicePage() {
    const s=current(), left=remaining(s);
    const description=s.strength?'先看 27 张起手牌，给牌力打分，再估计最多能同时摆几副同花顺。':s.kind?'从 27 张牌中尽量多摆同花顺。每张牌只能用一次，包括逢人配。'+
      ({one:'本题至少能摆 1 副。',multi:'本题至少能同时摆 2 副。',random:'随机发牌，可能是 0 副。'})[s.kind]:
      '把所有牌分成尽可能少的手数。假设每手都能领出，切换题型或级牌会重新发牌。';
    const tracking=!store?'':unsaved.length?'本次成绩暂存于当前窗口，尚未写入本机。':
      s.strength?'能力档案只统计同花顺副数的判断。':s.kind?'能力档案只计首次交卷。':
      '能力档案只计首次完成，提前查看答案的题目不计。';
    const title=`<div class="gp-heading"><div><h1>${s.strength?'牌力自评':s.kind?'找同花顺':'最少手数'}</h1>
      <p>${description}${tracking}</p></div>
      ${button('next','下一题 '+icon('arrow'),'green')}</div>`;
    if(s.strength)return strengthPage(s,title,left);
    const empty='<p class="gp-empty">本次计算未能在限额内确认结果，请点「下一题」重新发牌。</p>';
    if(!s.plan)return `<main class="gp-practice">${title}${settings(s)}${empty}</main>`;
    const reveal=s.kind?(s.show?'继续找':'交卷看答案'):(s.show?'收起答案':icon('idea')+'查看答案');
    const work=`<div class="gp-work">
      <div class="gp-actions">
        ${button('undo',icon('left')+'撤销','soft',disabled(!s.groups.length))}
        ${button('reset',icon('refresh',15)+'重新理','soft',disabled(!s.selected.length&&!s.groups.length&&!s.show&&!s.layout.blocks().length))}
        ${button('reveal',reveal,'green',disabled(s.kind&&s.selected.length))}
      </div>
      ${s.kind&&s.show?flushResult(s):''}
      <div class="gp-columns${s.show?' gp-both':''}">${grouped(s,s.groups,true)}
        ${s.show?grouped(s,s.plan,false):''}</div>
      ${s.kind&&s.show?grouped(s,s.all,false,true):''}
      </div>`;
    return `<main class="gp-practice">${title}${settings(s)}${table(s,left)}${work}</main>`;
  };
})();
