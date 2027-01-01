/* 2027-01-01 P2 新增 +rp/plotendinghook.js（加入 startup 源清单）后，静态脚本数门禁同步为 236、STARTUP-SOURCES 154（物理脚本仍 82）。 */
/* 2027-01-01 P2 新增 +rp/plotending.js +rp/plotendingruntime.js +js/app_plotending.js（加入 startup 源清单）后，静态脚本数门禁同步为 236、STARTUP-SOURCES 154（物理脚本仍 82）。 */
/* 2027-01-01 P1-16 新增 +rp/storycheckpoint.js +rp/storysettle.js +js/app_storypanels.js（加入 startup 源清单）后，静态脚本数门禁同步为 236、STARTUP-SOURCES 154（物理脚本仍 82）。 */
/* 2027-01-01 P1-6d Story HUD 实时刷新回归：源级接线 + 轻量 DOM 桩（纯 Node，无网络/无 LLM）。 */
/* 2027-01-01 P1-14 新增 +rp/storymap.js +js/app_storymap.js（加入 startup 源清单）后，index 236 / STARTUP-SOURCES 154（物理脚本仍 82）。 */
"use strict";
const fs = require("fs");
const path = require("path");
const vm = require("vm");

let pass = 0, fail = 0;
function t(name, cond, extra){
  if(cond) pass++;
  else { fail++; console.log("FAIL:", name, extra ? "— " + extra : ""); }
}
const ROOT = path.join(__dirname, "..");
const read = rel => fs.readFileSync(path.join(ROOT, rel), "utf8");

const plotSrc = read("www/js/app_plotline.js");
const appSrc = read("www/app.js");
const indexSrc = read("www/index.html");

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

/* ---------- 源级接线 ---------- */
const fnSrc = /function refreshStoryHud\(line\)/.test(plotSrc) ? extract(plotSrc, "refreshStoryHud") : "";
t("refreshStoryHud(line) 存在，覆盖 .chead-main / #story_hud / 两路 HUD / pilot 全局",
  fnSrc.length > 0
  && /function refreshStoryHud\(line\)/.test(plotSrc)
  && fnSrc.includes(".chead-main")
  && fnSrc.includes("#story_hud")
  && fnSrc.includes("RP_FATELINE.hudHTML(RP_FATELINE.load(line.runId, line.scopeId))")
  && fnSrc.includes("RP_STORYRUNTIME.hudHTML(line.scopeId, __FS_STORY_PILOT_AUTHORING__, line.runId)")
  && fnSrc.includes("__FS_STORY_PILOT_AUTHORING__"));
