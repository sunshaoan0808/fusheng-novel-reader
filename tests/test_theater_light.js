/* RP_THEATER_LIGHT 自有轻量视觉小说剧场纯模块回归（纯 Node，无依赖、无网络）。
 * 覆盖：UMD/globalThis 导出、协议字段/默认值/白名单、parseStageReply 纯 JSON / ```json 围栏 /
 * 首尾杂字 / 坏 JSON / 非对象 / 超长截断 / 未知字段丢弃 / HTML 与脚本剥离 / 原型键不污染 / 不抛异常、
 * validateStageJson 严格错误、normalizeStageJson 宽松归一不修改入参、
 * reduceStage advance/choice/setExpression/close 纯函数不可变/非法 action 原样返回/历史上限、
 * buildStageMessages JSON 约束 + 独立小剧场声明 + 不写主线/不引用别的模块私有数据、demoStage 可试玩。 */
"use strict";
const path = require("path");
let pass = 0, fail = 0;
const t = (name, ok, extra) => {
  if (ok) pass++;
  else { fail++; console.log("FAIL:", name, extra ? (" :: " + extra) : ""); }
};
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const T = require(path.join(__dirname, "..", "www", "rp", "theater_light.js"));

/* ---------- 导出 ---------- */
t("CommonJS 导出与 globalThis.RP_THEATER_LIGHT 同一对象",
  !!T && globalThis.RP_THEATER_LIGHT === T);
t("导出必需函数",
  ["parseStageReply", "validateStageJson", "normalizeStageJson", "demoStage", "reduceStage",
   "buildStageMessages", "buildStageFromReply", "buildContinueMessages"]
    .every(k => typeof T[k] === "function"));
t("表情白名单为六个固定值",
  eq(T.EXPRESSIONS, ["calm", "happy", "angry", "sad", "shy", "surprised"]));
t("demoStage 返回可继续状态机推进的初始状态",
  (() => {
    const d = T.demoStage();
    return !!d && d.step === 0 && Array.isArray(d.history) && d.history.length === 0
      && d.closed === false && !!d.current
      && d.current.choices.length >= 2 && d.current.choices.length <= 4
      && T.validateStageJson(d.current).ok === true;
  })());
t("demoStage 每次返回独立副本", (() => {
  const a = T.demoStage(), b = T.demoStage();
  return a !== b && a.current !== b.current && a.current.choices !== b.current.choices;
})());

/* ---------- parseStageReply ---------- */
const sample = {
  scene: "天台",
  sprite: "阿岚",
  expression: "happy",
  text: "风很大，她却笑得很轻松。",
  choices: [{id: "near", text: "走近一点"}, {id: "stay", text: "留在原地"}],
  html: "<b>bad</b>",
  style: "color:red",
  script: "alert(1)"
};
const p1 = T.parseStageReply(JSON.stringify(sample));
t("parse 纯 JSON 成功并返回固定五字段", (() => {
  if (!p1) return false;
  return eq(Object.keys(p1).sort(), ["choices", "expression", "scene", "sprite", "text"])
    && p1.scene === "天台" && p1.sprite === "阿岚" && p1.expression === "happy"
    && p1.text === "风很大，她却笑得很轻松。" && p1.choices.length === 2
    && p1.choices[0].id === "near" && p1.choices[1].text === "留在原地";
})());
t("parse 丢弃未知字段（html/style/script/next 等）", (() => {
  if (!p1) return false;
  return !("html" in p1) && !("style" in p1) && !("script" in p1) && !("next" in p1);
})());

