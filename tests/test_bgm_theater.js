/* 2027-01-01 P2 新增 +rp/plotendinghook.js（加入 startup 源清单）后，静态脚本数门禁同步为 236、STARTUP-SOURCES 154（物理脚本仍 82）。 */
/* 2027-01-01 P2 新增 +rp/plotending.js +rp/plotendingruntime.js +js/app_plotending.js（加入 startup 源清单）后，静态脚本数门禁同步为 236、STARTUP-SOURCES 154（物理脚本仍 82）。 */
/* 2027-01-01 P1-16 新增 +rp/storycheckpoint.js +rp/storysettle.js +js/app_storypanels.js（加入 startup 源清单）后，静态脚本数门禁同步为 236、STARTUP-SOURCES 154（物理脚本仍 82）。 */
/* 2027-01-01 P1-14 新增 +rp/storymap.js +js/app_storymap.js（加入 startup 源清单）后，静态脚本数门禁同步为 236（P1-6c 为 227，P1-5 四模块后为 224，物理脚本仍 82）。 */
/* 2027-01-01 WP2 新增 +rp/fateline.js（P0 命运线目标层）后，静态脚本数门禁按真实值同步为 220。 */
/* 小剧场「棱」生成/采用后自动配乐回归（纯 Node，无依赖、无网络）。
 * 覆盖：theaterAutoBgm 守卫（自动开关/手动锁/已有曲目/缺模块/空文本）、fs:bgm-choice detail 形状、
 * 单候选保存与多候选采用两路径触发、未采用/失败/空内容不触发、不写聊天历史、无内联事件、XSS 基线不增长。 */
"use strict";
const fs = require("fs");
const path = require("path");
const vm = require("vm");
const { spawnSync } = require("child_process");

const ROOT = path.join(__dirname, "..");
const R = (p) => fs.readFileSync(path.join(ROOT, p), "utf8");
let pass = 0, fail = 0;
const t = (name, ok, extra) => {
  if (ok) pass++;
  else { fail++; console.log("FAIL:", name, extra ? (" :: " + extra) : ""); }
};

const ac = R("www/js/app_character.js");
const index = R("www/index.html");
const panelStart = ac.indexOf("/* ============ 小剧场 · 棱");
const panelEnd = ac.indexOf("window.openCardArchive", panelStart);
const panelBlock = panelStart >= 0 && panelEnd > panelStart ? ac.slice(panelStart, panelEnd) : "";
const fnStart = ac.indexOf("function theaterAutoBgm(");
const fnEnd = ac.indexOf("function theaterResolveCfg", fnStart);
const fnSrc = fnStart >= 0 && fnEnd > fnStart ? ac.slice(fnStart, fnEnd) : "";
const singleStart = panelBlock.indexOf("if(count <= 1)");
const singleEnd = panelBlock.indexOf("const msgsList", singleStart);
const singleBlock = singleStart >= 0 && singleEnd > singleStart ? panelBlock.slice(singleStart, singleEnd) : "";
const adoptStart = panelBlock.indexOf('target.closest(\'[data-theater-act="adopt"]\')');
const adoptEnd = panelBlock.indexOf("if(listEl && listEl.addEventListener", adoptStart);
const adoptBlock = adoptStart >= 0 && adoptEnd > adoptStart ? panelBlock.slice(adoptStart, adoptEnd) : "";

/* ================= 1. theaterAutoBgm 存在与静态守卫 ================= */
t("小剧场面板含 theaterAutoBgm 函数", panelBlock.includes("function theaterAutoBgm(scope, text)") && fnSrc.length > 0);
t("守卫 RP_BGM_AUTO 模块", fnSrc.includes("typeof RP_BGM_AUTO === \"undefined\"") && fnSrc.includes("!RP_BGM_AUTO"));
t("检查 loadAutoCfg 且 enabled===false 直接返回",
  fnSrc.includes("typeof RP_BGM_AUTO.loadAutoCfg === \"function\"")
  && fnSrc.includes("RP_BGM_AUTO.loadAutoCfg()")
  && fnSrc.includes("cfg.enabled === false")
  && /if\(cfg && cfg\.enabled === false\)\s*return;/.test(fnSrc));
