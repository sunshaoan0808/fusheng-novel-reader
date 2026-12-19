/* fspk_export.js — 剧本包导出（剧本包传播 MVP · M2）
 * 依据：opus-scriptpack-share-20261213.md §3.1 容器结构 / §3.2 manifest / §5.3 剧透分级 / §6.2 不可信内容。
 * 双环境：浏览器挂 window.FSPK_EXPORT；Node 下 module.exports（测试直接 require）。
 *
 * 硬规则（改这里前先读 §3.1 / §6.2）：
 *   1) 只按白名单取字段，禁止「整对象序列化再删」——原始 run 里有 rp_cards/方法学等运行期字段。
 *   2) 硬排除：任何键名以 original_ / event_calendar_ / consistency_ 开头的字段一律不进包（原著全文、
 *      管线中间产物）；这两个前缀在递归清洗里逐层生效，不依赖调用方挑选。
 *   3) 私有记忆剥离（安全红线）：递归剥离玩家侧 Soul 私有记忆字段。真实字段名来自 www/rp/soul.js
 *      的 blankSoul() 结构（memory.{short_term.recent/context, long_term.facts/emotional/by_perspective}
 *      与 trajectory[]，挂在 card.extensions.soul 或 card.raw.extensions.soul 下）。剥离键名清单
 *      PRIVATE_MEMORY_KEYS 见下方注释；命中即整键丢弃（连同子对象），不做局部保留。
 *      character_book 不剥（那是世界书/人设资料，不是玩家记忆）。
 *   4) 图片：浏览器侧 canvas 重编码为 webp（立绘长边 1024 / 头像 256，q=0.8，顺带剥 EXIF）；
 *      重编码不可用时只收 png/jpg/webp 原图且 ≤8MB，超了跳过并在结果 skipped[] 里列明。
 *      测试/Node 侧通过 opts.loadImage 注入字节，不碰 DOM。
 *   5) 出口：<id>.fusheng.zip；原生桥 sharePackFile(fileName, base64) 存在则走桥（M3 实现），
 *      否则浏览器 <a download> 兜底。
 */
