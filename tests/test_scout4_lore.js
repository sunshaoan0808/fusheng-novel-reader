/* scout4 世界书双层、常驻节流、导入报告回归。
 * 先红后绿：覆盖本单新增缺口，复用现有 RP_LOREBOOK.dryRun 与 app_lore UI。
 */
"use strict";
const fs = require("fs"), vm = require("vm"), assert = require("assert");
const WWW = fs.existsSync("assets/www") ? "assets/www" : "www";
let pass = 0, fail = 0;
function t(name, fn){ try{ fn(); pass++; console.log("ok -", name); }catch(e){ fail++; console.log("FAIL -", name, "\n    ", e.message); } }
function kernel(){
  const ctx = {console, JSON, Math, Date, Promise, Map, RegExp, String, Number, Object, Array, isFinite, parseInt};
  ctx.window = ctx; ctx.globalThis = ctx; vm.createContext(ctx);
  ["rp/lorebook.js", "rp/prompt.js"].forEach(f => vm.runInContext(fs.readFileSync(WWW + "/" + f, "utf8"), ctx, {filename:f}));
  return {ctx, L: vm.runInContext("RP_LOREBOOK", ctx), run: code => vm.runInContext(code, ctx)};
}
function ui(){
  const store = {}, els = {};
  const localStorage = {getItem:k => k in store ? store[k] : null, setItem:(k,v)=>{store[k]=String(v);}, removeItem:k=>delete store[k]};
  const el = id => els[id] || (els[id] = {id, value:"", checked:false, innerHTML:"", textContent:"", style:{}, classList:{add(){},remove(){},contains(){return false;}}});
  const document = {getElementById:id=>els[id] || null, querySelector:s=>els[String(s).replace(/^#/,"")] || null,
    createElement:tag=>({tagName:tag, type:"", files:null, click(){}, style:{}}), body:{classList:{remove(){},add(){}}}};
  const ctx = {console, JSON, Math, Date, Promise, Map, RegExp, String, Number, Object, Array, isFinite, parseInt,
    localStorage, document, window:null, globalThis:null, CHAT:{runId:"r1",name:"阿绫",mode:"single"},
    __DATA__:{runs:{r1:{novel:"清安录", worldbook:[{id:"base",title:"门规",keys:["门派"],content:"下层门规"}]}}},
    RP_SCOPE:{key:(p,r)=>p+r, legacyKey:(p,r)=>p+r, readStrict:k=>JSON.parse(localStorage.getItem(k)??'[]'), read:(k)=>{try{return JSON.parse(localStorage.getItem(k));}catch(e){return null;}}, write:(k,v)=>localStorage.setItem(k,JSON.stringify(v))},
    getRpCfg:()=>({maxContext:8192,respTokens:512,preset:"classic"}), rpToast:()=>{}, rpToastOnce:()=>{}, isQuotaErr:()=>false,
    icon:()=>"", jq:s=>String(s), esc:s=>String(s), __scrollKeepBegin:()=>({}), __scrollKeepEnd(){},
    RP_AIFILL:{btn:()=>""}, view:el("view"), titleEl:el("title"), subEl:el("sub"), setTab(){}, showChat(){}, achvUnlock(){},
    scrollTo(){}, uiConfirm:async()=>true, downloadJson(){}
  };
  ctx.window=ctx; ctx.globalThis=ctx; vm.createContext(ctx);
  ["rp/escutil.js","rp/lorebook.js","rp/prompt.js","js/app_lore.js"].forEach(f=>vm.runInContext(fs.readFileSync(WWW+"/"+f,"utf8"),ctx,{filename:f}));
  return {ctx, run:code=>vm.runInContext(code,ctx), store, els, el};
}

t("双层 merge：个人同触发词覆盖蒸馏层且保留可见关系", () => {
  const {ctx} = ui();
  const out = vm.runInContext(`ND_LORE_LAYERS.merge(
    [{id:"u",name:"门规",key:["门派"],content:"个人门规"}],
    [{id:"b",title:"门规",keys:["门派"],content:"下层门规"}, {id:"b2",title:"河流",keys:["河", "水"],content:"河流设定"}]
  )`, ctx);
  assert.strictEqual(out.length, 2);
  assert.strictEqual(out[0].content, "个人门规");
  assert.strictEqual(out[0].layer, "personal");
  assert.deepStrictEqual(Array.from(out[0].overrides), ["b"]);
  assert.strictEqual(out[1].layer, "distilled");
});
t("双层 merge：不同触发词不互相覆盖", () => {
  const {ctx} = ui();
  const out = vm.runInContext(`ND_LORE_LAYERS.merge([{id:"u",name:"新门规",key:["新门派"],content:"个人"}], [{id:"b",title:"门规",keys:["门派"],content:"下层"}])`, ctx);
  assert.strictEqual(out.length, 2);
});
t("UI：显示蒸馏层覆盖关系并提供撤销入口", () => {
  const e = ui();
  e.store.nd_lore_r1 = JSON.stringify([{id:"u",name:"门规",key:["门派"],content:"个人门规"}]);
  e.run("renderLoreList('r1')");
  assert(e.els.view.innerHTML.includes("蒸馏层"));
  assert(e.els.view.innerHTML.includes("已被个人覆盖"));
  assert(e.els.view.innerHTML.includes("loreRestoreLower('r1','base')"));
  e.run("loreRestoreLower('r1','base')");
  assert.strictEqual(JSON.parse(e.store.nd_lore_r1).length, 0);
});
t("常驻条目：超过数量上限不注入并给出原因", () => {
  const {L} = kernel();
  const wb = Array.from({length: 7}, (_, i) => ({id:"c"+i, name:"常驻"+i, constant:true, content:"常驻正文"+i}));
  const r = L.dryRun(wb, "任意文本", {budget:9000});
  assert(r.diagnostics.filter(d=>d.selected).length <= 4);
  assert(r.diagnostics.some(d=>d.reason === "constant-limit"));
});
t("常驻条目：与普通条目共用总预算，不重复计算", () => {
  const {L} = kernel();
  const wb = [
    {id:"c", name:"常驻", constant:true, content:"常驻内容很长很长很长"},
    {id:"k", name:"命中", key:["触发"], content:"触发内容很长很长很长"}
  ];
  const r = L.dryRun(wb, "触发", {budget: 0});
  assert(r.used <= r.budget);
  assert(r.diagnostics.some(d=>d.reason === "budget-exceeded"));
});
t("ST 转换报告：成功、跳过和降级原因都明示", () => {
  const {ctx} = ui();
  const out = vm.runInContext(`convertStLoreWithReport({entries:{a:{comment:"好条目",key:["好"],content:"正文"},b:{comment:"空条目",key:["空"],content:""},c:{comment:"降级",key:["旧"],content:"正文",position:99}}})`, ctx);
  assert.strictEqual(out.imported.length, 2);
  assert(out.report.skipped.some(x=>x.reason.includes("缺少正文")));
  assert(out.report.degraded.some(x=>x.reason.includes("插入位置")));
});
t("FSPK 导入报告：列出成功、跳过、降级项", () => {
  const I = require("../www/js/fspk_import.js");
  const r = I.buildImportReport({data:{cards:[{name:"甲"}], worldcard:{worldBookEntries:[{uid:"w1",content:"设定"}]}}, warnings:[{code:"missing_json",detail:"缺少 data/run.json"}], stats:{nCharacters:1,nWorldbook:1}});
  assert(r.success.some(x=>x.kind === "card"));
  assert(r.success.some(x=>x.kind === "worldbook"));
  assert(r.skipped.some(x=>x.reason.includes("run.json")));
  assert(Array.isArray(r.degraded));
});

console.log("\nscout4_lore:", pass, "pass,", fail, "fail");
process.exit(fail ? 1 : 0);
