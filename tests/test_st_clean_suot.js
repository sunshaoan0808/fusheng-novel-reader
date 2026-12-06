const fs = require("fs"), vm = require("vm");
const WWW = fs.existsSync("assets/www") ? "assets/www" : "www";
/* ST 预设产物清洗 + SUOT 选项卡验收（2026-12-06 天琴座实测驱动）：
 * 思考脚手架（begin-of-thinking / think 段）与元开场白在传输层剥除，
 * 正常正文零误伤；<SUOT> 编号选项块解析成与 <small> 选项卡同一形状。 */
let pass = 0, fail = 0;
const t = (n, c) => { c ? pass++ : (fail++, console.log("FAIL:", n)); };
const rd = p => fs.readFileSync(WWW + p, "utf8");

const store = {};
const ctx = { console, setTimeout, clearTimeout, Promise, JSON, Math, Date, URL, TextDecoder, TextEncoder,
  AbortController, fetch: null, document: undefined,
  localStorage: { getItem: k => (k in store ? store[k] : null),
    setItem: (k, v) => { store[k] = String(v); }, removeItem: k => { delete store[k]; } },
  window: {} };
ctx.globalThis = ctx; vm.createContext(ctx);
vm.runInContext(rd("/rp/ailog.js"), ctx);
vm.runInContext(rd("/rp/chat.js"), ctx);
const NET = vm.runInContext("RP_NET", ctx);
const C = NET.cleanStArtifacts;
t("清洗函数已暴露", typeof C === "function");

/* 1 成对思考块剥除 */
const r1 = C("<｜begin▁of▁thinking｜>嗯，先想想人设。<｜end▁of▁thinking｜>\n炉火噼啪响了一声，他抬起头。");
t("成对思考块剥除", r1 === "炉火噼啪响了一声，他抬起头。");
/* 2 think 段剥除 */
const r2 = C("<think>let me plan</think>她把茶盏推过来。");
t("think 段剥除", r2 === "她把茶盏推过来。");
/* 3 未成对思考 + 最终输出标记行 */
const r3 = C("<｜begin▁of▁thinking｜>嗯，Haruki已就位，现在严格按模板思考……\n最终输出：\n大雪封门，他独坐炉边。");
t("未成对思考切到标记行", r3 === "大雪封门，他独坐炉边。");
/* 4 元开场白剥除 */
const r4 = C("好的，这是你需求的最终输出：\n\n炉膛里最后一截炭塌下去，红光暗了半边。");
t("元开场白剥除", r4.startsWith("炉膛里") && !r4.includes("最终输出"));
const r4b = C("以下是最终输出：\n正文从这里开始。");
t("以下是式开场白剥除", r4b === "正文从这里开始。");
/* 5 正常正文零误伤 */
const story = "「好的。」他点了点头，把酒葫芦推过来。\n门外雪越下越大，今夜怕是走不成了。";
t("正常正文不动", C(story) === story);
const story2 = "她轻声说：「这是你要的东西。」\n说完便转身进了里屋。";
t("含这是你要的台词不动", C(story2) === story2);
/* 6 整段脚手架剥成空串（走上层空回复重试） */
const r6 = C("<｜begin▁of▁thinking｜>全程都在思考，没有正文");
t("整段脚手架剥空", r6 === "");
/* 7 占位符透传 */
t("空回复占位透传", C("(空回复)") === "(空回复)");
/* 7b 占位符粘连正文（旧续写残留形态）：剥前缀 + 开场白 */
const r7b = C("(空回复)好的，这是你需求的最终输出：\n窗纸被雪片子抽得啪啪作响。");
t("占位符粘连剥除", r7b === "窗纸被雪片子抽得啪啪作响。");
/* 8 与既有英文泄漏过滤叠加（cleanOut） */
const r8 = NET.cleanOut("The user wants a quiet scene.\n雨丝斜织，她没有说话。");
t("cleanOut 叠加英文过滤", r8 === "雨丝斜织，她没有说话。");

/* ---- SUOT 解析（从 app 源码抽纯函数） ---- */
const { appSource } = require("./lib_appsrc.js");
const appSrc = appSource(WWW);
function extract(src, name){
  const re = new RegExp("(?:function\\s+" + name + ")\\s*\\(");
  const m = src.match(re);
  if(!m) throw new Error("not found: " + name);
  let j = src.indexOf("{", m.index); let depth = 0;
  for(let k = j; k < src.length; k++){
    if(src[k] === "{") depth++;
    else if(src[k] === "}"){ depth--; if(!depth) return src.slice(m.index, k + 1); }
  }
  throw new Error("unbalanced: " + name);
}
const ctx2 = { console };
vm.createContext(ctx2);
vm.runInContext(extract(appSrc, "parseOptCard"), ctx2);
vm.runInContext(extract(appSrc, "parseSuotCard"), ctx2);
vm.runInContext(extract(appSrc, "parseAnyOptCard"), ctx2);
const P = vm.runInContext("parseSuotCard", ctx2);
const PA = vm.runInContext("parseAnyOptCard", ctx2);
t("SUOT 解析函数可抽取", typeof P === "function");

const suotText = "他端起碗抿了一口，没再说话。\n\n<SUOT>\n1. （接过话头）「教头既说还有一把子力气，何不趁早合计合计？」\n2. （把酒碗推回去）「我瞧教头这碗酒喝得慢，是舍不得，还是留着等人？」\n3. （一拍桌子）「管他什么高俅老贼！不如随我去做一番大事！」\n</SUOT>";
const sc = P(suotText);
t("SUOT 解析出 3 个选项", !!sc && sc.options.length === 3);
t("SUOT 首选项文本正确", !!sc && sc.options[0].indexOf("（接过话头）") === 0);
t("SUOT full 含标签", !!sc && sc.full.indexOf("<SUOT>") === 0);
t("SUOT 无块返回 null", P("普通正文，没有选项。") === null);
t("SUOT 单选项不成卡", P("<SUOT>\n1. 只有一个\n</SUOT>") === null);
const both = PA("<small>甲1️⃣选项一2️⃣选项二</small>\n<SUOT>\n1. 选项甲\n2. 选项乙\n</SUOT>");
t("双协议并存优先 small 卡", !!both && both.options.some(o => o.indexOf("选项一") >= 0));
const suotOnly = PA(suotText);
t("parseAnyOptCard 命中 SUOT", !!suotOnly && suotOnly.options.length === 3);

console.log("test_st_clean_suot: " + pass + " pass, " + fail + " fail");
if(fail) process.exit(1);
