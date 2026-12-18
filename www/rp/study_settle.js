/* 同修引擎拆分（Step 1）：课后结算叶子域。
 * 提醒账本 / 周报 / 学习者画像 / 共读剧情提示。实现经 ND_STUDY._internal
 * 桥接 rp/study.js 内部函数与常量；对外仍由 rp/study.js 的薄委托导出，
 * 导出键集合与加载顺序保持不变。 */
(function(root){
"use strict";
var ND = root && root.ND_STUDY;
if(!ND || !ND._internal || !ND._internal.ext) return;
var I = ND._internal;
var ext = I.ext;
var PROFILE_MIN_KPS = I.PROFILE_MIN_KPS;
var PROFILE_NOTE_KEY = I.PROFILE_NOTE_KEY;
var PROFILE_RECENT_LIMIT = I.PROFILE_RECENT_LIMIT;
var PROFILE_STUCK_LIMIT = I.PROFILE_STUCK_LIMIT;
var REMINDER_CHANNEL = I.REMINDER_CHANNEL;
var REMINDER_KEEP = I.REMINDER_KEEP;
var REMINDER_KEY = I.REMINDER_KEY;
var REMIND_KEY = I.REMIND_KEY;
var REVIEW_GRADES = I.REVIEW_GRADES;
var TIME_SLOTS = I.TIME_SLOTS;
var TIME_SLOT_LABELS = I.TIME_SLOT_LABELS;
var activity = I.activity;
var answer = I.answer;
var callLLM = I.callLLM;
var clone = I.clone;
var dayHasStudy = I.dayHasStudy;
var getTodaySlice = I.getTodaySlice;
var kpStateOf = I.kpStateOf;
var lessonById = I.lessonById;
var lessonList = I.lessonList;
var llmStatus = I.llmStatus;
var markReviewDone = I.markReviewDone;
var masteryStateOf = I.masteryStateOf;
var personaPrompt = I.personaPrompt;
var progress = I.progress;
var rawDelKey = I.rawDelKey;
var rawGetKey = I.rawGetKey;
var rawSetKey = I.rawSetKey;
var readSession = I.readSession;
var resolvePurposeCfg = I.resolvePurposeCfg;
var reviewCount = I.reviewCount;
var reviews = I.reviews;
var revisionOf = I.revisionOf;
var store = I.store;
var studyDayKey = I.studyDayKey;
var studyStreak = I.studyStreak;
var tutorPersona = I.tutorPersona;
var weekStartTs = I.weekStartTs;
var weekStats = I.weekStats;
var writeKey = I.writeKey;

/* ---------- P0-10：提醒账本（同一自然日最多一条可行动同修消息） ----------
 * queued（只决策/模型已出文案）→ persisted（聊天历史写盘成功）→ acked（确认）。
 * 模型沉默、调用失败、历史写失败都不进入 delivered；重启时以历史里的
 * hbReminderId 回读补 ack，避免「消息已存、ack 未存」被重发。 */
function readReminderLedger(){
  var out = {version:1, items:{}, order:[]};
  try{
    var raw = rawGetKey(REMINDER_KEY);
    if(raw){
      var o = JSON.parse(raw);
      if(o && typeof o === "object"){
        out.items = (o.items && typeof o.items === "object") ? o.items : {};
        out.order = Array.isArray(o.order) ? o.order : [];
      }
    }
  }catch(e){ out = {version:1, items:{}, order:[]}; }
  return out;
}
function writeReminderLedger(l){
  l.version = 1;
  l.order = Array.isArray(l.order) ? l.order : [];
  var seen = {}, keep = [];
  l.order.forEach(function(id){ if(l.items[id] && !seen[id]){ seen[id] = 1; keep.push(id); } });
  Object.keys(l.items).forEach(function(id){ if(!seen[id]) keep.push(id); });
  keep.sort(function(a, b){ return (parseInt(l.items[b] && l.items[b].at, 10) || 0) - (parseInt(l.items[a] && l.items[a].at, 10) || 0); });
  keep = keep.slice(0, REMINDER_KEEP);
  var items = {};
  keep.forEach(function(id){ items[id] = l.items[id]; });
  l.items = items;
  l.order = keep;
  return writeKey(REMINDER_KEY, JSON.stringify(l));
}
function reminderIdFor(dayKey, taskId, channel){
  return "rm-" + revisionOf([dayKey, channel || REMINDER_CHANNEL, taskId].join("|"));
}
function reminderDeliveredOn(l, dayKey){
  var hit = null;
  Object.keys(l.items).forEach(function(id){
    var e = l.items[id];
    if(!e || e.dayKey !== dayKey) return;
    if(e.status === "acked" || e.status === "persisted") hit = e;
  });
  return hit;
}
function reminderTextOf(task, slice){
  if(!task) return "";
  var name = task.tutor && task.tutor.name ? String(task.tutor.name) : "";
  if(task.kind === "review"){
    var due = Math.max(1, parseInt(slice && slice.reviewsDue, 10) || 1);
    return "【到期复习】" + (name ? name + "记着的那张卡" : "那张卡") + "今天到期"
      + (due > 1 ? "（今天共 " + due + " 张，先答这一张）" : "") + "，约 1 分钟。";
  }
  if(task.kind === "lesson"){
    var done = Math.max(0, parseInt(task.done, 10) || 0);
    var total = Math.max(0, parseInt(task.total, 10) || 0);
    return "【未完课程】「" + String(task.title || "未命名课程") + "」"
      + (done === 0 ? "还没答第一问" : "进行到第 " + done + "/" + total + " 步") + "，接着这一问。";
  }
  if(task.kind === "habit"){
    var st = Math.max(0, parseInt(task.streak, 10) || 0);
    return "【习惯打卡】「" + String(task.title || "习惯目标") + "」今天还没打卡"
      + (st > 0 ? "，之前已连续 " + st + " 天" : "") + "。";
  }
  return "【今日同修】「" + String(task.title || "今日一步") + "」，接着上次这一小步。";
}
/* 读历史补 ack：重启/写盘成功后不必重发同一条。返回补记条数。 */
function reconcileReminders(history, now){
  now = now == null ? Date.now() : now;
  var l = readReminderLedger(), n = 0;
  (Array.isArray(history) ? history : []).forEach(function(m){
    if(!m || m.unsaved) return;
    var id = m.hbReminderId || m.hbMessageId;
    if(!id) return;
    var e = l.items[id];
    if(!e) return;
    if(m.hbMessageId) e.messageId = String(m.hbMessageId);
    if(e.status !== "acked"){ e.status = "acked"; e.ackedAt = parseInt(m.ts, 10) || now; n++; }
  });
  if(n) writeReminderLedger(l);
  return n;
}
/* 今日动作候选：读共享切片，选一条可行动任务并绑定导师。
 * deferred 课程/复习不进入 planned（延期即撤销候选）；同日已 delivered 直接跳过。 */
function reminderCandidate(opts){
  opts = opts || {};
  var now = opts.now == null ? Date.now() : opts.now;
  var dayKey = studyDayKey(now);
  var channel = String(opts.channel || REMINDER_CHANNEL);
  if(opts.history) reconcileReminders(opts.history, now);
  var l = readReminderLedger();
  var delivered = reminderDeliveredOn(l, dayKey);
  /* 兼容旧版本的 nd_study_reminded 同日守卫：升级当天也不多发一条。 */
  if(!delivered){
    try{
      if(String(rawGetKey(REMIND_KEY) || "") === dayKey)
        return {ok:false, skipped:"daily", dayKey:dayKey, legacy:true};
    }catch(e){ /* 旧守卫读取失败按未提醒处理 */ }
  }
  if(delivered){
    return {ok:false, skipped:"daily", dayKey:dayKey, delivered:clone(delivered)};
  }
  var slice = getTodaySlice({now:now, minuteBudget:opts.minuteBudget, reviewBudget:opts.reviewBudget});
  var planned = slice.planned || [];
  var task = null;
  if(opts.taskId){
    for(var i = 0; i < planned.length; i++) if(planned[i].taskId === opts.taskId){ task = planned[i]; break; }
  }
  var roleName = opts.roleName == null ? "" : String(opts.roleName).trim();
  if(!task && !roleName) task = planned[0] || null;
  if(!task && roleName){
    for(var j = 0; j < planned.length; j++){
      var tn = planned[j].tutor && planned[j].tutor.name ? String(planned[j].tutor.name).trim() : "";
      if(tn === roleName){ task = planned[j]; break; }
    }
  }
  /* 撤销已不在当前计划里、或 revision 已变（延期/缩范围/完成）的候选。 */
  var current = {};
  planned.forEach(function(t){ current[t.taskId] = t.revision; });
  var invalidated = 0;
  Object.keys(l.items).forEach(function(id){
    var e = l.items[id];
    if(!e || e.dayKey !== dayKey || e.status !== "queued") return;
    if(!current[e.taskId] || current[e.taskId] !== e.revision){
      e.status = "invalidated"; e.invalidatedAt = now; invalidated++;
    }
  });
  if(invalidated) writeReminderLedger(l);
  if(!task){
    return {ok:false, skipped: roleName ? "tutor-mismatch" : "empty", dayKey:dayKey,
      slice:{reviewsDue:slice.reviewsDue, total:slice.total, backlog:slice.backlog}};
  }
  var id = reminderIdFor(dayKey, task.taskId, channel);
  var e2 = l.items[id];
  if(!e2 || e2.status === "invalidated" || e2.status === "failed"){
    e2 = {
      id: id, taskId: task.taskId, kind: task.kind, title: String(task.title || ""),
      tutor: {name: task.tutor && task.tutor.name ? String(task.tutor.name) : "",
        key: task.tutor && task.tutor.key ? String(task.tutor.key) : ""},
      target: task.target || null, revision: task.revision, dayKey: dayKey, channel: channel,
      status: "queued", at: now, messageId: "msg-" + id
    };
    l.items[id] = e2;
    l.order.push(id);
    writeReminderLedger(l);
  }
  return {
    ok: true, reminderId: id, messageId: e2.messageId || ("msg-" + id),
    taskId: task.taskId, kind: task.kind, task: clone(task), tutor: clone(task.tutor || {}),
    dayKey: dayKey, revision: task.revision, channel: channel,
    text: reminderTextOf(task, slice), slice: {
      reviewsDue: slice.reviewsDue, reviewsPlanned: slice.reviewsPlanned,
      total: slice.total, backlog: slice.backlog, revision: slice.revision
    }
  };
}
/* 聊天历史写盘成功后调用；ack 失败时账本仍是 queued，重启由 reconcile 回读补齐。 */
function ackReminder(reminderId, opts){
  opts = opts || {};
  var id = String(reminderId || "");
  if(!id) return {ok:false, durableSaved:false, error:"缺少 reminderId。"};
  var now = opts.now == null ? Date.now() : opts.now;
  var l = readReminderLedger();
  var e = l.items[id];
  if(!e){
    e = l.items[id] = {id:id, dayKey:opts.dayKey || studyDayKey(now), channel:opts.channel || REMINDER_CHANNEL,
      taskId:String(opts.taskId || ""), status:"queued", at:now, messageId:String(opts.messageId || "")};
    l.order.push(id);
  }
  if(opts.messageId) e.messageId = String(opts.messageId);
  if(opts.tutor) e.tutor = opts.tutor;
  e.status = "acked";
  e.ackedAt = now;
  var w = writeReminderLedger(l);
  /* 兼容旧接口：REMIND_KEY 继续写当日日期，旧页面/旧测试可读。 */
  var legacy = null;
  try{ legacy = writeKey(REMIND_KEY, studyDayKey(now)); }catch(e2){ legacy = null; }
  return {ok:!!w.ok, durableSaved:!!(w.durableSaved && (!legacy || legacy.durableSaved)),
    reminderId:id, status:"acked", error:w.error || (legacy && legacy.error) || null};
}
function reminderById(reminderId){
  var l = readReminderLedger();
  return l.items[String(reminderId || "")] ? clone(l.items[String(reminderId || "")]) : null;
}
function remindedToday(now){
  var dayKey = studyDayKey(now);
  try{
    var l = readReminderLedger();
    if(reminderDeliveredOn(l, dayKey)) return true;
    var v = rawGetKey(REMIND_KEY);
    return !!v && String(v) === dayKey;
  }catch(e){ return false; }
}
function markReminded(now){
  now = now == null ? Date.now() : now;
  return ackReminder("rm-legacy-" + studyDayKey(now), {now:now}).ok;
}

/* ---------- v5：学习周报 ----------
 * 周口径与 v4 一致（本地周一 00:00 起，到当前时刻）。所有数字只从
 * nd_study_activity 与各课进度/复习记录聚合；没有记录就返回 hasData=false。 */
function weeklyReport(now){
  now = now == null ? Date.now() : now;
  var since = weekStartTs(now);
  var week = weekStats(now);
  var completed = [], stuckMap = {}, grades = { remember: 0, fuzzy: 0, forgot: 0 };
  var reviewed = 0, mastered = 0, review = 0, pendingReviews = 0;
  var goalTypes = { study: 0, creative: 0, prep: 0, habit: 0 };
  var habitCheckins = 0;
  lessonList().forEach(function(L){
    if(!L.kps || !L.kps.length) return;
    var s = readSession(L.id);
    if(!s) return;
    var at = parseInt(s.completedAt, 10) || 0;
    if(at >= since && at <= now){
      completed.push({ id: L.id, title: L.title, builtin: !!L.builtin, completedAt: at, goalType: L.goalType || "study" });
      goalTypes[L.goalType || "study"] = (goalTypes[L.goalType || "study"] || 0) + 1;
    }
    (s.evidence || []).forEach(function(e){
      if(!e || e.mode !== "checkin") return;
      var ts = parseInt(e.ts, 10) || 0;
      if(ts >= since && ts <= now) habitCheckins++;
    });
    L.kps.forEach(function(kp){
      /* 以当前状态为准：到期待复习的优先归入「待复习」，两栏不重复计数。
       * 掌握只认课堂独立 + 隔日独立复习证据，不再把 derived 布尔当掌握。 */
      var st = kpStateOf(s, kp.id, now);
      if(masteryStateOf(s, L, kp.id, now) === "mastered") mastered++;
      if(st === "review") review++;
    });
    (s.reviews || []).forEach(function(r){
      if(!r) return;
      if(r.status === "pending") pendingReviews++;
      var rt = parseInt(r.lastReviewAt, 10) || 0;
      /* 按「卡」计数：v1 markReviewDone 不写三档评分也要计入本周复习过。 */
      if(rt >= since && rt <= now){
        reviewed++;
        if(REVIEW_GRADES.indexOf(r.lastGrade) >= 0) grades[r.lastGrade]++;
      }
    });
    (s.evidence || []).forEach(function(e){
      if(!e || e.verdict === "correct" || e.verdict === "unjudged" || e.pendingJudge) return;
      var ts = parseInt(e.ts, 10) || 0;
      if(!(ts >= since && ts <= now)) return;
      var key = L.id + "|" + e.kpId;
      if(!stuckMap[key]) stuckMap[key] = {
        key: key, lessonId: L.id, lessonTitle: L.title, kpId: e.kpId, title: "", count: 0
      };
      stuckMap[key].count++;
    });
  });
  var stuck = Object.keys(stuckMap).map(function(k){
    var it = stuckMap[k];
    var L = lessonById(it.lessonId);
    var kp = null;
    if(L) (L.kps || []).forEach(function(x){ if(x.id === it.kpId) kp = x; });
    it.title = kp ? kp.title : it.kpId;
    return it;
  }).sort(function(a, b){
    if(a.count !== b.count) return b.count - a.count;
    if(a.lessonTitle !== b.lessonTitle) return a.lessonTitle < b.lessonTitle ? -1 : 1;
    return a.title < b.title ? -1 : (a.title > b.title ? 1 : 0);
  }).slice(0, 5);
  /* 本周口径只看本周发生过的事；mastered/review 是累计当前态，
   * 不能把「历史学过」当成「本周有数据」，否则空周会触发 LLM 寄语。 */
  var hasData = week.days > 0 || week.steps > 0 || completed.length > 0
    || reviewed > 0 || stuck.length > 0 || habitCheckins > 0;
  return {
    now: now,
    since: since,
    until: now,
    days: week.days,
    steps: week.steps,
    completed: completed,
    goalTypes: goalTypes,
    habitCheckins: habitCheckins,
    mastered: mastered,
    review: review,
    pendingReviews: pendingReviews,
    flashcards: { total: reviewed, remember: grades.remember, fuzzy: grades.fuzzy, forgot: grades.forgot },
    stuck: stuck,
    hasData: hasData
  };
}
function weeklyTemplate(rep){
  if(!rep || !rep.hasData)
    return "本周还没有同修记录。选一本原著共读一章，或者继续手上的课，下周我在这儿等你。";
  var parts = [];
  parts.push("本周你同修了 " + rep.days + " 天，完成 " + rep.completed.length + " 门课");
  parts.push("累计掌握 " + rep.mastered + " 个知识点，" + rep.review + " 个待复习");
  var f = rep.flashcards || {};
  parts.push("复习闪卡 " + (f.total || 0) + " 张（记得 " + (f.remember || 0)
    + " / 模糊 " + (f.fuzzy || 0) + " / 忘了 " + (f.forgot || 0) + "）");
  var gt = rep.goalTypes || {};
  var goalDone = (gt.creative || 0) + (gt.prep || 0) + (gt.habit || 0);
  if(goalDone || rep.habitCheckins)
    parts.push("目标完成 " + goalDone + " 个（创作 " + (gt.creative || 0) + " / 备课 " + (gt.prep || 0)
      + " / 习惯 " + (gt.habit || 0) + "），习惯打卡 " + (rep.habitCheckins || 0) + " 天");
  if(rep.stuck && rep.stuck.length){
    parts.push("最常卡住的是「" + rep.stuck.slice(0, 2).map(function(x){ return x.title; }).join("」「") + "」");
    parts.push("下周先把这几处捋顺，再开新章。");
  } else {
    parts.push("这周没有记下卡点，保持这个节奏。");
  }
  return parts.join("；").replace(/；([^；]*)$/, "。$1");
}
function buildWeeklyPrompt(rep){
  rep = rep || weeklyReport();
  var p = tutorPersona();
  var f = rep.flashcards || {};
  return [
    personaPrompt(p),
    "下面是学生本周的同修数据。请以导师本人的口吻写一段学习周报寄语。",
    "【要求】",
    "1. 只输出 80-140 字寄语正文：不要标题、Markdown、代码围栏、JSON 或括号动作。",
    "2. 只能使用下面给出的数字与课程/知识点名；不得编造未发生的学习、课程或对话。",
    "3. 语气具体、鼓励但不夸张；卡住点多时给一个可执行的小建议。",
    "【学习天数】" + rep.days,
    "【完成课程】" + (rep.completed.length ? rep.completed.map(function(c){ return c.title; }).join("、") : "（无）"),
    "【累计掌握知识点】" + rep.mastered + " 个；【待复习】" + rep.review + " 个",
    "【复习闪卡】" + (f.total || 0) + " 张（记得 " + (f.remember || 0) + " / 模糊 " + (f.fuzzy || 0) + " / 忘了 " + (f.forgot || 0) + "）",
    "【目标与习惯】完成 创作 " + ((rep.goalTypes && rep.goalTypes.creative) || 0)
      + " / 备课 " + ((rep.goalTypes && rep.goalTypes.prep) || 0)
      + " / 习惯 " + ((rep.goalTypes && rep.goalTypes.habit) || 0)
      + "；习惯打卡 " + (rep.habitCheckins || 0) + " 天",
    "【卡住点 Top】" + (rep.stuck && rep.stuck.length
      ? rep.stuck.map(function(x){ return x.title + "（" + x.count + " 次）"; }).join("、")
      : "（无）"),
    "现在只输出寄语正文。"
  ].join("\n");
}
function cleanWeeklyText(raw){
  var t = String(raw == null ? "" : raw).trim();
  t = t.replace(/^```[a-z]*\s*/i, "").replace(/```\s*$/i, "").trim();
  t = t.replace(/^["'“”‘’]+|["'“”‘’]+$/g, "").trim();
  if(!t || t === "(空回复)") return "";
  return t.length > 400 ? t.slice(0, 400) + "…" : t;
}
/* LLM 失败/未配置/空数据一律回退模板；空数据时连请求都不发，避免编造。 */
function weeklyNote(rep, opts){
  rep = rep || weeklyReport();
  opts = opts || {};
  var tpl = weeklyTemplate(rep);
  if(!rep.hasData) return Promise.resolve({ text: tpl, source: "template", empty: true });
  var cfg = null;
  try{ cfg = resolvePurposeCfg("studyTeach"); }catch(e){ cfg = null; }
  if(!cfg || !cfg.model) return Promise.resolve({ text: tpl, source: "template", reason: "unconfigured" });
  return callLLM(cfg, [{ role: "user", content: buildWeeklyPrompt(rep) }],
    { maxTokens: opts.maxTokens || 500, temperature: 0.5, tag: "study-weekly", purpose:"studyTeach", now: opts.now, scopeId: "weekly:" + studyDayKey(rep.since || weekStartTs(opts.now)) }).then(function(raw){
    var text = cleanWeeklyText(raw);
    if(!text) return { text: tpl, source: "template", fallback: true };
    return { text: text, source: "llm", model: cfg.model };
  }).catch(function(){
    return { text: tpl, source: "template", fallback: true };
  });
}

/* ---------- v8：学习者画像 ----------
 * 只聚合已开始课程的真实进度、作答证据、闪卡自评与每日活动。
 * 明确不读 evidence.answer：画像、导师 prompt 与寄语里都不会出现学生原话。
 * 少于 3 个知识点时标记 enough=false，signals 为空且不注入 prompt。 */
function ratioPct(n, d){ return d ? Math.round((Number(n) || 0) * 100 / d) : 0; }
function round1(n){ return Math.round((Number(n) || 0) * 10) / 10; }
function round3(n){ return Math.round((Number(n) || 0) * 1000) / 1000; }
function profileSlotOf(ts){
  var t = parseInt(ts, 10) || 0;
  if(t <= 0) return "";
  var h = new Date(t).getHours();
  if(h < 6) return "dawn";
  if(h < 12) return "morning";
  if(h < 18) return "afternoon";
  return "evening";
}
function learnerSignals(p){
  if(!p || !p.enough) return [];
  var out = [];
  var derivePct = ratioPct(p.selfDerived, p.totalKps);
  if(p.selfDeriveRate >= 0.6) out.push("自己推导率 " + derivePct + "%（偏高）：少给提示，多追问一句「为什么」。");
  else if(p.selfDeriveRate < 0.3) out.push("自己推导率 " + derivePct + "%（偏低）：提示要分层，先扶一步再放手。");
  if(p.avgHintLevel >= 1.5) out.push("平均提示层级 " + p.avgHintLevel + " 级（偏高）：先让学生自己说，再逐级补提示。");
  if(p.flashcards.forgettingRate >= 0.3) out.push("闪卡遗忘率 " + ratioPct(p.flashcards.forgot, p.flashcards.total) + "%（偏高）：多安排回顾式提问，先问上次的结论。");
  if(p.stuck.length) out.push("常卡在「" + p.stuck[0].title + "」：优先用生活化类比或换情境切入。");
  return out;
}
function profileStatsLines(p){
  if(!p || !p.enough) return [];
  return [
    "【总知识点】" + p.totalKps + "；【已掌握】" + p.mastered + "；【待复习】" + p.due,
    "【平均提示层级】" + p.avgHintLevel + " 级；【自己推导率】" + ratioPct(p.selfDerived, p.totalKps) + "%（" + p.selfDerived + "/" + p.totalKps + "）",
    "【卡住点 Top】" + (p.stuck.length
      ? p.stuck.map(function(x){ return x.title + "（" + x.count + " 次）"; }).join("、")
      : "（无）"),
    "【闪卡】" + p.flashcards.total + " 张（记得 " + p.flashcards.remember + " / 模糊 " + p.flashcards.fuzzy + " / 忘了 " + p.flashcards.forgot + "）；【遗忘率】" + ratioPct(p.flashcards.forgot, p.flashcards.total) + "%",
    "【学习节奏】活跃 " + p.activity.activeDays + " 天；连续 " + p.activity.streak + " 天"
      + (p.activity.peakLabel ? "；常在" + p.activity.peakLabel : ""),
    "【最近课程】" + (p.recentCourses.length
      ? p.recentCourses.map(function(c){ return c.title + "（" + c.pct + "%）"; }).join("、")
      : "（无）")
  ];
}
function learnerPromptBlock(p){
  p = p || learnerProfile();
  if(!p || !p.enough) return "";
  var lines = ["【学习者画像（只由真实学习统计生成，不得据此编造经历或引用原话）】"]
    .concat(profileStatsLines(p));
  if(p.signals && p.signals.length) lines.push("【教学调整】" + p.signals.join(" "));
  return lines.join("\n");
}
function learnerProfile(now){
  now = now == null ? Date.now() : now;
  var totalKps = 0, mastered = 0, due = 0, totalHints = 0, selfDerived = 0;
  var graded = 0, grades = { remember: 0, fuzzy: 0, forgot: 0 };
  var stuckMap = {};
  var slots = { dawn: 0, morning: 0, afternoon: 0, evening: 0 };
  var slotTotal = 0, recent = [];
  var acts = activity();
  var activeDays = 0;
  Object.keys(acts.days || {}).forEach(function(k){ if(dayHasStudy(acts, k)) activeDays++; });
  function addSlot(ts){
    var key = profileSlotOf(ts);
    if(!key) return;
    slots[key]++;
    slotTotal++;
  }
  (lessonList() || []).forEach(function(L){
    if(!L || !L.kps || !L.kps.length) return;
    var s = readSession(L.id);
    if(!s) return;
    L.kps.forEach(function(kp){
      totalKps++;
      var x = (s.kps && s.kps[kp.id]) || {};
      totalHints += Math.max(0, parseInt(x.hints, 10) || 0);
      if(x.state === "derived" && !x.explained) selfDerived++;
      var st = kpStateOf(s, kp.id, now);
      if(masteryStateOf(s, L, kp.id, now) === "mastered") mastered++;
      else if(st === "review") due++;
    });
    (s.evidence || []).forEach(function(e){
      if(!e) return;
      addSlot(e.ts);
      if(e.verdict === "correct" || e.verdict === "unjudged" || e.pendingJudge || e.mode === "exam") return;
      var key = L.id + "|" + e.kpId;
      if(!stuckMap[key]) stuckMap[key] = {
        lessonId: L.id, lessonTitle: L.title, kpId: e.kpId || "", title: "", count: 0
      };
      stuckMap[key].count++;
    });
    (s.reviews || []).forEach(function(r){
      if(!r) return;
      var g = String(r.lastGrade || "");
      if(REVIEW_GRADES.indexOf(g) < 0) return;
      graded++;
      grades[g]++;
      addSlot(r.lastReviewAt);
    });
    addSlot(s.completedAt);
    var pg = progress(s);
    recent.push({
      id: L.id, title: L.title, builtin: !!L.builtin,
      done: pg.done, total: pg.total, pct: pg.pct,
      completed: !!s.completedAt,
      due: reviewCount(now, s),
      updatedAt: parseInt(s.updatedAt, 10) || 0
    });
  });
  var stuck = Object.keys(stuckMap).map(function(k){
    var it = stuckMap[k];
    var L = lessonById(it.lessonId);
    var kp = null;
    if(L) (L.kps || []).forEach(function(x){ if(x.id === it.kpId) kp = x; });
    it.title = kp ? kp.title : (it.kpId || "知识点");
    return it;
  }).sort(function(a, b){
    if(a.count !== b.count) return b.count - a.count;
    if(a.lessonTitle !== b.lessonTitle) return a.lessonTitle < b.lessonTitle ? -1 : 1;
    return a.title < b.title ? -1 : (a.title > b.title ? 1 : 0);
  }).slice(0, PROFILE_STUCK_LIMIT);
  recent.sort(function(a, b){ return b.updatedAt - a.updatedAt; });
  recent = recent.slice(0, PROFILE_RECENT_LIMIT);
  var peak = "", peakCount = 0;
  TIME_SLOTS.forEach(function(k){ if(slots[k] > peakCount){ peak = k; peakCount = slots[k]; } });
  var streak = 0;
  try{ streak = studyStreak(now, acts); }catch(e){ streak = 0; }
  var out = {
    version: 1,
    at: now,
    enough: totalKps >= PROFILE_MIN_KPS,
    minKps: PROFILE_MIN_KPS,
    sampleKps: totalKps,
    totalKps: totalKps,
    mastered: mastered,
    due: due,
    totalHints: totalHints,
    avgHintLevel: totalKps ? round1(totalHints / totalKps) : 0,
    selfDerived: selfDerived,
    selfDeriveRate: totalKps ? round3(selfDerived / totalKps) : 0,
    stuck: stuck,
    flashcards: {
      total: graded,
      remember: grades.remember,
      fuzzy: grades.fuzzy,
      forgot: grades.forgot,
      forgettingRate: graded ? round3(grades.forgot / graded) : 0
    },
    activity: {
      activeDays: activeDays,
      streak: streak,
      slots: slots,
      labels: TIME_SLOT_LABELS,
      total: slotTotal,
      peak: peak,
      peakLabel: peak ? TIME_SLOT_LABELS[peak] : ""
    },
    recentCourses: recent,
    signals: [],
    summary: ""
  };
  if(!out.enough){
    out.reason = "样本不足：已记录 " + totalKps + " 个知识点，至少需要 " + PROFILE_MIN_KPS + " 个才能形成画像。";
    return out;
  }
  out.signals = learnerSignals(out);
  out.summary = profileTemplate(out);
  return out;
}
function profileTemplate(p){
  p = p || learnerProfile();
  if(!p || !p.enough){
    return "样本还不足：目前只记录到 " + ((p && p.sampleKps) || 0)
      + " 个知识点，至少 " + PROFILE_MIN_KPS + " 个才能看清你的学习方式。先把一门课走完，我再慢慢看出来。";
  }
  var parts = [
    "你已经记录到 " + p.totalKps + " 个知识点，自己推出 " + p.selfDerived + " 个（" + ratioPct(p.selfDerived, p.totalKps) + "%），平均用了 " + p.avgHintLevel + " 级提示",
    "已掌握 " + p.mastered + " 个，待复习 " + p.due + " 个",
    "闪卡自评 " + p.flashcards.total + " 张（记得 " + p.flashcards.remember + " / 模糊 " + p.flashcards.fuzzy + " / 忘了 " + p.flashcards.forgot + "），遗忘率 " + ratioPct(p.flashcards.forgot, p.flashcards.total) + "%"
  ];
  if(p.stuck.length) parts.push("最常卡在「" + p.stuck[0].title + "」");
  if(p.activity.peakLabel) parts.push("你多在" + p.activity.peakLabel + "学习");
  parts.push(p.signals && p.signals.length ? "下一步：" + p.signals[0] : "保持这个节奏");
  var text = parts.join("；");
  return /[。！？]$/.test(text) ? text : text + "。";
}
function profileSignature(p){
  var st = {};
  try{ st = llmStatus(); }catch(e){ st = {}; }
  return [
    p.enough ? 1 : 0, p.totalKps, p.mastered, p.due, p.selfDerived,
    p.avgHintLevel, p.flashcards.total, p.flashcards.remember, p.flashcards.fuzzy, p.flashcards.forgot,
    p.activity.activeDays, p.activity.peak,
    p.stuck.map(function(x){ return x.lessonId + ":" + x.kpId + ":" + x.count; }).join(","),
    st.model || "", st.provider || ""
  ].join("|");
}
function readProfileNote(){
  var raw = null;
  try{ raw = rawGetKey(PROFILE_NOTE_KEY); }catch(e){ return null; }
  if(!raw) return null;
  try{
    var v = JSON.parse(raw);
    if(!v || typeof v !== "object" || !v.text || !v.signature) return null;
    return v;
  }catch(e){ return null; }
}
function writeProfileNote(p, text, source){
  var rec = {
    version: 1,
    signature: profileSignature(p),
    text: String(text || "").slice(0, 800),
    source: source || "template",
    at: Date.now()
  };
  try{ rawSetKey(PROFILE_NOTE_KEY, JSON.stringify(rec)); }catch(e){ /* 缓存失败不影响正文 */ }
  return rec;
}
function cleanProfileText(raw){
  var t = String(raw == null ? "" : raw).trim();
  t = t.replace(/^```[a-z]*\s*/i, "").replace(/```\s*$/i, "").trim();
  t = t.replace(/^["'“”‘’]+|["'“”‘’]+$/g, "").trim();
  if(!t || t === "(空回复)") return "";
  return t.length > 400 ? t.slice(0, 400) + "…" : t;
}
function buildProfilePrompt(p){
  p = p || learnerProfile();
  if(!p || !p.enough) return "";
  var lines = [
    personaPrompt(tutorPersona()),
    "下面是学生跨课程的学习画像统计（全部由代码从真实学习记录聚合）。请以导师本人的口吻写一段寄语。",
    "【要求】",
    "1. 只输出 80-140 字寄语正文：不要标题、Markdown、代码围栏、JSON 或括号动作。",
    "2. 只能转述下面给出的统计与建议；不得编造未发生的学习、课程、对话或学生原话。",
    "3. 不要猜测学生的身份、性格或经历；只谈学习方式。",
    "4. 若提到卡点，只使用下面列出的知识点名。"
  ].concat(profileStatsLines(p));
  if(p.signals && p.signals.length) lines.push("【教学建议】" + p.signals.join(" "));
  lines.push("现在只输出寄语正文。");
  return lines.join("\n");
}
function profileNote(p, opts){
  p = p || learnerProfile();
  opts = opts || {};
  var tpl = profileTemplate(p);
  if(!p || !p.enough) return Promise.resolve({ text: tpl, source: "template", insufficient: true, empty: true });
  var sig = profileSignature(p);
  if(!opts.refresh){
    var cached = readProfileNote();
    if(cached && cached.signature === sig && cached.text)
      return Promise.resolve({ text: cached.text, source: cached.source || "cache", cached: true });
  }
  var cfg = null;
  try{ cfg = resolvePurposeCfg("studyTeach"); }catch(e){ cfg = null; }
  if(!cfg || !cfg.model) return Promise.resolve({ text: tpl, source: "template", reason: "unconfigured" });
  return callLLM(cfg, [{ role: "user", content: buildProfilePrompt(p) }],
    { maxTokens: opts.maxTokens || 500, temperature: 0.5, tag: "study-profile", purpose:"studyTeach", now: opts.now, scopeId: "profile:" + studyDayKey(opts.now) }).then(function(raw){
    var text = cleanProfileText(raw);
    if(!text) return { text: tpl, source: "template", fallback: true };
    writeProfileNote(p, text, "llm");
    return { text: text, source: "llm", model: cfg.model };
  }).catch(function(){
    return { text: tpl, source: "template", fallback: true };
  });
}
/* 画像统计是实时派生值，没有独立副本可清；这里只清导师寄语缓存（不动课程进度）。 */
function clearProfile(){
  var had = false;
  try{ had = rawGetKey(PROFILE_NOTE_KEY) != null; }catch(e){ had = false; }
  if(had) rawDelKey(PROFILE_NOTE_KEY);
  return {
    ok: true,
    cleared: had ? [PROFILE_NOTE_KEY] : [],
    note: "画像统计由课程进度、作答证据与闪卡记录实时汇总，无法单独清空；这里只清除导师寄语缓存，课程进度不受影响。"
  };
}

/* ---------- v10：共读章 → 剧情幕提示（只读蓝图与剧情进度，绝不推进/改写存档） ----------
 * 章-幕映射从现有导演蓝图的节点 sourceRefs（ch001…）推导：某幕的章节号取本幕节点引用的最小值。
 * 蓝图未加载/没有 sourceRefs/推不出章节时一律返回 null（页面不显示提示）。 */
function plotBlueprintOf(runId){
  var wc = null;
  try{ if(typeof getWorldcard === "function") wc = getWorldcard(runId); }catch(e){ wc = null; }
  if(!wc && typeof window !== "undefined")
    wc = window["__WORLDCARD_" + runId] || null;
  var dd = wc && wc.directorDefinitions && wc.directorDefinitions[0];
  if(!dd || !Array.isArray(dd.stages) || !dd.stages.length) return null;
  return dd;
}
function chapterNoOfRef(ref){
  var m = String(ref == null ? "" : ref).match(/ch0*(\d+)/i);
  if(!m) return 0;
  var n = parseInt(m[1], 10);
  return n > 0 ? n : 0;
}
function plotStageMap(dd){
  var byStage = {};
  (Array.isArray(dd.nodes) ? dd.nodes : []).forEach(function(n){
    if(!n || !n.stageId) return;
    var refs = Array.isArray(n.sourceRefs) ? n.sourceRefs : [];
    refs.forEach(function(r){
      var ch = chapterNoOfRef(r);
      if(!ch) return;
      var s = byStage[n.stageId] || (byStage[n.stageId] = { minCh: 0, maxCh: 0, mapped: 0 });
      s.mapped++;
      if(!s.minCh || ch < s.minCh) s.minCh = ch;
      if(ch > s.maxCh) s.maxCh = ch;
    });
  });
  return dd.stages.map(function(st, i){
    var s = byStage[st && st.id] || null;
    return {
      index: i,
      id: st && st.id ? st.id : "",
      title: String((st && st.title) || "").slice(0, 80),
      mapped: !!(s && s.mapped),
      minCh: s ? s.minCh : 0,
      maxCh: s ? s.maxCh : 0
    };
  });
}
function plotStatesOf(runId){
  var out = [];
  try{
    if(typeof RP_PLOTRUN !== "undefined" && RP_PLOTRUN && typeof RP_PLOTRUN.allStates === "function"){
      out = RP_PLOTRUN.allStates() || [];
    } else if(store()){
      var st = store();
      for(var i = 0; i < st.length; i++){
        var k = null;
        try{ k = st.key(i); }catch(e){ k = null; }
        if(!k || k.indexOf("nd_plotrun_") !== 0) continue;
        try{ var v = JSON.parse(st.getItem(k)); if(v && v.v === 1) out.push(v); }catch(e){ /* 坏存档跳过 */ }
      }
    }
  }catch(e){ out = []; }
  return out.filter(function(st){ return st && st.runId === runId; });
}
function plotChapterHint(bookId, chapterIndex, now){
  var runId = String(bookId || "").trim();
  var chIdx = parseInt(chapterIndex, 10);
  if(!runId || !(chIdx >= 0)) return null;
  var dd = plotBlueprintOf(runId);
  if(!dd) return null;
  var map = plotStageMap(dd);
  var chapterNo = chIdx + 1;
  var target = -1;
  map.forEach(function(st){
    if(st.mapped && st.minCh && st.minCh <= chapterNo && st.index > target) target = st.index;
  });
  if(target < 0) return null;
  var reached = -1;
  var states = plotStatesOf(runId);
  states.forEach(function(st){
    for(var i = 0; i < map.length; i++){
      if(map[i].id === st.stageId && i > reached) reached = i;
    }
  });
  if(target <= reached) return null;
  var hit = map[target];
  return {
    runId: runId,
    stageId: hit.id,
    stageIndex: target,
    stageNo: target + 1,
    stageTitle: hit.title,
    chapterIndex: chIdx,
    chapterNo: chapterNo,
    reachedStageNo: reached >= 0 ? reached + 1 : 0,
    text: "剧情可推进到第 " + (target + 1) + " 幕" + (hit.title ? "《" + hit.title + "》" : ""),
    at: now == null ? Date.now() : now
  };
}
function plotHintForLesson(L, now){
  if(!L || !L.origin || !L.origin.bookId) return null;
  return plotChapterHint(L.origin.bookId, L.origin.chapterIndex, now);
}

ext.readReminderLedger = readReminderLedger;
ext.writeReminderLedger = writeReminderLedger;
ext.reminderIdFor = reminderIdFor;
ext.reminderDeliveredOn = reminderDeliveredOn;
ext.reminderTextOf = reminderTextOf;
ext.reconcileReminders = reconcileReminders;
ext.reminderCandidate = reminderCandidate;
ext.ackReminder = ackReminder;
ext.reminderById = reminderById;
ext.remindedToday = remindedToday;
ext.markReminded = markReminded;
ext.weeklyReport = weeklyReport;
ext.weeklyTemplate = weeklyTemplate;
ext.buildWeeklyPrompt = buildWeeklyPrompt;
ext.cleanWeeklyText = cleanWeeklyText;
ext.weeklyNote = weeklyNote;
ext.ratioPct = ratioPct;
ext.round1 = round1;
ext.round3 = round3;
ext.profileSlotOf = profileSlotOf;
ext.learnerSignals = learnerSignals;
ext.profileStatsLines = profileStatsLines;
ext.learnerPromptBlock = learnerPromptBlock;
ext.learnerProfile = learnerProfile;
ext.profileTemplate = profileTemplate;
ext.profileSignature = profileSignature;
ext.readProfileNote = readProfileNote;
ext.writeProfileNote = writeProfileNote;
ext.cleanProfileText = cleanProfileText;
ext.buildProfilePrompt = buildProfilePrompt;
ext.profileNote = profileNote;
ext.clearProfile = clearProfile;
ext.plotBlueprintOf = plotBlueprintOf;
ext.chapterNoOfRef = chapterNoOfRef;
ext.plotStageMap = plotStageMap;
ext.plotStatesOf = plotStatesOf;
ext.plotChapterHint = plotChapterHint;
ext.plotHintForLesson = plotHintForLesson;
})(typeof window !== "undefined" ? window : this);
