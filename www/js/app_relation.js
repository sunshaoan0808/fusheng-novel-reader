/* 浮生 · app 分段 27：关系档案（角色页 Tab + 经典收录架入口）
 * 2026-12-12 新增（非迁移）：只读展示已有关系记忆（好感/约定/共同经历/学习记录），
 * 不新增采集、不写存储。数据聚合在 rp/relation_archive.js。 */
let REL_ARCHIVE = { runId: null, name: null, back: null };

function relNum(v, max) {
  var n = parseInt(v, 10);
  if (!isFinite(n)) n = 0;
  return Math.max(0, Math.min(max == null ? 100 : max, n));
}
function relBar(pct) {
  return `<div class="favbar" role="progressbar" aria-valuenow="${relNum(pct, 100)}" aria-valuemin="0" aria-valuemax="100">`
    + `<i style="width:${relNum(pct, 100)}%"></i></div>`;
}
/* K12 player view: read the authoritative K2 bucket directly, NOT createStore.load
 * (which may persist a legacy migration). K8 reasons are read from impact_event.
 * Display is never an updater, a gate, or evidence of automatic forgiveness. */
// 只投影本次 collect 的可见条目，不读原始聊天，不把短记写回事实账本。
function relPerspectiveNote(a, stage, mode){
  if(!a || !a.runId || !a.name || String(a.runId) !== String(REL_ARCHIVE.runId) || a.name !== REL_ARCHIVE.name) return "";
  var event = (a.experiences || [])[0], pact = (a.promises || [])[0];
  function excerpt(entry){
    var chars = Array.from(String(entry.text));
    return esc(chars.slice(0, 80).join("") + (chars.length > 80 ? "…" : ""));
  }
  var lines = [];
  if(event && event.text) lines.push(`我还记得那一幕。经历簿上写着：「${excerpt(event)}」。`);
  if(pact && pact.text) lines.push(`翻到约定那页，我看见这一条：「${excerpt(pact)}」。`);
  if(lines.length) lines.push(mode === "正常相处" ? "我先记到这里。" : "这些事我没忘，但眼下，我还想留点距离。");
  return `<details class="card"><summary>生成关系短记 · ${esc(a.name)}视角</summary>`
    + `<div class="hint">${esc(stage)} · ${esc(mode)} · 依据当前档案整理，非对话原文</div>`
    + `<p>${lines.join("") || "我还没有可以写下的共同经历或约定。"}</p></details>`;
}
function relPlayerFeedback(runId, name, archive){
  var state = null, r = null;
  try{
    var raw = localStorage.getItem("rp_relation_state_v1:" + JSON.stringify([String(runId), name]));
    if(raw){
      state = JSON.parse(raw);
      if(!state || state.schema_version !== 1 || !state.relations || !Array.isArray(state.events)) throw new Error("invalid relation state");
      r = Object.prototype.hasOwnProperty.call(state.relations, name) ? state.relations[name] : null;
      if(r && (!["relation_base", "mood", "guard", "resentment"].every(function(k){return typeof r[k] === "number" && isFinite(r[k]);}) || typeof r.betrayed !== "boolean" || typeof r.relation_mode !== "string")) throw new Error("invalid relation dimensions");
    }
  }catch(e){ return `<h2 class="sec">好感 · 关系反馈</h2><div class="card" role="status">关系状态读取失败；未覆盖已有数据。请检查存档后重试。</div>`; }
  var favor = archive && archive.favor;
  var stage = favor && favor.levelName || "尚未建立阶段";
  if(r && typeof RP_STAGE_GATE !== "undefined") stage = RP_STAGE_GATE.stageInfo(r.stage == null ? {relation_base:r.relation_base} : r.stage).name;
  // Legacy names remain authoritative when no explicit K2 stage is recorded.
  if(r && r.stage == null && typeof RP_STAGE_GATE === "undefined" && favor && favor.levelName) stage = favor.levelName;
  var modes = {normal:"正常相处", cold_war:"冷战", hostile:"敌对", blackened:"黑化", guarded_recovery:"谨慎修复"};
  var mode = r && modes[r.relation_mode] || "正常相处";
  var events = state ? state.events.filter(function(e){
    return (e.changes || []).some(function(c){return c.name === name;}) || e.source && e.source.target_id === name;
  }) : [];
  var latest = events.length ? events[events.length - 1] : null;
  var attributed = state ? (state.impact_event || []).filter(function(e){
    return e.name === name && e.attribution && e.attribution.target_id === name;
  }) : [];
  var row = latest && attributed.filter(function(e){return e.source_event_id === latest.id || (latest.source.attribution_id && e.attribution.id === latest.source.attribution_id);}).pop();
  var reason = row && row.attribution.reason || latest && latest.source && latest.source.reason || "暂无可追溯变化；不从好感数值猜测原因。";
  var trend = "暂无可追溯趋势";
  if(latest && latest.source.kind !== "legacy_favor"){
    if(r && (r.betrayed || r.relation_mode !== "normal" || r.guard > 0 || r.resentment > 0)) trend = "仍需谨慎相处";
    else if(r && r.mood > 0) trend = "短期气氛回暖，长期关系仍需持续证明";
    else if(r && r.mood < 0) trend = "短期气氛偏冷，不等于永久掉阶";
    else trend = "当前气氛平稳，不代表底线已解除";
  }
  if(row && row.attribution.repair_status === 'recorded'){
    trend = '已记录修复行动，信任仍需重建';
    reason = '已尊重边界；原拒绝原因：' + reason;
  }else if(latest && latest.source.kind === 'relation_updater' && !row && latest.source.elapsed){
    reason = '剧情推进，短期情绪向基线回归。';
  }
  var absence = state && (state.absence_ledger || []).some(function(e){return e.name === name && latest && e.source_event_id === latest.id;});
  if(absence) reason = latest.source.reason || "久别后的重逢已留下记录；先回应未见面的感受，不把缺席当成自动掉阶。";
  var advice = row && row.attribution.refusal && (row.attribution.refusal.repair_conditions || []).map(function(c){return c.description;}).filter(Boolean);
  var next = advice && advice.length ? advice.join("；") : "尊重当前边界，先兑现一个已有约定，再以持续一致的行动建立信任。";
  var debug = r ? JSON.stringify(r, null, 2) : favor ? JSON.stringify({legacy_favor:favor.value}, null, 2) : "暂无精确状态";
  var backlog = "";
  try{
    var count = typeof RP_RELATION_WIRE !== "undefined" ? RP_RELATION_WIRE.pendingCount(runId, name) :
      JSON.parse(localStorage.getItem("rp_relation_pending_v1:" + JSON.stringify([runId, name])) || "[]").length;
    if(count) backlog = `<div class="hint" role="status">${count < 0 ? "关系补算队列读取失败" : "有 " + count + " 轮关系变化尚未落账"}；下次进入聊天或回复时重试。</div>`;
  }catch(e){ backlog = '<div role="status">关系补算队列读取失败，请检查存档。</div>'; }
  return `<h2 class="sec">好感 · 关系反馈</h2>${backlog}<div class="card rel-player-feedback" role="status">`
    + `<div class="kvline"><b>阶段：${esc(stage)}</b> · ${esc(mode)}</div>`
    + `<div class="kvline">趋势：${esc(trend)}</div><div class="kvline">变化原因：${esc(reason)}</div>`
    + `<div class="kvline">下一步建议：${esc(next)}</div>`
    + `<div class="hint">回暖入口快，信任重建慢。重逢先回应感受；道歉、切档或时间流逝不会自动清除戒备、仇怨与背叛，修复记录也不代表已经原谅。</div>`
    + `</div><details class="rel-debug"><summary>调试 · 查看精确关系状态</summary><pre>${esc(debug)}</pre></details>`
    + relPerspectiveNote(archive, stage, mode);
}
function relFavorCard(a) {
  return relPlayerFeedback(a.runId || REL_ARCHIVE.runId, a.name || REL_ARCHIVE.name, a);
}
function relSourceBadge(entry, archive){
  if(typeof memorySourceBadge !== "function") return "";
  const runId = archive.runId || REL_ARCHIVE.runId, name = archive.name || REL_ARCHIVE.name;
  return memorySourceBadge(entry, memorySourceHistory(runId, name), runId, name);
}
function relPromiseCard(a) {
  var rows = (a.promises || []).map(p => {
    var topic = p.topic ? `${esc(p.topic)} · ` : "";
    return `<div class="alb-fact">· ${topic}${esc(p.text)}${relSourceBadge(p, a)}</div>`;
  }).join("");
  return `<h2 class="sec">${icon("scroll", 14)} 约定 <span class="kv">${(a.promises || []).length}</span></h2>`
    + `<div class="card">`
    + (rows || `<div class="empty">还没有记下的约定。聊天里说定的事，会随记忆自己长出来。</div>`)
    + `</div>`;
}
function relExperienceCard(a) {
  var rows = (a.experiences || []).map(x => `<div class="alb-fact">· <span class="badge">${esc(x.kind || "共同经历")}</span> ${esc(x.text)}${relSourceBadge(x, a)}</div>`).join("");
  return `<h2 class="sec">${icon("star", 14)} 共同经历 <span class="kv">${(a.experiences || []).length}</span></h2>`
    + `<div class="card">`
    + (rows || `<div class="empty">你们共同的经历还没被记下来。多一起经历几件事，这里会慢慢变厚。</div>`)
    + `</div>`;
}
function relStudyCard(a) {
  var s = a.study || {};
  var rows = (s.courses || []).map(c => `<div class="card" style="padding:10px 0;background:transparent;border:0;border-bottom:1px solid var(--line)">`
    + `<div class="kvline"><b>${esc(c.title || "同修课程")}</b>${c.completed ? ` <span class="badge">已走完</span>` : ""}`
    + `${c.due ? ` <span class="badge warn">${relNum(c.due, 999)} 张待复习</span>` : ""}</div>`
    + relBar(c.pct)
    + `<div class="kvline" style="opacity:.72">${relNum(c.done, 9999)}/${relNum(c.total, 9999)} 步</div></div>`).join("");
  /* 课堂编组记录（陪练/考官/记录员）：来自已有的课程进度，只读摊开。 */
  var sessRows = (s.sessions || []).map(x => {
    var roles = (x.roles || []).map(r => esc(r && r.role)).filter(Boolean).join("、");
    return `<div class="alb-fact">· <span class="badge">${roles || "编组"}</span> ${esc(x.title || "同修课程")}`
      + (x.day ? ` · <span class="kv">${esc(x.day)}</span>` : "")
      + (x.completed ? ` <span class="badge">已走完</span>` : "")
      + `<span class="kv"> · ${relNum(x.done, 9999)}/${relNum(x.total, 9999)} 步</span></div>`;
  }).join("");
  var meta = [];
  if (s.courses && s.courses.length) {
    meta.push(`同修 ${s.courses.length} 门`);
    meta.push(`共走 ${relNum(s.done, 99999)}/${relNum(s.total, 99999)} 步`);
    if (s.due) meta.push(`待复习 ${relNum(s.due, 999)} 张`);
    if (s.streak) meta.push(`连续 ${relNum(s.streak, 3650)} 天`);
    if (s.lastDay) meta.push(`最近一起学习 ${esc(s.lastDay)}`);
    if (s.diaryCount) meta.push(`同修日记 ${relNum(s.diaryCount, 999)} 篇`);
  }
  if (s.sessions && s.sessions.length) meta.push(`编组 ${relNum(s.sessions.length, 99)} 课`);
  var coursesBlock = (s.courses && s.courses.length)
    ? `<div class="kvline" style="opacity:.78">${meta.join(" · ")}</div>${rows}` : "";
  var sessionBlock = (s.sessions && s.sessions.length)
    ? `<div class="kvline" style="opacity:.78;margin-top:10px">课堂编组 · ${relNum(s.sessions.length, 99)} 课</div>${sessRows}`
    : "";
  var hasStudy = (s.courses && s.courses.length) || (s.sessions && s.sessions.length);
  return `<h2 class="sec">${icon("brain", 14)} 学习记录 <span class="kv">${(s.courses || []).length}</span></h2>`
    + `<div class="card">`
    + (hasStudy ? (coursesBlock || `<div class="kvline" style="opacity:.78">${meta.join(" · ")}</div>`) + sessionBlock
      : `<div class="empty">你们还没有一起上过同修课。去书架「今日同修」开一门，这里会跟着长。</div>`)
    + `</div>`;
}
/* ── 关系编年史（2026-12-17）：从全量只读档案 + 已有聊天对白拼 Markdown ──
 * 不调 LLM、不新采集、不写存储；分章各自封顶（REL_CHRON_CAP），数据稀疏给空态。 */
