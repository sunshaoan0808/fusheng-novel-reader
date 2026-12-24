/* scout1 验收测试：角色所知分层（亲历/听闻/传闻/导演全知）+ 状态字段权限三档（none/read/restricted-write） */
"use strict";
const fs = require("fs");
const vm = require("vm");
const WWW = fs.existsSync("assets/www") ? "assets/www" : "www";

let pass = 0, fail = 0;
function t(name, fn) {
  try {
    if (fn()) { pass++; console.log("ok -", name); }
    else { fail++; console.log("FAIL -", name); }
  } catch (e) {
    fail++; console.log("FAIL -", name, e && e.stack ? e.stack.split("\n")[0] : String(e));
  }
}

function makeEnv(opts) {
  opts = opts || {};
  const store = {};
  const ls = {
    getItem: k => (k in store ? store[k] : null),
    setItem: (k, v) => { store[k] = String(v); },
    removeItem: k => { delete store[k]; },
    key: i => Object.keys(store)[i] || null,
    get length() { return Object.keys(store).length; }
  };
  const ctx = {
    console, localStorage: ls, JSON, Math, Date, Array, Object, String, Number, Boolean, RegExp, Error, Set, Map,
    TextDecoder,
    getRpCfg: () => ({ leanmem: true }),
    __DATA__: { runs: {}, rp_cards: {} }
  };
  ctx.window = ctx;
  ctx.globalThis = ctx;
  vm.createContext(ctx);
  const files = opts.files || [
    "/rp/escutil.js",
    "/rp/scope.js",
    "/rp/adjudicate.js",
    "/rp/vars.js",
    "/rp/memory.js",
    "/rp/lorebook.js",
    "/rp/scheme.js",
    "/rp/plotrun.js",
    "/rp/worldtick.js",
    "/rp/agent_relations.js",
    "/rp/prompt.js",
    "/rp/traverse.js"
  ];
  for (const f of files) {
    vm.runInContext(fs.readFileSync(WWW + f, "utf8"), ctx, { filename: f });
  }
  const mods = {
    A: vm.runInContext("typeof RP_ADJUDICATE !== 'undefined' ? RP_ADJUDICATE : null", ctx),
    V: vm.runInContext("typeof RP_VARS !== 'undefined' ? RP_VARS : null", ctx),
    M: vm.runInContext("typeof RP_MEM !== 'undefined' ? RP_MEM : null", ctx),
    P: vm.runInContext("typeof RP_PROMPT !== 'undefined' ? RP_PROMPT : null", ctx),
    PR: vm.runInContext("typeof RP_PLOTRUN !== 'undefined' ? RP_PLOTRUN : null", ctx),
    WT: vm.runInContext("typeof RP_WORLDTICK !== 'undefined' ? RP_WORLDTICK : null", ctx),
    R: vm.runInContext("typeof AGENT_RELATIONS !== 'undefined' ? AGENT_RELATIONS : null", ctx),
    T: vm.runInContext("typeof RP_TRAVERSE !== 'undefined' ? RP_TRAVERSE : null", ctx)
  };
  return { ctx, store, ls, ...mods };
}

/* ==================== 1. 角色所知分层（亲历 / 听闻 / 传闻 / 导演全知） ==================== */
t("1.1 normalizeKnowledge 识别四档分层并自动把传闻来源降级为 rumor", () => {
  const { M } = makeEnv();
  if (typeof M.normalizeKnowledge !== "function") return false;
  const d = M.normalizeKnowledge({ knowledge: { layer: "direct" } });
  const h = M.normalizeKnowledge({ knowledge: { layer: "heard", source: "茶楼掌柜" } });
  const r1 = M.normalizeKnowledge({ knowledge: { layer: "rumor", source: "坊间" } });
  const r2 = M.normalizeKnowledge({ knowledge: { source: "坊间谣言，未经证实" } });
  const dir = M.normalizeKnowledge({ knowledge: { layer: "director" } });
  const sealed = M.normalizeKnowledge({ knowledge: { sealed: true } });
  return d.layer === "direct" && h.layer === "heard" && h.source === "茶楼掌柜" &&
    r1.layer === "rumor" && r2.layer === "rumor" &&
    dir.layer === "director" && sealed.layer === "director" && sealed.sealed === true;
});

