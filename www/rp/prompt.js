/* RP 引擎 v2: token-budget-first 分段组装 (对标 SillyTavern / RisuAI / Prompt Poet)
 *
 * 预算公式: maxContext − response − priming
 * 永久段(人设/示例/记忆/lore)按 priority 先占预算, 历史从新到旧填剩余。
 * 纠偏指令放在历史之后、生成端之前 (post-history), 不在 system 开头。
 * token 估算: 1 汉字 ≈ 1.6 token, 1 英文词 ≈ 1.3 token (移动端无 tokenizer 的可接受降级)。
 */
const RP_PROMPT = (function(){
"use strict";

var LABELS = {
  core_identity:"身份", gender:"性别", age_stage:"年龄段",
  soul_goal:"自觉目标", hidden_desire:"隐秘欲望", inner_need:"深层需求",
  core_traits:"性格", temperament_type:"气质", values:"价值观", worldview:"世界观",
  moral_bottom_line:"道德底线", moral_position:"善恶定位",
  fatal_flaw:"致命缺陷", pressure_truth:"极限下的真相",
  shadow_side:"阴影面", big_five:"大五人格", ooc_redline:"绝不做的事",
  speech_style:"说话风格", cadence:"语速节奏",
  signature_phrases:"口头禅", typical_lines:"典型台词",
  subtext_style:"潜台词", sentence_openers:"常用开头",
  sentence_endings:"句尾习惯", connective_tokens:"连接词",
  forbidden_fillers:"禁用口癖",
  /* 2026-11-24 蒸馏全利用一期: 此前蒸出但从未登记的字段补登记。
     thinking_style 进 core、identity_anchor 进 identity、
     world_belong/stance_stability 进 background(见 LAYERS)。 */
  thinking_style:"思维方式", identity_anchor:"身份锚点",
  world_belong:"世界归属", stance_stability:"立场稳定性",
  life_timeline:"生平", social_soil:"出身", socio_economics:"经济/教育/信仰",
  key_bonds:"关键羁绊", faction_position:"阵营立场",
  visual_identity:"视觉识别", voice_dressing:"声音着装",
  appearance_feature:"外貌", height:"身高", build:"体型", physical_marks:"身体印记",
  signature_items:"随身物品", reputation:"外界评价",
  action_pattern:"行动模式", action_style:"行动风格",
  /* 外在三件套收尾: 数据侧(蒸馏产物)一直有这三个键, 但从未登记进 LABELS/LAYERS,
     renderFields 只渲染登记键 → 模型从未见过。P0-a 补登记, P1-a 随外貌集群拆独立分段。 */
  habit_action:"习惯动作", carry_style:"举止风度", others_impression:"他人印象",
  stress_response:"压力反应",
  fear_triggers:"恐惧触发", taboo_topics:"禁忌话题",
  /* P0-3 人物弧光 (B17)。这张表是卡片编辑器(app.js editCard/saveCardEdit)唯一的字段清单,
     arc_* 不登记就等于"字段无法表示" —— 用户手填了保存时也会被丢弃。
     RP_ARC 只读 card.fields 的这几个键(timeline_stage 另有一条阶段覆盖存储)。
     刻意不进 LAYERS: renderFields 只渲染 LAYERS 里列的键, 弧光不重复进 prompt,
     注入由 RP_ARC.renderArcPrompt 单独负责(见本文件 add("arc", ...) 那一行)。 */
  arc_type:"弧光类型", arc_start:"弧光·起", arc_mid:"弧光·转",
  arc_end:"弧光·合", timeline_stage:"当前阶段",
  /* 2026-12-23 蒸馏字段全利用补录：这些字段蒸馏包里一直有，但未登记进 LABELS/LAYERS，
     renderFields 不渲染 → 模型从没见过。只补叙事/行为/关系相关，计数/审计类字段不进 prompt。 */
  story_role:"剧情定位", self_cognition:"自我认知", role_tags:"角色标签",
  belief_anchor:"信念锚点", restraint_threshold:"克制阈值", inner_conflict:"内在冲突",
  private_self:"私下自我", disguise_switch:"伪装开关", cognitive_limits:"认知局限",
  decision_rules:"决策规则", reward_logic:"回报逻辑", emotion_model:"情绪模式",
  anger_style:"愤怒方式", joy_style:"喜悦方式", grievance_style:"委屈方式",
  anger_triggers:"愤怒触发", social_mode:"社交模式",
  strengths:"长处", weaknesses:"短处", forbidden_behaviors:"禁忌行为",
  world_rule_fit:"世界规则契合", rule_view:"规则观", plot_restriction:"剧情限制",
  background_imprint:"背景印记", life_experience:"生活经历", trauma_scar:"创伤印记",
  preference_like:"偏好", dislike_hate:"厌恶", interest_claim:"兴趣宣称",
  resource_dependence:"资源依赖", trade_principle:"交换原则", appearance:"外貌补充",
};

var LAYERS = {
  identity: ["core_identity","gender","age_stage","identity_anchor","story_role","self_cognition","role_tags"],
  core: ["soul_goal","hidden_desire","inner_need","core_traits","temperament_type",
    "values","worldview","moral_bottom_line","moral_position","fatal_flaw","pressure_truth",
    "shadow_side","big_five","ooc_redline","thinking_style",
    "belief_anchor","restraint_threshold","inner_conflict","private_self","disguise_switch",
    "cognitive_limits","decision_rules","reward_logic","emotion_model","anger_style",
    "joy_style","grievance_style","anger_triggers","social_mode","strengths","weaknesses",
    "forbidden_behaviors","interest_claim"],
  speech: ["speech_style","cadence","signature_phrases","typical_lines",
    "subtext_style","sentence_openers","sentence_endings","connective_tokens","forbidden_fillers"],
  /* P1-a: 外在集群从 background 拆出独立层。以前 10 个外在字段全塞在【背景】段里,
   * 与出身/经历混排, 预算一紧先被整段丢; 且"外貌"混在"背景"里模型权重感低。
   * 顺序 = prompt 里的行序: 先整体外貌, 再分项, 再举止, 最后他人视角。 */
  appearance: ["appearance_feature","appearance","height","build","visual_identity","physical_marks",
    "voice_dressing","signature_items","habit_action","carry_style",
    "others_impression","reputation","action_pattern","action_style"],
  timeline: ["life_timeline"],
  background: ["background","life_experience","trauma_scar","background_imprint",
    "social_soil","socio_economics","key_bonds","faction_position","world_belong",
    "stance_stability","world_rule_fit","rule_view","plot_restriction",
    "preference_like","dislike_hate","resource_dependence","trade_principle",
    "stress_response","fear_triggers","taboo_topics"],
};

/* 蒸馏产出的四态来源标注 ([canon:ch003] / [ref:ch012] / [inference:ch007] / [unknown])
 * 是给 UI 和出处索引用的人类可读标记, 对模型只是噪声, 且每轮 system prompt 都会重发。
 * 早期 background 也不在 LAYERS 里, 蒸馏抽出的背景从未进过 prompt。 */
var SRC_MARK_RE = /\[(canon|ref|inference|unknown)(?::[A-Za-z0-9_\-]+)?\]/gi;
function stripSrcMarks(s){
  return String(s == null ? "" : s).replace(SRC_MARK_RE, "").replace(/[ \t]{2,}/g, " ").trim();
}

function val(f){
  if(f == null) return "";
  if(typeof f === "string") return stripSrcMarks(f);
  /* 纯数组字段(typical_lines 等在各处都存成数组): 逐行拼, 以前这里直接吞成空字符串 */
  if(Array.isArray(f)){
    return f.map(function(it){ return stripSrcMarks(it); })
      .filter(function(it){ return it; }).join("\n").trim();
  }
  var parts = [];
  if(f.v) parts.push(stripSrcMarks(f.v));
  (f.items || []).forEach(function(it){
    it = stripSrcMarks(it);
    if(it) parts.push("· " + it);
  });
  return parts.join("\n").trim();
}

var lastAssembly = null; /* A1: 最近一次 buildMessages 的结构化装配快照 */
var lastPlotDecision = null; /* 判幕：最近一次剧情节点完成判定，供装配透视只读展示 */
var assemblySeq = 0;
function clonePlotDecision(decision){
  if(!decision || typeof decision !== "object") return null;
  try{ return JSON.parse(JSON.stringify(decision)); }
  catch(e){ return {ok: !!decision.ok, reason: String(decision.reason || "")}; }
}
function setPlotDecision(decision){
  lastPlotDecision = clonePlotDecision(decision);
  return clonePlotDecision(lastPlotDecision);
}
function getPlotDecision(){ return clonePlotDecision(lastPlotDecision); }
/* 存量导出卡没有统一的 _distill/runId；按蒸馏字段形状识别，避免预算压力吞掉角色核心。 */
function isDistillCard(card){
  var f = card && card.fields;
  if(!f || typeof f !== "object" || Array.isArray(f)) return false;
  var keys = ["core_identity", "core_traits", "speech_style", "life_timeline", "description_count", "dialogue_count", "chunk_count"];
  var hits = keys.filter(function(k){ return f[k] != null && val(f[k]) !== ""; }).length;
  return hits >= 4 && !!(card.sections && typeof card.sections === "object");
}
/* 段来源路径映射（经典/ST 通用） */
var SEG_SOURCE = {
  identity: "prompt.js→identity", scene: "ctx.sceneText→scene", persona: "ctx.persona→persona",
  ooc: "card.oocCorrections→ooc", sysprompt: "card.systemPrompt→sysprompt", tags: "card.tags→tags",
  flair: "card.flair→flair", narrator: "prompt.js→NARRATOR_INSTR", core: "card.fields→core",
  memory: "memory→memory", arc: "ctx.arc→arc", stage: "ctx.stage→stage",
  speech: "card.fields→speech", appearance: "card.fields→appearance", examples: "card.examples→examples",
  background: "card.fields→background", relations: "ctx.relations→relations", study: "ND_STUDY→study", lore: "lorebook→lore",
  charDesc: "card.fields→charDesc", charPers: "card.fields→charPers", scenario: "card.fields→scenario"
};

function estTokens(s){
  s = String(s || "");
  var zh = (s.match(/[\u4e00-\u9fff\u3400-\u4dbf]/g) || []).length;
  var en = (s.match(/[A-Za-z]+/g) || []).length;
  var rest = Math.max(0, s.length - zh - en * 4);
  return Math.ceil(zh * 1.6 + en * 1.3 + rest * 0.5);
}
function clipTokens(text, maxTokens, suffixes){
  text = String(text || "");
  maxTokens = Math.max(0, +maxTokens || 0);
  if(estTokens(text) <= maxTokens) return text;
  var suffix = "", body = text;
  (suffixes || []).forEach(function(s){
    if(s && body.indexOf(s) >= 0){ suffix += (suffix ? "\n" : "") + s; body = body.split(s).join(""); }
  });
  var marker = "\n…（预算裁剪）…";
  var lo = 0, hi = body.length;
  while(lo < hi){
    var mid = Math.ceil((lo + hi) / 2);
    if(estTokens(body.slice(0, mid) + marker + (suffix ? "\n" + suffix : "")) <= maxTokens) lo = mid;
    else hi = mid - 1;
  }
  var out = body.slice(0, lo) + (lo < body.length ? marker : "") + (suffix ? "\n" + suffix : "");
  return estTokens(out) <= maxTokens ? out : "";
}

/* ST 宏替换（安全白名单，2026-12 扩展）：
 * - 只做确定性字符串替换，不 eval / Function / 不执行任意 JS；
 * - 支持 {{char}}/{{user}}、换行/裁剪、日期时间、random/pick/roll、getvar/format_message_variable；
 * - 宏值来自玩家/卡片内容时只当字面量（最后再展开 char/user，避免二次宏注入）；
 * - 超长输入截断、单次展开、不递归。 */
function _macroNow(opts){
  try{
    var n = opts && opts.now;
    if(n != null){ var d = (n instanceof Date) ? n : new Date(n); if(!isNaN(d.getTime())) return d; }
  }catch(e){}
  return new Date();
}
function _macroPad(n){ return (n < 10 ? "0" : "") + n; }
function _macroHash(str){
  var h = 2166136261;
  for(var i = 0; i < str.length; i++){ h ^= str.charCodeAt(i); h = (h * 16777619) >>> 0; }
  return h >>> 0;
}
function _macroPick(payload, seed){
  var arr = String(payload || "").split(",").map(function(x){ return x.trim(); }).filter(Boolean).slice(0, 32);
  if(!arr.length) return "";
  return arr[_macroHash(String(seed || "") + "|" + arr.join("\u0001")) % arr.length];
}
function _macroGetVar(payload, opts){
  try{
    var path = String(payload == null ? "" : payload).trim().replace(/^stat_data\./, "");
    if(!path) return "";
    var segs = path.split(".").map(function(x){ return x.trim(); }).filter(Boolean);
    if(!segs.length || segs.some(function(x){ return x === "__proto__" || x === "constructor" || x === "prototype"; })) return "";
    var vars = opts && opts.vars;
    if(!vars && opts && opts.scope && typeof RP_VARS !== "undefined" && RP_VARS && typeof RP_VARS.load === "function"){
      try{ vars = RP_VARS.load(opts.scope); }catch(e){}
    }
    if(!vars || typeof vars !== "object") return "";
    var cur = vars;
    for(var i = 0; i < segs.length; i++){
      if(cur == null || typeof cur !== "object" || !Object.prototype.hasOwnProperty.call(cur, segs[i])) return "";
      cur = cur[segs[i]];
    }
    return (cur == null) ? "" : String(cur);
  }catch(e){ return ""; }
}
function subMacros(text, charName, userName, opts){
  var s = String(text == null ? "" : text);
  var LIMIT = 300000;
  if(s.length > LIMIT) s = s.slice(0, LIMIT);
  if(s.indexOf("{{") < 0) return s;
  var cn = String(charName || "");
  var un = String(userName || "你");
  try{
    /* 注释宏：{{// ... }} 删除 */
    s = s.replace(/\{\{\s*\/\/[\s\S]*?\}\}/g, "");
    s = s.replace(/\{\{\s*newline\s*\}\}/gi, "\n");
    s = s.replace(/[ \t]*\{\{\s*trim\s*\}\}[ \t]*/gi, "");
    /* 日期时间：只在出现时计算 */
    if(/\{\{\s*(?:iso)?(?:date|time|weekday)\s*\}\}/i.test(s)){
      var d = _macroNow(opts);
      var dstr = d.getFullYear() + "-" + _macroPad(d.getMonth() + 1) + "-" + _macroPad(d.getDate());
      var tstr = _macroPad(d.getHours()) + ":" + _macroPad(d.getMinutes());
      var wd = "星期" + "日一二三四五六".charAt(d.getDay());
      s = s.replace(/\{\{\s*isodate\s*\}\}/gi, dstr);
      s = s.replace(/\{\{\s*date\s*\}\}/gi, dstr);
      s = s.replace(/\{\{\s*isotime\s*\}\}/gi, tstr);
      s = s.replace(/\{\{\s*time\s*\}\}/gi, tstr);
      s = s.replace(/\{\{\s*weekday\s*\}\}/gi, wd);
    }
    /* 随机/抽取（确定性哈希，避免每次重渲染跳变；选项 32 个上限） */
    s = s.replace(/\{\{\s*(?:random|pick)\s*::([^{}]{0,4000})\}\}/gi, function(m, p){ return _macroPick(p, m); });
    /* 掷骰：?d? + 修正，范围有界 */
    s = s.replace(/\{\{\s*roll\s*:([^{}]{0,40})\}\}/gi, function(m, p){
      var mm = String(p || "").trim().match(/^(\d{1,2})d(\d{1,4})([+-]\d{1,4})?$/i);
      if(!mm) return m;
      var n = Math.max(1, Math.min(20, parseInt(mm[1], 10) || 1));
      var sides = Math.max(2, Math.min(1000, parseInt(mm[2], 10) || 6));
      var add = mm[3] ? parseInt(mm[3], 10) : 0;
      var h = _macroHash(m);
      var sum = add;
      for(var i = 0; i < n; i++){ h = (h * 1664525 + 1013904223) >>> 0; sum += (h % sides) + 1; }
      return String(sum);
    });
    /* 变量读取 / 格式化 */
    s = s.replace(/\{\{\s*getvar\s*::([^{}]{0,200})\}\}/gi, function(m, p){ return _macroGetVar(p, opts); });
    s = s.replace(/\{\{\s*format_message_variable\s*::\s*stat_data\s*\}\}/gi, function(m){
      if(opts && opts.vars && typeof opts.vars === "object"){
        var j = ""; try{ j = JSON.stringify(opts.vars, null, 2); }catch(e){ j = ""; }
        return j.length > 12000 ? j.slice(0, 12000) + "\n…" : j;
      }
      if(opts && opts.scope && typeof RP_VARS !== "undefined" && RP_VARS && typeof RP_VARS.load === "function"){
        var v = null; try{ v = RP_VARS.load(opts.scope); }catch(e){ v = null; }
        if(v && Object.keys(v).length){ var j2 = JSON.stringify(v, null, 2); return j2.length > 12000 ? j2.slice(0, 12000) + "\n…" : j2; }
      }
      return m;
    });
    /* 最后展开 char/user，值只当字面量（不二次宏展开） */
    s = s.replace(/\{\{\s*(char|user)\s*\d*\s*\}\}/gi, function(m, k){
      return String(k).toLowerCase() === "char" ? cn : un;
    });
  }catch(e){ console.warn("[fusheng]", e && e.message || e); }
  return s;
}

/* P1-b 分阶段渲染: 同一字段可带阶段变体, 两种数据形态都认——
 *  A. 平铺键 "<字段>__early|mid|late" (官方 run 手拆数据用这种)
 *  B. 合并结构 fields.early[k] (蒸馏包 _distill 原生就长这样, mergeProfiles 产物)
 * 有阶段变体时渲染成"外貌（前期）：…（后期）：…"的分阶段行, 让模型按当前剧情
 * 自取; 没有就照旧渲染扁平值。阶段轴是 early/mid/late(蒸馏块序), 与
 * RP_ARC 的命名阶段(大观园时期等)是两套东西, 不做映射 —— 全部列出让模型自己选。 */
/* 阶段轴: early/mid/late 是时间轴(蒸馏块序), pre/post 是生死轴(生前/身后)。
 * 生死混装的字段(盖棺评价·身后事·临终镜头)按此拆; 与 RP_ARC 命名阶段不做映射。 */
var STAGE_ORDER = ["early", "mid", "late", "pre", "post"];
var STAGE_LABEL = {early: "前期", mid: "中期", late: "后期", pre: "生前", post: "身后"};
function stagedVal(fields, n, st){
  var v = val(fields[n + "__" + st]);
  if(v) return v;
  var layer = fields[st];
  if(layer && typeof layer === "object") return val(layer[n]);
  return "";
}

/* 2026-12-16 人物级关键事件: 由蒸馏 char_events 挂在 card._charEvents(带 chunk/stage),
 * 在【背景】段后附"关键事件"列表(标前期/中期/后期, 只作前情参考, 不提前揭底)。 */
function keyEventsText(card, stage, cut){
  try{
    var evs = card && card._charEvents;
    if(!Array.isArray(evs) || !evs.length) return "";
    /* 2026-12-16 阶段门: 有精确章节 cut 时按 chunk 号过滤; 否则按 stage 三分(默认只前期) */
    var lim = STAGE_RANK_KE[stage] != null ? STAGE_RANK_KE[stage] : 2;
    evs = evs.filter(function(e){
      if(!e) return false;
      if(typeof cut === "number"){
        var cn = chunkNumOf(e.chunk_id);
        if(cn) return cn <= cut;
      }
      return STAGE_RANK_KE[e.stage] == null || STAGE_RANK_KE[e.stage] <= lim;
    });
    if(!evs.length) return "";
    var lab = {early: "前期", mid: "中期", late: "后期"};
    var rows = evs.slice(0, 8).map(function(e){
      return "- " + (lab[e.stage] ? "[" + lab[e.stage] + "] " : "") +
        (e.time_marker ? "[" + String(e.time_marker).slice(0, 10) + "] " : "") +
        String(e.event || "").slice(0, 60);
    });
    return "\n关键事件（来自蒸馏时间线，仅作前情参考，不要提前揭底）：\n" + rows.join("\n");
  }catch(e){ return ""; }
}
/* 2026-12-16 阶段门(生平): life_timeline 文本里带 chNNN 引用的按引用切段, 只保留 <= 当前章节
 * (ctx.keyEventsCut 精确章号, 无章节进度则默认第一章; 旧的 stage 三分作兜底), 并剥"含终局剧透"提示。
 * 文本没有 ch 引用(如宋江生平)时回退到 card._charEvents 中 <= cutoff 的事件拼条。 */
/* 2026-12-16 通用章节引文门: 文本按 ；/。 切句, 含 [chNNN] 引用的句子只在 max(ch)<=cut 时保留;
 * 无引用的前导句(如"早年为…")保留; 无任何 ch 引用的文本原样返回(交给字段级门控)。 */
function gateByCitations(text, cut){
  var s = String(text == null ? "" : text);
  if(typeof cut !== "number") return s;
  if(!/ch\d+/.test(s)) return s;
  var out = [];
  s.split("\n").forEach(function(line){
    var ms = line.match(/ch(\d+)/g);
    if(!ms){ out.push(line); return; }
    var mx = 0; ms.forEach(function(x){ mx = Math.max(mx, parseInt(x.replace(/[^0-9]/g, ""), 10)); });
    if(mx <= cut){ out.push(line); return; }
    /* 列表项/台词样例: 引文晚于cut整行丢(避免只丢带引文的尾句, 留下同一角色的后期台词) */
    if(/^\s*(?:\d+[.、)]|[-·•]|[“"「『'‘]|\[["'“])\s*/.test(line)) return;
    var segs = line.replace(/([；;。])/g, "$1\u0001").split("\u0001");
    var kept = [], seen = false;
    segs.forEach(function(seg){
      var m2 = seg.match(/ch(\d+)/g);
      if(!m2){ if(!seen && seg.trim()) kept.push(seg); return; }
      seen = true;
      var mxx = 0; m2.forEach(function(x){ mxx = Math.max(mxx, parseInt(x.replace(/[^0-9]/g, ""), 10)); });
      if(mxx <= cut) kept.push(seg);
    });
    var lo = kept.join("").replace(/[；;、\s]+$/g, "").trim();
    if(lo) out.push(lo);
  });
  return out.join("\n").trim();
}
function chunkNumOf(x){ var m = String(x == null ? "" : x).match(/ch(\d+)/); return m ? parseInt(m[1], 10) : 0; }
function lifeTimelineAt(text, stage, cut, card){
  var s = String(text == null ? "" : text);
  /* 2026-12-16 未锁章/无阶段=全书综合, 原样返回 */
  if(cut == null && !stage) return s;
  if(stage === "late" && cut == null) return s;
  s = s.replace(/【[^】]*含终局剧透[^】]*】/g, "").trim();
  var lim = (typeof cut === "number") ? cut
    : (stage === "early" ? null : (stage === "mid" ? null : null));
  var segs = s.replace(/([；;。])/g, "$1\n").split("\n");
  var maxCh = 0;
  segs.forEach(function(seg){ var m = seg.match(/ch(\d+)/); if(m) maxCh = Math.max(maxCh, parseInt(m[1], 10)); });
  if(lim == null && typeof cut !== "number"){
    lim = stage === "early" ? Math.floor(maxCh * 0.33) : stage === "mid" ? Math.floor(maxCh * 0.66) : maxCh;
  }
  if(maxCh){
    var kept = [], seenCh = false;
    segs.forEach(function(seg){
      var ms = seg.match(/ch(\d+)/g);
      if(!ms){ if(!seenCh && seg.trim()) kept.push(seg); return; }
      seenCh = true;
      var nums = ms.map(function(x){ return parseInt(String(x).replace(/[^0-9]/g, ""), 10); });
      if(Math.max.apply(null, nums) <= lim) kept.push(seg);
    });
    var out = kept.join("").replace(/[；;、\s]+$/g, "").trim();
    if(out) return out;
  }
  /* 无 ch 引用 / 已被切空: 回退到人物级关键事件(带 chunk)里 <= cutoff 的 */
  var evs = card && card._charEvents;
  if(Array.isArray(evs) && evs.length){
    var lim2 = (typeof cut === "number") ? cut : 1;
    var picked = evs.filter(function(e){
      var cn = chunkNumOf(e.chunk_id);
      if(cn) return cn <= lim2;
      return false;
    }).map(function(e){ return String(e.event || "").slice(0, 60); });
    return picked.slice(0, 6).join("；");
  }
  return maxCh ? "" : s;
}
function renderFields(card, names, stage, cut){
  var out = [];
  var fields = (card && card.fields) || {};
  names.forEach(function(n){
    var label = LABELS[n] || n;
    var staged = [];
    for(var i = 0; i < STAGE_ORDER.length; i++){
      var sv = stagedVal(fields, n, STAGE_ORDER[i]);
      if(sv) staged.push({stage: STAGE_ORDER[i], text: sv});
    }
    if(staged.length){
      /* 变体与扁平值相同(只蒸出一个阶段的常见情形)时不重复渲染。
       * 但 pre/post(生死轴)不适用: 贾母 appearance_feature 整字段即临终内容,
       * post==flat, 去重会把(身后)标签吃掉 —— 模型就把临终病容当日常外貌。
       * 生死轴的标签本身就是信息, 永不压成无标签行。 */
      var flat = val(fields[n]);
      if(flat && n === "life_timeline" && typeof cut === "number") flat = lifeTimelineAt(flat, stage, cut, card);
      else if(flat) flat = gateByCitations(flat, cut);
      var lifeOnly = staged.length === 1 && (staged[0].stage === "pre" || staged[0].stage === "post");
      var st0 = staged.length === 1 ? gateByCitations(staged[0].text, cut) : "";
      if(!lifeOnly && staged.length === 1 && st0 === flat) { if(flat) out.push("- " + label + "：" + flat); return; }
      staged.forEach(function(s){
        var tx = gateByCitations(s.text, cut);   /* 2026-12-16 阶段变体同样过引文门(外貌后期/他人印象身后) */
        if(tx) out.push("- " + label + "（" + STAGE_LABEL[s.stage] + "）：" + tx);
      });
      return;
    }
    var v = val(fields[n]);
    if(n === "life_timeline" && v) v = lifeTimelineAt(v, stage, cut, card);
    else if(v) v = gateByCitations(v, cut);
    if(v) out.push("- " + label + "：" + v);
  });
  return out.join("\n");
}

function itemsOf(card, name){
  var f = card.fields[name];
  if(!f) return [];
  if(typeof f === "string") return f ? [f] : [];
  /* 纯数组字段直接取用(同 val) */
  if(Array.isArray(f)){
    return f.map(function(it){ return String(it == null ? "" : it).trim(); })
      .filter(function(it){ return it; });
  }
  var out = [];
  if(f.v) out.push(f.v);
  (f.items || []).forEach(function(i){ if(i) out.push(i); });
  return out;
}

/* 卡片示例文本的说话人标签归一化: 行首 {{user}}/{{char}} 直接换成"用户："/"<角色名>："。
 * 绝不能把 {{user}} 原样丢进 prompt——后面的 subMacros 会把它展开成"你", 而 system 开头
 * 就是"你是<角色名>", 于是"你："读起来就是模型自己在说话, 玩家的台词被算到角色头上。 */
function exampleLabels(text, name){
  return String(text == null ? "" : text)
    .replace(/^([ \t]*)\{\{\s*user\s*\}\}\s*[:：]/gim, "$1用户：")
    .replace(/^([ \t]*)\{\{\s*char\s*\}\}\s*[:：]/gim, "$1" + name + "：");
}

/* P0-4: few-shot 对话示例。优先用卡片 mes_example 的真实多轮结构 (exampleBlocks);
 * 旧卡(只有 typical_lines)退化为"台词示例", 不再配三个写死的假问题 (问答错位是实测确认的 bug)。
 *
 * 说话人标签是这一段的命门, 2026-10-15 连修三处(回归见 tests/test_imported_pronoun.js):
 *  1) 逐轮给标签。旧实现把一个 <START> 块里所有角色台词 join 成一串只挂一个"角色名：",
 *     轮次一多标签就落在错的句子上; 现在按 turns 原序逐条标注;
 *  2) 轮次顺序原样保留(exampleBlocks 侧修复, 旧解析按说话人分桶会把"角色先开口"的块重排成
 *     "角色在回答自己还没听到的话");
 *  3) 段头给图例, 钉死"用户"=玩家、"角色名"=角色, 免得与正文第二人称"你"抢指代。 */
function buildExamples(card, name, budgetTokens, cut){
  var parts = ["【对话示例】「用户：」是玩家说的话，「" + name + "：」是" + name + "说的话；" +
               "按卡片原文的轮次展示，学语气，不要复读句子。"];
  var used = estTokens(parts[0]);
  function pushBlk(text){
    var t = estTokens(text);
    if(used + t > budgetTokens) return false;
    parts.push(text);
    used += t;
    return true;
  }
  var blocks = (card && card.exampleBlocks) || [];
  var i;
  for(i = 0; i < blocks.length && parts.length < 5; i++){
    var turns = (blocks[i] && blocks[i].turns) || [];
    var blk = turns.map(function(t){
      var txt = String((t && t.text) || "").trim();
      if(cut != null) txt = gateByCitations(txt, cut);   /* 2026-12-16 示例对话同门控 */
      if(!txt) return "";
      return (t.who === "char" ? name : "用户") + "：" + txt.slice(0, t.who === "char" ? 300 : 200);
    }).filter(Boolean).join("\n");
    if(blk && !pushBlk(blk)) break;
  }
  if(parts.length === 1){
    /* 旧卡回退: typical_lines 是孤立台词, 不虚构用户问句 */
    var greet = String((card && card.greeting) || "").trim();
    var lines = itemsOf(card, "typical_lines").filter(function(l){
      if(cut != null) l = gateByCitations(l, cut);
      return l && l !== greet && l.length <= 400;
    }).slice(0, 3);
    if(lines.length){
      var tl = name + "的台词示例：\n" + lines.map(function(l, ix){
        return (ix + 1) + ". " + l.slice(0, 120);
      }).join("\n");
      pushBlk(tl);
    }
  }
  /* 卡片自带示例对话: 原文照进(顺序天然正确), 只把说话人标签换成与上文同一套; 与 mes_example
     常是同一段, 同文去重 */
  var extra = String((card && card.exampleDialogue) || "").trim();
  if(extra && cut != null) extra = gateByCitations(extra, cut);
  if(extra){
    var labeled = exampleLabels(extra, name).slice(0, 800);
    if(labeled && parts.join("\n").indexOf(labeled) < 0){
      var xt = estTokens(labeled);
      if(used + xt <= budgetTokens) parts.push("【卡片自带对话示例】\n" + labeled);
    }
  }
  return parts.length > 1 ? parts.join("\n") : "";
}

/* P0-4 lorebook: Janitor 式完整 schema, 逻辑在 RP_LOREBOOK (www/rp/lorebook.js)。
 * RP_LOREBOOK 存在时委托它 (probability/minMessages/互斥组/四值逻辑/RegEx/depth);
 * 不存在时 (如只加载 prompt.js 的旧单测) 走下面的老逻辑兜底。 */
/* 返回命中的世界书条目 (已按 priority 排序, 小的在前)。抽出来供"触发可视化"复用。 */
function normEntry(e){
  return {
    title: e.title || "",
    text: e.rules || e.content || "",
    keys: e.trigger_keywords || [],
    priority: e.priority != null ? e.priority : 50,
    budget: e.budget != null ? e.budget : 300,
    constant: !!e.constant,
    scan_depth: e.scan_depth != null ? e.scan_depth : 2,
    selective: e.selective || null,
  };
}
function matchLoreLegacy(worldbook, recentText){
  if(!worldbook || !worldbook.length) return [];
  var wb = (Array.isArray(worldbook) ? worldbook : [worldbook]).map(normEntry);
  function hit(e){
    if(e.constant) return true;
    var keys = e.keys || [];
    var primary = e.selective && e.selective.primary ? e.selective.primary : keys;
    var pHit = primary.some(function(k){ return recentText.indexOf(k) >= 0; });
    if(!pHit) return false;
    if(e.selective && e.selective.secondary){
      var sHit = e.selective.secondary.some(function(k){ return recentText.indexOf(k) >= 0; });
      var logic = e.selective.logic || "and";
      return logic === "or" ? true : sHit;
    }
    return keys.some(function(k){ return recentText.indexOf(k) >= 0; }) || e.constant;
  }
  return wb.filter(hit).sort(function(a, b){ return b.priority - a.priority; });
}
function matchLore(worldbook, recentText, msgCount){
  if(typeof RP_LOREBOOK !== "undefined"){
    return RP_LOREBOOK.match(worldbook, recentText, msgCount).map(function(e){
      return {title: e.name, text: e.content, keys: e.key, priority: e.priority,
        probability: e.probability, constant: e.constant, placement: e.placement,
        placementPosition: e.placementPosition, inclusionGroup: e.inclusionGroup,
        groupWeight: e.groupWeight, minMessages: e.minMessages,
        selectiveLogic: e.selectiveLogic, name: e.name, content: e.content};
    });
  }
  return matchLoreLegacy(worldbook, recentText);
}
var LORE_MAX_HITS = 8;  /* 单次注入上限: 按 priority 取前 N, 避免触发泛滥 */
/* textOrMessages: 字符串(老调用) 或消息数组(支持条目级 depth 扫描窗口)。
 * 返回 {text, hits:[标题...], hitDetails:[{title,probability,priority}...], placed:{段->文本}}。
 * hits 保持标题字符串数组 (老契约); Inspector 用 hitDetails 展示 probability/priority。 */
function buildLoreLegacy(worldbook, recentText, budgetTokens, maxHits){
  var __cap = (maxHits != null && isFinite(+maxHits)) ? Math.max(1, Math.min(60, Math.floor(+maxHits))) : LORE_MAX_HITS;
  var sel = matchLoreLegacy(worldbook, recentText);
  var lines = [], hits = [], used = 0;
  var diags = [];
  var raw = (Array.isArray(worldbook) ? worldbook : (worldbook ? [worldbook] : []));
  raw.forEach(function(e, ix){
    var ne = normEntry(e || {});
    var line = "- 《" + ne.title + "》：" + ne.text;
    var tok = estTokens(line);
    var d = {id: (e && e.id) || ("legacy#" + ix), name: ne.title, title: ne.title,
      enabled: !(e && e.enabled === false), constant: ne.constant,
      sourcePath: "lorebook#" + ((e && e.id) || ("legacy#" + ix)),
      tokens: tok, selected: false, reason: "", primaryHits: [], secondaryHits: [], hits: []};
    if(e && e.enabled === false){ d.reason = "disabled"; diags.push(d); return; }
    if(e && (e._conditionFailed || e.conditionFailed || e.condition === false || e.conditionMet === false)){
      d.reason = "condition-failed"; diags.push(d); return;
    }
    var __hit = sel.some(function(x){ return x.title === ne.title && x.text === ne.text; });
    if(__hit){
      if(hits.length >= __cap){ d.reason = "hit-limit"; diags.push(d); return; }
      var need = Math.min(tok, ne.budget);
      if(used + need > budgetTokens){ d.reason = "budget-exceeded"; diags.push(d); return; }
      lines.push(line); hits.push(ne.title || ""); used += need;
      d.selected = true; d.reason = "matched"; d.hits = ne.keys.slice();
    } else {
      d.reason = "no-primary-hit";
    }
    diags.push(d);
  });
  return {text: lines.join("\n"), hits: hits, diagnostics: diags};
}
/* 人际知识隔离（2026-12-02 缺口 #6 补件）：条目带 knowers（知情人名单）时，
 * 只注入给名单内角色的聊天——秘密不再因为触发词命中就漏给不知情的角色。
 * knowers 缺失/为空 = 公开设定，人人可知（与旧数据完全兼容）。 */
/* ---------- Prompt 蓝图（#19）：可关段名单 + 开关存储 + 版本快照/diff ---------- */
var BP_KEY = "nd_prompt_bp_v1", BP_HIST_KEY = "nd_prompt_bp_hist_v1";
/* 写作规则三组分开控：rules_before / rules_prompt / rules_chat。
 * 三组全部关掉即完全关闭规则注入（无规则时本来也不产生段/消息）。 */
var BP_DISABLEABLE = ["lore", "relations", "study", "examples", "background", "appearance", "speech", "memory", "arc", "tags", "flair", "outline", "ledger", "calendar", "lines", "event_track", "darklines", "quick", "selfcheck", "bgm_auto", "rules_before", "rules_prompt", "rules_chat"];
function blueprint(){
  try{ var d = JSON.parse(localStorage.getItem(BP_KEY) || "{}"); return (d && typeof d === "object") ? d : {}; }
  catch(e){ return {}; }
}
function blueprintHist(){
  try{ var h = JSON.parse(localStorage.getItem(BP_HIST_KEY) || "[]"); return Array.isArray(h) ? h : []; }
  catch(e){ return []; }
}
function setBlueprintSeg(kind, on){
  if(BP_DISABLEABLE.indexOf(kind) < 0) return false;
  var bp = blueprint();
  var prevJson = JSON.stringify(bp);
  if(on) delete bp[kind]; else bp[kind] = false;
  try{ localStorage.setItem(BP_KEY, JSON.stringify(bp)); }catch(e){ return false; }
  try{
    var hist = blueprintHist();
    /* 首次变更先把变更前的原始状态存为 v1，保证能恢复到改动前 */
    if(!hist.length) hist.push({ts: Date.now(), map: JSON.parse(prevJson)});
    var last = hist.length ? hist[hist.length - 1].map : null;
    if(JSON.stringify(last) !== JSON.stringify(bp)){
      hist.push({ts: Date.now(), map: bp});
      while(hist.length > 10) hist.shift();
      localStorage.setItem(BP_HIST_KEY, JSON.stringify(hist));
    }
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  return true;
}
function restoreBlueprint(i){
  var h = blueprintHist();
  if(!h[i]) return false;
  try{ localStorage.setItem(BP_KEY, JSON.stringify(h[i].map || {})); }catch(e){ return false; }
  return true;
}
/* 相对 a，b 里开关变了的段：["lore：开→关", ...] */
function bpDiff(a, b){
  var out = [];
  BP_DISABLEABLE.forEach(function(k){
    var av = (a && a[k] === false) ? "关" : "开";
    var bv = (b && b[k] === false) ? "关" : "开";
    if(av !== bv) out.push(k + "：" + av + "→" + bv);
  });
  return out;
}

function _evalKnowledgeAccess(entry, perspective){
  if(typeof RP_MEM !== "undefined" && RP_MEM && typeof RP_MEM.knowledgeAccess === "function"){
    return RP_MEM.knowledgeAccess(entry, perspective);
  }
  /* 无 RP_MEM 加载时的兜底：至少挡住 sealed/director/future stage/secretCard */
  if(!entry || typeof entry !== "object") return {ok: true, reason: "selected", layer: "direct", source: ""};
  var k = (entry.knowledge && typeof entry.knowledge === "object") ? entry.knowledge : {};
  var dirView = !!(perspective && (perspective.omniscient === true || perspective.role === "director" || perspective.mode === "director"));
  if(dirView) return {ok: true, reason: "selected", layer: String(k.layer || entry.layer || "direct"), source: String(k.source || "")};
  var sealed = entry.sealed === true || k.sealed === true;
  var stIdx = typeof k.stageIdx === "number" ? k.stageIdx : (typeof entry.stageIdx === "number" ? entry.stageIdx : null);
  var curSt = perspective && typeof perspective.stageIdx === "number" ? perspective.stageIdx : null;
  if(sealed || (stIdx != null && curSt != null && stIdx > curSt)) return {ok: false, reason: "sealed-future", layer: "director", source: ""};
  var layer = String(k.layer || entry.layer || "").toLowerCase();
  if(layer === "director" || layer === "omniscient" || layer === "导演" || layer === "导演全知") return {ok: false, reason: "director-only", layer: "director", source: ""};
  if(entry.secretCard === true || k.secretCard === true){
    var ids = (perspective && Array.isArray(perspective.characterIds)) ? perspective.characterIds : [];
    var owner = String(k.owner || entry.owner || "");
    var allowed = Array.isArray(k.characterIds) ? k.characterIds : (owner ? [owner] : []);
    if(!allowed.length || !ids.some(function(id){ return allowed.indexOf(id) >= 0; }))
      return {ok: false, reason: "secret-card", layer: layer || "direct", source: ""};
  }
  return {ok: true, reason: "selected", layer: layer || "direct", source: String(k.source || "")};
}
function _annotateKnowledgeText(text, entry){
  if(typeof RP_MEM !== "undefined" && RP_MEM && typeof RP_MEM.annotateByKnowledge === "function"){
    return RP_MEM.annotateByKnowledge(text, entry);
  }
  var acc = _evalKnowledgeAccess(entry, null);
  var s = String(text == null ? "" : text);
  if(acc.layer === "heard" && s.indexOf("【听闻") < 0)
    return s + " 【听闻" + (acc.source ? "·来源：" + acc.source : "") + "；非亲历，勿当作亲历事实】";
  if(acc.layer === "rumor" && s.indexOf("【传闻") < 0)
    return s + " 【传闻" + (acc.source ? "·来源：" + acc.source : "") + "；未经证实，勿当作亲历事实】";
  return s;
}
function resolvePerspective(card, ctx){
  ctx = ctx || {};
  var base = (ctx.perspective && typeof ctx.perspective === "object") ? ctx.perspective
    : ((ctx.memBudgeted && ctx.memBudgeted.perspective && typeof ctx.memBudgeted.perspective === "object") ? ctx.memBudgeted.perspective : null);
  var out = {};
  if(base) Object.keys(base).forEach(function(k){ out[k] = base[k]; });
  var rid = out.worldId || out.world || ctx.runId || (ctx.memBudgeted && ctx.memBudgeted.runId) || "";
  if(rid && !out.worldId) out.worldId = rid;
  if(rid && !out.world) out.world = rid;
  var nm = (card && card.name) || ctx.name || (ctx.memBudgeted && ctx.memBudgeted.name) || "";
  if((!Array.isArray(out.characterIds) || !out.characterIds.length) && nm) out.characterIds = [String(nm)];
  if(typeof out.stageIdx !== "number" && typeof ctx.currentStageIdx === "number" && isFinite(ctx.currentStageIdx)){
    out.stageIdx = ctx.currentStageIdx;
  }
  return out;
}
function loreForKnower(worldbook, knowerName, perspective, diagOut){
  if(!Array.isArray(worldbook) || !worldbook.length) return worldbook;
  try{
    if(typeof RP_TAGS !== "undefined" && RP_TAGS && typeof RP_TAGS.filterWorldbook === "function")
      worldbook = RP_TAGS.filterWorldbook(worldbook);
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  var nm = String(knowerName || "").trim();
  var persp = perspective || (nm ? {characterIds: [nm]} : null);
  var out = [];
  for(var i = 0; i < worldbook.length; i++){
    var e = worldbook[i];
    if(!e) continue;
    var ks = Array.isArray(e.knowers) ? e.knowers : [];
    if(ks.length && (!nm || ks.indexOf(nm) < 0)){
      if(diagOut) diagOut.push({id: e.id != null ? e.id : ("wb#" + i), name: e.title || e.name || "", title: e.title || e.name || "",
        sourcePath: "lorebook#" + (e.id != null ? e.id : i), selected: false, reason: "knower-filtered", tokens: 0, kind: "worldbook"});
      continue;
    }
    var acc = _evalKnowledgeAccess(e, persp);
    if(!acc.ok){
      if(diagOut) diagOut.push({id: e.id != null ? e.id : ("wb#" + i), name: e.title || e.name || "", title: e.title || e.name || "",
        sourcePath: "lorebook#" + (e.id != null ? e.id : i), selected: false, reason: acc.reason, tokens: 0, kind: "worldbook", layer: acc.layer});
      continue;
    }
    if(acc.layer === "heard" || acc.layer === "rumor"){
      var c = {};
      Object.keys(e).forEach(function(k){
        if(k === "__proto__" || k === "constructor" || k === "prototype") return;
        c[k] = e[k];
      });
      if(typeof c.content === "string" && c.content) c.content = _annotateKnowledgeText(c.content, e);
      else if(typeof c.rules === "string" && c.rules) c.rules = _annotateKnowledgeText(c.rules, e);
      if(diagOut && diagOut._annotated) diagOut._annotated.push({kind: "worldbook", id: e.id != null ? e.id : i, label: e.title || e.name || "", layer: acc.layer, source: acc.source});
      out.push(c);
    }else{
      out.push(e);
    }
  }
  return out;
}
function filterPlotStagesForPerspective(stages, perspective, kfDiag){
  if(!Array.isArray(stages) || !stages.length) return "";
  var lines = [];
  for(var i = 0; i < stages.length; i++){
    var s = stages[i];
    if(!s || typeof s !== "object") continue;
    var stIdx = typeof s.stageIdx === "number" ? s.stageIdx : i;
    var probe = {sealed: s.sealed === true, stageIdx: stIdx, knowledge: s.knowledge || null};
    var acc = _evalKnowledgeAccess(probe, perspective);
    if(!acc.ok){
      if(kfDiag) kfDiag.filtered.push({kind: "plotStage", id: s.id || ("stage#" + stIdx), label: "后续幕#" + (stIdx + 1), reason: acc.reason, layer: acc.layer});
      continue;
    }
    var title = String(s.title || ("第" + (stIdx + 1) + "幕")).trim();
    var summary = String(s.summary || s.description || "").trim();
    lines.push("- " + title + (summary ? "：" + summary : ""));
  }
  return lines.length ? ("【当前可见幕次】\n" + lines.join("\n")) : "";
}
function filterPlotEventsForPerspective(events, perspective, kfDiag){
  if(!Array.isArray(events) || !events.length) return "";
  var lines = [];
  for(var i = 0; i < events.length; i++){
    var ev = events[i];
    if(!ev || typeof ev !== "object") continue;
    var acc = _evalKnowledgeAccess(ev, perspective);
    var label = String(ev.title || ev.topic || ev.text || ev.id || ("event#" + i)).slice(0, 40);
    if(!acc.ok){
      if(kfDiag) kfDiag.filtered.push({kind: "plotEvent", id: ev.id || ("event#" + i), label: label, reason: acc.reason, layer: acc.layer});
      continue;
    }
    var txt = String(ev.text || ((ev.topic || "") + (ev.state ? "——" + ev.state : ""))).trim();
    if(!txt) continue;
    var annotated = _annotateKnowledgeText(txt, ev);
    if((acc.layer === "heard" || acc.layer === "rumor") && kfDiag){
      kfDiag.annotated.push({kind: "plotEvent", id: ev.id || ("event#" + i), label: label, layer: acc.layer, source: acc.source});
    }
    lines.push("- " + annotated);
  }
  return lines.length ? ("【角色所知事件】（听闻与传闻仅代表消息来源，不得当作角色亲历事实）\n" + lines.join("\n")) : "";
}
/* 二期验货配套：世界规则类条目（power_system）改常驻注入——关键词触发
 * 在预算压力下会静默丢条目（SillyTavern 教训），世界规则丢一条就穿帮。
 * 只认数据里的 category，不动用户自建/ST 导入条目的原有 constant 设置。 */
var LORE_KEY_CATS = ["power_system"];
function markKeyLore(wb){
  if(!Array.isArray(wb)) return wb;
  return wb.map(function(e){
    if(e && e.constant == null && LORE_KEY_CATS.indexOf(String(e.category || "")) >= 0){
      var c = {};
      /* F-P1: 世界书条目可能来自导入卡，保留名不拷 */
      Object.keys(e).forEach(function(k){
        if(k === "__proto__" || k === "constructor" || k === "prototype") return;
        c[k] = e[k];
      });
      c.constant = true; return c;
    }
    return e;
  });
}
function buildLore(worldbook, textOrMessages, budgetTokens, msgCount, opts){
  try{
    if(typeof RP_TAGS !== "undefined" && RP_TAGS && typeof RP_TAGS.filterWorldbook === "function")
      worldbook = RP_TAGS.filterWorldbook(worldbook);
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  /* 名称标签只用于自动启停；注入 prompt 的条目标题使用去掉标签后的 clean name。 */
  try{
    if(Array.isArray(worldbook) && typeof RP_TAGS !== "undefined" && RP_TAGS &&
       typeof RP_TAGS.cleanName === "function" && typeof RP_TAGS.isTagged === "function"){
      worldbook = worldbook.map(function(e){
        if(!e || typeof e !== "object") return e;
        var t = e.title != null ? String(e.title) : "";
        var n = e.name != null ? String(e.name) : "";
        if(!RP_TAGS.isTagged(t) && !RP_TAGS.isTagged(n)) return e;
        var c = {};
        Object.keys(e).forEach(function(k){ c[k] = e[k]; });
        if(t) c.title = RP_TAGS.cleanName(t);
        if(n) c.name = RP_TAGS.cleanName(n);
        return c;
      });
    }
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  worldbook = markKeyLore(worldbook);
  if(typeof RP_LOREBOOK !== "undefined"){
    var __loreRec = null;
    try{
      if(RP_LOREBOOK && typeof RP_LOREBOOK.loadRecursiveCfg === "function"){
        var __lrc = RP_LOREBOOK.loadRecursiveCfg();
        if(__lrc && __lrc.enabled) __loreRec = __lrc;
      }
    }catch(e){ console.warn('[fusheng]', e && e.message || e); }
    var __loreOpts = {};
    if(__loreRec) __loreOpts.recursive = __loreRec;
    if(opts && opts.maxHits != null) __loreOpts.maxHits = opts.maxHits;
    var res = RP_LOREBOOK.build(worldbook, textOrMessages, budgetTokens, msgCount, estTokens, Object.keys(__loreOpts).length ? __loreOpts : null);
    return {text: res.text, placed: res.placed,
      hits: res.hits.map(function(h){ return h.title; }), hitDetails: res.hits,
      diagnostics: res.diagnostics || [],
      used: res.used != null ? res.used : 0,
      budget: res.budget != null ? res.budget : Math.max(0, budgetTokens || 0)};
  }
  var rt = Array.isArray(textOrMessages)
    ? textOrMessages.slice(-4).map(function(m){ return m.content; }).join("\n")
    : textOrMessages;
  return buildLoreLegacy(worldbook, rt, budgetTokens, (opts && opts.maxHits != null) ? opts.maxHits : null);
}
/* placed 世界书拼到对应 prompt 段 (personality->core, scenario->background, exampleDialogs->examples) */
function lorePlacedText(loreRes, anchor){
  if(!loreRes || !loreRes.placed || !loreRes.placed[anchor]) return "";
  return "\n" + loreRes.placed[anchor];
}

function defaultRelationGoal(r){
  var summary = String(r && (r.relationship_summary || r.summary) || "");
  var type = String(r && r.type || "").toLowerCase();
  if(type === "negative" || type === "complicated" || /裂痕|敌意|紧张|防备|误会/.test(summary))
    return "找机会澄清未解的芥蒂";
  if(type === "positive" || /信任|和解|亲近|交好|投契/.test(summary))
    return "找机会延续这次靠近";
  return "找机会确认彼此的态度";
}
function pickRelations(relations, name, perspective, kfDiag){
  if(!relations || !relations.length) return "";
  /* 有向 pairwise：只注入当前视角“我对他人”的账目；反向账目留给对方视角，避免串线。 */
  var list = relations.filter(function(r){
    if(!r || r.source_character !== name) return false;
    var acc = _evalKnowledgeAccess(r, perspective);
    if(!acc.ok){
      if(kfDiag) kfDiag.filtered.push({kind: "relation", id: (r.source_character || "") + "-" + (r.target_character || ""), label: r.relationship_summary || "", reason: acc.reason, layer: acc.layer});
      return false;
    }
    return true;
  }).map(function(r, i){ return {r: r, i: i}; }).sort(function(a, b){
    var d = ((b.r && b.r._dynamic) ? 1 : 0) - ((a.r && a.r._dynamic) ? 1 : 0);
    return d || (a.i - b.i);
  }).slice(0, 5).map(function(x){ return x.r; });
  return list.map(function(r){
    var other = r.target_character;
    var closeness = r.closeness != null ? r.closeness : (r.score != null ? r.score : "未记录");
    var trust = r.trust != null ? r.trust : "未记录";
    var tension = r.tension != null ? r.tension : "未记录";
    var unresolved = r.unresolved || r.unfinished || "无";
    var goal = r.goal || r.nextGoal;
    if(typeof goal === "string") goal = {text: goal, status: "open"};
    if(!goal) goal = {text: defaultRelationGoal(r), status: "open"};
    var lines = ["- 与" + other + "：" + (r.relationship_summary || r.type || ""),
      "  关系状态：亲疏=" + closeness + "；信任=" + trust + "；张力=" + tension + "；未了=" + unresolved];
    if(typeof RP_STAGE_GATE !== "undefined" && RP_STAGE_GATE && typeof RP_STAGE_GATE.summary === "function"){
      try{ lines.push("  " + RP_STAGE_GATE.summary(r)); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
    }
    if(goal && goal.status === "open" && goal.text) lines.push("  下次相处小目标：" + String(goal.text).slice(0, 100));
    return _annotateKnowledgeText(lines.join("\n"), r);
  }).join("\n");
}

/* 同修状态只读投影：剧情 prompt 只接收当前书/当前角色相关课程的短摘要。
 * 它不切课、不写存储、不调用模型；固定 token 上限使它使用现有 prompt 配额，
 * 且不进入蒸馏核心段的 coreKinds。 */
var STUDY_PROMPT_MAX_TOKENS = 220;
function studyPromptFor(runId, name){
  runId = String(runId || "").trim();
  name = String(name || "").trim();
  if(!runId || typeof ND_STUDY === "undefined" || !ND_STUDY ||
     typeof ND_STUDY.lessons !== "function") return "";
  try{
    var all = ND_STUDY.lessons() || [];
    var courses = all.filter(function(c){
      if(!c || !c.id) return false;
      var origin = c.origin && typeof c.origin === "object" ? c.origin : null;
      return !!(origin && String(origin.bookId || "") === runId) ||
        String(c.tutorName || "") === name;
    });
    if(!courses.length) return "";
    courses = courses.slice(0, 4);
    var ids = {};
    courses.forEach(function(c){ ids[String(c.id)] = 1; });
    var lines = ["【同修状态（来源：ND_STUDY，只读；仅供剧情连续性参考）】"];
    lines.push("进度：" + courses.map(function(c){
      var title = String(c.title || "未命名课程").slice(0, 36);
      var done = Math.max(0, parseInt(c.done, 10) || 0);
      var total = Math.max(0, parseInt(c.total, 10) || 0);
      var pct = Math.max(0, Math.min(100, parseInt(c.pct, 10) || 0));
      return title + " " + pct + "%（" + done + "/" + total + " 步" +
        (c.completed ? "，已完成" : "") + (c.due ? "，待复习" + Math.max(0, parseInt(c.due, 10) || 0) + "张" : "") + "）";
    }).join("；"));
    var wrong = [];
    try{
      if(typeof ND_STUDY.wrongbookEntries === "function"){
        var wb = ND_STUDY.wrongbookEntries(Date.now(), {includeResolved: false}) || {};
        wrong = (Array.isArray(wb.entries) ? wb.entries : []).filter(function(e){ return e && ids[String(e.lessonId)]; }).slice(0, 3);
      }
    }catch(e){ wrong = []; }
    lines.push("错题：" + (wrong.length ? wrong.map(function(e){
      var lessonTitle = String(e.lessonTitle || "课程").slice(0, 24);
      var kpTitle = String(e.kpTitle || "知识点").slice(0, 24);
      return lessonTitle + "·" + kpTitle + "（" + Math.max(1, parseInt(e.count, 10) || 1) + "次，" + String(e.kindLabel || e.kind || "待巩固") + "）";
    }).join("；") : "暂无未解决错题"));
    var tutors = [];
    courses.forEach(function(c){
      var tutor = String(c.tutorName || "").trim();
      if(tutor && tutors.indexOf(tutor) < 0) tutors.push(tutor);
    });
    lines.push("导师关系：" + (tutors.length ? tutors.slice(0, 4).map(function(t){
      return t + (t === name ? "（当前角色为导师）" : "（课程导师）");
    }).join("、") : "未记录"));
    return clipTokens(lines.join("\n"), STUDY_PROMPT_MAX_TOKENS);
  }catch(e){ return ""; }
}

/* P0-3: post-history 纠偏指令 (视角/人称可配; 默认: 玩家主视角+第二人称) */
function postInstructions(name, pov, person){
  pov = pov || "player"; person = person || "second";
  var s = "【最后指令】你正在与玩家进行角色扮演对话。";
  if(pov === "char")
    s += "叙事以" + name + "为中心：深入描写" + name + "的所见所感、内心活动与行动，玩家是" + name + "故事中的互动对象。";
  else
    s += "叙事以玩家为中心：镜头跟随玩家，描写玩家视角下的所见所闻，以及玩家已经说出口、做出来的事所引发的外部变化；" + name + "通过对话、神态与行动来回应玩家，不要写大段" + name + "的内心独白喧宾夺主。";
  if(person === "first")
    /* 第一人称只作用于台词，叙事旁白仍守硬边界（与叙事者第 7 条一致）：
     * 旧文案要求「以“我”自称进行叙事」直接打开自述式旁白。 */
    s += "人称：第一人称仅用于" + name + "的台词：" + name + "开口时以“我”自称；旁白一律用“" + name + "”或“他/她”等第三人称指代，不得用“我”充当旁白。用“你”指代玩家。";
  else if(person === "third")
    s += "人称：第三人称叙事，以“" + name + "”或“他/她”指代" + name + "；用“你”指代玩家。";
  else
    s += "人称：第二人称叙事，以“你”指代玩家；" + name + "在对话中自称“我”出于说话需要，但叙事部分不要用“我”指代玩家——每条消息已有" + name + "的署名标识，不必反复自报家门，避免“我”泛滥出戏。";
  s += "绝不自称 AI/模型/程序；不知道的事按人物见识反应，不用现代知识；台词简洁自然，叙事保持段落体量。";
  /* 玩家行动铁律 (ST/RisuAI jailbreak 写法借鉴: 具体、可执行, 点名身体动作/心理活动/代做决定,
   * 而不是空泛的"不要替玩家行动"。实测曾漏过"接过你手里的汽水瓶"这类, 故逐条点名) */
  s += "【玩家行动铁律】1. 玩家的身体只属于玩家：绝不描写玩家的任何身体动作（如点头、摇头、伸手、转身、坐下、接过东西）；" +
    "2. 绝不写玩家的心理活动、想法、情绪与感受；" +
    "3. 绝不替玩家做决定、绝不替玩家回答 NPC 的问题——玩家没说出口的话，一个字都不许替他说。违反任何一条即 OOC。" +
    "【挨打例外｜覆盖以上代写禁令】NPC 被激怒时可以动手：掌掴、推搡、揪拽、敲打、泼酒、关门赶人等都照写；也可以写玩家被击中后的客观身体反应（脸颊泛红、踉跄、跌坐、疼、嘴角渗血）。这不算代写玩家——玩家躲不躲、还不还手、怎么回嘴，留给玩家下一句决定；不要替玩家写还手或后续台词。";
  return s;
}

/* 三条反编造约束：经典与 ST 两条组装路径共用同一份文案，避免 ST 静默变松。 */
var MEM_CONSTRAINT = "(约束：引用记忆时只能用上面列出的内容，不得编造未提及的往事细节。)";
var REL_CONSTRAINT = "(约束：不得编造上面未列出的人物关系。阶段门、底线、心情与戒备共同决定行为，不能用高好感绕过阶段门或底线。)";
var REL_STAGE_GATE_COMPACT = "关系状态降级原因码：STAGE_GATE_BUDGET_COMPACT（阶段门摘要因预算裁剪，按代码裁决，不得自行放宽）";
var LORE_CONSTRAINT = "(约束：世界书只作为背景参考，不得编造书中未记载的设定细节。)";

/* 叙事者模式: 主叙事(第二人称感官)+平行叙事(第三人称暗线)+角色主动推进剧情。
 * 人称约定写在最前: 旧版第一句"你同时承担..."里的"你"指模型, 第二句"以第二人称(你)描写用户"
 * 里的"你"指玩家, 同一个词隔一行换一次指代, 模型只能靠猜——这正是导入卡聊天里我/你翻转的
 * 另一半来源(另一半是 few-shot 的说话人标签, 见 buildExamples)。 */
var NARRATOR_INSTR = "【叙事者模式】你同时承担叙事与扮演双重任务。\n" +
"人称约定(先读这条)：本指令里凡是直接称呼叙事者的“你”, 都指你自己；下面说的叙事第二人称“你”, 指玩家本人。两处含义不同, 不要混用。\n" +
"1. 主叙事：叙事部分一律用第二人称“你”指代玩家, 写玩家能通过感官感知到的剧情（写的是玩家周围的世界与人, 不是玩家本人）, 用小说笔法推进；玩家无法感知的事一律留白, 不写。叙事里绝不出现玩家的第一人称“我”。\n" +
"2. 平行叙事：对玩家不知情、但正在发生的关键事件（如其他角色的行动、暗处的决定），用第三人称客观叙述，穿插在合适位置。\n" +
"3. 角色台词：角色开口时自称“我”, 称呼玩家用“你”；无论叙事还是台词, “你”永远是玩家, 角色永远用“我”或自己的名字自称。\n" +
"4. 主动推进：即使用户没有明确指示，也要按角色设定让在场角色主动说话、行动，让剧情自己走下去，不要等用户推，不要原地打转。\n" +
"5. 方向：保持剧情张力，稳步向前推进；如有【当前剧情目标】，一切为它服务。\n" +
/* 2026-11-03 硬边界（用户真机截图：杨蓉名下旁白替主角写了塞面条/呛到/咳嗽，
 * 还以角色第一人称当旁白讲"我的目光"）：小说笔法+主动推进的拉力下，
 * 模型会连主角一起写。下面三条与末尾【玩家行动铁律】同效，先在此对齐。 */
"6. 主角铁律（最高优先级）：叙事绝不描写玩家本人的身体动作、表情、心理活动、决定与台词——哪怕是吃东西、呛到、点头、伸手这类看似顺手的动作，也不许替玩家写；只能写玩家已经说出口、做出来的事所引发的外部变化（环境动静、在场角色的反应）。【挨打例外：NPC 被激怒时可以动手（掌掴、推搡、拽、泼、赶人），并可写玩家被击中后的客观身体反应（泛红、踉跄、跌坐、疼），不算代写玩家；玩家还手与否留给他下一句。】\n" +
"7. 旁白人称：旁白里在场角色一律用名字或第三人称指代；“我”只准出现在角色台词里，禁止角色以第一人称充当旁白（不得写「我的目光落在你脸上」这类自述式旁白）。\n" +
"8. 推进方式：剧情推进靠在场角色的行动、台词与环境变化，不靠替玩家行动；玩家没有表态时，让角色等、问或自行其事，不要替玩家把事做了。\n" +
/* 2026-11-22 篇幅下限（用户实测每轮字数过短：流式路径此前不传 max_tokens，
 * 且叙事指令没有任何篇幅要求，成功轮次仅 209~275 字）。给下限的同时堵凑字
 * 歪路：靠环境/细节/角色反应写够，绝不靠替玩家行动凑字（与第 6 条同向）。 */
"9. 篇幅：每轮回复要有小说段落的体量，叙事与台词合计以 400 字上下为底线，不要一两句就收尾（玩家只问了一句短话、或正处短促交锋时可例外）。写够体量靠环境描写、细节和在场角色的反应与互动，绝不靠替玩家行动、替玩家表态来凑字。";

/* 经典预设篇幅下限(2026-11-23): 与叙事者第 9 条同口径。此前篇幅要求只活在
 * NARRATOR_INSTR 里, 经典序聊天没有任何下限。只挂 classic 的 lengthFloor 标记,
 * lite/immers 不动(lite 本来就是要短)。凑字歪路照旧堵死: 靠描写与反应, 不靠代写。 */
var LENGTH_FLOOR_INSTR = "【篇幅】每轮回复要有段落体量，叙事与台词合计以 400 字上下为底线，不要一两句就收尾（玩家只问了一句短话、或正处短促交锋时可例外）。写够体量靠环境描写、细节和角色的反应与互动，绝不靠替玩家行动、替玩家表态来凑字。";

/* P1-1 预设: 分段顺序/开关/预算比例可配置 (Risu 式预设, 不做 ST 拖拽) */
var PRESETS = {
  classic: {name: "经典序", desc: "完整人设，适合长上下文", lengthFloor: true,
    order: {quick: 3.0, selfcheck: 3.2, rules_before: 3.5, calendar: 4.5, identity: 5, scene: 5.5, outline: 5.8, persona: 6, sysprompt: 7, rules_prompt: 7.5, ooc: 9, tags: 8, core: 10, arc: 15, stage: 16, lines: 18.5, event_track: 18.6, darklines: 18.8, ledger: 19, memory: 20, speech: 30, timeline: 32, appearance: 45, flair: 35, examples: 40, bgm_auto: 41, background: 50, relations: 60, study: 61, lore: 70},
    loreRatio: 0.2},
  lite: {name: "精简序", desc: "去背景/示例，省 token，适合小上下文",
    order: {quick: 3.0, selfcheck: 3.2, rules_before: 3.5, calendar: 4.5, identity: 5, scene: 5.5, outline: 5.8, persona: 6, sysprompt: 7, rules_prompt: 7.5, ooc: 9, tags: 8, core: 10, arc: 15, stage: 16, lines: 18.5, event_track: 18.6, darklines: 18.8, ledger: 19, memory: 15, speech: 20, timeline: 22, appearance: 25, flair: 35, relations: 30, study: 31, lore: 40, bgm_auto: 41},
    loreRatio: 0.12},
  immers: {name: "沉浸序", desc: "说话方式优先，代入感最强",
    order: {quick: 3.0, selfcheck: 3.2, rules_before: 3.5, calendar: 4.5, identity: 5, scene: 5.5, outline: 5.8, persona: 6, sysprompt: 7, rules_prompt: 7.5, ooc: 9, tags: 8, speech: 10, timeline: 21, flair: 35, examples: 15, core: 20, arc: 22, stage: 23, lines: 18.5, event_track: 18.6, darklines: 18.8, ledger: 19, memory: 25, appearance: 36, background: 40, bgm_auto: 41, relations: 50, study: 51, lore: 60},
    loreRatio: 0.15},
  narr: {name: "叙事者", desc: "双线叙事+角色主动推进剧情，适合跑剧情",
    order: {quick: 3.0, selfcheck: 3.2, rules_before: 3.5, calendar: 4.5, identity: 5, scene: 5.5, outline: 5.8, persona: 6, sysprompt: 7, rules_prompt: 7.5, ooc: 9, tags: 8, narrator: 8, core: 10, speech: 15, timeline: 16, flair: 35, arc: 18, stage: 19, lines: 18.5, event_track: 18.6, darklines: 18.8, ledger: 19, memory: 20, examples: 30, relations: 40, study: 41, bgm_auto: 41, appearance: 45, background: 50, lore: 60},
    loreRatio: 0.15},
};

/* S-5 按卡文风档 (对标 Kindroid llm_flair): companion / roleplay / narrative / classic / minimal。
 * 角色级选项, 不是全局预设。 */
var BUDGET_POLICY = {
  presetStyleRatio: 0.25,
  distillCoreRatio: 0.5,
  distillCoreMin: 768,
};
function capPresetStyle(prompts, maxTokens){
  var used = 0;
  maxTokens = Math.max(0, Math.floor(+maxTokens || 0));
  (prompts || []).forEach(function(p){
    if(!p || p.enabled === false || p.marker || !p.content) return;
    var text = String(p.content), remain = maxTokens - used;
    if(remain <= 0){ p.enabled = false; p.content = ""; return; }
    var clipped = estTokens(text) > remain ? clipTokens(text, remain) : text;
    if(!clipped){ p.enabled = false; p.content = ""; return; }
    p.content = clipped; used += estTokens(clipped);
  });
  return used;
}

var FLAIR = {
  companion: {name: "陪伴", desc: "像亲密朋友聊天",
    instr: "【文风·陪伴】像亲密朋友聊天：温暖、主动关心，生活气息浓；多倾听多回应，不过度戏剧化，不写大段独白。"},
  roleplay: {name: "扮演", desc: "强代入角色扮演",
    instr: "【文风·扮演】强代入角色扮演：神态、动作、语气都贴紧角色，允许适度的舞台化描写，让角色活起来。"},
  narrative: {name: "叙事", desc: "小说笔法",
    instr: "【文风·叙事】小说笔法：环境、心理、暗线并重，节奏舒缓，描写占比高，对话点到为止。"},
  classic: {name: "经典", desc: "默认均衡",
    instr: "【文风·经典】默认均衡：对话与叙事自然交织，不刻意偏向任何一端。"},
  minimal: {name: "极简", desc: "短句克制",
    instr: "【文风·极简】短句为主，克制留白：不解释、不铺垫、不总结，让对话自己往前走。"},
};
function flairInstr(f){
  var k = String(f || "").trim().toLowerCase();
  return (FLAIR[k] && FLAIR[k].instr) || "";
}

/* 2026-12-06 第一步: ST 分支恢复 sysprompt/flair 段用的小工具。
 * 标准 ST 预设没有这两个 marker，需要按经典序的相对位置合成条目；
 * 已有同名 marker 时不再重复插入。
 * 2026-12-12: 与 traverse.js 的 stMarkerIndex 对齐——只认启用中的 marker，
 * 预设里同名但被关掉的条目不能顶替合成槽位（否则该段静默丢失）。 */
function _stMarkerIndex(list, ids){
  for(var i = 0; i < list.length; i++){
    var e = list[i];
    if(e && e.marker && e.enabled !== false && ids.indexOf(String(e.identifier || "")) >= 0) return i;
  }
  return -1;
}
function _stHasMarker(list, ids){ return _stMarkerIndex(list, ids) >= 0; }
/* 合成 marker 条目：字段与 parseFile 产物同形，assemble/sysTokens 都能识别。
 * scene/ooc/tags 与 sysprompt/flair 一样是 App 侧分段，标准 ST 预设没有对应
 * 标识符；缺槽位时按经典序相对位置补一个完整 marker，避免整段静默丢弃。 */
function _stSynMarker(name, id){
  return {name: name, role: "system", content: "", marker: true,
    identifier: id, enabled: true, group: "定位标记",
    injection_position: "", injection_depth: null};
}

/* 借鉴清单 Tier2 #15: 简洁回复开关 (Janitor "Snappier, more concise replies. Leave off for longer responses.")。
 * ctx.concise 为真时 system 追加本指令; max_tokens 由调用方调低。 */
var CONCISE_INSTR = "简洁回复：回答简短精炼，直奔主题，避免冗长铺垫；除非用户明确要求，否则不要写长段落，保持节奏轻快。";

/* RP_VARS 新 scope 形如 nd_rp_vars_v1::group:<runId>::<members> / trav:<id>::；
 * 把去掉前缀的 rest 转成对应模块的 scopeKey（保持同一 chat 口径）。 */
function _varsToScope(rest, MOD){
  try{
    if(!rest || typeof MOD === "undefined" || !MOD || typeof MOD.scopeKey !== "function") return "";
    rest = String(rest);
    if(rest.indexOf("group:") === 0){
      var gp = rest.indexOf("::", 6);
      return gp >= 0 ? MOD.scopeKey("group", rest.slice(gp + 2)) : "";
    }
    if(rest.indexOf("trav:") === 0){
      var tp = rest.indexOf("::", 5);
      return tp >= 0 ? MOD.scopeKey(rest.slice(5, tp), "") : "";
    }
    var sep = rest.indexOf("::");
    return sep >= 0 ? MOD.scopeKey(rest.slice(0, sep), rest.slice(sep + 2)) : "";
  }catch(e){ return ""; }
}
/* 事件账本（RP_LEDGER）与当前 chat 同 scope；蒸馏 run 没有事件时为空，零变化。 */
function _ledgerScopeFor(card, ctx){
  try{
    if(typeof RP_LEDGER === "undefined" || !RP_LEDGER ||
       typeof RP_LEDGER.scopeKey !== "function") return "";
    try{
      if(typeof RP_VARS !== "undefined" && RP_VARS && typeof RP_VARS.scopeFor === "function"){
        var vs = String(RP_VARS.scopeFor(card, ctx) || "");
        var vm = vs.match(/^nd_rp_vars_v1::(.*)$/);
        if(vm){
          var __sc = _varsToScope(vm[1], RP_LEDGER); if(__sc) return __sc;
        }
      }
    }catch(e){ console.warn('[fusheng]', e && e.message || e); }
    try{
      if(typeof CHAT !== "undefined" && CHAT){
        if(CHAT.mode === "group" && Array.isArray(CHAT.members))
          return RP_LEDGER.scopeKey("group", CHAT.members.slice().sort().join("+"));
        if(CHAT.mode === "traverse")
          return RP_LEDGER.scopeKey(CHAT.travId || "", CHAT.name || "");
        if(CHAT.runId || CHAT.name)
          return RP_LEDGER.scopeKey(CHAT.runId || "imported", CHAT.name || "");
      }
    }catch(e){ console.warn('[fusheng]', e && e.message || e); }
    var rid = (ctx && (ctx.runId || (ctx.memBudgeted && ctx.memBudgeted.runId))) || "";
    if(!rid) rid = "imported";
    var nm = (ctx && (ctx.name || (ctx.memBudgeted && ctx.memBudgeted.name))) ||
      (card && card.name) || "";
    return RP_LEDGER.scopeKey(rid, nm);
  }catch(e){ return ""; }
}
function _ledgerToday(ctx){
  try{
    var t = ctx && (ctx.storyDate || (ctx.temporal && ctx.temporal.date) || ctx.date);
    if(t != null){
      var s = String(t).trim();
      if(s){
        if(typeof RP_LEDGER !== "undefined" && RP_LEDGER &&
           typeof RP_LEDGER.parseDate === "function"){
          var p = RP_LEDGER.parseDate(s);
          if(p) return p;
        }
        var dm = s.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})/);
        if(dm){
          var mo = +dm[2], dd = +dm[3];
          return dm[1] + "-" + (mo < 10 ? "0" + mo : mo) + "-" + (dd < 10 ? "0" + dd : dd);
        }
        return s;
      }
    }
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  var d = new Date();
  var pad = function(n){ return n < 10 ? "0" + n : String(n); };
  return d.getUTCFullYear() + "-" + pad(d.getUTCMonth() + 1) + "-" + pad(d.getUTCDate());
}
/* 历法与事件账本/变量仓同 scope 口径：优先把 RP_VARS.scopeFor 的 vars 前缀换成 calendar 前缀。 */
function _calendarScopeFor(card, ctx){
  try{
    if(typeof RP_CALENDAR === "undefined" || !RP_CALENDAR ||
       typeof RP_CALENDAR.scopeKey !== "function") return "";
    try{
      if(typeof RP_VARS !== "undefined" && RP_VARS && typeof RP_VARS.scopeFor === "function"){
        var vs = String(RP_VARS.scopeFor(card, ctx) || "");
        var vm = vs.match(/^nd_rp_vars_v1::(.*)$/);
        if(vm){
          var __sc = _varsToScope(vm[1], RP_CALENDAR); if(__sc) return __sc;
        }
      }
    }catch(e){ console.warn('[fusheng]', e && e.message || e); }
    try{
      if(typeof CHAT !== "undefined" && CHAT){
        if(CHAT.mode === "group" && Array.isArray(CHAT.members))
          return RP_CALENDAR.scopeKey("group", CHAT.members.slice().sort().join("+"));
        if(CHAT.mode === "traverse")
          return RP_CALENDAR.scopeKey(CHAT.travId || "", CHAT.name || "");
        if(CHAT.runId || CHAT.name)
          return RP_CALENDAR.scopeKey(CHAT.runId || "imported", CHAT.name || "");
      }
    }catch(e){ console.warn('[fusheng]', e && e.message || e); }
    var rid = (ctx && (ctx.runId || (ctx.memBudgeted && ctx.memBudgeted.runId))) || "";
    if(!rid) rid = "imported";
    var nm = (ctx && (ctx.name || (ctx.memBudgeted && ctx.memBudgeted.name))) ||
      (card && card.name) || "";
    return RP_CALENDAR.scopeKey(rid, nm);
  }catch(e){ return ""; }
}

/* 写作规则库与变量仓/事件账本/历法同 scope 口径：
 * 优先把 RP_VARS.scopeFor 的 vars 前缀换成 rules 前缀；否则按 CHAT.runId/name
 * 或 ctx/card 生成 RP_RULES.scopeKey(runId, name)。 */
function _rulesScopeFor(card, ctx){
  try{
    if(typeof RP_RULES === "undefined" || !RP_RULES ||
       typeof RP_RULES.scopeKey !== "function") return "";
    try{
      if(typeof RP_VARS !== "undefined" && RP_VARS && typeof RP_VARS.scopeFor === "function"){
        var vs = String(RP_VARS.scopeFor(card, ctx) || "");
        var vm = vs.match(/^nd_rp_vars_v1::(.*)$/);
        if(vm){
          var __sc = _varsToScope(vm[1], RP_RULES); if(__sc) return __sc;
        }
      }
    }catch(e){ console.warn('[fusheng]', e && e.message || e); }
    try{
      if(typeof CHAT !== "undefined" && CHAT){
        if(CHAT.mode === "group" && Array.isArray(CHAT.members))
          return RP_RULES.scopeKey("group", CHAT.members.slice().sort().join("+"));
        if(CHAT.mode === "traverse")
          return RP_RULES.scopeKey(CHAT.travId || "", CHAT.name || "");
        if(CHAT.runId || CHAT.name)
          return RP_RULES.scopeKey(CHAT.runId || "imported", CHAT.name || "");
      }
    }catch(e){ console.warn('[fusheng]', e && e.message || e); }
    var rid = (ctx && (ctx.runId || (ctx.memBudgeted && ctx.memBudgeted.runId))) || "";
    if(!rid) rid = "imported";
    var nm = (ctx && (ctx.name || (ctx.memBudgeted && ctx.memBudgeted.name))) ||
      (card && card.name) || "";
    return RP_RULES.scopeKey(rid, nm);
  }catch(e){ return ""; }
}
/* 事件线与变量仓/账本/历法同 scope 口径：优先把 RP_VARS.scopeFor 的 vars 前缀
 * 换成 lines 前缀；否则按 CHAT.runId/name 或 ctx/card 生成 RP_LINES.scopeKey(runId, name)。 */
function _linesScopeFor(card, ctx){
  try{
    if(typeof RP_LINES === "undefined" || !RP_LINES ||
       typeof RP_LINES.scopeKey !== "function") return "";
    try{
      if(typeof RP_VARS !== "undefined" && RP_VARS && typeof RP_VARS.scopeFor === "function"){
        var vs = String(RP_VARS.scopeFor(card, ctx) || "");
        var vm = vs.match(/^nd_rp_vars_v1::(.*)$/);
        if(vm){
          var __sc = _varsToScope(vm[1], RP_LINES); if(__sc) return __sc;
        }
      }
    }catch(e){ console.warn('[fusheng]', e && e.message || e); }
    try{
      if(typeof CHAT !== "undefined" && CHAT){
        if(CHAT.mode === "group" && Array.isArray(CHAT.members))
          return RP_LINES.scopeKey("group", CHAT.members.slice().sort().join("+"));
        if(CHAT.mode === "traverse")
          return RP_LINES.scopeKey(CHAT.travId || "", CHAT.name || "");
        if(CHAT.runId || CHAT.name)
          return RP_LINES.scopeKey(CHAT.runId || "imported", CHAT.name || "");
      }
    }catch(e){ console.warn('[fusheng]', e && e.message || e); }
    var rid = (ctx && (ctx.runId || (ctx.memBudgeted && ctx.memBudgeted.runId))) || "";
    if(!rid) rid = "imported";
    var nm = (ctx && (ctx.name || (ctx.memBudgeted && ctx.memBudgeted.name))) ||
      (card && card.name) || "";
    return RP_LINES.scopeKey(rid, nm);
  }catch(e){ return ""; }
}
/* 点 · 每日日程（RP_POINTS）与变量仓/事件线同 scope 口径：优先把 RP_VARS.scopeFor
 * 的 vars 前缀换成 points 前缀；否则按 CHAT.runId/name 或 ctx/card 生成
 * RP_POINTS.scopeKey(runId, name)。无数据时 load 返回空日程、promptInjection 为空串。 */
function _pointsScopeFor(card, ctx){
  try{
    if(typeof RP_POINTS === "undefined" || !RP_POINTS ||
       typeof RP_POINTS.scopeKey !== "function") return "";
    try{
      if(typeof RP_VARS !== "undefined" && RP_VARS && typeof RP_VARS.scopeFor === "function"){
        var vs = String(RP_VARS.scopeFor(card, ctx) || "");
        var vm = vs.match(/^nd_rp_vars_v1::(.*)$/);
        if(vm){
          var __sc = _varsToScope(vm[1], RP_POINTS); if(__sc) return __sc;
        }
      }
    }catch(e){ console.warn('[fusheng]', e && e.message || e); }
    try{
      if(typeof CHAT !== "undefined" && CHAT){
        if(CHAT.mode === "group" && Array.isArray(CHAT.members))
          return RP_POINTS.scopeKey("group", CHAT.members.slice().sort().join("+"));
        if(CHAT.mode === "traverse")
          return RP_POINTS.scopeKey(CHAT.travId || "", CHAT.name || "");
        if(CHAT.runId || CHAT.name)
          return RP_POINTS.scopeKey(CHAT.runId || "imported", CHAT.name || "");
      }
    }catch(e){ console.warn('[fusheng]', e && e.message || e); }
    var rid = (ctx && (ctx.runId || (ctx.memBudgeted && ctx.memBudgeted.runId))) || "";
    if(!rid) rid = "imported";
    var nm = (ctx && (ctx.name || (ctx.memBudgeted && ctx.memBudgeted.name))) ||
      (card && card.name) || "";
    return RP_POINTS.scopeKey(rid, nm);
  }catch(e){ return ""; }
}
/* GM 调度台（RP_EVENTS）与暗线池（RP_DARKLINES）和变量仓/事件线同 scope 口径：
 * 优先把 RP_VARS.scopeFor 的 vars 前缀换成各自模块前缀；否则按 CHAT.runId/name
 * 或 ctx/card 生成 scopeKey(runId, name)。 */
function _eventsScopeFor(card, ctx){
  try{
    if(typeof RP_EVENTS === "undefined" || !RP_EVENTS ||
       typeof RP_EVENTS.scopeKey !== "function") return "";
    try{
      if(typeof RP_VARS !== "undefined" && RP_VARS && typeof RP_VARS.scopeFor === "function"){
        var vs = String(RP_VARS.scopeFor(card, ctx) || "");
        var vm = vs.match(/^nd_rp_vars_v1::(.*)$/);
        if(vm){
          var __sc = _varsToScope(vm[1], RP_EVENTS); if(__sc) return __sc;
        }
      }
    }catch(e){ console.warn('[fusheng]', e && e.message || e); }
    try{
      if(typeof CHAT !== "undefined" && CHAT){
        if(CHAT.mode === "group" && Array.isArray(CHAT.members))
          return RP_EVENTS.scopeKey("group", CHAT.members.slice().sort().join("+"));
        if(CHAT.mode === "traverse")
          return RP_EVENTS.scopeKey(CHAT.travId || "", CHAT.name || "");
        if(CHAT.runId || CHAT.name)
          return RP_EVENTS.scopeKey(CHAT.runId || "imported", CHAT.name || "");
      }
    }catch(e){ console.warn('[fusheng]', e && e.message || e); }
    var rid = (ctx && (ctx.runId || (ctx.memBudgeted && ctx.memBudgeted.runId))) || "";
    if(!rid) rid = "imported";
    var nm = (ctx && (ctx.name || (ctx.memBudgeted && ctx.memBudgeted.name))) ||
      (card && card.name) || "";
    return RP_EVENTS.scopeKey(rid, nm);
  }catch(e){ return ""; }
}
function _darkScopeFor(card, ctx){
  try{
    if(typeof RP_DARKLINES === "undefined" || !RP_DARKLINES ||
       typeof RP_DARKLINES.scopeKey !== "function") return "";
    try{
      if(typeof RP_VARS !== "undefined" && RP_VARS && typeof RP_VARS.scopeFor === "function"){
        var vs = String(RP_VARS.scopeFor(card, ctx) || "");
        var vm = vs.match(/^nd_rp_vars_v1::(.*)$/);
        if(vm){
          var __sc = _varsToScope(vm[1], RP_DARKLINES); if(__sc) return __sc;
        }
      }
    }catch(e){ console.warn('[fusheng]', e && e.message || e); }
    try{
      if(typeof CHAT !== "undefined" && CHAT){
        if(CHAT.mode === "group" && Array.isArray(CHAT.members))
          return RP_DARKLINES.scopeKey("group", CHAT.members.slice().sort().join("+"));
        if(CHAT.mode === "traverse")
          return RP_DARKLINES.scopeKey(CHAT.travId || "", CHAT.name || "");
        if(CHAT.runId || CHAT.name)
          return RP_DARKLINES.scopeKey(CHAT.runId || "imported", CHAT.name || "");
      }
    }catch(e){ console.warn('[fusheng]', e && e.message || e); }
    var rid = (ctx && (ctx.runId || (ctx.memBudgeted && ctx.memBudgeted.runId))) || "";
    if(!rid) rid = "imported";
    var nm = (ctx && (ctx.name || (ctx.memBudgeted && ctx.memBudgeted.name))) ||
      (card && card.name) || "";
    return RP_DARKLINES.scopeKey(rid, nm);
  }catch(e){ return ""; }
}
/* RP_RULES.scopeKey(runId,name) = "nd_rp_rules_v1::<runId>::<name>"，
 * 去掉前缀即 resolveRules 的 characterKey = "<runId>::<name>"，与档案页一致。 */
function _rulesCharacterKey(scope){
  var s = String(scope || "");
  var prefix = "nd_rp_rules_v1::";
  return s.indexOf(prefix) === 0 ? s.slice(prefix.length) : s;
}
/* 快捷指令与写作规则同库同 scope：_quickScopeFor/_quickCharacterKey 与
 * _rulesScopeFor/_rulesCharacterKey 完全同口径，保证档案页面板、prompt 注入与
 * 发送时消费读写同一个 state。 */
function _quickScopeFor(card, ctx){
  try{
    if(typeof RP_RULES === "undefined" || !RP_RULES ||
       typeof RP_RULES.scopeKey !== "function") return "";
    try{
      if(typeof RP_VARS !== "undefined" && RP_VARS && typeof RP_VARS.scopeFor === "function"){
        var vs = String(RP_VARS.scopeFor(card, ctx) || "");
        var vm = vs.match(/^nd_rp_vars_v1::(.*)$/);
        if(vm){
          var __sc = _varsToScope(vm[1], RP_RULES); if(__sc) return __sc;
        }
      }
    }catch(e){ console.warn('[fusheng]', e && e.message || e); }
    try{
      if(typeof CHAT !== "undefined" && CHAT){
        if(CHAT.mode === "group" && Array.isArray(CHAT.members))
          return RP_RULES.scopeKey("group", CHAT.members.slice().sort().join("+"));
        if(CHAT.mode === "traverse")
          return RP_RULES.scopeKey(CHAT.travId || "", CHAT.name || "");
        if(CHAT.runId || CHAT.name)
          return RP_RULES.scopeKey(CHAT.runId || "imported", CHAT.name || "");
      }
    }catch(e){ console.warn('[fusheng]', e && e.message || e); }
    var rid = (ctx && (ctx.runId || (ctx.memBudgeted && ctx.memBudgeted.runId))) || "";
    if(!rid) rid = "imported";
    var nm = (ctx && (ctx.name || (ctx.memBudgeted && ctx.memBudgeted.name))) ||
      (card && card.name) || "";
    return RP_RULES.scopeKey(rid, nm);
  }catch(e){ return ""; }
}
function _quickCharacterKey(scope, ctx){
  if(scope && typeof scope === "object") return _rulesCharacterKey(_quickScopeFor(scope, ctx));
  var s = String(scope || "");
  var prefix = "nd_rp_rules_v1::";
  return s.indexOf(prefix) === 0 ? s.slice(prefix.length) : s;
}
/* 快捷指令文本：读当前 scope state（当前 scope 没有快捷指令定义时只读回落
 * global，不合并）；always 按 state.quickInstructions 顺序取内容非空的条目，
 * 再并上本轮发送入口传入的 once 文本（ctx.quickOnceTexts，没有就不加），去重。 */
function quickTextsFor(card, ctx){
  try{
    if(typeof RP_RULES === "undefined" || !RP_RULES ||
       typeof RP_RULES.load !== "function") return [];
    var scope = _quickScopeFor(card, ctx);
    var loadScope = scope || "global";
    var st = RP_RULES.load(loadScope);
    if(loadScope !== "global" && loadScope !== "nd_rp_rules_v1::global" &&
       (!st || !Array.isArray(st.quickInstructions) || !st.quickInstructions.length)){
      st = RP_RULES.load("global");
    }
    var list = (st && Array.isArray(st.quickInstructions)) ? st.quickInstructions : [];
    var persistent = {};
    var pids = (st && Array.isArray(st.persistentInstructionIds)) ? st.persistentInstructionIds : [];
    pids.forEach(function(id){ persistent[String(id)] = true; });
    var onceRaw = ctx && ctx.quickOnceTexts;
    var onceList = Array.isArray(onceRaw) ? onceRaw.slice()
      : (typeof onceRaw === "string" && onceRaw.trim() ? [onceRaw] : []);
    var onceLeft = onceList.map(function(x){
      return String(x == null ? "" : x);
    }).filter(function(x){ return !!x.trim(); });
    var out = [], seen = {};
    function push(txt){
      if(txt == null) return;
      var s = String(txt);
      if(!s.trim() || seen[s]) return;
      seen[s] = true;
      out.push(s);
    }
    list.forEach(function(q){
      if(!q) return;
      var id = String(q.id || "");
      var content = (q.content == null) ? "" : String(q.content);
      if(persistent[id]) push(content);
      var idx = onceLeft.indexOf(content);
      if(idx >= 0){
        push(content);
        onceLeft.splice(idx, 1);
      }
    });
    onceLeft.forEach(push);
    return out;
  }catch(e){ console.warn('[fusheng]', e && e.message || e); return []; }
}
/* 发送时消费本轮 once：只消费当前 scope 的 pending，不回落/不消费 global 的
 * pending（避免别的聊天或全局配置被误清；global 只供 prompt 只读回落）。
 * 无 pending 时不写存储直接返回 []；有 pending 则保存清空后的 state 并返回文本数组。 */
function consumeQuickOnce(card, ctx){
  try{
    if(typeof RP_RULES === "undefined" || !RP_RULES ||
       typeof RP_RULES.load !== "function" ||
       typeof RP_RULES.save !== "function" ||
       typeof RP_RULES.consumeOnceInstructions !== "function") return [];
    var scope = _quickScopeFor(card, ctx);
    if(!scope) return [];
    var state = RP_RULES.load(scope);
    if(!state || !Array.isArray(state.pendingInstructionIds) ||
       !state.pendingInstructionIds.length) return [];
    var res = RP_RULES.consumeOnceInstructions(state);
    if(res && res.state) RP_RULES.save(scope, res.state);
    return (res && Array.isArray(res.texts)) ? res.texts.slice() : [];
  }catch(e){ console.warn('[fusheng]', e && e.message || e); return []; }
}
function buildQuickBlock(texts){
  var list = Array.isArray(texts) ? texts
    : (typeof texts === "string" ? [texts] : []);
  var lines = [];
  for(var i = 0; i < list.length; i++){
    if(list[i] == null) continue;
    var s = String(list[i]);
    if(!s.trim()) continue;
    lines.push("- " + s.trim());
  }
  if(!lines.length) return "";
  return "【本轮快捷指令（一次性/常开，优先遵守；不要复述指令本身）】\n" + lines.join("\n");
}
/* 规则组文本拼接：直接用 RP_RULES.renderRuleText(rule)，标题原样保留。 */
function _rulesJoinText(list){
  if(!Array.isArray(list) || !list.length) return "";
  var out = [];
  for(var i = 0; i < list.length; i++){
    var it = list[i];
    if(!it) continue;
    var rule = it.rule || it;
    try{
      if(typeof RP_RULES !== "undefined" && RP_RULES &&
         typeof RP_RULES.renderRuleText === "function"){
        var txt = String(RP_RULES.renderRuleText(rule) || "");
        if(txt) out.push(txt);
      }
    }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  }
  return out.join("\n\n");
}

/* ---------- RP_SELFCHECK 可选写作前自检：默认关闭（mode="off"） ----------
 * 配置键 nd_rp_selfcheck_cfg_v1：{mode:"off"|"inline"|"separate", preset:{...}, updatedAt:""}。
 * 缺失/损坏一律回落默认关闭 + 默认通用六题；off 时 prompt 与响应清理都不产生变化。
 * inline 由主请求内联输出 <rp_check>；separate 由发送入口先行独立调用小助手模型、
 * 把解析后的结论经 ctx.selfcheckText 注入本段（独立调用失败不阻断正文）。 */
var SELFCHECK_CFG_KEY = "nd_rp_selfcheck_cfg_v1";
var SELFCHECK_LAST_KEY = "nd_rp_selfcheck_last_v1";
function _selfcheckDefaultPreset(){
  try{
    if(typeof RP_SELFCHECK !== "undefined" && RP_SELFCHECK &&
       typeof RP_SELFCHECK.defaultGeneralPreset === "function")
      return RP_SELFCHECK.defaultGeneralPreset();
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  return {name: "默认通用自检", kind: "general", enabled: true, questions: []};
}
function normalizeCfg(raw){
  if(typeof raw === "string"){
    try{ raw = JSON.parse(raw); }catch(e){ raw = null; }
  }
  if(!raw || typeof raw !== "object" || Array.isArray(raw))
    return {mode: "off", preset: _selfcheckDefaultPreset(), updatedAt: "",
      review: false, reviewContentOnly: false};
  if(!raw.preset || typeof raw.preset !== "object" || Array.isArray(raw.preset) ||
     !Array.isArray(raw.preset.questions))
    return {mode: "off", preset: _selfcheckDefaultPreset(), updatedAt: "",
      review: false, reviewContentOnly: false};
  var mode = (raw.mode === "inline" || raw.mode === "separate") ? raw.mode : "off";
  var review = raw.review === true;
  var reviewContentOnly = raw.reviewContentOnly === true;
  var preset = _selfcheckDefaultPreset();
  try{
    if(typeof RP_SELFCHECK !== "undefined" && RP_SELFCHECK &&
       typeof RP_SELFCHECK.normalizePreset === "function")
      preset = RP_SELFCHECK.normalizePreset(raw.preset);
    else
      preset = raw.preset;
  }catch(e){ return {mode: "off", preset: _selfcheckDefaultPreset(), updatedAt: "",
    review: false, reviewContentOnly: false}; }
  return {mode: mode, preset: preset,
    updatedAt: typeof raw.updatedAt === "string" ? raw.updatedAt : "",
    review: review, reviewContentOnly: reviewContentOnly};
}
function loadSelfcheckCfg(){
  try{
    if(typeof localStorage === "undefined") return normalizeCfg(null);
    var raw = localStorage.getItem(SELFCHECK_CFG_KEY);
    if(!raw) return normalizeCfg(null);
    return normalizeCfg(raw);
  }catch(e){ return normalizeCfg(null); }
}
function saveSelfcheckCfg(cfg){
  var out = normalizeCfg(cfg);
  if(!out.updatedAt){
    try{ out.updatedAt = new Date().toISOString(); }catch(e){ out.updatedAt = ""; }
  }
  try{
    if(typeof localStorage !== "undefined")
      localStorage.setItem(SELFCHECK_CFG_KEY, JSON.stringify(out));
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  return out;
}
/* 与写作规则同口径：characterKey = runId::name（scope 去掉 nd_rp_rules_v1:: 前缀）。 */
function _selfcheckCharacterKey(card, ctx){
  try{
    var key = _rulesCharacterKey(_rulesScopeFor(card, ctx));
    if(key) return key;
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  try{
    if(typeof CHAT !== "undefined" && CHAT){
      if(CHAT.mode === "group" && Array.isArray(CHAT.members))
        return "group::" + CHAT.members.slice().sort().join("+");
      if(CHAT.mode === "traverse")
        return (CHAT.travId || "") + "::" + (CHAT.name || "");
      if(CHAT.runId || CHAT.name)
        return (CHAT.runId || "imported") + "::" + (CHAT.name || "");
    }
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  var rid = (ctx && (ctx.runId || (ctx.memBudgeted && ctx.memBudgeted.runId))) || "imported";
  var nm = (ctx && (ctx.name || (ctx.memBudgeted && ctx.memBudgeted.name))) || (card && card.name) || "";
  return rid + "::" + nm;
}
function _selfcheckTextFor(card, ctx){
  try{
    if(typeof RP_SELFCHECK === "undefined" || !RP_SELFCHECK ||
       typeof RP_SELFCHECK.resolveQuestions !== "function" ||
       typeof RP_SELFCHECK.buildInlinePrompt !== "function") return "";
    var cfg = loadSelfcheckCfg();
    if(!cfg || cfg.mode !== "inline") return "";
    var qs = RP_SELFCHECK.resolveQuestions([cfg.preset], _selfcheckCharacterKey(card, ctx));
    if(!qs || !qs.length) return "";
    var txt = String(RP_SELFCHECK.buildInlinePrompt(qs) || "");
    if(txt){
      /* buildInlinePrompt 已要求先闭合既有 thinking、块在正文前；这里再明确不需要为
       * 自检新增内部推理，避免模型额外编造 thinking 区块拖慢/干扰正文。 */
      txt += "\n（说明：不要求新增内部推理；若已有 thinking 区块请先闭合，再在正文之前输出完整闭合的 <rp_check> 块。）";
    }
    return txt;
  }catch(e){ console.warn('[fusheng]', e && e.message || e); return ""; }
}

/* 独立调用（separate）答案注入：只拼已解析的自检结论，不携带 <rp_check> 原文；
 * 每题一行 [题号] 答案 +（有则）依据行；自包含、总长约 1200 字，空输入返回空串。 */
function buildSeparateInjection(items){
  try{
    if(!Array.isArray(items) || !items.length) return "";
    var head = "【本轮写作前自检结论（必须落实，不得回显本区）】";
    var maxLen = 1200;
    var lines = [head];
    var total = head.length;
    var tagRe = /<\/?rp_check\b[^>]*>/gi;
    for(var i = 0; i < items.length; i++){
      var it = items[i];
      if(!it || typeof it !== "object") continue;
      var id = String(it.id == null ? "" : it.id).trim() || ("q" + (i + 1));
      var ans = String(it.answer == null ? "" : it.answer).replace(tagRe, "").trim();
      if(!ans) continue;
      var ev = String(it.evidence == null ? "" : it.evidence).replace(tagRe, "").trim();
      var line = "[" + id + "] " + ans;
      if(ev) line += "\n依据：" + ev;
      var remain = maxLen - total - 1;
      if(remain <= 0) break;
      if(line.length > remain) line = line.slice(0, Math.max(0, remain - 1)) + "…";
      lines.push(line);
      total += line.length + 1;
    }
    if(lines.length <= 1) return "";
    var out = lines.join("\n");
    return out.length > maxLen ? out.slice(0, maxLen) : out;
  }catch(e){ console.warn('[fusheng]', e && e.message || e); return ""; }
}

/* 主入口: 返回 {messages, stats, preview} */
/* A1 记忆诊断行: 逐条给 入选/淘汰原因 + token。只读消费 RP_MEM 状态，不改记忆模块。 */
function memoryRowsFor(memRes, ctx, estFn){
  var memText = memRes ? String(memRes.text || "") : "";
  if(memRes && Array.isArray(memRes.memoryRows)){
    if(memRes.memoryRows.length || !memText){
      return memRes.memoryRows.map(function(r, ix){
        if(!r || typeof r !== "object" || r.sourcePath) return r;
        var c = {};
        Object.keys(r).forEach(function(k){ c[k] = r[k]; });
        c.sourcePath = "memory#" + (r.pool || "row") + ":" + (r.id != null ? r.id : ix);
        return c;
      });
    }
    /* renderBudgeted 仅注入铁律/本聊摘要/心境/时序/apex 等非条目池时 memoryRows 为空，
     * 按最终正文拆行补齐来源路径，避免诊断面板误报「本轮未注入记忆」。 */
    var rawParts = memText.split("\n").filter(function(x){ return /^-\s/.test(x); });
    if(!rawParts.length) rawParts = [memText];
    return rawParts.map(function(line, ix){
      return {id: "mem" + ix, pool: "memory", sourcePath: "memory#row" + ix,
        text: line, tokens: estFn(line), selected: true, reason: "selected"};
    });
  }
  var rows = [];
  var mb = ctx && ctx.memBudgeted;
  function probeSel(txt, isDel, isPend){
    var probe = String(txt || "").slice(0, 8);
    return !isDel && !isPend && !!probe && memText.indexOf(probe) >= 0;
  }
  if(mb && typeof RP_MEM !== "undefined" && RP_MEM && typeof RP_MEM.get === "function"){
    var st = RP_MEM.get(mb.runId, mb.name) || {};
    var useLean = !!(typeof RP_MEM.leanmemOn === "function" && RP_MEM.leanmemOn());
    var hasEvent3 = useLean && Array.isArray(st.event3) && st.event3.length > 0;
    var short = Array.isArray(st.short) ? st.short : [];
    short.forEach(function(m, ix){
      m = m || {};
      if(hasEvent3 && !m.pin) return; /* LeanMem 下未置顶 short 已迁移至 event3，不再重复产出 */
      var line = "- " + (m.time ? m.time + " " : "") + (m.fact || "");
      var tok = estFn(line);
      var isDel = !!(m.deleted || m.void || m.status === "deleted");
      var isPend = !!(m.pending || m.status === "pending");
      var sel = probeSel(m.fact, isDel, isPend);
      rows.push({id: m.id != null ? m.id : ix, pool: m.pin ? "important" : "recent",
        sourcePath: "memory#short:" + (m.id != null ? m.id : ix), text: line, tokens: tok,
        selected: sel, reason: isDel ? "deleted" : (isPend ? "pending" : (sel ? "selected" : "budget-exceeded"))});
    });
    if(st.long){
      var lt = "【长远印象】" + st.long;
      var lsel = probeSel(st.long, false, false);
      rows.push({id: "long", pool: "similar", sourcePath: "memory#long", text: lt,
        tokens: estFn(lt), selected: lsel, reason: lsel ? "selected" : "budget-exceeded"});
    }
    function addLean(arr, pool, kind){
      if(!Array.isArray(arr)) return;
      arr.forEach(function(e, i){
        if(!e) return;
        if(kind === "profile3" && e.fromPin) return;
        if(kind === "record3" && e.legacy) return;
        var core = kind === "event3"
          ? (String(e.topic || "") + (e.state ? "——" + e.state : ""))
          : (kind === "record3" ? String(e.gist || "") : String(e.text || ""));
        var line = kind === "event3"
          ? ("- " + (e.t_anchor ? e.t_anchor + " " : "") + String(e.topic || "") + (e.state ? "——" + e.state : ""))
          : (kind === "record3" ? ("- " + String(e.gist || "")) : ("- " + String(e.text || "")));
        var isDel = !!(e.void || e.deleted || e.status === "deleted");
        var isPend = !!(e.pending || e.status === "pending");
        var sel = probeSel(core, isDel, isPend);
        rows.push({id: e.id != null ? e.id : (kind + "#" + i), pool: pool,
          sourcePath: "memory#" + kind + ":" + (e.id != null ? e.id : i), text: line,
          tokens: estFn(line), selected: sel,
          reason: isDel ? "deleted" : (isPend ? "pending" : (sel ? "selected" : "budget-exceeded"))});
      });
    }
    if(useLean){
      addLean(st.profile3, "important", "profile3");
      addLean(st.event3, "recent", "event3");
      addLean(st.record3, "similar", "record3");
    }
  }
  if(!rows.length && memRes && memText){
    var parts = memText.split("\n").filter(function(x){ return /^-\s/.test(x); });
    if(!parts.length) parts = [memText];
    parts.forEach(function(line, ix){
      rows.push({id: "mem" + ix, pool: "memory", sourcePath: "memory#row" + ix,
        text: line, tokens: estFn(line), selected: true, reason: "selected"});
    });
  } else if(!rows.length && ctx && ctx.memory){
    var t = String(ctx.memory);
    rows.push({id: "memory", pool: "legacy", sourcePath: "ctx.memory", text: t,
      tokens: estFn(t), selected: true, reason: "selected"});
  }
  return rows;
}

/* 主入口: 返回 {messages, stats, preview, lastAssembly} */
function buildMessages(card, ctx, budget){
  ctx = ctx || {};
  budget = budget || {};
  if(Object.prototype.hasOwnProperty.call(ctx, "plotDecision")) setPlotDecision(ctx.plotDecision);
  /* 作品标题中的标签只参与自动启停，不拼进 prompt 内容（使用 clean title）。 */
  try{
    if(typeof RP_TAGS !== "undefined" && RP_TAGS && typeof RP_TAGS.cleanName === "function"){
      var __novelDirty = ctx.novel != null && String(ctx.novel) !== RP_TAGS.cleanName(ctx.novel);
      var __mbDirty = ctx.memBudgeted && ctx.memBudgeted.novel != null &&
        String(ctx.memBudgeted.novel) !== RP_TAGS.cleanName(ctx.memBudgeted.novel);
      if(__novelDirty || __mbDirty){
        var __ctx2 = {};
        Object.keys(ctx).forEach(function(k){ __ctx2[k] = ctx[k]; });
        if(__novelDirty) __ctx2.novel = RP_TAGS.cleanName(ctx.novel);
        if(__mbDirty){
          var __mb = {};
          Object.keys(ctx.memBudgeted).forEach(function(k){ __mb[k] = ctx.memBudgeted[k]; });
          __mb.novel = RP_TAGS.cleanName(ctx.memBudgeted.novel);
          __ctx2.memBudgeted = __mb;
        }
        ctx = __ctx2;
      }
    }
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  var __keStage = ctx.keyEventsStage || "";
  var __keCut = (typeof ctx.keyEventsCut === "number") ? ctx.keyEventsCut : null;
  var maxCtx = budget.maxContext || 8192;
  var reserve = budget.response || 512;
  var priming = budget.priming || 200;
  var avail = Math.max(1024, maxCtx - reserve - priming);
  var name = card.name;
  /* v37: ST 预设模式。budget.stPreset 为解析后的预设对象时, 走预设顺序组装,
   * marker 替换为 App 侧对应分段, 否则走经典单 system 组装。 */
  var stP = (budget && budget.stPreset && Array.isArray(budget.stPreset.prompts) &&
    typeof RP_PRESET !== "undefined") ? budget.stPreset : null;

  var recentText = (ctx.history || []).slice(-4).map(function(m){ return m.content; }).join("\n");

  var preset = PRESETS[(budget && budget.preset) || "classic"] || PRESETS.classic;
  var P = preset.order;
  var perm = [];   // {kind, text, pri}
  function add(kind, text){ if(text && P[kind] != null) perm.push({kind: kind, text: text, pri: P[kind]}); }

  // lore 用独立预算; 传消息数组以支持条目级 depth 扫描窗口; 触发可视化只显示实际注入的条目
  var __loreBudCfg = (budget && budget.loreBudget != null && isFinite(+budget.loreBudget) && +budget.loreBudget > 0)
    ? Math.floor(+budget.loreBudget) : null;
  var loreBudget = (__loreBudCfg != null) ? Math.max(100, Math.min(Math.floor(avail * 0.5), __loreBudCfg))
    : Math.min(900, Math.floor(avail * preset.loreRatio));
  var histForLore = ctx.history || [];
  /* 2026-12-17 酒馆卡变量/条件世界书: 先确保本聊 stat_data 初值([InitVar]), 再对
     含 EJS 的条目求值, 只把命中的阶段段落注入 prompt。 */
  var __wbEval = ctx.worldbook;
  try{
    if(typeof RP_VARS !== "undefined" && RP_VARS && typeof RP_VARS.renderWorldbook === "function"){
      var __rvars = RP_VARS.ensureForChat(card, ctx);
      __wbEval = RP_VARS.renderWorldbook(ctx.worldbook || [], __rvars);
      /* A1 条件未满足诊断: 原条目含 EJS/条件语法但求值后为空 → 标 _conditionFailed */
      try{
        if(Array.isArray(ctx.worldbook) && Array.isArray(__wbEval)){
          __wbEval = __wbEval.map(function(e, ix){
            var orig = ctx.worldbook[ix];
            if(!orig || !e || typeof orig !== "object" || typeof e !== "object") return e;
            var oc = String(orig.content == null ? "" : orig.content);
            var rc = String(e.content == null ? "" : e.content);
            if((oc.indexOf("<%") >= 0 || orig.condition === false || orig.conditionMet === false) && !rc.trim()){
              var c2 = {};
              Object.keys(e).forEach(function(k){ c2[k] = e[k]; });
              c2._conditionFailed = true;
              return c2;
            }
            return e;
          });
        }
      }catch(e){ console.warn('[fusheng]', e && e.message || e); }
    }
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  /* 面大纲注入（导入卡/自创卡手动维护；蒸馏 run 由模块内拦截）：
   * 只取当前节点 + 下一节点/收束提示，无大纲时为空串，不产生段。 */
  var __outlineText = "";
  try{
    if(typeof RP_OUTLINE !== "undefined" && RP_OUTLINE && typeof RP_OUTLINE.injectionForChat === "function"){
      __outlineText = String(RP_OUTLINE.injectionForChat(card, ctx) || "");
    }
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  /* 事件账本注入：按当前 chat scope 读取 active 条目，无条目时为空串、不产生段。 */
  var __ledgerText = "";
  try{
    if(typeof RP_LEDGER !== "undefined" && RP_LEDGER &&
       typeof RP_LEDGER.load === "function" && typeof RP_LEDGER.summarize === "function"){
      var __lscope = _ledgerScopeFor(card, ctx);
      if(__lscope){
        var __lsummary = RP_LEDGER.summarize(RP_LEDGER.load(__lscope), _ledgerToday(ctx), 600);
        if(__lsummary){
          __ledgerText = "【事件账本（持续状态/到期事项，仅供连续性参考，不要逐条复述）】\n" + __lsummary;
        }
      }
    }
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  /* 事件线注入：按当前 chat scope 读取事件线账本，无进行中线条时为空串、不产生段。
   * 排序用 sortedForInjection，摘要用 summarize(ledger, 600)，超过 600 字由模块截断。 */
  var __linesText = "";
  try{
    if(typeof RP_LINES !== "undefined" && RP_LINES &&
       typeof RP_LINES.load === "function" && typeof RP_LINES.summarize === "function"){
      var __lnscope = _linesScopeFor(card, ctx);
      if(__lnscope){
        var __lnledger = RP_LINES.load(__lnscope);
        var __lnrows = (typeof RP_LINES.sortedForInjection === "function")
          ? (RP_LINES.sortedForInjection(__lnledger) || []) : [];
        if(__lnrows.length){
          var __lnsummary = RP_LINES.summarize(__lnledger, 600);
          if(__lnsummary){
            __linesText = "【事件线（进行中的剧情线，仅供连续性参考，不要逐条复述）】\n" + __lnsummary;
          }
        }
      }
    }
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  /* GM 事件调度（RP_EVENTS）注入：无抽中事件时为空串、不产生段；有 active 时注入
   * schedulerSummary 与 buildLandingGuide(active, {})，仅供叙事调度参考。 */
  var __gmEventText = "";
  try{
    if(typeof RP_EVENTS !== "undefined" && RP_EVENTS &&
       typeof RP_EVENTS.load === "function" && typeof RP_EVENTS.activeEvent === "function" &&
       typeof RP_EVENTS.schedulerSummary === "function" && typeof RP_EVENTS.buildLandingGuide === "function"){
      var __evscope = _eventsScopeFor(card, ctx);
      if(__evscope){
        var __evstate = RP_EVENTS.load(__evscope);
        var __evactive = RP_EVENTS.activeEvent(__evstate);
        if(__evactive){
          __gmEventText = "【GM 事件调度（当前抽中事件；仅供叙事调度参考）】\n" +
            String(RP_EVENTS.schedulerSummary(__evstate) || "") + "\n" +
            String(RP_EVENTS.buildLandingGuide(__evactive, {}) || "");
        }
      }
    }
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  /* 暗线池（RP_DARKLINES）注入：无在册暗线时为空串、不产生段；有 active items 时
   * 注入含 truth 的 GM 侧摘要（角色受限视角 role==="character" 时仅注入表象 surface，绝不泄 GM 真相）。 */
  var __resolvedPerspective = resolvePerspective(card, ctx);
  var __kfDiag = { perspective: __resolvedPerspective, filtered: [], annotated: [] };
  var __darklinesText = "";
  try{
    if(typeof RP_DARKLINES !== "undefined" && RP_DARKLINES &&
       typeof RP_DARKLINES.load === "function" && typeof RP_DARKLINES.activeItems === "function" &&
       typeof RP_DARKLINES.summary === "function"){
      var __dkscope = _darkScopeFor(card, ctx);
      if(__dkscope){
        var __dkstate = RP_DARKLINES.load(__dkscope);
        var __dkitems = RP_DARKLINES.activeItems(__dkstate) || [];
        if(__dkitems.length){
          var __dkCharOnly = !!(__resolvedPerspective && (__resolvedPerspective.role === "character" || __resolvedPerspective.strict === true));
          var __dksummary = String(RP_DARKLINES.summary(__dkstate, {includeTruth: !__dkCharOnly}) || "");
          if(__dksummary){
            __darklinesText = (__dkCharOnly ? "【可见异样表象】\n" : "【在册暗线（GM 侧资料，不得直接向玩家说出真相；按需留线头）】\n") + __dksummary;
          }
        }
      }
    }
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  /* 历法注入：按当前 chat scope 读取状态，仅有日期锚时注入当前日期与临近 7 天节日。 */
  var __calendarText = "";
  try{
    if(typeof RP_CALENDAR !== "undefined" && RP_CALENDAR &&
       typeof RP_CALENDAR.load === "function" && typeof RP_CALENDAR.injectionText === "function"){
      var __cscope = _calendarScopeFor(card, ctx);
      if(__cscope){
        var __cstate = RP_CALENDAR.load(__cscope);
        if(__cstate && __cstate.anchor){
          __calendarText = RP_CALENDAR.injectionText(__cstate.calendar, __cstate.anchor, __cstate.almanacs, 7);
        }
      }
    }
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  /* 写作规则注入（RP_RULES 写作规则库）：按当前 chat scope 读取总库/方案解析，
   * resolveRules 使用 characterKey = runId::name（与档案页 rulesScopeFor 一致）。
   * 回落策略（明确不合并）：先查当前 scope；当前 scope 解析出可注入规则就只用它，
   * 仅当当前 scope 解析为空时才回落到 global（仅配 global 的旧数据照常生效，
   * 当前 scope 的方案也能整体覆盖总库，不被 global 常驻规则穿透）。 */
  var __rulesBeforeText = "", __rulesPromptText = "", __rulesChatText = "";
  try{
    if(typeof RP_RULES !== "undefined" && RP_RULES &&
       typeof RP_RULES.load === "function" &&
       typeof RP_RULES.resolveRules === "function" &&
       typeof RP_RULES.groupForInjection === "function" &&
       typeof RP_RULES.scopeKey === "function"){
      var __rscope = _rulesScopeFor(card, ctx);
      var __rck = _rulesCharacterKey(__rscope);
      var __rulesPick = function(sc){
        if(!sc) return [];
        var st = RP_RULES.load(sc);
        var plans = (typeof RP_RULES.loadPlans === "function") ? RP_RULES.loadPlans(sc) : [];
        var res = RP_RULES.resolveRules(st, plans, __rck);
        return (res && Array.isArray(res.rules)) ? res.rules : [];
      };
      var __rrules = __rulesPick(__rscope);
      if(!__rrules.length && __rscope && __rscope !== "global" &&
         __rscope !== "nd_rp_rules_v1::global"){
        __rrules = __rulesPick("global");
      }
      if(__rrules.length){
        var __rgrp = RP_RULES.groupForInjection(__rrules);
        __rulesBeforeText = _rulesJoinText(__rgrp.before);
        __rulesPromptText = _rulesJoinText(__rgrp.prompt);
        __rulesChatText = _rulesJoinText(__rgrp.chat);
      }
    }
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  /* 快捷指令注入：always 常开 + 本轮 once（由发送入口消费后经 ctx.quickOnceTexts 传入）。
   * 无指令时为空串，不产生段，默认零变化。 */
  var __quickText = buildQuickBlock(quickTextsFor(card, ctx));
  /* 写作前自检（默认关闭）：inline 沿用内联提示（_selfcheckTextFor）；
   * separate 读取发送入口独立调用解析后传入的 ctx.selfcheckText，为空不注入。 */
  var __selfcheckText = "";
  try{
    var __scCfg = loadSelfcheckCfg();
    if(__scCfg && __scCfg.mode === "inline"){
      __selfcheckText = _selfcheckTextFor(card, ctx);
    }else if(__scCfg && __scCfg.mode === "separate"){
      __selfcheckText = (ctx && ctx.selfcheckText != null) ? String(ctx.selfcheckText).trim() : "";
    }
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  /* 背景音乐自适应选曲（RP_BGM_AUTO.promptFor 由 chat.js 传入 ctx.bgmAuto）：
   * 自动关闭/手动接管/无内容时为空串，不产生段，零 token 变化。 */
  var __bgmAutoText = (ctx && ctx.bgmAuto != null) ? String(ctx.bgmAuto).trim() : "";
  /* 段评附加（RP_PCOMMENTS）：默认关闭；仅当模块存在且 loadCfg().enabled===true 时
   * 取 buildPrompt() 作为独立 system 段压尾注入。关闭/模块缺失/读配置异常都为空串，
   * 不产生段、不改变旧 prompt 的任何字节。 */
  var __pcommentsText = "";
  try{
    var __PC = (typeof RP_PCOMMENTS !== "undefined" && RP_PCOMMENTS) ? RP_PCOMMENTS :
      ((typeof globalThis !== "undefined" && globalThis && globalThis.RP_PCOMMENTS) || null);
    if(__PC && typeof __PC.loadCfg === "function" && typeof __PC.buildPrompt === "function"){
      var __pcCfg = __PC.loadCfg();
      if(__pcCfg && __pcCfg.enabled === true){
        var __pcPrompt = String(__PC.buildPrompt() || "").trim();
        if(__pcPrompt) __pcommentsText = __pcPrompt + "\n【强制】正文最后一字之后必须立即输出 <!-- <rppc-data>{\"items\":[...]}</rppc-data> -->；不得省略，不得只写文字评论。";
      }
    }
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  /* 对话分区（RP_ZONES）：默认开启；把 [推演]/[思考] 契约作为独立 system 段压尾注入。
   * 模块缺失/关闭时为空串，旧 prompt 零变化。 */
  var __zonesText = "";
  try{
    var __ZN = (typeof RP_ZONES !== "undefined" && RP_ZONES) ? RP_ZONES :
      ((typeof globalThis !== "undefined" && globalThis && globalThis.RP_ZONES) || null);
    if(__ZN && typeof __ZN.buildPrompt === "function"){
      var __znPrompt = String(__ZN.buildPrompt() || "").trim();
      if(__znPrompt) __zonesText = __znPrompt;
    }
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  /* 点 · 每日日程（RP_POINTS）：按当前 chat scope 读取；无内容时为空串、不产生段，
   * 不改变旧 prompt 的任何字节。有内容时由 promptInjection 生成摘要压尾注入。 */
  var __pointsText = "";
  try{
    if(typeof RP_POINTS !== "undefined" && RP_POINTS &&
       typeof RP_POINTS.load === "function" &&
       typeof RP_POINTS.promptInjection === "function" &&
       typeof RP_POINTS.scopeKey === "function"){
      var __ptscope = _pointsScopeFor(card, ctx);
      if(__ptscope){
        var __ptstate = RP_POINTS.load(__ptscope);
        var __ptinj = String(RP_POINTS.promptInjection(__ptstate) || "").trim();
        if(__ptinj) __pointsText = __ptinj;
      }
    }
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  /* 结构化记忆槽（RP_MEMORYSLOTS）：只有非空槽位才注入，空槽不产生段、旧 prompt 零变化。 */
  var __memorySlotsText = "";
  try{
    var __MS = (typeof RP_MEMORYSLOTS !== "undefined" && RP_MEMORYSLOTS) ? RP_MEMORYSLOTS :
      ((typeof globalThis !== "undefined" && globalThis && globalThis.RP_MEMORYSLOTS) || null);
    if(__MS && typeof __MS.load === "function" && typeof __MS.promptInjection === "function"){
      var __psk = _pointsScopeFor(card, ctx);
      if(__psk){
        var __mscope = (typeof __MS.scopeFromPointsKey === "function") ? __MS.scopeFromPointsKey(__psk) : "";
        if(__mscope){
          var __msi = String(__MS.promptInjection(__MS.load(__mscope)) || "").trim();
          if(__msi) __memorySlotsText = __msi;
        }
      }
    }
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  /* 提示词组件库（RP_COMPONENTS）：按当前聊天 scope 勾选的本地组件拼接；未选时零变化。 */
  var __componentsText = "";
  try{
    var __CP = (typeof RP_COMPONENTS !== "undefined" && RP_COMPONENTS) ? RP_COMPONENTS :
      ((typeof globalThis !== "undefined" && globalThis && globalThis.RP_COMPONENTS) || null);
    if(__CP && typeof __CP.promptTextFor === "function" && typeof __CP.scopeFromPointsKey === "function"){
      var __cpsk = _pointsScopeFor(card, ctx);
      if(__cpsk){
        var __cscope = __CP.scopeFromPointsKey(__cpsk);
        var __cpt = String(__CP.promptTextFor(__cscope) || "").trim();
        if(__cpt) __componentsText = "【本地提示词组件（按当前角色/聊天勾选）】\n" + __cpt;
      }
    }
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  /* 成人票（RP_ADULT）：默认关闭；开启后按当前聊天轮次确定性取票，压尾注入规则/票型。
   * 关闭/模块缺失时为空串，旧 prompt 零变化。 */
  var __adultText = "";
  try{
    var __AD = (typeof RP_ADULT !== "undefined" && RP_ADULT) ? RP_ADULT :
      ((typeof globalThis !== "undefined" && globalThis && globalThis.RP_ADULT) || null);
    if(__AD && typeof __AD.loadCfg === "function" && typeof __AD.buildPromptForHistory === "function"){
      var __adCfg = __AD.loadCfg();
      if(__adCfg && __adCfg.mode && __adCfg.mode !== "off"){
        var __adGate = null;
        try{
          if(typeof __AD.ageGate === "function"){
            var __adSubj = [];
            if(ctx && ctx.chatMode === "group" && Array.isArray(ctx.members) && ctx.members.length){
              ctx.members.forEach(function(__nm){
                var __c = null;
                try{ if(typeof findCard === "function") __c = findCard(ctx.runId, __nm); }catch(_e){}
                __adSubj.push(__c || { name: __nm });
              });
            } else if(card){
              __adSubj.push(card);
            }
            if(__adSubj.length) __adGate = __AD.ageGate(__adSubj);
          }
        }catch(e){ console.warn('[fusheng]', e && e.message || e); __adGate = null; }
        __adultText = String(__AD.buildPromptForHistory(__adCfg.mode, ctx.history || [], __adGate) || "").trim();
      }
    }
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  var __wbPreDiag = [];
  __wbPreDiag._annotated = __kfDiag.annotated;
  var loreRes = buildLore(loreForKnower(__wbEval, name, __resolvedPerspective, __wbPreDiag), histForLore, loreBudget, histForLore.length,
    (budget && budget.loreMaxHits != null) ? { maxHits: budget.loreMaxHits } : null);
  var loreHitTitles = loreRes.hits;
  var loreHitDetails = loreRes.hitDetails || null;
  var loreDiagnostics = __wbPreDiag.concat(loreRes.diagnostics || []);
  __wbPreDiag.forEach(function(d){
    __kfDiag.filtered.push({kind: "worldbook", id: d.id, label: d.name || d.title || "", reason: d.reason, layer: d.layer || "direct"});
  });
  var __plotStagesText = filterPlotStagesForPerspective(ctx.plotStages || ctx.plotBlueprint, __resolvedPerspective, __kfDiag);
  var __plotEventsText = filterPlotEventsForPerspective(ctx.plotEvents || ctx.worldEvents, __resolvedPerspective, __kfDiag);
  if(__plotStagesText) __outlineText = [__outlineText, __plotStagesText].filter(Boolean).join("\n\n");
  if(__plotEventsText) __gmEventText = [__gmEventText, __plotEventsText].filter(Boolean).join("\n\n");

  add("quick", __quickText);
  add("selfcheck", __selfcheckText);
  add("bgm_auto", __bgmAutoText);
  add("rules_before", __rulesBeforeText);
  add("calendar", __calendarText);
  add("identity", "你是" + name + "，《" + (ctx.novel || "") + "》中的人物。");
  /* S-7 高权重场景: 160 字符内，identity 段之后置顶注入 */
  var sceneSeg = String(ctx.sceneText || "").trim().slice(0, 160);
  add("scene", sceneSeg ? "【当前场景（高权重）】\n" + sceneSeg : "");
  if(__outlineText) add("outline", __outlineText);
  add("persona", ctx.persona ? "【玩家人设】\n" + ctx.persona : "");
  /* P0 卡兼容: 卡片 system_prompt / creator_notes 进 system (以前被静默丢弃) */
  var corePrefix = lorePlacedText(loreRes, 'coreBefore').trim();
  if(corePrefix) corePrefix += '\n';
  function withDepthLore(history){
    var out = history.slice();
    Object.keys(loreRes.placed || {}).filter(k=>k.startsWith('depth:'))
      .sort((a,b)=>Number(a.slice(6))-Number(b.slice(6))).forEach(k=>{
        out.splice(Math.max(0, history.length - Number(k.slice(6))), 0,
          {role:'system', content:loreRes.placed[k]});
      });
    return out;
  }
  var sysPromptSeg = "";
  if(card.systemPrompt) sysPromptSeg += String(card.systemPrompt).trim();
  sysPromptSeg += lorePlacedText(loreRes,'authorBefore');
  if(card.creatorNotes) sysPromptSeg += (sysPromptSeg ? "\n" : "") + "【作者注】\n" + String(card.creatorNotes).trim();
  sysPromptSeg += lorePlacedText(loreRes,'authorAfter');
  /* 2026-10-07: 管线反 OOC 纠错 (probe→judge→correction), 高优先级注入。
   * card.oocCorrections 由 findCard 从 run.corrections 按人物名过滤挂载。 */
  var oocSeg = "";
  var oocs = (card && card.oocCorrections) || [];
  /* 2026-12-16 章节锁: OOC 纠错里的 prompt_injection_rule 是全书级(会点名后半生事件) → 锁章时不注入 */
  if(ctx.chapterLocked) oocs = [];
  if(oocs.length){
    oocSeg = "【OOC 纠错（最高优先级，严格遵守）】\n" + oocs.map(function(c, i){
      return (i + 1) + ". " + String((c && c.prompt_injection_rule) || "").trim();
    }).filter(function(s){ return s.replace(/^\d+\.\s*/, ""); }).join("\n");
  }
  add("ooc", oocSeg);
  add("sysprompt", sysPromptSeg);
  add("rules_prompt", __rulesPromptText);
  /* S-9 行为标签 (对标 PolyBuzz #tsundere): 轻量行为调参, 比写整段 prompt 门槛低 */
  var tagList = (card.tags || []).map(function(t){ return String(t == null ? "" : t).trim(); }).filter(Boolean).slice(0, 12);
  add("tags", tagList.length ? "【行为标签】" + tagList.join("、") : "");
  /* S-5 按卡文风档 */
  add("flair", flairInstr(card.flair));
  add("narrator", NARRATOR_INSTR);
  add("core", corePrefix + "【核心人设】\n" + renderFields(card, LAYERS.identity.concat(LAYERS.core), __keStage, __keCut)
    + lorePlacedText(loreRes, "core"));
  /* P0-1: memory 段走三池预算 (RP_MEM.renderBudgeted); 退化路径用 ctx.memory 纯文本 */
  var memBudget = (budget && budget.memBudget) || 1000;
  var memRes = null;
  if(ctx.memBudgeted && typeof RP_MEM !== "undefined" && RP_MEM.renderBudgeted){
    memRes = RP_MEM.renderBudgeted(ctx.memBudgeted.runId, ctx.memBudgeted.name,
      memBudget, {cardId: ctx.memBudgeted.cardId, novel: ctx.memBudgeted.novel,
        temporal: ctx.memBudgeted.temporal, query: ctx.memBudgeted.query || ctx.query,
        scene: ctx.memBudgeted.scene || ctx.scene, topic: ctx.memBudgeted.topic || ctx.topic,
        currentTask: ctx.memBudgeted.currentTask || ctx.currentTask, task: ctx.memBudgeted.task || ctx.task,
        line: ctx.memBudgeted.line || ctx.line,
        presentCharacters: ctx.memBudgeted.presentCharacters || ctx.presentCharacters,
        apex: ctx.memBudgeted.apex, history: ctx.memBudgeted.rawHistory || ctx.memBudgeted.history || ctx.history,
        perspective: ctx.memBudgeted.perspective || __resolvedPerspective});
  }
  var memRows = memoryRowsFor(memRes, ctx, estTokens);
  memRows.forEach(function(r){
    if(!r) return;
    if(!r.selected && ["perspective-filtered", "sealed-future", "director-only", "secret-card"].indexOf(r.reason) >= 0){
      __kfDiag.filtered.push({kind: "memory", id: r.id, label: String(r.text || "").slice(0, 40), reason: r.reason, layer: r.knowledgeLayer || "direct"});
    }else if(r.selected && (r.knowledgeLayer === "heard" || r.knowledgeLayer === "rumor")){
      __kfDiag.annotated.push({kind: "memory", id: r.id, label: String(r.text || "").slice(0, 40), layer: r.knowledgeLayer, source: r.knowledgeSource || ""});
    }
  });
  var memSeg = memRes ? memRes.text : (ctx.memory || "");
  var memTasks = ctx.memTasks || "";
  if(memSeg && memTasks) memSeg += "\n" + memTasks;
  else if(memTasks) memSeg = memTasks;
  var memoryBlock = memSeg ? "【长期记忆】\n" + memSeg + "\n" + MEM_CONSTRAINT : "";
  add("memory", [memoryBlock, ctx.emotionText || "", ctx.epistemicText || ""].filter(Boolean).join("\n\n"));
  /* P0-3: 人物弧光段 (当前 timeline_stage, 无弧光卡为空) */
  add("arc", ctx.arc ? "【人物弧光】\n" + ctx.arc : "");
  add("timeline", "【生平】\n" + renderFields(card, LAYERS.timeline, __keStage, __keCut));
  /* 角色变化三期: 阶段段(自带【人生阶段】头), 选段时才有; fields 已由
   * chat.js 用 RP_STAGE.resolveCard 按阶段解析, 这里只补轴位置与知识边界 */
  add("stage", ctx.stage || "");
  add("lines", __linesText);
  add("event_track", __gmEventText);
  add("darklines", __darklinesText);
  add("ledger", __ledgerText);
  add("speech", "【说话方式】\n" + renderFields(card, LAYERS.speech, __keStage, __keCut));
  /* P1-a: 外在独立分段。原与出身经历混在【背景】里, 预算一紧整段丢;
   * 外貌是角色扮演的第一辨识信息, 单独成段 + 独立优先级。 */
  add("appearance", "【外貌与举止】\n" + renderFields(card, LAYERS.appearance, __keStage, __keCut));
  add("examples", buildExamples(card, name, 600, __keCut) + lorePlacedText(loreRes, "examples"));
  add("background", "【背景】\n" + renderFields(card, LAYERS.background, __keStage, __keCut) +
    keyEventsText(card, __keStage, __keCut) +
    (card.scenario ? "\n世界设定：" + String(card.scenario).trim() : "") + lorePlacedText(loreRes, "background"));
  var rel = pickRelations(ctx.relations, name, __resolvedPerspective, __kfDiag);
  var studyText = studyPromptFor(ctx.runId || (ctx.memBudgeted && ctx.memBudgeted.runId), name);
  var relationPrompt = rel ? "【人物关系】\n" + rel + "\n" + REL_CONSTRAINT : "";
  add("relations", relationPrompt);
  add("study", studyText);
  add("lore", loreRes.text ? loreRes.text + "\n" + LORE_CONSTRAINT : "");

  /* 蓝图编辑（2026-12-02 #19）：用户关掉的段整段不注入（身份/核心等功能段不在可关名单） */
  var __bp = blueprint();
  if(Object.keys(__bp).length) perm = perm.filter(function(sg){ return __bp[sg.kind] !== false; });
  perm.sort(function(a, b){ return a.pri - b.pri; });
  var segments = [];
  var sysParts = [], used = 0, dropped = [], segTokens = {};
  var __hardReserve = 0;
  if(memSeg && !blueprint().memory) __hardReserve += estTokens("【长期记忆】\n" + MEM_CONSTRAINT);
  if(ctx.epistemicText) __hardReserve += estTokens(String(ctx.epistemicText));
  var __relationReserve = relationPrompt && !blueprint().relations ? estTokens(relationPrompt) : 0;
  for(var i = 0; i < perm.length; i++){
    var sg = perm[i], t = estTokens(sg.text);
    var srcPath = SEG_SOURCE[sg.kind] || ("prompt.js→" + sg.kind);
    var chosenText = sg.text;
    /* 关系四元组是硬段：普通段先让出它所需的预算；装不下时关系段自身才压缩并给出原因码。 */
    var sgLimit = sg.kind === "relations" ? avail : Math.max(0, avail - __relationReserve);
    var sgAvail = sg.kind === "core" ? Math.max(0, sgLimit - used - __hardReserve) : Math.max(0, sgLimit - used);
    if((sg.kind === "core" && t > sgAvail) ||
       (used + t > sgLimit && (sg.kind === "memory" || sg.kind === "relations"))){
      var hardSuffix = sg.kind === "memory" ? [MEM_CONSTRAINT, ctx.epistemicText || ""]
        : (sg.kind === "relations" ? [REL_CONSTRAINT, "关系状态降级原因码：RELATION_BUDGET_COMPACT", REL_STAGE_GATE_COMPACT] : []);
      chosenText = clipTokens(sg.text, sg.kind === "core" ? sgAvail : Math.max(0, sgLimit - used), hardSuffix);
      t = estTokens(chosenText);
    }
    if(!chosenText || used + t > sgLimit){
      dropped.push(sg.kind);
      segments.push({role: "system", kind: sg.kind, sourcePath: srcPath, tokens: estTokens(sg.text),
        text: sg.text, included: false, reason: "over-budget", merged: true});
      continue;
    }
    sysParts.push(chosenText);
    used += t;
    segTokens[sg.kind] = t;  // P0-5: 各段 token 供 Prompt 诊断展示
    segments.push({role: "system", kind: sg.kind, sourcePath: srcPath, tokens: t,
      text: chosenText, included: true, merged: true});
  }

  var left = avail - used;
  var hist = [], hUsed = 0, hDropped = 0, hKeep = [], hDrop = [];
  var src = ctx.history || [];
  /* A1/F 历史成对裁剪保护: 从新到旧按「user+assistant 问答对」为整体装入；
   * 预算装不下整对则整对丢弃（标 pair-over-budget），不让历史以半截问答开头。 */
  function planHistory(srcArr, available){
    var n = srcArr.length, units = [], j = n - 1;
    while(j >= 0){
      var idxs = [j];
      if(srcArr[j] && srcArr[j].role === "assistant" && j > 0 &&
         srcArr[j - 1] && srcArr[j - 1].role === "user"){ idxs = [j - 1, j]; j -= 2; }
      else j -= 1;
      var cost = 0;
      for(var ui = 0; ui < idxs.length; ui++) cost += estTokens(srcArr[idxs[ui]].content) + 6;
      units.push({idxs: idxs, cost: cost});
    }
    var keptMap = {}, dropMap = {}, remain = available, exhausted = false;
    for(var u = 0; u < units.length; u++){
      var unit = units[u];
      if(!exhausted && unit.cost <= remain){
        remain -= unit.cost;
        for(var ki = 0; ki < unit.idxs.length; ki++)
          keptMap[unit.idxs[ki]] = {reason: unit.idxs.length > 1 ? "pair-kept" : "kept"};
      } else if(!exhausted){
        exhausted = true;
        for(var di = 0; di < unit.idxs.length; di++){
          var ix = unit.idxs[di];
          var single = estTokens(srcArr[ix].content) + 6;
          dropMap[ix] = {reason: unit.idxs.length > 1 ? "pair-over-budget" : "over-budget",
            pairProtected: unit.idxs.length > 1 && single <= remain};
        }
      } else {
        for(var dj = 0; dj < unit.idxs.length; dj++) dropMap[unit.idxs[dj]] = {reason: "budget-exhausted"};
      }
    }
    var outHist = [], outKeep = [], outDrop = [], outUsed = 0;
    for(var x = 0; x < n; x++){
      var m = srcArr[x], mt = estTokens(m.content) + 6;
      if(Object.prototype.hasOwnProperty.call(keptMap, x)){
        outHist.push({role: m.role, content: m.content}); outUsed += mt;
        outKeep.push({index: x, role: m.role, tokens: mt, reason: keptMap[x].reason});
      } else {
        var dm = dropMap[x] || {reason: "over-budget"};
        outDrop.push({index: x, role: m.role, tokens: mt, reason: dm.reason,
          pairProtected: !!dm.pairProtected});
      }
    }
    return {hist: outHist, hUsed: outUsed, hDropped: outDrop.length, keep: outKeep, drop: outDrop};
  }
  var messages, sysText, post;
  var stDropped = [], stName = null;
  if(stP){
    /* ---- ST 预设组装 ---- */
    stName = stP.name;
    /* 2026-12-12: Prompt 蓝图开关此前只过滤经典 perm, ST 分支完全绕过。
     * 关掉的段在这里直接不组装进 parts —— 预设里对应 marker 拿到空串就不会
     * 产出节点，也不合成新的空 marker。功能段（身份/核心/叙事者/末尾铁律）
     * 不在 BP_DISABLEABLE 名单，不受影响。 */
    var __bpOff = function(k){ return __bp && __bp[k] === false; };
    var __distillCard = isDistillCard(card) || !!(card && card._distill) || String(ctx.runId || "").indexOf("distill_") === 0;
    var __appearText = __bpOff("appearance") ? "" : renderFields(card, LAYERS.appearance, __keStage, __keCut);
    var __speechText = __bpOff("speech") ? "" : renderFields(card, LAYERS.speech, __keStage, __keCut);
    var __examplesText = __bpOff("examples") ? ""
      : (buildExamples(card, name, 600, __keCut) + lorePlacedText(loreRes, "examples"));
    var parts = {
      persona: ctx.persona ? "【玩家人设】\n" + ctx.persona : "",
      /* 2026-12-12 P0: 经典路径的 scene(pri 5.5)/tags(8)/ooc(9) 三段此前
       * 在 ST 分支整体缺席。scene 是最高权重场景，ooc 是管线反 OOC 纠错，
       * tags 是行为标签，丢掉等于 ST 预设聊天少了三层约束。这里按经典序
       * 折成独立 parts；标准 ST 预设没有对应 marker 时下面合成完整条目。 */
      scene: sceneSeg ? "【当前场景（高权重）】\n" + sceneSeg : "",
      ooc: oocSeg,
      tags: (!__bpOff("tags") && tagList.length) ? "【行为标签】" + tagList.join("、") : "",
      outline: (!__bpOff("outline") && __outlineText) ? __outlineText : "",
      ledger: (!__bpOff("ledger") && __ledgerText) ? __ledgerText : "",
      lines: (!__bpOff("lines") && __linesText) ? __linesText : "",
      event_track: (!__bpOff("event_track") && __gmEventText) ? __gmEventText : "",
      darklines: (!__bpOff("darklines") && __darklinesText) ? __darklinesText : "",
      calendar: (!__bpOff("calendar") && __calendarText) ? __calendarText : "",
      quick: (!__bpOff("quick") && __quickText) ? __quickText : "",
      selfcheck: (!__bpOff("selfcheck") && __selfcheckText) ? __selfcheckText : "",
      bgm_auto: (!__bpOff("bgm_auto") && __bgmAutoText) ? __bgmAutoText : "",
      /* ST 路径没有独立 appearance marker(MARKER_PARTS 是 ST 标准标识集),
       * 拆出去的【外貌与举止】折进 charDesc —— 每个 ST 预设都有 charDescription,
       * 不折的话 ST 模式下外在字段会被静默丢弃。放在核心人设之后、记忆之前。 */
      charDesc: ["你是" + name + "，《" + (ctx.novel || "") + "》中的人物。",
        corePrefix + "【核心人设】\n" + renderFields(card, LAYERS.identity.concat(LAYERS.core), __keStage, __keCut) + lorePlacedText(loreRes, "core"),
        renderFields(card, LAYERS.timeline, __keStage, __keCut) ? "【生平】\n" + renderFields(card, LAYERS.timeline, __keStage, __keCut) : "",
        __appearText ? "【外貌与举止】\n" + __appearText : "",
        (!__bpOff("memory") && memSeg) ? "【长期记忆】\n" + memSeg + "\n" + MEM_CONSTRAINT : "",
        ctx.emotionText || "", ctx.epistemicText || "",
        (!__bpOff("arc") && ctx.arc) ? "【人物弧光】\n" + ctx.arc : "",
        /* 人生阶段段: 经典序里 stage 紧跟 arc(order 15→16), 此前 ST 的 parts
         * 没有 stage 槽位, chat.js 备好的 ctx.stage 被静默丢弃、阶段知识硬过滤
         * 在 ST 预设下不生效。现折进 charDesc 同一相对位置; ctx.stage 自带
         * 【人生阶段】头, 为空时 filter(Boolean) 自动跳过, 不产生空段。 */
        ctx.stage ? ctx.stage : "",
        (!__bpOff("relations") && rel) ? "【人物关系】\n" + rel + "\n" + REL_CONSTRAINT : "",
        (!__bpOff("study") && studyText) ? studyText : ""].filter(Boolean).join("\n\n"),
      /* P1-5: 叙事者指令只在经典预设选 narr/含 narrator 槽位时注入；
       * 其余 ST 预设保留自己的风格与视角，不再被强制切成第二人称叙事者。 */
      charPers: [(P.narrator != null ? NARRATOR_INSTR : ""),
        __speechText ? "【说话方式】\n" + __speechText : ""].filter(Boolean).join("\n\n"),
      scenario: __bpOff("background") ? ""
        : ("【背景】\n" + renderFields(card, LAYERS.background, __keStage, __keCut) + keyEventsText(card, __keStage, __keCut) +
          (card.scenario ? "\n世界设定：" + String(card.scenario).trim() : "") + lorePlacedText(loreRes, "background")),
      examples: __examplesText,
      /* 世界书槽位在 pList 建好后按预设实际 marker 决定（见下方接线），
       * 避免 before/after 两个 marker 同时存在时重复注入。 */
      loreBefore: "",
      lore: "",
      history: [],
      /* 2026-12-06 第一步: 恢复被 ST 分支丢掉的卡 systemPrompt/creatorNotes 与
       * 文风档。无内容时为空串，下面的合成逻辑不会插入任何条目，行为不变。 */
      sysprompt: sysPromptSeg,
      flair: __bpOff("flair") ? "" : flairInstr(card.flair),
      charName: name, userName: ctx.personaName
    };
    /* 预设自身超预算: 从前向后丢非 marker 的 system 条目(保结尾 jailbreak/prefill) */
    var pList = stP.prompts.map(function(pe){
      if(!pe || typeof pe !== "object") return pe;
      var pc = {}; Object.keys(pe).forEach(function(k){ pc[k] = pe[k]; }); return pc;
    });
    /* 名称标签自动启停：带标签条件的提示词条目仅 activeTags 命中时启用，
     * 不命中时跳过；无标签条目保持原 enabled 行为。 */
    try{
      var __tagT = (typeof RP_TAGS !== "undefined" && RP_TAGS) ||
        (typeof window !== "undefined" && window.RP_TAGS) || null;
      if(__tagT && typeof __tagT.resolveActiveTags === "function" && typeof __tagT.matchName === "function"){
        var __tagActive = __tagT.resolveActiveTags();
        pList = pList.map(function(e){
          if(!e || typeof e !== "object") return e;
          var m = __tagT.matchName(e.name, __tagActive);
          if(m === null) return e;
          if(!m) return null;
          if(e.enabled === false){
            var c = {};
            Object.keys(e).forEach(function(k){ c[k] = e[k]; });
            c.enabled = true;
            return c;
          }
          return e;
        }).filter(Boolean);
      }
    }catch(e){ console.warn('[fusheng]', e && e.message || e); }
    if(parts.charDesc && !_stHasMarker(pList, ["charDescription"]))
      pList.unshift(_stSynMarker("角色人设", "charDescription"));
    if(parts.persona && !_stHasMarker(pList, ["personaDescription"]))
      pList.unshift(_stSynMarker("玩家人设", "personaDescription"));
    /* 快捷指令：经典序优先级 3.0（最前），ST 路径同样插普通 system 条目，
     * marker:false、group="App 分段"；蓝图关闭/无内容时不插。 */
    if(parts.quick){
      var _qkAt = _stMarkerIndex(pList, ["charDescription"]);
      if(_qkAt < 0) _qkAt = _stMarkerIndex(pList, ["personaDescription"]);
      if(_qkAt < 0) _qkAt = 0;
      pList.splice(_qkAt, 0, {name: "快捷指令", role: "system", content: parts.quick,
        marker: false, enabled: true, group: "App 分段", injection_position: "", injection_depth: null});
    }
    /* 写作自检：经典序优先级 3.2（最前），ST 路径同样插普通 system 条目，
     * marker:false、group="App 分段"；蓝图关闭/无题/off 时不插。 */
    if(parts.selfcheck){
      var _selfAt = _stMarkerIndex(pList, ["charDescription"]);
      if(_selfAt < 0) _selfAt = _stMarkerIndex(pList, ["personaDescription"]);
      if(_selfAt < 0) _selfAt = 0;
      pList.splice(_selfAt, 0, {name: "写作自检", role: "system", content: parts.selfcheck,
        marker: false, enabled: true, group: "App 分段", injection_position: "", injection_depth: null});
    }
    /* 写作规则 before 组：ST 预设没有对应 marker，按经典序优先级 3.5（最前）
     * 在 charDescription 前插一条普通 system 条目；蓝图关闭/无规则时不插。 */
    if(__rulesBeforeText && !__bpOff("rules_before")){
      var _rbAt = _stMarkerIndex(pList, ["charDescription"]);
      if(_rbAt < 0) _rbAt = _stMarkerIndex(pList, ["personaDescription"]);
      if(_rbAt < 0) _rbAt = 0;
      pList.splice(_rbAt, 0, {name: "写作规则·前置", role: "system", content: __rulesBeforeText,
        marker: false, enabled: true, group: "App 分段", injection_position: "", injection_depth: null});
    }
    /* 标准 ST 预设没有 scene/tags/ooc/sysprompt/flair marker，按经典序相对位置
     * 合成完整条目（经典 order: scene 5.5 → persona 6 → sysprompt 7 →
     * tags 8 → ooc 9 → core 10；flair 35 在 charPersonality 之后）。
     * 已有同名 marker 的预设不再重复插入，尊重预设自己的顺序。
     * 只合成有内容的段：蓝图关掉的段 parts 为空，不产生空节点。 */
    if(parts.scene && !_stHasMarker(pList, ["scene"])){
      var _scAt = _stMarkerIndex(pList, ["personaDescription"]);
      if(_scAt < 0) _scAt = _stMarkerIndex(pList, ["charDescription"]);
      pList.splice(_scAt >= 0 ? _scAt : 0, 0, _stSynMarker("当前场景", "scene"));
    }
    /* 面大纲是 App 侧分段，标准 ST 预设没有对应 marker；MARKER_PARTS 未登记
     * 该键，因此按经典序插一条普通 system 条目（scene 之后、persona 之前），
     * 蓝图关闭时不插。无大纲时不产生条目，行为不变。 */
    if(parts.outline){
      var _olAt = _stMarkerIndex(pList, ["personaDescription"]);
      if(_olAt < 0){
        var _olSc = _stMarkerIndex(pList, ["scene"]);
        if(_olSc >= 0) _olAt = _olSc + 1;
        else {
          var _olCd = _stMarkerIndex(pList, ["charDescription"]);
          _olAt = _olCd >= 0 ? _olCd + 1 : pList.length;
        }
      }
      pList.splice(_olAt, 0, {name: "剧情大纲", role: "system", content: parts.outline,
        marker: false, enabled: true, group: "App 分段", injection_position: "", injection_depth: null});
    }
    /* 事件账本是 App 侧分段：与 outline 同法在 ST 预设里插一条 system 条目，
     * marker:false、group="App 分段"；蓝图关闭或无条目时不插，行为不变。 */
    if(parts.ledger){
      var _ldAt = _stMarkerIndex(pList, ["personaDescription"]);
      if(_ldAt < 0){
        var _ldSc = _stMarkerIndex(pList, ["scene"]);
        if(_ldSc >= 0) _ldAt = _ldSc + 1;
        else {
          var _ldCd = _stMarkerIndex(pList, ["charDescription"]);
          _ldAt = _ldCd >= 0 ? _ldCd + 1 : pList.length;
        }
      }
      pList.splice(_ldAt, 0, {name: "事件账本", role: "system", content: parts.ledger,
        marker: false, enabled: true, group: "App 分段", injection_position: "", injection_depth: null});
    }
    /* 背景音乐选曲是 App 侧分段：与 outline/ledger 同法在 ST 预设里插一条 system 条目，
     * marker:false、group="App 分段"；蓝图关闭/自动配乐关或手动接管时无内容不插。 */
    if(parts.bgm_auto){
      var _bgAt = _stMarkerIndex(pList, ["personaDescription"]);
      if(_bgAt < 0){
        var _bgSc = _stMarkerIndex(pList, ["scene"]);
        if(_bgSc >= 0) _bgAt = _bgSc + 1;
        else {
          var _bgCd = _stMarkerIndex(pList, ["charDescription"]);
          _bgAt = _bgCd >= 0 ? _bgCd + 1 : pList.length;
        }
      }
      pList.splice(_bgAt, 0, {name: "背景音乐选曲", role: "system", content: parts.bgm_auto,
        marker: false, enabled: true, group: "App 分段", injection_position: "", injection_depth: null});
    }
    /* 历法 · 轴是 App 侧分段：与 outline/ledger 同法在 ST 预设里插一条 system 条目，
     * marker:false、group="App 分段"；蓝图关闭或无日期锚时不插，行为不变。 */
    if(parts.calendar){
      var _calAt = _stMarkerIndex(pList, ["personaDescription"]);
      if(_calAt < 0){
        var _calSc = _stMarkerIndex(pList, ["scene"]);
        if(_calSc >= 0) _calAt = _calSc + 1;
        else {
          var _calCd = _stMarkerIndex(pList, ["charDescription"]);
          _calAt = _calCd >= 0 ? _calCd + 1 : pList.length;
        }
      }
      pList.splice(_calAt, 0, {name: "历法 · 轴", role: "system", content: parts.calendar,
        marker: false, enabled: true, group: "App 分段", injection_position: "", injection_depth: null});
    }
    /* 事件线是 App 侧分段：与 outline/ledger 同法在 ST 预设里插一条 system 条目，
     * marker:false、group="App 分段"；蓝图关闭或无 active 线条时不插，行为不变。 */
    if(parts.lines){
      var _lnAt = _stMarkerIndex(pList, ["personaDescription"]);
      if(_lnAt < 0){
        var _lnSc = _stMarkerIndex(pList, ["scene"]);
        if(_lnSc >= 0) _lnAt = _lnSc + 1;
        else {
          var _lnCd = _stMarkerIndex(pList, ["charDescription"]);
          _lnAt = _lnCd >= 0 ? _lnCd + 1 : pList.length;
        }
      }
      pList.splice(_lnAt, 0, {name: "事件线", role: "system", content: parts.lines,
        marker: false, enabled: true, group: "App 分段", injection_position: "", injection_depth: null});
    }
    /* GM 事件调度与暗线池是 App 侧分段：与 outline/ledger 同法在 ST 预设里插一条
     * system 条目，marker:false、group="App 分段"；蓝图关闭或无内容时不插。 */
    if(parts.event_track){
      var _evAt = _stMarkerIndex(pList, ["personaDescription"]);
      if(_evAt < 0){
        var _evSc = _stMarkerIndex(pList, ["scene"]);
        if(_evSc >= 0) _evAt = _evSc + 1;
        else {
          var _evCd = _stMarkerIndex(pList, ["charDescription"]);
          _evAt = _evCd >= 0 ? _evCd + 1 : pList.length;
        }
      }
      pList.splice(_evAt, 0, {name: "GM 事件调度", role: "system", content: parts.event_track,
        marker: false, enabled: true, group: "App 分段", injection_position: "", injection_depth: null});
    }
    if(parts.darklines){
      var _dkAt = _stMarkerIndex(pList, ["personaDescription"]);
      if(_dkAt < 0){
        var _dkSc = _stMarkerIndex(pList, ["scene"]);
        if(_dkSc >= 0) _dkAt = _dkSc + 1;
        else {
          var _dkCd = _stMarkerIndex(pList, ["charDescription"]);
          _dkAt = _dkCd >= 0 ? _dkCd + 1 : pList.length;
        }
      }
      pList.splice(_dkAt, 0, {name: "暗线池", role: "system", content: parts.darklines,
        marker: false, enabled: true, group: "App 分段", injection_position: "", injection_depth: null});
    }
    if(sysPromptSeg && !_stHasMarker(pList, ["sysprompt"])){
      var _sAt = _stMarkerIndex(pList, ["personaDescription"]);
      if(_sAt >= 0) _sAt += 1;
      else {
        var _cdAt = _stMarkerIndex(pList, ["charDescription"]);
        _sAt = _cdAt >= 0 ? _cdAt : 0;
      }
      pList.splice(_sAt, 0, _stSynMarker("卡片系统提示", "sysprompt"));
    }
    if(parts.tags && !_stHasMarker(pList, ["tags"])){
      var _tAt = _stMarkerIndex(pList, ["sysprompt"]);
      if(_tAt >= 0) _tAt += 1;
      else {
        _tAt = _stMarkerIndex(pList, ["personaDescription"]);
        if(_tAt >= 0) _tAt += 1;
        else {
          _tAt = _stMarkerIndex(pList, ["charDescription"]);
          if(_tAt < 0) _tAt = 0;
        }
      }
      pList.splice(_tAt, 0, _stSynMarker("行为标签", "tags"));
    }
    if(parts.ooc && !_stHasMarker(pList, ["ooc"])){
      var _oAt = _stMarkerIndex(pList, ["tags"]);
      if(_oAt >= 0) _oAt += 1;
      else {
        _oAt = _stMarkerIndex(pList, ["sysprompt"]);
        if(_oAt >= 0) _oAt += 1;
        else {
          _oAt = _stMarkerIndex(pList, ["personaDescription"]);
          if(_oAt >= 0) _oAt += 1;
          else {
            _oAt = _stMarkerIndex(pList, ["charDescription"]);
            if(_oAt < 0) _oAt = 0;
          }
        }
      }
      pList.splice(_oAt, 0, _stSynMarker("OOC 纠错", "ooc"));
    }
    if(parts.flair && !_stHasMarker(pList, ["flair"])){
      var _fAt = _stMarkerIndex(pList, ["charPersonality"]);
      if(_fAt >= 0) _fAt += 1;
      else {
        var _exAt = _stMarkerIndex(pList, ["dialogueExamples"]);
        if(_exAt < 0) _exAt = _stMarkerIndex(pList, ["scenario"]);
        _fAt = _exAt >= 0 ? _exAt : pList.length;
      }
      pList.splice(_fAt, 0, _stSynMarker("文风档", "flair"));
    }
    /* 写作规则 prompt 组：经典序优先级 7.5（persona 后、sysprompt 附近），
     * 放在已合成的 sysprompt/tags/ooc 之后定位到 sysprompt 之后（无 sysprompt 则
     * persona 之后），即 sysprompt 7 → rules_prompt 7.5 → tags 8 → ooc 9；
     * 蓝图关闭/无规则时不插，不改变现有条目顺序。 */
    if(__rulesPromptText && !__bpOff("rules_prompt")){
      var _rprAt = _stMarkerIndex(pList, ["sysprompt"]);
      if(_rprAt >= 0) _rprAt += 1;
      else {
        var _rprP = _stMarkerIndex(pList, ["personaDescription"]);
        _rprAt = _rprP >= 0 ? _rprP + 1 : pList.length;
      }
      pList.splice(_rprAt, 0, {name: "写作规则·提示", role: "system", content: __rulesPromptText,
        marker: false, enabled: true, group: "App 分段", injection_position: "", injection_depth: null});
    }
    /* 2026-12-12 P0: worldInfoBefore 此前恒为空串（marker 在预设里但永远
     * 注入不到东西）。世界书默认段优先落 before 槽；预设只有 after 时回落
     * after（向后兼容）；两个槽都没有时合成 worldInfoBefore，世界书不得
     * 静默丢失。只注入一次，避免 before/after 同时存在时重复。 */
    if(!__bpOff("lore") && loreRes.text){
      if(_stHasMarker(pList, ["worldInfoBefore"])){
        parts.loreBefore = loreRes.text + "\n" + LORE_CONSTRAINT;
      }else if(_stHasMarker(pList, ["worldInfoAfter"])){
        parts.lore = loreRes.text + "\n" + LORE_CONSTRAINT;
      }else{
        var _wbAt = _stMarkerIndex(pList, ["charPersonality"]);
        if(_wbAt < 0) _wbAt = _stMarkerIndex(pList, ["charDescription"]);
        if(_wbAt >= 0) _wbAt += 1;
        else {
          _wbAt = _stMarkerIndex(pList, ["chatHistory"]);
          if(_wbAt < 0) _wbAt = pList.length;
        }
        pList.splice(_wbAt, 0, _stSynMarker("世界书(前)", "worldInfoBefore"));
        parts.loreBefore = loreRes.text + "\n" + LORE_CONSTRAINT;
      }
    }
    var stPost = postInstructions(name, ctx.pov, ctx.person) + (card.postHistoryInstructions || "")
      + (preset.lengthFloor ? LENGTH_FLOOR_INSTR : "") + (ctx.concise ? CONCISE_INSTR : "");
    var stReserve = estTokens(stPost) + 32;
    var stAvail = Math.max(0, avail - stReserve);
    capPresetStyle(pList, Math.floor(stAvail * BUDGET_POLICY.presetStyleRatio));
    var fullCost = RP_PRESET.sysTokens({prompts: pList}, parts);
    if(fullCost > stAvail){
      var fixedParts = Object.assign({}, parts);
      Object.keys(fixedParts).forEach(function(pk){
        if(typeof fixedParts[pk] === "string" && pk !== "charName" && pk !== "userName") fixedParts[pk] = "";
      });
      var fixedCost = RP_PRESET.sysTokens({prompts: pList}, fixedParts);
      var hardBlocks = [];
      if(memSeg && !__bpOff("memory")) hardBlocks.push("【长期记忆】\n" + MEM_CONSTRAINT);
      if(ctx.epistemicText) hardBlocks.push(String(ctx.epistemicText));
      if(rel && !__bpOff("relations")) hardBlocks.push("【人物关系】\n" + REL_CONSTRAINT);
      var hardText = hardBlocks.join("\n\n"), hardCost = estTokens(hardText);
      var appAvail = Math.max(0, stAvail - fixedCost - Math.min(512, Math.floor(stAvail * 0.2)));
      var kept = [], keptCost = 0;
      var coreKinds = {identity: true, core: true, speech: true, timeline: true, relations: true};
      var orderedPerm = perm.slice().sort(function(a, b){
        if(!__distillCard) return a.pri - b.pri;
        var ac = coreKinds[a.kind] ? 0 : 1, bc = coreKinds[b.kind] ? 0 : 1;
        return ac - bc || a.pri - b.pri;
      });
      var coreLeft = __distillCard
        ? Math.min(Math.max(0, appAvail - hardCost),
          Math.max(BUDGET_POLICY.distillCoreMin, Math.floor(stAvail * BUDGET_POLICY.distillCoreRatio)))
        : 0;
      for(var pi = 0; pi < orderedPerm.length; pi++){
        var pseg = orderedPerm[pi];
        var isCoreSeg = __distillCard && !!coreKinds[pseg.kind];
        var ptxt = pseg.text.replace(MEM_CONSTRAINT, "").replace(REL_CONSTRAINT, "");
        var bodyAvail = Math.max(0, appAvail - hardCost - keptCost);
        if(isCoreSeg){
          var coreShare = pseg.kind === "identity" ? 0.12
            : (pseg.kind === "core" ? 0.55 : (pseg.kind === "speech" ? 0.2
              : (pseg.kind === "timeline" ? 0.45 : 0.15)));
          var coreCap = Math.ceil(coreLeft * coreShare);
          if(pseg.kind === "timeline") coreCap = Math.max(120, coreCap);
          bodyAvail = Math.min(bodyAvail, coreCap);
        }
        var clipped = clipTokens(ptxt, bodyAvail);
        var pt = estTokens(clipped);
        if(clipped && keptCost + pt + hardCost <= appAvail){ kept.push(clipped); keptCost += pt; if(isCoreSeg) coreLeft -= pt; }
        else stDropped.push(pseg.kind);
      }
      Object.keys(parts).forEach(function(pk){
        if(typeof parts[pk] === "string" && pk !== "charName" && pk !== "userName") parts[pk] = "";
      });
      parts.charDesc = clipTokens(kept.join("\n\n") + (hardText ? "\n\n" + hardText : ""), appAvail,
        [MEM_CONSTRAINT, REL_CONSTRAINT, ctx.epistemicText || ""]);
      stDropped.push("App 分段按优先级裁剪");
    }
    var pUsed = (typeof RP_PRESET.sysTokens === "function") ? RP_PRESET.sysTokens({prompts: pList}, parts) : 0;
    var guard = 0;
    while(pUsed > stAvail && guard++ < 200){
      var di = -1;
      for(var qi = 0; qi < pList.length; qi++)
        if(!pList[qi].marker && pList[qi].role === "system"){ di = qi; break; }
      if(di < 0){
        if(!parts.charDesc) break;
        var beforeClip = parts.charDesc;
        parts.charDesc = clipTokens(beforeClip, Math.max(0, estTokens(beforeClip) - 160),
          [MEM_CONSTRAINT, REL_CONSTRAINT, ctx.epistemicText || ""]);
        if(parts.charDesc === beforeClip) break;
        stDropped.push("角色段超预算截短");
        pUsed = RP_PRESET.sysTokens({prompts: pList}, parts);
        continue;
      }
      stDropped.push(pList[di].name);
      pList.splice(di, 1);
      pUsed = RP_PRESET.sysTokens({prompts: pList}, parts);
    }
    used = pUsed;
    left = Math.max(0, stAvail - used);
    var hpSt = planHistory(src, left);
    hist = hpSt.hist; hUsed = hpSt.hUsed; hDropped = hpSt.hDropped;
    hKeep = hpSt.keep; hDrop = hpSt.drop;
    /* ST 段来源快照 */
    Object.keys(parts).forEach(function(pk){
      if(pk === "charName" || pk === "userName" || pk === "history") return;
      if(typeof parts[pk] === "string" && parts[pk]){
        segments.push({role: "system", kind: pk,
          sourcePath: SEG_SOURCE[pk] || ("stPreset→" + pk),
          tokens: estTokens(parts[pk]), text: parts[pk], included: true, merged: true});
      }
    });
    (pList || []).forEach(function(pe, pxi){
      if(!pe || pe.enabled === false || pe.marker) return;
      if(!pe.content) return;
      segments.push({role: pe.role || "system", kind: "stPreset",
        sourcePath: "stPreset#" + String(pe.identifier || pe.name || pxi),
        tokens: estTokens(String(pe.content)), text: String(pe.content), included: true});
    });
    hpSt.keep.forEach(function(k){
      segments.push({role: k.role, kind: "history",
        sourcePath: "history#" + k.index, tokens: k.tokens,
        text: (src[k.index] && src[k.index].content) || "", included: true});
    });
    parts.history = withDepthLore(hist);
    messages = RP_PRESET.assemble({prompts: pList}, parts);
    if(ctx.concise){ /* 简洁指令并入首条 system */
      for(var ci = 0; ci < messages.length; ci++)
        if(messages[ci].role === "system"){ messages[ci].content += "\n\n" + CONCISE_INSTR; break; }
    }
    /* 2026-11-03: ST 路径 charPers 恒注入叙事者指令, 但经典路径末尾的
     * 【玩家行动铁律】(postInstructions) 在此原本缺席——ST 预设聊天里
     * 代写主角无规则可拦。与经典路径同构: 铁律作为最后一条 system 压尾。 */
    post = postInstructions(name, ctx.pov, ctx.person);
    if(card.postHistoryInstructions) post += "\n" + String(card.postHistoryInstructions).trim();
    post = subMacros(post, name, ctx.personaName);
    if(preset.lengthFloor) post += "\n" + LENGTH_FLOOR_INSTR;
    /* 2026-12-12 N1: depth_prompt 此前只在经典分支插入, ST 预设聊天静默丢失。
     * 按 assemble 产出里历史块的实际末尾定位, 距末尾 depth 条处插入;
     * 无历史时落在铁律之前。 */
    if(card.depthPrompt && card.depthPrompt.prompt){
      var _hEnd = messages.length;
      if(hist.length){
        var _lh = hist[hist.length - 1];
        for(var hx = messages.length - 1; hx >= 0; hx--)
          if(messages[hx].role === _lh.role && messages[hx].content === _lh.content){ _hEnd = hx + 1; break; }
      }
      var _sdd = Math.max(0, Math.min(hist.length, card.depthPrompt.depth || 0));
      var _dpt = subMacros(card.depthPrompt.prompt, name, ctx.personaName);
      messages.splice(_hEnd - _sdd, 0, {role: card.depthPrompt.role || "system",
        content: _dpt});
      segments.push({role: card.depthPrompt.role || "system", kind: "depthPrompt",
        sourcePath: "card.depthPrompt", tokens: estTokens(_dpt), text: _dpt,
        included: true, messageIndex: _hEnd - _sdd});
    }
    messages.push({role: "system", content: post});
    segments.push({role: "system", kind: "post", sourcePath: "prompt.js→postInstructions",
      tokens: estTokens(post), text: post, included: true, messageIndex: messages.length - 1});
    sysText = messages.map(function(mm){ return "[" + mm.role + "]\n" + mm.content; }).join("\n\n");
    /* 2026-12-12 S4: 诊断统计改用 ST 组装的真实数据, 不再沿用经典 perm 循环结果。 */
    dropped = stDropped.slice();
    segTokens = {};
    Object.keys(parts).forEach(function(pk){
      if(pk === "charName" || pk === "userName") return;
      if(typeof parts[pk] === "string" && parts[pk]) segTokens[pk] = estTokens(parts[pk]);
    });
  }else{
  var hpC = planHistory(src, left);
  hist = hpC.hist; hUsed = hpC.hUsed; hDropped = hpC.hDropped;
  hKeep = hpC.keep; hDrop = hpC.drop;

  sysText = sysParts.join("\n\n");
  /* ST 宏全局替换(酒馆卡 description/personality 常带 {{char}}/{{user}}, 不替换模型看到字面宏) */
  sysText = subMacros(sysText, name, ctx.personaName);
  if(ctx.concise) sysText += "\n\n" + CONCISE_INSTR; /* #15 简洁回复指令 */
  messages = [{role: "system", content: sysText}];
  messages = messages.concat(withDepthLore(hist));
  hKeep.forEach(function(hk, hki){
    segments.push({role: hk.role, kind: "history", sourcePath: "history#" + hk.index,
      tokens: hk.tokens, text: (src[hk.index] && src[hk.index].content) || "",
      included: true, messageIndex: 1 + hki});
  });
  post = postInstructions(name, ctx.pov, ctx.person);
  /* P0 卡兼容: 卡片 post_history_instructions 拼到 post-history 位置 (ST 语义: 历史之后、生成之前) */
  if(card.postHistoryInstructions) post += "\n" + String(card.postHistoryInstructions).trim();
  post = subMacros(post, name, ctx.personaName);
  if(preset.lengthFloor) post += "\n" + LENGTH_FLOOR_INSTR;
  messages.push({role: "system", content: post});
  segments.push({role: "system", kind: "post", sourcePath: "prompt.js→postInstructions",
    tokens: estTokens(post), text: post, included: true, messageIndex: messages.length - 1});
  /* P0 卡兼容 v3: depth_prompt 按 depth 插到历史中 (ST 语义: 距末尾 depth 条消息处) */
  if(card.depthPrompt && card.depthPrompt.prompt){
    var dd = Math.max(0, Math.min(hist.length, card.depthPrompt.depth || 0));
    var at = 1 + hist.length - dd;
    var dpTxt = subMacros(card.depthPrompt.prompt, name, ctx.personaName);
    messages.splice(at, 0, {role: card.depthPrompt.role || "system",
      content: dpTxt});
    segments.push({role: card.depthPrompt.role || "system", kind: "depthPrompt",
      sourcePath: "card.depthPrompt", tokens: estTokens(dpTxt), text: dpTxt,
      included: true, messageIndex: at});
  }
  }

  /* 本轮增补指令(掷骰判定等, 调用方按本轮消息生成): 与玩家行动铁律同位压尾,
   * 经典与 ST 两条组装路径都生效; 穿越路径有自己的同名机制, 不走这里。 */
  var _pvTail = ""; /* S3: ST 分支 sysText 已含铁律, 预览只追加压尾增补 */
  var _tailLeft = Math.max(0, avail - used - hUsed);
  if(ctx.extraPrompt){
    var _extraText = clipTokens(String(ctx.extraPrompt), _tailLeft);
    var _extraTokens = estTokens(_extraText);
    if(_extraText){
      messages.push({role: "system", content: _extraText});
      segments.push({role: "system", kind: "extraPrompt", sourcePath: "ctx.extraPrompt",
        tokens: _extraTokens, text: _extraText, included: true, messageIndex: messages.length - 1});
      used += _extraTokens; _tailLeft -= _extraTokens;
      post += "\n\n" + _extraText;
      _pvTail += "\n\n" + _extraText;
    }else segments.push({role: "system", kind: "extraPrompt", sourcePath: "ctx.extraPrompt",
      tokens: estTokens(String(ctx.extraPrompt)), text: String(ctx.extraPrompt), included: false,
      reason: "over-budget", merged: true});
  }

  /* 飞轮纠偏回注（2026-12-02）：诊断台账未闭环问题的纠正指令，与本轮增补同位压尾；
   * 条目被复查判 gone（verified）后自动不再注入。经典与 ST 两条路径都生效。 */
  try{
    var _dirBlk = (typeof RP_AILOG !== "undefined" && RP_AILOG.directiveBlock) ? RP_AILOG.directiveBlock() : "";
    if(_dirBlk){
      var _dirText = clipTokens(_dirBlk, _tailLeft);
      var _dirTokens = estTokens(_dirText);
      if(_dirText){
        messages.push({role: "system", content: _dirText});
        segments.push({role: "system", kind: "directive", sourcePath: "RP_AILOG.directiveBlock",
          tokens: _dirTokens, text: _dirText, included: true, messageIndex: messages.length - 1});
        used += _dirTokens; _tailLeft -= _dirTokens;
        post += "\n\n" + _dirText; _pvTail += "\n\n" + _dirText;
      }else segments.push({role: "system", kind: "directive", sourcePath: "RP_AILOG.directiveBlock",
        tokens: estTokens(_dirBlk), text: _dirBlk, included: false, reason: "over-budget", merged: true});
    }
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }

  /* 2026-12-16 ST 正则兼容: 预设的 promptOnly 脚本 + 当前角色卡局部正则按
   * placement/role、depth 作用于发出去的 messages（不改存储）。
   * 预设照旧；卡脚本按当前传入的卡解析（取不到则空），切卡不串用。 */
  try{
    var __stRegexScripts = (stP && stP.regexScripts) ? stP.regexScripts.slice() : [];
    if(stP && stP.regexScripts){
      if(typeof RP_PRESET !== "undefined" && RP_PRESET && typeof RP_PRESET.effectiveRegexScripts === "function"){
        __stRegexScripts = RP_PRESET.effectiveRegexScripts(stP);
      }else{
        var __rt = (typeof RP_TAGS !== "undefined" && RP_TAGS) ||
          (typeof window !== "undefined" && window.RP_TAGS) || null;
        if(__rt && typeof __rt.filterRegexScripts === "function")
          __stRegexScripts = __rt.effectiveRegexScripts(stP.regexScripts, stP.id || "", null);
      }
    }
    __stRegexScripts = __stRegexScripts.filter(function(r){ return r && !r.disabled; });
    if(typeof RP_CARD_REGEX !== "undefined" && RP_CARD_REGEX.activeScripts){
      var __cardRegexScripts = RP_CARD_REGEX.activeScripts(card);
      if(__cardRegexScripts && __cardRegexScripts.length)
        __stRegexScripts = __stRegexScripts.concat(__cardRegexScripts);
    }
    __stRegexScripts = __stRegexScripts.filter(function(r){ return r && !r.disabled; });
    if(__stRegexScripts.length && typeof RP_ST_REGEX !== "undefined" && RP_ST_REGEX.applyPrompt){
      messages = RP_ST_REGEX.applyPrompt(messages, __stRegexScripts, {userName: ctx.personaName, charName: name});
    }
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }

  /* 变量更新块兼容（不发送）：出站 assistant 消息剥离变量块（新建对象，不改入参/历史存储）。
   * 默认开；设置页关闭 varBlockHide 后保持原样出站。 */
  try{
    var __vbHide = true;
    if(typeof getRpCfg === "function"){
      var __vbCfg = getRpCfg();
      if(__vbCfg && __vbCfg.varBlockHide === false) __vbHide = false;
    }
    if(__vbHide && typeof RP_VARBLOCK !== "undefined" && RP_VARBLOCK && typeof RP_VARBLOCK.stripBlocks === "function"){
      var __vbMsgs = null;
      for(var __vbi = 0; __vbi < messages.length; __vbi++){
        var __vbm = messages[__vbi];
        if(!__vbm || __vbm.role !== "assistant" || __vbm.content == null) continue;
        var __vbs = String(__vbm.content);
        var __vbOut = RP_VARBLOCK.stripBlocks(__vbs);
        if(__vbOut !== __vbs){
          if(!__vbMsgs) __vbMsgs = messages.slice();
          __vbMsgs[__vbi] = {role: __vbm.role, content: __vbOut};
        }
      }
      if(__vbMsgs) messages = __vbMsgs;
    }
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }

  /* 写作规则 chat 组：按约定不塞进 systemParts，而是在最终 messages 末尾追加
   * 一条 {role:"system", content}（depth 0）。经典与 ST 两条分支共用此出口，
   * 蓝图关闭 rules_chat 或无规则时不追加，零变化。 */
  var __rulesChatAppended = false;
  if(__rulesChatText && !(__bp && __bp.rules_chat === false)){
    messages.push({role: "system", content: __rulesChatText});
    __rulesChatAppended = true;
    try{ segTokens.rules_chat = estTokens(__rulesChatText); }catch(e){}
  }
  /* 段评附加：独立 system 段放在正文/输出格式等全部指令之后（压尾），不污染旧段。
   * 默认关闭时 __pcommentsText 为空串，不追加消息、不改预览。 */
  var __pcommentsAppended = false;
  if(__pcommentsText){
    messages.push({role: "system", content: __pcommentsText});
    __pcommentsAppended = true;
    try{ segTokens.pcomments = estTokens(__pcommentsText); }catch(e){}
  }
  var __memorySlotsAppended = false;
  if(__memorySlotsText){
    messages.push({role: "system", content: __memorySlotsText});
    __memorySlotsAppended = true;
    try{ segTokens.memory_slots = estTokens(__memorySlotsText); }catch(e){}
  }
  var __componentsAppended = false;
  if(__componentsText){
    messages.push({role: "system", content: __componentsText});
    __componentsAppended = true;
    try{ segTokens.components = estTokens(__componentsText); }catch(e){}
  }
  var __zonesAppended = false;
  if(__zonesText){
    messages.push({role: "system", content: __zonesText});
    __zonesAppended = true;
    try{ segTokens.zones = estTokens(__zonesText); }catch(e){}
  }
  var __adultAppended = false;
  if(__adultText){
    messages.push({role: "system", content: __adultText});
    __adultAppended = true;
    try{ segTokens.adult = estTokens(__adultText); }catch(e){}
  }
  /* 点 · 每日日程：独立 system 段压尾；无数据时不追加消息、不改预览。 */
  var __pointsAppended = false;
  if(__pointsText){
    messages.push({role: "system", content: __pointsText});
    __pointsAppended = true;
    try{ segTokens.points = estTokens(__pointsText); }catch(e){}
  }

  var __msgTokens = 0;
  for(var mti = 0; mti < messages.length; mti++)
    __msgTokens += estTokens(messages[mti] && messages[mti].content);
  lastAssembly = {
    id: "A" + Date.now().toString(36) + (assemblySeq++).toString(36),
    version: 1,
    preset: preset.name,
    stPreset: stName,
    budget: {maxCtx: maxCtx, response: reserve, priming: priming, avail: avail,
      stAvail: stP ? stAvail : null, sysTokens: used, histTokens: hUsed, histAvail: left},
    segments: segments,
    historyKeep: hKeep,
    historyDrop: hDrop,
    worldbookDiagnostics: loreDiagnostics,
    memoryRows: memRows,
    memoryApplicability: memRes && memRes.memoryApplicability ? memRes.memoryApplicability : null,
    knowledgeFilter: __kfDiag,
    plotDecision: getPlotDecision(),
    directorControl: (getPlotDecision() && getPlotDecision().directorControl) || null,
    droppedSegs: dropped.slice(),
    totals: {sysTokens: used, histTokens: hUsed, messagesTokens: __msgTokens,
      messageCount: messages.length},
    concise: !!ctx.concise
  };
  return {
    messages: messages,
    stats: {maxCtx: maxCtx, avail: avail, sysTokens: used, histTokens: hUsed,
            histKept: hist.length, histDropped: hDropped, droppedSegs: dropped,
            segTokens: segTokens, memPools: memRes ? memRes.pools : null,
            memHits: memRes ? memRes.hits : null, /* S-4 召回指示器: 本次注入的记忆段标签 */
            loreHits: loreHitTitles, loreHitDetails: loreHitDetails, preset: preset.name, concise: !!ctx.concise,
            plotDecision: getPlotDecision(), stPreset: stName, stDropped: stDropped},
    preview: (stP ? (sysText + _pvTail) : (sysText + "\n\n" + post)) +
      (__rulesChatAppended ? "\n\n" + __rulesChatText : "") +
      (__pcommentsAppended ? "\n\n" + __pcommentsText : "") +
      (__memorySlotsAppended ? "\n\n" + __memorySlotsText : "") +
      (__componentsAppended ? "\n\n" + __componentsText : "") +
      (__zonesAppended ? "\n\n" + __zonesText : "") +
      (__adultAppended ? "\n\n" + __adultText : "") +
      (__pointsAppended ? "\n\n" + __pointsText : ""),
    lastAssembly: lastAssembly,
  };
}

var __api = {
  buildMessages: buildMessages, postInstructions: postInstructions, PRESETS: PRESETS, gateByCitations: gateByCitations,
  setPlotDecision: setPlotDecision, getPlotDecision: getPlotDecision,
  estTokens: estTokens, clipTokens: clipTokens, renderFields: renderFields, LAYERS: LAYERS, matchLore: matchLore,
  buildLore: buildLore, loreForKnower: loreForKnower, LABELS: LABELS, buildExamples: buildExamples,
  BUDGET_POLICY: BUDGET_POLICY,
  blueprint: blueprint, setBlueprintSeg: setBlueprintSeg, blueprintHist: blueprintHist,
  restoreBlueprint: restoreBlueprint, bpDiff: bpDiff, blueprintKinds: BP_DISABLEABLE,
  _rulesScopeFor: _rulesScopeFor, _rulesCharacterKey: _rulesCharacterKey,
  studyPromptFor: studyPromptFor,
  _quickScopeFor: _quickScopeFor, _quickCharacterKey: _quickCharacterKey,
  quickTextsFor: quickTextsFor, consumeQuickOnce: consumeQuickOnce,
  buildQuickBlock: buildQuickBlock,
  _linesScopeFor: _linesScopeFor,
  _pointsScopeFor: _pointsScopeFor,
  _eventsScopeFor: _eventsScopeFor, _darkScopeFor: _darkScopeFor,
  normalizeCfg: normalizeCfg, normalizeSelfcheckCfg: normalizeCfg,
  loadSelfcheckCfg: loadSelfcheckCfg, saveSelfcheckCfg: saveSelfcheckCfg,
  SELFCHECK_CFG_KEY: SELFCHECK_CFG_KEY, SELFCHECK_LAST_KEY: SELFCHECK_LAST_KEY,
  _selfcheckCharacterKey: _selfcheckCharacterKey, _selfcheckTextFor: _selfcheckTextFor,
  buildSeparateInjection: buildSeparateInjection,
  CONCISE_INSTR: CONCISE_INSTR, subMacros: subMacros,
  FLAIR: FLAIR, flairInstr: flairInstr,
  STAGE_ORDER: STAGE_ORDER, STAGE_LABEL: STAGE_LABEL,
  getLastAssembly: function(){ return lastAssembly; }
};
try{
  Object.defineProperty(__api, "lastAssembly", {
    get: function(){ return lastAssembly; }, enumerable: true, configurable: true
  });
}catch(e){ __api.lastAssembly = lastAssembly; }
return __api;
})();
try{ if(typeof window !== "undefined") window.RP_PROMPT = RP_PROMPT; }catch(e){ console.warn('[fusheng]', e && e.message || e); }


/* ===== 通用剧本包知识边界 / 防剧透层（原 rp/knowledge.js，随 prompt.js 启动加载） ===== */
/* 通用剧本包知识边界 / 防剧透层（P1）
 *
 * 数据来源：剧本包 pkg.knowledge（导入/导出随 meta 携带），或内置注册表
 * window.__FS_PKG_KNOWLEDGE__[pkgId]。不再按包 id 写死任何剧情。
 *
 * 最小 schema：
 * knowledge = {
 *   secrets: [{
 *     id, label,                 // label 只在揭示后注入 prompt；揭示前用 alias/代号
 *     revealAt,                  // stage 索引（0 起）达到后才允许旁白/选项/模型明示
 *     clue,                      // 揭示前的提示口径
 *     pair: [A, B],              // 可选：揭示前遮罩「A（B）/A就是B/A是B」等确认句
 *     rewrites: [{before, find, replace, pattern, flags}], // 包内文本遮罩规则
 *     knowers: {角色名: {suspectAt, knowAt}}
 *   }],
 *   prompts: [{min, max, stages, text}], // 按幕追加的边界口径
 *   rewrites: [...],           // 包级文本遮罩规则
 *   instruction: "..."         // 额外总则
 * }
 *
 * 约定：
 * - 揭示前不把 secret.label / text 放进入 prompt；角色状态只显示「知道/怀疑/不知道」；
 * - 字符串过 maskText；对象带 revealAt 或 {secret, knower} 在未满足时直接剔除；
 * - 角色状态由 knowers 计算，并同时约束旁白、选项与角色行动。
 */
var RP_KNOWLEDGE = (function(){
"use strict";
var STATE_CN = { know: "知道", suspect: "怀疑", unknown: "不知道" };

function _warn(e){ try{ console.warn('[fusheng]', e && e.message || e); }catch(_e){} }
function _pkgId(id){
  var s = String(id == null ? "" : id);
  return s.indexOf("distill_") === 0 ? s.slice(8) : s;
}
function _stageNum(v){ var n = Number(v); return (isFinite(n) && n >= 0) ? Math.floor(n) : 0; }
function _asStage(v, def){ var n = Number(v); return (isFinite(n) && n >= 0) ? Math.floor(n) : def; }

function metaFor(runIdOrPkg){
  try{
    var id = _pkgId(runIdOrPkg);
    if(!id) return null;
    var pkg = null;
    try{ if(typeof DISTILL_PACKAGE !== "undefined" && DISTILL_PACKAGE && DISTILL_PACKAGE.getPackage) pkg = DISTILL_PACKAGE.getPackage(id); }catch(e){}
    var m = (pkg && pkg.knowledge) ? pkg.knowledge : null;
    if(!m && typeof window !== "undefined" && window && window.__FS_PKG_KNOWLEDGE__) m = window.__FS_PKG_KNOWLEDGE__[id] || null;
    if(!m || typeof m !== "object") return null;
    return m;
  }catch(e){ _warn(e); return null; }
}
function hasKnowledge(runId){ return !!metaFor(runId); }

function _knowerObj(sec, name){
  if(!sec || !sec.knowers || typeof sec.knowers !== "object") return null;
  var k = sec.knowers[name];
  if(k == null) return null;
  if(typeof k === "number") return { knowAt: k };
  return k;
}
function _stateOf(sec, name, stage){
  var k = _knowerObj(sec, name);
  if(!k) return "unknown";
  var knowAt = _asStage(k.knowAt != null ? k.knowAt : k.at, null);
  var suspectAt = _asStage(k.suspectAt != null ? k.suspectAt : k.suspect, null);
  if(knowAt != null && stage >= knowAt) return "know";
  if(suspectAt != null && stage >= suspectAt) return "suspect";
  return "unknown";
}
function _revealed(sec, stage){
  var r = _asStage(sec && (sec.revealAt != null ? sec.revealAt : sec.revealAtStage), null);
  return r == null ? false : stage >= r;
}
function secretStates(runId, stage){
  var m = metaFor(runId); if(!m) return [];
  var st = _stageNum(stage);
  var out = [];
  (Array.isArray(m.secrets) ? m.secrets : []).forEach(function(sec, i){
    if(!sec || typeof sec !== "object") return;
    var states = {};
    Object.keys(sec.knowers || {}).forEach(function(name){ states[name] = _stateOf(sec, name, st); });
    out.push({ id: String(sec.id || ("secret-" + i)), label: String(sec.label || sec.id || ""),
      revealed: _revealed(sec, st), states: states });
  });
  return out;
}

function _applyRewrite(s, rw, stage){
  if(!rw || typeof rw !== "object") return s;
  var before = _asStage(rw.before != null ? rw.before : rw.beforeStage, null);
  if(before != null && stage >= before) return s;
  var from = _asStage(rw.from != null ? rw.from : rw.after, null);
  if(from != null && stage < from) return s;
  var to = (rw.replace != null) ? String(rw.replace) : "";
  if(typeof rw.pattern === "string" && rw.pattern){
    try{ return s.replace(new RegExp(rw.pattern, rw.flags || "g"), to); }catch(e){ return s; }
  }
  if(typeof rw.find === "string" && rw.find) return s.split(rw.find).join(to);
  return s;
}
function _escRe(v){ return String(v == null ? "" : v).replace(/[.*+?^${}()|[\]\\]/g, "\\$&"); }
function _maskPairs(s, sec, stage){
  if(!sec || !Array.isArray(sec.pair) || sec.pair.length < 2) return s;
  if(_revealed(sec, stage)) return s;
  var a = String(sec.pair[0] || ""), b = String(sec.pair[1] || "");
  if(!a || !b) return s;
  var A = _escRe(a), B = _escRe(b);
  var reps = [
    [new RegExp(A + "\\s*[（(][^）)]*" + B + "[^）)]*[）)]", "g"), a],
    [new RegExp(B + "\\s*[（(][^）)]*" + A + "[^）)]*[）)]", "g"), b],
    [new RegExp("确认\\s*" + A + "\\s*(?:就是|是|为|=|＝)?\\s*" + B, "g"), "怀疑" + a + "与" + b + "有关联"],
    [new RegExp("确认\\s*" + B + "\\s*(?:就是|是|为|=|＝)?\\s*" + A, "g"), "怀疑" + b + "与" + a + "有关联"],
    [new RegExp(A + "\\s*(?:就是|是|为|=|＝)\\s*" + B, "g"), a + "与" + b + "的关联尚未确认"],
    [new RegExp(B + "\\s*(?:就是|是|为|=|＝)\\s*" + A, "g"), b + "与" + a + "的关联尚未确认"],
    [new RegExp(A + "\\s*[\\/／]\\s*" + B, "g"), a],
    [new RegExp(B + "\\s*[\\/／]\\s*" + A, "g"), b]
  ];
  for(var i = 0; i < reps.length; i++) s = s.replace(reps[i][0], reps[i][1]);
  return s;
}
function maskText(runId, text, stage){
  var s = String(text == null ? "" : text);
  if(!s) return s;
  var m = metaFor(runId); if(!m) return s;
  var st = _stageNum(stage);
  (Array.isArray(m.rewrites) ? m.rewrites : []).forEach(function(rw){ s = _applyRewrite(s, rw, st); });
  (Array.isArray(m.secrets) ? m.secrets : []).forEach(function(sec){
    if(!sec || typeof sec !== "object") return;
    s = _maskPairs(s, sec, st);
    (Array.isArray(sec.rewrites) ? sec.rewrites : []).forEach(function(rw){ s = _applyRewrite(s, rw, st); });
  });
  return s;
}

function _filterDepth(runId, v, stage, depth){
  if(depth > 12) return v;
  if(typeof v === "string") return maskText(runId, v, stage);
  if(Array.isArray(v)){
    var arr = [];
    for(var i = 0; i < v.length; i++){
      var fi = _filterDepth(runId, v[i], stage, depth + 1);
      if(fi !== undefined) arr.push(fi);
    }
    return arr;
  }
  if(v && typeof v === "object"){
    if(v.revealAt != null){
      var ra = _asStage(v.revealAt, null);
      if(ra != null && _stageNum(stage) < ra) return undefined;
    }
    if(v.secret && v.knower){
      var m = metaFor(runId);
      var sec = m && (m.secrets || []).filter(function(x){ return x && String(x.id) === String(v.secret); })[0];
      if(sec){
        var state = _stateOf(sec, String(v.knower), _stageNum(stage));
        if(state !== "know") return undefined;
      }
    }
    var out = {};
    Object.keys(v).forEach(function(k){
      var fv = _filterDepth(runId, v[k], stage, depth + 1);
      if(fv !== undefined) out[k] = fv;
    });
    return out;
  }
  return v;
}
function filterValue(runId, value, stage){ return _filterDepth(runId, value, stage, 0); }

function _matchPromptRule(rule, stage){
  if(!rule || typeof rule !== "object") return false;
  if(Array.isArray(rule.stages) && rule.stages.map(_stageNum).indexOf(stage) < 0) return false;
  var mn = _asStage(rule.min != null ? rule.min : rule.after, null);
  var mx = _asStage(rule.max != null ? rule.max : rule.before, null);
  if(mn != null && stage < mn) return false;
  if(mx != null && stage >= mx) return false;
  return true;
}
function _stateLines(m, stage){
  var lines = [];
  (Array.isArray(m.secrets) ? m.secrets : []).forEach(function(sec, i){
    if(!sec || typeof sec !== "object") return;
    var kn = Object.keys(sec.knowers || {});
    if(!kn.length) return;
    var rev = _revealed(sec, stage);
    var label = rev ? String(sec.label || sec.id || ("秘密" + (i + 1))) : String(sec.alias || ("秘密#" + (i + 1)));
    var parts = kn.map(function(name){ return name + "：" + STATE_CN[_stateOf(sec, name, stage)]; });
    if(rev) lines.push("关于「" + label + "」：" + parts.join("；") + "。");
    else lines.push("尚未揭示的" + label + "（不得点名内容）：" + parts.join("；") + "。");
  });
  return lines;
}
function promptRule(runId, stage){
  var m = metaFor(runId); if(!m) return "";
  var st = _stageNum(stage);
  var out = [];
  (Array.isArray(m.prompts) ? m.prompts : []).forEach(function(rule){
    if(_matchPromptRule(rule, st) && rule.text) out.push(String(rule.text));
  });
  var stLines = _stateLines(m, st);
  if(stLines.length){
    out.push("【人物知识状态·本幕口径】" + stLines.join(" ") +
      " 旁白、选项与角色行动都必须遵守：不知道的角色不得说出、暗示或按该信息行动；只怀疑的角色只能依据线索试探；知道的角色也需符合其性格与立场，不得替旁白说破。");
  }
  if(m.instruction) out.push(String(m.instruction));
  return out.join("\n");
}

function stageForTrav(trav){
  try{
    if(!trav || !trav.plotrunId || typeof RP_PLOTRUN === "undefined" || !RP_PLOTRUN) return null;
    var st = RP_PLOTRUN.load(trav.plotrunId);
    if(!st || !st.stageId) return null;
    var stages = RP_PLOTRUN.listStages(trav.worldId) || [];
    for(var i = 0; i < stages.length; i++){
      if(stages[i] && stages[i].id === st.stageId) return i;
    }
    return null;
  }catch(e){ return null; }
}
function promptForTrav(trav){
  try{
    if(!trav || !trav.worldId) return "";
    var idx = stageForTrav(trav);
    if(idx == null) idx = _asStage(trav.entryChapter, 0);
    return promptRule(trav.worldId, idx);
  }catch(e){ return ""; }
}
function contextForTrav(trav){
  try{
    if(!trav || !trav.worldId) return null;
    var m = metaFor(trav.worldId); if(!m) return null;
    var idx = stageForTrav(trav);
    if(idx == null) idx = _asStage(trav.entryChapter, 0);
    return { stage: idx, runId: trav.worldId, meta: m,
      mask: function(t){ return maskText(trav.worldId, t, idx); },
      filter: function(v){ return filterValue(trav.worldId, v, idx); },
      prompt: promptRule(trav.worldId, idx) };
  }catch(e){ return null; }
}

function _maskObj(runId, o, stage, depth){
  if(depth > 12 || o == null) return o;
  if(typeof o === "string") return maskText(runId, o, stage);
  if(Array.isArray(o)) return o.map(function(x){ return _maskObj(runId, x, stage, depth + 1); });
  if(typeof o === "object"){
    var r = {};
    Object.keys(o).forEach(function(k){ r[k] = _maskObj(runId, o[k], stage, depth + 1); });
    return r;
  }
  return o;
}

return {
  version: 1,
  metaFor: metaFor,
  hasKnowledge: hasKnowledge,
  secretStates: secretStates,
  stateOf: _stateOf,
  isRevealed: _revealed,
  maskText: maskText,
  maskObject: function(runId, o, stage){ return _maskObj(runId, o, _stageNum(stage), 0); },
  filterValue: filterValue,
  promptRule: promptRule,
  promptForTrav: promptForTrav,
  stageForTrav: stageForTrav,
  contextForTrav: contextForTrav,
  stateLabel: function(s){ return STATE_CN[s] || STATE_CN.unknown; }
};
})();
if(typeof window !== "undefined" && window) window.RP_KNOWLEDGE = RP_KNOWLEDGE;
