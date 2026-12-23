/* RP_DARKLINES 暗线蓄水池 / 回执单测（纯 Node，自建 localStorage mock）。 */
const fs = require("fs"), path = require("path");
const rootDir = path.resolve(__dirname, "..");
const WWW = fs.existsSync(path.join(rootDir, "assets/www")) ? path.join(rootDir, "assets/www") : path.join(rootDir, "www");
const store = {};
globalThis.localStorage = {
  getItem: k => Object.prototype.hasOwnProperty.call(store, k) ? store[k] : null,
  setItem: (k, v) => { store[k] = String(v); },
  removeItem: k => { delete store[k]; },
  clear: () => { Object.keys(store).forEach(k => delete store[k]); }
};
const D = require(path.join(WWW, "rp", "darklines.js"));
let pass = 0, fail = 0;
const t = (n, c) => { c ? pass++ : (fail++, console.log("FAIL:", n)); };
const snap = x => JSON.stringify(x);
const base = (over) => Object.assign({
  name: "暗线", stage: "潜伏", surface: "表象", thread: "线头", trigger: "引爆", truth: "真相",
  createdAt: "2024-01-01", updatedAt: "2024-01-01"
}, over || {});

/* ── 模块导出与常量 ── */
t("UMD 导出与 globalThis 一致", !!D && globalThis.RP_DARKLINES === D);
t("STAGES 四档状态", JSON.stringify(D.STAGES) === JSON.stringify(["潜伏", "留痕", "裂缝", "临界"]));
t("MAX_ITEMS=3 且 PREFIX 正确", D.MAX_ITEMS === 3 && D.PREFIX === "nd_rp_darklines_v1::");
t("全部函数已导出",
  ["scopeKey", "emptyState", "load", "save", "clear", "normalizeItem", "validateItem",
    "addItem", "updateItem", "removeItem", "advanceStage", "receipt",
    "activeItems", "byStage", "summary", "buildReceiptGuide"]
    .every(k => typeof D[k] === "function"));

/* ── normalize / validate ── */
{
  const n = D.normalizeItem({
    name: "  甲线  ", stage: "乱写", surface: " 表象现象 ", thread: " 线头线索 ",
    trigger: " 引爆条件 ", truth: " 幕后真相 "
  });
  t("normalize 去空白且补默认字段",
    n.name === "甲线" && n.surface === "表象现象" && n.thread === "线头线索" &&
    n.trigger === "引爆条件" && n.truth === "幕后真相" &&
    n.id === "" && n.createdAt === "" && n.updatedAt === "");
  t("normalize 非法 stage 回退潜伏", n.stage === "潜伏");
  t("normalize 保留合法 stage", D.normalizeItem({name: "乙", stage: "裂缝"}).stage === "裂缝");
  t("normalize name 截 6 字", D.normalizeItem({name: "一二三四五六七"}).name === "一二三四五六");
  t("normalize 空输入不抛",
    (() => { const x = D.normalizeItem(null); return x.name === "" && x.stage === "潜伏" && x.surface === ""; })());

  const good = base({ name: "甲线", stage: "留痕" });
  t("validate 合法项 ok", D.validateItem(good).ok === true && D.validateItem(good).errors.length === 0);
  t("validate 空 name 报错", (() => {
    const r = D.validateItem(base({ name: "  " }));
    return !r.ok && r.errors.includes("name");
  })());
  t("validate name 超过 6 字报错", (() => {
    const r = D.validateItem(base({ name: "一二三四五六七" }));
    return !r.ok && r.errors.includes("name") &&
      D.validateItem(base({ name: "一二三四五六" })).ok === true;
  })());
  t("validate 非法 stage 报错", (() => {
    const r = D.validateItem(base({ stage: "乱" }));
    return !r.ok && r.errors.includes("stage");
  })());
  t("validate truth/surface 必填报错", (() => {
    const a = D.validateItem(base({ truth: "  " }));
    const b = D.validateItem(base({ surface: "" }));
    return !a.ok && a.errors.includes("truth") &&
      !b.ok && b.errors.includes("surface") && a.errors.includes("surface") === false;
  })());
  t("validate thread/trigger 可空", D.validateItem(base({ thread: "", trigger: "" })).ok === true);
  t("validate 空对象不通过", D.validateItem(null).ok === false && D.validateItem({}).errors.length >= 4);
}

