/* Horon P0 借鉴回归：统一事件/门禁结果/审计/通知队列合同 + 浮生三处门禁可解释逆推。
 * 新机制在旧代码上必红（无 RP_RULES / 无 explainAdvance / 无 explainSpoiler / 无 explainSubmit）。
 * 用法: node tests/test_horon_rules.js */
"use strict";
const fs = require("fs"), vm = require("vm"), assert = require("assert");
const WWW = fs.existsSync("assets/www") ? "assets/www" : "www";
let pass = 0, fail = 0;
function ok(name, cond, detail){
  if(cond){ pass++; console.log("  ok " + name); }
  else { fail++; console.log("  FAIL " + name + (detail ? " :: " + detail : "")); }
}
function mkStore(){
  const m = {};
  return { getItem: k => (k in m ? m[k] : null), setItem: (k, v) => { m[k] = String(v); },
    removeItem: k => { delete m[k]; }, clear: () => { for(const k in m) delete m[k]; },
    key: i => Object.keys(m)[i] || null, get length(){ return Object.keys(m).length; }, dump: () => m };
}
function loadRules(store){
  const ctx = { console, JSON, Math, Date, parseInt, isFinite, String, Number, Object, Array };
  ctx.localStorage = store || mkStore();
  ctx.window = ctx; ctx.globalThis = ctx;
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(WWW + "/rp/rules.js", "utf8"), ctx, { filename: "rp/rules.js" });
  return { R: ctx.RP_RULES, ctx, store: ctx.localStorage };
}

