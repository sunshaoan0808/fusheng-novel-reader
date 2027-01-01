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
  low:     {name: "低",   desc: "很少",   rounds: 30},
  mid:     {name: "中",   desc: "偶尔",   rounds: 15},
  high:    {name: "高",   desc: "经常",   rounds: 8},
  extreme: {name: "极高", desc: "很频繁", rounds: 4},
};

/* 日常线的主动消息先掷 d10：1-3 沉默，4-5 问候，6-7 约定跟进，
 * 8-9 未完待续，10 同修复习。掷中但素材不存在时回退问候。 */
var TYPES = {
  greeting:     {name: "问候"},
  promise:      {name: "约定跟进"},
  continuation: {name: "未完待续"},
  study:        {name: "同修复习"},
};
var TYPE_NAMES = Object.keys(TYPES).reduce(function (o, k) { o[k] = TYPES[k].name; return o; }, {});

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
  return readCfgForUpdate() || defaults();
}

/* 仅缺键可初始化；读失败时禁止把显示用默认值写回。 */
function readCfgForUpdate(){
  var c = defaults();
  try{
    var raw = localStorage.getItem(KEY);
    if(raw === null) return c;
    var o = JSON.parse(raw);
    if(!o || typeof o !== "object" || Array.isArray(o)) return null;
    if(typeof o.enabled === "boolean") c.enabled = o.enabled;
    if(o.freq && FREQS[o.freq]) c.freq = o.freq;
    if(Array.isArray(o.items) && o.items.length)
      c.items = o.items.map(function(x){ return String(x); }).filter(function(x){ return x.trim(); });
    if(typeof o.model === "string") c.model = o.model;
    if(typeof o.studyRemind === "boolean") c.studyRemind = o.studyRemind;
    if(typeof o.roundsSince === "number") c.roundsSince = Math.max(0, Math.floor(o.roundsSince));
    if(typeof o.lastCheck === "number") c.lastCheck = o.lastCheck;
    if(Array.isArray(o.log)) c.log = o.log.slice(-10);
  }catch(e){ console.warn('[fusheng] heartbeat read failed'); return null; }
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
    return true;
  }catch(e){ console.warn('[fusheng] heartbeat save failed'); return false; }
}

function markDelivered(id){
  if(!id) return false;
  var c = readCfgForUpdate();
  if(!c) return false;
  var entry = c.log.filter(function(e){ return e.id === id; })[0];
  if(!entry) return false;
  entry.send = true;
  return saveCfg(c);
}
function appendCheck(entry){
  var c = readCfgForUpdate();
  if(!c) return false;
  c.log.push(entry);
  c.lastCheck = entry.ts;
  c.roundsSince = 0;
  return saveCfg(c);
}

/* 频率档对应的检查间隔（轮） */
function intervalOf(freq){ return (FREQS[freq] || FREQS.mid).rounds; }

/* 掷一枚十面骰。rng 可注入（测试用）；任何异常值都钳到 0..0.999999。
 * 返回 {die:1..10, send:boolean, type:"greeting|promise|continuation|study|"}。 */
function rollDice(rng){
  var r = typeof rng === "function" ? Number(rng()) : Math.random();
  if(!isFinite(r)) r = Math.random();
  r = Math.max(0, Math.min(0.999999, r));
  var die = 1 + Math.floor(r * 10);
  var type = die <= 3 ? "" : (die <= 5 ? "greeting" : (die <= 7 ? "promise" : (die <= 9 ? "continuation" : "study")));
  return {die: die, send: !!type, type: type};
}

/* 掷中类型后按素材回落：没有约定就不硬发「约定跟进」，退成问候。 */
function chooseType(roll, material){
  if(!roll || !roll.send) return "";
  var t = TYPES[roll.type] ? roll.type : "greeting";
  material = material || {};
  if(t === "promise" && !(Array.isArray(material.promises) && material.promises.length)) t = "greeting";
  if(t === "continuation" && !String(material.continuation || "").trim()) t = "greeting";
  if(t === "study" && !String(material.study || "").trim()) t = "greeting";
  return t;
}

