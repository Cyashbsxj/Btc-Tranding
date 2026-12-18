
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const source=fs.readFileSync(process.argv[2],'utf8');
const context=vm.createContext({structuredClone});context.window=context;context.document={documentElement:{lang:'zh'}};
for(const id of ['desk-random-core','desk-model-research-core','desk-builder-replay-source','desk-builder-engine']){
 const tag=source.match(new RegExp('<script id="'+id+'">([\\s\\S]*?)<\\/script>'));assert(tag,id);vm.runInContext(tag[1],context);
}
const {deskBuilder:B,deskReplay:replay,deskReplayWarmup:warm}=context,step=14400000;
let checks=0;const test=(name,fn)=>{fn();checks++;console.log('PASS',name)};
const candles=Array.from({length:760},(_,i)=>{const c=60000+600*Math.sin(i/9)+40*Math.sin(i/2);return {ts:1710000000000+i*step,o:c+2,h:c+140,l:c-140,c,v:300+i,closed:true}});
const pure=B.template('rsi');
function run(d,bars=candles){
 assert.deepEqual(Array.from(B.validate(d)),[]);
 const cfg=B.config(d),trace=[],from=bars[warm(cfg)].ts;
 return {r:replay(bars,[],{...cfg,researchStart:from,builderTrace:trace}),trace};
}
const a=run(pure);
test('实际回测可生成 RSI 条件交易',()=>assert(a.r.trades.length>0));
test('全部入场使用下一根开盘且可查当时判断',()=>{for(const t of a.r.trades){assert.equal(t.entryTime,t.signalTime+step);const i=candles.findIndex(x=>x.ts===t.signalTime);assert.equal(a.trace[i].side,1)}});
test('加入仅观察指标不改变成交',()=>{const d=structuredClone(pure);d.inputs.push({...B.input('observed','ema','4H',80),purpose:'observe'});assert.equal(JSON.stringify(run(d).r.trades),JSON.stringify(a.r.trades))});
test('固定保证金按指定额执行',()=>{const d=structuredClone(pure);d.risk.mode='fixed';d.risk.amount=123;const r=run(d);assert(r.r.trades.length);assert.equal(r.r.trades[0].entryMargin,123)});
test('权益比例以当时权益为准',()=>{const d=structuredClone(pure);d.risk.mode='equity';d.risk.percent=35;const r=run(d);assert.equal(r.r.trades[0].entryMargin,350);assert.notEqual(r.r.trades[1].entryMargin,350)});
test('同根多空冲突不交易',()=>{const d=structuredClone(pure);d.direction='both';d.groups.shortEntry.children=[{...d.groups.longEntry.children[0],id:'reverse-conflict'}];const r=run(d);assert.equal(r.r.trades.length,0);assert(r.trace.some(x=>x?.note.includes('多空同时')))});
test('复制内置不加条件时逐笔结果一致',()=>{const d=B.template('blank');d.native={label:'自适应',bar:'4H',cfg:{strategyMode:'adaptive',initial:1000,leverage:2,riskFraction:.01}};d.risk.mode='native';const cfg=B.config(d),from=candles[warm(cfg)].ts;const before=replay(candles,[],{...cfg,builder:null,researchStart:from});const after=run(d).r;assert.equal(JSON.stringify(after.trades),JSON.stringify(before.trades));assert.equal(before.eq,after.eq)});
test('缺口阻止回测',()=>assert.throws(()=>run(pure,candles.filter((_,i)=>i!==420)),/不连续/));
test('蒙特卡洛保存种子，触发候选时返回路径凭证',()=>{const d=structuredClone(pure);d.risk.mc=true;d.risk.seed=37;d.risk.mcDays=1;d.risk.mcMax=100;d.risk.mcWindow=25;const a=run(d),b=run(d);assert(a.trace.some(x=>x?.modelChecks?.[0]?.detail?.paths===256));assert.equal(JSON.stringify(a.trace),JSON.stringify(b.trace))});
test('格式正确但未完成参数可恢复成草稿',()=>{const d=structuredClone(pure);d.name='';d.risk.stop=null;assert(B.shape(d));assert(B.validate(d).length>0)});
test('不合法类别及矛盾阈值会明确阻止运行',()=>{const d=structuredClone(pure);d.groups.longEntry.children.push(B.leaf('bad','rsi','ge',40));assert(B.validate(d).some(x=>x.includes('冲突')))});
console.log(checks+' engine assertions');

