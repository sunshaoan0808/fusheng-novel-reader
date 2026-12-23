/* 原著线 P1-c · 改命分支接线回归（纯 Node，无依赖、无网络）。
 * 覆盖：directorMode→branch.mode 默认 rewrite/旧 plotrun 兼容/落盘；
 * buildMessages canon/rewrite未断/分支三态差异 + 分支态抑制原著指令；
 * 隐藏块解析/剥离/XSS 不泄漏/坏 JSON 不抛/落盘后 window 入口；
 * recordBranchBreak 持久化+依赖失效传播；原著档拒绝不静默改档；
 * 徽章 / 「我改变了什么」/ 手动表单伪 DOM 46+ 断言；旧测试不回归由 run_tests 汇总。 */
"use strict";
const fs = require("fs");
const path = require("path");
const vm = require("vm");
const ROOT = path.join(__dirname, "..");
const WWW = path.join(ROOT, "www");
const { APP_FILES: __APP_FILES, appSource: __appSource } = require("./lib_appsrc.js");

let pass = 0, fail = 0;
function t(name, ok, extra){
  if(ok) pass++;
  else { fail++; console.log("FAIL:", name, extra !== undefined ? " :: " + extra : ""); }
}

/* ---------- 纯模块上下文：plotrun × plotbranch × traverse ---------- */
function mkStore(){
  const m = {};
  return {
    getItem: k => (k in m ? m[k] : null),
    setItem: (k, v) => { m[k] = String(v); },
    removeItem: k => { delete m[k]; },
    key: i => Object.keys(m)[i] || null,
    get length(){ return Object.keys(m).length; }
  };
}
const NODES = [
  { id:"e0", stageId:"stage-00", title:"初遇", intent:"主角甲在渡口初遇旅人。",
    actorIds:["actor-a"], execution:"foreground", conditions:[], dependsOn:[], constraints:[] },
  { id:"e1", stageId:"stage-00", title:"夜袭", intent:"夜袭渡口。",
    actorIds:["actor-b"], execution:"background", conditions:[], dependsOn:["e0"], constraints:[] },
  { id:"e2", stageId:"stage-00", title:"庆功", intent:"摆宴庆功。",
    actorIds:[], execution:"background", conditions:[], dependsOn:["e1"], constraints:[] },
  { id:"e3", stageId:"stage-00", title:"终局", intent:"最终对决。",
    actorIds:["actor-b"], execution:"background", conditions:[], dependsOn:[], constraints:[] }
];
const WC = {
  name: "测试世界",
  directorDefinitions: [{
    title: "测试蓝图",
    stages: [{ id:"stage-00", title:"第一幕", description:"渡口开场。", nodeIds:NODES.map(n => n.id), completion:false }],
    nodes: NODES,
    events: NODES.map(n => Object.assign({}, n)),
    characters: [{ id:"actor-a", name:"甲" }, { id:"actor-b", name:"乙" }],
    coverage: { complete:true, gaps:[] }
  }]
};
function mkPureCtx(){
  const ls = mkStore();
  const ctx = { console, JSON, Math, Date, localStorage: ls,
    getWorldcard: id => (id === "r1" ? WC : null) };
  ctx.window = ctx; ctx.globalThis = ctx;
  vm.createContext(ctx);
  for(const f of ["rp/escutil.js", "rp/prompt.js", "rp/plotrun.js", "rp/plotbranch.js", "rp/traverse.js"]){
    vm.runInContext(fs.readFileSync(path.join(WWW, f), "utf8"), ctx, { filename: f });
  }
  return { ctx, ls, T: vm.runInContext("RP_TRAVERSE", ctx), P: ctx.RP_PLOTRUN,
    PB: ctx.RP_PLOTBRANCH, PBV: vm.runInContext("RP_PLOTBRANCH", ctx) };
}

