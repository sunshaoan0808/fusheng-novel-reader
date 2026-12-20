/* 酒馆卡统一转换报告与诊断层 (sapiD)。
 * 统一 status/path/source/reason/摘要/导出，并适配 cardformat inputReport、cardimport conversionReport 与 UI。
 * 命名空间: RP_CARDREPORT。 */
const RP_CARDREPORT = (function(){
"use strict";
var VERSION = 2;
function notImplemented(name){ throw new Error("notImplemented: " + name); }
return {
  VERSION: VERSION,
  normalizeReport: function(){ return notImplemented("normalizeReport"); },
  buildCardReport: function(){ return notImplemented("buildCardReport"); },
  summarize: function(){ return notImplemented("summarize"); },
  exportReport: function(){ return notImplemented("exportReport"); },
  findByPath: function(){ return notImplemented("findByPath"); },
  getPathIndex: function(){ return notImplemented("getPathIndex"); },
  fromConversionReport: function(){ return notImplemented("fromConversionReport"); }
};
})();
if(typeof globalThis !== "undefined") globalThis.RP_CARDREPORT = RP_CARDREPORT;