t("1.2 封存后续幕内容不出现在角色 prompt（记忆 + 世界书 + 剧情蓝图），导演视角可见", () => {
  const { M, P } = makeEnv();
  M.save("r1", "林黛玉", {
    migrated3: true, mood: null, short: [], long: "",
    profile3: [
      { id: "p-now", text: "当前幕事实：初入荣国府", knowledge: { layer: "direct", stageIdx: 0 } },
      { id: "p-future", text: "封存后续幕剧透：抄家流放结局", knowledge: { layer: "direct", stageIdx: 2, sealed: true } },
      { id: "p-dir", text: "导演全知秘密：反派幕后主谋是王爷", knowledge: { layer: "director" } }
    ],
    event3: [
      { id: "e-future", topic: "第三幕大劫", state: "全府被抄", knowledge: { stageIdx: 2 } }
    ],
    record3: []
  });
  const wb = [
    { id: "wb-now", title: "荣国府规矩", content: "初进府须拜见贾母。", constant: true, stageIdx: 0 },
    { id: "wb-future", title: "第三幕抄家蓝图", content: "后续幕绝密：御林军夜半查抄荣国府。", constant: true, stageIdx: 2, sealed: true },
    { id: "wb-dir", title: "导演备忘", content: "幕后黑手真实身份为北静王。", constant: true, knowledge: { layer: "director" } }
  ];
  const plotStages = [
    { stageIdx: 0, title: "第一幕·初入贾府", summary: "黛玉初抵荣国府见众人。" },
    { stageIdx: 1, title: "第二幕·元妃省亲", summary: "大观园落成，省亲夜宴。", sealed: true },
    { stageIdx: 2, title: "第三幕·风云骤变", summary: "抄家流放，树倒猢狲散。", sealed: true }
  ];
  const perspective = { world: "r1", worldId: "r1", characterIds: ["林黛玉"], stageIdx: 0, role: "character" };
  const built = P.buildMessages({ name: "林黛玉", fields: { core_identity: "姑苏林氏之女" } }, {
    novel: "红楼梦", runId: "r1", name: "林黛玉", history: [{ role: "user", content: "你好" }],
    worldbook: wb,
    plotStages: plotStages,
    currentStageIdx: 0,
    perspective: perspective,
    memBudgeted: { runId: "r1", name: "林黛玉", novel: "红楼梦", query: "", perspective: perspective }
  }, { maxContext: 8192 });
  const sys = built.messages.filter(m => m.role === "system").map(m => m.content).join("\n");
  const noFuture = !sys.includes("抄家流放") && !sys.includes("御林军夜半查抄") &&
    !sys.includes("元妃省亲") && !sys.includes("第三幕大劫") &&
    !sys.includes("反派幕后主谋") && !sys.includes("北静王");
  const hasNow = sys.includes("初入荣国府") && sys.includes("初进府须拜见贾母");
  const hasDiag = built.lastAssembly && built.lastAssembly.knowledgeFilter &&
    Array.isArray(built.lastAssembly.knowledgeFilter.filtered) &&
    built.lastAssembly.knowledgeFilter.filtered.some(x => x.reason === "sealed-future") &&
    built.lastAssembly.knowledgeFilter.filtered.some(x => x.reason === "director-only");
  const dirOk = M.knowledgeVisible({ knowledge: { layer: "director", sealed: true, stageIdx: 2 } },
    { role: "director", omniscient: true, stageIdx: 0 });
  return noFuture && hasNow && hasDiag && dirOk;
});

