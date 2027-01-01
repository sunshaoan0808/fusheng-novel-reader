/* K13 结局锚点：独立 schema + 硬条件确定性求值器。
 *
 * 本模块只读取调用方传入的 state，不读取 plotrun、不调用 LLM、不接 UI。
 * 锚点条件故意不复用 node.conditions：节点条件是 DAG 入边前置，锚点条件是
 * 收束判据。软条件在此只做可审计的占位统计，语义裁定由后续模块负责。
 */
var RP_ENDING_ANCHOR = (function(){
  "use strict";

  var STATUS = ["candidate", "near", "qualified", "locked", "settled"];
  var STATUS_RANK = {candidate:1, near:2, qualified:3, locked:4, settled:5};
  var DIRECTIONS = ["canon", "relationship", "branch", "open"];
  var UNKNOWN = {known:false};

  function isObject(v){ return v !== null && typeof v === "object" && !Array.isArray(v); }
  function own(o, k){ return isObject(o) && Object.prototype.hasOwnProperty.call(o, k); }
  function arr(v){ return Array.isArray(v) ? v.slice() : []; }
  function clone(v){
    if(v === undefined) return undefined;
    try{ return JSON.parse(JSON.stringify(v)); }catch(e){ return null; }
  }
  function finiteNumber(v, fallback){
    return typeof v === "number" && isFinite(v) ? v : fallback;
  }
  function normalizeStatus(v){ return STATUS.indexOf(v) >= 0 ? v : "candidate"; }
  function normalizeCondition(c){
    if(typeof c === "boolean") return {type:"literal", value:c};
    if(!isObject(c)) return {type:"unknown"};
    var out = clone(c) || {};
    if(!out.type && out.kind) out.type = out.kind;
    if(typeof out.type === "string") out.type = out.type.toLowerCase();
    return out;
  }
  function normalizeConditions(raw){
    var c = isObject(raw) ? raw : {};
    return {
      hardAll: arr(c.hardAll).map(normalizeCondition),
      hardAny: arr(c.hardAny).map(normalizeCondition),
      hardNone: arr(c.hardNone || c.forbidden).map(normalizeCondition),
      soft: arr(c.soft).map(normalizeCondition),
      evidence: clone(arr(c.evidence)),
      forbidden: clone(arr(c.forbidden))
    };
  }
  function normalizeAnchor(raw){
    var a = isObject(raw) ? raw : {};
    var id = a.id == null ? "" : String(a.id);
    if(!id) id = String(a.direction || "open");
    var direction = DIRECTIONS.indexOf(a.direction) >= 0 ? a.direction : "open";
    return {
      id: id,
      title: a.title == null ? "" : String(a.title),
      direction: direction,
      source: a.source == null ? "" : String(a.source),
      priority: finiteNumber(a.priority, 0),
      fallback: !!a.fallback,
      publicHint: a.publicHint == null ? "" : String(a.publicHint),
      settlementTemplate: a.settlementTemplate == null ? "" : String(a.settlementTemplate),
      conditions: normalizeConditions(a.conditions),
      status: normalizeStatus(a.status)
    };
  }

  /* 返回 {known,value}，把缺失路径与 false/0/null 严格区分。 */
  function getPath(state, path){
    if(!isObject(state) || typeof path !== "string" || !path) return UNKNOWN;
    var parts = path.split(".");
    var cur = state;
    for(var i=0;i<parts.length;i++){
      var key = parts[i];
      if((!isObject(cur) && !Array.isArray(cur)) || !Object.prototype.hasOwnProperty.call(cur, key)) return UNKNOWN;
      cur = cur[key];
    }
    return {known:true, value:cur};
  }
  function completed(state){
    if(!isObject(state) || !Array.isArray(state.completedNodeIds)) return UNKNOWN;
    return state.completedNodeIds;
  }
  function equal(a, b){
    if(a === b) return true;
    try{ return JSON.stringify(a) === JSON.stringify(b); }catch(e){ return false; }
  }
  function compare(actual, op, expected){
    switch(String(op || "").toLowerCase()){
      case "eq": case "=": case "==": case "===": return {known:true,value:equal(actual, expected)};
      case "ne": case "!=": case "!==": return {known:true,value:!equal(actual, expected)};
      case ">": case "gt": return {known:true,value:actual > expected};
      case ">=": case "gte": return {known:true,value:actual >= expected};
      case "<": case "lt": return {known:true,value:actual < expected};
      case "<=": case "lte": return {known:true,value:actual <= expected};
      case "in": return {known:true,value:Array.isArray(expected) && expected.some(function(x){ return equal(actual, x); })};
      case "contains": return {known:true,value:Array.isArray(actual) && actual.some(function(x){ return equal(x, expected); })};
      default: return UNKNOWN;
    }
  }
  function conditionState(condition, state){
    var c = normalizeCondition(condition), type = c.type;
    if(type === "literal") return {known:true,value:c.value === true};
    if(type === "node" || type === "node_completed" || type === "completed_node"){
      var nodes = completed(state);
      if(nodes === UNKNOWN) return UNKNOWN;
      var nodeId = c.nodeId != null ? c.nodeId : c.id;
      return {known:true,value:nodeId != null && nodes.some(function(x){ return String(x) === String(nodeId); })};
    }
    if(type === "flag"){
      var fp = c.path || (c.key == null ? "" : "flags." + c.key);
      var fv = getPath(state, fp);
      if(!fv.known) return UNKNOWN;
      return {known:true,value:own(c, "value") ? equal(fv.value, c.value) : fv.value === true};
    }
    if(type === "exists"){
      var ep = getPath(state, c.path || "");
      return ep.known ? {known:true,value:true} : UNKNOWN;
    }
    if(type === "value" || type === "state" || type === "equals"){
      var vp = getPath(state, c.path || "");
      if(!vp.known) return UNKNOWN;
      var op = c.op || (own(c, "equals") ? "eq" : "eq");
      var expected = own(c, "value") ? c.value : c.equals;
      return compare(vp.value, op, expected);
    }
    if(type === "all" || type === "any"){
      var list = arr(c.conditions || c.items), rows = list.map(function(x){ return conditionState(x, state); });
      if(type === "all"){
        if(rows.some(function(x){ return x.known && !x.value; })) return {known:true,value:false};
        if(rows.some(function(x){ return !x.known; })) return UNKNOWN;
        return {known:true,value:true};
      }
      if(rows.some(function(x){ return x.known && x.value; })) return {known:true,value:true};
      if(rows.some(function(x){ return !x.known; })) return UNKNOWN;
      return {known:true,value:false};
    }
    if(type === "not"){
      var inner = conditionState(c.condition, state);
      return inner.known ? {known:true,value:!inner.value} : UNKNOWN;
    }
    return UNKNOWN;
  }
  function evaluateCondition(condition, state){
    var result = conditionState(condition, state);
    return result.known && result.value;
  }
  function listResult(list, state){
    var rows = arr(list).map(function(c){ return conditionState(c, state); });
    var values = rows.map(function(x){ return x.known && x.value; });
    return {values:values, known:rows.map(function(x){ return x.known; }), unknown:rows.filter(function(x){ return !x.known; }).length,
      matched:values.filter(Boolean).length, total:values.length};
  }
  function evaluateAnchor(raw, state){
    var anchor = normalizeAnchor(raw), c = anchor.conditions;
    var all = listResult(c.hardAll, state);
    var any = listResult(c.hardAny, state);
    var none = listResult(c.hardNone, state);
    var soft = listResult(c.soft, state);
    var allPass = all.unknown === 0 && all.matched === all.total;
    var anyPass = any.total === 0 || any.matched > 0;
    var nonePass = none.unknown === 0 && none.matched === 0;
    var hardPass = allPass && anyPass && nonePass;
    var hardTotal = all.total + any.total + none.total;
    var hardMatched = all.matched + any.matched + (none.total - none.matched);
    var progress = hardTotal ? hardMatched / hardTotal : 0;
    var reasons = [];
    if(!allPass) reasons.push({code:all.unknown ? "hard_all_unknown" : "hard_all_failed", indexes:all.values.map(function(v,i){return v ? -1 : i;}).filter(function(i){return i >= 0;})});
    if(!anyPass) reasons.push({code:any.unknown ? "hard_any_unknown" : "hard_any_failed"});
    if(!nonePass) reasons.push({code:none.unknown ? "hard_none_unknown" : "hard_none_hit", indexes:none.values.map(function(v,i){return v ? i : -1;}).filter(function(i){return i >= 0;})});
    var status = hardPass ? "qualified" : ((progress > 0 || soft.matched > 0) ? "near" : "candidate");
    return {
      id: anchor.id,
      hardPass: hardPass,
      qualified: hardPass,
      status: status,
      hard: {all:all, any:any, none:none, matched:hardMatched, total:hardTotal, progress:progress},
      soft: {matched:soft.matched, total:soft.total, ratio:soft.total ? soft.matched / soft.total : 0, values:soft.values},
      reasons: reasons
    };
  }
  function rankAnchors(anchors, state){
    return arr(anchors).map(function(raw){
      var anchor = normalizeAnchor(raw), evaluation = evaluateAnchor(anchor, state);
      anchor.status = evaluation.status;
      anchor.evaluation = evaluation;
      return anchor;
    }).sort(function(a,b){
      var sa = STATUS_RANK[a.status] || 0, sb = STATUS_RANK[b.status] || 0;
      if(sa !== sb) return sb - sa;
      if(a.priority !== b.priority) return b.priority - a.priority;
      var ap = a.evaluation.hard.progress, bp = b.evaluation.hard.progress;
      if(ap !== bp) return bp - ap;
      if(a.evaluation.soft.ratio !== b.evaluation.soft.ratio) return b.evaluation.soft.ratio - a.evaluation.soft.ratio;
      if(a.fallback !== b.fallback) return a.fallback ? 1 : -1;
      return a.id < b.id ? -1 : (a.id > b.id ? 1 : 0);
    });
  }
  function transition(anchor, action){
    var current = normalizeStatus(anchor && anchor.status), a = isObject(action) ? action : {};
    var type = a.type || a.action || "";
    var next = current, requires = false;
    if(current === "settled"){
      next = "settled";
    }else if(type === "qualify" && (current === "candidate" || current === "near")){
      next = "qualified";
    }else if(type === "lock" && current === "qualified"){
      next = "locked";
    }else if(type === "confirm" && (current === "qualified" || current === "locked")){
      if(a.confirmed === true) next = "settled";
      else requires = true;
    }else if(type === "reset"){
      next = "candidate";
    }
    return {status:next, settled:next === "settled", requiresConfirmation:requires};
  }
  function serialize(anchor){ return JSON.stringify(normalizeAnchor(anchor)); }
  function deserialize(text){
    try{ return normalizeAnchor(JSON.parse(String(text))); }catch(e){ return null; }
  }
  function defaultAnchors(){
    return [
      normalizeAnchor({id:"canon_resolution", title:"正史收束", direction:"canon", source:"canon", priority:30}),
      normalizeAnchor({id:"relationship_resolution", title:"核心关系收束", direction:"relationship", source:"foretell", priority:20}),
      normalizeAnchor({id:"branch_breakthrough", title:"改命破局", direction:"branch", source:"branch", priority:10}),
      normalizeAnchor({id:"open_epilogue", title:"开放尾声", direction:"open", source:"open", priority:-100, fallback:true,
        publicHint:"故事保留开放走向，继续推进或在当前状态收束。"})
    ];
  }

  return {
    STATUS: STATUS,
    DIRECTIONS: DIRECTIONS,
    normalizeCondition: normalizeCondition,
    normalizeAnchor: normalizeAnchor,
    evaluateCondition: evaluateCondition,
    evaluateAnchor: evaluateAnchor,
    rankAnchors: rankAnchors,
    transition: transition,
    serialize: serialize,
    deserialize: deserialize,
    defaultAnchors: defaultAnchors
  };
})();
if(typeof window !== "undefined") window.RP_ENDING_ANCHOR = RP_ENDING_ANCHOR;
if(typeof module !== "undefined" && module.exports) module.exports = RP_ENDING_ANCHOR;
