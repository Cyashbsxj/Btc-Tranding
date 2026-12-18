
const assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs');
const html=fs.readFileSync(process.argv[2],'utf8'),ctx=vm.createContext({structuredClone});
ctx.window=ctx;ctx.document={documentElement:{lang:'zh'}};
for(const id of ['desk-random-core','desk-model-research-core','desk-builder-replay-source','desk-builder-engine','desk-prism-policy','desk-prism-hmm-core','desk-prism-shadow-core','desk-prism-validation-core']){
 const m=html.match(new RegExp('<script id="'+id+'">([\\s\\S]*?)<\\/script>'));assert(m,id);vm.runInContext(m[1],ctx);
}
const {deskBuilder:B,deskReplay:R,deskReplayWarmup:W,deskPrismPolicy:P,deskPrismHMM:H,deskPrismShadow:S,deskPrismValidation:V}=ctx;
const step=14400000,t0=1710000000000-step,base=Math.floor(t0/step)*step;
const tape=Array.from({length:650},(_,i)=>{const c=61000+800*Math.sin(i/15)+120*Math.cos(i/3);return {ts:base+step*i,o:c,h:c+130,l:c-130,c,v:200,closed:true}});
const snap=d=>({id:'snap',sourceId:'rule',revision:1,tag:B.fingerprint(d),doc:d}), cfg=d=>B.config(d), d=B.template('blank');
d.direction='long';d.inputs=[B.input('close','close',d.bar,14)];d.groups.longEntry.children=[B.leaf('rule','close','gt',1)];
let checks=0;
function test(name,f){f();checks++;console.log('PASS',name);}
test('Unauthenticated legacy/draft cannot start',()=>{assert(S.accepts({...snap(d),revision:null}));assert(S.accepts({...snap(d),tag:'different'}));assert.equal(S.accepts(snap(d)),'');});
test('Policy version and limits validate, margin rejects',()=>{
 assert(P.valid({schema:P.V,...P.defaults}));const traits={equity:1000,available:120,margin:150,notional:300,leverage:2,stopCost:10,fee:.001,slip:.001};
 assert.equal(P.decide(null,traits).code,'margin');
 assert.equal(P.decide({schema:'invalid'},{...traits,margin:100}).code,'invalid-policy');
});
test('Replay policy denies without changing original',()=>{
 const x=structuredClone(d);x.risk.policy={schema:P.V,...P.defaults,maxLeverage:1};
 const a=R(tape,[],{...cfg(d),researchStart:tape[W(cfg(d))].ts}),z=R(tape,[],{...cfg(x),researchStart:tape[W(cfg(x))].ts});
 assert(a.trades.length>0);assert(!z.trades.length);assert.equal(z.position,null);assert(z.riskDecisions.length>0);assert(z.riskDecisions.every(x=>x.decision.code==='leverage'));
});
test('Initial shadow never runs historical signals',()=>{const end=tape[510].ts+step,s=S.start(snap(d),tape[510],end+10);assert.equal(S.bar(s,tape.slice(0,511),end+12).events.length,0);assert.equal(s.pending,null);});
test('Live signal then fresh quote, no stale fills or duplicates',()=>{
 const end=tape[510].ts+step,s=S.start(snap(d),tape[510],end+10),at=end+step,received=at+200;
 const event=S.bar(s,tape.slice(0,512),received).events.find(x=>x.type==='signal-entry');
 assert(event);assert.equal(event.dataCutoff,at);assert.equal(event.received,received);assert.equal(s.open,null);
 const q={ts:received-1,last:62000,bid:61999,ask:62001};
 assert.equal(S.quote(s,q,received+2),null);assert.equal(s.open,null);
 q.ts=received+8;const fill=S.quote(s,q,received+9)[0];assert.equal(fill.type,'fill-entry');assert.equal(fill.entry,62001*(1+s.cfg.slippage));assert.equal(fill.quoteAt,q.ts);assert.equal(S.quote(s,q,received+10),null);
 const exit=S.quote(s,{ts:received+30,last:fill.stop-100,bid:fill.stop-101},received+32)[0];
 assert.equal(exit.type,'fill-exit');assert.equal(exit.reason,'止损');assert(exit.fee>0);assert(exit.pnl<0);assert.equal(s.n,1);assert.equal(s.open,null);
});
test('Same risk policy blocks shadow long before any simulated fill',()=>{
 const a=structuredClone(d);a.risk.policy={schema:P.V,...P.defaults,maxLeverage:1};
 const t=tape[510].ts+step,s=S.start(snap(a),tape[510],t+10),later=t+step+10;
 S.bar(s,tape.slice(0,512),later);const r=S.quote(s,{ts:later+1,last:tape[511].c},later+10);
 assert.equal(r[0].decision.code,'leverage');assert.equal(s.open,null);assert.equal(s.cash,cfg(a).initial);
});
test('Missing or late candle does not manufacture orders',()=>{
 const t=tape[510].ts+step,s=S.start(snap(d),tape[510],t+10),out=S.bar(s,tape.slice(0,513),t+step*2+220);
 assert(out.error);assert.equal(out.events[0].type,'gap');assert(!s.pending&&!s.open);assert.equal(s.signals,0);
});
const uniform=(i,j)=>Math.sin(i*17+j*41)*.19;
const mus=[[.008,-4,.6],[-.009,-4.6,-.7],[0,-6,0],[0,-2,.02]];
const train=Array.from({length:510},(_,i)=>{const m=mus[Math.floor(i/34)%4];return {at:tape[i].ts+step,x:[m[0]+uniform(i,1)*.02,m[1]+uniform(i,2),m[2]+uniform(i,3)]}});
const cut=tape[509].ts+step,model=H.fit(train,cut), rule={bar:d.bar,state:3,min:60,model};
test('Frozen HMM does not make a pre-cut opening proof',()=>{
 assert(H.validRule(rule,d.bar));const a=H.anchored(tape,step,rule);
 assert(!a.has(cut));assert(a.has(cut+step));assert.equal(P.filterProof(cut-step,{hmm:rule},step,a).pass,false);
 assert.equal(H.anchored(tape.slice(520),step,rule).size,0);
});
test('Future price alteration cannot change prior HMM output',()=>{
 const other=structuredClone(tape);other[610].c*=50;
 const a=H.anchored(tape,step,rule),b=H.anchored(other,step,rule);
 const key=tape[609].ts+step;assert.equal(JSON.stringify(a.get(key)),JSON.stringify(b.get(key)));
 assert.ok(Math.abs(a.get(key).prob.reduce((s,x)=>s+x,0)-1)<1e-9);
});
test('HMM config is explicit in replay and never backfills',()=>{
 const x=structuredClone(d);x.hmm={...rule,min:100};const run=R(tape,[],{...cfg(x),researchStart:tape[W(cfg(x))].ts});assert(run.trades.every(t=>t.signalTime+step>cut));assert(run.modelCounts.blocked.hmm>0);
});
test('Half-fill stress is isolated from baseline cash and rules',()=>{
 const x=R(tape,[],{...cfg(d),researchStart:tape[W(cfg(d))].ts}),r=R(tape,[],{...cfg(d),researchStart:tape[W(cfg(d))].ts,researchFillFraction:.5});
 assert(x.trades.length>0&&r.trades.length>0);assert.equal(x.trades[0].entry,r.trades[0].entry);assert.equal(x.trades[0].qty*.5,r.trades[0].qty);
});
test('Historical regime is reported from requested segment only',()=>{
 const a=V.regime(tape,200,[0,80],step),other=structuredClone(tape);other[280].c=5000000;
 assert.equal(JSON.stringify(a),JSON.stringify(V.regime(other,200,[0,80],step)));assert(Number.isFinite(a.vol));
});

