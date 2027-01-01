/* 浮生 · app 分段 28：同修一级入口路由（P0-r1，2026-12-14）
 * 底栏「同修」→ 今天（默认根页）。根层只切换 今天 / 课程 / 手札；详情、设置、
 * 课堂、复习各自独占一屏，进入后收掉根层导航。课堂与复习仍由 app_study.js 渲染，
 * 本文件只负责路由、返回栈、懒加载桥和三个根页的数据拼装。
 *
 * 返回契约：
 *  - 根页（today/courses/journal）__backAction=null，交给全局规则（退出 App）；
 *  - 深页 __backAction=studyBack()，按 parent 回到上一屏，不跨到书架；
 *  - 从书架/世界/消息直接把同修课当深链打开时，parent 固定为「今天」。
 *
 * 导航与数据分离：本文件只读 ND_STUDY 的查询接口，不隐式开课。点「继续」才进课堂。
 */
"use strict";

var STUDY_ROOTS = ["today", "courses", "journal"];
var STUDY_DEFAULT_PARENT = {
  todayAll: "today",
  course: "courses",
  settings: "course",
  manage: "course",
  journalDetail: "journal",
  weekly: "journal",
  profile: "journal",
  wrongbook: "journal",
  wrongRetry: "wrongbook",
  cards: "journal",
  plan: "journal",
  goal: "courses",
  review: "today",
  classroom: "today"
};
/* 路由状态：target 只带身份（courseId/reviewId/kpId），不复制业务数据。 */
var STUDY_NAV = { route: "today", target: null, parent: null, filter: "active", crewDraft: null };
window.STUDY_NAV = STUDY_NAV;
/* 同修内部路由；parent.route 不在此列时表示「回到同修之外的原页」。 */
var STUDY_ROUTE_NAMES = STUDY_ROOTS.concat(Object.keys(STUDY_DEFAULT_PARENT));

function studyRouteEsc(s){
  if(typeof esc === "function") return esc(s);
  return String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;")
    .replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}
function studyRouteIcon(name, size){
  try{ if(typeof icon === "function") return icon(name, size || 20); }catch(e){ /* fall through */ }
  return "";
}
function studyRouteLoaded(){
  return typeof ND_STUDY !== "undefined" && ND_STUDY
    && typeof ND_STUDY.getTodaySlice === "function"
    && typeof window.showStudy === "function";
}
function studyRouteNow(){ return Date.now(); }
function studyRouteSlice(){
  try{ return ND_STUDY.getTodaySlice({ now: studyRouteNow() }); }
  catch(e){ return null; }
}
function studyRouteTitle(t, s){
  try{
    titleEl.textContent = t || "同修";
    subEl.textContent = s == null ? "" : s;
  }catch(e){ /* vm/测试环境没有顶栏 */ }
}
function studyRouteScrollTop(){
  try{ if(window.__scrollKeepReset) window.__scrollKeepReset(); }catch(e){ /* ignore */ }
  try{ window.scrollTo(0, 0); }catch(e){ /* ignore */ }
}
function studyRouteMount(html){
  try{ view.innerHTML = html; }catch(e){ console.warn("[fusheng]", e && e.message || e); }
}

/* ---------- 进入 / 返回 ---------- */
function studyRouteRoot(route){ return STUDY_ROOTS.indexOf(String(route || "")) >= 0; }
function studyRouteParentOf(route, prev, target, returnTo){
  if(returnTo){
    if(typeof returnTo === "string") return { route: returnTo, target: null };
    if(returnTo.route) return { route: returnTo.route, target: returnTo.target || null };
  }
  if(prev && prev.route && prev.route !== route
     && !(prev.route === "classroom" || prev.route === "review" || prev.route === "weekly" || prev.route === "profile"))
    return { route: prev.route, target: prev.target || null };
  var p = STUDY_DEFAULT_PARENT[route];
  if(!p) return null;
  return { route: p, target: (p === "course" && target && target.courseId)
    ? { courseId: target.courseId } : null };
}
function openStudy(route, target, returnTo){
  route = String(route || "today");
  var fromOutside = (typeof NAV === "undefined" || NAV !== "study");
  var outsideNav = (fromOutside && typeof NAV === "string" && NAV) ? NAV : "product";
  var prev = { route: STUDY_NAV.route, target: STUDY_NAV.target };
  if(route !== prev.route || String(target && target.courseId || "") !== String(prev.target && prev.target.courseId || "")) STUDY_NAV.crewDraft = null;
  STUDY_NAV.route = route;
  STUDY_NAV.target = target || null;
  if(studyRouteRoot(route)) STUDY_NAV.parent = null;
  else if(fromOutside) STUDY_NAV.parent = (returnTo && returnTo.route) ? returnTo
    : (typeof returnTo === "string" ? { route: returnTo, target: null } : { route: outsideNav, target: null });
  else STUDY_NAV.parent = studyRouteParentOf(route, prev, STUDY_NAV.target, returnTo);
  if(typeof NAV !== "undefined" && NAV === "study"){ studyRouteShow(); return; }
  if(typeof setNav === "function") setNav("study");
}
window.openStudy = openStudy;

function studyBack(){
  STUDY_NAV.crewDraft = null;
  var p = STUDY_NAV.parent;
  if(!p || !p.route) return false;
  /* 从书架/世界/消息深链进来：原路回到发起页，不在同修里造一个假根页。 */
  if(STUDY_ROUTE_NAMES.indexOf(p.route) < 0){
    if(typeof setNav === "function") setNav(p.route);
    return true;
  }
  var target = p.target || null;
  STUDY_NAV.route = p.route;
  STUDY_NAV.target = target;
  STUDY_NAV.parent = studyRouteRoot(p.route) ? null
    : studyRouteParentOf(p.route, null, target, null);
  studyRouteShow();
  return true;
}
window.studyBack = studyBack;

/* ---------- 懒加载桥 ---------- */
function studyRouteSkeleton(msg){
  studyRouteMount(`<div class="study-route"><div class="study-route-skel" role="status">`
    + `<div class="empty">${studyRouteEsc(msg || "正在打开同修…")}</div></div></div>`);
  studyRouteTitle("同修", "");
}
function studyRouteLoadFailed(e){
  var msg = (e && e.message) ? e.message : "模块加载失败";
  studyRouteMount(`<div class="study-route"><div class="study-route-error">`
    + `<div class="empty">同修模块加载失败<br><span style="font-size:calc(12px * var(--fs))">${studyRouteEsc(msg)}</span></div>`
    + `<div class="study-route-acts"><button class="btn" type="button" onclick="studyRouteRetry()">重试</button>`
    + `<button class="btn ghost" type="button" onclick="setNav('product')">回书架</button></div></div></div>`);
}
function studyRouteRetry(){
  STUDY_NAV.route = STUDY_NAV.route || "today";
  studyRouteShow();
}
window.studyRouteRetry = studyRouteRetry;

/* 每次路由渲染都重置根层状态：迟到回调只能重画当前 route。 */
function studyRouteShow(){
  if(typeof NAV !== "undefined" && NAV !== "study") return; /* 用户已离开同修 */
  STUDY_NAV.route = STUDY_NAV.route || "today";
  if(!studyRouteLoaded()){
    studyRouteSkeleton();
    var tok = (typeof __navToken === "function") ? __navToken() : null;
    if(typeof RP_LAZY === "undefined" || typeof RP_LAZY.ensureGroup !== "function"){
      studyRouteLoadFailed(new Error("懒加载器未加载"));
      return;
    }
    RP_LAZY.ensureGroup("studyui").then(function(){
      if(typeof __navStale === "function" && __navStale(tok)) return;
      if(typeof NAV !== "undefined" && NAV !== "study") return;
      studyRouteShow();
    }).catch(function(e){
      if(typeof __navStale === "function" && __navStale(tok)) return;
      studyRouteLoadFailed(e);
    });
    return;
  }
  try{ document.body.classList.remove("studymode", "studyreviewmode"); }catch(e){ /* ignore */ }
  var route = STUDY_NAV.route;
  if(route === "import"){
    if(window.__studyUI && window.__studyUI.importing && typeof window.showStudy === "function"){ window.showStudy(); return; }
    route = "courses"; STUDY_NAV.route = "courses"; STUDY_NAV.parent = null;
  }
  /* 目标向导是一次性页面：离开后不能把面板带进课堂。 */
  if(route !== "goal" && window.__studyUI && window.__studyUI.goalOpen) window.__studyUI.goalOpen = false;
  if(route === "classroom"){
    studyRouteEnterClassroom();
    return;
  }
  if(route === "review"){
    if(typeof window.showStudyReview === "function"){
      try{ window.showStudyReview(STUDY_NAV.target || null); }catch(e){ studyRouteLoadFailed(e); }
    }
    return;
  }
  if(route === "weekly"){
    if(typeof window.showStudyWeekly === "function") window.showStudyWeekly();
    return;
  }
  if(route === "profile"){
    if(typeof window.showStudyProfile === "function") window.showStudyProfile();
    return;
  }
  __backAction = STUDY_NAV.parent ? function(){ if(!studyBack()) setNav("product"); } : null;
  studyRouteScrollTop();
  if(route === "today") studyRouteRenderToday();
  else if(route === "todayAll") studyRouteRenderTodayAll();
  else if(route === "courses") studyRouteRenderCourses();
  else if(route === "course") studyRouteRenderCourse();
  else if(route === "settings") studyRouteRenderSettings();
  else if(route === "manage") studyRouteRenderManage();
  else if(route === "journal") studyRouteJournalHTML();
  else if(route === "goal") studyRouteRenderGoal();
  else if(route === "journalDetail") studyRouteJournalDetail();
  else if(route === "wrongbook") studyRouteWrongbookHTML();
  else if(route === "wrongRetry") studyRouteWrongRetryHTML();
  else if(route === "cards") studyRouteCardsHTML();
  else if(route === "plan") studyRoutePlanHTML();
  else { STUDY_NAV.route = "today"; studyRouteRenderToday(); }
}
window.studyRouteShow = studyRouteShow;
/* 详情页里改导师/模式后由 app_study 的旧处理函数回问；根页/详情由本文件重画。 */
function studyRouteRefresh(){
  if(typeof NAV !== "undefined" && NAV !== "study") return true;
  if(STUDY_NAV.route === "classroom") return false;
  studyRouteShow();
  return true;
}
window.studyRouteRefresh = studyRouteRefresh;

/* ---------- 根层导航 ---------- */
function studyRouteTabsHTML(active){
  var items = [["today", "今天"], ["courses", "课程"], ["journal", "手札"]];
  return `<div class="study-route-tabs" role="tablist" aria-label="同修">`
    + items.map(function(it){
      var on = it[0] === active;
      return `<button type="button" role="tab" aria-selected="${on ? "true" : "false"}" `
        + `class="study-route-tab${on ? " on" : ""}" onclick="studyRouteTab('${jq(it[0])}')">${it[1]}</button>`;
    }).join("")
    + `</div>`;
}
window.studyRouteTab = function(route){
  if(!studyRouteRoot(route)) return;
  openStudy(route, null);
};
function studyRouteBackHTML(label){
  return `<button class="back" type="button" onclick="studyBack()">‹ ${studyRouteEsc(label || "同修")}</button>`;
}

/* ---------- 今天 ---------- */
function studyRouteTaskTutor(t){
  var name = (t && t.tutor && t.tutor.name) || "吴用";
  return name;
}
function studyRouteTaskGo(kind, courseId, reviewId, kpId){
  if(kind === "review") openStudy("review", { courseId: courseId || "", reviewId: reviewId || "", kpId: kpId || "" });
  else openStudy("classroom", { courseId: courseId || "" });
}
window.studyRouteTaskGo = studyRouteTaskGo;
function studyRouteTaskMore(){
  openStudy("todayAll", null, "today");
}
window.studyRouteTaskMore = studyRouteTaskMore;

