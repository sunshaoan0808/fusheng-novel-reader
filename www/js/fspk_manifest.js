/* fspk_manifest.js — 剧本包（fspk v1）manifest 规范库（剧本包传播 MVP · M1）
 * 依据：your_files/opus-scriptpack-share-20261213.md §3.2 manifest 字段 / §6.1 版本兼容 / §6.2.3 限额
 * 双环境：浏览器挂 window.FSPK_MANIFEST；Node 下 module.exports（typeof 守卫，加载时不碰 DOM）。
 *
 * ── pack_sha256 规范化串定义（M4/M7/M9 一律照此；改动即视为不兼容，format_version+1）──
 *   1. 取 manifest.files[]，每项只保留三键，按固定键序 {path, size, sha256} 重建对象
 *      （path 原样字符串；size 非负整数；sha256 为 64 位小写十六进制）；
 *   2. 按 path 的 UTF-16 码元升序排序（JS 默认 < 比较，不用 localeCompare，避免区域设置差异）；
 *   3. JSON.stringify(数组)：无空白、无缩进，非 ASCII 字符不转义（JSON.stringify 默认行为）；
 *   4. 该字符串按 UTF-8 编码后求 SHA-256，输出 64 位小写十六进制。
 *   manifest.json 自身不在 files[] 内（它含 pack_sha256，不能自指）。
 *   例：[{"path":"data/cards.json","size":12,"sha256":"ab…"},{"path":"data/run.json",…}]
 *
 * ── 枚举最严兜底（§6.1.3）──  rating→mature、spoiler_policy→sealed、spoiler 等级→3。
 *   缺失必填 = 错误；有值但不认识 = 警告 + normalize 按最严处理（不退化成最宽松）。
 */
