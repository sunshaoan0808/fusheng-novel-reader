/* 2027-01-01 P2 新增 +rp/plotendinghook.js（加入 startup 源清单）后，静态脚本数门禁同步为 236、STARTUP-SOURCES 154（物理脚本仍 82）。 */
/* 2027-01-01 P2 新增 +rp/plotending.js +rp/plotendingruntime.js +js/app_plotending.js（加入 startup 源清单）后，静态脚本数门禁同步为 236、STARTUP-SOURCES 154（物理脚本仍 82）。 */
/* 2027-01-01 P1-16 新增 +rp/storycheckpoint.js +rp/storysettle.js +js/app_storypanels.js（加入 startup 源清单）后，静态脚本数门禁同步为 236、STARTUP-SOURCES 154（物理脚本仍 82）。 */
/* 2027-01-01 P1-14 新增 +rp/storymap.js +js/app_storymap.js（加入 startup 源清单）后，静态脚本数门禁同步为 236（P1-6c 为 227，P1-5 四模块后为 224，物理脚本仍 82）。 */
/* 2027-01-01 WP2 新增 +rp/fateline.js（P0 命运线目标层）后，静态脚本数门禁按真实值同步为 220。 */
/* P1 背景音乐接线静态回归：脚本顺序/脚本数门禁/前端接线/TTS 避让/安全约束。 */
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
const bgm = read("www/rp/bgm.js");
const appBgm = read("www/js/app_bgm.js");
const tts = read("www/js/app_tts.js");
const style = read("www/style.css");
const p1 = read("tests/test_p1_media.js");
const pf6 = read("tests/test_pf6_lazy_groups.js");
const cal = read("tests/test_calendar_wire.js");
const indexMd = read("www/js/INDEX.md");
const charJs = read("www/js/app_character.js");
const settingsJs = read("www/js/app_chat_settings.js");

const scriptSrcs = [...index.matchAll(/<script\b[^>]*\bsrc="([^"]+)"/g)].map(m => m[1]);
/* P1-14/P1-16/P2: js/app_storymap.js、js/app_storypanels.js 与 js/app_plotending.js 随 STARTUP-SOURCES 打包，
 * 不是 app.js 前的 app 分段，排除出分段序列。 */
const appScripts = scriptSrcs.filter(s => /^js\/app_[a-z_]+\.js$/.test(s)
  && s !== "js/app_storymap.js" && s !== "js/app_storypanels.js" && s !== "js/app_plotending.js");

