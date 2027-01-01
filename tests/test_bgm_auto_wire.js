/* 2027-01-01 P2 新增 +rp/plotendinghook.js（加入 startup 源清单）后，静态脚本数门禁同步为 236、STARTUP-SOURCES 154（物理脚本仍 82）。 */
/* 2027-01-01 P2 新增 +rp/plotending.js +rp/plotendingruntime.js +js/app_plotending.js（加入 startup 源清单）后，静态脚本数门禁同步为 236、STARTUP-SOURCES 154（物理脚本仍 82）。 */
/* 2027-01-01 P1-16 新增 +rp/storycheckpoint.js +rp/storysettle.js +js/app_storypanels.js（加入 startup 源清单）后，静态脚本数门禁同步为 236、STARTUP-SOURCES 154（物理脚本仍 82）。 */
/* 2027-01-01 P1-14 新增 +rp/storymap.js +js/app_storymap.js（加入 startup 源清单）后，静态脚本数门禁同步为 236（P1-6c 为 227，P1-5 四模块后为 224，物理脚本仍 82）。 */
/* 2027-01-01 WP2 新增 +rp/fateline.js（P0 命运线目标层）后，静态脚本数门禁按真实值同步为 220。 */
/* 背景音乐自适应选曲静态接线回归：模块导出/脚本门禁/prompt 注入/chat 派发/wiring 剥离/app_bgm 自适应与手动接管。 */
"use strict";
const fs = require("fs");
const path = require("path");
const assert = require("assert");

let pass = 0, fail = 0;
function t(name, cond, extra){
  try{ assert.ok(cond, extra || ""); pass++; }
  catch(e){ fail++; console.log("FAIL:", name, extra ? "— " + extra : ""); }
}
function read(rel){ return fs.readFileSync(path.join(__dirname, "..", rel), "utf8"); }

const index = read("www/index.html");
const mod = read("www/rp/bgm_auto.js");
const prompt = read("www/rp/prompt.js");
const chat = read("www/rp/chat.js");
const wiring = read("www/rp/wiring.js");
const appBgm = read("www/js/app_bgm.js");
const appJs = read("www/app.js");
const style = read("www/style.css");
const scripts = [...index.matchAll(/<script\b[^>]*\bsrc="([^"]+)"/g)].map(m => m[1]);

