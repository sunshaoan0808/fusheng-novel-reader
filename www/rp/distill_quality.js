/* 质量门 (2026-10-07): 借鉴 Cardwright 导出检查 + dama-cyber 三档。
 * 剧本包导出/完成前跑纯规则检查，零 token。
 * 输出: {score, level: "pass"|"warn"|"fail", checks: [{id, level, msg}]}
 */
var DISTILL_QUALITY = (function(){
"use strict";

/* 画像字段口径: 必须与 distill_core 的提示词同一份常量。
 * 早期这里手写了 17 个字段, 而提示词只产出 8 个 → 完整度上限 24%, 恒判"建议重蒸"。
 * 现在 DISTILL_CORE 在场时整体取它的 PROFILE_FIELDS(17 个, 含外在集群);
 * 这个兜底名单只在 DISTILL_CORE 没加载时生效, 仍须与 FIELD_SPEC 保持同序同集。 */
var FALLBACK_FIELDS = ["core_identity", "core_traits", "speech_style", "typical_lines",
  "background", "soul_goal", "key_bonds",
  "appearance_feature", "visual_identity", "physical_marks", "voice_dressing",
  "signature_items", "habit_action", "carry_style", "others_impression",
  "reputation", "action_pattern"];
var PROFILE_FIELDS = (function(){
  try{
    if(typeof DISTILL_CORE !== "undefined"){
      /* 完整度按核心字段集 (17) 打分: 全套 98 字段是"尽量覆盖"的产出面,
       * 不是完整度分母, 否则全套模式下完整度恒低、误报"建议重蒸"。 */
      if(DISTILL_CORE.CORE_FIELDS && DISTILL_CORE.CORE_FIELDS.length) return DISTILL_CORE.CORE_FIELDS.slice();
      if(DISTILL_CORE.PROFILE_FIELDS && DISTILL_CORE.PROFILE_FIELDS.length) return DISTILL_CORE.PROFILE_FIELDS.slice();
    }
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  return FALLBACK_FIELDS.slice();
})();

// AI 腔禁用模式 (dama-cyber 镜像翻转: 他的"去AI味" → 我们的"档案去AI腔")
var AI_CLICHE_PATTERNS = [
  "眼中闪过", "嘴角勾起", "眼眶微红", "不可置信", "眼底闪过", "咬了咬唇", "冷冷地说",
  "不仅是.*更是", "不是.*而是", "既.*又", "一种说不出的",
  "真正的.*是", "的意义在于", "谁说.*就一定"
];

function detectAiCliche(text){
  var hits = [];
  AI_CLICHE_PATTERNS.forEach(function(p){
    try{
      var re = new RegExp(p, "g");
      var m = text.match(re);
      if(m) hits.push({pattern: p, count: m.length});
    }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  });
  return hits;
}

// C1: polish 自动修复 (dama-cyber: 只报警→能修)
var AI_CLICHE_FIXES = [
  ["眼中闪过一丝", ""],
  ["眼中闪过", ""],
  ["眼底闪过", ""],
  ["嘴角勾起一抹", ""],
  ["嘴角勾起", ""],
  ["眼眶微红", "眼圈发红"],
  ["咬了咬唇", "抿了抿嘴"],
  ["冷冷地说", "说道"],
  ["不可置信地", "难以置信地"],
  ["一种说不出的", ""]
];

function polishAiCliche(text){
  var fixed = String(text || "");
  var count = 0;
  AI_CLICHE_FIXES.forEach(function(pair){
    try{
      var re = new RegExp(pair[0], "g");
      var before = fixed;
      fixed = fixed.replace(re, pair[1]);
      if(fixed !== before) count++;
    }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  });
  fixed = fixed.replace(/\s{2,}/g, " ").trim();
  return {text: fixed, fixed: count};
}

function checkInner(pkgId){
  var checks = [];
  var pkg = DISTILL_PACKAGE.getPackage(pkgId);
  if(!pkg){
    return {score: 0, level: "fail", checks: [{id: "pkg", level: "fail", msg: "剧本包不存在"}]};
  }

  var cards = DISTILL_PACKAGE.listCharacterCards(pkgId);
  var withCard = cards.filter(function(c){ return c.hasCard; });

  // 1. 角色卡覆盖率
  if(!cards.length){
    checks.push({id: "chars", level: "fail", msg: "没有角色"});
  } else if(withCard.length < cards.length){
    checks.push({id: "chars", level: "warn",
      msg: "角色卡 " + withCard.length + "/" + cards.length + " 已生成"});
  } else {
    checks.push({id: "chars", level: "pass",
      msg: "角色卡 " + withCard.length + "/" + cards.length + " 已生成"});
  }

  // 2. 字段完整度
  var fieldTotal = 0, fieldFilled = 0;
  withCard.forEach(function(c){
    var card = DISTILL_PACKAGE.getCharacterCard(pkgId, c.name);
    var d = (card && card._distill) || {};
    PROFILE_FIELDS.forEach(function(f){
      fieldTotal++;
      if(d[f] && String(d[f]).trim().length > 10) fieldFilled++;
    });
  });
  var fieldRate = fieldTotal ? fieldFilled / fieldTotal : 0;
  if(fieldRate >= 0.8){
    checks.push({id: "fields", level: "pass",
      msg: "字段完整度 " + Math.round(fieldRate * 100) + "%"});
  } else if(fieldRate >= 0.5){
    checks.push({id: "fields", level: "warn",
      msg: "字段完整度 " + Math.round(fieldRate * 100) + "%，部分字段缺失"});
  } else {
    checks.push({id: "fields", level: "fail",
      msg: "字段完整度仅 " + Math.round(fieldRate * 100) + "%，建议重蒸"});
  }

  // 2.5 AI 腔检测
  var clicheHits = [];
  withCard.forEach(function(c){
    var card = DISTILL_PACKAGE.getCharacterCard(pkgId, c.name);
    var d = (card && card._distill) || {};
    PROFILE_FIELDS.forEach(function(f){
      var val = d[f];
      if(val && typeof val === "string"){
        var hits = detectAiCliche(val);
        hits.forEach(function(h){
          clicheHits.push({character: c.name, field: f, pattern: h.pattern, count: h.count});
        });
      }
    });
  });
  if(!clicheHits.length){
    checks.push({id: "aicliche", level: "pass", msg: "无 AI 腔"});
  } else if(clicheHits.length <= 3){
    checks.push({id: "aicliche", level: "warn",
      msg: clicheHits.length + " 处疑似 AI 腔 (" + clicheHits.slice(0, 2).map(function(h){ return h.pattern; }).join("、") + ")"});
  } else {
    checks.push({id: "aicliche", level: "fail",
      msg: clicheHits.length + " 处 AI 腔，建议用改动单重写"});
  }

  // 3. 引用覆盖率 (四态标注)
  var prov = DISTILL_PACKAGE.getData(pkgId, "provenance");
  if(prov && prov.facts && prov.facts.length){
    var st = DISTILL_PROVENANCE.stats(prov);
    var total = prov.facts.length;
    var grounded = (st.canon || 0) + (st.ref || 0);
    var rate = grounded / total;
    // 引用存在性校验依赖 chunks，而包里不存正文；真正的存在性/无锚定校验在蒸馏结束时
    // 由 DISTILL_PROVENANCE.validateCitations + verifyCitationContent 做，结果存在 unanchored 里。
    if(rate >= 0.6){
      checks.push({id: "citations", level: "pass",
        msg: "引用覆盖 " + Math.round(rate * 100) + "% (" + grounded + "/" + total + " 有依据)"});
    } else if(rate >= 0.3){
      checks.push({id: "citations", level: "warn",
        msg: "引用覆盖 " + Math.round(rate * 100) + "%，" + (st.unknown || 0) + " 条无依据"});
    } else {
      checks.push({id: "citations", level: "fail",
        msg: "引用覆盖仅 " + Math.round(rate * 100) + "%，多为无依据推断"});
    }
  } else {
    checks.push({id: "citations", level: "warn", msg: "无出处索引"});
  }

  // 3.5 引用密度 (dama-cyber 镜像翻转: 他的"爽点密度" → 我们的"引用密度")
  // 每百字有依据引用数，衡量档案的实证扎实程度
  if(prov && prov.facts && prov.facts.length){
    var totalChars = 0, groundedCount = 0;
    prov.facts.forEach(function(f){
      totalChars += (f.value || "").length;
      if(f.source === "canon" || f.source === "ref") groundedCount++;
    });
    var density = totalChars ? (groundedCount / totalChars * 100) : 0;
    if(density >= 1.5){
      checks.push({id: "density", level: "pass",
        msg: "引用密度 " + density.toFixed(1) + "/百字"});
    } else if(density >= 0.8){
      checks.push({id: "density", level: "warn",
        msg: "引用密度 " + density.toFixed(1) + "/百字，实证偏稀疏"});
    } else {
      checks.push({id: "density", level: "fail",
        msg: "引用密度仅 " + density.toFixed(1) + "/百字，多为无依据论述"});
    }
  }

  // 关系数据 (下面 3.7 与 4 都要用, 必须在此处取, 不能留到 4 再声明)
  var rels = DISTILL_PACKAGE.getData(pkgId, "relations") || [];

  // 3.7 孤证关系 (C2)
  var isolatedRels = rels.filter(function(e){ return e._isolated; });
  if(isolatedRels.length){
    checks.push({id: "isolated_rels", level: "warn",
      msg: isolatedRels.length + " 条关系为单chunk孤证 (可能为幻觉)"});
  }

  // 4. 关系覆盖率
  var relChars = {};
  rels.forEach(function(e){
    relChars[e.source_character] = 1;
    relChars[e.target_character] = 1;
  });
  var relCover = withCard.length ? Object.keys(relChars).length / withCard.length : 0;
  if(relCover >= 0.7){
    checks.push({id: "relations", level: "pass",
      msg: "关系覆盖 " + Object.keys(relChars).length + "/" + withCard.length + " 人"});
  } else if(rels.length){
    checks.push({id: "relations", level: "warn",
      msg: "关系覆盖 " + Object.keys(relChars).length + "/" + withCard.length + " 人"});
  } else {
    checks.push({id: "relations", level: "warn", msg: "无关系数据"});
  }

  // 4.5 无锚定引用
  var unanchored = DISTILL_PACKAGE.getData(pkgId, "unanchored") || [];
  if(unanchored.length){
    checks.push({id: "unanchored", level: "fail",
      msg: unanchored.length + " 条引用内容在原文找不到 (幻觉嫌疑)"});
  }

  // 4.7 时序泄漏 (蒸馏结束时算好并存在包里，见 distill_ui；不再依赖内存里的 window 全局)
  try{
    var leaks = DISTILL_PACKAGE.getData(pkgId, "timeleak");
    if(leaks && leaks.length){
      checks.push({id: "timeleak", level: "fail",
        msg: leaks.length + " 处疑似时序泄漏 (前期档案含后期信息: " +
          leaks.slice(0, 2).map(function(l){ return l.character + ":" + l.term; }).join("、") + ")"});
    }else if(leaks){
      checks.push({id: "timeleak", level: "pass", msg: "无时序泄漏"});
    }
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }

  // 5. 剧情完整度 (完整模式)
  var plot = DISTILL_PACKAGE.getData(pkgId, "plot");
  if(plot){
    var ok = (plot.sections && plot.sections.length) && (plot.conflicts && plot.conflicts.length);
    checks.push(ok ?
      {id: "plot", level: "pass", msg: "剧情层完整 (" + plot.sections.length + " 节大纲)"} :
      {id: "plot", level: "warn", msg: "剧情层不完整"});
  }

  // 综合评分: 归一化——pass 记满、warn 记半、fail 记 0, 按实际检查项数折算百分制。
  // (旧公式「每项 +20、封顶 100」在检查项加到 10+ 后饱和: 5 个 pass 即满分,
  //  出现过「判定 ❌ 却 100 分」的矛盾面板, 2026-11-02 改。)
  var earned = 0;
  checks.forEach(function(c){
    earned += c.level === "pass" ? 1 : c.level === "warn" ? 0.5 : 0;
  });
  var score = checks.length ? Math.round(earned / checks.length * 100) : 0;
  var level = "pass";
  if(checks.some(function(c){ return c.level === "fail"; })) level = "fail";
  else if(checks.some(function(c){ return c.level === "warn"; })) level = "warn";

  return {score: score, level: level, checks: checks};
}

/* 内部错误必须可见: 之前 UI 用空 catch 吞掉了 check() 的异常,
 * 面板整块空白, 表现为"没有质量门"。现在异常变成一条 fail 检查项。 */
function check(pkgId){
  try{
    return checkInner(pkgId);
  }catch(e){
    return {score: 0, level: "fail", checks: [{
      id: "internal", level: "fail",
      msg: "质量门内部错误: " + ((e && e.message) || String(e))
    }]};
  }
}

var LEVEL_ICON = {pass: "✅", warn: "⚠️", fail: "❌"};
var LEVEL_COLOR = {pass: "var(--green)", warn: "var(--warn)", fail: "var(--red)"};
var LEVEL_SVG = {
  pass: '<svg class="ic" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 6L9 17l-5-5"/></svg>',
  warn: '<svg class="ic" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0Z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>',
  fail: '<svg class="ic" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="m15 9-6 6"/><path d="m9 9 6 6"/></svg>'
};

/* 与其它模块一致: 优先用全局 escH, 独立加载(测试 vm)时回退同款实现。
 * 直接调 esc 在没有 app.js 的环境里会 ReferenceError，整个质量门渲染就废了。 */
var escQ = (typeof escH === "function") ? escH : function(s){
  return String(s == null ? "" : s)
    .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
};

function renderReport(q){
  var col = LEVEL_COLOR[q.level] || "var(--gold)";
  var ic = LEVEL_SVG[q.level] || "";
  return `<div class="card" style="margin-bottom:12px">
    <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;font-weight:600;margin-bottom:8px"><span>质量门</span><span style="display:inline-flex;align-items:center;gap:4px;padding:2px 10px;border-radius:var(--r-full);font-size:calc(12px * var(--fs));color:${col};background:color-mix(in srgb, ${col} 12%, transparent);border:1px solid color-mix(in srgb, ${col} 35%, transparent)">${ic} ${q.score}分</span></div>
    ${q.checks.map(function(c){
      var cCol = LEVEL_COLOR[c.level] || "var(--ink-dim)";
      var cIc = LEVEL_SVG[c.level] || "";
      return `<div style="display:flex;align-items:flex-start;gap:6px;font-size:calc(12px * var(--fs));padding:3px 0;line-height:1.5">
        <span style="color:${cCol};flex:none;margin-top:2px">${cIc}</span><span>${escQ(c.msg)}</span></div>`;
    }).join("")}
  </div>`;
}

return {
  check: check,
  renderReport: renderReport,
  detectAiCliche: detectAiCliche,
  polishAiCliche: polishAiCliche,
  LEVEL_ICON: LEVEL_ICON,
  PROFILE_FIELDS: PROFILE_FIELDS
};
})();
