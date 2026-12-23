/* App 端蒸馏核心 (2026-10-07 移植; 2026-11-28 升级为全套方案)。
 * 全套模式 (distill_prompt_full.js 在场时): 与 novel-distill 管线同源 ——
 * zaomeng+overlay 全套提示词、98 字段/24 组、出场门/占位词门禁/values 校验、
 * 字段级仲裁合并 (证据强度记账/冻结字段/冲突队列)、按角色串行增量链。
 * 旧简化模式 (17 字段批量 JSON) 保留为 legacy: batchProfiles:true 或无全套模块时走。
 * 分级蒸馏 (2026-12-03): opts.charModes 可按人分流 full 精蒸 / batch 粗蒸
 * (同一轮混跑, 见 distillNovelMixed), 粗蒸角色事后可单独精蒸补蒸升级。
 * localStorage 断点续跑两种模式通用 (checkpoint 形状不变)。 */
var DISTILL_CORE = (function(){
"use strict";

/* 画像字段唯一来源: 提示词、合并、质量门三处都从这里取,
 * 避免"提示词产出 8 个字段、质量门按 17 个算完整度"这类口径漂移。 */
var FIELD_SPEC = [
  ["core_identity", "一句话身份定位"],
  ["core_traits", "核心性格特征 (逗号分隔, 最多5个)"],
  ["speech_style", "说话方式描述"],
  ["typical_lines", "典型台词 (最多3句, 每句40字内)"],
  ["background", "背景经历摘要"],
  ["soul_goal", "核心追求"],
  ["key_bonds", "关键人物关系 (逗号分隔)"],
  /* evidence (关键证据原文引用) 已摘除 (2026-11-28 质量盘点 P1): 全套提示词
   * 根本不产出此字段 (证据走 evidence_source + 行内 [ch] 引用), 39 份存量档案
   * 填充为 0, 且无任何消费方 (prompt 不注入、档案页不展示) —— 留在核心字段集
   * 里只会让完整度永远差 1/17。证据组由 evidence_source 等字段承载。 */
  /* 外在集群: 官方 run 的 rp_cards 一直有这 10 个键(红楼梦/水浒/清安录都有),
   * 但本提示词历史上只产 8 字段 → 新书蒸馏出来的人物"没有外在",
   * 而 app 侧 prompt.js 早就登记渲染 —— 断层在这里, 不在渲染侧。
   * 顺序即提示词列举序, 也是批量 JSON 模板的键序(BATCH_FIELD_JSON 派生)。 */
  ["appearance_feature", "外貌特征 (长相/身形/年龄感; 随阶段有明显变化用分号分阶段列举)"],
  ["visual_identity", "视觉识别 (最具辨识度的整体形象, 一眼能认出的特点)"],
  ["physical_marks", "身体印记 (胎记/伤疤/纹印/残疾等, 没有就留空)"],
  ["voice_dressing", "声音着装 (嗓音/口音/常穿衣着服饰)"],
  ["signature_items", "随身物品 (标志性携带物, 如黛玉的花锄、宝钗的金锁)"],
  ["habit_action", "习惯动作 (反复出现的小动作与癖好, 如对镜泪透罗帕)"],
  ["carry_style", "举止风度 (体态/步态/待人接物的气度)"],
  ["others_impression", "他人印象 (书中他人对其外貌气质的评价或反应, 附 chunk_id)"],
  ["reputation", "外界评价 (名声/外号/口碑, 附 chunk_id)"],
  ["action_pattern", "行动模式 (典型行为方式与处事套路)"]
];
var PROFILE_FIELDS = FIELD_SPEC.map(function(f){ return f[0]; });
/* 全套字段: 核心字段集 (旧 17) 供质量门完整度打分与批量模式使用;
 * 全套模块在场时 PROFILE_FIELDS 升级为 98 字段 (解析/合并/落卡口径)。 */
var CORE_FIELDS = PROFILE_FIELDS.slice();
var FIELD_GROUPS = (typeof DISTILL_PROMPT_FULL !== "undefined" && DISTILL_PROMPT_FULL.groups) || null;
var FULL_MODE = !!FIELD_GROUPS;
if(FULL_MODE){
  PROFILE_FIELDS = [];
  FIELD_GROUPS.forEach(function(g){ g.fields.forEach(function(f){
    if(PROFILE_FIELDS.indexOf(f) < 0) PROFILE_FIELDS.push(f);
  }); });
}
/* 批量 JSON 模板的字符段从 FIELD_SPEC 派生: 历史上这里手抄了一遍 8 字段,
 * 提示词加字段而模板不加 → 模型按新口径产出也会被 parseBatch 当噪声丢掉。 */
var BATCH_FIELD_JSON = FIELD_SPEC.map(function(f){ return '"' + f[0] + '":""'; }).join(",");

var SYSTEM_PROMPT = `你是小说人物档案蒸馏器。从小说正文片段中提取指定人物的结构化档案。

## 输出格式 (Markdown)
${FIELD_SPEC.map(function(f){ return "- " + f[0] + ": " + f[1]; }).join("\n")}

## 来源标注 (四态, 借鉴 TavernWeave)
每个事实后必须标注来源状态:
- [canon:chunk_id] 原文有直接证据 (如: "黛玉葬花" [canon:ch003])
- [ref:chunk_id] 间接/旁证 (他人转述、侧面描写)
- [inference:chunk_id] 基于原文的合理推断 (需有依据, 不能凭空编)
- [unknown] 原文无依据, 不写内容, 字段留空

## 规则
1. 优先写 [canon], 其次 [ref], 谨慎用 [inference]
2. 证据不足的字段留空, 不写"未知"等占位词
3. 禁止编造原文没有的情节、人名、对话
4. 引用核验只能证明原句存在, 不能自动证明结论正确 —— 推断要保守
`;

async function distillOne(chunk, character, onProgress){
  if(FULL_MODE) return distillOneFull(chunk, character,
    (onProgress && typeof onProgress === "object") ? onProgress : {});
  // 摘录上限与分块上限保持一致 (DISTILL_CHUNK.MAX_CHARS): 块长超过上限时
  // 每块尾部会被永久丢弃, 且相邻块之间留下盲区——不报错, 只是"某情节没记住"。
  var cap = (typeof DISTILL_CHUNK !== "undefined" && DISTILL_CHUNK.MAX_CHARS) || 6000;
  var user = JSON.stringify({
    excerpt: chunk.text.slice(0, cap),
    chunk_id: chunk.id,
    character: character
  }, null, 1);
  /* 单发模式同样显式给上限: 字段扩到 17 个后 md 产出可达 2~3K token,
   * 不传 max_tokens 就跟着网关默认值(常见 1024/2048)被腰斩。 */
  var r = await DISTILL_LLM.chat([
    {role: "system", content: SYSTEM_PROMPT},
    {role: "user", content: user}
  ], {maxTokens: 6000, signal: (onProgress && onProgress.signal) || undefined, stage: "profile"});
  return {md: r.content, chunkId: chunk.id, character: character, stage: chunk.stage || "mid"};
}


/* ── 全套模式: 单人蒸馏 (管线同源请求形状) ─────────────────────────
 * system = zaomeng+overlay 全套提示词; user = REQUEST JSON
 * {excerpt, chunk_id, chunk_title, characters:[name], alias_map,
 *  update_mode: incremental|fresh, existing_profiles:{name: md}}。 */
async function distillOneFull(chunk, character, opts){
  opts = opts || {};
  var cap = (typeof DISTILL_CHUNK !== "undefined" && DISTILL_CHUNK.MAX_CHARS) || 6000;
  var req = {
    excerpt: chunk.text.slice(0, cap),
    chunk_id: chunk.id,
    chunk_title: chunk.title || "",
    characters: [character],
    alias_map: opts.aliasMap || {},
    update_mode: opts.existingMd ? "incremental" : "fresh"
  };
  if(opts.existingMd){
    req.existing_profiles = {};
    req.existing_profiles[character] = opts.existingMd;
  }
  var r = await DISTILL_LLM.chat([
    {role: "system", content: DISTILL_PROMPT_FULL.text + (opts.guidance ? "\n\n" + opts.guidance : "")},
    {role: "user", content: JSON.stringify(req, null, 1)}
  ], {maxTokens: 16000, signal: opts.signal, stage: "profile"});
  return {md: r.content, chunkId: chunk.id, character: character, stage: chunk.stage || "mid", full: true};
}

/* 畸形字段行剥离: 字段名夹汉字 (如 inner_conflict_两难) 的行整行丢弃,
 * 不让它混进上一字段的值 (管线侧同名教训)。 */
function stripMalformedLines(md){
  return String(md || "").split("\n").filter(function(ln){
    return !/^\s*-\s*[A-Za-z_][A-Za-z0-9_]*[一-鿿]/.test(ln);
  }).join("\n");
}

/* 【埋点-只统计】parseFullProfile 选段分类计数: 只累加, 不参与任何判定。
 * distillNovelFull 起始快照、结束算差值挂到返回值 (见该函数尾);
 * 累计值经导出 getParseStats() 读。类别:
 *   no_section 无 ## 段整份解析 / single_section 单段归属本人取段 /
 *   single_matched_other_rejected 单段明确是他人拒收 /
 *   single_nomatch_taken 单段无归属 (结构小标题) 按旧口径取段 /
 *   multi_matched_self 多段取本人段 / multi_matched_other_rejected 多段无本人段
 *   但有他人段拒收 / multi_nomatch_legacy 多段无任何归属保持旧全量口径。 */
var PARSE_STAT_KEYS = ["no_section", "single_section", "single_matched_other_rejected",
  "single_nomatch_taken", "multi_matched_self", "multi_matched_other_rejected", "multi_nomatch_legacy"];
var parseStats = {};
PARSE_STAT_KEYS.forEach(function(k){ parseStats[k] = 0; });
function bumpParseStat(k){ if(k in parseStats) parseStats[k]++; }
function snapshotParseStats(){ var o = {}; PARSE_STAT_KEYS.forEach(function(k){ o[k] = parseStats[k]; }); return o; }
function diffParseStats(before){ var o = {}; PARSE_STAT_KEYS.forEach(function(k){ o[k] = parseStats[k] - (before[k] || 0); }); return o; }

/* 【行为】段落归属: 一个 ## 标题最像哪个在册角色。
 * roster: [{name, terms:[本名+别名...]}]; 标题包含某角色本名/别名即候选,
 * 分数 = 命中串长 x2 + 本名加成 1: 长串优先 (贾宝玉 3 字胜宝玉 2 字,
 * 防子串陷阱); 同长时本名胜别名 (某串既是甲本名又是乙别名时归甲——
 * ## 宝玉 归宝玉本人, 不归以宝玉为别名的贾宝玉)。
 * 最高分唯一者为归属; 并列最高 = 歧义, 返回 null (不算任何一方的阳性证据)。 */
function sectionOwner(head, roster){
  var best = null, bestScore = 0, tie = false;
  roster.forEach(function(r){
    var score = 0;
    r.terms.forEach(function(term){
      if(!term || head.indexOf(term) < 0) return;
      var s = term.length * 2 + (term === r.name ? 1 : 0);
      if(s > score) score = s;
    });
    if(score > bestScore){ bestScore = score; best = r.name; tie = false; }
    else if(score && score === bestScore) tie = true;
  });
  return tie ? null : best;
}
/* opts.characters (在册角色名) + opts.aliasIndex (buildAliasIndex 产物) -> roster */
function buildRoster(characters, aliasIndex, target){
  var names = (characters || []).slice();
  if(target && names.indexOf(target) < 0) names.push(target);
  return names.map(function(name){
    return {name: name, terms: [name].concat((aliasIndex && aliasIndex[name]) || [])};
  });
}

/* 单段正文 -> 字段表: 跳过 ### 冲突备注节, 逐行取字段
 * (容忍 **field**: 与 **field": 误写)。只收小写 snake_case 名。
 * 独立成函数是为了多段无归属时逐段解析: 段标题/段尾续行不再跨段串味。 */
function parseFieldLines(lines){
  var fields = {}, curKey = null, curVal = [], skipSec = false;
  function flush(){ if(curKey) fields[curKey] = curVal.join("\n").trim(); }
  (lines || []).forEach(function(ln){
    var sec = ln.match(/^###\s+(.+)$/);
    if(sec){ flush(); curKey = null; curVal = []; skipSec = sec[1].indexOf("冲突备注") >= 0; return; }
    if(skipSec) return;
    var m = ln.match(/^\s*-\s*`?\*{0,2}([a-z][a-z0-9_]*)["”]?\*{0,2}`?\s*[:：]\s*(.*)$/);
    if(m){ flush(); curKey = m[1]; curVal = [m[2]]; }
    else if(curKey) curVal.push(ln);
  });
  flush();
  return fields;
}

/* 全套 md 解析: 先按 ## 角色名取节, 跳过 ### 冲突备注节,
 * 再逐行取字段 (容忍 **field**: 与 **field": 误写)。只收小写 snake_case 名。
 * opts 给了 characters+aliasIndex 时启用【行为】别名感知选段:
 * 只取归属目标角色的段; 无目标段但有段明确归属他人 = 整份是别人的档案,
 * 返回空 fields 并置 opts.out.crossname (调用方走既有重摇/门禁回路记 crossname);
 * 无任何段有归属 (结构性小标题) 时逐段独立解析, 先写优先, 禁止后段覆盖
 * 前段 (审计 #8: 旧口径退回全量 lines 会把跨段内容混在一起, 后写覆盖先写);
 * 单段无归属时只解析该段。无 opts 走旧子串口径。 */
function parseFullProfile(md, character, opts){
  opts = opts || {};
  var lines = stripMalformedLines(md).split("\n");
  var sections = [], cur = null;
  lines.forEach(function(ln){
    var h = ln.match(/^##\s+(.+)$/);
    if(h){ cur = {head: h[1], body: []}; sections.push(cur); }
    else if(cur) cur.body.push(ln);
  });
  var body = lines, rejected = false, category = "no_section", preParsed = null;
  if(sections.length && opts.characters){
    /* 【行为】别名感知 + 最长匹配选段 */
    var roster = buildRoster(opts.characters, opts.aliasIndex, character);
    var selfIdx = -1, otherIdx = -1;
    sections.forEach(function(sec, i){
      var owner = sectionOwner(sec.head, roster);
      if(owner === character && selfIdx < 0) selfIdx = i;
      else if(owner && otherIdx < 0) otherIdx = i;
    });
    if(selfIdx >= 0){
      body = sections[selfIdx].body;
      category = sections.length === 1 ? "single_section" : "multi_matched_self";
    }else if(otherIdx >= 0){
      /* 阳性证据才拒收: 有段明确是别人的、没段是目标的 */
      rejected = true; body = [];
      category = sections.length === 1 ? "single_matched_other_rejected" : "multi_matched_other_rejected";
    }else if(sections.length === 1){
      body = sections[0].body;
      category = "single_nomatch_taken";
    }else{
      /* 无归属多段: 逐段独立解析后合并, 先写优先。
       * 旧口径 body=lines 会把各段揉成一串: 段标题被当成上一字段的续行,
       * 同名后段字段又覆盖前段 (审计 #8)。逐段解析可同时消掉两个串味。 */
      preParsed = {};
      sections.forEach(function(sec){
        var pf = parseFieldLines(sec.body);
        Object.keys(pf).forEach(function(k){
          if(!(k in preParsed)) preParsed[k] = pf[k];
        });
      });
      category = "multi_nomatch_legacy";
    }
  }else if(sections.length){
    /* 旧口径 (无在册名单): 子串选段, 行为不变 */
    var pick = null;
    sections.forEach(function(sec){ if(!pick && sec.head.indexOf(character) >= 0) pick = sec; });
    var hit = !!pick;
    if(!pick && sections.length === 1) pick = sections[0];
    if(pick) body = pick.body;
    category = sections.length === 1 ? (hit ? "single_section" : "single_nomatch_taken")
                                     : (hit ? "multi_matched_self" : "multi_nomatch_legacy");
  }
  bumpParseStat(category); /* 【埋点-只统计】 */
  if(opts.out){ opts.out.category = category; opts.out.crossname = rejected; }
  return preParsed || parseFieldLines(body);
}

/* ── 三道门 (移植管线 distill.py 门禁, 口径一致) ─────────────────── */
var PLACEHOLDER_TOKENS = ["未判定", "未知", "证据不足", "待判定", "不详", "未提及"];
var VALUES_OK_RE = /^[^=；;]+=-?\d+\s*(?:[（(][^）)]*[）)])?\s*(?:[；;\/]\s*[^=；;]+=-?\d+\s*(?:[（(][^）)]*[）)])?\s*)*$/;
/* 返回第一个违规 {kind, field, value} 或 null。kind: placeholder|values|infant_psych。 */
/* 身高/体型数值证据门 (2026-11-28 一期验收实测): 弱模型会给 height 编数值
 * (苏清禾「[推测] 1.70米左右」——标了推测也是编的)。确定性剥离, 不触发重摇:
 * height/build 里出现的阿拉伯数字必须逐字在本块原文中出现, 否则删该字段;
 * 值剥掉 [推测]/引用后只剩「未明确」类占位短语的, 同样删 (留空才是诚实)。 */
function stripFabricatedMeasures(fields, chunkText){
  ["height", "build"].forEach(function(k){
    var v = fields[k];
    if(!v) return;
    var s = String(v);
    var bare = s.replace(/\[推测\]/g, "").replace(/\[[^\]]*\]/g, "").replace(/`/g, "").replace(/\s+/g, "");
    if(bare.length <= 8 && /^(未明确|未提及|没有描述|无描述|不详|未知)/.test(bare)){ delete fields[k]; return; }
    var nums = bare.match(/\d+(?:\.\d+)?/g);
    if(nums && chunkText){
      var ok = nums.every(function(n){ return chunkText.indexOf(n) >= 0; });
      if(!ok) delete fields[k];
    }
  });
}
/* 计数字段管线自动统计 (与管线 compute_profile_counts 同口径, 2026-12-01
 * 用户拍板: 不再让模型自报): chunk_count=出场块数, description_count=
 * 本名+别名总提及, dialogue/thought_count=含本名且含对白引号/心理词的
 * 句子数 (证据量代理指标, 非逐句归属判定)。 */
var COUNT_FIELDS = ["description_count", "dialogue_count", "thought_count", "chunk_count"];
var THOUGHT_WORDS = ["心想", "暗道", "暗想", "心里", "心头", "念头", "思绪", "想"];
function stripModelCounts(fields){
  COUNT_FIELDS.forEach(function(k){ delete fields[k]; });
}
function computeProfileCounts(chunks, charName, aliasMap){
  var names = [charName];
  Object.keys(aliasMap || {}).forEach(function(a){
    if(aliasMap[a] === charName && a !== charName) names.push(a);
  });
  var nChunks = 0, nMentions = 0, nDlg = 0, nThought = 0;
  (chunks || []).forEach(function(ch){
    var text = (ch && ch.text) || "";
    var cnt = 0;
    names.forEach(function(nm){ if(nm) cnt += countOccurrences(text, nm); });
    if(!cnt) return;
    nChunks++; nMentions += cnt;
    text.split(/(?<=[。！？\n])/).forEach(function(sent){
      if(!names.some(function(nm){ return nm && sent.indexOf(nm) >= 0; })) return;
      if(/[「」“”"]/.test(sent)) nDlg++;
      if(THOUGHT_WORDS.some(function(w){ return sent.indexOf(w) >= 0; })) nThought++;
    });
  });
  return {description_count: nMentions, dialogue_count: nDlg, thought_count: nThought, chunk_count: nChunks};
}
function checkGates(fields){
  var keys = Object.keys(fields || {});
  for(var i = 0; i < keys.length; i++){
    var k = keys[i], v = String(fields[k] == null ? "" : fields[k]).trim();
    if(!v) continue;
    for(var j = 0; j < PLACEHOLDER_TOKENS.length; j++){
      if(v.indexOf(PLACEHOLDER_TOKENS[j]) === 0)
        return {kind: "placeholder", field: k, value: v.slice(0, 40)};
    }
    if(k === "values"){
      /* 与管线 _field_values 同口径: 校验前剥掉引用标注 [ch...] 与反引号
       * (提示词规则 17 要求每个字段带 [chunk_id], 不剥必误伤合规输出) */
      var vv = v.replace(/`/g, "").replace(/(\s*\[[^\]]*\])+\s*$/, "").trim();
      if(!VALUES_OK_RE.test(vv))
        return {kind: "values", field: k, value: v.slice(0, 40)};
    }
  }
  /* 婴幼儿心理门禁 (与管线 infant_psych_violations 同口径, 2026-11-30 复查项6):
   * age_stage 明确婴幼儿且不含跨龄跨度词时, 成人心理字段必须留空——
   * 幼童的 values 打分/big_five/致命缺陷全是编造, 形式合规、格式门拦不住 */
  var age = String((fields || {}).age_stage || "");
  if(age && /婴|幼儿|幼童|幼年|学龄前|孩提|垂髫/.test(age) && !/少年|青年|成年|中年|老年/.test(age)){
    var PSYCH = ["values", "big_five", "hidden_desire", "inner_need", "shadow_side", "fatal_flaw", "subtext_style"];
    for(var p = 0; p < PSYCH.length; p++){
      var pv = String((fields || {})[PSYCH[p]] == null ? "" : (fields || {})[PSYCH[p]]).trim();
      if(pv) return {kind: "infant_psych", field: PSYCH[p], value: pv.slice(0, 40)};
    }
  }
  return null;
}
function countOccurrences(text, needle){
  if(!needle) return 0;
  var n = 0, i = 0;
  while((i = text.indexOf(needle, i)) >= 0){ n++; i += needle.length; }
  return n;
}
/* 出场门计数: 本名 + 全部别名 (≥2 字, 与 buildAliasIndex 同口径) 的出现次数 */
/* 裸亲属词条目 (妈妈/爸爸…) 的出场计数守卫: 子串计数会把「陈猴妈妈」「小远的妈妈」
 * 这类别人亲属的出场全算到裸词条目头上, 蒸馏时模型对着别人的戏份编档 (实测污染)。
 * 回看所有格形态 ([他人名]的?+亲属词) 不计入; 代词所有格 (我/他/她的妈妈) 无法
 * 确定性归属, 照计。allNames = 本轮全部人物名 + 别名。 */
