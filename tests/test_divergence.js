/* 原著线 P2-b · 剧情偏离报告 RP_DIVERGENCE 回归（纯 Node，无依赖、无网络）。
 * 覆盖：李逵 fixture 报告字段/排序/上限/去重/截断；空/canon/无 worldTick 稳定空报告；
 * 500 条 invalidated 截断；坏输入/异形对象/原型污染/缺 title/不可变；formatDivergenceText；
 * 纯模块边界；UI 静态与伪 DOM（含 esc 转义与 RP_DIVERGENCE 缺失静默降级）。 */
"use strict";
const fs = require("fs");
const path = require("path");
const vm = require("vm");
const ROOT = path.join(__dirname, "..");
const WWW = path.join(ROOT, "www");
const { APP_FILES } = require("./lib_appsrc.js");
const RD = require(path.join(WWW, "rp", "divergence.js"));
const rdSrc = fs.readFileSync(path.join(WWW, "rp", "divergence.js"), "utf8");
const appSrc = APP_FILES(WWW).map(f => fs.readFileSync(path.join(WWW, f), "utf8")).join("\n");
const indexHtml = fs.readFileSync(path.join(WWW, "index.html"), "utf8");

let pass = 0, fail = 0;
function t(name, ok, extra){
  if(ok) pass++;
  else { fail++; console.log("FAIL:", name, extra !== undefined ? " :: " + extra : ""); }
}
const json = v => JSON.stringify(v);

/* ---------- fixture：水浒李逵 e707/e708 invalidated、e709 at_risk、e711/e720 canon ---------- */
function likuiState(){
  return {
    v: 1, id: "pr-div", runId: "r1", stageId: "stage-00", currentNodeId: "e707",
    branch: {
      active: true, mode: "rewrite", state: "branch",
      brokenAnchors: [{ kind: "event_prevented", refId: "e707", label: "李逵应下岭下借宿", eventIds: ["e707"], nodeId: "e707", at: "t" }],
      invalidatedEventIds: ["e707", "e708"], replacements: [], divergedAt: "t"
    },
    worldTick: {
      v: 1, clock: { day: 2, label: "" },
      actors: {
        "actor-李逵": {
          id: "actor-李逵", name: "李逵", alive: true, goals: [{ id: "g1", label: "送母回乡", steps: [] }],
          plan: [{ id: "plan-lodge", label: "岭下借宿", steps: ["暂避虎患", "明日过岭"] }],
          knowledge: {
            "k-yiling-tiger": { id: "k-yiling-tiger", text: "沂岭有虎", tags: ["hazard", "place:yiling"], source: "traveler", day: 1 }
          }
        },
        "actor-宋江": { id: "actor-宋江", name: "宋江", alive: true, goals: [], plan: [], knowledge: {} }
      },
      events: {
        e707: { id: "e707", title: "李逵背娘夜过沂岭", status: "invalidated", dependsOn: [], actorIds: ["actor-李逵"], reason: "李逵应下借宿" },
        e708: { id: "e708", title: "老母沂岭遇虎", status: "invalidated", dependsOn: ["e707"], actorIds: ["actor-李逵"] },
        e709: { id: "e709", title: "李逵杀四虎", status: "at_risk", dependsOn: ["e708"], actorIds: ["actor-李逵"] },
        e711: { id: "e711", title: "猎户抬虎", status: "canon", dependsOn: ["e709"], actorIds: [] },
        e720: { id: "e720", title: "回山诉苦", status: "canon", dependsOn: ["e711"], actorIds: ["actor-李逵"] }
      },
      log: []
    }
  };
}
const LIKUI_EVENTS = [
  { id: "e707", stageId: "stage-00", title: "李逵背娘夜过沂岭", intent: "李逵背母夜过沂岭回乡。", actorIds: ["actor-李逵"], dependsOn: [] },
  { id: "e708", stageId: "stage-00", title: "老母沂岭遇虎", intent: "老母在沂岭遇虎。", actorIds: ["actor-李逵"], dependsOn: ["e707"] },
  { id: "e709", stageId: "stage-00", title: "李逵杀四虎", intent: "李逵怒杀四虎。", actorIds: ["actor-李逵"], dependsOn: ["e708"] },
  { id: "e711", stageId: "stage-00", title: "猎户抬虎", intent: "猎户将虎抬下山。", actorIds: [], dependsOn: ["e709"] },
  { id: "e720", stageId: "stage-00", title: "回山诉苦", intent: "李逵回山诉说遭遇。", actorIds: ["actor-李逵"], dependsOn: ["e711"] }
];

