/* M1 剧本包格式与 manifest 库回归（剧本包传播 MVP）
 * 覆盖：manifest schema 合法/非法样本、id 穿越、未知枚举最严兜底、限额、
 *       pack_sha256 规范化串、zip 写→读往返、CRC 损坏拒、声明大小造假闸、恶意条目名。
 * 零依赖：直接 require 两个双环境模块（node 分支走 module.exports）。 */
"use strict";
const M = require("../www/js/fspk_manifest.js");
const Z = require("../www/js/fspk_zip.js");
const crypto = require("crypto");

let pass = 0, fail = 0;
const t = (n, c) => { c ? pass++ : (fail++, console.log("FAIL:", n)); };
const eq = (n, a, b) => t(n + " (got " + JSON.stringify(a) + ")", JSON.stringify(a) === JSON.stringify(b));
const sha = s => crypto.createHash("sha256").update(Buffer.from(s, "utf8")).digest("hex");
const bytes = s => new TextEncoder().encode(s);
const txt = b => new TextDecoder().decode(b);

/* ── 合法 manifest 夹具 ── */
function mkFiles(n){
  const out = [];
  for(let i = 0; i < (n || 1); i++){
    out.push({path: "data/f" + i + ".json", size: 12 + i, sha256: sha("f" + i)});
  }
  return out;
}
function mkManifest(over){
  const m = {
    format: "fspk", format_version: M.FSPK_WRITE, min_app_vcode: 0,
    id: "ava.qinganlu", version: "1.0.0", title: "清安录剧本包", novel: "清安录",
    author: {name: "阿青"}, summary: "离线可玩的清安录剧本",
    characters: ["凌安", "苏清婉"], n_characters: 2,
    rating: "teen", spoiler_policy: "open",
    created_at: "2026-12-13T10:00:00Z",
    files: mkFiles(2), pack_sha256: sha("placeholder")
  };
  if(over) Object.keys(over).forEach(k => { m[k] = over[k]; });
  return m;
}
const deep = o => JSON.parse(JSON.stringify(o));
const codes = r => r.errors.map(e => e.code);
const hasCode = (r, c) => codes(r).indexOf(c) >= 0;
const warnCodes = r => r.warnings.map(e => e.code);

/* ============ 1. 常量与导出 ============ */
eq("FSPK_READ_MAX=1", M.FSPK_READ_MAX, 1);
eq("FSPK_WRITE=1", M.FSPK_WRITE, 1);
eq("魔数", M.FSPK_MAGIC, "fspk");
eq("后缀 .fusheng.zip", M.PACK_EXT, ".fusheng.zip");
eq("导出文件名", M.packFileName("ava.qinganlu"), "ava.qinganlu.fusheng.zip");
eq("限额: 整包 20MB", M.LIMITS.PACK_BYTES, 20 * 1024 * 1024);
eq("限额: 单文件 8MB", M.LIMITS.FILE_BYTES, 8 * 1024 * 1024);
eq("限额: 条目 2000", M.LIMITS.ENTRIES, 2000);
eq("限额: 解压总量 60MB", M.LIMITS.UNZIPPED_TOTAL, 60 * 1024 * 1024);
eq("限额: 单 JSON 8MB", M.LIMITS.JSON_BYTES, 8 * 1024 * 1024);
eq("限额: 角色 500", M.LIMITS.CHARACTERS, 500);
eq("限额: 世界书 5000", M.LIMITS.WORLDBOOK_ENTRIES, 5000);
eq("内置书保留 id", M.RESERVED_IDS, ["honglou_full", "shuihu_full", "jiumeng", "qinganlu", "mingri_chongzhi"]);
t("保留 id 判定", M.isReservedId("honglou_full") && !M.isReservedId("ava.qinganlu"));

