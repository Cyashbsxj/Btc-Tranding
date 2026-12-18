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
  await check('构建器导航及空白默认无开仓',active('view-builder')+' && document.querySelector("#sbRules").innerText.includes("缺少有效入场")');
  await click('#sbRun');
  await check('空白阻止运行','sbOperation.innerText.includes("缺少有效入场") && !sbCancel.hidden===false');
  await click('#sbLoad');
  await check('空白也能载入已收盘行情','sbCandle.innerText.includes("所选收盘") && sbDecision.innerText.includes("观望")');
  await click('#sbTemplate');await ev("sbChooser.querySelector('select').value='rsi'");await click('#sbChooser button');
  if(await ev("!!sbChooser.querySelector('[data-switch]')"))await click('#sbChooser [data-switch]');
  await check('RSI 模板进入独立草稿','sbStatus.innerText.includes("RSI 回调") && !sbRules.innerText.includes("缺少有效入场")');
  await click('#sbSave');await check('保存正式版本','sbStatus.innerText.includes("当前库 v1")');
  await click('#sbRun');
  await check('同引擎回测、成本、逐笔','sbResult.innerText.includes("资金费未计") && sbTrades.querySelectorAll("tbody tr").length>0 && !sbContribution.disabled');
  await click('#sbTrades tbody tr button');
  await check('信号复查返回规则值和时间','sbEvidence.innerText.includes("RSI") && sbEvidence.innerText.includes("左值收盘") && sbSizing.innerText.includes("保证金")');
  await click('#sbContribution');
  await check('跳过移除最后入场条件','sbCompare.innerText.includes("跳过") && sbOperation.innerText.includes("对照结束")');
  const old=await ev("sbResult.innerText");
  await ev("let a=sbRisk.querySelector('[aria-label=\"单边手续费 %\"]');a.value='.07';a.dispatchEvent(new Event('change'))");
  await check('编辑标旧结果并锁定贡献','sbStatus.innerText.includes("需重新回测") && sbContribution.disabled');
  assert.equal(await ev('sbResult.innerText'),old);
  await click('#sbDiff');await check('显示版本与草稿差异','sbDiffText.innerText.includes("仓位和风控")');
  await c('Page.reload');await check('刷新恢复草稿与差异',active('view-builder')+' && sbStatus.innerText.includes("有未保存修改")');
  await click('#sbRestore');await click('#sbChooser [data-switch]');
  await check('恢复保存版本但不运行','sbStatus.innerText.includes("与已保存版本一致") && !sbResult.innerText');
  await click('#sbCopy');
  await check('复制内置与构建器版本入口','sbChooser.innerText.includes("内置") && sbChooser.innerText.includes("构建器")');
  await click('#sbChooser button');
  await check('复制内置保留原生规则','sbNative.innerText.includes("原规则保留")');
  await click('#sbRun');await check('复制内置可运行','sbResult.innerText.includes("净收益")');
  const parity=await ev(`(async()=>{const v=JSON.parse(localStorage.getItem('btc.strategyBuilder.v1')).draft;const c=deskBuilder.config(v);
    const bars=await deskResearchFetch({b:v.bar,cfg:c},30);const from=bars[deskReplayWarmup(c)].ts;
    const one=deskReplay(bars,[],{...c,researchStart:from}),two=deskReplay(bars,[],{...c,builder:null,researchStart:from});
    return JSON.stringify(one.trades)===JSON.stringify(two.trades)&&one.eq===two.eq;})()`);
  assert.equal(parity,true);results.push('复制未加过滤与旧引擎结果逐笔相同');
  await click('#sbTemplate');await ev("sbChooser.querySelector('select').value='example'");await click('#sbChooser button');
  if(await ev("!!sbChooser.querySelector('[data-switch]')"))await click('#sbChooser [data-switch]');
  await check('多周期模板加载','sbStatus.innerText.includes("多周期示例") && sbRules.innerText.includes("任一满足")');
  await click('#sbRun');await check('15m / 日线 EMA200 与残差波动过滤端到端','sbResult.innerText.includes("15m") && !sbContribution.disabled && sbEvidence.innerText.includes("年化波动率")');
  const lookahead=await ev(`(()=>{const B=deskBuilder,d=B.template('example'),step=B.frames[d.bar]; const base=Math.floor(Date.now()/86400000)*86400000-212*86400000;const bars=Array.from({length:212*96},(_,i)=>{const v=50000+100*Math.sin(i/20)+i/20;return {ts:base+i*step,o:v,h:v+20,l:v-20,c:v,v:200,closed:true}});const at=bars.length-25,original=B.study(d,bars,step).at(at,'longEntry');for(const b of bars.slice(at+1))for(const k of ['o','h','l','c'])b[k]*=2;const after=B.study(d,bars,step).at(at,'longEntry');return JSON.stringify(original)===JSON.stringify(after)&&original.rows[0].source<=bars[at].ts+step&&original.rows[0].rightSource<=bars[at].ts+step;})()`);
  assert.equal(lookahead,true);results.push('修改未来蜡烛不改变过去判断与高周期来源');
  await click('#sbContribution');await check('实际生成变体与保护条件跳过','sbOperation.innerText.includes("对照结束") && sbCompare.innerText.includes("回撤") && sbCompare.innerText.includes("跳过") && sbCompare.querySelectorAll("tbody tr").length>=4');
  await ev("sbRun.click();sbCancel.click()");await check('取消后不覆盖已冻结结果','sbOperation.innerText.includes("已取消") && !sbContribution.disabled');
  await c('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:1,mobile:true});await check('窄屏布局与快捷跳转','getComputedStyle(sbEditJump).display!=="none"&&document.documentElement.scrollWidth<=window.innerWidth+1');
  await ev("location.hash='#strategy/editor'");await check('旧标注工作区仍可打开',active('view-strategy'));
  await ev("location.hash='#models/brownian'");await check('布朗运动路由未回归',active('view-brownian'));
  await ev("location.hash='#home'");await check('首页原始图仍在',active('view-home')+' && !!document.getElementById("candleChart")');
  assert.deepEqual(posts,[]);results.push('无模拟账户写入或下单请求');
  const fail=jsErrors.filter(x=>/builder|sb[A-Z]|SyntaxError/i.test(x));assert.deepEqual(fail,[]);
  console.log(JSON.stringify({passed:results.length,results,apiCalls:requests.length,jsErrors}));ws.close();
 }finally {child.kill();server.closeAllConnections();server.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
