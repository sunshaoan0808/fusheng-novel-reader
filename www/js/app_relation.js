/* 浮生 · app 分段 27：关系档案（角色页 Tab + 经典收录架入口）
 * 2026-12-12 新增（非迁移）：只读展示已有关系记忆（好感/约定/共同经历/学习记录），
 * 不新增采集、不写存储。数据聚合在 rp/relation_archive.js。 */
let REL_ARCHIVE = { runId: null, name: null, back: null };

function relNum(v, max) {
  var n = parseInt(v, 10);
  if (!isFinite(n)) n = 0;
  return Math.max(0, Math.min(max == null ? 100 : max, n));
}
function relBar(pct) {
  return `<div class="favbar" role="progressbar" aria-valuenow="${relNum(pct, 100)}" aria-valuemin="0" aria-valuemax="100">`
    + `<i style="width:${relNum(pct, 100)}%"></i></div>`;
}
function relFavorCard(a) {
  if (!a.favor) return "";
  var v = relNum(a.favor.value, 100);
  var lv = String(a.favor.levelName || "");
  return `<h2 class="sec">${icon("user", 14)} 好感</h2><div class="card">`
    + `<div class="kvline"><b>好感 ${v}</b>${lv ? ` · ${esc(lv)}` : ""}</div>`
    + relBar(v)
    + `<div class="kvline" style="opacity:.7">这是聊天结算里已有的数值，档案只负责把它摊开给你看。</div></div>`;
}
function relPromiseCard(a) {
  var rows = (a.promises || []).map(p => {
    var topic = p.topic ? `${esc(p.topic)} · ` : "";
    return `<div class="alb-fact">· ${topic}${esc(p.text)}</div>`;
  }).join("");
  return `<h2 class="sec">${icon("scroll", 14)} 约定 <span class="kv">${(a.promises || []).length}</span></h2>`
    + `<div class="card">`
    + (rows || `<div class="empty">还没有记下的约定。聊天里说定的事，会随记忆自己长出来。</div>`)
    + `</div>`;
}
function relExperienceCard(a) {
  var rows = (a.experiences || []).map(x => `<div class="alb-fact">· <span class="badge">${esc(x.kind || "共同经历")}</span> ${esc(x.text)}</div>`).join("");
  return `<h2 class="sec">${icon("star", 14)} 共同经历 <span class="kv">${(a.experiences || []).length}</span></h2>`
    + `<div class="card">`
    + (rows || `<div class="empty">你们共同的经历还没被记下来。多一起经历几件事，这里会慢慢变厚。</div>`)
    + `</div>`;
}
function relStudyCard(a) {
  var s = a.study || {};
  var rows = (s.courses || []).map(c => `<div class="card" style="padding:10px 0;background:transparent;border:0;border-bottom:1px solid var(--line)">`
    + `<div class="kvline"><b>${esc(c.title || "同修课程")}</b>${c.completed ? ` <span class="badge">已走完</span>` : ""}`
    + `${c.due ? ` <span class="badge warn">${relNum(c.due, 999)} 张待复习</span>` : ""}</div>`
    + relBar(c.pct)
    + `<div class="kvline" style="opacity:.72">${relNum(c.done, 9999)}/${relNum(c.total, 9999)} 步</div></div>`).join("");
  /* 课堂编组记录（陪练/考官/记录员）：来自已有的课程进度，只读摊开。 */
  var sessRows = (s.sessions || []).map(x => {
    var roles = (x.roles || []).map(r => esc(r && r.role)).filter(Boolean).join("、");
    return `<div class="alb-fact">· <span class="badge">${roles || "编组"}</span> ${esc(x.title || "同修课程")}`
      + (x.day ? ` · <span class="kv">${esc(x.day)}</span>` : "")
      + (x.completed ? ` <span class="badge">已走完</span>` : "")
      + `<span class="kv"> · ${relNum(x.done, 9999)}/${relNum(x.total, 9999)} 步</span></div>`;
  }).join("");
  var meta = [];
  if (s.courses && s.courses.length) {
    meta.push(`同修 ${s.courses.length} 门`);
    meta.push(`共走 ${relNum(s.done, 99999)}/${relNum(s.total, 99999)} 步`);
    if (s.due) meta.push(`待复习 ${relNum(s.due, 999)} 张`);
    if (s.streak) meta.push(`连续 ${relNum(s.streak, 3650)} 天`);
    if (s.lastDay) meta.push(`最近一起学习 ${esc(s.lastDay)}`);
    if (s.diaryCount) meta.push(`同修日记 ${relNum(s.diaryCount, 999)} 篇`);
  }
  if (s.sessions && s.sessions.length) meta.push(`编组 ${relNum(s.sessions.length, 99)} 课`);
  var coursesBlock = (s.courses && s.courses.length)
    ? `<div class="kvline" style="opacity:.78">${meta.join(" · ")}</div>${rows}` : "";
  var sessionBlock = (s.sessions && s.sessions.length)
    ? `<div class="kvline" style="opacity:.78;margin-top:10px">课堂编组 · ${relNum(s.sessions.length, 99)} 课</div>${sessRows}`
    : "";
  var hasStudy = (s.courses && s.courses.length) || (s.sessions && s.sessions.length);
  return `<h2 class="sec">${icon("brain", 14)} 学习记录 <span class="kv">${(s.courses || []).length}</span></h2>`
    + `<div class="card">`
    + (hasStudy ? (coursesBlock || `<div class="kvline" style="opacity:.78">${meta.join(" · ")}</div>`) + sessionBlock
      : `<div class="empty">你们还没有一起上过同修课。去书架「今日同修」开一门，这里会跟着长。</div>`)
    + `</div>`;
}
function renderRelationArchiveBody(runId, name) {
  if (typeof RP_RELARCHIVE === "undefined" || !RP_RELARCHIVE || typeof RP_RELARCHIVE.collect !== "function")
    return uiEmptyState({kind:"error", title:"关系档案暂时不可用", reason:"关系档案模块没有加载完成，请返回来源页面后再试。", primaryLabel:"重试", primaryAction:"openRelationArchive(REL_ARCHIVE.runId,REL_ARCHIVE.name,REL_ARCHIVE.back)", secondaryLabel:"返回", secondaryAction:"relationArchiveBack()", icon:"!"});
  var a = null;
  try { a = RP_RELARCHIVE.collect(runId, name); }
  catch (e) { console.warn('[fusheng]', e && e.message || e); return uiEmptyState({kind:"error", title:"关系档案读取失败", reason:"本次读取没有完成，已有聊天和同修数据不会被改动。", primaryLabel:"重试", primaryAction:"openRelationArchive(REL_ARCHIVE.runId,REL_ARCHIVE.name,REL_ARCHIVE.back)", secondaryLabel:"返回", secondaryAction:"relationArchiveBack()", icon:"!"}); }
  if (!a) return uiEmptyState({title:"还没有关系档案", reason:"这段关系还没有留下可整理的聊天、约定或同修记录。", primaryLabel:"去聊天", primaryAction:"relationArchiveBack()", secondaryLabel:"回到书架", secondaryAction:"setNav('product')", icon:"记"});
  var n = a.counts || {};
  return `<h2 class="sec">${icon("users", 14)} 关系档案 · ${esc(name || a.name || "")}</h2>`
    + `<div class="hint" style="margin:2px 0 10px">这叠档案只从已有的记忆、羁绊、好感与同修记录里整理，不新采集；相处越久，卡片越厚。</div>`
    + `<div class="specgrid" style="grid-template-columns:repeat(3,1fr)">`
    + `<div class="spec"><div class="v">${relNum(n.promises, 999)}</div><div class="k">约定</div></div>`
    + `<div class="spec"><div class="v">${relNum(n.experiences, 999)}</div><div class="k">共同经历</div></div>`
    + `<div class="spec"><div class="v">${relNum(n.studyCourses, 999)}</div><div class="k">同修课</div></div>`
    + `</div>`
    + relFavorCard(a)
    + relPromiseCard(a)
    + relExperienceCard(a)
    + relStudyCard(a)
    + `<div class="hint" style="margin-top:12px">${a.hasAny ? "档案会随着聊天、约定和同修继续变厚。" : "刚认识时档案很薄，这是正常的；聊过、约过、一起学过之后，它会自己长。"}</div>`
    + `<div style="height:96px"></div>`;
}
window.renderRelationArchiveBody = renderRelationArchiveBody;

