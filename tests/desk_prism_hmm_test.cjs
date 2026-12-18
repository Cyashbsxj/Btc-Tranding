
const assert=require('node:assert/strict'), fs=require('node:fs'),vm=require('node:vm');
const ct=vm.createContext({structuredClone});ct.window=ct;ct.document={documentElement:{lang:'zh'}};
const html=fs.readFileSync(process.argv[2],'utf8');
for(const id of ['desk-random-core','desk-model-research-core','desk-builder-replay-source','desk-builder-engine','desk-prism-hmm-core']){
 const m=html.match(new RegExp('<script id="'+id+'">([\\s\\S]*?)<\\/script>'));assert(m,id);vm.runInContext(m[1],ct);
}
const H=ct.deskPrismHMM,B=ct.deskBuilder,step=14400000;
let z=0x51aef8;const rnd=()=>((z=(Math.imul(1664525,z)+1013904223)>>>0)/4294967296);
const g=()=>Math.sqrt(-2*Math.log(Math.max(rnd(),1e-8)))*Math.cos(Math.PI*2*rnd());
const means=[[.008,-4,.65],[-.009,-4.3,-.7],[0,-6,0],[0,-2,.02]];
const make=Array.from({length:1360},(_,i)=>{const m=means[Math.floor(i/34)%4],ret=m[0]+g()*.004;return {at:step*(i+1),ret,x:[ret,m[1]+g()*.16,m[2]+g()*.09]}});
const cut=1040*step, model=H.fit(make,cut),a=H.filter(make,model);
assert.equal(model.count,1040);assert.equal(model.cut,cut);assert.equal(a.length,320);
assert.equal(new Set(model.mapping).size,4);
for(const t of a){assert.ok(t.at>cut && t.availableAt===t.dataCutoff && t.at===t.availableAt);assert.ok(t.prob.every(x=>x>=0&&x<=1));assert.ok(Math.abs(t.prob.reduce((u,v)=>u+v,0)-1)<1e-10);}
const changed=structuredClone(make);for(const t of changed.slice(1200))t.x=[.85,12,-1];
const m2=H.fit(changed,cut),a2=H.filter(changed,m2);assert.equal(JSON.stringify(model),JSON.stringify(m2));assert.equal(JSON.stringify(a.slice(0,160)),JSON.stringify(a2.slice(0,160)));
assert.equal(model.ambiguous,false);assert.ok(model.mu[model.mapping[3]][1]>model.mu[model.mapping[2]][1]);
assert.throws(()=>H.fit(make,step*34),/至少/);
const candles=Array.from({length:760},(_,i)=>{const c=60000+600*Math.sin(i/9)+40*Math.sin(i/2);return {ts:1710000000000+i*step,o:c+2,h:c+140,l:c-140,c,v:300+i,closed:true}});
const features=H.features(candles,step);assert.equal(features[0].at,candles[24].ts+step);
assert.throws(()=>H.features(candles.filter((_,i)=>i!==100),step),/连续/);
const d=B.template('rsi'),cfg=B.config(d),from=candles[ct.deskReplayWarmup(cfg)].ts;
const baseline=ct.deskReplay(candles,[],{...cfg,researchStart:from});
const delay=ct.deskReplay(candles,[],{...cfg,researchStart:from,researchEntryDelay:1});
assert(baseline.trades.length>1&&delay.trades.length>1);
assert(baseline.trades.every(t=>t.entryTime===t.signalTime+step));
assert(delay.trades.every(t=>t.entryTime===t.signalTime+2*step));
console.log('9 HMM and delayed-fill calculation check groups passed');
