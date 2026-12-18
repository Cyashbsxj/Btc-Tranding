const fs=require('node:fs'),http=require('node:http'),os=require('node:os'),path=require('node:path'),{spawn}=require('node:child_process'),assert=require('node:assert/strict');
const html=Buffer.from(fs.readFileSync(process.argv[2],'utf8').replace("env='http://127.0.0.1:8768'","env='/research-fixture'").replace("&&location.port==='8766';",";").replace('<head>','<head>'+ '<script>('+function(){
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

const mock={online:false,configured:false,verified:false,calls:[],report:null};

const server=http.createServer(async(req,res)=>{
 const u=new URL(req.url,'http://127.0.0.1');if(u.pathname==='/'){res.setHeader('Content-Type','text/html; charset=utf-8');res.end(html);return}

 if(u.pathname.startsWith('/research-fixture/')){
  const endpoint=u.pathname.split('/').at(-1);res.setHeader('Content-Type','application/json');
  const send=(code,data)=>{res.statusCode=code;res.end(JSON.stringify(data));};
  if(!mock.online){send(503,{error:'Bridge is offline'});return}
  if(endpoint==='health'){send(200,{service:'btc-research-ai/1',configured:mock.configured,verified:mock.verified,model:'fixture'});return}
  const bytes=[];for await(const x of req)bytes.push(x);const body=JSON.parse(Buffer.concat(bytes));
  if(endpoint==='check'){
   if(!mock.configured){send(503,{error:'未配置'});return;}
   assert.deepEqual(body,{intent:'verify-model-access'});mock.calls.push('check');mock.verified=true;
   send(200,{service:'btc-research-ai/1',configured:true,verified:true,model:'fixture'});return;
  }
  if(endpoint==='explain'){
   assert.equal(body.intent,'explain-once');mock.calls.push('explain');mock.report=body.report;
   send(200,{model:'fixture',report:{summary:'收益有变化',caution:'证据不足',follow_up:'用独立区间'},usage:{total_tokens:68}});return;
  }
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



  await c('Page.navigate',{url:target+'#strategy/research'});
  await check('Research opens with a usable source and visible stages',active('view-local-research')+' && desk18RsPick.value.startsWith("sample:") && !!desk18RsQueue.querySelector("details") && !desk18RsStart.disabled');
  await check('No external call on open and bridge offline text','rsAiHealth.innerText.includes("接口未运行") && rsAiPreview.disabled');
  assert.deepEqual(mock.calls,[]);
  const now=Date.now(),step=14400000,edge=Math.floor(now/step)*step;
  await ev("(async()=>{const d=await new Promise((ok,no)=>{const r=indexedDB.open('btc.prism.ordered-validation',1);r.onsuccess=()=>ok(r.result);r.onerror=no});await new Promise((ok,no)=>{const t=d.transaction(['experiments'],'readwrite');t.objectStore('experiments').add({id:'protection-fixture',market:'BTC-USDT-SWAP',private:["+String(edge-3*86400000)+","+String(edge)+"]});t.oncomplete=ok;t.onabort=no;});d.close()})()");
  await ev('desk18RsTrials.value=1');
  await click('#desk18RsStart');
  await check('Real local engine runs without API and excludes protected tail','desk18RsMessage.innerText.includes("本轮结束") && desk18RsResult.querySelectorAll("tbody tr").length===2 && desk18RsRangeActual.innerText.includes("已在受保护数据之前截断")');
  assert.deepEqual(mock.calls,[]);results.push('Local evaluation made zero external calls');
  mock.online=true;mock.configured=false;
  await click('#rsAiCheck');
  await check('Missing local key is diagnosed without calling provider','rsAiStatus.innerText.includes("没有读取到 API Key") && rsAiPreview.disabled');
  assert.deepEqual(mock.calls,[]);
  mock.configured=true;await click('#rsAiCheck');
  await check('Credential check connects, without sending strategy','rsAiHealth.innerText.includes("已验证") && !rsAiPreview.disabled');
  await click('#rsAiPreview');
  await check('API body preview is anonymous and send stays disabled','!rsAiConfirmBox.hidden && rsAiSend.disabled && rsAiPayload.innerText.includes("validation_return") && !rsAiPayload.innerText.includes("均线")');
  assert.deepEqual(mock.calls,['check']);
  await click('#rsAiConsent');await click('#rsAiSend');
  await check('One explicit call returns sanitized explanation','rsAiResult.innerText.includes("证据不足") && rsAiStatus.innerText.includes("tokens") && rsAiConfirmBox.hidden');
  assert.deepEqual(mock.calls,['check','explain']);assert.deepEqual(Object.keys(mock.report).sort(),['bar','rows']);
  assert.deepEqual(Object.keys(mock.report.rows[0]).sort(),['closed_trades','drawdown','id','train_return','validation_return']);
  assert.deepEqual(posts,[]);assert.deepEqual(jsErrors,[]);results.push('No writes to account or external payload fields');
  console.log(JSON.stringify({passed:results.length,results}));ws.close();

 }finally {child.kill();server.closeAllConnections();server.close()}
})().catch(e=>{console.error(e);process.exitCode=1});

