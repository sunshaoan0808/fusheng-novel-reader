/* fspk_seal.js — L1 分幕封存（剧透自检 / AES-GCM 封存 / 运行时逐幕解锁）
 * 依据：opus-scriptpack-share-20261213.md §5.1 诚实边界 / §5.2 分幕封存 / §5.3 世界书分级 / §5.4 终局态
 * 双环境：浏览器挂 window.FSPK_SEAL；Node 下 module.exports（测试用 crypto.webcrypto 同 API）。
 *
 * 诚实边界（明写）：浮生是本地 App，密钥最终在用户手机上。L1 只是混淆：
 * 防的是「解压 + 搜一下」和手滑预览，不防会写 JS 的人，也不防逆向。预览卡固定文案已明写。
 *
 * 封存结构（明文部分）：
 *   data/run.json          只留第 1 幕：plot/arc 终局/outline 等切走
 *   data/cards.json        只留 early 身份；arc_mid/arc_end/timeline_stage/life_timeline 切走，
 *                          md 里对应行剥掉
 *   data/worldcard.json    条目 spoiler 0-1 留明文；2-3 级切走
 *   sealed/act_<n>.bin     AES-GCM(明文 JSON)，n>=2
 * manifest:
 *   spoiler_policy = "sealed"
 *   sealed[] = [{act, path, sha256(明文)}]      ← 整幕哈希承诺（不对单个短字段承诺）
 *   seal_base_sha256 = 明文文件清单（不含 sealed/）的 pack_sha256
 *
 * 为什么密钥不用 manifest.pack_sha256：pack_sha256 含 sealed 密文，密文又由 key 决定，
 * 会成环。这里按报告意图取「明文部分的 pack_sha256」作 seal_base_sha256，
 * key = HKDF(seal_base_sha256 ‖ "act" ‖ n)。此偏离已写进阶段报告。
 */
