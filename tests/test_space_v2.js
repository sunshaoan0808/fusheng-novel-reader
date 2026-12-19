/* RP_SPACE P2「间 · 局外聊天」语义路由 + 候选卡草稿→应用校验纯模块回归。
 * 纯 Node、无依赖、无网络；仅验证纯函数，不接线 UI、不写 localStorage。 */
"use strict";
const path = require("path");

let pass = 0, fail = 0;
const t = (name, ok) => {
  if (ok) pass++;
  else { fail++; console.log("FAIL:", name); }
};

const S = require(path.join(__dirname, "..", "www", "rp", "space.js"));

/* ---------- 1. 导出与旧兼容 ---------- */
t("v2 新导出函数齐全且挂在 globalThis.RP_SPACE",
  typeof S.classifyIntent === "function"
  && typeof S.buildDraftPrompt === "function"
  && typeof S.buildDraftMessages === "function"
  && typeof S.parseDraftReply === "function"
  && typeof S.validateDraft === "function"
  && typeof S.buildApplyPatch === "function"
  && globalThis.RP_SPACE === S);
t("旧导出仍保留",
  typeof S.scopeKey === "function"
  && typeof S.load === "function"
  && typeof S.save === "function"
  && typeof S.clear === "function"
  && typeof S.buildContext === "function"
  && typeof S.buildMessages === "function"
  && typeof S.appendMessage === "function"
  && typeof S.normalizeState === "function"
  && typeof S.emptyState === "function");
t("旧 buildMessages 默认行为未变（只读系统约束 + 上下文 + 末条 user）", (() => {
  const st = S.emptyState();
  const empty = S.buildMessages(st, "   ", "资料");
  const m = S.buildMessages(st, "  分析一下设定矛盾  ", "角色：阿茶\n简介：茶馆掌柜");
  return empty.length === 0 && m.length === 2
    && m[0].role === "system"
    && m[0].content.includes("局外顾问")
    && m[0].content.includes("不生成可应用卡片")
    && m[0].content.includes("不声称已保存任何改动")
    && m[0].content.includes("【当前资料】")
    && m[1].role === "user" && m[1].content === "分析一下设定矛盾";
})());
t("旧 buildMessages 历史截取 12 条且不改入参", (() => {
  const st = {version: 1, updatedAt: "t", messages: Array.from({length: 15}, (_, i) => ({
    role: i % 2 === 0 ? "user" : "assistant", content: "h" + i
  }))};
  const before = JSON.stringify(st);
  const m = S.buildMessages(st, "新问题", "");
  return m.length === 14 && m[1].content === "h3" && m[12].content === "h14"
    && JSON.stringify(st) === before;
})());

/* ---------- 2. classifyIntent ---------- */
t("classifyIntent 空串/空白/null 返回 answer",
  S.classifyIntent("") === "answer"
  && S.classifyIntent("   \n\t ") === "answer"
  && S.classifyIntent(null) === "answer"
  && S.classifyIntent(undefined) === "answer");
t("classifyIntent 生成/新建/创建/写一张/做个/草拟 + 卡/角色 → draft_card",
  S.classifyIntent("帮我生成一张角色卡") === "draft_card"
  && S.classifyIntent("新建角色卡") === "draft_card"
  && S.classifyIntent("创建一个卡") === "draft_card"
  && S.classifyIntent("写一张卡吧") === "draft_card"
  && S.classifyIntent("做个角色") === "draft_card"
  && S.classifyIntent("草拟一个角色卡") === "draft_card"
  && S.classifyIntent("  生成 角色卡  ") === "draft_card");
t("classifyIntent 单独出现卡/角色或生成词不误判 draft_card",
  S.classifyIntent("这张卡怎么样") === "answer"
  && S.classifyIntent("生成一段总结") === "answer"
  && S.classifyIntent("角色叫什么") === "answer");
