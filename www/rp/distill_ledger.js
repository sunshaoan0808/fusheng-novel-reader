/* 事实账本蒸馏内核 (2026-12-03 试点, 2026-12-04 转正为精蒸默认内核;
 * 设计稿: 事实账本蒸馏内核设计-20261203)。
 * 取原子事实包架构的精华, 只换精蒸链的累积结构:
 * - 累积最小单位 = 原子事实条目 {charId, type, statement, quote, chunkId, seq},
 *   无逐字证据不入账; 入账守卫全是确定性代码 (引文验真/归因分诊送裁判/
 *   去重/同时序矛盾标记), 模型只负责逐块抽取与最后合成, 永不改写已入账历史。
 * - 逐块抽取一次调用抽本块全部在场角色 (成本 = 块数 + 人数, 不是乘积);
 *   喂给抽取的上下文 = 本块正文 + 已入账事实索引摘要 (仅去重提示, 不作真相续写)。
 * - 画像是合成视图: 全块入账后按人按阶段 (early/mid/late) 从事实包合成
 *   95 字段, 组装口径与 distillNovelFull 的 buildFinalFor 对齐, 产物结构一致,
 *   以便 A/B 与后续转正替换。粗蒸 (batch) 不走本内核。
 * 接线: distill_core.js 的精蒸路由 (整轮 full 与分级 full 组) 默认转调
 * distillNovelLedger; opts.kernel==="chain" 回旧增量链; 本模块不在场时
 * 路由自动回落旧链。 */