const fence = "好的，下面是结果：\n```json\n" + JSON.stringify({
  scene: "书房", sprite: "沈砚", expression: "calm", text: "灯还亮着。",
  choices: [{id: "knock", text: "敲门"}]
}) + "\n```\n希望你喜欢";
const p2 = T.parseStageReply(fence);
t("parse 从 ```json 围栏中提取", !!p2 && p2.scene === "书房" && p2.text === "灯还亮着。" && p2.choices.length === 1);
t("parse 从无语言围栏中提取", (() => {
  const p = T.parseStageReply("```\n{\"text\":\"围栏内容\",\"expression\":\"shy\"}\n```");
  return !!p && p.text === "围栏内容" && p.expression === "shy";
})());
t("parse 从首尾杂字中提取 JSON 对象", (() => {
  const p = T.parseStageReply("开场白：{\"scene\":\"街角\",\"text\":\"你来了。\",\"choices\":[{\"id\":\"a\",\"text\":\"点头\"}]} 结束语");
  return !!p && p.scene === "街角" && p.text === "你来了。" && p.choices.length === 1;
})());
t("parse 默认值：缺失 scene/sprite/expression 回落", (() => {
  const p = T.parseStageReply('{"text":"只有台词"}');
  return !!p && p.scene === "小剧场" && p.sprite === "旁白"
    && p.expression === "calm" && eq(p.choices, []);
})());
t("parse 可选 next 字符串合法但被归一化丢弃", (() => {
  const p = T.parseStageReply('{"text":"有下一幕提示","next":"去码头"}');
  return !!p && p.text === "有下一幕提示" && !("next" in p);
})());

t("parse 坏 JSON 返回 null", T.parseStageReply('{"text":"没闭合"') === null);
t("parse 空串/空白/非字符串返回 null",
  T.parseStageReply("") === null && T.parseStageReply("   ") === null &&
  T.parseStageReply(null) === null && T.parseStageReply(undefined) === null &&
  T.parseStageReply({text: "x"}) === null && T.parseStageReply(123) === null);
t("parse JSON 数组/字符串/数字返回 null",
  T.parseStageReply("[1,2,3]") === null && T.parseStageReply('"text"') === null && T.parseStageReply("42") === null);
t("parse 缺 text / text 非字符串 / text 为空 返回 null",
  T.parseStageReply('{"scene":"x"}') === null &&
  T.parseStageReply('{"text":123}') === null &&
  T.parseStageReply('{"text":"   "}') === null);
t("parse 非法 expression 返回 null", T.parseStageReply('{"text":"x","expression":"evil"}') === null);
t("parse choices 非数组返回 null", T.parseStageReply('{"text":"x","choices":"a"}') === null);
t("parse 非法 choices 项返回 null",
  T.parseStageReply('{"text":"x","choices":[{"text":""}]}') === null &&
  T.parseStageReply('{"text":"x","choices":[{"id":1,"text":"a"}]}') === null &&
  T.parseStageReply('{"text":"x","choices":["a"]}') === null);

t("parse 超长 text/scene/sprite/choice 截断而不是丢弃", (() => {
  const longText = "甲".repeat(T.MAX_TEXT + 80);
  const longScene = "乙".repeat(T.MAX_SCENE + 20);
  const longSprite = "丙".repeat(T.MAX_SPRITE + 20);
  const longChoice = "丁".repeat(T.MAX_CHOICE_TEXT + 20);
  const raw = JSON.stringify({
    scene: longScene, sprite: longSprite, expression: "sad", text: longText,
    choices: [{id: "a", text: longChoice}]
  });
  const p = T.parseStageReply(raw);
  return !!p && p.text.length === T.MAX_TEXT && p.scene.length === T.MAX_SCENE
    && p.sprite.length === T.MAX_SPRITE && p.choices[0].text.length === T.MAX_CHOICE_TEXT;
})());
t("parse 超过 4 个选项截断为前 4 个", (() => {
  const choices = [];
  for (let i = 0; i < 7; i++) choices.push({id: "c" + i, text: "选项" + i});
  const p = T.parseStageReply(JSON.stringify({text: "多选项", choices}));
  return !!p && p.choices.length === T.MAX_CHOICES
    && p.choices[0].id === "c0" && p.choices[3].id === "c3";
})());
t("parse 重复选项 id 只保留首个", (() => {
  const p = T.parseStageReply(JSON.stringify({
    text: "重复 id",
    choices: [{id: "same", text: "一"}, {id: "same", text: "二"}, {id: "other", text: "三"}]
  }));
  return !!p && p.choices.length === 2 && p.choices[0].text === "一" && p.choices[1].id === "other";
})());
t("parse 防 HTML/脚本：标签与 script/style 内容被剥离为纯文本", (() => {
  const p = T.parseStageReply(JSON.stringify({
    scene: "<b>天台</b>",
    sprite: "<script>alert('s')</script>阿岚",
    text: "你好<script>alert(1)</script>世界<img src=x onerror=alert(2)><style>body{display:none}</style>",
    choices: [{id: "a", text: "<i>选择</i><svg onload=alert(3)>"}]
  }));
  if (!p) return false;
  return p.scene === "天台" && p.sprite === "阿岚" && p.text === "你好世界"
    && p.choices[0].text === "选择"
    && !/[<>]/.test(p.scene + p.sprite + p.text + p.choices[0].text);
})());
t("parse 纯脚本/纯标签 text 清洗后为空，返回 null",
  T.parseStageReply('{"text":"<script>alert(1)</script>"}') === null);