t("classifyIntent 为什么/分析/对比/查询/解释/是什么 → query",
  S.classifyIntent("为什么角色会这样") === "query"
  && S.classifyIntent("分析一下设定矛盾") === "query"
  && S.classifyIntent("对比两张卡") === "query"
  && S.classifyIntent("查询世界书条目") === "query"
  && S.classifyIntent("解释这个设定") === "query"
  && S.classifyIntent("他的动机是什么") === "query");
t("classifyIntent 其余 → answer，且不依赖 LLM/外部状态",
  S.classifyIntent("你好") === "answer"
  && S.classifyIntent("讲个建议") === "answer"
  && S.classifyIntent("继续") === "answer");

/* ---------- 3. buildDraftPrompt / buildDraftMessages ---------- */
const cardForPrompt = {
  name: "阿茶",
  description: "茶馆掌柜，慢性子。",
  personality: "温和",
  scenario: "老街茶馆",
  tags: ["掌柜", "日常"],
  apiKey: "sk-SECRET-KEY",
  key: "SECRET2",
  worldbook: [{title: "茶馆", content: "秘密条目"}]
};
const prompt = S.buildDraftPrompt(cardForPrompt, "写一张同世界观的角色卡");
t("buildDraftPrompt 含 JSON 约束与固定字段",
  typeof prompt === "string"
  && prompt.includes("JSON")
  && prompt.includes("只输出一个合法的 JSON 对象")
  && prompt.includes("不要解释")
  && prompt.includes("name")
  && prompt.includes("description")
  && prompt.includes("personality")
  && prompt.includes("scenario")
  && prompt.includes("first_mes")
  && prompt.includes("alternate_greetings")
  && prompt.includes("tags")
  && prompt.includes("extensions"));
t("buildDraftPrompt 不写正文/不改世界书 + 长度限制",
  prompt.includes("不写角色扮演正文")
  && prompt.includes("不改写现有设定或世界书")
  && prompt.includes("不超过")
  && prompt.includes(String(S.MAX_DRAFT_NAME))
  && prompt.includes(String(S.MAX_DRAFT_DESC))
  && prompt.includes(String(S.MAX_ALT_GREETINGS))
  && prompt.includes(String(S.MAX_DRAFT_TAGS)));
t("buildDraftPrompt 含当前卡摘要用于防冲突且不泄露 key",
  prompt.includes("阿茶")
  && prompt.includes("茶馆掌柜")
  && prompt.includes("【当前卡摘要")
  && prompt.includes("【用户请求】")
  && prompt.includes("写一张同世界观的角色卡")
  && !prompt.includes("sk-SECRET-KEY")
  && !prompt.includes("SECRET2"));
t("buildDraftPrompt 空卡/空请求也不抛，仍含约束",
  (() => {
    const p = S.buildDraftPrompt(null, "");
    return typeof p === "string" && p.includes("JSON") && p.includes("【用户请求】");
  })());
t("buildDraftMessages 空请求返回空数组，否则 system+user",
  (() => {
    const empty = S.buildDraftMessages(cardForPrompt, "  ");
    const m = S.buildDraftMessages(cardForPrompt, "写一张角色卡", "补充：不要现代科技");
    return empty.length === 0
      && m.length === 2
      && m[0].role === "system"
      && m[0].content.includes("JSON")
      && m[0].content.includes("阿茶")
      && m[0].content.includes("【补充资料】")
      && m[0].content.includes("不要现代科技")
      && !m[0].content.includes("sk-SECRET-KEY")
      && m[1].role === "user"
      && m[1].content === "写一张角色卡";
  })());
t("buildDraftMessages 无上下文不塞空补充资料", (() => {
  const m = S.buildDraftMessages(cardForPrompt, "写一张角色卡", "");
  return m.length === 2 && !m[0].content.includes("【补充资料】");
})());

