/* 原著线 P2 · 分支事件重排 + 多结局结算纯模块回归（RP_PLOTENDING）
 * 覆盖：重排上限/拓扑顺序/不复活/at_risk 排除/缺字段/坏输入/不可变/确定性；
 * 分支候选 vs 原著态候选、去重与摘要限长；结算读写/覆盖/清空/坏数据/无 localStorage；
 * endingPrompt 限长与清洗；UMD 全局挂载与纯模块边界。 */
"use strict";
const fs = require("fs");
const path = require("path");
const vm = require("vm");

const ROOT = path.join(__dirname, "..");
const MODULE_PATH = path.join(ROOT, "www", "rp", "plotending.js");
const PE = require(MODULE_PATH);
const src = fs.readFileSync(MODULE_PATH, "utf8");

let pass = 0, fail = 0;
function t(name, ok, extra){
  if(ok) pass++;
  else { fail++; console.log("FAIL:", name, extra !== undefined ? " :: " + extra : ""); }
}
const json = v => JSON.stringify(v);

/* ---------- 模块形态 / 边界 ---------- */
{
  t("导出 API 与 VERSION/STORE_PREFIX",
    typeof PE.VERSION === "number"
    && PE.STORE_PREFIX === "nd_rp_plotending_v1::"
    && ["rearrangeEvents", "endingCandidates", "settleEnding", "loadSettledEnding", "endingPrompt"]
      .every(k => typeof PE[k] === "function"));

  t("源码无 DOM/网络/定时器/LLM/额外依赖，不写死 fixture 人名地名",
    !/\b(?:document|window|sessionStorage|XMLHttpRequest|fetch|setTimeout|setInterval|require)\b/.test(src)
    && !/https?:\/\//.test(src)
    && !/(?:林砚|青峰镇|李逵|宋江|沂岭)/.test(src));

  const ctx = { console };
  ctx.globalThis = ctx;
  vm.createContext(ctx);
  let vmOk = true;
  try { vm.runInContext(src, ctx); } catch(e){ vmOk = false; }
  t("VM 经典脚本加载挂到 globalThis.RP_PLOTENDING，且无 localStorage 不抛",
    vmOk && ctx.RP_PLOTENDING && typeof ctx.RP_PLOTENDING.rearrangeEvents === "function"
    && typeof ctx.RP_PLOTENDING.setup === "undefined"
    && (() => {
      try {
        const r = ctx.RP_PLOTENDING.settleEnding("run-x", { id: "x", title: "测试结局", summary: "摘要", basis: "依据" });
        return r && r.ok === false && ctx.RP_PLOTENDING.loadSettledEnding("run-x") === null;
      } catch(e){ return false; }
    })());
}

/* ---------- fixture（仅测试内出现具体名称） ---------- */
function fixture(){
  const run = { id: "pr-1", mode: "rewrite" };
  const state = {
    v: 1, id: "pr-1", stageId: "stage-01", mode: "rewrite",
    branch: {
      active: true, mode: "rewrite", state: "branch", divergedAt: "t0",
      brokenAnchors: [
        { kind: "event_prevented", refId: "ev-2", label: "林砚改道借宿", eventIds: ["ev-2"], nodeId: "ev-2", at: "t0" }
      ],
      invalidatedEventIds: ["ev-1", "ev-2"], replacements: []
    },
    worldTick: {
      v: 1, clock: { day: 3, label: "" }, log: [],
      actors: {
        "a-keep": { id: "a-keep", name: "林砚", alive: true, goals: [], plan: [{ id: "p-go", label: "绕行青峰镇" }], knowledge: {} },
        "a-dead": { id: "a-dead", name: "旧友", alive: false, goals: [], plan: [], knowledge: {} },
        "a-other": { id: "a-other", name: "镇民", alive: true, goals: [], plan: ["守望"], knowledge: {} }
      },
      events: {
        /* 故意把下游放前面，验证拓扑排序 */
        "ev-2": { id: "ev-2", title: "夜过山岭", status: "invalidated", dependsOn: ["ev-1"], actorIds: ["a-keep", "a-dead"] },
        "ev-1": { id: "ev-1", title: "岭下借宿", status: "invalidated", dependsOn: [], actorIds: ["a-keep"], reason: "旅人劝其借宿" },
        "ev-3": { id: "ev-3", title: "山岭余波", status: "at_risk", dependsOn: ["ev-2"], actorIds: ["a-keep"] },
        "ev-4": { id: "ev-4", title: "旧路重排", status: "replaced", dependsOn: ["ev-2", "ev-3"], actorIds: ["a-other"] },
        "ev-5": { id: "ev-5", title: "仍按原著", status: "canon", dependsOn: ["ev-1"], actorIds: ["a-other"] }
      }
    }
  };
  return { run, state };
}

