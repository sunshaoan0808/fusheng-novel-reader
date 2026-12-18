/* RP_EVENTS 事件池/抽签/落地状态单测（纯 Node，自建 localStorage mock）。 */
const fs = require("fs");
const path = require("path");

const store = Object.create(null);
global.localStorage = {
  getItem(k){ return Object.prototype.hasOwnProperty.call(store, k) ? store[k] : null; },
  setItem(k, v){ store[k] = String(v); },
  removeItem(k){ delete store[k]; },
  clear(){ for(const k of Object.keys(store)) delete store[k]; }
};

const WWW = fs.existsSync(path.join(__dirname, "..", "assets", "www"))
  ? path.join(__dirname, "..", "assets", "www")
  : path.join(__dirname, "..", "www");
const E = require(path.join(WWW, "rp", "events.js"));
let pass = 0, fail = 0;
const t = (name, cond) => { cond ? pass++ : (fail++, console.log("FAIL:", name)); };
const clone = v => JSON.parse(JSON.stringify(v));
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);
function makeState(pools){
  return {version: 1, pools, active: null, history: [], usedOnce: [], cooldowns: {}, updatedAt: ""};
}

/* ── 导出与默认池 ── */
{
  t("UMD 导出与 globalThis 一致", !!E && globalThis.RP_EVENTS === E);
  const names = ["scopeKey", "load", "save", "clear", "DEFAULT_POOLS", "LAND_STAGES",
    "normalizePool", "normalizeEvent", "drawEvent", "lockEvent", "setLandStage", "tickTurn",
    "schedulerSummary", "buildLandingGuide", "activeEvent", "poolStats", "resetState"];
  t("全部接口导出", names.every(n => E[n] !== undefined));
  t("存储前缀", E.PREFIX === "nd_rp_events_v1::" &&
    E.scopeKey("run1", "默认") === "nd_rp_events_v1::run1::默认" &&
    E.scopeKey(null, null) === "nd_rp_events_v1::::");
  t("落地四档常量", eq(E.LAND_STAGES, ["无事件", "落地中", "已落地", "受阻未落"]));
  t("DEFAULT_POOLS 至少 3 个池且含日常/关系/探索",
    Array.isArray(E.DEFAULT_POOLS) && E.DEFAULT_POOLS.length >= 3 &&
    ["日常", "关系", "探索"].every(n => E.DEFAULT_POOLS.some(p => p.name === n)));
  t("默认池 2~3 条事件且字段有效",
    E.DEFAULT_POOLS.every(p => p.id && p.name && p.enabled === true &&
      Array.isArray(p.events) && p.events.length >= 2 && p.events.length <= 3 &&
      p.events.every(e => e.id && e.title && e.text && e.text.length <= 200 &&
        Array.isArray(e.tags) && e.weight >= 0.1 && e.weight <= 100)));
  const rs = E.resetState();
  t("resetState 形状", rs.version === 1 && Array.isArray(rs.pools) && rs.pools.length >= 3 &&
    rs.active === null && Array.isArray(rs.history) && rs.history.length === 0 &&
    Array.isArray(rs.usedOnce) && eq(rs.cooldowns, {}) && rs.updatedAt === "");
  rs.pools[0].events[0].title = "被改掉";
  t("resetState 每次返回独立副本", E.resetState().pools[0].events[0].title !== "被改掉");
}

/* ── 归一化 ── */
{
  const ev = E.normalizeEvent({id: "  x ", title: "标题", text: "a".repeat(400), tags: [" 甲 ", "甲", ""], weight: 999, once: "true", cooldown: "3"});
  t("normalizeEvent 截断 text≤200", ev.text.length <= 200 && ev.title === "标题");
  t("normalizeEvent weight 上界 100", ev.weight === 100);
  t("normalizeEvent tags 去重去空", eq(ev.tags, ["甲"]));
  t("normalizeEvent once/cooldown 规范化", ev.once === true && ev.cooldown === 3 && ev.id === "x");
  const lo = E.normalizeEvent({weight: 0, cooldown: -5});
  t("normalizeEvent weight 下界 0.1、负冷却归零", lo.weight === 0.1 && lo.cooldown === 0);
  const bad = E.normalizeEvent(null);
  t("normalizeEvent 非法输入 fallback", bad && bad.id && bad.title && Array.isArray(bad.tags) &&
    bad.weight === 1 && bad.once === false && bad.cooldown === 0);
  const pool = E.normalizePool({id: "p", weight: 0, enabled: "false", events: [{title: "无id"}, null, "bad"]}, 0);
  t("normalizePool 规范化权重/禁用/过滤非法事件",
    pool.id === "p" && pool.weight === 0.1 && pool.enabled === false && pool.events.length === 1 &&
    pool.events[0].id === "event-1");
  const p2 = E.normalizePool({});
  t("normalizePool 空输入 fallback", !!p2.id && p2.name && p2.enabled === true &&
    p2.weight === 1 && Array.isArray(p2.events));
}

