/* RP_SELFCHECK：写作前自检纯函数模块回归。零依赖、纯 Node。 */
"use strict";
const fs = require("fs"), path = require("path"), vm = require("vm");
const WWW = fs.existsSync("assets/www") ? "assets/www" : "www";
const MOD_PATH = path.join(WWW, "rp", "selfcheck.js");
const SC = require(path.resolve(MOD_PATH));
let pass = 0, fail = 0;
const t = (name, cond) => { if (cond) pass++; else { fail++; console.log("FAIL:", name); } };

/* ---------- 默认题目与 normalize ---------- */
const def = SC.defaultGeneralPreset();
t("defaultGeneralPreset: 名称/类型/启用", def.name === "默认通用自检" && def.kind === "general" && def.enabled === true);
t("defaultGeneralPreset: 6 题", Array.isArray(def.questions) && def.questions.length === 6);
t("默认题目均为开放问答+依据+standard+enabled",
  def.questions.every(q => q.type === "open" && q.length === "standard" && q.requireEvidence === true && q.enabled === true && q.text.length > 10));
t("默认题目 id q1-q6 且文本唯一",
  def.questions.map(q => q.id).join(",") === "q1,q2,q3,q4,q5,q6" && new Set(def.questions.map(q => q.text)).size === 6);
t("默认 6 题覆盖六主题",
  /格式/.test(def.questions[0].text) && /信息|已知|场外/.test(def.questions[1].text) &&
  /情绪|占有欲/.test(def.questions[2].text) && /关系阶段|亲密/.test(def.questions[3].text) &&
  /一致性|性格/.test(def.questions[4].text) && /语气|报告式|人类/.test(def.questions[5].text));
t("默认预设每次返回新对象/新数组", def !== SC.defaultGeneralPreset() && def.questions !== SC.defaultGeneralPreset().questions);

const cq = SC.createQuestion("自定义题");
t("createQuestion: 默认字段", cq.text === "自定义题" && cq.type === "open" && cq.length === "standard" && cq.requireEvidence === true && cq.enabled === true);
const cq2 = SC.createQuestion(" 布尔题 ", "BOOLEAN", "detailed", false);
t("createQuestion: 指定字段与 trim", cq2.text === "布尔题" && cq2.type === "boolean" && cq2.length === "detailed" && cq2.requireEvidence === false);
const nq = SC.normalizeQuestion({ text: " 题 ", type: "bad", length: "huge" });
t("normalizeQuestion: 非法 type/length 回落默认", nq.type === "open" && nq.length === "standard" && nq.text === "题");
t("normalizeQuestion: requireEvidence/enabled 默认 true、可显式 false",
  nq.requireEvidence === true && nq.enabled === true &&
  SC.normalizeQuestion({ text: "x", requireEvidence: false, enabled: false }).requireEvidence === false &&
  SC.normalizeQuestion({ text: "x", requireEvidence: false, enabled: false }).enabled === false);
const np = SC.normalizePreset({ name: "角色套", kind: "CHARACTER", characterKey: " 林黛玉 ", enabled: false, questions: [{ text: "一" }, null] });
t("normalizePreset: kind/characterKey/enabled/questions",
  np.name === "角色套" && np.kind === "character" && np.characterKey === "林黛玉" && np.enabled === false && np.questions.length === 2);
const cp = SC.createPreset("绑定套", "character", [{ text: "问" }], { characterKey: "A", enabled: true });
t("createPreset: 构造字段", cp.name === "绑定套" && cp.kind === "character" && cp.characterKey === "A" && cp.enabled === true && cp.questions[0].text === "问");

/* ---------- 预设合并 ---------- */
const presets = [
  { name: "通用", kind: "general", enabled: true, questions: [
    { id: "q1", text: "通用一" },
    { id: "q2", text: "通用二" },
    { id: "q3", text: "" }
  ] },
  { name: "禁用通用", kind: "general", enabled: false, questions: [{ id: "q9", text: "不该出现" }] },
  { name: "角色A", kind: "character", characterKey: "A", enabled: true, questions: [
    { id: "q2", text: "通用二" },
    { id: "q3", text: "角色专属" },
    { id: "q4", text: "角色禁用题", enabled: false }
  ] },
  { name: "禁用角色A", kind: "character", characterKey: "A", enabled: false, questions: [{ id: "q5", text: "禁用角色" }] },
  { name: "角色B", kind: "character", characterKey: "B", enabled: true, questions: [{ id: "q6", text: "他人专属" }] }
];
const snapshot = JSON.stringify(presets);
const merged = SC.resolveQuestions(presets, "A");
t("resolveQuestions: 通用+绑定角色合并、保持顺序、去重、过滤禁用/空",
  merged.map(q => q.text).join("|") === "通用一|通用二|角色专属" && merged.length === 3);
