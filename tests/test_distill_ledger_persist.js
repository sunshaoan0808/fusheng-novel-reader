/* 账本证据持久化回归 (审计发现 #2/#3):
 * 逐字事实 (ledgerFacts)、拒收/裁判记录 (ledgerAudit)、串名处置
 * (crossnameStripped/Unverified) 此前只挂在返回值上, 整轮成功后 checkpoint
 * 一删就全没了。本测试断言:
 *   - persistLedgerEvidence 把它们写进包内 "ledger" 分区;
 *   - 删掉 checkpoint 键后证据仍在 (证据与断点解耦, 成功路径不再销毁证据);
 *   - 换一个 vm 上下文 (模拟重开 App) 仍读得到;
 *   - showLedgerReport 从该分区渲染出计数与明细。
 * 只用 Node vm, 零依赖。 */
const fs = require("fs");
const vm = require("vm");
const WWW = fs.existsSync("assets/www") ? "assets/www" : "www";
const rp = f => fs.readFileSync(WWW + "/rp/" + f, "utf8");
let pass = 0, fail = 0;
const t = (n, c) => { c ? pass++ : (fail++, console.log("FAIL:", n)); };

/* 共享 mem: 两个 context 复用同一份 localStorage, 等价于 App 重启后存储还在 */
function makeEnv(mem) {
  const localStorage = {
    getItem: k => (mem.has(k) ? mem.get(k) : null),
    setItem: (k, v) => mem.set(k, String(v)),
    removeItem: k => mem.delete(k),
    key: i => Array.from(mem.keys())[i] || null,
    get length() { return mem.size; },
    clear: () => mem.clear()
  };
  const view = { innerHTML: "" };
  const sb = {
    localStorage, view, console, Date, Math, JSON, RegExp, Object, Array, String, Number,
    parseInt, parseFloat, setTimeout, clearTimeout, Promise, Map, Set,
    document: {
      getElementById: id => (id === "view" ? view : null),
      querySelectorAll: () => [], querySelector: () => null,
      addEventListener: function(){}, createElement: () => ({ style: {}, classList: { add(){}, remove(){} } })
    }
  };
  const ctx = vm.createContext(sb);
  sb.window = sb; sb.globalThis = sb;
  vm.runInContext(rp("distill_package.js"), ctx, { filename: "distill_package.js" });
  vm.runInContext(rp("distill_ui.js"), ctx, { filename: "distill_ui.js" });
  return { UI: sb.DISTILL_UI, PKG: sb.DISTILL_PACKAGE, view };
}

function fakeProfiles() {
  const profiles = { "林黛玉": { fields: { core_identity: "贾府表小姐" }, gateFailures: [] } };
  Object.defineProperty(profiles["林黛玉"], "ledgerFacts", {
    value: [
      { charId: "林黛玉", type: "appearance", statement: "身量苗条举止娴雅",
        quote: "黛玉身量苗条，举止娴雅", chunkId: "ch001", stage: "early", seq: 0,
        conflictFlag: false, unverified: false },
      { charId: "林黛玉", type: "identity", statement: "寄居贾府", quote: "林黛玉进贾府",
        chunkId: "ch001", stage: "early", seq: 1, conflictFlag: true, unverified: false }
    ],
    enumerable: false
  });
  Object.defineProperty(profiles, "ledgerAudit", {
    value: {
      rejected: [
        { kind: "noevidence", charId: "林黛玉", type: "identity", statement: "会做饭",
          chunkId: "ch001", reason: "引文未命中本块原文" }
      ],
      conflicts: [
        { charId: "林黛玉", type: "identity", chunkId: "ch001", kept: "寄居贾府", flagged: "不是寄居" }
      ],
      stats: { extracted: 3, booked: 2, judgeCalls: 1, judgeUnverified: 1, conflicts: 1,
        restored: 0, skippedChunks: 0, salvagedChunks: 0, verified_after_ws_norm: 0,
        topupCalls: 0, topupBooked: 0, rejected_noevidence: 1 }
    },
    enumerable: false
  });
  Object.defineProperty(profiles, "crossnameStripped", {
    value: [{ character: "林黛玉", field: "life_experience", others: ["贾宝玉"] }],
    enumerable: false
  });
  Object.defineProperty(profiles, "crossnameUnverified", {
    value: [{ character: "林黛玉", field: "core_traits", others: [], error: "裁判调用失败" }],
    enumerable: false
  });
  /* 审计 #10: 字段 -> 事实 seq 映射与覆盖率随条目一起持久化 */
  Object.defineProperty(profiles["林黛玉"], "_fieldFacts", {
    value: { core_identity: [0] }, enumerable: false
  });
  Object.defineProperty(profiles["林黛玉"], "_fieldFactCoverage", {
    value: { fields: 1, mapped: 1, ratio: 1 }, enumerable: false
  });
  return profiles;
}

