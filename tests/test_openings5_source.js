/* RP_OPENINGS5 世界书来源分层回归（纯 Node，无依赖、无网络）。
 * 覆盖：旧配置默认 card 逐字兼容、card/run/both/none 四来源、
 * both 卡片优先去重与 12 条/3000 字截断、坏配置与 run 缺失回退、
 * 工作室 UI 来源选项/接线与配置读写 VM 行为。 */
"use strict";
const fs = require("fs");
const path = require("path");
const vm = require("vm");

let pass = 0, fail = 0;
const t = (name, ok, extra) => {
  if (ok) pass++;
  else { fail++; console.log("FAIL:", name, extra ? (" :: " + extra) : ""); }
};
const ROOT = path.join(__dirname, "..");
const ac = fs.readFileSync(path.join(ROOT, "www", "js", "app_character.js"), "utf8");

function mkStore() {
  const m = {};
  return {
    getItem(k) { return Object.prototype.hasOwnProperty.call(m, k) ? m[k] : null; },
    setItem(k, v) { m[k] = String(v); },
    removeItem(k) { delete m[k]; },
    clear() { for (const k in m) delete m[k]; },
    _dump() { return m; }
  };
}
const store = mkStore();
const prevLS = globalThis.localStorage;
globalThis.localStorage = store;

const O = require(path.join(ROOT, "www", "rp", "openings5.js"));

function sliceFromTo(src, startNeedle, endNeedle) {
  const a = src.indexOf(startNeedle);
  if (a < 0) return "";
  const b = src.indexOf(endNeedle, a + startNeedle.length);
  return b > a ? src.slice(a, b) : src.slice(a, a + 8000);
}
const op5Block = sliceFromTo(ac,
  "/* ============ 角色卡「五幕开场」生成工作室",
  "/* 取卡片全量对象");
const coreSrc = sliceFromTo(op5Block, "const OPENINGS5_CFG_KEY", "function openings5DirChipsHTML");
const studioFn = sliceFromTo(op5Block, "window.openOpenings5Studio =", "/* 取卡片全量对象");
const genFn = sliceFromTo(op5Block, 'if(genBtn){\n    genBtn.addEventListener("click"', "if(candEl){");

