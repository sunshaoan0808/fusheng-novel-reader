/* 浮生 · app 分段 24：v11 世界层首页 + 首启仪式（2026-12-11 新增，非迁移）
 *
 * 产品口径（Socratopia 实探后的结构借鉴，皮仍是浮生深色水墨）：
 *   先住进来，再用功能。新用户先走四步仪式（理念 → 选书 → 选角 → 立世界），
 *   老用户不弹；首页按时间/空间分三段：现在（未完待续）/ 世界（角色与房间）/ 书架（资源）。
 *   现有书架/剧本/群聊/同修/设置等入口全部保留，书架段直接复用 app_shelf 的渲染。
 *
 * 数据（全部本机 localStorage）：
 *   nd_world_v1        当前世界 {runId,name,char,at}
 *   nd_home_v11        首页形态：默认新首页；"0" = 回旧书架首页
 *   nd_onboarded_v2    首启仪式结果："1" 完成 / "skip" 跳过
 *   老键 nd_onboarded  视为已完成引导，不重弹（同样不弹 v2 仪式）
 */
"use strict";

var WORLD_KEY_V11 = "nd_world_v1";
var WORLD_HOME_KEY = "nd_home_v11";
var WORLD_OB_KEY = "nd_onboarded_v2";
var __worldTab = "now";
var __worldOb = null;
var __worldWarmed = {};

var __worldEsc = (typeof esc === "function") ? esc : function(s){
  return String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;")
    .replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
};
function worldIcon(n, s){ try{ return (typeof icon === "function") ? icon(n, s) : ""; }catch(e){ return ""; } }

/* ---------- 存储 ---------- */
function worldRead(k, d){
  try{ var v = localStorage.getItem(k); return v == null ? d : v; }catch(e){ return d; }
}
function worldWrite(k, v){
  /* P1 修复：返回写入是否成功。吞写失败的调用点里，世界记录落盘是最不能静默丢的一条。 */
  try{ localStorage.setItem(k, v); return true; }catch(e){ console.warn("[fusheng]", e && e.message || e); return false; }
}
function worldJSON(k){
  try{ return JSON.parse(localStorage.getItem(k) || "null"); }catch(e){ return null; }
}

/* ---------- 当前世界 ---------- */
function worldIndexEntry(runId){
  var list = (typeof INDEX !== "undefined" && INDEX) || [];
  for(var i = 0; i < list.length; i++) if(list[i] && list[i].run_id === runId) return list[i];
  return null;
}
function worldDefaultName(idx){
  return idx && idx.novel ? idx.novel + "世界" : "我的世界";
}
/* 有仪式记录用记录；老用户没有记录时按「上次开聊的书 → 第一本书」推导，不写盘。 */
function worldCurrent(){
  var rec = worldJSON(WORLD_KEY_V11);
  if(rec && rec.runId && worldIndexEntry(rec.runId)){
    return { runId: rec.runId, name: String(rec.name || "").trim() || worldDefaultName(worldIndexEntry(rec.runId)),
      char: String(rec.char || ""), at: rec.at || 0, derived: false };
  }
  var rid = "";
  try{
    var last = localStorage.getItem("nd_chat_last") || "";
    rid = last.split("|")[0] || "";
    if(rid === "imported" || !worldIndexEntry(rid)) rid = "";
  }catch(e){ /* 读不到就退回第一本书 */ }
  var idx = rid ? worldIndexEntry(rid) : ((typeof INDEX !== "undefined" && INDEX && INDEX[0]) || null);
  return { runId: idx ? idx.run_id : "", name: worldDefaultName(idx),
    char: "", at: 0, derived: true };
}
function worldName(w){
  w = w || worldCurrent();
  return String(w.name || "").trim() || "我的世界";
}
function worldBookTitle(w){
  var idx = worldIndexEntry((w || worldCurrent()).runId);
  return idx ? (idx.novel || "") : "";
}
function worldCharacters(w, limit){
  w = w || worldCurrent();
  var out = [];
  if(w.char) out.push(w.char);
  var idx = worldIndexEntry(w.runId);
  (idx && idx.characters || []).forEach(function(n){
    if(n && out.indexOf(n) < 0) out.push(n);
  });
  return limit ? out.slice(0, limit) : out;
}
/* 氛围一句话：世界卡已加载时取原著概览首句（截断），没有就给浮生自家的默认句。 */
function worldVibe(w){
  w = w || worldCurrent();
  var vibe = "";
  try{
    var wc = (typeof getWorldcard === "function") ? getWorldcard(w.runId) : null;
    if(wc){
      if(wc.tagline) vibe = String(wc.tagline);
      else{
        var entries = wc.worldBookEntries || [];
        var txt = entries.length ? String(entries[0].content || "") : "";
        txt = txt.replace(/^【[^】]*】\s*/, "").replace(/\s+/g, " ").trim();
        vibe = txt.slice(0, 52);
        if(txt.length > 52) vibe += "…";
      }
    }
  }catch(e){ console.warn("[fusheng]", e && e.message || e); }
  if(!vibe) vibe = "和书中人住进同一页，把今天的真事做成。";
  return vibe;
}

/* ---------- 首页开关 ---------- */
function worldHomeEnabled(){
  return worldRead(WORLD_HOME_KEY, "1") !== "0";
}
function worldToggleHome(){
  var on = !worldHomeEnabled();
  worldWrite(WORLD_HOME_KEY, on ? "1" : "0");
  try{ if(typeof rpToast === "function") rpToast(on ? "已切回三分区新首页" : "已切回旧书架首页"); }catch(e){ console.warn("[fusheng]", e && e.message || e); }
  if(typeof NAV !== "undefined" && NAV === "product") showHomeRoute();
  return on;
}
/* 设置页（「我的」顶部）的开关卡；app_ui.meStatsHTML 运行时拼入。 */
function worldHomeSwitchHTML(){
  var on = worldHomeEnabled();
  return `<div class="setcard wh-sethome">`
    + `<div class="row"><div style="flex:1"><h3 style="margin:0">${worldIcon("books", 15)} 首页</h3>`
    + `<div class="kv" style="margin-top:4px">${on ? "正在用三分区新首页：现在 / 世界 / 书架。关掉可回旧书架首页。" : "正在用旧书架首页。打开后默认落到三分区新首页。"}</div></div>`
    + `<button type="button" class="pswitch${on ? " on" : ""}" role="switch" aria-checked="${on ? "true" : "false"}" aria-label="使用三分区新首页" onclick="worldToggleHome()"></button></div></div>`;
}

