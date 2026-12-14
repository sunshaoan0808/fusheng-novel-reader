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
  try{ document.body.classList.remove("studymode"); }catch(e){ /* ignore */ }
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

function studyRouteRenderToday(){
  var slice = studyRouteSlice();
  var primary = (slice && Array.isArray(slice.shown) && slice.shown[0]) || null;
  var hidden = (slice && slice.hidden) || 0;
  var deferred = (slice && Array.isArray(slice.deferred)) ? slice.deferred.length : 0;
  var remaining = Math.max(hidden, ((slice && slice.total) || 0) - 1);
  var courses = [];
  try{ courses = ND_STUDY.lessons() || []; }catch(e){ courses = []; }
  var html = `<div class="study-route study-route-today">` + studyRouteTabsHTML("today");
  html += `<div class="study-route-kicker">今天</div>`;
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
    : `<div class="empty">还没有课程。<br><span style="font-size:calc(12px * var(--fs))">先导入一本自己的书，或从本地样课开始。</span></div>`
      + `<div class="study-route-acts"><button class="btn" type="button" onclick="openStudy('classroom',{courseId:'doe-interaction'})">从本地样课开始</button></div>`;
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
  if(!STUDY_NAV.crewDraft) STUDY_NAV.crewDraft = {};
  STUDY_NAV.crewDraft[String(role || "")] = String(val || "");
  STUDY_NAV.crewPick = true;
};
window.studyRouteCrewSave = function(){
  var cid = STUDY_NAV.target && STUDY_NAV.target.courseId;
  if(!cid) return;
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
  if(r && r.ok === false){
    try{ if(typeof toast === "function") toast(r.error || "暂停失败"); }catch(e){ /* ignore */ }
  }
  studyRouteShow();
};
window.studyRouteReopenCourse = function(){
  var cid = STUDY_NAV.target && STUDY_NAV.target.courseId;
  if(!cid) return;
  var r = null;
  try{ r = ND_STUDY.reopenLesson(cid, studyRouteNow()); }catch(e){ r = { ok: false }; }
  if(r && r.ok === false){
    try{ if(typeof toast === "function") toast(r.error || "重开失败"); }catch(e){ /* ignore */ }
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
    ok = await uiConfirm("删除课程", "删除「" + ((L && L.title) || id) + "」及其进度、原答证据、复习卡和教材原文？此操作不能恢复。", "删除");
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
    + `<div class="study-route-note">按课次时间线。点开一次课，先看一句原话和一个未解点，再往下查全量证据。</div>`;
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
    + `<div class="study-journal-acts"><button class="btn" type="button" onclick="studyRouteAgree()">约明天再试一题</button>`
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
  try{ localStorage.setItem("nd_study_agreement_v1", JSON.stringify({ at: studyRouteNow(), courseId: (STUDY_NAV.target && STUDY_NAV.target.courseId) || "" })); }catch(e){ /* ignore */ }
  try{ if(typeof toast === "function") toast("已约下明天这一题；到点会出现在今天。"); }catch(e){ /* ignore */ }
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
    try{ ND_STUDY.unpause(studyRouteNow(), s.lessonId); }catch(e){ /* 暂停点保留，仍停在原问 */ }
  }
  if(window.__studyUI) window.__studyUI.focus = !!(s && !ND_STUDY.runDone(s));
  if(typeof window.showStudy === "function") window.showStudy();
}
window.studyRouteEnterClassroom = studyRouteEnterClassroom;
