/* RP_IMPORTFLOW — 单G：酒馆卡导入全链路集成。
 * 把 A–F 串成一条可验收的流水线：
 *   规范化(RP_CARDFORMAT) → 内容转换(RP_CARDCONVERT) → 清洗(normalizeTavern 内的安全清洗)
 *   → 统一报告(RP_CARDREPORT) → 脚本授权(RP_SCRIPTAPI) → vars/replay(RP_VARSADAPTER)
 * 只做编排与接线，不改各层语义；任何一层缺失都降级为空结果并在报告中留痕，不抛错。
 * 命名空间: RP_IMPORTFLOW。 */
const RP_IMPORTFLOW = (function(){
"use strict";

var VERSION = 1;
/* 宿主可执行脚本的沙盒栈：Node 测试宿主有 require("vm")；Android WebView 没有，
 * 此时 RP_SCRIPTAPI.run 会 fail-closed 返回 ISOLATION_UNAVAILABLE，本层如实透传。 */
var HAS_VM = false;
try{ if(typeof require === "function"){ require("vm"); HAS_VM = true; } }catch(e){ HAS_VM = false; }

function root(){ return typeof globalThis !== "undefined" ? globalThis : this; }
function pick(ns){
  try{ var r = root(); return r && r[ns] ? r[ns] : null; }catch(e){ return null; }
}
function isObj(v){ return !!v && typeof v === "object" && !Array.isArray(v); }
function str(v){ return v == null ? "" : String(v); }
function clone(v){
  if(v === undefined) return undefined;
  try{ return JSON.parse(JSON.stringify(v)); }catch(e){ return v; }
}

return {
  VERSION: VERSION,
  HAS_VM: HAS_VM,
};
})();
if(typeof globalThis !== "undefined") globalThis.RP_IMPORTFLOW = RP_IMPORTFLOW;
