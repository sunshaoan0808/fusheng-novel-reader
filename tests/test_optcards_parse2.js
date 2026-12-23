/* 剧情选项解析覆盖回归（2026-12-13）
 * 真机反馈「还是没有剧情选项」：除了默认开关，模型实际输出格式比旧解析器宽得多。
 * 本文件锁住常见模型输出：
 *   - <small> 里用 1️⃣ / 1⃣（无 FE0F）/ 1. / 一、 / ① / 项目符号
 *   - <br> 分行、单行内联编号、首尾 ** 加粗、缺 </small> 的截断输出
 *   - SUOT 的 1、/ 一、 变体
 * 负例优先：没有选项语义的 <small> 不得成卡；编号不连续/只有一条不得成卡。
 */
const fs = require("fs"), vm = require("vm");
const WWW = fs.existsSync("assets/www") ? "assets/www" : "www";
const { appSource } = require("./lib_appsrc.js");
const appSrc = appSource(WWW);
const plotSrc = fs.readFileSync(WWW + "/js/app_plotline.js", "utf8");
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

let pass = 0, fail = 0;
const t = (n, c) => { c ? pass++ : (fail++, console.log("FAIL:", n)); };

const ctx = { console };
vm.createContext(ctx);
vm.runInContext(fs.readFileSync(WWW + "/rp/escutil.js", "utf8"), ctx);
vm.runInContext("var esc = escH;", ctx);
["parseOptCard", "parseSuotCard", "parsePlainOptCard", "parseRoleplayCard", "roleplayOptIssue", "parseAnyOptCard",
 "optShuffleApplyContent", "optCardHTML"].forEach((n) => {
  const s = extract(appSrc, n);
  vm.runInContext(s, ctx);
});
/* optShuffleMessages 依赖 chat.js 的 optCardsInstr；按既有单测同法装载 */
const em = chatSrc.match(/var OPT_NUM_EMOJI = ([^;]+);/);
const cnm = chatSrc.match(/var OPT_NUM_CN = ([^;]+);/);
const mm = chatSrc.match(/var OPT_MOODS = (\{[\s\S]*?\n\});/);
if(em && cnm && mm){
  vm.runInContext("var OPT_NUM_EMOJI = " + em[1] + ";", ctx);
  vm.runInContext("var OPT_NUM_CN = " + cnm[1] + ";", ctx);
  vm.runInContext("var OPT_MOODS = " + mm[1] + ";", ctx);
  vm.runInContext(extract(chatSrc, "roleplayOptCardsInstr"), ctx);
  vm.runInContext(extract(chatSrc, "optCardsInstr"), ctx);
}
vm.runInContext(extract(plotSrc, "optShuffleMessages"), ctx);
vm.runInContext(extract(plotSrc, "optRepairMessages"), ctx);

const E = (code) => vm.runInContext(code, ctx);
const P = (s) => E(`parseOptCard(${JSON.stringify(s)})`);
const S = (s) => E(`parseSuotCard(${JSON.stringify(s)})`);

/* ---------- <small> 常见格式 ---------- */
const std = P("推进。<small>\n请选择：\n1️⃣ 拔刀\n2️⃣ 后退\n3️⃣ 谈判\ntips: \"别冲动\"\n</small>");
t("keycap 标准格式", std && std.options.length === 3 && std.options[0] === "拔刀" && std.tips === "别冲动");

const noVs = P("推进。<small>\n请选择：\n1\u20E3 拔刀\n2\u20E3 后退\n</small>");
t("keycap 无 FE0F 变体", noVs && noVs.options.length === 2 && noVs.options[1] === "后退");

const fw = P("推进。<small>\n１️⃣ 拔刀\n２️⃣ 后退\n</small>");
t("全角数字 keycap", fw && fw.options.length === 2 && fw.options[0] === "拔刀");

const num = P("推进。<small>\n请选择：\n1. 拔刀\n2. 后退\n3. 谈判\n</small>");
t("small 内阿拉伯编号", num && num.options.length === 3 && num.options[2] === "谈判" && num.intro === "请选择：");

const cn = P("推进。<small>\n一、拔刀\n二、后退\n</small>");
t("small 内中文编号", cn && cn.options.length === 2 && cn.options[1] === "后退");

const circled = P("推进。<small>① 拔刀\n② 后退\n③ 谈判</small>");
t("small 内圈号", circled && circled.options.length === 3 && circled.options[0] === "拔刀");

