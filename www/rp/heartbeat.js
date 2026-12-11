/* 可编辑 heartbeat 主动消息（对标星野 heartbeat.md + 频率档）
 * 配置面：检查事项可编辑（默认 3 条）、频率档 低/中/高/极高（对应检查间隔 30/15/8/4 轮）。
 * 执行面保守：只在 App 前台生效——手动点"检查一次"，或用户消息轮次到达间隔时触发一次
 * LLM 检查（用便宜模型：心跳专用模型 > 摘要模型 > 主模型）。不做后台 WorkManager，
 * 设置页如实标注"仅前台生效，后台不执行"。
 * 存储：nd_hb_cfg（localStorage，小 JSON）。
 */
var RP_HB = (function(){
"use strict";

var KEY = "nd_hb_cfg";

var FREQS = {
  low:     {name: "低",   rounds: 30},
  mid:     {name: "中",   rounds: 15},
  high:    {name: "高",   rounds: 8},
  extreme: {name: "极高", rounds: 4},
};

var DEFAULT_ITEMS = [
  "角色是否会主动开启话题",
  "角色是否有没说出口的关心或疑问",
  "当前场景是否有值得角色主动推进的变化",
];

function defaults(){
  return {
    enabled: false,
    freq: "mid",
    items: DEFAULT_ITEMS.slice(),
    model: "",
    studyRemind: true,   /* v6：角色主动消息里是否自然带一句同修提醒（默认开） */
    roundsSince: 0,
    lastCheck: 0,
    log: [],
  };
}

function getCfg(){
  var c = defaults();
  try{
    var o = JSON.parse(localStorage.getItem(KEY) || "null");
    if(o && typeof o === "object"){
      if(typeof o.enabled === "boolean") c.enabled = o.enabled;
      if(o.freq && FREQS[o.freq]) c.freq = o.freq;
      if(Array.isArray(o.items) && o.items.length)
        c.items = o.items.map(function(x){ return String(x); }).filter(function(x){ return x.trim(); });
      if(typeof o.model === "string") c.model = o.model;
      if(typeof o.studyRemind === "boolean") c.studyRemind = o.studyRemind;
      if(typeof o.roundsSince === "number") c.roundsSince = Math.max(0, Math.floor(o.roundsSince));
      if(typeof o.lastCheck === "number") c.lastCheck = o.lastCheck;
      if(Array.isArray(o.log)) c.log = o.log.slice(-10);
    }
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  if(!c.items.length) c.items = DEFAULT_ITEMS.slice();
  return c;
}

function saveCfg(c){
  c = c || defaults();
  try{
    localStorage.setItem(KEY, JSON.stringify({
      enabled: !!c.enabled, freq: c.freq, items: c.items, model: c.model || "",
      studyRemind: c.studyRemind !== false,
      roundsSince: c.roundsSince || 0, lastCheck: c.lastCheck || 0,
      log: (c.log || []).slice(-10),
    }));
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
}

/* 频率档对应的检查间隔（轮） */
function intervalOf(freq){ return (FREQS[freq] || FREQS.mid).rounds; }

/* 构建检查 prompt：给最近对话 + 检查事项，要求只输出 JSON。
 * studyText（可选）只在有同修状态时传入；为空时 prompt 与旧版逐字一致。 */
function renderPrompt(items, historyText, charName, studyText){
  var lines = (items || []).map(function(x, i){ return (i + 1) + ". " + x; }).join("\n");
  var study = String(studyText || "").trim();
  return "你是" + (charName || "某角色") + "的心跳检查器（只在 App 前台运行的心跳，不做后台推送）。"
    + "请根据最近的对话，逐条回答下面的检查事项，判断 TA 此刻是否想主动对玩家说点什么。\n"
    + "检查事项：\n" + lines + "\n\n"
    + "最近对话（由旧到新）：\n" + (historyText || "（暂无）") + "\n\n"
    + (study ? "【同修状态（只作是否主动开口的参考）】\n" + study + "\n"
      + "如果同修状态值得提起，用你自己的口吻自然带一句（例如提醒该复习了、问问那门课要不要续上）；"
      + "不许报数字清单，不许催促式说教，不要像老师留作业。若此刻不适合提，可以完全不提。\n\n" : "")
    + "只输出一个 JSON，无其他文字：\n"
    + '{"need":true/false,"message":"若 need 为 true，写出角色想主动说的一句话（符合人设、简短自然、不超过60字）；否则为空字符串"}';
}

/* 同修摘要 → 注入 heartbeat 的文本。到期复习按 nd_study_reminded 做同日去重；
 * 未完课程不受复习去重影响（不是催促复习，只是把课接着上）。 */
function studyBriefText(summary, alreadyReminded){
  if(!summary) return "";
  var parts = [];
  var due = Math.max(0, parseInt(summary.due, 10) || 0);
  if(due > 0 && !alreadyReminded)
    parts.push("【到期复习】还有 " + due + " 张复习闪卡到期了。");
  var u = summary.unfinished;
  if(u && u.id){
    var step = Math.max(0, parseInt(u.step, 10) || 0);
    var total = Math.max(0, parseInt(u.total, 10) || 0);
    parts.push("【未完课程】「" + String(u.title || "未命名课程") + "」进行到第 " + step + "/" + total + " 步。");
  }
  /* v10：习惯目标复用同一条心跳通道；断签不催促、不惩罚，只提今天还没打卡。 */
  var hb = summary.habit;
  if(hb && hb.id){
    var hs = Math.max(0, parseInt(hb.streak, 10) || 0);
    parts.push("【习惯打卡】「" + String(hb.title || "习惯目标") + "」今天还没打卡"
      + (hs > 0 ? "，之前已连续 " + hs + " 天" : "") + "。");
  }
  if(!parts.length) return "";
  var extra = [];
  var streak = Math.max(0, parseInt(summary.streak, 10) || 0);
  if(streak > 0) extra.push("连续学习 " + streak + " 天");
  extra.push(summary.todayStudied ? "今天已经学过" : "今天还没学");
  return parts.join("\n") + "\n【节奏】" + extra.join("；") + "。";
}

/* 计算本次 heartbeat 是否/如何注入同修摘要（纯决策 + 到期复习日期守卫）。
 * 返回 {text, summary, due, unfinished, alreadyReminded, marked}；text 为空表示不注入。 */
function studyInjection(now){
  now = now == null ? Date.now() : now;
  var cfg = getCfg();
  if(cfg.studyRemind === false) return { text: "", skipped: "off" };
  if(typeof ND_STUDY === "undefined" || typeof ND_STUDY.dueSummary !== "function")
    return { text: "", skipped: "no-engine" };
  var summary = null;
  try{ summary = ND_STUDY.dueSummary(now); }
  catch(e){ return { text: "", skipped: "error" }; }
  if(!summary) return { text: "", skipped: "empty" };
  var due = Math.max(0, parseInt(summary.due, 10) || 0);
  var hasUnfinished = !!(summary.unfinished && summary.unfinished.id);
  var hasHabit = !!(summary.habit && summary.habit.id);
  if(!due && !hasUnfinished && !hasHabit) return { text: "", summary: summary, skipped: "empty" };
  var already = false;
  try{ already = !!(typeof ND_STUDY.remindedToday === "function" && ND_STUDY.remindedToday(now)); }
  catch(e){ already = false; }
  var text = studyBriefText(summary, already);
  if(!text) return { text: "", summary: summary, alreadyReminded: already, skipped: "already-reminded" };
  var injectedDue = (due > 0 && !already) ? due : 0;
  /* 这里只决策、不消耗守卫：runCheck 在模型成功投递（need=true 且有 message）后才落盘，
   * 否则 LLM 失败/角色选择沉默会把当天的到期复习提醒吃掉。 */
  return {
    text: text,
    summary: summary,
    due: injectedDue,
    unfinished: hasUnfinished ? summary.unfinished : null,
    habit: hasHabit ? summary.habit : null,
    alreadyReminded: already,
    marked: false,
    pendingDue: injectedDue,
  };
}

/* 从最近聊天记录取对话文本（由旧到新，最多 10 条） */
function historyTextOf(hist){
  return (hist || []).slice(-10).map(function(m){
    var who = m.role === "user" ? "玩家" : (m.speaker || "角色");
    return who + "：" + String(m.content || "").slice(0, 200);
  }).join("\n");
}

/* 解析 LLM 输出的 JSON（容忍 ``` 包裹） */
function parseResult(raw){
  if(!raw) return null;
  var t = String(raw).replace(/```json|```/g, "");
  var a = t.indexOf("{"), b = t.lastIndexOf("}");
  if(a < 0 || b <= a) return null;
  try{
    var o = JSON.parse(t.slice(a, b + 1));
    if(!o || typeof o !== "object") return null;
    return {need: !!o.need, message: String(o.message || "").slice(0, 200)};
  }catch(e){ return null; }
}

/* 执行一次检查：opts = {charName, hist, complete, model}
 * complete(cfg, messages, temperature) -> Promise<string>，与 RP_NET.complete 同签名 */
async function runCheck(opts){
  opts = opts || {};
  var cfg = getCfg();
  var items = cfg.items && cfg.items.length ? cfg.items : DEFAULT_ITEMS.slice();
  /* v6：有同修状态才注入；无状态 / 开关关 / 同日已提醒过复习时不污染原 prompt。 */
  var studyInfo = null;
  var studyText = "";
  if(typeof opts.studyText === "string"){
    studyText = opts.studyText;
  } else if(opts.study !== false){
    studyInfo = studyInjection(opts.now == null ? Date.now() : opts.now);
    studyText = studyInfo.text || "";
    if(!studyText) studyInfo = null;
  }
  var prompt = renderPrompt(items, historyTextOf(opts.hist), opts.charName, studyText);
  var raw = "";
  try{
    raw = await opts.complete({model: opts.model || ""},
      [{role: "user", content: prompt}], 0.5);
  }catch(e){
    return {ok: false, error: String((e && e.message) || e)};
  }
  var r = parseResult(raw);
  if(!r) return {ok: false, error: "模型输出解析失败"};
  /* 只有真正会投递的消息才消耗「到期复习」当日守卫。 */
  var delivered = !!(r.need && r.message);
  if(delivered && studyInfo && studyInfo.pendingDue > 0
    && typeof ND_STUDY !== "undefined" && typeof ND_STUDY.markReminded === "function"){
    try{ ND_STUDY.markReminded(opts.now == null ? Date.now() : opts.now); }catch(e){ /* ignore */ }
  }
  var entry = {ts: Date.now(), need: r.need, message: r.message, items: items.slice()};
  var c2 = getCfg();
  c2.log = (c2.log || []).concat([entry]).slice(-10);
  c2.lastCheck = Date.now();
  c2.roundsSince = 0;
  saveCfg(c2);
  return {
    ok: true,
    need: r.need,
    message: r.message,
    study: studyInfo ? {
      due: studyInfo.due || 0,
      unfinished: studyInfo.unfinished || null,
      habit: studyInfo.habit || null,
    } : null,
  };
}

return {
  KEY: KEY,
  FREQS: FREQS,
  DEFAULT_ITEMS: DEFAULT_ITEMS,
  getCfg: getCfg,
  saveCfg: saveCfg,
  intervalOf: intervalOf,
  studyBriefText: studyBriefText,
  studyInjection: studyInjection,
  renderPrompt: renderPrompt,
  historyTextOf: historyTextOf,
  parseResult: parseResult,
  runCheck: runCheck,
};
})();
