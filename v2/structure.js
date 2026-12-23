// Actual groups are the physical cards played by seat 0 in this view.
// They need not match the groups the player intended to keep at the start.
(() => {
  'use strict';
  const G=globalThis.GD, cache=new WeakMap();

  function reviewStructure(record) {
    const {hands,level,pending}=G.begin(record);
    let left=hands[0];
    if(pending.length)return {played:[],remaining:[],left,start:null,end:null,extra:null};

    const turns=[];
    record.actions.forEach(({seat,move,actor},at)=>{
      if(seat===0&&move)turns.push({at,move,auto:!!actor?.startsWith('auto-')});
    });
    // A replay can be cut short or replaced in place. Include the actual
    // moves and exchange result, but ignore notes and other UI changes.
    const key=JSON.stringify([level,left,turns]);
    const old=cache.get(record);
    if(old?.key===key)return old.result;

    let plan=G.partition(left,level);
    const start=plan?.length??null, played=[];
    for(const turn of turns) {
      const ids=turn.move.cards;
      const rest=left.filter(c=>!ids.includes(c));
      if(!ids.length||left.length-rest.length!==ids.length)
        throw new RangeError('第 '+(turn.at+1)+' 步出牌与手牌不符');
      const before=plan?.length??null;
      // Removing a complete group of a proven minimum leaves another
      // minimum. Match exact IDs, even with two copies of the same card.
      const index=plan?.findIndex(m=>m.cards.length===ids.length&&m.cards.every(c=>ids.includes(c)))??-1;
      plan=!rest.length?[]:index<0?G.partition(rest,level):plan.filter((_,i)=>i!==index);
      const after=plan?.length??null;
      // If the solver hit its search limit, keep both adjacent costs unknown.
      const cost=before==null||after==null?null:1+after-before;
      played.push({...turn,before,after,cost});
      left=rest;
    }
    const end=plan?.length??null;
    const extra=start==null||end==null?null:played.length+end-start;
    const result={played,remaining:plan??[],left,start,end,extra};
    cache.set(record,{key,result});
    return result;
  }
  G.reviewStructure=reviewStructure;
})();
