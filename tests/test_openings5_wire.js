/* 2027-01-01 P2 新增 +rp/plotendinghook.js（加入 startup 源清单）后，静态脚本数门禁同步为 236、STARTUP-SOURCES 154（物理脚本仍 82）。 */
/* 2027-01-01 P2 新增 +rp/plotending.js +rp/plotendingruntime.js +js/app_plotending.js（加入 startup 源清单）后，静态脚本数门禁同步为 236、STARTUP-SOURCES 154（物理脚本仍 82）。 */
/* 2027-01-01 P1-16 新增 +rp/storycheckpoint.js +rp/storysettle.js +js/app_storypanels.js（加入 startup 源清单）后，静态脚本数门禁同步为 236、STARTUP-SOURCES 154（物理脚本仍 82）。 */
/* 2027-01-01 P1-14 新增 +rp/storymap.js +js/app_storymap.js（加入 startup 源清单）后，静态脚本数门禁同步为 236（P1-6c 为 227，P1-5 四模块后为 224，物理脚本仍 82）。 */
/* 2027-01-01 WP2 新增 +rp/fateline.js（P0 命运线目标层）后，静态脚本数门禁按真实值同步为 220。 */
/* 角色卡「五幕开场」接线回归（纯 Node，无依赖、无网络）。
 * 覆盖：index 脚本数/顺序、cardOpenings 合并本地自创开场与上限 16、
 * 入口按钮/工作室 UI 静态接线、cfg 持久化、一次生成五幕、独立校验采用、
 * 单篇细化不自动保存、删除本地开场、esc/无内联事件/不写聊天历史、已有测试回归。 */
"use strict";
const fs = require("fs");
const path = require("path");
const vm = require("vm");
const { spawnSync } = require("child_process");

let pass = 0, fail = 0;
const t = (name, ok, extra) => {
  if (ok) pass++;
  else { fail++; console.log("FAIL:", name, extra ? (" :: " + extra) : ""); }
};
const ROOT = path.join(__dirname, "..");
const ac = fs.readFileSync(path.join(ROOT, "www", "js", "app_character.js"), "utf8");
const index = fs.readFileSync(path.join(ROOT, "www", "index.html"), "utf8");
const css = fs.readFileSync(path.join(ROOT, "www", "style.css"), "utf8");
const op5js = fs.readFileSync(path.join(ROOT, "www", "rp", "openings5.js"), "utf8");

function sliceFromTo(src, startNeedle, endNeedle) {
  const a = src.indexOf(startNeedle);
  if (a < 0) return "";
  const b = src.indexOf(endNeedle, a + startNeedle.length);
  return b > a ? src.slice(a, b) : src.slice(a, a + 6000);
}
function pickFn(src, name) {
  const i = src.indexOf("function " + name + "(");
  if (i < 0) return "";
  let d = src.indexOf("{", i), lvl = 0, j = d;
  for (; j < src.length; j++) {
    if (src[j] === "{") lvl++;
    else if (src[j] === "}") { lvl--; if (!lvl) break; }
  }
  return src.slice(i, j + 1);
}
function runTest(file) {
  const r = spawnSync(process.execPath, [path.join(__dirname, file)], { cwd: ROOT, encoding: "utf8" });
  return { ok: r.status === 0, out: String(r.stdout || "") + String(r.stderr || "") };
}

const scripts = [...index.matchAll(/<script\s+src="([^"]+)"/g)].map(m => m[1]);
const op5Block = sliceFromTo(ac,
  "/* ============ 角色卡「五幕开场」生成工作室",
  "/* 取卡片全量对象");