/* ---------- 现在 / 世界 / 书架：数据 ---------- */
function worldStudyToday(){
  if(typeof ND_STUDY === "undefined" || !ND_STUDY || typeof ND_STUDY.todayStudy !== "function") return null;
  var d = null;
  try{ d = ND_STUDY.todayStudy(); }catch(e){ console.warn("[fusheng]", e && e.message || e); }
  return d || null;
}
/* 剧情下一幕：优先「有未走完存档」的那本书；没有存档时看共读课推到哪一章。
 * 纯读 localStorage，不推进、不写存档。 */
function worldPlotTodo(){
  var states = [];
  try{
    if(typeof RP_PLOTRUN !== "undefined" && RP_PLOTRUN && typeof RP_PLOTRUN.allStates === "function")
      states = RP_PLOTRUN.allStates() || [];
  }catch(e){ states = []; }
  /* P3：allStates 来自各存储键的解析结果，坏存档（非数组/含 null）不得把首页拖崩。 */
  if(!Array.isArray(states)) states = [];
  states = states.filter(function(s){ return s && typeof s === "object" && s.runId; }).slice()
    .sort(function(a, b){ return (b.updatedAt || 0) - (a.updatedAt || 0); });
  for(var i = 0; i < states.length; i++){
    var st = states[i];
    var idx = worldIndexEntry(st.runId);
    if(!idx || !idx.has_plot) continue;
    var fin = false;
    try{ fin = !!(RP_PLOTRUN.isFinished && RP_PLOTRUN.isFinished(st)); }catch(e){ fin = false; }
    var prog = { done: 0, total: 0 };
    try{ prog = RP_PLOTRUN.progress ? RP_PLOTRUN.progress(st) : prog; }catch(e){ prog = { done: 0, total: 0 }; }
    var stage = null;
    try{ stage = RP_PLOTRUN.stageOf ? RP_PLOTRUN.stageOf(st) : null; }catch(e){ stage = null; }
    var label, meta;
    if(fin){
      var stages = [];
      try{ stages = RP_PLOTRUN.allStages ? RP_PLOTRUN.allStages(st.runId) : []; }catch(e){ stages = []; }
      var next = null, nextNo = 0;
      for(var j = 0; j < stages.length; j++) if(stages[j] && stages[j].id === st.stageId){ next = stages[j + 1] || null; nextNo = j + 2; }
      if(!next) continue;              /* 全书走完：不再提示“下一幕” */
      label = "下一幕 · 第 " + nextNo + " 幕《" + (next.title || "") + "》";
      meta = "《" + (idx.novel || "") + "》这一幕已走完，接着往下看";
    }else{
      label = stage && stage.title ? "继续剧情 · 《" + stage.title + "》" : "继续剧情 · 《" + (idx.novel || "") + "》";
      meta = "已走 " + (prog.done || 0) + "/" + (prog.total || 0) + " 段，从断点接着往下走";
    }
    return { runId: st.runId, novel: idx.novel || "", stageTitle: (stage && stage.title) || "",
      label: label, meta: meta, finished: fin };
  }
  /* 没有存档：看已完成的共读课是否推到新的剧情幕（v10 口径，只提示）。 */
  try{
    if(typeof ND_STUDY !== "undefined" && ND_STUDY && typeof ND_STUDY.lessons === "function" && typeof ND_STUDY.plotHintForLesson === "function"){
      var list = ND_STUDY.lessons() || [];
      for(var k = 0; k < list.length; k++){
        if(!list[k] || !list[k].completed || !list[k].origin) continue;
        var L = ND_STUDY.lessonById ? ND_STUDY.lessonById(list[k].id) : null;
        var hint = L ? ND_STUDY.plotHintForLesson(L) : null;
        if(hint){
          return { runId: hint.runId, novel: (worldIndexEntry(hint.runId) || {}).novel || "",
            stageTitle: hint.stageTitle || "", label: hint.text, meta: "共读已到第 " + (hint.chapterNo || 0) + " 章 · 只作提示，不会自动推进", finished: false };
        }
      }
    }
  }catch(e){ console.warn("[fusheng]", e && e.message || e); }
  return null;
}
function worldNowData(){
  var d = worldStudyToday();
  var out = { due: 0, unfinished: null, habit: null, plot: null, any: false, courses: 0 };
  if(d){
    out.due = Math.max(0, parseInt(d.due, 10) || 0);
    out.unfinished = d.unfinished || null;
    out.habit = d.habit || null;
    out.courses = parseInt(d.courses, 10) || 0;
  }
  out.plot = worldPlotTodo();
  out.any = !!(out.due || out.unfinished || out.habit || out.plot);
  return out;
}

