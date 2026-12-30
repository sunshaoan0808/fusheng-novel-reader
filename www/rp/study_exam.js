/* 同修结业考核（RP_STUDY_EXAM）：纯本地的结业卷生成、自动判分、错题回顾与结业章。
 * 题目来自课程知识点已有的 verify / question，不调用模型、不发起网络请求。
 * 奖励只记本地最好成绩与结业章，不引入能量/充值/付费。 */
(function(root){
"use strict";
var STORE_KEY = "nd_rp_study_exam_v1";
function clone(o){ try{ return JSON.parse(JSON.stringify(o)); }catch(e){ return o; } }
function readStore(){
  try{
    if(typeof localStorage === "undefined") return {};
    var raw = localStorage.getItem(STORE_KEY);
    var o = raw ? JSON.parse(raw) : {};
    return (o && typeof o === "object" && !Array.isArray(o)) ? o : {};
  }catch(e){ return {}; }
}
function writeStore(o){
  try{
    if(typeof localStorage === "undefined") return false;
    var raw = localStorage.getItem(STORE_KEY);
    if(raw != null){
      try{ var old = JSON.parse(raw); if(!old || typeof old !== "object" || Array.isArray(old)) throw Error("exam shape"); }
      catch(e){
        try{ localStorage.setItem(STORE_KEY + ":corrupt:" + Date.now(), raw); }catch(backupError){}
        return false;
      }
    }
    localStorage.setItem(STORE_KEY, JSON.stringify(o));
    return true;
  }catch(e){ return false; }
}
function expectKind(expect){
  if(!expect || typeof expect !== "object") return "open";
  if(expect.type === "number") return "number";
  if(expect.type === "keywords") return "keywords";
  return "open";
}
/* 从 lesson.kps[].steps[] 收集 verify 优先的题目，最多 max 道；无 verify 时回退 step 问题，
 * 仍不足用知识点标题补「一句话说明」开放题，保证至少 3 道。 */
function buildExam(lesson, opts){
  opts = opts || {};
  var max = Math.max(1, Math.min(12, opts.max || 6));
  var L = lesson || {};
  var qs = [], seen = {}, i, j;
  var kps = Array.isArray(L.kps) ? L.kps : [];
  for(i = 0; i < kps.length && qs.length < max; i++){
    var kp = kps[i] || {};
    var steps = Array.isArray(kp.steps) ? kp.steps : [];
    for(j = 0; j < steps.length && qs.length < max; j++){
      var st = steps[j] || {};
      var v = st.verify && typeof st.verify === "object" ? st.verify : null;
      var prompt = v && v.question ? String(v.question) : (st.question ? String(st.question) : "");
      var expect = v && v.expect ? v.expect : (st.expect || null);
      if(!prompt || seen[prompt]) continue;
      seen[prompt] = 1;
      qs.push({ id: "q" + (qs.length + 1), kpId: kp.id || ("kp" + i), prompt: prompt,
        kind: expectKind(expect), expect: clone(expect), explain: String(st.explain || "") });
    }
  }
  for(i = 0; i < kps.length && qs.length < 3 && qs.length < max; i++){
    var k2 = kps[i] || {};
    var title = String(k2.title || "").trim();
    if(!title) continue;
    var p2 = "用自己的话说明「" + title + "」的要点。";
    if(seen[p2]) continue;
    seen[p2] = 1;
    qs.push({ id: "q" + (qs.length + 1), kpId: k2.id || ("kp" + i), prompt: p2,
      kind: "open", expect: { minChars: 10 }, explain: String(k2.summary || L.summary || "").slice(0, 240) });
  }
  return { lessonId: String(L.id || ""), title: String(L.title || "同修"), questions: qs,
    createdAt: Date.now(), passRatio: opts.passRatio || 0.6 };
}
function norm(s){
  return String(s == null ? "" : s).replace(/\s+/g, "").replace(/[，。！？；：、,.!?;:]/g, "").toLowerCase();
}
function gradeQuestion(q, answer){
  var a = String(answer == null ? "" : answer).trim();
  var e = q && q.expect && typeof q.expect === "object" ? q.expect : {};
  var ok = false, note = "";
  if(q && q.kind === "number" || e.type === "number"){
    var v = Number(String(a).replace(/[^0-9.\-−]/g, "").replace("−", "-"));
    if(a !== "" && isFinite(v)){
      var vals = Array.isArray(e.values) ? e.values : [];
      var tol = Math.abs(Number(e.tolerance != null ? e.tolerance : 0.1));
      for(var i = 0; i < vals.length; i++){
        if(Math.abs(v - Number(vals[i])) <= tol){ ok = true; break; }
      }
    }
    if(!ok) note = "数值或符号不对";
  } else if(q && q.kind === "keywords" || e.type === "keywords"){
    var na = norm(a);
    var all = Array.isArray(e.all) ? e.all : [];
    var any = Array.isArray(e.any) ? e.any : [];
    var negs = Array.isArray(e.negatives) ? e.negatives : [];
    var hitAll = all.every(function(x){ return na.indexOf(norm(x)) >= 0; });
    var hitAny = !any.length || any.some(function(x){ return na.indexOf(norm(x)) >= 0; });
    var hitNeg = negs.some(function(x){ return na.indexOf(norm(x)) >= 0; });
    ok = !!na && hitAll && hitAny && !hitNeg;
    if(!ok) note = hitNeg ? "出现了相反的判断" : (!hitAll ? "漏掉了要点" : "没有答到关键词");
  } else {
    var minChars = Number(e.minChars || 8);
    ok = norm(a).length >= minChars;
    if(!ok) note = "回答过短，至少写 " + minChars + " 个字";
  }
  return { ok: ok, note: note };
}
function grade(exam, answers){
  var E = exam || {};
  var qs = Array.isArray(E.questions) ? E.questions : [];
  var arr = Array.isArray(answers) ? answers : [];
  var map = (answers && typeof answers === "object" && !Array.isArray(answers)) ? answers : null;
  var details = [], correct = 0;
  for(var i = 0; i < qs.length; i++){
    var q = qs[i] || {};
    var a = map ? (map[q.id] != null ? map[q.id] : "") : (arr[i] != null ? arr[i] : "");
    var g = gradeQuestion(q, a);
    if(g.ok) correct++;
    details.push({ id: q.id, prompt: q.prompt, answer: String(a || ""), ok: g.ok, note: g.note,
      explain: q.explain || "", correctHint: hintFor(q) });
  }
  var total = qs.length;
  var ratio = total ? correct / total : 0;
  var passRatio = Number(E.passRatio || 0.6);
  return { lessonId: E.lessonId || "", score: correct, total: total, ratio: ratio,
    percent: Math.round(ratio * 100), passed: total > 0 && ratio >= passRatio, details: details };
}
function hintFor(q){
  var e = q && q.expect && typeof q.expect === "object" ? q.expect : {};
  if(e.type === "number" && Array.isArray(e.values) && e.values.length) return "参考答案：" + e.values.join(" / ");
  if(e.type === "keywords") return "参考答案要点：" + ((e.all || []).concat(e.any || [])).join(" / ");
  return "";
}
function medalFor(lessonId){
  var s = readStore()[String(lessonId || "")];
  return !!(s && s.passed);
}
function recordAttempt(exam, result){
  var S = readStore();
  var id = String((exam && exam.lessonId) || (result && result.lessonId) || "");
  if(!id) return null;
  var cur = S[id] && typeof S[id] === "object" ? S[id] : {};
  var pct = result ? Number(result.percent) : 0;
  var next = { attempts: (Number(cur.attempts) || 0) + 1,
    best: Math.max(Number(cur.best) || 0, pct), lastScore: pct,
    passed: !!(cur.passed || (result && result.passed)), bestAt: Date.now() };
  S[id] = next;
  if(!writeStore(S)) return { persisted: false, error: "考核库读取或保存失败，原记录未覆盖。" };
  return Object.assign({ persisted: true }, next);
}
function getStats(lessonId){
  var v = readStore()[String(lessonId || "")];
  return (v && typeof v === "object") ? { attempts: Number(v.attempts) || 0, best: Number(v.best) || 0,
    lastScore: Number(v.lastScore) || 0, passed: !!v.passed, bestAt: Number(v.bestAt) || 0 } : null;
}
function resetStats(lessonId){
  var S = readStore();
  delete S[String(lessonId || "")];
  return writeStore(S);
}
var api = { STORE_KEY: STORE_KEY, buildExam: buildExam, grade: grade, gradeQuestion: gradeQuestion,
  recordAttempt: recordAttempt, getStats: getStats, medalFor: medalFor, resetStats: resetStats };
if(root) root.RP_STUDY_EXAM = api;
if(typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof globalThis !== "undefined" ? globalThis : this);