t("parse 原型污染键不会污染 Object.prototype", (() => {
  const p = T.parseStageReply('{"text":"安全","__proto__":{"polluted":true},"constructor":"x","prototype":"y"}');
  return !!p && p.text === "安全" && ({}).polluted === undefined && !Object.prototype.hasOwnProperty.call(p, "__proto__");
})());
t("parse 不抛异常", (() => {
  const weird = ['{"text":', "```json\n{]\n```", "{{{{", "{\"text\":\"a\",\"choices\":[null]}", "x".repeat(2000)];
  let threw = false;
  for (const w of weird) {
    try { T.parseStageReply(w); } catch (e) { threw = true; }
  }
  return !threw;
})());

/* ---------- validateStageJson / normalizeStageJson ---------- */
t("validateStageJson 合法对象 ok=true errors=[]", (() => {
  const v = T.validateStageJson(p1);
  return v.ok === true && Array.isArray(v.errors) && v.errors.length === 0;
})());
t("validateStageJson 非对象/缺 text/坏 expression/坏 choices/超长 均失败", (() => {
  const bad = [
    null, [], "x",
    {scene: "无正文"},
    {text: "x", expression: "evil"},
    {text: "x", choices: "no"},
    {text: "x", choices: [{id: "a", text: ""}]},
    {text: "x", choices: [{id: "a", text: "a"}, {id: "a", text: "b"}]},
    {text: "字".repeat(T.MAX_TEXT + 1)},
    {text: "x", next: 123},
    {text: "x", choices: [null]}
  ];
  return bad.every(b => T.validateStageJson(b).ok === false && T.validateStageJson(b).errors.length > 0);
})());
t("validateStageJson 拒绝 __proto__/constructor/prototype 键",
  T.validateStageJson(JSON.parse('{"text":"x","__proto__":{"polluted":true}}')).ok === false &&
  T.validateStageJson({text: "x", constructor: {x: 1}}).ok === false &&
  T.validateStageJson({text: "x", choices: [{text: "a", prototype: 1}]}).ok === false);
t("validateStageJson 忽略未知字段（仅归一化丢弃，不算错误）",
  T.validateStageJson({text: "x", unknown: 1, html: "<b>y</b>"}).ok === true);
t("validateStageJson 不抛异常",
  (() => { try { T.validateStageJson(undefined); return true; } catch (e) { return false; } })());

t("normalizeStageJson 宽松归一：默认值/非法表情回落/未知字段丢弃/不修改入参", (() => {
  const input = {
    scene: "", sprite: "", expression: "unknown", text: "  台词  ",
    choices: [{id: "", text: " 选项一 "}, {id: "x", text: "重复A"}, {id: "x", text: "重复B"}],
    extra: "drop"
  };
  const before = JSON.stringify(input);
  const out = T.normalizeStageJson(input);
  return !!out && JSON.stringify(input) === before
    && out.scene === "小剧场" && out.sprite === "旁白" && out.expression === "calm"
    && out.text === "台词" && out.choices.length === 2 && out.choices[0].id === "c1"
    && out.choices[0].text === "选项一" && out.choices[1].text === "重复A" && !("extra" in out);
})());
t("normalizeStageJson 无 text 或非对象返回 null",
  T.normalizeStageJson({scene: "x"}) === null &&
  T.normalizeStageJson(null) === null && T.normalizeStageJson([]) === null);

