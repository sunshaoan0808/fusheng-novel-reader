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
/* ── 防剧透（《网调》专属）────────────────────────────────────────────
 * 原作第1章对读者直接揭示「沈清鸢=冰蝶」；但本作卖点是网上秘密聊。
 * 第1~4章（stage 0~4）不让 prompt 里出现确认身份的事实：世界书/角色卡
 * 里的确认句全局遮罩，早期章节梗概与节点改写；第5章《搜查》起才让沈渊
 * 确认；开场白预生成文本本身不含身份，保持。 */
var _SPOILER_PKG = "pkg_mxvli5hy_nbdh";
var _SPOILER_REVEAL_STAGE = 5;
function _isSpoilerPkg(id){ return String(id || "") === _SPOILER_PKG; }
function _maskIdentity(t){
  var s = String(t == null ? "" : t);
  if(!s || s.indexOf("冰蝶") < 0 && s.indexOf("沈清鸢") < 0) return s;
  var reps = [
    [/沈清鸢[（(][^）)]*冰蝶[^）)]*[）)]/g, "沈清鸢"],
    [/冰蝶[（(][^）)]*沈清鸢[^）)]*[）)]/g, "冰蝶"],
    [/沈渊确认沈清鸢[就是是=＝]*冰蝶/g, "沈渊怀疑沈清鸢与冰蝶有关联"],
    [/确认沈清鸢[就是是=＝]*冰蝶/g, "怀疑沈清鸢与冰蝶有关联"],
    [/沈清鸢[就是是=＝]*冰蝶/g, "沈清鸢与冰蝶的关联尚未确认"],
    [/冰蝶[就是是=＝]*沈清鸢/g, "冰蝶与沈清鸢的关联尚未确认"],
    [/沈清鸢在网络聊天中的身份是冰蝶/g, "冰蝶是一个网络身份"],
    [/冰蝶是沈清鸢在加密聊天软件中的身份/g, "冰蝶是加密聊天软件里的网络身份"],
    [/沈清鸢每晚以冰蝶的身份/g, "沈清鸢每晚以另一个网络身份"],
    [/沈清鸢以冰蝶身份/g, "沈清鸢以网络身份"],
    [/沈清鸢[：:]母亲[\/／]冰蝶双重身份/g, "沈清鸢：母亲"],
    [/沈清鸢[：:]母亲[\/／]冰蝶/g, "沈清鸢：母亲"],
    [/网上调教冰蝶时不知是沈清鸢，后确认/g, "网上调教冰蝶时并未把她和现实中的谁联系起来，后逐渐起疑"],
    [/沈清鸢从冰蝶的账号/g, "她从网络账号"],
    [/沈清鸢用冰蝶的账号/g, "她用网络账号"],
    [/沈清鸢手机里用来以“冰蝶”身份/g, "手机里用来以“冰蝶”身份"],
    [/沈清鸢跪床视频/g, "冰蝶发来的视频"],
    [/画面里沈清鸢/g, "画面里一名女子"],
    [/沈清鸢\s*[\/／]\s*冰蝶/g, "沈清鸢"],
    [/冰蝶\s*[\/／]\s*沈清鸢/g, "冰蝶"]
  ];
  for(var i=0;i<reps.length;i++) s = s.replace(reps[i][0], reps[i][1]);
  return s;
}
function _maskEarlyStage(t, i){
  var s = String(t == null ? "" : t);
  if(i >= _SPOILER_REVEAL_STAGE) return s;
  s = _maskIdentity(s);
  if(i === 0){
    /* 第1章：把原著对读者的两段身份揭示改成沈渊视角，去掉“她也是冰蝶”的明示 */
    s = s.replace(/，确认自己网名“冰蝶”/g, "");
    s = s.replace(/，网络里只是冰蝶/g, "");
    s = s.replace(/文本揭示她的身份：/g, "她的现实身份：");
    s = s.replace(/白天沈清鸢赴华耀集团总部处理会议与文件；下午六点，她在加密软件中收到“暗夜君王”的消息，回复“是”。/g,
      "白天沈清鸢赴华耀集团总部处理会议与文件；下午六点，一个加密软件账号收到“暗夜君王”的消息，回复“是”。");
    s = s.replace(/同一时刻，沈清鸢瘫坐地板，手机亮着聊天界面，自述白天是冰山美人、夜晚却需要这个出口。/g,
      "沈渊关掉聊天窗口，房间重新安静下来，只剩屏幕的余光。");
    s = s.replace(/她进浴室后思考主人执念的“女人”形象，隐约觉得熟悉却不愿细想，随后准备次日重要会议并关机睡觉。/g,
      "他进浴室冲了把脸，想起白天和母亲的争执，随后准备次日上学并关灯睡觉。");
  }
  return s;
}
function _maskDeep(o){
  if(typeof o === "string") return _maskIdentity(o);
  if(Array.isArray(o)) return o.map(_maskDeep);
  if(o && typeof o === "object"){
    var r = {};
    for(var k in o) if(Object.prototype.hasOwnProperty.call(o,k)) r[k] = _maskDeep(o[k]);
    return r;
  }
  return o;
}
function _director(pkg){
  if(!pkg || !pkg.id) return null;
  var pkgId = pkg.id;
  if(_dirCache[pkgId]) return _dirCache[pkgId];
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
  var dchars = names.map(function(n){ return { id: "actor-" + n, name: n, aliases: [] }; });
  var stages = [], nodes = [];
  var preOps = [];
  try{ preOps = (window.__FS_BUILTIN_DISTILL_OPENINGS__ && window.__FS_BUILTIN_DISTILL_OPENINGS__[pkgId]) || []; }catch(e){}
  secs.forEach(function(s, i){
    var title = String((s && s.title) || ("第 " + (i + 1) + " 幕")).slice(0, 60);
    var summaryRaw = String((s && (s.summary || s.description)) || "").slice(0, 1200);
    var summary = _isSpoilerPkg(pkgId) ? _maskEarlyStage(summaryRaw, i) : summaryRaw;
    /* 一章拆成多个后台节拍，避免一轮完成整章直接跳下一章。 */
    var parts = (summary.match(/[^。！？!?]+[。！？!?]*/g) || []).map(function(x){ return String(x || "").trim(); }).filter(Boolean);
    if(parts.length < 3) parts = parts.concat(["场景继续推进，细节逐渐展开。", "新的选择与变数出现。"]);
    parts = parts.slice(0, 10);
    var nodeIds = [];
    parts.forEach(function(p, j){
      var nid = "event-" + i + "-" + j;
      nodeIds.push(nid);
      var actorIds = dchars.filter(function(c){ return p.indexOf(c.name) >= 0; }).map(function(c){ return c.id; });
      if(!actorIds.length && j === 0) actorIds = (summary ? dchars.filter(function(c){ return summary.indexOf(c.name) >= 0; }).map(function(c){ return c.id; }) : []);
      nodes.push({ id: nid, stageId: "stage-" + i, title: p.slice(0, 60), intent: p.slice(0, 200),
        actorIds: actorIds, execution: "background", conditions: [],
        dependsOn: j ? [nodeIds[j - 1]] : [], constraints: [], sourceRefs: ["ch" + (i + 1)], fateCheck: false });
    });
    var openText = "「" + title + "」\n" + (summary ? (summary.slice(0, 260) + (summary.length > 260 ? "…" : "")) : "故事从这里展开。");
    var pre = preOps && preOps[i];
    var openObj = (pre && String(pre).trim())
      ? { text: String(pre).trim(), date: "", loc: "", progress: title, prewritten: true }
      : { text: openText, date: "", loc: "", progress: title, fromSummary: true };
    stages.push({ id: "stage-" + i, title: title, description: summary, nodeIds: nodeIds, opening: openObj });
  });
  var disp = String(pkg.displayName || pkg.novel || "未命名剧本").slice(0, 80);
  var d = { id: "dd-" + pkgId, title: disp, characters: dchars, names: names, stages: stages, nodes: nodes,
    sections: secs, coverage: {}, schemaVersion: 1, anchors: [] };
  _dirCache[pkgId] = d;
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
    if(_isSpoilerPkg(pkgId)){
      dd = _maskDeep(dd);
      op = _maskDeep(op);
    }
    return {
      name: name, fields: dd,
      description: _isSpoilerPkg(pkgId) ? _maskIdentity((card && card.description) || "") : ((card && card.description) || ""),
      personality: _isSpoilerPkg(pkgId) ? _maskIdentity((card && card.personality) || "") : ((card && card.personality) || ""),
      greeting: (op[0] && op[0].text) || (card && card.first_mes) || "",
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
    if(_isSpoilerPkg(pkgId)){ title = _maskIdentity(title); content = _maskIdentity(content); }
    if(!content) return;
    lore.push({ title: title, content: content, constant: false, enabled: true, order: i, key: it.aliases || [] });
  });
  var disp = d.title;
  var bg = "《" + disp + "》的世界。严格依据世界书与本节剧情推进，不编造违背设定的内容。";
  if(lore.length) bg += "\n" + lore.slice(0, 3).map(function(e){ return e.title + "：" + e.content.slice(0, 120); }).join("\n");
  var run = {
    run_id: runId, novel: disp, characters: names,
    n_chunks: 0, n_profiles: chars.length, has_plot: true, has_worldcard: false,
    bg: bg,
    sections: d.sections.map(function(s, i){ return { title: s && s.title || "", summary: _isSpoilerPkg(pkgId) ? _maskEarlyStage((s && s.summary) || "", i) : ((s && s.summary) || "") }; }),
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
      try{ delete _dirCache[p.id]; if(_buildBook(pkg)) n++; }catch(e){ _warn(e); }
    }
    return n;
  }catch(e){ _warn(e); return 0; }
}

if(typeof window !== "undefined") window.RP_DISTILL_BUILTIN = { seed: seed, ensureBooks: ensureBooks, director: director };
})();