(function () {
  const mem = new Map();
  const env = makeEnv(mem);
  const pkg = env.PKG.createPackage("测试书");
  pkg.characters = [{ name: "林黛玉", aliases: [], importance: 9 }];
  env.PKG.updatePackage(pkg);

  /* ── 1. 写入 ledger 分区 ───────────────────────────────────── */
  const ok = env.UI.persistLedgerEvidence(pkg.id, fakeProfiles(), ["林黛玉"]);
  t("persistLedgerEvidence 返回 true", ok === true);
  const snap = env.PKG.getData(pkg.id, "ledger");
  t("ledger 分区已落盘", !!snap);
  t("逐字事实条数正确", snap && snap.factCount === 2 && snap.facts["林黛玉"].length === 2);
  t("逐字证据 (quote) 保留", snap && snap.facts["林黛玉"][0].quote === "黛玉身量苗条，举止娴雅");
  t("冲突标记随事实保留", snap && snap.facts["林黛玉"][1].conflictFlag === true);
  t("拒收原因保留", snap && snap.audit.rejected[0].kind === "noevidence" &&
    snap.audit.rejected[0].reason === "引文未命中本块原文");
  t("裁判计数保留", snap && snap.audit.stats.judgeCalls === 1 && snap.audit.stats.judgeUnverified === 1);
  t("串名清空记录保留", snap && snap.crossnameStripped[0].field === "life_experience");
  t("串名未核记录保留", snap && snap.crossnameUnverified[0].error === "裁判调用失败");
  t("字段->事实映射随快照持久化 (#10)", snap && snap.fieldFacts["林黛玉"] &&
    JSON.stringify(snap.fieldFacts["林黛玉"].core_identity) === "[0]");
  t("字段覆盖率随快照持久化 (#10)", snap && snap.fieldCoverage["林黛玉"] &&
    snap.fieldCoverage["林黛玉"].mapped === 1 && snap.fieldCoverage["林黛玉"].fields === 1);

  /* ── 2. 成功路径删 checkpoint 不销毁证据 ───────────────────── */
  /* 模拟 distill_ui.js 成功后 ckptStoreDel: 证据已写进包分区, 与断点解耦 */
  mem.set("nd_distill_ckpt_demo", JSON.stringify({ aliasMap: {} }));
  mem.delete("nd_distill_ckpt_demo");
  const afterDel = env.PKG.getData(pkg.id, "ledger");
  t("删 checkpoint 后证据仍在", !!afterDel && afterDel.factCount === 2);

  /* ── 3. 重开 App (新 vm 上下文, 同一存储) 仍读得到 ─────────── */
  const env2 = makeEnv(mem);
  const snap2 = env2.PKG.getData(pkg.id, "ledger");
  t("重载后仍读到 ledger 分区", !!snap2 && snap2.factCount === 2);
  t("重载后逐字证据一致", snap2 && snap2.facts["林黛玉"][0].quote === "黛玉身量苗条，举止娴雅");

  /* ── 4. 报告页从持久化分区渲染 ─────────────────────────────── */
  env2.UI.showLedgerReport(pkg.id);
  const html = env2.view.innerHTML;
  t("报告渲染计数", html.indexOf("抽取事实") >= 0 && html.indexOf("裁判调用") >= 0);
  t("报告渲染拒收明细与原因", html.indexOf("拒收事实") >= 0 && html.indexOf("引文未命中本块原文") >= 0);
  t("报告渲染仲裁/门禁", html.indexOf("仲裁 / 门禁") >= 0 && html.indexOf("保留：寄居贾府") >= 0);
  t("报告渲染串名处置", html.indexOf("串名处置") >= 0 && html.indexOf("life_experience") >= 0);
  t("报告渲染逐字证据计数", html.indexOf("逐字证据") >= 0 && html.indexOf("2 条") >= 0);
  t("报告渲染字段事实映射 (#10)", html.indexOf("字段事实映射") >= 0 && html.indexOf("1/1") >= 0);

  /* ── 5. 无快照时给出空态而不是崩溃 ─────────────────────────── */
  const pkg2 = env2.PKG.createPackage("空包");
  env2.UI.showLedgerReport(pkg2.id);
  t("无快照渲染空态", env2.view.innerHTML.indexOf("还没有持久化的蒸馏审计记录") >= 0);

  /* ── 6. 无账本证据 (粗蒸/旧链) 不写空快照 ──────────────────── */
  const pkg3 = env2.PKG.createPackage("粗蒸包");
  const emptyProfiles = { "薛宝钗": { fields: { core_identity: "薛家小姐" } } };
  const ok3 = env2.UI.persistLedgerEvidence(pkg3.id, emptyProfiles, ["薛宝钗"]);
  t("无账本证据时不写空快照", ok3 === false && env2.PKG.getData(pkg3.id, "ledger") === null);

  console.log(`test_distill_ledger_persist: ${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})();
