/* Public GitHub Pages market data only. Never intercept a real workbench backend. */
(()=>{
'use strict';
const loopback=location.hostname==='127.0.0.1'||location.hostname==='localhost';
if(!(location.hostname.endsWith('.github.io')&&location.protocol==='https:'||loopback&&location.port==='8080'))return;
const http=window.fetch.bind(window),instId='BTC-USDT-SWAP';
const frames={'5m':300000,'15m':900000,'30m':1800000,'1H':3600000,'2H':7200000,'4H':14400000,'6Hutc':21600000,'12Hutc':43200000,'1Dutc':86400000};
const publicFeed='https://raw.githubusercontent.com/Cyashbsxj/Btc-Tranding/market-data/market/okx-btc-swap.json';
const localFeed=new URL('market/okx-btc-swap.json',location.href).href;
const routes=new Set(['/api/candles','/api/replay-candles','/api/market']);
const latest=new Map(),status=new Map(),inflight=new Map();
let snapshot,readSnapshot;
window.deskPagesMarket={status:bar=>status.get(bar)||null};
const timed=(ms,signal)=>signal?AbortSignal.any([signal,AbortSignal.timeout(ms)]):AbortSignal.timeout(ms);
const key=(input)=>typeof input==='string'?new URL(input,location.href):null;
function candles(rows,bar,closed=false,after=null){
 const out=new Map(),step=frames[bar],now=Date.now();
 for(const v of Array.isArray(rows)?rows:[]){
  const a=Array.isArray(v)?{ts:+v[0],o:+v[1],h:+v[2],l:+v[3],c:+v[4],v:+v[5],closed:String(v[8])==='1'}:v;
  if(!a||!Number.isSafeInteger(a.ts)||a.ts<=0||a.ts%step||a.ts>now+30000||after!==null&&a.ts>=after||typeof a.closed!=='boolean')continue;
  if(![a.o,a.h,a.l,a.c,a.v].every(Number.isFinite)||Math.min(a.o,a.h,a.l,a.c)<=0||a.v<0||a.l>Math.min(a.o,a.c)||a.h<Math.max(a.o,a.c))continue;
  if(closed&&(!a.closed||a.ts+step>now+30000))continue;
  out.set(a.ts,a);
 }
 return [...out.values()].sort((a,b)=>a.ts-b.ts).slice(-300);
}
async function ok(path,params={instId},signal){
 const r=await http('https://www.okx.com/api/v5/'+path+'?'+new URLSearchParams(params),{credentials:'omit',signal:timed(4200,signal)});
 if(!r.ok)throw Error('OKX HTTP '+r.status);
 const j=await r.json();
 if(j.code!=='0'||!Array.isArray(j.data))throw Error('OKX 未返回有效数据');
 return j.data;
}
async function download(url){
 try{
  const r=await http(url,{credentials:'omit',signal:timed(3000)});
  if(!r.ok)return null;
  const j=await r.json(),now=Date.now();
  return j?.schema===1&&j.instId===instId&&Number.isSafeInteger(j.generated)&&j.generated>0&&j.generated<=now+30000&&j.frames&&typeof j.frames==='object'?j:null;
 }catch{return null}
}
function backup(){
 if(snapshot&&Date.now()-snapshot.checked<60000)return Promise.resolve(snapshot.value);
 if(!readSnapshot){
  readSnapshot=Promise.all([download(publicFeed+'?t='+Math.floor(Date.now()/300000)),download(localFeed)])
   .then(all=>{const value=all.filter(Boolean).sort((a,b)=>b.generated-a.generated)[0]??null;snapshot={value,checked:Date.now()};return value})
   .finally(()=>{readSnapshot=null});
 }
 return readSnapshot;
}
function runOnce(id,fn){
 if(!inflight.has(id))inflight.set(id,Promise.resolve().then(fn).finally(()=>inflight.delete(id)));
 return inflight.get(id);
}
async function feed(bar,replay,after,signal){
 const warm=after===null?backup():null;
 try{
  const rows=await ok(after===null?'market/candles':'market/history-candles',{instId,bar,limit:300,...(after!==null?{after}:{})},signal);
  const found=candles(rows,bar,replay,after);
  if(!found.length&&!(after!==null&&rows.length===0))throw Error('OKX 未返回可用 K 线');
  if(after===null){
   const old=latest.get(bar);
   if(found.length&&(!old||found.at(-1).ts>=old.rows.at(-1).ts))latest.set(bar,{rows:found,at:Date.now()});
  }
  return {candles:found,source:'okx',updated:Date.now()};
 }catch(e){
  signal?.throwIfAborted();
  if(after!==null)throw e;
  const archive=await warm;signal?.throwIfAborted();
  const stored=candles(archive?.frames?.[bar],bar,true),cached=latest.get(bar),cachedRows=candles(cached?.rows,bar,true);
  const useCache=cachedRows.length&&(!stored.length||cachedRows.at(-1).ts>=stored.at(-1).ts);
  const rows=useCache?cachedRows:stored;
  if(!rows.length)throw Error('无法连接 OKX，且当前周期没有备用行情。');
  const closedAt=rows.at(-1).ts+frames[bar];
  if(replay&&Date.now()-closedAt>2*frames[bar]+120000)throw Error('公开行情已过期，暂停按「近期」推演。请稍后重试或换本机版。');
  return {candles:rows,source:useCache?'cache':'snapshot',updated:useCache?cached.at:archive.generated};
 }
}
async function market(signal){
 const warm=backup();
 try{
  const [ticker,funding,oi]=await Promise.all([ok('market/ticker',{instId},signal),ok('public/funding-rate',{instId},signal).catch(()=>[]),ok('public/open-interest',{instType:'SWAP',instId},signal).catch(()=>[])]);
  if(!(Number(ticker[0]?.last)>0))throw Error('OKX 没有报价');
  return {ticker:ticker[0],funding:funding[0],oi:oi[0],updated:Number(ticker[0].ts)||Date.now(),source:'okx'};
 }catch(e){
  signal?.throwIfAborted();const saved=(await warm)?.market;
  if(saved&&Number(saved.ticker?.last)>0)return {...saved,source:'snapshot'};
  throw Error('公开报价暂不可用，K 线可独立读取。');
 }
}
window.fetch=(input,opt={})=>{
 const u=key(input);
 if(!u||u.origin!==location.origin||!routes.has(u.pathname)||String(opt.method||'GET').toUpperCase()!=='GET')return http(input,opt);
 const bar=u.searchParams.get('bar')||'15m',replay=u.pathname.endsWith('/replay-candles'),isMarket=u.pathname==='/api/market';
 const rawAfter=u.searchParams.get('after'),after=rawAfter===null?null:Number(rawAfter);
 if(!isMarket&&(!Object.hasOwn(frames,bar)||after!==null&&(!replay||!/^\d{13}$/.test(rawAfter))))
  return Promise.resolve(Response.json({error:'无效的 K 线周期或分页时间'},{status:400}));
 const load=()=>isMarket?market(opt.signal):feed(bar,replay,after,opt.signal);
 return (opt.signal?load():runOnce(u.pathname+'|'+bar+'|'+after,load)).then(j=>{
  if(!replay&&!isMarket&&j.candles.length){
   const b=j.candles.at(-1);status.set(bar,{source:j.source,updated:j.updated,closedAt:b.closed?b.ts+frames[bar]:null});
  }
  return Response.json(j);
 },e=>{
  if(opt.signal?.aborted)throw e;
  return Response.json({error:e.message||'公开行情暂不可用'},{status:502});
 });
};
})();