var KINSHIP_TERMS = {"妈妈":1,"爸爸":1,"爷爷":1,"奶奶":1,"外公":1,"外婆":1,"叔叔":1,"婶婶":1,"伯伯":1,"姑姑":1,"舅舅":1,"阿姨":1,"哥哥":1,"姐姐":1,"弟弟":1,"妹妹":1,"嫂子":1,"婆婆":1,"公公":1};
function countKinshipMentions(text, term, others){
  var n = 0, i = 0;
  while((i = text.indexOf(term, i)) >= 0){
    var start = i; i += term.length;
    var preEnd = start;
    if(preEnd > 0 && text.charAt(preEnd - 1) === "的") preEnd--;
    var owned = false;
    for(var L = 2; L <= 4 && !owned; L++){
      if(preEnd - L < 0) break;
      if(others.indexOf(text.slice(preEnd - L, preEnd)) >= 0) owned = true;
    }
    if(!owned) n++;
  }
  return n;
}
function countMentions(text, charName, aliasIndex, allNames){
  var n;
  if(KINSHIP_TERMS[charName] && allNames && allNames.length){
    var others = allNames.filter(function(x){ return x !== charName; });
    n = countKinshipMentions(text, charName, others);
  }else{
    n = countOccurrences(text, charName);
  }
  var al = (aliasIndex && aliasIndex[charName]) || [];
  for(var i = 0; i < al.length; i++) n += countOccurrences(text, al[i]);
  return n;
}