/* ── 抽签 ── */
{
  const pools = [
    {id: "pA", name: "A", weight: 1, enabled: true, events: [
      {id: "a", title: "A1", text: "a", tags: ["t1"], weight: 1, once: false, cooldown: 0},
      {id: "b", title: "A2", text: "b", tags: ["t2"], weight: 3, once: false, cooldown: 0}
    ]},
    {id: "pB", name: "B", weight: 2, enabled: true, events: [
      {id: "c", title: "B1", text: "c", tags: ["t1", "t3"], weight: 1, once: false, cooldown: 0}
    ]}
  ];
  const st = makeState(pools);
  const before = JSON.stringify(st);
  t("drawEvent random=0 取首个候选", E.drawEvent(st, {random: () => 0}).event.id === "a");
  t("drawEvent random 边界 0.16 仍取 a", E.drawEvent(st, {random: () => 0.16}).event.id === "a");
  t("drawEvent random 边界 0.17 进入 b", E.drawEvent(st, {random: () => 0.17}).event.id === "b");
  t("drawEvent random 边界 0.66 仍取 b", E.drawEvent(st, {random: () => 0.66}).event.id === "b");
  t("drawEvent random 边界 0.67 进入 c", E.drawEvent(st, {random: () => 0.67}).event.id === "c");
  t("drawEvent random=1 钳到末项", E.drawEvent(st, {random: () => 1}).event.id === "c");
  const d0 = E.drawEvent(st, {random: () => 0});
  t("drawEvent 返回 event/pool/key 且不改 state",
    d0.event.id === "a" && d0.pool.id === "pA" && d0.key === "pA::a" &&
    JSON.stringify(st) === before && !("active" in st && st.active));
  t("drawEvent 支持直接注入函数", E.drawEvent(st, () => 0.9).event.id === "c");
  const disPool = clone(st);
  disPool.pools[0].enabled = false;
  t("drawEvent 过滤 disabled pool", E.drawEvent(disPool, {random: () => 0}).pool.id === "pB");
  const disEv = clone(st);
  disEv.pools[0].events[0].enabled = false;
  t("drawEvent 过滤 enabled=false 事件", E.drawEvent(disEv, {random: () => 0}).event.id === "b");
  const used = clone(st);
  used.usedOnce = ["pA::a"];
  t("drawEvent 过滤 usedOnce 已用", E.drawEvent(used, {random: () => 0}).event.id === "b");
  const usedId = clone(st);
  usedId.usedOnce = ["a"];
  t("drawEvent 兼容 usedOnce 存 eventId", E.drawEvent(usedId, {random: () => 0}).event.id === "b");
  const cd = clone(st);
  cd.cooldowns = {a: 1};
  t("drawEvent 过滤 cooldown>0", E.drawEvent(cd, {random: () => 0}).event.id === "b");
  t("drawEvent poolIds 过滤", E.drawEvent(st, {random: () => 0, poolIds: ["pB"]}).event.id === "c" &&
    E.drawEvent(st, {random: () => 0, poolIds: ["pB"]}).key === "pB::c");
  t("drawEvent tags 过滤（任一命中）",
    E.drawEvent(st, {random: () => 0, tags: ["t2"]}).event.id === "b" &&
    E.drawEvent(st, {random: () => 0, tags: ["t3"]}).event.id === "c");
  t("drawEvent tags/poolIds 无候选返回 null",
    E.drawEvent(st, {random: () => 0, tags: ["不存在"]}) === null &&
    E.drawEvent(st, {random: () => 0, poolIds: ["nope"]}) === null &&
    E.drawEvent(makeState([]), {random: () => 0}) === null);
  const frozen = JSON.parse(JSON.stringify(st));
  Object.freeze(frozen.pools);
  let threw = false;
  try{ E.drawEvent(frozen, {random: () => 0}); }catch(e){ threw = true; }
  t("drawEvent 不写冻结 state", !threw);
}

