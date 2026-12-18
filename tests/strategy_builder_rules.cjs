const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const s=fs.readFileSync(process.argv[2],'utf8'), m=s.match(/<script id="desk-builder-engine">([\s\S]*?)<\/script>/);assert(m,'构建器引擎未接入');
const c=vm.createContext({window:{},structuredClone});vm.runInContext(m[1],c);const B=c.window.deskBuilder;
let n=0;function test(name,f){f();++n;console.log('PASS',name)}
const values=(a,b,z,v)=>({close:{v:a,ts:1},ema:{v:b,ts:1},rsi:{v:38.2,ts:1},z:{v:z,ts:1},vol:{v:v,ts:1}});
const doc=B.template('example'), get=(x)=>id=>x[id];
for(const [name,row,expected] of [['OR残差支路',values(101,100,-2.3,65),'pass'],['OR两项失败',values(101,100,-1.6,65),'fail'],['波动率超限',{...values(101,100,-2.3,85),rsi:{v:32,ts:1}},'fail'],['日线趋势未通过',{...values(99,100,-2.3,65),rsi:{v:32,ts:1}},'fail'],['严格边界',{...values(101,100,-2,65),rsi:{v:35,ts:1}},'fail']])test(name,()=>assert.equal(B.judge(doc.groups.longEntry,200,(id)=>get(row)(id)).status,expected));
test('缺数不等于零',()=>assert.equal(B.judge(doc.groups.longEntry,200,()=>null).status,'data'));
test('空白无入场、可作草稿',()=>assert(B.validate(B.template('blank')).some(a=>a.includes('入场'))));
test('OR移除仅删除支路',()=>{const d=B.removal(doc,'longEntry','example-z');assert(d);assert.equal(B.judge(d.groups.longEntry,200,(id)=>values(101,100,-2.3,65)[id]).status,'fail')});
test('单条入场不可移除',()=>assert.equal(B.removal(B.template('rsi'),'longEntry','rsi-entry'),null));
test('日线对齐和未收盘隔离',()=>{const h=3600000,d=h*24,rows=Array.from({length:48},(_,i)=>({ts:i*h,c:100+i,o:99+i,h:102+i,l:98+i,v:1,closed:true}));const fr=B.aggregate(rows,h,d);assert.equal(fr[0].ts+d,d);assert.equal(fr[0].c,123);rows[47].closed=false;assert.equal(B.aggregate(rows,h,d).length,1)});
test('上穿必须前根未过线',()=>{const node={id:'t',left:'l',op:'crossUp',right:10,n:1};const get=v=>(_,i)=>({v:v[i],ts:i});assert.equal(B.judge(node,1,get([10,11])).status,'pass');assert.equal(B.judge(node,1,get([10.5,11])).status,'fail')});
test('保护规则不随贡献分析变化',()=>assert.equal(B.removal(doc,'longEntry','example-z').risk.stop,doc.risk.stop));
console.log(n+' checks');

