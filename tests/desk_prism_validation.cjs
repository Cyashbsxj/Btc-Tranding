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
  await check('Builder ready',active('view-builder')+' && !!sbGraphView');
  await click('#sbTemplate');await ev("sbChooser.querySelector('select').value='example'");await click('#sbChooser button');
  if(await ev("!!sbChooser.querySelector('[data-switch]')"))await click('#sbChooser [data-switch]');
  await click('#sbHandoff');await check('Snapshot handoff',active('view-frozen-bt'));
  const original=await ev('localStorage.getItem("btc.desk18.snapshot.1")');
  await ev("location.hash='#backtest/walk-forward'");
  await check('Direct route and actions locked',active('view-prism-validation')+' && !wfRegister.disabled && wfDevelop.disabled && wfRevealTest.disabled && wfRevealHold.disabled');
  await ev('wfRegister.click()');
  await check('Register only; no test output','!wfDevelop.disabled && wfRevealTest.disabled && wfRevealHold.disabled && wfReport.innerText.includes("尚未")===false && !wfReport.querySelector("h3")');
  const ledger=String.raw`async(name)=>{
    const db=await new Promise((ok,no)=>{const r=indexedDB.open('btc.prism.ordered-validation',1);r.onsuccess=()=>ok(r.result);r.onerror=()=>no(r.error)});
    const out=await new Promise((ok,no)=>{const r=db.transaction(name).objectStore(name).getAll();r.onsuccess=()=>ok(r.result);r.onerror=()=>no(r.error)});
    db.close();return out;
  }`;
  const read=key=>ev('('+ledger+')('+JSON.stringify(key)+')');
  let [p]=await read('experiments');assert.equal(p.snap.tag,JSON.parse(original).tag);
  assert.equal(p.data.length,64);assert.equal(p.code.length,64);
  assert.equal(p.layout.test[0]-p.layout.validation[1],p.settings.gap);
  assert.equal(p.layout.holdout[0]-p.layout.test[1],p.settings.gap);
  for(const f of p.layout.folds){assert.equal(f.oos[0]-f.train[1],p.settings.gap);assert.ok(f.oos[1]<=p.layout.test[0]);}
  results.push('Frozen version, hashes and isolated bounds');
  assert.equal((await read('events')).length,1);results.push('Registration evaluates no stage');
  const causal=await ev("(async()=>{const [p]=await ("+ledger+")('experiments'),[{tape}]=await ("+ledger+")('tapes'),f=p.layout.folds[0],C=deskPrismValidation,n=p.warm+f.oos[1],a=C.evaluate(tape.slice(0,n),p.warm,f.oos,p.snap.doc);tape[n].c=10000000000;const z=C.evaluate(tape.slice(0,n),p.warm,f.oos,p.snap.doc);let throws=false;try{C.evaluate(tape,p.warm,f.oos,p.snap.doc)}catch{throws=true}return [JSON.stringify(a)===JSON.stringify(z),throws,a.curve.length===f.oos[1]-f.oos[0]+1]})()");
  assert.deepEqual(causal,[true,true,true]);results.push('Future OHLC mutation cannot enter fold worker boundary');
  const refused=await ev("(async()=>{const [p]=await ("+ledger+")('experiments'),[{tape}]=await ("+ledger+")('tapes');try{await deskPrismAssertResearchAllowed(tape,p.step)}catch(e){return e.message.includes('保护')}return false})()");
  assert.equal(refused,true);results.push('Legacy research reject protected sample');
  await click('#wfDevelop');
  await check('Development complete and test enabled','!wfRevealTest.disabled && wfRevealHold.disabled && wfReport.innerText.includes("手续费 ×2")');
  let h=await read('events'),dev=h.find(i=>i.type==='development.finished');assert.ok(dev);
  assert.equal(dev.result.total.folds,3);assert.equal(dev.result.folds.length,3);assert.ok(dev.result.folds.every(f=>Number.isFinite(f.m.ret)));
  assert.ok(dev.result.stress.some(s=>s.name==='正资金费情景'&&Number.isFinite(s.m.ret)));
  results.push('Fold aggregation + costs based on completed backtests');
  await click('#wfRevealTest');
  await check('Single test unlocks final only afterward','!wfRevealHold.disabled && wfRevealTest.disabled && wfReport.innerText.includes("一次测试：")');
  await click('#wfRevealHold');
  await check('Final results cannot be repeated','wfRevealHold.disabled && wfReport.innerText.includes("最终留出：") && !wfRegister.disabled');
  h=await read('events');assert.deepEqual(h.map(x=>x.type),['registered','development.started','development.finished','test.started','test.finished','holdout.started','holdout.finished']);results.push('Append-only phase transitions');
  await c('Page.reload',{});await check('Ledger survives reload','!!document.getElementById("wfLedger") && wfLedger.options.length===2 && wfDevelop.disabled');
  await ev("wfLedger.selectedIndex=1;wfLedger.dispatchEvent(new Event('change'))");
  await check('Reload preserves one-shot locks','wfReport.innerText.includes("最终留出：") && wfRevealTest.disabled && wfRevealHold.disabled');
  await click('#wfRegister');
  await check('Overlapping holdout cannot register again','wfStatus.innerText.includes("重叠")');
  assert.equal((await read('experiments')).length,1);assert.equal((await read('tapes')).length,1);
  assert.equal((await read('events')).length,7);assert.equal(await ev('localStorage.getItem("btc.desk18.snapshot.1")'),original);
  assert.deepEqual(posts,[]);assert.deepEqual(jsErrors,[]);results.push('No paper/strategy writes and no uncaught JS errors');
  console.log(JSON.stringify({passed:results.length,results}));ws.close();

 }finally {child.kill();server.closeAllConnections();server.close()}
})().catch(e=>{console.error(e);process.exitCode=1});