/* 类型化 prompt：只把对应素材给模型，并明确要求接住原来的场景线。 */
function renderTypedPrompt(type, items, historyText, charName, material){
  material = material || {};
  var name = charName || "某角色";
  var head = "你是" + name + "的日常心跳生成器（只在 App 前台运行，不做后台推送）。"
    + "请以" + name + "本人的口吻，主动对玩家说一句话；只写这一句，不解释你在做什么。\n";
  var scene = String(material.scene || "").trim();
  var typeText = "";
  if(type === "promise"){
    typeText = "这次掷到「约定跟进」。你们之间记着这些约定：\n"
      + (material.promises || []).map(function(x){ return "- " + x; }).join("\n") + "\n"
      + "挑一件最自然的，提一句进度或问一句要不要兑现；不要列清单，不要催债式说教，不要一次追问多件事。";
  }else if(type === "continuation"){
    typeText = "这次掷到「未完待续」。上次停在这里：\n" + String(material.continuation || "").slice(0, 400) + "\n"
      + "沿这个场景或话头往下接一句，像刚离开片刻又回来；不要重开话题，不要总结前情，不要复述玩家说过的话。";
  }else if(type === "study"){
    typeText = "这次掷到「同修复习」。同修状态：\n" + String(material.study || "").slice(0, 500) + "\n"
      + "用你自己的口吻自然带一句（提醒复习、续课或打卡）；不许报数字清单，不许催促式说教，不要像老师留作业。若此刻不适合提，可以完全不提。";
  }else{
    typeText = "这次掷到「问候」。结合最近对话和当前场景，主动开口说一句日常的话："
      + "可以分享你此刻在做什么、看到什么，或轻轻接回上次的话头。不要盘问，不要连续发问。";
  }
  return head
    + (scene ? "【当前场景】\n" + scene + "\n（消息要接着这个场景说，不要凭空换地点/换时辰。）\n\n" : "")
    + typeText + "\n\n"
    + (type === "greeting" ? "你平时会留意：\n" + (items || []).map(function(x, i){ return (i + 1) + ". " + x; }).join("\n") + "\n\n" : "")
    + "最近对话（由旧到新）：\n" + (historyText || "（暂无）") + "\n\n"
    + "如果此刻实在不该开口，可以把 need 设为 false。\n"
    + "只输出一个 JSON，无其他文字：\n"
    + '{"need":true/false,"message":"若 need 为 true，写出角色想主动说的一句话（符合人设、简短自然、不超过60字）；否则为空字符串"}';
}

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

/* 计算本次 heartbeat 是否/如何注入同修摘要。
 * P0-10：不再各自聚合，改读 ND_STUDY.reminderCandidate（内部 getTodaySlice），
 * 选一条可行动任务并绑定 reminderId/taskId/导师；同日总量去重在账本里。
 * opts = {history, roleName, quiet, minuteBudget, reviewBudget}
 * 返回 {text, reminderId, messageId, taskId, tutor, due, unfinished, habit, marked}；
 * text 为空表示不注入。决策阶段不 ack，需等聊天历史真正写盘后调 ND_STUDY.ackReminder。 */