/* ---------- reduceStage ---------- */
const s0 = T.demoStage();
const s0Snap = JSON.stringify(s0);
const nextStage = {
  scene: "码头", sprite: "阿岚", expression: "surprised",
  text: "船笛响了。", choices: [{id: "board", text: "上船"}, {id: "wait", text: "再等等"}]
};
const s1 = T.reduceStage(s0, {type: "advance", stage: nextStage});
t("advance 携带 stage：step+1、记录历史、替换 current、不修改旧 state", (() => {
  return JSON.stringify(s0) === s0Snap && s0.step === 0 && s0.history.length === 0
    && s1 !== s0 && s1.step === 1 && s1.history.length === 1
    && s1.history[0].step === 0 && s1.history[0].text === s0.current.text
    && s1.history[0].choice === null
    && s1.current.scene === "码头" && s1.current.text === "船笛响了。"
    && s1.current.expression === "surprised" && s1.current.choices.length === 2
    && s1.closed === false;
})());
t("advance 不带 stage：step+1 保留 current 并写入历史", (() => {
  const a = T.reduceStage(s1, {type: "advance"});
  return a !== s1 && a.step === 2 && a.history.length === 2
    && a.current.text === s1.current.text && a.history[1].step === 1;
})());
t("advance 非法 stage 原样返回（===）",
  T.reduceStage(s1, {type: "advance", stage: {text: ""}}) === s1 &&
  T.reduceStage(s1, {type: "advance", stage: "bad"}) === s1);

const sChoice = T.reduceStage(s1, {type: "choice", id: "board"});
t("choice 合法选项：step+1、历史记下选项、清空当前选项、不可变", (() => {
  return sChoice !== s1 && s1.current.choices.length === 2
    && sChoice.step === 2 && sChoice.history.length === 2
    && sChoice.history[1].choice.id === "board" && sChoice.history[1].choice.text === "上船"
    && sChoice.current.choices.length === 0
    && sChoice.current.text === s1.current.text;
})());
t("choice 携带新 stage：切到新幕并记录选项", (() => {
  const c = T.reduceStage(s1, {type: "choice", id: "wait", stage: nextStage});
  return c.step === 2 && c.history[1].choice.id === "wait"
    && c.current.scene === nextStage.scene && c.current.text === nextStage.text;
})());
t("choice 未知 id / 非法 stage 原样返回",
  T.reduceStage(s1, {type: "choice", id: "nope"}) === s1 &&
  T.reduceStage(s1, {type: "choice"}) === s1 &&
  T.reduceStage(s1, {type: "choice", id: "board", stage: {text: ""}}) === s1);

const sExpr = T.reduceStage(s1, {type: "setExpression", expression: "angry"});
t("setExpression 更新表情且不推进 step/历史、不可变", (() => {
  return sExpr !== s1 && sExpr.current !== s1.current
    && sExpr.current.expression === "angry"
    && sExpr.step === s1.step && sExpr.history.length === s1.history.length
    && s1.current.expression === "surprised";
})());
t("setExpression 非法表情原样返回",
  T.reduceStage(s1, {type: "setExpression", expression: "evil"}) === s1 &&
  T.reduceStage(s1, {type: "setExpression"}) === s1);

const sClosed = T.reduceStage(s1, {type: "close"});
t("close 置 closed=true 且保留内容；关闭后其它 action 不变", (() => {
  return sClosed !== s1 && sClosed.closed === true
    && sClosed.current.text === s1.current.text && s1.closed === false
    && T.reduceStage(sClosed, {type: "advance", stage: nextStage}) === sClosed
    && T.reduceStage(sClosed, {type: "choice", id: "board"}) === sClosed
    && T.reduceStage(sClosed, {type: "setExpression", expression: "sad"}) === sClosed
    && T.reduceStage(sClosed, {type: "close"}) === sClosed;
})());
t("非法 action（null/空对象/未知类型/缺字段）原样返回",
  T.reduceStage(s1, null) === s1 &&
  T.reduceStage(s1, {}) === s1 &&
  T.reduceStage(s1, {type: "boom"}) === s1 &&
  T.reduceStage(null, {type: "advance"}) === null &&
  T.reduceStage(s1, "advance") === s1);

