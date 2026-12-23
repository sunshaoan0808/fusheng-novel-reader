/* M2 剧本包导出回归（剧本包传播 MVP）
 * 覆盖：白名单取字段、original_ / event_calendar_ / consistency_ 前缀硬排除、Soul 私有记忆递归剥离、
 *       sha256/files[]/pack_sha256、rating 默认 mature、worldcard 缺标注 spoiler=2、
 *       .fusheng.zip 命名、图跳过与列明、原生桥 sharePackFile 预留 + 下载兜底。
 * 零依赖：合成一本小书，全程走 FSPK_EXPORT/FSPK_ZIP/FSPK_MANIFEST 双环境模块。 */
"use strict";
const M = require("../www/js/fspk_manifest.js");
const Z = require("../www/js/fspk_zip.js");
const E = require("../www/js/fspk_export.js");
const crypto = require("crypto");

let pass = 0, fail = 0;
const t = (n, c) => { c ? pass++ : (fail++, console.log("FAIL:", n)); };
const eq = (n, a, b) => t(n + " (got " + JSON.stringify(a) + ")", JSON.stringify(a) === JSON.stringify(b));

/* ── 合成小书：故意塞入原著全文样本、管线中间产物、玩家私有记忆 ── */
const ORIGINAL_SAMPLE = "ORIGINAL_SECRET_TEXT_原著全文样本_不可进包";
const MEMORY_SAMPLE = "MEMORY_SECRET_玩家的私有记忆_不可进包";
const TRAJ_SAMPLE = "TRAJECTORY_SECRET_行动日志_不可进包";
function mkBook(){
  return {
    run: {
      run_id: "qinganlu", novel: "清安录", characters: ["凌安", "苏清婉"], scope: null, n_chunks: 3,
      profiles: [{name: "凌安", md: "## 凌安\n修仙者"}],
      outline_md: "# 大纲",
      sections: [{title: "第一章", summary: "开场"}],
      relations: [{source_character: "凌安", target_character: "苏清婉", relationship_summary: "同行"}],
      worldbook: [
        {uid: "wb1", comment: "世界概览", content: "修仙世界", spoiler: 1, novelProvenance: ORIGINAL_SAMPLE},
        {uid: "wb2", comment: "未标注剧透等级", content: "结局相关设定"},
        {uid: "wb3", comment: "未知等级", content: "秘密", spoiler: 99}
      ],
      arcs: [{character: "凌安", arc_type: "成长", arc_end: "飞升"}],
      openings: {凌安: [{situation: "夜里", text: "夜里风紧。"}]},
      corrections: [],
      foreshadowing: [{hook: "禁忌血脉", status: "open"}],
      /* ↓ 这些必须被硬排除 / 剥离 */
      original_text: ORIGINAL_SAMPLE,
      original_hui: ["原文第一回", ORIGINAL_SAMPLE],
      event_calendar_events: [{date: "1999-01-01", event: "不应出现"}],
      consistency_report: {issues: ["不应出现"]},
      __window_wrapper: {leak: "不应出现"},
      methodology: {prompt: "内部方法学"}
    },
    cards: [{
      name: "凌安",
      fields: {core_identity: "修仙者", memory: MEMORY_SAMPLE},
      sections: {基础: ["core_identity"]},
      md: "## 凌安",
      extensions: {
        soul: {
          schema_version: 1,
          soul_md: "宪章",
          persona: {core_traits: ["克制"]},
          character_book: [{uid: "b1", content: "可分享的世界书条目"}],
          memory: {short_term: {recent: [MEMORY_SAMPLE]}, long_term: {facts: [{text: MEMORY_SAMPLE}]}},
          trajectory: [{t: "2026-12-13", action: TRAJ_SAMPLE}]
        }
      },
      raw: {extensions: {soul: {memory: {long_term: {facts: [{text: MEMORY_SAMPLE}]}}}}},
      original_text: ORIGINAL_SAMPLE
    }],
    worldcard: {
      id: "worldcard-qinganlu", name: "清安录（小说世界）", description: "世界设定", tags: ["小说导入"],
      novelSource: ORIGINAL_SAMPLE,
      worldBookEntries: [
        {uid: "e1", comment: "概览", content: "设定", constant: true, order: 1, position: 0},
        {uid: "e2", comment: "结局", content: "真结局", spoiler: 3},
        {uid: "e3", comment: "怪等级", content: "x", spoiler: 42},
        {uid: "e4", comment: "公开", content: "y", spoiler: 0}
      ]
    },
    plot: {凌安: "【凌安 · 原著剧情脉络】从少年到飞升"},
    images: [
      {kind: "cover", bytes: new Uint8Array([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A, 1, 2, 3]), ext: "png"},
      {kind: "char", name: "凌安", bytes: new Uint8Array([0xFF, 0xD8, 0xFF, 0xE0, 0, 1, 2, 3]), ext: "jpg"},
      {kind: "avatar", name: "凌安", bytes: new Uint8Array([0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50]), ext: "webp"},
      {kind: "char", name: "苏清婉", bytes: new TextEncoder().encode("<svg onload=alert(1)>"), ext: "svg"},
      {kind: "char", name: "太大", bytes: (() => { const b = new Uint8Array(64); b.set([0x89, 0x50, 0x4E, 0x47]); return b; })(), ext: "png"},
      {kind: "char", name: "取图失败", src: "data/charimg/missing.jpg"}
    ]
  };
}
const hasKeyDeep = (v, keys, path) => {
  if(Array.isArray(v)) return v.some((x, i) => hasKeyDeep(x, keys, path + "[" + i + "]"));
  if(v && typeof v === "object"){
    return Object.keys(v).some(k => keys.indexOf(k.toLowerCase()) >= 0 || hasKeyDeep(v[k], keys, path + "." + k));
  }
  return false;
};
const containsStr = (v, s) => {
  if(typeof v === "string") return v.indexOf(s) >= 0;
  if(Array.isArray(v)) return v.some(x => containsStr(x, s));
  if(v && typeof v === "object") return Object.keys(v).some(k => containsStr(k, s) || containsStr(v[k], s));
  return false;
};