function studyDashMasteryShort(state){
  return ({
    mastered: "已掌握", classroom: "课堂通过", taught: "讲解后", historical: "历史通过",
    review: "待复习", derived: "已推导", hinted: "已提示", stuck: "卡住", asking: "提问中", "new": "未学"
  })[state] || "未学";
}
function studyDashCollect(now){
  var out = {
    now: now, slice: null, lessons: [], plan: null, decks: null, wrong: null,
    today: null, due: null, current: null,
    totalKps: 0, mastered: 0, evidence: 0, doneSteps: 0, totalSteps: 0,
    readyCourses: 0, rawCourses: 0, startedCourses: 0,
    weekDays: 0, weekSteps: 0, streak: 0, todayStudied: false, hasLearning: false
  };
  try{ out.slice = ND_STUDY.getTodaySlice({ now: now }); }catch(e){ out.slice = null; }
  try{ out.lessons = ND_STUDY.lessons(now) || []; }catch(e){ out.lessons = []; }
  try{ out.plan = ND_STUDY.planOverview(now); }catch(e){ out.plan = null; }
  try{ out.decks = ND_STUDY.deckOverview(now); }catch(e){ out.decks = null; }
  try{ out.wrong = ND_STUDY.wrongbook(now, { includeResolved: true }); }catch(e){ out.wrong = null; }
  try{ out.today = ND_STUDY.todayStudy(now); }catch(e){ out.today = null; }
  try{ out.due = ND_STUDY.dueSummary(now); }catch(e){ out.due = null; }
  out.lessons.forEach(function(c){
    if(!c) return;
    if(!c.kps){ out.rawCourses++; return; }
    var s = null;
    try{ s = ND_STUDY.readSession(c.id); }catch(e){ s = null; }
    if(s) out.startedCourses++;
    /* 本地样课未开始时不混进学习进度分母；导入课与已开课都计入。 */
    if(!s && c.builtin) return;
    out.readyCourses++;
    out.totalKps += Math.max(0, parseInt(c.kps, 10) || 0);
    out.doneSteps += Math.max(0, parseInt(c.done, 10) || 0);
    out.totalSteps += Math.max(0, parseInt(c.total, 10) || 0);
    if(!s) return;
    out.evidence += Array.isArray(s.evidence) ? s.evidence.length : 0;
    if(!c.done && !c.due && !c.completed) return;
    var L = null;
    try{ L = ND_STUDY.lessonById(c.id); }catch(e){ L = null; }
    if(!L || !L.kps) return;
    L.kps.forEach(function(kp){
      var m = "new";
      try{ m = ND_STUDY.masteryOf(c.id, kp.id, now) || "new"; }catch(e){ m = "new"; }
      if(m === "mastered") out.mastered++;
    });
  });
  out.weekDays = out.today ? (parseInt(out.today.weekDays, 10) || 0) : 0;
  out.weekSteps = out.today ? (parseInt(out.today.weekSteps, 10) || 0) : 0;
  out.streak = out.due ? (parseInt(out.due.streak, 10) || 0) : 0;
  out.todayStudied = !!(out.due && out.due.todayStudied);
  out.current = studyDashPickCurrent(out, now);
  out.hasLearning = out.startedCourses > 0 || out.evidence > 0 || out.streak > 0
    || !!(out.slice && out.slice.reviewsDue > 0)
    || !!(out.decks && out.decks.totalCards > 0)
    || !!(out.wrong && out.wrong.total > 0);
  return out;
}
function studyDashPickCurrent(out, now){
  var curId = "";
  var un = out.due && out.due.unfinished;
  if(un && un.id) curId = un.id;
  if(!curId){
    var cl = null;
    try{ cl = ND_STUDY.currentLesson(); }catch(e){ cl = null; }
    if(cl && cl.id && cl.kps && cl.kps.length){
      var s0 = null;
      try{ s0 = ND_STUDY.readSession(cl.id); }catch(e){ s0 = null; }
      if(s0) curId = cl.id;
    }
  }
  if(!curId){
    for(var i = 0; i < out.lessons.length; i++){
      var c = out.lessons[i];
      if(!c || !c.kps) continue;
      var si = null;
      try{ si = ND_STUDY.readSession(c.id); }catch(e){ si = null; }
      if(si){ curId = c.id; break; }
    }
  }
  if(!curId) return null;
  var L = null, s = null, prog = null;
  try{
    L = ND_STUDY.lessonById(curId);
    s = ND_STUDY.readSession(curId);
    prog = ND_STUDY.lessonProgress(curId, now);
  }catch(e){ L = null; }
  if(!L || !L.kps || !L.kps.length) return null;
  var kp = null;
  if(s){ try{ kp = ND_STUDY.currentKp(s); }catch(e){ kp = null; } }
  if(!kp) kp = L.kps[0];
  var prompt = "";
  if(s){ try{ prompt = ND_STUDY.currentPrompt(s) || ""; }catch(e){ prompt = ""; } }
  if(!prompt && kp && kp.steps && kp.steps[0]) prompt = kp.steps[0].question || "";
  var done = false;
  if(s){ try{ done = ND_STUDY.runDone(s); }catch(e){ done = false; } }
  var mastery = "new";
  try{ mastery = ND_STUDY.masteryOf(curId, kp.id, now) || "new"; }catch(e){ mastery = "new"; }
  var kps = (L.kps || []).map(function(k){
    var st = "new";
    try{ st = ND_STUDY.masteryOf(curId, k.id, now) || "new"; }catch(e){ st = "new"; }
    return { id: k.id, title: k.title || k.id, state: st };
  });
  return {
    id: curId, title: L.title || "",
    tutorName: (prog && prog.tutorName) || "吴用",
    kps: kps, kp: kp, prompt: prompt,
    done: (prog && prog.done) || 0,
    total: (prog && prog.total) || 0,
    pct: (prog && prog.pct) || 0,
    completed: done || !!(prog && prog.completed),
    mastery: mastery
  };
}
function studyDashStat(n, label, sub){
  return `<div class="study-dash-stat"><div class="study-dash-n">${studyRouteEsc(n)}</div>`
    + `<div class="study-dash-l">${studyRouteEsc(label)}</div>`
    + (sub ? `<div class="study-dash-s">${studyRouteEsc(sub)}</div>` : "") + `</div>`;
}

