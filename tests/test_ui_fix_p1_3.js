/* P1-3 空态/失败态回归：空页面必须给出可执行的主出口。 */
const fs = require("fs");
const root = __dirname + "/../www/";
const read = (p) => { try { return fs.readFileSync(root + p, "utf8"); } catch (_) { return ""; } };
const files = {
  shelf: read("js/app_shelf.js"),
  study: read("js/app_study.js"),
  router: read("js/app_study_router.js"),
  plot: read("app.js") + read("js/app_shelf.js"), /* 穿越入口已迁 app_shelf.js */
  relation: read("js/app_relation.js"),
  index: read("index.html"),
  css: read("style.css")
};
let pass = 0, fail = 0;
function t(name, ok) {
  if (ok) { pass++; console.log("✓", name); }
  else { fail++; console.error("✗", name); }
}
const uses = (file, needle) => files[file].includes(needle);

t("空态模板提供原因、主行动和次行动", uses("relation", "function uiEmptyState") && uses("relation", "function uiEmptyAction") &&
  /reason/.test(files.relation) && /primaryLabel/.test(files.relation) && /secondaryLabel/.test(files.relation));
t("穿越最近记录空态有一键开局出口", uses("plot", "uiEmptyState({") && uses("plot", "还没有穿越记录") && uses("plot", "goldenPickBook()"));
t("肉身穿越无世界空态有导入出口", uses("plot", "还没有可用世界") && uses("plot", "travImport()"));
t("原著线无书空态有书架和写卡出口", uses("plot", "暂无带世界卡的书") && uses("plot", "setNav('product')") && uses("plot", "setNav('writer')"));
t("同修课程空态有导入教材主行动", uses("study", "还没有同修课程") && uses("study", "studyImportStart()") && uses("study", "uiEmptyState"));
t("路由课程空态有本地样课和返回出口", uses("router", "还没有同修课程") && uses("router", "openStudy('classroom',{courseId:'doe-interaction'})") && uses("router", "uiEmptyState"));
t("人物空态有新建角色出口", uses("shelf", "暂无人物卡") && uses("shelf", "setNav('writer')") && uses("shelf", "uiEmptyState"));
t("关系档案失败和无档案都有返回出口", uses("relation", "关系档案读取失败") && uses("relation", "uiEmptyState") && uses("relation", "relationArchiveBack()"));
t("空态主按钮保持 44px", uses("css", ".ui-empty-actions .btn") && /min-height:\s*44px/.test(files.css));
t("空态模板已在 app.js 前加载", files.index.indexOf('src="js/app_relation.js"') >= 0 &&
  files.index.indexOf('src="js/app_relation.js"') < files.index.indexOf('src="app.js"'));

console.log(`P1-3: ${pass}/${pass + fail}`);
process.exitCode = fail ? 1 : 0;
