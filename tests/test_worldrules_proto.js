/* 2027-01-01 P2 新增 +rp/plotendinghook.js（加入 startup 源清单）后，静态脚本数门禁同步为 236、STARTUP-SOURCES 154（物理脚本仍 82）。 */
/* 2027-01-01 P2 新增 +rp/plotending.js +rp/plotendingruntime.js +js/app_plotending.js（加入 startup 源清单）后，静态脚本数门禁同步为 236、STARTUP-SOURCES 154（物理脚本仍 82）。 */
/* 2027-01-01 P1-16 新增 +rp/storycheckpoint.js +rp/storysettle.js +js/app_storypanels.js（加入 startup 源清单）后，静态脚本数门禁同步为 236、STARTUP-SOURCES 154（物理脚本仍 82）。 */
/* 2027-01-01 P1-14 新增 +rp/storymap.js +js/app_storymap.js（加入 startup 源清单）后，静态脚本数门禁同步为 236（P1-6c 为 227，P1-5 四模块后为 224，物理脚本仍 82）。 */
/* 2027-01-01 WP2 新增 +rp/fateline.js（P0 命运线目标层）后，静态脚本数门禁按真实值同步为 220。 */
/* 原著线 P1-i · 世界规则引擎原型 RP_WORLDRULES 回归（纯 Node，无依赖、无网络）。
 * 覆盖：模块形态/纯边界、normalizeWorld 旧坏数据/原型污染/不可变/坏输入不抛、
 * Datalog-lite 固定点（同势力 allied/敌对 enemy/环收敛/去重/优先级冲突/新增规则改结果）、
 * 李逵 fixture 结构与因果（tell 只写信念→at_risk；行动校验各 violations；accepted 后
 * e707/e709 invalidated、e711 at_risk、e720 不动、限跳限条、幂等不重复 log）、
 * tick 时间/忙碌/计划生效、知识只能到 at_risk、index 脚本 214 门禁。 */
"use strict";
const fs = require("fs");
const path = require("path");
const vm = require("vm");
const ROOT = path.join(__dirname, "..");
const WR = require(path.join(ROOT, "www", "rp", "worldrules.js"));
const FX = require(path.join(__dirname, "fixtures", "shuihu_likui.js"));
const src = fs.readFileSync(path.join(ROOT, "www", "rp", "worldrules.js"), "utf8");
const index = fs.readFileSync(path.join(ROOT, "www", "index.html"), "utf8");

let pass = 0, fail = 0;
function t(name, ok, extra){
  if(ok) pass++;
  else { fail++; console.log("FAIL:", name, extra !== undefined ? (" :: " + extra) : ""); }
}
const json = v => JSON.stringify(v);
const clone = v => JSON.parse(JSON.stringify(v));
const hasCode = (r, code) => !!(r && Array.isArray(r.violations) && r.violations.some(v => v.code === code));
function freshKnown(cred){
  const fx = FX.buildShuihuLiKui();
  const told = WR.tell(fx.world, { fromId: "hunter", toId: "likui",
    fact: { id: "tiger_yiling", text: "沂岭有虎" }, credibility: cred === undefined ? 0.9 : cred });
  const ticked = WR.tick(told.world, 1, { rules: fx.rules });
  return { fx, told, ticked, world: ticked.world, rules: fx.rules };
}
function cloneWith(fn){ const w = clone(freshKnown().world); fn(w); return w; }

