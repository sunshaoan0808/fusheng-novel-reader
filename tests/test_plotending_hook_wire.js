/* 2027-01-01 P2 结局提示钩子主叙事接线回归：index/startup 顺序与计数 236/154/82、
 * RP_PLOTENDINGHOOK 加载、app_plotline 仅已结算注入 promptBlock 且每轮最多一份、
 * 未结算/坏模块/空提示默认关闭零变化、app.js 仍 2998 行（纯 Node + 轻量 vm，无网络/无 LLM）。 */
"use strict";
const assert = require("assert");
const fs = require("fs");
const path = require("path");
const vm = require("vm");

let pass = 0, fail = 0;
function t(name, fn, extra){
  try{
    if(typeof fn === "function"){ fn(); pass++; }
    else if(fn) pass++;
    else { fail++; console.log("FAIL:", name, extra ? "— " + extra : ""); }
  }catch(e){
    fail++;
    console.log("FAIL:", name, "—", (e && e.stack) || e);
  }
}
const ROOT = path.join(__dirname, "..");
const read = rel => fs.readFileSync(path.join(ROOT, rel), "utf8");

const indexSrc = read("www/index.html");
const startupSrc = read("www/startup.js");
const plotSrc = read("www/js/app_plotline.js");
const appSrc = read("www/app.js");
const hookSrc = read("www/rp/plotendinghook.js");

const scripts = [...indexSrc.matchAll(/<script\s+src="([^"]+)"/g)].map(m => m[1]);
const manifest = /<!-- STARTUP-SOURCES\n([\s\S]*?)\nEND-STARTUP-SOURCES -->/.exec(indexSrc);
const sources = manifest
  ? [...manifest[1].matchAll(/<script src="([^"]+)"><\/script>/g)].map(m => m[1])
  : [];
const physical = indexSrc.replace(/<!--[\s\S]*?-->/g, "");
const physicalScripts = [...physical.matchAll(/<script\b[^>]*\bsrc="([^"]+)"/g)].map(m => m[1]);

function extract(src, name){
  const re = new RegExp("(?:async\\s+)?function\\s+" + name + "\\s*\\(");
  const m = src.match(re);
  if(!m) throw new Error("not found: " + name);
  const j = src.indexOf("{", m.index);
  let depth = 0;
  for(let k = j; k < src.length; k++){
    if(src[k] === "{") depth++;
    else if(src[k] === "}"){ depth--; if(!depth) return src.slice(m.index, k + 1); }
  }
  throw new Error("unbalanced: " + name);
}

/* ---------- 1. index / startup 顺序与计数 ---------- */
t("index 静态脚本数同步为 236（+rp/plotendinghook.js 加入 startup 源清单）",
  scripts.length === 236, "当前 " + scripts.length);
t("STARTUP-SOURCES 源数同步为 154（153 -> 154，物理脚本仍 82）",
  sources.length === 154, "当前 " + sources.length);
t("物理脚本数仍为 82（plotendinghook 随 startup 打包，不新增物理请求）",
  physicalScripts.length === 82, "当前 " + physicalScripts.length);
t("index 在 rp/plotendingruntime.js 之后加载 rp/plotendinghook.js，且位于 app_plotending 之前",
  scripts.includes("rp/plotendingruntime.js")
  && scripts.includes("rp/plotendinghook.js")
  && scripts.indexOf("rp/plotendingruntime.js") + 1 === scripts.indexOf("rp/plotendinghook.js")
  && scripts.indexOf("rp/plotendinghook.js") < scripts.indexOf("js/app_plotending.js"),
  "runtime=" + scripts.indexOf("rp/plotendingruntime.js")
    + " hook=" + scripts.indexOf("rp/plotendinghook.js")
    + " ui=" + scripts.indexOf("js/app_plotending.js"));
t("STARTUP-SOURCES 同样保持 runtime -> hook -> app_plotending 顺序",
  sources.includes("rp/plotendinghook.js")
  && sources.indexOf("rp/plotendingruntime.js") < sources.indexOf("rp/plotendinghook.js")
  && sources.indexOf("rp/plotendinghook.js") < sources.indexOf("js/app_plotending.js"));
t("www/startup.js 含 plotendinghook 源与 RP_PLOTENDINGHOOK 导出标记",
  startupSrc.includes("STARTUP: rp/plotendinghook.js")
  && startupSrc.includes("RP_PLOTENDINGHOOK = api"));

/* ---------- 2. app.js 与源级接线 ---------- */
const appLines = appSrc.endsWith("\n") ? appSrc.split("\n").length - 1 : appSrc.split("\n").length;
t("app.js 行数仍为 2998（本单不改 app.js）", appLines === 2998, "当前 " + appLines);
t("app_plotline 提供 endingHookPrompt 并复用 storyRuntimeContext 同源 story/state",
  /function endingHookPrompt\(line, rcfg\)/.test(plotSrc)
  && plotSrc.includes("storyRuntimeContext(line, rcfg)")
  && plotSrc.includes("RP_PLOTENDINGHOOK.summary(")
  && plotSrc.includes("RP_PLOTENDINGHOOK.promptBlock(")
  && /__sum && __sum\.settled === true/.test(plotSrc)
  && /__opts = \{ runId: __srtx\.sessionId \}/.test(plotSrc));