test('Direct native source starts without saving a custom Builder rule',()=>{
 const doc=B.template('blank');doc.bar='4H';doc.native={label:'EMA 交叉',bar:'4H',cfg:{strategyMode:'ema_cross',initial:1000,riskFraction:.01,leverage:2,maximum:8}};
 doc.risk.mode='native';
 const z=snap(doc);assert.equal(S.accepts(z),'');
 let observed=0;
 for(let i=250;i<500;i++){
  const cut=tape[i].ts+step,prefix=tape.slice(0,i+1),pick=ctx.deskShadowStudy(prefix,B.config(doc),null,[]);
  if(!pick.side)continue;
  const s=S.start(z,tape[i-1],tape[i-1].ts+step+20);
  const signal=S.bar(s,prefix,cut+10).events.find(x=>x.type==='signal-entry');
  assert(signal);assert.equal(signal.side,pick.side);assert.equal(signal.native.style,'EMA交叉');
  const fill=S.quote(s,{ts:cut+11,last:tape[i].c},cut+20)[0];
  assert.equal(fill.type,'fill-entry');assert.equal(fill.style,'EMA交叉');assert.equal(fill.quoteAt,cut+11);
  observed++;break;
 }
 assert(observed);
});
test('Native observer does not invent trailing historic fills',()=>{
 const doc=B.template('blank');
 doc.native={label:'自适应双状态',bar:doc.bar,cfg:{strategyMode:'adaptive',initial:1000,riskFraction:.01,leverage:2}};doc.risk.mode='native';
 const at=tape[510].ts+step,s=S.start(snap(doc),tape[510],at+15);
 assert.equal(S.bar(s,tape.slice(0,511),at+20).events.length,0);
 assert.equal(s.closed.length,0);assert.equal(s.open,null);
});

