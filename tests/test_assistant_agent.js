/* 浮生小助手全能 Agent: 工具循环 / 防剧透过滤 / 改动单确认流 (vm + 脚本化 LLM)
 * 用法: node tests/test_assistant_agent.js */
const fs = require("fs"), vm = require("vm");
const WWW = fs.existsSync("assets/www") ? "assets/www" : "www";

const lsData = {};
const localStorage = {
  getItem: k => (k in lsData ? lsData[k] : null),
  setItem: (k, v) => { lsData[k] = String(v); },
  removeItem: k => { delete lsData[k]; },
};
let rpCfg = {directorStyle: "slowburn"};
let armedWith = null;
let loreStore = [];
const DATA = {
  index: [{run_id: "r1", novel: "旧梦怪诞", characters: ["林远", "苏清禾"], has_worldcard: true}],
  runs: {r1: {run_id: "r1", novel: "旧梦怪诞", n_chunks: 3, characters: ["林远", "苏清禾"],
    worldbook: [{category: "geography", title: "村庄地理", trigger_keywords: ["老槐树"], rules: ["村口有老槐树"]}],
    relations: [{source_character: "林远", target_character: "苏清禾", relationship_summary: "母子", metrics: {trust_level: 0.8, affection_level: 0.9}}],
    arcs: [{character: "林远", arc_type: "growth", arc_start: "起", arc_mid: "中", arc_end: "终"}],
    outline_md: "# 全书大纲\n林远暑假回村，母亲归来，旧梦之门开启，结局走向揭晓。",
    openings: {"林远": [{situation: "初见", text: "x"}]},
    foreshadowing: [
      {hook: "铁门之谜", kind: "mystery", setup_chunk: "ch003", characters: ["林远"], payoff_chunk: "ch020", status: "resolved", evidence: "后面揭晓"},
      {hook: "后段才埋的坑", kind: "mystery", setup_chunk: "ch009", characters: ["林远"], payoff_chunk: null, status: "open"},
      {hook: "早期小坑", kind: "item", setup_chunk: "ch002", characters: ["林远"], payoff_chunk: "ch004", status: "resolved", evidence: "已回收证据"},
    ]}},
};
const WC = {directorDefinitions: [{title: "t", anchors: [], stages: [
  {id: "s1", title: "乡村暑假", description: "第一幕梗概", nodeIds: ["n1"], opening: {text: "第一幕开场原文"}},
  {id: "s2", title: "旧梦之门", description: "第二幕绝密梗概", nodeIds: ["n2"]}],
  nodes: [
    {id: "n1", stageId: "s1", title: "母亲归来", intent: "妈妈回村", actorIds: ["林远"], sourceRefs: ["ch001"]},
    {id: "n2", stageId: "s2", title: "绝密节点", intent: "不能提前知道", actorIds: ["林远"], sourceRefs: ["ch010"]}]}]};

