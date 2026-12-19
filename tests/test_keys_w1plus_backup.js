/* keys-w1plus: 非 nd_ 键备份补齐 + packs/* 显式跳过计数 + 未知键可观测
 * 覆盖：chat_pin_ / chat_story_ / distill_* / rp_wire_* / rp_adjudicate* / rp_wiring_enabled 归域与往返；
 *       packs/ 键显式 ref 跳过并计数；dropped.unknown 在 backup_ui 预估/备份摘要/健康行
 *       与 backup_auto 健康记录中可见；未知键仍不进包。
 * 零依赖：Node 直接 require B1/B2/B6/B4/B5（假 storage/假桥）。 */
"use strict";
const path = require("path");
const fs = require("fs");
const ROOT = process.cwd();
const WWW = fs.existsSync(path.join(ROOT, "assets/www")) ? "assets/www" : "www";
const B1 = require(path.join(ROOT, WWW, "rp/backup.js"));
const B2 = require(path.join(ROOT, WWW, "rp/backup_pkg.js"));
const R = require(path.join(ROOT, WWW, "rp/backup_restore.js"));
global.RP_BACKUP = B1;
global.RP_BACKUP_PKG = B2;
global.RP_BACKUP_RESTORE = R;
const UI = require(path.join(ROOT, WWW, "rp/backup_ui.js"));
const AUTO = require(path.join(ROOT, WWW, "rp/backup_auto.js"));

let pass = 0, fail = 0;
const t = (n, c) => { c ? pass++ : (fail++, console.log("FAIL:", n)); };
const J = v => JSON.stringify(v);
const NOW = 1765600000000;

function mkStorage(seed) {
  const m = new Map(Object.entries(seed || {}));
  const writes = [];
  return {
    _m: m, _writes: writes,
    get length() { return m.size; },
    key: i => Array.from(m.keys())[i] ?? null,
    getItem: k => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => { writes.push(k); m.set(k, String(v)); },
    removeItem: k => { writes.push("!" + k); m.delete(k); },
    getSync: k => (m.has(k) ? m.get(k) : null)
  };
}
function mkBridge() {
  const files = new Map();
  return {
    _files: files,
    hasBridge: () => true,
    write: (name, bytes) => { files.set(name, Uint8Array.from(bytes)); return Promise.resolve({ ok: true, name, size: bytes.length }); },
    read: name => Promise.resolve(files.has(name) ? Uint8Array.from(files.get(name)) : null),
    list: () => Promise.resolve(Array.from(files.keys()).map(name => ({ name, size: files.get(name).length, mtime: NOW }))),
    delete: name => { files.delete(name); return Promise.resolve({ ok: true, name }); }
  };
}
const read = (st, k) => { const v = st.getItem(k); return v == null ? null : JSON.parse(v); };

