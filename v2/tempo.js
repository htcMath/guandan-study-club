// Only a player's public pre-action view is needed. No inference from passes.
(() => {
  'use strict';
  const G=globalThis.GD;
  const validSeat=s=>Number.isInteger(s)&&s>=0&&s<4;
  const validMove=m=>Array.isArray(m?.cards)&&m.cards.length>0&&m.cards.length<=10;

  // Compare with the first pass since this player's last non-pass. Count
  // only cards played *after* that decision, even across several tricks.
  function reduction(history,seat,owner,counts,name){
    let spent=0,at=-1,change=0;
    for(let i=history.length-1;i>=0;i--){
      const a=history[i];
      if(!validSeat(a?.seat)||!(a.move===null||validMove(a.move)))return '';
      if(a.seat===seat){
        if(a.move)break;
        at=i;
        change=spent;
      }else if(a.seat===owner&&a.move)spent+=a.move.cards.length;
    }
    const now=counts[owner],before=now+change;
    if(at<0||before>27||change<4)return '';
    return '从第 '+(at+1)+' 步过牌至今，你的 '+counts[seat]+' 张牌没变，'+name(owner)+
      '从 '+before+' 张减到 '+now+' 张，少了 '+change+' 张。';
  }

  G.tempoFacts=function tempoFacts(view){
    const {seat,owner,target,counts,history,finish}=view||{};
    if(!validSeat(seat)||!validSeat(owner)||seat===owner||!validMove(target)||
       !Array.isArray(history)||!Array.isArray(counts)||counts.length!==4||
       !Array.from(counts).every(n=>Number.isInteger(n)&&n>=0&&n<=27)||!counts[seat]||
       !Array.isArray(finish)||finish.length>2||!Array.from(finish).every(validSeat)||
       (finish.length===2&&finish[0]%2===finish[1]%2)||
       counts.some((n,s)=>(n===0)!==finish.includes(s)))return [];

    // A new winning play resets the response order. Validate the public tail
    // before assuming this is our turn. The owner may already have gone out.
    const order=[1,2,3].map(d=>(owner+d)%4).filter(s=>counts[s]>0);
    const i=order.indexOf(seat),from=history.length-i-1;
    const last=history[from],m=last?.move;
    if(last?.seat!==owner||!validMove(m)||m.type!==target.type||m.rank!==target.rank||
       m.cards.length!==target.cards.length||m.cards.some((id,k)=>id!==target.cards[k]))return [];
    for(let j=0;j<i;j++){
      const pass=history[from+1+j];
      if(pass?.seat!==order[j]||pass.move!==null||pass.trick!==last.trick)return [];
    }
    const name=s=>['你','下家','搭档','上家'][(s-seat+4)%4];
    const waiting=order.slice(i+1);
    const lead=counts[owner]?'由'+name(owner)+'领出下一圈（余 '+counts[owner]+' 张）':
      name(owner)+'已出完，由'+name((owner+2)%4)+'接风领出';
    const prefix=waiting.length?'本圈尚未结束，还要等'+waiting.map(name).join('、')+
      (waiting.length>1?'依次表态。若都过牌，':'表态。若也过牌，'):'本圈立即结束，';
    const facts=['你若过牌，'+prefix+lead+'。'];
    const change=reduction(history,seat,owner,counts,name);
    if(change)facts.push(change);
    return facts;
  };
})();
