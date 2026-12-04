#!/usr/bin/env node
/* 事实账本内核 A/B harness (2026-12-03 试点): 同一份 chunks + 角色名单,
 * 分别跑旧精蒸链 (distillNovel 全套链) 与账本内核 (kernel:"ledger"),
 * 输出四指标对比:
 *   1. 串名标记数: 两边各自的分诊/裁判统计 (旧链 = final.crossnameStripped 条数;
 *      账本 = 入账拒收 rejected_crossname + 合成后 crossnameStripped 条数)
 *   2. 非空字段数: 每人顶层 schema 字段 (不含 4 个计数字段) 非空个数与总和
 *   3. 引文可核率: 账本侧随机抽 30 条已入账事实回其来源块验引文逐字命中;
 *      旧链侧抽字段值里的「」引文 (带 [块号] 引用的回该块验, 无引用的回全书验)
 *   4. 调用数: DISTILL_LLM.chat 实际调用次数 (含裁判/重试)
 *
 * 用法:
 *   node tools/ab_ledger.js --novel 小说.txt --chars 林黛玉,贾宝玉 [--alias alias.json]
 *                           [--limit 12] [--out report.json] [--seed 42]
 *   node tools/ab_ledger.js --chunks chunks.json --chars ... [--stub]
 * 真 LLM 配置 (不硬编码 key): --cfg cfg.json ({"baseUrl","key","model"}) 或环境变量
 *   FUSHENG_LLM_BASE / FUSHENG_LLM_KEY / FUSHENG_LLM_MODEL (注入 App 的
 *   nd_distill_llm 配置位, 走 DISTILL_LLM 现行通道)。
 * --stub: 内置确定性假 LLM (从正文句子机械造事实/档案), 只验流程不验质量。
 * 注意: 旧链 appearanceMin 固定为 1 (与账本的 appearsIn 在场口径对齐),
 * 与生产默认 3 不同, 对比报告里已标注。 */
"use strict";
const fs = require("fs");
const vm = require("vm");
const path = require("path");

function arg(name, dflt) {
  const i = process.argv.indexOf("--" + name);
  return i >= 0 && i + 1 < process.argv.length ? process.argv[i + 1] : dflt;
}
function flag(name) { return process.argv.indexOf("--" + name) >= 0; }

const WWW = fs.existsSync("assets/www") ? "assets/www" : "www";
const rp = f => fs.readFileSync(path.join(WWW, "rp", f), "utf8");

/* 确定性 RNG (抽样可复现) */
function mulberry32(a) {
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function sample(arr, n, rnd) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a.slice(0, n);
}

/* stub LLM: 机械造数, 只验流程。抽取 = 把含角色名的句子做成 behavior 事实
 * (引文 = 整句, 天然逐字命中); 合成/全套 = 回一份引用首句的小档案。 */
function makeStubLLM(getChunks, chars) {
  return { chat: async (msgs) => {
    const sys = (msgs[0] && msgs[0].content) || "";
    const user = (msgs[1] && msgs[1].content) || "";
    if (sys.indexOf("串名复核员") >= 0) {
      const p = JSON.parse(user); const out = {};
      (p.fields || []).forEach(f => { out[f.field] = "ok"; });
      return { content: JSON.stringify(out) };
    }
    if (sys.indexOf("事实抽取器") >= 0) {
      const req = JSON.parse(user);
      const chunk = getChunks().find(c => c.id === req.chunk_id);
      const facts = [];
      if (chunk) {
        const sents = chunk.text.split(/(?<=[。！？])/).map(s => s.trim()).filter(s => s.length >= 6);
        req.characters.forEach(info => {
          const hit = sents.find(s => s.indexOf(info.name) >= 0 || (info.aliases || []).some(a => s.indexOf(a) >= 0));
          if (hit) facts.push({ char: info.name, type: "behavior", statement: info.name + "出场于本块", quote: hit.slice(0, 60) });
        });
      }
      return { content: JSON.stringify(facts) };
    }
    if (sys.indexOf("档案合成器") >= 0) {
      const m = user.match(/事实包: (\S+)/);
      const name = m ? m[1] : chars[0];
      return { content: "## " + name + "\n\n### 基础身份定位\n- **core_identity**: " + name + " (stub 合成)\n" };
    }
    if (sys.indexOf("给定人物列表") >= 0) return { content: "{}" };
    if (sys.indexOf("人物档案蒸馏提示词") >= 0) {
      const req = JSON.parse(user);
      const name = (req.characters || [chars[0]])[0];
      return { content: "## " + name + "\n\n### 基础身份定位\n- **core_identity**: " + name + " (stub 全套)\n" };
    }
    return { content: "{}" };
  } };
}