(async () => {
  const book = mkBook();
  /* 深拷贝一份用于「原数据未被改动」断言 */
  const before = JSON.stringify(book);

  /* ============ 1. 白名单 / 排除 / 私有记忆 ============ */
  const runFile = E.buildRunFile(book.run, book.plot);
  t("run.json 保留 openings", !!runFile.openings);
  t("run.json 保留 plot", runFile.plot && runFile.plot["凌安"]);
  t("run.json 保留 profiles", Array.isArray(runFile.profiles));
  t("run.json 不再夹带 foreshadowing（单独成文件）", !runFile.foreshadowing);
  t("run.json 不含 original_*", !Object.keys(runFile).some(k => /^original_/.test(k)));
  t("run.json 不含 event_calendar_*", !Object.keys(runFile).some(k => /^event_calendar_/.test(k)));
  t("run.json 不含 consistency_*", !Object.keys(runFile).some(k => /^consistency_/.test(k)));
  t("run.json 不含 __window_wrapper", !runFile.__window_wrapper);
  t("run.json 内容 grep 不到原著样本", !containsStr(runFile, ORIGINAL_SAMPLE));
  t("worldbook 条目 novelProvenance 被剥", runFile.worldbook.every(e => e.novelProvenance === undefined));
  eq("worldbook 缺标注 → spoiler 2", runFile.worldbook.find(e => e.uid === "wb2").spoiler, 2);
  eq("worldbook 显式 1 保留", runFile.worldbook.find(e => e.uid === "wb1").spoiler, 1);
  eq("worldbook 未知 99 → 最严 3", runFile.worldbook.find(e => e.uid === "wb3").spoiler, 3);

  const cards = E.buildCards(book.cards);
  eq("cards 张数", cards.length, 1);
  const cardSoul = cards[0].extensions.soul;
  t("card.extensions.soul 保留", !!cardSoul);
  t("soul.memory 被剥", cardSoul.memory === undefined);
  t("soul.trajectory 被剥", cardSoul.trajectory === undefined);
  t("soul.character_book 保留（世界书不是私有记忆）", Array.isArray(cardSoul.character_book) && cardSoul.character_book.length === 1);
  t("card.fields.memory 被剥", cards[0].fields && cards[0].fields.memory === undefined);
  t("card.raw 不在白名单内", cards[0].raw === undefined);
  t("card 内 grep 不到记忆样本", !containsStr(cards, MEMORY_SAMPLE));
  t("card 内 grep 不到行动日志样本", !containsStr(cards, TRAJ_SAMPLE));
  t("card 内 grep 不到原著样本", !containsStr(cards, ORIGINAL_SAMPLE));

  const wc = E.buildWorldcard(book.worldcard);
  eq("worldcard 白名单键", Object.keys(wc), ["id", "name", "description", "tags", "worldBookEntries"]);
  t("worldcard novelSource 被剥", wc.novelSource === undefined);
  eq("worldcard 缺标注 spoiler=2", wc.worldBookEntries.find(e => e.uid === "e1").spoiler, 2);
  eq("worldcard 显式 3 保留", wc.worldBookEntries.find(e => e.uid === "e2").spoiler, 3);
  eq("worldcard 未知 42 → 3", wc.worldBookEntries.find(e => e.uid === "e3").spoiler, 3);
  eq("worldcard spoiler 0 保留", wc.worldBookEntries.find(e => e.uid === "e4").spoiler, 0);
  t("worldcard 条目只留白名单键", wc.worldBookEntries.every(e => Object.keys(e).every(k => E.WC_ENTRY_KEYS.indexOf(k) >= 0)));

  /* sanitizeDeep 单点：循环引用 / 函数 / 深嵌套私有键 */
  const circ = {a: 1}; circ.self = circ;
  const s = E.sanitizeDeep(circ);
  t("循环引用不炸且断开", s.a === 1 && s.self === undefined);
  const fn = E.sanitizeDeep({keep: 1, f: function(){ return 1; }, u: undefined});
  eq("函数/undefined 被丢", Object.keys(fn), ["keep"]);
  const deep = E.sanitizeDeep({l1: {l2: [{l3: {trajectory: [TRAJ_SAMPLE], ok: 1}}]}});
  t("深嵌套 trajectory 被剥", deep.l1.l2[0].l3.trajectory === undefined && deep.l1.l2[0].l3.ok === 1);
  t("剥离清单含真实字段 memory/trajectory/long_term/short_term", 
    ["memory", "trajectory", "long_term", "short_term", "episodic"].every(k => E.PRIVATE_MEMORY_KEYS.indexOf(k) >= 0));

  /* ============ 2. id 生成 ============ */
  t("无作者名 → local.<run_id>", E.makeId("", "qinganlu") === "local.qinganlu");
  t("中文作者名 → local.<run_id>", E.makeId("阿青", "qinganlu") === "local.qinganlu");
  t("英文作者名 → <短名>.<slug>", E.makeId("Ava", "qinganlu") === "ava.qinganlu");
  const weirdId = E.makeId("a/b 作者", "../../etc");
  t("恶意 run_id 也被规整为合法 id：" + weirdId, M.isValidId(weirdId) && weirdId.indexOf("..") < 0);

  /* ============ 3. 组装整包并读回 ============ */
  const pack = await E.buildPack(book, {loadImage: (src) => {
    if(/missing/.test(src)) return Promise.reject(Object.assign(new Error("404"), {code: "E_IMG_HTTP"}));
    return Promise.resolve(null);
  }, maxImageBytes: 32});
  const man = pack.manifest;
  t("文件名 = <id>.fusheng.zip", pack.fileName === man.id + ".fusheng.zip" && /\.fusheng\.zip$/.test(pack.fileName));
  eq("id 为 local.qinganlu", man.id, "local.qinganlu");
  t("id 过 M1 正则且无 ..", M.isValidId(man.id));
  eq("rating 默认 mature", man.rating, "mature");
  eq("spoiler_policy 本阶段 open", man.spoiler_policy, "open");
  eq("format_version = FSPK_WRITE", man.format_version, M.FSPK_WRITE);
  eq("n_characters 与 characters 一致", man.n_characters, man.characters.length);
  t("created_at 为 ISO8601", M.ISO8601_RE.test(man.created_at));
  t("manifest 自身通过 M1 校验", M.validateManifest(man).ok);
  t("author.name 非空（未验证作者）", typeof man.author.name === "string" && man.author.name.length > 0);

  /* 图：valid 进包、svg/超大/失败 跳过并列明 */
  const imgPaths = pack.entries.map(e => e.path);
  t("封面进包", imgPaths.indexOf("cover.png") >= 0);
  t("立绘进包", imgPaths.indexOf("img/char/凌安.jpg") >= 0);
  t("头像进包", imgPaths.indexOf("img/avatar/凌安.webp") >= 0);
  t("SVG 不收", !imgPaths.some(p => /\.svg$/.test(p)));
  eq("跳过的图有 3 条", pack.skipped.length, 3);
  t("跳过原因：bad_type", pack.skipped.some(s2 => s2.reason === "bad_type"));
  t("跳过原因：too_large", pack.skipped.some(s2 => s2.reason === "too_large"));
  t("跳过原因：取图失败", pack.skipped.some(s2 => s2.reason === "E_IMG_HTTP"));

  /* 读回：首条目 store、files[] 一一对应、sha256 全对、pack_sha256 可验 */
  const z = Z.openZip(pack.bytes);
  eq("读回首条目 manifest.json", z.entries[0].name, "manifest.json");
  eq("manifest 首条目 store", z.entries[0].method, 0);
  const back = await Z.readZip(pack.bytes);
  const names = Object.keys(back.files).filter(n => n !== "manifest.json").sort();
  eq("files[] 与实际条目一一对应", names, man.files.map(f => f.path).sort());
  const manBack = JSON.parse(new TextDecoder().decode(back.files["manifest.json"]));
  eq("包内 manifest 与返回值一致", manBack.id, man.id);
  let shaOk = true;
  for(const f of man.files){
    const h = crypto.createHash("sha256").update(Buffer.from(back.files[f.path])).digest("hex");
    if(h !== f.sha256) shaOk = false;
    if(back.files[f.path].length !== f.size) shaOk = false;
  }
  t("files[] 的 sha256/size 全部对齐实际字节", shaOk);
  t("pack_sha256 可验证", await M.verifyPackSha256(manBack));
  const mBad = JSON.parse(JSON.stringify(man)); mBad.files[0].size = 1;
  t("pack_sha256 对篡改敏感", !(await M.verifyPackSha256(mBad)));

  /* 包内字节 grep：原著样本 / 私有记忆样本 / 管线中间产物 全零命中 */
  const hay = Object.keys(back.files).filter(n => n !== "manifest.json")
    .map(n => new TextDecoder().decode(back.files[n])).join("\n");
  t("包内 grep 不到原著全文样本", hay.indexOf(ORIGINAL_SAMPLE) < 0);
  t("包内 grep 不到私有记忆样本", hay.indexOf(MEMORY_SAMPLE) < 0);
  t("包内 grep 不到行动日志样本", hay.indexOf(TRAJ_SAMPLE) < 0);
  t("包内 grep 不到 event_calendar 中间产物", hay.indexOf("不应出现") < 0);
  t("methodology 保留（详情页运行需要，非中间产物）", hay.indexOf("内部方法学") >= 0);
  const parsed = {};
  for(const n of Object.keys(back.files)){ if(/\.json$/.test(n)) parsed[n] = JSON.parse(new TextDecoder().decode(back.files[n])); }
  t("包内 JSON 无私有记忆键", !hasKeyDeep(parsed, E.PRIVATE_MEMORY_KEYS, ""));
  t("包内 data/foreshadowing.json 存在且是数组", Array.isArray(parsed["data/foreshadowing.json"]));
  eq("包内 worldcard 未标注条目 spoiler=2",
    parsed["data/worldcard.json"].worldBookEntries.find(e => e.uid === "e1").spoiler, 2);
  t("原数据未被导出过程改动", JSON.stringify(book) === before);

  /* ============ 4. 出口：桥预留 + 下载兜底 ============ */
  const bridgeCalls = [];
  const viaBridge = await E.deliverPack(pack, {bridge: {sharePackFile: (name, b64) => { bridgeCalls.push({name, b64}); }}});
  eq("桥存在时走桥", viaBridge.via, "bridge");
  eq("桥收到文件名", bridgeCalls[0].name, pack.fileName);
  t("桥收到 base64 载荷", Buffer.from(bridgeCalls[0].b64, "base64").length === pack.bytes.length);

  /* 假 document 记录下载兜底 */
  function fakeDoc(){
    const clicked = {n: 0, href: "", download: ""};
    return {
      clicked,
      body: {appendChild(){}},
      documentElement: {appendChild(){}},
      createElement(){ return {set href(v){ clicked.href = v; }, get href(){ return clicked.href; },
        set download(v){ clicked.download = v; }, get download(){ return clicked.download; },
        set rel(v){}, click(){ clicked.n++; }, remove(){} }; }
    };
  }
  const doc1 = fakeDoc();
  const viaDl = await E.deliverPack(pack, {document: doc1});
  eq("无桥时下载兜底", viaDl.via, "download");
  eq("下载触发一次", doc1.clicked.n, 1);
  eq("下载文件名为 .fusheng.zip", doc1.clicked.download, pack.fileName);

  const doc2 = fakeDoc();
  const viaFallback = await E.deliverPack(pack, {document: doc2,
    bridge: {sharePackFile: () => { throw new Error("桥坏了"); }}});
  eq("桥抛错退回下载", viaFallback.via, "download");
  t("桥错误被记录", /桥坏了/.test(viaFallback.bridgeError || ""));
  eq("兜底下载只触发一次", doc2.clicked.n, 1);

  /* 委托安装：捕获阶段 + 幂等 */
  const doc3 = fakeDoc();
  let listener = null;
  doc3.addEventListener = (type, fn, cap) => { listener = {type, fn, cap}; };
  t("首次安装返回 true", E.installShareDelegation(doc3) === true);
  eq("监听 click", listener.type, "click");
  t("捕获阶段（先于父卡片 onclick）", listener.cap === true);
  t("重复安装不重复绑定", E.installShareDelegation(doc3) === false);

  /* ============ 5. 边界：空角色 / 无世界卡 / 导出必填 ============ */
  const slim = {run: {run_id: "localbook", novel: "小书", characters: []}, cards: [], plot: {}, images: []};
  const p2 = await E.buildPack(slim, {authorName: "Ava", version: "0.2.0"});
  eq("空角色 n_characters 0", p2.manifest.n_characters, 0);
  t("空角色合法 id", M.isValidId(p2.manifest.id));
  eq("自定义 semver 生效", p2.manifest.version, "0.2.0");
  t("无世界卡则不写 worldcard.json", !p2.entries.some(e => e.path === "data/worldcard.json"));
  t("无图也不报错", p2.skipped.length === 0);
  let threw = null;
  try{ await E.buildPack({}, {}); }catch(e){ threw = e.code; }
  eq("缺 run 数据报 E_NO_RUN", threw, "E_NO_RUN");
  threw = null;
  try{ await E.buildPack({run: {run_id: "x", novel: "y", characters: new Array(M.LIMITS.CHARACTERS + 1).fill("n")}}, {}); }
  catch(e){ threw = e.code; }
  eq("角色超 500 报错", threw, "E_TOO_MANY_CHARACTERS");

  /* ============ 6. 坏输入边界（先证明旧实现会红） ============ */
  let badCharsError = null;
  const savedWindow = global.window;
  global.window = {BOOKCOVER: {}, CHARIMG: {}, CHARAVATAR: {}};
  try{
    await E.buildPack({run: {run_id: "badchars", novel: "坏数据", characters: {}}, cards: []}, {});
  }catch(e){ badCharsError = e; }
  if(savedWindow === undefined) delete global.window; else global.window = savedWindow;
  t("characters 非数组不应让默认图片收集崩溃", !badCharsError);

  const badImagePack = await E.buildPack({
    run: {run_id: "badimage", novel: "坏图", characters: []}, cards: [],
    images: [{kind: "cover", bytes: new TextEncoder().encode("not-an-image"), ext: "png"}]
  }, {});
  t("显式 ext 不能绕过图片魔数校验", badImagePack.skipped.some(s2 => s2.reason === "bad_type") &&
    !badImagePack.entries.some(e => e.path === "cover.png"));

  const sanitizedBigInt = E.sanitizeDeep({keep: 1, bad: 1n});
  t("BigInt 坏字段应被清洗而非拖垮 JSON 导出", sanitizedBigInt.bad === undefined && sanitizedBigInt.keep === 1);

  console.log("\n" + pass + " passed, " + fail + " failed");
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error("UNCAUGHT", e && e.stack || e); process.exit(1); });
