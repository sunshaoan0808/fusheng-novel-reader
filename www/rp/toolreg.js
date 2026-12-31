/* 浮生小助手 · 统一工具注册表 (2026-12-15, feat/assistant-cli-all)
 * --------------------------------------------------------------------------
 * 目标：浮生所有功能 CLI 化——每个功能都是一条「工具」，带
 *   名称 / 参数 JSON Schema / 权限 (perm) / 确认策略 (confirm)，
 * 小助手可发现（catalog + tools_list）、可调用（runLoop 统一入口）。
 *
 * 一条工具的定义：
 *   { id, cat, desc, params, perm, confirm?, run(args,ctx), summary?(args),
 *     preview?(args,ctx), verify?(args,ctx), snap?(args,ctx), readReq?[..], tags? }
 *   cat      分类（book/plot/world/chat/saves/study/distill/package/settings/
 *            image/backup/memory/classics/assist/…），进 catalog 分组与文档
 *   params   参数 schema（JSON Schema 的 object 子集：properties/required）
 *   perm     "read" 只读 | "write" 写操作 | "danger" 危险写操作（不可自动撤销）
 *   confirm  "none" | "confirm" | "double"；缺省按 perm 推导
 *            read→none，write→confirm（改动单一次确认），danger→double（二次确认）
 *   run      执行体，可返回 Promise；只读与写操作都由 assistant 引擎统一 await
 *   summary  写操作的改动单文案（perm≠read 必填）
 *   preview/verify/snap  可选：diff 预览 / 写后复核 / 写前快照（供撤销）
 *   readReq  可选：写前必读的只读工具名（纪律拦截），assistant 的 READ_REQ 同义
 *
 * 与旧表的关系：assistant.js 的 46 个 TOOLS 与 commands.js 的 RP_COMMANDS
 * 仍是执行体所在；本表只补「元数据」（schema/分类/权限/确认策略），
 * 通过 importLegacy() 收编并把策略写回各工具对象（.perm/.confirm/.params）。
 * 同名不覆盖：本表已 define 的条目优先，旧表只补缺。
 * 加载顺序（lazy 组 assistant）：toolreg.js → commands.js → tools_ext.js → assistant.js
 */
