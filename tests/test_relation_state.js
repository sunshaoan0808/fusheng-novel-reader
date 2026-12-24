"use strict";
const assert = require("assert"), fs = require("fs"), vm = require("vm");
let pass = 0, fail = 0;
function t(name, fn) { try { fn(require("../www/rp/relation_state.js")); pass++; console.log("ok - " + name); }
  catch (e) { fail++; console.error("FAIL - " + name + ": " + e.message); } }
const legacy = {min:0, max:100, initial:30, thresholds:[20,40,60,80], levelNames:["陌生","平淡","熟悉","亲密","倾心"], data:{甲:38,乙:85}};
const source = {event_id:"message:m1", kind:"dialogue", message_id:"m1"};
const change = (id, values) => ({id, source:{...source}, duration:5, changes:[{name:"甲", values}]});
function memory() { const m = new Map(); return {getItem:k=>m.has(k)?m.get(k):null, setItem:(k,v)=>m.set(k,String(v)), m}; }

t("旧 FavorEngine 全量无损迁移", R => {
  const s=R.migrate(legacy); assert.equal(s.relations.甲.relation_base,38); assert.equal(s.relations.乙.relation_base,85);
  assert.deepStrictEqual(s.legacy_snapshot,legacy); assert.deepStrictEqual(legacy.data,{甲:38,乙:85});
});
t("迁移不改旧引擎阶段", R => {
  const F=require("../www/rp/status.js").FavorEngine; const before=F(legacy), after=F(legacy);
  before.restore(legacy); const s=R.migrate(legacy); after.restore({...legacy,data:Object.fromEntries(Object.entries(s.relations).map(([k,v])=>[k,v.relation_base]))});
  for(const n of Object.keys(legacy.data)) assert.deepStrictEqual(after.levelOf(n),before.levelOf(n));
});
t("单人 single.favor 旧档与阶段保留", R => {
  const old={single:{favor:42.5,stage:{id:"stage-2"}},extra:"不可丢"}; const s=R.migrate(old,{name:"甲"});
  assert.equal(s.relations.甲.relation_base,42.5); assert.deepStrictEqual(s.relations.甲.stage,{id:"stage-2"}); assert.deepStrictEqual(s.legacy_snapshot,old);
});
t("单人旧档迁移必须指定对象", R => assert.throws(()=>R.migrate({single:{favor:20}}),/name/));
t("合法负值/超百值不擅自钳制", R => {
  const s=R.migrate({data:{甲:-3.25,乙:125}}); assert.equal(s.relations.甲.relation_base,-3.25); assert.equal(s.relations.乙.relation_base,125);
});
t("坏旧数值拒绝而非静默丢失", R => assert.throws(()=>R.migrate({data:{甲:"坏值"}}),/finite/));
t("迁移幂等、重载不重复迁移事件", R => {
  const s=R.migrate(legacy); assert.deepStrictEqual(R.migrate(s),s); assert.equal(s.events.length,1); assert.equal(s.events[0].source.kind,"legacy_favor");
});
t("空状态 schema 完整且不虚构人物", R => {
  const s=R.migrate(null); assert.equal(s.schema_version,1); assert.equal(s.story_clock,0); for(const k of ["events","resentment_ledger","impact_event","absence_ledger"]) assert.deepStrictEqual(s[k],[]); assert.deepStrictEqual(s.relations,{});
});
t("每个维度显式赋值，无自动 effective 或行为判定", R => {
  const s=R.apply(R.migrate(legacy),change("e1",{relation_base:39,mood:-8,guard:75,resentment:60,betrayed:true,relation_mode:"hostile",stage:"原阶段"}));
  assert.equal(s.relations.甲.relation_base,39); assert.equal(s.relations.甲.mood,-8); assert.equal(s.relations.甲.guard,75); assert.equal(s.relations.甲.betrayed,true); assert.equal(s.relations.甲.stage,"原阶段"); assert(!("effective" in s.relations.甲));
});
t("变更事件保存来源、维度、持续时间及证据", R => {
  const e=change("e1",{mood:-8}); e.source.evidence="甲停住脚步";
  const s=R.apply(R.migrate(legacy),e); assert.deepStrictEqual(s.events[1].source,e.source); assert.equal(s.events[1].duration,5); assert.deepStrictEqual(s.events[1].changes,e.changes);
});
t("无来源变更拒绝", R => {const e=change("e1",{mood:1}); delete e.source; assert.throws(()=>R.apply(R.migrate(legacy),e),/source/);});
t("无来源事件 ID 或来源类别拒绝", R => {
  for(const source of [{kind:"dialogue"},{event_id:"m1"}]) assert.throws(()=>R.apply(R.migrate(legacy),{...change("e1",{guard:1}),source}),/source/);
});
t("禁止未知维度、NaN、无效模式及负剧情钟", R => {
  for(const values of [{effective:40},{mood:NaN},{relation_mode:"???"},{betrayed:1}]) assert.throws(()=>R.apply(R.migrate(legacy),change("e1",values)));
  assert.throws(()=>R.apply(R.migrate(legacy),{id:"clock",source,story_clock:-1}));
});
t("同输入回放完全一致", R => {
  const es=[change("e1",{mood:-5}),change("e2",{guard:25}),{id:"clock",source,story_clock:12}];
  assert.deepStrictEqual(R.replay(R.migrate(legacy),es),R.replay(R.migrate(legacy),JSON.parse(JSON.stringify(es))));
});
t("重复事件幂等；相同 ID 不同内容拒绝", R => {
  const e=change("e1",{mood:-5}), s=R.apply(R.migrate(legacy),e); assert.deepStrictEqual(R.apply(s,e),s); assert.throws(()=>R.apply(s,change("e1",{mood:2})),/conflict/);
});
t("三种账本保留来源、持续时间与结构化扩展", R => {
  const s=R.apply(R.migrate(legacy),{id:"ledger",source,duration:9,resentment_ledger:[{id:"r1",name:"甲",reason:"越界"}],impact_event:[{id:"i1",name:"甲",severity:3}],absence_ledger:[{id:"a1",from:10,to:30}]});
  for(const key of ["resentment_ledger","impact_event","absence_ledger"]) {assert.deepStrictEqual(s[key][0].source,source); assert.equal(s[key][0].source_event_id,"ledger"); assert.equal(s[key][0].duration,9);}
});
t("缺席落账不推进剧情钟、不衰减心情或修复敌对", R => {
  const s=R.apply(R.migrate(legacy),change("e1",{mood:-20,guard:70,resentment:80,betrayed:true,relation_mode:"blackened"}));
  const next=R.apply(s,{id:"absence",source,absence_ledger:[{id:"a",from:0,to:2592000000}]}); assert.equal(next.story_clock,0); assert.deepStrictEqual(next.relations,s.relations);
});
t("剧情钟只由显式事件写入、回拨拒绝", R => {
  const s=R.apply(R.migrate(legacy),{id:"clock",source,story_clock:20}); assert.equal(s.story_clock,20); assert.throws(()=>R.apply(s,{id:"back",source,story_clock:10}),/clock/);
});
t("纯函数与返回副本不污染输入", R => {
  const s=R.migrate(legacy), old=JSON.stringify(s), e=change("e1",{mood:2}); const n=R.apply(s,e); n.events[1].source.kind="oops"; n.relations.乙.relation_base=0;
  assert.equal(JSON.stringify(s),old); assert.equal(e.source.kind,"dialogue");
});
t("非法事件原子拒绝，不留下半个账本", R => {
  const s=R.migrate(legacy), old=JSON.stringify(s); assert.throws(()=>R.apply(s,{...change("e1",{mood:2}),impact_event:[{}]})); assert.equal(JSON.stringify(s),old);
});
t("存取按 run/人物隔离且无旧关系键写入", R => {
  const m=memory(), store=R.createStore(m); store.save("r1","甲",R.migrate(legacy)); assert.deepStrictEqual(store.load("r1","甲"),R.migrate(legacy)); assert.deepStrictEqual(store.load("r1","乙").relations,{}); assert.deepStrictEqual(store.load("r2","甲").relations,{});
  assert([...m.m.keys()].every(k=>k.startsWith("rp_relation_state_v1:")));
});
t("存取迁移真实 wiring 分桶且不修改旧持久化", R => {
  const m=memory(); m.setItem("rp_wire_favor_v1",JSON.stringify({"r|甲":legacy,"r|乙":{data:{乙:2}}})); const raw=m.getItem("rp_wire_favor_v1"), store=R.createStore(m);
  const s=store.load("r","甲"); assert.equal(s.relations.甲.relation_base,38); assert.equal(store.load("r","乙").relations.乙.relation_base,2); assert.equal(m.getItem("rp_wire_favor_v1"),raw);
  assert.deepStrictEqual(store.load("r","甲"),s); assert.equal(s.events.length,1);
});
t("新状态权威，旧 favor 不复活；commit 存储与回放一致", R => {
  const m=memory(), store=R.createStore(m); store.save("r","甲",R.migrate(null)); m.setItem("rp_wire_favor_v1",JSON.stringify({"r|甲":legacy})); assert.deepStrictEqual(store.load("r","甲").relations,{});
  const e=change("new",{relation_base:22}); assert.deepStrictEqual(store.commit("r","甲",e),R.apply(R.migrate(null),e));
});
t("损坏/未来 schema 与写入失败显式报错、不覆盖旧数据", R => {
  const m=memory(), store=R.createStore(m); m.setItem(store.key("r","甲"),"bad json"); assert.throws(()=>store.load("r","甲")); assert.equal(m.getItem(store.key("r","甲")),"bad json");
  assert.throws(()=>R.migrate({schema_version:99})); assert.throws(()=>R.createStore({getItem:()=>null,setItem:()=>{throw Error("quota");}}).save("r","甲",R.migrate(null)),/quota/);
});
t("浏览器全局导出且没有时钟/随机依赖", R => {
  const ctx={}; vm.createContext(ctx); vm.runInContext(fs.readFileSync("www/rp/relation_state.js","utf8"),ctx); assert.equal(typeof ctx.RP_RELATION_STATE.migrate,"function");
  const code=fs.readFileSync("www/rp/relation_state.js","utf8"); assert(!/Date\.now|Math\.random|setInterval|setTimeout/.test(code));
});
t("迁移覆盖阶段边界，不改变已有等级配置", R => {
  const F=require("../www/rp/status.js").FavorEngine;
  for(const v of [0,19.99,20,39.99,40,59.99,60,79.99,80,100]) {
    const old={...legacy,data:{甲:v}}, b=F(old), a=F(old); b.restore(old); const s=R.migrate(old);
    a.restore({...old,data:{甲:s.relations.甲.relation_base}}); assert.deepStrictEqual(a.levelOf("甲"),b.levelOf("甲"));
  }
});
t("特殊人物名与作用域无原型污染或分隔符撞键", R => {
  const s=R.migrate(JSON.parse('{"data":{"__proto__":12,"constructor":13}}')); assert.equal(s.relations.__proto__.relation_base,12);
  const n=R.apply(s,change("special",{mood:1})); assert.equal(n.relations.constructor.relation_base,13); assert.equal({}.relation_base,undefined);
  const store=R.createStore(memory()); assert.notEqual(store.key("a|b","c"),store.key("a","b|c")); assert.notEqual(store.key("imported","甲"),store.key("imported","乙"));
});
t("相同 ID 同内容不同键序仍幂等", R => {
  const e=change("order",{mood:2,guard:3}), s=R.apply(R.migrate(legacy),e);
  const same={changes:[{values:{guard:3,mood:2},name:"甲"}],source:{kind:"dialogue",message_id:"m1",event_id:"message:m1"},id:"order",duration:5}; assert.deepStrictEqual(R.apply(s,same),s);
});
t("进程重建后 JSON 持久化回放一致", R => {
  const m=memory(), store=R.createStore(m); store.save("r","甲",R.migrate(legacy)); store.commit("r","甲",change("persist1",{mood:3}));
  const next=R.createStore(m).commit("r","甲",change("persist2",{guard:8})); assert.deepStrictEqual(next,R.replay(R.migrate(legacy),[change("persist1",{mood:3}),change("persist2",{guard:8})]));
});
t("账本来源覆盖伪造字段，导入来源不一致拒绝", R => {
  const s=R.apply(R.migrate(legacy),{id:"origin",source,duration:2,impact_event:[{id:"i",source:{event_id:"fake",kind:"fake"},source_event_id:"fake",duration:100}]});
  assert.deepStrictEqual(s.impact_event[0].source,source); assert.equal(s.impact_event[0].duration,2); s.impact_event[0].source.kind="fake"; assert.throws(()=>R.migrate(s),/provenance/);
});
t("迁移读写失败不会回退覆盖、commit 失败不返回成功", R => {
  const m=memory(), store=R.createStore(m); store.save("r","甲",R.migrate(legacy)); const raw=m.getItem(store.key("r","甲"));
  const broken={getItem:k=>m.getItem(k),setItem:()=>{throw Error("quota");}}; assert.throws(()=>R.createStore(broken).commit("r","甲",change("fail",{mood:1})),/quota/); assert.equal(m.getItem(store.key("r","甲")),raw);
  assert.throws(()=>R.createStore({getItem:()=>{throw Error("denied");},setItem:()=>{}}).load("r","甲"),/denied/);
});
console.log(`relation_state: ${pass} pass, ${fail} fail`); process.exitCode=fail?1:0;