(function(){
"use strict";

var M = (typeof window !== "undefined" && window.FSPK_MANIFEST) ? window.FSPK_MANIFEST
  : ((typeof require === "function") ? require("./fspk_manifest.js") : null);
if(!M) throw new Error("fspk_seal.js 需先加载 fspk_manifest.js");

var MAGIC = "FSPKSEAL1";
var MAGIC_BYTES = new TextEncoder().encode(MAGIC);
var SALT = "fspk-seal-v1";
var IV_BYTES = 12;

/* 终局态字段（grep 真实字段名：www/rp/arc.js L54-70、rp_cards_*.json fields）
 * arc_mid/arc_end = 弧光中/终；timeline_stage = 当前时间坐标（可能是后期）；
 * life_timeline = 一生时间线；pre_intro = 登场前史（可能含结局）；pressure_truth = 压力下的真相。 */
var TERMINAL_CARD_FIELDS = [
  "arc_mid", "arc_end", "timeline_stage", "life_timeline", "pre_intro", "pressure_truth"
];
/* run.json 里可能整段含后文的字段：大纲/分节摘要移到封存区 */
var LATE_RUN_KEYS = ["outline_md", "sections"];

function utf8(s){ return new TextEncoder().encode(String(s)); }
function isObj(v){ return !!v && typeof v === "object" && !Array.isArray(v); }
function clone(v){ return v == null ? v : JSON.parse(JSON.stringify(v)); }
function err(code, msg, detail){ var e = new Error(msg || code); e.code = code; if(detail) e.detail = detail; return e; }

function cryptoObj(){
  try{ if(typeof globalThis !== "undefined" && globalThis.crypto && globalThis.crypto.subtle) return globalThis.crypto; }catch(e){ /* fallthrough */ }
  try{ if(typeof crypto !== "undefined" && crypto && crypto.subtle) return crypto; }catch(e){ /* fallthrough */ }
  try{
    if(typeof require === "function"){
      var wc = require("crypto").webcrypto;
      if(wc && wc.subtle) return wc;
    }
  }catch(e){ /* 无 webcrypto */ }
  return null;
}
function subtleOf(){
  var c = cryptoObj();
  if(!c || !c.subtle) throw err("E_NO_CRYPTO", "当前环境没有 WebCrypto（需要 AES-GCM/HKDF），已拒绝明文导出");
  return c.subtle;
}

/* key = HKDF(sealBase ‖ "act" ‖ n)，AES-GCM 256 */
async function deriveKey(sealBase, act){
  var sub = subtleOf();
  var ikm = utf8(String(sealBase) + "|act|" + Number(act));
  var baseKey = await sub.importKey("raw", ikm, "HKDF", false, ["deriveKey"]);
  return await sub.deriveKey(
    { name: "HKDF", hash: "SHA-256", salt: utf8(SALT), info: utf8("fspk:act:" + Number(act)) },
    baseKey, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]
  );
}
function concat(a, b, c){
  var out = new Uint8Array(a.length + b.length + c.length);
  out.set(a, 0); out.set(b, a.length); out.set(c, a.length + b.length);
  return out;
}
function startsWithMagic(b){
  if(!b || b.length < MAGIC_BYTES.length) return false;
  for(var i = 0; i < MAGIC_BYTES.length; i++) if(b[i] !== MAGIC_BYTES[i]) return false;
  return true;
}
async function encryptAct(sealBase, act, plainBytes){
  var sub = subtleOf();
  var key = await deriveKey(sealBase, act);
  var iv = cryptoObj().getRandomValues(new Uint8Array(IV_BYTES));
  var ct = new Uint8Array(await sub.encrypt({ name: "AES-GCM", iv: iv }, key, plainBytes));
  return concat(MAGIC_BYTES, iv, ct);
}
async function decryptAct(sealBase, act, sealedBytes, expectedSha){
  var b = (sealedBytes instanceof Uint8Array) ? sealedBytes : new Uint8Array(sealedBytes);
  if(!startsWithMagic(b)) throw err("E_SEAL_FORMAT", "封存幕文件格式不符（缺 FSPKSEAL1 魔数）");
  var iv = b.slice(MAGIC_BYTES.length, MAGIC_BYTES.length + IV_BYTES);
  var ct = b.slice(MAGIC_BYTES.length + IV_BYTES);
  var key = await deriveKey(sealBase, act);
  var plain;
  try{
    plain = new Uint8Array(await subtleOf().decrypt({ name: "AES-GCM", iv: iv }, key, ct));
  }catch(e){
    throw err("E_SEAL_DECRYPT", "封存幕解密失败（密钥不符或文件被篡改）");
  }
  if(expectedSha){
    var h = await M.sha256Hex(plain);
    if(h !== expectedSha) throw err("E_SEAL_COMMIT", "封存幕明文哈希与承诺不符（内容被改动）");
  }
  return plain;
}

/* ── 终局字段行剥离（md 里 `- arc_end: …` / `- **arc_end**: …`） ── */
function stripTerminalLines(md){
  if(typeof md !== "string") return md;
  var re = new RegExp("^\\s*(?:[-*]\\s*)?\\*{0,2}(?:" + TERMINAL_CARD_FIELDS.join("|") + ")\\*{0,2}\\s*[:：]", "i");
  return md.split(/\r?\n/).filter(function(line){ return !re.test(line); }).join("\n");
}
function stripProfiles(profiles){
  if(!Array.isArray(profiles)) return profiles;
  return profiles.map(function(p){
    if(!isObj(p)) return p;
    var o = clone(p);
    if(typeof o.md === "string") o.md = stripTerminalLines(o.md);
    return o;
  });
}

function addTerms(set, s){
  var t = String(s == null ? "" : s).trim();
  if(t.length >= 4) set[t] = 1;   /* 与 verify.js 同口径：<4 字的短词不当作剧透承诺 */
}

/* ── 拆分：明文只留第 1 幕，其余按幕装进 sealed[] ──
 * input: {run, cards, worldcard}
 * 返回 {applied, actCount, run, cards, worldcard, sealed:[{act, data}], terms[]}
 * 不修改入参（深拷贝后改）。 */
function splitForSeal(input){
  input = input || {};
  var run = clone(input.run);
  var cards = Array.isArray(input.cards) ? clone(input.cards) : [];
  var wc = input.worldcard ? clone(input.worldcard) : null;
  var out = { applied: false, actCount: 0, run: run, cards: cards, worldcard: wc, sealed: [], terms: [] };
  if(!isObj(run)) return out;
  var dd = (wc && Array.isArray(wc.directorDefinitions)) ? wc.directorDefinitions[0] : null;
  var stages = (dd && Array.isArray(dd.stages)) ? dd.stages : [];
  var actCount = stages.length;
  if(actCount < 2) return out;
  for(var si = 0; si < actCount; si++) if(!isObj(stages[si])) return out;
  out.applied = true;
  out.actCount = actCount;

  var nodes = Array.isArray(dd.nodes) ? dd.nodes : [];
  var byStage = {};
  nodes.forEach(function(n){
    if(n && n.stageId) (byStage[n.stageId] || (byStage[n.stageId] = [])).push(n);
  });

  /* 1) 世界卡：第 1 幕全留，后续幕只留骨架（id/幕号），真标题/节点进封存 */
  var ddPlain = clone(dd);
  var plainStages = [clone(stages[0])];
  for(var i = 1; i < actCount; i++){
    var st = stages[i] || {};
    plainStages.push({ id: st.id, title: "第 " + (i + 1) + " 幕", description: "", nodeIds: [], completion: false, sealed: true });
  }
  ddPlain.stages = plainStages;
  ddPlain.nodes = clone(byStage[stages[0].id] || []);
  wc.directorDefinitions = [ddPlain].concat((wc.directorDefinitions || []).slice(1));

  var acts = {};
  function actBox(n){
    if(!acts[n]) acts[n] = { act: n, stage: null, nodes: [], worldbook: [], cards: [], foreshadowing: [], arcs: [], plot: null, runExtra: null };
    return acts[n];
  }
  for(i = 1; i < actCount; i++){
    var box = actBox(i + 1);
    box.stage = clone(stages[i]);
    box.nodes = clone(byStage[stages[i].id] || []);
  }
  var lastAct = actCount;

  /* 2) 世界书：0-1 明文；2→第 2 幕；3→最后一幕（宁可多封） */
  function splitEntries(entries){
    var keep = [], sealed = [];
    (Array.isArray(entries) ? entries : []).forEach(function(e){
      if(!isObj(e)) { keep.push(e); return; }
      var lv = M.normalizeSpoiler(e.spoiler);
      if(lv <= 1){ var k = clone(e); k.spoiler = lv; keep.push(k); }
      else{
        var target = (lv === 3) ? lastAct : Math.min(lastAct, 2);
        actBox(target).worldbook.push(clone(e));
      }
    });
    return keep;
  }
  if(Array.isArray(wc.worldBookEntries)) wc.worldBookEntries = splitEntries(wc.worldBookEntries);
  if(Array.isArray(run.worldbook)) run.worldbook = splitEntries(run.worldbook);

  /* 3) 角色卡：终局字段切到最后一幕，md 对应行剥掉 */
  cards = cards.map(function(c){
    if(!isObj(c)) return c;
    var o = clone(c);
    var term = {};
    TERMINAL_CARD_FIELDS.forEach(function(k){
      if(o.fields && Object.prototype.hasOwnProperty.call(o.fields, k)){ term[k] = o.fields[k]; delete o.fields[k]; }
    });
    if(Object.keys(term).length) actBox(lastAct).cards.push({ name: o.name, fields: term });
    if(typeof o.md === "string") o.md = stripTerminalLines(o.md);
    return o;
  });

  /* 4) run.arcs：明文只留起点，终局/中段/证据切最后一幕 */
  if(Array.isArray(run.arcs)){
    var plainArcs = [];
    run.arcs.forEach(function(a){
      if(!isObj(a)){ plainArcs.push(a); return; }
      plainArcs.push({ character: a.character, arc_type: a.arc_type, arc_start: a.arc_start, echo_start: a.echo_start });
      actBox(lastAct).arcs.push(clone(a));
    });
    run.arcs = plainArcs;
  }

  /* 5) 伏笔：有兑现的（resolved/payoff/evidence）整条进第 2 幕；未兑现只留钩子。
   * foreshadowing 在包里是独立文件（data/foreshadowing.json），调用方通过 input.foreshadowing
   * 传进来；run.foreshadowing 仅作兜底。 */
  var inputForeshadowing = Array.isArray(input.foreshadowing) ? input.foreshadowing : null;
  var fsSource = inputForeshadowing || (Array.isArray(run.foreshadowing) ? run.foreshadowing : null);
  var plainFsFinal = null;
  if(Array.isArray(fsSource)){
    var plainFs = [];
    fsSource.forEach(function(f){
      if(!isObj(f)){ plainFs.push(f); return; }
      var paid = f.status === "resolved" || !!f.payoff_chunk || !!f.evidence || !!f.reason;
      if(paid) actBox(2).foreshadowing.push(clone(f));
      else plainFs.push({
        hook: f.hook, kind: f.kind, setup_chunk: f.setup_chunk,
        characters: clone(f.characters || []), status: f.status || "open"
      });
    });
    plainFsFinal = plainFs;
    if(Array.isArray(run.foreshadowing)) run.foreshadowing = plainFs;
  }

  /* 6) plot（CHAR_PLOTS 原著脉络）没有可靠的分幕标记：整段进第 2 幕，
   *    宁可第 1 幕暂时看不到原著脉络，也不把结局明文留在包里（报告 §5.2）。 */
  if(run.plot !== undefined){ actBox(2).plot = clone(run.plot); delete run.plot; }

  /* 7) 大纲/分节摘要：整段进第 2 幕（它们常是全书脉络的浓缩） */
  if(run.outline_md !== undefined || run.sections !== undefined){
    var extra = {};
    LATE_RUN_KEYS.forEach(function(k){ if(run[k] !== undefined){ extra[k] = clone(run[k]); delete run[k]; } });
    actBox(2).runExtra = extra;
  }

  /* 8) 档案 md 的终局字段行剥掉（run.profiles[].md） */
  run.profiles = stripProfiles(run.profiles);

  /* 9) 收集剧透词（后续幕标题/节点标题/被封世界书条目标题），用于导出前自检 */
  var termSet = {};
  Object.keys(acts).forEach(function(n){
    var a = acts[n];
    if(a.stage && a.stage.title) addTerms(termSet, a.stage.title);
    (a.nodes || []).forEach(function(nd){ if(nd && nd.title) addTerms(termSet, nd.title); });
    (a.worldbook || []).forEach(function(e){ if(e && e.comment) addTerms(termSet, e.comment); });
  });

  out.run = run;
  out.cards = cards;
  out.worldcard = wc;
  out.foreshadowing = Array.isArray(inputForeshadowing) ? plainFsFinal : undefined;
  out.sealed = Object.keys(acts).sort(function(a, b){ return +a - +b; }).map(function(n){ return acts[n]; });
  out.terms = Object.keys(termSet);
  return out;
}

/* 导出前自检：扫描全部明文（manifest 显示字段 + run/cards/worldcard）里的剧透词。
 * 返回命中 [{path, term}]；空数组=通过。 */
function scanPlaintext(parts, terms){
  var hits = [];
  if(!terms || !terms.length) return hits;
  function walk(v, path){
    if(typeof v === "string"){
      for(var i = 0; i < terms.length; i++){
        if(terms[i] && v.indexOf(terms[i]) >= 0){ hits.push({ path: path, term: terms[i] }); if(hits.length > 50) return; }
      }
      return;
    }
    if(Array.isArray(v)){
      for(var j = 0; j < v.length; j++){ walk(v[j], path + "[" + j + "]"); if(hits.length > 50) return; }
      return;
    }
    if(isObj(v)){
      Object.keys(v).forEach(function(k){
        if(hits.length > 50) return;
        if(terms.indexOf(k) >= 0) hits.push({ path: path + "." + k, term: k });
        walk(v[k], path + "." + k);
      });
    }
  }
  Object.keys(parts || {}).forEach(function(k){ walk(parts[k], k); });
  return hits;
}

/* 封存清单校验（导入时） */
function validateSealedManifest(manifest, files){
  var errors = [], warnings = [];
  var policy = manifest && manifest.spoiler_policy;
  var list = manifest && manifest.sealed;
  if(policy !== "sealed"){
    if(Array.isArray(list) && list.length) warnings.push({ code: "sealed_ignored", msg: "spoiler_policy 非 sealed，封存清单被忽略" });
    return { ok: true, errors: errors, warnings: warnings };
  }
  /* 老包/枚举未知被 M1 归一成 sealed 但没有 sealed 清单：只告警不拒（宽进，§6.1.3）；
   * 显式写了空数组才算结构错误。 */
  if(list === undefined || list === null){
    warnings.push({ code: "sealed_missing", msg: "spoiler_policy=sealed 但 manifest.sealed 缺失（按无封存幕处理）" });
    return { ok: true, errors: errors, warnings: warnings };
  }
  if(!Array.isArray(list) || !list.length){
    errors.push({ code: "sealed_missing", msg: "spoiler_policy=sealed 但 manifest.sealed 为空" });
    return { ok: false, errors: errors, warnings: warnings };
  }
  if(typeof manifest.seal_base_sha256 !== "string" || !M.SHA256_RE.test(manifest.seal_base_sha256))
    errors.push({ code: "seal_base_bad", msg: "seal_base_sha256 缺失或格式非法" });
  var seen = {};
  list.forEach(function(s, i){
    var p = "sealed[" + i + "]";
    if(!isObj(s)){ errors.push({ code: "sealed_item", msg: p + " 不是对象" }); return; }
    if(typeof s.act !== "number" || Math.floor(s.act) !== s.act || s.act < 2)
      errors.push({ code: "sealed_act", msg: p + ".act 须为 ≥2 的整数" });
    var want = "sealed/act_" + s.act + ".bin";
    if(s.path !== want) errors.push({ code: "sealed_path", msg: p + ".path 须为 " + want });
    if(typeof s.sha256 !== "string" || !M.SHA256_RE.test(s.sha256))
      errors.push({ code: "sealed_sha", msg: p + ".sha256 须为 64 位小写十六进制" });
    if(seen[s.act]) errors.push({ code: "sealed_dup", msg: "封存幕重复：act " + s.act });
    seen[s.act] = 1;
    if(files && typeof files.has === "function" && !files.has(s.path))
      errors.push({ code: "sealed_file_missing", msg: "封存幕文件缺失：" + s.path });
  });
  return { ok: !errors.length, errors: errors, warnings: warnings };
}

/* ── 运行时：注册/解锁/注入（不落盘明文） ── */
var registry = {};   /* runId -> {manifest, files, sealBase, unlocked, pending, actCount} */

function worldcardOf(runId){
  try{ if(typeof window !== "undefined" && window["__WORLDCARD_" + runId]) return window["__WORLDCARD_" + runId]; }catch(e){ /* ignore */ }
  return null;
}
function dataRoot(){
  try{ if(typeof window !== "undefined" && window.__DATA__) return window.__DATA__; }catch(e){ /* ignore */ }
  return null;
}
function registerPack(runId, pack){
  if(!runId || !pack || !pack.manifest || !pack.files) return null;
  var m = pack.manifest;
  if(m.spoiler_policy !== "sealed" || !Array.isArray(m.sealed)) return null;
  registry[runId] = {
    manifest: m, files: pack.files, sealBase: m.seal_base_sha256,
    unlocked: {}, pending: {}, actCount: m.sealed.length ? m.sealed[m.sealed.length - 1].act : 1
  };
  return registry[runId];
}
function unregister(runId){ try{ delete registry[runId]; }catch(e){ /* ignore */ } }
function sealedMeta(runId, act){
  var r = registry[runId];
  if(!r) return null;
  for(var i = 0; i < r.manifest.sealed.length; i++) if(r.manifest.sealed[i].act === act) return r.manifest.sealed[i];
  return null;
}

/* 把一幕数据合并进运行时结构（只写内存，不落盘） */
function injectAct(runId, actObj){
  var D = dataRoot();
  var run = (D && D.runs) ? D.runs[runId] : null;
  var wc = worldcardOf(runId);
  var dd = (wc && Array.isArray(wc.directorDefinitions)) ? wc.directorDefinitions[0] : null;
  var n = Number(actObj && actObj.act) || 0;
  if(dd && actObj.stage){
    var idx = n - 1;
    if(idx >= 0 && idx < dd.stages.length) dd.stages[idx] = actObj.stage;
  }
  if(dd && Array.isArray(actObj.nodes) && actObj.nodes.length){
    var ids = {};
    (dd.nodes || []).forEach(function(x){ if(x && x.id) ids[x.id] = 1; });
    actObj.nodes.forEach(function(x){ if(x && x.id && !ids[x.id]){ dd.nodes.push(x); ids[x.id] = 1; } });
  }
  if(wc && Array.isArray(actObj.worldbook) && actObj.worldbook.length){
    wc.worldBookEntries = (wc.worldBookEntries || []).concat(actObj.worldbook);
  }
  if(run && Array.isArray(actObj.worldbook) && actObj.worldbook.length){
    run.worldbook = (run.worldbook || []).concat(actObj.worldbook);
  }
  if(D && D.rp_cards && Array.isArray(actObj.cards)){
    var cards = D.rp_cards[runId] || [];
    actObj.cards.forEach(function(c){
      if(!c || !c.name) return;
      var hit = null;
      for(var i = 0; i < cards.length; i++) if(cards[i] && cards[i].name === c.name){ hit = cards[i]; break; }
      if(hit){ hit.fields = hit.fields || {}; Object.keys(c.fields || {}).forEach(function(k){ hit.fields[k] = c.fields[k]; }); }
    });
  }
  if(run && Array.isArray(actObj.foreshadowing) && actObj.foreshadowing.length){
    run.foreshadowing = (run.foreshadowing || []).concat(actObj.foreshadowing);
  }
  if(run && Array.isArray(actObj.arcs) && actObj.arcs.length){
    var byName = {};
    if(!Array.isArray(run.arcs)) run.arcs = [];
    (run.arcs || []).forEach(function(a){ if(a && a.character) byName[a.character] = a; });
    actObj.arcs.forEach(function(a){
      if(!a || !a.character) return;
      if(byName[a.character]) Object.keys(a).forEach(function(k){ byName[a.character][k] = a[k]; });
      else run.arcs.push(a);
    });
  }
  if(run && actObj.plot){
    run.plot = actObj.plot;
    try{
      if(typeof window !== "undefined"){
        if(!window.CHAR_PLOTS) window.CHAR_PLOTS = {};
        window.CHAR_PLOTS[runId] = actObj.plot;
      }
    }catch(e){ /* ignore */ }
  }
  if(run && actObj.runExtra){
    Object.keys(actObj.runExtra).forEach(function(k){ run[k] = actObj.runExtra[k]; });
  }
  return true;
}

async function unlockAct(runId, act){
  var r = registry[runId];
  if(!r) throw err("E_SEAL_UNREGISTERED", "剧本包未注册封存数据");
  if(r.unlocked[act]) return { act: act, cached: true };
  if(r.pending[act]) return r.pending[act];
  var pending = (async function(){
    var meta = sealedMeta(runId, act);
    if(!meta) throw err("E_SEAL_NO_ACT", "包里没有第 " + act + " 幕封存数据");
    var bytes = r.files.get(meta.path);
    if(!bytes) throw err("E_SEAL_FILE_MISSING", "封存幕文件缺失：" + meta.path);
    var plain = await decryptAct(r.sealBase, act, bytes, meta.sha256);
    var obj;
    try{ obj = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(plain)); }
    catch(e){ throw err("E_SEAL_JSON", "封存幕明文不是合法 JSON"); }
    injectAct(runId, obj);
    r.unlocked[act] = true;
    return { act: act, data: obj };
  })();
  r.pending[act] = pending;
  return pending.then(function(result){
    delete r.pending[act];
    return result;
  }, function(e){
    delete r.pending[act];
    throw e;
  });
}
function stageIndexOf(runId, stageId){
  var wc = worldcardOf(runId);
  var dd = (wc && Array.isArray(wc.directorDefinitions)) ? wc.directorDefinitions[0] : null;
  var stages = (dd && dd.stages) || [];
  for(var i = 0; i < stages.length; i++) if(stages[i] && stages[i].id === stageId) return i;
  return -1;
}
async function unlockForStage(runId, stageId){
  var r = registry[runId];
  if(!r) return [];
  var idx = stageIndexOf(runId, stageId);
  var upto = idx >= 0 ? idx + 1 : 1;   /* 幕号 1-based */
  var done = [];
  for(var act = 2; act <= upto; act++){
    if(r.unlocked[act]) continue;
    try{ await unlockAct(runId, act); done.push(act); }
    catch(e){ throw e; }
  }
  return done;
}
function latestStageId(runId){
  try{
    if(typeof RP_PLOTRUN === "undefined" || !RP_PLOTRUN.allStates) return null;
    var all = RP_PLOTRUN.allStates(), best = null;
    all.forEach(function(st){
      if(st && st.runId === runId && (!best || (st.updatedAt || 0) > (best.updatedAt || 0))) best = st;
    });
    return best ? best.stageId : null;
  }catch(e){ return null; }
}
async function syncRun(runId){
  var r = registry[runId];
  if(!r) return [];
  var sid = latestStageId(runId);
  if(!sid) return [];
  try{ return await unlockForStage(runId, sid); }
  catch(e){ if(typeof console !== "undefined") console.warn("[fspk] seal sync failed", e && e.message || e); return []; }
}

