
const fs=require('node:fs'),vm=require('node:vm'),{test}=require('node:test'),assert=require('node:assert/strict');
const source=fs.readFileSync('pages-market.js','utf8');
const now=Date.now(),step=900000,t=Math.floor(now/step)*step;
const b=(ts,closed=true)=>({ts,o:100,h:103,l:99,c:102,v:98,closed});
function setup({base='https://cyashbsxj.github.io/Btc-Tranding/#home',offline=false,age=1,empty=false}={}){
 const seen=[],c={location:new URL(base),URL,URLSearchParams,Response,AbortSignal,console};
 const cand=b(t-age*step);
 const snap={schema:1,instId:'BTC-USDT-SWAP',generated:now-10000,frames:{'15m':empty?[]:[cand]},
  market:{ticker:{last:'102'},updated:now-10000}};
 c.window=c;
 c.fetch=async (input,opt)=>{
  const u=new URL(input,base);seen.push(u.href);
  if(u.pathname.endsWith('/okx-btc-swap.json'))return Response.json(snap);
  if(u.hostname==='www.okx.com'){
   if(offline)throw Error('network unavailable');
   const data=u.pathname.endsWith('candles')?[[t,100,103,99,102,98,0,0,'0'],[t-step,100,103,99,102,98,0,0,'1']]:
     u.pathname.endsWith('/ticker')?[{last:'102',ts:String(now)}]:[];
   return Response.json({code:'0',data});
  }
  return new Response('native fixture',{status:418});
 };
 c.original=c.fetch; vm.runInNewContext(source,c); return {c,seen};
}
test('GitHub Pages invokes OKX candles, normalizes/sorts rows, tracks source',async()=>{
 const {c,seen}=setup();const r=await c.fetch('/api/candles?bar=15m'),x=await r.json();
 assert.equal(r.status,200);assert.deepEqual(x.candles.map(b=>b.ts),[t-step,t]);
 assert.equal(c.deskPagesMarket.status('15m').source,'okx');
 assert(seen.some(x=>x.includes('instId=BTC-USDT-SWAP')));
 assert(!seen.some(x=>x.startsWith('https://cyashbsxj.github.io/api/')));
});
test('direct network outage falls back to repo-local snapshot and honest quote time',async()=>{
 const {c,seen}=setup({offline:true});
 const r=await c.fetch('/api/candles?bar=15m');assert.equal(r.status,200);
 assert.equal((await r.json()).source,'snapshot');
 assert.equal(c.deskPagesMarket.status('15m').closedAt,t);
 const q=await (await c.fetch('/api/market')).json();assert.equal(q.updated,now-10000);assert.equal(q.source,'snapshot');
 assert(seen.includes('https://cyashbsxj.github.io/Btc-Tranding/market/okx-btc-swap.json'));
});
test('recent replay rejects stale snapshots but home may show them',async()=>{
 const {c}=setup({offline:true,age:12});
 assert.equal((await c.fetch('/api/candles?bar=15m')).status,200);
 const r=await c.fetch('/api/replay-candles?bar=15m');assert.equal(r.status,502);
 assert.match((await r.json()).error,/过期/);
});
test('history never substitutes a recent snapshot, normal closed replay excludes incomplete bars',async()=>{
 const {c}=setup();
 const replay=await (await c.fetch('/api/replay-candles?bar=15m')).json();
 assert.deepEqual(replay.candles.map(b=>b.ts),[t-step]);assert(replay.candles.every(b=>b.closed));
 const bad=setup({offline:true}).c;
 assert.equal((await bad.fetch('/api/replay-candles?bar=15m&after='+t)).status,502);
});
test('does not intercept local backend, account paths, POST or external URLs',async()=>{
 const testLocal=setup({base:'http://127.0.0.1:8766/'});
 assert.equal(testLocal.c.fetch,testLocal.c.original);
 const {c}=setup();
 for(const [path,opt] of [['/api/live-paper'],['/api/candles',{method:'POST'}],['https://example.test/api/candles']])
  assert.equal((await c.fetch(path,opt)).status,418);
});
test('invalid period and offline with missing archive fail explicitly',async()=>{
 const {c}=setup({offline:true,empty:true});
 assert.equal((await c.fetch('/api/candles?bar=bogus')).status,400);
 const r=await c.fetch('/api/candles?bar=15m');assert.equal(r.status,502);
 assert.match((await r.json()).error,/没有备用行情/);
});

