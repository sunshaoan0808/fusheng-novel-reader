/* sapiA: 酒馆卡输入格式 V1/V2/V3/CHARX、字段冲突、版本诊断、统一报告。 */
const fs = require("fs"), vm = require("vm"), zlib = require("zlib"), path = require("path");
const WWW = fs.existsSync("assets/www") ? "assets/www" : "www";
const SRC = fs.readFileSync(WWW + "/rp/cardformat.js", "utf8");
const ctx = {
  console, TextDecoder,
  atob: s => Buffer.from(String(s), "base64").toString("binary"),
  btoa: s => Buffer.from(String(s), "binary").toString("base64")
};
ctx.window = ctx; ctx.globalThis = ctx;
vm.createContext(ctx);
vm.runInContext(SRC + "\n;globalThis.RP_CARDFORMAT=RP_CARDFORMAT;", ctx, {filename: "cardformat.js"});
const CF = ctx.RP_CARDFORMAT;

let pass = 0, fail = 0;
const t = (name, ok, detail) => {
  if (ok) pass++; else { fail++; console.log("FAIL:", name, detail === undefined ? "" : detail); }
};
const fixture = name => fs.readFileSync(path.join("tests/fixtures/cardinput", name), "utf8");
const HEX = h => Buffer.from(h.replace(/\s+/g, ""), "hex");

function minPng(chunks){
  const sig = Buffer.from([137,80,78,71,13,10,26,10]);
  const parts = [sig];
  for (const [kw, text] of chunks) {
    const kwBuf = Buffer.from(kw, "latin1");
    const txtBuf = Buffer.from(text, "latin1");
    const data = Buffer.concat([kwBuf, Buffer.from([0]), txtBuf]);
    const len = Buffer.alloc(4); len.writeUInt32BE(data.length, 0);
    const type = Buffer.from("tEXt", "latin1");
    const crc = Buffer.alloc(4);
    parts.push(len, type, data, crc);
  }
  const iendLen = Buffer.alloc(4), iendType = Buffer.from("IEND", "latin1"), crc2 = Buffer.alloc(4);
  parts.push(iendLen, iendType, crc2);
  return Buffer.concat(parts);
}

/* 极简 ZIP 构造：stored / deflate */
function crc32(buf){
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i];
    for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
  }
  return (c ^ 0xffffffff) >>> 0;
}
function makeZip(entries){
  const locals = [], centrals = [];
  let offset = 0;
  for (const e of entries) {
    const nameBuf = Buffer.from(e.name, "utf8");
    const raw = Buffer.from(e.data);
    const comp = e.deflate ? zlib.deflateRawSync(raw) : raw;
    const crc = crc32(raw);
    const lh = Buffer.alloc(30);
    lh.writeUInt32LE(0x04034b50, 0); lh.writeUInt16LE(20, 4);
    lh.writeUInt16LE(0x0800, 6); lh.writeUInt16LE(e.deflate ? 8 : 0, 8);
    lh.writeUInt32LE(crc, 14); lh.writeUInt32LE(comp.length, 18); lh.writeUInt32LE(raw.length, 22);
    lh.writeUInt16LE(nameBuf.length, 26);
    locals.push(lh, nameBuf, comp);
    const ch = Buffer.alloc(46);
    ch.writeUInt32LE(0x02014b50, 0); ch.writeUInt16LE(20, 4); ch.writeUInt16LE(20, 6);
    ch.writeUInt16LE(0x0800, 8); ch.writeUInt16LE(e.deflate ? 8 : 0, 10);
    ch.writeUInt32LE(crc, 16); ch.writeUInt32LE(comp.length, 20); ch.writeUInt32LE(raw.length, 24);
    ch.writeUInt16LE(nameBuf.length, 28); ch.writeUInt32LE(offset, 42);
    centrals.push(ch, nameBuf);
    offset += 30 + nameBuf.length + comp.length;
  }
  const cd = Buffer.concat(centrals);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0); eocd.writeUInt16LE(entries.length, 8); eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(cd.length, 12); eocd.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, cd, eocd]);
}