/* 剧情推进入口包一层：进入第 n 幕前先解锁 2..n 幕（异步解密后再走原 plotlineStart） */
var _hooked = false;
function attachHooks(){
  if(typeof window === "undefined") return;
  if(typeof window.plotlineStart !== "function" || window.__fspkPlotlineWrapped) return;
  if(_hooked) return;
  _hooked = true;
  if(typeof window.plotlineStart === "function" && !window.__fspkPlotlineWrapped){
    var orig = window.plotlineStart;
    window.__fspkPlotlineWrapped = true;
    window.plotlineStart = function(runId, stageId, plotrunId){
      var args = arguments;
      if(registry[runId]){
        unlockForStage(runId, stageId).then(function(){ orig.apply(window, args); })
          .catch(function(e){
            var msg = "封存幕解锁失败：" + (e && e.message || e);
            if(typeof toast === "function"){ try{ toast(msg); return; }catch(ignore){ /* ignore */ } }
            if(typeof rpToast === "function"){ try{ rpToast(msg); return; }catch(ignore){ /* ignore */ } }
            if(typeof console !== "undefined") console.warn("[fspk] " + msg);
          });
        return;
      }
      return orig.apply(window, args);
    };
  }
}
if(typeof window !== "undefined" && typeof document !== "undefined"){
  if(document.readyState === "complete" || document.readyState === "interactive") setTimeout(attachHooks, 0);
  else document.addEventListener("DOMContentLoaded", attachHooks);
}

var API = {
  MAGIC: MAGIC, MAGIC_BYTES: MAGIC_BYTES, SALT: SALT, IV_BYTES: IV_BYTES,
  TERMINAL_CARD_FIELDS: TERMINAL_CARD_FIELDS, LATE_RUN_KEYS: LATE_RUN_KEYS,
  deriveKey: deriveKey, encryptAct: encryptAct, decryptAct: decryptAct,
  stripTerminalLines: stripTerminalLines, splitForSeal: splitForSeal,
  scanPlaintext: scanPlaintext, validateSealedManifest: validateSealedManifest,
  registerPack: registerPack, unregister: unregister, unlockAct: unlockAct,
  unlockForStage: unlockForStage, stageIndexOf: stageIndexOf,
  syncRun: syncRun, injectAct: injectAct, attachHooks: attachHooks,
  _registry: function(){ return registry; }
};
if(typeof window !== "undefined") window.FSPK_SEAL = API;
if(typeof module !== "undefined" && module.exports) module.exports = API;
})();
