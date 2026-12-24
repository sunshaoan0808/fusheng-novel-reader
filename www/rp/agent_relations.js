/* 关系动态更新+锁定 (2026-10-07): 借鉴 Marinara-Engine Relationship Tracker。
 * 蒸馏时的关系是静态的；聊天中关系会演变。
 * - 后台从对话检测关系变化，更新动态关系层
 * - 用户可锁定某条关系，锁了 AI 就不再动它
 * - 动态层优先于蒸馏静态层
 * 存储：localStorage["nd_rel_dyn_<runId>[_<卡id>]"] = [{a, b, summary, type, locked, updated}]
 */
var AGENT_RELATIONS = (function(){
"use strict";

/* 键维度 = 世界(runId) + 当前聊天角色卡身份:
   - imported 全部共用 runId，继续由 RP_SCOPE 挂卡 id 隔离，并兼容旧共享池 nd_rel_dyn_imported；
   - 蒸馏/自定义 run 同一本书里不同角色聊天各存一份，键追加角色名段，避免甲的关系锁串进丙；
   - 读新键时回退旧 run 共享键（存量数据不丢），新键一旦存在即为权威。 */
function keyOf(runId, cardName){
  var base = RP_SCOPE.key("nd_rel_dyn_", runId, cardName);
  if(runId === "imported") return base;
  if(cardName == null || String(cardName) === "") return base;
  return base + "__char__" + encodeURIComponent(String(cardName));
}
function legacyKeyOf(runId, cardName){
  if(runId === "imported") return RP_SCOPE.legacyKey("nd_rel_dyn_", runId);
  return RP_SCOPE.key("nd_rel_dyn_", runId, cardName);
}

function getDyn(runId, cardName){
  return RP_SCOPE.read(keyOf(runId, cardName), legacyKeyOf(runId, cardName));
}
function setDyn(runId, cardName, arr){
  try{ RP_SCOPE.write(keyOf(runId, cardName), arr); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
}

/* 合并：动态层覆盖静态层 */
function merged(runId, staticRels, cardName, history){
  var dyn = getDyn(runId, cardName);
  if(typeof RP_MEM !== "undefined" && RP_MEM.sourceStatus){
    var evidence = RP_MEM.sourceHistory(runId, cardName, history);
    dyn = dyn.filter(function(d){ return RP_MEM.sourceStatus(d, evidence) !== "invalid"; });
  }
  if(!dyn.length) return staticRels || [];
  var map = {};
  (staticRels || []).forEach(function(r){
    var k = relKey(r.source_character, r.target_character);
    map[k] = r;
  });
  dyn.forEach(function(d){
    var k = relKey(d.a, d.b);
    map[k] = {
      source_character: d.a,
      target_character: d.b,
      relationship_summary: d.summary,
      type: d.type || "",
      _dynamic: true,
      _locked: !!d.locked
    };
  });
  return Object.keys(map).map(function(k){ return map[k]; });
}

function relKey(a, b){
  return [a, b].sort().join("|");
}

/* 后台检测关系变化 (每 6 轮跑一次) */
async function detectChanges(runId, name, history, callChat, cfg){
  try{
    if(localStorage.getItem("nd_reldyn_off") === "1") return {updated: 0};
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  var countKey = "nd_reldyn_count_" + keyOf(runId, name);
  var count = 0;
  try{ count = parseInt(localStorage.getItem(countKey) || "0"); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  count++;
  try{ localStorage.setItem(countKey, String(count)); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  if(count % 6 !== 0) return {updated: 0};

  var dyn = getDyn(runId, name);
  var lockedPairs = dyn.filter(function(d){ return d.locked; })
    .map(function(d){ return d.a + "-" + d.b; }).join("、");

  var recent = history.slice(-10).map(function(m){
    return (m.mid || m.id ? "[msgId=" + (m.mid || m.id) + "] " : "") + (m.role === "user" ? "用户" : name) + ": " + (m.content || "").slice(0, 400);
  }).join("\n");

  try{
    var r = await callChat(cfg, [
      {role: "system", content:
        "你是关系观察员。从对话中判断人物关系是否有实质变化。\n" +
        "只报告：关系亲密度显著变化、新建立的关系、关系破裂。\n" +
        "不要报告：一次性情绪、已有关系中无变化的。\n" +
        (lockedPairs ? "以下关系已锁定，不要动：" + lockedPairs + "\n" : "") +
        "每条可带 sourceMsgId，使用对话中的消息 id 作为出处。\n" +
        "返回 JSON 数组，最多2条: [{\"a\":\"人物A\",\"b\":\"人物B\",\"summary\":\"关系描述\",\"type\":\"positive/neutral/negative/complicated\"}]\n" +
        "无变化返回 []。只返回 JSON。"},
      {role: "user", content: recent}
    ], 0.3);
    var m = r.match(/\[[\s\S]*\]/);
    if(!m) return {updated: 0};
    var changes = JSON.parse(m[0]);
    if(!Array.isArray(changes) || !changes.length) return {updated: 0};

    var updated = 0;
    changes.slice(0, 2).forEach(function(c){
      if(!c.a || !c.b || !c.summary) return;
      var k = relKey(c.a, c.b);
      // 锁定的跳过并留痕
      var existing = dyn.find(function(d){ return relKey(d.a, d.b) === k; });
      if(existing && existing.locked){
        if(typeof RP_ADJUDICATE !== "undefined" && RP_ADJUDICATE && typeof RP_ADJUDICATE.recordAudit === "function"){
          RP_ADJUDICATE.recordAudit({
            scope: keyOf(runId, name), channel: "relations", path: "关系." + c.a + "-" + c.b,
            access: "read", decision: "rejected", reason: "permission-readonly",
            detail: "关系已锁定，拒绝模型改写", current: existing.summary, proposed: c.summary, finalValue: existing.summary, evidence: ""
          });
        }
        return;
      }
      var src = typeof RP_MEM !== "undefined" && RP_MEM.sourceRefForEntry
        ? RP_MEM.sourceRefForEntry(c, {sources: history.slice(-10)}, {
          from: history.slice(-10)[0] && (history.slice(-10)[0].mid || history.slice(-10)[0].id),
          to: history.length && (history[history.length - 1].mid || history[history.length - 1].id)
        }) : null;
      if(existing){
        existing.src = src || undefined;
        existing.summary = c.summary;
        existing.type = c.type || existing.type;
        existing.updated = Date.now();
      }else{
        dyn.push({a: c.a, b: c.b, summary: c.summary,
          type: c.type || "neutral", locked: false, updated: Date.now(), src: src || undefined});
      }
      updated++;
    });
    if(updated) setDyn(runId, name, dyn);
    return {updated: updated};
  }catch(e){ return {updated: 0}; }
}
/* 用户锁定/解锁 */
function setLock(runId, a, b, locked, cardName){
  var dyn = getDyn(runId, cardName);
  var k = relKey(a, b);
  var ex = dyn.find(function(d){ return relKey(d.a, d.b) === k; });
  if(ex){ ex.locked = !!locked; }
  else if(locked){
    dyn.push({a: a, b: b, summary: "", type: "neutral", locked: true, updated: Date.now()});
  }
  setDyn(runId, cardName, dyn);
}
function isLocked(runId, a, b, cardName){
  var dyn = getDyn(runId, cardName);
  var k = relKey(a, b);
  var ex = dyn.find(function(d){ return relKey(d.a, d.b) === k; });
  return !!(ex && ex.locked);
}

function setEnabled(on){
  try{
    if(on) localStorage.removeItem("nd_reldyn_off");
    else localStorage.setItem("nd_reldyn_off", "1");
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
}

/* 受限关系变更提议入口：校验锁定(read) + 证据 + 数值幅度/范围(restricted-write)并留痕 */
function proposeChange(runId, cardName, proposal, opts){
  proposal = proposal || {};
  opts = opts || {};
  var a = String(proposal.a || "").trim(), b = String(proposal.b || "").trim();
  var summary = String(proposal.summary || "").trim();
  var scope = String(opts.scope || keyOf(runId, cardName));
  var path = "关系." + (a || "?") + "-" + (b || "?");
  var adj = (typeof RP_ADJUDICATE !== "undefined" && RP_ADJUDICATE) ? RP_ADJUDICATE : null;
  var evidence = String(proposal.evidence || opts.evidence || "").trim();
  function reject(reason, detail, access, curVal, propVal){
    var rec = (adj && typeof adj.recordAudit === "function") ? adj.recordAudit({
      scope: scope, channel: "relations", path: path, access: access || "restricted-write",
      decision: "rejected", reason: reason, detail: detail || reason,
      current: curVal, proposed: propVal, finalValue: curVal, evidence: evidence
    }) : null;
    return { ok: false, reason: reason, detail: detail || reason, auditEntry: rec };
  }
  if(!a || !b || !summary) return reject("invalid-proposal", "缺少关系双方或摘要", "restricted-write", null, proposal);
  var dyn = getDyn(runId, cardName);
  var k = relKey(a, b);
  var existing = dyn.find(function(d){ return relKey(d.a, d.b) === k; });
  if(existing && existing.locked){
    return reject("permission-readonly", "该关系已被用户锁定（只读）", "read", existing.summary, summary);
  }
  if(adj && typeof adj.verifyEvidence === "function"){
    var evRes = adj.verifyEvidence(evidence, opts.transcript);
    if(!evRes.ok){
      return reject(evRes.reason, evRes.reason === "missing-evidence" ? "关系变更缺少本轮对话证据" : "关系变更证据未出现在本轮原文中",
        "restricted-write", existing ? existing.summary : "", summary);
    }
  } else if(evidence.replace(/\s+/g, "").length < 2){
    return reject("missing-evidence", "关系变更缺少本轮对话证据", "restricted-write", existing ? existing.summary : "", summary);
  }
  var acceptedScore = null;
  if((proposal.delta != null || proposal.value != null) && adj && typeof adj.validateFieldWrite === "function"){
    var numPath = path + ".关系值";
    var vr = adj.validateFieldWrite({
      path: numPath,
      op: proposal.delta != null ? "delta" : "replace",
      value: proposal.delta != null ? proposal.delta : proposal.value,
      delta: proposal.delta,
      current: proposal.current != null ? proposal.current : (existing && typeof existing.score === "number" ? existing.score : 0),
      evidence: evidence, channel: "relations"
    }, { policies: opts.policies, transcript: opts.transcript, scope: scope });
    if(!vr.ok) return { ok: false, reason: vr.reason, detail: vr.detail, auditEntry: vr.auditEntry };
    acceptedScore = vr.acceptedValue;
  }
  if(existing){
    existing.summary = summary;
    existing.type = proposal.type || existing.type;
    existing.evidence = evidence;
    if(acceptedScore !== null) existing.score = acceptedScore;
    existing.updated = Date.now();
  }else{
    var item = { a: a, b: b, summary: summary, type: proposal.type || "neutral", locked: false, updated: Date.now(), evidence: evidence };
    if(acceptedScore !== null) item.score = acceptedScore;
    dyn.push(item);
  }
  setDyn(runId, cardName, dyn);
  return { ok: true, reason: "accepted", score: acceptedScore };
}

return {
  getDyn: getDyn,
  setDyn: setDyn, /* P1-9: 回溯时恢复动态关系快照 */
  merged: merged,
  detectChanges: detectChanges,
  proposeChange: proposeChange,
  setLock: setLock,
  isLocked: isLocked,
  setEnabled: setEnabled
};
})();
