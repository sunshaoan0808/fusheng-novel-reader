/* M9 L1 分幕封存回归（剧本包传播 MVP）
 * 覆盖：多幕书写出 sealed/act_*.bin、明文与 manifest 搜不到结局词、逐幕解密数据正确、
 *       篡改密文解密失败、明文埋剧透词阻断导出、未解锁幕不进预览/DOM、
 *       manifest 封存清单校验、运行时解锁只进内存不写 localStorage。
 * 密钥：HKDF(seal_base_sha256|act|n) + AES-GCM（Node 走 crypto.webcrypto，与浏览器同 API）。 */
"use strict";
const fs = require("fs");
const path = require("path");

global.window = { __DATA__: { runs: {}, rp_cards: {}, index: [] }, CHAR_PLOTS: {}, CHARIMG: {}, CHARAVATAR: {} };
global.INDEX = [];

const M = require("../www/js/fspk_manifest.js");
const Z = require("../www/js/fspk_zip.js");
const E = require("../www/js/fspk_export.js");
const I = require("../www/js/fspk_import.js");
const SEAL = require("../www/js/fspk_seal.js");
const P = require("../www/js/fspk_preview.js");

let pass = 0, fail = 0;
const t = (n, c, extra) => { c ? pass++ : (fail++, console.log("FAIL:", n, extra !== undefined ? JSON.stringify(extra) : "")); };
const eq = (n, a, b) => t(n + " (got " + JSON.stringify(a) + ")", JSON.stringify(a) === JSON.stringify(b));
const bytes = s => new TextEncoder().encode(s);
const text = b => new TextDecoder("utf-8").decode(b);

async function expectErr(name, code, fn){
  let e = null;
  try{ await fn(); }catch(x){ e = x; }
  if(!e){ t(name + " → 未抛错", false); return null; }
  const ok = Array.isArray(code) ? code.indexOf(e.code) >= 0 : e.code === code;
  t(name + " → " + (e.code || e.message) + (ok ? "" : "（期望 " + code + "）"), ok);
  return e;
}

const STAGE_TITLES = ["初见", "风起云涌的秘密", "终局对决"];
const NODE_TITLES = ["初遇", "秘密揭晓的夜晚", "终局对决登基"];
const TERMS = ["风起云涌的秘密", "秘密揭晓的夜晚", "终局对决", "终局对决登基"];