t("历史最多保留 MAX_HISTORY 条且保留最近记录", (() => {
  let st = T.demoStage();
  for (let i = 0; i < T.MAX_HISTORY + 15; i++) {
    st = T.reduceStage(st, {
      type: "advance",
      stage: {scene: "幕", sprite: "甲", expression: "calm", text: "第" + i + "幕", choices: []}
    });
  }
  return st.step === T.MAX_HISTORY + 15
    && st.history.length === T.MAX_HISTORY
    && st.history[st.history.length - 1].step === T.MAX_HISTORY + 14
    && st.history[0].step === 15
    && st.current.text === "第" + (T.MAX_HISTORY + 14) + "幕";
})());
t("reduceStage 每次调用不修改输入嵌套对象/数组", (() => {
  const before = JSON.stringify(s1);
  T.reduceStage(s1, {type: "advance", stage: nextStage});
  T.reduceStage(s1, {type: "choice", id: "board"});
  T.reduceStage(s1, {type: "setExpression", expression: "shy"});
  T.reduceStage(s1, {type: "close"});
  return JSON.stringify(s1) === before;
})());

/* ---------- buildStageMessages ---------- */
const card = {name: "林晚", description: "旧书店老板，说话轻。"};
const bmsgs = T.buildStageMessages(card, sChoice, {user: "想看雨夜重逢"});
t("buildStageMessages 返回 system+user 两条消息",
  Array.isArray(bmsgs) && bmsgs.length === 2 &&
  bmsgs[0].role === "system" && bmsgs[1].role === "user" &&
  typeof bmsgs[0].content === "string" && typeof bmsgs[1].content === "string");
const sys = bmsgs && bmsgs[0] ? bmsgs[0].content : "";
t("buildStageMessages 含协议字段与 JSON 约束",
  sys.includes("JSON") && sys.includes("scene") && sys.includes("sprite") &&
  sys.includes("expression") && sys.includes("text") && sys.includes("choices") &&
  sys.includes("calm") && sys.includes("happy") && sys.includes("angry") &&
  sys.includes("sad") && sys.includes("shy") && sys.includes("surprised") &&
  sys.includes("id") && sys.includes("不要输出未知字段"));
t("buildStageMessages 声明独立小剧场且不影响正史",
  sys.includes("独立小剧场") && sys.includes("不影响正史"));
t("buildStageMessages 不含主线写入/存储/其它模块私有数据指令", (() => {
  const forbid = /saveHist|localStorage|sessionStorage|setItem|写入主线|写入存档|保存存档|更新记忆|改写记忆|RP_THEATER_FACE|RP_PCOMMENTS|nd_rp_/i;
  return !forbid.test(sys) && !forbid.test(bmsgs[1].content);
})());
t("buildStageMessages 带角色卡摘要、当前幕与用户要求",
  sys.includes("林晚") && sys.includes("旧书店老板") &&
  sys.includes(sChoice.current.text) && bmsgs[1].content.includes("想看雨夜重逢"));
t("buildStageMessages 接受历史数组/状态对象，纯函数不修改入参", (() => {
  const h = [{step: 0, scene: "旧", sprite: "林晚", expression: "calm", text: "旧台词", choice: {id: "a", text: "旧选择"}}];
  const hSnap = JSON.stringify(h);
  const cSnap = JSON.stringify(card);
  const m = T.buildStageMessages(card, h, {user: "继续"});
  return JSON.stringify(h) === hSnap && JSON.stringify(card) === cSnap
    && m[0].content.includes("旧选择") && m[0].content.includes("旧台词");
})());
t("buildStageMessages 缺省 card/history/opts 也可生成合法请求",
  (() => {
    const m = T.buildStageMessages(null, [], undefined);
    return Array.isArray(m) && m.length === 2 && m[0].role === "system" && m[1].content.length > 0;
  })());
t("buildStageMessages 对超长历史摘要截断", (() => {
  const hist = [];
  for (let i = 0; i < 60; i++) hist.push({step: i, text: "很长的历史".repeat(40)});
  const m = T.buildStageMessages(card, hist, {user: "继续"});
  return m[0].content.length < 4000;
})());

/* ---------- buildStageFromReply / buildContinueMessages ---------- */
t("buildStageFromReply 普通回复：生成固定五字段、sprite 取 speaker、choices 默认空",
  (() => {
    const st = T.buildStageFromReply("雨停后，她把伞收起来。", {speaker: "林晚"});
    return !!st && eq(Object.keys(st).sort(), ["choices", "expression", "scene", "sprite", "text"])
      && st.scene === "小剧场" && st.sprite === "林晚" && st.expression === "calm"
      && st.text === "雨停后，她把伞收起来。" && eq(st.choices, []);
  })());