/* ---------- 现在 ---------- */
function worldNowHTML(){
  var d = worldNowData();
  if(!d.any){
    var w0 = worldCurrent();
    var chatLead = (w0.runId && w0.char)
      ? `<button type="button" class="btn" onclick="chatWith('${jq(w0.runId)}','${jq(w0.char)}')">${worldIcon("chat")} 和 ${__worldEsc(w0.char)} 说句话</button>`
      : "";
    return `<div class="wh-now empty-state">`
      + `<div class="wh-empty-wide"><div class="wh-ew-ic" aria-hidden="true">${worldIcon("book-open", 18)}</div>`
      + `<div class="wh-ew-t">手头没有未完的事</div>`
      + `<div class="wh-ew-d">这不是死胡同：和住进来的书中人说句话，或者开一课、翻原著共读、进书里看看剧情走到哪。数据都只在本机，随时可以回来。</div>`
      + `<div class="wh-ew-acts">`
      + chatLead
      + `<button type="button" class="btn${chatLead ? " ghost" : ""}" onclick="worldOpenNewCourse()">${worldIcon("lightbulb")} 开新课</button>`
      + `<button type="button" class="btn ghost" onclick="worldOpenCoread()">${worldIcon("books")} 共读</button>`
      + `<button type="button" class="btn ghost" onclick="worldOpenPlot()">${worldIcon("clapperboard")} 去剧情</button>`
      + `</div></div></div>`;
  }
  var rows = "";
  if(d.due > 0){
    rows += `<button type="button" class="wh-todo" onclick="openStudy('review')">`
      + `<span class="wh-todo-ic" aria-hidden="true">${worldIcon("clock", 20)}</span>`
      + `<span class="wh-todo-txt"><span class="wh-todo-t">到期复习 ${d.due} 张</span>`
      + `<span class="wh-todo-d">闪卡只问上次没记牢的那几步</span></span>`
      + `<span class="wh-todo-go" aria-hidden="true">进闪卡 ›</span></button>`;
  }
  if(d.unfinished){
    var u = d.unfinished;
    rows += `<button type="button" class="wh-todo" onclick="studyOpenLesson('${jq(u.id)}')">`
      + `<span class="wh-todo-ic" aria-hidden="true">${worldIcon("lightbulb", 20)}</span>`
      + `<span class="wh-todo-txt"><span class="wh-todo-t">继续：${__worldEsc(u.title || "未完课程")} 第 ${u.done || 0}/${u.total || 0} 步</span>`
      + `<span class="wh-todo-d">同修停在半页，接着把这一课推完</span></span>`
      + `<span class="wh-todo-go" aria-hidden="true">›</span></button>`;
  }
  if(d.plot){
    rows += `<button type="button" class="wh-todo" onclick="plotlinePickStage('${jq(d.plot.runId)}')">`
      + `<span class="wh-todo-ic" aria-hidden="true">${worldIcon("clapperboard", 20)}</span>`
      + `<span class="wh-todo-txt"><span class="wh-todo-t">${__worldEsc(d.plot.label)}</span>`
      + `<span class="wh-todo-d">${__worldEsc(d.plot.meta)}</span></span>`
      + `<span class="wh-todo-go" aria-hidden="true">去剧情 ›</span></button>`;
  }
  if(d.habit){
    var h = d.habit;
    rows += `<button type="button" class="wh-todo" onclick="studyOpenLesson('${jq(h.id)}')">`
      + `<span class="wh-todo-ic" aria-hidden="true">${worldIcon("check", 20)}</span>`
      + `<span class="wh-todo-txt"><span class="wh-todo-t">习惯：${__worldEsc(h.title || "今日打卡")} · 连续 ${h.streak || 0} 天</span>`
      + `<span class="wh-todo-d">今天还没打卡，断签不惩罚</span></span>`
      + `<span class="wh-todo-go" aria-hidden="true">去打卡 ›</span></button>`;
  }
  return `<div class="wh-now"><div class="wh-now-h"><h2 class="wh-now-t">现在 · 未完待续</h2>`
    + `<span class="wh-now-s">${d.courses ? d.courses + " 门课在手" : "一眼知道下一步"}</span></div>`
    + `<div class="wh-todos">${rows}</div>`
    + `<div class="wh-now-foot"><button type="button" class="wh-link" onclick="openStudy('today')">今日同修 ›</button>`
    + `<button type="button" class="wh-link" onclick="worldHomeTab('world')">进世界 ›</button></div></div>`;
}

/* ---------- 世界 ---------- */
function worldAvatarGroupHTML(w){
  var chars = worldCharacters(w, 7);
  if(!chars.length){
    return `<div class="wh-avas-empty"><div class="wh-ae-t">这个书包还没有角色</div>`
      + `<div class="wh-ae-d">可以换一本书，或先写一张自己的角色卡——世界先立住，再往里添人。</div>`
      + `<div class="wh-ew-acts"><button type="button" class="btn" onclick="setNav('writer')">去写卡</button>`
      + `<button type="button" class="btn ghost" onclick="worldHomeTab('shelf')">换一本书 / 导入作品</button></div></div>`;
  }
  return `<div class="wh-avas" aria-label="这个世界里的角色">` + chars.map(function(n){
    var av = "";
    try{ av = (typeof chatAvatarHTML === "function") ? chatAvatarHTML(w.runId, n, "lg") : __worldEsc(String(n)[0]); }
    catch(e){ av = __worldEsc(String(n)[0]); }
    return `<button type="button" class="wh-ava" onclick="chatWith('${jq(w.runId)}','${jq(n)}')" aria-label="和 ${__worldEsc(n)} 开始对话">`
      + av + `<span class="wh-ava-n">${__worldEsc(n)}</span></button>`;
  }).join("") + `</div>`;
}
function worldWorldHTML(){
  var w = worldCurrent();
  var idx = worldIndexEntry(w.runId);
  var chars = worldCharacters(w);
  var title = idx ? ("《" + (idx.novel || "") + "》") : "";
  var world = `<div class="wh-worldcard">`
    + `<div class="wh-wc-k">当前世界</div>`
    + `<div class="wh-wc-name">${__worldEsc(worldName(w))}</div>`
    + `<div class="wh-wc-book">${title ? __worldEsc(title) : "还没有书包"}${chars.length ? " · " + chars.length + " 位书中人" : ""}</div>`
    + `<div class="wh-vibe">${__worldEsc(worldVibe(w))}</div>`
    + worldAvatarGroupHTML(w)
    + `</div>`;
  var rooms = [
    { k: "剧情", d: "沿原著走下一幕", ic: "clapperboard" },
    { k: "同修", d: "把今天这一课推完", ic: "lightbulb" },
    { k: "群聊", d: "角色们在一个群里", ic: "users" },
    { k: "日记", d: "这一路的大事记", ic: "bookmark" }
  ];
  return world + `<h2 class="sec">房间</h2><div class="wh-rooms">` + rooms.map(function(r, i){
    return `<button type="button" class="wh-room" onclick="worldRoomGo('${jq(w.runId)}',${i})">`
      + `<span class="wh-room-ic" aria-hidden="true">${worldIcon(r.ic, 22)}</span>`
      + `<span class="wh-room-k">${r.k}</span><span class="wh-room-d">${r.d}</span></button>`;
  }).join("") + `</div>`
    + `<h2 class="sec">设定</h2><div class="wh-rooms wh-settings">`
    + `<button type="button" class="wh-room" onclick="worldDocsOpen()">`
    + `<span class="wh-room-ic" aria-hidden="true">${worldIcon("edit", 22)}</span>`
    + `<span class="wh-room-k">文档</span><span class="wh-room-d">世界叙事 / 角色补充 / 关系，先预览再保存</span></button>`
    + `<button type="button" class="wh-room" onclick="worldNuwaOpen()">`
    + `<span class="wh-room-ic" aria-hidden="true">${worldIcon("sparkles", 22)}</span>`
    + `<span class="wh-room-k">自定义</span><span class="wh-room-d">和女娲说想法，逐文件看方案再确认</span></button>`
    + `</div>`
    + `<div class="wh-world-foot"><button type="button" class="wh-link" onclick="worldHomeTab('now')">回现在 ›</button>`
    + `<button type="button" class="wh-link" onclick="worldHomeTab('shelf')">逛书架 ›</button></div>`;
}