/* ============ 2. 合法 manifest ≥10 例 ============ */
const validCases = [
  ["最小合法包", mkManifest()],
  ["含可选 author.contact/pubkey", mkManifest({author: {name: "阿青", contact: "a@b.c", pubkey: "pk-abc"}})],
  ["含 sig（二期字段，本期只校验形状）", mkManifest({sig: "deadbeef".repeat(16)})],
  ["min_app_vcode = 189", mkManifest({min_app_vcode: 189})],
  ["rating all", mkManifest({rating: "all"})],
  ["rating mature", mkManifest({rating: "mature"})],
  ["spoiler_policy sealed", mkManifest({spoiler_policy: "sealed"})],
  ["空角色表", mkManifest({characters: [], n_characters: 0})],
  ["semver 预发布版", mkManifest({version: "1.2.3-beta.1+build.7"})],
  ["created_at 带毫秒与偏移", mkManifest({created_at: "2026-12-13T18:00:00.123+08:00"})],
  ["无 summary（可选字段）", mkManifest({summary: undefined})],
  ["多文件乱序 files[]", mkManifest({files: [
    {path: "img/char/b.webp", size: 100, sha256: sha("b")},
    {path: "data/cards.json", size: 50, sha256: sha("c")},
    {path: "data/run.json", size: 20, sha256: sha("r")}
  ]})],
  ["中文/emoji 书名不按 UTF-16 翻倍", mkManifest({title: "清安录".repeat(21) + "🌙"})]
];
validCases.forEach(([name, m]) => {
  const r = M.validateManifest(m);
  t("合法: " + name + (r.ok ? "" : " → " + JSON.stringify(r.errors)), r.ok === true);
  t("合法: " + name + " 无 needs_update", r.needs_update === false);
});