t("resolveQuestions: 去重后中文 id 正常", merged.map(q => q.id).join(",") === "q1,q2,q3");
t("resolveQuestions: 不修改输入", JSON.stringify(presets) === snapshot);
t("resolveQuestions: 未绑定角色不含 character 预设",
  SC.resolveQuestions(presets, "").map(q => q.text).join("|") === "通用一|通用二");
const mergedById = SC.resolveQuestions([
  { name: "g", kind: "general", enabled: true, questions: [{ id: "q1", text: "甲" }] },
  { name: "c", kind: "character", characterKey: "K", enabled: true, questions: [{ id: "q1", text: "乙" }, { id: "q2", text: "丙" }] }
], "K");
t("resolveQuestions: 按 id 去重", mergedById.map(q => q.text).join("|") === "甲|丙");
const autoIds = SC.resolveQuestions([SC.createPreset("g", "general", [SC.createQuestion("无编号一"), SC.createQuestion("无编号二")])], "");
t("resolveQuestions: 缺省 id 自动补 q1/q2", autoIds.map(q => q.id).join(",") === "q1,q2");

/* ---------- parseCheckBlock ---------- */
const parsed = SC.parseCheckBlock(`<RP_CHECK>
  <ITEM ID='q1'><ANSWER>A &lt; B &amp; C</ANSWER><EVIDENCE>E &quot;x&quot; &gt; 0</EVIDENCE></ITEM>
  <item id="q2"><answer>第二题</answer></item>
</RP_CHECK>`);
t("parseCheckBlock: 大小写/属性/实体解码/多 item",
  parsed && parsed.items.length === 2 && parsed.items[0].id === "q1" &&
  parsed.items[0].answer === "A < B & C" && parsed.items[0].evidence === "E \"x\" > 0" &&
  parsed.items[1].id === "q2" && parsed.items[1].answer === "第二题" && parsed.items[1].evidence === "");
t("parseCheckBlock: 漏 evidence 记入 missingEvidence",
  parsed && parsed.missingEvidence.length === 1 && parsed.missingEvidence[0] === "q2");
const pMissingAns = SC.parseCheckBlock(`<rp_check>
  <item id="q1"><answer>有</answer><evidence>依据</evidence></item>
  <item id="q2"><evidence>没答案</evidence></item>
  <item id="q3"><answer></answer><evidence>空答案</evidence></item>
  <item id="q4"><answer>也有</answer><evidence>依据</evidence></item>
</rp_check>`);
t("parseCheckBlock: 漏/空 answer 跳过并记录说明",
  pMissingAns && pMissingAns.items.length === 2 && pMissingAns.items.map(i => i.id).join(",") === "q1,q4" &&
  pMissingAns.errors.length === 2 && pMissingAns.missingAnswers.join(",") === "q2,q3");
t("parseCheckBlock: 未闭合返回 null", SC.parseCheckBlock("<rp_check><item id='q1'><answer>x</answer></item>") === null);
t("parseCheckBlock: 无标签返回 null", SC.parseCheckBlock("只是正文") === null);
const pDup = SC.parseCheckBlock(`<rp_check>
  <item id="q1"><answer>第一次</answer><evidence>a</evidence></item>
  <item id="q1"><answer>第二次</answer><evidence>b</evidence></item>
  <item id="q2"><answer>另一题</answer><evidence>c</evidence></item>
</rp_check>`);
t("parseCheckBlock: 重复 id 记录并保留首条",
  pDup && pDup.items.length === 2 && pDup.items[0].answer === "第一次" &&
  pDup.duplicateIds.length === 1 && pDup.duplicateIds[0] === "q1");

/* ---------- stripCheckBlock ---------- */
const rawSimple = "前文\n<rp_check><item id=\"q1\"><answer>答</answer></item></rp_check>\n后文";
const stripped = SC.stripCheckBlock(rawSimple);
t("stripCheckBlock: 完整块删除、正文与空白保留",
  stripped.text === "前文\n\n后文" && stripped.removed === 1 && stripped.error === "");
const rawUnclosed = "前文<rp_check><item id=\"q1\"><answer>答</answer></item>后文";
const su = SC.stripCheckBlock(rawUnclosed);
t("stripCheckBlock: 未闭合不改动原文",
  su.text === rawUnclosed && su.removed === 0 && !!su.error);
const rawNoTag = "只有正文\n<content>保留</content>";
const sn = SC.stripCheckBlock(rawNoTag);
t("stripCheckBlock: 缺失标签不改动原文并报错",
  sn.text === rawNoTag && sn.removed === 0 && !!sn.error);
const rawFence = "前文\n```xml\n<rp_check><item id=\"q1\"><answer>示例</answer></item></rp_check>\n```\n后文";
const sf = SC.stripCheckBlock(rawFence);
t("stripCheckBlock: 代码围栏内的标签不改动原文",
  sf.text === rawFence && sf.removed === 0 && /fence/i.test(sf.error));