/* ---------- 书架 ---------- */
/* 空书架不死胡同：宽卡主入口 + 导入并排。 */
function worldEmptyShelfHTML(){
  return `<div class="wh-empty-wide wh-shelf-empty"><div class="wh-ew-k">书架</div>`
    + `<div class="wh-ew-t">书架还空着</div>`
    + `<div class="wh-ew-d">导入一部小说就能读、能共读；或者先写一张角色卡、建一门同修课。三条路都通，不用等书城。</div>`
    + `<div class="wh-ew-acts">`
    + `<button type="button" class="btn" onclick="document.getElementById('wh_up_file').click()">${worldIcon("upload")} 导入作品（.txt）</button>`
    + `<button type="button" class="btn ghost" onclick="setNav('writer')">写一张角色卡</button>`
    + `<button type="button" class="btn ghost" onclick="worldOpenNewCourse()">开一门课</button>`
    + `</div>`
    + `<input type="file" id="wh_up_file" accept=".txt" style="display:none" onchange="upShelfFile(this)">`
    + `<div class="hint">书架导入支持 TXT；EPUB 教材到「同修 · 导入教材」；PDF 暂不支持。导入后原文只存在本机。</div></div>`;
}
function worldShelfHTML(){
  if(typeof INDEX !== "undefined" && INDEX && INDEX.length){
    if(typeof shelfBodyHTML === "function") return shelfBodyHTML();
    return worldEmptyShelfHTML();
  }
  return worldEmptyShelfHTML();
}

/* ---------- 首页外壳 ---------- */
function worldHomeHTML(){
  var seg = [
    { k: "now", t: "现在" },
    { k: "world", t: "世界" },
    { k: "shelf", t: "书架" }
  ];
  var body = __worldTab === "world" ? worldWorldHTML() : (__worldTab === "shelf" ? worldShelfHTML() : worldNowHTML());
  return `<div class="wh" id="whroot">`
    + `<div class="wh-seg" role="tablist" aria-label="首页分区">`
    + seg.map(function(s){
      var on = __worldTab === s.k;
      return `<button type="button" role="tab" class="wh-seg-b${on ? " on" : ""}" aria-selected="${on ? "true" : "false"}" onclick="worldHomeTab('${jq(s.k)}')">${s.t}</button>`;
    }).join("")
    + `</div><div class="wh-panel" role="tabpanel">${body}</div></div>`;
}
function showWorldHome(){
  if(typeof NAV !== "undefined") NAV = "product";
  if(typeof __backAction !== "undefined") __backAction = null;
  try{ if(typeof msgSheet === "function") msgSheet(false); }catch(e){ console.warn("[fusheng]", e && e.message || e); }
  try{ document.body.classList.remove("chatmode", "immersive"); }catch(e){ console.warn("[fusheng]", e && e.message || e); }
  try{ if(typeof tabs !== "undefined" && tabs) tabs.classList.add("hidden"); }catch(e){ console.warn("[fusheng]", e && e.message || e); }
  try{
    if(typeof mainnav !== "undefined" && mainnav && mainnav.querySelectorAll)
      mainnav.querySelectorAll("button").forEach(function(b){
        b.classList.toggle("active", b.dataset && b.dataset.nav === "product");
      });
  }catch(e){ console.warn("[fusheng]", e && e.message || e); }
  var w = worldCurrent();
  try{ titleEl.textContent = w.runId ? worldName(w) : "浮生"; }catch(e){ console.warn("[fusheng]", e && e.message || e); }
  try{ subEl.textContent = "书中岁月 · 本机私藏"; }catch(e){ console.warn("[fusheng]", e && e.message || e); }
  view.innerHTML = worldHomeHTML();
  try{ window.scrollTo(0, 0); }catch(e){ /* 无窗口环境（单测） */ }
  /* 2026-12-13 PF-1: 世界卡（2.26MB）只在「世界」分区才拉；默认落点是「现在」，
   * 首屏不该为它付流量。用户切到世界分区（worldHomeTab）时照旧补拉并重绘氛围句。 */
  if(__worldTab === "world") worldWarmWorld(w.runId);
  worldMaybeOnboard();
}
/* 旧书架首页/当前书页的兼容入口：关掉开关时完全走老逻辑。 */
function showHomeRoute(){
  if(!worldHomeEnabled()){
    try{ tabs.classList.toggle("hidden", !(typeof RUN !== "undefined" && RUN)); }catch(e){ console.warn("[fusheng]", e && e.message || e); }
    if(typeof RUN !== "undefined" && RUN){ if(typeof setTab === "function") setTab(typeof TAB !== "undefined" ? TAB : "chars", true); }
    else if(typeof showRuns === "function") showRuns();
    return;
  }
  showWorldHome();
}
function worldHomeTab(tab){
  if(["now", "world", "shelf"].indexOf(tab) < 0) return;
  __worldTab = tab;
  if(typeof NAV !== "undefined" && NAV !== "product"){
    if(typeof setNav === "function"){ setNav("product"); }
    return;
  }
  showWorldHome();
}
/* 世界卡懒加载：首页先出文字，氛围句与剧情幕名在数据到手后再补一遍。 */
function worldWarmWorld(runId){
  if(!runId || __worldWarmed[runId] || typeof loadWorldcard !== "function") return;
  try{ if(typeof getWorldcard === "function" && getWorldcard(runId)) return; }catch(e){ /* 继续加载 */ }
  __worldWarmed[runId] = 1;
  var p = null, failed = false;
  try{ p = loadWorldcard(runId); }catch(e){ failed = true; console.warn("[fusheng]", e && e.message || e); }
  /* P5：加载失败（同步抛错/promise 拒绝）不烧掉「本会话不再试」的名额，
   * 下次进「世界」段重拉；成功（含同步无卡返回）仍只拉一次，不制造循环风暴。 */
  if(failed){ __worldWarmed[runId] = 0; return; }
  if(!p || typeof p.then !== "function") return;
  p.then(function(){
    try{
      if(typeof NAV === "undefined" || NAV !== "product") return;
      if(!document.getElementById("whroot")) return;
      view.innerHTML = worldHomeHTML();
    }catch(e){ console.warn("[fusheng]", e && e.message || e); }
  }).catch(function(e){ __worldWarmed[runId] = 0; console.warn("[fusheng]", e && e.message || e); });
}