/* ---------- 0. 模块形态/纯边界/加载 ---------- */
{
  t("VERSION=1 且 API 齐全，同时 CommonJS / globalThis.RP_WORLDRULES",
    WR.VERSION === 1
    && ["createWorldState","normalizeWorld","validateRules","defaultRules","deriveRelations",
        "tell","proposeAction","applyAction","tick","reportWorld"].every(k => typeof WR[k] === "function")
    && /module\.exports\s*=\s*api/.test(src) && /globalThis\.RP_WORLDRULES\s*=\s*api/.test(src));
  t("模块无 DOM/本地存储/定时器/网络/eval/innerHTML",
    !/\b(?:document|localStorage|sessionStorage|XMLHttpRequest|setTimeout|setInterval|fetch|eval)\b/.test(src)
    && !/\.innerHTML\b/.test(src) && !/new\s+Function\b/.test(src));
  t("VM 经典脚本挂 globalThis.RP_WORLDRULES",
    (() => {
      const ctx = { console }; ctx.globalThis = ctx; vm.createContext(ctx);
      vm.runInContext(src, ctx);
      return !!(ctx.RP_WORLDRULES && ctx.RP_WORLDRULES.VERSION === 1 && typeof ctx.RP_WORLDRULES.tick === "function");
    })());
  t("坏输入各 API 均不抛",
    (() => {
      try {
        WR.normalizeWorld(null); WR.normalizeWorld("{bad"); WR.normalizeWorld("[]");
        WR.createWorldState({ get actors(){ throw new Error("boom"); } });
        WR.validateRules(null); WR.validateRules("x"); WR.deriveRelations(null, null);
        WR.tell(null, null); WR.proposeAction(null, null, null);
        WR.applyAction(null, null, null); WR.tick(null, "bad", null);
        WR.reportWorld(null);
        return true;
      } catch (e) { return false; }
    })());
}

/* ---------- 1. normalizeWorld / 原型污染 / 不可变 ---------- */
{
  const d = WR.createWorldState();
  t("createWorldState 默认形状完整", d.v === 1 && d.day === 0 && json(d.relations) === json({ allied: [], enemy: [], informed: [] })
    && json(d.actors) === "{}" && json(d.events) === "{}" && json(d.locations) === "{}" && json(d.factions) === "{}" && Array.isArray(d.log));
  const polluted = JSON.parse('{"v":1,"__proto__":{"polluted":true},"day":2,"actors":{"__proto__":{"id":"__proto__"},"constructor":{"id":"constructor"},"a":{"id":"a","name":"甲","factionId":"f1","locationId":"l1","attrs":{"ability":"3","resource":2,"trust":{"__proto__":0.9,"b":0.7},"__proto__":{"x":1}},"beliefs":{"__proto__":{"id":"__proto__"},"k1":{"id":"k1","text":"闻","confidence":0.4,"source":"rumor"}},"alive":1}},"events":{"__proto__":{"id":"__proto__"},"e1":{"id":"e1","title":"事","status":"weird","dependsOn":["e1","__proto__","constructor"]}},"locations":{"l1":{"id":"l1","name":"城","travelDays":{"l2":2,"__proto__":9}}},"factions":{"f1":{"id":"f1","name":"势","hostile":["f2"]}},"relations":{"allied":[["a","b"],"bad"]},"log":[{"day":1,"__proto__":{"bad":1}}]}');
  const before = json(polluted);
  const w = WR.normalizeWorld(polluted);
  t("原型污染防护：危险键/id 丢弃且不污染 Object.prototype",
    ({}).polluted === undefined && ({}).x === undefined && ({}).bad === undefined
    && !Object.prototype.hasOwnProperty.call(w.actors, "__proto__")
    && !Object.prototype.hasOwnProperty.call(w.actors, "constructor")
    && !Object.prototype.hasOwnProperty.call(w.events, "__proto__")
    && w.actors.a && w.actors.a.attrs.ability === 3 && w.actors.a.attrs.trust.b === 0.7
    && w.events.e1.status === "canon" && w.events.e1.dependsOn.length === 1
    && w.locations.l1.travelDays.l2 === 2 && w.factions.f1.hostile[0] === "f2");
  t("normalizeWorld 不改入参、旧数组/字符串天/缺失字段默认化",
    json(polluted) === before
    && WR.normalizeWorld({ day: "5", actors: [{ id: "a1", name: "甲", alive: 0, attrs: {}, beliefs: [{ id: "k", text: "旧", confidence: 0.8 }] }] }).day === 5);
  const arr = WR.normalizeWorld({ actors: [{ id: "a1", name: "甲", alive: 0, beliefs: [{ id: "k", text: "旧", confidence: 0.8 }] }],
    events: [{ id: "e1", status: "nope" }], locales: [] });
  t("actors/events 数组归一化：alive 布尔、belief 默认、未知状态回落 canon",
    arr.actors.a1.alive === false && arr.actors.a1.beliefs.k.confidence === 0.8
    && arr.actors.a1.attrs.ability === 0 && arr.events.e1.status === "canon");
}

