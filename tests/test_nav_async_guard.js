/* 底栏异步串页回归（2026-12-13 v134 真机实报）：
 *   点「我的」被晚到的聊天选人页覆盖，其他底栏项同样乱跳。
 *   根因是异步页（按需拉 run 数据/等字体壁纸）await 回来后无条件重放旧页。
 * 本测试守住两道契约：
 *   1) setNav 自增导航代次，异步页与数据守卫在 await 后必须校验代次；
 *   2) 守卫的行为：加载期间切页后，旧 replay 不得执行。
 */
"use strict";
const fs = require("fs"), vm = require("vm"), path = require("path");
const WWW = fs.existsSync("assets/www") ? "assets/www" : "www";
const read = f => fs.readFileSync(path.join(WWW, f), "utf8");
let pass = 0, fail = 0;
const t = (n, c, extra) => { c ? pass++ : (fail++, console.log("FAIL:", n, extra === undefined ? "" : JSON.stringify(extra))); };

const core = read("js/app_core.js");
const rundata = read("js/app_rundata.js");
const chatcore = read("js/app_chat_core.js");
const group = read("js/app_group.js");
const app = read("app.js");
const study = read("js/app_study.js");
const reader = read("js/app_reader.js");
const msgmenu = read("js/app_msgmenu.js");

/* ---------- 1. 源码契约 ---------- */
t("导航代次状态存在", /let __navSeq = 0;/.test(core) && /function __navToken\(\)/.test(core) && /function __navStale\(tok\)/.test(core));
t("setNav 每次自增代次", /function setNav\(n, opt\)\{\s*__navSeq\+\+;/.test(core));
t("guardRun 记录并校验代次", /function guardRun\([\s\S]{0,700}var navTok = \(typeof __navToken === "function"\)[\s\S]{0,900}if\(stale\(\) \|\| !loading\.current\(\)\)/.test(rundata));
t("guardAllRuns 记录并校验代次", /function guardAllRuns\([\s\S]{0,400}var navTok = \(typeof __navToken === "function"\)[\s\S]{0,900}if\(stale\(\) \|\| !loading\.current\(\)\)/.test(rundata));
t("showChat 在 await 后校验代次", /async function showChat\(\)\{[\s\S]{0,400}__navToken[\s\S]{0,900}if\(__navGone\(\)\) return;/.test(chatcore)
  && /if\(__navGone\(\)\) return;\s*await warmFonts/.test(chatcore)
  && /if\(__navGone\(\)\)\{ try\{ if\(NAV !== "chat"\) document\.body\.classList\.remove\("chatmode"\)/.test(chatcore));
t("showGroupChat 在 await 后校验代次", /async function showGroupChat\([\s\S]{0,400}__navToken[\s\S]{0,900}if\(__navGone\(\)\) return;/.test(group));
t("showTraverseChat 在 await 后校验代次", /async function showTraverseChat\([\s\S]{0,600}__navToken[\s\S]{0,1200}if\(__navGone\(\)\) return;/.test(app));
/* v135 第二根因：同修子页（共读/周报/画像/复习）与用户异步动作（上传/蒸馏/壁纸）
 * 也会在底栏切页后整页重画或强跳路由，必须一并接导航代次。 */
t("study: 各子页入口都记录导航代次", ["showStudyReview", "showStudyCoRead", "showStudyWeekly", "showStudyProfile", "showStudy"]
  .every(fn => new RegExp("function " + fn + "\\([^)]*\\)\\{\\s*studyNavBegin\\(\\);").test(study)));
t("study: 各 render 先问导航代次", ["renderStudy", "renderStudyReview", "renderStudyCoRead", "renderStudyWeekly", "renderStudyProfile"]
  .every(fn => new RegExp("function " + fn + "\\(\\)\\{[\\s\\S]{0,180}?if\\(studyNavGone\\(\\)\\) return;").test(study)));
t("study: 异步续接同时校验 mount 与导航代次", (study.match(/ui\.mount !== mount[^;]*studyNavGone\(\)/g) || []).length >= 8);
t("reader: 上传保存/蒸馏迟到回调接导航闸", /putUpload\([^)]*\)\.then\(__navGuard\(/.test(reader)
  && /RP_ORIG\.ensure\(id\)\.then\(__navGuard\(/.test(reader)
  && /removeUpload\(id\)\.then\(\(\)=>\{ if\(typeof __navStale === "function" && __navStale\(__navTok\)\) return; showRuns\(\); \}\)/.test(reader));
t("msgmenu: chatWith 蒸馏模块迟到不再强跳聊天", /ensureGroup\("distill"\)\.then\(__navGuard\(function\(\)\{ chatWith\(runId, name\); \}\)\)/.test(msgmenu));
t("chatcore: 壁纸保存/恢复迟到回调接导航闸", /function captureWallEditor\(\)\{[\s\S]{0,400}const nav = __navToken\(\);[\s\S]{0,300}!__navStale\(nav\)/.test(chatcore)
  && /target\.store\.save\(url, undefined, target\.k\)\.then\(ok=>\{\s*if\(!target\.active\(\)\) return;/.test(chatcore)
  && /clearWallpaperUI = async \(\)=>\{\s*const target = captureWallEditor\(\);[\s\S]{0,160}if\(!target\.active\(\)\) return;/.test(chatcore));

/* ---------- 2. 守卫行为：加载中切页 → 旧 replay 作废 ---------- */
function mkCtx(seq) {
  const ctx = {
    console, Promise, setTimeout, clearTimeout,
    __navSeq: seq,
    __navToken: () => ctx.__navSeq,
    __navStale: tok => tok !== ctx.__navSeq,
    INDEX: [{ run_id: "book_a" }, { run_id: "book_b" }],
    view: { innerHTML: "", children: [], classList: { contains: () => false } },
    esc: s => String(s), escH: s => String(s),
    document: { getElementById: () => null, createElement: () => ({ style: {}, appendChild() {}, remove() {} }), head: { appendChild() {} } },
    window: { __DATA__: { index: [{ run_id: "book_a" }, { run_id: "book_b" }], runs: {} } },
    RP_LAZY: { ensureAllRuns: () => Promise.resolve(), ensureRun: () => Promise.resolve() },
    runReady: null
  };
  ctx.window.window = ctx.window;
  const sandbox = vm.createContext(ctx);
  vm.runInContext(rundata, sandbox);
  return ctx;
}
const tick = () => new Promise(r => setImmediate(r));

(async () => {
  {
    const ctx = mkCtx(0);
    let replay = 0;
    ctx.guardAllRuns(() => replay++);
    await tick(); await tick();
    t("同页加载完成后正常重放", replay === 1, { replay });
  }
  {
    const ctx = mkCtx(0);
    let replay = 0;
    ctx.guardAllRuns(() => replay++);
    ctx.__navSeq++;            /* 用户点了别的底栏页 */
    await tick(); await tick();
    t("加载中切页后旧 replay 不执行", replay === 0, { replay });
  }
  {
    const ctx = mkCtx(0);
    let replay = 0;
    ctx.guardRun("book_a", () => replay++);
    ctx.__navSeq++;
    await tick(); await tick();
    t("单 run 加载中切页后旧 replay 不执行", replay === 0, { replay });
  }
  console.log(`nav_async_guard: ${pass} pass, ${fail} fail`);
  process.exit(fail ? 1 : 0);
})();