/* 世界房间：0 剧情 / 1 同修 / 2 群聊 / 3 日记。单独一个入口，避免把动态 handler 拼进属性。 */
function worldRoomGo(runId, i){
  i = parseInt(i, 10) || 0;
  if(i === 0){ worldOpenPlot(); return; }
  if(i === 1){ if(typeof openStudy === "function") openStudy("today"); return; }
  if(i === 2){ worldOpenGroup(runId); return; }
  showWorldDiary();
}

/* ---------- 空状态有路：共读 / 新课 / 剧情 ---------- */
function worldOpenNewCourse(){
  if(typeof openStudy === "function"){ openStudy("courses"); return; }
  if(typeof showStudy === "function") showStudy();
  try{ if(typeof studyGoalStart === "function") studyGoalStart(); }catch(e){ console.warn("[fusheng]", e && e.message || e); }
}
function worldOpenCoread(){
  var hit = null;
  try{
    if(typeof RP_ORIG !== "undefined" && RP_ORIG && typeof RP_ORIG.registry === "function"){
      var up = RP_ORIG.registry() || [];
      if(up.length) hit = { bookId: up[0].id, title: up[0].title };
    }
  }catch(e){ console.warn("[fusheng]", e && e.message || e); }
  if(!hit){
    try{
      var list = (typeof INDEX !== "undefined" && INDEX) || [];
      for(var i = 0; i < list.length; i++){
        var av = (typeof RP_ORIG !== "undefined" && RP_ORIG && RP_ORIG.availFor) ? RP_ORIG.availFor(list[i].run_id, list[i].novel) : null;
        if(av){ hit = { bookId: av.bookId, title: av.title || list[i].novel }; break; }
      }
    }catch(e){ console.warn("[fusheng]", e && e.message || e); }
  }
  if(hit && typeof showStudyCoRead === "function"){ showStudyCoRead(hit.bookId, hit.title); return; }
  if(typeof openStudy === "function") openStudy("courses");
  else if(typeof showStudy === "function") showStudy();
  try{ if(typeof rpToast === "function") rpToast("还没有可共读的原著：先在书架导入一部作品，或在同修里导入教材。"); }catch(e){ console.warn("[fusheng]", e && e.message || e); }
}
function worldOpenPlot(){
  var w = worldCurrent();
  var idx = worldIndexEntry(w.runId);
  if(idx && idx.has_plot && typeof plotlinePickStage === "function"){ plotlinePickStage(w.runId); return; }
  if(typeof plotlinePickBook === "function"){ plotlinePickBook(); return; }
  try{ if(typeof rpToast === "function") rpToast("剧情入口未就绪，请从「创作 · 穿越 · 走原著线」进入。"); }catch(e){ console.warn("[fusheng]", e && e.message || e); }
}
/* 群聊房间：复用现有 groupPicker（需要 RUN 就绪），数据未到手时先补 run 再重放。 */
function worldOpenGroup(runId){
  var go = function(){
    try{
      if(typeof RUN === "undefined" || !RUN || RUN.run_id !== runId){
        RUN = (window.__DATA__ && window.__DATA__.runs && window.__DATA__.runs[runId]) || null;
      }
      if(!RUN || !RUN.profiles || !RUN.profiles.length){
        if(typeof rpToast === "function") rpToast("这本书还没有可组队的角色。");
        return;
      }
      if(typeof tabs !== "undefined" && tabs) tabs.classList.add("hidden");
      if(typeof groupPicker === "function") groupPicker();
    }catch(e){ console.warn("[fusheng]", e && e.message || e); }
  };
  if(typeof isRealRun === "function" && isRealRun(runId) && typeof runReady === "function" && !runReady(runId) && typeof guardRun === "function"){
    guardRun(runId, go);
    return;
  }
  go();
}