/* ---------- 2. Datalog-lite 关系推导 ---------- */
{
  const w = WR.normalizeWorld({
    actors: {
      a: { id: "a", factionId: "f1", attrs: { trust: {}, relay: [] }, beliefs: {} },
      b: { id: "b", factionId: "f1", attrs: {}, beliefs: {} },
      c: { id: "c", factionId: "f2", attrs: {}, beliefs: {} }
    },
    factions: {
      f1: { id: "f1", name: "甲势", hostile: ["f2"] },
      f2: { id: "f2", name: "乙势", hostile: [] }
    }
  });
  const before = json(w);
  const r = WR.deriveRelations(w, WR.defaultRules());
  const has = (list, a, b) => list.some(p => p[0] === a && p[1] === b);
  t("默认规则：同势力非敌对 allied 对称、敌对势力成员 enemy",
    r.ok && r.converged && has(r.derived.allied, "a", "b") && has(r.derived.allied, "b", "a")
    && has(r.derived.enemy, "a", "c") && has(r.derived.enemy, "b", "c")
    && json(w) === before && json(r.world.relations.allied) === json(r.derived.allied));
  t("informed 只来自显式信念，不广播",
    r.derived.informed.length === 0);
  const told = WR.tell(w, { fromId: "x", toId: "a", fact: { id: "fact1", text: "一" }, credibility: 0.9 });
  const r2 = WR.deriveRelations(told.world, WR.defaultRules());
  t("李逵类隔离：a 知道 fact1，同势力 b/敌方 c 不自动获得",
    has(r2.derived.informed, "a", "fact1") && !has(r2.derived.informed, "b", "fact1")
    && !has(r2.derived.informed, "c", "fact1") && told.world.actors.b.beliefs.fact1 === undefined);
  // relay + 信任阈值链
  const chain = WR.normalizeWorld({
    actors: {
      a: { id: "a", attrs: { relay: ["b"] }, beliefs: { f: { id: "f", text: "秘", confidence: 0.9 } } },
      b: { id: "b", attrs: { trust: { a: 0.7 }, relay: ["c"] }, beliefs: {} },
      c: { id: "c", attrs: { trust: { b: 0.8 } }, beliefs: {} }
    }
  });
  const rc = WR.deriveRelations(chain, WR.defaultRules());
  t("relay+信任达阈值才 informed 链式传播",
    has(rc.derived.informed, "b", "f") && has(rc.derived.informed, "c", "f"));
  const lowTrust = clone(chain); lowTrust.actors.b.attrs.trust.a = 0.4;
  const rl = WR.deriveRelations(lowTrust, WR.defaultRules());
  t("信任低于阈值时 relay 不传播（b/c 均未知）",
    !has(rl.derived.informed, "b", "f") && !has(rl.derived.informed, "c", "f"));
  const custom = WR.defaultRules().concat([{ id: "custom_relay_only", priority: 60,
    head: { rel: "informed", args: ["B", "F"] },
    body: [ { rel: "informed", args: ["A", "F"] }, { rel: "relay", args: ["A", "B"] } ] }]);
  const rcu = WR.deriveRelations(lowTrust, custom);
  t("不写代码新增规则可改变推导结果（绕过信任阈值）",
    has(rcu.derived.informed, "b", "f") && has(rcu.derived.informed, "c", "f"));
  // 环/重复/固定点
  const cyc = WR.normalizeWorld({
    actors: {
      a: { id: "a", attrs: { trust: { b: 0.8 }, relay: ["b"] }, beliefs: { f: { id: "f", text: "x", confidence: 0.9 } } },
      b: { id: "b", attrs: { trust: { a: 0.8 }, relay: ["a"] }, beliefs: {} }
    }
  });
  const cycRules = WR.defaultRules().concat([
    { id: "cyc_relay_rev", priority: 40, head: { rel: "relay", args: ["Y", "X"] }, body: [{ rel: "relay", args: ["X", "Y"] }] },
    { id: "cyc_dup_rule", priority: 50, head: { rel: "allied", args: ["X", "Y"] },
      body: [{ rel: "member", args: ["X", "F"] }, { rel: "member", args: ["Y", "F"] }, { rel: "neq", args: ["X", "Y"] }] }
  ]);
  const rcy = WR.deriveRelations(cyc, cycRules, { maxIterations: 20 });
  t("环/重复规则/固定点收敛且 derived 无重复",
    rcy.ok && rcy.converged && rcy.iterations <= 20
    && rcy.derived.informed.filter(p => p[0] === "a" && p[1] === "f").length === 1
    && rcy.derived.informed.filter(p => p[0] === "b" && p[1] === "f").length === 1);
  // 优先级/稳定顺序/冲突记录/validateRules 过滤坏规则
  const twoRules = [
    { id: "low", priority: 1, head: { rel: "allied", args: ["X", "Y"] },
      body: [{ rel: "member", args: ["X", "F"] }, { rel: "member", args: ["Y", "F"] }, { rel: "neq", args: ["X", "Y"] }] },
    { id: "high", priority: 9, head: { rel: "allied", args: ["X", "Y"] },
      body: [{ rel: "member", args: ["X", "F"] }, { rel: "member", args: ["Y", "F"] }, { rel: "neq", args: ["X", "Y"] }] }
  ];
  const vr = WR.validateRules(twoRules);
  t("validateRules 按 priority 降序且同优先级稳定、过滤坏规则并给错误码",
    vr.rules[0].id === "high" && vr.rules[1].id === "low" && vr.ok
    && WR.validateRules([{ id: "bad1", head: { rel: "x", args: [] }, body: [] }, { id: "bad2", priority: 1 },
      { id: "ok", kind: "action", priority: 2, when: { type: "move" }, require: {} }]).rules.length === 1
    && WR.validateRules([null, { id: "a", head: { rel: "x", args: [] }, body: [] }, { id: "a", head: { rel: "y", args: [] }, body: [] }]).errors.length >= 3);
  const rconf = WR.deriveRelations(w, twoRules);
  const cf = rconf.conflicts.some(c => c.type === "rule_conflict" && c.relation === "allied"
    && c.winner === "high" && c.loser === "low");
  t("规则冲突明确记录：高优先级覆盖低优先级", cf && has(rconf.derived.allied, "a", "b"));
  const rbad = WR.deriveRelations(w, [null, { id: "x" }, ...WR.defaultRules()]);
  t("bad rules 被过滤且推导仍可运行", rbad.ok && rbad.errors.length >= 2 && has(rbad.derived.allied, "a", "b"));
}