t("检查 isLocked(scope) 命中直接返回",
  fnSrc.includes("typeof RP_BGM_AUTO.isLocked === \"function\"")
  && fnSrc.includes("RP_BGM_AUTO.isLocked(scope)")
  && /isLocked\(scope\)\)\s*return;/.test(fnSrc));
t("检查当前曲目（RP_BGM.loadState + currentTrack）且取不到不拦",
  fnSrc.includes("typeof RP_BGM !== \"undefined\"")
  && fnSrc.includes("RP_BGM.loadState")
  && fnSrc.includes("RP_BGM.currentTrack")
  && fnSrc.includes("RP_BGM.currentTrack(RP_BGM.loadState())")
  && fnSrc.includes("if(cur) return;")
  && /catch\(e\)\{[^}]*\}/.test(fnSrc));
t("守卫 window.dispatchEvent / CustomEvent",
  fnSrc.includes("typeof window === \"undefined\"")
  && fnSrc.includes("typeof window.dispatchEvent !== \"function\"")
  && fnSrc.includes("typeof CustomEvent !== \"function\""));
t("dispatch fs:bgm-choice 且 detail 含 scope/fallback/text 截断 2000",
  fnSrc.includes('new CustomEvent("fs:bgm-choice"')
  && fnSrc.includes("detail: {scope: scope, fallback: true, text: String(text || \"\").slice(0, 2000)}")
  && fnSrc.includes("window.dispatchEvent("));
t("整个函数包在 try/catch 且空文本不派发",
  /^\s*function theaterAutoBgm[\s\S]*?try\{[\s\S]*?\}catch\(e\)\{/.test(fnSrc)
  && fnSrc.includes("if(!body.trim()) return;"));

/* ================= 2. 触发点：单候选 / 采用候选 ================= */
t("单候选路径：addPiece 保存后调用 theaterAutoBgm 并传 theaterScopeFor + 保存正文",
  singleBlock.includes("RP_THEATER.addPiece(RP_THEATER.load(scope), {prompt: text, content: content, at: at")
  && singleBlock.includes("RP_THEATER.save(scope, next);")
  && singleBlock.includes("theaterAutoBgm(theaterScopeFor(card, runId, nm), content);")
  && singleBlock.indexOf("RP_THEATER.addPiece") < singleBlock.indexOf("theaterAutoBgm(")
  && singleBlock.indexOf("RP_THEATER.save(scope, next);") < singleBlock.indexOf("theaterAutoBgm("));
t("单候选空回复/失败提前 return，不触发自动配乐",
  singleBlock.includes('if(!content || content === "(空回复)")')
  && singleBlock.indexOf('if(!content || content === "(空回复)")') < singleBlock.indexOf("theaterAutoBgm(")
  && /return;\s*\}\s*const at = new Date/.test(singleBlock));
t("多候选采用路径：pickCandidate+addPiece 保存后调用 theaterAutoBgm + picked.content",
  adoptBlock.includes("RP_THEATER.pickCandidate(theaterCands, idx)")
  && adoptBlock.includes("RP_THEATER.addPiece(RP_THEATER.load(scope), {")
  && adoptBlock.includes("RP_THEATER.save(scope, next);")
  && adoptBlock.includes("theaterAutoBgm(theaterScopeFor(card, runId, nm), picked.content);")
  && adoptBlock.indexOf("RP_THEATER.addPiece") < adoptBlock.indexOf("theaterAutoBgm(")
  && adoptBlock.indexOf("RP_THEATER.save(scope, next);") < adoptBlock.indexOf("theaterAutoBgm("));
t("采用失败/候选失效提前 return，不触发自动配乐",
  adoptBlock.includes("if(!picked || !picked.content)")
  && adoptBlock.includes('theaterPanelMsg("采用失败：候选已失效，请重新生成");')
  && adoptBlock.indexOf("if(!picked || !picked.content)") < adoptBlock.indexOf("theaterAutoBgm("));
