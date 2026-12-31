/* 浮生小助手 · 补齐工具 (2026-12-15, feat/assistant-cli-all)
 * --------------------------------------------------------------------------
 * 把浮生各功能补齐为小助手可调用的 CLI 工具。统一登记进 RP_TOOLREG
 * （名称 / 参数 schema / 权限 / 确认策略），并同时登记进 RP_COMMANDS，
 * 由 assistant.js 的 mergeCommands 收编为可执行工具。
 *
 * 域对照（缺口补齐）：书架与角色 / 剧情(开演·弃演) / 关系锁定 / 单聊(清空·朗读) /
 * 群聊开聊 / 同修(状态·课程·到期复习·打开·自评·加卡) / 蒸馏(列包·删包) /
 * 剧本包(列表·打开·删包) / 记忆(读·加事实·置顶·删条·清空·暂停采集) /
 * 设置(人设) / 生图(场景图·立绘) / 备份(状态·立即备份·自动备份) / 成就 /
 * 助手自身(工具目录·上下文)。
 *
 * 纪律：
 *  - 只读工具 perm:"read"（静默执行）；写操作 perm:"write"（改动单一次确认）；
 *    删除/清空类 perm:"danger"（改动单二次确认，引擎 execPending 需 double 标记）。
 *  - 每个写工具都有 summary；能回读的都写后读回核对。
 *  - 懒加载模块（同修 UI / 剧本包 / 备份）先 RP_LAZY.ensureGroup 再用，拿不到如实报。
 *  - 绝不回显 API Key 明文；导入/恢复这类必须走系统文件选择器的操作不建工具（见文档）。
 */