/* ---------- 1. 状态接通 ---------- */
{
  const { ctx, ls, T, P, PB } = mkPureCtx();
  const st = P.start("r1", "stage-00");
  t("start 初始化 branch.mode=rewrite 并落盘", st.branch && st.branch.mode === "rewrite"
    && st.branch.active === false && JSON.parse(ls.getItem("nd_plotrun_" + st.id)).branch.mode === "rewrite");

  const travOld = T.newSession({ mode:"plotline", worldKind:"book", worldId:"r1", plotrunId: st.id });
  t("旧 plotline 会话无 directorMode 为空", travOld.directorMode === "");
  let synced = T.syncPlotBranch(travOld);
  t("旧会话无 directorMode 按改命档 rewrite", synced.branch.mode === "rewrite"
    && JSON.parse(ls.getItem("nd_plotrun_" + st.id)).branch.mode === "rewrite");

  const travCanon = T.newSession({ mode:"plotline", worldKind:"book", worldId:"r1", plotrunId: st.id, directorMode:"canon" });
  synced = T.syncPlotBranch(travCanon);
  t("directorMode=canon 映射 branch.mode=canon 并持久化", synced.branch.mode === "canon"
    && JSON.parse(ls.getItem("nd_plotrun_" + st.id)).branch.mode === "canon");

  travCanon.directorMode = "rewrite";
  synced = T.syncPlotBranch(travCanon);
  t("directorMode=rewrite 映射 branch.mode=rewrite 并持久化", synced.branch.mode === "rewrite"
    && JSON.parse(ls.getItem("nd_plotrun_" + st.id)).branch.mode === "rewrite");

  /* 旧 plotrun 无 branch 字段兼容（不炸 + 补默认） */
  const oldId = "oldpr";
  ls.setItem("nd_plotrun_" + oldId, JSON.stringify({ v:1, id:oldId, runId:"r1", stageId:"stage-00",
    currentNodeId:"e0", completedNodeIds:[], choices:[], fate:{}, startedAt:1, updatedAt:1 }));
  const oldLoaded = P.load(oldId);
  t("旧 plotrun 无 branch load 不炸且补默认 rewrite", oldLoaded && oldLoaded.branch
    && oldLoaded.branch.mode === "rewrite" && oldLoaded.branch.active === false);
  const oldSynced = T.syncPlotBranch({ mode:"plotline", worldId:"r1", plotrunId:oldId });
  const rawOld = JSON.parse(ls.getItem("nd_plotrun_" + oldId));
  t("旧 plotrun sync 后补写 branch 并保存", oldSynced && rawOld.branch && rawOld.branch.mode === "rewrite");

  /* 已分岔不能因 trav.directorMode=canon 伪装回原著 */
  travCanon.directorMode = "rewrite";
  T.syncPlotBranch(travCanon);
  const rb = T.recordBranchBreak(travCanon, { kind:"actor_dead", refId:"actor-a", label:"甲", eventIds:["e0"] });
  travCanon.directorMode = "canon";
  const back = T.syncPlotBranch(travCanon);
  t("已分岔分支态不被 canon 同步伪装回原著", rb.ok && back.branch.active === true
    && back.branch.state === "branch" && back.branch.mode === "rewrite");
}