/* ---------- 4. parseDraftReply ---------- */
const goodDraftObj = {
  name: "  新角色  ",
  description: "  一个角色简介。  ",
  personality: " 冷静 ",
  scenario: " 雨夜 ",
  first_mes: " 你来了。 ",
  alternate_greetings: [" 备选一 ", "备选一", "备选二"],
  tags: [" 悬疑 ", "悬疑", " 日常 "],
  extensions: {safe: " ok "}
};
const pure = S.parseDraftReply(JSON.stringify(goodDraftObj));
t("parse 纯 JSON 返回规范化 {card,warnings}",
  !!pure && pure.card && Array.isArray(pure.warnings)
  && pure.card.name === "新角色"
  && pure.card.description === "一个角色简介。"
  && pure.card.personality === "冷静"
  && pure.card.scenario === "雨夜"
  && pure.card.first_mes === "你来了。"
  && pure.card.alternate_greetings.join("|") === "备选一|备选二"
  && pure.card.tags.join("|") === "悬疑|日常"
  && pure.card.extensions.safe === "ok");
t("parse ```json 围栏可提取", (() => {
  const p = S.parseDraftReply("```json\n" + JSON.stringify(goodDraftObj) + "\n```");
  return !!p && p.card.name === "新角色";
})());
t("parse 首尾杂字可提取首个 JSON 对象", (() => {
  const p = S.parseDraftReply("好的，这是草稿：\n" + JSON.stringify(goodDraftObj) + "\n以上，请查收。");
  return !!p && p.card.name === "新角色" && p.card.tags.length === 2;
})());
t("parse 坏 JSON / 空 / 非字符串返回 null 不抛异常", (() => {
  let ok = true;
  try {
    ok = S.parseDraftReply("{not json") === null
      && S.parseDraftReply("完全不是 JSON") === null
      && S.parseDraftReply("") === null
      && S.parseDraftReply(null) === null
      && S.parseDraftReply(123) === null
      && S.parseDraftReply("{}{") === null
      && S.parseDraftReply("{bad}") === null;
  } catch (e) { ok = false; }
  return ok;
})());
t("parse 数组返回 null（含围栏数组）", (() => {
  const arr = JSON.stringify([goodDraftObj]);
  return S.parseDraftReply(arr) === null
    && S.parseDraftReply("```json\n" + arr + "\n```") === null
    && S.parseDraftReply("[1,2,3]") === null;
})());
t("parse 缺 name / 空白 name 返回 null", (() => {
  const noName = Object.assign({}, goodDraftObj);
  delete noName.name;
  const blank = Object.assign({}, goodDraftObj, {name: "   "});
  return S.parseDraftReply(JSON.stringify(noName)) === null
    && S.parseDraftReply(JSON.stringify(blank)) === null;
})());
t("parse 防原型污染且只取白名单字段", (() => {
  delete Object.prototype.polluted;
  delete Object.prototype.polluted2;
  const raw = '{"__proto__":{"polluted":true},"constructor":{"prototype":{"x":1}},'
    + '"prototype":{"y":1},"name":"安全角色","unknown_field":"drop",'
    + '"system_prompt":"hack","extensions":{"__proto__":{"polluted2":true},"safe":" keep "}}';
  const p = S.parseDraftReply(raw);
  const own = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
  return !!p
    && p.card.name === "安全角色"
    && ({}.polluted === undefined)
    && ({}.polluted2 === undefined)
    && !own(p.card, "__proto__")
    && !own(p.card, "constructor")
    && !own(p.card, "prototype")
    && !own(p.card, "unknown_field")
    && !own(p.card, "system_prompt")
    && p.card.extensions.safe === "keep"
    && !own(p.card.extensions, "__proto__")
    && p.warnings.some(w => w.includes("未知字段"))
    && !JSON.stringify(p).includes("polluted");
})());
t("parse 字符串 trim/截断、数组上限与非字符串条目过滤", (() => {
  const raw = {
    name: "名".repeat(S.MAX_DRAFT_NAME + 20),
    description: "描".repeat(S.MAX_DRAFT_DESC + 50),
    personality: "性".repeat(S.MAX_DRAFT_PERSONALITY + 10),
    scenario: "景".repeat(S.MAX_DRAFT_SCENARIO + 10),
    first_mes: "开".repeat(S.MAX_DRAFT_FIRST_MES + 10),
    alternate_greetings: Array.from({length: S.MAX_ALT_GREETINGS + 3}, (_, i) => "备" + i),
    tags: ["标签", 42, null].concat(Array.from({length: S.MAX_DRAFT_TAGS + 5}, (_, i) => "t" + i))
  };
  const p = S.parseDraftReply(JSON.stringify(raw));
  return !!p
    && p.card.name.length <= S.MAX_DRAFT_NAME
    && p.card.description.length <= S.MAX_DRAFT_DESC
    && p.card.personality.length <= S.MAX_DRAFT_PERSONALITY
    && p.card.scenario.length <= S.MAX_DRAFT_SCENARIO
    && p.card.first_mes.length <= S.MAX_DRAFT_FIRST_MES
    && p.card.alternate_greetings.length <= S.MAX_ALT_GREETINGS
    && p.card.tags.length <= S.MAX_DRAFT_TAGS
    && p.card.tags.every(x => typeof x === "string")
    && p.card.tags.indexOf("标签") >= 0
    && p.warnings.some(w => w.includes("超长"))
    && p.warnings.some(w => w.includes("非字符串"));
})());
t("parse 非数组 alternate_greetings/tags 容错为 [] 并告警", (() => {
  const p = S.parseDraftReply(JSON.stringify({
    name: "角色", alternate_greetings: "不是数组", tags: "也不是数组"
  }));
  return !!p && Array.isArray(p.card.alternate_greetings) && p.card.alternate_greetings.length === 0
    && Array.isArray(p.card.tags) && p.card.tags.length === 0
    && p.warnings.some(w => w.includes("不是数组"));
})());
t("parse 支持 {card:{...},warnings:[]} 包裹", (() => {
  const p = S.parseDraftReply(JSON.stringify({
    card: {name: "包裹角色", tags: ["x"]},
    warnings: ["来源提示"]
  }));
  return !!p && p.card.name === "包裹角色" && p.warnings.includes("来源提示");
})());

