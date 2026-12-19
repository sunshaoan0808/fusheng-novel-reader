/* 原著线 P1-e · 关键改写自动判定回归（纯 Node，无依赖、无网络）。
 * 覆盖：轻判定 prompt 契约 / 严格解析（坏 JSON、未知字段、HTML、原型污染、去重截断）；
 * 保守规则兜底（避战/阻止、纯警告、明确死亡、否定幸免、无关对话、空输入）；
 * 自动入口（无块→规则/异步轻判定→recordBreak+失效传播+分支提示；有块非空直接记；
 * 空块不补判；canon 不触发；坏判定/失败不改状态；同 node+reply 不重复）；
 * 静态/伪 DOM 断言 chat.js 接入点与 prompt 末尾强制契约。 */
"use strict";
const fs = require("fs");
const path = require("path");
const vm = require("vm");
const ROOT = path.join(__dirname, "..");
const WWW = path.join(ROOT, "www");
const { APP_FILES: __APP_FILES } = require("./lib_appsrc.js");
const PB = require(path.join(WWW, "rp", "plotbranch.js"));
const travSrc = fs.readFileSync(path.join(WWW, "rp", "traverse.js"), "utf8");
const chatSrc = fs.readFileSync(path.join(WWW, "rp", "chat.js"), "utf8");
const pbSrc = fs.readFileSync(path.join(WWW, "rp", "plotbranch.js"), "utf8");

let pass = 0, fail = 0;
function t(name, ok, extra){
  if(ok) pass++;
  else { fail++; console.log("FAIL:", name, extra !== undefined ? " :: " + extra : ""); }
}

const NODE_707 = {
  id: "e707", stageId: "stage-00", title: "李逵回乡遇虎",
  intent: "李逵回沂岭接母，途中遇虎。",
  actorIds: ["actor-lk"], actors: [{ id: "actor-lk", name: "李逵" }]
};
const EVENTS_707 = [
  { id: "e707", stageId: "stage-00", title: "李逵回乡遇虎", intent: "李逵回沂岭接母，途中遇虎。", actorIds: ["actor-lk"], dependsOn: [] },
  { id: "e708", stageId: "stage-00", title: "沂岭余波", intent: "后续因果。", actorIds: ["actor-lk"], dependsOn: ["e707"] }
];

/* ---------- 0. 模块导出与纯模块边界 ---------- */
t("导出 buildBreakJudgeMessages/parseBreakJudgeReply/ruleBreakFallback",
  typeof PB.buildBreakJudgeMessages === "function"
  && typeof PB.parseBreakJudgeReply === "function"
  && typeof PB.ruleBreakFallback === "function");
