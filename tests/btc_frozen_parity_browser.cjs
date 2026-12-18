const fs=require('node:fs'),http=require('node:http'),os=require('node:os'),path=require('node:path'),{spawn}=require('node:child_process'),assert=require('node:assert/strict');
const html=Buffer.from(fs.readFileSync(process.argv[2],'utf8')
.replace("location.port!=='8766'","false")
.replace("http://127.0.0.1:8767/compare","/p0-test-compare")
.replace('<head>','<head>'+ '<script>('+function(){
 const native=window.fetch;window.fetch=(url,opts)=>{
  const u=new URL(url,location.href);
  if(u.origin!=='https://www.okx.com')return native(url,opts);
  opts?.signal?.throwIfAborted();
  const p=u.searchParams,inst=p.get('instId');
  if(!['BTC-USDT','BTC-USDT-SWAP'].includes(inst))throw Error('Unexpected instrument');
  if(u.pathname.endsWith('/ticker'))return Promise.resolve(Response.json({code:'0',data:[{last:'90000',ts:String(Date.now())}]}));
  const tick=({'15m':.25,'1H':1,'4H':4})[p.get('bar')]*3600000;
  const end=(Number(p.get('after'))||Math.floor(Date.now()/tick)*tick)-tick;
  const data=Array.from({length:300},(_,i)=>{
   const ts=end-i*tick,c=88000+5500*Math.sin(ts/tick/500)+300*Math.sin(ts/tick/3);
   return [String(ts),c,c+2,c-2,c,1,1,c,'1'];
  });
  window.paperMCSpotRequests=(window.paperMCSpotRequests||[]).concat([[inst,p.get('after')]]);
  return Promise.resolve(Response.json({code:'0',data}));
 };
}.toString()+')()</'+'script>'));const requests=[],posts=[];
let pythonPort;
const server=http.createServer(async(req,res)=>{
 const u=new URL(req.url,'http://127.0.0.1');if(u.pathname==='/'){res.setHeader('Content-Type','text/html; charset=utf-8');res.end(html);return}
 if(u.pathname==='/p0-test-compare'){
  try{const chunks=[];for await(const chunk of req)chunks.push(chunk);
  const backend=await fetch('http://127.0.0.1:'+pythonPort+'/compare',{method:'POST',headers:{'Content-Type':'application/json','Origin':'http://127.0.0.1:8766'},body:Buffer.concat(chunks)});
  res.writeHead(backend.status,{'Content-Type':'application/json'});res.end(await backend.text());return}
  catch(e){res.writeHead(500,{'Content-Type':'application/json'});res.end(JSON.stringify({error:e.message}));return}
 }
 requests.push(u.pathname);if(req.method!=='GET')posts.push(req.url);
 let out={};const bar=u.searchParams.get('bar')||'15m',m=({'5m':5,'15m':15,'30m':30,'1H':60,'2H':120,'4H':240,'1Dutc':1440})[bar]||15;
 const tick=m*60000, end=(u.searchParams.has('after')?Number(u.searchParams.get('after')):Math.floor(Date.now()/tick)*tick)-tick;
 if(/candles/.test(u.pathname))out.candles=Array.from({length:300},(_,i)=>{
  const ts=end-(299-i)*tick,c=62000+800*Math.sin(ts/tick/20)+90*Math.sin(ts/tick/4);
  return {ts,o:c+2,h:c+45,l:c-45,c,v:120+i,closed:true};
 });
 else if(u.pathname==='/api/live-paper')out={active:false,equity:1000,pnl:0,trades:[],events:[]};
 else if(u.pathname==='/api/news')out={sources:3,items:Array.from({length:4},(_,i)=>({url:'https://example.com/'+i,title:'Fixture news '+i,source:'Fixture'})),updated:Date.now()};
 else if(u.pathname==='/api/market')out={ticker:{last:'62000',open24h:'61000',ts:Date.now()},funding:{},oi:{},updated:Date.now()};
 else if(u.pathname==='/api/backtest')out={dailyEquity:Array.from({length:60},(_,i)=>500+i*2+8*Math.sin(i)),tradesLog:[],equityCurve:[],equity:[],netPnl:100,returnPct:10,maxDrawdown:1,wins:0,trades:0};
 res.setHeader('Content-Type','application/json');res.end(JSON.stringify(out));
});
const nap=ms=>new Promise(r=>setTimeout(r,ms));
(async()=>{
 await new Promise(r=>server.listen(0,'127.0.0.1',r));const target='http://127.0.0.1:'+server.address().port+'/';
 const py=spawn('python',['-B','-c','import btc_frozen_parity as p; base=p.compute; p.compute=lambda req: base(req,rate_loader=lambda a,b: []); s=p.ThreadingHTTPServer(("127.0.0.1",0),p.Handler); print(s.server_port,flush=True); s.serve_forever()'],{cwd:path.dirname(process.argv[2]),windowsHide:true,stdio:['ignore','pipe','inherit']});
 pythonPort=Number(await new Promise((ok,no)=>{py.stdout.once('data',d=>ok(String(d).trim()));py.once('error',no);py.once('exit',code=>no(Error("sidecar exited "+code)))}));
 const profile=fs.mkdtempSync(path.join(os.tmpdir(),'desk-nav-chrome-'));
 const child=spawn('C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',['--headless=new','--disable-gpu','--disable-background-networking','--disable-extensions','--mute-audio','--no-first-run','--remote-debugging-port=0','--user-data-dir='+profile,'about:blank'],{windowsHide:true,stdio:'ignore'});
 try{
  const portFile=path.join(profile,'DevToolsActivePort');for(let i=0;i<100&&!fs.existsSync(portFile);i++)await nap(100);
  const dp=fs.readFileSync(portFile,'utf8').split(/\r?\n/)[0];
  const pages=await (await fetch('http://127.0.0.1:'+dp+'/json/list')).json();
  const ws=new WebSocket(pages[0].webSocketDebuggerUrl);await new Promise((ok,no)=>{ws.onopen=ok;ws.onerror=no});
  const calls=new Map(),jsErrors=[];let id=0;
  ws.onmessage=e=>{const j=JSON.parse(e.data);if(j.method==='Runtime.exceptionThrown')jsErrors.push(j.params.exceptionDetails.exception?.description||j.params.exceptionDetails.text);const cb=calls.get(j.id);if(cb){calls.delete(j.id);j.error?cb[1](Error(j.error.message)):cb[0](j.result)}};
  const c=(method,params={})=>new Promise((y,n)=>{calls.set(++id,[y,n]);ws.send(JSON.stringify({id,method,params}))});
  const ev=async expression=>{const r=await c('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true});if(r.exceptionDetails)throw Error(r.exceptionDetails.exception?.description||r.exceptionDetails.text);return r.result.value};
  const wait=async (condition,name)=>{for(let i=0;i<330;i++){if(await ev(condition))return;await nap(90)}throw Error(name+' '+JSON.stringify({page:await ev('document.querySelector(".views.active")?.id'),errors:jsErrors}))};
  const results=[];
  const check=async (name,expr)=>{await wait(expr,name);results.push(name); console.log(name)};
  const click=async selector=>ev('document.querySelector('+JSON.stringify(selector)+').click()');
  const active=id=>'document.querySelector(".views.active")?.id==="'+id+'"';
  await c('Runtime.enable');await c('Page.enable');await c('Network.enable');
  await c('Network.setBlockedURLs',{urls:['https://*','http://www.*']});



 await c('Page.navigate',{url:target+'#strategy/builder'});
 await check('打开构建器','!!document.querySelector("#sbCopy")&&'+active('view-builder'));
 await click('#sbTemplate');await ev("sbChooser.querySelector('select').value='rsi'");await click('#sbChooser button');
 if(await ev("!!sbChooser.querySelector('[data-switch]')"))await click('#sbChooser [data-switch]');
 await click('#sbHandoff');await click('#desk18BtRun');
 await check('构建器独有规则正常回测，不降级为内置规则','desk18BtStatus.textContent.includes("完成")&&deskP0Compare.disabled&&deskP0Status.textContent.includes("仅支持复制内置策略")');
 await ev("location.hash='#strategy/builder'");
 await click('#sbCopy');await ev("sbChooser.querySelector('select').value='builtin:ema_cross'");await click('#sbChooser button');
 if(await ev("!!sbChooser.querySelector('[data-switch]')"))await click('#sbChooser [data-switch]');
 await click('#sbSave');await click('#sbHandoff');await click('#desk18BtRun');
 await check('复制内置策略的冻结快照可以对照','desk18BtStatus.textContent.includes("完成")&&!deskP0Compare.disabled');
 const before=await ev('desk18BtResult.textContent'),draft=await ev('localStorage.getItem("btc.strategyBuilder.v1")');
 await click('#deskP0Compare');
 await check('同一冻结行情跑真实 JS 和 Python','deskP0Status.textContent.startsWith("对照完成")');
 assert(await ev('deskP0Result.textContent.includes("同行")||deskP0Result.textContent.includes("Python 历史")'));
 assert.equal(await ev('desk18BtResult.textContent'),before);
 assert.equal(await ev('localStorage.getItem("btc.strategyBuilder.v1")'),draft);
 results.push('对照保留原冻结结果和构建器草稿');
 const stored=async()=>await ev('(async()=>{const k=Object.keys(localStorage).find(x=>x.startsWith("btc.p0.parity.history."));if(!k)return [];const ids=JSON.parse(localStorage[k]);const db=await new Promise((ok,bad)=>{const r=indexedDB.open("btc.desk18.research-history",1);r.onsuccess=()=>ok(r.result);r.onerror=()=>bad(r.error)});try{return await Promise.all(ids.map(i=>new Promise((ok,bad)=>{const req=db.transaction("cases").objectStore("cases").get(i);req.onsuccess=()=>ok(req.result.proof);req.onerror=()=>bad(req.error)})))}finally{db.close()}})()');
 const first=(await stored())[0];assert(first.rows.length>0);
 assert.equal(first.cost.priority,'stop');assert.equal(first.funding,'excluded');assert.equal(first.fundingRates.length,0);
 for(const r of first.rows)for(const x of [r.js,r.py].filter(Boolean)){
  assert.equal(x.data_cutoff,x.sourceBarOpen+first.period);assert.equal(x.available_at,x.fill_at);assert.equal(x.order_at,x.fill_at);
 }
 assert.equal(first.dataHash.length,64);assert.equal(first.strategyHash.length,64);assert.equal(first.jsCodeHash.length,64);results.push('逐笔证据保存实际可用时间及行情、规则、代码指纹');
 await ev("deskP0Funding.value='okx'");await click('#deskP0Compare');
 await check('资金费缺失拒绝计算且保留失败记录','deskP0Status.textContent.includes("已保留失败记录")&&deskP0Status.textContent.includes("资金费")');
 const both=await stored();assert.equal(both.length,2);assert.equal(both[0].id,first.id);assert.equal(both[1].status,'失败');
 await ev("globalThis.parUnit=deskFrozenParity.difference([{key:'10@1',entry:100}], [{key:'10@1',entry:101}])");
 assert.deepEqual(await ev('parUnit[0].fields'),['entry']);results.push('逐笔差异不被净收益汇总掩盖');
 await click('button#deskP0Compare');await check('失败后的再次运行保留旧记录','deskP0Status.textContent.includes("已保留失败记录")&&!deskP0Compare.disabled');
 await c('Page.reload');
 await check('刷新恢复冻结结果和可追溯的对照记录','document.querySelector("#deskP0Status")?.textContent.startsWith("已恢复")&&document.querySelector("#desk18BtStatus")?.textContent.startsWith("已恢复")');
 assert.equal((await stored()).length,3);
 assert.equal(await ev('desk18BtResult.textContent'),before);
 assert.deepEqual(posts,[]);assert.deepEqual(jsErrors,[]);results.push('没有任何账户写请求或浏览器异常');
 console.log(JSON.stringify({passed:results.length,results}));ws.close();

 }finally {py.kill();child.kill();server.closeAllConnections();server.close()}
})().catch(e=>{console.error(e);process.exitCode=1});