/* ---------- 5. validateDraft ---------- */
const validDraft = {
  card: {
    name: "新角色",
    description: "简介",
    personality: "性格",
    scenario: "场景",
    first_mes: "开场",
    alternate_greetings: ["备选"],
    tags: ["标签"]
  },
  warnings: []
};
t("validate 合法草稿 ok=true errors 为空并返回 draft",
  (() => {
    const v = S.validateDraft(validDraft);
    return v.ok === true && v.errors.length === 0 && Array.isArray(v.warnings)
      && v.draft && v.draft.card.name === "新角色"
      && Array.isArray(v.draft.warnings);
  })());
t("validate name 空/非字符串/过长报错", (() => {
  const empty = S.validateDraft({card: {name: "   "}, warnings: []});
  const nonStr = S.validateDraft({card: {name: 123}, warnings: []});
  const longName = S.validateDraft({card: {name: "名".repeat(S.MAX_DRAFT_NAME + 1)}, warnings: []});
  return empty.ok === false && empty.errors.some(e => e.includes("name"))
    && nonStr.ok === false && nonStr.errors.some(e => e.includes("name"))
    && longName.ok === false && longName.errors.some(e => e.includes("name"));
})());
t("validate description/personality/scenario/first_mes 长度超限报错", (() => {
  const over = S.validateDraft({card: {
    name: "角色",
    description: "描".repeat(S.MAX_DRAFT_DESC + 1),
    personality: "性".repeat(S.MAX_DRAFT_PERSONALITY + 1),
    scenario: "景".repeat(S.MAX_DRAFT_SCENARIO + 1),
    first_mes: "开".repeat(S.MAX_DRAFT_FIRST_MES + 1)
  }, warnings: []});
  return over.ok === false
    && over.errors.some(e => e.includes("description"))
    && over.errors.some(e => e.includes("personality"))
    && over.errors.some(e => e.includes("scenario"))
    && over.errors.some(e => e.includes("first_mes"));
})());
t("validate alternate_greetings 数组/上限/条目类型与长度检查", (() => {
  const notArr = S.validateDraft({card: {name: "角色", alternate_greetings: "x"}, warnings: []});
  const tooMany = S.validateDraft({card: {
    name: "角色",
    alternate_greetings: Array.from({length: S.MAX_ALT_GREETINGS + 1}, (_, i) => "备" + i)
  }, warnings: []});
  const badItem = S.validateDraft({card: {name: "角色", alternate_greetings: [1, "ok"]}, warnings: []});
  const longItem = S.validateDraft({card: {
    name: "角色", alternate_greetings: ["备".repeat(S.MAX_DRAFT_GREETING + 1)]
  }, warnings: []});
  return notArr.ok === false && tooMany.ok === false
    && badItem.ok === false && longItem.ok === false;
})());
t("validate tags 必须为字符串数组并限数量/单项长度", (() => {
  const notArr = S.validateDraft({card: {name: "角色", tags: "x"}, warnings: []});
  const tooMany = S.validateDraft({card: {
    name: "角色", tags: Array.from({length: S.MAX_DRAFT_TAGS + 1}, (_, i) => "t" + i)
  }, warnings: []});
  const badItem = S.validateDraft({card: {name: "角色", tags: ["ok", 9]}, warnings: []});
  const longItem = S.validateDraft({card: {name: "角色", tags: ["标".repeat(S.MAX_DRAFT_TAG + 1)]}, warnings: []});
  return notArr.ok === false && tooMany.ok === false
    && badItem.ok === false && longItem.ok === false;
})());
t("validate 空/坏输入返回 ok=false 不抛异常", (() => {
  let ok = true;
  try {
    const a = S.validateDraft(null);
    const b = S.validateDraft("bad");
    const c = S.validateDraft([]);
    ok = a.ok === false && a.errors.length > 0
      && b.ok === false && b.errors.length > 0
      && c.ok === false && c.errors.length > 0;
  } catch (e) { ok = false; }
  return ok;
})());
t("validate 空可选字段给 warnings 但不因缺可选字段失败", (() => {
  const v = S.validateDraft({card: {name: "角色"}, warnings: []});
  return v.ok === true && v.errors.length === 0 && v.warnings.length > 0;
})());
t("validate 接受 parse 结果且纯函数不改入参", (() => {
  const before = JSON.stringify(pure);
  const v = S.validateDraft(pure);
  return v.ok === true && JSON.stringify(pure) === before;
})());