var RP_TOOLREG = (function(){
"use strict";

var REG = {};          /* id → def（完整定义或 legacy 元数据） */
var CAT_ORDER = ["assist", "book", "plot", "world", "chat", "saves", "group", "study",
  "distill", "package", "memory", "classics", "settings", "image", "backup", "misc"];
var CAT_NAMES = {assist: "助手自身", book: "书架与角色", plot: "剧情", world: "世界书与自定义幕",
  chat: "单聊", saves: "存档", group: "群聊", study: "同修", distill: "蒸馏", package: "剧本包",
  memory: "记忆", classics: "经典收录", settings: "设置与外观", image: "生图", backup: "备份", misc: "其他"};

/* ---------- 参数 schema 小 DSL ----------
 * 写 schema 太啰嗦，这里用字符串速记，importLegacy/define 时展开成 JSON Schema：
 *   "s" string(必填)  "s?" string(可选)  "n"/"n?" number  "b"/"b?" boolean
 *   "a"/"a?" string[]   "o"/"o?" object   "e:x|y|z" / "e?:x|y|z" 枚举
 * 也可直接给 JSON Schema 对象 {type:"string", enum:[...]}。 */
function expand(v){
  if(v && typeof v === "object") return JSON.parse(JSON.stringify(v));
  v = String(v == null ? "s" : v);
  var opt = /\?$/.test(v);
  if(opt) v = v.slice(0, -1);
  if(v.indexOf("e?:") === 0){ opt = true; v = "e:" + v.slice(3); }
  var d = {type: "string"};
  if(v === "n") d.type = "number";
  else if(v === "b") d.type = "boolean";
  else if(v === "a") d.type = "array", d.items = {type: "string"};
  else if(v === "o") d.type = "object";
  else if(v.charAt(0) === "e" && v.charAt(1) === ":"){
    d.type = "string"; d.enum = v.slice(2).split("|");
  }
  d.__opt = opt;
  return d;
}
function expandParams(p){
  p = p || {};
  var props = {}, req = [];
  Object.keys(p).forEach(function(k){
    var d = expand(p[k]), opt = !!d.__opt;
    delete d.__opt;
    props[k] = d;
    if(!opt) req.push(k);
  });
  return {type: "object", properties: props, required: req, additionalProperties: true};
}

/* ---------- 校验与类型归一 ---------- */
function coerce(d, v){
  if(v == null || v === "") return {ok: true, v: v};
  if(d.type === "number"){
    if(typeof v === "number") return {ok: isFinite(v), v: v};
    var n = Number(String(v).trim());
    return {ok: isFinite(n), v: n};
  }
  if(d.type === "boolean"){
    if(typeof v === "boolean") return {ok: true, v: v};
    var s = String(v).trim().toLowerCase();
    if(["true", "1", "yes", "on", "开", "是"].indexOf(s) >= 0) return {ok: true, v: true};
    if(["false", "0", "no", "off", "关", "否"].indexOf(s) >= 0) return {ok: true, v: false};
    return {ok: false, v: v, err: "必须是 true/false"};
  }
  if(d.type === "array"){
    if(Array.isArray(v)) return {ok: true, v: v.map(String)};
    if(typeof v === "string"){
      var t = v.trim(); if(!t) return {ok: true, v: []};
      try{ var j = JSON.parse(t); if(Array.isArray(j)) return {ok: true, v: j.map(String)}; }catch(e){ /* 落到分隔符切分 */ }
      return {ok: true, v: t.split(/[\n|、；;]/).map(function(x){ return x.trim(); }).filter(Boolean)};
    }
    return {ok: true, v: [String(v)]};
  }
  if(d.type === "object"){
    if(typeof v === "object") return {ok: true, v: v};
    try{ return {ok: true, v: JSON.parse(String(v))}; }catch(e){ return {ok: false, v: v, err: "必须是 JSON 对象"}; }
  }
  /* string */
  if(typeof v === "object") return {ok: false, v: v, err: "必须是字符串"};
  return {ok: true, v: String(v)};
}
function validate(id, args){
  var def = REG[id];
  args = (args && typeof args === "object") ? args : {};
  if(!def || !def.params) return {ok: true, args: args, errors: []};
  var props = def.params.properties || {}, req = def.params.required || [];
  var out = {}, errors = [];
  req.forEach(function(k){ if(args[k] == null || (typeof args[k] === "string" && args[k].trim() === "")) errors.push("缺必填参数 " + k); });
  Object.keys(args).forEach(function(k){
    var d = props[k];
    if(!d){ out[k] = args[k]; return; }   /* additionalProperties: 宽容放行 */
    var c = coerce(d, args[k]);
    if(!c.ok){ errors.push(k + " " + c.err); return; }
    if(d.enum && d.enum.indexOf(String(c.v)) < 0){ errors.push(k + " 只能是 " + d.enum.join("/") + " 之一"); return; }
    out[k] = c.v;
  });
  req.forEach(function(k){ if(out[k] === undefined && args[k] !== undefined) out[k] = args[k]; });
  return {ok: !errors.length, args: out, errors: errors};
}

/* ---------- 权限 / 确认策略 ---------- */
function policyOfPerm(perm){
  if(perm === "danger") return {perm: "danger", confirm: "double"};
  if(perm === "read") return {perm: "read", confirm: "none"};
  return {perm: "write", confirm: "confirm"};
}
/* 默认危险名单：旧表里已有的删除/清空类工具（执行体不动，只升权限） */
var DANGER_DEFAULT = ["delete_stage", "delete_lorebook_entry", "delete_save", "chat_delete_message"];
function isDanger(id){ return DANGER_DEFAULT.indexOf(id) >= 0 || id === "wipe_all"; }

function normalize(def){
  if(!def || !def.id) throw new Error("工具必须有 id");
  var id = def.id;
  var perm = def.perm || (def.ro ? "read" : (def.ask || def.plan ? "read" : (isDanger(id) ? "danger" : "write")));
  var pol = policyOfPerm(perm);
  if(def.confirm === "none" || def.confirm === "confirm" || def.confirm === "double"){
    /* 显式确认策略只许更严不许更松 */
    var rank = {none: 0, confirm: 1, double: 2};
    if(rank[def.confirm] >= rank[pol.confirm]) pol.confirm = def.confirm;
  }
  var out = {
    id: id, cat: def.cat || "misc", desc: String(def.desc || id),
    params: def.params && def.params.properties ? def.params : expandParams(def.params),
    perm: pol.perm, confirm: pol.confirm,
    run: def.run || null, ask: !!def.ask, plan: !!def.plan,
    summary: def.summary || null, preview: def.preview || null,
    verify: def.verify || null, snap: def.snap || null, readReq: def.readReq || null,
    tags: def.tags || null,
  };
  if(out.perm !== "read" && typeof out.summary !== "function")
    throw new Error("写工具 " + id + " 必须有 summary（改动单展示）");
  return out;
}

function define(def){
  var d = normalize(def);
  d._full = 1;   /* 完整定义：importLegacy 不得覆盖 */
  REG[d.id] = d;
  syncOne(d.id);
  return d;
}
/* 只补元数据（旧表工具的执行体留在原处）：同名已有完整定义则不覆盖执行体 */
function meta(id, m){
  m = m || {};
  var old = REG[id];
  var base = old ? Object.assign({}, old) : {id: id};
  ["cat", "desc", "params", "perm", "confirm", "readReq"].forEach(function(k){
    if(m[k] != null) base[k] = m[k];
  });
  base.id = id;
  /* legacy 元数据条目没有 run：perm 由 ro 推不出来时按危险名单/写操作兜底 */
  if(m.perm) base.perm = m.perm;
  var d = normalize(base);
  REG[id] = d;
  syncOne(id);
  return d;
}
function get(id){ return REG[id] || null; }
function has(id){ return !!REG[id]; }
function ids(){ return Object.keys(REG); }
function list(cat){
  return ids().map(get).filter(function(d){ return !cat || d.cat === cat; });
}
function policyOf(id){ var d = REG[id]; return d ? {perm: d.perm, confirm: d.confirm} : null; }
function categories(){
  var seen = {};
  list().forEach(function(d){ seen[d.cat] = 1; });
  return CAT_ORDER.filter(function(c){ return seen[c]; }).concat(
    Object.keys(seen).filter(function(c){ return CAT_ORDER.indexOf(c) < 0; }));
}

/* ---------- 把策略写回旧表工具对象（assistant TOOLS 的条目） ---------- */
var LEGACY_TARGETS = [];
function bindLegacy(toolsObj){
  if(toolsObj && LEGACY_TARGETS.indexOf(toolsObj) < 0) LEGACY_TARGETS.push(toolsObj);
  ids().forEach(syncOne);
}
function syncOne(id){
  var d = REG[id]; if(!d) return;
  LEGACY_TARGETS.forEach(function(obj){
    var t = obj[id];
    if(!t) return;
    t.perm = d.perm; t.confirm = d.confirm; t.params = d.params; t.cat = d.cat;
    if(d.readReq) t.readReq = d.readReq;
    ["preview", "snap", "verify"].forEach(function(k){ if(d[k]) t[k] = d[k]; });
    /* 旧引擎只认 ro 标志：read ⇒ ro=1；write/danger ⇒ ro=0（走改动单） */
    if(d.perm === "read"){ if(!t.ask && !t.plan) t.ro = 1; }
    else t.ro = 0;
  });
}

/* ---------- 收编旧表：给每个旧工具补 schema/分类/权限 ---------- */
var LEGACY_META = {
  /* 助手自身 */
  ask_user: {cat: "assist", params: {question: "s", options: "a", recommend: "s?"}},
  make_plan: {cat: "assist", params: {steps: "a"}},
  plan_update: {cat: "assist", params: {index: "n", status: "e:done|doing|skip|todo"}},
  remember: {cat: "assist", params: {text: "s"}},
  forget_memory: {cat: "assist", params: {text: "s"}},
  navigate: {cat: "assist", params: {page: "e:chat|detail|writer|traverse|lore|distill|create|settings", runId: "s?", name: "s?"}},
  get_context: {cat: "assist", params: {}},
  /* 书架与角色 */
  list_books: {cat: "book", params: {}},
  get_character: {cat: "book", params: {name: "s", runId: "s?"}},
  list_characters: {cat: "book", params: {runId: "s?"}},
  create_character_card: {cat: "book", params: {name: "s", fields: "o", greeting: "s?"}},
  edit_card_field: {cat: "book", params: {name: "s", field: "s", value: "s", runId: "s?"}},
  /* 剧情 */
  get_plot_progress: {cat: "plot", params: {runId: "s?"}},
  get_stage_detail: {cat: "plot", params: {stage: "s", runId: "s?"}},
  get_current_scene: {cat: "plot", params: {runId: "s?"}},
  get_outline: {cat: "plot", params: {runId: "s?", part: "n?"}},
  search_foreshadow: {cat: "plot", params: {keyword: "s?", runId: "s?"}},
  get_arc: {cat: "plot", params: {name: "s", runId: "s?"}},
  get_world_state: {cat: "plot", params: {}},
  get_plot_plan: {cat: "plot", params: {}},
  set_plot_plan: {cat: "plot", params: {text: "s"}},
  clear_plot_plan: {cat: "plot", params: {}},
  plot_complete_node: {cat: "plot", params: {nodeId: "s?"}},
  plot_start: {cat: "plot", params: {stage: "s", runId: "s?"}},
  plot_abandon: {cat: "plot", params: {runId: "s?", plotrunId: "s?"}},
  push_story: {cat: "plot", params: {mode: "e?:natural|event"}},
  director_inject: {cat: "plot", params: {text: "s"}},
  director_set_style: {cat: "plot", params: {style: "e:slowburn|plotdriver|wildcard|mystery|warm"}},
  /* 世界书与自定义幕 */
  search_worldbook: {cat: "world", params: {keyword: "s?", runId: "s?", name: "s?"}},
  add_lorebook_entry: {cat: "world", params: {title: "s", keys: "a", content: "s"}},
  edit_lorebook_entry: {cat: "world", params: {entry: "s", title: "s?", keys: "a?", content: "s?"}},
  delete_lorebook_entry: {cat: "world", params: {entry: "s"}},
  list_custom_stages: {cat: "world", params: {runId: "s?"}},
  export_custom_stages: {cat: "world", params: {runId: "s?"}},
  import_custom_stages: {cat: "world", params: {json: "s", runId: "s?"}},
  add_stage: {cat: "world", params: {title: "s", description: "s?", afterStage: "s?", nodes: "a?", goal: "s?", entry: "s?"}},
  edit_stage: {cat: "world", params: {stage: "s", title: "s?", description: "s?", goal: "s?", entry: "s?"}},
  add_node: {cat: "world", params: {stage: "s", title: "s", intent: "s?", actors: "a?"}},
  edit_node: {cat: "world", params: {stage: "s", node: "s", title: "s?", intent: "s?"}},
  delete_stage: {cat: "world", params: {stage: "s"}},
  hide_stage: {cat: "world", params: {stage: "s", hide: "b"}},
  /* 原著 */
  search_original: {cat: "book", params: {keyword: "s", runId: "s?"}},
  read_original: {cat: "book", params: {chapter: "n", runId: "s?"}},
  compare_original: {cat: "book", params: {name: "s?", topic: "s?", runId: "s?"}},
  get_relations: {cat: "book", params: {name: "s?", runId: "s?"}},
  get_favor: {cat: "book", params: {name: "s", runId: "s?"}},
  relations_lock: {cat: "book", params: {a: "s", b: "s", locked: "b"}},
  /* 单聊 */
  open_chat: {cat: "chat", params: {name: "s", runId: "s?"}},
  chat_send: {cat: "chat", params: {text: "s"}},
  chat_regen: {cat: "chat", params: {instruction: "s?"}},
  chat_edit_message: {cat: "chat", params: {index: "n?", which: "e?:last_user|last_ai", text: "s"}},
  chat_delete_message: {cat: "chat", params: {index: "n?", which: "e?:last_user|last_ai"}},
  get_chat_transcript: {cat: "chat", params: {limit: "n?"}},
  search_chat: {cat: "chat", params: {keyword: "s"}},
  clear_chat_history: {cat: "chat", params: {}},
  tts_speak: {cat: "chat", params: {index: "n?"}},
  group_mute: {cat: "group", params: {name: "s", mute: "b"}},
  group_start: {cat: "group", params: {members: "a", runId: "s?"}},
  /* 存档 */
  list_saves: {cat: "saves", params: {}},
  create_save: {cat: "saves", params: {name: "s?"}},
  load_save: {cat: "saves", params: {id: "s?", name: "s?", index: "n?"}},
  delete_save: {cat: "saves", params: {id: "s?", name: "s?", index: "n?"}},
  /* 同修 */
  study_status: {cat: "study", params: {}},
  study_courses: {cat: "study", params: {}},
  study_due_reviews: {cat: "study", params: {limit: "n?"}},
  study_open: {cat: "study", params: {route: "e:today|courses|review|handbook", courseId: "s?"}},
  study_grade: {cat: "study", params: {lessonId: "s", reviewId: "s", grade: "e:remember|fuzzy|forgot"}},
  study_add_card: {cat: "study", params: {front: "s", back: "s", standard: "s?", lessonId: "s?"}},
  /* 蒸馏 */
  distill_status: {cat: "distill", params: {}},
  distill_list_packages: {cat: "distill", params: {}},
  distill_candidates: {cat: "distill", params: {pkgId: "s?", novel: "s?"}},
  distill_discover: {cat: "distill", params: {bookId: "s?", novel: "s?", pkgId: "s?"}},
  distill_set_grade: {cat: "distill", params: {name: "s", grade: "e:full|sketch", pkgId: "s?", novel: "s?"}},
  distill_start: {cat: "distill", params: {}},
  distill_upgrade: {cat: "distill", params: {name: "s", pkgId: "s?", novel: "s?"}},
  distill_delete_package: {cat: "distill", params: {pkgId: "s"}},
  /* 剧本包 */
  package_list: {cat: "package", params: {}},
  package_open: {cat: "package", params: {id: "s"}},
  package_delete: {cat: "package", params: {id: "s"}},
  export_package: {cat: "package", params: {pkgId: "s?", novel: "s?"}},
  /* 记忆 */
  memory_get: {cat: "memory", params: {name: "s?", runId: "s?"}},
  memory_add_fact: {cat: "memory", params: {text: "s", cat: "s?", name: "s?", runId: "s?"}},
  memory_toggle_pin: {cat: "memory", params: {id: "s", name: "s?", runId: "s?"}},
  memory_delete_item: {cat: "memory", params: {id: "s", name: "s?", runId: "s?"}},
  memory_delete_fact: {cat: "memory", params: {id: "s", name: "s?", runId: "s?"}},
  memory_clear: {cat: "memory", params: {name: "s?", runId: "s?"}},
  memory_toggle_collect: {cat: "memory", params: {on: "b?"}},
  /* 经典收录 */
  list_classics: {cat: "classics", params: {}},
  add_classic: {cat: "classics", params: {name: "s", pkgId: "s?", novel: "s?"}},
  remove_classic: {cat: "classics", params: {name: "s", pkgId: "s?", novel: "s?"}},
  set_assistant_persona: {cat: "classics", params: {name: "s?", pkgId: "s?", novel: "s?", clear: "b?"}},
  /* 设置与外观 */
  get_config: {cat: "settings", params: {}},
  set_config: {cat: "settings", params: {scope: "e:api|rp|role", key: "s", value: "s"}},
  get_appearance: {cat: "settings", params: {}},
  set_theme: {cat: "settings", params: {theme: "s"}},
  set_wallpaper: {cat: "settings", params: {source: "e:theme|custom"}},
  set_font_scale: {cat: "settings", params: {scale: "s"}},
  set_fontset: {cat: "settings", params: {font: "s"}},
  set_msg_style: {cat: "settings", params: {style: "s"}},
  persona_get: {cat: "settings", params: {runId: "s?"}},
  persona_set: {cat: "settings", params: {name: "s", desc: "s?", extra: "s?", called: "s?", runId: "s?"}},
  /* 生图 */
  image_generate: {cat: "image", params: {prompt: "s", seed: "n?"}},
  image_portrait: {cat: "image", params: {name: "s", runId: "s?"}},
  /* 备份 */
  backup_overview: {cat: "backup", params: {}},
  backup_status: {cat: "backup", params: {}},
  backup_now: {cat: "backup", params: {saf: "b?"}},
  backup_set_auto: {cat: "backup", params: {on: "b", safExport: "b?"}},
  /* 世界数值 */
  world_state: {cat: "chat", params: {}},
  set_weather: {cat: "chat", params: {weather: "s"}},
  adjust_world_time: {cat: "chat", params: {minutes: "n"}},
  /* 行囊任务 */
  list_bag_quests: {cat: "chat", params: {}},
  add_quest: {cat: "chat", params: {text: "s"}},
  complete_quest: {cat: "chat", params: {id: "s?", text: "s?"}},
  drop_bag_item: {cat: "chat", params: {id: "s?", name: "s?"}},
  /* 其他 */
  achievements_list: {cat: "misc", params: {}},
  tools_list: {cat: "assist", params: {category: "s?"}},
};
function importLegacy(toolsObj){
  bindLegacy(toolsObj);
  Object.keys(toolsObj || {}).forEach(function(id){
    var t = toolsObj[id];
    var m = LEGACY_META[id] || {cat: "misc"};
    var base = {id: id, cat: m.cat, params: m.params, run: t.run, ask: t.ask, plan: t.plan, summary: t.summary,
      preview: t.preview, snap: t.snap, verify: t.verify,
      desc: t.desc || id, readReq: t.readReq || null,
      perm: t.perm || (t.ro ? "read" : (t.ask || t.plan ? "read" : (isDanger(id) ? "danger" : "write")))};
    if(REG[id] && REG[id]._full) return;   /* tools_ext 已完整定义的不覆盖 */
    REG[id] = normalize(base);
  });
  ids().forEach(syncOne);
  return Object.keys(toolsObj || {}).length;
}

/* ---------- 给模型看的目录 / 原生 FC schema ---------- */
function permTag(d){
  return d.confirm === "double" ? "（危险操作，二次确认）" : (d.perm === "read" ? "（只读）" : "（写操作，要用户确认）");
}
function argsHint(d){
  var p = d.params && d.params.properties ? d.params.properties : {};
  var req = (d.params && d.params.required) || [];
  return "{" + Object.keys(p).map(function(k){
    return k + (req.indexOf(k) < 0 ? "?" : "") + ":" + shortType(p[k]);
  }).join(", ") + "}";
}
function shortType(d){
  if(d.enum) return d.enum.join("|");
  return {string: "str", number: "num", boolean: "bool", array: "str[]", object: "obj"}[d.type] || d.type;
}
function catalog(opts){
  opts = opts || {};
  var cats = opts.category ? [opts.category] : categories();
  var out = [];
  cats.forEach(function(c){
    var ds = list(c);
    if(!ds.length) return;
    out.push("【" + (CAT_NAMES[c] || c) + "】");
    ds.sort(function(a, b){ return a.id < b.id ? -1 : 1; }).forEach(function(d){
      out.push("- " + d.id + " " + argsHint(d) + "：" + d.desc + permTag(d));
    });
  });
  return out.join("\n");
}
function schemas(){
  return list().filter(function(d){ return d.run || d.ask || d.plan; }).map(function(d){
    return {type: "function", function: {name: d.id,
      description: d.desc + " 参数格式: " + argsHint(d),
      parameters: d.params}};
  });
}
/* 文档用：稳定的清单行（名称/分类/权限/确认/参数/说明） */
function table(){
  return categories().reduce(function(acc, c){
    return acc.concat(list(c).sort(function(a, b){ return a.id < b.id ? -1 : 1; }));
  }, []).map(function(d){
    return {id: d.id, cat: d.cat, catName: CAT_NAMES[d.cat] || d.cat, perm: d.perm,
      confirm: d.confirm, args: argsHint(d), desc: d.desc, run: !!d.run};
  });
}

return {
  define: define, meta: meta, get: get, has: has, ids: ids, list: list,
  policyOf: policyOf, validate: validate, catalog: catalog, schemas: schemas,
  table: table, categories: categories, CAT_NAMES: CAT_NAMES,
  importLegacy: importLegacy, bindLegacy: bindLegacy, _REG: REG,
};
})();
