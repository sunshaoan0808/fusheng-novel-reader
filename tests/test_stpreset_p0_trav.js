/* 穿越 ST 路径的 worldInfoBefore 接线回归（2026-12-12）：
 * travParts 此前把世界书默认段只放进 parts.lore（worldInfoAfter），
 * parts.loreBefore 恒空 —— 预设里的 worldInfoBefore marker 永远注入不到东西。
 * 新行为与单聊 prompt.js 同口径：
 *   - 有 worldInfoBefore（启用）→ 世界书落 before 槽；
 *   - 只有 worldInfoAfter → 回落 after（向后兼容）；
 *   - 两个都没有 → 合成 worldInfoBefore，世界书不得静默丢失；
 *   - 只注入一次，避免 before/after 同时存在时重复。
 * 旧代码预期红（本文件首条 before 断言与无 marker 断言）。
 */
const fs = require("fs"), vm = require("vm"), assert = require("assert");
const WWW = fs.existsSync("assets/www") ? "assets/www" : "www";

function mkStore(){
  const m = {};
  return {
    getItem: k => (k in m ? m[k] : null),
    setItem: (k, v) => { m[k] = String(v); },
    removeItem: k => { delete m[k]; },
    clear: () => { for(const k in m) delete m[k]; },
    key: i => Object.keys(m)[i] || null,
    get length(){ return Object.keys(m).length; },
  };
}
function mkCtx(){
  const ctx = {console, JSON, Math, Date, localStorage: mkStore(),
    RP_GROUP: {memberBrief: c => c.name + "：" + String(((c.fields || {}).core_identity) || "").slice(0, 20)},
    RP: {findCard: () => null}};
  ctx.window = ctx; ctx.globalThis = ctx;
  ctx.__DATA__ = {
    runs: {r1: {run_id: "r1", novel: "红楼梦", worldbook: [],
      rp_cards: [{name: "贾宝玉", fields: {core_identity: "衔玉而生的荣府公子"}},
        {name: "林黛玉", fields: {core_identity: "寄居荣府的扬州姑娘"}}]}},
    rp_cards: {r1: [{name: "贾宝玉", fields: {core_identity: "衔玉而生的荣府公子"}},
      {name: "林黛玉", fields: {core_identity: "寄居荣府的扬州姑娘"}}]},
  };
  vm.createContext(ctx);
  ["rp/lorebook.js", "rp/prompt.js", "rp/preset.js", "rp/cardimport.js", "rp/traverse.js"]
    .forEach(f => vm.runInContext(fs.readFileSync(WWW + "/" + f, "utf8"), ctx, {filename: f}));
  return ctx;
}
function M(name, identifier){
  return {name: name, role: "system", content: "", marker: true, identifier: identifier,
    enabled: true, group: "定位标记", injection_position: "", injection_depth: null};
}
function E(name, content){
  return {name: name, role: "system", content: content, marker: false, identifier: "",
    enabled: true, group: "测试", injection_position: "", injection_depth: null};
}
const LORE = "林家有一枚传了三代的旧铁戒指。";
const HIST = [{role: "user", content: "这枚戒指有什么来历？"}];

let pass = 0, fail = 0;
const t = (name, fn) => {
  try{ fn(); pass++; }
  catch(e){ fail++; console.log("FAIL:", name, "-", e.message); }
};
function setup(){
  const ctx = mkCtx();
  vm.runInContext(`RP_CARDIMPORT.add({id:"c1", name:"林黛玉", scenario:"大观园",
    fields:{core_identity:"林如海之女", core_traits:"敏感多思"},
    tags:["敏感"], worldbook:[{name:"旧戒指", key:["戒指"], content:"${LORE}"}]})`, ctx);
  const T = vm.runInContext("RP_TRAVERSE", ctx);
  const trav = {id: "t1", mode: "soul", worldKind: "card", worldId: "c1",
    charName: "林黛玉", anchorTitle: "初入贾府"};
  T.saveState("t1", {date: "乾隆十五年", loc: "潇湘馆",
    progress: "初进贾府", items: [], favor: {}, flags: {}});
  ctx.__TRAV = trav; ctx.__HIST = HIST;
  return ctx;
}
function build(ctx, preset){
  ctx.__P = preset;
  return vm.runInContext(`RP_TRAVERSE.buildMessages(__TRAV, {
    history: __HIST, memory: "", worldbook: []
  }, {maxContext: 32768, stPreset: __P})`, ctx);
}
const allText = b => b.messages.map(m => m.content).join("\n");
const count = (s, sub) => s.split(sub).length - 1;
const idx = (s, sub) => s.indexOf(sub);

const BOTH = {id: "t_trav_both", name: "穿越前后槽预设", prompts: [
  E("前锚", "【前锚】"),
  M("世界书前", "worldInfoBefore"),
  M("角色", "charDescription"),
  E("中锚", "【中锚】"),
  M("世界书后", "worldInfoAfter"),
  M("历史", "chatHistory"),
]};
const AFTER = {id: "t_trav_after", name: "穿越仅后槽预设", prompts: [
  E("前锚", "【前锚】"),
  Object.assign(M("世界书前", "worldInfoBefore"), {enabled: false}),
  M("角色", "charDescription"),
  E("中锚", "【中锚】"),
  M("世界书后", "worldInfoAfter"),
  M("历史", "chatHistory"),
]};
const NONE = {id: "t_trav_none", name: "穿越无世界书槽预设", prompts: [
  M("角色", "charDescription"),
  M("历史", "chatHistory"),
]};

t("穿越 ST 路径世界书进 worldInfoBefore 槽", () => {
  const ctx = setup();
  const all = allText(build(ctx, BOTH));
  assert(all.includes(LORE), "世界书未注入");
  assert.strictEqual(count(all, LORE), 1, "世界书重复注入");
  assert(idx(all, "【前锚】") < idx(all, LORE), "应在 before 槽（前锚之后）");
  assert(idx(all, LORE) < idx(all, "【中锚】"), "应落在 worldInfoBefore（中锚之前）");
});
t("穿越 ST 路径只有 after 槽时回落 after，不丢世界书", () => {
  const ctx = setup();
  const all = allText(build(ctx, AFTER));
  assert(all.includes(LORE), "回落后世界书丢失");
  assert.strictEqual(count(all, LORE), 1, "回落后重复");
  assert(idx(all, "【中锚】") < idx(all, LORE), "应在 after 槽（中锚之后）");
});
t("穿越 ST 路径两个槽都没有时合成前置槽，世界书不丢", () => {
  const ctx = setup();
  const all = allText(build(ctx, NONE));
  assert(all.includes(LORE), "无 marker 时世界书丢失");
  assert.strictEqual(count(all, LORE), 1, "世界书重复");
});

t("穿越 ST parts 超预算时裁剪大段并保留预算空间", () => {
  const ctx = setup();
  ctx.__P = NONE;
  const result = vm.runInContext(`RP_TRAVERSE.buildMessages(__TRAV, {
    history: [], memory: "穿越长期记忆".repeat(900), worldbook: []
  }, {maxContext: 2048, response: 512, priming: 200, stPreset: __P})`, ctx);
  assert(result.stats.sysTokens <= result.stats.avail, "穿越 ST system 超预算: " + result.stats.sysTokens + "/" + result.stats.avail);
  assert(result.messages.map(m => m.content).join("\\n").length < 8000, "超长 ST parts 未裁剪");
});

console.log(`stpreset_p0_trav: ${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