/* ---------- 3. 李逵 fixture 规模与关系 ---------- */
{
  const fx = FX.buildShuihuLiKui();
  const w = fx.world;
  const factionEdges = Object.keys(w.actors).filter(id => w.actors[id].factionId).length;
  let trustEdges = 0, relayEdges = 0;
  Object.keys(w.actors).forEach(id => {
    const a = w.actors[id];
    if (a.attrs.trust && typeof a.attrs.trust === "object") trustEdges += Object.keys(a.attrs.trust).length;
    if (Array.isArray(a.attrs.relay)) relayEdges += a.attrs.relay.length;
  });
  const dep = (id, depth, seen) => {
    seen = seen || {};
    if (seen[id]) return -1;
    seen[id] = 1;
    const ev = w.events[id];
    if (!ev || !ev.dependsOn.length) return 0;
    return 1 + Math.max.apply(null, ev.dependsOn.map(d => dep(d, depth + 1, seen)));
  };
  t("fixture 规模：5 NPC / 2 势力 / 3 地点 / 10 关系 / 20 规则 / 5 事件",
    Object.keys(w.actors).length === 5 && Object.keys(w.factions).length === 2
    && Object.keys(w.locations).length === 3
    && Object.keys(w.locations).every(id => Object.keys(w.locations[id].travelDays).length > 0)
    && factionEdges + trustEdges + relayEdges === 10
    && fx.rules.length === 20 && Object.keys(w.events).length === 5
    && ["e700","e707","e709","e711","e720"].every(id => !!w.events[id])
    && ["e707","e709","e711","e720"].every(id => w.events[id].status === "canon")
    && dep("e720") >= 3);
  const rel = WR.deriveRelations(w, fx.rules);
  const has = (list, a, b) => list.some(p => p[0] === a && p[1] === b);
  t("fixture 默认推导：梁山三人 allied、乡民 allied、无 enemy、无自动 informed",
    has(rel.derived.allied, "likui", "songjiang") && has(rel.derived.allied, "songjiang", "likui")
    && has(rel.derived.allied, "likui_mu", "hunter") && rel.derived.enemy.length === 0
    && rel.derived.informed.length === 0);
}

