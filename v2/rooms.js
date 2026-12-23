'use strict';
const fs=require('node:fs'),path=require('node:path');
const {randomInt,createHash}=require('node:crypto');
for(const script of ['cards','table','drill','player','coach','share'])require('../'+script+'.js');
const {Game}=require('./game');
const G=globalThis.GD, seats=[0,1,2,3];
const aiName=['小鹿','阿橘','团子','小福'];
const playerName=s=>Array.from(String(s||'').trim().replace(/[\x00-\x1f\x7f]/g,'')).slice(0,10).join('')||'牌友';
const online=p=>Date.now()-p.seen<18000;
const assert=(ok,why)=>{if(!ok)throw Error(why)};
function setup({dir,model,pace=900,archive}){
  const rooms=new Map(),players=new Map();
  const mailbox=id=>path.join(dir,createHash('sha256').update(id).digest('hex'));
  function pending(id){
    const folder=mailbox(id);
    if(!fs.existsSync(folder))return [];
    return fs.readdirSync(folder).filter(n=>n.endsWith('.json')).slice(0,12)
      .map(n=>JSON.parse(fs.readFileSync(path.join(folder,n),'utf8')));
  }
  function ack(id,ids){
    assert(Array.isArray(ids)&&ids.length<=12,'无效确认');
    for(const rid of ids)if(typeof rid==='string'&&/^[a-z0-9-]{6,48}$/.test(rid)){
      fs.rmSync(path.join(mailbox(id),rid+'.json'),{force:true});
    }
  }
  function save(r){
    // The shared computer can stay out of the game. Store one perspective
    // before handing out browser-specific receipts, even if everyone left.
    const desktop=[...r.members.values()].find(m=>m.local);
    const primary=desktop||r.members.get(r.host);
    for(const [id,m] of r.members){
      const record=r.game.recordFor(m.seat,m.marked);
      const roster=seats.map(i=>person(r,(i+m.seat)%4).name);
      const packet={record,roster,code:r.code};
      m.packet=packet;
      if(archive&&m===primary){
        const copy=desktop?record:{...record,marks:[]};
        try{archive.save({...packet,record:copy,observer:!desktop})}
        catch{r.archiveError=true}
      }
      try{
        const dir=mailbox(id),dest=path.join(dir,record.id+'.json');
        fs.mkdirSync(dir,{recursive:true,mode:0o700});
        fs.writeFileSync(dest+'.tmp',JSON.stringify(packet),{mode:0o600});
        fs.renameSync(dest+'.tmp',dest);
      }catch{r.writeError=true}
    }
  }
  const member=(r,s)=>Array.from(r.members.values()).find(m=>m.seat===s);
  function person(r,s){
    const m=member(r,s);
    return m?{name:m.name,online:online(m),auto:m.auto,bot:false,ready:m.ready,owner:r.members.get(r.host)===m}:
      {name:aiName[s]+' · AI',bot:true,online:true,auto:true};
  }
  function snapshot(id){
    const r=players.get(id);
    if(!r)return null;
    const m=r.members.get(id);
    m.seen=Date.now();
    return {me:m.seat,owner:r.host===id,code:r.code,version:r.version,phase:r.phase,level:r.level,
      strength:r.strength,speed:r.speed,game:r.game?.g.record.id||null,people:seats.map(s=>person(r,s)),fallback:r.fallback,
      marked:m.marked,view:r.game?.view(m.seat)||null,packet:m.packet||null,writeError:!!r.writeError,archiveError:!!r.archiveError};
  }
  function advance(r,s,move,actor){
    r.game.play(s,move,actor);
    r.version++;
    if(r.game.g.result){
      r.phase='ended';
      for(const m of r.members.values()){m.auto=false;m.ready=false}
      save(r);
    }
  }
  function schedule(r){
    if(r.phase!=='playing'||r.busy||!rooms.has(r.code))return;
    const game=r.game,g=game.g,turn=g.turn,m=member(r,turn);
    if(m&&!m.auto)return;
    r.busy=true;
    const stamp=r.version;
    const valid=()=>rooms.get(r.code)===r&&r.phase==='playing'&&r.game===game&&stamp===r.version&&(!m||m.auto);
    r.timer=setTimeout(async()=>{
      try{
        if(!valid())return;
        let actor=r.strength,move;
        const v=G.view(g);
        if(actor==='danks'){
          try{
            const result=await model.request('choose',{...v,legal:G.moves(v.hand,v.level,v.target)});
            if(!valid())return;
            assert(Object.hasOwn(result,'move')&&G.legal(g,result.move),'无效模型出牌');
            move=result.move;
          }catch{actor='standard';r.fallback=true}
        }
        if(!valid())return;
        if(actor!=='danks')move=G.choose(v,actor);
        advance(r,turn,move,m?'auto-'+actor:actor);
      }catch(err){
        if(valid()){
          const move=G.moves(g.hands[turn],g.level,g.target)[0]||null;
          advance(r,turn,move,m?'auto-basic':'basic');r.fallback=true;
        }
      }finally{r.busy=false;schedule(r)}
    },r.speed);
  }
  function begin(r){
    assert([...r.members.values()].every(online),'请等牌友重新连接，或先移除离线座位');
    const humans=Array.from(r.members.values(),m=>m.seat);
    const game=new Game({level:r.level,humans,strength:r.strength,previous:r.game||null});
    r.game=game;r.level=game.g.level;r.phase='playing';r.fallback=false;r.writeError=false;r.archiveError=false;
    for(const m of r.members.values()){m.auto=false;m.ready=false;m.marked=[];m.packet=null}
    r.version++;
  }
  function drop(r,id){
    players.delete(id);r.members.delete(id);r.version++;
    if(!r.members.size){clearTimeout(r.timer);rooms.delete(r.code)}
    else if(r.host===id)r.host=r.members.keys().next().value;
  }
  function action(id,type,d={},local=false){
    let r=players.get(id);
    if(type==='create'||type==='join'){
      assert(!r,'请先离开当前房间');
      if(type==='create'){
        assert(rooms.size<32,'房间已满，请稍后再试');
        let code;
        do{code=String(randomInt(100000,1000000))}while(rooms.has(code));
        const strength=d.strength||'standard',level=d.level??2;
        assert(['basic','standard','advanced','danks'].includes(strength)&&
               (strength!=='danks'||model.enabled),'请选择可用的 AI');
        assert(Number.isInteger(level)&&level>=2&&level<=14,'级牌无效');
        r={code,host:id,members:new Map(),phase:'waiting',level,strength,
           speed:[250,900,1600].includes(d.speed)?d.speed:pace,version:0};
        rooms.set(code,r);
      }else{
        r=rooms.get(d.code);
        assert(r&&r.phase==='waiting','房间不存在或已开局');
        assert(r.members.size<4,'本桌已满');
      }
      // The second player sits across from the first unless they choose otherwise.
      const seat=r.members.size===1?(r.members.values().next().value.seat+2)%4:[0,2,1,3].find(s=>!member(r,s));
      r.members.set(id,{seat,local,name:playerName(d.name),auto:false,ready:false,marked:[],seen:Date.now()});
      players.set(id,r);r.version++;
    }else{
      assert(r,'已离开房间，请返回大厅');
      const m=r.members.get(id);
      m.seen=Date.now();
      assert(d.code===r.code,'这是另一间房，请刷新');
      if(type==='leave'){
        assert(r.phase!=='playing','对局中请先托管，可暂时返回大厅');
        drop(r,id);return null;
      }
      if(type==='seat'){
        assert(r.phase==='waiting'&&seats.includes(d.seat)&&!member(r,d.seat),'该座位已有人');
        m.seat=d.seat;r.version++;
      }else if(type==='remove'){
        assert(r.host===id&&r.phase!=='playing','当前无法移除');
        const pair=[...r.members].find(([,p])=>p.seat===d.seat);
        assert(pair&&!online(pair[1])&&pair[0]!==id,'仅能移除已离线的牌友');
        drop(r,pair[0]);
      }else if(type==='start'){
        assert(r.host===id&&r.phase==='waiting'&&d.version===r.version,'房间已更新，请确认座位');
        begin(r);
      }else if(type==='next'){
        assert(r.phase==='ended'&&d.game===r.game.g.record.id,'请先完成当前这一副');
        m.ready=true;r.version++;
        if(Array.from(r.members.values()).every(p=>p.ready))begin(r);
      }else{
        assert(r.phase==='playing'&&d.game===r.game.g.record.id,'本副已结束或已更新');
        const g=r.game.g;
        if(type==='auto'){
          assert(typeof d.on==='boolean','托管设置错误');
          m.auto=d.on;r.version++;
        }else if(type==='mark'){
          assert(d.at===g.history.length&&g.turn===m.seat&&!m.auto,'只能标记当前自己的决策');
          m.marked=m.marked.includes(d.at)?m.marked.filter(v=>v!==d.at):[...m.marked,d.at];
          r.version++;
        }else if(type==='play'){
          assert(!m.auto&&d.at===g.history.length,'牌局已更新，请重新确认');
          advance(r,m.seat,d.move,'human');
        }else throw Error('无效操作');
      }
    }
    schedule(r);
    return snapshot(id);
  }
  const tick=setInterval(()=>{
    for(const r of rooms.values()){
      const members=Array.from(r.members.values());
      if(members.every(m=>Date.now()-m.seen>3*3600000)){
        for(const id of r.members.keys())drop(r,id);
        continue;
      }
      if(r.phase!=='playing')continue;
      for(const m of members)if(!m.auto&&Date.now()-m.seen>45000){
        m.auto=true;r.version++;
      }
      schedule(r);
    }
  },2000);
  tick.unref();
  function waitingRoom(){
    const waiting=[...rooms.values()].filter(r=>r.phase==='waiting'&&r.members.size<4);
    if(waiting.length!==1)return null;
    const r=waiting[0];return {code:r.code,count:r.members.size};
  }
  return {snapshot,action,pending,ack,waitingRoom,close(){clearInterval(tick);for(const r of rooms.values())clearTimeout(r.timer);rooms.clear();players.clear()}};
}
module.exports={setup};