/* ── 字段级仲裁合并 (移植管线 field_arbitration 的 A 型记账) ────────
 * 每字段记 {value, chunk, strength}: 整值逐字命中原文=2, 值内「」引文命中=1, 其余=0。
 * 冻结字段一旦以 strength 2 落座不再被覆盖; 同强度不同值 → 保旧值并记冲突队列。 */
var FROZEN_FIELDS = {core_identity: 1, gender: 1, world_belong: 1, identity_anchor: 1,
  background_imprint: 1, life_experience: 1, trauma_scar: 1, taboo_topics: 1, forbidden_behaviors: 1};
function anchorStrength(value, chunkText){
  if(!value || !chunkText) return 0;
  var flat = value.replace(/\[[^\]]*\]/g, "").trim();
  if(flat && chunkText.indexOf(flat) >= 0) return 2;
  var m, re = /「([^」]+)」/g;
  while((m = re.exec(value)) !== null){
    if(m[1].length >= 4 && chunkText.indexOf(m[1]) >= 0) return 1;
  }
  return 0;
}
function createStore(){ return {fields: {}, conflicts: []}; }
/* 值归一化 (只用于判同, 不改落盘原文): 剥 [推测] 标记、[ch...] 引用、反引号、
 * 空白与尾随标点。模型逐块换装饰 ([推测] 5 vs 5、值尾引用有无) 不该记成冲突 ——
 * Laguna 真跑里这类假冲突占了冲突队列的大头 (苏清禾/妈妈各 257 条)。 */