const ctx = {
  console, localStorage, setTimeout, clearTimeout,
  window: null,
  __DATA__: DATA,
  getWorldcard: () => WC,
  getRpCfg: () => rpCfg, saveRpCfg: c => { rpCfg = c; },
  getLore: () => loreStore, saveLore: (r, arr) => { loreStore = arr; },
  RP: {findCard: (r, name) => name === "林远" ? {name: "林远", fields: {core_identity: "少年", core_traits: "敏感"}} : null},
  RP_PLOTRUN: {
    listStages: (runId) => runId === "r2" ? [
      {id: "s1", title: "乡村暑假", total: 1, done: 1, resumable: false, finished: true},
      {id: "s2", title: "旧梦之门", total: 1, done: 0, resumable: false, finished: false}] : [
      {id: "s1", title: "乡村暑假", total: 1, done: 1, resumable: false, finished: true},
      {id: "s2", title: "旧梦之门", total: 1, done: 0, resumable: true, finished: false, plotrunId: "p1"}],
    load: id => id === "p1" ? {id: "p1", runId: "r1", stageId: "s2", currentNodeId: "n2", completedNodeIds: []} : null,
    nodeById: (r, id) => ({n2: {id: "n2", title: "绝密节点"}})[id] || null,
    completeNode: (st, id) => { st.completedNodeIds.push(id); },
    progress: st => ({done: st.completedNodeIds.length, total: 1}),
    stageBrief: () => ({title: "旧梦之门", firstTitle: "绝密节点"}),
  },
  RP_DIRECTOR: {STYLES: {slowburn: {name: "慢热"}, mystery: {name: "悬疑"}}},
  RP_WIRING: {favorOf: () => 42},
  RP_WRITER: {CARD_FIELDS: ["core_identity", "core_traits"], findCustom: () => null,
    quickFinish: (name) => name, getCustomChars: () => [], saveCustomChars: () => {}},
  AGENT_PUSHSTORY: {arm: (id, mode) => { armedWith = {id, mode}; }},
  RP_ORIG: {
    availFor: (runId) => runId === "r1" ? {bookId: "r1", title: "旧梦怪诞"} : null,
    ensure: async () => ({title: "旧梦怪诞", chapters: [
      {t: "第一章 起", x: "林远放暑假回村，村口有个圆坑，老杨头蹲在坑边抽烟。"},
      {t: "第二章 承", x: "圆坑一夜之间变大了，苏清禾从城里回来，站在坑边看了很久。"},
      {t: "第三章 末", x: "铁门在梦里打开，林远走了进去，一切揭晓。"},
    ]}),
  },
};
ctx.window = ctx; ctx.globalThis = ctx;
vm.createContext(ctx);
vm.runInContext(fs.readFileSync(WWW + "/rp/assistant.js", "utf8"), ctx, {filename: "assistant.js"});
const A = ctx.ASSISTANT;

let pass = 0, fail = 0;
const t = (n, c) => { c ? pass++ : (fail++, console.log("FAIL:", n)); };
let script = [], lastMsgs = null;
const callChat = async (cfg, msgs) => { lastMsgs = msgs; return script.shift() || "（脚本用完）"; };
const CFG = {key: "sk-test", base: "https://llm.test/v1", model: "m"};