/* ---------- 2. prompt 注入三态 + 抑制原著指令 ---------- */
{
  const { T, P, PB } = mkPureCtx();
  function freshTrav(mode){
    const st = P.start("r1", "stage-00");
    const trav = T.newSession({ mode:"plotline", worldKind:"book", worldId:"r1", worldName:"《测试》",
      plotrunId: st.id, directorMode: mode });
    T.syncPlotBranch(trav);
    return { trav, st };
  }
  const ctxArg = { history:[{ role:"user", content:"我看看四周" }], memory:"", worldbook:[] };

  const canon = freshTrav("canon");
  const canonPreview = T.buildMessages(canon.trav, ctxArg, { maxContext:8192 }).preview;
  t("canon prompt 不注入改命档/分支/断点标注（保持旧输出）",
    canonPreview.indexOf("【改命档】") < 0 && canonPreview.indexOf("原著在此分岔") < 0
    && canonPreview.indexOf("断点标注") < 0 && canonPreview.indexOf("「穿越规则」") >= 0);

  const rw = freshTrav("rewrite");
  const rwPreview = T.buildMessages(rw.trav, ctxArg, { maxContext:8192 }).preview;
  t("rewrite 未断锚注入短改命档说明且未分岔", rwPreview.indexOf("【改命档】") >= 0
    && rwPreview.indexOf("原著在此分岔") < 0 && rwPreview.indexOf("断点标注") >= 0);

  /* 分支态：已断因果 / 已失效事件 / 不再自动发生 / 不得复活 */
  const rec = T.recordBranchBreak(rw.trav, { kind:"actor_dead", refId:"actor-a", label:"甲", eventIds:["e0"] });
  const brPreview = T.buildMessages(rw.trav, ctxArg, { maxContext:8192 }).preview;
  t("分支态 prompt 含已断因果/已失效事件/不再自动发生/不得复活",
    rec.ok && brPreview.indexOf("原著在此分岔") >= 0
    && brPreview.indexOf("已失效/被改写的事件") >= 0 && brPreview.indexOf("初遇") >= 0
    && brPreview.indexOf("已断因果") >= 0 && brPreview.indexOf("甲") >= 0
    && brPreview.indexOf("原著后续事件不再自动发生") >= 0
    && brPreview.indexOf("不得复活/假装没发生已死角色") >= 0
    && brPreview.indexOf("后续按当前世界状态") >= 0);
  t("分支态 prompt 不再喊必须照原著走",
    !/必须完成原著节点|必须照原著|不得改变蓝图节点的既定因果与结局/.test(brPreview)
    && brPreview.indexOf("【改命档】") < 0);

  /* directorBlock 分支态抑制原著/自由档因果指令 */
  P.setDirectorMode("free");
  const stInvalid = P.load(rw.st.id);
  const blkInv = P.directorBlock(stInvalid);
  t("分支态当前节点已失效：directorBlock 不喊既定因果/结局且明示失效",
    blkInv.indexOf("已失效") >= 0 && blkInv.indexOf("原著在此分岔") >= 0
    && blkInv.indexOf("不再自动发生") >= 0
    && blkInv.indexOf("不得改变蓝图节点的既定因果与结局") < 0
    && blkInv.indexOf("事件概要") < 0);

  /* 分支激活但当前节点未失效：不输出自由档「不得改变蓝图因果」 */
  const rw2 = freshTrav("rewrite");
  const rec2 = T.recordBranchBreak(rw2.trav, { kind:"event_prevented", refId:"event-e2", label:"庆功被阻止", eventIds:["e2"] });
  const stActive = P.load(rw2.st.id);
  const blkActive = P.directorBlock(stActive);
  t("分支态当前节点未失效：directorBlock 注入分支态并抑制自由档原著因果指令",
    rec2.ok && blkActive.indexOf("【分支态】") >= 0 && blkActive.indexOf("原著在此分岔") >= 0
    && blkActive.indexOf("不得改变蓝图节点的既定因果与结局") < 0);
  P.setDirectorMode("canon");
}