/* ---------- 日记房间：读现成 rp_wire_diary_v1（同修课后日记也在这里） ---------- */
function worldDiaryEntries(){
  /* P2：存储/上游可能被写入端中断或手工改键，出现 null/字符串等坏条目；
   * 统一洗成纯对象数组，渲染层不因单条坏数据崩整页。 */
  var entries = [];
  try{
    if(typeof galleryData === "function") entries = (galleryData().diary || []).slice();
  }catch(e){ entries = []; }
  if(!Array.isArray(entries)) entries = [];
  if(!entries.length){
    try{ entries = ((JSON.parse(localStorage.getItem("rp_wire_diary_v1") || "{}").entries) || []).slice().reverse(); }
    catch(e){ entries = []; }
    if(!Array.isArray(entries)) entries = [];
  }
  return entries.filter(function(e){ return e && typeof e === "object"; });
}
function showWorldDiary(){
  if(typeof NAV !== "undefined") NAV = "product";
  if(typeof __backAction !== "undefined") __backAction = function(){ showWorldHome(); };
  try{ document.body.classList.remove("chatmode", "immersive"); }catch(e){ console.warn("[fusheng]", e && e.message || e); }
  try{ if(typeof tabs !== "undefined" && tabs) tabs.classList.add("hidden"); }catch(e){ console.warn("[fusheng]", e && e.message || e); }
  titleEl.textContent = "日记";
  subEl.textContent = "这一路的大事记 · 课后日记";
  var entries = worldDiaryEntries();
  var h = `<div class="wh-diary"><div class="wh-diary-h">`
    + `<div><div class="wh-diary-t">${__worldEsc(worldName(worldCurrent()))} · 日记</div>`
    + `<div class="wh-diary-s">共 ${entries.length} 篇；同修下课后会自动写一篇，剧情大事记也会钉在这里。</div></div>`
    + `<button type="button" class="btn ghost" onclick="showWorldHome()">回首页</button></div>`;
  if(!entries.length){
    h += `<div class="wh-empty-wide"><div class="wh-ew-t">还没有日记</div>`
      + `<div class="wh-ew-d">去同修上一课，课后会留下第一篇；或者在聊天里推进剧情，大事记会自动收进来。</div>`
      + `<div class="wh-ew-acts"><button type="button" class="btn" onclick="openStudy('today')">去同修</button>`
      + `<button type="button" class="btn ghost" onclick="worldHomeTab('shelf')">逛书架</button></div></div>`;
  }else{
    h += `<div class="wh-diary-list">` + entries.map(function(e){
      var cat = e.category === "study" ? "同修日记" : "大事记";
      return `<div class="card wh-diary-card"><div class="wh-diary-meta"><span>${__worldEsc(cat)}</span>`
        + (e.round != null ? `<span>第 ${__worldEsc(String(e.round))} 轮</span>` : "")
        + `</div><div class="wh-diary-title">${__worldEsc(e.title || "无题")}</div>`
        + `<div class="wh-diary-body">${__worldEsc(e.body || "")}</div></div>`;
    }).join("") + `</div>`;
  }
  try{ titleEl.innerHTML = worldIcon("books", 15) + " 日记"; }catch(e){ console.warn("[fusheng]", e && e.message || e); }
  view.innerHTML = h + `</div><div style="height:40px"></div>`;
  try{ window.scrollTo(0, 0); }catch(e){ /* 单测环境 */ }
}

/* ---------- 首启仪式 ---------- */
function worldHasUserData(){
  var hit = false;
  try{
    for(var i = 0; i < localStorage.length; i++){
      var k = localStorage.key(i);
      if(!k) continue;
      if(k === "nd_chat_last" || k.indexOf("nd_chat_") === 0 || k.indexOf("nd_plot_") === 0
        || k.indexOf("nd_plotrun_") === 0 || k.indexOf("rp_wire_") === 0 || k.indexOf("nd_playstats") === 0
        || k.indexOf("nd_saves") === 0 || k.indexOf("nd_study") === 0 || k.indexOf("nd_classics") === 0
        || k.indexOf("nd_world_docs") === 0
        || k === WORLD_KEY_V11 || k.indexOf("nd_custom") === 0){
        hit = true; break;
      }
    }
  }catch(e){ hit = false; }
  return hit;
}
function worldOnboardNeeded(){
  if(worldRead(WORLD_OB_KEY, "")) return false;
  if(worldRead("nd_onboarded", "")) return false;   /* 老引导已完成：不重弹 */
  if(worldHasUserData()) return false;               /* 已有存量的老用户：零打扰 */
  return true;
}
/* 仪式一旦真的开始，就同时写老键：app.js 末尾的旧三步引导据此不再叠出来。
 * 已有存量的老用户（没写过任何引导键）也只写老键静默跳过，不弹任何仪式。 */
