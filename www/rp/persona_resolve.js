/* 角色变化 v2 三期·消费端 (2026-12-01): 按人生阶段解析画像。
 *
 * 管线 life_stages 在卡上挂了 stages/axes/event_log/knowledge(加性字段,
 * 老卡没有)。本模块把"当前扮演哪个阶段"落到聊天:
 * - resolveCard(card, stageId): 扁平 fields 被该阶段 overrides 覆盖后的
 *   解析视图(persona(T) = 主档 ⊕ stage(T).overrides), 原卡不改。
 * - renderStagePrompt(card, stageId): 阶段段文本——轴在该阶段的位置 +
 *   知识边界。知识边界是硬过滤口径(TimeChara): since_stage 晚于当前
 *   阶段的事实、以及尚未发生的事件, 明确列为"不知道/未发生", 不是降权。
 * - 选择按 (runId, 角色名) 存 localStorage nd_stage_sel_v1; 不选 =
 *   全书综合, 行为与旧版完全一致(零回归)。
 */
const RP_STAGE = (function(){
"use strict";

var SEL_KEY = "nd_stage_sel_v1";

function stagesOf(card){
  return (card && Array.isArray(card.stages)) ? card.stages : [];
}
function stageIdx(card, stageId){
  var ss = stagesOf(card);
  for(var i = 0; i < ss.length; i++) if(ss[i].stage_id === stageId) return i;
  return -1;
}
function getSel(runId, name){
  try{
    var m = JSON.parse(localStorage.getItem(SEL_KEY) || "{}");
    return m[runId + "|" + name] || "";
  }catch(e){ return ""; }
}
function setSel(runId, name, stageId){
  try{
    var m = JSON.parse(localStorage.getItem(SEL_KEY) || "{}");
    if(stageId) m[runId + "|" + name] = stageId;
    else delete m[runId + "|" + name];
    localStorage.setItem(SEL_KEY, JSON.stringify(m));
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
}

/* 解析视图: fields 以阶段 overrides 覆盖; age_stage 无覆盖时锚到本阶段 */
function resolveCard(card, stageId){
  if(!card || !stageId) return card;
  var idx = stageIdx(card, stageId);
  if(idx < 0) return card;
  var st = stagesOf(card)[idx];
  var fields = {};
  var src = card.fields || {};
  /* F-P1: 卡体/阶段字段来自不可信导入 JSON，跳过保留名，只拷自有键 */
  Object.keys(src).forEach(function(k){
    if(k === "__proto__" || k === "constructor" || k === "prototype") return;
    fields[k] = src[k];
  });
  var ov = st.overrides || {};
  Object.keys(ov).forEach(function(k2){
    if(k2 === "__proto__" || k2 === "constructor" || k2 === "prototype") return;
    if(ov[k2]) fields[k2] = ov[k2];
  });
  if(!ov.age_stage) fields.age_stage = st.stage_id + "（" + (st.age_range || "") + "）";
  var out = {};
  Object.keys(card).forEach(function(p){
    if(p === "__proto__" || p === "constructor" || p === "prototype") return;
    out[p] = card[p];
  });
  out.fields = fields;
  out.__stageResolved = stageId;
  return out;
}

/* 知识记录: 卡上有 knowledge 直接用; 没有则从 event_log 现场汇总
 * (与管线 aggregate_knowledge 同口径: 最早得知优先) */
function knowledgeOf(card){
  if(card && Array.isArray(card.knowledge)) return card.knowledge;
  var out = [], seen = {};
  var log = (card && Array.isArray(card.event_log)) ? card.event_log : [];
  log.forEach(function(e){
    (e.knowledge_gained || []).forEach(function(f){
      if(seen[f]) return;
      seen[f] = 1;
      out.push({fact: f, since_chunk: e.chunk, since_stage: e.setting_stage,
                via_event: e.event_id});
    });
  });
  return out;
}

function cut(s, n){ s = String(s == null ? "" : s); return s.length > n ? s.slice(0, n) + "…" : s; }

function renderStagePrompt(card, stageId){
  if(!card || !stageId) return "";
  var idx = stageIdx(card, stageId);
  if(idx < 0) return "";
  var st = stagesOf(card)[idx];
  var lines = [];
  lines.push("【人生阶段：" + st.stage_id + "（" + (st.age_range || "") + "）】");
  lines.push("你现在扮演的是处于这一阶段的" + (card.name || "") +
    "：外貌、目标、关系、说话方式都以本阶段为准，不要混入其他阶段的状态。");
  (card.axes || []).forEach(function(ax){
    (ax.phases || []).forEach(function(ph){
      if(ph.stage === stageId && ph.desc)
        lines.push("· " + ax.name + "：" + (ph.position || "") + "——" + cut(ph.desc, 90));
    });
  });
  var knows = [], notKnows = [];
  knowledgeOf(card).forEach(function(kn){
    var ki = stageIdx(card, kn.since_stage);
    if(ki >= 0 && ki <= idx) knows.push(kn.fact);
    else notKnows.push(kn.fact);
  });
  if(knows.length)
    lines.push("已知（可以自然提及）：" + knows.slice(0, 8).map(function(f){ return cut(f, 40); }).join("；"));
  if(notKnows.length)
    lines.push("尚不知道（硬约束：绝不能提及、暗示或表现出知道）：" +
      notKnows.slice(0, 8).map(function(f){ return cut(f, 40); }).join("；"));
  var later = [];
  (card.event_log || []).forEach(function(e){
    var ei = stageIdx(card, e.setting_stage);
    if(ei > idx && e.summary) later.push(e.summary);
  });
  if(later.length)
    lines.push("尚未发生（不得预知、不得提前反应）：" +
      later.slice(0, 5).map(function(s){ return cut(s, 40); }).join("；"));
  return lines.join("\n");
}

/* ---------- 自动切段 (2026-12-01 走剧本整改三): 阶段随章节进度跟随 ----------
 * 手动选段仍是最高优先级; 未手动选时, 若聊天设了章节进度 (chapterIdx),
 * 按该章 section 的 chunk 区间推导角色当前阶段:
 * - 主口径: 各阶段 chunk_ids 落入 section.chunk_range 的数量, 多者胜;
 *   同票取阶段序更晚者 (故事向前走)。
 * - 无交集: 取 chunk 距离区间最近的阶段。
 * 章节指针与 stage chunk_ids 同为管线 chunk 宇宙, 口径确定性、零 LLM。 */
function chunkNum(id){
  var m = /^ch(\d+)(?:-(\d+))?/.exec(String(id == null ? "" : id));
  return m ? (+m[1]) * 1000 + (+(m[2] || 0)) : -1;
}
function stageForSection(card, section){
  var ss = stagesOf(card);
  if(!ss.length || !section) return "";
  var cr = section.chunk_range || section.chunkRange || [];
  if(!cr.length) return "";
  var a = chunkNum(cr[0]), b = chunkNum(cr[cr.length - 1]);
  if(a < 0 || b < 0) return "";
  var best = "", bestN = 0;
  ss.forEach(function(st){
    var n = 0;
    (st.chunk_ids || []).forEach(function(cid){
      var v = chunkNum(cid);
      if(v >= a && v <= b) n++;
    });
    if(n > 0 && n >= bestN){ best = st.stage_id; bestN = n; }
  });
  if(best) return best;
  var bestD = Infinity;
  ss.forEach(function(st){
    (st.chunk_ids || []).forEach(function(cid){
      var v = chunkNum(cid);
      if(v < 0) return;
      var d = v < a ? a - v : v - b;
      if(d < bestD){ bestD = d; best = st.stage_id; }
    });
  });
  return best || "";
}
function autoStageId(card, sections, chapterIdx){
  if(!Array.isArray(sections) || typeof chapterIdx !== "number"
      || chapterIdx < 0 || chapterIdx >= sections.length) return "";
  return stageForSection(card, sections[chapterIdx]);
}
/* 生效选段: 手动 > 自动 (章节进度) > 无 (全书综合, 旧行为) */
function effectiveSel(runId, name, card, autoCtx){
  var manual = getSel(runId, name);
  if(manual) return { stageId: manual, source: "manual" };
  if(autoCtx){
    var a = autoStageId(card, autoCtx.sections, autoCtx.chapterIdx);
    if(a) return { stageId: a, source: "auto" };
  }
  return { stageId: "", source: "" };
}

return {
  stagesOf: stagesOf, stageIdx: stageIdx,
  getSel: getSel, setSel: setSel,
  resolveCard: resolveCard, knowledgeOf: knowledgeOf,
  renderStagePrompt: renderStagePrompt,
  chunkNum: chunkNum, stageForSection: stageForSection,
  autoStageId: autoStageId, effectiveSel: effectiveSel,
};
})();
