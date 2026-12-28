/* B1 数据采集/序列化层 (2026-12-13)
 * 验收：22 类资产按白名单前缀采集成分域 JSON；key 默认空；角色卡私有记忆（extensions.soul）
 * 默认剥离；soulmem 备份默认不导出；store 内部标记不导出；空域不落文件；pick() 支持选择性恢复。
 * 零依赖：Node vm 载入 rp/backup.js，注入 localStorage 桩（顺带验 RP_STORE 影子覆盖 LS）。 */
const fs = require("fs");
const vm = require("vm");
const WWW = fs.existsSync("assets/www") ? "assets/www" : "www";
let pass = 0, fail = 0;
const t = (n, c) => { c ? pass++ : (fail++, console.log("FAIL:", n)); };
const src = f => fs.readFileSync(WWW + "/" + f, "utf8");

function mkSandbox(seed, opts) {
  opts = opts || {};
  const store = new Map(Object.entries(seed || {}));
  const shadow = new Map(Object.entries(opts.shadow || {}));   /* 模拟已搬进 IDB/文件层的键 */
  const sb = {
    console, Date, Math, JSON, Object, Array, String, Number, RegExp, Promise, Map, Set, Symbol,
    parseInt, parseFloat, isFinite, module: undefined, window: null,
    localStorage: {
      get length() { return store.size; },
      key: i => Array.from(store.keys())[i] ?? null,
      getItem: k => (store.has(k) ? store.get(k) : null),
      setItem: (k, v) => { store.set(k, String(v)); },
      removeItem: k => store.delete(k)
    },
    RP_STORE: {
      /* 真实 RP_STORE 无全量键枚举（靠 nd_idbidx_/nd_fileidx_ 标记），但若注入了
       * listKeys() 就应一起采；两个能力分别有断言覆盖。 */
      listKeys: () => Array.from(shadow.keys()),
      getSync: k => (shadow.has(k) ? shadow.get(k) : null),
      getItemAsync: k => Promise.resolve(shadow.has(k) ? shadow.get(k) : null)
    }
  };
  sb.window = sb; sb.globalThis = sb;
  const ctx = vm.createContext(sb);
  vm.runInContext(src("rp/backup.js"), ctx, { filename: "backup.js" });
  return { ctx, sb, store, shadow };
}
const run = (h, expr) => vm.runInContext(expr, h.ctx);
const J = v => JSON.stringify(v);
const collect = (h, opts) => { h.sb.__opts = opts || {}; return run(h, "RP_BACKUP.collect(__opts)"); };