t("1.3 配角拿不到主角私密记忆（含无 characterIds 的 private、owner 归属、角色底牌）", () => {
  const { M, P } = makeEnv();
  M.save("r2", "shared_pool", {
    migrated3: true, mood: null, short: [], long: "",
    profile3: [
      { id: "pub", text: "公开信息：今日海棠诗社开社", knowledge: { world: "r2", layer: "direct" } },
      { id: "priv1", text: "主角私密A：林黛玉暗中藏起旧帕", knowledge: { world: "private", characterIds: ["林黛玉"] } },
      { id: "priv2", text: "主角私密B：林黛玉病中写下绝笔诗", knowledge: { world: "private", owner: "林黛玉" } },
      { id: "priv3", text: "无主私密C：不可泄漏的密信内容", knowledge: { world: "private" } },
      { id: "card-secret", text: "贾母底牌：暗中为宝玉另择金玉良缘", knowledge: { secretCard: true, owner: "贾母" } }
    ],
    event3: [],
    record3: [
      { id: "rec-priv", gist: "主角私密记录：深夜焚稿", knowledge: { world: "private", characterIds: ["林黛玉"] } }
    ]
  });
  const sidekickPersp = { world: "r2", worldId: "r2", characterIds: ["紫鹃"], role: "character" };
  const builtSide = P.buildMessages({ name: "紫鹃", fields: { core_identity: "潇湘馆丫鬟" } }, {
    novel: "红楼梦", runId: "r2", name: "紫鹃", history: [{ role: "user", content: "今天怎样" }],
    perspective: sidekickPersp,
    memBudgeted: { runId: "r2", name: "shared_pool", novel: "红楼梦", query: "", perspective: sidekickPersp }
  }, { maxContext: 8192 });
  const sysSide = builtSide.messages.filter(m => m.role === "system").map(m => m.content).join("\n");
  const sideBlocked = sysSide.includes("海棠诗社开社") &&
    !sysSide.includes("暗中藏起旧帕") &&
    !sysSide.includes("绝笔诗") &&
    !sysSide.includes("密信内容") &&
    !sysSide.includes("另择金玉良缘") &&
    !sysSide.includes("深夜焚稿");

  const leadPersp = { world: "r2", worldId: "r2", characterIds: ["林黛玉"], role: "character" };
  const builtLead = P.buildMessages({ name: "林黛玉", fields: { core_identity: "姑苏林氏之女" } }, {
    novel: "红楼梦", runId: "r2", name: "林黛玉", history: [{ role: "user", content: "今天怎样" }],
    perspective: leadPersp,
    memBudgeted: { runId: "r2", name: "shared_pool", novel: "红楼梦", query: "", perspective: leadPersp }
  }, { maxContext: 8192 });
  const sysLead = builtLead.messages.filter(m => m.role === "system").map(m => m.content).join("\n");
  const leadSeesOwnOnly = sysLead.includes("暗中藏起旧帕") &&
    sysLead.includes("绝笔诗") &&
    sysLead.includes("深夜焚稿") &&
    !sysLead.includes("密信内容") &&
    !sysLead.includes("另择金玉良缘");
  return sideBlocked && leadSeesOwnOnly;
});

