/* 浮生 · app 分段：统一空态/失败态出口（P1-3）。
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
    + `<button type="button" class="btn" onclick="${primaryAction}">${esc(primaryLabel)}</button>`
    + `<button type="button" class="btn ghost" onclick="${secondaryAction}">${esc(secondaryLabel)}</button>`
    + `</div></section>`;
}
