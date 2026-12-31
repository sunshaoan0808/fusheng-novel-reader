/* M8 剧本包接入书库/运行时回归（剧本包传播 MVP）
 * 覆盖：包数据注入 __DATA__.runs/rp_cards/__WORLDCARD_/CHAR_PLOTS、INDEX 导入条目、
 *       封面/立绘 blob 注入、内置书不受影响、损坏包可标可删、删包清理运行时与命名空间、
 *       书库渲染接线（徽标/删除按钮/data-* 委托）静态断言。
 * 不测真实聊天：M8 复用现有 openRun/chatWith；e2e 里跑真实进聊链路。 */
"use strict";
const fs = require("fs");
const path = require("path");

/* 先造出浏览器形状的最小全局，再加载被侧面（模块里读 window/INDEX 裸名） */
global.window = {
  __DATA__: { runs: {}, rp_cards: {}, index: [] },
  CHARIMG: {}, CHARAVATAR: {}, CHAR_PLOTS: {}, BOOKCOVER: {}
};
global.INDEX = [];
global.INDEX.push({ run_id: "qinganlu", novel: "清安录", characters: ["凌安"], n_chunks: 53, has_plot: true, has_worldcard: true });

const M = require("../www/js/fspk_manifest.js");
const E = require("../www/js/fspk_export.js");
const I = require("../www/js/fspk_import.js");
const S = require("../www/js/fspk_store.js");
const B = require("../www/js/fspk_book.js");

let pass = 0, fail = 0;
const t = (n, c, extra) => { c ? pass++ : (fail++, console.log("FAIL:", n, extra !== undefined ? JSON.stringify(extra) : "")); };
const eq = (n, a, b) => t(n + " (got " + JSON.stringify(a) + ")", JSON.stringify(a) === JSON.stringify(b));

const PNG = new Uint8Array([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A, 1, 2, 3, 4]);
const JPG = new Uint8Array([0xFF, 0xD8, 0xFF, 0xE0, 5, 6, 7, 8]);

function mkBook(over){
  over = over || {};
  return {
    run: {
      run_id: "mybook", novel: over.novel || "我的书", characters: ["甲", "乙"],
      scope: null, n_chunks: 3,
      profiles: [{ name: "甲", md: "- core_identity: 少年" }, { name: "乙", md: "- core_identity: 少女" }],
      outline_md: "# 大纲", sections: [], relations: [], worldbook: [],
      conflicts: [], arcs: [], foretell: null, zhipi: null, methodology: null,
      openings: { 甲: [{ situation: "初遇", text: "风起了。" }] }, corrections: []
    },
    cards: [
      { name: "甲", fields: { core_identity: "少年" }, md: "## 甲" },
      { name: "乙", fields: { core_identity: "少女" }, md: "## 乙" }
    ],
    worldcard: {
      id: "worldcard-mybook", name: "我的世界", description: "设定",
      worldBookEntries: [{ uid: "e1", comment: "概览", content: "设定", spoiler: 0 }]
    },
    plot: { 甲: "【甲】少年远行" },
    images: [
      { kind: "cover", path: "cover.png", bytes: PNG, ext: "png" },
      { kind: "char", path: "img/char/甲.jpg", bytes: JPG, ext: "jpg" },
      { kind: "avatar", path: "img/avatar/甲.png", bytes: PNG, ext: "png" }
    ]
  };
}
async function buildParsed(o){
  o = o || {};
  const pack = await E.buildPack(mkBook(o), {
    id: o.id || "ava.mybook", version: o.version || "1.0.0", authorName: "Ava",
    now: "2026-12-13T00:00:00.000Z", loadImage: () => Promise.resolve(null)
  });
  return await I.parsePack(pack.bytes);
}

