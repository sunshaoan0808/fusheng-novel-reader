/* 浮生 · app 分段 14：章节进度、情景预设、叙事视角/人称
 * v41 从 app.js 原样迁出（原 app.js 第 4337–4551 行，代码未改动）。经典脚本：顶层 function 仍是全局，
 * 顶层 const/let 进共享的全局词法作用域（其它脚本可按裸名访问，但不挂 window）。
 * 加载顺序见 index.html：js/app_*.js 按编号紧挨在 app.js 之前，顺序即原 app.js 内的先后。 */
/* ============ 章节进度：角色只知道所选章节之前的事 ============ */
function chapterKey(){
  try{
    if(CHAT.mode==="group") return "nd_chapter_group_" + CHAT.runId + "_" + (CHAT.members||[]).slice().sort().join("_");
    if(CHAT.mode==="traverse") return "nd_chapter_trav_" + CHAT.travId;
    return "nd_chapter_" + CHAT.runId + "_" + (CHAT.name||"");
  }catch(e){ return "nd_chapter_misc"; }
}
function getChapterIdx(){
  try{
    var v = localStorage.getItem(chapterKey());
    if(v === null) return -1;
    /* C1(chapter-polish 2026-12-18): 坏值(空串/"abc"/旧版残留)parseInt 出 NaN 会传染下游——
       cutPlot Math.max(0,NaN)=NaN → secs.slice(0,NaN)=[] → 原著大纲被滤光;
       聊天设置渲染"第NaN章"。非数字一律归 -1(默认章),对外语义不变 */
    var n = parseInt(v, 10);
    return isNaN(n) ? -1 : n;
  }catch(e){ return -1; }
}
function setChapterIdx(i){
  try{
    /* 2026-12-16: -1=默认(按第1章防剧透, 删键); -2=全书综合(显式存 -2); >=0=锁到该章 */
    if(i === -1) localStorage.removeItem(chapterKey());
    else localStorage.setItem(chapterKey(), String(i));
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  updateChapterBadge();
}
function getSections(){
  try{
    var run = (window.__DATA__.runs || {})[CHAT.runId] || {};
    return run.sections || [];
  }catch(e){ return []; }
}
function updateChapterBadge(){
  try{
    var idx = getChapterIdx();
    var secs = getSections();
    var label = idx === -2 ? "全书" : (idx >= 0 && secs[idx] ? ("第" + (idx+1) + "章") : "");
    ["chapter_badge"].forEach(function(id){
      var el = document.getElementById(id);
      if(el) el.textContent = label;
    });
    /* 顶栏徽标 */
    var hb = document.getElementById("chapter_hbadge");
    if(hb){
      if(label){
        hb.style.display = "";
        hb.textContent = "📖 " + label;
        hb.title = (idx >= 0 && secs[idx]) ? (secs[idx].title || "") : "拥有完整原著知识";
      }else hb.style.display = "none";
    }
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
}
 /* 章节入口 HTML (B9): 导入卡/custom 卡在 __DATA__.runs 里没有 run, getSections() 恒空 ——
    抽屉里就不该留一个必点空的入口(徽章 #chapter_badge 随按钮一起消失)。
    getSections 本体不动(无 run 就是无章节), 这里只判"这个作品有没有章节可展示"。 */
 function chapterEntryHTML(withBadge){
   if(!getSections().length) return "";
   return `<button class="ditem" onclick="toggleDrawer(false);chapterPicker()">${icon("bookmark")} 章节进度` +
     (withBadge ? `<span id="chapter_badge" style="margin-left:auto;font-size:calc(11px * var(--fs));color:var(--gold)"></span>` : "") +
     `</button>`;
 }
 window.chapterPicker = ()=>{
   var secs = getSections();
   if(!secs.length){ return; } /* 无章节: 入口已隐藏(B9), 静默返回, 不再弹误导 toast */
  var cur = getChapterIdx();
  var v = document.getElementById("view");
  var html = `<button class="back" onclick="showChat()">${icon("back")} 返回聊天</button>
    <h2 class="sec">📖 章节进度</h2>
    <div style="font-size:calc(12px * var(--fs));color:var(--ink-faint);margin-bottom:12px;line-height:1.8">
      选择后，角色只知道该章节及之前发生的事，对之后剧情一无所知。<br>
      不选（默认）= 按第 1 章防剧透；选"全书综合（无限制）"则角色拥有完整原著知识。<br>
      有人生阶段数据的角色（如林远），阶段会随章节自动切换；在聊天设置里手动选段可锁定，不再跟随。
    </div>
    <div class="card" style="padding:6px;display:grid;gap:6px">
      <button class="ditem" onclick="setChapterIdx(-1);chapterPicker()" style="width:100%">
        ${icon("bookmark")} 默认（按第 1 章防剧透） ${cur === -1 ? '<span style="margin-left:auto;color:var(--gold)">✓</span>' : ""}
      </button>
      <button class="ditem" onclick="setChapterIdx(-2);chapterPicker()" style="width:100%">
        ${icon("bookmark")} 全书综合（无限制） ${cur === -2 ? '<span style="margin-left:auto;color:var(--gold)">✓</span>' : ""}
      </button>
    </div>
    <div style="display:grid;gap:8px;margin-top:8px">` +
    secs.map(function(s, i){
      var active = i === cur;
      return `<div class="card card--tap${active?"":""}" onclick="setChapterIdx(${jq(i)});chapterPicker()"
        style="cursor:pointer;${active?"border-color:var(--gold-deep);background:var(--gold-a08)":""}">
        <div style="display:flex;align-items:center;gap:8px">
          <span style="font-size:calc(12px * var(--fs));color:var(--gold);white-space:nowrap">第${i+1}章</span>
          <span style="font-size:calc(14px * var(--fs));flex:1">${esc(s.title||("章节"+(i+1)))}</span>
          ${active?'<span style="color:var(--gold)">✓</span>':""}
        </div>
        ${s.summary?`<div style="font-size:calc(11px * var(--fs));color:var(--ink-faint);margin-top:4px;line-height:1.6">${esc(s.summary.slice(0,120))}${s.summary.length>120?"…":""}</div>`:""}
      </div>`;
    }).join("") + `</div><div style="height:40px"></div>`;
  /* 保存返回动作 */
  /* v41: __backAction 是脚本顶层 let（不挂 window），以前写 window.__backAction 落到另一个属性上，
     系统返回键仍执行上一页的旧动作。改为直接读写词法绑定。 */
  window.__chapterBack = __backAction;
  /* 返回目标是聊天页：不能写 setTab("chat")——setTab 是 run 详情页签函数，
     无条件读 RUN.novel，从聊天直达本页时 RUN 为 null 会抛错且 showChat 被中断
     （2026-11-28 猴子遍历抓到：章节进度页「返回聊天」点了没反应） */
  __backAction = ()=>{ showChat(); };
  document.body.classList.remove("chatmode","immersive"); /* P2-1: 切页同时清 immersive, 不留残 */
  v.innerHTML = html;
  window.scrollTo(0,0);
};
window.plotEditor = async ()=>{
/* PF-1: char_plots.js 已从首屏 script 挪走，进编辑器前按需拉一次（单飞幂等），
 * 否则「恢复原著大纲」会拿到空串。 */
if(typeof window.CHAR_PLOTS === "undefined" && typeof RP_LAZY !== "undefined" && RP_LAZY.ensureData){
  try{ await RP_LAZY.ensureData("char_plots"); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
}
__backAction = ()=>plotGoBack();
document.body.classList.remove("chatmode","immersive"); /* P2-1: 切页同时清 immersive, 不留残 */
const label = CHAT.mode==="group" ? ("群聊 · " + (CHAT.members||[]).join("、")) : (CHAT.name||"");
const cur = activePlotOutline();
const bundled = bundledPlot();
const hasBundled = !!bundled;
titleEl.innerHTML = icon("book-open")+" 剧情线"; subEl.textContent = label + " · 原著剧情大纲，读者可自行编辑";
view.innerHTML = `<button class="back" onclick="plotGoBack()">${icon("back")} 返回</button>
<div class="field"><label>原著剧情大纲${hasBundled?"（来自蒸馏管线）":""}</label>
<textarea id="p_outline" oninput="tokCount('p_outline','p_tok')" style="width:100%;min-height:300px;background:var(--bg2);border:1px solid var(--line);color:var(--ink);border-radius:8px;padding:10px">${esc(cur)}</textarea><div class="tokline" id="p_tok"></div></div>
${hasBundled?"":`<div class="hint">暂无该角色的原著大纲数据，可自行编写。</div>`}
<div class="btnrow"><button class="btn" onclick="plotSave()">保存大纲</button>
${hasBundled&&cur!==bundled?`<button class="btn ghost" onclick="plotRestore()">↺ 恢复原著大纲</button>`:""}
${cur?`<button class="btn danger" onclick="plotClearOutline()">清空</button>`:""}</div>`;
tokCount("p_outline","p_tok");
window.scrollTo(0,0);
};
window.plotGoBack = ()=>{ showChat(); };
window.plotSave = ()=>{
const g = $("#p_outline").value.trim();
const pg = getPlot()||{};
pg.outline = g; pg.updatedAt = Date.now();
savePlot(pg);
/* C4(chapter-polish 2026-12-18): 真 savePlot(app_plotline.js:10)吞异常只 toast、无返回值,
   旧版配额满/存储被禁时仍无条件 plotGoBack——编辑页随 showChat 重建,
   用户刚写的大纲连同 textarea 一起销毁。写后回读校验: outline 与输入不符就留在
   编辑页(草稿保住, savePlot 已报失败); 回读本身也纳入守卫 */
let ok = false;
try{ const chk = getPlot(); ok = !!chk && String(chk.outline) === g; }catch(e){ console.warn('[fusheng]', e && e.message || e); }
if(!ok) return;
plotGoBack();
};
window.plotRestore = ()=>{
const pg = getPlot()||{};
pg.outline = bundledPlot(); pg.updatedAt = Date.now();
savePlot(pg); plotEditor();
};
window.plotClearOutline = async ()=>{
if(!(await uiConfirm("清空大纲", "清空当前剧情大纲？", "清空"))) return;
/* C2(chapter-polish): 合并写回,与 plotSave/plotRestore 同款。
   原整对象覆盖会把存档恢复(app_saves)灌入的 plot 其它字段一并抹掉 */
const pg = getPlot()||{};
pg.outline = ""; pg.updatedAt = Date.now();
savePlot(pg); plotEditor();
};
/* ============ 情景预设 (对标星野: 哄睡/专属时光; 点选后成为本轮+后续的情景模式) ============ */
const SCENARIOS = [
{id:"sleep", icon:"moon", name:"哄睡", starter:"夜深了，哄我睡觉吧。",
 instr:"【情景：哄睡】现在是深夜，用户想听你哄睡。用温柔、缓慢的语气，像讲睡前故事一样哄 TA 入睡；可以讲一小段温柔的故事、哼摇篮曲式的呓语；回复不要太长，氛围安静轻柔。"},
{id:"moment", icon:"flame", name:"专属时光", starter:"今晚只属于我们两个人。",
 instr:"【情景：专属时光】营造只属于你们两人的静谧时光：感官描写细腻、节奏放慢，专注彼此，不要引入第三个人或外部事件打扰。"},
{id:"tea", icon:"coffee", name:"茶馆闲聊", starter:"在茶馆偶遇你，坐下来聊会儿天吧。",
 instr:"【情景：茶馆闲聊】轻松日常的闲聊氛围，像老友在茶馆偶遇：话题随意、语气松弛，可以聊见闻、打趣，不要搞宏大叙事。"},
{id:"rain", icon:"ws_rain", name:"雨夜谈心", starter:"外面下着雨，陪我说说话。",
 instr:"【情景：雨夜谈心】雨夜氛围：情绪浓郁、适合谈心。多写环境和心境的呼应，引导用户说出心里话，语气真诚。"},
];
function scenarioInstr(){
if(!CHAT.scenario) return "";
const s = SCENARIOS.find(x=>x.id===CHAT.scenario);
return s ? s.instr : "";
}
function renderScenChips(){
const el = $("#scenbar");
if(!el) return;
/* 输入框聚焦时不重建, 避免打字被打断 */
const ae = document.activeElement;
if(ae && ae.id === "scenetext" && el.contains(ae)) return;
el.innerHTML = `<div class="scenrow" data-xfade>` + SCENARIOS.map(s=>
`<button class="scenchip ${CHAT.scenario===s.id?"on":""}" onclick="toggleScenario('${jq(s.id)}')">${icon(s.icon,14)}${s.name}</button>`).join("")
+ (CHAT.scenario ? `<button class="scenchip off" onclick="toggleScenario('')">✕</button>` : "")
+ `</div>`
+ `<label class="scenlabel" for="scenetext">场景设定（可选，帮 AI 对齐画面）</label>`
+ `<input id="scenetext" class="scenetext" maxlength="160" placeholder="比如：夜里的大观园，黛玉着月白衣裳，正和宝玉说话" value="${esc(getSceneText())}" oninput="setSceneText(this.value)" title="场景设定（可选，160 字内）：写清地点、着装、正在做的事，AI 会优先按这个画面来演">`;
}
/* S-7 高权重场景 (对标 Kindroid current_scene): 160 字符内, 按聊天存 */
function sceneKey(){ try{ return "nd_scene_" + chatHistKey(); }catch(e){ return "nd_scene_misc"; } }
/* v37 性能: 场景文本先写内存，落盘防抖 400ms——原先每个按键都同步 setItem。
 * 读取优先内存值，保证"刚输入就发送"也能带上最新内容。 */
const __sceneMem = {};   /* sceneKey -> 最新文本（按会话隔离，防止切角色串值） */
function getSceneText(){ const k = sceneKey(); if(__sceneMem[k] != null) return __sceneMem[k]; try{ return localStorage.getItem(k) || ""; }catch(e){ return ""; } }
/* 只合并同一会话的输入，切换会话不撤销前一个键的写入。 */
const __sceneTimers = new Map();
function __sceneSave(k, s){
  if(__sceneTimers.has(k)) clearTimeout(__sceneTimers.get(k));
  __sceneTimers.set(k, setTimeout(()=>{
    __sceneTimers.delete(k);
    try{ localStorage.setItem(k, s); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  }, 400));
}
function setSceneText(v){ const k = sceneKey(); __sceneMem[k] = String(v == null ? "" : v).slice(0, 160); __sceneSave(k, __sceneMem[k]); }
window.toggleScenario = (id)=>{
if(!id || CHAT.scenario===id){ CHAT.scenario = null; renderScenChips(); return; }
CHAT.scenario = id;
const s = SCENARIOS.find(x=>x.id===id);
renderScenChips();
if(s && s.starter){
const inp = $("#chat_in");
if(inp){ inp.value = s.starter; sendChat(); }
}
};
window.clearChat = async ()=>{
const label = CHAT.mode==="group" ? "这个群聊" : CHAT.name;
/* Tier2 #16: 星野 "设置·重启对话会清空记忆和关系，从头来过" — 明确告知后果 */
if(!(await uiConfirm("清空聊天记录", `清空和${esc(label)}的聊天记录？<br>会清空记忆和关系，从头来过。`, "清空"))) return;
const hk = chatHistKey();
/* P0-13: 清空与在飞流互斥，作废旧轮，防止旧流迟到把「（已停止生成）」/旧历史写回 */
try{ if(typeof cancelInFlightForMutation === "function") cancelInFlightForMutation(); else if(typeof abortStreaming === "function") abortStreaming(); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
if(CHAT.mode === "group" && typeof RP_GROUP_HOST !== "undefined"){
  try{ RP_GROUP_HOST.stop(hk, "聊天记录已清空"); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
}
/* C3(chapter-polish): removeItem 在隐私模式/禁用存储下会抛;原裸调用把整条清理链炸断
   （确认框已答应"清空",RP_MEM 和 IDB 却没清）。与下面 RP_STORE 删除同款容错 */
try{ localStorage.removeItem(hk); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
/* 大历史可能已搬进 IDB/文件层（MEM 镜像也要清，否则清完还显示旧记录） */
try{ if(typeof RP_STORE!=="undefined" && RP_STORE.removeItemAsync){ RP_STORE.removeItemAsync(hk).catch(()=>{}); } }catch(e){ console.warn('[fusheng]', e && e.message || e); }
if(CHAT.mode==="single") RP_MEM.clear(CHAT.runId, CHAT.name);
renderChat();
};
/* ============ 叙事视角/人称 (默认: 玩家主视角+第二人称; 按会话持久化) ============ */
const POVS = [
{id:"player", icon:"user", name:"以我为主", desc:"镜头跟随玩家"},
{id:"char", icon:"masks", name:"以角色为主", desc:"深入角色内心"},
];
const PERSONS = [
{id:"second", icon:"你", name:"第二人称"},
{id:"first", icon:"我", name:"第一人称"},
{id:"third", icon:"他", name:"第三人称"},
];
const povStoreKey = ()=> `nd_pov_${CHAT.runId}_${CHAT.mode==="group"?"__group":CHAT.name}`;
function loadPov(){
let o = {};
try{ o = JSON.parse(localStorage.getItem(povStoreKey())) || {}; }catch(e){ console.warn('[fusheng]', e && e.message || e); }
/* C6(chapter-polish 2026-12-18): 旧版把存储里的非法字段直接透传——app_plotline.js:310/327/1172
   用 `CHAT.pov || "player"` 兼容空缺但兼容不了垃圾值,未知视角/人称原样进 prompt;
   且设置页两排 chip 全不亮,用户看着"没选"实际存着坏值(状态不一致)。
   白名单归一:非法回落默认,与缺键时的默认语义完全一致,合法值行为不变 */
CHAT.pov = POVS.some(p=>p.id===o.pov) ? o.pov : "player";
CHAT.person = PERSONS.some(p=>p.id===o.person) ? o.person : "second";
}
function savePov(){
try{ localStorage.setItem(povStoreKey(), JSON.stringify({pov: CHAT.pov||"player", person: CHAT.person||"second"})); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
}
function povChipsHTML(){
const pov = CHAT.pov || "player", person = CHAT.person || "second";
return `<div class="povsec"><div class="povlabel">${icon("eye",16)} 视角 · 故事围绕谁展开</div><div class="povrow">`
+ POVS.map(p=>`<button class="povchip ${pov===p.id?"on":""}" title="${p.desc}" onclick="setPov('${jq(p.id)}')">${icon(p.icon,14)}${p.name}</button>`).join("")
+ `</div><div class="povlabel">${icon("user",16)} 人称 · AI 怎么称呼你和 TA</div><div class="povrow">`
+ PERSONS.map(p=>`<button class="povchip ${person===p.id?"on":""}" onclick="setPerson('${jq(p.id)}')">${p.icon}·${p.name}</button>`).join("")
+ `</div></div>`;
}
window.setPov = (id)=>{ CHAT.pov = id; savePov(); toggleDrawer(false); showChat(); };
window.setPerson = (id)=>{ CHAT.person = id; savePov(); toggleDrawer(false); showChat(); };
