/* M7 剧本包提交/回滚/冲突回归（剧本包传播 MVP）
 * 覆盖：staging→提交→索引、更新前 .bak、故障注入（第 4/5/6 步）逐字节回滚、
 *       §4.4 冲突表（新增/更新/已导入/同版本异哈希/低版本/内置保留 id/冒充官方）、
 *       存档命名空间（packRunId 含包 id、与内置书不串）、启动清理、删包清命名空间。
 * 存储后端：内存后端注入，不对真实 localStorage 产生副作用。 */
"use strict";
const fs = require("fs");
const path = require("path");
const vm = require("vm");
const M = require("../www/js/fspk_manifest.js");
const E = require("../www/js/fspk_export.js");
const I = require("../www/js/fspk_import.js");
const S = require("../www/js/fspk_store.js");

let pass = 0, fail = 0;
const t = (n, c, extra) => { c ? pass++ : (fail++, console.log("FAIL:", n, extra !== undefined ? JSON.stringify(extra) : "")); };
const eq = (n, a, b) => t(n + " (got " + JSON.stringify(a) + ")", JSON.stringify(a) === JSON.stringify(b));

function mkBook(over){
  over = over || {};
  const run = {
    run_id: "testbook", novel: over.novel || "测试书", characters: ["甲"],
    scope: null, n_chunks: 1,
    profiles: [{ name: "甲", md: "## 甲\n- core_identity: 少年" }],
    outline_md: "# 大纲", sections: [], relations: [], worldbook: [],
    conflicts: [], arcs: [], foretell: null, zhipi: null, methodology: null,
    openings: { 甲: [{ situation: "初遇", text: "你好。" }] }, corrections: []
  };
  return {
    run,
    cards: [{ name: "甲", fields: { core_identity: "少年" }, md: "## 甲" }],
    worldcard: {
      id: "worldcard-testbook", name: "测试世界", description: "设定",
      worldBookEntries: [{ uid: "e1", comment: "概览", content: "设定", spoiler: 0 }]
    },
    plot: { 甲: "【甲 · 原著剧情脉络】少年远行" },
    images: []
  };
}
async function buildParsed(o){
  o = o || {};
  const pack = await E.buildPack(mkBook(o), {
    id: o.id || "ava.testbook",
    version: o.version || "1.0.0",
    authorName: o.authorName || "Ava",
    titleOverride: o.title,
    now: "2026-12-13T00:00:00.000Z",
    loadImage: () => Promise.resolve(null)
  });
  /* buildPack 的 title 由 run.novel 生成；冒充官方用例直接改 manifest 后重算 pack_sha */
  if(o.patchManifest){
    const mm = pack.manifest;
    o.patchManifest(mm);
    mm.pack_sha256 = await M.packSha256(mm.files);
    const mbytes = new TextEncoder().encode(JSON.stringify(mm));
    const Z = require("../www/js/fspk_zip.js");
    const entries = pack.entries.map(e => ({ path: e.path, data: e.data }));
    const bytes = await Z.writeZip([{ path: "manifest.json", data: mbytes, store: true }].concat(entries));
    return await I.parsePack(bytes);
  }
  return await I.parsePack(pack.bytes);
}

const storeSrc = fs.readFileSync(path.join(__dirname, "../www/js/fspk_store.js"), "utf8");
function browserHarness(data = new Map(), hooks = {}, globals = {}) {
  const localStorage = {
    get length() { if (hooks.keys) hooks.keys(); return data.size; },
    key: i => [...data.keys()][i] ?? null,
    getItem(k) { if (hooks.get) hooks.get(k); return data.get(k) ?? null; },
    setItem(k, v) { if (hooks.set) hooks.set(k, v); data.set(k, String(v)); },
    removeItem(k) { if (hooks.remove && hooks.remove(k) === false) return; data.delete(k); }
  };
  const ctx = vm.createContext({ window: { FSPK_MANIFEST: M }, Map, Buffer, console, localStorage, ...globals });
  vm.runInContext(storeSrc, ctx);
  return { S: ctx.window.FSPK_STORE, data, hooks };
}
const rejectOf = p => p.then(() => null, e => e);
const rawEntries = data => [...data].sort(([a], [b]) => a.localeCompare(b));