(function(){
"use strict";

var FSPK_MAGIC = "fspk";
var FSPK_READ_MAX = 1;   /* 本 App 能读的最高 format_version */
var FSPK_WRITE = 1;      /* 导出时写的 format_version */
var MANIFEST_PATH = "manifest.json";
var PACK_EXT = ".fusheng.zip";   /* §8 拍板：后缀 .fusheng.zip（M2 导出文件名、M3 FileProvider 共用） */
var MB = 1024 * 1024;
var LIMITS = Object.freeze({
  PACK_BYTES: 20 * MB,          /* 整包 */
  FILE_BYTES: 8 * MB,           /* 单文件（解压后） */
  ENTRIES: 2000,                /* zip 条目数（含 manifest.json） */
  UNZIPPED_TOTAL: 60 * MB,      /* 解压总量 */
  JSON_BYTES: 8 * MB,           /* 单个 JSON 解析前上限 */
  CHARACTERS: 500,              /* 角色数 */
  WORLDBOOK_ENTRIES: 5000,      /* 世界书条目 */
  TITLE_CHARS: 64, NOVEL_CHARS: 64, SUMMARY_CHARS: 300,
  AUTHOR_NAME_CHARS: 64, AUTHOR_CONTACT_CHARS: 128, AUTHOR_PUBKEY_CHARS: 256,
  CHAR_NAME_CHARS: 64, PATH_CHARS: 200, SIG_CHARS: 1024
});
var ID_RE = /^[a-z0-9._-]{3,64}$/;
var SEMVER_RE = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?(?:\+[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?$/;
var ISO8601_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,9})?)?(?:Z|[+-]\d{2}:\d{2})$/;
var SHA256_RE = /^[0-9a-f]{64}$/;
var RATINGS = Object.freeze(["all", "teen", "mature"]);
var SPOILER_POLICIES = Object.freeze(["open", "sealed"]);
var SPOILER_LEVELS = Object.freeze([0, 1, 2, 3]);   /* 0 公开 1 前期 2 中期 3 结局 */
var STRICTEST = Object.freeze({rating: "mature", spoiler_policy: "sealed", spoiler: 3});
var SPOILER_DEFAULT_UNLABELED = 2;                   /* §5.3：缺标注条目按 2 级（宁多封勿漏封） */
/* §6.3 内置书保留 id（M7 导入时用）：导入包不得占用 */
var RESERVED_IDS = Object.freeze(["honglou_full", "shuihu_full", "jiumeng", "qinganlu", "mingri_chongzhi"]);
var CTRL_RE = /[\u0000-\u001f\u007f]/;
var CTRL_NO_NL_RE = /[\u0000-\u0009\u000b-\u001f\u007f]/;

function clen(s){ return Array.from(s).length; }   /* 按码点计长度（中文/emoji 不按 UTF-16 翻倍） */
function isInt(v){ return typeof v === "number" && isFinite(v) && Math.floor(v) === v; }
function isPlainObj(v){ return !!v && typeof v === "object" && !Array.isArray(v); }

/* id 白名单：正则 + 禁「..」片段 + 禁首字符「.」。id 会进存储键名/文件路径/DOM 属性。 */
function isValidId(id){
  if(typeof id !== "string" || !ID_RE.test(id)) return false;
  if(id.indexOf("..") >= 0) return false;
  if(id.charAt(0) === ".") return false;
  return true;
}
function isReservedId(id){ return RESERVED_IDS.indexOf(String(id)) >= 0; }

/* files[].path 白名单校验：返回 null（合法）或原因码 */
function pathError(p){
  if(typeof p !== "string" || !p) return "empty";
  if(clen(p) > LIMITS.PATH_CHARS) return "too_long";
  if(CTRL_RE.test(p)) return "control_char";
  if(p.indexOf("\\") >= 0) return "backslash";
  if(p.charAt(0) === "/" || /^[A-Za-z]:/.test(p)) return "absolute";
  if(p.charAt(p.length - 1) === "/") return "directory";
  var segs = p.split("/");
  for(var i = 0; i < segs.length; i++){
    if(segs[i] === "" || segs[i] === "." || segs[i] === "..") return "bad_segment";
  }
  if(/\.zip$/i.test(p)) return "nested_zip";
  return null;
}

function normalizeRating(v){ return RATINGS.indexOf(v) >= 0 ? v : STRICTEST.rating; }
function normalizeSpoilerPolicy(v){ return SPOILER_POLICIES.indexOf(v) >= 0 ? v : STRICTEST.spoiler_policy; }
function normalizeSpoiler(v){ return (isInt(v) && v >= 0 && v <= 3) ? v : STRICTEST.spoiler; }

/* 内存内规范化：枚举按最严兜底；不认识的字段原样保留（宽进，§6.1.3）；不改原对象。 */
function normalizeManifest(m){
  if(!isPlainObj(m)) return m;
  var o = {};
  Object.keys(m).forEach(function(k){ o[k] = m[k]; });
  o.rating = normalizeRating(m.rating);
  o.spoiler_policy = normalizeSpoilerPolicy(m.spoiler_policy);
  return o;
}

/* validateManifest(obj, opts?) → {ok, errors[], warnings[], needs_update}
 *   errors/warnings 项：{code, field, msg}
 *   opts.app_vcode：当前 App VCODE；min_app_vcode 更高时只给警告（§6.1.2 标黄允许导入）。 */
function validateManifest(m, opts){
  var errors = [], warnings = [];
  var res = {ok: false, errors: errors, warnings: warnings, needs_update: false};
  function err(code, field, msg){ errors.push({code: code, field: field, msg: msg}); }
  function warn(code, field, msg){ warnings.push({code: code, field: field, msg: msg}); }
  function str(v, field, max, required, allowNl){
    if(v === undefined || v === null){ if(required) err("missing", field, field + " 缺失"); return; }
    if(typeof v !== "string"){ err("bad_type", field, field + " 须为字符串"); return; }
    if(required && !v.trim()){ err("empty", field, field + " 为空"); return; }
    if(clen(v) > max){ err("too_long", field, field + " 超过 " + max + " 字"); return; }
    if((allowNl ? CTRL_NO_NL_RE : CTRL_RE).test(v)) err("control_char", field, field + " 含控制字符");
  }
  if(!isPlainObj(m)){ err("not_object", "", "manifest 不是对象"); return res; }

  if(m.format !== FSPK_MAGIC) err("bad_magic", "format", "不是浮生剧本包（format≠fspk）");
  if(!isInt(m.format_version) || m.format_version < 1){
    err(m.format_version === undefined ? "missing" : "bad_type", "format_version", "format_version 须为 ≥1 的整数");
  } else if(m.format_version > FSPK_READ_MAX){
    /* §6.1.2：结构不兼容，整包拒绝、不尝试部分导入，给更新提示 */
    res.needs_update = true;
    err("needs_update", "format_version",
      "此剧本包需要更新版浮生（≥ VCODE " + (isInt(m.min_app_vcode) ? m.min_app_vcode : "?") + "）");
    return res;
  }
  if(!isInt(m.min_app_vcode) || m.min_app_vcode < 0){
    err(m.min_app_vcode === undefined ? "missing" : "bad_type", "min_app_vcode", "min_app_vcode 须为非负整数");
  } else if(opts && isInt(opts.app_vcode) && m.min_app_vcode > opts.app_vcode){
    warn("app_outdated", "min_app_vcode", "部分功能需更新 App（≥ VCODE " + m.min_app_vcode + "）");
  }
  if(m.id === undefined) err("missing", "id", "id 缺失");
  else if(!isValidId(m.id)) err("bad_id", "id", "id 只允许 [a-z0-9._-]{3,64}，且不得含「..」或以「.」开头");
  if(m.version === undefined) err("missing", "version", "version 缺失");
  else if(typeof m.version !== "string" || !SEMVER_RE.test(m.version)) err("bad_semver", "version", "version 须为 semver（如 1.0.0）");
  str(m.title, "title", LIMITS.TITLE_CHARS, true);
  str(m.novel, "novel", LIMITS.NOVEL_CHARS, true);

  if(m.author === undefined) err("missing", "author", "author 缺失");
  else if(!isPlainObj(m.author)) err("bad_type", "author", "author 须为对象");
  else {
    str(m.author.name, "author.name", LIMITS.AUTHOR_NAME_CHARS, true);
    str(m.author.contact, "author.contact", LIMITS.AUTHOR_CONTACT_CHARS, false);
    str(m.author.pubkey, "author.pubkey", LIMITS.AUTHOR_PUBKEY_CHARS, false);
  }
  str(m.summary, "summary", LIMITS.SUMMARY_CHARS, false, true);

  if(!Array.isArray(m.characters)) err(m.characters === undefined ? "missing" : "bad_type", "characters", "characters 须为数组");
  else if(m.characters.length > LIMITS.CHARACTERS) err("too_many", "characters", "角色数超过 " + LIMITS.CHARACTERS);
  else {
    var seenC = {};
    m.characters.forEach(function(c, i){
      var f = "characters[" + i + "]";
      if(typeof c !== "string" || !c.trim()){ err("bad_type", f, f + " 须为非空字符串"); return; }
      if(clen(c) > LIMITS.CHAR_NAME_CHARS){ err("too_long", f, f + " 超长"); return; }
      if(CTRL_RE.test(c)){ err("control_char", f, f + " 含控制字符"); return; }
      if(seenC["$" + c]) err("dup_character", f, "角色名重复：" + c);
      seenC["$" + c] = 1;
    });
  }
  if(!isInt(m.n_characters) || m.n_characters < 0) err(m.n_characters === undefined ? "missing" : "bad_type", "n_characters", "n_characters 须为非负整数");
  else if(Array.isArray(m.characters) && m.n_characters !== m.characters.length) err("count_mismatch", "n_characters", "n_characters 与 characters[] 数量不一致");

  if(m.rating === undefined || m.rating === null) err("missing", "rating", "rating 缺失");
  else if(RATINGS.indexOf(m.rating) < 0) warn("unknown_enum", "rating", "未知分级，按 mature 处理");
  if(m.spoiler_policy === undefined || m.spoiler_policy === null) err("missing", "spoiler_policy", "spoiler_policy 缺失");
  else if(SPOILER_POLICIES.indexOf(m.spoiler_policy) < 0) warn("unknown_enum", "spoiler_policy", "未知防剧透策略，按 sealed 处理");

  if(m.created_at === undefined) err("missing", "created_at", "created_at 缺失");
  else if(typeof m.created_at !== "string" || !ISO8601_RE.test(m.created_at) || isNaN(Date.parse(m.created_at)) ||
      (function(s){
        var y = Number(s.slice(0, 4)), mo = Number(s.slice(5, 7)), d = Number(s.slice(8, 10));
        var hh = Number(s.slice(11, 13)), mm = Number(s.slice(14, 16));
        var ss = s.length > 16 && s.charAt(16) === ":" ? Number(s.slice(17, 19)) : 0;
        var leap = y % 4 === 0 && (y % 100 !== 0 || y % 400 === 0);
        var max = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][mo - 1];
        return mo < 1 || mo > 12 || d < 1 || d > max || hh > 23 || mm > 59 || ss > 59;
      })(m.created_at))
    err("bad_date", "created_at", "created_at 须为 ISO8601 时间（含时区）");

  if(!Array.isArray(m.files)) err(m.files === undefined ? "missing" : "bad_type", "files", "files 须为数组");
  else if(!m.files.length) err("empty", "files", "files 为空");
  else if(m.files.length > LIMITS.ENTRIES - 1) err("too_many", "files", "文件数超过上限");
  else {
    var seenP = {}, total = 0;
    m.files.forEach(function(f, i){
      var fld = "files[" + i + "]";
      if(!isPlainObj(f)){ err("bad_type", fld, fld + " 须为对象"); return; }
      var pe = pathError(f.path);
      if(pe){ err("bad_path", fld + ".path", "路径非法（" + pe + "）"); return; }
      if(f.path === MANIFEST_PATH){ err("self_listed", fld + ".path", "manifest.json 不得列入 files[]"); return; }
      var key = f.path.toLowerCase();   /* 大小写不敏感文件系统上同名即冲突 */
      if(seenP["$" + key]){ err("dup_path", fld + ".path", "路径重复：" + f.path); return; }
      seenP["$" + key] = 1;
      if(!isInt(f.size) || f.size < 0) err("bad_type", fld + ".size", "size 须为非负整数");
      else if(f.size > LIMITS.FILE_BYTES) err("file_too_large", fld + ".size", "单文件超过 8MB");
      else total += f.size;
      if(typeof f.sha256 !== "string" || !SHA256_RE.test(f.sha256)) err("bad_sha256", fld + ".sha256", "sha256 须为 64 位小写十六进制");
    });
    if(total > LIMITS.UNZIPPED_TOTAL) err("total_too_large", "files", "解压总量超过 60MB");
  }
  if(m.pack_sha256 === undefined) err("missing", "pack_sha256", "pack_sha256 缺失");
  else if(typeof m.pack_sha256 !== "string" || !SHA256_RE.test(m.pack_sha256)) err("bad_sha256", "pack_sha256", "pack_sha256 须为 64 位小写十六进制");
  if(m.sig !== undefined && m.sig !== null) str(m.sig, "sig", LIMITS.SIG_CHARS, false);

  res.ok = !errors.length;
  return res;
}

