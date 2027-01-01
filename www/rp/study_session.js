/* 同修引擎拆分（Step 4）：Session 生命周期 / 课堂状态机 / 今日切片 / 掌握度 / 动态计划。
 * 每课进度读写与迁移（normalize/readSession/save）、开始暂停恢复、短课范围、
 * 进度与步骤游标、状态机动作（record/complete/advance/defer）、今日切片与
 * 动态计划重规划、掌握等级、连续天数与到期汇总。
 * 实现经 ND_STUDY._internal 桥接 rp/study.js 内部函数与常量；对外仍由
 * rp/study.js 的薄委托导出，导出键集合与加载顺序保持不变。 */
(function(root){
"use strict";
var ND = root && root.ND_STUDY;
if(!ND || !ND._internal || !ND._internal.ext) return;
var I = ND._internal;
var ext = I.ext;
var ACTIVE_GAP_CAP = I.ACTIVE_GAP_CAP;
var AID_MAX = I.AID_MAX;
var CREW_KEYS = I.CREW_KEYS;
var CREW_ROLES = I.CREW_ROLES;
var DAY = I.DAY;
var DEFAULT_MINUTE_BUDGET = I.DEFAULT_MINUTE_BUDGET;
var GOAL_TYPES = I.GOAL_TYPES;
var KEY = I.KEY;
var KEY_PREFIX = I.KEY_PREFIX;
var LESSON = I.LESSON;
var MESSAGE_MAX = I.MESSAGE_MAX;
var REVIEW_DAILY_BUDGET = I.REVIEW_DAILY_BUDGET;
var RUN_SCOPE_MAX = I.RUN_SCOPE_MAX;
var SESSION_SCHEMA = I.SESSION_SCHEMA;
var SHADOW_PREFIX = I.SHADOW_PREFIX;
var STATES = I.STATES;
var STATE_LABELS = I.STATE_LABELS;
var TODAY_DISPLAY_MAX = I.TODAY_DISPLAY_MAX;

/* Step 5 C3：P0-06 掌握等级标签与 P1-r2 计划键迁入本文件（原 rp/study.js），经桥回填。 */
var MASTERY_LABELS = {
  mastered: "已掌握（课堂独立 + 隔日复习）",
  classroom: "课堂通过，待隔日验证",
  taught: "讲解后接住，待独立验证",
  historical: "历史课堂通过，缺隔日证据",
  review: "已到期，待复习",
  derived: "课堂通过",
  hinted: "已提示",
  stuck: "卡住",
  asking: "提问中",
  new: "未学"
};
var PLAN_KEY = "nd_study_plan_v1";
var FSRS_KEY = "nd_study_fsrs_v1";
var TEACHBACK_MIN_CHARS = 18;
var CARD_SOURCES = { classroom: "课堂", mistake: "错题", manual: "手写" };
var WRONG_KINDS = {
  value: "数值或单位",
  concept: "概念混淆",
  direction: "方向相反",
  incomplete: "表述不完整",
  other: "其他"
};
var WRONG_KIND_ORDER = ["value", "concept", "direction", "incomplete", "other"];
ext.MASTERY_LABELS = MASTERY_LABELS;
ext.PLAN_KEY = PLAN_KEY;
var activity = I.activity;
var archiveRaw = I.archiveRaw;
var attemptKeyOf = I.attemptKeyOf;
var backupCorrupt = I.backupCorrupt;
var buildAfterCard = I.buildAfterCard;
var clone = I.clone;
var courseTutorId = I.courseTutorId;
var currentLesson = I.currentLesson;
var dirty = I.dirty;
var dueReviewCards = I.dueReviewCards;
var ensureReviewCard = I.ensureReviewCard;
var habitStats = I.habitStats;
var lastWriteByLesson = I.lastWriteByLesson; /* 与 rp/study.js 存储底座共享同一对象（只改属性不换引用） */
var lessonById = I.lessonById;
var lessonList = I.lessonList;
var migrateShadow = I.migrateShadow;
var migrationCommitted = I.migrationCommitted;
var migrationKnown = I.migrationKnown;
var noteActivity = I.noteActivity;
var queueCritique = I.queueCritique;
var queueDiary = I.queueDiary;
var queueReviewChat = I.queueReviewChat;
var rawDelKey = I.rawDelKey;
var readStoredKey = I.readStoredKey;
var rawGetKey = I.rawGetKey;
var readActiveId = I.readActiveId;
var reviewCount = I.reviewCount;
var reviewDueAt = I.reviewDueAt;
var revisionOf = I.revisionOf;
var setLastMaintenance = I.setLastMaintenance;
var setLesson = I.setLesson;
var settlementEventId = I.settlementEventId;
var storageStatus = I.storageStatus;
var studyDayKey = I.studyDayKey;
var tutorPersonaFor = I.tutorPersonaFor;
var weekStats = I.weekStats;
var writeKey = I.writeKey;

/* ---------- 每课进度：新键带 lessonId，旧 nd_study_v1 兼容读取并迁移 ---------- */
function progressKey(id){ return KEY_PREFIX + id; }
function kpTemplate(lesson){
  var out = {};
  (lesson.kps || []).forEach(function(kp){ out[kp.id] = { state: "new", hints: 0, attempts: 0, explained: false, verified: false }; });
  return out;
}
function newLessonRunId(lessonId, now){
  return "run-" + String(lessonId || "lesson").replace(/[^\w-]/g, "").slice(0, 40)
    + "-" + (now || Date.now()).toString(36) + "-" + Math.random().toString(36).slice(2, 7);
}
function legacyLessonRunId(lessonId, startedAt){
  return "legacy-" + String(lessonId || "lesson") + "-" + (parseInt(startedAt, 10) || 0);
}
function normalizeScope(L, ids){
  if(!L || !Array.isArray(ids) || !ids.length) return [];
  var byId = {};
  (L.kps || []).forEach(function(kp){ byId[kp.id] = kp; });
  var out = [];
  ids.forEach(function(id){
    var key = String(id || "");
    if(byId[key] && out.indexOf(key) < 0 && out.length < RUN_SCOPE_MAX) out.push(key);
  });
  if(!out.length || out.length === (L.kps || []).length) return [];
  return out;
}
/* 短课次跨 run 的已覆盖知识点：只在同一门课内累计，删除/重抽后按新 kp 集合过滤。 */
function normalizeCovered(L, ids){
  if(!L || !Array.isArray(ids)) return [];
  var byId = {};
  (L.kps || []).forEach(function(kp){ byId[kp.id] = 1; });
  var out = [];
  ids.forEach(function(id){
    var key = String(id || "");
    if(byId[key] && out.indexOf(key) < 0) out.push(key);
  });
  return out;
}
function newSession(now, lessonId, opts){
  opts = opts || {};
  now = now || Date.now();
  var L = lessonId ? lessonById(lessonId) : currentLesson();
  return {
    version: 2,
    schemaVersion: SESSION_SCHEMA,
    lessonId: L ? L.id : LESSON.id,
    lessonRunId: newLessonRunId(L ? L.id : LESSON.id, now),
    previousRunId: "",
    startedAt: now,
    updatedAt: now,
    completedAt: 0,
    runCompletedAt: 0,        /* v19：本次短课结束（不等于整章完成） */
    runStatus: "active",      /* active | paused | completed */
    pausedAt: 0,
    pausePoint: null,
    deferredUntil: 0,         /* P0-08：用户主动顺延到本地日界，不删证据 */
    activeDurationMs: 0,
    activeSince: now,
    selectedKpIds: normalizeScope(L, opts.selectedKpIds),
    coveredKpIds: normalizeCovered(L, opts.coveredKpIds),
    kpIndex: 0,
    stepIndex: 0,
    phase: "ask",             /* ask | verify | done */
    kps: L ? kpTemplate(L) : {},
    evidence: [],
    messages: [],             /* v19：持久课堂对话（导师问题随用户消息保留） */
    aids: [],                 /* v19：提示/讲解历史，跨 step 只追加 */
    lastExplain: null,
    afterCard: null,
    reviews: [],
    crew: null,               /* v7：编组（陪练/考官/记录员，主讲运行时取现有导师） */
    exam: null,               /* v7：当前考官变式题 */
    exams: [],                /* v7：变式题作答记录（不参与知识点状态） */
    deferredSteps: [],        /* P1-04 无模型/待判时挂起的开放题步 */
    passedStepIds: [],        /* P1-04 已正常通过的步（补答推进时跳过） */
    checkins: []              /* v10：习惯目标的打卡日期（YYYY-MM-DD，去重升序） */
  };
}
function normalize(s, lesson){
  if(!s || typeof s !== "object") return null;
  if(!s.lessonId) s.lessonId = lesson.id; /* v1 旧数据没有 lessonId */
  if(s.lessonId !== lesson.id) return null;
  s.version = 2;
  s.schemaVersion = SESSION_SCHEMA;
  /* v18：legacy 课次身份稳定派生，重复启动不随机换 ID。 */
  if(!s.lessonRunId) s.lessonRunId = legacyLessonRunId(lesson.id, s.startedAt);
  if(typeof s.previousRunId !== "string") s.previousRunId = "";
  if(!s.kps || typeof s.kps !== "object") s.kps = kpTemplate(lesson);
  lesson.kps.forEach(function(kp){
    if(!s.kps[kp.id]) s.kps[kp.id] = { state: "new", hints: 0, attempts: 0, explained: false, verified: false };
    var x = s.kps[kp.id];
    var maxHints = 0;
    (kp.steps || []).forEach(function(st){ maxHints = Math.max(maxHints, (st.hints || []).length); });
    x.hints = Math.max(0, Math.min(maxHints, parseInt(x.hints, 10) || 0));
    x.attempts = Math.max(0, parseInt(x.attempts, 10) || 0);
    x.explained = !!x.explained;
    x.verified = !!x.verified;
    if(STATES.indexOf(x.state) < 0) x.state = "new";
  });
  s.evidence = Array.isArray(s.evidence) ? s.evidence : [];
  s.deferredSteps = Array.isArray(s.deferredSteps) ? s.deferredSteps.filter(function(d){ return d && d.kpId && d.stepId; }) : [];
  s.passedStepIds = Array.isArray(s.passedStepIds) ? s.passedStepIds : [];
  s.reviews = Array.isArray(s.reviews) ? s.reviews : [];
  /* v19：短课范围 / 课次状态 / 持久对话与援助历史；旧进度按整课兼容。 */
  s.selectedKpIds = normalizeScope(lesson, s.selectedKpIds);
  s.coveredKpIds = normalizeCovered(lesson, s.coveredKpIds);
  s.runCompletedAt = Math.max(0, parseInt(s.runCompletedAt, 10) || 0);
  s.pausedAt = Math.max(0, parseInt(s.pausedAt, 10) || 0);
  s.deferredUntil = Math.max(0, parseInt(s.deferredUntil, 10) || 0);
  s.activeDurationMs = Math.max(0, parseInt(s.activeDurationMs, 10) || 0);
  s.activeSince = Math.max(0, parseInt(s.activeSince, 10) || 0);
  s.pausePoint = (s.pausePoint && typeof s.pausePoint === "object" && !Array.isArray(s.pausePoint)) ? s.pausePoint : null;
  if(s.completedAt) s.runStatus = "completed";
  else if(s.runCompletedAt) s.runStatus = "completed";
  else if(s.pausedAt || s.runStatus === "paused") s.runStatus = "paused";
  else s.runStatus = "active";
  s.messages = Array.isArray(s.messages)
    ? s.messages.filter(function(m){ return m && typeof m === "object" && m.role && m.at !== undefined; }).slice(-MESSAGE_MAX)
    : [];
  s.aids = Array.isArray(s.aids)
    ? s.aids.filter(function(a){ return a && typeof a === "object" && a.type; }).slice(-AID_MAX)
    : [];
  /* v7：旧进度没有编组/变式题字段；坏数据一律当没有，不阻断续课。 */
  if(!s.crew || typeof s.crew !== "object" || Array.isArray(s.crew)) s.crew = null;
  s.exams = Array.isArray(s.exams) ? s.exams.filter(function(e){ return e && typeof e === "object"; }).slice(-60) : [];
  if(!s.exam || typeof s.exam !== "object" || Array.isArray(s.exam) || !s.exam.question) s.exam = null;
  if(s.phase === "exam" && !s.exam) s.phase = "ask";
  /* v10：习惯打卡日期只做合法性/去重归一；旧进度没有该字段时从空开始。 */
  s.checkins = Array.isArray(s.checkins)
    ? s.checkins.filter(function(k){ return /^\d{4}-\d{2}-\d{2}$/.test(String(k)); })
      .filter(function(k, i, arr){ return arr.indexOf(k) === i; }).sort()
    : [];
  var kps = runKpsOf(s);
  s.kpIndex = Math.max(0, Math.min(Math.max(0, kps.length - 1), parseInt(s.kpIndex, 10) || 0));
  var curKp = kps[s.kpIndex];
  var maxStep = curKp && curKp.steps && curKp.steps.length ? curKp.steps.length - 1 : 0;
  s.stepIndex = Math.max(0, Math.min(maxStep, parseInt(s.stepIndex, 10) || 0));
  if(typeof s.phase !== "string") s.phase = (s.completedAt || s.runCompletedAt) ? "done" : "ask";
  return s;
}
var draftBases = {}; /* 首次拒写前的盘面原串，null 为确认缺键。 */
var sessionBaselines = {}; /* 每个进度键读取时的 revision，用于拒绝旧快照覆盖 */
function verifySessionJson(json, lessonId){
  try{
    var s = JSON.parse(json);
    return !!(s && s.lessonId === lessonId && s.kps && typeof s.kps === "object" && Array.isArray(s.evidence) && Array.isArray(s.reviews));
  }catch(e){ return false; }
}
var sessionReadErrors = {};
function readSession(lessonId){
  var L = lessonById(lessonId);
  if(!L || !L.kps || !L.kps.length) return null;
  var targetKey = progressKey(lessonId);
  var raw;
  delete sessionReadErrors[targetKey];
  try{ raw = rawGetKey(targetKey); }
  catch(e){ sessionReadErrors[targetKey] = "课程进度读取失败"; return null; }
  var legacy = false;
  if(raw == null && lessonId === LESSON.id){
    try{ raw = rawGetKey(KEY); }catch(e){ sessionReadErrors[targetKey] = "课程进度读取失败"; return null; } /* v1 */
    legacy = raw != null;
  }
  if(raw == null){
    delete sessionBaselines[targetKey];
    return null;
  }
  var s = null;
  try{ s = normalize(JSON.parse(raw), L); }catch(e){ s = null; }
  if(!s){
    /* 坏进度不覆盖：原串备份后返回空，后续可导出恢复。 */
    backupCorrupt(targetKey, raw, "session-json");
    sessionReadErrors[targetKey] = "课程进度损坏，请先导出恢复";
    delete sessionBaselines[targetKey];
    return null;
  }
  var migId = "session-v2:" + lessonId;
  if(!dirty[targetKey] && !migrationKnown[migId] && !migrationCommitted(migId)){
    var json = JSON.stringify(s);
    if(legacy || raw !== json || rawGetKey(SHADOW_PREFIX + migId) != null){
      var mr = migrateShadow(migId, raw, targetKey, function(){ return json; }, function(back){
        return verifySessionJson(back, lessonId);
      });
      if(mr.ok){ migrationKnown[migId] = 1; raw = json; legacy = false; }
    }else{
      /* 当前代码写入的进度已是目标结构：读查询不补写 manifest。 */
      migrationKnown[migId] = 1;
    }
  }
  if(!dirty[targetKey]) sessionBaselines[targetKey] = revisionOf(legacy ? "" : raw);
  return s;
}
/* 统一保存：返回 repository 结果；expectedRevision 缺省用读取 baseline。
 * 旧调用方只读 .ok 仍兼容；页面读 .durableSaved 显示未保存横幅。 */
function save(s, expectedRevision, opts){
  opts = opts || {};
  if(!s || !s.lessonId) return { ok: false, durableSaved: false, storageMode: storageStatus().mode, revision: "", conflict: false, error: "无课次身份" };
  s.updatedAt = Date.now();
  var key = progressKey(s.lessonId);
  var disk = readStoredKey(key);
  var storedRev = revisionOf(disk.raw);
  var expected = expectedRevision == null ? sessionBaselines[key] : String(expectedRevision);
  var retry = !!dirty[key] && disk.storageMode === "localStorage";
  var w;
  if(sessionReadErrors[key]){
    w = { ok: false, durableSaved: false, storageMode: disk.storageMode, conflict: false, error: sessionReadErrors[key] };
  }else if(!disk.ok){
    w = disk;
  }else if(!opts.force && disk.storageMode === "localStorage" && (retry ? draftBases[key] !== disk.raw : (!expected || storedRev !== expected))){
    w = {
      ok: false, durableSaved: false, storageMode: disk.storageMode,
      revision: storedRev, conflict: true,
      error: "学习进度已在其他窗口更新，本次修改未写入；请重新载入或先导出本地草稿。"
    };
  }else{
    w = writeKey(key, JSON.stringify(s));
    if(w.durableSaved){
      sessionBaselines[key] = w.revision;
      delete draftBases[key];
    }else if(!retry && disk.storageMode === "localStorage"){
      draftBases[key] = disk.raw;
    }
  }
  s.lastSave = {
    at: Date.now(), ok: !!w.ok, durableSaved: !!w.durableSaved,
    storageMode: w.storageMode, conflict: !!w.conflict, error: w.error || null
  };
  lastWriteByLesson[String(s.lessonId || "")] = {
    ok: !!w.ok, durableSaved: !!w.durableSaved, conflict: !!w.conflict, at: Date.now(), error: w.error || null
  };
  return w;
}
function lessonDurable(lessonId){
  var r = lastWriteByLesson[String(lessonId || "")];
  if(!r) return true; /* 重启后没有本次会话结果：允许尝试，真实写失败会在投递前拦下 */
  return !!(r.ok && r.durableSaved);
}
function load(){
  return readSession(readActiveId());
}
function start(now, lessonId, opts){
  var L = lessonId ? lessonById(lessonId) : currentLesson();
  if(!L || !L.kps || !L.kps.length) return null;
  var prev = readSession(L.id);
  if(sessionReadErrors[progressKey(L.id)]) return null;
  if(prev){
    var archivedStart = archiveRaw(L.id, JSON.stringify(prev), "start-overwrite");
    if(!archivedStart || !archivedStart.ok) return { ok: false, durableSaved: false, error: (archivedStart && archivedStart.error) || "旧课次归档失败，未重开。" };
  }
  var s = newSession(now, L.id, opts);
  s.previousRunId = prev ? String(prev.lessonRunId || "") : "";
  var first = runKpsOf(s)[0] || L.kps[0];
  if(first && s.kps[first.id]) s.kps[first.id].state = "asking";
  var initialWrite = save(s, null, { force: true });
  s.ok = initialWrite.ok; s.durableSaved = initialWrite.durableSaved; s.error = initialWrite.error || null;
  return s;
}
function startLesson(id, now, opts){
  if(!lessonById(id)) return null;
  setLesson(id);
  return start(now, id, opts);
}
function resume(now){
  var s = load();
  if(s){
    /* 重新进入课堂才重新开始计活跃时长：离开/挂机的时间不补算。 */
    if(!s.pausedAt && !s.runCompletedAt) s.activeSince = now == null ? Date.now() : now;
    return s;
  }
  if(sessionReadErrors[progressKey(readActiveId())]) return null;
  return start(now);
}
/* 本次短课的实际知识点顺序：selectedKpIds 为空表示整课。 */
function runKpsOf(s){
  var L = lessonOf(s);
  var all = (L && L.kps) || [];
  var sel = (s && Array.isArray(s.selectedKpIds)) ? s.selectedKpIds : [];
  if(!sel.length) return all;
  var map = {};
  sel.forEach(function(id){ map[id] = 1; });
  var out = all.filter(function(kp){ return map[kp.id]; });
  return out.length ? out : all;
}
function runDone(s){
  return !!(s && (s.completedAt || s.runCompletedAt || s.runStatus === "completed"));
}
function touchActive(s, now){
  if(!s) return;
  now = now == null ? Date.now() : now;
  var since = parseInt(s.activeSince, 10) || 0;
  if(since > 0 && now > since) s.activeDurationMs = (parseInt(s.activeDurationMs, 10) || 0) + Math.min(now - since, ACTIVE_GAP_CAP);
  s.activeSince = now;
}
function pause(now, lessonId){
  now = now == null ? Date.now() : now;
  var id = lessonId || readActiveId();
  var s = readSession(id);
  if(!s) return { ok: false, error: "课程进度不存在，无法暂停。", durableSaved: false, storageMode: storageStatus().mode };
  if(runDone(s)) return { ok: false, error: "本次课已经结束，不需要暂停。", durableSaved: false, state: s };
  touchActive(s, now);
  var kp = currentKp(s);
  var step = currentStep(s);
  s.pausedAt = now;
  s.runStatus = "paused";
  s.pausePoint = {
    kpId: kp ? kp.id : "", stepId: step ? step.id : "",
    kpIndex: s.kpIndex, stepIndex: s.stepIndex, phase: s.phase,
    prompt: currentPrompt(s)
  };
  var w = save(s);
  return {
    ok: w.ok, conflict: !!w.conflict, error: w.error || null, durableSaved: w.durableSaved, storageMode: w.storageMode,
    runStatus: "paused", pausePoint: clone(s.pausePoint),
    activeDurationMs: s.activeDurationMs, state: s
  };
}
function unpause(now, lessonId){
  now = now == null ? Date.now() : now;
  var s = readSession(lessonId || readActiveId());
  if(!s) return { ok: false, error: "课程进度不存在。", durableSaved: false };
  s.pausedAt = 0;
  s.pausePoint = null;
  if(!runDone(s)) s.runStatus = "active";
  s.activeSince = now;
  var w = save(s);
  return { ok: w.ok, conflict: !!w.conflict, error: w.error || null, durableSaved: w.durableSaved, runStatus: s.runStatus, state: s };
}
function setRunScope(lessonId, ids, now){
  now = now == null ? Date.now() : now;
  var id = lessonId || readActiveId();
  var s = readSession(id);
  if(!s) return { ok: false, error: "课程进度不存在。" };
  if(runDone(s)) return { ok: false, error: "本次课已经结束，不能改范围。" };
  if((s.evidence || []).length) return { ok: false, error: "本次课已经作答，范围不能在中途改动；请下次开课时再选。" };
  var L = lessonById(id);
  s.selectedKpIds = normalizeScope(L, ids);
  s.kpIndex = 0;
  s.stepIndex = 0;
  s.phase = "ask";
  s.lastExplain = null;
  Object.keys(s.kps || {}).forEach(function(k){ s.kps[k].state = "new"; s.kps[k].hints = 0; });
  var first = runKpsOf(s)[0];
  if(first && s.kps[first.id]) s.kps[first.id].state = "asking";
  touchActive(s, now);
  var w = save(s);
  var p = progress(s);
  return { ok: w.ok, conflict: !!w.conflict, error: w.error || null, selectedKpIds: (s.selectedKpIds || []).slice(), scopeKps: runKpsOf(s).length,
    done: p.done, total: p.total, durableSaved: w.durableSaved, state: s };
}
function messagesOf(lessonId){
  var s = readSession(lessonId || readActiveId());
  return s ? clone(s.messages || []) : [];
}
function remainingKpsOf(s){
  var L = lessonOf(s);
  var map = {};
  (s.coveredKpIds || []).forEach(function(id){ map[id] = 1; });
  runKpsOf(s).forEach(function(kp){ map[kp.id] = 1; });
  return (L.kps || []).filter(function(kp){ return !map[kp.id]; });
}
/* 短课次结束后继续整章剩余知识点：新建 run，旧 run 归档，不覆盖原证据。 */
function continueRemaining(now, lessonId){
  now = now == null ? Date.now() : now;
  var id = lessonId || readActiveId();
  var prev = readSession(id);
  if(!prev) return start(now, id);
  var rem = remainingKpsOf(prev);
  if(!rem.length) return start(now, id);
  /* 本次新 run 只学剩余点，但已完成范围继续累计，走完最后一个点才算整章完成。 */
  var covered = normalizeCovered(lessonById(id),
    (prev.coveredKpIds || []).concat(runKpsOf(prev).map(function(kp){ return kp.id; })));
  var next = start(now, id, {
    selectedKpIds: rem.map(function(kp){ return kp.id; }),
    coveredKpIds: covered
  });
  /* 复习队列跨短课次延续：开始下一段不能把上一段排好的到期卡一起清掉。 */
  if(next){
    next.reviews = clone(prev.reviews || []);
    save(next, null, { force: true });
  }
  return next;
}
function runInfo(lessonId){
  var s = readSession(lessonId || readActiveId());
  if(!s) return null;
  var p = progress(s);
  var covered = parseInt(s.coveredKpIds ? s.coveredKpIds.length : 0, 10) || 0;
  return {
    lessonId: s.lessonId, lessonRunId: s.lessonRunId,
    selectedKpIds: (s.selectedKpIds || []).slice(), scopeKps: runKpsOf(s).length,
    coveredKps: covered,
    runStatus: s.runStatus, completed: !!s.completedAt, runCompleted: !!s.runCompletedAt,
    fullCourseKps: ((lessonOf(s).kps) || []).length,
    done: p.done, total: p.total, kpIndex: s.kpIndex, stepIndex: s.stepIndex, phase: s.phase,
    pausePoint: s.pausePoint ? clone(s.pausePoint) : null,
    activeDurationMs: parseInt(s.activeDurationMs, 10) || 0,
    durableSaved: s.lastSave ? !!s.lastSave.durableSaved : null,
    messages: (s.messages || []).length, aids: (s.aids || []).length
  };
}
function reset(){
  var L = currentLesson();
  var prev = readSession(L.id);
  if(sessionReadErrors[progressKey(L.id)]) return { ok: false, durableSaved: false, error: sessionReadErrors[progressKey(L.id)] };
  var crew = prev && prev.crew ? clone(prev.crew) : null; /* v7：重学保留课堂编组 */
  var archived = prev ? archiveRaw(L.id, JSON.stringify(prev), "restart") : { ok: true, skipped: true };
  if(!archived || !archived.ok) return { ok: false, durableSaved: false, error: (archived && archived.error) || "归档失败，未重置。" };
  var del = rawDelKey(progressKey(L.id));
  if(!del.ok) return { ok: false, durableSaved: false, error: del.error || "删除旧进度失败，未重置。" };
  if(L.id === LESSON.id) rawDelKey(KEY); /* 旧键同属内置课，重置时一并清掉，避免又迁回旧进度 */
  var s = L.kps && L.kps.length ? newSession(Date.now(), L.id) : null;
  if(s && crew) s.crew = crew;
  if(s && prev) s.previousRunId = String(prev.lessonRunId || "");
  var resetWrite = s ? save(s, null, { force: true }) : { ok: true };
  if(s){ s.ok = resetWrite.ok; s.durableSaved = resetWrite.durableSaved; s.error = resetWrite.error || null; }
  setLastMaintenance({
    action: "reset", ok: !!(resetWrite.ok && archived && archived.ok && del && del.ok),
    archived: !!(archived && archived.ok), archiveKey: archived && archived.archiveKey || "",
    deleted: !!(del && del.ok), error: resetWrite.error || (del && del.error) || (archived && archived.error) || null, at: Date.now()
  });
  return s;
}

/* ---------- 进度与步骤 ---------- */
function lessonOf(s){
  return (s && s.lessonId && lessonById(s.lessonId)) || currentLesson();
}
function kpAt(index, lesson, list){
  lesson = lesson || currentLesson();
  var kps = list || lesson.kps || [];
  if(!kps.length) return null;
  return kps[index] || kps[kps.length - 1];
}
function stepAt(kpIndex, stepIndex, lesson, list){
  var kp = kpAt(kpIndex, lesson, list);
  if(!kp) return null;
  return kp.steps[Math.max(0, Math.min(kp.steps.length - 1, stepIndex))];
}
function currentKp(s){ return kpAt(s.kpIndex, lessonOf(s), runKpsOf(s)); }
function currentStep(s){ return stepAt(s.kpIndex, s.stepIndex, lessonOf(s), runKpsOf(s)); }
function currentRule(s){
  if(s.phase === "exam" && s.exam) return s.exam.expect || { type: "open" };
  var step = currentStep(s);
  return (s.phase === "verify" && step.verify) ? step.verify.expect : step.expect;
}
function currentPrompt(s){
  var step = currentStep(s);
  if(!step) return "";
  if(s.completedAt || s.phase === "done") return lessonOf(s).outro || "";
  if(s.phase === "exam" && s.exam) return s.exam.question || "";
  if(s.phase === "verify" && step.verify) return step.verify.question;
  return step.question;
}
function totalSteps(lesson){
  lesson = lesson || currentLesson();
  return (lesson.kps || []).reduce(function(n, kp){ return n + kp.steps.length; }, 0);
}
function progress(s){
  if(!s) s = load();
  var L = s ? lessonOf(s) : currentLesson();
  var kps = s ? runKpsOf(s) : ((L && L.kps) || []);
  var total = kps.reduce(function(n, kp){ return n + kp.steps.length; }, 0);
  if(!s) return { done: 0, total: total, pct: 0, kps: 0 };
  var done = 0;
  if(s.completedAt || s.runCompletedAt) done = total;
  else {
    for(var i = 0; i < s.kpIndex && i < kps.length; i++) done += kps[i].steps.length;
    /* 通过最后一步后、变式题作答前，这一步已经算走完（题库进度不倒退）。 */
    done += s.stepIndex + (s.phase === "exam" ? 1 : 0);
  }
  var got = kps.filter(function(kp){ return s.kps[kp.id] && s.kps[kp.id].state === "derived"; }).length;
  return { done: Math.min(done, total), total: total, pct: total ? Math.round(done * 100 / total) : 0, kps: got };
}
/* 只读窥视一课进度：与 readSession 同口径，但不触发 v1 旧键迁移写回。
 * 关系档案等纯展示调用只借数据，不能因为「看了一眼」而改存储。 */
function peekSession(lessonId, strict){
  var L = lessonById(lessonId);
  if(!L || !L.kps || !L.kps.length) return null;
  var raw = rawGetKey(progressKey(lessonId));
  if(raw == null && lessonId === LESSON.id) raw = rawGetKey(KEY);
  if(!raw) return null;
  try{
    var s = normalize(JSON.parse(raw), L);
    if(strict && !s) throw new Error("课程进度损坏");
    return s;
  }catch(e){ if(strict) throw new Error("课程进度损坏，请先恢复数据。"); return null; }
}
/* v15：该角色参与过的课堂编组记录（关系档案只读聚合用）。
 * 只扫已有课程进度里的 crew（陪练/考官/记录员），不新增采集、不写任何存储；
 * 主讲不算编组（课程卡另有聚合），重名按名字精确匹配、首尾空白容忍。 */
function sessionsFor(name){
  var who = String(name == null ? "" : name).trim();
  if(!who) return [];
  var out = [];
  (lessonList() || []).forEach(function(L){
    if(!L || !L.id) return;
    var s = peekSession(L.id);
    if(!s || !s.crew || typeof s.crew !== "object") return;
    var roles = [];
    CREW_KEYS.forEach(function(k){
      var c = s.crew[k];
      if(c && String(c.name == null ? "" : c.name).trim() === who)
        roles.push({ key: k, role: CREW_ROLES[k] || k });
    });
    if(!roles.length) return;
    var p = progress(s);
    var when = s.completedAt || s.updatedAt || s.startedAt || 0;
    out.push({
      lessonId: L.id,
      title: String(L.title || ""),
      roles: roles,
      roleText: roles.map(function(r){ return r.role; }).join("、"),
      startedAt: parseInt(s.startedAt, 10) || 0,
      completedAt: parseInt(s.completedAt, 10) || 0,
      updatedAt: parseInt(s.updatedAt, 10) || 0,
      day: when ? studyDayKey(when) : "",
      completed: !!s.completedAt,
      done: p.done, total: p.total, pct: p.pct
    });
  });
  out.sort(function(a, b){ return (b.updatedAt || b.startedAt || 0) - (a.updatedAt || a.startedAt || 0); });
  return out;
}
/* 书架/课程列表：每课独立进度与待复习数，不切换当前课。 */
function lessonProgress(id, now){
  now = now == null ? Date.now() : now;
  var L = lessonById(id);
  if(!L) return null;
  var s = readSession(id);
  var p = s ? progress(s) : { done: 0, total: totalSteps(L), pct: 0, kps: 0 };
  var tutorName = String(tutorPersonaFor(L).name || "吴用");
  return {
    id: L.id,
    title: L.title,
    builtin: !!L.builtin,
    sourceType: L.builtin ? "builtin" : (L.sourceType || "import"),
    goalType: L.goalType || "study",
    goal: (L.goalMeta && L.goalMeta.goal) || "",
    tutorName: tutorName,
    tutorKey: courseTutorId(L) || ("default|" + tutorName),
    deferredUntil: s ? (parseInt(s.deferredUntil, 10) || 0) : 0,
    origin: L.origin ? clone(L.origin) : null,
    status: L.builtin ? "ready" : (L.kps && L.kps.length ? "ready" : "raw"),
    kps: (L.kps || []).length,
    total: p.total,
    done: p.done,
    pct: p.pct,
    due: s ? reviewCount(now, s) : 0,
    habit: L.goalType === "habit" ? habitStats(L.id, now) : null,
    completed: !!(s && s.completedAt),
    current: id === readActiveId()
  };
}
function lessons(now){ return (lessonList() || []).map(function(L){ return lessonProgress(L.id, now); }).filter(Boolean); }
function kpStateOf(s, kpId, now){
  if(!s) return "new";
  now = now || Date.now();
  var due = s.reviews.some(function(r){ return r.kpId === kpId && r.status === "pending" && !r.suspended && r.due <= now; });
  if(due) return "review";
  var k = s.kps[kpId];
  return (k && k.state) || "new";
}

/* ---------- 状态机动作 ---------- */
function ensureSessionCollections(s){
  if(!Array.isArray(s.messages)) s.messages = [];
  if(!Array.isArray(s.aids)) s.aids = [];
  if(!Array.isArray(s.deferredSteps)) s.deferredSteps = [];
  if(!Array.isArray(s.passedStepIds)) s.passedStepIds = [];
}
function pushMessage(s, m){
  ensureSessionCollections(s);
  m = m || {};
  if(m.attemptId){
    var prev = null;
    s.messages.forEach(function(x){
      if(!prev && x && x.attemptId === m.attemptId && x.role === m.role) prev = x;
    });
    if(prev){ Object.keys(m).forEach(function(k){ prev[k] = m[k]; }); return prev; }
  }
  var rec = clone(m);
  if(rec.at === undefined) rec.at = Date.now();
  if(!rec.id) rec.id = "msg-" + rec.at.toString(36) + "-" + Math.random().toString(36).slice(2, 7);
  s.messages.push(rec);
  if(s.messages.length > MESSAGE_MAX) s.messages = s.messages.slice(-MESSAGE_MAX);
  return rec;
}
function addAid(s, type, step, phase, level, text, now, extra){
  ensureSessionCollections(s);
  var kp = currentKp(s);
  var rec = {
    id: "aid-" + now.toString(36) + "-" + Math.random().toString(36).slice(2, 7),
    type: type, kpId: kp ? kp.id : "", stepId: step ? step.id : "",
    phase: phase || s.phase, level: Math.max(0, parseInt(level, 10) || 0),
    text: String(text == null ? "" : text).slice(0, 500), at: now
  };
  if(extra && typeof extra === "object") Object.keys(extra).forEach(function(k){ rec[k] = extra[k]; });
  s.aids.push(rec);
  if(s.aids.length > AID_MAX) s.aids = s.aids.slice(-AID_MAX);
  pushMessage(s, {
    role: "aid", aidType: type, text: rec.text, kpId: rec.kpId, stepId: rec.stepId,
    phase: rec.phase, level: rec.level, at: now
  });
  return rec;
}
function aidsOf(s, kpId, stepId, type){
  return (s && Array.isArray(s.aids) ? s.aids : []).filter(function(a){
    if(!a) return false;
    if(kpId && a.kpId !== kpId) return false;
    if(stepId && a.stepId !== stepId) return false;
    if(type && a.type !== type) return false;
    return true;
  });
}
function aidLevelOf(s, stepId){
  return aidsOf(s, "", stepId, "hint").length;
}
function wasExplainedBefore(s, kpId, stepId){
  /* P0-B：只看「本步」是否讲解过。KP 内别的步骤讲解过，不应污染这一步的独立性。
   * ks.explained 仍是 KP 级状态（状态机/课后卡用），但不参与本步独立性判定。 */
  return !!(stepId && aidsOf(s, kpId, stepId, "explain").length);
}
function findAttemptEvidence(s, attemptId){
  if(!s || !attemptId) return null;
  for(var i = (s.evidence || []).length - 1; i >= 0; i--){
    var e = s.evidence[i];
    if(e && e.attemptId === attemptId) return e;
  }
  return null;
}
function record(s, step, answerText, verdict, mode, now, extra){
  extra = extra || {};
  var kp = currentKp(s);
  var text = String(answerText == null ? "" : answerText);
  var ev = {
    id: extra.id || ("ev" + now.toString(36) + Math.floor(Math.random() * 1e5).toString(36)),
    kpId: kp ? kp.id : "",
    kpVersion: parseInt(extra.kpVersion, 10) || 0,
    stepId: step ? step.id : "",
    phase: extra.phase || "",
    question: currentPrompt(s),
    answer: text,
    verdict: verdict,
    mode: mode,
    evidenceType: extra.evidenceType || (mode === "review" ? "review" : (mode === "exam" ? "exam" : "derive")),
    attemptId: extra.attemptId || "",
    requestId: extra.requestId || "",
    hintLevel: extra.hintLevel == null ? 0 : Math.max(0, parseInt(extra.hintLevel, 10) || 0),
    wasExplained: !!extra.wasExplained,
    independent: extra.independent !== false,
    pendingJudge: !!extra.pendingJudge,
    ts: now
  };
  s.evidence.push(ev);
  return ev;
}

function complete(s, now, opts){
  opts = opts || {};
  ensureSessionCollections(s);
  if(s.deferredSteps.length) return; /* P1-04 仍欠判：禁止结算/日记/群复盘 */
  if(s.completedAt) return; /* 同一次完成只结算一次（复习卡与日记都不重复） */
  if(s.runCompletedAt && !s.completedAt) return;
  var L = lessonOf(s);
  var scope = runKpsOf(s);
  /* 跨短课累计覆盖范围：最后一个剩余点走完才把整章标完成。 */
  s.coveredKpIds = normalizeCovered(L, (s.coveredKpIds || []).concat(scope.map(function(kp){ return kp.id; })));
  var full = s.coveredKpIds.length === (L.kps || []).length;
  s.runCompletedAt = now;
  s.runStatus = "completed";
  s.pausedAt = 0;
  s.pausePoint = null;
  s.phase = "done";
  var lastKp = scope[scope.length - 1];
  s.stepIndex = lastKp ? lastKp.steps.length - 1 : 0;
  /* 本次短课结束不等于整章完成：只有范围覆盖整课才写 completedAt。 */
  if(full) s.completedAt = now;
  s.settlementEventId = settlementEventId(s, now);
  s.afterCard = buildAfterCard(s, now);
  /* 短课结束不清掉既有复习；只为本次范围补缺失的卡，其他课的排期保持。 */
  scope.forEach(function(kp){ ensureReviewCard(s, L, kp, now); });
  if(!full){
    /* 课次已结束但整章未完：不冒充完成日记/复盘，留给下次续课。 */
    s.diary = { completedAt: now, at: now, status: "paused-run", entryId: "", source: "", eventId: s.settlementEventId };
    return;
  }
  if(opts.skipDiary){
    /* 习惯最后一个里程碑已同步写入里程碑日记：完成日不再排第二篇。 */
    s.diary = {
      completedAt: now, at: now,
      status: opts.diaryId ? "written" : "failed",
      entryId: opts.diaryId || "",
      source: "habit",
      writtenAt: opts.diaryId ? now : 0,
      eventId: s.settlementEventId
    };
  } else {
    s.diary = { completedAt: now, at: now, status: "pending", entryId: "", source: "", eventId: s.settlementEventId };
    queueDiary(L.id, now);
  }
  /* v13：课后群聊复盘与日记同位排队；开关/无群聊在队列里判定，不阻塞完成。 */
  if(L.goalType !== "habit") queueReviewChat(L.id, now);
  /* v10：创作陪练完成后先落模板考官点评，LLM 可用时异步替换。 */
  if(L.goalType === "creative") queueCritique(L.id, now);
}

/* P1-04 纯游标移动：只动 kpIndex/stepIndex/phase，不写 derived/建卡/complete。
 * advance（过关）与 deferStudyStep（换点）共用；跳过已通过且未挂起的步。 */
function moveCursor(s){
  var kps = runKpsOf(s);
  ensureSessionCollections(s);
  var guard = 0;
  while(guard++ < 200){
    var kp = kps[s.kpIndex];
    if(!kp) return null;
    if(s.stepIndex + 1 < kp.steps.length){
      s.stepIndex++;
    } else if(s.kpIndex + 1 < kps.length){
      s.kpIndex++;
      s.stepIndex = 0;
    } else return null;
    s.phase = "ask";
    var cur = currentStep(s);
    var deferred = s.deferredSteps.some(function(d){ return d.stepId === cur.id; });
    if(s.passedStepIds.indexOf(cur.id) < 0 || deferred) return cur;
  }
  return null;
}
function advance(s, now){
  var L = lessonOf(s);
  var kps = runKpsOf(s);
  var kp = currentKp(s);
  var ks = s.kps[kp.id];
  ensureSessionCollections(s);
  try{ noteActivity(s.lessonId, 1, now); }catch(e){ /* 活动统计失败不影响判分 */ }
  var lastStep = s.stepIndex + 1 >= kp.steps.length;
  var kpDeferred = s.deferredSteps.some(function(d){ return d.kpId === kp.id; });
  if(lastStep && !kpDeferred){
    ks.state = ks.explained ? "hinted" : "derived";
    /* P0-07：单个 KP 走完就入复习队列，不等整章 complete；重复推进不重复建卡。 */
    ensureReviewCard(s, L, kp, now);
  }
  var movedTo = moveCursor(s);
  if(movedTo){
    var nks = s.kps[currentKp(s).id];
    if(nks){ nks.hints = 0; if(nks.state !== "derived" && nks.state !== "hinted") nks.state = "asking"; }
    s.lastExplain = null;
    return { kpDone: lastStep, lessonDone: false };
  }
  if(s.deferredSteps.length){
    /* 全部走过但仍欠判：已浏览待判，暂停保存，不结算。 */
    s.phase = "done";
    s.pausedAt = now;
    s.runStatus = "paused";
    s.pausePoint = { kpId: kp.id, stepId: currentStep(s).id, kpIndex: s.kpIndex,
      stepIndex: s.stepIndex, phase: "done", prompt: "已浏览，待判 " + s.deferredSteps.length };
    return { kpDone: true, lessonDone: false, browsed: true };
  }
  complete(s, now);
  return { kpDone: true, lessonDone: true };
}
/* P1-04 换点：仅开放题（ask/verify），跳过不产生正确证据、不清原答、不计掌握。 */
function deferStudyStep(lessonId, now, opts){
  now = now == null ? Date.now() : now;
  opts = opts || {};
  var s = readSession(lessonId || readActiveId());
  if(!s) return { ok: false, error: "课程进度不存在。" };
  ensureSessionCollections(s);
  if(runDone(s)) return { ok: false, error: "本次课已经结束。" };
  if(s.phase === "done") return { ok: false, error: "已浏览完，请从待补列表回某一问。" };
  if(s.phase === "exam" || s.exam) return { ok: false, error: "考官变式题不能换点。" };
  if(ext.judgeLocks && ext.judgeLocks[attemptKeyOf(s)]) return { ok: false, error: "判分进行中，等结果回来再换点。" };
  var L = lessonOf(s);
  var kp = currentKp(s), step = currentStep(s);
  if(!kp || !step) return { ok: false, error: "当前没有可换的题。" };
  if(opts.kpId && opts.kpId !== kp.id) return { ok: false, error: "页面已不在这一问，请刷新后再换点。" };
  if(opts.stepId && opts.stepId !== step.id) return { ok: false, error: "页面已不在这一问，请刷新后再换点。" };
  var rule = (s.phase === "verify" && step.verify) ? step.verify.expect : step.expect;
  if(!rule || rule.type !== "open") return { ok: false, error: "只有开放题可以先换下一问；这道题有确定答案。" };
  var latest = null;
  (s.evidence || []).forEach(function(e){
    if(e && e.stepId === step.id && e.kpId === kp.id) latest = e;
  });
  var exists = s.deferredSteps.some(function(d){ return d.kpId === kp.id && d.stepId === step.id; });
  if(!exists){
    s.deferredSteps.push({
      kpId: kp.id, kpTitle: kp.title, stepId: step.id,
      kpIndex: s.kpIndex, stepIndex: s.stepIndex,
      phase: s.phase === "verify" ? "verify" : "ask",
      lessonRunId: s.lessonRunId, kpVersion: parseInt(L.kpVersion, 10) || 0,
      attemptId: latest ? String(latest.attemptId || "") : "", at: now
    });
  }
  var movedTo = moveCursor(s);
  var browsed = false;
  if(!movedTo){
    browsed = true;
    s.phase = "done";
    s.pausedAt = now;
    s.runStatus = "paused";
    s.pausePoint = { kpId: kp.id, stepId: step.id, kpIndex: s.kpIndex, stepIndex: s.stepIndex,
      phase: "done", prompt: "已浏览，待判 " + s.deferredSteps.length };
  } else {
    s.lastExplain = null;
    var nks = s.kps[currentKp(s).id];
    if(nks && nks.state !== "derived" && nks.state !== "hinted") nks.state = "asking";
  }
  var w = save(s);
  return { ok: true, browsed: browsed, deferred: clone(s.deferredSteps),
    deferredCount: s.deferredSteps.length, state: s, durableSaved: w.durableSaved,
    prompt: browsed ? "已浏览，待判 " + s.deferredSteps.length : currentPrompt(s),
    feedback: browsed
      ? "已浏览，待判 " + s.deferredSteps.length + "。配好模型后从待补列表回某一问补答；原答都留着。"
      : "先换下一问。这一问已进待补列表，原答保留，不算通过。" };
}
function resumeDeferredStep(lessonId, kpId, stepId, now){
  now = now == null ? Date.now() : now;
  var s = readSession(lessonId || readActiveId());
  if(!s) return { ok: false, error: "课程进度不存在。" };
  ensureSessionCollections(s);
  var d = s.deferredSteps.filter(function(x){
    return (!kpId || x.kpId === kpId) && (!stepId || x.stepId === stepId);
  })[0];
  if(!d) return { ok: false, error: "待补列表里没有这一问。" };
  if(d.lessonRunId && d.lessonRunId !== s.lessonRunId)
    return { ok: false, error: "这一问属于上一次课次，不能在当前课次补答。" };
  var kps = runKpsOf(s);
  var ki = -1;
  kps.forEach(function(k, i){ if(k.id === d.kpId) ki = i; });
  if(ki < 0) return { ok: false, error: "这一问不在本次课次范围内。" };
  var si = -1;
  (kps[ki].steps || []).forEach(function(st, i){ if(st.id === d.stepId) si = i; });
  if(si < 0) return { ok: false, error: "这一问的步骤已经不存在。" };
  s.kpIndex = ki;
  s.stepIndex = si;
  s.phase = d.phase === "verify" ? "verify" : "ask";
  s.pausedAt = 0;
  s.pausePoint = null;
  if(!runDone(s)) s.runStatus = "active";
  s.activeSince = now;
  var w = save(s);
  return { ok: true, state: s, durableSaved: w.durableSaved, prompt: currentPrompt(s),
    deferred: clone(s.deferredSteps) };
}
function returnToAsk(lessonId, now){
  now = now == null ? Date.now() : now;
  var s = readSession(lessonId || readActiveId());
  if(!s) return { ok: false, error: "课程进度不存在。" };
  ensureSessionCollections(s);
  if(s.phase === "verify"){
    s.phase = "ask";
    var w = save(s);
    return { ok: true, state: s, durableSaved: w.durableSaved, prompt: currentPrompt(s) };
  }
  if(s.deferredSteps.length) return resumeDeferredStep(lessonId, null, null, now);
  return { ok: false, error: "当前已经在原问。" };
}

function unfinishedLesson(){
  var best = null;
  lessonList().forEach(function(L){
    if(!L.kps || !L.kps.length) return;
    if(L.goalType === "habit") return; /* 习惯有自己的每日打卡提醒，不混进「未完课程」 */
    var s = readSession(L.id);
    if(!s || s.completedAt) return;
    var remaining = remainingKpsOf(s);
    if(s.runCompletedAt && !remaining.length) return;
    var p = progress(s);
    /* 首问未答也算续课：只要本次 run 已开始，就不再按 done>0 过滤。 */
    var at = parseInt(s.updatedAt, 10) || parseInt(s.startedAt, 10) || 0;
    if(best && at <= best.updatedAt) return;
    best = {
      id: L.id,
      title: L.title,
      builtin: !!L.builtin,
      done: p.done,
      total: p.total,
      pct: p.pct,
      paused: !!s.pausedAt || s.runStatus === "paused",
      runCompleted: !!s.runCompletedAt,
      remaining: remaining.length,
      stepId: (s.pausePoint && s.pausePoint.stepId) || "",
      updatedAt: at
    };
  });
  return best;
}

/* ---------- P0-08：确定性今日切片（只读）与恢复选择 ---------- */
function clampMinutes(n, max){ return Math.max(1, Math.min(Math.max(1, max || DEFAULT_MINUTE_BUDGET), parseInt(n, 10) || 0)); }
function planRevisionOf(parts){ return revisionOf(parts.join("|")); }
function getTodaySlice(opts){
  opts = opts || {};
  var now = opts.now == null ? Date.now() : opts.now;
  var minuteBudget = Math.max(5, parseInt(opts.minuteBudget, 10) || DEFAULT_MINUTE_BUDGET);
  var reviewBudget = Math.max(0, opts.reviewBudget == null ? REVIEW_DAILY_BUDGET : parseInt(opts.reviewBudget, 10) || 0);
  var dayKey = studyDayKey(now);
  var openLessons = [], deferredTasks = [], habitTasks = [];
  var sessions = {};

  (lessonList() || []).forEach(function(L){
    if(!L || !L.kps || !L.kps.length) return;
    var s = readSession(L.id);
    if(!s) return;
    sessions[L.id] = s;
    var tutorName = String(tutorPersonaFor(L).name || "吴用");
    var tutor = { name: tutorName, key: courseTutorId(L) || ("default|" + tutorName) };
    if(L.goalType === "habit"){
      var h = habitStats(L.id, now);
      if(h.checkedToday) return;
      var ht = {
        taskId: "habit:" + L.id,
        kind: "habit",
        title: L.title,
        tutor: tutor,
        target: { courseId: L.id, lessonId: L.id, lessonRunId: s.lessonRunId || "" },
        dueLocalDate: dayKey,
        priority: s.deferredUntil > now ? 10 : 70,
        reason: "今日打卡",
        status: s.deferredUntil > now ? "deferred" : "open",
        revision: planRevisionOf([L.id, s.lessonRunId || "", s.updatedAt || 0, s.deferredUntil || 0]),
        estimatedMinutes: 2,
        streak: h.streak || 0
      };
      if(ht.status === "deferred") deferredTasks.push(ht); else habitTasks.push(ht);
      return;
    }
    if(s.completedAt) return;
    var remaining = remainingKpsOf(s);
    if(s.runCompletedAt && !remaining.length) return;
    var p = progress(s);
    var paused = !!(s.pausedAt || s.runStatus === "paused");
    var defer = parseInt(s.deferredUntil, 10) || 0;
    var kp = currentKp(s) || (runKpsOf(s)[0] || null);
    var step = currentStep(s) || (kp && kp.steps && kp.steps[0]) || null;
    var task = {
      taskId: "lesson:" + L.id + ":" + String(s.lessonRunId || ""),
      kind: "lesson",
      title: L.title,
      tutor: tutor,
      target: {
        courseId: L.id, lessonId: L.id, lessonRunId: s.lessonRunId || "",
        kpId: (s.pausePoint && s.pausePoint.kpId) || (kp ? kp.id : ""),
        stepId: (s.pausePoint && s.pausePoint.stepId) || (step ? step.id : ""),
        phase: (s.pausePoint && s.pausePoint.phase) || s.phase || "ask"
      },
      dueLocalDate: dayKey,
      priority: defer > now ? 10 : (paused ? 90 : (p.done === 0 ? 80 : 85)),
      reason: defer > now
        ? "已顺延到 " + studyDayKey(defer) + "，链接仍可回到这一问"
        : (paused ? "停在上次那一问，接着继续" : (p.done === 0 ? "还没答第一问，从这里接着" : "继续未完成的一节")),
      status: defer > now ? "deferred" : "open",
      deferredUntil: defer,
      done: p.done, total: p.total, pct: p.pct,
      revision: planRevisionOf([L.id, s.lessonRunId || "", s.updatedAt || 0, p.done, p.total, (s.selectedKpIds || []).join(",")]),
      estimatedMinutes: clampMinutes(Math.ceil(Math.max(1, p.total - p.done) * 1.5), minuteBudget)
    };
    if(task.status === "deferred") deferredTasks.push(task); else openLessons.push(task);
  });

  var due = dueReviewCards(now), seenKp = {}, uniqueDue = [];
  due.forEach(function(c){
    /* 课堂同点多卡仍只出一个任务；手写卡没有知识点，错题卡按错题条目分别保留。 */
    var key = c.source === "manual" ? (c.lessonId + "|manual|" + c.id)
      : (c.source === "mistake" ? (c.lessonId + "|mistake|" + (c.retryOf || c.id)) : (c.lessonId + "|" + c.kpId));
    if(seenKp[key]) return;
    seenKp[key] = 1;
    uniqueDue.push(c);
  });
  var reviewTasks = uniqueDue.map(function(c){
    var L = lessonById(c.lessonId) || { id: c.lessonId, title: c.lessonTitle };
    var s = sessions[c.lessonId] || readSession(c.lessonId) || {};
    var tutorName = c.tutorName || String(tutorPersonaFor(L).name || "吴用");
    var priorMiss = c.lastResult === "wrong" || c.lastResult === "partial" || c.lastGrade === "forgot";
    return {
      taskId: "review:" + c.lessonId + ":" + c.id,
      kind: "review",
      title: c.kpTitle,
      lessonTitle: c.lessonTitle,
      tutor: { name: tutorName, key: courseTutorId(L) || ("default|" + tutorName) },
      target: {
        courseId: c.lessonId, lessonId: c.lessonId, lessonRunId: c.lessonRunId || "",
        reviewId: c.id, kpId: c.kpId
      },
      dueLocalDate: studyDayKey(c.due),
      priority: priorMiss ? 100 : 60,
      reason: priorMiss ? "上次没接住，今天再验一次" : (c.due < dayStart(now) ? "逾期复习" : "到期复习"),
      status: "open",
      revision: planRevisionOf([c.lessonId, c.id, c.kpId, c.interval, c.due, s.updatedAt || 0]),
      estimatedMinutes: 1,
      _servedAt: parseInt(s.updatedAt, 10) || parseInt(c.lastReviewAt, 10) || 0,
      _due: c.due
    };
  });
  /* 复习预算全局共享：按课程轮转，先比较上一次服务时间，保证两课都能排进。 */
  var groups = {};
  reviewTasks.sort(function(a, b){
    if(a.priority !== b.priority) return b.priority - a.priority;
    if(a._servedAt !== b._servedAt) return a._servedAt - b._servedAt;
    if(a._due !== b._due) return a._due - b._due;
    return a.taskId < b.taskId ? -1 : (a.taskId > b.taskId ? 1 : 0);
  });
  reviewTasks.forEach(function(t){
    var k = t.target.courseId;
    (groups[k] = groups[k] || []).push(t);
  });
  var groupKeys = Object.keys(groups).sort(function(a, b){
    var sa = groups[a][0] ? groups[a][0]._servedAt : 0;
    var sb = groups[b][0] ? groups[b][0]._servedAt : 0;
    if(sa !== sb) return sa - sb;
    return a < b ? -1 : (a > b ? 1 : 0);
  });
  var plannedReviews = [], round = 0;
  while(plannedReviews.length < reviewBudget){
    var added = false;
    for(var gi = 0; gi < groupKeys.length && plannedReviews.length < reviewBudget; gi++){
      var arr = groups[groupKeys[gi]];
      if(arr[round]){ plannedReviews.push(arr[round]); added = true; }
    }
    if(!added) break;
    round++;
  }

  var tasks = [];
  openLessons.forEach(function(t){ tasks.push(t); });
  habitTasks.forEach(function(t){ tasks.push(t); });
  reviewTasks.forEach(function(t){ tasks.push(t); });
  deferredTasks.forEach(function(t){ tasks.push(t); });
  tasks.sort(function(a, b){
    if(a.status !== b.status) return a.status === "open" ? -1 : 1;
    if(a.priority !== b.priority) return b.priority - a.priority;
    return a.taskId < b.taskId ? -1 : (a.taskId > b.taskId ? 1 : 0);
  });
  var planned = openLessons.concat(habitTasks, plannedReviews).sort(function(a, b){
    if(a.priority !== b.priority) return b.priority - a.priority;
    if(a.kind !== b.kind) return a.kind === "lesson" ? -1 : (b.kind === "lesson" ? 1 : 0);
    return a.taskId < b.taskId ? -1 : (a.taskId > b.taskId ? 1 : 0);
  });
  var clean = function(t){
    var o = {};
    Object.keys(t).forEach(function(k){ if(k.charAt(0) !== "_") o[k] = t[k]; });
    return o;
  };
  var openCount = openLessons.length + habitTasks.length + reviewTasks.length;
  var sliceOut = {
    now: now, dayKey: dayKey, minuteBudget: minuteBudget, reviewBudget: reviewBudget,
    tasks: tasks.map(clean),
    planned: planned.map(clean),
    shown: planned.slice(0, TODAY_DISPLAY_MAX).map(clean),
    deferred: deferredTasks.map(clean),
    total: openCount,
    backlog: openCount,
    hidden: Math.max(0, openCount - Math.min(TODAY_DISPLAY_MAX, planned.length)),
    reviewsDue: uniqueDue.length,
    reviewsPlanned: plannedReviews.length,
    reviewsRemaining: Math.max(0, uniqueDue.length - plannedReviews.length),
    revision: planRevisionOf(tasks.map(function(t){ return t.taskId + ":" + t.status + ":" + t.revision; }))
  };
  /* P1-r2：接受过的今日重规划只裁剪首页路线，不改课程进度、掌握或复习 due。 */
  return applyPlanToSlice(sliceOut, now, opts);
}
function deferLesson(lessonId, days, now){
  now = now == null ? Date.now() : now;
  var id = String(lessonId || "");
  var s = readSession(id);
  if(!s) return { ok: false, error: "课程进度不存在。" };
  var until = reviewDueAt(now, Math.max(1, Math.min(30, parseInt(days, 10) || 1)));
  s.deferredUntil = until;
  var w = save(s);
  return { ok: w.ok, durableSaved: w.durableSaved, deferredUntil: until, error: w.error || null };
}
function clearDefer(lessonId, now){
  var id = String(lessonId || "");
  var s = readSession(id);
  if(!s) return { ok: false, error: "课程进度不存在。" };
  s.deferredUntil = 0;
  var w = save(s);
  return { ok: w.ok, durableSaved: w.durableSaved, error: w.error || null };
}
function deferReview(lessonId, reviewId, now){
  now = now == null ? Date.now() : now;
  var s = readSession(lessonId);
  if(!s) return { ok: false, error: "课程进度不存在。" };
  var card = (s.reviews || []).filter(function(r){ return r.id === reviewId && r.status === "pending"; })[0];
  if(!card) return { ok: false, error: "复习卡不存在或已完成。" };
  card.due = reviewDueAt(now, 1);
  card.lastDeferredAt = now;
  var w = save(s);
  return { ok: w.ok, durableSaved: w.durableSaved, due: card.due, error: w.error || null };
}
function shrinkLessonScope(lessonId, ids, now){
  return setRunScope(lessonId, ids, now);
}
function reopenLesson(lessonId, now){
  now = now == null ? Date.now() : now;
  var L = lessonById(String(lessonId || ""));
  if(!L || !L.kps || !L.kps.length) return null;
  return start(now, L.id);
}

/* ---------- P0-06：掌握等级由证据导出，不从布尔状态冒充 ---------- */
function masteryStateOf(s, L, kpId, now){
  if(!s || !L || !kpId) return "new";
  var x = (s.kps && s.kps[kpId]) || {};
  var curVer = parseInt(s.kpVersion, 10) || 0;
  /* P0-r1：只认本课次当前知识点版本的证据；重抽后旧版本的 correct 不参与掌握。
   * 旧档没有 kpVersion 字段时按 0 兼容，跨版本证据明确拒绝。 */
  var ev = (s.evidence || []).filter(function(e){
    if(!e || e.kpId !== kpId) return false;
    if(e.kpVersion != null && parseInt(e.kpVersion, 10) !== curVer) return false;
    return true;
  });
  var classroom = ev.filter(function(e){
    return e.verdict === "correct" && e.mode === "self" && e.independent === true
      && !e.wasExplained && !(parseInt(e.hintLevel, 10) > 0) && e.ts;
  });
  var reviewed = ev.filter(function(e){
    return e.verdict === "correct" && e.independent === true
      && (e.mode === "review" || e.evidenceType === "review") && e.ts;
  });
  /* 隔日独立：复习必须发生在这条课堂证据之后，且本地日期更晚。
   * 只比日期不够——倒序日期/补录的旧复习不能反向证明掌握。 */
  var mastered = classroom.some(function(c){
    return reviewed.some(function(r){
      return (parseInt(r.ts, 10) || 0) > (parseInt(c.ts, 10) || 0)
        && studyDayKey(r.ts) !== studyDayKey(c.ts);
    });
  });
  if(mastered) return "mastered";
  if(classroom.length) return "classroom";
  var due = (s.reviews || []).some(function(r){ return r && r.kpId === kpId && r.status === "pending" && !r.suspended && r.due <= (now || Date.now()); });
  if(due) return "review";
  if(x.state === "derived") return (x.explained || (parseInt(x.hints, 10) || 0) > 0) ? "taught" : "historical";
  return x.state || "new";
}
function masteryOf(lessonId, kpId, now){
  var L = lessonById(lessonId);
  var s = L ? readSession(lessonId) : null;
  return masteryStateOf(s, L, kpId, now);
}

function masteryLabelOf(state){ return MASTERY_LABELS[state] || STATE_LABELS[state] || String(state || ""); }
function masteredCount(){
  var n = 0;
  var now = Date.now();
  lessonList().forEach(function(L){
    if(!L.kps || !L.kps.length) return;
    var s = readSession(L.id);
    if(!s) return;
    L.kps.forEach(function(kp){
      if(masteryStateOf(s, L, kp.id, now) === "mastered") n++;
    });
  });
  return n;
}
function todayStudy(now){
  now = now == null ? Date.now() : now;
  var cards = dueReviewCards(now);
  var week = weekStats(now);
  /* v10：目标口径适配——三类目标仍算课程，但聚合卡单列数量与习惯今日状态。 */
  var goals = { total: 0, creative: 0, prep: 0, habit: 0 };
  var habit = null;
  (lessonList() || []).forEach(function(L){
    if(!L || !GOAL_TYPES[L.goalType]) return;
    if(!L.kps || !L.kps.length) return;
    goals.total++;
    goals[L.goalType]++;
    if(L.goalType === "habit" && !habit){
      var h = habitStats(L.id, now);
      if(!h.checkedToday) habit = { id: L.id, title: L.title, streak: h.streak, today: h.today };
    }
  });
  return {
    at: now,
    due: cards.length,
    unfinished: unfinishedLesson(),
    weekDays: week.days,
    weekSteps: week.steps,
    mastered: masteredCount(),
    courses: lessonList().length,
    goals: goals,
    habit: habit
  };
}

/* ---------- v6：主动消息用的同修状态摘要（纯读，不切课、不写存储） ----------
 * 到期复习张数 / 最近一门未完课程（名 + 第几步）/ 连续学习天数 / 今日是否已学。
 * 没有 localStorage 或存储为空时返回空摘要，不抛错。 */
function dayStart(ts){
  var d = new Date(ts == null ? Date.now() : ts);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}
function prevDayStart(ts){
  var d = new Date(ts == null ? Date.now() : ts);
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() - 1);
  return d.getTime();
}
function dayHasStudy(a, key){
  var day = a && a.days ? a.days[key] : null;
  if(!day || typeof day !== "object") return false;
  var n = 0;
  Object.keys(day).forEach(function(id){ n += parseInt(day[id], 10) || 0; });
  return n > 0;
}
/* 连续学习：今日已学则从今日倒数；今日未学但昨日学过，连续纪录仍算延续。 */
function studyStreak(now, acts){
  now = now == null ? Date.now() : now;
  var a = acts || activity();
  var cursor = dayStart(now);
  if(!dayHasStudy(a, studyDayKey(cursor))) cursor = prevDayStart(now);
  var n = 0;
  while(n < 3650 && dayHasStudy(a, studyDayKey(cursor))){
    n++;
    cursor = prevDayStart(cursor);
  }
  return n;
}
function dueSummary(now){
  now = now == null ? Date.now() : now;
  var due = 0;
  try{ due = dueReviewCards(now).length; }catch(e){ due = 0; }
  var un = null;
  try{ un = unfinishedLesson(); }catch(e){ un = null; }
  var a = activity();
  var today = dayHasStudy(a, studyDayKey(now));
  var streak = 0;
  try{ streak = studyStreak(now, a); }catch(e){ streak = 0; }
  var unfinished = null;
  if(un && un.id){
    var done = Math.max(0, parseInt(un.done, 10) || 0);
    var total = Math.max(0, parseInt(un.total, 10) || 0);
    unfinished = {
      id: un.id,
      title: un.title || "",
      builtin: !!un.builtin,
      done: done,
      total: total,
      pct: Math.max(0, parseInt(un.pct, 10) || 0),
      step: total ? Math.min(total, done) : done
    };
  }
  /* v10：习惯目标的今日打卡提醒（复用 v6 heartbeat 通道，不另开提醒）。 */
  var habit = null;
  try{
    (lessonList() || []).forEach(function(L){
      if(habit || !L || L.goalType !== "habit" || !L.kps || !L.kps.length) return;
      if(!readSession(L.id)) return; /* 没开过的习惯先不提醒，避免新建即催 */
      var h = habitStats(L.id, now);
      if(!h.checkedToday)
        habit = { id: L.id, title: L.title, streak: h.streak, longest: h.longest, total: h.total };
    });
  }catch(e){ habit = null; }
  return {
    at: now,
    due: due,
    unfinished: unfinished,
    streak: streak,
    todayStudied: today,
    habit: habit,
    hasData: due > 0 || !!unfinished || streak > 0 || today || !!habit
  };
}

/* ---------- 动态计划：偏差建议 / 接受重规划 / 中断恢复 ---------- */
function normalizePlan(p){
  p = (p && typeof p === "object" && !Array.isArray(p)) ? p : {};
  var rec = (p.recovery && typeof p.recovery === "object" && !Array.isArray(p.recovery)) ? p.recovery : null;
  return {
    version: 1,
    revision: String(p.revision || ""),
    minuteBudget: Math.max(5, Math.min(120, parseInt(p.minuteBudget, 10) || DEFAULT_MINUTE_BUDGET)),
    dayKey: String(p.dayKey || ""),
    todayLimit: Math.max(0, Math.min(TODAY_DISPLAY_MAX, parseInt(p.todayLimit, 10) || 0)),
    deferTaskIds: Array.isArray(p.deferTaskIds) ? p.deferTaskIds.map(String).slice(0, 20) : [],
    acceptedAt: parseInt(p.acceptedAt, 10) || 0,
    lastProposalAt: parseInt(p.lastProposalAt, 10) || 0,
    lastVisit: parseInt(p.lastVisit, 10) || 0,
    interruptedAt: parseInt(p.interruptedAt, 10) || 0,
    daysAway: Math.max(0, parseInt(p.daysAway, 10) || 0),
    recovery: rec ? {
      acceptedAt: parseInt(rec.acceptedAt, 10) || 0,
      dayKey: String(rec.dayKey || ""),
      taskIds: Array.isArray(rec.taskIds) ? rec.taskIds.map(String).slice(0, 4) : []
    } : null
  };
}
function readPlan(){
  try{
    var raw = rawGetKey(PLAN_KEY);
    if(!raw) return normalizePlan(null);
    return normalizePlan(JSON.parse(raw));
  }catch(e){ return normalizePlan(null); }
}
function writePlan(p){
  var disk = readStoredKey(PLAN_KEY);
  if(!disk.ok) return disk;
  if(disk.raw != null){
    try{ var old = JSON.parse(disk.raw); if(!old || typeof old !== "object" || Array.isArray(old)) throw Error("plan shape"); }
    catch(e){ backupCorrupt(PLAN_KEY, disk.raw, "plan-json"); return { ok: false, durableSaved: false, error: "学习计划损坏，未写入，请先导出恢复。" }; }
  }
  var w = writeKey(PLAN_KEY, JSON.stringify(normalizePlan(p)));
  return w;
}
function studyVisit(now){
  now = now == null ? Date.now() : now;
  var disk = readStoredKey(PLAN_KEY);
  if(!disk.ok) return disk;
  var p;
  try{
    var parsed = disk.raw === null ? {} : JSON.parse(disk.raw);
    if(!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw Error("plan");
    p = normalizePlan(parsed);
  }catch(e){
    return { ok: false, durableSaved: false, error: "学习计划解析失败，已跳过访问记录" };
  }
  var daysAway = p.lastVisit ? Math.max(0, Math.floor((dayStart(now) - dayStart(p.lastVisit)) / DAY)) : 0;
  if(daysAway >= 7){
    /* 每次新的 ≥7 天中断都覆盖旧记录，避免恢复页一直显示上一次的天数。 */
    p.interruptedAt = now;
    p.daysAway = daysAway;
  } else if(p.interruptedAt && p.recovery && p.recovery.dayKey && p.recovery.dayKey !== studyDayKey(now)){
    /* 接受过恢复后，下一次跨日到访结束横幅；未接受则保留提示。 */
    p.interruptedAt = 0;
    p.daysAway = 0;
    p.recovery = null;
  }
  p.lastVisit = now;
  var w = writePlan(p);
  return { ok: w.ok, error: w.error, daysAway: daysAway, interrupted: !!p.interruptedAt, durableSaved: w.durableSaved };
}
function dayKeyToTs(key){
  var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(key || ""));
  if(!m) return 0;
  return new Date(parseInt(m[1], 10), parseInt(m[2], 10) - 1, parseInt(m[3], 10)).getTime();
}
function planDeviation(now, opts){
  now = now == null ? Date.now() : now;
  opts = opts || {};
  var slice = getTodaySlice({ now: now, minuteBudget: opts.minuteBudget, reviewBudget: opts.reviewBudget, ignorePlan: true });
  var p = readPlan();
  var today = dayStart(now);
  var backlog = 0, overdueDays = 0, openTasks = 0;
  (slice.tasks || []).forEach(function(t){
    if(!t || t.status !== "open") return;
    openTasks++;
    backlog += Math.max(1, parseInt(t.estimatedMinutes, 10) || 1);
    if(t.kind === "review" && t.dueLocalDate){
      var d = dayKeyToTs(t.dueLocalDate);
      var dd = d ? Math.floor((today - d) / DAY) : 0;
      if(dd > overdueDays) overdueDays = dd;
    }
  });
  var daily = p.minuteBudget || slice.minuteBudget || DEFAULT_MINUTE_BUDGET;
  var needs = overdueDays >= 3 || backlog >= 2 * daily;
  var revision = planRevisionOf(["p1plan", slice.dayKey, overdueDays, backlog, openTasks, daily, slice.revision]);
  return {
    behindDays: overdueDays, backlogMinutes: backlog, openTasks: openTasks,
    dailyMinutes: daily, needsReplan: needs,
    reason: overdueDays >= 3 ? "已经落后 " + overdueDays + " 天"
      : (backlog >= 2 * daily ? "积压约 " + backlog + " 分钟，达到两倍日量" : ""),
    revision: revision, dayKey: slice.dayKey,
    tasks: (slice.tasks || []).filter(function(t){ return t && t.status === "open"; }).slice(0, 8).map(function(t){
      return { taskId: t.taskId, kind: t.kind, title: t.title, estimatedMinutes: t.estimatedMinutes, priority: t.priority };
    })
  };
}
function proposalFromDeviation(dev, now){
  var p = readPlan();
  var defers = (dev.tasks || []).filter(function(t){ return (t.priority || 0) < 85; })
    .map(function(t){ return t.taskId; }).slice(0, 6);
  return {
    revision: dev.revision,
    action: dev.behindDays >= 3 ? "reschedule" : "reduce",
    dayKey: dev.dayKey,
    reason: dev.reason || "按当前余量只保留一件事",
    minuteBudget: Math.max(5, Math.min(p.minuteBudget || DEFAULT_MINUTE_BUDGET, 15)),
    todayLimit: 1,
    deferTaskIds: defers,
    behindDays: dev.behindDays,
    backlogMinutes: dev.backlogMinutes,
    cooldownMinutes: 360
  };
}
function proposePlanChange(now, opts){
  now = now == null ? Date.now() : now;
  opts = opts || {};
  var dev = planDeviation(now, opts);
  var p = readPlan();
  if(!dev.needsReplan) return { ok: true, needsReplan: false, deviation: dev, proposal: null };
  var proposal = proposalFromDeviation(dev, now);
  if(p.lastProposalAt && now < p.lastProposalAt + 360 * 60 * 1000){
    return { ok: true, needsReplan: true, cooldown: true,
      nextAt: p.lastProposalAt + 360 * 60 * 1000, deviation: dev, proposal: proposal };
  }
  p.lastProposalAt = now;
  var w = writePlan(p);
  return { ok: true, needsReplan: true, proposal: proposal, deviation: dev, durableSaved: w.durableSaved };
}
function acceptPlan(revision, now){
  now = now == null ? Date.now() : now;
  var dev = planDeviation(now);
  if(!dev.needsReplan) return { ok: false, error: "当前没有需要重规划的偏差。", deviation: dev };
  if(String(revision || "") !== dev.revision)
    return { ok: false, conflict: true, revision: dev.revision,
      error: "计划已经变化，请重新预览影响再接受。" };
  var proposal = proposalFromDeviation(dev, now);
  var p = readPlan();
  var prev = p.revision;
  p.revision = planRevisionOf(["plan", proposal.revision, now, prev || "0"]);
  p.dayKey = proposal.dayKey;
  p.todayLimit = proposal.todayLimit;
  p.minuteBudget = proposal.minuteBudget;
  p.deferTaskIds = proposal.deferTaskIds.slice();
  p.acceptedAt = now;
  p.lastProposalAt = now;
  /* 接受重规划只改今日路线，不触碰掌握、证据或课程进度。 */
  var w = writePlan(p);
  return { ok: w.ok, plan: clone(p), applied: proposal, durableSaved: w.durableSaved, error: w.error || null };
}
function clearPlan(now){
  now = now || Date.now();
  var p = readPlan();
  p.dayKey = "";
  p.todayLimit = 0;
  p.deferTaskIds = [];
  p.acceptedAt = now;
  p.revision = "";
  var w = writePlan(p);
  return { ok: w.ok, plan: clone(p), durableSaved: w.durableSaved, error: w.error || null };
}
function applyPlanToSlice(slice, now, opts){
  opts = opts || {};
  if(opts.ignorePlan) return slice;
  var p = readPlan();
  if(!p.dayKey || p.dayKey !== slice.dayKey || !p.todayLimit) return slice;
  var deferIds = {};
  (p.deferTaskIds || []).forEach(function(id){ deferIds[id] = true; });
  var dropped = slice.planned.filter(function(t){ return !!deferIds[t.taskId]; });
  if(!dropped.length) return slice;
  var droppedIds = {};
  dropped.forEach(function(t){ droppedIds[t.taskId] = true; });
  /* 顺延的任务在总待办里也要标成 deferred：链接仍回原处，可取消顺延。 */
  (slice.tasks || []).forEach(function(t){
    if(!t || t.status !== "open" || !droppedIds[t.taskId]) return;
    t.status = "deferred";
    t.reason = (t.reason || "") + "（按今日计划顺延）";
  });
  var deferredById = {};
  slice.deferred = slice.deferred || [];
  slice.deferred.forEach(function(t){ if(t && t.taskId) deferredById[t.taskId] = t; });
  dropped.forEach(function(t){
    t.status = "deferred";
    t.reason = (t.reason || "") + "（按今日计划顺延）";
    if(!deferredById[t.taskId]){ slice.deferred.push(t); deferredById[t.taskId] = t; }
  });
  (slice.tasks || []).forEach(function(t){
    if(t && t.status === "deferred" && !deferredById[t.taskId]){
      slice.deferred.push(t);
      deferredById[t.taskId] = t;
    }
  });
  slice.planned = slice.planned.filter(function(t){ return !droppedIds[t.taskId]; });
  slice.shown = slice.planned.slice(0, TODAY_DISPLAY_MAX);
  slice.planApplied = true;
  slice.planRevision = p.revision;
  return slice;
}
function recoveryPlan(now){
  now = now == null ? Date.now() : now;
  var p = readPlan();
  if(!p.interruptedAt) return { interrupted: false, daysAway: 0, tasks: [], accepted: false };
  var accepted = !!(p.recovery && p.recovery.dayKey === studyDayKey(now) && p.recovery.taskIds.length);
  var slice = getTodaySlice({ now: now, ignorePlan: true });
  /* planned 与 tasks 是同一任务的两次克隆，按 taskId 去重，避免两问诊断重复同一件。 */
  var seen = {}, pool = [];
  (slice.planned || []).concat(slice.tasks || []).forEach(function(t){
    if(!t || !t.taskId || !t.target || seen[t.taskId]) return;
    if(t.status && t.status !== "open") return;
    seen[t.taskId] = true;
    pool.push(t);
  });
  var tasks = pool.slice(0, 2).map(function(t){
    return { taskId: t.taskId, kind: t.kind, title: t.title, reason: t.reason, target: t.target };
  });
  return { interrupted: true, daysAway: p.daysAway || 7, tasks: tasks, accepted: accepted, at: p.interruptedAt };
}
function acceptRecovery(now){
  now = now == null ? Date.now() : now;
  var rec = recoveryPlan(now);
  if(!rec.interrupted) return { ok: false, error: "当前没有中断记录。" };
  var p = readPlan();
  p.recovery = { acceptedAt: now, dayKey: studyDayKey(now), taskIds: rec.tasks.map(function(t){ return t.taskId; }) };
  var w = writePlan(p);
  return { ok: w.ok, recovery: rec, durableSaved: w.durableSaved };
}
function planOverview(now){
  now = now == null ? Date.now() : now;
  var dev = planDeviation(now);
  var p = readPlan();
  var cooldownUntil = p.lastProposalAt ? p.lastProposalAt + 360 * 60 * 1000 : 0;
  return {
    plan: clone(p),
    deviation: dev,
    proposal: dev.needsReplan ? proposalFromDeviation(dev, now) : null,
    cooldownUntil: cooldownUntil > now ? cooldownUntil : 0,
    recovery: recoveryPlan(now),
    route: (getTodaySlice({ now: now }).planned || []).slice(0, 3).map(function(t){
      return { taskId: t.taskId, kind: t.kind, title: t.title, reason: t.reason, estimatedMinutes: t.estimatedMinutes, target: t.target };
    })
  };
}
ext.progressKey = progressKey;
ext.kpTemplate = kpTemplate;
ext.newLessonRunId = newLessonRunId;
ext.legacyLessonRunId = legacyLessonRunId;
ext.normalizeScope = normalizeScope;
ext.normalizeCovered = normalizeCovered;
ext.newSession = newSession;
ext.normalize = normalize;
ext.verifySessionJson = verifySessionJson;
ext.readSession = readSession;
ext.save = save;
ext.lessonDurable = lessonDurable;
ext.load = load;
ext.start = start;
ext.startLesson = startLesson;
ext.resume = resume;
ext.runKpsOf = runKpsOf;
ext.runDone = runDone;
ext.touchActive = touchActive;
ext.pause = pause;
ext.unpause = unpause;
ext.setRunScope = setRunScope;
ext.messagesOf = messagesOf;
ext.remainingKpsOf = remainingKpsOf;
ext.continueRemaining = continueRemaining;
ext.runInfo = runInfo;
ext.reset = reset;
ext.lessonOf = lessonOf;
ext.kpAt = kpAt;
ext.stepAt = stepAt;
ext.currentKp = currentKp;
ext.currentStep = currentStep;
ext.currentRule = currentRule;
ext.currentPrompt = currentPrompt;
ext.totalSteps = totalSteps;
ext.progress = progress;
ext.peekSession = peekSession;
ext.sessionsFor = sessionsFor;
ext.lessonProgress = lessonProgress;
ext.lessons = lessons;
ext.kpStateOf = kpStateOf;
ext.ensureSessionCollections = ensureSessionCollections;
ext.pushMessage = pushMessage;
ext.addAid = addAid;
ext.aidsOf = aidsOf;
ext.aidLevelOf = aidLevelOf;
ext.wasExplainedBefore = wasExplainedBefore;
ext.findAttemptEvidence = findAttemptEvidence;
ext.record = record;
ext.complete = complete;
ext.moveCursor = moveCursor;
ext.advance = advance;
ext.deferStudyStep = deferStudyStep;
ext.resumeDeferredStep = resumeDeferredStep;
ext.returnToAsk = returnToAsk;
ext.unfinishedLesson = unfinishedLesson;
ext.clampMinutes = clampMinutes;
ext.planRevisionOf = planRevisionOf;
ext.getTodaySlice = getTodaySlice;
ext.deferLesson = deferLesson;
ext.clearDefer = clearDefer;
ext.deferReview = deferReview;
ext.shrinkLessonScope = shrinkLessonScope;
ext.reopenLesson = reopenLesson;
ext.masteryStateOf = masteryStateOf;
ext.masteryOf = masteryOf;
ext.masteryLabelOf = masteryLabelOf;
ext.masteredCount = masteredCount;
ext.todayStudy = todayStudy;
ext.dayStart = dayStart;
ext.prevDayStart = prevDayStart;
ext.dayHasStudy = dayHasStudy;
ext.studyStreak = studyStreak;
ext.dueSummary = dueSummary;
ext.normalizePlan = normalizePlan;
ext.readPlan = readPlan;
ext.writePlan = writePlan;
ext.studyVisit = studyVisit;
ext.dayKeyToTs = dayKeyToTs;
ext.planDeviation = planDeviation;
ext.proposalFromDeviation = proposalFromDeviation;
ext.proposePlanChange = proposePlanChange;
ext.acceptPlan = acceptPlan;
ext.clearPlan = clearPlan;
ext.applyPlanToSlice = applyPlanToSlice;
ext.recoveryPlan = recoveryPlan;
ext.acceptRecovery = acceptRecovery;
ext.planOverview = planOverview;
})(typeof window !== "undefined" ? window : this);