(async () => {
  /* ============ 0. 工具 / semver ============ */
  t("比较 1.0.0 < 1.0.1", S.cmpSemver("1.0.0", "1.0.1") < 0);
  t("比较 1.2.0 > 1.1.9", S.cmpSemver("1.2.0", "1.1.9") > 0);
  t("比较 1.0.0 = 1.0.0", S.cmpSemver("1.0.0", "1.0.0") === 0);
  t("预发布 < 正式版", S.cmpSemver("1.0.0-beta.1", "1.0.0") < 0);
  t("预发布数字比较 beta.2 < beta.10", S.cmpSemver("1.0.0-beta.2", "1.0.0-beta.10") < 0);

  /* ============ 1. 新增提交 ============ */
  let be = S.memoryBackend();
  S.setBackend(be);
  const p1 = await buildParsed({});
  const firstWrites = [];
  const firstSet = be.set;
  be.set = (k, v) => { firstWrites.push(k); return firstSet(k, v); };
  let r = await S.commitPack(p1, {});
  be.set = firstSet;
  eq("提交顺序 staging→final→index（实测写入）", firstWrites.filter(k => k !== S.STAGING_IDS_KEY),
    [S.stagingKey(r.id), S.packKey(r.id), S.INDEX_KEY]);
  eq("新增 action=add", r.action, "add");
  eq("packRunId 由包 id 派生且带 fspk_ 前缀", r.runId.slice(0, 5), "fspk_");
  t("packRunId 含包 id 片段", r.runId.indexOf("ava_testbook") >= 0, r.runId);
  t("packRunId 不与内置 run_id 撞", M.RESERVED_IDS.indexOf(r.runId) < 0 && ["honglou_full", "shuihu_full", "jiumeng", "qinganlu", "mingri_chongzhi"].indexOf(r.runId) < 0);
  let idx = await S.readIndex();
  eq("索引 1 条", idx.length, 1);
  eq("索引记录 status=ok", idx[0].status, "ok");
  t("索引记录标未验证作者", idx[0].unofficial === true);
  t("索引不含大字段 base64", JSON.stringify(idx).length < 4000, JSON.stringify(idx).length);
  let loaded = await S.loadPack("ava.testbook");
  t("loadPack 读回 manifest", !!loaded && loaded.manifest.id === "ava.testbook");
  eq("loadPack 读回文件数 = parse 文件数", loaded.files.size, p1.files.size);
  let sameBytes = true;
  p1.files.forEach((b, p) => {
    const back = loaded.files.get(p);
    if (!back || back.length !== b.length) sameBytes = false;
    else for (let i = 0; i < b.length; i++) if (back[i] !== b[i]) { sameBytes = false; break; }
  });
  t("loadPack 文件逐字节一致", sameBytes);
  t("staging 已清理", (await be.get(S.stagingKey("ava.testbook"))) === null);
  eq("staging id 清单为空", await be.get(S.STAGING_IDS_KEY), "[]");

  /* ============ 2. 已导入过（同版本同哈希） ============ */
  const beforeAlready = be.snapshot();
  r = await S.commitPack(p1, {});
  eq("同版本同哈希 action=already", r.action, "already");
  eq("已导入过不写任何键", be.snapshot(), beforeAlready);

  /* ============ 3. 高版本更新 + .bak ============ */
  const p2 = await buildParsed({ version: "1.1.0", novel: "测试书二" });
  r = await S.commitPack(p2, {});
  eq("高版本 action=update", r.action, "update");
  idx = await S.readIndex();
  eq("索引版本更新", idx[0].version, "1.1.0");
  const bak = await be.get(S.bakKey("ava.testbook", "1.0.0"));
  t("更新前旧包备份到 .bak/<id>@<旧ver>", typeof bak === "string" && JSON.parse(bak).manifest.version === "1.0.0");
  loaded = await S.loadPack("ava.testbook");
  eq("更新后读回新版本", loaded.manifest.version, "1.1.0");

  /* ============ 4. 同版本异哈希 → 告警 + 副本 ============ */
  const p3 = await buildParsed({ version: "1.1.0", novel: "被改过的书" });
  const beforeCopy = be.snapshot();
  r = await S.commitPack(p3, {});
  eq("同版本异哈希 → copy-need-confirm", r.action, "copy-need-confirm");
  eq("确认前不写任何键", be.snapshot(), beforeCopy);
  t("副本 id 以 -copy2 结尾且过白名单", /-copy2$/.test(r.id) && M.isValidId(r.id), r.id);
  r = await S.commitPack(p3, { copyConfirmed: true });
  eq("确认后 action=copy", r.action, "copy");
  idx = await S.readIndex();
  eq("索引 2 条", idx.length, 2);
  t("两个包的 run_id 不串", idx[0].run_id !== idx[1].run_id);
  t("原始包未被改动", (await S.loadPack("ava.testbook")).manifest.version === "1.1.0");

  /* ============ 5. 低版本：默认拒绝，手动降级前备份 ============ */
  const pLow = await buildParsed({ version: "1.0.0" });
  const beforeLow = be.snapshot();
  r = await S.commitPack(pLow, {});
  eq("低版本默认 blocked", r.action, "blocked");
  eq("低版本给出可降级标记", r.canDowngrade, true);
  eq("拒绝降级不写任何键", be.snapshot(), beforeLow);
  r = await S.commitPack(pLow, { allowDowngrade: true });
  eq("手动降级 action=update", r.action, "update");
  t("降级标记 downgrade=true", r.downgrade === true);
  idx = await S.readIndex();
  eq("降级后索引版本回 1.0.0", S.findRecord(idx, "ava.testbook").version, "1.0.0");
  t("降级前备份 1.1.0", typeof (await be.get(S.bakKey("ava.testbook", "1.1.0"))) === "string");

  /* ============ 6. 内置保留 id → 只能另存副本 ============ */
  const pRes = await buildParsed({ id: "qinganlu", version: "1.0.0" });
  const beforeRes = be.snapshot();
  r = await S.commitPack(pRes, {});
  eq("内置 id → copy-need-confirm", r.action, "copy-need-confirm");
  eq("内置 id 原因 reserved_id", r.reason, "reserved_id");
  eq("内置 id 确认前不写", be.snapshot(), beforeRes);
  r = await S.commitPack(pRes, { copyConfirmed: true });
  eq("内置 id 另存 action=copy", r.action, "copy");
  t("副本 id 仍合法且不是 qinganlu 本身", M.isValidId(r.id) && r.id !== "qinganlu" && M.isReservedId(r.id) === false, r.id);
  t("内置 run_id 仍然只属于内置书（副本 run_id 不同）", r.runId !== "qinganlu");

  /* ============ 7. 显示名冒充官方 → 非官方标记 ============ */
  const pFake = await buildParsed({
    id: "fake.honglou", novel: "红楼梦",
    patchManifest: (m) => { m.title = "红楼梦 官方版"; m.novel = "红楼梦"; m.author = { name: "浮生出品" }; }
  });
  r = await S.commitPack(pFake, {});
  eq("冒充官方包可导入", r.action, "add");
  t("记录标 official_claim（疑似冒充）", r.record.official_claim === true);
  t("记录仍标 unofficial（导入包一律非官方）", r.record.unofficial === true);

  /* ============ 8. 故障注入：新增包第 4/5/6 步逐字节回滚 ============ */
  for (const step of [4, 5, 6]) {
    const pFault = await buildParsed({ id: "fault" + step + ".book", version: "1.0.0" });
    const snap = be.snapshot();
    let e = null;
    try { await S.commitPack(pFault, { failAt: step }); } catch (x) { e = x; }
    t("第 " + step + " 步抛错", !!e && e.code === "E_INJECT_" + step);
    eq("第 " + step + " 步失败后状态逐字节一致", be.snapshot(), snap);
  }

  /* ============ 9. 故障注入：更新已有包也逐字节回滚 ============ */
  for (const step of [4, 5, 6]) {
    const pFault = await buildParsed({ version: "2.0." + step, novel: "更新后的书" + step });
    const snap = be.snapshot();
    let e = null;
    try { await S.commitPack(pFault, { failAt: step }); } catch (x) { e = x; }
    t("更新第 " + step + " 步抛错", !!e && e.code === "E_INJECT_" + step);
    eq("更新第 " + step + " 步失败后状态逐字节一致", be.snapshot(), snap);
  }

  /* ============ 10. 启动清理 ============ */
  let b2 = S.memoryBackend();
  S.setBackend(b2);
  await S.commitPack(await buildParsed({ id: "keep.book" }), {});
  /* 人为制造残留：staging + bak + 索引指向不存在的包 */
  await b2.set(S.stagingKey("resid.book"), "{\"bad\":1}");
  await b2.set(S.STAGING_IDS_KEY, JSON.stringify(["resid.book"]));
  await b2.set(S.bakKey("keep.book", "0.9.0"), "{}");
  let idx2 = await S.readIndex();
  idx2.push({ id: "ghost.book", run_id: "fspk_ghost", version: "1.0.0", pack_sha256: "x", status: "ok" });
  await S.writeIndex(idx2);
  const cl = await S.cleanupStartup();
  t("清理残留 staging", cl.removedStaging >= 1);
  t("清理上次 .bak", cl.removedBak >= 1);
  t("索引指向不存在的包标损坏", (await S.readIndex()).find(x => x.id === "ghost.book").status === "corrupt");
  t("有效包不被误标", (await S.readIndex()).find(x => x.id === "keep.book").status === "ok");
  eq("staging 键已删", await b2.get(S.stagingKey("resid.book")), null);
  /* 有效包恢复后取消损坏 */
  const idx3 = await S.readIndex();
  idx3.push({ id: "keep.book", run_id: "fspk_keep", version: "1.0.0", pack_sha256: "x", status: "corrupt" });
  await S.writeIndex(idx3.filter((x, i, a) => a.findIndex(y => y.id === x.id) === i));
  await S.cleanupStartup();
  t("包存在时损坏标记可恢复 ok", (await S.readIndex()).find(x => x.id === "keep.book").status === "ok");

  /* ============ 11. 删包：索引 + 数据 + 存档命名空间 ============ */
  const b3 = S.memoryBackend();
  S.setBackend(b3);
  const rd = await S.commitPack(await buildParsed({ id: "del.book" }), {});
  const runId = rd.runId;
  await b3.set("nd_chat_" + runId + "_甲", "[]");
  await b3.set("nd_saves_nd_chat_" + runId + "_甲", "[]");
  await b3.set("nd_mem2_" + runId + "_甲", "{}");
  await b3.set("nd_chat_qinganlu_凌安", "[]");
  const del = await S.deletePack("del.book");
  t("删包成功", del.ok === true);
  eq("索引已空", (await S.readIndex()).length, 0);
  eq("包 blob 已删", await b3.get(S.packKey("del.book")), null);
  eq("该包聊天键已删", await b3.get("nd_chat_" + runId + "_甲"), null);
  eq("该包存档键已删", await b3.get("nd_saves_nd_chat_" + runId + "_甲"), null);
  eq("该包记忆键已删", await b3.get("nd_mem2_" + runId + "_甲"), null);
  eq("内置书聊天键不受影响", await b3.get("nd_chat_qinganlu_凌安"), "[]");
  t("删除不存在的包返回 not_found", (await S.deletePack("nope.book")).ok === false);

  /* ============ A. 浏览器后端拒写/拒删与跨重启补偿 ============ */
  const alpha = await buildParsed({ id: "audit.alpha" });
  const beta = await buildParsed({ id: "audit.beta" });
  for (const fault of ["index", "remove", "silent", "restore", "keys", "read"]) {
    const h = browserHarness();
    const added = await h.S.commitPack(alpha);
    const other = await h.S.commitPack(beta);
    const chat = "nd_chat_" + added.runId + "_甲";
    const save = "nd_saves_" + chat;
    const pack = h.S.packKey(added.id);
    const otherChat = "nd_chat_" + other.runId + "_甲";
    h.data.set(chat, '["甲的聊天"]');
    h.data.set(save, '["甲的存档"]');
    h.data.set(otherChat, '["另一本书"]');
    const before = rawEntries(h.data);
    h.hooks.set = k => {
      if (((fault === "index" || fault === "restore") && k === S.INDEX_KEY && !h.data.has(pack)) ||
          (fault === "restore" && k === chat)) throw new Error("拒写 " + k);
    };
    h.hooks.remove = k => {
      if (k === chat && fault === "remove") throw new Error("拒删");
      if (k === chat && fault === "silent") return false;
    };
    if (fault === "keys") h.hooks.keys = () => { throw new Error("拒绝枚举"); };
    if (fault === "read") h.hooks.get = k => { if (k === save) throw new Error("拒读存档"); };
    const failure = await rejectOf(h.S.deletePack(added.id));
    t("删包故障必须拒绝: " + fault, !!failure);
    if (fault === "index") eq("末步索引写错误码", failure && failure.code, "E_PERSIST");
    if (fault === "restore") {
      t("报告补偿失败且保留持久记录", !!(failure && failure.rollbackError) &&
        [...h.data.keys()].some(k => !before.some(([old]) => old === k)));
      eq("补偿失败也不碰另一书聊天", h.data.get(otherChat), '["另一本书"]');
      await browserHarness(h.data).S.cleanupStartup(); // 新 VM，未共享任何内存事务状态
    }
    t("原始索引/包/聊天/存档及另一书逐键一致: " + fault,
      JSON.stringify(rawEntries(h.data)) === JSON.stringify(before));
  }
  {
    const files = new Map();
    const h = browserHarness(new Map(), {}, { NDFILE: {
      SUPPORTED: () => true,
      getItem: async k => files.get(k) ?? null,
      removeItem: async () => false
    } });
    const added = await h.S.commitPack(alpha);
    const chat = "nd_chat_" + added.runId + "_甲";
    h.data.set("nd_fileidx_" + chat, "1");
    files.set(chat, "native chat");
    const before = rawEntries(h.data);
    t("原生文件桥返回 false 不得报成功", !!(await rejectOf(h.S.deletePack(added.id))));
    t("原生拒删保留文件、迁移登记和索引", files.get(chat) === "native chat" &&
      JSON.stringify(rawEntries(h.data)) === JSON.stringify(before));
  }

  /* ============ B. 严格索引与同一队列中的导入、删除、清扫 ============ */
  for (const fault of ["read", "parse", "shape"]) {
    const h = browserHarness();
    await h.S.commitPack(alpha);
    if (fault === "parse") h.data.set(S.INDEX_KEY, "");
    if (fault === "shape") h.data.set(S.INDEX_KEY, '[null]');
    const before = rawEntries(h.data);
    let writes = 0, once = fault === "read";
    h.hooks.get = k => { if (k === S.INDEX_KEY && once) { once = false; throw new Error("一次索引读失败"); } };
    h.hooks.set = h.hooks.remove = () => { writes++; };
    const failure = await rejectOf(h.S.commitPack(beta));
    eq("索引故障正确分类: " + fault, failure && failure.code, fault === "read" ? "E_INDEX_READ" : "E_INDEX_PARSE");
    if (fault !== "read") {
      const del = await rejectOf(h.S.deletePack(alpha.manifest.id));
      const clean = await rejectOf(h.S.cleanupStartup());
      t("损坏索引同样阻止删除和清扫: " + fault, del && del.code === "E_INDEX_PARSE" && clean && clean.code === "E_INDEX_PARSE");
    }
    eq("索引读/解析失败零写入: " + fault, writes, 0);
    t("索引故障后旧库逐键不变: " + fault, JSON.stringify(rawEntries(h.data)) === JSON.stringify(before));
  }
  {
    const h = browserHarness();
    const results = await Promise.all([h.S.commitPack(alpha), h.S.commitPack(beta)]);
    eq("两个并发导入都新增", results.map(r => r.action), ["add", "add"]);
    eq("两个并发导入均能从索引发现", (await h.S.readIndex()).map(r => r.id), ["audit.alpha", "audit.beta"]);
    t("两个包仍可加载", !!(await h.S.loadPack(alpha.manifest.id)) && !!(await h.S.loadPack(beta.manifest.id)));
  }
  {
    const gamma = await buildParsed({ id: "audit.gamma" });
    const delta = await buildParsed({ id: "audit.delta" });
    const mixed = S.memoryBackend();
    S.setBackend(mixed);
    const a = await S.commitPack(alpha);
    const d = await S.commitPack(delta);
    const aChat = "nd_chat_" + a.runId + "_甲", dChat = "nd_chat_" + d.runId + "_甲";
    await mixed.set(aChat, "alpha chat");
    await mixed.set(dChat, "delta chat");
    const dRaw = await mixed.get(S.packKey(d.id));
    let entered, resume;
    const atFinal = new Promise(r => { entered = r; });
    const gate = new Promise(r => { resume = r; });
    const originalSet = mixed.set;
    mixed.set = async (k, v) => {
      await originalSet(k, v);
      if (k === S.packKey(gamma.manifest.id)) { entered(); await gate; }
    };
    const failed = rejectOf(S.commitPack(gamma, { failAt: 5 }));
    await atFinal;
    const withWrites = new Set(), originalRemove = mixed.remove;
    mixed.set = (k, v) => { withWrites.add(k); return originalSet(k, v); };
    mixed.remove = k => { withWrites.add(k); return originalRemove(k); };
    const ok = S.commitPack(beta);
    const del = S.deletePack(a.id);
    const clean = S.cleanupStartup();
    await new Promise(r => setImmediate(r));
    t("失败提交停在 final 时，其他导入、删除和清扫都不写", withWrites.size === 0);
    resume();
    const [failure, added, deleted, cleaned] = await Promise.all([failed, ok, del, clean]);
    eq("受控写入故障被传播", failure && failure.code, "E_INJECT_5");
    t("队列在失败后仍完成导入和删除", added.action === "add" && deleted.ok);
    eq("交错后的索引仅有成功新增和未改动包", (await S.readIndex()).map(r => r.id), ["audit.beta", "audit.delta"]);
    eq("清扫看到最新索引", cleaned.index.map(r => [r.id, r.status]), [["audit.beta", "ok"], ["audit.delta", "ok"]]);
    t("失败包和删除包均无残留", (await mixed.get(S.packKey(gamma.manifest.id))) === null &&
      (await mixed.get(S.stagingKey(gamma.manifest.id))) === null && (await mixed.get(S.packKey(a.id))) === null &&
      (await mixed.get(aChat)) === null);
    t("另一书包和聊天不仅字节不变且从未重写", (await mixed.get(S.packKey(d.id))) === dRaw &&
      (await mixed.get(dChat)) === "delta chat" && !withWrites.has(S.packKey(d.id)) && !withWrites.has(dChat));
  }

  /* ============ 12. 存档命名空间：导入书与内置书键不串 ============ */
  const packRun = S.makeRunId("ava.testbook");
  const builtinChatKey = "nd_chat_qinganlu_凌安";
  const packChatKey = "nd_chat_" + packRun + "_甲";
  const packSaveKey = "nd_saves_" + packChatKey;
  t("导入书 chat 键含包 id 派生串", packChatKey.indexOf("ava_testbook") >= 0);
  t("导入书存档键 ≠ 内置书存档键", packSaveKey !== ("nd_saves_" + builtinChatKey));
  const pref = S.savePrefixesFor(packRun);
  t("删包命名空间前缀覆盖 chat/saves/mem", ["nd_chat_", "nd_saves_nd_chat_", "nd_mem2_"].every(p => pref.some(x => x.indexOf(p) === 0)));

  /* ============ 13. 源码静态：存储键与语义 ============ */
  const src = fs.readFileSync(path.join(__dirname, "../www/js/fspk_store.js"), "utf8");
  t("索引键为 nd_packs_index", src.indexOf('"nd_packs_index"') >= 0);
  t("staging 前缀 packs/.staging/", src.indexOf('".staging/"') >= 0);
  t("bak 前缀 packs/.bak/", src.indexOf('".bak/"') >= 0);
  t("已写明 ~ 不在白名单故用 -copy2", src.indexOf("-copy") >= 0 && src.indexOf("不在 id 白名单") >= 0);

  console.log(`\n${pass} passed / ${fail} failed`);
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