const VALID_STATUS = new Set(["converted", "degraded", "stripped", "rejected", "manual"]);
function checkReportShape(r){
  return r && r.version === 2 && VALID_STATUS.has(r.status) && Array.isArray(r.entries) &&
    r.entries.every(e => VALID_STATUS.has(e.status) && typeof e.path === "string" && typeof e.source === "string" && typeof e.reason === "string") &&
    r.counts && Object.keys(r.counts).every(k => VALID_STATUS.has(k)) &&
    [...VALID_STATUS].every(k => r.counts[k] === r.entries.filter(e => e.status === k).length);
}

/* ---- V1 ---- */
const r1 = CF.parseCardInput(fixture("v1.json"));
t("V1 format", r1.ok && r1.format === "v1", r1.format);
t("V1 version detected", r1.version && r1.version.detected === "v1", r1.version);
t("V1 data keep fields", r1.data.name === "V1旧卡" && r1.data.first_mes === "你好 V1");
t("V1 report shape", checkReportShape(r1.report));
t("V1 report converted", r1.report.status === "converted", r1.report.status);
t("V1 unknown field reported", r1.report.entries.some(e => e.path === "unknown_legacy" && /未知/.test(e.reason)));

/* ---- V2 ---- */
const r2 = CF.parseCardInput(fixture("v2.json"));
t("V2 format", r2.ok && r2.format === "v2", r2.format);
t("V2 spec marker", r2.data.spec === "chara_card_v2" && r2.data.spec_version === "2.0");
t("V2 data authoritative", r2.data.name === "V2标准卡");
t("V2 report shape", checkReportShape(r2.report));
t("V2 converted", r2.report.status === "converted", r2.report.status);

/* ---- V3 ---- */
const r3 = CF.parseCardInput(fixture("v3.json"));
t("V3 format", r3.ok && r3.format === "v3", r3.format);
t("V3 keeps depth/assets/group greetings", r3.data.depth_prompt.prompt === "深层提示" &&
  r3.data.assets[0].uri === "embedded://avatar.png" && r3.data.group_only_greetings[0] === "群开场");
t("V3 report shape", checkReportShape(r3.report));

/* ---- 版本诊断 ---- */
const unmarked = CF.parseCardInput({data: {name: "无标记", description: "d"}});
t("V2无spec标记降级", unmarked.ok && unmarked.format === "v2" && unmarked.report.status === "degraded" &&
  unmarked.report.entries.some(e => /spec/.test(e.reason)));
const mismatch = CF.parseCardInput({spec: "chara_card_v2", spec_version: "3.0", data: {name: "错版本"}});
t("spec/version 冲突诊断", mismatch.ok && mismatch.report.status === "manual" &&
  mismatch.report.entries.some(e => e.status === "manual" && /版本/.test(e.reason)));
const mismatch2 = CF.parseCardInput({spec: "chara_card_v3", spec_version: "2.0", data: {name: "错版本2"}});
t("v3 spec/version 冲突诊断", mismatch2.ok && mismatch2.report.status === "manual");
const invalid = CF.parseCardInput("{bad json");
t("非法输入 rejected 报告", !invalid.ok && invalid.report.status === "rejected" && checkReportShape(invalid.report));
const empty = CF.parseCardInput({});
t("无字段对象 rejected", !empty.ok && empty.report.status === "rejected");

/* ---- 字段冲突规则 ---- */
const cName = CF.parseCardInput({spec: "chara_card_v2", spec_version: "2.0", name: "顶层旧名",
  data: {name: "数据新名", description: "d"}});
t("name 冲突采用 data 并标 manual", cName.ok && cName.data.name === "数据新名" &&
  cName.report.status === "manual" && cName.report.entries.some(e =>
    e.path === "data.name" && e.status === "manual" && /冲突/.test(e.reason) && /data_over_root/.test(e.rule || "")));