/* ── lockEvent ── */
{
  const pools = [
    {id: "pA", name: "A", weight: 1, enabled: true, events: [
      {id: "once1", title: "一次性", text: "一次性内容", tags: [], weight: 1, once: true, cooldown: 3},
      {id: "normal1", title: "普通", text: "普通内容", tags: [], weight: 1, once: false, cooldown: 0}
    ]}
  ];
  const base = makeState(pools);
  const before = clone(base);
  const draw = E.drawEvent(base, {random: () => 0});
  const locked = E.lockEvent(base, draw);
  t("lockEvent 不改原 state", eq(base, before));
  t("lockEvent 返回新 state", locked !== base && locked !== draw);
  t("lockEvent active 结构完整",
    locked.active && locked.active.key === "pA::once1" &&
    locked.active.poolId === "pA" && locked.active.eventId === "once1" &&
    locked.active.title === "一次性" && locked.active.text === "一次性内容" &&
    locked.active.stage === "落地中" && typeof locked.active.drawnAt === "string" &&
    locked.active.drawnAt.length > 0 && locked.active.window === 2);
  t("lockEvent once 放入 usedOnce", eq(locked.usedOnce, ["pA::once1"]));
  t("lockEvent 设置 cooldown 初始值", locked.cooldowns.once1 === 3);
  t("lockEvent 后 once 事件不再被抽中",
    (() => { const d = E.drawEvent(locked, {random: () => 0}); return d && d.event.id === "normal1"; })());
  const again = E.lockEvent(locked, draw);
  t("重复 lock 同一事件不覆盖 active/不重复 usedOnce",
    again.active.key === locked.active.key && eq(again.usedOnce, ["pA::once1"]));
  const otherDraw = E.drawEvent(makeState([{id: "pX", name: "X", weight: 1, enabled: true,
    events: [{id: "x1", title: "别的", text: "x", tags: [], weight: 1, once: false, cooldown: 0}]}]), {random: () => 0});
  const again2 = E.lockEvent(locked, otherDraw);
  t("已有 active 时重复 lock 不顶替当前事件", again2.active.key === "pA::once1");
  const noop = E.lockEvent(base, null);
  t("lockEvent 非法 draw 安全返回副本", noop && noop !== base && noop.active === null && eq(noop, base) && eq(base, before));
  const nonOnce = E.lockEvent(base, E.drawEvent(base, {random: () => 0.99}));
  t("lockEvent 非 once 不进 usedOnce", nonOnce.active.eventId === "normal1" && nonOnce.usedOnce.length === 0);
  t("lockEvent 非 once cooldown=0 不产生正冷却", !(nonOnce.cooldowns.normal1 > 0));
}

/* ── 落地四档 / 窗口 / 冷却 ── */
{
  const base = makeState([
    {id: "p", name: "P", weight: 1, enabled: true, events: [
      {id: "e1", title: "事件一", text: "内容一", tags: [], weight: 1, once: false, cooldown: 2},
      {id: "e2", title: "事件二", text: "内容二", tags: [], weight: 1, once: false, cooldown: 0}
    ]}
  ]);
  const draw = E.drawEvent(base, {random: () => 0});
  const locked = E.lockEvent(base, draw);
  const before = JSON.stringify(locked);
  const invalid = E.setLandStage(locked, "乱写阶段", "x");
  t("setLandStage 非法值拒绝且不改原 state",
    invalid.active && invalid.active.stage === "落地中" && JSON.stringify(locked) === before);
  const still = E.setLandStage(locked, "落地中", "备注");
  t("setLandStage 落地中保留 active", still.active && still.active.stage === "落地中");
  const landed = E.setLandStage(locked, "已落地", "雨后回响");
  t("setLandStage 已落地转 history 并清 active",
    landed.active === null && landed.history.length === 1 &&
    landed.history[0].stage === "已落地" && landed.history[0].title === "事件一" &&
    landed.history[0].note === "雨后回响" && landed.history[0].window === 0);
  t("setLandStage 已落地保留 last 快照",
    landed.last && landed.last.stage === "已落地" && landed.last.key === "p::e1");
  const blocked = E.setLandStage(locked, "受阻未落", "被阻挡");
  t("setLandStage 受阻未落转 history 并清 active",
    blocked.active === null && blocked.history.length === 1 &&
    blocked.history[0].stage === "受阻未落" && blocked.last.stage === "受阻未落");
  t("受阻未落消耗窗口（history/last window=0）",
    blocked.history[0].window === 0 && blocked.last.window === 0);
  const none = E.setLandStage(locked, "无事件", "");
  t("setLandStage 无事件清空 active", none.active === null);
  t("setLandStage 无 active 时安全返回", (() => {
    const r = E.setLandStage(base, "已落地", "x");
    return r && r.active === null && Array.isArray(r.history) && r.history.length === 0;
  })());
  const t1 = E.tickTurn(locked);
  t("tickTurn active window 2→1 仍落地中",
    t1.active && t1.active.window === 1 && t1.active.stage === "落地中" && t1.history.length === 0);
  t("tickTurn cooldown 递减 2→1", t1.cooldowns.e1 === 1);
  const t2 = E.tickTurn(t1);
  t("tickTurn window 归零转受阻未落并清 active",
    t2.active === null && t2.history.length === 1 &&
    t2.history[0].stage === "受阻未落" && t2.history[0].window === 0 &&
    t2.last.stage === "受阻未落");
  t("tickTurn cooldown 1→0 不为负", t2.cooldowns.e1 === 0);
  const t3 = E.tickTurn(t2);
  t("tickTurn cooldown 已 0 保持 0", t3.cooldowns.e1 === 0 && t3.active === null);
  t("tickTurn 不改原 state", JSON.stringify(locked) === before);
  const tickNoActive = E.tickTurn(base);
  t("tickTurn 无 active 安全", tickNoActive.active === null && tickNoActive.history.length === 0);
}

