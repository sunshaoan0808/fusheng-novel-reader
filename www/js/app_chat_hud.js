/* 浮生 · app 分段 12：上下文用量条、世界模拟 HUD/编辑器、消息评分、剧情选项卡
 * v41 从 app.js 原样迁出（原 app.js 第 3590–3822 行，代码未改动）。经典脚本：顶层 function 仍是全局，
 * 顶层 const/let 进共享的全局词法作用域（其它脚本可按裸名访问，但不挂 window）。
 * 加载顺序见 index.html：js/app_*.js 按编号紧挨在 app.js 之前，顺序即原 app.js 内的先后。 */
/* ============ 上下文用量常驻条 + 世界书触发可视化 (对标 Talkie/Janitor) ============ */
function renderCtxBar(){
const bar = document.getElementById("ctxbar");
if(!bar) return;
if(!LAST_STATS){ bar.style.display = "none"; return; }
const s = LAST_STATS;
const used = (s.sysTokens||0) + (s.histTokens||0);
const max = s.maxCtx || 8192;
const pct = Math.min(100, Math.round(used / max * 100));
const hits = (s.loreHits||[]).filter(Boolean);
/* 世界书触发标签: 有 hitDetails 时展示 probability/priority (Janitor 式), 否则退化为标题 */
const hitDet = (s.loreHitDetails||[]).filter(Boolean);
bar.style.display = (window.__barsVisible === false) ? "none" : "block"; /* 沉浸时跟随顶栏藏：写死 block 会在每次 renderChat 后把上下文条顶回来（2026-12-03 真机实报，与 renderSimBar 同口径） */
bar.innerHTML = `<div class="ctxrow"><div class="ctxbar-bg"><div class="ctxbar-fg${pct>85?" hot":""}" style="transform:scaleX(${pct/100})"></div></div>`
+ `<span class="ctxnum">上下文 ${used}/${max} · 历史${s.histKept||0}条</span>`
+ (s.memPools && s.memPools.windowN ? (()=>{ const mp = s.memPools; const n = (mp.important?mp.important.items:0)+(mp.recent?mp.recent.items:0)+(mp.similar?mp.similar.items:0); const tk = (mp.important?mp.important.tokens:0)+(mp.recent?mp.recent.tokens:0)+(mp.similar?mp.similar.tokens:0); return `<span class="ctxnum ctxmem${mp.windowDropped?" hot":""}" title="记忆窗口 ${mp.windowN} 条，可在设置中调整"> · 记忆${n}/${mp.windowN}条·${tk}t${mp.windowDropped?` · 裁${mp.windowDropped}条`:""}</span>`; })() : "")
+ (hits.length ? `<span class="ctxfold" onclick="toggleCtxLore(event)">触发${hits.length}条 ▾</span>` : "")
+ `</div>`
+ (hits.length ? `<div class="ctxlore" id="ctxlore">${icon("book-open",14)} 触发：${hitDet.length
? hitDet.map(d=>`${esc(d.title)}<span style="opacity:.6;font-size:calc(11px * var(--fs))"> ${d.probability}%·P${d.priority}</span>`).join("、")
: hits.map(x=>esc(x)).join("、")}</div>` : "")
/* Tier2 #6: C.AI "Older messages will fade from Memory, but anything you save to Story Memory is kept safe." */
+ (pct > 90 ? `<div class="ctxwarn">旧消息会逐渐从记忆中褪色，但你置顶 / 存入事件簿的记忆会一直保留。</div>` : "");
/* 触发明细 5 秒后自动收起，点击徽标可展开/收起 */
if(hits.length){
  if(window.__ctxLoreTimer) clearTimeout(window.__ctxLoreTimer);
  window.__ctxLoreTimer = setTimeout(()=>{
    const l = document.getElementById("ctxlore");
    if(l && !l.classList.contains("folded")){
      l.classList.add("folded");
      const f = bar.querySelector(".ctxfold");
      if(f) f.textContent = `触发${hits.length}条 ▸`;
    }
  }, 5000);
}
}
window.toggleCtxLore = (ev)=>{
  if(ev && ev.stopPropagation) ev.stopPropagation();
  const l = document.getElementById("ctxlore");
  if(!l) return;
  l.classList.toggle("folded");
  const f = document.querySelector("#ctxbar .ctxfold");
  if(f){
    const n = (LAST_STATS && (LAST_STATS.loreHits||[]).filter(Boolean).length) || 0;
    f.textContent = l.classList.contains("folded") ? `触发${n}条 ▸` : `触发${n}条 ▾`;
  }
};
/* ============ 世界模拟 HUD：聊天页顶栏下常驻时间/天气/地点 ============ */
function simChatKey(){
  try{ return chatHistKey(); }catch(e){ return "misc"; }
}
/* 时序感知基准卡: 蒸馏 run 从 __DATA__.rp_cards[runId] 找; 找不到时 (imported/custom 等
   非蒸馏 runId, rp_cards 里根本没有这个键) 回落导入卡库 —— 否则导入卡的 tc 恒为 null,
   RP_TEMPORAL.defaultChapter 只能吃卡.fields.timeline_stage, 拿不到卡就永远走默认回目。 */
