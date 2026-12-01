/* ScenePlay 入戏打包验收（2026-11-25）：开关持久化/按聊隔离 +
 * 接线静态断言（工具条按钮、sendChat 强制选项、横幅刷新点、沉浸兜底）。 */
const fs = require("fs"), vm = require("vm");
const WWW = fs.existsSync("assets/www") ? "assets/www" : "www";
let pass = 0, fail = 0;
const t = (n, c) => { c ? pass++ : (fail++, console.log("FAIL:", n)); };

const store = {};
const ctx = {console, localStorage: {
  getItem: k => (k in store ? store[k] : null),
  setItem: (k, v) => { store[k] = String(v); },
  removeItem: k => { delete store[k]; },
}};
vm.createContext(ctx);
vm.runInContext(fs.readFileSync(WWW + "/rp/sceneplay.js", "utf8"), ctx);
const S = vm.runInContext("RP_SCENEPLAY", ctx);

t("默认关", S.isOn("r1", "甲") === false);
t("toggle 开", S.toggle("r1", "甲") === true && S.isOn("r1", "甲") === true);
t("按聊隔离", S.isOn("r1", "乙") === false && S.isOn("r2", "甲") === false);
t("toggle 关", S.toggle("r1", "甲") === false && S.isOn("r1", "甲") === false);
S.setOn("r1", "甲", true);
t("setOn 落盘可重读", JSON.parse(store["nd_sceneplay_v1"])["r1|甲"] === 1);

const plot = fs.readFileSync(WWW + "/js/app_plotline.js", "utf8");
t("工具条有入戏按钮", plot.includes('id="spbtn"') && plot.includes("toggleScenePlay(event)"));
t("sendChat 强制选项", plot.includes("RP_SCENEPLAY.isOn(CHAT.runId, CHAT.name)") && plot.includes("sendOpts.optCount = 3"));
t("toggleScenePlay 已定义", plot.includes("window.toggleScenePlay"));
const hud = fs.readFileSync(WWW + "/js/app_chat_hud.js", "utf8");
t("横幅刷新函数在", hud.includes("function refreshSceneBanner()") && hud.includes("spbanner"));
const prefs = fs.readFileSync(WWW + "/js/app_prefs.js", "utf8");
t("renderChat 调横幅刷新", prefs.includes("refreshSceneBanner()"));
const css = fs.readFileSync(WWW + "/style.css", "utf8");
t("沉浸兜底隐藏横幅", css.includes("body.chatmode.immersive .spbanner"));
const idx = fs.readFileSync(WWW + "/index.html", "utf8");
t("index 加载 sceneplay.js", idx.includes("rp/sceneplay.js"));

// ---- 编排层 (走剧本整改五): 场景状态机 ----
t("关时 tick 空转", S.tick("r9", "甲", {place: "潇湘馆"}) === "" && S.sceneOf("r9", "甲") === null);
S.setOn("r9", "甲", true);
const snapA = {place: "潇湘馆", placeMood: "清幽", present: ["紫鹃"], timeText: "二月二日 卯时", sectionTitle: ""};
let tx = S.tick("r9", "甲", snapA);
t("第1拍编排段", tx.includes("【入戏编排】") && tx.includes("潇湘馆") && tx.includes("第1拍（铺垫）"));
t("在场入段", tx.includes("在场：紫鹃"));
t("目标含地点氛围", tx.includes("潇湘馆") && tx.includes("清幽"));
S.tick("r9", "甲", snapA); S.tick("r9", "甲", snapA);
tx = S.tick("r9", "甲", snapA);
t("第4拍转推进", tx.includes("第4拍（推进）"));
t("场景状态可读", S.sceneOf("r9", "甲").beat === 4 && S.sceneOf("r9", "甲").place === "潇湘馆");
/* 章节目标接管 */
tx = S.tick("r9", "甲", Object.assign({}, snapA, {sectionTitle: "黛玉进贾府"}));
t("章节目标入段", tx.includes("推进「黛玉进贾府」"));
/* 转场: 地点变 -> 旧场入日志, 新场从第1拍起 */
tx = S.tick("r9", "甲", {place: "荣国府正堂", present: [], timeText: "", sectionTitle: ""});
t("转场新场第1拍", tx.includes("荣国府正堂") && tx.includes("第1拍"));
const log9 = S.sceneLog("r9", "甲");
t("旧场入日志", log9.length === 1 && log9[0].place === "潇湘馆" && log9[0].beats === 5);
/* 节奏档位 */
t("节奏档位", S.pacingOf(1) === "铺垫" && S.pacingOf(9) === "推进" && S.pacingOf(12) === "收束临近" && S.pacingOf(16) === "建议转场");
/* 状态落盘 */
t("编排状态落盘", !!JSON.parse(store["nd_sceneplay_state_v1"])["r9|甲"]);

const plot2 = fs.readFileSync(WWW + "/js/app_plotline.js", "utf8");
t("sendChat 调 tick 注入", plot2.includes("RP_SCENEPLAY.tick(CHAT.runId, CHAT.name, snap)"));
const hud2 = fs.readFileSync(WWW + "/js/app_chat_hud.js", "utf8");
t("横幅显示场景拍数", hud2.includes("RP_SCENEPLAY.sceneOf(CHAT.runId, CHAT.name)"));

console.log("sceneplay: " + pass + " pass, " + fail + " fail");
process.exit(fail ? 1 : 0);