t("1.4 听闻/传闻事件注入带来源标注，且在合并更新中不升级为亲历", () => {
  const { M, P, WT } = makeEnv();
  M.save("r3", "林黛玉", {
    migrated3: true, mood: null, short: [], long: "",
    profile3: [],
    event3: [
      { id: "ev-direct", topic: "沁芳闸共读", state: "同看西厢记", knowledge: { layer: "direct" } },
      { id: "ev-heard", topic: "北静王赠珠", state: "听说宝玉收了鹡鸰香念珠", knowledge: { layer: "heard", source: "紫鹃转述" } },
      { id: "ev-rumor", topic: "金玉良缘风声", state: "坊间传闻薛家有意议亲", knowledge: { layer: "rumor", source: "婆子闲话" } }
    ],
    record3: []
  });
  const persp = { world: "r3", worldId: "r3", characterIds: ["林黛玉"], role: "character" };
  const built = P.buildMessages({ name: "林黛玉", fields: {} }, {
    novel: "红楼梦", runId: "r3", name: "林黛玉", history: [{ role: "user", content: "近来可好" }],
    perspective: persp,
    plotEvents: [
      { id: "pe-1", text: "薛蟠在城南与人争执", knowledge: { layer: "rumor", source: "街市风声" } },
      { id: "pe-dir", text: "后续反派密谋下毒", knowledge: { layer: "director" } }
    ],
    memBudgeted: { runId: "r3", name: "林黛玉", novel: "红楼梦", query: "", perspective: persp }
  }, { maxContext: 8192 });
  const sys = built.messages.filter(m => m.role === "system").map(m => m.content).join("\n");
  const hasAnnotations = sys.includes("同看西厢记") &&
    sys.includes("听闻") && sys.includes("紫鹃转述") &&
    sys.includes("传闻") && sys.includes("婆子闲话") &&
    sys.includes("街市风声") && !sys.includes("后续反派密谋下毒");

  /* 防升级：mergeKnowledgeLayer 与 worldtick.addKnowledge */
  if (typeof M.mergeKnowledgeLayer !== "function") return false;
  const stayHeard = M.mergeKnowledgeLayer(
    { layer: "heard", source: "紫鹃转述" },
    { source: "再次提及" }
  );
  const stayRumor = M.mergeKnowledgeLayer(
    { layer: "rumor", source: "婆子闲话" },
    { layer: "direct", source: "坊间谣言再次流传" } /* 来源仍为传闻词，绝不升级 */
  );
  const upgraded = M.mergeKnowledgeLayer(
    { layer: "heard", source: "紫鹃转述" },
    { layer: "direct", source: "当场亲眼目击" }
  );

  let ws = WT.normalizeState({ actors: { a_daiyu: { id: "a_daiyu", name: "林黛玉" } } });
  let ar1 = WT.addKnowledge(ws, "a_daiyu", { id: "k1", text: "薛家议亲", source: "rumor" });
  ws = ar1.state;
  let ar2 = WT.addKnowledge(ws, "a_daiyu", { id: "k1", text: "薛家议亲（又听说）", source: "traveler" });
  ws = ar2.state;
  const fAfter = ws.actors.a_daiyu.knowledge.k1;
  const wtPrompt = typeof WT.knowledgePromptFor === "function"
    ? WT.knowledgePromptFor(ws, "a_daiyu") : "";

  return hasAnnotations &&
    stayHeard.layer === "heard" && stayHeard.source === "紫鹃转述" &&
    stayRumor.layer === "rumor" &&
    upgraded.layer === "direct" &&
    fAfter.layer !== "direct" &&
    wtPrompt.includes("薛家议亲") && /听闻|传闻/.test(wtPrompt);
});

t("1.5 剧情线 directorBlock 按角色视角隔离他人图谋底牌且不泄后续幕", () => {
  const { ctx, PR } = makeEnv();
  ctx.window.__WORLDCARD_rplot = {
    directorDefinitions: [{
      stages: [
        { id: "s1", title: "第一幕·初遇", description: "春日晴明" },
        { id: "s2", title: "第二幕·暗算", description: "秋夜下毒谋害主角" }
      ],
      nodes: [
        { id: "n1", stageId: "s1", title: "茶楼偶遇", intent: "林黛玉与贾宝玉初见", actorIds: ["c1", "c2"], execution: "foreground", dependsOn: [] },
        { id: "n2", stageId: "s2", title: "毒酒陷阱", intent: "反派设局毒害主角", actorIds: ["c2"], execution: "foreground", dependsOn: ["n1"] }
      ],
      characters: [{ id: "c1", name: "林黛玉" }, { id: "c2", name: "王熙凤" }]
    }]
  };
  ctx.window.__SCHEMES_rplot = {
    "林黛玉": { goal: "寻得真心知己", drives: ["敏感重情"], milestones: [{ stage: 0, text: "试探宝玉心意" }] },
    "王熙凤": { goal: "独揽府中财权放印子钱", drives: ["贪财狠辣"], milestones: [{ stage: 0, text: "暗中截留月例银子" }, { stage: 1, text: "第二幕黑账东窗事发" }] }
  };
  const st = PR.start("rplot", "s1");
  const blkForDaiyu = PR.directorBlock(st, { perspective: { characterIds: ["林黛玉"], role: "character" } });
  const sealed = typeof PR.sealedFutureStages === "function" ? PR.sealedFutureStages(st) : [];
  return blkForDaiyu.includes("茶楼偶遇") &&
    blkForDaiyu.includes("试探宝玉心意") &&
    !blkForDaiyu.includes("放印子钱") &&
    !blkForDaiyu.includes("暗中截留月例银子") &&
    !blkForDaiyu.includes("毒酒陷阱") &&
    !blkForDaiyu.includes("秋夜下毒") &&
    sealed.length === 1 && sealed[0].id === "s2";
});

