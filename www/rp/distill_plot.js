/* App 端剧情层 (2026-10-07): 移植自 novel-distill/novel_distill/plot.py。
 * 流程: 逐块梗概 -> 大纲合并 -> 冲突提取 -> 人物弧光 -> 伏笔配对(关键词版)。
 * 伏笔配对用关键词相似度代替 embedding (手机端无本地模型, embedding API 可选)。
 */
var DISTILL_PLOT = (function(){
"use strict";

/* 事件结构化 (2026-11-28 蒸馏补强三期): events 从字符串升级为对象
 * {event, time_marker, characters, location}。旧断点里的字符串事件照常兼容。
 * time_marker 只记原文相对时间词 (三年后/次日/子时), 没有留空, 禁止编造日期。 */
function normEvent(ev){
  if(typeof ev === "string") return {event: ev, time_marker: "", characters: [], location: "", evidence: ""};
  ev = ev || {};
  return {
    event: String(ev.event || ev.text || "").trim(),
    time_marker: String(ev.time_marker || "").trim(),
    characters: Array.isArray(ev.characters) ? ev.characters.map(function(c){ return String(c); }) : [],
    location: String(ev.location || "").trim(),
    evidence: String(ev.evidence || "").trim()
  };
}
function eventText(ev){ return typeof ev === "string" ? ev : ((ev && ev.event) || ""); }

/* 全书事件时间线: 按块序 flatten 结构化事件, 跨块同文去重,
 * 转折点/伏笔埋设按文本互含打 type 标。产物落盘为 package 的 "timeline"。 */
function buildTimeline(summaries){
  var out = [], seen = {};
  /* 伏笔是跨块的: 后块事件呼应前块 hook 也算 hook 事件, 故 hook 池全书收集 */
  var allHooks = [];
  (summaries || []).forEach(function(s){
    (s.hooks || []).forEach(function(h){ var t = String((h && h.hook) || h || ""); if(t) allHooks.push(t); });
  });
  var __n = (summaries || []).length;
  (summaries || []).forEach(function(s, __si){
    /* 2026-12-16 阶段标: 与 chunkNovel 同一 early/mid/late 口径(块序三分), 供"只喂开局前/当前
     * 事件、不把未来剧透当触发"的门控用 */
    var __ratio = __n > 1 ? __si / (__n - 1) : 0;
    var __stage = s.stage || (__ratio < 0.33 ? "early" : __ratio < 0.66 ? "mid" : "late");
    var tps = (s.turning_points || []).map(function(t){ return String(t || ""); });
    var hooks = allHooks;
    (s.events || []).forEach(function(raw){
      var e = normEvent(raw);
      if(!e.event) return;
      var key = e.event.replace(/\s+/g, "");
      if(seen[key]) return;
      seen[key] = 1;
      var type = "event";
      var i;
      for(i = 0; i < tps.length; i++)
        if(tps[i] && (e.event.indexOf(tps[i]) >= 0 || tps[i].indexOf(e.event) >= 0)){ type = "turning"; break; }
      if(type === "event")
        for(i = 0; i < hooks.length; i++)
          if(hooks[i] && (e.event.indexOf(hooks[i]) >= 0 || hooks[i].indexOf(e.event) >= 0)){ type = "hook"; break; }
      out.push({seq: out.length + 1, chunk_id: s.chunk_id, time_marker: e.time_marker,
                event: e.event, characters: e.characters, location: e.location, type: type,
                stage: __stage, evidence: e.evidence || ""});
    });
  });
  return out;
}

/* 2026-12-16 人物级关键事件: 从全书 timeline 按 characters 过滤, 每人保留按书序的事件序列
 * {seq, chunk_id, time_marker, event, location, type, stage, evidence}; 供档案页/导演/行为档消费。 */
function buildCharEvents(timeline){
  var out = {};
  (timeline || []).forEach(function(e){
    var chars = (e && e.characters) || [];
    chars.forEach(function(raw){
      var nm = String(raw || "").trim(); if(!nm) return;
      if(!out[nm]) out[nm] = [];
      out[nm].push({seq: e.seq, chunk_id: e.chunk_id, time_marker: e.time_marker || "",
        event: e.event, location: e.location || "", type: e.type || "event",
        stage: e.stage || "mid", evidence: e.evidence || ""});
    });
  });
  return out;
}
/* 阶段门: 只保留 <= 当前阶段(early<mid<late) 的事件, 开局/当前时点之前的事才可当触发/前情 */
var STAGE_ORDER = {early: 0, mid: 1, late: 2};
function eventsUpTo(events, stage){
  var lim = STAGE_ORDER[stage];
  if(lim == null) lim = 1;
  return (events || []).filter(function(e){ return (STAGE_ORDER[e && e.stage] != null ? STAGE_ORDER[e.stage] : 1) <= lim; });
}
async function summarizeChunks(chunks, characters, aliasMap, opts){
  opts = opts || {};
  var onProgress = opts.onProgress || function(){};
  var checkpoint = opts.checkpoint || {};
  var shouldPause = opts.shouldPause || function(){ return false; };
  var shouldAbort = opts.shouldAbort || function(){ return false; };
  /* 逐块梗概原先是严格串行 for…await: 224 块的大书光这一阶段就是 224 个 RTT 排队。
   * 块之间互相独立 (只写自己的 checkpoint["sum_"+id]), 改 3 路并发 + 结果按原块序
   * 回填; 并发数可用 opts.concurrency 覆盖 (上限 6)。 */
  var concurrency = Math.max(1, Math.min(parseInt(opts.concurrency, 10) || 3, 6));
  var n = chunks.length;
  var results = new Array(n);
  var finished = 0;
  async function one(i){
    var ch = chunks[i];
    if(checkpoint["sum_" + ch.id]){
      if(checkpoint["sum_" + ch.id].summary) results[i] = checkpoint["sum_" + ch.id].summary;
      onProgress(finished + 1, n, "梗概 " + ch.id + " (已缓存)");
      return;
    }
    onProgress(finished + 1, n, "梗概 " + ch.id);
    try{
      /* 2026-12-15: 解析失败不再整块丢弃。梗概 JSON 被模型笔误打坏 (实测
       * "location": lien "" 让整块 JSON.parse 失败 → 这块从大纲/冲突/时间线
       * 全消失)。改为: 宽松解析 + 重试一次, 两次都不行才跳过。 */
      var obj = null, parseErr = null;
      for(var pAttempt = 0; pAttempt < 2 && !obj; pAttempt++){
        var r = await DISTILL_LLM.chat([
          {role: "system", content: "你是剧情梗概器。从小说片段提取结构化梗概。返回 JSON: {\"events\": [{\"event\": \"一句话事件\", \"time_marker\": \"原文中的相对时间词 (如三年后/次日/当夜, 没有留空, 禁止编造具体日期)\", \"characters\": [\"参与者\"], \"location\": \"发生地点 (没有留空)\", \"evidence\": \"一句逐字摘自原文的引文 (不超过40字, 证明事件确实发生; 引文会被程序逐字核验, 对不上原文会被删)\"}], \"turning_points\": [\"转折点\", ...], \"hooks\": [{\"hook\": \"悬念描述\"}]}"},
          {role: "user", content: JSON.stringify({chunk_id: ch.id, title: ch.title, characters: characters,
            // 与分块上限一致, 否则每块尾部被截掉 (见 distill_chunk.MAX_CHARS)
            excerpt: ch.text.slice(0, (typeof DISTILL_CHUNK !== "undefined" && DISTILL_CHUNK.MAX_CHARS) || 6000)})}
        ], {maxTokens: 4000, stage: "summary"});
        var m = String(r.content || "").match(/\{[\s\S]*\}/);
        obj = DISTILL_LLM.parseJsonLoose ? DISTILL_LLM.parseJsonLoose(m ? m[0] : r.content)
                                         : (m ? JSON.parse(m[0]) : null);
        if(!obj) parseErr = new Error("梗概 JSON 解析失败 (拼写错/截断)");
      }
      if(!obj) throw parseErr || new Error("梗概 JSON 解析失败");
      var summary = {chunk_id: ch.id, title: ch.title,
                     events: (obj.events || []).map(normEvent).filter(function(e){ return !!e.event; }),
                     turning_points: obj.turning_points || [], hooks: obj.hooks || []};
      /* 引文验真 (与地点/物品证据门同口径): evidence 须逐字在本块原文
       * (模型实际看到的摘录) 里, 对不上就删引文、保留事件本身。 */
      var seenText = ch.text.slice(0, (typeof DISTILL_CHUNK !== "undefined" && DISTILL_CHUNK.MAX_CHARS) || 6000).replace(/\s+/g, "");
      summary.events.forEach(function(e){
        if(e.evidence && seenText.indexOf(e.evidence.replace(/\s+/g, "")) < 0) e.evidence = "";
      });
      // 兼容 LLM 返回字符串数组的情况
      summary.hooks = summary.hooks.map(function(h){
        if(typeof h === "string") return {hook: h, setup_chunk: ch.id};
        h.setup_chunk = ch.id;
        return h;
      });
      results[i] = summary;
      checkpoint["sum_" + ch.id] = {summary: summary};
      if(opts.onCheckpoint) opts.onCheckpoint(checkpoint);
    }catch(e){
      if(e && e.fatalConfig) throw e;
      onProgress(finished + 1, n, "梗概 " + ch.id + " 失败: " + e.message);
    }
  }
  var next = 0;
  async function worker(){
    while(!shouldAbort()){
      while(shouldPause() && !shouldAbort()){
        onProgress(finished, n, "已暂停…");
        await new Promise(function(r){ setTimeout(r, 500); });
      }
      if(shouldAbort()) return;
      var i = next++;
      if(i >= n) return;
      await one(i);
      finished++;
    }
  }
  var pool = [];
  for(var w = 0; w < Math.min(concurrency, n); w++) pool.push(worker());
  await Promise.all(pool);
  var summaries = [];
  for(var j = 0; j < n; j++) if(results[j]) summaries.push(results[j]);
  return summaries;
}

async function buildOutline(summaries, opts){
  opts = opts || {};
  // 分批合并
  var batchSize = 10;
  var sections = [];
  for(var i = 0; i < summaries.length; i += batchSize){
    var batch = summaries.slice(i, i + batchSize);
    if(opts.onProgress) opts.onProgress(i / batchSize + 1, Math.ceil(summaries.length / batchSize), "大纲合并 batch " + (i / batchSize + 1));
    try{
      var r = await DISTILL_LLM.chat([
        {role: "system", content: "你是大纲合并器。把多个章节梗概合并为连贯大纲。返回 JSON: {\"sections\": [{\"title\": \"标题\", \"summary\": \"摘要\"}]}"},
        {role: "user", content: JSON.stringify(batch.map(function(s){ return {chunk_id: s.chunk_id, title: s.title, events: (s.events || []).map(eventText)}; }))}
      ], {maxTokens: 3000, stage: "outline"});
      var m = r.content.match(/\{[\s\S]*\}/);
      var obj = (m && DISTILL_LLM.parseJsonLoose ? DISTILL_LLM.parseJsonLoose(m[0]) : (m ? JSON.parse(m[0]) : null)) || {sections: []};
      sections = sections.concat(obj.sections || []);
    }catch(e){
      if(e && e.fatalConfig) throw e;
      console.warn('[fusheng]', e && e.message || e);
    }
  }
  return sections;
}

async function extractConflicts(sections, opts){
  opts = opts || {};
  if(opts.onProgress) opts.onProgress(0, 1, "提取冲突");
  try{
    var r = await DISTILL_LLM.chat([
      {role: "system", content: "你是冲突分析器。从大纲提取核心冲突。返回 JSON: {\"conflicts\": [{\"type\": \"类型\", \"desc\": \"描述\"}]}"},
      {role: "user", content: JSON.stringify(sections.slice(0, 20))}
    ], {maxTokens: 3000, stage: "conflict"});
    var m = r.content.match(/\{[\s\S]*\}/);
    var obj = (m && DISTILL_LLM.parseJsonLoose ? DISTILL_LLM.parseJsonLoose(m[0]) : (m ? JSON.parse(m[0]) : null)) || {conflicts: []};
    return obj.conflicts || [];
  }catch(e){ if(e && e.fatalConfig) throw e; return []; }
}

async function extractArcs(characters, summaries, opts){
  opts = opts || {};
  var onProgress = opts.onProgress || function(){};
  var arcs = {};
  for(var i = 0; i < characters.length; i++){
    var ch = characters[i];
    onProgress(i + 1, characters.length, "弧光 " + ch);
    // 收集该人物相关事件
    var relevant = [];
    summaries.forEach(function(s){
      (s.events || []).forEach(function(ev){
        var t = eventText(ev);
        var inChars = ev && Array.isArray(ev.characters) && ev.characters.indexOf(ch) >= 0;
        if((inChars || t.indexOf(ch) >= 0) && relevant.length < 20) relevant.push(t);
      });
    });
    if(!relevant.length) continue;
    try{
      var r = await DISTILL_LLM.chat([
        {role: "system", content: "你是人物弧光分析器。根据事件提炼人物成长弧线。返回 JSON: {\"arc_type\": \"类型\", \"arc_start\": \"起点\", \"arc_mid\": \"中点\", \"arc_end\": \"终点\"}"},
        {role: "user", content: JSON.stringify({character: ch, events: relevant})}
      ], {maxTokens: 2000, stage: "arc"});
      var m = r.content.match(/\{[\s\S]*\}/);
      arcs[ch] = (m && DISTILL_LLM.parseJsonLoose ? DISTILL_LLM.parseJsonLoose(m[0]) : (m ? JSON.parse(m[0]) : null)) || {};
    }catch(e){
      if(e && e.fatalConfig) throw e;
      console.warn('[fusheng]', e && e.message || e);
    }
  }
  return arcs;
}

function keywords(text){
  // 简单关键词提取: 2字以上中文词
  var words = text.match(/[\u4e00-\u9fa5]{2,4}/g) || [];
  var freq = {};
  words.forEach(function(w){ freq[w] = (freq[w] || 0) + 1; });
  return Object.keys(freq).filter(function(w){ return freq[w] >= 2; });
}

function pairForeshadowing(summaries, opts){
  // 伏笔配对: 关键词相似度版 (无 embedding 时的降级)
  opts = opts || {};
  var pairs = [];
  var allHooks = [];
  summaries.forEach(function(s){
    (s.hooks || []).forEach(function(h){
      allHooks.push({hook: h.hook || h, setup_chunk: s.chunk_id, setup_idx: summaries.indexOf(s)});
    });
  });
  allHooks.forEach(function(h){
    var hKeys = keywords(h.hook);
    if(!hKeys.length) return;
    var best = null, bestScore = 0;
    summaries.forEach(function(s, si){
      if(si <= h.setup_idx) return; // 只在之后找 payoff
      var sText = (s.events || []).map(eventText).join(" ");
      var score = hKeys.filter(function(k){ return sText.indexOf(k) >= 0; }).length;
      if(score > bestScore){
        bestScore = score;
        best = {payoff_chunk: s.chunk_id, payoff_event: eventText((s.events || [])[0])};
      }
    });
    if(best && bestScore >= 2){
      pairs.push({hook: h.hook, setup_chunk: h.setup_chunk, payoff_chunk: best.payoff_chunk, payoff: best.payoff_event, score: bestScore});
    }
  });
  return pairs;
}

/* ── 梗概缓存复用 (审计 #5) ─────────────────────────────────────
 * 账本精蒸轮不产 sum_ 断点, 剧情阶段会为每块重新调用一次梗概; 而粗蒸/
 * 混合轮 (batch withPlotSummary) 或上次运行早已产出同书同块的梗概。
 * 这里做可证明等价的去重: 梗概缓存按「块文本哈希」校验, 文本完全一致才
 * 复用; 命中就把 checkpoint["sum_<id>"] 填好, summarizeChunks 原逻辑
 * 直接跳过逐块调用。无缓存/文本变化时行为不变 (照常调用)。 */
function textHash(s){
  var t = String(s == null ? "" : s);
  var h = 5381;
  for(var i = 0; i < t.length; i++){ h = ((h << 5) + h + t.charCodeAt(i)) | 0; }
  return (h >>> 0).toString(36);
}
function hydrateSummaryCache(chunks, checkpoint, cache){
  if(!cache || cache.v !== 1 || !cache.items) return 0;
  var hits = 0;
  (chunks || []).forEach(function(ch){
    var e = cache.items[ch.id];
    if(!e || !e.summary) return;
    if(e.h !== textHash(ch.text || "")) return;           /* 同 id 不同文: 不复用 */
    var cur = checkpoint["sum_" + ch.id];
    if(cur && cur.summary) return;                        /* 断点已有: 不覆盖 */
    checkpoint["sum_" + ch.id] = {summary: e.summary, fromCache: true};
    hits++;
  });
  return hits;
}
function collectSummaryCache(chunks, checkpoint, prev){
  var out = {v: 1, items: {}};
  var cur = {};
  (chunks || []).forEach(function(ch){ cur[ch.id] = 1; });
  /* 只保留本次块集里的旧条目 (换分块后旧 id 自动清掉), 再用当前断点覆盖 */
  if(prev && prev.v === 1 && prev.items){
    Object.keys(prev.items).forEach(function(id){
      if(cur[id]) out.items[id] = prev.items[id];
    });
  }
  (chunks || []).forEach(function(ch){
    var s = checkpoint["sum_" + ch.id];
    if(s && s.summary) out.items[ch.id] = {h: textHash(ch.text || ""), summary: s.summary};
  });
  return out;
}

return {
  summarizeChunks: summarizeChunks,
  buildOutline: buildOutline,
  extractConflicts: extractConflicts,
  extractArcs: extractArcs,
  pairForeshadowing: pairForeshadowing,
  buildTimeline: buildTimeline,
  buildCharEvents: buildCharEvents,
  eventsUpTo: eventsUpTo,
  normEvent: normEvent,
  eventText: eventText,
  hydrateSummaryCache: hydrateSummaryCache,
  collectSummaryCache: collectSummaryCache,
  _textHash: textHash
};
})();