t("buildStageFromReply 清洗隐藏协议/思考/状态/脚本块，去选项块后再解析选项",
  (() => {
    const raw = "开场白正文。"
      + "<rp_check>CHECK_DATA</rp_check>"
      + "<rppc-data>{\"items\":[]}</rppc-data>"
      + "<!-- <rppc-data>HIDDEN_COMMENT</rppc-data> -->"
      + "<rp_think>内部思考</rp_think>"
      + "<think>另一段思考</think>"
      + "<ws>WORLD</ws>"
      + "<status>HP 100</status>"
      + "<small>引导语\n1️⃣ 靠近她\n2️⃣ 转身离开\n提示：不要写进正文</small>"
      + "<script>alert(1)</script><b>加粗保留</b>";
    const st = T.buildStageFromReply(raw, {speaker: "阿岚"});
    if (!st) return false;
    const forbidden = ["CHECK_DATA", "HIDDEN_COMMENT", "内部思考", "另一段思考", "WORLD", "HP 100", "alert(1)", "引导语", "提示"];
    return st.text.includes("开场白正文。") && st.text.includes("加粗保留")
      && !/[<>]/.test(st.text)
      && forbidden.every(x => !st.text.includes(x))
      && st.choices.length === 2
      && st.choices[0].text === "靠近她" && st.choices[1].text === "转身离开";
  })());
t("buildStageFromReply 解析 roleplay_options 选项块并限 4 项",
  (() => {
    const raw = "正文。\n<roleplay_options>\n引导\n1. 【邪恶响应】靠近\n2. 退后\n3. 观察\n4. 说话\n5. 第六个\n</roleplay_options>";
    const st = T.buildStageFromReply(raw);
    return !!st && st.text === "正文。" && st.choices.length === T.MAX_CHOICES
      && st.choices[0].text === "靠近" && st.choices[0].id === "c1"
      && st.choices[3].text === "说话";
  })());
t("buildStageFromReply 剥掉 ```status / ```状态 围栏（状态栏不进入舞台气泡）",
  (() => {
    const st = T.buildStageFromReply("她推过茶盏。\n\n```status\n[时间]：戌时\n[沈怀清]：阶段：春风化雨｜好感：+2\n```", {speaker: "沈怀清"});
    return !!st && st.text.includes("她推过茶盏") && !st.text.includes("\`\`\`") && !st.text.includes("阶段：");
  })());
t("buildStageFromReply 空文本/仅空白/仅隐藏块/仅标签返回 null",
  T.buildStageFromReply("") === null &&
  T.buildStageFromReply("   \n\t") === null &&
  T.buildStageFromReply("<rp_check>x</rp_check><status>y</status><small>1. a</small>") === null &&
  T.buildStageFromReply("<script>alert(1)</script><b></b>") === null &&
  T.buildStageFromReply(null) === null && T.buildStageFromReply(undefined) === null);
t("buildStageFromReply 超长正文截断到 MAX_TEXT 并以省略号结尾",
  (() => {
    const long = "长".repeat(T.MAX_TEXT + 500);
    const st = T.buildStageFromReply(long, {speaker: "旁白君"});
    return !!st && st.text.length <= T.MAX_TEXT
      && st.text.length === T.MAX_TEXT && st.text.endsWith("…")
      && st.text.startsWith("长");
  })());
t("buildStageFromReply 多段超长保留正文顺序（不丢弃前段只留最长段）",
  (() => {
    const a = "短段".repeat(10);
    const b = "长段内容".repeat(400);
    const c = "尾段".repeat(5);
    const st = T.buildStageFromReply([a, b, c].join("\n\n"));
    return !!st && st.text.length <= T.MAX_TEXT && st.text.endsWith("…")
      && st.text.startsWith("短段") && st.text.includes("长段内容");
  })());
t("buildStageMessages 支持主线前情上下文，且不改变无上下文旧输出",
  (() => {
    const base = T.buildStageMessages({name: "阿岚"}, [], {user: "继续"});
    const withCtx = T.buildStageMessages({name: "阿岚"}, [], {user: "继续", context: "玩家：喝茶\n角色：她推过茶盏"});
    const sysBase = base.find(m => m.role === "system").content;
    const sysCtx = withCtx.find(m => m.role === "system").content;
    return !sysBase.includes("主线最近前情") && sysCtx.includes("主线最近前情")
      && sysCtx.includes("她推过茶盏") && sysCtx.includes("不要另起炉灶");
  })());