function mkMultiAct(over){
  over = over || {};
  const run = {
    run_id: "multiact", novel: over.novel || "多幕书", characters: ["甲", "乙"], scope: null, n_chunks: 3,
    profiles: [
      { name: "甲", md: "## 甲\n- core_identity: 少年\n- arc_end: 终局登基\n- timeline_stage: 终章" },
      { name: "乙", md: "## 乙\n- core_identity: 少女" }
    ],
    outline_md: "# 全书大纲\n终局对决之后登基", sections: [{ title: "终章", summary: "终局对决" }],
    relations: [], worldbook: [
      { uid: "w0", comment: "公开设定", content: "世界概览", spoiler: 0 },
      { uid: "w1", comment: "前期", content: "前期传闻", spoiler: 1 },
      { uid: "w2", comment: "中期秘密", content: "中期秘密内容", spoiler: 2 },
      { uid: "w3", comment: "结局", content: "终局真相", spoiler: 3 }
    ],
    conflicts: [],
    arcs: [{ character: "甲", arc_type: "rise", arc_start: "少年", arc_mid: "中年转折", arc_end: "终局登基", turning_points: [{ point: "终局对决" }] }],
    foretell: null, zhipi: null, methodology: null,
    openings: { 甲: [{ situation: "初遇", text: "风起了。" }] }, corrections: [],
    foreshadowing: [
      { hook: "公开线索", kind: "mystery", setup_chunk: "ch1", characters: ["甲"], status: "open" },
      { hook: "秘密血脉", kind: "secret", setup_chunk: "ch1", payoff_chunk: "ch3", characters: ["甲"], status: "resolved", evidence: "血脉觉醒", reason: "终局对决" }
    ]
  };
  const cards = [
    { name: "甲", fields: { core_identity: "少年", faction_position: "无门无派", arc_mid: "中年转折", arc_end: "终局登基", timeline_stage: "终章", life_timeline: "一生到终局" }, md: "## 甲\n- core_identity: 少年\n- arc_mid: 中年转折\n- arc_end: 终局登基\n- timeline_stage: 终章" },
    { name: "乙", fields: { core_identity: "少女" }, md: "## 乙\n- core_identity: 少女" }
  ];
  const worldcard = {
    id: "worldcard-multiact", name: "多幕世界", description: "设定",
    worldBookEntries: [
      { uid: "e0", comment: "公开", content: "公开内容", spoiler: 0 },
      { uid: "e1", comment: "前期", content: "前期内容", spoiler: 1 },
      { uid: "e2", comment: "中期秘密", content: "中期内容", spoiler: 2 },
      { uid: "e3", comment: "结局", content: "结局内容", spoiler: 3 }
    ],
    directorDefinitions: [{
      id: "dd1", title: "导演蓝图",
      stages: [
        { id: "stage-00", title: STAGE_TITLES[0], description: "第一幕概况", nodeIds: ["n1"], opening: { text: "第一幕开场" } },
        { id: "stage-01", title: STAGE_TITLES[1], description: "第二幕概况", nodeIds: ["n2"], opening: { text: "第二幕开场" } },
        { id: "stage-02", title: STAGE_TITLES[2], description: "第三幕概况", nodeIds: ["n3"], opening: { text: "第三幕开场" } }
      ],
      nodes: [
        { id: "n1", stageId: "stage-00", title: NODE_TITLES[0], intent: "初遇" },
        { id: "n2", stageId: "stage-01", title: NODE_TITLES[1], intent: "秘密" },
        { id: "n3", stageId: "stage-02", title: NODE_TITLES[2], intent: "终局" }
      ],
      characters: [{ id: "c1", name: "甲" }, { id: "c2", name: "乙" }]
    }]
  };
  return {
    run, cards, worldcard,
    plot: { 甲: "【甲 · 原著脉络】少年远行，中期转折，终局登基。" },
    images: []
  };
}

