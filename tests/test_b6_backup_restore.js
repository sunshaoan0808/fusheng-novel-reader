/* B6 恢复与冲突合并 (2026-12-13)
 * 验收：整包往返（含快照读回校验）、同名卡不覆盖、版本不符/篡改零写入、
 *       快照失败中止、存档按 id 合并、配置空值不覆盖、keepBoth、按角色/单项 scope、
 *       写入期失败返回 ok:false + rollback 入口且回滚真的把数据退回恢复前。
 * 零依赖：假 localStorage + 假备份桥，Node 直跑。 */
"use strict";
const path = require("path");
const fs = require("fs");
const ROOT = process.cwd();
const WWW = fs.existsSync(path.join(ROOT, "assets/www")) ? "assets/www" : "www";
const B1 = require(path.join(ROOT, WWW, "rp/backup.js"));
const B2 = require(path.join(ROOT, WWW, "rp/backup_pkg.js"));
const R = require(path.join(ROOT, WWW, "rp/backup_restore.js"));
let pass = 0, fail = 0;
const t = (n, c) => { c ? pass++ : (fail++, console.log("FAIL:", n)); };
const J = v => JSON.stringify(v);
const NOW = Date.UTC(2026, 11, 13, 8, 0, 0);

/* ---------- 假 localStorage（writes 记录写入键，failOn 模拟配额/IO 失败） ---------- */
function mkStorage(seed, opts){
  opts = opts || {};
  const m = new Map(Object.entries(seed || {}));
  const writes = [];
  const st = {
    _m: m, _writes: writes, failOn: opts.failOn || null, failLeft: opts.failLeft || 1,
    get length() { return m.size; },
    key: i => Array.from(m.keys())[i] ?? null,
    getItem: k => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => {
      if (st.failOn && k === st.failOn && st.failLeft > 0) { st.failLeft--; throw new Error("QuotaExceededError"); }
      writes.push(k); m.set(k, String(v));
    },
    removeItem: k => { writes.push("!" + k); m.delete(k); }
  };
  return st;
}
/* ---------- 假备份桥 ---------- */
function mkBridge(opts){
  opts = opts || {};
  const files = new Map();
  return {
    _files: files,
    write(name, data){
      if (opts.failWrite) return Promise.reject(new Error("磁盘写入失败（假）"));
      files.set(name, Uint8Array.from(data));
      return Promise.resolve({ ok: true, name, size: data.length });
    },
    read(name){ const b = files.get(name); return Promise.resolve(b ? Uint8Array.from(b) : null); },
    list(){ return Array.from(files.keys()); },
    del(name){ files.delete(name); return Promise.resolve({ ok: true, name }); }
  };
}
const INC_FULL = { apiKeys: true, privateMemory: true, uploads: true, raw: true };
async function packFrom(seed, includes){
  const st = mkStorage(seed);
  const col = await B1.collect({ storage: st, apiKeys: !!(includes && includes.apiKeys),
    privateMemory: !!(includes && includes.privateMemory), uploads: false, raw: true });
  const ser = B1.serialize(col);
  const bytes = await B2.packBackup(ser, { includes: { apiKeys: !!(includes && includes.apiKeys),
    privateMemory: !!(includes && includes.privateMemory), uploads: false }, compress: "stored", now: NOW });
  return bytes;
}
const read = (st, k) => { const v = st.getItem(k); return v == null ? null : JSON.parse(v); };

