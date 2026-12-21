/* 出处索引 (2026-10-07): 借鉴 TavernWeave 来源链。
 * 四态: canon / ref / inference / unknown
 * 每条事实: {field, value, source, chunk_id, certainty}
 */
var DISTILL_PROVENANCE = (function(){
"use strict";

// 从标注文本提取来源: [canon:ch001] [ref:ch002] [inference:ch003] [unknown]
var SOURCE_RE = /\[(canon|ref|inference|unknown)(?::([a-z0-9_\-]+))?\]/gi;

function parseAnnotated(text){
  // 返回 [{text, source, chunk_id}]
  var out = [], last = 0, m;
  SOURCE_RE.lastIndex = 0;
  while((m = SOURCE_RE.exec(text))){
    var before = text.slice(last, m.index).trim();
    if(before) out.push({text: before, source: m[1].toLowerCase(), chunk_id: m[2] || null});
    last = m.index + m[0].length;
  }
  var tail = text.slice(last).trim();
  if(tail) out.push({text: tail, source: "unknown", chunk_id: null});
  return out;
}

function buildIndex(pkgId, characters){
  // 为剧本包构建 provenance.json
  var index = {
    package: pkgId,
    built: Date.now(),
    facts: []  // {character, field, value, source, chunk_id}
  };
  /* 精蒸账本路径 (distillLedger) 的 _distill 字段不带 [canon:ch…] 行内标注：
   * 字段与来源事实的映射单独存在 card._fieldFacts[field]=[seq…]，事实在
   * ledger.facts[character] 中带 chunkId/unverified。没有这层回填时，所有字段
   * 都被当成 unknown，质量门的「引用覆盖/引用密度」永远判 fail（实测 64 分）。
   * 回填只补没有有效行内标注的字段，旧包/非账本字段保持不变。 */
  var ledger = null;
  try{ ledger = DISTILL_PACKAGE.getData(pkgId, "ledger") || null; }catch(e){ ledger = null; }
  var lfacts = (ledger && ledger.facts && typeof ledger.facts === "object") ? ledger.facts : {};
  characters.forEach(function(name){
    var card = DISTILL_PACKAGE.getCharacterCard(pkgId, name);
    if(!card || !card._distill) return;
    var bySeq = {};
    var llist = Array.isArray(lfacts[name]) ? lfacts[name] : [];
    for(var li = 0; li < llist.length; li++){
      var lf = llist[li];
      if(lf && typeof lf === "object" && lf.seq != null) bySeq[String(lf.seq)] = lf;
    }
    var ff = (card._fieldFacts && typeof card._fieldFacts === "object") ? card._fieldFacts : null;
    Object.keys(card._distill).forEach(function(field){
      var val = card._distill[field];
      if(!val || typeof val !== "string") return;
      var parsed = parseAnnotated(val);
      var hasSource = parsed.some(function(f){ return f.source && f.source !== "unknown"; });
      if(!hasSource && ff && Array.isArray(ff[field]) && ff[field].length){
        var used = 0;
        ff[field].forEach(function(seq){
          var lf2 = bySeq[String(seq)];
          if(!lf2) return;
          index.facts.push({
            character: name,
            field: field,
            value: String(lf2.statement || "").slice(0, 200),
            source: lf2.unverified ? "inference" : "canon",
            chunk_id: lf2.chunkId || null
          });
          used++;
        });
        if(used) return;
      }
      parsed.forEach(function(f){
        index.facts.push({
          character: name,
          field: field,
          value: f.text.slice(0, 200),
          source: f.source,
          chunk_id: f.chunk_id
        });
      });
    });
  });
  DISTILL_PACKAGE.saveData(pkgId, "provenance", index);
  return index;
}

function stats(index){
  var s = {canon: 0, ref: 0, inference: 0, unknown: 0};
  index.facts.forEach(function(f){ s[f.source] = (s[f.source] || 0) + 1; });
  return s;
}

// 引用存在性校验: 检查事实引用的 chunk_id 是否真实存在
// validChunkIds: string[] (如 ["ch001", "ch002-1", ...])
// 返回: 引用了不存在 chunk 的事实列表
function validateCitations(index, validChunkIds){
  var idSet = {};
  (validChunkIds || []).forEach(function(id){ idSet[id] = true; });
  return index.facts.filter(function(f){
    return f.chunk_id && !idSet[f.chunk_id];
  });
}

// 来源哈希+字符位置 (TavernWeave B1)
// 每条事实记录冻结摘录+字符位置+哈希，chunk重切后仍可定位，防LLM篡改引用
function simpleHash(s){
  var h = 0;
  s = String(s || "");
  for(var i = 0; i < s.length; i++){
    h = ((h << 5) - h + s.charCodeAt(i)) | 0;
  }
  return (h >>> 0).toString(36);
}

// 证据确定性分级 (TavernWeave B2)
// confirmed: 同一事实在≥2个chunk独立出现 (多源互证)
// single: 单源
// uncertain: 存疑 (source为unknown/inference)
function gradeCertainty(index){
  // 按 (character, field, 归一化value) 分组
  function norm(s){ return (s || "").replace(/[\s\p{P}]/gu, "").slice(0, 20); }
  var groups = {};
  index.facts.forEach(function(f){
    var key = f.character + "|" + f.field + "|" + norm(f.value);
    if(!groups[key]) groups[key] = [];
    groups[key].push(f);
  });
  Object.keys(groups).forEach(function(k){
    var fs = groups[k];
    var chunks = {};
    fs.forEach(function(f){ if(f.chunk_id) chunks[f.chunk_id] = 1; });
    var n = Object.keys(chunks).length;
    var certainty = "single";
    if(fs[0].source === "unknown" || fs[0].source === "inference") certainty = "uncertain";
    else if(n >= 2) certainty = "confirmed";
    fs.forEach(function(f){ f.certainty = certainty; });
  });
  return index;
}

// 为出处索引补充来源定位信息
// chunks: [{id, text}]
function enrichSourceLocation(index, chunks){
  var chunkMap = {};
  (chunks || []).forEach(function(c){ chunkMap[c.id] = c.text || ""; });
  function norm(s){ return (s || "").replace(/[\s\p{P}]/gu, ""); }
  index.facts.forEach(function(f){
    if(!f.chunk_id || !chunkMap[f.chunk_id]) return;
    var text = chunkMap[f.chunk_id];
    var normText = norm(text);
    // 找事实关键词在原文的位置
    var val = norm(f.value);
    var pos = -1, excerpt = "";
    // 试滑窗找位置 (16→4字)
    for(var len = 16; len >= 4; len -= 4){
      for(var s = 0; s <= val.length - len; s += 2){
        var w = val.slice(s, s + len);
        if(w.length < 4) continue;
        var p = normText.indexOf(w);
        if(p >= 0){ pos = p; excerpt = w; break; }
      }
      if(pos >= 0) break;
    }
    if(pos >= 0){
      f.char_pos = pos;
      f.excerpt = excerpt;
      f.excerpt_hash = simpleHash(excerpt);
    }
  });
  return index;
}

// 引用内容真实性校验 (dama-cyber 镜像翻转: 他的"防抄袭审计" → 我们的"引用真实性校验")
// 档案是转述不是原文摘录，所以用关键词模式而非精确16字匹配：
// 提取事实中的关键2字词，检查是否在对应 chunk 出现
// 关键词全都不在 = "无锚定引用"
// chunks: [{id, text}]
// 返回: [{fact, reason}]
function verifyCitationContent(index, chunks){
  var chunkMap = {};
  (chunks || []).forEach(function(c){ chunkMap[c.id] = c.text || ""; });
  var bad = [];
  function norm(s){ return (s || "").replace(/[\s\p{P}]/gu, ""); }
  // 停用词
  var STOP = "的了着过和与在是有一不也都就才很更最这那哪什么怎么为什么可以应该能够需要进行成为作为以及或者但而因为所以如果虽然尽管";
  index.facts.forEach(function(f){
    if(!f.chunk_id || !chunkMap[f.chunk_id]) return;
    if(f.source === "unknown" || f.source === "inference") return; // 推断类不校验
    var normText = norm(chunkMap[f.chunk_id]);
    var val = norm(f.value);
    if(val.length < 4) return;
    // 提取2字关键词 (去停用)
    var keywords = [];
    for(var i = 0; i < val.length - 1; i++){
      var w = val.slice(i, i + 2);
      if(STOP.indexOf(w) < 0) keywords.push(w);
    }
    if(!keywords.length) return;
    // 至少30%关键词命中才算有锚定
    var hits = keywords.filter(function(w){ return normText.indexOf(w) >= 0; });
    if(hits.length / keywords.length < 0.3){
      bad.push({fact: f, reason: "关键词在原文命中率仅 " + Math.round(hits.length / keywords.length * 100) + "%"});
    }
  });
  return bad;
}

var SOURCE_LABEL = {
  canon: "原文实证",
  ref: "间接旁证",
  inference: "合理推断",
  unknown: "无依据"
};

var SOURCE_COLOR = {
  canon: "var(--gold)",
  ref: "#7fb3d5",
  inference: "var(--warn)",
  unknown: "var(--ink-faint)"
};

return {
  parseAnnotated: parseAnnotated,
  buildIndex: buildIndex,
  stats: stats,
  validateCitations: validateCitations,
  verifyCitationContent: verifyCitationContent,
  enrichSourceLocation: enrichSourceLocation,
  simpleHash: simpleHash,
  gradeCertainty: gradeCertainty,
  SOURCE_LABEL: SOURCE_LABEL,
  SOURCE_COLOR: SOURCE_COLOR
};
})();
