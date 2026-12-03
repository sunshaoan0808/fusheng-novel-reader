/* 世界书手工条目永不触发 · 回归 (2026-12-04 真机+探针实锤):
 * 编辑器 loreSave 落盘 Janitor 形 (name/key), 注入侧 userLore 旧映射只读
 * title/keys -> 编辑器条目被映射成 trigger_keywords=[] 永不命中; 且其
 * priority (列表位 1,2,3…) 在 RP_LOREBOOK.normalizeAll 的老式迁移排序
 * (数值大者先) 里沉到全表末尾, 8 条上限 + 约 900 tok 预算轮不到。
 * 覆盖: 编辑器形落盘->注入命中 / 存量 title/keys 形->归一后命中 /
 * 未命中关键词不注入 / 停用不注入 / knowers 透传 / 用户条目排蒸馏之前 /
 * wAddLore 落盘与编辑器同形。
 * 用法: node tests/test_user_lore_inject.js */
const fs = require("fs"), vm = require("vm");
const WWW = fs.existsSync("assets/www") ? "assets/www" : "www";
let pass = 0, fail = 0;
const t = (n, c, d) => { c ? pass++ : (fail++, console.log("FAIL:", n, d === undefined ? "" : d)); };

function mkLS(){
  const m = {};
  return { getItem: k => (k in m ? m[k] : null), setItem: (k, v) => { m[k] = String(v); },
    removeItem: k => { delete m[k]; }, key: i => Object.keys(m)[i] || null,
    get length(){ return Object.keys(m).length; }, __m: m };
}

/* ================= 第一节: 注入链 ================= */
const ls1 = mkLS();
const ctx1 = { console, JSON, Math, Date, localStorage: ls1,
  setTimeout, clearTimeout, setInterval: () => 0, clearInterval: () => {},
  fetch: () => Promise.reject(new Error("no net")),
  alert(){}, confirm(){ return true; }, prompt(){ return null; } };
ctx1.window = ctx1; ctx1.globalThis = ctx1;
vm.createContext(ctx1);
for (const f of ["rp/scope.js", "rp/lorebook.js", "rp/prompt.js", "rp/chat.js"])
  vm.runInContext(fs.readFileSync(WWW + "/" + f, "utf8"), ctx1, { filename: f });
const run1 = (code) => vm.runInContext(code, ctx1);
const RP_PROMPT = run1("RP_PROMPT");

/* 池中存量: 编辑器形 (loreSave 原样) + title/keys 存量 (旧 wAddLore/Keeper) 混排 */
const ED = (o) => Object.assign({ comment: "", constant: false, probability: 100, minMessages: 0,
  case_sensitive: false, matchWholeWords: true, keysecondary: [], selectiveLogic: 0,
  inclusionGroup: [], groupWeight: 100, knowers: [], prioritizeInclusion: false,
  placement: "default", placementPosition: "after", depth: null }, o);
const POOL = [
  ED({ id: "u1", name: "槐下旧规", key: ["槐下"], content: "槐树下不许点灯", enabled: true, priority: 1 }),
  { title: "井边杂记", keys: ["井边"], content: "井水冬温夏凉", priority: 60, enabled: true },
  ED({ id: "u3", name: "密室耳语", key: ["密室"], content: "密室里藏着一条地道", enabled: true, priority: 2, knowers: ["林冲"] }),
  ED({ id: "u4", name: "雪山旧事", key: ["雪山"], content: "雪山上有座破庙", enabled: true, priority: 3 }),
  ED({ id: "u5", name: "停用条", key: ["槐下"], content: "停用条目内容不该出现", enabled: false, priority: 4 }),
  ED({ id: "u6", name: "常驻规矩", key: [], content: "常驻条目恒在场", constant: true, enabled: true, priority: 5 }),
];
ls1.setItem("nd_lore_testbook", JSON.stringify(POOL));

const mapped = run1("userLore('testbook')");
t("userLore 过滤停用条目", mapped.length === 5, "len=" + mapped.length);
const mHuai = mapped.find(e => e.title === "槐下旧规");
t("编辑器形归一: 标题 name->title", !!mHuai);
t("编辑器形归一: 触发词 key->trigger_keywords",
  !!mHuai && JSON.stringify(mHuai.trigger_keywords) === JSON.stringify(["槐下"]),
  mHuai && JSON.stringify(mHuai.trigger_keywords));
t("编辑器形归一: 正文 content->rules", !!mHuai && mHuai.rules === "槐树下不许点灯");
const mJing = mapped.find(e => e.title === "井边杂记");
t("存量 title/keys 形照常归一", !!mJing && JSON.stringify(mJing.trigger_keywords) === JSON.stringify(["井边"]));
const mMi = mapped.find(e => e.title === "密室耳语");
t("knowers 透传 (旧映射会丢, 秘密会漏给所有人)",
  !!mMi && JSON.stringify(mMi.knowers) === JSON.stringify(["林冲"]),
  mMi && JSON.stringify(mMi.knowers));
t("用户条目 priority 进高带 (高于蒸馏上限 95)",
  mapped.every(e => typeof e.priority === "number" && e.priority > 95),
  JSON.stringify(mapped.map(e => e.priority)));
t("用户条目带内保持列表顺序", mapped[0].priority > mapped[1].priority && mapped[1].priority > mapped[2].priority);