t("refreshStoryHud 创建 span#story_hud，插在 .aimark 之前（无则 append），只更新 host.innerHTML",
  fnSrc.includes('createElement("span")')
  && fnSrc.includes('host.id = "story_hud"')
  && fnSrc.includes(".aimark")
  && fnSrc.includes("insertBefore(host, mark)")
  && fnSrc.includes("appendChild(host)")
  && fnSrc.includes("host.innerHTML = html")
  && !/removeChild|\.remove\(/.test(fnSrc));
t("refreshStoryHud 缺失 DOM/模块静默（if(!document...return 与 try/catch）",
  /try\{[\s\S]*if\(!document[\s\S]*?return;/.test(fnSrc)
  && /catch\(e\)\{\}/.test(fnSrc)
  && /if\(!line \|\| typeof line !== "object"\) return;/.test(fnSrc));
t("refreshStoryHud 不触网/不调用 LLM/引擎，不写状态（只读 load）",
  !/RP_NET|RP_STORYENGINE|commitEvidence|advanceChapter|RP_FATELINE\.save|RP_STORYRUNTIME\.(open|advance)/.test(fnSrc)
  && fnSrc.includes("RP_FATELINE.load(line.runId, line.scopeId)"));

const fateFn = extract(plotSrc, "fateCheckNarrative");
const iSave = fateFn.indexOf("RP_FATELINE.save(__fline);");
const iRefresh = fateFn.indexOf("refreshStoryHud(__fline)");
t("调用点位于 fateCheckNarrative 的 RP_FATELINE.save(__fline) 之后",
  iSave >= 0 && iRefresh > iSave
  && /RP_FATELINE\.save\(__fline\);\s*\n\s*if\(typeof refreshStoryHud === "function"\) refreshStoryHud\(__fline\);/.test(fateFn));
t("解析失败/空返回在 save 之前 return，不会触发无意义刷新",
  /if\(!check\) return null;/.test(fateFn) && fateFn.indexOf("if(!check) return null;") < iSave);

const appLines = appSrc.endsWith("\n") ? appSrc.split("\n").length - 1 : appSrc.split("\n").length;
t("app.js 行数仍为 2998", appLines === 2998, "当前 " + appLines);
const scripts = [...indexSrc.matchAll(/<script\s+src="([^"]+)"/g)].map(m => m[1]);
const manifest = /<!-- STARTUP-SOURCES\n([\s\S]*?)\nEND-STARTUP-SOURCES -->/.exec(indexSrc);
const sources = manifest
  ? [...manifest[1].matchAll(/<script src="([^"]+)"><\/script>/g)].map(m => m[1])
  : [];
t("不新增静态脚本：index 静态脚本 236、STARTUP-SOURCES 154，app_plotline 仍在列",
  scripts.length === 236 && sources.length === 154 && scripts.includes("js/app_plotline.js"),
  "scripts=" + scripts.length + " sources=" + sources.length);

/* ---------- 轻量 DOM 桩行为 ---------- */
function El(tag, opts){
  opts = opts || {};
  this.tagName = String(tag).toUpperCase();
  this.id = opts.id || "";
  this.className = opts.className || "";
  this.children = [];
  this.parentNode = null;
  this.innerHTML = "";
}
El.prototype.appendChild = function(c){
  c.parentNode = this;
  this.children.push(c);
  return c;
};
El.prototype.insertBefore = function(c, ref){
  const idx = this.children.indexOf(ref);
  if(idx < 0) return this.appendChild(c);
  c.parentNode = this;
  this.children.splice(idx, 0, c);
  return c;
};
El.prototype.querySelector = function(sel){
  const byId = sel.charAt(0) === "#";
  const key = byId ? sel.slice(1) : sel.replace(/^\./, "");
  const walk = (node)=>{
    for(let i = 0; i < node.children.length; i++){
      const ch = node.children[i];
      if(byId ? ch.id === key : (" " + ch.className + " ").indexOf(" " + key + " ") >= 0) return ch;
      const hit = walk(ch);
      if(hit) return hit;
    }
    return null;
  };
  return walk(this);
};

function flatten(root, out){
  out = out || [];
  for(const c of root.children || []){ out.push(c); flatten(c, out); }
  return out;
}

function makeDoc(head){
  const doc = {
    head: head,
    queries: [],
    created: [],
    querySelector(sel){
      doc.queries.push(sel);
      return sel === ".chead-main" ? head : null;
    },
    createElement(tag){
      const el = new El(tag);
      doc.created.push(el);
      return el;
    }
  };
  return doc;
}

function makeHead(withAimark){
  const head = new El("div", { className: "chead-main" });
  const cname = new El("div", { className: "cname" });
  head.appendChild(cname);
  let aimark = null;
  if(withAimark !== false){
    aimark = new El("span", { className: "aimark" });
    cname.appendChild(aimark);
  }
  return { head: head, cname: cname, aimark: aimark };
}

function loadHud(ctx, doc){
  ctx.document = doc;
  vm.createContext(ctx);
  vm.runInContext(fnSrc, ctx);
  return ctx.refreshStoryHud;
}

const AUTHORING = { story_id: "pilot" };

/* 1) line 为空：直接返回，不碰 DOM/模块 */
(function(){
  let queries = 0, loads = 0;
  const ctx = {
    console: console,
    RP_FATELINE: { load(){ loads++; return {}; }, hudHTML(){ return "x"; } }
  };
  const fn = loadHud(ctx, {
    querySelector(){ queries++; return new El("div", { className: "chead-main" }); },
    createElement(tag){ return new El(tag); }
  });
  fn(null);
  fn(undefined);
  fn("");
  t("line 为空返回：不查 DOM、不调用模块", queries === 0 && loads === 0);
})();

/* 2) 无 .chead-main：静默返回，不调用模块、不创建 host */
(function(){
  let loads = 0, created = 0;
  const doc = makeDoc(null);
  doc.createElement = (tag)=>{ created++; return new El(tag); };
  const ctx = {
    console: console,
    RP_FATELINE: { load(){ loads++; return {}; }, hudHTML(){ return "x"; } },
    __FS_STORY_PILOT_AUTHORING__: AUTHORING,
    RP_STORYRUNTIME: { hudHTML(){ return "y"; } }
  };
  const fn = loadHud(ctx, doc);
  fn({ runId: "run-1", scopeId: "scope-1" });
  t("无 .chead-main 时静默：不调用 HUD 模块、不创建节点", loads === 0 && created === 0);
})();

/* 3) 无 document / 无模块：静默且保留空 host */
(function(){
  let threw = false;
  try {
    const ctx = { console: console };
    vm.createContext(ctx);
    vm.runInContext(fnSrc, ctx);
    ctx.refreshStoryHud({ runId: "run-1", scopeId: "scope-1" });
  } catch(e){ threw = true; }
  t("无 document 时静默不抛错", !threw);

  const head = makeHead(true);
  const doc = makeDoc(head.head);
  const ctx = { console: console };
  const fn = loadHud(ctx, doc);
  let threw2 = false;
  try { fn({ runId: "run-1", scopeId: "scope-1" }); } catch(e){ threw2 = true; }
  const host = head.head.querySelector("#story_hud");
  t("无 RP_FATELINE/RP_STORYRUNTIME 时静默创建空 host，不抛错",
    !threw2 && !!host && host.innerHTML === "");
})();

/* 4) 两路 HUD 组装、插入 .aimark 之前、只更新 innerHTML 不重复建 host */
(function(){
  const head = makeHead(true);
  const doc = makeDoc(head.head);
  let loadArgs = null, runtimeArgs = null;
  let fateOut = '<div class="fate-hud">fate</div>';
  let storyOut = '<div class="story-hud">story</div>';
  const F = {
    load(runId, scopeId){ loadArgs = [runId, scopeId]; return { runId: runId, scopeId: scopeId }; },
    hudHTML(line){ return line ? fateOut : ""; }
  };
  const R = {
    hudHTML(sessionId, authoring, runId){ runtimeArgs = [sessionId, authoring, runId]; return storyOut; }
  };
  const ctx = { console: console, RP_FATELINE: F, RP_STORYRUNTIME: R, __FS_STORY_PILOT_AUTHORING__: AUTHORING };
  const fn = loadHud(ctx, doc);
  const line = { runId: "run-1", scopeId: "scope-1", note: "<img src=x onerror=alert(1)>" };
  fn(line);
  const host = head.head.querySelector("#story_hud");
  const order = flatten(head.head);
  t("RP_FATELINE.load 参数按 (line.runId, line.scopeId)，STORYRUNTIME.hudHTML 按 (scopeId, authoring, runId)",
    loadArgs && loadArgs[0] === "run-1" && loadArgs[1] === "scope-1"
    && runtimeArgs && runtimeArgs[0] === "scope-1" && runtimeArgs[1] === AUTHORING && runtimeArgs[2] === "run-1");
  t("host 为 span#story_hud，插在 .aimark 之前，innerHTML 为两路 HUD 拼接",
    !!host && host.tagName === "SPAN" && host.id === "story_hud"
    && host.parentNode === head.cname
    && head.cname.children.indexOf(host) === head.cname.children.indexOf(head.aimark) - 1
    && order.indexOf(host) < order.indexOf(head.aimark)
    && host.innerHTML === fateOut + storyOut);
  t("仅使用模块返回的 HUD HTML，不拼入 line 外部文本",
    !host.innerHTML.includes("onerror") && !host.innerHTML.includes("img src"));

  const hostRef = host;
  fateOut = '<div class="fate-hud">fate2</div>';
  storyOut = "";
  fn(line);
  const hosts = flatten(head.head).filter(e => e.id === "story_hud");
  t("再次刷新复用同一 host，不重复创建", hosts.length === 1 && hosts[0] === hostRef
    && doc.created.filter(e => e.id === "story_hud").length === 1);
  t("内容变化只更新 host.innerHTML", hostRef.innerHTML === fateOut);

  fateOut = ""; storyOut = "";
  fn(line);
  t("无内容时保留空 host，不删除已有元素", hostRef.parentNode === head.cname
    && hostRef.innerHTML === "" && flatten(head.head).includes(hostRef));
})();

/* 5) 无 .aimark 时 append 到 .chead-main */
(function(){
  const head = makeHead(false);
  const doc = makeDoc(head.head);
  const ctx = {
    console: console,
    RP_FATELINE: { load(){ return {}; }, hudHTML(){ return "<div>f</div>"; } }
  };
  const fn = loadHud(ctx, doc);
  fn({ runId: "run-2", scopeId: "scope-2" });
  const host = head.head.querySelector("#story_hud");
  t("无 .aimark 时 host append 到 .chead-main 末尾",
    !!host && host.parentNode === head.head
    && head.head.children[head.head.children.length - 1] === host);
})();

/* 6) pilot 门控：缺 authoring 不调 STORYRUNTIME；缺 RP_FATELINE 仍可出 pilot HUD */
(function(){
  let runtimeCalls = 0, fateCalls = 0;
  const head1 = makeHead(true);
  const doc1 = makeDoc(head1.head);
  const ctx1 = {
    console: console,
    RP_FATELINE: { load(){ fateCalls++; return {}; }, hudHTML(){ return "<div>f</div>"; } },
    RP_STORYRUNTIME: { hudHTML(){ runtimeCalls++; return "<div>s</div>"; } }
  };
  const fn1 = loadHud(ctx1, doc1);
  fn1({ runId: "run-3", scopeId: "scope-3" });
  const host1 = head1.head.querySelector("#story_hud");
  t("缺 __FS_STORY_PILOT_AUTHORING__ 时跳过 STORYRUNTIME.hudHTML，仅命运线 HUD",
    runtimeCalls === 0 && fateCalls === 1 && host1.innerHTML === "<div>f</div>");

  const head2 = makeHead(true);
  const doc2 = makeDoc(head2.head);
  let runtimeArgs2 = null;
  const ctx2 = {
    console: console,
    RP_STORYRUNTIME: { hudHTML(a, b, c){ runtimeArgs2 = [a, b, c]; return "<div>s</div>"; } },
    __FS_STORY_PILOT_AUTHORING__: AUTHORING
  };
  const fn2 = loadHud(ctx2, doc2);
  fn2({ runId: "run-4", scopeId: "scope-4" });
  const host2 = head2.head.querySelector("#story_hud");
  t("缺 RP_FATELINE 时仍可用 pilot 全局与 STORYRUNTIME 刷新 HUD",
    host2.innerHTML === "<div>s</div>"
    && runtimeArgs2 && runtimeArgs2[0] === "scope-4" && runtimeArgs2[1] === AUTHORING && runtimeArgs2[2] === "run-4");
})();

/* 7) 模块抛错静默，不影响外层调用 */
(function(){
  const head = makeHead(true);
  const doc = makeDoc(head.head);
  const ctx = {
    console: console,
    RP_FATELINE: { load(){ throw new Error("boom"); }, hudHTML(){ return "never"; } },
    RP_STORYRUNTIME: { hudHTML(){ throw new Error("boom2"); } },
    __FS_STORY_PILOT_AUTHORING__: AUTHORING
  };
  const fn = loadHud(ctx, doc);
  let threw = false;
  try { fn({ runId: "run-5", scopeId: "scope-5" }); } catch(e){ threw = true; }
  const host = head.head.querySelector("#story_hud");
  t("HUD 模块抛错时静默吞掉并保留空 host",
    !threw && !!host && host.innerHTML === "");
})();

console.log("story_hud: " + pass + " pass, " + fail + " fail");
process.exit(fail ? 1 : 0);
