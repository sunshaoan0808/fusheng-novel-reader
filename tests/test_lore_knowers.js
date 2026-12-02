const fs = require("fs"), vm = require("vm"), assert = require("assert");
const WWW = fs.existsSync("assets/www") ? "assets/www" : "www";
// 人际知识隔离回归 (2026-12-02 #6): 世界书条目 knowers 名单外角色拿不到该条。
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

const WB = [
  { name: "戒指秘密", key: ["戒指"], content: "铁戒指其实是苏清禾亡夫的遗物，内侧刻着一个林字。", knowers: ["苏清禾"] },
  { name: "村子公开", key: ["戒指"], content: "村里人都知道林家有一枚旧铁戒指。", knowers: [] },
  { name: "老设定", key: ["戒指"], content: "没有知情字段的老条目，人人可知。" },
];
const HIST = [{ role: "user", content: "这枚戒指有什么来历？" }];

t("loreForKnower 纯过滤: 名单内保留、名单外剔除、无名单全保留", ()=>{
  assert.deepStrictEqual(Array.from(P.loreForKnower(WB, "苏清禾"), e => e.name),
    ["戒指秘密", "村子公开", "老设定"]);
  assert.deepStrictEqual(Array.from(P.loreForKnower(WB, "林远"), e => e.name),
    ["村子公开", "老设定"]);
  assert.deepStrictEqual(Array.from(P.loreForKnower(WB, ""), e => e.name),
    ["村子公开", "老设定"]);
});

t("buildMessages 端到端: 林远的提示词里没有苏清禾的秘密", ()=>{
  const card = { name: "林远", fields: {} };
  const b = P.buildMessages(card, { novel: "旧梦怪诞", history: HIST, worldbook: WB }, { maxContext: 32768 });
  assert(!b.preview.includes("亡夫的遗物"), "秘密未注入");
  assert(b.preview.includes("村里人都知道"), "公开条目照常注入");
});

t("buildMessages 端到端: 苏清禾本人能拿到秘密条目", ()=>{
  const card = { name: "苏清禾", fields: {} };
  const b = P.buildMessages(card, { novel: "旧梦怪诞", history: HIST, worldbook: WB }, { maxContext: 32768 });
  assert(b.preview.includes("亡夫的遗物"), "知情人注入秘密");
});

t("静态守卫: 穿越路与编辑器接线都在", ()=>{
  assert(fs.readFileSync(WWW + "/rp/traverse.js", "utf8").includes("P.loreForKnower(wb, trav.charName)"), "穿越按附身角色过滤");
  const lore = fs.readFileSync(WWW + "/js/app_lore.js", "utf8");
  assert(lore.includes('id="l_knowers"') && lore.includes("knowers: splitKeys"), "编辑器知情人字段");
  assert(fs.readFileSync(WWW + "/rp/lorebook.js", "utf8").includes("knowers: arrOf(e.knowers)"), "归一化透传");
});

console.log("PASS:", n, "项");