/* ---------- 种子数据：覆盖 13 个域（含 5 本书 = 4 内置 + 1 上传） ---------- */
const card = (id, name, withSoul) => ({
  id, name,
  extensions: withSoul ? { soul: { memory: { long_term: { facts: [{ text: "私有记忆" }] } }, relations: { r1: { aff: 9 } } }, soul_md: "人设" } : { soul_md: "人设" }
});
const SEED = {
  /* chats */
  "nd_chat_hlm_Lindaiyu": J([{ role: "user", content: "hi" }, { role: "assistant", content: "你好" }]),
  "nd_group_hlm_a,b": J([{ role: "user", content: "群聊" }]),
  "nd_trav_t1": J({ id: "t1", plotrunId: "pr1" }),
  "nd_travchat_t1": J([{ role: "user", content: "穿越" }]),
  "nd_travws_t1": J({ day: 3 }),
  "nd_identity_t1": J({ name: "林" }),
  "nd_chat_pins_v1": J([{ key: "nd_chat_hlm_Lindaiyu", idx: 0 }]),
  /* saves（10 份） */
  "nd_saves_hlm_Lindaiyu": J(Array.from({ length: 10 }, (_, i) => ({ id: 1000 + i, ts: 1000 + i, name: "s" + i, history: [] }))),
  "nd_branchsrc": J({ "nd_chat_hlm_Lindaiyu": 1009 }),
  "nd_statejournal_hlm_Lindaiyu": J([{ ts: 1 }]),
  /* memories */
  "nd_mem2_hlm_Lindaiyu": J({ short: [{ m: "short" }], event3: [], record3: [], profile3: {} }),
  /* cards（2 张，带私有记忆） */
  "nd_custom_chars": J([card("c1", "自定义甲", true), card("c2", "自定义乙", true)]),
  "nd_imported_cards": J([card("i1", "导入丙", true)]),
  "nd_cw_cw1": J({ id: "cw1", draft: true }),
  /* packages（2 包 + 断点） */
  "nd_package_p1_meta": J({ id: "p1", name: "剧本甲" }),
  "nd_package_p1_char_a": J({ name: "a", soul_md: "x" }),
  "nd_package_p2_meta": J({ id: "p2", name: "剧本乙" }),
  "nd_distill_ckpt_p1": J({ at: 3 }),
  /* lore */
  "nd_lore_hlm_Lindaiyu": J([{ title: "贾府", text: "..." }]),
  /* personas */
  "nd_persona_global": J({ name: "我", desc: "读者" }),
  "nd_stpreset_a": J({ entries: [] }),
  "nd_regex_a": J([{ find: "x", repl: "y" }]),
  /* config（4 类 Key） */
  "nd_api_cfg_v1": J({ base: "https://api.test/v1", key: "SK-REAL", model: "m1", imgKey: "IMG-REAL" }),
  "nd_llm_providers_v1": J([{ id: "p1", name: "厂", key: "PROV-REAL", models: ["m1"] }]),
  "nd_llm_roles_v1": J({ chat: { pid: "p1", model: "m1" } }),
  "nd_distill_llm": J({ base: "https://d.test/v1", key: "DISTILL-REAL", model: "dm" }),
  /* prefs */
  "nd_theme_v1": J({ id: "ink" }), "nd_fontset_v1": J({ id: "wenkai" }), "nd_lang": "zh",
  /* study */
  "nd_study_v2:abc": J({ progress: 3 }), "nd_study_courses": J([{ id: "c" }]),
  /* assets */
  "nd_albums_v1": J([{ id: "alb1", name: "合辑" }]), "nd_achv": J({ a: 1 }),
  /* wallpapers */
  "nd_wallpaper_global": J({ url: "data:image/jpeg;base64,AAAA" }),
  /* uploads（1 本上传原著；正文在 IDB-ORIG fusheng_originals，B1 只带注册表） */
  "nd_shelf_uploads_v1": J([{ id: "up_1", title: "上传书", chapters: 3, chars: 99 }]),
  /* asst（小助手真搬家键族） */
  "nd_asst_convo_v1": J([{ role: "user", content: "问" }]),
  "nd_asst_memory_v1": J([{ text: "偏好" }]),
  "nd_asst_undo_v1": J([]),
  /* classics（收录架 + 助手人设） */
  "nd_classics": J([{ id: "k1", title: "原著" }]),
  "nd_classics_persona": J({ name: "助手" }),
  /* runtime（任务/剧情运行态） */
  "nd_atasks_chat": J([{ id: "t" }]),
  "nd_plotrun_pr1": J({ id: "pr1", step: 2 }),
  "nd_arcstage_hlm_x": J({ stage: 1 }),
  "nd_scene_hlm_x": J({ scene: 2 }),
  "nd_chapter_hlm_x": J({ ch: 3 }),
  /* logs（统计/日志/自检） */
  "nd_ailog_v1": J([{ t: 1, ok: true }]),
  "nd_memstatus_hlm_x": J({ n: 3 }),
  /* soul 私有备份（默认不导出） */
  "nd_soulmem_bak_1700000000001": J(["记忆甲"]),
  "nd_soulmem_bak_1700000000002": J(["记忆乙"]),
  /* raw 兜底 */
  "nd_something_new_v9": J({ x: 1 }),
  /* store 内部标记（永不导出） */
  "nd_idbidx_nd_chat_hlm_Lindaiyu": "1",
  "nd_fileidx_nd_wallpaper_global": "1",
  "nd_store_v": "1"
};
const EXPECT = {
  chats: ["nd_chat_hlm_Lindaiyu", "nd_group_hlm_a,b", "nd_trav_t1", "nd_travchat_t1", "nd_travws_t1", "nd_identity_t1", "nd_chat_pins_v1"],
  saves: ["nd_saves_hlm_Lindaiyu", "nd_branchsrc", "nd_statejournal_hlm_Lindaiyu"],
  memories: ["nd_mem2_hlm_Lindaiyu"],
  cards: ["nd_custom_chars", "nd_imported_cards", "nd_cw_cw1"],
  packages: ["nd_package_p1_meta", "nd_package_p1_char_a", "nd_package_p2_meta", "nd_distill_ckpt_p1"],
  lore: ["nd_lore_hlm_Lindaiyu"],
  personas: ["nd_persona_global", "nd_stpreset_a", "nd_regex_a"],
  config: ["nd_api_cfg_v1", "nd_llm_providers_v1", "nd_llm_roles_v1", "nd_distill_llm"],
  prefs: ["nd_theme_v1", "nd_fontset_v1", "nd_lang"],
  study: ["nd_study_v2:abc", "nd_study_courses"],
  assets: ["nd_albums_v1", "nd_achv"],
  wallpapers: ["nd_wallpaper_global"],
  asst: ["nd_asst_convo_v1", "nd_asst_memory_v1", "nd_asst_undo_v1"],
  classics: ["nd_classics", "nd_classics_persona"],
  runtime: ["nd_atasks_chat", "nd_plotrun_pr1", "nd_arcstage_hlm_x", "nd_scene_hlm_x", "nd_chapter_hlm_x"],
  logs: ["nd_ailog_v1", "nd_memstatus_hlm_x"],
  uploads: ["nd_shelf_uploads_v1"],
  raw: ["nd_something_new_v9"]
};

