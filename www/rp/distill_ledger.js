/* 事实账本蒸馏内核 (试点, 2026-12-03; 设计稿: 事实账本蒸馏内核设计-20261203)。
 * 取原子事实包架构的精华, 只换精蒸链的累积结构:
 * - 累积最小单位 = 原子事实条目 {charId, type, statement, quote, chunkId, seq},
 *   无逐字证据不入账; 入账守卫全是确定性代码 (引文验真/归因分诊送裁判/
 *   去重/同时序矛盾标记), 模型只负责逐块抽取与最后合成, 永不改写已入账历史。
 * - 逐块抽取一次调用抽本块全部在场角色 (成本 = 块数 + 人数, 不是乘积);
 *   喂给抽取的上下文 = 本块正文 + 已入账事实索引摘要 (仅去重提示, 不作真相续写)。
 * - 画像是合成视图: 全块入账后按人按阶段 (early/mid/late) 从事实包合成
 *   95 字段, 组装口径与 distillNovelFull 的 buildFinalFor 对齐, 产物结构一致,
 *   以便 A/B 与后续转正替换。粗蒸 (batch) 不走本内核。
 * 接线: distill_core.js 的 distillNovel 在 opts.kernel==="ledger" 时转调
 * distillNovelLedger; 本模块不在场时路由自动回落现行路径。 */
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
  {id: "emotion",    label: "情感应激", fields: ["emotion_model", "fear_triggers", "stress_response", "anger_style", "joy_style", "grievance_style", "inner_conflict"]},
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
  "## 输出格式 (严格 JSON 数组, 不要代码块, 不要解释)",
  "[{\"char\": \"角色本名\", \"type\": \"事实类型id\", \"statement\": \"一句话事实陈述\", \"quote\": \"逐字证据引文\"}]",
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
  "7. 本块没有某角色的事实就不要给该角色输出条目; 整块无事实输出 []。"
].join("\n");