function worldMaybeOnboard(){
  if(worldRead(WORLD_OB_KEY, "")) return false;
  if(worldRead("nd_onboarded", "")) return false;
  if(worldHasUserData()){
    worldWrite("nd_onboarded", "1");
    return false;
  }
  worldWrite("nd_onboarded", "1");
  try{ localStorage.removeItem("nd_onboard_state"); }catch(e){ console.warn("[fusheng]", e && e.message || e); }
  worldObOpen();
  return true;
}
function worldObOpen(){
  __worldOb = { step: 0, bookId: "", charName: "", worldName: "" };
  var ob = document.getElementById("worldob");
  if(!ob){
    ob = document.createElement("div");
    ob.id = "worldob";
    ob.className = "worldob";
    document.body.appendChild(ob);
  }
  ob.innerHTML = worldObHTML();
  if(typeof openAnimated === "function") openAnimated(ob, "on"); else ob.classList.add("on");
}
/* 仪式内换步只重画卡面，不动遮罩与滚动位置 */
function worldObRender(){
  try{
    var ob = document.getElementById("worldob");
    if(ob) ob.innerHTML = worldObHTML();
  }catch(e){ console.warn("[fusheng]", e && e.message || e); }
}
function worldObHTML(){
  var ob = __worldOb || (__worldOb = { step: 0, bookId: "", charName: "", worldName: "" });
  var step = Math.min(3, Math.max(0, ob.step || 0));
  var dots = `<div class="wob-dots">` + [0, 1, 2, 3].map(function(i){
    return `<span class="${i === step ? "on" : ""}"></span>`;
  }).join("") + `</div>`;
  var body = step === 0 ? worldObIdeaHTML() : (step === 1 ? worldObBooksHTML() : (step === 2 ? worldObCharsHTML() : worldObWorldHTML()));
  return `<div class="wob-card" role="dialog" aria-modal="true" aria-label="初次见面">`
    + dots + body
    + `<button type="button" class="wob-skip" onclick="worldOnboardSkip()">先跳过，直接进首页</button>`
    + `</div>`;
}
function worldObIdeaHTML(){
  var cards = [
    { t: "同修课", d: "把目标拆成五步/四项，导师陪你一步步推；卡住有提示，复习按间隔回来。" },
    { t: "原著共读", d: "按章读原文，抽成知识点；引文逐字守卫，读到哪、学到哪。" },
    { t: "剧情推进", d: "沿原著因果线走幕与节点，你在决策点做选择，角色按原著关系回应。" },
    { t: "群聊与伙伴", d: "单聊、群聊都住在同一本书里；角色关系会注入每轮对话。" },
    { t: "日记与记忆", d: "课后日记自动写，剧情大事记自动钉；置顶记忆永远优先被记住。" }
  ];
  return `<div class="wob-step">`
    + `<div class="wob-kicker">浮生 · 初次见面</div>`
    + `<h2 class="wob-t">和书中人一起<br>把真事做成</h2>`
    + `<p class="wob-d">不是先给你一排功能按钮，而是先让你住进来：选一本书，把它的角色请进一个世界，然后从「现在」开始过日子。</p>`
    + `<div class="wob-lines"><div><b>读</b><span>原著共读，按章把原文读成自己的知识</span></div>`
    + `<div><b>做</b><span>同修目标：创作、备课、习惯，导师陪你把事推完</span></div>`
    + `<div><b>聊</b><span>单聊/群聊/剧情，和书里人把日子过下去</span></div></div>`
    + `<div class="wob-cards">` + cards.map(function(c){
      return `<details class="wob-cardx"><summary>${__worldEsc(c.t)}</summary><div>${__worldEsc(c.d)}</div></details>`;
    }).join("") + `</div>`
    + `<div class="wob-honest"><b>三件先说明的事</b><span>数据只存本机，没有云端账号；聊天要自备 OpenAI 兼容端点；导入支持 TXT / EPUB，PDF 暂不支持。</span></div>`
    + `<div class="wob-acts"><button type="button" class="btn wob-next" onclick="worldObStep(1)">选一本书，住进去 →</button></div>`
    + `</div>`;
}
function worldObBooksHTML(){
  var list = (typeof INDEX !== "undefined" && INDEX) || [];
  if(!list.length){
    return `<div class="wob-step"><div class="wob-kicker">第 1 步 · 选书</div>`
      + `<h2 class="wob-t">先有一本书</h2>`
      + `<div class="wh-empty-wide"><div class="wh-ew-t">书架上还没有书</div>`
      + `<div class="wh-ew-d">导入一部 TXT/EPUB 就能读、能共读；也可以先写一张角色卡，把世界立起来。</div>`
      + `<div class="wh-ew-acts"><button type="button" class="btn" onclick="worldObImportBook()">去导入作品</button>`
      + `<button type="button" class="btn ghost" onclick="setNav('writer')">去写卡</button>`
      + `<button type="button" class="btn ghost" onclick="worldOnboardSkip()">先跳过</button></div></div></div>`;
  }
  var cards = list.map(function(r){
    var cover = (typeof window !== "undefined" && window.BOOKCOVER && window.BOOKCOVER[r.novel]) || "";
    return `<button type="button" class="wob-book" onclick="worldObPickBook('${jq(r.run_id)}')">`
      + (cover ? `<img class="wob-bc" src="${__worldEsc(cover)}" alt="" loading="lazy" onerror="this.remove()">`
        : `<span class="wob-bc wob-bc-ph">${worldIcon("books", 22)}</span>`)
      + `<span class="wob-bt"><span class="wob-bn">${__worldEsc(r.novel || "未命名")}</span>`
      + `<span class="wob-bm">${(r.characters || []).length} 位角色${r.has_plot ? " · 有剧情线" : ""}${r.has_worldcard ? " · 有世界卡" : ""}</span></span>`
      + `<span class="wob-go" aria-hidden="true">›</span></button>`;
  }).join("");
  return `<div class="wob-step"><div class="wob-kicker">第 1 步 · 选书</div>`
    + `<h2 class="wob-t">先选一本书，住进去</h2>`
    + `<p class="wob-d">书包就是世界。之后同修、剧情、群聊、日记都住在这本书里，不用到处找入口。</p>`
    + `<div class="wob-books">${cards}</div>`
    + `<div class="wob-acts"><button type="button" class="btn ghost" onclick="worldObStep(0)">‹ 回理念</button></div></div>`;
}
function worldObClassicNames(bookId){
  var names = [];
  try{
    if(typeof ND_CLASSICS !== "undefined" && ND_CLASSICS && typeof ND_CLASSICS.list === "function"){
      (ND_CLASSICS.list() || []).forEach(function(e){
        if(e && e.pkgId === bookId && e.name && names.indexOf(e.name) < 0) names.push(e.name);
      });
    }
  }catch(e){ /* 无经典收录模块 */ }
  return names;
}
function worldObCharsHTML(){
  var ob = __worldOb || {};
  var idx = worldIndexEntry(ob.bookId);
  var classics = worldObClassicNames(ob.bookId);
  var all = [];
  classics.forEach(function(n){ if(all.indexOf(n) < 0) all.push(n); });
  ((idx && idx.characters) || []).forEach(function(n){ if(n && all.indexOf(n) < 0) all.push(n); });
  var head = `<div class="wob-step"><div class="wob-kicker">第 2 步 · 选一位角色</div>`
    + `<h2 class="wob-t">先请谁住进来？</h2>`
    + `<p class="wob-d">${__worldEsc(idx ? "《" + (idx.novel || "") + "》" : "这本书")}里先选一位做邻居。之后随时能换、能加人。</p>`;
  if(!all.length){
    return head + `<div class="wh-empty-wide"><div class="wh-ew-t">这本书还没有角色</div>`
      + `<div class="wh-ew-d">可以换一本书，或者先写一张自己的角色卡——世界不会因为缺人而立不住。</div>`
      + `<div class="wh-ew-acts"><button type="button" class="btn" onclick="worldObStep(1)">换一本书</button>`
      + `<button type="button" class="btn ghost" onclick="worldObWriteCard()">去写卡</button>`
      + `<button type="button" class="btn ghost" onclick="worldObImportBook()">去导入作品</button></div></div></div>`;
  }
  return head + `<div class="wob-chars">` + all.map(function(n){
    var av = "";
    try{ av = (typeof chatAvatarHTML === "function") ? chatAvatarHTML(ob.bookId, n, "lg") : __worldEsc(String(n)[0]); }
    catch(e){ av = __worldEsc(String(n)[0]); }
    var isClassic = classics.indexOf(n) >= 0;
    return `<button type="button" class="wob-char" onclick="worldObPickChar('${jq(n)}')">`
      + av + `<span class="wob-cn">${__worldEsc(n)}</span>`
      + (isClassic ? `<span class="wob-cb">经典收录</span>` : "") + `</button>`;
  }).join("") + `</div>`
    + `<div class="wob-acts"><button type="button" class="btn ghost" onclick="worldObStep(1)">‹ 换一本书</button></div></div>`;
}
function worldObWorldHTML(){
  var ob = __worldOb || {};
  var idx = worldIndexEntry(ob.bookId);
  var name = String(ob.worldName || "").trim() || worldDefaultName(idx);
  var chars = worldCharacters({ runId: ob.bookId, char: ob.charName }, 5);
  return `<div class="wob-step"><div class="wob-kicker">第 3 步 · 立世界</div>`
    + `<h2 class="wob-t">给你的世界起个名字</h2>`
    + `<p class="wob-d">默认用书名立世界，也可以改成你喜欢的叫法。名字随时能改，数据仍只存本机。</p>`
    + `<label class="wob-label" for="wob_wname">世界名</label>`
    + `<input id="wob_wname" class="wob-input" type="text" maxlength="30" autocomplete="off" value="${__worldEsc(name)}" oninput="worldObSetName(this.value)">`
    + `<div class="wob-review">`
    + `<div><span class="wob-rk">书</span><span class="wob-rv">${__worldEsc(idx ? (idx.novel || "") : "未选")}</span></div>`
    + `<div><span class="wob-rk">邻居</span><span class="wob-rv">${chars.length ? __worldEsc(chars.join("、")) : "先空着"}</span></div>`
    + `<div><span class="wob-rk">起点</span><span class="wob-rv">${ob.charName ? "和 " + __worldEsc(ob.charName) + " 说第一句话" : "首页「世界」"}</span></div>`
    + `</div>`
    + `<div class="wob-acts"><button type="button" class="btn ghost" onclick="worldObStep(2)">‹ 换角色</button>`
    + `<button type="button" class="btn wob-next" onclick="worldObFinish()">${ob.charName ? "和 " + __worldEsc(ob.charName) + " 说第一句话 →" : "进入我的世界 →"}</button></div></div>`;
}
function worldObStep(n){
  if(!__worldOb) return;
  n = Math.min(3, Math.max(0, parseInt(n, 10) || 0));
  __worldOb.step = n;
  worldObRender();
}
function worldObSetName(v){
  if(__worldOb) __worldOb.worldName = String(v == null ? "" : v);
}
function worldObPickBook(runId){
  var idx = worldIndexEntry(runId);
  if(!idx) return;
  __worldOb = __worldOb || {};
  __worldOb.bookId = runId;
  __worldOb.charName = "";
  __worldOb.worldName = worldDefaultName(idx);
  __worldOb.step = 2;
  worldObRender();
}
function worldObPickChar(name){
  if(!__worldOb) return;
  __worldOb.charName = String(name || "");
  __worldOb.step = 3;
  if(!String(__worldOb.worldName || "").trim()) __worldOb.worldName = worldDefaultName(worldIndexEntry(__worldOb.bookId));
  worldObRender();
}
function worldObClose(){
  try{
    var ob = document.getElementById("worldob");
    if(ob){ if(typeof closeAnimated === "function") closeAnimated(ob, "on"); else ob.classList.remove("on"); }
  }catch(e){ console.warn("[fusheng]", e && e.message || e); }
}
function worldObFinish(){
  var ob = __worldOb || {};
  var idx = worldIndexEntry(ob.bookId);
  var rec = {
    runId: ob.bookId || "",
    name: String(ob.worldName || "").trim() || worldDefaultName(idx),
    char: String(ob.charName || ""),
    at: Date.now()
  };
  var saved = true;
  if(rec.runId) saved = worldWrite(WORLD_KEY_V11, JSON.stringify(rec));
  worldWrite(WORLD_OB_KEY, "1");
  worldObClose();
  /* 仪式终点就是第一句对话：选过角色就直接开聊，不再落世界导航页。 */
  var failNote = "世界记录未能保存：本机存储可能已满或不可用，这次选择不会被记住";
  if(rec.runId && rec.char && typeof chatWith === "function"){
    try{ if(typeof rpToast === "function") rpToast(saved ? "世界「" + rec.name + "」立好了，和 " + rec.char + " 说第一句话吧" : failNote); }catch(e){ console.warn("[fusheng]", e && e.message || e); }
    chatWith(rec.runId, rec.char);
    return;
  }
  __worldTab = "world";
  showWorldHome();
  try{ if(typeof rpToast === "function") rpToast(saved ? "世界「" + rec.name + "」已经立好" : failNote); }catch(e){ console.warn("[fusheng]", e && e.message || e); }
}
function worldOnboardSkip(){
  worldWrite(WORLD_OB_KEY, "skip");
  worldObClose();
  __worldTab = "now";
  showWorldHome();
}
function worldObWriteCard(){
  worldWrite(WORLD_OB_KEY, "skip");
  worldObClose();
  if(typeof setNav === "function") setNav("writer");
}
function worldObImportBook(){
  worldWrite(WORLD_OB_KEY, "skip");
  worldObClose();
  __worldTab = "shelf";
  showWorldHome();
}

/* 运行时挂到 window：inline onclick 与拆分后的模块共用同一入口 */
window.worldToggleHome = worldToggleHome;
window.worldHomeSwitchHTML = worldHomeSwitchHTML;
window.worldHomeTab = worldHomeTab;
window.showWorldHome = showWorldHome;
window.showHomeRoute = showHomeRoute;
window.showWorldDiary = showWorldDiary;
window.worldOpenNewCourse = worldOpenNewCourse;
window.worldOpenCoread = worldOpenCoread;
window.worldOpenPlot = worldOpenPlot;
window.worldOpenGroup = worldOpenGroup;
window.worldRoomGo = worldRoomGo;
window.worldObStep = worldObStep;
window.worldObPickBook = worldObPickBook;
window.worldObPickChar = worldObPickChar;
window.worldObSetName = worldObSetName;
window.worldObFinish = worldObFinish;
window.worldOnboardSkip = worldOnboardSkip;
window.worldObWriteCard = worldObWriteCard;
window.worldObImportBook = worldObImportBook;