(async () => {
  /* ---------- A. 归域分类 ---------- */
  const cases = [
    ["chat_pin_run_a_name", "chats"],
    ["chat_story_run_a_turn1", "chats"],
    ["distill_styles", "packages"],
    ["distill_active_style", "packages"],
    ["distill_axis_pkg1_foo", "packages"],
    ["distill_backup_reminder", "packages"],
    ["rp_wire_cg_v1", "assets"],
    ["rp_wire_favor_v1", "assets"],
    ["rp_wire_diary_v1", "assets"],
    ["rp_adjudicate_v1", "assets"],
    ["rp_adjudicate_trav_v1", "assets"],
    ["rp_wiring_enabled", "prefs"]
  ];
  cases.forEach(([k, id]) => {
    const d = B1.domainOf(k);
    t(`A domainOf(${k}) -> ${id}`, !!d && d.id === id);
  });
  t("A 未知非 nd_ 键仍返回 null（不误收）", B1.domainOf("some_unknown_key") === null);
  t("A packs/* 不靠 domainOf 吞掉（保持 null，collect 显式计 ref）", B1.domainOf("packs/pkg1/pack") === null);

  /* ---------- B. collect：非 nd_ 全进域；unknown/packs 分别计数不静默 ---------- */
  const SEED = {
    "chat_pin_run_a_name": J([{ idx: 0, text: "针" }]),
    "chat_story_run_a_turn1": J({ day: 2, text: "故事" }),
    "distill_styles": J([{ id: "s1", name: "冷静派", prompt: "p" }]),
    "distill_active_style": J({ id: "s1", prompt: "p" }),
    "distill_axis_pkg1_foo": J({ a: 1 }),
    "distill_backup_reminder": J({ at: 123 }),
    "rp_wire_cg_v1": J({ unlocked: ["cg1"] }),
    "rp_wire_favor_v1": J({ a: 1 }),
    "rp_wire_diary_v1": J({ entries: [{ t: "事" }] }),
    "rp_adjudicate_v1": J({ pending: [1] }),
    "rp_adjudicate_trav_v1": J({ ledger: [2] }),
    "rp_wiring_enabled": "1",
    "some_unknown_key": J({ x: 1 }),
    /* packs/* 经 RP_STORE 文件/IDB 层，标记还原后键为 packs/pkg1/pack */
    "nd_idbidx_packs/pkg1/pack": "1"
  };
  const st0 = mkStorage(SEED);
  const store0 = {
    _m: new Map([["packs/pkg1/pack", J({ manifest: { id: "pkg1" }, files: {} })]]),
    listKeys() { return Array.from(this._m.keys()); },
    getSync(k) { return this._m.has(k) ? this._m.get(k) : null; },
    getItemAsync(k) { return Promise.resolve(this._m.has(k) ? this._m.get(k) : null); }
  };
  const col0 = await B1.collect({ storage: st0, store: store0 });
  const keysOf = id => Object.keys((col0.domains[id] || { keys: {} }).keys).sort();
  t("B chats 含 chat_pin_/chat_story_", keysOf("chats").join(",") ===
    ["chat_pin_run_a_name", "chat_story_run_a_turn1"].sort().join(","));
  t("B packages 含 all distill_*", keysOf("packages").join(",") ===
    ["distill_active_style", "distill_axis_pkg1_foo", "distill_backup_reminder", "distill_styles"].sort().join(","));
  t("B assets 含 rp_wire_*/rp_adjudicate*",
    ["rp_adjudicate_trav_v1", "rp_adjudicate_v1", "rp_wire_cg_v1", "rp_wire_diary_v1", "rp_wire_favor_v1"]
      .every(k => keysOf("assets").includes(k)));
  t("B prefs 含 rp_wiring_enabled", keysOf("prefs").includes("rp_wiring_enabled"));
  t("B 未知键计数 dropped.unknown=1", col0.dropped && col0.dropped.unknown === 1);
  t("B packs/* 显式跳过计数 dropped.packs=1", col0.dropped && col0.dropped.packs === 1);
  t("B 未知键未进任何域", !Object.keys(col0.domains).some(id =>
    Object.keys(col0.domains[id].keys).some(k => k === "some_unknown_key" || k === "packs/pkg1/pack")));

  /* ---------- C. 全链路往返：collect -> pack -> restore ---------- */
  const ser = B1.serialize(col0);
  const bytes = await B2.packBackup(ser, {
    includes: { apiKeys: false, privateMemory: false, uploads: false }, compress: "stored", now: NOW
  });
  const dst = mkStorage({ chat_pin_run_a_name: J(["current pin"]), chat_story_run_a_turn1: J({ text: "current story" }) });
  const rr = await R.restore(bytes, { storage: dst, store: dst, bridge: mkBridge(), b1: B1, pkg: B2, now: NOW, keepBoth: true });
  t("C 恢复 ok", rr.ok === true);
  const EXPECT = {
    "chat_pin_run_a_name": [{ idx: 0, text: "针" }],
    "chat_story_run_a_turn1": { day: 2, text: "故事" },
    "distill_styles": [{ id: "s1", name: "冷静派", prompt: "p" }],
    "distill_active_style": { id: "s1", prompt: "p" },
    "distill_axis_pkg1_foo": { a: 1 },
    "distill_backup_reminder": { at: 123 },
    "rp_wire_cg_v1": { unlocked: ["cg1"] },
    "rp_wire_favor_v1": { a: 1 },
    "rp_wire_diary_v1": { entries: [{ t: "事" }] },
    "rp_adjudicate_v1": { pending: [1] },
    "rp_adjudicate_trav_v1": { ledger: [2] },
    "rp_wiring_enabled": "1"
  };
  Object.keys(EXPECT).forEach(k => {
    const v = read(dst, k);
    const ok = k === "rp_wiring_enabled" ? dst.getItem(k) === EXPECT[k] : J(v) === J(EXPECT[k]);
    t(`C 往返值一致 ${k}`, ok);
  });
  t("C 未知键/packs 不落目标存储", dst.getItem("some_unknown_key") === null && dst.getItem("packs/pkg1/pack") === null);

  /* ---------- D. backup_ui：预估/摘要/健康行可见 unknown ---------- */
  const est = UI.estimateSize(col0);
  t("D1 estimateSize 读取 dropped.unknown/packs",
    est.dropped && est.dropped.unknown === 1 && est.dropped.packs === 1);
  t("D2 formatDroppedNotice 输出未知键数量", typeof UI.formatDroppedNotice === "function"
    && UI.formatDroppedNotice({ unknown: 2, packs: 0 }).indexOf("未知键 2") >= 0);
  t("D3 formatDroppedNotice 无丢弃时为空", typeof UI.formatDroppedNotice === "function" && UI.formatDroppedNotice({ unknown: 0, packs: 0 }) === "");
  const okAt = Date.UTC(2026, 11, 13, 9, 5);
  const fh = UI.formatHealth({ lastOkAt: okAt, lastOkBytes: 100, ok: true, droppedUnknown: 2, droppedPacks: 1 });
  t("D4 formatHealth 显示未知键数", fh.indexOf("未知键 2") >= 0);
  t("D5 旧健康记录无 dropped 字段时不变", UI.formatHealth({ lastOkAt: okAt, ok: true }).indexOf("未知键") < 0);

  const stUI = mkStorage({ "nd_theme_v1": "dark", "some_unknown_key": J({ x: 1 }) });
  global.RP_BACKUP_BRIDGE = mkBridge();
  const rb = await UI.runBackup({ storage: stUI, store: stUI });
  t("D6 runBackup 返回 dropped.unknown=1", rb.dropped && rb.dropped.unknown === 1);
  const hUI = UI.readHealth({ storage: stUI });
  t("D7 备份健康记录 droppedUnknown=1", hUI.droppedUnknown === 1);
  t("D8 备份健康行可见未知键", UI.formatHealth(hUI).indexOf("未知键 1") >= 0);

  /* ---------- E. backup_auto：健康记录可见 unknown ---------- */
  const stAuto = mkStorage({
    "nd_backup_cfg": J({ auto: true, safExport: false }),
    "nd_chat_b5_a": J([{ role: "user", content: "hi" }]),
    "nd_idbidx_packs/auto/pack": "1",
    "some_unknown_key": J({ x: 1 })
  });
  global.RP_BACKUP_BRIDGE = mkBridge();
  const ra = await AUTO.run("start", { storage: stAuto, store: stAuto, now: NOW });
  t("E1 自动备份成功并返回 dropped.unknown=1", ra.ok === true && ra.dropped && ra.dropped.unknown === 1);
  const hAuto = JSON.parse(stAuto.getItem("nd_backup_health") || "{}");
  t("E2 自动备份健康记录 droppedUnknown=1", hAuto.droppedUnknown === 1 && hAuto.droppedPacks === 1);
  t("E3 自动备份健康行可见未知键", UI.formatHealth(hAuto).indexOf("未知键 1") >= 0);

  /* ---------- F. 真实 UI 接线（轻量 DOM，不仅测格式函数） ---------- */
  function node(tag) {
    return { tagName: tag, children: [], style: {}, textContent: "", appendChild(n) { this.children.push(n); return n; },
      setAttribute() {}, remove() {} };
  }
  const body = node("body"), head = node("head");
  const walk = n => [n].concat(n.children.flatMap(walk));
  global.document = { body, head, createElement: node,
    getElementById: id => walk(body).concat(walk(head)).find(n => n.id === id) || null };
  global.localStorage = mkStorage({ nd_theme_v1: "dark", some_unknown_key: "x", "nd_idbidx_packs/pkg/pack": "1" });
  UI.backupUiOpen();
  const waitFor = async pred => { for (let i = 0; i < 100 && !pred(); i++) await new Promise(r => setTimeout(r, 5)); };
  const estimateNode = walk(body).find(n => n.textContent.startsWith("预估体积："));
  await waitFor(() => estimateNode.textContent !== "预估体积：计算中…");
  t("F1 UI 预估节点显示未知键和 packs 跳过数", estimateNode.textContent.includes("未知键 1") && estimateNode.textContent.includes("剧本包 blob 1"));
  const runButton = walk(body).find(n => n.tagName === "button" && n.textContent === "立即备份");
  runButton.onclick();
  const statusNode = walk(body).find(n => n.className === "bku-status");
  await waitFor(() => statusNode.textContent.startsWith("✅") || statusNode.textContent.startsWith("❌"));
  t("F2 UI 成功摘要显示未知键和 packs 跳过数: " + statusNode.textContent, statusNode.textContent.startsWith("✅") && statusNode.textContent.includes("未知键 1") && statusNode.textContent.includes("剧本包 blob 1"));
  delete global.document; delete global.localStorage;

  const cleanStorage = mkStorage({ nd_theme_v1: "dark", nd_backup_health: J(hUI) });
  const clean = await UI.runBackup({ storage: cleanStorage, store: cleanStorage });
  t("F3 无未知键时结果为零", clean.dropped && clean.dropped.unknown === 0);
  t("F4 成功后健康计数清零，不残留旧告警", UI.readHealth({ storage: cleanStorage }).droppedUnknown === 0);
  const cleanAuto = await AUTO.run("manual", { storage: cleanStorage, store: cleanStorage, now: NOW + 86400000 });
  t("F5 自动备份成功后健康计数清零", cleanAuto.ok && JSON.parse(cleanStorage.getItem("nd_backup_health")).droppedUnknown === 0);
  const markersOnly = await B1.collect({ storage: mkStorage({
    "nd_idbidx_packs/a/pack": "1", "nd_fileidx_packs/.staging/b/pack": "1",
    "nd_fileidx_packs/.bak/c@1/pack": "1", "nd_idbidx_some_unknown_key": "1"
  }) });
  t("F6 无 store 枚举时 IDB/file 标记仍还原并分离计数", markersOnly.dropped.packs === 3 && markersOnly.dropped.unknown === 1);
  const markerRoundtrip = await B1.collect({ storage: mkStorage({ "nd_idbidx_chat_story_async": "1" }),
    store: { getSync: () => null, getItemAsync: k => Promise.resolve(k === "chat_story_async" ? J({ text: "IDB" }) : null) } });
  t("F7 非 nd_ 标记键从异步 IDB 收进域", markerRoundtrip.domains.chats && markerRoundtrip.domains.chats.keys.chat_story_async.text === "IDB");

  console.log(`keys_w1plus_backup: ${pass} pass, ${fail} fail`);
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error("CRASH:", e && e.stack || e); process.exit(1); });
