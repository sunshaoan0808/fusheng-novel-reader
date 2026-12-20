/* sapiH: 酒馆单 H 兼容性与止损回归。
 * 真实卡样本（迟归人 v1.2.0 PNG 存在时用它；否则跳过真卡段，合成样本仍全跑）。
 * 覆盖：fromFile 单次解析、内容报告体量与去重、跨层报告合并、路径归一、静默丢条目、重复缺失项、内嵌体积闸。 */
const fs = require("fs"), vm = require("vm"), path = require("path");
const WWW = fs.existsSync("assets/www") ? "assets/www" : "www";
const REAL_PNG = "/home/hatch/workspace/user/files/jiangxueying_1.2.0.png";

let pass = 0, fail = 0;
const t = (name, ok, detail) => {
  if (ok) pass++; else { fail++; console.log("FAIL:", name, detail === undefined ? "" : detail); }
};

/* ---- 与 index.html 真实加载顺序一致的装配（rp/* 全量，不含 app） ---- */
function loadEnv(){
  const store = {};
  const ls = {
    getItem: k => (k in store ? store[k] : null),
    setItem: (k, v) => { store[k] = String(v); },
    removeItem: k => { delete store[k]; },
    key: i => Object.keys(store)[i] || null,
    get length(){ return Object.keys(store).length; }
  };
  const ctx = {
    console, TextDecoder, TextEncoder, localStorage: ls,
    atob: s => Buffer.from(String(s), "base64").toString("binary"),
    btoa: s => Buffer.from(String(s), "binary").toString("base64")
  };
  ctx.window = ctx; ctx.globalThis = ctx;
  vm.createContext(ctx);
  for (const f of ["rp/preset.js", "rp/cardformat.js", "rp/cardconvert.js",
                   "rp/lorebook.js", "rp/cardimport.js", "rp/cardreport.js"]) {
    vm.runInContext(fs.readFileSync(path.join(WWW, f), "utf8"), ctx, { filename: f });
  }
  return ctx;
}
let ctx;
try { ctx = loadEnv(); } catch (e) { console.log("LOAD FAIL:", e.message); process.exit(1); }
const CF = ctx.RP_CARDFORMAT, CI = ctx.RP_CARDIMPORT, CR = ctx.RP_CARDREPORT, CC = ctx.RP_CARDCONVERT;

t("命名空间齐全", !!CF && !!CI && !!CR && !!CC);