/* ---------- 1. 纯模块 API / 边界 / 李逵 fixture ---------- */
{
  t("API 齐全且导出 VERSION", typeof RD.VERSION === "number"
    && ["buildDivergenceReport", "formatDivergenceText", "normalizeReport", "reportFromState"].every(k => typeof RD[k] === "function"));
  t("纯模块源码不含 DOM/存储/网络/定时器/LLM 依赖",
    !/\b(?:document|window|localStorage|sessionStorage|XMLHttpRequest|fetch|setTimeout|setInterval|require)\b/.test(rdSrc)
    && !/https?:\/\//.test(rdSrc));
  t("index.html 在 worldtick/worldrules 之后加载 rp/divergence.js",
    indexHtml.indexOf('<script src="rp/divergence.js"></script>') > indexHtml.indexOf('<script src="rp/worldtick.js"></script>')
    && indexHtml.indexOf('<script src="rp/divergence.js"></script>') > indexHtml.indexOf('<script src="rp/worldrules.js"></script>'));

  const st = likuiState();
  const stBefore = json(st), evBefore = json(LIKUI_EVENTS);
  const r = RD.buildDivergenceReport(st, LIKUI_EVENTS);
  t("李逵报告 day=2，已分岔且有摘要", r.day === 2 && r.diverged === true && r.active === true
    && r.summary && typeof r.summary.text === "string" && r.summary.text.indexOf("分岔") >= 0
    && r.summary.invalidatedEvents === 2 && r.summary.atRiskEvents === 1
    && r.summary.changedEvents === 3 && r.summary.actors === 1, json(r.summary));
  t("李逵 changedActors 含李逵计划与私有知识，不含无变化宋江",
    r.changedActors.length === 1 && r.changedActors[0].id === "actor-李逵"
    && r.changedActors[0].name === "李逵"
    && r.changedActors[0].plan.indexOf("岭下借宿") >= 0
    && r.changedActors[0].learned.length === 1
    && r.changedActors[0].learned[0].factId === "k-yiling-tiger"
    && r.changedActors[0].learned[0].text === "沂岭有虎", json(r.changedActors));
  t("李逵 invalidatedEvents 含 e707/e708，depth 0/1 且标题/原因完整",
    r.invalidatedEvents.length === 2
    && r.invalidatedEvents[0].id === "e707" && r.invalidatedEvents[0].depth === 0
    && r.invalidatedEvents[0].title === "李逵背娘夜过沂岭"
    && r.invalidatedEvents[0].reason.indexOf("借宿") >= 0
    && r.invalidatedEvents[1].id === "e708" && r.invalidatedEvents[1].depth === 1, json(r.invalidatedEvents));
  t("李逵 atRiskEvents 含 e709（不含 e711/e720）",
    r.atRiskEvents.length === 1 && r.atRiskEvents[0].id === "e709"
    && r.atRiskEvents[0].title === "李逵杀四虎"
    && typeof r.atRiskEvents[0].reason === "string" && r.atRiskEvents[0].reason.length > 0, json(r.atRiskEvents));
  t("李逵 nextLikely 取下游 at_risk/canon 1–3 条（e709/e711/e720）",
    r.nextLikely.length === 3 && r.nextLikely[0].id === "e709" && r.nextLikely[0].status === "at_risk"
    && r.nextLikely[1].id === "e711" && r.nextLikely[2].id === "e720", json(r.nextLikely));
  t("totals 与 truncated 完整", r.totals.events === 5 && r.totals.changedEvents === 3
    && r.totals.invalidatedEvents === 2 && r.totals.atRiskEvents === 1
    && r.totals.actors === 1 && r.totals.nextLikely === 3 && r.truncated === false);
  t("buildDivergenceReport 只读：不修改 state/events", json(st) === stBefore && json(LIKUI_EVENTS) === evBefore);
  const r2 = RD.buildDivergenceReport(st, LIKUI_EVENTS);
  t("同输入报告确定稳定", json(r) === json(r2));
  t("reportFromState 等价于 buildDivergenceReport", json(RD.reportFromState(st, LIKUI_EVENTS)) === json(r));

  /* events 参数可以是 map；也可从 st/st.worldTick 的事件补 */
  const evMap = {};
  LIKUI_EVENTS.forEach(e => { evMap[e.id] = e; });
  const rMap = RD.buildDivergenceReport(st, evMap);
  t("events 传 map 同样得到完整报告", json(rMap) === json(r));
  const stOnly = likuiState();
  delete stOnly.worldTick.events.e709.title;
  const rNoEv = RD.buildDivergenceReport(stOnly, []);
  t("事件 title 缺失时用 id 补", rNoEv.atRiskEvents[0] && rNoEv.atRiskEvents[0].id === "e709"
    && rNoEv.atRiskEvents[0].title === "e709", json(rNoEv.atRiskEvents));
  const stNoEvents = { branch: likuiState().branch, worldTick: { clock: { day: 1 }, actors: {}, events: {} } };
  const rFromBranch = RD.buildDivergenceReport(stNoEvents, []);
  t("无事件定义但 branch 失效 id 仍出报告（title=id）", rFromBranch.invalidatedEvents.length === 2
    && rFromBranch.invalidatedEvents.some(x => x.id === "e707" && x.title === "e707"));
}

/* ---------- 2. 空 / canon / 无 worldTick 稳定空报告 ---------- */
{
  const empty = RD.buildDivergenceReport(null, null);
  const empty2 = RD.buildDivergenceReport({}, []);
  t("空输入返回稳定空报告与「尚无偏离」", empty.summary.text.indexOf("尚无偏离") >= 0
    && empty.changedActors.length === 0 && empty.invalidatedEvents.length === 0
    && empty.atRiskEvents.length === 0 && empty.nextLikely.length === 0 && empty.truncated === false
    && json(empty) === json(empty2), json(empty));
  const canonState = likuiState();
  canonState.branch = { active: false, mode: "canon", brokenAnchors: [], invalidatedEventIds: [] };
  canonState.worldTick.events = {
    e707: { id: "e707", title: "李逵背娘夜过沂岭", status: "canon", dependsOn: [], actorIds: ["actor-李逵"] },
    e708: { id: "e708", title: "老母沂岭遇虎", status: "canon", dependsOn: ["e707"], actorIds: ["actor-李逵"] }
  };
  const rCanon = RD.buildDivergenceReport(canonState, []);
  t("canon 状态返回空报告（不把 canon 事件当偏离）", !rCanon.diverged
    && rCanon.invalidatedEvents.length === 0 && rCanon.atRiskEvents.length === 0
    && rCanon.changedActors.length === 0 && rCanon.summary.text.indexOf("尚无偏离") >= 0);
  const noWt = { branch: { active: false, mode: "rewrite", brokenAnchors: [], invalidatedEventIds: [] } };
  const rNoWt = RD.buildDivergenceReport(noWt, LIKUI_EVENTS);
  t("无 worldTick 且未分岔返回稳定空报告", !rNoWt.diverged && rNoWt.day === 0
    && rNoWt.invalidatedEvents.length === 0 && rNoWt.atRiskEvents.length === 0
    && rNoWt.summary.text.indexOf("尚无偏离") >= 0);
  const onlyRisk = {
    branch: { active: false, mode: "rewrite", brokenAnchors: [], invalidatedEventIds: [] },
    worldTick: { clock: { day: 0 }, actors: {}, events: { e707: { id: "e707", title: "夜过沂岭", status: "at_risk" } } }
  };
  const rRisk = RD.buildDivergenceReport(onlyRisk, []);
  t("无分支但世界事件 at_risk 也算偏离，nextLikely 无法判断时为空", rRisk.diverged === true
    && rRisk.atRiskEvents.length === 1 && rRisk.nextLikely.length === 0, json(rRisk));
}

/* ---------- 3. 上限 / 去重 / truncated / 500 条 ---------- */
{
  const events = [], inv = [];
  for(let i = 0; i < 30; i++){
    events.push({ id: "z" + String(i).padStart(2, "0"), title: "事件" + i,
      dependsOn: i ? ["z" + String(i - 1).padStart(2, "0")] : [], actorIds: ["a1"] });
    inv.push("z" + String(i).padStart(2, "0"));
  }
  inv.push("z01", "z01", "", null, "__proto__", "constructor");
  const st = {
    branch: { active: true, state: "branch",
      brokenAnchors: [{ kind: "event_prevented", refId: "z00", label: "起点改写", eventIds: ["z00", "z00"] }],
      invalidatedEventIds: inv },
    worldTick: { clock: { day: 3 }, actors: { a1: { id: "a1", name: "甲", plan: ["改道"], knowledge: { k: { id: "k", text: "消息" } } } }, events: {} }
  };
  const before = json(st);
  const r = RD.buildDivergenceReport(st, events);
  t("每类最多 6 条（默认上限 6，5–8 区间）且按因果深度排序",
    r.invalidatedEvents.length === 6 && r.invalidatedEvents[0].id === "z00"
    && r.invalidatedEvents[1].id === "z01" && r.invalidatedEvents[5].id === "z05",
    json(r.invalidatedEvents.map(x => x.id)));
  t("失效事件去重且不混入危险 id", new Set(r.invalidatedEvents.map(x => x.id)).size === 6
    && !r.invalidatedEvents.some(x => x.id === "z01" && r.invalidatedEvents.filter(y => y.id === "z01").length > 1)
    && !r.invalidatedEvents.some(x => x.id === "__proto__" || x.id === "constructor"));
  t("超限时 truncated=true 且 totals 如实计数", r.truncated === true && r.totals.invalidatedEvents === 30
    && r.summary.invalidatedEvents === 30, json(r.totals));
  t("报告不改原 state", json(st) === before);
  const rMax = RD.buildDivergenceReport(st, events, { maxPerKind: 8, maxActors: 8 });
  t("opts.maxPerKind=8 生效", rMax.invalidatedEvents.length === 8 && rMax.truncated === true);

  /* 500 条 invalidated：只输出截断后的 ≤上限、truncated=true、不抛 */
  const many = [], inv500 = [];
  for(let i = 0; i < 500; i++){
    const id = "x" + String(i);
    many.push({ id, title: "原著事件" + i, dependsOn: i ? ["x" + String(i - 1)] : [], actorIds: [] });
    inv500.push(id);
  }
  inv500.reverse();
  const hugeState = { branch: { active: true, state: "branch",
    brokenAnchors: [{ kind: "event_prevented", refId: "x0", label: "根断", eventIds: ["x0"] }],
    invalidatedEventIds: inv500 } };
  let hugeOk = true, huge = null;
  try{ huge = RD.buildDivergenceReport(hugeState, many); }catch(e){ hugeOk = false; }
  t("500 条 invalidated 只输出 ≤6、truncated=true、不抛",
    hugeOk && huge && huge.invalidatedEvents.length <= 6
    && huge.invalidatedEvents.length === 6 && huge.truncated === true
    && huge.totals.invalidatedEvents === 500 && huge.invalidatedEvents[0].id === "x0",
    huge ? json({ n: huge.invalidatedEvents.length, trunc: huge.truncated, total: huge.totals.invalidatedEvents }) : "throw");
}

/* ---------- 4. 坏输入 / 异形对象 / 原型污染 / XSS 文本 ---------- */
{
  let ok = true;
  const bads = [null, undefined, 0, "x", [], { branch: "bad" }, { branch: null }, { worldTick: "x" },
    { branch: { get brokenAnchors(){ throw new Error("boom"); } } },
    { branch: { active: true, brokenAnchors: [null, 1, "x", {}], invalidatedEventIds: [null, {}, [], "__proto__"] } }];
  try{
    bads.forEach(s => RD.buildDivergenceReport(s, [null, "x", 42, {}, { id: {} }], "bad-opts"));
    RD.normalizeReport(null);
    RD.normalizeReport("x");
    RD.normalizeReport({ changedActors: "x", invalidatedEvents: [null, 1, {}], summary: "x", totals: "y" });
    RD.formatDivergenceText(null);
    RD.formatDivergenceText({});
  }catch(e){ ok = false; }
  t("坏输入/异形对象/抛异常 getter 不抛异常", ok);

  const protoState = JSON.parse('{"__proto__":{"polluted":true},"branch":{"active":true,"invalidatedEventIds":["__proto__","constructor","e1"],"brokenAnchors":[{"kind":"event_prevented","refId":"e1"}]},"worldTick":{"clock":{"day":1},"actors":{"__proto__":{"id":"__proto__","name":"x"},"a":{"id":"a","name":"甲","knowledge":{"__proto__":{"text":"x"},"k":{"id":"k","text":"ok"}}}},"events":{"e1":{"id":"e1","title":"<script>alert(1)</script>夜袭","status":"invalidated","dependsOn":[],"actorIds":["a"]}}}}');
  const rp = RD.buildDivergenceReport(protoState, []);
  t("原型污染安全：Object.prototype 未污染，危险 id 被丢弃",
    ({ }).polluted === undefined && Object.prototype.polluted === undefined
    && !rp.invalidatedEvents.some(x => x.id === "__proto__" || x.id === "constructor")
    && !rp.changedActors.some(x => x.id === "__proto__"));
  const rpJson = json(rp);
  t("报告文本不含原始 HTML/脚本标签，脚本内容只作纯文本",
    !/[<>]/.test(rpJson) && !/<script/i.test(rpJson) && !/<img/i.test(rpJson)
    && rp.invalidatedEvents.some(x => x.id === "e1" && x.title.indexOf("alert(1)") >= 0 && x.title.indexOf("夜袭") >= 0),
    json(rp.invalidatedEvents));
  const xssEvent = { id: "e1", title: "<img src=x onerror=alert(1)>标题", dependsOn: [], actorIds: [] };
  const rx = RD.buildDivergenceReport(protoState, [xssEvent]);
  t("恶意事件标题清洗为纯文本不保留标签", !/[<>]/.test(json(rx)) && !/onerror/i.test(json(rx)));
  t("normalizeReport 对异形字段稳定归一化",
    (() => {
      const n = RD.normalizeReport({ day: "bad", changedActors: [null, { id: "a", name: "<b>甲</b>", learned: [{ factId: "f", text: "<i>事</i>" }] }],
        invalidatedEvents: [null, { id: "e", title: "<script>x</script>", depth: "2" }], truncated: true });
      return n && n.day === 0 && n.changedActors.length === 1 && n.changedActors[0].name === "甲"
        && !/[<>]/.test(json(n)) && n.truncated === true;
    })());
}

/* ---------- 5. formatDivergenceText ---------- */
{
  const r = RD.buildDivergenceReport(likuiState(), LIKUI_EVENTS);
  const txt = RD.formatDivergenceText(r);
  t("纯文本摘要简洁 ≤500 字且含摘要/人物/失效/动摇/后续",
    typeof txt === "string" && txt.length > 0 && txt.length <= 500
    && txt.indexOf("原著在此分岔") >= 0 && txt.indexOf("李逵") >= 0
    && txt.indexOf("被取消的原著事件") >= 0 && txt.indexOf("正在动摇的原著事件") >= 0
    && txt.indexOf("接下来可能发生") >= 0, txt);
  const emptyTxt = RD.formatDivergenceText(RD.buildDivergenceReport(null, null));
  t("空/未分岔摘要返回「尚无偏离」", emptyTxt === "尚无偏离");
  t("摘要不含 HTML/脚本标签", !/[<>]/.test(txt));

  const longReport = {
    diverged: true,
    summary: { text: "偏离：" + "很长的摘要".repeat(150), changedEvents: 1, atRiskEvents: 1, invalidatedEvents: 1, actors: 1 },
    changedActors: [{ id: "a", name: "甲".repeat(80), plan: "计".repeat(120), learned: [] }],
    invalidatedEvents: Array.from({ length: 20 }, (_, i) => ({ id: "i" + i, title: "失".repeat(80) + i, reason: "原因" })),
    atRiskEvents: Array.from({ length: 20 }, (_, i) => ({ id: "r" + i, title: "摇".repeat(80) + i, reason: "原因" })),
    nextLikely: Array.from({ length: 3 }, (_, i) => ({ id: "n" + i, title: "后".repeat(80) + i, status: "canon" })),
    totals: { changedEvents: 40, invalidatedEvents: 20, atRiskEvents: 20, actors: 1, truncated: true },
    truncated: true
  };
  const longTxt = RD.formatDivergenceText(longReport);
  t("超长摘要被截断到 ≤500 字且带省略号", longTxt.length <= 500 && longTxt.length > 450 && /…$/.test(longTxt), String(longTxt.length));
}

/* ---------- 6. UI 静态与伪 DOM（含 esc / 缺失静默降级） ---------- */
{
  const uiSlice = appSrc.slice(appSrc.indexOf("function _plDivergenceReviewHTML"), appSrc.indexOf("window.travBranchReview = function"));
  t("app_character 含剧情偏离报告 UI 与 buildDivergenceReport 接线",
    appSrc.indexOf("🧭 剧情偏离报告") >= 0 && appSrc.indexOf("尚无偏离") >= 0
    && appSrc.indexOf("_plDivergenceReviewHTML") >= 0
    && appSrc.indexOf("RP_DIVERGENCE.buildDivergenceReport") >= 0);
  t("剧情偏离报告 UI 全部动态文本走 esc()，无内联事件与弹窗",
    uiSlice.length > 0 && /esc\(/.test(uiSlice)
    && !/\bon(?:click|change|input|mouseover)\s*=/.test(uiSlice)
    && !/alert\s*\(|confirm\s*\(|prompt\s*\(/.test(uiSlice)
    && !/addEventListener/.test(uiSlice));
  t("剧情偏离报告 UI 位于世界推进区之后、幕间之前", (() => {
    const iWorld = appSrc.indexOf("html += _plWorldTickReviewHTML(trav);");
    const iDiv = appSrc.indexOf("html += _plDivergenceReviewHTML(");
    const iRipple = appSrc.indexOf("var rippleBrief = _plRippleBriefFor(");
    return iWorld >= 0 && iDiv > iWorld && iRipple > iDiv;
  })());

  function mkStore(){
    const m = {};
    return {
      getItem: k => (k in m ? m[k] : null), setItem: (k, v) => { m[k] = String(v); },
      removeItem: k => { delete m[k]; }, key: i => Object.keys(m)[i] || null,
      get length(){ return Object.keys(m).length; }
    };
  }
  function mkEl(){
    const _listeners = {};
    return { innerHTML:"", textContent:"", value:"", checked:false, onclick:null,
      classList: { add(){}, remove(){}, toggle(){}, contains(){ return false; } },
      style:{}, dataset:{}, children:[],
      querySelector(){ return null; }, querySelectorAll(){ return []; },
      addEventListener(type, fn){ (_listeners[type] = _listeners[type] || []).push(fn); },
      removeEventListener(){}, appendChild(){}, remove(){}, insertAdjacentHTML(){},
      setAttribute(){}, getAttribute(){ return null; }, removeAttribute(){},
      closest(){ return null; }, scrollTo(){}, focus(){}, click(){},
      getBoundingClientRect(){ return { left:0, top:0, right:0, bottom:0, width:0, height:0 }; } };
  }
  const WC = {
    name: "水浒传测试",
    directorDefinitions: [{
      title: "水浒传",
      stages: [{ id:"stage-00", title:"第一幕", description:"李逵回乡。", nodeIds:LIKUI_EVENTS.map(e => e.id), completion:false }],
      nodes: LIKUI_EVENTS,
      events: LIKUI_EVENTS,
      characters: [{ id:"actor-李逵", name:"李逵" }, { id:"actor-宋江", name:"宋江" }],
      coverage: { complete:true, gaps:[] }
    }]
  };
  function mkUiCtx(loadDivergence, stubDivergence){
    const els = {};
    const ls = mkStore();
    const document = {
      body: mkEl(), head: mkEl(), documentElement: mkEl(),
      getElementById: id => els[id] || (els[id] = mkEl()),
      querySelector: sel => {
        const mm = String(sel).match(/^#([\w-]+)$/);
        if(!mm) return null;
        return els[mm[1]] || (els[mm[1]] = mkEl());
      },
      querySelectorAll: () => [], createElement: () => mkEl(),
      addEventListener(){}, removeEventListener(){}
    };
    const DATA = {
      index: [{ run_id:"r1", novel:"水浒传测试", characters:["李逵","宋江"], n_chunks:1 }],
      runs: { r1: { run_id:"r1", novel:"水浒传测试", worldbook:[], relations:[], profiles:[] } },
      rp_cards: { r1: [] }
    };
    const ctx = { localStorage: ls, document, console,
      alert(){}, confirm(){ return true; }, prompt(){ return null; },
      setTimeout: () => 0, clearTimeout(){}, setInterval: () => 0, clearInterval(){},
      fetch: () => Promise.reject(new Error("no net")), scrollTo(){}, devicePixelRatio: 2,
      navigator: { userAgent: "node" }, TextDecoder,
      Image: function(){ const el = mkEl(); el.src = ""; return el; },
      getWorldcard: id => (id === "r1" ? WC : null) };
    ctx.window = ctx; ctx.globalThis = ctx; ctx.__DATA__ = DATA; ctx.__WORLDCARD_r1 = WC;
    vm.createContext(ctx);
    const files = ["data.js", "icons.js", "data/char_plots.js", "rp/escutil.js", "rp/prompt.js", "rp/preset.js",
      "rp/persona.js", "rp/memory.js", "rp/tasks.js", "rp/cardwriter.js", "rp/ooc.js", "rp/plotrun.js", "rp/plotbranch.js",
      "rp/chat.js", "rp/aifill.js", "rp/group.js", "rp/cardexport.js", "rp/cardimport.js", "rp/traverse.js", "rp/traverse2.js"];
    if(loadDivergence) files.push("rp/divergence.js");
    for(const f of APP_FILES(WWW)) files.push(f);
    let loadErr = null;
    for(const f of files){
      try{ vm.runInContext(fs.readFileSync(path.join(WWW, f), "utf8"), ctx, { filename: f }); }
      catch(e){ loadErr = e; break; }
    }
    if(stubDivergence && !loadErr){
      try{ ctx.RP_DIVERGENCE = stubDivergence; }catch(e){}
    }
    return { ctx, els, ls, loadErr, ev: s => vm.runInContext(s, ctx) };
  }
  async function prepare(pair){
    pair.ev("var __divSt = RP_PLOTRUN.start('r1','stage-00');");
    const stId = pair.ev("__divSt.id");
    pair.ev("var __divTrav = RP_TRAVERSE.newSession({mode:'plotline', worldKind:'book', worldId:'r1', worldName:'《水浒传测试》', plotrunId:__divSt.id, directorMode:'rewrite'}); CHAT = {mode:'traverse', travId:__divTrav.id};");
    const state = likuiState();
    state.id = stId;
    state.runId = "r1";
    pair.ls.setItem("nd_plotrun_" + stId, JSON.stringify(state));
    pair.ev("RP_TRAVERSE.syncPlotBranch(__divTrav)");
  }

  (async () => {
    /* 6a. 正常加载 RP_DIVERGENCE：渲染李逵偏离报告 */
    const a = mkUiCtx(true, null);
    t("UI 上下文（含 divergence）按序载入不抛错", !a.loadErr, a.loadErr && a.loadErr.message);
    if(!a.loadErr){
      await prepare(a);
      let renderErr = null;
      try{ a.ev("travBranchReview()"); }catch(e){ renderErr = e; }
      const html = a.els.view.innerHTML;
      t("travBranchReview 渲染「🧭 剧情偏离报告」与摘要/人物/失效/动摇/后续",
        !renderErr && html.indexOf("🧭 剧情偏离报告") >= 0
        && html.indexOf("原著在此分岔") >= 0
        && html.indexOf("受影响人物") >= 0 && html.indexOf("李逵") >= 0
        && html.indexOf("岭下借宿") >= 0 && html.indexOf("沂岭有虎") >= 0
        && html.indexOf("被取消的原著事件") >= 0 && html.indexOf("李逵背娘夜过沂岭") >= 0
        && html.indexOf("正在动摇的原著事件") >= 0 && html.indexOf("李逵杀四虎") >= 0
        && html.indexOf("接下来可能发生") >= 0,
        renderErr ? String(renderErr && renderErr.message) : html.slice(0, 400));
      t("报告 UI 不写聊天历史/不新增按钮", a.ls.getItem("nd_travchat_" + a.ev("__divTrav.id")) === null
        && html.indexOf("pl-div-section") >= 0);

      /* 用假报告确认 UI 对所有动态字段 esc() */
      const stub = {
        buildDivergenceReport: () => ({
          day: 1, active: true, diverged: true,
          summary: { text: "<img src=x onerror=alert(1)>摘要", changedEvents: 1, atRiskEvents: 1, invalidatedEvents: 1, actors: 1 },
          changedActors: [{ id: "a<b>", name: "<script>x</script>甲", plan: "<i>计划</i>", learned: [{ factId: "f", text: "<b>知</b>" }] }],
          invalidatedEvents: [{ id: "e<1>", title: "<svg onload=x>失效", reason: "<a href=javascript:x>因</a>", depth: 0 }],
          atRiskEvents: [{ id: "e2", title: "<b>动摇</b>", reason: "<img src=x>" }],
          nextLikely: [{ id: "e3", title: "<em>后续</em>", status: "canon", reason: "<x>" }],
          totals: { changedEvents: 2, invalidatedEvents: 1, atRiskEvents: 1, actors: 1, truncated: false },
          truncated: false
        })
      };
      const b = mkUiCtx(true, stub);
      if(!b.loadErr){
        await prepare(b);
        let stubErr = null;
        try{ b.ev("travBranchReview()"); }catch(e){ stubErr = e; }
        const h2 = b.els.view.innerHTML;
        t("UI 用 esc() 转义报告文本，不产生未转义脚本标签",
          !stubErr && h2.indexOf("&lt;img src=x onerror=alert(1)&gt;摘要") >= 0
          && h2.indexOf("&lt;script&gt;x&lt;/script&gt;甲") >= 0
          && h2.indexOf("<script>x</script>") < 0 && h2.indexOf("<img src=x") < 0
          && h2.indexOf("<svg onload") < 0,
          stubErr ? String(stubErr && stubErr.message) : h2.slice(h2.indexOf("剧情偏离"), h2.indexOf("剧情偏离") + 400));
      } else {
        t("UI 上下文（stub divergence）按序载入不抛错", false, b.loadErr.message);
      }
    }

    /* 6b. RP_DIVERGENCE 缺失：静默降级，不报错且不渲染偏离区 */
    const c = mkUiCtx(false, null);
    t("UI 上下文（无 divergence）按序载入不抛错", !c.loadErr, c.loadErr && c.loadErr.message);
    if(!c.loadErr){
      await prepare(c);
      let missErr = null;
      try{ c.ev("travBranchReview()"); }catch(e){ missErr = e; }
      const h3 = c.els.view.innerHTML;
      t("RP_DIVERGENCE 缺失时静默降级：不抛错且页面其余部分仍正常渲染",
        !missErr && h3.indexOf("🧩 我改变了什么") >= 0 && h3.indexOf("🌍 世界推进") >= 0
        && h3.indexOf("剧情偏离报告") < 0 && h3.indexOf("RP_DIVERGENCE") < 0,
        missErr ? String(missErr && missErr.message) : h3.slice(0, 300));
    }

    console.log("divergence: " + pass + " pass, " + fail + " fail");
    process.exit(fail ? 1 : 0);
  })();
}