(async () => {
  /* ---------- A. RP_RULES 自身合同 ---------- */
  {
    const { R } = loadRules();
    const res = R.result("demo.rule", false, {
      reason: "被挡", missing: ["前置A"], evidence: { x: 1 }, retry: "do_a"
    });
    ok("统一结果形状含 ruleId/reason/missing/evidence/retry",
      res.ok === false && res.ruleId === "demo.rule" && res.status === "blocked" &&
      res.reason === "被挡" && res.missing[0] === "前置A" && res.evidence.x === 1 &&
      res.retry === "do_a" && R.isResult(res));

    const e1 = R.emit("user_message", { text: "你好" }, "s1");
    const e2 = R.emit("tool_call", { name: "x" }, "s1");
    const e3 = R.emit("user_message", { text: "别处" }, "s2");
    ok("事件带 scope/seq/at/payload 且按会话递增",
      e1.scope === "s1" && e1.seq === 1 && e2.seq === 2 && e3.scope === "s2" && e3.seq === 1 &&
      R.events("s1").length === 2 && R.events("s1", 1)[0].type === "tool_call");

    R.touch("r.hit", { title: "命中规则" });
    R.note("r.hit", "blocked", { reason: "no" });
    R.note("r.hit", "bypass", { via: "user" });
    const a1 = R.auditOf("r.hit");
    ok("审计记 hit/blocked/bypass",
      a1.hits === 1 && a1.blocked === 1 && a1.bypassed === 1 && a1.lastOutcome === "bypass" &&
      a1.lastDetail && a1.lastDetail.via === "user");
    R.touch("r.never", { title: "从未触发" });
    R.note("r.quiet", "hit", {});
    R.note("r.fail", "error", { error: "boom" });
    for(let i = 0; i < 50; i++) R.note("r.noisy", "hit", {});
    const repNow = R.auditReport(undefined, { staleDays: 30, noisyHits: 50 });
    const later = Date.now() + 31 * 86400000;
    const repLater = R.auditReport(later, { staleDays: 30, noisyHits: 50 });
    ok("审计报告分类 quiet/never/noisy/failing",
      repNow.neverFired.indexOf("r.never") >= 0 && repNow.noisy.indexOf("r.noisy") >= 0 &&
      repNow.failing.indexOf("r.fail") >= 0 && repNow.quiet.length === 0 &&
      repLater.quiet.indexOf("r.quiet") >= 0,
      JSON.stringify({ now: repNow, later: { q: repLater.quiet } }));

    const q1 = R.enqueue("chatA", { source: "wiring", ruleId: "w.1", text: "通知一", dedupeKey: "k1" });
    const q1dup = R.enqueue("chatA", { source: "wiring", ruleId: "w.1", text: "通知一", dedupeKey: "k1" });
    const q2 = R.enqueue("chatA", { source: "study", ruleId: "s.1", text: "通知二" });
    ok("通知入队 + pending 去重 + 必须有 scope/非空文本",
      q1 && q1.status === "pending" && q1.scope === "chatA" && q1.createdAt > 0 &&
      q1dup && q1dup.deduped === true && q1dup.id === q1.id &&
      R.pending("chatA").length === 2 && R.enqueue("", { text: "x" }) === null &&
      R.enqueue("chatA", { text: "  " }) === null);

    const seen = [];
    let d1 = R.drain("chatA", function(it){
      seen.push(it.text);
      if(it.text === "通知一") throw new Error("surface busy");
      return true;
    });
    ok("消费失败保留 pending 并记 attempts/lastError",
      d1.ok === false && d1.failed === 1 && d1.consumed === 0 && d1.remaining === 2 &&
      seen.length === 1 && R.pending("chatA")[0].attempts === 1 &&
      R.pending("chatA")[0].lastError.indexOf("surface busy") >= 0);
    d1 = R.drain("chatA", function(it){ seen.push(it.text); return true; });
    ok("重试排空按 FIFO 消费并写 consumedAt",
      d1.ok === true && d1.consumed === 2 && d1.remaining === 0 &&
      seen.join("|") === "通知一|通知一|通知二" &&
      R.ack("chatA", q2.id).consumedAt > 0);

    /* 异步消费者失败 -> 保留 pending，随后可重试 */
    const q3 = R.enqueue("chatB", { text: "异步通知" });
    let da = R.drain("chatB", function(){ return Promise.reject(new Error("render fail")); });
    ok("drain 支持异步消费者", da && typeof da.then === "function");
    da = await da;
    ok("异步消费失败不丢通知", da.failed === 1 && R.pending("chatB").length === 1);
    da = await R.drain("chatB", function(){ return Promise.resolve({ ok: true }); });
    ok("异步重试成功后清空", da.ok === true && da.consumed === 1 && R.pending("chatB").length === 0);

    const tok = R.capture("chatC");
    ok("代次 token 初始有效", R.isCurrent(tok) === true);
    R.bumpGeneration("chatC");
    ok("切换会话代次后旧回调失效", R.isCurrent(tok) === false && R.isCurrent(R.capture("chatC")) === true);
  }

  /* ---------- B. 剧情门禁：explainAdvance 纯诊断 + canAdvance 结构化/审计/事件 ---------- */
  {
    const WC = { directorDefinitions: [{
      stages: [{ id: "s0", title: "第一幕", description: "开端", nodeIds: ["e0", "e1"] }],
      nodes: [
        { id: "e0", stageId: "s0", title: "主角上山", intent: "上山", actorIds: [], execution: "background", conditions: [], dependsOn: [], constraints: [] },
        { id: "e1", stageId: "s0", title: "夜袭官军", intent: "官军夜袭", actorIds: [], execution: "foreground", conditions: [{ description: "官军已兵临山下" }], dependsOn: ["e0"], constraints: [] }
      ], characters: [] }] };
    const store = mkStore();
    const ctx = { console, JSON, Math, Date, localStorage: store, getWorldcard: id => id === "wc" ? WC : null };
    ctx.window = ctx; ctx.globalThis = ctx;
    vm.createContext(ctx);
    vm.runInContext(fs.readFileSync(WWW + "/rp/rules.js", "utf8"), ctx);
    vm.runInContext(fs.readFileSync(WWW + "/rp/plotrun.js", "utf8"), ctx);
    const P = ctx.RP_PLOTRUN, R = ctx.RP_RULES;
    const st = P.start("wc", "s0");
    P.completeNode(st, "e0");
    const beforeWait = JSON.stringify(st.waitRounds || null);
    const ex = P.explainAdvance(st, "e1", "今天天气不错", {});
    ok("explainAdvance 返回可解释阻断结果",
      ex.ok === false && ex.ruleId === "plotrun.advance" && ex.status === "blocked" &&
      ex.reason === "waiting" && ex.missing.length >= 1 && ex.retry === "player_action_or_option" &&
      ex.evidence.waited === 1 && ex.evidence.maxWait === P.ADVANCE_MAX_WAIT);
    ok("explainAdvance 无副作用（不改 waitRounds/不落审计/不发事件）",
      JSON.stringify(st.waitRounds || null) === beforeWait &&
      R.auditOf("plotrun.advance") === null && R.events("wc").length === 0);

    const r1 = P.canAdvance(st, "e1", "今天天气不错", {});
    ok("canAdvance 等待返回结构化结果并落审计/事件",
      r1.ok === false && r1.reason === "waiting" && r1.status === "blocked" &&
      r1.missing.length >= 1 && r1.evidence.waited === 1 &&
      R.auditOf("plotrun.advance").blocked === 1 &&
      R.events(st.id).some(e => e.type === "plot_advance_attempt"));
    const r2 = P.canAdvance(st, "e1", "官军已经兵临山下，我拔剑迎战", {});
    ok("命中条件返回 match + matched 证据",
      r2.ok === true && r2.reason === "match" && r2.status === "allowed" &&
      Array.isArray(r2.evidence.matched) && r2.evidence.matched.length > 0 &&
      R.auditOf("plotrun.advance").hits === 2 && R.auditOf("plotrun.advance").blocked === 1);
    const r3 = P.canAdvance(st, "e1", "（点了选项卡）", { fromOption: true });
    ok("选项点击返回 option", r3.ok === true && r3.reason === "option");
    st.waitRounds = {};
    let last = null;
    for(let i = 0; i < P.ADVANCE_MAX_WAIT; i++) last = P.canAdvance(st, "e1", "无关闲聊第" + i + "轮", {});
    ok("强制放行标死锁保险（不是玩家完成）",
      last && last.ok === true && last.reason === "forced" && last.status === "forced" &&
      last.evidence.deadlockGuard === true && /死锁保险/.test(last.evidence.nextAction || ""));
  }

  /* ---------- C. 小助手防剧透门禁：结构化结果/逆推/审计/事件 ---------- */
  {
    const store = mkStore();
    const DATA = {
      index: [{ run_id: "r1", novel: "旧梦怪诞", characters: ["林远"], has_worldcard: true }],
      runs: { r1: { run_id: "r1", novel: "旧梦怪诞", n_chunks: 3, characters: ["林远"],
        outline_md: "# 全书大纲\n结局走向揭晓。",
        foreshadowing: [
          { hook: "铁门之谜", setup_chunk: "ch003", payoff_chunk: "ch020", status: "resolved", characters: ["林远"] },
          { hook: "后段才埋的坑", setup_chunk: "ch009", payoff_chunk: null, status: "open", characters: ["林远"] }
        ] } }
    };
    const WC = { directorDefinitions: [{ stages: [
      { id: "s1", title: "第一幕", description: "开场", nodeIds: ["n1"] },
      { id: "s2", title: "第二幕", description: "绝密梗概", nodeIds: ["n2"] } ],
      nodes: [
        { id: "n1", stageId: "s1", title: "母亲归来", intent: "妈妈回村", actorIds: [], sourceRefs: [] },
        { id: "n2", stageId: "s2", title: "绝密节点", intent: "不能提前知道", actorIds: [], sourceRefs: [] }
      ] }] };
    const ctx = { console, JSON, Math, Date, Promise, RegExp, String, Number, Array, Object,
      localStorage: store, __DATA__: DATA, getWorldcard: () => WC,
      RP_ORIG: {
        availFor: runId => runId === "r1" ? { bookId: "r1", title: "旧梦怪诞" } : null,
        ensure: async () => ({ title: "旧梦怪诞", chapters: [
          { t: "第一章", x: "林远放暑假回村，村口有个圆坑。" },
          { t: "第二章", x: "圆坑变大了。" },
          { t: "第三章", x: "铁门在梦里打开，一切揭晓。" }
        ] })
      } };
    ctx.window = ctx; ctx.globalThis = ctx;
    vm.createContext(ctx);
    vm.runInContext(fs.readFileSync(WWW + "/rp/rules.js", "utf8"), ctx);
    vm.runInContext(fs.readFileSync(WWW + "/rp/assistant.js", "utf8"), ctx);
    const A = ctx.ASSISTANT, R = ctx.RP_RULES;
    const lockCtx = { runId: "r1", spoiler: { stageIdx: 0, chunkMax: 1 } };

    const rd3 = await A._tools.read_original.run({ chapter: 3 }, lockCtx);
    const ar = R.auditOf("spoiler.chapter-boundary");
    ok("read_original 越界被挡并落结构化审计",
      rd3.indexOf("防剧透锁挡住") >= 0 && ar && ar.blocked === 1 &&
      ar.lastDetail && ar.lastDetail.ruleId === "spoiler.chapter-boundary" &&
      ar.lastDetail.retry === "unlock_spoiler" &&
      ar.lastDetail.missing && ar.lastDetail.missing.length === 1 &&
      ar.lastDetail.evidence.chapter === 3 && ar.lastDetail.evidence.allowed === 1);

    const ex3 = A.explainSpoiler(lockCtx, { chapter: 3, runId: "r1", total: 3 });
    const ex1 = A.explainSpoiler(lockCtx, { chapter: 1, runId: "r1", total: 3 });
    ok("explainSpoiler 可逆推章节门且无副作用",
      ex3.ok === false && ex3.ruleId === "spoiler.chapter-boundary" &&
      ex3.missing[0].indexOf("不怕剧透") >= 0 && ex3.retry === "unlock_spoiler" &&
      ex3.evidence.allowed === 1 && ex3.evidence.chapter === 3 &&
      ex1.ok === true && ex1.status === "allowed" &&
      R.auditOf("spoiler.chapter-boundary").blocked === 1);

    const d2 = A._tools.get_stage_detail.run({ stage: 2 }, lockCtx);
    const ol = A._tools.get_outline.run({}, lockCtx);
    await A._tools.search_original.run({ keyword: "铁门" }, lockCtx);
    A._tools.search_foreshadow.run({ keyword: "" }, lockCtx);
    ok("未来幕/大纲/检索/伏笔四道防剧透门都有审计",
      d2.indexOf("防剧透") >= 0 && ol.indexOf("防剧透") >= 0 &&
      R.auditOf("spoiler.stage-boundary").blocked === 1 &&
      R.auditOf("spoiler.outline-lock").blocked === 1 &&
      R.auditOf("spoiler.search-boundary").hits >= 1 &&
      R.auditOf("spoiler.foreshadow-boundary") && R.auditOf("spoiler.foreshadow-boundary").hits >= 1);

    /* 事件分层：user_message / tool_call / tool_result / model_message 同 scope 有序 */
    let script = ['<tool>{"name":"read_original","args":{"chapter":3}}</tool>', "防剧透锁着，不能说。"];
    const callChat = async () => script.shift() || "（脚本用完）";
    await A.chat("读一下第三章", { key: "sk-test", base: "https://llm.test/v1", model: "m" }, callChat, lockCtx, {});
    const evs = R.events("r1");
    const types = evs.map(e => e.type);
    ok("对话与工具事件按层落账",
      types.indexOf("user_message") >= 0 && types.indexOf("tool_call") >= 0 &&
      types.indexOf("tool_result") >= 0 && types.indexOf("model_message") >= 0 &&
      evs.find(e => e.type === "tool_call").payload.name === "read_original");

    /* 用户明说“不怕剧透” -> 记 bypass，解释器改为放行 */
    await A.chat("不怕剧透，全告诉我", { key: "sk-test", base: "https://llm.test/v1", model: "m" },
      async () => "好，全告诉你。", lockCtx, {});
    ok("解锁记 bypass 且 explainSpoiler 随之放行",
      A.isSpoilerUnlocked() === true &&
      R.auditOf("spoiler.chapter-boundary").bypassed >= 1 &&
      R.auditOf("spoiler.stage-boundary").bypassed >= 1 &&
      A.explainSpoiler(lockCtx, { chapter: 3, runId: "r1", total: 3 }).ok === true);
  }

  /* ---------- D. 同修提交门禁：explainSubmit + answer 结构化/审计/事件 ---------- */
  {
    const store = mkStore();
    const ctx = { console, JSON, Math, Date, Promise, setTimeout: () => 0, clearTimeout(){},
      setInterval: () => 0, clearInterval(){}, localStorage: store };
    ctx.window = ctx; ctx.globalThis = ctx;
    vm.createContext(ctx);
    vm.runInContext(fs.readFileSync(WWW + "/rp/rules.js", "utf8"), ctx, { filename: "rp/rules.js" });
    vm.runInContext(fs.readFileSync(WWW + "/rp/study.js", "utf8"), ctx, { filename: "rp/study.js" });
    const E = vm.runInContext("ND_STUDY", ctx), R = ctx.RP_RULES;
    const lessonId = "doe-interaction";
    const NOW = new Date(2026, 2, 7, 12).getTime();

    const exNo = E.explainSubmit(lessonId, "答案", NOW);
    ok("explainSubmit 未开课解释缺口",
      exNo.ok === false && exNo.ruleId === "study.submit.no-session" &&
      exNo.missing.length >= 1 && exNo.retry === "start_lesson");

    const s0 = E.startLesson(lessonId, NOW);
    const exEmpty = E.explainSubmit(lessonId, "   ", NOW);
    ok("explainSubmit 空答案给出缺口且无副作用",
      exEmpty.ok === false && exEmpty.ruleId === "study.submit.empty" &&
      exEmpty.missing[0].indexOf("非空") >= 0 && exEmpty.retry === "write_answer" &&
      R.auditOf("study.submit.empty") === null &&
      E.load().stepIndex === s0.stepIndex);

    const exOk = E.explainSubmit(lessonId, "我的答案", NOW);
    ok("explainSubmit 可提交时给出证据与待判状态",
      exOk.ok === true && exOk.ruleId === "study.submit.accept" &&
      exOk.evidence.lessonId === lessonId && exOk.evidence.stepId &&
      exOk.evidence.pendingJudge === false);

    const rEmpty = await E.answer("   ", NOW + 1);
    ok("answer 空答返回统一阻断结构并落审计",
      rEmpty.ok === false && rEmpty.ruleId === "study.submit.empty" &&
      rEmpty.status === "blocked" && rEmpty.missing[0].indexOf("非空") >= 0 &&
      rEmpty.retry === "write_answer" &&
      R.auditOf("study.submit.empty").blocked === 1);

    const rStale = await E.answer("答案", NOW + 2, { lessonRunId: "old-run" });
    ok("answer 旧课次被 stale 门挡住并带 ruleId",
      rStale.ok === false && rStale.stale === true && rStale.ruleId === "study.submit.stale" &&
      rStale.status === "blocked" && rStale.retry === "restart_submit" &&
      R.auditOf("study.submit.stale").blocked === 1);

    const rWrong = await E.answer("先猜是 0", NOW + 3);
    ok("answer 判错标为 judged 并记规则命中",
      rWrong.ok === false && rWrong.verdict === "wrong" &&
      rWrong.ruleId === "study.submit.judge" && rWrong.status === "judged" &&
      R.auditOf("study.submit.judge").hits >= 1);

    const rOk = await E.answer("-4", NOW + 4);
    ok("answer 正确标 accept 并落 study_submit 事件",
      rOk.ok === true && rOk.ruleId === "study.submit.accept" && rOk.status === "allowed" &&
      R.auditOf("study.submit.accept").hits >= 1 &&
      R.events(lessonId).some(e => e.type === "study_submit" && e.payload.ok === true));

    /* 学完后的 complete 门 */
    const sNow = E.load();
    sNow.completedAt = NOW + 100;
    E.save(sNow);
    const rDone = await E.answer("再答一次", NOW + 5);
    ok("answer 学完后的 complete 门可解释",
      rDone.ok === false && rDone.complete === true && rDone.ruleId === "study.submit.complete" &&
      rDone.status === "blocked" && rDone.retry === "after_card_or_review");
  }

  /* ---------- E. 接线层 state_commit 事件 + index 加载顺序 ---------- */
  {
    const store = mkStore();
    const ctx = { console, JSON, Math, Date, Promise, localStorage: store };
    ctx.window = ctx; ctx.globalThis = ctx;
    vm.createContext(ctx);
    vm.runInContext(fs.readFileSync(WWW + "/rp/rules.js", "utf8"), ctx);
    vm.runInContext(fs.readFileSync(WWW + "/rp/wiring.js", "utf8"), ctx);
    const R = ctx.RP_RULES, W = ctx.RP_WIRING;
    await W.settleReply("没有结构化区块的回复", { runId: "r1", chatId: "c1" });
    const evs = R.events("c1");
    ok("RP_WIRING 结算完成发 state_commit 事件",
      evs.length === 1 && evs[0].type === "state_commit" &&
      evs[0].payload.runId === "r1" && evs[0].payload.committed === false);
    const html = fs.readFileSync(WWW + "/index.html", "utf8");
    const iRules = html.indexOf('src="rp/rules.js"');
    const iPlot = html.indexOf('src="rp/plotrun.js"');
    ok("index.html 在 plotrun 之前静态加载 rp/rules.js", iRules >= 0 && iPlot > iRules);
  }

  console.log(`\nhoron_rules: ${pass} pass, ${fail} fail`);
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e && e.stack || e); process.exit(1); });
