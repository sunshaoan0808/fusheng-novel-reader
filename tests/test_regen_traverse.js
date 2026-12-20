/* 小助手 chat_regen 认当前会话回归（traverse / 单聊 / 群聊）
 * 根因: commands.js 的 inChat() 只认 CHAT.name，穿越会话 {mode:"traverse",travId}
 * 与群聊 {mode:"group",name:null,members} 都被判成"当前不在聊天里"；且 app_plotline
 * 的 regenMsg 明确拒绝 traverse 模式，穿越/群聊也没有对应引擎重生入口。
 * 修法: inChat 按模式认当前会话；新增 RP.regenerateTraverse / RP.regenerateGroup，
 * regenMsg 按模式分流，均支持 instruction 定向改写并原地替换最后一条 AI 回复。
 */
const fs = require("fs"), vm = require("vm");
const src = p => fs.readFileSync(p, "utf8");
let pass = 0, fail = 0;
const t = (n, c) => { c ? pass++ : (fail++, console.log("FAIL:", n)); };

function extractFn(s, name){
  const m = s.match(new RegExp("(?:async\\s+)?function\\s+" + name + "\\s*\\("));
  if(!m) throw new Error("not found: " + name);
  let j = s.indexOf("{", m.index), depth = 0;
  for(let k = j; k < s.length; k++){
    if(s[k] === "{") depth++;
    else if(s[k] === "}"){ depth--; if(!depth) return s.slice(m.index, k + 1); }
  }
  throw new Error("unclosed: " + name);
}