const bold = P("推进。<small>\n**1️⃣ 拔刀**\n**2️⃣ 后退**\n</small>");
t("加粗 keycap 去掉 **", bold && bold.options[0] === "拔刀" && bold.options[1] === "后退");

const unclosed = P("推进。<small>\n请选择：\n1️⃣ 拔刀\n2️⃣ 后退");
t("缺 </small> 的截断输出", unclosed && unclosed.options.length === 2
  && unclosed.full.indexOf("<small>") === 0 && unclosed.full.indexOf("后退") > 0);

const upper = P("推进。<SMALL>\n请选择：\n1. 拔刀\n2. 后退\n</SMALL>");
t("大写 SMALL", upper && upper.options.length === 2);

const br = P("推进。<small>请选择：<br>1. 拔刀<br>2. 后退<br>3. 谈判</small>");
t("br 分行", br && br.options.length === 3 && br.options[1] === "后退");

const bullets = P("推进。<small>\n请选择：\n- 拔刀\n- 后退\n</small>");
t("small 内项目符号", bullets && bullets.options.length === 2 && bullets.options[0] === "拔刀");

const inline = P("推进。<small>请选择：1. 拔刀 2. 后退 3. 谈判</small>");
t("单行内联编号", inline && inline.options.length === 3 && inline.options[2] === "谈判");

const attrs = P("推进。<small class=\"opts\">\n请选择：\n1. 拔刀\n2. 后退\n</small>");
t("small 带属性", attrs && attrs.options.length === 2);

const seven = P("推进。<small>请选择：\n1. 甲\n2. 乙\n3. 丙\n4. 丁\n5. 戊\n6. 己\n7. 庚\n</small>");
t("超过 6 条截断为 6", seven && seven.options.length === 6);

/* ---------- 负例 ---------- */
t("负例: 只有一条不成卡", P("推进。<small>请选择：\n1️⃣ 拔刀</small>") === null);
t("负例: 无选项语义的 small", P("天气转凉了。<small>记得添衣。</small>") === null);
t("负例: 编号不从 1 开始", P("推进。<small>2. 拔刀\n3. 后退</small>") === null);
t("负例: 没有 small", P("请选择：\n1. 拔刀\n2. 后退") === null);

/* ---------- SUOT 变体 ---------- */
const suot1 = S("正文<SUOT>\n1、拔刀\n2、后退\n</SUOT>");
t("SUOT 顿号编号", suot1 && suot1.options.length === 2 && suot1.options[1] === "后退");
const suot2 = S("正文<suot>\n一、拔刀\n二、后退\n</suot>");
t("SUOT 中文编号+小写标签", suot2 && suot2.options.length === 2);
t("SUOT 只有一条不成卡", S("正文<SUOT>\n1. 拔刀\n</SUOT>") === null);

/* ---------- 换一批内容替换 ---------- */
const oldCard = "正文还在。\n\n<small>请选择：\n1️⃣ 旧甲\n2️⃣ 旧乙\n</small>";
const newCard = "<small>请选择：\n1️⃣ 新甲\n2️⃣ 新乙\n</small>";
const replaced = E(`optShuffleApplyContent(${JSON.stringify(oldCard)}, ${JSON.stringify(newCard)})`);
t("换一批保留正文", replaced.indexOf("正文还在。") === 0);
t("换一批移除旧选项", replaced.indexOf("旧甲") < 0 && replaced.indexOf("旧乙") < 0);
t("换一批只留一份新选项", replaced.indexOf("新甲") > 0
  && (replaced.match(/<small>/g) || []).length === 1);
const appended = E(`optShuffleApplyContent("纯正文", ${JSON.stringify(newCard)})`);
t("无旧卡时追加新卡", appended.indexOf("纯正文") === 0 && appended.indexOf("新甲") > 0);
t("新卡为空时原样返回", E(`optShuffleApplyContent("纯正文", "")`) === "纯正文");

/* ---------- optCardHTML 换一批按钮 ---------- */
const card = { intro:"请选择：", options:["甲","乙"], tips:"" };
const activeHTML = E(`optCardHTML(${JSON.stringify(card)}, true, 2)`);
t("活动卡片有换一批按钮", activeHTML.indexOf("opt-shuffle") >= 0
  && activeHTML.indexOf("shuffleOpts(2,this)") >= 0);
const inactiveHTML = E(`optCardHTML(${JSON.stringify(card)}, false, 2)`);
t("非活动卡片不提供换一批", inactiveHTML.indexOf("opt-shuffle") < 0);
E(`__optShuffleBusy = {idx:2}`);
const busyHTML = E(`optCardHTML(${JSON.stringify(card)}, true, 2)`);
t("生成中按钮禁用", busyHTML.indexOf("disabled") >= 0 && busyHTML.indexOf("换一批中") >= 0);
E(`__optShuffleBusy = null`);

