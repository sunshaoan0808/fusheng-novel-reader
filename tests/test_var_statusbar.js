/* P2 MVU varSchema → RP_VARS 实时状态栏模型 + UI 接线回归。 */
const fs = require("fs"), vm = require("vm");
const WWW = fs.existsSync("assets/www") ? "assets/www" : "www";
let pass = 0, fail = 0;
const t = (n, c) => { c ? pass++ : (fail++, console.log("FAIL:", n)); };
function mkStore(){ const m = {}; return { getItem: k => (k in m ? m[k] : null), setItem: (k, v) => { m[k] = String(v); }, removeItem: k => { delete m[k]; } }; }
const ctx = { console, JSON, Math, Date, RegExp, String, Number, Object, Array, isFinite, parseInt, parseFloat, localStorage: mkStore() };
ctx.globalThis = ctx; vm.createContext(ctx);
vm.runInContext(fs.readFileSync(WWW + "/rp/vars.js", "utf8"), ctx, { filename: "vars.js" });
const V = ctx.RP_VARS;

const RULES = `变量更新规则:
  角色状态:
    母亲:
      亲密度:
        type: number
        category:
          0~39: 疏离期
          40~80: 补偿期
          81~120: 动摇期
          121~200: 越界期
    继父:
      好感度:
        type: number
        category:
          0~59: 礼貌期
          60~119: 接纳期
          120~200: 信赖期
      怀疑度:
        type: number
        category:
          0~50: 信任期
          51~100: 困惑期
          101~200: 动摇期`;
const WB = [
  { title: "[InitVar]初始化", content: "角色状态:\n  母亲:\n    亲密度: 85\n  继父:\n    好感度: 110\n    怀疑度: 60" },
  { title: "变量更新规则", content: RULES }
];
const SCHEMA = { bounds: {
  "角色状态.母亲.亲密度": { min: 0, max: 200 },
  "角色状态.继父.好感度": { min: 0, max: 200 },
  "角色状态.继父.怀疑度": { min: 0, max: 200 }
}, enums: { "角色状态.母亲.心理状态": ["平静", "动摇", "崩溃"] } };
const card = { name: "测试卡", worldbook: WB, tavernStructure: { varSchema: SCHEMA } };
const scope = V.scopeKey("imported", "测试卡");
V.save(scope, V.initFromWorldbook(WB));
const m = V.statusBarModel(card, scope, { runId: "imported", name: "测试卡" });
t("有变量/规则时显示状态栏", m.visible === true && m.items.length >= 3 && m.hasRules && m.hasSchema);
t("数值 + 上限 + 阶段都进模型", (() => {
  const it = m.items.find(x => x.path.endsWith("母亲.亲密度"));
  return !!it && it.value === 85 && it.max === 200 && it.stage === "动摇期" && it.label.indexOf("母亲") >= 0 && it.valueText === "85";
})());
t("路线推断与阶段分析", !!m.route && m.route.name === "日常修复线" && m.items.some(x => x.path.endsWith("继父.怀疑度") && x.stage === "困惑期"));

/* 仅 schema（无更新规则）也能出状态栏：bounds + enum */
const card2 = { name: "schema卡", worldbook: [{ title: "[InitVar]", content: "角色状态:\n  母亲:\n    亲密度: 40\n    心理状态: 平静" }],
  tavernStructure: { varSchema: { bounds: { "角色状态.母亲.亲密度": { min: 0, max: 100 } },
    enums: { "角色状态.母亲.心理状态": ["平静", "动摇"] } } } };
const scope2 = V.scopeKey("imported", "schema卡");
V.save(scope2, V.initFromWorldbook(card2.worldbook));
const m2 = V.statusBarModel(card2, scope2, { runId: "imported", name: "schema卡" });
t("仅 varSchema 也出栏（枚举/上限）", m2.visible && m2.items.some(x => x.path.endsWith("亲密度") && x.max === 100) &&
  m2.items.some(x => x.path.endsWith("心理状态") && x.kind === "enum" && x.valueText === "平静"));

const m3 = V.statusBarModel({ name: "无变量卡", worldbook: [] }, V.scopeKey("imported", "无变量卡"));
t("无变量设置不显示空栏", m3.visible === false && m3.items.length === 0);
t("越界值不会被状态栏直接写回（模型纯读）", (() => {
  const before = JSON.stringify(V.load(scope));
  V.statusBarModel(card, scope, { runId: "imported", name: "测试卡" });
  return JSON.stringify(V.load(scope)) === before;
})());

/* UI 接线：DOM 构建 + 刷新点 + CSS */
const hud = fs.readFileSync(WWW + "/js/app_chat_hud.js", "utf8");
const prefs = fs.readFileSync(WWW + "/js/app_prefs.js", "utf8");
const css = fs.readFileSync(WWW + "/style.css", "utf8");
t("聊天页有 renderVarStatusBar 且只用 textContent 填值", hud.indexOf("function renderVarStatusBar") >= 0 &&
  hud.indexOf("textContent") >= 0 && /function renderVarStatusBar[\s\S]*?innerHTML/.test(hud) === false);
t("renderChat 后刷新状态栏", prefs.indexOf("renderVarStatusBar") >= 0);
t("状态栏样式与沉浸隐藏规则在位", css.indexOf("#varstatus") >= 0 && css.indexOf("immersive #varstatus") >= 0);

console.log(`test_var_statusbar: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
