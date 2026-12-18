const fs=require('node:fs'),http=require('node:http'),os=require('node:os'),path=require('node:path'),{spawn}=require('node:child_process'),assert=require('node:assert/strict');
const html=Buffer.from(fs.readFileSync(process.argv[2],'utf8').replace('<head>','<head>'+ '<script>('+function(){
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
const server=http.createServer((req,res)=>{
 const u=new URL(req.url,'http://127.0.0.1');if(u.pathname==='/'){res.setHeader('Content-Type','text/html; charset=utf-8');res.end(html);return}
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
  await check('构建器开放同源双视图',active('view-builder')+' && !!sbGraphView');
  await click('#sbTemplate');await ev("sbChooser.querySelector('select').value='example'");await click('#sbChooser button');
  if(await ev("!!sbChooser.querySelector('[data-switch]')"))await click('#sbChooser [data-switch]');
  await check('包含嵌套 OR 示例','sbRules.innerText.includes("任一满足")');
  const before=await ev('localStorage.getItem("btc.strategyBuilder.v1")');
  await click('#sbGraphView');await check('节点画布显示原样嵌套','!sbGraph.hidden && sbGraph.innerText.includes("OR") && sbGraph.innerText.includes("RSI")');
  assert.equal(await ev('localStorage.getItem("btc.strategyBuilder.v1")'),before);
  await ev('(()=>{const pick=[...sbGraph.querySelectorAll(\'[aria-label="节点分组运算"]\')].find(x=>x.value==="or");pick.value="and";pick.dispatchEvent(new Event("change"));})()');
  await click('#sbFormView');await check('画布改 OR 为 AND 后表单同步','!sbRules.hidden && ![...sbRules.querySelectorAll("select")].some(x=>x.value==="or")');
  await click('#sbUndo');assert(await ev('[...sbRules.querySelectorAll("select")].some(x=>x.value==="or")'));
  await click('#sbRedo');assert(await ev('![...sbRules.querySelectorAll("select")].some(x=>x.value==="or")'));results.push('撤销与重做写入同一草稿');
  await click('#sbTemplate');await ev("sbChooser.querySelector('select').value='rsi'");await click('#sbChooser button');if(await ev("!!sbChooser.querySelector('[data-switch]')"))await click('#sbChooser [data-switch]');
  await click('#sbSave');await click('#sbFollow');await check('保存版本后可关注','sbOperation.innerText.includes("首页已关注")');
  await click('#sbRun');await check('构建器完成基准回测','sbOperation.innerText.includes("回测完成")');
  const ret=await ev('(sbResult.innerText.match(/净收益 ([^ %]+)/)||[])[1]');
  await click('#sbHandoff');await check('回测中心收到有版本号的冻结快照',active('view-frozen-bt')+' && desk18BtSource.innerText.includes("版本 v1")');
  const draft=await ev('localStorage.getItem("btc.strategyBuilder.v1")');
  await click('#desk18BtRun');await check('回测中心用同引擎完成','desk18BtStatus.innerText.includes("完成")&&desk18BtTrades.querySelectorAll("tbody tr").length>0');
  const cross=await ev('(desk18BtResult.innerText.match(/净收益 ([^ %]+)/)||[])[1]');
  assert.equal(Number(ret),Number(cross));assert.equal(await ev('localStorage.getItem("btc.strategyBuilder.v1")'),draft);results.push('两入口收益一致、不改原草稿');
  await click('#desk18BtTrades tbody button');await check('从成交回溯冻结条件','desk18BtEvidence.innerText.includes("实际")&&desk18BtEvidence.innerText.includes("收盘信号")');

  await nap(400);await c('Page.reload');
  await check('刷新恢复冻结行情与交易记录而不重跑','document.querySelector("#desk18BtStatus")?.innerText.includes("已恢复冻结的回测记录")&&document.querySelectorAll("#desk18BtTrades tbody tr").length>0');
  await ev("location.hash='#strategy/research'");await check('研究中心明确未接外部 AI',active('view-local-research')+' && document.querySelector("#view-local-research .sub").innerText.includes("本地研究无需 API")');
  await click('#desk18RsSuggest');
  await check('本地半自动展示真实规则差异','desk18RsQueue.innerText.includes("止损距离") && !!desk18RsQueue.querySelector("details p")');
  await ev('desk18RsTrials.value="1"');
  await click('#desk18RsStart');
  await check('一轮本地对照输出独立留出样本','desk18RsResult.querySelectorAll("tbody tr").length===2&&desk18RsMessage.innerText.includes("本轮结束")');
  assert.equal(await ev('localStorage.getItem("btc.strategyBuilder.v1")'),draft);results.push('研究不自动修改正式规则');
  await ev("location.hash='#settings'");await check('设置出现真实区间数据检查','!!document.querySelector("#view-settings #desk18CoverageRun")');
  await click('#desk18CoverageRun');await check('数据检查展示实际覆盖和资金费未验','desk18CoverageStatus.innerText.includes("180 / 180") && desk18CoverageStatus.innerText.includes("资金费覆盖未核查")');

  await ev("location.hash='#home'");await check('首页主图、真实行情状态和关注区',active('view-home')+' && !!document.querySelector(".desk18-main-grid #candleChart") && desk18WatchRows.innerText.includes("RSI 回调") && document.querySelector("[data-quote-state]")?.dataset.quoteState==="live"');
  const keep=await ev('homeStat0.innerText');
  await ev("globalThis.desk18TestFetch=window.fetch;window.fetch=(u,o)=>String(u).endsWith('/api/market')?Promise.reject(new Error('fixture offline')):desk18TestFetch(u,o)");
  await ev('loadMarket().catch(()=>{})');
  await check('断线后保留最后价格并显示缓存','document.querySelector("[data-quote-state]")?.dataset.quoteState==="cache"');
  assert.equal(await ev('homeStat0.innerText'),keep);
  await ev('window.fetch=desk18TestFetch;loadMarket()');
  await check('恢复后重新显示成交时间','document.querySelector("[data-quote-state]")?.dataset.quoteState==="live"');
  await click('#desk18WatchRows details summary');await check('关注可展开并明确不运行','desk18WatchRows.innerText.includes("不会产生模拟成交")');
  await ev("location.hash='#marketResearch'");await check('完整新闻区在市场研究','!!document.querySelector("#view-market-research #newsList")');
  assert.deepEqual(posts,[]);assert.deepEqual(jsErrors,[]);
  console.log(JSON.stringify({passed:results.length,results}));ws.close();
 }finally {child.kill();server.closeAllConnections();server.close()}
})().catch(e=>{console.error(e);process.exitCode=1});