var DISTILL_LEDGER = (function(){
"use strict";

/* ── 事实类型表 v1 (14 类) ───────────────────────────────────────
 * 由 95 字段 (DISTILL_PROMPT_FULL 的 24 组) 的字段族归纳。fields 是该类事实
 * 主要喂养的画像字段 (合成提示的类型->字段指引取自此表); 一字段可被多类
 * 喂养时只列主类, 合成时模型按陈述内容自行分配。
 * 不入类型的字段: description_count/dialogue_count/thought_count/chunk_count
 * (管线自动统计)、evidence_source (组装时由事实块号确定性填充)、
 * contradiction_note (合成时据矛盾标记填写)。 */
var FACT_TYPES = [
  {id: "identity",   label: "身份定位", fields: ["core_identity", "faction_position", "world_belong", "story_role", "identity_anchor", "socio_economics", "social_soil", "role_tags", "ensemble_role", "theme_role"]},
  {id: "origin",     label: "出身根源", fields: ["background_imprint", "life_experience", "trauma_scar", "taboo_topics", "forbidden_behaviors"]},
  {id: "appearance", label: "外貌形貌", fields: ["gender", "age_stage", "appearance_feature", "height", "build", "physical_marks", "visual_identity"]},
  {id: "speech",     label: "语言表达", fields: ["speech_style", "cadence", "signature_phrases", "typical_lines", "sentence_openers", "connective_tokens", "sentence_endings", "forbidden_fillers", "voice_dressing", "subtext_style"]},
  {id: "behavior",   label: "行为事件", fields: ["habit_action", "action_pattern", "action_style", "carry_style", "pre_intro", "life_timeline"]},
  {id: "relation",   label: "人际关系", fields: ["key_bonds", "foil_pairs", "social_mode", "others_impression", "reputation"]},
  {id: "emotion",    label: "情感应激", fields: ["emotion_model", "fear_triggers", "stress_response", "anger_style", "joy_style", "grievance_style", "anger_triggers", "inner_conflict"]},
  {id: "belief",     label: "信念价值", fields: ["soul_goal", "hidden_desire", "inner_need", "values", "worldview", "belief_anchor", "moral_bottom_line", "moral_position", "restraint_threshold"]},
  {id: "trait",      label: "性格心理", fields: ["core_traits", "temperament_type", "big_five", "self_cognition", "private_self", "disguise_switch", "shadow_side", "fatal_flaw", "pressure_truth"]},
  {id: "mind",       label: "思维决策", fields: ["thinking_style", "cognitive_limits", "decision_rules", "reward_logic"]},
  {id: "capability", label: "能力资源", fields: ["strengths", "weaknesses", "interest_claim", "resource_dependence", "trade_principle"]},
  {id: "item",       label: "物品偏好", fields: ["signature_items", "preference_like", "dislike_hate"]},
  {id: "world",      label: "世界观绑定", fields: ["world_rule_fit", "rule_view", "plot_restriction"]},
  {id: "state",      label: "状态弧光", fields: ["timeline_stage", "arc_type", "arc_blocker", "arc_start", "arc_mid", "arc_end", "stance_stability", "ooc_redline"]}
];
var TYPE_IDS = {};
FACT_TYPES.forEach(function(t){ TYPE_IDS[t.id] = t; });
var COUNT_FIELDS = ["description_count", "dialogue_count", "thought_count", "chunk_count"];

function core(){
  if(typeof DISTILL_CORE === "undefined" || !DISTILL_CORE) throw new Error("DISTILL_CORE 不在场");
  return DISTILL_CORE;
}
function llm(){
  if(typeof DISTILL_LLM === "undefined" || !DISTILL_LLM || !DISTILL_LLM.chat)
    throw new Error("DISTILL_LLM 不在场");
  return DISTILL_LLM;
}
function termsOf(name, aliasIndex){
  var t = [name];
  ((aliasIndex && aliasIndex[name]) || []).forEach(function(a){
    if(a && t.indexOf(a) < 0) t.push(a);
  });
  return t;
}
function containsAny(text, terms){
  for(var i = 0; i < terms.length; i++){
    if(terms[i] && text.indexOf(terms[i]) >= 0) return true;
  }
  return false;
}
/* 陈述归一化 (只用于判同/判反, 不改落账原文): 剥引用标注、空白与标点 */
function normStmt(s){
  return String(s == null ? "" : s)
    .replace(/\[推测\]/g, "")
    .replace(/\[[^\]]*\]/g, "")
    .replace(/`/g, "")
    .replace(/[\s，。；：、·「」『』“”‘’（）()《》〈〉,.!?！？;:"'~～—-]+/g, "");
}

/* ── 逐块抽取 ─────────────────────────────────────────────────── */
var EXTRACT_SYSTEM = [
  "你是小说人物事实抽取器。从给定的小说正文片段中, 为本块在场的每个角色抽取原子事实。",
  "",
  "## 输出格式 (严格 JSON 对象, 不要代码块, 不要解释)",
  "{\"facts\": [{\"char\": \"角色本名\", \"type\": \"事实类型id\", \"statement\": \"一句话事实陈述\", \"quote\": \"逐字证据引文\"}], \"summary\": {\"events\": [{\"event\": \"一句话事件\", \"time_marker\": \"原文里的相对时间词, 没有留空\", \"characters\": [\"参与者本名\"], \"location\": \"发生地点, 没有留空\", \"evidence\": \"逐字引文 <=40字\"}], \"turning_points\": [\"...\"], \"hooks\": [\"...\"]}, \"entities\": {\"locations\": [{\"name\": \"地名\", \"aliases\": [\"别称\"], \"desc\": \"环境特征一句话\", \"region\": \"\", \"controller\": \"\", \"access\": \"\", \"evidence\": \"逐字引文\"}], \"items\": [{\"name\": \"物品名\", \"desc\": \"形制描写一句话\", \"owner\": \"\", \"rules\": \"\", \"status\": \"完好/损毁/遗失/被夺/下落不明\", \"evidence\": \"逐字引文\"}]}}",
  "entities 只收本块出现的有名字的地点、有特殊意义的物品(普通日用品不要), 每条必须带逐字 evidence; 没有就空数组。",
  "facts 规则见下。summary 是该块剧情梗概 (4–16 条事件按发生顺序; 可写不在场人物的事; evidence 必须逐字摘自本块正文; 没有就空数组), 供大纲/冲突/时间线用。",
  "",
  "## 事实类型 (type 只能取下列 id)",
  FACT_TYPES.map(function(t){ return "- " + t.id + " (" + t.label + "): 喂养字段 " + t.fields.join(", "); }).join("\n"),
  "",
  "## 规则",
  "1. char 必须是给定在场角色的本名 (canonical 名), 文中以别名/称谓出现的人物事实归到其本名下。",
  "2. statement 一条只写一个事实, 主语必须是该角色本人; 一句话说完, 不写评价、不写推测。",
  "3. quote 必须从本块正文中逐字摘录 (一字不改, 含标点), 且该引文必须能支撑这条陈述; 找不到逐字证据的事实不要输出。",
  "4. 只抽本块正文里有直接依据的事实; 不调用你对原作的记忆, 不补本块之外的情节。",
  "5. 陈述里提到的数值、称谓、物品名必须与引文一致; 引文一般不超过 60 字, 取最能支撑陈述的一句。",
  "6. 已入账索引摘要里已有的事实不要重复输出 (索引只供去重对照, 不是让你续写或改写的旧档案)。",
  "7. 本块没有某角色的事实就不要给该角色输出条目; 整块无事实时 facts 输出 [], summary 仍须给出。"
].join("\n");

/* 抽取输出上限 (2026-12-12 审计 #16): 旧实现固定 maxTokens:4000, 一次抽
 * 本块全部在场角色, 人一多输出必被截断, salvage 只能救回闭合元素, 尾部
 * 事实整段丢。按在场人数与块长动态抬, 超过 4000 字的长块每 1000 字 +300。
 * 2026-12-15: 底数 4000→6000、封顶 12000→16000 —— 推理型模型
 * (deepseek-v4.1-flash 等) 在抽取块上 reasoning 可吃 3–4k token, 5600 的预算
 * 一半以上被思考吃掉, 实测 14 块里 3 块 content 为空/finish=length; 抬底数后
 * 首跑即足, 不需要"截断放大重试"多花 2–3 倍时间。 */
var EXTRACT_BASE_TOKENS = 6000;
var EXTRACT_TOKENS_PER_EXTRA_CHAR = 800;
var EXTRACT_LONG_CHUNK_THRESHOLD = 4000;
var EXTRACT_TOKENS_PER_EXTRA_1K = 300;
var EXTRACT_MAX_TOKENS = 16000;
function extractMaxTokens(presentCount, textLen){
  var n = Math.max(1, parseInt(presentCount, 10) || 1);
  var len = Math.max(0, parseInt(textLen, 10) || 0);
  var extraChars = Math.max(0, len - EXTRACT_LONG_CHUNK_THRESHOLD);
  var t = EXTRACT_BASE_TOKENS +
    (n - 1) * EXTRACT_TOKENS_PER_EXTRA_CHAR +
    Math.floor(extraChars / 1000) * EXTRACT_TOKENS_PER_EXTRA_1K;
  return Math.min(EXTRACT_MAX_TOKENS, t);
}

function parseFactArray(content){
  return parseFactArrayDiag(content).arr;
}

/* 带诊断的解析: 失败时说清是哪一类 —— 空正文 / 没有数组 / JSON 不完整。
 * 此前一律塌成「抽取输出解析失败」五个字, 用户只看到失败率高, 不知道是
 * 网关掐了、模型只吐推理、还是输出被截断 (2026-12-06 用户实报)。 */
function parseFactArrayDiag(content){
  var raw = String(content || "");
  var s = raw.replace(/```json/gi, "```").replace(/```/g, "").trim();
  if(!s) return {arr: null, why: "模型返回空正文"};
  var a = s.indexOf("["), b = s.lastIndexOf("]");
  if(a >= 0 && b > a){
    var arr = null;
    try{ arr = JSON.parse(s.slice(a, b + 1)); }catch(e){ arr = null; }
    if(Array.isArray(arr)) return {arr: arr, why: ""};
  }
  if(a < 0) return {arr: null, why: "回复里没有 JSON 数组 (回复 " + s.length + " 字, 疑似只输出了推理过程或闲聊)"};
  /* 整段解析失败 (多为输出被 token 上限截断在半途): 降级抢救已完整
   * 闭合的元素, 部分事实照常入账, 不再整块跳过。抢救只修信封,
   * 元素内容一字不改, 入账仍过 bookFact 的引文验真等全部守卫。 */
  var salvaged = salvageFactArray(s, a);
  if(salvaged){
    try{ salvaged.salvaged = true; }catch(e){ console.warn('[fusheng]', e && e.message || e); }
    return {arr: salvaged, why: ""};
  }
  return {arr: null, why: "JSON 不完整或不合法 (回复 " + s.length + " 字, 疑似输出被截断)"};
}

/* 截断抢救: 从数组起点逐个扫描顶层对象 (字符串/转义感知的括号配平),
 * 完整闭合且可独立解析的元素逐个收下; 断在半途的尾元素丢弃;
 * 闭合但解析失败的元素跳过并在原地重新同步, 不连累后续元素。
 * 扫到数组闭合符或非对象元素即停。返回非空数组, 无可救元素返回 null。 */
function salvageFactArray(s, start){
  var out = [];
  var i = start + 1, n = s.length;
  while(i < n){
    while(i < n && /[\s,]/.test(s.charAt(i))) i++;
    if(i >= n || s.charAt(i) === "]") break;
    if(s.charAt(i) !== "{") break;
    var depth = 0, inStr = false, esc = false, closed = false, j = i;
    for(; j < n; j++){
      var c = s.charAt(j);
      if(inStr){
        if(esc) esc = false;
        else if(c === "\\") esc = true;
        else if(c === '"') inStr = false;
        continue;
      }
      if(c === '"'){ inStr = true; continue; }
      if(c === "{") depth++;
      else if(c === "}"){
        depth--;
        if(depth === 0){ closed = true; break; }
      }
    }
    if(!closed) break;
    var obj = null;
    try{ obj = JSON.parse(s.slice(i, j + 1)); }catch(e){ obj = null; }
    if(obj && typeof obj === "object" && !Array.isArray(obj)) out.push(obj);
    i = j + 1;
  }
  return out.length ? out : null;
}

/* 解析抽取回复: 新格式 {facts:[], summary:{}}; 也兼容旧数组格式与
 * 截断抢救 (parseFactArrayDiag)。summary 为 null 时调用方退回单独梗概调用。 */
function extractPayloadDiag(content){
  var s = String(content || "").replace(/```json/gi, "```").replace(/```/g, "").trim();
  if(!s) return {facts: null, summary: null, why: "模型返回空正文"};
  var oa = s.indexOf("{");
  if(oa >= 0){
    var ob = s.lastIndexOf("}");
    var obj = null;
    if(ob > oa){
      try{ obj = JSON.parse(s.slice(oa, ob + 1)); }catch(e){ obj = null; }
      if(!obj && typeof DISTILL_LLM !== "undefined" && DISTILL_LLM && DISTILL_LLM.parseJsonLoose)
        obj = DISTILL_LLM.parseJsonLoose(s.slice(oa, ob + 1));
    }
    if(obj && Array.isArray(obj.facts)){
      return {facts: obj.facts,
        summary: (obj.summary && typeof obj.summary === "object") ? obj.summary : null,
        entities: (obj.entities && typeof obj.entities === "object") ? obj.entities : null, why: ""};
    }
  }
  var dg = parseFactArrayDiag(s);
  return {facts: dg.arr, summary: null, entities: null, why: dg.why};
}
/* 账本抽取顺带产出的块梗概 → 规范化成 summarizeChunks 的结构, 直接写进
 * checkpoint["sum_"+id], 让 summarizeChunks 走缓存分支 (省掉每块一次调用)。 */
function normLedgerSummary(sm, chunk){
  if(!sm || typeof sm !== "object") return null;
  var cap = (typeof DISTILL_CHUNK !== "undefined" && DISTILL_CHUNK.MAX_CHARS) || 6000;
  var seen = String(chunk.text || "").slice(0, cap).replace(/\s+/g, "");
  var events = (Array.isArray(sm.events) ? sm.events : []).map(function(e){
    if(typeof e === "string") e = {event: e};
    if(!e || typeof e !== "object") return null;
    return {event: String(e.event || e.text || "").slice(0, 200),
      time_marker: String(e.time_marker || ""),
      characters: Array.isArray(e.characters) ? e.characters : (e.characters ? [e.characters] : []),
      location: String(e.location || ""),
      evidence: String(e.evidence || "")};
  }).filter(function(e){ return !!(e && e.event); });
  if(!events.length) return null;   /* 没事件就不落, 留给 summarizeChunks 兜底 */
  events.forEach(function(e){ if(e.evidence && seen.indexOf(String(e.evidence).replace(/\s+/g, "")) < 0) e.evidence = ""; });
  var hooks = (Array.isArray(sm.hooks) ? sm.hooks : []).map(function(h){
    if(typeof h === "string") return {hook: h, setup_chunk: chunk.id};
    if(h && typeof h === "object" && h.hook){ h.setup_chunk = h.setup_chunk || chunk.id; return h; }
    return null;
  }).filter(Boolean);
  return {chunk_id: chunk.id, title: chunk.title || "", events: events,
    turning_points: Array.isArray(sm.turning_points) ? sm.turning_points.slice(0, 16) : [],
    hooks: hooks.slice(0, 16)};
}

async function extractFacts(chunk, present, digest, aliasIndex, opts){
  var cap = (typeof DISTILL_CHUNK !== "undefined" && DISTILL_CHUNK.MAX_CHARS) || 6000;
  var excerpt = String(chunk.text || "").slice(0, cap);
  var payload = {
    chunk_id: chunk.id,
    chunk_title: chunk.title || "",
    characters: present.map(function(ch){
      return {name: ch, aliases: (aliasIndex && aliasIndex[ch]) || []};
    }),
    booked_index: digest,
    excerpt: excerpt
  };
  /* guidance (指定重蒸的理由 + 目标字段) 追加在 system 尾部, 与旧全套链
   * distillOneFull 同口径 (distill_core.js:117)。账本抽取不读它, 精蒸内核下
   * 「按字段+理由重蒸」就是空操作 (审计发现 #1)。只加文本, 不改抽取口径。 */
  var sys = EXTRACT_SYSTEM + (opts && opts.guidance ? "\n\n" + opts.guidance : "");
  var r = await llm().chat([
    {role: "system", content: sys},
    {role: "user", content: JSON.stringify(payload, null, 1)}
  ], {maxTokens: extractMaxTokens(present.length, excerpt.length), signal: opts.signal, stage: "extract"});
  var pd = extractPayloadDiag(r && r.content);
  if(!pd.facts) throw new Error("抽取解析失败: " + pd.why);
  /* 非索引属性: 不进 JSON/不入账, 只给本块写 checkpoint["sum_"+id] 用 */
  try{ pd.facts._summary = pd.summary || null; }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  try{ pd.facts._entities = pd.entities || null; }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  return pd.facts;
}

/* 已入账事实索引摘要: 只给类型+陈述摘要供抽取去重对照, 不给引文、不作真相。
 * 每人最多带最近 30 条, 单条陈述截 40 字, 控制提示体积。 */
function buildDigest(ledger, present){
  var digest = {};
  present.forEach(function(ch){
    var facts = ledger[ch] || [];
    digest[ch] = facts.slice(-30).map(function(f){
      return "[" + f.type + "] " + String(f.statement).slice(0, 40);
    });
  });
  return digest;
}

/* 补抽触发阈值 (2026-12-05 第四轮): 在场角色本块提及 (本名+别名
 * 出现次数合计) 不低于此数且主 pass 0 入账, 才单独补抽一轮。 */
var TOPUP_MIN_MENTIONS = 10;
/* 提及计数: 本名+别名在正文中的非重叠出现次数合计 (逐词 indexOf 推进)。
 * 有 DISTILL_CORE 时直接复用其 countMentions —— 裸亲属词 (妈妈/爸爸…)
 * 走所有格守卫, 他人亲属 (「陈猴妈妈」) 不算到裸词条目头上; 审计 #7 前
 * 本模块自实现计数, 绕过了这道守卫, 把别人的亲属戏份算成自己的在场。 */
function countMentions(text, ch, aliasIndex, allNames){
  if(typeof DISTILL_CORE !== "undefined" && DISTILL_CORE &&
     typeof DISTILL_CORE.countMentions === "function")
    return DISTILL_CORE.countMentions(text, ch, aliasIndex, allNames);
  var s = String(text || ""), n = 0;
  termsOf(ch, aliasIndex).forEach(function(t){
    if(!t) return;
    var i = 0;
    while((i = s.indexOf(t, i)) >= 0){ n++; i += t.length; }
  });
  return n;
}

/* ── 入账守卫 ─────────────────────────────────────────────────── */
/* char 归一: 本名直用; 别名 (aliasMap 的键或某角色别名表命中) 归本名;
 * 都不命中返回 null (拒收)。 */
function resolveChar(rawChar, characters, aliasMap, aliasIndex){
  if(!rawChar) return null;
  if(characters.indexOf(rawChar) >= 0) return rawChar;
  var canon = aliasMap && aliasMap[rawChar];
  if(canon && characters.indexOf(canon) >= 0) return canon;
  for(var i = 0; i < characters.length; i++){
    var al = (aliasIndex && aliasIndex[characters[i]]) || [];
    if(al.indexOf(rawChar) >= 0) return characters[i];
  }
  return null;
}

function normQuoteKey(q){
  return String(q || "").replace(/\s+/g, "");
}

/* 剥尽 Unicode 空白 (JS \s 含全角空格/不换行空格/行分隔符等):
 * 仅供守卫 1 的归一化比对, 归一化文本不落盘。 */
function stripWs(s){
  return String(s == null ? "" : s).replace(/\s/g, "");
}

/* 归因分诊 v2 (2026-12-04 第三轮): 旧口径「陈述+引文里本人一次未现、
 * 他人名出现」在 deepseek 抽取下永不触发——其陈述主语恒为本人本名,
 * 前两轮 A/B judgeCalls 恒为 0, 裁判路径从未被真实数据检验。
 * 新口径盯「证据锚不住归属」, 命中任一即送裁判:
 * T1 证据失锚: 引文里没有本人 (本名/别名)、却出现他人名——归属全靠
 *     抽取模型一句话, 引文本身证明不了这条事实属于本人 (类型不限:
 *     清安录实测嫌疑多在 behavior/belief/mind, 只盯高危类型会漏掉大半);
 * T2 旧口径保留: 陈述+引文里本人一次未现、他人出现 (含他人只在陈述);
 * T3 多头认领: 同一引文 (空白归一化) 已被他人认领——账本已有条目或
 *     本块候选里归到他人名下; 同一证据不可能同时是两个人的事实证据。
 * claims: {normQuoteKey: [charId,...]}, 调用方按账本+本块候选构建, 可缺省。
 * 返回命中的他人本名数组 (空数组 = 不送裁)。 */
function triageFact(fact, rosterNames, aliasIndex, claims){
  var stmt = String(fact.statement), quote = String(fact.quote);
  var selfTerms = termsOf(fact.charId, aliasIndex);
  var selfInQuote = containsAny(quote, selfTerms);
  var selfInStmt = containsAny(stmt, selfTerms);
  var hits = [];
  (rosterNames || []).forEach(function(n){
    if(!n || n === fact.charId) return;
    var t = termsOf(n, aliasIndex);
    var inQuote = containsAny(quote, t), inStmt = containsAny(stmt, t);
    if((!selfInQuote && inQuote) || (!selfInStmt && !selfInQuote && (inQuote || inStmt)))
      hits.push(n);
  });
  if(claims){
    var claimants = claims[normQuoteKey(quote)] || [];
    claimants.forEach(function(c){
      if(c && c !== fact.charId && hits.indexOf(c) < 0) hits.push(c);
    });
  }
  return hits;
}

/* 同时序矛盾的窄口径: 同 charId + 同 type + 同块 (同时序位) 的两条陈述,
 * 归一化后仅差否定词 (不/没/无/非/未) 且去否定后逐字相等 = 完全同题反义。
 * v1 只标记不拒收 (状态演进与视角差异靠合成步处理), 边界见报告。 */
var NEG_RE = /[不没无非未]/g;
function isNegationPair(a, b){
  var na = normStmt(a), nb = normStmt(b);
  if(na === nb) return false; /* 全等是去重的事, 不是矛盾 */
  var da = na.replace(NEG_RE, ""), db = nb.replace(NEG_RE, "");
  if(da !== db || da.length < 4) return false;
  var aNeg = NEG_RE.test(na); NEG_RE.lastIndex = 0;
  var bNeg = NEG_RE.test(nb); NEG_RE.lastIndex = 0;
  return aNeg !== bNeg;
}
function isDuplicate(a, b){
  var na = normStmt(a), nb = normStmt(b);
  if(!na || !nb) return false;
  if(na === nb) return true;
  /* 包含判同只对足够长的陈述启用, 防短句误杀 */
  if(na.length >= 8 && nb.indexOf(na) >= 0) return true;
  if(nb.length >= 8 && na.indexOf(nb) >= 0) return true;
  return false;
}

/* 单条入账: 过四道守卫后 push 进 ledger[charId]。
 * ctx: {characters, aliasMap, aliasIndex, rosterNames, ledger, audit, signal}
 * fact: 已组装的条目 {charId,type,statement,quote,chunkId,stage,seq}
 * 返回 true=入账 / false=拒收 (拒收原因已记 audit)。 */
async function bookFact(fact, ctx){
  var audit = ctx.audit;
  function reject(kind, reason){
    audit.rejected.push({kind: kind, charId: fact.charId, type: fact.type,
      statement: String(fact.statement).slice(0, 80), chunkId: fact.chunkId, reason: reason || ""});
    audit.stats["rejected_" + kind] = (audit.stats["rejected_" + kind] || 0) + 1;
    return false;
  }
  /* 守卫 1: 引文逐字命中本块原文 (子串校验, 与服务端 A1 引文定位同口径)。
   * 空白归一化回退 (2026-12-04 第三轮复盘后加): 源文本版式常在句内带
   * 换行/缩进空格, 模型引文连续书写——第三轮水浒轮 70 条 noevidence
   * 拒收里 69 条仅空白差异、实质失配仅 1 条, 该版式召回白丢约 40%。
   * 故严格逐字未命中时, 再比一遍双方剥尽 Unicode 空白后的逐字一致性:
   * 归一化只作用于空白, 除空白外任何字符 (字/标点/顺序) 差异仍算失配
   * 拒收。靠归一化入账的条数单独记 verified_after_ws_norm 供审计;
   * 落盘仍存模型给的原始引文与块号, 不存归一化文本。 */
  var chunkText = ctx.chunkText || "";
  if(chunkText.indexOf(fact.quote) < 0){
    var nq = stripWs(fact.quote);
    if(!nq || stripWs(chunkText).indexOf(nq) < 0)
      return reject("noevidence", "引文未逐字命中原文");
    audit.stats.verified_after_ws_norm = (audit.stats.verified_after_ws_norm || 0) + 1;
  }
  /* 守卫 2: 归因分诊 -> 裁判 (复用 distill_crossname 的 judgeCharacter 口径)。
   * 裁决来源两种: ctx.verdicts (主流程按块批量裁判后按事实对象回填,
   * judgeCalls 已在批量处计数, 这里不重复计); 无回填且未声明批量时
   * 逐条直调 (单测/外部调用方路径)。批量已试但无裁决 (整组失败/漏判)
   * 与直调失败同口径: fail-open 入账记未核, 不二次调用。 */
  var others = triageFact(fact, ctx.rosterNames, ctx.aliasIndex, ctx.quoteClaims);
  if(others.length){
    var judged = false;
    var hasPre = !!(ctx.verdicts && ctx.verdicts.has(fact));
    var pre = hasPre ? ctx.verdicts.get(fact) : null;
    if(pre === "cross") return reject("crossname", "裁判判定主语是他人: " + others.join("/"));
    if(pre === "ok") judged = true;
    if(!hasPre && !ctx.judgeBatched && typeof DISTILL_CROSSNAME !== "undefined" && DISTILL_CROSSNAME && DISTILL_CROSSNAME.judgeCharacter){
      audit.stats.judgeCalls = (audit.stats.judgeCalls || 0) + 1;
      try{
        var verdicts = await DISTILL_CROSSNAME.judgeCharacter(fact.charId, [{
          field: "fact",
          value: String(fact.statement) + " 证据：「" + String(fact.quote) + "」",
          others: others
        }], ctx.aliasIndex, {signal: ctx.signal, stage: "judge"});
        var v = verdicts && verdicts.fact;
        if(v === "cross") return reject("crossname", "裁判判定主语是他人: " + others.join("/"));
        if(v === "ok") judged = true;
      }catch(e){
        if(e && e.fatalConfig) throw e;
        console.warn('[fusheng]', e && e.message || e);  /* 裁判失败: fail-open 入账并标记未核, 与 crossname 口径一致 */
      }
    }
    if(!judged){ fact.unverified = true; audit.stats.judgeUnverified = (audit.stats.judgeUnverified || 0) + 1; }
  }
  var book = ctx.ledger[fact.charId] || (ctx.ledger[fact.charId] = []);
  /* 守卫 3: 去重 (同 charId + 同 type + 陈述归一化相等或长句包含) */
  for(var i = 0; i < book.length; i++){
    if(book[i].type === fact.type && isDuplicate(book[i].statement, fact.statement)){
      return reject("dup", "与已入账事实重复 (seq " + book[i].seq + ")");
    }
  }
  /* 守卫 4: 同时序矛盾窄口径: 只标记 conflictFlag, 不拒收 */
  book.forEach(function(old){
    if(old.chunkId === fact.chunkId && old.type === fact.type &&
       isNegationPair(old.statement, fact.statement)){
      old.conflictFlag = true; fact.conflictFlag = true;
      audit.stats.conflicts = (audit.stats.conflicts || 0) + 1;
      audit.conflicts.push({charId: fact.charId, type: fact.type, chunkId: fact.chunkId,
        kept: old.statement, flagged: fact.statement});
    }
  });
  book.push(fact);
  audit.stats.booked = (audit.stats.booked || 0) + 1;
  return true;
}

/* ── 合成 ─────────────────────────────────────────────────────── */
/* 字段派生指引 (2026-12-04 第三轮对账后补): schema 原来只给裸字段名,
 * 模型对格式型/归纳型/微特征字段无从下手——实测 values 因分隔符用逗号
 * 被门禁整段重摇、连坐丢掉 big_five 等 5 个已写字段; 语言微特征不知
 * 该从引文原话归纳而整组留空。这里给易丢字段一句话口径: 写什么、
 * 什么格式、没料时怎么办。只补合成提示, 不改任何守卫。 */
var FIELD_GUIDE = {
  values: "据信念/性格类事实归纳打分, 格式: 名=0-10整数, 多项用中文分号；分隔 (不要用逗号), 例: 求道=9；亲情=6",
  big_five: "据性格/情绪/行为类事实归纳打分, 格式: 外向性=整数；宜人性=整数；尽责性=整数；神经质=整数；开放性=整数 (均 0-10)",
  sentence_openers: "从事实引文里该角色的原话归纳其惯用起句方式; 引文里没有该角色原话则留空",
  connective_tokens: "从事实引文里该角色的原话归纳其惯用连接词/口头衔接; 没有原话则留空",
  sentence_endings: "从事实引文里该角色的原话归纳其惯用收句方式; 没有原话则留空",
  forbidden_fillers: "该角色说话时从不使用的填充词 (据其原话风格反推); 无把握则留空",
  subtext_style: "据语言/行为类事实归纳其言外之意与潜台词风格",
  signature_phrases: "从事实引文的原话里摘其标志性说法; 没有原话则留空",
  cadence: "据语言类事实归纳其语速与节奏",
  theme_role: "据身份类事实归纳其在故事主题中的位置",
  ensemble_role: "据身份/关系类事实归纳其在群像中的担当",
  foil_pairs: "据关系类事实写与其形成对照的人物及对照点",
  carry_style: "据行为类事实归纳其体态步态与待人接物的气度",
  reputation: "据关系/行为类事实归纳其名声、外号与口碑",
  interest_claim: "只写事实里明确出现的利益诉求或争夺目标; 事实只有能力描写时留空",
  resource_dependence: "只写事实里明确出现的资源依赖; 无则留空",
  trade_principle: "只写事实里明确出现的交易/交换原则; 无则留空",
  height: "只写事实引文里明确出现的身高/身形定性描写, 不要编数值; 无则留空",
  build: "只写事实引文里明确出现的体型描写; 无则留空",
  inner_conflict: "据情感/信念类事实归纳其内心矛盾",
  shadow_side: "据性格/行为类事实归纳其阴影面",
  fatal_flaw: "据性格/行为类事实归纳其致命弱点",
  private_self: "据性格类事实归纳其私下不为人见的一面",
  disguise_switch: "据性格/行为类事实归纳其伪装与真假切换",
  self_cognition: "据性格/思维类事实归纳其自我认知",
  trauma_scar: "据出身类事实归纳其创伤与伤痕",
  taboo_topics: "据出身/情感类事实归纳其禁忌话题",
  forbidden_behaviors: "据出身/信念类事实归纳其绝不做的行为",
  fear_triggers: "只写事实里明确出现的恐惧触发点; 事实只有积极情绪时留空",
  anger_style: "只写事实里明确出现的发怒方式; 无则留空",
  anger_triggers: "归纳 1-3 条红线触发事件: 什么举动会让他/她翻脸动手(如被拿把柄要挟/辱及至亲/揭伤心事) → 反应方式与强度; 只写事实里出现过的触发, 无则留空",
  joy_style: "据情感类事实归纳其喜悦的表达方式",
  grievance_style: "据情感类事实归纳其委屈与抱怨方式",
  arc_type: "据状态类事实归纳其弧光类型 (如压抑-觉醒/平弧/堕落)",
  life_timeline: "据行为/状态类事实按时序串起其生平节点",
  thinking_style: "据思维类事实归纳其思考方式",
  decision_rules: "据思维/行为类事实归纳其决策原则",
  cognitive_limits: "据思维类事实归纳其认知盲区",
  reward_logic: "只写事实里明确出现的奖惩与回报逻辑; 无则留空"
};

function schemaText(){
  var groups = core().FIELD_GROUPS;
  if(!groups) return "";
  return groups.map(function(g){
    return "### " + g.name + "\n" + g.fields.map(function(f){
      return "- **" + f + "**: " + (FIELD_GUIDE[f] || "");
    }).join("\n");
  }).join("\n");
}
var SYNTH_RULES = [
  "## 规则",
  "1. 只能使用事实包里的事实, 不许调用你对原作的记忆补料; 事实包没有依据的字段直接留空 (冒号后不写任何字), 禁止脑补、禁止占位词。",
  "2. 事实按 seq 时序排列: 同一主题前后变化是演进, 按时序写出变化 (如 arc_start/arc_mid/arc_end 与本阶段的时间位置对应)。",
  "3. 带矛盾标记的事实是同块同主题的互斥陈述: 二选一取舍 (优先引文更直接的一条), 并把取舍情况一句话记入 contradiction_note。",
  "4. typical_lines 只能用事实包引文里的原句; values 用 `名=0-10整数` 格式 (多项用中文分号；分隔, 不要用逗号), 无据留空; 计数字段 (description_count 等) 一律留空, 管线自动统计。",
  "5. 每条结论必须在值末尾标注来源事实序号, 格式: 〔seq:12,15〕 (seq 只能取事实包里对应事实的 seq, 多个用英文逗号分隔)。程序会按 seq 反查块号与引文, 不要再写 [chunk_id]; 没有事实依据的字段留空, 不写标记。",
  "6. 单个字段值不超过 80 个汉字, 列表最多 6 项; 总长不超过 5500 汉字。",
  "7. 逐字段核对: 输出前对着字段清单逐个检查, 凡事实包里有直接依据、或能由多条事实合理归纳的字段都必须填写, 不许只写最显眼的几组就收笔; 同一条事实可以同时喂养多个字段, 不要用过一次就丢。",
  "8. 评分归纳不算脑补: values / big_five 这类字段本来就是据性格、信念、情绪类事实归纳打分, 有相关事实就按字段旁注的格式给出评分; 只有完全没有相关事实时才留空。",
  "9. 语言微特征 (sentence_openers / connective_tokens / sentence_endings / forbidden_fillers / subtext_style / signature_phrases): 从事实包引文里该角色的原话归纳, 不要凭空编; 引文里没有该角色原话时整组留空。",
  "10. 每个字段在全文只出现一次, 写在它所属的组里; 不要在别的组里重复该字段行 (哪怕是留空行也不要重复)。"
].join("\n");

function factPackText(ch, stage, facts){
  var lines = ["# 事实包: " + ch + " (" + stage + " 阶段, 共 " + facts.length + " 条)"];
  FACT_TYPES.forEach(function(t){
    var fs = facts.filter(function(f){ return f.type === t.id; });
    if(!fs.length) return;
    lines.push("", "## " + t.label + " (" + t.id + ") -> 主要喂养: " + t.fields.join(", "));
    fs.forEach(function(f){
      lines.push("- [seq " + f.seq + " · " + f.chunkId + "] " + f.statement +
        (f.conflictFlag ? " (矛盾标记)" : "") + "\n  证据：「" + f.quote + "」");
    });
  });
  return lines.join("\n");
}

/* 合成 MD 字段行去重 (2026-12-04 第三轮): 模型会把同一字段在两个组里
 * 各写一行——实测 sentence_openers 在「语言表达」组写了值、又在
 * 「可选语言微特征」组留了空行, parseFullProfile 后写覆盖先写, 已填值
 * 被空行吞掉。合成层先做确定性去重: 每字段只保留一行 (优先第一条非空
 * 行, 全空则保留第一行), 其余重复行整行删除。只删重复行、不改任何
 * 字段内容, 之后的解析与门禁口径不变。 */
function dedupeFieldLines(md){
  var lines = String(md || "").split("\n");
  var re = /^\s*-\s*\*\*([a-z_]+)\*\*\s*[:：]\s*(.*)$/;
  var firstSeen = {}, firstFull = {};
  lines.forEach(function(ln, i){
    var m = ln.match(re);
    if(!m) return;
    if(!(m[1] in firstSeen)) firstSeen[m[1]] = i;
    if(!(m[1] in firstFull) && m[2].trim()) firstFull[m[1]] = i;
  });
  var keep = {};
  Object.keys(firstSeen).forEach(function(f){
    keep[(f in firstFull) ? firstFull[f] : firstSeen[f]] = 1;
  });
  return lines.filter(function(ln, i){
    if(!ln.match(re)) return true;
    return !!keep[i];
  }).join("\n");
}

/* 审计 #10: 合成要求每个字段值末尾标来源事实 seq。解析侧把标记摘出来,
 * 只保留事实包里真实存在的 seq (事实 seq/quote 已随账本持久化), 生成
 * 字段->事实映射; 标记本身从值里剥掉, 字段值语义不变。解析不到映射
 * 不阻断落卡, 只把覆盖率记进 _fieldFactCoverage 供审计。
 * 标记格式: 〔seq:12,15〕 / [seq:12] / (seq 12) 均可。 */
var FIELD_LINE_RE = /^\s*-\s*\*\*([a-z_]+)\*\*\s*[:：]\s*(.*)$/;
var FIELD_SEQ_RE = /[〔\[（(]\s*seq\s*[:：]?\s*([0-9]+(?:\s*[,，、]\s*[0-9]+)*)\s*[〕\]）)]\s*$/i;
function splitFieldSeq(md, facts){
  var valid = {};
  (facts || []).forEach(function(f){ valid[f.seq] = 1; });
  var map = {}, fields = 0, mapped = 0, invalidSeq = 0;
  var lines = String(md || "").split("\n").map(function(ln){
    var m = ln.match(FIELD_LINE_RE);
    if(!m) return ln;
    fields++;
    var val = m[2], seqs = null;
    var sm = val.match(FIELD_SEQ_RE);
    if(sm){
      seqs = sm[1].split(/[,，、]/).map(function(x){ return parseInt(x, 10); })
        .filter(function(n){ return !isNaN(n); });
      val = val.slice(0, sm.index).replace(/\s+$/, "");
    }
    if(seqs && seqs.length){
      var ok = seqs.filter(function(n){ return valid[n]; });
      invalidSeq += seqs.length - ok.length;
      if(ok.length && val.trim()){ map[m[1]] = ok; mapped++; }
    }
    return "- **" + m[1] + "**: " + val;
  });
  return {md: lines.join("\n"), map: map,
    coverage: {fields: fields, mapped: mapped, invalidSeq: invalidSeq}};
}

/* 门禁重合成后的并回 (2026-12-04 第三轮): 首稿因单个字段违规被整段
 * 重摇时, 次稿常把首稿里本已合规的字段一并丢掉 (实测 values 分隔符
 * 违规连坐 big_five/interest_claim 等 5 个已写字段)。并回口径: 只补
 * 次稿留空、首稿非空的字段; 并回结果必须整体再过 checkGates, 违规
 * 字段来自首稿的逐个摘除, 摘不净或违规落在次稿自身字段上则整体
 * 放弃并回——守卫强度与单稿一致, 不放行任何单稿过不了门的值。 */
function mergeStageFields(primary, secondary, quotesText){
  if(!secondary) return primary;
  var C = core();
  var merged = {}, fromSec = {};
  Object.keys(primary || {}).forEach(function(k){ merged[k] = primary[k]; });
  Object.keys(secondary || {}).forEach(function(k){
    if(!String(merged[k] == null ? "" : merged[k]).trim() &&
       String(secondary[k] == null ? "" : secondary[k]).trim()){
      merged[k] = secondary[k]; fromSec[k] = 1;
    }
  });
  if(!Object.keys(fromSec).length) return primary;
  C.stripFabricatedMeasures(merged, quotesText);
  var vio = C.checkGates(merged), guard = 0;
  while(vio && guard < 8){
    if(!fromSec[vio.field]) return primary;
    delete merged[vio.field]; guard++;
    vio = C.checkGates(merged);
  }
  return vio ? primary : merged;
}

async function synthesizeStage(ch, stage, facts, opts){
  var system = "你是小说人物档案合成器。下面给你一个角色在一个人生阶段内的全部原子事实包 (每条带逐字证据与来源块号), 请据此合成该阶段的人物档案。\n\n" +
    "## 输出格式 (只输出 Markdown 档案正文, 不要解释、不要代码围栏)\n## " + ch + "\n\n" + schemaText() + "\n\n" + SYNTH_RULES;
  /* 重蒸要求同样注入合成提示: 用户点名要重做的字段, 合成时须逐项修正。
   * 与抽取侧注入配套, 否则抽取照做、合成却按旧口径压回原样 (审计发现 #1)。 */
  if(opts && opts.guidance) system += "\n\n" + opts.guidance;
  var r = await llm().chat([
    {role: "system", content: system},
    {role: "user", content: factPackText(ch, stage, facts)}
  ], {maxTokens: 16000, signal: opts.signal, stage: "synth"});
  return r && r.content;
}

/* ── 主流程 ───────────────────────────────────────────────────── */
async function distillNovelLedger(chunks, characters, opts){
  opts = opts || {};
  var C = core();
  var onProgress = opts.onProgress || function(){};
  var checkpoint = opts.checkpoint || {};
  var shouldPause = opts.shouldPause || function(){ return false; };
  var shouldAbort = opts.shouldAbort || function(){ return false; };
  var aliasMap = opts.aliasMap || {};
  var aliasIndex = C.buildAliasIndex(aliasMap);
  /* 裸亲属词所有格守卫要的全量名单 (本名 + 别名键), 与 distill_core 同口径:
   * 「陈猴妈妈」里的妈妈属于陈猴, 不把裸词条目「妈妈」算作在场。 */
  var allNames = characters.concat(Object.keys(aliasMap));
  var rosterNames = characters.slice();
  Object.keys(aliasMap).forEach(function(a){
    var c = aliasMap[a];
    if(c && rosterNames.indexOf(c) < 0) rosterNames.push(c);
  });
  var total = chunks.length + characters.length;
  var done = 0, aborted = false;
  async function waitPause(){
    while(shouldPause() && !shouldAbort()){
      onProgress(done, total, "已暂停…");
      await new Promise(function(r){ setTimeout(r, 500); });
    }
  }

  var ledger = {};
  characters.forEach(function(ch){ ledger[ch] = []; });
  var audit = {rejected: [], conflicts: [], stats: {extracted: 0, booked: 0, judgeCalls: 0, judgeUnverified: 0, unverifiedExcluded: 0, conflicts: 0, restored: 0, skippedChunks: 0, salvagedChunks: 0, verified_after_ws_norm: 0, topupCalls: 0, topupBooked: 0}};

  /* 候选处理管线 (主抽取与补抽共用, 判定口径逐字一致): 组装校验 ->
   * 引文认领图 -> 按人批量裁判 -> bookFact 逐条入账 (四道守卫)。
   * seqState.n 是本块内已入账序号, 两 pass 共享以保证 seq 时序连续。
   * 返回本 pass 入账的事实数组。 */
  async function processCandidates(rawList, chunk, ci, seqState){
  var candidates = [];
  for(var fi = 0; fi < rawList.length; fi++){
    var raw = rawList[fi] || {};
    var charId = resolveChar(String(raw.char || "").trim(), characters, aliasMap, aliasIndex);
    if(!charId){
      audit.rejected.push({kind: "invalid_char", charId: String(raw.char || ""), type: String(raw.type || ""),
        statement: String(raw.statement || "").slice(0, 80), chunkId: chunk.id, reason: "角色不在本轮名单/别名表"});
      audit.stats.rejected_invalid_char = (audit.stats.rejected_invalid_char || 0) + 1;
      continue;
    }
    var fact0 = {
      charId: charId,
      type: String(raw.type || "").trim(),
      statement: String(raw.statement || "").trim(),
      quote: String(raw.quote || "").trim(),
      chunkId: chunk.id,
      stage: chunk.stage || "mid",
      seq: 0
    };
    if(!TYPE_IDS[fact0.type]){
      audit.rejected.push({kind: "invalid_type", charId: charId, type: fact0.type,
        statement: fact0.statement.slice(0, 80), chunkId: chunk.id, reason: "事实类型不在 v1 类型表"});
      audit.stats.rejected_invalid_type = (audit.stats.rejected_invalid_type || 0) + 1;
      continue;
    }
    if(!fact0.statement || !fact0.quote){
      audit.rejected.push({kind: "invalid_fact", charId: charId, type: fact0.type,
        statement: fact0.statement.slice(0, 80), chunkId: chunk.id, reason: "陈述或引文为空"});
      audit.stats.rejected_invalid_fact = (audit.stats.rejected_invalid_fact || 0) + 1;
      continue;
    }
    candidates.push(fact0);
  }
  /* 引文认领图 (T3 多头认领分诊用): 账本已有条目 + 本块全部候选 */
  var quoteClaims = {};
  function claimAdd(q, cn){
    var k = normQuoteKey(q);
    if(!k) return;
    var a = quoteClaims[k] || (quoteClaims[k] = []);
    if(a.indexOf(cn) < 0) a.push(cn);
  }
  Object.keys(ledger).forEach(function(cn){
    (ledger[cn] || []).forEach(function(f){ claimAdd(f.quote, cn); });
  });
  candidates.forEach(function(f){ claimAdd(f.quote, f.charId); });
  /* 批量裁判: 只对能过引文验真的候选分诊 (验真不过的不浪费裁判),
   * 按人一组一调; 裁决按事实对象回填 verdicts, bookFact 直接消费。
   * 整组失败不回填 -> bookFact 按 fail-open 记未核, 与逐条口径一致。 */
  var verdicts = new Map();
  var judgeBatched = false;
  if(typeof DISTILL_CROSSNAME !== "undefined" && DISTILL_CROSSNAME && DISTILL_CROSSNAME.judgeCharacter){
    judgeBatched = true;
    var suspectsByChar = {};
    candidates.forEach(function(f){
      if(String(chunk.text).indexOf(f.quote) < 0) return;
      var oth = triageFact(f, rosterNames, aliasIndex, quoteClaims);
      if(oth.length) (suspectsByChar[f.charId] || (suspectsByChar[f.charId] = [])).push({fact: f, others: oth});
    });
    var suspectChars = Object.keys(suspectsByChar);
    for(var sci = 0; sci < suspectChars.length; sci++){
      if(shouldAbort()){ aborted = true; break; }
      var sc = suspectChars[sci], slist = suspectsByChar[sc];
      audit.stats.judgeCalls = (audit.stats.judgeCalls || 0) + 1;
      try{
        var jfields = slist.map(function(s, i){
          return {field: "f" + i,
            value: String(s.fact.statement) + " 证据：「" + String(s.fact.quote) + "」",
            others: s.others};
        });
        var jverdicts = await DISTILL_CROSSNAME.judgeCharacter(sc, jfields, aliasIndex, {signal: opts.abortSignal, stage: "judge"});
        slist.forEach(function(s, i){
          var jv = jverdicts && jverdicts["f" + i];
          if(jv === "cross" || jv === "ok") verdicts.set(s.fact, jv);
        });
      }catch(e){
        if(e && e.fatalConfig) throw e;
        console.warn('[fusheng]', e && e.message || e);  /* 整组裁判失败: 不回填, bookFact fail-open 记未核 */
      }
    }
  }
  var bookedHere = [];
  for(var bi = 0; bi < candidates.length; bi++){
    if(shouldAbort()){ aborted = true; break; }
    var fact = candidates[bi];
    fact.seq = ci * 10000 + seqState.n;
    var okBook = await bookFact(fact, {
      characters: characters, aliasMap: aliasMap, aliasIndex: aliasIndex,
      rosterNames: rosterNames, ledger: ledger, audit: audit,
      chunkText: chunk.text, signal: opts.abortSignal,
      quoteClaims: quoteClaims, verdicts: verdicts, judgeBatched: judgeBatched
    });
    if(okBook){ bookedHere.push(fact); seqState.n++; }
  }
    return bookedHere;
  }

  /* 阶段一: 逐块抽取 + 入账。
   * 2026-12-15 微并发: 处理第 i 块时提前发起第 i+1 块的抽取 (digest 取发起
   * 当时的 ledger, 比串行版滞后一块 → 去重提示略损, 换取把 2–5 分钟的抽取
   * RTT 叠起来, 串行轮次近似减半)。入账(bookFact/验真/裁判)仍按块序逐条做。 */
  function extractChunkJob(chunk, present, digest){
    return (async function(){
      var raw = null, err = null;
      for(var attempt = 0; attempt < 2 && raw === null; attempt++){
        try{
          raw = await extractFacts(chunk, present, digest, aliasIndex, opts);
          if(raw === null) err = new Error("抽取输出解析失败");
        }catch(e){
          err = e; raw = null;
          /* 模型配置错误不逐块重试/跳过: 立刻交给主循环中止整轮 */
          if(e && e.fatalConfig) return {raw: null, err: e, fatal: true};
        }
      }
      return {raw: raw, err: err};
    })();
  }
  /* 预取队列: 最多 EXTRACT_PREFETCH 个在飞 (2026-12-15: 2→3)。 */
  var EXTRACT_PREFETCH = 3;
  var jobs = {};
  function prefetchFrom(start){
    var nx = start;
    while(Object.keys(jobs).length < EXTRACT_PREFETCH && nx < chunks.length){
      if(jobs[nx] || checkpoint["ledger|" + chunks[nx].id]){ nx++; continue; }
      var nchunk = chunks[nx];
      var npresent = characters.filter(function(ch){ return countMentions(nchunk.text, ch, aliasIndex, allNames) > 0; });
      if(!npresent.length){ nx++; continue; }
      jobs[nx] = {ci: nx, p: extractChunkJob(nchunk, npresent, buildDigest(ledger, npresent))};
      nx++;
    }
  }
  for(var ci = 0; ci < chunks.length; ci++){
    if(aborted) break;
    await waitPause();
    if(shouldAbort()){ aborted = true; break; }
    var chunk = chunks[ci];
    var key = "ledger|" + chunk.id;
    var saved = checkpoint[key];
    if(saved && Array.isArray(saved.facts)){
      saved.facts.forEach(function(f){ if(ledger[f.charId]) ledger[f.charId].push(f); });
      audit.stats.restored += saved.facts.length;
      done++; onProgress(done, total, "账本恢复 " + chunk.id + " (" + saved.facts.length + " 条)");
      continue;
    }
    var present = characters.filter(function(ch){ return countMentions(chunk.text, ch, aliasIndex, allNames) > 0; });
    if(!present.length){
      checkpoint[key] = {facts: []};
      if(opts.onCheckpoint) opts.onCheckpoint(checkpoint);
      done++; onProgress(done, total, "账本跳过 " + chunk.id + " (无在场角色)");
      continue;
    }
    onProgress(done, total, "账本抽取 " + chunk.id + " (" + present.join("/") + ")");
    var job = jobs[ci];
    delete jobs[ci];
    if(!job) job = {ci: ci, p: extractChunkJob(chunk, present, buildDigest(ledger, present))};
    /* 预取后续块 (跳过已落盘的块); 必须在 await 本块之前发起才会真正并发 */
    prefetchFrom(ci + 1);
    var got = await job.p;
    var rawFacts = got.raw, extractErr = got.err;
    if(got.fatal) throw extractErr;
    if(rawFacts === null){
      /* 解析/调用两次都失败: 记账本日志跳过该块, 不阻塞全书 */
      audit.stats.skippedChunks++;
      audit.rejected.push({kind: "extract_failed", charId: "", type: "", statement: "",
        chunkId: chunk.id, reason: String((extractErr && extractErr.message) || extractErr || "解析失败")});
      /* 不落 checkpoint: 与旧链口径一致, 失败块留给续跑重试, 不永久跳过 */
      onProgress(done + 1, total, "账本跳过 " + chunk.id + " (抽取失败: " +
        String((extractErr && extractErr.message) || extractErr || "解析失败").slice(0, 48) + ", 续蒸会重试)");
      done++; continue;
    }
    var chunkSummary = rawFacts._summary || null;
    var chunkEntities = rawFacts._entities || null;
    if(rawFacts.salvaged) audit.stats.salvagedChunks++;
    audit.stats.extracted += rawFacts.length;
    var seqState = {n: 0};
    var bookedHere = await processCandidates(rawFacts, chunk, ci, seqState);
    /* 补抽 (2026-12-05 第四轮, 用户批准): 主 pass 后, 在场却 0 入账且
     * 本块提及 >= TOPUP_MIN_MENTIONS 的角色, 产出多半被主角垄断, 单独
     * 再抽一轮 (present 只含该角色); 结果走同一条 processCandidates
     * 管线与全部守卫, 并入同一块 checkpoint。补抽不递归、每块每人至多
     * 一次; 两次尝试都失败则记账跳过, 不影响本块其余结果与落盘。 */
    for(var ti = 0; ti < present.length && !aborted; ti++){
      if(shouldAbort()){ aborted = true; break; }
      var tch = present[ti];
      var tchBooked = 0;
      bookedHere.forEach(function(f){ if(f.charId === tch) tchBooked++; });
      if(tchBooked > 0) continue;
      if(countMentions(chunk.text, tch, aliasIndex, allNames) < TOPUP_MIN_MENTIONS) continue;
      var topRaw = null;
      for(var tAttempt = 0; tAttempt < 2 && topRaw === null; tAttempt++){
        audit.stats.topupCalls = (audit.stats.topupCalls || 0) + 1;
        try{
          topRaw = await extractFacts(chunk, [tch], buildDigest(ledger, [tch]), aliasIndex, opts);
        }catch(e){
          if(e && e.fatalConfig) throw e;
          topRaw = null;
        }
      }
      if(topRaw === null) continue;
      audit.stats.extracted += topRaw.length;
      var topBooked = await processCandidates(topRaw, chunk, ci, seqState);
      audit.stats.topupBooked = (audit.stats.topupBooked || 0) + topBooked.length;
      bookedHere = bookedHere.concat(topBooked);
    }
    /* 中止半途的块不落 checkpoint (账本只存活在 checkpoint 里, 半块落盘
     * 会让续跑把该块当已完成, 丢掉未处理的那半块事实) */
    if(!aborted){
      checkpoint[key] = {facts: bookedHere};
      /* 抽取同一次调用已顺带产出块梗概 → 存进 sum_ 缓存, summarizeChunks 直接复用 */
      var nsm = normLedgerSummary(chunkSummary, chunk);
      if(nsm) checkpoint["sum_" + chunk.id] = {summary: nsm};
      /* 抽取顺带产出的地点/物品实体 → checkpoint["wb_ent_"+id], 世界书阶段直接复用 */
      if(chunkEntities) checkpoint["wb_ent_" + chunk.id] = {
        locations: Array.isArray(chunkEntities.locations) ? chunkEntities.locations : [],
        items: Array.isArray(chunkEntities.items) ? chunkEntities.items : []
      };
      if(opts.onCheckpoint) opts.onCheckpoint(checkpoint);
    }
    done++;
  }

  /* 阶段二: 按人按阶段合成 (组装口径与 distillNovelFull.buildFinalFor 对齐) */
  var final = {};
  for(var hi = 0; hi < characters.length; hi++){
    var ch = characters[hi];
    var allFacts = (ledger[ch] || []).slice().sort(function(a, b){ return a.seq - b.seq; });
    if(!allFacts.length){ done++; continue; }
    /* 审计 #9: 裁判失败/未判的事实只标了 unverified 仍会参与合成, 等于
     * fail-open 把未核归属直接写进档案。保守处置: 合成只喂已核事实,
     * 未核事实仍留在账本 (ledgerFacts/审计/待核可见), 只是不参与合成;
     * 全部事实都未核时跳过该人合成并在审计计数。裁判通过路径不变。 */
    var facts = allFacts.filter(function(f){ return !f.unverified; });
    var excludedUnverified = allFacts.length - facts.length;
    if(excludedUnverified){
      audit.stats.unverifiedExcluded = (audit.stats.unverifiedExcluded || 0) + excludedUnverified;
    }
    if(!facts.length){
      done++;
      onProgress(done, total, "账本跳过合成 " + ch + " (" + excludedUnverified + " 条事实均未核, 不入档)");
      continue;
    }
    if(!aborted){
      await waitPause();
      if(shouldAbort()) aborted = true;
    }
    /* 合成断点 (2026-12-07 用户实报修复): 阶段一 (抽取) 有 checkpoint、
     * 阶段二 (合成) 原先没有 —— 续蒸时每人最多 3 个阶段的合成调用全额
     * 重跑, 观感与花费都像从头再来。合成结果按「事实指纹」落 checkpoint:
     * 指纹取该角色事实的 seq+陈述哈希; 事实没变就整段复用 (仍触发
     * onCharacterDone 照常落卡), 事实变了 (新块补进/失败块重试成功)
     * 只重合成这一个人。 */
    var factsSig = facts.length + ":" + (function(){
      var h = 5381;
      var joined = facts.map(function(f){ return (f.seq || 0) + "|" + (f.statement || ""); }).join("\n");
      for(var fi = 0; fi < joined.length; fi++){ h = ((h << 5) + h + joined.charCodeAt(fi)) | 0; }
      return (h >>> 0).toString(36);
    })();
    var synthKey = "synth|" + ch;
    var cachedSynth = checkpoint[synthKey];
    if(!aborted && cachedSynth && cachedSynth.sig === factsSig && cachedSynth.fields){
      var restoredEntry = {fields: cachedSynth.fields, chunks: cachedSynth.chunks || 0,
        details: cachedSynth.details || [], conflicts: cachedSynth.conflicts || [],
        gateFailures: cachedSynth.gateFailures || []};
      try{ Object.defineProperty(restoredEntry, "ledgerFacts", {value: allFacts, enumerable: false}); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
      try{ Object.defineProperty(restoredEntry, "unverifiedExcluded", {value: excludedUnverified, enumerable: false}); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
      if(cachedSynth.fieldFacts){
        try{ Object.defineProperty(restoredEntry, "_fieldFacts", {value: cachedSynth.fieldFacts, enumerable: false}); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
      }
      if(cachedSynth.factCoverage){
        try{ Object.defineProperty(restoredEntry, "_fieldFactCoverage", {value: cachedSynth.factCoverage, enumerable: false}); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
      }
      final[ch] = restoredEntry;
      if(opts.onCharacterDone){
        try{ opts.onCharacterDone(ch, restoredEntry); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
      }
      done++;
      onProgress(done, total, "账本恢复合成 " + ch + " (断点命中, 零调用)");
      continue;
    }
    var stageFields = {early: {}, mid: {}, late: {}};
    var stageMaps = {early: {}, mid: {}, late: {}};
    var gateFailures = [], details = [];
    var factCoverage = {fields: 0, mapped: 0, invalidSeq: 0};
    var stages = ["early", "mid", "late"];
    /* 三个阶段互不依赖 (各读自己的 stFacts), 原先串行 = 3 次 synth 排队;
     * 改并发 (Promise.all)。结果按 stages 顺序回填, 合并优先级 (late>mid>early)
     * 与原串行逻辑完全一致; gateFailures/details 的收集也保持一致 (含阶段失败). */
    async function runStage(st, stFacts){
      var quotesText = stFacts.map(function(f){ return f.quote; }).join("\n");
      var myGF = [];
      var fields = null, firstParsed = null, firstMap = null, firstInvalid = 0;
      var fieldMap = null, fieldInvalid = 0;
      for(var sAttempt = 0; sAttempt < 2 && !fields; sAttempt++){
        try{
          var md = await synthesizeStage(ch, st, stFacts, opts);
          /* 审计 #10: 先把字段末尾的 seq 标记摘出来并校验, 再交给解析器;
           * 标记不进字段值, 映射单独随条目持久化。 */
          var sf = splitFieldSeq(dedupeFieldLines(md), stFacts);
          var parsed = C.parseFullProfile(sf.md, ch, {characters: rosterNames, aliasIndex: aliasIndex, out: {}});
          C.stripFabricatedMeasures(parsed, quotesText);
          C.stripModelCounts(parsed);
          var vio = C.checkGates(parsed);
          if(vio && sAttempt === 0){
            firstParsed = parsed; firstMap = sf.map; firstInvalid = sf.coverage.invalidSeq;
            continue; /* 门禁违规: 整段重合成一次, 首稿留作并回料 */
          }
          if(vio){
            /* 再犯: 逐个剥违规字段并记 gateFailures, 不整段丢弃 (与旧链的
             * 差别: 合成料是事实包, 剥字段不丢块证据, 只丢违规结论) */
            var guard = 0;
            while(vio && guard < 8){
              myGF.push({chunk: "ledger:" + st, kind: vio.kind, field: vio.field});
              delete parsed[vio.field];
              vio = C.checkGates(parsed); guard++;
            }
          }
          fields = parsed; fieldMap = sf.map; fieldInvalid = sf.coverage.invalidSeq;
        }catch(e){
          if(e && e.fatalConfig) throw e;
          if(sAttempt === 1) myGF.push({chunk: "ledger:" + st, kind: "synth_failed", field: "", reason: String((e && e.message) || e)});
        }
      }
      if(!fields && firstParsed){
        /* 次稿抛错: 回落首稿剥违规字段, 不整段丢弃 (同上口径) */
        var vio2 = C.checkGates(firstParsed), guard2 = 0;
        while(vio2 && guard2 < 8){
          myGF.push({chunk: "ledger:" + st, kind: vio2.kind, field: vio2.field});
          delete firstParsed[vio2.field];
          vio2 = C.checkGates(firstParsed); guard2++;
        }
        fields = firstParsed; fieldMap = firstMap; fieldInvalid = firstInvalid;
        firstParsed = null; firstMap = null;
      }
      if(fields && firstParsed){
        /* 重合成连坐丢失的合规字段从首稿并回 (并回结果整体再过门禁) */
        var beforeMerge = {};
        Object.keys(fields).forEach(function(k){ beforeMerge[k] = fields[k]; });
        fields = mergeStageFields(fields, firstParsed, quotesText);
        /* 从首稿并回的字段补上首稿的 seq 映射 (次稿本来就没有它) */
        Object.keys(fields).forEach(function(k){
          if((!beforeMerge[k] || !String(beforeMerge[k]).trim()) &&
             String(fields[k] || "").trim() && firstMap && firstMap[k])
            fieldMap[k] = firstMap[k];
        });
      }
      return {st: st, fields: fields, fieldMap: fieldMap, fieldInvalid: fieldInvalid, gateFailures: myGF};
    }
    var stageResults = await Promise.all(stages.map(function(st){
      var stFacts = facts.filter(function(f){ return (f.stage || "mid") === st; });
      if(!stFacts.length) return Promise.resolve(null);
      return runStage(st, stFacts).catch(function(e){
        if(e && e.fatalConfig) throw e;
        return {st: st, fields: null, fieldMap: null, fieldInvalid: 0,
          gateFailures: [{chunk: "ledger:" + st, kind: "synth_failed", field: "", reason: String((e && e.message) || e)}]};
      });
    }));
    stageResults.forEach(function(r){
      if(!r) return;
      (r.gateFailures || []).forEach(function(g){ gateFailures.push(g); });
      if(r.fields){
        stageFields[r.st] = r.fields;
        stageMaps[r.st] = r.fieldMap || {};
        factCoverage.fields += Object.keys(r.fields).length;
        factCoverage.mapped += Object.keys(r.fieldMap || {}).length;
        factCoverage.invalidSeq += r.fieldInvalid || 0;
        details.push({fields: r.fields, chunkId: "ledger:" + r.st, md: "", stage: r.st});
      }
    });
    var merged = {};
    stages.forEach(function(st2){ merged[st2] = stageFields[st2]; });
    /* 字段 -> 事实 seq 映射: 取值来源阶段 (late>mid>early) 与该阶段的映射
     * 对齐, 保证映射描述的就是最终落卡的那个值。 */
    var fieldFacts = {};
    C.PROFILE_FIELDS.concat(["brief_intro", "appearance", "relationships_summary", "key_events", "arc_summary"]).forEach(function(k){
      var src = merged.late[k] ? "late" : merged.mid[k] ? "mid" : merged.early[k] ? "early" : "";
      merged[k] = src ? merged[src][k] : "";
      if(src && stageMaps[src] && stageMaps[src][k]) fieldFacts[k] = stageMaps[src][k];
    });
    /* 计数字段以全书原文统计为准 (与旧链同口径, 模型自报已剥离) */
    var counts = C.computeProfileCounts(chunks, ch, aliasMap);
    COUNT_FIELDS.forEach(function(k){ merged[k] = String(counts[k]); });
    /* evidence_source 组装时由事实块号确定性填充 (合成留空时) */
    if(!merged.evidence_source){
      var seen = [];
      allFacts.forEach(function(f){ if(seen.indexOf(f.chunkId) < 0) seen.push(f.chunkId); });
      merged.evidence_source = seen.slice(0, 12).join("；");
    }
    /* 映射只保留最终有值的字段, 并算覆盖率 (审计 #10: 解析不到映射
     * 不阻断落卡, 只记覆盖率)。 */
    Object.keys(fieldFacts).forEach(function(k){
      if(!String(merged[k] == null ? "" : merged[k]).trim()) delete fieldFacts[k];
    });
    var covFields = 0;
    C.PROFILE_FIELDS.concat(["brief_intro", "appearance", "relationships_summary", "key_events", "arc_summary"]).forEach(function(k){
      if(String(merged[k] == null ? "" : merged[k]).trim()) covFields++;
    });
    factCoverage.fields = covFields;
    factCoverage.mapped = Object.keys(fieldFacts).length;
    factCoverage.ratio = covFields ? Math.round(factCoverage.mapped / covFields * 1000) / 1000 : 0;
    var chunkSet = {};
    allFacts.forEach(function(f){ chunkSet[f.chunkId] = 1; });
    var entry = {fields: merged, chunks: Object.keys(chunkSet).length, details: details,
      conflicts: audit.conflicts.filter(function(c){ return c.charId === ch; }), gateFailures: gateFailures};
    try{ Object.defineProperty(entry, "ledgerFacts", {value: allFacts, enumerable: false}); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
    try{ Object.defineProperty(entry, "unverifiedExcluded", {value: excludedUnverified, enumerable: false}); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
    try{ Object.defineProperty(entry, "_fieldFacts", {value: fieldFacts, enumerable: false}); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
    try{ Object.defineProperty(entry, "_fieldFactCoverage", {value: factCoverage, enumerable: false}); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
    final[ch] = entry;
    /* 合成结果落断点 (赶在 onCharacterDone 之前: UI 在回调里强制存盘,
     * 这一笔正好搭车持久化); seq 映射与覆盖率一并落断点, 续蒸不丢。 */
    checkpoint[synthKey] = {sig: factsSig, fields: merged, chunks: entry.chunks,
      details: details, conflicts: entry.conflicts, gateFailures: gateFailures,
      fieldFacts: fieldFacts, factCoverage: factCoverage};
    if(opts.onCheckpoint) opts.onCheckpoint(checkpoint);
    if(opts.onCharacterDone){
      try{ opts.onCharacterDone(ch, entry); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
    }
    done++;
    onProgress(done, total, "账本合成 " + ch + " (" + facts.length + " 条事实" +
      (excludedUnverified ? ", 排除未核 " + excludedUnverified + " 条" : "") + ")");
  }

  /* 终审: 合成字段照常过串名复核 (与旧链同一条审计流); 中止态不复核;
   * _skipCrossnameReview (分级蒸馏的 full 组) 时跳过, 由合并方对全员
   * 统一复核一次, 与全套链在分级下的口径一致 */
  var crossnameStripped = [], crossnameUnverified = [];
  if(!aborted && !opts._skipCrossnameReview && typeof DISTILL_CROSSNAME !== "undefined" && DISTILL_CROSSNAME && DISTILL_CROSSNAME.reviewProfiles){
    try{
      var cnRes = await DISTILL_CROSSNAME.reviewProfiles(final, {
        characters: characters, rosterNames: rosterNames, aliasIndex: aliasIndex,
        signal: opts.abortSignal,
        onProgress: function(d, t, msg){ onProgress(done, total, msg); }
      });
      crossnameStripped = cnRes.stripped || [];
      crossnameUnverified = cnRes.unverified || [];
    }catch(e){ console.warn('[fusheng]', e && e.message || e);  /* 复核失败不阻塞: 字段原样保留 */ }
  }
  try{ Object.defineProperty(final, "crossnameStripped", {value: crossnameStripped, enumerable: false}); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  try{ Object.defineProperty(final, "crossnameUnverified", {value: crossnameUnverified, enumerable: false}); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  try{ Object.defineProperty(final, "ledgerAudit", {value: audit, enumerable: false}); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  return final;
}

return {
  distillNovelLedger: distillNovelLedger,
  FACT_TYPES: FACT_TYPES,
  /* 供单测/A-B harness 直接验守卫 */
  _bookFact: bookFact,
  _parseFactArray: parseFactArray,
  _parseFactArrayDiag: parseFactArrayDiag,
  _salvageFactArray: salvageFactArray,
  _normStmt: normStmt,
  _isDuplicate: isDuplicate,
  _isNegationPair: isNegationPair,
  _triageFact: triageFact,
  _resolveChar: resolveChar,
  _dedupeFieldLines: dedupeFieldLines,
  _splitFieldSeq: splitFieldSeq,
  _mergeStageFields: mergeStageFields,
  _normQuoteKey: normQuoteKey,
  _countMentions: countMentions,
  _extractMaxTokens: extractMaxTokens,
  EXTRACT_BASE_TOKENS: EXTRACT_BASE_TOKENS,
  EXTRACT_MAX_TOKENS: EXTRACT_MAX_TOKENS,
  TOPUP_MIN_MENTIONS: TOPUP_MIN_MENTIONS
};
})();
