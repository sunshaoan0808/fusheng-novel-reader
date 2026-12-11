/* 浮生 · app 分段 24：同修课（2026-12-11 新增，非迁移）。
 * 吴用陪学「DOE 交互作用」：导师提问气泡 + SVG 图示常驻 + 输入/提示/直接讲 + KP 进度。
 * 引擎与图示在 rp/study.js、rp/study_visual.js；本文件只做页面与书架入口。
 * 所有用户输入经 esc 进 DOM；v1 不接 LLM（引擎已留 setTutor 接口）。 */
"use strict";

var __studyUI = {
  selected: "",
  forecast: false,
  dofMode: "factors",
  stepId: "",
  feedback: "",
  focus: false
};
window.__studyDraft = "";
window.__studyUI = __studyUI;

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

/* 书架顶部「今日同修」卡：只读进度，不自动开课 */
function studyShelfCardHTML(){
  if(typeof ND_STUDY === "undefined" || typeof ND_STUDY_SVG === "undefined") return "";
  let s = null;
  try{ s = ND_STUDY.load(); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  const total = ND_STUDY.totalSteps();
  const p = s ? ND_STUDY.progress(s) : { done: 0, total: total, pct: 0 };
  const due = s ? ND_STUDY.reviewCount(Date.now(), s) : 0;
  let line;
  if(!s) line = "还没开课 · 3 个知识点，吴用陪你一步步推";
  else if(s.completedAt) line = "已学完 " + p.done + "/" + p.total + " · 待复习 " + due + " 张";
  else line = "进行中 " + p.done + "/" + p.total + " · 从第 " + (s.kpIndex + 1) + " 课点继续";
  return `<button type="button" class="study-shelf" onclick="showStudy()" aria-label="今日同修：${esc(ND_STUDY.LESSON.title)}，${esc(line)}">`
    + `<span class="study-shelf-ic" aria-hidden="true">${icon("lightbulb", 20)}</span>`
    + `<span class="study-shelf-txt"><span class="study-shelf-k">今日同修</span>`
    + `<span class="study-shelf-n">吴用陪你推「${esc(ND_STUDY.LESSON.title)}」</span>`
    + `<span class="study-shelf-s">${esc(line)}</span>`
    + `<span class="study-shelf-bar" role="progressbar" aria-label="同修进度" aria-valuenow="${p.pct}" aria-valuemin="0" aria-valuemax="100"><i style="width:${p.pct}%"></i></span>`
    + `</span><span class="study-shelf-go" aria-hidden="true">›</span></button>`;
}

function studyKpHTML(s){
  const L = ND_STUDY.LESSON;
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
  if(step.visual === "dof"){
    const m = __studyUI.dofMode;
    return `<div class="study-tgs" role="group" aria-label="自由度分配">`
      + `<button type="button" class="study-tg${m === "factors" ? " on" : ""}" onclick="studyToggleDof('factors')">4 因素放满</button>`
      + `<button type="button" class="study-tg${m === "interaction" ? " on" : ""}" onclick="studyToggleDof('interaction')">估 AB 交互</button></div>`;
  }
  return `<div class="study-tgs"><button type="button" class="study-tg${__studyUI.forecast ? " on" : ""}" onclick="studyToggleForecast()">`
    + `${__studyUI.forecast ? "隐藏" : "显示"}无交互预测</button></div>`;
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
    conclusion: ND_STUDY.LESSON.summary,
    stuckPoints: ["（课后卡数据缺失）"],
    nextPromise: "下次同修：再走一遍自由度分配。",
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
    if(next) h += `<div class="hint">最近一张：${esc(studyFmtDate(next.due))} 到期。答对后自动排下一次（1 → 3 → 7 天）。</div>`;
  } else {
    h += `<div class="hint">暂无复习卡。</div>`;
  }
  h += `<div class="study-done-acts"><button class="btn ghost" type="button" onclick="setNav('product')">回到书架</button>`
    + `<button class="btn" type="button" onclick="studyRestart()">重学一遍</button></div>`
    + `<div class="hint">本次留下 ${s.evidence.length} 条答题证据（原话 + 判定 + 时间，只存在本机）。</div></div>`;
  return h;
}

