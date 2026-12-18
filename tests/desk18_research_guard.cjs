const test=require('node:test'), assert=require('node:assert/strict'), {review,Budget}=require('../desk18-research-guard.cjs');
const base={bar:'4H',name:'baseline',inputs:[{id:'ema',n:20},{id:'rsi',n:14}],risk:{stop:1.5},groups:{longEntry:{left:'ema',right:2},longExit:{left:'ema',right:1},shortEntry:{},shortExit:{}}};
const change=fn=>{const xs=structuredClone(base);fn(xs);return xs};
test('L1 authorizes numeric tuning, not filter topology',()=>{assert(review(base,change(b=>b.inputs[0].n=26),{level:1}).ok);assert(!review(base,change(b=>b.inputs.push({id:'z',n:10})),{level:1}).ok)});
test('L2 conditions allowed but not mixed timeframe restructuring',()=>{assert(review(base,change(b=>b.inputs.push({id:'z',n:10})),{level:2}).ok);assert(!review(base,change(b=>b.bar='1H'),{level:2}).ok)});
test('L3 restructure permitted, L4 can propose code only',()=>{assert(review(base,change(b=>b.bar='1H'),{level:3}).ok);assert(!review(base,change(b=>b.script='return 0'),{level:3}).ok);assert(review(base,change(b=>b.script='return 0'),{level:4}).ok)});
test('entry lock propagates to EMA co-used by exit',()=>{const a=review(base,change(b=>b.inputs[0].n=28),{level:4,locks:['entry']});assert(!a.ok);assert.equal(a.errors[0].type,'dependency')});
test('reservation concurrency, unknown AI cost and time enforced',()=>{let now=0;const b=new Budget({maxTrials:2,maxMillis:100,maxAiUnits:7},()=>now);assert(!b.reserve('unknown',NaN).ok);assert(b.reserve('x',5).ok);assert.equal(b.reserve('y',3).reason,'ai');assert(b.reserve('y',2).ok);assert.equal(b.reserve('z',0).reason,'trials');b.settle('x',4);now=100;assert.equal(b.reserve('z',0).reason,'time')});

