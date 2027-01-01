/* 2027-01-01 P2 新增 +rp/plotendinghook.js（加入 startup 源清单）后，静态脚本数门禁同步为 236、STARTUP-SOURCES 154（物理脚本仍 82）。 */
/* 2027-01-01 P2 新增 +rp/plotending.js +rp/plotendingruntime.js +js/app_plotending.js（加入 startup 源清单）后，静态脚本数门禁同步为 236、STARTUP-SOURCES 154（物理脚本仍 82）。 */
/* 2027-01-01 P1-16 新增 +rp/storycheckpoint.js +rp/storysettle.js +js/app_storypanels.js（加入 startup 源清单）后，静态脚本数门禁同步为 236、STARTUP-SOURCES 154（物理脚本仍 82）。 */
/* 2027-01-01 P1-14 新增 +rp/storymap.js +js/app_storymap.js（加入 startup 源清单）后，静态脚本数门禁同步为 236（P1-6c 为 227，P1-5 四模块后为 224，物理脚本仍 82）。 */
/* 2027-01-01 WP2 新增 +rp/fateline.js（P0 命运线目标层）后，静态脚本数门禁按真实值同步为 220。 */
/* PF-6 脚本懒加载治性能门禁：studyui/fspk/backup 三组移出首屏。
 * 断言：index.html 不再静态引入三组文件（资源数 199 -> <=189 的静态口径）、
 * lazy.js 分组清单与原 index 顺序一致、入口桩齐全且桩能拉起分组后转交真实现、
 * 自动备份置脏桩不丢 dirty。真机/浏览器行为由 e2e firstscreen + tongxiu + fspk-pack 验。 */
const fs = require("fs");
const vm = require("vm");
const path = require("path");

const WWW = fs.existsSync("assets/www") ? "assets/www" : "www";
let pass = 0, fail = 0;
const t = (n, c) => { c ? pass++ : (fail++, console.log("FAIL:", n)); };

const index = fs.readFileSync(path.join(WWW, "index.html"), "utf8");
const srcs = [...index.matchAll(/<script src="([^"]+)"><\/script>/g)].map(m => m[1]);

/* studyui 组含 P1-05 经典导师卡（data/classic_tutors/index.js + rp/classic_tutors.js，
 * 契约要求 rp/classic_tutors.js 在 rp/study.js 前加载）。 */
const STUDYUI = ["data/classic_tutors/index.js", "rp/classic_tutors.js",
  "rp/study.js", "rp/study_course.js", "rp/study_session.js", "rp/study_llm.js", "rp/study_persona.js", "rp/study_settle.js", "rp/study_judge.js", "rp/study_review.js",
  "rp/epub.js", "rp/study_visual.js", "js/app_study.js"];
const FSPK = ["js/fspk_manifest.js", "js/fspk_zip.js", "js/fspk_store.js", "js/fspk_seal.js",
  "js/fspk_share.js", "js/fspk_export.js", "js/fspk_import.js", "js/fspk_entry.js",
  "js/fspk_preview.js", "js/fspk_book.js"];
const BACKUP = ["rp/backup.js", "rp/backup_pkg.js", "rp/backup_restore.js",
  "rp/backup_bridge.js", "rp/backup_ui.js", "rp/backup_auto.js"];
const ASSISTANT = ["rp/toolreg.js", "rp/commands.js", "rp/tools_ext.js", "rp/assistant.js"];  /* 2026-12-15 统一工具注册表 */
const LAZY_ALL = [...STUDYUI, ...FSPK, ...BACKUP, ...ASSISTANT];

