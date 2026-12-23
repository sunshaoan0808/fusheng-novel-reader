/* 酒馆卡统一转换报告与诊断层 (sapiD)。
 * 统一 status/path/source/reason/摘要/导出，并适配 cardformat inputReport、cardimport conversionReport 与 UI。
 * 命名空间: RP_CARDREPORT。 */
const RP_CARDREPORT = (function(){
"use strict";

var VERSION = 2;
var STATUSES = ["converted", "degraded", "stripped", "rejected", "manual"];
var STATUS_LABEL = {
  converted: "已转换", degraded: "降级", stripped: "已剥离",
  rejected: "已拒绝", manual: "待人工"
};
var STATUS_ORDER = ["rejected", "manual", "degraded", "stripped", "converted"];

function _has(obj, k){ return Object.prototype.hasOwnProperty.call(obj, k); }
function _str(v){ return v == null ? "" : String(v); }
function _makeReport(){
  return {
    version: VERSION, status: "converted", summary: "",
    entries: [],
    counts: {converted: 0, degraded: 0, stripped: 0, rejected: 0, manual: 0}
  };
}
function _validStatus(s){ return STATUSES.indexOf(s) >= 0; }
function _pickPath(item, fallback){
  if(!item || typeof item !== "object") return fallback || "input";
  var p = item.path;
  if(p == null || !_str(p)) p = item.field;
  if(p == null || !_str(p)) p = item.source;
  if(p == null || !_str(p)) p = item.target;
  p = _str(p).trim();
  return p || fallback || "input";
}
function _makeEntry(status, item, opts){
  opts = opts || {};
  item = item || {};
  var st = _validStatus(status) ? status : "manual";
  var path = _pickPath(item, opts.fallbackPath);
  var source = _str(item.source || item.from || opts.defaultSource || path).trim() || path;
  var reason = _str(item.reason || item.message || item.detail || "未提供原因").trim() || "未提供原因";
  var e = { status: st, path: path, source: source, reason: reason };
  if(item.rule) e.rule = _str(item.rule);
  if(item.target && item.target !== path && _str(item.target) !== source) e.target = _str(item.target);
  if(item.raw != null && _str(item.raw)) e.raw = _str(item.raw);
  if(typeof item.count === "number" && isFinite(item.count) && item.count > 1) e.count = Math.floor(item.count);
  if(Array.isArray(item.paths) && item.paths.length){
    var ps = [];
    for(var i = 0; i < item.paths.length; i++){
      var p = _str(item.paths[i]).trim();
      if(p && ps.indexOf(p) < 0) ps.push(p);
    }
    if(ps.length) e.paths = ps;
  }
  return e;
}
function _finalize(report){
  var counts = {converted: 0, degraded: 0, stripped: 0, rejected: 0, manual: 0};
  for(var i = 0; i < report.entries.length; i++){
    var st = report.entries[i].status;
    if(_validStatus(st)) counts[st]++;
  }
  report.counts = counts;
  report.status = "converted";
  for(var j = 0; j < STATUS_ORDER.length; j++){
    if(counts[STATUS_ORDER[j]] > 0){ report.status = STATUS_ORDER[j]; break; }
  }
  var total = report.entries.length;
  report.total = total;
  report.summary = _summaryText(report);
  return report;
}
function _summaryText(report){
  var c = report.counts || {};
  return "总状态 " + report.status + "（" + (STATUS_LABEL[report.status] || report.status) + "） · " +
    "共 " + (report.entries ? report.entries.length : 0) + " 项 · " +
    "已转换 " + (c.converted || 0) + " · 降级 " + (c.degraded || 0) +
    " · 剥离 " + (c.stripped || 0) + " · 拒绝 " + (c.rejected || 0) +
    " · 待人工 " + (c.manual || 0);
}

/* 输入路径同时存在点号和数组下标两种方言。统一生成两种写法，避免报告
 * 能看到条目却按另一种路径查不到。 */
function pathVariants(path){
  var q = _str(path).trim();
  if(!q) return [];
  var dot = q.replace(/\[\s*([^\]]+)\s*\]/g, ".$1").replace(/^\./, "");
  var bracket = dot.replace(/\.([0-9]+)(?=\.|$)/g, "[$1]");
  var out = [];
  [q, dot, bracket].forEach(function(v){ if(v && out.indexOf(v) < 0) out.push(v); });
  return out;
}
function _canonPath(path){
  var v = pathVariants(path);
  return v.length > 1 ? v[1] : (v[0] || _str(path).trim());
}
var MACRO_RULES = {
  macro_mapped: 1, macro_action_mapped: 1, unknown_macro: 1, macro_comment: 1
};
function pathPattern(path, rule){
  var q = _str(path).trim();
  if(!q) return "";
  var dot = q.replace(/\[\s*([^\]]+)\s*\]/g, ".$1").replace(/^\./, "");
  var pat = dot.replace(/(^|\.)([0-9]+)(?=\.|$)/g, "[*]");
  if(rule === "worldbook_entry_mapped"){
    pat = pat.replace(/^((?:data\.)?character_book\.entries)\.[^.\[]+$/, "$1[*]");
  }
  if(rule && MACRO_RULES[rule]){
    pat = pat.replace(/\[\*\]$/, "");
  }
  return pat;
}
function _entryPaths(e){
  var out = [];
  if(e && e.path) out.push(e.path);
  if(e && Array.isArray(e.paths)){
    for(var i = 0; i < e.paths.length; i++){
      if(e.paths[i] && out.indexOf(e.paths[i]) < 0) out.push(e.paths[i]);
    }
  }
  return out;
}
function _buildPathIndex(report){
  var idx = {};
  for(var i = 0; i < report.entries.length; i++){
    var e = report.entries[i];
    var plist = _entryPaths(e);
    for(var k = 0; k < plist.length; k++){
      pathVariants(plist[k]).forEach(function(p){
        if(!_has(idx, p)) idx[p] = [];
        if(idx[p].indexOf(e) < 0) idx[p].push(e);
      });
    }
  }
  return idx;
}

function fromFormatReport(r){
  var out = _makeReport();
  if(!r || !Array.isArray(r.entries)) return _finalize(out);
  for(var i = 0; i < r.entries.length; i++){
    var e = r.entries[i];
    if(!e || typeof e !== "object") continue;
    var st = _validStatus(e.status) ? e.status : "manual";
    out.entries.push(_makeEntry(st, e, { defaultSource: "cardformat" }));
  }
  return _finalize(out);
}

function fromConversionReport(r){
  var out = _makeReport();
  if(!r || typeof r !== "object") return _finalize(out);
  function pushList(list, status, defaultSource){
    if(!Array.isArray(list)) return;
    for(var i = 0; i < list.length; i++){
      var item = list[i];
      if(!item || typeof item !== "object") continue;
      if(status === "degraded" && item.resolved === true) continue;
      var e = _makeEntry(status, item, { defaultSource: defaultSource });
      if(status === "stripped" && item.count && e.reason.indexOf(String(item.count)) < 0){
        e.reason += "（" + item.count + " 处）";
      }
      out.entries.push(e);
    }
  }
  pushList(r.converted, "converted", "conversion.converted");
  pushList(r.discarded, "stripped", "conversion.discarded");
  pushList(r.warnings, "degraded", "conversion.warnings");
  pushList(r.templateStrips, "stripped", "conversion.templateStrips");
  pushList(r.missing, "degraded", "conversion.missing");
  return _finalize(out);
}

function _baseReason(reason){
  return _str(reason).replace(/（(?:共\s*\d+\s*[项条处]|\d+\s*条路径，共\s*\d+\s*处)）$/, "").trim();
}
/* 合并跨层与跨数组下标的同类重复诊断：保持首见顺序、绝不丢 manual/rejected/degraded 项，
 * 并在 paths 中保留全部原始路径以保证 findByPath/getPathIndex 仍可按任意单条路径下钻。 */
function _aggregateEntries(entries){
  var groups = [], byKey = {};
  for(var i = 0; i < entries.length; i++){
    var e = entries[i];
    var base = _baseReason(e.reason);
    var pat = pathPattern(e.path, e.rule);
    var key = e.status + "\u0000" + (e.rule || "") + "\u0000" + (e.raw || "") + "\u0000" + base + "\u0000" + pat;
    if(!_has(byKey, key)){
      var g = { key: key, base: base, pat: pat, members: [] };
      byKey[key] = g;
      groups.push(g);
    }
    byKey[key].members.push(e);
  }
  var out = [];
  for(var j = 0; j < groups.length; j++){
    var grp = groups[j];
    if(grp.members.length === 1){
      out.push(grp.members[0]);
      continue;
    }
    var first = grp.members[0];
    var uniqPaths = [], canonSeen = {};
    var totalHits = 0;
    for(var m = 0; m < grp.members.length; m++){
      var item = grp.members[m];
      var itemCount = (typeof item.count === "number" && item.count > 1) ? item.count : 1;
      if(Array.isArray(item.paths) && item.paths.length > 1){
        var newSub = 0;
        for(var s = 0; s < item.paths.length; s++){
          var sp = item.paths[s], sc = _canonPath(sp);
          if(!_has(canonSeen, sc)){ canonSeen[sc] = 1; uniqPaths.push(sp); newSub++; }
        }
        if(newSub > 0) totalHits += itemCount;
      } else {
        var cp = _canonPath(item.path);
        if(!_has(canonSeen, cp)){
          canonSeen[cp] = itemCount;
          uniqPaths.push(item.path);
          totalHits += itemCount;
        } else if(itemCount > canonSeen[cp]){
          totalHits += (itemCount - canonSeen[cp]);
          canonSeen[cp] = itemCount;
        }
      }
    }
    var mergedSource = (uniqPaths.length > 1 && _canonPath(first.source) === _canonPath(first.path))
      ? grp.pat : first.source;
    var merged = {
      status: first.status,
      path: uniqPaths.length > 1 ? grp.pat : uniqPaths[0],
      source: mergedSource,
      reason: grp.base
    };
    if(first.rule) merged.rule = first.rule;
    if(first.raw) merged.raw = first.raw;
    if(uniqPaths.length > 1){
      merged.paths = uniqPaths;
      merged.count = totalHits;
      merged.reason = totalHits > uniqPaths.length
        ? (grp.base + "（" + uniqPaths.length + " 条路径，共 " + totalHits + " 处）")
        : (grp.base + "（共 " + uniqPaths.length + " 项）");
    } else if(totalHits > 1){
      merged.count = totalHits;
      merged.reason = grp.base + "（共 " + totalHits + " 处）";
    }
    out.push(merged);
  }
  return out;
}

function _combine(reports){
  var out = _makeReport();
  var raw = [];
  for(var i = 0; i < reports.length; i++){
    var r = reports[i];
    if(!r || !Array.isArray(r.entries)) continue;
    for(var j = 0; j < r.entries.length; j++){
      var e = r.entries[j];
      if(!e || typeof e !== "object") continue;
      raw.push(_makeEntry(_validStatus(e.status) ? e.status : "manual", e, { defaultSource: "cardreport" }));
    }
  }
  out.entries = _aggregateEntries(raw);
  return _finalize(out);
}

function normalizeReport(input){
  if(!input || typeof input !== "object") return _finalize(_makeReport());
  /* parseCardInput(...) 的返回对象 */
  if(input.report && typeof input.report === "object"){
    if(input.report.entries) return fromFormatReport(input.report);
    if(input.report.converted || input.report.discarded) return fromConversionReport(input.report);
  }
  /* 统一 v2 报告 */
  if(Array.isArray(input.entries) && (_has(input, "counts") || input.version === VERSION)){
    return fromFormatReport(input);
  }
  /* cardimport conversionReport v1 */
  if(input.version === 1 && (Array.isArray(input.converted) || Array.isArray(input.discarded) ||
     Array.isArray(input.templateStrips) || Array.isArray(input.missing))) {
    return fromConversionReport(input);
  }
  /* 卡片对象或其包装 {card} */
  if(input.card && typeof input.card === "object") return buildCardReport(input.card);
  if(input.conversionReport || input.inputReport || input.__cardformatReport || input.unifiedReport){
    return buildCardReport(input);
  }
  return _finalize(_makeReport());
}

function buildCardReport(card, opts){
  if(!card || typeof card !== "object") return _finalize(_makeReport());
  var reports = [];
  var input = card.inputReport || card.__cardformatReport || card.formatReport || null;
  if(input) reports.push(fromFormatReport(input));
  var conv = card.conversionReport || null;
  if(conv) reports.push(fromConversionReport(conv));
  /* cardconvert 的内容报告也是统一 v2 entries 形状，必须并入总报告；否则
   * 世界书未知扩展等 manual 项只显示在内容报告里，UI 的统一报告会静默漏报。 */
  var content = card.contentReport || null;
  if(content && Array.isArray(content.entries)) reports.push(fromFormatReport(content));
  if(!reports.length && card.unifiedReport) reports.push(fromFormatReport(card.unifiedReport));
  if(!reports.length && Array.isArray(card.entries)) return fromFormatReport(card);
  var merged = _combine(reports);
  merged.pathIndex = _buildPathIndex(merged);
  return merged;
}

function summarize(input){
  var rep = normalizeReport(input);
  var pathSet = {}, pathCount = 0;
  for(var i = 0; i < rep.entries.length; i++){
    var p = rep.entries[i].path;
    if(!_has(pathSet, p)){ pathSet[p] = 1; pathCount++; }
  }
  var text = _summaryText(rep);
  return {
    version: VERSION,
    status: rep.status,
    statusLabel: STATUS_LABEL[rep.status] || rep.status,
    total: rep.entries.length,
    pathCount: pathCount,
    counts: rep.counts,
    summary: text,
    text: text
  };
}

function findByPath(input, path){
  var rep = normalizeReport(input);
  var variants = pathVariants(path);
  var exact = [], prefix = [];
  for(var i = 0; i < rep.entries.length; i++){
    var e = rep.entries[i], plist = _entryPaths(e);
    var ep = [];
    for(var k = 0; k < plist.length; k++){
      var pv = pathVariants(plist[k]);
      for(var v = 0; v < pv.length; v++){ if(ep.indexOf(pv[v]) < 0) ep.push(pv[v]); }
    }
    var isExact = ep.some(function(p){ return variants.indexOf(p) >= 0; });
    if(isExact){ exact.push(e); continue; }
    var isPrefix = ep.some(function(p){
      return variants.some(function(q){ return q && p.indexOf(q + ".") === 0; });
    });
    if(isPrefix) prefix.push(e);
  }
  return exact.length ? exact : prefix;
}

function getPathIndex(input){
  var rep = normalizeReport(input);
  return _buildPathIndex(rep);
}

function _mdCell(v){
  return _str(v).replace(/\r?\n/g, " ").replace(/\|/g, "\\|");
}
function _toText(rep){
  var lines = ["转换报告 v" + VERSION, "状态：" + rep.status + "（" + (STATUS_LABEL[rep.status] || rep.status) + "）"];
  lines.push("统计：已转换 " + rep.counts.converted + "，降级 " + rep.counts.degraded +
    "，剥离 " + rep.counts.stripped + "，拒绝 " + rep.counts.rejected +
    "，待人工 " + rep.counts.manual);
  lines.push("摘要：" + rep.summary);
  if(rep.entries.length){
    lines.push("明细：");
    for(var i = 0; i < rep.entries.length; i++){
      var e = rep.entries[i];
      lines.push("- [" + e.status + "] " + e.path + " (" + e.source + "): " + e.reason +
        (e.raw ? " [" + e.raw + "]" : "") + (e.rule ? " <" + e.rule + ">" : ""));
    }
  }
  return lines.join("\n");
}
function _toMarkdown(rep){
  var lines = ["# 转换报告 v" + VERSION, "",
    "- 状态：" + rep.status + "（" + (STATUS_LABEL[rep.status] || rep.status) + "）",
    "- 统计：已转换 " + rep.counts.converted + " / 降级 " + rep.counts.degraded +
      " / 剥离 " + rep.counts.stripped + " / 拒绝 " + rep.counts.rejected +
      " / 待人工 " + rep.counts.manual,
    "- 摘要：" + rep.summary, "",
    "| 状态 | 输入路径 | 来源 | 原因 |",
    "|---|---|---|---|"];
  for(var i = 0; i < rep.entries.length; i++){
    var e = rep.entries[i];
    lines.push("| " + _mdCell(e.status) + " | " + _mdCell(e.path) + " | " +
      _mdCell(e.source) + " | " + _mdCell(e.reason) +
      (e.raw ? " [" + _mdCell(e.raw) + "]" : "") + (e.rule ? " <" + _mdCell(e.rule) + ">" : "") + " |");
  }
  return lines.join("\n");
}
function exportReport(input, opts){
  opts = opts || {};
  var rep = normalizeReport(input);
  var fmt = _str(opts.format || "json").toLowerCase();
  if(fmt === "text" || fmt === "txt") return _toText(rep);
  if(fmt === "markdown" || fmt === "md") return _toMarkdown(rep);
  var plain = {
    version: VERSION,
    status: rep.status,
    counts: rep.counts,
    total: rep.entries.length,
    summary: rep.summary,
    entries: rep.entries.map(function(e){
      var o = { status: e.status, path: e.path, source: e.source, reason: e.reason };
      if(e.rule) o.rule = e.rule;
      if(e.target) o.target = e.target;
      if(e.raw) o.raw = e.raw;
      if(e.count > 1) o.count = e.count;
      if(Array.isArray(e.paths) && e.paths.length > 1) o.paths = e.paths.slice();
      return o;
    })
  };
  return JSON.stringify(plain, null, 2);
}
function reportText(input){ return exportReport(input, { format: "text" }); }

return {
  VERSION: VERSION,
  STATUSES: STATUSES,
  STATUS_LABEL: STATUS_LABEL,
  normalizeReport: normalizeReport,
  fromFormatReport: fromFormatReport,
  fromConversionReport: fromConversionReport,
  buildCardReport: buildCardReport,
  summarize: summarize,
  pathVariants: pathVariants,
  pathPattern: pathPattern,
  findByPath: findByPath,
  getPathIndex: getPathIndex,
  exportReport: exportReport,
  formatReport: exportReport,
  reportText: reportText
};
})();
if(typeof globalThis !== "undefined") globalThis.RP_CARDREPORT = RP_CARDREPORT;
