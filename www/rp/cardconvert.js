/* 酒馆卡内容转换层 (sapiB)。
 * 将世界书、提示槽位、多开场、宏和 QuickReply 变成浮生可消费的静态数据。
 * 只做识别、规范化和报告，不执行卡片脚本。
 * 命名空间: RP_CARDCONVERT。 */
const RP_CARDCONVERT = (function(){
"use strict";

var VERSION = 1;
var STATUSES = ["converted", "degraded", "stripped", "rejected", "manual"];
var STATUS_ORDER = ["rejected", "manual", "degraded", "stripped", "converted"];

function makeReport(){
  return {version: VERSION, status: "converted", entries: [],
    counts: {converted: 0, degraded: 0, stripped: 0, rejected: 0, manual: 0}};
}
function addEntry(report, status, path, source, reason, rule, output){
  if(!report || STATUSES.indexOf(status) < 0) return;
  var e = {status: status, path: String(path == null ? "" : path),
    source: String(source == null ? "" : source), reason: String(reason == null ? "" : reason)};
  if(rule) e.rule = String(rule);
  if(output !== undefined) e.output = output;
  report.entries.push(e);
}
function finalizeReport(report){
  var counts = {converted: 0, degraded: 0, stripped: 0, rejected: 0, manual: 0};
  for(var i = 0; i < report.entries.length; i++){
    var st = report.entries[i].status;
    if(counts[st] != null) counts[st]++;
  }
  report.counts = counts;
  report.status = "converted";
  for(var j = 0; j < STATUS_ORDER.length; j++){
    if(counts[STATUS_ORDER[j]]){ report.status = STATUS_ORDER[j]; break; }
  }
  return report;
}
function emptyResult(){
  return {worldbook: [], promptSlots: [], openings: [], macros: [], quickReplies: [], report: finalizeReport(makeReport())};
}

/* B skeleton: concrete converters are added in separate steps. */
function convertWorldbook(input){ return {items: [], report: finalizeReport(makeReport()), value: input || []}; }
function convertPromptSlots(input){ return {items: [], report: finalizeReport(makeReport()), value: input || {}}; }
function convertOpenings(input){ return {items: [], report: finalizeReport(makeReport()), value: input || {}}; }
function convertMacros(input){ return {items: [], report: finalizeReport(makeReport()), value: input == null ? "" : String(input)}; }
function convertQuickReplies(input){ return {items: [], report: finalizeReport(makeReport()), value: input || []}; }
function convert(card){
  var out = emptyResult();
  out.input = card || {};
  return out;
}

return {
  VERSION: VERSION,
  STATUSES: STATUSES.slice(),
  makeReport: makeReport,
  addEntry: addEntry,
  finalizeReport: finalizeReport,
  convertWorldbook: convertWorldbook,
  convertPromptSlots: convertPromptSlots,
  convertOpenings: convertOpenings,
  convertMacros: convertMacros,
  convertQuickReplies: convertQuickReplies,
  convert: convert
};
})();
if(typeof globalThis !== "undefined") globalThis.RP_CARDCONVERT = RP_CARDCONVERT;
