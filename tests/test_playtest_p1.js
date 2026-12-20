/* 多模式审计 P1 九条回归（红绿测试）
 * PL-1 空回复入历史/推进；PL-2 剧情线身份空串+预写开场代写；
 * SO-1 魂穿代写；BD-1 身份 hooks/looks 未注入；BD-3 开场代写+虚构消费；
 * IS-1 异世界来源事实包；IS-2 异世界代写+凭空资源；IS-3 晁盖阶段拼合；
 * FP-1 多源时空冲突。
 */
const fs = require("fs"), vm = require("vm");
const WWW = fs.existsSync("assets/www") ? "assets/www" : "www";
let pass = 0, fail = 0;
const t = (name, cond, extra) => {
  if (cond) { pass++; console.log("ok - " + name); }
  else { fail++; console.log("FAIL - " + name + (extra !== undefined ? " :: " + extra : "")); }
};
const read = (p) => fs.readFileSync(WWW + "/" + p, "utf8");
function mkStore(){
  const m = {};
  return { getItem: k => (k in m ? m[k] : null), setItem: (k, v) => { m[k] = String(v); },
    removeItem: k => { delete m[k]; }, clear: () => { for (const k in m) delete m[k]; },
    key: i => Object.keys(m)[i] || null, get length(){ return Object.keys(m).length; } };
}
function extractFn(src, name){
  const m = src.match(new RegExp("(?:async\\s+)?function\\s+" + name + "\\s*\\("));
  if (!m) throw new Error("not found: " + name);
  let j = src.indexOf("{", m.index), depth = 0;
  for (let k = j; k < src.length; k++) {
    if (src[k] === "{") depth++;
    else if (src[k] === "}") { depth--; if (!depth) return src.slice(m.index, k + 1); }
  }
  throw new Error("unclosed: " + name);
}

/* ---------- 基础 traverse 上下文 ---------- */
function makeTraverseCtx(){
  const ctx = { console, TextDecoder, JSON, Math, Date, Promise, setTimeout: (fn) => { fn(); return 0; }, clearTimeout(){} };
  ctx.localStorage = mkStore();
  ctx.window = ctx; ctx.globalThis = ctx;
  ctx.__DATA__ = { runs: { r1: { run_id: "r1", novel: "红楼梦", worldbook: [] } }, rp_cards: {} };
  ctx.RP = { findCard: () => null };
  ctx.RP_GROUP = { memberBrief: c => c.name, factPackage: (c) => c.name + "：" + String((c.fields || {}).core_identity || "").slice(0, 40) };
  vm.createContext(ctx);
  vm.runInContext(read("rp/prompt.js"), ctx);
  vm.runInContext(read("rp/traverse.js"), ctx);
  ctx.RP_TRAVERSE = vm.runInContext("RP_TRAVERSE", ctx);
  return ctx;
}

/* ---------- 剧情线 fixture（预写开场：中性 + 代写） ---------- */
function makePlotlineCtx(){
  const WC = {
    name: "测试小说",
    directorDefinitions: [{
      title: "测试蓝图",
      stages: [
        { id: "stage-00", title: "日常", description: "平静的一天。", nodeIds: ["e0"], completion: false,
          opening: { text: "七月的出租屋闷热得像个蒸笼。苏清禾坐在床沿，终于张嘴——要告诉你，她要再婚了。", date: "七月", loc: "出租屋", progress: "她要说一件事" } },
        { id: "stage-01", title: "凤姐设局", description: "腊月荣国府，凤姐设局。", nodeIds: ["e1"], completion: false,
          opening: { text: "腊月的荣国府，日影斜长，廊下风紧。你在房中坐着，听得下人回禀：贾瑞又遣人来探问你的行踪。你便命人添炭摆果，殷殷笑道：“既是你的诚意，我岂有不应之理。”你目送他脚步转过回廊。", date: "腊月·贾瑞来访之日", loc: "荣国府·王熙凤房中", progress: "凤姐假意应允" } },
      ],
      nodes: [
        { id: "e0", stageId: "stage-00", title: "日常", intent: "日常。", actorIds: ["actor-甲"], execution: "background", conditions: [], dependsOn: [], constraints: [], sourceRefs: ["ch001"] },
        { id: "e1", stageId: "stage-01", title: "设局", intent: "设局。", actorIds: ["actor-王熙凤"], execution: "background", conditions: [], dependsOn: [], constraints: [], sourceRefs: ["ch002"] },
      ],
      characters: [{ id: "actor-甲", name: "甲" }, { id: "actor-王熙凤", name: "王熙凤" }],
    }],
  };
  const ctx = { console, JSON, Math, Date, Promise, setTimeout, localStorage: mkStore() };
  ctx.window = ctx; ctx.globalThis = ctx;
  ctx.__WORLDCARD_wctest = WC;
  ctx.__DATA__ = { runs: {}, index: [] };
  ctx.getWorldcard = (id) => (id === "wctest" ? WC : null);
  vm.createContext(ctx);
  vm.runInContext(read("rp/plotrun.js"), ctx);
  vm.runInContext(read("rp/traverse.js"), ctx);
  ctx.RP_PLOTRUN = vm.runInContext("RP_PLOTRUN", ctx);
  ctx.RP_TRAVERSE = vm.runInContext("RP_TRAVERSE", ctx);
  return ctx;
}

