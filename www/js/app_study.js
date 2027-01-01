/* 浮生 · app 分段（原 24，PF-6 移入 studyui 懒加载组）：同修课（2026-12-11 v2：LLM 主讲与判分）。
 * 导师提问气泡 + SVG 图示常驻 + 输入/提示/直接讲 + KP 进度。
 * 引擎与图示在 rp/study.js、rp/study_visual.js；本文件只做页面与书架入口。
 * 「脚本 / LLM 主讲」切换：有 chat 用途配置默认 LLM，否则脚本。
 * 所有用户输入与 LLM 输出都经 esc 进 DOM；判分/生成期间加载态且防重复提交。 */
"use strict";

var __studyModeKey = "nd_study_mode";
/* 进入同修时的导航代次：LLM/懒加载回调可能在用户点底栏切页后才重画，
 * 那时整页重绘会把新页盖掉（v135 底栏复报同型）。同修各子页共用一个游标：
 * 每个 showStudy* 入口都 studyNavBegin()，所有 renderStudy* 与异步续接先问
 * studyNavGone()。子页自己的 ui.mount 只防「同页内旧请求盖新请求」，切页前
 * 它不变，所以上一轮只守 renderStudy() 时，共读/周报/画像仍会把底栏新页盖回。 */
var __studyNavTok = null;
function studyNavBegin(){ __studyNavTok = (typeof __navToken === "function") ? __navToken() : null; }
function studyNavGone(){ return __studyNavTok != null && typeof __navStale === "function" && __navStale(__studyNavTok); }
var __studyUI = {
  selected: "",
  forecast: false,
  dofMode: "factors",
  stepId: "",
  feedback: "",
  hint: "",
  notice: "",
  focus: false,
  mode: "",
  busy: false,
  busyRun: "",
  busyTutor: false,
  tutorKey: "",
  tutorText: "",
  tutorSource: "",
  mount: 0,
  /* v14：原文胶囊弹窗 / 弱进度展开 */
  citeOpen: false,
  citeIndex: 0,
  kpMapOpen: false,
  /* v17：课程/导师/模式收进可折叠工具栏，默认让课堂占满屏幕 */
  toolsOpen: false,
  /* P0-r1：课堂一次只挂当前问；求助收进单层菜单，课程设置退出课堂 DOM。 */
  compact: false,
  helpOpen: false,
  /* P1-r2：费曼复述面板；只作练习，不升级掌握。 */
  teachOpen: false,
  teachBusy: false,
  teachDraft: "",
  teachFocus: "",
  teachResult: null,
  teachError: "",
  teachAttempt: "",
  /* v7：课堂编组与陪练气泡 */
  crewOpen: false,
  crewDraft: { sparring: "", examiner: "", recorder: "" },
  crewMsg: "",
  crewMsgBad: false,
  sparringKey: "",
  sparringText: "",
  sparringBusy: false,
  sparringName: "",
  sparringRole: "",
  /* v3：课程管理 / 教材导入 / 知识点抽取预览 */
  importing: false,
  importTitle: "",
  importText: "",
  importFileName: "",
  importMsg: "",
  importMsgBad: false,
  importBusy: false,
  /* v9：epub 解析与按章导入 */
  importBook: null,
  importChapter: "all",
  importParsing: false,
  importParseSeq: 0,
  importTitleAuto: true,
  extracting: false,
  extractMsg: "",
  extractMsgBad: false,
  preview: null,
  previewMsg: "",
  section: "all",
  /* v10：目标模板创建 / 习惯打卡 / 共读剧情提示 */
  goalOpen: false,
  goalType: "creative",
  goalTitle: "",
  goalText: "",
  goalTutor: "",
  goalMsg: "",
  goalMsgBad: false,
  goalBusy: false,
  /* v16：讲师选择（导入面板 / 课程页） */
  importTutor: "",
  tutorMsg: "",
  tutorMsgBad: false,
  habitText: "",
  habitMsg: "",
  habitMsgBad: false
};
window.__studyDraft = "";
window.__studyUI = __studyUI;
/* 轻量剧场自动触发统一入口：仅在用户可见的最终助手回复确定后调用。 */
function studyReplyDispatch(text, meta){
  try{
    var w = (typeof window !== "undefined" && window) ? window
      : ((typeof globalThis !== "undefined" && globalThis) ? globalThis : null);
    if(w && typeof w.__fsTheaterReply === "function") return w.__fsTheaterReply(text, meta || {});
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  return false;
}
/* P0-05：草稿与忙碌态按 lessonRunId 隔离，切课不会复用或清掉别课草稿。 */
var __studyDrafts = {};
function studyRunKey(s){
  return s ? String(s.lessonId || "") + "|" + String(s.lessonRunId || "") : "none";
}
function studyDraftGet(s){ return __studyDrafts[studyRunKey(s)] || ""; }
function studyDraftSet(s, v){ __studyDrafts[studyRunKey(s)] = String(v == null ? "" : v); window.__studyDraft = __studyDrafts[studyRunKey(s)]; }
function studyDraftClear(s){ delete __studyDrafts[studyRunKey(s)]; window.__studyDraft = ""; }
window.__studyDraftSet = (v)=>{
  var s = null;
  try{ s = (typeof ND_STUDY !== "undefined" && ND_STUDY.load) ? ND_STUDY.load() : null; }catch(e){ s = null; }
  if(s) studyDraftSet(s, v); else window.__studyDraft = String(v == null ? "" : v);
};
function studyBusyHere(s){
  return !!__studyUI.busy && (!__studyUI.busyRun || __studyUI.busyRun === studyRunKey(s));
}
/* P0-r1：同修升为底栏一级入口后，课堂/复习/手札共用一个返回栈（app_study_router.js）。
 * 没有路由模块（旧包/单测只载入本文件）时仍退回原来的「返回书架」。 */
function studyBackBtn(label){
  if(typeof studyBack === "function")
    return `<button class="back" type="button" onclick="studyBack()">${icon("back")} ${esc(label || "同修")}</button>`;
  return `<button class="back" type="button" onclick="setNav('product')">${icon("back")} 返回书架</button>`;
}
function studyBackAction(){
  if(typeof studyBack === "function"){
    return function(){ if(!studyBack()) setNav("product"); };
  }
  return ()=>setNav("product");
}
window.studyLeaveClassroom = ()=>{ studyBackAction()(); };
window.studyCancelImport = ()=>{
  __studyUI.importing = false;
  if(typeof openStudy === "function"){ openStudy("courses"); return; }
  if(typeof studyBack === "function"){ if(studyBack()) return; }
  setNav("product");
};
/* 详情页（课程设置等）里沿用旧的 studySetMode/studyTutorPick 处理函数：
 * 当前路由不是课堂时交给路由重画，课堂内仍走 renderStudy。 */
function studyRefreshSurface(){
  if(typeof studyRouteRefresh === "function" && studyRouteRefresh()) return;
  renderStudy();
}
/* 课堂的单层求助菜单：提示 / 举例 / 直接讲 / 先跳过 / 回原问。 */
window.studyToggleHelp = ()=>{
  __studyUI.helpOpen = !__studyUI.helpOpen;
  renderStudy();
};
/* 举例：有陪练才向陪练要一个生活化例子；没有陪练就如实说明并给下一级提示。 */
window.studyExample = async ()=>{
  if(typeof ND_STUDY === "undefined") return;
  const s = ND_STUDY.load();
  if(studyBusyHere(s) || !s) return;
  const crew = studyCrew(s);
  __studyUI.helpOpen = false;
  if(crew && crew.sparring && typeof ND_STUDY.sparringLine === "function"){
    __studyUI.sparringBusy = true;
    __studyUI.sparringText = "";
    renderStudy();
    try{
      const out = await ND_STUDY.sparringLine(s, undefined, { answer: "", verdict: "", wantExample: true });
      __studyUI.sparringBusy = false;
      __studyUI.sparringText = (out && out.text) || "";
      __studyUI.sparringName = (out && out.name) || crew.sparring.name;
      __studyUI.sparringRole = (out && out.role) || crew.sparring.role;
      __studyUI.sparringKey = "";
    }catch(e){
      __studyUI.sparringBusy = false;
    }
    renderStudy();
    return;
  }
  __studyUI.feedback = "这门课还没设陪练；先给你下一级提示。";
  window.studyHint();
};
/* v4 复习闪卡页状态：一轮复习在进入页面时快照当时到期的卡，自评后不重排。 */
var __studyReviewUI = {
  cards: [],
  index: 0,
  flipped: false,
  stats: { remember: 0, fuzzy: 0, forgot: 0, answered: 0, correct: 0 },
  answered: false,
  answerBusy: false,
  answerDraft: "",
  answerResult: null,
  total: 0,
  done: false,
  error: "",
  single: false,
  mount: 0
};
window.__studyReviewUI = __studyReviewUI;

/* v5：原著共读页与学习周报页状态。 */
var __studyCoReadUI = {
  active: false, bookId: "", bookTitle: "", chapters: [], loading: false,
  busy: false, error: "", msg: "", mount: 0, selected: -1, chapter: null,
  courseId: "", preview: null
};
window.__studyCoReadUI = __studyCoReadUI;
var __studyWeeklyUI = {
  report: null, note: "", source: "", loadingNote: false, error: "", mount: 0
};
window.__studyWeeklyUI = __studyWeeklyUI;
/* v8：跨教材学习者画像页状态。 */
var __studyProfileUI = {
  profile: null, note: "", source: "", loadingNote: false, error: "", msg: "", mount: 0
};
window.__studyProfileUI = __studyProfileUI;

/* 书架卡片上的「共读」入口：只有拿得到原著书目时才渲染；无原著返回空串。 */
function studyCoreadEntryHTML(avail){
  if(!avail || !avail.bookId) return "";
  const title = avail.title || "";
  return `<button type="button" class="bw-coread" onclick="event.stopPropagation();showStudyCoRead('${jq(avail.bookId)}','${jq(title)}')">${icon("books")} 共读</button>`;
}
window.studyCoreadEntryHTML = studyCoreadEntryHTML;

function studyMotionOK(){
  try{ return !(window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches); }
  catch(e){ return true; }
}
function studyFmtDate(ts){
  try{
    const d = new Date(ts);
    return (d.getMonth() + 1) + " 月 " + d.getDate() + " 日";
  }catch(e){ return ""; }
}

/* 主讲模式：未显式选择时有 LLM 配置则 LLM，否则脚本；配置被删后自动落回脚本。 */
function studyStoredMode(){
  try{ return localStorage.getItem(__studyModeKey) || ""; }catch(e){ return ""; }
}
function studyLLMStatus(){
  try{
    if(typeof ND_STUDY !== "undefined" && typeof ND_STUDY.llmStatus === "function") return ND_STUDY.llmStatus();
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  return { ready: false, model: "", provider: "" };
}
function studyMode(){
  const st = studyLLMStatus();
  const stored = __studyUI.mode || studyStoredMode();
  if(stored === "llm") return st.ready ? "llm" : "script";
  if(stored === "script") return "script";
  return st.ready ? "llm" : "script";
}
function studyTutorName(){
  try{ if(typeof ND_STUDY !== "undefined" && ND_STUDY.tutorPersona) return ND_STUDY.tutorPersona().name; }catch(e){ /* fallback */ }
  return "吴用";
}

/* v16：讲师候选（各书重点角色 + 经典收录）与按课程换讲师。
 * 候选只来自 ND_STUDY.tutorOptions()，页面只负责渲染与转义。 */
function studyTutorOptions(){
  try{
    if(typeof ND_STUDY !== "undefined" && typeof ND_STUDY.tutorOptions === "function")
      return ND_STUDY.tutorOptions() || [];
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  return [];
}
function studyTutorOptionHTML(cur, opts){
  return (opts || studyTutorOptions()).map(e =>
    `<option value="${esc(e.id)}"${esc(e.id === cur ? " selected" : "")}>${esc(e.name)}${e.kind === "historical"
      ? " · " + esc(e.subject || "") + " · " + esc(e.sourceLabel || "经典导师 · 教学模拟") + (e.citationAvailable ? "" : "（无可核引文）")
      : (e.novel ? "《" + esc(e.novel) + "》" : "") + (e.persona ? esc("（小助手）") : "")}</option>`
  ).join("");
}
/* P1-05 引文展示：只取 ND_CLASSIC_TUTORS.quote() 返回值并转义，保留原文换行。 */
function studyTutorCitationHTML(cardId, quoteId){
  let q = null;
  try{ q = ND_CLASSIC_TUTORS.quote(cardId, quoteId); }catch(e){ q = null; }
  if(!q) return "";
  return `<div class="study-quote"><div class="study-quote-b">「${esc(q.text)}」</div>`
    + `<div class="study-quote-t">${esc(q.source_id)} · ${esc(q.locator)}${q.attribution ? " · " + esc(q.attribution) : ""}</div></div>`;
}
/* 课程页/教材导入页共用的讲师选择条；默认项始终保留「跟随默认」。 */
function studyTutorPanelHTML(L){
  if(!L) return "";
  const opts = studyTutorOptions();
  let cur = "";
  try{ cur = (typeof ND_STUDY !== "undefined" && ND_STUDY.courseTutorId) ? ND_STUDY.courseTutorId(L) : ""; }catch(e){ cur = ""; }
  /* 角色被移出候选（删包/降配角）后旧引用失效：下拉按「跟随默认」显示，别留空选项。 */
  if(cur && !opts.some(e => e.id === cur)) cur = "";
  let def = "吴用";
  try{ def = (typeof ND_STUDY !== "undefined" && ND_STUDY.defaultTutorName) ? ND_STUDY.defaultTutorName(L) : "吴用"; }catch(e){ def = "吴用"; }
  return `<div class="study-tutor-pick card"><label for="studyTutorPick">主讲导师</label>`
    + `<select id="studyTutorPick" class="study-import-select" onchange="studyTutorPick(this.value)">`
    + `<option value=""${esc(cur ? "" : " selected")}>跟随默认（${esc(def)}）</option>`
    + studyTutorOptionHTML(cur, opts)
    + `</select>`
    + `<div class="hint">当前主讲：${esc(studyTutorName())}。换讲师后，后续提问和课后日记改用这位导师的口吻；判分只按课程标准，不因导师改变。经典导师为教学模拟。</div>`
    + (__studyUI.tutorMsg ? `<div class="study-msg${__studyUI.tutorMsgBad ? " bad" : ""}" role="status">${esc(__studyUI.tutorMsg)}</div>` : "")
    + `</div>`;
}
/* 内置书的角色卡按需加载：选中内置书 lead 后先拉 run 数据，再重渲染取人设文本。 */
var __studyTutorPrefetch = "";
function studyPrefetchTutorRun(){
  let ref = null;
  try{
    if(typeof ND_STUDY !== "undefined" && ND_STUDY.courseTutorRef)
      ref = ND_STUDY.courseTutorRef(ND_STUDY.currentLesson());
  }catch(e){ ref = null; }
  if(!ref || !ref.pkgId) return;
  const data = (typeof window !== "undefined" && window.__DATA__) ? window.__DATA__ : null;
  const idx = (data && data.index) || [];
  if(!idx.some(r => r && r.run_id === ref.pkgId)) return;
  if(data.runs && data.runs[ref.pkgId]) return;
  if(typeof RP_LAZY === "undefined" || !RP_LAZY.ensureRun) return;
  if(__studyTutorPrefetch === ref.pkgId) return;
  __studyTutorPrefetch = ref.pkgId;
  const mount = __studyUI.mount;
  RP_LAZY.ensureRun(ref.pkgId).then(() => {
    __studyTutorPrefetch = "";
    if(__studyUI.mount === mount) renderStudy();
  }).catch(() => { __studyTutorPrefetch = ""; });
}
/* 蒸馏包模块按需加载：加载成功后候选表才会出现「收纳分流后的 lead」。 */
var __studyPkgLoading = false;
function studyEnsurePackageLeads(){
  if(typeof DISTILL_PACKAGE !== "undefined") return;
  if(__studyPkgLoading) return;
  if(typeof RP_LAZY === "undefined" || !RP_LAZY.ensureGroup) return;
  __studyPkgLoading = true;
  const mount = __studyUI.mount;
  RP_LAZY.ensureGroup("pkg").then(() => {
    __studyPkgLoading = false;
    if(typeof DISTILL_PACKAGE !== "undefined" && __studyUI.mount === mount) renderStudy();
  }).catch(() => { __studyPkgLoading = false; });
}
window.studyTutorPick = (id)=>{
  if(typeof ND_STUDY === "undefined") return;
  const L = ND_STUDY.currentLesson();
  if(!L) return;
  let r = null;
  try{ r = ND_STUDY.setCourseTutor(L.id, id); }
  catch(e){ console.warn('[fusheng]', e && e.message || e); }
  __studyUI.tutorMsg = (r && !r.ok) ? ((r && r.error) || "换讲师失败，请重试。") : "";
  __studyUI.tutorMsgBad = !!(r && !r.ok);
  if(r && r.ok){
    __studyUI.tutorKey = "";
    __studyUI.tutorText = "";
    __studyUI.tutorSource = "";
    __studyUI.sparringKey = "";
    __studyUI.sparringText = "";
    __studyUI.sparringBusy = false;
    __studyUI.notice = "讲师已切换为 " + ((r.persona && r.persona.name) || "默认导师") + "。";
  }
  studyRefreshSurface();
  studyPrefetchTutorRun();
};
/* 轻提示：判分失败与台词失败可能同屏发生，不互相覆盖。 */
function studyNotice(msg){
  const m = String(msg || "");
  if(!m) return;
  if((__studyUI.notice || "").indexOf(m) >= 0) return;
  __studyUI.notice = __studyUI.notice ? (__studyUI.notice + " " + m) : m;
}
function studyClearNotice(msg){
  const m = String(msg || "");
  if(!m || !__studyUI.notice) return;
  __studyUI.notice = __studyUI.notice.split(m).join("").replace(/\s+/g, " ").trim();
}
/* P0-02：保存结果必须可见。durableSaved=false 表示只在本次内存，刷新会丢；
 * conflict 表示其他窗口已改写，本次没有覆盖。 */
function studyDurableNotice(r){
  if(!r) return;
  if(r.conflict) studyNotice("学习进度已在其他窗口更新，本次修改没有写入；请重新载入，或先导出本地草稿。");
  else if(r.durableSaved === false) studyNotice("本次修改只存在内存：本机存储不可用或已满，刷新后不会保留。请在「课程与设置」里导出学习数据。");
}
/* 全部学习数据导出：先走下载，失败再复制文本，不静默吞掉。 */
window.studyExportData = ()=>{
  if(typeof ND_STUDY === "undefined" || typeof ND_STUDY.exportData !== "function"){
    studyNotice("同修引擎未加载，无法导出。");
    renderStudy();
    return;
  }
  let data = null;
  try{ data = ND_STUDY.exportData(); }catch(e){ data = null; }
  if(!data){ studyNotice("导出失败：读取学习数据出错。"); renderStudy(); return; }
  const text = JSON.stringify(data, null, 2);
  const name = "fusheng-study-backup-" + new Date().toISOString().slice(0, 10) + ".json";
  try{
    if(typeof Blob !== "undefined" && typeof URL !== "undefined" && URL.createObjectURL && typeof document !== "undefined"){
      const url = URL.createObjectURL(new Blob([text], { type: "application/json" }));
      const a = document.createElement("a");
      a.href = url; a.download = name;
      if(document.body && document.body.appendChild) document.body.appendChild(a);
      a.click();
      if(a.parentNode && a.parentNode.removeChild) a.parentNode.removeChild(a);
      setTimeout(()=>{ try{ URL.revokeObjectURL(url); }catch(e){ /* ignore */ } }, 1000);
      studyNotice("学习数据已导出：" + name + "。");
      renderStudy();
      return;
    }
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  try{
    if(typeof copyText === "function"){ copyText(text, "学习数据已复制到剪贴板"); return; }
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  __studyUI.feedback = "导出失败：当前环境不支持下载或复制。";
  renderStudy();
};
/* 多标签：别的窗口改了同修数据时先提示；真正写入由引擎 revision 冲突拦截。 */
try{
  if(typeof window !== "undefined" && typeof window.addEventListener === "function"){
    window.addEventListener("storage", function(e){
      if(!e || !e.key || String(e.key).indexOf("nd_study") !== 0) return;
      studyNotice("检测到另一窗口修改了学习数据；本页继续提交时不会覆盖更新的结果，请先重新载入或导出本地草稿。");
      if(__studyUI.mount) renderStudy();
    });
  }
}catch(e){ /* 测试/无窗口环境跳过 */ }
function studyModeHTML(){
  const st = studyLLMStatus();
  const mode = studyMode();
  return `<div class="study-mode">`
    + `<div class="study-tgs" role="group" aria-label="主讲模式">`
    + `<button type="button" class="study-tg${mode === "script" ? " on" : ""}" onclick="studySetMode('script')">脚本</button>`
    + `<button type="button" class="study-tg${mode === "llm" ? " on" : ""}" onclick="studySetMode('llm')"`
    + `${st.ready ? "" : ` disabled title="还没设置对话模型，去「我的 · 设置」补好"`}>LLM 主讲</button></div>`
    + `<div class="study-model">${st.ready ? "当前模型：" + esc(st.model) : "未配置对话模型 · 使用脚本台词"}</div>`
    + `</div>`;
}

/* v7：课堂编组。主讲固定为现有导师；其余角色只从经典收录里选。
 * 没有可收录角色时返回 null，页面保持 v6 原样。 */
function studyCrew(s){
  try{
    if(typeof ND_STUDY !== "undefined" && typeof ND_STUDY.crewOf === "function") return ND_STUDY.crewOf(s);
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  return null;
}
function studyCrewId(p){
  return p ? (String(p.pkgId || "") + "|" + String(p.name || "")) : "";
}
function studyCrewOptionHTML(role, current){
  let list = [];
  try{ list = ND_STUDY.classicOptions(); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  return `<option value="">不设</option>` + list.map(e =>
    `<option value="${esc(e.id)}"${e.id === current ? " selected" : ""}>${esc(e.name)}${e.novel ? "《" + esc(e.novel) + "》" : ""}</option>`
  ).join("");
}
function studyCrewSetupHTML(){
  if(!__studyUI.crewOpen) return "";
  let list = [];
  try{ list = ND_STUDY.classicOptions(); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  const d = __studyUI.crewDraft || {};
  const roles = ["sparring", "examiner", "recorder"];
  let h = `<div class="study-crew-setup card"><div class="study-crew-setup-t">课堂编组</div>`
    + `<div class="hint">主讲固定为 ${esc(studyTutorName())}（现有导师）。陪练、考官、记录员从经典收录里选；没有收录时本课只有主讲。</div>`;
  if(!list.length){
    h += `<div class="hint">经典收录里还没有角色。先去角色页 ☆ 收录一个，再回来编组。</div>`;
  } else {
    roles.forEach(role => {
      const label = (ND_STUDY.CREW_ROLES && ND_STUDY.CREW_ROLES[role]) || role;
      h += `<label for="studyCrew_${role}">${esc(label)}</label>`
        + `<select id="studyCrew_${role}" class="study-import-select" onchange="studyCrewPick('${jq(role)}',this.value)">`
        + studyCrewOptionHTML(role, d[role] || "") + `</select>`;
    });
  }
  if(__studyUI.crewMsg) h += `<div class="study-msg${__studyUI.crewMsgBad ? " bad" : ""}" role="status">${esc(__studyUI.crewMsg)}</div>`;
  h += `<div class="study-import-acts"><button class="btn ghost" type="button" onclick="studyCrewCancel()">取消</button>`
    + `<button class="btn" type="button" onclick="studyCrewSave()">保存编组</button></div></div>`;
  return h;
}
function studyCrewHTML(s){
  const g = studyCrew(s);
  if(!g && !__studyUI.crewOpen && !__studyUI.crewMsg) return "";
  let h = `<div class="study-crew">`;
  if(g){
    const members = [g.tutor, g.sparring, g.examiner, g.recorder].filter(Boolean);
    h += `<div class="study-crew-bar" aria-label="课堂编组">`
      + members.map(p => `<span class="study-crew-m">`
        + `<span class="study-crew-av" aria-hidden="true">${esc(String(p.name || "?").slice(0, 1))}</span>`
        + `<span class="study-crew-txt"><span class="study-crew-n">${esc(p.name)}</span>`
        + `<span class="study-crew-r">${esc(p.role)}</span></span></span>`).join("")
      + `<button type="button" class="study-crew-edit" onclick="studyCrewStart()">调整编组</button></div>`;
  }
  h += studyCrewSetupHTML();
  if(!__studyUI.crewOpen && __studyUI.crewMsg)
    h += `<div class="study-crew-msg${__studyUI.crewMsgBad ? " bad" : ""}" role="status">${esc(__studyUI.crewMsg)}</div>`;
  h += `</div>`;
  return h;
}
function studyCrewEntryHTML(){
  let list = [];
  try{ list = ND_STUDY.classicOptions(); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  if(!list.length) return "";
  return `<button class="study-course-del" type="button" onclick="studyCrewStart()">编组</button>`;
}
/* 气泡统一渲染：发言者姓名 + 角色徽标（只在有编组时加徽标，v6 无编组路径不变）。 */
function studySpeakerHTML(p, text, extraClass){
  if(!p) return "";
  return `<div class="study-tutor study-speaker${extraClass ? " " + extraClass : ""}">`
    + `<div class="study-avatar" aria-hidden="true">${esc(String(p.name || "?").slice(0, 1))}</div>`
    + `<div class="study-bubble"><div class="study-tutor-n">${esc(p.name)}<span class="study-role">${esc(p.role || "")}</span></div>`
    + `<div class="study-q">${esc(text || "")}</div></div></div>`;
}

/* v10：目标类型标签（旧教材课返回空串，不改变既有文案）。 */
function studyGoalLabel(t){
  try{ return (typeof ND_STUDY !== "undefined" && ND_STUDY.GOAL_TYPES && ND_STUDY.GOAL_TYPES[t]) || ""; }
  catch(e){ return ""; }
}
/* 课程状态一句话：书架与课程列表共用。习惯目标按打卡口径，其余目标沿用课点口径。 */
function studyCourseLine(c){
  if(!c) return "";
  if(c.status === "raw") return "讲义已导入 · 待抽取知识点";
  if(c.goalType === "habit" && c.habit){
    const h = c.habit;
    return (c.completed ? "里程碑已达成 · " : "") + "连续 " + (h.streak || 0) + " 天 · 今日"
      + (h.checkedToday ? "已打卡" : "未打卡") + " · 最长 " + (h.longest || 0) + " 天";
  }
  if(c.completed) return "已学完 " + c.done + "/" + c.total + " · 待复习 " + c.due + " 张";
  if(c.done > 0) return "进行中 " + c.done + "/" + c.total + " · 待复习 " + c.due + " 张";
  return "未开课 · " + c.kps + " 个知识点";
}

/* 书架只留一条有上下文的续学链接（P0-r1）：目的地是今天的第一件事，
 * 不在这里铺全课程、周报和画像；点「还有 N 项」才进同修根页。 */
function studyShelfCardHTML(){
  if(typeof ND_STUDY === "undefined" || typeof ND_STUDY_SVG === "undefined") return "";
  let list = [];
  try{ list = ND_STUDY.lessons(); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  if(!list.length) return "";
  const refreshShelf = ()=>{
    if(typeof showRuns === "function") showRuns();
    else if(typeof renderStudy === "function") renderStudy();
  };
  window.__studyRefreshShelf = refreshShelf;
  let slice = null;
  try{ slice = ND_STUDY.getTodaySlice({ now: Date.now() }); }catch(e){ slice = null; }
  const first = (slice && Array.isArray(slice.shown) && slice.shown[0]) || null;
  const more = Math.max((slice && slice.hidden) || 0, ((slice && slice.total) || 0) - 1);
  if(!first){
    /* 没有到期任务时，仍给一条有上下文的续学链接：优先未完成的课。 */
    const nextCourse = list.filter(c => !c.completed && c.done > 0)[0]
      || list.filter(c => !c.completed)[0] || list[0];
    if(nextCourse){
      return `<div class="study-shelf-link-wrap">`
        + `<button type="button" class="study-shelf-link" onclick="openStudy('classroom',{courseId:'${jq(nextCourse.id)}'})" aria-label="同修：继续 ${esc(nextCourse.title)}">`
        + `<span class="study-shelf-link-k">同修 · ${esc(nextCourse.tutorName || studyTutorName())}</span>`
        + `<span class="study-shelf-link-t">继续：${esc(nextCourse.title)} · ${esc(studyCourseLine(nextCourse))}</span>`
        + `<span class="study-shelf-link-go" aria-hidden="true">›</span></button></div>`;
    }
    return "";
  }
  const kind = first.kind || "lesson";
  const tutor = (first.tutor && first.tutor.name) || studyTutorName();
  const line = kind === "review"
    ? `做今日一题：${first.title || "上次没记牢的那一题"}`
    : (kind === "habit" ? `习惯打卡：${first.title || ""}` : `继续：${first.title || "这一课"}`);
  const cid = String((first.target && first.target.courseId) || "");
  const rid = String((first.target && first.target.reviewId) || "");
  const kpid = String((first.target && first.target.kpId) || "");
  return `<div class="study-shelf-link-wrap">`
    + `<button type="button" class="study-shelf-link" onclick="studyRouteTaskGo('${jq(kind)}','${jq(cid)}','${jq(rid)}','${jq(kpid)}')" aria-label="同修：${esc(line)}">`
    + `<span class="study-shelf-link-k">同修 · ${esc(tutor)}${first.reason ? " · " + esc(first.reason) : ""}</span>`
    + `<span class="study-shelf-link-t">${esc(line)}</span>`
    + `<span class="study-shelf-link-go" aria-hidden="true">›</span></button>`
    + (more > 0 ? `<button type="button" class="study-shelf-link-more" onclick="openStudy('today')">还有 ${more} 项 · 去今天 ›</button>` : "")
    + `</div>`;
}
window.studyDeferTask = (id)=>{
  if(typeof ND_STUDY === "undefined" || typeof ND_STUDY.deferLesson !== "function") return;
  /* 本地口味：目录里把整课顺延也是跳过（负信号）。 */
  try{
    if(typeof prefRecordSkip === "function"){
      const L0 = ND_STUDY.lessonById ? ND_STUDY.lessonById(String(id || "")) : null;
      prefRecordSkip(L0, "");
    }
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  let r = null;
  try{ r = ND_STUDY.deferLesson(String(id || ""), 1, Date.now()); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  if(!r || !r.ok){ studyNotice((r && r.error) || "顺延失败，请重试。"); return; }
  studyNotice("已顺延到明天；链接仍会回到这一问。");
  if(window.__studyRefreshShelf) window.__studyRefreshShelf();
};
window.studyShrinkTask = (id)=>{
  if(typeof ND_STUDY === "undefined" || typeof ND_STUDY.shrinkLessonScope !== "function") return;
  const L = ND_STUDY.lessonById(String(id || ""));
  const s = ND_STUDY.readSession(String(id || ""));
  if(!L || !s){ studyNotice("找不到这门课的进度。"); return; }
  const rem = ND_STUDY.remainingKpsOf(s);
  const first = rem[0] || (L.kps && L.kps[0]);
  if(!first){ studyNotice("没有可缩小的知识点。"); return; }
  let r = null;
  try{ r = ND_STUDY.shrinkLessonScope(L.id, [first.id], Date.now()); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  if(!r || !r.ok){ studyNotice((r && r.error) || "缩范围失败，请先结束本次作答再试。"); return; }
  studyNotice("本次只学「" + first.title + "」；其余知识点和证据都保留。");
  if(window.__studyRefreshShelf) window.__studyRefreshShelf();
};
window.studyReopenTask = (id)=>{
  if(typeof ND_STUDY === "undefined" || typeof ND_STUDY.reopenLesson !== "function") return;
  let r = null;
  try{ r = ND_STUDY.reopenLesson(String(id || ""), Date.now()); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  if(!r){ studyNotice("重开失败，请重试。"); return; }
  studyNotice("旧课次已归档，证据仍可在学习数据里追溯；现在从新课次开始。");
  if(window.__studyRefreshShelf) window.__studyRefreshShelf();
};
window.studyRetrySettlement = async (id)=>{
  if(typeof ND_STUDY === "undefined" || typeof ND_STUDY.retrySettlement !== "function") return;
  let r = null;
  try{ r = await ND_STUDY.retrySettlement(String(id || ""), Date.now()); }
  catch(e){ console.warn('[fusheng]', e && e.message || e); }
  if(!r || !r.ok) studyNotice("收尾重试未完成；本机存储恢复后再试，不会重复写第二份。");
  else studyNotice("收尾已重试：同一事件不会重复写日记或消息。");
  if(typeof showStudy === "function") showStudy();
  else if(window.__studyRefreshShelf) window.__studyRefreshShelf();
  else if(typeof renderStudy === "function") renderStudy();
};
window.studyCoursesFocus = ()=>{
  if(typeof studyCoursesHTML !== "function") return;
  const el = typeof document !== "undefined" ? document.querySelector(".study-courses") : null;
  if(el && el.scrollIntoView) el.scrollIntoView({ behavior: "smooth", block: "start" });
  else if(typeof studyNotice === "function") studyNotice("全部待办在课程目录里；点课程即可继续。");
};

function studyKpHTML(s){
  const L = ND_STUDY.currentLesson();
  const now = Date.now();
  const expanded = studyKpExpanded();
  const always = studyKpAlways();
  const states = L.kps.map((kp, i) => {
    const st = ND_STUDY.kpStateOf(s, kp.id, now);
    return { kp, i, st, label: ND_STUDY.STATE_LABELS[st] || st,
      cls: st === "derived" ? "ok" : st === "review" ? "rev" :
        st === "stuck" ? "bad" : st === "hinted" ? "warn" : st === "asking" ? "on" : "",
      cur: i === s.kpIndex && !s.completedAt };
  });
  const curSt = states[s.kpIndex] || states[0];
  let h = `<div class="study-kpbar">`
    + `<button type="button" class="study-kpmin" onclick="studyToggleKpMap()" aria-expanded="${expanded ? "true" : "false"}" `
    + `aria-label="知识点进度：第 ${Math.min(s.kpIndex + 1, L.kps.length)}/${L.kps.length} 课点，点击${expanded ? "收起" : "展开"}完整地图">`
    + `<span class="study-kpmin-cells" aria-hidden="true">`
    + states.map(x => `<i class="study-cell ${x.cls}${x.cur ? " cur" : ""}" title="第 ${x.i + 1} 个课点：${esc(x.kp.title)}（${esc(x.label)}）"></i>`).join("")
    + `</span>`
    + `<span class="study-kpmin-t">第 ${Math.min(s.kpIndex + 1, L.kps.length)}/${L.kps.length} 课点`
    + (curSt && curSt.label ? ` · ${esc(curSt.label)}` : "") + `</span>`
    + `<span class="study-kpmin-x" aria-hidden="true">地图 ${expanded ? "▴" : "▾"}</span></button>`
    + `<button type="button" class="study-kpalways${always ? " on" : ""}" role="switch" aria-checked="${always ? "true" : "false"}" `
    + `onclick="studyToggleKpAlways()" title="常显完整知识点地图">${always ? "常显开" : "常显"}</button>`
    + `</div>`;
  if(!expanded) return h;
  h += `<div class="study-kps" data-n="${states.length}" aria-label="知识点地图">`;
  states.forEach(x => {
    h += `<div class="study-kp ${x.cls}${x.cur ? " cur" : ""}" data-kp="${esc(x.kp.id)}">`
      + `<span class="study-kp-dot" aria-hidden="true">${x.i + 1}</span>`
      + `<span class="study-kp-t">${esc(x.kp.title)}</span>`
      + `<span class="study-kp-s">${esc(x.label)}</span></div>`;
  });
  return h + `</div>`;
}

function studyVisualHTML(s){
  const ui = __studyUI;
  const step = ND_STUDY.currentStep(s);
  if(step.visual === "map"){
    return ND_STUDY_SVG.mapSVG({
      lesson: ND_STUDY.lessonById(s.lessonId) || ND_STUDY.currentLesson(),
      session: s,
      animate: studyMotionOK()
    });
  }
  if(step.visual === "dof"){
    return ND_STUDY_SVG.dofSVG(ui.dofMode === "interaction" ? "interaction" : "factors");
  }
  return ND_STUDY_SVG.interactionSVG({
    selected: ui.selected,
    showForecast: ui.forecast,
    animate: studyMotionOK()
  });
}

function studyVisualControls(s){
  const step = ND_STUDY.currentStep(s);
  if(step.visual === "map") return "";
  if(step.visual === "dof"){
    const m = __studyUI.dofMode;
    return `<div class="study-tgs" role="group" aria-label="自由度分配">`
      + `<button type="button" class="study-tg${m === "factors" ? " on" : ""}" onclick="studyToggleDof('factors')">4 因素放满</button>`
      + `<button type="button" class="study-tg${m === "interaction" ? " on" : ""}" onclick="studyToggleDof('interaction')">估 AB 交互</button></div>`;
  }
  return `<div class="study-tgs"><button type="button" class="study-tg${__studyUI.forecast ? " on" : ""}" onclick="studyToggleForecast()">`
    + `${__studyUI.forecast ? "隐藏" : "显示"}无交互预测</button></div>`;
}

/* v6：角色主动消息是否带同修提醒（默认开）。配置存在心跳模块，开关放同修页课程栏，
 * 不改设置页那份 app.js 里的 HTML。 */
function studyHbRemindOn(){
  try{
    if(typeof RP_HB !== "undefined" && RP_HB.getCfg) return RP_HB.getCfg().studyRemind !== false;
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  return true;
}
function studySetHbRemind(on){
  if(typeof RP_HB === "undefined" || !RP_HB.saveCfg){
    studyNotice("心跳模块未加载，提醒开关无法保存。");
    renderStudy();
    return;
  }
  const c = RP_HB.readCfgForUpdate ? RP_HB.readCfgForUpdate() : null;
  if(!c){ __studyUI.notice = "心跳配置读取失败，原配置未修改。"; renderStudy(); return false; }
  c.studyRemind = !!on;
  if(!RP_HB.saveCfg(c)){ __studyUI.notice = "提醒开关保存失败，请重试。"; renderStudy(); return false; }
  __studyUI.notice = on ? "已开启「角色提醒我复习」。" : "已关闭「角色提醒我复习」。";
  renderStudy();
}
window.studySetHbRemind = studySetHbRemind;
window.studyToggleHbRemind = ()=>studySetHbRemind(!studyHbRemindOn());

/* v13：课后群聊复盘开关（默认开）。配置在同修自己的键里，不动 heartbeat 配置。 */
function studyReviewChatOn(){
  try{ if(typeof ND_STUDY !== "undefined" && typeof ND_STUDY.reviewChatOn === "function") return !!ND_STUDY.reviewChatOn(); }
  catch(e){ console.warn('[fusheng]', e && e.message || e); }
  return true;
}
function studySetReviewChat(on){
  let saved = false;
  try{
    if(typeof ND_STUDY !== "undefined" && typeof ND_STUDY.setReviewChatOn === "function"){
      const w = ND_STUDY.setReviewChatOn(!!on);
      saved = !!(w && w.ok && w.durableSaved);
    }
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  if(!saved){ __studyUI.notice = "课后群聊复盘开关保存失败，请重试。"; renderStudy(); return false; }
  __studyUI.notice = on ? "已开启「课后群聊复盘」。" : "已关闭「课后群聊复盘」。";
  renderStudy();
}
window.studyToggleReviewChat = ()=>studySetReviewChat(!studyReviewChatOn());

/* 主动消息里的同修入口：复用消息渲染层，点击直达闪卡页 / 继续未完课程。
 * v13：课后群聊复盘的消息也走这里（lesson + review），回课程 / 去闪卡。 */
function studyMsgEntryHTML(entry){
  if(!entry) return "";
  const btns = [];
  const due = Math.max(0, parseInt(entry.due, 10) || 0);
  const lesson = (entry.lesson && entry.lesson.id) ? entry.lesson : null;
  if(entry.review === true || due > 0){
    btns.push(`<button type="button" class="btn ghost study-msg-go" onclick="event.stopPropagation();showStudyReview()">${due > 0 ? `复习闪卡 · ${due} 张` : "复习闪卡"}</button>`);
  }
  if(lesson){
    btns.push(`<button type="button" class="btn ghost study-msg-go" onclick="event.stopPropagation();studyOpenLesson('${jq(lesson.id)}')">回到课程「${esc(lesson.title || "本课")}」</button>`);
  }
  const u = entry.unfinished;
  if(u && u.id){
    btns.push(`<button type="button" class="btn ghost study-msg-go" onclick="event.stopPropagation();studyOpenLesson('${jq(u.id)}')">继续课程「${esc(u.title || "未完课程")}」</button>`);
  }
  if(entry.habit && entry.habit.id){
    btns.push(`<button type="button" class="btn ghost study-msg-go" onclick="event.stopPropagation();studyOpenLesson('${jq(entry.habit.id)}')">习惯打卡「${esc(entry.habit.title || "习惯目标")}」</button>`);
  }
  if(!btns.length) return "";
  return `<div class="study-msg-entry" style="display:flex;flex-wrap:wrap;gap:6px;margin-top:8px">${btns.join("")}</div>`;
}
window.studyMsgEntryHTML = studyMsgEntryHTML;

/* 课程列表：切换/删除/导入入口。 */
function studyCoursesHTML(){
  let list = [];
  try{ list = ND_STUDY.lessons(); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  let h = `<div class="study-courses"><div class="study-courses-h"><span class="study-courses-t">同修课程（${list.length}）</span>`
    + `<span class="study-courses-acts">`
    + `<button class="study-course-del" type="button" onclick="studyGoalStart()">新建目标</button>`
    + `<button class="study-course-del" type="button" onclick="studyImportStart()">导入教材</button>`
    + `<button class="study-course-del" type="button" onclick="showStudyWeekly()">周报</button>`
    + `<button class="study-course-del" type="button" onclick="showStudyProfile()">我的画像</button>`
    + studyCrewEntryHTML()
    + `<button class="study-course-del" type="button" aria-pressed="${studyHbRemindOn() ? "true" : "false"}" title="角色主动消息里是否自然提醒复习/续课" onclick="event.stopPropagation();studyToggleHbRemind()">角色提醒我复习：${studyHbRemindOn() ? "开" : "关"}</button>`
    + `<button class="study-course-del" type="button" aria-pressed="${studyReviewChatOn() ? "true" : "false"}" title="下课后让导师和同伴在本书群聊里主动复盘" onclick="event.stopPropagation();studyToggleReviewChat()">课后群聊复盘：${studyReviewChatOn() ? "开" : "关"}</button>`
    + `</span></div>`;
  list.forEach(c => {
    h += `<div class="study-course-row${c.current ? " cur" : ""}">`
      + `<button class="study-course-open" type="button" onclick="studyOpenLesson('${jq(c.id)}')">`
      + `<span class="study-course-title">${esc(c.title)}</span>`
      + `<span class="study-course-meta">${c.builtin ? "内置课 · " : (studyGoalLabel(c.goalType) ? "目标 · " + esc(studyGoalLabel(c.goalType)) + " · " : (c.sourceType === "original" ? "原著课 · " : "导入课 · "))}${esc(studyCourseLine(c))}</span>`
      + `<span class="study-course-bar"><i style="width:${c.pct}%"></i></span></button>`;
    let sp = null;
    try{ if(typeof ND_STUDY.settlementPending === "function") sp = ND_STUDY.settlementPending(c.id); }
    catch(e){ console.warn('[fusheng]', e && e.message || e); }
    if(sp && sp.pending) h += `<button class="study-course-del" type="button" aria-label="重试收尾 ${esc(c.title)}" onclick="studyRetrySettlement('${jq(c.id)}')">重试收尾</button>`;
    if(!c.builtin) h += `<button class="study-course-del" type="button" aria-label="删除课程 ${esc(c.title)}" onclick="studyDeleteCourse('${jq(c.id)}')">删除</button>`;
    h += `</div>`;
  });
  if(!list.length){
    h += uiEmptyState({title:"还没有同修课程", reason:"先导入一本自己的书，或从本地样课开始学习。", primaryLabel:"从本地样课开始", primaryAction:"openStudy('classroom',{courseId:'doe-interaction'})", secondaryLabel:"导入教材", secondaryAction:"studyImportStart()", icon:"学"});
  }
  return h + `</div>`;
}

/* ---------- v10：新建目标（创作陪练 / 备课同修 / 习惯养成） ---------- */
function studyGoalTypeLabel(t){
  const m = (typeof ND_STUDY !== "undefined" && ND_STUDY.GOAL_TYPES) || {};
  return m[t] || (t === "prep" ? "备课同修" : (t === "habit" ? "习惯养成" : "创作陪练"));
}
function studyGoalPanelHTML(){
  if(!__studyUI.goalOpen) return "";
  const type = __studyUI.goalType || "creative";
  const tutors = studyTutorOptions();
  const titles = { creative: "创作目标（作品名）", prep: "课题", habit: "习惯名称" };
  const texts = {
    creative: "想写什么、给谁看？例如：写一首关于台风的短诗，给一个刚失恋的朋友。",
    prep: "课题范围与学情。例如：高一物理「自由落体」，学生还没学过加速度。",
    habit: "打卡要求与触发时间。例如：每天早起后晨读 10 分钟，读完写一句记录。"
  };
  const labels = ["creative", "prep", "habit"];
  let h = `<div class="study-goal card"><h2 class="sec">新建目标</h2>`
    + `<div class="study-tgs" role="group" aria-label="目标类型">`
    + labels.map(t => `<button type="button" class="study-tg${t === type ? " on" : ""}" onclick="studyGoalPickType('${jq(t)}')">${esc(studyGoalTypeLabel(t))}</button>`).join("")
    + `</div>`
    + `<div class="hint">${type === "creative" ? "拆成立意、提纲、初稿、打磨、定稿五步；每步产出进证据账本，完成后考官点评。"
      : (type === "prep" ? "拆成目标、重难点、活动、作业四项；完成后拼成可复制的教案文本。"
        : "每日打卡；连续天数自动记录，断签不惩罚；3 / 7 / 14 天各写一篇里程碑日记。")}</div>`
    + `<label for="studyGoalTitle">${esc(titles[type])}</label>`
    + `<input id="studyGoalTitle" type="text" autocomplete="off" maxlength="60" value="${esc(__studyUI.goalTitle)}" oninput="__studyUI.goalTitle=this.value" placeholder="${esc(titles[type])}">`
    + `<label for="studyGoalText">${type === "habit" ? "打卡说明（可选）" : "目标说明"}</label>`
    + `<textarea id="studyGoalText" oninput="__studyUI.goalText=this.value" placeholder="${esc(texts[type])}">${esc(__studyUI.goalText)}</textarea>`
    + `<label for="studyGoalTutor">导师（从经典收录选）</label>`
    + `<div class="hint">候选已放开到各书重点角色（按书名标注），经典收录也在列；不选时由吴用带这一步。</div>`
    + `<select id="studyGoalTutor" class="study-import-select" onchange="__studyUI.goalTutor=this.value">`
    + `<option value="">吴用（默认导师）</option>`
    + studyTutorOptionHTML(__studyUI.goalTutor)
    + `</select>`
    + (tutors.length ? "" : `<div class="hint">还没有可选的重点角色；不选导师时由吴用带这一步。</div>`)
    + (__studyUI.goalMsg ? `<div class="study-msg${__studyUI.goalMsgBad ? " bad" : ""}" role="status">${esc(__studyUI.goalMsg)}</div>` : "")
    + `<div class="study-import-acts"><button class="btn ghost" type="button" onclick="studyGoalCancel()">取消</button>`
    + `<button class="btn" type="button" onclick="studyGoalSave()"${__studyUI.goalBusy ? " disabled" : ""}>${__studyUI.goalBusy ? "创建中…" : "创建目标"}</button></div></div>`;
  return h;
}
window.studyGoalStart = ()=>{
  if(typeof openStudy === "function"){ openStudy("goal"); return; }
  __studyUI.goalOpen = true;
  __studyUI.goalMsg = "";
  __studyUI.goalMsgBad = false;
  __studyUI.goalBusy = false;
  __studyUI.importing = false;
  __studyUI.goalType = __studyUI.goalType || "creative";
  renderStudy();
};
window.studyGoalCancel = ()=>{
  if(__studyUI.goalBusy) return;
  __studyUI.goalOpen = false;
  __studyUI.goalMsg = "";
  __studyUI.goalMsgBad = false;
  if(typeof studyBack === "function" && studyBack()) return;
  studyRefreshSurface();
};
window.studyGoalPickType = (t)=>{
  if(["creative", "prep", "habit"].indexOf(String(t)) < 0) return;
  __studyUI.goalType = String(t);
  __studyUI.goalMsg = "";
  __studyUI.goalMsgBad = false;
  studyRefreshSurface();
};
window.studyGoalSave = ()=>{
  if(typeof ND_STUDY === "undefined" || __studyUI.goalBusy) return;
  const type = __studyUI.goalType || "creative";
  const title = String(__studyUI.goalTitle || "").trim();
  const goal = String(__studyUI.goalText || "").trim();
  if(!title && !goal){
    __studyUI.goalMsg = type === "prep" ? "请填写课题。" : (type === "habit" ? "请填写习惯名称。" : "请填写创作目标。");
    __studyUI.goalMsgBad = true;
    studyRefreshSurface();
    return;
  }
  __studyUI.goalBusy = true;
  __studyUI.goalMsg = "";
  __studyUI.goalMsgBad = false;
  studyRefreshSurface();
  let r = null;
  try{ r = ND_STUDY.createGoal({ type: type, title: title, goal: goal, tutor: __studyUI.goalTutor }); }
  catch(e){ console.warn('[fusheng]', e && e.message || e); }
  __studyUI.goalBusy = false;
  if(!r || !r.ok){
    __studyUI.goalMsg = (r && r.error) || "创建目标失败，请重试。";
    __studyUI.goalMsgBad = true;
    studyRefreshSurface();
    return;
  }
  __studyUI.goalOpen = false;
  __studyUI.goalTitle = "";
  __studyUI.goalText = "";
  __studyUI.goalTutor = "";
  __studyUI.goalMsg = "";
  __studyUI.goalMsgBad = false;
  ND_STUDY.setLesson(r.course.id);
  if(typeof openStudy === "function"){ openStudy("course", { courseId: r.course.id }); return; }
  showStudy();
};

/* ---------- v10：习惯打卡面板 ---------- */
function studyHabitHTML(s, L){
  if(!L || L.goalType !== "habit" || typeof ND_STUDY.habitStats !== "function") return "";
  let st = null;
  try{ st = ND_STUDY.habitStats(L.id); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  if(!st) return "";
  const cur = ND_STUDY.currentKp(s) || {};
  const need = Math.max(0, parseInt(cur.days, 10) || 0);
  const remain = need ? Math.max(0, need - (st.streak || 0)) : 0;
  let h = `<div class="study-habit card"><div class="study-habit-h">每日打卡 · ${esc(L.title)}</div>`
    + `<div class="study-habit-grid">`
    + `<div class="study-week-stat"><b>${st.streak}</b><span>连续天数</span></div>`
    + `<div class="study-week-stat"><b>${st.longest}</b><span>最长连续</span></div>`
    + `<div class="study-week-stat"><b>${st.total}</b><span>累计打卡</span></div>`
    + `<div class="study-week-stat"><b>${st.missedCount}</b><span>断签记录</span></div></div>`
    + `<div class="hint">断签不惩罚，只记录；连续天数从下一次打卡重新累计。${need ? "当前里程碑：连续 " + need + " 天，还差 " + remain + " 天。" : ""}</div>`
    + `<div class="study-habit-mile">`
    + (L.kps || []).map(kp => {
      const state = s.kps && s.kps[kp.id] ? s.kps[kp.id].state : "new";
      return `<span class="study-habit-chip${state === "derived" ? " ok" : ""}">${esc(kp.title)}${state === "derived" ? " ✓" : ""}</span>`;
    }).join("")
    + `</div>`;
  if(st.checkedToday){
    h += `<div class="study-habit-done">今日已打卡 · 连续 ${st.streak} 天</div>`;
  } else {
    h += `<div class="study-answer"><input id="studyHabitInput" type="text" autocomplete="off" maxlength="200" `
      + `placeholder="写一句今天的记录（可留空，留空记作打卡）" value="${esc(__studyUI.habitText || "")}" `
      + `oninput="__studyUI.habitText=this.value" onkeydown="if(!__studyUI.habitBusy&&event.key==='Enter'){event.preventDefault();studyHabitCheckin();}">`
      + `<button class="btn" type="button" onclick="studyHabitCheckin()"${__studyUI.habitBusy ? " disabled" : ""}>${__studyUI.habitBusy ? "记录中…" : "今日打卡"}</button></div>`;
  }
  if(__studyUI.habitMsg)
    h += `<div class="study-msg${__studyUI.habitMsgBad ? " bad" : ""}" role="status">${esc(__studyUI.habitMsg)}</div>`;
  if(st.missedCount)
    h += `<div class="hint">断签日期只做本地记录（最近 ${Math.min(5, st.missed.length)} 天：${esc(st.missed.slice(-5).join("、"))}）。</div>`;
  h += `</div>`;
  return h;
}
window.studyHabitCheckin = ()=>{
  if(typeof ND_STUDY === "undefined" || __studyUI.habitBusy) return;
  const L = ND_STUDY.currentLesson();
  if(!L || L.goalType !== "habit") return;
  __studyUI.habitBusy = true;
  __studyUI.habitMsg = "";
  __studyUI.habitMsgBad = false;
  renderStudy();
  let r = null;
  try{ r = ND_STUDY.habitCheckin(L.id, __studyUI.habitText || ""); }
  catch(e){ console.warn('[fusheng]', e && e.message || e); }
  __studyUI.habitBusy = false;
  __studyUI.habitMsg = (r && (r.ok ? r.message : r.error)) || "打卡失败，请重试。";
  __studyUI.habitMsgBad = !(r && r.ok);
  if(r && r.ok){
    __studyUI.habitText = "";
    __studyUI.notice = r.message || "";
  }
  renderStudy();
};

/* ---------- v10：共读章 → 剧情幕提示（只提示，入口跳选幕；不推进、不改存档） ---------- */
var __studyPlotWarmed = {};
function studyWarmPlot(bookId, cb){
  const id = String(bookId || "");
  if(!id || __studyPlotWarmed[id]) return;
  if(typeof loadWorldcard !== "function") return;
  __studyPlotWarmed[id] = 1;
  try{
    Promise.resolve(loadWorldcard(id)).then(()=>{ if(cb) cb(); }).catch(()=>{});
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
}
function studyPlotHintBlock(h){
  if(!h) return "";
  const cur = h.reachedStageNo > 0 ? "当前剧情在第 " + h.reachedStageNo + " 幕" : "剧情还没开始";
  return `<div class="study-plot-hint"><div class="study-plot-t">${esc(h.text)}</div>`
    + `<div class="hint">共读已到第 ${h.chapterNo} 章 · ${esc(cur)}。只作提示，不会自动推进剧情，也不会改动剧情存档。</div>`
    + `<button type="button" class="btn ghost" onclick="studyGoPlot('${jq(h.runId)}')">去剧情选幕 ›</button></div>`;
}
function studyPlotHintHTML(L){
  if(!L || !L.origin || typeof ND_STUDY === "undefined" || typeof ND_STUDY.plotHintForLesson !== "function") return "";
  let h = null;
  try{ h = ND_STUDY.plotHintForLesson(L); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  if(h) return studyPlotHintBlock(h);
  studyWarmPlot(L.origin.bookId, ()=>{
    try{
      const cur = ND_STUDY.currentLesson();
      if(!cur || cur.id !== L.id) return;
      if(!view || String(view.innerHTML || "").indexOf("study-done") < 0) return;
      renderStudy();
    }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  });
  return "";
}
function studyShelfPlotHintHTML(list){
  if(typeof ND_STUDY === "undefined" || typeof ND_STUDY.plotHintForLesson !== "function") return "";
  let out = "";
  (list || []).forEach(c => {
    if(out || !c || !c.origin || !c.completed) return;
    let L = null, h = null;
    try{ L = ND_STUDY.lessonById(c.id); h = L ? ND_STUDY.plotHintForLesson(L) : null; }
    catch(e){ console.warn('[fusheng]', e && e.message || e); }
    if(h){ out = studyPlotHintBlock(h); return; }
    studyWarmPlot(c.origin.bookId, ()=>{
      try{
        const cur = ND_STUDY.lessonById(c.id);
        if(!cur || !ND_STUDY.plotHintForLesson(cur)) return;
        const html = (typeof view !== "undefined" && view && view.innerHTML) || "";
        if(html.indexOf("study-today") < 0) return;
        if(typeof NAV !== "undefined" && NAV !== "product") return;
        if(typeof showRuns === "function") showRuns();
      }catch(e){ console.warn('[fusheng]', e && e.message || e); }
    });
  });
  return out;
}
window.studyGoPlot = (bookId)=>{
  const id = String(bookId || "");
  if(!id) return;
  if(typeof plotlinePickStage === "function"){
    plotlinePickStage(id);
    return;
  }
  studyNotice("剧情入口未就绪，请从「穿越 · 走原著线」进入。");
  renderStudy();
};

/* v9：epub 文件大小 / 文本上限一律取现有守卫口径，不在页面另造一套。 */
function studyImportMaxChars(){
  return (typeof ND_STUDY !== "undefined" && ND_STUDY.IMPORT_MAX_CHARS) || 200000;
}
function studyImportMaxBytes(){
  return (typeof ND_EPUB !== "undefined" && ND_EPUB.MAX_BYTES) || (4 * 1024 * 1024);
}
/* 已解析 epub 的按章选择：复用共读页的章节列表（标题 + 字数），全文超上限时只能选单章。 */
function studyImportBookHTML(book, max){
  const chapters = Array.isArray(book.chapters) ? book.chapters : [];
  const cur = __studyUI.importChapter;
  const allOver = book.chars > max;
  let h = `<div class="hint">已解析《${esc(book.title)}》：${chapters.length} 章，共 ${book.chars} 字。</div>`
    + `<label>导入范围</label><div class="study-chapters" role="list">`
    + `<button type="button" class="study-chapter${cur === "all" ? " is-on" : ""}" role="listitem" data-chapter="all"`
    + ` aria-pressed="${cur === "all" ? "true" : "false"}" onclick="studyImportPickChapter('all')"${allOver ? " disabled" : ""}>`
    + `<span class="study-chapter-t">全文（${chapters.length} 章${allOver ? "，超过单次上限" : ""}）</span>`
    + `<span class="study-chapter-n">${book.chars} 字</span></button>`;
  chapters.forEach((c, i) => {
    const over = c.chars > max;
    h += `<button type="button" class="study-chapter${String(cur) === String(i) ? " is-on" : ""}" role="listitem" data-chapter="${i}"`
      + ` aria-pressed="${String(cur) === String(i) ? "true" : "false"}" onclick="studyImportPickChapter('${jq(i)}')"${over ? " disabled" : ""}>`
      + `<span class="study-chapter-t">第 ${i + 1} 章 · ${esc(c.title)}${over ? "（超上限）" : ""}</span>`
      + `<span class="study-chapter-n">${c.chars} 字</span></button>`;
  });
  h += `</div>`;
  const sel = cur === "all" ? null : chapters[parseInt(cur, 10) || 0];
  if(sel) h += `<div class="hint">已选：${esc(sel.title)} · ${sel.chars} 字，进入 v3 分块与抽取管线。</div>`;
  return h;
}
/* 教材导入表单：粘贴 / .md / .txt / .epub；epub 解析后按章选。标题必填。 */
function studyImportPanelHTML(){
  const max = studyImportMaxChars();
  const chunk = (typeof ND_STUDY !== "undefined" && ND_STUDY.CHUNK_MAX) || 4000;
  const busy = __studyUI.importBusy || __studyUI.importParsing;
  const book = __studyUI.importBook;
  return `<div class="study-import card"><h2 class="sec">导入教材</h2>`
    + `<div class="hint">粘贴正文，或选择 .md / .txt / .epub 教材文件。Markdown 按标题/空行分段；`
    + `epub 按 spine 顺序取章节并剥掉 HTML 只留文本，整本超过 ${max} 字时按章导入。`
    + `单块上限 ${chunk} 字；单次导入上限 ${max} 字。PDF 暂不支持（纯前端无法可靠取文本层）。</div>`
    + `<label for="studyImportTitle">教材标题</label>`
    + `<input id="studyImportTitle" type="text" autocomplete="off" maxlength="120" value="${esc(__studyUI.importTitle)}" oninput="__studyUI.importTitle=this.value;__studyUI.importTitleAuto=false" placeholder="例如：实验设计讲义">`
    + `<label for="studyImportTutor">主讲导师</label>`
    + `<select id="studyImportTutor" class="study-import-select" onchange="__studyUI.importTutor=this.value">`
    + `<option value="">吴用（默认导师）</option>`
    + studyTutorOptionHTML(__studyUI.importTutor)
    + `</select>`
    + (book ? studyImportBookHTML(book, max)
      : `<label for="studyImportText">教材正文</label>`
        + `<textarea id="studyImportText" oninput="__studyUI.importText=this.value" placeholder="把教材文本粘贴到这里…">${esc(__studyUI.importText)}</textarea>`)
    + `<label for="studyImportFile">或选择文件（.md / .txt / .epub）</label>`
    + `<input id="studyImportFile" type="file" accept=".md,.txt,.epub,text/plain,text/markdown,application/epub+zip" onchange="studyImportFile(event)">`
    + (__studyUI.importFileName ? `<div class="hint">已选择：${esc(__studyUI.importFileName)}</div>` : "")
    + (__studyUI.importMsg ? `<div class="study-msg${__studyUI.importMsgBad ? " bad" : ""}" role="status">${esc(__studyUI.importMsg)}</div>` : "")
    + `<div class="study-import-acts"><button class="btn ghost" type="button" onclick="studyImportCancel()"${busy ? " disabled" : ""}>取消</button>`
    + `<button class="btn" type="button" onclick="studyImportSave()"${busy ? " disabled" : ""}>${busy ? (__studyUI.importParsing ? "解析中…" : "保存中…") : "保存教材"}</button></div></div>`;
}

function studyPreviewHTML(p){
  if(!p) return "";
  const items = Array.isArray(p.items) ? p.items : [];
  const d = p.dropped || {};
  const drop = [];
  if(d.quote) drop.push("引文不是原文 " + d.quote + " 项");
  if(d.fields) drop.push("字段不全 " + d.fields + " 项");
  if(d.malformed) drop.push("格式不对 " + d.malformed + " 项");
  if(d.duplicate) drop.push("重复 " + d.duplicate + " 项");
  let h = `<div class="study-preview"><h2 class="sec">抽取预览（${items.length} 个知识点）</h2>`
    + (p.sourceLabel ? `<div class="study-preview-src">来源：${esc(p.sourceLabel)}</div>` : "")
    + (p.chunkNote ? `<div class="hint">${esc(p.chunkNote)}</div>` : "")
    + `<div class="hint">${d.removed ? `已丢弃 ${d.removed} 项${drop.length ? "：" + esc(drop.join("，")) : ""}。` : "全部通过原文逐字引文校验。"}${p.failed ? `有 ${p.failed} 个章节抽取失败。` : ""}</div>`;
  items.forEach((it, i) => {
    h += `<div class="study-preview-item"><div class="study-preview-t">${i + 1}. ${esc(it.title)}</div>`
      + `<div class="study-preview-q">引文：${esc(it.quote)}</div>`
      + `<div class="study-preview-b">结论：${esc(it.conclusion)}</div>`
      + `<div class="study-preview-b">提问：${esc(it.question)}</div>`
      + `<div class="study-preview-b">提示：${esc((it.hints || []).join(" / "))}</div></div>`;
  });
  h += `<div class="study-import-acts"><button class="btn ghost" type="button" onclick="studyCancelPreview()">取消</button>`
    + `<button class="btn" type="button" onclick="studyConfirmExtract()">确认成课</button></div></div>`;
  return h;
}

/* 已导入但还没抽知识点的课：选章节 → LLM 抽取 → 预览 → 确认成课。 */
function studyExtractPanelHTML(L){
  const sections = Array.isArray(L.sections) ? L.sections : [];
  const ids = sections.map(s => s.id);
  const sel = ids.indexOf(__studyUI.section) >= 0 ? __studyUI.section : "all";
  const st = studyLLMStatus();
  const preview = (__studyUI.preview && __studyUI.preview.courseId === L.id) ? __studyUI.preview : null;
  const origin = L.origin || null;
  const originNote = origin
    ? `原著共读：${esc(ND_STUDY.originLabel(origin))} · ${origin.charCount || 0} 字，按 v3 分块口径拆成 ${origin.chunks || 1} 块（每块 ≤ ${origin.chunkMax || ND_STUDY.CHUNK_MAX} 字）。`
    : `讲义已导入：${sections.length} 段、${L.charCount || 0} 字。`;
  let h = `<div class="study-extract card"><h2 class="sec">${esc(L.title)}</h2>`
    + `<div class="hint">${originNote}知识点由 LLM 抽取，引文必须逐字出现在原文里，不合格项直接丢弃。</div>`
    + (origin ? studyOriginHTML(L) : "")
    + `<label for="studySection">抽取范围</label>`
    + `<select id="studySection" class="study-import-select" onchange="studySetSection(this.value)">`
    + `<option value="all"${sel === "all" ? " selected" : ""}>全文（${origin ? (origin.chunks || 1) + " 块" : sections.length + " 段"}）</option>`
    + (origin ? "" : sections.map(s => `<option value="${esc(s.id)}"${sel === s.id ? " selected" : ""}>${esc(s.title)}</option>`).join(""))
    + `</select>`
    + `<div class="hint">${st.ready ? "当前模型：" + esc(st.model) : "还没设置对话模型，去「我的 · 设置」补好；抽取会明确失败，不会生成假课。"}</div>`
    + (__studyUI.extractMsg ? `<div class="study-msg${__studyUI.extractMsgBad ? " bad" : ""}" role="status">${esc(__studyUI.extractMsg)}</div>` : "")
    + `<div class="study-import-acts"><button class="btn" type="button" onclick="studyExtract()"${__studyUI.extracting ? " disabled" : ""}>${__studyUI.extracting ? "抽取中…" : "抽取知识点"}</button></div>`
    + (preview ? studyPreviewHTML(preview) : "")
    + `</div>`;
  return h;
}

/* v14：原文胶囊与弹窗。胶囊只挂在导师气泡正文末尾；没有逐字引文就不渲染、不占位。
 * 弹窗按本课所有带引文的知识点提供上一条/下一条，不丢原有引文卡信息。 */
function studyQuoteLabel(L, kp){
  if(kp && (kp.quoteBook || kp.quoteChapter))
    return (kp.quoteBook ? "《" + kp.quoteBook + "》" : "") + (kp.quoteChapter || "");
  if(L && L.origin) return ND_STUDY.originLabel(L.origin);
  return (kp && kp.quoteSource) || (L && L.title) || "";
}
function studyQuoteEntries(){
  const L = ND_STUDY.currentLesson();
  if(!L || !Array.isArray(L.kps)) return [];
  const origin = L.origin ? ND_STUDY.originLabel(L.origin) : "";
  return L.kps.filter(kp => kp && kp.quote).map(kp => ({
    kpId: kp.id,
    title: kp.title || "",
    quote: String(kp.quote),
    label: studyQuoteLabel(L, kp),
    /* 与旧引文卡同口径：共读课出处=书名+章节；导入课出处=课程名（章节在胶囊/标题上）。 */
    source: origin || L.title || kp.quoteSource || ""
  }));
}
function studyQuoteIndexOf(entries, s){
  let kp = null;
  try{ kp = s ? ND_STUDY.currentKp(s) : null; }catch(e){ kp = null; }
  if(kp) for(let i = 0; i < entries.length; i++) if(entries[i].kpId === kp.id) return i;
  return -1;
}
/* 引文卡（导入课带 quote；共读课标《书名》第X章）。
 * v14 起不再单独占一屏，作为原文弹窗的内容渲染器；不传 entry 时取当前知识点。 */
function studyQuoteHTML(s, entry){
  let e = entry;
  if(!e){
    const entries = studyQuoteEntries();
    const idx = entries.length ? studyQuoteIndexOf(entries, s) : -1;
    if(idx >= 0) e = entries[idx];
  }
  if(!e || !e.quote) return "";
  return `<div class="study-quote"><div class="study-quote-t">原文引文 · ${esc(e.label || e.source)}</div>`
    + `<div class="study-quote-b">「${esc(e.quote)}」</div>`
    + `<div class="study-quote-s">出处：${esc(e.source || e.label)}</div></div>`;
}
function studyCiteCapsuleHTML(s){
  if(!s) return "";
  const entries = studyQuoteEntries();
  if(!entries.length) return "";
  const idx = studyQuoteIndexOf(entries, s);
  if(idx < 0) return "";
  const e = entries[idx];
  if(!e || !e.quote) return "";
  const label = e.label || e.source || "原文";
  return `<button type="button" class="study-cite" onclick="studyOpenCite()" `
    + `aria-label="查看原文引文：${esc(label)}"><span class="study-cite-ic" aria-hidden="true">📖</span>${esc(label)}</button>`;
}
function studyCiteModalHTML(s){
  if(!__studyUI.citeOpen || !s) return "";
  const entries = studyQuoteEntries();
  if(!entries.length) return "";
  const i = Math.max(0, Math.min(entries.length - 1, parseInt(__studyUI.citeIndex, 10) || 0));
  const e = entries[i];
  return `<div class="study-cite-mask" onclick="if(event.target===this)studyCloseCite()">`
    + `<div class="study-cite-pop" id="studyCitePop" role="dialog" aria-modal="true" aria-label="原文引文">`
    + `<div class="study-cite-h"><span class="study-cite-t">原文引文</span>`
    + `<button type="button" class="study-cite-x" onclick="studyCloseCite()" aria-label="关闭原文引文">×</button></div>`
    + studyQuoteHTML(s, e)
    + (entries.length > 1
      ? `<div class="study-cite-nav">`
        + `<button type="button" class="btn ghost" onclick="studyCiteStep(-1)"${i <= 0 ? " disabled" : ""}>上一条</button>`
        + `<span class="study-cite-n">${i + 1}/${entries.length}</span>`
        + `<button type="button" class="btn ghost" onclick="studyCiteStep(1)"${i >= entries.length - 1 ? " disabled" : ""}>下一条</button>`
        + `</div>`
      : "")
    + `</div></div>`;
}
window.studyOpenCite = ()=>{
  if(typeof ND_STUDY === "undefined") return;
  const s = ND_STUDY.load();
  const entries = studyQuoteEntries();
  if(!entries.length) return;
  const idx = studyQuoteIndexOf(entries, s);
  __studyUI.citeIndex = idx < 0 ? 0 : idx;
  __studyUI.citeOpen = true;
  renderStudy();
};
window.studyCloseCite = ()=>{
  if(!__studyUI.citeOpen) return;
  __studyUI.citeOpen = false;
  renderStudy();
};
window.studyCiteStep = (delta)=>{
  if(!__studyUI.citeOpen) return;
  const entries = studyQuoteEntries();
  if(!entries.length) return;
  __studyUI.citeIndex = Math.max(0, Math.min(entries.length - 1, (parseInt(__studyUI.citeIndex, 10) || 0) + (parseInt(delta, 10) || 0)));
  renderStudy();
};

/* v14：轻旁白。约定首行 *动作*，渲染为独立斜体行；无标记时正文原样显示。 */
function studySpeechParts(text){
  const raw = String(text == null ? "" : text);
  try{
    if(typeof ND_STUDY !== "undefined" && typeof ND_STUDY.parseSpeech === "function"){
      const p = ND_STUDY.parseSpeech(raw);
      return { narration: p.narration || "", body: p.text == null ? raw : String(p.text) };
    }
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  return { narration: "", body: raw };
}
function studyNarrationHTML(parts){
  return parts && parts.narration ? `<div class="study-narr"><em>${esc(parts.narration)}</em></div>` : "";
}

/* v14：课堂弱进度。默认只露一行精力格 + 课点步数，点击展开完整知识点地图。
 * 「常显」开关写 localStorage，跨课保持；DOE 的交互/自由度图示不受此开关影响。 */
var __studyKpMapKey = "nd_study_kpmap_always";
function studyKpAlways(){
  try{ return localStorage.getItem(__studyKpMapKey) === "1"; }catch(e){ return false; }
}
function studyKpExpanded(){
  return !!__studyUI.kpMapOpen || studyKpAlways();
}
function studyKpAlwaysSet(on){
  try{
    if(on) localStorage.setItem(__studyKpMapKey, "1");
    else localStorage.removeItem(__studyKpMapKey);
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
}
window.studyToggleKpMap = ()=>{
  if(studyKpAlways()){ studyKpAlwaysSet(false); __studyUI.kpMapOpen = false; }
  else __studyUI.kpMapOpen = !__studyUI.kpMapOpen;
  renderStudy();
};
window.studyToggleKpAlways = ()=>{
  studyKpAlwaysSet(!studyKpAlways());
  __studyUI.kpMapOpen = false;
  renderStudy();
};

/* 共读课可跳回原著该章：复用 reader 的 openReader(bookId, back, chapter)。
 * reader 不在当前页面环境时隐藏按钮，不渲染死入口。 */
function studyCanOpenOrigin(L){
  return !!(L && L.origin && L.origin.bookId && typeof openReader === "function");
}
function studyOriginHTML(L){
  if(!L || !L.origin) return "";
  const label = ND_STUDY.originLabel(L.origin);
  let h = `<div class="study-origin"><span class="study-origin-t">共读 · ${esc(label)}</span>`;
  if(studyCanOpenOrigin(L))
    h += `<button type="button" class="btn ghost" onclick="studyOpenOrigin()">${icon("books")} 回到原著本章</button>`;
  h += `</div>`;
  return h;
}
window.studyOpenOrigin = ()=>{
  if(typeof ND_STUDY === "undefined") return;
  const L = ND_STUDY.currentLesson();
  if(!studyCanOpenOrigin(L)) return;
  try{ openReader(L.origin.bookId, ()=>showStudy(), L.origin.chapterIndex); }
  catch(e){
    console.warn('[fusheng]', e && e.message || e);
    studyNotice("打开原著失败，已留在本课。");
    renderStudy();
  }
};

function studyHintsHTML(s){
  const step = ND_STUDY.currentStep(s);
  const used = (s.kps[ND_STUDY.currentKp(s).id] || {}).hints || 0;
  if(!used) return "";
  return `<div class="study-hints"><div class="study-hints-t">提示阶梯</div>`
    + step.hints.slice(0, used).map((x, i) => `<div class="study-hint"><b>${i + 1}</b><span>${esc(x)}</span></div>`).join("")
    + `</div>`;
}

/* v10：目标完成后的专属产出（考官点评 / 可复制教案 / 习惯里程碑）+ 共读剧情提示。 */
function studyGoalDoneHTML(s, L, card){
  let h = "";
  if(L.goalType === "creative" && card && card.critique){
    const c = card.critique;
    const label = c.verdict === "correct" ? "完成" : (c.verdict === "partial" ? "待打磨" : "未成稿");
    h += `<h2 class="sec">考官点评</h2><div class="study-critique ${c.verdict === "correct" ? "ok" : ""}" role="status">`
      + `<div class="study-critique-t">考官 · ${esc(label)}${c.source === "llm" ? "" : "（模板点评）"}</div>`
      + `<div class="study-critique-b">${esc(c.feedback || "")}</div></div>`;
  }
  if(L.goalType === "prep" && typeof ND_STUDY.prepPlanText === "function"){
    let plan = null;
    try{ plan = ND_STUDY.prepPlanText(L.id); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
    if(plan && plan.ok){
      h += `<h2 class="sec">教案文本（可复制）</h2>`
        + `<textarea class="study-plan" readonly aria-label="可复制的教案文本">${esc(plan.text)}</textarea>`
        + `<div class="study-import-acts"><button class="btn ghost" type="button" onclick="studyCopyPlan()">复制教案</button></div>`;
    }
  }
  if(L.goalType === "habit" && typeof ND_STUDY.habitStats === "function"){
    let st = null;
    try{ st = ND_STUDY.habitStats(L.id); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
    if(st){
      h += `<h2 class="sec">打卡记录</h2><div class="study-week-cards"><span>连续 ${st.streak} 天</span>`
        + `<span>最长 ${st.longest} 天</span><span>累计 ${st.total} 天</span><span>断签 ${st.missedCount} 天（只记录）</span></div>`;
      if(st.checkedToday){
        h += `<div class="study-habit-done">今日已打卡 · 连续 ${st.streak} 天</div>`;
      } else {
        h += `<div class="study-answer"><input id="studyHabitInput" type="text" autocomplete="off" maxlength="200" `
          + `placeholder="写下今天的一句记录（可留空）" value="${esc(__studyUI.habitText || "")}" `
          + `oninput="__studyUI.habitText=this.value" onkeydown="if(!__studyUI.habitBusy&&event.key==='Enter'){event.preventDefault();studyHabitCheckin();}">`
          + `<button class="btn" type="button" onclick="studyHabitCheckin()"${__studyUI.habitBusy ? " disabled" : ""}>今日打卡</button></div>`;
      }
      if(__studyUI.habitMsg)
        h += `<div class="study-msg${__studyUI.habitMsgBad ? " bad" : ""}" role="status">${esc(__studyUI.habitMsg)}</div>`;
    }
  }
  h += studyPlotHintHTML(L);
  return h;
}
window.studyCopyPlan = ()=>{
  if(typeof ND_STUDY === "undefined" || typeof ND_STUDY.prepPlanText !== "function") return;
  const L = ND_STUDY.currentLesson();
  if(!L || L.goalType !== "prep") return;
  let p = null;
  try{ p = ND_STUDY.prepPlanText(L.id); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  if(!p || !p.ok){
    studyNotice((p && p.error) || "教案还没有生成。");
    renderStudy();
    return;
  }
  if(typeof copyText === "function"){
    try{ copyText(p.text, "教案已复制"); return; }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  }
  try{
    if(navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(p.text);
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
};
/* P0-r1：下课后先看一屏手札——一句原话、一个未解点、一个约定。
 * 全量证据在「本次手札」详情里向下查，不在结算第一屏铺开。 */
function studySettleHTML(s){
  const L = ND_STUDY.lessonById(s.lessonId) || ND_STUDY.currentLesson();
  const card = ND_STUDY.afterCard(s) || ND_STUDY.buildAfterCard(s, Date.now()) || null;
  const ev = Array.isArray(s.evidence) ? s.evidence : [];
  let said = null;
  for(let i = ev.length - 1; i >= 0; i--){
    if(ev[i] && String(ev[i].answer || "").trim()){ said = ev[i]; break; }
  }
  let unresolved = "";
  if(card){
    const pend = Array.isArray(card.pendingPoints) && card.pendingPoints[0];
    const outs = (card.outcomes && Array.isArray(card.outcomes.unresolved)) ? card.outcomes.unresolved[0] : null;
    const stuck = (Array.isArray(card.stuckPoints) ? card.stuckPoints : []).filter(x =>
      x && x.indexOf("都自己推出来了") < 0 && x.indexOf("暂未卡住") < 0)[0];
    unresolved = (pend && (pend.question || pend.answer)) || (outs && (outs.title || outs.answer)) || stuck || "";
  }
  const next = (card && card.nextPromise) || "下次同修：回来先不看原文复述一遍。";
  const cid = String((L && L.id) || s.lessonId || "");
  const partial = !!(card && card.scopeComplete && !card.fullCourseComplete);
  let h = `<div class="study-settle">`
    + `<div class="study-settle-k">${partial ? "下课 · 本次手札（整章未完）" : "下课 · 本次手札"}</div>`
    + `<div class="study-journal-quote"><div class="study-journal-q-k">你说</div>`
    + `<div class="study-journal-q-b">“${esc(said ? said.answer : "这一课还没有留下作答原话。")}”</div></div>`
    + `<div class="study-journal-unresolved"><div class="study-journal-q-k">${unresolved ? "还要验证" : "这次的结论"}</div>`
    + `<div class="study-journal-u-b">${esc(unresolved || (card && card.conclusion) || "没有未解点。")}</div></div>`
    + `<div class="study-journal-next"><div class="study-journal-q-k">下次约定</div>`
    + `<div class="study-journal-n-b">${esc(next)}</div>`
    + `<div class="study-settle-acts">`
    + `<button class="btn" type="button" onclick="openStudy('journalDetail',{courseId:'${jq(cid)}'},'classroom')">查看原答与依据 ›</button>`
    + `<button class="btn ghost" type="button" onclick="studyRouteAgree()" disabled title="明日约题尚未启用">约明天再试一题</button>`
    + `<button class="btn ghost" type="button" onclick="openStudy('journal')">稍后再定</button>`
    + `</div></div>`
    + `<details class="study-journal-all"><summary>本次产出与掌握</summary>`
    + studyGoalDoneHTML(s, L, card || {})
    + `</details>`
    + `<div class="hint">本次留下 ${ev.length} 条答题证据（原话 + 判定 + 时间，只存在本机）。</div></div>`;
  if(typeof openStudy !== "function"){
    h = h.split("openStudy('journalDetail'").join("showStudyJournalFallback('detail'")
      .split("openStudy('journal')").join("showStudyJournalFallback('journal')");
  }
  return h;
}
function showStudyJournalFallback(kind){
  if(kind === "journal") __studyUI.importing = false;
  if(typeof studyBack === "function" && studyBack()) return;
  setNav("product");
}
window.studyRouteAgree = window.studyRouteAgree || function(){
  if(typeof openStudy === "function"){ openStudy("today"); return; }
  setNav("product");
};

function studyDoneHTML(s, embed){
  const L = ND_STUDY.lessonById(s.lessonId) || ND_STUDY.currentLesson();
  const card = ND_STUDY.afterCard(s) || {
    conclusion: (L || {}).summary || "",
    stuckPoints: ["（课后卡数据缺失）"],
    nextPromise: "下次同修：再走一遍这一课。",
    kps: []
  };
  const revs = ND_STUDY.reviews(s);
  const next = ND_STUDY.nextReview(Date.now(), s);
  const partial = !!(card.scopeComplete && !card.fullCourseComplete);
  const kps = Array.isArray(card.kps) ? card.kps : [];
  const outcomes = (card && card.outcomes) || null;
  let inbox = [];
  try{ if(typeof ND_STUDY.afterInboxFor === "function") inbox = ND_STUDY.afterInboxFor(s.lessonId) || []; }
  catch(e){ inbox = []; }
  const inboxCard = inbox.filter(x => card.eventId && x.eventId === card.eventId)[0] || inbox[0] || null;
  let remainCount = 0;
  try{ remainCount = partial && typeof ND_STUDY.remainingKpsOf === "function" ? ND_STUDY.remainingKpsOf(s).length : 0; }catch(e){ remainCount = 0; }
  let h = `<div class="study-done card">`
    + `<div class="study-done-h">${partial ? "🎓 本次课点走完（整章未完）" : "🎓 本课走完"}</div>`
    + (partial ? `<div class="hint">本次只完成选中的 ${kps.filter(k => k.inScope).length} 个知识点；整章其余内容下次继续，不冒充整章完成。</div>` : "")
    + `<div class="study-done-p">${esc(card.conclusion)}</div>`
    + `<h2 class="sec">推导结论</h2><div class="study-concl">${esc(card.conclusion)}</div>`
    + (kps.length
      ? `<h2 class="sec">本次成果与掌握口径</h2><div class="study-mastery">`
        + kps.filter(k => k.inScope || k.mastery !== "new").map(k => `<div class="kvline">`
          + `<b>${esc(k.title)}</b> · ${esc(k.masteryLabel || k.mastery || "")}</div>`).join("")
        + `</div><div class="hint">课堂独立通过不等于已掌握；还要一次隔日独立复习正确。自评只调整下次排期，不升级掌握。</div>`
      : "")
    + (outcomes
      ? (() => {
        const group = (label, list) => {
          if(!Array.isArray(list) || !list.length) return "";
          return `<div class="study-outcome"><div class="study-outcome-h">${label}</div>`
            + list.map(x => `<div class="kvline" data-evidence-id="${esc(x.evidenceId || "")}">${esc(x.title || x.kpId || "")}`
              + (x.answer ? ` · 你说「${esc(x.answer)}」` : "") + `</div>`).join("") + `</div>`;
        };
        const body = group("自己推出来", outcomes.selfDerived)
          + group("听了讲解，待验证", outcomes.taught)
          + group("未解决", outcomes.unresolved)
          + group("待判（不算错）", outcomes.pending);
        return body ? `<h2 class="sec">本次成果</h2><div class="study-outcomes">${body}</div>` : "";
      })()
      : "")
    + `<h2 class="sec">卡住点</h2><div class="study-stuck">`
    + card.stuckPoints.map(x => `<div class="kvline">${esc(x)}</div>`).join("")
    + `</div>`
    + (Array.isArray(card.pendingPoints) && card.pendingPoints.length
      ? `<h2 class="sec">待验证（未判，不算错）</h2><div class="study-stuck">`
        + card.pendingPoints.map(x => `<div class="kvline">${esc(x.question || "")} · 你说「${esc(x.answer || "")}」</div>`).join("")
        + `</div>`
      : "")
    + `<h2 class="sec">下次约定</h2><div class="study-next">${esc(card.nextPromise)}</div>`
    + (Array.isArray(card.variants) && card.variants.length
      ? `<h2 class="sec">考官变式题（${card.variants.length}）</h2><div class="study-variants">`
        + card.variants.map(v => `<div class="study-variant ${v.passed ? "ok" : "bad"}">`
          + `<div class="study-variant-t">${esc(v.kpTitle)} · ${v.passed ? "通过" : (v.verdict === "unjudged" ? "未判" : "未通过")}</div>`
          + `<div class="study-variant-q">${esc(v.question)}</div>`
          + `<div class="study-variant-a">你的作答：${esc(v.answer || "（空）")}</div></div>`).join("")
        + `</div>`
      : "")
    + studyGoalDoneHTML(s, L, card)
    + `<h2 class="sec">复习卡（${revs.length}）</h2>`;
  if(revs.length){
    h += revs.map(r => `<div class="study-rev"><span class="study-rev-k">${esc(r.kpTitle || r.kpId)}</span>`
      + (r.status === "graduated"
        ? `<span class="study-rev-v">已毕业</span><button type="button" class="btn ghost" onclick="studyReactivateReview('${jq(s.lessonId)}','${jq(r.id)}')">重新练习</button>`
        : `<span class="study-rev-v">第 ${r.interval} 天 · ${esc(r.status === "done" ? "已完成" : studyFmtDate(r.due))}</span>`)
      + `</div>`).join("");
    if(next) h += `<div class="hint">最近一张：${esc(studyFmtDate(next.due))} 到期。到期后在书架进复习闪卡；「记得 / 模糊 / 忘了」只调整下次排期，不单独升级掌握。</div>`;
  } else {
    h += `<div class="hint">暂无复习卡。</div>`;
  }
  /* P0-09：无群聊落到导师本地课后卡，可展开看原话；与日记/群聊共用 eventId。 */
  if(inboxCard){
    h += `<h2 class="sec">导师课后留言</h2><details class="study-inbox" data-event-id="${esc(inboxCard.eventId || "")}">`
      + `<summary>${esc(inboxCard.tutorName || "导师")}给你留了一张课后卡 · 展开看原话</summary>`
      + `<div class="study-inbox-t">${esc(inboxCard.text || "")}</div>`
      + (inboxCard.quote ? `<div class="study-inbox-q">你说过：「${esc(inboxCard.quote)}」</div>` : "")
      + `</details>`;
  }
  /* v13：课后复盘的去向如实显示（已发群聊 / 无群聊 / 开关关 / 正在发）。 */
  const rc = s.reviewChat || null;
  if(rc){
    if(rc.status === "posted") h += `<div class="hint">课后复盘已发到这本书的群聊，去群里接${esc((rc.thread && rc.thread.tutorName) || "导师")}那一问。</div>`;
    else if(rc.status === "answered") h += `<div class="hint">课后复盘已经在群聊里接过一轮，复习卡状态已更新。</div>`;
    else if(rc.status === "pending") h += `<div class="hint">课后复盘正在发到群聊…</div>`;
    else if(rc.status === "inbox") h += `<div class="hint">这本书还没有群聊，复盘追问已留在上面的导师课后卡与日记里；建个群后下次下课会发过去。</div>`;
    else if(rc.status === "no-group") h += `<div class="hint">这本书还没有群聊，复盘追问先留在课后卡与日记里；建个群后下次下课会发过去。</div>`;
    else if(rc.status === "pending-save" || rc.status === "failed") h += `<div class="hint">这次收尾还没有落盘或投递成功；保存恢复后会在同修页重试，不会重复写第二份。</div>`;
    else if(rc.status === "off") h += `<div class="hint">「课后群聊复盘」已关，这次只留课后卡与日记。</div>`;
  }
  /* P0-11：用量如实展示。有 usage 且配置了单价才显示估算费用，否则明说未知。 */
  try{
    if(typeof ND_STUDY.usageSummary === "function" && typeof ND_STUDY.usageLine === "function")
      h += `<div class="hint study-usage">${esc(ND_STUDY.usageLine(ND_STUDY.usageSummary(s.lessonRunId)))}</div>`;
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  if(!embed){
    h += `<div class="study-done-acts"><button class="btn ghost" type="button" onclick="setNav('product')">回到书架</button>`
      + (remainCount ? `<button class="btn" type="button" onclick="studyContinueRemaining()">继续剩余 ${remainCount} 个知识点</button>` : "")
      + `<button class="btn" type="button" onclick="studyRestart()">重学一遍</button></div>`;
  }
  h += `<div class="hint">本次留下 ${s.evidence.length} 条答题证据（原话 + 判定 + 时间，只存在本机）。</div></div>`;
  return h;
}

/* LLM 主讲：进入新步骤/讲解反问时生成一次台词；失败回退脚本，不阻塞页面。 */
function studyEnsureTutor(s){
  if(typeof ND_STUDY === "undefined" || typeof ND_STUDY.tutorLine !== "function") return;
  if(studyMode() !== "llm" || studyBusyHere(s) || __studyUI.busyTutor || s.completedAt || s.runCompletedAt) return;
  if(s.phase === "exam" && s.exam) return; /* v7：变式题由考官出，不生成主讲台词 */
  const step = ND_STUDY.currentStep(s);
  const key = studyRunKey(s) + "|" + step.id + ":" + s.phase;
  if(__studyUI.tutorKey === key && __studyUI.tutorText) return;
  const mount = __studyUI.mount;
  __studyUI.busyTutor = true;
  renderStudy();
  Promise.resolve().then(() => ND_STUDY.tutorLine(s, undefined, { mode: "llm" })).then(r => {
    if(__studyUI.mount !== mount){ __studyUI.busyTutor = false; return; }
    const now = ND_STUDY.load();
    if(!now || now.completedAt || now.runCompletedAt){ __studyUI.busyTutor = false; return; }
    const nowKey = studyRunKey(now) + "|" + ND_STUDY.currentStep(now).id + ":" + now.phase;
    if(nowKey !== key){ __studyUI.busyTutor = false; return; }
    __studyUI.busyTutor = false;
    __studyUI.tutorKey = key;
    __studyUI.tutorText = r && r.text ? String(r.text) : "";
    __studyUI.tutorSource = (r && r.source) || "script";
    if(r && r.source === "llm") studyClearNotice("LLM 台词生成失败，已回退脚本台词。");
    if(r && r.fallback) studyNotice("LLM 台词生成失败，已回退脚本台词。");
    if(__studyUI.tutorText){
      if(typeof studyReplyDispatch === "function") studyReplyDispatch(__studyUI.tutorText, {
        speaker: (typeof studyTutorName === "function" ? studyTutorName() : "") || "导师",
        source: "study-tutor"
      });
    }
    renderStudy();
  }).catch(e => {
    __studyUI.busyTutor = false;
    if(__studyUI.mount === mount){ studyNotice("LLM 台词生成失败，已回退脚本台词。"); renderStudy(); }
  });
}

/* v7 陪练：答错/卡住后异步垫一句；失败/空回复静默跳过，不阻断判分与下一步。 */
function studyEnsureSparring(s, r, answer){
  if(!s || s.completedAt || s.runCompletedAt || s.phase === "exam") return;
  const crew = studyCrew(s);
  if(!crew || !crew.sparring) return;
  if(typeof ND_STUDY.sparringLine !== "function") return;
  if(__studyUI.sparringBusy) return;
  const step = ND_STUDY.currentStep(s);
  const key = studyRunKey(s) + "|" + step.id + ":" + s.phase;
  const mount = __studyUI.mount;
  __studyUI.sparringKey = key;
  __studyUI.sparringBusy = true;
  __studyUI.sparringText = "";
  renderStudy();
  Promise.resolve().then(() => ND_STUDY.sparringLine(s, undefined, {
    answer: answer, verdict: r && r.verdict
  })).then(out => {
    if(__studyUI.mount !== mount){ __studyUI.sparringBusy = false; return; }
    __studyUI.sparringBusy = false;
    const now = ND_STUDY.load();
    if(!now || now.completedAt || now.runCompletedAt || now.phase === "exam") return;
    const nowKey = studyRunKey(now) + "|" + ND_STUDY.currentStep(now).id + ":" + now.phase;
    if(nowKey !== key) return;
    __studyUI.sparringText = out && out.text ? String(out.text) : "";
    __studyUI.sparringName = (out && out.name) || crew.sparring.name;
    __studyUI.sparringRole = (out && out.role) || crew.sparring.role;
    if(__studyUI.sparringText){
      if(typeof studyReplyDispatch === "function") studyReplyDispatch(__studyUI.sparringText, {
        speaker: __studyUI.sparringName || "陪练",
        source: "study-sparring"
      });
    }
    renderStudy();
  }).catch(() => {
    __studyUI.sparringBusy = false;
    if(__studyUI.mount === mount) renderStudy(); /* 静默跳过，不弹错误 */
  });
}

/* ---------- v4：复习闪卡页（跨课到期卡 → 翻面 → 三档自评 → 本轮小结） ---------- */
function studyReviewVerdictLabel(v){
  if(v === "correct") return "答对";
  if(v === "partial") return "部分对";
  if(v === "wrong") return "答错";
  return "";
}
function studyReviewCardHTML(c, ui){
  let h = `<div class="study-review-bar"><span>第 ${ui.index + 1}/${ui.total} 张</span>`
    + `<span>${esc(c.lessonTitle)}</span></div>`
    + `<div class="study-review card${ui.flipped ? " flipped" : ""}" onclick="studyReviewFlip()" role="button" tabindex="0" `
    + `onkeydown="if(event.key==='Enter'||event.key===' '){event.preventDefault();studyReviewFlip();}" `
    + `aria-label="${esc(c.lessonTitle)} · ${esc(c.kpTitle)}，点击翻面">`
    + `<div class="study-review-tag">${esc(c.lessonTitle)} · ${esc(c.kpTitle)}${c.sourceLabel ? " · " + esc(c.sourceLabel) : ""}</div>`
    + `<div class="study-review-q">${esc(c.question)}</div>`;
  if(!ui.flipped){
    h += `<div class="study-review-flip">点击卡片翻面看标准结论</div>`;
  } else {
    h += `<div class="study-review-back"><div class="study-review-l">${c.source === "manual" ? "背面" : "标准结论"}</div>`
      + `<div class="study-review-c">${esc(c.conclusion)}</div>`;
    if(c.quote){
      h += `<div class="study-quote"><div class="study-quote-t">原文引文 · ${esc(c.quoteSource || c.lessonTitle)}</div>`
        + `<div class="study-quote-b">「${esc(c.quote)}」</div></div>`;
    }
    if(c.builtin){
      h += `<div class="study-review-l">你留下的证据</div>`;
      if(c.evidence && c.evidence.length){
        h += c.evidence.map(e => {
          const lb = studyReviewVerdictLabel(e.verdict);
          return `<div class="study-review-ev"><span class="study-review-ev-q">${esc(e.question || "作答")}</span>`
            + `<span class="study-review-ev-a">「${esc(e.answer)}」</span>`
            + (lb ? `<span class="study-review-ev-v">${esc(lb)}</span>` : "") + `</div>`;
        }).join("");
      } else {
        h += `<div class="hint">这一课没有留下作答原话。</div>`;
      }
    }
    h += `</div>`;
  }
  h += `</div>`;
  if(ui.answered){
    const rr = ui.answerResult || {};
    const lb = studyReviewVerdictLabel(rr.verdict) || (rr.verdict === "unjudged" ? "待判" : "");
    h += `<div class="study-review-result">`
      + `<div class="study-review-l">本次客观作答</div>`
      + `<div class="study-review-rf">${esc(rr.feedback || "")}</div>`
      + (lb ? `<div class="study-review-rl">${esc(lb)}</div>` : "")
      + `</div>`;
  } else if(!ui.flipped){
    const draft = ui.answerDraft || "";
    const selfOnly = c.source === "manual" && !String(c.standard || "").trim();
    if(selfOnly){
      h += `<div class="study-review-answer"><div class="hint">手写卡没有标准答案：翻面后按「记得 / 模糊 / 忘了」自评，只调整下次间隔，不升级掌握。</div></div>`;
    } else {
      h += `<div class="study-review-answer">`
        + `<label class="study-review-l" for="studyReviewAnswerInput">先自己答一句</label>`
        + `<textarea id="studyReviewAnswerInput" class="study-review-in" rows="2" placeholder="不看结论，先用自己的话答一遍（留空可直接翻面自评）">${esc(draft)}</textarea>`
        + `<div class="study-review-acts"><button type="button" class="btn" onclick="studyReviewSubmit()">提交答案</button></div>`
        + `<div class="hint">客观判分：答对且与课堂隔日，才计入掌握；自评只调排期，不升级掌握。</div>`
        + `</div>`;
    }
  }
  if(ui.answered && ui.answerBusy) h += `<div class="study-loading" role="status">判定中…</div>`;
  if(ui.flipped){
    if(ui.answered){
      h += `<div class="study-review-acts"><button type="button" class="btn ghost" onclick="studyReviewNext()">再做一题</button>`
        + `<button type="button" class="btn" onclick="studyLeaveReview()">收手</button></div>`;
    } else {
      h += `<div class="study-review-acts" role="group" aria-label="复习自评，调整下次间隔">`
        + `<button type="button" class="btn study-grade ok" onclick="studyReviewGrade('remember')"><b>记得</b><span>进下一级（阶梯）</span></button>`
        + `<button type="button" class="btn ghost study-grade" onclick="studyReviewGrade('fuzzy')"><b>模糊</b><span>保持原间隔</span></button>`
        + `<button type="button" class="btn danger study-grade" onclick="studyReviewGrade('forgot')"><b>忘了</b><span>重置 1 天</span></button></div>`;
    }
  }
  if(ui.error) h += `<div class="study-msg bad" role="status">${esc(ui.error)}</div>`;
  return h;
}
function renderStudyReview(){
  if(studyNavGone()) return;
  studySetLayout(false);
  studySetReviewLayout(true);
  const ui = __studyReviewUI;
  let h = studyBackBtn("同修");
  if(typeof ND_STUDY === "undefined" || typeof ND_STUDY.dueReviewCards !== "function"){
    view.innerHTML = h + `<div class="empty">同修引擎未加载<br><span style="font-size:calc(12px * var(--fs))">请检查 index.html 的 rp/study.js</span></div>`;
    return;
  }
  if(ui.readError){
    view.innerHTML = h + `<div class="study-msg bad" role="status">${esc(ui.readError)}</div>`;
    return;
  }
  if(ui.done){
    h += `<div class="study-review card"><div class="study-review-h">本轮复习完成</div>`
      + `<div class="study-review-sum">共 ${ui.total} 张 · 记得 ${ui.stats.remember} · 模糊 ${ui.stats.fuzzy} · 忘了 ${ui.stats.forgot}</div>`
      + (ui.stats.answered ? `<div class="hint">客观作答 ${ui.stats.answered} 张（答对 ${ui.stats.correct} 张）</div>` : "")
      + `<div class="hint">答对/记得进下一级（${(ND_STUDY.REVIEW_LADDER || [1, 3, 7, 16, 35]).join("/")} 天）；模糊保持原间隔；答错重置 1 天。自评只调整下次排期，不单独升级掌握。</div>`
      + (ui.remainingDue ? `<div class="hint">本轮按 ${ui.cards.length} 张预算排；还有 ${ui.remainingDue} 张到期卡留到下一轮，不伪造清零。</div>` : "")
      + `<div class="study-import-acts"><button class="btn ghost" type="button" onclick="studyReviewAgain()">再复习一轮</button>`
      + `<button class="btn" type="button" onclick="studyLeaveReview()">收手，回今天</button></div></div>`;
  } else if(!ui.cards.length){
    h += `<div class="empty">暂无到期复习卡<br><span style="font-size:calc(12px * var(--fs))">今天没有需要复习的知识点，去课程里开新课或等下一张到期。</span></div>`
      + `<div class="study-import-acts"><button class="btn ghost" type="button" onclick="studyLeaveReview()">回今天</button></div>`;
  } else {
    h += studyReviewCardHTML(ui.cards[ui.index], ui);
  }
  view.innerHTML = h;
}
function studyReviewTakeCards(target){
  const now = typeof studyRouteNow === "function" ? studyRouteNow() : Date.now();
  const targetId = target && target.reviewId ? String(target.reviewId) : "";
  const targetCourse = target && target.courseId ? String(target.courseId) : "";
  try{
    if(typeof ND_STUDY !== "undefined" && typeof ND_STUDY.reviewQueue === "function")
      return ND_STUDY.reviewQueue(now, { reviewId: targetId, courseId: targetCourse });
  }catch(e){ /* 兼容旧引擎，继续使用只读到期卡回退 */ }
  let due = [];
  try{ if(typeof ND_STUDY !== "undefined" && typeof ND_STUDY.dueReviewCards === "function") due = ND_STUDY.dueReviewCards(now) || []; }
  catch(e){ return { cards: [], remaining: 0, readError: "复习卡读取失败，请稍后重试或恢复数据。" }; }
  const budget = (typeof ND_STUDY !== "undefined" && ND_STUDY.REVIEW_DAILY_BUDGET) || 5;
  let picked = due.slice();
  if(targetId){
    const i = picked.findIndex(c => c && (String(c.reviewId || c.id) === targetId));
    if(i > 0){ const one = picked.splice(i, 1)[0]; picked.unshift(one); }
  } else if(targetCourse){
    picked.sort((a, b) => (b && b.lessonId === targetCourse ? 1 : 0) - (a && a.lessonId === targetCourse ? 1 : 0));
  }
  return { cards: picked.slice(0, budget), remaining: Math.max(0, picked.length - budget) };
}
function showStudyReview(target){
  studyNavBegin();
  try{ __backAction = studyBackAction(); }catch(e){ /* 分段/测试环境无全局 back */ }
  try{ if(typeof document !== "undefined" && document.body) document.body.classList.remove("chatmode", "immersive"); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  titleEl.textContent = "今日一题";
  subEl.textContent = studyTutorName() + " · 到期复习";
  if(window.__scrollKeepReset) window.__scrollKeepReset();
  const picked = studyReviewTakeCards(target);
  __studyReviewUI.cards = picked.cards;
  __studyReviewUI.remainingDue = picked.remaining;
  __studyReviewUI.single = !!target;
  __studyReviewUI.index = 0;
  __studyReviewUI.flipped = false;
  __studyReviewUI.answered = false;
  __studyReviewUI.answerBusy = false;
  __studyReviewUI.answerDraft = "";
  __studyReviewUI.answerResult = null;
  __studyReviewUI.stats = { remember: 0, fuzzy: 0, forgot: 0, answered: 0, correct: 0 };
  __studyReviewUI.total = picked.cards.length;
  __studyReviewUI.done = false;
  __studyReviewUI.error = "";
  __studyReviewUI.readError = picked.readError || "";
  __studyReviewUI.mount = (__studyReviewUI.mount || 0) + 1;
  renderStudyReview();
}
window.showStudyReview = showStudyReview;
window.studyLeaveReview = ()=>{
  if(typeof studyBack === "function" && studyBack()) return;
  setNav("product");
};
window.studyReviewFlip = ()=>{
  if(!__studyReviewUI.cards.length || __studyReviewUI.done) return;
  if(__studyReviewUI.answered || __studyReviewUI.answerBusy) return; /* 作答中冻结翻面 */
  const card = __studyReviewUI.cards[__studyReviewUI.index];
  if(!__studyReviewUI.flipped && card && typeof ND_STUDY !== "undefined" && ND_STUDY.markReviewRevealed){
    /* P1-06 首次显示背面即落「已看」标记，翻回/重进仍只算自评。 */
    try{ ND_STUDY.markReviewRevealed(card.lessonId, card.reviewId || card.id, Date.now()); }catch(e){ /* 标记失败不挡翻面 */ }
    card.seenConclusion = true;
  }
  __studyReviewUI.flipped = !__studyReviewUI.flipped;
  renderStudyReview();
};
/* P0-A：复习页客观作答。引擎写 mode:"review" 证据；UI 侧只负责传原话与展示。 */
window.studyReviewSubmit = async ()=>{
  const ui = __studyReviewUI;
  if(ui.done || !ui.cards.length || ui.answerBusy) return;
  const card = ui.cards[ui.index];
  const el = document.getElementById("studyReviewAnswerInput");
  const text = el ? String(el.value || "").trim() : "";
  ui.answerDraft = text;
  if(!text){
    ui.error = "先写下你的答案，再提交；不想作答可以直接翻面自评。";
    renderStudyReview();
    return;
  }
  if(typeof ND_STUDY === "undefined" || typeof ND_STUDY.answerReviewCard !== "function"){
    ui.error = "同修引擎未加载客观判分，请稍后重试。";
    renderStudyReview();
    return;
  }
  ui.error = "";
  ui.answerBusy = true;
  renderStudyReview();
  let r = null;
  if(!ui.answerAttemptId) ui.answerAttemptId = "reviewui:" + (card.reviewId || card.id) + ":" + Date.now().toString(36);
  try{ r = await ND_STUDY.answerReviewCard(card.lessonId, card.reviewId || card.id, text, Date.now(),
    { attemptId: ui.answerAttemptId, seenConclusion: !!card.seenConclusion }); }
  catch(e){ console.warn('[fusheng]', e && e.message || e); r = null; }
  ui.answerBusy = false;
  if(!r || !r.ok){
    ui.error = (r && r.error) || "这张复习卡保存失败，请重试。";
    renderStudyReview();
    return;
  }
  ui.answered = true;
  if(r.durableSaved !== false) ui.answerAttemptId = "";
  ui.flipped = true;
  ui.answerResult = r;
  ui.stats.answered += 1;
  if(r.correct) ui.stats.correct += 1;
  ui.error = r.durableSaved === false ? "这张卡只在内存中更新：本机存储不可用或已满，刷新后会回到旧排期。" : "";
  renderStudyReview();
};
window.studyReviewNext = ()=>{
  const ui = __studyReviewUI;
  if(ui.done) return;
  ui.index += 1;
  ui.flipped = false;
  ui.answered = false;
  ui.answerBusy = false;
  ui.answerDraft = "";
  ui.answerResult = null;
  ui.error = "";
  if(ui.index >= ui.cards.length) ui.done = true;
  renderStudyReview();
};
window.studyReactivateReview = (lessonId, reviewId)=>{
  try{
    const r = ND_STUDY.reactivateReview(lessonId, reviewId, Date.now());
    if(!r || !r.ok || r.durableSaved === false){
      if(typeof toast === "function") toast((r && r.error) || "重新练习尚未写入本机存储，请重试或导出草稿。");
      return;
    }
  }catch(e){ if(typeof toast === "function") toast("重新练习失败，请重试。"); return; }
  renderStudy();
};
window.studyReviewGrade = (grade)=>{
  const ui = __studyReviewUI;
  if(ui.done || !ui.cards.length || ui.answered) return;
  const g = String(grade || "");
  if(["remember", "fuzzy", "forgot"].indexOf(g) < 0) return;
  const card = ui.cards[ui.index];
  let r = null;
  try{ r = ND_STUDY.gradeReview(card.lessonId, card.id, g, Date.now()); }
  catch(e){ console.warn('[fusheng]', e && e.message || e); }
  if(!r || !r.ok){
    ui.error = (r && r.error) || "这张复习卡保存失败，请重试。";
    renderStudyReview();
    return;
  }
  ui.stats[g] += 1;
  ui.index += 1;
  ui.flipped = false;
  ui.answered = false;
  ui.answerBusy = false;
  ui.answerDraft = "";
  ui.answerResult = null;
  ui.error = r.durableSaved === false ? "这张卡只在内存中更新：本机存储不可用或已满，刷新后会回到旧排期。" : "";
  if(ui.index >= ui.cards.length) ui.done = true;
  renderStudyReview();
};
window.studyReviewAgain = ()=>{
  const picked = studyReviewTakeCards();
  __studyReviewUI.cards = picked.cards;
  __studyReviewUI.remainingDue = picked.remaining;
  __studyReviewUI.index = 0;
  __studyReviewUI.flipped = false;
  __studyReviewUI.answered = false;
  __studyReviewUI.answerBusy = false;
  __studyReviewUI.answerDraft = "";
  __studyReviewUI.answerResult = null;
  __studyReviewUI.stats = { remember: 0, fuzzy: 0, forgot: 0, answered: 0, correct: 0 };
  __studyReviewUI.total = picked.cards.length;
  __studyReviewUI.done = false;
  __studyReviewUI.error = "";
  __studyReviewUI.readError = picked.readError || "";
  renderStudyReview();
};

/* ---------- v5：原著共读页（选章 → 取原文 → v3 抽取 → 预览确认） ---------- */
function renderStudyCoRead(){
  if(studyNavGone()) return;
  studySetLayout(false);
  const ui = __studyCoReadUI;
  const title = ui.bookTitle ? "《" + ui.bookTitle + "》" : "原著";
  let h = studyBackBtn("同修");
  h += `<div class="study-coread card"><div class="study-coread-h">共读 · ${esc(title)}</div>`;
  if(ui.chapter){
    h += `<div class="hint">已读取：${esc(ui.chapter.title)} · ${ui.chapter.chars} 字，按 v3 分块口径拆成 ${ui.chapter.chunks} 块（每块 ≤ ${ND_STUDY.CHUNK_MAX} 字）。</div>`;
  }
  if(ui.error) h += `<div class="study-msg bad" role="status">${esc(ui.error)}</div>`;
  if(ui.loading){
    h += `<div class="empty">正在读取章节…</div>`;
  } else if(ui.preview){
    h += studyPreviewHTML(ui.preview);
  } else if(!ui.chapters.length){
    h += `<div class="empty">这本书没有可读的章节<br><span style="font-size:calc(12px * var(--fs))">换一本有原著的书，或先上传作品。</span></div>`;
  } else {
    h += `<div class="hint">选一章：读取该章原文，按 v3 分块口径交给 LLM 抽取知识点，引文必须逐字出现在本章原文里；预览确认后才成课。</div>`
      + `<div class="study-chapters" role="list">`
      + ui.chapters.map(ch =>
        `<button type="button" class="study-chapter" role="listitem" onclick="studyCoReadPick(${jq(ch.index)})"${ui.busy ? " disabled" : ""}>`
        + `<span class="study-chapter-t">${esc(ch.title)}</span><span class="study-chapter-n">${ch.chars} 字</span></button>`).join("")
      + `</div>`;
  }
  if(ui.msg) h += `<div class="study-msg" role="status">${esc(ui.msg)}</div>`;
  if(ui.busy) h += `<div class="study-loading" role="status">正在读取原文并抽取知识点…</div>`;
  h += `</div>`;
  view.innerHTML = h;
}
function showStudyCoRead(bookId, bookTitle){
  studyNavBegin();
  __backAction = studyBackAction();
  try{ if(typeof document !== "undefined" && document.body) document.body.classList.remove("chatmode", "immersive"); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  const ui = __studyCoReadUI;
  ui.active = true;
  ui.bookId = String(bookId || "");
  ui.bookTitle = String(bookTitle || "");
  ui.chapters = [];
  ui.loading = true;
  ui.busy = false;
  ui.error = "";
  ui.msg = "";
  ui.selected = -1;
  ui.chapter = null;
  ui.courseId = "";
  ui.preview = null;
  ui.mount = (ui.mount || 0) + 1;
  titleEl.textContent = "共读原著";
  subEl.textContent = ui.bookTitle ? "《" + ui.bookTitle + "》" : "选择章节";
  if(window.__scrollKeepReset) window.__scrollKeepReset();
  renderStudyCoRead();
  if(typeof ND_STUDY === "undefined" || typeof ND_STUDY.originalChapters !== "function"){
    ui.loading = false;
    ui.error = "同修引擎未加载，无法读取原著。";
    renderStudyCoRead();
    return;
  }
  const mount = ui.mount;
  ND_STUDY.originalChapters(ui.bookId).then(r => {
    if(ui.mount !== mount || studyNavGone()) return;
    ui.loading = false;
    if(!r || !r.ok){
      ui.error = (r && r.error) || "原著读取失败。";
    } else {
      ui.bookTitle = r.bookTitle || ui.bookTitle;
      ui.chapters = r.chapters || [];
      if(!ui.chapters.length) ui.error = "这本书没有可读的章节。";
    }
    titleEl.textContent = "共读原著";
    subEl.textContent = ui.bookTitle ? "《" + ui.bookTitle + "》" : "选择章节";
    renderStudyCoRead();
  }).catch(e => {
    if(ui.mount !== mount || studyNavGone()) return;
    console.warn('[fusheng]', e && e.message || e);
    ui.loading = false;
    ui.error = "原著读取失败：" + (e.message || String(e));
    renderStudyCoRead();
  });
}
window.showStudyCoRead = showStudyCoRead;
window.studyCoReadPick = (index)=>{
  const ui = __studyCoReadUI;
  if(!ui.active || ui.busy) return;
  const idx = parseInt(index, 10);
  if(!(idx >= 0) || !ui.chapters[idx]) return;
  ui.selected = idx;
  ui.busy = true;
  ui.error = "";
  ui.preview = null;
  ui.msg = "正在读取本章原文…";
  ui.chapter = null;
  ui.courseId = "";
  ui.mount = (ui.mount || 0) + 1;
  const mount = ui.mount;
  renderStudyCoRead();
  let courseId = "";
  ND_STUDY.beginOriginalChapter(ui.bookId, idx, { bookTitle: ui.bookTitle }).then(r => {
    if(ui.mount !== mount || studyNavGone()) return null;
    if(!r || !r.ok){
      ui.busy = false;
      ui.error = (r && r.error) || "读取章节失败。";
      ui.msg = "";
      renderStudyCoRead();
      return null;
    }
    courseId = r.course.id;
    ui.courseId = courseId;
    ui.chapter = r.chapter;
    const label = ND_STUDY.originLabel(r.course.origin);
    ui.msg = `已读取${label}：${r.chapter.chars} 字，按 v3 分块口径拆成 ${r.chapter.chunks} 块（每块 ≤ ${ND_STUDY.CHUNK_MAX} 字）。正在抽取知识点…`;
    renderStudyCoRead();
    try{
      if(typeof readerAutoBgm === "function"){
        const autoKey = "study:" + String(ui.bookId || "") + ":" + String(idx);
        const autoBase = [ui.bookTitle || "", (r.chapter && r.chapter.title) || ""].filter(Boolean).join("\n");
        let autoBody = "";
        try{
          const book = (typeof RP_ORIG !== "undefined" && RP_ORIG && typeof RP_ORIG.getCached === "function")
            ? RP_ORIG.getCached(ui.bookId) : null;
          const ach = book && book.chapters && book.chapters[idx];
          if(ach) autoBody = String(ach.x || "");
        }catch(e){ autoBody = ""; }
        if(autoBody){
          readerAutoBgm(autoBase + "\n" + autoBody.slice(0, 800), autoKey);
        } else if(typeof RP_ORIG !== "undefined" && RP_ORIG && typeof RP_ORIG.ensure === "function"){
          const autoMount = ui.mount;
          RP_ORIG.ensure(ui.bookId).then(function(book2){
            if(ui.mount !== autoMount || (typeof studyNavGone === "function" && studyNavGone())) return;
            const ach2 = book2 && book2.chapters && book2.chapters[idx];
            if(!ach2) return;
            readerAutoBgm(autoBase + "\n" + String(ach2.x || "").slice(0, 800), autoKey);
          }).catch(function(){});
        } else {
          readerAutoBgm(autoBase, autoKey);
        }
      }
    }catch(e){ console.warn('[fusheng]', e && e.message || e); }
    return ND_STUDY.extractKnowledge(courseId, "all");
  }).then(r => {
    if(ui.mount !== mount || !r || studyNavGone()) return;
    if(!r.ok){
      ui.busy = false;
      ui.error = r.error || "抽取失败。";
      ui.msg = "";
      try{ if(ui.courseId) ND_STUDY.deleteCourse(ui.courseId); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
      ui.courseId = "";
      renderStudyCoRead();
      return;
    }
    ui.busy = false;
    const origin = {
      bookTitle: ui.bookTitle,
      chapterTitle: ui.chapter && ui.chapter.title,
      chapterIndex: ui.chapter && ui.chapter.index
    };
    const label = ND_STUDY.originLabel(origin);
    ui.msg = "";
    const preview = {
      courseId: courseId,
      section: "all",
      items: r.items,
      dropped: r.dropped,
      failed: r.failed,
      model: r.model,
      sourceLabel: label,
      chunkNote: `本章 ${ui.chapter ? ui.chapter.chars : 0} 字，按 v3 分块口径拆成 ${ui.chapter ? ui.chapter.chunks : 1} 块（每块 ≤ ${ND_STUDY.CHUNK_MAX} 字）。`,
      fromCoread: true
    };
    ui.preview = preview;
    __studyUI.preview = preview;
    renderStudyCoRead();
  }).catch(e => {
    if(ui.mount !== mount || studyNavGone()) return;
    console.warn('[fusheng]', e && e.message || e);
    ui.busy = false;
    ui.error = "共读失败：" + (e.message || String(e));
    ui.msg = "";
    try{ if(ui.courseId) ND_STUDY.deleteCourse(ui.courseId); }catch(err){ console.warn('[fusheng]', err && err.message || err); }
    ui.courseId = "";
    renderStudyCoRead();
  });
};

/* ---------- v5：学习周报页 ---------- */
function studyWeeklyHTML(rep, ui){
  let h = studyBackBtn("同修");
  h += `<div class="study-weekly card"><div class="study-weekly-h">本周学习周报</div>`
    + `<div class="study-weekly-range">${esc(studyFmtDate(rep.since))} – ${esc(studyFmtDate(rep.until))} · 本地周一至今日</div>`;
  h += `<div class="study-weekly-grid">`
    + `<div class="study-week-stat"><b>${rep.days}</b><span>学习天数</span></div>`
    + `<div class="study-week-stat"><b>${rep.completed.length}</b><span>完成课程</span></div>`
    + `<div class="study-week-stat"><b>${rep.mastered}</b><span>已掌握知识点</span></div>`
    + `<div class="study-week-stat"><b>${rep.review}</b><span>待复习知识点</span></div>`
    + `</div>`;
  if(!rep.hasData) h += `<div class="study-weekly-empty">本周还没有同修记录。开一课，或明早再来看看。</div>`;

  h += `<h2 class="sec">完成课程（${rep.completed.length}）</h2>`;
  h += rep.completed.length
    ? rep.completed.map(c => `<div class="study-week-row"><span>${esc(c.title)}</span><span class="study-week-row-n">${esc(studyFmtDate(c.completedAt))}</span></div>`).join("")
    : `<div class="hint">本周还没有完成整门课。</div>`;

  h += `<h2 class="sec">闪卡复习</h2>`;
  h += `<div class="study-week-cards"><span>本周复习 ${rep.flashcards.total} 张</span>`
    + `<span>记得 ${rep.flashcards.remember}</span><span>模糊 ${rep.flashcards.fuzzy}</span><span>忘了 ${rep.flashcards.forgot}</span></div>`;
  if(!rep.flashcards.total) h += `<div class="hint">本周没有复习闪卡记录。</div>`;

  const gt = rep.goalTypes || {};
  const goalTotal = (gt.creative || 0) + (gt.prep || 0) + (gt.habit || 0);
  if(goalTotal || rep.habitCheckins){
    h += `<h2 class="sec">目标与习惯</h2>`
      + `<div class="study-week-cards"><span>完成目标 ${goalTotal} 个</span>`
      + `<span>创作 ${gt.creative || 0}</span><span>备课 ${gt.prep || 0}</span><span>习惯 ${gt.habit || 0}</span>`
      + `<span>习惯打卡 ${rep.habitCheckins || 0} 天</span></div>`;
  }

  h += `<h2 class="sec">卡住点 Top</h2>`;
  h += rep.stuck.length
    ? rep.stuck.map((x, i) => `<div class="study-week-row"><span>${i + 1}. ${esc(x.title)}<span class="study-week-row-l">${esc(x.lessonTitle)}</span></span><span class="study-week-row-n">${x.count} 次</span></div>`).join("")
    : `<div class="hint">本周没有记下卡住点。</div>`;

  h += `<h2 class="sec">导师寄语</h2>`;
  h += `<div class="study-weekly-note">${ui.loadingNote ? "导师正在写寄语…" : esc(ui.note || "")}</div>`;
  if(ui.error) h += `<div class="study-msg bad" role="status">${esc(ui.error)}</div>`;
  h += `<div class="study-weekly-acts"><button class="btn ghost" type="button" onclick="setNav('product')">回到书架</button>`
    + `<button class="btn" type="button" onclick="showStudyReview()">去复习闪卡</button></div>`;
  h += `</div>`;
  return h;
}
function renderStudyWeekly(){
  if(studyNavGone()) return;
  studySetLayout(false);
  const ui = __studyWeeklyUI;
  if(!ui.report){
    view.innerHTML = studyBackBtn("同修")
      + `<div class="empty">周报数据未加载</div>`;
    return;
  }
  view.innerHTML = studyWeeklyHTML(ui.report, ui);
}
function showStudyWeekly(){
  studyNavBegin();
  __backAction = studyBackAction();
  try{ if(typeof document !== "undefined" && document.body) document.body.classList.remove("chatmode", "immersive"); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  const ui = __studyWeeklyUI;
  ui.report = null;
  ui.note = "";
  ui.source = "";
  ui.error = "";
  ui.loadingNote = true;
  ui.mount = (ui.mount || 0) + 1;
  titleEl.textContent = "学习周报";
  subEl.textContent = studyTutorName() + " · 本周同修";
  if(window.__scrollKeepReset) window.__scrollKeepReset();
  if(typeof ND_STUDY === "undefined" || typeof ND_STUDY.weeklyReport !== "function"){
    ui.loadingNote = false;
    ui.error = "同修引擎未加载，无法生成周报。";
    renderStudyWeekly();
    return;
  }
  let rep = null;
  try{ rep = ND_STUDY.weeklyReport(Date.now()); }
  catch(e){ console.warn('[fusheng]', e && e.message || e); }
  if(!rep){
    ui.loadingNote = false;
    ui.error = "周报数据读取失败。";
    renderStudyWeekly();
    return;
  }
  ui.report = rep;
  renderStudyWeekly();
  const mount = ui.mount;
  Promise.resolve().then(() => ND_STUDY.weeklyNote(rep)).then(r => {
    if(ui.mount !== mount || studyNavGone()) return;
    ui.loadingNote = false;
    ui.note = (r && r.text) || "";
    ui.source = (r && r.source) || "template";
    if(r && r.fallback) ui.error = "LLM 寄语生成失败，已回退模板。";
    if(ui.note){
      if(typeof studyReplyDispatch === "function") studyReplyDispatch(ui.note, {
        speaker: (typeof studyTutorName === "function" ? studyTutorName() : "") || "导师",
        source: "study-weekly"
      });
    }
    renderStudyWeekly();
  }).catch(e => {
    if(ui.mount !== mount || studyNavGone()) return;
    console.warn('[fusheng]', e && e.message || e);
    ui.loadingNote = false;
    ui.note = ND_STUDY.weeklyTemplate(rep);
    ui.source = "template";
    ui.error = "LLM 寄语生成失败，已回退模板。";
    renderStudyWeekly();
  });
}
window.showStudyWeekly = showStudyWeekly;

/* ---------- v8：我的画像（跨教材统计 + 导师寄语） ---------- */
function studyProfileStat(n, label){
  return `<div class="study-week-stat"><b>${esc(String(n))}</b><span>${esc(label)}</span></div>`;
}
function studyProfileHTML(p, ui){
  let h = studyBackBtn("同修");
  h += `<div class="study-profile card"><div class="study-profile-h">我的画像</div>`
    + `<div class="study-profile-sub">跨教材 · 只由课程进度、作答证据与闪卡记录汇总</div>`;
  if(!p || !p.enough){
    h += `<div class="study-profile-empty">样本不足：目前只记录到 ${(p && p.sampleKps) || 0} 个知识点，`
      + `至少 ${(p && p.minKps) || 3} 个知识点才能形成画像。先把一门课走完，再来看看。</div>`
      + `<div class="hint">画像不读取聊天内容，也不会把学生原话写进统计。样本不足时不会生成结论，也不会注入导师 prompt。</div>`;
    if(ui.msg) h += `<div class="study-profile-msg" role="status">${esc(ui.msg)}</div>`;
    h += `<div class="study-profile-acts"><button class="btn ghost" type="button" onclick="setNav('product')">回到书架</button>`
      + `<button class="btn" type="button" onclick="showStudy()">去同修</button></div>`;
    return h + `</div>`;
  }
  const derivePct = Math.round((p.selfDeriveRate || 0) * 100);
  const forgetPct = Math.round((p.flashcards.forgettingRate || 0) * 100);
  h += `<div class="study-profile-grid">`
    + studyProfileStat(p.totalKps, "总知识点")
    + studyProfileStat(p.mastered, "已掌握")
    + studyProfileStat(p.due, "待复习")
    + studyProfileStat(derivePct + "%", "自己推导率")
    + studyProfileStat(p.avgHintLevel, "平均提示层级")
    + studyProfileStat(p.flashcards.total, "闪卡自评")
    + studyProfileStat(forgetPct + "%", "遗忘率")
    + studyProfileStat(p.activity.activeDays, "活跃天")
    + `</div>`;

  h += `<h2 class="sec">卡住点 Top</h2>`;
  h += p.stuck.length
    ? p.stuck.map((x, i) => `<div class="study-week-row"><span>${i + 1}. ${esc(x.title)}`
      + `<span class="study-week-row-l">${esc(x.lessonTitle)}</span></span>`
      + `<span class="study-week-row-n">${x.count} 次</span></div>`).join("")
    : `<div class="hint">还没有记下卡住点。</div>`;

  h += `<h2 class="sec">闪卡三档</h2>`;
  h += `<div class="study-week-cards"><span>记得 ${p.flashcards.remember}</span>`
    + `<span>模糊 ${p.flashcards.fuzzy}</span><span>忘了 ${p.flashcards.forgot}</span>`
    + `<span>遗忘率 ${forgetPct}%</span></div>`;
  if(!p.flashcards.total) h += `<div class="hint">还没有自评过闪卡。</div>`;

  h += `<h2 class="sec">学习节奏</h2>`;
  h += `<div class="study-week-cards"><span>活跃 ${p.activity.activeDays} 天</span>`
    + `<span>连续 ${p.activity.streak} 天</span>`;
  ["dawn", "morning", "afternoon", "evening"].forEach(k => {
    const label = (p.activity.labels && p.activity.labels[k]) || k;
    h += `<span>${esc(label)} ${p.activity.slots[k] || 0}</span>`;
  });
  h += `</div>`;
  if(p.activity.peakLabel) h += `<div class="hint">你多在${esc(p.activity.peakLabel)}学习。</div>`;

  h += `<h2 class="sec">最近课程</h2>`;
  h += p.recentCourses.length
    ? p.recentCourses.map(c => `<div class="study-week-row"><span>${esc(c.title)}`
      + `<span class="study-week-row-l">${c.completed ? "已学完" : "进行中"} · ${c.pct}%`
      + `${c.due ? " · 待复习 " + c.due + " 张" : ""}</span></span>`
      + `<span class="study-week-row-n">${esc(studyFmtDate(c.updatedAt))}</span></div>`).join("")
    : `<div class="hint">还没有开始过课程。</div>`;

  h += `<h2 class="sec">导师寄语</h2>`;
  h += `<div class="study-profile-note">${ui.loadingNote ? "导师正在看你的学习记录…" : esc(ui.note || "")}</div>`;
  if(ui.error) h += `<div class="study-msg bad" role="status">${esc(ui.error)}</div>`;
  if(ui.msg) h += `<div class="study-profile-msg" role="status">${esc(ui.msg)}</div>`;
  h += `<div class="hint">画像口径：已掌握=自己推出且未用「直接讲」；待复习=有到期复习卡的知识点；`
    + `自己推导率=自己推出的知识点/总知识点；遗忘率=忘了/已自评闪卡。`
    + `画像统计由课程进度实时汇总，无法单独清空；清空只清导师寄语缓存，课程进度不受影响。</div>`;
  h += `<div class="study-profile-acts"><button class="btn ghost" type="button" onclick="setNav('product')">回到书架</button>`
    + (p.due > 0 ? `<button class="btn" type="button" onclick="showStudyReview()">去复习闪卡</button>` : "")
    + `<button class="btn ghost" type="button" onclick="studyProfileClear()">清空画像缓存</button></div>`;
  return h + `</div>`;
}
function renderStudyProfile(){
  if(studyNavGone()) return;
  studySetLayout(false);
  const ui = __studyProfileUI;
  if(!ui.profile){
    view.innerHTML = studyBackBtn("同修")
      + `<div class="empty">${esc(ui.error || "画像数据未加载")}</div>`;
    return;
  }
  view.innerHTML = studyProfileHTML(ui.profile, ui);
}
function studyProfileLoadNote(p, mount){
  const ui = __studyProfileUI;
  if(!p || !p.enough || typeof ND_STUDY === "undefined" || typeof ND_STUDY.profileNote !== "function"){
    ui.loadingNote = false;
    return;
  }
  ui.loadingNote = true;
  Promise.resolve().then(() => ND_STUDY.profileNote(p)).then(r => {
    if(ui.mount !== mount || studyNavGone()) return;
    ui.loadingNote = false;
    ui.note = (r && r.text) || "";
    ui.source = (r && r.source) || "template";
    if(r && r.fallback) ui.error = "LLM 寄语生成失败，已回退模板。";
    if(ui.note){
      if(typeof studyReplyDispatch === "function") studyReplyDispatch(ui.note, {
        speaker: (typeof studyTutorName === "function" ? studyTutorName() : "") || "导师",
        source: "study-profile"
      });
    }
    renderStudyProfile();
  }).catch(e => {
    if(ui.mount !== mount || studyNavGone()) return;
    console.warn('[fusheng]', e && e.message || e);
    ui.loadingNote = false;
    ui.note = ND_STUDY.profileTemplate(p);
    ui.source = "template";
    ui.error = "LLM 寄语生成失败，已回退模板。";
    renderStudyProfile();
  });
}
function showStudyProfile(){
  studyNavBegin();
  __backAction = studyBackAction();
  try{ if(typeof document !== "undefined" && document.body) document.body.classList.remove("chatmode", "immersive"); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  const ui = __studyProfileUI;
  ui.profile = null;
  ui.note = "";
  ui.source = "";
  ui.error = "";
  ui.msg = "";
  ui.loadingNote = false;
  ui.mount = (ui.mount || 0) + 1;
  titleEl.textContent = "我的画像";
  subEl.textContent = studyTutorName() + " · 跨教材学习画像";
  if(window.__scrollKeepReset) window.__scrollKeepReset();
  if(typeof ND_STUDY === "undefined" || typeof ND_STUDY.learnerProfile !== "function"){
    ui.error = "同修引擎未加载，无法生成画像。";
    renderStudyProfile();
    return;
  }
  let p = null;
  try{ p = ND_STUDY.learnerProfile(Date.now()); }
  catch(e){ console.warn('[fusheng]', e && e.message || e); }
  if(!p){
    ui.error = "画像数据读取失败。";
    renderStudyProfile();
    return;
  }
  ui.profile = p;
  renderStudyProfile();
  if(p.enough) studyProfileLoadNote(p, ui.mount);
}
function studyProfileClear(){
  if(typeof ND_STUDY === "undefined" || typeof ND_STUDY.clearProfile !== "function") return;
  const ui = __studyProfileUI;
  let r = null;
  try{ r = ND_STUDY.clearProfile(); }
  catch(e){ console.warn('[fusheng]', e && e.message || e); }
  ui.msg = (r && r.note) || "已清除画像寄语缓存。";
  ui.note = "";
  ui.source = "";
  ui.error = "";
  ui.loadingNote = false;
  ui.mount = (ui.mount || 0) + 1;
  if(ui.profile && ui.profile.enough) studyProfileLoadNote(ui.profile, ui.mount);
  else renderStudyProfile();
}
window.showStudyProfile = showStudyProfile;
window.studyProfileClear = studyProfileClear;

/* v17：课堂/单题复习的整屏布局开关。课堂用 body.studymode，复习用
 * body.studyreviewmode；两者都隐藏全局顶底栏，普通课程/手札页面仍走整页滚动。 */
function studySetLayout(on){
  try{
    const cl = (typeof document !== "undefined" && document.body) ? document.body.classList : null;
    if(cl && typeof cl.toggle === "function") cl.toggle("studymode", !!on);
  }catch(e){ /* 无 DOM / 假环境：布局标记跳过，不影响渲染 */ }
}
function studySetReviewLayout(on){
  try{
    const cl = (typeof document !== "undefined" && document.body) ? document.body.classList : null;
    if(cl && typeof cl.toggle === "function") cl.toggle("studyreviewmode", !!on);
  }catch(e){ /* 无 DOM / 假环境：布局标记跳过，不影响渲染 */ }
}
/* P0-11：软键盘/视口变矮时，当前问题气泡和底部输入都要留在可见区。
 * 输入栏由 CSS 常驻底栏之上；这里只把对话区滚到当前问题，不让键盘把问题顶出屏。 */
function studySyncViewport(){
  try{
    if(typeof document === "undefined" || !document.body) return;
    if(!document.body.classList.contains("studymode")) return;
    const chat = document.getElementById("studyChat");
    if(!chat) return;
    const q = chat.querySelector(".study-q");
    if(q){
      const cb = chat.getBoundingClientRect(), qb = q.getBoundingClientRect();
      if(qb.top < cb.top || qb.bottom > cb.bottom){
        chat.scrollTop = Math.max(0, chat.scrollTop + (qb.top - cb.top) - 8);
      }
    }
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
}
window.__studyViewportSync = studySyncViewport;
if(typeof window !== "undefined" && typeof window.addEventListener === "function"){
  window.addEventListener("resize", studySyncViewport);
  try{
    if(window.visualViewport && typeof window.visualViewport.addEventListener === "function")
      window.visualViewport.addEventListener("resize", studySyncViewport);
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
}

window.studyToggleTools = ()=>{
  __studyUI.toolsOpen = !__studyUI.toolsOpen;
  renderStudy();
};

/* v17：课程/导师/模式/编组统一收进一条可折叠工具栏。内容始终渲染（隐藏时用
 * CSS 收起），既有入口与转义口径不变，只是不再挤占课堂首屏。 */
function studyToolsHTML(L, s){
  const open = !!__studyUI.toolsOpen;
  let list = [];
  try{ list = ND_STUDY.lessons(); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  let h = `<div class="study-toolsbar">`
    + `<button type="button" class="study-tools-toggle" aria-expanded="${open ? "true" : "false"}" `
    + `onclick="studyToggleTools()" title="${open ? "收起课程与设置" : "展开课程与设置"}">`
    + `<span class="study-tools-t">课程与设置</span>`
    + `<span class="study-tools-s">${list.length} 课 · ${esc(studyMode() === "llm" ? "LLM 主讲" : "脚本")} · ${esc(studyTutorName())}</span>`
    + `<span class="study-tools-caret" aria-hidden="true">${open ? "▴" : "▾"}</span></button></div>`;
  h += `<div class="study-tools${open ? " is-open" : ""}"${open ? "" : " hidden"}>`;
  h += studyCoursesHTML();
  /* P0-11：本次范围是课前/设置内容，收进折叠工具栏，别把课堂首屏顶掉。 */
  h += studyRunScopeHTML(s, L);
  if(__studyUI.goalOpen) h += studyGoalPanelHTML();
  if(!__studyUI.importing && L) h += studyTutorPanelHTML(L);
  if(!__studyUI.importing){
    h += studyOriginHTML(L);
    h += studyModeHTML();
    h += studyCrewHTML(s);
    h += `<div class="study-data-tools card"><div class="study-data-t">学习数据</div>`
      + `<div class="hint">课程、进度、证据与日记只存在本机。换机或清理前先导出一份 JSON；导出不会修改现有数据。</div>`
      + `<div class="study-import-acts"><button class="btn ghost" type="button" onclick="studyExportData()">导出学习数据</button></div></div>`;
  }
  return h + `</div>`;
}

/* P0-04：持久对话流。导师问题随作答消息保存，刷新后仍能看到原答与判定。 */
function studyHistoryHTML(s){
  if(!s || !Array.isArray(s.messages) || !s.messages.length) return "";
  const list = s.messages.filter(m => m && (m.role === "user" || m.role === "judge" || m.role === "aid")).slice(-12);
  if(!list.length) return "";
  let h = `<div class="study-history" aria-label="本次课堂对话记录">`;
  list.forEach(m => {
    if(m.role === "user"){
      h += `<div class="study-history-turn">`
        + `<div class="study-history-q">导师问：${esc(m.question || "")}</div>`
        + `<div class="study-history-a">你说：${esc(m.answer || m.text || "")}</div></div>`;
    } else if(m.role === "judge"){
      const cls = m.verdict === "correct" ? "ok" : (m.verdict === "unjudged" ? "pending" : "bad");
      h += `<div class="study-history-v ${cls}">${esc(m.text || "")}</div>`;
    } else if(m.role === "aid"){
      const aidLabel = m.aidType === "explain" ? "讲解" : (m.aidType === "teachback" ? "复述" : "提示");
      h += `<div class="study-history-aid">${aidLabel}：${esc(m.text || "")}</div>`;
    }
  });
  return h + `</div>`;
}
function studyRunScopeHTML(s, L){
  if(!s || !L || !L.kps || L.kps.length < 2 || s.completedAt || s.runCompletedAt) return "";
  if((s.evidence || []).length) return "";
  const sel = Array.isArray(s.selectedKpIds) ? s.selectedKpIds : [];
  const effective = sel.length ? sel : L.kps.map(k => k.id);
  const p = ND_STUDY.progress(s);
  let h = `<div class="study-scope card"><div class="study-scope-t">本次范围 · ${effective.length} 个知识点 / ${p.total} 步</div>`
    + `<div class="hint">短课次可以只选 1–3 个知识点；走完只结束本次课，不把整章算完成。</div>`
    + `<div class="study-scope-chips">`;
  L.kps.forEach(kp => {
    const on = effective.indexOf(kp.id) >= 0;
    h += `<button type="button" class="study-scope-chip${on ? " on" : ""}" aria-pressed="${on ? "true" : "false"}" `
      + `onclick="studyToggleScope('${jq(kp.id)}')">${esc(kp.title)}</button>`;
  });
  h += `</div></div>`;
  return h;
}
window.studyToggleScope = (kpId)=>{
  if(typeof ND_STUDY === "undefined") return;
  const L = ND_STUDY.currentLesson();
  const s = ND_STUDY.load();
  if(!L || !s) return;
  const cur = Array.isArray(s.selectedKpIds) && s.selectedKpIds.length
    ? s.selectedKpIds.slice() : L.kps.map(k => k.id);
  const i = cur.indexOf(kpId);
  if(i >= 0){
    if(cur.length <= 1) return;
    cur.splice(i, 1);
  } else {
    if(cur.length >= 3) return;
    cur.push(kpId);
  }
  const keep = L.kps.map(k => k.id).filter(id => cur.indexOf(id) >= 0);
  let r = null;
  try{ r = ND_STUDY.setRunScope(L.id, keep); }
  catch(e){ console.warn('[fusheng]', e && e.message || e); }
  if(!r || !r.ok) studyNotice((r && r.error) || "本次范围保存失败。");
  else if(r.durableSaved === false) studyDurableNotice(r);
  else studyNotice("本次范围已更新：" + r.scopeKps + " 个知识点 / " + r.total + " 步。");
  renderStudy();
};
function studyPausedHTML(s){
  if(!s || !s.pausedAt || s.completedAt || s.runCompletedAt) return "";
  const pp = s.pausePoint || {};
  return `<div class="study-paused card" role="status"><div class="study-paused-t">已暂停 · 停在 ${esc(pp.stepId || "")}</div>`
    + `<div class="hint">${esc(pp.prompt || "下一次从这里继续。")}</div>`
    + `<div class="study-import-acts"><button class="btn" type="button" onclick="studyResumeRun()">继续这一节</button></div></div>`;
}
window.studyResumeRun = ()=>{
  if(typeof ND_STUDY === "undefined" || typeof ND_STUDY.unpause !== "function") return;
  const L = ND_STUDY.currentLesson();
  if(!L) return;
  const resumed = ND_STUDY.unpause(Date.now(), L.id);
  if(!resumed || !resumed.ok || resumed.durableSaved === false){
    __studyUI.notice = (resumed && resumed.error) || "继续状态仅本次会话保留，尚未写入本机存储。";
    if(typeof toast === "function") toast(__studyUI.notice);
    renderStudy(); return;
  }
  __studyUI.feedback = "";
  __studyUI.hint = "";
  __studyUI.focus = true;
  renderStudy();
};

/* ---------- P1-r2：费曼复述面板（讲给外行听，只练不改掌握） ---------- */
function studyTeachbackHTML(s){
  if(!__studyUI.teachOpen) return "";
  const kp = s ? ND_STUDY.currentKp(s) : null;
  const r = __studyUI.teachResult;
  let h = `<div class="study-teachback card">`
    + `<div class="study-teachback-h">讲给外行听 · ${esc(kp ? kp.title : "")}</div>`
    + `<div class="hint">不用术语，两三句话讲清，再举一个例子，最后说一句它什么时候不成立。这里只练复述，不替你升级掌握。</div>`;
  if(!r){
    h += `<textarea id="studyTeachInput" class="study-teach-in" rows="3" autocomplete="off" `
      + `placeholder="用大白话讲一遍…" oninput="window.__studyUI.teachDraft=this.value">${esc(__studyUI.teachDraft || "")}</textarea>`;
    if(__studyUI.teachError) h += `<div class="study-msg bad" role="status">${esc(__studyUI.teachError)}</div>`;
    h += `<div class="study-teach-acts"><button class="btn" type="button" onclick="studyTeachbackSubmit()"${__studyUI.teachBusy ? " disabled" : ""}>`
      + `${__studyUI.teachBusy ? "检查中…" : "检查缺口"}</button>`
      + `<button class="btn ghost" type="button" onclick="studyTeachbackClose()">收起</button></div>`;
  } else {
    h += `<div class="study-feedback" role="status">${esc(r.feedback || "")}</div>`;
    if(Array.isArray(r.missing) && r.missing.length)
      h += `<ul class="study-teach-gaps">` + r.missing.map(x => `<li>${esc(x)}</li>`).join("") + `</ul>`;
    if(r.pendingJudge) h += `<div class="hint">这次记为待验证：原话已保存，可以稍后重试；不判错。</div>`;
    h += `<div class="study-teach-acts">`
      + (r.retellPrompt ? `<button class="btn" type="button" onclick="studyTeachbackRetell()">只重讲卡点</button>` : "")
      + `<button class="btn ghost" type="button" onclick="studyTeachbackReset()">再讲一遍</button>`
      + `<button class="btn ghost" type="button" onclick="studyTeachbackClose()">收起</button></div>`;
  }
  return h + `</div>`;
}
window.studyTeachbackOpen = ()=>{
  __studyUI.teachOpen = true;
  __studyUI.helpOpen = false;
  __studyUI.teachResult = null;
  __studyUI.teachError = "";
  __studyUI.teachFocus = "";
  __studyUI.teachAttempt = "";
  renderStudy();
};
window.studyTeachbackClose = ()=>{
  __studyUI.teachOpen = false;
  __studyUI.teachBusy = false;
  __studyUI.teachError = "";
  renderStudy();
};
window.studyTeachbackReset = ()=>{
  __studyUI.teachResult = null;
  __studyUI.teachDraft = "";
  __studyUI.teachFocus = "";
  __studyUI.teachAttempt = "";
  __studyUI.teachError = "";
  renderStudy();
};
window.studyTeachbackRetell = ()=>{
  const r = __studyUI.teachResult;
  __studyUI.teachFocus = (r && r.missing && r.missing[0]) || "";
  __studyUI.teachDraft = (r && r.retellPrompt ? r.retellPrompt : "只重讲：") + "\n";
  __studyUI.teachResult = null;
  __studyUI.teachAttempt = "";
  renderStudy();
};
window.studyTeachbackSubmit = async ()=>{
  if(typeof ND_STUDY === "undefined" || typeof ND_STUDY.submitTeachback !== "function") return;
  const s = ND_STUDY.load();
  if(!s) return;
  const el = document.getElementById("studyTeachInput");
  const text = el ? String(el.value || "").trim() : "";
  __studyUI.teachDraft = text;
  if(!text){
    __studyUI.teachError = "先写下你的讲法，再检查缺口。";
    renderStudy();
    return;
  }
  if(!__studyUI.teachAttempt)
    __studyUI.teachAttempt = "teachui:" + (s.lessonRunId || s.lessonId) + ":" + Date.now().toString(36);
  __studyUI.teachBusy = true;
  __studyUI.teachError = "";
  renderStudy();
  let r = null;
  try{
    r = await ND_STUDY.submitTeachback(s.lessonId, text, Date.now(),
      { attemptId: __studyUI.teachAttempt, focus: __studyUI.teachFocus || "" });
  }catch(e){ r = null; }
  __studyUI.teachBusy = false;
  if(!r || r.ok === false || r.error){
    __studyUI.teachError = (r && r.error) || "复述检查失败，请稍后重试。";
    renderStudy();
    return;
  }
  __studyUI.teachResult = r;
  if(r.durableSaved === false) __studyUI.teachError = "仅本次会话保留，尚未写入本机存储，刷新后可能丢失。";
  else __studyUI.teachAttempt = "";
  __studyUI.teachDraft = text;
  renderStudy();
};

function renderStudy(){
  /* 迟到回调（LLM 主讲/判分、懒加载）在用户点底栏切页后不许重画同修页。 */
  if(studyNavGone()) return;
  if(typeof ND_STUDY === "undefined" || typeof ND_STUDY_SVG === "undefined"){
    studySetLayout(false);
    view.innerHTML = `<div class="empty">同修引擎未加载<br><span style="font-size:calc(12px * var(--fs))">请检查 index.html 是否加载 rp/study.js 与 rp/study_visual.js</span></div>`;
    return;
  }
  const __kp = window.__scrollKeepBegin ? window.__scrollKeepBegin("study") : null;
  const __chatEl = (typeof document !== "undefined" && document.getElementById) ? document.getElementById("studyChat") : null;
  const __chatTop = __chatEl ? __chatEl.scrollTop : 0;
  const __chatBottom = __chatEl ? (__chatEl.scrollHeight - __chatEl.scrollTop - __chatEl.clientHeight < 48) : false;
  const L = ND_STUDY.currentLesson();
  const ready = !!(!__studyUI.importing && L && L.kps && L.kps.length);
  const s = ready ? ND_STUDY.resume() : null;
  /* 本地口味：同修课题（课程 6 小时内重复渲染由引擎去重）。只写本机偏好。 */
  if(ready){ try{ if(typeof prefRecordStudy === "function") prefRecordStudy(L); }catch(e){ console.warn('[fusheng]', e && e.message || e); } }
  if(ready && !s){
    studySetLayout(false);
    view.innerHTML = studyBackBtn("同修")
      + `<div class="empty">课程进度读取失败<br><span style="font-size:calc(12px * var(--fs))">请重试，或删除该课重新导入</span></div>`;
    return;
  }
  const mode = studyMode();
  const st = studyLLMStatus();
  const tutorName = studyTutorName();
  const runKey = studyRunKey(s);
  const busyHere = ready ? studyBusyHere(s) : false;
  const pg = ready ? ND_STUDY.progress(s) : { done: 0, total: 0 };
  const scopeKps = ready && typeof ND_STUDY.runKpsOf === "function" ? ND_STUDY.runKpsOf(s) : ((L && L.kps) || []);
  /* P0-r1：课堂上一次只挂当前问。导入/审校仍是独立整页；进入课堂后
   * 课程列表、目录、范围、目标、导师、出处、模式、编组、导出都不进本页 DOM。 */
  const compact = ready && !__studyUI.importing;
  let html = "";
  if(__studyUI.importing){
    html += `<button type="button" class="btn ghost" onclick="studyCancelImport()">取消导入</button>`;
  } else if(!ready){
    html += studyBackBtn("课程");
  } else if(compact){
    html += `<div class="study-classbar">`
      + `<button type="button" class="study-classback" onclick="studyLeaveClassroom()" aria-label="返回上一屏">‹ ${esc(L.title || "同修")}</button>`
      + `<span class="study-classrole">讲解 · 判分</span>`
      + (L.goalType === "habit" ? "" : `<button type="button" class="study-classend" onclick="studyTakeBreak()">下课</button>`)
      + `</div>`;
  } else {
    html += studyBackBtn("同修");
    html += `<div class="study-head"><h1 class="study-title">${esc(L ? L.title : "今日同修")}</h1>`
      + `<div class="study-meta">导师 ${esc(tutorName)}${ready ? " · 第 " + Math.min(s.kpIndex + 1, scopeKps.length) + "/" + scopeKps.length + " 课点 · " + pg.done + "/" + pg.total + " 步" : " · 教材课程"}`
      + `${st.ready ? " · 模型 " + esc(st.model) : ""}</div></div>`;
  }
  if(!compact) html += studyToolsHTML(L, s);
  if(!__studyUI.importing){
    studyEnsurePackageLeads();
    studyPrefetchTutorRun();
  }

  if(__studyUI.importing){
    studySetLayout(false);
    html += studyImportPanelHTML();
    view.innerHTML = html;
    if(window.__scrollKeepEnd) window.__scrollKeepEnd(__kp);
    return;
  }
  if(!ready){
    studySetLayout(false);
    html += studyExtractPanelHTML(L);
    view.innerHTML = html;
    if(window.__scrollKeepEnd) window.__scrollKeepEnd(__kp);
    return;
  }
  /* P0-r1：目标模板从课堂退出，单独一屏。 */
  if(__studyUI.goalOpen){
    studySetLayout(false);
    html += studyGoalPanelHTML();
    view.innerHTML = html;
    if(window.__scrollKeepEnd) window.__scrollKeepEnd(__kp);
    return;
  }
  html += studyKpHTML(s);

  if(s.completedAt || s.runCompletedAt){
    studySetLayout(false);
    /* 下课第一屏：一句原话 + 一个未解点 + 下次约定。全量在本次手札详情里向下查。 */
    html += studySettleHTML(s);
    view.innerHTML = html;
    if(window.__scrollKeepEnd) window.__scrollKeepEnd(__kp);
    return;
  }

  /* v17：课堂进行中走整屏布局——顶部工具栏/进度固定，中间对话区滚动，输入栏
   * 常驻底部（含底部操作行），不再和课程配置挤在一条整页滚动里。 */
  const live = L.goalType !== "habit";
  studySetLayout(live);
  if(live) html += `<div class="study-live${(!compact && __studyUI.toolsOpen) ? " tools-open" : ""}"><div class="study-live-chat" id="studyChat">`;
  if(live){
    html += studyPausedHTML(s);
    html += studyHistoryHTML(s);
  }

  const step = ND_STUDY.currentStep(s);
  /* 换步骤时图示跟着切：默认高亮该问相关的数据点 / 自由度分配 */
  if(__studyUI.stepId !== step.id){
    __studyUI.stepId = step.id;
    __studyUI.selected = step.focus || "";
    __studyUI.forecast = !!step.showForecast;
    __studyUI.dofMode = step.dofMode || "factors";
  }
  const prompt = ND_STUDY.currentPrompt(s);
  const kp = ND_STUDY.currentKp(s);
  const ks = s.kps[kp.id] || {};
  const phaseVerify = s.phase === "verify" && step.verify;
  const exam = s.phase === "exam" && s.exam ? s.exam : null;
  const crew = studyCrew(s);
  /* 陪练气泡只属于当前一步/环节；换步自动清空，避免旧台词串到下一问。 */
  const sparKey = step.id + ":" + s.phase;
  if(__studyUI.sparringKey !== sparKey){
    __studyUI.sparringKey = sparKey;
    __studyUI.sparringText = "";
    __studyUI.sparringBusy = false;
  }

  /* 图与问题同屏：先出问题气泡，图示紧随其后作为同一对话流的参照；DOE 图示常驻，
   * 知识点地图（视觉类型 map）随弱进度开关收起。 */
  const mapFolded = step.visual === "map" && !studyKpExpanded();
  let stageHTML = "";
  if(!mapFolded){
    const caption = step.visual === "map"
      ? "节点颜色表示掌握状态，连线是学习顺序。"
      : (__studyUI.selected && step.visual !== "dof" ? ((ND_STUDY_SVG.pointById(__studyUI.selected) || {}).label || "") : "点图上的数值点，看这一格在说什么。");
    stageHTML = `<div class="study-stage">`
      + `<div class="study-visual" id="study-visual">${studyVisualHTML(s)}</div>`
      + studyVisualControls(s)
      + `<div class="study-caption" id="studyCaption">${esc(caption)}</div>`
      + `</div>`;
  }

  const tutorKey = step.id + ":" + s.phase;
  const tutorReady = mode === "llm" && __studyUI.tutorKey === tutorKey && !!__studyUI.tutorText;
  const tutorLoading = mode === "llm" && __studyUI.busyTutor && !tutorReady;
  const speech = studySpeechParts(tutorReady ? __studyUI.tutorText : prompt);
  const narrHTML = studyNarrationHTML(speech);
  const citeHTML = studyCiteCapsuleHTML(s);
  const bubble = tutorLoading ? "（正在斟酌台词…）" : (esc(speech.body) + (citeHTML ? " " + citeHTML : ""));
  if(exam){
    /* v7 考官：知识点通过后的变式题，由考官单独发问；主讲不插话。 */
    html += studySpeakerHTML((crew && crew.examiner) || { name: "考官", role: "考官" }, exam.question, "study-exam");
    if(exam.source === "template" && exam.fallback)
      html += `<div class="hint">考官 LLM 生成失败，这道是模板变式题；判分不会回退知识点状态。</div>`;
  } else if(crew){
    if(__studyUI.sparringBusy){
      html += studySpeakerHTML((crew.sparring || { name: "陪练", role: "陪练" }), "（陪练正在想一个生活化的例子…）", "study-sparring");
    } else if(__studyUI.sparringText){
      html += studySpeakerHTML((crew.sparring || { name: __studyUI.sparringName || "陪练", role: __studyUI.sparringRole || "陪练" }),
        __studyUI.sparringText, "study-sparring");
    }
    html += `<div class="study-tutor study-speaker"><div class="study-avatar" aria-hidden="true">${esc(String(tutorName || "吴").slice(0, 1))}</div>`
      + `<div class="study-bubble"><div class="study-tutor-n">${esc(tutorName)}<span class="study-role">主讲</span></div>`
      + `${narrHTML}<div class="study-q"${tutorLoading ? ' aria-busy="true"' : ""}>${bubble}</div></div></div>`;
  } else {
    html += `<div class="study-tutor"><div class="study-avatar" aria-hidden="true">${esc(String(tutorName || "吴").slice(0, 1))}</div>`
      + `<div class="study-bubble"><div class="study-tutor-n">${esc(tutorName)}</div>`
      + `${narrHTML}<div class="study-q"${tutorLoading ? ' aria-busy="true"' : ""}>${bubble}</div></div></div>`;
  }
  html += stageHTML;
  html += studyCiteModalHTML(s);

  if(phaseVerify && s.lastExplain){
    html += `<div class="study-explain card"><div class="study-explain-t">刚才的讲解</div>`
      + `<div class="study-explain-b">${esc(s.lastExplain.text)}</div>`
      + `<div class="hint">按约定，${esc(tutorName)}会用上面的反问验证你是否接住。</div></div>`;
  }
  if(__studyUI.feedback){
    html += `<div class="study-feedback" role="status">${esc(__studyUI.feedback)}</div>`;
  }
  if(__studyUI.hint){
    html += `<div class="study-subhint" role="status">下一级提示：${esc(__studyUI.hint)}</div>`;
  }
  if(__studyUI.notice){
    html += `<div class="study-notice" role="status">${esc(__studyUI.notice)}</div>`;
  }
  if(busyHere){
    html += `<div class="study-loading" role="status">${exam ? "考官正在判分…" : esc(tutorName) + "正在判分…"}</div>`;
  }
  html += studyHintsHTML(s);
  /* P1-r2：费曼复述面板放在对话流末尾；练习不改知识点状态。 */
  html += studyTeachbackHTML(s);
  /* P0-r1：待补问退出输入区，收进对话流末尾；原答与补答入口都还在。 */
  if(Array.isArray(s.deferredSteps) && s.deferredSteps.length){
    html += `<details class="study-deferred"><summary>待补 ${s.deferredSteps.length} 问（原答已保留）</summary>`
      + s.deferredSteps.map(d => `<button type="button" class="btn ghost" onclick="studyResumeDeferred('${jq(d.kpId)}','${jq(d.stepId)}')">回「${esc(d.kpTitle || d.kpId)}」</button>`).join("")
      + `</details>`;
  }

  /* v10：习惯目标只走每日打卡，不渲染通用答题区（避免答一次就跳里程碑）。 */
  if(L.goalType === "habit"){
    html += studyHabitHTML(s, L);
    if(!compact) html += `<div class="study-foot">第 ${s.kpIndex + 1}/${scopeKps.length} 个里程碑 · 当前状态：${esc(ND_STUDY.STATE_LABELS[ND_STUDY.kpStateOf(s, kp.id, Date.now())] || "")}</div>`;
    html += `<div style="height:96px"></div>`;
    view.innerHTML = html;
    if(window.__scrollKeepEnd) window.__scrollKeepEnd(__kp);
    return;
  }

  const draft = studyDraftGet(s);
  const busy = busyHere;
  html += `</div>`; /* /study-live-chat */
  html += `<div class="study-live-compose">`;
  html += `<div class="study-answer"><textarea id="studyInput" rows="3" autocomplete="off" `
    + `placeholder="${exam ? "写下你的变式题答案，可多行" : "写下你的判断，可多行"}" ${busy ? "disabled " : ""}`
    + `oninput="__studyDraftSet(this.value);this.style.height='auto';this.style.height=Math.min(160,this.scrollHeight)+'px'" `
    + `onkeydown="if(!__studyUI.busy&&event.key==='Enter'&&(event.ctrlKey||event.metaKey)){event.preventDefault();studySubmit();}">${esc(draft)}</textarea>`
    + `<button class="btn" type="button" onclick="studySubmit()"${busy ? " disabled" : ""}>${busy ? "判定中…" : "提交"}</button></div>`;
  if(compact){
    /* 课内只有一个求助口：单层菜单，展开才出提示/举例/直接讲/先跳过/回原问。 */
    html += `<div class="study-acts study-acts-compact"><button class="btn ghost" type="button" `
      + `aria-expanded="${__studyUI.helpOpen ? "true" : "false"}" onclick="studyToggleHelp()"${busy ? " disabled" : ""}>求助</button></div>`;
    if(__studyUI.helpOpen){
      html += `<div class="study-helpmenu" role="group" aria-label="求助">`
        + `<button class="btn ghost" type="button" onclick="studyHint()"${busy || exam ? " disabled" : ""}>提示</button>`
        + `<button class="btn ghost" type="button" onclick="studyExample()"${busy || exam ? " disabled" : ""}>换个例子</button>`
        + `<button class="btn ghost" type="button" onclick="studyExplain()"${busy || exam ? " disabled" : ""}>直接讲</button>`
        + `<button class="btn ghost" type="button" onclick="studyTeachbackOpen()"${busy || exam ? " disabled" : ""}>讲给外行听</button>`
        + (exam ? "" : `<button class="btn ghost" type="button" onclick="studyDefer()"${busy ? " disabled" : ""}>先跳过</button>`)
        + (phaseVerify ? `<button class="btn ghost" type="button" onclick="studyReturnAsk()"${busy ? " disabled" : ""}>回原问</button>` : "")
        + `</div>`;
    }
  } else {
    /* 验证阶段也可以求助：按钮必须与 hint()/explain() 的实际能力一致。 */
    html += `<div class="study-acts"><button class="btn ghost" type="button" onclick="studyHint()"${busy || exam ? " disabled" : ""}>提示</button>`
      + `<button class="btn ghost" type="button" onclick="studyExplain()"${busy || exam ? " disabled" : ""}>直接讲</button>`
      + `<button class="btn ghost" type="button" onclick="studyTeachbackOpen()"${busy || exam ? " disabled" : ""}>讲给外行听</button>`
      + (exam ? "" : `<button class="btn ghost" type="button" onclick="studyDefer()"${busy ? " disabled" : ""}>先换下一问</button>`)
      + (phaseVerify ? `<button class="btn ghost" type="button" onclick="studyReturnAsk()"${busy ? " disabled" : ""}>回原问</button>` : "")
      + (L.goalType === "habit" ? "" : `<button class="btn ghost" type="button" onclick="studyTakeBreak()"${busy ? " disabled" : ""}>下课</button>`)
      + `</div>`;
  }
  if(!compact){
    html += `<div class="study-foot">${exam ? "考官变式题 · " + esc(exam.kpTitle) : "第 " + (s.kpIndex + 1) + "/" + scopeKps.length + " 课点 · 当前状态：" + esc(ND_STUDY.STATE_LABELS[ND_STUDY.kpStateOf(s, kp.id, Date.now())] || "")}`
      + `${!exam && ks.attempts ? " · 已作答 " + ks.attempts + " 次" : ""}`
      + (phaseVerify ? " · 讲解后验证（可求助）" : "") + `</div>`;
  }
  html += `</div></div>`; /* /study-live-compose /study-live */
  view.innerHTML = html;
  if(window.__scrollKeepEnd) window.__scrollKeepEnd(__kp);
  const chatNow = (typeof document !== "undefined" && document.getElementById) ? document.getElementById("studyChat") : null;
  if(chatNow){
    chatNow.scrollTop = __chatBottom ? chatNow.scrollHeight : __chatTop;
  }
  if(mode === "llm" && !s.completedAt && !exam) studyEnsureTutor(s);
  if(__studyUI.focus){
    __studyUI.focus = false;
    try{ const inp = document.getElementById("studyInput"); if(inp) inp.focus(); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  }
  try{ if(typeof studyExamMount === "function") studyExamMount(); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
}

function showStudy(){
  studyNavBegin();
  if(typeof ND_STUDY === "undefined" || typeof ND_STUDY_SVG === "undefined"){
    titleEl.textContent = "今日同修"; subEl.textContent = "";
    view.innerHTML = studyBackBtn("同修")
      + `<div class="empty">同修引擎未加载<br><span style="font-size:calc(12px * var(--fs))">请检查 index.html 的 rp/study.js / rp/study_visual.js / js/app_study.js</span></div>`;
    return;
  }
  __backAction = studyBackAction();
  document.body.classList.remove("chatmode", "immersive");
  /* 直接调用 showStudy 的旧入口（书架/世界/消息）也归到课堂路由，返回栈才一致。 */
  if(window.STUDY_NAV){
    window.STUDY_NAV.route = "classroom";
    if(!window.STUDY_NAV.parent) window.STUDY_NAV.parent = { route: "today", target: null };
  }
  const L = ND_STUDY.currentLesson();
  titleEl.textContent = "课堂";
  subEl.textContent = studyTutorName() + (L ? " · " + L.title : "");
  if(window.__scrollKeepReset) window.__scrollKeepReset();
  __studyUI.feedback = "";
  __studyUI.hint = "";
  __studyUI.notice = "";
  __studyUI.busy = false;
  __studyUI.busyTutor = false;
  __studyUI.tutorKey = "";
  __studyUI.tutorText = "";
  __studyUI.tutorSource = "";
  __studyUI.citeOpen = false;
  __studyUI.citeIndex = 0;
  __studyUI.kpMapOpen = false;
  __studyUI.toolsOpen = false;
  __studyUI.importing = false;
  __studyUI.importMsg = "";
  __studyUI.importTutor = "";
  __studyUI.tutorMsg = "";
  __studyUI.tutorMsgBad = false;
  __studyUI.extractMsg = "";
  __studyUI.extracting = false;
  __studyUI.preview = null;
  __studyUI.goalOpen = false;
  __studyUI.goalMsg = "";
  __studyUI.goalMsgBad = false;
  __studyUI.goalBusy = false;
  __studyUI.habitText = "";
  __studyUI.habitMsg = "";
  __studyUI.habitMsgBad = false;
  __studyUI.habitBusy = false;
  __studyUI.crewOpen = false;
  __studyUI.crewMsg = "";
  __studyUI.crewMsgBad = false;
  __studyUI.sparringKey = "";
  __studyUI.sparringText = "";
  __studyUI.sparringBusy = false;
  __studyUI.compact = true;
  __studyUI.helpOpen = false;
  __studyUI.teachOpen = false;
  __studyUI.teachBusy = false;
  __studyUI.teachDraft = "";
  __studyUI.teachFocus = "";
  __studyUI.teachResult = null;
  __studyUI.teachError = "";
  __studyUI.teachAttempt = "";
  __studyUI.mount = (__studyUI.mount || 0) + 1;
  renderStudy();
}

window.showStudy = showStudy;
window.studyShelfCardHTML = studyShelfCardHTML;
window.studySetMode = (mode)=>{
  __studyUI.mode = mode === "llm" ? "llm" : "script";
  try{ localStorage.setItem(__studyModeKey, __studyUI.mode); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  __studyUI.tutorKey = "";
  __studyUI.tutorText = "";
  __studyUI.tutorSource = "";
  __studyUI.notice = "";
  studyRefreshSurface();
};
/* v7：编组面板（主讲固定，其余从经典收录里选）。 */
window.studyCrewStart = ()=>{
  const s = (typeof ND_STUDY !== "undefined") ? ND_STUDY.load() : null;
  const g = studyCrew(s);
  __studyUI.crewOpen = true;
  __studyUI.crewMsg = "";
  __studyUI.crewMsgBad = false;
  __studyUI.crewDraft = {
    sparring: g && g.sparring ? studyCrewId(g.sparring) : "",
    examiner: g && g.examiner ? studyCrewId(g.examiner) : "",
    recorder: g && g.recorder ? studyCrewId(g.recorder) : ""
  };
  renderStudy();
};
window.studyCrewPick = (role, val)=>{
  if(role !== "sparring" && role !== "examiner" && role !== "recorder") return;
  __studyUI.crewDraft = __studyUI.crewDraft || {};
  __studyUI.crewDraft[role] = String(val || "");
  renderStudy();
};
window.studyCrewCancel = ()=>{
  __studyUI.crewOpen = false;
  __studyUI.crewMsg = "";
  __studyUI.crewMsgBad = false;
  renderStudy();
};
window.studyCrewSave = ()=>{
  if(typeof ND_STUDY === "undefined" || typeof ND_STUDY.setCrew !== "function") return;
  const d = __studyUI.crewDraft || {};
  let r = null;
  try{ r = ND_STUDY.setCrew({ sparring: d.sparring, examiner: d.examiner, recorder: d.recorder }); }
  catch(e){ console.warn('[fusheng]', e && e.message || e); }
  if(!r || !r.ok){
    __studyUI.crewOpen = true;
    __studyUI.crewMsg = (r && r.error) || "编组保存失败，请重试。";
    __studyUI.crewMsgBad = true;
    renderStudy();
    return;
  }
  __studyUI.crewOpen = false;
  __studyUI.sparringKey = "";
  __studyUI.sparringText = "";
  __studyUI.sparringBusy = false;
  __studyUI.crewMsgBad = !!(r.rejected && r.rejected.length);
  if(__studyUI.crewMsgBad)
    __studyUI.crewMsg = "这些角色已不在经典收录里，未写入：" + r.rejected.join("、") + "。";
  else if(!r.stored)
    __studyUI.crewMsg = r.classics ? "未选择额外角色，本课只有主讲。" : "暂无经典收录，本课只有主讲。";
  else
    __studyUI.crewMsg = "编组已保存：主讲 + " + [r.crew && r.crew.sparring ? "陪练" : "", r.crew && r.crew.examiner ? "考官" : "", r.crew && r.crew.recorder ? "记录员" : ""].filter(Boolean).join("、") + "。";
  renderStudy();
};
window.studyPickData = (id)=>{
  __studyUI.selected = String(id || "");
  renderStudy();
};
window.studyToggleForecast = ()=>{
  __studyUI.forecast = !__studyUI.forecast;
  renderStudy();
};
window.studyToggleDof = (mode)=>{
  __studyUI.dofMode = mode === "interaction" ? "interaction" : "factors";
  renderStudy();
};
window.studySubmit = async ()=>{
  if(typeof ND_STUDY === "undefined") return;
  const s0 = ND_STUDY.load();
  if(!s0) return;
  const runKey = studyRunKey(s0);
  if(__studyUI.busy && __studyUI.busyRun === runKey) return;
  const val = studyDraftGet(s0) || window.__studyDraft || "";
  if(!String(val).trim()){
    __studyUI.feedback = "先写一句你的答案，再提交。";
    renderStudy();
    return;
  }
  const mount = __studyUI.mount;
  __studyUI.busy = true;
  __studyUI.busyRun = runKey;
  __studyUI.feedback = "";
  __studyUI.hint = "";
  __studyUI.notice = "";
  renderStudy();
  let r = null;
  try{ r = await ND_STUDY.answer(val, Date.now(), { courseId: s0.lessonId, lessonRunId: s0.lessonRunId, timeoutMs: 30000 }); }
  catch(e){
    console.warn('[fusheng]', e && e.message || e);
    if(__studyUI.busyRun === runKey){ __studyUI.busy = false; __studyUI.busyRun = ""; }
    if(__studyUI.mount !== mount) return;
    __studyUI.feedback = "提交失败，请重试。";
    renderStudy();
    return;
  }
  if(__studyUI.busyRun === runKey){ __studyUI.busy = false; __studyUI.busyRun = ""; }
  if(__studyUI.mount !== mount) return;
  const nowS = ND_STUDY.load();
  if(!nowS || studyRunKey(nowS) !== runKey){
    /* A 课的结果迟到时，页面已经切到 B：只写 A 的存储，不污染当前显示。 */
    renderStudy();
    return;
  }
  if(r && r.busy){
    __studyUI.feedback = r.feedback || "正在判定上一个答案，请稍等。";
    renderStudy();
    return;
  }
  __studyUI.feedback = (r && r.feedback) || "";
  __studyUI.hint = (r && r.hint) || "";
  if(r && !r.stale && __studyUI.feedback){
    if(typeof studyReplyDispatch === "function") studyReplyDispatch(__studyUI.feedback, {
      speaker: (typeof studyTutorName === "function" ? studyTutorName() : "") || "导师",
      source: "study-feedback"
    });
  }
  studyDurableNotice(r);
  if(r && r.pendingJudge) studyNotice("原话已保存为待验证；这次不判错、不推进，可稍后重试。");
  if(r && r.llmFallback) studyNotice("LLM 判分暂不可用，已按规则判定。");
  if(!r || !r.stale) studyDraftClear(nowS);
  __studyUI.focus = true;
  renderStudy();
  /* 陪练只在答错/卡住后出现；异步生成，失败静默跳过。 */
  if(r && r.sparringNeeded) studyEnsureSparring(ND_STUDY.load(), r, val);
  /* v13：复盘是异步投递的，投递完刷新一次去向提示（不打断别的操作）。 */
  if(r && (r.complete || r.runComplete) && typeof ND_STUDY.reviewSettled === "function"){
    const reviewMount = __studyUI.mount;
    ND_STUDY.reviewSettled().then(()=>{
      const cur = ND_STUDY.load();
      if(__studyUI.mount === reviewMount && !studyBusyHere(cur) && cur && (cur.completedAt || cur.runCompletedAt)) renderStudy();
    }).catch(()=>{});
  }
};
window.studyDefer = ()=>{
  if(typeof ND_STUDY === "undefined" || !ND_STUDY.deferStudyStep) return;
  const s = ND_STUDY.load();
  if(studyBusyHere(s)) return;
  /* 本地口味：跳过当前这一问是负信号（只写本机偏好，不参与生成）。 */
  try{
    if(typeof prefRecordSkip === "function"){
      const L0 = ND_STUDY.currentLesson();
      const kps0 = (s && typeof ND_STUDY.runKpsOf === "function") ? ND_STUDY.runKpsOf(s) : [];
      const kp0 = kps0[s && s.kpIndex] || null;
      prefRecordSkip(L0, kp0 && kp0.title);
    }
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  let r = null;
  try{ r = ND_STUDY.deferStudyStep(s.lessonId, Date.now()); }catch(e){ console.warn('[fusheng]', e && e.message || e); return; }
  __studyUI.feedback = r.ok ? r.feedback : (r.error || "这一问不能换点。");
  __studyUI.hint = "";
  studyDraftClear(ND_STUDY.load());
  renderStudy();
};
window.studyReturnAsk = ()=>{
  if(typeof ND_STUDY === "undefined" || !ND_STUDY.returnToAsk) return;
  const s = ND_STUDY.load();
  let r = null;
  try{ r = ND_STUDY.returnToAsk(s.lessonId, Date.now()); }catch(e){ console.warn('[fusheng]', e && e.message || e); return; }
  __studyUI.feedback = r.ok ? "已回原问，刚才的讲解和提示都留着。" : (r.error || "");
  renderStudy();
};
window.studyResumeDeferred = (kpId, stepId)=>{
  if(typeof ND_STUDY === "undefined" || !ND_STUDY.resumeDeferredStep) return;
  const s = ND_STUDY.load();
  let r = null;
  try{ r = ND_STUDY.resumeDeferredStep(s.lessonId, kpId, stepId, Date.now()); }catch(e){ console.warn('[fusheng]', e && e.message || e); return; }
  __studyUI.feedback = r.ok ? "已回到待补的这一问，确认后再提交补答。" : (r.error || "");
  renderStudy();
};
window.studyHint = ()=>{
  if(typeof ND_STUDY === "undefined") return;
  const s = ND_STUDY.load();
  if(studyBusyHere(s)) return;
  let r = null;
  try{ r = ND_STUDY.hint(); }catch(e){ console.warn('[fusheng]', e && e.message || e); return; }
  __studyUI.feedback = r.ok ? (r.feedback + "：" + r.text) : r.text;
  __studyUI.hint = "";
  __studyUI.focus = true;
  studyDurableNotice(r);
  renderStudy();
};
window.studyExplain = ()=>{
  if(typeof ND_STUDY === "undefined") return;
  const s = ND_STUDY.load();
  if(studyBusyHere(s)) return;
  let r = null;
  try{ r = ND_STUDY.explain(); }catch(e){ console.warn('[fusheng]', e && e.message || e); return; }
  __studyUI.feedback = r.feedback || "";
  __studyUI.hint = "";
  __studyUI.notice = "";
  __studyUI.focus = true;
  studyDurableNotice(r);
  renderStudy();
};
/* v13：中途下课。只发课后复盘，不动课程进度；同一次课只发一轮。 */
window.studyTakeBreak = async ()=>{
  if(typeof ND_STUDY === "undefined" || typeof ND_STUDY.takeBreak !== "function") return;
  const s0 = ND_STUDY.load();
  const runKey = studyRunKey(s0);
  if(studyBusyHere(s0)) return;
  const mount = __studyUI.mount;
  __studyUI.busy = true;
  __studyUI.busyRun = runKey;
  __studyUI.notice = "";
  renderStudy();
  let r = null;
  try{ r = await ND_STUDY.takeBreak(); }
  catch(e){
    console.warn('[fusheng]', e && e.message || e);
    if(__studyUI.busyRun === runKey){ __studyUI.busy = false; __studyUI.busyRun = ""; }
    if(__studyUI.mount !== mount) return;
    __studyUI.notice = "下课处理失败，请重试。";
    renderStudy();
    return;
  }
  if(__studyUI.busyRun === runKey){ __studyUI.busy = false; __studyUI.busyRun = ""; }
  if(__studyUI.mount !== mount) return;
  const pausedText = r && r.paused ? "已保存暂停点，下次从原问题继续。" : "";
  if(r && r.status === "posted") __studyUI.notice = "已下课，复盘发到群聊了。" + pausedText;
  else if(r && r.skipped === "off") __studyUI.notice = "「课后群聊复盘」关着，这次只留课后卡。" + pausedText;
  else if(r && r.skipped === "no-group") __studyUI.notice = "这本书还没有群聊，复盘追问先留在课后卡里。" + pausedText;
  else if(r && r.skipped === "already") __studyUI.notice = "这一节已经下过课了，不重复发。" + pausedText;
  else if(r && r.reason === "habit") __studyUI.notice = "习惯目标没有课堂复盘。";
  else __studyUI.notice = "已下课。" + pausedText;
  studyDurableNotice(r);
  renderStudy();
};
window.studyContinueRemaining = ()=>{
  if(typeof ND_STUDY === "undefined" || typeof ND_STUDY.continueRemaining !== "function") return;
  const L = ND_STUDY.currentLesson();
  if(!L) return;
  let r = null;
  try{ r = ND_STUDY.continueRemaining(Date.now(), L.id); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  if(!r){ studyNotice("继续剩余知识点失败，请重试。"); renderStudy(); return; }
  __studyUI.feedback = ""; __studyUI.hint = ""; __studyUI.notice = "已开始下一段：" + ND_STUDY.runKpsOf(r).length + " 个知识点。";
  __studyUI.stepId = "";
  __studyUI.tutorKey = ""; __studyUI.tutorText = ""; __studyUI.tutorSource = "";
  __studyUI.focus = true;
  showStudy();
};
window.studyRestart = async ()=>{
  if(typeof ND_STUDY === "undefined" || __studyUI.busy) return;
  if(typeof uiConfirm !== "function") return;
  if(!(await uiConfirm("重学一遍", "清空本课进度与证据，从头再学一遍？", "清空"))) return;
  const old = ND_STUDY.load();
  ND_STUDY.reset();
  let resetInfo = null;
  try{ resetInfo = ND_STUDY.lastMaintenance ? ND_STUDY.lastMaintenance() : null; }catch(e){ resetInfo = null; }
  __studyUI.selected = ""; __studyUI.forecast = false; __studyUI.dofMode = "factors"; __studyUI.stepId = "";
  __studyUI.feedback = ""; __studyUI.hint = ""; __studyUI.notice = "";
  if(old) studyDraftClear(old);
  if(resetInfo && resetInfo.action === "reset" && !resetInfo.ok)
    __studyUI.notice = "重学已开始，但旧进度归档或删除未完全成功：" + (resetInfo.error || "本机存储异常") + "。请导出学习数据。";
  __studyUI.tutorKey = ""; __studyUI.tutorText = ""; __studyUI.tutorSource = "";
  __studyUI.habitText = ""; __studyUI.habitMsg = ""; __studyUI.habitBusy = false;
  showStudy();
};

/* ---------- v3：多课切换 / 导入 / 抽取确认 / 删除 ---------- */
window.studyOpenLesson = (id)=>{
  if(typeof ND_STUDY === "undefined") return;
  /* P0-r1：从书架/世界/消息点进来也走课堂路由，返回按来源回去。 */
  if(typeof openStudy === "function"){ openStudy("classroom", { courseId: String(id || "") }); return; }
  if(!ND_STUDY.setLesson(String(id || ""))) return;
  __studyUI.selected = ""; __studyUI.forecast = false; __studyUI.dofMode = "factors"; __studyUI.stepId = "";
  __studyUI.feedback = ""; __studyUI.hint = ""; __studyUI.notice = "";
  __studyUI.tutorKey = ""; __studyUI.tutorText = ""; __studyUI.tutorSource = "";
  __studyUI.sparringKey = ""; __studyUI.sparringText = ""; __studyUI.sparringBusy = false;
  __studyUI.habitText = ""; __studyUI.habitMsg = ""; __studyUI.habitBusy = false;
  showStudy();
};
/* epub 选择章节后：只换导入文本与建议标题，不写入课程（保存时才进 v3 管线）。 */
function studyImportSetChapter(sel){
  const book = __studyUI.importBook;
  if(!book || typeof ND_EPUB === "undefined") return null;
  const raw = String(sel == null ? "all" : sel);
  const all = raw === "all";
  const chapters = Array.isArray(book.chapters) ? book.chapters : [];
  const i = all ? -1 : Math.max(0, Math.min(chapters.length - 1, parseInt(raw, 10) || 0));
  const ch = all ? null : chapters[i];
  const text = all ? ND_EPUB.materialForBook(book) : ND_EPUB.materialForChapter(book, i);
  __studyUI.importChapter = all ? "all" : i;
  __studyUI.importText = String(text || "");
  if(__studyUI.importTitleAuto || !String(__studyUI.importTitle || "").trim()){
    __studyUI.importTitle = (String(book.title || "epub 教材") + (ch ? " · " + ch.title : "")).slice(0, 120);
    __studyUI.importTitleAuto = true;
  }
  return { all, index: i, chapter: ch, chars: all ? book.chars : (ch ? ch.chars : 0) };
}
function studyImportResetEpub(){
  __studyUI.importParseSeq = (__studyUI.importParseSeq || 0) + 1;
  __studyUI.importBook = null;
  __studyUI.importChapter = "all";
  __studyUI.importParsing = false;
}
function studyImportReadArrayBuffer(f){
  if(f && typeof f.arrayBuffer === "function") return Promise.resolve().then(()=>f.arrayBuffer());
  return new Promise((resolve, reject)=>{
    if(typeof FileReader === "undefined") return reject(new Error("文件读取不可用"));
    const fr = new FileReader();
    fr.onload = ()=>resolve(fr.result);
    fr.onerror = ()=>reject(new Error("文件读取失败"));
    fr.readAsArrayBuffer(f);
  });
}
function studyImportReadText(f){
  if(f && typeof f.text === "function") return Promise.resolve().then(()=>f.text());
  return new Promise((resolve, reject)=>{
    if(typeof FileReader === "undefined") return reject(new Error("文件读取不可用"));
    const fr = new FileReader();
    fr.onload = ()=>resolve(fr.result);
    fr.onerror = ()=>reject(new Error("文件读取失败"));
    fr.readAsText(f, "utf-8");
  });
}

window.studyImportStart = ()=>{
  studyImportResetEpub();
  __studyUI.goalOpen = false;
  __studyUI.goalMsg = "";
  __studyUI.importing = true;
  __studyUI.importTutor = "";
  __studyUI.importMsg = "";
  __studyUI.importMsgBad = false;
  __studyUI.importBusy = false;
  window.__backAction = ()=>{ window.studyCancelImport(); return true; };
  renderStudy();
};
window.studyImportCancel = ()=>{
  if(__studyUI.importBusy) return;
  studyImportResetEpub();
  __studyUI.importing = false;
  __studyUI.importMsg = "";
  window.studyCancelImport();
};
window.studyImportPickChapter = (v)=>{
  const book = __studyUI.importBook;
  if(!book) return;
  const max = studyImportMaxChars();
  const raw = String(v == null ? "all" : v);
  if(raw === "all" && book.chars > max){
    __studyUI.importMsg = `整本 ${book.chars} 字，超过单次导入上限 ${max} 字；请选择单章导入。`;
    __studyUI.importMsgBad = true;
    renderStudy();
    return;
  }
  const r = studyImportSetChapter(raw);
  if(!r){ renderStudy(); return; }
  if(r.chars > max){
    __studyUI.importMsg = `这一章 ${r.chars} 字，超过单次导入上限 ${max} 字；请先拆分章节内容。`;
    __studyUI.importMsgBad = true;
  } else {
    __studyUI.importMsg = r.all
      ? `已选全文：${book.chapters.length} 章，共 ${r.chars} 字。`
      : `已选第 ${r.index + 1} 章「${r.chapter.title}」：${r.chars} 字。`;
    __studyUI.importMsgBad = false;
  }
  renderStudy();
};
window.studyImportFile = (ev)=>{
  const f = ev && ev.target && ev.target.files && ev.target.files[0];
  if(!f) return Promise.resolve();
  const name = String(f.name || "");
  const epub = /\.epub$/i.test(name);
  if(/\.pdf$/i.test(name)){
    __studyUI.importMsg = "PDF 暂不支持：纯前端无法可靠读取文本层。请先转成 .txt / .md 或 .epub 后再导入。";
    __studyUI.importMsgBad = true;
    renderStudy();
    return Promise.resolve();
  }
  if(!epub && !/\.(md|txt)$/i.test(name)){
    __studyUI.importMsg = "只支持 .md / .txt / .epub 文件。";
    __studyUI.importMsgBad = true;
    renderStudy();
    return Promise.resolve();
  }
  const maxBytes = studyImportMaxBytes();
  if(f.size > maxBytes){
    __studyUI.importMsg = `文件过大（超过 ${Math.round(maxBytes / 1024 / 1024)} MB），请先拆分。`;
    __studyUI.importMsgBad = true;
    renderStudy();
    return Promise.resolve();
  }
  if(!epub){
    studyImportResetEpub();
    const done = (text)=>{
      __studyUI.importText = String(text == null ? "" : text);
      __studyUI.importFileName = name;
      if(!String(__studyUI.importTitle || "").trim()){
        __studyUI.importTitle = name.replace(/\.(md|txt)$/i, "").slice(0, 120);
        __studyUI.importTitleAuto = true;
      }
      __studyUI.importMsg = "";
      __studyUI.importMsgBad = false;
      renderStudy();
    };
    const fail = ()=> {
      __studyUI.importMsg = "文件读取失败，请重试或直接粘贴文本。";
      __studyUI.importMsgBad = true;
      renderStudy();
    };
    return studyImportReadText(f).then(done).catch(e=>{ console.warn('[fusheng]', e && e.message || e); fail(); });
  }

  /* epub：解析期间显示已读章节数；失败只报错，不建课。 */
  if(typeof ND_EPUB === "undefined" || typeof ND_EPUB.parse !== "function"){
    __studyUI.importMsg = "epub 解析模块未加载，请刷新页面后重试。";
    __studyUI.importMsgBad = true;
    renderStudy();
    return Promise.resolve();
  }
  studyImportResetEpub();
  const seq = __studyUI.importParseSeq;
  const mount = __studyUI.mount;
  __studyUI.importParsing = true;
  __studyUI.importFileName = name;
  __studyUI.importText = "";
  __studyUI.importMsg = "正在解析 epub…";
  __studyUI.importMsgBad = false;
  renderStudy();
  const alive = ()=>seq === __studyUI.importParseSeq && __studyUI.importParsing;
  const onProgress = (p)=>{
    if(!alive()) return;
    if(p.done !== p.total && p.done > 20 && p.done % 5 !== 0) return;
    __studyUI.importMsg = `正在解析 epub：${p.done}/${p.total} 章…`;
    if(__studyUI.mount === mount) renderStudy();
  };
  return studyImportReadArrayBuffer(f)
    .then(buf=>ND_EPUB.parse(buf, { onProgress }))
    .then(r=>{
      if(!alive()) return;
      __studyUI.importParsing = false;
      if(!r || !r.ok){
        __studyUI.importBook = null;
        __studyUI.importText = "";
        __studyUI.importChapter = "all";
        __studyUI.importMsg = (r && r.error) || "epub 解析失败，请检查文件。";
        __studyUI.importMsgBad = true;
        renderStudy();
        return;
      }
      const book = r.book;
      const max = studyImportMaxChars();
      let sel = "all";
      if(book.chars > max){
        const fit = book.chapters.findIndex(c=>c.chars <= max);
        sel = fit >= 0 ? fit : 0;
      }
      __studyUI.importBook = book;
      __studyUI.importTitleAuto = !String(__studyUI.importTitle || "").trim();
      const picked = studyImportSetChapter(sel);
      const over = !!(picked && picked.chars > max);
      __studyUI.importMsg = book.chars > max
        ? `已解析《${book.title}》共 ${book.chapters.length} 章、${book.chars} 字；整本超过单次导入上限 ${max} 字，已选${sel === "all" ? "全文" : "第 " + (sel + 1) + " 章"}，请按章导入。`
        : `已解析《${book.title}》共 ${book.chapters.length} 章、${book.chars} 字，可整本导入。`;
      __studyUI.importMsgBad = over;
      renderStudy();
    })
    .catch(e=>{
      if(!alive()) return;
      __studyUI.importParsing = false;
      __studyUI.importBook = null;
      __studyUI.importText = "";
      __studyUI.importChapter = "all";
      __studyUI.importMsg = "epub 读取失败：" + (e && e.message || "请重试。");
      __studyUI.importMsgBad = true;
      renderStudy();
    });
};
window.studyImportSave = ()=>{
  if(typeof ND_STUDY === "undefined" || __studyUI.importBusy || __studyUI.importParsing) return;
  __studyUI.importBusy = true;
  __studyUI.importMsg = "";
  renderStudy();
  let r = null;
  try{
    r = ND_STUDY.importCourse({
      title: __studyUI.importTitle,
      text: __studyUI.importText,
      fileName: __studyUI.importFileName,
      sourceType: __studyUI.importFileName ? "file" : "paste",
      tutor: __studyUI.importTutor
    });
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  __studyUI.importBusy = false;
  if(!r || !r.ok){
    __studyUI.importMsg = (r && r.error) || "导入失败，请重试。";
    __studyUI.importMsgBad = true;
    renderStudy();
    return;
  }
  __studyUI.importing = false;
  __studyUI.importTitle = "";
  __studyUI.importText = "";
  __studyUI.importFileName = "";
  __studyUI.importMsg = "";
  __studyUI.importTutor = "";
  __studyUI.section = "all";
  __studyUI.importTitleAuto = true;
  studyImportResetEpub();
  ND_STUDY.setLesson(r.course.id);
  /* 导入成功先回课程详情：开新节/继续由用户点，不在导入后自动开课。 */
  if(typeof openStudy === "function"){ openStudy("course", { courseId: r.course.id }); return; }
  showStudy();
};
window.studySetSection = (v)=>{
  __studyUI.section = String(v || "all");
  __studyUI.extractMsg = "";
  renderStudy();
};
window.studyExtract = async ()=>{
  if(typeof ND_STUDY === "undefined" || __studyUI.extracting) return;
  const L = ND_STUDY.currentLesson();
  if(!L || (L.kps && L.kps.length)) return;
  const mount = __studyUI.mount;
  __studyUI.extracting = true;
  __studyUI.extractMsg = "";
  __studyUI.extractMsgBad = false;
  __studyUI.preview = null;
  renderStudy();
  let r = null;
  try{ r = await ND_STUDY.extractKnowledge(L.id, __studyUI.section || "all"); }
  catch(e){ console.warn('[fusheng]', e && e.message || e); }
  if(__studyUI.mount !== mount) return;
  __studyUI.extracting = false;
  if(!r || !r.ok){
    __studyUI.extractMsg = (r && r.error) || "抽取失败，请稍后重试。";
    __studyUI.extractMsgBad = true;
    renderStudy();
    return;
  }
  __studyUI.preview = {
    courseId: L.id,
    section: __studyUI.section || "all",
    items: r.items,
    dropped: r.dropped,
    failed: r.failed,
    model: r.model
  };
  __studyUI.extractMsg = "";
  renderStudy();
};
window.studyCancelPreview = ()=>{
  const p = __studyUI.preview;
  if(p && p.fromCoread){
    const ui = __studyCoReadUI;
    try{ if(ui.courseId) ND_STUDY.deleteCourse(ui.courseId); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
    ui.preview = null;
    ui.courseId = "";
    ui.busy = false;
    ui.msg = "";
    __studyUI.preview = null;
    __studyUI.extractMsg = "";
    renderStudyCoRead();
    return;
  }
  __studyUI.preview = null;
  __studyUI.extractMsg = "";
  renderStudy();
};
window.studyConfirmExtract = ()=>{
  if(typeof ND_STUDY === "undefined" || !__studyUI.preview) return;
  const p = __studyUI.preview;
  let r = null;
  try{ r = ND_STUDY.applyExtraction(p.courseId, p.items, p); }
  catch(e){ console.warn('[fusheng]', e && e.message || e); }
  if(!r || !r.ok){
    if(p.fromCoread){
      const ui = __studyCoReadUI;
      ui.busy = false;
      ui.error = (r && r.error) || "成课失败，请重试。";
      renderStudyCoRead();
      return;
    }
    __studyUI.extractMsg = (r && r.error) || "成课失败，请重试。";
    __studyUI.extractMsgBad = true;
    renderStudy();
    return;
  }
  __studyUI.preview = null;
  __studyUI.extractMsg = "";
  if(p.fromCoread){
    __studyCoReadUI.active = false;
    __studyCoReadUI.preview = null;
    __studyCoReadUI.busy = false;
  }
  ND_STUDY.setLesson(r.course.id);
  if(typeof openStudy === "function"){ openStudy("course", { courseId: r.course.id }); return; }
  showStudy();
};
window.studyDeleteCourse = async (id)=>{
  if(typeof ND_STUDY === "undefined") return;
  const L = ND_STUDY.lessonById(String(id || ""));
  if(!L || L.builtin) return;
  if(typeof uiConfirm !== "function") return;
  if(!(await uiConfirm("删除课程", "删除课程「" + esc(L.title) + "」及其本机进度？教材原文会一并删除。", "删除"))) return;
  const r = ND_STUDY.deleteCourse(L.id);
  if(!r.ok){
    __studyUI.extractMsg = r.error || "删除失败。";
    __studyUI.extractMsgBad = true;
    studyNotice(r.error || "删除失败。");
    renderStudy();
    return;
  }
  if(typeof openStudy === "function"){ openStudy("courses"); return; }
  showStudy();
};

/* ---------- 同修 · 结业考核（RP_STUDY_EXAM，本地自动判分） ---------- */
function studyExamMount(){
  if(typeof RP_STUDY_EXAM === "undefined" || !RP_STUDY_EXAM) return;
  if(typeof ND_STUDY === "undefined") return;
  const host = (typeof view !== "undefined" && view) ? view : document.getElementById("view");
  if(!host || host.querySelector && host.querySelector("#studyExamBar")) return;
  const L = ND_STUDY.currentLesson();
  if(!L || !L.kps || !L.kps.length) return;
  const st = RP_STUDY_EXAM.getStats(L.id) || { best: 0, attempts: 0, passed: false };
  const bar = document.createElement("div");
  bar.id = "studyExamBar";
  bar.style.cssText = "display:flex;align-items:center;gap:10px;margin:8px 12px 4px;flex-wrap:wrap";
  const b = document.createElement("button");
  b.id = "studyExamOpen";
  b.className = "btn";
  b.textContent = "📝 结业考核";
  b.style.cssText = "padding:7px 12px;border-radius:10px;border:1px solid var(--gold-soft,#b79a63);background:transparent;color:inherit;font-size:calc(13px * var(--fs));cursor:pointer";
  const t = document.createElement("span");
  t.textContent = (st.passed ? "🎖 已结业" : "本地试卷") + (st.attempts ? " · 最好 " + st.best + " 分" : " · 未考");
  t.style.cssText = "font-size:calc(12px * var(--fs));opacity:.75";
  b.addEventListener("click", ()=>studyExamOpen(L));
  bar.appendChild(b); bar.appendChild(t);
  try{ host.insertBefore(bar, host.firstChild); }catch(e){}
}
function studyExamOpen(L){
  if(typeof RP_STUDY_EXAM === "undefined") return;
  let old = document.getElementById("studyExamOverlay");
  if(old && old.parentNode) old.parentNode.removeChild(old);
  const exam = RP_STUDY_EXAM.buildExam(L, { max: 6 });
  const ov = document.createElement("div");
  ov.id = "studyExamOverlay";
  ov.style.cssText = "position:fixed;inset:0;z-index:9999;background:rgba(0,0,0,.45);display:flex;align-items:flex-start;justify-content:center;padding:18px;overflow:auto";
  const p = document.createElement("div");
  p.style.cssText = "width:min(680px,100%);max-height:92vh;overflow:auto;background:var(--panel,#faf7f0);color:inherit;border-radius:14px;padding:16px 16px 20px;box-shadow:0 10px 40px rgba(0,0,0,.3)";
  const h = document.createElement("div");
  h.textContent = "📝 " + (exam.title || "同修") + " · 结业考核";
  h.style.cssText = "font-weight:700;font-size:calc(17px * var(--fs));margin-bottom:4px";
  const sub = document.createElement("div");
  sub.textContent = "本地试卷 · " + exam.questions.length + " 题 · 60% 及格 · 不联网、不调模型";
  sub.style.cssText = "font-size:calc(12px * var(--fs));opacity:.7;margin-bottom:10px";
  p.appendChild(h); p.appendChild(sub);
  const inputs = [];
  exam.questions.forEach((q, i)=>{
    const card = document.createElement("div");
    card.style.cssText = "margin:10px 0;padding:10px;border-radius:10px;background:rgba(0,0,0,.035)";
    const qt = document.createElement("div");
    qt.textContent = (i + 1) + ". " + q.prompt;
    qt.style.cssText = "white-space:pre-wrap;font-size:calc(14px * var(--fs));margin-bottom:6px";
    const inp = document.createElement("input");
    inp.type = "text";
    inp.dataset.qid = q.id;
    inp.placeholder = q.kind === "number" ? "填数字（正负号保留）" : "用自己的话回答";
    inp.style.cssText = "width:100%;box-sizing:border-box;padding:8px;border-radius:8px;border:1px solid rgba(0,0,0,.18);font-size:calc(14px * var(--fs))";
    card.appendChild(qt); card.appendChild(inp); p.appendChild(card);
    inputs.push(inp);
  });
  const foot = document.createElement("div");
  foot.style.cssText = "display:flex;gap:8px;align-items:center;margin-top:12px;flex-wrap:wrap";
  const subBtn = document.createElement("button");
  subBtn.id = "studyExamSubmit"; subBtn.textContent = "交卷";
  subBtn.style.cssText = "padding:8px 16px;border-radius:10px;border:1px solid var(--gold-soft,#b79a63);background:var(--gold-soft,#b79a63);color:#222;font-weight:700;cursor:pointer";
  const closeBtn = document.createElement("button");
  closeBtn.id = "studyExamClose"; closeBtn.textContent = "关闭";
  closeBtn.style.cssText = "padding:8px 14px;border-radius:10px;border:1px solid rgba(0,0,0,.2);background:transparent;color:inherit;cursor:pointer";
  const msg = document.createElement("span");
  msg.id = "studyExamMsg";
  msg.style.cssText = "font-size:calc(13px * var(--fs));margin-left:auto";
  foot.appendChild(subBtn); foot.appendChild(closeBtn); foot.appendChild(msg); p.appendChild(foot);
  const res = document.createElement("div");
  res.id = "studyExamResult";
  res.style.cssText = "margin-top:12px";
  p.appendChild(res);
  ov.appendChild(p);
  document.body.appendChild(ov);
  const close = ()=>{ if(ov.parentNode) ov.parentNode.removeChild(ov); try{ renderStudy(); }catch(e){} };
  closeBtn.addEventListener("click", close);
  ov.addEventListener("click", (e)=>{ if(e.target === ov) close(); });
  subBtn.addEventListener("click", ()=>{
    const ans = {}; inputs.forEach(x => ans[x.dataset.qid] = x.value);
    const r = RP_STUDY_EXAM.grade(exam, ans);
    const saved = RP_STUDY_EXAM.recordAttempt?.(exam, r)?.persisted === true;
    const score = r.passed ? "及格 · " + r.percent + " 分" : r.percent + " 分（未及格）";
    msg.textContent = (saved && r.passed ? "🎖 " : "") + score + (saved ? "" : " · 成绩保存失败，请重新交卷");
    msg.style.color = saved && r.passed ? "#2e7d32" : "#b23a2e";
    res.textContent = "";
    r.details.forEach((d, i)=>{
      const row = document.createElement("div");
      row.style.cssText = "margin:8px 0;padding:6px 0;border-top:1px solid rgba(0,0,0,.1);font-size:calc(13px * var(--fs))";
      const mark = document.createElement("span");
      mark.textContent = (d.ok ? "✅ " : "❌ ") + (i + 1) + ". ";
      const txt = document.createElement("span");
      txt.textContent = (d.ok ? "" : (d.note || "答错")) + (d.ok ? d.prompt : "") ;
      row.appendChild(mark); row.appendChild(txt);
      if(!d.ok){
        const exp = document.createElement("div");
        exp.textContent = d.correctHint + (d.explain ? "\n解析：" + d.explain : "");
        exp.style.cssText = "white-space:pre-wrap;opacity:.82;margin:4px 0 0 18px";
        row.appendChild(exp);
      }
      res.appendChild(row);
    });
  });
}
