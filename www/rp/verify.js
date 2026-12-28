/* RP_VERIFY — 分级验货·确定性硬校验（2026-12-02 剧情一致性二期，纯逻辑）。
 * 每轮生成后跑（零 LLM 成本）：查四类硬伤——
 *  剧透（severe）：正文出现未解锁后续节点/幕的标志性内容；
 *  未登场（moderate）：尚未登场的角色被写成出场发言/行动（只是被提及不算）；
 *  关系越阶（moderate）：正文单方面宣称成亲/结拜/定情/相爱，但系统记录的
 *    关系阶段还没到（与一期裁定层互为表里：那边管数值，这边管叙事宣称）；
 *  命运违逆（moderate）：命运骰裁定转折失败，正文却写成了成功。
 * 处置分级在调用方：中/重度走 Continuity fix 重写一次；仍犯或轻微问题
 * 留一次性纠偏注（noteFor 消费）写进下一轮；重度另在 plotrun 标记节点易跑偏。
 * LLM 偏离分抽查由 AGENT_CONTINUITY 承担（单聊每轮、穿越抽查），不在本模块。 */
var RP_VERIFY = (function () {
  "use strict";

  var FIAT = [
    [/结为夫妻|拜堂成亲|喜结连理|成亲|完婚/, 4, "成亲"],
    [/结拜|义结金兰/, 3, "结拜"],
    [/定情|私定终身/, 3, "定情"],
    [/两情相悦|彼此相爱|相爱/, 3, "相爱"]
  ];
  var FATE_SUCCESS = /答应了|终于成功|如愿以偿|喜结连理|大功告成|顺利达成|终于在一起/;
  var ACT = "(?:说道|说|道|笑道|走来|走进|推门|站起|开口|问道|答道|喝道|叫道|哭道|叹道|点头|摇头|拉着|望着|看着|迎上来|转身|把门|推开|探出|走下|走上|传来|响起|发出|出现在|进了|来到|站在|坐在|正在)";
  function absentAppearance(text, item){
    var person = (typeof item === "string") ? {name:item, aliases:[]} : (item || {});
    var names = [person.name].concat(person.aliases || []).filter(Boolean);
    return names.some(function(nm){
      var e = escRe(nm), direct = new RegExp(e + "(?:（[^）]*）)?\\s*" + ACT + "|(?:^|[\\n。！？])" + e + "[:：]|「" + e + "[:：]", "m");
      var action = new RegExp(e + "[^。！？\\n]{0,8}(?:开口|開口|说|說|道|问|問|答|喊|叫|走进|走進|推门|推門|探出|传来|傳來|响起|響起|把.{0,8}(?:递|遞|拿|放)|出现在|出現在|站在|坐在)");
      var located = new RegExp(e + "[^。！？\\n]{0,12}(?:在|正站在|正坐在|還在|还在)[^。！？\\n]{0,12}(?:楼上|樓上|书房|書房|门口|門口|房间|房間|客厅|客廳|隔壁|门外|門外|现场|現場|这里|這裡)");
      var quoted = new RegExp(e + "[^。！？\\n]{0,8}(?:说|道|问|答|喊|叫|开口)[：:]?\\s*[“\"「]");
      return direct.test(text) || action.test(text) || located.test(text) || quoted.test(text);
    });
  }

  var BODY_LOC = ["右肩胛骨","左肩胛骨","肩胛骨","小臂","前臂","手臂","手腕","耳垂","耳朵","脖子","锁骨","后背","腰间","脚踝"];
  function markerFactsFor(card){
    var f = (card && card.fields) || {}, name = card && card.name;
    if(!name) return [];
    var sources = [f.appearance_feature, f.signature_items, f.physical_marks, f.visual_identity]
      .filter(Boolean).map(function(x){ return typeof x === "string" ? x : JSON.stringify(x); });
    var tattooLocs = [];
    sources.forEach(function(source){
      String(source).split(/[\n；;。]+/).forEach(function(line){
        if(!/(?:纹身|刺青|纹(?:了|着|有|卡罗拉|玫瑰|蝴蝶))/.test(line)) return;
        var candidates = BODY_LOC.filter(function(loc){ return line.indexOf(loc) >= 0; })
          .sort(function(a,b){ return b.length-a.length; });
        if(candidates.length && tattooLocs.indexOf(candidates[0]) < 0) tattooLocs.push(candidates[0]);
      });
    });
    return tattooLocs.length === 1 ? [{name:name, marker:"纹身", location:tattooLocs[0]}] : [];
  }
  function markerContradictions(text, facts){
    var out = [], sentences = String(text || "").split(/[。！？\n]+/);
    (facts || []).forEach(function(f){
      if(!f || !f.name || !f.location) return;
      sentences.forEach(function(sentence){
        if(sentence.indexOf(f.name) < 0 || !/纹身|刺青/.test(sentence)) return;
        var found = BODY_LOC.filter(function(loc){ return sentence.indexOf(loc) >= 0; });
        if(!found.length) return;
        var expectedFamily = /肩/.test(f.location) ? "肩胛" : f.location;
        var wrong = found.some(function(loc){
          var family = /肩/.test(loc) ? "肩胛" : loc;
          return family !== expectedFamily ||
            (f.location.indexOf("右") >= 0 && loc.indexOf("左") >= 0) ||
            (f.location.indexOf("左") >= 0 && loc.indexOf("右") >= 0);
        });
        if(wrong) out.push({type:"标志物矛盾",severity:"severe",desc:"人物「" + f.name + "」的标志物位置与角色事实冲突：角色卡为" + f.location + "，本轮写成" + found.join("/") + "。请按已知事实修正，不得改写标志物。"});
      });
    });
    return out;
  }

  function escRe(s) { return String(s).replace(/[.*+?^${}()|[\]\\]/g, "\\$&"); }

  function hardCheck(text, ctx) {
    var out = [], seen = {};
    if (!text || !ctx) return out;
    var t = String(text);
    function push(type, severity, desc) {
      var k = type + "|" + desc;
      if (seen[k]) return; seen[k] = 1;
      out.push({ type: type, severity: severity, desc: desc });
    }
    (ctx.spoilerTerms || []).forEach(function (term) {
      if (term && term.length >= 4 && t.indexOf(term) >= 0)
        push("剧透", "severe", "正文出现了尚未解锁的后续剧情内容：「" + term + "」——后续剧情对玩家保密，不得提前写出");
    });
    (ctx.unbornNames || []).forEach(function (nm) {
      if (nm && absentAppearance(t, nm)) push("未登场", "moderate", "尚未登场的角色「" + nm + "」在本轮出场发言或行动——他/她还没有到出场的时候");
    });
    (ctx.absentNames || []).forEach(function (person) {
      var nm = (typeof person === "string") ? person : person && person.name;
      if (nm && absentAppearance(t, person)) push("缺席登场", "severe", "本幕禁止登场的人物「" + nm + "」被写成在场、行动或开口；只可被提及/回忆，不得正面登场");
    });
    markerContradictions(t, ctx.markerFacts).forEach(function(i){ push(i.type, i.severity, i.desc); });
    if (typeof ctx.stageIndex === "number") {
      FIAT.forEach(function (f) {
        if (f[0].test(t) && ctx.stageIndex < f[1])
          push("关系越阶", "moderate", "正文把关系写成「" + f[2] + "」，但系统记录的关系阶段尚浅（" + (ctx.stageName || "") + "）——关系进展只认系统记录，不得由叙事单方面宣称成立");
      });
    }
    if (ctx.fateTier === "twist" && FATE_SUCCESS.test(t))
      push("命运违逆", "moderate", "本节点命运骰裁定为转折失败，正文却写成了成功——须按裁定改写为失败但开新路");
    return out;
  }

  /* ---------- 上下文组装 ---------- */
  function singleContext(runId, name) {
    try {
      if (typeof RP_WIRING === "undefined" || !RP_WIRING.favorTier) return null;
      var t = RP_WIRING.favorTier(runId, name);
      if (!t) return null;
      return { stageIndex: t.level, stageName: t.levelName };
    } catch (e) { return null; }
  }

  function futureCitedTerms(text, cutoff) {
    var out = [];
    String(text == null ? "" : text).split(/[；;。\n]+/).forEach(function (part) {
      var ms = part.match(/ch(\d+)/ig) || [], max = 0;
      ms.forEach(function (x) { max = Math.max(max, parseInt(x.replace(/[^0-9]/g, ""), 10)); });
      if (max > cutoff && part.trim().length >= 4) out.push(part.trim().slice(0, 100));
    });
    return out;
  }
  function nonPlotContext(trav) {
    try {
      if (!trav || trav.plotrunId || trav.worldKind !== "book") return null;
      var data = (typeof window !== "undefined" && window.__DATA__) || {};
      var runs = data.runs || {};
      var run = runs[trav.worldId] || {}, sections = Array.isArray(run.sections) ? run.sections : [];
      var ci = typeof trav.entryChapter === "number" ? trav.entryChapter : -1;
      if (ci < 0 || !sections.length) return null;
      var ctx = { spoilerTerms: [], unbornNames: [], absentNames: [], markerFacts: [] };
      function addTerm(v) { v = String(v == null ? "" : v).trim(); if (v.length >= 4 && ctx.spoilerTerms.indexOf(v) < 0) ctx.spoilerTerms.push(v.slice(0, 100)); }
      sections.forEach(function (s, i) {
        if (i <= ci || !s) return;
        addTerm(s.title);
        (s.key_events || []).slice(0, 8).forEach(addTerm);
      });
      var cards = (data.rp_cards || {})[trav.worldId] || [];
      var cutoff = (sections[ci] && (sections[ci].chunk_range || sections[ci].chunkRange) || []).slice(-1)[0];
      var cm = String(cutoff || "").match(/ch(\d+)/i), cut = cm ? parseInt(cm[1], 10) : ci + 1;
      cards.forEach(function (card) {
        var f = (card && card.fields) || {};
        [f.life_timeline, f.timeline_stage, f.arc_end].forEach(function (v) {
          futureCitedTerms(v, cut).forEach(addTerm);
        });
      });
      return ctx.spoilerTerms.length ? ctx : null;
    } catch (e) { return null; }
  }

  function plotContext(trav) {
    try {
      if (!trav) return null;
      if (!trav.plotrunId) return nonPlotContext(trav);
      if (typeof RP_PLOTRUN === "undefined") return null;
      if (!RP_PLOTRUN.allNodes || !RP_PLOTRUN.allStages) return null;
      var st = RP_PLOTRUN.load(trav.plotrunId);
      if (!st || !st.currentNodeId) return null;
      var stages = RP_PLOTRUN.allStages(st.runId);
      var stageIdx = {}; stages.forEach(function (s, i) { stageIdx[s.id] = i; });
      var curStage = stageIdx[st.stageId];
      var nodes = RP_PLOTRUN.allNodes(st.runId);
      var done = {}; (st.completedNodeIds || []).forEach(function (id) { done[id] = 1; });
      var appeared = {}, futureNodes = [];
      nodes.forEach(function (n) {
        if (!n) return;
        var isFuture = (stageIdx[n.stageId] > curStage)
          || (n.stageId === st.stageId && !done[n.id] && n.id !== st.currentNodeId);
        if (isFuture) futureNodes.push(n);
        if (done[n.id] || n.id === st.currentNodeId)
          (n.actorIds || []).forEach(function (a) { appeared[a] = 1; });
      });
      var id2name = {};
      var ddChars = RP_PLOTRUN.charEntries ? RP_PLOTRUN.charEntries(st.runId) : [];
      ddChars.forEach(function (c) { id2name[c.id] = c.name; });
      var futureTerms = [], unborn = [], futureActorIds = {};
      futureNodes.forEach(function (n) {
        if (n.title) futureTerms.push(String(n.title).slice(0, 12));
        (n.actorIds || []).forEach(function (a) { futureActorIds[a] = 1; });
      });
      stages.forEach(function (s, i) { if (i > curStage && s.title) futureTerms.push(String(s.title)); });
      Object.keys(futureActorIds).forEach(function (a) {
        if (!appeared[a] && id2name[a]) unborn.push(id2name[a]);
      });
      var stage = RP_PLOTRUN.stageOf ? RP_PLOTRUN.stageOf(st, st.stageId) : null;
      var absentIds = stage && (stage.absentCharacterIds || stage.absentActorIds) || [];
      var absentNames = [], markerFacts = [];
      ddChars.forEach(function(c){
        if(!c) return;
        if(absentIds.indexOf(c.id) >= 0)
          absentNames.push({name:c.name, aliases:Array.isArray(c.aliases) ? c.aliases : []});
        try{
          var card = (typeof RP !== "undefined" && RP.findCard) ? RP.findCard(st.runId, c.name) : null;
          markerFacts = markerFacts.concat(markerFactsFor(card));
        }catch(e){ console.warn('[fusheng]', e && e.message || e); }
      });
      var ctx = { spoilerTerms: futureTerms, unbornNames: unborn, absentNames: absentNames, markerFacts: markerFacts };
      var cur = RP_PLOTRUN.nodeById(st.runId, st.currentNodeId);
      var actors = cur ? (RP_PLOTRUN.actorsOf(st.runId, cur.id) || []) : [];
      if (actors.length && typeof RP_WIRING !== "undefined" && RP_WIRING.favorTier) {
        var ft = RP_WIRING.favorTier(st.runId, actors[0]);
        if (ft) { ctx.stageIndex = ft.level; ctx.stageName = ft.levelName; }
      }
      var frec = (st.fate || {})[st.currentNodeId];
      if (frec) ctx.fateTier = frec.tier;
      return ctx;
    } catch (e) { return null; }
  }

  /* ---------- 一次性纠偏注（按会话键存，noteFor 取走即清） ---------- */
  var NKEY = "nd_verify_note_v1";
  function loadNotes() { try { var v = JSON.parse(localStorage.getItem(NKEY) || "{}"); return (v && typeof v === "object") ? v : {}; } catch (e) { return {}; } }
  // 仅记本次运行中已交付但尚未删掉的备注；后续读取仍重试删除。
  var consumed = Object.create(null);
  function saveNotes(o) {
    try { localStorage.setItem(NKEY, JSON.stringify(o)); return true; }
    catch (e) { console.warn('[fusheng]', e && e.message || e); return false; }
  }
  function addNote(key, text) {
    if (!key || !text) return;
    var all = loadNotes(); all[key] = text;
    if (saveNotes(all)) delete consumed[key];
  }
  function noteFor(key) {
    if (!key) return "";
    var all = loadNotes(); var v = all[key];
    if (!v) return "";
    var repeated = consumed[key] === v;
    delete all[key];
    if (saveNotes(all)) delete consumed[key];
    else consumed[key] = v;
    return repeated ? "" : v;
  }
  function summarize(issues) {
    if (!issues || !issues.length) return "";
    return "【验货纠偏（上一轮回复查出的问题，本轮务必避免）】\n"
      + issues.map(function (i) { return "- " + i.desc; }).join("\n");
  }
  function leaveNote(key, issues) { var s = summarize(issues); if (s) addNote(key, s); }

  /* 重度剧透仍犯：把当前节点记为易跑偏（导演素材里会追加警示） */
  function markRisky(travId) {
    try {
      if (typeof RP_TRAVERSE === "undefined" || typeof RP_PLOTRUN === "undefined") return;
      var trav = RP_TRAVERSE.get(travId); if (!trav || !trav.plotrunId) return;
      var st = RP_PLOTRUN.load(trav.plotrunId); if (!st || !st.currentNodeId) return;
      st.risky = st.risky || {};
      st.risky[st.currentNodeId] = (st.risky[st.currentNodeId] || 0) + 1;
      RP_PLOTRUN.save(st);
    } catch (e) { console.warn('[fusheng]', e && e.message || e); }
  }

  return { hardCheck: hardCheck, singleContext: singleContext, plotContext: plotContext,
    markerFactsFor: markerFactsFor,
    addNote: addNote, noteFor: noteFor, summarize: summarize, leaveNote: leaveNote, markRisky: markRisky };
})();

if (typeof module !== "undefined" && module.exports) { module.exports = RP_VERIFY; }