t("候选项全部生成/渲染阶段不触发（仅单候选与采用两处调用）",
  (ac.match(/theaterAutoBgm\(/g) || []).length === 3
  && (panelBlock.match(/theaterAutoBgm\(theaterScopeFor\(/g) || []).length === 2
  && !singleBlock.slice(0, singleBlock.indexOf("theaterAutoBgm(")).includes("renderCands(valid, fails)"));
t("不写聊天历史/主线存储",
  !/\b(?:saveHist|getHist|setHist)\s*\(/.test(panelBlock)
  && !/\b(?:saveHist|getHist|setHist)\s*\(/.test(fnSrc)
  && !/\blocalStorage\.setItem\(/.test(fnSrc));
t("esc 渲染保留、无新增内联事件/脚本",
  panelBlock.includes("esc(")
  && !/\bon(?:click|change|input|mouseover|blur|focus|keyup)\s*=\s*["']/.test(panelBlock)
  && !/\beval\s*\(/.test(fnSrc) && !/new\s+Function\b/.test(fnSrc));

/* ================= 3. VM 行为验证 ================= */
function runAuto(opts){
  opts = opts || {};
  const dispatched = [];
  const calls = { loadCfg: 0, isLocked: 0, loadState: 0, currentTrack: 0, lockedScope: null };
  let win = {
    dispatchEvent(ev){ dispatched.push(ev); return true; }
  };
  if(opts.window === null) win = undefined;
  else if(opts.window === "noDispatch") win = {};
  else if(opts.window === "throwDispatch") win = { dispatchEvent(){ throw new Error("dispatch boom"); } };
  function CE(type, init){ this.type = type; this.detail = init && init.detail; }
  const base = {
    console: { warn(){} },
    window: win,
    CustomEvent: opts.noCustomEvent ? undefined : CE,
    RP_BGM_AUTO: {
      loadAutoCfg(){ calls.loadCfg++; return opts.cfg || {enabled: true}; },
      isLocked(scope){ calls.isLocked++; calls.lockedScope = scope; return !!opts.locked; }
    },
    RP_BGM: {
      loadState(){ calls.loadState++; return {queue: [], index: -1}; },
      currentTrack(){ calls.currentTrack++; return opts.currentTrack || null; }
    }
  };
  if(opts.noAuto) base.RP_BGM_AUTO = undefined;
  if(opts.noBgm) base.RP_BGM = undefined;
  if(opts.stateThrows) base.RP_BGM = { loadState(){ throw new Error("state boom"); }, currentTrack(){ return null; } };
  const ctx = vm.createContext(base);
  vm.runInContext(fnSrc + "\nthis.__fn = theaterAutoBgm;", ctx, {filename: "theaterAutoBgm.js"});
  let threw = false;
  try{ ctx.__fn.apply(null, opts.args || ["nd_rp_theater_v1::r::c", "雨夜重逢的正文"]); }
  catch(e){ threw = true; }
  return {dispatched, calls, threw};
}

{
  const r = runAuto();
  const ev = r.dispatched[0];
  t("VM 正常路径派发一次 fs:bgm-choice 且 detail 为 scope/fallback/text",
    !r.threw && r.dispatched.length === 1 && !!ev
    && ev.type === "fs:bgm-choice"
    && ev.detail && ev.detail.scope === "nd_rp_theater_v1::r::c"
    && ev.detail.fallback === true
    && ev.detail.text === "雨夜重逢的正文"
    && r.calls.loadCfg === 1 && r.calls.isLocked === 1
    && r.calls.lockedScope === "nd_rp_theater_v1::r::c"
    && r.calls.loadState === 1 && r.calls.currentTrack === 1);
}
{
  const long = "雨".repeat(2500);
  const r = runAuto({args: ["scope", long]});
  t("VM 正文截断到 2000 字",
    r.dispatched.length === 1 && r.dispatched[0].detail.text.length === 2000
    && r.dispatched[0].detail.text === long.slice(0, 2000));
}
{
  const r = runAuto({cfg: {enabled: false}});
  t("VM 自动配乐关闭（enabled:false）不派发",
    r.dispatched.length === 0 && r.calls.isLocked === 0);
}
{
  const r = runAuto({locked: true});
  t("VM 手动锁 scope 不派发", r.dispatched.length === 0 && r.calls.lockedScope === "nd_rp_theater_v1::r::c");
}
{
  const r = runAuto({currentTrack: {id: "t1", title: "已有曲目", artist: "某人"}});
  t("VM 当前已有曲目不抢歌", r.dispatched.length === 0 && r.calls.currentTrack === 1);
}
{
  const r = runAuto({noBgm: true});
  t("VM RP_BGM 取不到时不拦（仍派发）", !r.threw && r.dispatched.length === 1);
}
{
  const r = runAuto({stateThrows: true});
  t("VM loadState 抛错时不拦（仍派发）", !r.threw && r.dispatched.length === 1);
}
{
  const r1 = runAuto({args: ["scope", ""]});
  const r2 = runAuto({args: ["scope", "   \n"]});
  const r3 = runAuto({args: ["scope", null]});
  t("VM 空/纯空白/null 正文不派发",
    r1.dispatched.length === 0 && r2.dispatched.length === 0 && r3.dispatched.length === 0);
}
{
  const r = runAuto({noAuto: true});
  t("VM RP_BGM_AUTO 未加载不派发不抛错", !r.threw && r.dispatched.length === 0);
}
{
  const r1 = runAuto({window: null});
  const r2 = runAuto({window: "noDispatch"});
  const r3 = runAuto({noCustomEvent: true});
  t("VM 缺 window.dispatchEvent / CustomEvent 不派发不抛错",
    !r1.threw && !r2.threw && !r3.threw
    && r1.dispatched.length === 0 && r2.dispatched.length === 0 && r3.dispatched.length === 0);
}
{
  const r = runAuto({window: "throwDispatch"});
  t("VM dispatchEvent 抛错被 try/catch 吞掉", !r.threw);
}

/* ================= 4. 脚本数门禁 / XSS 基线 / 相关测试仍过 ================= */
const scripts = [...index.matchAll(/<script\b[^>]*\bsrc="([^"]+)"/g)].map(m => m[1]);
/* 2026-12-31 新增 +rp/smallphone.js +js/app_smallphone.js（小手机语音/转账/心声彩蛋纯模块 + 独立 overlay 原型）后，脚本数门禁按真实值同步为 220。 */
/* 2026-12-19 新增 +rp/points.js（点 · 每日日程）后静态脚本数同步为 200；新增 +rp/theater_light.js +js/app_theater_light.js 后同步为 203；新增 +rp/worldtick.js 后同步为 220。 */
t("不新增静态脚本（index 仍 236 且无远程脚本、不引入测试文件）",
  scripts.length === 236
  && scripts.every(s => !/^(?:https?:)?\/\//i.test(s))
  && !scripts.some(s => /test_bgm_theater/.test(s)));

const runTest = (file) => {
  const r = spawnSync(process.execPath, [path.join(__dirname, file)], {cwd: ROOT, encoding: "utf8"});
  return {status: r.status, out: String(r.stdout || "") + String(r.stderr || "")};
};
const xss = runTest("test_xss_guard.js");
t("XSS 基线不增长（test_xss_guard 0 fail）",
  xss.status === 0 && /xss_guard:\s*\d+\s+pass,\s*0\s+fail/.test(xss.out), xss.out.slice(-200));
["test_theater.js", "test_theater_cand_wire.js", "test_theater_face.js", "test_theater_face_wire.js", "test_bgm_auto_wire.js"]
  .forEach(f => {
    const r = runTest(f);
    t(f + " 仍通过", r.status === 0, r.out.slice(-200));
  });

console.log(`bgm_theater: ${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
