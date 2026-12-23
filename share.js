(() => {
  'use strict';
  const G = globalThis.GD;
  const seats = ['我','下家','对家','上家'], suits = ['♠','♥','♣','♦'];
  const card = c => (suits[G.suit(c)] || '') + G.face(G.rank(c));
  const shortAnswerFormat = [
    '用适合窄栏阅读的中文纯文字。用户另有具体问题时先解答疑惑，篇幅以问题为准。',
    '有争议的决定用约 220–350 字把原理讲清楚，简单的牌少写。只有一个合法动作或一种可选贡牌牌面时，一句话说明原因。',
    '不要重述整局或照抄评分。保留必要的花色、正负号和 %。不用 Markdown、表格、井号、星号、反引号、列表标记、转义符或重复标题。',
    '按以下顺序分段，标签后用全角空格，不加冒号。没有相关证据的段落可以省略。',
    '建议　先说你会打哪几张，说明此时全队最需要解决什么。',
    '取舍　先解释另一种选择好在哪里，再用具体余牌说明你为何这样权衡。说明能否保留天然顺子、替补要占哪张逢人配。不能把共用一张牌的组合同时算入收益。',
    '记牌　只挑一两条真正影响选择的公开线索。写出关键牌是怎样数出来的，它怎样影响对手和搭档能否接牌。区分三家合计与某家可能持有，过牌不能证明缺牌。',
    '变招　给一条简短的后续打法，说清什么条件下会改选另一手。不要为凑段落重复结论。'
  ].join('\n');

  function askText(g, {all=false, actual=false, question='', selection=null, context=''}={}) {
    const {level,history,turn,record} = g;
    const hands = ids => ids.slice().sort((a,b)=>
      G.power(G.rank(b),level)-G.power(G.rank(a),level) || G.suit(a)-G.suit(b)
    ).map(card).join(' ') || '已出完';
    const action = m => {
      if (!m) return '过牌';
      const shown = m.cards.map((id,i)=>{
        if (!G.wild(id,level)) return card(id);
        const to = (m.type==='flush'?suits[m.suit]:'')+G.face(m.as[i]);
        return card(id)+'（配作'+to+'）';
      });
      return G.describe(m)+'［'+shown.join(' ')+'］';
    };
    const text = [
      all ? '请先按我的视角分析掼蛋，再结合四家明手复核。' :
        '请根据我当时能看到的信息分析掼蛋。区分确定的事实和对暗牌的推测。',
      '两副牌，每人起手 27 张。逆时针顺序为我、下家、对家、上家，我和对家是搭档。',
      '我方 '+G.face(g.levels[0])+' 级，对方 '+G.face(g.levels[1])+' 级。本副打 '+G.face(level)+'，♥'+G.face(level)+' 是逢人配，不可配王。',
      '六炸大于同花顺，同花顺大于五炸。过牌后可再压，走完无人压由搭档接风。'
    ];
    if (!record.drill) text.push('头游的搭档第 2、3、4 名时分别升 3、2、1 级。打 A 须拿头游且搭档不垫底。');
    if (record.exposed!=null) text.push(seats[g.first]+'抓到明牌 '+card(record.exposed)+'。');
    if (g.resist) {
      const pay = record.last.length===2 ? [0,1,2,3].filter(s=>!record.last.includes(s)) : [record.last[3]];
      text.push(pay.map(s=>seats[s]).join('和')+'持有两张大王，抗贡成功。');
    }
    for (const p of g.exchanges) text.push(seats[p.from]+'向'+seats[p.to]+'进贡 '+card(p.card)+
      (p.back==null?'，待还贡。':'，还贡 '+card(p.back)+'。'));
    text.push(seats[g.first]+'首出。以下为截至当前的公开记录，共 '+history.length+' 步，含过牌。');
    const count = [27,27,27,27], plays = [0,0,0,0];
    history.forEach(({seat,move,trick},i)=>{
      if (move) {
        count[seat]-=move.cards.length;
        plays[seat]++;
      }
      const report = !move||count[seat]>10?'':count[seat]?'，报 '+count[seat]+' 张':'，走完';
      text.push((i+1)+'. 第 '+trick+' 圈　'+seats[seat]+'　'+action(move)+report);
    });
    text.push('根据以上记录计算的出牌手数和余牌张数');
    text.push(...seats.map((s,i)=>s+'出过 '+plays[i]+' 手，余 '+count[i]+' 张。'));
    if (g.finish.length) text.push('已定名次依次为'+g.finish.map(s=>seats[s]).join('、')+'。');
    text.push('我的手牌　'+hands(g.hands[0]));
    if (all===true) for (let s=1;s<4;s++) text.push(seats[s]+'的手牌　'+hands(g.hands[s]));
    if (g.result) text.push('本副已结束。');
    else if (g.pending.length) text.push('等待'+g.pending.map(p=>seats[p.to]).join('、')+'还贡。');
    else {
      text.push('第 '+g.trick+' 圈，第 '+(history.length+1)+' 步，轮到'+seats[turn]+
        (g.target?'。当前要压的是'+seats[g.owner]+'的'+action(g.target)+'，也可以过牌。':'领出，可自由选择合法牌型。'));
      const ids = Array.isArray(selection) ? selection : selection?.cards;
      if (ids?.length && ids.every(id=>g.hands[0].includes(id))) {
        const choice=Array.isArray(selection)?hands(ids):action(selection);
        text.push('我暂时选中了 '+choice+'，尚未出牌。');
      }
      if (actual===true) {
        const next = record.actions[history.length];
        if (next) text.push('这一步的实战选择　'+seats[next.seat]+'　'+action(next.move));
      }
    }
    const prompt = g.result ? '请从我的视角找出本副最值得复盘的几步，解释当时能如何判断。' :
      g.pending.length ? '如何选择还贡牌，为什么？' :
      turn===0?'我这一步该怎么打？请结合余牌结构、牌权和搭档配合比较选择。':
      '现在我应该重点记住哪些牌？请分析各家的可能牌型和我接下来要做的准备。';
    if(typeof context==='string'&&context.trim())text.push(context.trim());
    text.push(String(question).trim()||prompt,shortAnswerFormat);
    return text.join('\n');
  }

  // Never merge imported data into live state. Only documented, typed fields
  // can cross the boundary. Reconstruct every declaration and replay each turn.
  function check(ok, reason='格式或内容不符合规则') {
    if (!ok) throw new Error('牌谱无效，'+reason+'。');
  }
  const has = (obj,key)=>Object.prototype.hasOwnProperty.call(obj,key);
  function fields(obj,required,optional='') {
    check(obj && typeof obj==='object' && Object.getPrototypeOf(obj)===Object.prototype);
    const need=required.split(' '), allowed=need.concat(optional?optional.split(' '):[]);
    check(need.every(key=>has(obj,key)) && Object.keys(obj).every(key=>allowed.includes(key)));
  }
  function integer(n,lo,hi) {
    check(Number.isSafeInteger(n) && n>=lo && n<=hi);
    return n;
  }
  function list(a,lo,hi,fn) {
    check(Array.isArray(a) && a.length>=lo && a.length<=hi && Object.keys(a).length===a.length);
    const out=[];
    for(let i=0;i<a.length;i++) {
      check(has(a,i));
      out.push(fn(a[i],i));
    }
    return out;
  }
  const eq = (a,b)=>a.length===b.length && a.every((x,i)=>x===b[i]);
  const seat=n=>integer(n,0,3), id=n=>integer(n,0,107), level=n=>integer(n,2,14);
  const timestamp=n=>integer(n,0,8640000000000000);
  const bot=['basic','standard','advanced','danks'];
  const actors=['','human',...bot,...bot.map(b=>'auto-'+b)];
  function identifier(s) {
    check(typeof s==='string' && /^[a-z0-9-]{6,48}$/.test(s));
    return s;
  }
  function ranked(a,empty=false) {
    const last=list(a,0,4,seat);
    if (empty && !last.length) return last;
    check([2,4].includes(last.length) && new Set(last).size===last.length &&
      ((last[0]+2)%4===last[1])===(last.length===2),'名次不合法');
    return last;
  }
  function declaration(m,l) {
    if (m===null) return null;
    fields(m,'type cards as rank',m.type==='flush'?'suit':'');
    const cards=list(m.cards,1,10,id);
    const as=list(m.as,cards.length,cards.length,n=>integer(n,2,16));
    const move=G.classify(cards,l).find(x=>x.type===m.type && x.rank===m.rank &&
      x.suit===m.suit && eq(x.cards,cards) && eq(x.as,as));
    check(move,'牌型或逢人配声明错误');
    return move;
  }
  function drillConfig(d,r,g) {
    fields(d,'level number tribute role');
    const {level:l,number,tribute,role}=d;
    check((l===0 || l===r.level) && number===r.number && r.levels.every(n=>n===r.level));
    const kind=g.resist?'resist':r.last.length===2?'double':r.last.length?'single':'none';
    const position=(r.last.length===2 ? r.last.includes(0) : r.last[0]===0)?'take':
      r.last.length===2 || r.last[3]===0?'give':'other';
    check(tribute==='random'||tribute===kind);
    check(role==='any'||(tribute===kind && kind!=='none' && role===position && (role!=='other'||kind==='single')));
    return {level:l,number,tribute,role};
  }
  function checkDerived(src,r,g) {
    if (has(src,'first')) check(src.first===g.first);
    if (has(src,'resist')) check(src.resist===g.resist);
    if (has(src,'exchanges')) list(src.exchanges,g.exchanges.length,g.exchanges.length,(p,i)=>{
      const match=g.exchanges[i];
      fields(p,'from to card'+(match.back==null?'':' back'));
      check(Object.keys(match).every(k=>p[k]===match[k]),'进贡记录不符');
    });
    if (has(src,'result')) {
      const x=src.result;
      fields(x,'team gain position levels win finish');
      check(r.result && ['team','gain','position','win'].every(k=>x[k]===r.result[k]) &&
        eq(ranked(x.finish),g.finish) && eq(list(x.levels,2,2,level),r.result.levels),'结算结果不符');
    }
    if (has(src,'ended')) {
      check(g.result);
      r.ended=timestamp(src.ended);
    }
    r.resist=g.resist;
    r.first=g.first;
    r.exchanges=g.exchanges;
  }
  // Recalculate each saved answer at its historical step. A flush question
  // references one of 40 runs. Keep only generated text, including old quizzes.
  function questions(src,r) {
    let previous=-1, candidates=[],flushes=null,at;
    const indices=[0,1,2,3,4,5,6,14,22,...Array.from({length:12},(_,i)=>7+8*i)];
    return list(src,0,1024,q=>{
      fields(q,'step ts guess ms kind text answer note max');
      const step=integer(q.step,0,r.actions.length);
      check(step>=previous);
      if (previous!==step) {
        previous=step;
        at=G.restore(r,step);flushes=null;
        candidates=indices.map(i=>G.question(at,i));
      }
      if(q.kind==='同花顺'&&!flushes)flushes=Array.from({length:40},(_,i)=>G.flushQuestion(at,i));
      const quiz=(q.kind==='同花顺'?flushes:candidates).find(c=>Object.keys(c).every(k=>c[k]===q[k]));
      check(quiz,'自测题与局面不符');
      return {...quiz,step,ts:timestamp(q.ts),ms:timestamp(q.ms),guess:integer(q.guess,0,quiz.max)};
    });
  }
  function validateRecord(raw) {
    if (typeof raw==='string') {
      check(raw.length<=2000000,'文件过大');
      try { raw=JSON.parse(raw); } catch { check(false,'无法读取 JSON'); }
    }
    fields(raw,'version id created number levels level exposed initial last returns actions marks quizzes',
      'revision strength first resist exchanges parent drill result ended tributeCard');
    check(raw.version===1,'仅支持第 1 版牌谱');
    identifier(raw.id);
    const r={version:1,id:G.deal().id,revision:1,created:timestamp(raw.created),number:integer(raw.number,1,1000000),
      levels:list(raw.levels,2,2,level),level:level(raw.level),last:ranked(raw.last,true),
      initial:list(raw.initial,4,4,h=>list(h,27,27,id)),exposed:null,actions:[],returns:[],marks:[],quizzes:[]};
    check(new Set(r.initial.flat()).size===108,'发牌有重复或缺牌');
    if (!r.last.length) {
      r.exposed=id(raw.exposed);
      check(G.rank(r.exposed)<15 && !G.wild(r.exposed,r.level),'明牌不合法');
      if (!has(raw,'drill')) check(r.number===1 && r.level===2 && eq(r.levels,[2,2]));
    } else {
      check(raw.exposed===null && r.levels[r.last[0]%2]===r.level);
      if (!has(raw,'drill')) check(r.number>1);
    }
    if (has(raw,'revision')) integer(raw.revision,0,Number.MAX_SAFE_INTEGER);
    if (has(raw,'strength')) {
      check(bot.includes(raw.strength));
      r.strength=raw.strength;
    }
    r.returns=list(raw.returns,0,2,x=>{
      fields(x,'to card');
      return {to:seat(x.to),card:id(x.card)};
    });
    if (has(raw,'tributeCard')) {
      r.tributeCard=id(raw.tributeCard);
      check(G.tribute(r.initial,r.level,r.last).pairs.some(p=>p.from===0),'本副无需本人进贡');
      check(G.tributeOptions(r.initial[0],r.level).includes(r.tributeCard),'应进贡本人手中除逢人配外最大的牌');
    }
    const g=G.begin(r);
    check(g.pending.length===0 && r.returns.length===g.exchanges.length,'还贡未完成或不合规');
    if (has(raw,'drill')) r.drill=drillConfig(raw.drill,r,g);
    list(raw.actions,0,432,(a,i)=>{
      fields(a,'seat trick move actor ms');
      check(!g.result && a.seat===g.turn && a.trick===g.trick,'第 '+(i+1)+' 步的顺序错误');
      check(actors.includes(a.actor),'未知出牌来源');
      const move=declaration(a.move,r.level);
      check(G.legal(g,move),'第 '+(i+1)+' 步不符合出牌规则');
      G.step(g,move,timestamp(a.ms),a.actor);
    });
    if (has(raw,'parent')) {
      fields(raw.parent,'id at');
      r.parent={id:identifier(raw.parent.id),at:integer(raw.parent.at,0,r.actions.length)};
    }
    checkDerived(raw,r,g);
    r.marks=list(raw.marks,0,r.actions.length+1,k=>integer(k,0,r.actions.length));
    check(new Set(r.marks).size===r.marks.length);
    r.quizzes=questions(raw.quizzes,r);
    return r;
  }

  // GD1 encodes the original deal in order, then one byte per action plus
  // the played card IDs. Only wildcard plays need explicit declarations.
  // Replaying the actions recovers seats, tricks, exchanges and settlement.
  const prefix='GD1-', tributes=['none','single','double','resist','random'];
  const roles=['any','take','give','other'];
  const shapes=['single','pair','triple','full','straight','pairs','plate','bomb','flush','kings'];
  function requireCode(ok,reason='内容不完整或格式有误') {
    if (!ok) throw new Error('分享码'+reason+'。');
  }
  function pointer(r,at,focus) {
    requireCode(Number.isInteger(at) && at>=0 && at<=r.actions.length && typeof focus==='boolean',
      '定位步数无效');
    if (focus) requireCode(r.actions[at]?.seat===0 && r.actions[at].actor==='human',
      '只能定位到本人手动决策');
  }
  // CRC-32 detects copy errors. Full rule validation remains mandatory.
  function crc(bytes) {
    let sum=-1;
    for (const b of bytes) {
      sum^=b;
      for (let i=0;i<8;i++) sum=(sum>>>1)^((sum&1)?0xedb88320:0);
    }
    return (~sum)>>>0;
  }
  const url64=bytes=>btoa(String.fromCharCode(...bytes))
    .replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');

  function encodeReplay(record,at=0,focus=false) {
    requireCode(record?.result,'仅支持已经结束的牌局');
    const r=G.validateRecord(record);
    pointer(r,at,focus);
    // All numbers are unsigned big-endian. Seven bytes cover JS timestamps.
    const bytes=[];
    function put(n,size) {
      for (let i=size-1;i>=0;i--) bytes.push(Math.floor(n/256**i)&255);
    }
    put(r.created,7);
    put(r.number,3);
    put(2*at+Number(focus),2);
    const d=r.drill;
    bytes.push(...r.levels,r.level,bot.indexOf(r.strength)+1,
      d ? 1+8*tributes.indexOf(d.tribute)+2*roles.indexOf(d.role)+Number(d.level!==0) : 0,
      r.last.length,...(r.last.length?r.last:[r.exposed]));
    // The top bit of the return count signals one optional physical card ID.
    // With no explicit choice, the GD1 byte stream remains unchanged.
    if (has(r,'tributeCard')) bytes.push(0x80|r.returns.length,r.tributeCard);
    else bytes.push(r.returns.length);
    for (const x of r.returns) bytes.push(x.to,x.card);
    bytes.push(...r.initial.flat());
    for (const {actor,move} of r.actions) {
      bytes.push(actors.indexOf(actor)*16+(move?.cards.length||0));
      if (!move) continue;
      bytes.push(...move.cards);
      if (move.cards.some(c=>G.wild(c,r.level))) {
        bytes.push(shapes.indexOf(move.type),move.rank);
        if (move.type==='full') bytes.push(move.as[3]);
        if (move.type==='flush') bytes.push(move.suit);
      }
    }
    put(crc(bytes),4);
    return prefix+url64(bytes);
  }

  function decodeReplay(text) {
    requireCode(typeof text==='string' && text.length<=4096,'为空或过长');
    const code=text.replace(/\s/g,'');
    requireCode(code.startsWith(prefix),'应以 GD1- 开头');
    const body=code.slice(prefix.length);
    requireCode(/^[A-Za-z0-9_-]{176,1024}$/.test(body) && body.length%4!==1);
    const data=Array.from(atob(body.replace(/-/g,'+').replace(/_/g,'/')),s=>s.charCodeAt(0));
    const bytes=data.slice(0,-4);
    const sum=data.slice(-4).reduce((n,b)=>256*n+b,0);
    requireCode(url64(data)===body && crc(bytes)===sum,'校验失败，请重新复制完整内容');
    let pos=0;
    function get(size=1) {
      requireCode(pos+size<=bytes.length);
      let n=0;
      while (size--) n=256*n+bytes[pos++];
      return n;
    }
    const created=timestamp(get(7)), number=integer(get(3),1,1000000), cursor=get(2);
    const at=cursor>>1, focus=!!(cursor&1);
    const r={id:'import',version:1,created,number,levels:[level(get()),level(get())],level:level(get()),
      initial:[],last:[],exposed:null,returns:[],actions:[],marks:[],quizzes:[]};
    const strength=integer(get(),0,bot.length);
    if (strength) r.strength=bot[strength-1];
    const d=integer(get(),0,tributes.length*8)-1;
    if (d>=0) r.drill={number,level:d&1?r.level:0,tribute:tributes[d>>3],role:roles[(d>>1)&3]};
    const prior=get();
    requireCode([0,2,4].includes(prior));
    if (prior) r.last=ranked(Array.from({length:prior},()=>seat(get())));
    else r.exposed=id(get());
    const flags=get(), n=integer(flags&0x7f,0,2);
    if (flags&0x80) r.tributeCard=id(get());
    for (let i=0;i<n;i++) r.returns.push({to:seat(get()),card:id(get())});
    r.initial=Array.from({length:4},()=>Array.from({length:27},()=>id(get())));
    requireCode(new Set(r.initial.flat()).size===108);
    const g=G.begin(r);
    requireCode(!g.pending.length,'中的还贡不合法');
    while (pos<bytes.length) {
      requireCode(!g.result && r.actions.length<432,'包含多余的行动');
      const token=get(), count=token&15, actor=actors[token>>4];
      requireCode(actor!==undefined && count<=10);
      let move=null;
      if (count) {
        const cards=Array.from({length:count},()=>id(get()));
        let options=G.classify(cards,r.level).filter(m=>eq(m.cards,cards));
        if (cards.some(c=>G.wild(c,r.level))) {
          const type=shapes[get()], rank=get();
          const extra=type==='full'||type==='flush'?get():null;
          options=options.filter(m=>m.type===type && m.rank===rank &&
            (type!=='full'||m.as[3]===extra) && (type!=='flush'||m.suit===extra));
        }
        requireCode(options.length===1,'中的牌型或逢人配声明有误');
        move=options[0];
      }
      requireCode(G.legal(g,move),'中第 '+(r.actions.length+1)+' 步不合法');
      G.step(g,move,0,actor);
    }
    requireCode(g.result,'缺少完整结算');
    pointer(r,at,focus);
    return {record:G.validateRecord(r),at,focus};
  }
  Object.assign(G,{askText,shortAnswerFormat,validateRecord,encodeReplay,decodeReplay});
})();
