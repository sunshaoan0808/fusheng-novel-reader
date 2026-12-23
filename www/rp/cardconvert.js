/* 酒馆卡内容转换层 (sapiB)。
 * 将世界书、提示槽位、多开场、宏和 QuickReply 变成浮生可消费的静态数据。
 * 只做识别、规范化和报告，不执行卡片脚本。
 * 命名空间: RP_CARDCONVERT。 */
const RP_CARDCONVERT = (function(){
"use strict";

var VERSION = 1;
var STATUSES = ["converted", "degraded", "stripped", "rejected", "manual"];
var STATUS_ORDER = ["rejected", "manual", "degraded", "stripped", "converted"];

function makeReport(){
  return {version: VERSION, status: "converted", entries: [],
    counts: {converted: 0, degraded: 0, stripped: 0, rejected: 0, manual: 0}};
}
function addEntry(report, status, path, source, reason, rule, output, extra){
  if(!report || STATUSES.indexOf(status) < 0) return;
  var e = {status: status, path: String(path == null ? "" : path),
    source: String(source == null ? "" : source), reason: String(reason == null ? "" : reason)};
  if(rule) e.rule = String(rule);
  if(output !== undefined) e.output = output;
  if(extra && typeof extra === "object"){
    var keys = Object.keys(extra);
    for(var i = 0; i < keys.length; i++){
      if(keys[i] === "status" || keys[i] === "path" || keys[i] === "source" || keys[i] === "reason") continue;
      e[keys[i]] = extra[keys[i]];
    }
  }
  report.entries.push(e);
}
function finalizeReport(report){
  var counts = {converted: 0, degraded: 0, stripped: 0, rejected: 0, manual: 0};
  for(var i = 0; i < report.entries.length; i++){
    var st = report.entries[i].status;
    if(counts[st] != null) counts[st]++;
  }
  report.counts = counts;
  report.status = "converted";
  for(var j = 0; j < STATUS_ORDER.length; j++){
    if(counts[STATUS_ORDER[j]]){ report.status = STATUS_ORDER[j]; break; }
  }
  return report;
}
function emptyResult(){
  return {worldbook: [], promptSlots: [], openings: [], macros: [], quickReplies: [], report: finalizeReport(makeReport())};
}

/* ---- 基础工具 ---- */
function isPlainObject(v){
  return !!v && typeof v === "object" && Object.prototype.toString.call(v) === "[object Object]";
}
function str(v){ return v == null ? "" : String(v); }
function trimStr(v){ return str(v).trim(); }
function arrOf(v){
  if(Array.isArray(v)) return v;
  if(v == null || v === "") return [];
  return [v];
}
function firstVal(){
  for(var i = 0; i < arguments.length; i++){
    if(arguments[i] !== undefined && arguments[i] !== null) return arguments[i];
  }
  return undefined;
}
function numOr(v, d){
  if(v === undefined || v === null || v === "") return d;
  var n = parseFloat(v);
  return isFinite(n) ? n : d;
}
function intOr(v, d){
  var n = numOr(v, d);
  return n === null ? d : Math.floor(n);
}
/* 关键词切分: 数组原样, 字符串按逗号/顿号切; 保持顺序、去空、去重。 */
function splitKeys(v){
  var list = Array.isArray(v) ? v : (typeof v === "string" ? v.split(/[,，、]/) : arrOf(v));
  var out = [], seen = {};
  for(var i = 0; i < list.length; i++){
    var k = trimStr(list[i]);
    if(!k || seen[k]) continue;
    seen[k] = 1;
    out.push(k);
  }
  return out;
}
/* 只读自有键, 挡掉原型污染键 (导入卡是不可信 JSON)。 */
function ownKeys(o){
  var out = [];
  if(!isPlainObject(o)) return out;
  var keys = Object.keys(o);
  for(var i = 0; i < keys.length; i++){
    var k = keys[i];
    if(k === "__proto__" || k === "constructor" || k === "prototype") continue;
    out.push(k);
  }
  return out;
}
function hasOwn(o, k){ return !!o && Object.prototype.hasOwnProperty.call(o, k); }
/* 未知值的稳定指纹: 只留哈希/尺寸/类型, 不把原值带进结果 (原值可能很大或带敏感内容)。
 * 同一值必得同一指纹, 不同值几乎不会撞号, 所以报告既能定位又不会搬运数据。 */
function describeValue(v){
  var json;
  try{ json = JSON.stringify(v); }
  catch(e){ json = String(v); }
  if(json === undefined) json = String(v);
  var h = 0x811c9dc5;
  for(var i = 0; i < json.length; i++){
    h ^= json.charCodeAt(i) & 0xff;
    h = (h + ((h << 1) + (h << 4) + (h << 7) + (h << 8) + (h << 24))) >>> 0;
  }
  return {hash: ("00000000" + h.toString(16)).slice(-8), size: json.length,
    type: Array.isArray(v) ? "array" : typeof v};
}

/* ================= 1. 世界书 ================= */
/* character_book.entries 支持数组与对象两种容器; 条目字段映射到浮生世界书条目形状,
 * 按 insertion_order/order/display_index 稳定升序 (缺省保持原序), 空正文剥离,
 * 未知条目字段与未知 extensions 键逐项进报告 (manual, 不静默丢弃)。 */
var WB_KNOWN = {
  name: 1, title: 1, content: 1, entry: 1, text: 1,
  key: 1, keys: 1, keywords: 1, trigger_keywords: 1,
  keysecondary: 1, secondary_keys: 1, secondaryKeys: 1,
  constant: 1, selective: 1, selectiveLogic: 1,
  disable: 1, enabled: 1, insertion_order: 1, order: 1, display_index: 1,
  priority: 1, comment: 1, notes: 1, case_sensitive: 1, caseSensitive: 1,
  match_whole_word: 1, matchWholeWords: 1, probability: 1, useProbability: 1,
  depth: 1, position: 1, group: 1, inclusionGroup: 1, groupWeight: 1, group_weight: 1,
  minMessages: 1, use_regex: 1, category: 1, tags: 1, knowers: 1,
  id: 1, uid: 1, role: 1, vectorized: 1, sticky: 1, cooldown: 1, delay: 1,
  scan_depth: 1, automation_id: 1, triggers: 1, extensions: 1
};
/* 已识别并消费的扩展键; 其余扩展键 (如 author_only) 进 manual 报告。 */
var WB_KNOWN_EXT = {
  display_index: 1, position: 1, probability: 1, useProbability: 1, depth: 1,
  group: 1, groupWeight: 1, group_weight: 1, selectiveLogic: 1,
  match_whole_words: 1, matchWholeWords: 1, case_sensitive: 1,
  exclude_recursion: 1, prevent_recursion: 1
};
/* ST(SillyTavern) 世界书条目的标准扩展键全集。这些键在运行时由 RP_LOREBOOK.importST
 * 原样透传(mergedExt), 不是“未知项”, 不该逐条逐键记 manual —— 迟归人实测 31 键 x 44 条
 * 会往 contentReport 里塞 836 条噪音, 占卡体 48%。此处只登记“已透传”这一事实,
 * 真正未知的扩展键仍逐键进 manual 报告(见 convertWorldbook 的未知键汇总)。 */
var ST_STD_EXT = {
  position: 1, exclude_recursion: 1, display_index: 1, probability: 1,
  useProbability: 1, depth: 1, selectiveLogic: 1, group: 1, group_override: 1,
  group_weight: 1, prevent_recursion: 1, delay_until_recursion: 1, scan_depth: 1,
  match_whole_words: 1, use_group_scoring: 1, case_sensitive: 1, automation_id: 1,
  role: 1, vectorized: 1, outlet_name: 1, sticky: 1, cooldown: 1, delay: 1,
  match_persona_description: 1, match_character_description: 1,
  match_character_personality: 1, match_character_depth_prompt: 1,
  match_scenario: 1, match_creator_notes: 1, triggers: 1, ignore_budget: 1,
  use_regex: 1, match_whole_words_case_sensitive: 1
};
function isStdExt(k){ return !!ST_STD_EXT[k]; }
function wbEntries(input){
  var raw = input;
  if(isPlainObject(input)){
    if(hasOwn(input, "entries") || hasOwn(input, "character_book")){
      raw = isPlainObject(input.character_book) ? input.character_book : input;
      raw = raw && raw.entries !== undefined ? raw.entries : raw;
    }
  }
  return raw;
}
/* probability 与运行时同口径 (www/rp/lorebook.js:645): ext.useProbability === false
 * 表示"不掷骰", 按 100 算。否则报告会显示一个运行时根本不用的百分比。 */
function probabilityOf(entry, ext){
  if(ext && ext.useProbability === false) return 100;
  return numOr(firstVal(entry.probability, ext && ext.probability), null);
}
function convertWorldbook(input, prefix){
  prefix = prefix == null ? "" : String(prefix);
  var report = makeReport();
  var items = [];
  var raw = wbEntries(input);
  if(raw == null || (!Array.isArray(raw) && !isPlainObject(raw))){
    if(raw !== undefined && raw !== null){
      addEntry(report, "rejected", prefix + "character_book.entries", "card",
        "世界书容器既不是数组也不是对象", "invalid_worldbook_container");
    }
    return {items: items, report: finalizeReport(report), value: input === undefined ? null : input};
  }
  var container = Array.isArray(raw) ? "array" : "object";
  var keys = Array.isArray(raw) ? raw.map(function(_, i){ return i; }) : ownKeys(raw);
  var pending = [];
  /* 未知字段与扩展键按“键”汇总, 不按“条目”重复登记: 同一张卡 44 条条目共用同一批键时,
   * 逐条记录会产出 44 倍噪音(迟归人实测 836 条), 让报告不可读也白白撑大卡片体积。
   * 每条目仍保留自己的 item.unknown 指纹, 需要定位时可按路径下钻。 */
  var unknownFieldMap = {};
  var unknownExtMap = {};
  var stdExtSeen = {}, stdExtKeys = [], stdExtHits = 0, stdExtFirstPath = "";
  for(var i = 0; i < keys.length; i++){
    var key = keys[i];
    var entry = raw[key];
    var path = prefix + "character_book.entries." + key;
    if(!isPlainObject(entry)){
      addEntry(report, "rejected", path, "card",
        "世界书条目不是对象", "invalid_worldbook_entry");
      continue;
    }
    var content = trimStr(firstVal(entry.content, entry.entry, entry.text));
    if(!content){
      addEntry(report, "stripped", path + ".content", "card",
        "空正文条目已剥离", "empty_content");
      continue;
    }
    var ext = isPlainObject(entry.extensions) ? entry.extensions : null;
    var order = numOr(firstVal(entry.insertion_order, entry.order,
      entry.display_index, ext && ext.display_index), null);
    var idPath = "character_book.entries." + key;
    var item = {
      /* id 是条目身份: 只由条目在书内的位置决定, 不随整卡/data 包装层漂移 */
      id: trimStr(firstVal(entry.id, entry.uid)) || idPath,
      name: trimStr(firstVal(entry.name, entry.title)),
      content: content,
      key: splitKeys(firstVal(entry.key, entry.keys, entry.keywords, entry.trigger_keywords)),
      keysecondary: splitKeys(firstVal(entry.keysecondary, entry.secondary_keys, entry.secondaryKeys)),
      constant: !!entry.constant,
      selective: entry.selective === undefined ? null : !!entry.selective,
      selectiveLogic: intOr(firstVal(entry.selectiveLogic, ext && ext.selectiveLogic), 0),
      order: order,
      enabled: entry.enabled !== undefined ? !!entry.enabled
             : (entry.disable !== undefined ? !entry.disable : true),
      caseSensitive: !!firstVal(entry.case_sensitive, entry.caseSensitive, ext && ext.case_sensitive),
      matchWholeWords: firstVal(entry.match_whole_word, entry.matchWholeWords,
        ext && ext.match_whole_words, ext && ext.matchWholeWords) === undefined
        ? null : !!firstVal(entry.match_whole_word, entry.matchWholeWords,
        ext && ext.match_whole_words, ext && ext.matchWholeWords),
      probability: probabilityOf(entry, ext),
      depth: numOr(firstVal(entry.depth, ext && ext.depth), null),
      position: str(firstVal(entry.position, ext && ext.position)),
      group: splitKeys(firstVal(entry.group, entry.inclusionGroup, ext && ext.group)),
      useRegex: entry.use_regex === undefined ? null : !!entry.use_regex,
      path: path,
      unknown: {}
    };
    /* 未知条目字段: 仅保留指纹并按字段名汇总计数, 不复制原值、不执行。 */
    var ek = ownKeys(entry);
    for(var j = 0; j < ek.length; j++){
      var fk = ek[j];
      if(WB_KNOWN[fk]) continue;
      var fdesc = describeValue(entry[fk]);
      item.unknown[fk] = fdesc;
      if(unknownFieldMap[fk]){
        unknownFieldMap[fk].count++;
        unknownFieldMap[fk].entry.count = unknownFieldMap[fk].count;
        unknownFieldMap[fk].entry.reason = unknownFieldMap[fk].baseReason + "（共 " + unknownFieldMap[fk].count + " 条）";
      } else {
        var fReason = "未知世界书字段：仅保留摘要指纹，不执行";
        addEntry(report, "manual", path + "." + fk, "card",
          fReason, "unknown_worldbook_field", undefined, {value: fdesc});
        unknownFieldMap[fk] = {entry: report.entries[report.entries.length - 1], baseReason: fReason, count: 1};
      }
    }
    /* 扩展键区分“已透传的标准键”与“真正未知键”: 标准键整本世界书汇总为一条,
     * 未知键按首个出现的条目路径登记并累计受影响条目数。 */
    if(ext){
      var xk = ownKeys(ext);
      for(var x = 0; x < xk.length; x++){
        var xkey = xk[x];
        if(WB_KNOWN_EXT[xkey]) continue;
        if(isStdExt(xkey)){
          stdExtHits++;
          if(!stdExtSeen[xkey]){
            stdExtSeen[xkey] = 1;
            stdExtKeys.push(xkey);
            if(!stdExtFirstPath) stdExtFirstPath = path + ".extensions." + xkey;
          }
          continue;
        }
        if(unknownExtMap[xkey]){
          unknownExtMap[xkey].count++;
          unknownExtMap[xkey].entry.count = unknownExtMap[xkey].count;
          unknownExtMap[xkey].entry.reason = unknownExtMap[xkey].baseReason + "（共 " + unknownExtMap[xkey].count + " 条）";
          continue;
        }
        var xReason = "未知世界书扩展：仅保留摘要指纹，不执行";
        addEntry(report, "manual", path + ".extensions." + xkey, "card",
          xReason, "unknown_worldbook_extension", undefined,
          {value: describeValue(ext[xkey])});
        unknownExtMap[xkey] = {entry: report.entries[report.entries.length - 1], baseReason: xReason, count: 1};
      }
    }
    addEntry(report, "converted", path, "card",
      "世界书条目已映射", "worldbook_entry_mapped");
    pending.push({item: item, index: items.length, pos: order === null ? Infinity : order});
  }
  if(stdExtKeys.length === 1){
    addEntry(report, "converted", stdExtFirstPath, "card",
      stdExtHits > 1 ? "ST 标准扩展：运行时原样透传（共 " + stdExtHits + " 处）" : "ST 标准扩展：运行时原样透传",
      "st_ext_passthrough", undefined,
      stdExtHits > 1 ? {field: stdExtKeys[0], count: stdExtHits} : {field: stdExtKeys[0]});
  } else if(stdExtKeys.length > 1){
    addEntry(report, "converted", prefix + "character_book.entries.extensions", "card",
      "ST 标准扩展：运行时原样透传（" + stdExtKeys.length + " 个键，共 " + stdExtHits + " 处）",
      "st_ext_passthrough", undefined, {count: stdExtHits, fields: stdExtKeys});
  }
  pending.sort(function(a, b){
    if(a.pos !== b.pos) return a.pos - b.pos; /* 缺省顺序条目排最后, 保持原序 */
    return a.index - b.index;
  });
  items = pending.map(function(p){ return p.item; });
  return {items: items, report: finalizeReport(report),
    value: {container: container, total: keys.length}};
}

/* ================= 2. 提示槽位 ================= */
/* system_prompt / post_history_instructions / depth_prompt 是 ST 的"提示段"。
 * 浮生已有对应一等字段 (systemPrompt / postHistoryInstructions / depthPrompt),
 * 这里只做规范化与报告: 顺序固定 system -> post_history -> depth, 文本只 trim,
 * 不执行其中任何脚本语义 (宏留给 prompt 组装阶段)。 */
var SLOT_ROLES = {system: 1, user: 1, assistant: 1};
var DEPTH_MIN = 0, DEPTH_MAX = 10;
function pickDepthPrompt(src, report, prefix){
  var dp = src.depth_prompt;
  if(dp === undefined || dp === null) return null;
  if(!isPlainObject(dp)){
    addEntry(report, "manual", prefix + "depth_prompt", "card",
      "depth_prompt 不是对象，未转换", "invalid_depth_prompt");
    return null;
  }
  var prompt = trimStr(dp.prompt);
  if(!prompt){
    addEntry(report, "stripped", prefix + "depth_prompt.prompt", "card",
      "depth_prompt 正文为空，已剥离", "empty_depth_prompt");
    return null;
  }
  var role = trimStr(dp.role).toLowerCase();
  var item = {slot: "depth", text: prompt, role: "system", depth: 0, path: prefix + "depth_prompt"};
  if(role && !SLOT_ROLES[role]){
    addEntry(report, "degraded", prefix + "depth_prompt.role", "card",
      "未知 depth_prompt.role，降级为 system", "unknown_depth_role");
  } else if(role){
    item.role = role;
  }
  if(dp.depth === undefined || dp.depth === null || dp.depth === ""){
    item.depth = 0;
  } else {
    var d = intOr(dp.depth, 0);
    if(d < DEPTH_MIN || d > DEPTH_MAX){
      addEntry(report, "degraded", prefix + "depth_prompt.depth", "card",
        "depth 超出 " + DEPTH_MIN + "-" + DEPTH_MAX + "，已钳制", "depth_clamped");
      d = Math.max(DEPTH_MIN, Math.min(DEPTH_MAX, d));
    }
    item.depth = d;
  }
  addEntry(report, "converted", prefix + "depth_prompt", "card", "depth_prompt 已映射到 depth 槽位", "depth_prompt_mapped");
  return item;
}
function convertPromptSlots(input, prefix){
  var report = makeReport();
  var items = [];
  var src = input;
  prefix = prefix == null ? "" : String(prefix);
  if(!prefix && isPlainObject(input) && isPlainObject(input.data)){
    /* 兼容直接喂整卡: 优先 data, 顶层不重复取; 报告路径带 data. 前缀以便定位原输入 */
    src = input.data;
    prefix = "data.";
  }
  if(!isPlainObject(src)){
    if(src !== undefined && src !== null){
      addEntry(report, "rejected", prefix + "input", "card", "提示槽位输入不是对象", "invalid_prompt_input");
    }
    return {items: items, report: finalizeReport(report), value: input === undefined ? null : input};
  }
  var sys = trimStr(src.system_prompt);
  if(sys){
    items.push({slot: "system", text: sys, path: prefix + "system_prompt"});
    addEntry(report, "converted", prefix + "system_prompt", "card", "system_prompt 已映射到 system 槽位", "system_prompt_mapped");
  }
  var post = trimStr(src.post_history_instructions);
  if(post){
    items.push({slot: "post_history", text: post, path: prefix + "post_history_instructions"});
    addEntry(report, "converted", prefix + "post_history_instructions", "card",
      "post_history_instructions 已映射到 post-history 槽位", "post_history_mapped");
  }
  var depth = pickDepthPrompt(src, report, prefix);
  if(depth) items.push(depth);
  return {items: items, report: finalizeReport(report), value: {slots: items.length}};
}
/* ================= 3. 多开场 ================= */
/* first_mes 恒为首项且默认 (ST 语义: 固定开场); alternate_greetings 保序追加。
 * 空文本剥离、重复项剥离、非文本项降级丢弃; 每项都带原输入路径以便定位。 */
var OPENING_MAX = 32;
function pushOpening(items, seen, report, text, path, isDefault){
  var t = trimStr(text);
  if(!t){
    addEntry(report, "stripped", path, "card", "空开场已剥离", "empty_opening");
    return;
  }
  if(seen[t]){
    addEntry(report, "stripped", path, "card", "重复开场已剥离", "duplicate_opening");
    return;
  }
  if(items.length >= OPENING_MAX){
    addEntry(report, "stripped", path, "card", "开场数量超过上限 " + OPENING_MAX + "，已剥离", "too_many_openings");
    return;
  }
  seen[t] = 1;
  items.push({index: items.length, text: t, isDefault: !!isDefault, path: path});
  addEntry(report, "converted", path, "card", isDefault ? "默认开场已映射" : "备选开场已映射",
    isDefault ? "default_opening_mapped" : "alternate_opening_mapped");
}
function convertOpenings(input, prefix){
  prefix = prefix == null ? "" : String(prefix);
  var report = makeReport();
  var items = [], seen = {};
  if(Array.isArray(input)){
    for(var i = 0; i < input.length; i++){
      var v = input[i];
      if(typeof v !== "string"){
        addEntry(report, "degraded", prefix + "openings." + i, "card", "非文本开场，未转换", "non_text_opening");
        continue;
      }
      pushOpening(items, seen, report, v, prefix + "openings." + i, i === 0);
    }
    return {items: items, report: finalizeReport(report), value: {container: "array", total: input.length}};
  }
  if(!isPlainObject(input)){
    if(input !== undefined && input !== null){
      addEntry(report, "rejected", prefix + "input", "card", "多开场输入既不是对象也不是数组", "invalid_openings_input");
    }
    return {items: items, report: finalizeReport(report), value: input === undefined ? null : input};
  }
  pushOpening(items, seen, report, input.first_mes, prefix + "first_mes", true);
  var alts = input.alternate_greetings;
  if(alts !== undefined && alts !== null && !Array.isArray(alts)){
    addEntry(report, "degraded", prefix + "alternate_greetings", "card",
      "alternate_greetings 不是数组，已忽略", "invalid_alternate_greetings");
    alts = [];
  }
  alts = alts || [];
  for(var j = 0; j < alts.length; j++){
    if(typeof alts[j] !== "string"){
      addEntry(report, "degraded", prefix + "alternate_greetings." + j, "card", "非文本开场，未转换", "non_text_opening");
      continue;
    }
    pushOpening(items, seen, report, alts[j], prefix + "alternate_greetings." + j, false);
  }
  return {items: items, report: finalizeReport(report), value: {container: "object", total: items.length}};
}
/* ================= 4. 宏 ================= */
/* 只识别, 不改写 (改写交给 RP_PROMPT.subMacros / RP_PRESET.evalMacros 运行时)。
 * 已知宏给出浮生替换位, 未知宏原样保留并进 manual 报告, 绝不落进 WebView 执行。 */
var MACRO_KNOWN = {
  char: {replacement: "charName"},
  user: {replacement: "userName"},
  time: {replacement: "time"},
  date: {replacement: "date"},
  weekday: {replacement: "weekday"},
  newline: {replacement: "\n"},
  trim: {replacement: ""},
  trimtokens: {replacement: ""},
  lastusermessage: {replacement: "lastUserMessage"},
  pick: {action: "randomPick"},
  random: {action: "randomPick"},
  setvar: {action: "var"},
  getvar: {action: "var"},
  addvar: {action: "var"},
  incvar: {action: "var"},
  decvar: {action: "var"},
  setglobalvar: {action: "globalvar"},
  getglobalvar: {action: "globalvar"}
};
function convertMacros(input){
  var report = makeReport();
  var items = [];
  if(typeof input !== "string"){
    if(input !== undefined && input !== null){
      addEntry(report, "rejected", "input", "card", "宏输入不是文本", "invalid_macro_input");
    }
    return {items: items, report: finalizeReport(report), text: "", value: input === undefined ? null : input};
  }
  var text = input;
  var re = /\{\{([\s\S]*?)\}\}/g, m, idx = 0;
  while((m = re.exec(text)) !== null){
    var inner = m[1];
    /* ST 宏参数分隔符 "::" 是规范写法, 但 "{{random:a,b}}" 单冒号写法也广泛存在,
     * 两者都认: 有 "::" 按 "::" 切, 否则按首个 ":" 切。 */
    var sep = String(inner).indexOf("::") >= 0 ? "::" : ":";
    var parts = String(inner).split(sep);
    var name = trimStr(parts[0]).toLowerCase();
    var args = parts.slice(1).map(function(a){ return trimStr(a); });
    var path = "macros[" + idx + "]";
    var raw = m[0];
    if(!name || name.indexOf("//") === 0){
      items.push({index: idx, name: name, args: args, raw: raw, status: "stripped", action: "comment"});
      addEntry(report, "stripped", path, "card", "注释宏已剥离", "macro_comment",
        null, {raw: raw});
      idx++;
      continue;
    }
    var known = MACRO_KNOWN[name];
    if(!known){
      items.push({index: idx, name: name, args: args, raw: raw, status: "manual", action: "unknown"});
      addEntry(report, "manual", path, "card",
        "未知宏：保留字面文本，不执行", "unknown_macro", null, {raw: raw});
      idx++;
      continue;
    }
    var item = {index: idx, name: name, args: args, raw: raw, status: "converted"};
    if(known.replacement !== undefined) item.replacement = known.replacement;
    if(known.action) item.action = known.action;
    items.push(item);
    addEntry(report, "converted", path, "card",
      known.action ? "宏已识别为受控动作" : "宏已映射到浮生替换位",
      known.action ? "macro_action_mapped" : "macro_mapped", null, {raw: raw});
    idx++;
  }
  return {items: items, report: finalizeReport(report), text: text, value: items.length};
}
/* ================= 5. QuickReply ================= */
/* 只保留"可安全预填"的按钮: 文本 + 发送内容。卡片里的 script / onPress / 斜杠命令
 * 一律剥离并禁用, 不进入任何可执行通道。 */
var QR_MAX = 100;
var QR_SCRIPT_FIELDS = ["script", "onPress", "onpress", "execute", "callback", "js", "run"];
var QR_KEYS = ["qrList", "quickReplies", "quick_replies", "quick_reply", "buttons", "list"];
function qrList(input){
  if(Array.isArray(input)) return {list: input, key: null, present: true};
  if(!isPlainObject(input)) return null;
  for(var i = 0; i < QR_KEYS.length; i++){
    if(Array.isArray(input[QR_KEYS[i]])) return {list: input[QR_KEYS[i]], key: QR_KEYS[i], present: true};
  }
  return {list: null, key: null, present: qrKeysPresent(input)};
}
function qrKeysPresent(input){
  for(var i = 0; i < QR_KEYS.length; i++){ if(hasOwn(input, QR_KEYS[i])) return QR_KEYS[i]; }
  return false;
}
function convertQuickReplies(input, prefix){
  prefix = prefix == null ? "" : String(prefix);
  var report = makeReport();
  var items = [], seen = {}, scripts = {};
  var box = qrList(input);
  if(!box){
    if(input !== undefined && input !== null){
      addEntry(report, "rejected", prefix + "qrList", "card",
        "QuickReply 输入既不是数组也不是对象", "invalid_qr_container");
    }
    return {items: items, report: finalizeReport(report), value: input === undefined ? null : input};
  }
  /* "没有按钮字段" 是常态, 不是错误: 不记拒绝, 否则整卡报告被拉到 rejected。
   * 只有"键在但类型不对"才是降级, 逐项可追踪。 */
  if(!Array.isArray(box.list)){
    if(box.present){
      addEntry(report, "degraded", prefix + box.present, "card",
        "QuickReply 容器不是数组，未转换", "invalid_qr_container");
    }
    return {items: items, report: finalizeReport(report), value: input === undefined ? null : input};
  }
  var list = box.list;
  /* 报告路径用真实容器键 (extensions.quick_replies 等), 没有容器时退回 qrList */
  var base = prefix + (box.key ? box.key : "qrList");
  for(var i = 0; i < list.length; i++){
    var path = base + "[" + i + "]";
    var raw = list[i];
    if(!isPlainObject(raw)){
      addEntry(report, "rejected", path, "card", "QuickReply 项不是对象", "invalid_qr_item");
      continue;
    }
    /* 脚本类字段: 记名字后剥离, 绝不保留值 */
    var found = [];
    for(var f = 0; f < QR_SCRIPT_FIELDS.length; f++){
      var fname = QR_SCRIPT_FIELDS[f];
      if(!hasOwn(raw, fname)) continue;
      found.push(fname);
      scripts[fname] = 1;
      addEntry(report, "stripped", path + "." + fname, "card",
        "QuickReply 脚本字段已剥离，不执行", "qr_script_stripped");
    }
    var message = str(raw.message != null ? raw.message : raw.send);
    var slash = /^\/(?:[a-z][\w-]*)(?:\s|$)/i.exec(message);
    var label = trimStr(raw.label != null ? raw.label : raw.name);
    var item = {index: items.length, label: label, message: message, enabled: true,
      scripts: found.slice(), sourcePath: path, reportRef: true};
    if(items.length >= QR_MAX){
      addEntry(report, "stripped", path, "card", "QuickReply 数量超过上限 " + QR_MAX + "，已剥离", "too_many_qr");
      continue;
    }
    if(slash){
      item.enabled = false;
      item.command = message;
      item.message = "";
      item.slashCommand = true;
      addEntry(report, "manual", path + ".message", "card",
        "斜杠命令已禁用：需要 App 命令通道显式授权后才可用", "slash_command_blocked");
    } else if(!message.trim()){
      addEntry(report, "stripped", path + ".message", "card", "空发送内容已剥离", "empty_qr_message");
      continue;
    } else {
      addEntry(report, "converted", path + ".message", "card",
        "发送内容已映射为预填文本", "qr_message_mapped", message);
    }
    if(!label){
      var derived = message.length > 12 ? message.slice(0, 12) + "…" : message;
      item.label = derived;
      item.status = "degraded";
      addEntry(report, "degraded", path + ".label", "card",
        "缺少按钮文本，降级为发送内容派生", "qr_label_derived", derived);
    }
    var dedupeKey = item.label + "\u0000" + item.message + "\u0000" + (item.command || "");
    if(seen[dedupeKey] && item.enabled){
      addEntry(report, "stripped", path + ".label", "card",
        "重复 QuickReply 已剥离", "duplicate_qr");
      continue;
    }
    if(item.enabled) seen[dedupeKey] = 1;
    items.push(item);
  }
  return {items: items, report: finalizeReport(report),
    value: {total: list.length, scripts: Object.keys(scripts)}};
}
/* ================= 统一入口 ================= */
/* 整卡 -> 五类转换结果 + 单一合并报告。输入兼容整卡/整卡 data/v1 扁平卡;
 * 各类转换器的报告条目按类别加前缀收进同一份 report, 计数统一重算。
 * 只做静态转换: 不执行卡片里的任何脚本, 未知扩展只在 extensions 逐键追踪。 */
/* 合并报告: 各类转换器已按真实输入路径写 path (相对整卡根, 含 data. 前缀),
 * 这里只补 category 标签, 不再拼接类别前缀, 保证报告路径与输入位置一一对应。 */
function mergeReport(target, part, category){
  if(!part || !Array.isArray(part.entries)) return;
  for(var i = 0; i < part.entries.length; i++){
    var src = part.entries[i];
    var copy = {};
    var keys = Object.keys(src);
    for(var k = 0; k < keys.length; k++) copy[keys[k]] = src[keys[k]];
    copy.category = category;
    target.entries.push(copy);
  }
}
function cardData(card){
  if(!isPlainObject(card)) return {src: null, prefix: ""};
  if(isPlainObject(card.data)) return {src: card.data, prefix: "data."};
  return {src: card, prefix: ""};
}
function collectMacroTexts(src){
  var texts = [];
  function push(label, v){
    if(typeof v === "string" && v && v.indexOf("{{") >= 0) texts.push({label: label, text: v});
  }
  push("system_prompt", src.system_prompt);
  push("post_history_instructions", src.post_history_instructions);
  push("first_mes", src.first_mes);
  if(Array.isArray(src.alternate_greetings)){
    for(var i = 0; i < src.alternate_greetings.length; i++) push("alternate_greetings." + i, src.alternate_greetings[i]);
  }
  var dp = src.depth_prompt;
  if(isPlainObject(dp)) push("depth_prompt.prompt", dp.prompt);
  var book = isPlainObject(src.character_book) ? src.character_book : null;
  var entries = book ? book.entries : null;
  if(entries){
    var list = Array.isArray(entries) ? entries : ownKeys(entries).map(function(k){ return entries[k]; });
    for(var j = 0; j < list.length; j++){
      if(isPlainObject(list[j])) push("character_book.entries." + j + ".content", list[j].content);
    }
  }
  var qr = isPlainObject(src.extensions) ? src.extensions.quick_replies || src.extensions.qrList : null;
  if(Array.isArray(qr)){
    for(var q = 0; q < qr.length; q++){
      if(isPlainObject(qr[q])) push("extensions.quick_replies." + q + ".message", qr[q].message);
    }
  }
  return texts;
}
function convert(card){
  var out = emptyResult();
  var box = cardData(card);
  var src = box.src;
  out.input = card || {};
  if(!src){
    if(card !== undefined && card !== null){
      addEntry(out.report, "rejected", "input", "card", "整卡输入不是对象", "invalid_card_input");
    }
    out.report = finalizeReport(out.report);
    return out;
  }
  var wb = convertWorldbook(src.character_book, box.prefix);
  out.worldbook = wb.items;
  mergeReport(out.report, wb.report, "worldbook");

  var ps = convertPromptSlots(src, box.prefix);
  out.promptSlots = ps.items;
  mergeReport(out.report, ps.report, "promptSlots");

  var op = convertOpenings(src, box.prefix);
  out.openings = op.items;
  mergeReport(out.report, op.report, "openings");

  var macros = [], macroReport = makeReport(), texts = collectMacroTexts(src);
  function copyObj(o){
    var out = {}, keys = Object.keys(o);
    for(var i = 0; i < keys.length; i++) out[keys[i]] = o[keys[i]];
    return out;
  }
  for(var i = 0; i < texts.length; i++){
    var label = texts[i].label;
    var one = convertMacros(texts[i].text);
    for(var m = 0; m < one.items.length; m++){
      var copy = copyObj(one.items[m]);
      copy.field = label;
      copy.index = macros.length;
      macros.push(copy);
    }
    /* 同一字段内重复出现的相同宏按 (status, rule, raw) 合并计数，避免一条世界书里
     * 出现 28 个 {{user}} 生成 28 条成串噪音；单次出现的宏保持原状不增冗余字段。 */
    var fieldSeen = {};
    for(var r = 0; r < one.report.entries.length; r++){
      var ec = copyObj(one.report.entries[r]);
      /* 报告路径指向原字段内的首个匹配宏: <field>[n] */
      ec.path = box.prefix + label + String(ec.path).replace(/^macros/, "");
      var mkey = ec.status + "\u0000" + (ec.rule || "") + "\u0000" + (ec.raw || "");
      if(fieldSeen[mkey]){
        fieldSeen[mkey].count++;
        fieldSeen[mkey].entry.count = fieldSeen[mkey].count;
        fieldSeen[mkey].entry.reason = fieldSeen[mkey].baseReason + "（共 " + fieldSeen[mkey].count + " 处）";
        continue;
      }
      fieldSeen[mkey] = {entry: ec, baseReason: ec.reason, count: 1};
      macroReport.entries.push(ec);
    }
  }
  finalizeReport(macroReport);
  out.macros = macros;
  mergeReport(out.report, macroReport, "macros");

  /* QuickReply: 真实来源优先 extensions.<key>, 其次 data 顶层同名键 */
  var qrSrc = null, qrPrefix = box.prefix;
  if(isPlainObject(src.extensions)){
    for(var qk = 0; qk < QR_KEYS.length; qk++){
      if(Array.isArray(src.extensions[QR_KEYS[qk]])){
        qrSrc = src.extensions;
        qrPrefix = box.prefix + "extensions.";
        break;
      }
    }
  }
  if(qrSrc === null) qrSrc = src;
  var qr = convertQuickReplies(qrSrc, qrPrefix);
  out.quickReplies = qr.items;
  mergeReport(out.report, qr.report, "quickReplies");

  /* 未识别扩展: 逐键登记, 值不进结果 (未知项可追踪、不静默丢弃)。 */
  if(isPlainObject(src.extensions)){
    var extKeys = ownKeys(src.extensions);
    for(var x = 0; x < extKeys.length; x++){
      var k = extKeys[x];
      if(QR_KEYS.indexOf(k) >= 0) continue;
      addEntry(out.report, "manual", box.prefix + "extensions." + k, "card",
        "未知扩展字段：保留键名与摘要，不执行", "unknown_extension", undefined,
        {category: "extensions", value: describeValue(src.extensions[k])});
    }
  }
  out.report = finalizeReport(out.report);
  out.dataPrefix = box.prefix;
  return out;
}

return {
  VERSION: VERSION,
  STATUSES: STATUSES.slice(),
  makeReport: makeReport,
  addEntry: addEntry,
  finalizeReport: finalizeReport,
  convertWorldbook: convertWorldbook,
  convertPromptSlots: convertPromptSlots,
  convertOpenings: convertOpenings,
  convertMacros: convertMacros,
  convertQuickReplies: convertQuickReplies,
  convert: convert
};
})();
if(typeof globalThis !== "undefined") globalThis.RP_CARDCONVERT = RP_CARDCONVERT;