/* ---------- 换一批 prompt ---------- */
const msgs = E(`optShuffleMessages("她站在门口。", 3, "none", ["旧甲","旧乙"])`);
t("换一批请求含 system+user", msgs.length === 2 && msgs[0].role === "system" && msgs[1].role === "user");
t("换一批请求带明显标记", msgs[1].content.indexOf("【换一批】") >= 0);
t("换一批请求要求别重复", msgs[1].content.indexOf("旧甲") >= 0 && msgs[1].content.indexOf("旧乙") >= 0
  && msgs[1].content.indexOf("不要与它们重复") >= 0);
t("换一批请求带选项格式", msgs[1].content.indexOf("<small>") >= 0 && msgs[1].content.indexOf("3 个行动选项") >= 0);
const longMsgs = E(`optShuffleMessages("长".repeat(5000), 4, "none", [])`);
t("换一批 prompt 截断超长正文", longMsgs[1].content.length < 3000);

/* ---------- 酒馆选择框协议 <roleplay_options> ---------- */
const E2 = E;
const rpRaw = "剧情结束。<roleplay_options>\n```\n抓住她手腕: ${伸手扣住她腕子，逼她抬头}\n退到门口: 「我就在这儿听着。」\n```\n</roleplay_options>";
const rpc = E2(`parseRoleplayCard(${JSON.stringify(rpRaw)})`);
t("roleplay_options 解析标题+内容", rpc && rpc.options.length === 2 && rpc.titles.length === 2
  && rpc.titles[0] === "抓住她手腕" && rpc.options[0].indexOf("伸手扣住") === 0
  && rpc.options[1] === "我就在这儿听着。" && rpc.full.indexOf("<roleplay_options>") >= 0);
