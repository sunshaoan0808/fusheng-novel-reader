/* fspk_import.js — 剧本包导入解析（只读进内存，剧本包传播 MVP · M4）
 * 依据：opus-scriptpack-share-20261213.md §4.2 导入流水线 / §6.1 兼容 / §6.2 不可信内容 / §6.2.3 限额
 * 双环境：浏览器挂 window.FSPK_IMPORT；Node 下 module.exports（测试直接 require）。
 *
 * 铁律：
 *   1) 全程不落盘：本模块不碰 localStorage / NDFILE / Android 桥 / 文件系统，只吃 bytes、
 *      只吐 {manifest, files, warnings, data}。落盘是 M7（staging→rename）的事。
 *   2) 不看后缀只嗅魔数：zip 容器必须是 PK\x03\x04；PNG 载体（二期 P3）另作入口。
 *   3) 先限额后解压：中央目录预检（条目/单文件/声明总量/整包）由 fspk_zip 在解压前完成；
 *      解压过程实时累计字节，超声明即中止（注入的 inflate 也要二次核对）。
 *   4) 逐文件 sha256 + pack_sha256：清单外文件拒收、清单内缺失拒收、哈希不符拒收。
 *   5) schema 清洗：所有字符串去控制字符；显示字段限长；枚举按最严兜底（M1 的 normalize）。
 *   6) 图片只认 png/jpeg/webp 魔数，扩展名与魔数双查；SVG 一律拒。
 *   7) 提示词注入只降危害不阻断：关键词/外链/超长字段只记 warnings，不拦导入。
 */