var REL_CHRON_CAP = 8;
var REL_CHRON_QUOTE_MAX = 6;
var REL_CHRON_TURN_RE = /(误会|争吵|冲突|决裂|离别|告别|重逢|背叛|拒绝|告白|道歉|受伤|危机|转折|反目|誓言)/;
var REL_CHRON_KEY_RE = /[？?…]|喜欢|讨厌|答应|等你|别忘|回头|下次|再见|永远|不要|对不起|谢谢|誓言|约定/;
function relChronSafe(v) {
  /* Markdown 纯文本：换行压成空格，不做 HTML 实体转义（编年史只进 .md 下载，不拼 HTML）。 */
  return String(v == null ? "" : v).replace(/[\r\n\t]+/g, " ").replace(/\s+/g, " ").trim();
}
function relChronTime(ts) {
  var t = parseInt(ts, 10) || 0;
  if (!t) return "";
  try {
    var d = new Date(t);
    var p = function (n) { return (n < 10 ? "0" : "") + n; };
    return d.getFullYear() + "-" + p(d.getMonth() + 1) + "-" + p(d.getDate()) + " " + p(d.getHours()) + ":" + p(d.getMinutes());
  } catch (e) { return ""; }
}
function relChronDay(ts) {
  var s = relChronTime(ts);
  return s ? s.split(" ")[0] : "";
}
function relChronFavorName(value) {
  var v = relNum(value, 100);
  var floors = [0, 20, 40, 60, 80];
  var names = ["疏远", "平淡", "友善", "亲近", "倾心"];
  var i = 0;
  for (var k = 0; k < floors.length; k++) if (v >= floors[k]) i = k;
  return { value: v, name: names[i] };
}
function relChronQuotes(hist, name) {
  var list = Array.isArray(hist) ? hist : [];
  var out = [];
  list.forEach(function (m) {
    if (!m || !m.content) return;
    if (m.role !== "user" && m.role !== "assistant") return;
    var text = relChronSafe(m.content).replace(/\s+/g, " ");
    if (!text || text.length < 4) return;
    if (text.length > 90) text = text.slice(0, 88) + "…";
    var who = m.role === "user" ? "我" : String(name || m.speaker || "对方");
    out.push({ who: who, text: text, ts: parseInt(m.ts, 10) || 0, key: REL_CHRON_KEY_RE.test(text) });
  });
  var picked = out.filter(function (x) { return x.key; });
  if (!picked.length) picked = out.slice(-REL_CHRON_QUOTE_MAX);
  picked.sort(function (a, b) { return (a.ts || 0) - (b.ts || 0); });
  return picked.slice(-REL_CHRON_QUOTE_MAX);
}
function relChronFileSafe(s) {
  return String(s == null ? "" : s).replace(/[\\\/:*?"<>|\r\n\t]/g, "").trim().slice(0, 40) || "角色";
}
function relChronStamp(ts) {
  var d = new Date(ts || Date.now());
  var p = function (n) { return (n < 10 ? "0" : "") + n; };
  return d.getFullYear() + p(d.getMonth() + 1) + p(d.getDate());
}
function relChronDownload(fileName, text) {
  try {
    if (typeof Blob !== "undefined" && typeof URL !== "undefined" && URL.createObjectURL
        && typeof document !== "undefined" && document && typeof document.createElement === "function" && document.body) {
      var blob = new Blob([text], { type: "text/markdown;charset=utf-8" });
      var url = URL.createObjectURL(blob);
      var a = document.createElement("a");
      try {
        a.href = url;
        a.download = fileName;
        document.body.appendChild(a);
        a.click();
      } catch (e2) {
        /* click/挂载被拦：本通道未建立下载，立即回收 objectURL 与锚点，再落到下面的备用通道 */
        try { URL.revokeObjectURL(url); } catch (e3) { /* ignore */ }
        try { a.remove(); } catch (e3) { /* ignore */ }
        throw e2;
      }
      setTimeout(function () { try { URL.revokeObjectURL(url); } catch (e) { /* ignore */ } try { a.remove(); } catch (e) { /* ignore */ } }, 800);
      return true;
    }
  } catch (e) { console.warn('[fusheng]', e && e.message || e); }
  try {
    if (typeof downloadRaw === "function") { downloadRaw(fileName, text, "text/markdown;charset=utf-8"); return true; }
  } catch (e) { console.warn('[fusheng]', e && e.message || e); }
  try { if (typeof copyText === "function") copyText(text); } catch (e) { /* ignore */ }
  return false;
}
function buildRelationChronicle(raw, hist, opts) {
  raw = raw || {};
  opts = opts || {};
  var name = String(raw.name || opts.name || "");
  var now = opts.now || Date.now();
  var fav = raw.favor || null;
  var favNow = fav ? { value: relNum(fav.value, 100),
    name: relChronSafe(fav.levelName || relChronFavorName(fav.value).name) } : null;
  var items = [];
  (raw.promises || []).forEach(function (p) {
    var t = relChronSafe(p && p.text);
    if (!t) return;
    var topic = relChronSafe((p && p.topic) || "");
    items.push({ kind: "约定", text: topic ? (topic + "：" + t) : t, impact: "",
      ts: parseInt(p && p.ts, 10) || 0, turn: false });
  });
  (raw.experiences || []).forEach(function (e) {
    var t = relChronSafe(e && e.text);
    if (!t) return;
    var kind = relChronSafe((e && e.kind) || "事件");
    var impact = relChronSafe((e && e.impact) || "");
    var turn = kind === "关系" || !!impact || REL_CHRON_TURN_RE.test(t);
    items.push({ kind: kind, text: t, impact: impact, ts: parseInt(e && e.ts, 10) || 0, turn: turn });
  });
  items.sort(function (a, b) {
    var ta = a.ts || 0, tb = b.ts || 0;
    if (ta && tb) return ta - tb;
    if (ta) return -1;
    if (tb) return 1;
    return 0;
  });
  var ch1 = [], ch2 = [], ch3 = [];
  var rest = [];
  items.forEach(function (x) {
    if (/初见|初遇/.test(x.kind)) { x.ch = 1; ch1.push(x); return; }
    if (x.turn) { x.ch = 3; ch3.push(x); return; }
    rest.push(x);
  });
  if (!ch1.length && rest.length) { rest[0].ch = 1; ch1.push(rest.shift()); }
  rest.forEach(function (x) { x.ch = 2; ch2.push(x); });
  if (!ch2.length && ch1.length > 1) { var moved = ch1.pop(); moved.ch = 2; ch2.push(moved); }
  var quotes = relChronQuotes(hist, name);
  var study = raw.study || {};
  var studyText = "";
  if (study.courses && study.courses.length) {
    var parts = ["同修 " + study.courses.length + " 门", "已走 " + relNum(study.done, 9999) + "/" + relNum(study.total, 9999) + " 步"];
    if (study.due) parts.push("待复习 " + relNum(study.due, 999) + " 张");
    if (study.lastDay) parts.push("最近一起学习 " + relChronSafe(study.lastDay));
    studyText = parts.join(" · ");
  }
  var changes = items.filter(function (x) { return x.turn; });
  var rawCount = (raw.promises || []).length + (raw.experiences || []).length
    + ((study.courses && study.courses.length) || 0) + ((study.sessions && study.sessions.length) || 0);
  var sparse = rawCount === 0 && quotes.length === 0;
  var lines = [];
  lines.push("# 关系编年史 · " + relChronSafe(name || "未命名角色"));
  lines.push("");
  lines.push("> 生成于 " + relChronTime(now) + " · 本地只读拼接（已有记忆、羁绊簿、好感与同修记录 + 已有聊天对白），不调用 LLM，不新增采集。");
  lines.push("");
  if (favNow) lines.push("- 好感：" + favNow.name + "（" + favNow.value + "/100）");
  lines.push("- 约定 " + ((raw.promises || []).length) + " 条 · 共同经历 " + ((raw.experiences || []).length) + " 条 · 同修课 " + ((study.courses && study.courses.length) || 0) + " 门");
  lines.push("");
  lines.push("## 好感档位变更点");
  lines.push("");
  if (favNow) lines.push("- 当下档位：" + favNow.name + "（" + favNow.value + "/100）");
  if (changes.length) {
    changes.slice(0, 5).forEach(function (x) {
      var day = relChronDay(x.ts);
      lines.push("- " + (day ? day + " · " : "") + "【" + x.kind + "】" + x.text + (x.impact ? "（关系影响：" + x.impact + "）" : ""));
    });
    if (changes.length > 5) lines.push("- （另有 " + (changes.length - 5) + " 条关系变化记录未展开）");
  } else {
    lines.push("- 还没有记录到明确的关系变化点（记忆里的关系类事件会出现在这里）。");
  }
  lines.push("");
  function chapterBlock(title, list) {
    var out = ["## " + title, ""];
    if (!list.length) out.push("（这一段还没有被记下来的事。）");
    else {
      var shown = list.slice(0, REL_CHRON_CAP);
      shown.forEach(function (x) {
        var day = relChronDay(x.ts);
        out.push("- " + (day ? day + " · " : "") + "【" + x.kind + "】" + x.text + (x.impact ? "（关系影响：" + x.impact + "）" : ""));
      });
      if (list.length > shown.length) out.push("", "（另有 " + (list.length - shown.length) + " 条，为免流水账已省略。）");
    }
    out.push("");
    return out;
  }
  [].push.apply(lines, chapterBlock("一、初遇", ch1));
  [].push.apply(lines, chapterBlock("二、升温", ch2));
  [].push.apply(lines, chapterBlock("三、转折", ch3));
  lines.push("## 四、当下");
  lines.push("");
  if (favNow) lines.push("- 当前好感：" + favNow.name + "（" + favNow.value + "/100）");
  var recentPromises = (raw.promises || []).slice().sort(function (a, b) { return (parseInt(b && b.ts, 10) || 0) - (parseInt(a && a.ts, 10) || 0); }).slice(0, 3);
  if (recentPromises.length) {
    lines.push("- 仍记在档里的约定：");
    recentPromises.forEach(function (p) {
      var t = relChronSafe(p && p.text);
      if (t) lines.push("  - 「" + t + "」");
    });
  }
  var recentExp = (raw.experiences || []).slice().sort(function (a, b) { return (parseInt(b && b.ts, 10) || 0) - (parseInt(a && a.ts, 10) || 0); }).slice(0, 3);
  if (recentExp.length) {
    lines.push("- 最近被记下的事：");
    recentExp.forEach(function (e) {
      var t = relChronSafe(e && e.text);
      var day = relChronDay(e && e.ts);
      if (t) lines.push("  - " + (day ? day + " · " : "") + "【" + relChronSafe(e.kind || "经历") + "】" + t);
    });
  }
  if (studyText) lines.push("- 同修：" + studyText);
  if (!favNow && !recentPromises.length && !recentExp.length && !studyText) lines.push("（当下还没有可写的状态。）");
  lines.push("");
  lines.push("## 关键对白摘引");
  lines.push("");
  if (quotes.length) {
    quotes.forEach(function (q) {
      var when = relChronTime(q.ts);
      lines.push("- " + q.who + "：「" + q.text + "」" + (when ? "（" + when + "）" : ""));
    });
  } else {
    lines.push("（聊天记录里还没有可摘引的关键对白。）");
  }
  lines.push("");
  if (sparse) {
    lines.push("> 这段关系目前的记忆、约定、同修和对白都还太少，编年史只有骨架，先去聊几句再回来生成。");
    lines.push("");
  }
  return { markdown: lines.join("\n"), sparse: sparse, quotes: quotes.length,
    chapters: { chujian: ch1.length, shengwen: ch2.length, zhuanzhe: ch3.length } };
}
window.buildRelationChronicle = buildRelationChronicle;
window.generateRelationChronicle = function () {
  var runId = REL_ARCHIVE.runId, name = REL_ARCHIVE.name;
  var raw = {};
  try {
    if (typeof RP_RELARCHIVE !== "undefined" && RP_RELARCHIVE && typeof RP_RELARCHIVE.collectRaw === "function")
      raw = RP_RELARCHIVE.collectRaw(runId, name);
  } catch (e) { console.warn('[fusheng]', e && e.message || e); raw = {}; }
  var hist = [];
  try {
    if (typeof getHistSafe === "function") hist = getHistSafe("nd_chat_" + String(runId || "") + "_" + String(name || ""));
  } catch (e) { hist = []; }
  var doc = buildRelationChronicle(raw, hist, { name: name });
  var slot = (typeof document !== "undefined" && document && typeof document.getElementById === "function")
    ? document.getElementById("rel-chron-slot") : null;
  if (doc.sparse) {
    var empty = (typeof uiEmptyState === "function")
      ? uiEmptyState({title: "编年史还写不出来", reason: "这段关系目前的记忆、约定、同修和对白都还太少，先去聊几句、约几件事，再回来生成。", primaryLabel: "去聊天", primaryAction: "relationArchiveBack()", secondaryLabel: "回到书架", secondaryAction: "setNav('product')", icon: "记"})
      : '<div class="empty">这段关系目前的记忆、约定、同修和对白都还太少，先去聊几句再回来生成。</div>';
    if (slot) slot.innerHTML = empty;
    if (typeof rpToast === "function") rpToast("关系还太薄，编年史暂时写不出来");
    return { ok: false, sparse: true, markdown: "" };
  }
  var fname = "关系编年史_" + relChronFileSafe(name) + "_" + relChronStamp(Date.now()) + ".md";
  try { window.__relChronLast = { fileName: fname, markdown: doc.markdown }; } catch (e) { /* ignore */ }
  var dlOk = relChronDownload(fname, doc.markdown);
  if (slot) slot.innerHTML = `<div class="hint" id="rel-chron-done">`
    + (dlOk ? `已生成并开始下载：${esc(fname)}`
             : `已生成，但未能自动开始下载，请检查下载权限后重试。文档名：${esc(fname)}`)
    + `（初遇 ${escH(doc.chapters.chujian)} · 升温 ${escH(doc.chapters.shengwen)} · 转折 ${escH(doc.chapters.zhuanzhe)} · 对白摘引 ${escH(doc.quotes)} 条）</div>`;
  if (typeof rpToast === "function") rpToast(dlOk ? "编年史已生成" : "编年史已生成，但下载未启动");
  return { ok: true, sparse: false, downloaded: dlOk, fileName: fname, markdown: doc.markdown };
};

function relDynamicHistoryCard(a){
  if(typeof AGENT_RELATIONS === "undefined") return "";
  var dyn = AGENT_RELATIONS.getDyn(a.runId, a.name) || [];
  if(!dyn.length) return "";
  return `<div class="card"><h3>关系历史</h3>` + dyn.map(function(d){
    var history = Array.isArray(d.history) ? d.history : [];
    return `<div class="alb-fact">${esc(d.a)} → ${esc(d.b)}${d.locked ? " · 已锁定" : ""}<div>${esc(d.summary || "")}</div>`
      + (history.length ? `<button class="btn ghost" data-rel-a="${esc(d.a)}" data-rel-b="${esc(d.b)}" onclick="relRollback(this)">回滚到上一版（可再次回滚撤销）</button><details><summary>历史 ${history.length} 条</summary>${history.slice().reverse().map(function(h){return `<div>${esc(h.summary || "")} · ${esc(h.type || "")}</div>`;}).join("")}</details>` : `<div class="hint">暂无历史；下一次关系变化时开始记录。</div>`) + `</div>`;
  }).join("") + `</div>`;
}
window.relRollback = function(button){
  var r = AGENT_RELATIONS.rollbackRelation(REL_ARCHIVE.runId, REL_ARCHIVE.name, button.getAttribute("data-rel-a"), button.getAttribute("data-rel-b"));
  if(!r.ok){ rpToast(r.err === "save" ? "回滚保存失败，关系未改变。" : "暂无可回滚的关系历史。"); return; }
  openRelationArchive(REL_ARCHIVE.runId, REL_ARCHIVE.name, REL_ARCHIVE.back);
};
function renderRelationArchiveBody(runId, name) {
  /* 详情 Tab 直渲不经 openRelationArchive：同步当前角色，防编年史生成到陈角色身上；
   * back 保留 openRelationArchive 设置的值不冲掉。 */
  if (runId) REL_ARCHIVE = { runId: runId, name: name, back: REL_ARCHIVE.back };
  if (typeof RP_RELARCHIVE === "undefined" || !RP_RELARCHIVE || typeof RP_RELARCHIVE.collect !== "function")
    return uiEmptyState({kind:"error", title:"关系档案暂时不可用", reason:"关系档案模块没有加载完成，请返回来源页面后再试。", primaryLabel:"重试", primaryAction:"openRelationArchive(REL_ARCHIVE.runId,REL_ARCHIVE.name,REL_ARCHIVE.back)", secondaryLabel:"返回", secondaryAction:"relationArchiveBack()", icon:"!"});
  var a = null;
  try { a = RP_RELARCHIVE.collect(runId, name); }
  catch (e) { console.warn('[fusheng]', e && e.message || e); return uiEmptyState({kind:"error", title:"关系档案读取失败", reason:"本次读取没有完成，已有聊天和同修数据不会被改动。", primaryLabel:"重试", primaryAction:"openRelationArchive(REL_ARCHIVE.runId,REL_ARCHIVE.name,REL_ARCHIVE.back)", secondaryLabel:"返回", secondaryAction:"relationArchiveBack()", icon:"!"}); }
  if (!a) return uiEmptyState({title:"还没有关系档案", reason:"这段关系还没有留下可整理的聊天、约定或同修记录。", primaryLabel:"去聊天", primaryAction:"relationArchiveBack()", secondaryLabel:"回到书架", secondaryAction:"setNav('product')", icon:"记"});
  var n = a.counts || {};
  return `<h2 class="sec">${icon("users", 14)} 关系档案 · ${esc(name || a.name || "")}</h2>`
    + `<div class="hint" style="margin:2px 0 10px">这叠档案只从已有的记忆、羁绊、好感与同修记录里整理，不新采集；相处越久，卡片越厚。</div>`
    + `<div class="btnrow" style="margin:2px 0 10px"><button class="btn" onclick="generateRelationChronicle()">${icon("download", 14)} 生成编年史</button></div>`
    + `<div id="rel-chron-slot"></div>`
    + `<div class="specgrid" style="grid-template-columns:repeat(3,1fr)">`
    + `<div class="spec"><div class="v">${relNum(n.promises, 999)}</div><div class="k">约定</div></div>`
    + `<div class="spec"><div class="v">${relNum(n.experiences, 999)}</div><div class="k">共同经历</div></div>`
    + `<div class="spec"><div class="v">${relNum(n.studyCourses, 999)}</div><div class="k">同修课</div></div>`
    + `</div>`
    + relFavorCard(a)
    + relPromiseCard(a)
    + relExperienceCard(a)
    + relDynamicHistoryCard(a)
    + relStudyCard(a)
    + `<div class="hint" style="margin-top:12px">${a.hasAny ? "档案会随着聊天、约定和同修继续变厚。" : "刚认识时档案很薄，这是正常的；聊过、约过、一起学过之后，它会自己长。"}</div>`
    + `<div style="height:96px"></div>`;
}
window.renderRelationArchiveBody = renderRelationArchiveBody;

function relBackFn(back) {
  if (typeof back === "function") return back;
  if (back === "packages" && typeof window !== "undefined" && typeof window.distillBackToPackages === "function")
    return function () { window.distillBackToPackages(); };
  if (back === "detail" && typeof renderDetail === "function")
    return function () {
      try { if (typeof DETAIL !== "undefined" && DETAIL) DETAIL.tab = "relation"; } catch (e) { /* ignore */ }
      renderDetail();
    };
  if (typeof showChat === "function") return showChat;
  return function () { if (typeof setNav === "function") setNav("chat"); };
}
window.relationArchiveBack = function () {
  var back = REL_ARCHIVE.back;
  REL_ARCHIVE.back = null;
  if (typeof back === "function") back();
  else if (typeof showChat === "function") showChat();
};
window.openRelationArchive = function (runId, name, back) {
  REL_ARCHIVE = { runId: runId, name: name, back: relBackFn(back) };
  __backAction = function () { window.relationArchiveBack(); };
  try { document.body.classList.remove("chatmode", "immersive"); } catch (e) { console.warn('[fusheng]', e && e.message || e); }
  titleEl.innerHTML = icon("users") + " 关系档案";
  subEl.textContent = String(name || "") + " · 只看已有的记忆，不新采集";
  view.innerHTML = `<button class="back" onclick="relationArchiveBack()">${icon("back")} 返回</button>`
    + renderRelationArchiveBody(runId, name);
  try { window.scrollTo(0, 0); } catch (e) { console.warn('[fusheng]', e && e.message || e); }
};

/* ---- 统一空态/失败态出口（P1-3；原 js/app_empty_states.js，PF-6 步骤2 并入本分段） ----
 * 只负责展示结构；动作仍调用各页面已有入口，不新增数据或导航状态。 */
function uiEmptyState(opts){
  opts = opts || {};
  var kind = opts.kind || "empty";
  var title = opts.title || "这里还没有内容";
  var reason = opts.reason || "当前没有可显示的数据。";
  var primaryLabel = opts.primaryLabel || "去看看";
  var primaryAction = opts.primaryAction || "setNav('product')";
  var secondaryLabel = opts.secondaryLabel || "返回";
  var secondaryAction = opts.secondaryAction || "history.back()";
  var iconText = opts.icon || (kind === "error" ? "!" : "·");
  return `<section class="ui-empty-state ui-empty-state-${esc(kind)}" role="status">`
    + `<div class="ui-empty-icon" aria-hidden="true">${esc(iconText)}</div>`
    + `<h2 class="ui-empty-title">${esc(title)}</h2>`
    + `<p class="ui-empty-reason">${esc(reason)}</p>`
    + `<div class="ui-empty-actions">`
    + `<button type="button" class="btn" data-empty-action="${esc(primaryAction)}" onclick="uiEmptyAction(this)">${esc(primaryLabel)}</button>`
    + `<button type="button" class="btn ghost" data-empty-action="${esc(secondaryAction)}" onclick="uiEmptyAction(this)">${esc(secondaryLabel)}</button>`
    + `</div></section>`;
}
/* 只派发固定已有入口；data属性仅为键，不执行自由JS，不放宽XSS门禁。 */
function uiEmptyAction(button){
  switch(button.getAttribute("data-empty-action")){
    case "setNav('product')": return setNav("product");
    case "setNav('writer')": return setNav("writer");
    case "setNav('create')": return setNav("create");
    case "goldenPickBook()": return goldenPickBook();
    case "travImport()": return travImport();
    case "plotlinePickBook()": return plotlinePickBook();
    case "showTraverse()": return showTraverse();
    case "studyImportStart()": return studyImportStart();
    case "openStudy('classroom',{courseId:'doe-interaction'})": return openStudy("classroom", {courseId:"doe-interaction"});
    case "relationArchiveBack()": return relationArchiveBack();
    case "openRelationArchive(REL_ARCHIVE.runId,REL_ARCHIVE.name,REL_ARCHIVE.back)": return openRelationArchive(REL_ARCHIVE.runId, REL_ARCHIVE.name, REL_ARCHIVE.back);
    case "history.back()": return history.back();
  }
}
