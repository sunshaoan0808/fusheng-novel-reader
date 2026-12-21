/* 蒸馏完成时失败块重试状态回归 (2026-12-20 真机事故):
 *  - 有 extract_failed 失败块完成: 保留断点 + 会话(completedWithFailures/retryFailed), 完成文案如实提示可重试
 *  - 无失败块完成: 照旧删断点 + 清会话
 *  - 包详情警告卡: 有失败块就常驻「只重试失败块」按钮; 未上传同文件时点击引导上传并记待重试,
 *    上传同一文件后自动续蒸(跳过发现角色向导), 只补失败块
 * Node vm, 零依赖。 */
const fs = require("fs");
const vm = require("vm");
const WWW = fs.existsSync("assets/www") ? "assets/www" : "www";
let pass = 0, fail = 0;
const t = (n, c, extra) => { c ? pass++ : (fail++, console.log("FAIL:", n, extra === undefined ? "" : JSON.stringify(extra).slice(0, 240))); };
const sleep = (ms) => new Promise(r => setTimeout(r, ms));

function makeEl() {
  const listeners = {};
  return {
    innerHTML: "", textContent: "", value: "", disabled: false, dataset: {}, style: {},
    firstElementChild: { style: {} },
    classList: { add() {}, remove() {}, toggle() {}, contains() { return false; } },
    addEventListener(ev, fn) { (listeners[ev] = listeners[ev] || []).push(fn); },
    dispatch(ev, arg) { (listeners[ev] || []).forEach(fn => fn(arg)); },
    querySelectorAll() { return []; }, querySelector() { return null; }, closest() { return null; },
    getAttribute() { return null; },
  };
}

function makeWorld(opts) {
  opts = opts || {};
  const mem = new Map();
  const els = new Map();
  const toasts = [];
  let coreCalls = 0, lastCheckpointKeys = [], discoverCalls = 0;
  const localStorage = {
    getItem: k => (mem.has(k) ? mem.get(k) : null),
    setItem: (k, v) => mem.set(k, String(v)),
    removeItem: k => mem.delete(k),
    key: i => Array.from(mem.keys())[i] || null,
    get length() { return mem.size; },
    clear: () => mem.clear(),
  };
  const document = {
    getElementById(id) { if (!els.has(id)) els.set(id, makeEl()); return els.get(id); },
    querySelectorAll() { return []; }, querySelector() { return null; },
    addEventListener() {}, createElement: () => makeEl(),
  };
  const sb = {
    console, Date, Math, JSON, RegExp, Object, Array, String, Number,
    parseInt, parseFloat, setTimeout, clearTimeout, Promise, Map, Set,
    localStorage, document,
    TextDecoder: class { decode(buf) { return String(buf); } },
    FileReader: class {
      readAsArrayBuffer(file) {
        const self = this;
        setTimeout(() => { self.result = file._text; if (self.onload) self.onload(); }, 0);
      }
    },
    rpToast: (m) => toasts.push(String(m)),
    icon: () => "",
    esc: (s) => String(s == null ? "" : s),
    DISTILL_CHUNK: { chunkNovel: (text) => [{ id: "c1", text: text, stage: "mid" }, { id: "c2", text: text, stage: "mid" }] },
    DISTILL_LLM: {
      resetStats() {}, resetRun() {}, setNoticeHook() {}, cfg: () => ({ key: "k", baseUrl: "u", model: "m" }),
      fmtStageStats: () => "", fmtStats: () => "", getStats: () => ({ tokensIn: 0, tokensOut: 0 }),
    },
    DISTILL_ALIAS: {
      booknlpCluster: () => ({ direct: {}, cands: {} }),
      judgeAmbiguous: async () => ({}),
    },
    DISTILL_DISCOVER: { discover: async function () { discoverCalls++; return []; } },
    DISTILL_CORE: {
      distillNovel: async function (chunks, chars, o) {
        coreCalls++;
        lastCheckpointKeys = Object.keys(o.checkpoint || {});
        o.checkpoint["ledger|c1"] = { facts: [] };
        if (o.onCheckpoint) o.onCheckpoint(o.checkpoint);
        const profiles = {};
        chars.forEach(function (name) {
          profiles[name] = {
            fields: { core_identity: name + "身份", core_traits: "沉稳", speech_style: "简", appearance_feature: "正" },
            chunks: [chunks[0].id],
            ledgerFacts: [{ charId: name, type: "trait", statement: "s", quote: "q", chunkId: "c1", stage: "mid", seq: 1 }],
          };
          if (o.onCharacterDone) o.onCharacterDone(name, profiles[name]);
        });
        if (opts.failed) {
          Object.defineProperty(profiles, "ledgerAudit", { value: {
            stats: { skippedChunks: 1 },
            rejected: [{ kind: "extract_failed", chunkId: "c2", reason: "HTTP 429 请求过于频繁" }],
          }, enumerable: false });
        }
        return profiles;
      },
    },
    DISTILL_RELATIONS: { extractPairs: () => [], enrichEdges: async () => {} },
    DISTILL_STYLE: { extract: async () => ({ name: "st" }) },
    DISTILL_TIMELEAK: { detect: () => [] },
    DISTILL_PROVENANCE: {
      buildIndex: () => ({}), enrichSourceLocation() {}, gradeCertainty() {},
      validateCitations: () => [], verifyCitationContent: () => [],
    },
  };
  sb.window = sb; sb.globalThis = sb;
  const ctx = vm.createContext(sb);
  vm.runInContext(fs.readFileSync(WWW + "/rp/distill_package.js", "utf8"), ctx, { filename: "distill_package.js" });
  vm.runInContext(fs.readFileSync(WWW + "/rp/distill_ui.js", "utf8"), ctx, { filename: "distill_ui.js" });
  return {
    sb, mem, els, toasts, localStorage, document,
    P: sb.DISTILL_PACKAGE, U: sb.DISTILL_UI,
    get coreCalls() { return coreCalls; },
    get lastCheckpointKeys() { return lastCheckpointKeys.slice(); },
    get discoverCalls() { return discoverCalls; },
    upload(fileName, text) {
      const f = document.getElementById("d_file");
      f.dispatch("change", { target: { files: [{ name: fileName + ".txt", _text: text }] } });
    },
  };
}

