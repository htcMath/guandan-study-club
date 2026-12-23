// A seat's review uses only the public prefix, the seat's own hand and the
// action under review. Alternative layouts never imply a future lead.
(() => {
  'use strict';
  const G=globalThis.GD,T=G.tutorial,cache=new WeakMap();
  const bomb=m=>['bomb','flush','kings'].includes(m.type);
  const shape=(a,b)=>a&&b&&a.type===b.type&&a.rank===b.rank&&a.suit===b.suit&&
    a.cards.length===b.cards.length&&(a.type!=='full'||a.as[3]===b.as[3]);
  const rest=(hand,m)=>hand.filter(id=>!m.cards.includes(id));
  const spent=(m,l)=>m.cards.filter(c=>G.wild(c,l)).length;
  function role(m,id,l){
    const rank=m.as[m.cards.indexOf(id)];
    if(rank===l&&(m.type!=='flush'||m.suit===1))return '按级牌本点用';
    return '作 '+(m.type==='flush'?'♠♥♣♦'[m.suit]:'')+G.face(rank);
  }
  function costText(step){
    if(!Number.isInteger(step?.cost))return '';
    return step.cost>0?'假设都能自己领，连这手算在内，最少要多走 '+step.cost+' 手。':
      '按连续领牌算，这手没有增加最少手数。';
  }
  function openingTopic(row,plans,step){
    const [a,b]=plans;
    const event=row.move?'第一手出 '+T.name(row.move):'第一手过牌';
    const fact=event+'。'+costText(step);
    return {at:row.at,title:'开局先看哪些牌能连起来',why:fact+'开局按「'+a.title+'」可排 '+a.groups.length+' 手。'+a.why,
      exercise:b?'再看「'+b.title+'」。'+b.why:'先从大组合里找共用的点数，再决定哪些对子值得拆。'};
  }
  function lessonTopic(item,view){
    const {at,title,why,exercise,actual,proof}=item;
    if(!proof)return {at,title,why:(!actual?'实战过牌。':'')+why,exercise};
    const [lead,...groups]=proof.order, last=groups.pop(), guard=groups.pop();
    const bound=G.publicBound(view(at),proof.seat);
    return {at,title,why:'实战'+(actual?'用 '+T.name(actual):'过牌')+'。'+bound+'若对家让牌，用 '+T.name(lead)+
      ' 能抢回牌权。先走 '+groups.map(T.name).join('、')+'，留 '+T.name(guard)+' 防反压，最后领 '+T.name(last)+'。',
      exercise:'先核对进还贡和已出牌，算出对手的炸弹上限，再找出自己手里能稳拿牌权的两组牌。'};
  }

  // Prefer a comparison in which the alternative is legal *now*. A lower
  // bound on free leads says nothing about whether we will get those leads.
  function splitTopic(step,v){
    const plan=G.partition(v.hand,v.level);
    const alt=plan?.find(m=>!v.target||G.beats(m,v.target,v.level));
    if(!alt||plan.length!==step.before)return null;
    return {at:step.at,title:'这次拆牌换到了什么',why:'实战出 '+T.name(step.move)+'。'+costText(step)+
      '当时也能出 '+T.line(alt,v.level)+'，余牌可以排成 '+(plan.length-1)+' 手。',
      exercise:'看实战拆牌是为了拦住快走完的对手，还是为了保住大牌。先比较两种走法各要拿回几次牌权。'};
  }
  function tactical(rows,plays,study,view){
    const pool=[],seen=new Set(),chosen=[];
    function offer(key,priority,data){
      if(data)pool.push({key,priority,data});
    }
    for(const item of study.all)offer(item.topic,item.proof?120:item.priority,lessonTopic(item,view));
    if(rows.length&&study.start.plans.length){
      const first=rows[0],step=plays.get(first.at);
      offer('开局',step?.cost>0?90:45,openingTopic(first,study.start.plans,step));
    }
    const split=[...plays.values()].filter(p=>p.cost>0&&!p.auto&&rows.some(r=>r.at===p.at))
      .sort((a,b)=>b.cost-a.cost||a.at-b.at);
    for(const step of split){
      if(pool.some(x=>x.data.at===step.at&&x.priority>=70))continue;
      const topic=splitTopic(step,view(step.at));
      if(topic){offer('拆牌',step.cost>1?78:60,topic);break}
    }
    // Even with no direct mistake to flag, a short opponent's public
    // upper bound can teach which responses still need to be covered.
    for(const row of [...rows].reverse()){
      if(row.legalCount<2||pool.some(x=>x.data.at===row.at))continue;
      const v=view(row.at);
      const s=[1,3].find(s=>v.counts[s]>0&&v.counts[s]<=6);
      if(!s)continue;
      const bound=G.publicBound(v,s);
      if(!bound)continue;
      const action=row.move?'实战出 '+T.name(row.move):'实战过牌';
      offer('残局记牌',39,{title:'先排除对手凑不出的牌',at:row.at,why:action+'。'+bound,
        exercise:'先按对手剩余张数排除牌型，再扣掉自己手里的牌和已经出过的牌，判断还要防什么。'});
      break;
    }
    // Quiet games may have no obvious error. Look for a deliberate pass
    // over the partner, or a short hand whose next lead can be planned.
    if(new Set(pool.map(x=>x.key)).size<2){
      for(const row of [...rows].reverse()){
        if(row.legalCount<2||pool.some(x=>x.data.at===row.at))continue;
        const v=view(row.at);
        if(v.owner===2&&!row.move&&v.counts[2]){
          const choices=G.moves(v.hand,v.level,v.target);
          if(!choices.length||choices.some(m=>m.cards.length===v.hand.length))continue;
          const alt=choices.find(m=>!bomb(m))||choices[0];
          offer('搭档配合',38,{at:row.at,title:'什么时候让对家继续领牌',
            why:'对家出了 '+T.name(v.target)+'，还剩 '+v.counts[2]+' 张。你能用 '+T.name(alt)+
              ' 接，实战选择了过牌。若没人再压，对家就能自己选下一手牌型。',
            exercise:'接对家的牌前，先说出拿回牌权后要领哪一手，再比较把牌权留给对家有什么好处。'});
          break;
        }
        if(!row.move||v.hand.length>12||row.move.cards.length===v.hand.length)continue;
        const tail=G.partition(rest(v.hand,row.move),v.level);
        if(!tail||tail.length>4)continue;
        offer('残局规划',38,{at:row.at,title:'打完这手，下一手怎么领',
          why:'实战出 '+T.name(row.move)+'。若之后都能领牌，剩下的牌最少 '+tail.length+
            ' 手就能走完，可排成 '+tail.map(T.name).join('、')+'。',
          exercise:'先找余牌里最难跟出去的一组，考虑是否要趁有牌权先走，再看还剩什么能接回来。'});
        break;
      }
    }
    for(const {key,data} of pool.sort((a,b)=>b.priority-a.priority||a.data.at-b.data.at)){
      if(seen.has(key)||chosen.some(x=>x.at===data.at))continue;
      chosen.push(data);seen.add(key);
      if(chosen.length===3)break;
    }
    return chosen.sort((a,b)=>a.at-b.at);
  }

  // For a particular physical heart, compare only groups formed with that
  // copy, including the declared suit when the rank remains unchanged.
  function wildcard(id,at,v,move,item,step,plans){
    const l=v.level,usage=move?T.name(move)+' · '+role(move,id,l):'尚未打出';
    const entry=(why,alternative)=>({id,at,usage,why,alternative});
    const linked=item?.proof?.order.slice(1).find(m=>m.cards.includes(id));
    if(linked)return entry((step?.cost>0?'实战用 '+T.name(move)+'。'+costText(step):'')+
      '把配牌留给 '+T.name(linked)+'，这组就能一次送走 '+linked.cards.length+' 张。',
      '若对家让牌，先用 '+T.name(item.alternative)+' 拿回牌权，再安排 '+T.line(linked,l)+'。');
    if(move){
      const natural=G.moves(v.hand,l,v.target).find(m=>shape(m,move)&&!spent(m,l));
      if(natural){
        const flushes=m=>G.handFlushes(rest(v.hand,m),l).filter(x=>!spent(x,l));
        const other=flushes(natural);
        const saved=flushes(move).find(m=>!other.some(x=>shape(m,x)));
        const trade=saved?'实战保住了天然 '+T.name(saved)+'。改用下面这组牌能省配，但会拆开这副同花顺。':
          '两种出法大小相同。用配可以留下原牌，先看原牌还要不要留给其他组合。';
        return entry(trade,
          '当时可以直接出 '+T.line(natural,l)+'，保留逢人配。');
      }
      if(item?.topic==='逢人配与收官'&&!item.alternative.cards.includes(id))
        return entry(item.why,'当时也能用 '+T.line(item.alternative,l)+'，留配重组余牌。');
    }
    let why='这张配还在手里。先看此前有无值得抢的牌权，再判断是否该早点用。';
    if(move){
      why=(move.cards.length===v.hand.length?'这手直接走完，已经不需要为后面留配。':
        bomb(move)?'用配加强了这一手，但之后不能再用它补顺子或连对。':
        move.type==='single'?'单出时只能按级牌算。压制力和其他花色的级牌相同。':
        '这手一次走了 '+move.cards.length+' 张。考虑留配时，先看还有哪一组只差一张。')+costText(step);
    }
    // An unspent heart or one used on the first play can be compared to
    // the original layouts. Later decisions use only surviving cards.
    if(!move||v.hand.length===27){
      for(const p of plans){
        const m=p.groups.find(m=>m.cards.includes(id)&&!shape(m,move)&&m.cards.length>1);
        if(m)return entry(why,'开局「'+p.title+'」里，这张牌可'+role(m,id,l)+'，组成 '+T.line(m,l)+'。');
      }
    }
    const options=G.moves([id,...v.hand.filter(c=>c!==id)],l)
      .filter(m=>m.cards.includes(id)&&!shape(m,move)&&m.cards.length>1);
    const score=m=>(bomb(m)?10:0)+m.cards.length-4*spent(m,l);
    const best=options.sort((a,b)=>score(b)-score(a))[0];
    if(best)return entry(why,(move?'按这步出牌前的手牌':'按开局手牌')+'，也能凑 '+T.line(best,l)+'。'+
      (move&&v.target&&!G.beats(best,v.target,l)?'这组接不住当前这手，需留到以后。':''));
    return entry(why,move?.type==='single'?(v.target?'当时可过牌保留这张级牌。':'当时没有找到能让它成组的其他搭配。'):
      '若有领牌机会，也可把它当作单张级牌打出。');
  }

  G.reviewTopics=(record,rows,structure)=>{
    if(!record?.initial||!Array.isArray(record.actions)||!Array.isArray(rows))return {topics:[],wilds:[]};
    const old=cache.get(rows);
    if(old?.record===record&&old.rev===record.revision&&old.structure===structure&&old.n===record.actions.length)return old.data;
    const game=G.begin(record);
    if(game.pending.length)return {topics:[],wilds:[]};
    const views=new Map(),first=G.view(game,0),study=T.study(record,rows);
    function view(at){
      if(!views.has(at))views.set(at,G.view(G.restore(record,at),0));
      return views.get(at);
    }
    const plays=new Map((structure?.played||[]).map(p=>[p.at,p]));
    const topics=tactical(rows,plays,study,view);
    const wilds=first.hand.filter(c=>G.wild(c,record.level)).map(id=>{
      const at=record.actions.findIndex(a=>a.seat===0&&a.move?.cards.includes(id));
      return wildcard(id,at<0?null:at,at<0?first:view(at),record.actions[at]?.move,
        study.all.find(i=>i.at===at),plays.get(at),study.start.plans);
    }).sort((a,b)=>(a.at??Infinity)-(b.at??Infinity)||a.id-b.id);
    const data={topics,wilds};
    cache.set(rows,{record,rev:record.revision,structure,n:record.actions.length,data});
    return data;
  };
})();