/* ── 摘要与落地指引 ── */
{
  const empty = E.resetState();
  const s0 = E.schedulerSummary(empty, {date: "2026-12-18"});
  t("schedulerSummary 无 active 明确提示", s0.indexOf("当前无抽中事件") >= 0 && s0.indexOf("2026-12-18") >= 0);
  const base = makeState([
    {id: "p", name: "P", weight: 1, enabled: true, events: [
      {id: "e1", title: "事件一", text: "内容一", tags: [], weight: 1, once: false, cooldown: 0},
      {id: "e2", title: "事件二", text: "内容二", tags: [], weight: 1, once: false, cooldown: 0}
    ]}
  ]);
  const locked = E.lockEvent(base, E.drawEvent(base, {random: () => 0}));
  const s1 = E.schedulerSummary(locked, {date: "2026-12-18"});
  t("schedulerSummary 含日期/标题/阶段/窗口",
    s1.indexOf("2026-12-18") >= 0 && s1.indexOf("事件一") >= 0 &&
    s1.indexOf("落地中") >= 0 && s1.indexOf("窗口") >= 0 && s1.indexOf("2") >= 0);
  t("schedulerSummary 默认 ≤500 字", s1.length <= 500);
  const landed = E.setLandStage(locked, "已落地", "余韵悠长");
  const s2 = E.schedulerSummary(landed, {date: "2026-12-18"});
  t("schedulerSummary 含最近余韵/last 状态",
    s2.indexOf("已落地") >= 0 && s2.indexOf("余韵悠长") >= 0 && s2.indexOf("当前无抽中事件") >= 0);
  let hist = landed;
  for(let i = 0; i < 8; i++){
    const d = E.drawEvent(makeState(base.pools), {random: () => 0});
    const l = E.lockEvent(makeState(base.pools), d);
    const r = E.setLandStage(l, i % 2 ? "已落地" : "受阻未落", "余韵" + i);
    hist.history = hist.history.concat(r.history);
    hist.last = r.last;
  }
  const sNoHist = E.schedulerSummary(hist, {date: "2026-12-18"});
  const sHist = E.schedulerSummary(hist, {date: "2026-12-18", includeHistory: true});
  t("schedulerSummary includeHistory 增加历史条目",
    sHist.length > sNoHist.length && sHist.indexOf("历史记录") >= 0 && sNoHist.indexOf("历史记录") < 0);
  const sCut = E.schedulerSummary(hist, {date: "2026-12-18", includeHistory: true, maxChars: 50});
  t("schedulerSummary 按 maxChars 截断", sCut.length <= 50 && sCut.charAt(sCut.length - 1) === "…");
  t("schedulerSummary 大历史默认截断 ≤500", sHist.length <= 500);

  const guide = E.buildLandingGuide({id: "e1", title: "事件一", text: "雨夜来信"}, "此刻在客栈等人");
  const gwords = ["种子", "差值", "直落", "变形", "铺垫", "载体", "场所", "核心动作", "硬塞", "拖延", "四档", "无事件", "落地中", "已落地", "受阻未落"];
  t("buildLandingGuide 关键词齐全", gwords.every(w => guide.indexOf(w) >= 0));
  t("buildLandingGuide ≤400 字", guide.length <= 400);
  const longGuide = E.buildLandingGuide({id: "x", title: "长".repeat(200), text: "文".repeat(500)}, "境".repeat(500));
  t("buildLandingGuide 超长输入仍 ≤400 且保留四档",
    longGuide.length <= 400 && longGuide.indexOf("四档") >= 0 && longGuide.indexOf("受阻未落") >= 0);
  t("buildLandingGuide 空输入安全", (() => {
    const g = E.buildLandingGuide(null, null);
    return typeof g === "string" && g.length > 0 && g.length <= 400 && g.indexOf("差值") >= 0;
  })());
}