/* ── addItem ── */
{
  const s0 = D.emptyState();
  const s0snap = snap(s0);
  const item0 = base({ name: " 甲线 ", truth: " 真甲 ", surface: " 表甲 ", createdAt: "", updatedAt: "" });
  const item0snap = snap(item0);
  const r1 = D.addItem(s0, item0, { now: "2024-02-01" });
  t("addItem 成功返回新 state 与 added",
    !r1.error && r1.added && r1.state.items.length === 1 &&
    r1.added.id === "D1" && r1.added.name === "甲线" &&
    r1.added.stage === "潜伏" && r1.added.truth === "真甲" && r1.added.surface === "表甲");
  t("addItem 时间戳使用 opts.now", r1.added.createdAt === "2024-02-01" &&
    r1.added.updatedAt === "2024-02-01" && r1.state.updatedAt === "2024-02-01");
  t("addItem 不原地改原 state 与输入 item",
    snap(s0) === s0snap && snap(item0) === item0snap && s0.items.length === 0);

  const r2 = D.addItem(r1.state, base({ name: "乙线" }), { now: "2024-02-02" });
  t("addItem id 递增 D2", !r2.error && r2.added.id === "D2" && r2.state.items.length === 2);
  const r3 = D.addItem(r2.state, base({ name: "丙线" }), { now: "2024-02-03" });
  t("addItem 可到上限 3 条", !r3.error && r3.added.id === "D3" && r3.state.items.length === 3);

  const fullSnap = snap(r3.state);
  const r4 = D.addItem(r3.state, base({ name: "丁线" }));
  t("addItem 超过 MAX_ITEMS 返回 max-items",
    r4.error === "max-items" && r4.state.items.length === 3 && !r4.added &&
    snap(r3.state) === fullSnap);

  const r1snap = snap(r1.state);
  const dup = D.addItem(r1.state, base({ name: " 甲线 " }));
  t("addItem 同名拒绝 duplicate 且不改原 state",
    dup.error === "duplicate" && dup.state.items.length === 1 && snap(r1.state) === r1snap);

  const noTruth = D.addItem(s0, base({ name: "缺真", truth: "   " }));
  t("addItem 缺 truth 返回 missing-truth",
    noTruth.error === "missing-truth" && noTruth.state.items.length === 0);
  const noSurface = D.addItem(s0, base({ name: "缺表", surface: "" }));
  t("addItem 缺 surface 返回 missing-surface",
    noSurface.error === "missing-surface" && noSurface.state.items.length === 0);
  const emptyName = D.addItem(s0, base({ name: "   " }));
  t("addItem 空 name 拒绝", !!emptyName.error && !emptyName.added && emptyName.state.items.length === 0);
  const trunc = D.addItem(s0, base({ name: "一二三四五六七" }));
  t("addItem 走 normalize 截 6 字", !trunc.error && trunc.added.name === "一二三四五六");

  const sparse = { version: 1, items: [{ name: "旧线", stage: "潜伏", truth: "t", surface: "s", id: "D5" }], updatedAt: "" };
  const afterSparse = D.addItem(sparse, base({ name: "新线" }));
  t("addItem 在已有 D5 后 id 继续递增 D6", afterSparse.added.id === "D6" && sparse.items.length === 1);
}