/* ---------- 4. 李逵因果：知道≠失效 ---------- */
{
  const fx = FX.buildShuihuLiKui();
  const w0 = fx.world, before0 = json(w0);
  const base = WR.tell(w0, { fromId: "hunter", toId: "likui",
    fact: { id: "tiger_yiling", text: "沂岭有虎" }, credibility: 0.2 });
  t("tell：只写 toId 的 beliefs、带 learnedDay、不改事件/不广播/不改原件",
    base.ok && base.day === 0 && base.world.actors.likui.beliefs.tiger_yiling.confidence === 0.2
    && base.world.actors.likui.beliefs.tiger_yiling.learnedDay === 0
    && base.world.events.e707.status === "canon" && base.world.actors.songjiang.beliefs.tiger_yiling === undefined
    && base.world.actors.daizong.beliefs.tiger_yiling === undefined && json(w0) === before0);
  t("tell 坏输入返回 ok:false 不抛", WR.tell(w0, { toId: "missing", fact: "x" }).ok === false
    && WR.tell(w0, null).ok === false);
  for (const cred of [0.2, 0.5]) {
    const known = freshKnown(cred);
    t("低/中可信(" + cred + ")告知+tick：e707 仅 at_risk，绝不 invalidated，下游不动",
      known.world.events.e707.status === "at_risk"
      && known.world.events.e709.status === "canon" && known.world.events.e711.status === "canon"
      && known.world.events.e720.status === "canon" && known.world.events.e707.status !== "invalidated");
  }
  const noKnow = FX.buildShuihuLiKui().world;
  const low = freshKnown(0.2).world, high = freshKnown(0.9).world;
  // 未告知/低可信/忙碌/无时间/能力资源不足的 propose 均拒绝且不改 state
  const pNoKnow = WR.proposeAction(noKnow, { id: "p0", type: "lodge_below", actorId: "likui", eventId: "e707", locationId: "lingxia" }, fx.rules);
  const pLow = WR.proposeAction(low, { id: "p1", type: "lodge_below", actorId: "likui", eventId: "e707", locationId: "lingxia", day: 1 }, fx.rules);
  t("没证据/confidence 低分别返回 violations，state 不变",
    !pNoKnow.ok && !pNoKnow.accepted && hasCode(pNoKnow, "no_evidence")
    && !pLow.ok && hasCode(pLow, "low_confidence") && json(low) === json(freshKnown(0.2).world));
  const baseAct = { id: "px", type: "lodge_below", actorId: "likui", eventId: "e707", locationId: "lingxia", day: 1 };
  const busyW = cloneWith(w => { w.actors.likui.attrs.busy = true; });
  const timeW = cloneWith(w => { w.actors.likui.attrs.timeOk = false; });
  const abW = cloneWith(w => { w.actors.likui.attrs.ability = 0; });
  const resW = cloneWith(w => { w.actors.likui.attrs.resource = 0; });
  t("没时间/busy、能力不足、资源不足各返回对应 violations",
    hasCode(WR.proposeAction(busyW, baseAct, fx.rules), "actor_busy")
    && hasCode(WR.proposeAction(timeW, baseAct, fx.rules), "time_not_ok")
    && hasCode(WR.proposeAction(abW, baseAct, fx.rules), "ability_insufficient")
    && hasCode(WR.proposeAction(resW, baseAct, fx.rules), "resource_insufficient"));
  const pWrongLoc = WR.proposeAction(high, Object.assign({}, baseAct, { locationId: "nowhere" }), fx.rules);
  const pFar = WR.proposeAction(high, Object.assign({}, baseAct, { locationId: "liangshan" }), fx.rules);
  const islandW = cloneWith(w => { w.locations.island = { id: "island", name: "孤岛", travelDays: {} }; });
  const pIsland = WR.proposeAction(islandW, Object.assign({}, baseAct, { locationId: "island" }), fx.rules);
  t("位置/距离校验：错地点/location_too_far/location_unreachable 被拒",
    hasCode(pWrongLoc, "location_missing") && hasCode(pFar, "location_too_far")
    && hasCode(pIsland, "location_unreachable"));
  const pPast = WR.proposeAction(high, Object.assign({}, baseAct, { day: 0 }), fx.rules);
  const pFuture = WR.proposeAction(high, Object.assign({}, baseAct, { day: 2 }), fx.rules);
  t("action.day：过去日拒绝、未来日 not_yet，tick 过夜后可用",
    hasCode(pPast, "day_in_past") && hasCode(pFuture, "not_yet")
    && WR.proposeAction(WR.tick(high, 1, { rules: fx.rules }).world, Object.assign({}, baseAct, { day: 2 }), fx.rules).accepted === true);
  const deadW = cloneWith(w => { w.actors.likui.alive = false; });
  const pDead = WR.proposeAction(deadW, baseAct, fx.rules);
  const pNotActor = WR.proposeAction(high, { id: "ps", type: "lodge_below", actorId: "songjiang", eventId: "e707", locationId: "lingxia", day: 1 }, fx.rules);
  const pSong = WR.proposeAction(high, { id: "ps2", type: "lodge_below", actorId: "songjiang", eventId: "e707", locationId: "lingxia", day: 1, requires: { factId: "tiger_yiling", minConfidence: 0.6 } }, fx.rules);
  t("actor 校验：死亡/非事件角色/宋江不自动知道虎均拒绝",
    hasCode(pDead, "actor_dead") && hasCode(pNotActor, "actor_not_in_event")
    && hasCode(pSong, "no_evidence") && high.actors.songjiang.beliefs.tiger_yiling === undefined);
}