function makeCtx(data, extra) {
  const mem = mkStore();
  const ctx = {
    console,
    esc: s => String(s == null ? "" : s)
      .replace(/&/g, "&amp;").replace(/</g, "&lt;")
      .replace(/>/g, "&gt;").replace(/"/g, "&quot;"),
    localStorage: mem,
    RP_OPENINGS5: O,
    __DATA__: data || {runs: {}}
  };
  ctx.window = { __DATA__: ctx.__DATA__ };
  if (extra) Object.assign(ctx, extra);
  vm.createContext(ctx);
  vm.runInContext(coreSrc, ctx);
  return { ctx, mem };
}

/* ---------- 1. RP_OPENINGS5 配置读写与归一化 ---------- */
const cfgKey = O.CFG_KEY;
t("CFG_KEY 沿用 nd_rp_openings5_cfg_v1", cfgKey === "nd_rp_openings5_cfg_v1");
t("WB_SOURCES 覆盖 card/run/both/none 四来源",
  Array.isArray(O.WB_SOURCES) && O.WB_SOURCES.map(x => x.id).join(",") === "card,run,both,none");
t("旧配置缺 wbSource 读作 card（direction/custom 保留）", (() => {
  store.clear();
  store.setItem(cfgKey, JSON.stringify({direction: "daily", custom: "雨夜"}));
  const c = O.loadCfg();
  return c.direction === "daily" && c.custom === "雨夜" && c.wbSource === "card";
})());
t("无配置时 loadCfg 默认 card", (() => {
  store.clear();
  const c = O.loadCfg();
  return c.direction === "" && c.custom === "" && c.wbSource === "card";
})());
t("坏 JSON / 非对象配置安全回退 card", (() => {
  store.clear();
  store.setItem(cfgKey, "{bad");
  const a = O.loadCfg();
  store.setItem(cfgKey, JSON.stringify([1, 2]));
  const b = O.loadCfg();
  store.setItem(cfgKey, JSON.stringify({wbSource: {bad: true}}));
  const c = O.loadCfg();
  return a.wbSource === "card" && b.wbSource === "card" && c.wbSource === "card";
})());
t("saveCfg/loadCfg 四来源往返且保存字段完整", (() => {
  for (const s of ["card", "run", "both", "none"]) {
    store.clear();
    const saved = O.saveCfg({direction: "sweet", custom: "克制", wbSource: s});
    const loaded = O.loadCfg();
    if (saved.wbSource !== s || loaded.wbSource !== s
      || loaded.direction !== "sweet" || loaded.custom !== "克制") return false;
  }
  return true;
})());
t("saveCfg 仅改 direction/custom 时保留已有 wbSource", (() => {
  store.clear();
  O.saveCfg({wbSource: "both"});
  O.saveCfg({direction: "daily"});
  const a = O.loadCfg();
  O.saveCfg({custom: "自定义"});
  const b = O.loadCfg();
  return a.wbSource === "both" && a.direction === "daily"
    && b.wbSource === "both" && b.custom === "自定义";
})());
t("非法 wbSource 归一化为 card（保存与读取）", (() => {
  store.clear();
  const saved = O.saveCfg({wbSource: "bogus"});
  const loaded = O.loadCfg();
  store.setItem(cfgKey, JSON.stringify({wbSource: "RUN"}));
  const upper = O.loadCfg();
  store.setItem(cfgKey, JSON.stringify({wbSource: null}));
  const nul = O.loadCfg();
  return saved.wbSource === "card" && loaded.wbSource === "card"
    && upper.wbSource === "card" && nul.wbSource === "card";
})());

/* ---------- 2. buildFiveMessages 兼容 ---------- */
t("buildFiveMessages 旧调用默认仍注入 ctxText", (() => {
  const card = {name: "棱", description: "守夜人"};
  const m = O.buildFiveMessages(card, "世界书·旧城：多雨。", {direction: "daily"});
  return m.length === 2 && m[0].content.includes("世界书·旧城：多雨。");
})());
t("buildFiveMessages wbSource:none 不注入 ctxText", (() => {
  const card = {name: "棱", description: "守夜人"};
  const m = O.buildFiveMessages(card, "世界书·旧城：多雨。", {direction: "daily", wbSource: "none"});
  return m.length === 2 && m[0].content.includes("守夜人")
    && !m[0].content.includes("世界书·旧城：多雨。");
})());

/* ---------- 3. 工作室核心函数 VM：openings5Context 四来源 ---------- */
const card = {
  name: "棱",
  fields: {core_identity: "旧城守夜人", speech_style: ["短句", "寡言"]},
  worldbook: [
    {title: "旧城", content: "终年多雨。"},
    {name: "暗巷", rules: "夜里无人。"},
    {comment: "备注", text: "只有一句。"}
  ]
};
const cardExpected = [
  "角色：棱",
  "core_identity：旧城守夜人",
  "speech_style：短句；寡言",
  "世界书·旧城：终年多雨。",
  "世界书·暗巷：夜里无人。",
  "世界书·备注：只有一句。"
].join("\n");

t("定位到 openings5 配置/上下文/UI 区域", !!op5Block && !!coreSrc && !!studioFn && !!genFn);
t("VM 默认旧行为逐字兼容（openings5Context(card)）", (() => {
  const { ctx } = makeCtx();
  return ctx.openings5Context(card) === cardExpected;
})());
t("VM 显式 card 来源与缺省一致", (() => {
  const { ctx } = makeCtx();
  return ctx.openings5Context(card, {wbSource: "card"}) === cardExpected;
})());
t("VM 坏 opts / 坏 wbSource 不抛且回退 card", (() => {
  const { ctx } = makeCtx();
  const a = ctx.openings5Context(card, null);
  const b = ctx.openings5Context(card, {wbSource: "bad-value"});
  const c = ctx.openings5Context(null, {wbSource: "run"});
  return a === cardExpected && b === cardExpected && typeof c === "string";
})());
t("VM none 不注入世界书，保留角色字段与截断", (() => {
  const { ctx } = makeCtx();
  const out = ctx.openings5Context(card, {wbSource: "none"});
  const long = ctx.openings5Context({
    name: "长",
    fields: {background: "长".repeat(4000)},
    worldbook: [{title: "不该出现", content: "世界书"}]
  }, {wbSource: "none"});
  return out.includes("角色：棱") && out.includes("core_identity：旧城守夜人")
    && !out.includes("世界书·") && long.length <= 3000
    && long.endsWith("…") && !long.includes("不该出现");
})());
t("VM run 仅取 opts.run，不含卡片世界书", (() => {
  const { ctx } = makeCtx();
  const out = ctx.openings5Context(card, {
    wbSource: "run",
    run: {worldbook: [
      {title: "剧本·旱", content: "赤地千里。"},
      {name: "剧本·城", rules: "城门紧闭。"}
    ]}
  });
  return out.includes("角色：棱") && out.includes("世界书·剧本·旱：赤地千里。")
    && out.includes("世界书·剧本·城：城门紧闭。")
    && !out.includes("世界书·旧城");
})());
t("VM run 可从当前 __DATA__.runs 读取", (() => {
  const { ctx } = makeCtx({runs: {
    distill_demo: {worldbook: [{title: "run条", content: "来自当前 run。"}]}
  }});
  const out = ctx.openings5Context(card, {wbSource: "run", runId: "distill_demo"});
  return out.includes("世界书·run条：来自当前 run。") && !out.includes("世界书·旧城");
})());
t("VM run 可从 RP.synthRunFor 兜底读取", (() => {
  const { ctx } = makeCtx(null, {
    RP: {synthRunFor: () => ({worldbook: [{title: "绑世界", content: "来自世界 run。"}]})}
  });
  const out = ctx.openings5Context(card, {wbSource: "run", runId: "custom", name: "棱"});
  return out.includes("世界书·绑世界：来自世界 run。") && !out.includes("世界书·旧城");
})());
t("VM run 缺失安全回退 card/空且不抛", (() => {
  const { ctx } = makeCtx({runs: {}});
  let runOut = null;
  let badOut = null;
  try {
    runOut = ctx.openings5Context(card, {wbSource: "run", runId: "missing"});
    badOut = ctx.openings5Context(card, {wbSource: "run", runId: "missing", run: "坏数据"});
  } catch (e) { return false; }
  const fallbackOk = runOut === cardExpected || (!runOut.includes("世界书·"));
  return fallbackOk && typeof badOut === "string" && badOut.includes("角色：棱");
})());
t("VM run 空 worldbook 视为可取到的空，不回退卡片", (() => {
  const { ctx } = makeCtx();
  const out = ctx.openings5Context(card, {wbSource: "run", run: []});
  return out.includes("角色：棱") && !out.includes("世界书·");
})());
t("VM both 合并去重、卡片优先、顺序 card 前 run 后", (() => {
  const { ctx } = makeCtx();
  const out = ctx.openings5Context(card, {
    wbSource: "both",
    run: {worldbook: [
      {title: "旧城", content: "终年多雨。"},
      {title: "旧城", content: "run 版本不同内容"},
      {title: "run新", content: "只属于 run。"}
    ]}
  });
  const lines = out.split("\n").filter(x => x.indexOf("世界书·") === 0);
  return lines[0] === "世界书·旧城：终年多雨。"
    && lines.filter(x => x === "世界书·旧城：终年多雨。").length === 1
    && lines.includes("世界书·run新：只属于 run。")
    && lines.indexOf("世界书·旧城：终年多雨。") < lines.indexOf("世界书·run新：只属于 run。");
})());
t("VM both/run 最多 12 条世界书", (() => {
  const { ctx } = makeCtx();
  const many = [];
  for (let i = 1; i <= 20; i++) many.push({title: "r" + i, content: "run内容" + i});
  const runOut = ctx.openings5Context(card, {wbSource: "run", run: {worldbook: many}});
  const bothOut = ctx.openings5Context(card, {wbSource: "both", run: {worldbook: many}});
  const countWb = s => s.split("\n").filter(x => x.indexOf("世界书·") === 0).length;
  return countWb(runOut) === 12 && countWb(bothOut) === 12;
})());
t("VM both/card 总截断 3000 字且保留省略号", (() => {
  const { ctx } = makeCtx();
  const longCard = {
    name: "长卡",
    fields: {background: "背".repeat(500)},
    worldbook: [{title: "长", content: "长".repeat(4000) + "尾巴XYZ"}]
  };
  const cardOut = ctx.openings5Context(longCard);
  const bothOut = ctx.openings5Context(longCard, {wbSource: "both", run: {worldbook: []}});
  const runOut = ctx.openings5Context(longCard, {
    wbSource: "run",
    run: {worldbook: [{title: "长", content: "长".repeat(4000) + "尾巴XYZ"}]}
  });
  return cardOut.length <= 3000 && cardOut.endsWith("…") && !cardOut.includes("尾巴XYZ")
    && bothOut.length <= 3000 && bothOut.endsWith("…")
    && runOut.length <= 3000 && runOut.endsWith("…");
})());

/* ---------- 4. 工作室 UI 与配置接线（静态 + VM 选项渲染） ---------- */
t("UI 有来源下拉 #op5WbSource 与四来源文案", (() => {
  return op5Block.includes('<select id="op5WbSource">')
    && op5Block.includes("世界书来源")
    && op5Block.includes("卡片世界书")
    && op5Block.includes("当前 run / 剧本世界书")
    && op5Block.includes("两者合并")
    && op5Block.includes("不注入世界书")
    && op5Block.includes("最多 12 条")
    && op5Block.includes("3000");
})());
t("UI 下拉选项默认选中卡片世界书、切换走 change 监听并保存配置", (() => {
  const { ctx } = makeCtx();
  const html = ctx.openings5WbOptionsHTML("card");
  const runHtml = ctx.openings5WbOptionsHTML("run");
  const badHtml = ctx.openings5WbOptionsHTML("bogus");
  return html.includes('<option value="card" selected>卡片世界书</option>')
    && html.includes('<option value="run">') && html.includes('value="both"')
    && html.includes('value="none"')
    && runHtml.includes('<option value="run" selected>')
    && !runHtml.includes('value="card" selected')
    && badHtml.includes('value="card" selected')
    && op5Block.includes('wbSelect.addEventListener("change"')
    && op5Block.includes("openings5CfgSave({wbSource: wbSource})");
})());
t("点击生成时读取下拉来源、写配置、建 context 并传给 buildFiveMessages", (() => {
  return genFn.includes("wbSelect ? wbSelect.value : wbSource")
    && genFn.includes("openings5CfgSave({wbSource: wbSource})")
    && genFn.includes("openings5Context(cardObj, {wbSource: wbSource, runId: runId, name: name})")
    && genFn.indexOf("openings5Context(cardObj") < genFn.indexOf("RP_OPENINGS5.buildFiveMessages(cardObj, ctxText, {")
    && genFn.includes("wbSource: wbSource")
    && genFn.includes("direction: dirValue")
    && genFn.includes("extra: extra");
})());
t("UI 无新增内联事件且动态选项经 esc", (() => {
  return !/\bon(?:click|change|input|mouseover|blur|focus|keyup|submit)\s*=\s*["']/.test(op5Block)
    && op5Block.includes("esc(id)")
    && op5Block.includes("esc(label)");
})());
t("VM app 配置读写：旧配置默认 card、非法值归一化、仅改方向保留 wbSource", (() => {
  const { ctx, mem } = makeCtx();
  mem.setItem("nd_rp_openings5_cfg_v1", JSON.stringify({direction: "mystery", custom: "旧自定义"}));
  const oldCfg = ctx.openings5CfgLoad();
  const saved = ctx.openings5CfgSave({wbSource: "both"});
  const afterBoth = ctx.openings5CfgLoad();
  ctx.openings5CfgSave({direction: "sweet"});
  const afterDir = ctx.openings5CfgLoad();
  const invalid = ctx.openings5CfgSave({wbSource: "非法"});
  const afterInvalid = ctx.openings5CfgLoad();
  return oldCfg.direction === "mystery" && oldCfg.custom === "旧自定义" && oldCfg.wbSource === "card"
    && saved.wbSource === "both" && afterBoth.wbSource === "both"
    && afterBoth.direction === "mystery" && afterDir.wbSource === "both"
    && afterDir.direction === "sweet" && invalid.wbSource === "card"
    && afterInvalid.wbSource === "card";
})());
t("VM app 配置读取坏 JSON 回退默认 card 不抛", (() => {
  const { ctx, mem } = makeCtx();
  mem.setItem("nd_rp_openings5_cfg_v1", "{bad json");
  const c = ctx.openings5CfgLoad();
  return c.direction === "" && c.custom === "" && c.wbSource === "card";
})());

if (prevLS === undefined) delete globalThis.localStorage;
else globalThis.localStorage = prevLS;

console.log(`openings5_source: ${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