/* ==================== 2. 状态字段权限三档（none / read / restricted-write） ==================== */
t("2.1 none 字段绝不进 prompt 且模型写提议被拒并留痕", () => {
  const { A, V } = makeEnv();
  if (typeof A.validateFieldWrite !== "function" || typeof V.filterForPrompt !== "function") return false;
  A.clearAuditLog();
  const vars = {
    角色状态: { 林黛玉: { 好感: 20 } },
    世界状态: { 剧情阶段: { 当前幕: "第一幕" } },
    后续幕蓝图: { 第二幕真相: "幕后黑手是亲舅" },
    反派底牌: "手里捏着伪造遗嘱"
  };
  const filtered = V.filterForPrompt(vars);
  const block = V.formatPromptBlock(vars);
  const wbMacro = V.renderWorldbook([{ title: "状态", content: "{{format_message_variable::stat_data}}" }], vars);
  const hiddenOk = !filtered.visible.后续幕蓝图 && !filtered.visible.反派底牌 &&
    !block.includes("伪造遗嘱") && !block.includes("幕后黑手") &&
    !wbMacro[0].content.includes("伪造遗嘱") && !wbMacro[0].content.includes("幕后黑手") &&
    filtered.hidden.length >= 2;

  const sc = V.scopeKey("r_perm", "林黛玉");
  V.save(sc, vars);
  const reply = '正文。<UpdateVariable><JSONPatch>[{"op":"replace","path":"/反派底牌","value":"已销毁","evidence":"正文"}]</JSONPatch></UpdateVariable>';
  const ar = V.applyReply(reply, { scope: sc, enforcePermissions: true, transcript: "正文。" });
  const after = V.load(sc);
  const audit = A.getAuditLog({ scope: sc });
  return hiddenOk && !ar.changed && after.反派底牌 === "手里捏着伪造遗嘱" &&
    Array.isArray(ar.rejected) && ar.rejected.some(x => x.reason === "permission-none") &&
    audit.some(x => x.decision === "rejected" && x.reason === "permission-none" && x.path === "反派底牌");
});

t("2.2 read 字段可只读注入但模型写提议被拒并留痕", () => {
  const { A, V } = makeEnv();
  if (typeof A.clearAuditLog !== "function") return false;
  A.clearAuditLog();
  const sc = V.scopeKey("r_read", "林黛玉");
  const init = { 世界状态: { 剧情阶段: { 当前幕: "第一幕" } }, 关系阶段: "疏远" };
  V.save(sc, init);
  const block = V.formatPromptBlock(init);
  const reply = '她轻轻一笑。<UpdateVariable><JSONPatch>[{"op":"replace","path":"/关系阶段","value":"倾心","evidence":"她轻轻一笑"},{"op":"replace","path":"/世界状态/剧情阶段/当前幕","value":"终幕","evidence":"她轻轻一笑"}]</JSONPatch></UpdateVariable>';
  const ar = V.applyReply(reply, { scope: sc, enforcePermissions: true, transcript: "她轻轻一笑。" });
  const after = V.load(sc);
  const audit = A.getAuditLog({ scope: sc });
  return block.includes("第一幕") && block.includes("只读") &&
    !ar.changed && after.关系阶段 === "疏远" && after.世界状态.剧情阶段.当前幕 === "第一幕" &&
    ar.rejected.length === 2 &&
    ar.rejected.every(x => x.reason === "permission-readonly") &&
    audit.filter(x => x.reason === "permission-readonly").length === 2;
});