/* ── sha256：统一 async 接口 sha256Hex(bytes|string) → Promise<hex> ──
 * Node：crypto 模块；浏览器：WebCrypto subtle；都不可用（非安全上下文）时纯 JS 兜底。 */
var _shaImpl = null;
function setSha256Impl(fn){ _shaImpl = typeof fn === "function" ? fn : null; }
function toBytes(x){
  if(typeof x === "string"){
    if(typeof TextEncoder === "undefined") throw new TypeError("sha256Hex: 当前环境缺少 TextEncoder");
    return new TextEncoder().encode(x);
  }
  if(x instanceof Uint8Array) return x;
  if(x instanceof ArrayBuffer) return new Uint8Array(x);
  if(ArrayBuffer.isView(x)) return new Uint8Array(x.buffer, x.byteOffset, x.byteLength);
  throw new TypeError("sha256Hex: 不支持的输入类型");
}
function bufHex(buf){
  var u = new Uint8Array(buf), s = "";
  for(var i = 0; i < u.length; i++) s += (u[i] < 16 ? "0" : "") + u[i].toString(16);
  return s;
}
var K256 = [
  0x428a2f98,0x71374491,0xb5c0fbcf,0xe9b5dba5,0x3956c25b,0x59f111f1,0x923f82a4,0xab1c5ed5,
  0xd807aa98,0x12835b01,0x243185be,0x550c7dc3,0x72be5d74,0x80deb1fe,0x9bdc06a7,0xc19bf174,
  0xe49b69c1,0xefbe4786,0x0fc19dc6,0x240ca1cc,0x2de92c6f,0x4a7484aa,0x5cb0a9dc,0x76f988da,
  0x983e5152,0xa831c66d,0xb00327c8,0xbf597fc7,0xc6e00bf3,0xd5a79147,0x06ca6351,0x14292967,
  0x27b70a85,0x2e1b2138,0x4d2c6dfc,0x53380d13,0x650a7354,0x766a0abb,0x81c2c92e,0x92722c85,
  0xa2bfe8a1,0xa81a664b,0xc24b8b70,0xc76c51a3,0xd192e819,0xd6990624,0xf40e3585,0x106aa070,
  0x19a4c116,0x1e376c08,0x2748774c,0x34b0bcb5,0x391c0cb3,0x4ed8aa4a,0x5b9cca4f,0x682e6ff3,
  0x748f82ee,0x78a5636f,0x84c87814,0x8cc70208,0x90befffa,0xa4506ceb,0xbef9a3f7,0xc67178f2];