function normValue(v){
  return String(v == null ? "" : v)
    .replace(/\[推测\]/g, "")
    .replace(/\[[^\]]*\]/g, "")
    .replace(/`/g, "")
    .replace(/\s+/g, "")
    .replace(/[。，；;、,.]+$/, "");
}
function applyToStore(store, fields, chunkId, chunkText){
  Object.keys(fields || {}).forEach(function(k){
    var v = String(fields[k] == null ? "" : fields[k]).trim();
    if(!v) return;
    var cur = store.fields[k];
    var s = anchorStrength(v, chunkText);
    if(!cur){ store.fields[k] = {value: v, chunk: chunkId, strength: s, first: chunkId, last: chunkId}; return; }
    if(normValue(cur.value) === normValue(v)){ cur.last = chunkId; return; }
    if(FROZEN_FIELDS[k] && cur.strength >= 2) return;
    if(s > cur.strength){ store.fields[k] = {value: v, chunk: chunkId, strength: s, first: cur.first, last: chunkId}; return; }
    if(s === cur.strength){
      store.conflicts.push({field: k, kept: cur.value, rejected: v, keptChunk: cur.chunk, chunk: chunkId});
    }
  });
}
function storeFields(store){
  var o = {};
  Object.keys(store.fields).forEach(function(k){ o[k] = store.fields[k].value; });
  return o;
}
/* 字段对象 -> 分组 md (existing_profiles 回灌用; 冲突队列不在字段内, 天然不回灌) */
function fieldsToMd(fields, name){
  var out = ["## " + name];
  if(FIELD_GROUPS){
    FIELD_GROUPS.forEach(function(g){
      var lines = [];
      g.fields.forEach(function(f){ if(fields[f]) lines.push("- " + f + ": " + fields[f]); });
      if(lines.length) out.push("### " + g.name + "\n" + lines.join("\n"));
    });
  }else{
    Object.keys(fields).forEach(function(f){ if(fields[f]) out.push("- " + f + ": " + fields[f]); });
  }
  return out.join("\n");
}

/* ── 全套蒸馏主流程 ───────────────────────────────────────────────
 * 按角色串行增量链 (链内块序即仲裁序, existing 回灌当前档案), 角色之间并发。
 * 出场 <min 跳过; 占位词/values 违规或空档案整块重摇一次, 再犯记 gateFailures 不落盘。 */
async function distillNovelFull(chunks, characters, opts){
  var onProgress = opts.onProgress || function(){};
  var checkpoint = opts.checkpoint || {};
  var shouldPause = opts.shouldPause || function(){ return false; };
  var shouldAbort = opts.shouldAbort || function(){ return false; };
  var aliasIndex = buildAliasIndex(opts.aliasMap);
  var aliasMap = opts.aliasMap || {};
  var parseStats0 = snapshotParseStats(); /* 【埋点】本轮选段分类计数基线, 结束时算差值 */
  /* 选段归属的在册名单: 本轮蒸的人物 + 别名表里出现过的全部本名
   * (模型串给未在本轮名单内的人物时, 其段落也能被认出归属, 不至于无归属漏过)。 */
  var rosterNames = characters.slice();
  Object.keys(aliasMap).forEach(function(a){
    var c = aliasMap[a];
    if(c && rosterNames.indexOf(c) < 0) rosterNames.push(c);
  });
  var minMentions = (opts.appearanceMin == null ? 3 : opts.appearanceMin);
  var concurrency = Math.max(1, Math.min(parseInt(opts.concurrency, 10) || 3, 8));
  var total = chunks.length * characters.length;
  var done = 0, aborted = false;
  async function waitPause(){
    while(shouldPause() && !shouldAbort()){
      onProgress(done, total, "已暂停…");
      await new Promise(function(r){ setTimeout(r, 500); });
    }
  }
  var stores = {}, details = {}, gateFailures = {}, chains = {};
  var allNames = characters.concat(Object.keys(aliasMap || {}));
  characters.forEach(function(ch){
    stores[ch] = {early: createStore(), mid: createStore(), late: createStore()};
    details[ch] = []; gateFailures[ch] = []; chains[ch] = [];
  });
  chunks.forEach(function(chunk){
    characters.forEach(function(ch){
      var key = chunk.id + "|" + ch;
      var saved = checkpoint[key];
      if(saved && typeof saved === "object" && saved.fields){
        chains[ch].push({kind: "restore", chunk: chunk, saved: saved});
      }else{
        var hit = minMentions <= 0 ? appearsIn(chunk.text, ch, aliasIndex)
                                   : countMentions(chunk.text, ch, aliasIndex, allNames) >= minMentions;
        chains[ch].push(hit ? {kind: "work", chunk: chunk, key: key} : {kind: "skip", chunk: chunk});
      }
    });
  });
  /* 兜底 (2026-11-28 真跑实测): 出场分散的人物可能每块都不足出场门槛,
   * 整条链全跳过 → 最终无档案 (林栀/昆子等 5 人实测中招)。
   * 凡整条链无 work/restore 的人物, 把其出现最多的那块 (>=1 次) 提升为 work,
   * 保证至少蒸一块; 全书零出场者不提升 (维持无档案)。 */
  characters.forEach(function(ch){
    var items = chains[ch];
    var hasWork = items.some(function(it){ return it.kind === "work" || it.kind === "restore"; });
    if(hasWork) return;
    var best = null, bestN = 0;
    items.forEach(function(it){
      if(it.kind !== "skip") return;
      var n = countMentions(it.chunk.text, ch, aliasIndex, allNames);
      if(n > bestN){ bestN = n; best = it; }
    });
    if(best){ best.kind = "work"; best.key = best.chunk.id + "|" + ch; best.fallback = true; }
  });
  characters.forEach(function(ch){
    chains[ch].forEach(function(it){
      if(it.kind !== "restore") return;
      var st = it.saved.stage || it.chunk.stage || "mid";
      applyToStore(stores[ch][st] || stores[ch].mid, it.saved.fields, it.chunk.id, it.chunk.text);
      details[ch].push({fields: it.saved.fields, chunkId: it.chunk.id, md: "", stage: st, cached: true});
    });
  });
  async function runChain(ch){
    var items = chains[ch];
    for(var i = 0; i < items.length; i++){
      if(aborted) return;
      await waitPause();
      if(shouldAbort()){ aborted = true; return; }
      var it = items[i], chunk = it.chunk;
      var st = chunk.stage || "mid";
      var store = stores[ch][st] || stores[ch].mid;
      if(it.kind === "restore"){ done++; continue; }
      if(it.kind === "skip"){
        done++;
        onProgress(done, total, "跳过 " + ch + " @ " + chunk.id + " (出场不足)");
        continue;
      }
      onProgress(done, total, "蒸馏 " + ch + " @ " + chunk.id);
      var settled = false;
      for(var attempt = 0; attempt < 2 && !settled; attempt++){
        try{
          var hasExisting = Object.keys(store.fields).length > 0;
          var r = await distillOneFull(chunk, ch, {
            existingMd: hasExisting ? fieldsToMd(storeFields(store), ch) : "",
            aliasMap: aliasMap,
            guidance: opts.guidance || "",
            signal: opts.abortSignal
          });
          var pinfo = {};
          var fields = parseFullProfile(r.md, ch, {characters: rosterNames, aliasIndex: aliasIndex, out: pinfo});
          stripFabricatedMeasures(fields, chunk.text);
          stripModelCounts(fields);
          if(!Object.keys(fields).length){
            if(attempt === 0){ onProgress(done, total, (pinfo.crossname ? "串名档案" : "空档案") + ", 重摇 " + ch + " @ " + chunk.id); continue; }
            gateFailures[ch].push({chunk: chunk.id, kind: pinfo.crossname ? "crossname" : "empty", field: ""});
            settled = true; break;
          }
          var vio = checkGates(fields);
          if(vio){
            if(attempt === 0){ onProgress(done, total, "门禁拦截(" + vio.kind + "), 重摇 " + ch + " @ " + chunk.id); continue; }
            gateFailures[ch].push({chunk: chunk.id, kind: vio.kind, field: vio.field});
            settled = true; break;
          }
          checkpoint[it.key] = {fields: fields, stage: st};
          if(opts.onCheckpoint) opts.onCheckpoint(checkpoint);
          applyToStore(store, fields, chunk.id, chunk.text);
          details[ch].push({fields: fields, chunkId: chunk.id, md: "", stage: st});
          settled = true;
        }catch(e){
          if(e && e.fatalConfig) throw e;
          onProgress(done, total, "失败 " + ch + " @ " + chunk.id + ": " + e.message);
          settled = true;
        }
      }
      done++;
    }
  }
  /* 单个角色的最终条目组装。整轮结束时用它拼 final；单个角色链跑完时
   * 也用它经 onCharacterDone 交给 UI 立即落卡（分阶段保存）：
   * 否则卡要等全部角色跑完才批量生成，中途切页/被杀/卡住 = 剧本包 0 卡
   * （2026-11-28 用户真机实报）。本函数只读 stores/details，可重复调用。 */
  function buildFinalFor(ch){
    var has = ["early", "mid", "late"].some(function(st){ return Object.keys(stores[ch][st].fields).length; });
    /* 尝试过但全被门禁拦下的人物也要留条目 (空 fields + gateFailures),
     * 否则失败无声无息: 名单里的人蒸没了都没人知道 (老周/王叔叔实测中招)。
     * UI 侧凭 fields 全空识别这类条目: 不建卡, 只进仲裁报告。 */
    if(!has && !details[ch].length && !gateFailures[ch].length) return null;
    var merged = {};
    ["early", "mid", "late"].forEach(function(st){ merged[st] = storeFields(stores[ch][st]); });
    PROFILE_FIELDS.concat(["brief_intro", "appearance", "relationships_summary", "key_events", "arc_summary"]).forEach(function(k){
      merged[k] = merged.late[k] || merged.mid[k] || merged.early[k] || "";
    });
    /* 计数字段以全书原文统计为准 (模型自报已在每块剥离) */
    var counts = computeProfileCounts(chunks, ch, aliasMap);
    COUNT_FIELDS.forEach(function(k){ merged[k] = String(counts[k]); });
    var conflicts = [];
    ["early", "mid", "late"].forEach(function(st){ conflicts = conflicts.concat(stores[ch][st].conflicts); });
    return {fields: merged, chunks: details[ch].length, details: details[ch],
      conflicts: conflicts, gateFailures: gateFailures[ch]};
  }
  var queue = characters.slice();
  async function worker(){
    while(!aborted){
      var ch = queue.shift();
      if(!ch) return;
      await runChain(ch);
      if(opts.onCharacterDone){
        try{ opts.onCharacterDone(ch, buildFinalFor(ch)); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
      }
    }
  }
  var pool = [];
  for(var w = 0; w < concurrency; w++) pool.push(worker());
  await Promise.all(pool);
  var final = {};
  characters.forEach(function(ch){
    var entry = buildFinalFor(ch);
    if(entry) final[ch] = entry;
  });
  /* 【埋点】本轮选段分类计数挂返回值: 不可枚举, 不污染按角色名遍历与序列化,
   * 质量报告/UI 经 final.parseStats 读本轮差值。 */
  try{ Object.defineProperty(final, "parseStats", {value: diffParseStats(parseStats0), enumerable: false}); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  /* 串名防线第二步 (distill_crossname.js 在场时): 高危字段主语分诊 -> 裁判
   * 复核 -> 判 cross 的字段清空。就地改 final 各条目 fields; 处置记录同
   * parseStats 口径不可枚举挂返回值 (crossnameStripped / crossnameUnverified)。
   * 中止态不复核 (不再追加调用); 复核整体失败不阻塞主流程, 字段原样保留。 */
  var crossnameStripped = [], crossnameUnverified = [];
  /* _skipCrossnameReview: 分级蒸馏 (distillNovelMixed) 调用时关掉本收尾,
   * 复核提升到合并后的 final 全员统一做一次, 防 full 组被复核两遍。 */
  if(!aborted && !opts._skipCrossnameReview && typeof DISTILL_CROSSNAME !== "undefined" && DISTILL_CROSSNAME && DISTILL_CROSSNAME.reviewProfiles){
    try{
      var cnRes = await DISTILL_CROSSNAME.reviewProfiles(final, {
        characters: characters, rosterNames: rosterNames, aliasIndex: aliasIndex,
        signal: opts.abortSignal,
        onProgress: function(d, t, msg){ onProgress(done, total, msg); }
      });
      crossnameStripped = cnRes.stripped || [];
      crossnameUnverified = cnRes.unverified || [];
    }catch(e){
      if(e && e.fatalConfig) throw e;
      console.warn('[fusheng]', e && e.message || e);  /* 复核失败不阻塞: 字段原样保留, 记录为空 */
    }
  }
  try{ Object.defineProperty(final, "crossnameStripped", {value: crossnameStripped, enumerable: false}); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  try{ Object.defineProperty(final, "crossnameUnverified", {value: crossnameUnverified, enumerable: false}); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  return final;
}

/* 批量模式: 一次调用产出该块出现的所有角色。
 * 原来同一段正文要按角色重复发 N 遍（N=角色数），输入里 90%+ 是重复正文。
 * withSummary=true 时同一次调用再顺带产出本块梗概，剧情阶段的 summarizeChunks
 * 会因为 checkpoint 里已有 sum_<id> 而直接复用，省掉整整一遍「每块一次」的调用。 */
var BATCH_SYSTEM_PROMPT = `你是小说人物档案蒸馏器。从小说正文片段中提取**给定人物列表**中每个人物的结构化档案。

## 输出格式 (严格 JSON, 不要代码块, 不要解释)
{"characters":{"人物名":{${BATCH_FIELD_JSON}}}}

## 规则
1. 只输出给定列表里的人物，不新增、不改名
2. 列表里每个人物都必须出现在 characters 里；正文没写的字段给空字符串
3. 每个事实后标注来源: [canon:chunk_id] 原文直证 / [ref:chunk_id] 旁证 / [inference:chunk_id] 合理推断 / [unknown] 无依据
4. 禁止编造原文没有的情节、人名、对话
5. core_traits 用逗号分隔最多 5 个词；typical_lines 最多 3 句且每句 40 字内
6. 外在字段(appearance_feature 起)只写原文有据的外形气质描写；没有就留空，不写"未知"、不套模板形容
`;

var BATCH_SYSTEM_PROMPT_WITH_SUMMARY = `你是小说剧情与人物档案蒸馏器。从小说正文片段中同时提取「本块剧情梗概」和**给定人物列表**中每个人物的结构化档案。

## 输出格式 (严格 JSON, 不要代码块, 不要解释)
{"summary":{"events":["事件"],"turning_points":["转折"],"hooks":[{"hook":"悬念"}]},
 "characters":{"人物名":{${BATCH_FIELD_JSON}}}}

## 规则
1. events 按发生顺序，3-6 条；turning_points 没有就给空数组；hooks 没有就给空数组
2. 只输出给定列表里的人物，不新增、不改名；列表为空时 characters 给 {}
3. 列表里每个人物都必须出现在 characters 里；正文没写的字段给空字符串
4. 每个事实后标注来源: [canon:chunk_id] 原文直证 / [ref:chunk_id] 旁证 / [inference:chunk_id] 合理推断
5. 禁止编造原文没有的情节、人名、对话
6. core_traits 用逗号分隔最多 5 个词；typical_lines 最多 3 句且每句 40 字内
7. 外在字段(appearance_feature 起)只写原文有据的外形气质描写；没有就留空，不写"未知"、不套模板形容
`;

async function distillMany(chunk, names, opts){
  opts = opts || {};
  var cap = (typeof DISTILL_CHUNK !== "undefined" && DISTILL_CHUNK.MAX_CHARS) || 6000;
  var user = JSON.stringify({
    excerpt: chunk.text.slice(0, cap),
    chunk_id: chunk.id,
    characters: names
  }, null, 1);
  var r = await DISTILL_LLM.chat([
    {role: "system", content: opts.withSummary ? BATCH_SYSTEM_PROMPT_WITH_SUMMARY : BATCH_SYSTEM_PROMPT},
    {role: "user", content: user}
  /* max_tokens: 字段从 8 扩到 17 (外在集群 10 个) 后按人头重算。
   * 800+500n 是 8 字段时代的账: 17 字段 + evidence/others_impression 这类长文本字段,
   * 单人约 1.5~2K token, 且 withSummary 还要再搭一份梗概 JSON。
   * 8000 上限不变 (网关硬顶), 人数多时靠调用方分批, 不靠无限加 token。 */
  ], {maxTokens: Math.min(8000, 1600 + 700 * names.length), signal: opts.signal, stage: "profile"});
  return {raw: r.content, chunkId: chunk.id, stage: chunk.stage || "mid"};
}

/* 从模型输出里抠 JSON 并归一成 {characters: {角色名: {字段}}, summary: {...}|null}。
 * 解析失败返回 null，由调用方回退到逐人调用——宁可慢，也不能整块静默丢档案。 */
function parseBatch(raw, names){
  var s = String(raw || "").replace(/```json/gi, "```").trim();
  var a = s.indexOf("{"), b = s.lastIndexOf("}");
  if(a < 0 || b <= a) return null;
  var obj = null;
  try{ obj = JSON.parse(s.slice(a, b + 1)); }catch(e){ return null; }
  var map = obj && obj.characters;
  if(!map || typeof map !== "object") map = {};
  var out = {};
  (names || []).forEach(function(name){
    var v = map[name];
    if(v == null && name.indexOf(" ") < 0){
      // 模型偶尔会加书名号/引号或空白，做一次宽松匹配
      Object.keys(map).forEach(function(k){
        if(!v && k.replace(/[\s“”"'《》]/g, "") === name.replace(/[\s“”"'《》]/g, "")) v = map[k];
      });
    }
    if(v == null) return;
    if(typeof v === "string"){
      // 有的模型会把整个档案写成字符串，尝试再解析一次
      var t = v.indexOf("{"), u = v.lastIndexOf("}");
      if(t >= 0 && u > t){ try{ v = JSON.parse(v.slice(t, u + 1)); }catch(e2){ v = {core_identity: v}; } }
      else v = {core_identity: v};
    }
    var fields = {};
    PROFILE_FIELDS.forEach(function(k){
      var val = v[k];
      if(val == null) return;
      if(Array.isArray(val)) val = val.join("\n");
      else if(typeof val === "object") val = "";
      fields[k] = String(val).trim();
    });
    if(Object.keys(fields).length) out[name] = fields;
  });
  var sm = obj && obj.summary && typeof obj.summary === "object" ? obj.summary : null;
  return {characters: out, summary: sm};
}

/* 归一化成 plot.summarizeChunks / buildOutline 期望的形状 */
function normalizeSummary(chunk, obj){
  obj = obj || {};
  var ev = Array.isArray(obj.events) ? obj.events : [];
  var tp = Array.isArray(obj.turning_points) ? obj.turning_points : [];
  var hk = Array.isArray(obj.hooks) ? obj.hooks : [];
  return {
    chunk_id: chunk.id,
    title: chunk.title || "",
    events: ev.map(function(x){ return String(x == null ? "" : x).trim(); }).filter(Boolean),
    turning_points: tp.map(function(x){ return String(x == null ? "" : x).trim(); }).filter(Boolean),
    hooks: hk.map(function(h){
      if(typeof h === "string") return {hook: h, setup_chunk: chunk.id};
      return {hook: String((h && h.hook) || "").trim(), setup_chunk: chunk.id};
    }).filter(function(h){ return h.hook; })
  };
}

function parseProfile(md){
  // 简单解析 md 为字段对象
  var fields = {};
  var lines = md.split("\n");
  var curKey = null, curVal = [];
  for(var i = 0; i < lines.length; i++){
    var m = lines[i].match(/^-\s*\*\*([a-z_]+)["”]?(?:\*\*)?:\s*(.*)$/) ||
            lines[i].match(/^-\s*([a-z_]+)["”]?:\s*(.*)$/);
    if(m){
      if(curKey) fields[curKey] = curVal.join("\n").trim();
      curKey = m[1]; curVal = [m[2]];
    }else if(curKey){
      curVal.push(lines[i]);
    }
  }
  if(curKey) fields[curKey] = curVal.join("\n").trim();
  return fields;
}

function mergeProfiles(profileList){
  // 合并多块的档案: 按阶段分组, 每阶段取最长非空值 (防剧透)
  var merged = {};
  var byStage = {early: [], mid: [], late: []};
  profileList.forEach(function(p){
    var st = p.stage || "mid";
    if(byStage[st]) byStage[st].push(p);
  });
  var keys = PROFILE_FIELDS.concat(["brief_intro", "appearance", "relationships_summary",
    "key_events", "arc_summary", "age", "gender", "height", "ethnicity",
    "likes", "dislikes", "interests", "fears"]);
  ["early", "mid", "late"].forEach(function(st){
    merged[st] = {};
    keys.forEach(function(k){
      var best = "";
      byStage[st].forEach(function(p){
        var v = (p.fields[k] || "").trim();
        if(v.length > best.length) best = v;
      });
      merged[st][k] = best;
    });
  });
  // 兼容: 顶层为全量合并 (取 late)
  keys.forEach(function(k){ merged[k] = merged.late[k] || merged.mid[k] || merged.early[k] || ""; });
  return merged;
}

/* 命中判据: 正名 或 该正名的任一别名 出现在正文。
 * 中文小说正文大量用简称("黛玉"而非"林黛玉"), 只按正名 indexOf 会整章跳过。
 * 单字别名一律忽略——"玉""林"这类在全书中出现率太高, 会造成误命中。 */
function buildAliasIndex(aliasMap){
  var idx = {};
  Object.keys(aliasMap || {}).forEach(function(alias){
    var canon = aliasMap[alias];
    if(!alias || !canon || alias === canon) return;
    if(alias.length < 2) return;
    if(!idx[canon]) idx[canon] = [];
    if(idx[canon].indexOf(alias) < 0) idx[canon].push(alias);
  });
  return idx;
}

function appearsIn(text, charName, aliasIndex){
  if(text.indexOf(charName) >= 0) return true;
  var al = aliasIndex[charName];
  if(!al) return false;
  for(var i = 0; i < al.length; i++){
    if(text.indexOf(al[i]) >= 0) return true;
  }
  return false;
}

/* 分级蒸馏 (2026-12-03 用户在分级建议上完善拍板): 同一轮里按角色分流——
 * charModes[ch]==="batch" 的走 legacy 批量粗蒸 (17 字段), 其余走全套精蒸
 * 链 (98 字段)。默认按戏份分级 (主角精、配角粗), 逐人可改; 粗蒸角色事后
 * 可单独精蒸补蒸升级 (以 [该角色] + charModes:{该角色:"full"} 再跑一轮即
 * 单人全链, 与 UI 的单人重蒸入口同形, 引擎层无需额外接口)。
 * 两组顺序执行: 共用同一 checkpoint 对象, 键都是 chunk|角色 且组间角色
 * 不重叠, 续跑不会串组; 中止后不再启动第二组, 已完成组结果照常合并。
 * 串名复核不在各组内做: full 组以 _skipCrossnameReview 关掉自带收尾,
 * 合并后在本层对全员 (含 batch 产物) 统一复核一次, 防重复调用。 */
async function distillNovelMixed(chunks, characters, opts){
  var charModes = opts.charModes || {};
  var fullGroup = [], batchGroup = [];
  characters.forEach(function(ch){
    if(!ch) return;
    if(charModes[ch] === "batch") batchGroup.push(ch); else fullGroup.push(ch);
  });
  var onProgress = opts.onProgress || function(){};
  var aliasMap = opts.aliasMap || {};
  var aliasIndex = buildAliasIndex(opts.aliasMap);
  /* 在册名单口径与 distillNovelFull 一致: 本轮全部角色 + 别名表全部本名,
   * 分诊时跨组提及 (粗蒸角色字段里写了精蒸角色的事) 同样能被认出。 */
  var rosterNames = characters.slice();
  Object.keys(aliasMap).forEach(function(a){
    var c = aliasMap[a];
    if(c && rosterNames.indexOf(c) < 0) rosterNames.push(c);
  });
  function isAborted(){ return !!(opts.shouldAbort && opts.shouldAbort()); }

  /* 进度合成: full 组按人×块 (distillNovelFull 的 total 口径), batch 组先
   * 按块估算、legacy 首次进度事件带回其任务口径的真实 total 后校正;
   * 两组 done 累加后上报, 不回退、不重复计。组跑完 (未中止) 时把该组
   * done 同步到 total: legacy 的 restore 任务不发进度事件, 全续跑时
   * 靠事件永远等不到 batch 组的完成数, 只能在组边界对齐。 */
  var prog = {
    fullDone: 0, fullTotal: chunks.length * fullGroup.length,
    batchDone: 0, batchTotal: batchGroup.length ? chunks.length : 0
  };
  function emitProgress(msg){
    onProgress(prog.fullDone + prog.batchDone, prog.fullTotal + prog.batchTotal, msg);
  }
  function subOpts(extra, onSub){
    var o = {};
    Object.keys(opts).forEach(function(k){ o[k] = opts[k]; });
    Object.keys(extra).forEach(function(k){ o[k] = extra[k]; });
    delete o.charModes; /* 子调用不再分流 (防递归); 组内角色已定 */
    o.onProgress = onSub;
    return o;
  }

  var fullFinal = {}, batchFinal = {};
  if(fullGroup.length){
    var fullProgress = function(d, t, msg){
      prog.fullDone = d; if(t) prog.fullTotal = t; emitProgress(msg);
    };
    if(FULL_MODE && ledgerWanted(opts)){
      /* 精蒸组默认账本内核 (2026-12-04 转正); _skipCrossnameReview
       * 让账本跳过自带终审, 合并后由本函数对全员统一复核一次 (与
       * 全套链在分级下的口径一致)。kernel==="chain" 时走旧全套链。 */
      fullFinal = await DISTILL_LEDGER.distillNovelLedger(chunks, fullGroup, subOpts(
        {_skipCrossnameReview: true}, fullProgress)) || {};
    }else if(FULL_MODE){
      fullFinal = await distillNovelFull(chunks, fullGroup, subOpts(
        {_skipCrossnameReview: true}, fullProgress)) || {};
    }else{
      /* 全套模块不在场: 精蒸组退化为 legacy 逐人 (旧简化 17 字段),
       * 与无全套模块时 batchProfiles:false 的旧口径一致, 不让整组静默蒸没。
       * 模式标记仍记 "full" (用户选的档位), 字段完备度差异由 FULL_MODE 决定。 */
      fullFinal = await distillNovelLegacy(chunks, fullGroup, subOpts(
        {batchProfiles: false}, fullProgress)) || {};
    }
    if(!isAborted()) prog.fullDone = prog.fullTotal;
  }
  /* 中止后不再启动第二组: 两组都停, 口径与各自路径的中止行为一致 */
  if(batchGroup.length && !isAborted()){
    batchFinal = await distillNovelLegacy(chunks, batchGroup, subOpts(
      {batchProfiles: true},
      function(d, t, msg){
        prog.batchDone = d; if(t) prog.batchTotal = t; emitProgress(msg);
      })) || {};
    if(!isAborted()) prog.batchDone = prog.batchTotal;
  }
  /* 收尾对齐一帧: legacy 的 batch 任务在结束时静默累加 done (不发事件),
   * 不补这一帧, 进度条会停在差一格的位置直到复核消息把数带出来。 */
  if(!isAborted()) emitProgress("分级蒸馏完成");

  var merged = {};
  Object.keys(fullFinal).forEach(function(k){ merged[k] = fullFinal[k]; });
  Object.keys(batchFinal).forEach(function(k){ merged[k] = batchFinal[k]; });
  /* full 组的选段埋点随合并保留 (挂法同 distillNovelFull: 不可枚举) */
  if(fullFinal.parseStats){
    try{ Object.defineProperty(merged, "parseStats", {value: fullFinal.parseStats, enumerable: false}); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  }
  /* full 组走账本时其审计记录随合并保留 (挂法同 parseStats;
   * 条目级的 ledgerFacts 挂在各 entry 上, 随键合并天然保留) */
  if(fullFinal.ledgerAudit){
    try{ Object.defineProperty(merged, "ledgerAudit", {value: fullFinal.ledgerAudit, enumerable: false}); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  }
  /* batch 组的回退统计随合并保留 (审计 #21): 分级蒸馏下粗蒸组仍可能触发
   * 批量解析失败回退, 不传播则 UI/审计看不到回退放大 (口径与 distillNovelLegacy
   * 的 final.fallbackStats 一致, 不可枚举)。 */
  if(batchFinal.fallbackStats){
    try{ Object.defineProperty(merged, "fallbackStats", {value: batchFinal.fallbackStats, enumerable: false, configurable: true}); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  }

  /* 串名复核统一收尾: 对合并后的全员复核一次 (batch 粗蒸产物同样在内)。
   * 中止态不复核 (不再追加调用); 模块不在场自动跳过; 复核整体失败不阻塞
   * 主流程, 字段原样保留。记录挂法与 parseStats 一致 (不可枚举)。 */
  var crossnameStripped = [], crossnameUnverified = [];
  if(!isAborted() && typeof DISTILL_CROSSNAME !== "undefined" && DISTILL_CROSSNAME && DISTILL_CROSSNAME.reviewProfiles){
    try{
      var cnRes = await DISTILL_CROSSNAME.reviewProfiles(merged, {
        characters: characters, rosterNames: rosterNames, aliasIndex: aliasIndex,
        signal: opts.abortSignal,
        onProgress: function(d, t, msg){ emitProgress(msg); }
      });
      crossnameStripped = cnRes.stripped || [];
      crossnameUnverified = cnRes.unverified || [];
    }catch(e){
      if(e && e.fatalConfig) throw e;
      console.warn('[fusheng]', e && e.message || e);  /* 复核失败不阻塞: 字段原样保留, 记录为空 */
    }
  }
  try{ Object.defineProperty(merged, "crossnameStripped", {value: crossnameStripped, enumerable: false}); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  try{ Object.defineProperty(merged, "crossnameUnverified", {value: crossnameUnverified, enumerable: false}); }catch(e){ console.warn('[fusheng]', e && e.message || e); }

  /* 模式标记: 只标有成品的角色 (merged 的键), 不可枚举挂 final.distillModes,
   * 不污染按角色名遍历与 JSON 序列化。UI 据此区分精/粗并给粗蒸角色
   * 提供单独精蒸补蒸入口。 */
  var modes = {};
  Object.keys(merged).forEach(function(k){
    modes[k] = (charModes[k] === "batch") ? "batch" : "full";
  });
  try{ Object.defineProperty(merged, "distillModes", {value: modes, enumerable: false}); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  return merged;
}

/* 精蒸内核选择 (2026-12-04 账本转正): 精蒸默认走事实账本内核
 * (distill_ledger.js); 显式 opts.kernel==="chain" 回旧增量链 (应急
 * 退路, 旧链代码保留可达); 账本模块不在场时回落旧链, 不让内核
 * 缺失静默蒸没整轮。粗蒸 (batch) 不经此判, 永远走原批量路径。 */
function ledgerAvailable(){
  return typeof DISTILL_LEDGER !== "undefined" && DISTILL_LEDGER && !!DISTILL_LEDGER.distillNovelLedger;
}
function ledgerWanted(opts){
  return (!opts || opts.kernel !== "chain") && ledgerAvailable();
}

async function distillNovel(chunks, characters, opts){
  opts = opts || {};
  /* 分级蒸馏: charModes 在场时按人分流 (优先级高于 fullScheme /
   * batchProfiles 的整轮路由); 组内精蒸的内核选择在
   * distillNovelMixed 里按同一口径判。 */
  if(opts.charModes && typeof opts.charModes === "object"){
    return distillNovelMixed(chunks, characters, opts);
  }
  if(FULL_MODE && opts.fullScheme !== false && opts.batchProfiles !== true){
    if(ledgerWanted(opts)){
      return DISTILL_LEDGER.distillNovelLedger(chunks, characters, opts);
    }
    return distillNovelFull(chunks, characters, opts);
  }
  return distillNovelLegacy(chunks, characters, opts);
}

/* 单轮逐人回退上限 (2026-12-12 审计 #21): 批量解析失败/漏角色时旧实现
 * 对每个缺失角色再单发一次, 大书多块连续失败会把调用量放大回逐人模式。
 * 本轮最多回退 20 次, 超出部分跳过并计数 (final.fallbackStats), 正常
 * 批量路径不受影响。 */
var CORE_FALLBACK_MAX = 20;

/* legacy 路径 (17 字段): 批量 (distillMany + parseBatch, 解析失败回退逐人)
 * 或逐人 (batchProfiles:false 时)。原 distillNovel 的整轮 legacy 分支原样
 * 抽出, 供整轮路由与分级蒸馏的 batch 组共用; checkpoint 键、任务摊平、
 * 进度 total 的任务口径都与旧实现一致, 不因抽出而漂移。 */
async function distillNovelLegacy(chunks, characters, opts){
  var onProgress = opts.onProgress || function(){};
  var checkpoint = opts.checkpoint || {};
  var shouldPause = opts.shouldPause || function(){ return false; };
  var shouldAbort = opts.shouldAbort || function(){ return false; };
  var aliasIndex = buildAliasIndex(opts.aliasMap);
  async function waitPause(){
    while(shouldPause() && !shouldAbort()){
      onProgress(done, total, "已暂停…");
      await new Promise(function(r){ setTimeout(r, 500); });
    }
  }
  var results = {};
  var total = chunks.length * characters.length;
  var done = 0;
  var aborted = false;
  /* 并发: 之前是严格串行 for…await，6000 次调用排一队，网络 RTT 全部叠加。
   * 默认 3 路（对多数网关安全），可用 opts.concurrency 覆盖，上限 8。 */
  var concurrency = Math.max(1, Math.min(parseInt(opts.concurrency, 10) || 3, 8));

  /* 任务摊平: 续跑命中 / 未出现 / 真正要调用 三种都变成任务，
   * 这样进度条依然是"一条一条往前走"，不会在开头一次性跳掉几百条。
   * 批量模式下一块只排一个任务，一次产出该块的全部角色。
   * withSummary 时每块都要排一个任务（哪怕这块没有任何角色），
   * 因为剧情梗概也搭这次调用产出，剧情阶段就能整段复用。 */
  var batch = opts.batchProfiles !== false;
  var withSummary = batch && opts.withPlotSummary === true;
  var tasks = [];
  for(var ci = 0; ci < chunks.length; ci++){
    var chunk = chunks[ci];
    var workNames = [];
    var needSummary = withSummary && !checkpoint["sum_" + chunk.id];
    for(var hi = 0; hi < characters.length; hi++){
      var ch = characters[hi];
      if(!ch || chunk.text == null) continue;
      var key = chunk.id + "|" + ch;
      var saved = checkpoint[key];
      if(saved && typeof saved === "object" && saved.fields){
        tasks.push({kind: "restore", chunk: chunk, ch: ch, saved: saved});
      }else if(!appearsIn(chunk.text, ch, aliasIndex)){
        tasks.push({kind: "skip", chunk: chunk, ch: ch});
      }else if(batch){
        workNames.push(ch);
      }else{
        tasks.push({kind: "work", chunk: chunk, ch: ch, key: key});
      }
    }
    if(workNames.length || needSummary){
      tasks.push({kind: "batch", chunk: chunk, names: workNames, wantSummary: needSummary});
    }
  }
  /* 进度总量按任务重算：摘要-only 的任务也要算一格，否则进度条永远差一截到不了 100% */
  total = 0;
  tasks.forEach(function(t){
    total += (t.kind === "batch") ? Math.max(1, t.names.length) : 1;
  });

  function storeResult(chunk, ch, key, fields, stage){
    if(!results[ch]) results[ch] = [];
    results[ch].push({fields: fields, chunkId: chunk.id, md: "", stage: stage});
    checkpoint[key] = {fields: fields, stage: stage};
    if(opts.onCheckpoint) opts.onCheckpoint(checkpoint);
  }

  var batchOk = 0, batchFallback = 0;
  var fallbackCalls = 0, fallbackSkipped = 0;

  // 逐个补跑（批量里漏掉的角色，或整批解析失败时的兜底）
  async function fallbackOne(chunk, ch){
    var key = chunk.id + "|" + ch;
    if(checkpoint[key]) return;
    try{
      var r = await distillOne(chunk, ch, {signal: opts.abortSignal});
      storeResult(chunk, ch, key, parseProfile(r.md), r.stage);
    }catch(e){
      if(e && e.fatalConfig) throw e;
      console.warn('[fusheng]', e && e.message || e);  /* 单人也失败：留空，由合并阶段跳过 */
    }
  }

  async function runTask(t){
    if(t.kind === "restore"){
      if(!results[t.ch]) results[t.ch] = [];
      results[t.ch].push({fields: t.saved.fields, chunkId: t.chunk.id, md: "",
        stage: t.saved.stage || t.chunk.stage || "mid", cached: true});
      done++;
      return;
    }
    if(t.kind === "skip"){
      done++;
      onProgress(done, total, "跳过 " + t.ch + " @ " + t.chunk.id + " (未出现)");
      return;
    }
    if(t.kind === "batch"){
      var names = t.names;
      onProgress(done, total, names.length
        ? "蒸馏 " + names.join("、") + " @ " + t.chunk.id
        : "梗概 " + t.chunk.id);
      var got = null, err = null;
      try{
        var br = await distillMany(t.chunk, names, {withSummary: !!t.wantSummary, signal: opts.abortSignal});
        got = parseBatch(br.raw, names);
      }catch(e){ if(e && e.fatalConfig) throw e; err = e; }
      // 梗概先落 checkpoint：即使角色部分要回退，剧情阶段也不用重跑这块
      if(got && t.wantSummary && got.summary){
        checkpoint["sum_" + t.chunk.id] = {summary: normalizeSummary(t.chunk, got.summary)};
        if(opts.onCheckpoint) opts.onCheckpoint(checkpoint);
      }else if(t.wantSummary && !got){
        // 整批解析失败时，梗概交给剧情阶段自己补；这里不写脏数据
      }
      var missing = [];
      if(got){
        batchOk++;
        names.forEach(function(ch){
          if(got.characters[ch]) storeResult(t.chunk, ch, t.chunk.id + "|" + ch, got.characters[ch], t.chunk.stage || "mid");
          else missing.push(ch);
        });
      }else if(names.length){
        missing = names.slice();
        batchFallback++;
        onProgress(done, total, "批量解析失败，回退逐人 @" + t.chunk.id + (err ? "：" + err.message : ""));
      }
      for(var mi = 0; mi < missing.length; mi++){
        if(fallbackCalls >= CORE_FALLBACK_MAX){ fallbackSkipped += missing.length - mi; break; }
        fallbackCalls++;
        batchFallback++;
        await fallbackOne(t.chunk, missing[mi]);
      }
      done += Math.max(1, names.length);
      return;
    }
    onProgress(done, total, "蒸馏 " + t.ch + " @ " + t.chunk.id);
    try{
      var r2 = await distillOne(t.chunk, t.ch, {signal: opts.abortSignal});
      storeResult(t.chunk, t.ch, t.key, parseProfile(r2.md), r2.stage);
    }catch(e){
      if(e && e.fatalConfig) throw e;
      onProgress(done, total, "失败 " + t.ch + " @ " + t.chunk.id + ": " + e.message);
    }
    done++;
  }

  var cursor = 0;
  async function worker(){
    while(!aborted){
      await waitPause();
      if(shouldAbort()){ aborted = true; return; }
      var t = tasks[cursor++];
      if(!t) return;
      await runTask(t);
    }
  }
  var pool = [];
  for(var w = 0; w < concurrency; w++) pool.push(worker());
  await Promise.all(pool);
  if(batch && (batchOk || batchFallback || fallbackSkipped)){
    onProgress(done, total, "画像完成：批量 " + batchOk + " 块" +
      (batchFallback ? "，回退 " + batchFallback + " 次" : "") +
      (fallbackSkipped ? "，回退超限跳过 " + fallbackSkipped + " 次" : ""));
  }

  // 合并
  var final = {};
  characters.forEach(function(ch){
    if(results[ch] && results[ch].length){
      final[ch] = {
        fields: mergeProfiles(results[ch]),
        chunks: results[ch].length,
        details: results[ch]
      };
    }
  });
  /* 回退计数与 relations/openings 同口径, 挂不可枚举属性供审计/测试读取
   * (审计 #21; 与进度行里的「回退超限跳过 N 次」同源)。 */
  try{
    Object.defineProperty(final, "fallbackStats", {
      value: {calls: fallbackCalls, skipped: fallbackSkipped, cap: CORE_FALLBACK_MAX},
      enumerable: false,
      configurable: true
    });
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  return final;
}

return {
  distillOne: distillOne,
  distillNovel: distillNovel,
  parseProfile: parseProfile,
  buildAliasIndex: buildAliasIndex,
  appearsIn: appearsIn,
  mergeProfiles: mergeProfiles,
  parseBatch: parseBatch,
  PROFILE_FIELDS: PROFILE_FIELDS,
  CORE_FIELDS: CORE_FIELDS,
  CORE_FALLBACK_MAX: CORE_FALLBACK_MAX,
  FIELD_GROUPS: FIELD_GROUPS,
  FULL_MODE: FULL_MODE,
  countMentions: countMentions,
  checkGates: checkGates, computeProfileCounts: computeProfileCounts, stripModelCounts: stripModelCounts,
  stripFabricatedMeasures: stripFabricatedMeasures,
  parseFullProfile: parseFullProfile,
  getParseStats: snapshotParseStats,
  createStore: createStore,
  applyToStore: applyToStore,
  storeFields: storeFields,
  fieldsToMd: fieldsToMd,
  FIELD_SPEC: FIELD_SPEC,
  SYSTEM_PROMPT: SYSTEM_PROMPT,
  BATCH_SYSTEM_PROMPT: BATCH_SYSTEM_PROMPT,
  BATCH_SYSTEM_PROMPT_WITH_SUMMARY: BATCH_SYSTEM_PROMPT_WITH_SUMMARY
};
})();