window.studyChooseSkill = function(id){
  if(!ND_STUDY._internal.ext.chooseTutorSkill(id) && typeof toast === "function") toast("教法未能保存到本机");
};
function studyRhythmHTML(now){
  var day = new Date(now).getDay();
  var rhythm = ["回看周报", "定小目标", "学新知", "做复习", "换例练习", "试着复述", "补错题"];
  var ext = ND_STUDY._internal && ND_STUDY._internal.ext;
  var skills = ext && ext.tutorSkills && ext.tutorSkills();
  return `<div class="study-dash-plan"><span>周节拍 · 建议 <b aria-current="date">周${"日一二三四五六"[day]} · ${rhythm[day]}</b></span>`
    + `<button type="button" class="study-route-link" onclick="openStudy('weekly')">周报 ›</button></div>`
    + (skills ? `<label>导师教法包（下次 AI 提问）<select onchange="studyChooseSkill(this.value)">`
      + skills.list.map(function(s){ return `<option value="${s.id}"${s === skills.current ? " selected" : ""}>${studyRouteEsc(s.label)}</option>`; }).join("")
      + `</select></label>` : "");
}
function studyRouteRenderToday(){
  var now = studyRouteNow();
  var D = studyDashCollect(now);
  var slice = D.slice;
  /* P1-r2：进入同修根页只记录到访；间隔 ≥7 天才进入中断恢复，不改任何课程进度。 */
  try{ ND_STUDY.studyVisit(now); }catch(e){ /* 计划记录失败不挡今天 */ }
  var primary = (slice && Array.isArray(slice.shown) && slice.shown[0]) || null;
  var hidden = (slice && slice.hidden) || 0;
  var deferred = (slice && Array.isArray(slice.deferred)) ? slice.deferred.length : 0;
  var remaining = Math.max(hidden, ((slice && slice.total) || 0) - 1);
  var courses = D.lessons;
  var html = `<div class="study-route study-route-today">` + studyRouteTabsHTML("today");
  try{
    var rec = ND_STUDY.recoveryPlan(now);
    if(rec.interrupted && !rec.accepted){
      html += `<div class="study-p1-banner">` + studyRouteEsc("离开 " + rec.daysAway + " 天。先用两问找回手感，不补作业。")
        + ` <button type="button" class="study-route-link" onclick="openStudy('plan')">看恢复路线 ›</button></div>`;
    }
  }catch(e){ /* 恢复提示失败不挡今天 */ }

  html += studyRhythmHTML(now);
  /* 1) 今日任务：仍是一张主卡，余量给文字链接。 */
  html += `<section class="study-dash-sec study-dash-tasks" aria-label="今日任务">`
    + `<div class="study-dash-h"><span class="study-dash-title">今日任务</span>`
    + `<span class="study-dash-meta">${slice ? studyRouteEsc((slice.total || 0) + " 件待办") : "待办读取中"}</span></div>`;
  if(primary){
    var kind = primary.kind || "lesson";
    var line = kind === "review"
      ? `到期复习 · ${studyRouteEsc(primary.title || "上次没记牢的那一题")}`
      : (kind === "habit" ? `习惯 · 连续 ${Number(primary.streak) || 0} 天` : `停在「${studyRouteEsc(primary.title || "这一课")}」`);
    var reason = primary.reason || "";
    html += `<div class="study-hero">`
      + `<div class="study-hero-by">${studyRouteEsc(studyRouteTaskTutor(primary))}${primary.goalType ? " · " + studyRouteEsc(primary.goalType) : ""}</div>`
      + `<div class="study-hero-line">${line}</div>`
      + (reason ? `<div class="study-hero-why">${studyRouteEsc(reason)}</div>` : "")
      + `<button type="button" class="btn study-hero-go" onclick="studyRouteTaskGo('${jq(kind)}','${jq(primary.target && primary.target.courseId)}','${jq(primary.target && primary.target.reviewId)}','${jq(primary.target && primary.target.kpId)}')">`
      + `${kind === "review" ? "做今日一题" : "继续这一问"}</button>`
      + `</div>`;
    if(remaining > 0){
      html += `<div class="study-route-more"><button type="button" class="study-route-link" onclick="studyRouteTaskMore()">其他待办 ${remaining} ›</button></div>`;
    }
    if(deferred > 0){
      html += `<div class="study-route-foot"><button type="button" class="study-route-link" onclick="studyRouteTaskMore()">顺延中的 ${deferred} 项 ›</button></div>`;
    }
  } else if(courses.some(function(c){ return !c.builtin; })){
    var unfinished = courses.filter(function(c){ return !c.completed && c.done > 0; })[0]
      || courses.filter(function(c){ return !c.completed; })[0] || courses[0];
    html += `<div class="study-hero study-hero-quiet">`
      + `<div class="study-hero-by">${studyRouteEsc(unfinished && unfinished.tutorName || "吴用")}</div>`
      + `<div class="study-hero-line">今天没有到期的事</div>`
      + `<div class="study-hero-why">想学就选一门继续；不想学，安静离开也可以。</div>`
      + `<button type="button" class="btn ghost study-hero-go" onclick="openStudy('courses')">选一门继续</button>`
      + `</div>`;
  } else {
    html += `<div class="study-hero study-hero-sample">`
      + `<div class="study-hero-by">吴用 · 实验设计（本地样课）</div>`
      + `<div class="study-hero-line">先看一个数：实测比预测多了多少？</div>`
      + `<div class="study-hero-why">不用先配模型。这一问是脚本课，5 分钟内就能留下第一条手札。</div>`
      + `<button type="button" class="btn study-hero-go" onclick="openStudy('classroom',{courseId:'doe-interaction'})">从这一问开始</button>`
      + `<button type="button" class="btn ghost study-hero-alt" onclick="studyRouteNewCourse()">用自己的书</button>`
      + `</div>`;
  }
  /* 计划真实数据：已接受计划 / 偏差建议 / 节奏正常，只读展示。 */
  if(D.plan){
    var p = D.plan.plan || {};
    var dayKey = "";
    try{ dayKey = ND_STUDY.studyDayKey(now); }catch(e){ dayKey = ""; }
    var planLine = "";
    if(p.revision && p.dayKey === dayKey){
      planLine = "今日计划：最多 " + (parseInt(p.todayLimit, 10) || 1) + " 件 · 日量 " + (parseInt(p.minuteBudget, 10) || 20) + " 分钟";
    } else if(D.plan.deviation && D.plan.deviation.needsReplan){
      planLine = "进度有偏差：" + (D.plan.deviation.reason || "积压偏多") + "，可看今日重规划";
    } else {
      var daily = (D.plan.deviation && D.plan.deviation.dailyMinutes) || 20;
      planLine = "今日计划：日量 " + daily + " 分钟 · 节奏正常";
    }
    html += `<div class="study-dash-plan"><span>${studyRouteEsc(planLine)}</span>`
      + `<button type="button" class="study-dash-link" onclick="openStudy('plan')">计划与恢复 ›</button></div>`;
  }
  html += `</section>`;

  /* 2) 学习进度 / 连续天数：活动账本、掌握证据与课程步数。 */
  html += `<section class="study-dash-sec study-dash-progress" aria-label="学习进度">`
    + `<div class="study-dash-h"><span class="study-dash-title">学习进度</span>`
    + `<span class="study-dash-meta">${D.streak > 0 ? studyRouteEsc("连续 " + D.streak + " 天") : "从第一问开始"}</span></div>`;
  if(!D.hasLearning){
    html += `<div class="study-dash-empty">还没有学习记录。<br>`
      + `<span>完成第一问后，这里会记下连续天数、已掌握知识点和本周步数。</span></div>`;
  } else {
    var overallPct = D.totalSteps ? Math.round(D.doneSteps * 100 / D.totalSteps) : 0;
    html += `<div class="study-dash-stats">`
      + studyDashStat(D.streak + " 天", "连续天数", D.todayStudied ? "今天已学" : (D.streak ? "今天还没学" : "今天开始第一问"))
      + studyDashStat(D.mastered + "/" + D.totalKps, "已掌握知识点", "课堂独立 + 隔日复习")
      + studyDashStat(D.weekDays + " 天", "本周学习", D.weekSteps + " 步")
      + studyDashStat(D.doneSteps + "/" + D.totalSteps, "课程步数", overallPct + "%")
      + `</div>`
      + `<div class="study-dash-bar" role="progressbar" aria-label="课程总进度" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${overallPct}"><i style="width:${overallPct}%"></i></div>`
      + `<div class="study-dash-sub">累计原答 ${D.evidence} 条 · 已开课 ${D.startedCourses} 门`
      + (D.rawCourses ? " · 待抽取知识点 " + D.rawCourses + " 门" : "") + `</div>`;
  }
  html += `</section>`;

  /* 3) 复习队列：闪卡到期数 + 错题待重练数（真实 deckOverview / wrongbook）。 */
  var flashDue = D.decks ? (parseInt(D.decks.due, 10) || 0) : ((slice && slice.reviewsDue) || 0);
  var flashTotal = D.decks ? (parseInt(D.decks.totalCards, 10) || 0) : 0;
  var wrongOpen = D.wrong ? (parseInt(D.wrong.open, 10) || 0) : 0;
  var wrongTotal = D.wrong ? (parseInt(D.wrong.total, 10) || 0) : 0;
  html += `<section class="study-dash-sec study-dash-review" aria-label="复习队列">`
    + `<div class="study-dash-h"><span class="study-dash-title">复习队列</span>`
    + `<span class="study-dash-meta">${studyRouteEsc("闪卡 " + flashDue + " 到期 · 错题 " + wrongOpen + " 待重练")}</span></div>`;
  if(!flashDue && !flashTotal && !wrongOpen && !wrongTotal){
    html += `<div class="study-dash-empty">复习队列是空的。<br>`
      + `<span>课堂结论会自动变成闪卡；答错的题会进错题本，到期后出现在这里。</span></div>`
      + `<div class="study-dash-acts">`
      + `<button type="button" class="btn ghost study-dash-act" onclick="openStudy('cards')">查看闪卡与卡组 ›</button>`
      + `<button type="button" class="btn ghost study-dash-act" onclick="openStudy('wrongbook')">错题本 ›</button>`
      + `</div>`;
  } else {
    html += `<div class="study-dash-queue">`
      + `<button type="button" class="study-dash-qrow" onclick="openStudy('review')">`
      + `<span class="study-dash-qt">闪卡复习</span>`
      + `<span class="study-dash-qn">${flashDue} <small>张到期 / 共 ${flashTotal} 张</small></span>`
      + `<span class="study-dash-qgo" aria-hidden="true">›</span></button>`
      + `<button type="button" class="study-dash-qrow" onclick="openStudy('wrongbook')">`
      + `<span class="study-dash-qt">错题重练</span>`
      + `<span class="study-dash-qn">${wrongOpen} <small>条待重练 / 共 ${wrongTotal} 条</small></span>`
      + `<span class="study-dash-qgo" aria-hidden="true">›</span></button>`
      + `</div>`
      + `<div class="study-dash-acts">`
      + (flashDue > 0 ? `<button type="button" class="btn study-dash-act" onclick="openStudy('review')">去复习（${flashDue}）›</button>` : "")
      + `<button type="button" class="btn ghost study-dash-act" onclick="openStudy('cards')">卡组管理 ›</button>`
      + `<button type="button" class="btn ghost study-dash-act" onclick="openStudy('wrongbook')">错题本 ›</button>`
      + `</div>`;
  }
  html += `</section>`;

  /* 4) 课程地图 / 当前课题卡 / 继续学习直达。 */
  var cur = D.current;
  html += `<section class="study-dash-sec study-dash-map" aria-label="课程地图">`
    + `<div class="study-dash-h"><span class="study-dash-title">课程地图</span>`
    + `<span class="study-dash-meta">${cur ? studyRouteEsc(cur.title) : "当前课题"}</span></div>`;
  if(cur){
    html += `<div class="study-dash-course">`
      + `<div class="study-dash-course-h"><span class="study-dash-course-t">${studyRouteEsc(cur.title)}</span>`
      + `<span class="study-dash-course-m">${studyRouteEsc(cur.tutorName)} · ${cur.done}/${cur.total} 步</span></div>`
      + `<div class="study-dash-bar"><i style="width:${Number(cur.pct) || 0}%"></i></div>`
      + `<div class="study-dash-kps">`
      + cur.kps.map(function(k){
        return `<span class="study-dash-kp state-${studyRouteEsc(k.state)}" title="${studyRouteEsc(studyDashMasteryShort(k.state))}">`
          + `<span class="study-dash-kp-t">${studyRouteEsc(k.title)}</span>`
          + `<em>${studyRouteEsc(studyDashMasteryShort(k.state))}</em></span>`;
      }).join("")
      + `</div></div>`;
    html += `<div class="study-dash-topic">`
      + `<div class="study-dash-topic-k">${cur.completed ? "本课已走完 · 当前课题" : "当前课题"}</div>`
      + `<div class="study-dash-topic-t">${studyRouteEsc((cur.kp && cur.kp.title) || "当前课题")}</div>`
      + (cur.prompt ? `<div class="study-dash-topic-q">${studyRouteEsc(cur.prompt)}</div>` : "")
      + `<div class="study-dash-topic-m">${studyRouteEsc(studyDashMasteryShort(cur.mastery))} · 课堂只做讲解与判分，结构、进度和复习都在这一页。</div>`
      + (cur.completed
        ? `<button type="button" class="btn ghost study-dash-go" onclick="openStudy('course',{courseId:'${jq(cur.id)}'})">看课程与开新节</button>`
        : `<button type="button" class="btn study-dash-go" onclick="openStudy('classroom',{courseId:'${jq(cur.id)}'})">继续学习 · 直达这一问</button>`)
      + `<div class="study-dash-links">`
      + `<button type="button" class="study-dash-link" onclick="openStudy('course',{courseId:'${jq(cur.id)}'})">课程详情 ›</button>`
      + `<button type="button" class="study-dash-link" onclick="openStudy('courses')">全部课程${D.lessons.length ? "（" + D.lessons.length + "）" : ""} ›</button>`
      + `</div></div>`;
  } else {
    html += `<div class="study-dash-empty">还没有可继续的课程。<br>`
      + (D.rawCourses
        ? `<span>已有 ${D.rawCourses} 门课还没抽取知识点，去课程页完成审校后就能开课。</span>`
        : `<span>先导入一本自己的书，或从本地样课走完第一问。</span>`)
      + `</div><div class="study-dash-acts">`
      + `<button type="button" class="btn study-dash-act" onclick="studyRouteNewCourse()">用自己的书</button>`
      + `<button type="button" class="btn ghost study-dash-act" onclick="openStudy('classroom',{courseId:'doe-interaction'})">从本地样课开始</button>`
      + `<button type="button" class="btn ghost study-dash-act" onclick="openStudy('courses')">课程列表 ›</button>`
      + `</div>`;
  }
  html += `</section>`;
  /* 剧情/原著提示保留在今天，而不是挤回书架；最多三条，20 门课不铺满首屏。 */
  try{ if(typeof studyShelfPlotHintHTML === "function") html += studyShelfPlotHintHTML(courses.slice(0, 3)); }
  catch(e){ /* 提示失败不挡今天 */ }
  html += `</div>`;
  studyRouteTitle("同修", "今天");
  studyRouteMount(html);
}

function studyRouteTaskRowHTML(t){
  if(!t || !t.target) return "";
  var kind = t.kind || "lesson";
  var title = kind === "review" ? `到期复习：${t.title || ""}` : t.title || "";
  var line = t.reason || "";
  return `<div class="study-task-row">`
    + `<button type="button" class="study-task-main" onclick="studyRouteTaskGo('${jq(kind)}','${jq(t.target.courseId)}','${jq(t.target.reviewId)}','${jq(t.target.kpId)}')">`
    + `<span class="study-task-t">${studyRouteEsc(title)}</span>`
    + `<span class="study-task-d">${studyRouteEsc(line)}</span>`
    + `<span class="study-task-go" aria-hidden="true">›</span></button>`
    + `<div class="study-task-acts">`
    + (kind === "lesson" && t.status !== "deferred"
      ? `<button type="button" class="study-task-act" onclick="studyRouteDefer('${jq(t.target.courseId)}')">顺延一天</button>`
        + `<button type="button" class="study-task-act" onclick="studyRouteShrink('${jq(t.target.courseId)}')">只学一点</button>` : "")
    + (t.status === "deferred"
      ? `<button type="button" class="study-task-act" onclick="studyRouteReopen('${jq(t.target.courseId)}')">取消顺延</button>` : "")
    + (kind === "review" ? `<button type="button" class="study-task-act" onclick="studyRouteDeferReview('${jq(t.target.courseId)}','${jq(t.target.reviewId)}')">明天再说</button>` : "")
    + `</div></div>`;
}
function studyRouteRenderTodayAll(){
  var slice = studyRouteSlice();
  var tasks = (slice && Array.isArray(slice.tasks)) ? slice.tasks : [];
  var html = studyRouteBackHTML("今天") + `<div class="study-route">`
    + `<div class="study-route-kicker">全部待办</div>`
    + `<div class="study-route-note">顺延、只学一点、归档重开都只改提醒，不删原答。点击到期卡直达该卡。</div>`;
  html += tasks.length ? tasks.map(studyRouteTaskRowHTML).join("")
    : `<div class="empty">现在没有待办。想学就从课程里选一门。</div>`;
  html += `</div>`;
  studyRouteTitle("同修", "全部待办");
  studyRouteMount(html);
}
function studyRouteAfterTaskAction(r){
  if(r && r.ok === false && typeof r.error === "string" && r.error){
    try{ if(typeof toast === "function"){ toast(r.error); return; } }catch(e){ /* ignore */ }
  }
  studyRouteShow();
}
window.studyRouteDefer = function(id){
  var r = null;
  try{ r = ND_STUDY.deferLesson(String(id || ""), 1, studyRouteNow()); }catch(e){ r = { ok: false }; }
  studyRouteAfterTaskAction(r);
};
window.studyRouteShrink = function(id){
  var s = null;
  try{ s = ND_STUDY.readSession(String(id || "")); }catch(e){ s = null; }
  if(!s){ studyRouteAfterTaskAction({ ok: false, error: "课程进度不存在。" }); return; }
  var kp = null;
  try{ kp = ND_STUDY.currentKp(s); }catch(e){ kp = null; }
  var ids = kp ? [kp.id] : [];
  var r = null;
  try{ r = ND_STUDY.setRunScope(String(id || ""), ids, studyRouteNow()); }catch(e){ r = { ok: false }; }
  studyRouteAfterTaskAction(r);
};
window.studyRouteReopen = function(id){
  var r = null;
  try{ r = ND_STUDY.clearDefer(String(id || ""), studyRouteNow()); }catch(e){ r = { ok: false }; }
  studyRouteAfterTaskAction(r);
};
window.studyRouteDeferReview = function(courseId, reviewId){
  var r = null;
  try{ r = ND_STUDY.deferReview(String(courseId || ""), String(reviewId || ""), studyRouteNow()); }catch(e){ r = { ok: false }; }
  studyRouteAfterTaskAction(r);
};