t("endingHookPrompt 记录 window.__lastFate.endingHook = {settled, len}",
  /window\.__lastFate\.endingHook = \{ settled: __settled, len: __block\.length \}/.test(plotSrc));
t("主叙事 sendOpts.extraPrompt 仅在 __endingHookNote 非空时追加一份",
  /if\(__endingHookNote\) sendOpts\.extraPrompt = \[sendOpts\.extraPrompt, __endingHookNote\]\.filter\(Boolean\)\.join\("\\n"\);/.test(plotSrc)
  && /__endingHookNote = endingHookPrompt\(__fline, rcfg\)/.test(plotSrc)
  && (plotSrc.match(/__endingHookNote = endingHookPrompt\(__fline, rcfg\)/g) || []).length === 1);
t("traverse 主请求同样携带 __endingHookNote 且表达式只出现一次",
  /\(__endingHookNote \? \("\\n" \+ __endingHookNote\) : ""\)/.test(plotSrc)
  && (plotSrc.match(/__endingHookNote \? \("\\n" \+ __endingHookNote\)/g) || []).length === 1);
t("注入受 fateLine && !canonReplay && isTrav 门控且不写入玩家消息/历史",
  /if\(__fline && rcfg\.fateLine && !rcfg\.canonReplay && isTrav/.test(plotSrc)
  && !/h\.push\([^\n]*__endingHookNote/.test(plotSrc)
  && !/role:\s*["']user["'][^\n]*__endingHookNote/.test(plotSrc));
const helperSrc = extract(plotSrc, "endingHookPrompt");
t("endingHookPrompt 无 LLM/网络/动态执行/存储写入/新依赖",
  !/\bRP_NET\b|\bLLM\b|\.complete\s*\(|fetch\s*\(|XMLHttpRequest|WebSocket/.test(helperSrc)
  && !/\beval\b|new\s+Function\b|\brequire\s*\(|import\s+/.test(helperSrc)
  && !/localStorage|setItem|removeItem/.test(helperSrc)
  && !/https?:\/\//i.test(helperSrc));
t("app_plotline 无新增 eval / new Function",
  !/\beval\s*\(|new\s+Function\b/.test(plotSrc));

/* ---------- 3. VM 行为：未结算零变化 / 已结算注入 / 坏模块安全 ---------- */
const fctx = { console };
fctx.window = fctx;
fctx.globalThis = fctx;
vm.createContext(fctx);
vm.runInContext(hookSrc, fctx);
vm.runInContext(extract(plotSrc, "storyRuntimeContext"), fctx);
vm.runInContext(extract(plotSrc, "endingHookPrompt"), fctx);

const STORY = { story_id: "story-hook-wire-fx", chapters: [] };
const STATE = { session_id: "sess-hook-wire", chapter_id: "ch-1" };
const LINE = { runId: "story-hook-wire-fx", scopeId: "sess-hook-wire", turn: 3 };
const RCFG_ON = { fateLine: true, canonReplay: false };
let currentStatus = { run_id: "sess-hook-wire", hasSettled: false, endingId: "", title: "" };
let currentPrompt = "";
const openCalls = [], statusCalls = [];

fctx.__FS_STORY_PILOT_AUTHORING__ = { synthetic: true };
fctx.CHAT = { travId: "sess-hook-wire" };
fctx.RP_STORYRUNTIME = {
  compile: function(){ return { ok: true, story: STORY }; },
  open: function(sid, authoring){
    openCalls.push({ sid: sid, authoring: authoring });
    return { ok: true, story: STORY, state: STATE };
  }
};
fctx.RP_PLOTENDINGRUNTIME = {
  status: function(story, state, opts){
    statusCalls.push(opts && opts.runId);
    return currentStatus;
  },
  prompt: function(){
    return currentPrompt;
  }
};
const REAL_HOOK = fctx.RP_PLOTENDINGHOOK;

t("未结算：endingHookPrompt 返回空串，system 增补与旧版完全一致且无 hook 标签", function(){
  currentStatus = { run_id: "sess-hook-wire", hasSettled: false, endingId: "", title: "" };
  currentPrompt = "未结算哨兵不应进入提示";
  openCalls.length = 0;
  statusCalls.length = 0;
  delete fctx.__lastFate;
  const oldExtra = "旧系统提示\n保留原分隔风格";
  const block = fctx.endingHookPrompt(LINE, RCFG_ON);
  assert.strictEqual(block, "");
  const after = [oldExtra, block].filter(Boolean).join("\n");
  assert.strictEqual(after, oldExtra);
  assert.strictEqual(after.indexOf("已结算结局"), -1);
  assert.strictEqual(after.indexOf("后续导演约束"), -1);
  assert.strictEqual(after.indexOf("未结算哨兵"), -1);
  assert.ok(openCalls.length === 1 && openCalls[0].sid === "sess-hook-wire");
  assert.ok(statusCalls.length >= 1 && statusCalls.every(r => r === "sess-hook-wire"));
  assert.strictEqual(fctx.__lastFate.endingHook.settled, false);
  assert.strictEqual(fctx.__lastFate.endingHook.len, 0);
});

t("已结算：system 含 promptBlock 与可辨识标签，且只出现一次", function(){
  currentStatus = {
    run_id: "sess-hook-wire", hasSettled: true,
    endingId: "ending-wire", title: "合成结局"
  };
  currentPrompt = "世界保持收束，不得回溯改写。";
  delete fctx.__lastFate;
  const block = fctx.endingHookPrompt(LINE, RCFG_ON);
  assert.strictEqual(typeof block, "string");
  assert.ok(block.length > 0);
  assert.ok(block.indexOf("已结算结局") >= 0);
  assert.ok(block.indexOf("后续导演约束") >= 0);
  assert.ok(block.indexOf("不是玩家新状态") >= 0);
  assert.ok(block.indexOf(currentPrompt) >= 0);
  assert.strictEqual(block.split("【已结算结局 · 后续导演约束提示（不是玩家新状态）】").length - 1, 1);
  assert.strictEqual(block.split(currentPrompt).length - 1, 1);
  const oldExtra = "旧系统提示";
  const system = [oldExtra, block].filter(Boolean).join("\n");
  assert.ok(system.indexOf(oldExtra) === 0);
  assert.strictEqual(system.split("已结算结局").length - 1, 1);
  assert.strictEqual(system.split(currentPrompt).length - 1, 1);
  assert.strictEqual(fctx.__lastFate.endingHook.settled, true);
  assert.strictEqual(fctx.__lastFate.endingHook.len, block.length);
});

t("坏模块/空 prompt/异常：不抛、不注入，endingHookPrompt 返回空串", function(){
  currentStatus = { run_id: "sess-hook-wire", hasSettled: true, endingId: "ending-wire", title: "合成结局" };
  currentPrompt = "正常文本";
  const saved = fctx.RP_PLOTENDINGHOOK;
  let threw = false;
  try{
    delete fctx.RP_PLOTENDINGHOOK;
    assert.strictEqual(fctx.endingHookPrompt(LINE, RCFG_ON), "");

    fctx.RP_PLOTENDINGHOOK = {
      summary: function(){ throw new Error("summary boom"); },
      promptBlock: function(){ throw new Error("promptBlock boom"); }
    };
    assert.strictEqual(fctx.endingHookPrompt(LINE, RCFG_ON), "");

    fctx.RP_PLOTENDINGHOOK = {
      summary: function(){ return { settled: true, promptLen: 0 }; },
      promptBlock: function(){ return ""; }
    };
    delete fctx.__lastFate;
    assert.strictEqual(fctx.endingHookPrompt(LINE, RCFG_ON), "");
    assert.strictEqual(fctx.__lastFate.endingHook.settled, true);
    assert.strictEqual(fctx.__lastFate.endingHook.len, 0);

    fctx.RP_PLOTENDINGHOOK = {
      summary: function(){ return { settled: false }; },
      promptBlock: function(){ return "未结算模块不应被注入"; }
    };
    assert.strictEqual(fctx.endingHookPrompt(LINE, RCFG_ON), "");

    fctx.RP_PLOTENDINGHOOK = {
      summary: function(){ return { settled: true }; },
      promptBlock: function(){ throw new Error("prompt boom"); }
    };
    assert.strictEqual(fctx.endingHookPrompt(LINE, RCFG_ON), "");
  }catch(e){ threw = true; }
  finally {
    fctx.RP_PLOTENDINGHOOK = saved;
  }
  assert.strictEqual(threw, false);
});

t("默认关闭/无 authoring/无运行时：不调用 hook、不抛、零变化", function(){
  assert.strictEqual(fctx.endingHookPrompt(LINE, { fateLine: false, canonReplay: false }), "");
  assert.strictEqual(fctx.endingHookPrompt(LINE, { fateLine: true, canonReplay: true }), "");
  const savedAuthoring = fctx.__FS_STORY_PILOT_AUTHORING__;
  const savedRuntime = fctx.RP_STORYRUNTIME;
  let threw = false;
  try{
    fctx.__FS_STORY_PILOT_AUTHORING__ = null;
    assert.strictEqual(fctx.endingHookPrompt(LINE, RCFG_ON), "");
    fctx.__FS_STORY_PILOT_AUTHORING__ = { synthetic: true };
    fctx.RP_STORYRUNTIME = null;
    assert.strictEqual(fctx.endingHookPrompt(LINE, RCFG_ON), "");
  }catch(e){ threw = true; }
  finally {
    fctx.__FS_STORY_PILOT_AUTHORING__ = savedAuthoring;
    fctx.RP_STORYRUNTIME = savedRuntime;
    fctx.RP_PLOTENDINGHOOK = REAL_HOOK;
  }
  assert.strictEqual(threw, false);
});

console.log("plotending_hook_wire: " + pass + " pass, " + fail + " fail");
process.exit(fail ? 1 : 0);
