/* 2027-01-01 P2 新增 +rp/plotendinghook.js（加入 startup 源清单）后，静态脚本数门禁同步为 236、STARTUP-SOURCES 154（物理脚本仍 82）。 */
/* 2027-01-01 P2 新增 +rp/plotending.js +rp/plotendingruntime.js +js/app_plotending.js（加入 startup 源清单）后，静态脚本数门禁同步为 236、STARTUP-SOURCES 154（物理脚本仍 82）。 */
/* 2027-01-01 P1-16 新增 +rp/storycheckpoint.js +rp/storysettle.js +js/app_storypanels.js（加入 startup 源清单）后，静态脚本数门禁同步为 236、STARTUP-SOURCES 154（物理脚本仍 82）。 */
/* 2027-01-01 P1-14 新增 +rp/storymap.js +js/app_storymap.js（加入 startup 源清单）后，静态脚本数门禁同步为 236（P1-6c 为 227，P1-5 四模块后为 224，物理脚本仍 82）。 */
/* 2027-01-01 WP2 新增 +rp/fateline.js（P0 命运线目标层）后，静态脚本数门禁按真实值同步为 220。 */
/* 阅读/原著共读自动配乐静态与 VM 回归：
 * - app_reader.js 章节渲染后调用 readerAutoBgm；
 * - app_study.js 共读成功路径调用同一 helper；
 * - 详细守卫（enabled/currentTrack/isLocked/章节指纹去重）与事件 detail；
 * - 不写聊天历史、不新增远程脚本/内联 onclick、不新增 LLM 调用。 */
"use strict";
const fs = require("fs");
const path = require("path");
const vm = require("vm");
const assert = require("assert");

let pass = 0, fail = 0;
function t(name, cond, extra){
  try{ assert.ok(cond); pass++; }
  catch(e){ fail++; console.log("FAIL:", name, extra ? "— " + extra : ""); }
}
function read(rel){ return fs.readFileSync(path.join(__dirname, "..", rel), "utf8"); }

const reader = read("www/js/app_reader.js");
const study = read("www/js/app_study.js");
const index = read("www/index.html");
const xssBaseline = JSON.parse(read("tests/fixtures/xss_baseline.json"));