function parseFactArray(content){
  var s = String(content || "").replace(/```json/gi, "```").replace(/```/g, "").trim();
  var a = s.indexOf("["), b = s.lastIndexOf("]");
  if(a >= 0 && b > a){
    var arr = null;
    try{ arr = JSON.parse(s.slice(a, b + 1)); }catch(e){ arr = null; }
    if(Array.isArray(arr)) return arr;
  }
  if(a < 0) return null;
  /* 整段解析失败 (多为输出被 token 上限截断在半途): 降级抢救已完整
   * 闭合的元素, 部分事实照常入账, 不再整块跳过。抢救只修信封,
   * 元素内容一字不改, 入账仍过 bookFact 的引文验真等全部守卫。 */
  var salvaged = salvageFactArray(s, a);
  if(salvaged){
    try{ salvaged.salvaged = true; }catch(e){}
    return salvaged;
  }
  return null;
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

async function extractFacts(chunk, present, digest, aliasIndex, opts){
  var cap = (typeof DISTILL_CHUNK !== "undefined" && DISTILL_CHUNK.MAX_CHARS) || 6000;
  var payload = {
    chunk_id: chunk.id,
    chunk_title: chunk.title || "",
    characters: present.map(function(ch){
      return {name: ch, aliases: (aliasIndex && aliasIndex[ch]) || []};
    }),
    booked_index: digest,
    excerpt: String(chunk.text || "").slice(0, cap)
  };
  var r = await llm().chat([
    {role: "system", content: EXTRACT_SYSTEM},
    {role: "user", content: JSON.stringify(payload, null, 1)}
  ], {maxTokens: 4000, signal: opts.signal});
  return parseFactArray(r && r.content);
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

/* 归因分诊 (确定性, 与 distill_crossname 分诊同口径): 陈述+引文里本人
 * (本名/别名) 一次都没出现、他人名却出现 = 主语明显存疑, 送裁判。
 * 返回命中的他人本名数组 (空数组 = 不需要送裁)。 */
function triageFact(fact, rosterNames, aliasIndex){
  var hay = String(fact.statement) + " " + String(fact.quote);
  if(containsAny(hay, termsOf(fact.charId, aliasIndex))) return [];
  var hits = [];
  (rosterNames || []).forEach(function(n){
    if(n && n !== fact.charId && containsAny(hay, termsOf(n, aliasIndex))) hits.push(n);
  });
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
  /* 守卫 1: 引文逐字命中本块原文 (子串校验, 与服务端 A1 引文定位同口径) */
  var chunkText = ctx.chunkText || "";
  if(chunkText.indexOf(fact.quote) < 0) return reject("noevidence", "引文未逐字命中原文");
  /* 守卫 2: 归因分诊 -> 裁判 (复用 distill_crossname 的 judgeCharacter 口径) */
  var others = triageFact(fact, ctx.rosterNames, ctx.aliasIndex);
  if(others.length){
    var judged = false;
    if(typeof DISTILL_CROSSNAME !== "undefined" && DISTILL_CROSSNAME && DISTILL_CROSSNAME.judgeCharacter){
      audit.stats.judgeCalls = (audit.stats.judgeCalls || 0) + 1;
      try{
        var verdicts = await DISTILL_CROSSNAME.judgeCharacter(fact.charId, [{
          field: "fact",
          value: String(fact.statement) + " 证据：「" + String(fact.quote) + "」",
          others: others
        }], ctx.aliasIndex, {signal: ctx.signal});
        var v = verdicts && verdicts.fact;
        if(v === "cross") return reject("crossname", "裁判判定主语是他人: " + others.join("/"));
        if(v === "ok") judged = true;
      }catch(e){ /* 裁判失败: fail-open 入账并标记未核, 与 crossname 口径一致 */ }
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
function schemaText(){
  var groups = core().FIELD_GROUPS;
  if(!groups) return "";
  return groups.map(function(g){
    return "### " + g.name + "\n" + g.fields.map(function(f){ return "- **" + f + "**: "; }).join("\n");
  }).join("\n");
}
var SYNTH_RULES = [
  "## 规则",
  "1. 只能使用事实包里的事实, 不许调用你对原作的记忆补料; 事实包没有依据的字段直接留空 (冒号后不写任何字), 禁止脑补、禁止占位词。",
  "2. 事实按 seq 时序排列: 同一主题前后变化是演进, 按时序写出变化 (如 arc_start/arc_mid/arc_end 与本阶段的时间位置对应)。",
  "3. 带矛盾标记的事实是同块同主题的互斥陈述: 二选一取舍 (优先引文更直接的一条), 并把取舍情况一句话记入 contradiction_note。",
  "4. typical_lines 只能用事实包引文里的原句; values 用 `名=0-10整数` 格式, 无据留空; 计数字段 (description_count 等) 一律留空, 管线自动统计。",
  "5. 每条结论尽量在值末尾标注来源 [chunk_id] (用事实包里真实的块号)。",
  "6. 单个字段值不超过 80 个汉字, 列表最多 6 项; 总长不超过 5500 汉字。"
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

async function synthesizeStage(ch, stage, facts, opts){
  var system = "你是小说人物档案合成器。下面给你一个角色在一个人生阶段内的全部原子事实包 (每条带逐字证据与来源块号), 请据此合成该阶段的人物档案。\n\n" +
    "## 输出格式 (只输出 Markdown 档案正文, 不要解释、不要代码围栏)\n## " + ch + "\n\n" + schemaText() + "\n\n" + SYNTH_RULES;
  var r = await llm().chat([
    {role: "system", content: system},
    {role: "user", content: factPackText(ch, stage, facts)}
  ], {maxTokens: 16000, signal: opts.signal});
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
  var audit = {rejected: [], conflicts: [], stats: {extracted: 0, booked: 0, judgeCalls: 0, judgeUnverified: 0, conflicts: 0, restored: 0, skippedChunks: 0, salvagedChunks: 0}};

  /* 阶段一: 逐块抽取 + 入账 (串行, 账本按时序生长, 索引摘要依赖已入账内容) */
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
    var present = characters.filter(function(ch){ return C.appearsIn(chunk.text, ch, aliasIndex); });
    if(!present.length){
      checkpoint[key] = {facts: []};
      if(opts.onCheckpoint) opts.onCheckpoint(checkpoint);
      done++; onProgress(done, total, "账本跳过 " + chunk.id + " (无在场角色)");
      continue;
    }
    onProgress(done, total, "账本抽取 " + chunk.id + " (" + present.join("/") + ")");
    var rawFacts = null, extractErr = null;
    for(var attempt = 0; attempt < 2 && rawFacts === null; attempt++){
      try{
        rawFacts = await extractFacts(chunk, present, buildDigest(ledger, present), aliasIndex, opts);
        if(rawFacts === null) extractErr = new Error("抽取输出解析失败");
      }catch(e){ extractErr = e; rawFacts = null; }
    }
    if(rawFacts === null){
      /* 解析/调用两次都失败: 记账本日志跳过该块, 不阻塞全书 */
      audit.stats.skippedChunks++;
      audit.rejected.push({kind: "extract_failed", charId: "", type: "", statement: "",
        chunkId: chunk.id, reason: String((extractErr && extractErr.message) || extractErr || "解析失败")});
      /* 不落 checkpoint: 与旧链口径一致, 失败块留给续跑重试, 不永久跳过 */
      done++; continue;
    }
    if(rawFacts.salvaged) audit.stats.salvagedChunks++;
    audit.stats.extracted += rawFacts.length;
    var bookedHere = [];
    var inChunkSeq = 0;
    for(var fi = 0; fi < rawFacts.length; fi++){
      if(shouldAbort()){ aborted = true; break; }
      var raw = rawFacts[fi] || {};
      var charId = resolveChar(String(raw.char || "").trim(), characters, aliasMap, aliasIndex);
      if(!charId){
        audit.rejected.push({kind: "invalid_char", charId: String(raw.char || ""), type: String(raw.type || ""),
          statement: String(raw.statement || "").slice(0, 80), chunkId: chunk.id, reason: "角色不在本轮名单/别名表"});
        audit.stats.rejected_invalid_char = (audit.stats.rejected_invalid_char || 0) + 1;
        continue;
      }
      var fact = {
        charId: charId,
        type: String(raw.type || "").trim(),
        statement: String(raw.statement || "").trim(),
        quote: String(raw.quote || "").trim(),
        chunkId: chunk.id,
        stage: chunk.stage || "mid",
        seq: ci * 10000 + inChunkSeq
      };
      if(!TYPE_IDS[fact.type]){
        audit.rejected.push({kind: "invalid_type", charId: charId, type: fact.type,
          statement: fact.statement.slice(0, 80), chunkId: chunk.id, reason: "事实类型不在 v1 类型表"});
        audit.stats.rejected_invalid_type = (audit.stats.rejected_invalid_type || 0) + 1;
        continue;
      }
      if(!fact.statement || !fact.quote){
        audit.rejected.push({kind: "invalid_fact", charId: charId, type: fact.type,
          statement: fact.statement.slice(0, 80), chunkId: chunk.id, reason: "陈述或引文为空"});
        audit.stats.rejected_invalid_fact = (audit.stats.rejected_invalid_fact || 0) + 1;
        continue;
      }
      var okBook = await bookFact(fact, {
        characters: characters, aliasMap: aliasMap, aliasIndex: aliasIndex,
        rosterNames: rosterNames, ledger: ledger, audit: audit,
        chunkText: chunk.text, signal: opts.abortSignal
      });
      if(okBook){ bookedHere.push(fact); inChunkSeq++; }
    }
    /* 中止半途的块不落 checkpoint (账本只存活在 checkpoint 里, 半块落盘
     * 会让续跑把该块当已完成, 丢掉未处理的那半块事实) */
    if(!aborted){
      checkpoint[key] = {facts: bookedHere};
      if(opts.onCheckpoint) opts.onCheckpoint(checkpoint);
    }
    done++;
  }

  /* 阶段二: 按人按阶段合成 (组装口径与 distillNovelFull.buildFinalFor 对齐) */
  var final = {};
  for(var hi = 0; hi < characters.length; hi++){
    var ch = characters[hi];
    var facts = (ledger[ch] || []).slice().sort(function(a, b){ return a.seq - b.seq; });
    if(!facts.length){ done++; continue; }
    if(!aborted){
      await waitPause();
      if(shouldAbort()) aborted = true;
    }
    var stageFields = {early: {}, mid: {}, late: {}};
    var gateFailures = [], details = [];
    var stages = ["early", "mid", "late"];
    for(var si = 0; si < stages.length; si++){
      var st = stages[si];
      var stFacts = facts.filter(function(f){ return (f.stage || "mid") === st; });
      if(!stFacts.length) continue;
      var quotesText = stFacts.map(function(f){ return f.quote; }).join("\n");
      var fields = null;
      for(var sAttempt = 0; sAttempt < 2 && !fields; sAttempt++){
        try{
          var md = await synthesizeStage(ch, st, stFacts, opts);
          var parsed = C.parseFullProfile(md, ch, {characters: rosterNames, aliasIndex: aliasIndex, out: {}});
          C.stripFabricatedMeasures(parsed, quotesText);
          C.stripModelCounts(parsed);
          var vio = C.checkGates(parsed);
          if(vio && sAttempt === 0) continue; /* 门禁违规: 整段重合成一次 */
          if(vio){
            /* 再犯: 逐个剥违规字段并记 gateFailures, 不整段丢弃 (与旧链的
             * 差别: 合成料是事实包, 剥字段不丢块证据, 只丢违规结论) */
            var guard = 0;
            while(vio && guard < 8){
              gateFailures.push({chunk: "ledger:" + st, kind: vio.kind, field: vio.field});
              delete parsed[vio.field];
              vio = C.checkGates(parsed); guard++;
            }
          }
          fields = parsed;
        }catch(e){
          if(sAttempt === 1) gateFailures.push({chunk: "ledger:" + st, kind: "synth_failed", field: "", reason: String((e && e.message) || e)});
        }
      }
      if(fields){
        stageFields[st] = fields;
        details.push({fields: fields, chunkId: "ledger:" + st, md: "", stage: st});
      }
    }
    var merged = {};
    stages.forEach(function(st2){ merged[st2] = stageFields[st2]; });
    C.PROFILE_FIELDS.concat(["brief_intro", "appearance", "relationships_summary", "key_events", "arc_summary"]).forEach(function(k){
      merged[k] = merged.late[k] || merged.mid[k] || merged.early[k] || "";
    });
    /* 计数字段以全书原文统计为准 (与旧链同口径, 模型自报已剥离) */
    var counts = C.computeProfileCounts(chunks, ch, aliasMap);
    COUNT_FIELDS.forEach(function(k){ merged[k] = String(counts[k]); });
    /* evidence_source 组装时由事实块号确定性填充 (合成留空时) */
    if(!merged.evidence_source){
      var seen = [];
      facts.forEach(function(f){ if(seen.indexOf(f.chunkId) < 0) seen.push(f.chunkId); });
      merged.evidence_source = seen.slice(0, 12).join("；");
    }
    var chunkSet = {};
    facts.forEach(function(f){ chunkSet[f.chunkId] = 1; });
    var entry = {fields: merged, chunks: Object.keys(chunkSet).length, details: details,
      conflicts: audit.conflicts.filter(function(c){ return c.charId === ch; }), gateFailures: gateFailures};
    try{ Object.defineProperty(entry, "ledgerFacts", {value: facts, enumerable: false}); }catch(e){}
    final[ch] = entry;
    if(opts.onCharacterDone){
      try{ opts.onCharacterDone(ch, entry); }catch(e){}
    }
    done++;
    onProgress(done, total, "账本合成 " + ch + " (" + facts.length + " 条事实)");
  }

  /* 终审: 合成字段照常过串名复核 (与旧链同一条审计流); 中止态不复核 */
  var crossnameStripped = [], crossnameUnverified = [];
  if(!aborted && typeof DISTILL_CROSSNAME !== "undefined" && DISTILL_CROSSNAME && DISTILL_CROSSNAME.reviewProfiles){
    try{
      var cnRes = await DISTILL_CROSSNAME.reviewProfiles(final, {
        characters: characters, rosterNames: rosterNames, aliasIndex: aliasIndex,
        signal: opts.abortSignal,
        onProgress: function(d, t, msg){ onProgress(done, total, msg); }
      });
      crossnameStripped = cnRes.stripped || [];
      crossnameUnverified = cnRes.unverified || [];
    }catch(e){ /* 复核失败不阻塞: 字段原样保留 */ }
  }
  try{ Object.defineProperty(final, "crossnameStripped", {value: crossnameStripped, enumerable: false}); }catch(e){}
  try{ Object.defineProperty(final, "crossnameUnverified", {value: crossnameUnverified, enumerable: false}); }catch(e){}
  try{ Object.defineProperty(final, "ledgerAudit", {value: audit, enumerable: false}); }catch(e){}
  return final;
}

return {
  distillNovelLedger: distillNovelLedger,
  FACT_TYPES: FACT_TYPES,
  /* 供单测/A-B harness 直接验守卫 */
  _bookFact: bookFact,
  _parseFactArray: parseFactArray,
  _salvageFactArray: salvageFactArray,
  _normStmt: normStmt,
  _isDuplicate: isDuplicate,
  _isNegationPair: isNegationPair,
  _triageFact: triageFact,
  _resolveChar: resolveChar
};
})();
