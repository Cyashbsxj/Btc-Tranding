const fs=require('node:fs'),http=require('node:http'),os=require('node:os'),path=require('node:path'),{spawn}=require('node:child_process'),assert=require('node:assert/strict');
const html=Buffer.from(fs.readFileSync(process.argv[2],'utf8')
.replace('function buildManualProposal(c){','window.__negativeReview={points:manualRejectedPoints,score:scoreManualEvidence,fit:chooseManualNegativePatch,current:()=>({c:manualRefs,result:manualResult})};function buildManualProposal(c){')
.replace('      const openNow=', '      plot.__editHandles=fillHandles;plot.__editGeometry=geometry;const openNow=')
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
  const wait=async (condition,name)=>{for(let i=0;i<330;i++){if(await ev(condition))return;await nap(90)}throw Error(name+' '+JSON.stringify({page:await ev('document.querySelector(".views.active")?.id'),errors:jsErrors,manual:await ev("document.querySelector(\'#workspaceRunStatus\')?.innerText"),hint:await ev("document.querySelector(\'#workspaceRefStatus\')?.innerText")}))};
  const results=[];
  const check=async (name,expr)=>{await wait(expr,name);results.push(name); console.log(name)};
  const click=async selector=>ev('document.querySelector('+JSON.stringify(selector)+').click()');
  const active=id=>'document.querySelector(".views.active")?.id==="'+id+'"';
  await c('Runtime.enable');await c('Page.enable');await c('Network.enable');
  await c('Network.setBlockedURLs',{urls:['https://*','http://www.*']});


 await c('Emulation.setDeviceMetricsOverride',{width:1440,height:1100,deviceScaleFactor:1,mobile:false});
 await c('Page.navigate',{url:target+'#strategy/editor'});
 await check('打开旧空白策略工作区',active('view-strategy')+'&&!!document.querySelector("#workspaceRunStrategy")');
 await ev(`(()=>{const id='desk-strategy-editor-v1';const old=JSON.parse(localStorage.getItem(id));if(!old)throw Error("no workspace");old.state.bar='4H';old.state.custom.baseMode='ema_cross';old.state.custom.native=deskNativeRules.resolve('ema_cross',{emaEntry:3,emaTrend:8,emaBase:20,adxCross:0,atrMin:0,atrMax:100,volumeFloor:0,hold:8,stop:1,target:1.4});if(!old.state.custom.native)throw Error('invalid fixture strategy');localStorage.setItem(id,JSON.stringify(old));})()`);
 await c('Page.reload');
 await check('恢复用于回归的旧工作区配置',active('view-strategy')+'&&!!document.querySelector("#workspaceRunStrategy")');
 await ev('(()=>{const construct=createPixelChart;window.createPixelChart=(host,opt)=>{const c=construct(host,opt);if(host.id!=="workspaceRunChart")return c;globalThis.__checkRefChart=c;const set=c.setData;c.setData=(d,f)=>{globalThis.__checkRefPayload=d;return set(d,f)};return c}})()');
 await click('#workspaceRunStrategy');
 await check('模拟回放生成可调整的原始成交','!!document.querySelector("#workspaceRefTrade option") && !workspaceReplayRefs.hidden && workspaceRunStatus.innerText.includes("已平仓")');
 const baseline=await ev('workspaceRunStatus.innerText'),baseText=await ev('workspaceRefPair.innerText');
 const pick=await ev('workspaceRefTrade.value');const i=Number(pick.split('@')[1]);assert(Number.isFinite(i));



const dragBar=await ev('(()=>{const t=__checkRefPayload.trades.at(-1);return t&&[t.entryTime,t.exitTime,String(t.side)+"@"+t.entryTime]})()');
 assert(dragBar&&dragBar[1]>dragBar[0]);
 const tick=4*3600000,[ent,ex,key]=dragBar;
 const exprKey=JSON.stringify(key);
 const chart='workspaceRunChart.querySelector(".px-plot")';
 await ev('__checkRefChart.focusTime('+ent+');'+chart+'.scrollIntoView({block:"center"})');await nap(350);
 const view=await ev('__checkRefChart.view()');
 const position=async (ts,dy=0,dx=0)=>ev('(()=>{const q='+chart+',g=q.__editGeometry,r=q.getBoundingClientRect(),b=__checkRefPayload.bars.findIndex(v=>v.ts==='+ts+');if(b<g.start||b>=g.end)return null;return [r.left+(g.x(b)+'+dx+')*r.width/q.offsetWidth,r.top+(g.y(__checkRefPayload.bars[b].c)+'+dy+')*r.height/q.offsetHeight]})()');
 const handle=async (id,part)=>ev('(()=>{const q='+chart+';return q.__editHandles?.find(x=>x.ref.id==='+JSON.stringify(id)+'&&x.ref.part==='+JSON.stringify(part)+')??null})()');
 const marker=async(id,part,mode)=>{await nap(250);await ev(chart+'.scrollIntoView({block:"center"})');const h=await handle(id,part);assert(h, id+' '+part);
  return ev('(()=>{const q='+chart+',r=q.getBoundingClientRect();return [r.left+'+(mode==='point'?h.cx:h.label?(h.label.left+h.label.right)/2:h.cx)+'*r.width/q.offsetWidth,r.top+'+(mode==='point'?h.fillY:h.label?(h.label.top+h.label.bottom)/2:h.cy)+'*r.height/q.offsetHeight]})()');
 };
 const m=async(type,xy,button='left')=>{assert(xy);return c('Input.dispatchMouseEvent',{type,x:xy[0],y:xy[1],button,buttons:type==='mouseReleased'?0:button==='left'?1:button==='right'?2:0,...(type==='mouseMoved'?{}:{clickCount:1})})};
 const gesture=async(from,to,release=true)=>{
  await m('mouseMoved',from,'none');assert.equal(await ev(chart+'.style.cursor'),'grab');
  await m('mousePressed',from);await m('mouseMoved',to);
  if(release)await m('mouseReleased',to);
 };
 const markerAt=(id,part,ts)=>chart+'.__editHandles?.some(x=>x.ref.id==='+JSON.stringify(id)+'&&x.ref.part==='+JSON.stringify(part)+'&&x.ref.ts==='+ts+')';
 const menu=()=>chart+'.querySelector(".px-tag-menu")';
 const option=async text=>{await wait('!'+menu()+'.hidden&&'+menu()+'.textContent.includes('+JSON.stringify(text)+')',text);await ev('Array.from('+menu()+'.querySelectorAll("button")).find(x=>x.textContent.includes('+JSON.stringify(text)+')).click()');await nap(170);};
 const tap=async (xy,button='left')=>{await m('mousePressed',xy,button);await m('mouseReleased',xy,button);};
 const source=await marker(key,'entry','point'),dest=await position(ent-tick,-29,1.5);
 await gesture(source,dest);
 await check('原开仓标记移动且不留下重复标记',markerAt(key,'entry',ent-tick)+'&&!'+markerAt(key,'entry',ent));
 const moved=await marker(key,'entry','point');
 assert(Math.hypot(moved[0]-dest[0],moved[1]-dest[1])<2.5,JSON.stringify({moved,dest}));
 assert.deepEqual(await ev('__checkRefChart.view()'),view);results.push('松开点决定时间和价格，不强制吸到蜡烛线上');
 await gesture(await marker(key,'exit'), await position(ent-tick));
 await check('拖动平仓不能跨过开仓','workspaceRefStatus.innerText.includes("平仓必须在开仓之后")');
 await gesture(await marker(key,'exit'), await position(ex-tick,16));
 await check('原平仓标记同步移动且原地消失',markerAt(key,'exit',ex-tick)+'&&!'+markerAt(key,'exit',ex));
 const drop=await position(ex);
 await gesture(await marker(key,'exit','point'),drop,false);
 await c('Input.dispatchKeyEvent',{type:'keyDown',key:'Escape',code:'Escape',windowsVirtualKeyCode:27});
 await c('Input.dispatchKeyEvent',{type:'keyUp',key:'Escape',code:'Escape',windowsVirtualKeyCode:27});
 await m('mouseReleased',drop);
 await check('Esc 恢复正在拖的原标记',markerAt(key,'exit',ex-tick));
 await gesture(await marker(key,'exit','point'), await position(ex));
 await check('已移动的原标记可以再次拖动',markerAt(key,'exit',ex));
 await click('#workspaceInferRef');
 await check('直接拖动的参考点参与推算','!!document.querySelector("#workspaceRefProposal") && workspaceRefProposal.textContent.includes("参考 1 笔")');
 await tap(await marker(key,'exit','point'),'right');await option('删除平仓（保留开仓）');
 await check('可单独删平仓，保留开仓图标','!'+markerAt(key,'exit',ex)+'&&'+markerAt(key,'entry',ent-tick));
 const tuned=await ev('(()=>{const h=__negativeReview,{c,result}=h.current(),orig=deskNativeRules.resolve("ema_cross",{...c.cfg.native,stop:20,target:30,hold:4,trendExit:0}),make=p=>({...c.cfg,native:{...orig,...p}}),cfg=make({}),a=deskReplay(c.bars,[],{...cfg,researchStart:result.first}),tr=a.trades.find(x=>x.reason==="持仓超时");if(!tr)throw Error("need time exit fixture");const sample={...c,cfg,originals:new Map(a.trades.map(x=>[x.side+"@"+x.entryTime,x]))},fields=deskNativeRules.fields("ema_cross"),proof=h.fit(sample,[{part:"exit",side:tr.side,entry:tr.entryTime,exit:tr.exitTime,reason:tr.reason}],[],make,fields,orig,"ema_cross",{});const r=proof.patch&&deskReplay(c.bars,[],{...make(proof.patch),researchStart:result.first}), kept=r?.trades.find(x=>x.entryTime===tr.entryTime&&x.side===tr.side);return [proof.previous,proof.matched,proof.patch?.hold,proof.patch?.stop??orig.stop,kept?.exitTime>tr.exitTime,r?.firstTs===a.firstTs&&r?.lastTs===a.lastTs];})()');
 assert.equal(tuned[0],0);assert.equal(tuned[1],1);assert(tuned[2]>4);assert.deepEqual(tuned.slice(3),[20,true,true]);results.push('固定行情实跑：仅删平仓也能提高持仓时限，保留原开仓，不动止损');
 await check('删平仓出现一条独立反例','workspaceRefNegatives.textContent.includes("开仓 0 个 · 平仓 1 个")');
 await click('#workspaceInferRef');
 await check('仅删平仓也参与推算，有结果或明确告知无合适参数','(document.querySelector("#workspaceRefNegativeFit")?.innerText.includes("原开仓仍在") || workspaceRefStatus.innerText.includes("已纳入 1 个删除反例")) && workspaceRunStatus.innerText==='+JSON.stringify(baseline));
 await click('#workspaceRefUndo');await check('撤销可恢复原平仓且移除反例',markerAt(key,'exit',ex)+' && !document.querySelector("#workspaceRefNegatives")');
 await tap(await marker(key,'entry','point'),'right');await option('删除开仓与对应平仓');
 await check('删除原模拟开仓只记一个开仓反例','workspaceRefNegatives.textContent.includes("开仓 1 个 · 平仓 0 个")');
 await click('#workspaceInferRef');
 await check('仅删原开仓也参与推算且不直接修改结果','(document.querySelector("#workspaceRefNegativeFit")?.innerText.includes("符合删除要求") || workspaceRefStatus.innerText.includes("已纳入 1 个删除反例")) && workspaceRunStatus.innerText==='+JSON.stringify(baseline));
 await click('#workspaceRefUndo');await check('撤销删开仓清除对应反例','!document.querySelector("#workspaceRefNegatives")');
 await ev(chart+'.scrollIntoView({block:"center"})');await nap(200);
 const addTs=ent-3*tick,closeTs=ent+2*tick;
 const clearChartPoint=async stamp=>ev('(()=>{const q='+chart+',g=q.__editGeometry,r=q.getBoundingClientRect(),b=__checkRefPayload.bars.findIndex(v=>v.ts==='+stamp+');const px=g.x(b);const py=[100,145,190,230,260,290].find(y=>q.__editHandles.every(h=>Math.hypot(px-h.cx,y-h.cy)>20&&Math.hypot(px-h.cx,y-h.fillY)>20&&!(h.label&&px>=h.label.left-4&&px<=h.label.right+4&&y>=h.label.top-4&&y<=h.label.bottom+4)));return [r.left+px*r.width/q.offsetWidth,r.top+py*r.height/q.offsetHeight]})()');
 await tap(await clearChartPoint(addTs));await option('添加开多');
 const added=await ev('workspaceRefTrade.value');assert(added.startsWith('added-'));
 await check('可在任意价位添加开多标记',markerAt(added,'entry',addTs));
 await ev(chart+'.scrollIntoView({block:"center"})');
 const addMenuPt=await ev('(()=>{const q='+chart+',g=q.__editGeometry,r=q.getBoundingClientRect(),b=__checkRefPayload.bars.findIndex(v=>v.ts==='+closeTs+');const px=g.x(b);const py=[80,120,170,210,240,270].find(y=>q.__editHandles.every(h=>Math.hypot(px-h.cx,y-h.cy)>16&&Math.hypot(px-h.cx,y-h.fillY)>16&&!(h.label&&px>=h.label.left-4&&px<=h.label.right+4&&y>=h.label.top-4&&y<=h.label.bottom+4)));return [r.left+px*r.width/q.offsetWidth,r.top+py*r.height/q.offsetHeight]})()');

 await tap(addMenuPt);await option('添加平多');
 await check('可给新开仓添加配对平仓',markerAt(added,'exit',closeTs));
 await click('#workspaceInferRef');
 await check('新增成对标记也纳入参数推算','!!document.querySelector("#workspaceRefProposal")&&workspaceRefProposal.textContent.includes("参考 2 笔")');
 await tap(await marker(added,'entry','point'),'right');await option('删除开仓与对应平仓');
 await check('删除开仓会同时移除对应平仓','!'+markerAt(added,'entry',addTs)+'&&!'+markerAt(added,'exit',closeTs));
 await check('取消手工新增交易不伪造模拟成交反例','!document.querySelector("#workspaceRefNegatives")');
 assert.equal(await ev('workspaceRunStatus.innerText'),baseline);results.push('移动添加删除均不修改原先模拟结果');
 for(let j=0;j<6;j++)await click('#workspaceRefUndo');
 await ev('workspaceRefTrade.value='+JSON.stringify(pick)+';workspaceRefTrade.dispatchEvent(new Event("change"))');


 await click('#workspaceMoveExit');
 await check('回放图上移动模式及精确输入可用','workspaceMoveExit.getAttribute("aria-pressed")==="true" && !!document.querySelector("#workspaceRefTime")');
 const move=async stamp=>{const bar=await ev('(async()=>{const r=await (await fetch("/api/replay-candles?bar=4H")).json();return r.candles.find(x=>x.ts==='+stamp+');})()');assert(bar,'fixture missing '+stamp);await ev('workspaceRefTime.value='+JSON.stringify(new Date(stamp+28800000).toISOString().slice(0,16))+';workspaceRefPrice.value='+JSON.stringify(bar.c.toFixed(2)));await click('#workspaceRefCommit')};
 await move(i);
 await check('拒绝把平仓放在同一根开仓 K 线上','workspaceRefStatus.innerText.includes("平仓必须在开仓之后")');
 await move(i+3*4*3600000);
 await check('可移动模拟平仓到新价位','workspaceRefStatus.innerText.includes("参考平仓已移") && workspaceRefPair.innerText.includes("参考")');
 assert.equal(await ev('workspaceRunStatus.innerText'),baseline);results.push('移点不改原成交和回报');
 await click('#workspaceMoveEntry');await move(i-4*3600000);
 await check('可移动模拟开仓到另外的已收盘 K 线','workspaceRefStatus.innerText.includes("参考开仓已移")');
 await click('#workspaceMoveEntry');
 await ev('workspaceRunChart.querySelector(".px-plot").scrollIntoView({block:"center"})');await nap(250);
 function chartPoint(ts){const a=__checkRefPayload,g=__checkRefChart.view(),q=workspaceRunChart.querySelector('.px-plot'),r=q.getBoundingClientRect(),pts=a.bars.slice(g.start,g.end);
 const k=a.bars.findIndex(x=>x.ts===ts);if(k<g.start||k>=g.end)throw Error('target not visible');
 let lo=Math.min(...pts.map(x=>x.l)),hi=Math.max(...pts.map(x=>x.h));
 const inside=new Map(a.bars.map((v,i)=>[v.ts,i])),tr=[...a.trades,...(a.position?[a.position]:[])].filter(x=>inside.get(x.entryTime)<g.end&&(inside.get(x.exitTime)??a.bars.length-1)>=g.start);
 for(const ln of a.lines||[])for(const v of ln.values.slice(g.start,g.end))if(Number.isFinite(v)){lo=Math.min(lo,v);hi=Math.max(hi,v);}
 for(const row of tr)for(const v of [row.entry,row.stop,row.target,row.exit])if(Number.isFinite(v)){lo=Math.min(lo,v);hi=Math.max(hi,v);}
 const bottom=r.height-25,split=bottom-((a.studies?.length||0)*100||65),inset=tr.length?42:18,dx=(r.width-(r.width<540?64:78)-6)/(g.end-g.start+1);
 const target=a.bars[k],v=(target.h+target.l)/2,x=Math.round(6+(k-g.start+.65)*dx),y=Math.round(inset+(hi-v)*(split-2*inset)/Math.max(.1,hi-lo));
 return [r.left+x,r.top+y];}
 const xy=await ev('('+chartPoint.toString()+')('+(i-4*3600000)+')');
 await c('Input.dispatchMouseEvent',{type:'mousePressed',x:xy[0],y:xy[1],button:'left',buttons:1,clickCount:1});
 await c('Input.dispatchMouseEvent',{type:'mouseReleased',x:xy[0],y:xy[1],button:'left',buttons:0,clickCount:1});
 await check('鼠标点回放蜡烛打开移点确认菜单','!workspaceRunChart.querySelector(".px-tag-menu").hidden && workspaceRunChart.querySelector(".px-tag-menu").textContent.includes("确认移动参考开仓")');
 await click('#workspaceRunChart .px-tag-menu button');
 await check('图上点选后转换为参考位置','workspaceRefStatus.innerText.includes("参考开仓已移")');
 await click('#workspaceInferRef');
 await check('新开平仓时间推断持仓参数','!!document.querySelector("#workspaceRefProposal") && workspaceRefProposal.innerText.includes("4") && workspaceRefProposal.innerText.includes("单样本")');
 assert.equal(await ev('JSON.parse(localStorage.getItem("desk-strategy-editor-v1")).state.custom.native.hold'),8);

 await check('候选阶段只展示参数差异且不写草稿','workspaceRefProposal.innerText.includes("候选未应用") && workspaceRefProposal.querySelector("li") && workspaceAppliedRef.hidden');
 await ev("window.__originalStorageSet=Storage.prototype.setItem;Storage.prototype.setItem=function(k,v){if(k==='desk-strategy-editor-v1')throw Error('forced write failure');return window.__originalStorageSet.call(this,k,v)};");
 await click('#workspaceApplyRef');
 await check('写盘失败时保留候选和原草稿','workspaceRefStatus.innerText.includes("未能写入草稿") && !!document.getElementById("workspaceApplyRef") && workspaceAppliedRef.hidden');
 assert.equal(await ev('JSON.parse(localStorage.getItem("desk-strategy-editor-v1")).state.custom.native.hold'),8);
 await ev("Storage.prototype.setItem=window.__originalStorageSet");
 await click('#workspaceApplyRef');
 await check('确认后只写入空白草稿','JSON.parse(localStorage.getItem("desk-strategy-editor-v1")).state.custom.native.hold===4');

 await check('应用凭证显示持仓规则前后值','!workspaceAppliedRef.hidden && workspaceAppliedRef.innerText.includes("原值") && workspaceAppliedRef.innerText.includes("已应用") && workspaceAppliedRef.innerText.includes("8") && workspaceAppliedRef.innerText.includes("4")');
 await check('只在同片段完成后显示回放对照','workspaceApplyState.innerText.includes("同片段回放均已更新") && workspaceApplyOutcome.innerText.includes("本片段") && !!workspaceApplyWindow');
 const receipt=await ev('JSON.parse(localStorage.getItem("desk-legacy-replay-apply-v1"))');
 assert.equal(receipt.before.first,receipt.after.first);assert.equal(receipt.before.last,receipt.after.last);
 assert.ok(receipt.before.ledger && receipt.after.ledger);assert.equal(receipt.status,'done');
 results.push('应用前后比较采用相同开始与截止');
 await check('默认看到新模拟成交，没有参考覆盖','workspaceShowActual.getAttribute("aria-pressed")==="true" && __checkRefPayload.fillOverrides.size===0');
 await click('#workspaceShowReference');
 await check('切回参考点，原移动标记仍保存','workspaceShowReference.getAttribute("aria-pressed")==="true" && __checkRefPayload.fillOverrides.size>0');
 await check('应用后回放仍独立于参考点','!workspaceReplayRefs.hidden && workspaceRefPair.innerText.includes("参考")');
 await check('参数应用后同区间回放重新计算','workspaceRunStatus.innerText.includes("手动修改入场与风控会同步回放")'); await click('#workspaceRefUndo');await check('可撤销最近一次移点','workspaceRefStatus.innerText.includes("已撤销")');

 await c('Page.reload',{});
 await check('刷新后默认折叠且不假装这次已运行','!!document.getElementById("workspaceAppliedRef") && !workspaceAppliedRef.hidden && !workspaceAppliedRef.open && workspaceApplyState.innerText.includes("本次打开尚未显示") && workspaceApplyDetails.textContent.includes("4")');
 await click('#workspaceApplyState');
 await check('点标题可展开对照','workspaceAppliedRef.open && workspaceApplyOutcome.offsetHeight>0');
 await click('#workspaceApplyState');
 await check('点标题可折叠对照，不影响运行入口','!workspaceAppliedRef.open && !workspaceRunStrategy.disabled && workspaceApplyOutcome.offsetHeight===0');
 await click('#workspaceApplyState');
 await click('#workspaceEditAppliedParams');
 await check('可从对照进入当前草稿的入场与风控','JSON.parse(localStorage.getItem("desk-strategy-editor-v1")).state.pane===1 && document.activeElement.id==="riskChooseNative" && document.querySelector("#desk-native-hold").offsetHeight>0');
 await ev('(()=>{const el=document.getElementById("desk-native-hold");el.value="6";el.dispatchEvent(new Event("input",{bubbles:true}));el.dispatchEvent(new Event("change",{bubbles:true}));})()');
 await check('实际修改持仓值写入草稿但不改旧对照','JSON.parse(localStorage.getItem("desk-strategy-editor-v1")).state.custom.native.hold===6 && workspaceApplyState.textContent.includes("当前草稿后来又有修改") && workspaceApplyDetails.querySelector("tbody tr").textContent.includes("4")');
 await ev('window.confirm=()=>false');
 await click('#newStrategyBlank');
 await check('取消新建保留原草稿和对照','!workspaceAppliedRef.hidden && JSON.parse(localStorage.getItem("desk-strategy-editor-v1")).state.replayDraftId==='+JSON.stringify(receipt.draftId));
 await ev('window.confirm=()=>true');
 await click('#newStrategyBlank');
 await check('同周期新建空白后隐藏旧对照、清空回放','workspaceAppliedRef.hidden && !workspaceAppliedRef.open && workspaceRunChart.hidden && JSON.parse(localStorage.getItem("desk-strategy-editor-v1")).state.replayDraftId!=='+JSON.stringify(receipt.draftId));
 await c('Page.reload',{});
 await check('刷新后新草稿仍不显示旧记录','!!document.getElementById("workspaceAppliedRef") && workspaceAppliedRef.hidden && workspaceRunChart.hidden');
 const counts=await ev('(()=>{const r=__negativeReview,base={side:1,entryTime:10,exitTime:20,reason:"持仓超时"},row={side:-1,entryTime:30,exitTime:40};const ctx={edits:new Map([["sim",{entry:null,exit:null,rejectExit:true}],["added-1",{entry:null}],["short",{exit:null,rejectExit:true}]]),exemplars:new Map([["sim",base],["short",row]]),originals:new Map()};const neg=r.points(ctx),score=x=>r.score(x,null,neg,[],[],1).negative;return [neg.map(x=>x.part),score([base,row]),score([]),score([{...row,exitTime:39}]),score([{...row,exitTime:41}])];})()');
 assert.deepEqual(counts,[['entry','exit'],0,1,1,2]);results.push('删开仓不双计平仓，删平仓不能靠删除原开仓或提前平仓取巧');
 assert.deepEqual(posts,[]);assert.deepEqual(jsErrors,[]);
 console.log(JSON.stringify({passed:results.length,results}));
 ws.close();
 }finally {child.kill();server.closeAllConnections();server.close()}
})().catch(e=>{console.error(e);process.exitCode=1});