/* ---------- 1. rearrangeEvents ---------- */
{
  const { run, state } = fixture();
  const runBefore = json(run), stateBefore = json(state);
  const plans = PE.rearrangeEvents(run, state, null, null, { maxEvents: 8 });

  t("分支重排默认计划：只含 invalidated/replaced，不含 at_risk/canon",
    plans.length === 3
    && plans.map(p => p.eventId).join(",") === "ev-1,ev-2,ev-4"
    && plans.every(p => p.status === "invalidated" || p.status === "replaced")
    && !plans.some(p => p.eventId === "ev-3" || p.eventId === "ev-5")
    && plans.find(p => p.eventId === "ev-3" && p.status === "at_risk") === undefined,
    json(plans.map(p => [p.eventId, p.status])));
  t("按依赖顺序输出（ev-1 先于 ev-2，ev-2 先于依赖它的 ev-4）",
    plans[0].eventId === "ev-1" && plans[1].eventId === "ev-2" && plans[2].eventId === "ev-4");
  t("每条计划字段完整且类型正确",
    plans.every(p => typeof p.eventId === "string" && p.original && typeof p.original.title === "string"
      && Array.isArray(p.original.actorIds) && Array.isArray(p.original.dependsOn)
      && p.replacement && typeof p.replacement.title === "string" && p.replacement.title.length > 0
      && Array.isArray(p.replacement.actorIds) && typeof p.replacement.reason === "string"
      && p.replacement.reason.length > 0 && Array.isArray(p.replacement.dependsOn)));
  const p1 = plans[0], p2 = plans[1], p4 = plans[2];
  t("original 保留原事件标题/角色/依赖，replacement 不照搬成原著事件（标题改写）",
    p1.original.title === "岭下借宿" && p1.original.actorIds.join(",") === "a-keep"
    && p1.replacement.title !== p1.original.title && p2.replacement.title !== p2.original.title
    && p1.replacement.reason.indexOf("旅人劝其借宿") >= 0);
  t("不得复活已失效事件：replacement.dependsOn 排除已失效依赖，不自引用",
    p1.replacement.dependsOn.length === 0
    && p2.replacement.dependsOn.length === 0
    && p4.replacement.dependsOn.indexOf("ev-2") < 0
    && p4.replacement.dependsOn.indexOf("ev-3") >= 0
    && plans.every(p => p.replacement.dependsOn.indexOf(p.eventId) < 0
      && p.replacement.dependsOn.indexOf("ev-1") < 0 && p.replacement.dependsOn.indexOf("ev-2") < 0),
    json(plans.map(p => [p.eventId, p.replacement.dependsOn])));
  t("已死亡/失踪角色不进入 replacement.actorIds（原事件角色仍保留在 original）",
    p2.original.actorIds.indexOf("a-dead") >= 0
    && p2.replacement.actorIds.indexOf("a-dead") < 0
    && p2.replacement.actorIds.indexOf("a-keep") >= 0,
    json(p2));

  t("输入不可变且同输入同输出（幂等/确定性）",
    json(run) === runBefore && json(state) === stateBefore
    && json(PE.rearrangeEvents(run, state, null, null, { maxEvents: 8 })) === json(plans));

  const max1 = PE.rearrangeEvents(run, state, null, null, { maxEvents: 1 });
  const max2 = PE.rearrangeEvents(run, state, null, null, { maxEvents: 2 });
  t("maxEvents 生效：1/2 条且保持依赖顺序",
    max1.length === 1 && max1[0].eventId === "ev-1"
    && max2.length === 2 && max2.map(p => p.eventId).join(",") === "ev-1,ev-2");

  /* 显式传 branch/worldTick，不依赖 run/state 内嵌 */
  const b = state.branch, wt = state.worldTick;
  t("支持显式 branch/worldTick 参数并保持等价",
    json(PE.rearrangeEvents(null, null, b, wt, { maxEvents: 8 })) === json(plans));

  /* 上限与 500 条 invalidated */
  const manyEvents = {}, manyInv = [];
  for(let i = 0; i < 60; i++){
    const id = "z" + String(i).padStart(2, "0");
    manyEvents[id] = { id, title: "事件" + i, status: "invalidated",
      dependsOn: i ? [("z" + String(i - 1).padStart(2, "0"))] : [], actorIds: ["a-keep"] };
    manyInv.push(id);
  }
  manyInv.push("z00", "z00", "", null, "__proto__", "constructor");
  const big = {
    branch: { active: true, state: "branch", brokenAnchors: [], invalidatedEventIds: manyInv },
    worldTick: { clock: { day: 1 }, actors: {}, events: manyEvents }
  };
  const bigBefore = json(big);
  const defBig = PE.rearrangeEvents(null, big, null, null);
  t("默认最多 8 条且按依赖顺序、去重、排除危险 id",
    defBig.length === 8 && defBig[0].eventId === "z00" && defBig[7].eventId === "z07"
    && new Set(defBig.map(p => p.eventId)).size === 8
    && !defBig.some(p => p.eventId === "__proto__" || p.eventId === "constructor")
    && ({}).polluted === undefined);
  const hardBig = PE.rearrangeEvents(null, big, null, null, { maxEvents: 999 });
  t("maxEvents 极大值被硬上限约束，不输出全部 60 条",
    hardBig.length > 8 && hardBig.length <= 30 && json(big) === bigBefore,
    hardBig.length);
  const zeroMax = PE.rearrangeEvents(null, big, null, null, { maxEvents: 0 });
  t("maxEvents=0 返回空数组且不抛", Array.isArray(zeroMax) && zeroMax.length === 0);

  /* 缺字段 / 旧数据 / 环 / 未知依赖 / 缺失事件定义 */
  const oldState = {
    branch: { active: true, eventsInvalidated: ["old-1", "old-2", "missing-ev"], brokenAnchors: [] },
    worldTick: {
      clock: { day: 1 }, actors: {},
      events: [
        { id: "old-1", title: "旧事件甲", status: "invalidated", dependsOn: ["unknown-dep"] },
        { id: "old-2", status: "invalidated", dependsOn: ["old-1", "old-2"] }
      ]
    }
  };
  const oldPlans = PE.rearrangeEvents(null, oldState, null, null, { maxEvents: 8 });
  const oldIds = oldPlans.map(p => p.eventId);
  const oldById = {};
  oldPlans.forEach(p => { oldById[p.eventId] = p; });
  t("旧数据缺字段/别名 eventsInvalidated/事件仅 id/缺事件定义均安全降级",
    oldPlans.length === 3
    && oldIds.indexOf("old-1") >= 0 && oldIds.indexOf("old-2") >= 0
    && oldIds.indexOf("missing-ev") >= 0
    && oldIds.indexOf("old-1") < oldIds.indexOf("old-2")
    && oldById["old-1"].original.title === "旧事件甲"
    && oldById["old-2"].original.title === "old-2"
    && oldById["missing-ev"].original.title === "missing-ev"
    && oldById["missing-ev"].original.actorIds.length === 0
    && oldById["missing-ev"].original.dependsOn.length === 0
    && oldById["missing-ev"].replacement.actorIds.length === 0
    && oldById["missing-ev"].replacement.dependsOn.length === 0,
    json(oldIds));

  const cycleState = {
    branch: { active: true, invalidatedEventIds: ["c2", "c1", "c1"] },
    worldTick: { events: {
      c1: { id: "c1", title: "环甲", status: "invalidated", dependsOn: ["c2"] },
      c2: { id: "c2", title: "环乙", status: "invalidated", dependsOn: ["c1"] }
    } }
  };
  let cycleOk = true, cyclePlans = null;
  try { cyclePlans = PE.rearrangeEvents(null, cycleState, null, null); } catch(e){ cycleOk = false; }
  t("依赖环不奔溃/不重复，仍输出稳定上限内计划",
    cycleOk && cyclePlans.length === 2
    && cyclePlans.map(p => p.eventId).join(",") === "c1,c2"
    && json(PE.rearrangeEvents(null, cycleState, null, null)) === json(cyclePlans));

  /* 原著态 / 无分支 / 坏输入 */
  const canonState = fixture().state;
  canonState.branch = { active: false, mode: "canon", state: "canon", brokenAnchors: [], invalidatedEventIds: [] };
  canonState.worldTick.events = {
    "ev-1": { id: "ev-1", title: "原著照常", status: "canon", dependsOn: [], actorIds: ["a-keep"] },
    "ev-2": { id: "ev-2", title: "原著动摇", status: "at_risk", dependsOn: ["ev-1"], actorIds: ["a-keep"] }
  };
  t("原著/无分支态且无世界失效事件返回 []，at_risk 不当作已失效",
    PE.rearrangeEvents(null, canonState, null, null).length === 0);

  const bads = [null, undefined, 0, "x", [], { branch: "bad" }, { branch: null },
    { branch: { get brokenAnchors(){ throw new Error("boom"); } } },
    { branch: { active: true, invalidatedEventIds: [null, {}, [], "__proto__"] } }];
  let badOk = true;
  try {
    bads.forEach(s => {
      PE.rearrangeEvents(s, s, s, s, s);
      PE.rearrangeEvents(null, null, null, null, "bad-opts");
      PE.rearrangeEvents(null, { branch: { active: true } }, null, { events: "bad" }, { maxEvents: "bad" });
    });
  } catch(e){ badOk = false; }
  t("坏输入/异常 getter/异形 opts 不抛异常", badOk);
}