/* ---------- 6. buildApplyPatch ---------- */
const baseCard = {
  name: "旧角色",
  description: "旧简介",
  tags: ["旧标签"],
  alternate_greetings: ["旧备选"],
  worldbook: [{title: "世界书条目", content: "保留"}],
  raw: {unknown: true},
  secretField: {keep: 1},
  apiKey: "sk-BASE-KEY"
};
t("buildApplyPatch 返回新快照 patch 且不改 base/draft", (() => {
  const draft = JSON.parse(JSON.stringify(validDraft));
  draft.card.name = "应用后的名字";
  draft.card.tags = ["新标签"];
  const baseBefore = JSON.stringify(baseCard);
  const draftBefore = JSON.stringify(draft);
  const res = S.buildApplyPatch(draft, baseCard);
  return res.ok === true && res.errors.length === 0 && !!res.patch
    && res.patch.name === "应用后的名字"
    && res.patch.description === "简介"
    && res.patch.tags.join("|") === "新标签"
    && JSON.stringify(baseCard) === baseBefore
    && JSON.stringify(draft) === draftBefore;
})());
t("buildApplyPatch 保留 base 既有未知字段，不被草稿白名单外字段覆盖", (() => {
  const draftWithExtra = {
    card: {
      name: "新角色",
      description: "新简介",
      unknown_field: "不应写入",
      system_prompt: "hack",
      worldbook: [{title: "恶意覆盖", content: "不应生效"}]
    },
    warnings: []
  };
  const baseBefore = JSON.stringify(baseCard);
  const res = S.buildApplyPatch(draftWithExtra, baseCard);
  return res.ok === true
    && res.patch.name === "新角色"
    && JSON.stringify(res.patch.worldbook) === JSON.stringify(baseCard.worldbook)
    && res.patch.secretField === baseCard.secretField
    && res.patch.raw === baseCard.raw
    && res.patch.apiKey === "sk-BASE-KEY"
    && !Object.prototype.hasOwnProperty.call(res.patch, "unknown_field")
    && !Object.prototype.hasOwnProperty.call(res.patch, "system_prompt")
    && JSON.stringify(baseCard) === baseBefore;
})());
t("buildApplyPatch 返回字段是克隆（改 patch 不影响 draft/base）", (() => {
  const draft = JSON.parse(JSON.stringify(validDraft));
  const res = S.buildApplyPatch(draft, baseCard);
  res.patch.tags.push("外部改动");
  res.patch.alternate_greetings.push("外部备选");
  return draft.card.tags.length === 1 && draft.card.alternate_greetings.length === 1
    && baseCard.tags.length === 1 && baseCard.alternate_greetings.length === 1
    && res.patch.tags !== draft.card.tags
    && res.patch.alternate_greetings !== draft.card.alternate_greetings;
})());
t("buildApplyPatch 无 base 时只输出白名单字段", (() => {
  const draft = {
    card: {
      name: "新角色",
      description: "简介",
      personality: "性格",
      scenario: "场景",
      first_mes: "开场",
      alternate_greetings: ["备选"],
      tags: ["标签"],
      __proto__: {polluted: true},
      evil: "x"
    },
    warnings: []
  };
  const res = S.buildApplyPatch(draft, null);
  const allowed = ["name", "description", "personality", "scenario", "first_mes",
    "alternate_greetings", "tags", "extensions"];
  return res.ok === true
    && Object.keys(res.patch).every(k => allowed.indexOf(k) >= 0)
    && !Object.prototype.hasOwnProperty.call(res.patch, "evil")
    && ({}.polluted === undefined);
})());
t("buildApplyPatch 整稿校验失败时 ok=false 且 patch=null", (() => {
  const bad = S.buildApplyPatch({card: {name: ""}, warnings: []}, baseCard);
  const tooLong = S.buildApplyPatch({card: {
    name: "角色", description: "长".repeat(S.MAX_DRAFT_DESC + 1)
  }, warnings: []}, baseCard);
  const badDraft = S.buildApplyPatch(null, baseCard);
  return bad.ok === false && bad.patch === null && bad.errors.length > 0
    && tooLong.ok === false && tooLong.patch === null && tooLong.errors.length > 0
    && badDraft.ok === false && badDraft.patch === null && badDraft.errors.length > 0;
})());
t("buildApplyPatch 支持直接传入裸卡草稿并保留 extensions 白名单", (() => {
  const rawDraft = {
    name: "裸卡角色",
    description: "简介",
    tags: ["a"],
    alternate_greetings: [],
    extensions: {soul: {note: " keep "}}
  };
  const res = S.buildApplyPatch(rawDraft, {name: "旧", custom: 1});
  return res.ok === true
    && res.patch.name === "裸卡角色"
    && res.patch.custom === 1
    && res.patch.extensions.soul.note === "keep";
})());
t("buildApplyPatch 不写 localStorage（只读纯函数）", (() => {
  const m = {};
  const old = globalThis.localStorage;
  globalThis.localStorage = {
    getItem(k) { return Object.prototype.hasOwnProperty.call(m, k) ? m[k] : null; },
    setItem(k, v) { m[k] = String(v); },
    removeItem(k) { delete m[k]; }
  };
  const res = S.buildApplyPatch(validDraft, baseCard);
  globalThis.localStorage = old;
  return res.ok === true && Object.keys(m).length === 0;
})());

console.log(`space_v2: ${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