function fp(fileName, chars, depth) {
  var s = String(fileName || "") + "|" + chars.slice().sort().join(",") + "|" + (depth || "");
  var h = 5381;
  for (var i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0;
  return (h >>> 0).toString(36) + "_" + s.length.toString(36);
}

async function seedSession(w) {
  const pkg = w.P.createPackage("测试书");
  pkg.characters = [{ name: "甲", aliases: [], importance: 9 }, { name: "乙", aliases: [], importance: 8 }];
  w.P.updatePackage(pkg);
  const ckptKey = "nd_distill_ckpt_" + fp("测试书", ["甲", "乙"], "quick");
  const ckpt = JSON.stringify({ aliasMap: {}, "ledger|c1": { facts: [] } });
  w.localStorage.setItem(ckptKey, ckpt);
  w.localStorage.setItem("nd_distill_ckpt_idx", JSON.stringify({ [pkg.id]: ckptKey }));
  w.localStorage.setItem("nd_distill_sessions", JSON.stringify({
    [pkg.id]: { pkgId: pkg.id, fileName: "测试书", chars: ["甲", "乙"], depth: "quick",
      charModes: { "甲": "full", "乙": "full" }, done: [], ckptKey: ckptKey, ts: Date.now() },
  }));
  return { pkg, ckptKey };
}

(async function () {
  /* ── 1. 有失败块完成: 保留断点与会话, 文案不再空头承诺"自动重试" ── */
  {
    const w = makeWorld({ failed: true });
    const { pkg, ckptKey } = await seedSession(w);
    w.U.show();
    w.document.getElementById("d_file").dispatch("change", { target: { files: [] } });
    w.upload("测试书", "甲和乙的故事。甲说话，乙回答。");
    await sleep(20);
    w.U.resumeDistill(pkg.id);
    let done = false;
    for (let i = 0; i < 40; i++) {
      await sleep(25);
      const all = JSON.parse(w.localStorage.getItem("nd_distill_sessions") || "{}");
      if (all[pkg.id] && all[pkg.id].completedWithFailures) { done = true; break; }
    }
    const sess = JSON.parse(w.localStorage.getItem("nd_distill_sessions") || "{}")[pkg.id];
    const ckptRaw = w.localStorage.getItem(ckptKey);
    const msg = (w.els.get("d_msg") && w.els.get("d_msg").textContent) || "";
    t("失败块完成: 会话保留并标记 completedWithFailures", done && sess && sess.completedWithFailures === true, sess);
    t("失败块完成: 记录 retryFailed 数", sess && sess.retryFailed === 1, sess);
    t("失败块完成: 断点保留且已落最终 checkpoint", !!ckptRaw && JSON.parse(ckptRaw)["ledger|c1"], ckptRaw && ckptRaw.slice(0, 120));
    t("失败块完成: 完成文案如实说保留断点/会话, 不再写自动重试", /断点与会话已保留/.test(msg) && !/续蒸会自动重试/.test(msg), msg);
    w.U.showHome();
    w.U.show();
    const bannerHtml = w.document.getElementById("view").innerHTML;
    t("主页横幅识别失败重试状态(上传同文件后可只重试)", /抽取失败/.test(bannerHtml) && /只重试失败块/.test(bannerHtml), bannerHtml.slice(0, 160));
  }

  /* ── 2. 无失败块完成: 照旧删断点 + 清会话 ── */
  {
    const w = makeWorld({ failed: false });
    const { pkg, ckptKey } = await seedSession(w);
    w.U.show();
    w.upload("测试书", "甲和乙的故事。甲说话，乙回答。");
    await sleep(20);
    w.U.resumeDistill(pkg.id);
    let done = false;
    for (let i = 0; i < 40; i++) {
      await sleep(25);
      const all = JSON.parse(w.localStorage.getItem("nd_distill_sessions") || "{}");
      if (!all[pkg.id] && !w.localStorage.getItem(ckptKey)) { done = true; break; }
    }
    t("无失败块完成: 断点删除", !w.localStorage.getItem(ckptKey));
    t("无失败块完成: 会话清除", !JSON.parse(w.localStorage.getItem("nd_distill_sessions") || "{}")[pkg.id]);
    t("无失败块完成: 确实跑完了一轮", done && w.coreCalls === 1, { done, calls: w.coreCalls });
  }

  /* ── 3. 包详情警告卡按钮常驻 + 未上传引导上传 + 上传后直接续蒸 ── */
  {
    const w = makeWorld({ failed: true });
    const { pkg } = await seedSession(w);
    /* 先正常跑一轮失败块完成, 生成包内 ledger 审计 */
    w.U.show();
    w.upload("测试书", "甲和乙的故事。甲说话，乙回答。");
    await sleep(20);
    w.U.resumeDistill(pkg.id);
    for (let i = 0; i < 40; i++) {
      await sleep(25);
      const all = JSON.parse(w.localStorage.getItem("nd_distill_sessions") || "{}");
      if (all[pkg.id] && all[pkg.id].completedWithFailures) break;
    }
    /* 新建一个世界读取同一 localStorage 数据, 模拟 App 重启后没有已上传原文 */
    const w2 = makeWorld({ failed: true });
    w.mem.forEach((v, k) => w2.mem.set(k, v));
    w2.U.openPackage(pkg.id);
    const html = w2.document.getElementById("view").innerHTML;
    t("包详情警告卡: 有失败块即常驻「只重试失败块」按钮", /data-dact="resumeDistill"/.test(html) && /只重试失败块/.test(html));
    t("包详情警告卡: 未上传时给出上传引导提示", /还没上传/.test(html) && /自动只重试失败块/.test(html), html.slice(0, 300));
    const beforeCore = w2.coreCalls;
    w2.U.resumeDistill(pkg.id);
    t("未上传点按钮: 记下待重试包并引导回上传页", /d_file/.test(w2.document.getElementById("view").innerHTML) &&
      JSON.parse(w2.localStorage.getItem("nd_distill_retry_pending") || "{}").pkgId === pkg.id);
    /* 上传同一文件: 应自动续蒸, 不走发现角色向导, 核心蒸馏被调用 */
    w2.upload("测试书", "甲和乙的故事。甲说话，乙回答。");
    await sleep(80);
    t("上传同文件后直接续蒸(跳过发现向导)", w2.coreCalls === beforeCore + 1 && w2.discoverCalls === 0, { beforeCore, after: w2.coreCalls, discoverCalls: w2.discoverCalls });
    t("续蒸复用成功块断点(只补失败块)", w2.lastCheckpointKeys.indexOf("ledger|c1") >= 0, w2.lastCheckpointKeys);
    t("续蒸启动后待重试记录已清除", !w2.localStorage.getItem("nd_distill_retry_pending"));
  }

  /* ── 4. 旧包无 session 时点按钮也能重建最小重试会话 ── */
  {
    const w = makeWorld({ failed: true });
    const pkg = w.P.createPackage("旧包");
    pkg.characters = [{ name: "甲", aliases: [], importance: 9 }];
    w.P.updatePackage(pkg);
    w.P.saveData(pkg.id, "ledger", { audit: { stats: { skippedChunks: 1 },
      rejected: [{ kind: "extract_failed", chunkId: "c9", reason: "HTTP 429" }] }, facts: { "甲": [{}] } });
    w.U.openPackage(pkg.id);
    t("旧包失败横幅常驻按钮", /data-dact="resumeDistill"/.test(w.document.getElementById("view").innerHTML));
    w.U.resumeDistill(pkg.id);
    const sess = JSON.parse(w.localStorage.getItem("nd_distill_sessions") || "{}")[pkg.id];
    t("旧包无 session: 点按钮按包名单重建会话", !!sess && sess.chars[0] === "甲" && sess.completedWithFailures === true, sess);
    t("旧包无 session: 未上传时仍引导上传", /d_file/.test(w.document.getElementById("view").innerHTML) &&
      w.localStorage.getItem("nd_distill_retry_pending"));
  }

  console.log(`test_distill_retry_failed: ${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})().catch(e => { console.log("ERR", e && e.stack || e); process.exit(1); });
