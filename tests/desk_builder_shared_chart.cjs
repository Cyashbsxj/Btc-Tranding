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
 await check('构建器装载共享回放组件',active('view-builder')+'&&!!document.querySelector("#sbChartMount .desk-pix .px-plot")');
 await click('#sbLoad');await check('图上呈现已收盘行情','!!document.querySelector("#sbChartMount .px-market")?.textContent.includes("VOL")');
 await c('Emulation.setDeviceMetricsOverride',{width:1440,height:960,deviceScaleFactor:1,mobile:false});
 const plot=await ev('(()=>{const r=document.querySelector("#sbChartMount .px-plot").getBoundingClientRect();return {x:r.left+r.width*.45,y:r.top+65,w:r.width};})()');
 const amount=()=>ev('Number(document.querySelector("#sbChartMount .px-count").textContent.split("/")[0])');
 const before=await amount();await c('Input.dispatchMouseEvent',{type:'mouseWheel',x:plot.x,y:plot.y,deltaX:0,deltaY:-410});
 await nap(220);assert((await amount())<before);results.push('普通滚轮缩放，使用共享回放倍率');
 await c('Input.dispatchMouseEvent',{type:'mousePressed',x:plot.x,y:plot.y,button:'left',buttons:1,clickCount:1});
 await c('Input.dispatchMouseEvent',{type:'mouseMoved',x:plot.x+100,y:plot.y,button:'none',buttons:1});
 await c('Input.dispatchMouseEvent',{type:'mouseReleased',x:plot.x+100,y:plot.y,button:'left',buttons:0,clickCount:1});await nap(200);
 await check('拖动平移能看历史','document.querySelector("#sbChartMount .px-count").textContent.includes("历史")');
 await ev('document.querySelector("#sbChartMount .px-plot").dispatchEvent(new MouseEvent("dblclick",{bubbles:true}))');await nap(150);assert(await ev('document.querySelector("#sbChartMount .px-count").textContent.includes("最新")'));results.push('双击适配回到默认视野');
 const pos=await ev('sbPick.value');
 await c('Input.dispatchMouseEvent',{type:'mousePressed',x:plot.x,y:plot.y,button:'left',buttons:1,clickCount:1});await c('Input.dispatchMouseEvent',{type:'mouseReleased',x:plot.x,y:plot.y,button:'left',buttons:0,clickCount:1});await nap(140);
 assert.notEqual(await ev('sbPick.value'),pos);results.push('点 K 线同步复查选中蜡烛');
 await ev('document.querySelector("#sbChartMount .px-plot").focus()');const old=await ev('Number(sbPick.value)');
 await c('Input.dispatchKeyEvent',{type:'keyDown',key:'ArrowLeft',code:'ArrowLeft',windowsVirtualKeyCode:37});await c('Input.dispatchKeyEvent',{type:'keyUp',key:'ArrowLeft',code:'ArrowLeft',windowsVirtualKeyCode:37});
 assert.equal(await ev('Number(sbPick.value)'),old-1);results.push('方向键逐根同步规则面板');
 await ev(`(()=>{const d=deskBuilder.template('rsi');d.direction='both';d.groups.shortEntry.children=[deskBuilder.leaf('short-ci','rsi','gt',65)];d.groups.shortExit.children=[deskBuilder.leaf('short-co','rsi','crossDown',50)];d.risk.stop=5;d.risk.target=8;localStorage.setItem('btc.strategyBuilder.v1',JSON.stringify({version:1,draft:d,vault:{},active:null}));})()`);
 await c('Page.reload');await check('通过真实引擎测试多空同时启用',active('view-builder')+'&&!!document.querySelector("#sbRun")');
 await click('#sbRun');
 await check('多空两方向都有真实回测成交','(()=>{const d=document.querySelector("#sbTrades");return [...d.querySelectorAll("tr td:first-child")].some(x=>x.textContent==="多")&&[...d.querySelectorAll("tr td:first-child")].some(x=>x.textContent==="空")})()');
 for(const info of [['多','开多','平多','rgb(0, 255, 136)'],['空','开空','平空','rgb(255, 33, 77)']]){
  const [side,entry,exit,rgb]=info;
  const row='[...sbTrades.querySelectorAll("tbody tr")].find(x=>x.cells[0].textContent==='+JSON.stringify(side)+'&&x.querySelectorAll("button").length===3)';
  await ev('('+row+').querySelectorAll("button")[1].click()');
  assert(await ev('[...sbChartEvents.children].some(e=>e.textContent.startsWith('+JSON.stringify(entry)+')&&getComputedStyle(e).color==='+JSON.stringify(rgb)+')'));
  await ev('('+row+').querySelectorAll("button")[2].click()');
  assert(await ev(`(()=>{const arr=[...sbChartEvents.children];const tag=arr.find(e=>e.textContent.startsWith(${JSON.stringify(exit)}));const pnl=arr.find(e=>e.textContent.startsWith('净盈亏 '));if(!tag||!pnl)return false;const expected=pnl.textContent.includes('+')?'rgb(0, 255, 136)':pnl.textContent.includes('-')?'rgb(255, 33, 77)':'rgb(174, 181, 193)';return getComputedStyle(tag).color===expected;})()`));
  results.push(side+'方向入场与平仓时间、方向及颜色正确');
 }
 await check('共享图层图例与保证金杠杆','sbChartMount.querySelector(".px-key").innerText.includes("平多／平空") && sbChartMount.querySelector(".px-trade").innerText.includes("保证金") && sbChartMount.querySelector(".px-trade").innerText.includes("杠杆")');
 await click('#sbChartMount .px-foot button[aria-label="交易点"]');await check('可与策略回放一样关掉全部图上交易点','sbChartMount.querySelector(".px-foot button[aria-label=交易点]").getAttribute("aria-pressed")==="false"');
 const sampled=await ev(`(async()=>{const host=document.createElement('div');document.body.append(host);host.style.width='620px';const ch=createPixelChart(host,{initialSwings:false});const bars=Array.from({length:55},(_,i)=>({ts:1760000000000+i*3600000,o:100,h:102,l:98,c:101,v:6,closed:true}));ch.setData({bars,trades:[],position:{side:-1,entryTime:bars[50].ts,signalTime:bars[49].ts,entry:100,stop:105,target:93,entryMargin:55,entryLeverage:10},replayChart:true,period:3600000});
 await new Promise(r=>setTimeout(r,140));const valid=host.querySelector('.px-key')?.textContent.includes('持仓中')&&host.querySelector('.px-trade')?.textContent.includes('开空')&&[...host.querySelector('.px-key').children].some(x=>x.textContent.includes('持仓中')&&getComputedStyle(x).color==='rgb(70, 156, 255)');ch.destroy();host.remove();return valid})()`);
 assert(sampled);results.push('持空仓使用蓝色持仓状态而非红绿盈亏');
  const colors=await ev('[-1,0,1,NaN].map(x=>deskVisual.pnlColor(x))');assert.deepEqual(colors,["#ff214d","#aeb5c1","#00ff88","#aeb5c1"]);results.push('亏损红、为零灰、盈利绿、缺失不标盈利');
 assert.deepEqual(posts,[]);assert.deepEqual(jsErrors,[]);
 console.log(JSON.stringify({passed:results.length,results}));ws.close();
 }finally {child.kill();server.closeAllConnections();server.close()}
})().catch(e=>{console.error(e);process.exitCode=1});



