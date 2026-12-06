/* RP_SCHEME — NPC 目标线运行时（2026-12-02 剧情一致性四期）。
 * 数据由管线离线生成（novel_distill/schemes.py -> runs/<run>/schemes.json
 * -> www/data/schemes_<run>.js）：每人 goal + drives + 分幕 milestones。
 * 防剧透与分幕开场同法：里程碑按幕序号门控，没走到那一幕不进提示词。
 * 用途两处：
 *  走原著线：导演素材注入当前演员的图谋线（目标/驱动/当前图谋），
 *    到达里程碑幕时一次性给一个「图谋推进」小片段指令（beat）；
 *  单聊：只注入 goal + drives（深层动机，无幕门控概念）。 */
var RP_SCHEME = (function () {
  "use strict";

  var cache = {};

  function ensure(runId) {
    if (!runId || runId === "imported") return Promise.resolve(null);
    var gk = "__SCHEMES_" + runId;
    if (window[gk]) { cache[runId] = window[gk]; return Promise.resolve(window[gk]); }
    if (runId in cache) return Promise.resolve(cache[runId]);
    return new Promise(function (res) {
      var s = document.createElement("script");
      s.src = "data/schemes_" + encodeURIComponent(runId) + ".js";
      s.onload = function () { cache[runId] = window[gk] || null; res(cache[runId]); };
      s.onerror = function () { cache[runId] = null; res(null); };
      document.head.appendChild(s);
    });
  }

  function data(runId) {
    if (!runId) return null;
    return cache[runId] || window["__SCHEMES_" + runId] || null;
  }

  /* forActor(runId, name, stageIdx)：stageIdx 为数字时按幕门控里程碑；
   * 传 null（单聊）只给 goal/drives。current = 已解锁的最近一条里程碑。 */
  function forActor(runId, name, stageIdx) {
    var d = data(runId);
    if (!d || !d[name]) return null;
    var sc = d[name];
    var out = { goal: sc.goal || "", drives: sc.drives || [], milestones: [], current: null };
    if (typeof stageIdx === "number") {
      out.milestones = (sc.milestones || []).filter(function (m) { return m.stage <= stageIdx; });
      out.current = out.milestones.length ? out.milestones[out.milestones.length - 1] : null;
    }
    return out;
  }

  function linesFor(runId, names, stageIdx, max) {
    max = max || 2;
    var out = [];
    (names || []).forEach(function (nm) {
      if (out.length >= max) return;
      var sc = forActor(runId, nm, stageIdx);
      if (!sc || !sc.goal) return;
      var line = nm + "：目标——" + sc.goal;
      if (sc.drives && sc.drives.length) line += "；驱动：" + sc.drives.join("、");
      if (sc.current) line += "；当前图谋：" + sc.current.text;
      out.push(line);
    });
    return out;
  }

  /* 图谋推进 beat：到达里程碑幕且本存档没触发过 -> 一次性指令。
   * 触发记录自带存储（nd_scheme_beats_v1），不依赖 plotrun 存档路径。 */
  var BKEY = "nd_scheme_beats_v1";
  function bLoad() { try { var v = JSON.parse(localStorage.getItem(BKEY) || "{}"); return (v && typeof v === "object") ? v : {}; } catch (e) { return {}; } }
  function bSave(o) { try { localStorage.setItem(BKEY, JSON.stringify(o)); } catch (e) { console.warn('[fusheng]', e && e.message || e); } }
  function beatFor(plotKey, runId, stageIdx, names) {
    var d = data(runId);
    if (!d || typeof stageIdx !== "number") return "";
    var all = bLoad();
    var box = all[plotKey] || (all[plotKey] = {});
    var hit = null;
    (names || []).forEach(function (nm) {
      if (hit) return;
      var sc = d[nm];
      if (!sc) return;
      (sc.milestones || []).forEach(function (m) {
        if (!hit && m.stage === stageIdx && !box[nm + "@" + m.stage]) hit = { name: nm, m: m };
      });
    });
    if (!hit) return "";
    box[hit.name + "@" + hit.m.stage] = 1;
    bSave(all);
    return "【图谋推进】本幕是" + hit.name + "图谋线的一个节点：他正在为自己的目标行动——"
      + hit.m.text + "。在不抢蓝图主线的前提下，给他一个为自己目标使劲的小片段"
      + "（一个小动作、一句别有用意的话、一次暗中安排），让玩家感到这个人有自己的生活与算盘。";
  }

  return { ensure: ensure, data: data, forActor: forActor, linesFor: linesFor, beatFor: beatFor };
})();

if (typeof module !== "undefined" && module.exports) { module.exports = RP_SCHEME; }