/* ---------- 课程 ---------- */
function studyRouteCourseCardHTML(c){
  var line = c.completed ? "已走完 · 可以重学或开新节"
    : (c.done > 0 ? `停在第 ${c.done}/${c.total} 步` : `还没开始 · ${c.kps} 个知识点`);
  return `<button type="button" class="study-course-row" onclick="studyRouteOpenCourse('${jq(c.id)}')">`
    + `<span class="study-course-t">${studyRouteEsc(c.title)}</span>`
    + `<span class="study-course-d">${studyRouteEsc(c.tutorName || "吴用")} · ${studyRouteEsc(line)}${c.due ? " · 到期 " + c.due : ""}</span>`
    + `<span class="study-course-bar"><i style="width:${Number(c.pct) || 0}%"></i></span>`
    + `<span class="study-course-go" aria-hidden="true">›</span></button>`;
}
function studyRouteRenderCourses(){
  var list = [];
  try{ list = ND_STUDY.lessons() || []; }catch(e){ list = []; }
  var filter = STUDY_NAV.filter || "active";
  var shown = filter === "active" ? list.filter(function(c){ return !c.completed; }) : list;
  if(!shown.length && filter === "active") shown = list; /* 全学完时仍给出重学入口 */
  var html = studyRouteTabsHTML("courses") + `<div class="study-route">`
    + `<div class="study-route-head"><div class="study-route-kicker">课程</div>`
    + `<button type="button" class="btn ghost study-route-new" onclick="studyRouteNewCourse()">新建课程</button></div>`
    + `<div class="study-route-filters" role="group" aria-label="课程筛选">`
    + `<button type="button" class="study-route-chip${filter === "active" ? " on" : ""}" onclick="studyRouteSetFilter('active')">进行中</button>`
    + `<button type="button" class="study-route-chip${filter === "all" ? " on" : ""}" onclick="studyRouteSetFilter('all')">全部</button></div>`
    + `<div class="study-route-acts"><button type="button" class="study-route-link" onclick="openStudy('goal')">更多目标 · 创作 / 备课 / 习惯 ›</button></div>`;
  html += shown.length ? shown.map(studyRouteCourseCardHTML).join("")
    : uiEmptyState({title:"还没有同修课程", reason:"先导入一本自己的书，或从本地样课开始学习。", primaryLabel:"从本地样课开始", primaryAction:"openStudy('classroom',{courseId:'doe-interaction'})", secondaryLabel:"回到书架", secondaryAction:"setNav('product')", icon:"学"});
  html += `</div>`;
  studyRouteTitle("同修", "课程");
  studyRouteMount(html);
}
window.studyRouteSetFilter = function(f){
  STUDY_NAV.filter = (f === "all") ? "all" : "active";
  studyRouteShow();
};
window.studyRouteOpenCourse = function(id){
  openStudy("course", { courseId: String(id || "") });
  };

function studyRouteCourseSession(id){
  try{ return ND_STUDY.readSession(String(id || "")); }catch(e){ return null; }
}
function studyRouteCoursePrimary(c, s){
  if(c && !Number(c.kps)) return { kind: "extract", label: "抽取并审校知识点" };
  if(!s) return { kind: "start", label: "开始第一课" };
  var done = false;
  try{ done = ND_STUDY.runDone(s); }catch(e){ done = false; }
  if(done) return { kind: "new", label: "开新一节" };
  return { kind: "continue", label: "继续这一问" };
}
function studyRouteRenderCourse(){
  var id = STUDY_NAV.target && STUDY_NAV.target.courseId;
  var c = null, L = null;
  try{ c = id ? ND_STUDY.lessonProgress(id) : null; L = id ? ND_STUDY.lessonById(id) : null; }catch(e){ c = null; }
  if(!c || !L){
    studyRouteMount(studyRouteBackHTML("课程") + `<div class="study-route"><div class="empty">这门课不存在或已删除。<br>`
      + `<button class="btn" type="button" onclick="openStudy('courses')">回到课程</button></div></div>`);
    return;
  }
  var s = studyRouteCourseSession(id);
  var primary = studyRouteCoursePrimary(c, s);
  var prompt = "";
  try{ if(s && !ND_STUDY.runDone(s)) prompt = ND_STUDY.currentPrompt(s) || ""; }catch(e){ prompt = ""; }
  var html = studyRouteBackHTML("课程") + `<div class="study-route study-route-course">`
    + `<h1 class="study-route-h1">${studyRouteEsc(c.title)}</h1>`
    + `<div class="study-route-meta">${studyRouteEsc(c.tutorName || "吴用")} · ${studyRouteEsc(c.done)}/${studyRouteEsc(c.total)} 步`
    + `${c.due ? " · 到期复习 " + studyRouteEsc(c.due) + " 张" : ""}</div>`
    + (prompt ? `<div class="study-course-prompt">上一问：${studyRouteEsc(prompt)}</div>` : "")
    + `<div class="study-primary"><button type="button" class="btn study-hero-go" onclick="studyRouteCourseGo('${jq(id)}')">${studyRouteEsc(primary.label)}</button></div>`
    + `<div class="study-route-links">`
    + `<button type="button" class="study-route-link" onclick="openStudy('settings',{courseId:'${jq(id)}'})">更换导师与课程设置 ›</button>`
    + `<button type="button" class="study-route-link" onclick="openStudy('journalDetail',{courseId:'${jq(id)}'},'course')">本次手札与证据 ›</button>`
    + `<button type="button" class="study-route-link" onclick="openStudy('manage',{courseId:'${jq(id)}'})">课程管理 ›</button>`
    + `</div></div>`;
  studyRouteTitle(c.title, c.tutorName || "");
  studyRouteMount(html);
}
window.studyRouteCourseGo = function(id){
  var s = studyRouteCourseSession(id);
  var c = null;
  try{ c = ND_STUDY.lessonProgress(String(id || "")); }catch(e){ c = null; }
  var primary = studyRouteCoursePrimary(c, s);
  if(primary.kind === "continue" || primary.kind === "extract"){
    openStudy("classroom", { courseId: String(id || "") });
    return;
  }
  var r = null;
  try{ r = ND_STUDY.startLesson(String(id || ""), studyRouteNow()); }catch(e){ r = null; }
  if(!r){
    try{ if(typeof toast === "function") toast("这节课缺少知识点，先完成审校再开课。"); }catch(e){ /* ignore */ }
    openStudy("classroom", { courseId: String(id || "") });
    return;
  }
  openStudy("classroom", { courseId: String(id || "") });
};

/* ---------- 新建目标（创作 / 备课 / 习惯各自的工作页入口） ---------- */
function studyRouteRenderGoal(){
  if(window.__studyUI){
    window.__studyUI.goalOpen = true;
    window.__studyUI.importing = false;
    window.__studyUI.goalMsg = "";
    window.__studyUI.goalMsgBad = false;
    window.__studyUI.goalBusy = false;
  }
  var html = studyRouteBackHTML("课程") + `<div class="study-route study-route-goal">`
    + `<div class="study-route-kicker">新建目标</div>`
    + `<div class="study-route-note">创作、备课、习惯各走自己的工作页；不虚增知识掌握。</div>`;
  if(typeof studyGoalPanelHTML === "function") html += studyGoalPanelHTML();
  else html += `<div class="empty">目标模板未加载。</div>`;
  html += `</div>`;
  studyRouteTitle("新建目标", "");
  studyRouteMount(html);
}