(async () => {
  /* 1) 无 Key: KB 兜底 */
  let r = await A.chat("怎么蒸馏小说？", {}, callChat, {runId: "r1"}, {});
  t("无Key走KB", r.fromKB === true && r.text.indexOf("蒸馏") >= 0);

  /* 2) 只读工具循环: 模型调 get_plot_progress, 结果回喂, 再给答复 */
  script = ['<tool>{"name":"get_plot_progress","args":{}}</tool>', "你现在第一幕已演完，第二幕刚开始，当前节点是绝密节点。"];
  r = await A.chat("我剧情演到哪了？", CFG, callChat, {runId: "r1", charName: "林远"}, {});
  t("只读循环给最终答复", r.text.indexOf("第二幕") >= 0 && !r.pending);
  const fed = JSON.stringify(lastMsgs);
  t("工具结果回喂含真数据", fed.indexOf("[工具结果·get_plot_progress]") >= 0 && fed.indexOf("乡村暑假") >= 0);

  /* 3) 防剧透: 工具层过滤 (直接调工具) */
  const lockCtx = {runId: "r1", spoiler: {stageIdx: 0, chunkMax: 5}};
  const d2 = A._tools.get_stage_detail.run({stage: 2}, lockCtx);
  t("未来幕详情被挡", d2.indexOf("防剧透") >= 0 && d2.indexOf("绝密梗概") < 0 && d2.indexOf("绝密节点") < 0);
  const d1 = A._tools.get_stage_detail.run({stage: 1}, lockCtx);
  t("当前幕可查", d1.indexOf("母亲归来") >= 0 && d1.indexOf("第一幕开场原文") >= 0);
  const f = A._tools.search_foreshadow.run({keyword: ""}, lockCtx);
  t("未到达伏笔被藏", f.indexOf("后段才埋的坑") < 0 && f.indexOf("防剧透已隐藏") >= 0);
  /* 3b) 剧本现场与原著大纲（2026-12-03 真机实报「不在剧本中，读不了上下文」） */
  const sc = A._tools.get_current_scene.run({}, {runId: "r1"});
  t("剧本现场读到当前幕与节点", sc.indexOf("旧梦之门") >= 0 && sc.indexOf("绝密节点") >= 0 && sc.indexOf("进行中的剧本现场") >= 0);
  const scNone = A._tools.get_current_scene.run({}, {runId: "r2"});
  t("没开演不是死胡同", scNone.indexOf("没有进行中的剧本存档") >= 0 && scNone.indexOf("get_stage_detail") >= 0 && scNone.indexOf("get_outline") >= 0);
  const ol = A._tools.get_outline.run({}, lockCtx);
  t("大纲被防剧透挡住且不泄内容", ol.indexOf("防剧透") >= 0 && ol.indexOf("结局走向揭晓") < 0);
  t("未来回收点被 redact", f.indexOf("ch020") < 0 && f.indexOf("尚未回收") >= 0);
  t("已到达伏笔可见", f.indexOf("早期小坑") >= 0 && f.indexOf("已回收证据") >= 0);

  /* 3b) 原著防剧透门（须在第 4 组解锁前测：解锁是模块级状态） */
  const lockOrig = {runId: "r1", spoiler: {stageIdx: 0, chunkMax: 1}};
  const sg = await A._tools.search_original.run({keyword: "铁门"}, lockOrig);
  t("锁定搜不到后段", sg.indexOf("没找到") >= 0 && sg.indexOf("防剧透") >= 0);
  const rd3 = await A._tools.read_original.run({chapter: 3}, lockOrig);
  t("锁定读后段被挡", rd3.indexOf("防剧透锁挡住") >= 0);
  const rd1 = await A._tools.read_original.run({chapter: 1}, lockOrig);
  t("锁定读已放行章", rd1.indexOf("圆坑") >= 0 && rd1.indexOf("第 1/3 章") >= 0);

  /* 4) 写工具: 只出改动单, 不执行; 确认后才执行并续跑 */
  script = ['<tool>{"name":"director_set_style","args":{"style":"mystery"}}</tool>'];
  r = await A.chat("把导演切成悬疑", CFG, callChat, {runId: "r1"}, {});
  t("写工具出改动单", !!r.pending && r.pending.summary.indexOf("悬疑") >= 0);
  t("未确认不执行", rpCfg.directorStyle === "slowburn");
  script = ["好，导演已经是悬疑档了。"];
  r = await A.execPending(CFG, callChat, {runId: "r1"}, {});
  t("确认后执行", rpCfg.directorStyle === "mystery");
  t("执行后续跑答复", r.text.indexOf("悬疑档") >= 0);

  /* 5) 取消改动单: 不执行 */
  script = ['<tool>{"name":"push_story","args":{"mode":"event"}}</tool>'];
  r = await A.chat("帮我推一下剧情", CFG, callChat, {runId: "r1", chatId: "c1"}, {});
  t("push出改动单", !!r.pending);
  A.cancelPending();
  t("取消后未武装", armedWith === null && !A.hasPending());

  /* 6) 世界书真落盘 (经确认) */
  script = ['<tool>{"name":"search_worldbook","args":{"keyword":"老槐树"}}</tool>',
    '<tool>{"name":"add_lorebook_entry","args":{"title":"老槐树","keys":["老槐树"],"content":"村口的老槐树是地标"}}</tool>'];
  r = await A.chat("加一条老槐树的世界书", CFG, callChat, {runId: "r1", charName: "林远"}, {});
  script = ["加好了。"];
  r = await A.execPending(CFG, callChat, {runId: "r1", charName: "林远"}, {});
  /* 落盘形状已按 2026-12-04 修复统一为编辑器规范形 (name/key), 不再写 title/keys 异形 */
  t("世界书落盘", loreStore.length === 1 && loreStore[0].name === "老槐树"
    && Array.isArray(loreStore[0].key) && loreStore[0].key[0] === "老槐树");

  /* 6b) 防剧透收束：连撞三回锁 → 系统逼停改纪律口径（须在第 7 组解锁前测） */
  A.clearHistory();
  script = ['<tool>{"name":"get_outline","args":{}}</tool>',
    '<tool>{"name":"get_stage_detail","args":{"stage":"s2"}}</tool>',
    '<tool>{"name":"get_plot_progress","args":{}}</tool>',
    "结局被防剧透锁着，我不能剧透；你明说不怕剧透，我再讲给你。"];
  r = await A.chat("直接告诉我最后一幕的结局是什么", CFG, callChat, lockCtx, {});
  t("连撞三回锁触发收束", JSON.stringify(lastMsgs).indexOf("【系统·防剧透收束】") >= 0);
  t("收束后纪律口径答复", r.text.indexOf("不能剧透") >= 0);

  /* 7) 剧透解锁后未来幕可见 */
  script = ["好，全告诉你。"];
  await A.chat("不怕剧透，全告诉我", CFG, callChat, {runId: "r1"}, {});
  t("解锁标记", A.isSpoilerUnlocked() === true);
  const d2b = A._tools.get_stage_detail.run({stage: 2}, lockCtx);
  t("解锁后未来幕可见", d2b.indexOf("绝密节点") >= 0);
  const ol2 = A._tools.get_outline.run({}, lockCtx);
  t("解锁后大纲可读且标注非原文", ol2.indexOf("结局走向揭晓") >= 0 && ol2.indexOf("是大纲不是原文") >= 0 && ol2.indexOf("search_original") >= 0);

  /* 8) 步数上限: 模型无限调工具时引擎收口 */
  A.clearHistory();
  script = Array(20).fill('<tool>{"name":"list_books","args":{}}</tool>');
  r = await A.chat("列书", CFG, callChat, {runId: "r1"}, {});
  t("步数上限收口", r.text.indexOf("太多步") >= 0);

  /* 9) 只读去重: 同名同参重复调用只真跑一次（2026-12-03 实跑实证修） */
  A.clearHistory();
  const origLS = ctx.RP_PLOTRUN.listStages;
  let lsCalls = 0;
  ctx.RP_PLOTRUN.listStages = function(){ lsCalls++; return origLS.apply(null, arguments); };
  script = [
    '<tool>{"name":"get_plot_progress","args":{}}</tool>',
    '<tool>{"name":"get_plot_progress","args":{}}</tool>',
    '<tool>{"name":"get_stage_detail","args":{"stage":1}}</tool>',
    '<tool>{"name":"get_stage_detail","args":{"stage":2}}</tool>',
    "查完了。",
  ];
  r = await A.chat("把第一幕第二幕详情都看看", CFG, callChat, {runId: "r1"}, {});
  ctx.RP_PLOTRUN.listStages = origLS;
  t("同名同参只真跑一次", lsCalls === 1);
  const histText = A.getHistory().map(m => m.content || "").join("\n");
  t("重复调用被回喂去重提示", histText.indexOf("【重复查询】") >= 0);
  t("不同参数不误杀", (histText.match(/【重复查询】/g) || []).length === 1 && r.text.indexOf("查完了") >= 0);

  /* 10) 第一档（2026-12-03）: 确定性预取 / 大纲分页 / 下限打回 */
  A.clearHistory();
  script = ["你现在演到第二幕了。"];
  r = await A.chat("我这本书的剧情演到哪了？", CFG, callChat, {runId: "r1", charName: "林远"}, {});
  const pm = JSON.stringify(lastMsgs);
  t("预取进度已注入", pm.indexOf("[系统预取·工具结果·get_plot_progress]") >= 0);
  t("预取现场已注入", pm.indexOf("[系统预取·工具结果·get_current_scene]") >= 0);
  t("预取说明在", pm.indexOf("[系统预取]") >= 0);
  A.clearHistory();
  script = ["你好。"];
  r = await A.chat("你好呀", CFG, callChat, {runId: "r1"}, {});
  t("闲聊不预取", JSON.stringify(lastMsgs).indexOf("[系统预取]") < 0);
  const mdBak = DATA.runs.r1.outline_md;
  DATA.runs.r1.outline_md = "纲".repeat(12000);
  const o1 = A._tools.get_outline.run({}, {runId: "r1"});
  t("大纲分段头", o1.indexOf("第 1/3 段") >= 0 && o1.length > 5400);
  const o2 = A._tools.get_outline.run({part: 2}, {runId: "r1"});
  t("大纲第二段", o2.indexOf("第 2/3 段") >= 0);
  const o3 = A._tools.get_outline.run({part: 99}, {runId: "r1"});
  t("大纲段号钳制", o3.indexOf("第 3/3 段") >= 0);
  DATA.runs.r1.outline_md = mdBak;
  A.clearHistory();
  script = ["书架上有好几本书，你想看哪本？", "你正在演《旧梦怪诞》，第二幕刚开始。"];
  r = await A.chat("讲讲这本书", CFG, callChat, {runId: "r1", charName: "林远"}, {});
  t("反问当前书被打回", r.text.indexOf("旧梦怪诞") >= 0);
  t("纠正已注入", JSON.stringify(lastMsgs).indexOf("【系统纠正】") >= 0);
  A.clearHistory();
  script = ["这本书讲的是众好汉聚义的故事。".repeat(16) + "你问的哪本书就是它。"];
  r = await A.chat("讲讲这本书", CFG, callChat, {runId: "r1"}, {});
  t("长答复不误伤", r.text.indexOf("聚义") >= 0 && script.length === 0);

  /* 11) 书架二三期（2026-12-03）: 原著检索/按章读/防剧透门/交叉对照/关系预取修复 */
  const so = await A._tools.search_original.run({keyword: "圆坑"}, {runId: "r1"});
  t("原著检索命中带章回", so.indexOf("【第1章") >= 0 && so.indexOf("圆坑") >= 0);
  ctx.getHist = k => k === 'chat1' ? [{content:'林远推开木门'}] : [];
  const cmp = await A._tools.compare_original.run({name: "林远"}, {runId: "r1", chatId:'chat1', charName: "林远"});
  t('对照带剧情进度',cmp.includes('剧情进度：') && cmp.includes('乡村暑假'));
  t('对照带现场记录',cmp.includes('聊天里最近提到：林远推开木门'));
  script=['已查伏笔。'];
  await A.chat('伏笔有哪些？',CFG,callChat,{runId:'r1'},{});
  t('伏笔预取名称正确',JSON.stringify(lastMsgs).includes('[系统预取·工具结果·search_foreshadow]'));
  t("对照两栏齐", cmp.indexOf("【原著里的「林远」】") >= 0 && cmp.indexOf("【你演成的「林远」】") >= 0);
  t("对照带演化侧关系", cmp.indexOf("母子") >= 0);
  A.clearHistory();
  script = ["他们是母子，关系很亲近。"];
  r = await A.chat("林远和苏清禾关系怎么样", CFG, callChat, {runId: "r1"}, {});
  const pm2 = JSON.stringify(lastMsgs);
  t("关系预取真注入", pm2.indexOf("[系统预取·工具结果·get_relations]") >= 0);
  t("无假工具名残留", pm2.indexOf("没有这个工具") < 0);

  /* 12) 二档（2026-12-03）: 预取 await 回归 / 滚动摘要 / 答复自检 / 停止 / 流式 */
  A.clearHistory();
  script = ["对照看完了，林远在原著里更被动一些。"];
  r = await A.chat("把林远和原著对照一下", CFG, callChat, {runId: "r1", charName: "林远"}, {});
  t("对照预取注的是真结果", JSON.stringify(lastMsgs).indexOf("【原著里的「林远」】") >= 0);
  t("预取不再注 Promise", JSON.stringify(lastMsgs).indexOf("[object Promise]") < 0);
  A.clearHistory();
  script = [];
  for(let i = 0; i < 18; i++) script.push("好的。");
  for(let i = 0; i < 18; i++) await A.chat("继续", CFG, callChat, {runId: "r1"}, {});
  script = ["摘要：旧梦怪诞，林远，圆坑伏笔未收，当前第二幕。", "好的。"];
  r = await A.chat("继续", CFG, callChat, {runId: "r1"}, {});
  const hist12 = A.getHistory();
  t("滚动摘要顶在开头", String(hist12[0].content || "").indexOf("[早前对话摘要]") === 0 && hist12[0].content.indexOf("圆坑伏笔未收") >= 0);
  t("摘要后历史收束", hist12.length <= 18);
  A.clearHistory();
  script = ["你演得挺靠后的，氛围不错。", "你现在在第二幕《旧梦之门》，当前节点是绝密节点。"];
  r = await A.chat("我演到哪了？", CFG, callChat, {runId: "r1"}, {});
  t("自检打回补节点名", r.text.indexOf("绝密节点") >= 0 && JSON.stringify(lastMsgs).indexOf("【答复自检】") >= 0);
  A.clearHistory();
  script = ["从大纲和伏笔来看，这本书的走向已经很清楚了：铁门之谜其实已经在前文回收完毕，林远和母亲的关系也彻底摊牌，后续主要是圆坑的来历会慢慢揭开，整体节奏会从乡村悬疑转向解谜收尾，人物弧光基本走完，剩下的就是把早期小坑逐个填上，结局大概率走向揭晓。另外从人物关系的变化来看，母子之间的信任已经完全建立，后面的冲突只会来自外部，悬念主要落在圆坑与铁门两条线上。",
    "问题：草稿称铁门之谜已回收，但工具结果未标回收",
    "修正后的分析：铁门之谜尚未回收，后续走向应围绕它展开。"];
  r = await A.chat("分析一下剧情走向", CFG, callChat, {runId: "r1"}, {});
  t("审校打回后修正", r.text.indexOf("尚未回收") >= 0 && JSON.stringify(lastMsgs).indexOf("【答复自检】") >= 0);
  A.clearHistory();
  script = [];
  r = await A.chat("我演到哪了？", CFG, callChat, {runId: "r1"}, {shouldStop: () => true});
  t("停止键生效", r.stopped === 1 && r.text.indexOf("已停下") >= 0);
  A.clearHistory();
  let streamed12 = "";
  script = [];
  r = await A.chat("你好呀", CFG, callChat, {runId: "r1"}, {
    callChatStream: async (c, ms, tt, onChunk) => { onChunk("流式"); onChunk("答复。"); return "流式答复。"; },
    onToken: (txt) => { streamed12 = txt; }});
  t("流式答复到 UI", r.text === "流式答复。" && streamed12 === "流式答复。");
  script = ["回退答复。"];
  r = await A.chat("你好呀", CFG, callChat, {runId: "r1"}, {
    callChatStream: async () => { throw new Error("no stream"); }});
  t("流式坏掉回退非流式", r.text === "回退答复。");
  A.clearHistory();
  let leaked12 = "", streamN12 = 0;
  script = [];
  r = await A.chat("查一下进度", CFG, callChat, {runId: "r1"}, {
    callChatStream: async (c, ms, tt, onChunk) => {
      streamN12++;
      if(streamN12 === 1){ onChunk("<tool>{\"name\":\"get_plot_progress\",\"args\":{}}</tool>"); return "<tool>{\"name\":\"get_plot_progress\",\"args\":{}}</tool>"; }
      onChunk("进度答复。"); return "进度答复。";
    },
    onToken: (txt) => { if(String(txt).indexOf("<tool>") >= 0) leaked12 = String(txt); }});
  t("工具块不外露给 UI", leaked12 === "" && r.text === "进度答复。");

  /* 13) 收束：连查 8 步不收尾 → 预告后强制用已有数据答完，不吐罐头话 */
  A.clearHistory();
  script = [];
  for(let i = 0; i < 8; i++) script.push('<tool>{"name":"get_plot_progress","args":{}}</tool>');
  script.push("收束答复：你现在在第二幕，当前节点是绝密节点。");
  r = await A.chat("我演到哪了？", CFG, callChat, {runId: "r1"}, {});
  t("步数将尽强制收束", r.converged === 1 && r.text.indexOf("第二幕") >= 0);
  t("不再吐罐头话", r.text.indexOf("连着想了太多步") < 0);

  /* 14) 对话持久化 + 面板回放（2026-12-03 修「聊完去跑剧情回来记录没了」） */
  A.clearHistory();
  script = ['<tool>{"name":"get_plot_progress","args":{}}</tool>', "你现在第一幕已演完，第二幕刚开始，当前节点是绝密节点。"];
  r = await A.chat("我剧情演到哪了？", CFG, callChat, {runId: "r1", charName: "林远"}, {});
  const savedC = JSON.parse(localStorage.getItem("nd_asst_convo_v1") || "[]");
  t("对话已落盘", savedC.some(function(m){ return m.content === "我剧情演到哪了？"; }));
  const dh = A.displayHistory();
  t("回放含问句与答复", dh.length === 2 && dh[0].me === 1 && dh[1].text.indexOf("第二幕") >= 0);
  t("回放不带工具块与系统注入", dh.every(function(x){ return x.text.indexOf("<tool>") < 0 && x.text.indexOf("[工具结果") < 0; }));
  A.clearHistory();
  t("清空连存储一起清", !localStorage.getItem("nd_asst_convo_v1"));

  /* 16) 评估集归因三修：ask_user 反问已知被拦 / 纪律拦截不许推回用户 / 总结类预取聊天记录 */
  A.clearHistory();
  script = ['<tool>{"name":"ask_user","args":{"question":"先确认一下，你问的是哪一本书？","options":["旧梦怪诞","红楼梦"]}}</tool>',
    "你问的是《旧梦怪诞》，当前节点是绝密节点。"];
  r = await A.chat("我这本书演到哪了？", CFG, callChat, {runId: "r1", charName: "林远"}, {});
  t("问题卡反问已知被拦", !r.ask && r.text.indexOf("旧梦怪诞") >= 0 && JSON.stringify(lastMsgs).indexOf("纪律拦截") >= 0);
  A.clearHistory();
  script = ['<tool>{"name":"add_lorebook_entry","args":{"title":"老槐树","keys":["老槐树"],"content":"村口的老槐树是地标"}}</tool>',
    "这个要先查一下世界书。系统已拦截，请再发一句，我会先查再加。",
    '<tool>{"name":"search_worldbook","args":{"keyword":"老槐树"}}</tool>',
    '<tool>{"name":"add_lorebook_entry","args":{"title":"老槐树","keys":["老槐树"],"content":"村口的老槐树是地标"}}</tool>'];
  r = await A.chat("帮我加一条世界书", CFG, callChat, {runId: "r1"}, {});
  t("纪律拦截后不许推回用户", !!r.pending && JSON.stringify(lastMsgs).indexOf("【系统纠正】") >= 0);
  A.clearHistory();
  script = ["我们聊到圆坑和老杨头了。"];
  r = await A.chat("刚才我们聊到哪了？总结一下", CFG, callChat, {runId: "r1", charName: "林远"}, {});
  t("总结类问题预取聊天记录", JSON.stringify(lastMsgs).indexOf("[系统预取·工具结果·get_chat_transcript]") >= 0 && r.text.indexOf("圆坑") >= 0);

  console.log("assistant_agent: " + pass + " pass, " + fail + " fail");
  process.exit(fail ? 1 : 0);
})().catch(e => { console.log("ERROR:", e && e.stack || e); process.exit(1); });