const rpAny = E2(`parseAnyOptCard(${JSON.stringify(rpRaw)})`);
t("parseAnyOptCard 接住 roleplay_options", rpAny && rpAny.options.length === 2);
const rpHtml = E2(`optCardHTML(${JSON.stringify(rpc)}, true, 0)`);
t("roleplay 菜单渲染标题与内容", rpHtml.indexOf("opttitle") >= 0 && rpHtml.indexOf("抓住她手腕") >= 0 && rpHtml.indexOf("optbody") >= 0);
const rpBad = E2(`parseRoleplayCard("<roleplay_options>只有一行</roleplay_options>")`);
t("roleplay_options 少于 2 项不成卡", rpBad === null);
const rpNoClose = E2(`parseRoleplayCard(${JSON.stringify("<roleplay_options>\n```\n甲: 动作一\n乙: 动作二")})`);
t("roleplay_options 缺闭合仍可解析", rpNoClose && rpNoClose.options.length === 2);
const rpIns = E2(`optCardsInstr(4, "none", "roleplay")`);
t("roleplay 指令带协议与标题内容格式", rpIns.indexOf("<roleplay_options>") >= 0 && rpIns.indexOf("短标题") >= 0 && rpIns.indexOf("<small>") < 0);
const natIns = E2(`optCardsInstr(4, "none", "native")`);
t("native 指令保持原版 small", natIns.indexOf("<small>") >= 0 && natIns.indexOf("<roleplay_options>") < 0);
const rpEvil = E2(`parseRoleplayCard(${JSON.stringify("<roleplay_options>\n甲: 动作一\n【邪恶响应】恶魔低语: <user>听见低语，伸手去碰那扇门。\n```")})`);
t("roleplay 邪恶标签前缀剥离 + <user> 归一", rpEvil && rpEvil.titles[1] === "恶魔低语"
  && rpEvil.options[1] === "我听见低语，伸手去碰那扇门。");
const rpEvilBare = E2(`parseRoleplayCard(${JSON.stringify("<roleplay_options>\n甲: 动作一\n【邪恶响应】: <user>忽然笑起来。")})`);
t("roleplay 无标题邪恶项补标题", rpEvilBare && rpEvilBare.titles[1] === "邪恶响应" && rpEvilBare.options[1] === "我忽然笑起来。");
const rpEvilInstr = E2(`optCardsInstr(4, "none", "roleplay")`);
t("roleplay 指令含邪恶响应且禁类型标题", rpEvilInstr.indexOf("邪恶响应") >= 0 && rpEvilInstr.indexOf("不要带【邪恶响应】") >= 0);
t("roleplay 指令含世界观硬约束", rpEvilInstr.indexOf("世界观约束(硬性)") >= 0 && rpEvilInstr.indexOf("低武/历史/现实") >= 0 && rpEvilInstr.indexOf("西幻") >= 0 && rpEvilInstr.indexOf("不得用幽灵") >= 0);
const rpAdult = E2(`optCardsInstr(4, "none", "roleplay", true)`);
t("roleplay 成人向开关加入情欲约束与安全边界", rpAdult.indexOf("成人向") >= 0 && rpAdult.indexOf("情欲张力") >= 0 && rpAdult.indexOf("未成年人") >= 0 && rpAdult.indexOf("非自愿") >= 0);
t("roleplay 默认不开成人向", rpIns.indexOf("情欲张力") < 0);
const rpAdultMsgs = E2(`optShuffleMessages("正文。", 4, "none", [], "roleplay", true)`);
t("roleplay 成人向换一批保留开关", rpAdultMsgs[1].content.indexOf("情欲张力") >= 0);

const rpUnclosedSummary = E2(`parseRoleplayCard(${JSON.stringify("<roleplay_options>\n```\n甲: 动作一\n乙: 动作二\n```\n\n<摘要> 写一段摘要 </摘要>\n\n<p><span style=\"display:block\">尾巴</span></p>")})`);
t("roleplay 未闭合时在代码围栏/摘要处止步, 不吞摘要", rpUnclosedSummary && rpUnclosedSummary.options.length === 2 && rpUnclosedSummary.options[1] === "动作二" && rpUnclosedSummary.full.indexOf("<摘要>") < 0);
const rpEvilMark = E2(`parseRoleplayCard(${JSON.stringify("<roleplay_options>\n```\n栽赃张叔: 我沉下脸把包里的东西塞到他手里。\n甲: 我端起碗喝了一口。\n乙: 我转身出门。\n丙: 我问夏文嘉昨晚的事。\n【邪恶】栽赃: 我故意说东西是张叔拿的。\n```\n</roleplay_options>")})`);
t("roleplay 邪恶标记计数并剥离标题前缀", rpEvilMark && rpEvilMark.evilCount === 1 && rpEvilMark.titles[4] === "栽赃");
const rpIssueOk = E2(`roleplayOptIssue({options: ["一".repeat(30), "二".repeat(30), "三".repeat(30), "四".repeat(30)], evilCount: 1})`);
const rpIssueCount = E2(`roleplayOptIssue({options: ["一".repeat(30), "二".repeat(30), "三".repeat(30)], evilCount: 1})`);
const rpIssueLen = E2(`roleplayOptIssue({options: ["一".repeat(10), "二".repeat(10), "三".repeat(10), "四".repeat(10)], evilCount: 1})`);
const rpIssueEvil = E2(`roleplayOptIssue({options: ["一".repeat(30), "二".repeat(30), "三".repeat(30), "四".repeat(30)], evilCount: 0})`);
t("roleplay 质量门缺失/数量/字数/邪恶可判定", E2(`roleplayOptIssue(null)`) === "missing" && rpIssueOk === "" && rpIssueCount === "count" && rpIssueLen === "length" && rpIssueEvil === "evil");
const rpRepairMsgs = E2(`optRepairMessages("正文。", "旧选项块", "evil", 4, "none", false)`);
t("roleplay 修复消息含原因与重写指令", rpRepairMsgs[1].content.indexOf("上一版选项块不合规") >= 0 && rpRepairMsgs[1].content.indexOf("没有恰好 1 个") >= 0 && rpRepairMsgs[1].content.indexOf("【邪恶】") >= 0 && rpRepairMsgs[1].content.indexOf("只输出选项块本身") >= 0);
const rpRepairMissing = E2(`optRepairMessages("正文。", "", "missing", 4, "none", false)`);
t("roleplay 修复消息缺块走补上分支", rpRepairMissing[1].content.indexOf("上一版没有选项块") >= 0 && rpRepairMissing[1].content.indexOf("补上") >= 0);
const rpMarkInstr = E2(`optCardsInstr(4, "none", "roleplay")`);
t("roleplay 指令要求邪恶标题标记", rpMarkInstr.indexOf("【邪恶】") >= 0 && rpMarkInstr.indexOf("邪恶响应") >= 0);
const rpMsgs = E2(`optShuffleMessages("正文。", 4, "none", [], "roleplay")`);
t("roleplay 换一批保留协议", rpMsgs[1].content.indexOf("<roleplay_options>") >= 0);

console.log(`\noptcards_parse2: ${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
