// A counter uses only the public action prefix and this seat's current hand.
// A card played as another rank still counts under its printed face.
(() => {
  'use strict';
  const G=globalThis.GD;
  const names=['外面剩余','下家已出','对家已出','上家已出'];
  const seats=['本人','下家','对家','上家'];
  const faces=['♠','♥','♣','♦'];
  const label=r=>r===0?'配':G.face(r);
  const matches=(card,r,l)=>r===0?G.wild(card,l):G.rank(card)===r;
  const relation=(seat,me)=>(seat-me+4)%4;
  function counterData({level,hand,history}){
    if(!Array.isArray(history)||!Array.isArray(hand))return null;
    const rs=[16,15,level,0,...Array.from({length:13},(_,i)=>14-i).filter(r=>r!==level)];
    const left=Array(17).fill(0),played=Array.from({length:4},()=>Array(17).fill(0));
    const gone=new Set(hand),unknown=[];
    function add(row,id){
      row[G.rank(id)]++;
      if(G.wild(id,level))row[0]++;
    }
    let recent=null;
    for(const a of history){
      if(!a.move)continue;
      for(const c of a.move.cards){
        gone.add(c);
        add(played[a.seat],c);
      }
      recent=a;
    }
    for(let c=0;c<108;c++)if(!gone.has(c)){
      unknown.push(c);
      add(left,c);
    }
    return {left,rs,played,recent,unknown};
  }
  function counterGrid(view,advanced){
    const data=counterData(view);
    if(!data)return '';
    const {seat=0,level}=view;
    const {left,rs,played,recent}=data;
    const row=d=>{
      const s=(seat+d)%4,counts=d?played[s]:left;
      const fresh=recent&&(d?recent.seat===s:recent.seat!==seat);
      return `<tr data-relative="${d}"><th scope="row">${names[d].slice(0,2)}<span>${names[d].slice(2)}</span></th>${rs.map(r=>{
        const changed=fresh&&recent.move.cards.some(c=>matches(c,r,level));
        const n=counts[r],title=names[d]+' · '+(r===0?'逢人配':r===level?'级牌 '+G.face(r)+'（含配）':label(r))+' '+n+' 张';
        return `<td><button type="button" data-action="counter-cell-${d}-${r}" aria-label="${title}" title="${title}，点击看花色和出牌记录" class="count-cell${n?'':' count-zero'}${changed?' count-changed':''}">${n}</button></td>`;
      }).join('')}</tr>`;
    };
    const heads=rs.map(r=>`<th scope="col" title="${r===0?'红桃级牌':label(r)}">${r===16?'大':r===15?'小':label(r)}</th>`).join('');
    return `<table class="count-grid" aria-label="${advanced?'高级':'简单'}记牌器"><thead><tr><th scope="col">${advanced?'高级':'简单'}</th>${heads}</tr></thead>
      <tbody>${row(0)}${advanced?[3,2,1].map(row).join(''):''}</tbody></table>`;
  }

  function counterDetails(view,d,r){
    const {level,seat=0,history}=view;
    const data=counterData(view);
    if(!data||![0,1,2,3].includes(d)||!data.rs.includes(r))return null;
    const match=id=>matches(id,r,level),s=(seat+d)%4;
    const records=history.map((a,i)=>({...a,i})).filter(a=>
      (!d||a.seat===s)&&a.move?.cards.some(match));
    const ids=d?records.flatMap(a=>a.move.cards.filter(match)):data.unknown.filter(match);
    const token=(c,as,hot)=>{
      const suit=G.suit(c),piece=(faces[suit]||'')+G.face(G.rank(c));
      return `<span class="ct-card${suit===1||suit===3||G.rank(c)===16?' ct-red':''}${hot?' ct-hit':''}">${piece}${as?'→'+as:''}</span>`;
    };
    const line=({seat:p,move:m,i})=>{
      const pieces=m.cards.map((id,j)=>{
        const as=G.wild(id,level)&&(m.as[j]!==level||m.type==='flush'&&m.suit!==1)?
          (m.type==='flush'?faces[m.suit]:'')+G.face(m.as[j]):'';
        return token(id,as,match(id));
      }).join('');
      return `<li><div>第 ${i+1} 步　${seats[relation(p,seat)]}　${G.describe(m)}</div>${pieces}</li>`;
    };
    const name=r===0?'逢人配 ♥'+G.face(level):r===level?'级牌 '+G.face(level):label(r);
    const pieces=ids.sort((a,b)=>G.suit(a)-G.suit(b)).map(id=>token(id)).join('');
    const title=names[d]+' · '+name+' '+ids.length+' 张';
    const html=`<section class="ct-details"><div>${pieces||'该项为 0 张'}</div>
      <p>${d?'按打出的实体牌统计。':'仅显示三家合计，无法据此确定归属。'}级牌包含红桃，配另列。</p>
      <b>${d?seats[d]:'四家'}出牌记录</b>
      <ol>${records.map(line).join('')||'<li>截至当前步骤还没打出过。</li>'}</ol></section>`;
    return {title,html};
  }
  Object.assign(G,{counterData,counterGrid,counterDetails,counterMatches:matches});
})();