const cDesc = CF.parseCardInput({spec: "chara_card_v2", spec_version: "2.0", description: "旧描述",
  data: {name: "甲", description: "新描述"}});
t("非身份字段冲突采用 data 并标 degraded", cDesc.data.description === "新描述" &&
  cDesc.report.status === "degraded" && cDesc.report.entries.some(e =>
    e.path === "data.description" && e.status === "degraded" && /冲突/.test(e.reason)));
const same = CF.parseCardInput({spec: "chara_card_v2", spec_version: "2.0", name: "同名",
  data: {name: "同名", description: "d"}});
t("值相同不报冲突", same.report.status === "converted" &&
  !same.report.entries.some(e => /冲突/.test(e.reason)));
const noName = CF.parseCardInput({name: "", description: "只有描述"});
t("缺 name 降级为未命名", noName.ok && noName.data.name === "未命名" && noName.report.status === "degraded");

/* ---- PNG 双 chunk 优先 ccv3 ---- */
const ccv3 = JSON.stringify({spec: "chara_card_v3", spec_version: "3.0", data: {name: "PNG新", description: "v3"}});
const charaLegacy = JSON.stringify({spec: "chara_card_v2", spec_version: "2.0", data: {name: "PNG旧", description: "v2"}});
const pngBuf = minPng([["chara", Buffer.from(charaLegacy).toString("base64")],
  ["ccv3", Buffer.from(ccv3).toString("base64")]]);
const rp = CF.parseCardInput(pngBuf.buffer.slice(pngBuf.byteOffset, pngBuf.byteOffset + pngBuf.byteLength));
t("PNG 双 chunk 优先 ccv3", rp.ok && rp.format === "v3" && rp.data.name === "PNG新");
t("PNG 双 chunk 版本冲突诊断", rp.report.status === "degraded" &&
  rp.report.entries.some(e => /ccv3.*chara|chara.*ccv3/.test(e.rule || "") || /chara/.test(e.source)));

/* ---- CHARX ---- */
const charxCard = JSON.stringify({spec: "chara_card_v3", spec_version: "3.0", data: {
  name: "CHARX卡", description: "内嵌", depth_prompt: {prompt: "d", role: "system", depth: 1},
  assets: [{type: "icon", uri: "embedded://avatar.png", name: "avatar", ext: "png"},
           {type: "icon", uri: "embedded://missing.png", name: "missing", ext: "png"}]}});
const charxStored = makeZip([
  {name: "card.json", data: Buffer.from(charxCard, "utf8"), deflate: false},
  {name: "avatar.png", data: HEX("89504e470d0a1a0a"), deflate: false}
]);
const rc1 = CF.parseCardInput(charxStored.buffer.slice(charxStored.byteOffset, charxStored.byteOffset + charxStored.byteLength));
t("CHARX stored 解析", rc1.ok && rc1.format === "charx" && rc1.data.name === "CHARX卡", rc1.error || rc1.format);
t("CHARX 资源清单", Array.isArray(rc1.assets) && rc1.assets.some(a => a.path === "avatar.png" && a.size === 8));
t("CHARX 缺资源降级报告", rc1.report.status === "degraded" && rc1.report.entries.some(e =>
  /missing\.png/.test(e.path + e.reason)));
const charxDeflated = makeZip([
  {name: "card.json", data: Buffer.from(charxCard, "utf8"), deflate: true},
  {name: "avatar.png", data: HEX("89504e470d0a1a0a"), deflate: true}
]);
const rc2 = CF.parseCardInput(charxDeflated.buffer.slice(charxDeflated.byteOffset, charxDeflated.byteOffset + charxDeflated.byteLength));
t("CHARX deflate 解析", rc2.ok && rc2.format === "charx" && rc2.data.name === "CHARX卡", rc2.error || rc2.format);
const charxNoCard = makeZip([{name: "readme.txt", data: Buffer.from("x")}]);
const rc3 = CF.parseCardInput(charxNoCard.buffer.slice(charxNoCard.byteOffset, charxNoCard.byteOffset + charxNoCard.byteLength));
t("CHARX 无 card.json rejected", !rc3.ok && rc3.report.status === "rejected");
const charxUnsafe = makeZip([{name: "card.json", data: Buffer.from(charxCard, "utf8")},
  {name: "../evil.txt", data: Buffer.from("x")}]);
