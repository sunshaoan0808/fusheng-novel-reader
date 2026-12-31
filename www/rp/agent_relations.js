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
  return RP_SCOPE.readStrict(keyOf(runId, cardName), legacyKeyOf(runId, cardName));
}
function setDyn(runId, cardName, arr){
  try{ return RP_SCOPE.write(keyOf(runId, cardName), arr) !== false; }catch(e){ console.warn('[fusheng]', e && e.message || e); return false; }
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
    /* A lock-only row is metadata, not a replacement relationship. */
    if(d.lockOnly || (d.summary === "" && !d.evidence && !d.eventId && !d.history)){
      if(map[k]) map[k] = Object.assign({}, map[k], {_locked: !!d.locked});
      return;
    }
    map[k] = {
      source_character: d.a,
      target_character: d.b,
      relationship_summary: d.summary,
      type: d.type || "",
      score: d.score,
      closeness: d.closeness != null ? d.closeness : d.score,
      trust: d.trust,
      tension: d.tension,
      unresolved: d.unresolved || d.unfinished || "",
      goal: d.goal || d.nextGoal || null,
      relation_base: d.relation_base,
      mood: d.mood,
      guard: d.guard,
      resentment: d.resentment,
      stage: d.stage,
      boundaries: d.boundaries,
      upgrade_evidence: d.upgrade_evidence,
      stage_exception: d.stage_exception,
      knowledge: d.knowledge,
      evidence: d.evidence || "",
      eventId: d.eventId || d.sourceEventId || "",
      _dynamic: true,
      _locked: !!d.locked
    };
  });
  return Object.keys(map).map(function(k){ return map[k]; });
}

