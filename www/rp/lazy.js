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

window.RP_LAZY = { ensureGroup: ensureGroup, groupReady: groupReady, groups: GROUPS,
                   ensureRun: ensureRun, ensureRuns: ensureRuns, ensureAllRuns: ensureAllRuns,
                   ensureRunFs: ensureRunFs, ensureData: ensureData, dataFiles: DATA };
})();
