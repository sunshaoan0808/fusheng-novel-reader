/* aibox 审计首批修复回归 (2026-12-09, quick-opus55 出方案、主线落地):
 * A (P0) PIN 输错提示被 render() 抹掉 —— press 失败分支必须先 render 再 msg;
 * B (P1) 打字机分支只剥选项卡, scene/ooc/suot 协议原文在逐字播放时裸露 ——
 *   常规渲染与打字机共用 stripAssistantBody, 剥离顺序与成品一致。 */
const fs = require("fs");
const vm = require("vm");
const WWW = fs.existsSync("assets/www") ? "assets/www" : "www";
let pass = 0, fail = 0;
const t = (n, c) => { c ? pass++ : (fail++, console.log("FAIL:", n)); };
const src = fs.readFileSync(WWW + "/js/app_prefs.js", "utf8");

/* A: PIN 提示顺序 (源码接线守卫) */
t("A1 输错分支先 render 后 msg", src.includes("render(); msg(`PIN 错误, 还剩 ${r.left} 次机会`);"));
t("A2 旧顺序(先 msg 后 render)已消失", !src.includes("msg(`PIN 错误, 还剩 ${r.left} 次机会`); render();"));
t("A3 锁定分支仍不走 render 顺序改动", src.includes("if(r.locked){ msg(\"连续错误 5 次, 锁定 1 分钟\"); lockCount(); }"));

/* B: stripAssistantBody 行为 (vm 载入真实函数 + 桩解析器) */
const i0 = src.indexOf("function stripAssistantBody(");
t("B1 stripAssistantBody 已定义", i0 > 0);
let strip = null;
if (i0 > 0) {
  let depth = 0, k = src.indexOf("{", i0);
  const start = k;
  while (k < src.length) { if (src[k] === "{") depth++; else if (src[k] === "}") { depth--; if (!depth) break; } k++; }
  const fnSrc = src.slice(i0, k + 1);
  const sb = {
    parseOptCard: c => c.includes("<opts>") ? { full: "<opts>x</opts>" } : null,
    parseSuotCard: c => c.includes("<suot>") ? { full: "<suot>y</suot>" } : null,
    optCardHTML: () => "<card/>",
    parseOocTag: b => b.startsWith("【OOC 存档】") ? { tag: "OOC 存档", rest: b.replace("【OOC 存档】", "") } : null,
    parseSceneTail: b => b.includes("<scene>") ? { card: { place: "x" }, rest: b.replace(/<scene>[\s\S]*$/, "").trim() } : { card: null, rest: b },
  };
  vm.createContext(sb);
  vm.runInContext(fnSrc + "\nthis.__strip = stripAssistantBody;", sb);
  strip = sb.__strip;
}
if (strip) {
  const r1 = strip({ role: "assistant", content: "【OOC 存档】正文开始<opts>x</opts>后续<scene>地点:甲</scene>" }, 0, true);
  t("B2 正文剥净(无 opts/scene/OOC 原文)", !/(<opts>|<scene>|【OOC)/.test(r1.body) && r1.body.includes("正文开始"));
  t("B3 选项卡 HTML 产出", r1.cardHTML === "<card/>");
  t("B4 OOC 标签被摘出", !!r1.oocTag && r1.oocTag.tag === "OOC 存档");
  t("B5 场景卡被抽出", !!r1.sceneCard);
  const r2 = strip({ role: "user", content: "你好<scene>地点:甲</scene>" }, 1, false);
  t("B6 非 AI 消息原样返回", r2.body.includes("<scene>") && r2.cardHTML === "");
  const r3 = strip({ role: "assistant", content: "只有正文" }, 2, false);
  t("B7 无协议消息直通", r3.body === "只有正文" && !r3.sceneCard);
}
/* B 接线: renderChat 与打字机都走同一函数, 打字机不再单独 parseOptCard */
const twi = src.indexOf("const st0 = stripAssistantBody(m, lastAI, true);");
t("B8 打字机分支调用 stripAssistantBody", twi > 0);
t("B9 打字机旧 body0 剥离已消失", !src.includes("const body0 = oc0 ?"));
t("B10 renderChat 调用 stripAssistantBody", src.includes("const _st = stripAssistantBody(m, idx, idx===lastAI);"));

console.log(`\naibox1: ${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
