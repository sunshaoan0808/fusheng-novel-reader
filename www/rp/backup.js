/* 数据采集/序列化层 (B1, 2026-12-13)
 * 审计 §4：22 类资产散在 200+ 个拼接键族里，没有统一注册表 → 备份必须走"白名单前缀 + nd_* 兜底"。
 * 本模块只做"采集 + 分域 JSON + 序列化"，不写盘、不碰 UI（B2 打包、B3 落地、B4 UI、B6 恢复）。
 *
 * 采集口径：
 *   · 每个域 = 若干键前缀（或精确键）；命中即收进该域，未命中任何域的 nd_* 落 raw 兜底。
 *   · 读值统一走 RP_STORE.getSync（MEM/文件/LS），miss 再 await getItemAsync（IDB），
 *     与审计"LS 副本可能已搬进 IDB/文件层"的现状一致——只读 localStorage 会漏数据。
 *   · **allowlist 序列化**：默认最小集。API Key 字段默认置空 + `__redacted:true`；
 *     角色卡 `extensions.soul`（私有记忆/关系）默认剥离；nd_soulmem_bak_ 整族默认不导出。
 *     勾选 includes.apiKeys / includes.privateMemory 才带原值（§5.3）。
 *   · store 内部标记（nd_idbidx_ / nd_idbcopied_ / nd_fileidx_ / nd_store_v）永不导出。
 * Node 测试：可注入 storage/RP_STORE（见 opts.storage / opts.store），无 window 亦可跑。 */