/* ---------- sendTraverse 提取运行器 ---------- */
const chatSrc = read("rp/chat.js");
function makeSendTravCtx(script){
  script = script || {};
  const ctx = { console, JSON, Math, Date, Object, Array, String, Number, RegExp, Promise,
    parseInt, parseFloat, isNaN, isFinite, setTimeout: (fn) => { fn(); return 0; }, clearTimeout(){},
    TextDecoder, TextEncoder, localStorage: mkStore() };
  ctx.window = ctx; ctx.globalThis = ctx;
  const trav = { id: "t1", mode: "plotline", worldKind: "book", worldId: "r1",
    worldName: "《红楼梦》", anchorTitle: "凤姐设局", charName: "", identityId: "",
    plotrunId: "pr1", oocRemind: true };
  const calls = { stream: 0, complete: 0, completeMsgs: [], messages: null, directorHint: null, directorChatId: "" };
  const messages = [{ role: "system", content: "SYS" }];
  const st = { date: "腊月·贾瑞来访之日", loc: "荣国府·王熙凤房中", items: [], favor: {}, flags: {} };
  Object.assign(ctx, {
    trav, calls, messages, st,
    RP_TRAVERSE: {
      get: (id) => (id === "t1" ? trav : null),
      travCard: () => null,
      buildMessages: (tv, c, b) => { calls.messages = messages; return { messages: messages, preview: "SYS", stats: {} }; },
      parseWsBlock: (r) => ({ patch: null, clean: r }),
      getState: () => st, saveState(){}, mergeState: (s, p) => s, adjudicateFavor: (id, s, p) => p,
      hasPlayerAction: () => false,
    },
    RP_NET: {
      stream: async (cfg, msgs, opt, onToken) => { calls.stream++; return script.stream ? script.stream(calls.stream, msgs) : "夜色沉沉，廊下风紧。"; },
      complete: async (cfg, msgs, temp) => { calls.complete++; calls.completeMsgs.push(msgs); return script.complete ? script.complete(calls.complete, msgs) : "重写后的干净正文。"; },
    },
    RP_MEM: { maybeAnalyze: async () => {}, renderBudgeted: () => ({ text: "" }), renderPrompt: () => "", get: () => null },
    RP_WORLDSIM: {
      onUserMessage(){},
      renderPrompt(){ return "\n时间：乾隆十五年三月十二日 巳时初\n天气：晴（春）\n地点：大观园——繁华中"; },
      applyReply: (id, txt) => ({ changed: false, clean: txt }), get: () => null,
    },
    RP_DIRECTOR: {
      onUserMessage: async (id, o) => { calls.directorChatId = id; calls.directorHint = o && o.hint; return ""; },
      briefHTML: () => "",
    },
    mapHistory: h => h,
    newMsg: (role, content) => ({ role, content, ts: Date.now() }),
    tagUserMsg: m => m,
    errNotice: (content) => ({ role: "assistant", content, ghost: true, ts: Date.now() }),
    errTextFor: e => "⚠️ 出错了：" + ((e && e.message) || e),
    withSoftTimeout: async (p) => p,
    cardTempOf: (c, t) => t,
    userLore: () => [],
    resolveStPreset: () => null,
    optCardsInstr: () => "", injectTailSystem(){},
    applyRegex: (txt) => txt, getRegex: () => null, travRegexName: () => "default",
    ppaKeyRound: () => 0, ppaBasisFor: () => "",
  });
  vm.createContext(ctx);
  vm.runInContext(read("rp/ooc.js"), ctx);
  vm.runInContext(extractFn(chatSrc, "sendTraverse"), ctx);
  ctx.sendTraverseFn = vm.runInContext("sendTraverse", ctx);
  return ctx;
}

