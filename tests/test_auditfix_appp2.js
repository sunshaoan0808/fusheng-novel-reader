/* aibox 审计 P2 修复回归（app.js 批）: 测试连接前置校验、心跳标题与行为一致、
 * 数据段去开发者口吻、锚点截断有提示、组团返回保身份、内联深色底改主题变量。 */
const fs = require("fs");
const WWW = fs.existsSync("assets/www") ? "assets/www" : "www";
let pass = 0, fail = 0;
const t = (n, c) => { c ? pass++ : (fail++, console.log("FAIL:", n)); };
const app = fs.readFileSync(WWW + "/app.js", "utf8");
t("testConn 前置校验", fs.readFileSync(WWW + "/js/app_prefs.js", "utf8").includes("先把接口地址、Key 和模型名填好再测试"));
t("心跳标题对齐行为", app.includes("心跳检查（只记录，不自动发送）") && !app.includes("主动消息 · 心跳检查"));
t("数据段文案已改", !app.includes("我会打新版 APK") && app.includes("新内容会随 App 版本更新"));
t("锚点截断有提示", app.includes("锚点最多保留 5 条，已舍弃多余的"));
t("组团返回走上一步", app.includes('if(main.mode === "soul") partyPickMainSoul(kind, id); else if(main.mode === "body") partyPickMainBody(kind, id);'));
t("肉身表单回填", app.includes('value="${_pm ? esc(_pm.wish || "") : ""}"'));
t("内联写死深色底清零", !app.includes("background:#100e0b"));
console.log(`\nappp2: ${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
