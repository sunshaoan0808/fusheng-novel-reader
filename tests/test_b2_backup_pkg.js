/* B2 包格式与校验 (2026-12-13)
 * 验收：往返一致（中文分域 JSON）；篡改数据区/ manifest 各一例校验失败；
 * schema+1 拒绝；空包/截断包报错不崩；STORED 回退往返；includes 透传；
 * 校验层零写入（不调用任何写入回调）；无 crypto.subtle 时明确报错。
 * 零依赖：Node 24 直接 require（CompressionStream/crypto.subtle 原生可用）。 */
"use strict";
const fs = require("fs");
const vm = require("vm");
const WWW = fs.existsSync("assets/www") ? "assets/www" : "www";
const P = require(process.cwd() + "/" + WWW + "/rp/backup_pkg.js");
let pass = 0, fail = 0;
const t = (n, c) => { c ? pass++ : (fail++, console.log("FAIL:", n)); };
const err = async (fn, code) => {
  try { await fn(); return ""; }
  catch (e) { return code ? ((e && e.code) === code ? "code:" + code : "code:" + (e && e.code)) : "thrown"; }
};
const J = v => JSON.stringify(v);

/* CRC32 表（测试侧自备，用于把篡改后的字节重新盖章——证明抓的是哈希/digest 而不是只靠 CRC） */
const CRCT = (() => {
  const a = [];
  for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; a[n] = c >>> 0; }
  return a;
})();
const crc32 = b => { let c = 0xffffffff; for (let i = 0; i < b.length; i++) c = CRCT[(c ^ b[i]) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
const u16 = (b, o) => (b[o] | (b[o + 1] << 8)) >>> 0;
const u32 = (b, o) => ((b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0);
const w32 = (a, o, v) => { a[o] = v & 0xff; a[o + 1] = (v >>> 8) & 0xff; a[o + 2] = (v >>> 16) & 0xff; a[o + 3] = (v >>> 24) & 0xff; };
const enc = s => new TextEncoder().encode(s);

/* 定位条目（本地头 + 中央目录），返回偏移；并按需改写内容 + 重算 CRC（模拟"篡改者知道 CRC 怎么算"） */
function locate(buf, name) {
  const nb = enc(name);
  const sig = enc("PK\x03\x04");
  /* 逐本地头扫描，避免命中中央目录里的同名字段 */
  let off = 0;
  while (off + 30 <= buf.length && u32(buf, off) === 0x04034b50) {
    const nlen = u16(buf, off + 26), elen = u16(buf, off + 28), csize = u32(buf, off + 18);
    const nm = buf.subarray(off + 30, off + 30 + nlen);
    if (nm.length === nb.length && Buffer.from(nm).equals(Buffer.from(nb))) {
      return { local: off, data: off + 30 + nlen + elen, csize, usize: u32(buf, off + 22) };
    }
    off += 30 + nlen + elen + csize;
  }
  return null;
}
function reCrc(buf, loc) {
  const data = buf.subarray(loc.data, loc.data + loc.csize);
  const crc = crc32(data);
  w32(buf, loc.local + 14, crc);
  /* 中央目录同名条目走一遍，把 CRC/csize 同步（否则解压侧读 CD） */
  const eocd = buf.length - 22;
  const cdOff = u32(buf, eocd + 16), total = u16(buf, eocd + 10);
  let o = cdOff;
  for (let i = 0; i < total; i++) {
    const nlen = u16(buf, o + 28), elen = u16(buf, o + 30), clen = u16(buf, o + 32);
    const nm = buf.subarray(o + 46, o + 46 + nlen);
    const same = nm.length === enc(nameAt(buf, loc)).length && Buffer.from(nm).equals(Buffer.from(enc(nameAt(buf, loc))));
    if (same) w32(buf, o + 16, crc);
    o += 46 + nlen + elen + clen;
  }
  return buf;
}
function nameAt(buf, loc) {
  const nlen = u16(buf, loc.local + 26);
  return new TextDecoder().decode(buf.subarray(loc.local + 30, loc.local + 30 + nlen));
}

/* ---------- 夹具 ---------- */
const CHATS = { id: "chats", schema: 1, keys: {
  "nd_chat_hlm_Lindaiyu": [{ role: "user", content: "你好，黛玉。" }, { role: "assistant", content: "【帘外】风起了。" }],
  "nd_chat_hlm_Baoyu": [{ role: "user", content: "今天读什么书？" }]
}, meta: null };
const MEM = { id: "memories", schema: 1, keys: { "nd_mem2_hlm_Lindaiyu": { short: ["喜欢落花", "怕冷"], facts: [{ id: "f1", text: "住在潇湘馆" }] } } };
/* 足够大的重复文本，确保 deflate 真命中（小 JSON 压缩后更大 → 按设计 STORED） */
const BIG = { id: "chats", schema: 1, keys: { "nd_chat_big": Array.from({ length: 300 }, (_, i) => ({ role: i % 2 ? "assistant" : "user", content: "第" + i + "句：帘外雨潺潺，春意阑珊，罗衾不耐五更寒。" })) } };
const FILES = [
  { path: "data/chats.json", text: J(CHATS) },
  { path: "data/memories.json", text: J(MEM) },
  { path: "blobs/abc123.bin", bytes: new Uint8Array([0, 1, 2, 3, 0xff, 0xfe]) }
];
const plan = (opts) => P.packBackup({ files: FILES, includes: { apiKeys: true, privateMemory: false, uploads: false }, counts: { chats: 2, memories: 1 } }, opts || {});

let ZIP = null, V = null, U = null;

(async () => {
  /* ---------- 打包 ---------- */
  ZIP = await plan();
  t("B2: packBackup 返回 Uint8Array", ZIP instanceof Uint8Array && ZIP.length > 100);
  t("B2: zip 本地头签名 PK\\x03\\x04", ZIP[0] === 0x50 && ZIP[1] === 0x4b && ZIP[2] === 3 && ZIP[3] === 4);
  t("B2: zip 尾签名 PK\\x05\\x06", ZIP[ZIP.length - 22] === 0x50 && ZIP[ZIP.length - 21] === 0x4b && ZIP[ZIP.length - 20] === 5 && ZIP[ZIP.length - 19] === 6);

  V = await P.verifyBackup(ZIP);
  t("B2: verify 通过且回 schema=1", V.ok === true && V.schema === 1);
  t("B2: entries 含 manifest 声明的 3 个文件", V.entries.length === 3
    && V.entries.map(e => e.path).join(",") === "blobs/abc123.bin,data/chats.json,data/memories.json");
  t("B2: 逐文件 sha256 为 64 位小写 hex", V.entries.every(e => /^[0-9a-f]{64}$/.test(e.sha256)));
  const m = V.manifest;
  t("B2: manifest 最小字段齐全", m.app === "fusheng" && m.kind === "backup" && m.schema === 1
    && typeof m.appVersion === "string" && /^\d{4}-\d{2}-\d{2}T/.test(m.createdAt)
    && m.counts.chats === 2 && m.bytes.total > 0 && Array.isArray(m.entries) && m.entries.length === 3);
  t("B2: bytes 三段自洽", m.bytes.data + m.bytes.blobs === m.bytes.total
    && m.bytes.blobs === V.entries.find(e => e.path.startsWith("blobs/")).bytes
    && m.bytes.total === V.entries.reduce((n, e) => n + e.bytes, 0));
  t("B2: manifestDigest 为 64 位 hex 且不含自身条目", /^[0-9a-f]{64}$/.test(m.manifestDigest)
    && !m.entries.some(e => e.path === "manifest.json"));

  /* ---------- 解包往返 ---------- */
  U = await P.unpackBackup(ZIP);
  t("B2: 往返域键值一致（中文）", J(U.domains.chats.keys) === J(CHATS.keys));
  t("B2: 往返记忆域一致", J(U.domains.memories.keys) === J(MEM.keys));
  t("B2: blobs 按路径返回字节", U.blobs["blobs/abc123.bin"] instanceof Uint8Array
    && Buffer.from(U.blobs["blobs/abc123.bin"]).toString("hex") === "00010203fffe");
  t("B2: 域计数与 keys 数一致", U.domains.chats.count === 2 && U.domains.memories.count === 1);
  t("B2: files 列表与 manifest 一致", U.files.join(",") === V.entries.map(e => e.path).join(","));
  t("B2: includes 标记透传", U.includes.apiKeys === true && U.includes.privateMemory === false && U.includes.uploads === false);

  /* ---------- 压缩路径 ---------- */
  const bigFiles = [{ path: "data/chats.json", text: J(BIG) }];
  const zDef = await P.packBackup({ files: bigFiles });
  const vDef = await P.verifyBackup(zDef);
  t("B2: 大 JSON 走 deflate（压缩后明显变小）", vDef.zip.deflated === 1 && vDef.zip.stored === 0
    && zDef.length < J(BIG).length / 3);
  const uDef = await P.unpackBackup(zDef);
  t("B2: deflate 路径往返一致", J(uDef.domains.chats.keys) === J(BIG.keys));
  t("B2: blobs/* 恒 STORED（不二次压缩）", V.entries.find(e => e.path.startsWith("blobs/")).method === 0);

  /* ---------- STORED 强制回退 ---------- */
  const zStored = await plan({ compress: "stored" });
  const vStored = await P.verifyBackup(zStored);
  t("B2: 强制 STORED 全部 method=0", vStored.zip.stored === 3 && vStored.zip.deflated === 0);
  const uStored = await P.unpackBackup(zStored);
  t("B2: STORED 路径往返一致（含中文）", J(uStored.domains.chats.keys) === J(CHATS.keys));
  t("B2: STORED 包体大于 deflate 包体（大数据）",
    (await P.packBackup({ files: bigFiles }, { compress: "stored" })).length > zDef.length);
  t("B2: 未知 compress 选项报错", (await err(() => P.packBackup({ files: FILES }, { compress: "zstd" }), "badopt")) === "code:badopt");

  /* ---------- 篡改：数据区（STORED 包，CRC 也重算 → 证明抓的是 SHA-256 而不是只靠 CRC） ---------- */
  const STORED = await plan({ compress: "stored" });
  const z1 = STORED.slice(); const loc1 = locate(z1, "data/chats.json");
  t("B2: 能定位 data/chats.json 本地头", !!loc1 && loc1.csize === loc1.usize);
  z1[loc1.data + 5] ^= 0x01; reCrc(z1, loc1);
  const c1 = await err(() => P.verifyBackup(z1), "sha");
  t("B2: 篡改数据区（CRC 已同步）→ verify 抓 sha", c1 === "code:sha");
  t("B2: 篡改数据区 → unpack 亦拒绝", (await err(() => P.unpackBackup(z1))) !== "");
  t("B2: 篡改 deflate 流且不改 CRC → 报错不崩", await (async () => {
    const z = ZIP.slice(); const l = locate(z, "data/chats.json");
    if (l.csize === l.usize) return true;            /* 若未被压缩则跳过（该夹具恒压缩） */
    z[l.data + 3] ^= 0xff;
    return (await err(() => P.verifyBackup(z))) !== "";
  })());

  /* ---------- 篡改：manifest（digest 路径） ---------- */
  const z2 = ZIP.slice(); const loc2 = locate(z2, "manifest.json");
  const mTxt = new TextDecoder().decode(z2.subarray(loc2.data, loc2.data + loc2.csize));
  const at = mTxt.indexOf('"manifestDigest":"') + '"manifestDigest":"'.length;
  t("B2: manifest 里能定位 manifestDigest", at > 20 && loc2.usize === loc2.csize);
  z2[loc2.data + at] = z2[loc2.data + at] === 0x61 ? 0x62 : 0x61;   /* a<->b，JSON 仍合法 */
  reCrc(z2, loc2);
  t("B2: 篡改 manifestDigest → verify 失败（digest）", (await err(() => P.verifyBackup(z2), "digest")) === "code:digest");

  /* ---------- schema 版本 ---------- */
  const z3 = ZIP.slice(); const loc3 = locate(z3, "manifest.json");
  const txt3 = new TextDecoder().decode(z3.subarray(loc3.data, loc3.data + loc3.csize));
  const s3 = txt3.indexOf('"schema":1') + '"schema":'.length;
  t("B2: manifest 里能定位 schema", s3 > 0);
  z3[loc3.data + s3] = 0x32;   /* 1 -> 2 */
  reCrc(z3, loc3);
  t("B2: schema+1 拒绝且 code=schema", (await err(() => P.verifyBackup(z3), "schema")) === "code:schema");
  t("B2: schema 非法值（0）拒绝", await (async () => {
    const z = ZIP.slice(); const l = locate(z, "manifest.json");
    const tx = new TextDecoder().decode(z.subarray(l.data, l.data + l.csize));
    z[l.data + tx.indexOf('"schema":1') + '"schema":'.length] = 0x30; reCrc(z, l);
    return (await err(() => P.verifyBackup(z), "schema")) === "code:schema";
  })());

  /* ---------- 空包 / 截断包：报错不崩 ---------- */
  t("B2: 空 Uint8Array → empty", (await err(() => P.verifyBackup(new Uint8Array(0)), "empty")) === "code:empty");
  t("B2: null 输入 → 报错不崩", (await err(() => P.verifyBackup(null))) !== "" && (await err(() => P.unpackBackup(undefined))) !== "");
  t("B2: 短字节（<22）→ truncated", (await err(() => P.verifyBackup(enc("PK\x03\x04")), "truncated")) === "code:truncated");
  t("B2: EOCD 被截（尾部丢 10 字节）→ 退回本地头仍可校验", await (async () => {
    const v = await P.verifyBackup(ZIP.slice(0, ZIP.length - 10));
    return v.ok === true && v.entries.length === 3;
  })());
  t("B2: 数据区被截（减半）→ 报错不崩", (await err(() => P.verifyBackup(ZIP.slice(0, Math.floor(ZIP.length / 2))))) !== "");
  t("B2: 头部损坏（改首字节）→ 报错", await (async () => {
    const z = ZIP.slice(); z[0] = 0x00;
    return (await err(() => P.verifyBackup(z))) !== "";
  })());
  t("B2: 解压上限可注入（maxEntryBytes=8）→ toolarge", (await err(() => P.verifyBackup(ZIP, { maxEntryBytes: 8 }), "toolarge")) === "code:toolarge");

  /* ---------- 校验层零写入 ---------- */
  let writes = 0, domainsWrite = 0;
  const hook = { write: () => { writes++; }, onDomain: () => { domainsWrite++; }, storage: { setItem: () => { writes++; } } };
  await P.verifyBackup(ZIP, hook);
  await P.unpackBackup(ZIP, hook).catch(() => { });
  t("B2: 校验/解包不调用任何写入回调", writes === 0 && domainsWrite === 0);
  let wroteOnFail = 0;
  const bad = ZIP.slice(); const bl = locate(bad, "data/chats.json"); bad[bl.data + 5] ^= 0x01; reCrc(bad, bl);
  await P.verifyBackup(bad, { write: () => { wroteOnFail++; } }).catch(() => { });
  t("B2: 校验失败时零写入回调", wroteOnFail === 0);

  /* ---------- 入参守卫 ---------- */
  t("B2: 空文件列表报错（empty）", (await err(() => P.packBackup({ files: [] }), "empty")) === "code:empty");
  t("B2: null 采集结果报错（badinput）", (await err(() => P.packBackup(null), "badinput")) === "code:badinput");
  t("B2: 重复路径报错", (await err(() => P.packBackup({ files: [{ path: "data/a.json", text: "{}" }, { path: "data/a.json", text: "{}" }] }), "dup")) === "code:dup");
  t("B2: 绝对/上跳路径报错", (await err(() => P.packBackup({ files: [{ path: "../evil.json", text: "{}" }] }), "badpath")) === "code:badpath"
    && (await err(() => P.packBackup({ files: [{ path: "/etc/passwd", text: "x" }] }), "badpath")) === "code:badpath");
  t("B2: 不允许伪装 manifest.json", (await err(() => P.packBackup({ files: [{ path: "manifest.json", text: "{}" }] }), "badpath")) === "code:badpath");

  /* ---------- 元信息透传 / Blob ---------- */
  const zMeta = await P.packBackup({ files: FILES }, { appVersion: "v42 / test", createdAt: "2026-12-13T22:30:00.000Z", base: "bk-1", device: { model: "P7", webview: "120" } });
  const vMeta = await P.verifyBackup(zMeta);
  t("B2: appVersion/createdAt/base 透传", vMeta.manifest.appVersion === "v42 / test"
    && vMeta.manifest.createdAt === "2026-12-13T22:30:00.000Z" && vMeta.manifest.base === "bk-1"
    && vMeta.manifest.device.model === "P7");
  t("B2: 缺省 includes 全 false 且默认 base=null", await (async () => {
    const v = await P.verifyBackup(await P.packBackup({ files: FILES }));
    return v.manifest.includes.apiKeys === false && v.manifest.includes.privateMemory === false
      && v.manifest.includes.uploads === false && v.manifest.base === null;
  })());
  const blob = await P.packBackup({ files: FILES }, { asBlob: true });
  t("B2: asBlob 返回 application/zip 且字节数一致", typeof Blob !== "undefined" && blob instanceof Blob
    && blob.type === "application/zip" && blob.size > 100);
  const blobOk = await (async () => (await P.verifyBackup(new Uint8Array(await blob.arrayBuffer()))).ok)();
  t("B2: Blob 内容可 verify", blobOk === true);
  t("B2: opts.extraFiles 追加文件", await (async () => {
    const v = await P.verifyBackup(await P.packBackup({ files: FILES }, { extraFiles: [{ path: "data/study.json", text: J({ id: "study", schema: 1, keys: { "nd_study_a": 1 } }) }] }));
    return v.entries.length === 4 && v.entries.some(e => e.path === "data/study.json");
  })());

  /* ---------- B1 集成：collect -> serialize -> pack -> unpack ---------- */
  const BK = require(process.cwd() + "/" + WWW + "/rp/backup.js");
  const SEED = {
    "nd_chat_a": J([{ role: "user", content: "你好" }]),
    "nd_mem2_a": J({ short: ["落花"] }),
    "nd_api_cfg_v1": J({ key: "sk-secret", model: "x" }),
    "nd_saves_a_s1": J({ id: "s1", ts: 1 }),
    "nd_unknown_keep": J({ x: 1 })
  };
  const store = new Map(Object.entries(SEED));
  const storage = {
    get length() { return store.size; }, key: i => Array.from(store.keys())[i] ?? null,
    getItem: k => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, String(v)), removeItem: k => store.delete(k)
  };
  const col = await BK.collect({ storage, store: null });
  const ser = BK.serialize(col);
  const zInt = await P.packBackup(ser);
  const vInt = await P.verifyBackup(zInt);
  const uInt = await P.unpackBackup(zInt);
  t("B2: B1 serialize 结果可直接打包", vInt.ok && vInt.entries.length === ser.files.length);
  t("B2: 集成往返域与键集合一致", J(Object.keys(uInt.domains).sort()) === J(Object.keys(col.domains).sort())
    && J(uInt.domains.chats.keys) === J(col.domains.chats.keys));
  t("B2: 默认剥 Key 的处置在包内生效", uInt.domains.config.keys["nd_api_cfg_v1"].key === ""
    && uInt.domains.config.keys["nd_api_cfg_v1"].__redacted === true);
  t("B2: 包内不含明文 secret", Buffer.from(zInt).toString("utf8").indexOf("sk-secret") < 0);
  t("B2: schema 字段与 B1 一致", uInt.schema === BK.SCHEMA && uInt.manifest.schema === BK.SCHEMA);

  /* ---------- 无 WebCrypto：明确报错不静默 ---------- */
  const src = fs.readFileSync(WWW + "/rp/backup_pkg.js", "utf8");
  const noCrypto = (() => {
    const sb = { console, Promise, Uint8Array, ArrayBuffer, Object, Array, String, Number, Math, JSON, Date, isFinite,
      Error, TextEncoder, TextDecoder, Blob, CompressionStream, DecompressionStream, module: undefined, window: null };
    sb.globalThis = sb;
    const ctx = vm.createContext(sb);
    vm.runInContext(src, ctx, { filename: "backup_pkg.js" });
    return ctx;
  })();
  const pNo = vm.runInContext("RP_BACKUP_PKG.packBackup({files:[{path:'data/x.json',text:'{}'}]})", noCrypto);
  t("B2: 无 crypto.subtle → 明确报 nocrypto", (await err(() => pNo, "nocrypto")) === "code:nocrypto");

  console.log("b2_backup_pkg: " + pass + " pass, " + fail + " fail");
  process.exit(fail ? 1 : 0);
})().catch(e => { console.log("FATAL:", (e && e.stack) || e); process.exit(1); });
