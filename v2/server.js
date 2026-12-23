'use strict';
const http=require('node:http'),os=require('node:os'),fs=require('node:fs'),path=require('node:path');
const {randomBytes}=require('node:crypto');
const QRCode=require('./qr'),correction=require('./qr/QRErrorCorrectLevel');
const {setup}=require('./rooms'),{startModel}=require('./ai');
const {openArchive}=require('./archive');
const {openDeepStore}=require('./deep-store');
const {desktopReview,nativePipe}=require('./native-review');
const {reviewService}=require('./deepseek');
const web=['style.css','icon.svg','cards.js','table.js','drill.js','player.js','coach.js','compare.js',
  'share.js','report.js','provider.js','art.js','app.js'];
const extra=['tempo.js','strategy.js','routes.js','lesson.js','opening-plans.js','decision-lessons.js','public-clues.js','tutorial.js','structure.js','topics.js','counter.js','profile.js','abilities.js','ability-view.js','abilities.css','lobby.css','client.js','lobby.js','board.css','board.js'];
const mime={'.html':'text/html','.js':'text/javascript','.css':'text/css','.svg':'image/svg+xml'};
const addresses=()=>Object.entries(os.networkInterfaces()).flatMap(([name,items])=>items.filter(
  a=>!a.internal&&a.family==='IPv4'&&/^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(a.address)
).map(a=>({name,address:a.address}))).sort((a,b)=>Number(b.name==='en0')-Number(a.name==='en0'));
function qr(text){
  const q=new QRCode(-1,correction.M);
  q.addData(text);q.make();
  return q.modules.map(row=>row.map(v=>v?'1':'0').join(''));
}
function files(){
  const assets=new Map();
  const put=(name,file,transform=x=>x)=>assets.set(name,{
    data:transform(fs.readFileSync(path.resolve(__dirname,file))),
    type:mime[path.extname(file)]+'; charset=utf-8'});
  for(const name of web)put('/'+name,'../'+name);
  for(const name of extra)put('/'+name,name);
  put('/online','index.html');
  put('/solo','../index.html',data=>data.toString().replace('<script src="app.js">',
    '<script src="tempo.js"></script><script src="strategy.js"></script><script src="routes.js"></script><script src="lesson.js"></script><script src="opening-plans.js"></script><script src="decision-lessons.js"></script><script src="public-clues.js"></script><script src="tutorial.js"></script><script src="structure.js"></script><script src="topics.js"></script><script src="counter.js"></script><script src="profile.js"></script><script src="abilities.js"></script><script src="ability-view.js"></script><script src="client.js"></script><script src="app.js">').replace('</head>','<link rel="stylesheet" href="abilities.css"></head>').replace('本地牌桌','2.4.0'));
  const solo=assets.get('/solo');
  assets.set('desktop',{...solo,data:solo.data.replace('<head>','<head><meta name="desktop" content="2.4.0">')});
  return assets;
}
function listen(server,port,address){
  return new Promise((resolve,reject)=>{
    const failed=e=>reject(e);
    server.once('error',failed);
    server.listen(port,address,()=>{server.off('error',failed);resolve(server.address().port)});
  });
}
const deskRead=['status','records','reviews','notes'],deskWrite=['ask','note','record','remove'];
async function payload(req,limit){
  let size=0,chunks=[];
  for await(const chunk of req){
    size+=chunk.length;
    if(size>limit)throw Error('请求过大');
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}
async function launch({port=18768,profile=os.homedir(),
    dir=path.join(profile,'Library','Application Support','GuandanStudyClubLAN','inbox'),
    archive=openArchive(path.join(profile,'Library','Application Support','GuandanStudyClub','records')),
    model=startModel(profile),pace=900,interfaces=addresses,openai=null,deepseek=reviewService()}={}){
  const deep=openDeepStore(path.join(profile,'Library','Application Support','GuandanStudyClub','records'));
  const assets=files(),rooms=setup({dir,model,pace,archive});
  let shared=null,changing=false,closed=false;
  const qrCache=new Map();
  function invite(code){
    if(!shared)return null;
    const link='http://'+shared.address+':'+shared.port+'/#join='+shared.key+(code?'.'+code:'');
    if(!qrCache.has(link)){
      if(qrCache.size>64)qrCache.clear();
      qrCache.set(link,qr(link));
    }
    return {address:shared.address,link,qr:qrCache.get(link)};
  }
  function endSharing(){
    if(shared){const old=shared;shared=null;old.server.close();old.server.closeAllConnections()}
    qrCache.clear();
  }
  async function change(address){
    if(changing)throw Error('正在切换共享状态');
    if(!address){endSharing();return}
    if(!interfaces().some(item=>item.address===address))throw Error('请连接局域网并重试');
    if(shared)throw Error('请先关闭现有共享');
    changing=true;
    const server=makeServer(false);
    try{
      // Injected test adapters may use a second loopback socket.
      const exposedPort=await listen(server,address==='127.0.0.1'?0:port,address);
      if(closed){server.close();return}
      shared={server,address,port:exposedPort,key:randomBytes(20).toString('base64url')};
    }catch{throw Error('无法开启共享，请检查网络和本机端口')}
    finally{changing=false}
  }
  function makeServer(host){
    return http.createServer({requestTimeout:12000,headersTimeout:10000},async(req,res)=>{
      const origin='http://'+req.socket.localAddress+':'+req.socket.localPort;
      const json=(obj,status=200)=>{
        res.writeHead(status,{'Content-Type':'application/json; charset=utf-8'});
        res.end(JSON.stringify(obj));
      };
      res.setHeader('Cache-Control','no-store');
      res.setHeader('Referrer-Policy','no-referrer');
      res.setHeader('X-Content-Type-Options','nosniff');
      res.setHeader('Content-Security-Policy',"default-src 'self'; "+(host?"connect-src 'self' https: http://localhost:* http://127.0.0.1:*; ":'')+"style-src 'self' 'unsafe-inline'; img-src 'self' data:; frame-ancestors 'none'; object-src 'none'; base-uri 'none'; form-action 'self'");
      if('http://'+req.headers.host!==origin||(req.headers.origin&&req.headers.origin!==origin))return json({},403);
      const route=req.url.split('?')[0];
      // Only the dedicated loopback listener has the desktop profile.
      // Neither IP headers nor a client-supplied role can enable these routes.
      const asset=route==='/'?(host?'desktop':'/online'):route==='/solo'&&host?'desktop':route;
      if(req.method==='GET'&&assets.has(asset)){
        const file=assets.get(asset);res.writeHead(200,{'Content-Type':file.type});return res.end(file.data);
      }
      if(host&&route.startsWith('/api/')&&route!=='/api/v2'){
        const op=route.slice(5);
        if(op==='deep-reviews'||op==='deepseek'||(openai&&op==='openai')){
          if(op==='deep-reviews'&&req.method==='GET'){
            try{return json(deep.list())}
            catch{return json({error:'未能读取本机讲评'},503)}
          }
          if(req.method!=='POST'||req.headers.origin!==origin||req.headers['content-type']!=='application/json'||
             !req.headers['x-table-session'])return json({},403);
          try{
            const status=await model.desktop('status','GET');
            if(status.status!==200||status.data.session!==req.headers['x-table-session'])return json({},403);
            const data=JSON.parse(await payload(req,op==='deep-reviews'?2000000:160000));
            if(op==='deepseek')return json(await deepseek(data,req.headers.authorization));
            if(op==='openai')return json(await openai(data));
            deep.save(data);
            return json({ok:true});
          }catch(e){
            if(op==='openai'||op==='deepseek')return json({error:'本机 API 服务暂不可用。'},503);
            // Only fixed validation messages may reach the browser.
            const message=e.message;
            return json({error:/^[\u4e00-\u9fff，]{4,48}$/.test(message)?message:'本机无法写入讲评，请检查牌谱和存储空间'},409);
          }
        }
        const write=req.method==='POST'&&deskWrite.includes(op);
        if(!write&&!(req.method==='GET'&&deskRead.includes(op)))return json({},404);
        if(write&&(req.headers.origin!==origin||req.headers['content-type']!=='application/json'))return json({},403);
        try{
          const content=write?await payload(req,2000000):undefined;
          const reply=await model.desktop(op,req.method,req.headers['x-table-session'],content);
          if(op==='status'&&reply.status===200&&openai)return json({...reply.data,apiReview:true});
          return json(reply.data,reply.status);
        }catch{return json({error:'电脑服务暂不可用'},503)}
      }
      if(req.method!=='POST'||route!=='/api/v2')return json({},404);
      const id=req.headers['x-player'];
      if(req.headers.origin!==origin||req.headers['content-type']!=='application/json'||
         !/^[0-9a-f]{48}$/.test(id||''))return json({},403);
      if(!host&&(!shared||req.headers['x-invite']!==shared.key))
        return json({error:'邀请已失效，请重新扫描主机二维码'},403);
      try{
        const {type,data={}}=JSON.parse(await payload(req,700000));
        if(!data||typeof data!=='object')throw Error('参数有误');
        if(type==='legacy'){
          if(!host)return json({},403);
          const saved=archive.save({record:data.record,roster:data.roster,code:data.code||'',observer:false});
          return json({ok:!!saved});
        }
        if(type==='sharing'){
          if(!host)return json({},403);
          await change(data.address);
        }
        if(type==='status'||type==='sharing'){
          await model.ready;
          const room=rooms.snapshot(id);
          const waiting=host&&shared&&!room?rooms.waitingRoom():null;
          return json({host,model:model.enabled,room,waiting,archived:host?archive.count():undefined,interfaces:host?interfaces():[],
            invite:host?invite(room?.phase==='waiting'?room.code:waiting?.code):null,pending:rooms.pending(id)});
        }
        if(type==='state')return json({room:rooms.snapshot(id)});
        if(type==='ack'){rooms.ack(id,data.ids);return json({ok:true})}
        if(type==='choose'||type==='policy')return json(await model.request(type,data));
        return json({room:rooms.action(id,type,data,host)});
      }catch(err){
        const msg=err.message||'';
        if(!res.headersSent)json({error:/^[\u4e00-\u9fff]/.test(msg)?msg:'操作未完成，请重试'},400);
      }
    });
  }
  const local=makeServer(true);
  try{port=await listen(local,port,'127.0.0.1')}
  catch(e){model.stop();rooms.close();throw e}
  return {url:'http://127.0.0.1:'+port+'/',close(){
    closed=true;endSharing();local.close();local.closeAllConnections();rooms.close();model.stop();
  }};
}
if(require.main===module){
  const openai=process.argv.includes('--app')&&process.env.GD_NATIVE_KEYS==='1'?desktopReview(nativePipe()):null;
  launch({port:Number(process.env.GD_PORT??18768),openai}).then(app=>{
    console.log(app.url);
    process.once('SIGINT',app.close);process.once('SIGTERM',app.close);
    if(process.argv.includes('--app')){
      process.stdin.resume();process.stdin.once('end',app.close);
    }
  }).catch(e=>{console.error('联机版未能启动',e.message);process.exitCode=1});
}
module.exports={launch,qr};