/* ============ 3. 非法 manifest ≥10 类 ============ */
const invalidCases = [
  ["非对象", null, "not_object"],
  ["数组当 manifest", [], "not_object"],
  ["魔数错", mkManifest({format: "zip"}), "bad_magic"],
  ["缺 format", (() => { const m = mkManifest(); delete m.format; return m; })(), "bad_magic"],
  ["format_version=0", mkManifest({format_version: 0}), "bad_type"],
  ["format_version 为字符串", mkManifest({format_version: "1"}), "bad_type"],
  ["缺 min_app_vcode", (() => { const m = mkManifest(); delete m.min_app_vcode; return m; })(), "missing"],
  ["min_app_vcode 负数", mkManifest({min_app_vcode: -2}), "bad_type"],
  ["缺 id", (() => { const m = mkManifest(); delete m.id; return m; })(), "missing"],
  ["id 路径穿越 ../", mkManifest({id: "../etc/passwd"}), "bad_id"],
  ["id 内含 ..", mkManifest({id: "ava..qing"}), "bad_id"],
  ["id 大写", mkManifest({id: "Ava.Qing"}), "bad_id"],
  ["id 过短", mkManifest({id: "ab"}), "bad_id"],
  ["id 以点开头", mkManifest({id: ".hidden"}), "bad_id"],
  ["id 含斜杠", mkManifest({id: "ava/qinganlu"}), "bad_id"],
  ["version 非 semver", mkManifest({version: "1.0"}), "bad_semver"],
  ["version 为数字", mkManifest({version: 100}), "bad_semver"],
  ["title 超 64 字", mkManifest({title: "长".repeat(65)}), "too_long"],
  ["title 含控制字符", mkManifest({title: "清安\u0001录"}), "control_char"],
  ["缺 author", (() => { const m = mkManifest(); delete m.author; return m; })(), "missing"],
  ["author 非对象", mkManifest({author: "阿青"}), "bad_type"],
  ["author.name 缺", mkManifest({author: {contact: "a@b.c"}}), "missing"],
  ["summary 超 300 字", mkManifest({summary: "字".repeat(301)}), "too_long"],
  ["characters 非数组", mkManifest({characters: "凌安"}), "bad_type"],
  ["characters 元素非字符串", mkManifest({characters: ["凌安", 7], n_characters: 2}), "bad_type"],
  ["characters 重名", mkManifest({characters: ["凌安", "凌安"], n_characters: 2}), "dup_character"],
  ["characters 超 500", mkManifest({characters: Array.from({length: 501}, (_, i) => "c" + i), n_characters: 501}), "too_many"],
  ["n_characters 与数组不符", mkManifest({n_characters: 3}), "count_mismatch"],
  ["rating 缺", (() => { const m = mkManifest(); delete m.rating; return m; })(), "missing"],
  ["spoiler_policy 缺", (() => { const m = mkManifest(); delete m.spoiler_policy; return m; })(), "missing"],
  ["created_at 缺", (() => { const m = mkManifest(); delete m.created_at; return m; })(), "missing"],
  ["created_at 无时区", mkManifest({created_at: "2026-12-13T10:00:00"}), "bad_date"],
  ["created_at 日期越界被 Date.parse 归一化", mkManifest({created_at: "2026-02-31T10:00:00Z"}), "bad_date"],
  ["created_at 小时越界被 Date.parse 归一化", mkManifest({created_at: "2026-01-01T24:00:00Z"}), "bad_date"],
  ["created_at 非日期", mkManifest({created_at: "昨天"}), "bad_date"],
  ["files 缺", (() => { const m = mkManifest(); delete m.files; return m; })(), "missing"],
  ["files 为空", mkManifest({files: []}), "empty"],
  ["files[].path ../ 穿越", mkManifest({files: [{path: "../evil.json", size: 1, sha256: sha("x")}]}), "bad_path"],
  ["files[].path 中段 ..", mkManifest({files: [{path: "data/../../evil.json", size: 1, sha256: sha("x")}]}), "bad_path"],
  ["files[].path 绝对路径", mkManifest({files: [{path: "/data/run.json", size: 1, sha256: sha("x")}]}), "bad_path"],
  ["files[].path 盘符", mkManifest({files: [{path: "C:/data/run.json", size: 1, sha256: sha("x")}]}), "bad_path"],
  ["files[].path 反斜杠", mkManifest({files: [{path: "data\\run.json", size: 1, sha256: sha("x")}]}), "bad_path"],
  ["files[].path 空段", mkManifest({files: [{path: "data//run.json", size: 1, sha256: sha("x")}]}), "bad_path"],
  ["files[].path 目录尾斜杠", mkManifest({files: [{path: "data/", size: 1, sha256: sha("x")}]}), "bad_path"],
  ["files[].path 嵌套 zip", mkManifest({files: [{path: "data/inner.zip", size: 1, sha256: sha("x")}]}), "bad_path"],
  ["files[] 自列 manifest.json", mkManifest({files: [{path: "manifest.json", size: 1, sha256: sha("x")}]}), "self_listed"],
  ["files[].path 重复（大小写不敏感）", mkManifest({files: [
    {path: "data/run.json", size: 1, sha256: sha("a")},
    {path: "data/RUN.json", size: 1, sha256: sha("b")}
  ]}), "dup_path"],
  ["files[].size 负数", mkManifest({files: [{path: "data/run.json", size: -1, sha256: sha("x")}]}), "bad_type"],
  ["files[].size 超 8MB", mkManifest({files: [{path: "data/run.json", size: 8 * 1024 * 1024 + 1, sha256: sha("x")}]}), "file_too_large"],
  ["files[].sha256 大写", mkManifest({files: [{path: "data/run.json", size: 1, sha256: sha("x").toUpperCase()}]}), "bad_sha256"],
  ["files[] 声明总量超 60MB", mkManifest({files: Array.from({length: 8}, (_, i) => ({
    path: "img/" + i + ".webp", size: 8 * 1024 * 1024, sha256: sha("i" + i)
  }))}), "total_too_large"],
  ["pack_sha256 缺", (() => { const m = mkManifest(); delete m.pack_sha256; return m; })(), "missing"],
  ["pack_sha256 非十六进制", mkManifest({pack_sha256: "xyz"}), "bad_sha256"],
  ["sig 超长", mkManifest({sig: "a".repeat(1025)}), "too_long"]
];
invalidCases.forEach(([name, m, code]) => {
  const r = M.validateManifest(m);
  t("非法: " + name + " → " + code + (r.ok ? " [却判 ok]" : " [实际 " + JSON.stringify(codes(r)) + "]"),
    !r.ok && hasCode(r, code));
});