function temporalCardFor(runId, name){
  let tc = null;
  try{
    const rcards = ((window.__DATA__||{}).rp_cards||{})[runId]||[];
    tc = rcards.find(c=>c.name===(name||"")) || null;
  }catch(e){ tc = null; }
  if(!tc && typeof RP_CARDIMPORT!=="undefined"){
    try{ tc = RP_CARDIMPORT.find(name||"") || null; }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  }
  return tc;
}
function simHint(){
  var novel = "";
  try{ novel = (((window.__DATA__||{}).runs||{})[CHAT.runId]||{}).novel || ""; }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  if(CHAT.mode==="traverse"){
    try{ var t = (typeof RP_TRAVERSE!=="undefined") ? RP_TRAVERSE.get(CHAT.travId) : null;
      if(t && t.worldName) novel = t.worldName; }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  }
  return {novel: novel, worldName: novel};
}
function renderSimBar(){
  if(CHAT.mode==="traverse") return; /* 穿越用 wsbar 显示 */
  const head = document.getElementById("chathead");
  let bar = document.getElementById("simbar");
  if(typeof RP_WORLDSIM==="undefined" || !head) { if(bar) bar.style.display="none"; return; }
  if(!RP_WORLDSIM.enabled()){ if(bar) bar.style.display="none"; return; }
  if(!bar){
    bar = document.createElement("div");
    bar.id = "simbar"; bar.className = "simbar";
    bar.setAttribute("data-xfade", "");
    bar.title = "世界模拟：点我调整时间/天气/地点";
    bar.addEventListener("click", ()=>simEditor());
    head.parentNode.insertBefore(bar, head.nextSibling);
  }
  /* 沉浸接线(2026-11-23 真机实报): 本条在 attachHeadHide 点名之后才创建,
   * 不在它的显隐名单里 —— 创建/刷新时必须自己看栏位状态。沉浸中摆 flex
   * 会留一条约 31px 的空占位, 把消息区顶下去、切掉首行(掷骰气泡实报);
   * 呼出栏位时 setBars 会现查收编(见 app_picker), 这里只需管好出生这一刻。 */
  bar.style.display = (window.__barsVisible === false) ? "none" : "flex";
  /* 导演标识：只显示风格，不剧透具体指令 */
  var dirChip = "";
  try{ if(typeof RP_DIRECTOR!=="undefined") dirChip = RP_DIRECTOR.briefHTML(simChatKey()); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  /* 方向二：画像动态检索命中可见（点开展示本轮命中字段） */
  var portChip = "";
  try{
    const _lp = window.__lastPortrait;
    if(_lp && _lp.hits && _lp.hits.length && typeof RP_PORTRAIT!=="undefined")
      portChip = `<span class="simchip simact" onclick="event.stopPropagation();portraitDebug()" title="本轮画像动态检索命中字段">🎭 画像·${_lp.hits.length}</span>`;
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  /* Tier1 接线：立绘舞台 chips（在场角色+当前表情，随世界模拟条一起沉浸显隐） */
  var stageChip = "";
  try{ if(typeof RP_WIRING!=="undefined" && RP_WIRING.stageHTML) stageChip = RP_WIRING.stageHTML(); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  /* ⑦ 世界如何看你：声望/传闻 chip（挂现有世界状态条，点开 repEditor） */
  var repChip = "";
  try{ if(typeof RP_REPUTATION!=="undefined" && RP_REPUTATION.briefHTML) repChip = RP_REPUTATION.briefHTML(simChatKey(), simHint()); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  bar.innerHTML = RP_WORLDSIM.briefHTML(simChatKey(), simHint()) + dirChip + portChip + stageChip + repChip + `<span class="simgo">›</span>`;
}
/* 入戏横幅（2026-11-25 ScenePlay 打包）：开启时在模拟条下方挂一条
 * 场景横幅（当前场景 brief + 模式说明）。迟创建元素自管显隐：
 * 沉浸时 CSS body.chatmode.immersive 兜底隐藏（display:none 不留占位），
 * 刷新时再按 __barsVisible 同步一次。 */
function refreshSceneBanner(){
  try{
    const head = document.getElementById("chathead");
    let bn = document.getElementById("spbanner");
    const on = typeof RP_SCENEPLAY !== "undefined" && CHAT && CHAT.mode !== "group" && CHAT.mode !== "traverse"
      && RP_SCENEPLAY.isOn(CHAT.runId, CHAT.name);
    if(!on){ if(bn) bn.remove(); return; }
    if(!head) return;
    if(!bn){
      bn = document.createElement("div");
      bn.id = "spbanner"; bn.className = "spbanner";
      const sim = document.getElementById("simbar");
      if(sim && sim.parentNode === head.parentNode) sim.parentNode.insertBefore(bn, sim.nextSibling);
      else head.parentNode.insertBefore(bn, head.nextSibling);
    }
    let brief = "";
    try{ if(typeof RP_WORLDSIM !== "undefined" && RP_WORLDSIM.enabled()) brief = RP_WORLDSIM.briefHTML(simChatKey(), simHint()); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
    /* brief 是 briefHTML 的既成 HTML 出口（与 renderSimBar 同一注入方式，
     * 字符串拼接而非模板字面量，与 simbar 的既有写法保持一致） */
    let scTx = "";
    try{
      const sc = RP_SCENEPLAY.sceneOf(CHAT.runId, CHAT.name);
      /* P1: place 来自模型标记并已落盘，横幅是最后一道输出口，必须转义；beat 数值化 */
      if(sc) scTx = " · 当前场景「" + esc(sc.place) + "」第" + (Number(sc.beat) || 0) + "拍";
    }catch(e){ console.warn('[fusheng]', e && e.message || e); }
    bn.innerHTML = "<span class=\"sp-ico\">🎬</span><span class=\"sp-tx\">入戏中"
      + scTx
      + (brief ? " · " + brief : "") + " · 每轮推进选项已开</span>"
      + "<button class=\"sp-off\" onclick=\"toggleScenePlay(event)\">退出</button>";
    bn.style.display = (window.__barsVisible === false) ? "none" : "flex";
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
}
/* 画像命中调试弹窗（renderSimBar 的 simchip 入口） */
window.portraitDebug = ()=>{
  const bar = document.getElementById("simbar"); if(!bar || typeof RP_PORTRAIT==="undefined") return;
  const old = document.getElementById("portraitdbg"); if(old){ old.remove(); return; }
  const lp = window.__lastPortrait || {hits:[], banned:[]};
  const d = document.createElement("div");
  d.id = "portraitdbg"; d.className = "pdebug-pop";
  d.innerHTML = `<div class="pdebug-head">本轮画像命中（点击关闭）</div>` + RP_PORTRAIT.renderDebug(lp.hits, lp.banned);
  d.addEventListener("click", ()=>d.remove());
  bar.parentNode.insertBefore(d, bar.nextSibling);
};
/* ============ 世界模拟编辑器（手动调整时间/天气/地点） ============ */
window.simEditor = ()=>{
  if(typeof RP_WORLDSIM==="undefined"){ rpToast("世界模拟模块未加载"); return; }
  const key = simChatKey(), hint = simHint();
  const st = RP_WORLDSIM.ensure(key, hint);
  __backAction = ()=>showChat();
  document.body.classList.remove("chatmode","immersive"); /* P2-1: 切页同时清 immersive, 不留残 */
  titleEl.innerHTML = icon("clock") + " 世界模拟"; subEl.textContent = "";
  const p = RP_WORLDSIM.curPlace(st);
  const wxOpts = RP_WORLDSIM.WEATHER.map(w=>
    `<option value="${w.id}" ${st.wx===w.id?"selected":""}>${w.name}</option>`).join("");
  const placeRows = st.places.map(pl=>
    `<div class="kvline">${pl.id===st.cur?"★ ":""}${esc(pl.name)}${pl.mood?" · "+esc(pl.mood):""}`+
    (pl.id!==st.cur?` <button class="btn ghost sm" onclick="wsMoveTo('${jq(pl.name)}')">前往（+${st.travelMin||30}分钟）</button>`:"")+
    `</div>`).join("") || `<div class="meta">暂无地点</div>`;
  /* 时序感知：故事进度 S（回目） */
  let storyCh = 25, storyManual = false;
  try{
    if(typeof RP_TEMPORAL !== "undefined"){
      const tc = temporalCardFor(CHAT.runId, CHAT.name);
      const gs = RP_TEMPORAL.getS(key, tc);
      storyCh = gs.chapter; storyManual = gs.manual;
    }
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  const chOpts = Array.from({length:120},(_,i)=>`<option value="${i+1}" ${i+1===storyCh?"selected":""}>第${i+1}回</option>`).join("");
  view.innerHTML = `<button class="back" onclick="showChat()">${icon("back")} 返回</button>
  <div class="card"><h3>${icon("clock",16)} 时间</h3>
    <div class="kv" style="font-size:calc(17px * var(--fs));margin-bottom:8px">${esc(RP_WORLDSIM.fmtTime(st))}</div>
    <div class="btnrow">
      <button class="btn ghost" style="white-space:nowrap" onclick="wsAdjustTime(30)">+30分钟</button>
      <button class="btn ghost" style="white-space:nowrap" onclick="wsAdjustTime(120)">+2小时</button>
      <button class="btn ghost" style="white-space:nowrap" onclick="wsAdjustTime(1440)">+1天</button>
      <button class="btn ghost" style="white-space:nowrap" onclick="wsAdjustTime(-60)">-1小时</button>
    </div></div>
  <div class="card"><h3>${icon("ws_cloud",16)} 天气</h3>
    <div class="field"><label>当前：${esc(RP_WORLDSIM.weatherName(st.wx))}（${esc(RP_WORLDSIM.seasonName(st.m))}季）</label>
    <div class="modelrow"><select id="ws_wxsel">${wxOpts}</select>
    <button class="btn" onclick="wsSetWeather()">设为此天气</button></div></div></div>
  <div class="card"><h3>${icon("pin",16)} 地点 · 当前：${esc(p.name)}</h3>
    ${placeRows}
    <div class="field" style="margin-top:8px"><label>新增地点</label>
    <div class="modelrow"><input id="ws_newplace" placeholder="地点名，如：潇湘馆">
    <button class="btn ghost" onclick="wsAddPlace()">添加</button></div></div>
    <div class="hint">前往地点消耗 ${st.travelMin||30} 分钟（联动时间）。AI 也可在回复中用 ⟦地点=xxx⟧ 自行移动。</div></div>
  <div class="card"><h3>📖 故事进度</h3>
    <div class="kv" style="font-size:calc(15px * var(--fs));margin-bottom:8px">当前：第${storyCh}回${storyManual?"（手动设定）":"（按角色阶段默认·近似）"}</div>
    <div class="modelrow"><select id="ws_chsel">${chOpts}</select>
    <button class="btn" onclick="wsSetChapter()">设为此回</button></div>
    <div class="hint">时序感知只取此回之前的事件注入【往事】；之后的事角色一概不知，防"提前知道剧本"式穿帮。</div></div>`;
};
window.wsSetChapter = ()=>{
  const v = parseInt(document.getElementById("ws_chsel").value, 10);
  if(typeof RP_TEMPORAL!=="undefined") RP_TEMPORAL.setS(simChatKey(), v);
  simEditor();
};
window.wsAdjustTime = (min)=>{
  RP_WORLDSIM.adjustTime(simChatKey(), min, simHint()); simEditor();
};
window.wsSetWeather = ()=>{
  const v = parseInt(document.getElementById("ws_wxsel").value, 10);
  RP_WORLDSIM.setWeather(simChatKey(), v, simHint()); simEditor();
};
window.wsMoveTo = (name)=>{
  RP_WORLDSIM.moveTo(simChatKey(), name, "", simHint()); simEditor();
};
window.wsAddPlace = ()=>{
  const el = document.getElementById("ws_newplace");
  const name = (el.value||"").trim(); if(!name) return;
  RP_WORLDSIM.addPlace(simChatKey(), name, "", "", simHint()); simEditor();
};
/* ============ ⑦ 世界如何看你（声望/传闻面板，世界状态条噪声 chip 入口） ============ */
window.repEditor = ()=>{
  if(typeof RP_REPUTATION==="undefined"){ rpToast("声望模块未加载"); return; }
  const key = simChatKey();
  const st = RP_REPUTATION.ensure(key);
  const tier = RP_REPUTATION.tierOf(st.rep);
  __backAction = ()=>showChat();
  document.body.classList.remove("chatmode","immersive"); /* 与 simEditor 同口径：切页清 immersive 不留残 */
  titleEl.innerHTML = icon("star") + " 名声与传闻"; subEl.textContent = "";
  view.innerHTML = `<button class="back" onclick="showChat()">${icon("back")} 返回</button>
  <div class="card"><h3>${icon("star",16)} 世界如何看你</h3>
    <div class="kv" style="font-size:calc(17px * var(--fs));margin-bottom:8px">当前档位：${esc(tier.name)}</div>
    <div class="btnrow">
      <button class="btn ghost" style="white-space:nowrap" onclick="repAdjust(1)">+1 名声</button>
      <button class="btn ghost" style="white-space:nowrap" onclick="repAdjust(-1)">-1 名声</button>
    </div>
    <div class="hint">底账数值不外显：给 AI 的摘要优先展示档位与最近传闻文案。AI 也可在回复中用 ⟦声望+1⟧ / ⟦传闻=一句话⟧ 标记调整（单轮限幅）。</div></div>
  <div class="card"><h3>最近传闻（最多 3 条）</h3>
    ${(st.rumors||[]).slice().reverse().map(function(r){ return '<div class="kvline">「' + esc(r.text) + '」</div>'; }).join("") || '<div class="meta">尚无传闻。好感大幅变动或 AI 标记会在这里留下坊间流言。</div>'}
  </div>`;
};
window.repAdjust = (d)=>{
  try{ RP_REPUTATION.applyDelta(simChatKey(), parseInt(d,10) || 0, {manual:true}); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  repEditor();
};
/* ============ 单条消息评分 (对标 Talkie RatingFeedback, 本地存档) ============ */
window.rateMsg = (idx, v)=>{
const k = chatHistKey();
let h = null;
try{ h = getHist(k); }catch(e){ rpToast("聊天记录读取失败"); return; }
const m = h[idx]; if(!m) return;
m.rating = (m.rating===v) ? 0 : v;
saveHist(k, h); renderChat();
/* 点踩最新一条 AI 回复: 自动重生一条(旧版保留为 swipe 候选, 可左右切换对比)。
   穿越模式没有重生管线, 仅记录评分; 生成中不重复触发。 */
if(m.rating===-1 && m.role==="assistant"
&& (CHAT.mode==="single" || CHAT.mode==="group")
&& !document.querySelector(".chatbar .stopbtn")){
let lastAI = -1;
h.forEach((mm, i)=>{
const c = mm.content || "";
if(mm.role==="assistant" && c.indexOf("⚠️")!==0 && c.indexOf("【OOC")!==0 && c.indexOf("（已停止")!==0) lastAI = i;
});
if(idx===lastAI) regenMsg();
}
};
/* ============ 沉浸式剧情选项卡 (Ny 式 <small> N 选项, 原生实现; v21 支持 2-6 个) ============ */
function parseOptCard(text){
  var str = String(text || "");
  /* 兼容 <small class=...> 与模型截断时缺 </small> 的情况 */
  var m = str.match(/<small\b[^>]*>([\s\S]*?)(?:<\/small>|$)/i);
  if(!m) return null;
  var full = m[0];
  var raw = m[1];
  /* tips 行归卡片，不参与选项切分（支持 tips: "…" / 提示：…） */
  var tips = "";
  var tm = raw.match(/(?:^|\n)[^\n\w]*?(?:tips|提示)\s*[:：]\s*["“]?([^\n]*?)["”]?\s*(?=\n|$)/i);
  if(tm) tips = String(tm[1] || "").trim();
  var body = tm ? raw.replace(tm[0], "\n") : raw;
  /* <br> 当换行；全角数字归一；去掉零宽字符 */
  body = body.replace(/<br\s*\/?>/gi, "\n")
    .replace(/[\uFF11-\uFF16]/g, function(ch){ return String.fromCharCode(ch.charCodeAt(0) - 0xFEE0); })
    .replace(/[\u200B-\u200D\uFEFF]/g, "");
  var opts = [], intro = "";
  /* 1) keycap 数字 1️⃣ / 1⃣（FE0F 可缺） */
  var kp = body.split(/[1-6][\uFE0F\u200D]?\u20E3/);
  if(kp.length >= 3){
    intro = kp[0];
    opts = kp.slice(1);
  }else{
    /* 2) 圈号 ①…⑥ */
    var cp = body.split(/[①-⑥]/);
    if(cp.length >= 3){
      intro = cp[0];
      opts = cp.slice(1);
    }else{
      var lines = body.split("\n");
      var cnMap = {"一":1,"二":2,"三":3,"四":4,"五":5,"六":6,"七":7,"八":8,"九":9,"十":10};
      var numRe = /^\s*(?:(\d{1,2})\s*[.、．)）:：]|([一二三四五六七八九十])\s*[、.．)）:：])\s*(\S[\s\S]*)$/;
      /* 3) 每行一个编号（1. / 1、 / 一、） */
      var items = [], nums = [], first = -1;
      for(var i = 0; i < lines.length; i++){
        var mm = lines[i].match(numRe);
        if(!mm) continue;
        var n = mm[1] ? parseInt(mm[1], 10) : cnMap[mm[2]];
        var txt = String(mm[3] || "").trim();
        if(!n || !txt) continue;
        if(first < 0) first = i;
        items.push(txt); nums.push(n);
      }
      var contiguous = items.length >= 2 && items.length <= 6
        && nums.every(function(x, k){ return x === k + 1; });
      if(contiguous){
        intro = lines.slice(0, first).join("\n");
        opts = items;
      }else{
        /* 4) 项目符号 - / * / • / · */
        var bItems = [], bFirst = -1;
        for(var j = 0; j < lines.length; j++){
          var bm = lines[j].match(/^\s*(?:[-*•·]|—)\s+(\S[\s\S]*)$/);
          if(!bm) continue;
          if(bFirst < 0) bFirst = j;
          bItems.push(bm[1]);
        }
        if(bItems.length >= 2 && bItems.length <= 6){
          intro = lines.slice(0, bFirst).join("\n");
          opts = bItems;
        }else{
          /* 5) 单行内联编号：请选择：1. 甲 2. 乙 */
          var inlineBody = body.replace(/([：:])\s*(?=[1-6]\s*[.、．)）:：])/g, "$1 ");
          var parts = inlineBody.split(/\s+(?=[1-6]\s*[.、．)）:：]\s*)/);
          var iItems = [], iIntro = "";
          for(var p2 = 0; p2 < parts.length; p2++){
            var im = parts[p2].match(/^([1-6])\s*[.、．)）:：]\s*([\s\S]*)$/);
            if(im){
              var inum = parseInt(im[1], 10);
              if(inum !== iItems.length + 1){ iItems = []; break; }
              iItems.push(String(im[2] || "").trim());
            }else if(!iItems.length){
              iIntro = (iIntro ? iIntro + " " : "") + String(parts[p2] || "").trim();
            }
          }
          if(iItems.length >= 2 && iItems.length <= 6){
            intro = iIntro;
            opts = iItems;
          }
        }
      }
    }
  }
  if(opts.length < 2) return null;
  opts = opts.slice(0, 6).map(function(x){
    return String(x)
      .replace(/\*\*/g, "")
      .replace(/^\s*[-*•·—]\s+/, "")
      .replace(/\s*\n\s*/g, " ")
      .trim();
  }).filter(function(x){ return !!x; });
  if(opts.length < 2) return null;
  intro = String(intro || "").replace(/\*\*/g, "").replace(/\s+/g, " ").trim();
  return {intro: intro, options: opts, tips: tips, full: full};
}
/* SUOT 选项块（2026-12-06 天琴座等 ST 预设的尾部选项协议）：正文末尾
 * <SUOT> 1. … 2. … </SUOT>，与 <small> 选项卡同构，解析成同一形状
 * {intro, options, tips, full} 复用 optCardHTML 与 pickOption 全链路。
 * 2026-12-13: 同 parseOptCard 一样兼容 1、/ 一、/ ** 加粗 / 缺闭合标签。 */
function parseSuotCard(text){
  var m = String(text || "").match(/<SUOT\b[^>]*>([\s\S]*?)(?:<\/SUOT>|$)/i);
  if(!m) return null;
  var cnMap = {"一":1,"二":2,"三":3,"四":4,"五":5,"六":6,"七":7,"八":8,"九":9,"十":10};
  var re = /^\s*(?:(\d{1,2})\s*[.、．)）:：]|([一二三四五六七八九十])\s*[、.．)）:：])\s*(\S[\s\S]*)$/;
  var items = [], nums = [];
  m[1].split("\n").forEach(function(ln){
    var mm = String(ln).trim().match(re);
    if(!mm) return;
    var n = mm[1] ? parseInt(mm[1], 10) : cnMap[mm[2]];
    var txt = String(mm[3] || "").replace(/\*\*/g, "").trim();
    if(!n || txt.length < 2) return;
    items.push(txt); nums.push(n);
  });
  if(items.length < 2 || items.length > 6) return null;
  for(var q = 0; q < nums.length; q++) if(nums[q] !== q + 1) return null;
  return {intro: "", options: items, tips: "", full: m[0]};
}
/* 普通编号列表兜底（2026-12-12）：模型没按 <small>/<SUOT> 输出，只在正文末尾
 * 给了「1. … 2. …」或「一、… 二、…」编号列表。与 small/SUOT 同形状返回，
 * 复用 optCardHTML / pickOption 全链路。保守三闸，防误伤正文里的正常编号列表：
 *   ① 必须是正文最末尾的连续编号块（2-6 条，序号 1..n 连续）；
 *   ② 块前必须有一句选项语义的引导语（请选择/下一步/怎么办…，≤100 字）；
 *   ③ 每条选项 2-80 字。
 * 任一条不满足就返回 null（拿不准宁可不出卡片）。 */
function parsePlainOptCard(text){
  var s = String(text || "").replace(/\s+$/, "");
  if(!s) return null;
  var lines = s.split("\n");
  var end = lines.length - 1;
  while(end >= 0 && !String(lines[end]).trim()) end--;
  if(end < 0) return null;
  /* 末尾 tips 行归入卡片，不参与编号块识别 */
  var tips = "";
  var tm = String(lines[end]).match(/^\s*(?:tips|提示)\s*[:：]\s*["“]?([\s\S]*?)["”]?\s*$/i);
  if(tm){
    tips = tm[1].trim();
    end--;
    while(end >= 0 && !String(lines[end]).trim()) end--;
  }
  var numRe = /^\s*(?:(\d{1,2})\s*[.、．)）:：]|([一二三四五六七八九十])\s*[、.．)）:：])\s*(\S[\s\S]*)$/;
  var cnMap = {"一":1,"二":2,"三":3,"四":4,"五":5,"六":6,"七":7,"八":8,"九":9,"十":10};
  var items = [], nums = [], start = -1;
  for(var i = end; i >= 0; i--){
    var ln = String(lines[i]);
    if(!ln.trim()) break;
    var mm = ln.match(numRe);
    if(!mm) break;
    var n = mm[1] ? parseInt(mm[1], 10) : cnMap[mm[2]];
    var body = mm[3].trim();
    if(!n || body.length < 2 || body.length > 80) break;
    items.unshift(body); nums.unshift(n); start = i;
  }
  if(items.length < 2 || items.length > 6) return null;
  for(var q = 0; q < nums.length; q++) if(nums[q] !== q + 1) return null;
  /* 引导语：块前最近的非空行，必须像“让玩家做选择”的一句话 */
  var intro = "", introIdx = -1;
  for(var p = start - 1; p >= 0; p--){
    if(String(lines[p]).trim()){ intro = String(lines[p]).trim(); introIdx = p; break; }
  }
  if(!intro || intro.length > 100) return null;
  if(!/(请选择|选择|下一步|行动|怎么办|怎么做|如何|你要|你打算|你准备|接下来|选项|决定|抉择|打算)/.test(intro)) return null;
  /* full 取引导语行到末尾的精确切片（含编号块与 tips），引导语也一并归入卡片 intro */
  var off = 0;
  for(var k = 0; k < introIdx; k++) off += lines[k].length + 1;
  var full = s.slice(off);
  return {intro: intro, options: items, tips: tips, full: full};
}
/* 2026-12-17 酒馆「可点击的选择框」协议:
 * <roleplay_options> ``` 标题: 内容  ``` </roleplay_options>
 * 返回 {options:[内容...], titles:[标题...]}；点击仍发送 content，标题仅展示。 */
