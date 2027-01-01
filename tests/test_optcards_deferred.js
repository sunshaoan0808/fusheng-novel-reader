/* 选项后置生成回归（2026-12-31）
 * 约束：
 *   1) 主叙事请求绝不注入 optCardsInstr（app 向 RP 层传 optCards:false）；
 *   2) 自由聊天不再自动出选项；只有原著线前台决策点（或显式入戏模式）才后置补选项；
 *   3) 补选项走独立调用（supplementOptCards / repairRoleplayOptCards），失败静默。
 */
"use strict";
const fs = require("fs"), vm = require("vm");

let pass = 0, fail = 0;
const t = (name, ok, extra) => {
  if (ok) pass++;
  else { fail++; console.log("FAIL:", name, extra ? (" :: " + extra) : ""); }
};

const ROOT = require("path").join(__dirname, "..");
const plotSrc = fs.readFileSync(require("path").join(ROOT, "www", "js", "app_plotline.js"), "utf8");
const chatSrc = fs.readFileSync(require("path").join(ROOT, "www", "rp", "chat.js"), "utf8");
const distillSrc = fs.readFileSync(require("path").join(ROOT, "www", "rp", "distill_builtin.js"), "utf8");
const appSrc = fs.readFileSync(require("path").join(ROOT, "www", "app.js"), "utf8");

function extract(src, name) {
  const re = new RegExp("(?:function\\s+" + name + "|(?:let|const|var)\\s+" + name + "\\s*=\\s*function)\\s*\\(");
  const m = src.match(re);
  if (!m) throw new Error("not found: " + name);
  const j = src.indexOf("{", m.index);
  let depth = 0;
  for (let k = j; k < src.length; k++) {
    if (src[k] === "{") depth++;
    else if (src[k] === "}") { depth--; if (!depth) return src.slice(m.index, k + 1); }
  }
  throw new Error("unbalanced: " + name);
}

const ctx = { console };
ctx.window = ctx; ctx.globalThis = ctx;
ctx.RP_PLOTRUN = { decisionNode: (travId) => (travId === "t-dec" ? { id: "n-dec" } : null) };
vm.createContext(ctx);
vm.runInContext(extract(plotSrc, "shouldAutoOptCards"), ctx);
vm.runInContext(extract(plotSrc, "resolveOptMode"), ctx);
const want = (trav, id, scene, mode) => vm.runInContext(`shouldAutoOptCards(${JSON.stringify(!!trav)}, ${JSON.stringify(id || "")}, ${JSON.stringify(!!scene)}, ${JSON.stringify(mode || "auto")})`, ctx);
const rmode = (cfg) => vm.runInContext(`resolveOptMode(${JSON.stringify(cfg || {})})`, ctx);