function sha256Js(b){
  var l = b.length, n = ((l + 9 + 63) >> 6) << 6;
  var m = new Uint8Array(n); m.set(b); m[l] = 0x80;
  var dv = new DataView(m.buffer);
  dv.setUint32(n - 8, Math.floor(l / 0x20000000)); dv.setUint32(n - 4, (l << 3) >>> 0);
  var H = [0x6a09e667,0xbb67ae85,0x3c6ef372,0xa54ff53a,0x510e527f,0x9b05688c,0x1f83d9ab,0x5be0cd19];
  var w = new Array(64), i;
  for(var o = 0; o < n; o += 64){
    for(i = 0; i < 16; i++) w[i] = dv.getUint32(o + i * 4);
    for(i = 16; i < 64; i++){
      var x = w[i - 15], y = w[i - 2];
      var s0 = ((x >>> 7) | (x << 25)) ^ ((x >>> 18) | (x << 14)) ^ (x >>> 3);
      var s1 = ((y >>> 17) | (y << 15)) ^ ((y >>> 19) | (y << 13)) ^ (y >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) | 0;
    }
    var a = H[0], bb = H[1], c = H[2], d = H[3], e = H[4], f = H[5], g = H[6], h = H[7];
    for(i = 0; i < 64; i++){
      var S1 = ((e >>> 6) | (e << 26)) ^ ((e >>> 11) | (e << 21)) ^ ((e >>> 25) | (e << 7));
      var ch = (e & f) ^ (~e & g);
      var t1 = (h + S1 + ch + K256[i] + w[i]) | 0;
      var S0 = ((a >>> 2) | (a << 30)) ^ ((a >>> 13) | (a << 19)) ^ ((a >>> 22) | (a << 10));
      var mj = (a & bb) ^ (a & c) ^ (bb & c);
      var t2 = (S0 + mj) | 0;
      h = g; g = f; f = e; e = (d + t1) | 0; d = c; c = bb; bb = a; a = (t1 + t2) | 0;
    }
    H[0] = (H[0] + a) | 0; H[1] = (H[1] + bb) | 0; H[2] = (H[2] + c) | 0; H[3] = (H[3] + d) | 0;
    H[4] = (H[4] + e) | 0; H[5] = (H[5] + f) | 0; H[6] = (H[6] + g) | 0; H[7] = (H[7] + h) | 0;
  }
  return H.map(function(v){ return ("00000000" + (v >>> 0).toString(16)).slice(-8); }).join("");
}
function sha256Hex(data){
  var b;
  try{ b = toBytes(data); }catch(e){ return Promise.reject(e); }
  if(_shaImpl) return Promise.resolve().then(function(){ return _shaImpl(b); });
  if(typeof window === "undefined" && typeof require === "function"){
    try{ return Promise.resolve(require("crypto").createHash("sha256").update(b).digest("hex")); }catch(e){ /* 落到下面 */ }
  }
  var sub = (typeof crypto !== "undefined" && crypto && crypto.subtle) ? crypto.subtle : null;
  if(sub) return sub.digest("SHA-256", b).then(bufHex, function(){ return sha256Js(b); });
  return Promise.resolve(sha256Js(b));
}

