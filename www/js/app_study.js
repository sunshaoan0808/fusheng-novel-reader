/* 浮生 · app 分段 24：同修课（2026-12-11 v2：LLM 主讲与判分）。
 * 导师提问气泡 + SVG 图示常驻 + 输入/提示/直接讲 + KP 进度。
 * 引擎与图示在 rp/study.js、rp/study_visual.js；本文件只做页面与书架入口。
 * 「脚本 / LLM 主讲」切换：有 chat 用途配置默认 LLM，否则脚本。
 * 所有用户输入与 LLM 输出都经 esc 进 DOM；判分/生成期间加载态且防重复提交。 */
"use strict";

var __studyModeKey = "nd_study_mode";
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
  busyTutor: false,
  tutorKey: "",
  tutorText: "",
  tutorSource: "",
  mount: 0,
  /* v3：课程管理 / 教材导入 / 知识点抽取预览 */
  importing: false,
  importTitle: "",
  importText: "",
  importFileName: "",
  importMsg: "",
  importMsgBad: false,
  importBusy: false,
  extracting: false,
  extractMsg: "",
  extractMsgBad: false,
  preview: null,
  previewMsg: "",
  section: "all"
};
window.__studyDraft = "";
window.__studyUI = __studyUI;
/* v4 复习闪卡页状态：一轮复习在进入页面时快照当时到期的卡，自评后不重排。 */
var __studyReviewUI = {
  cards: [],
  index: 0,
  flipped: false,
  stats: { remember: 0, fuzzy: 0, forgot: 0 },
  total: 0,
  done: false,
  error: "",
  mount: 0
};
window.__studyReviewUI = __studyReviewUI;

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
function studyModeHTML(){
  const st = studyLLMStatus();
  const mode = studyMode();
  return `<div class="study-mode">`
    + `<div class="study-tgs" role="group" aria-label="主讲模式">`
    + `<button type="button" class="study-tg${mode === "script" ? " on" : ""}" onclick="studySetMode('script')">脚本</button>`
    + `<button type="button" class="study-tg${mode === "llm" ? " on" : ""}" onclick="studySetMode('llm')"`
    + `${st.ready ? "" : ` disabled title="未配置 chat 用途的 LLM"`}>LLM 主讲</button></div>`
    + `<div class="study-model">${st.ready ? "当前模型：" + esc(st.model) : "未配置 LLM · 使用脚本台词"}</div>`
    + `</div>`;
}

/* 课程状态一句话：书架与课程列表共用。 */
function studyCourseLine(c){
  if(!c) return "";
  if(c.status === "raw") return "讲义已导入 · 待抽取知识点";
  if(c.completed) return "已学完 " + c.done + "/" + c.total + " · 待复习 " + c.due + " 张";
  if(c.done > 0) return "进行中 " + c.done + "/" + c.total + " · 待复习 " + c.due + " 张";
  return "未开课 · " + c.kps + " 个知识点";
}

/* 书架顶部「今日同修」聚合卡：到期复习 / 未完成课程 / 本周学习天数 / 已掌握知识点，
 * 下列全部课程与各自进度（只读，不自动开课）。数字全部来自 ND_STUDY 的真实存储。 */