/* ============ 4. 版本兼容：format_version 过高 / app 过旧 ============ */
{
  const r = M.validateManifest(mkManifest({format_version: M.FSPK_READ_MAX + 1}));
  t("新包格式拒绝导入", !r.ok && hasCode(r, "needs_update"));
  t("新包格式给 needs_update 标记", r.needs_update === true);
  t("拒绝提示含「需要更新版浮生」", /需要更新版浮生/.test(r.errors[0].msg));
  const r2 = M.validateManifest(mkManifest({min_app_vcode: 200}), {app_vcode: 189});
  t("app 过旧只标黄允许导入", r2.ok && warnCodes(r2).indexOf("app_outdated") >= 0);
  const r3 = M.validateManifest(mkManifest({min_app_vcode: 200}));
  t("无 opts.app_vcode 不误报", r3.ok && warnCodes(r3).indexOf("app_outdated") < 0);
}

/* ============ 5. 未知枚举：一律按最严，不退化成最宽松 ============ */
{
  eq("未知 rating normalize → mature", M.normalizeRating("nsfw"), "mature");
  eq("缺 rating normalize → mature", M.normalizeRating(undefined), "mature");
  eq("合法 rating 不动", M.normalizeRating("teen"), "teen");
  eq("未知 spoiler_policy normalize → sealed", M.normalizeSpoilerPolicy("partial"), "sealed");
  eq("缺 spoiler_policy normalize → sealed", M.normalizeSpoilerPolicy(null), "sealed");
  eq("未知 spoiler 等级 → 3", M.normalizeSpoiler(9), 3);
  eq("字符串 spoiler → 3", M.normalizeSpoiler("1"), 3);
  eq("小数 spoiler → 3", M.normalizeSpoiler(1.5), 3);
  eq("合法 spoiler 1 不动", M.normalizeSpoiler(1), 1);
  eq("spoiler 0 合法（公开）", M.normalizeSpoiler(0), 0);
  eq("缺标注世界书默认 2", M.SPOILER_DEFAULT_UNLABELED, 2);
  eq("最严兜底表", M.STRICTEST, {rating: "mature", spoiler_policy: "sealed", spoiler: 3});

  const src = mkManifest({rating: "weird", spoiler_policy: "half", extra_future_field: {x: 1}});
  const r = M.validateManifest(src);
  t("未知枚举只警告不拦（宽进）", r.ok && warnCodes(r).indexOf("unknown_enum") >= 0);
  const n = M.normalizeManifest(src);
  eq("normalize rating", n.rating, "mature");
  eq("normalize spoiler_policy", n.spoiler_policy, "sealed");
  t("不认识的新字段原样保留（§6.1.3 宽进）", n.extra_future_field && n.extra_future_field.x === 1);
  eq("normalize 不改原对象", src.rating, "weird");
}

/* ============ 6. pathError 单点 & id 边界 ============ */
{
  eq("path 合法", M.pathError("img/char/林黛玉.webp"), null);
  eq("path 空段", M.pathError("a//b"), "bad_segment");
  eq("path '.' 段", M.pathError("a/./b"), "bad_segment");
  eq("path 控制字符", M.pathError("a/\u0001b"), "control_char");
  t("path 超长", M.pathError("a".repeat(201)) === "too_long");
  t("id 3 字场合规", M.isValidId("a.b"));
  t("id 64 字场合规", M.isValidId("a".repeat(64)));
  t("id 65 字场拒", !M.isValidId("a".repeat(65)));
  t("id 非字符串拒", !M.isValidId(123));
  t("id 换行注入拒", !M.isValidId("ava\n.qing"));
}