/* ---------- 课程设置 / 管理 ---------- */
function studyRouteRenderSettings(){
  var id = STUDY_NAV.target && STUDY_NAV.target.courseId;
  var c = null, L = null, s = null;
  try{ c = id ? ND_STUDY.lessonProgress(id) : null; L = id ? ND_STUDY.lessonById(id) : null; s = id ? ND_STUDY.readSession(id) : null; }
  catch(e){ c = null; }
  if(!c || !L){
    studyRouteMount(studyRouteBackHTML("课程") + `<div class="study-route"><div class="empty">课程不存在。</div></div>`);
    return;
  }
  try{ ND_STUDY.setLesson(id); }catch(e){ /* 设置需要把本课设为当前课 */ }
  var curTutor = "";
  try{ curTutor = ND_STUDY.courseTutorId(L) || ""; }catch(e){ curTutor = ""; }
  var opts = [];
  try{ opts = ND_STUDY.tutorOptions() || []; }catch(e){ opts = []; }
  var mode = "";
  try{ mode = localStorage.getItem("nd_study_mode") || ""; }catch(e){ mode = ""; }
  var st = { ready: false, model: "" };
  try{ st = ND_STUDY.llmStatus ? ND_STUDY.llmStatus() : st; }catch(e){ /* ignore */ }
  var html = studyRouteBackHTML("课程") + `<div class="study-route study-route-settings">`
    + `<div class="study-route-kicker">课程设置</div>`
    + `<h1 class="study-route-h1">${studyRouteEsc(c.title)}</h1>`
    + `<div class="study-set-block"><div class="study-set-t">主讲导师</div>`
    + `<select class="study-import-select" aria-label="主讲导师" onchange="studyRouteSetTutor(this.value)">`
    + `<option value=""${curTutor ? "" : " selected"}>跟随默认（吴用）</option>`
    + opts.map(function(e){
      return `<option value="${studyRouteEsc(e.id)}"${e.id === curTutor ? " selected" : ""}>${studyRouteEsc(e.name)}${e.novel ? "《" + studyRouteEsc(e.novel) + "》" : ""}</option>`;
    }).join("") + `</select>`
    + `<div class="hint">换导师只影响后续发言，不改判分标准和已有证据。经典导师为教学模拟。</div></div>`
    + `<div class="study-set-block"><div class="study-set-t">本次范围</div>`
    + (s ? `<div class="study-scope-chips">` + (L.kps || []).map(function(kp){
        var on = true;
        try{ on = (ND_STUDY.runKpsOf(s) || []).some(function(k){ return k.id === kp.id; }); }catch(e){ on = true; }
        return `<button type="button" class="study-scope-chip${on ? " on" : ""}" aria-pressed="${on ? "true" : "false"}" onclick="studyRouteToggleScope('${jq(kp.id)}')">${studyRouteEsc(kp.title)}</button>`;
      }).join("") + `</div>`
      + `<div class="hint">短课次只选 1–3 个知识点；走完只结束本次课，不把整章算完成。</div>`
      : `<div class="hint">还没开课。开始第一课后再圈本次范围。</div>`)
    + `</div>`
    + `<div class="study-set-block"><div class="study-set-t">主讲模式</div><div class="study-tgs" role="group" aria-label="主讲模式">`
    + `<button type="button" class="study-tg${mode === "script" ? " on" : ""}" onclick="studyRouteSetMode('script')">脚本</button>`
    + `<button type="button" class="study-tg${mode === "llm" ? " on" : ""}" onclick="studyRouteSetMode('llm')"${st.ready ? "" : " disabled"}>LLM 主讲</button>`
    + `</div><div class="hint">${st.ready ? "当前模型：" + studyRouteEsc(st.model) : "未配置对话模型 · 使用脚本台词，仍可先答。"}</div></div>`;
  html += `<div class="study-set-block"><div class="study-set-t">编组（可选）</div>`
    + `<div class="hint">主讲固定。陪练、考官、记录员只从经典收录里选，换人不冒领历史。</div>`
    + [`sparring|陪练`, `examiner|考官`, `recorder|记录员`].map(function(x){
      var parts = x.split("|"), role = parts[0], label = parts[1];
      var cls = [];
      try{ cls = ND_STUDY.classicOptions ? (ND_STUDY.classicOptions() || []) : []; }catch(e){ cls = []; }
      var cur = "";
      try{
        var g = ND_STUDY.crewOf(s) || null;
        if(g && g[role]) cur = String(g[role].pkgId || "") + "|" + String(g[role].name || "");
      }catch(e){ cur = ""; }
      if(STUDY_NAV.crewDraftCourse === id && STUDY_NAV.crewDraft && STUDY_NAV.crewDraft[role] != null) cur = STUDY_NAV.crewDraft[role];
      return `<label class="study-set-row"><span>${label}</span><select class="study-import-select" onchange="studyRouteCrewPick('${jq(role)}',this.value)">`
        + `<option value="">不设</option>`
        + cls.map(function(e){ return `<option value="${studyRouteEsc(e.id)}"${e.id === cur ? " selected" : ""}>${studyRouteEsc(e.name)}</option>`; }).join("")
        + `</select></label>`;
    }).join("")
    + `<div class="study-route-acts"><button class="btn ghost" type="button" onclick="studyRouteCrewSave()">保存编组</button></div></div>`;
  html += `<div class="study-set-block"><div class="study-set-t">暂停与归档</div>`
    + `<div class="study-route-acts"><button class="btn ghost" type="button" onclick="studyRoutePause()">暂停本次（保留断点）</button>`
    + `<button class="btn ghost" type="button" onclick="studyRouteReopenCourse()">归档重开</button>`
    + `<button class="btn ghost" type="button" onclick="studyExportData()">导出学习数据</button></div>`
    + `<div class="hint">返回时会自动保存断点；暂停只停本次课，不删任何原答。</div></div>`
    + `</div>`;
  studyRouteTitle("课程设置", c.tutorName || "");
  studyRouteMount(html);
}
window.studyRouteSetTutor = function(id){
  var cid = STUDY_NAV.target && STUDY_NAV.target.courseId;
  if(!cid) return;
  var r = null;
  try{ r = ND_STUDY.setCourseTutor(cid, String(id || "")); }catch(e){ r = { ok: false }; }
  if(r && r.ok === false){
    try{ if(typeof toast === "function") toast(r.error || "换导师失败"); }catch(e){ /* ignore */ }
  }
  studyRouteShow();
};
window.studyRouteSetMode = function(mode){
  var m = (mode === "llm") ? "llm" : "script";
  try{ localStorage.setItem("nd_study_mode", m); }catch(e){ /* ignore */ }
  if(window.__studyUI){
    window.__studyUI.mode = m;
    window.__studyUI.tutorKey = "";
    window.__studyUI.tutorText = "";
  }
  studyRouteShow();
};
window.studyRouteToggleScope = function(kpId){
  var cid = STUDY_NAV.target && STUDY_NAV.target.courseId;
  if(!cid) return;
  var L = null, s = null;
  try{ L = ND_STUDY.lessonById(cid); s = ND_STUDY.readSession(cid); }catch(e){ L = null; }
  if(!L || !s) return;
  var cur = [];
  try{ cur = (ND_STUDY.runKpsOf(s) || []).map(function(k){ return k.id; }); }catch(e){ cur = []; }
  var i = cur.indexOf(String(kpId || ""));
  if(i >= 0){ if(cur.length <= 1) return; cur.splice(i, 1); }
  else { if(cur.length >= 3) return; cur.push(String(kpId || "")); }
  var keep = (L.kps || []).map(function(k){ return k.id; }).filter(function(id){ return cur.indexOf(id) >= 0; });
  var r = null;
  try{ r = ND_STUDY.setRunScope(cid, keep, studyRouteNow()); }catch(e){ r = { ok: false }; }
  if(r && r.ok === false){
    try{ if(typeof toast === "function") toast(r.error || "范围保存失败"); }catch(e){ /* ignore */ }
  }
  studyRouteShow();
};
window.studyRouteCrewPick = function(role, val){
  if(!STUDY_NAV.crewDraft || STUDY_NAV.crewDraftCourse !== (STUDY_NAV.target && STUDY_NAV.target.courseId)) STUDY_NAV.crewDraft = {};
  STUDY_NAV.crewDraftCourse = STUDY_NAV.target && STUDY_NAV.target.courseId;
  STUDY_NAV.crewDraft[String(role || "")] = String(val || "");
  STUDY_NAV.crewPick = true;
};
window.studyRouteCrewSave = function(){
  var cid = STUDY_NAV.target && STUDY_NAV.target.courseId;
  if(!cid) return;
  if(STUDY_NAV.crewDraftCourse !== cid) STUDY_NAV.crewDraft = null;
  try{ ND_STUDY.setLesson(cid); }catch(e){ /* ignore */ }
  var s = studyRouteCourseSession(cid);
  var g = null;
  try{ g = ND_STUDY.crewOf(s) || {}; }catch(e){ g = {}; }
  var input = {
    sparring: (STUDY_NAV.crewDraft && STUDY_NAV.crewDraft.sparring != null) ? STUDY_NAV.crewDraft.sparring : (g.sparring ? g.sparring.pkgId + "|" + g.sparring.name : ""),
    examiner: (STUDY_NAV.crewDraft && STUDY_NAV.crewDraft.examiner != null) ? STUDY_NAV.crewDraft.examiner : (g.examiner ? g.examiner.pkgId + "|" + g.examiner.name : ""),
    recorder: (STUDY_NAV.crewDraft && STUDY_NAV.crewDraft.recorder != null) ? STUDY_NAV.crewDraft.recorder : (g.recorder ? g.recorder.pkgId + "|" + g.recorder.name : "")
  };
  var r = null;
  try{ r = ND_STUDY.setCrew(input, studyRouteNow()); }catch(e){ r = { ok: false }; }
  if(r && r.ok === false){
    try{ if(typeof toast === "function") toast(r.error || "编组保存失败"); }catch(e){ /* ignore */ }
    studyRouteShow(); return;
  } else if(r && r.durableSaved === false){
    try{ if(typeof toast === "function") toast("编组仅本次会话生效，尚未写入本机存储。"); }catch(e){}
    studyRouteShow(); return;
  } else if(r && r.rejected && r.rejected.length){
    try{ if(typeof toast === "function") toast("未写入：" + r.rejected.join("、")); }catch(e){ /* ignore */ }
  }
  STUDY_NAV.crewDraft = null;
  studyRouteShow();
};
window.studyRoutePause = function(){
  var cid = STUDY_NAV.target && STUDY_NAV.target.courseId;
  var r = null;
  try{ r = ND_STUDY.pause(studyRouteNow(), cid || undefined); }catch(e){ r = { ok: false }; }
  if(!r || r.ok === false || r.durableSaved === false){
    try{ if(typeof toast === "function") toast((r && r.error) || "暂停未落盘，刷新后可能丢失"); }catch(e){ /* ignore */ }
  }
  studyRouteShow();
};
window.studyRouteReopenCourse = function(){
  var cid = STUDY_NAV.target && STUDY_NAV.target.courseId;
  if(!cid) return;
  var r = null;
  try{ r = ND_STUDY.reopenLesson(cid, studyRouteNow()); }catch(e){ r = { ok: false }; }
  if(!r || r.ok === false || r.durableSaved === false){
    try{ if(typeof toast === "function") toast((r && r.error) || "重开未保存，刷新后可能丢失"); }catch(e){}
    return;
  }
  openStudy("classroom", { courseId: cid });
};
function studyRouteRenderManage(){
  var id = STUDY_NAV.target && STUDY_NAV.target.courseId;
  var c = null;
  try{ c = id ? ND_STUDY.lessonProgress(id) : null; }catch(e){ c = null; }
  if(!c){
    studyRouteMount(studyRouteBackHTML("课程") + `<div class="study-route"><div class="empty">课程不存在。</div></div>`);
    return;
  }
  var html = studyRouteBackHTML("课程") + `<div class="study-route study-route-manage">`
    + `<div class="study-route-kicker">课程管理</div>`
    + `<h1 class="study-route-h1">${studyRouteEsc(c.title)}</h1>`
    + `<div class="study-route-note">删除会一并移除这门课的进度、原答证据、复习卡与教材原文，且不能恢复。想保留证据，先导出学习数据。</div>`
    + `<div class="study-route-acts"><button class="btn ghost" type="button" onclick="studyExportData()">先导出学习数据</button>`
    + (c.builtin ? "" : `<button class="btn danger" type="button" onclick="studyRouteDelete()">删除这门课</button>`)
    + `</div></div>`;
  studyRouteTitle("课程管理", c.title || "");
  studyRouteMount(html);
}
window.studyRouteDelete = async function(){
  var id = STUDY_NAV.target && STUDY_NAV.target.courseId;
  if(!id) return;
  if(typeof uiConfirm !== "function"){
    try{ if(typeof toast === "function") toast("当前环境不支持确认对话框。"); }catch(e){ /* ignore */ }
    return;
  }
  var L = null;
  try{ L = ND_STUDY.lessonById(id); }catch(e){ L = null; }
  var ok = false;
  try{
    ok = await uiConfirm("删除课程", "删除「" + studyRouteEsc((L && L.title) || id) + "」及其进度、原答证据、复习卡和教材原文？此操作不能恢复。", "删除");
  }catch(e){ ok = false; }
  if(!ok) return;
  var r = null;
  try{ r = ND_STUDY.deleteCourse(id); }catch(e){ r = { ok: false }; }
  if(r && r.ok === false){
    try{ if(typeof toast === "function") toast(r.error || "删除失败"); }catch(e){ /* ignore */ }
    studyRouteShow();
    return;
  }
  openStudy("courses");
};
window.studyRouteNewCourse = function(){
  STUDY_NAV.route = "import";
  if(typeof window.studyImportStart === "function"){
    window.studyImportStart();
    return;
  }
  openStudy("courses");
};

