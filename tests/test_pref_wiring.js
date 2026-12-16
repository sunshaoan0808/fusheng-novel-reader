/* 本地口味偏好接线回归（2026-12-14）：
 * 五类信号都接到真实交互点；开场/代笔只排序不替选；设置页有查看清除入口；
 * 红线：偏好不进入生成链路，不写角色记忆/聊天历史，不发网络。 */
const fs = require("fs"), path = require("path");
const WWW = fs.existsSync("assets/www") ? "assets/www" : "www";
const read = (p) => fs.readFileSync(path.join(WWW, p), "utf8");
const html = read("index.html");
const engine = read("rp/prefsignal.js");
const ui = read("js/app_prefrank.js");

let pass = 0, fail = 0;
const t = (name, cond, extra) => {
  if(cond){ pass++; console.log("  ok:", name); }
  else { fail++; console.log("  FAIL:", name, extra !== undefined ? JSON.stringify(extra) : ""); }
};
const idx = (s) => html.indexOf(s);

t("index.html 先加载 rp/prefsignal.js，再加载 js/app_prefrank.js，最后 app.js",
  idx('src="rp/prefsignal.js"') > 0 &&
  idx('src="js/app_prefrank.js"') > idx('src="rp/prefsignal.js"') &&
  idx('src="app.js"') > idx('src="js/app_prefrank.js"'));
t("app_prefrank.js 有分段头编号 33", /^\/\* 浮生 · app 分段 33：/.test(ui));
t("INDEX.md 列出 app_prefrank.js", read("js/INDEX.md").indexOf("`js/app_prefrank.js`") >= 0);

/* 五类信号 */
const character = read("js/app_character.js");
t("开场选择：openSheet 调用排序且仍传原下标",
  character.indexOf("prefRankOpeningOrder(ops)") >= 0 &&
  character.indexOf("opOrder.map((i)=>{") >= 0 &&
  character.indexOf("pickOpening('${jq(runId)}','${jq(name)}',${jq(i)})") >= 0);
t("开场选择：pickOpening 记录明确选择", character.indexOf("prefRecordOpening(runId, name, idx") >= 0);
t("开场选择：随机开场仍走 -1，不被排序改写",
  character.indexOf("pickOpening('${jq(runId)}','${jq(name)}',-1)") >= 0);
t("常聊角色：showChat 记录单聊角色", read("js/app_chat_core.js").indexOf("prefRecordChar(__chatRunAfterPaint, __chatNameAfterPaint)") >= 0);
t("剧情分支：pickOption 记录实际点下的选项", read("js/app_plotline.js").indexOf("prefRecordOption(oc.options[oi]") >= 0);
const study = read("js/app_study.js");
t("同修课题：renderStudy 记录课程", study.indexOf("prefRecordStudy(L)") >= 0);
t("跳过行为：课堂跳过与目录顺延都记负信号",
  (study.match(/prefRecordSkip\(/g) || []).length >= 2);

/* 两处排序：只排序不替选 */
const aifill = read("rp/aifill.js");
t("代笔候选：showCandSheet 用 RP_PREFSIG.rankTexts 重排", aifill.indexOf("RP_PREFSIG.rankTexts") >= 0);
t("代笔候选：单条候选仍自动填入（未被排序逻辑改动）", aifill.indexOf("cands.length === 1") >= 0);
t("代笔候选：排序只在面板内换顺序，不自动替选",
  aifill.indexOf("_sorted.push(cands[_ord[_i]])") >= 0 &&
  aifill.indexOf("setFilled(el, cands[0])") >= 0); /* 单条路径；多条路径仍等用户点击 */

/* 设置页查看 / 清除 */
t("设置页有口味偏好卡片入口", read("app.js").indexOf("prefSettingsCardHTML()") >= 0);
t("查看面板与清除按钮已接线",
  ui.indexOf("window.showPrefPanel") >= 0 &&
  ui.indexOf("window.prefClearUI") >= 0 &&
  ui.indexOf("RP_PREFSIG.clear()") >= 0 &&
  ui.indexOf("清除全部偏好数据") >= 0);
t("面板写明纯本地/不写记忆/不参与生成",
  ui.indexOf("不写角色记忆") >= 0 && ui.indexOf("不参与生成") >= 0);

/* 红线：生成链路不引用偏好 */
const genFiles = ["rp/chat.js", "rp/prompt.js", "rp/memory.js", "rp/soul.js", "rp/director.js",
  "rp/plotrun.js", "rp/wiring.js", "rp/heartbeat.js", "rp/ambient.js", "rp/tasks.js"];
const dirty = genFiles.filter(f => {
  const s = read(f);
  return s.indexOf("RP_PREFSIG") >= 0 || s.indexOf("prefRecord") >= 0 || s.indexOf("prefRank") >= 0;
});
t("生成 / 记忆链路不引用偏好数据", dirty.length === 0, dirty);
t("引擎与 UI 不写角色记忆/聊天历史",
  ["RP_MEM", "saveHist", "getHist", "nd_mem2_", "nd_chat_"].every(x =>
    engine.indexOf(x) < 0 && ui.indexOf(x) < 0));
t("引擎与 UI 无网络调用",
  ["fetch(", "XMLHttpRequest", "sendBeacon", "WebSocket"].every(x =>
    engine.indexOf(x) < 0 && ui.indexOf(x) < 0));

console.log(`pref_wiring: ${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