t("plotbranch.js 仍为纯模块（无 DOM/localStorage/网络/定时器）",
  !/\b(?:document|localStorage|sessionStorage|XMLHttpRequest|setTimeout|setInterval)\b/.test(pbSrc)
  && !/\bwindow\.fetch\b/.test(pbSrc)
  && !/\b(?:saveHist|getHist|setHist)\s*\(/.test(pbSrc));

/* ---------- 1. buildBreakJudgeMessages ---------- */
{
  const msgs = PB.buildBreakJudgeMessages({
    node: NODE_707,
    playerText: "我劝李逵别回沂岭",
    reply: "我已劝李逵避开沂岭，另寻安顿。<script>alert(1)</script>",
    events: EVENTS_707
  });
  const all = msgs.map(m => m.content).join("\n");
  t("轻判定消息含 system/user 且挂 .messages/.system/.user",
    Array.isArray(msgs) && msgs.length === 2 && msgs[0].role === "system" && msgs[1].role === "user"
    && Array.isArray(msgs.messages) && msgs.messages.length === 2
    && typeof msgs.system === "string" && typeof msgs.user === "string"
    && msgs.system.length > 0 && msgs.user.length > 0);
  t("轻判定 prompt 含当前 node id/标题/actors(actor id)",
    all.indexOf("e707") >= 0 && all.indexOf("李逵回乡遇虎") >= 0
    && all.indexOf("actor-lk") >= 0 && all.indexOf("李逵") >= 0
    && all.indexOf("event_prevented 的 refId 用当前节点 id") >= 0);
  t("轻判定 prompt 含 JSON schema/kind 白名单/字段白名单",
    all.indexOf('{"breaks":[{"kind":"event_prevented|actor_dead|actor_missing|object_destroyed|anchor_broken"') >= 0
    && all.indexOf("top") < 0 && all.indexOf("顶层只允许 breaks") >= 0
    && all.indexOf("kind、refId、label、eventIds") >= 0
    && all.indexOf("event_prevented") >= 0 && all.indexOf("actor_dead") >= 0
    && all.indexOf("anchor_broken") >= 0);
  t("轻判定 prompt 明确警告/劝阻/未行动不算、不确定为空、只输出 JSON",
    all.indexOf("警告") >= 0 && all.indexOf("劝阻") >= 0 && all.indexOf("尚未行动") >= 0
    && all.indexOf("不确定") >= 0 && all.indexOf("只输出") >= 0
    && all.indexOf("不要解释") >= 0 && all.indexOf("Markdown") >= 0);
  t("轻判定 prompt 清洗脚本/HTML 且含事件候选",
    all.indexOf("<script>") < 0 && all.indexOf("alert(1)") < 0
    && all.indexOf("e707") >= 0 && all.indexOf("e708") >= 0
    && all.indexOf("我劝李逵别回沂岭") >= 0);
  t("轻判定事件为空/无 node 也不抛且仍给 JSON 约束",
    (() => {
      const m2 = PB.buildBreakJudgeMessages({ node: { id: "only-id" }, playerText: "", reply: "", events: null });
      const s2 = m2.map(x => x.content).join("\n");
      return s2.indexOf("only-id") >= 0 && s2.indexOf("breaks") >= 0 && s2.indexOf("JSON") >= 0;
    })());
}

/* ---------- 2. parseBreakJudgeReply ---------- */
{
  const good = JSON.stringify({ breaks: [
    { kind: "event_prevented", refId: "e707", label: "阻止回乡", eventIds: ["e707", "e707", "e708"], extra: "drop", at: "x" },
    { kind: "actor_dead", refId: "actor-lk", label: "<b>李逵</b>死亡", eventIds: ["e707"] },
    { kind: "actor_dead", refId: "actor-lk", label: "重复项" },
    { kind: "bogus", refId: "x" },
    { kind: "event_prevented", refId: "" }
  ] });
  const r = PB.parseBreakJudgeReply(good);
  t("合法 JSON 解析：白名单/去重/截断字段齐全",
    r && Array.isArray(r.breaks) && r.breaks.length === 2
    && r.breaks[0].kind === "event_prevented" && r.breaks[0].refId === "e707"
    && r.breaks[0].label === "阻止回乡"
    && r.breaks[0].eventIds.length === 2 && r.breaks[0].eventIds[0] === "e707"
    && r.breaks[0].eventIds[1] === "e708"
    && Object.keys(r.breaks[0]).sort().join(",") === "eventIds,kind,label,refId"
    && !("extra" in r.breaks[0]) && !("at" in r.breaks[0]));
  t("HTML label/refId 清洗：label 不含尖括号，非法 refId 丢弃",
    r.breaks[1].label.indexOf("<") < 0 && r.breaks[1].label.indexOf(">") < 0
    && r.breaks[1].label.indexOf("李逵") >= 0
    && (() => {
      const h = PB.parseBreakJudgeReply('{"breaks":[{"kind":"actor_dead","refId":"<img src=x onerror=alert(1)>","label":"<script>x</script>"}]}');
      return h.breaks.length === 0;
    })());
  t("坏 JSON / 非字符串 / 空串 / 数组根 / HTML 残片返回 {breaks:[]} 不抛",
    (() => {
      const inputs = ["{bad json", "", "   ", null, undefined, 42,
        '{"breaks":[]}', '[]', '<b>not json</b>', '```json\n{"breaks":[]}\n```',
        '<!-- <plbranch>{bad</plbranch> -->'];
      return inputs.every(x => {
        const z = PB.parseBreakJudgeReply(x);
        return z && Array.isArray(z.breaks) && z.breaks.length === 0;
      });
    })());
  t("原型污染键被拒绝且不污染 Object.prototype",
    (() => {
      const raw = '{"__proto__":{"polluted":true},"constructor":{"prototype":{"x":1}},"breaks":['
        + '{"kind":"actor_dead","refId":"__proto__","label":"x"},'
        + '{"kind":"event_prevented","refId":"constructor","label":"x"},'
        + '{"kind":"anchor_broken","refId":"safe","label":"' + "长".repeat(200) + '","eventIds":["' + "e".repeat(160) + '"]}]}';
      const z = PB.parseBreakJudgeReply(raw);
      return !({}).polluted && z.breaks.length === 1
        && z.breaks[0].refId === "safe" && z.breaks[0].label.length <= 80
        && z.breaks[0].eventIds.length === 1 && z.breaks[0].eventIds[0].length <= 120;
    })());
  t("超过上限截断：breaks 最多 8、eventIds 最多 20",
    (() => {
      const arr = [];
      for(let i = 0; i < 20; i++) arr.push({ kind: "event_prevented", refId: "e" + i, label: "x", eventIds: Array.from({ length: 40 }, (_, j) => "id" + j) });
      const z = PB.parseBreakJudgeReply(JSON.stringify({ breaks: arr }));
      return z.breaks.length === 8 && z.breaks[0].eventIds.length === 20;
    })());
}

/* ---------- 3. ruleBreakFallback ---------- */
{
  const r1 = PB.ruleBreakFallback({ node: NODE_707, playerText: "我劝李逵绕开沂岭", reply: "已劝李逵避开沂岭，另寻安顿" });
  t("李逵节点 e707 + 已劝避开沂岭/另寻安顿 → event_prevented e707",
    Array.isArray(r1) && r1.length === 1 && r1[0].kind === "event_prevented"
    && r1[0].refId === "e707" && r1[0].eventIds.indexOf("e707") >= 0
    && r1[0].label.indexOf("<") < 0 && r1[0].label.indexOf(">") < 0, JSON.stringify(r1));
  const r2 = PB.ruleBreakFallback({ node: NODE_707, playerText: "", reply: "山中有虎，小心" });
  t("仅「山中有虎，小心」→ 空（不触发）", Array.isArray(r2) && r2.length === 0, JSON.stringify(r2));
  const r3 = PB.ruleBreakFallback({ node: NODE_707, playerText: "", reply: "李逵被杀" });
  t("「李逵被杀」→ actor_dead 李逵（用 node actor id）",
    r3.length === 1 && r3[0].kind === "actor_dead" && r3[0].refId === "actor-lk"
    && r3[0].label.indexOf("李逵") >= 0, JSON.stringify(r3));
  const r4 = PB.ruleBreakFallback({ node: NODE_707, playerText: "", reply: "李逵，山中有虎，你最好避开" });
  t("纯警告/劝阻（无结果词）不触发", r4.length === 0, JSON.stringify(r4));
  const r5 = PB.ruleBreakFallback({ node: NODE_707, playerText: "", reply: "李逵避开老虎，平安无事" });
  t("明确避开且安然无事 → event_prevented（非 actor_dead）",
    r5.length === 1 && r5[0].kind === "event_prevented" && r5[0].refId === "e707", JSON.stringify(r5));
  const r6 = PB.ruleBreakFallback({ node: NODE_707, playerText: "", reply: "李逵没死，安然无恙" });
  t("明确否定死亡（没死/安然无恙）不误判 actor_dead",
    r6.length === 1 && r6[0].kind === "event_prevented", JSON.stringify(r6));
  const r7 = PB.ruleBreakFallback({ node: NODE_707, playerText: "", reply: "李逵坐下喝了碗酒，问店家生意如何" });
  t("普通对话不触发", r7.length === 0, JSON.stringify(r7));
  t("无节点 / 空回复 / 无节点相关词均返回空数组",
    PB.ruleBreakFallback(null).length === 0
    && PB.ruleBreakFallback({ node: null, reply: "李逵被杀" }).length === 0
    && PB.ruleBreakFallback({ node: NODE_707, reply: "" }).length === 0
    && PB.ruleBreakFallback({ node: NODE_707, reply: "   " }).length === 0
    && PB.ruleBreakFallback({ node: { id: "e999", title: "别的节点", actors: [] }, reply: "已劝某人避开某地，另寻安顿" }).length === 0);
  t("node 仅给 actorIds 无 actors 对象时不会把 id 当名字乱匹配",
    (() => {
      const r = PB.ruleBreakFallback({ node: { id: "e707", title: "回乡", actorIds: ["actor-lk"] }, reply: "已劝李逵避开沂岭，另寻安屯" });
      return Array.isArray(r) && r.length === 0;
    })());
}

/* ---------- 4. 自动入口（纯 VM：plotrun × plotbranch × traverse） ---------- */
function mkStore(){
  const m = {};
  return {
    getItem: k => (k in m ? m[k] : null),
    setItem: (k, v) => { m[k] = String(v); },
    removeItem: k => { delete m[k]; },
    key: i => Object.keys(m)[i] || null,
    get length(){ return Object.keys(m).length; }
  };
}
const NODES = [
  { id: "e707", stageId: "stage-00", title: "李逵回乡遇虎", intent: "李逵回沂岭接母，途中遇虎。",
    actorIds: ["actor-lk"], execution: "foreground", conditions: [], dependsOn: [], constraints: [] },
  { id: "e708", stageId: "stage-00", title: "沂岭余波", intent: "后续因果。",
    actorIds: ["actor-lk"], execution: "background", conditions: [], dependsOn: ["e707"], constraints: [] }
];
const WC = {
  name: "水浒传测试",
  directorDefinitions: [{
    title: "水浒传",
    stages: [{ id: "stage-00", title: "第12幕", description: "李逵回乡。", nodeIds: NODES.map(n => n.id), completion: false }],
    nodes: NODES,
    events: NODES.map(n => Object.assign({}, n)),
    characters: [{ id: "actor-lk", name: "李逵" }, { id: "actor-other", name: "旅人" }],
    coverage: { complete: true, gaps: [] }
  }]
};
function mkPureCtx(){
  const ls = mkStore();
  const ctx = { console, JSON, Math, Date, Promise, localStorage: ls,
    getWorldcard: id => (id === "r1" ? WC : null) };
  ctx.window = ctx; ctx.globalThis = ctx;
  vm.createContext(ctx);
  for(const f of ["rp/escutil.js", "rp/prompt.js", "rp/plotrun.js", "rp/plotbranch.js", "rp/worldtick.js", "rp/worldrules.js", "rp/traverse.js"]){
    vm.runInContext(fs.readFileSync(path.join(WWW, f), "utf8"), ctx, { filename: f });
  }
  return { ctx, ls, T: vm.runInContext("RP_TRAVERSE", ctx), P: ctx.RP_PLOTRUN };
}
function installJudge(ctx, impl, calls){
  ctx.RP_NET = {
    complete: function(cfg, msgs, temp, model, extra){
      calls.push({ cfg: cfg, msgs: msgs, temp: temp, model: model, extra: extra });
      return impl(cfg, msgs, temp, model, extra);
    }
  };
  ctx.LLM = { resolve: function(role){ return { base: "http://judge.local", key: "k", model: "judge-m", role: role }; } };
}
function mkTrav(T, P, directorMode){
  const st = P.start("r1", "stage-00");
  const trav = T.newSession({ mode: "plotline", worldKind: "book", worldId: "r1",
    worldName: "《水浒传》", plotrunId: st.id, directorMode: directorMode || "rewrite" });
  T.syncPlotBranch(trav);
  return { st, trav };
}

(async function main(){
  /* A. 无块 + 规避关键词：P1-j 不再规则直推；轻判定空结果不改状态 */
  {
    const { ctx, T, P } = mkPureCtx();
    const calls = [];
    installJudge(ctx, () => Promise.resolve('{"breaks":[]}'), calls);
    const { st, trav } = mkTrav(T, P, "rewrite");
    const res = ctx.__plotBranchApplyFromReply("已劝李逵避开沂岭，另寻安顿", trav.id, { playerText: "我劝李逵绕开沂岭" });
    const stA = P.load(st.id);
    const jrA = await res.judgePromise;
    t("无块+规避关键词不再规则记录：挂 judgePromise 且分支不激活",
      res.found === false && res.auto === "judge_pending" && res.recorded === 0
      && jrA.auto === "judge_empty" && stA.branch.active === false
      && stA.branch.brokenAnchors.length === 0
      && stA.branch.invalidatedEventIds.length === 0, JSON.stringify(res));
    t("无块时调用轻判定模型且空结果不记录", calls.length === 1);
    t("未分岔时分支 prompt 不注入「原著在此分岔」",
      T.branchPromptFor(trav).indexOf("原著在此分岔") < 0);
    const dup = ctx.__plotBranchApplyFromReply("已劝李逵避开沂岭，另寻安顿", trav.id, { playerText: "我劝李逵绕开沂岭" });
    t("同 node+reply 重复调用不重复判定/不激活分支",
      dup.auto === "duplicate" && dup.recorded === 0 && calls.length === 1
      && P.load(st.id).branch.brokenAnchors.length === 0);
  }

  /* B. 无块 → 异步轻判定 breaks 映射候选 action；有证据才校验通过限跳失效 */
  {
    const { ctx, T, P } = mkPureCtx();
    const calls = [], asyncRes = [];
    installJudge(ctx, () => Promise.resolve(JSON.stringify({ breaks: [
      { kind: "event_prevented", refId: "e707", label: "李逵放弃回乡", eventIds: ["e707"] }
    ] })), calls);
    const { st, trav } = mkTrav(T, P, "rewrite");
    T.addPlotKnowledge(trav, [{
      actorId: "actor-lk", factId: "k-tiger", text: "沂岭有虎",
      tags: ["yiling_tiger"], source: "traveler", confidence: 0.9
    }], {});
    const reply = "李逵脸色煞白，把板斧丢在地上，转身朝山外走去。";
    const res = ctx.__plotBranchApplyFromReply(reply, trav.id, {
      playerText: "我劝他别回乡", onAsyncResult: r => asyncRes.push(r)
    });
    t("无块+规则未命中：立即返回且未阻塞/未先改状态，挂 judgePromise",
      res.found === false && res.auto === "judge_pending" && res.recorded === 0
      && typeof res.judgePromise.then === "function"
      && P.load(st.id).branch.active === false && calls.length === 0);
    const jr = await res.judgePromise;
    const stB = P.load(st.id);
    t("异步轻判定 break 映射简历候选行动校验通过：限跳失效+分支激活",
      jr.auto === "judge" && jr.recorded === 1 && jr.branchBecameActive === true
      && jr.actions && jr.actions.length === 1 && jr.actions[0].type === "avoid_event"
      && stB.branch.active === true && stB.branch.brokenAnchors.length === 1
      && stB.branch.brokenAnchors[0].kind === "event_prevented"
      && stB.branch.brokenAnchors[0].refId === "e707"
      && stB.branch.brokenAnchors[0].nodeId === "e707"
      && stB.branch.invalidatedEventIds.indexOf("e707") >= 0
      && stB.branch.invalidatedEventIds.indexOf("e708") >= 0
      && asyncRes.length === 1 && asyncRes[0].branchBecameActive === true);
    t("轻判定只调用一次，消息含 node/actors，直连无事件/无续写标志",
      calls.length === 1
      && calls[0].msgs.map(m => m.content).join("\n").indexOf("e707") >= 0
      && calls[0].msgs.map(m => m.content).join("\n").indexOf("actor-lk") >= 0
      && calls[0].extra && calls[0].extra._noContinue === true
      && calls[0].extra.tag === "plotbranch-judge"
      && calls[0].extra._pbJudge === true && calls[0].extra.noEvents === true);
    const dup = ctx.__plotBranchApplyFromReply(reply, trav.id, {
      playerText: "我劝他别回乡", onAsyncResult: r => asyncRes.push(r)
    });
    await Promise.resolve();
    t("同 node+reply 不重复判定/记录（轻判定调用数仍为 1）",
      dup.auto === "duplicate" && calls.length === 1
      && P.load(st.id).branch.brokenAnchors.length === 1 && asyncRes.length === 1);
  }

  /* C. 主回复自带非空隐藏块：直接走现有 recordBranchBreak，不触发规则/轻判定 */
  {
    const { ctx, T, P } = mkPureCtx();
    const calls = [];
    installJudge(ctx, () => { calls.push(1); return Promise.resolve('{"breaks":[]}'); }, calls);
    const { st, trav } = mkTrav(T, P, "rewrite");
    const raw = "正文一段\n<!-- <plbranch>{\"breaks\":[{\"kind\":\"actor_dead\",\"refId\":\"actor-lk\",\"label\":\"李逵身亡\",\"eventIds\":[\"e707\"]}]}</plbranch> -->";
    const res = ctx.__plotBranchApplyFromReply(raw, trav.id, { playerText: "我杀了李逵" });
    const stC = P.load(st.id);
    t("有块非空：直接记录 actor_dead 且剥离隐藏块，不触发独立判定",
      res.found === true && res.auto === "model_block" && res.recorded === 1
      && res.text.indexOf("plbranch") < 0 && res.text.indexOf("正文一段") >= 0
      && stC.branch.active === true && stC.branch.brokenAnchors[0].kind === "actor_dead"
      && stC.branch.brokenAnchors[0].refId === "actor-lk" && calls.length === 0);
  }

  /* D. 主回复自带空块：尊重模型判断，哪怕正文命中规则也不补判 */
  {
    const { ctx, T, P } = mkPureCtx();
    const calls = [];
    installJudge(ctx, () => { calls.push(1); return Promise.resolve('{"breaks":[]}'); }, calls);
    const { st, trav } = mkTrav(T, P, "rewrite");
    const raw = "已劝李逵避开沂岭，另寻安顿\n<!-- <plbranch>{\"breaks\":[]}</plbranch> -->";
    const res = ctx.__plotBranchApplyFromReply(raw, trav.id, { playerText: "我劝李逵绕开沂岭" });
    const stD = P.load(st.id);
    t("空块优先：不记录、不补规则/轻判定、状态不变",
      res.found === true && res.auto === "model_block" && res.breaks.length === 0
      && res.recorded === 0 && res.text === "已劝李逵避开沂岭，另寻安顿"
      && stD.branch.active === false && stD.branch.brokenAnchors.length === 0
      && calls.length === 0);
  }

  /* E. 原著档不触发自动判定 */
  {
    const { ctx, T, P } = mkPureCtx();
    const calls = [];
    installJudge(ctx, () => { calls.push(1); return Promise.resolve('{"breaks":[]}'); }, calls);
    const { st, trav } = mkTrav(T, P, "canon");
    const res = ctx.__plotBranchApplyFromReply("已劝李逵避开沂岭，另寻安顿", trav.id, { playerText: "劝" });
    const stE = P.load(st.id);
    t("canon 不触发自动判定/不改状态/不改档",
      res.found === false && res.recorded === 0 && res.auto === ""
      && stE.branch.mode === "canon" && stE.branch.active === false
      && stE.branch.brokenAnchors.length === 0 && calls.length === 0);
  }

  /* F. 坏判定（HTML/非 JSON）不报错、不改变状态 */
  {
    const { ctx, T, P } = mkPureCtx();
    const calls = [];
    installJudge(ctx, () => Promise.resolve("<b>not json</b>"), calls);
    const { st, trav } = mkTrav(T, P, "rewrite");
    const res = ctx.__plotBranchApplyFromReply("李逵沉默良久，没有回答。", trav.id, { playerText: "我看着他" });
    const jr = await res.judgePromise;
    t("坏判定返回空且不改变状态",
      res.auto === "judge_pending" && jr.auto === "judge_empty"
      && jr.recorded === 0 && Array.isArray(jr.errors) && jr.errors.length === 0
      && P.load(st.id).branch.active === false && calls.length === 1);
  }

  /* G. 判定请求失败/抛错不改变状态 */
  {
    const { ctx, T, P } = mkPureCtx();
    const calls = [];
    installJudge(ctx, () => Promise.reject(new Error("network down")), calls);
    const { st, trav } = mkTrav(T, P, "rewrite");
    const res = ctx.__plotBranchApplyFromReply("李逵沉默良久，没有回答。", trav.id, { playerText: "我看着他" });
    const jr = await res.judgePromise;
    t("轻判定失败不抛/不报错/不改变状态",
      jr.auto === "judge_failed" && jr.recorded === 0
      && P.load(st.id).branch.active === false && calls.length === 1);
  }

  /* H. 无模型配置/RP_NET 时不规则直推，也不改变状态 */
  {
    const { ctx, T, P } = mkPureCtx();
    const { st, trav } = mkTrav(T, P, "rewrite");
    const res = ctx.__plotBranchApplyFromReply("李逵沉默良久，没有回答。", trav.id, {});
    const jr = await res.judgePromise;
    t("无模型配置：规则空则不改变状态，judge 返回 unavailable 不抛",
      res.auto === "judge_pending" && jr.auto === "judge_unavailable"
      && jr.recorded === 0 && P.load(st.id).branch.active === false);
    const { st: st2, trav: trav2 } = mkTrav(T, P, "rewrite");
    const res2 = ctx.__plotBranchApplyFromReply("已劝李逵避开沂岭，另寻安顿", trav2.id, {});
    const jr2 = await res2.judgePromise;
    t("无模型配置：规避关键词不再规则兜底记录/不激活分支",
      res2.auto === "judge_pending" && res2.recorded === 0
      && jr2.auto === "judge_unavailable"
      && P.load(st2.id).branch.active === false);
  }

  /* I. prompt 末尾强制契约（含当前节点示例/actors/空块） */
  {
    const { T, P } = mkPureCtx();
    const { trav } = mkTrav(T, P, "rewrite");
    const bp = T.branchPromptFor(trav);
    t("改命档 prompt 末尾强制契约：每轮恰好一个隐藏块/空块/当前节点示例/actor id",
      bp.indexOf("强制契约") >= 0
      && bp.indexOf("每一轮回复都必须在正文最末尾输出恰好一个隐藏块") >= 0
      && bp.indexOf("{\"breaks\":[]}") >= 0
      && bp.indexOf("e707") >= 0 && bp.indexOf("李逵回乡遇虎") >= 0
      && bp.indexOf("actor-lk") >= 0 && bp.indexOf("李逵(actor-lk)") >= 0
      && bp.indexOf("event_prevented 的 refId 用当前节点 id") >= 0
      && bp.indexOf("actor_dead/actor_missing 的 refId 用 actor id") >= 0
      && bp.indexOf("正文不得解释") >= 0);
    t("断点契约位于 prompt 最末尾（主视角铁律之后，且以空块示例收尾）",
      bp.lastIndexOf("断点标注·强制契约") > bp.lastIndexOf("主视角铁律")
      && /<\/plbranch> -->$/.test(bp.trim()));
  }

  /* ---------- 5. 静态/伪 DOM 断言 chat.js 接入点 ---------- */
  {
    t("traverse 源码接入规则兜底+异步轻判定+防循环标志",
      travSrc.indexOf("ruleBreakFallback") >= 0
      && travSrc.indexOf("buildBreakJudgeMessages") >= 0
      && travSrc.indexOf("parseBreakJudgeReply") >= 0
      && travSrc.indexOf("runPlotBranchAutoJudge") >= 0
      && travSrc.indexOf("__pbAutoSeen") >= 0
      && travSrc.indexOf("__pbAutoJudgeInFlight") >= 0
      && travSrc.indexOf("_pbJudge") >= 0 && travSrc.indexOf("noEvents: true") >= 0
      && travSrc.indexOf("__plotBranchApplyFromReply") >= 0);
    t("chat.js 落盘后统一入口接入异步判定与分支提示（不改落盘/渲染主流程）",
      chatSrc.indexOf("__plotBranchApplyFromReply(__pbRawFinal, travId)") >= 0
      && chatSrc.indexOf("__pbOpts") >= 0 && chatSrc.indexOf("onAsyncResult") >= 0
      && chatSrc.indexOf("__pbApplyPendingOpts") >= 0
      && chatSrc.indexOf("playerText: text") >= 0
      && chatSrc.indexOf("branchBecameActive") >= 0
      && chatSrc.indexOf("saveHist(\"nd_travchat_\" + travId, h)") >= 0
      && chatSrc.indexOf("renderChat()") >= 0);
    t("chat.js 接入点未新增内联 onclick/alert 打断",
      !/onclick\s*=/.test(chatSrc) && chatSrc.indexOf("alert(") < 0);

    /* 伪 DOM 整包加载：确认 chat/traverse 共存时全局入口可用，pending opts 生效 */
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
      querySelectorAll: () => [],
      createElement: () => mkEl(),
      addEventListener(){}, removeEventListener(){}
    };
    const DATA = {
      index: [{ run_id: "r1", novel: "水浒传测试", characters: ["李逵"], n_chunks: 1 }],
      runs: { r1: { run_id: "r1", novel: "水浒传测试", worldbook: [], relations: [], profiles: [] } },
      rp_cards: { r1: [] }
    };
    const ctx = { localStorage: ls, document, console,
      alert(){}, confirm(){ return true; }, prompt(){ return null; },
      setTimeout: () => 0, clearTimeout(){}, setInterval: () => 0, clearInterval(){},
      fetch: () => Promise.reject(new Error("no net")), scrollTo(){}, devicePixelRatio: 2,
      navigator: { userAgent: "node" }, TextDecoder, Promise, JSON, Math, Date,
      addEventListener(){}, removeEventListener(){},
      Image: function(){ const el = mkEl(); el.src = ""; return el; },
      getWorldcard: id => (id === "r1" ? WC : null) };
    ctx.window = ctx; ctx.globalThis = ctx; ctx.__DATA__ = DATA; ctx.__WORLDCARD_r1 = WC;
    vm.createContext(ctx);
    const files = ["data.js", "icons.js", "data/char_plots.js", "rp/escutil.js", "rp/prompt.js", "rp/preset.js",
      "rp/persona.js", "rp/memory.js", "rp/tasks.js", "rp/cardwriter.js", "rp/ooc.js", "rp/plotrun.js", "rp/plotbranch.js",
      "rp/worldtick.js", "rp/worldrules.js", "rp/chat.js", "rp/aifill.js", "rp/group.js", "rp/cardexport.js", "rp/cardimport.js", "rp/traverse.js", "rp/traverse2.js",
      ...__APP_FILES(WWW)];
    let loadErr = null, loadAt = "";
    for(const f of files){
      try{ vm.runInContext(fs.readFileSync(path.join(WWW, f), "utf8"), ctx, { filename: f }); }
      catch(e){ loadErr = e; loadAt = f; break; }
    }
    t("伪 DOM 整包加载 chat/traverse 不抛错" + (loadErr ? "（" + loadAt + ":" + loadErr.message + "）" : ""), !loadErr);
    if(!loadErr){
      vm.runInContext("window.__DATA__ = " + JSON.stringify(DATA) + "; INDEX = window.__DATA__.index; window.__WORLDCARD_r1 = __WORLDCARD_r1;", ctx);
      const TUI = vm.runInContext("RP_TRAVERSE", ctx);
      const PUI = vm.runInContext("RP_PLOTRUN", ctx);
      t("伪 DOM：window.__plotBranchApplyFromReply 可用且支持第三参 options",
        typeof ctx.__plotBranchApplyFromReply === "function");
      const st = PUI.start("r1", "stage-00");
      const trav = TUI.newSession({ mode: "plotline", worldKind: "book", worldId: "r1",
        worldName: "《水浒传》", plotrunId: st.id, directorMode: "rewrite" });
      TUI.syncPlotBranch(trav);
      let got = null;
      const res = ctx.__plotBranchApplyFromReply("已劝李逵避开沂岭，另寻安顿", trav.id,
        { playerText: "劝", onAsyncResult: r => { got = r; } });
      t("伪 DOM 入口：无块→不再规则直推记录/不激活分支",
        res.auto === "judge_pending" && res.recorded === 0 && res.branchBecameActive === false
        && PUI.load(st.id).branch.active === false);
      /* pending opts 兼容路径（chat.js 以两参调用 + window.__pbApplyPendingOpts） */
      const st2 = PUI.start("r1", "stage-00");
      const trav2 = TUI.newSession({ mode: "plotline", worldKind: "book", worldId: "r1",
        worldName: "《水浒传》", plotrunId: st2.id, directorMode: "rewrite" });
      TUI.syncPlotBranch(trav2);
      TUI.addPlotKnowledge(trav2, [{
        actorId: "actor-lk", factId: "k-tiger", text: "沂岭有虎",
        tags: ["yiling_tiger"], source: "traveler", confidence: 0.9
      }], {});
      ctx.__pbApplyPendingOpts = { playerText: "劝" };
      const rawAct = "李逵决定避开沂岭。\n<!-- <plact>" + JSON.stringify({ actions: [{
        type: "avoid_event", actorId: "actor-lk", eventId: "e707",
        requires: { factId: "k-tiger", minConfidence: 0.6 }, timeOk: true
      }] }) + "</plact> -->";
      const res2 = ctx.__plotBranchApplyFromReply(rawAct, trav2.id);
      t("伪 DOM 入口：pending opts 两参路径下 plact 行动校验通过并激活分支",
        res2.auto === "model_action" && res2.recorded === 1 && res2.branchBecameActive === true
        && PUI.load(st2.id).branch.active === true
        && PUI.load(st2.id).worldTick.events.e707.status === "invalidated");
    }
  }

  console.log("plotbranch_auto: " + pass + " pass, " + fail + " fail");
  process.exit(fail ? 1 : 0);
})().catch(e => {
  console.error("plotbranch_auto fatal:", e && e.stack || e);
  process.exit(1);
});