/* ---------- 手札 ---------- */
function studyRouteJournalEntries(){
  var out = [];
  var list = [];
  try{ list = ND_STUDY.lessonList() || []; }catch(e){ list = []; }
  list.forEach(function(L){
    if(!L || !L.id) return;
    var s = null;
    try{ s = ND_STUDY.readSession(L.id); }catch(e){ s = null; }
    if(!s) return;
    var ev = Array.isArray(s.evidence) ? s.evidence : [];
    if(!ev.length && !s.completedAt && !s.runCompletedAt) return;
    var at = s.completedAt || s.runCompletedAt || s.updatedAt || s.startedAt || 0;
    var tutor = "吴用";
    try{ tutor = (ND_STUDY.tutorPersonaFor(L) || {}).name || tutor; }catch(e){ /* ignore */ }
    out.push({ lessonId: L.id, title: L.title || "", tutorName: tutor, at: at, evidence: ev.length, session: s, lesson: L });
  });
  out.sort(function(a, b){ return (b.at || 0) - (a.at || 0); });
  return out;
}
function studyRouteJournalHTML(){
  var rows = studyRouteJournalEntries();
  var html = studyRouteTabsHTML("journal") + `<div class="study-route">`
    + `<div class="study-route-kicker">手札</div>`
    + `<div class="study-route-note">按课次时间线。点开一次课，先看一句原话和一个未解点，再往下查全量证据。</div>`
    + `<div class="study-route-cats" role="group" aria-label="手札分类">`
    + `<button type="button" class="study-route-cat" onclick="openStudy('wrongbook')">错题本 ›</button>`
    + `<button type="button" class="study-route-cat" onclick="openStudy('cards')">闪卡与卡组 ›</button>`
    + `<button type="button" class="study-route-cat" onclick="openStudy('plan')">计划与恢复 ›</button>`
    + `</div>`;
  html += rows.length ? rows.map(function(r){
    return `<button type="button" class="study-journal-row" onclick="openStudy('journalDetail',{courseId:'${jq(r.lessonId)}'})">`
      + `<span class="study-journal-t">${studyRouteEsc(r.title)}</span>`
      + `<span class="study-journal-d">${studyRouteEsc(r.tutorName)} · ${studyRouteEsc(studyFmt(r.at))} · ${r.evidence} 条证据</span>`
      + `<span class="study-journal-go" aria-hidden="true">›</span></button>`;
  }).join("")
    : `<div class="empty">还没有手札。<br><span style="font-size:calc(12px * var(--fs))">在课堂里独立答对第一问，下次下课就会留下原话和约定。</span></div>`;
  html += `<div class="study-route-links">`
    + `<button type="button" class="study-route-link" onclick="openStudy('weekly')">学习周报 ›</button>`
    + `<button type="button" class="study-route-link" onclick="openStudy('profile')">我的画像 ›</button>`
    + `</div></div>`;
  studyRouteMount(html);
}
function studyFmt(ts){
  try{
    var d = new Date(ts);
    return (d.getMonth() + 1) + " 月 " + d.getDate() + " 日";
  }catch(e){ return ""; }
}
function studyRouteJournalDetail(){
  var id = STUDY_NAV.target && STUDY_NAV.target.courseId;
  var L = null, s = null;
  try{ L = id ? ND_STUDY.lessonById(id) : null; s = id ? ND_STUDY.readSession(id) : null; }catch(e){ L = null; s = null; }
  if(!L || !s){
    studyRouteMount(studyRouteBackHTML("手札") + `<div class="study-route"><div class="empty">这次课的记录不存在。</div></div>`);
    return;
  }
  var tutor = "吴用";
  try{ tutor = (ND_STUDY.tutorPersonaFor(L) || {}).name || tutor; }catch(e){ /* ignore */ }
  var card = null;
  try{ card = s.afterCard || ND_STUDY.buildAfterCard(s, studyRouteNow()); }catch(e){ card = null; }
  var ev = Array.isArray(s.evidence) ? s.evidence.slice() : [];
  var said = null;
  for(var i = ev.length - 1; i >= 0; i--){
    if(ev[i] && String(ev[i].answer || "").trim()){ said = ev[i]; break; }
  }
  var unresolved = "";
  if(card){
    var pend = Array.isArray(card.pendingPoints) && card.pendingPoints[0];
    var outs = (card.outcomes && Array.isArray(card.outcomes.unresolved)) ? card.outcomes.unresolved[0] : null;
    var stuck = (Array.isArray(card.stuckPoints) ? card.stuckPoints : []).filter(function(x){
      return x && x.indexOf("都自己推出来了") < 0 && x.indexOf("暂未卡住") < 0;
    })[0];
    unresolved = (pend && (pend.question || pend.answer)) || (outs && (outs.title || outs.answer)) || stuck || "";
  }
  var next = (card && card.nextPromise) || "下次同修：回来先不看原文复述一遍。";
  var html = studyRouteBackHTML("手札") + `<div class="study-route study-route-journal-detail">`
    + `<div class="study-route-kicker">本次手札</div>`
    + `<h1 class="study-route-h1">${studyRouteEsc(L.title || "")}</h1>`
    + `<div class="study-route-meta">${studyRouteEsc(tutor)} · ${studyRouteEsc(studyFmt(s.completedAt || s.updatedAt || studyRouteNow()))}</div>`
    + `<div class="study-journal-quote"><div class="study-journal-q-k">你说</div>`
    + `<div class="study-journal-q-b">“${studyRouteEsc(said ? said.answer : "这一课还没有留下作答原话。")}”</div>`
    + (said && said.question ? `<div class="study-journal-q-s">导师问：${studyRouteEsc(said.question)}</div>` : "")
    + `</div>`
    + `<div class="study-journal-unresolved"><div class="study-journal-q-k">${unresolved ? "还要验证" : "这次的结论"}</div>`
    + `<div class="study-journal-u-b">${studyRouteEsc(unresolved || (card && card.conclusion) || "没有未解点。")}</div></div>`
    + `<div class="study-journal-next"><div class="study-journal-q-k">下次约定</div>`
    + `<div class="study-journal-n-b">${studyRouteEsc(next)}</div>`
    + `<div class="study-journal-acts"><button class="btn" type="button" onclick="studyRouteAgree()" disabled title="明日约题尚未启用">约明天再试一题</button>`
    + `<button class="btn ghost" type="button" onclick="openStudy('journal')">稍后再定</button></div></div>`
    + `<details class="study-journal-all"><summary>查看原答与依据（${ev.length} 条）</summary>`;
  html += ev.length ? ev.map(function(e){
    var label = e.verdict === "correct" ? "成立" : (e.verdict === "unjudged" || e.pendingJudge ? "待判" : (e.mode === "review" ? "复习" : "未成立"));
    return `<div class="study-journal-ev"><div class="study-journal-ev-q">${studyRouteEsc(e.question || "")}</div>`
      + `<div class="study-journal-ev-a">「${studyRouteEsc(e.answer || "")}」</div>`
      + `<div class="study-journal-ev-v">${studyRouteEsc(label)}${e.independent === true ? " · 独立作答" : ""}</div></div>`;
  }).join("") : `<div class="hint">还没有证据。</div>`;
  html += `</details>`;
  if(Array.isArray(card && card.stuckPoints) && card.stuckPoints.length){
    html += `<div class="study-journal-stuck"><div class="study-journal-q-k">卡住点</div>`
      + card.stuckPoints.map(function(x){ return `<div class="kvline">${studyRouteEsc(x)}</div>`; }).join("") + `</div>`;
  }
  /* 目标产出（可复制教案 / 考官点评 / 习惯记录）与复习安排：全量向下查。 */
  if(typeof studyDoneHTML === "function"){
    try{ html += `<details class="study-journal-all"><summary>复习安排、变式题与本次产出</summary>`
      + studyDoneHTML(s, true) + `</details>`; }catch(e){ /* 全量渲染失败不挡手札 */ }
  }
  html += `</div>`;
  studyRouteTitle("本次手札", tutor);
  studyRouteMount(html);
}
window.studyRouteAgree = function(){
  try{ if(typeof toast === "function") toast("明日约题尚未启用，请在课程中手动继续学习。"); }catch(e){ /* ignore */ }
  openStudy("today");
};
window.studyRouteAgreeTomorrow = function(){
  var id = STUDY_NAV.target && STUDY_NAV.target.courseId;
  openStudy("journalDetail", { courseId: id || "" }, "classroom");
};

/* ---------- 课堂 / 复习入口（课堂仍由 app_study.js 渲染） ---------- */
function studyRouteEnterClassroom(){
  var t = STUDY_NAV.target || {};
  /* 从导入/目标页误回课堂时，先把一次性页面状态清掉。 */
  if(window.__studyUI) window.__studyUI.importing = false;
  if(t.courseId){
    var ok = false;
    try{ ok = ND_STUDY.setLesson(String(t.courseId)); }catch(e){ ok = false; }
    if(!ok){
      studyRouteMount(studyRouteBackHTML("昨天") + `<div class="study-route"><div class="empty">这门课已归档或删除。<br>`
        + `<button class="btn" type="button" onclick="openStudy('courses')">回到课程目录</button></div></div>`);
      return;
    }
  }
  var s = null;
  try{ s = ND_STUDY.resume(); }catch(e){ s = null; }
  /* 点「继续」直接回到上次那一问：有暂停点就解除暂停，而不是先停一页「已暂停」。 */
  if(s && s.pausedAt){
    try{
      var unpaused = ND_STUDY.unpause(studyRouteNow(), s.lessonId);
      if(!unpaused || !unpaused.ok || unpaused.durableSaved === false){
        if(window.__studyUI) window.__studyUI.notice = (unpaused && unpaused.error) || "继续状态仅在本次会话保留，未落盘。";
        if(typeof toast === "function") toast((unpaused && unpaused.error) || "继续状态未落盘。");
      }
    }catch(e){ if(typeof toast === "function") toast("继续失败，暂停点未更新。"); }
  }
  if(window.__studyUI) window.__studyUI.focus = !!(s && !ND_STUDY.runDone(s));
  if(typeof window.showStudy === "function") window.showStudy();
}
window.studyRouteEnterClassroom = studyRouteEnterClassroom;

/* ---------- P1-r2：错题本 / 闪卡卡组 / 计划与恢复 ---------- */
var __studyP1UI = {
  msg: "", msgBad: false,
  retry: null, retryGeneration: 0, retryBusy: false, retryError: "", retryResult: null, retryAttempt: "",
  cardMsg: "", verify: null, fsrs: null
};
window.__studyP1UI = __studyP1UI;
function studyP1Now(){ return studyRouteNow(); }
function studyP1SetMsg(msg, bad){ __studyP1UI.msg = msg || ""; __studyP1UI.msgBad = !!bad; }
function studyP1MsgHTML(){
  return __studyP1UI.msg ? `<div class="study-p1-msg${__studyP1UI.msgBad ? " bad" : ""}" role="status">${studyRouteEsc(__studyP1UI.msg)}</div>` : "";
}
function studyP1Date(ts){
  var n = parseInt(ts, 10) || 0;
  if(!n) return "—";
  try{ return studyFmt(n); }catch(e){ return ""; }
}

function studyRouteWrongbookHTML(){
  var book = null;
  try{ book = ND_STUDY.wrongbook(studyP1Now(), { includeResolved: true }); }
  catch(e){ book = null; }
  if(!book){
    studyRouteMount(studyRouteBackHTML("手札") + `<div class="study-route"><div class="empty">错题本读取失败，请稍后重试。</div></div>`);
    return;
  }
  var html = studyRouteBackHTML("手札") + `<div class="study-route study-route-p1">`
    + `<div class="study-route-kicker">错题本</div>`
    + `<div class="study-route-note">由作答证据自动入册：待判不算错；同一知识点、同一版本、同一错因只记一条。两次不同日独立换例答对才归档。</div>`
    + studyP1MsgHTML()
    + `<div class="study-p1-sum">${book.open} 条待处理 · ${book.resolved} 条已归档</div>`
    + `<div class="study-p1-chips">`
    + (book.kinds || []).filter(function(k){ return k.count > 0; }).map(function(k){
      return `<span class="study-p1-chip static">${studyRouteEsc(k.label)} ${k.count}</span>`;
    }).join("")
    + `</div>`;
  if(!book.entries.length){
    html += `<div class="empty">还没有错题。<br><span style="font-size:calc(12px * var(--fs))">判错的作答会自动进来；待判和未成立的复述不算。</span></div>`;
  } else {
    html += book.entries.map(function(e){
      var status = e.resolved ? "已归档" : (e.status === "retrying" ? "重练中" : "待重练");
      return `<div class="study-p1-row">`
        + `<div class="study-p1-t">${studyRouteEsc(e.kpTitle)} <span class="study-p1-tag">${studyRouteEsc(e.kindLabel)}</span></div>`
        + `<div class="study-p1-d">${studyRouteEsc(e.lessonTitle)} · 答了 ${e.count} 次 · 最近 ${studyP1Date(e.lastAt)} · ${status}${e.retryDays && e.retryDays.length ? " · 已独立换例 " + e.retryDays.length + " 天" : ""}</div>`
        + (e.question ? `<div class="study-p1-q">${studyRouteEsc(e.question)}</div>` : "")
        + (e.answer ? `<div class="study-p1-a">你说：「${studyRouteEsc(e.answer)}」</div>` : "")
        + `<div class="study-p1-acts">`
        + `<button type="button" class="btn ghost" onclick="studyP1Retry('${jq(e.id)}')">换例重练</button>`
        + `<button type="button" class="btn ghost" onclick="studyP1CardFromWrong('${jq(e.id)}')">存进闪卡</button>`
        + `</div></div>`;
    }).join("");
  }
  html += `</div>`;
  studyRouteTitle("错题本", book.open ? book.open + " 条待处理" : "已清空");
  studyRouteMount(html);
}