/* ── updateItem / removeItem ── */
{
  const s = D.addItem(D.addItem(D.emptyState(), base({ name: "甲线", truth: "旧真", surface: "旧表" })).state,
    base({ name: "乙线", truth: "乙真", surface: "乙表" })).state;
  const before = snap(s);

  const u1 = D.updateItem(s, "乙线", { surface: "新表", stage: "留痕", foo: "应忽略" }, { now: "2024-03-01" });
  t("updateItem 按名称定位而非下标",
    !u1.error && u1.item.name === "乙线" && u1.item.surface === "新表" &&
    u1.item.stage === "留痕" && u1.state.items[0].name === "甲线" &&
    u1.state.items[0].surface === "旧表" && u1.state.items[1].surface === "新表");
  t("updateItem 未知字段被忽略", u1.item.foo === undefined && !("foo" in u1.state.items[1]));
  t("updateItem 不原地改原 state", snap(s) === before);

  const ren = D.updateItem(s, "甲线", { name: "新甲" });
  t("updateItem 支持改名且保留 id/createdAt",
    !ren.error && ren.item.name === "新甲" && ren.item.id === "D1" &&
    ren.item.createdAt === "2024-01-01" && ren.state.items[0].name === "新甲");

  const dup = D.updateItem(s, "甲线", { name: "乙线" });
  t("updateItem 改名重复返回 duplicate 且不改原",
    dup.error === "duplicate" && snap(dup.state) === before && s.items[0].name === "甲线");

  const longName = D.updateItem(s, "甲线", { name: "一二三四五六七" });
  t("updateItem 超长 name 截 6 字",
    !longName.error && longName.item.name === "一二三四五六" &&
    longName.state.items[0].name === "一二三四五六");

  const unknown = D.updateItem(s, "不存在", { stage: "裂缝" });
  t("updateItem 未知名称 not-found", unknown.error === "not-found" && snap(unknown.state) === before);
  const emptyRename = D.updateItem(s, "甲线", { name: "  " });
  t("updateItem 改名空串拒绝", !!emptyRename.error && snap(s) === before);

  const rm = D.removeItem(s, "甲线", { now: "2024-03-02" });
  t("removeItem 按名称删除并返回 removed",
    !rm.error && rm.removed && rm.removed.name === "甲线" &&
    rm.state.items.length === 1 && rm.state.items[0].name === "乙线" && snap(s) === before);
  const rmMiss = D.removeItem(s, "不存在");
  t("removeItem 未知名称 not-found", rmMiss.error === "not-found" && rmMiss.state.items.length === 2);
}

/* ── advanceStage ── */
{
  let st = D.addItem(D.emptyState(), base({ name: "甲线" })).state;
  const snap0 = snap(st);
  const a1 = D.advanceStage(st, "甲线", { now: "2024-04-01" });
  t("advanceStage 潜伏只升一档到留痕",
    !a1.error && a1.item.stage === "留痕" && a1.state.items[0].stage === "留痕" &&
    snap(st) === snap0);
  const a2 = D.advanceStage(a1.state, "甲线");
  t("advanceStage 留痕只升一档到裂缝", a2.item.stage === "裂缝");
  const a3 = D.advanceStage(a2.state, "甲线");
  t("advanceStage 裂缝只升一档到临界", a3.item.stage === "临界");
  const a4 = D.advanceStage(a3.state, "甲线");
  t("advanceStage 临界不再升并报错/保持临界",
    !!a4.error && a4.state.items[0].stage === "临界" && a3.state.items[0].stage === "临界");
  const miss = D.advanceStage(a3.state, "不存在");
  t("advanceStage 未知名称 not-found", miss.error === "not-found");
}

/* ── receipt 每轮回执 ── */
{
  let st = D.emptyState();
  st = D.addItem(st, base({ name: "甲线", truth: "甲真相", surface: "甲表象", thread: "甲线头", trigger: "甲引爆" })).state;
  st = D.addItem(st, base({ name: "乙线", truth: "乙真相", surface: "乙表象" })).state;
  st = D.addItem(st, base({ name: "丙线", truth: "丙真相", surface: "丙表象" })).state;
  const before = snap(st);

  const r1 = D.receipt(st, [{
    name: "甲线", stage: "留痕", surface: "改表象", thread: "改线头",
    trigger: "改引爆", truth: "改真相"
  }], { now: "2024-05-01" });
  t("receipt 只更新 stage，其他显式字段一律忽略",
    JSON.stringify(r1.applied) === JSON.stringify(["甲线"]) &&
    r1.state.items[0].stage === "留痕" &&
    r1.state.items[0].surface === "甲表象" && r1.state.items[0].thread === "甲线头" &&
    r1.state.items[0].trigger === "甲引爆" && r1.state.items[0].truth === "甲真相");
  t("receipt 不改原 state", snap(st) === before);

  const r2 = D.receipt(st, [
    { name: "甲线", stage: "裂缝" },
    { name: "乙线", stage: "潜伏" },
    { name: "写错名", stage: "留痕" }
  ]);
  t("receipt 多更新按名称应用并记录 ignored",
    JSON.stringify(r2.applied) === JSON.stringify(["甲线", "乙线"]) &&
    JSON.stringify(r2.ignored) === JSON.stringify(["写错名"]) &&
    r2.state.items[0].stage === "裂缝" && r2.state.items[1].stage === "潜伏" &&
    r2.state.items[2].stage === "潜伏");

  const r3 = D.receipt(st, [
    { name: "新名", stage: "留痕" },
    { name: "无字段新名" }
  ]);
  t("receipt 未知新名（缺 truth+surface）ignored 且不建线不占上限",
    r3.applied.length === 0 &&
    r3.ignored.includes("新名") && r3.ignored.includes("无字段新名") &&
    r3.state.items.length === 3 && r3.state.items.every(x => x.name !== "新名"));

  const r4 = D.receipt(st, [
    { name: "丙线", stage: "乱写" },
    { name: "", stage: "留痕" },
    null
  ]);
  t("receipt 非法 stage/空名/坏项进 ignored",
    r4.applied.length === 0 && r4.ignored.length === 3 &&
    r4.state.items[2].stage === "潜伏");
  t("receipt 不原地改原 state（多轮后）", snap(st) === before);
}