function relBackFn(back) {
  if (typeof back === "function") return back;
  if (back === "packages" && typeof window !== "undefined" && typeof window.distillBackToPackages === "function")
    return function () { window.distillBackToPackages(); };
  if (back === "detail" && typeof renderDetail === "function")
    return function () {
      try { if (typeof DETAIL !== "undefined" && DETAIL) DETAIL.tab = "relation"; } catch (e) { /* ignore */ }
      renderDetail();
    };
  if (typeof showChat === "function") return showChat;
  return function () { if (typeof setNav === "function") setNav("chat"); };
}
window.relationArchiveBack = function () {
  var back = REL_ARCHIVE.back;
  REL_ARCHIVE.back = null;
  if (typeof back === "function") back();
  else if (typeof showChat === "function") showChat();
};
window.openRelationArchive = function (runId, name, back) {
  REL_ARCHIVE = { runId: runId, name: name, back: relBackFn(back) };
  __backAction = function () { window.relationArchiveBack(); };
  try { document.body.classList.remove("chatmode", "immersive"); } catch (e) { console.warn('[fusheng]', e && e.message || e); }
  titleEl.innerHTML = icon("users") + " 关系档案";
  subEl.textContent = String(name || "") + " · 只看已有的记忆，不新采集";
  view.innerHTML = `<button class="back" onclick="relationArchiveBack()">${icon("back")} 返回</button>`
    + renderRelationArchiveBody(runId, name);
  try { window.scrollTo(0, 0); } catch (e) { console.warn('[fusheng]', e && e.message || e); }
};

