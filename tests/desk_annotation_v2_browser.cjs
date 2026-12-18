const fs=require('node:fs'),http=require('node:http'),os=require('node:os'),path=require('node:path'),{spawn}=require('node:child_process'),assert=require('node:assert/strict');
const html=Buffer.from(fs.readFileSync(process.argv[2],'utf8')
.replace('      geometry={w,h,left,right,split,bottom,start,end,x,y,index,dx,price:', '      geometry=plot.__v2g={w,h,left,right,split,bottom,start,end,x,y,index,dx,price:')
.replace('          markLayout={geometry,anchors};','          markLayout={geometry,anchors};plot.__v2a=anchors;')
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



 await c('Emulation.setDeviceMetricsOverride',{width:1440,height:1050,deviceScaleFactor:1,mobile:false});
 await c('Page.navigate',{url:target+'#strategy/editor'});
 await check('V2 页面启动，默认选择','document.querySelector("#workspaceAnnotationV2 [data-v2-mode=select]")?.getAttribute("aria-pressed")==="true"');
 const p='document.querySelector("#workspaceAnnotationV2")',plot='document.querySelector("#view-strategy .v2-anno + * .px-plot")||Array.from(document.querySelectorAll("#view-strategy .px-plot")).find(q=>!q.closest("#workspaceRunChart")&&q.clientWidth>0)';
 await check('上方共享 K 线已载入','('+plot+')?.__v2g?.end>250');
 const key=await ev('Object.keys(localStorage).find(k=>k.startsWith("desk-annotation-v2:")&&!k.endsWith(":legacy-backup"))');
 const stored='JSON.parse(localStorage.getItem('+JSON.stringify(key)+'))',obj=stored+'.objects';
 const rawDraft=()=>ev('JSON.parse(localStorage.getItem("desk-strategy-editor-v1")).state.custom');
 const baseline=await rawDraft();
 const q='('+plot+')';
 const fit=async()=>{await ev(q+'.scrollIntoView({block:"center"})');await nap(170)};
 const point=async (from,y)=>{await fit();return ev('(()=>{const p='+q+',g=p.__v2g,r=p.getBoundingClientRect();return [r.left+g.x(g.end-'+from+'),r.top+'+y+',g.end-'+from+',g.price('+y+')];})()')};
 const pos=async id=>{await fit();return ev('(()=>{const p='+q+',r=p.getBoundingClientRect();const a=(p.__v2a||[]).find(x=>x.mark.moveRef.id==='+JSON.stringify(id)+');if(!a)return null;return [r.left+a.cx,r.top+a.cy]})()')};
 const action=async(type,p,button='left')=>{assert(p);return c('Input.dispatchMouseEvent',{type,x:p[0],y:p[1],button,buttons:type==='mouseReleased'?0:button==='left'?1:button==='right'?2:0,...(type==='mouseMoved'?{}:{clickCount:1})})};
 const tap=async (p,button='left')=>{await action('mousePressed',p,button);await action('mouseReleased',p,button)};
 const drag=async(from,to)=>{await action('mousePressed',from);await action('mouseMoved',to);await action('mouseReleased',to);await nap(200)};
 const opt=async text=>{const x=q+'.querySelector(".px-tag-menu")';await wait('!'+x+'.hidden&&'+x+'.textContent.includes('+JSON.stringify(text)+')',text);await ev('Array.from('+x+'.querySelectorAll("button")).find(b=>b.textContent.includes('+JSON.stringify(text)+')).click()');await nap(130)};
 const mode=async m=>click('[data-v2-mode='+m+']');
 await tap(await point(20,175));
 await check('选择模式点击空白不创建标注',obj+'.length===0');
 await mode('trade');await tap(await point(30,155));await opt('开多');
 const first=(await ev(obj))[0];assert(first?.id);
 await tap(await point(20,240));await opt('平多');
 const pair=await ev(obj);assert.equal(pair.length,2);assert.equal(pair[0].tradeId,pair[1].tradeId);
 await check('开多与平多配对且未填成本不伪造金额',p+'.querySelector("#v2AnnoDetail").textContent.includes("净盈亏 未配置")');
 await mode('select');const pt=await point(33,202);
 await c('Input.dispatchMouseEvent',{type:'mouseWheel',x:pt[0],y:pt[1],deltaX:0,deltaY:-110});
 await nap(180);
 const drop=await point(29,187);await drag(await pos(first.id),drop);
 const after=(await ev(obj)).find(a=>a.id===first.id);assert.equal(after.tradeId,first.tradeId);
 assert.notEqual(after.price,first.price);
 const landed=await pos(first.id);assert(Math.hypot(landed[0]-drop[0],landed[1]-drop[1])<2.1,JSON.stringify({landed,drop}));
 results.push('滚轮缩放后拖原 ID，标记落在松开坐标');
 await click('#v2AnnoUndo');await check('撤销恢复相同 ID 的旧坐标',obj+'.some(a=>a.id==='+JSON.stringify(first.id)+'&&a.price==='+first.price+')');
 await click('#v2AnnoRedo');await check('重做恢复新坐标',obj+'.some(a=>a.id==='+JSON.stringify(first.id)+'&&a.price==='+after.price+')');
 await tap(await pos(pair[1].id),'right');await opt('仅删除此事件');
 await check('只删平仓，保留未完成开仓',obj+'.length===1&&'+obj+'[0].id==='+JSON.stringify(first.id));
 await click('#v2AnnoUndo');await check('撤销删除恢复配对',obj+'.length===2');
 await mode('market');
 await ev('(()=>{const e='+p+'.querySelector("select[aria-label=行情几何]");e.value="rectangle";e.dispatchEvent(new Event("change"))})()');
 await drag(await point(17,132),await point(12,190));
 const region=(await ev(obj)).find(o=>o.type==='market');assert(region&&region.priceLow<region.priceHigh&&region.startTime<region.endTime);
 await mode('select');await drag(await pos(region.id),await point(12,210));
 const r2=(await ev(obj)).find(o=>o.id===region.id);assert(r2.startTime!==region.startTime&&Math.abs((r2.priceHigh-r2.priceLow)-(region.priceHigh-region.priceLow))<1e-6);
 results.push('框选矩形可整体拖动，范围宽高保留');
 await mode('custom');await ev('Array.from('+p+'.querySelectorAll("button")).find(b=>b.textContent==="新建类型").click()');
 await ev('document.querySelector("#v2AnnoType input[aria-label=类型名称]").value="秋月形态";document.querySelector("#v2AnnoType").requestSubmit()');
 await check('自定义类型不需要改代码',stored+'.types.some(t=>t.name==="秋月形态")');
 await tap(await point(7,155));await opt('添加秋月形态');
 await check('自定义点和交易、行情独立保存',obj+'.some(o=>o.type==="custom")');
 assert.deepEqual(await rawDraft(),baseline);results.push('标注不会修改策略参数');
 await c('Page.reload');
 await check('刷新恢复全部数据且回到选择模式',obj+'.length===4&&document.querySelector("[data-v2-mode=select]")?.getAttribute("aria-pressed")==="true"');
 await check('刷新后已加载图表','('+plot+')?.__v2g?.end>250');
 const prior=await ev(obj);
 await ev('globalThis.__realSet=Storage.prototype.setItem;Storage.prototype.setItem=function(k,v){if(k==='+JSON.stringify(key)+')throw Error("测试写入失败");return __realSet.call(this,k,v)}');
 const old=await pos(first.id);
 const priorAnchor=await ev(q+'.__v2a.find(a=>a.mark.moveRef.id==='+JSON.stringify(first.id)+')');
 await drag(old,await point(36,200));
 await check('写入失败展示提示',p+'.querySelector("#v2AnnoStatus").textContent.includes("保存失败")');
 assert.deepEqual(await ev(obj),prior);await pos(first.id);const reverted=await ev(q+'.__v2a.find(a=>a.mark.moveRef.id==='+JSON.stringify(first.id)+')');assert.equal(reverted.cx,priorAnchor.cx);assert.equal(reverted.cy,priorAnchor.cy);results.push('写入失败位置与持久数据不变');
 await ev('Storage.prototype.setItem=__realSet');
 const selectValue=async (name,value)=>ev('(()=>{const e='+p+'.querySelector("select[aria-label="+JSON.stringify('+JSON.stringify(name)+')+"]");e.value='+JSON.stringify(value)+';e.dispatchEvent(new Event("change"));})()');
 const title=async text=>ev('Array.from('+p+'.querySelectorAll("button")).find(b=>b.textContent==='+JSON.stringify(text)+').click()');
 await tap(await pos(first.id));await title('编辑属性');
 await ev('document.querySelector("#v2AnnoEdit input[aria-label=备注]").value="编辑已保存";document.querySelector("#v2AnnoEdit").requestSubmit()');
 await check('属性编辑写入同一个标注ID',obj+'.some(x=>x.id==='+JSON.stringify(first.id)+'&&x.attributes.note==="编辑已保存")');
 await selectValue('研究项目','@new');
 await check('创建空项目不会继承旧标注',p+'.querySelector("#v2AnnoList summary").textContent.includes("0 个")');
 await selectValue('研究项目',key.slice('desk-annotation-v2:'.length));
 await check('切回旧项目恢复自己的标注',p+'.querySelector("#v2AnnoList summary").textContent.includes("4 个")');
 await mode('market');
 await check('行情模式提供规范中的六类', 'Array.from('+p+'.querySelector("select[aria-label=行情类型]").options).map(o=>o.value).join(",")==="上涨,下跌,震荡,突破,回踩,反转"');
 await selectValue('行情几何','price');
 await drag(await point(19,125),await point(19,173));
 await check('单根价格范围保留同一时间和不同价格边界',obj+'.some(x=>x.geometry==="rectangle"&&x.startTime===x.endTime&&x.priceLow<x.priceHigh)');
 await click('#v2AnnoUndo');
 await selectValue('行情几何','range');
 await drag(await point(19,170),await point(12,170));
 await check('可画多根时间区间且不伪造价格上下界',obj+'.some(x=>x.geometry==="range"&&x.startTime<x.endTime&&x.priceLow===undefined)');
 await click('#v2AnnoUndo');
 await c('Emulation.setDeviceMetricsOverride',{width:1120,height:940,deviceScaleFactor:1,mobile:false});await nap(330);
 const resized=await pos(first.id);assert(resized);
 const at=await ev(q+'.__v2a.find(a=>a.mark.moveRef.id==='+JSON.stringify(first.id)+')');
 assert.equal(at.mark.ts,after.startTime);assert.equal(at.mark.price,after.price);results.push('尺寸变化不改变时间与价格');


 const dataModel=await ev('('+function(){
  const m=deskAnnotationV2,store=new Map(),io={getItem:k=>store.get(k)??null,setItem:(k,v)=>store.set(k,v)};
  const point=(ts,side,price)=>({ts,price,side,offset:0});
  const old={name:'归档',trades:[{id:17,key:'4H|recent',entry:point(5,1,100),exit:point(10,1,120)},{id:21,key:'4H|recent',entry:point(15,-1,130)}],rejects:[{bar:'4H',ts:20,side:1,price:100}]};
  const a=m.open(io,'legacy',old,()=>{}),b=m.open(io,'legacy',old,()=>{}),other=m.open(io,'other',{trades:[],rejects:[]},()=>{});
  const source=JSON.parse(store.get('desk-annotation-v2:legacy:legacy-backup'));
  const orphan=a.data.objects.find(x=>x.tradeId==='legacy-legacy-21');
  const wrongSide=a.act(d=>{d.objects[1].side='short'});
  const beforeEntry=a.act(d=>{d.objects[1].startTime=0});
  const duplicate=a.act(d=>{d.objects.push({...d.objects[1],id:'duplicate'})});
  const configured=m.derived({startTime:0,side:'short',price:120,attributes:{quantity:2,fee:1,slippage:1,risk:5}},{startTime:3600000,price:110,attributes:{fee:1,slippage:1}});
  return {migrate:a.data.objects.length===4&&a.data.objects[0].price===100&&a.data.objects[1].tradeId===a.data.objects[0].tradeId&&source.trades.length===2,idem:JSON.stringify(a.data)===JSON.stringify(b.data),isolated:other.data.objects.length===0,invalid:!wrongSide&&!beforeEntry&&!duplicate,incomplete:m.derived(orphan,null).pnl===null,short:configured.pnl===16&&configured.rr===2&&configured.duration===3600000};
 }.toString()+')()');
 for(const [k,v] of Object.entries(dataModel)){assert.equal(v,true,k);results.push('数据验收：'+k)}

 await ev('('+async function(){
   const draft=JSON.parse(localStorage.getItem('desk-strategy-editor-v1'));
   delete draft.state.v2ProjectId;
   const candles=(await (await fetch('/api/replay-candles?bar='+draft.state.bar)).json()).candles;
   const one=candles.at(-15),two=candles.at(-11);
   const point=(x,side)=>({ts:x.ts,price:x.c,values:{},availableTs:x.ts-1,...(side?{side}:{})});
   draft.state.markedTrades=[{id:172,key:draft.state.bar+'|recent',entry:point(one,1),exit:point(two),closeOrder:173}];
   localStorage.setItem('desk-strategy-editor-v1',JSON.stringify(draft));
 }.toString()+')()');
 await c('Page.reload');
 await check('浏览器实测旧标注迁移且保存原草稿备份','Object.keys(localStorage).some(k=>k.startsWith("desk-annotation-legacy-backup-v2:")&&JSON.parse(localStorage[k]).state.markedTrades[0].id===172)&&Object.keys(localStorage).some(k=>k.startsWith("desk-annotation-v2:legacy-draft-")&&!k.endsWith(":legacy-backup")&&JSON.parse(localStorage[k]).objects.filter(a=>a.tradeId?.endsWith("-legacy-172")).length===2)');
 for(const [route,id] of [['home','view-home'],['strategy','view-strategy'],['backtest/replay','view-trade-review'],['backtest','view-backtest'],['paper','view-paper'],['models/brownian','view-brownian'],['models/residual','view-residual']]){
  await ev('location.hash='+JSON.stringify('#'+route));
  await check('原页面路由：'+route,active(id));
 }
 assert.deepEqual(posts,[]);assert.deepEqual(jsErrors,[]);results.push('无账户写入和浏览器异常');
 console.log(JSON.stringify({passed:results.length,results}));ws.close();

 }finally {child.kill();server.closeAllConnections();server.close()}
})().catch(e=>{console.error(e);process.exitCode=1});