/* ================= 1. 静态接线：阅读页 ================= */
t("app_reader 定义 readerAutoBgm 并挂 window", /function readerAutoBgm\s*\(/.test(reader) && /window\.readerAutoBgm\s*=\s*readerAutoBgm/.test(reader));
t("app_reader 定义文本清理与截断 helper", /function readerAutoBgmText\s*\(/.test(reader) && /\.slice\(0,\s*800\)/.test(reader));
t("app_reader 清理 script 标签与控制字符", /<script/.test(reader) && /\\u0000-\\u0008/.test(reader) && /\\u200B-\\u200F/.test(reader));
t("app_reader 定义文本指纹并做 last key 去重", /function readerAutoBgmFingerprint\s*\(/.test(reader) && /__rdAutoBgmLastKey/.test(reader));
t("readerAutoBgm 守卫 RP_BGM_AUTO / RP_BGM / window.dispatchEvent / CustomEvent",
  /typeof RP_BGM_AUTO === "undefined"/.test(reader) &&
  /typeof RP_BGM === "undefined"/.test(reader) &&
  /typeof window\.dispatchEvent === "function"/.test(reader) &&
  /typeof CustomEvent === "function"/.test(reader));
t("readerAutoBgm 检查 loadAutoCfg enabled===false", /RP_BGM_AUTO\.loadAutoCfg/.test(reader) && /cfg\.enabled === false/.test(reader));
t("readerAutoBgm 检查 RP_BGM.loadState/currentTrack 已有曲目则不派发",
  /RP_BGM\.loadState/.test(reader) && /RP_BGM\.currentTrack/.test(reader) && /if\(cur && \(cur\.id \|\| cur\.title\)\) return false/.test(reader));
t("readerAutoBgm 检查 isLocked(\"reader_auto\")", /RP_BGM_AUTO\.isLocked\s*\(\s*"reader_auto"\s*\)/.test(reader));
t("readerAutoBgm 派发 fs:bgm-choice detail scope/fallback/text",
  /window\.dispatchEvent\(new CustomEvent\("fs:bgm-choice",\s*\{\s*detail:\s*\{\s*scope:\s*"reader_auto",\s*fallback:\s*true,\s*text:\s*clean\s*\}\s*\}\)\)/.test(reader));
t("readerAutoBgm 全函数 try/catch 包裹", (function(){
  const s = reader.indexOf("function readerAutoBgm(");
  const e = reader.indexOf("window.readerAutoBgm = readerAutoBgm", s);
  const seg = reader.slice(s, e);
  return /try\{/.test(seg) && /catch\(e\)/.test(seg);
})());
t("rdRenderChapter 渲染后调用 readerAutoBgm 并传书名/章名/正文前 800 字",
  (function(){
    const s = reader.indexOf("function rdRenderChapter(");
    const e = reader.indexOf("window.rdGo =", s);
    const seg = reader.slice(s, e);
    return /readerAutoBgm\(autoText,\s*"reader:"/.test(seg) &&
      /RD\.title/.test(seg) && /ch\.t/.test(seg) && /String\(ch\.x \|\| ""\)\.slice\(0,\s*800\)/.test(seg);
  })());
t("readerAutoBgm 除 rdRenderChapter 外不在滚动/定时器里重复触发", (function(){
  const calls = reader.match(/\breaderAutoBgm\s*\(/g) || [];
  return calls.length === 2;
})(), "出现次数 " + ((reader.match(/\breaderAutoBgm\s*\(/g) || []).length));
t("app_reader 新增 helper 不使用 localStorage / innerHTML / onclick / 远程脚本",
  (function(){
    const s = reader.indexOf("function readerAutoBgmText(");
    const e = reader.indexOf("window.readerAutoBgm = readerAutoBgm", s);
    const seg = reader.slice(s, e);
    return !/localStorage/.test(seg) && !/innerHTML/.test(seg) && !/onclick\s*=/i.test(seg) &&
      !/createElement\s*\(\s*["']script["']\s*\)/.test(seg) && !/https?:\/\//i.test(seg);
  })());

/* ================= 2. 静态接线：原著共读页 ================= */
t("app_study 共读成功路径（studyCoReadPick）调用 readerAutoBgm",
  (function(){
    const s = study.indexOf("window.studyCoReadPick =");
    const e = study.indexOf("/* ---------- v5：学习周报页", s);
    const seg = study.slice(s, e);
    const iPick = seg.indexOf("beginOriginalChapter(");
    const iRead = seg.indexOf("renderStudyCoRead();", iPick);
    const iAuto = seg.indexOf("readerAutoBgm(", iRead);
    return iPick >= 0 && iRead > iPick && iAuto > iRead;
  })());
t("app_study 共读用同一 readerAutoBgm 且章节标识按书/章索引去重",
  /typeof readerAutoBgm === "function"/.test(study) && /"study:" \+ String\(ui\.bookId \|\| ""\) \+ ":" \+ String\(idx\)/.test(study));
t("app_study 共读从 RP_ORIG.getCached/ensure 取正文前 800 字，不新增 LLM/写历史",
  (function(){
    const s = study.indexOf("window.studyCoReadPick =");
    const e = study.indexOf("/* ---------- v5：学习周报页", s);
    const seg = study.slice(s, e);
    return /RP_ORIG\.getCached/.test(seg) && /RP_ORIG\.ensure/.test(seg) &&
      /\.slice\(0,\s*800\)/.test(seg) && !/saveHist|getHist/.test(seg) &&
      !/callLLM/.test(seg) && !/localStorage\.setItem/.test(seg);
  })());
t("app_study 共读 helper 不外抛异常（try/catch 包裹）",
  (function(){
    const s = study.indexOf("window.studyCoReadPick =");
    const e = study.indexOf("/* ---------- v5：学习周报页", s);
    const seg = study.slice(s, e);
    const i = seg.indexOf("if(typeof readerAutoBgm === \"function\")");
    return i >= 0 && seg.slice(Math.max(0, i - 20), i + 1400).includes("catch(e)");
  })());
t("app_study 全文件不写 saveHist/getHist", !/saveHist|getHist/.test(study));

/* ================= 3. 脚本/安全基线 ================= */
const scripts = [...index.matchAll(/<script\b[^>]*\bsrc="([^"]+)"/g)].map(m => m[1]);
/* 2026-12-31 新增 +rp/smallphone.js +js/app_smallphone.js（小手机语音/转账/心声彩蛋纯模块 + 独立 overlay 原型）后，脚本数门禁按真实值同步为 220。 */
/* 2026-12-19 新增 +rp/points.js（点 · 每日日程）后静态脚本数同步为 200；新增 +rp/theater_light.js +js/app_theater_light.js 后同步为 203；新增 +rp/worldtick.js 后同步为 220。 */
t("index 静态脚本数仍 <= 236 且无远程脚本", scripts.length <= 236 && scripts.every(s => !/^(?:https?:)?\/\//i.test(s)), "当前 " + scripts.length);
t("index 不含新增远程脚本标签", !/<script[^>]+src=["']https?:\/\//i.test(index));
t("xss 基线未增长", xssBaseline.P1.totalExpr <= 989 && xssBaseline.P1.risky <= 277 && xssBaseline.P1.noJq === undefined && xssBaseline.P2.noJq <= 8);

/* ================= 4. VM 行为验证 ================= */
function makeCtx(opts){
  opts = opts || {};
  const events = [];
  const calls = { locked: [], load: 0, state: 0, track: 0 };
  const LS = (function(){
    const m = {};
    return { getItem: k => (k in m ? m[k] : null), setItem: (k, v) => { m[k] = String(v); }, removeItem: k => { delete m[k]; } };
  })();
  const sb = {
    console: { log(){}, warn(){}, error(){} },
    setTimeout, clearTimeout, requestAnimationFrame: () => 0,
    localStorage: LS,
    document: { getElementById(){ return null; }, querySelector(){ return null; }, querySelectorAll(){ return []; },
      addEventListener(){}, body: { classList: { add(){}, remove(){}, contains(){ return false; } } },
      documentElement: { style: {} } },
    classList: { add(){}, remove(){}, contains(){ return false; } },
    CustomEvent: function(type, init){ this.type = type; this.detail = init && init.detail; },
    innerHeight: 800, scrollY: 0, scrollTo(){},
  };
  sb.window = sb;
  sb.globalThis = sb;
  sb.dispatchEvent = function(ev){ events.push(ev); return true; };
  if(opts.throwDispatch) sb.dispatchEvent = function(){ throw new Error("dispatch boom"); };
  sb.RP_BGM_AUTO = {
    loadAutoCfg(){ calls.load++; return opts.cfg || {enabled: true, version: 1}; },
    isLocked(scope){ calls.locked.push(scope); return !!(opts.lockedScopes && opts.lockedScopes.indexOf(scope) >= 0); },
  };
  sb.RP_BGM = {
    loadState(){ calls.state++; return opts.state || {version: 1, queue: [], index: -1}; },
    currentTrack(st){ calls.track++; if(opts.track !== undefined) return opts.track; return (st && st.index >= 0 && st.queue && st.queue[st.index]) || null; },
  };
  if(opts.noAuto) delete sb.RP_BGM_AUTO;
  if(opts.noBgm) delete sb.RP_BGM;
  if(opts.noDispatch) delete sb.dispatchEvent;
  if(opts.noCustomEvent) delete sb.CustomEvent;
  vm.createContext(sb);
  vm.runInContext(reader, sb, {filename: "js/app_reader.js"});
  return {sb, events, calls};
}
function callAuto(ctx, text, key){
  return vm.runInContext("readerAutoBgm(" + JSON.stringify(text) + "," + JSON.stringify(key === undefined ? null : key) + ")", ctx.sb);
}

(() => {
  /* 4.1 disabled */
  {
    const cx = makeCtx({cfg: {enabled: false, version: 1}});
    t("VM disabled 不派发", callAuto(cx, "雨夜 正文", "k1") === false && cx.events.length === 0 && cx.calls.load === 1 && cx.calls.locked.length === 0);
  }
  /* 4.2 已有曲目（含暂停保留 currentTrack） */
  {
    const cx = makeCtx({track: {id: "t1", title: "旧曲", artist: "甲"}});
    t("VM 已有曲目不派发", callAuto(cx, "雨夜 正文", "k1") === false && cx.events.length === 0 && cx.calls.track === 1);
    const cx2 = makeCtx({state: {version: 1, queue: [{id: "t1", title: "暂停中的曲"}], index: 0, mode: "list", volume: .7}});
    t("VM 暂停保留当前曲目也不派发", callAuto(cx2, "雨夜 正文", "k1") === false && cx2.events.length === 0);
  }
  /* 4.3 locked */
  {
    const cx = makeCtx({lockedScopes: ["reader_auto"]});
    t("VM isLocked(reader_auto) 不派发", callAuto(cx, "雨夜 正文", "k1") === false && cx.events.length === 0 &&
      cx.calls.locked.length === 1 && cx.calls.locked[0] === "reader_auto");
    const cxOther = makeCtx({lockedScopes: ["other_scope"]});
    t("VM 其它 scope 锁定不影响 reader_auto", callAuto(cxOther, "雨夜 正文", "k1") === true && cxOther.events.length === 1);
  }
  /* 4.4 有文本派发一次 + detail/清理/截断 */
  {
    const cx = makeCtx();
    const raw = "《测试书》\n第一章\n<script>alert('x')</script>雨夜\u0007正文" + "字".repeat(2000);
    t("VM 有文本派发一次", callAuto(cx, raw, "reader:b1:0") === true && cx.events.length === 1, "events=" + cx.events.length);
    const ev = cx.events[0];
    t("VM 事件类型 fs:bgm-choice 且 detail 字段精确",
      ev && ev.type === "fs:bgm-choice" && ev.detail && ev.detail.scope === "reader_auto" &&
      ev.detail.fallback === true && typeof ev.detail.text === "string");
    t("VM 事件文本含书名/章名并去脚本与控制字符",
      ev.detail.text.includes("测试书") && ev.detail.text.includes("第一章") &&
      !/<script/i.test(ev.detail.text) && !/alert/.test(ev.detail.text) && !/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/.test(ev.detail.text));
    t("VM 事件文本截断到 800 字以内", ev.detail.text.length <= 800, "len=" + ev.detail.text.length);
    /* 同章同文本不重复 */
    t("VM 同章同文本不重复派发", callAuto(cx, raw, "reader:b1:0") === false && cx.events.length === 1);
    /* 不同章再派发 */
    t("VM 不同章再派发", callAuto(cx, raw, "reader:b1:1") === true && cx.events.length === 2);
    /* 同文本无 chapterKey 去重 */
    const cxSame = makeCtx();
    t("VM 同文本无章节标识也只派发一次", callAuto(cxSame, "同一段正文") === true &&
      callAuto(cxSame, "同一段正文") === false && cxSame.events.length === 1);
    /* 页面刷新（新上下文）第一次可派发 */
    const cxFresh = makeCtx();
    t("VM 刷新后新上下文第一次可派发", callAuto(cxFresh, raw, "reader:b1:0") === true && cxFresh.events.length === 1);
  }
  /* 4.5 空文本/失败路径/try-catch */
  {
    const cx = makeCtx();
    t("VM 空文本不派发", callAuto(cx, " \n \t <script>x</script> ", "k") === false && cx.events.length === 0);
    const cxThrow = makeCtx({throwDispatch: true});
    let threw = false, res = null;
    try{ res = callAuto(cxThrow, "雨夜 正文", "k"); }catch(e){ threw = true; }
    t("VM dispatch 抛错被 try/catch 吞掉并返回 false", !threw && res === false);
    const cxNoAuto = makeCtx({noAuto: true});
    t("VM 缺 RP_BGM_AUTO 不抛错不派发", callAuto(cxNoAuto, "雨夜 正文", "k") === false && cxNoAuto.events.length === 0);
    const cxNoBgm = makeCtx({noBgm: true});
    t("VM 缺 RP_BGM 不抛错不派发", callAuto(cxNoBgm, "雨夜 正文", "k") === false && cxNoBgm.events.length === 0);
    const cxNoDisp = makeCtx({noDispatch: true});
    t("VM 缺 window.dispatchEvent 不抛错不派发", callAuto(cxNoDisp, "雨夜 正文", "k") === false);
    const cxNoCE = makeCtx({noCustomEvent: true});
    t("VM 缺 CustomEvent 不抛错不派发", callAuto(cxNoCE, "雨夜 正文", "k") === false && cxNoCE.events.length === 0);
  }
  /* 4.6 章节渲染路径静态参数：书名/章名 + 正文前 800 字，不塞全本 */
  {
    const s = reader.indexOf("function rdRenderChapter(");
    const e = reader.indexOf("window.rdGo =", s);
    const seg = reader.slice(s, e);
    t("rdRenderChapter 传入的是截断后的正文而非全本", /String\(ch\.x \|\| ""\)\.slice\(0,\s*800\)/.test(seg));
  }

  console.log(`bgm_reader: ${pass} pass, ${fail} fail`);
  process.exit(fail ? 1 : 0);
})();