function studyInjection(now, opts){
  now = now == null ? Date.now() : now;
  opts = opts || {};
  var cfg = getCfg();
  if(cfg.studyRemind === false) return { text: "", skipped: "off" };
  /* 提醒总开关/安静时段：不请求同修文案；普通剧情心跳仍由调用方决定。 */
  try{
    if(typeof RP_AMBIENT !== "undefined" && RP_AMBIENT){
      if(typeof RP_AMBIENT.enabled === "function" && !RP_AMBIENT.enabled())
        return { text: "", skipped: "off" };
    }
  }catch(e){ /* 门控模块异常时继续走同修决策 */ }
  var quiet = opts.quiet;
  if(quiet == null){
    try{
      if(typeof RP_AMBIENT !== "undefined" && RP_AMBIENT && typeof RP_AMBIENT.isQuiet === "function")
        quiet = !!RP_AMBIENT.isQuiet(now);
    }catch(e){ quiet = false; }
  }
  if(quiet) return { text: "", skipped: "quiet" };
  if(typeof ND_STUDY === "undefined") return { text: "", skipped: "no-engine" };

  if(typeof ND_STUDY.reminderCandidate === "function"){
    var cand = null;
    try{
      cand = ND_STUDY.reminderCandidate({
        now: now, channel: "heartbeat", history: opts.history,
        roleName: opts.roleName, minuteBudget: opts.minuteBudget, reviewBudget: opts.reviewBudget
      });
    }catch(e){ return { text: "", skipped: "error" }; }
    if(!cand || !cand.ok)
      return { text: "", skipped: (cand && cand.skipped) || "empty", candidate: cand || null };
    var task = cand.task || {};
    var study = {
      due: task.kind === "review" ? Math.max(1, parseInt(cand.slice && cand.slice.reviewsDue, 10) || 1) : 0,
      unfinished: task.kind === "lesson" ? {
        id: (task.target && task.target.courseId) || "", title: task.title || "",
        step: Math.max(0, parseInt(task.done, 10) || 0), total: Math.max(0, parseInt(task.total, 10) || 0),
        pct: Math.max(0, parseInt(task.pct, 10) || 0)
      } : null,
      habit: task.kind === "habit" ? {
        id: (task.target && task.target.courseId) || "", title: task.title || "",
        streak: Math.max(0, parseInt(task.streak, 10) || 0)
      } : null,
      taskId: cand.taskId, tutor: cand.tutor, reminderId: cand.reminderId,
      messageId: cand.messageId, dueLocalDate: cand.dayKey
    };
    return {
      text: cand.text,
      summary: null,
      reminderId: cand.reminderId,
      messageId: cand.messageId,
      taskId: cand.taskId,
      tutor: cand.tutor,
      task: cand.task,
      due: study.due,
      unfinished: study.unfinished,
      habit: study.habit,
      alreadyReminded: false,
      marked: false,
      pendingDue: 0,
      study: study
    };
  }

  /* 兼容旧引擎（没有账本）：沿用 dueSummary 的只读摘要，仍不在此处消耗守卫。 */
  if(typeof ND_STUDY.dueSummary !== "function") return { text: "", skipped: "no-engine" };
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

/* 执行一次检查：opts = {charName, hist, complete, model, dice, rng, material, sceneText}
 * complete(cfg, messages, temperature) -> Promise<string>，与 RP_NET.complete 同签名。
 * dice=true 时先掷 d10：掷空不调模型（省一次调用），掷中才按类型生成。
 * 不传 dice 时保持旧行为（只做一次通用检查）。 */
async function runCheck(opts){
  opts = opts || {};
  var cfg = getCfg();
  var items = cfg.items && cfg.items.length ? cfg.items : DEFAULT_ITEMS.slice();
  var dice = opts.dice ? rollDice(opts.rng) : null;
  if(dice && !dice.send){
    var stored = appendCheck({ts: Date.now(), need: false, message: "",
      items: items.slice(), die: dice.die, type: "", skipped: "dice"});
    return {ok: true, stored: stored, need: false, message: "", send: false, die: dice.die, type: "", skipped: "dice"};
  }
  /* v6：有同修状态才注入；无状态 / 开关关 / 同日已提醒过复习时不污染原 prompt。
   * 骰子掷到非「同修复习」时不读同修摘要，也不消耗当日复习守卫。 */
  var studyInfo = null;
  var studyText = "";
  var wantStudy = !dice || dice.type === "study" || opts.type === "study";
  if(typeof opts.studyText === "string"){
    studyText = opts.studyText;
  } else if(wantStudy && opts.study !== false){
    studyInfo = studyInjection(opts.now == null ? Date.now() : opts.now, {
      history: opts.hist,
      roleName: opts.roleName,
      quiet: opts.quiet,
      minuteBudget: opts.minuteBudget,
      reviewBudget: opts.reviewBudget
    });
    studyText = studyInfo.text || "";
    if(!studyText) studyInfo = null;
  }
  var src = opts.material || {};
  var material = {
    promises: Array.isArray(src.promises) ? src.promises : [],
    continuation: String(src.continuation || ""),
    study: studyText,
    scene: String(opts.sceneText || src.scene || ""),
  };
  var type = dice ? chooseType(dice, material) : (opts.type ? chooseType({send: true, type: opts.type}, material) : "");
  var prompt = type
    ? renderTypedPrompt(type, items, historyTextOf(opts.hist), opts.charName, material)
    : renderPrompt(items, historyTextOf(opts.hist), opts.charName, studyText);
  var raw = "";
  try{
    raw = await opts.complete(typeof LLM !== "undefined" ? LLM.resolve("heartbeat") : {model: opts.model || ""},
      [{role: "user", content: prompt}], 0.5);
  }catch(e){
    return {ok: false, error: String((e && e.message) || e), die: dice ? dice.die : 0, type: type};
  }
  var r = parseResult(raw);
  if(!r) return {ok: false, error: "模型输出解析失败", die: dice ? dice.die : 0, type: type};
  var delivered = !!(r.need && r.message);
  /* P0-10：这里不再 ack/写日期守卫。runCheck 只返回候选消息与 reminderId；
   * 实际消费方把消息写进聊天历史并确认落盘后，才调 ND_STUDY.ackReminder。
   * 模型失败、角色沉默、历史写失败都不会吃掉当天额度。 */
  var logId = Date.now().toString(36) + '-' + Math.random().toString(36).slice(2);
  var entry = {id:logId, ts: Date.now(), need: r.need, message: r.message, items: items.slice(),
    die: dice ? dice.die : 0, type: type || "", send: false, candidate:delivered,
    reminderId: studyInfo && studyInfo.reminderId ? studyInfo.reminderId : ""};
  return {
    ok: true,
    stored: appendCheck(entry),
    logId: logId,
    need: r.need,
    message: r.message,
    send: delivered,
    die: dice ? dice.die : 0,
    type: type || "",
    reminderId: studyInfo && studyInfo.reminderId ? studyInfo.reminderId : "",
    messageId: studyInfo && studyInfo.messageId ? studyInfo.messageId : "",
    taskId: studyInfo && studyInfo.taskId ? studyInfo.taskId : "",
    tutor: studyInfo && studyInfo.tutor ? studyInfo.tutor : null,
    study: studyInfo && studyInfo.study ? {
      due: (studyInfo.study && studyInfo.study.due) || 0,
      unfinished: (studyInfo.study && studyInfo.study.unfinished) || null,
      habit: (studyInfo.study && studyInfo.study.habit) || null,
      taskId: (studyInfo.study && studyInfo.study.taskId) || "",
      tutor: (studyInfo.study && studyInfo.study.tutor) || null,
      reminderId: (studyInfo.study && studyInfo.study.reminderId) || ""
    } : (studyInfo ? {
      due: studyInfo.due || 0,
      unfinished: studyInfo.unfinished || null,
      habit: studyInfo.habit || null,
    } : null),
  };
}

return {
  KEY: KEY,
  markDelivered: markDelivered,
  FREQS: FREQS,
  TYPES: TYPES,
  TYPE_NAMES: TYPE_NAMES,
  DEFAULT_ITEMS: DEFAULT_ITEMS,
  getCfg: getCfg,
  readCfgForUpdate: readCfgForUpdate,
  saveCfg: saveCfg,
  intervalOf: intervalOf,
  rollDice: rollDice,
  chooseType: chooseType,
  renderTypedPrompt: renderTypedPrompt,
  studyBriefText: studyBriefText,
  studyInjection: studyInjection,
  renderPrompt: renderPrompt,
  historyTextOf: historyTextOf,
  parseResult: parseResult,
  runCheck: runCheck,
};
})();