const legacyBase=()=>{
 const x=B.template('blank');x.name='从旧策略复制';x.direction='both';x.risk.mode='native';
 x.native={label:x.name,bar:x.bar,cfg:{strategyMode:'custom',entry:'indicators',initial:1000,riskFraction:.01,leverage:2,
    fast:20,slow:50,stop:1.5,target:6,hold:32,volume:0,channelBars:20,minimumMargin:0,allocation:100,
    conditions:{longEntry:[{indicator:'rsi',op:'gte',value:0}],longExit:[{indicator:'rsi',op:'lte',value:100}]},
    freeRisk:{cooldown:2,minHold:0}}};
 return x;
};
test('Legacy freeform enters and exits using prior original conditions, then respects cooldown',()=>{
 const d=legacyBase(),z=snap(d),base=tape[510].ts+step;assert.equal(S.accepts(z),'');
 const s=S.start(z,tape[510],base+20);
 assert.equal(S.bar(s,tape.slice(0,511),base+31).events.length,0);
 const sigAt=base+step+20,b=S.bar(s,tape.slice(0,512),sigAt);
 const x=b.events.find(x=>x.type==='signal-entry');assert(x);assert.equal(x.side,1);
 const q={ts:sigAt+1,last:tape[511].c};
 const fill=S.quote(s,q,sigAt+4)[0];assert.equal(fill.type,'fill-entry');assert.equal(fill.style,'自定义');
 const exitAt=sigAt+step,ex=S.bar(s,tape.slice(0,513),exitAt).events.find(x=>x.type==='signal-exit');
 assert(ex);assert.equal(ex.reason,'旧策略指标平仓');assert.equal(ex.group.checks[0].indicator,'rsi');
 const t=S.quote(s,{ts:exitAt+1,last:tape[511].c},exitAt+3)[0];assert.equal(t.type,'fill-exit');assert.equal(t.reason,'旧策略指标平仓');
 const cold=S.bar(s,tape.slice(0,514),exitAt+step);
 assert.equal(cold.events[0].reason,'旧策略平仓冷却未结束');
});
test('Inline old filters stay attached to the real native signal',()=>{
 const frozen=legacyBase(),cfg=frozen.native.cfg;cfg.strategyMode='ema_cross';cfg.conditions={longEntry:[{indicator:'rsi',op:'gte',value:100}],shortEntry:[{indicator:'rsi',op:'lte',value:0}]};
 assert.equal(S.accepts(snap(frozen)),'');assert.equal(S.config(frozen).baseMode,'ema_cross');
 const plain={...S.config(frozen),strategyMode:'ema_cross',baseMode:null,conditions:{}};
 let checked=0;
 for(let i=250;i<500;i++){
  const prefix=tape.slice(0,i+1);
  if(!ctx.deskShadowStudy(prefix,plain,null,[]).side)continue;
  checked++;
  const n=ctx.deskShadowStudy(prefix,S.config(frozen),null,[]);assert.equal(n.side,0);assert(n.note.includes('自选条件'));
 }
 assert(checked>0);
 assert.equal(frozen.native.cfg.strategyMode,'ema_cross');
});
test('Higher-timeframe old exit sees only completed bars and original minimum hold works',()=>{
 const d=legacyBase(),t=Date.parse('2024-07-01T20:00:00Z');
 d.native.cfg.freeRisk.minHold=3;
 d.native.cfg.conditions.longExit[0].frame=86400000;
 const b=S.originalExit(tape.slice(0,512),step,d.native.cfg.conditions.longExit);
 const bLast=tape[511].ts+step;
 assert(b.pass);assert.equal(b.checks[0].dataCutoff,Math.floor(bLast/86400000)*86400000);
 const a=tape[510].ts+step,s=S.start(snap(d),tape[510],a+20);
 S.bar(s,tape.slice(0,512),a+step+15);const p=S.quote(s,{ts:a+step+16,last:tape[511].c},a+step+20)[0];
 assert.equal(p.type,'fill-entry');
 let z=S.bar(s,tape.slice(0,513),a+step*2+15);assert(!z.events.some(x=>x.type==='signal-exit'));
 z=S.bar(s,tape.slice(0,514),a+step*3+15);assert(!z.events.some(x=>x.type==='signal-exit'));
 z=S.bar(s,tape.slice(0,515),a+step*4+15);assert(z.events.some(x=>x.type==='signal-exit'&&x.reason==='旧策略指标平仓'));
});
test('Legacy trailing stop does not use a quote from before the update',()=>{
 const d=legacyBase();delete d.native.cfg.conditions.longExit;d.native.cfg.freeRisk.trailAtr=1;
 const at=tape[510].ts+step,s=S.start(snap(d),tape[510],at+10);
 S.bar(s,tape.slice(0,512),at+step+20);
 const opened=S.quote(s,{ts:at+step+21,last:tape[511].c},at+step+22)[0];
 const next=structuredClone(tape.slice(0,513));next[512].h=opened.entry+400;next[512].l=Math.min(next[512].l,next[512].c-100);
 const time=at+2*step+500;
 const tr=S.bar(s,next,time).events.find(x=>x.type==='trail');assert(tr&&tr.newStop>tr.previous);
 const midpoint=(tr.newStop+tr.previous)/2;
 assert.equal(S.quote(s,{ts:time-1,last:midpoint},time+1),null);assert(s.open);
 assert.equal(S.quote(s,{ts:time+1,last:midpoint},time+2)[0].reason,'止损');
});
console.log(checks+' shadow/risk/HMM/stress assertions');
