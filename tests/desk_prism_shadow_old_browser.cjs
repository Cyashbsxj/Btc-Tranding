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




  await c('Page.addScriptToEvaluateOnNewDocument',{source:String.raw`(()=>{
   if(location.protocol!=='http:')return;
   if(!localStorage.getItem('desk-presets-v1'))localStorage.setItem('desk-presets-v1',JSON.stringify([{id:'legacy-fixture',group:0,bar:'4H',name:'旧 RSI 策略验收',revision:5,custom:{entry:'indicators',fast:20,slow:50,volume:0,stop:1.5,target:6,hold:32,channelBars:20,freeRisk:{cooldown:2,minHold:0},conditions:{longEntry:[{indicator:'rsi',op:'gte',value:0}],longExit:[{indicator:'rsi',op:'lte',value:100}]}}}]));
  })()`});
  await c('Page.navigate',{url:target+'#paper/shadow'});
  await check('Existing legacy strategy can be selected directly',active('view-prism-shadow')+' && shVersion.value==="legacy:legacy-fixture" && !shStart.disabled && shSource.innerText.includes("v5")');
  const original=await ev('localStorage.getItem("desk-presets-v1")');
  await ev(String.raw`(()=>{
   const now=Date.now,step=14400000,base=Math.floor(now()/step)*step;
   const bars=Array.from({length:600},(_,i)=>{const c=60000+450*Math.cos(i/4);return {ts:base+(i-600)*step,o:c,h:c+60,l:c-60,c,v:150,closed:true}});
   const next={ts:base,o:60000,h:60100,l:59900,c:60005,v:150,closed:true};
   window.__shClock=base+50;window.__shNext=base+step;window.__shQuote=60000;window.__shSeq=0;
   Date.now=()=>window.__shClock+(++window.__shSeq);
   window.deskResearchFetch=async()=>bars;
   window.deskShadowClosed=async()=>window.__shClock>=base+step*2?[...bars.slice(-298),next,{...next,ts:base+step}]:[...bars.slice(-299),next];
   const orig=window.fetch;window.fetch=(url,opts)=>{
     if(String(url)==='/api/market'){const ts=Date.now();return Promise.resolve(Response.json({ticker:{ts,last:String(window.__shQuote),bidPx:String(window.__shQuote-1),askPx:String(window.__shQuote+1)}}));}
     return orig(url,opts);
   };
   shVersion.value='legacy:legacy-fixture';window.dispatchEvent(new CustomEvent('desk-page',{detail:'prism-shadow'}));
  })()`);
  await check('Saved strategy appears, no auto start','!shStart.disabled && shSource.innerText.includes("v5") && shStop.disabled');
  await click('#shStart');
  await check('Real click registers append-only run','shStatus.innerText.includes("记录中") && shReport.innerText.includes("手动开始")');
  assert.equal(await ev('shReport.innerText.includes("影子开仓")'),false);results.push('Start never writes old fills');
  await ev('window.__shClock=window.__shNext+200');
  await check('Observed close followed by forward quote creates fill','shReport.innerText.includes("开仓信号") && shReport.innerText.includes("影子开仓")');
  await ev('window.__shClock=window.__shNext+14400000+220');
  await check('Old strategy indicator triggers its own exit','shReport.innerText.includes("影子平仓") && shReport.innerText.includes("旧策略指标平仓")');
  await click('#shStop');
  await check('Stop closes recording, not account','shStatus.innerText.includes("已停止") && shStop.disabled');
  await ev("location.hash='#paper/risk-center'");
  await check('Risk page discloses legacy account continuity',active('view-prism-risk')+' && shRiskReport.innerText.includes("目前没有被迁移")');
  await ev("location.hash='#paper/shadow'");
  await c('Page.reload',{});
  await check('Reload persists run and does not auto resume','!!document.getElementById("shReport") && shReport.innerText.includes("已手动停止") && shStop.disabled');
  const after=await ev('localStorage.getItem("desk-presets-v1")');
  assert.equal(after,original);assert.deepEqual(posts,[]);assert.deepEqual(jsErrors,[]);results.push('No simulated account write or uncaught JS exception');
  console.log(JSON.stringify({passed:results.length,results}));ws.close();

 }finally {child.kill();server.closeAllConnections();server.close()}
})().catch(e=>{console.error(e);process.exitCode=1});

