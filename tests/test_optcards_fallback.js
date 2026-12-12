/* 剧情选项触发修复回归（2026-12-12）
 * 三个面：
 *   A. 指令压阵：optCardsInstr 不再拼在首条 system，改注入消息序列尾部（最后一条 user
 *      之后 / 尾部 system 之前），叙事硬边界仍在最后。四个注入点统一走 injectTailSystem。
 *   B. 解析兜底：parsePlainOptCard 认正文末尾的普通编号列表（1. 2. 3. / 一、二、三、），
 *      与 <small>/<SUOT> 同形状复用渲染；带保守三闸防误伤正文列表。
 *   C. 决策点补生成：纯函数 optSupplementMessages 生成"只要选项块"的请求，且前台决策点
 *      无选项时确实会调用 supplementOptCards。
 * 负例优先：本文件在修复前应大面积变红。
 */
const fs = require("fs"), vm = require("vm");
const WWW = fs.existsSync("assets/www") ? "assets/www" : "www";
const { appSource } = require("./lib_appsrc.js");
const appSrc = appSource(WWW);
const chatSrc = fs.readFileSync(WWW + "/rp/chat.js", "utf8");

function extract(src, name){
  const re = new RegExp("(?:function\\s+" + name + "|(?:let|const|var)\\s+" + name + "\\s*=\\s*function)\\s*\\(");
  const m = src.match(re);
  if(!m) throw new Error("not found: " + name);
  const j = src.indexOf("{", m.index);
  let depth = 0;
  for(let k = j; k < src.length; k++){
    if(src[k] === "{") depth++;
    else if(src[k] === "}"){ depth--; if(!depth) return src.slice(m.index, k + 1); }
  }
  throw new Error("unbalanced: " + name);
}
function tryExtract(src, name){ try{ return extract(src, name); }catch(e){ return null; } }

let pass = 0, fail = 0;
const t = (n, c) => { c ? pass++ : (fail++, console.log("FAIL:", n)); };

const ctx = { console };
vm.createContext(ctx);
vm.runInContext(fs.readFileSync(WWW + "/rp/escutil.js", "utf8"), ctx);
vm.runInContext("var esc = escH;", ctx); /* optCardHTML 用全局 esc 做 HTML 文本转义 */
["parseOptCard", "parseSuotCard", "parsePlainOptCard", "parseAnyOptCard", "optCardHTML"]
  .forEach((n) => { const s = tryExtract(appSrc, n); if(s) vm.runInContext(s, ctx); });
const tailSrc = tryExtract(chatSrc, "injectTailSystem");
if(tailSrc) vm.runInContext(tailSrc, ctx);
const suppSrc = tryExtract(appSrc, "optSupplementMessages");
if(suppSrc) vm.runInContext(suppSrc, ctx);
/* optSupplementMessages 依赖 chat.js 的 optCardsInstr；沙盒按 test_optcards 同法装载 */
const em = chatSrc.match(/var OPT_NUM_EMOJI = ([^;]+);/);
const cnm = chatSrc.match(/var OPT_NUM_CN = ([^;]+);/);
const mm = chatSrc.match(/var OPT_MOODS = (\{[\s\S]*?\n\});/);
if(em && cnm && mm){
  vm.runInContext("var OPT_NUM_EMOJI = " + em[1] + ";", ctx);
  vm.runInContext("var OPT_NUM_CN = " + cnm[1] + ";", ctx);
  vm.runInContext("var OPT_MOODS = " + mm[1] + ";", ctx);
  const instrSrc = tryExtract(chatSrc, "optCardsInstr");
  if(instrSrc) vm.runInContext(instrSrc, ctx);
}

const E = (code) => vm.runInContext(code, ctx);
const has = (n) => typeof ctx[n] === "function";

