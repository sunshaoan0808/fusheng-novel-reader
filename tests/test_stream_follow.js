/* UI-FIX P0-1/P0-2 回归：跟随意图只在一轮开始时锁定；流式气泡使用完成段落 + 单一尾段文本节点。 */
const fs = require("fs");
const path = require("path");
const root = fs.existsSync("assets/www") ? "assets/www" : "www";
/* PF-6：流式阅读层已原样并入相邻的 app_picker.js，断言仍检查同一实现。 */
const follow = fs.readFileSync(path.join(root, "js/app_picker.js"), "utf8");
const plot = fs.readFileSync(path.join(root, "js/app_plotline.js"), "utf8");
const prefs = fs.readFileSync(path.join(root, "js/app_prefs.js"), "utf8");
let pass = 0, fail = 0;
function t(name, ok){ ok ? pass++ : (fail++, console.log("FAIL:", name)); }

t("跟随状态有显式开始入口", /function streamFollowBegin\s*\(/.test(follow));
t("开始时使用48px跟随阈值", /<=\s*48(?:\s*\*?\s*px)?/.test(follow) || /STREAM_FOLLOW_BOTTOM_PX\s*=\s*48/.test(follow));
t("用户位移超过8px锁死本轮", /8/.test(follow) && /userDelta|userDistance/.test(follow));
t("滚动事件忽略同一批程序滚动", /streamFollowMarkProgrammatic/.test(follow) && /requestAnimationFrame/.test(follow));
t("回到底部提供显式恢复", /streamFollowResume/.test(follow));
t("生成开始接通跟随锁", /streamFollowBegin\(log\)/.test(plot));
t("打字机开始接通跟随锁", /streamFollowBegin\(log\)/.test(prefs));
t("流式不再每帧调用chatNearBottom决定跟随", !/const follow = chatNearBottom\(\)/.test(plot) && /streamFollowCanFollow/.test(plot));
t("打字机不再每帧用near决定跟随", !/const near = chatNearBottom\(\)/.test(prefs) && /streamFollowObserveScroll/.test(prefs));
t("流式有单一尾段textContent写入", /streamRenderIncremental/.test(plot) && /tail\.textContent/.test(follow));
t("流式不再每帧替换live innerHTML", !/el\.innerHTML\s*=/.test(plot.slice(plot.indexOf("function streamToken"), plot.indexOf("window\.sendChat"))));
const twBody = prefs.slice(prefs.indexOf("function twStart"), prefs.indexOf("try{ document.addEventListener("));
t("打字机逐帧走增量渲染", /streamRenderIncremental/.test(twBody) && /streamRenderFinalize/.test(twBody));
t("打字机只在完成态允许最终innerHTML", /if\(done\)\{[\s\S]{0,180}streamRenderFinalize/.test(twBody));
console.log(`\nstream follow/render: ${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
