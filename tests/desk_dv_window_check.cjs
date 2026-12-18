
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const page=fs.readFileSync(process.argv[2],'utf8'),old=process.argv[3]?fs.readFileSync(process.argv[3],'utf8'):null;
const source=(p,name)=>p.match(new RegExp('<script id="'+name+'">([\\s\\S]*?)<\\/script>'))[1];
const c=vm.createContext({});c.window=c;vm.runInContext(source(page,'desk-validation-protected-window'),c);
const R=c.deskDvWindow,D=86400000,H=14400000,end=20000*D,start=end-90*D,warm=203;
const request={start,end};const common=[H,warm];let passed=0;
function test(label,f){f();passed++;console.log(label)}
function safe(p,r){assert(p);assert(r.every(x=>p.end<=x[0]||p.start-warm*H>=x[1]));assert(p.end-p.start>=14*D)}
test('No lock leaves requested bounds unchanged',()=>assert.deepEqual(JSON.parse(JSON.stringify(R.choose(request,...common,[],true))),{kind:'original',start,end}));
test('Protected data includes candle overlap and warmup',()=>{const x=[[start-warm*H+H/2,start+H/2]];const p=R.choose(request,...common,x,false);safe(p,x);assert.equal(p.start,start+(warm+1)*H);});
test('Overlapping locks merge and never stitch a gap',()=>{const x=[[start+24*D,start+33*D],[start+32*D,start+39*D]];const p=R.choose(request,...common,x,false);safe(p,x);assert.equal(p.start,start);assert.equal(p.end,start+24*D);});
test('Recent mode can look earlier for a full rolling window',()=>{const x=[[end-50*D,end]];const p=R.choose(request,...common,x,true);safe(p,x);assert.equal(p.kind,'earlier');assert(p.start<start&&p.end<=x[0][0]);assert.equal(p.end-p.start,90*D);});
test('Custom dates retain usable shorter segment without changing requested dates',()=>{const x=[[end-50*D,end]];const p=R.choose(request,...common,x,false);safe(p,x);assert.equal(p.kind,'trimmed');assert.equal(p.start,start);assert.equal(p.end,end-50*D);});
test('Fully protected custom interval returns no plan; recent can look earlier',()=>{const x=[[start-10*D,end+5*D]];assert.equal(R.choose(request,...common,x,false),null);const p=R.choose(request,...common,x,true);safe(p,x);assert.equal(p.kind,'earlier');});
test('Locks covering fallback lookback are never opened',()=>assert.equal(R.choose(request,...common,[[end-400*D,end]],true),null));
if(old)test('Protected official validation code fingerprint inputs are unchanged',()=>{
 for(const id of ['desk-random-core','desk-model-research-core','desk-builder-replay-source','desk-builder-engine','desk-prism-validation-core','desk-prism-validation-ui','desk-prism-policy','desk-prism-hmm-core'])assert.equal(source(page,id),source(old,id),id);
});
console.log(passed+' window-planning checks');