/* ============ 7. pack_sha256 规范化串 ============ */
(async () => {
  const fa = {path: "data/a.json", size: 1, sha256: sha("a")};
  const fb = {path: "data/b.json", size: 2, sha256: sha("b")};
  const s1 = M.canonicalFilesString([fa, fb]);
  const s2 = M.canonicalFilesString([fb, fa]);
  eq("规范化串按 path 排序后一致", s1, s2);
  eq("规范化串只保留三键", M.canonicalFilesString([{path: fa.path, size: 1, sha256: fa.sha256, note: "x"}]),
    '[{"path":"data/a.json","size":1,"sha256":"' + fa.sha256 + '"}]');
  t("规范化串无空白", s1.indexOf(" ") < 0 && s1.indexOf("\n") < 0);
  eq("packSha256 = sha256(规范化串)", await M.packSha256([fa, fb]), sha(s1));
  eq("packSha256 与顺序无关", await M.packSha256([fa, fb]), await M.packSha256([fb, fa]));
  const pack = await M.packSha256([fa, fb]);
  t("verifyPackSha256 命中", await M.verifyPackSha256({files: [fb, fa], pack_sha256: pack}));
  t("verifyPackSha256 篡改后不命中", !(await M.verifyPackSha256({files: [fb, fa], pack_sha256: sha("x")})));
  t("verifyPackSha256 坏 files 不应抛异常", (await M.verifyPackSha256({files: {}, pack_sha256: sha("x")})) === false);
  t("verifyPackSha256 坏 files 元素不应抛异常", (await M.verifyPackSha256({files: [null], pack_sha256: sha("x")})) === false);
  eq("sha256Hex 已知向量", await M.sha256Hex("abc"), "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
  eq("纯 JS sha256 与 WebCrypto 一致", await M._sha256Js(bytes("剧本包 fspk")), await M.sha256Hex("剧本包 fspk"));
  eq("sha256Hex 支持 Uint8Array", await M.sha256Hex(bytes("abc")), await M.sha256Hex("abc"));

  /* ============ 8. zip 写→读往返 ============ */
  const data = {
    "data/run.json": JSON.stringify({run_id: "qinganlu", openings: ["夜里"], pad: "季".repeat(600)}, null, 0),
    "data/cards.json": JSON.stringify([{name: "凌安"}]),
    "img/char/林黛玉.webp": new Uint8Array([0x52, 0x49, 0x46, 0x46, 1, 2, 3, 4, 5]),
    "data/empty.json": ""
  };
  const entries = [{path: "manifest.json", data: "{}"}].concat(Object.keys(data).map(p => ({path: p, data: data[p]})));
  const zip = await Z.writeZip(entries);
  t("写端产出 Uint8Array", zip instanceof Uint8Array && zip.length > 0);
  const zip2 = await Z.writeZip(entries);
  eq("同输入同字节（时间戳固定）", Array.from(zip), Array.from(zip2));

  const z = Z.openZip(zip);
  eq("条目数一致", z.entries.length, entries.length);
  eq("首条目是 manifest.json", z.entries[0].name, "manifest.json");
  eq("manifest 首条目 store", z.entries[0].method, 0);
  t("manifestFirstStored 标记", z.manifestFirstStored === true);
  t("UTF-8 文件名往返", z.has("img/char/林黛玉.webp"));
  t("has 大小写精确（不虚报）", !z.has("IMG/char/林黛玉.webp"));
  const map = await z.extractAll();
  eq("解压条目与写入一一对应", Object.keys(map).sort(), entries.map(e => e.path).sort());
  eq("JSON 往返一致", txt(map["data/run.json"]), data["data/run.json"]);
  eq("空文件往返", txt(map["data/empty.json"]), "");
  eq("二进制往返", Array.from(map["img/char/林黛玉.webp"]), Array.from(data["img/char/林黛玉.webp"]));
  t("可压缩条目走 deflate", z.entries.find(e => e.name === "data/run.json").method === 8);
  const rawLen = d => typeof d === "string" ? bytes(d).length : d.length;
  eq("extractedBytes 累计", z.extractedBytes(), entries.reduce((n, e) => n + rawLen(e.data), 0));
  eq("readZip 一步读全", Object.keys((await Z.readZip(zip)).files).length, entries.length);
  eq("crc32 已知向量", Z.crc32(bytes("123456789")), 0xCBF43926);

  /* 写端拒绝 */
  const rej = async (name, fn) => {
    try { await fn(); t("写端应拒: " + name + " [未拒]", false); }
    catch(e){ t("写端拒: " + name + " → " + (e && e.code), !!e && !!e.code); }
  };
  await rej("首个条目不是 manifest", () => Z.writeZip([{path: "data/a.json", data: "x"}]));
  await rej("条目名 ../", () => Z.writeZip([{path: "manifest.json", data: "{}"}, {path: "../a.json", data: "x"}]));
  await rej("条目重名", () => Z.writeZip([
    {path: "manifest.json", data: "{}"}, {path: "data/a.json", data: "x"}, {path: "DATA/A.JSON", data: "y"}]));
  await rej("单文件超 8MB", () => Z.writeZip([{path: "manifest.json", data: "{}"},
    {path: "big.bin", data: new Uint8Array(M.LIMITS.FILE_BYTES + 1)}]));
  await rej("条目数超 2000", () => Z.writeZip(
    [{path: "manifest.json", data: "{}"}].concat(Array.from({length: M.LIMITS.ENTRIES}, (_, i) => ({path: "e/" + i, data: ""})))));

  /* 注入 deflate 适配层（浏览器 CompressionStream 路径可换实现） */
  const zipInj = await Z.writeZip(entries, {deflateRaw: b => Z.defaultDeflateRaw(b)});
  eq("注入 deflate 适配层可用", (await Z.readZip(zipInj)).entries.length, entries.length);

  /* ============ 9. 读端拒绝：CRC 损坏 / 声明造假 / 恶意条目名 ============ */
  const expectErr = async (name, fn, code) => {
    try { await fn(); t("读端应拒: " + name + " [未拒]", false); }
    catch(e){ eq("读端拒: " + name, e && e.code, code); }
  };
  /* store 条目翻一个字节 → CRC 错 */
  const zstore = await Z.writeZip([{path: "manifest.json", data: "{}"}, {path: "data/a.bin", data: bytes("ABCDEFGH"), store: true}]);
  const bad = zstore.slice();
  const idx = Buffer.from(bad).indexOf(Buffer.from("ABCDEFGH"));
  t("测试定位到 store 载荷", idx > 0);
  bad[idx + 2] ^= 0xFF;
  await expectErr("CRC 损坏", () => Z.readZip(bad).then(() => {}), "E_CRC");

  /* 中央目录声明 uszie 造假：deflate 条目实际比声明大 → 解压闸中止 */
  const zdef = await Z.writeZip([{path: "manifest.json", data: "{}"},
    {path: "data/lie.json", data: JSON.stringify({pad: "x".repeat(4000)})}]);
  const lie = zdef.slice();
  const cdStart = b => {
    const v = new DataView(b.buffer, b.byteOffset, b.byteLength), eo = b.length - 22;
    return v.getUint32(eo + 16, true);
  };
  const cd = cdStart(lie);
  const lieView = new DataView(lie.buffer, lie.byteOffset, lie.byteLength);
  eq("中央目录定位到 manifest 条目", lieView.getUint16(cd + 28, true), "manifest.json".length);
  const cdLie = cd + 46 + lieView.getUint16(cd + 28, true) + lieView.getUint16(cd + 30, true) + lieView.getUint16(cd + 32, true);
  lieView.setUint32(cdLie + 24, 16, true);   /* 声明解压后 16 字节，实际 ≈4000 */
  await expectErr("声明大小造假（实际更大）", () => Z.readZip(lie).then(() => {}), "E_SIZE_EXCEEDED");

  /* 声明总量 > 60MB（中央目录造假）→ 打开阶段即拒 */
  const many = rawZip([{name: "manifest.json", data: "{}"}].concat(
    Array.from({length: 8}, (_, i) => ({name: "data/" + i + ".bin", data: "x", method: 8}))));
  const manyView = new DataView(many.buffer, many.byteOffset, many.byteLength);
  const cd2 = cdStart(many);
  /* 从第一条（manifest）开始遍历，把 8 条数据条目的 usize 都改成 8MB */
  let p = cd2, cnt = 0;
  for(let i = 0; i < 9; i++){
    const nl = manyView.getUint16(p + 28, true), el = manyView.getUint16(p + 30, true), kl = manyView.getUint16(p + 32, true);
    if(i > 0){ manyView.setUint32(p + 24, 8 * 1024 * 1024, true); cnt++; }
    p += 46 + nl + el + kl;
  }
  eq("造假的 8 条已改", cnt, 8);
  await expectErr("声明解压总量超 60MB", () => Z.readZip(many).then(() => {}), "E_TOTAL_TOO_LARGE");

  /* 手工构造恶意 zip（store）：绝对路径 / .. / 反斜杠 / 重名 / manifest 不在首位 / 加密 / 压缩法 / 空 zip */
  function rawZip(items, eocdOverride){
    const locals = [], centrals = [], parts = [];
    let off = 0;
    items.forEach(it => {
      const name = bytes(it.name), body = bytes(it.data || "");
      const crc = Z.crc32(body);
      const lh = Buffer.alloc(30);   /* 名字单独拼一次，别重复 */
      lh.writeUInt32LE(0x04034b50, 0); lh.writeUInt16LE(20, 4); lh.writeUInt16LE(it.flags || 0x0800, 6);
      lh.writeUInt16LE(it.method || 0, 8); lh.writeUInt16LE(0, 10); lh.writeUInt16LE(33, 12);
      lh.writeUInt32LE(crc, 14); lh.writeUInt32LE(it.csize === undefined ? body.length : it.csize, 18);
      lh.writeUInt32LE(it.usize === undefined ? body.length : it.usize, 22);
      lh.writeUInt16LE(name.length, 26); lh.writeUInt16LE(0, 28);
      const ch = Buffer.alloc(46);
      ch.writeUInt32LE(0x02014b50, 0); ch.writeUInt16LE(20, 4); ch.writeUInt16LE(20, 6);
      ch.writeUInt16LE(it.flags || 0x0800, 8); ch.writeUInt16LE(it.method || 0, 10);
      ch.writeUInt32LE(crc, 16); ch.writeUInt32LE(it.csize === undefined ? body.length : it.csize, 20);
      ch.writeUInt32LE(it.usize === undefined ? body.length : it.usize, 24);
      ch.writeUInt16LE(name.length, 28); ch.writeUInt32LE(off, 42);
      const l = Buffer.concat([lh, name, body]), c = Buffer.concat([ch, name]);
      parts.push(l); centrals.push(c); off += l.length;
    });
    const cd = Buffer.concat(centrals);
    const eo = Buffer.alloc(22);
    eo.writeUInt32LE(0x06054b50, 0);
    eo.writeUInt16LE(items.length, 8); eo.writeUInt16LE(items.length, 10);
    eo.writeUInt32LE(cd.length, 12); eo.writeUInt32LE(off, 16);
    if(eocdOverride) eocdOverride(eo);
    return new Uint8Array(Buffer.concat(parts.concat([cd, eo])));
  }
  await expectErr("条目名绝对路径", () => Z.readZip(rawZip([{name: "manifest.json", data: "{}"}, {name: "/etc/passwd", data: "x"}])).then(() => {}), "E_BAD_NAME");
  await expectErr("条目名 ..", () => Z.readZip(rawZip([{name: "manifest.json", data: "{}"}, {name: "a/../../b", data: "x"}])).then(() => {}), "E_BAD_NAME");
  await expectErr("条目名反斜杠", () => Z.readZip(rawZip([{name: "manifest.json", data: "{}"}, {name: "a\\b", data: "x"}])).then(() => {}), "E_BAD_NAME");
  await expectErr("条目名重复", () => Z.readZip(rawZip([{name: "manifest.json", data: "{}"}, {name: "a", data: "x"}, {name: "A", data: "y"}])).then(() => {}), "E_DUP_NAME");
  await expectErr("manifest 不在首位", () => Z.readZip(rawZip([{name: "data/a.json", data: "{}"}, {name: "manifest.json", data: "{}"}])).then(() => {}), "E_MANIFEST_FIRST");
  await expectErr("manifest 被压缩", () => Z.readZip(rawZip([{name: "manifest.json", data: "{}", method: 8}])).then(() => {}), "E_MANIFEST_FIRST");
  await expectErr("加密条目", () => Z.readZip(rawZip([{name: "manifest.json", data: "{}", flags: 0x0801}])).then(() => {}), "E_ENCRYPTED");
  await expectErr("不支持的压缩法", () => Z.readZip(rawZip([{name: "manifest.json", data: "{}"}, {name: "a", data: "x", method: 12}])).then(() => {}), "E_METHOD");
  await expectErr("空 zip", () => Z.readZip(rawZip([])).then(() => {}), "E_EMPTY");
  await expectErr("非 zip 字节", () => Z.readZip(bytes("this is definitely not a zip file at all")).then(() => {}), "E_NOT_ZIP");
  await expectErr("zip64 标记", () => Z.readZip(rawZip([{name: "manifest.json", data: "{}"}],
    eo => { eo.writeUInt32LE(0xFFFFFFFF, 16); })).then(() => {}), "E_ZIP64");
  await expectErr("分卷 zip", () => Z.readZip(rawZip([{name: "manifest.json", data: "{}"}],
    eo => { eo.writeUInt16LE(1, 4); })).then(() => {}), "E_MULTIDISK");
  await expectErr("缺条目名", () => Z.openZip(rawZip([{name: "manifest.json", data: "{}"}])).extract("nope"), "E_NO_ENTRY");
  /* 单文件声明超 8MB → 打开即拒 */
  await expectErr("单文件声明超 8MB", () => Z.readZip(rawZip([{name: "manifest.json", data: "{}"},
    {name: "big.bin", data: "", usize: M.LIMITS.FILE_BYTES + 1, csize: 0}])).then(() => {}), "E_FILE_TOO_LARGE");
  /* 整包超 20MB → 打开即拒 */
  await expectErr("整包超 20MB", () => Z.readZip(new Uint8Array(M.LIMITS.PACK_BYTES + 1)).then(() => {}), "E_PACK_TOO_LARGE");
  /* store 条目 csize≠usize → 损坏 */
  await expectErr("store 大小自相矛盾", () => Z.readZip(rawZip([{name: "manifest.json", data: "{}"},
    {name: "a", data: "xy", usize: 3}])).then(() => {}), "E_CORRUPT");

  /* ============ 10. 读端契约：requireManifestFirst 可关（M4 预览用） ============ */
  const loose = Z.openZip(rawZip([{name: "data/a.json", data: "{}"}]), {requireManifestFirst: false});
  eq("关掉首条目要求后可开", loose.entries.length, 1);
  eq("关掉后 manifestFirstStored=false", loose.manifestFirstStored, false);

  console.log("\n" + pass + " passed, " + fail + " failed");
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error("UNCAUGHT", e); process.exit(1); });
