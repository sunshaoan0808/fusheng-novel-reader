/* 群聊主持人 v1：手动控场的状态、去重、单人提交闸门。
 * 设计边界：本模块只保存主持状态，不生成角色正文，也不推进世界。
 * 所有异步生成必须带 opId + sessionEpoch + revision，过期结果不能提交。
 */
var RP_GROUP_HOST = (function(){
"use strict";

var VERSION = 1;
var PREFIX = "nd_hoststate_v1_";
var MAX_EVENTS = 120;
var MAX_FACTS = 120;

function now(){ return Date.now(); }
function clone(v){
  try{ return v == null ? v : JSON.parse(JSON.stringify(v)); }
  catch(e){ return null; }
}
var cancellations = new Map();
function failure(code){ return {ok:false, code:code}; }
function persisted(s){ return write(s) ? s : failure('host-state-save-failed'); }
function lsSet(k, v){
  try{ localStorage.setItem(k, v); return true; }
  catch(e){ return false; }
}
function keyFor(historyKey){ return PREFIX + encodeURIComponent(String(historyKey || "")); }
function membersOf(members){
  return (Array.isArray(members) ? members : []).map(function(name){
    return {actorId: "cast:" + String(name), name: String(name), kind: "cast", eligible: true};
  });
}
function defaultState(historyKey, runId, members){
  var ms = membersOf(members);
  var presence = {};
  ms.forEach(function(m){ presence[m.actorId] = {status:"present", source:"initial", sinceTurn:0}; });
  return {
    v: VERSION, historyKey: String(historyKey || ""), runId: String(runId || ""),
    members: ms, identity: {kind:"host", actorId:null, displayName:"", identityEpoch:1, autoEnabled:false},
    agenda: {id:"ag-001", title:"自由交流", goal:"回应主持人的本轮安排", status:"open", source:"default", revision:1},
    turn: {roundNo:0, turnNo:0, maxSpeakersPerRound:1, queue:[], queueIndex:0,
      currentSpeaker:null, lastSpeaker:null, awaiting:"host", turnId:"t-0000"},
    presence: presence,
    scheduler: {phase:"READY", planId:null, planRevision:0, sessionEpoch:1,
      pendingTimer:false, lastPlanHash:"", lastError:"", currentOpId:null},
    guard: {sameReplyCount:0, sameAgendaCount:0, totalAutoMessages:0,
      totalAutoTokens:0, pausedReason:"", revision:0, lastCommittedMid:null,
      acceptedInputIds:[], events:[], facts:[]},
    nextSpeaker:null, updatedAt:now()
  };
}
function normalize(raw, historyKey, runId, members){
  var base = defaultState(historyKey, runId, members);
  if(!raw || typeof raw !== "object") return base;
  var s = Object.assign({}, base, raw);
  s.historyKey = String(historyKey || raw.historyKey || "");
  s.runId = String(runId || raw.runId || "");
  s.members = membersOf(members && members.length ? members : (raw.members || []).map(function(m){ return m.name || m; }));
  s.identity = Object.assign(base.identity, raw.identity || {});
  s.agenda = Object.assign(base.agenda, raw.agenda || {});
  s.turn = Object.assign(base.turn, raw.turn || {});
  s.scheduler = Object.assign(base.scheduler, raw.scheduler || {});
  s.guard = Object.assign(base.guard, raw.guard || {});
  s.guard.acceptedInputIds = Array.isArray(s.guard.acceptedInputIds) ? s.guard.acceptedInputIds.slice(-MAX_EVENTS) : [];
  s.guard.events = Array.isArray(s.guard.events) ? s.guard.events.slice(-MAX_EVENTS) : [];
  s.guard.facts = Array.isArray(s.guard.facts) ? s.guard.facts.slice(-MAX_FACTS) : [];
  s.presence = raw.presence && typeof raw.presence === "object" ? raw.presence : base.presence;
  s.nextSpeaker = raw.nextSpeaker || null;
  return s;
}
function read(historyKey, runId, members){
  var identity = typeof groupKey === 'function' && groupKey.identity && groupKey.identity(historyKey);
  if(identity){
    if(runId != null && String(runId) !== identity[0] || members && groupKey(identity[0], members) !== historyKey)
      return failure('host-identity-mismatch');
    runId = identity[0]; members = members || identity[1];
  }
  var source = historyKey, value;
  try{
    value = localStorage.getItem(keyFor(source));
    if(value === null && identity){
      var old = groupKey.legacy(historyKey);
      if(old){ source = old; value = localStorage.getItem(keyFor(old)); }
    }
  }catch(e){ return failure('host-state-read-failed'); }
  if(value === null) return persisted(defaultState(historyKey, runId, members));
  try{
    var raw = JSON.parse(value);
    if(!raw || !Array.isArray(raw.members) || !raw.guard || !raw.scheduler || !raw.turn)
      return failure('host-state-invalid');
    var names = raw.members.map(function(m){ return m.name || m; }).sort();
    if(raw.historyKey !== source || runId != null && raw.runId !== String(runId) ||
       members && JSON.stringify(names) !== JSON.stringify(members.map(String).sort()))
      return failure('host-identity-mismatch');
    var s = normalize(raw, historyKey, runId, members);
    return source === historyKey ? s : persisted(s);
  }catch(e){ return failure('host-state-invalid'); }
}
function write(s){
  s.updatedAt = now();
  return lsSet(keyFor(s.historyKey), JSON.stringify(s));
}
function member(s, actorId){
  return (s.members || []).find(function(m){ return m && (m.actorId === actorId || m.name === actorId); }) || null;
}
function actorIdFor(s, name){
  var m = member(s, name); return m ? m.actorId : null;
}
function isPresent(s, actorId){
  var p = s.presence && s.presence[actorId];
  return !p || p.status === "present";
}
function canSpeak(s, actorId){
  var m = member(s, actorId);
  if(!m || m.eligible === false || !isPresent(s, m.actorId)) return false;
  try{ if(typeof RP_GROUP !== "undefined" && RP_GROUP.isMuted(s.runId, m.name)) return false; }
  catch(e){ return false; }
  return true;
}
function freshOp(s, speaker, inputMid){
  var id = "ghop-" + now().toString(36) + "-" + Math.random().toString(36).slice(2, 8);
  s.scheduler.currentOpId = id;
  s.scheduler.phase = "AI_TURN";
  s.scheduler.sessionEpoch = (s.scheduler.sessionEpoch || 0) + 1;
  s.scheduler.planRevision = s.guard.revision || 0;
  s.turn.currentSpeaker = speaker;
  s.turn.awaiting = "ai";
  s.turn.turnId = "t-" + String((s.turn.turnNo || 0) + 1).padStart(4, "0");
  s.nextSpeaker = null;
  s.guard.events.push({id:id, type:"op-start", speaker:speaker, inputMid:inputMid || null,
    revision:s.guard.revision || 0, epoch:s.scheduler.sessionEpoch, ts:now()});
  s.guard.events = s.guard.events.slice(-MAX_EVENTS);
  if(!write(s)) return null;
  return {opId:id, cancellation:cancellations.get(s.historyKey) || 0, epoch:s.scheduler.sessionEpoch, revision:s.guard.revision || 0};
}
function ensure(historyKey, runId, members){ return read(historyKey, runId, members); }
function isAccepted(historyKey, eventId){
  var s = read(historyKey);
  return s.ok !== false && !!eventId && (s.guard.acceptedInputIds || []).indexOf(String(eventId)) >= 0;
}
function acceptInput(historyKey, runId, members, input){
  input = input || {};
  var s = read(historyKey, runId, members);
  if(s.ok === false) return s;
  var id = String(input.eventId || input.mid || "");
  if(!id) return {ok:false, code:"missing-event-id", state:s};
  if(s.guard.acceptedInputIds.indexOf(id) >= 0){
    var prior = s.guard.events.find(function(e){return e.type === 'input' && e.id === id;});
    if(input.pending && prior && prior.pending)
      return {ok:true, pending:prior, state:s, eventId:id};
    return {ok:true, duplicate:true, state:s, eventId:id};
  }
  s.guard.acceptedInputIds.push(id);
  s.guard.acceptedInputIds = s.guard.acceptedInputIds.slice(-MAX_EVENTS);
  s.guard.revision = (s.guard.revision || 0) + 1;
  s.guard.events.push({id:id, type:"input", mid:input.mid || id, text:String(input.text || "").slice(0, 4000),
    pending:!!input.pending, boundary:input.boundary, source:input.source || "typed", revision:s.guard.revision, ts:now()});
  s.guard.events = s.guard.events.slice(-MAX_EVENTS);
  if(!write(s)) return {ok:false, code:"host-state-save-failed", state:read(historyKey, runId, members)};
  return {ok:true, duplicate:false, state:s, eventId:id, revision:s.guard.revision};
}
function confirmInput(historyKey, eventId){
  var s = read(historyKey);
  if(s.ok === false) return s;
  var event = s.guard.events.find(function(e){return e.type === 'input' && e.id === eventId;});
  if(!event) return failure('host-input-missing');
  event.pending = false; delete event.boundary;
  return persisted(s);
}
function rollbackInput(historyKey, eventId){
  var s = read(historyKey);
  if(s.ok === false) return s;
  s.guard.acceptedInputIds = (s.guard.acceptedInputIds || []).filter(function(id){ return id !== String(eventId || ""); });
  s.guard.events = (s.guard.events || []).filter(function(e){ return !(e && e.type === "input" && e.id === String(eventId || "")); });
  s.guard.revision = (s.guard.revision || 0) + 1;
  return persisted(s);
}
function begin(historyKey, runId, members, speaker, inputMid){
  var s = read(historyKey, runId, members);
  if(s.ok === false) return s;
  var actor = actorIdFor(s, speaker);
  if(!actor || !canSpeak(s, actor)) return {ok:false, code:"speaker-blocked", state:s};
  var op = freshOp(s, actor, inputMid);
  if(!op) return {ok:false, code:"host-state-save-failed", state:s};
  return {ok:true, state:s, op:op};
}
function isCurrent(historyKey, op){
  if(!op || (op.cancellation || 0) !== (cancellations.get(historyKey) || 0)) return false;
  var s = read(historyKey);
  return !!(s.ok !== false && s.scheduler.currentOpId === op.opId &&
    s.scheduler.sessionEpoch === op.epoch && (s.guard.revision || 0) === (op.revision || 0) &&
    s.scheduler.phase === "AI_TURN");
}
function commitOne(historyKey, op, draft, speaker){
  var s = read(historyKey);
  if(s.ok === false) return s;
  var actor = actorIdFor(s, speaker || (draft && draft.speaker));
  if(!isCurrent(historyKey, op) || !actor || !canSpeak(s, actor))
    return {ok:false, code:"stale-or-blocked", state:s};
  s.guard.revision = (s.guard.revision || 0) + 1;
  s.guard.lastCommittedMid = draft && (draft.mid || draft.id) || null;
  s.guard.events.push({id: "commit-" + (s.guard.lastCommittedMid || now()), type:"assistant",
    mid:s.guard.lastCommittedMid, speaker:actor, revision:s.guard.revision, ts:now()});
  s.guard.events = s.guard.events.slice(-MAX_EVENTS);
  s.turn.lastSpeaker = actor; s.turn.currentSpeaker = null; s.turn.turnNo = (s.turn.turnNo || 0) + 1;
  s.nextSpeaker = null; s.turn.queue = []; s.turn.queueIndex = 0;
  s.turn.awaiting = "host"; s.scheduler.phase = "READY"; s.scheduler.currentOpId = null;
  if(!write(s)) return {ok:false, code:"host-state-save-failed", state:s};
  return {ok:true, state:s, revision:s.guard.revision};
}
function stop(historyKey, reason){
  cancellations.set(historyKey, (cancellations.get(historyKey) || 0) + 1);
  var s = read(historyKey);
  if(s.ok === false) return s;
  s.scheduler.sessionEpoch = (s.scheduler.sessionEpoch || 0) + 1;
  s.scheduler.currentOpId = null; s.scheduler.phase = "PAUSED"; s.scheduler.pendingTimer = false;
  s.scheduler.lastError = String(reason || "用户停止");
  s.guard.pausedReason = s.scheduler.lastError;
  s.turn.currentSpeaker = null; s.turn.awaiting = "host"; s.nextSpeaker = null;
  return persisted(s);
}
function resume(historyKey){
  var s = read(historyKey);
  if(s.ok === false) return s;
  s.scheduler.sessionEpoch = (s.scheduler.sessionEpoch || 0) + 1;
  s.scheduler.currentOpId = null; s.scheduler.phase = "READY"; s.scheduler.pendingTimer = false; s.scheduler.lastError = "";
  s.guard.pausedReason = ""; s.turn.awaiting = "host";
  return persisted(s);
}
function setNext(historyKey, runId, members, speaker){
  var s = read(historyKey, runId, members);
  if(s.ok === false) return s;
  var actor = actorIdFor(s, speaker);
  if(!actor || !canSpeak(s, actor)) return {ok:false, code:"speaker-blocked", state:s};
  s.nextSpeaker = actor; s.turn.queue = [actor]; s.turn.queueIndex = 0; s.turn.awaiting = "host";
  s.guard.revision = (s.guard.revision || 0) + 1;
  if(!write(s)) return {ok:false, code:"host-state-save-failed", state:read(historyKey, runId, members)};
  return {ok:true, state:s};
}
function clearNext(historyKey){
  var s = read(historyKey);
  if(s.ok === false) return s;
  s.nextSpeaker = null; s.turn.queue = []; s.turn.queueIndex = 0;
  s.guard.revision = (s.guard.revision || 0) + 1; write(s); return s;
}
function snapshot(historyKey, runId, members){ return clone(read(historyKey, runId, members)); }
function reconcile(historyKey, history){
  var s = read(historyKey);
  if(s.ok === false) return s;
  var ids = {};
  (Array.isArray(history) ? history : []).forEach(function(m){ if(m && (m.mid || m.id)) ids[String(m.mid || m.id)] = true; });
  s.guard.events = (s.guard.events || []).filter(function(e){
    if(!e) return false;
    if(e.mid && !ids[String(e.mid)]) return false;
    if(e.type === "op-start" && e.inputMid && !ids[String(e.inputMid)]) return false;
    return true;
  });
  s.guard.facts = (s.guard.facts || []).filter(function(f){ return f && (!f.mid || ids[String(f.mid)]); });
  s.guard.acceptedInputIds = (s.guard.acceptedInputIds || []).filter(function(id){
    return s.guard.events.some(function(e){ return e && e.type === "input" && e.id === id && ids[String(e.mid || e.id)]; });
  });
  s.scheduler.sessionEpoch = (s.scheduler.sessionEpoch || 0) + 1;
  s.scheduler.currentOpId = null; s.scheduler.phase = "READY"; s.scheduler.lastError = "";
  s.guard.pausedReason = ""; s.guard.revision = (s.guard.revision || 0) + 1;
  s.turn.currentSpeaker = null; s.turn.queue = []; s.turn.queueIndex = 0; s.turn.awaiting = "host";
  s.nextSpeaker = null;
  var last = null; (Array.isArray(history) ? history : []).forEach(function(m){ if(m && m.role === "assistant" && !m.ghost) last = m; });
  s.guard.lastCommittedMid = last && (last.mid || last.id) || null;
  if(!write(s)) s.scheduler.lastError = "主持状态保存失败";
  return s;
}
function restore(historyKey, snap, history){
  var current = read(historyKey);
  if(current.ok === false) return current;
  if(snap && (snap.historyKey !== historyKey || snap.runId !== current.runId || !Array.isArray(snap.members) ||
    JSON.stringify(snap.members.map(m=>m.name).sort()) !== JSON.stringify(current.members.map(m=>m.name).sort())))
    return failure('host-identity-mismatch');
  var s = snap ? normalize(clone(snap), historyKey, snap.runId, snap.members.map(m=>m.name)) : current;
  /* 读档永远从当前历史重建提交边界，不能把存档后的未来 op/input/fact 带回来。 */
  s.scheduler.sessionEpoch = (s.scheduler.sessionEpoch || 0) + 1;
  s.scheduler.currentOpId = null; s.scheduler.phase = "READY"; s.scheduler.pendingTimer = false;
  s.turn.currentSpeaker = null; s.turn.queue = []; s.turn.queueIndex = 0; s.turn.awaiting = "host";
  s.nextSpeaker = null;
  write(s);
  return reconcile(historyKey, history);
}
function hostEvent(historyKey, type, text){
  var s = read(historyKey);
  if(s.ok === false) return s;
  s.guard.revision = (s.guard.revision || 0) + 1;
  s.guard.events.push({id:"event-"+now().toString(36), type:type, text:String(text || "").slice(0, 500), revision:s.guard.revision, ts:now()});
  s.guard.events = s.guard.events.slice(-MAX_EVENTS); write(s); return s;
}
return {VERSION:VERSION, keyFor:keyFor, ensure:ensure, read:read, write:write,
  confirmInput:confirmInput, isAccepted:isAccepted, acceptInput:acceptInput, rollbackInput:rollbackInput, begin:begin, isCurrent:isCurrent, commitOne:commitOne,
  stop:stop, resume:resume, setNext:setNext, clearNext:clearNext, snapshot:snapshot, restore:restore,
  reconcile:reconcile, hostEvent:hostEvent, canSpeak:canSpeak};
})();