const rawProtected = [
  "<thinking>先想</thinking>",
  "<rp_check><item id=\"q1\"><answer>自检</answer></item></rp_check>",
  "```js",
  "const x = 1;",
  "```",
  "<状态栏>HP 5/5</状态栏>",
  "正文段落"
].join("\n");
const sp = SC.stripCheckBlock(rawProtected);
t("stripCheckBlock: 保留 thinking/其他代码块/状态栏/正文",
  sp.removed === 1 && sp.error === "" && sp.text.indexOf("<rp_check>") < 0 &&
  sp.text.indexOf("<thinking>先想</thinking>") >= 0 &&
  sp.text.indexOf("```js\nconst x = 1;\n```") >= 0 &&
  sp.text.indexOf("<状态栏>HP 5/5</状态栏>") >= 0 &&
  sp.text.indexOf("正文段落") >= 0);
const rawMulti = "甲<rp_check>A</rp_check>乙<rp_check>B</rp_check>丙";
const sm = SC.stripCheckBlock(rawMulti);
t("stripCheckBlock: 多个完整块全部删除、不吞正文",
  sm.text === "甲乙丙" && sm.removed === 2 && sm.error === "");
const rawMixedFence = "外<rp_check>A</rp_check>\n```\n<rp_check>B</rp_check>\n```";
const smix = SC.stripCheckBlock(rawMixedFence);
t("stripCheckBlock: 含围栏内标签时整体不改动",
  smix.text === rawMixedFence && smix.removed === 0 && /fence/i.test(smix.error));

/* ---------- extractContent ---------- */
t("extractContent: 单个完整 content", SC.extractContent("前言<content>正文甲</content>后记") === "正文甲");
t("extractContent: 大小写不敏感且多个合并",
  SC.extractContent("<CONTENT>甲</CONTENT> 中间 <content>乙</content>") === "甲\n乙");
t("extractContent: 缺失完整标签返回空",
  SC.extractContent("没有标签") === "" && SC.extractContent("<content>未闭合") === "");
t("extractContent: 空内容返回空",
  SC.extractContent("<content>   </content><content>\n</content>") === "");

/* ---------- buildInlinePrompt ---------- */
const ip = SC.buildInlinePrompt(def.questions);
t("buildInlinePrompt: 含严格格式模板与题号",
  ip.indexOf("<rp_check>") >= 0 && ip.indexOf("</rp_check>") >= 0 &&
  ip.indexOf('id="q1"') >= 0 && ip.indexOf('id="q6"') >= 0 &&
  ip.indexOf("<answer>") >= 0 && ip.indexOf("<evidence>") >= 0);
t("buildInlinePrompt: 含先闭合 thinking/1-3 句/自包含/不改题号/正文要求",
  /thinking/.test(ip) && /闭合/.test(ip) && /1-3/.test(ip) && /自包含/.test(ip) &&
  /不改.*题号|不要.*改动.*题号/.test(ip) && /正常正文/.test(ip) && /evidence/.test(ip));
t("buildInlinePrompt: 包含题目正文且不输出解释",
  ip.indexOf(def.questions[0].text) >= 0 && ip.indexOf(def.questions[5].text) >= 0 && /不输出正文|不要输出正文/.test(ip));

/* ---------- buildReviewRequest ---------- */
const body20k = "甲".repeat(20000) + "TAIL_SENTINEL";
const rr = SC.buildReviewRequest([{ id: "q1", answer: "旧答", evidence: "旧据" }], `<thinking>隐藏</thinking><content>${body20k}</content>`, { contentOnly: true });
t("buildReviewRequest: contentOnly 提取正文并截断 20000 字",
  rr && rr.indexOf("<rp_previous_review>") >= 0 && rr.indexOf("旧答") >= 0 &&
  rr.indexOf("甲".repeat(20000)) >= 0 && rr.indexOf("TAIL_SENTINEL") < 0 && rr.indexOf("隐藏") < 0);
t("buildReviewRequest: 要求只报明确依据、最多 3 条、含 issue 格式",
  /明确文本依据/.test(rr) && /最多\s*3\s*条/.test(rr) &&
  rr.indexOf("<issue>") >= 0 && rr.indexOf("<type>") >= 0 && rr.indexOf("<description>") >= 0 &&
  rr.indexOf("<evidence>") >= 0 && rr.indexOf("<suggestion>") >= 0);
t("buildReviewRequest: contentOnly 无内容返回空串（跳过复盘）",
  SC.buildReviewRequest([], "<thinking>只有思考</thinking>", { contentOnly: true }) === "" &&
  SC.buildReviewRequest([], "无标签正文", { contentOnly: true }) === "" &&
  SC.buildReviewRequest([], "<content>  </content>", { contentOnly: true }) === "");