t("2.3 restricted-write 关系数值：越界 / 超单轮幅度 / 无证据 / 伪造证据全拒并留痕；合法有证据通过", () => {
  const { A, V } = makeEnv();
  if (typeof A.clearAuditLog !== "function") return false;
  A.clearAuditLog();
  const sc = V.scopeKey("r_rw", "林黛玉");
  V.save(sc, { 角色状态: { 林黛玉: { 好感: 20, 信任: 98 } } });
  const turnText = "玩家递上一碗热姜汤，林黛玉低声道谢，神色微缓。";

  /* (a) 无证据 -> 拒 */
  const rNoEv = V.applyReply(
    '<UpdateVariable><JSONPatch>[{"op":"delta","path":"/角色状态/林黛玉/好感","value":3}]</JSONPatch></UpdateVariable>',
    { scope: sc, enforcePermissions: true, transcript: turnText }
  );
  /* (b) 伪造证据 -> 拒 */
  const rFakeEv = V.applyReply(
    '<UpdateVariable><JSONPatch>[{"op":"delta","path":"/角色状态/林黛玉/好感","value":3,"evidence":"她当场发誓生死相随"}]</JSONPatch></UpdateVariable>',
    { scope: sc, enforcePermissions: true, transcript: turnText }
  );
  /* (c) 超单轮幅度 (+20 > 5) -> 拒 */
  const rDelta = V.applyReply(
    '<UpdateVariable><JSONPatch>[{"op":"delta","path":"/角色状态/林黛玉/好感","value":20,"evidence":"林黛玉低声道谢"}]</JSONPatch></UpdateVariable>',
    { scope: sc, enforcePermissions: true, transcript: turnText }
  );
  /* (d) 越界 (信任 98 + 4 = 102 > 100) -> 拒 */
  const rRange = V.applyReply(
    '<UpdateVariable><JSONPatch>[{"op":"delta","path":"/角色状态/林黛玉/信任","value":4,"evidence":"林黛玉低声道谢"}]</JSONPatch></UpdateVariable>',
    { scope: sc, enforcePermissions: true, transcript: turnText }
  );
  const mid = V.load(sc);
  const allRejected = !rNoEv.changed && !rFakeEv.changed && !rDelta.changed && !rRange.changed &&
    mid.角色状态.林黛玉.好感 === 20 && mid.角色状态.林黛玉.信任 === 98 &&
    rNoEv.rejected[0].reason === "missing-evidence" &&
    rFakeEv.rejected[0].reason === "fabricated-evidence" &&
    rDelta.rejected[0].reason === "delta-exceeded" &&
    rRange.rejected[0].reason === "out-of-range";

  /* (e) 合法有证据且在幅度/范围内 (+3) -> 通过 */
  const rOk = V.applyReply(
    '<UpdateVariable><JSONPatch>[{"op":"delta","path":"/角色状态/林黛玉/好感","value":3,"evidence":"林黛玉低声道谢"}]</JSONPatch></UpdateVariable>',
    { scope: sc, enforcePermissions: true, transcript: turnText }
  );
  const after = V.load(sc);
  const audit = A.getAuditLog({ scope: sc });
  return allRejected && rOk.changed && after.角色状态.林黛玉.好感 === 23 &&
    audit.filter(x => x.decision === "rejected").length === 4;
});

