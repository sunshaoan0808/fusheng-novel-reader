/* 原著线 · 世界规则引擎原型（P1-i / RP_WORLDRULES）
 * 纯模块：Datalog-lite 关系推导、tell 私有信念、proposeAction 行动校验、
 * applyAction 事件效应/限跳限条传播、tick 时间推进。无 DOM/LLM/网络；返回新 state。
 * 导出：normalizeWorld/createWorldState/validateRules/defaultRules/deriveRelations/
 *       tell/proposeAction/applyAction/tick/reportWorld；CommonJS + globalThis.RP_WORLDRULES。
 * （下方为压缩后的实现，保持总行数受控；测试见 tests/test_worldrules_proto.js。） */
!function(root){"use strict";var EVENT_STATUS={canon:1,at_risk:1,invalidated:1,replaced:1,original:1},DANGEROUS=Object.create(null);DANGEROUS.__proto__=1,
DANGEROUS.constructor=1,DANGEROUS.prototype=1;function hasOwn(o,k){try{return Object.prototype.hasOwnProperty.call(o,k)}catch(e){return!1}}function ownGet(o,k){
try{return o&&"object"==typeof o&&hasOwn(o,k)?o[k]:void 0}catch(e){return}}function isObj(v){return!!v&&"object"==typeof v&&!Array.isArray(v)}
function cleanStr(v){if(null==v)return"";var s;try{s=String(v)}catch(e){return""}
return s.replace(/[\u0000-\u001f\u007f-\u009f]/g," ").replace(/[\u200b-\u200f\u202a-\u202e\ufeff]/g,"").replace(/\s+/g," ").trim()}function safeStr(v,max){
var s=cleanStr(v);return max>0&&s.length>max&&(s=max>1?s.slice(0,max-1)+"…":s.slice(0,max)),s}function safeId(v){if(null==v||"boolean"==typeof v)return""
;var s=cleanStr(v);return s.length>120&&(s=s.slice(0,120)),!s||DANGEROUS[s]?"":s}function safeNum(v,fallback){if("number"==typeof v&&isFinite(v))return v
;if("string"==typeof v&&v.trim()){var n=Number(v);if(isFinite(n))return n}return fallback}function clamp01(v,fallback){var n=safeNum(v,fallback)
;return isFinite(n)||(n=fallback),n<0&&(n=0),n>1&&(n=1),n}function cloneVal(v,depth,maxStr){if(null==v)return null
;if("string"==typeof v)return safeStr(v,maxStr||400);if("number"==typeof v)return isFinite(v)?v:0;if("boolean"==typeof v)return v;if(depth<=0)return""
;if(Array.isArray(v)){for(var arr=[],i=0;i<v.length&&i<80;i++)arr.push(cloneVal(v[i],depth-1,maxStr));return arr}if(isObj(v)){var keys,o={};try{
keys=Object.keys(v)}catch(e){keys=[]}for(var j=0;j<keys.length&&j<60;j++){var k=keys[j];if(!DANGEROUS[k]){var ck=cleanStr(k).slice(0,80);if(ck&&!DANGEROUS[ck]){
var val;try{val=v[k]}catch(e){continue}o[ck]=cloneVal(val,depth-1,maxStr)}}}return o}return""}function listIds(v,max){
for(var out=[],seen=Object.create(null),arr=Array.isArray(v)?v:null==v?[]:[v],i=0;i<arr.length&&out.length<(max||200);i++){var id=safeId(arr[i])
;id&&!seen[id]&&(seen[id]=1,out.push(id))}return out}function normalizeList(v,max){
for(var out=[],arr=Array.isArray(v)?v:null==v?[]:[v],i=0;i<arr.length&&out.length<(max||200);i++){var s,item=arr[i]
;if("string"==typeof item||"number"==typeof item)(s=safeStr(item,160))&&out.push(s);else if(isObj(item)){var o=cloneVal(item,3,160)
;o&&"object"==typeof o&&out.push(o)}}return out}function normTravel(v){var keys,out={};if(!isObj(v))return out;try{keys=Object.keys(v)}catch(e){keys=[]}
for(var i=0;i<keys.length&&i<100;i++){var k=safeId(keys[i]);if(k){var n=safeNum(ownGet(v,keys[i]),-1);n>=0&&n<=1e5&&(out[k]=n)}}return out}
function normAttrs(raw){var keys,out={ability:0,resource:0,trust:{}};if(!isObj(raw))return out;try{keys=Object.keys(raw)}catch(e){keys=[]}
for(var i=0;i<keys.length&&i<80;i++){var k=keys[i];if(!DANGEROUS[k]){var ck=cleanStr(k).slice(0,60);if(ck&&!DANGEROUS[ck]){var val;try{val=raw[k]}catch(e){
continue}if("ability"===ck||"resource"===ck)out[ck]=safeNum(val,0);else if("trust"===ck)if(isObj(val)){
for(var t={},tk=Object.keys(val),j=0;j<tk.length&&j<80;j++){var tid=safeId(tk[j]);if(tid){var tv=safeNum(ownGet(val,tk[j]),-1);tv>=0&&(t[tid]=clamp01(tv,0))}}
out.trust=t}else out.trust=clamp01(val,0);else if("busy"===ck||"timeOk"===ck)out[ck]="boolean"==typeof val?val:"busy"===ck?safeNum(val,0):!!val,
"busy"===ck&&0===out[ck]&&(out[ck]=!1);else if("busyUntilDay"===ck)out[ck]=Math.max(0,Math.floor(safeNum(val,0)));else if("relay"===ck||"relays"===ck){
var rel=[];if(isObj(val)){for(var rk=Object.keys(val),r=0;r<rk.length&&r<100;r++)if(ownGet(val,rk[r])){var rid=safeId(rk[r]);rid&&rel.push(rid)}
}else rel=listIds(val,100);out.relay=rel}else out[ck]=cloneVal(val,3,200)}}}return out}function normActor(raw,key,fallbackDay){
var o=isObj(raw)?raw:{},id=safeId(ownGet(o,"id")||key);if(!id)return null;var beliefs=function(raw,day){var out={},arr=[]
;if(Array.isArray(raw))arr=raw;else if(isObj(raw)){var keys;try{keys=Object.keys(raw)}catch(e){keys=[]}
for(var i=0;i<keys.length&&i<500;i++)if(!DANGEROUS[keys[i]]){var v=ownGet(raw,keys[i]);isObj(v)&&arr.push(Object.assign({id:keys[i]},v))}}
for(var a=0;a<arr.length&&a<500;a++){var b=arr[a];if(isObj(b)){var id=safeId(ownGet(b,"id")||ownGet(b,"factId"));id&&(out[id]={id:id,
text:safeStr(ownGet(b,"text")||id,300),confidence:clamp01(ownGet(b,"confidence"),.5),source:safeStr(ownGet(b,"source")||"",80),
learnedDay:Math.max(0,Math.floor(safeNum(ownGet(b,"learnedDay")||ownGet(b,"day"),day))),verified:!!ownGet(b,"verified")})}}return out
}(ownGet(o,"beliefs")||ownGet(o,"knowledge"),fallbackDay);return{id:id,name:safeStr(ownGet(o,"name")||id,80),factionId:(function(raw){var id=safeId(ownGet(raw,"factionId"));if(!id){var f=ownGet(raw,"faction");if(null==f)f=ownGet(raw,"affiliation");if(null==f)f=ownGet(raw,"group");if(isObj(f))f=ownGet(f,"id")||ownGet(f,"name");id=safeId(f)}return id})(o),
locationId:safeId(ownGet(o,"locationId")),alive:!(!1===ownGet(o,"alive")||0===ownGet(o,"alive")||"false"===ownGet(o,"alive")),
attrs:(function(raw){var a=normAttrs(ownGet(raw,"attrs")),oa=ownGet(raw,"attrs");if(hasOwn(raw,"trust")&&!(isObj(oa)&&hasOwn(oa,"trust")))a.trust=normAttrs({trust:ownGet(raw,"trust")}).trust;if(hasOwn(raw,"relay")&&!(isObj(oa)&&hasOwn(oa,"relay")))a.relay=normAttrs({relay:ownGet(raw,"relay")}).relay;return a})(o),beliefs:beliefs,goals:normalizeList(ownGet(o,"goals"),80),plan:normalizeList(ownGet(o,"plan"),80)}}
function normEvent(raw,key){var o=isObj(raw)?raw:{},id=safeId(ownGet(o,"id")||key);if(!id)return null;var st=cleanStr(ownGet(o,"status"));return{id:id,
title:safeStr(ownGet(o,"title")||id,160),status:EVENT_STATUS[st]?st:"canon",dependsOn:listIds(ownGet(o,"dependsOn"),120),
actorIds:listIds(ownGet(o,"actorIds"),120),stageId:safeId(ownGet(o,"stageId")),locationId:safeId(ownGet(o,"locationId"))}}function normLocations(raw){
var out={},arr=[];if(Array.isArray(raw))arr=raw;else if(isObj(raw)){var keys;try{keys=Object.keys(raw)}catch(e){keys=[]}
for(var i=0;i<keys.length&&i<300;i++)if(!DANGEROUS[keys[i]]){var lv=ownGet(raw,keys[i]);isObj(lv)&&arr.push(Object.assign({id:keys[i]},lv))}}
for(var a=0;a<arr.length&&a<300;a++){var l=arr[a];if(isObj(l)){var id=safeId(ownGet(l,"id"));id&&(out[id]={id:id,name:safeStr(ownGet(l,"name")||id,80),
travelDays:normTravel(ownGet(l,"travelDays")||ownGet(l,"travel"))})}}return out}function normFactions(raw){var out={},arr=[]
;if(Array.isArray(raw))arr=raw;else if(isObj(raw)){var keys;try{keys=Object.keys(raw)}catch(e){keys=[]}
for(var i=0;i<keys.length&&i<200;i++)if(!DANGEROUS[keys[i]]){var fv=ownGet(raw,keys[i]);isObj(fv)&&arr.push(Object.assign({id:keys[i]},fv))}}
for(var a=0;a<arr.length&&a<200;a++){var f=arr[a];if(isObj(f)){var id=safeId(ownGet(f,"id"));id&&(out[id]={id:id,name:safeStr(ownGet(f,"name")||id,80),
hostile:listIds(ownGet(f,"hostile"),100)})}}return out}function normPairList(raw,kind){var out=[],seen=Object.create(null);if(!Array.isArray(raw))return out
;for(var i=0;i<raw.length&&out.length<200;i++){var it=raw[i],pair=null;if(Array.isArray(it)&&it.length>=2)pair=[safeId(it[0]),safeId(it[1])];else if(isObj(it)){
pair=[safeId(ownGet(it,"a")||ownGet(it,"from")||ownGet(it,"actorId")||ownGet(it,"actor")),safeId(ownGet(it,"b")||ownGet(it,"to")||ownGet(it,"factId")||ownGet(it,"fact")||ownGet(it,"factionId"))]
}if(pair&&pair[0]&&pair[1]){var k=pair[0]+""+pair[1];seen[k]||(seen[k]=1,out.push(pair))}}return out}function normalizeWorld(raw){raw=function(raw){
if("string"==typeof raw)try{var p=JSON.parse(raw);return isObj(p)?p:{}}catch(e){return{}}return raw}(raw)
;var o=isObj(raw)?raw:{},day=Math.max(0,Math.min(1e8,Math.floor(safeNum(ownGet(o,"day"),0)))),out={v:1,day:day,locations:normLocations(ownGet(o,"locations")),
factions:normFactions(ownGet(o,"factions")),actors:{},events:{},relations:{allied:[],enemy:[],informed:[]},log:[]},actorsRaw=ownGet(o,"actors"),akeys=[]
;if(Array.isArray(actorsRaw))for(var i=0;i<actorsRaw.length&&i<500;i++){var a=actorsRaw[i];if(isObj(a)){var aid=safeId(ownGet(a,"id"))
;aid&&!out.actors[aid]&&(out.actors[aid]=normActor(a,aid,day))}}else if(isObj(actorsRaw)){try{akeys=Object.keys(actorsRaw)}catch(e){akeys=[]}
for(var j=0;j<akeys.length&&j<500;j++)if(!DANGEROUS[akeys[j]]){var av=normActor(ownGet(actorsRaw,akeys[j]),akeys[j],day);av&&(out.actors[av.id]=av)}}
var eventsRaw=ownGet(o,"events"),ekeys=[];if(Array.isArray(eventsRaw))for(var x=0;x<eventsRaw.length&&x<5e3;x++){var ev=eventsRaw[x];if(isObj(ev)){
var eid=safeId(ownGet(ev,"id"));eid&&!out.events[eid]&&(out.events[eid]=normEvent(ev,eid))}}else if(isObj(eventsRaw)){try{ekeys=Object.keys(eventsRaw)}catch(e){
ekeys=[]}for(var y=0;y<ekeys.length&&y<5e3;y++)if(!DANGEROUS[ekeys[y]]){var evv=normEvent(ownGet(eventsRaw,ekeys[y]),ekeys[y]);evv&&(out.events[evv.id]=evv)}}
var rel=ownGet(o,"relations");isObj(rel)&&(out.relations.allied=normPairList(ownGet(rel,"allied")),out.relations.enemy=normPairList(ownGet(rel,"enemy")),
out.relations.informed=normPairList(ownGet(rel,"informed")));var logRaw=ownGet(o,"log")
;if(Array.isArray(logRaw))for(var z=Math.max(0,logRaw.length-500);z<logRaw.length;z++)isObj(logRaw[z])&&out.log.push(cloneVal(logRaw[z],4,300));return out}
function isDatalogRule(r){return isObj(r)&&isObj(ownGet(r,"head"))&&Array.isArray(ownGet(r,"body"))}function isActionRule(r){
return!!isObj(r)&&("action"===cleanStr(ownGet(r,"kind"))||!isDatalogRule(r)&&(isObj(ownGet(r,"when"))||isObj(ownGet(r,"require")))&&!cleanStr(ownGet(r,"trigger")))
}function isEffectRule(r){
return!!isObj(r)&&("effect"===cleanStr(ownGet(r,"kind"))||!(isDatalogRule(r)||!cleanStr(ownGet(r,"trigger"))&&!cleanStr(ownGet(r,"on"))))}function normAtom(a){
if(!isObj(a))return null;var rel=cleanStr(ownGet(a,"rel"));if(!rel)return null;var notFlag=!0===ownGet(a,"not");if(/^not\s+/i.test(rel)&&(notFlag=!0,
rel=rel.replace(/^not\s+/i,"")),!rel)return null;var args=ownGet(a,"args");Array.isArray(args)||(args=[]);var out={rel:rel,
args:args=args.slice(0,8).map(function(v){return"number"==typeof v?isFinite(v)?v:0:"string"==typeof v?safeStr(v,120):"boolean"==typeof v?v:safeStr(v,120)})}
;if((notFlag||ownGet(a,"not"))&&(out.not=!0),void 0!==ownGet(a,"min")||void 0!==ownGet(a,"threshold")){
var mn=safeNum(void 0!==ownGet(a,"min")?ownGet(a,"min"):ownGet(a,"threshold"),NaN);isFinite(mn)&&(out.min=mn)}if(void 0!==ownGet(a,"max")){
var mx=safeNum(ownGet(a,"max"),NaN);isFinite(mx)&&(out.max=mx)}return out}function cloneRule(r,idx){var o=cloneVal(r,5,500)
;return(o=isObj(o)?o:{}).id=safeId(ownGet(r,"id"))||"rule-"+idx,o.priority=safeNum(ownGet(r,"priority"),0),isDatalogRule(r)?(o.kind="derive",
o):(isEffectRule(r)?o.kind="effect":isActionRule(r)&&(o.kind="action"),o)}function validateRules(rules){var errors=[],valid=[];if(!Array.isArray(rules))return{
ok:!1,rules:[],errors:[{index:-1,ruleId:"",code:"invalid_rules",message:"rules 必须是数组"}],conflicts:[]}
;for(var seen=Object.create(null),i=0;i<rules.length&&i<2e3;i++){var raw=rules[i];if(isObj(raw)){var id=safeId(ownGet(raw,"id"));if(id)if(seen[id])errors.push({
index:i,ruleId:id,code:"duplicate_id",message:"规则 id 重复"});else{var ok=!0;if(isDatalogRule(raw)){var head=ownGet(raw,"head")
;cleanStr(ownGet(head,"rel"))&&Array.isArray(ownGet(head,"args"))||(errors.push({index:i,ruleId:id,code:"bad_head",message:"推导规则 head 无效"}),ok=!1)
;var body=ownGet(raw,"body");if(ok){body.length||(errors.push({index:i,ruleId:id,code:"bad_body",message:"推导规则 body 为空"}),ok=!1)
;for(var b=0;b<body.length&&ok;b++)normAtom(body[b])||(errors.push({index:i,ruleId:id,code:"bad_body_atom",message:"body 原子无效"}),ok=!1)}var normHead=ok?{
rel:cleanStr(ownGet(head,"rel")),args:ownGet(head,"args")}:null;ok&&!Array.isArray(normHead.args)&&(ok=!1)}else if(isEffectRule(raw)||isActionRule(raw)){
var eff=ownGet(raw,"effect");if(void 0===eff||isObj(eff)||Array.isArray(eff)||(errors.push({index:i,ruleId:id,code:"bad_effect",message:"规则 effect 无效"}),ok=!1),
isActionRule(raw)){var w=ownGet(raw,"when");void 0===w||isObj(w)||(errors.push({index:i,ruleId:id,code:"bad_when",message:"when 无效"}),ok=!1)
}else cleanStr(ownGet(raw,"trigger"))||cleanStr(ownGet(raw,"on"))||isObj(ownGet(raw,"when"))||(errors.push({index:i,ruleId:id,code:"bad_trigger",
message:"效应规则缺 trigger/on"}),ok=!1)}else errors.push({index:i,ruleId:id,code:"unknown_kind",message:"无法识别规则类型"}),ok=!1;if(ok&&!1!==ownGet(raw,"enabled")){
seen[id]=1;var cr=cloneRule(raw,i);cr._idx=i,valid.push(cr)}}else errors.push({index:i,ruleId:"",code:"missing_id",message:"规则缺 id"})}else errors.push({index:i,
ruleId:"",code:"invalid_rule",message:"规则必须是对象"})}valid.sort(function(a,b){return b.priority!==a.priority?b.priority-a.priority:a._idx-b._idx})
;for(var v=0;v<valid.length;v++)delete valid[v]._idx;return{ok:0===errors.length,rules:valid,errors:errors,conflicts:[]}}function isVar(v){
return"string"==typeof v&&/^[A-Z][A-Za-z0-9_]*$/.test(v)}function addFact(store,rel,tuple,ruleId,priority,conflicts,queue){store.list[rel]||(store.list[rel]=[],
store.keys[rel]=Object.create(null),store.proof[rel]=Object.create(null));var key=function(tuple){return tuple.map(function(v){
return"number"==typeof v?"n:"+v:"s:"+String(v)}).join("")}(tuple);if(store.keys[rel][key]){var old=store.proof[rel][key];if(old&&old.ruleId!==ruleId){
var winner=old,loser={ruleId:ruleId,priority:priority};priority>old.priority&&(winner={ruleId:ruleId,priority:priority},loser=old,store.proof[rel][key]=winner)
;var cf=winner.ruleId+""+loser.ruleId+""+rel+""+key;conflicts&&!conflicts._seen[cf]&&(conflicts._seen[cf]=1,conflicts.list.push({type:"rule_conflict",
relation:rel,args:tuple.slice(),winner:winner.ruleId,loser:loser.ruleId,reason:winner.priority>loser.priority?"higher priority":"stable rule order"}))}return!1}
var count=0;for(var r in store.keys)count+=Object.keys(store.keys[r]).length;return!(count>=8e3)&&(store.list[rel].push(tuple),store.keys[rel][key]=1,
store.proof[rel][key]={ruleId:ruleId,priority:priority},queue&&queue.push([rel,tuple]),!0)}function resolveArg(v,env){return isVar(v)?env[v]:v}
function matchTuple(atom,tuple,env){var args=atom.args||[],rel=atom.rel,need=args.length;if("trusts"===rel){if(args.length<2||tuple.length<2)return null
;if(3===args.length&&"number"==typeof args[2]){if("number"!=typeof tuple[2]||tuple[2]<args[2])return null;need=2}}if(need>tuple.length)return null
;if(void 0!==atom.min){var tv=tuple.length>need?tuple[tuple.length-1]:tuple[need-1];if("number"!=typeof tv||tv<atom.min)return null}if(void 0!==atom.max){
var mv=tuple.length>need?tuple[tuple.length-1]:tuple[need-1];if("number"!=typeof mv||mv>atom.max)return null}var next={};for(var k in env)next[k]=env[k]
;for(var i=0;i<need;i++){var a=args[i],tv2=tuple[i];if(isVar(a))if(hasOwn(next,a)){if(next[a]!==tv2)return null}else next[a]=tv2;else if(a!==tv2)return null}
return next}function evalBody(store,body){for(var envs=[{}],i=0;i<body.length&&envs.length;i++){var atom=body[i];if(!atom){envs=[];break}
if("neq"!==atom.rel&&"eq"!==atom.rel){var tuples=store.list[atom.rel]||[];if(atom.not){for(var kept=[],k=0;k<envs.length;k++){
for(var matched=!1,m=0;m<tuples.length;m++)if(matchTuple(atom,tuples[m],envs[k])){matched=!0;break}matched||kept.push(envs[k])}envs=kept}else{
for(var out=[],x=0;x<envs.length;x++)for(var y=0;y<tuples.length;y++){var env2=matchTuple(atom,tuples[y],envs[x]);env2&&out.push(env2)}envs=out.slice(0,2e3)}
}else{for(var nextEnvs=[],e=0;e<envs.length;e++){var va=resolveArg(atom.args[0],envs[e]),vb=resolveArg(atom.args[1],envs[e])
;("neq"===atom.rel&&va!==vb||"eq"===atom.rel&&va===vb)&&nextEnvs.push(envs[e])}envs=nextEnvs}}return envs}function pairsOf(store,rel){
for(var out=[],list=store.list[rel]||[],i=0;i<list.length;i++)out.push(list[i].slice(0,2));return out.sort(function(a,b){
return a[0]!==b[0]?a[0]<b[0]?-1:1:a[1]<b[1]?-1:a[1]>b[1]?1:0}),out}function defaultRules(){return[{id:"default-allied-same-faction",kind:"derive",priority:50,
head:{rel:"allied",args:["X","Y"]},body:[{rel:"member",args:["X","F"]},{rel:"member",args:["Y","F"]},{rel:"neq",args:["X","Y"]},{rel:"hostile",args:["F","F"],
not:!0}]},{id:"default-enemy-hostile-factions",kind:"derive",priority:50,head:{rel:"enemy",args:["X","Y"]},body:[{rel:"member",args:["X","F1"]},{rel:"member",
args:["Y","F2"]},{rel:"hostile",args:["F1","F2"]},{rel:"neq",args:["X","Y"]}]},{id:"default-informed-relay-trust",kind:"derive",priority:50,head:{
rel:"informed",args:["B","Fact"]},body:[{rel:"informed",args:["A","Fact"]},{rel:"relay",args:["A","B"]},{rel:"trusts",args:["B","A",.6]}]}]}
function normalizeFact(fact,info){var factId="",text="";return"string"==typeof fact||"number"==typeof fact?(text=safeStr(fact,300),
factId=safeId(info&&info.factId)||safeId(text.slice(0,80))):isObj(fact)?(factId=safeId(ownGet(fact,"id")||ownGet(fact,"factId")),
text=safeStr(ownGet(fact,"text")||ownGet(fact,"label")||factId,300),
factId||(factId=safeId(ownGet(info,"factId"))||safeId(text.slice(0,80)))):info&&info.factId&&(factId=safeId(info.factId),text=safeStr(info.text||factId,300)),{
id:factId,text:text}}function addBeliefToActor(actor,belief){var old=actor.beliefs[belief.id];if(old){var conf=Math.max(old.confidence,belief.confidence)
;actor.beliefs[belief.id]={id:belief.id,text:belief.text||old.text,confidence:conf,source:belief.confidence>old.confidence?belief.source:old.source,
learnedDay:belief.confidence>old.confidence?belief.learnedDay:old.learnedDay,verified:old.verified||belief.verified}}else actor.beliefs[belief.id]=belief}
function findActorRule(rules,action){for(var matches=[],i=0;i<rules.length;i++){var r=rules[i];if("action"===r.kind){
var w=isObj(r.when)?r.when:{},wantType=cleanStr(ownGet(w,"type")||ownGet(r,"actionType"));if(!wantType||wantType===action.type){
var wActor=safeId(ownGet(w,"actorId"));if(!wActor||wActor===action.actorId){var wEvent=safeId(ownGet(w,"eventId"))
;wEvent&&wEvent!==action.eventId||matches.push(r)}}}}return matches}function eqlJson(a,b){return JSON.stringify(a)===JSON.stringify(b)}
function proposeAction(world,action,rules){var w=normalizeWorld(world),vr=validateRules(null==rules?[]:rules),violations=[];function bad(code,message){
violations.push({code:code,message:message})}if(!isObj(action))return{ok:!1,accepted:!1,violations:[{code:"invalid_action",message:"action 必须是对象"}],action:null,
ruleConflicts:[]};var act=cloneVal(action,5,400);act.type=cleanStr(ownGet(action,"type")),act.actorId=safeId(ownGet(action,"actorId")),
act.id=safeId(ownGet(action,"id")),act.type||bad("missing_type","缺少行动类型"),act.actorId||bad("missing_actor","缺少 actorId")
;var conflicts=[],profile=function(action,rules,conflicts){
for(var merged={},owner={},actionRules=findActorRule(rules,action),forbidden=!1,i=0;i<actionRules.length;i++){var r=actionRules[i]
;(!0===r.forbid||isObj(r.when)&&!0===r.when.forbid)&&(forbidden=!0);for(var req=isObj(r.require)?r.require:{},keys=Object.keys(req),k=0;k<keys.length;k++){
var key=keys[k];DANGEROUS[key]||(hasOwn(merged,key)?eqlJson(merged[key],req[key])||conflicts.push({type:"requirement_conflict",key:key,winner:owner[key],
loser:r.id,winnerValue:merged[key],loserValue:cloneVal(req[key],3,200),reason:"higher priority / stable order"}):(merged[key]=cloneVal(req[key],3,300),
owner[key]=r.id))}}
if(isObj(action.requires))for(var ak=Object.keys(action.requires),a=0;a<ak.length;a++)DANGEROUS[ak[a]]||(merged[ak[a]]=cloneVal(action.requires[ak[a]],3,300))
;return{require:merged,actionRules:actionRules,forbidden:forbidden,conflicts:conflicts}}(act,vr.rules,conflicts),req=profile.require
;profile.forbidden&&bad("forbidden_by_rule","规则禁止该行动");var attrs,day,actor=act.actorId?w.actors[act.actorId]:null
;if(actor?actor.alive||bad("actor_dead","行动者已死亡"):bad("actor_missing","行动者不存在"),actor){var event=null;act.eventId&&(act.eventId=safeId(act.eventId),
(event=w.events[act.eventId])||bad("event_missing","事件不存在")),
event&&event.actorIds.length&&!1!==req.requireActorInEvent&&!1!==act.requireActorInEvent&&event.actorIds.indexOf(actor.id)<0&&bad("actor_not_in_event","行动者不是该事件相关角色")
;var factId=safeId(req.factId||act.factId||isObj(act.evidence)&&(act.evidence.factId||act.evidence.id));if(factId){var belief=actor.beliefs[factId];if(belief){
var minConf=safeNum(req.minConfidence,.6)
;void 0===minConf&&(minConf=.6),belief.confidence>=minConf||bad("low_confidence","信念置信度不足："+belief.confidence+" < "+minConf)}else bad("no_evidence","行动者不知道该事实")
}var actDay=void 0===act.day||null===act.day?w.day:Math.floor(safeNum(act.day,w.day))
;void 0!==act.day&&null!==act.day&&(actDay<w.day&&bad("day_in_past","行动日期早于当前日"),actDay>w.day&&bad("not_yet","行动日期未到，需先 tick")),attrs=actor.attrs,day=actDay,
isObj(attrs)&&(!0===attrs.busy||("number"==typeof attrs.busy&&isFinite(attrs.busy)&&attrs.busy>0&&attrs.busy!==day?!(attrs.busy>=1e3||void 0!==attrs.busyUntilDay)||attrs.busy>day:"number"==typeof attrs.busyUntilDay&&attrs.busyUntilDay>day))&&!0!==req.allowBusy&&!0!==act.allowBusy&&bad("actor_busy","行动者当前忙碌/没有时间"),
!0===req.timeOk&&actor.attrs&&!1===actor.attrs.timeOk&&bad("time_not_ok","行动者当前没有可用时间"),!1===req.timeOk&&bad("time_not_ok","规则要求此时无时间")
;var ab=safeNum(req.ability,NaN);!isFinite(ab)||safeNum(actor.attrs.ability,0)>=ab||bad("ability_insufficient","能力不足："+safeNum(actor.attrs.ability,0)+" < "+ab)
;var res=safeNum(req.resource,NaN)
;!isFinite(res)||safeNum(actor.attrs.resource,0)>=res||bad("resource_insufficient","资源不足："+safeNum(actor.attrs.resource,0)+" < "+res)
;var evLoc=event?event.locationId:"",targetLoc=safeId(act.locationId||req.locationId||evLoc)
;if(targetLoc)if(w.locations[targetLoc])if(actor.locationId&&w.locations[actor.locationId]){var dist=function(world,fromId,toId){if(fromId===toId)return 0
;if(!world.locations[fromId]||!world.locations[toId])return 1/0;var dist=Object.create(null);dist[fromId]=0;for(var queue=[fromId];queue.length;){
queue.sort(function(a,b){return dist[a]-dist[b]});var cur=queue.shift(),loc=world.locations[cur];if(loc){
for(var keys=Object.keys(loc.travelDays||{}),k=0;k<keys.length;k++){var to=keys[k],nd=dist[cur]+loc.travelDays[to];(!(to in dist)||nd<dist[to])&&(dist[to]=nd,
queue.push(to))}for(var all=Object.keys(world.locations),i=0;i<all.length;i++){var other=world.locations[all[i]]
;if(other&&isObj(other.travelDays)&&"number"==typeof other.travelDays[cur]){var nd2=dist[cur]+other.travelDays[cur]
;(!(other.id in dist)||nd2<dist[other.id])&&(dist[other.id]=nd2,queue.push(other.id))}}}}return toId in dist?dist[toId]:1/0
}(w,actor.locationId,targetLoc),maxTravel=safeNum(void 0!==req.maxTravelDays?req.maxTravelDays:act.maxTravelDays,1)
;void 0!==maxTravel&&isFinite(maxTravel)||(maxTravel=1),
isFinite(dist)?dist>maxTravel&&bad("location_too_far","路程 "+dist+" 天超过上限 "+maxTravel):bad("location_unreachable","目标地点不可达")
}else bad("actor_location_missing","行动者位置未知");else bad("location_missing","目标地点不存在");if(act.targetId&&(act.targetId=safeId(act.targetId),
act.targetId&&"move"!==act.type&&"avoid_event"!==act.type)){var tgt=w.actors[act.targetId]
;tgt?tgt.alive||bad("target_dead","目标角色已死亡"):bad("target_missing","目标角色不存在")}}return violations.length?{ok:!1,accepted:!1,violations:violations,action:act,
actorId:act.actorId,type:act.type,ruleConflicts:conflicts}:{ok:!0,accepted:!0,action:act,requires:req,ruleConflicts:conflicts,violations:[],actorId:act.actorId,
type:act.type}}var api={VERSION:1,EVENT_STATUS:EVENT_STATUS,createWorldState:function(seed){return normalizeWorld(seed)},normalizeWorld:normalizeWorld,
validateRules:validateRules,defaultRules:defaultRules,deriveRelations:function(world,rules,opts){var w=normalizeWorld(world);opts=isObj(opts)?opts:{}
;var vr=validateRules(null==rules?[{id:"default-allied-same-faction",kind:"derive",priority:50,head:{rel:"allied",args:["X","Y"]},body:[{rel:"member",
args:["X","F"]},{rel:"member",args:["Y","F"]},{rel:"neq",args:["X","Y"]},{rel:"hostile",args:["F","F"],not:!0}]},{id:"default-enemy-hostile-factions",
kind:"derive",priority:50,head:{rel:"enemy",args:["X","Y"]},body:[{rel:"member",args:["X","F1"]},{rel:"member",args:["Y","F2"]},{rel:"hostile",args:["F1","F2"]
},{rel:"neq",args:["X","Y"]}]},{id:"default-informed-relay-trust",kind:"derive",priority:50,head:{rel:"informed",args:["B","Fact"]},body:[{rel:"informed",
args:["A","Fact"]},{rel:"relay",args:["A","B"]},{rel:"trusts",args:["B","A",.6]}]}]:rules),store={list:Object.create(null),keys:Object.create(null),
proof:Object.create(null)},conflicts={list:[],_seen:Object.create(null)};!function(world,store,conflicts){var aid,fid;for(aid in world.actors){
var a=world.actors[aid];a.factionId&&world.factions[a.factionId]&&addFact(store,"member",[aid,a.factionId],"$base",1/0,conflicts,null);var attrs=a.attrs||{}
;if(isObj(attrs.trust))for(var tk=Object.keys(attrs.trust),i=0;i<tk.length;i++){var tv=attrs.trust[tk[i]]
;tk[i]!==aid&&"number"==typeof tv&&addFact(store,"trusts",[aid,tk[i],tv],"$base",1/0,conflicts,null)
}else if("number"==typeof attrs.trust)for(fid in world.actors)fid!==aid&&addFact(store,"trusts",[aid,fid,attrs.trust],"$base",1/0,conflicts,null)
;for(var rels=Array.isArray(attrs.relay)?attrs.relay:[],r=0;r<rels.length;r++)rels[r]!==aid&&addFact(store,"relay",[aid,rels[r]],"$base",1/0,conflicts,null)
;for(var bkeys=Object.keys(a.beliefs||{}),b=0;b<bkeys.length;b++)addFact(store,"informed",[aid,bkeys[b]],"$base",1/0,conflicts,null)}
for(fid in world.factions)for(var f=world.factions[fid],h=0;h<f.hostile.length;h++)addFact(store,"hostile",[fid,f.hostile[h]],"$base",1/0,conflicts,null)
}(w,store,conflicts);for(var maxIter=Math.max(0,Math.min(50,Math.floor(safeNum(opts.maxIterations,50)))),iterations=0,converged=!1,iter=0;iter<maxIter;iter++){
for(var queue=[],r=0;r<vr.rules.length;r++){var rule=vr.rules[r];if("derive"===rule.kind){for(var body=[],b=0;b<rule.body.length;b++){
var na=normAtom(rule.body[b]);na&&body.push(na)}if(body.length)for(var envs=evalBody(store,body),e=0;e<envs.length&&e<2e3;e++){
for(var args=rule.head.args||[],vals=[],okHead=!0,a=0;a<args.length&&a<8;a++){var v=resolveArg(args[a],envs[e]);if(isVar(args[a])&&void 0===v){okHead=!1;break}
vals.push(v)}okHead&&vals.length&&addFact(store,rule.head.rel,vals,rule.id,rule.priority,conflicts,queue)}}}if(!queue.length){converged=!0;break}iterations++}
0===maxIter&&(converged=!0);var derived={allied:pairsOf(store,"allied"),enemy:pairsOf(store,"enemy"),informed:pairsOf(store,"informed")};w.relations={
allied:derived.allied,enemy:derived.enemy,informed:derived.informed}
;for(var i=0;i<derived.allied.length;i++)for(var j=0;j<derived.enemy.length;j++)if(derived.allied[i][0]===derived.enemy[j][0]&&derived.allied[i][1]===derived.enemy[j][1]){
conflicts.list.push({type:"relation_conflict",relation:"allied/enemy",args:derived.allied[i].slice(),winner:"allied",loser:"enemy",reason:"both derived"}),
i=derived.allied.length;break}return{ok:!0,world:w,derived:derived,iterations:iterations,converged:converged,conflicts:conflicts.list,rules:vr.rules,
errors:vr.errors}},tell:function(world,info){var w=normalizeWorld(world);if(!isObj(info))return{ok:!1,world:w,belief:null,violations:[{code:"invalid_info",
message:"tell 参数必须是对象"}]};var toId=safeId(ownGet(info,"toId")),fromId=safeId(ownGet(info,"fromId")),to=toId?w.actors[toId]:null;if(!to)return{ok:!1,world:w,
belief:null,violations:[{code:"actor_missing",message:"toId 不存在"}]};var f=normalizeFact(ownGet(info,"fact"),info);if(!f.id)return{ok:!1,world:w,belief:null,
violations:[{code:"fact_missing",message:"缺少事实 id/text"}]};var conf=function(world,toId,fromId,info,credibility){
var cred=safeNum(credibility,safeNum(info?ownGet(info,"confidence"):void 0,NaN));isFinite(cred)||(cred=.5),cred=clamp01(cred,.5)
;var actor=toId&&world.actors[toId],trust=actor&&actor.attrs&&isObj(actor.attrs.trust)&&fromId?actor.attrs.trust[fromId]:void 0
;return"number"==typeof trust&&!0===ownGet(info,"useTrust")&&(cred=clamp01(cred*(.5+.5*trust),cred)),cred
}(w,toId,fromId,info,ownGet(info,"credibility")),belief={id:f.id,text:f.text||f.id,confidence:conf,
source:safeStr(ownGet(info,"source")||(fromId?"from:"+fromId:"tell"),80),learnedDay:w.day,verified:!!ownGet(info,"verified")
},before=to.beliefs[f.id]?JSON.stringify(to.beliefs[f.id]):"";addBeliefToActor(to,belief);var changed=JSON.stringify(to.beliefs[f.id])!==before;return{ok:!0,
world:w,belief:to.beliefs[f.id],factId:f.id,toId:toId,fromId:fromId,day:w.day,changed:changed,violations:[]}},proposeAction:proposeAction,
applyAction:function(world,action,rules,opts){var w=normalizeWorld(world);opts=isObj(opts)?opts:{};var vr=validateRules(null==rules?[]:rules)
;if(!isObj(action))return{ok:!1,accepted:!1,applied:!1,world:w,violations:[{code:"invalid_action",message:"action 必须是对象"}],changes:[],action:null}
;var actPreview=cloneVal(action,5,400);actPreview.type=cleanStr(ownGet(action,"type")),actPreview.actorId=safeId(ownGet(action,"actorId")),
actPreview.id=safeId(ownGet(action,"id"));var key=function(action){
var _fid=safeId(isObj(action.requires)&&(ownGet(action.requires,"factId")||ownGet(action.requires,"id"))||ownGet(action,"factId")||isObj(action.evidence)&&(ownGet(action.evidence,"factId")||ownGet(action.evidence,"id"))||"")
;return action.id?action.id:"auto:"+[action.type,action.actorId,action.eventId||"",_fid].join("|")
}(actPreview),prev=function(world,key){for(var i=world.log.length-1;i>=0;i--){var e=world.log[i];if(isObj(e)&&e.actionId===key&&"action"===e.type)return e}
return null}(w,key);if(prev)return{ok:!0,accepted:!0,applied:!1,duplicate:!0,world:w,action:actPreview,changes:[],logEntry:prev,violations:[]}
;var prop=proposeAction(w,action,rules);if(!prop.ok)return{ok:!1,accepted:!1,applied:!1,world:w,action:prop.action,violations:prop.violations,changes:[],
ruleConflicts:prop.ruleConflicts||[]};var conflicts=(prop.ruleConflicts||[]).slice(),eff=function(action,actionRules,conflicts){
for(var eff={},owner={},i=0;i<actionRules.length;i++)for(var r=actionRules[i],src=isObj(r.effect)?r.effect:{},keys=Object.keys(src),k=0;k<keys.length;k++){
var key=keys[k];DANGEROUS[key]||(hasOwn(eff,key)?eqlJson(eff[key],src[key])||conflicts.push({type:"effect_conflict",key:key,winner:owner[key],loser:r.id,
winnerValue:cloneVal(eff[key],3,200),loserValue:cloneVal(src[key],3,200),reason:"higher priority / stable order"}):(eff[key]=cloneVal(src[key],4,400),
owner[key]=r.id))}var own=isObj(action.effect)?action.effect:isObj(action.onAccept)?action.onAccept:null
;if(own)for(var ok=Object.keys(own),o=0;o<ok.length;o++)DANGEROUS[ok[o]]||(eff[ok[o]]=cloneVal(own[ok[o]],4,400));return{effect:eff,conflicts:conflicts}
}(prop.action,findActorRule(vr.rules,prop.action),conflicts).effect,changes=[];!function(w,actor,eff,changes,key,day){if(void 0!==eff.plan){
var plan=normalizeList(eff.plan,80);JSON.stringify(plan)!==JSON.stringify(actor.plan)&&(actor.plan=plan,changes.push({kind:"actor_plan",actorId:actor.id,
to:plan.slice()}))}void 0!==eff.goals&&(actor.goals=normalizeList(eff.goals,80),changes.push({kind:"actor_goals",actorId:actor.id,to:actor.goals.slice()}))
;var moveTo=safeId(eff.locationId||eff.moveTo);if(moveTo&&w.locations[moveTo]&&actor.locationId!==moveTo){var fromLoc=actor.locationId;actor.locationId=moveTo,
changes.push({kind:"actor_location",actorId:actor.id,from:fromLoc,to:moveTo})}
if(isObj(eff.attrs))for(var ak=Object.keys(eff.attrs),i=0;i<ak.length;i++)if(!DANGEROUS[ak[i]]){var k=cleanStr(ak[i]).slice(0,60);if(k){
var before=actor.attrs[k];"ability"===k||"resource"===k?actor.attrs[k]=safeNum(eff.attrs[ak[i]],safeNum(before,0)):"trust"===k?actor.attrs.trust=normAttrs({
trust:eff.attrs[ak[i]]}).trust:"relay"===k?actor.attrs.relay=listIds(eff.attrs[ak[i]],100):actor.attrs[k]=cloneVal(eff.attrs[ak[i]],3,200),
JSON.stringify(before)!==JSON.stringify(actor.attrs[k])&&changes.push({kind:"actor_attr",actorId:actor.id,attr:k,from:cloneVal(before,3,100),
to:cloneVal(actor.attrs[k],3,100)})}}if(void 0!==eff.resource){var nr=safeNum(eff.resource,NaN);if(isFinite(nr)&&actor.attrs.resource!==nr){
var oldR=actor.attrs.resource;actor.attrs.resource=nr,changes.push({kind:"actor_attr",actorId:actor.id,attr:"resource",from:oldR,to:nr})}}
if(isObj(eff.resources))for(var rk=Object.keys(eff.resources),r=0;r<rk.length;r++){var key2=cleanStr(rk[r]);if(key2&&!DANGEROUS[key2]){
var beforeR=actor.attrs[key2];actor.attrs[key2]=safeNum(eff.resources[rk[r]],0),beforeR!==actor.attrs[key2]&&changes.push({kind:"actor_attr",actorId:actor.id,
attr:key2,from:beforeR,to:actor.attrs[key2]})}}if(Array.isArray(eff.beliefs))for(var b=0;b<eff.beliefs.length&&b<100;b++){var f=eff.beliefs[b];if(isObj(f)){
var nf=normalizeFact(f,f);if(nf.id){var bb={id:nf.id,text:nf.text||nf.id,confidence:clamp01(ownGet(f,"confidence"),.6),
source:safeStr(ownGet(f,"source")||key,80),learnedDay:day,verified:!!ownGet(f,"verified")};addBeliefToActor(actor,bb),changes.push({kind:"belief",
actorId:actor.id,factId:nf.id,confidence:bb.confidence})}}}if(isObj(eff.belief)){
var bi=eff.belief,toId=safeId(ownGet(bi,"toId")||actor.id),targetActor=w.actors[toId];if(targetActor){var bf=normalizeFact(ownGet(bi,"fact")||bi,bi);if(bf.id){
var nb={id:bf.id,text:bf.text||bf.id,confidence:clamp01(ownGet(bi,"confidence"),.6),source:safeStr(ownGet(bi,"source")||key,80),learnedDay:day,
verified:!!ownGet(bi,"verified")};addBeliefToActor(targetActor,nb),changes.push({kind:"belief",actorId:toId,factId:bf.id,confidence:nb.confidence})}}}
}(w,w.actors[prop.action.actorId],eff,changes,key,w.day)
;var maxDepth=Math.max(0,Math.min(20,Math.floor(safeNum(opts.maxDepth,2)))),maxInvalidated=Math.max(0,Math.min(500,Math.floor(safeNum(opts.maxInvalidated,8)))),roots=[],rootId=safeId(eff.eventId||prop.action.eventId)
;rootId&&roots.push(rootId);var invList=[]
;"string"==typeof eff.invalidateEvent?invList.push(eff.invalidateEvent):Array.isArray(eff.invalidateEvent)&&(invList=invList.concat(eff.invalidateEvent)),
"string"==typeof eff.invalidateEvents?invList.push(eff.invalidateEvents):Array.isArray(eff.invalidateEvents)&&(invList=invList.concat(eff.invalidateEvents))
;for(var iv=0;iv<invList.length;iv++){var rid=safeId(invList[iv]);rid&&roots.push(rid)}var rootStatus=cleanStr(eff.eventStatus||eff.status)
;roots.length&&rootStatus&&!EVENT_STATUS[rootStatus]&&(rootStatus=""),roots.length&&"invalidated"===rootStatus&&invList.length
;var eventsChanged=[],propagate="invalidated"===rootStatus||invList.length>0;if(roots.length||isObj(eff.events)){
for(var adj=Object.create(null),eids=Object.keys(w.events).sort(),ei=0;ei<eids.length;ei++)for(var evObj=w.events[eids[ei]],d=0;d<evObj.dependsOn.length;d++){
var dep=evObj.dependsOn[d];w.events[dep]&&(adj[dep]||(adj[dep]=[]),adj[dep].indexOf(eids[ei])<0&&adj[dep].push(eids[ei]))}
for(var queue=[],bestDepth=Object.create(null),rootSet=Object.create(null),rr=0;rr<roots.length;rr++)w.events[roots[rr]]&&!rootSet[roots[rr]]&&(rootSet[roots[rr]]=1,
bestDepth[roots[rr]]=0,queue.push({id:roots[rr],depth:0}));queue.sort(function(a,b){return a.depth-b.depth||(a.id<b.id?-1:1)})
;for(var invalidatedCount=0,visited=Object.create(null);queue.length;){queue.sort(function(a,b){return a.depth-b.depth||(a.id<b.id?-1:1)});var cur=queue.shift()
;if(!visited[cur.id]){visited[cur.id]=1;var evc=w.events[cur.id];if(evc){var isRoot=0===cur.depth,target=null
;if(isRoot&&rootStatus?target=rootStatus:isRoot&&invList.length?target="invalidated":cur.depth>0&&(cur.depth<maxDepth?target="invalidated":cur.depth===maxDepth&&(target="at_risk")),
isObj(eff.events)&&hasOwn(eff.events,cur.id)&&(target=cleanStr(eff.events[cur.id])),target&&!EVENT_STATUS[target]&&(target=null),
"invalidated"===target&&("invalidated"===evc.status||"original"===evc.status||"replaced"===evc.status?target=null:invalidatedCount>=maxInvalidated&&(target="canon"===evc.status?"at_risk":null)),
"at_risk"===target&&"canon"!==evc.status&&(target=null),target&&target!==evc.status){var from=evc.status;evc.status=target,
"invalidated"===target&&invalidatedCount++;var change={kind:"event_status",eventId:cur.id,from:from,to:target,depth:cur.depth,
reason:0===cur.depth?"accepted_action":"propagate_"+cur.depth,actionId:key};"at_risk"===evc.status&&cur.depth>0&&cur.depth>=maxDepth&&(change.capped=!0),
changes.push(change),eventsChanged.push(change)}
if(!(cur.depth>=maxDepth)&&(0!==cur.depth||propagate||isObj(eff.events)))for(var nexts=adj[cur.id]||[],ni=0;ni<nexts.length;ni++){
var nid=nexts[ni],ndp=cur.depth+1;visited[nid]||(!(nid in bestDepth)||ndp<bestDepth[nid])&&(bestDepth[nid]=ndp,queue.push({id:nid,depth:ndp}))}}}}
if(isObj(eff.events))for(var ek=Object.keys(eff.events),ej=0;ej<ek.length;ej++){var id2=safeId(ek[ej]);if(id2&&w.events[id2]&&!visited[id2]){
var st2=cleanStr(eff.events[ek[ej]]);if(EVENT_STATUS[st2]){var ev2=w.events[id2]
;if(("invalidated"!==st2||"original"!==ev2.status&&"replaced"!==ev2.status&&"invalidated"!==ev2.status)&&!("at_risk"===st2&&"canon"!==ev2.status||"invalidated"===st2&&invalidatedCount>=maxInvalidated||ev2.status===st2)){
var from2=ev2.status;ev2.status=st2,"invalidated"===st2&&invalidatedCount++;var ch2={kind:"event_status",eventId:id2,from:from2,to:st2,depth:0,
reason:"accepted_action_explicit",actionId:key};changes.push(ch2),eventsChanged.push(ch2)}}}}}var logEntry={day:w.day,type:"action",actionId:key,
actorId:prop.action.actorId,actionType:prop.action.type,eventId:rootId||"",factId:safeId(isObj(prop.action.requires)&&(ownGet(prop.action.requires,"factId")||ownGet(prop.action.requires,"id"))||ownGet(prop.action,"factId")||""),ruleConflicts:conflicts,changes:changes.slice(),
reason:safeStr(eff.reason||prop.action.reason||"action:"+prop.action.type,160)};return w.log.push(logEntry),
w.log.length>500&&(w.log=w.log.slice(w.log.length-500)),{ok:!0,accepted:!0,applied:!0,duplicate:!1,world:w,action:prop.action,effect:eff,changes:changes,
eventChanges:eventsChanged,logEntry:logEntry,ruleConflicts:conflicts,violations:[]}},tick:function(world,days,opts){var w=normalizeWorld(world)
;opts=isObj(opts)?opts:{};var add=Math.floor(safeNum(days,0));(!isFinite(add)||add<0)&&(add=0),add>1e5&&(add=1e5);var oldDay=w.day
;w.day=Math.min(1e8,oldDay+add);var aid,changes=[];for(aid in w.actors){var actor=w.actors[aid];if(actor.attrs){
"number"==typeof actor.attrs.busyUntilDay&&actor.attrs.busyUntilDay<=w.day&&(actor.attrs.busy&&(actor.attrs.busy=!1,changes.push({kind:"busy_cleared",
actorId:aid,day:w.day})),delete actor.attrs.busyUntilDay);for(var p=0;p<actor.plan.length;p++){var item=actor.plan[p]
;isObj(item)&&void 0!==item.day&&safeNum(item.day,0)<=w.day&&!item.ready&&(item.ready=!0,changes.push({kind:"plan_ready",actorId:aid,planIndex:p,
label:safeStr(item.label||item.id||"",80)}))}}}for(var vr=validateRules(void 0===opts.rules||null===opts.rules?[]:opts.rules),r=0;r<vr.rules.length;r++){
var rule=vr.rules[r];if("effect"===rule.kind){
var when=isObj(rule.when)?rule.when:{},trigger=cleanStr(rule.trigger||rule.on||when.trigger||"knowledge"),dayAtLeast=safeNum(void 0!==rule.dayAtLeast?rule.dayAtLeast:when.dayAtLeast,0)
;if(!(w.day<dayAtLeast))if("knowledge"===trigger||"belief"===trigger){
var actorId=safeId(rule.actorId||when.actorId),factId=safeId(rule.factId||when.factId),targetEventId=safeId(rule.eventId||when.eventId),minConf=safeNum(void 0!==rule.minConfidence?rule.minConfidence:when.minConfidence,0),act=actorId?w.actors[actorId]:null
;if(!(act&&factId&&targetEventId&&w.events[targetEventId]))continue;var bel=act.beliefs[factId];if(!(bel&&bel.confidence>=minConf))continue
;var eff=isObj(rule.effect)?rule.effect:{},ev=w.events[targetEventId];if("canon"===ev.status){ev.status="at_risk";var ch={kind:"event_status",
eventId:targetEventId,from:"canon",to:"at_risk",reason:"knowledge:"+rule.id,ruleId:rule.id,actorId:actorId,factId:factId};changes.push(ch)}
if(void 0!==eff.plan&&act.plan&&JSON.stringify(normalizeList(eff.plan,80))!==JSON.stringify(act.plan)){var np=normalizeList(eff.plan,80);act.plan=np,
changes.push({kind:"actor_plan",actorId:actorId,to:np.slice(),reason:"knowledge:"+rule.id})}}else if("day"===trigger||"time"===trigger){
var eff2=isObj(rule.effect)?rule.effect:{},evId=safeId(rule.eventId||when.eventId||eff2.eventId);if(evId&&w.events[evId]&&"canon"===w.events[evId].status){
var wanted=cleanStr(eff2.eventStatus||rule.status||"at_risk");"invalidated"===wanted&&(wanted="at_risk"),"at_risk"===wanted&&(w.events[evId].status="at_risk",
changes.push({kind:"event_status",eventId:evId,from:"canon",to:"at_risk",reason:"time:"+rule.id,ruleId:rule.id}))}}}}return changes.length&&(w.log.push({
day:w.day,type:"tick",fromDay:oldDay,days:add,changes:changes.slice()}),w.log.length>500&&(w.log=w.log.slice(w.log.length-500))),{ok:!0,world:w,changes:changes,
fromDay:oldDay,day:w.day}},reportWorld:function(world){for(var w=normalizeWorld(world),events={},keys=Object.keys(w.events).sort(),i=0;i<keys.length;i++){
var e=w.events[keys[i]];events[e.id]={title:e.title,status:e.status}}return{day:w.day,relations:{allied:w.relations.allied.length,
enemy:w.relations.enemy.length,informed:w.relations.informed.length},events:events,actors:Object.keys(w.actors).sort(),logCount:w.log.length}}}
;"undefined"!=typeof module&&(module.exports = api);
if("undefined"!=typeof globalThis) globalThis.RP_WORLDRULES = api;
else if(root) root.RP_WORLDRULES = api;
}("undefined"!=typeof globalThis?globalThis:this);