(async () => {
  /* ============ 1. 导出封存包 ============ */
  const book = mkMultiAct();
  const pack = await E.buildPack(book, {
    id: "ava.multiact", version: "1.0.0", authorName: "Ava",
    now: "2026-12-13T00:00:00.000Z", seal: true, loadImage: () => Promise.resolve(null)
  });
  const man = pack.manifest;
  eq("导出的 spoiler_policy=sealed", man.spoiler_policy, "sealed");
  t("返回 seal 信息", !!pack.seal && pack.seal.applied === true);
  eq("封存幕数=2（第2/3幕）", man.sealed.length, 2);
  eq("封存幕 act 连续", man.sealed.map(s => s.act), [2, 3]);
  t("每幕路径 sealed/act_<n>.bin", man.sealed.every(s => s.path === "sealed/act_" + s.act + ".bin"));
  t("每幕记明文 sha256 承诺", man.sealed.every(s => /^[0-9a-f]{64}$/.test(s.sha256)));
  t("manifest 记 seal_base_sha256", /^[0-9a-f]{64}$/.test(man.seal_base_sha256));
  t("manifest 自身过 M1 校验", M.validateManifest(man).ok);

  const back = await Z.readZip(pack.bytes);
  t("包内有 sealed/act_2.bin", !!back.files["sealed/act_2.bin"]);
  t("包内有 sealed/act_3.bin", !!back.files["sealed/act_3.bin"]);
  const sealPaths = new Set(man.sealed.map(s => s.path));

  /* 坏分幕数据不应在导出拆分阶段直接崩溃 */
  const malformedStages = mkMultiAct();
  malformedStages.worldcard.directorDefinitions[0].stages[0] = null;
  let malformedSplit = null;
  try{ malformedSplit = SEAL.splitForSeal(malformedStages); }catch(e){ malformedSplit = e; }
  t("坏 stage 输入不抛异常", !(malformedSplit instanceof Error));
  t("坏 stage 输入不执行封存", malformedSplit && malformedSplit.applied === false);

  /* ============ 2. 明文/manifest 搜不到结局词 ============ */

  let plainAll = text(back.files["manifest.json"]);
  Object.keys(back.files).forEach(p => { if (!sealPaths.has(p)) plainAll += "\n" + text(back.files[p]); });
  TERMS.forEach(term => t("明文与 manifest 零命中「" + term + "」", plainAll.indexOf(term) < 0));

  /* 明文结构：第 1 幕保留，后续幕只剩骨架 */
  const plainRun = JSON.parse(text(back.files["data/run.json"]));
  const plainCards = JSON.parse(text(back.files["data/cards.json"]));
  const plainWc = JSON.parse(text(back.files["data/worldcard.json"]));
  t("明文 run 不再带 plot（整段进封存）", plainRun.plot === undefined);
  t("明文 run 不再带 outline/sections", plainRun.outline_md === undefined && plainRun.sections === undefined);
  t("明文 run 不带 foreshadowing（在独立文件里）", plainRun.foreshadowing === undefined);
  t("明文 arcs 只留起点", plainRun.arcs[0].arc_start === "少年" && plainRun.arcs[0].arc_end === undefined && plainRun.arcs[0].arc_mid === undefined);
  const plainFs = JSON.parse(text(back.files["data/foreshadowing.json"]));
  t("明文蓄意伏笔已切走（独立文件只留未兑现钩子）", plainFs.length === 1 && plainFs[0].hook === "公开线索" && plainFs[0].evidence === undefined);
  t("明文 cards 无终局字段", plainCards[0].fields.arc_end === undefined && plainCards[0].fields.timeline_stage === undefined && plainCards[0].fields.arc_mid === undefined);
  t("明文 card md 终局行已剥", plainCards[0].md.indexOf("arc_end") < 0 && plainCards[0].md.indexOf("timeline_stage") < 0 && plainCards[0].md.indexOf("core_identity") >= 0);
  t("明文 profile md 终局行已剥", plainRun.profiles[0].md.indexOf("arc_end") < 0 && plainRun.profiles[0].md.indexOf("core_identity") >= 0);
  eq("明文世界书只留 spoiler 0/1", plainWc.worldBookEntries.map(e => e.spoiler), [0, 1]);
  eq("明文 run.worldbook 只留 spoiler 0/1", plainRun.worldbook.map(e => e.spoiler), [0, 1]);
  eq("明文导演分幕只留骨架 3 幕", plainWc.directorDefinitions[0].stages.length, 3);
  eq("明文第 1 幕标题保留", plainWc.directorDefinitions[0].stages[0].title, STAGE_TITLES[0]);
  t("明文后续幕标题变骨架", plainWc.directorDefinitions[0].stages[1].title.indexOf("第 2 幕") === 0 && plainWc.directorDefinitions[0].stages[2].title.indexOf("第 3 幕") === 0);
  eq("明文导演节点只留第 1 幕", plainWc.directorDefinitions[0].nodes.map(n => n.id), ["n1"]);
  t("第 2 幕开场不在明文", plainAll.indexOf("第二幕开场") < 0);

  /* ============ 3. 逐幕解密数据正确 ============ */
  const act2 = JSON.parse(text(await SEAL.decryptAct(man.seal_base_sha256, 2, back.files["sealed/act_2.bin"], man.sealed[0].sha256)));
  eq("第2幕真标题", act2.stage.title, STAGE_TITLES[1]);
  eq("第2幕节点", act2.nodes.map(n => n.id), ["n2"]);
  t("第2幕含 plot", !!act2.plot && act2.plot["甲"].indexOf("终局登基") >= 0);
  t("第2幕含 outline/sections", !!act2.runExtra && !!act2.runExtra.outline_md && Array.isArray(act2.runExtra.sections));
  t("第2幕含 spoiler2 世界书", act2.worldbook.some(e => e.uid === "w2") && act2.worldbook.some(e => e.uid === "e2"));
  t("第2幕含已兑现伏笔", act2.foreshadowing.some(f => f.hook === "秘密血脉"));
  const act3 = JSON.parse(text(await SEAL.decryptAct(man.seal_base_sha256, 3, back.files["sealed/act_3.bin"], man.sealed[1].sha256)));
  eq("第3幕真标题", act3.stage.title, STAGE_TITLES[2]);
  eq("第3幕节点", act3.nodes.map(n => n.id), ["n3"]);
  t("第3幕含角色终局字段", act3.cards.some(c => c.name === "甲" && c.fields.arc_end === "终局登基" && c.fields.timeline_stage === "终章"));
  t("第3幕含 arcs 终局", act3.arcs.some(a => a.character === "甲" && a.arc_end === "终局登基"));
  t("第3幕含 spoiler3 世界书", act3.worldbook.some(e => e.uid === "w3") && act3.worldbook.some(e => e.uid === "e3"));
  /* act2/act3 都带 stage opening（后续幕开场） */
  eq("第3幕开场进封存", act3.stage.opening.text, "第三幕开场");

  /* ============ 4. 篡改/密钥不符 → 解密失败 ============ */
  const tampered = new Uint8Array(back.files["sealed/act_2.bin"]);
  tampered[tampered.length - 1] ^= 0xFF;
  await expectErr("篡改密文末字节 → 解密失败", ["E_SEAL_DECRYPT", "E_SEAL_COMMIT"], () => SEAL.decryptAct(man.seal_base_sha256, 2, tampered, man.sealed[0].sha256));
  const wrongAct = new Uint8Array(back.files["sealed/act_2.bin"]);
  await expectErr("用第 3 幕 key 解第 2 幕 → 失败", "E_SEAL_DECRYPT", () => SEAL.decryptAct(man.seal_base_sha256, 3, wrongAct, man.sealed[0].sha256));
  await expectErr("明文承诺哈希不符 → 失败", "E_SEAL_COMMIT", () => SEAL.decryptAct(man.seal_base_sha256, 2, back.files["sealed/act_2.bin"], "0".repeat(64)));
  await expectErr("非封存格式 → 失败", "E_SEAL_FORMAT", () => SEAL.decryptAct(man.seal_base_sha256, 2, bytes("plain"), null));

  /* ============ 5. 明文埋剧透词 → 阻断导出 ============ */
  const leak = mkMultiAct();
  leak.run.summaryExtra = "风起云涌的秘密";
  const leakPack = await E.buildPack(leak, { id: "ava.leak", seal: true, summary: "这本书讲的是风起云涌的秘密", loadImage: () => Promise.resolve(null) }).then(() => null, e => e);
  t("简介命中期盼幕标题 → E_SPOILER", !!leakPack && leakPack.code === "E_SPOILER");
  t("阻断时列出命中位置", !!leakPack && Array.isArray(leakPack.detail) && leakPack.detail.some(h => h.path.indexOf("manifest.summary") >= 0));
  const leak2 = mkMultiAct();
  leak2.worldcard.worldBookEntries[0].content = "这里顺手写了秘密揭晓的夜晚";
  const leak2Pack = await E.buildPack(leak2, { id: "ava.leak2", seal: true, loadImage: () => Promise.resolve(null) }).then(() => null, e => e);
  t("明文 0 级世界书写入后续节点标题 → E_SPOILER", !!leak2Pack && leak2Pack.code === "E_SPOILER");
  t("命中位置指向 worldcard 条目", !!leak2Pack && leak2Pack.detail.some(h => h.path.indexOf("worldcard") >= 0));

  /* ============ 6. 导入：封存清单校验 + 预览零剧透 ============ */
  const parsed = await I.parsePack(pack.bytes);
  eq("导入后 spoiler_policy=sealed", parsed.manifest.spoiler_policy, "sealed");
  t("导入 warn 标封存幕", parsed.warnings.some(w => w.code === "sealed_pack"));
  t("导入不清洗掉 sealed 文件", parsed.files.has("sealed/act_2.bin"));
  const html = P.renderPreviewHTML(parsed, {});
  TERMS.forEach(term => t("预览串零出现「" + term + "」", html.indexOf(term) < 0));
  t("预览串不出现后续幕开场", html.indexOf("第二幕开场") < 0 && html.indexOf("第三幕开场") < 0);
  t("预览串不出现终局字段值", html.indexOf("终局登基") < 0 && html.indexOf("终章") < 0);

  const badMeta = [
    { code: "sealed_missing", manifest: { spoiler_policy: "sealed", seal_base_sha256: man.seal_base_sha256, sealed: [] }, files: new Map() },
    { code: "seal_base_bad", manifest: { spoiler_policy: "sealed", sealed: man.sealed }, files: new Map() },
    { code: "sealed_path", manifest: { spoiler_policy: "sealed", seal_base_sha256: man.seal_base_sha256, sealed: [{ act: 2, path: "sealed/nope.bin", sha256: man.sealed[0].sha256 }] }, files: new Map() },
    { code: "sealed_act", manifest: { spoiler_policy: "sealed", seal_base_sha256: man.seal_base_sha256, sealed: [{ act: 1, path: "sealed/act_1.bin", sha256: man.sealed[0].sha256 }] }, files: new Map() },
    { code: "sealed_sha", manifest: { spoiler_policy: "sealed", seal_base_sha256: man.seal_base_sha256, sealed: [{ act: 2, path: "sealed/act_2.bin", sha256: "x" }] }, files: new Map() },
    { code: "sealed_file_missing", manifest: { spoiler_policy: "sealed", seal_base_sha256: man.seal_base_sha256, sealed: man.sealed }, files: new Map() }
  ];
  badMeta.forEach(bm => {
    const v = SEAL.validateSealedManifest(bm.manifest, bm.files);
    t("封存清单拒绝 " + bm.code, !v.ok && v.errors.some(e => e.code === bm.code), v.errors);
  });
  const okMeta = SEAL.validateSealedManifest(man, parsed.files);
  t("合法封存清单通过", okMeta.ok === true);

  /* ============ 7. 运行时逐幕解锁（只进内存） ============ */
  const runId = "fspk_multiact_test";
  const D = global.window.__DATA__;
  D.runs[runId] = JSON.parse(JSON.stringify(parsed.data.run)); D.runs[runId].run_id = runId;
  D.rp_cards[runId] = JSON.parse(JSON.stringify(parsed.data.cards));
  global.window["__WORLDCARD_" + runId] = JSON.parse(JSON.stringify(parsed.data.worldcard));
  global.window.CHAR_PLOTS[runId] = { 甲: "明文阶段" };
  SEAL.unregister(runId);
  SEAL.registerPack(runId, { manifest: man, files: parsed.files });

  const stageId = i => "stage-0" + i;
  /* 同一幕并发解锁只应读取/解密一次，避免重复注入和重复耗时 */
  const concurrentRunId = "fspk_multiact_concurrent_test";
  D.runs[concurrentRunId] = JSON.parse(JSON.stringify(parsed.data.run)); D.runs[concurrentRunId].run_id = concurrentRunId;
  D.rp_cards[concurrentRunId] = JSON.parse(JSON.stringify(parsed.data.cards));
  global.window["__WORLDCARD_" + concurrentRunId] = JSON.parse(JSON.stringify(parsed.data.worldcard));
  const concurrentFiles = new Map(parsed.files);
  let concurrentGets = 0;
  const originalConcurrentGet = concurrentFiles.get.bind(concurrentFiles);
  concurrentFiles.get = p => { concurrentGets++; return originalConcurrentGet(p); };
  SEAL.registerPack(concurrentRunId, { manifest: man, files: concurrentFiles });
  const concurrentResults = await Promise.all([
    SEAL.unlockAct(concurrentRunId, 2), SEAL.unlockAct(concurrentRunId, 2)
  ]);
  eq("并发解锁结果相同", concurrentResults[0].act, concurrentResults[1].act);
  eq("并发解锁只读取一次密文", concurrentGets, 1);
  SEAL.unregister(concurrentRunId);

  /* 坏封存 JSON 缺失 run.arcs 时，注入应初始化容器而不是崩溃 */
  const malformedArcsRunId = "fspk_malformed_arcs_test";
  D.runs[malformedArcsRunId] = JSON.parse(JSON.stringify(parsed.data.run));
  delete D.runs[malformedArcsRunId].arcs;
  D.rp_cards[malformedArcsRunId] = [];
  global.window["__WORLDCARD_" + malformedArcsRunId] = JSON.parse(JSON.stringify(parsed.data.worldcard));
  let malformedArcsError = null;
  try{
    SEAL.injectAct(malformedArcsRunId, { act: 3, arcs: [{ character: "甲", arc_end: "终局" }] });
  }catch(e){ malformedArcsError = e; }
  t("缺失 run.arcs 不抛异常", !malformedArcsError);
  t("缺失 run.arcs 初始化并注入", Array.isArray(D.runs[malformedArcsRunId].arcs) && D.runs[malformedArcsRunId].arcs[0].arc_end === "终局");

  /* 进第 1 幕不解锁任何封存幕 */

  eq("第 1 幕不解锁", await SEAL.unlockForStage(runId, stageId(0)), []);
  const wc1 = global.window["__WORLDCARD_" + runId];
  t("第1幕时第2幕仍是骨架", wc1.directorDefinitions[0].stages[1].title.indexOf("第 2 幕") === 0);
  t("第1幕时第2幕节点未注入", wc1.directorDefinitions[0].nodes.every(n => n.id !== "n2"));
  t("第1幕时终局字段未注入", D.rp_cards[runId][0].fields.arc_end === undefined);

  /* 进第 2 幕：解锁 act2，act3 仍封存 */
  eq("第 2 幕解锁 act2", await SEAL.unlockForStage(runId, stageId(1)), [2]);
  const wc2 = global.window["__WORLDCARD_" + runId];
  eq("第2幕真标题已注入", wc2.directorDefinitions[0].stages[1].title, STAGE_TITLES[1]);
  t("第2幕节点已注入", wc2.directorDefinitions[0].nodes.some(n => n.id === "n2"));
  t("第2幕世界书 spoiler2 已注入", wc2.worldBookEntries.some(e => e.uid === "e2"));
  t("第2幕 plot 已注入 CHAR_PLOTS", global.window.CHAR_PLOTS[runId]["甲"].indexOf("终局登基") >= 0);
  const wc2text = JSON.stringify(wc2);
  t("未解锁的第3幕数据仍未出现", wc2text.indexOf(STAGE_TITLES[2]) < 0 && wc2text.indexOf("n3") < 0);
  t("第3幕终局字段仍未注入", D.rp_cards[runId][0].fields.arc_end === undefined);
  t("第2幕已兑现伏笔已注入", (D.runs[runId].foreshadowing || []).some(f => f.hook === "秘密血脉"));

  /* 进第 3 幕：解锁 act3 */
  eq("第 3 幕解锁 act3", await SEAL.unlockForStage(runId, stageId(2)), [3]);
  const wc3 = global.window["__WORLDCARD_" + runId];
  eq("第3幕真标题已注入", wc3.directorDefinitions[0].stages[2].title, STAGE_TITLES[2]);
  t("第3幕节点已注入", wc3.directorDefinitions[0].nodes.some(n => n.id === "n3"));
  t("第3幕世界书 spoiler3 已注入", wc3.worldBookEntries.some(e => e.uid === "e3"));
  eq("终局字段注入到卡", D.rp_cards[runId][0].fields.arc_end, "终局登基");
  t("arcs 终局字段合并", D.runs[runId].arcs.some(a => a.character === "甲" && a.arc_end === "终局登基"));

  /* 幂等 */
  eq("重复解锁不再解密", await SEAL.unlockForStage(runId, stageId(2)), []);

  /* syncRun 从存档进度补解锁 */
  SEAL.unregister(runId);
  D.runs[runId] = JSON.parse(JSON.stringify(parsed.data.run)); D.runs[runId].run_id = runId;
  D.rp_cards[runId] = JSON.parse(JSON.stringify(parsed.data.cards));
  global.window["__WORLDCARD_" + runId] = JSON.parse(JSON.stringify(parsed.data.worldcard));
  SEAL.registerPack(runId, { manifest: man, files: parsed.files });
  global.RP_PLOTRUN = { allStates: () => [{ runId: runId, stageId: "stage-01", updatedAt: 1 }] };
  eq("syncRun 按进度解锁 act2", await SEAL.syncRun(runId), [2]);
  delete global.RP_PLOTRUN;

  /* 密钥不符（manifest 被改成别的 base）→ 解锁报错不崩 */
  SEAL.unregister(runId);
  const badMan = JSON.parse(JSON.stringify(man));
  badMan.seal_base_sha256 = "f".repeat(64);
  SEAL.registerPack(runId, { manifest: badMan, files: parsed.files });
  await expectErr("seal_base 不符 → 解锁失败", "E_SEAL_DECRYPT", () => SEAL.unlockAct(runId, 2));
  SEAL.unregister(runId);

  /* attachHooks 可在入口函数稍后出现时重试绑定 */
  const savedPlotlineStart = global.window.plotlineStart;
  const savedPlotlineWrapped = global.window.__fspkPlotlineWrapped;
  delete global.window.plotlineStart;
  delete global.window.__fspkPlotlineWrapped;
  SEAL.attachHooks();
  let hookCalls = 0;
  global.window.plotlineStart = () => { hookCalls++; };
  SEAL.attachHooks();
  t("plotlineStart 后出现时可补绑", global.window.__fspkPlotlineWrapped === true);
  global.window.plotlineStart("builtin", "stage-00");
  eq("补绑后的 plotlineStart 可调用", hookCalls, 1);
  if(savedPlotlineStart === undefined) delete global.window.plotlineStart;
  else global.window.plotlineStart = savedPlotlineStart;
  if(savedPlotlineWrapped === undefined) delete global.window.__fspkPlotlineWrapped;
  else global.window.__fspkPlotlineWrapped = savedPlotlineWrapped;

  /* ============ 8. 不落盘明文：源码静态检查 ============ */

  const src = fs.readFileSync(path.join(__dirname, "../www/js/fspk_seal.js"), "utf8");
  t("封存模块不写 localStorage", !/localStorage\.(setItem|removeItem)/.test(src));
  t("封存模块不写 NDFILE/IDB", !/NDFILE|indexedDB/.test(src));
  t("明文只存在内存（injectAct 无持久化调用）", !/RP_STORE|savesStoreSet|saveHist/.test(src));
  const exp = fs.readFileSync(path.join(__dirname, "../www/js/fspk_export.js"), "utf8");
  t("export 写明 seal_base 避免成环", exp.indexOf("seal_base_sha256") >= 0 && exp.indexOf("避免与密文成环") >= 0);
  t("exportRun 默认分幕封存（MVP 拍板）", /opts\.seal === undefined\).*opts\.seal = true/.test(exp));
  const htmlSrc = fs.readFileSync(path.join(__dirname, "../www/index.html"), "utf8");
  /* PF-6：fspk 整组懒加载，组内序 zip 先于 seal */
  const lazyS = fs.readFileSync(path.join(__dirname, "../www/rp/lazy.js"), "utf8");
  t("fspk_seal 在 PF-6 懒加载组（zip 之后，index 不静态引入）",
    htmlSrc.indexOf('src="js/fspk_seal.js"') === -1
    && lazyS.indexOf('"js/fspk_seal.js"') > lazyS.indexOf('"js/fspk_zip.js"'));

  console.log(`\n${pass} passed / ${fail} failed`);
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
