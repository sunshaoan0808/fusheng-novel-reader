/* RP_OUTLINE — 导入卡/自创卡阶段大纲（面）。
 * 借鉴 ST-SevenDaysCal 的 Beat/Scene/Subtext/Think + cursor + 只注入当前/下一节点；
 * 纯函数模块，无模型调用；生成与推进由上层 UI/服务决定。
 * 存储：localStorage nd_rp_outline_v1::<runId>::<name>（每聊一份；不写历史）。 */
(function(root, factory){
  var api = factory(root);
  if(typeof module !== "undefined" && module.exports) module.exports = api;
  if(root) root.RP_OUTLINE = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function(root){
  "use strict";
  var PREFIX = "nd_rp_outline_v1::";

  function scopeKey(runId, name){
    return PREFIX + String(runId == null ? "" : runId) + "::" + String(name == null ? "" : name);
  }
  function _ls(){ try{ return (root && root.localStorage) || null; }catch(e){ return null; } }
  function load(scope){
    try{
      var ls = _ls(), raw = ls ? ls.getItem(scope) : null, o = raw ? JSON.parse(raw) : null;
      if(!o || typeof o !== "object" || !Array.isArray(o.beats)) return null;
      o.cursor = clampCursor(o.cursor, o.beats.length);
      return o;
    }catch(e){ return null; }
  }
  function save(scope, outline){
    try{
      var ls = _ls(); if(!ls) return;
      var o = {beats: (outline && outline.beats) || [], cursor: clampCursor(outline && outline.cursor, (outline && outline.beats || []).length), updatedAt: Date.now()};
      ls.setItem(scope, JSON.stringify(o));
      return o;
    }catch(e){ return null; }
  }
  function clear(scope){
    try{ var ls = _ls(); if(ls) ls.removeItem(scope); }catch(e){}
  }

  function cleanLine(v){
    var t = String(v == null ? "" : v).trim();
    if(/^[|｜].*[|｜]$/.test(t)) t = t.slice(1, -1).trim();
    return t.replace(/^[>#*\-\s]+/, "").replace(/\*\*/g, "").trim();
  }
  function parseOutline(raw){
    var src = String(raw == null ? "" : raw).replace(/```[a-zA-Z0-9_-]*\s*\n?/g, "").trim();
    if(!src) return [];
    var widgets = [], re = /<outline_widget[^>]*>([\s\S]*?)<\/outline_widget\s*>/gi, m;
    while((m = re.exec(src))) widgets.push(m[1]);
    var bodies = widgets.length ? widgets : [src];
    var beats = [];
    bodies.forEach(function(body){
      var cur = null, field = "";
      String(body).split(/\r?\n/).forEach(function(line){
        var t = cleanLine(line);
        if(!t) return;
        var mb = t.match(/^Beat\s*[:：]\s*(.*)$/i);
        if(mb){
          if(cur) beats.push(cur);
          var parts = mb[1].split(/[|｜]/).map(function(x){ return x.trim(); });
          if(parts.length === 4 && /^([^·]+)·(.+)$/.test(parts[2])) parts.splice(2, 1, parts[2].split("·")[0], parts[2].split("·").slice(1).join("·"));
          cur = {time: parts[0] || "", title: parts[1] || "", type: parts[2] || "", line: parts[3] || "",
            outcome: parts.slice(4).join("｜").trim(), scene: "", subtext: "", think: ""};
          field = "";
          return;
        }
        if(!cur) return;
        var ms = t.match(/^(Scene|Subtext|Think)\s*[:：]\s*(.*)$/i);
        if(ms){
          field = ms[1].toLowerCase();
          cur[field] = ms[2].trim();
        } else if(field === "scene" || field === "subtext" || field === "think"){
          cur[field] = [cur[field], t].filter(Boolean).join("\n");
        }
      });
      if(cur) beats.push(cur);
    });
    return beats;
  }
  function isComplete(beat){
    return !!(beat && String(beat.title || "").trim() && String(beat.scene || "").trim());
  }
  function serializeOutline(beats){
    var list = (Array.isArray(beats) ? beats : []).filter(function(b){ return b && (b.title || b.scene); });
    if(!list.length) return "";
    return "<outline_widget>\n" + list.map(function(b){
      return [
        "Beat: " + [b.time, b.title, b.type, b.line, b.outcome].map(function(x){ return String(x == null ? "" : x).replace(/[|\n]/g, " ").trim(); }).join("|"),
        "Scene: " + String(b.scene || "").trim(),
        "Subtext: " + String(b.subtext || "").trim(),
        "Think: " + String(b.think || "").trim()
      ].join("\n");
    }).join("\n") + "\n</outline_widget>";
  }
  function clampCursor(cursor, count){
    var n = Math.max(0, Math.floor(Number(count) || 0));
    if(!n) return 0;
    var c = Math.floor(Number(cursor));
    if(!isFinite(c)) return 1;
    return Math.max(1, Math.min(n, c));
  }
  function project(beats, cursor){
    var list = Array.isArray(beats) ? beats : [];
    var c = clampCursor(cursor, list.length);
    if(!c) return {current: null, next: null, cursor: 0};
    var current = list[c - 1], next = c < list.length ? list[c] : null;
    return {current: isComplete(current) ? current : null, next: isComplete(next) ? next : null, cursor: c};
  }
  function _fmt(beat){
    if(!beat) return "";
    return (beat.time ? beat.time + "·" : "") + "《" + (beat.title || "未命名") + "》" + (beat.type ? "·" + beat.type : "");
  }
  function buildInjection(projection){
    if(!projection || !projection.current) return "";
    var cur = projection.current, next = projection.next;
    var lines = [
      "【剧情大纲·当前进度参考·仅供你把握走向，切勿直接引用或点破】",
      "请把下面的「当前节点」当作此刻所处的阶段；大纲只提供阶段方向，不规定故事推进速度。",
      "自然、含蓄地顺着它叙事；把「下个节点」当作隐约的方向，不要生硬跳进、不要提前抖开。",
      "当前节点：" + _fmt(cur) + (cur.scene ? "\n  " + String(cur.scene).trim() : "")
    ];
    if(next) lines.push("下个节点（仅供未来方向）：" + _fmt(next) + (next.scene ? "\n  " + String(next.scene).trim() : ""));
    else lines.push("已是大纲最后一个节点，可从容收束。");
    return lines.join("\n");
  }
  function buildCreationPrompt(card, recentText, opts){
    opts = opts || {};
    var name = (opts.name || (card && (card.name || card.novel)) || "当前故事");
    var wb = (card && card.worldbook) || [];
    var wbText = wb.slice(0, 20).map(function(e){ return "・" + String((e && (e.title || e.name)) || "") + "：" + String((e && e.content) || "").slice(0, 180); }).join("\n").slice(0, 2400);
    var profile = [card && card.description, card && card.scenario].filter(Boolean).join("\n").slice(0, 1200);
    var recent = String(recentText || "").slice(-2000);
    return "请暂停角色扮演，以编剧顾问第三人称视角，用中文为 " + name + " 所在故事规划阶段大纲，不续写正文。\n" +
      "节点是阶段而非逐日流水；按已有状态、人物动机、行动因果与可能变化安排走向，数量随素材浮动，不凑数。" +
      "平静、关系、成长可以持续；没有外部目标或对抗时不硬造主线。玩家尚未作出的关键决定保持开放，推演不写作既成事实。\n" +
      "只输出一对闭合的 <outline_widget>...</outline_widget>。每节点按以下顺序逐行填写四项，不留空、不用占位符；Beat 的五值以 | 分隔：\n" +
      "Beat: 粗略推演时间|凝练标题|类型|所属故事线|可能达到的阶段局面\n" +
      "Scene: 该阶段可推动的行动与局面变化\n" +
      "Subtext: 不复述 Scene 的文学化题记\n" +
      "Think: 节点成立的依据与叙事作用\n" +
      "<outline_widget>\nBeat: 推演时间|标题|类型|所属故事线|结果\nScene: 行动与局面变化\nSubtext: 文学化题记\nThink: 成立依据与叙事作用\n</outline_widget>\n" +
      (profile ? "\n【角色/设定】\n" + profile + "\n" : "") +
      (wbText ? "\n【世界书节选】\n" + wbText + "\n" : "") +
      (recent ? "\n【最近正文（仅供理解当前阶段）】\n" + recent + "\n" : "");
  }
  function buildJudgePrompt(current, next, recentText){
    var fmt = function(b){ return _fmt(b) + (b && b.scene ? "（" + String(b.scene).trim() + "）" : ""); };
    return "请暂停角色扮演，作为剧情分析助手，判断上面的最近对话是否已经把剧情推进到了「下一个节点」。\n" +
      "当前节点：" + fmt(current) + "\n下一个节点：" + fmt(next) + "\n" +
      "只有当最近剧情已经明确进入或跨过「下一个节点」所描述的阶段时，才算推进。若剧情仍停留在当前节点、或在写与主线无关的日常/支线，都算「没推进」。\n" +
      "只回答一个标准值：推进 或 未推进。不要解释。\n" +
      (recentText ? "\n【最近正文】\n" + String(recentText).slice(-1600) : "");
  }
  function parseDecision(raw){
    var t = String(raw == null ? "" : raw).replace(/\s+/g, "").replace(/[。.!！?？]+$/g, "");
    if(!t) return null;
    if(/^(未推进|没推进|不推进|无推进|否)$/.test(t) || t.indexOf("未推进") >= 0 || t.indexOf("没推进") >= 0 || t.indexOf("不推进") >= 0) return "未推进";
    if(/^推进$/.test(t) || /^是$/.test(t) || t.indexOf("推进") === 0) return "推进";
    return null;
  }
  function advance(scope){
    var o = load(scope); if(!o || !o.beats.length) return null;
    var next = Math.min(o.beats.length, o.cursor + 1);
    o.cursor = next; save(scope, o); return o.cursor;
  }
  function relocate(scope, index){
    var o = load(scope); if(!o || !o.beats.length) return null;
    o.cursor = clampCursor(index, o.beats.length); save(scope, o); return o.cursor;
  }
  function applyDraft(scope, draftOrRaw){
    var beats = Array.isArray(draftOrRaw) ? draftOrRaw : parseOutline(draftOrRaw);
    if(!beats.length) return null;
    return save(scope, {beats: beats, cursor: 1});
  }
  function scopeFor(card, ctx){
    try{
      if(root && root.RP_VARS && typeof root.RP_VARS.scopeFor === "function") return root.RP_VARS.scopeFor(card, ctx);
    }catch(e){}
    try{
      if(typeof CHAT !== "undefined" && CHAT){
        if(CHAT.mode === "group" && Array.isArray(CHAT.members)) return scopeKey("group", CHAT.members.slice().sort().join("+"));
        if(CHAT.mode === "traverse") return scopeKey(CHAT.travId || "", CHAT.name || "");
        return scopeKey(CHAT.runId || "imported", CHAT.name || "");
      }
    }catch(e2){}
    var rid = (ctx && (ctx.runId || (ctx.memBudgeted && ctx.memBudgeted.runId))) || "";
    var nm = (ctx && (ctx.name || (ctx.memBudgeted && ctx.memBudgeted.name))) || (card && card.name) || "";
    return scopeKey(rid, nm);
  }
  function isDistillRun(runId){
    return !!runId && runId !== "imported" && runId !== "custom";
  }
  function injectionForChat(card, ctx){
    try{
      var scope = scopeFor(card, ctx);
      var rid = "";
      try{ if(typeof CHAT !== "undefined" && CHAT) rid = CHAT.runId || ""; }catch(e){}
      if(!rid) rid = (ctx && (ctx.runId || (ctx.memBudgeted && ctx.memBudgeted.runId))) || "";
      /* 蒸馏 run（非 imported/custom）不注入面大纲；此前仅在 RP_PLOTRUN 加载时拦截，
       * 纯 Node/无剧情运行模块时蒸馏 run 会误注入。 */
      if(isDistillRun(rid)) return "";
      var o = load(scope); if(!o || !o.beats.length) return "";
      return buildInjection(project(o.beats, o.cursor));
    }catch(e){ return ""; }
  }

  return {scopeKey: scopeKey, scopeFor: scopeFor, load: load, save: save, clear: clear,
    parseOutline: parseOutline, serializeOutline: serializeOutline, isComplete: isComplete,
    clampCursor: clampCursor, project: project, buildInjection: buildInjection,
    buildCreationPrompt: buildCreationPrompt, buildJudgePrompt: buildJudgePrompt, parseDecision: parseDecision,
    advance: advance, relocate: relocate, applyDraft: applyDraft, injectionForChat: injectionForChat};
});