function parseRoleplayCard(text){
  var str = String(text || "");
  var m = str.match(/<roleplay_options\b[^>]*>([\s\S]*?)(?:<\/roleplay_options>|$)/i);
  if(!m) return null;
  var block = String(m[1]);
  var lines = block.split(/\r?\n/);
  var opts = [], titles = [], fences = 0, cursor = 0, blockEnd = block.length, evilCount = 0;
  for(var i = 0; i < lines.length; i++){
    var rawLine = lines[i], lineStart = cursor;
    cursor += rawLine.length + 1;
    var ln = String(rawLine).trim();
    if(!ln || /^---+$/.test(ln)) continue;
    if(/^```/.test(ln)){ fences++; if(fences >= 2){ blockEnd = Math.min(cursor, block.length); break; } continue; }
    /* 未闭合时模型常把 <摘要>/<p> 接在代码块后, 遇到任何标签行立即止步, 不把摘要当选项 */
    if(/^</.test(ln)){ blockEnd = lineStart; break; }
    var mm = ln.match(/^(.+?)[:：]\s*(.+)$/);
    if(!mm) continue;
    var rawTitle = String(mm[1] || "").replace(/\*\*/g, "").trim();
    if(/^(?:【邪恶】|【邪恶响应】|😈)/.test(rawTitle)) evilCount++;
    var title = rawTitle.replace(/^(?:【[^】]+】\s*)+/, "").replace(/^😈\s*/, "").replace(/<user>/gi, "我").trim();
    if(!title) title = "邪恶响应";
    var content = String(mm[2] || "").replace(/\*\*/g, "").trim()
      .replace(/^\$\{([\s\S]*)\}$/, "$1")
      .replace(/^「([\s\S]*)」$/, "$1")
      .replace(/<user>/gi, "我");
    if(!title || !content) continue;
    titles.push(title); opts.push(content);
    if(opts.length >= 6){ blockEnd = Math.min(cursor, block.length); break; }
  }
  if(opts.length < 2) return null;
  var full = /<\/roleplay_options>/i.test(m[0]) ? m[0]
    : str.slice(m.index, m.index + (m[0].length - block.length) + blockEnd);
  return {intro: "", options: opts, titles: titles, tips: "", full: full, evilCount: evilCount};
}
/* 酒馆卡原生快速回复：<options>选项1|选项2|...</options>（可带一行引导语）。
 * 2026-12-17 十二年的冬夏「快速回复」条目要求这种协议；未识别时会被卡正则替换成
 * 外部 H5 占位。这里解析成统一 optcard（最多 8 项，自动去编号/引号包装）。 */
function parseOptionsCard(text){
  var str = String(text || "");
  var m = str.match(/<options\b[^>]*>([\s\S]*?)(?:<\/options>|$)/i);
  if(!m) return null;
  var block = String(m[1]).replace(/```/g, "").replace(/<br\s*\/?>/gi, "\n");
  var lines = block.split(/\r?\n/).map(function(x){ return x.trim(); }).filter(Boolean);
  var intro = "";
  if(lines.length > 1 && !/[|｜]/.test(lines[0]) && lines.slice(1).some(function(l){ return /[|｜]/.test(l); })){
    intro = lines.shift();
  }
  var opts = [];
  lines.forEach(function(ln){
    ln.split(/[|｜]/).forEach(function(part){
      var p = String(part || "").replace(/^\s*(?:\d+\s*[.、)）]|[①-⑧]|[-*•]\s*)\s*/, "")
        .replace(/^\*\*(.*)\*\*$/, "$1").replace(/^「([\s\S]*)」$/, "$1").trim();
      if(p) opts.push(p);
    });
  });
  opts = opts.slice(0, 8);
  if(opts.length < 2) return null;
  var full = /<\/options>/i.test(m[0]) ? m[0] : str.slice(m.index, m.index + m[0].length);
  return {intro: intro, options: opts, titles: [], tips: "", full: full, evilCount: 0};
}