(async () => {
  const h = mkSandbox(SEED);
  const col = await collect(h, {});
  t("B1: schema 版本写入", col.schema === 1 && /^\d{4}-\d\d-\d\dT/.test(col.createdAt));
  /* 每个域键集合与种子一致（空域/多余键都会被抓到） */
  for (const id of Object.keys(EXPECT)) {
    const got = Object.keys((col.domains[id] || { keys: {} }).keys).sort();
    const want = EXPECT[id].slice().sort();
    t(`B1: 域 ${id} 字段完整（${want.length} 项）`, got.join(",") === want.join(","));
  }
  t("B1: 空域不落 domains（无用文件）", !col.domains.soulbak);
  t("B1: soul 记忆备份默认剥离", col.dropped.soulbak === 2 && col.includes.privateMemory === false);
  t("B1: store 内部标记永不导出", !Object.keys(col.domains).some(id => Object.keys(col.domains[id].keys).some(k => /^nd_(idbidx|idbcopied|fileidx)_|^nd_store_v$/.test(k))));

  /* 值解析成对象（不是 JSON 字符串） */
  t("B1: 聊天历史解析为数组", Array.isArray(col.domains.chats.keys["nd_chat_hlm_Lindaiyu"])
    && col.domains.chats.keys["nd_chat_hlm_Lindaiyu"].length === 2);
  t("B1: 存档 10 份完整", col.domains.saves.keys["nd_saves_hlm_Lindaiyu"].length === 10);
  t("B1: 剧本 2 包字段完整", col.domains.packages.keys["nd_package_p1_meta"].name === "剧本甲"
    && col.domains.packages.keys["nd_package_p2_meta"].id === "p2");

  /* Key 默认空 + __redacted */
  const cfg = col.domains.config.keys;
  t("B1: 主配置 key 默认置空", cfg["nd_api_cfg_v1"].key === "" && cfg["nd_api_cfg_v1"].__redacted === true);
  t("B1: 生图 key 一并置空", cfg["nd_api_cfg_v1"].imgKey === "");
  t("B1: 供应商 key 默认置空", cfg["nd_llm_providers_v1"][0].key === "");
  t("B1: 蒸馏 key 默认置空", cfg["nd_distill_llm"].key === "");
  t("B1: includes.apiKeys 默认 false", col.includes.apiKeys === false);
  t("B1: Key 清理计数进 meta", col.domains.config.meta && col.domains.config.meta.redacted >= 4);

  /* 角色卡私有记忆默认剥离 */
  const cards = col.domains.cards.keys;
  t("B1: 自创卡 extensions.soul 默认剥离", cards["nd_custom_chars"].every(c => !(c.extensions && c.extensions.soul)));
  t("B1: 剥离后保留可示人字段（soul_md）", cards["nd_custom_chars"][0].extensions.soul_md === "人设");
  t("B1: 导入卡私有记忆一并剥离", !(cards["nd_imported_cards"][0].extensions.soul));
  t("B1: soulStripped 计数进 meta", col.domains.cards.meta.soulStripped === 3);

  /* 勾选后原值/完整字段 */
  const h2 = mkSandbox(SEED);
  const col2 = await collect(h2, { apiKeys: true, privateMemory: true });
  t("B1: 勾选 apiKeys 后 Key 原样保留", col2.domains.config.keys["nd_api_cfg_v1"].key === "SK-REAL"
    && col2.domains.config.keys["nd_llm_providers_v1"][0].key === "PROV-REAL");
  t("B1: 勾选后 includes 标记为 true", col2.includes.apiKeys === true && col2.includes.privateMemory === true);
  t("B1: 勾选 privateMemory 后私有记忆完整", col2.domains.cards.keys["nd_custom_chars"][0].extensions.soul.memory.long_term.facts.length === 1);
  t("B1: 勾选后 soul 备份入域", Object.keys(col2.domains.soulbak.keys).length === 2);

  /* raw 兜底可关 */
  const col3 = await collect(mkSandbox(SEED), { raw: false });
  t("B1: raw 兜底可关", !col3.domains.raw && col3.includes.raw === false);

  /* 已搬进 IDB/文件层的键：只读 LS 会漏。两种能力分别验：
   * (a) store 自报键（listKeys 枚举，无 LS 副本无标记）
   * (b) LS 落盘标记扩展（真实 RP_STORE 的唯一发现途径） */
  const h3 = mkSandbox({ "nd_chat_hlm_Lindaiyu": "[]" }, { shadow: { "nd_saves_hlm_Lindaiyu": J([{ id: 1 }]) } });
  const col4 = await collect(h3, {});
  t("B1: IDB/文件层影子键被采集（store 键枚举）",
    (col4.domains.saves.keys["nd_saves_hlm_Lindaiyu"] || []).length === 1);
  const h3b = mkSandbox({ "nd_fileidx_nd_package_p9_meta": "1" },
    { shadow: { "nd_package_p9_meta": J({ id: "p9", name: "只搬走" }) } });
  const col4b = await collect(h3b, {});
  t("B1: 仅剩落盘标记的键被采集（不做 store 枚举也能发现）",
    col4b.domains.packages.keys["nd_package_p9_meta"].name === "只搬走");
  /* opts.extraKeys：调用方已知键（IDB 全量枚举将来接这里） */
  const h3c = mkSandbox({}, { shadow: { "nd_lore_x_y": J([{ title: "l" }]) } });
  h3c.sb.RP_STORE.listKeys = undefined;
  const col4c = await collect(h3c, { extraKeys: ["nd_lore_x_y"] });
  t("B1: extraKeys 显式补键", (col4c.domains.lore.keys["nd_lore_x_y"] || []).length === 1);
  /* getSync 优先于 LS 副本（同一键两处不一致时以 store 为准） */
  const h4 = mkSandbox({ "nd_mem2_x_y": J({ short: [{ m: "旧LS" }] }) }, { shadow: { "nd_mem2_x_y": J({ short: [{ m: "新IDB" }] }) } });
  const col5 = await collect(h4, {});
  t("B1: store 影子优先于 LS 旧副本", col5.domains.memories.keys["nd_mem2_x_y"].short[0].m === "新IDB");

  /* serialize：分域文件、路径排序、可回读 */
  h.sb.__col = col;
  const ser = run(h, "RP_BACKUP.serialize(__col)");
  t("B1: serialize 生成分域 JSON 文件", ser.files.length === Object.keys(col.domains).length);
  t("B1: 文件路径为 data/<域>.json 且已排序",
    ser.files.every(f => /^data\/[a-z]+\.json$/.test(f.path))
    && ser.files.map(f => f.path).join(",") === ser.files.map(f => f.path).slice().sort().join(","));
  const chatsFile = JSON.parse(ser.files.find(f => f.path === "data/chats.json").text);
  t("B1: 文件可回读且键值一致", chatsFile.keys["nd_chat_hlm_Lindaiyu"].length === 2 && chatsFile.schema === 1);
  t("B1: manifest 带 counts/includes/schema", ser.manifest.schema === 1 && ser.manifest.includes.apiKeys === false
    && ser.manifest.counts.chats === 7 && ser.manifest.app === "fusheng" && ser.manifest.kind === "backup");
  t("B1: serialize 拒绝空输入", (() => { try { run(h, "RP_BACKUP.serialize(null)"); return false; } catch (e) { return true; } })());

  /* pick：按域 / 按键选择性恢复入口 */
  const p1 = run(h, "RP_BACKUP.pick(__col, {domains:['cards']})");
  t("B1: pick 按域只挑该域", Object.keys(p1.domains).join(",") === "cards" && p1.counts.cards === 3);
  const p2 = run(h, "RP_BACKUP.pick(__col, {keys:['nd_persona_global']})");
  t("B1: pick 按键只挑该键", Object.keys(p2.domains).join(",") === "personas"
    && Object.keys(p2.domains.personas.keys).join(",") === "nd_persona_global");
  t("B1: pick 无命中返回空域集", Object.keys(run(h, "RP_BACKUP.pick(__col, {domains:['nope']})").domains).length === 0);

  /* 键分类 */
  t("B1: domainOf 分类正确", run(h, 'RP_BACKUP.domainOf("nd_saves_x_y").id') === "saves"
    && run(h, 'RP_BACKUP.domainOf("nd_unknown_x").id') === "raw"
    && run(h, "RP_BACKUP.domainOf('foo')") === null);

  const key = "nd_chat_original";
  const bad = mkSandbox({ [key]: "[1]" });
  const io = () => { throw new Error("IO"); };
  bad.sb.localStorage.getItem = io;
  const rejected = () => collect(bad).then(() => false, e => e.message.includes(key));
  t("B1: 同步读取异常后异步返回 null 不能当作缺失", await rejected());
  bad.sb.RP_STORE.getItemAsync = async k => bad.store.get(k);
  t("B1: 异步回退取到原值", J((await collect(bad)).domains.chats.keys[key]) === "[1]");
  bad.sb.localStorage.getItem = () => null;
  bad.sb.RP_STORE.getItemAsync = async () => io();
  t("B1: 异步拒绝阻止导出", await rejected());
  bad.sb.RP_STORE.getItemAsync = io;
  t("B1: 异步接口同步抛错阻止导出", await rejected());
  const fallback = mkSandbox({ [key]: "[2]" });
  fallback.sb.RP_STORE.getSync = io;
  t("B1: 本地回退有效", J((await collect(fallback)).domains.chats.keys[key]) === "[2]");
  const missing = await collect(mkSandbox({}), { extraKeys: [key] });
  t("B1: 无异常且各层均缺失可跳过", missing.counts.chats === 0);
  const excluded = mkSandbox({ "packs/test": "blob" });
  let reads = 0;
  excluded.sb.RP_STORE.getSync = () => { reads++; io(); };
  t("B1: 策略排除不读值", (await collect(excluded)).dropped.packs === 1 && reads === 0);

  console.log("b1_backup_collect: " + pass + " pass, " + fail + " fail");
  process.exit(fail ? 1 : 0);
})();