function studyRouteWrongRetryHTML(){
  var t = STUDY_NAV.target || {};
  var retry = __studyP1UI.retry;
  var back = studyRouteBackHTML("错题本");
  if(!retry || String(retry.id) !== String(t.retryId || "")){
    studyRouteMount(back + `<div class="study-route"><div class="empty">这次重练已过期。<br>`
      + `<button class="btn ghost" type="button" onclick="openStudy('wrongbook')">回错题本</button></div></div>`);
    return;
  }
  var res = __studyP1UI.retryResult;
  var html = back + `<div class="study-route study-route-p1">`
    + `<div class="study-route-kicker">换例重练</div>`
    + `<div class="study-p1-t">${studyRouteEsc(retry.focus || "同一知识点，换一个例子")}</div>`
    + `<div class="study-p1-q big">${studyRouteEsc(retry.question)}</div>`;
  if(!res){
    html += `<textarea id="studyWrongRetryInput" class="study-p1-in" rows="3" autocomplete="off" placeholder="写下这次的重练答案"></textarea>`;
    if(__studyP1UI.retryError) html += `<div class="study-p1-msg bad" role="status">${studyRouteEsc(__studyP1UI.retryError)}</div>`;
    html += `<div class="study-p1-acts"><button type="button" class="btn" onclick="studyP1SubmitRetry()"${__studyP1UI.retryBusy ? " disabled" : ""}>`
      + `${__studyP1UI.retryBusy ? "判定中…" : "提交重练"}</button>`
      + `<button type="button" class="btn ghost" onclick="openStudy('wrongbook')">先回去</button></div>`;
  } else {
    var ok = res.verdict === "correct";
    html += `<div class="study-p1-result ${ok ? "ok" : (res.verdict === "unjudged" ? "pending" : "bad")}" role="status">`
      + `${studyRouteEsc(res.feedback || (ok ? "这次接住了。" : "这次还没接住。"))}</div>`;
    if(res.durableSaved === false) html += `<div class="study-p1-msg bad" role="status">${studyRouteEsc(__studyP1UI.retryError || "仅本次会话保留，尚未写入本机存储，刷新后可能丢失。")}</div>`;
    if(res.resolved && res.durableSaved !== false) html += `<div class="study-p1-note">这条错题已归档：两个不同本地日独立换例答对。</div>`;
    else if(ok) html += `<div class="study-p1-note">再隔一天换例答对一次，才会归档。</div>`;
    if(res.entry && res.entry.retryDays && res.entry.retryDays.length)
      html += `<div class="study-p1-note">已独立换例：${studyRouteEsc(res.entry.retryDays.join("、"))}</div>`;
    html += `<div class="study-p1-acts"><button type="button" class="btn ghost" onclick="studyP1Retry('${jq(retry.entryId)}')">再换一个例子</button>`
      + `<button type="button" class="btn" onclick="openStudy('wrongbook')">回错题本</button></div>`;
  }
  html += `</div>`;
  studyRouteTitle("换例重练", retry.focus || "");
  studyRouteMount(html);
}

function studyRouteCardsHTML(){
  var now = studyP1Now();
  var activeId = "";
  try{ activeId = (ND_STUDY.currentLesson() || {}).id || ""; }catch(e){ activeId = ""; }
  var selected = String((STUDY_NAV.target && STUDY_NAV.target.lessonId) || activeId || "");
  var ov = null;
  try{ ov = ND_STUDY.deckOverview(now); }catch(e){ ov = null; }
  var cards = [];
  if(selected){
    try{ cards = ND_STUDY.deckCardsOf(selected, now) || []; }catch(e){ cards = []; ov = null; }
  }
  if(!ov){
    studyRouteMount(studyRouteBackHTML("手札") + `<div class="study-route"><div class="empty">卡组读取失败，请稍后重试。</div></div>`);
    return;
  }
  var html = studyRouteBackHTML("手札") + `<div class="study-route study-route-p1">`
    + `<div class="study-route-kicker">闪卡与卡组</div>`
    + `<div class="study-route-note">三种来源：课堂结论自动成卡、错题一键入卡、手写卡片。抽样检查会暂停题面泄题、版本过旧或重复的卡，先修好再复习。</div>`
    + studyP1MsgHTML()
    + `<div class="study-p1-sum">${ov.totalCards} 张卡 · ${ov.due} 张到期</div>`;
  html += `<div class="study-p1-chips">`
    + ov.decks.map(function(d){
      var on = String(d.deckId) === selected;
      return `<button type="button" class="study-p1-chip${on ? " on" : ""}" onclick="openStudy('cards',{lessonId:'${jq(d.deckId)}'})">`
        + `${studyRouteEsc(d.title)} · ${d.due} 到期</button>`;
    }).join("")
    + `</div>`;
  if(!ov.decks.length){
    html += `<div class="empty">还没有闪卡。<br><span style="font-size:calc(12px * var(--fs))">先开一门课；下课后课堂结论会自动成卡，错题也能一键存进来。</span></div>`;
  } else if(selected){
    var verify = __studyP1UI.verify && __studyP1UI.verify.deckId === selected ? __studyP1UI.verify : null;
    html += `<div class="study-p1-acts"><button type="button" class="btn ghost" onclick="studyP1VerifyDeck('${jq(selected)}')">抽样验证这组卡</button>`
      + `<button type="button" class="btn ghost" onclick="openStudy('review',{courseId:'${jq(selected)}'},'cards')">去复习</button></div>`;
    if(verify){
      html += `<div class="study-p1-verify"><div class="study-p1-t">抽样 ${verify.sampled} 张 · 通过 ${verify.okCount} · 暂停 ${verify.bad}</div>`
        + (verify.items && verify.items.length ? verify.items.map(function(it){
          return `<div class="study-p1-d">${it.status === "ok" ? "✓" : "!"} ${studyRouteEsc(it.kpTitle)} · ${studyRouteEsc(it.source)}`
            + (it.reasons && it.reasons.length ? ` · ${studyRouteEsc(it.reasons.join("、"))}` : "") + `</div>`;
        }).join("") : "")
        + `<div class="study-p1-note">${studyRouteEsc(verify.note || "")}</div></div>`;
    }
    html += `<div class="study-p1-list">`;
    if(!cards.length){
      html += `<div class="empty">这组还没有卡。</div>`;
    } else {
      html += cards.map(function(c){
        var status;
        if(c.suspended) status = "已暂停 · " + ((c.quality && c.quality.reasons || []).join("、") || "待修");
        else if(c.graduated) status = "已毕业";
        else if(c.due <= now) status = "到期";
        else status = "下次 " + studyP1Date(c.due);
        return `<div class="study-p1-row">`
          + `<div class="study-p1-t">${studyRouteEsc(c.front || "（空题面）")} <span class="study-p1-tag">${studyRouteEsc(c.sourceLabel)}</span></div>`
          + `<div class="study-p1-d">${studyRouteEsc(c.kpTitle || "")} · ${studyRouteEsc(status)}</div>`
          + `<div class="study-p1-acts">`
          + (c.suspended ? `<button type="button" class="btn ghost" onclick="studyP1RepairCard('${jq(selected)}','${jq(c.id)}')">修复</button>` : "")
          + `<button type="button" class="btn ghost" onclick="studyP1RemoveCard('${jq(selected)}','${jq(c.id)}')">移出卡组</button>`
          + `</div></div>`;
      }).join("");
    }
    html += `</div>`;
    html += `<details class="study-p1-form"><summary>手写一张卡</summary>`
      + `<input id="studyCardFront" class="study-p1-in" maxlength="300" placeholder="正面：问自己什么？">`
      + `<textarea id="studyCardBack" class="study-p1-in" rows="2" maxlength="600" placeholder="背面：答案"></textarea>`
      + `<textarea id="studyCardStandard" class="study-p1-in" rows="2" maxlength="600" placeholder="标准答案（可选；没有就只能翻面自评）"></textarea>`
      + `<div class="hint">改了背面或标准答案会升内容版本，旧的通过记录不再冒充新标准。</div>`
      + `<button type="button" class="btn" onclick="studyP1AddCard()">收进卡组</button></details>`;
  }
  html += `</div>`;
  studyRouteTitle("闪卡", selected ? "卡组管理" : "");
  studyRouteMount(html);
}