for (const f of LAZY_ALL) t("index 不静态引入 " + f, !srcs.includes(f));
t("index 不静态引入 rp/study.js（随 studyui 组，有学习数据 idle 预热）", !srcs.includes("rp/study.js"));
t("index 仍静态引入 rp/lazy.js", srcs.includes("rp/lazy.js"));
/* 门禁资源数 189 = script 180 + 非 script 9（css/字体等）；2026-12-17 主线新增
 * rp/epistemic.js、js/app_stream_ui.js、js/app_empty_states.js、js/app_settings_fold.js
 * 后静态上限随资源门禁从 176 调到 180（不新增懒加载契约）。
 * 2026-12-18 新增 rp/calendar.js（轴历法），同步到 181。
 * 2026-12-18 新增 +rp/selfcheck.js（写作前自检），同步到 182。
 * 2026-12-18 新增 +rp/lines.js（事件线生命周期），同步到 183。
 * 2026-12-18 场景/定格图迁移：新增 +rp/blobstore.js +rp/imgstore.js，同步到 185。
 * 2026-12-18 新增 +rp/space.js（间·局外聊天），同步到 186。
 * 2026-12-18 新增 +rp/theater.js（小剧场·棱独立番外），同步到 187。
 * 2026-12-18 新增 +rp/events.js +rp/darklines.js（GM 调度台/暗线池），同步到 189。
 * 2026-12-18 新增 +rp/imglook.js（生图人物特征门控/以后不画/身高约束），同步到 190。
 * 2026-12-19 新增 +rp/bgm.js +js/app_bgm.js（背景音乐 RP_BGM/面板/迷你条），同步到 192。
 * 2026-12-19 新增 +rp/bgm_auto.js（背景音乐自适应选曲/手动接管锁），同步到 193。
 * 2026-12-19 新增 +rp/theater_face.js +js/app_theater_face.js（小剧场交互面 JSON schema/渲染器），同步到 195。
 * 2026-12-19 新增 +rp/openings5.js（角色卡五幕开场生成/本地自创开场），同步到 196；
 * 2026-12-19 新增 +rp/pcomments.js +js/app_pcomments.js（晋江段评式段落评论），同步到 199；
 * 2026-12-19 新增 +rp/points.js（点·每日日程），同步到 200；
 * 2026-12-19 新增 +rp/theater_light.js +js/app_theater_light.js（轻量视觉小说剧场原型），同步到 203；
 * 2026-12-19 新增 +rp/plotbranch.js（改命分支纯模块：断点/依赖失效/分支 prompt），同步到 203；
 * 2026-12-19 新增 +rp/worldtick.js（世界推进纯模块：知识账/计划重算/事件状态机），同步到 204；新增 +rp/worldrules.js（世界规则引擎原型），同步到 205；新增 +rp/divergence.js（剧情偏离报告纯模块），同步到 214；2026-12-31 新增 +rp/smallphone.js +js/app_smallphone.js（小手机语音/转账/心声彩蛋纯模块 + overlay 原型），同步到 220。 */
t("静态 script 数 <= 236（资源数门禁 204 的静态口径；+rp/events.js +rp/darklines.js +rp/imglook.js +rp/bgm.js +js/app_bgm.js +rp/bgm_auto.js +rp/theater_face.js +js/app_theater_face.js +rp/openings5.js +rp/pcomments.js +js/app_pcomments.js +rp/points.js +rp/theater_light.js +js/app_theater_light.js +rp/plotbranch.js +rp/worldtick.js +rp/divergence.js +rp/smallphone.js +js/app_smallphone.js）", srcs.length <= 236);
for (const f of LAZY_ALL) t("懒加载文件仍在仓内 " + f, fs.existsSync(path.join(WWW, f)));

/* ---- vm 里装 lazy.js：分组清单 + 入口桩 ---- */
function boot(storageSeed) {
  const appended = [];
  const store = Object.assign({}, storageSeed || {});
  const listeners = {};
  const document = {
    readyState: "complete",
    createElement() { return { onload: null, onerror: null, src: "", async: true }; },
    head: {
      appendChild(el) {
        appended.push(el.src);
        setTimeout(() => {
          /* 模拟真文件加载后的全局定义，验桩转交 */
          if (el.src === "js/app_study.js") sb.showStudy = function () { sb.__realShowStudy = (sb.__realShowStudy || 0) + 1; };
          if (el.src === "rp/backup_ui.js") sb.RP_BACKUP_UI = { backupUiOpen: function () { sb.__realBackupOpen = (sb.__realBackupOpen || 0) + 1; } };
          if (el.onload) el.onload();
        }, 0);
      }
    },
    documentElement: {},
    addEventListener(name, fn) { (listeners[name] = listeners[name] || []).push(fn); }
  };
  const localStorage = {
    getItem(k) { return k in store ? store[k] : null; },
    setItem(k, v) { store[k] = String(v); },
    removeItem(k) { delete store[k]; }
  };
  const sb = { console, setTimeout, clearTimeout, Promise, Math, JSON, Object, Array, String, document, localStorage };
  sb.window = sb;
  const ctx = vm.createContext(sb);
  vm.runInContext(fs.readFileSync(path.join(WWW, "rp", "lazy.js"), "utf8"), ctx, { filename: "lazy.js" });
  return { sb, appended, store, listeners };
}