/* ---------- 5. accepted action：invalidated + 限跳 + 幂等 log ---------- */
{
  const { fx, world, rules } = freshKnown(0.9);
  t("前置：可信告知后 e707 at_risk", world.events.e707.status === "at_risk");
  const prop = WR.proposeAction(world, { id: "lodge-1", type: "lodge_below", actorId: "likui",
    eventId: "e707", locationId: "lingxia", day: 1 }, rules);
  t("可信证据+当夜有时间+能力资源满足 → propose accepted 且不改 state",
    prop.ok && prop.accepted && prop.action.id === "lodge-1"
    && json(world) === json(freshKnown(0.9).world));
  const before = json(world);
  const applied = WR.applyAction(world, prop.action, rules);
  const invalidatedIds = Object.keys(applied.world.events).filter(id => applied.world.events[id].status === "invalidated");
  t("apply：e707/e709 invalidated、e711 at_risk、e720 不再 invalidated，总数 ≤8",
    applied.ok && applied.accepted && applied.applied && json(world) === before
    && applied.world.events.e707.status === "invalidated"
    && applied.world.events.e709.status === "invalidated"
    && applied.world.events.e711.status === "at_risk"
    && applied.world.events.e720.status === "canon"
    && invalidatedIds.length <= 8 && invalidatedIds.length === 2);
  t("apply 效果：actor 计划/位置/resource 状态与事件日志可复核",
    applied.world.actors.likui.plan.indexOf("岭下借宿") >= 0
    && applied.world.actors.likui.locationId === "lingxia"
    && applied.logEntry.day === 1 && applied.logEntry.actionId === "lodge-1"
    && applied.logEntry.type === "action" && applied.logEntry.changes.some(c => c.kind === "event_status" && c.eventId === "e709" && c.depth === 1)
    && applied.logEntry.changes.some(c => c.eventId === "e711" && c.to === "at_risk" && c.depth === 2));
  const dup = WR.applyAction(applied.world, prop.action, rules);
  t("重复 apply 幂等：不重复 log、不改状态",
    dup.ok && dup.applied === false && dup.duplicate === true
    && json(dup.world) === json(applied.world)
    && dup.world.log.length === applied.world.log.length);
  const rej = WR.applyAction(FX.buildShuihuLiKui().world,
    { id: "bad-act", type: "lodge_below", actorId: "likui", eventId: "e707", locationId: "lingxia" }, rules);
  t("未通过校验的 action apply 被拒且不写 log", !rej.ok && !rej.applied && rej.world.log.length === 0
    && rej.world.events.e707.status === "canon");
  const capped = WR.applyAction(freshKnown(0.9).world, prop.action, rules, { maxInvalidated: 1 });
  const capCount = Object.keys(capped.world.events).filter(id => capped.world.events[id].status === "invalidated").length;
  t("maxInvalidated=1 时一次失效不超过上限（超出降 at_risk）",
    capped.applied && capCount <= 1 && capped.world.events.e707.status === "invalidated"
    && capped.world.events.e709.status === "at_risk");
  const depth1 = WR.applyAction(freshKnown(0.9).world, prop.action, rules, { maxDepth: 1 });
  t("maxDepth=1 时只深入 1 跳：e909 类下游降 at_risk、更远不动",
    depth1.applied && depth1.world.events.e707.status === "invalidated"
    && depth1.world.events.e709.status === "at_risk" && depth1.world.events.e711.status === "canon");
  const avoid = WR.proposeAction(freshKnown(0.9).world, { id: "avoid-1", type: "avoid_event",
    actorId: "likui", eventId: "e707", locationId: "lingxia", day: 1 }, rules);
  const avoidRes = WR.applyAction(freshKnown(0.9).world, avoid.action, rules);
  t("avoid_event 同样通过规则校验并走 accepted effect",
    avoid.accepted && avoidRes.applied && avoidRes.world.events.e707.status === "invalidated");
  const tellAct = WR.proposeAction(freshKnown(0.9).world, { id: "tell-1", type: "tell",
    actorId: "likui", targetId: "songjiang", day: 1 }, rules);
  t("无事件效应的 accepted action 不误伤事件", tellAct.accepted
    && WR.applyAction(freshKnown(0.9).world, tellAct.action, rules).world.events.e707.status === "at_risk");
}

