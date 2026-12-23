
(() => {
'use strict';
const G=globalThis.GD;
// Compare the actual move with a small, explicit set of alternatives.
// A higher rate for a candidate never proves that the logged move was a mistake.
const key=m=>m?G.describe(m)+' '+m.cards.map(c=>c%54).sort((a,b)=>a-b).join(','):'pass';
// An omitted suit choice is not an action assigned zero probability. Compare
// both decks interchangeably, but keep declared ranks and suits distinct.
function policyMatch(policy,actual){
  const choices=policy.choices;
  const index=choices.findIndex(entry=>key(entry.move)===key(actual));
  const similar=index<0&&actual?choices.find(entry=>{
    const m=entry.move;
    return m&&G.describe(m)===G.describe(actual)&&m.suit===actual.suit;
  }):null;
  return {index,top:choices[0],match:choices[index],similar};
}
function contrast(view,actual,legal){
  if(view.target && actual)return null;
  const wilds=m=>m.cards.filter(c=>G.wild(c,view.level)).length;
  const bomb=m=>Number(['kings','bomb','flush'].includes(m.type));
  const weaker=(a,b)=>G.beats(a,b,view.level)?1:G.beats(b,a,view.level)?-1:wilds(a)-wilds(b);
  if(view.target)return legal.slice().sort(weaker)[0];
  // With a free lead, try another group from an optimal static partition
  // first. Prefer an ordinary combination that keeps flexible cards intact.
  const actualKey=key(actual);
  const different=m=>key(m)!==actualKey;
  const plan=G.partition(view.hand,view.level)?.filter(different);
  const available=legal.filter(different);
  const intact=m=>!bomb(m)&&!wilds(m)&&
    (!['single','pair','triple','full'].includes(m.type)||G.power(m.rank,view.level)<15)&&!G.moveCost(view,m);
  const safePlan=plan?.filter(intact),safe=available.filter(intact);
  const options=safePlan?.length?safePlan:safe.length?safe:plan?.length?plan:available;
  return options.sort((a,b)=>bomb(a)-bomb(b)||wilds(a)-wilds(b)||
    b.cards.length-a.cards.length||weaker(a,b))[0];
}
function candidates(view,actual,notes,legal,direct){
  const choices=[actual];
  for(const m of [...notes.map(n=>n.alternative),G.choose(view,'standard'),direct?undefined:G.choose(view,'advanced')]){
    if(m!==undefined&&!choices.some(k=>key(k)===key(m)))choices.push(m);
  }
  // On a fresh lead compare a clean run and, if available, one that trades
  // a bomb for tempo. Partitioning ignores suits, so take the actual suits
  // from legal moves (which prefer to preserve a straight flush).
  if(!view.target&&view.hand.length>=18&&view.history.length===0){
    const plan=G.partition(view.hand,view.level)||[];
    const singles=m=>m.cards.filter(c=>view.hand.filter(x=>G.rank(x)===G.rank(c)).length===1).length;
    const runs=legal.filter(m=>m.type==='straight'&&!m.cards.some(c=>G.wild(c,view.level))&&
      plan.some(p=>p.type==='straight'&&p.rank===m.rank&&!p.cards.some(c=>G.wild(c,view.level))));
    runs.sort((a,b)=>singles(b)-singles(a)||a.rank-b.rank);
    for(const costly of [false,true]){
      const m=runs.find(x=>!!G.moveCost(view,x)===costly);
      if(m&&!choices.some(k=>key(k)===key(m)))choices.push(m);
    }
  }
  if(choices.length===1 && legal.length+Number(!!view.target)>1){
    const other=contrast(view,actual,legal);
    if(other!==undefined)choices.push(other);
  }
  return choices;
}
function collect(record,direct=false,includeOtherSeat=false){
  const sim=G.begin(record),rows=[];
  for(const [at,a] of record.actions.entries()){
    if(sim.turn===0&&(includeOtherSeat||a.actor==='human')){
      const v=G.view(sim), notes=G.diagnose(v,a.move);
      const legal=G.moves(v.hand,v.level,v.target);
      rows.push({at,notes,move:a.move,marked:record.marks.includes(at),
        forced:!!v.target && !legal.length && !a.move,defend:v.finish[0]%2===1,
        direct,legalCount:legal.length+Number(!!v.target),candidates:candidates(v,a.move,notes,legal,direct)});
    }
    G.step(sim,a.move,a.ms,a.actor,true);
  }
  return rows;
}

const labels={error:'明确失误',problem:'问题手',risk:'风险',tip:'建议',good:'好牌',forced:'要不起',normal:'常规',unknown:'样本不足'};
function assess(row){
  const primary=row.defend?'safe':'head';
  const notes=row.notes||[],choices=row.candidates||[];
  const {samples=0,results=[]}=row.out||{};
  // Every delta is relative to the actual move on the SAME paired draws.
  // Keep raw differences until the last division, including for thresholds.
  const comparisons=[];
  if(!row.direct && samples>=24 && results[0]){
    const actual=results[0];
    for(let i=1;i<choices.length;i++){
      const r=results[i];
      if(!r)continue;
      const rate=row.defend?actual.losses[2]-r.losses[2]:r.wins-actual.wins;
      const net=r.net-actual.net;
      const grade=rate<0 || net<0 ? 0 :
        rate*5>=samples || net>=samples ? 2 :
        rate*10>=samples || net*2>=samples ? 1 : 0;
      comparisons.push({i,rate,net,grade});
    }
  }
  comparisons.sort((a,b)=>b.grade-a.grade||b.rate-a.rate||b.net-a.net);
  const best=comparisons[0];
  function verdict(kind,note){
    const match=note?.alternative===undefined ? -1 :
      choices.findIndex(m=>key(m)===key(note.alternative));
    const alt=kind==='forced'||kind==='unknown'?0:match>=0?match:best?.i??(choices.length>1?1:0);
    const c=comparisons.find(x=>x.i===alt);
    const netOnly=c && (c.rate===0 || (!note && c.grade>0 && c.rate*(c.grade===2?5:10)<samples));
    const metric=netOnly && c.net!==0?'net':primary;
    const change=c?(metric==='net'?c.net:c.rate)/samples:null;
    return {kind,label:labels[kind],alt,metric,change};
  }
  if(row.forced)return verdict('forced');
  const error=notes.find(n=>n.kind==='error'),risk=notes.find(n=>n.kind==='risk');
  if(error)return verdict('error',error);
  if(risk)return verdict('risk',risk);
  if(best?.grade===2)return verdict('problem');
  const note=notes.find(n=>n.kind==='good'||n.kind==='tip');
  if(note)return verdict(note.kind,note);
  if(!row.direct&&row.out&&samples<24&&choices.length>1)return verdict('unknown');
  return verdict(best?.grade===1?'tip':'normal');
}
G.reviewSamples=v=>!v.target&&v.history.length===0&&v.hand.length>=18?96:24;
async function evaluate(record,rows,changed=()=>{},cancelled=()=>false){
  for(const row of rows){
    if(cancelled())return;
    if(row.out)continue;
    const v=G.view(G.restore(record,row.at));
    const out=await G.compareLines(v,row.candidates,{cancelled,samples:G.reviewSamples(v)});
    if(cancelled())return;
    row.out=out;
    if(out.samples){
      const actual=out.results[0];
      const best=out.results.reduce((i,r,j)=>r.net>out.results[i].net?j:i,0);
      row.head=actual.wins/out.samples;
      row.safe=1-actual.losses[2]/out.samples;
      row.net=actual.net/out.samples;
      row.best=best;
      row.gap=(out.results[best].net-actual.net)/out.samples;
      row.delta=(out.results[best].wins-actual.wins)/out.samples;
    }
    changed(row);
  }
}
const seats=['我','下家','搭档','上家'], suits=['♠','♥','♣','♦'];
const faceCard=c=>(suits[G.suit(c)]||'')+G.face(G.rank(c));
function cardsText(cards,level){
  return cards.slice().sort((a,b)=>G.power(G.rank(b),level)-G.power(G.rank(a),level)||
    G.suit(a)-G.suit(b)).map(faceCard).join(' ');
}
function playText(m,level){
  if(!m)return '过牌';
  if(m.type==='single')return faceCard(m.cards[0]);
  return G.describe(m)+'［'+m.cards.map((c,i)=>{
    const to=(m.type==='flush'?suits[m.suit]:'')+G.face(m.as[i]);
    return faceCard(c)+(G.wild(c,level)?'作'+to:'');
  }).join(' ')+ '］';
}
const policyLegend='DanKS 候选按网络偏好排序，括号内为入围候选中的偏好占比和相对首选分差。偏好不是胜率，未入围没有分数，不能当作零分。局面值只评估出牌前的整体局面，不能用来给某个动作打分。';
// Start with the two decks. Count printed cards, never wildcard declarations,
// exchanges as discards, or cards known only after the decision.
function countingFacts(view,options=[]){
  const {level,hand}=view;
  const mine=Array(17).fill(0),played=Array(17).fill(0);
  let wild=2;
  const count=(cards,bin)=>{
    for(const c of cards){
      bin[G.rank(c)]++;
      if(G.wild(c,level))wild--;
    }
  };
  count(hand,mine);
  for(const a of view.history||[])if(a.move)count(a.move.cards,played);
  const ranks=Array.from({length:15},(_,i)=>i+2).sort((a,b)=>G.power(a,level)-G.power(b,level));
  const total=r=>r>14?2:8;
  const left=r=>total(r)-mine[r]-played[r];
  const summary='记牌核对（出牌前，按印刷点数。依次为本人手中 / 已出 / 其他三家合计，仅凭总数不能确定归属）\n'+
    ranks.map(r=>G.face(r)+' '+[mine[r],played[r],left(r)].join('/')).join('　')+
    '。外面级牌含 '+wild+' 张逢人配，未额外计数。';
  const lines=[];
  const singles=options.filter(m=>m?.type==='single').sort((a,b)=>G.power(a.rank,level)-G.power(b.rank,level));
  const higher=(r,m)=>G.power(r,level)>G.power(m.rank,level);
  const sum=rs=>rs.reduce((n,r)=>n+left(r),0);
  if(singles.length===2&&singles[0].rank!==singles[1].rank){
    const [lo,hi]=singles;
    const extra=ranks.filter(r=>higher(r,lo)&&!higher(r,hi));
    const high=sum(ranks.filter(r=>higher(r,hi))),diff=sum(extra);
    if(extra.length===1){
      const r=hi.rank;
      lines.push(G.face(r)+' 共 '+total(r)+' 张，自己有 '+mine[r]+' 张，已出 '+played[r]+' 张，外面还剩 '+left(r)+' 张。');
    }
    const outside=extra.filter(left);
    const names=outside.length>4?diff+' 张单牌':outside.map(r=>left(r)+' 张 '+G.face(r)).join('、');
    const partner=view.counts?.[(view.seat+2)%4]===0?'。':'，其中也可能有搭档的牌。';
    lines.push('不计炸弹，其他三家合计能单压 '+faceCard(lo.cards[0])+' 的有 '+(high+diff)+' 张，能单压 '+faceCard(hi.cards[0])+' 的有 '+high+' 张。'+
      (diff?'相差 '+names+partner:'两种出法能挡住的单张相同。'));
  }
  return {summary,lines};
}
function routeFacts(view,options){
  const lines=countingFacts(view,options).lines;
  for(const move of options){
    if(!move||!move.cards.every(c=>view.hand.includes(c)))continue;
    const changes=G.structureFacts(view.hand,view.level,move);
    if(changes.length)lines.push(changes.join(''));
  }
  return lines;
}
// Compute structural comparisons from this player's pre-action hand alone.
function routeText(view,row,withModel=true){
  if(!row||row.forced||row.legalCount===1)return '';
  const {hand,level}=view;
  const options=[row.move];
  const alternatives=withModel&&!row.policy?.error?row.policy?.choices||[]:[];
  const other=alternatives.map(x=>x.move).concat(row.candidates?.slice(1)||[])
    .find(m=>m!==undefined&&key(m)!==key(row.move));
  if(other!==undefined)options.push(other);
  const lines=routeFacts(view,options);
  lines.push('本地验算（假设以后每手都能领出，最少手数不代表实战回合数。同花顺上限独立计算，两者未必可同时实现）。');
  for(const move of options){
    if(move&&!move.cards.every(c=>hand.includes(c)))continue;
    const left=hand.filter(c=>!move?.cards.includes(c));
    const plan=G.partition(left,level),flushes=G.maxFlushes(left,level);
    const facts=['余 '+left.length+' 张','最多 '+flushes.length+' 副同花顺'];
    if(plan)facts.push('最少 '+plan.length+' 手'+(plan.length?'，一种拆法 '+plan.map(m=>playText(m,level)).join(' / '):''));
    lines.push(playText(move,level)+' 后，'+facts.join('，')+'。');
  }
  return lines.join('\n');
}
function evidence(entry,level){
  const {move,probability:p,score}=entry;
  const stats=[];
  if(Number.isFinite(p)&&p>=0&&p<=1)
    stats.push(p<.001?'<0.1%':p>.999?'>99.9%':(p*100).toFixed(1)+'%');
  if(Number.isFinite(score))stats.push(score<0&&score>-.005?'≈0':score.toFixed(2));
  return playText(move,level)+(stats.length?'（'+stats.join('，')+'）':'');
}
// Never read the player's move or the actual-dependent fallback candidates
// here. The caller controls disclosure separately in G.askText.
function comparisonText(row,level){
  const p=row?.policy;
  if(p?.reason==='forced'||row?.legalCount===1||row?.forced)
    return '仅有一个合法动作'+(p?.reason==='forced'?'（'+playText(p.move,level)+'）':'')+'，无需比较网络偏好。';
  if(!p?.choices?.length||p.error)return '';
  const lines=[policyLegend];
  if(Number.isFinite(p.value))lines.push('出牌前局面值 '+p.value.toFixed(2)+'。');
  if(p.reason==='finish')lines.push('陪练优先一手走完，会选 '+playText(p.move,level)+'，与网络排序分开看。');
  lines.push(p.choices.map((entry,i)=>(i?'第 '+(i+1)+' 名':'网络首选')+' '+evidence(entry,level)).join('\n'));
  return lines.join('\n');
}

// Build the exchange prompt from the pre-exchange hand. During payment no
// returns or other payments have been seen. Returns are simultaneous too.
function exchangePrompt(record,{actual=true,question=''}={}){
  const {level,last}=record;
  if(!last.length)return '';
  const exchanges=record.exchanges??G.begin(record).exchanges;
  const x=exchanges.find(p=>p.from===0||p.to===0);
  if(!x)return '';
  const pay=x.from===0, verb=pay?'进贡':'还贡', hand=record.initial[0];
  const options=(pay?G.tributeOptions:G.returnOptions)(hand,level);
  const text=[
    '第 0 步 · 开局'+verb+'。请仅按交换前本人能看到的信息分析掼蛋。',
    '我与对家是搭档。打 '+G.face(level)+'，♥'+G.face(level)+' 是逢人配。上副名次依次为'+last.map(s=>seats[s]).join('、')+'。本副'+(last.length===2?'双贡':'单贡')+'。',
    '我的手牌（交换前） '+cardsText(hand,level),
    pay?'须进最大的非逢人配牌。不可预设其他贡牌或后来收到的还牌。':
      '按本副牌力还不大于 10 的牌，没有时还最小牌。不能预设其他人的还牌。'
  ];
  if(!pay)for(const p of exchanges)text.push(seats[p.from]+'向'+seats[p.to]+'进贡 '+faceCard(p.card)+'。');
  text.push('可选'+verb+'牌面 '+[...new Set(options.map(faceCard))].join('、')+'。');
  if(actual===true){
    const sent=pay?x.card:x.back;
    if(sent!=null)text.push('实战'+verb+' '+faceCard(sent)+(pay&&record.tributeCard==null?'（程序自动选择）':'')+'。');
  }
  text.push('选哪张'+verb+'？结合保留的牌型和下一手比较，只有一种合法牌面时简答。');
  if(String(question).trim())text.push(Array.from(String(question).trim()).slice(0,400).join(''));
  return text.join('\n');
}
function exchangeText(record,options){
  const prompt=exchangePrompt(record,options);
  return prompt?prompt+'\n'+G.shortAnswerFormat:'';
}

function rowEvidence(row,level,actual,limit){
  const p=row.policy;
  if(row.forced||row.legalCount===1||p?.reason==='forced')return '唯一合法动作，无需打分';
  const details=[];
  const seen=new Set([key(actual)]);
  if(p?.choices?.length&&!p.error){
    const {index,match,similar}=policyMatch(p,actual);
    const status=index===0?'实战同首选':index>0?'实战第 '+(index+1)+' 名':
      similar?'实战未入围（同型异牌）':'实战未入围';
    const ranked=p.choices.slice(0,limit);
    const choices=ranked.map(e=>evidence(e,level));
    for(const e of ranked)seen.add(key(e.move));
    details.push('DanKS '+status+'，网络首选及候选 '+choices.join(' / '));
    if(index>=limit)details.push('实战偏好 '+evidence(match,level));
    if(p.reason==='finish'){
      details.push('陪练优先走完，选 '+playText(p.move,level));
      seen.add(key(p.move));
    }
    if(limit>1&&Number.isFinite(p.value))details.push('局面值 '+p.value.toFixed(2));
  }else details.push('DanKS 未评估');
  const alternatives=row.candidates?.slice(1).filter(m=>!seen.has(key(m))).slice(0,limit);
  if(alternatives?.length)details.push('另可比较（本地备选） '+alternatives.map(m=>playText(m,level)).join(' / '));
  return details.join('。');
}
function summaryText(record,rows,{independent=false,verify=null,teaching=''}={}){
  const start=G.begin(record), level=record.level;
  const opening=exchangePrompt(record);
  const selected=new Map(rows.map(r=>[r.at,r]));
  const last=rows.reduce((n,r)=>Math.max(n,r.at),-1);
  const prefix=['请用中文逐手复盘掼蛋，只使用每步之前本人的手牌和公开信息。明确区分已知、推测和条件假设，不能借后来出牌、结果或模型答案倒推当时必然知道什么。'];
  if(opening)prefix.push(opening,'请单独讲评第 0 步，只用以上信息，不得参考以下交换结果或出牌。');
  if(last>=0){
    const header=G.askText(start).split('\n');
    const end=header.findIndex(t=>t.includes('公开记录，共'));
    prefix.push('【出牌阶段】',...header.slice(1,end),seats[start.first]+'首出。',
      header.find(t=>t.startsWith('我的手牌'))||'',independent?'每步先自行选打法，再与实战比较。':policyLegend,
      '每行以全局步数开头，四家余牌数按我、下家、搭档、上家排列，均为该步出牌前。');
  }
  if(verify)prefix.push('本地验算列出部分合法路线，每一项独立扣牌。最少手数只计算剩下的牌，假定每次都能领。结合谁能领下一轮判断，不能跨行合并组合。');
  // Include only decisions covered by this prompt. A later automatic move
  // or finish must not affect the structural evidence available here.
  const changes=new Map();
  if(teaching&&G.reviewStructure&&last>=0){
    const prefixRecord=last===record.actions.length-1?record:{...record,actions:record.actions.slice(0,last+1)};
    for(const p of G.reviewStructure(prefixRecord).played){
      if(p.cost!=null)changes.set(p.at,'余牌最少手数 '+p.before+'→'+p.after+'，计入本手后'+(p.cost?'多 '+p.cost+' 手':'持平')+'。');
    }
  }
  const events=[], steps=opening?[0]:[], finished=[];
  const left=start.hands.map(h=>h.length);
  let hand=start.hands[0], target=null;
  for(let i=0;i<=last;i++){
    const a=record.actions[i], row=selected.get(i);
    const line=(i+1)+' '+seats[a.seat]+' '+(row?'实战 ':'')+playText(a.move,level);
    if(row){
      steps.push(i+1);
      const lead=target&&target.trick===a.trick?'跟'+seats[target.seat]+'的'+playText(target.move,level):'领出';
      const order=finished.length?'，已走 '+finished.join('→'):'';
      const owner=target&&target.trick===a.trick?target.seat:null;
      const proof=verify&&row.legalCount>1?verify({seat:0,level,owner,hand:hand.slice(),counts:left.slice(),
        target:owner==null?null:target.move,history:record.actions.slice(0,i),finish:finished.slice()},a.move):'';
      events.push({line,row,move:a.move,counts:left.join('/'),context:lead+order+'，手牌 '+cardsText(hand,level),change:changes.get(i)||'',proof});
    }else events.push({line});
    if(a.move){
      target=a;
      left[a.seat]-=a.move.cards.length;
      if(!left[a.seat])finished.push(seats[a.seat]);
      if(!a.seat)hand=hand.filter(id=>!a.move.cards.includes(id));
    }
  }
  const example={
    summary:teaching?'开局理牌　说明拆法与取舍。\n\n关键决策　指出具体步数和理由。\n\n下次练什么　给出练习与核对办法。':'关键转折和训练建议',
    steps:[{step:steps[0]??1,comment:'中文讲评'}]
  };
  const syllabus=teaching?[
    '这是给刚学会规则的玩家的整副复盘。先回答玩家自己的困惑。只凭牌谱无法判断玩家当时想过什么，区分看漏组合与主动取舍，用问题帮助他自查。',
    '先深入比较可行路线，再逐条验证出牌是否合法、扣牌后还剩什么、谁能接手，以及哪种应对会推翻建议。输出只保留精炼结论、可核对的依据和适用条件。以下要点只讲本局确有的取舍，不逐项罗列。',
    '根据进还贡和当步以前的公开牌更新判断，分清能锁定什么、只能推测什么、哪些线索已经失效。过牌不能证明没有。遇到炸与不炸的选择，比较现在炸后领什么、不炸让谁继续走、晚一轮还有没有机会拦，点明什么条件会改变决定。',
    '遇到关键残局，从每种关键牌的总数中扣除本人手牌和已出牌，结合各家余张核对谁可能接住、谁能一手走完。用一个简短算例说明收官次序、接风或对家配合的前提。只有条件成立才可沿用已验算的收官路线。不把可能的分配当作实际持牌或概率。',
    'summary 是一个字符串，依次写成三个独立段落。每段第一行以以下原样标签和一个全角空格开头，各出现一次，段落间用 JSON 换行转义。总计约 350–750 字，避免逐手重复。',
    '开局理牌　讲清进还贡后如何发现两种合理拆法。对照同花顺、普通顺子与炸弹共用哪些牌，逢人配补哪张、留着又要付出什么代价，哪些组不变。说明各自最难走的牌和控制力，不凭最少手数判胜负。只有一种时不要硬凑第二套。对照 C 实战拆牌，点出哪一步改变了原本可行的组合，不能把后来的出法当作开局意图。',
    '关键决策　选最值得复看的 2–3 步，不够就少选，写全局步数。先解释实战的好处，再讲代价和具体替代。结合连续走牌和余张，点出对手压和不压时各怎么办。手数增加时要看换到了什么。用配时举出保留这张配能组成的牌，核对扣牌后仍能成立。',
    '下次练什么　提炼一项能迁移到下一局的知识点，解释识别信号，给一道用本局牌面能马上回答的小题和核对办法，明确下次先看什么、再数什么。',
    '每条 comment 单独读也要能懂。先说建议怎么出或过，再用当时可见的具体牌或余张说明为什么。确有选择时，对比实战与合法备选，解释对余牌组合或下一轮牌权的影响。关键手约 140–320 字，其他手一两句。仅有一个合法动作时用一句话说明原因，不编造替代。独立检查余牌，只在有明确依据时称为错误。'
  ]:['以下要求仅适用于 summary 和 comment 的文字内容。summary 最多 150 字。comment 关键步最多 180 字，一般步最多 60 字，唯一合法动作一句即可。'];
  const suffix=[
    '只讲这些步数（含过牌） '+steps.join('、')+(independent?
      '。优先讲有取舍的步骤。有选择时至少比较一种合法替代，解释代价、拿回牌权后的下一手，以及何时改选。不要把有争议的选择直接判错，不编造胜率。':
      '。独立比较实战与 DanKS 首选或合法备选。不要盲从模型，不编造分数和胜率。'),
    '关键步用具体牌面解释取舍，包括天然顺子和拆三张的得失、逢人配不能兼用、搭档配合。结合当时已出的牌说明一条影响选择的记牌线索，不能只凭余牌总数确定归属。若有公开的进还贡或明牌可锁定持牌，解释推理和失效条件。可用条件性反例说明何时实战更优、何时应变招。',
    '只返回合法 JSON 对象，每个指定步数各一条。格式 '+JSON.stringify(example)+'。',
    ...syllabus,
    '用中文纯文字直接说结论，保留具体牌面、花色、必要的正负号和 %。不复述牌局、评分、规则，不用客套话、Markdown、表格、井号、星号、反引号、列表标记、可见转义符或重复标题。'
  ];
  // Retain every public action and the requested step list before spending
  // the local service's 24k prompt budget on repeated hands and alternatives.
  const budget=24000;
  const compact=()=>[...prefix,...events.map(e=>e.line),...suffix].join('\n');
  const room=budget-compact().length;
  if(room<0)throw Error('公开牌谱过长，无法在 24000 字内保留每一步。');
  if(teaching&&last>=0){
    const intro='以下内容只供出牌阶段参考。只用各步之前能看到的牌与公开记录。教学素材只作候选，不要附和结论。';
    const available=Math.min(6200,room-intro.length-2);
    if(available>0)prefix.push(intro,teaching.slice(0,available));
  }
  for(const limit of [4,2,1]){
    const lines=events.map(e=>!e.row?e.line:e.line+'，余 '+e.counts+
      (limit===4||verify&&limit===2?'，'+e.context:'')+'。'+
      (independent?((limit>=2?e.change:'')+(limit===4?e.proof:'')):rowEvidence(e.row,level,e.move,limit)));
    const prompt=[...prefix,...lines,...suffix].join('\n');
    if(prompt.length<=budget)return prompt;
  }
  return compact();
}
// The same decision set drives the prompt, validation and library badge.
// On reload, count legal actions without rebuilding all the coaching panels.
function reviewDecisions(record,rows){
  if(!rows){
    rows=[];
    const game=G.begin(record);
    for(const [at,a] of record.actions.entries()){
      if(game.turn===0)rows.push({at,legalCount:G.moves(game.hands[0],game.level,game.target).length+Number(!!game.target)});
      G.step(game,a.move,a.ms,a.actor,true);
    }
  }
  const choices=rows.filter(row=>row.legalCount>1);
  return choices.length?choices:rows;
}
function reviewSteps(record,rows){
  const steps=rows.map(row=>row.at+1);
  if(record.last.length&&(record.exchanges??G.begin(record).exchanges).some(x=>x.from===0||x.to===0))steps.unshift(0);
  return steps;
}
// Historical hand-authored reviews may contain free text. AI reports must
// instead have identifiable entries, or the user must be able to retry.
function readDeepReport(answer,expected,previous){
  let data;
  try{data=JSON.parse(answer.slice(answer.indexOf('{'),answer.lastIndexOf('}')+1))}catch{}
  const summary=typeof data?.summary==='string'?data.summary.trim():'';
  const notes=new Map();
  if(Array.isArray(data?.steps))for(const entry of data.steps){
    const step=typeof entry?.step==='string'&&/^\d+$/.test(entry.step)?Number(entry.step):entry?.step;
    if(expected.includes(step)&&typeof entry.comment==='string'&&entry.comment.trim())notes.set(step,entry.comment.trim());
  }
  if(!summary&&!notes.size)throw Error('AI 已回复，但没有可识别的总评或逐手讲评。请重试或切换模型。');
  for(const {step,comment} of previous?.steps||[])if(expected.includes(step)&&!notes.has(step))notes.set(step,comment);
  return {summary:summary||previous?.summary||'',steps:expected.filter(s=>notes.has(s)).map(step=>({step,comment:notes.get(step)}))};
}
// Keep the stored summary intact. Only labels at the start of a line
// introduce a section. Unlabelled legacy text stays in the overview.
function reviewSections(summary){
  const result={opening:'',turns:'',training:'',overview:''};
  if(typeof summary!=='string'||!summary.trim())return result;
  const keys={'开局理牌':'opening','关键决策':'turns','下次练什么':'training'};
  const prefix=/^(?:#{1,6}\s*)?(?:[-+*]\s+)?(?:[一二三123][、.．)）]\s*)?/;
  // Match both **标题：** and **标题**： without consuming emphasis in the body.
  const heading=/^(\*\*|__)?(?:[一二三123][、.．)）]\s*)?[【\[]?(开局理牌|关键决策|下次练什么)(?=$|[\s:：*_\]】])[】\]]?(?:[:：]?\1)?\s*[:：]?\s*/;
  let key='overview',lines=[];
  function flush(){
    const text=lines.join('\n').trim();
    if(text)result[key]+=(result[key]?'\n\n':'')+text;
    lines=[];
  }
  for(const line of summary.trim().split(/\r\n?|\n|\\(?:r\\)?n/)){
    const candidate=line.trimStart().replace(prefix,'');
    const match=heading.exec(candidate);
    if(!match){lines.push(line);continue}
    flush();
    key=keys[match[2]];
    lines.push(candidate.slice(match[0].length));
  }
  flush();
  if(!result.opening&&!result.turns&&!result.training)result.overview=summary.trim();
  return result;
}
Object.assign(G,{reviewDecisions,reviewSteps,readDeepReport,reviewSections});
function parseComments(text,rows,includeExchange=false){
  const allowed=new Set(rows.filter(r=>Number.isInteger(r.at)&&r.at>=0).map(r=>r.at+1)),notes=new Map();
  if(includeExchange===true)allowed.add(0);
  let summary='';
  try{
    const data=JSON.parse(text.slice(text.indexOf('{'),text.lastIndexOf('}')+1));
    if(typeof data.summary==='string')summary=data.summary;
    if(Array.isArray(data.steps))for(const entry of data.steps){
      if(allowed.has(entry?.step)&&typeof entry.comment==='string'&&entry.comment.trim())notes.set(entry.step,entry.comment);
    }
  }catch{}
  return {notes,summary:notes.size?summary:text};
}
Object.assign(G,{compareKey:key,policyMatch,scanRecord:collect,assess,evaluateReport:evaluate,
  comparisonText,countingFacts,routeFacts,routeText,exchangeText,summaryText,parseComments});
})();