function renderStudy(){
  if(typeof ND_STUDY === "undefined" || typeof ND_STUDY_SVG === "undefined"){
    view.innerHTML = `<div class="empty">同修引擎未加载<br><span style="font-size:calc(12px * var(--fs))">请检查 index.html 是否加载 rp/study.js 与 rp/study_visual.js</span></div>`;
    return;
  }
  const __kp = window.__scrollKeepBegin ? window.__scrollKeepBegin("study") : null;
  const s = ND_STUDY.resume();
  const L = ND_STUDY.LESSON;
  let html = `<button class="back" onclick="setNav('product')">${icon("back")} 返回书架</button>`;
  html += `<div class="study-head"><div class="study-title">${esc(L.title)}</div>`
    + `<div class="study-meta">导师 ${esc(L.tutor)} · 第 ${Math.min(s.kpIndex + 1, L.kps.length)}/${L.kps.length} 课点</div></div>`;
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
  html += `<div class="study-stage">`
    + `<div class="study-visual" id="study-visual">${studyVisualHTML(s)}</div>`
    + studyVisualControls(s)
    + `<div class="study-caption" id="studyCaption">${__studyUI.selected && step.visual !== "dof" ? esc((ND_STUDY_SVG.pointById(__studyUI.selected) || {}).label || "") : "点图上的数值点，看这一格在说什么。"}</div>`
    + `</div>`;

  html += `<div class="study-tutor"><div class="study-avatar" aria-hidden="true">吴</div>`
    + `<div class="study-bubble"><div class="study-tutor-n">${esc(L.tutor)}</div>`
    + `<div class="study-q">${esc(prompt)}</div></div></div>`;

  if(phaseVerify && s.lastExplain){
    html += `<div class="study-explain card"><div class="study-explain-t">刚才的讲解</div>`
      + `<div class="study-explain-b">${esc(s.lastExplain.text)}</div>`
      + `<div class="hint">按约定，吴用会用上面的反问验证你是否接住。</div></div>`;
  }
  if(__studyUI.feedback){
    html += `<div class="study-feedback" role="status">${esc(__studyUI.feedback)}</div>`;
  }
  html += studyHintsHTML(s);

  const draft = __studyDraft || "";
  html += `<div class="study-answer"><input id="studyInput" type="text" autocomplete="off" `
    + `placeholder="写下你的判断，不用写长" value="${esc(draft)}" `
    + `oninput="__studyDraft=this.value" onkeydown="if(event.key==='Enter'){event.preventDefault();studySubmit();}">`
    + `<button class="btn" type="button" onclick="studySubmit()">提交</button></div>`;
  html += `<div class="study-acts"><button class="btn ghost" type="button" onclick="studyHint()"${phaseVerify ? " disabled" : ""}>提示</button>`
    + `<button class="btn ghost" type="button" onclick="studyExplain()"${phaseVerify ? " disabled" : ""}>直接讲</button></div>`;
  html += `<div class="study-foot">第 ${s.kpIndex + 1} 课点 · 当前状态：${esc(ND_STUDY.STATE_LABELS[ND_STUDY.kpStateOf(s, kp.id, Date.now())] || "")}`
    + `${ks.attempts ? " · 已作答 " + ks.attempts + " 次" : ""}`
    + `${phaseVerify ? " · 讲解后验证" : ""}</div>`;
  html += `<div style="height:96px"></div>`;
  view.innerHTML = html;
  if(window.__scrollKeepEnd) window.__scrollKeepEnd(__kp);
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
  titleEl.textContent = "今日同修";
  subEl.textContent = ND_STUDY.LESSON.tutor + " · " + ND_STUDY.LESSON.title;
  if(window.__scrollKeepReset) window.__scrollKeepReset();
  __studyUI.feedback = "";
  renderStudy();
}

window.showStudy = showStudy;
window.studyShelfCardHTML = studyShelfCardHTML;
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
window.studySubmit = ()=>{
  if(typeof ND_STUDY === "undefined") return;
  const val = __studyDraft || "";
  if(!String(val).trim()){
    __studyUI.feedback = "先写一句你的答案，再提交。";
    renderStudy();
    return;
  }
  let r = null;
  try{ r = ND_STUDY.answer(val); }
  catch(e){ console.warn('[fusheng]', e && e.message || e); __studyUI.feedback = "提交失败，请重试。"; renderStudy(); return; }
  __studyUI.feedback = r.feedback || "";
  __studyDraft = "";
  __studyUI.focus = true;
  renderStudy();
};
window.studyHint = ()=>{
  if(typeof ND_STUDY === "undefined") return;
  let r = null;
  try{ r = ND_STUDY.hint(); }catch(e){ console.warn('[fusheng]', e && e.message || e); return; }
  __studyUI.feedback = r.ok ? (r.feedback + "：" + r.text) : r.text;
  __studyUI.focus = true;
  renderStudy();
};
window.studyExplain = ()=>{
  if(typeof ND_STUDY === "undefined") return;
  let r = null;
  try{ r = ND_STUDY.explain(); }catch(e){ console.warn('[fusheng]', e && e.message || e); return; }
  __studyUI.feedback = r.feedback || "";
  __studyUI.focus = true;
  renderStudy();
};
window.studyRestart = ()=>{
  if(typeof ND_STUDY === "undefined") return;
  try{ if(window.confirm && !window.confirm("清空本课进度与证据，从头再学一遍？")) return; }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  ND_STUDY.reset();
  __studyUI.selected = ""; __studyUI.forecast = false; __studyUI.dofMode = "factors"; __studyUI.stepId = "";
  __studyUI.feedback = ""; __studyDraft = "";
  showStudy();
};