const cardOpeningsFn = pickFn(ac, "cardOpenings");
const dirChipsFn = sliceFromTo(op5Block, "function openings5DirChipsHTML", "function openings5CandsHTML");
const candsFn = sliceFromTo(op5Block, "function openings5CandsHTML", "function openings5LocalHTML");
const localFn = sliceFromTo(op5Block, "function openings5LocalHTML", "function openings5BindEntry");
const studioFn = sliceFromTo(op5Block, "window.openOpenings5Studio =", "/* 取卡片全量对象");
const genFn = sliceFromTo(op5Block, 'if(genBtn){\n    genBtn.addEventListener("click"', "if(candEl){");
const adoptIdx = op5Block.indexOf('target.closest(\'[data-op5-act="adopt"]\')');
const adoptFn = adoptIdx >= 0 ? op5Block.slice(adoptIdx, op5Block.indexOf('target.closest(\'[data-op5-act="refine-go"]\')', adoptIdx)) : "";
const refineIdx = op5Block.indexOf('target.closest(\'[data-op5-act="refine-go"]\')');
const refineFn = refineIdx >= 0 ? op5Block.slice(refineIdx, op5Block.indexOf('candEl.addEventListener("input"', refineIdx)) : "";
const deleteFn = sliceFromTo(op5Block, 'target.closest(\'[data-op5-act="delete"]\')', "const firstBtn =");
const entryBlock = sliceFromTo(ac, "5b. 五幕开场工作室入口", "6. 玩法说明");
const archiveEntryBlock = sliceFromTo(ac, "h += `<div class=\"btnrow op5-entry-row\"", "/* 4. 记忆");

t("定位到开场工作室代码块与各分支", !!op5Block && !!cardOpeningsFn && !!studioFn && !!genFn);

/* ---------- 1. index / 模块 ---------- */
/* 2026-12-31 新增 +rp/smallphone.js +js/app_smallphone.js（小手机语音/转账/心声彩蛋纯模块 + 独立 overlay 原型）后，脚本数门禁按真实值同步为 220。 */
t("index 加载 rp/openings5.js 且静态脚本数同步 236（+rp/points.js / +rp/theater_light.js / +rp/worldtick.js）",
  scripts.includes("rp/openings5.js") && scripts.length === 236, "当前 " + scripts.length);
t("rp/openings5.js 位于 imglook 之后、bgm 之前",
  scripts.indexOf("rp/openings5.js") === scripts.indexOf("rp/imglook.js") + 1
  && scripts.indexOf("rp/bgm.js") === scripts.indexOf("rp/openings5.js") + 1);