const rc4 = CF.parseCardInput(charxUnsafe.buffer.slice(charxUnsafe.byteOffset, charxUnsafe.byteOffset + charxUnsafe.byteLength));
t("CHARX 路径穿越资源 rejected", rc4.report.entries.some(e => e.status === "rejected" && /evil/.test(e.path)));
const badZip = Buffer.from([0x50, 0x4b, 0x03, 0x04, 0, 0, 0, 0, 0, 0]);
const rc5 = CF.parseCardInput(badZip);
t("坏 ZIP rejected", !rc5.ok && rc5.report.status === "rejected");

/* ---- 确定性 / fixture golden ---- */
const a = JSON.stringify(CF.parseCardInput(fixture("v2.json")));
const b = JSON.stringify(CF.parseCardInput(fixture("v2.json")));
t("同一 fixture 输出稳定", a === b);
const goldenPath = "tests/fixtures/cardinput/expected.json";
const snapshot = {
  v1: CF.parseCardInput(fixture("v1.json")),
  v2: CF.parseCardInput(fixture("v2.json")),
  v3: CF.parseCardInput(fixture("v3.json")),
  conflictName: CF.parseCardInput({spec: "chara_card_v2", spec_version: "2.0", name: "顶层旧名", data: {name: "数据新名", description: "d"}})
};
const goldText = JSON.stringify(snapshot, null, 2) + "\n";
if (!fs.existsSync(goldenPath) && process.env.UPDATE_GOLDEN === "1") {
  fs.writeFileSync(goldenPath, goldText);
}
t("fixture golden 稳定匹配", fs.existsSync(goldenPath) && fs.readFileSync(goldenPath, "utf8") === goldText);
t("reportText 可读", typeof CF.reportText(CF.parseCardInput(fixture("v2.json"))) === "string" &&
  /converted|已转换/i.test(CF.reportText(CF.parseCardInput(fixture("v2.json")))));

/* ---- 与现有 cardimport 的接线 ---- */
const ciCtx = {
  console, TextDecoder,
  localStorage: {getItem: () => null, setItem: () => {}, removeItem: () => {}},
  atob: ctx.atob, btoa: ctx.btoa
};
ciCtx.window = ciCtx; ciCtx.globalThis = ciCtx;
vm.createContext(ciCtx);
vm.runInContext(SRC + "\n;globalThis.RP_CARDFORMAT=RP_CARDFORMAT;", ciCtx, {filename: "cardformat.js"});
vm.runInContext(fs.readFileSync(WWW + "/rp/cardimport.js", "utf8"), ciCtx, {filename: "cardimport.js"});
const CI = ciCtx.RP_CARDIMPORT;
t("cardimport 暴露 cardformat 接口", typeof CI.parseCardInput === "function" && typeof CI.normalizeCardInput === "function");
if (typeof CI.parseCardInput === "function") {
  const intg = CI.parseCardInput(fixture("v2.json"));
  const norm = CI.normalizeTavern(intg.data);
  t("接线 V2 规范化到内部卡", norm.name === "V2标准卡" && norm.greeting === "v2开场");
  t("接线报告保留 inputReport", norm.inputReport && norm.inputReport.version === 2);
  const twoChunk = CI.parseCardInput(pngBuf.buffer.slice(pngBuf.byteOffset, pngBuf.byteOffset + pngBuf.byteLength));
  t("接线 PNG ccv3 解析", twoChunk.ok && twoChunk.data.name === "PNG新");
}

console.log(`cardformat: ${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