/* ================= 1. index.html 顺序与数量 ================= */
/* 2026-12-19 新增 +rp/points.js（点 · 每日日程）后静态脚本数同步为 200；新增 +rp/theater_light.js +js/app_theater_light.js 后同步为 203；新增 +rp/worldtick.js 后同步为 217；2026-12-31 新增 +rp/smallphone.js +js/app_smallphone.js（小手机语音/转账/心声彩蛋纯模块 + overlay 原型）后同步为 220。 */
t("index 静态脚本恰为 236（+rp/bgm.js +js/app_bgm.js +rp/bgm_auto.js +rp/theater_face.js +js/app_theater_face.js +rp/pcomments.js +js/app_pcomments.js +rp/points.js +rp/theater_light.js +js/app_theater_light.js +rp/worldtick.js +rp/smallphone.js +js/app_smallphone.js）", scriptSrcs.length === 236, "当前 " + scriptSrcs.length);
t("index 含 rp/bgm.js", scriptSrcs.includes("rp/bgm.js"));
t("index 含 js/app_bgm.js", scriptSrcs.includes("js/app_bgm.js"));
t("index 无远程脚本 URL", scriptSrcs.every(s => !/^(?:https?:)?\/\//i.test(s)));
const iBgmRp = scriptSrcs.indexOf("rp/bgm.js");
const iFirstApp = scriptSrcs.findIndex(s => s.startsWith("js/app_")
  && s !== "js/app_storymap.js" && s !== "js/app_storypanels.js" && s !== "js/app_plotending.js");
const iAppBgm = scriptSrcs.indexOf("js/app_bgm.js");
const iPrefrank = scriptSrcs.indexOf("js/app_prefrank.js");
const iAppJs = scriptSrcs.indexOf("app.js");
t("rp/bgm.js 在 app 分段之前加载", iBgmRp > 0 && iBgmRp < iFirstApp);
t("js/app_bgm.js 在 app_prefrank.js 之后", iAppBgm > iPrefrank && iPrefrank > 0);
t("js/app_bgm.js 为 app 分段 32（后接 js/app_theater_face.js 分段 33、js/app_pcomments.js 分段 34、js/app_theater_light.js 分段 35、js/app_smallphone.js 分段 36，再紧挨 app.js）", iAppJs === iAppBgm + 5 && appScripts[appScripts.length - 5] === "js/app_bgm.js" && appScripts[appScripts.length - 4] === "js/app_theater_face.js" && appScripts[appScripts.length - 3] === "js/app_pcomments.js" && appScripts[appScripts.length - 2] === "js/app_theater_light.js" && appScripts[appScripts.length - 1] === "js/app_smallphone.js");
t("js/app_bgm.js 保持 app 分段 32 连续编号（总分段 36，新增小手机分段 36）", appScripts.length === 36 && appScripts.indexOf("js/app_bgm.js") === 31 && appScripts.indexOf("js/app_theater_face.js") === 32 && appScripts.indexOf("js/app_pcomments.js") === 33 && appScripts.indexOf("js/app_theater_light.js") === 34 && appScripts.indexOf("js/app_smallphone.js") === 35);

/* ================= 2. 脚本数门禁同步 ================= */
t("test_p1_media 上限 236 且注明新增双文件", p1.includes("<= 236") && p1.includes("+rp/bgm.js") && p1.includes("+js/app_bgm.js") && p1.includes("+rp/bgm_auto.js"));
t("test_pf6_lazy_groups 上限 236 且注明新增双文件", pf6.includes("<= 236") && pf6.includes("+rp/bgm.js") && pf6.includes("+js/app_bgm.js") && pf6.includes("+rp/bgm_auto.js"));
t("test_calendar_wire 上限 236 且注明新增双文件", cal.includes("<= 236") && cal.includes("+rp/bgm.js") && cal.includes("+js/app_bgm.js") && cal.includes("+rp/bgm_auto.js"));
t("test_p1_media 保留旧 +rp 列表断言串", p1.includes("+rp/lines.js") && p1.includes("+rp/imglook.js") && p1.includes("+rp/events.js"));
t("test_pf6_lazy_groups 保留旧 +rp 列表断言串", pf6.includes("+rp/imglook.js") && pf6.includes("+rp/events.js") && pf6.includes("+rp/darklines.js"));
t("test_calendar_wire 保留旧 +rp 列表断言串", cal.includes("+rp/imglook.js") && cal.includes("+rp/events.js") && cal.includes("+rp/darklines.js"));
t("www/js/INDEX.md 记录分段 32 / app_bgm.js", /分段 32/.test(indexMd) && indexMd.includes("js/app_bgm.js"));
t("tests 目录无残留 <= 190 / === 190 门禁", (() => {
  const files = fs.readdirSync(path.join(__dirname)).filter(f => /^test_.*\.js$/.test(f));
  return files.every(f => {
    if(f === "test_bgm_wire.js") return true;
    const s = fs.readFileSync(path.join(__dirname, f), "utf8");
    return !/<= 190|=== 190|<=190/.test(s);
  });
})());

/* ================= 3. app_bgm 接线静态 ================= */
const needCalls = [
  "RP_BGM.search(", "RP_BGM.discover(", "RP_BGM.resolvePlaylist(", "RP_BGM.playlist(",
  "RP_BGM.song(", "RP_BGM.playQueue(", "RP_BGM.playAt(", "RP_BGM.toggle(",
  "RP_BGM.next(", "RP_BGM.prev(", "RP_BGM.stop(", "RP_BGM.seek(",
  "RP_BGM.setVolume(", "RP_BGM.setMode(", "RP_BGM.loadState(", "RP_BGM.saveState(",
  "RP_BGM.getPlaybackInfo(", "RP_BGM.onStateChange(", "RP_BGM.account(",
  "RP_BGM.loginQr(", "RP_BGM.loginCheck(", "RP_BGM.logout(", "RP_BGM.loadCfg(", "RP_BGM.saveCfg("
];
needCalls.forEach(c => t("app_bgm 调用 " + c, appBgm.includes(c)));
t("app_bgm 使用 esc()", /esc\(/.test(appBgm));
t("app_bgm 无内联 onclick 属性", !/onclick\s*=/i.test(appBgm));
t("app_bgm 无 alert()", !/\balert\s*\(/.test(appBgm));
t("app_bgm 无私有转义函数复制", !/function\s+(?:esc|escH|jq|jqJ|escapeHtml)\s*\(/.test(appBgm));
t("app_bgm 无未转义模板插值（无 ${）", !appBgm.includes("${"));
t("app_bgm 封面 URL 协议白名单", /https\?:\\\/\\\//.test(appBgm) && /data:image/.test(appBgm));
t("app_bgm 二维码 URL 白名单只允许 data:image / https", /safeQrImageUrl/.test(appBgm) && /data:image/.test(appBgm) && /\^https:/.test(appBgm));
t("app_bgm 注册状态变化回调刷新面板/迷你条", /onStateChange\(function\(info\)/.test(appBgm) && /syncMiniBar\(\)/.test(appBgm));
t("app_bgm 有 error bar role=alert", /role="alert"/.test(appBgm));
t("app_bgm 有播放/暂停/上下一首/进度/音量/三模式", ["bgmToggleBtn", "data-bgm-act=\"prev\"", "data-bgm-act=\"next\"", "bgmSeek", "bgmVol", "data-mode=\"list\"", "data-mode=\"one\"", "data-mode=\"shuffle\""].every(x => appBgm.includes(x)));
t("app_bgm 有搜索歌曲/歌单切换与结果区", ["bgmSearchQ", "data-type=\"song\"", "data-type=\"playlist\"", "bgmSearchList"].every(x => appBgm.includes(x)));
t("app_bgm 有歌单链接解析输入与整张播放", ["bgmPlInput", "resolve-pl", "play-all-pl", "queue-all-pl"].every(x => appBgm.includes(x)));
t("app_bgm 有发现/我的/扫码登录/轮询/登出", ["bgmDisBtn", "bgmAcct", "bgmQrBtn", "loginQr", "loginCheck", "bgmOutBtn"].every(x => appBgm.includes(x)));
t("app_bgm 有队列删除/清空/当前高亮", ["rm-q", "clear-q", "classList.add(\"on\")", "removeTrack(", "clearQueue("].every(x => appBgm.includes(x)));
t("app_bgm 有设置折叠 details 与 base/token 输入", ["<details", "bgmBase", "bgmToken", "save-cfg"].every(x => appBgm.includes(x)));
t("app_bgm 有 loading/失败/空状态与游客可搜索兜底", ["搜索中", "加载", "没有找到", "为空", "游客搜索可用", "加载失败"].every(x => appBgm.includes(x)));
t("app_bgm 面板关闭不调用 stop（只隐藏）", /function closeBgmPanel\(\)[\s\S]*?stopQrPoll\(\)/.test(appBgm) && !/function closeBgmPanel\(\)[\s\S]{0,500}\.stop\(\)/.test(appBgm));
t("app_bgm 刷新后恢复队列不自动播放（open 不调用 play）", /function openBgmPanel\(\)[\s\S]*?renderNow\(\)/.test(appBgm) && !/function openBgmPanel\(\)[\s\S]{0,900}RP_BGM\.(?:playAt|resume|playQueue)\(/.test(appBgm));
t("app_bgm 手动操作递增 __bgmUserEpoch", /__bgmUserEpoch/.test(appBgm) && /function userTouch\(\)/.test(appBgm));
t("app_bgm 迷你条只挂小助手槽位，不再塞 chatbar/body", /document\.getElementById\("asst_bgm_slot"\)/.test(appBgm) && /slot\.appendChild\(mini\)/.test(appBgm) && !/insertBefore\(mini, bar\)/.test(appBgm) && !/document\.body\.appendChild\(mini\)/.test(appBgm));
t("app_bgm MutationObserver 对无 MutationObserver 环境有 guard", /typeof MutationObserver !== "function"/.test(appBgm));
t("app_bgm 导出 window.openBgmPanel 与 window.bgPanel", /window\.openBgmPanel\s*=/.test(appBgm) && /window\.bgPanel\s*=/.test(appBgm));
t("app_bgm 整文件包在 IIFE 内避免顶层污染", /^\(function\(\)\{/m.test(appBgm) && /^\}\)\(\);?\s*$/m.test(appBgm));

/* ================= 4. 入口接线 ================= */
t("角色档案页有 openBgmPanel 按钮", /openBgmPanel\(\)/.test(charJs));
t("聊天设置页快捷入口有 openBgmPanel 按钮", /openBgmPanel\(\)/.test(settingsJs) && settingsJs.includes("快捷入口"));
t("全局设置页入口由 app_bgm 注入且用 addEventListener", /ensureSettingsEntry/.test(appBgm) && /btn\.addEventListener\("click"/.test(appBgm) && /ENTRY_ID = "bgmSetEntry"/.test(appBgm));

/* ================= 5. TTS 避让 ================= */
t("app_tts 声明 TTS_BGM_HOLD 状态", /TTS_BGM_HOLD\s*=/.test(tts));
t("app_tts 开始前调用 RP_BGM.pause()", tts.includes("RP_BGM.pause()"));
t("app_tts 结束时调用 RP_BGM.resume()", tts.includes("RP_BGM.resume()"));
t("app_tts 用 getPlaybackInfo 判断 BGM 是否在播", /getPlaybackInfo\(\)/.test(tts) && /info\.playing/.test(tts));
t("app_tts 记录 __bgmUserEpoch 并在释放时比对", /__bgmUserEpoch/.test(tts) && /!==\s*wasEpoch/.test(tts));
t("app_tts 提供 ttsBgmHoldStart / Release 双向函数", /function ttsBgmHoldStart\(\)/.test(tts) && /function ttsBgmHoldRelease\(\)/.test(tts));
t("ttsBgmHoldStart 有 try/catch 且未激活只暂停一次", /function ttsBgmHoldStart\(\)[\s\S]*?try\{[\s\S]*?if\(TTS_BGM_HOLD\.active\) return/.test(tts) && /catch\(e\)/.test(tts));
t("ttsBgmHoldRelease 有 try/catch 且用户操作后不恢复", /function ttsBgmHoldRelease\(\)[\s\S]*?try\{[\s\S]*?catch\(e\)/.test(tts) && /用户.*手动操作[\s\S]*?不自动恢复/.test(tts));
t("ttsStop 释放 BGM hold", /function ttsStop\(\)\{[\s\S]*?ttsBgmHoldRelease\(\);[\s\S]*?\}/.test(tts));
t("手动 ttsMsg 网络播放前 hold 且 catch 释放", (() => {
  const start = tts.indexOf("window.ttsMsg");
  const end = tts.indexOf("function ttsStop", start);
  const seg = tts.slice(start, end);
  return seg.includes("ttsBgmHoldStart()") && seg.includes("ttsBgmHoldRelease()") && seg.indexOf("ttsBgmHoldStart()") < seg.indexOf("await a.play()");
})());
t("手动 ttsMsg 本地 speechSynthesis 前 hold", (() => {
  const start = tts.indexOf("window.ttsMsg");
  const end = tts.indexOf("function ttsStop", start);
  const seg = tts.slice(start, end);
  return seg.includes("ttsBgmHoldStart()") && seg.indexOf("ttsBgmHoldStart()") < seg.indexOf("speechSynthesis.speak(u)");
})());
t("autoTtsMsg 本地/远端播放前 hold 且失败路径释放", (() => {
  const start = tts.indexOf("window.autoTtsMsg");
  const seg = tts.slice(start);
  return seg.includes("ttsBgmHoldStart();") && /ttsBgmHoldStart\(\);\s*speakNext\(\);/.test(seg) && seg.indexOf("ttsBgmHoldStart();") < seg.indexOf("a.play()") && seg.includes("ttsBgmHoldRelease()");
})());
t("TTS 避让不改 ttsMsg/autoTtsMsg 其它功能语义（仍保留语音缓存/分段）", tts.includes("ttsCache[k]") && tts.includes("ttsChunkText(text, 160)") && tts.includes("a.play().catch("));

/* ================= 6. 安全与远程依赖 ================= */
t("rp/bgm.js 无 eval / new Function", !/\beval\s*\(/.test(bgm) && !/new\s+Function\b/.test(bgm));
t("rp/bgm.js 无动态 script 注入", !/createElement\s*\(\s*["']script["']\s*\)/.test(bgm) && !/<script\b/i.test(bgm));
t("app_bgm 无动态 script 注入/eval", !/createElement\s*\(\s*["']script["']\s*\)/.test(appBgm) && !/\beval\s*\(/.test(appBgm) && !/new\s+Function\b/.test(appBgm));
t("rp/bgm.js 仅通过 fetch 访问可配网关", /_setFetch/.test(bgm) && /fetchOverride|root\.fetch/.test(bgm) && /X-FS-Music-Token/.test(bgm));
t("rp/bgm.js 默认 base 为浮生音乐网关", /https:\/\/fusheng\.claw\.ssan\.me\/__music/.test(bgm));
t("rp/bgm.js 错误消息脱敏 token", /_sanitize/.test(bgm) && /\*\*\*/.test(bgm));
t("rp/bgm.js 导出 globalThis.RP_BGM", /globalThis\.RP_BGM\s*=/.test(bgm));
t("rp/bgm.js 有队列/接口/播放器/状态监听导出", ["search", "discover", "resolvePlaylist", "playlist", "song", "lyrics", "account", "loginQr", "loginCheck", "logout", "playAt", "playQueue", "toggle", "pause", "resume", "next", "prev", "stop", "seek", "getPlaybackInfo", "onStateChange", "loadState", "saveState"].every(x => new RegExp("\\b" + x + "\\b").test(bgm)));
t("rp/bgm.js 自动播放被拦截时返回 needsGesture 不算错误", /NotAllowedError/.test(bgm) && /needsGesture/.test(bgm));
t("rp/bgm.js 音频错误最多重试一次再跳下一首", /retryCount\s*<\s*1/.test(bgm) && /failStreak/.test(bgm));
t("style.css 含面板/遮罩/迷你条样式", [".bgm-overlay", ".bgm-scrim", ".bgm-sheet", ".bgm-mini", ".asst_bgm_slot"].every(x => style.includes(x)));
t("style.css 面板层级使用现有 z-index 变量", /\.bgm-overlay\{[^}]*z-index:var\(--z-modal\)/.test(style));
t("入口按钮不新增内联插值 onclick（无 HTML 注入）", /onclick="openBgmPanel\(\)"/.test(charJs) && /onclick="openBgmPanel\(\)"/.test(settingsJs) && !/\$\{[^}]*onclick="openBgmPanel/.test(charJs + settingsJs));
t("www/app.js 保持未改（不新增 bgm 逻辑，行数 <= 3000）", !/openBgmPanel|RP_BGM/.test(read("www/app.js")) && read("www/app.js").split("\n").length <= 3001);
t("手动点不可播曲会搜索同名可播版本兜底", appBgm.includes("resolveSelection({title: track.title, artist: track.artist}") && appBgm.includes("原曲不可播，已切换可播版本") && appBgm.includes("info.playable !== false"));
t("音乐网关二维码登录不要求 token、登出仍要求 token", (() => {
  const gw = read("deploy/music-gateway/server.js");
  return gw.includes("const protectedWrite = p === '/logout' || (p === '/account' && q.get('refresh') === '1');")
    && !gw.includes("p.startsWith('/login')");
})());

t("音乐网关请求走普通 fetch（不走仅放行 opencode 的原生白名单桥）", !read("www/rp/netfetch.js").includes("/\\/__music(?:\\/|$)/.test") && bgm.includes("root.fetch") && !bgm.includes("root.__apiFetch"));

console.log(`bgm_wire: ${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