t("index 无远程脚本、无测试脚本混入",
  !/<script[^>]+src=["']\s*https?:/i.test(index)
  && !scripts.some(s => /test_|op5_wire/.test(s)));
t("openings5.js 为纯函数模块（无 DOM/网络/定时器/聊天历史/直写 localStorage）",
  !/\b(?:document|window\.fetch|XMLHttpRequest|setTimeout|setInterval)\b/.test(op5js)
  && !/\b(?:saveHist|getHist|setHist)\s*\(/.test(op5js)
  && !op5js.includes("localStorage.setItem"));
t("openings5.js 显式挂 globalThis 并导出全部 API",
  op5js.includes("globalThis.RP_OPENINGS5 = api")
  && ["DIRECTIONS", "FIVE_COUNT", "buildFiveMessages", "parseFive", "validFive",
      "buildRefineMessages", "parseRefined", "refineCandidate", "scopeKey",
      "load", "save", "addItem", "removeItem", "mergeOpenings"]
    .every(k => op5js.includes(k + ":")));

/* ---------- 2. cardOpenings 合并本地自创开场 ---------- */
t("cardOpenings 末尾调用 RP_OPENINGS5.mergeOpenings + load(scope)",
  cardOpeningsFn.includes("out = RP_OPENINGS5.mergeOpenings(out, RP_OPENINGS5.load(scope))")
  && cardOpeningsFn.includes("RP_OPENINGS5.scopeKey(runId, name)"));
t("cardOpenings 返回上限从 12 提到 16",
  cardOpeningsFn.includes("return out.slice(0, 16)")
  && !cardOpeningsFn.includes("out.slice(0, 12)"));
t("mergeOpenings 调用在卡片/管线开场之后",
  cardOpeningsFn.indexOf("mergeOpenings") > cardOpeningsFn.indexOf("pops.forEach"));
t("cardOpenings VM 行为：本地自创追加末尾且不改已有顺序",
  (() => {
    const O = require(path.join(ROOT, "www", "rp", "openings5.js"));
    const oldLS = globalThis.localStorage;
    const mem = {};
    globalThis.localStorage = {
      getItem(k) { return Object.prototype.hasOwnProperty.call(mem, k) ? mem[k] : null; },
      setItem(k, v) { mem[k] = String(v); }
    };
    try {
      const scope = O.scopeKey("imported", "测试卡");
      let st = O.emptyState();
      st = O.addItem(st, { title: "本地一", label: "本地一", text: "本地自创开场正文", at: "t1" });
      O.save(scope, st);
      const ctx = {
        console,
        window: null,
        RP: { findCard: () => ({ name: "测试卡", greeting: "卡片开场", altGreetings: ["备用开场"] }) },
        RP_OPENINGS5: O
      };
      ctx.window = ctx;
      ctx.__DATA__ = { runs: { imported: { openings: { "测试卡": [{ text: "管线开场", situation: "夜话" }] } } } };
      vm.createContext(ctx);
      vm.runInContext(cardOpeningsFn, ctx);
      const res = vm.runInContext('cardOpenings("imported","测试卡")', ctx);
      const res2 = vm.runInContext('cardOpenings("imported","无本地")', ctx);
      return res.length === 4
        && res[0].text === "卡片开场" && res[1].text === "备用开场"
        && res[2].text === "管线开场" && res[2].label === "夜话"
        && res[3].text === "本地自创开场正文" && res[3].label === "本地一"
        && res2.length === 2;
    } catch (e) {
      return false;
    } finally {
      if (oldLS === undefined) delete globalThis.localStorage;
      else globalThis.localStorage = oldLS;
    }
  })());
t("cardOpenings VM 行为：合并结果最多 16 条且本地自创可见",
  (() => {
    const O = require(path.join(ROOT, "www", "rp", "openings5.js"));
    const oldLS = globalThis.localStorage;
    const mem = {};
    globalThis.localStorage = {
      getItem(k) { return Object.prototype.hasOwnProperty.call(mem, k) ? mem[k] : null; },
      setItem(k, v) { mem[k] = String(v); }
    };
    try {
      const scope = O.scopeKey("imported", "多开场");
      let st = O.addItem(O.emptyState(), { title: "本地", label: "本地", text: "本地自创可见", at: "t" });
      O.save(scope, st);
      const alts = [];
      for (let i = 1; i <= 14; i++) alts.push("备用" + i);
      const ctx = {
        console,
        window: null,
        RP: { findCard: () => ({ name: "多开场", greeting: "首条", altGreetings: alts }) },
        RP_OPENINGS5: O
      };
      ctx.window = ctx;
      ctx.__DATA__ = { runs: {} };
      vm.createContext(ctx);
      vm.runInContext(cardOpeningsFn, ctx);
      const res = vm.runInContext('cardOpenings("imported","多开场")', ctx);
      return res.length === 16 && res[15].text === "本地自创可见"
        && res[0].text === "首条" && res[8].text === "备用8";
    } catch (e) {
      return false;
    } finally {
      if (oldLS === undefined) delete globalThis.localStorage;
      else globalThis.localStorage = oldLS;
    }
  })());

/* ---------- 3. 入口与工作室 UI ---------- */
t("落地页开场区有「✨ 五幕开场」按钮且无新增内联事件",
  entryBlock.includes("✨ 五幕开场") && entryBlock.includes('data-op5-open="1"')
  && !/\bon(?:click|change|input)\s*=\s*["']/.test(entryBlock));
t("档案页开场区也有入口按钮且事件由 openings5BindEntry 绑定",
  ac.includes("✨ 五幕开场") && (ac.match(/✨ 五幕开场/g) || []).length >= 2
  && ac.includes('querySelectorAll("[data-op5-open]")')
  && ac.includes('addEventListener("click", ()=>{ openOpenings5Studio(runId, nm, card); })'));
t("renderDetail / openCardArchive 刷新后都绑定入口",
  (ac.match(/openings5BindEntry\(runId, nm, card\)/g) || []).length >= 2
  && sliceFromTo(ac, "function renderDetail()", "/* ============ P0-3").includes("openings5BindEntry(runId, nm, card)"));
t("工作室 modal 使用 .op5-* 且 style.css 有对应样式",
  op5Block.includes('"viewer op5-viewer"') && op5Block.includes("op5-box")
  && css.includes(".op5-viewer") && css.includes(".op5-box")
  && css.includes(".op5-dir-chip") && css.includes(".op5-card") && css.includes(".op5-refine")
  && css.includes(".op5-local-item"));
t("方向 chips 可点选/再点取消，含不选方向与自定义方向输入",
  op5Block.includes("data-op5-dir=") && op5Block.includes('dirChips.addEventListener("click"')
  && op5Block.includes("same ? \"\" : id")
  && op5Block.includes('id="op5DirNone"')
  && op5Block.includes("dirNone.addEventListener(\"click\"")
  && op5Block.includes('id="op5DirCustom"')
  && op5Block.includes('dirCustom.addEventListener("input"'));
t("cfg 键为 nd_rp_openings5_cfg_v1 且读写容错",
  op5Block.includes('"nd_rp_openings5_cfg_v1"')
  && op5Block.includes("function openings5CfgLoad()")
  && op5Block.includes("function openings5CfgSave(cfg)")
  && op5Block.includes("JSON.parse(raw)")
  && op5Block.includes("catch(e){ direction = \"\"; custom = \"\"; wbSource = \"card\"; }"));
t("cfg 保存 direction/custom 并可合并",
  op5Block.includes("JSON.stringify({direction: direction, custom: custom, wbSource: wbSource})")
  && op5Block.includes("openings5CfgSave({direction: direction})")
  && op5Block.includes("openings5CfgSave({custom: custom})")
  && op5Block.includes("openings5CfgSave({wbSource: wbSource})"));
t("生成五幕一次 buildFiveMessages + 一次 RP_NET.complete(maxTokens:3000)",
  genFn.includes("RP_OPENINGS5.buildFiveMessages(cardObj, ctxText, {")
  && genFn.includes("direction: dirValue")
  && genFn.includes("extra: extra")
  && genFn.includes("RP_NET.complete(cfg, msgs, 0.8, null, {maxTokens:3000})")
  && (genFn.match(/RP_NET\.complete\(/g) || []).length === 1);
t("生成后 parseFive 并显示 5 篇/原篇号/标题/正文/失败原因",
  genFn.includes("RP_OPENINGS5.parseFive(reply)")
  && genFn.includes("RP_OPENINGS5.validFive(cards)")
  && candsFn.includes("第 ${esc(String(idx))} 篇")
  && candsFn.includes("esc(title || \"未命名\")")
  && candsFn.includes("esc(text)")
  && candsFn.includes("esc(error)")
  && candsFn.includes("校验未通过"));
t("生成 loading/防重复：busy 守卫 + 按钮禁用 + finally 恢复",
  genFn.includes("if(busy) return;")
  && genFn.includes("busy = true;")
  && genFn.includes('genBtn.disabled = true; genBtn.textContent = "生成中…"')
  && genFn.includes("finally")
  && genFn.includes("busy = false;")
  && genFn.includes('genBtn.textContent = "生成五幕"'));
t("采用只接收合格篇：validFive + c.valid===true，invalid 不可采用",
  adoptFn.includes("RP_OPENINGS5.validFive(fiveCards)")
  && adoptFn.includes("c.valid === true")
  && candsFn.includes('data-op5-act="adopt"')
  && candsFn.includes("不可采用")
  && candsFn.includes("disabled"));
t("采用调用 addItem + save 存本地并刷新列表/卡片页",
  adoptFn.includes("RP_OPENINGS5.addItem(RP_OPENINGS5.load(scope)")
  && adoptFn.includes("RP_OPENINGS5.save(scope, next)")
  && adoptFn.includes("refreshLocal()")
  && adoptFn.includes("renderDetail()"));
t("细化走 buildRefineMessages + complete + parseRefined + refineCandidate",
  refineFn.includes("RP_OPENINGS5.buildRefineMessages(targetCard.text, note)")
  && refineFn.includes("RP_NET.complete(cfg, refineMsgs, 0.8, null, {maxTokens:1500})")
  && refineFn.includes("RP_OPENINGS5.parseRefined(replyRefine)")
  && refineFn.includes("RP_OPENINGS5.refineCandidate(fiveCards, idx, cleaned)"));
t("细化不自动保存（不调用 addItem/save/removeItem/refreshLocal）",
  !!refineFn && !refineFn.includes("addItem(") && !refineFn.includes("RP_OPENINGS5.save(")
  && !refineFn.includes("removeItem(") && !refineFn.includes("refreshLocal(")
  && refineFn.includes("未自动保存"));
t("细化要求输入与 loading 防重复",
  candsFn.includes('data-op5-note=') && candsFn.includes("细化要求（可选")
  && candsFn.includes('data-op5-act="refine-go"')
  && op5Block.includes('candEl.addEventListener("input"')
  && refineFn.includes("if(busy) return;")
  && refineFn.includes("busy = true;")
  && refineFn.includes("finally"));
t("本地自创开场列表展示标题/标签/摘要并可删除",
  localFn.includes("本地自创开场") && localFn.includes("esc(title)")
  && localFn.includes("esc(label)") && localFn.includes("esc(prev)")
  && localFn.includes('data-op5-act="delete"')
  && deleteFn.includes("RP_OPENINGS5.removeItem(RP_OPENINGS5.load(scope), id)")
  && deleteFn.includes("RP_OPENINGS5.save(scope, next)")
  && deleteFn.includes("refreshLocal()"));
t("工作室全部动态文本走 esc",
  dirChipsFn.includes("esc(id)") && dirChipsFn.includes("esc(label)")
  && candsFn.includes("esc(title") && candsFn.includes("esc(text)")
  && candsFn.includes("esc(error)") && candsFn.includes("esc(note)")
  && localFn.includes("esc(title)") && localFn.includes("esc(label)")
  && studioFn.includes("esc(name)") && studioFn.includes("esc(custom)")
  && (op5Block.match(/\besc\(/g) || []).length >= 20);
t("工作室无新增内联 onclick/onchange 等事件",
  !/\bon(?:click|change|input|mouseover|blur|focus|keyup|submit)\s*=\s*["']/.test(op5Block)
  && op5Block.includes('addEventListener("click"')
  && op5Block.includes('addEventListener("input"')
  && op5Block.includes('addEventListener("keydown"'));
t("不写聊天历史/主线/直接 localStorage",
  !/\b(?:saveHist|getHist|setHist)\s*\(/.test(op5Block)
  && !op5Block.includes("nd_chat_")
  && !op5Block.includes("localStorage.setItem(")
  && !/\b(?:setLore|saveLore|RP_LOREBOOK\.save)\b/.test(op5Block));

/* ---------- 4. 脚本数门禁同步与旧测试回归 ---------- */
const p1Src = fs.readFileSync(path.join(ROOT, "tests", "test_p1_media.js"), "utf8");
const pf6Src = fs.readFileSync(path.join(ROOT, "tests", "test_pf6_lazy_groups.js"), "utf8");
const gmFinishSrc = fs.readFileSync(path.join(ROOT, "tests", "test_gm_finish.js"), "utf8");
t("test_p1_media / test_pf6_lazy_groups 脚本数门禁同步 236 并注明 +rp/openings5.js",
  p1Src.includes("<= 236") && p1Src.includes("+rp/openings5.js")
  && pf6Src.includes("<= 236") && pf6Src.includes("+rp/openings5.js"));
t("其它脚本数测试同步 236（gm_finish 等）",
  gmFinishSrc.includes("236") && !gmFinishSrc.includes("=== 195"));

const testsToRun = [
  ["test_card_openings.js", /38 pass, 0 fail/],
  ["test_cardlanding.js", /28 pass, 0 fail/],
  ["test_discover.js", /22 pass, 0 fail/],
  ["test_pipeline_link.js", /18 passed, 0 failed/],
  /* 2026-12-31 新增 js/app_smallphone.js（app 分段 36）后 app_split 多一条分段可编译检查：46 -> 47 pass。 */
  ["test_app_split.js", /47 pass, 0 fail/],
  ["test_p1_media.js", /22 pass, 0 fail/],
  ["test_pf6_lazy_groups.js", /96 pass, 0 fail/],
  ["test_globals_export.js", /7 pass, 0 fail/],
  ["test_theater.js", /theater: 71 pass, 0 fail/]
];
for (const [file, re] of testsToRun) {
  const r = runTest(file);
  t(file + " 仍通过", r.ok && re.test(r.out), r.out.slice(-200));
}
t("test_xss_guard 基线不增长", (() => {
  const r = runTest("test_xss_guard.js");
  return r.ok && /xss_guard:\s*\d+\s+pass,\s*0\s+fail/.test(r.out)
    && /裸 \d+，基线 277/.test(r.out);
})(), (() => runTest("test_xss_guard.js").out.slice(-200))());
t("旧 theater 五幕仍独立通过（test_theater_five）", (() => {
  const r = runTest("test_theater_five.js");
  return r.ok && /theater_five:\s*59\s+pass,\s*0\s+fail/.test(r.out);
})());

console.log(`openings5_wire: ${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