/* ---------- 3. 隐藏块解析/剥离/XSS/坏 JSON + 落盘入口 ---------- */
{
  const { ctx, ls, T, P, PBV } = mkPureCtx();
  t("window.__plotBranchApplyFromReply 纯入口可用", typeof ctx.__plotBranchApplyFromReply === "function");

  const st0 = P.start("r1", "stage-00");
  const trav0 = T.newSession({ mode:"plotline", worldKind:"book", worldId:"r1", plotrunId: st0.id, directorMode:"rewrite" });
  T.syncPlotBranch(trav0);
  const noBlock = ctx.__plotBranchApplyFromReply("纯正文，没有隐藏块", trav0.id);
  t("没有断点块时零变化（正文原样、状态不变）", noBlock.found === false && noBlock.text === "纯正文，没有隐藏块"
    && noBlock.recorded === 0 && P.load(st0.id).branch.active === false);

  const xssLabel = "甲<img src=x onerror=alert(1)>";
  const raw = "正文一段\n<!-- <plbranch>{\"breaks\":[{\"kind\":\"actor_dead\",\"refId\":\"actor-a\",\"label\":\"" + xssLabel + "\",\"eventIds\":[\"e0\"],\"extra\":\"dropped\"}]}</plbranch> -->\n正文二段";
  const applied = ctx.__plotBranchApplyFromReply(raw, trav0.id);
  const stA = P.load(st0.id);
  t("有效隐藏块从显示正文剥离且不泄漏块内容",
    applied.found && applied.recorded === 1 && applied.text.indexOf("plbranch") < 0
    && applied.text.indexOf("<img") < 0 && applied.text.indexOf("正文一段") >= 0
    && applied.text.indexOf("正文二段") >= 0);
  t("隐藏块解析记录断点 + 依赖失效传播 + 落盘",
    applied.ok && stA.branch.active === true && stA.branch.brokenAnchors.length === 1
    && stA.branch.brokenAnchors[0].refId === "actor-a"
    && !("extra" in stA.branch.brokenAnchors[0])
    && stA.branch.invalidatedEventIds.indexOf("e0") >= 0
    && stA.branch.invalidatedEventIds.indexOf("e1") >= 0
    && stA.branch.invalidatedEventIds.indexOf("e2") >= 0
    && stA.branch.invalidatedEventIds.indexOf("e3") < 0
    && JSON.parse(ls.getItem("nd_plotrun_" + st0.id)).branch.invalidatedEventIds.indexOf("e1") >= 0);
  t("XSS 标签在断点 label 中被清洗（不残留尖括号/标签）",
    applied.branch && applied.branch.brokenAnchors[0].label.indexOf("<") < 0
    && applied.branch.brokenAnchors[0].label.indexOf(">") < 0);
  t("分支事件状态：失效事件不可推进，未失效可推进",
    PBV.canAdvanceEvent(stA, "e0", NODES) === false
    && PBV.canAdvanceEvent(stA, "e2", NODES) === false
    && PBV.canAdvanceEvent(stA, "e3", NODES) === true);

  const st1 = P.start("r1", "stage-00");
  const trav1 = T.newSession({ mode:"plotline", worldKind:"book", worldId:"r1", plotrunId: st1.id, directorMode:"rewrite" });
  T.syncPlotBranch(trav1);
  const bad = "正文<script>alert(1)</script>\n<!-- <plbranch>{bad json <script>alert(2)</script></plbranch> -->\n尾";
  let badRes = null, threw = false;
  try{ badRes = ctx.__plotBranchApplyFromReply(bad, trav1.id); }catch(e){ threw = true; }
  t("坏 JSON/块内脚本不抛异常且隐藏块整段剥离",
    !threw && badRes && badRes.found === true && badRes.recorded === 0
    && badRes.text.indexOf("plbranch") < 0 && badRes.text.indexOf("alert(2)") < 0
    && badRes.text.indexOf("正文") >= 0 && P.load(st1.id).branch.active === false);
  t("坏 JSON 有错误记录但状态零变化", badRes && badRes.parseErrors.length > 0 && badRes.errors.length === 0);

  const unknown = "正文\n<!-- <plbranch>{\"breaks\":[{\"kind\":\"bogus\",\"refId\":\"x\"},{\"kind\":\"actor_dead\"}]}</plbranch> -->";
  let unkRes = null, threw2 = false;
  try{ unkRes = ctx.__plotBranchApplyFromReply(unknown, trav1.id); }catch(e){ threw2 = true; }
  t("未知字段/非法 kind/缺 refId 丢弃不抛、状态不变",
    !threw2 && unkRes && unkRes.found === true && unkRes.recorded === 0 && unkRes.ok === false
    && P.load(st1.id).branch.active === false && unkRes.text == "正文");

  /* 重复记录幂等，不重复加 brokenAnchors、不丢已有失效 */
  const st2 = P.start("r1", "stage-00");
  const trav2 = T.newSession({ mode:"plotline", worldKind:"book", worldId:"r1", plotrunId: st2.id, directorMode:"rewrite" });
  T.syncPlotBranch(trav2);
  const r1 = T.recordBranchBreak(trav2, { kind:"actor_dead", refId:"actor-a", label:"甲" });
  const r2 = T.recordBranchBreak(trav2, { kind:"actor_dead", refId:"actor-a", label:"甲" });
  const st2b = P.load(st2.id);
  t("重复 record 幂等且持久化失效结果", r1.ok && r2.ok && r2.duplicates === 1 && r2.recorded === 0
    && st2b.branch.brokenAnchors.length === 1 && st2b.branch.invalidatedEventIds.indexOf("e2") >= 0);

  /* 原著档拒绝记录，不静默改档 */
  const st3 = P.start("r1", "stage-00");
  const trav3 = T.newSession({ mode:"plotline", worldKind:"book", worldId:"r1", plotrunId: st3.id, directorMode:"canon" });
  T.syncPlotBranch(trav3);
  const canonRes = T.recordBranchBreak(trav3, { kind:"actor_dead", refId:"actor-a", label:"甲" });
  const st3b = P.load(st3.id);
  t("原著档手动/模型记录关键断点被拒绝且不静默改档",
    canonRes.ok === false && canonRes.reason === "canon_forbidden"
    && canonRes.message && canonRes.message.indexOf("改命档") >= 0
    && st3b.branch.mode === "canon" && st3b.branch.active === false
    && st3b.branch.brokenAnchors.length === 0);
}