/* ---------- 2. endingCandidates ---------- */
{
  const { run, state } = fixture();
  const runBefore = json(run), stateBefore = json(state);
  const cands = PE.endingCandidates(run, state, null, null, null);
  t("分支态返回 3 个（2–3）结构化非原著候选",
    Array.isArray(cands) && cands.length >= 2 && cands.length <= 3 && cands.length === 3
    && cands.every(c => c && typeof c.id === "string" && c.id.length > 0
      && typeof c.title === "string" && c.title.length > 0
      && typeof c.tone === "string" && c.tone.length > 0
      && typeof c.summary === "string" && c.summary.length > 0
      && typeof c.basis === "string" && c.basis.length > 0
      && c.canonical === false),
    json(cands));
  t("候选 id/title/summary 去重，摘要与依据限长",
    new Set(cands.map(c => c.id)).size === cands.length
    && new Set(cands.map(c => c.title)).size === cands.length
    && new Set(cands.map(c => c.summary)).size === cands.length
    && cands.every(c => c.summary.length <= 160 && c.basis.length <= 200 && c.title.length <= 60));
  t("候选摘要/依据反映当前世界状态（含事件/在世人物，不提已故角色）",
    cands.some(c => c.summary.indexOf("林砚") >= 0 || c.basis.indexOf("a-keep") >= 0)
    && cands.some(c => c.summary.indexOf("夜过山岭") >= 0 || c.basis.indexOf("ev-1") >= 0)
    && !cands.some(c => c.summary.indexOf("旧友") >= 0),
    json(cands.map(c => c.summary)));
  t("候选确定稳定且输入不可变",
    json(run) === runBefore && json(state) === stateBefore
    && json(PE.endingCandidates(run, state, null, null, null)) === json(cands));

  const candsWithDiv = PE.endingCandidates(run, state, null, null, {
    summary: { text: "已偏离原著 2 件" }, invalidatedEvents: [{ id: "ev-1", title: "岭下借宿" }],
    atRiskEvents: [{ id: "ev-3", title: "山岭余波" }]
  });
  t("传入 divergence 报告可消费且不破坏确定性/上限",
    candsWithDiv.length === 3
    && candsWithDiv.every(c => c.canonical === false && c.summary.length <= 160)
    && candsWithDiv.some(c => c.basis.indexOf("已偏离原著") >= 0)
    && json(PE.endingCandidates(run, state, null, null, {
      summary: { text: "已偏离原著 2 件" }, invalidatedEvents: [{ id: "ev-1", title: "岭下借宿" }],
      atRiskEvents: [{ id: "ev-3", title: "山岭余波" }]
    })) === json(candsWithDiv));

  /* 原著态 / 无分支 -> [] */
  const canon = fixture();
  canon.state.branch = { active: false, mode: "canon", state: "canon", brokenAnchors: [], invalidatedEventIds: [] };
  canon.state.worldTick.events = {
    "ev-1": { id: "ev-1", title: "原著事件", status: "canon", dependsOn: [], actorIds: ["a-keep"] },
    "ev-2": { id: "ev-2", title: "原著动摇", status: "at_risk", dependsOn: ["ev-1"], actorIds: ["a-keep"] }
  };
  const canonCands = PE.endingCandidates(canon.run, canon.state, null, null, null);
  t("原著态/无分支返回 []（不把原著或分支命运冒充结局）",
    Array.isArray(canonCands) && canonCands.length === 0);
  const rewriteNoBranch = fixture();
  rewriteNoBranch.state.branch = { active: false, mode: "rewrite", brokenAnchors: [], invalidatedEventIds: [] };
  t("改命档未断锚/无分支返回 []",
    PE.endingCandidates(rewriteNoBranch.run, rewriteNoBranch.state, null, null, null).length === 0);
  t("null/空/原著档缺省输入不抛且返回 []",
    PE.endingCandidates(null, null, null, null, null).length === 0
    && PE.endingCandidates({}, {}, { active: false, mode: "canon" }, {}, {}).length === 0);

  /* 分支锚点存在但无事件/缺字段 -> 仍给安全候选 */
  const sparse = PE.endingCandidates(null, null, {
    active: true, state: "branch",
    brokenAnchors: [{ kind: "actor_dead", refId: "a1", label: "某人离场", eventIds: [] }]
  }, null, null);
  t("分支态缺事件/世界字段仍返回 2–3 条安全候选",
    sparse.length === 3 && sparse.every(c => c.canonical === false
      && c.summary.length > 0 && c.basis.length > 0));

  const onlyInv = PE.endingCandidates(null, null,
    { state: "branch", invalidatedEventIds: ["e-a", "e-b", "e-a"] },
    { events: { "e-a": { id: "e-a", title: "甲事件", status: "invalidated" },
      "e-b": { id: "e-b", title: "乙事件", status: "invalidated" } } }, null);
  t("旧 branch 仅 state/失效清单也能产出确定性候选",
    onlyInv.length === 3 && onlyInv.every(c => c.canonical === false));

  /* opts.maxCandidates（2–3 约束） */
  t("maxCandidates=2 返回 2 条，超大值封顶 3 条，过小值保持至少 2 条",
    PE.endingCandidates(run, state, null, null, null, { maxCandidates: 2 }).length === 2
    && PE.endingCandidates(run, state, null, null, null, { maxCandidates: 99 }).length === 3
    && PE.endingCandidates(run, state, null, null, null, { maxCandidates: 1 }).length === 2);

  /* 超长输入/脚本清洗/原型污染 */
  const xssState = fixture().state;
  xssState.branch.brokenAnchors[0].label = "<img src=x onerror=alert(1)>" + "长".repeat(300);
  xssState.worldTick.actors["a-keep"].name = "<script>alert(1)</script>" + "名".repeat(300);
  xssState.worldTick.actors["a-keep"].plan = ["<b>计</b>" + "划".repeat(200)];
  xssState.worldTick.events["ev-1"].title = "<script>alert(1)</script>" + "标".repeat(300);
  const longDiv = "偏离<script>x</script>" + "长".repeat(500);
  const xssBefore = json(xssState);
  const xssCands = PE.endingCandidates(null, xssState, null, null, longDiv);
  t("超长/恶意文本候选已清洗、限长且无 HTML/脚本标签",
    xssCands.length === 3 && !/[<>]/.test(json(xssCands))
    && !/script|onerror/i.test(json(xssCands))
    && xssCands.every(c => c.summary.length <= 160 && c.basis.length <= 200
      && c.title.length <= 60 && c.tone.length <= 24)
    && json(xssState) === xssBefore,
    json(xssCands));

  const protoState = JSON.parse('{"branch":{"active":true,"invalidatedEventIds":["__proto__","constructor","e1"],"brokenAnchors":[{"kind":"event_prevented","refId":"e1"}]},"worldTick":{"actors":{"__proto__":{"id":"__proto__","name":"x"},"a":{"id":"a","name":"甲","alive":true}},"events":{"e1":{"id":"e1","title":"事件","status":"invalidated"}}}}');
  const protoCands = PE.endingCandidates(null, protoState, null, null, null);
  t("原型污染安全：Object.prototype 未污染，候选可用",
    ({}).polluted === undefined && Object.prototype.polluted === undefined
    && protoCands.length === 3 && protoCands.every(c => c.canonical === false));

  let badOk = true;
  try {
    [null, undefined, 0, "x", [], { get branch(){ throw new Error("boom"); } }]
      .forEach(v => { PE.endingCandidates(v, v, v, v, v, v); });
  } catch(e){ badOk = false; }
  t("候选函数坏输入/异常 getter 不抛异常", badOk);
}