/* ---------------- A. 指令压阵 ---------------- */
t("injectTailSystem 存在", has("injectTailSystem"));
if(has("injectTailSystem")){
  const mk = (arr) => E(`injectTailSystem(${JSON.stringify(arr)}, "INSTR")`);
  const a = mk([{role:"system", content:"SYS"}, {role:"user", content:"hi"}, {role:"system", content:"【玩家行动铁律】"}]);
  t("有 user 时插在 user 之后", a[2].content === "INSTR" && a[1].role === "user");
  t("叙事硬边界仍在最后", a[a.length-1].content === "【玩家行动铁律】");
  t("指令在硬边界之前", a.findIndex(x=>x.content==="INSTR") < a.findIndex(x=>x.content==="【玩家行动铁律】"));
  const b = mk([{role:"system", content:"SYS"}, {role:"system", content:"【玩家行动铁律】"}]);
  t("无 user 时插在尾部 system 之前", b.length === 3 && b[1].content === "INSTR" && b[2].content === "【玩家行动铁律】");
  const c = mk([{role:"system", content:"SYS"}, {role:"user", content:"hi"}, {role:"system", content:"【玩家行动铁律】"}, {role:"system", content:"EXTRA"}]);
  t("尾部多段 system 时硬边界仍压在指令之后", c.findIndex(x=>x.content==="INSTR") === 2
    && c.findIndex(x=>x.content==="【玩家行动铁律】") === 3);
  const d = mk([{role:"system", content:"SYS"}, {role:"user", content:"hi"}]);
  t("无尾部 system 时追加到末尾", d.length === 3 && d[2].content === "INSTR");
}
/* 四个注入点统一：不得再有 b.messages[0] += optCardsInstr */
const legacy = (chatSrc.match(/b\.messages\[0\]\.content \+= "\\n\\n" \+ optCardsInstr/g) || []).length;
t("旧的首条 system 注入已清零", legacy === 0);
const tailed = (chatSrc.match(/injectTailSystem\(b\.messages/g) || []).length;
t("四个注入点全部走 injectTailSystem", tailed === 4);

/* ---------------- B. 普通编号列表兜底 ---------------- */
t("parsePlainOptCard 存在", has("parsePlainOptCard"));
if(has("parsePlainOptCard")){
  const P = (s) => E(`parsePlainOptCard(${JSON.stringify(s)})`);
  const ok = P("她把茶盏搁下。\n请选择你的下一步行动：\n1. 拔刀相向\n2. 转身就走\n3. 坐下来谈谈");
  t("阿拉伯编号列表可解析", ok && ok.options.length === 3 && ok.options[0] === "拔刀相向");
  t("引导语进卡片 intro", ok && ok.intro === "请选择你的下一步行动：");
  t("阿拉伯编号列表 full 可整块剥离", ok && ok.full.indexOf("1. 拔刀相向") >= 0 && ok.full.indexOf("请选择") >= 0);
  const cn = P("风停了。\n接下来你要怎么做？\n一、追上去\n二、留在原地\n三、喊住他");
  t("中文编号列表可解析", cn && cn.options.length === 3 && cn.options[1] === "留在原地");
  const tips = P("门开了。\n请选择你的行动：\n1. 进去\n2. 后退\ntips: \"谨慎点\"");
  t("末尾 tips 归入卡片", tips && tips.tips === "谨慎点" && tips.options.length === 2);
  /* 负例：正文里的正常编号列表，不得被当成选项 */
  t("负例: 无选项语义引导语不认", P("他列出三点：\n1. 她迟到了\n2. 她没道歉\n3. 她走了") === null);
  t("负例: 编号列表不在末尾不认", P("请看下面：\n1. 甲\n2. 乙\n然后故事继续往下走了很远。") === null);
  t("负例: 只有一条不认", P("请选择你的下一步行动：\n1. 拔刀") === null);
  t("负例: 序号不连续不认", P("请选择你的下一步行动：\n1. 甲乙\n2. 丙丁\n4. 戊己") === null);
  t("负例: 超过 6 条不认", P("请选择你的下一步行动：\n1. 甲一\n2. 乙二\n3. 丙三\n4. 丁四\n5. 戊五\n6. 己六\n7. 庚七") === null);
  t("负例: 引导语过长不认", P("这是一个非常非常长的段落" + "啰".repeat(120) + "请选择你的下一步行动：\n1. 甲乙\n2. 丙丁") === null);
  t("负例: 空文本不认", P("") === null);
  /* parseAnyOptCard 顺序：small/SUOT 优先，普通列表兜底 */
  const small = E(`parseAnyOptCard(${JSON.stringify("正文<small>请选择：\n1️⃣ 甲\n2️⃣ 乙</small>")})`);
  t("parseAny 仍优先 small", small && small.options.length === 2 && small.options[0] === "甲");
  const suot = E(`parseAnyOptCard(${JSON.stringify("正文<SUOT>\n1. 甲乙\n2. 丙丁\n</SUOT>")})`);
  t("parseAny 仍认 SUOT", suot && suot.options.length === 2);
  const anyPlain = E(`parseAnyOptCard(${JSON.stringify("剧情。\n请选择你的下一步行动：\n1. 甲乙\n2. 丙丁")})`);
  t("parseAny 兜底普通列表", anyPlain && anyPlain.options.length === 2);
  /* 补生成回灌：把解析出的 full 追加回正文后，下一次渲染仍能再解析（往返自洽） */
  const round = E(`(function(){ var c = parsePlainOptCard(${JSON.stringify("剧情。\n请选择你的下一步行动：\n1. 甲乙\n2. 丙丁")}); return parseAnyOptCard("正文\\n\\n" + c.full); })()`);
  t("普通列表 full 回灌后仍可解析", round && round.options.length === 2);
  /* XSS：普通列表里的 HTML 走 esc 转义 */
  const xss = E(`optCardHTML(parsePlainOptCard(${JSON.stringify("请选择你的下一步行动：\n1. <img src=x onerror=alert(1)>\n2. 乙选项")}), true, 0)`);
  t("普通列表选项转义 XSS", xss.indexOf("<img src=x") < 0 && xss.indexOf("&lt;img") >= 0);
}
/* 渲染接线：stripAssistantBody 必须接普通列表兜底（且保留 parseOptCard 锚点） */
t("渲染侧接 parsePlainOptCard", /parsePlainOptCard\(m\.content\)/.test(appSrc));
t("渲染侧保留 parseOptCard 锚点", appSrc.indexOf("oc = parseOptCard(m.content)") > 0);

/* ---------------- C. 决策点补生成 ---------------- */
t("optSupplementMessages 存在", has("optSupplementMessages"));
if(has("optSupplementMessages")){
  const msgs = E(`optSupplementMessages("她站在门口。", 3, "none")`);
  t("补生成请求含 system+user", msgs.length === 2 && msgs[0].role === "system" && msgs[1].role === "user");
  t("补生成请求只要选项块", msgs[1].content.indexOf("剧情选项") >= 0 && msgs[1].content.indexOf("<small>") >= 0);
  t("补生成请求带上文", msgs[1].content.indexOf("她站在门口。") >= 0);
  const long = E(`optSupplementMessages("长".repeat(5000), 3, "none")`);
  t("补生成请求截断超长正文(轻量)", long[1].content.length < 3000);
}
t("决策点无选项时调用补生成", /supplementOptCards\(/.test(appSrc)
  && /RP_PLOTRUN\.decisionNode\(/.test(appSrc));
t("补生成失败静默(有 catch 兜底)", /supplementOptCards[\s\S]{0,2000}catch\(e\)/.test(appSrc));

console.log(`\noptcards_fallback: ${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