t("纯函数: 原著线决策点 -> 自动补选项", want(true, "t-dec", false) === true);
t("纯函数: 原著线非决策点 -> 不补", want(true, "t-other", false) === false);
t("纯函数: 自由聊天 -> 不补", want(false, "t-dec", false) === false);
t("纯函数: 入戏模式显式开启 -> 补", want(false, "", true) === true);
t("模式 off 关闭（即使决策点/入戏）", want(true, "t-dec", true, "off") === false);
t("模式 always 每轮都补（自由聊天/非决策）", want(false, "t-dec", false, "always") === true && want(true, "t-other", false, "always") === true);
t("模式 auto 仍只看决策点/入戏", want(true, "t-other", false, "auto") === false && want(true, "t-dec", false, "auto") === true);
t("旧配置 optCards=false 无 optMode -> off（保留用户主动关闭）", rmode({optCards: false}) === "off");
t("旧配置 optCards=true 无 optMode -> auto（自由聊天不自动塞选项）", rmode({optCards: true}) === "auto");
t("显式 optMode 优先于旧 optCards", rmode({optMode: "always", optCards: false}) === "always" && rmode({optMode: "off", optCards: true}) === "off");
t("UI: 设置提供 off/auto/always 三态下拉（无旧 r_optcards 复选框依赖）", (() => {
  const appSrc = fs.readFileSync(require("path").join(ROOT, "www", "app.js"), "utf8");
  return /id="r_optmode"/.test(appSrc) && /value="off"/.test(appSrc) && /value="auto"/.test(appSrc) && /value="always"/.test(appSrc)
    && /optMode:\(\(\$\("#r_optmode"\)/.test(appSrc) && !/document\.getElementById\("r_optcards"\)\.checked/.test(appSrc);
})());
t("UI 保存写入 optMode 且关闭时 optCards=false", (() => {
  const appSrc = fs.readFileSync(require("path").join(ROOT, "www", "app.js"), "utf8");
  return /optCards:\(\(\$\("#r_optmode"\)\?[^;]+!=="off"\), optMode:/.test(appSrc);
})());
t("纯函数: 决策点异常/缺模块不抛", (() => {
  const c = { console, RP_PLOTRUN: { decisionNode: () => { throw new Error("boom"); } } };
  c.window = c; c.globalThis = c;
  vm.createContext(c);
  vm.runInContext(extract(plotSrc, "shouldAutoOptCards"), c);
  return vm.runInContext("shouldAutoOptCards(true, 't', false)", c) === false;
})());

/* 主请求不注入选项：sendOpts 必须 optCards:false，且不再有 sendOpts.optCards=true */
const sendOptsBlock = plotSrc.match(/const sendOpts = \{[\s\S]*?\n\};/);
t("定位到 sendChatText 的 sendOpts", !!sendOptsBlock);
t("sendOpts 主请求 optCards:false", !!sendOptsBlock && /optCards:\s*false/.test(sendOptsBlock[0]));
t("app 层不再把 optCards 强制设为 true", !/sendOpts\.optCards\s*=\s*true/.test(plotSrc));
t("app 层不再按 rcfg.optCards 注入主请求", !/optCards:\s*!!rcfg\.optCards/.test(plotSrc));
t("sendTraverse 仍透传 sendOpts.optCards（此时为 false）", /optCards:\s*sendOpts\.optCards/.test(plotSrc));

/* 后置补选项：只在 __wantOpts 且当前仍在原决策点时触发；独立函数存在 */
t("存在 __wantOpts 判定", /let __wantOpts = false;/.test(plotSrc));
t("存在 __optStillWaiting 判定", /let __optStillWaiting = __wantOpts;/.test(plotSrc));
t("后置补选项调用 supplementOptCards", /supplementOptCards\(k, _la\.mid, _la\.content/.test(plotSrc));
t("后置 roleplay 选项调用 repairRoleplayOptCards", /repairRoleplayOptCards\(k, _laRP\.mid, _laRP\.content/.test(plotSrc));
t("后置补选项受 __optStillWaiting 门控", /if\(__optStillWaiting &&[\s\S]*supplementOptCards\(/.test(plotSrc));
t("补选项不重复（已有 parseAnyOptCard 则跳过）", /__optStillWaiting[\s\S]{0,800}parseAnyOptCard\(_la\.content\)/.test(plotSrc));
t("补选项有静默 catch", /supplementOptCards[\s\S]{0,400}catch\(e\)/.test(plotSrc));
t("补选项失败不影响正文落盘（先 saveHist 再补）", plotSrc.indexOf("saveHist(k, r.history)") > 0
  && plotSrc.indexOf("saveHist(k, r.history)") < plotSrc.indexOf("supplementOptCards(k, _la.mid"));
t("主请求追加无选项格式护栏 NO_OPT_GUARD", /const NO_OPT_GUARD =/.test(plotSrc)
  && /sendOpts\.extraPrompt = \[sendOpts\.extraPrompt, NO_OPT_GUARD\]/.test(plotSrc)
  && (plotSrc.match(/NO_OPT_GUARD/g) || []).length >= 3);
t("主回复若仍带选项块，落盘前剥离", /_oc\.full[\s\S]{0,160}replace\(_oc\.full/.test(plotSrc));
t("选项后置生成仍在独立函数中，失败静默", /async function supplementOptCards/.test(plotSrc)
  && /async function repairRoleplayOptCards/.test(plotSrc));

/* 每轮自动修正：独立 critic 调用，只在 autoFix 开启时跑；解析失败/改写过短/异常都静默保留原文 */
const afctx = { console };
vm.createContext(afctx);
vm.runInContext(extract(plotSrc, "parseAutoFix"), afctx);
const parseFix = (s) => vm.runInContext(`parseAutoFix(${JSON.stringify(s)})`, afctx);
t("parseAutoFix: 解析裸 JSON ok", parseFix('{"ok":true}') && parseFix('{"ok":true}').ok === true);
t("parseAutoFix: 解析 fenced JSON 草案", (() => {
  const o = parseFix('```json\n{"ok":false,"issues":["重复"],"revised":"新正文"}\n```');
  return o && o.ok === false && o.revised === "新正文";
})());
t("parseAutoFix: 前后有杂字仍可解析", parseFix('结果如下：{"ok":true} 以上。').ok === true);
t("parseAutoFix: 非法 JSON 返回 null", parseFix("not json") === null);
t("autoFix: critic 只纠错不续写（system 约束存在）", /严禁续写新剧情、新增未铺垫的人物/.test(plotSrc));
t("autoFix: 独立调用 tag=autofix", /tag:\s*"autofix"/.test(plotSrc));
t("autoFix: 仅在 rcfg.autoFix 开启时调用", /r\.history, text, sendOpts\.cfg, rcfg, __canonNote\)/.test(plotSrc)
  && /rcfg\.autoFix/.test(plotSrc));
t("autoFix: 落盘前运行，不影响后续选项后置", (() => {
  const i = plotSrc.indexOf("await autoFixNarrative");
  return i > 0 && plotSrc.indexOf("saveHist(k, r.history)", i) > i;
})());
t("autoFix: 失败静默（异常返回 null，不丢正文）", /async function autoFixNarrative[\s\S]*?catch\(e\)\{ return null; \}/.test(plotSrc));
t("autoFix: UI 有开关并写入配置", /id="r_autofix"/.test(appSrc) && /autoFix:!!\(\$\("#r_autofix"\)/.test(appSrc));
t("autoFix: 设置页字段必含 r_autofix", /fields:\[[^\]]*"r_autofix"/.test(appSrc));

/* 原著重演：第三幕 10 拍进 plotrun 前台节点、主请求强制节拍、检查只看本轮正文 */
t("原著重演: 第三幕 10 拍齐备并进 plotrun 前台", /var CANON_REPLAY_BEATS = \{[\s\S]*?"2": \[([\s\S]*?)\]/.test(distillSrc) && (() => {
  const m = distillSrc.match(/"2": \[([\s\S]*?)\]/);
  return m && (m[1].match(/^\s*"/gm) || []).length === 10;
})() && /execution: _canonBeats \? "foreground" : "background"/.test(distillSrc));
t("原著重演: 默认关闭缓存隔离零变化", /var _cacheKey = pkgId \+ \(_canonOn \? ":canon" : ""\)/.test(distillSrc));
t("原著重演: 节拍从 plotrun 前台节点取，不另存 localStorage", /RP_PLOTRUN\.allNodes\(runId\)/.test(plotSrc) && !/nd_canon_/.test(plotSrc));
t("原著重演: 节拍提示强约束（强制节拍/不许替代）", /【原著重演 · 强制节拍/.test(plotSrc) && /不许用新谜题\/新反派\/新合同替代/.test(plotSrc));
t("原著重演: 仅在 canonReplay 开启时注入", /rcfg\.canonReplay \|\| false/.test(plotSrc) || /rcfg\.canonReplay && isTrav/.test(plotSrc));
t("原著重演: 注入主请求并关闭自由选项", /__canonNote[\s\S]{0,300}__wantOpts = false/.test(plotSrc));
t("原著重演: 主请求带节拍提示", /\(__canonNote \? \("\\n" \+ __canonNote\) : ""\)/.test(plotSrc));
t("原著重演: 检查员只看本轮正文，不读玩家消息/最近上下文", /function canonCheckMessages\(reply, beat\)/.test(plotSrc) && /严禁把玩家消息、玩家声明或此前轮次算作完成/.test(plotSrc));
t("原著重演: 独立节拍检查 tag=canoncheck", /tag:\s*"canoncheck"/.test(plotSrc));
t("原著重演: 检查通过走 plotrun completeNode 推进", /o && o\.done === true[\s\S]{0,420}RP_PLOTRUN\.completeNode\(st, cur\.nodeId/.test(plotSrc));
t("原著重演: 漏拍强制补拍 tag=canonfix", /tag:\s*"canonfix"/.test(plotSrc) && /原剧本重演|原著重演/.test(plotSrc) && /canonFixNarrative\(/.test(plotSrc));
t("原著重演: 重演下不走原节点自动推进", /!\(__canonCtx && rcfg\.canonReplay\)/.test(plotSrc));
t("原著重演: 有 UI 开关并写入配置", /id="r_canon"/.test(appSrc) && /canonReplay:!!\(\$\("#r_canon"\)/.test(appSrc));
t("原著重演: 设置页字段必含 r_canon", /fields:\[[^\]]*"r_canon"/.test(appSrc));

/* 主请求去掉选项指令：RP 层 optCards=false 时不注入；保留 true 行为给其它显式调用方 */
t("RP chat 仍有四个 optCardsInstr 注入点（供显式 optCards:true 调用方）",
  (chatSrc.match(/if\(opts\.optCards\) injectTailSystem\(b\.messages/g) || []).length === 4);
t("主请求 optCards=false 时 RP 层不注入（独立验证 optCardsInstr 调用条件）",
  /if\(opts\.optCards\) injectTailSystem/.test(chatSrc));

console.log(`\noptcards_deferred: ${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