(async()=>{
  /* ---------- 1. 命令层：inChat 认三种会话 ---------- */
  const c = { console, CHAT: {mode: "traverse", travId: "t1"},
    regenMsg: async x => { c.seen = x; return true; },
    chatHistKey: () => "nd_travchat_t1",
    getHist: () => [{role: "assistant", content: "新正文"}],
    localStorage: {getItem: () => null, setItem(){}, removeItem(){}} };
  c.window = c;
  vm.createContext(c);
  vm.runInContext(src("www/rp/commands.js"), c);
  const cmd = c.RP_COMMANDS.list().find(x => x.id === "chat_regen");
  let out = await cmd.run({instruction: "按思路改"});
  t("穿越模式 chat_regen 不报不在聊天里", typeof out === "string" && out.indexOf("当前不在聊天里") < 0);
  t("穿越模式透传改写思路并报成功", c.seen === "按思路改" && out.indexOf("已重生") >= 0);

  c.CHAT = {mode: "group", runId: "r1", name: null, members: ["甲", "乙"]};
  c.seen = "";
  out = await cmd.run({instruction: "群聊改"});
  t("群聊模式 chat_regen 不报不在聊天里", out.indexOf("当前不在聊天里") < 0 && c.seen === "群聊改");

  c.CHAT = {mode: "single", runId: "r1", name: "甲"};
  out = await cmd.run({});
  t("单聊仍可用", out.indexOf("当前不在聊天里") < 0);

  c.CHAT = {mode: "single", runId: null, name: null};
  out = await cmd.run({});
  t("真不在聊天里仍报错", out.indexOf("当前不在聊天里") >= 0);

  /* ---------- 2. app_plotline regenMsg 按模式分流 ---------- */
  const app = src("www/js/app_plotline.js");
  const regenSrc = app.slice(app.indexOf("window.regenMsg ="), app.indexOf("/* 指定位置重生"));
  async function runHost(mode){
    const state = {h: [{role: "user", content: "邀她同行"}, {role: "assistant", content: "旧回复", speaker: "林黛玉"}], call: null};
    const ctx = {console, STREAMING: false, document: {getElementById: () => null},
      CHAT: mode === "traverse" ? {mode: "traverse", travId: "t1"} :
            mode === "group" ? {mode: "group", runId: "r1", name: null, members: ["林黛玉", "薛宝钗"]} :
            {mode: "single", runId: "r1", name: "林黛玉"},
      getCfg: () => ({}), getRpCfg: () => ({}), chatHistKey: () => "k",
      getHist: () => state.h, saveHist: (k, h) => { state.h = h; },
      getChatOpt: () => ({}), setStreaming: () => {}, streamSignal: () => ({}),
      getChapterIdx: () => 0, diceInstrFor: () => "", activePlotOutline: () => "",
      scenarioInstr: () => "", getSceneText: () => "", resolveStPreset: () => "",
      streamToken: () => {}, achvUnlock: () => {}, rpToast: () => {}, renderChat: () => {},
      RP: {
        regenerate: async (r, n, o) => { state.call = {fn: "regenerate", r, n, o}; o.history[1].content = "单聊新"; return {history: o.history}; },
        regenerateTraverse: async (id, o) => { state.call = {fn: "regenerateTraverse", id, o}; o.history[1].content = "穿越新"; return {history: o.history}; },
        regenerateGroup: async (r, ms, sp, o) => { state.call = {fn: "regenerateGroup", r, ms, sp, o}; o.history[1].content = "群聊新"; return {history: o.history}; },
      }};
    ctx.window = ctx;
    vm.createContext(ctx);
    vm.runInContext(regenSrc, ctx);
    const ok = await ctx.regenMsg("拒绝邀约");
    return {state, ok};
  }
  const tr = await runHost("traverse");
  t("穿越 regenMsg 走 regenerateTraverse", tr.ok === true && tr.state.call && tr.state.call.fn === "regenerateTraverse" && tr.state.call.id === "t1");
  t("穿越 regenMsg 透传改写思路", tr.state.call && tr.state.call.o.rewriteInstruction === "拒绝邀约");
  t("穿越 regenMsg 原地替换最后一条", tr.state.h.length === 2 && tr.state.h[1].content === "穿越新");
  const gr = await runHost("group");
  t("群聊 regenMsg 走 regenerateGroup 且带发言人", gr.ok === true && gr.state.call && gr.state.call.fn === "regenerateGroup" &&
    gr.state.call.sp === "林黛玉" && gr.state.call.o.rewriteInstruction === "拒绝邀约");
  const sg = await runHost("single");
  t("单聊 regenMsg 仍走 regenerate", sg.ok === true && sg.state.call && sg.state.call.fn === "regenerate");

  /* ---------- 3. 穿越引擎：真实 sendTraverse + regenerateTraverse ---------- */
  const chatSrc = src("www/rp/chat.js");
  const trav = {id: "t1", mode: "soul", worldKind: "book", worldId: "r1",
    worldName: "清安录", anchorTitle: "北桥", charName: "凌清寒"};
  let captured = null, sent = null, reply = "她婉拒邀约，独自拆开密信。";
  const e = {console, localStorage: {getItem: () => null, setItem(){}, removeItem(){}},
    RP_TRAVERSE: {
      get: id => id === "t1" ? trav : null,
      travCard: () => null,
      buildMessages: (tv, cfg, b) => { captured = cfg; return {messages: [{role: "system", content: ""}, ...(cfg.history || [])], preview: "", stats: {}}; },
      parseWsBlock: t2 => ({patch: null, clean: t2}),
      getState: () => ({}), saveState(){}, mergeState: s => s,
    },
    RP_NET: {stream: async (cfg, ms) => { sent = ms; return reply; }, complete: async () => reply},
    RP_MEM: {maybeAnalyze: async () => {}, renderBudgeted: () => ({text: ""}), renderPrompt: () => "", get: () => ({})},
    RP_TASKS: {renderPrompt: () => ""}, userLore: () => [], mapHistory: h => h,
    newMsg: (role, content) => ({role, content, ts: Date.now()}),
    tagUserMsg: m => m, applyRegex: r => r, getRegex: () => [], travRegexName: () => "",
    cardTempOf: (c, t2) => t2,
  };
  vm.createContext(e);
  vm.runInContext(extractFn(chatSrc, "sendTraverse"), e);
  vm.runInContext(extractFn(chatSrc, "regenerateTraverse"), e);
  const regenerateTraverse = vm.runInContext("regenerateTraverse", e);

  const hist = [{role: "user", content: "去北桥赴约"}, {role: "assistant", content: "OLD_REPLY_MARKER"}];
  const r1 = await regenerateTraverse("t1", {history: hist, cfg: {}, stream: true, rewriteInstruction: "让她拒绝邀约", onToken(){}, onSystem(){}});
  const joined = (sent || []).map(m => String(m.content || "")).join("\n");
  t("穿越重生 prompt 含改写思路", joined.indexOf("让她拒绝邀约") >= 0);
  t("穿越重生 prompt 不含旧 AI 回复", joined.indexOf("OLD_REPLY_MARKER") < 0);
  t("穿越重生不重复追加用户消息", hist.length === 2 && hist[0].content === "去北桥赴约");
  t("穿越重生原地替换最后一条 AI 回复", hist[1].content === "她婉拒邀约，独自拆开密信。" && r1 && r1.history === hist);
  t("穿越重生保留旧回复为候选", Array.isArray(hist[1].candidates) && hist[1].candidates[0] === "OLD_REPLY_MARKER" && hist[1].candidates[hist[1].ci] === reply);

  e.RP_NET.stream = async () => { throw new Error("离线"); };
  let rejected = false;
  try{ await regenerateTraverse("t1", {history: hist, cfg: {}, stream: true, rewriteInstruction: "再改"}); }catch(x){ rejected = true; }
  t("穿越重生请求失败抛错且原回复保留", rejected && hist[1].content === reply);

  e.RP_NET.stream = async () => reply;
  rejected = false;
  try{ await regenerateTraverse("t1", {history: hist, cfg: {}, stream: true, rewriteInstruction: "再改"}); }catch(x){ rejected = true; }
  t("穿越重生返回与旧回复相同不报成功", rejected && hist[1].content === reply);

  e.RP_NET.stream = async () => "   ";
  rejected = false;
  try{ await regenerateTraverse("t1", {history: hist, cfg: {}, stream: true, rewriteInstruction: "再改"}); }catch(x){ rejected = true; }
  t("穿越重生空回复不得覆盖旧消息", rejected && hist[1].content === reply);

  /* ---------- 4. 群聊引擎：真实 genOneSpeaker + regenerateGroup ---------- */
  let gSent = null;
  const g = {console, window: {__DATA__: {runs: {r1: {novel: "书"}}}},
    cardOrEmpty: () => ({fields: {}}), findCard: () => ({fields: {}}),
    RP_MEM: {maybeAnalyze: async () => {}, renderPrompt: () => "", get: () => ({})},
    RP_TASKS: {maybeRun: async () => {}, renderPrompt: () => ""},
    temporalFor: async () => null, apexFor: async () => null, arcTextFor: () => "",
    RP_PROMPT: {buildMessages: (c, o) => { g.captured = o; return {messages: [{role: "system", content: ""}, ...(o.history || []), {role: "system", content: "POST"}], stats: {}}; }},
    stageCardFor: (r, n, c) => c, stageAutoCtx: () => ({}), promptWorldbook: () => [],
    memCtxFor: () => ({}), stageTextFor: () => "",
    RP_PERSONA: {renderText: () => "", resolve: () => ({})},
    RP_GROUP: {memberBrief: () => "", groupPostInstructions: () => "POST"},
    RP_OOC: {check: () => null}, applyRegex: r => r, getRegex: () => [],
    groupKey: (r, ms) => "nd_group_" + r + "_" + ms.join("_"),
    /* 群聊变量 scope（123b742 起由 varScopeFor 统一产出）；记参以核对群聊口径 */
    varScopeFor: (card, runId, name, chatMode, members) => { g.varScopeArgs = { runId, name, chatMode, members }; return { k: "scope" }; },
    RP_NET: {stream: async (c, ms) => { gSent = ms; return "宝钗另有一番打算。"; }, complete: async () => ""},
    newMsg: (role, content) => ({role, content, ts: Date.now()}),
    errNotice: t2 => ({role: "assistant", content: t2, ghost: true}), mapHistory: h => h,
    buildChapterInstr: () => "",
  };
  vm.createContext(g);
  vm.runInContext(extractFn(chatSrc, "genOneSpeaker"), g);
  vm.runInContext(extractFn(chatSrc, "regenerateGroup"), g);
  const regenerateGroup = vm.runInContext("regenerateGroup", g);
  const ghist = [{role: "user", content: "你们怎么看"}, {role: "assistant", content: "OLD_GROUP_MARKER", speaker: "林黛玉"}];
  await regenerateGroup("r1", ["林黛玉", "薛宝钗"], "林黛玉", {history: ghist, cfg: {}, stream: true, rewriteInstruction: "让宝钗插话", onToken(){}, onSystem(){}});
  const gJoined = String((g.captured && g.captured.extraPrompt) || "") + "\n" + (g.captured && g.captured.history || []).map(m => String(m.content || "")).join("\n");
  t("群聊重生 prompt 含改写思路", gJoined.indexOf("让宝钗插话") >= 0);
  t("群聊重生 prompt 不含旧 AI 回复", gJoined.indexOf("OLD_GROUP_MARKER") < 0);
  t("群聊重生不重复追加用户消息", ghist.length === 2 && ghist[0].content === "你们怎么看");
  t("群聊重生原地替换并保留发言人", ghist[1].content === "宝钗另有一番打算。" && ghist[1].speaker === "林黛玉");
  t("群聊重生保留旧回复为候选", Array.isArray(ghist[1].candidates) && ghist[1].candidates[0] === "OLD_GROUP_MARKER");
  t("群聊重生按群聊口径取变量 scope", g.varScopeArgs && g.varScopeArgs.chatMode === "group"
    && g.varScopeArgs.name === "林黛玉" && g.varScopeArgs.members.join(",") === "林黛玉,薛宝钗");

  console.log(`\nregen_traverse: ${pass} pass, ${fail} fail`);
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
