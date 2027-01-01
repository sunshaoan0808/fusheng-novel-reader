/* 内置剧本包 seed + 剧本包穿越适配（纯函数式装配，不发明数据）
 *
 * seed(): 把随 APK 发布的 __FS_BUILTIN_DISTILL_PKGS__ 写进 DISTILL_PACKAGE（固定 id，幂等）。
 * ensureBooks(): 把每个已安装的剧本包（内置/导入/手机蒸馏）装配成一个「书」run
 *   run_id = distill_<pkgId>，同时注册 __WORLDCARD_<runId> 和 __DATA__.rp_cards[runId]。
 *   这样穿越页「走原著线」可以直接按书走现有 plotrun 管线（stage=plot.sections，
 *   node=每节一个后台节点），聊天 prompt 的资料由 run.worldbook + RP.findCard 提供。
 *   数据为空的包（还没有 plot/worldbook/cards）跳过，不生成空壳世界。
 */
(function(){
"use strict";

function _warn(e){ try{ console.warn('[fusheng]', e && e.message || e); }catch(_e){} }

/* ---------- 内置 seed ---------- */
function seed(){
  try{
    var arr = (typeof window !== "undefined" && window && Array.isArray(window.__FS_BUILTIN_DISTILL_PKGS__))
      ? window.__FS_BUILTIN_DISTILL_PKGS__ : [];
    if(typeof DISTILL_PACKAGE === "undefined") return;
    for(var i = 0; i < arr.length; i++){
      var data = arr[i];
      if(!data || !data.meta || typeof data.meta !== "object" || !data.meta.novel) continue;
      var id = String(data.meta.id || "").slice(0, 80);
      if(!id || DISTILL_PACKAGE.getPackage(id)) continue;
      var pkg = DISTILL_PACKAGE.createPackage(String(data.meta.novel).slice(0, 200), {id: id, builtin: true});
      if(!pkg) continue;
      var san = DISTILL_PACKAGE.sanitizeImportCharacters(data.meta.characters);
      pkg.characters = san.characters;
      /* P1: 知识边界元数据随包 seed（优先包内 meta.knowledge，旧包可走内置注册表） */
      try{
        var kmeta = (data.meta && data.meta.knowledge) || (window.__FS_PKG_KNOWLEDGE__ && window.__FS_PKG_KNOWLEDGE__[id]) || null;
        if(kmeta && typeof kmeta === "object") pkg.knowledge = kmeta;
      }catch(e){ _warn(e); }
      DISTILL_PACKAGE.updatePackage(pkg);
      var cardsIn = (data.characters && typeof data.characters === "object" && !Array.isArray(data.characters)) ? data.characters : {};
      Object.keys(cardsIn).forEach(function(name){
        if(cardsIn[name] && typeof cardsIn[name] === "object") DISTILL_PACKAGE.saveCharacterCard(pkg.id, name, cardsIn[name]);
      });
      var keys = DISTILL_PACKAGE.DATA_KEYS || ["relations","plot","worldbook","provenance","audits","probes","openings","unanchored","change_log","char_backups","ledger","cast","timeline","char_events"];
      keys.forEach(function(k){
        if(data[k] != null) DISTILL_PACKAGE.saveData(pkg.id, k, data[k]);
      });
    }
  }catch(e){ _warn(e); }
}

/* ---------- 剧本包 → 原生导演蓝图 / 书 run / rp_cards ----------
 * 不再生成假的 worldcard：RP_PLOTRUN 直接调用 director() 读剧本包的
 * plot.sections / characters 生成 stages/nodes。这里只保留轻量 run（给
 * buildWorldBible 的 worldbook 与书架/聊天入口）和 rp_cards（给在场人物简报）。 */
var _dirCache = {};
/* 原著重演：第三幕的十拍（含父母/童叶走廊、录像动机两张过渡拍）。
 * 只在设置页开启 canonReplay 时替换该幕 parts 并设为前台节点；默认关闭零变化。 */
var CANON_REPLAY_BEATS = {
  "pkg_my43x5m2_bqf0": {
    "2": [
      "石望舒深夜回家，江柏追问她与张钱宇的关系；她捏着他的脸说他吃醋，两人拉钩约定“以后信我”，江柏决定搬去跟母亲住。",
      "江柏夜里跟踪石望舒到酒吧，看见张钱宇替她拉椅子；回家后他故意把童叶的丝袜留在客厅沙发上，试探父亲的反应。",
      "江阳与童叶因童超争吵，江柏偷听到“当年的事”；童叶把他堵在走廊，低声说“你妈不要你，我可要”。",
      "江柏选择跟母亲生活，搬去和石望舒住。",
      "周五放学，江柏在路口被两名戴口罩的大汉套头绑上面包车。",
      "面包车把江柏送到城西一栋楼；绑匪把他交给老板，拿走手机，逼他给石望舒打电话。",
      "电话里江柏哭着喊“妈，别来”，但石望舒仍独自前往救人。",
      "石望舒独自进入废弃楼，被绑匪制住并被下药昏迷；江柏也被灌药。",
      "药效与恐惧下，江柏与昏迷的母亲发生第一次关系；石望舒醒来没有推开他，只说“别告诉任何人”。",
      "童叶早就用录像留下把柄，为的是把江柏和石望舒都攥在手里；她拿录像要挟江柏，逼他写信，称呼写“妈”。"
    ]
  }
};
function _canonReplayOn(){
  try{
    var c = JSON.parse(localStorage.getItem("nd_rp_cfg_v1") || "{}");
    return !!(c && c.canonReplay);
  }catch(e){ return false; }
}
/* ── 防剧透（《网调》专属）────────────────────────────────────────────
 * 原作第1章对读者直接揭示「沈清鸢=冰蝶」；但本作卖点是网上秘密聊。
 * 第1~4章（stage 0~4）不让 prompt 里出现确认身份的事实：世界书/角色卡
 * 里的确认句全局遮罩，早期章节梗概与节点改写；第5章《搜查》起才让沈渊
 * 确认；开场白预生成文本本身不含身份，保持。 */
/* ── 防剧透（P1 通用知识层）──────────────────────────────────────────
 * 不再按包 id / 章节写死。包内 knowledge（或内置注册表）描述 secrets：
 * revealAt / clue / pair / rewrites / knowers；摘要、开场与世界书遮罩都走
 * RP_KNOWLEDGE.maskText，prompt 侧由 RP_KNOWLEDGE.promptForTrav 注入边界。 */
function _maskText(pkgId, t, stage){
  try{ if(typeof RP_KNOWLEDGE !== "undefined" && RP_KNOWLEDGE) return RP_KNOWLEDGE.maskText(pkgId, t, stage); }catch(e){ _warn(e); }
  return String(t == null ? "" : t);
}
function _maskDeep(pkgId, o, stage){
  try{ if(typeof RP_KNOWLEDGE !== "undefined" && RP_KNOWLEDGE) return RP_KNOWLEDGE.maskObject(pkgId, o, stage); }catch(e){ _warn(e); }
  return o;
}
function _director(pkg){
  if(!pkg || !pkg.id) return null;
  var pkgId = pkg.id;
  var _canonOn = _canonReplayOn();
  var _cacheKey = pkgId + (_canonOn ? ":canon" : "");
  if(_dirCache[_cacheKey]) return _dirCache[_cacheKey];
  var plot = null, wbRaw = null, openings = null;
  try{ plot = DISTILL_PACKAGE.getData(pkgId, "plot") || null; }catch(e){}
  try{ wbRaw = DISTILL_PACKAGE.getData(pkgId, "worldbook") || null; }catch(e){}
  try{ openings = DISTILL_PACKAGE.getData(pkgId, "openings") || null; }catch(e){}
  var chars = [];
  try{ chars = DISTILL_PACKAGE.listCharacterCards(pkgId) || []; }catch(e){}
  var names = [];
  (pkg.characters || []).forEach(function(c){
    var n = (typeof c === "string") ? c : (c && c.name);
    if(n && names.indexOf(n) < 0) names.push(n);
  });
  chars.forEach(function(c){ if(c && c.name && names.indexOf(c.name) < 0) names.push(c.name); });
  if(!names.length) return null;
  var rawSecs = (plot && Array.isArray(plot.sections) && plot.sections.length) ? plot.sections : [];
  /* 空壳节/「序·本卷开篇留白」不进幕。 */
  var secs = rawSecs.filter(function(s){
    var sm = String((s && (s.summary || s.description)) || "").trim();
    return sm && !/开篇留白|无具体情节|无具体事件/.test(sm);
  });
  if(!secs.length) secs = rawSecs.length ? rawSecs : [{ title: "序幕", summary: "" }];
  /* 给每幕补稳定的 chunk_range，供 RP_STAGE.autoStageId / plotlineChapterIdx 自动切段。 */
  secs.forEach(function(s, i){
    if(s && typeof s === "object" && !(Array.isArray(s.chunk_range) && s.chunk_range.length) && !(Array.isArray(s.chunkRange) && s.chunkRange.length)){
      s.chunk_range = ["ch" + (i + 1)];
    }
  });
  var dchars = names.map(function(n){ return { id: "actor-" + n, name: n, aliases: [] }; });
  var stages = [], nodes = [];
  var preOps = [];
  try{ preOps = (window.__FS_BUILTIN_DISTILL_OPENINGS__ && window.__FS_BUILTIN_DISTILL_OPENINGS__[pkgId]) || []; }catch(e){}
  secs.forEach(function(s, i){
    var title = String((s && s.title) || ("第 " + (i + 1) + " 幕")).slice(0, 60);
    /* plot_summary 只用于剧情节点/幕说明；summary 保留给旧客户端的摘要开场兜底（可为现场开场），
     * 避免把长剧情摘要拼进旧版 260 字截断开场里出现半截【背景】。 */
    var summaryRaw = String((s && (s.plot_summary || s.plotSummary || s.summary || s.description)) || "").slice(0, 1200);
    var summary = _maskText(pkgId, summaryRaw, i);
    /* 一章拆成多个后台节拍，避免一轮完成整章直接跳下一章。 */
    /* 节点节拍：按句号/问叹号/分号切分（分号常承载『上午…；下午…』的连续节拍，
     * 只按句号会把第3~6章压成 3 个大节点），再限制 3~10 拍。 */
    var parts = (summary.match(/[^。！？!?；;]+[。！？!?；;]*/g) || []).map(function(x){ return String(x || "").trim(); }).filter(Boolean);
    if(parts.length < 3) parts = parts.concat(["场景继续推进，细节逐渐展开。", "新的选择与变数出现。"]);
    parts = parts.slice(0, 10);
    var _canonBeats = (_canonOn && CANON_REPLAY_BEATS[pkgId] && CANON_REPLAY_BEATS[pkgId][String(i)]) || null;
    if(_canonBeats) parts = _canonBeats.slice();
    var nodeIds = [];
    parts.forEach(function(p, j){
      var nid = "event-" + i + "-" + j;
      nodeIds.push(nid);
      var actorIds = dchars.filter(function(c){ return p.indexOf(c.name) >= 0; }).map(function(c){ return c.id; });
      if(!actorIds.length && j === 0) actorIds = (summary ? dchars.filter(function(c){ return summary.indexOf(c.name) >= 0; }).map(function(c){ return c.id; }) : []);
      nodes.push({ id: nid, stageId: "stage-" + i, title: p.slice(0, 60), intent: p.slice(0, 200),
        actorIds: actorIds, execution: _canonBeats ? "foreground" : "background", conditions: [],
        dependsOn: j ? [nodeIds[j - 1]] : [], constraints: [], sourceRefs: ["ch" + (i + 1)], fateCheck: false });
    });
    var openText = "「" + title + "」\n" + (summary ? (summary.slice(0, 260) + (summary.length > 260 ? "…" : "")) : "故事从这里展开。");
    var srcOpen = String((s && (s.opening || s.source_opening || s.sourceOpening)) || "").trim();
    var pre = preOps && preOps[i];
    var preTxt = (pre && String(pre).trim()) ? _maskText(pkgId, String(pre).trim(), i) : "";
    var openTxt = srcOpen ? _maskText(pkgId, srcOpen, i) : _maskText(pkgId, openText, i);
    var openObj = preTxt
      ? { text: preTxt, date: "", loc: "", progress: title, prewritten: true }
      : (srcOpen
        ? { text: openTxt, date: "", loc: "", progress: title, prewritten: true, sourceOpening: true }
        : { text: openTxt, date: "", loc: "", progress: title, fromSummary: true });
    stages.push({ id: "stage-" + i, title: title, description: summary, nodeIds: nodeIds, opening: openObj });
  });
  var disp = String(pkg.displayName || pkg.novel || "未命名剧本").slice(0, 80);
  var d = { id: "dd-" + pkgId, title: disp, characters: dchars, names: names, stages: stages, nodes: nodes,
    sections: secs, coverage: {}, schemaVersion: 1, anchors: [] };
  _dirCache[_cacheKey] = d;
  return d;
}
function director(runId){
  try{
    var id = String(runId || "");
    if(id.indexOf("distill_") !== 0 || typeof DISTILL_PACKAGE === "undefined") return null;
    var pkg = DISTILL_PACKAGE.getPackage(id.slice(8));
    return pkg ? _director(pkg) : null;
  }catch(e){ _warn(e); return null; }
}

function _buildBook(pkg){
  var D = (typeof window !== "undefined" && window.__DATA__) ? window.__DATA__ : null;
  if(!D || typeof DISTILL_PACKAGE === "undefined") return null;
  var pkgId = pkg.id, runId = "distill_" + pkgId;
  var d = _director(pkg);
  if(!d) return null;
  var names = d.names;
  var openings = null, wbRaw = null;
  try{ openings = DISTILL_PACKAGE.getData(pkgId, "openings") || null; }catch(e){}
  try{ wbRaw = DISTILL_PACKAGE.getData(pkgId, "worldbook") || null; }catch(e){}
  var chars = [];
  try{ chars = DISTILL_PACKAGE.listCharacterCards(pkgId) || []; }catch(e){}
  var cards = names.map(function(name){
    var card = null;
    try{ card = DISTILL_PACKAGE.getCharacterCard(pkgId, name) || null; }catch(e){}
    var dd = (card && card._distill) || {};
    var op = (openings && openings[name]) || [];
    /* 蒸馏卡的 _distill 含 early/mid/late 三层；转成 RP_STAGE 可消费的 stages，
     * 并从 base fields 移除三层，避免 renderFields 把早/中/后三套状态并排注入。 */
    var baseFields = {};
    Object.keys(dd || {}).forEach(function(k){
      if(k !== "early" && k !== "mid" && k !== "late" && !/__(?:early|mid|late)$/.test(k)) baseFields[k] = dd[k];
    });
    var stageList = [];
    var secN = Math.max(1, (d && d.sections && d.sections.length) || 1);
    ["early", "mid", "late"].forEach(function(st, si){
      if(!dd[st] || typeof dd[st] !== "object") return;
      var from = si === 0 ? 0 : (si === 1 ? Math.ceil(secN / 3) : Math.ceil(secN * 2 / 3));
      var to = si === 0 ? Math.ceil(secN / 3) : (si === 1 ? Math.ceil(secN * 2 / 3) : secN);
      var chunkIds = [];
      for(var ci = from; ci < to; ci++) chunkIds.push("ch" + (ci + 1));
      stageList.push({ stage_id: st, age_range: "", overrides: dd[st], chunk_ids: chunkIds });
    });
    return {
      name: name, fields: baseFields, stages: stageList,
      description: (card && card.description) || "",
      personality: (card && card.personality) || "",
      greeting: _maskText(pkgId, (op[0] && op[0].text) || (card && card.first_mes) || "", 0),
      altGreetings: op.slice(1).map(function(o){ return o && o.text; }).filter(Boolean)
    };
  });
  var items = Array.isArray(wbRaw) ? wbRaw : ((wbRaw && Array.isArray(wbRaw.items)) ? wbRaw.items : []);
  var lore = [];
  items.forEach(function(it, i){
    if(!it || typeof it !== "object") return;
    var title = String(it.name || it.title || ("世界条目 " + (i + 1))).slice(0, 80);
    var content = [it.desc || it.content || "", it.rules ? ("规则：" + it.rules) : ""]
      .filter(Boolean).join("\n").trim();
    if(!content) return;
    lore.push({ title: title, content: content, constant: false, enabled: true, order: i, key: it.aliases || [], first_chunk: it.first_chunk || it.source || "" });
  });
  var rulesIn = (wbRaw && !Array.isArray(wbRaw) && Array.isArray(wbRaw.rules)) ? wbRaw.rules : [];
  rulesIn.forEach(function(r, i){
    if(!r || typeof r !== "object") return;
    var nm = String(r.name || r.title || "");
    if(nm.indexOf("成年向节奏") < 0 && nm.indexOf("拉扯与亲密") < 0) return;
    var txt = String(r.rule || r.content || "").trim();
    if(!txt) return;
    var lim = String(r.limit || "").trim();
    lore.push({ title: nm, content: txt + (lim ? "\n边界：" + lim : ""), constant: true, enabled: true, order: -1000 + i, key: [] });
  });
  var disp = d.title;
  var bg = "《" + disp + "》的世界。严格依据世界书与本节剧情推进，不编造违背设定的内容。";
  if(lore.length) bg += "\n" + lore.slice(0, 3).map(function(e){ return e.title + "：" + e.content.slice(0, 120); }).join("\n");
  var run = {
    run_id: runId, novel: disp, characters: names,
    n_chunks: 0, n_profiles: chars.length, has_plot: true, has_worldcard: false,
    mode: pkg.mode || "", pov: pkg.pov || "", protagonist: pkg.protagonist || "",
    recommendedIdentityMode: pkg.recommendedIdentityMode || "",
    bg: bg,
    sections: d.sections.map(function(s, i){ return { title: _maskText(pkgId, (s && s.title) || "", i), summary: _maskText(pkgId, (s && s.summary) || "", i), chunk_range: (s && s.chunk_range) || ["ch" + (i + 1)], source_chapters: (s && s.source_chapters) || "", stateEffects: (s && Array.isArray(s.stateEffects)) ? s.stateEffects : [] }; }),
    worldbook: lore
  };
  D.runs = D.runs || {};
  D.rp_cards = D.rp_cards || {};
  D.runs[runId] = run;
  D.rp_cards[runId] = cards;
  var entry = { run_id: runId, novel: disp, characters: names, n_chunks: 0,
    n_profiles: chars.length, has_plot: true, has_worldcard: false, scope: "剧本包", n_stages: d.stages.length };
  D.index = Array.isArray(D.index) ? D.index : [];
  var found = false;
  for(var k = 0; k < D.index.length; k++){
    if(D.index[k] && D.index[k].run_id === runId){ D.index[k] = entry; found = true; break; }
  }
  if(!found) D.index.unshift(entry);
  return { runId: runId, stages: d.stages.length };
}

/* 为所有已安装的剧本包装配书 run。幂等；每次调用刷新数据（用户可能刚编辑过剧本包）。 */
function ensureBooks(){
  try{
    if(typeof DISTILL_PACKAGE === "undefined") return 0;
    if(typeof window !== "undefined" && Array.isArray(window.__FS_BUILTIN_DISTILL_PKGS__)) seed();
    var pkgs = DISTILL_PACKAGE.listPackages() || [];
    var n = 0;
    for(var i = 0; i < pkgs.length; i++){
      var p = pkgs[i];
      if(!p || !p.id) continue;
      var pkg = null;
      try{ pkg = DISTILL_PACKAGE.getPackage(p.id); }catch(e){}
      if(!pkg) continue;
      /* 老包补写知识元数据（已有则不动） */
      try{
        if(!pkg.knowledge && window.__FS_PKG_KNOWLEDGE__ && window.__FS_PKG_KNOWLEDGE__[p.id]){
          pkg.knowledge = window.__FS_PKG_KNOWLEDGE__[p.id];
          DISTILL_PACKAGE.updatePackage(pkg);
        }
      }catch(e){ _warn(e); }
      try{ delete _dirCache[p.id]; if(_buildBook(pkg)) n++; }catch(e){ _warn(e); }
    }
    return n;
  }catch(e){ _warn(e); return 0; }
}

if(typeof window !== "undefined") window.RP_DISTILL_BUILTIN = { seed: seed, ensureBooks: ensureBooks, director: director };
})();