/* ── activeItems / byStage / summary ── */
{
  let st = D.emptyState();
  st = D.addItem(st, base({ name: "甲线", stage: "潜伏", thread: "甲线头", trigger: "甲引爆", surface: "甲表象", truth: "甲真相" })).state;
  st = D.addItem(st, base({ name: "乙线", stage: "裂缝", thread: "乙线头", trigger: "乙引爆", surface: "乙表象", truth: "乙真相" })).state;
  st = D.addItem(st, base({ name: "丙线", stage: "临界", thread: "丙线头", trigger: "丙引爆", surface: "丙表象", truth: "丙真相" })).state;

  t("activeItems 返回最多 3 条在册项", D.activeItems(st).length === 3 &&
    D.activeItems(st).map(x => x.name).join(",") === "甲线,乙线,丙线");
  const grouped = D.byStage(st);
  t("byStage 按四档分组",
    grouped["潜伏"].length === 1 && grouped["潜伏"][0].name === "甲线" &&
    grouped["留痕"].length === 0 && grouped["裂缝"].length === 1 &&
    grouped["裂缝"][0].name === "乙线" && grouped["临界"].length === 1 &&
    grouped["临界"][0].name === "丙线");

  const sum = D.summary(st);
  t("summary 默认不含 truth",
    sum.indexOf("甲真相") < 0 && sum.indexOf("乙真相") < 0 && sum.indexOf("丙真相") < 0 &&
    sum.indexOf("真相") < 0);
  t("summary 默认含 name/stage/thread/trigger",
    sum.indexOf("甲线") >= 0 && sum.indexOf("潜伏") >= 0 &&
    sum.indexOf("甲线头") >= 0 && sum.indexOf("甲引爆") >= 0 &&
    sum.indexOf("乙线头") >= 0 && sum.indexOf("丙引爆") >= 0);
  const sumT = D.summary(st, { includeTruth: true });
  t("summary includeTruth=true 才含 truth",
    sumT.indexOf("甲真相") >= 0 && sumT.indexOf("乙真相") >= 0 && sumT.indexOf("丙真相") >= 0);

  const longState = D.addItem(D.emptyState(), base({
    name: "长线", thread: "很长".repeat(300), trigger: "触发".repeat(300), truth: "真相".repeat(300)
  })).state;
  const cut = D.summary(longState, { maxChars: 40 });
  t("summary 超长按 maxChars 截断",
    cut.length <= 40 && cut.charAt(cut.length - 1) === "…");
  const cut2 = D.summary(longState, 20);
  t("summary 数字参数也可截断", cut2.length <= 20 && cut2.charAt(cut2.length - 1) === "…");
  t("summary 默认长度上限会截断超长摘要",
    D.summary(longState).length <= D.DEFAULT_SUMMARY_CHARS &&
    D.summary(longState).length < longState.items[0].thread.length);
  t("summary 空 state 返回空串",
    D.summary(D.emptyState()) === "" && D.summary({ version: 1, items: [], updatedAt: "" }) === "");

  const many = {
    version: 1, updatedAt: "",
    items: [1, 2, 3, 4, 5].map(i => base({ name: "线" + i, id: "D" + i }))
  };
  t("summary / activeItems 最多 3 条",
    D.summary(many).split("\n").length === 3 && D.activeItems(many).length === 3);
}