/* ---------- 6. tick / 时间 / 知识只到 at_risk / 规则冲突 ---------- */
{
  const w = WR.normalizeWorld({
    day: 0, locations: { l1: { id: "l1", name: "地", travelDays: {} } },
    actors: { a: { id: "a", locationId: "l1", attrs: { busy: true, busyUntilDay: 2, ability: 1, resource: 1 },
      beliefs: { f: { id: "f", text: "闻", confidence: 0.8 } }, plan: [{ label: "借宿", day: 2 }] } },
    events: { e1: { id: "e1", title: "事", status: "canon" } }
  });
  const t1 = WR.tick(w, 1);
  const t2 = WR.tick(t1.world, 1);
  t("tick 推进 day、busyUntilDay 过夜清除、计划到日 ready、返回 changes、不改原件",
    t1.day === 1 && t1.world.actors.a.attrs.busy === true && t2.day === 2
    && t2.world.actors.a.attrs.busy === false && t2.world.actors.a.plan[0].ready === true
    && t2.changes.some(c => c.kind === "busy_cleared") && t2.changes.some(c => c.kind === "plan_ready")
    && w.day === 0 && w.actors.a.attrs.busy === true);
  const evilRules = [{ id: "evil", kind: "effect", priority: 99, trigger: "knowledge",
    actorId: "a", factId: "f", eventId: "e1", minConfidence: 0, effect: { eventStatus: "invalidated" } }];
  const evilTick = WR.tick(w, 0, { rules: evilRules });
  t("普通 knowledge 只能把 canon→at_risk，即使规则写 invalidated 也不放行",
    evilTick.world.events.e1.status === "at_risk");
  const noEv = WR.normalizeWorld({ actors: { a: { id: "a" } }, events: { e1: { id: "e1" } } });
  t("tick 坏 days 不抛且不倒退", WR.tick(noEv, -5).day === 0 && WR.tick(noEv, "x").day === 0);
  // 规则优先级/冲突合并：高优先级 require 覆盖低优先级，冲突明确记录
  const fx = FX.buildShuihuLiKui();
  const known = freshKnown(0.9);
  const rules2 = fx.rules.concat([
    { id: "act_lodge_weak", kind: "action", priority: 10, when: { type: "lodge_below" }, require: { minConfidence: 0.1 } },
    { id: "act_lodge_strict", kind: "action", priority: 90, when: { type: "lodge_below" }, require: { minConfidence: 0.99 } }
  ]);
  const merged = WR.proposeAction(known.world, { id: "pc", type: "lodge_below", actorId: "likui",
    eventId: "e707", locationId: "lingxia", day: 1 }, rules2);
  t("规则冲突：高优先级 require 生效并记录 loser/winner",
    !merged.ok && hasCode(merged, "low_confidence")
    && merged.ruleConflicts.some(c => c.type === "requirement_conflict" && c.key === "minConfidence" && c.winner === "act_lodge_strict" && c.loser === "act_lodge_weak"));
  const addAbilityRule = fx.rules.concat([{ id: "custom_ability_9", kind: "action", priority: 95,
    when: { type: "lodge_below" }, require: { ability: 9 } }]);
  const baseOk = WR.proposeAction(known.world, { id: "pa", type: "lodge_below", actorId: "likui",
    eventId: "e707", locationId: "lingxia", day: 1 }, fx.rules);
  const denied = WR.proposeAction(known.world, { id: "pa", type: "lodge_below", actorId: "likui",
    eventId: "e707", locationId: "lingxia", day: 1 }, addAbilityRule);
  t("不写代码新增行动规则改变结果（能力阈值提高后 accepted→ability_insufficient）",
    baseOk.accepted && !denied.accepted && hasCode(denied, "ability_insufficient"));
  const forbidRules = fx.rules.concat([{ id: "forbid_lodge", kind: "action", priority: 100,
    when: { type: "lodge_below", forbid: true }, require: {} }]);
  t("规则可 forbid 行动", hasCode(WR.proposeAction(known.world,
    { id: "pf", type: "lodge_below", actorId: "likui", eventId: "e707", locationId: "lingxia", day: 1 }, forbidRules), "forbidden_by_rule"));
}