/* 蒸馏世界书: 10 条同关键词高 priority 竞争 8 名额与预算 */
const DISTILLED = [];
for (let i = 0; i < 10; i++)
  DISTILLED.push({ title: "蒸馏条目" + i, trigger_keywords: ["槐下"],
    rules: "蒸馏内容" + i + "：" + "长".repeat(30), priority: 95 - i * 3, enabled: true });
const merged = run1("promptWorldbook({worldbook: " + JSON.stringify(DISTILLED) + "}, 'testbook', null)");
t("合并表用户条目在前", merged.length === 15 && merged[0].title === "槐下旧规",
  merged[0] && merged[0].title);

const HIST = [{ role: "user", content: "咱们去槐下坐坐，路过井边，再瞧瞧密室里有什么" }];
const b = RP_PROMPT.buildMessages({ name: "林冲", fields: {} },
  { novel: "测试", worldbook: merged, relations: [], memory: "", history: HIST },
  { maxContext: 8192, response: 512 });
t("编辑器形条目真进提示词", b.preview.includes("槐树下不许点灯"));
t("存量 title/keys 条目真进提示词", b.preview.includes("井水冬温夏凉"));
t("常驻条目照常进", b.preview.includes("常驻条目恒在场"));
t("知情人本人拿到秘密条目", b.preview.includes("密室里藏着一条地道"));
t("未命中关键词不注入", !b.preview.includes("雪山上有座破庙"));
t("停用条目不注入", !b.preview.includes("停用条目内容不该出现"));
const hits = b.stats.loreHits || [];
t("命中清单含编辑器条目", hits.includes("槐下旧规"), JSON.stringify(hits));
t("命中清单用户条目排在所有蒸馏条目之前",
  hits.indexOf("槐下旧规") >= 0 && hits.every((h, i) => !/^蒸馏条目/.test(h) || i > hits.indexOf("常驻规矩")),
  JSON.stringify(hits));
t("命中清单不超过 8", hits.length <= 8, "n=" + hits.length);

const b2 = RP_PROMPT.buildMessages({ name: "鲁智深", fields: {} },
  { novel: "测试", worldbook: merged, relations: [], memory: "", history: HIST },
  { maxContext: 8192, response: 512 });
t("名单外角色拿不到秘密条目", !b2.preview.includes("密室里藏着一条地道"));
t("名单外角色照常拿公开条目", b2.preview.includes("槐树下不许点灯"));

const b3 = RP_PROMPT.buildMessages({ name: "林冲", fields: {} },
  { novel: "测试", worldbook: merged, relations: [], memory: "",
    history: [{ role: "user", content: "今天天气不错" }] },
  { maxContext: 8192, response: 512 });
t("无关键词轮次: 关键词条目不注入", !b3.preview.includes("槐树下不许点灯") && !b3.preview.includes("井水冬温夏凉"));
t("无关键词轮次: 常驻条目仍在", b3.preview.includes("常驻条目恒在场"));

/* ================= 第二节: wAddLore 落盘与编辑器同形 ================= */
const ls2 = mkLS();
let pool2 = [{ title: "已有条", keys: ["已有"], content: "旧内容" }];
const DATA2 = { index: [{ run_id: "r1", novel: "水浒传", characters: ["林冲"], has_worldcard: true }],
  runs: { r1: { run_id: "r1", novel: "水浒传", n_chunks: 3, characters: ["林冲"],
    worldbook: [], relations: [], arcs: [], outline_md: "", openings: {}, foreshadowing: [] } } };
const ctx2 = { console, localStorage: ls2, setTimeout, clearTimeout, window: null,
  __DATA__: DATA2,
  getWorldcard: () => null,
  getRpCfg: () => ({}), saveRpCfg: () => {},
  getLore: () => pool2, saveLore: (r, arr) => { pool2 = arr; },
  RP: { findCard: () => null },
  RP_PLOTRUN: { listStages: () => [], load: () => null, nodeById: () => null,
    completeNode: () => {}, progress: () => ({ done: 0, total: 0 }), stageBrief: () => ({}) },
  RP_DIRECTOR: { STYLES: {} },
  RP_WIRING: { favorOf: () => 0 },
  RP_WRITER: { CARD_FIELDS: [], findCustom: () => null, quickFinish: n => n,
    getCustomChars: () => [], saveCustomChars: () => {} },
  AGENT_PUSHSTORY: { arm: () => {} },
  RP_ORIG: { availFor: () => null, ensure: async () => null } };
ctx2.window = ctx2; ctx2.globalThis = ctx2;
vm.createContext(ctx2);
vm.runInContext(fs.readFileSync(WWW + "/rp/assistant.js", "utf8"), ctx2, { filename: "assistant.js" });
const A = ctx2.ASSISTANT;
const msg = A._tools.add_lorebook_entry.run(
  { title: "城门规矩", keys: ["城门"], content: "出入城门要下马" }, { runId: "r1", charName: "林冲" });
const added = pool2[pool2.length - 1];
t("wAddLore 回话正常", /已加入/.test(msg), msg);
t("wAddLore 落盘 name (编辑器规范形)", added.name === "城门规矩", JSON.stringify(added));
t("wAddLore 落盘 key 数组 (编辑器规范形)",
  Array.isArray(added.key) && added.key[0] === "城门", JSON.stringify(added));
t("wAddLore 落盘 content/enabled/priority 齐备",
  added.content === "出入城门要下马" && added.enabled === true && typeof added.priority === "number",
  JSON.stringify(added));

console.log("user lore inject: " + pass + " pass, " + fail + " fail");
process.exit(fail ? 1 : 0);