/* ── activeEvent / poolStats ── */
{
  const st = makeState([
    {id: "p1", name: "池一", weight: 2, enabled: true, events: [
      {id: "a", title: "A", text: "", tags: [], weight: 1, once: false, cooldown: 0},
      {id: "b", title: "B", text: "", tags: [], weight: 2, once: false, cooldown: 0},
      {id: "c", title: "C", text: "", tags: [], weight: 5, once: false, cooldown: 0, enabled: false}
    ]},
    {id: "p2", name: "池二", weight: 3, enabled: false, events: [
      {id: "d", title: "D", text: "", tags: [], weight: 1, once: false, cooldown: 0}
    ]}
  ]);
  t("activeEvent 无 active 返回 null", E.activeEvent(st) === null && E.activeEvent(null) === null);
  const locked = E.lockEvent(st, E.drawEvent(st, {random: () => 0}));
  t("activeEvent 返回 active 对象", E.activeEvent(locked) === locked.active);
  const stats = E.poolStats(st);
  t("poolStats 返回每池一项", Array.isArray(stats) && stats.length === 2);
  const p1 = stats.find(x => x.id === "p1");
  t("poolStats 只计启用事件并汇总权重",
    p1 && p1.enabled === true && p1.eventCount === 2 && p1.enabledEventCount === 2 &&
    p1.totalEvents === 3 && p1.weight === 2 && p1.eventWeight === 3 && p1.totalWeight === 6);
  const p2 = stats.find(x => x.id === "p2");
  t("poolStats 禁用池启用数为 0/总权重 0",
    p2 && p2.enabled === false && p2.eventCount === 0 && p2.totalEvents === 1 && p2.totalWeight === 0);
  t("poolStats 支持按池 id 直接索引", stats.p1 && stats.p1.totalWeight === 6);
}

/* ── 持久化 ── */
{
  const scope = E.scopeKey("run1", "默认");
  const base = E.resetState();
  const draw = E.drawEvent(base, {random: () => 0});
  const locked = E.lockEvent(base, draw);
  const saved = E.save(scope, locked);
  const loaded = E.load(scope);
  t("save/load 往返 active/cooldown",
    loaded.active && loaded.active.key === locked.active.key &&
    loaded.active.title === locked.active.title && loaded.cooldowns[locked.active.eventId] === 2);
  t("save 返回归一化副本", saved && saved.version === 1 && Array.isArray(saved.pools));
  E.clear(scope);
  t("clear 后 load 回到默认状态",
    localStorage.getItem(scope) === null && E.load(scope).active === null &&
    E.load(scope).pools.length >= 3);
  localStorage.setItem(scope, "{bad json");
  let threw = false, broken;
  try{ broken = E.load(scope); }catch(e){ threw = true; }
  t("损坏 JSON load 不抛且返回合法状态",
    !threw && broken && broken.version === 1 && Array.isArray(broken.pools) &&
    broken.active === null && Array.isArray(broken.history) && Array.isArray(broken.usedOnce));
  localStorage.setItem(scope, "[]");
  t("非对象 JSON load 安全", E.load(scope).version === 1 && E.load(scope).active === null);
  localStorage.setItem(scope, JSON.stringify({version: 1}));
  const partial = E.load(scope);
  t("缺字段 state load 补齐", Array.isArray(partial.pools) && partial.pools.length >= 3 &&
    Array.isArray(partial.history) && eq(partial.cooldowns, {}));
}

/* ── 静态约束 ── */
{
  const src = fs.readFileSync(path.join(WWW, "rp", "events.js"), "utf8");
  const tokens = [["fe", "tch"].join(""), ["doc", "ument"].join(""), ["set", "Timeout"].join(""), ["set", "Interval"].join(""), ["XMLHttp", "Request"].join("")];
  t("静态无网络/DOM/定时器", tokens.every(w => !new RegExp("\\b" + w + "\\b").test(src)));
  t("UMD 显式导出 module.exports 与 globalThis", src.indexOf("module.exports = api") >= 0 &&
    src.indexOf("globalThis.RP_EVENTS = api") >= 0 && src.indexOf("require(") < 0);
  t("不依赖第三方库/无 DOM 事件绑定", src.indexOf("addEventListener") < 0 && src.indexOf("querySelector") < 0);
}

console.log(`events: ${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