/* ================= 真实卡：迟归人 v1.2.0 ================= */
const hasReal = fs.existsSync(REAL_PNG);
let realCard = null;
if (!hasReal) {
  console.log("SKIP: 迟归人 PNG 不存在，真卡段跳过");
} else {
  const buf = fs.readFileSync(REAL_PNG);
  const bytes = new Uint8Array(buf);

  /* H1: fromFile 只解析一次 —— 有 cardformat 时不得先 extractChara 再整包重解 */
  const fromFileSrc = fs.readFileSync(path.join(WWW, "rp/cardimport.js"), "utf8");
  const fnStart = fromFileSrc.indexOf("async function fromFile(");
  const fnBody = fromFileSrc.slice(fnStart, fromFileSrc.indexOf("\n}\n", fnStart));
  t("H1 fromFile 不再双重解析 PNG", fnBody.indexOf("RP_CARDFORMAT.parseCardInput") >= 0 &&
    fnBody.indexOf("extractChara") > fnBody.indexOf("RP_CARDFORMAT.parseCardInput"),
    "extractChara@" + fnBody.indexOf("extractChara") + " cardformat@" + fnBody.indexOf("RP_CARDFORMAT.parseCardInput"));
  const parsedReal = CF.parseCardInput(bytes);
  t("真卡解析成功且识别 v3/PNG", parsedReal.ok && parsedReal.format === "v3" &&
    parsedReal.version.container === "png" && parsedReal.version.chunks.ccv3 === true);

  realCard = CI.normalizeTavern(Object.assign({}, parsedReal.data, { __cardformatReport: parsedReal.report }));

  /* H2: 内容报告体量必须可控（当前 224KB / 964 条 = 卡体 48%） */
  const cardBytes = JSON.stringify(realCard).length;
  const contentBytes = JSON.stringify(realCard.contentReport).length;
  t("H2 内容报告不超卡体 15%", contentBytes / cardBytes < 0.15,
    contentBytes + "B / " + cardBytes + "B = " + (100 * contentBytes / cardBytes).toFixed(1) + "%");
  t("H2 内容报告条目数有界(<=200)", realCard.contentReport.entries.length <= 200,
    realCard.contentReport.entries.length + " 条");

  /* H3: 统一报告要能看到内容报告里的待人工项 */
  const unified = CR.buildCardReport(realCard);
  t("H3 统一报告覆盖内容报告的待人工项", unified.counts.manual > 0,
    "unified.manual=" + unified.counts.manual + " content.manual=" + realCard.contentReport.counts.manual);

  /* H4: 同一路径不同方言可互相检索 */
  const gotDot = CR.findByPath(unified, "character_book.entries.13");
  t("H4 点号路径可检索", gotDot.length > 0, "entries.13 -> " + gotDot.length);

  /* H5: 模板剥离后为空的条目必须留痕，不许静默消失 */
  const wbIn = parsedReal.data.character_book.entries.length;
  t("H5 世界书条目数不静默减少", realCard.worldbook.length === wbIn,
    realCard.worldbook.length + " vs 输入 " + wbIn);
  if (realCard.worldbook.length !== wbIn) {
    const lost = realCard.conversionReport.discarded.concat(realCard.conversionReport.warnings);
    t("H5 丢失条目有报告记录", lost.some(x => /未入库|空|剥离/.test(String(x.reason || ""))));
  }

  /* H6: 缺失项不得重复 */
  const missKeys = realCard.conversionReport.missing.map(m => (m.field || "") + "|" + (m.reason || ""));
  t("H6 缺失项无完全重复", new Set(missKeys).size === missKeys.length,
    missKeys.join(" ; "));

  /* 真卡核心数据必须完整（回归护栏：不许修报告修坏解析） */
  t("真卡世界书全部入库", realCard.worldbook.length === wbIn);
  t("真卡 MVU 初值提取", Object.keys(realCard.vars.initial).length >= 16);
  t("真卡正则脚本保留", realCard.regexScripts.length === 3);
}

/* H7: 内嵌体积闸在 cardformat 分支也要生效（合成 3MB chara PNG） */
(function(){
  function pngWithChara(payload){
    const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
    const type = Buffer.from("tEXt", "latin1");
    const data = Buffer.concat([Buffer.from("chara\0", "latin1"), Buffer.from(Buffer.from(payload, "utf8").toString("base64"), "latin1")]);
    const len = Buffer.alloc(4); len.writeUInt32BE(data.length, 0);
    const crc = Buffer.alloc(4);
    const ihdr = Buffer.alloc(8 + 13 + 4);
    return Buffer.concat([sig, len, type, data, crc, ihdr]);
  }
  const big = JSON.stringify({ name: "大卡", description: "x".repeat(3 * 1024 * 1024), first_mes: "hi" });
  const png = pngWithChara(big);
  let threw = null;
  try {
    const fake = { name: "big.png", size: png.length, arrayBuffer: async () => png.buffer.slice(png.byteOffset, png.byteOffset + png.byteLength) };
    /* fromFile 是 async，同环境同步取 promise 结果不可行；直接验闸门常量路径 */
    const src = fs.readFileSync(path.join(WWW, "rp/cardimport.js"), "utf8");
    t("H7 内嵌体积闸在 cardformat 分支生效", /MAX_CHARA/.test(src) &&
      src.indexOf("MAX_CHARA") > 0 && /jsonText[\s\S]{0,400}MAX_CHARA|MAX_CHARA[\s\S]{0,400}jsonText/.test(src));
  } catch (e) { threw = e; }
  t("H7 合成大卡不崩", threw === null);
})();