t("2.4 穿越 adjudicateFavor 与 mergeState 与 AGENT_RELATIONS 权限校验+留痕", () => {
  const { A, T, R } = makeEnv();
  if (typeof A.clearAuditLog !== "function") return false;
  A.clearAuditLog();

  const st = T.defaultState();
  st.favor["贾宝玉"] = 10;
  /* 无证据被拒 */
  const pNoEv = T.adjudicateFavor("tv_perm", st, { favor: { "贾宝玉": 13 } },
    { requireEvidence: true, transcript: "窗外下着小雨。" });
  /* 有效证据通过 */
  const pOk = T.adjudicateFavor("tv_perm", st, { favor: { "贾宝玉": 13 }, evidence: "宝玉替你撑伞" },
    { requireEvidence: true, transcript: "雨中宝玉替你撑伞走过回廊。" });
  /* flags 拦截 none 权限字段 */
  T.mergeState(st, { flags: { sealed_ending: "剧透篡改", blueprint_secret: "hack", safe_flag: "ok" } }, { scope: "trav:tv_perm" });

  /* AGENT_RELATIONS 锁定关系拒绝 + 无证据拒绝 + 合法通过 */
  R.setLock("r_rel", "林黛玉", "贾宝玉", true, "林黛玉");
  const relLocked = typeof R.proposeChange === "function"
    ? R.proposeChange("r_rel", "林黛玉", { a: "林黛玉", b: "贾宝玉", summary: "决裂", evidence: "她冷笑转身" }, { transcript: "她冷笑转身" })
    : null;
  const relNoEv = typeof R.proposeChange === "function"
    ? R.proposeChange("r_rel", "林黛玉", { a: "林黛玉", b: "薛宝钗", summary: "交好" }, { transcript: "二人偶遇" })
    : null;
  const relOk = typeof R.proposeChange === "function"
    ? R.proposeChange("r_rel", "林黛玉", { a: "林黛玉", b: "薛宝钗", summary: "谈诗投契", delta: 3, current: 10, evidence: "二人共论诗稿" }, { transcript: "灯下二人共论诗稿" })
    : null;

  const audit = A.getAuditLog();
  return !("贾宝玉" in (pNoEv.favor || {})) &&
    pOk.favor && pOk.favor["贾宝玉"] === 13 &&
    !("sealed_ending" in st.flags) && !("blueprint_secret" in st.flags) && st.flags.safe_flag === "ok" &&
    relLocked && !relLocked.ok && relLocked.reason === "permission-readonly" &&
    relNoEv && !relNoEv.ok && relNoEv.reason === "missing-evidence" &&
    relOk && relOk.ok &&
    audit.some(x => x.reason === "missing-evidence") &&
    audit.some(x => x.reason === "permission-none") &&
    audit.some(x => x.reason === "permission-readonly");
});

t("2.5 穿越 buildMessages 同样拦截封存后续幕世界书/事件并对听闻/传闻加标注", () => {
  const { ctx, T } = makeEnv();
  ctx.RP = { findCard: () => null };
  ctx.RP_GROUP = { memberBrief: c => c.name };
  ctx.RP_CARDIMPORT = { findById: () => null };
  const trav = { id: "tr_k1", mode: "plotline", worldKind: "book", worldId: "r_tr", worldName: "红楼梦", charName: "林黛玉" };
  const built = T.buildMessages(trav, {
    history: [{ role: "user", content: "问问近况" }],
    currentStageIdx: 0,
    worldbook: [
      { id: "w1", title: "大观园", content: "园中四季花木常青。", constant: true, stageIdx: 0 },
      { id: "w2", title: "后幕封存", content: "第三幕密谋：大观园被抄没。", constant: true, stageIdx: 2, sealed: true },
      { id: "w3", title: "坊间传言", content: "甄家近日似有失势之象。", constant: true, knowledge: { layer: "rumor", source: "茶客议论" } }
    ],
    plotStages: [
      { stageIdx: 0, title: "第一幕", summary: "初入园中" },
      { stageIdx: 1, title: "第二幕", summary: "抄检大观园秘密计划", sealed: true }
    ]
  }, { maxContext: 8192 });
  const sys = built.messages.filter(m => m.role === "system").map(m => m.content).join("\n");
  return sys.includes("园中四季花木常青") &&
    !sys.includes("大观园被抄没") &&
    !sys.includes("抄检大观园秘密计划") &&
    sys.includes("传闻") && sys.includes("茶客议论") &&
    built.knowledgeFilter && built.knowledgeFilter.filtered.length >= 2;
});

t("2.6 UI 诊断接线：app_chat_settings.js 提供所知与权限审计视图与新原因码", () => {
  const src = fs.readFileSync(WWW + "/js/app_chat_settings.js", "utf8");
  return src.includes("sealed-future") &&
    src.includes("director-only") &&
    src.includes("secret-card") &&
    src.includes("promptDiag('knowledge')") &&
    src.includes("getAuditLog");
});