/* ---- 统一空态/失败态出口（P1-3；原 js/app_empty_states.js，PF-6 步骤2 并入本分段） ----
 * 只负责展示结构；动作仍调用各页面已有入口，不新增数据或导航状态。 */
function uiEmptyState(opts){
  opts = opts || {};
  var kind = opts.kind || "empty";
  var title = opts.title || "这里还没有内容";
  var reason = opts.reason || "当前没有可显示的数据。";
  var primaryLabel = opts.primaryLabel || "去看看";
  var primaryAction = opts.primaryAction || "setNav('product')";
  var secondaryLabel = opts.secondaryLabel || "返回";
  var secondaryAction = opts.secondaryAction || "history.back()";
  var iconText = opts.icon || (kind === "error" ? "!" : "·");
  return `<section class="ui-empty-state ui-empty-state-${esc(kind)}" role="status">`
    + `<div class="ui-empty-icon" aria-hidden="true">${esc(iconText)}</div>`
    + `<h2 class="ui-empty-title">${esc(title)}</h2>`
    + `<p class="ui-empty-reason">${esc(reason)}</p>`
    + `<div class="ui-empty-actions">`
    + `<button type="button" class="btn" data-empty-action="${esc(primaryAction)}" onclick="uiEmptyAction(this)">${esc(primaryLabel)}</button>`
    + `<button type="button" class="btn ghost" data-empty-action="${esc(secondaryAction)}" onclick="uiEmptyAction(this)">${esc(secondaryLabel)}</button>`
    + `</div></section>`;
}
/* 只派发固定已有入口；data属性仅为键，不执行自由JS，不放宽XSS门禁。 */
function uiEmptyAction(button){
  switch(button.getAttribute("data-empty-action")){
    case "setNav('product')": return setNav("product");
    case "setNav('writer')": return setNav("writer");
    case "setNav('create')": return setNav("create");
    case "goldenPickBook()": return goldenPickBook();
    case "travImport()": return travImport();
    case "plotlinePickBook()": return plotlinePickBook();
    case "showTraverse()": return showTraverse();
    case "studyImportStart()": return studyImportStart();
    case "openStudy('classroom',{courseId:'doe-interaction'})": return openStudy("classroom", {courseId:"doe-interaction"});
    case "relationArchiveBack()": return relationArchiveBack();
    case "openRelationArchive(REL_ARCHIVE.runId,REL_ARCHIVE.name,REL_ARCHIVE.back)": return openRelationArchive(REL_ARCHIVE.runId, REL_ARCHIVE.name, REL_ARCHIVE.back);
    case "history.back()": return history.back();
  }
}