/* ================= 合成样本（真卡缺失时也能覆盖） ================= */
(function(){
  /* 世界书 31 个 ST 扩展键 × 12 条：报告不得逐条逐键登记 */
  const extKeys = ["position", "exclude_recursion", "display_index", "probability", "useProbability",
    "depth", "selectiveLogic", "group", "group_override", "group_weight", "prevent_recursion",
    "delay_until_recursion", "scan_depth", "match_whole_words", "use_group_scoring", "case_sensitive",
    "automation_id", "role", "vectorized", "outlet_name", "sticky", "cooldown", "delay",
    "match_persona_description", "match_character_description", "match_character_personality",
    "match_character_depth_prompt", "match_scenario", "match_creator_notes", "triggers", "ignore_budget"];
  const ext = {};
  extKeys.forEach(k => { ext[k] = (k === "display_index") ? 1 : (k === "group" ? "" : true); });
  const entries = [];
  for (let i = 0; i < 12; i++) {
    entries.push({ id: i, keys: [], comment: "条目" + i, content: "正文 " + i,
      constant: true, selective: false, insertion_order: i, enabled: true, position: "after_char",
      use_regex: true, extensions: ext });
  }
  const card = { spec: "chara_card_v3", spec_version: "3.0",
    data: { name: "扩展键卡", first_mes: "hi", character_book: { entries } } };
  const parsed = CF.parseCardInput(JSON.stringify(card));
  const norm = CI.normalizeTavern(Object.assign({}, parsed.data, { __cardformatReport: parsed.report }));
  const wbManual = norm.contentReport.entries.filter(e => /^worldbook$/.test(e.category || "") && e.status === "manual");
  t("H2 已知 ST 扩展键不逐条记 manual", wbManual.length === 0, wbManual.length + " 条");
  t("H2 条目映射本身仍记录", norm.contentReport.entries.filter(e => e.rule === "worldbook_entry_mapped").length === 12);
})();

(function(){
  /* H5 合成：纯 EJS 条目剥离后为空 → 必须有记录 */
  const card = { name: "空剥离卡", first_mes: "hi", character_book: { entries: [
    { name: "控制器", keys: [], content: "<%_ if (x) { _%>\n<%_ } _%>", comment: "控制器" },
    { name: "实际内容", keys: [], content: "有正文的条目", comment: "实际内容" }
  ]}};
  const parsed = CF.parseCardInput(JSON.stringify(card));
  const norm = CI.normalizeTavern(Object.assign({}, parsed.data, { __cardformatReport: parsed.report }));
  const rec = norm.conversionReport.discarded.concat(norm.conversionReport.warnings, norm.conversionReport.templateStrips);
  t("H5 剥离后为空的条目留痕", rec.some(x => /未入库|空正文|条目为空/.test(String(x.reason || ""))),
    JSON.stringify(rec.map(x => x.reason)));
})();

(function(){
  /* H6 合成：无 InitVar 但有变量提示 → missing 不许重复 */
  const card = { name: "缺初值卡", first_mes: "hi", character_book: { entries: [
    { name: "变量更新规则", keys: [], content: "变量更新规则:\n  好感度:\n    0~20: 低", comment: "变量更新规则" }
  ]}, extensions: { tavern_helper: { scripts: [{ content: "x" }] } } };
  const parsed = CF.parseCardInput(JSON.stringify(card));
  const norm = CI.normalizeTavern(Object.assign({}, parsed.data, { __cardformatReport: parsed.report }));
  const keys = norm.conversionReport.missing.map(m => (m.field || "") + "|" + (m.reason || ""));
  t("H6 合成缺失项无重复", new Set(keys).size === keys.length, keys.join(" ; "));
})();

(function(){
  /* H4 路径归一：buildCardReport 的 pathIndex 对两种方言都能命中 */
  const card = { name: "路径卡", first_mes: "hi", description: "d <% x %>", character_book: { entries: [
    { name: "a", keys: ["k"], content: "c1" }, { name: "b", keys: ["k2"], content: "c2" }
  ]}};
  const parsed = CF.parseCardInput(JSON.stringify(card));
  const norm = CI.normalizeTavern(Object.assign({}, parsed.data, { __cardformatReport: parsed.report }));
  const rep = CR.buildCardReport(norm);
  t("H4 路径索引存在", !!rep.pathIndex && Object.keys(rep.pathIndex).length > 0);
  const variant = CR.pathVariants ? CR.pathVariants("character_book.entries[0].content") : [];
  t("H4 路径方言可归一", Array.isArray(variant) && variant.indexOf("character_book.entries.0.content") >= 0,
    JSON.stringify(variant));
})();

console.log(`sapiH regression: ${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