function studyRoutePlanHTML(){
  var ov = null;
  try{ ov = ND_STUDY.planOverview(studyP1Now()); }catch(e){ ov = null; }
  if(!ov){
    studyRouteMount(studyRouteBackHTML("手札") + `<div class="study-route"><div class="empty">计划读取失败，请稍后重试。</div></div>`);
    return;
  }
  var dev = ov.deviation || {};
  var prop = ov.proposal;
  var html = studyRouteBackHTML("手札") + `<div class="study-route study-route-p1">`
    + `<div class="study-route-kicker">计划与恢复</div>`
    + `<div class="study-route-note">计划只安排今天先做哪一件事；接受重规划不会改变掌握标准，也不会改复习间隔。</div>`
    + studyP1MsgHTML()
    + `<div class="study-p1-sum">${dev.needsReplan ? "有偏差" : "节奏正常"} · 积压 ${dev.backlogMinutes || 0} 分钟 · 日量 ${dev.dailyMinutes || 20} 分钟`
    + `${dev.behindDays ? " · 落后 " + dev.behindDays + " 天" : ""}</div>`;
  html += `<div class="study-p1-sec"><div class="study-p1-h">今天的路线</div>`;
  if(!ov.route.length) html += `<div class="hint">今天没有排期任务。</div>`;
  else html += ov.route.map(function(t, i){
    return `<div class="study-p1-row tight"><div class="study-p1-t">${i + 1}. ${studyRouteEsc(t.title || t.taskId)}</div>`
      + `<div class="study-p1-d">${studyRouteEsc(t.reason || "")}${t.estimatedMinutes ? " · 约 " + t.estimatedMinutes + " 分钟" : ""}</div></div>`;
  }).join("");
  html += `</div>`;
  html += `<div class="study-p1-sec"><div class="study-p1-h">偏差与重规划</div>`;
  if(!dev.needsReplan){
    html += `<div class="hint">落后未到 3 天、积压未到两倍日量：不发建议，按原路线走。</div>`;
  } else if(prop){
    html += `<div class="study-p1-result pending">${studyRouteEsc(dev.reason)}：建议按所列低优先任务顺延，日量收到 ${prop.minuteBudget} 分钟。</div>`;
    if(prop.deferTaskIds && prop.deferTaskIds.length)
      html += `<div class="study-p1-note">顺延 ${prop.deferTaskIds.length} 项低优先任务；链接仍可回到原处。</div>`;
    if(ov.cooldownUntil) html += `<div class="study-p1-note">建议冷却到 ${studyP1Date(ov.cooldownUntil)} 之后；接受不受冷却影响。</div>`;
    html += `<div class="study-p1-acts"><button type="button" class="btn" onclick="studyP1AcceptPlan('${jq(prop.revision)}')">接受这次重规划</button>`
      + `</div>`;
  }
  if(ov.plan && ov.plan.revision && ov.plan.dayKey === dev.dayKey){
    html += `<button type="button" class="btn ghost" onclick="studyP1ClearPlan()">恢复原路线</button>`;
    html += `<div class="study-p1-note">当前已接受计划：按所列任务顺延 · 日量 ${ov.plan.minuteBudget} 分钟。</div>`;
  }
  html += `</div>`;
  var rec = ov.recovery || {};
  html += `<div class="study-p1-sec"><div class="study-p1-h">中断恢复</div>`;
  if(!rec.interrupted){
    html += `<div class="hint">连续到访没有中断记录；离开 7 天后回来，这里会给两问诊断，不补作业。</div>`;
  } else {
    html += `<div class="study-p1-result pending">离开 ${rec.daysAway} 天。可选两问诊断，先找回手感。</div>`;
    html += (rec.tasks || []).map(function(t, i){
      return `<div class="study-p1-row tight"><div class="study-p1-t">诊断 ${i + 1} · ${studyRouteEsc(t.title || t.taskId)}</div>`
        + `<div class="study-p1-d">${studyRouteEsc(t.reason || "")}</div></div>`;
    }).join("");
    html += `<div class="study-p1-acts"><button type="button" class="btn" onclick="studyP1RecoveryStart()">从这两问开始</button></div>`;
  }
  html += `</div>`;
  var fs = null;
  try{ fs = ND_STUDY.fsrsStatus(studyP1Now()); }catch(e){ fs = null; }
  var evalRes = __studyP1UI.fsrs;
  html += `<div class="study-p1-sec"><div class="study-p1-h">个性化间隔（先离线评估）</div>`
    + `<div class="study-p1-d">当前实际间隔：固定 1/3/7/16/35 天；FSRS 只在影子层计算，不改实际 due。</div>`
    + `<div class="study-p1-acts"><button type="button" class="btn ghost" onclick="studyP1EvaluateFSRS()">离线评估</button>`
    + `<button type="button" class="btn ghost" onclick="studyP1ToggleFSRS()">${fs && fs.mode === "shadow" ? "关闭影子计算" : "开启影子计算"}</button></div>`;
  if(evalRes){
    if(evalRes.insufficient){
      html += `<div class="study-p1-note">${studyRouteEsc(evalRes.reason || "样本不足。")}</div>`;
    } else {
      html += `<div class="study-p1-verify"><div class="study-p1-d">样本 ${evalRes.samples} 次复习 / ${evalRes.cards} 张卡</div>`
        + `<div class="study-p1-d">FSRS Brier ${evalRes.fsrs.brier.toFixed(3)} · 基线 ${evalRes.baseline.brier.toFixed(3)}</div>`
        + `<div class="study-p1-d">FSRS LogLoss ${evalRes.fsrs.logLoss.toFixed(3)} · 基线 ${evalRes.baseline.logLoss.toFixed(3)}</div>`
        + `<div class="study-p1-note">${evalRes.recommend ? "校准误差优于固定阶梯：可先开影子间隔继续观察负担。" : "暂不建议上线：继续积累复习记录，实际 due 保持不变。"}</div></div>`;
    }
  }
  if(fs && fs.shadow){
    html += `<div class="study-p1-note">影子：${fs.shadow.dueCards} 张到期卡，平均偏差 ${fs.shadow.avgAbsDeltaDays} 天；只读，不改 due。</div>`;
  }
  html += `</div></div>`;
  studyRouteTitle("计划", dev.needsReplan ? "有偏差" : "今天");
  studyRouteMount(html);
}

window.studyP1Retry = function(entryId){
  var r = null;
  try{ r = ND_STUDY.retryWrongEntry(String(entryId || ""), studyP1Now()); }
  catch(e){ r = null; }
  if(!r || !r.ok){
    studyP1SetMsg((r && r.error) || "这次换例没有创建成功。", true);
    studyRouteShow();
    return;
  }
  __studyP1UI.retryGeneration++;
  __studyP1UI.retry = r.retry;
  __studyP1UI.retryResult = null;
  __studyP1UI.retryError = "";
  __studyP1UI.retryBusy = false;
  __studyP1UI.retryAttempt = "";
  openStudy("wrongRetry", { entryId: String(entryId || ""), retryId: r.retry.id }, "wrongbook");
};
window.studyP1SubmitRetry = function(){
  var retry = __studyP1UI.retry;
  if(!retry || __studyP1UI.retryBusy) return;
  var el = document.getElementById("studyWrongRetryInput");
  var text = el ? String(el.value || "").trim() : "";
  if(!text){
    __studyP1UI.retryError = "先写下这次的答案。";
    studyRouteShow();
    return;
  }
  if(!__studyP1UI.retryAttempt)
    __studyP1UI.retryAttempt = "wrongui:" + retry.id + ":" + studyP1Now().toString(36);
  var generation = __studyP1UI.retryGeneration, attemptId = __studyP1UI.retryAttempt;
  var lessonId = retry.lessonId, retryId = retry.id;
  function isCurrentRetry(){
    var current = __studyP1UI.retry;
    return generation === __studyP1UI.retryGeneration && current &&
      current.lessonId === lessonId && current.id === retryId &&
      __studyP1UI.retryAttempt === attemptId;
  }
  __studyP1UI.retryBusy = true;
  __studyP1UI.retryError = "";
  studyRouteShow();
  Promise.resolve().then(function(){
    return ND_STUDY.submitWrongRetry(lessonId, retryId, text, studyP1Now(), { attemptId: attemptId });
  }).then(function(res){
    if(!isCurrentRetry()) return;
    __studyP1UI.retryBusy = false;
    if(!res || res.error){
      __studyP1UI.retryError = (res && res.error) || "提交失败，请稍后重试。";
      studyRouteShow();
      return;
    }
    __studyP1UI.retryResult = res;
    if(res.durableSaved === false) __studyP1UI.retryError = "仅本次会话保留，尚未写入本机存储，刷新后可能丢失。";
    else __studyP1UI.retryAttempt = "";
    if(res.resolved){
      try{ __studyP1UI.retry.resolved = true; }catch(e){ /* ignore */ }
    }
    studyRouteShow();
  }).catch(function(e){
    if(!isCurrentRetry()) return;
    __studyP1UI.retryBusy = false;
    __studyP1UI.retryError = "提交失败：" + String(e && e.message || e);
    studyRouteShow();
  });
};
window.studyP1CardFromWrong = function(entryId){
  var r = null;
  try{ r = ND_STUDY.addMistakeCard(String(entryId || ""), studyP1Now()); }
  catch(e){ r = null; }
  if(!r || !r.ok) studyP1SetMsg((r && r.error) || "存卡失败。", true);
  else studyP1SetMsg(r.duplicate ? "这张错题已经在卡组里。" : "已存进闪卡；在「闪卡与卡组」里能看到。", false);
  studyRouteShow();
};
window.studyP1VerifyDeck = function(deckId){
  var r = null;
  try{ r = ND_STUDY.sampleVerify(String(deckId || ""), { ratio: 0.2, now: studyP1Now() }); }
  catch(e){ r = null; }
  if(!r || !r.ok){ studyP1SetMsg((r && r.error) || "抽样验证失败。", true); studyRouteShow(); return; }
  __studyP1UI.verify = r;
  studyP1SaveMsg(r, r.note || "抽样完成。", "抽样验证未保存。");
  studyRouteShow();
};
function studyP1SaveMsg(r, success, failure){
  if(!r || !r.ok) studyP1SetMsg((r && r.error) || failure, true);
  else if(r.durableSaved === false) studyP1SetMsg("仅本次会话生效，刷新后可能丢失。", true);
  else if(r.durableSaved === true) studyP1SetMsg(success, false);
  else studyP1SetMsg("无法确认是否已保存。", true);
}
window.studyP1AddCard = function(){
  var front = document.getElementById("studyCardFront");
  var back = document.getElementById("studyCardBack");
  var standard = document.getElementById("studyCardStandard");
  var activeId = "";
  try{ activeId = (ND_STUDY.currentLesson() || {}).id || ""; }catch(e){ activeId = ""; }
  var selected = String((STUDY_NAV.target && STUDY_NAV.target.lessonId) || activeId || "");
  var r = null;
  try{
    r = ND_STUDY.addManualCard({
      lessonId: selected,
      front: front ? front.value : "",
      back: back ? back.value : "",
      standard: standard ? standard.value : ""
    }, studyP1Now());
  }catch(e){ r = null; }
  studyP1SaveMsg(r, "已收进卡组。", "收卡失败。");
  studyRouteShow();
};
window.studyP1RepairCard = function(lessonId, cardId){
  var r = null;
  try{ r = ND_STUDY.repairCard(String(lessonId || ""), String(cardId || ""), studyP1Now()); }
  catch(e){ r = null; }
  studyP1SetMsg(r && r.ok ? "已按当前版本修复这张卡。" : ((r && r.error) || "修复失败。"), !(r && r.ok));
  studyRouteShow();
};
window.studyP1RemoveCard = function(lessonId, cardId){
  var r = null;
  try{ r = ND_STUDY.removeCard(String(lessonId || ""), String(cardId || ""), studyP1Now()); }
  catch(e){ r = null; }
  studyP1SetMsg(r && r.ok ? "已移出卡组。" : ((r && r.error) || "移出失败。"), !(r && r.ok));
  studyRouteShow();
};
window.studyP1AcceptPlan = function(revision){
  var r = null;
  try{ r = ND_STUDY.acceptPlan(String(revision || ""), studyP1Now()); }
  catch(e){ r = null; }
  if(!r || !r.ok) studyP1SetMsg((r && r.error) || "这次重规划没有写入。", true);
  else studyP1SetMsg("已接受：今天只保留第一件事，掌握与复习间隔不变。", false);
  studyRouteShow();
};
window.studyP1ClearPlan = function(){
  var r = null;
  try{ r = ND_STUDY.clearPlan(studyP1Now()); }
  catch(e){ r = null; }
  studyP1SaveMsg(r, "已恢复原路线。", "恢复失败。");
  studyRouteShow();
};
window.studyP1RecoveryStart = function(){
  var r = null;
  try{ r = ND_STUDY.acceptRecovery(studyP1Now()); }
  catch(e){ r = null; }
  if(!r || !r.ok){ studyP1SetMsg((r && r.error) || "恢复路线没有写入。", true); studyRouteShow(); return; }
  var t = (r.recovery && r.recovery.tasks && r.recovery.tasks[0]) || null;
  if(!t || !t.target){ studyP1SetMsg("已记录恢复；今天没有可做的诊断题。", false); studyRouteShow(); return; }
  if(t.kind === "review") openStudy("review", t.target, "plan");
  else openStudy("classroom", { courseId: t.target.courseId || "" }, "plan");
};
window.studyP1EvaluateFSRS = function(){
  var r = null;
  try{ r = ND_STUDY.fsrsEvaluate(); }
  catch(e){ r = null; }
  if(!r || !r.ok){ studyP1SetMsg("离线评估失败。", true); studyRouteShow(); return; }
  __studyP1UI.fsrs = r;
  studyP1SetMsg(r.insufficient ? (r.reason || "样本不足。") : (r.recommend ? "评估完成：可以先开影子间隔。" : "评估完成：暂不建议上线。"), false);
  studyRouteShow();
};
window.studyP1ToggleFSRS = function(){
  var st = null;
  try{ st = ND_STUDY.fsrsStatus(studyP1Now()); }catch(e){ st = null; }
  var on = !!(st && st.mode === "shadow");
  if(!on){
    if(!__studyP1UI.fsrs || !__studyP1UI.fsrs.recommend){
      studyP1SetMsg("先做离线评估，且达到建议门槛，才能开启影子计算。", true);
      studyRouteShow();
      return;
    }
  }
  var r = null;
  try{ r = ND_STUDY.setFSRSMode(on ? "off" : "shadow", studyP1Now()); }
  catch(e){ r = null; }
  studyP1SaveMsg(r, on ? "已关闭影子计算。" : "已开启影子计算；实际 due 不改。", "设置失败。");
  studyRouteShow();
};