(async () => {
  const be = S.memoryBackend();
  S.setBackend(be);
  const parsed = await buildParsed({});
  const cr = await S.commitPack(parsed, {});
  eq("先提交成功", cr.action, "add");
  const runId = cr.runId;
  t("包 run_id 由包 id 派生", runId.indexOf("ava_mybook") >= 0 && runId !== "mybook", runId);

  B._reset();
  const ok = await B.loadAll();
  t("loadAll 不抛错", ok !== false);

  /* ============ 1. 索引与运行时注入 ============ */
  const idx = global.INDEX;
  const entry = idx.find(x => x.run_id === runId);
  t("书库 INDEX 出现导入书", !!entry, idx.map(x => x.run_id));
  eq("导入条目标 fspk", entry.fspk, true);
  eq("导入条目 novel/characters", [entry.novel, entry.characters.length], ["我的书", 2]);
  t("导入条目未验证作者标记", entry.unofficial === true);
  eq("内置 qinganlu 仍在且未被改", idx.filter(x => x.run_id === "qinganlu").length, 1);
  t("内置条目无 fspk 标记", idx.find(x => x.run_id === "qinganlu").fspk === undefined);

  const D = global.window.__DATA__;
  t("run 数据注入 __DATA__.runs[packRunId]", !!D.runs[runId]);
  eq("run.run_id 被改写为 packRunId（聊天/存档键带包命名空间）", D.runs[runId].run_id, runId);
  eq("run.novel 来自包", D.runs[runId].novel, "我的书");
  t("cards 注入 __DATA__.rp_cards[packRunId]", Array.isArray(D.rp_cards[runId]) && D.rp_cards[runId].length === 2);
  t("worldcard 注入 __WORLDCARD_<packRunId>", !!global.window["__WORLDCARD_" + runId]);
  t("CHAR_PLOTS 注入", !!global.window.CHAR_PLOTS[runId] && global.window.CHAR_PLOTS[runId].甲);
  t("run.openings 保留（进聊选开场可用）", !!D.runs[runId].openings.甲[0].text);

  /* ============ 2. 图片 blob / 映射 ============ */
  const cv = B.coverFor(runId);
  t("封面 blob URL 可按包取", typeof cv === "string" && cv.indexOf("blob:") === 0, cv);
  t("立绘注入 CHARIMG（小说名|人物名）", typeof global.window.CHARIMG["我的书|甲"] === "string");
  t("头像注入 CHARAVATAR", typeof global.window.CHARAVATAR["我的书|甲"] === "string");

  /* 重复扫描同一包不应重新生成 blob URL */
  const oldCreateObjectURL = URL.createObjectURL;
  let duplicateBlobCount = 0;
  URL.createObjectURL = function(blob){ duplicateBlobCount++; return oldCreateObjectURL.call(this, blob); };
  await B.loadAll();
  URL.createObjectURL = oldCreateObjectURL;
  t("重复 loadAll 不重复创建图片 blob URL", duplicateBlobCount === 0, duplicateBlobCount);

  /* 坏包即使 run.json 可读，也不能因 manifest 缺失把加载链打崩 */
  let malformedResult = "unset";
  try{
    malformedResult = B.injectPack({
      record: { id: "malformed.pack", run_id: "fspk_malformed", novel: "坏包" },
      files: new Map([["data/run.json", new TextEncoder().encode(JSON.stringify({ novel: "坏包" }))]])
    });
  }catch(e){ malformedResult = "threw: " + e.message; }
  t("缺 manifest 的坏包不抛异常", malformedResult === null, malformedResult);

  /* 已提交但运行时激活失败时，不应提示为完全成功 */
  let activationToast = "";
  global.toast = (m) => { activationToast = m; };
  const oldLoadPack = S.loadPack;
  S.loadPack = async () => null;
  const activationFail = await B.importParsed(await buildParsed({ id: "ava.activation-fail" }), {});
  S.loadPack = oldLoadPack;
  t("激活失败标记为未完成", activationFail && activationFail.activated === false, activationFail);
  t("激活失败不提示已导入成功", !/已导入《/.test(activationToast), activationToast);
  await S.deletePack("ava.activation-fail");

  const oldGet = be.get;
  let missIndexOnce = true, indexReadError;
  be.get = k => {
    if(k === S.INDEX_KEY && missIndexOnce){ missIndexOnce = false; return Promise.reject(new Error("索引拒读")); }
    return oldGet(k);
  };
  const beforeFailedImport = be.snapshot();
  activationToast = "";
  try{ await B.importParsed(await buildParsed({ id: "ava.index-fail" }), {}); }
  catch(e){ indexReadError = e; }
  finally{ be.get = oldGet; }
  t("书架导入将首次索引失败交给预览层处理", indexReadError && indexReadError.code === "E_INDEX_READ");
  t("首次索引拒读不修改书架或提示成功", !/已导入/.test(activationToast) &&
    JSON.stringify(be.snapshot()) === JSON.stringify(beforeFailedImport));

  /* ============ 3. 损坏包：标损坏且可删除 ============ */
  await be.set(S.packKey("ghost.pack"), "not a pack");
  const ghost = { id: "ghost.pack", run_id: S.makeRunId("ghost.pack"), version: "1.0.0", pack_sha256: "x", title: "坏包", novel: "坏书", status: "ok" };
  const idx2 = await S.readIndex();
  idx2.push(ghost);
  await S.writeIndex(idx2);
  await B.loadAll();
  const gEntry = global.INDEX.find(x => x.run_id === ghost.run_id);
  t("损坏包在书库可见（可删）", !!gEntry && gEntry.fspk_corrupt === true);
  let msg = "";
  global.uiMessage = (title, text) => { msg = text; };
  B.openBook(ghost.run_id);
  t("点损坏包给可读提示", /损坏|删除/.test(msg));

  /* 存储删除失败应转成可处理的失败结果，不产生未处理 rejection */
  global.uiConfirm = async () => true;
  let deleteFailureToast = "";
  global.toast = (m) => { deleteFailureToast = m; };
  const oldDeletePack = S.deletePack;
  S.deletePack = async () => { throw new Error("quota"); };
  let deleteFailureResult = "unset", deleteFailureThrew = false;
  try{ deleteFailureResult = await B.confirmDelete("ava.mybook"); }
  catch(e){ deleteFailureThrew = true; }
  S.deletePack = oldDeletePack;
  t("删除存储失败不抛未处理异常", !deleteFailureThrew && deleteFailureResult === false, deleteFailureResult);
  t("删除存储失败给出提示", /失败/.test(deleteFailureToast), deleteFailureToast);

  /* 走真实 deletePack：底层拒删不得清运行时或报成功。 */
  const refusedChat = "nd_chat_" + runId + "_甲";
  await be.set(refusedChat, "[]");
  const oldRemove = be.remove;
  be.remove = k => k === refusedChat ? Promise.resolve(false) : oldRemove(k);
  deleteFailureToast = "";
  const refused = await B.confirmDelete("ava.mybook");
  be.remove = oldRemove;
  t("底层未删聊天时 UI 不报成功", refused === false && /失败/.test(deleteFailureToast) && !/已删除/.test(deleteFailureToast));
  t("底层未删聊天时运行时条目保留", idx.some(x => x.run_id === runId) && !!D.runs[runId]);
  if(refused) await B.loadAll();

  /* ============ 4. 删包：索引 + blob + 存档命名空间 + 运行时 ============ */
  await be.set("nd_chat_" + runId + "_甲", "[]");
  await be.set("nd_saves_nd_chat_" + runId + "_甲", "[]");
  await be.set("nd_mem2_" + runId + "_甲", "{}");
  await be.set("nd_chat_qinganlu_凌安", "[]");
  global.uiConfirm = async () => true;
  let toastMsg = "";
  global.toast = (m) => { toastMsg = m; };
  const del = await B.confirmDelete("ava.mybook");
  t("删包成功", del === true);
  t("P1-10 删包摘除已撤销立绘", !global.window.CHARIMG["我的书|甲"]);
  t("P1-10 删包摘除已撤销头像", !global.window.CHARAVATAR["我的书|甲"]);
  t("运行时 run 已清", !global.window.__DATA__.runs[runId]);
  t("运行时 cards 已清", !global.window.__DATA__.rp_cards[runId]);
  t("worldcard 全局已清", !global.window["__WORLDCARD_" + runId]);
  t("INDEX 条目已清", !global.INDEX.find(x => x.run_id === runId));
  eq("包 blob 已清", await be.get(S.packKey("ava.mybook")), null);
  eq("聊天命名空间已清", await be.get("nd_chat_" + runId + "_甲"), null);
  eq("存档命名空间已清", await be.get("nd_saves_nd_chat_" + runId + "_甲"), null);
  eq("内置书聊天键不受影响", await be.get("nd_chat_qinganlu_凌安"), "[]");
  t("删除提示含书名", /删除/.test(toastMsg), toastMsg);

  /* 删损坏包也走同一入口 */
  global.uiConfirm = async () => true;
  const delGhost = await B.confirmDelete("ghost.pack");
  t("损坏包可删除", delGhost === true);
  t("损坏包 INDEX 条目已清", !global.INDEX.find(x => x.run_id === ghost.run_id));

  /* ============ 5. 空白状态：没有导入包时 loadAll 不动内置 ============ */
  B._reset();
  await B.loadAll();
  eq("无包时 INDEX 仍为 1 条内置", global.INDEX.length, 1);

  /* ============ 6. 源码静态：书库接线 / 无 onclick 拼包字段 ============ */
  const shelf = fs.readFileSync(path.join(__dirname, "../www/js/app_shelf.js"), "utf8");
  t("书库导入徽标接线", shelf.indexOf("_fspkBadge") >= 0 && shelf.indexOf("导入") >= 0);
  t("书库未验证作者标记", shelf.indexOf("未验证作者") >= 0);
  t("删包按钮走 data-fspk-del", shelf.indexOf("data-fspk-del") >= 0);
  t("导入书卡片走 data-fspk-book 委托（损坏包不进 openRun）", shelf.indexOf("data-fspk-book") >= 0);
  const bookSrc = fs.readFileSync(path.join(__dirname, "../www/js/fspk_book.js"), "utf8");
  t("删除/打开委托用 data-* + 捕获阶段", bookSrc.indexOf("data-fspk-del") >= 0 && bookSrc.indexOf("installBookOpenDelegation") >= 0);
  t("封面按包注入（coverFor）", bookSrc.indexOf("coverFor") >= 0);
  t("不新增 onclick 拼包字段", !/onclick=.*\$\{.*manifest/.test(bookSrc));
  const html = fs.readFileSync(path.join(__dirname, "../www/index.html"), "utf8");
  /* PF-6：fspk_book 在懒加载组末尾（拉组时 app.js 早已就绪），index 不静态引入 */
  const lazyB = fs.readFileSync(path.join(__dirname, "../www/rp/lazy.js"), "utf8");
  t("fspk_book 在 PF-6 懒加载组（组内最后）",
    html.indexOf('src="js/fspk_book.js"') === -1
    && lazyB.indexOf('"js/fspk_book.js"') > lazyB.indexOf('"js/fspk_preview.js"'));

  console.log(`\n${pass} passed / ${fail} failed`);
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