(async () => {
  const { sb, appended, store } = boot();
  const g = sb.RP_LAZY.groups;
  t("studyui 分组清单/顺序", JSON.stringify(g.studyui) === JSON.stringify(STUDYUI));
  t("fspk 分组清单/顺序", JSON.stringify(g.fspk) === JSON.stringify(FSPK));
  t("backup 分组清单/顺序", JSON.stringify(g.backup) === JSON.stringify(BACKUP));
  t("assistant 分组清单/顺序", JSON.stringify(g.assistant) === JSON.stringify(ASSISTANT));

  for (const n of ["showStudy", "showStudyReview", "showStudyCoRead", "showStudyWeekly",
                   "showStudyProfile", "studyOpenLesson", "studyCoreadEntryHTML",
                   "studyShelfCardHTML", "fspkImportBarHTML", "backupUiCardHTML",
                   "backupUiOpen", "__onFspkPending"])
    t("入口桩存在 " + n, typeof sb[n] === "function");
  t("RP_BACKUP_AUTO 桩存在", !!sb.RP_BACKUP_AUTO && typeof sb.RP_BACKUP_AUTO.markDirty === "function"
    && typeof sb.RP_BACKUP_AUTO.markCritical === "function");

  t("fspk 导入条桩含 data-fspk-import", typeof sb.fspkImportBarHTML==="function" && /data-fspk-import="pick"/.test(sb.fspkImportBarHTML()));
  t("备份卡桩含打开按钮", typeof sb.backupUiCardHTML==="function" && /backupUiOpen\(\)/.test(sb.backupUiCardHTML()));
  t("共读入口桩无原著返回空", typeof sb.studyCoreadEntryHTML==="function" && sb.studyCoreadEntryHTML(null) === "");
  sb.jq = s => String(s).replace(/'/g, "\\'");
  sb.icon = () => "<i></i>";
  t("共读入口桩含 showStudyCoRead", typeof sb.studyCoreadEntryHTML==="function" && /showStudyCoRead\('up_1'/.test(sb.studyCoreadEntryHTML({ bookId: "up_1", title: "红楼梦" })));

  /* markDirty 桩：未加载 backup 组也必须落 dirty */
  if(sb.RP_BACKUP_AUTO) sb.RP_BACKUP_AUTO.markDirty("chat");
  const st = JSON.parse(store["nd_backup_auto_v1"] || "{}");
  t("markDirty 桩落 dirty", st.dirty === true && st.dirtyReason === "chat");
  t("markDirty 不拉起 backup 组", !appended.some(s => s.indexOf("backup") >= 0));

  /* showStudy 桩：拉 studyui 组（串行顺序）后转交真实现 */
  if(typeof sb.showStudy==="function") sb.showStudy();
  for (let i = 0; i < 200 && !sb.__realShowStudy; i++) await new Promise(r => setTimeout(r, 10));
  t("showStudy 桩按序拉 studyui", JSON.stringify(appended.filter(s => STUDYUI.includes(s))) === JSON.stringify(STUDYUI));
  t("showStudy 桩转交真实现一次", sb.__realShowStudy === 1);

  /* backupUiOpen 桩：拉 backup 组后转交 */
  if(typeof sb.backupUiOpen==="function") sb.backupUiOpen();
  for (let i = 0; i < 200 && !sb.__realBackupOpen; i++) await new Promise(r => setTimeout(r, 10));
  t("backupUiOpen 桩按序拉 backup", JSON.stringify(appended.filter(s => BACKUP.includes(s))) === JSON.stringify(BACKUP));
  t("backupUiOpen 桩转交真实现一次", sb.__realBackupOpen === 1);

  console.log(`pf6_lazy_groups: ${pass} pass, ${fail} fail`);
  process.exit(fail ? 1 : 0);
})();