const rrRaw = SC.buildReviewRequest("", "<content>原始输出</content>尾部", {});
t("buildReviewRequest: 非 contentOnly 返回 string 且包含原文", typeof rrRaw === "string" && rrRaw.indexOf("原始输出") >= 0);

/* ---------- parseReviewBlock ---------- */
const rv = SC.parseReviewBlock(`<rp_previous_review>
  <status>ok</status>
  <issue><type>边界</type><description>角色读心</description><evidence>“我知道你隐瞒了”</evidence><suggestion>改为观察神色</suggestion></issue>
  <issue><type>格式</type><description>缺字段</description><evidence>...</evidence><suggestion>补字段</suggestion></issue>
  <issue><type>情绪</type><description>无铺垫暴怒</description><evidence>...</evidence><suggestion>降温</suggestion></issue>
  <issue><type>多余</type><description>第四条</description><evidence>...</evidence><suggestion>丢弃</suggestion></issue>
</rp_previous_review>`);
t("parseReviewBlock: 最多 3 条 issue 且字段完整、有 issue 强制 warning",
  rv && rv.status === "warning" && rv.issues.length === 3 &&
  rv.issues[0].type === "边界" && rv.issues[0].description === "角色读心" &&
  rv.issues[0].evidence === "“我知道你隐瞒了”" && rv.issues[0].suggestion === "改为观察神色");
t("parseReviewBlock: 缺 description 的 issue 跳过",
  (() => {
    const r = SC.parseReviewBlock(`<rp_previous_review><status>warning</status>
      <issue><type>无描述</type><evidence>e</evidence></issue>
      <issue><type>有效</type><description>有效描述</description><evidence>e</evidence><suggestion>s</suggestion></issue>
    </rp_previous_review>`);
    return r && r.issues.length === 1 && r.issues[0].description === "有效描述" && r.status === "warning";
  })());
t("parseReviewBlock: 无标签返回 null、未闭合返回 null",
  SC.parseReviewBlock("没有复盘标签") === null && SC.parseReviewBlock("<rp_previous_review><status>ok</status>") === null);
t("parseReviewBlock: status 缺失默认 ok，显式 ok 无 issue 为 ok",
  (() => {
    const a = SC.parseReviewBlock("<rp_previous_review><status>ok</status></rp_previous_review>");
    const b = SC.parseReviewBlock("<rp_previous_review></rp_previous_review>");
    return a && a.status === "ok" && a.issues.length === 0 && b && b.status === "ok" && b.issues.length === 0;
  })());
t("parseReviewBlock: 无 status 但有 issue 默认转 warning",
  (() => {
    const r = SC.parseReviewBlock("<rp_previous_review><issue><type>t</type><description>d</description></issue></rp_previous_review>");
    return r && r.status === "warning" && r.issues.length === 1;
  })());

/* ---------- buildSeparateMessages ---------- */
const msgs = SC.buildSeparateMessages(def.questions, { scene: "书房", step: 2 });
t("buildSeparateMessages: 返回 system/user 两条消息",
  Array.isArray(msgs) && msgs.length === 2 && msgs[0].role === "system" && msgs[1].role === "user" &&
  typeof msgs[0].content === "string" && typeof msgs[1].content === "string");
t("buildSeparateMessages: 含格式、题目与上下文",
  msgs[0].content.indexOf("<rp_check>") >= 0 && msgs[1].content.indexOf(def.questions[0].text) >= 0 &&
  msgs[1].content.indexOf("书房") >= 0);

/* ---------- 导出与静态纯度守卫 ---------- */
const expectedExports = [
  "createQuestion", "normalizeQuestion", "defaultGeneralPreset", "createPreset", "normalizePreset",
  "resolveQuestions", "parseCheckBlock", "stripCheckBlock", "extractContent",
  "buildInlinePrompt", "buildReviewRequest", "parseReviewBlock", "buildSeparateMessages"
];
t("导出全部要求函数", expectedExports.every(k => typeof SC[k] === "function"));
const src = fs.readFileSync(MOD_PATH, "utf8");
const forbidden = /\b(?:document|fetch|setTimeout|setInterval|localStorage|XMLHttpRequest|WebSocket|navigator|requestAnimationFrame)\b/;
t("模块源码无 document/fetch/定时器/localStorage 等访问",
  !forbidden.test(src) && src.indexOf("require(") < 0 && src.indexOf("process.") < 0);
const gctx = {};
gctx.globalThis = gctx;
vm.runInNewContext(src, gctx);
t("UMD 全局导出 globalThis.RP_SELFCHECK", !!gctx.RP_SELFCHECK && typeof gctx.RP_SELFCHECK.parseCheckBlock === "function" && gctx.RP_SELFCHECK !== SC);

console.log(`selfcheck: ${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