async function main() {
  const charsArg = arg("chars", "");
  const chars = charsArg.split(/[,，、]/).map(s => s.trim()).filter(Boolean);
  if (!chars.length) { console.error("缺 --chars 角色名单 (逗号分隔)"); process.exit(2); }
  const aliasMap = arg("alias") ? JSON.parse(fs.readFileSync(arg("alias"), "utf8")) : {};
  const limit = parseInt(arg("limit", "0"), 10) || 0;
  const seed = parseInt(arg("seed", "42"), 10) || 42;
  const useStub = flag("stub");

  /* 沙盒与配置注入 */
  const mem = new Map();
  if (!useStub) {
    let cfgObj = {};
    if (arg("cfg")) cfgObj = JSON.parse(fs.readFileSync(arg("cfg"), "utf8"));
    if (process.env.FUSHENG_LLM_BASE) cfgObj.baseUrl = process.env.FUSHENG_LLM_BASE;
    if (process.env.FUSHENG_LLM_KEY) cfgObj.key = process.env.FUSHENG_LLM_KEY;
    if (process.env.FUSHENG_LLM_MODEL) cfgObj.model = process.env.FUSHENG_LLM_MODEL;
    if (!cfgObj.baseUrl || !cfgObj.key) {
      console.error("真 LLM 模式需要 --cfg 或环境变量 FUSHENG_LLM_BASE/FUSHENG_LLM_KEY (或加 --stub 只验流程)");
      process.exit(2);
    }
    mem.set("nd_distill_llm", JSON.stringify(cfgObj));
  }
  const localStorage = {
    getItem: k => (mem.has(k) ? mem.get(k) : null),
    setItem: (k, v) => mem.set(k, String(v)),
    removeItem: k => mem.delete(k),
    key: i => Array.from(mem.keys())[i] || null,
    get length() { return mem.size; },
    clear: () => mem.clear()
  };
  const sb = { localStorage, console, Date, Math, JSON, RegExp, Object, Array, String, Number,
    parseInt, parseFloat, setTimeout, clearTimeout, Promise, Map, Set,
    fetch: typeof fetch !== "undefined" ? fetch : undefined };
  const ctx = vm.createContext(sb);
  sb.window = sb; sb.globalThis = sb;
  const load = files => files.forEach(f => vm.runInContext(rp(f), ctx, { filename: f }));
  if (!useStub) load(["distill_llm.js"]);
  load(["distill_chunk.js", "distill_prompt_full.js", "distill_crossname.js", "distill_core.js", "distill_ledger.js"]);

  /* chunks 来源 */
  let chunks;
  if (arg("chunks")) {
    chunks = JSON.parse(fs.readFileSync(arg("chunks"), "utf8"));
  } else if (arg("novel")) {
    const text = fs.readFileSync(arg("novel"), "utf8");
    chunks = sb.DISTILL_CHUNK.chunkNovel(text);
  } else {
    console.error("缺 --novel 或 --chunks"); process.exit(2);
  }
  if (limit > 0) chunks = chunks.slice(0, limit);
  const chunkById = {};
  chunks.forEach(c => { chunkById[c.id] = c; });
  const corpus = chunks.map(c => c.text).join("\n");

  if (useStub) sb.DISTILL_LLM = makeStubLLM(() => chunks, chars);
  /* 调用计数包装 (两个内核共用同一 DISTILL_LLM 全局) */
  let calls = 0;
  const rawChat = sb.DISTILL_LLM.chat.bind(sb.DISTILL_LLM);
  sb.DISTILL_LLM.chat = async (...a) => { calls++; return rawChat(...a); };

  const COUNT = ["description_count", "dialogue_count", "thought_count", "chunk_count"];
  const FLAT_KEYS = sb.DISTILL_CORE.PROFILE_FIELDS.filter(k => COUNT.indexOf(k) < 0)
    .concat(["brief_intro", "appearance", "relationships_summary", "key_events", "arc_summary"]);
  function nonemptyFields(fin) {
    const per = {}, total = { n: 0 };
    Object.keys(fin).forEach(ch => {
      let n = 0;
      FLAT_KEYS.forEach(k => { if (String(fin[ch].fields[k] || "").trim()) n++; });
      per[ch] = n; total.n += n;
    });
    return { per, total: total.n, denom: FLAT_KEYS.length };
  }
  function verifyOld(fin, rnd) {
    const cands = [];
    Object.keys(fin).forEach(ch => {
      const fields = fin[ch].fields || {};
      const vals = [];
      FLAT_KEYS.forEach(k => vals.push(fields[k]));
      ["early", "mid", "late"].forEach(st => {
        if (fields[st]) FLAT_KEYS.forEach(k => vals.push(fields[st][k]));
      });
      vals.forEach(v => {
        if (!v) return;
        const s = String(v);
        const cite = (s.match(/\[([A-Za-z0-9][A-Za-z0-9\-]*)\]/) || [])[1];
        const re = /「([^」]{4,})」/g; let m;
        while ((m = re.exec(s)) !== null) cands.push({ quote: m[1], chunkId: cite && chunkById[cite] ? cite : null });
      });
    });
    const pick = sample(cands, 30, rnd);
    let hit = 0;
    pick.forEach(c => {
      const hay = c.chunkId ? chunkById[c.chunkId].text : corpus;
      if (hay.indexOf(c.quote) >= 0) hit++;
    });
    return { sampled: pick.length, hit, rate: pick.length ? hit / pick.length : null, pool: cands.length };
  }
  function verifyLedger(fin, rnd) {
    const facts = [];
    Object.keys(fin).forEach(ch => {
      (fin[ch].ledgerFacts || []).forEach(f => facts.push(f));
    });
    const pick = sample(facts, 30, rnd);
    let hit = 0;
    pick.forEach(f => {
      const c = chunkById[f.chunkId];
      if (c && c.text.indexOf(f.quote) >= 0) hit++;
    });
    return { sampled: pick.length, hit, rate: pick.length ? hit / pick.length : null, pool: facts.length };
  }

  console.log("A/B: " + chunks.length + " 块, 角色 " + chars.join("/") + (useStub ? " (stub LLM)" : ""));
  calls = 0;
  /* 老臂必须显式 kernel:"chain": 2026-12-04 账本转正后精蒸默认已是
   * 账本, 不钉死的话 "老臂" 会静默变成账本臂, A/B 失去对照意义 */
  const oldFin = await sb.DISTILL_CORE.distillNovel(chunks, chars, { aliasMap, appearanceMin: 1, checkpoint: {}, kernel: "chain" });
  const oldCalls = calls;
  calls = 0;
  const ledFin = await sb.DISTILL_CORE.distillNovel(chunks, chars, { aliasMap, kernel: "ledger", checkpoint: {} });
  const ledCalls = calls;

  const rnd = mulberry32(seed);
  const audit = ledFin.ledgerAudit || { stats: {}, rejected: [] };
  const report = {
    chunks: chunks.length, characters: chars,
    note: "旧链 appearanceMin=1 与账本在场口径对齐 (生产默认 3); 旧链引文核验口径: 字段「」引文回引用块验, 无引用块回全书验, 与账本回来源块验不完全同口径",
    old: {
      calls: oldCalls,
      crossnameStripped: (oldFin.crossnameStripped || []).length,
      crossnameUnverified: (oldFin.crossnameUnverified || []).length,
      nonempty: nonemptyFields(oldFin),
      verify: verifyOld(oldFin, rnd)
    },
    ledger: {
      calls: ledCalls,
      crossnameRejectedAtIntake: audit.stats.rejected_crossname || 0,
      crossnameStripped: (ledFin.crossnameStripped || []).length,
      crossnameUnverified: (ledFin.crossnameUnverified || []).length,
      nonempty: nonemptyFields(ledFin),
      verify: verifyLedger(ledFin, rnd),
      ledgerStats: audit.stats
    }
  };
  console.log(JSON.stringify(report, null, 1));
  if (arg("out")) fs.writeFileSync(arg("out"), JSON.stringify(report, null, 1));
}

main().catch(e => { console.error("ERROR:", e && e.stack || e); process.exit(1); });