(function(){
"use strict";

var M = (typeof window !== "undefined" && window.FSPK_MANIFEST) ? window.FSPK_MANIFEST
  : ((typeof require === "function") ? require("./fspk_manifest.js") : null);
var Z = (typeof window !== "undefined" && window.FSPK_ZIP) ? window.FSPK_ZIP
  : ((typeof require === "function") ? require("./fspk_zip.js") : null);
var SEAL = (typeof window !== "undefined" && window.FSPK_SEAL) ? window.FSPK_SEAL
  : ((typeof require === "function") ? require("./fspk_seal.js") : null);
if(!M || !Z) throw new Error("fspk_export.js 需先加载 fspk_manifest.js / fspk_zip.js");
if(!SEAL) throw new Error("fspk_export.js 需先加载 fspk_seal.js");

var LIMITS = M.LIMITS;

/* ── 剥离清单 ──────────────────────────────────────────────────────────────
 * 私有记忆类键名（命中即剥，递归全深度生效；大小写敏感，均为仓库真实字段名或同义扩展）：
 *   memory            soul.memory 总入口（short_term/long_term 都在里面）
 *   short_term        soul.memory.short_term = {context, recent}（近期对话/场景上下文）
 *   long_term         soul.memory.long_term = {facts, emotional, by_perspective}（长期记忆/情感账）
 *   trajectory        soul.trajectory[]（玩家与角色的行动日志，append-only）
 *   episodic          情节记忆（二期可能引入的同义字段）
 *   episodic_memory / semantic_memory / private_memory / soul_memory / chat_history / play_history
 *                   ——同类玩家侧记忆的防御性别名（宁可多剥，不可漏剥）
 * character_book 不在此列（世界书资料，属于可分享的剧本内容）。
 */
var PRIVATE_MEMORY_KEYS = Object.freeze([
  "memory", "short_term", "long_term", "trajectory", "episodic",
  "episodic_memory", "semantic_memory", "private_memory", "soul_memory",
  "chat_history", "play_history"
]);
/* 硬排除前缀（§3.1 明确排除：原著全文 / 事件历 / 一致性中间产物） */
var EXCLUDED_PREFIXES = Object.freeze(["original_", "event_calendar_", "consistency_"]);

/* run.json 白名单（顺序即输出顺序）。plot 来自 CHAR_PLOTS（每角色原著脉络），随 run 一起走。 */
var RUN_KEYS = Object.freeze([
  "run_id", "novel", "characters", "scope", "n_chunks", "profiles", "outline_md",
  "sections", "relations", "worldbook", "conflicts", "arcs", "foretell", "zhipi",
  "methodology", "openings", "corrections", "plot"
]);
var CARD_KEYS = Object.freeze([
  "name", "fields", "sections", "md", "description", "personality", "scenario",
  "first_mes", "mes_example", "tags", "avatar", "img", "extensions"
]);
var WC_KEYS = Object.freeze(["id", "name", "description", "tags", "worldBookEntries"]);
var WC_ENTRY_KEYS = Object.freeze([
  "uid", "comment", "content", "entryType", "key", "constant", "order", "position", "spoiler"
]);
var IMG_MIME = {png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", webp: "image/webp"};

function err(code, msg, detail){ var e = new Error(msg || code); e.code = code; if(detail) e.detail = detail; return e; }
function isObj(v){ return !!v && typeof v === "object" && !Array.isArray(v); }
function has(obj, k){ return Object.prototype.hasOwnProperty.call(obj, k); }

/* 递归深拷贝 + 三重清洗：排除前缀键、私有记忆键、函数/undefined。
 * 返回新对象，绝不改调用方数据。 */
function sanitizeDeep(v, seen){
  if(v === null || v === undefined) return v === undefined ? undefined : null;
  if(typeof v === "function" || typeof v === "symbol" || typeof v === "bigint") return undefined;
  if(typeof v !== "object") return v;
  if(v instanceof Uint8Array || v instanceof ArrayBuffer) return undefined;
  seen = seen || [];
  if(seen.indexOf(v) >= 0) return undefined;   /* 防循环引用 */
  seen.push(v);
  var out;
  if(Array.isArray(v)){
    out = [];
    for(var i = 0; i < v.length; i++){ var x = sanitizeDeep(v[i], seen); if(x !== undefined) out.push(x); }
  } else {
    out = {};
    Object.keys(v).forEach(function(k){
      var lk = k.toLowerCase();
      if(PRIVATE_MEMORY_KEYS.indexOf(lk) >= 0) return;              /* 私有记忆：整键丢弃 */
      for(var j = 0; j < EXCLUDED_PREFIXES.length; j++)
        if(lk.indexOf(EXCLUDED_PREFIXES[j]) === 0) return;          /* 原著/事件历/一致性：整键丢弃 */
      var y = sanitizeDeep(v[k], seen);
      if(y !== undefined) out[k] = y;
    });
  }
  seen.pop();
  return out;
}

function pick(obj, keys){
  var out = {};
  if(!isObj(obj)) return out;
  keys.forEach(function(k){ if(has(obj, k) && obj[k] !== undefined) out[k] = obj[k]; });
  return out;
}
function pickSanitized(obj, keys){ return sanitizeDeep(pick(obj, keys)); }

/* 世界书条目：白名单 + spoiler 归一（缺标注 → 2 级；未知 → 最严 3 级，§5.3/§6.1.3） */
function sanitizeWorldEntries(entries){
  if(!Array.isArray(entries)) return [];
  return entries.slice(0, LIMITS.WORLDBOOK_ENTRIES).map(function(e){
    if(!isObj(e)) return null;
    var o = pickSanitized(e, WC_ENTRY_KEYS);
    if(o.spoiler === undefined || o.spoiler === null) o.spoiler = M.SPOILER_DEFAULT_UNLABELED;
    else o.spoiler = M.normalizeSpoiler(o.spoiler);
    return o;
  }).filter(Boolean);
}
function sanitizeRunWorldbook(run){
  if(!run || !Array.isArray(run.worldbook)) return undefined;
  return sanitizeWorldEntries(run.worldbook);
}

/* ── 各 JSON 的组装（固定键序，便于后续阶段与管线对齐） ── */
function buildRunFile(run, plot){
  if(!isObj(run)) throw err("E_NO_RUN", "缺少 run 数据");
  var src = {};
  RUN_KEYS.forEach(function(k){ if(has(run, k)) src[k] = run[k]; });
  if(plot !== undefined) src.plot = plot;
  var out = sanitizeDeep(src);
  if(out.worldbook) out.worldbook = sanitizeWorldbookFrom(src.worldbook);
  return out;
}
function sanitizeWorldbookFrom(entries){ return sanitizeWorldEntries(entries); }

function buildForeshadowing(run){
  var fs = (isObj(run) && Array.isArray(run.foreshadowing)) ? run.foreshadowing : [];
  return sanitizeDeep(fs) || [];
}

function buildWorldcard(wc){
  if(!isObj(wc)) return null;
  var out = {};
  WC_KEYS.forEach(function(k){
    if(k === "worldBookEntries") out[k] = sanitizeWorldEntries(wc[k]);
    else if(has(wc, k)) out[k] = sanitizeDeep(wc[k]);
  });
  return out;
}

function buildCards(cards){
  if(!Array.isArray(cards)) return [];
  if(cards.length > LIMITS.CHARACTERS) throw err("E_TOO_MANY_CARDS", "角色卡超过 " + LIMITS.CHARACTERS + " 张");
  return cards.map(function(c){ return pickSanitized(c, CARD_KEYS); });
}

/* ── id / 文件名 ── */
function slug(s, fallback){
  var x = String(s == null ? "" : s).toLowerCase()
    .replace(/[^a-z0-9._-]+/g, "-").replace(/^[-.]+|[-.]+$/g, "");
  return x || fallback;
}
function makeId(authorName, runId){
  var runSlug = slug(runId, "run").slice(0, 40);
  var a = slug(authorName, "");
  var id = a ? (a.slice(0, 20) + "." + runSlug) : ("local." + runSlug);
  if(!M.isValidId(id)) id = ("local." + (runSlug || "run"));
  return id;
}

/* ── 图片收集（浏览器默认；Node/测试注入） ── */
function defaultCollectImages(run){
  var novel = run && run.novel;
  var out = [];
  if(!novel || typeof window === "undefined") return out;
  try{ if(window.BOOKCOVER && window.BOOKCOVER[novel]) out.push({kind: "cover", src: window.BOOKCOVER[novel]}); }catch(e){ /* 无封面 */ }
  if(!Array.isArray(run.characters)) return out;
  run.characters.forEach(function(name){
    var key = novel + "|" + name;
    try{ if(window.CHARIMG && window.CHARIMG[key]) out.push({kind: "char", name: name, src: window.CHARIMG[key]}); }catch(e){ /* 无立绘 */ }
    try{ if(window.CHARAVATAR && window.CHARAVATAR[key]) out.push({kind: "avatar", name: name, src: window.CHARAVATAR[key]}); }catch(e){ /* 无头像 */ }
  });
  return out;
}

function sniffImage(bytes){
  if(!bytes || bytes.length < 3) return null;
  var b = bytes;
  if(b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4E && b[3] === 0x47) return "png";
  if(b[0] === 0xFF && b[1] === 0xD8 && b[2] === 0xFF) return "jpg";
  if(b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46 &&
     b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50) return "webp";
  return null;   /* SVG / GIF / 其它一律不收（§6.2.1） */
}

/* 浏览器 canvas 重编码：长边 maxSide，webp q=0.8。不可用返回 null。 */
function canvasReencode(bytes, ext, maxSide, q){
  if(typeof document === "undefined" || typeof Blob === "undefined" || typeof createImageBitmap !== "function") return Promise.resolve(null);
  if(!IMG_MIME[ext]) return Promise.resolve(null);
  var blob = new Blob([bytes], {type: IMG_MIME[ext]});
  return createImageBitmap(blob).then(function(bmp){
    var scale = Math.min(1, maxSide / Math.max(bmp.width || 1, bmp.height || 1));
    var c = document.createElement("canvas");
    c.width = Math.max(1, Math.round((bmp.width || 1) * scale));
    c.height = Math.max(1, Math.round((bmp.height || 1) * scale));
    c.getContext("2d").drawImage(bmp, 0, 0, c.width, c.height);
    if(c.toBlob){
      return new Promise(function(res){
        c.toBlob(function(blob2){
          if(!blob2 || typeof blob2.arrayBuffer !== "function") return res(null);
          blob2.arrayBuffer().then(function(ab){ res(new Uint8Array(ab)); }, function(){ res(null); });
        }, "image/webp", q);
      });
    }
    return null;
  }).catch(function(){ return null; });
}

function defaultLoadImage(src, kind){
  if(typeof fetch !== "function") return Promise.reject(err("E_NO_FETCH", "当前环境不能取图"));
  return fetch(src).then(function(r){
    if(!r.ok) throw err("E_IMG_HTTP", "取图失败 " + r.status + "：" + src);
    return r.arrayBuffer();
  }).then(function(ab){
    var bytes = new Uint8Array(ab);
    var ext = sniffImage(bytes);
    if(!ext) throw err("E_IMG_TYPE", "不是 png/jpg/webp（SVG 拒收）：" + src);
    var maxSide = kind === "avatar" ? 256 : 1024;
    return canvasReencode(bytes, ext, maxSide, 0.8).then(function(re){
      if(re && re.length) return {bytes: re, ext: "webp"};
      /* 重编码不可用：原图兜底（只收 png/jpg/webp） */
      return {bytes: bytes, ext: ext === "jpg" ? "jpg" : ext};
    });
  });
}

function bytesToBase64(bytes){
  if(typeof Buffer !== "undefined") return Buffer.from(bytes).toString("base64");
  var s = "", CH = 0x8000;
  for(var i = 0; i < bytes.length; i += CH)
    s += String.fromCharCode.apply(null, bytes.subarray(i, i + CH));
  return btoa(s);
}

/* ── 主组装 ──
 * input: {runId, run, cards, worldcard, plot, images?}
 *   images 为候选数组 [{kind:"char"|"avatar"|"cover", name?, src?, bytes?, path?}]；
 *   给了 bytes 直接用（测试路径），否则 opts.loadImage(src, kind) 取图。
 * opts: {authorName, version, rating, spoilerPolicy, now, loadImage, collectImages, maxImageBytes} */
async function buildPack(input, opts){
  input = input || {}; opts = opts || {};
  var run = input.run;
  if(!isObj(run)) throw err("E_NO_RUN", "缺少 run 数据（先 ensureRun 再导出）");
  var runId = input.runId || run.run_id;
  if(!runId) throw err("E_NO_RUN_ID", "缺少 run_id");
  var characters = Array.isArray(run.characters) ? run.characters : [];
  if(characters.length > LIMITS.CHARACTERS) throw err("E_TOO_MANY_CHARACTERS", "角色数超过 " + LIMITS.CHARACTERS);

  var json = {};
  json["data/run.json"] = buildRunFile(run, input.plot);
  json["data/foreshadowing.json"] = buildForeshadowing(run);
  var wc = buildWorldcard(input.worldcard);
  /* M9：导演分幕/节点是封存切分依据。WC_KEYS 白名单不含 directorDefinitions（M2 契约），
   * 只在显式封存导出时单独带上，由 splitForSeal 切成「第 1 幕明文 + 后续幕密文」。 */
  if(opts.seal && input.worldcard && Array.isArray(input.worldcard.directorDefinitions)){
    if(!wc) wc = { id: input.worldcard.id || "", name: input.worldcard.name || "", worldBookEntries: [] };
    wc.directorDefinitions = sanitizeDeep(input.worldcard.directorDefinitions);
  }
  if(wc) json["data/worldcard.json"] = wc;
  json["data/cards.json"] = buildCards(input.cards);

  /* M9：分幕封存（opts.seal=true 时）。拆分只改包内副本，不动调用方数据。
   * 数据没有导演分幕（stages<2）时 applied=false，退回明文并按 opts.spoilerPolicy 标注。 */
  var sealSplit = null;
  if(opts.seal){
    sealSplit = SEAL.splitForSeal({
      run: json["data/run.json"],
      cards: json["data/cards.json"],
      worldcard: json["data/worldcard.json"] || null,
      foreshadowing: json["data/foreshadowing.json"]
    });
    if(sealSplit.applied){
      json["data/run.json"] = sealSplit.run;
      json["data/cards.json"] = sealSplit.cards;
      if(sealSplit.worldcard) json["data/worldcard.json"] = sealSplit.worldcard;
      if(Array.isArray(sealSplit.foreshadowing)) json["data/foreshadowing.json"] = sealSplit.foreshadowing;
    } else sealSplit = null;
  }

  var entries = [], skipped = [], seenPaths = {};
  function addFile(path, bytes){
    if(seenPaths[path]) throw err("E_DUP_PATH", "包内路径重复：" + path);
    seenPaths[path] = 1;
    entries.push({path: path, data: bytes});
  }
  Object.keys(json).forEach(function(p){
    var bytes = new TextEncoder().encode(JSON.stringify(json[p]));
    if(bytes.length > LIMITS.JSON_BYTES) throw err("E_JSON_TOO_LARGE", "单个 JSON 超过 8MB：" + p);
    addFile(p, bytes);
  });

  var candidates = Array.isArray(input.images) ? input.images
    : (opts.collectImages ? opts.collectImages(run) : defaultCollectImages(run));
  var loadImage = opts.loadImage || defaultLoadImage;
  var maxImg = opts.maxImageBytes || LIMITS.FILE_BYTES;
  for(var i = 0; i < candidates.length; i++){
    var c = candidates[i] || {};
    var bytes = c.bytes;
    var ext = c.ext;
    if(!bytes){
      try{
        var got = await loadImage(c.src, c.kind);
        if(!got) throw err("E_IMG_LOAD", "取图无结果");
        if(got instanceof Uint8Array){ bytes = got; } else { bytes = got.bytes; ext = got.ext; }
      }catch(e){
        skipped.push({src: c.src || "", reason: (e && (e.code || e.message)) || "load_failed"});
        continue;
      }
    }
    if(!bytes || !bytes.length){ skipped.push({src: c.src || "", reason: "empty"}); continue; }
    if(bytes.length > maxImg){ skipped.push({src: c.src || "", reason: "too_large"}); continue; }
    var actualExt = sniffImage(bytes);
    if(!actualExt || (ext && (ext === "jpeg" ? "jpg" : ext) !== actualExt)){
      skipped.push({src: c.src || "", reason: "bad_type"});
      continue;
    }
    ext = actualExt;
    if(bytes.length > maxImg){ skipped.push({src: c.src || "", reason: "too_large"}); continue; }
    var path = c.path;
    if(!path){
      if(c.kind === "cover") path = "cover." + ext;
      else path = (c.kind === "avatar" ? "img/avatar/" : "img/char/") + String(c.name || ("img" + i)) + "." + ext;
    }
    try{ addFile(path, bytes); }catch(e){ skipped.push({src: c.src || "", reason: "dup_path"}); }
  }

  if(entries.length + 1 > LIMITS.ENTRIES) throw err("E_TOO_MANY", "条目数超过 " + LIMITS.ENTRIES);
  function hashEntries(){
    return entries.reduce(function(p, e){
      return p.then(function(arr){
        return M.sha256Hex(e.data).then(function(h){ arr.push({path: e.path, size: e.data.length, sha256: h}); return arr; });
      });
    }, Promise.resolve([]));
  }
  var files = await hashEntries();

  var manifestTitle = (run.novel || runId) + "剧本包";
  var manifestSummary = opts.summary !== undefined ? opts.summary
    : ("由浮生导出的《" + (run.novel || runId) + "》剧本包：" +
       characters.length + " 位角色" + (wc ? " + 世界卡" : "") + "。");
  var sealInfo = null;
  if(sealSplit){
    /* 导出前自检：明文字段命中后续幕的标题/节点标题就阻断，并列出位置 */
    var hits = SEAL.scanPlaintext({
      manifest: { title: manifestTitle, novel: String(run.novel || ""), summary: manifestSummary,
                  author: { name: opts.authorName || "匿名读者" } },
      run: json["data/run.json"],
      cards: json["data/cards.json"],
      worldcard: json["data/worldcard.json"] || null
    }, sealSplit.terms);
    if(hits.length){
      throw err("E_SPOILER", "明文里出现后续剧情词，已阻断导出（" +
        hits.slice(0, 3).map(function(h){ return h.path + " → 「" + h.term + "」"; }).join("；") +
        (hits.length > 3 ? " 等 " + hits.length + " 处" : "") + "）", hits);
    }
    var sealBase = await M.packSha256(files);   /* 只对明文文件求哈希，避免与密文成环 */
    var sealedMeta = [];
    for(var si = 0; si < sealSplit.sealed.length; si++){
      var act = sealSplit.sealed[si];
      var plainBytes = new TextEncoder().encode(JSON.stringify(act));
      var plainSha = await M.sha256Hex(plainBytes);
      var cipher = await SEAL.encryptAct(sealBase, act.act, plainBytes);
      var sp = "sealed/act_" + act.act + ".bin";
      addFile(sp, cipher);
      sealedMeta.push({ act: act.act, path: sp, sha256: plainSha });
    }
    if(entries.length + 1 > LIMITS.ENTRIES) throw err("E_TOO_MANY", "条目数超过 " + LIMITS.ENTRIES + "（含封存幕）");
    files = await hashEntries();
    sealInfo = { applied: true, sealBase: sealBase, sealed: sealedMeta, actCount: sealSplit.actCount,
                 terms: sealSplit.terms };
  }
  var manifest = {
    format: M.FSPK_MAGIC,
    format_version: M.FSPK_WRITE,
    min_app_vcode: opts.minAppVcode !== undefined ? opts.minAppVcode : 0,
    id: opts.id || makeId(opts.authorName, runId),
    version: opts.version || "1.0.0",
    title: manifestTitle,
    novel: String(run.novel || ""),
    author: {name: opts.authorName || "匿名读者"},
    summary: manifestSummary,
    n_characters: characters.length,
    characters: characters.slice(0, LIMITS.CHARACTERS),
    rating: M.normalizeRating(opts.rating || "mature"),
    spoiler_policy: sealInfo ? "sealed" : M.normalizeSpoilerPolicy(opts.spoilerPolicy || "open"),
    created_at: opts.now || new Date().toISOString(),
    files: files
  };
  if(sealInfo){
    manifest.sealed = sealInfo.sealed;
    manifest.seal_base_sha256 = sealInfo.sealBase;
  }
  manifest.pack_sha256 = await M.packSha256(files);
  var vr = M.validateManifest(manifest);
  if(!vr.ok) throw err("E_MANIFEST", "导出的 manifest 不合法：" + JSON.stringify(vr.errors));
  var manifestBytes = new TextEncoder().encode(JSON.stringify(manifest));
  var zipEntries = [{path: M.MANIFEST_PATH, data: manifestBytes, store: true}].concat(entries);
  var zipBytes = await Z.writeZip(zipEntries);
  return {manifest: manifest, entries: entries, skipped: skipped, bytes: zipBytes,
          fileName: M.packFileName(manifest.id), seal: sealInfo};
}

/* ── 运行时数据源（浏览器） ── */
async function loadRunContext(runId){
  if(typeof runId !== "string" || !runId) throw err("E_NO_RUN_ID", "缺少 run_id");
  if(typeof RP_LAZY !== "undefined"){
    try{ await RP_LAZY.ensureRun(runId); }catch(e){ /* 下面按缺数据报错 */ }
    try{ if(RP_LAZY.ensureRunFs) await RP_LAZY.ensureRunFs(runId, "foreshadowing"); }catch(e){ /* 无伏笔数据 */ }
  }
  var runs = (typeof window !== "undefined" && window.__DATA__ && window.__DATA__.runs) || {};
  var run = runs[runId];
  if(!run) throw err("E_NO_RUN", "该书的 run 数据不可用：" + runId);
  var cards = ((typeof window !== "undefined" && window.__DATA__ && window.__DATA__.rp_cards) || {})[runId] || [];
  var plot = (typeof window !== "undefined" && window.CHAR_PLOTS && window.CHAR_PLOTS[runId]) || {};
  var wc = null;
  try{ wc = (typeof getWorldcard === "function") ? getWorldcard(runId) : null; }catch(e){ wc = null; }
  if(!wc){
    try{ if(typeof loadWorldcard === "function") wc = await loadWorldcard(runId); }catch(e){ wc = null; }
  }
  if(!wc && typeof window !== "undefined") wc = window["__WORLDCARD_" + runId] || null;
  return {runId: runId, run: run, cards: cards, worldcard: wc, plot: plot};
}

/* ── 出口 ── */
function findShareBridge(){
  if(typeof window === "undefined") return null;
  var cands = [window, window.FushengBridge, window.NativeBridge, window.Android, window.FS_BRIDGE];
  for(var i = 0; i < cands.length; i++){
    var c = cands[i];
    if(c && typeof c.sharePackFile === "function") return c;
  }
  return null;
}
function browserDownload(fileName, bytes, doc){
  doc = doc || (typeof document !== "undefined" ? document : null);
  if(!doc || typeof Blob === "undefined" || typeof URL === "undefined") return false;
  var blob = new Blob([bytes], {type: "application/zip"});
  var url = URL.createObjectURL(blob);
  var a = doc.createElement("a");
  a.href = url; a.download = fileName; a.rel = "noopener";
  (doc.body || doc.documentElement).appendChild(a);
  a.click();
  setTimeout(function(){
    try{ a.remove(); }catch(e){ /* ignore */ }
    try{ URL.revokeObjectURL(url); }catch(e){ /* ignore */ }
  }, 4000);
  return true;
}
/* 桥约定（M3 实现）：sharePackFile(fileName: string, base64: string) → void | Promise
 * 分块入口见 fspk_share.js：fspkPackBegin/fspkPackWrite/fspkPackEnd/fspkPackShare（大包必须走它）。
 * 返回 {via:"bridge"|"download"|"none"}；桥调用抛错时退回下载兜底。 */
function shareModule(){
  if(typeof window !== "undefined" && window.FSPK_SHARE) return window.FSPK_SHARE;
  if(typeof require === "function"){
    try{ return require("./fspk_share.js"); }catch(e){ return null; }
  }
  return null;
}
function deliverPack(result, opts){
  opts = opts || {};
  var bridge = opts.bridge || findShareBridge();
  if(!bridge) return Promise.resolve({via: browserDownload(result.fileName, result.bytes, opts.document) ? "download" : "none"});
  var S = shareModule();
  var p;
  try{
    if(S && typeof S.deliver === "function"){
      p = Promise.resolve(S.deliver(bridge, result.fileName, result.bytes, opts));
    } else {
      p = Promise.resolve(bridge.sharePackFile(result.fileName, bytesToBase64(result.bytes)))
        .then(function(){ return {via: "bridge"}; });
    }
  }catch(e){ p = Promise.reject(e); }
  return p.then(function(r){
    return {via: (r && r.via) || "bridge", chunks: r && r.chunks};
  }, function(e){
    if(opts.onBridgeError){ try{ opts.onBridgeError(e); }catch(ignore){} }
    return {via: browserDownload(result.fileName, result.bytes, opts.document) ? "download" : "none", bridgeError: String(e && e.message || e)};
  });
}

/* 书库「分享」按钮的端到端流程 */
async function exportRun(runId, opts){
  opts = opts || {};
  /* MVP 拍板带 M9：书库「分享」默认分幕封存；显式 opts.seal=false 才发明文包 */
  if(opts.seal === undefined) opts.seal = true;
  var ctx = await loadRunContext(runId);
  var pack = await buildPack(ctx, opts);
  var out = await deliverPack(pack, opts);
  return {manifest: pack.manifest, fileName: pack.fileName, bytes: pack.bytes,
          skipped: pack.skipped, via: out.via, bridgeError: out.bridgeError, seal: pack.seal};
}

/* 分享按钮：data-fspk-share=<run_id>，捕获阶段委托（避免父卡片 onclick=openRun 抢走点击）。
 * 转义：run_id 由数据层给出，进 DOM 时走 escH；这里只读 data-* 不拼 onclick。 */
function installShareDelegation(doc){
  doc = doc || (typeof document !== "undefined" ? document : null);
  if(!doc || doc.__fspkShareBound) return false;
  doc.__fspkShareBound = true;
  doc.addEventListener("click", function(e){
    var el = e.target;
    while(el && el !== doc){
      if(el.getAttribute && el.getAttribute("data-fspk-share") !== null){
        e.preventDefault();
        e.stopPropagation();
        if(el.getAttribute("data-fspk-busy") === "1") return;
        var runId = el.getAttribute("data-fspk-share");
        el.setAttribute("data-fspk-busy", "1");
        var label = el.textContent;
        el.textContent = "导出中…";
        exportRun(runId, {}).then(function(r){
          el.removeAttribute("data-fspk-busy");
          el.textContent = label;
          var msg = "已导出 " + r.fileName + (r.via === "bridge" ? "" : "（已下载）");
          if(typeof toast === "function") toast(msg);
          else if(typeof console !== "undefined") console.log("[fspk] " + msg);
        }).catch(function(err2){
          el.removeAttribute("data-fspk-busy");
          el.textContent = label;
          var m2 = "导出失败：" + (err2 && err2.message || err2);
          if(typeof toast === "function") toast(m2);
          else if(typeof console !== "undefined") console.warn("[fspk] " + m2);
        });
        return;
      }
      el = el.parentNode;
    }
  }, true);
  return true;
}

var API = {
  PRIVATE_MEMORY_KEYS: PRIVATE_MEMORY_KEYS, EXCLUDED_PREFIXES: EXCLUDED_PREFIXES,
  RUN_KEYS: RUN_KEYS, CARD_KEYS: CARD_KEYS, WC_KEYS: WC_KEYS, WC_ENTRY_KEYS: WC_ENTRY_KEYS,
  sanitizeDeep: sanitizeDeep, sanitizeWorldEntries: sanitizeWorldEntries,
  buildRunFile: buildRunFile, buildForeshadowing: buildForeshadowing,
  buildWorldcard: buildWorldcard, buildCards: buildCards,
  makeId: makeId, sniffImage: sniffImage,
  buildPack: buildPack, loadRunContext: loadRunContext,
  deliverPack: deliverPack, exportRun: exportRun,
  installShareDelegation: installShareDelegation, findShareBridge: findShareBridge,
  bytesToBase64: bytesToBase64
};
if(typeof window !== "undefined") window.FSPK_EXPORT = API;
if(typeof module !== "undefined" && module.exports) module.exports = API;
/* 书库「分享」按钮的委托在这里自动接线（index.html 里本文件在 app.js 之后加载，document 已可用）。 */
if(typeof document !== "undefined"){ try{ installShareDelegation(document); }catch(e){ /* 骨架期不阻断页面 */ } }
})();