/* ── buildReceiptGuide ── */
{
  const g = D.buildReceiptGuide();
  t("buildReceiptGuide 含回执/trigger/剧情/状态关键词",
    g.indexOf("回执") >= 0 && g.indexOf("trigger") >= 0 &&
    g.indexOf("本轮剧情") >= 0 && g.indexOf("当前状态") >= 0 &&
    g.indexOf("变化状态") >= 0 && g.indexOf("无变化可沿用") >= 0);
  t("buildReceiptGuide 强调不得捏造新线/不建空线",
    g.indexOf("不得捏造新线") >= 0 && g.indexOf("不建空线") >= 0);
  t("buildReceiptGuide 列出四档状态且不超 300 字",
    D.STAGES.every(s => g.indexOf(s) >= 0) && g.length <= 300);
  const g2 = D.buildReceiptGuide(["留痕", "临界"]);
  t("buildReceiptGuide 支持传入 stages 子集",
    g2.indexOf("留痕") >= 0 && g2.indexOf("临界") >= 0 &&
    g2.indexOf("潜伏") < 0 && g2.length <= 300);
  const stateForGuide = D.addItem(D.emptyState(), base({ name: "导引线", trigger: "钟响" })).state;
  const g3 = D.buildReceiptGuide(stateForGuide);
  t("buildReceiptGuide 可接收 state 并带在册名",
    g3.indexOf("导引线") >= 0 && g3.length <= 300);
}

/* ── 持久化 ── */
{
  const scope = D.scopeKey("run1", "默认");
  t("scopeKey 前缀与双参格式", scope === "nd_rp_darklines_v1::run1::默认" &&
    D.scopeKey(null, null) === "nd_rp_darklines_v1::::" &&
    D.scopeKey("only") === "nd_rp_darklines_v1::only");
  const st = D.addItem(D.emptyState(), base({ name: "存档线", truth: "存档真相" }), { now: "2024-06-01" }).state;
  const saved = D.save(scope, st);
  t("save 返回归一化 state 并写入 localStorage",
    saved.items.length === 1 && store[scope] && JSON.parse(store[scope]).items[0].name === "存档线");
  const loaded = D.load(scope);
  t("save/load 往返一致",
    loaded.version === 1 && loaded.updatedAt === "2024-06-01" &&
    loaded.items.length === 1 && loaded.items[0].name === "存档线" &&
    loaded.items[0].truth === "存档真相" && loaded.items[0].id === "D1");
  D.clear(scope);
  t("clear 后 load 返回空 state", store[scope] === undefined &&
    D.load(scope).items.length === 0 && D.load(scope).version === 1);

  const badScope = D.scopeKey("runX", "坏档");
  localStorage.setItem(badScope, "{bad json");
  let threw = false, broken;
  try{ broken = D.load(badScope); }catch(e){ threw = true; }
  t("load 损坏 JSON 不抛且返回空 state",
    !threw && broken && broken.version === 1 &&
    Array.isArray(broken.items) && broken.items.length === 0 && broken.updatedAt === "");
  localStorage.setItem(badScope, "[]");
  t("load 非对象/缺 items 返回空 state",
    D.load(badScope).items.length === 0 && (() => {
      localStorage.setItem(badScope, JSON.stringify({ version: 1, items: "x" }));
      return D.load(badScope).items.length === 0;
    })());
  localStorage.setItem(badScope, JSON.stringify({
    version: 1, updatedAt: "t",
    items: [1, 2, 3, 4].map(i => base({ name: "线" + i, id: "D" + i }))
  }));
  t("load 最多保留 3 条", D.load(badScope).items.length === 3);
}

/* ── 静态约束 ── */
{
  const src = fs.readFileSync(path.join(WWW, "rp", "darklines.js"), "utf8");
  const banned = [["fe", "tch"].join(""), ["doc", "ument"].join(""),
    ["set", "Timeout"].join(""), ["set", "Interval"].join(""), ["XMLHttp", "Request"].join("")];
  t("静态无网络/DOM/定时器",
    banned.every(w => !new RegExp("\\b" + w + "\\b").test(src)));
  t("UMD/CommonJS 导出标记",
    src.indexOf("module.exports = api") >= 0 &&
    src.indexOf("globalThis.RP_DARKLINES = api") >= 0);
}

console.log(`darklines: ${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
