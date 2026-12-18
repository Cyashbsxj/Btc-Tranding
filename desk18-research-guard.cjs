'use strict';
// Candidate authorization only. It never sends a prompt, executes code, or applies a candidate.
const isObj=x=>x!==null&&typeof x==='object'&&!Array.isArray(x);
const own=(o,k)=>Object.prototype.hasOwnProperty.call(o,k);
const ordered=v=>Array.isArray(v)?v.map(ordered):isObj(v)?Object.fromEntries(Object.keys(v).sort().map(k=>[k,ordered(v[k])])):v;
const equal=(a,b)=>JSON.stringify(ordered(a))===JSON.stringify(ordered(b));
const entry=['longEntry','shortEntry'],exit=['longExit','shortExit'];
function changed(a,b,path=[]){
 if(equal(a,b))return [];
 if(Array.isArray(a)&&Array.isArray(b)&&a.length===b.length)return a.flatMap((x,i)=>changed(x,b[i],path.concat(String(i))));
 if(isObj(a)&&isObj(b))return [...new Set([...Object.keys(a),...Object.keys(b)])].flatMap(k=>changed(a[k],b[k],path.concat(k)));
 return [{path:path.join('.'),before:a,after:b}];
}
function references(nodes,map,found=new Set()){
 for(const node of nodes){
  if(!isObj(node))continue;
  if(Array.isArray(node.children))references(node.children,map,found);
  for(const link of [node.left,node.right,node.input,node.source])if(typeof link==='string'&&map.has(link)&&!found.has(link)){
   found.add(link);references([map.get(link)],map,found);
  }
 }
 return found;
}
const numericRisk=new Set(['stop','target','hold','risk','amount','percent','daily','drawdown','streak','volGoal','mcWindow','mcDays','mcMove','mcMax']);
const numericIndicator=new Set(['n','zn','fast','slow','signal','mult']);
function levelFor(x){
 const [,root,...rest]=['',...x.path.split('.')],k=rest.at(-1);
 if(Number.isFinite(x.before)&&Number.isFinite(x.after)&&
   ((root==='inputs'&&numericIndicator.has(k))||(root==='groups'&&['right','n','high'].includes(k))||(root==='risk'&&numericRisk.has(k))))return 1;
 if(root==='inputs'&&(!k||k!=='frame'))return 2;
 if(root==='groups')return 2;
 if(['direction','bar','risk','native'].includes(root)||root==='inputs'&&k==='frame')return 3;
 if(['python','script','code','candidate','name','origin'].includes(root))return 4;
 return Infinity;
}
function review(base,candidate,settings){
 const {level,locks=[]}=settings??{};
 if(!Number.isInteger(level)||level<1||level>4||!Array.isArray(locks))throw Error('Specify allowed research level and locks');
 if(!isObj(base)||!isObj(candidate)||!Array.isArray(base.inputs)||!Array.isArray(candidate.inputs)||!base.groups||!candidate.groups)throw Error('Missing rule data');
 const changes=changed(base,candidate),errors=[];
 const direct={symbol:['symbol'],bar:['bar'],direction:['direction'],python:['python','script','code'],
  protection:['risk.stop','risk.target','risk.hold'],sizing:['risk.mode','risk.risk','risk.amount','risk.percent','risk.leverage','risk.volId'],
  limits:['risk.daily','risk.drawdown','risk.streak','risk.mc','risk.mcWindow','risk.mcMax','risk.mcMove','risk.mcDays','risk.volGoal']};
 const bm=new Map(base.inputs.map(x=>[x.id,x])),cm=new Map(candidate.inputs.map(x=>[x.id,x]));
 for(const x of changes){if(levelFor(x)>level)errors.push({type:'level',path:x.path})}
 for(const name of locks){
  if(typeof name!=='string')throw Error('Invalid lock');
  if(name==='entry'||name==='exit'){
   const keys=name==='entry'?entry:exit;
   for(const key of keys)if(!equal(base.groups[key],candidate.groups[key]))errors.push({type:'lock',path:'groups.'+key});
   const keysRef=references(keys.map(k=>base.groups[k]),bm);
   for(const k of keysRef)if(!equal(bm.get(k),cm.get(k)))errors.push({type:'dependency',path:'inputs.'+k});
  }else if(name.startsWith('input:')){
   const id=name.slice(6);
   if(!bm.has(id))throw Error('Unknown locked input');
   if(!equal(bm.get(id),cm.get(id)))errors.push({type:'lock',path:'inputs.'+id});
  }else{
   if(!own(direct,name))throw Error('Unknown lock');
   for(const x of changes)if(direct[name].some(k=>x.path===k||x.path.startsWith(k+'.')))errors.push({type:'lock',path:x.path});
  }
 }
 return {ok:errors.length===0,errors,changes};
}
// Reserve before dispatch; report/settle only after an actual result. Unknown AI cost is never accepted.
class Budget {
 constructor({maxTrials,maxMillis,maxAiUnits},clock=Date.now){
  if(![maxTrials,maxMillis,maxAiUnits].every(Number.isSafeInteger)||maxTrials<1||maxMillis<1||maxAiUnits<0)throw Error('Invalid budget');
  Object.assign(this,{maxTrials,maxMillis,maxAiUnits,clock,started:clock(),used:0,usedAi:0,inFlight:new Map()});
 }
 reserve(id,aiUnits=0){
  if(id==null||this.inFlight.has(id))throw Error('Invalid or duplicate experiment');
  if(!Number.isSafeInteger(aiUnits)||aiUnits<0)return {ok:false,reason:'unknown_ai_cost'};
  if(this.clock()-this.started>=this.maxMillis)return {ok:false,reason:'time'};
  if(this.used+this.inFlight.size>=this.maxTrials)return {ok:false,reason:'trials'};
  if(this.usedAi+[...this.inFlight.values()].reduce((a,b)=>a+b,0)+aiUnits>this.maxAiUnits)return {ok:false,reason:'ai'};
  this.inFlight.set(id,aiUnits);return {ok:true};
 }
 settle(id,usedAi=0){
  if(!this.inFlight.has(id)||!Number.isSafeInteger(usedAi)||usedAi<0)throw Error('Unknown experiment or cost');
  if(usedAi>this.inFlight.get(id))throw Error('Actual AI cost exceeds reservation; do not dispatch further work');
  this.inFlight.delete(id);this.used++;this.usedAi+=usedAi;
 }
}
module.exports={changed,review,Budget};