/* roleplay 包选项质量门：缺失/数量/字数/邪恶标记任一不合格 → 返回原因码，后台补生成或重写一次。 */
function roleplayOptIssue(card){
  if(!card || !card.options || !card.options.length) return "missing";
  var n = card.options.length;
  if(n < 4 || n > 6) return "count";
  var sum = 0;
  for(var i = 0; i < n; i++) sum += String(card.options[i] || "").length;
  if(sum < 100 || sum > 200) return "length";
  if((card.evilCount || 0) !== 1) return "evil";
  return "";
}
function parseAnyOptCard(text){
  var card = parseOptCard(text) || parseSuotCard(text)
    || ((typeof parseOptionsCard === "function") ? parseOptionsCard(text) : null)
    || ((typeof parseRoleplayCard === "function") ? parseRoleplayCard(text) : null)
    || ((typeof parsePlainOptCard === "function") ? parsePlainOptCard(text) : null);
  /* scout6：选项卡进入渲染前再过一次真差异门；原文 full 保留，透视记录剔除原因。 */
  try{
    if(card && typeof RP_DIRECTOR !== "undefined" && RP_DIRECTOR && typeof RP_DIRECTOR.validateOptions === "function"){
      var checked = RP_DIRECTOR.validateOptions(card.options, {min:2});
      card.options = checked.options;
      card.optionValidation = checked;
      if(card.titles && card.titles.length > card.options.length) card.titles = card.titles.slice(0, card.options.length);
      if(card.options.length < 2) return null;
    }
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  return card;
}
/* 换一批的结果回灌：只替换同一条消息里的选项块，正文原样保留。
 * 解析失败/新块为空时原样返回，调用方据此按失败处理。 */
function optShuffleApplyContent(content, newFull){
  var block = String(newFull || "").trim();
  if(!block) return content;
  var oc = parseAnyOptCard(content);
  var body = oc ? String(content || "").replace(oc.full, "").trim() : String(content || "").trim();
  return body ? body + "\n\n" + block : block;
}
function optCardHTML(card, active, idx){
  var nums = ["壹","贰","叁","肆","伍","陆","柒","捌"];
  var btns = card.options.map(function(o, i){
    var tt = (card.titles && card.titles[i]) ? `<strong class="opttitle">${esc(card.titles[i])}</strong>` : "";
    var lab = `<span class="optmain">${tt}<span class="optbody">${esc(o)}</span></span>`;
    return active
      ? `<button class="optbtn" onclick="event.stopPropagation();pickOption(${jq(idx)},${jq(i)})"><span class="onum">${nums[i]||""}</span>${lab}</button>`
      : `<div class="optbtn off"><span class="onum">${nums[i]||""}</span>${lab}</div>`;
  }).join("");
  /* 换一批只在「当前决策点」的活动卡片上出现（历史卡片点了也接不上剧情）。
   * 生成中按钮保持禁用：重渲染时也按同一个锁状态画，防止连点。 */
  var busy = !!(typeof __optShuffleBusy !== "undefined" && __optShuffleBusy && __optShuffleBusy.idx === idx);
  var shuffle = active
    ? `<div class="optshuffle"><button class="opt-shuffle"${busy ? " disabled" : ""} onclick="event.stopPropagation();shuffleOpts(${jq(idx)},this)">${busy ? "换一批中…" : "\uD83C\uDFB2 换一批"}</button></div>`
    : "";
  return `<div class="optcard">`
    + (card.intro ? `<div class="optintro">${esc(card.intro)}</div>` : "")
    + btns
    + (card.tips ? `<div class="opttips">\uD83D\uDCA1 ${esc(card.tips)}</div>` : "")
    + shuffle
    + `</div>`;
}
/* 换一批（2026-12-13）：点一次重新生成一批选项。不是一次新的剧情回合：
 * 不调用 sendChatText、不推进剧情节点、不新增历史消息，只把同一条 AI 消息里的
 * 旧选项块换成新块。生成中全程锁住（按钮禁用 + __optShuffleBusy），失败恢复可重试。 */
let __optShuffleBusy = null;
window.shuffleOpts = async function(idx, btn){
  if(__optShuffleBusy) return;
  var k = "";
  try{ k = chatHistKey(); }catch(e){ return; }
  var h = null;
  try{ h = getHist(k); }catch(e){ rpToast("聊天记录读取失败，无法换一批"); return; }
  var m = h[idx];
  if(!m || m.role !== "assistant") return;
  var oc = parseAnyOptCard(m.content);
  if(!oc) return;
  var cfg = {};
  try{ cfg = getCfg() || {}; }catch(e){ cfg = {}; }
  if(!cfg.key || !cfg.base || !cfg.model){ llmNeedCfg("chat"); return; }
  var rcfg = {};
  try{ rcfg = getRpCfg() || {}; }catch(e){ rcfg = {}; }
  var mid = m.mid || m.id || "";
  var originalContent = String(m.content || "");
  var count = Math.min(6, Math.max(2, oc.options.length));
  var body = originalContent.replace(oc.full, "").trim();
  __optShuffleBusy = {key: k, mid: mid, idx: idx};
  if(btn){ btn.disabled = true; btn.textContent = "换一批中…"; }
  try{
    if(typeof RP_NET === "undefined" || !RP_NET.complete) throw new Error("RP_NET missing");
    var r = await RP_NET.complete(cfg,
      optShuffleMessages(body, count, rcfg.optMood || "none", oc.options, rcfg.optPack || "native", !!rcfg.optEvilAdult),
      Math.max(0.7, Number(rcfg.temperature) || 0.9), null,
      {maxTokens: 400, tag: "optshuffle", reasoningEffort: rcfg.reasoningEffort || ""});
    var nc = parseAnyOptCard(r);
    if(!nc) throw new Error("no option card");
    var h2 = getHist(k);
    var mm = null;
    for(var i = h2.length - 1; i >= 0; i--){
      var row = h2[i];
      if(!row) continue;
      if(mid ? (row.mid === mid || row.id === mid) : i === idx){ mm = row; break; }
    }
    if(!mm) throw new Error("message gone");
    /* The request is asynchronous: do not resurrect an option block after edit/delete
       changed this exact message while the model was generating. */
    if(String(mm.content || "") !== originalContent) throw new Error("message changed");
    mm.content = optShuffleApplyContent(mm.content, nc.full);
    saveHist(k, h2);
    /* 先释放锁再重绘：否则新卡片会按“生成中”画成禁用按钮，等 finally 清锁时
     * 那张新 DOM 已经错过重绘，按钮会永久停在「换一批中…」。 */
    __optShuffleBusy = null;
    /* 内容长度可能恰好不变，清掉渲染签名强制重绘 */
    try{ __chatRenderSig = null; }catch(e){ /* 非页面环境 */ }
    if(typeof chatHistKey === "function" && chatHistKey() === k) renderChat(true);
  }catch(e){
    rpToast("换一批失败，再点一次重试");
  }finally{
    __optShuffleBusy = null;
    try{
      if(btn && btn.isConnected !== false){ btn.disabled = false; btn.textContent = "\uD83C\uDFB2 换一批"; }
    }catch(e){ /* 按钮已被重渲染替换 */ }
  }
};

/* ============ P2: MVU varSchema -> 聊天页实时变量状态栏 ============
 * 数据源 RP_VARS + card.tavernStructure.varSchema；每次 renderChat 后刷新。
 * 只用 createElement/textContent（不把变量值拼进 innerHTML），无变量设置不出现。 */
function renderVarStatusBar(){
  try{
    const head = document.getElementById("chathead");
    let bar = document.getElementById("varstatus");
    if(!head || typeof CHAT === "undefined" || !CHAT || CHAT.mode === "group" || CHAT.mode === "traverse"){
      if(bar) bar.remove(); return;
    }
    if(typeof RP_VARS === "undefined" || !RP_VARS || typeof RP_VARS.statusBarModel !== "function"){
      if(bar) bar.remove(); return;
    }
    let card = null;
    try{ if(typeof RP !== "undefined" && RP.findCard) card = RP.findCard(CHAT.runId, CHAT.name); }catch(e){}
    if(!card){ try{ if(typeof RP_CARDIMPORT !== "undefined") card = RP_CARDIMPORT.find(CHAT.name); }catch(e){} }
    let scope = null;
    try{
      if(typeof RP_VARS.scopeFor === "function") scope = RP_VARS.scopeFor(card || {}, {runId:CHAT.runId, name:CHAT.name, chatMode:CHAT.mode});
      else scope = RP_VARS.scopeKey(CHAT.runId, CHAT.name);
    }catch(e){ scope = RP_VARS.scopeKey(CHAT.runId, CHAT.name); }
    const model = RP_VARS.statusBarModel(card || {}, scope, {runId:CHAT.runId, name:CHAT.name});
    if(!model || !model.visible){ if(bar) bar.remove(); return; }
    if(!bar){
      bar = document.createElement("div");
      bar.id = "varstatus"; bar.className = "simbar varstatus";
      bar.setAttribute("data-xfade", "");
      bar.title = "实时变量状态栏：点开查看全部变量与阶段";
      bar.addEventListener("click", function(){
        try{
          if(typeof openCardArchive === "function"){
            openCardArchive(CHAT.runId, CHAT.name);
            setTimeout(function(){
              try{
                const hs = document.querySelectorAll("h2.sec");
                for(let i=0;i<hs.length;i++){ if(/当前变量/.test(hs[i].textContent || "")){ hs[i].scrollIntoView({block:"start"}); break; } }
              }catch(e){}
            }, 350);
          }
        }catch(e){ console.warn("[fusheng]", e && e.message || e); }
      });
      const sim = document.getElementById("simbar");
      if(sim && sim.parentNode === head.parentNode) sim.parentNode.insertBefore(bar, sim.nextSibling);
      else head.parentNode.insertBefore(bar, head.nextSibling);
    }
    bar.style.display = (window.__barsVisible === false) ? "none" : "flex";
    while(bar.firstChild) bar.removeChild(bar.firstChild);
    const lab = document.createElement("span");
    lab.className = "siminfo"; lab.textContent = "📊 变量";
    bar.appendChild(lab);
    (model.items || []).forEach(function(it){
      const sp = document.createElement("span");
      sp.className = "simchip";
      let tx = String(it.label || it.path || "") + " " + String(it.valueText != null ? it.valueText : it.value);
      if(it.max != null) tx += "/" + it.max;
      if(it.stage) tx += " · " + it.stage;
      sp.textContent = tx;
      sp.title = String(it.path || "") + (it.max != null ? ("（0~" + it.max + "）") : "") + (it.stage ? (" · " + it.stage) : "");
      bar.appendChild(sp);
    });
    if(model.route && model.route.name){
      const r = document.createElement("span");
      r.className = "simchip";
      r.textContent = "路线 " + String(model.route.name) + (model.route.final ? " · 终局" : "");
      r.title = String(model.route.reason || "");
      bar.appendChild(r);
    }
  }catch(e){ console.warn("[fusheng]", e && e.message || e); }
}