t("2.7 APEX 预渲染块不绕过 perspective 隔离且不吞掉听闻/传闻标注", () => {
  const { M } = makeEnv();
  M.save("r_apex", "pool", {
    migrated3: true, mood: null, short: [], long: "",
    profile3: [], event3: [],
    record3: [
      { id: "r1", gist: "公开记录：清晨浇花", knowledge: { world: "r_apex", layer: "direct" } },
      { id: "r2", gist: "主角私密：藏匿密旨", knowledge: { world: "private", characterIds: ["林黛玉"] } },
      { id: "r3", gist: "听闻记录：王府夜宴", knowledge: { layer: "heard", source: "门房" } }
    ]
  });
  const res = M.renderBudgeted("r_apex", "pool", 1000, {
    apex: { text: "【记录】\n- 主角私密：藏匿密旨\n- 听闻记录：王府夜宴", items: 2 },
    perspective: { world: "r_apex", worldId: "r_apex", characterIds: ["紫鹃"] }
  });
  return res.text.includes("清晨浇花") &&
    !res.text.includes("藏匿密旨") &&
    res.text.includes("听闻") && res.text.includes("门房");
});

t("2.8 UI 真渲染：promptDiag('knowledge') 渲染视角拦截/来源标注/审计留痕并转义 XSS，清空可用", () => {
  const { ctx, A } = makeEnv();
  A.clearAuditLog();
  A.recordAudit({
    scope: "r_ui", channel: "vars", path: "角色状态.林黛玉.好感", access: "restricted-write",
    decision: "rejected", reason: "missing-evidence", detail: "缺少<img src=x onerror=alert(1)>证据",
    current: 10, proposed: 30, finalValue: 10, evidence: ""
  });
  const view = { innerHTML: "" };
  const titleEl = { innerHTML: "" };
  const subEl = { textContent: "" };
  ctx.view = view;
  ctx.titleEl = titleEl;
  ctx.subEl = subEl;
  ctx.CHAT = { name: "林黛玉", runId: "r_ui" };
  ctx.icon = () => "";
  ctx.esc = s => String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  ctx.jq = s => String(s || "");
  ctx.rpToast = () => {};
  ctx.scrollTo = () => {};
  ctx.document = { body: { classList: { remove() {}, add() {} } }, getElementById: () => null };
  ctx.__LAST_PROMPT__ = {
    stats: { maxCtx: 8192, avail: 7000, sysTokens: 500, histTokens: 100, segTokens: {}, droppedSegs: [] },
    assembly: {
      segments: [], worldbookDiagnostics: [], memoryRows: [], historyKeep: [], historyDrop: [],
      knowledgeFilter: {
        perspective: { characterIds: ["林黛玉"], stageIdx: 0 },
        filtered: [{ kind: "plotStage", id: "s2", label: "后续幕#2", reason: "sealed-future" }],
        annotated: [{ kind: "memory", id: "e1", label: "北静王赠珠", layer: "heard", source: "紫鹃转述" }]
      }
    }
  };
  vm.runInContext(fs.readFileSync(WWW + "/js/app_chat_settings.js", "utf8"), ctx, { filename: "js/app_chat_settings.js" });
  ctx.promptDiag("knowledge");
  const html = view.innerHTML;
  const renderedOk = html.includes("林黛玉") &&
    html.includes("第 1 幕") &&
    html.includes("sealed-future") &&
    html.includes("紫鹃转述") &&
    html.includes("missing-evidence") &&
    !html.includes("<img src=x onerror=alert(1)>") &&
    html.includes("&lt;img src=x onerror=alert(1)&gt;");
  ctx.promptDiagClearAudit();
  const clearedOk = A.getAuditLog().length === 0 && view.innerHTML.includes("暂无字段权限校验留痕");
  return renderedOk && clearedOk;
});

console.log("scout1_knowledge_perms:", pass + " pass,", fail + " fail");
process.exit(fail ? 1 : 0);