/* ---------- 7. index 加载与 214 脚本数门禁 ---------- */
{
  const scripts = [...index.matchAll(/<script\s+src="([^"]+)"/g)].map(m => m[1]);
  t("index 加载 rp/worldrules.js，位于 rp/worldtick.js 之后且全部本地",
    scripts.includes("rp/worldrules.js")
    && scripts.indexOf("rp/worldrules.js") === scripts.indexOf("rp/worldtick.js") + 1
    && scripts.every(s => !/^(?:https?:)?\/\//i.test(s)));
/* 2026-12-31 新增 +rp/smallphone.js +js/app_smallphone.js（小手机语音/转账/心声彩蛋纯模块 + 独立 overlay 原型）后，脚本数门禁按真实值同步为 220。 */
  t("index 静态脚本数门禁 214", scripts.length === 236, "当前 " + scripts.length);
  const p1 = fs.readFileSync(path.join(ROOT, "tests", "test_p1_media.js"), "utf8");
  const pf6 = fs.readFileSync(path.join(ROOT, "tests", "test_pf6_lazy_groups.js"), "utf8");
  t("脚本数门禁同步 236 并注明 +rp/worldrules.js",
    p1.includes("<= 236") && p1.includes("+rp/worldrules.js")
    && pf6.includes("<= 236") && pf6.includes("+rp/worldrules.js"));
}

console.log("worldrules_proto: " + pass + " pass, " + fail + " fail");
if (fail) process.exit(1);