/* 规范化串（定义见文件头） */
function canonicalFilesString(files){
  var arr = (files || []).map(function(f){ return {path: f.path, size: f.size, sha256: f.sha256}; });
  arr.sort(function(x, y){ return x.path < y.path ? -1 : (x.path > y.path ? 1 : 0); });
  return JSON.stringify(arr);
}
function packSha256(files){ return sha256Hex(canonicalFilesString(files)); }
function verifyPackSha256(m){
  if(!m || !Array.isArray(m.files) || typeof m.pack_sha256 !== "string") return Promise.resolve(false);
  for(var i = 0; i < m.files.length; i++){
    var f = m.files[i];
    if(!isPlainObj(f) || typeof f.path !== "string" || !isInt(f.size) || f.size < 0 ||
       typeof f.sha256 !== "string") return Promise.resolve(false);
  }
  return packSha256(m.files).then(function(h){ return h === m.pack_sha256; });
}

function packFileName(id){ return String(id) + PACK_EXT; }

var API = {
  FSPK_MAGIC: FSPK_MAGIC, FSPK_READ_MAX: FSPK_READ_MAX, FSPK_WRITE: FSPK_WRITE,
  MANIFEST_PATH: MANIFEST_PATH, PACK_EXT: PACK_EXT, packFileName: packFileName, LIMITS: LIMITS,
  ID_RE: ID_RE, SEMVER_RE: SEMVER_RE, ISO8601_RE: ISO8601_RE, SHA256_RE: SHA256_RE,
  RATINGS: RATINGS, SPOILER_POLICIES: SPOILER_POLICIES, SPOILER_LEVELS: SPOILER_LEVELS,
  STRICTEST: STRICTEST, SPOILER_DEFAULT_UNLABELED: SPOILER_DEFAULT_UNLABELED,
  RESERVED_IDS: RESERVED_IDS,
  isValidId: isValidId, isReservedId: isReservedId, pathError: pathError,
  normalizeRating: normalizeRating, normalizeSpoilerPolicy: normalizeSpoilerPolicy,
  normalizeSpoiler: normalizeSpoiler, normalizeManifest: normalizeManifest,
  validateManifest: validateManifest,
  sha256Hex: sha256Hex, setSha256Impl: setSha256Impl, _sha256Js: sha256Js,
  canonicalFilesString: canonicalFilesString, packSha256: packSha256, verifyPackSha256: verifyPackSha256
};
if(typeof window !== "undefined") window.FSPK_MANIFEST = API;
if(typeof module !== "undefined" && module.exports) module.exports = API;
})();
