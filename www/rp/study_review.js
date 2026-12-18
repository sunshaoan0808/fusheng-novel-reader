/* 同修引擎拆分（Step 1）：复习域叶子块。
 * 闪卡三来源/手写卡/质量抽样验证，以及 FSRS 离线评估与影子计算。
 * 实现经 ND_STUDY._internal 桥接 rp/study.js；对外由 rp/study.js 薄委托导出。 */
(function(root){
"use strict";
var ND = root && root.ND_STUDY;
if(!ND || !ND._internal || !ND._internal.ext) return;
var I = ND._internal;
var ext = I.ext;
var CARD_SOURCES = I.CARD_SOURCES;
var clone = I.clone;
var findStepById = I.findStepById;
var kpConclusion = I.kpConclusion;
var lessonById = I.lessonById;
var lessonList = I.lessonList;
var peekSession = I.peekSession;
var readActiveId = I.readActiveId;
var readSession = I.readSession;
var reviewCount = I.reviewCount;
var reviewTaskOf = I.reviewTaskOf;
var reviews = I.reviews;
var revisionOf = I.revisionOf;
var save = I.save;
var standardConclusion = I.standardConclusion;
var studyDayKey = I.studyDayKey;
var tutorPersonaFor = I.tutorPersonaFor;
var variantQuestionFor = I.variantQuestionFor;
var wrongEntryById = I.wrongEntryById;
var DAY = I.DAY;
var FSRS_KEY = I.FSRS_KEY;
var FSRS_TARGET_RETENTION = I.FSRS_TARGET_RETENTION;
var rawGetKey = I.rawGetKey;
var reviewDueAt = I.reviewDueAt;
var writeKey = I.writeKey;
var FSRS_W = [0.4, 0.6, 2.4, 5.8, 4.93, 0.94, 0.86, 0.01, 1.49, 0.14, 0.94, 2.18, 0.05, 0.34, 1.26, 0.29, 2.61];
/* ---------- 闪卡：三来源 / 版本 / 抽样验证 ---------- */
function cardContentVersion(kpVersion, conclusion, question){
  return "c" + (parseInt(kpVersion, 10) || 0) + "-" + revisionOf(String(conclusion || "") + "|" + String(question || "")).slice(0, 8);
}
function manualCardVersion(front, back, standard){
  return "m" + revisionOf(String(front || "") + "|" + String(back || "") + "|" + String(standard || "")).slice(0, 8);
}
function cardFrontOf(L, card){
  if(card && String(card.front || "").trim()) return String(card.front);
  var kp = null;
  if(L && card){
    (L.kps || []).forEach(function(k){ if(k.id === card.kpId) kp = k; });
  }
  if(!kp) return "";
  return reviewTaskOf(kp).question;
}
function cardBackOf(L, card){
  if(card && String(card.back || "").trim()) return String(card.back);
  var kp = null;
  if(L && card){
    (L.kps || []).forEach(function(k){ if(k.id === card.kpId) kp = k; });
  }
  return kp ? kpConclusion(L, kp) : "";
}
function cardStandardOf(L, card, step){
  if(card && String(card.standard || "").trim()) return String(card.standard);
  var kp = null;
  if(L && card){
    (L.kps || []).forEach(function(k){ if(k.id === card.kpId) kp = k; });
  }
  if(!kp) return "";
  var st = step || (kp.steps || [])[0];
  return standardConclusion(st, "ask");
}
function cardCurrentVersionOf(L, card, s){
  if(!L || !card || !s || !card.kpId) return "";
  var kp = null;
  (L.kps || []).forEach(function(k){ if(k.id === card.kpId) kp = k; });
  if(!kp) return "";
  /* 错题卡的题面是建卡时冻结的换例题，版本必须按它算，不能拿课堂原问冒充。 */
  var q = ((card.source || "classroom") === "mistake" && String(card.front || "").trim())
    ? String(card.front) : reviewTaskOf(kp).question;
  return cardContentVersion(s.kpVersion, kpConclusion(L, kp), q);
}
function deckCardsOf(lessonId, now){
  now = now || Date.now();
  var L = lessonById(String(lessonId || ""));
  if(!L) return [];
  var s = null;
  try{ s = peekSession(L.id); }catch(e){ s = null; }
  if(!s) return [];
  return (s.reviews || []).filter(Boolean).map(function(c){
    var kp = null;
    (L.kps || []).forEach(function(k){ if(k.id === c.kpId) kp = k; });
    return {
      id: c.id, lessonId: L.id, kpId: c.kpId || "", kpTitle: kp ? kp.title : (c.kpTitle || c.front || "手写卡"),
      source: c.source || "classroom", sourceLabel: CARD_SOURCES[c.source] || CARD_SOURCES.classroom,
      front: cardFrontOf(L, c), back: cardBackOf(L, c), standard: String(c.standard || ""),
      contentVersion: String(c.contentVersion || ""), currentVersion: cardCurrentVersionOf(L, c, s),
      interval: parseInt(c.interval, 10) || 1, due: parseInt(c.due, 10) || 0, status: String(c.status || "pending"),
      suspended: !!c.suspended, quality: c.quality || null, reviewCount: parseInt(c.reviewCount, 10) || 0,
      graduated: c.status === "graduated"
    };
  });
}
function deckOverview(now){
  now = now || Date.now();
  var decks = [];
  (lessonList() || []).forEach(function(L){
    if(!L || !L.id) return;
    var s = null;
    try{ s = peekSession(L.id); }catch(e){ s = null; }
    var cards = (s && Array.isArray(s.reviews)) ? s.reviews : [];
    if(!cards.length) return;
    var counts = { classroom: 0, mistake: 0, manual: 0 };
    var due = 0, suspended = 0, graduated = 0;
    cards.forEach(function(c){
      var src = c.source || "classroom";
      counts[src] = (counts[src] || 0) + 1;
      if(c.status === "graduated"){ graduated++; return; }
      if(c.suspended) suspended++;
      else if(c.status === "pending" && (parseInt(c.due, 10) || 0) <= now) due++;
    });
    decks.push({
      deckId: L.id, title: L.title || "", tutorName: String(tutorPersonaFor(L).name || "吴用"),
      cards: cards.length, classroom: counts.classroom, mistake: counts.mistake, manual: counts.manual,
      due: due, suspended: suspended, graduated: graduated
    });
  });
  decks.sort(function(a, b){ return (b.due - a.due) || (b.cards - a.cards); });
  return { decks: decks, totalCards: decks.reduce(function(n, d){ return n + d.cards; }, 0),
    due: decks.reduce(function(n, d){ return n + d.due; }, 0) };
}
function addMistakeCard(entryId, now){
  now = now || Date.now();
  var entry = wrongEntryById(entryId, now);
  if(!entry) return { ok: false, error: "错题记录不存在或已经归档。" };
  var L = lessonById(entry.lessonId);
  var s = L ? readSession(entry.lessonId) : null;
  if(!L || !s) return { ok: false, error: "错题所属课程已经不存在。" };
  var kp = null;
  (L.kps || []).forEach(function(k){ if(k.id === entry.kpId) kp = k; });
  if(!kp) return { ok: false, error: "这个知识点已经不存在。" };
  if(entry.kpVersion != null && (parseInt(s.kpVersion, 10) || 0) !== parseInt(entry.kpVersion, 10))
    return { ok: false, error: "这道错题属于旧版本，请按新版本重新学习。" };
  var dup = (s.reviews || []).filter(function(r){
    return r && r.source === "mistake" && r.entryId === entry.id && r.status === "pending";
  })[0];
  if(dup) return { ok: true, duplicate: true, card: clone(dup), durableSaved: true };
  var v = variantQuestionFor(L, kp, entry);
  var step = findStepById(L, v.stepId) || (kp.steps || [])[0];
  var card = {
    id: "card-" + now.toString(36) + "-" + Math.random().toString(36).slice(2, 6),
    kpId: entry.kpId, kpTitle: kp.title, kpVersion: parseInt(s.kpVersion, 10) || 0,
    deckId: L.id, source: "mistake", entryId: entry.id, kind: entry.kind,
    front: v.question, back: kpConclusion(L, kp), standard: standardConclusion(step, "ask"),
    expect: v.expect, contentVersion: cardContentVersion(s.kpVersion, kpConclusion(L, kp), v.question),
    interval: 1, due: now, status: "pending", createdAt: now, reviewCount: 0
  };
  s.reviews.push(card);
  var w = save(s);
  return { ok: w.ok, card: clone(card), entry: entry, durableSaved: w.durableSaved, error: w.error || null };
}
function addManualCard(input, now){
  now = now || Date.now();
  input = input || {};
  var lessonId = String(input.lessonId || readActiveId());
  var L = lessonById(lessonId);
  var s = L ? readSession(lessonId) : null;
  if(!L || !s) return { ok: false, error: "先开一门课，手写卡会收进这门课的卡组。" };
  var front = String(input.front == null ? "" : input.front).trim();
  var back = String(input.back == null ? "" : input.back).trim();
  var standard = String(input.standard == null ? "" : input.standard).trim();
  if(!front) return { ok: false, error: "写一句卡片正面（问题）。" };
  if(!back) return { ok: false, error: "写一句卡片背面（答案）。" };
  if(front.length > 300 || back.length > 600 || standard.length > 600)
    return { ok: false, error: "卡片太长：正面 300 字、背面 600 字以内。" };
  var card = {
    id: "card-" + now.toString(36) + "-" + Math.random().toString(36).slice(2, 6),
    kpId: String(input.kpId || ""), kpTitle: String(input.title || front).slice(0, 60),
    kpVersion: parseInt(s.kpVersion, 10) || 0, deckId: L.id, source: "manual",
    front: front, back: back, standard: standard,
    contentVersion: manualCardVersion(front, back, standard),
    interval: 1, due: input.due == null ? now : Math.max(now, parseInt(input.due, 10) || now),
    status: "pending", createdAt: now, reviewCount: 0
  };
  s.reviews.push(card);
  var w = save(s);
  return { ok: w.ok, card: clone(card), durableSaved: w.durableSaved, error: w.error || null };
}
function cardHasDuplicate(L, s, card){
  if(!L || !s || !card) return false;
  var front = cardFrontOf(L, card).trim().replace(/\\s+/g, "").toLowerCase();
  if(!front) return false;
  return (s.reviews || []).some(function(other){
    if(!other || other.id === card.id || other.status !== "pending") return false;
    var otherFront = cardFrontOf(L, other).trim().replace(/\\s+/g, "").toLowerCase();
    return !!otherFront && otherFront === front;
  });
}
function updateManualCard(lessonId, cardId, patch, now){
  now = now || Date.now();
  patch = patch || {};
  var id = String(lessonId || "");
  var L = lessonById(id);
  var s = L ? readSession(id) : null;
  if(!s) return { ok: false, error: "课程进度不存在。" };
  var index = -1;
  (s.reviews || []).forEach(function(r, i){ if(r && r.id === cardId) index = i; });
  if(index < 0) return { ok: false, error: "卡片不存在。" };
  var card = s.reviews[index];
  if((card.source || "classroom") !== "manual") return { ok: false, error: "只有手写卡可以在这里改；课堂卡会随知识点版本更新。" };
  var next = clone(card), changed = false;
  if(patch.front != null){ next.front = String(patch.front).trim().slice(0, 300); changed = changed || next.front !== card.front; }
  if(patch.back != null){ next.back = String(patch.back).trim().slice(0, 600); changed = changed || next.back !== card.back; }
  if(patch.standard != null){ next.standard = String(patch.standard).trim().slice(0, 600); changed = changed || next.standard !== card.standard; }
  if(next.back === "") return { ok: false, error: "背面不能为空。" };
  if(next.front === "") return { ok: false, error: "正面不能为空。" };
  if(!changed) return { ok: true, duplicate: true, card: clone(card), durableSaved: true };
  /* 内容版本与旧通过记录分开；排期保留，但旧内容的历史不用于新版本 FSRS。 */
  var oldVersion = String(card.contentVersion || "");
  (next.history || []).forEach(function(h){ if(h && !h.contentVersion) h.contentVersion = oldVersion; });
  next.contentVersion = manualCardVersion(next.front, next.back, next.standard);
  delete next.lastResult;
  delete next.lastAttemptId;
  next.updatedAt = now;
  var reasons = cardQualityOf(L, next, s).filter(function(r){ return r !== "self-grade-only"; });
  if(cardHasDuplicate(L, s, next)) reasons.push("duplicate");
  if(reasons.length){
    next.quality = { status: "bad", at: now, reasons: reasons };
    next.suspended = true;
  }else{
    delete next.quality;
    next.suspended = false;
  }
  s.reviews[index] = next;
  var w = save(s);
  return { ok: w.ok, card: clone(next), durableSaved: w.durableSaved, error: w.error || null,
    qualityWarning: reasons.length ? "修改已保存，但仍暂停：" + reasons.join("、") : "" };
}
function removeCard(lessonId, cardId, now){
  now = now || Date.now();
  var s = readSession(String(lessonId || ""));
  if(!s) return { ok: false, error: "课程进度不存在。" };
  var before = (s.reviews || []).length;
  s.reviews = (s.reviews || []).filter(function(r){ return !(r && r.id === cardId); });
  if(s.reviews.length === before) return { ok: false, error: "卡片不存在。" };
  var w = save(s);
  return { ok: w.ok, durableSaved: w.durableSaved, error: w.error || null };
}
function cardQualityOf(L, card, s){
  var reasons = [];
  var front = cardFrontOf(L, card).trim();
  var back = cardBackOf(L, card).trim();
  if(!front) reasons.push("empty-front");
  if(!back) reasons.push("empty-back");
  var source = card.source || "classroom";
  if(source !== "manual" && card.kpId){
    var kp = null;
    (L.kps || []).forEach(function(k){ if(k.id === card.kpId) kp = k; });
    if(!kp) reasons.push("missing-kp");
    else{
      var curVer = cardCurrentVersionOf(L, card, s);
      if(card.contentVersion && curVer && card.contentVersion !== curVer) reasons.push("stale");
    }
  }
  if(source === "manual" && !String(card.standard || "").trim() && !reasons.length) reasons.push("self-grade-only");
  /* 正面包含背面的一段实质文字 = 泄题。 */
  var b = back.replace(/[\s，。；、,.!?！？：:；;（）()「」“”"']/g, "");
  var f = front.replace(/[\s，。；、,.!?！？：:；;（）()「」“”"']/g, "");
  if(b.length >= 5 && f.indexOf(b.slice(0, Math.min(14, b.length))) >= 0) reasons.push("leak");
  if(source === "manual" && !String(card.back || "").trim()) reasons.push("empty-back");
  return reasons;
}
function sampleVerify(lessonId, opts){
  opts = opts || {};
  var now = opts.now == null ? Date.now() : opts.now;
  var L = lessonById(String(lessonId || ""));
  var s = L ? readSession(L.id) : null;
  if(!L || !s) return { ok: false, error: "课程进度不存在。" };
  var cards = (s.reviews || []).filter(function(c){ return c && c.status === "pending"; });
  if(!cards.length) return { ok: true, deckId: L.id, sampled: 0, okCount: 0, bad: 0, items: [], durableSaved: true };
  var ratio = Math.max(0.05, Math.min(1, opts.ratio == null ? 0.2 : Number(opts.ratio)));
  var seed = String(opts.seed || studyDayKey(now));
  var ordered = cards.slice().sort(function(a, b){
    var ka = revisionOf(seed + "|" + a.id), kb = revisionOf(seed + "|" + b.id);
    return ka < kb ? -1 : (ka > kb ? 1 : 0);
  });
  var take = Math.max(1, Math.min(cards.length, Math.ceil(cards.length * ratio)));
  var sample = ordered.slice(0, take);
  var seenFront = {};
  cards.forEach(function(c){
    var f = cardFrontOf(L, c).trim();
    if(!f) return;
    var key = f.replace(/\s+/g, "").toLowerCase();
    if(!seenFront[key]) seenFront[key] = [];
    seenFront[key].push(c.id);
  });
  var items = [];
  var bad = 0;
  sample.forEach(function(card){
    var reasons = cardQualityOf(L, card, s);
    var f = cardFrontOf(L, card).trim().replace(/\s+/g, "").toLowerCase();
    if(f && seenFront[f] && seenFront[f].length > 1) reasons.push("duplicate");
    var status = reasons.some(function(r){ return r !== "self-grade-only"; }) ? "bad" : "ok";
    card.quality = { status: status, at: now, reasons: reasons.slice() };
    card.suspended = status === "bad";
    if(status === "bad") bad++;
    items.push({
      cardId: card.id, kpTitle: card.kpTitle || cardFrontOf(L, card).slice(0, 40),
      source: card.source || "classroom", status: status, reasons: reasons.slice()
    });
  });
  var w = save(s);
  return {
    ok: true, deckId: L.id, sampled: sample.length, okCount: sample.length - bad, bad: bad,
    items: items, at: now, durableSaved: w.durableSaved,
    note: bad ? "有 " + bad + " 张卡被暂停：先修好题面或版本再回到复习队列。" : "抽样检查通过。"
  };
}
function repairCard(lessonId, cardId, now){
  now = now || Date.now();
  var L = lessonById(String(lessonId || ""));
  var s = L ? readSession(L.id) : null;
  if(!L || !s) return { ok: false, error: "课程进度不存在。" };
  var card = (s.reviews || []).filter(function(r){ return r && r.id === cardId; })[0];
  if(!card) return { ok: false, error: "卡片不存在。" };
  var src = card.source || "classroom";
  if(src !== "manual" && card.kpId){
    var kp = null;
    (L.kps || []).forEach(function(k){ if(k.id === card.kpId) kp = k; });
    if(kp){
      var frontQ = reviewTaskOf(kp).question;
      if(src === "mistake" && card.entryId){
        /* 错题卡按原错题重新生成换例题面，不退回课堂原问。 */
        var entry = null;
        try{ entry = wrongEntryById(card.entryId, now); }catch(e){ entry = null; }
        if(entry && entry.kpId === card.kpId){
          var v = variantQuestionFor(L, kp, entry);
          frontQ = v.question;
          card.expect = v.expect;
        }
      }
      card.front = frontQ;
      card.back = kpConclusion(L, kp);
      card.standard = standardConclusion((kp.steps || [])[0], "ask");
      card.contentVersion = cardContentVersion(s.kpVersion, card.back, frontQ);
    }
  }
  /* 自动重算后仍不合格（例如手写卡正面仍泄题）就不解除暂停。 */
  var reasons = cardQualityOf(L, card, s).filter(function(r){ return r !== "self-grade-only"; });
  if(reasons.length){
    card.quality = { status: "bad", at: now, reasons: reasons.slice() };
    card.suspended = true;
    card.updatedAt = now;
    var badSave = save(s);
    return { ok: false, card: clone(card), durableSaved: badSave.durableSaved,
      error: "这张卡仍需修改：" + reasons.join("、") + "；手写卡请改题面或背面后再试。" };
  }
  delete card.quality;
  card.suspended = false;
  card.updatedAt = now;
  var w = save(s);
  return { ok: w.ok, card: clone(card), durableSaved: w.durableSaved, error: w.error || null };
}
function fsrsRetrievability(elapsedDays, stability){
  var s = Number(stability);
  if(!(s > 0)) return 0;
  var t = Math.max(0, Number(elapsedDays) || 0);
  return Math.pow(1 + (19 / 81) * (t / s), -0.5);
}
function fsrsIntervalFor(stability, retention){
  var r = Math.max(0.5, Math.min(0.99, retention || FSRS_TARGET_RETENTION));
  var s = Math.max(1, Number(stability) || 1);
  return Math.max(1, Math.round(s * (Math.pow(r, -2) - 1) * 81 / 19));
}
function fsrsRatingOf(signal){
  var sig = String(signal || "");
  if(sig === "remember" || sig === "correct") return 3;
  if(sig === "fuzzy" || sig === "partial") return 2;
  return 1;
}
function fsrsUpdateDifficulty(d, rating){
  var next = d + (3 - rating) * 0.8;
  next = next * 0.9 + 5 * 0.1; /* 向中值回归，避免单次评价把难度钉死 */
  return Math.max(1, Math.min(10, next));
}
function fsrsUpdateStability(stability, difficulty, retrievability, rating){
  var s = Math.max(0.1, Number(stability) || 0.1);
  var d = Math.max(1, Math.min(10, Number(difficulty) || 5));
  var r = Math.max(0.01, Math.min(0.99, Number(retrievability) || 0.9));
  if(rating <= 1)
    return Math.max(0.2, FSRS_W[11] * Math.pow(d, -FSRS_W[12]) * (Math.pow(s + 1, FSRS_W[13]) - 1) * Math.exp(FSRS_W[14] * (1 - r)));
  var hard = rating === 2 ? FSRS_W[15] : 1;
  return Math.max(0.2, s * (1 + Math.exp(FSRS_W[8]) * (11 - d) * Math.pow(s, -FSRS_W[9]) * (Math.exp(FSRS_W[10] * (1 - r)) - 1) * hard));
}
function fsrsStateOfCard(card){
  var hist = (card && Array.isArray(card.history)) ? card.history.filter(Boolean) : [];
  /* history 已保存 intervalBefore；从当前 interval 开始重放会把同一段历史累计两次，
   * 让影子模型随时间虚增稳定性。首条缺失时才退回当前卡间隔。 */
  var S = hist.length ? Math.max(1, Number(hist[0].intervalBefore) || 1)
    : Math.max(1, parseInt(card && card.interval, 10) || 1);
  var D = 5, lastAt = 0;
  hist.forEach(function(h, i){
    var at = parseInt(h.at, 10) || 0;
    var elapsed = lastAt && at ? (at - lastAt) / DAY : Math.max(0, Number(h.intervalBefore) || (i ? 1 : 0));
    var r = fsrsRetrievability(elapsed, S);
    var rating = fsrsRatingOf(h.signal);
    S = fsrsUpdateStability(S, D, r, rating);
    D = fsrsUpdateDifficulty(D, rating);
    if(at) lastAt = at;
  });
  return { stability: Math.max(0.2, S), difficulty: D };
}
function collectFSRSSamples(){
  var samples = [], cards = 0, events = 0, intervals = [];
  (lessonList() || []).forEach(function(L){
    var s = null;
    try{ s = peekSession(L.id); }catch(e){ s = null; }
    if(!s) return;
    (s.reviews || []).forEach(function(card){
      var hist = (card && Array.isArray(card.history)) ? card.history.filter(Boolean) : [];
      if(!hist.length) return;
      cards++;
      /* 与 fsrsStateOfCard 同口径：从历史起点重放，不能把当前 interval 再当成初始状态。 */
      var S = Math.max(1, Number(hist[0].intervalBefore) || 1), D = 5, lastAt = 0;
      hist.forEach(function(h, i){
        var at = parseInt(h.at, 10) || 0;
        var elapsed = lastAt && at ? (at - lastAt) / DAY : Math.max(0, Number(h.intervalBefore) || (i ? 1 : 0));
        var r = fsrsRetrievability(elapsed, S);
        var rating = fsrsRatingOf(h.signal);
        var y = rating === 3 ? 1 : (rating === 2 ? 0.5 : 0);
        if(i > 0 && elapsed >= 0.25) samples.push({ r: r, y: y, elapsed: elapsed, interval: Math.max(1, Number(h.intervalBefore) || 1) });
        S = fsrsUpdateStability(S, D, r, rating);
        D = fsrsUpdateDifficulty(D, rating);
        if(at) lastAt = at;
        events++;
        intervals.push(parseInt(h.intervalAfter, 10) || 0);
      });
    });
  });
  return { samples: samples, cards: cards, events: events, intervals: intervals.filter(Boolean) };
}
function brierScore(samples, predict){
  if(!samples.length) return null;
  var n = 0;
  samples.forEach(function(x){ var p = Math.max(0.01, Math.min(0.99, predict(x))); n += (p - x.y) * (p - x.y); });
  return n / samples.length;
}
function logLossScore(samples, predict){
  if(!samples.length) return null;
  var n = 0;
  samples.forEach(function(x){
    var p = Math.max(0.01, Math.min(0.99, predict(x)));
    n += -(x.y * Math.log(p) + (1 - x.y) * Math.log(1 - p));
  });
  return n / samples.length;
}
function meanOf(arr){
  if(!arr || !arr.length) return 0;
  return arr.reduce(function(n, x){ return n + (Number(x) || 0); }, 0) / arr.length;
}
function fsrsEvaluate(opts){
  opts = opts || {};
  var ds = collectFSRSSamples();
  var samples = ds.samples;
  if(samples.length < 4)
    return { ok: true, insufficient: true, samples: samples.length, cards: ds.cards,
      reason: "复习样本不足（至少 4 次到期复习），先积累真实复习记录。" };
  var fsrs = {
    brier: brierScore(samples, function(x){ return x.r; }),
    logLoss: logLossScore(samples, function(x){ return x.r; })
  };
  var baseline = {
    brier: brierScore(samples, function(){ return FSRS_TARGET_RETENTION; }),
    logLoss: logLossScore(samples, function(){ return FSRS_TARGET_RETENTION; })
  };
  var improvement = baseline.brier - fsrs.brier;
  var fsrsDays = meanOf(ds.intervals);
  var recommend = samples.length >= 12 && improvement > 0.01 && fsrs.logLoss < baseline.logLoss;
  return {
    ok: true, insufficient: false, samples: samples.length, cards: ds.cards, events: ds.events,
    fsrs: fsrs, baseline: baseline, improvement: improvement,
    burden: { fsrsDays: fsrsDays, reviews: samples.length },
    recommend: recommend,
    verdict: recommend ? "fsrs-better" : (improvement > 0 ? "inconclusive" : "baseline-better")
  };
}
function readFSRS(){
  try{
    var raw = rawGetKey(FSRS_KEY);
    if(!raw) return { mode: "off", updatedAt: 0 };
    var v = JSON.parse(raw);
    return { mode: v && v.mode === "shadow" ? "shadow" : "off", updatedAt: parseInt(v && v.updatedAt, 10) || 0 };
  }catch(e){ return { mode: "off", updatedAt: 0 }; }
}
function setFSRSMode(mode, now){
  var m = mode === "shadow" ? "shadow" : "off";
  var w = writeKey(FSRS_KEY, JSON.stringify({ mode: m, updatedAt: now == null ? Date.now() : now }));
  return { ok: w.ok, mode: m, durableSaved: w.durableSaved, error: w.error || null };
}
function fsrsShadow(now){
  now = now || Date.now();
  var items = [], absDelta = 0, n = 0;
  (lessonList() || []).forEach(function(L){
    var s = null;
    try{ s = peekSession(L.id); }catch(e){ s = null; }
    if(!s) return;
    (s.reviews || []).forEach(function(card){
      if(!card || card.status !== "pending" || card.suspended) return;
      if(parseInt(card.due, 10) > now) return;
      var st = fsrsStateOfCard(card);
      var fInterval = fsrsIntervalFor(st.stability, FSRS_TARGET_RETENTION);
      var last = parseInt(card.lastReviewAt, 10) || parseInt(card.createdAt, 10) || now;
      var fDue = reviewDueAt(last, fInterval);
      var delta = Math.round((fDue - (parseInt(card.due, 10) || now)) / DAY);
      absDelta += Math.abs(delta);
      n++;
      items.push({
        lessonId: L.id, reviewId: card.id, kpId: card.kpId || "",
        stability: Math.round(st.stability * 100) / 100,
        interval: parseInt(card.interval, 10) || 1, fsrsInterval: fInterval,
        due: parseInt(card.due, 10) || 0, fsrsDue: fDue, deltaDays: delta
      });
    });
  });
  items.sort(function(a, b){ return Math.abs(b.deltaDays) - Math.abs(a.deltaDays); });
  return {
    mode: readFSRS().mode, targetRetention: FSRS_TARGET_RETENTION,
    dueCards: n, items: items.slice(0, 20),
    avgAbsDeltaDays: n ? Math.round(absDelta / n * 10) / 10 : 0,
    note: "影子建议不改实际 due；先比较校准误差与复习负担，再决定是否上线。"
  };
}
function fsrsStatus(now){
  var mode = readFSRS();
  return {
    mode: mode.mode, targetRetention: FSRS_TARGET_RETENTION,
    shadow: mode.mode === "shadow" ? fsrsShadow(now) : null,
    maxHistory: 12
  };
}
function applyFSRS(){
  return {
    ok: false, reason: "shadow-only", applied: false,
    message: "P1 只做离线评估与影子计算：不修改实际 due。评估通过并由用户显式开启后才允许上线。"
  };
}

ext.cardContentVersion = cardContentVersion;
ext.manualCardVersion = manualCardVersion;
ext.cardFrontOf = cardFrontOf;
ext.cardBackOf = cardBackOf;
ext.cardStandardOf = cardStandardOf;
ext.cardCurrentVersionOf = cardCurrentVersionOf;
ext.deckCardsOf = deckCardsOf;
ext.deckOverview = deckOverview;
ext.addMistakeCard = addMistakeCard;
ext.addManualCard = addManualCard;
ext.cardHasDuplicate = cardHasDuplicate;
ext.updateManualCard = updateManualCard;
ext.removeCard = removeCard;
ext.cardQualityOf = cardQualityOf;
ext.sampleVerify = sampleVerify;
ext.repairCard = repairCard;
ext.fsrsRetrievability = fsrsRetrievability;
ext.fsrsIntervalFor = fsrsIntervalFor;
ext.fsrsRatingOf = fsrsRatingOf;
ext.fsrsUpdateDifficulty = fsrsUpdateDifficulty;
ext.fsrsUpdateStability = fsrsUpdateStability;
ext.fsrsStateOfCard = fsrsStateOfCard;
ext.collectFSRSSamples = collectFSRSSamples;
ext.brierScore = brierScore;
ext.logLossScore = logLossScore;
ext.meanOf = meanOf;
ext.fsrsEvaluate = fsrsEvaluate;
ext.readFSRS = readFSRS;
ext.setFSRSMode = setFSRSMode;
ext.fsrsShadow = fsrsShadow;
ext.fsrsStatus = fsrsStatus;
ext.applyFSRS = applyFSRS;
})(typeof window !== "undefined" ? window : this);
