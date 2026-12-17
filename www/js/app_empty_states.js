/* 浮生 · app 分段 29：app 分段：统一空态/失败态出口（P1-3）。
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