function studyShelfCardHTML(){
  if(typeof ND_STUDY === "undefined" || typeof ND_STUDY_SVG === "undefined") return "";
  let list = [];
  try{ list = ND_STUDY.lessons(); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  if(!list.length) return "";
  const tutor = studyTutorName();
  let today = null;
  try{ if(typeof ND_STUDY.todayStudy === "function") today = ND_STUDY.todayStudy(); }
  catch(e){ console.warn('[fusheng]', e && e.message || e); }
  let h = `<div class="study-today" aria-label="今日同修聚合">`
    + `<div class="study-today-h"><span class="study-today-t">今日同修</span>`
    + `<span class="study-today-by">${esc(tutor)}</span></div>`;
  if(today){
    if(today.due > 0){
      h += `<button type="button" class="study-today-due" onclick="showStudyReview()" aria-label="到期复习 ${today.due} 张，进入复习闪卡">`
        + `<span class="study-today-n">到期复习 ${today.due} 张</span><span class="study-today-go" aria-hidden="true">进闪卡 ›</span></button>`;
    } else if(!today.unfinished){
      h += `<div class="study-today-ok">今日无待复习，去开新课</div>`;
    } else {
      h += `<div class="study-today-ok">今日无待复习</div>`;
    }
    if(today.unfinished){
      const uf = today.unfinished;
      h += `<button type="button" class="study-today-cont" onclick="studyOpenLesson('${jq(uf.id)}')">`
        + `<span class="study-today-c">继续：${esc(uf.title)} 第 ${uf.done}/${uf.total} 步</span>`
        + `<span class="study-today-go" aria-hidden="true">›</span></button>`;
    }
    h += `<div class="study-today-stats"><span>本周学习 ${today.weekDays} 天</span>`
      + `<span>已掌握 ${today.mastered} 个知识点</span></div>`;
  }
  h += `<div class="study-shelf-list">` + list.map(c => {
    const line = studyCourseLine(c);
    return `<button type="button" class="study-shelf" onclick="studyOpenLesson('${jq(c.id)}')" aria-label="今日同修：${esc(c.title)}，${esc(line)}">`
      + `<span class="study-shelf-ic" aria-hidden="true">${icon("lightbulb", 20)}</span>`
      + `<span class="study-shelf-txt"><span class="study-shelf-k">今日同修${c.builtin ? " · 内置" : " · 导入"}</span>`
      + `<span class="study-shelf-n">${esc(tutor)}陪你推「${esc(c.title)}」</span>`
      + `<span class="study-shelf-s">${esc(line)}</span>`
      + `<span class="study-shelf-bar" role="progressbar" aria-label="${esc(c.title)} 同修进度" aria-valuenow="${c.pct}" aria-valuemin="0" aria-valuemax="100"><i style="width:${c.pct}%"></i></span>`
      + `</span><span class="study-shelf-go" aria-hidden="true">›</span></button>`;
  }).join("") + `</div></div>`;
  return h;
}

function studyKpHTML(s){
  const L = ND_STUDY.currentLesson();
  const now = Date.now();
  let h = `<div class="study-kps" aria-label="知识点进度">`;
  L.kps.forEach((kp, i) => {
    const st = ND_STUDY.kpStateOf(s, kp.id, now);
    const label = ND_STUDY.STATE_LABELS[st] || st;
    const cls = st === "derived" ? "ok" : st === "review" ? "rev" :
      st === "stuck" ? "bad" : st === "hinted" ? "warn" : st === "asking" ? "on" : "";
    const cur = i === s.kpIndex && !s.completedAt;
    h += `<div class="study-kp ${cls}${cur ? " cur" : ""}" data-kp="${esc(kp.id)}">`
      + `<span class="study-kp-dot" aria-hidden="true">${i + 1}</span>`
      + `<span class="study-kp-t">${esc(kp.title)}</span>`
      + `<span class="study-kp-s">${esc(label)}</span></div>`;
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

/* 课程列表：切换/删除/导入入口。 */
function studyCoursesHTML(){
  let list = [];
  try{ list = ND_STUDY.lessons(); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  let h = `<div class="study-courses"><div class="study-courses-h"><span class="study-courses-t">同修课程（${list.length}）</span>`
    + `<button class="study-course-del" type="button" onclick="studyImportStart()">导入教材</button></div>`;
  list.forEach(c => {
    h += `<div class="study-course-row${c.current ? " cur" : ""}">`
      + `<button class="study-course-open" type="button" onclick="studyOpenLesson('${jq(c.id)}')">`
      + `<span class="study-course-title">${esc(c.title)}</span>`
      + `<span class="study-course-meta">${c.builtin ? "内置课 · " : "导入课 · "}${esc(studyCourseLine(c))}</span>`
      + `<span class="study-course-bar"><i style="width:${c.pct}%"></i></span></button>`;
    if(!c.builtin) h += `<button class="study-course-del" type="button" aria-label="删除课程 ${esc(c.title)}" onclick="studyDeleteCourse('${jq(c.id)}')">删除</button>`;
    h += `</div>`;
  });
  return h + `</div>`;
}

/* 教材导入表单：支持粘贴与 .md/.txt 文件；标题必填。 */
function studyImportPanelHTML(){
  const max = (typeof ND_STUDY !== "undefined" && ND_STUDY.IMPORT_MAX_CHARS) || 200000;
  const chunk = (typeof ND_STUDY !== "undefined" && ND_STUDY.CHUNK_MAX) || 4000;
  const busy = __studyUI.importBusy;
  return `<div class="study-import card"><h2 class="sec">导入教材</h2>`
    + `<div class="hint">粘贴正文或选择 .md/.txt。按 Markdown 标题/空行分段，单块上限 ${chunk} 字；单次导入上限 ${max} 字。</div>`
    + `<label for="studyImportTitle">教材标题</label>`
    + `<input id="studyImportTitle" type="text" autocomplete="off" maxlength="120" value="${esc(__studyUI.importTitle)}" oninput="__studyUI.importTitle=this.value" placeholder="例如：实验设计讲义">`
    + `<label for="studyImportText">教材正文</label>`
    + `<textarea id="studyImportText" oninput="__studyUI.importText=this.value" placeholder="把教材文本粘贴到这里…">${esc(__studyUI.importText)}</textarea>`
    + `<label for="studyImportFile">或选择文件（.md / .txt）</label>`
    + `<input id="studyImportFile" type="file" accept=".md,.txt,text/plain,text/markdown" onchange="studyImportFile(event)">`
    + (__studyUI.importFileName ? `<div class="hint">已选择：${esc(__studyUI.importFileName)}</div>` : "")
    + (__studyUI.importMsg ? `<div class="study-msg${__studyUI.importMsgBad ? " bad" : ""}" role="status">${esc(__studyUI.importMsg)}</div>` : "")
    + `<div class="study-import-acts"><button class="btn ghost" type="button" onclick="studyImportCancel()"${busy ? " disabled" : ""}>取消</button>`
    + `<button class="btn" type="button" onclick="studyImportSave()"${busy ? " disabled" : ""}>${busy ? "保存中…" : "保存教材"}</button></div></div>`;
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
  let h = `<div class="study-extract card"><h2 class="sec">${esc(L.title)}</h2>`
    + `<div class="hint">讲义已导入：${sections.length} 段、${L.charCount || 0} 字。知识点由 LLM 抽取，引文必须逐字出现在原文里，不合格项直接丢弃。</div>`
    + `<label for="studySection">抽取范围</label>`
    + `<select id="studySection" class="study-import-select" onchange="studySetSection(this.value)">`
    + `<option value="all"${sel === "all" ? " selected" : ""}>全文（${sections.length} 段）</option>`
    + sections.map(s => `<option value="${esc(s.id)}"${sel === s.id ? " selected" : ""}>${esc(s.title)}</option>`).join("")
    + `</select>`
    + `<div class="hint">${st.ready ? "当前模型：" + esc(st.model) : "未配置 chat 用途的 LLM；抽取会明确失败，不会生成假课。"}</div>`
    + (__studyUI.extractMsg ? `<div class="study-msg${__studyUI.extractMsgBad ? " bad" : ""}" role="status">${esc(__studyUI.extractMsg)}</div>` : "")
    + `<div class="study-import-acts"><button class="btn" type="button" onclick="studyExtract()"${__studyUI.extracting ? " disabled" : ""}>${__studyUI.extracting ? "抽取中…" : "抽取知识点"}</button></div>`
    + (preview ? studyPreviewHTML(preview) : "")
    + `</div>`;
  return h;
}

/* 当前知识点的原文引文卡（导入课带 quote）。 */
function studyQuoteHTML(s){
  const kp = ND_STUDY.currentKp(s);
  if(!kp || !kp.quote) return "";
  const L = ND_STUDY.lessonById(s.lessonId) || ND_STUDY.currentLesson();
  const src = kp.quoteSource || L.title;
  return `<div class="study-quote"><div class="study-quote-t">原文引文 · ${esc(src)}</div>`
    + `<div class="study-quote-b">「${esc(kp.quote)}」</div>`
    + `<div class="study-quote-s">出处：${esc(L.title)}</div></div>`;
}

function studyHintsHTML(s){
  const step = ND_STUDY.currentStep(s);
  const used = (s.kps[ND_STUDY.currentKp(s).id] || {}).hints || 0;
  if(!used) return "";
  return `<div class="study-hints"><div class="study-hints-t">提示阶梯</div>`
    + step.hints.slice(0, used).map((x, i) => `<div class="study-hint"><b>${i + 1}</b><span>${esc(x)}</span></div>`).join("")
    + `</div>`;
}

function studyDoneHTML(s){
  const card = ND_STUDY.afterCard(s) || {
    conclusion: (ND_STUDY.currentLesson() || {}).summary || "",
    stuckPoints: ["（课后卡数据缺失）"],
    nextPromise: "下次同修：再走一遍这一课。",
    kps: []
  };
  const revs = ND_STUDY.reviews(s);
  const next = ND_STUDY.nextReview(Date.now(), s);
  let h = `<div class="study-done card">`
    + `<div class="study-done-h">🎓 本课走完</div>`
    + `<div class="study-done-p">${esc(card.conclusion)}</div>`
    + `<h2 class="sec">推导结论</h2><div class="study-concl">${esc(card.conclusion)}</div>`
    + `<h2 class="sec">卡住点</h2><div class="study-stuck">`
    + card.stuckPoints.map(x => `<div class="kvline">${esc(x)}</div>`).join("")
    + `</div><h2 class="sec">下次约定</h2><div class="study-next">${esc(card.nextPromise)}</div>`
    + `<h2 class="sec">复习卡（${revs.length}）</h2>`;
  if(revs.length){
    h += revs.map(r => `<div class="study-rev"><span class="study-rev-k">${esc(r.kpTitle || r.kpId)}</span>`
      + `<span class="study-rev-v">第 ${r.interval} 天 · ${esc(r.status === "done" ? "已完成" : studyFmtDate(r.due))}</span></div>`).join("");
    if(next) h += `<div class="hint">最近一张：${esc(studyFmtDate(next.due))} 到期。到期后在书架进复习闪卡，按「记得 / 模糊 / 忘了」调整下一次间隔。</div>`;
  } else {
    h += `<div class="hint">暂无复习卡。</div>`;
  }
  h += `<div class="study-done-acts"><button class="btn ghost" type="button" onclick="setNav('product')">回到书架</button>`
    + `<button class="btn" type="button" onclick="studyRestart()">重学一遍</button></div>`
    + `<div class="hint">本次留下 ${s.evidence.length} 条答题证据（原话 + 判定 + 时间，只存在本机）。</div></div>`;
  return h;
}

/* LLM 主讲：进入新步骤/讲解反问时生成一次台词；失败回退脚本，不阻塞页面。 */
function studyEnsureTutor(s){
  if(typeof ND_STUDY === "undefined" || typeof ND_STUDY.tutorLine !== "function") return;
  if(studyMode() !== "llm" || __studyUI.busy || __studyUI.busyTutor || s.completedAt) return;
  const step = ND_STUDY.currentStep(s);
  const key = step.id + ":" + s.phase;
  if(__studyUI.tutorKey === key && __studyUI.tutorText) return;
  const mount = __studyUI.mount;
  __studyUI.busyTutor = true;
  renderStudy();
  Promise.resolve().then(() => ND_STUDY.tutorLine(s, undefined, { mode: "llm" })).then(r => {
    if(__studyUI.mount !== mount){ __studyUI.busyTutor = false; return; }
    const now = ND_STUDY.load();
    if(!now || now.completedAt){ __studyUI.busyTutor = false; return; }
    const nowKey = ND_STUDY.currentStep(now).id + ":" + now.phase;
    if(nowKey !== key){ __studyUI.busyTutor = false; return; }
    __studyUI.busyTutor = false;
    __studyUI.tutorKey = key;
    __studyUI.tutorText = r && r.text ? String(r.text) : "";
    __studyUI.tutorSource = (r && r.source) || "script";
    if(r && r.source === "llm") studyClearNotice("LLM 台词生成失败，已回退脚本台词。");
    if(r && r.fallback) studyNotice("LLM 台词生成失败，已回退脚本台词。");
    renderStudy();
  }).catch(e => {
    __studyUI.busyTutor = false;
    if(__studyUI.mount === mount){ studyNotice("LLM 台词生成失败，已回退脚本台词。"); renderStudy(); }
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
    + `<div class="study-review-tag">${esc(c.lessonTitle)} · ${esc(c.kpTitle)}</div>`
    + `<div class="study-review-q">${esc(c.question)}</div>`;
  if(!ui.flipped){
    h += `<div class="study-review-flip">点击卡片翻面看标准结论</div>`;
  } else {
    h += `<div class="study-review-back"><div class="study-review-l">标准结论</div>`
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
  if(ui.flipped){
    h += `<div class="study-review-acts" role="group" aria-label="复习自评，调整下次间隔">`
      + `<button type="button" class="btn study-grade ok" onclick="studyReviewGrade('remember')"><b>记得</b><span>间隔翻倍</span></button>`
      + `<button type="button" class="btn ghost study-grade" onclick="studyReviewGrade('fuzzy')"><b>模糊</b><span>再多一天</span></button>`
      + `<button type="button" class="btn danger study-grade" onclick="studyReviewGrade('forgot')"><b>忘了</b><span>重置 1 天</span></button></div>`;
  }
  if(ui.error) h += `<div class="study-msg bad" role="status">${esc(ui.error)}</div>`;
  return h;
}
function renderStudyReview(){
  const ui = __studyReviewUI;
  let h = `<button class="back" onclick="setNav('product')">${icon("back")} 返回书架</button>`;
  if(typeof ND_STUDY === "undefined" || typeof ND_STUDY.dueReviewCards !== "function"){
    view.innerHTML = h + `<div class="empty">同修引擎未加载<br><span style="font-size:calc(12px * var(--fs))">请检查 index.html 的 rp/study.js</span></div>`;
    return;
  }
  if(ui.done){
    h += `<div class="study-review card"><div class="study-review-h">本轮复习完成</div>`
      + `<div class="study-review-sum">共 ${ui.total} 张 · 记得 ${ui.stats.remember} · 模糊 ${ui.stats.fuzzy} · 忘了 ${ui.stats.forgot}</div>`
      + `<div class="hint">记得的卡间隔翻倍（上限 60 天）；模糊的再多一天；忘了的重置为 1 天后，知识点回到待复习。</div>`
      + `<div class="study-import-acts"><button class="btn ghost" type="button" onclick="studyReviewAgain()">再复习一轮</button>`
      + `<button class="btn" type="button" onclick="setNav('product')">返回书架</button></div></div>`;
  } else if(!ui.cards.length){
    h += `<div class="empty">暂无到期复习卡<br><span style="font-size:calc(12px * var(--fs))">今天没有需要复习的知识点，去书架开新课或等下一张到期。</span></div>`
      + `<div class="study-import-acts"><button class="btn ghost" type="button" onclick="setNav('product')">返回书架</button></div>`;
  } else {
    h += studyReviewCardHTML(ui.cards[ui.index], ui);
  }
  view.innerHTML = h;
}
function showStudyReview(){
  try{ __backAction = ()=>setNav("product"); }catch(e){ /* 分段/测试环境无全局 back */ }
  try{ if(typeof document !== "undefined" && document.body) document.body.classList.remove("chatmode", "immersive"); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  titleEl.textContent = "复习闪卡";
  subEl.textContent = studyTutorName() + " · 到期复习";
  if(window.__scrollKeepReset) window.__scrollKeepReset();
  let cards = [];
  try{ if(typeof ND_STUDY !== "undefined" && typeof ND_STUDY.dueReviewCards === "function") cards = ND_STUDY.dueReviewCards(Date.now()); }
  catch(e){ console.warn('[fusheng]', e && e.message || e); }
  __studyReviewUI.cards = cards;
  __studyReviewUI.index = 0;
  __studyReviewUI.flipped = false;
  __studyReviewUI.stats = { remember: 0, fuzzy: 0, forgot: 0 };
  __studyReviewUI.total = cards.length;
  __studyReviewUI.done = false;
  __studyReviewUI.error = "";
  __studyReviewUI.mount = (__studyReviewUI.mount || 0) + 1;
  renderStudyReview();
}
window.showStudyReview = showStudyReview;
window.studyReviewFlip = ()=>{
  if(!__studyReviewUI.cards.length || __studyReviewUI.done) return;
  __studyReviewUI.flipped = !__studyReviewUI.flipped;
  renderStudyReview();
};
window.studyReviewGrade = (grade)=>{
  const ui = __studyReviewUI;
  if(ui.done || !ui.cards.length) return;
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
  ui.error = "";
  if(ui.index >= ui.cards.length) ui.done = true;
  renderStudyReview();
};
window.studyReviewAgain = ()=>{
  __studyReviewUI.cards = [];
  try{ if(typeof ND_STUDY !== "undefined" && typeof ND_STUDY.dueReviewCards === "function") __studyReviewUI.cards = ND_STUDY.dueReviewCards(Date.now()); }
  catch(e){ console.warn('[fusheng]', e && e.message || e); }
  __studyReviewUI.index = 0;
  __studyReviewUI.flipped = false;
  __studyReviewUI.stats = { remember: 0, fuzzy: 0, forgot: 0 };
  __studyReviewUI.total = __studyReviewUI.cards.length;
  __studyReviewUI.done = false;
  __studyReviewUI.error = "";
  renderStudyReview();
};

function renderStudy(){
  if(typeof ND_STUDY === "undefined" || typeof ND_STUDY_SVG === "undefined"){
    view.innerHTML = `<div class="empty">同修引擎未加载<br><span style="font-size:calc(12px * var(--fs))">请检查 index.html 是否加载 rp/study.js 与 rp/study_visual.js</span></div>`;
    return;
  }
  const __kp = window.__scrollKeepBegin ? window.__scrollKeepBegin("study") : null;
  const L = ND_STUDY.currentLesson();
  const ready = !!(L && L.kps && L.kps.length);
  const s = ready ? ND_STUDY.resume() : null;
  if(ready && !s){
    view.innerHTML = `<button class="back" onclick="setNav('product')">${icon("back")} 返回书架</button>`
      + `<div class="empty">课程进度读取失败<br><span style="font-size:calc(12px * var(--fs))">请重试，或删除该课重新导入</span></div>`;
    return;
  }
  const mode = studyMode();
  const st = studyLLMStatus();
  const tutorName = studyTutorName();
  let html = `<button class="back" onclick="setNav('product')">${icon("back")} 返回书架</button>`;
  html += `<div class="study-head"><div class="study-title">${esc(L ? L.title : "今日同修")}</div>`
    + `<div class="study-meta">导师 ${esc(tutorName)}${ready ? " · 第 " + Math.min(s.kpIndex + 1, L.kps.length) + "/" + L.kps.length + " 课点" : " · 教材课程"}`
    + `${st.ready ? " · 模型 " + esc(st.model) : ""}</div></div>`;
  html += studyCoursesHTML();

  if(__studyUI.importing){
    html += studyImportPanelHTML();
    view.innerHTML = html;
    if(window.__scrollKeepEnd) window.__scrollKeepEnd(__kp);
    return;
  }
  if(!ready){
    html += studyExtractPanelHTML(L);
    view.innerHTML = html;
    if(window.__scrollKeepEnd) window.__scrollKeepEnd(__kp);
    return;
  }
  html += studyModeHTML();
  html += studyKpHTML(s);

  if(s.completedAt){
    html += studyDoneHTML(s);
    view.innerHTML = html;
    if(window.__scrollKeepEnd) window.__scrollKeepEnd(__kp);
    return;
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

  /* 图与问题同屏：图在上方常驻，答题区在下方 */
  const caption = step.visual === "map"
    ? "节点颜色表示掌握状态，连线是学习顺序。"
    : (__studyUI.selected && step.visual !== "dof" ? ((ND_STUDY_SVG.pointById(__studyUI.selected) || {}).label || "") : "点图上的数值点，看这一格在说什么。");
  html += `<div class="study-stage">`
    + `<div class="study-visual" id="study-visual">${studyVisualHTML(s)}</div>`
    + studyVisualControls(s)
    + `<div class="study-caption" id="studyCaption">${esc(caption)}</div>`
    + `</div>`;
  html += studyQuoteHTML(s);

  const tutorKey = step.id + ":" + s.phase;
  const tutorReady = mode === "llm" && __studyUI.tutorKey === tutorKey && !!__studyUI.tutorText;
  const tutorLoading = mode === "llm" && __studyUI.busyTutor && !tutorReady;
  const bubble = tutorReady ? esc(__studyUI.tutorText) : esc(prompt);
  html += `<div class="study-tutor"><div class="study-avatar" aria-hidden="true">${esc(String(tutorName || "吴").slice(0, 1))}</div>`
    + `<div class="study-bubble"><div class="study-tutor-n">${esc(tutorName)}</div>`
    + `<div class="study-q"${tutorLoading ? ' aria-busy="true"' : ""}>${tutorLoading ? "（正在斟酌台词…）" : bubble}</div></div></div>`;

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
  if(__studyUI.busy){
    html += `<div class="study-loading" role="status">${esc(tutorName)}正在判分…</div>`;
  }
  html += studyHintsHTML(s);

  const draft = __studyDraft || "";
  const busy = __studyUI.busy;
  html += `<div class="study-answer"><input id="studyInput" type="text" autocomplete="off" `
    + `placeholder="写下你的判断，不用写长" value="${esc(draft)}" ${busy ? "disabled " : ""}`
    + `oninput="__studyDraft=this.value" onkeydown="if(!__studyUI.busy&&event.key==='Enter'){event.preventDefault();studySubmit();}">`
    + `<button class="btn" type="button" onclick="studySubmit()"${busy ? " disabled" : ""}>${busy ? "判定中…" : "提交"}</button></div>`;
  html += `<div class="study-acts"><button class="btn ghost" type="button" onclick="studyHint()"${phaseVerify || busy ? " disabled" : ""}>提示</button>`
    + `<button class="btn ghost" type="button" onclick="studyExplain()"${phaseVerify || busy ? " disabled" : ""}>直接讲</button></div>`;
  html += `<div class="study-foot">第 ${s.kpIndex + 1} 课点 · 当前状态：${esc(ND_STUDY.STATE_LABELS[ND_STUDY.kpStateOf(s, kp.id, Date.now())] || "")}`
    + `${ks.attempts ? " · 已作答 " + ks.attempts + " 次" : ""}`
    + `${phaseVerify ? " · 讲解后验证" : ""}</div>`;
  html += `<div style="height:96px"></div>`;
  view.innerHTML = html;
  if(window.__scrollKeepEnd) window.__scrollKeepEnd(__kp);
  if(mode === "llm" && !s.completedAt) studyEnsureTutor(s);
  if(__studyUI.focus){
    __studyUI.focus = false;
    try{ const inp = document.getElementById("studyInput"); if(inp) inp.focus(); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  }
}

function showStudy(){
  if(typeof ND_STUDY === "undefined" || typeof ND_STUDY_SVG === "undefined"){
    titleEl.textContent = "今日同修"; subEl.textContent = "";
    view.innerHTML = `<button class="back" onclick="setNav('product')">${icon("back")} 返回书架</button>`
      + `<div class="empty">同修引擎未加载<br><span style="font-size:calc(12px * var(--fs))">请检查 index.html 的 rp/study.js / rp/study_visual.js / js/app_study.js</span></div>`;
    return;
  }
  __backAction = ()=>setNav("product");
  document.body.classList.remove("chatmode", "immersive");
  const L = ND_STUDY.currentLesson();
  titleEl.textContent = "今日同修";
  subEl.textContent = studyTutorName() + " · " + (L ? L.title : "");
  if(window.__scrollKeepReset) window.__scrollKeepReset();
  __studyUI.feedback = "";
  __studyUI.hint = "";
  __studyUI.notice = "";
  __studyUI.busy = false;
  __studyUI.busyTutor = false;
  __studyUI.tutorKey = "";
  __studyUI.tutorText = "";
  __studyUI.tutorSource = "";
  __studyUI.importing = false;
  __studyUI.importMsg = "";
  __studyUI.extractMsg = "";
  __studyUI.extracting = false;
  __studyUI.preview = null;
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
  if(typeof ND_STUDY === "undefined" || __studyUI.busy) return;
  const val = __studyDraft || "";
  if(!String(val).trim()){
    __studyUI.feedback = "先写一句你的答案，再提交。";
    renderStudy();
    return;
  }
  const mount = __studyUI.mount;
  __studyUI.busy = true;
  __studyUI.feedback = "";
  __studyUI.hint = "";
  __studyUI.notice = "";
  renderStudy();
  let r = null;
  try{ r = await ND_STUDY.answer(val); }
  catch(e){
    console.warn('[fusheng]', e && e.message || e);
    if(__studyUI.mount !== mount) return;
    __studyUI.busy = false;
    __studyUI.feedback = "提交失败，请重试。";
    renderStudy();
    return;
  }
  if(__studyUI.mount !== mount) return;
  __studyUI.busy = false;
  if(r && r.busy){
    __studyUI.feedback = r.feedback || "正在判定上一个答案，请稍等。";
    renderStudy();
    return;
  }
  __studyUI.feedback = (r && r.feedback) || "";
  __studyUI.hint = (r && r.hint) || "";
  if(r && r.llmFallback) studyNotice("LLM 判分暂不可用，已按规则判定。");
  __studyDraft = "";
  __studyUI.focus = true;
  renderStudy();
};
window.studyHint = ()=>{
  if(typeof ND_STUDY === "undefined" || __studyUI.busy) return;
  let r = null;
  try{ r = ND_STUDY.hint(); }catch(e){ console.warn('[fusheng]', e && e.message || e); return; }
  __studyUI.feedback = r.ok ? (r.feedback + "：" + r.text) : r.text;
  __studyUI.hint = "";
  __studyUI.focus = true;
  renderStudy();
};
window.studyExplain = ()=>{
  if(typeof ND_STUDY === "undefined" || __studyUI.busy) return;
  let r = null;
  try{ r = ND_STUDY.explain(); }catch(e){ console.warn('[fusheng]', e && e.message || e); return; }
  __studyUI.feedback = r.feedback || "";
  __studyUI.hint = "";
  __studyUI.notice = "";
  __studyUI.focus = true;
  renderStudy();
};
window.studyRestart = ()=>{
  if(typeof ND_STUDY === "undefined" || __studyUI.busy) return;
  try{ if(window.confirm && !window.confirm("清空本课进度与证据，从头再学一遍？")) return; }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  ND_STUDY.reset();
  __studyUI.selected = ""; __studyUI.forecast = false; __studyUI.dofMode = "factors"; __studyUI.stepId = "";
  __studyUI.feedback = ""; __studyUI.hint = ""; __studyUI.notice = ""; __studyDraft = "";
  __studyUI.tutorKey = ""; __studyUI.tutorText = ""; __studyUI.tutorSource = "";
  showStudy();
};

/* ---------- v3：多课切换 / 导入 / 抽取确认 / 删除 ---------- */
window.studyOpenLesson = (id)=>{
  if(typeof ND_STUDY === "undefined") return;
  if(!ND_STUDY.setLesson(String(id || ""))) return;
  __studyUI.selected = ""; __studyUI.forecast = false; __studyUI.dofMode = "factors"; __studyUI.stepId = "";
  __studyUI.feedback = ""; __studyUI.hint = ""; __studyUI.notice = ""; __studyDraft = "";
  __studyUI.tutorKey = ""; __studyUI.tutorText = ""; __studyUI.tutorSource = "";
  showStudy();
};
window.studyImportStart = ()=>{
  __studyUI.importing = true;
  __studyUI.importMsg = "";
  __studyUI.importMsgBad = false;
  __studyUI.importBusy = false;
  renderStudy();
};
window.studyImportCancel = ()=>{
  if(__studyUI.importBusy) return;
  __studyUI.importing = false;
  __studyUI.importMsg = "";
  renderStudy();
};
window.studyImportFile = (ev)=>{
  const f = ev && ev.target && ev.target.files && ev.target.files[0];
  if(!f) return;
  const name = String(f.name || "");
  if(!/\.(md|txt)$/i.test(name)){
    __studyUI.importMsg = "只支持 .md / .txt 文件。";
    __studyUI.importMsgBad = true;
    renderStudy();
    return;
  }
  if(f.size > 4 * 1024 * 1024){
    __studyUI.importMsg = "文件过大（超过 4 MB），请先拆分。";
    __studyUI.importMsgBad = true;
    renderStudy();
    return;
  }
  const done = (text)=>{
    __studyUI.importText = String(text == null ? "" : text);
    __studyUI.importFileName = name;
    if(!__studyUI.importTitle) __studyUI.importTitle = name.replace(/\.(md|txt)$/i, "").slice(0, 120);
    __studyUI.importMsg = "";
    __studyUI.importMsgBad = false;
    renderStudy();
  };
  const fail = ()=> {
    __studyUI.importMsg = "文件读取失败，请重试或直接粘贴文本。";
    __studyUI.importMsgBad = true;
    renderStudy();
  };
  try{
    if(typeof f.text === "function"){
      f.text().then(done).catch(fail);
    } else if(typeof FileReader !== "undefined"){
      const fr = new FileReader();
      fr.onload = ()=>done(fr.result);
      fr.onerror = fail;
      fr.readAsText(f, "utf-8");
    } else fail();
  }catch(e){ console.warn('[fusheng]', e && e.message || e); fail(); }
};
window.studyImportSave = ()=>{
  if(typeof ND_STUDY === "undefined" || __studyUI.importBusy) return;
  __studyUI.importBusy = true;
  __studyUI.importMsg = "";
  renderStudy();
  let r = null;
  try{
    r = ND_STUDY.importCourse({
      title: __studyUI.importTitle,
      text: __studyUI.importText,
      fileName: __studyUI.importFileName,
      sourceType: __studyUI.importFileName ? "file" : "paste"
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
  __studyUI.section = "all";
  ND_STUDY.setLesson(r.course.id);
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
    __studyUI.extractMsg = (r && r.error) || "成课失败，请重试。";
    __studyUI.extractMsgBad = true;
    renderStudy();
    return;
  }
  __studyUI.preview = null;
  __studyUI.extractMsg = "";
  ND_STUDY.setLesson(r.course.id);
  showStudy();
};
window.studyDeleteCourse = (id)=>{
  if(typeof ND_STUDY === "undefined") return;
  const L = ND_STUDY.lessonById(String(id || ""));
  if(!L || L.builtin) return;
  try{ if(window.confirm && !window.confirm("删除课程「" + L.title + "」及其本机进度？教材原文会一并删除。")) return; }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  const r = ND_STUDY.deleteCourse(L.id);
  if(!r.ok){
    __studyUI.extractMsg = r.error || "删除失败。";
    __studyUI.extractMsgBad = true;
    studyNotice(r.error || "删除失败。");
    renderStudy();
    return;
  }
  showStudy();
};
