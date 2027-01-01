/* 2027-01-01 P2 新增 +rp/plotendinghook.js（加入 startup 源清单）后，静态脚本数门禁同步为 236、STARTUP-SOURCES 154（物理脚本仍 82）。 */
/* 2027-01-01 P2 新增 +rp/plotending.js +rp/plotendingruntime.js +js/app_plotending.js（加入 startup 源清单）后，静态脚本数门禁同步为 236、STARTUP-SOURCES 154（物理脚本仍 82）。 */
/* 2027-01-01 P1-16 新增 +rp/storycheckpoint.js +rp/storysettle.js +js/app_storypanels.js（加入 startup 源清单）后，静态脚本数门禁同步为 236、STARTUP-SOURCES 154（物理脚本仍 82）。 */
/* 2027-01-01 P1-6c 新增 +data/story_pilot_olddebt.js +rp/storyruntime.js（加入 startup 源清单），startup 源数 142 -> 144（物理脚本仍 82）。 */
/* 2027-01-01 P1-8b 新增 +rp/storyjudge.js（加入 startup 源清单）后，静态脚本数门禁同步为 227、startup 源数 144 -> 145（物理脚本仍 82）。 */
/* 2027-01-01 P1-14 新增 +rp/storymap.js +js/app_storymap.js（加入 startup 源清单）后，静态脚本 227 -> 236、startup 源数 145 -> 150（物理脚本仍 82）。 */
/* P1-5 静态壳回归：P1 四个纯模块接入 index 的 STARTUP-SOURCES 顺序、
 * P1-6c 试点 authoring 与 StoryRuntime 顺序、startup.js 生成物、backup prefs 前缀与
 * app.js 行数红线（纯 Node，无依赖、无网络）。 */
"use strict";
const fs = require("fs");
const path = require("path");

let pass = 0, fail = 0;
function t(name, cond, extra){
  if(cond) pass++;
  else { fail++; console.log("FAIL:", name, extra ? "— " + extra : ""); }
}
const ROOT = path.join(__dirname, "..");
const read = rel => fs.readFileSync(path.join(ROOT, rel), "utf8");
const index = read("www/index.html");
const startup = read("www/startup.js");
const backup = read("www/rp/backup.js");
const app = read("www/app.js");

const scripts = [...index.matchAll(/<script\s+src="([^"]+)"/g)].map(m => m[1]);
const p1Scripts = ["rp/story.js", "rp/storystate.js", "rp/storyengine.js", "rp/storycompiler.js"];
const storyPilot = "data/story_pilot_olddebt.js";
const storyRuntime = "rp/storyruntime.js";
const manifest = /<!-- STARTUP-SOURCES\n([\s\S]*?)\nEND-STARTUP-SOURCES -->/.exec(index);
const startupSources = manifest
  ? [...manifest[1].matchAll(/<script src="([^"]+)"><\/script>/g)].map(m => m[1])
  : [];
const iFateline = scripts.indexOf("rp/fateline.js");
const iFate = scripts.indexOf("rp/fate.js");

t("index.html 依次加载 P1 四个脚本",
  p1Scripts.every(s => scripts.includes(s)),
  "当前 " + JSON.stringify(p1Scripts.map(s => [s, scripts.indexOf(s)])));
t("P1 四脚本顺序为 story → storystate → storyengine → storycompiler",
  p1Scripts.every((s, i) => i === 0 || scripts.indexOf(s) === scripts.indexOf(p1Scripts[i - 1]) + 1),
  "位置 " + p1Scripts.map(s => scripts.indexOf(s)).join(","));
t("P1 四脚本全部位于 rp/fateline.js 之后、rp/fate.js 之前",
  iFateline >= 0 && iFate >= 0
  && p1Scripts.every(s => scripts.indexOf(s) > iFateline && scripts.indexOf(s) < iFate),
  "fateline=" + iFateline + " fate=" + iFate + " p1=" + p1Scripts.map(s => scripts.indexOf(s)).join(","));
t("P1-6c 试点 authoring 与 StoryRuntime 紧跟 rp/storycompiler.js 之后并按 pilot → runtime 顺序、位于 rp/fate.js 之前",
  scripts.indexOf("rp/storycompiler.js") >= 0
  && scripts.indexOf(storyPilot) === scripts.indexOf("rp/storycompiler.js") + 1
  && scripts.indexOf(storyRuntime) === scripts.indexOf(storyPilot) + 1
  && scripts.indexOf(storyRuntime) < iFate,
  "compiler=" + scripts.indexOf("rp/storycompiler.js")
    + " pilot=" + scripts.indexOf(storyPilot)
    + " runtime=" + scripts.indexOf(storyRuntime));
t("index 静态脚本数同步为 236（P1-14 新增 rp/storymap.js + js/app_storymap.js 加入 startup 源清单）",
  scripts.length === 236, "当前 " + scripts.length);
t("STARTUP-SOURCES 源数同步为 154（150 -> 154，物理静态脚本仍 82）",
  startupSources.length === 154, "当前 " + startupSources.length);

t("www/startup.js 可见标记合入四个 P1 源文件",
  p1Scripts.every(s => startup.includes("STARTUP: " + s)));
t("www/startup.js 可见标记合入试点 authoring 与 StoryRuntime",
  startup.includes("STARTUP: " + storyPilot)
  && startup.includes("STARTUP: " + storyRuntime));
t("www/startup.js 暴露 RP_STORY/RP_STORYSTATE/RP_STORYENGINE/RP_STORYCOMPILER",
  ["RP_STORY", "RP_STORYSTATE", "RP_STORYENGINE", "RP_STORYCOMPILER"]
    .every(k => startup.includes("globalThis." + k + " = api")));
t("www/startup.js 暴露 RP_STORYRUNTIME 与试点 authoring",
  startup.includes("globalThis.RP_STORYRUNTIME = api")
  && startup.includes("globalThis.__FS_STORY_PILOT_AUTHORING__ = AUTHORING"));

t("backup.js 的 prefs 前缀含 nd_storystate_",
  /id:\s*"prefs"[^\n]*nd_storystate_/.test(backup));

const appLineCount = app.endsWith("\n") ? app.split("\n").length - 1 : app.split("\n").length;
t("app.js 行数仍为 2998（P1-5 不改 app.js）", appLineCount === 2998, "当前 " + appLineCount);

console.log("story_p1_shell: " + pass + " pass, " + fail + " fail");
process.exit(fail ? 1 : 0);