/* ---------- 3. settleEnding / loadSettledEnding / endingPrompt ---------- */
function makeStore(){
  const m = Object.create(null), log = [];
  return {
    m, log,
    getItem(k){ log.push(["get", k]); return Object.prototype.hasOwnProperty.call(m, k) ? m[k] : null; },
    setItem(k, v){ log.push(["set", k]); m[k] = String(v); },
    removeItem(k){ log.push(["remove", k]); delete m[k]; },
    key(i){ const ks = Object.keys(m); return i < ks.length ? ks[i] : null; },
    get length(){ return Object.keys(m).length; }
  };
}
const lsDesc = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
function restoreLS(){
  try {
    if(lsDesc) Object.defineProperty(globalThis, "localStorage", lsDesc);
    else delete globalThis.localStorage;
  } catch(e){}
}
function withLS(store, fn){
  globalThis.localStorage = store;
  try { return fn(); } finally { restoreLS(); }
}

{
  const store = makeStore();
  const ending1 = {
    id: "branch-aftermath", title: "余波收束", tone: "bittersweet",
    summary: "原作因果已断，众人承受余波。", basis: "失效 2 件；断点 1 处", canonical: false
  };
  const ending2 = {
    id: "branch-rebuild", title: "另起新局", tone: "hopeful",
    summary: "改写之后另起新局。", basis: "重排 2 件", canonical: false
  };
  const settled = withLS(store, () => PE.settleEnding("run-1", ending1, {
    settledAt: "2026-01-02T03:04:05.000Z"
  }));
  const key = "nd_rp_plotending_v1::run-1";
  t("settleEnding 保存确定性记录到指定 runId 键，含 id/title/summary/basis/settledAt",
    settled.ok === true && settled.record
    && settled.record.id === "branch-aftermath" && settled.record.title === "余波收束"
    && settled.record.summary === ending1.summary && settled.record.basis === ending1.basis
    && settled.record.settledAt === "2026-01-02T03:04:05.000Z"
    && store.m[key] && json(JSON.parse(store.m[key])) === json(settled.record)
    && Object.keys(JSON.parse(store.m[key])).sort().join(",") === "basis,id,settledAt,summary,title",
    json(settled));
  t("只写目标 localStorage 键，不写其它键/聊天历史（单测无聊天写入口）",
    Object.keys(store.m).length === 1 && store.log.every(x => x[1] === key)
    && !/saveHist|getHist|setHist|chatHist/.test(src));

  const loaded = withLS(store, () => PE.loadSettledEnding("run-1"));
  t("loadSettledEnding 读回同形记录", json(loaded) === json(settled.record));
  t("不同 runId 键隔离，未结算返回 null",
    withLS(store, () => PE.loadSettledEnding("run-2")) === null
    && withLS(store, () => PE.loadSettledEnding("run-3", { storage: store })) === null);

  /* 覆盖 */
  const overwritten = withLS(store, () => PE.settleEnding("run-1", ending2, {
    settledAt: "2026-01-03T00:00:00.000Z"
  }));
  const loaded2 = withLS(store, () => PE.loadSettledEnding("run-1"));
  t("重复结算覆盖旧记录且键数不变",
    overwritten.ok === true && loaded2.id === "branch-rebuild" && loaded2.title === "另起新局"
    && loaded2.settledAt === "2026-01-03T00:00:00.000Z"
    && Object.keys(store.m).length === 1);

  /* 清空（null / clear / remove / clearSettledEnding） */
  const cleared = withLS(store, () => PE.settleEnding("run-1", null));
  t("settleEnding(runId, null) 清空且不抛",
    cleared.ok === true && cleared.cleared === true && cleared.record === null
    && !Object.prototype.hasOwnProperty.call(store.m, key)
    && withLS(store, () => PE.loadSettledEnding("run-1")) === null);
  withLS(store, () => PE.settleEnding("run-1", ending1));
  const clearedOpt = withLS(store, () => PE.settleEnding("run-1", ending2, { clear: true }));
  t("opts.clear 清空优先于 ending 内容",
    clearedOpt.ok === true && clearedOpt.cleared === true && store.length === 0);
  withLS(store, () => PE.settleEnding("run-1", ending1));
  const clearedFn = withLS(store, () => PE.clearSettledEnding("run-1"));
  t("clearSettledEnding 清空",
    clearedFn.ok === true && clearedFn.cleared === true && store.length === 0);

  /* 非法输入拒绝且不抛、不破坏已有记录 */
  withLS(store, () => PE.settleEnding("run-1", ending1));
  const beforeBad = json(store.m);
  const badRunIds = ["", "   ", null, undefined, {}, "   ", "__proto__", "constructor", "prototype"];
  const badEndings = ["x", 42, [], {}, { title: "   " }, { title: "<script></script>" }, { id: "only-id" }];
  let badOk = true, badReject = true;
  try {
    badRunIds.forEach(r => {
      const res = PE.settleEnding(r, ending2);
      if(!res || res.ok !== false) badReject = false;
    });
    badEndings.forEach(e => {
      const res = PE.settleEnding("run-1", e);
      if(!res || res.ok !== false) badReject = false;
    });
  } catch(e){ badOk = false; }
  t("非法 runId/ending 拒绝且不抛、不覆盖已存记录",
    badOk && badReject && json(store.m) === beforeBad,
    json({ badOk, badReject }));
  t("非法 runId 的 load/clear 返回 null/ok:false 且不抛",
    (() => {
      try {
        return PE.loadSettledEnding("") === null && PE.loadSettledEnding("__proto__") === null
          && PE.loadSettledEnding(null) === null
          && PE.clearSettledEnding("__proto__").ok === false;
      } catch(e){ return false; }
    })());

  /* 坏数据 / 旧数据缺字段 */
  const corrupt = makeStore();
  corrupt.m["nd_rp_plotending_v1::bad-json"] = "{not-json";
  corrupt.m["nd_rp_plotending_v1::array"] = "[]";
  corrupt.m["nd_rp_plotending_v1::null"] = "null";
  corrupt.m["nd_rp_plotending_v1::empty-title"] = json({ id: "x", title: "  " });
  corrupt.m["nd_rp_plotending_v1::no-title"] = json({ id: "x", summary: "s" });
  corrupt.m["nd_rp_plotending_v1::partial"] = json({ title: "旧数据结局" });
  corrupt.m["nd_rp_plotending_v1::xss"] = json({
    id: "id<script>", title: "<img src=x onerror=alert(1)>结局", summary: "<b>摘</b>", basis: "<script>x</script>"
  });
  let corruptOk = true, corruptVals = {};
  try {
    corruptVals = {
      bad: withLS(corrupt, () => PE.loadSettledEnding("bad-json")),
      arr: withLS(corrupt, () => PE.loadSettledEnding("array")),
      nul: withLS(corrupt, () => PE.loadSettledEnding("null")),
      empty: withLS(corrupt, () => PE.loadSettledEnding("empty-title")),
      noTitle: withLS(corrupt, () => PE.loadSettledEnding("no-title")),
      partial: withLS(corrupt, () => PE.loadSettledEnding("partial")),
      xss: withLS(corrupt, () => PE.loadSettledEnding("xss"))
    };
  } catch(e){ corruptOk = false; }
  t("坏 JSON/数组/null/缺 title 读取返回 null 不抛",
    corruptOk && corruptVals.bad === null && corruptVals.arr === null
    && corruptVals.nul === null && corruptVals.empty === null && corruptVals.noTitle === null);
  t("旧数据缺字段安全降级（补 id/summary/basis/settledAt 默认）",
    corruptVals.partial && corruptVals.partial.id === "旧数据结局"
    && corruptVals.partial.title === "旧数据结局"
    && corruptVals.partial.summary === "" && corruptVals.partial.basis === ""
    && corruptVals.partial.settledAt === "");
  t("读回时清洗危险文本/标签且保持纯文本",
    corruptVals.xss && !/[<>]/.test(json(corruptVals.xss))
    && !/script|onerror/i.test(json(corruptVals.xss))
    && corruptVals.xss.summary === "摘");

  /* storage 异常 / 无 localStorage */
  const throwingGet = { getItem(){ throw new Error("boom"); }, setItem(){ throw new Error("boom"); }, removeItem(){ throw new Error("boom"); } };
  t("storage 抛异常时读写不抛并返回安全值",
    (() => {
      let ok = true, loadVal, setVal, clearVal;
      try {
        loadVal = withLS(throwingGet, () => PE.loadSettledEnding("run-1"));
        setVal = withLS(throwingGet, () => PE.settleEnding("run-1", ending1));
        clearVal = withLS(throwingGet, () => PE.settleEnding("run-1", null));
      } catch(e){ ok = false; }
      return ok && loadVal === null && setVal.ok === false && clearVal.ok === false;
    })());

  t("无 localStorage 时 settle/load 不抛且安全降级",
    (() => {
      let saved = globalThis.localStorage;
      try {
        globalThis.localStorage = undefined;
        const r = PE.settleEnding("run-nols", ending1);
        const l = PE.loadSettledEnding("run-nols");
        const c = PE.clearSettledEnding("run-nols");
        const p = PE.endingPrompt(ending1);
        return r && r.ok === false && l === null && c && c.ok === false
          && typeof p === "string" && p.length > 0;
      } catch(e){ return false; }
      finally { globalThis.localStorage = saved; restoreLS(); }
    })());

  /* opts.storage 可注入 */
  const injected = makeStore();
  const injSaved = withLS(makeStore(), () => PE.settleEnding("run-inj", ending1, { storage: injected }));
  t("支持 opts.storage 注入且不写默认全局存储",
    injSaved.ok === true && Object.keys(injected.m).length === 1
    && withLS(makeStore(), () => PE.loadSettledEnding("run-inj", { storage: injected })).title === "余波收束");

  /* endingPrompt */
  const prompt = PE.endingPrompt(ending1);
  t("endingPrompt 返回短中文提示，含标题/摘要/依据，明确分支非原著结局，长度受限",
    typeof prompt === "string" && prompt.length > 0 && prompt.length <= 280
    && prompt.indexOf("余波收束") >= 0 && prompt.indexOf(ending1.summary) >= 0
    && prompt.indexOf("分支") >= 0 && prompt.indexOf("非原著") >= 0
    && prompt.indexOf("结局") >= 0 && !/[<>]/.test(prompt));
  t("endingPrompt 确定性且坏输入返回空串不抛",
    PE.endingPrompt(ending1) === prompt
    && PE.endingPrompt(null) === "" && PE.endingPrompt("x") === ""
    && PE.endingPrompt([]) === "" && PE.endingPrompt({}) === ""
    && PE.endingPrompt({ title: "   " }) === "");
  const longEnding = {
    id: "long", title: "<script>x</script>" + "题".repeat(300),
    summary: "<img src=x onerror=alert(1)>" + "摘".repeat(500),
    basis: "依".repeat(500)
  };
  const longPrompt = PE.endingPrompt(longEnding);
  t("endingPrompt 对超长/恶意字段清洗并截断到 ≤280",
    longPrompt.length > 0 && longPrompt.length <= 280
    && !/[<>]/.test(longPrompt) && !/script|onerror/i.test(longPrompt));
  t("endingPrompt 也可直接消费结算记录",
    (() => {
      const rec = withLS(store, () => PE.settleEnding("run-prompt", ending2, {
        settledAt: "2026-01-04T00:00:00.000Z"
      }));
      const loadedRec = withLS(store, () => PE.loadSettledEnding("run-prompt"));
      const p1 = PE.endingPrompt(rec.record), p2 = PE.endingPrompt(loadedRec);
      return rec.ok && p1 === p2 && p1.indexOf("另起新局") >= 0;
    })());
}

restoreLS();
console.log((fail ? "PLOTENDING FAIL x" + fail : "PLOTENDING ALL PASS") + " (" + pass + " pass, " + fail + " fail)");
process.exit(fail ? 1 : 0);
