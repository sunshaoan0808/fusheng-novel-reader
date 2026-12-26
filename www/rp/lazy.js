/* 按需加载 (2026-10-18)
 * 两类按需：
 * 1) 模块组 GROUPS：蒸馏的 26 个文件只在点"蒸馏"或用蒸馏包聊天时才需要，
 *    首屏不该下载/解析它们。顺序必须与原先 index.html 里一致：distill_quality
 *    在模块初始化时就读 DISTILL_CORE.PROFILE_FIELDS，所以只能串行加载、不能并行。
 * 2) run 数据 data/run_<id>.js：data.js 拆包后只留 index，run 级
 *    profiles/worldbook/rp_cards 在 openRun/chatWith/穿越等入口按需拉。
 */
(function(){
"use strict";

var GROUPS = {
  /* 同修讲师候选只需要剧本包索引/角色档位，单拉 distill_package.js 即可，
   * 不必为一次选导师付整套蒸馏模块的下载与解析。 */
  pkg: [
    "rp/distill_package.js"
  ],
  /* 穿越页只需要蒸馏包索引 + 内置剧本包数据（约 1MB），按需拉起，
   * 不用把整套蒸馏模块拉进来；顺序仍是 package → data → builtin。 */
  distillpkg: [
    "rp/distill_package.js",
    "data/distill_pkg_wangdiao.js",
    "data/distill_pkg_aiyuajiating.js",
    "rp/distill_builtin.js"
  ],
  /* PF-6（2026-12-13）：四组移出首屏静态引入（21 个 script / 约 710KB），
   * 入口桩见下方 installPf6Stubs；顺序与原 index.html 一致，串行加载。
   * studyui 含同修引擎+UI（首页今日同修/heartbeat 读 ND_STUDY 均有 typeof 守卫；
   * 有学习数据的用户 idle 预热并回填首页，无数据的用户首屏零付费）；
   * fspk 剧本包导入/分享/封存；assistant 小助手引擎+命令表（openAssistant 先拉组）；
   * backup 备份与恢复（含自动备份，开关开时 idle 预热）。 */
  studyui: [
    "data/classic_tutors/index.js",
    "rp/classic_tutors.js",
    "rp/study.js",
    "rp/study_course.js",
    "rp/study_session.js",
    "rp/study_llm.js",
    "rp/study_persona.js",
    "rp/study_settle.js",
    "rp/study_judge.js",
    "rp/study_review.js",
    "rp/epub.js",
    "rp/study_visual.js",
    "js/app_study.js"
  ],
  fspk: [
    "js/fspk_manifest.js",
    "js/fspk_zip.js",
    "js/fspk_store.js",
    "js/fspk_seal.js",
    "js/fspk_share.js",
    "js/fspk_export.js",
    "js/fspk_import.js",
    "js/fspk_entry.js",
    "js/fspk_preview.js",
    "js/fspk_book.js"
  ],
  assistant: [
    "rp/toolreg.js",
    "rp/commands.js",
    "rp/tools_ext.js",
    "rp/assistant.js"
  ],
  backup: [
    "rp/backup.js",
    "rp/backup_pkg.js",
    "rp/backup_restore.js",
    "rp/backup_bridge.js",
    "rp/backup_ui.js",
    "rp/backup_auto.js"
  ],
  distill: [
    "rp/distill_llm.js",
    "rp/distill_chunk.js",
    "rp/distill_prompt_full.js",
    "rp/distill_crossname.js",
    "rp/distill_core.js",
    "rp/distill_ledger.js",
    "rp/distill_alias.js",
    "rp/distill_relations.js",
    "rp/distill_plot.js",
    "rp/distill_discover.js",
    "rp/distill_package.js",
    "rp/distill_provenance.js",
    "rp/distill_quality.js",
    "rp/distill_change.js",
    "rp/distill_library.js",
    "rp/distill_worldbook.js",
    "rp/distill_timeleak.js",
    "rp/distill_openings.js",
    "rp/distill_auditor.js",
    "rp/distill_playground.js",
    "rp/distill_probes.js",
    "rp/distill_backup.js",
    "rp/distill_macro.js",
    "rp/distill_memory.js",
    "rp/distill_style.js",
    "data/distill_pkg_wangdiao.js",
    "data/distill_pkg_aiyuajiating.js",
    "rp/distill_builtin.js",
    "rp/distill_ui.js"
  ]
};

var state = {};    // name -> Promise（正在加载/已加载）
var loaded = {};   // name -> true（已全部就绪）

function loadOne(src){
  return new Promise(function(res, rej){
    var s = document.createElement("script");
    s.src = src;
    s.async = false;
    s.onload = function(){ res(); };
    s.onerror = function(){ rej(new Error("加载失败: " + src)); };
    (document.head || document.documentElement).appendChild(s);
  });
}

/* 串行加载一组；并发点进来复用同一个 Promise */
function ensureGroup(name){
  if(state[name]) return state[name];
  var list = GROUPS[name];
  if(!list) return Promise.resolve();
  state[name] = list.reduce(function(p, src){
    return p.then(function(){ return loadOne(src); });
  }, Promise.resolve()).then(function(){
    loaded[name] = true;
  }).catch(function(e){
    state[name] = null;   // 失败可重试，不把坏状态永久缓存
    throw e;
  });
  return state[name];
}

function groupReady(name){ return !!loaded[name]; }

/* ---------- run 数据按需加载（data/run_<id>.js）----------
 * data.js 只留 index；进某个 run（openRun/chatWith/穿越…）前先 ensureRun。
 * 单飞幂等：重复调用复用同一 Promise；失败清缓存可重试。 */
var runState = {};   // runId -> Promise

function ensureRun(runId){
  if(!runId || typeof runId !== "string") return Promise.resolve();
  /* 已在 __DATA__.runs 里（首屏自带或已加载过）→ 直接就绪 */
  if(window.__DATA__ && window.__DATA__.runs && window.__DATA__.runs[runId]) return Promise.resolve();
  /* 剧本包动态书：run 由 RP_DISTILL_BUILTIN.ensureBooks() 在内存里装配，不存在 data/run_distill_*.js。
   * 进入聊天/配图前先补装配；若穿越装配模块尚未加载，先拉 distillpkg 组再装配，避免 404 红字。 */
  if(/^distill_/.test(runId)){
    if(typeof RP_DISTILL_BUILTIN !== "undefined"){
      try{ RP_DISTILL_BUILTIN.ensureBooks(); }catch(e){}
      if(window.__DATA__ && window.__DATA__.runs && window.__DATA__.runs[runId]) return Promise.resolve();
    }
    return ensureGroup("distillpkg").catch(function(){}).then(function(){
      if(window.__DATA__ && window.__DATA__.runs && window.__DATA__.runs[runId]) return;
      try{ if(typeof RP_DISTILL_BUILTIN !== "undefined") RP_DISTILL_BUILTIN.ensureBooks(); }catch(e){}
      if(window.__DATA__ && window.__DATA__.runs && window.__DATA__.runs[runId]) return;
      throw new Error("剧本包 run 未装配: " + runId);
    }).catch(function(e){ runState[runId] = null; throw e; });
  }
  if(runState[runId]) return runState[runId];
  runState[runId] = loadOne("data/run_" + encodeURIComponent(runId) + ".js")
    .then(function(){
      if(!(window.__DATA__ && window.__DATA__.runs && window.__DATA__.runs[runId])){
        throw new Error("run 数据加载后仍缺失: " + runId);
      }
    })
    .catch(function(e){
      runState[runId] = null;
      throw e;
    });
  return runState[runId];
}

/* 并发确保多个 run（聊天选择器/穿越页要全量角色列表） */
function ensureRuns(ids){
  return Promise.all((ids || []).map(ensureRun));
}

/* ---------- run 二级字段按需加载（data/run_<id>_<field>.js）----------
 * foreshadowing 全仓只有 showMore()（更多 tab）一个消费点，从 run 文件再拆一级：
 * 进书/进聊天不为它付流量，点「更多」时 ensureRunFs 补拉。
 * 就绪判定用「字段已定义」：空数组 [] 也是数据（清安录），与「没加载」区分。 */
var runFsState = {};   // runId -> Promise

function ensureRunFs(runId, field){
  field = field || "foreshadowing";
  if(!runId || typeof runId !== "string") return Promise.resolve();
  var runs = window.__DATA__ && window.__DATA__.runs;
  if(runs && runs[runId] && runs[runId][field] !== undefined) return Promise.resolve();
  var key = runId + "|" + field;
  if(runFsState[key]) return runFsState[key];
  runFsState[key] = loadOne("data/run_" + encodeURIComponent(runId) + "_" + field + ".js")
    .then(function(){
      var r = (window.__DATA__ && window.__DATA__.runs || {})[runId];
      if(!r || r[field] === undefined) throw new Error("二级字段加载后仍缺失: " + key);
    })
    .catch(function(e){
      runFsState[key] = null;
      throw e;
    });
  return runFsState[key];
}

/* ---------- 首屏外的大数据文件按需加载（2026-12-13 PF-1）----------
 * foreshadow_cal.js (583KB) / char_plots.js (85KB) 原先写死在 index.html，
 * 首屏白背；改为：进聊天与打开对应面板前 ensureData 拉一次，单飞幂等。 */
var DATA = {
  foreshadow_cal: "data/foreshadow_cal.js",
  char_plots: "data/char_plots.js"
};
var dataState = {};

function ensureData(name){
  var src = DATA[name];
  if(!src) return Promise.resolve();
  if(name === "foreshadow_cal" && typeof window !== "undefined" && window.__CAL__) return Promise.resolve();
  if(name === "char_plots" && typeof window !== "undefined" && window.CHAR_PLOTS) return Promise.resolve();
  if(dataState[name]) return dataState[name];
  dataState[name] = loadOne(src).then(function(){
    if(name === "foreshadow_cal" && !(window.__CAL__)) throw new Error("伏笔数据加载后仍缺失");
    if(name === "char_plots" && !(window.CHAR_PLOTS)) throw new Error("剧情大纲数据加载后仍缺失");
  }).catch(function(e){
    dataState[name] = null;   /* 失败可重试 */
    throw e;
  });
  return dataState[name];
}

/* index 里所有 run 全量确保 */
function ensureAllRuns(){
  var idx = (window.__DATA__ && window.__DATA__.index) || [];
  return ensureRuns(idx.map(function(r){ return r && r.run_id; }).filter(Boolean));
}


/* ---------- PF-6 入口桩（studyui / fspk / backup）----------
 * 三组不再静态引入后，原入口必须在未加载时也存在：
 *  - 同修：showStudy 等 onclick 裸名 + 书架共读/今日同修卡（app_shelf 守卫 typeof）；
 *  - 剧本包：书架导入条 + data-fspk-* 委托（分享/删除/打开导入书/导入）+ 原生待导入钩子；
 *  - 备份：设置页备份卡 + backupUiOpen + RP_BACKUP_AUTO 置脏（聊天/存档写入点守卫 typeof）。
 * 桩的职责只有一件：ensureGroup 拉起整组，再转交真实现（真文件加载时会覆盖同名全局；
 * backup_ui 是 if(!window.x) 才挂，故转交时从 RP_BACKUP_UI 取并回填全局）。
 * 条件预热：已有导入剧本包（nd_packs_index 非空）或自动备份开（nd_backup_cfg.auto）
 * 时 idle 拉起对应组——这两类用户需要启动期副作用（导入书注入书库/自动备份触发），
 * 无此数据的用户首屏零付费。 */
function pf6Report(e){
  var msg = "模块加载失败：" + (e && e.message || e);
  try{ if(typeof toast === "function"){ toast(msg); return; } }catch(ignore){}
  try{ if(typeof rpToast === "function"){ rpToast(msg); return; } }catch(ignore){}
  if(typeof console !== "undefined") console.warn("[pf6] " + msg);
}
function pf6Entry(group, name, pickReal){
  var stub = function(){
    var args = arguments;
    return ensureGroup(group).then(function(){
      var real = pickReal ? pickReal() : window[name];
      if(real && real !== stub){
        if(window[name] === stub) window[name] = real;
        return real.apply(window, args);
      }
      throw new Error(name + " 加载后仍缺失");
    }).catch(pf6Report);
  };
  return stub;
}
function pf6Esc(s){
  return String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;")
    .replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}
function installPf6Stubs(){
  if(typeof window === "undefined") return;
  /* 同修 UI 入口 */
  ["showStudy", "showStudyReview", "showStudyCoRead", "showStudyWeekly",
   "showStudyProfile", "studyOpenLesson"].forEach(function(name){
    if(typeof window[name] !== "function") window[name] = pf6Entry("studyui", name);
  });
  if(typeof window.studyCoreadEntryHTML !== "function"){
    window.studyCoreadEntryHTML = function(avail){
      if(!avail || !avail.bookId) return "";
      var q = (typeof jq === "function") ? jq : function(x){ return String(x).replace(/\\/g, "\\\\").replace(/'/g, "\\'"); };
      var ic = (typeof icon === "function") ? icon("books") : "";
      return '<button type="button" class="bw-coread" onclick="event.stopPropagation();showStudyCoRead(\''
        + q(avail.bookId) + '\',\'' + q(avail.title || "") + '\')">' + ic + " 共读</button>";
    };
  }
  if(typeof window.studyShelfCardHTML !== "function"){
    /* P0-r1：书架只留一条续学链接。引擎未加载时也必须直达「今天」，
     * 不能再让书架自己读 ND_STUDY（那时它还不存在）。 */
    window.studyShelfCardHTML = function(){
      try{
        if(!localStorage.getItem("nd_study_activity") && !localStorage.getItem("nd_study_active")
           && !localStorage.getItem("nd_study_courses")) return "";
      }catch(e){ return ""; }
      return '<div class="study-shelf-link-wrap">'
        + '<button type="button" class="study-shelf-link" onclick="openStudy(\'today\')" aria-label="打开同修今天">'
        + '<span class="study-shelf-link-k">同修</span>'
        + '<span class="study-shelf-link-t">看今天做什么 · 接着上次那一问</span>'
        + '<span class="study-shelf-link-go" aria-hidden="true">›</span></button></div>';
    };
  }
  /* 剧本包入口条（与 fspk_entry.importBarHTML 同形，委托由下方桩接管） */
  if(typeof window.fspkImportBarHTML !== "function"){
    window.fspkImportBarHTML = function(){
      return '<div class="fspk-importbar">'
        + '<button type="button" class="btn" data-fspk-import="pick">📥 导入剧本包</button>'
        + '<span class="fspk-importhint">.fusheng.zip 或 .zip；只读解析，确认前不落盘</span>'
        + '<input type="file" id="fspk_file" accept=".fusheng,.fusheng.zip,.zip" style="display:none" data-fspk-import="input">'
        + "</div>";
    };
  }
  /* 原生待导入包钩子：冷启动 onPageFinished / 热启动 intent 都会调；
   * 真 fspk_entry 加载时覆盖本桩并主动探一次暂存，故桩只需拉起整组。 */
  if(typeof window.__onFspkPending !== "function"){
    window.__onFspkPending = function(){
      ensureGroup("fspk").catch(pf6Report);
    };
  }
  /* 备份卡 + 打开入口 */
  if(typeof window.backupUiCardHTML !== "function"){
    window.backupUiCardHTML = function(){
      if(groupReady("backup") && window.RP_BACKUP_UI && window.RP_BACKUP_UI.backupUiCardHTML)
        return window.RP_BACKUP_UI.backupUiCardHTML();
      var line = "尚未备份";
      try{
        var h = JSON.parse(localStorage.getItem("nd_backup_health") || "null");
        if(h && h.lastOkAt) line = "上次成功：" + new Date(h.lastOkAt).toLocaleString();
      }catch(e){}
      return '<div class="setcard" id="bku_setcard"><h3>备份与恢复</h3>'
        + '<div class="kv">把聊天、角色卡、剧本包、设置等本机数据打成一个包，存到 App 私有目录，或导出到你选的文件夹。'
        + '<span id="bku_health_line">' + pf6Esc(line) + "</span></div>"
        + '<div class="btnrow" style="margin-top:8px"><button class="btn ghost" onclick="backupUiOpen()">打开备份与恢复</button></div></div>';
    };
  }
  if(typeof window.backupUiOpen !== "function"){
    window.backupUiOpen = pf6Entry("backup", "backupUiOpen", function(){
      return window.RP_BACKUP_UI && window.RP_BACKUP_UI.backupUiOpen;
    });
  }
  /* 自动备份置脏桩：聊天/存档写入点只调 markDirty；未加载时也必须落 dirty，
   * 否则 idle 预热/下次打开备份时以为无新数据。markCritical 仅自动备份开时拉组。 */
  if(!window.RP_BACKUP_AUTO){
    window.RP_BACKUP_AUTO = {
      __pf6Stub: true,
      markDirty: function(reason){
        try{
          var st = {};
          try{ st = JSON.parse(localStorage.getItem("nd_backup_auto_v1") || "{}") || {}; }catch(e){ st = {}; }
          st.dirty = true; st.dirtyReason = String(reason || ""); st.dirtyAt = Date.now();
          localStorage.setItem("nd_backup_auto_v1", JSON.stringify(st));
        }catch(e){}
      },
      markCritical: function(reason, opts){
        this.markDirty(reason);
        var auto = false;
        try{ auto = (JSON.parse(localStorage.getItem("nd_backup_cfg") || "{}") || {}).auto === true; }catch(e){}
        if(!auto) return Promise.resolve({ ok: false, skipped: "auto-off" });
        return ensureGroup("backup").then(function(){
          var real = window.RP_BACKUP_AUTO;
          if(real && !real.__pf6Stub && typeof real.markCritical === "function")
            return real.markCritical(reason, opts);
          return { ok: false, skipped: "no-module" };
        }).catch(function(e){ return { ok: false, error: String(e && e.message || e) }; });
      }
    };
  }
  /* data-fspk-* 点击委托桩：未加载时拦截（捕获阶段，先于卡片 onclick），
   * 拉起整组后重放点击，真委托（fspk_entry/export/book）接管；已加载直接放行。 */
  if(typeof document !== "undefined" && document && typeof document.addEventListener === "function"
     && !document.__pf6FspkBound){
    document.__pf6FspkBound = true;
    document.addEventListener("click", function(e){
      if(groupReady("fspk")) return;
      var el = e.target, hit = null;
      while(el && el !== document){
        if(el.getAttribute && (el.getAttribute("data-fspk-import") === "pick"
            || el.getAttribute("data-fspk-share") !== null
            || el.getAttribute("data-fspk-del") !== null
            || el.getAttribute("data-fspk-book") !== null)){ hit = el; break; }
        el = el.parentNode;
      }
      if(!hit) return;
      /* 导入书卡片内的按钮交给各自委托口径：按钮本身无 data-fspk-* 时不拦截 */
      if(hit.getAttribute("data-fspk-book") !== null && e.target !== hit
         && e.target.closest && e.target.closest("button,a,input,label")) return;
      if(e.preventDefault) e.preventDefault();
      if(e.stopPropagation) e.stopPropagation();
      ensureGroup("fspk").then(function(){
        if(hit && typeof hit.click === "function") hit.click();
      }).catch(pf6Report);
    }, true);
    document.addEventListener("change", function(e){
      if(groupReady("fspk")) return;
      var el = e.target;
      if(!el || el.id !== "fspk_file") return;
      var file = el.files && el.files[0];
      if(!file) return;
      ensureGroup("fspk").then(function(){
        if(window.FSPK_ENTRY && typeof window.FSPK_ENTRY.importFile === "function")
          return window.FSPK_ENTRY.importFile(file);
      }).catch(pf6Report);
    }, true);
  }
  /* 条件预热（idle，不抢首屏）：有导入包 -> fspk（导入书注入书库/封存钩子）；
   * 自动备份开 -> backup（启动/退后台触发 + 清空前快照钩子）。 */
  function pf6Warm(){
    try{
      var idx = JSON.parse(localStorage.getItem("nd_packs_index") || "null");
      if(Array.isArray(idx) && idx.length) ensureGroup("fspk").catch(function(){});
    }catch(e){}
    try{
      var cfg = JSON.parse(localStorage.getItem("nd_backup_cfg") || "{}") || {};
      if(cfg.auto === true) ensureGroup("backup").catch(function(){});
    }catch(e){}
    try{
      /* 有学习数据才预热同修引擎（首页待办/心跳提醒/群聊登记要用 ND_STUDY） */
      if(localStorage.getItem("nd_study_activity") || localStorage.getItem("nd_study_active")
         || localStorage.getItem("nd_study_courses")){
        ensureGroup("studyui").then(function(){
          try{
            if(typeof NAV !== "undefined" && NAV === "product" && window.scrollY < 80
               && typeof showHomeRoute === "function") showHomeRoute();
          }catch(e){}
        }).catch(function(){});
      }
    }catch(e){}
  }
  if(typeof document !== "undefined" && document && typeof document.addEventListener === "function"){
    var warm = function(){
      if(typeof requestIdleCallback === "function") requestIdleCallback(pf6Warm, { timeout: 4000 });
      else setTimeout(pf6Warm, 2500);
    };
    if(document.readyState === "loading") document.addEventListener("DOMContentLoaded", warm);
    else warm();
  }
}
installPf6Stubs();

window.RP_LAZY = { ensureGroup: ensureGroup, groupReady: groupReady, groups: GROUPS,
                   ensureRun: ensureRun, ensureRuns: ensureRuns, ensureAllRuns: ensureAllRuns,
                   ensureRunFs: ensureRunFs, ensureData: ensureData, dataFiles: DATA };
})();
