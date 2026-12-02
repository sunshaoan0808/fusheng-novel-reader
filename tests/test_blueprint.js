const fs = require("fs"), vm = require("vm"), assert = require("assert");
const WWW = fs.existsSync("assets/www") ? "assets/www" : "www";
// Prompt 蓝图回归 (2026-12-02 #19): 段开关真过滤 + 版本快照/diff/恢复 + 功能段不可关。
function mkStore(){
  const m = {};
  return { getItem: k => (k in m ? m[k] : null), setItem: (k, v) => { m[k] = String(v); },
    removeItem: k => { delete m[k]; }, clear: () => { for(const k in m) delete m[k]; },
    key: i => Object.keys(m)[i] || null, get length(){ return Object.keys(m).length; } };
}
const ctx = { console, JSON, Math, Date, localStorage: mkStore(), setTimeout, Promise,
  setInterval: () => 0, clearInterval: () => {} };
ctx.window = ctx;
vm.createContext(ctx);
vm.runInContext(fs.readFileSync(WWW + "/rp/lorebook.js", "utf8"), ctx);
vm.runInContext(fs.readFileSync(WWW + "/rp/prompt.js", "utf8"), ctx);
const P = vm.runInContext("RP_PROMPT", ctx);
let n = 0; const t = (name, fn)=>{ fn(); n++; console.log("ok -", name); };
const WB = [{ name: "公开设定", key: ["戒指"], content: "村里人都知道林家有一枚旧铁戒指。", knowers: [] }];
const CARD = { name: "林远", fields: { background: "自幼在村里长大。" } };
const CTX = { novel: "旧梦怪诞", history: [{ role: "user", content: "这枚戒指有什么来历？" }], worldbook: WB };

t("默认全开: 世界书段在预览里", ()=>{
  const b = P.buildMessages(CARD, CTX, { maxContext: 32768 });
  assert(b.preview.includes("村里人都知道"), "lore 注入");
  assert(b.preview.includes("自幼在村里长大"), "background 注入");
});

t("关 lore/background: 两段消失, 身份与核心人设仍在", ()=>{
  P.setBlueprintSeg("lore", false);
  P.setBlueprintSeg("background", false);
  const b = P.buildMessages(CARD, CTX, { maxContext: 32768 });
  assert(!b.preview.includes("村里人都知道"), "lore 已关");
  assert(!b.preview.includes("自幼在村里长大"), "background 已关");
  assert(b.preview.includes("你是林远"), "identity 不可关仍在");
});

t("功能段不可关: setBlueprintSeg 对 identity/core 返回 false", ()=>{
  assert.strictEqual(P.setBlueprintSeg("identity", false), false);
  assert.strictEqual(P.setBlueprintSeg("core", false), false);
});

t("版本快照与 diff: 每次变更留版, diff 说清谁变了", ()=>{
  const hist = P.blueprintHist();
  assert(hist.length >= 3, JSON.stringify(hist.length)); // v1 原始 + 两次变更
  assert.deepStrictEqual(JSON.parse(JSON.stringify(hist[0].map)), {}); // v1 是变更前原始状态
  const cur = P.blueprint();
  const d = P.bpDiff(hist[0].map, cur);
  assert(d.some(x => x.indexOf("lore") === 0) && d.some(x => x.indexOf("background") === 0), JSON.stringify(d));
});

t("恢复旧版: 回到全开状态", ()=>{
  assert.strictEqual(P.restoreBlueprint(0), true);
  assert.deepStrictEqual(JSON.parse(JSON.stringify(P.blueprint())), {});
  const b = P.buildMessages(CARD, CTX, { maxContext: 32768 });
  assert(b.preview.includes("村里人都知道"), "恢复后 lore 回来");
});

t("静态守卫: 诊断页有蓝图区与开关", ()=>{
  const s = fs.readFileSync(WWW + "/js/app_chat_settings.js", "utf8");
  assert(s.includes("promptBpToggle") && s.includes("promptBpRestore") && s.includes("蓝图编辑"), "UI 接线");
});

console.log("PASS:", n, "项");