(function(){
"use strict";

var M = (typeof window !== "undefined" && window.FSPK_MANIFEST) ? window.FSPK_MANIFEST
  : ((typeof require === "function") ? require("./fspk_manifest.js") : null);
var Z = (typeof window !== "undefined" && window.FSPK_ZIP) ? window.FSPK_ZIP
  : ((typeof require === "function") ? require("./fspk_zip.js") : null);
var SEAL = (typeof window !== "undefined" && window.FSPK_SEAL) ? window.FSPK_SEAL
  : ((typeof require === "function") ? require("./fspk_seal.js") : null);
if(!M || !Z) throw new Error("fspk_import.js 需先加载 fspk_manifest.js / fspk_zip.js");

var LIMITS = M.LIMITS;
var ZIP_MAGIC = [0x50, 0x4B, 0x03, 0x04];   /* PK\x03\x04 */

/* 已知 JSON 文件（其余清单内文件按 §6.1.3 忽略但保留在 files Map 里） */
var KNOWN_JSON = Object.freeze({
  "data/run.json": "run",
  "data/cards.json": "cards",
  "data/worldcard.json": "worldcard",
  "data/foreshadowing.json": "foreshadowing"
});
var IMG_EXT_RE = /\.(png|jpe?g|webp)$/i;
var SVG_EXT_RE = /\.svg$/i;
var URL_RE = /https?:\/\//gi;
var INSTRUCTION_RES = [
  /\bignore\s+(?:all\s+)?(?:the\s+)?(?:previous|above|prior)\b/gi,
  /\bsystem\s+(?:prompt|message|instruction)/gi,
  /\b(?:api[\s_-]?key|access[\s_-]?token|secret[\s_-]?key)\b/gi,
  /\byou\s+are\s+now\b/gi,
  /忽略(?:上述|以上|之前|先前)/g,
  /系统(?:提示词|提示|指令|消息)/g,
  /(?:输出|泄露|告诉我)[^。\n]{0,10}(?:密钥|口令|api[\s_-]?key)/gi
];
/* 只去控制字符；保留 \t \n \r（正文/大纲是多行的） */
var CTL_RE = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g;
var PROTO_KEYS = Object.freeze({ "__proto__": 1, "constructor": 1, "prototype": 1 });
var LONG_FIELD_CHARS = 20000;   /* §6.3：单字段超 2 万字提示可能夹带原著 */

function FspkImportError(code, msg, detail){
  var e = new Error(msg || code);
  e.name = "FspkImportError";
  e.code = code;
  if(detail) e.detail = detail;
  return e;
}
function isObj(v){ return !!v && typeof v === "object" && !Array.isArray(v); }
function cut(s, max){ var a = Array.from(String(s)); return a.length > max ? a.slice(0, max).join("") : String(s); }
function ctlFree(s){ return String(s).replace(CTL_RE, ""); }

function decodeUtf8(bytes, what){
  if(typeof TextDecoder === "undefined") throw FspkImportError("E_NO_TEXTDECODER", "当前环境缺少 TextDecoder");
  try{ return new TextDecoder("utf-8", {fatal: true}).decode(bytes); }
  catch(e){ throw FspkImportError("E_BAD_UTF8", what + " 不是合法 UTF-8"); }
}
function parseJson(bytes, what){
  if(bytes.length > LIMITS.JSON_BYTES)
    throw FspkImportError("E_JSON_TOO_LARGE", what + " 超过单个 JSON 8MB 上限");
  var text = decodeUtf8(bytes, what);
  try{ return JSON.parse(text); }
  catch(e){ throw FspkImportError("E_BAD_JSON", what + " 不是合法 JSON：" + (e && e.message)); }
}

/* 图片魔数：返回 "png"|"jpg"|"webp"|"svg"|null */
function sniffImage(b){
  if(!b || b.length < 4) return null;
  if(b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4E && b[3] === 0x47) return "png";
  if(b[0] === 0xFF && b[1] === 0xD8 && b[2] === 0xFF) return "jpg";
  if(b.length >= 12 && b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46 &&
     b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50) return "webp";
  /* SVG：可能是纯 <svg、带 XML 声明或 BOM，看前 512 字节文本 */
  var head = "";
  for(var i = 0; i < Math.min(b.length, 512); i++) head += String.fromCharCode(b[i]);
  head = head.replace(/^\uFEFF/, "").trim().toLowerCase();
  if(head.indexOf("<svg") === 0 || head.indexOf("<?xml") === 0 || head.indexOf("<!doctype svg") === 0
     || head.indexOf("<svg") > 0) return "svg";
  return null;
}
function looksLikeZip(b){
  return b.length >= 4 && b[0] === ZIP_MAGIC[0] && b[1] === ZIP_MAGIC[1] && b[2] === ZIP_MAGIC[2] && b[3] === ZIP_MAGIC[3];
}

/* ── 深度清洗（去控制字符 / 丢弃原型污染键 / 扫描风险信号） ──
 * ctx: {warn(), urls, instr, longFields} */
function deepClean(v, ctx, depth){
  if(depth > 40) throw FspkImportError("E_TOO_DEEP", "JSON 嵌套过深（>40 层）");
  if(typeof v === "string"){
    var s = ctlFree(v);
    scanString(s, ctx);
    return s;
  }
  if(typeof v === "number" || typeof v === "boolean" || v === null) return v;
  if(Array.isArray(v)){
    if(v.length > 50000) throw FspkImportError("E_ARRAY_TOO_LONG", "数组元素超过 5 万");
    var arr = new Array(v.length);
    for(var i = 0; i < v.length; i++) arr[i] = deepClean(v[i], ctx, depth + 1);
    return arr;
  }
  if(isObj(v)){
    var out = {};
    Object.keys(v).forEach(function(k){
      if(k === "__proto__" || Object.prototype.hasOwnProperty.call(PROTO_KEYS, k)){ ctx.warn("proto_key", "丢弃可疑键：" + k); return; }
      var ck = ctlFree(k);
      out[ck] = deepClean(v[k], ctx, depth + 1);
    });
    return out;
  }
  return undefined;   /* 函数/undefined 等 JSON 不会出现的类型一律丢弃 */
}
function scanString(s, ctx){
  if(ctx === null) return;
  var m;
  if(URL_RE.test(s)){ URL_RE.lastIndex = 0; while((m = URL_RE.exec(s)) !== null){ ctx.urls++; if(ctx.urls > 5000) break; } }
  for(var i = 0; i < INSTRUCTION_RES.length; i++){
    var re = INSTRUCTION_RES[i];
    re.lastIndex = 0;
    while((m = re.exec(s)) !== null){ ctx.instr++; if(ctx.instr > 5000) break; }
  }
  if(Array.from(s).length > LONG_FIELD_CHARS) ctx.longFields++;
}

/* manifest 清洗：控制字符全去、显示字段限长、枚举按最严兜底（validate 再兜一层） */
function cleanManifest(raw, ctx){
  if(!isObj(raw)) throw FspkImportError("E_MANIFEST", "manifest 不是对象");
  var m = deepClean(raw, ctx, 0);
  if(!isObj(m)) throw FspkImportError("E_MANIFEST", "manifest 结构异常");
  if(typeof m.title === "string") m.title = cut(m.title, LIMITS.TITLE_CHARS);
  if(typeof m.novel === "string") m.novel = cut(m.novel, LIMITS.NOVEL_CHARS);
  if(typeof m.summary === "string") m.summary = cut(m.summary, LIMITS.SUMMARY_CHARS);
  if(isObj(m.author)){
    if(typeof m.author.name === "string") m.author.name = cut(m.author.name, LIMITS.AUTHOR_NAME_CHARS);
    if(typeof m.author.contact === "string") m.author.contact = cut(m.author.contact, LIMITS.AUTHOR_CONTACT_CHARS);
    if(typeof m.author.pubkey === "string") m.author.pubkey = cut(m.author.pubkey, LIMITS.AUTHOR_PUBKEY_CHARS);
  }
  if(Array.isArray(m.characters)){
    m.characters = m.characters.map(function(c){
      return typeof c === "string" ? cut(c, LIMITS.CHAR_NAME_CHARS) : c;
    });
  }
  /* 未知枚举先留痕（validate 看到的是已归一值，不会重复告警） */
  if(m.rating !== undefined && m.rating !== null && M.RATINGS.indexOf(m.rating) < 0)
    ctx.warn("unknown_enum", "未知分级 " + JSON.stringify(m.rating) + "，按最严 mature 处理");
  if(m.spoiler_policy !== undefined && m.spoiler_policy !== null && M.SPOILER_POLICIES.indexOf(m.spoiler_policy) < 0)
    ctx.warn("unknown_enum", "未知防剧透策略 " + JSON.stringify(m.spoiler_policy) + "，按最严 sealed 处理");
  m.rating = M.normalizeRating(m.rating);
  m.spoiler_policy = M.normalizeSpoilerPolicy(m.spoiler_policy);
  return m;
}

/* 清单 vs 实际条目一一对应 */
function checkManifestFiles(m, entries, warn){
  var actual = {};
  entries.forEach(function(e){
    if(e.name === M.MANIFEST_PATH) return;
    actual[e.name] = e;
  });
  var declared = {};
  m.files.forEach(function(f){
    declared[f.path] = f;
    if(!actual[f.path]) throw FspkImportError("E_MISSING_FILE", "清单内文件在包中缺失：" + f.path);
  });
  Object.keys(actual).forEach(function(p){
    if(!declared[p]) throw FspkImportError("E_UNDECLARED_FILE", "包内文件未列入清单（拒收）：" + p);
    if(actual[p].usize !== declared[p].size)
      warn("size_declared_mismatch", "清单 size 与 zip 声明不一致：" + p + "（" + declared[p].size + " vs " + actual[p].usize + "）");
  });
  return { declared: declared, actual: actual };
}

/* 图片条目校验：扩展名与魔数双查，SVG（即使改名）拒收 */
function checkImageEntry(pathName, bytes){
  if(SVG_EXT_RE.test(pathName)) throw FspkImportError("E_BAD_IMAGE", "拒收 SVG 图片：" + pathName);
  if(!IMG_EXT_RE.test(pathName)) throw FspkImportError("E_BAD_IMAGE", "图片只收 png/jpeg/webp：" + pathName);
  var kind = sniffImage(bytes);
  if(kind === "svg") throw FspkImportError("E_BAD_IMAGE", "图片内容实为 SVG（魔数查获）：" + pathName);
  if(!kind) throw FspkImportError("E_BAD_IMAGE", "图片魔数不是 png/jpeg/webp：" + pathName);
  var ext = (pathName.match(/\.([A-Za-z0-9]+)$/) || [])[1].toLowerCase();
  if(ext === "jpeg") ext = "jpg";
  if(ext !== kind) throw FspkImportError("E_BAD_IMAGE", "图片扩展名与魔数不符：" + pathName + "（" + ext + " vs " + kind + "）");
}
function isImagePath(p){
  return /^img\//i.test(p) || /^cover\.(png|jpe?g|webp|svg)$/i.test(p) || SVG_EXT_RE.test(p);
}

/* 导入转换报告：把成功、跳过和降级都变成可读数据，供预览卡和落盘入口共用。 */
function buildImportReport(result){
  result = result || {};
  var data = result.data || {}, warnings = Array.isArray(result.warnings) ? result.warnings : [];
  var report = {success: [], skipped: [], degraded: []};
  if(isObj(data.run)) report.success.push({kind: "run", count: 1, reason: "run.json 已读取"});
  else report.skipped.push({kind: "run", reason: "缺少或未读取 data/run.json"});
  if(Array.isArray(data.cards)) report.success.push({kind: "card", count: data.cards.length, reason: "角色卡已转换"});
  else report.skipped.push({kind: "card", reason: "缺少或未读取 data/cards.json"});
  var wb = data.worldcard && Array.isArray(data.worldcard.worldBookEntries) ? data.worldcard.worldBookEntries.length : 0;
  if(!wb && data.run && Array.isArray(data.run.worldbook)) wb = data.run.worldbook.length;
  if(wb) report.success.push({kind: "worldbook", count: wb, reason: "世界书条目已转换"});
  else if(data.worldcard || (data.run && data.run.worldbook)) report.skipped.push({kind: "worldbook", reason: "世界卡没有可转换条目"});
  warnings.forEach(function(w){
    if(!w || !w.code) return;
    var detail = String(w.detail || w.code);
    if(w.code === "missing_json") report.skipped.push({kind: "file", reason: detail});
    else if(w.code === "external_urls" || w.code === "instruction_text" || w.code === "long_field" || w.code === "unknown_enum" || w.code === "sealed_ignored")
      report.degraded.push({kind: "content", reason: detail});
  });
  return report;
}

/* ── 主入口 ──
 * parsePack(bytes, opts?) → {manifest, files:Map<string,Uint8Array>, warnings[], data, stats, importReport}
 * opts: {app_vcode, inflateRaw, maxWorldbookEntries}（inflateRaw 仅测试/兼容注入） */
async function parsePack(bytes, opts){
  opts = opts || {};
  var warnings = [];
  var ctx = { warn: function(code, detail){ warnings.push({code: code, detail: detail}); },
              urls: 0, instr: 0, longFields: 0 };
  var b;
  try{ b = (bytes instanceof Uint8Array) ? bytes : new Uint8Array(bytes); }
  catch(e){ throw FspkImportError("E_BAD_INPUT", "导入内容不是字节数组"); }

  /* 1. 魔数嗅探（不看后缀） */
  if(!b.length) throw FspkImportError("E_EMPTY", "导入内容为空");
  if(!looksLikeZip(b)){
    if(b[0] === 0x89 && b[1] === 0x50) throw FspkImportError("E_PNG_UNSUPPORTED", "暂不支持 PNG 载体剧本包（二期 P3）");
    throw FspkImportError("E_NOT_FSPK", "不是浮生剧本包（缺 zip 魔数 PK\\x03\\x04）");
  }
  if(b.length > LIMITS.PACK_BYTES) throw FspkImportError("E_PACK_TOO_LARGE", "剧本包超过 20MB 上限");

  /* 2. 中央目录限额预检（解压前；超限在这里就抛，不解压任何条目） */
  var zip = Z.openZip(b, { requireManifestFirst: true, inflateRaw: opts.inflateRaw });

  /* 3. 嵌套包按条目名先拒（内容魔数在解压后再查） */
  zip.entries.forEach(function(e){
    if(e.name !== M.MANIFEST_PATH && /\.(zip|fusheng|fusheng\.zip)$/i.test(e.name))
      throw FspkImportError("E_NESTED_ZIP", "包内不允许再嵌 zip/剧本包：" + e.name);
  });

  /* 4. manifest：首条目 store（zip 已验）→ JSON → 清洗 → 校验 */
  var manifestBytes = await zip.extract(M.MANIFEST_PATH);
  var rawManifest = parseJson(manifestBytes, "manifest.json");
  var manifest = cleanManifest(rawManifest, ctx);
  var vr = M.validateManifest(manifest, { app_vcode: opts.app_vcode });
  if(!vr.ok){
    throw FspkImportError(vr.needs_update ? "E_NEEDS_UPDATE" : "E_MANIFEST",
      vr.errors[0] && vr.errors[0].msg || "manifest 校验失败", vr.errors);
  }
  vr.warnings.forEach(function(w){ warnings.push({code: w.code, detail: w.msg}); });
  if(M.isReservedId(manifest.id)) ctx.warn("reserved_id", "id 与内置书相同，导入提交时只能另存副本");

  /* 5. files[] ↔ 实际条目 */
  checkManifestFiles(manifest, zip.entries, ctx.warn);

  /* 6. 逐文件解压 + 实时字节 + sha256 + 内容嗅探 */
  var files = new Map();
  var order = manifest.files.slice();
  for(var i = 0; i < order.length; i++){
    var f = order[i];
    var data = await zip.extract(f.path);   /* 内部：实时累计字节 + 声明大小二次核对 + CRC */
    if(data.length !== f.size)
      throw FspkImportError("E_SIZE_MISMATCH", "文件实际字节与清单不符：" + f.path);
    var sha = await M.sha256Hex(data);
    if(sha !== f.sha256)
      throw FspkImportError("E_SHA_MISMATCH", "文件 SHA-256 不符：" + f.path);
    if(looksLikeZip(data))
      throw FspkImportError("E_NESTED_ZIP", "文件实为 zip 内容（魔数查获）：" + f.path);
    if(isImagePath(f.path)) checkImageEntry(f.path, data);
    files.set(f.path, data);
  }

  /* 7. pack_sha256（规范化串见 fspk_manifest.js 文件头） */
  var okPack = await M.verifyPackSha256(manifest);
  if(!okPack) throw FspkImportError("E_PACK_SHA_MISMATCH", "pack_sha256 校验失败（清单被改动或包损坏）");

  /* M9：封存清单校验（act 连续性/路径/明文承诺/文件存在）。封存幕只做白名单核对，
   * 不解密、不进预览（解密由运行时按幕门控在内存里做）。 */
  if(SEAL){
    var sv = SEAL.validateSealedManifest(manifest, files);
    if(!sv.ok){
      var serr = sv.errors[0] || { msg: "封存清单不合法" };
      throw FspkImportError("E_SEALED_MANIFEST", "封存清单不合法：" + serr.msg, sv.errors);
    }
    (sv.warnings || []).forEach(function(w){ ctx.warn(w.code, w.msg); });
    if(manifest.spoiler_policy === "sealed" && Array.isArray(manifest.sealed) && manifest.sealed.length)
      ctx.warn("sealed_pack", "含 " + manifest.sealed.length + " 个封存幕（L1 混淆，不是保密；解锁前不会进预览/DOM）");
  }

  /* 8. 已知 JSON 解析 + 深度清洗 + 结构闸 */
  var data2 = { run: null, cards: null, worldcard: null, foreshadowing: null };
  Object.keys(KNOWN_JSON).forEach(function(p){
    if(!files.has(p)){
      if(p === "data/cards.json" || p === "data/run.json")
        ctx.warn("missing_json", "包内缺少 " + p);
      return;
    }
    data2[KNOWN_JSON[p]] = deepClean(parseJson(files.get(p), p), ctx, 0);
  });

  if(data2.run !== null && !isObj(data2.run))
    throw FspkImportError("E_SCHEMA", "data/run.json 必须是对象");
  if(data2.cards !== null){
    if(!Array.isArray(data2.cards)) throw FspkImportError("E_SCHEMA", "data/cards.json 必须是数组");
    if(data2.cards.length > LIMITS.CHARACTERS)
      throw FspkImportError("E_TOO_MANY_CARDS", "角色卡超过 " + LIMITS.CHARACTERS + " 张");
    data2.cards = data2.cards.filter(isObj).map(function(c){
      if(typeof c.name === "string") c.name = cut(c.name, LIMITS.CHAR_NAME_CHARS);
      return c;
    });
    /* characters 与 cards.json 核对（§3.2：不一致拒） */
    var cardNames = {};
    data2.cards.forEach(function(c){ if(typeof c.name === "string") cardNames[c.name] = 1; });
    var declaredNames = {};
    manifest.characters.forEach(function(n){ declaredNames[n] = 1; });
    var extra = Object.keys(cardNames).filter(function(n){ return !declaredNames[n]; });
    var missing = manifest.characters.filter(function(n){ return !cardNames[n]; });
    if(extra.length || missing.length){
      throw FspkImportError("E_CHAR_MISMATCH",
        "manifest.characters 与 cards.json 不一致"
        + (extra.length ? "（多出：" + extra.slice(0, 5).join("、") + "）" : "")
        + (missing.length ? "（缺卡：" + missing.slice(0, 5).join("、") + "）" : ""),
        { extra: extra, missing: missing });
    }
  }
  if(data2.worldcard !== null && !isObj(data2.worldcard))
    throw FspkImportError("E_SCHEMA", "data/worldcard.json 必须是对象");
  var wbLimit = opts.maxWorldbookEntries || LIMITS.WORLDBOOK_ENTRIES;
  function checkWb(entries, where){
    if(!Array.isArray(entries)) return;
    if(entries.length > wbLimit)
      throw FspkImportError("E_TOO_MANY_WORLDBOOK", where + " 世界书条目超过 " + wbLimit);
  }
  if(data2.worldcard) checkWb(data2.worldcard.worldBookEntries, "worldcard");
  if(data2.run) checkWb(data2.run.worldbook, "run.worldbook");

  /* 9. 风险信号 → warnings（只提示不阻断，§6.2.2） */
  if(ctx.urls > 0) ctx.warn("external_urls", "含 " + ctx.urls + " 处外链（已按纯文本处理，不自动加载）");
  if(ctx.instr > 0) ctx.warn("instruction_text", "含疑似指令性文本 " + ctx.instr + " 处（只提示，不阻断；提示词层另加第三方内容声明）");
  if(ctx.longFields > 0) ctx.warn("long_field", "有 " + ctx.longFields + " 个字段超过 2 万字，可能夹带原著全文");
  if(manifest.rating === "mature") ctx.warn("mature", "内容分级为 mature（作者自报）");
  ctx.warn("author_unverified", "作者未验证（MVP 无签名，name 只是自报字符串）");

  var result = {
    manifest: manifest,
    files: files,
    warnings: warnings,
    data: data2,
    stats: {
      entries: zip.entries.length,
      packBytes: b.length,
      unzippedBytes: zip.extractedBytes(),
      nCharacters: manifest.characters.length,
      nWorldbook: (data2.worldcard && Array.isArray(data2.worldcard.worldBookEntries) ? data2.worldcard.worldBookEntries.length : 0)
    }
  };
  result.importReport = buildImportReport(result);
  return result;
}

/* 入口小工具（浏览器）：File/Blob → ArrayBuffer → parsePack；不落盘 */
function parseFile(file, opts){
  if(!file || typeof file.arrayBuffer !== "function")
    return Promise.reject(FspkImportError("E_BAD_INPUT", "没有可读的文件"));
  if(typeof file.size === "number" && file.size > LIMITS.PACK_BYTES)
    return Promise.reject(FspkImportError("E_PACK_TOO_LARGE", "剧本包超过 20MB 上限"));
  return Promise.resolve().then(function(){ return file.arrayBuffer(); })
    .then(function(ab){ return parsePack(new Uint8Array(ab), opts); });
}

var API = {
  KNOWN_JSON: KNOWN_JSON, LONG_FIELD_CHARS: LONG_FIELD_CHARS,
  FspkImportError: FspkImportError,
  sniffImage: sniffImage, looksLikeZip: looksLikeZip,
  deepClean: deepClean, cleanManifest: cleanManifest,
  checkManifestFiles: checkManifestFiles, checkImageEntry: checkImageEntry,
  buildImportReport: buildImportReport,
  parseJson: parseJson, parsePack: parsePack, parseFile: parseFile
};
if(typeof window !== "undefined") window.FSPK_IMPORT = API;
if(typeof module !== "undefined" && module.exports) module.exports = API;
})();