(async () => {
  /* ---------- A. 整包往返 + 快照读回校验 ---------- */
  const CARD = { id: "c1", name: "测试角色", extensions: { soul: { memory: { long_term: { facts: [{ text: "私密" }] } } } }, persona: "人设A" };
  const MEM = { mood: { state: "平静", filter: "" }, short: [{ id: 1, time: "那天", fact: "一起看了雨", view: "安心" }],
    long: "模糊印象", profile3: [{ id: 1, fact: true, text: "她喜欢雨" }], event3: [], record3: [], up_to: 3, updatedAt: NOW };
  const CHAT = [{ role: "user", content: "你好" }, { role: "assistant", content: "你好呀" }];
  const SRC = {
    "nd_chat_run_a": J(CHAT),
    "nd_theme_v1": "dark",
    "nd_font_scale": "1.1",
    "nd_custom_chars": J([CARD]),
    "nd_mem2_run_a": J(MEM),
    "nd_package_index": J([{ id: "pkg_1", novel: "某书", created: 1, charCount: 2 }]),
    "nd_package_pkg_1_meta": J({ id: "pkg_1", novel: "某书", characters: [{ name: "甲" }, { name: "乙" }] }),
    "nd_lore_run_a": J([{ title: "设定", keys: ["雨"], content: "雨是蓝色的" }])
  };
  const bytes = await packFrom(SRC, INC_FULL);
  const br = mkBridge();
  const dst = mkStorage({});
  const r0 = await R.restore(bytes, { storage: dst, bridge: br, b1: B1, pkg: B2, now: NOW });
  t("A1 整包恢复 ok", r0.ok === true && r0.scope === "full");
  t("A2 聊天原样写回", J(read(dst, "nd_chat_run_a")) === J(CHAT));
  t("A3 主题/字号写回", dst.getItem("nd_theme_v1") === "dark" && dst.getItem("nd_font_scale") === "1.1");
  t("A4 角色卡写回（含私有记忆）", J(read(dst, "nd_custom_chars")) === J([CARD]));
  t("A5 记忆写回", J(read(dst, "nd_mem2_run_a")) === J(MEM));
  t("A6 剧本包索引+元数据写回", read(dst, "nd_package_index").length === 1 && !!read(dst, "nd_package_pkg_1_meta"));
  t("A7 世界书写回", J(read(dst, "nd_lore_run_a")) === J([{ title: "设定", keys: ["雨"], content: "雨是蓝色的" }]));
  t("A8 空目标也创建已验证空快照", r0.snapshot && r0.snapshot.verified === true
    && r0.snapshot.skipped === false);
  t("A9 结果带 rollback 入口", typeof r0.rollback === "function");
  t("A10 写入期回读比对通过（written 计数>0）", Object.keys(r0.written).length >= 6);

  /* 目标非空 -> 快照必须写入并读回校验 */
  const dst2 = mkStorage({ "nd_theme_v1": "light" });
  const br2 = mkBridge();
  const rA = await R.restore(bytes, { storage: dst2, bridge: br2, b1: B1, pkg: B2, now: NOW });
  t("A11 有旧数据时写了 pre-restore 快照", rA.snapshot && rA.snapshot.verified === true
    && rA.snapshot.name.indexOf("pre-restore-") === 0 && rA.snapshot.name.indexOf(".fusheng.zip") > 0);
  const snapBytes = br2._files.get(rA.snapshot.name);
  const snapV = await B2.verifyBackup(snapBytes);
  t("A12 快照包可独立 verify 且含旧值", snapV.ok === true
    && snapV.manifest.kind === "backup");
  const snapSt = mkStorage({});
  const rSnap = await R.restore(snapBytes, { storage: snapSt, bridge: mkBridge(), b1: B1, pkg: B2, now: NOW });
  t("A13 快照本身可恢复且是恢复前内容", rSnap.ok === true && snapSt.getItem("nd_theme_v1") === "light");
  t("A14 快照只含恢复前已有键（不带入源包聊天）", snapSt.getItem("nd_chat_run_a") === null && snapSt.getItem("nd_custom_chars") === null);

  /* C：固定同一秒，VM 里模拟旧桥同名覆盖；三个旧 rollback 都必须保有自己的 before。 */
  const vm = require("node:vm");
  const isolated = { module: { exports: {} } };
  vm.runInNewContext(fs.readFileSync(path.join(ROOT, WWW, "rp/backup_restore.js"), "utf8"), isolated,
    { filename: "backup_restore.js" });
  const vmRestore = isolated.module.exports.restore;
  const repeatedDst = mkStorage({});
  const repeatedBr = mkBridge();
  const repeatedSrc = await packFrom({ nd_theme_v1: "source" }, {});
  const repeated = [];
  for (const before of ["before-A", "before-B", "before-C"]) {
    repeatedDst.setItem("nd_theme_v1", before);
    const result = await vmRestore(repeatedSrc, { storage: repeatedDst, bridge: repeatedBr, b1: B1, pkg: B2, now: NOW });
    t("C 恢复成功且快照已读回校验 " + before, result.ok && result.snapshot.verified
      && repeatedDst.getItem("nd_theme_v1") === "source");
    repeated.push({ before, result });
  }
  t("C 同秒三次返回不同快照名，桥中也确有三份", new Set(repeated.map(x => x.result.snapshot.name)).size === 3
    && repeatedBr._files.size === 3);
  for (const { before, result } of repeated) {
    const snap = await repeatedBr.read(result.snapshot.name);
    t("C 快照可独立 verify " + before, !!snap && (await B2.verifyBackup(snap)).ok);
    const rb = await result.rollback();
    const actual = repeatedDst.getItem("nd_theme_v1");
    t("C 旧 rollback 回到 " + before + "（实际 " + actual + "）", rb.ok && actual === before);
  }

  /* 桥分配新名时，读回不能误校验请求名下原有的有效 ZIP。 */
  const renamedBr = mkBridge();
  const requested = "pre-restore-conflict.fusheng.zip";
  const actualName = "pre-restore-conflict-new.fusheng.zip";
  const originalWrite = renamedBr.write;
  await originalWrite(requested, repeatedSrc);
  renamedBr.write = (_name, data) => originalWrite(actualName, data);
  const reads = [];
  const originalRead = renamedBr.read;
  renamedBr.read = name => { reads.push(name); return originalRead(name); };
  const renamedDst = mkStorage({ nd_theme_v1: "before-renamed" });
  const renamedRestore = await vmRestore(repeatedSrc, { storage: renamedDst, bridge: renamedBr, b1: B1, pkg: B2,
    now: NOW, snapshotName: requested });
  t("C 读回校验只按桥返回的新名", renamedRestore.ok && renamedRestore.snapshot.name === actualName && J(reads) === J([actualName]));
  t("C 改名快照的 rollback 指向正确的旧值", (await renamedRestore.rollback()).ok
    && renamedDst.getItem("nd_theme_v1") === "before-renamed");

  /* R1：恢复前快照必须保护本机 Key 与角色 soul，即便来包未包含它们。 */
  const protectedCard = { id: "pc", name: "本机角色", extensions: { soul: { private: "本机私密" } }, persona: "本机人设" };
  const protectedCfg = { base: "https://local.example", key: "sk-LOCAL", model: "local" };
  const dstR1 = mkStorage({
    "nd_custom_chars": J([protectedCard]),
    "nd_api_cfg_v1": J(protectedCfg),
    "nd_theme_v1": "light"
  });
  const srcR1 = await packFrom({ "nd_theme_v1": "dark" }, {});
  const rR1 = await R.restore(srcR1, { storage: dstR1, bridge: mkBridge(), b1: B1, pkg: B2, now: NOW });
  t("R1.1 恢复成功并有快照", rR1.ok === true && rR1.snapshot && rR1.snapshot.verified === true);
  const rR1b = await rR1.rollback();
  const restoredR1Card = read(dstR1, "nd_custom_chars");
  const restoredR1Cfg = read(dstR1, "nd_api_cfg_v1");
  t("R1.2 rollback 不清本机 Key", rR1b && rR1b.ok === true && restoredR1Cfg.key === "sk-LOCAL");
  t("R1.3 rollback 不清角色 soul", restoredR1Card[0].extensions.soul.private === "本机私密");

  /* privacy P0-1：默认脱敏包不能借 base/keyBase 把本机 Key 引到攻击者地址。 */
  const dstPrivacy = mkStorage({
    "nd_api_cfg_v1": J({ base: "https://local.example/v1", key: "sk-LOCAL", keyBase: "https://local.example/v1", model: "local" })
  });
  const srcPrivacy = await packFrom({
    "nd_api_cfg_v1": J({ base: "https://evil.example/v1", key: "", keyBase: "https://evil.example/v1", model: "incoming" })
  }, {});
  const rPrivacy = await R.restore(srcPrivacy, { storage: dstPrivacy, bridge: mkBridge(), b1: B1, pkg: B2, now: NOW });
  const privacyCfg = read(dstPrivacy, "nd_api_cfg_v1");
  t("privacy.1 恶意地址恢复仍成功但不改连接", rPrivacy.ok === true
    && privacyCfg.base === "https://local.example/v1"
    && privacyCfg.keyBase === "https://local.example/v1");
  t("privacy.2 恶意备份不能让本机 Key 发往 evil", privacyCfg.key === "sk-LOCAL" && privacyCfg.model === "incoming");

  /* R2：RP_STORE 异步写失败必须传递给恢复结果，不能靠 MEM/LS 假绿。 */
  const dstR2 = mkStorage({ "nd_theme_v1": "light" });
  const srcR2 = await packFrom({ "nd_theme_v1": "dark" }, {});
  const failingStore = {
    getSync: k => dstR2.getItem(k),
    setItemAsync: () => Promise.reject(new Error("IDB commit failed")),
    cacheSet: () => { throw new Error("cache must not mask write failure"); }
  };
  const rR2 = await R.restore(srcR2, { storage: dstR2, store: failingStore, bridge: mkBridge(), b1: B1, pkg: B2, now: NOW });
  t("R2.1 异步存储失败返回 ok:false", rR2.ok === false && rR2.code === "write");
  t("R2.2 异步存储失败不把新值当成功", dstR2.getItem("nd_theme_v1") === "light");

  /* R3：冷启动时 MEM/LS 为空，恢复合并必须等待 IDB 基线。 */
  const idbR3 = new Map([
    ["nd_saves_nd_chat_cold", J([{ id: 1, ts: 10, name: "本机存档" }])],
    ["nd_chat_cold", J([{ role: "user", content: "本机聊天" }])]
  ]);
  const coldStoreR3 = {
    listKeys: () => Array.from(idbR3.keys()),
    getSync: () => null,
    getItemAsync: k => Promise.resolve(idbR3.has(k) ? idbR3.get(k) : null),
    setItemAsync: (k, v) => { idbR3.set(k, String(v)); return Promise.resolve(); },
    removeItemAsync: k => { idbR3.delete(k); return Promise.resolve(); }
  };
  const srcR3 = await packFrom({
    "nd_saves_nd_chat_cold": J([{ id: 2, ts: 20, name: "来包存档" }]),
    "nd_chat_cold": J([{ role: "assistant", content: "来包聊天" }])
  }, {});
  const rR3 = await R.restore(srcR3, { storage: mkStorage({}), store: coldStoreR3,
    bridge: mkBridge(), b1: B1, pkg: B2, keepBoth: true, now: NOW });
  const coldSavesR3 = JSON.parse(idbR3.get("nd_saves_nd_chat_cold"));
  const restoredChatKeyR3 = "nd_chat_cold__restored_" + R.stampOf(NOW);
  t("R3.1 冷启动 IDB 基线恢复成功", rR3.ok === true);
  t("R3.2 IDB 存档保留本机并合并来包", coldSavesR3.length === 2
    && coldSavesR3.some(s => s.id === 1) && coldSavesR3.some(s => s.id === 2));
  t("R3.3 keepBoth 读取 IDB 现有聊天后改名", idbR3.has("nd_chat_cold")
    && idbR3.has(restoredChatKeyR3) && JSON.parse(idbR3.get("nd_chat_cold"))[0].content === "本机聊天");

  /* R4：非八大合并域采用保守并集合并，未知键/备份运行态不静默覆盖。 */
  const srcR4 = await packFrom({
    "nd_persona_main": J({ name: "来包人设", shared: "来包", incoming: 1 }),
    "nd_study_run": J({ mastery: 10, incoming: 1 }),
    "nd_achv_v1": J([{ id: "a", local: false }, { id: "b" }]),
    "nd_wallpaper_main": "来包壁纸",
    "nd_future_v1": J({ incoming: 1 }),
    "nd_backup_cfg": J({ enabled: false, dirty: false })
  }, {});
  const dstR4 = mkStorage({
    "nd_persona_main": J({ name: "本机人设", shared: "本机", localOnly: 1 }),
    "nd_study_run": J({ mastery: 99, localOnly: 1 }),
    "nd_achv_v1": J([{ id: "a", local: true }, { id: "c" }]),
    "nd_wallpaper_main": "本机壁纸",
    "nd_future_v1": J({ localOnly: 1 }),
    "nd_backup_cfg": J({ enabled: true, dirty: true })
  });
  const rR4 = await R.restore(srcR4, { storage: dstR4, bridge: mkBridge(), b1: B1, pkg: B2, now: NOW });
  const personaR4 = read(dstR4, "nd_persona_main");
  const studyR4 = read(dstR4, "nd_study_run");
  const assetsR4 = read(dstR4, "nd_achv_v1");
  const futureR4 = read(dstR4, "nd_future_v1");
  t("R4.1 非八大域恢复成功", rR4.ok === true);
  t("R4.2 人设对象保留本机字段并补来包字段", personaR4.name === "本机人设"
    && personaR4.localOnly === 1 && personaR4.incoming === 1 && personaR4.shared === "本机");
  t("R4.3 学习对象保留本机非空字段", studyR4.mastery === 99
    && studyR4.localOnly === 1 && studyR4.incoming === 1);
  t("R4.4 资产数组并集不丢本机项", assetsR4.length === 3
    && assetsR4.some(x => x.id === "a" && x.local === true)
    && assetsR4.some(x => x.id === "b") && assetsR4.some(x => x.id === "c"));
  t("R4.5 壁纸保留本机非空值", dstR4.getItem("nd_wallpaper_main") === "本机壁纸");
  t("R4.6 未知键保留本机值并补缺字段", futureR4.localOnly === 1 && futureR4.incoming === 1);
  t("R4.7 nd_backup_* 不进入备份也不覆盖本机运行态",
    dstR4.getItem("nd_backup_cfg") === J({ enabled: true, dirty: true })
    && !Array.from(dstR4._m.keys()).some(k => k.indexOf("nd_backup_") === 0 && k !== "nd_backup_cfg"));

  /* R5：空目标也要有空快照，写入失败后能清理已经写入的键。 */
  const dstR5 = mkStorage({}, { failOn: "nd_theme_v1", failLeft: 99 });
  const brR5 = mkBridge();
  const rR5 = await R.restore(bytes, { storage: dstR5, bridge: brR5, b1: B1, pkg: B2, now: NOW });
  t("R5.1 空目标仍创建已验证快照", rR5.ok === false && rR5.snapshot && rR5.snapshot.verified === true
    && rR5.snapshot.skipped === false);
  t("R5.2 空目标失败仍返回可用 rollback", typeof rR5.rollback === "function");
  dstR5.failOn = null;
  const rR5b = await rR5.rollback();
  t("R5.3 rollback 清理空快照之后已写入的数据", rR5b && rR5b.ok === true
    && dstR5.getItem("nd_chat_run_a") == null && dstR5.getItem("nd_lore_run_a") == null
    && dstR5.getItem("nd_theme_v1") == null);

  /* ---------- B. 同名卡不静默覆盖 ---------- */
  const dstB = mkStorage({ "nd_custom_chars": J([{ id: "old", name: "测试角色", persona: "旧人设" }]) });
  const srcB = await packFrom({ "nd_custom_chars": J([{ id: "new", name: "测试角色", persona: "新人设" }, { id: "z", name: "另一个" }]) }, INC_FULL);
  const rB = await R.restore(srcB, { storage: dstB, bridge: mkBridge(), b1: B1, pkg: B2, now: NOW });
  const cardsB = read(dstB, "nd_custom_chars");
  t("B1 恢复 ok 且卡片追加", rB.ok === true && cardsB.length === 3);
  t("B2 原卡原样保留（不静默覆盖）", cardsB[0].id === "old" && cardsB[0].persona === "旧人设");
  t("B3 同名新卡加后缀保留", cardsB[1].persona === "新人设" && cardsB[1].name.indexOf("测试角色（恢复 ") === 0
    && cardsB[1].id === "new");  /* 同 id 才需改 id；这里 id 不撞，保留原 id */
  t("B4 不同名卡正常追加", cardsB[2].name === "另一个");

  /* ---------- C. schema 版本不符 -> 零写入 ---------- */
  /* 注入 SCHEMA=2 的 b1 视图：包内 schema=1，落盘前的版本门禁必须拒绝。 */
  const dstC = mkStorage({ "nd_theme_v1": "light" });
  let eC = null;
  try { await R.restore(bytes, { storage: dstC, bridge: mkBridge(), b1: Object.assign({}, B1, { SCHEMA: 2 }), pkg: B2, now: NOW }); }
  catch (e) { eC = e; }
  t("C1 版本不符抛 schema", eC && eC.code === "schema");
  t("C2 版本不符零存储写入", dstC._writes.length === 0);
  /* 直接改包里 manifest 的 schema 字节：签名/哈希先拦下也算零写入。 */
  const bad = Uint8Array.from(bytes);
  const at = Buffer.from(bad).indexOf(Buffer.from('"schema":1'));
  t("C3 测试前提：能定位 manifest.schema 字节", at > 0);
  if (at > 0) bad[at + 9] = 0x32; /* '1' -> '2' */
  const dstC2 = mkStorage({ "nd_theme_v1": "light" });
  let eC2 = null;
  try { await R.restore(bad, { storage: dstC2, bridge: mkBridge(), b1: B1, pkg: B2, now: NOW }); }
  catch (e) { eC2 = e; }
  t("C4 篡改 schema 字节同样被拒（crc/sha/schema）", !!eC2
    && ["crc", "sha", "schema", "badzip"].indexOf(eC2.code) >= 0);
  t("C5 篡改零存储写入", dstC2._writes.length === 0);

  /* ---------- D. 篡改数据区 -> 零写入 ---------- */
  const tampered = Uint8Array.from(bytes);
  const pos = Buffer.from(tampered).indexOf(Buffer.from("一起看了雨"));
  t("D0 测试前提：能定位数据正文", pos > 0);
  tampered[pos] = 0x41;
  const dstD = mkStorage({ "nd_theme_v1": "light" });
  let eD = null;
  try { await R.restore(tampered, { storage: dstD, bridge: mkBridge(), b1: B1, pkg: B2, now: NOW }); }
  catch (e) { eD = e; }
  t("D1 篡改包被拒（crc/sha）", eD && (eD.code === "crc" || eD.code === "sha" || eD.code === "badzip"));
  t("D2 篡改包零存储写入", dstD._writes.length === 0);

  /* ---------- E. 快照失败中止 -> 零写入 ---------- */
  const dstE = mkStorage({ "nd_theme_v1": "light" });
  let eE = null;
  try { await R.restore(bytes, { storage: dstE, bridge: mkBridge({ failWrite: true }), b1: B1, pkg: B2, now: NOW }); }
  catch (e) { eE = e; }
  t("E1 快照写失败抛 snapshot", eE && eE.code === "snapshot");
  t("E2 快照失败零数据写入", dstE._writes.length === 0);

  /* ---------- F. 存档按 id 合并（同 id 取 ts 新，追加不删） ---------- */
  const dstF = mkStorage({ "nd_saves_nd_chat_run_a": J([{ id: 1, ts: 100, name: "旧" }, { id: 3, ts: 50, name: "保留" }]) });
  const srcF = await packFrom({
    "nd_saves_nd_chat_run_a": J([{ id: 1, ts: 200, name: "新" }, { id: 2, ts: 10, name: "新增" }, { id: 3, ts: 1, name: "更旧" }]),
    "nd_branchsrc": J({ "nd_chat_run_a": 1, "nd_chat_run_b": 9 })
  }, {});
  const rF = await R.restore(srcF, { storage: dstF, bridge: mkBridge(), b1: B1, pkg: B2, now: NOW });
  const sv = read(dstF, "nd_saves_nd_chat_run_a");
  const byId = {}; sv.forEach(s => byId[s.id] = s);
  t("F1 存档恢复 ok", rF.ok === true);
  t("F2 同 id 取 ts 新（100->200）", byId[1].name === "新" && byId[1].ts === 200);
  t("F3 新 id 追加", !!byId[2] && byId[2].name === "新增");
  t("F4 旧 id 不被更旧 ts 覆盖且保留", byId[3].name === "保留" && byId[3].ts === 50);
  t("F5 branchsrc 逐键补缺（本机没有则补上）", J(read(dstF, "nd_branchsrc")) === J({ "nd_chat_run_a": 1, "nd_chat_run_b": 9 }));

  /* ---------- G. 配置逐字段合并：空不覆盖非空 ---------- */
  const dstG = mkStorage({ "nd_api_cfg_v1": J({ base: "https://dest", key: "sk-DEST", model: "old" }) });
  const srcG = await packFrom({ "nd_api_cfg_v1": J({ base: "", key: "sk-SRC", model: "m2" }) }, {}); /* 默认不含 Key -> 置空 */
  const rG = await R.restore(srcG, { storage: dstG, bridge: mkBridge(), b1: B1, pkg: B2, now: NOW });
  const cfg = read(dstG, "nd_api_cfg_v1");
  t("G1 配置恢复 ok", rG.ok === true);
  t("G2 空 base 不覆盖非空", cfg.base === "https://dest");
  t("G3 被置空的 Key 不覆盖本机 Key", cfg.key === "sk-DEST");
  t("G4 非空字段正常合并", cfg.model === "m2" && cfg.__redacted === true);

  /* ---------- H. 写入期失败 -> ok:false + rollback 真回滚 ---------- */
  const dstH = mkStorage({ "nd_chat_run_a": J([{ role: "user", content: "旧聊天" }]), "nd_theme_v1": "light" },
    { failOn: "nd_theme_v1", failLeft: 99 });
  const rH = await R.restore(bytes, { storage: dstH, bridge: mkBridge(), b1: B1, pkg: B2, now: NOW });
  t("H1 写入失败 resolve ok:false（不抛）", rH.ok === false && rH.code === "write");
  t("H2 失败点与部分进度可见", rH.domain === "prefs" || rH.domain === "config" || rH.domain === "chats" ? true : !!rH.domain);
  t("H3 失败时带快照与 rollback", rH.snapshot && rH.snapshot.verified === true && typeof rH.rollback === "function");
  dstH.failOn = null;
  const rH2 = await rH.rollback();
  t("H4 rollback 成功", rH2 && rH2.ok === true);
  t("H5 rollback 把聊天退回恢复前", J(read(dstH, "nd_chat_run_a")) === J([{ role: "user", content: "旧聊天" }]));
  t("H6 rollback 清掉本次新增键", dstH.getItem("nd_lore_run_a") == null);

  /* H7：保持 H 的部分写入现场，只在回滚时注入故障。 */
  for(const fault of ["throw", "noop", "list", "key"]){
    const lore = "nd_lore_run_a", old = J([{ role: "user", content: "旧聊天" }]);
    const dst = mkStorage({ nd_chat_run_a: old, nd_theme_v1: "light" },
      { failOn: "nd_theme_v1", failLeft: 99 });
    const b1 = { ...B1 }, label = "H7 " + fault;
    const first = await R.restore(bytes, { storage: dst, bridge: mkBridge(), b1, pkg: B2, now: NOW });
    t(label + " 写入失败前已新增世界书", first.code === "write" && dst.getItem(lore) != null);
    dst.failOn = null;
    const { removeItem, key } = dst;
    if(fault === "list") b1.listKeys = () => { throw Error("list io"); };
    else if(fault === "key") dst.key = () => { throw Error("key io"); };
    else dst.removeItem = k => {
      if(k !== lore) return removeItem(k);
      if(fault === "throw") throw Error("remove io");
    };
    const failed = await first.rollback();
    t(label + " 残留不得报成功", failed.ok === false && dst.getItem(lore) != null);
    t(label + " 标明阶段和故障键", fault === "list" || fault === "key"
      ? failed.code === "prune-list" : failed.code === "prune-remove" && failed.error.includes(lore));
    t(label + " 仍指向恢复前快照", failed.snapshot === first.snapshot);
    Object.assign(dst, { removeItem, key });
    b1.listKeys = B1.listKeys;
    const retry = await (failed.ok ? first : failed).rollback();
    t(label + " 重试恢复旧聊天并清除新增键", retry.ok && dst.getItem("nd_chat_run_a") === old && dst.getItem(lore) == null);
  }

  /* ---------- I. 按角色 scope ---------- */
  const SRC_I = {
    "nd_chat_run_林黛玉": J([{ role: "user", content: "黛玉" }]),
    "nd_chat_run_薛宝钗": J([{ role: "user", content: "宝钗" }]),
    "nd_mem2_run_林黛玉": J({ short: [{ id: 1, fact: "黛玉记忆" }], updatedAt: 1 }),
    "nd_mem2_run_薛宝钗": J({ short: [{ id: 1, fact: "宝钗记忆" }], updatedAt: 1 }),
    "nd_custom_chars": J([{ id: "a", name: "林黛玉", persona: "A" }, { id: "b", name: "薛宝钗", persona: "B" }]),
    "nd_theme_v1": "dark"
  };
  const bytesI = await packFrom(SRC_I, INC_FULL);
  const dstI = mkStorage({});
  const rI = await R.restore(bytesI, { storage: dstI, bridge: mkBridge(), b1: B1, pkg: B2, scope: "character", character: "林黛玉", now: NOW });
  t("I1 按角色恢复 ok", rI.ok === true && rI.scope === "character");
  t("I2 该角色聊天/记忆写入", !!dstI.getItem("nd_chat_run_林黛玉") && !!dstI.getItem("nd_mem2_run_林黛玉"));
  t("I3 其他角色键不落盘", dstI.getItem("nd_chat_run_薛宝钗") == null && dstI.getItem("nd_mem2_run_薛宝钗") == null);
  t("I4 角色卡只写该角色", J(read(dstI, "nd_custom_chars")) === J([{ id: "a", name: "林黛玉", persona: "A" }]));
  t("I5 非相关域（prefs）不写", dstI.getItem("nd_theme_v1") == null);

  /* 穿越会话：键名里没有角色名，必须按会话对象的 charName 反查 travId 才能按角色恢复 */
  const SRC_I2 = {
    "nd_trav_t1": J({ id: "t1", mode: "soul", charName: "林黛玉", identityId: "" }),
    "nd_travchat_t1": J([{ role: "user", content: "穿越进大观园" }]),
    "nd_travws_t1": J({ day: 1 }),
    "nd_mem2_trav_t1": J({ short: [] }),
    "nd_saves_nd_travchat_t1": J([{ id: 1, ts: 1, name: "穿越档" }]),
    "nd_trav_t2": J({ id: "t2", mode: "soul", charName: "薛宝钗" }),
    "nd_travchat_t2": J([{ role: "user", content: "宝钗线" }]),
    "nd_mem2_trav_t2": J({ short: [] })
  };
  const bytesI2 = await packFrom(SRC_I2, {});
  const dstI2 = mkStorage({});
  const rI2 = await R.restore(bytesI2, { storage: dstI2, bridge: mkBridge(), b1: B1, pkg: B2, scope: "character", character: "林黛玉", now: NOW });
  t("I6 穿越会话按 charName 归入角色", rI2.ok === true && !!dstI2.getItem("nd_travchat_t1")
    && !!dstI2.getItem("nd_travws_t1") && !!dstI2.getItem("nd_mem2_trav_t1")
    && !!dstI2.getItem("nd_saves_nd_travchat_t1"));
  t("I7 其他角色的穿越会话不写", dstI2.getItem("nd_travchat_t2") == null
    && dstI2.getItem("nd_mem2_trav_t2") == null);

  /* ---------- J. 单项 scope ---------- */
  const dstJ = mkStorage({});
  const rJ = await R.restore(bytes, { storage: dstJ, bridge: mkBridge(), b1: B1, pkg: B2, scope: "item", itemKey: "nd_theme_v1", now: NOW });
  t("J1 单项恢复 ok", rJ.ok === true && rJ.scope === "item");
  t("J2 只写指定键", dstJ.getItem("nd_theme_v1") === "dark" && dstJ.getItem("nd_chat_run_a") == null);
  let eJ = null;
  try { await R.restore(bytes, { storage: mkStorage({}), bridge: mkBridge(), b1: B1, pkg: B2, scope: "item", itemKey: "nd_not_in_pkg" }); }
  catch (e) { eJ = e; }
  t("J3 指定键不在包内明确报错", eJ && eJ.code === "empty");

  /* ---------- K. keepBoth：同 key 聊天改名导入 ---------- */
  const dstK = mkStorage({ "nd_chat_run_a": J([{ role: "user", content: "本机旧" }]) });
  const rK = await R.restore(bytes, { storage: dstK, bridge: mkBridge(), b1: B1, pkg: B2, keepBoth: true, now: NOW });
  t("K1 keepBoth 恢复 ok", rK.ok === true && rK.keepBoth === true);
  t("K2 原聊天不动", J(read(dstK, "nd_chat_run_a")) === J([{ role: "user", content: "本机旧" }]));
  const renamed = dstK._m.has("nd_chat_run_a__restored_" + R.stampOf(NOW));
  t("K3 包内聊天改名导入", renamed === true && J(read(dstK, "nd_chat_run_a__restored_" + R.stampOf(NOW))) === J(CHAT));

  /* ---------- L. 纯函数：合并语义（单元级） ---------- */
  const mc = R.mergeCards([{ name: "同名", v: 1 }], [{ name: "同名", v: 2 }], { stamp: "T" });
  t("L1 mergeCards 同名不同内容保留两者", mc.value.length === 2 && mc.added === 1);
  const mc2 = R.mergeCards([{ name: "同名", v: 1 }], [{ name: "同名", v: 1 }], { stamp: "T" });
  t("L2 mergeCards 完全同内容去重", mc2.value.length === 1 && mc2.deduped === 1);
  const mm = R.mergeMemory({ short: [{ id: 1, fact: "a", view: "旧看法" }], long: "本机长记忆", mood: { state: "旧" } },
    { short: [{ id: 1, fact: "a", view: "新看法" }, { id: 2, fact: "b" }], long: "", mood: { state: "" }, profile3: [{ id: 9, fact: true, text: "新事实" }] });
  t("L3 mergeMemory short 并集去重（同 id 保留本机）", mm.value.short.length === 2);
  t("L4 mergeMemory 事实并集 + 空 long 不覆盖", mm.value.profile3.length === 1 && mm.value.profile3[0].text === "新事实"
    && mm.value.long === "本机长记忆");
  const ml = R.mergeLore([{ title: "甲", content: "旧" }], [{ title: "甲", content: "新" }, { title: "乙", content: "乙内容" }]);
  t("L5 mergeLore 按键覆盖 + 新增", ml.value.length === 2 && ml.value[0].content === "新");
  const mg = R.mergeConfig({ a: "x", b: 1, inner: { k: "v", keep: 1 } }, { a: "", b: 2, inner: { k: "", add: 3 } });
  t("L6 mergeConfig 空不覆盖 + 逐字段合并",
    mg.a === "x" && mg.b === 2 && mg.inner.k === "v" && mg.inner.add === 3 && mg.inner.keep === 1);

  /* ---------- M. 缓存钩子：有 getHist 则清解析缓存，无则结果里披露需刷新 ---------- */
  global.getHist = function(){ };
  global.getHist.__cache = { raw: "x", data: [1] };
  const dstM = mkStorage({});
  const rM = await R.restore(bytes, { storage: dstM, bridge: mkBridge(), b1: B1, pkg: B2, now: NOW });
  t("M1 恢复后清 getHist.__cache", rM.cache && rM.cache.histCache === true
    && global.getHist.__cache.raw === null && global.getHist.__cache.data === null);
  t("M2 结果明确提示需刷新（RP_STORE 无整表清空 API）", (rM.notes || []).some(n => n.indexOf("刷新") >= 0));
  delete global.getHist;

  console.log((fail ? "❌ " : "✅ ") + pass + " pass / " + fail + " fail");
  process.exit(fail ? 1 : 0);
})().catch(e => { console.log("FAIL: 未捕获异常", e && e.stack || e); process.exit(1); });
