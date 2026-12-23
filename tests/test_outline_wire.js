/* RP_OUTLINE 接线回归：脚本加载顺序、prompt 注入（无大纲/仅当前+下一/蒸馏不注/蓝图开关）、
 * 档案页面板静态接线与无新增内联事件。纯 Node + VM，不联网。 */
const fs = require("fs");
const vm = require("vm");

let pass = 0, fail = 0;
const t = (name, ok) => { if(ok) pass++; else { fail++; console.log("FAIL:", name); } };

const html = fs.readFileSync("www/index.html", "utf8");
const scripts = [...html.matchAll(/<script\s+src="([^"]+)"/g)].map(m => m[1]);
t("index 加载 rp/outline.js", scripts.includes("rp/outline.js"));
t("rp/outline.js 位于 rp/vars.js 之后", scripts.includes("rp/vars.js")
  && scripts.indexOf("rp/outline.js") > scripts.indexOf("rp/vars.js"));

function mkCtx(){
  const store = new Map();
  const localStorage = {
    getItem: k => store.has(k) ? store.get(k) : null,
    setItem: (k, v) => { store.set(k, String(v)); },
    removeItem: k => { store.delete(k); },
    clear: () => { store.clear(); },
    key: i => Object.keys(Object.fromEntries(store))[i] || null,
    get length(){ return store.size; }
  };
  const ctx = { console: {log(){}, warn(){}, error(){}, info(){}}, JSON, Math, Date,
    localStorage, setTimeout, clearTimeout, setInterval: () => 0, clearInterval(){} };
  ctx.window = ctx; ctx.globalThis = ctx;
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync("www/rp/outline.js", "utf8"), ctx, {filename: "rp/outline.js"});
  vm.runInContext(fs.readFileSync("www/rp/prompt.js", "utf8"), ctx, {filename: "rp/prompt.js"});
  return ctx;
}

const ctx = mkCtx();
const O = vm.runInContext("RP_OUTLINE", ctx);
const P = vm.runInContext("RP_PROMPT", ctx);
const card = {name: "阿茶", fields: {background: "茶馆掌柜。"}};
const raw = "<outline_widget>\n" +
  "Beat: 第一天|第一节点|主线|茶馆线|客人上门\nScene: 茶客推门而入。\nSubtext: 门铃响。\nThink: 开场。\n" +
  "Beat: 第二天|第二节点|主线|茶馆线|旧事重提\nScene: 茶桌上提起旧账。\nSubtext: 茶凉了。\nThink: 推进。\n" +
  "Beat: 第三天|第三节点|支线|茶馆线|尘埃落定\nScene: 雨停收摊。\nSubtext: 灯灭。\nThink: 收束。\n" +
  "</outline_widget>";

/* 无大纲：模块与 prompt 都不产生 outline 段 */
const importedScope = O.scopeKey("imported", "阿茶");
t("无大纲 injectionForChat 返回空", O.injectionForChat(card, {runId: "imported", name: "阿茶"}) === "");
vm.runInContext("CHAT = {mode:'single', runId:'imported', name:'阿茶'};", ctx);
const b0 = P.buildMessages(card, {novel: "茶馆", history: []}, {maxContext: 8192});
t("无大纲 prompt 不加 outline 段",
  b0.preview.indexOf("剧情大纲·当前进度参考") < 0 && !b0.stats.segTokens.outline);

/* 有当前+下一节点：只注入这两个标题，不泄漏第三节点 */
O.applyDraft(importedScope, raw);
const inj = O.injectionForChat(card, {runId: "imported", name: "阿茶"});
t("有当前+下一节点时只返回这两个标题",
  inj.indexOf("第一节点") >= 0 && inj.indexOf("第二节点") >= 0 && inj.indexOf("第三节点") < 0);
const b1 = P.buildMessages(card, {novel: "茶馆", history: []}, {maxContext: 8192});
t("prompt 在 RP_OUTLINE 有大纲时加入 outline 段",
  b1.preview.indexOf("剧情大纲·当前进度参考") >= 0 && (b1.stats.segTokens.outline || 0) > 0);
t("prompt 只注入当前与下一节点，不注入全部 beats",
  b1.preview.indexOf("第一节点") >= 0 && b1.preview.indexOf("第二节点") >= 0 && b1.preview.indexOf("第三节点") < 0);

/* 蓝图开关：关掉 outline 后不再注入 */
P.setBlueprintSeg("outline", false);
const b2 = P.buildMessages(card, {novel: "茶馆", history: []}, {maxContext: 8192});
t("蓝图关闭 outline 后 prompt 不再注入", b2.preview.indexOf("第一节点") < 0
  && b2.preview.indexOf("剧情大纲·当前进度参考") < 0);
P.setBlueprintSeg("outline", true);

/* 蒸馏 run（runId 非 imported/custom）不注入 */
const distillScope = O.scopeKey("run_distill", "阿茶");
O.applyDraft(distillScope, raw);
vm.runInContext("CHAT = {mode:'single', runId:'run_distill', name:'阿茶'};", ctx);
t("蒸馏 runId 返回空", O.injectionForChat(card, {runId: "run_distill", name: "阿茶"}) === "");
const b3 = P.buildMessages(card, {novel: "茶馆", history: []}, {maxContext: 8192});
t("蒸馏 run 的 prompt 不含 outline 段",
  b3.preview.indexOf("第一节点") < 0 && b3.preview.indexOf("剧情大纲·当前进度参考") < 0);

/* 档案页面板静态接线 + 不新增内联事件 */
const ac = fs.readFileSync("www/js/app_character.js", "utf8");
t("app_character 包含剧情大纲 · 面面板标识",
  ac.includes("剧情大纲 · 面") && ac.includes('id="outlineRaw"') && ac.includes('id="outlineList"')
  && ac.includes('id="outlineMeta"') && ac.includes('id="outlineApply"')
  && ac.includes('id="outlineBack"') && ac.includes('id="outlineAdvance"'));
t("app_character 调用 RP_OUTLINE.applyDraft/advance/relocate",
  /RP_OUTLINE\.applyDraft\(/.test(ac) && /RP_OUTLINE\.advance\(/.test(ac) && /RP_OUTLINE\.relocate\(/.test(ac));
t("app_character 大纲 scope 与聊天同口径",
  /RP_OUTLINE\.scopeFor\(/.test(ac) && /RP_VARS\.scopeFor\(/.test(ac) && ac.includes("{runId: rid, name: cname}"));
const panelStart = ac.indexOf("/* ============ 剧情大纲 · 面");
const panelEnd = ac.indexOf("window.openCardArchive", panelStart);
const panelBlock = panelStart >= 0 && panelEnd > panelStart ? ac.slice(panelStart, panelEnd) : "";
const archiveStart = ac.indexOf("/* 1d. 2026-12-17 剧情大纲 · 面");
const archiveEnd = ac.indexOf("/* 2. 世界书", archiveStart);
const archiveBlock = archiveStart >= 0 && archiveEnd > archiveStart ? ac.slice(archiveStart, archiveEnd) : "";
t("大纲面板与档案区块无新增内联事件",
  panelBlock.length > 0 && archiveBlock.length > 0
  && !/\bon(click|change|input|mouseover|blur|focus|keyup)\s*=\s*["']/.test(panelBlock + archiveBlock));
t("大纲面板全部动态文本走 esc/textContent",
  ac.includes("esc((b && b.title) || \"未命名\")")
  && ac.includes("esc(b.line)") && ac.includes("esc(b.outcome)") && ac.includes("esc(b.scene)")
  && ac.includes("el.textContent = msg || \"\""));

console.log(`outline_wire: ${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