t("buildStageFromReply 情绪关键词映射六种表情；显式 expression 优先",
  (() => {
    const cases = [
      ["她很开心地笑了", "happy"],
      ["他生气地咬牙", "angry"],
      ["她难过地哭了", "sad"],
      ["她害羞地脸红", "shy"],
      ["大家都很惊讶", "surprised"],
      ["他平静地喝茶", "calm"]
    ];
    return cases.every(([txt, exp]) => T.buildStageFromReply(txt).expression === exp)
      && T.buildStageFromReply("开心", {expression: "sad"}).expression === "sad"
      && T.buildStageFromReply("开心", {expression: "invalid"}).expression === "happy";
  })());
t("buildStageFromReply sprite 优先级：opts.speaker/name/card.name/当前角色/默认「角色」",
  (() => {
    const prev = globalThis.CHAT;
    try {
      globalThis.CHAT = {name: "当前角色"};
      const a = T.buildStageFromReply("x", {name: "名字", card: {name: "卡名"}});
      const b = T.buildStageFromReply("x", {card: {name: "卡名"}});
      const c = T.buildStageFromReply("x");
      delete globalThis.CHAT;
      const d = T.buildStageFromReply("x");
      return a.sprite === "名字" && b.sprite === "卡名"
        && c.sprite === "当前角色" && d.sprite === "角色"
        && T.buildStageFromReply("x", {speaker: "说话者", name: "名字"}).sprite === "说话者";
    } finally {
      if (prev === undefined) delete globalThis.CHAT; else globalThis.CHAT = prev;
    }
  })());
t("buildStageFromReply 不写 localStorage/不调用模型/不修改入参",
  (() => {
    const prev = globalThis.localStorage;
    let touched = 0;
    globalThis.localStorage = {
      getItem() { touched++; return null; },
      setItem() { touched++; },
      removeItem() { touched++; }
    };
    const opts = {speaker: "甲", card: {name: "甲"}};
    const snap = JSON.stringify(opts);
    try {
      const st = T.buildStageFromReply("正文", opts);
      return !!st && touched === 0 && JSON.stringify(opts) === snap;
    } finally {
      if (prev === undefined) delete globalThis.localStorage; else globalThis.localStorage = prev;
    }
  })());
t("buildStageFromReply 解析异常不抛出，坏输入返回 null 或安全结果",
  (() => {
    try {
      const weird = [Symbol("x"), {}, [], 123, true];
      return weird.every(v => {
        const r = T.buildStageFromReply(v);
        return r === null || (!!r && typeof r.text === "string");
      });
    } catch (e) { return false; }
  })());
t("buildContinueMessages 复用 buildStageMessages 返回 system+user，包含当前舞台与历史",
  (() => {
    const st = T.buildStageFromReply("新舞台正文。", {speaker: "林晚", expression: "happy"});
    const state = T.reduceStage(T.demoStage(), {type: "advance", stage: st});
    const hist = state.history;
    const snap = JSON.stringify(hist);
    const msgs = T.buildContinueMessages(state, hist, {user: "继续", card: {name: "林晚"}});
    return Array.isArray(msgs) && msgs.length === 2
      && msgs[0].role === "system" && msgs[1].role === "user"
      && msgs[0].content.includes("JSON")
      && msgs[0].content.includes("新舞台正文。")
      && msgs[0].content.includes("林晚")
      && msgs[1].content.includes("继续")
      && JSON.stringify(hist) === snap;
  })());
t("buildContinueMessages 接受原始 stage 对象和历史数组，不修改入参",
  (() => {
    const st = {scene: "街口", sprite: "甲", expression: "shy", text: "告示。", choices: []};
    const hist = [];
    const snapSt = JSON.stringify(st), snapH = JSON.stringify(hist);
    const msgs = T.buildContinueMessages(st, hist, {user: "然后呢"});
    return Array.isArray(msgs) && msgs.length === 2
      && msgs[0].content.includes("告示。")
      && JSON.stringify(st) === snapSt && JSON.stringify(hist) === snapH;
  })());

console.log(`theater_light: ${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