function relKey(a, b){
  /* 有向 pairwise：甲对乙与乙对甲是两条独立账目。 */
  return String(a == null ? "" : a) + "\u0000" + String(b == null ? "" : b);
}
function goalTextFor(rel){
  var type = String(rel && rel.type || "").toLowerCase();
  if(type === "negative" || type === "complicated" || /裂痕|敌意|紧张|防备|误会/.test(String(rel && rel.summary || "")))
    return "找机会澄清未解的芥蒂";
  if(type === "positive" || /信任|和解|亲近|交好|投契/.test(String(rel && rel.summary || "")))
    return "找机会延续这次靠近";
  return "找机会确认彼此的态度";
}
function ensureGoal(runId, cardName, a, b){
  var dyn = getDyn(runId, cardName), ex = dyn.find(function(d){ return relKey(d.a, d.b) === relKey(a, b); });
  if(!ex) return null;
  var now = Date.now(), g = ex.goal || ex.nextGoal;
  if(g && typeof g === "string") g = {text: g, status: "open"};
  if(g && g.status === "open" && (g.due == null || Number(g.due) > now)) return g;
  if(g && g.status === "open" && Number(g.due) <= now) g.status = "expired", g.expiredAt = now;
  var next = {text: goalTextFor(ex), status: "open", createdAt: now, updatedAt: now};
  ex.goal = next;
  delete ex.nextGoal;
  setDyn(runId, cardName, dyn);
  return next;
}
function updateGoal(runId, cardName, a, b, action, patch){
  var dyn = getDyn(runId, cardName), ex = dyn.find(function(d){ return relKey(d.a, d.b) === relKey(a, b); });
  if(!ex) return null;
  var g = ex.goal || ex.nextGoal || {text: goalTextFor(ex), status: "open"};
  if(typeof g === "string") g = {text:g, status:"open"};
  var act = String(action || "").toLowerCase();
  if(act === "complete" || act === "completed" || act === "done") { g.status = "completed"; g.completedAt = Date.now(); }
  else if(act === "expire" || act === "expired") { g.status = "expired"; g.expiredAt = Date.now(); }
  else if(act === "reopen" || act === "open") { g.status = "open"; g.updatedAt = Date.now(); }
  if(patch && typeof patch === "object") Object.keys(patch).forEach(function(k){ if(k !== "status") g[k] = patch[k]; });
  ex.goal = g; delete ex.nextGoal; setDyn(runId, cardName, dyn);
  return g;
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
        "a→b 是 a 的态度，绝不推断反向；closeness/trust/tension 为0..100，每轮变化不超过5。\n" +
        "必须给 evidence 本轮原文摘录及 sourceMsgId；unresolved 是未了事项，goal 是下一次可执行相处行动。\n" +
        "返回 JSON 数组，最多2条: [{\"a\":\"人物A\",\"b\":\"人物B\",\"summary\":\"关系描述\",\"type\":\"positive/neutral/negative/complicated\",\"evidence\":\"原文\"}]\n" +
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
      var sources = history.slice(-10);
      var source = sources.find(function(m){ return c.sourceMsgId != null && String(m.mid || m.id) === String(c.sourceMsgId); });
      var src = typeof RP_MEM !== "undefined" && RP_MEM.sourceRefForEntry
        ? RP_MEM.sourceRefForEntry(c, {sources: sources}, {
          from: sources[0] && (sources[0].mid || sources[0].id),
          to: history.length && (history[history.length - 1].mid || history[history.length - 1].id)
        }) : null;
      var result = proposeChange(runId, name, Object.assign({}, c, {
        evidence: c.evidence || (source && source.content) || "",
        eventId: c.eventId || c.sourceMsgId || "",
        src: src
      }), {transcript: sources.map(function(m){ return m.content || ""; }).join("\n")});
      if(!result.ok) return;
      updated++;
    });
    return {updated: updated};
  }catch(e){ return {updated: 0}; }
}
/* 用户锁定/解锁 */
function setLock(runId, a, b, locked, cardName){
  var dyn;
  try{ dyn = getDyn(runId, cardName); }catch(e){ return false; }
  var k = relKey(a, b);
  var ex = dyn.find(function(d){ return relKey(d.a, d.b) === k; });
  if(ex){ ex.locked = !!locked; }
  else if(locked){
    dyn.push({a: a, b: b, lockOnly: true, locked: true, updated: Date.now()});
  }
  return setDyn(runId, cardName, dyn);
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
function relationSnapshot(item){
  var out = {};
  Object.keys(item).forEach(function(k){ if(k !== "history" && k !== "locked" && k !== "a" && k !== "b") out[k] = item[k]; });
  return JSON.parse(JSON.stringify(out));
}
/* 交换当前与上一版：再次回滚可以撤销回滚；不触碰人物对与用户锁。 */
function rollbackRelation(runId, cardName, a, b){
  var dyn = JSON.parse(JSON.stringify(getDyn(runId, cardName)));
  var item = dyn.find(function(d){ return relKey(d.a, d.b) === relKey(a, b); });
  if(!item || !Array.isArray(item.history) || !item.history.length) return {ok:false, err:"history"};
  var previous = item.history.pop(), current = relationSnapshot(item);
  Object.keys(item).forEach(function(k){ if(k !== "history" && k !== "locked" && k !== "a" && k !== "b") delete item[k]; });
  Object.keys(previous).forEach(function(k){ if(k !== "history" && k !== "locked" && k !== "a" && k !== "b") item[k] = previous[k]; });
  item.history.push(current);
  item.history = item.history.slice(-10);
  if(!setDyn(runId, cardName, dyn)) return {ok:false, err:"save"};
  return {ok:true};
}
function proposeChange(runId, cardName, proposal, opts){
  proposal = proposal || {};
  opts = opts || {};
  var a = String(proposal.a || "").trim(), b = String(proposal.b || "").trim();
  var summary = String(proposal.summary || "").trim();
  var scope = String(opts.scope || String(runId) + "::" + String(cardName || ""));
  var path = "关系." + (a || "?") + "-" + (b || "?");
  var adj = (typeof RP_ADJUDICATE !== "undefined" && RP_ADJUDICATE) ? RP_ADJUDICATE : null;
  var evidence = String(proposal.evidence || opts.evidence || "").trim();
  var eventId = String(proposal.eventId || proposal.sourceMsgId || opts.eventId || opts.sourceEventId || "");
  function reject(reason, detail, access, curVal, propVal){
    var rec = (adj && typeof adj.recordAudit === "function") ? adj.recordAudit({
      scope: scope, channel: "relations", path: path, access: access || "restricted-write",
      decision: "rejected", reason: reason, detail: detail || reason,
      current: curVal, proposed: propVal, finalValue: curVal, evidence: evidence, eventId: eventId
    }) : null;
    return { ok: false, reason: reason, detail: detail || reason, auditEntry: rec };
  }
  if(!a || !b || !summary) return reject("invalid-proposal", "缺少关系双方或摘要", "restricted-write", null, proposal);
  var dyn;
  try{ dyn = getDyn(runId, cardName); }catch(e){ return reject("read_failed", "动态关系读取失败，未写入"); }
  var k = relKey(a, b);
  var existing = dyn.find(function(d){ return relKey(d.a, d.b) === k; });
  if(existing && existing.locked){
    return reject("permission-readonly", "该关系已被用户锁定（只读）", "read", existing.summary, summary);
  }
  if(opts.transcript == null || String(opts.transcript).trim() === ""){
    return reject("missing-evidence", "关系变更缺少本轮对话原文", "restricted-write", existing ? existing.summary : "", summary);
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
      evidence: evidence, eventId: eventId, channel: "relations"
    }, { policies: opts.policies, transcript: opts.transcript, scope: scope, eventId: eventId });
    if(!vr.ok) return { ok: false, reason: vr.reason, detail: vr.detail, auditEntry: vr.auditEntry };
    acceptedScore = vr.acceptedValue;
  }
  var values = {};
  var fields = {closeness:"亲密度", trust:"信任", tension:"敌意"};
  var relationPolicies = opts.policies || {};
  ["亲密度", "信任", "敌意"].forEach(function(label){
    var pp = path + "." + label;
    if(!Object.prototype.hasOwnProperty.call(relationPolicies, pp))
      relationPolicies[pp] = {access:"restricted-write", min:0, max:100, maxDelta:5, requireEvidence:true};
  });
  for(var field in fields){
    if(proposal[field] == null) continue;
    if(!adj || !adj.validateFieldWrite) return reject("validator-unavailable", "关系数值校验器不可用");
    var checked = adj.validateFieldWrite({path:path + "." + fields[field], value:proposal[field],
      current:existing && existing[field] != null ? existing[field] : 0,
      evidence:evidence, eventId:eventId, channel:"relations"}, {policies:relationPolicies, transcript:opts.transcript, scope:scope, recordAudit:false, eventId:eventId});
    if(!checked.ok) return reject(checked.reason, checked.detail, checked.access, existing && existing[field], proposal[field]);
    values[field] = checked.acceptedValue;
  }
  if(existing){
    existing.history = (Array.isArray(existing.history) ? existing.history : []).concat([relationSnapshot(existing)]).slice(-10);
    delete existing.lockOnly;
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
  var finalItem = existing || item;
  Object.keys(values).forEach(function(f){ finalItem[f] = values[f]; });
  if(proposal.unresolved != null) finalItem.unresolved = String(proposal.unresolved).slice(0, 160);
  if(proposal.knowledge) finalItem.knowledge = JSON.parse(JSON.stringify(proposal.knowledge));
  finalItem.eventId = eventId;
  if(proposal.src) finalItem.src = JSON.parse(JSON.stringify(proposal.src));
  else delete finalItem.src; /* 新摘要无出处时不能沿用旧摘要的验证指纹 */
  if(proposal.goal) finalItem.goal = {text:String(proposal.goal.text || proposal.goal).slice(0, 100), status:"open", updatedAt:Date.now()};
  if(!setDyn(runId, cardName, dyn)) return {ok:false, err:"save", reason:"save-failed"};
  ensureGoal(runId, cardName, a, b);
  var rec = adj && adj.recordAudit ? adj.recordAudit({scope:scope, channel:"relations", path:path,
    access:"restricted-write", decision:"accepted", reason:"accepted", current:null, proposed:proposal,
    finalValue:finalItem, evidence:evidence, eventId:finalItem.eventId}) : null;
  return { ok: true, reason: "accepted", score: acceptedScore, auditEntry:rec };
}

return {
  getDyn: getDyn,
  setDyn: setDyn, /* P1-9: 回溯时恢复动态关系快照 */
  merged: merged,
  detectChanges: detectChanges,
  rollbackRelation: rollbackRelation,
  proposeChange: proposeChange,
  ensureGoal: ensureGoal,
  updateGoal: updateGoal,
  setLock: setLock,
  isLocked: isLocked,
  setEnabled: setEnabled
};
})();