/* ================= 1. 模块与脚本接线 ================= */
t("index 加载 rp/bgm_auto.js", scripts.includes("rp/bgm_auto.js"));
t("rp/bgm_auto.js 紧跟在 rp/bgm.js 之后", scripts.indexOf("rp/bgm_auto.js") === scripts.indexOf("rp/bgm.js") + 1);
/* 2026-12-31 新增 +rp/smallphone.js +js/app_smallphone.js（小手机语音/转账/心声彩蛋纯模块 + 独立 overlay 原型）后，脚本数门禁按真实值同步为 220。 */
t("index 静态脚本数为 236", scripts.length === 236, "当前 " + scripts.length);
t("index 无远程脚本", scripts.every(s => !/^(?:https?:)?\/\//i.test(s)));
t("rp/bgm_auto.js 显式导出 globalThis.RP_BGM_AUTO", /globalThis\.RP_BGM_AUTO\s*=\s*api/.test(mod));
t("rp/bgm_auto.js 兼容 CommonJS", /module\.exports\s*=\s*api/.test(mod));
t("rp/bgm_auto.js 无 eval / new Function / 动态 script", !/\beval\s*\(/.test(mod) && !/new\s+Function\b/.test(mod) && !/createElement\s*\(\s*["']script["']\s*\)/.test(mod));
t("rp/bgm_auto.js 无 innerHTML 注入", !/\.innerHTML\b/.test(mod));
t("rp/bgm_auto.js 含存储键 auto/manual/choice", mod.includes("nd_rp_bgm_auto_v1") && mod.includes("nd_rp_bgm_manual_v1::") && mod.includes("nd_rp_bgm_choice_v1::"));
t("rp/bgm_auto.js 导出全部接口", ["buildPrompt", "promptFor", "parseBlock", "stripBlock", "normalizeKey", "matchSelection", "loadAutoCfg", "saveAutoCfg", "setEnabled", "isLocked", "lock", "unlock", "shouldSwitch", "resolveSelection"].every(k => new RegExp("\\b" + k + "\\s*:").test(mod)));
t("www/app.js 仍 <=3000 行且不含自适应配乐代码", appJs.split("\n").length <= 3000 && !/RP_BGM_AUTO|fs:bgm-choice|BGM/.test(appJs));

/* ================= 2. 脚本数门禁同步到 214（+rp/points.js / +rp/theater_light.js / +rp/worldtick.js） ================= */
const gateExpect = [
  ["tests/test_p1_media.js", ["<= 236", "+rp/bgm_auto.js", "+rp/points.js", "+rp/theater_light.js"]],
  ["tests/test_pf6_lazy_groups.js", ["<= 236", "+rp/bgm_auto.js", "+rp/points.js", "+rp/theater_light.js"]],
  ["tests/test_calendar_wire.js", ["<= 236", "+rp/bgm_auto.js", "+rp/points.js", "+rp/theater_light.js"]],
  ["tests/test_selfcheck_wire.js", ["<= 236", "+rp/bgm_auto.js", "+rp/points.js", "+rp/theater_light.js"]],
  ["tests/test_lines_wire.js", ["<= 236", "+rp/bgm_auto.js", "+rp/points.js", "+rp/theater_light.js"]],
  ["tests/test_imgwire.js", ["<= 236", "+rp/bgm_auto.js", "+rp/points.js", "+rp/theater_light.js"]],
  ["tests/test_gm_wire.js", ["<= 236", "+rp/bgm_auto.js", "+rp/points.js", "+rp/theater_light.js"]],
  ["tests/test_gm_finish.js", ["=== 236", "+rp/bgm_auto.js", "+rp/points.js", "+rp/theater_light.js"]],
  ["tests/test_space.js", ["<= 236", "+rp/bgm_auto.js", "+rp/points.js", "+rp/theater_light.js"]],
  ["tests/test_theater.js", ["<= 236", "+rp/bgm_auto.js", "+rp/points.js", "+rp/theater_light.js"]],
  ["tests/test_bgm_wire.js", ["=== 236", "+rp/bgm_auto.js", "+rp/points.js", "+rp/theater_light.js"]]
];
gateExpect.forEach(([file, needles]) => {
  const src = read(file);
  t(file + " 同步脚本数 236 并注明 +rp/bgm_auto.js / +rp/points.js / +rp/theater_light.js", needles.every(n => src.includes(n)));
});

/* ================= 3. prompt.js ================= */
t("prompt BP_DISABLEABLE 含 bgm_auto",
  /var BP_DISABLEABLE\s*=\s*\[[\s\S]*?"bgm_auto"[\s\S]*?\];/.test(prompt));
t("prompt 四套 PRESETS 均加入 bgm_auto 且优先级约 41",
  (prompt.match(/bgm_auto:\s*41/g) || []).length === 4);
t("prompt 读取 ctx.bgmAuto 并 trim", /__bgmAutoText\s*=\s*\(ctx && ctx\.bgmAuto != null\)\s*\?\s*String\(ctx\.bgmAuto\)\.trim\(\)\s*:\s*""/.test(prompt));
t("prompt 通过 add(\"bgm_auto\", ...) 注入（空串由 add 过滤）", /add\("bgm_auto",\s*__bgmAutoText\)/.test(prompt));
t("prompt ST parts 含 bgm_auto 且受 __bpOff 门控",
  /bgm_auto:\s*\(!__bpOff\("bgm_auto"\)\s*&&\s*__bgmAutoText\)\s*\?\s*__bgmAutoText\s*:\s*""/.test(prompt));
t("prompt ST 分支插入「背景音乐选曲」system 条目",
  /if\(parts\.bgm_auto\)\{[\s\S]{0,1200}name:\s*"背景音乐选曲"[\s\S]{0,300}marker:\s*false[\s\S]{0,200}group:\s*"App 分段"/.test(prompt));
t("prompt 自动关闭/空串时不产生 bgm_auto 节点（条件插入）",
  /if\(parts\.bgm_auto\)\{/.test(prompt) && /add\("bgm_auto",\s*__bgmAutoText\)/.test(prompt));

/* ================= 4. chat.js ================= */
t("chat send ctx 传入 bgmAuto", /bgmAuto:\s*__bgmAutoText\b/.test(chat));
t("chat regenerate ctx 传入 bgmAuto", /bgmAuto:\s*__bgmAutoTextRe\b/.test(chat));
t("chat 群聊 genOneSpeaker ctx 传入 bgmAuto", /bgmAuto:\s*__bgmAutoTextSpk\b/.test(chat));
t("chat 调用 RP_BGM_AUTO.promptFor 且使用 chatKey(runId, name)", /RP_BGM_AUTO\.promptFor\(/.test(chat) && /chatKey\(runId,\s*name\)/.test(chat));
t("chat prompt 调用有模块/函数守卫并可 catch", /typeof RP_BGM_AUTO !== "undefined"[\s\S]{0,200}typeof RP_BGM_AUTO\.promptFor === "function"/.test(chat));
t("chat 派发内部事件 fs:bgm-choice", /window\.dispatchEvent\(new CustomEvent\("fs:bgm-choice"/.test(chat));
t("chat 派发事件带 window/CustomEvent 守卫与 try/catch", /typeof window !== "undefined"[\s\S]{0,200}typeof CustomEvent === "function"[\s\S]{0,300}catch\(e\)/.test(chat));
t("chat 4 个 settleReply 点均调用 dispatchBgmChoice（>=4 次）",
  (chat.match(/dispatchBgmChoice\(/g) || []).length >= 5);
t("chat 事件 detail 含 scope/title/artist", /detail\s*=\s*\{scope:\s*scope,\s*title:\s*ch\.title,\s*artist:\s*ch\.artist\}/.test(chat));
t("chat 选曲写入消息元数据 .bgm（send/regen/group/traverse 均覆盖，>=6 处）",
  (chat.match(/\.bgm\s*=\s*__bgmMeta/g) || []).length >= 6);
t("chat bgmChoice 只取 title/artist，不拼正文",
  /function bgmChoiceOf\(wireRes\)[\s\S]{0,400}return \{title:\s*String\(ch\.title\),\s*artist:\s*String\(ch\.artist \|\| ""\)\}/.test(chat));

/* ================= 5. wiring.js ================= */
const iSelfcheck = wiring.indexOf("cleanSelfcheckReply(rawText)");
const iBgmStrip = wiring.indexOf("__BA.stripBlock(__bgmRaw)");
const iApplyReply = wiring.indexOf("RP_VARS.applyReply");
t("wiring settleReply 先剥离 selfcheck 再处理 BGM 块再进入 RP_VARS.applyReply",
  iSelfcheck >= 0 && iBgmStrip > iSelfcheck && iApplyReply > iBgmStrip);
t("wiring 对未改动的回复零变化（changed 才替换 rawText）",
  /if\s*\(__bgmStripped && __bgmStripped\.changed\)\s*\{[\s\S]{0,120}rawText = __bgmStripped\.text/.test(wiring));
t("wiring 从原始含块文本 parseBlock 取 selection",
  /__bgmRaw = rawText;[\s\S]{0,500}parseBlock\(__bgmRaw\)/.test(wiring));
t("wiring 落盘 nd_rp_bgm_choice_v1::<scope> 含 title/artist/at",
  /saveJSON\("nd_rp_bgm_choice_v1::" \+ __bgmScope,[\s\S]{0,200}title:\s*__bgmChoice\.title,[\s\S]{0,100}artist:\s*__bgmChoice\.artist,[\s\S]{0,100}at:\s*Date\.now\(\)/.test(wiring));
t("wiring 所有 settleReply 返回路径经 __withBgm 带 bgmChoice/bgmChanged",
  (wiring.match(/__withBgm\(/g) || []).length >= 4 &&
  /p\.bgmChanged = !!__bgmChanged;[\s\S]{0,60}p\.bgmChoice = __bgmChoice;/.test(wiring));
t("wiring scope 用 chatKey 并有兜底", /__ck\(opts\.runId \|\| "", opts\.name \|\| ""\)/.test(wiring));

/* ================= 6. app_bgm.js 自适应与手动接管 ================= */
t("app_bgm 有 getAuto/currentChatScope/lockManual", /function getAuto\(\)/.test(appBgm) && /function currentChatScope\(\)/.test(appBgm) && /function lockManual\(\)/.test(appBgm));
t("app_bgm userTouch 保留 __bgmUserEpoch 并调用 lockManual", /function userTouch\(\)\{[\s\S]{0,220}__bgmUserEpoch[\s\S]{0,120}lockManual\(\);/.test(appBgm));
t("app_bgm lockManual 写手动锁并刷新，不递归 userTouch",
  (() => {
    const s = appBgm.indexOf("function lockManual()");
    const e = appBgm.indexOf("function readLastSwitchAt()", s);
    const seg = appBgm.slice(s, e);
    return seg.includes("A.lock(scope)") && !seg.includes("userTouch()");
  })());
t("app_bgm 监听了 fs:bgm-choice 内部事件", /window\.addEventListener\("fs:bgm-choice"/.test(appBgm));
t("app_bgm 自适应处理调用 resolveSelection / shouldSwitch / addTrack / saveState / playAt",
  ["probeFn", "A.resolveSelection(", "A.shouldSwitch(prev, track", "B.addTrack(", "B.saveState(st)", "B.playAt(idx)"].every(x => appBgm.includes(x)));
t("app_bgm 搜索前与 await 后都复查自动开关/手动锁",
  (appBgm.match(/A\.loadAutoCfg\(\)/g) || []).length >= 3 &&
  (appBgm.match(/A\.isLocked\(scope\)/g) || []).length >= 2);
t("app_bgm needsGesture 不报错并设置待播提示", /playRes && playRes\.needsGesture/.test(appBgm) && /setAutoPending\(track\)/.test(appBgm));
t("app_bgm 自动播放成功后才写 last switch 记录", /AUTO_LAST_KEY = "nd_rp_bgm_last_switch_v1"/.test(appBgm) && /markLastSwitch\(track, now\)/.test(appBgm));
t("app_bgm 未找到选曲有轻量提示文案", /未找到角色选曲：/.test(appBgm));
t("app_bgm 面板提供自动配乐 checkbox 与文案", /id="bgmAutoOn"/.test(appBgm) && /自动配乐（按剧情选曲）/.test(appBgm));
t("app_bgm 面板 checkbox 改动保存配置且不调用 userTouch",
  (() => {
    const s = appBgm.indexOf('if(t.id === "bgmAutoOn")');
    const e = appBgm.indexOf("var B = getBgm();", s);
    const seg = appBgm.slice(s, e);
    return seg.includes("A.setEnabled(!!t.checked)") && !seg.includes("userTouch()");
  })());
t("app_bgm 手动锁提示行与恢复自动按钮", ["bgmAutoLockRow", "自动配乐已暂停（手动选曲）", 'data-bgm-act="auto-unlock"', "恢复自动"].every(x => appBgm.includes(x)));
t("app_bgm auto-unlock 解锁并恢复 enabled，不调用 userTouch",
  (() => {
    const s = appBgm.indexOf('if(act === "auto-unlock")');
    const e = appBgm.indexOf('if(act === "stype")', s);
    const seg = appBgm.slice(s, e);
    return seg.includes("A.unlock(scope)") && seg.includes("A.setEnabled(true)") && !seg.includes("userTouch()");
  })());
t("app_bgm 迷你条有待播自动选曲按钮与点击处理", /id="bgmMiniAuto"/.test(appBgm) && /data-bgm-act="mini-auto"/.test(appBgm) && /act === "mini-auto"/.test(appBgm));
t("app_bgm 动态文本走 textContent，不插值远端 HTML", /\.textContent\s*=/.test(appBgm) && !/innerHTML\s*=\s*[^;]*\$\{/.test(appBgm) && !/innerHTML\s*=\s*[^;]*\b(?:tr\.title|track\.title|detail\.title|ch\.title|pending\.title)\b/.test(appBgm));
t("app_bgm 仍使用 esc() 且无内联 onclick / alert", /esc\(/.test(appBgm) && !/onclick\s*=/i.test(appBgm) && !/\balert\s*\(/.test(appBgm));
t("app_bgm 手动播放/搜索仍保留 userTouch 调用点", (appBgm.match(/userTouch\(\)/g) || []).length >= 8);
t("style.css 含自适应 checkbox 与迷你条待播样式", style.includes(".bgm-auto-chk") && style.includes(".bgm-mini-auto"));

  t("chat 派发 fallback 兜底信号", /bgmPromptForScope\(scope\)/.test(chat) && /fallback: true/.test(chat));
  t("app_bgm 调用 resolveMood 兜底", appBgm.includes("A.resolveMood(") && appBgm.includes("fallbackText"));
  console.log(`bgm_auto_wire: ${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