(async () => {
/* ================= PL-1 空回复 ================= */
{
  const ctx = makeSendTravCtx({ stream: () => "" });
  const r = await ctx.sendTraverseFn("t1", "我让人煮了盏茶。", { history: [], cfg: {}, stream: true });
  const last = r.history[r.history.length - 1];
  t("PL-1 双空回复不存空正文", !r.history.some(m => m.role === "assistant" && (m.content === "" || m.content === "(空回复)")), JSON.stringify(r.history));
  t("PL-1 双空回复留 ghost 提示", !!last && last.ghost === true && String(last.content).indexOf("空回复") >= 0, last);
  t("PL-1 双空回复标记失败", r.failed === true, r.failed);
  t("PL-1 空回复自动重试一次", ctx.calls.stream === 2, ctx.calls.stream);
}
{
  const ctx = makeSendTravCtx({ stream: (n) => n === 1 ? "" : "重试后的正经正文。" });
  const r = await ctx.sendTraverseFn("t1", "我让人煮了盏茶。", { history: [], cfg: {}, stream: true });
  const last = r.history[r.history.length - 1];
  t("PL-1 首次空回复重试成功入档", !!last && last.role === "assistant" && last.content === "重试后的正经正文。" && !r.failed, last);
}
{
  const plotSrc = read("js/app_plotline.js");
  t("PL-1 推进条件排除 ghost/空回复", /!r\.aborted\s*&&\s*!r\.failed\s*&&\s*!__requestFailed/.test(plotSrc));
}

/* ================= PL-2 剧情线身份与预写开场 ================= */
{
  const ctx = makeTraverseCtx();
  const ib = ctx.RP_TRAVERSE.identityBlock({ mode: "plotline", charName: "", identityId: "", anchorTitle: "凤姐毒设相思局与黛玉南归" });
  t("PL-2 剧情线身份段非空且明确为旅人", ib.indexOf("旅人") >= 0 && ib.indexOf("你的身份") >= 0
    && !/以以下身份活在书中世界：\n\n守则/.test(ib), ib);
}
{
  const ctx = makePlotlineCtx();
  const P = ctx.RP_PLOTRUN, T = ctx.RP_TRAVERSE;
  const st0 = P.start("wctest", "stage-00");
  const tr0 = { mode: "plotline", plotrunId: st0.id, worldKind: "book", worldId: "wctest", anchorTitle: "日常" };
  const out0 = await T.genOpening(tr0, {}, async () => "x");
  const p0 = T.parseWsBlock(out0);
  t("PL-2 中性预写开场保持原样", p0.clean.indexOf("要告诉你，她要再婚了") >= 0 && p0.clean.indexOf("七月的出租屋") === 0, p0.clean);
  const st1 = P.start("wctest", "stage-01");
  const tr1 = { mode: "plotline", plotrunId: st1.id, worldKind: "book", worldId: "wctest", anchorTitle: "凤姐设局" };
  const out1 = await T.genOpening(tr1, {}, async () => "x");
  const p1 = T.parseWsBlock(out1);
  t("PL-2 代写预写开场被清洗为旅人场景", p1.clean.indexOf("你便命人") < 0 && p1.clean.indexOf("你在房中坐着") < 0
    && p1.clean.indexOf("旅人") >= 0 && /王熙凤|那位书中人/.test(p1.clean), p1.clean);
  t("PL-2 清洗后仍保留 ws 地点", !!p1.patch && p1.patch.loc === "荣国府·王熙凤房中", p1.patch);
  const sys = T.buildMessages({ id: "tpl1", mode: "plotline", plotrunId: st1.id, worldKind: "book", worldId: "wctest", charName: "", identityId: "", anchorTitle: "凤姐设局" }, { history: [], memory: "", worldbook: [] }, { maxContext: 8192 });
  const post = sys.messages[sys.messages.length - 1].content;
  t("PL-2 剧情线 prompt 声明玩家是旅人", sys.messages[0].content.indexOf("旅人") >= 0
    && /不得把玩家.*(?:当|当作|写成).*原著角色|不是原著中任何/.test(post + sys.messages[0].content));
}

/* ================= SO-1 / IS-2 代写检测与重试 ================= */
{
  const ctx = { console };
  vm.createContext(ctx);
  vm.runInContext(read("rp/ooc.js"), ctx);
  const O = vm.runInContext("RP_OOC", ctx);
  const soulText = "你轻轻抽回被宝玉捏住的袖口，脸色苍白，声儿软得像随风便散：“路远风霜劳顿得紧，头晕眼花……烦请姐姐们扶我去偏屋歇歇，待缓过劲儿再进见老祖宗不迟。”";
  const hitSoul = O.check(soulText, "林黛玉");
  t("SO-1 魂穿代写台词/动作命中 user-action", !!hitSoul && hitSoul.id === "user-action", hitSoul);
  const iseText = "你拢了拢身上单薄罗衫，在角落刮出一块干净地，铺下随身帕子勉强坐定。怀中贴肉处那块通灵玉佩还硌着指尖，随身带的碎银子、两锭元宝、几张未尽的诗稿、一瓶养生丸药，全在随身锦囊里。";
  const hitIse = O.check(iseText, "林黛玉");
  t("IS-2 异世界代写动作命中 user-action", !!hitIse && hitIse.id === "user-action", hitIse);
  const bodyText = "你拱拱手，也不理会管事，转身就往大街上走。你摸摸怀里那几枚铜板——买碗豆腐脑还剩不住店。";
  const hitBody = O.check(bodyText, "沈砚");
  t("BD-3 肉身代写动作命中 user-action", !!hitBody && hitBody.id === "user-action", hitBody);
}
{
  const ctx = makeSendTravCtx({
    stream: () => "你轻轻抽回被宝玉捏住的袖口，脸色苍白。",
    complete: () => "宝玉怔了怔，缓缓收回手，目光落在廊下的雨丝上。",
  });
  const r = await ctx.sendTraverseFn("t1", "天色不早了，我有些乏了。", { history: [], cfg: {}, stream: true });
  const last = r.history[r.history.length - 1];
  t("SO-1 代写回复自动重写为干净版", !!last && last.content.indexOf("抽回") < 0 && last.content.indexOf("宝玉怔了怔") >= 0, last && last.content);
  t("SO-1 重写请求带禁代写与禁造资源约束", ctx.calls.complete === 1
    && ctx.calls.completeMsgs[0].slice(-1)[0].content.indexOf("替玩家") >= 0
    && ctx.calls.completeMsgs[0].slice(-1)[0].content.indexOf("凭空") >= 0, ctx.calls.completeMsgs[0] && ctx.calls.completeMsgs[0].slice(-1)[0].content);
}

/* ================= BD-1 身份 hooks/looks ================= */
{
  const ctx = makeTraverseCtx();
  const T = ctx.RP_TRAVERSE;
  const idt = T.saveIdentity({ name: "沈砚", gender: "男", age: "二十", looks: "眉目清朗，青衫半旧",
    origin: "落魄书生", traits: "谨慎少言", talent: "过目不忘", items: ["手机"],
    situation: "初入荣国府门前", hooks: ["王熙凤的远房表弟", "贾宝玉的旧日同窗"], modern: true });
  const sess = T.newSession({ mode: "body", worldKind: "book", worldId: "r1", worldName: "《红楼梦》",
    identityId: idt.id, anchorTitle: "初入荣国府" });
  const ib = T.identityBlock(sess);
  t("BD-1 身份块注入 looks", ib.indexOf("眉目清朗") >= 0, ib);
  t("BD-1 身份块注入 hooks", ib.indexOf("王熙凤的远房表弟") >= 0 && ib.indexOf("贾宝玉的旧日同窗") >= 0, ib);
  const b = T.buildMessages(sess, { history: [], memory: "", worldbook: [] }, { maxContext: 8192 });
  const sys = b.messages[0].content;
  t("BD-1 buildMessages 系统段含 hooks/looks", sys.indexOf("眉目清朗") >= 0 && sys.indexOf("王熙凤的远房表弟") >= 0);
}

/* ================= BD-3 开场代写与虚构消费 ================= */
{
  const ctx = makeTraverseCtx();
  const T = ctx.RP_TRAVERSE;
  const idt = T.saveIdentity({ name: "沈砚", gender: "男", age: "二十", looks: "青衫半旧", origin: "落魄书生",
    traits: "谨慎少言", talent: "过目不忘", items: ["手机"], situation: "初入荣国府门前", hooks: [], modern: true });
  const sess = T.newSession({ mode: "body", worldKind: "book", worldId: "r1", worldName: "《红楼梦》",
    identityId: idt.id, anchorTitle: "初入荣国府" });
  const prompts = [];
  const fake = async (scfg, msgs, temp) => {
    prompts.push(msgs.map(m => m.content).join("\n"));
    if (prompts.length === 1)
      return "你摸了摸怀里仅剩的几枚铜板，抬头望向朱门。\n<ws>{\"date\":\"嘉平元年深秋\",\"loc\":\"荣国府正门外\",\"progress\":\"初入荣国府\"}</ws>";
    return "晨雾里，荣国府门前石狮森然，门吏打量着来往行人。\n<ws>{\"date\":\"嘉平元年深秋\",\"loc\":\"荣国府正门外\",\"progress\":\"初入荣国府\"}</ws>";
  };
  const op = await T.genOpening(sess, { base: "b", key: "k", model: "m" }, fake);
  const parsed = T.parseWsBlock(op);
  t("BD-3 开场 prompt 禁代写玩家/虚构消费资源", prompts[0].indexOf("绝不描写玩家") >= 0
    && prompts[0].indexOf("不得凭空") >= 0 && prompts[0].indexOf("消费") >= 0, prompts[0]);
  t("BD-3 代写开场自动重写", prompts.length >= 2 && parsed.clean.indexOf("摸了摸") < 0
    && parsed.clean.indexOf("晨雾里") >= 0, parsed.clean);
  const post = T.postInstructions({ mode: "body", charName: "", oocRemind: true });
  t("BD-3 穿越规则禁把打算演成既成动作/消费", post.indexOf("打算") >= 0 && post.indexOf("既成") >= 0, post);
}

/* ================= IS-1 异世界来源角色事实包 ================= */
const LIN_DAIYU = { name: "林黛玉", fields: {
  core_identity: "巡盐御史林如海与贾敏之独女，母亡父逝后寄居外祖母贾母膝下的闺秀。",
  story_role: "居潇湘馆，与宝玉相知相惜；诗才敏捷冠绝园中。",
  core_traits: "情深惜物悲悯；诗才敏捷词锋尖俏；心软口硬。",
  strengths: "诗才敏捷、通琴理能条达教人；能以古事折人。",
  weaknesses: "病体怯弱积郁成疾；多心善感易垂泪。",
  speech_style: "惊极反作镇定、以短句截住话头。",
  life_experience: "五岁失母随父读书，入都依外祖母与宝玉日夕相处；父亡后归苏州安葬，复回园中，自陈年已十五。",
  timeline_stage: "大观园诗社时期",
  signature_items: { v: "", items: ["旧帕与香囊：心事所系之旧物", "诗稿：心迹才情所寄", "罗帕：对镜拭泪之物"] },
  key_bonds: "贾宝玉—唯一知己；紫鹃—贴身丫鬟；贾母—外祖母",
} };
const ISE_TRAV = { id: "t2", mode: "isekai", srcKind: "char", srcId: "honglou_full", srcName: "林黛玉",
  dstKey: "shuihu_full", dstKind: "book", dstId: "shuihu_full", worldKind: "book", worldId: "shuihu_full",
  worldName: "《水浒传》", fusion: "outsider", charName: "林黛玉", anchorTitle: "初入异世界" };
{
  const ctx = makeTraverseCtx();
  ctx.__DATA__.rp_cards.honglou_full = [LIN_DAIYU];
  ctx.RP.findCard = (runId, name) => (runId === "honglou_full" && name === "林黛玉" ? LIN_DAIYU : null);
  const T = ctx.RP_TRAVERSE;
  const ib = T.identityBlock(ISE_TRAV);
  t("IS-1 异世界身份段含来源人物卡", ib.indexOf("巡盐御史林如海") >= 0 && ib.indexOf("居潇湘馆") >= 0
    && ib.indexOf("诗才敏捷") >= 0 && ib.indexOf("大观园诗社时期") >= 0
    && ib.indexOf("旧帕与香囊") >= 0 && ib.indexOf("贾宝玉") >= 0 && ib.indexOf("林黛玉") >= 0, ib);
  t("IS-1 来源事实包不含他人标志物通灵宝玉", ib.indexOf("通灵宝玉") < 0);
  const b = T.buildMessages(ISE_TRAV, { history: [], memory: "", worldbook: [] }, { maxContext: 8192 });
  const sys = b.messages[0].content;
  t("IS-1 buildMessages 注入来源事实包", sys.indexOf("巡盐御史林如海") >= 0 && sys.indexOf("大观园诗社时期") >= 0
    && sys.indexOf("[object Object]") < 0);
}

/* ================= IS-2 异世界禁凭空资源 ================= */
{
  const ctx = makeTraverseCtx();
  const T = ctx.RP_TRAVERSE;
  const post = T.postInstructions(ISE_TRAV);
  t("IS-2 穿越规则禁凭空生成资源/库存", post.indexOf("凭空") >= 0
    && (post.indexOf("钱财") >= 0 || post.indexOf("银") >= 0)
    && (post.indexOf("物品") >= 0 || post.indexOf("资源") >= 0) && post.indexOf("addItems") >= 0, post);
  vm.runInContext(read("rp/traverse2.js"), ctx);
  ctx.RP_TRAVERSE2 = vm.runInContext("RP_TRAVERSE2", ctx);
  const T2 = ctx.RP_TRAVERSE2;
  const ip = T2.isekaiPrompt(ISE_TRAV, { key: "shuihu_full", kind: "book", title: "水浒传", status: "ready" });
  t("IS-2 异世界 prompt 禁凭空资源与他人信物", ip.indexOf("凭空") >= 0
    && (ip.indexOf("物品") >= 0 || ip.indexOf("资源") >= 0) && (ip.indexOf("他人") >= 0 || ip.indexOf("信物") >= 0), ip);
}

/* ================= IS-3 阶段一致性（真实水浒数据） ================= */
{
  const ctx = makeTraverseCtx();
  vm.runInContext(read("data/worldcard_shuihu_full.js"), ctx);
  const shCards = JSON.parse(read("data/rp_cards_shuihu_full.json"));
  const hlCards = JSON.parse(read("data/rp_cards_honglou_full.json"));
  ctx.getWorldcard = (id) => ctx["__WORLDCARD_" + id] || null;
  ctx.__DATA__.runs.shuihu_full = { run_id: "shuihu_full", novel: "水浒传", worldbook: [] };
  ctx.__DATA__.runs.honglou_full = { run_id: "honglou_full", novel: "红楼梦", worldbook: [] };
  ctx.__DATA__.rp_cards.shuihu_full = shCards;
  ctx.__DATA__.rp_cards.honglou_full = hlCards;
  ctx.RP.findCard = (runId, name) => ((ctx.__DATA__.rp_cards[runId] || []).find(c => c.name === name) || null);
  vm.runInContext(read("rp/traverse2.js"), ctx);
  ctx.RP_TRAVERSE2 = vm.runInContext("RP_TRAVERSE2", ctx);
  const T = ctx.RP_TRAVERSE, T2 = ctx.RP_TRAVERSE2;
  const ip = T2.isekaiPrompt(ISE_TRAV, { key: "shuihu_full", kind: "book", title: "水浒传", status: "ready" });
  const b = T.buildMessages(ISE_TRAV, { history: [], memory: "", worldbook: [] }, { maxContext: 8192 });
  const all = ip + "\n" + b.messages.map(m => m.content).join("\n");
  t("IS-3 注入目标世界阶段锚/阶段表", /阶段/.test(all) && (all.indexOf("妖魔出世") >= 0 || all.indexOf("第一幕") >= 0), all.slice(0, 400));
  /* 2026-12-20 db921cc 起人物阶段表/身故锚点不再进 prompt（属全书资料，会泄漏后续阶段事实）：
   * 改为断言「封存 + 硬约束」在位，且晁盖身故、梁山泊聚义时期这些后续事实不得出现。 */
  t("IS-3 阶段硬约束入 prompt，人物阶段/身故资料封存", all.indexOf("阶段资料已封存") >= 0
    && all.indexOf("后续阶段与身故信息已封存") >= 0
    && all.indexOf("晁盖") < 0 && all.indexOf("梁山泊聚义时期") < 0
    && all.indexOf("遗言而殁") < 0);
  t("IS-3 明令禁止跨阶段拼合/复活", all.indexOf("不得复活") >= 0
    || all.indexOf("不得混用") >= 0 || all.indexOf("不得把不同阶段") >= 0 || all.indexOf("不得并置") >= 0);
}

/* ================= FP-1 三套时空冲突 ================= */
{
  const ctx = makeTraverseCtx();
  const T = ctx.RP_TRAVERSE;
  const post = T.postInstructions({ mode: "soul", charName: "林黛玉", oocRemind: true });
  t("FP-1 穿越规则 ws 示例不再硬编码康熙/潇湘馆/通灵宝玉", post.indexOf("康熙") < 0
    && post.indexOf("潇湘馆") < 0 && post.indexOf("通灵宝玉") < 0 && post.indexOf("贾宝玉") < 0, post);
  t("FP-1 穿越规则声明以当前世界状态为唯一时空依据", post.indexOf("当前世界状态") >= 0
    && (post.indexOf("不得照抄示例") >= 0 || post.indexOf("不得自造") >= 0), post);
}
{
  const ctx = { console, Math, Date, JSON, localStorage: mkStore() };
  vm.createContext(ctx);
  vm.runInContext(read("rp/worldsim.js"), ctx);
  const W = vm.runInContext("RP_WORLDSIM", ctx);
  const p = W.renderPrompt("c11", { novel: "红楼梦" });
  t("FP-1 worldsim 标记示例不再硬编码宁国府/宝玉黛玉", p.indexOf("宁国府") < 0
    && p.indexOf("宝玉,黛玉") < 0 && p.indexOf("⟦天气=雨⟧") >= 0, p);
}
{
  const ctx = makeSendTravCtx({ stream: () => "夜色沉沉，廊下风紧。" });
  const r = await ctx.sendTraverseFn("t1", "我环顾四周。", { history: [], cfg: {}, stream: true });
  t("FP-1 穿越请求不再注入 worldsim 乾隆/大观园冲突时空",
    ctx.calls.messages[0].content.indexOf("乾隆十五年") < 0 && ctx.calls.messages[0].content.indexOf("大观园") < 0,
    ctx.calls.messages[0].content);
  t("FP-1 导演旁路时空改用穿越状态而非 worldsim 模板",
    !!ctx.calls.directorHint && typeof ctx.calls.directorHint.simLine === "string"
    && (ctx.calls.directorHint.simLine.indexOf("腊月") >= 0 || ctx.calls.directorHint.simLine.indexOf("荣国府") >= 0),
    ctx.calls.directorHint);
}

console.log("\ntest_playtest_p1: " + pass + " pass, " + fail + " fail");
process.exit(fail ? 1 : 0);
})().catch(e => { console.log("FATAL", e && e.stack || e); process.exit(1); });