var RP_BACKUP = (function(){
"use strict";
var SCHEMA = 1;
var MARKER_PREFIXES = ["nd_idbidx_", "nd_idbcopied_", "nd_fileidx_"];
var MARKER_KEYS = { "nd_store_v": 1 };
var SOULBAK_PREFIX = "nd_soulmem_bak_";
var BACKUP_STATE_PREFIX = "nd_backup_";
/* 与 securekey.js 的 PROTECTED 口径一致，另覆盖生图/语音类 Key 字段名 */
var KEY_FIELD = /^(key|apiKey|api_key|imgKey|ttsKey|asrKey|secret)$/;
/* 次序即优先级：先匹配更具体的域；raw 永远最后 */
var DOMAINS = [
  { id: "chats", label: "聊天历史（单聊/群聊/穿越）", prefixes: ["nd_chat_", "nd_chatarc_", "nd_group_", "nd_hoststate_v1_", "nd_travchat_", "nd_travws_", "nd_trav_", "nd_identity_", "nd_lastchat_idx", "chat_pin_", "chat_story_"] },
  { id: "saves", label: "平行存档与分支", prefixes: ["nd_saves_", "nd_branchsrc", "nd_statejournal_"] },
  { id: "memories", label: "长期记忆", prefixes: ["nd_mem2_"] },
  { id: "cards", label: "角色卡（自创/导入/写卡草稿）", prefixes: ["nd_custom_chars", "nd_imported_cards", "nd_cw_"], stripSoul: true },
  { id: "packages", label: "蒸馏剧本包与断点", prefixes: ["nd_package_", "nd_distill_ckpt_", "distill_"] },
  { id: "lore", label: "世界书", prefixes: ["nd_lore_"] },
  { id: "personas", label: "人设/预设/正则", prefixes: ["nd_persona_", "nd_stpreset_", "nd_regex_", "nd_promptpreset"] },
  { id: "config", label: "接口配置与用途配置", prefixes: ["nd_api_cfg_v1", "nd_llm_providers_v1", "nd_api_profiles", "nd_llm_roles_v1", "nd_distill_llm", "nd_limits_v1", "nd_llm_v2_mode", "nd_llm_v2"], keys: true },
  { id: "prefs", label: "主题/字体/语言/通知等偏好", prefixes: ["nd_theme_", "nd_fontset_v1", "nd_font_scale", "nd_motion_", "nd_lang", "nd_rp_cfg_v1", "nd_notify", "nd_seg_default_v1", "nd_tshadow", "nd_msgstyle_v1", "nd_chatstyle", "nd_bg_src_v1", "nd_custom_themes_v1", "nd_private", "nd_onboarded", "nd_limits", "rp_wiring_enabled"] },
  { id: "study", label: "学习/同修进度", prefixes: ["nd_study_"] },
  { id: "assets", label: "事件簿/图鉴/成就/统计", prefixes: ["nd_albums_v1", "nd_cg_art_v1", "nd_achv", "nd_playstats_v1", "nd_checkin_v1", "nd_slopstat", "nd_bagquest", "rp_wire_", "rp_adjudicate"] },
  { id: "wallpapers", label: "聊天壁纸", prefixes: ["nd_wallpaper_"] },
  { id: "asst", label: "小助手会话/记忆/撤销/计划", prefixes: ["nd_asst_"] },
  { id: "classics", label: "收录架/助手人设", prefixes: ["nd_classics"] },
  { id: "runtime", label: "任务/剧情运行态", prefixes: ["nd_atasks_", "nd_ataskstate_", "nd_plotrun_", "nd_arcstage_", "nd_scene_", "nd_sceneplay_", "nd_chapter_", "nd_plot_", "nd_plotplan_"] },
  { id: "logs", label: "统计/日志/自检", prefixes: ["nd_ailog", "nd_selftest", "nd_memstatus_"] },
  { id: "uploads", label: "书架原著（注册表；正文走 blobs，见 B2）", prefixes: ["nd_shelf_uploads_v1"] },
  { id: "soulbak", label: "Soul 记忆备份", prefixes: [SOULBAK_PREFIX], privateOnly: true },
  { id: "raw", label: "未归类 nd_* 兜底", prefixes: [], raw: true }
];
var DOMAIN_BY_ID = {};
DOMAINS.forEach(function(d){ DOMAIN_BY_ID[d.id] = d; });

function _store(s){ if(s) return s; try{ return (typeof RP_STORE !== "undefined") ? RP_STORE : null; }catch(e){ return null; } }
function _storage(s){ if(s) return s; try{ return (typeof localStorage !== "undefined") ? localStorage : null; }catch(e){ return null; } }
function _now(){ try{ return Date.now(); }catch(e){ return 0; } }
function _iso(t){ try{ return new Date(t).toISOString(); }catch(e){ return ""; } }
function appVersion(){
  try{ if(typeof window !== "undefined" && window.BUILD_INFO) return String(window.BUILD_INFO.commit || window.BUILD_INFO.vcode || ""); }catch(e){ }
  return "";
}
function _isMarker(k){ if(MARKER_KEYS[k]) return true; for(var i = 0; i < MARKER_PREFIXES.length; i++){ if(k.indexOf(MARKER_PREFIXES[i]) === 0) return true; } return false; }
function _isBackupState(k){ return String(k).indexOf(BACKUP_STATE_PREFIX) === 0; }
/* store 侧键枚举：真实 RP_STORE 不导出全量键（只靠 LS 落盘标记），但允许注入
 * 带 listKeys()/keys()/allKeys() 的 store（Node 测试桩 / 将来 IDB 全量枚举）。 */
function _storeKeys(store){
  var out = [], i;
  try{
    if(!store) return out;
    var fn = store.listKeys || store.keys || store.allKeys;
    if(typeof fn !== "function") return out;
    var r = fn.call(store);
    if(r && typeof r.length === "number"){
      for(i = 0; i < r.length; i++){ if(r[i] != null) out.push(String(r[i])); }
    }else if(r && typeof r[Symbol.iterator] === "function"){
      out = Array.from(r).filter(function(k){ return k != null; }).map(String);
    }
  }catch(e){ }
  return out;
}
/* 全部候选键：LS 现有键 + store 三类落盘标记里的键（LS 副本已搬走时只剩标记）
 * + store 自报的键（若注入了枚举能力）+ opts.extraKeys（调用方已知键） */
function listKeys(st, store, extraKeys){
  var s = _storage(st), out = {}, i;
  if(s){
    try{
      if(typeof s.length === "number" && typeof s.key === "function"){
        for(i = 0; i < s.length; i++){ var k = s.key(i); if(k != null) out[String(k)] = 1; }
      }else{
        Object.keys(s).forEach(function(k){ if(typeof s[k] !== "function") out[k] = 1; });
      }
    }catch(e){ }
  }
  Object.keys(out).forEach(function(k){
    if(k.indexOf("nd_idbidx_") !== 0 && k.indexOf("nd_idbcopied_") !== 0 && k.indexOf("nd_fileidx_") !== 0) return;
    var real = k.replace(/^nd_(idbidx|idbcopied|fileidx)_/, "");
    if(real && !_isMarker(real)) out[real] = 1;
  });
  _storeKeys(store).forEach(function(k){ out[String(k)] = 1; });
  if(extraKeys && typeof extraKeys.length === "number"){
    for(i = 0; i < extraKeys.length; i++){ if(extraKeys[i] != null) out[String(extraKeys[i])] = 1; }
  }
  var keys = Object.keys(out).filter(function(k){ return !_isMarker(k) && !_isBackupState(k); });
  return keys;
}
function domainOf(key){
  /* llm-v2 迁移备份含旧键原始串，永不进备份包（astra 合并复审） */
  if(String(key).indexOf("nd_llm_v2_bak") === 0 || String(key).indexOf("nd_llm_v2_mig") === 0) return DOMAIN_BY_ID.raw;
  for(var i = 0; i < DOMAINS.length; i++){
    var d = DOMAINS[i];
    if(d.raw) continue;
    for(var j = 0; j < (d.prefixes || []).length; j++){
      if(String(key).indexOf(d.prefixes[j]) === 0) return d;
    }
  }
  if(String(key).indexOf("nd_") === 0) return DOMAIN_BY_ID.raw;
  return null;
}
/* 值解析：能 JSON 化的解析成对象（便于 B4 预估体积与 B6 逐域写回），否则保留字符串 */
function parseVal(v){
  if(v == null) return null;
  if(typeof v !== "string") return v;
  var t = String(v).trim();
  if(!t) return "";
  if(t[0] === "{" || t[0] === "[" || t[0] === "\"" || t === "true" || t === "false" || t === "null" || /^-?\d/.test(t)){
    try{ return JSON.parse(t); }catch(e){ }
  }
  return v;
}
/* allowlist 清理：Key 字段默认置空；角色卡私有记忆默认剥离（深度遍历，不改原对象） */
function sanitize(domainId, key, val, include){
  include = include || {};
  var d = DOMAIN_BY_ID[domainId] || {};
  var v = parseVal(val);
  /* 非字符串输入（注入 storage 返回对象时）先深拷贝，避免改缓原对象 */
  if(v && typeof v === "object"){ try{ v = JSON.parse(JSON.stringify(v)); }catch(e){ } }
  if(d.raw && String(key).indexOf(SOULBAK_PREFIX) === 0) return { skip: true };
  if(String(key).indexOf("nd_llm_v2_bak") === 0 || String(key).indexOf("nd_llm_v2_mig") === 0) return { skip: true };
  if(d.privateOnly && !include.privateMemory) return { skip: true };
  var needSoul = d.stripSoul && !include.privateMemory;
  var needKey = !include.apiKeys;
  if(!needSoul && !needKey) return { value: v };
  var redacted = 0, stripped = 0;
  function walk(x, depth){
    if(!x || typeof x !== "object" || depth > 12) return x;
    if(x instanceof Array){
      for(var i = 0; i < x.length; i++) x[i] = walk(x[i], depth + 1);
      return x;
    }
    if(needKey){
      Object.keys(x).forEach(function(f){
        if(KEY_FIELD.test(f)){
          if(typeof x[f] === "string" && x[f]) redacted++;
          x[f] = "";
          x.__redacted = true;
          /* securekey 的设备级标记（本机 Keystore 中才有原值）不随包走 */
          delete x.__nd_sec;
        }
      });
    }
    if(needSoul){
      if(x.extensions && typeof x.extensions === "object" && x.extensions.soul){
        delete x.extensions.soul; stripped++;
      }
      if(x.data && x.data.extensions && x.data.extensions.soul){ delete x.data.extensions.soul; stripped++; }
    }
    Object.keys(x).forEach(function(f){
      if(f === "extensions" || f === "data") return; /* 上面已单独处理其 soul */
      var y = x[f];
      if(y && typeof y === "object") x[f] = walk(y, depth + 1);
    });
    return x;
  }
  var out = walk(v, 0);
  var meta = {};
  if(redacted) meta.redacted = redacted;
  if(stripped) meta.soulStripped = stripped;
  return { value: out, meta: Object.keys(meta).length ? meta : null };
}
/* 采集：异步（IDB 里的键要 await）。返回 {schema, createdAt, includes, domains, counts, bytes} */
function collect(opts){
  opts = opts || {};
  var st = opts.storage || null, store = _store(opts.store);
  var include = {
    apiKeys: !!opts.apiKeys,
    privateMemory: !!opts.privateMemory,
    uploads: !!opts.uploads,
    raw: opts.raw !== false
  };
  var keys = listKeys(st, store, opts.extraKeys);
  var domains = {};
  DOMAINS.forEach(function(d){
    if(d.raw && !include.raw) return;
    domains[d.id] = { id: d.id, label: d.label, keys: {}, count: 0, bytes: 0, meta: null };
  });
  var dropped = { soulbak: 0, unknown: 0, packs: 0 };
  var jobs = [];
  keys.forEach(function(k){
    if(_isBackupState(k)) return; /* 备份系统自身状态不能被旧包恢复覆盖 */
    /* FSPK 的大型 base64 blob（含 staging/.bak）不进 JSON 备份。
     * 索引仍由 nd_* 兜底采集；显式计数供 UI/健康提醒另行导出剧本包。 */
    if(k.indexOf("packs/") === 0){ dropped.packs++; return; }
    var d = domainOf(k);
    if(!d) { dropped.unknown++; return; }
    if(d.raw && !include.raw) return;
    if(d.id === "soulbak" && !include.privateMemory){ dropped.soulbak++; return; }
    jobs.push({ key: k, domain: d.id });
  });
  var s = _storage(st);
  function readVal(k){
    /* 只有回退读到实际值才能消除读错；后续 null 不能证明键不存在。 */
    var v = null, failed = false;
    function readError(){ return new Error("备份读取失败：" + k); }
    try{ if(store && store.getSync) v = store.getSync(k); }catch(e){ failed = true; }
    if(v != null) return Promise.resolve(v);
    try{ if(s) v = s.getItem(k); }catch(e){ failed = true; }
    if(v != null) return Promise.resolve(v);
    try{
      if(store && store.getItemAsync) v = store.getItemAsync(k);
    }catch(e){ failed = true; }
    return Promise.resolve(v).then(function(x){
      if(x == null && failed) throw readError();
      return x;
    }, function(){ throw readError(); });
  }
  return Promise.all(jobs.map(function(j){
    return readVal(j.key).then(function(raw){
      if(raw == null) return null;
      var r = sanitize(j.domain, j.key, raw, include);
      if(r.skip) return null;
      var box = domains[j.domain];
      box.keys[j.key] = r.value;
      box.count++;
      if(r.meta) box.meta = box.meta || {}, Object.keys(r.meta).forEach(function(m){ box.meta[m] = (box.meta[m] || 0) + r.meta[m]; });
      return null;
    });
  })).then(function(){
    var counts = {}, bytes = { total: 0, byDomain: {} };
    Object.keys(domains).forEach(function(id){
      var d = domains[id];
      var txt = "";
      try{ txt = JSON.stringify(d.keys); }catch(e){ txt = ""; }
      d.bytes = txt.length;
      bytes.byDomain[id] = d.bytes;
      bytes.total += d.bytes;
      counts[id] = d.count;
      if(!d.count) delete domains[id]; /* 空域不落文件，manifest 里 counts 仍留 0 */
    });
    var t = _now();
    return { schema: SCHEMA, createdAt: _iso(t), createdAtMs: t, appVersion: appVersion(),
      includes: include, domains: domains, counts: counts, bytes: bytes, dropped: dropped };
  });
}
/* 序列化为分域 JSON 文件（B2 拿去 zip）：data/<id>.json；空域不生成文件 */
function serialize(col){
  if(!col || !col.domains) throw new Error("serialize: 需要 collect() 结果");
  var files = [];
  Object.keys(col.domains).forEach(function(id){
    var d = col.domains[id];
    files.push({ path: "data/" + id + ".json", domain: id,
      text: JSON.stringify({ id: id, schema: col.schema, keys: d.keys, meta: d.meta || null }, null, 0) });
  });
  files.sort(function(a, b){ return a.path < b.path ? -1 : 1; });
  return { schema: col.schema, createdAt: col.createdAt, includes: col.includes,
    counts: col.counts, bytes: { total: col.bytes.total, data: col.bytes.total, blobs: 0 },
    files: files,
    manifest: { app: "fusheng", kind: "backup", schema: col.schema, appVersion: col.appVersion,
      createdAt: col.createdAt, counts: col.counts,
      bytes: { total: col.bytes.total, data: col.bytes.total, blobs: 0 },
      includes: col.includes, entries: [], base: null } };
}
/* 单项/按域挑选（B6 选择性恢复的入口）：domains=[...]，keys=[...] 精确键过滤 */
function pick(col, sel){
  sel = sel || {};
  var wantD = sel.domains && sel.domains.length ? {} : null;
  if(wantD) sel.domains.forEach(function(d){ wantD[d] = 1; });
  var wantK = sel.keys && sel.keys.length ? {} : null;
  if(wantK) sel.keys.forEach(function(k){ wantK[k] = 1; });
  var out = { schema: col.schema, createdAt: col.createdAt, includes: col.includes, counts: {}, domains: {} };
  Object.keys(col.domains || {}).forEach(function(id){
    if(wantD && !wantD[id]) return;
    var src = col.domains[id], keys = {}, n = 0;
    Object.keys(src.keys).forEach(function(k){
      if(wantK && !wantK[k]) return;
      keys[k] = src.keys[k]; n++;
    });
    if(!n) return;
    out.domains[id] = { id: id, label: src.label, keys: keys, count: n, meta: src.meta || null };
    out.counts[id] = n;
  });
  return out;
}
return { SCHEMA: SCHEMA, DOMAINS: DOMAINS, domainOf: domainOf, listKeys: listKeys,
  sanitize: sanitize, collect: collect, serialize: serialize, pick: pick };
})();
if(typeof window !== "undefined" && window && !window.RP_BACKUP) window.RP_BACKUP = RP_BACKUP;
if(typeof module !== "undefined" && module.exports) module.exports = RP_BACKUP;