/* ---------- 4. 静态/源码接线断言（UI 与解析入口真实存在） ---------- */
{
  const app = __appSource(WWW);
  const travSrc = fs.readFileSync(path.join(WWW, "rp", "traverse.js"), "utf8");
  const chatSrc = fs.readFileSync(path.join(WWW, "rp", "chat.js"), "utf8");
  const runSrc = fs.readFileSync(path.join(WWW, "rp", "plotrun.js"), "utf8");
  t("app 源码接入 header 徽章/抽屉/身份页/提示", app.indexOf("plotlineBranchHeaderHTML") >= 0
    && app.indexOf("plotlineBranchMountDrawer") >= 0 && app.indexOf("plotlineBranchOnChatOpen") >= 0
    && app.indexOf("plotlineBranchIdentityEntryHTML") >= 0 && app.indexOf("plBranchDrawerSlot") >= 0);
  t("app 源码含「我改变了什么」/手动记录表单/空态文案", app.indexOf("我改变了什么") >= 0
    && app.indexOf("尚未改写关键因果") >= 0 && app.indexOf("记录改写") >= 0
    && app.indexOf("plBranchKind") >= 0 && app.indexOf("plBranchRefId") >= 0
    && app.indexOf("plBranchLabel") >= 0 && app.indexOf("plBranchEventIds") >= 0);
  const branchUI = app.slice(app.indexOf("原著线 P1-c：改命分支 UI"));
  t("UI 使用 RP_PLOTBRANCH.toBadge/branchSummary 且未新增 alert 打断",
    branchUI.indexOf("RP_PLOTBRANCH") >= 0 && branchUI.indexOf("toBadge") >= 0
    && branchUI.indexOf("branchSummary") >= 0 && !/alert\s*\(/.test(branchUI));
  t("traverse 接入 buildBranchPrompt / 隐藏块解析 / 落盘入口",
    travSrc.indexOf("buildBranchPrompt") >= 0 && travSrc.indexOf("extractPlotBranchBlock") >= 0
    && travSrc.indexOf("__plotBranchApplyFromReply") >= 0 && travSrc.indexOf("propagateInvalidation") >= 0);
  t("chat.js 落盘后调用统一入口且隐藏块不进段评/历史模型上下文",
    chatSrc.indexOf("__plotBranchApplyFromReply") >= 0 && chatSrc.indexOf("extractPlotBranchBlock") >= 0
    && chatSrc.indexOf("m.branchDiv") >= 0 && chatSrc.indexOf("branchDiv:{divergedAt") >= 0);
  t("plotrun 支持 syncBranch 且旧数据兼容", runSrc.indexOf("syncBranch") >= 0
    && runSrc.indexOf("_ensureBranchInMemory") >= 0);
}

/* ---------- 5. UI 伪 DOM：徽章 / 提示 / 我改变了什么 / 手动表单 ---------- */
{
  function mkEl(){
    const _listeners = {};
    return { innerHTML:"", textContent:"", value:"", checked:false, onclick:null,
      classList: { add(){}, remove(){}, toggle(){}, contains(){ return false; } },
      style:{}, dataset:{}, children:[],
      querySelector(){ return null; }, querySelectorAll(){ return []; },
      addEventListener(type, fn){ (_listeners[type] = _listeners[type] || []).push(fn); },
      removeEventListener(){}, appendChild(){}, remove(){}, insertAdjacentHTML(){},
      setAttribute(){}, getAttribute(){ return null; }, removeAttribute(){},
      closest(){ return null; }, scrollTo(){}, focus(){}, click(){},
      getBoundingClientRect(){ return { left:0, top:0, right:0, bottom:0, width:0, height:0 }; } };
  }
  const els = {};
  const ls = mkStore();
  const document = {
    body: mkEl(), head: mkEl(), documentElement: mkEl(),
    getElementById: id => els[id] || (els[id] = mkEl()),
    querySelector: sel => {
      const mm = String(sel).match(/^#([\w-]+)$/);
      if(!mm) return null;
      return els[mm[1]] || (els[mm[1]] = mkEl());
    },
    querySelectorAll: () => [],
    createElement: () => mkEl(),
    addEventListener(){}, removeEventListener(){}
  };
  const DATA = {
    index: [{ run_id:"r1", novel:"测试书", characters:["甲","乙"], n_chunks:1 }],
    runs: { r1: { run_id:"r1", novel:"测试书", worldbook:[], relations:[], profiles:[] } },
    rp_cards: { r1: [] }
  };
  const ctx = { localStorage: ls, document, console,
    alert(){}, confirm(){ return true; }, prompt(){ return null; },
    setTimeout: () => 0, clearTimeout(){}, setInterval: () => 0, clearInterval(){},
    fetch: () => Promise.reject(new Error("no net")), scrollTo(){}, devicePixelRatio: 2,
    navigator: { userAgent: "node" }, TextDecoder,
    Image: function(){ const el = mkEl(); el.src = ""; return el; },
    getWorldcard: id => (id === "r1" ? WC : null) };
  ctx.window = ctx; ctx.globalThis = ctx; ctx.__DATA__ = DATA; ctx.__WORLDCARD_r1 = WC;
  vm.createContext(ctx);
  const files = ["data.js", "icons.js", "data/char_plots.js", "rp/escutil.js", "rp/prompt.js", "rp/preset.js",
    "rp/persona.js", "rp/memory.js", "rp/tasks.js", "rp/cardwriter.js", "rp/ooc.js", "rp/plotrun.js", "rp/plotbranch.js",
    "rp/chat.js", "rp/aifill.js", "rp/group.js", "rp/cardexport.js", "rp/cardimport.js", "rp/traverse.js", "rp/traverse2.js",
    ...__APP_FILES(WWW)];
  let loadErr = null, loadAt = "";
  for(const f of files){
    try{ vm.runInContext(fs.readFileSync(path.join(WWW, f), "utf8"), ctx, { filename: f }); }
    catch(e){ loadErr = e; loadAt = f; break; }
  }
  t("UI 测试上下文按序载入不抛错" + (loadErr ? "（" + loadAt + ":" + loadErr.message + "）" : ""), !loadErr);
  vm.runInContext("window.__DATA__ = " + JSON.stringify(DATA) + "; INDEX = window.__DATA__.index; window.__WORLDCARD_r1 = __WORLDCARD_r1;", ctx);
  const ev = code => vm.runInContext(code, ctx);
  const viewHTML = () => document.getElementById("view").innerHTML;
  const TUI = ev("RP_TRAVERSE");
  const PUI = ev("RP_PLOTRUN");

  let stA, travA, stC, travC;
  try{
    ev("var __pbStA = RP_PLOTRUN.start('r1','stage-00'); var __pbTravA = RP_TRAVERSE.newSession({mode:'plotline', worldKind:'book', worldId:'r1', worldName:'《测试书》', plotrunId:__pbStA.id, directorMode:'rewrite'}); CHAT = {mode:'traverse', travId:__pbTravA.id};");
    stA = ev("__pbStA"); travA = ev("__pbTravA");
    TUI.syncPlotBranch(travA);
  }catch(e){ console.log("setup A fail", e); }

  t("header 徽章：非 plotline 不变", ev("plotlineBranchHeaderHTML({mode:'soul'})") === "");
  const hRew = ev("plotlineBranchHeaderHTML(__pbTravA)");
  t("header 徽章：改命档默认显示", hRew.indexOf("改命档") >= 0 && hRew.indexOf("plotbranch-badge") >= 0);

  const hCanon = ev("plotlineBranchHeaderHTML({mode:'plotline', directorMode:'canon', plotrunId:'', worldId:'r1'})");
  t("header 徽章：原著档显示（无 plotrun 也可用）", hCanon.indexOf("原著档") >= 0);

  /* 抽屉入口：仅 plotline 有「我改变了什么」 */
  ev("plotlineBranchMountDrawer(__pbTravA)");
  t("原著线抽屉入口显示「我改变了什么」", document.getElementById("plBranchDrawerSlot").innerHTML.indexOf("我改变了什么") >= 0);
  ev("plotlineBranchMountDrawer({mode:'soul'})");
  t("非原著线抽屉入口为空（非 plotline 不变）", document.getElementById("plBranchDrawerSlot").innerHTML === "");

  /* 身份页入口 */
  const entry = ev("plotlineBranchIdentityEntryHTML()");
  t("身份页/抽屉入口含「我改变了什么」按钮", entry.indexOf("我改变了什么") >= 0 && entry.indexOf("plBranchIdentityReviewBtn") >= 0);

  /* 「我改变了什么」空态 */
  ev("travBranchReview()");
  const emptyHtml = viewHTML();
  t("无分支时显示「尚未改写关键因果」+ 档位说明",
    emptyHtml.indexOf("尚未改写关键因果") >= 0 && emptyHtml.indexOf("改命档") >= 0
    && emptyHtml.indexOf("记录改写") >= 0 && emptyHtml.indexOf("plBranchKind") >= 0
    && emptyHtml.indexOf("plBranchRefId") >= 0 && emptyHtml.indexOf("plBranchLabel") >= 0
    && emptyHtml.indexOf("plBranchEventIds") >= 0);
  t("「我改变了什么」标题与档位徽章显示", emptyHtml.indexOf("我改变了什么") >= 0 && emptyHtml.indexOf("改命档") >= 0);

  /* 已有历史：手动表单提交 -> 断点落盘 + 失效传播 + 徽章/提示更新 */
  const histKey = "nd_travchat_" + travA.id;
  const hist0 = [{ role:"assistant", content:"开场白", ts:1 }];
  ls.setItem(histKey, JSON.stringify(hist0));
  document.getElementById("plBranchKind").value = "actor_dead";
  document.getElementById("plBranchRefId").value = "actor-a";
  document.getElementById("plBranchLabel").value = "甲<img src=x onerror=alert(1)>";
  document.getElementById("plBranchEventIds").value = "e0, e1";
  ev("travBranchRecordSubmit()");
  const stA2 = PUI.load(stA.id);
  t("手动记录 actor_dead 落盘并传播失效",
    stA2.branch.active === true && stA2.branch.brokenAnchors.length === 1
    && stA2.branch.brokenAnchors[0].kind === "actor_dead"
    && stA2.branch.invalidatedEventIds.indexOf("e0") >= 0
    && stA2.branch.invalidatedEventIds.indexOf("e1") >= 0
    && stA2.branch.invalidatedEventIds.indexOf("e2") >= 0);
  const afterHtml = viewHTML();
  t("提交后回看页展示已断因果 + 已失效事件（ids/labels）+ 分支状态",
    afterHtml.indexOf("已断因果") >= 0 && afterHtml.indexOf("甲") >= 0
    && afterHtml.indexOf("已失效原著事件") >= 0 && afterHtml.indexOf("e0") >= 0
    && afterHtml.indexOf("初遇") >= 0 && afterHtml.indexOf("分支") >= 0);
  t("回看页 XSS label 输出转义不泄漏原始标签", afterHtml.indexOf("<img src=x") < 0
    && afterHtml.indexOf("onerror=alert(1)") >= 0);
  const badgeAfter = ev("plotlineBranchHeaderHTML(__pbTravA)");
  t("提交后 header 徽章更新为分支", badgeAfter.indexOf("分支") >= 0);

  const hist1 = JSON.parse(ls.getItem(histKey));
  const notice = hist1.filter(m => m && m.branchDiv);
  t("分支激活写入一次性提示（含原著在此分岔/后续按当前世界状态），esc 文本",
    notice.length === 1 && notice[0].content.indexOf("原著在此分岔") >= 0
    && notice[0].content.indexOf("后续按当前世界状态") >= 0
    && notice[0].content.indexOf("<img") < 0);
  const noticeAgain = ev("plotlineBranchEnsureNotice(__pbTravA)");
  const hist2 = JSON.parse(ls.getItem(histKey));
  t("重复加载/重复调用不重复刷提示", noticeAgain === false
    && hist2.filter(m => m && m.branchDiv).length === 1);

  /* 原著档拒绝手动记录，需显式切改命档（不静默改档） */
  ev("var __pbStC = RP_PLOTRUN.start('r1','stage-00'); var __pbTravC = RP_TRAVERSE.newSession({mode:'plotline', worldKind:'book', worldId:'r1', worldName:'《测试书》', plotrunId:__pbStC.id, directorMode:'canon'}); CHAT = {mode:'traverse', travId:__pbTravC.id}; RP_TRAVERSE.syncPlotBranch(__pbTravC);");
  stC = ev("__pbStC"); travC = ev("__pbTravC");
  ev("travBranchReview()");
  const canonHtml = viewHTML();
  t("原著档回看页显示原著档说明 + 显式切换按钮", canonHtml.indexOf("原著档") >= 0
    && canonHtml.indexOf("尚未改写关键因果") >= 0 && canonHtml.indexOf("显式切换到改命档") >= 0);
  document.getElementById("plBranchKind").value = "actor_dead";
  document.getElementById("plBranchRefId").value = "actor-a";
  document.getElementById("plBranchLabel").value = "甲";
  document.getElementById("plBranchEventIds").value = "";
  ev("travBranchRecordSubmit()");
  const stC2 = PUI.load(stC.id);
  const canonAfter = viewHTML();
  t("原著档提交断点被拒绝 + 提示需切改命档 + 不静默改档",
    stC2.branch.active === false && stC2.branch.mode === "canon"
    && travC.directorMode === "canon" && canonAfter.indexOf("需先切换到改命档") >= 0);
  ev("travBranchSwitchRewrite()");
  const stC3 = PUI.load(stC.id);
  const travC2 = TUI.get(travC.id);
  t("显式切换改命档后更新会话与 plotrun 持久化", travC2.directorMode === "rewrite"
    && stC3.branch.mode === "rewrite" && viewHTML().indexOf("已切换到改命档") >= 0);
  document.getElementById("plBranchKind").value = "actor_dead";
  document.getElementById("plBranchRefId").value = "actor-a";
  document.getElementById("plBranchLabel").value = "甲";
  ev("travBranchRecordSubmit()");
  t("显式切改命档后手动记录成功进入分支", PUI.load(stC.id).branch.active === true);

  /* 非 plotline 回看页安全兜底不崩 */
  let nonPlotOk = true;
  try{ ev("CHAT = {mode:'traverse', travId:'nonexistent'}; travBranchReview();"); }catch(e){ nonPlotOk = false; }
  t("非原著线/无效会话调用回看不崩", nonPlotOk);
}

console.log("plotbranch_wire: " + pass + " pass, " + fail + " fail");
process.exit(fail ? 1 : 0);
