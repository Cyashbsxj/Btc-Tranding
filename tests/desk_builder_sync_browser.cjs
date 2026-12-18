const fs=require('node:fs'),http=require('node:http'),os=require('node:os'),path=require('node:path'),{spawn}=require('node:child_process'),assert=require('node:assert/strict');
const html=Buffer.from(fs.readFileSync(process.argv[2],'utf8').replace('    function setData(payload={},refocus=false){','    function setData(payload={},refocus=false){if(host.id==="sbChartMount")window.__chartSyncPayload=payload;').replace('<head>','<head>'+ '<script>('+function(){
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
 else if(u.pathname==='/api/market')out={ticker:{last:'62000',open24h:'61000'},funding:{},oi:{}};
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
 await check('构建器正常载入',active('view-builder')+'&&!!document.querySelector("#sbChartMount")');
 await ev(`(()=>{const d=deskBuilder.template('rsi');d.direction='both';d.mode='pro';d.groups.shortEntry.children=[deskBuilder.leaf('short-ci','rsi','gt',65)];d.groups.shortExit.children=[deskBuilder.leaf('short-co','rsi','crossDown',50)];d.risk.stop=5;d.risk.target=8;localStorage.setItem('btc.strategyBuilder.v1',JSON.stringify({version:1,draft:d,vault:{},active:null}));})()`);
 await c('Page.reload');
 await check('恢复旧版隐藏标志的策略草稿',active('view-builder')+'&&!!document.querySelector("#sbLoad")');
 await click('#sbLoad');
 const payload='__chartSyncPayload',status='sbFragmentStatus.textContent';
 await check('加载片段后自动运行草稿，不等手动点回测',status+'.includes("图上策略已同步") && '+payload+'.trades.length>0');
 await check('既有规则引用 RSI 自动呈现在副图',payload+'.studies.some(s=>s.name.includes("RSI")&&s.values.some(Number.isFinite))');
 assert.equal(await ev('sbTrades.querySelectorAll("tbody tr").length'),0);results.push('未写出正式回测成交');
 const from=await ev(payload+'.bars[0].ts'),until=await ev(payload+'.bars.at(-1).ts');
 await click('#sbTradeEntry');
 await check('开仓定位同步选择和成交文字','/开多|开空/.test(sbChartEvents.textContent)');
 const pinned=await ev('sbCandle.textContent');
 await click('#sbChartMount .px-foot button[aria-label="交易点"]');
 await wait('sbChartMount.querySelector(".px-foot button[aria-label=交易点]").getAttribute("aria-pressed")==="false"','交易点先手动隐藏');
 await click('#sbTradeExit');
 await check('定位交易会重新显示曾手动隐藏的图上标记','sbChartMount.querySelector(".px-foot button[aria-label=交易点]").getAttribute("aria-pressed")==="true"');
await check('平仓定位同步选点和净盈亏','/平多|平空/.test(sbChartEvents.textContent)&&sbChartEvents.textContent.includes("净盈亏")');
 assert.notEqual(await ev('sbCandle.textContent'),pinned);
 const originalStudy=await ev(payload+'.studies[0].values.filter(Number.isFinite).slice(-10)');
 const setField=async (word,value)=>ev('(()=>{const f=Array.from(sbInputs.querySelectorAll("label")).find(x=>x.textContent.includes('+JSON.stringify(word)+'));const e=f?.querySelector("input,select")||f?.parentElement.querySelector("input,select");if(!e)throw Error("field missing");if(e.type==="checkbox")e.checked='+JSON.stringify(value)+';else e.value='+JSON.stringify(value)+';e.dispatchEvent(new Event("change",{bubbles:true}));})()');
 await setField('历史窗口',7);
 await check('改 RSI 窗口后使用新曲线和新草稿成交',payload+'.studies[0].name.includes(" · 7 · ")&&'+status+'.includes("图上策略已同步") && sbObservations.textContent.includes("来源收盘")');
 const newStudy=await ev(payload+'.studies[0].values.filter(Number.isFinite).slice(-10)');assert.notDeepEqual(newStudy,originalStudy);results.push('指标不仅改名称，实际曲线数值改变');
 await setField('指标周期','1Dutc');await setField('历史窗口',70);
 await check('长周期自动补齐预热并保留已收盘来源','__chartSyncPayload.studies[0].name.includes("70")&&__chartSyncPayload.studies[0].name.includes("1Dutc")&&__chartSyncPayload.studies[0].values.some(Number.isFinite)&&'+status+'.includes("已同步")');
 assert.equal(await ev(payload+'.bars[0].ts'),from);assert.equal(await ev(payload+'.bars.at(-1).ts'),until);results.push('补历史不移动用户正在看的片段');
 await setField('画到 K 线',false);
 await check('可显式隐藏指标，不删除原交易规则',payload+'.studies.length===0 && '+status+'.includes("已同步")&&sbRules.textContent.includes("RSI")');
 await click('#sbDraftPause');
 await check('暂停后仍能继续看指标','sbFragmentStatus.textContent.includes("暂停")');
 await setField('画到 K 线',true);
 await check('暂停期间图线仍和左侧同步',payload+'.studies.some(s=>s.name.includes("RSI"))');
 await click('#sbDraftRun');
 await check('恢复后用当前草稿重新模拟',status+'.includes("图上策略已同步")');
 await click('#sbRun');await check('仍可单独保存正式回测结果','sbOperation.textContent.includes("回测完成")');
 const result=await ev('sbResult.textContent');
 await setField('历史窗口',22);
 await check('已有回测后改指标，仅更新当前图上草稿',status+'.includes("不覆盖正式回测")&&'+payload+'.studies[0].name.includes("22")');
 assert.equal(await ev('sbResult.textContent'),result);results.push('正式回测结果不被同步覆盖');
 assert.deepEqual(posts,[]);assert.deepEqual(jsErrors,[]);results.push('没有账号写入或浏览器异常');
 console.log(JSON.stringify({passed:results.length,results}));ws.close();

 }finally {child.kill();server.closeAllConnections();server.close()}
})().catch(e=>{console.error(e);process.exitCode=1});