var RP_TOOLS_EXT = (function(){
"use strict";

function cut(v, n){ v = String(v == null ? "" : v); n = n || 300; return v.length > n ? v.slice(0, n) + "…" : v; }
function lsGet(k){ try{ return localStorage.getItem(k); }catch(e){ return null; } }
/* nd_package_* 兜底读：优先 RP_STORE.getSync（真搬家后 LS 副本已删），无值回落 localStorage */
function pkgStoreGet(k){
  var s = null;
  try{
    if(typeof RP_STORE !== "undefined" && RP_STORE){
      s = (RP_STORE.getSync || RP_STORE.cacheGet).call(RP_STORE, k);
    }
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  if(s == null){
    try{ s = localStorage.getItem(k); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  }
  return s;
}
function lsDel(k){ try{ localStorage.removeItem(k); }catch(e){ console.warn('[fusheng]', e && e.message || e); } }
function data(){ try{ return (typeof window !== "undefined" && window.__DATA__) || {}; }catch(e){ return {}; } }
function runOf(id){ return (data().runs || {})[id] || null; }
function ridOf(args, ctx){ return (args && args.runId) || (ctx && ctx.runId) || null; }
function parseBool(v){
  if(typeof v === "boolean") return v;
  var s = String(v == null ? "" : v).trim().toLowerCase();
  if(["true", "1", "yes", "on", "开", "是"].indexOf(s) >= 0) return true;
  if(["false", "0", "no", "off", "关", "否", ""].indexOf(s) >= 0) return false;
  return null;
}
function inChat(){
  try{
    if(typeof asstOnChatPage === "function" ? !asstOnChatPage() : (typeof NAV !== "undefined" && NAV !== "chat")) return false;
    return !!(typeof CHAT !== "undefined" && CHAT && (CHAT.mode === "group" || CHAT.name));
  }catch(e){ return false; }
}
function chatPair(ctx){
  /* 当前单聊的 (runId, name)；群聊/不在聊天里返回 null */
  try{
    if(inChat() && CHAT && CHAT.mode === "single" && CHAT.runId && CHAT.name)
      return {runId: String(CHAT.runId), name: String(CHAT.name)};
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  if(ctx && ctx.runId && ctx.charName && ctx.mode !== "group") return {runId: String(ctx.runId), name: String(ctx.charName)};
  return null;
}
function ensure(group){
  try{
    if(typeof RP_LAZY !== "undefined" && RP_LAZY && typeof RP_LAZY.ensureGroup === "function")
      return RP_LAZY.ensureGroup(group).catch(function(){ return false; });
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  return Promise.resolve(false);
}
/* run 数据按需加载（data.js 拆包后 run_<id>.js 进书时才拉）：工具直接点名 runId 时先 ensureRun，
 * 否则 __DATA__.runs 里没有这本书，list_characters/plot_* 会误报"没有数据"。 */
function ensureRun(runId){
  try{
    if(runId && typeof RP_LAZY !== "undefined" && RP_LAZY){
      if(typeof RP_LAZY.ensureRun === "function") return RP_LAZY.ensureRun(runId).catch(function(){ return false; });
    }
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  return Promise.resolve(false);
}
function closeAsst(){ try{ if(typeof closeAssistant === "function") closeAssistant(); }catch(e){ console.warn('[fusheng]', e && e.message || e); } }

/* ================= 登记器 ================= */
function reg(def){
  def.tags = def.tags || null;
  RP_TOOLREG.define(def);
  var d = RP_TOOLREG.get(def.id);
  if(typeof RP_COMMANDS !== "undefined" && RP_COMMANDS && typeof RP_COMMANDS.register === "function"){
    try{
      RP_COMMANDS.register({id: def.id, desc: def.desc, args: hintOf(d), ro: d.perm === "read" ? 1 : 0,
        run: def.run, summary: def.summary, readReq: def.readReq, _ext: 1});
    }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  }
  return def;
}
function hintOf(d){
  var p = d.params.properties || {}, req = d.params.required || [];
  return "{" + Object.keys(p).map(function(k){ return k + (req.indexOf(k) < 0 ? "?" : ""); }).join(", ") + "}";
}

/* ================= 助手自身 ================= */
reg({id: "tools_list", cat: "assist", perm: "read",
  desc: "列出小助手能调用的全部工具（按功能域分组，带参数格式、权限与确认策略）；带 category 只看某一域：assist/book/plot/world/chat/saves/group/study/distill/package/memory/classics/settings/image/backup/misc。不确定有没有某功能的工具时先调它",
  params: {category: "s?"},
  run: function(a){
    var c = (a && a.category || "").trim();
    if(c && RP_TOOLREG.categories().indexOf(c) < 0)
      return "没有叫「" + c + "」的分类。可用分类：" + RP_TOOLREG.categories().join("、") + "。";
    return "共 " + RP_TOOLREG.list(c).length + " 个工具：\n" + RP_TOOLREG.catalog({category: c});
  }});
reg({id: "get_context", cat: "assist", perm: "read",
  desc: "看小助手当前会话状态：所在位置、防剧透锁、可见计划进度、剧情计划、长期记忆条数、可撤销改动数、本会话已查过的工具",
  params: {},
  run: function(a, ctx){
    if(typeof ASSISTANT === "undefined" || !ASSISTANT || typeof ASSISTANT.getContextView !== "function") return "上下文接口不可用。";
    return ASSISTANT.getContextView(ctx || {}).join("\n");
  }});

/* ================= 书架与角色 ================= */
reg({id: "list_characters", cat: "book", perm: "read",
  desc: "列出某本书的全部角色名（含自创角色卡）；不带 runId 用当前书",
  params: {runId: "s?"},
  run: function(a, ctx){
    var r = ridOf(a, ctx); if(!r) return "先告诉我是哪本书（或带 runId），书架用 list_books 看。";
    return ensureRun(r).then(function(){
    var run = runOf(r);
    if(!run) return "找不到 runId=" + r + " 的书，书架用 list_books 看。";
    var names = (run.characters || []).slice();
    var out = ["《" + (run.novel || r) + "》共 " + names.length + " 位角色：" + (names.join("、") || "（无）")];
    try{
      if(typeof RP_WRITER !== "undefined" && RP_WRITER.getCustomChars){
        var cs = RP_WRITER.getCustomChars().map(function(c){ return c.name; });
        if(cs.length) out.push("另有自创角色卡 " + cs.length + " 张：" + cs.join("、") + "（open_chat 时 runId 填 custom）");
      }
    }catch(e){ console.warn('[fusheng]', e && e.message || e); }
    return out.join("\n");
    });
  }});

/* ================= 剧情：开演 / 弃演 ================= */
function stageList(runId){
  var out = [];
  try{ if(typeof RP_WCOVERRIDE !== "undefined" && RP_WCOVERRIDE.listStages) out = RP_WCOVERRIDE.listStages(runId) || []; }catch(e){ out = []; }
  if(!out.length){ try{ if(typeof RP_PLOTRUN !== "undefined" && RP_PLOTRUN.listStages) out = RP_PLOTRUN.listStages(runId) || []; }catch(e){ /* 无世界卡 */ } }
  return out;
}
function stageTitle(s){ return (s && (s.title || s.name)) || ""; }
reg({id: "plot_start", cat: "plot", perm: "write",
  desc: "开演某一幕（新建剧本进度并进入剧情线；已开演的幕改为续演）。stage 给幕序号/id/标题片段",
  params: {stage: "s", runId: "s?"},
  readReq: ["get_plot_progress"],
  run: function(a, ctx){
    if(typeof RP_PLOTRUN === "undefined") return "剧情线模块不可用。";
    var r = ridOf(a, ctx); if(!r) return "先告诉我是哪本书。";
    return ensureRun(r).then(function(){
    var ss = stageList(r); if(!ss.length) return "《" + ((runOf(r) || {}).novel || r) + "》没有世界卡剧情线，开演不了。";
    var want = String(a.stage || ""), hit = null, idx = -1;
    for(var i = 0; i < ss.length; i++){
      if(String(ss[i].id) === want || String(i + 1) === want || stageTitle(ss[i]).indexOf(want) >= 0){ hit = ss[i]; idx = i; break; }
    }
    if(!hit) return "找不到这一幕。本书共 " + ss.length + " 幕：" + ss.map(function(s, i){ return (i + 1) + "." + stageTitle(s); }).join(" ");
    if(typeof plotlineStart === "function"){ plotlineStart(r, hit.id, hit.plotrunId || null); }
    else{
      var st = (hit.plotrunId && RP_PLOTRUN.load(hit.plotrunId)) || RP_PLOTRUN.start(r, hit.id);
      if(typeof showPlotline === "function") showPlotline(st.id);
    }
    closeAsst();
    return "第" + (idx + 1) + "幕「" + stageTitle(hit) + "」" + (hit.plotrunId ? "已续演" : "已开演") + "，已进入剧情线。";
    });
  },
  summary: function(a){ return "开演「" + a.stage + "」这一幕"; }});
reg({id: "plot_abandon", cat: "plot", perm: "danger",
  desc: "放弃当前进行中的剧本进度（删掉这一幕的演出存档：已完成节点、选择、命运骰都会丢；原著与世界卡不动）。不可自动撤销",
  params: {runId: "s?", plotrunId: "s?"},
  readReq: ["get_plot_progress"],
  run: function(a, ctx){
    if(typeof RP_PLOTRUN === "undefined") return "剧情线模块不可用。";
    var r0 = ridOf(a, ctx);
    return ensureRun(r0).then(function(){
    var r = r0, id = (a && a.plotrunId) || (ctx && ctx.plotrunId) || null, st = null;
    if(id){ try{ st = RP_PLOTRUN.load(id); }catch(e){ st = null; } }
    if(!st && r){
      var ss = RP_PLOTRUN.listStages(r);
      for(var i = 0; i < ss.length; i++) if(ss[i].resumable && ss[i].plotrunId){ try{ st = RP_PLOTRUN.load(ss[i].plotrunId); }catch(e){ st = null; } if(st) break; }
    }
    if(!st) return "当前没有进行中的剧本进度可放弃。";
    var key = "nd_plotrun_" + st.id;
    lsDel(key);
    try{ if(typeof RP_STORE !== "undefined" && RP_STORE.removeItemAsync) RP_STORE.removeItemAsync(key); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
    try{ if(typeof localStorage !== "undefined" && localStorage.getItem(key)) return "放弃失败：进度仍在。"; }catch(e){ /* 已删 */ }
    var title = "";
    try{ title = (RP_PLOTRUN.stageBrief ? (RP_PLOTRUN.stageBrief(st) || {}).title : "") || ""; }catch(e){ title = ""; }
    return "已放弃「" + (title || st.stageId) + "」的剧本进度（" +
      ((st.completedNodeIds || []).length) + " 个已完成节点记录已清除）。要重来用 plot_start 重新开演。";
    });
  },
  summary: function(a){ return "放弃当前剧本进度（已完成节点与选择记录全部丢弃，不可撤销）"; }});

/* ================= 关系锁定 ================= */
reg({id: "relations_lock", cat: "book", perm: "write",
  desc: "锁定或解锁一条人物关系：锁定后 AI 聊天中不再改动这条关系（a/b 用角色名，区分方向：a 对 b 的关系）",
  params: {a: "s", b: "s", locked: "b"},
  readReq: ["get_relations"],
  run: function(a, ctx){
    if(typeof AGENT_RELATIONS === "undefined" || !AGENT_RELATIONS.setLock) return "关系动态模块不可用。";
    var r = ridOf(a, ctx); if(!r) return "先告诉我是哪本书。";
    var locked = parseBool(a.locked);
    if(locked === null) return "locked 要给 true（锁定）或 false（解锁）。";
    if(!AGENT_RELATIONS.setLock(r, String(a.a), String(a.b), locked, (ctx && ctx.charName) || null)) return "执行失败：关系锁定未保存。";
    var now = null;
    try{ now = AGENT_RELATIONS.isLocked(r, String(a.a), String(a.b), (ctx && ctx.charName) || null); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
    if(now !== locked) return "执行失败：关系锁定回读不符。";
    return "已" + (locked ? "锁定" : "解锁") + "「" + a.a + "」与「" + a.b + "」的关系" +
      (now === locked ? "，已回读确认。" : "。");
  },
  summary: function(a){ return (parseBool(a.locked) ? "锁定" : "解锁") + "「" + a.a + "」与「" + a.b + "」的关系"; }});

/* ================= 单聊：清空 / 朗读 ================= */
reg({id: "clear_chat_history", cat: "chat", perm: "danger",
  desc: "清空当前聊天的聊天记录，连带清掉这个角色的记忆与动态关系，从头来过（平行存档不动）。不可自动撤销",
  params: {},
  readReq: ["get_chat_transcript", "list_saves"],
  run: async function(a, ctx){
    if(!inChat()) return "执行失败：当前不在聊天里，没有记录可清。";
    if(typeof chatHistKey !== "function") return "会话键接口不可用。";
    var hk = null; try{ hk = chatHistKey(); }catch(e){ hk = null; }
    if(!hk) return "拿不到当前会话键。";
    var n = 0;
    try{
      n = (getHist(hk) || []).length;
      var old = typeof groupKey !== "undefined" && groupKey.legacy ? groupKey.legacy(hk) : null;
      var keys = old && old !== hk ? [old, hk] : [hk];
      for(var key of keys){
        if(typeof RP_STORE !== "undefined" && RP_STORE.removeItemAsync) await RP_STORE.removeItemAsync(key);
        localStorage.removeItem(key);
        if(localStorage.getItem(key) != null) throw new Error("聊天记录删除未生效");
      }
      if(CHAT.mode === "single"){
        if(typeof RP_MEM === "undefined" || !RP_MEM.clear(CHAT.runId, CHAT.name)) throw new Error("记忆清空失败");
        if(typeof AGENT_RELATIONS === "undefined" || !AGENT_RELATIONS.setDyn(CHAT.runId, CHAT.name, [])) throw new Error("动态关系清空失败");
        if(AGENT_RELATIONS.getDyn(CHAT.runId, CHAT.name).length) throw new Error("动态关系回读不为空");
      }
      if((getHist(hk) || []).length) throw new Error("聊天记录回读不为空");
    }catch(e){ return "执行失败：" + (e.message || e) + "；可能部分已清除，请核对后重试。"; }
    try{ if(typeof renderChat === "function") renderChat(); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
    return "已清空" + (CHAT.mode === "group" ? "这个群聊" : "与「" + CHAT.name + "」") + "的聊天记录（原 " + n + " 条，已回读确认为空）" +
      (CHAT.mode === "single" ? "，记忆与动态关系一并清掉。" : "。");
  },
  summary: function(){ return "清空当前聊天记录（含记忆与关系，不可撤销）"; }});
reg({id: "tts_speak", cat: "chat", perm: "write",
  desc: "朗读当前聊天里某条 AI 消息（index 从 0 数，缺省最后一条 AI 消息）；再调一次停止",
  params: {index: "n?"},
  run: function(a){
    if(typeof ttsMsg !== "function") return "朗读功能不可用。";
    if(!inChat()) return "当前不在聊天里。";
    var idx = a.index;
    if(idx == null){
      var k = null; try{ k = chatHistKey(); }catch(e){ k = null; }
      var h = k ? (getHist(k) || []) : [];
      for(var i = h.length - 1; i >= 0; i--) if(h[i] && h[i].role === "assistant"){ idx = i; break; }
      if(idx == null) return "当前聊天还没有可朗读的消息。";
    }
    var p = ttsMsg(idx);
    if(p && typeof p.then === "function") return p.then(function(){ return "已开始/停止朗读第 " + (idx + 1) + " 条消息。"; });
    return "已开始/停止朗读第 " + (idx + 1) + " 条消息。";
  },
  summary: function(a){ return "朗读" + (a.index == null ? "最后一条 AI 消息" : "第 " + (a.index + 1) + " 条消息") + "（可能产生语音费用）"; }});

/* ================= 群聊 ================= */
reg({id: "group_start", cat: "group", perm: "write",
  desc: "用同一本书的至少 2 个角色开一个群聊并切换进去（members 给角色名数组）",
  params: {members: "a", runId: "s?"},
  readReq: ["list_characters"],
  run: function(a, ctx){
    var r = ridOf(a, ctx); if(!r) return "先告诉我是哪本书（或带 runId）。";
    var run = runOf(r); if(!run) return "找不到这本书的数据。";
    var ms = (a.members || []).map(String).filter(Boolean);
    if(ms.length < 2) return "至少选 2 个人才能群聊。";
    var bad = ms.filter(function(n){ return (run.characters || []).indexOf(n) < 0; });
    if(bad.length) return "这些角色不在《" + (run.novel || r) + "》里：" + bad.join("、") + "。本书角色用 list_characters 看。";
    if(typeof CHAT === "undefined") return "聊天状态不可用。";
    CHAT = {mode: "group", runId: r, name: null, members: ms, forcedSpeaker: null};
    try{ if(typeof ND_STUDY !== "undefined" && typeof ND_STUDY.registerGroupChat === "function") ND_STUDY.registerGroupChat(r, ms); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
    try{ if(typeof loadPov === "function") loadPov(); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
    try{ if(typeof setNav === "function") setNav("chat"); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
    closeAsst();
    return "已开《" + (run.novel || r) + "》群聊：" + ms.join("、") + "，共 " + ms.length + " 人。";
  },
  summary: function(a){ return "开群聊：" + (a.members || []).join("、"); }});

/* ================= 同修 ================= */
function studyReady(){
  if(typeof ND_STUDY !== "undefined" && ND_STUDY && typeof ND_STUDY.todayStudy === "function") return Promise.resolve(true);
  return ensure("studyui").then(function(){ return typeof ND_STUDY !== "undefined" && ND_STUDY && typeof ND_STUDY.todayStudy === "function"; });
}
reg({id: "study_status", cat: "study", perm: "read",
  desc: "看同修状态：今日到期复习张数、未完课程与进度、连续学习天数、本周学习天数/步数、已掌握知识点数、课程与目标数、今日是否已学",
  params: {},
  run: function(){
    return studyReady().then(function(ok){
      if(!ok) return "同修模块未就绪。";
      var t = null, d = null;
      try{ t = ND_STUDY.todayStudy(); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
      try{ d = ND_STUDY.dueSummary(); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
      if(!t && !d) return "读不到同修状态。";
      var L = ["【同修状态】"];
      if(d) L.push("到期复习：" + (d.due || 0) + " 张；连续学习 " + (d.streak || 0) + " 天；今日" + (d.today ? "已学" : "还没学"));
      if(d && d.unfinished) L.push("未完课程：「" + d.unfinished.title + "」第 " + d.unfinished.step + "/" + d.unfinished.total + " 步（" + d.unfinished.pct + "%）");
      if(d && d.habit) L.push("习惯目标「" + d.habit.title + "」今天还没打卡（已连续 " + d.habit.streak + " 天）");
      if(t){
        L.push("课程 " + t.courses + " 门 · 目标 " + t.goals.total + " 个（创作 " + t.goals.creative + " / 备考 " + t.goals.prep + " / 习惯 " + t.goals.habit + "）");
        L.push("本周学习 " + (t.weekDays || 0) + " 天 · " + (t.weekSteps || 0) + " 步；已掌握知识点 " + (t.mastered || 0) + " 个");
      }
      L.push("要继续学用 study_open（route=today/courses/review），到期复习用 study_due_reviews 看。");
      return L.join("\n");
    });
  }});
reg({id: "study_courses", cat: "study", perm: "read",
  desc: "列出同修课程：课程 id、标题、是否内置、知识点数、学习进度（已学步数/总步数、掌握率）",
  params: {},
  run: function(){
    return studyReady().then(function(ok){
      if(!ok || typeof ND_STUDY.lessonList !== "function") return "同修模块未就绪。";
      var ls = ND_STUDY.lessonList() || [];
      if(!ls.length) return "还没有课程。";
      return "共 " + ls.length + " 门课程：\n" + ls.map(function(L, i){
        var s = null; try{ s = ND_STUDY.readSession(L.id); }catch(e){ s = null; }
        var kps = (L.kps || []).length;
        var deck = null; try{ deck = ND_STUDY.deckOverview(L.id); }catch(e){ deck = null; }
        var deckTxt = deck ? "卡组 " + (deck.total || 0) + " 张（到期 " + (deck.due || 0) + "）" : "";
        return (i + 1) + ". id=" + L.id + "「" + (L.title || "") + "」" + (L.builtin ? "[内置]" : "[导入]") +
          " · " + kps + " 个知识点" + (s ? "" : " · 未开始") + (deckTxt ? " · " + deckTxt : "");
      }).join("\n") + "\n进课堂用 study_open(route=courses, courseId=…) 或 study_open(route=classroom, courseId=…)。";
    });
  }});
reg({id: "study_due_reviews", cat: "study", perm: "read",
  desc: "列出今日到期的复习卡：课程、知识点、卡片 id（reviewId/lessonId 用于 study_grade 自评）",
  params: {limit: "n?"},
  run: function(a){
    return studyReady().then(function(ok){
      if(!ok || typeof ND_STUDY.dueReviewCards !== "function") return "同修模块未就绪。";
      var cs = ND_STUDY.dueReviewCards() || [];
      if(!cs.length) return "今天没有到期的复习卡。";
      var lim = Math.max(1, Math.min(30, +a.limit || 10));
      return "今日到期 " + cs.length + " 张，列前 " + Math.min(lim, cs.length) + " 张：\n" + cs.slice(0, lim).map(function(c, i){
        return (i + 1) + ". [" + (c.lessonTitle || c.lessonId || "") + "] " + cut(c.front || c.prompt || c.kpId || "", 60) +
          "（lessonId=" + (c.lessonId || "") + " reviewId=" + (c.reviewId || c.id || "") + "）";
      }).join("\n") + "\n复习完用 study_grade 自评（remember/fuzzy/forgot）。";
    });
  }});
reg({id: "study_open", cat: "study", perm: "read",
  desc: "带用户去同修页：route=today 今日同修 / courses 课程列表 / review 复习 / handbook 手札 / classroom 课堂（带 courseId）",
  params: {route: "e:today|courses|review|handbook|classroom", courseId: "s?"},
  run: function(a){
    if(typeof openStudy !== "function") return "同修页面未就绪（先从书架进一次同修）。";
    var route = String(a.route || "today");
    var target = a.courseId ? {courseId: String(a.courseId)} : (route === "review" ? {} : undefined);
    try{ openStudy(route, target); }catch(e){ return "打开失败：" + (e && e.message || e); }
    closeAsst();
    return "已带用户去同修页：" + route + (a.courseId ? " · 课程 " + a.courseId : "") + "。";
  }});
reg({id: "study_grade", cat: "study", perm: "write",
  desc: "对一张到期复习卡做三档自评（remember 记得 / fuzzy 模糊 / forgot 忘了），只改排期不升级掌握",
  params: {lessonId: "s", reviewId: "s", grade: "e:remember|fuzzy|forgot"},
  readReq: ["study_due_reviews"],
  run: function(a){
    return studyReady().then(function(ok){
      if(!ok || typeof ND_STUDY.gradeReview !== "function") return "同修模块未就绪。";
      var r = ND_STUDY.gradeReview(String(a.lessonId), String(a.reviewId), String(a.grade));
      if(!r || r.ok === false) return "自评失败：" + ((r && r.error) || "未知原因") + "。";
      return "已自评「" + ({remember: "记得", fuzzy: "模糊", forgot: "忘了"}[a.grade] || a.grade) + "」" +
        (r.nextDue ? "，下次复习：" + new Date(r.nextDue).toLocaleDateString("zh-CN") : "") + "。";
    });
  },
  summary: function(a){ return "复习卡自评：" + ({remember: "记得", fuzzy: "模糊", forgot: "忘了"}[a.grade] || a.grade); }});
reg({id: "study_add_card", cat: "study", perm: "write",
  desc: "给当前课程（或 lessonId 指定的课程）手写一张复习卡：正面问题、背面答案、可选评分标准",
  params: {front: "s", back: "s", standard: "s?", lessonId: "s?"},
  readReq: ["study_courses"],
  run: function(a){
    return studyReady().then(function(ok){
      if(!ok || typeof ND_STUDY.addManualCard !== "function") return "同修模块未就绪。";
      var r = ND_STUDY.addManualCard({lessonId: a.lessonId, front: a.front, back: a.back, standard: a.standard || ""});
      if(!r || r.ok === false) return "加卡失败：" + String((r && r.error) || "未知原因").replace(/[。．]+$/, "") + "。";
      return "已加卡「" + cut(a.front, 40) + "」" + (r.card && r.card.id ? "（id=" + r.card.id + "）" : "") + "。";
    });
  },
  summary: function(a){ return "加一张复习卡：「" + cut(a.front, 40) + "」"; }});

/* ================= 蒸馏：列包 / 删包 ================= */
function distillReady(){
  var ok = function(){ return typeof DISTILL_PACKAGE !== "undefined" && DISTILL_PACKAGE && typeof DISTILL_PACKAGE.listPackages === "function"; };
  if(ok()) return Promise.resolve(true);
  return ensure("distill").then(ok);
}
function pkgList(){
  try{ if(typeof DISTILL_PACKAGE !== "undefined" && DISTILL_PACKAGE.listPackages) return DISTILL_PACKAGE.listPackages() || []; }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  try{ var a = JSON.parse(pkgStoreGet("nd_package_index") || "[]"); return Array.isArray(a) ? a : []; }catch(e){ return []; }
}
function pkgGet(id){
  try{ if(typeof DISTILL_PACKAGE !== "undefined" && DISTILL_PACKAGE.getPackage){ var p = DISTILL_PACKAGE.getPackage(id); if(p) return p; } }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  try{ return JSON.parse(pkgStoreGet("nd_package_" + id + "_meta") || "null"); }catch(e){ return null; }
}
reg({id: "distill_list_packages", cat: "distill", perm: "read",
  desc: "列出全部蒸馏剧本包：包 id、书名、角色数、是否全部蒸出角色卡",
  params: {},
  run: function(){
    return distillReady().then(function(){
      var ps = pkgList();
      if(!ps.length) return "还没有蒸馏剧本包。";
      return "共 " + ps.length + " 个剧本包：\n" + ps.map(function(e, i){
        var p = pkgGet(e.id), n = p && Array.isArray(p.characters) ? p.characters.length : 0;
        return (i + 1) + ". pkgId=" + e.id + "《" + ((p && p.novel) || e.novel || "未命名") + "》" + n + " 位角色";
      }).join("\n");
    });
  }});
reg({id: "distill_delete_package", cat: "distill", perm: "danger",
  desc: "删除一个蒸馏剧本包及其全部角色卡、该包角色的聊天/存档/记忆。不可撤销",
  params: {pkgId: "s"},
  readReq: ["distill_list_packages"],
  run: function(a){
    return distillReady().then(function(){
      if(typeof DISTILL_PACKAGE === "undefined" || typeof DISTILL_PACKAGE.deletePackage !== "function") return "剧本包模块未就绪。";
      var p = pkgGet(String(a.pkgId || ""));
      if(!p) return "找不到 pkgId=" + a.pkgId + " 的剧本包（用 distill_list_packages 看）。";
      var title = p.novel || p.id, n = (p.characters || []).length;
      DISTILL_PACKAGE.deletePackage(p.id);
      if(pkgGet(p.id) || pkgList().some(function(e){ return e.id === p.id; })) return {err: "删除失败：包仍在。"};
      return "已删除剧本包《" + title + "》（" + n + " 位角色及其聊天/存档/记忆一并清除）。";
    });
  },
  summary: function(a){ return "删除剧本包 " + a.pkgId + "（角色卡与相关聊天/存档/记忆全部删除，不可撤销）"; }});

/* ================= 剧本包（fspk） ================= */
function fspkReady(){ return ensure("fspk").then(function(){ return typeof FSPK_STORE !== "undefined" && FSPK_STORE; }); }
reg({id: "package_list", cat: "package", perm: "read",
  desc: "列出已导入/自建的剧本包（.fspk）：包 id、run_id、书名、作者、角色数、分级",
  params: {},
  run: function(){
    return fspkReady().then(function(ok){
      if(!ok) return "剧本包模块未就绪。";
      var idx = [];
      try{ idx = FSPK_STORE.readIndexSync() || []; }catch(e){ idx = []; }
      if(!idx.length) return "书库里还没有 .fspk 剧本包。";
      return "共 " + idx.length + " 个剧本包：\n" + idx.map(function(r, i){
        return (i + 1) + ". id=" + r.id + " runId=" + r.run_id + "《" + (r.title || "") + "》" +
          (r.author ? " · " + r.author : "") + " · " + (r.n_characters || (r.characters || []).length) + " 人" +
          (r.rating ? " · 分级 " + r.rating : "") + " · v" + (r.version || "?");
      }).join("\n");
    });
  }});
reg({id: "package_open", cat: "package", perm: "read",
  desc: "打开一个剧本包（进书页）",
  params: {id: "s"},
  run: function(a){
    return fspkReady().then(function(ok){
      if(!ok || typeof FSPK_BOOK === "undefined" || typeof FSPK_BOOK.openBook !== "function") return "剧本包模块未就绪。";
      var rec = null;
      try{ rec = (FSPK_STORE.readIndexSync() || []).filter(function(r){ return r && (r.id === a.id || r.run_id === a.id); })[0]; }catch(e){ rec = null; }
      if(!rec) return "找不到剧本包「" + a.id + "」（用 package_list 看）。";
      FSPK_BOOK.openBook(rec.run_id);
      closeAsst();
      return "已打开剧本包《" + (rec.title || "") + "》。";
    });
  }});
reg({id: "package_delete", cat: "package", perm: "danger",
  desc: "删除一个剧本包：包文件、该包角色的聊天/存档/记忆/场景图一并删除。不可撤销",
  params: {id: "s"},
  readReq: ["package_list"],
  run: function(a){
    return fspkReady().then(function(ok){
      if(!ok || typeof FSPK_STORE.deletePack !== "function") return "剧本包模块未就绪。";
      var rec = null;
      try{ rec = (FSPK_STORE.readIndexSync() || []).filter(function(r){ return r && (r.id === a.id || r.run_id === a.id); })[0]; }catch(e){ rec = null; }
      if(!rec) return "找不到剧本包「" + a.id + "」（用 package_list 看）。";
      return Promise.resolve(FSPK_STORE.deletePack(rec.id)).then(function(r){
        if(!r || !r.ok) return "删除失败：" + ((r && r.reason) || "未知原因") + "。";
        return "已删除剧本包《" + (rec.title || rec.id) + "》及其角色的聊天/存档/记忆。";
      });
    });
  },
  summary: function(a){ return "删除剧本包「" + a.id + "」（含该包角色的聊天/存档/记忆，不可撤销）"; }});

/* ================= 记忆 ================= */
function memPair(a, ctx){
  if((typeof NAV !== "undefined" || typeof asstOnChatPage === "function") && !inChat()){
    var run = String((a && a.runId) || "").trim();
    var name = String((a && a.name) || "").trim();
    var valid = run === "imported" ? (name && typeof RP_CARDIMPORT !== "undefined" && RP_CARDIMPORT.find && RP_CARDIMPORT.find(name))
      : (run && ((typeof isRealRun === "function" && isRealRun(run)) ||
        (typeof window !== "undefined" && window.__DATA__ && Object.prototype.hasOwnProperty.call(window.__DATA__.runs || {}, run))));
    if(!name || !valid) return {err: "当前不在聊天里，请明确给出有效的书籍 runId 与角色 name。"};
    return {runId: run, name: name};
  }
  var p = chatPair(ctx);
  var name = (a && a.name) || (p && p.name) || (ctx && ctx.charName) || null;
  var runId = (a && a.runId) || (p && p.runId) || (ctx && ctx.runId) || null;
  if(!name || !runId) return {err: "不知道查谁的记忆：先打开一个角色聊天，或给 name 与 runId。"};
  return {runId: String(runId), name: String(name)};
}
reg({id: "memory_get", cat: "memory", perm: "read",
  desc: "读某角色（缺省当前聊天角色）的记忆：短期记忆条目（时间/事实/看法/置顶）、自动与手动事实、永久事件数、长期印象、采集是否暂停",
  params: {name: "s?", runId: "s?"},
  run: function(a, ctx){
    if(typeof RP_MEM === "undefined") return "记忆模块不可用。";
    var p = memPair(a, ctx); if(p.err) return p.err;
    var st = null;
    try{ st = RP_MEM.readForUpdate(p.runId, p.name) || {}; }catch(e){ return "执行失败：记忆读取异常，未按空记忆汇报。"; }
    var L = ["【" + p.name + " 的记忆】"];
    var sh = st.short || [];
    L.push("短期记忆 " + sh.length + "/" + (RP_MEM.SHORT_MAX || 30) + " 条" + (sh.length ? "：" : "（空）"));
    sh.slice(-12).forEach(function(m, i){
      L.push("  · #" + (sh.length - Math.min(12, sh.length) + i + 1) + " id=" + m.id + " [" + (m.time || "往事") + "] " + cut(m.fact || "", 80) +
        (m.view ? "（看法：" + cut(m.view, 40) + "）" : "") + (m.pin ? " 📌" : ""));
    });
    try{
      var history = RP_MEM.sourceHistory ? RP_MEM.sourceHistory(p.runId, p.name) : undefined;
      var gf = RP_MEM.getFacts(st, history), auto = gf.auto || [], man = gf.manual || [];
      L.push("事实：自动 " + auto.length + " 条 · 手动 " + man.length + " 条（共 " + (RP_MEM.factsChars ? RP_MEM.factsChars(st, history) : "?") + "/" + (RP_MEM.FACTS_MAX_CHARS || "?") + " 字）");
      man.concat(auto).slice(0, 10).forEach(function(f){
        L.push("  · id=" + f.id + " [" + (f.cat || "未分类") + "] " + cut(f.text || "", 80) + (f.pin ? " 📌" : ""));
      });
    }catch(e){ console.warn('[fusheng]', e && e.message || e); }
    var events = Array.isArray(st.event3) ? st.event3 : [];
    if(typeof RP_APEX !== "undefined" && RP_APEX.latestOf) events = RP_APEX.latestOf(events);
    else {
      var latest = new Map();
      events.forEach(function(e, i){ if(e) latest.set(e.id == null ? "row:" + i : "id:" + e.id, e); });
      events = Array.from(latest.values());
    }
    var permanent = events.filter(function(e){ return e && e.perm && !e.void; }).length;
    L.push("永久事件：" + permanent + " 条");
    if(st.long) L.push("长期印象：" + cut(st.long, 160));
    try{ L.push("记忆采集：" + (RP_MEM.collectPaused() ? "已暂停" : "进行中")); }catch(e){ /* 无接口 */ }
    return L.join("\n");
  }});
reg({id: "memory_add_fact", cat: "memory", perm: "write",
  desc: "给某角色（缺省当前聊天角色）手动加一条事实记忆；cat 可选分类（见 memory_get 里的分类）",
  params: {text: "s", cat: "s?", name: "s?", runId: "s?"},
  readReq: ["memory_get"],
  run: function(a, ctx){
    if(typeof RP_MEM === "undefined" || typeof RP_MEM.addFact !== "function") return "记忆模块不可用。";
    var p = memPair(a, ctx); if(p.err) return p.err;
    /* 还没有记忆状态的角色（刚开聊、从未采集）：先按 RP_MEM.seedStores 起一份空状态，
     * 否则 addFact 在 null 上取 profile3 直接抛。与事件簿页"先有状态再增删"同口径。 */
    var st;
    try{ st = RP_MEM.readForUpdate(p.runId, p.name); }catch(e){ return "执行失败：记忆读取异常，未写入。"; }
    if(!st){
      var seed = null;
      try{ seed = RP_MEM.seedStores ? RP_MEM.seedStores({}) : {short: [], long: "", profile3: [], event3: [], record3: []}; }catch(e){ seed = null; }
      if(!seed || !RP_MEM.save(p.runId, p.name, seed, true)) return "执行失败：记忆初始化未保存。";
    }
    var r = RP_MEM.addFact(p.runId, p.name, {text: String(a.text || ""), cat: a.cat ? String(a.cat) : undefined});
    if(!r || r.ok === false) return (r && r.err === "over") ? "事实总字数已达上限，先删或缩短一条。" : "加事实失败，请重试。";
    return "已给「" + p.name + "」记下事实：" + cut(a.text, 60) + (r.id ? "（id=" + r.id + "）" : "") + "。";
  },
  summary: function(a){ return "给角色加一条事实记忆：「" + cut(a.text, 40) + "」"; }});
reg({id: "memory_toggle_pin", cat: "memory", perm: "write",
  desc: "置顶或取消置顶一条短期记忆（id 取自 memory_get）；置顶的记忆不会被挤出",
  params: {id: "s", name: "s?", runId: "s?"},
  readReq: ["memory_get"],
  run: function(a, ctx){
    if(typeof RP_MEM === "undefined" || typeof RP_MEM.togglePin !== "function") return "记忆模块不可用。";
    var p = memPair(a, ctx); if(p.err) return p.err;
    var cur = RP_MEM.togglePin(p.runId, p.name, a.id);
    if(cur === null || cur === undefined) return "执行失败：记忆 id=" + a.id + " 不存在或置顶状态未保存。";
    return "已" + (cur ? "置顶" : "取消置顶") + "「" + p.name + "」的记忆 id=" + a.id + "。";
  },
  summary: function(a){ return "切换记忆 id=" + a.id + " 的置顶状态"; }});
reg({id: "memory_delete_item", cat: "memory", perm: "danger",
  desc: "删除一条短期记忆（id 取自 memory_get）。不可撤销",
  params: {id: "s", name: "s?", runId: "s?"},
  readReq: ["memory_get"],
  run: function(a, ctx){
    if(typeof RP_MEM === "undefined" || typeof RP_MEM.delItem !== "function") return "记忆模块不可用。";
    var p = memPair(a, ctx); if(p.err) return p.err;
    var st = RP_MEM.get(p.runId, p.name) || {};
    if(!((st.short || []).some(function(m){ return String(m.id) === String(a.id); }))) return "「" + p.name + "」的记忆里没有 id=" + a.id + " 这条。";
    RP_MEM.delItem(p.runId, p.name, a.id);
    st = RP_MEM.get(p.runId, p.name) || {};
    return ((st.short || []).some(function(m){ return String(m.id) === String(a.id); })) ? "删除失败：条目仍在。" : "已删除「" + p.name + "」的记忆 id=" + a.id + "。";
  },
  summary: function(a){ return "删除一条短期记忆（id=" + a.id + "，不可撤销）"; }});
reg({id: "memory_delete_fact", cat: "memory", perm: "danger",
  desc: "删除一条事实记忆（id 取自 memory_get）。不可撤销",
  params: {id: "s", name: "s?", runId: "s?"},
  readReq: ["memory_get"],
  run: function(a, ctx){
    if(typeof RP_MEM === "undefined" || typeof RP_MEM.delFact !== "function") return "记忆模块不可用。";
    var p = memPair(a, ctx); if(p.err) return p.err;
    var st = RP_MEM.get(p.runId, p.name) || {};
    var history = RP_MEM.sourceHistory ? RP_MEM.sourceHistory(p.runId, p.name) : undefined;
    var gf = RP_MEM.getFacts(st, history);
    if(!(gf.auto.concat(gf.manual).some(function(f){ return f && String(f.id) === String(a.id); }))) return "「" + p.name + "」的事实里没有 id=" + a.id + " 这条。";
    RP_MEM.delFact(p.runId, p.name, a.id);
    st = RP_MEM.get(p.runId, p.name) || {};
    gf = RP_MEM.getFacts(st, history);
    return (gf.auto.concat(gf.manual).some(function(f){ return f && String(f.id) === String(a.id); })) ? "删除失败：事实仍在。" : "已删除「" + p.name + "」的事实 id=" + a.id + "。";
  },
  summary: function(a){ return "删除一条事实记忆（id=" + a.id + "，不可撤销）"; }});
reg({id: "memory_clear", cat: "memory", perm: "danger",
  desc: "清空某角色（缺省当前聊天角色）的全部记忆：短期/长期/事实/事件全丢。不可撤销",
  params: {name: "s?", runId: "s?"},
  readReq: ["memory_get"],
  run: function(a, ctx){
    if(typeof RP_MEM === "undefined" || typeof RP_MEM.clear !== "function") return "记忆模块不可用。";
    var p = memPair(a, ctx); if(p.err) return p.err;
    RP_MEM.clear(p.runId, p.name);
    var st = null; try{ st = RP_MEM.get(p.runId, p.name); }catch(e){ st = undefined; }
    return st ? "清空失败：记忆仍在。" : "已清空「" + p.name + "」的全部记忆。";
  },
  summary: function(a){ return "清空" + (a.name ? "「" + a.name + "」" : "当前角色") + "的全部记忆（不可撤销）"; }});
reg({id: "memory_toggle_collect", cat: "memory", perm: "write",
  desc: "暂停或恢复自动记忆采集（对所有聊天生效）；on 缺省取反",
  params: {on: "b?"},
  run: function(a){
    if(typeof RP_MEM === "undefined" || typeof RP_MEM.setCollectPaused !== "function") return "记忆模块不可用。";
    var want = parseBool(a.on);
    var paused = RP_MEM.collectPaused();
    RP_MEM.setCollectPaused(want === null ? !paused : !want);
    return "自动记忆采集：" + (RP_MEM.collectPaused() ? "已暂停" : "进行中") + "。";
  },
  summary: function(a){ var w = parseBool(a.on); return (w === null ? "切换" : (w ? "恢复" : "暂停")) + "自动记忆采集"; }});

/* ================= 设置：人设 ================= */
reg({id: "persona_get", cat: "settings", perm: "read",
  desc: "查看用户人设：全局人设与（带 runId 时）该书/聊天的覆盖人设",
  params: {runId: "s?"},
  run: function(a){
    if(typeof RP_PERSONA === "undefined") return "人设模块不可用。";
    var g = null, o = null;
    try{ g = RP_PERSONA.getGlobal(); }catch(e){ g = null; }
    try{ o = a.runId ? RP_PERSONA.getOverride(String(a.runId)) : null; }catch(e){ o = null; }
    var fmt = function(p){ return p ? "名字：" + (p.name || "（空）") + "；称呼：" + (p.called || "（空）") + "；身份：" + (p.extra || "（空）") + "；描述：" + cut(p.desc, 120) : "（无）"; };
    return "【全局人设】" + fmt(g) + (a.runId ? "\n【本书覆盖人设】" + fmt(o) : "") + "\n改用 persona_set。";
  }});
reg({id: "persona_set", cat: "settings", perm: "write",
  desc: "设置用户人设（name 必填，desc/extra/called 可选）；带 runId 只覆盖该书/聊天的，不带改全局",
  params: {name: "s", desc: "s?", extra: "s?", called: "s?", runId: "s?"},
  readReq: ["persona_get"],
  run: function(a){
    if(typeof RP_PERSONA === "undefined") return "人设模块不可用。";
    var p = {name: String(a.name || ""), desc: String(a.desc || ""), extra: String(a.extra || ""), called: String(a.called || "")};
    if(a.runId){
      if(typeof RP_PERSONA.saveOverride !== "function") return "人设覆盖接口不可用。";
      RP_PERSONA.saveOverride(String(a.runId), p);
      return "已给 runId=" + a.runId + " 设置覆盖人设「" + p.name + "」。";
    }
    if(typeof RP_PERSONA.saveGlobal !== "function") return "人设接口不可用。";
    RP_PERSONA.saveGlobal(p);
    var back = RP_PERSONA.getGlobal();
    return "已设置全局人设「" + p.name + "」" + (back && back.name === p.name ? "，已回读确认。" : "。");
  },
  summary: function(a){ return (a.runId ? "设置本书覆盖人设" : "设置全局人设") + "为「" + a.name + "」"; }});

/* ================= 生图 ================= */
function imgCfg(){
  var c = null, rc = null;
  try{ c = (typeof getCfg === "function") ? getCfg() : ((typeof LLM !== "undefined" && LLM.config) ? LLM.config() : {}); }catch(e){ c = {}; }
  try{ rc = (typeof getRpCfg === "function") ? getRpCfg() : {}; }catch(e){ rc = {}; }
  return {cfg: c || {}, rp: rc || {}};
}
function showImg(url){
  try{ if(typeof viewImgFull === "function" && /^data:image\/|https:\/\//i.test(url)) viewImgFull(url); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
}
/* 生图成功措辞前先验活：Pollinations 只拼 URL 不会告诉我们图片是否真能加载；
 * 浏览器里用 Image 预加载确认响应可解码，失败不报“已生成”。无 Image 的
 * 单测环境直接放行（保持纯逻辑桩可用）。 */
function imgProbe(url){
  try{
    if(typeof RP_SCENEIMG !== "undefined" && RP_SCENEIMG && typeof RP_SCENEIMG.probeImage === "function")
      return Promise.resolve(RP_SCENEIMG.probeImage(url, 30000)).then(function(ok){ return !!ok; }, function(){ return false; });
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  return Promise.resolve(true);
}
reg({id: "image_generate", cat: "image", perm: "write",
  desc: "按提示词生成一张图（走设置里的生图来源：Pollinations 免费或自定义端点；自定义端点会计费）。返回图片地址并弹出查看",
  params: {prompt: "s", seed: "n?"},
  run: function(a){
    if(typeof RP_SCENEIMG === "undefined" || typeof RP_SCENEIMG.generate !== "function") return "生图模块不可用。";
    var o = imgCfg();
    return RP_SCENEIMG.generate(o.cfg, o.rp, String(a.prompt || ""), a.seed != null ? +a.seed : undefined)
      .then(function(url){
        return imgProbe(url).then(function(ok){
          if(!ok) throw new Error("图片地址无法加载（生图源未返回可用图片）");
          showImg(url); return "图已生成：" + cut(url, 200);
        });
      })
      // Legacy direct callers display this string; execPending recognizes the failure prefix.
      .catch(function(e){ return "生图失败：" + (e && e.message || e); });
  },
  summary: function(a){ return "生成一张图：「" + cut(a.prompt, 50) + "」"; }});
reg({id: "image_portrait", cat: "image", perm: "write",
  desc: "给某角色生成一张立绘（按角色卡外貌字段拼提示词；卡没有外貌描述时提示先补 appearance_feature）",
  params: {name: "s", runId: "s?"},
  readReq: ["get_character"],
  run: function(a, ctx){
    if(typeof RP_SCENEIMG === "undefined" || typeof RP_SCENEIMG.generate !== "function") return "生图模块不可用。";
    var r = ridOf(a, ctx); if(!r) return "先告诉我是哪本书（或带 runId）。";
    var card = null;
    try{ if(typeof RP !== "undefined" && RP.findCard) card = RP.findCard(r, a.name); }catch(e){ card = null; }
    if(!card) return "在《" + ((runOf(r) || {}).novel || r) + "》里没找到「" + a.name + "」这张卡。";
    var f = card.fields || {};
    var ap = f.appearance_feature || f.visual_identity || "";
    if(!String(ap).trim()) return "「" + a.name + "」的卡没有外貌描述，不编造长相。先用 edit_card_field 给 appearance_feature 补一句再生成。";
    var nv = ((runOf(r) || {}).novel || "");
    var classicSrc = String(nv) + " " + String(f.tags || "") + " " + String(f.world_type || "") + " " + r;
    var isClassic = /(红楼|水浒|西游|三国|聊斋|古风|古言|仙侠|修仙|武侠|江湖|宫斗|宫廷|朝堂|玄幻)/.test(classicSrc);
    var prompt = (typeof RP_SCENEIMG.portraitPromptFor === "function")
      ? RP_SCENEIMG.portraitPromptFor(card, a.name, {novel: nv, classic: isClassic, styleKey: a.name})
      : ("人物立绘，" + a.name + "，《" + nv + "》中的人物。外貌：" + ap + "。气质服饰：" + (f.voice_dressing || "") + "。半身像，纯色背景，高质量。");
    var o = imgCfg();
    return RP_SCENEIMG.generate(o.cfg, o.rp, prompt)
      .then(function(url){
        return imgProbe(url).then(function(ok){
          if(!ok) throw new Error("图片地址无法加载（生图源未返回可用图片）");
          showImg(url); return "「" + a.name + "」的立绘已生成：" + cut(url, 200);
        });
      })
      .catch(function(e){ return "立绘生成失败：" + (e && e.message || e); });
  },
  summary: function(a){ return "给「" + a.name + "」生成一张立绘"; }});

/* ================= 备份 ================= */
function backupReady(){
  var ok = function(){ return typeof RP_BACKUP_UI !== "undefined" && RP_BACKUP_UI; };
  if(ok()) return Promise.resolve(true);
  return ensure("backup").then(ok);
}
reg({id: "backup_status", cat: "backup", perm: "read",
  desc: "看备份状态：自动备份是否开启、上次成功备份时间/大小/文件名、上次失败原因、原生备份桥是否可用",
  params: {},
  run: function(){
    return backupReady().then(function(ok){
      if(!ok) return "备份模块未就绪。";
      var cfg = null, h = null;
      try{ cfg = RP_BACKUP_UI.readCfg(); }catch(e){ cfg = null; }
      try{ h = RP_BACKUP_UI.readHealth(); }catch(e){ h = null; }
      var L = ["【备份状态】"];
      L.push("自动备份：" + (cfg && cfg.auto ? "开" : "关") + (cfg && cfg.safExport ? "（同时导出到系统文件）" : ""));
      if(h && h.lastOkAt) L.push("上次成功：" + new Date(h.lastOkAt).toLocaleString("zh-CN") + " · " + RP_BACKUP_UI.humanBytes(h.lastOkBytes || 0) + " · " + (h.lastOkName || ""));
      else L.push("还没成功备份过");
      if(h && h.error) L.push("上次失败：" + h.error);
      L.push("原生备份桥：" + ((typeof RP_BACKUP_BRIDGE !== "undefined" && RP_BACKUP_BRIDGE && (!RP_BACKUP_BRIDGE.hasBridge || RP_BACKUP_BRIDGE.hasBridge())) ? "可用（App 内）" : "不可用（浏览器预览写不进私有目录）"));
      L.push("要立即备份用 backup_now；从备份文件恢复需在设置页选文件（命令层做不了）。");
      return L.join("\n");
    });
  }});
reg({id: "backup_now", cat: "backup", perm: "write",
  desc: "立即做一次整包备份（采集→打包→校验→写入 App 私有目录；saf=true 同时导出到系统文件）。只在 App 内可用",
  params: {saf: "b?"},
  readReq: ["backup_status"],
  run: function(a){
    return backupReady().then(function(ok){
      if(!ok || typeof RP_BACKUP_UI.runBackup !== "function") return "备份模块未就绪。";
      return RP_BACKUP_UI.runBackup({saf: parseBool(a.saf) === true})
        .then(function(r){ return "备份完成：" + r.name + "（" + RP_BACKUP_UI.humanBytes(r.size || 0) + "）。"; })
        .catch(function(e){ return "备份失败：" + (e && e.message || e); });
    });
  },
  summary: function(a){ return "立即做一次整包备份" + (parseBool(a.saf) ? "（并导出到系统文件）" : ""); }});
reg({id: "backup_set_auto", cat: "backup", perm: "write",
  desc: "开/关自动备份；safExport 可选，开时自动备份同时导出到系统文件",
  params: {on: "b", safExport: "b?"},
  readReq: ["backup_status"],
  run: function(a){
    return backupReady().then(function(ok){
      if(!ok || typeof RP_BACKUP_UI.saveCfg !== "function") return "备份模块未就绪。";
      var on = parseBool(a.on);
      if(on === null) return "on 要给 true 或 false。";
      var patch = {auto: on};
      if(a.safExport != null) patch.safExport = parseBool(a.safExport) === true;
      RP_BACKUP_UI.saveCfg(patch);
      var back = RP_BACKUP_UI.readCfg();
      return "自动备份已" + (back.auto ? "开启" : "关闭") + (back.safExport ? "，同时导出到系统文件" : "") +
        ((back.auto === on) ? "，已回读确认。" : "。");
    });
  },
  summary: function(a){ return (parseBool(a.on) ? "开启" : "关闭") + "自动备份"; }});

/* ================= 其他 ================= */
reg({id: "achievements_list", cat: "misc", perm: "read",
  desc: "列出全部成就及解锁状态",
  params: {},
  run: function(){
    if(typeof RP_ACHV === "undefined" || typeof RP_ACHV.list !== "function") return "成就模块不可用。";
    var ls = RP_ACHV.list() || [];
    var got = ls.filter(function(x){ return x.unlocked; }).length;
    return "成就 " + got + "/" + ls.length + "：\n" + ls.map(function(x){ return (x.unlocked ? "✅ " : "⬜ ") + x.name + " — " + cut(x.desc, 60); }).join("\n");
  }});

return {reg: reg, _count: function(){ return RP_TOOLREG.list().filter(function(d){ return d.cat !== "misc" || true; }).length; }};
})();
