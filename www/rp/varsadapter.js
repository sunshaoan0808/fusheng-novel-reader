/* RP_VARSADAPTER — 单F：酒馆 MVU 状态映射、变量变更事件、快照/重放一致性与越界写入拒绝。
 * 复用 RP_VARS 的变量规范化、JSON Patch 与 replay 语义，不复制变量引擎。
 * 命名空间：fusheng.vars/1；同时可作为 RP_SCRIPTAPI.createRuntime 的 varsAdapter。 */
(function(root, factory){
  var api = factory(root);
  if(typeof module !== "undefined" && module.exports) module.exports = api;
  if(root) root.RP_VARSADAPTER = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function(root){
  "use strict";
  var NAMESPACE = "fusheng.vars/1";
  var SCHEMA_VERSION = 1;
  function notImplemented(name){
    return { ok: false, error: { code: "NOT_IMPLEMENTED", message: name + " not implemented" } };
  }
  function createAdapter(){
    return {
      namespace: NAMESPACE, schemaVersion: SCHEMA_VERSION,
      mapMvuState: function(){ return notImplemented("mapMvuState"); },
      mapCardVars: function(){ return notImplemented("mapCardVars"); },
      write: function(){ return notImplemented("write"); },
      applyOps: function(){ return notImplemented("applyOps"); },
      read: function(){ return notImplemented("read"); },
      snapshot: function(){ return notImplemented("snapshot"); },
      restore: function(){ return notImplemented("restore"); },
      replay: function(){ return notImplemented("replay"); },
      applyEvents: function(){ return notImplemented("applyEvents"); },
      verifySnapshotReplay: function(){ return notImplemented("verifySnapshotReplay"); },
      subscribe: function(){ return function(){}; },
      events: function(){ return []; },
      rejections: function(){ return []; }
    };
  }
  return {
    NAMESPACE: NAMESPACE,
    SCHEMA_VERSION: SCHEMA_VERSION,
    createAdapter: createAdapter,
    mapMvuState: function(input, schema){ return createAdapter({}).mapMvuState(input, schema); },
    mapCardVars: function(card){ return createAdapter({}).mapCardVars(card); }
  };
});
