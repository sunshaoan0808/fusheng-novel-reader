/* 浮生 · app 分段 08：发现页/选人页 helpers、卡集、聊天外壳（退出/抽屉开合/滚动跟随/顶栏隐藏/导出）
 * v41 从 app.js 原样迁出（原 app.js 第 2096–2433 行，代码未改动）。经典脚本：顶层 function 仍是全局，
 * 顶层 const/let 进共享的全局词法作用域（其它脚本可按裸名访问，但不挂 window）。
 * 加载顺序见 index.html：js/app_*.js 按编号紧挨在 app.js 之前，顺序即原 app.js 内的先后。 */
/* ---- P1 发现页 helpers ---- */
function shuffle(a){ for(let i=a.length-1;i>0;i--){ const j=Math.floor(Math.random()*(i+1)); const t=a[i]; a[i]=a[j]; a[j]=t; } return a; }
/* P2 专辑轨道（发现页）：专辑横滑 + 新建/导入 */
/* A1(2026-12-19 打磨): 坏数据防御。nd_albums_v1 里的专辑可能缺 cards/为 null/含
 * null 条目（旧版残留、写入中断、手改），直取 a.cards.length / cards[0].name /
 * cards.map 会 TypeError 崩掉整页渲染。渲染路径一律过 acards() 取干净数组;
 * 只防崩不改盘——坏条目不反写 localStorage（数据修复不属本层职责）。 */
function acards(a){
const cs = a && a.cards;
if(!Array.isArray(cs)) return [];
return cs.filter(c=>c && typeof c === "object");
}
function albumRailHTML(){
let albums = [];
try{ albums = RP_ALBUM.list(); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
const fileIn = `<input type="file" id="albumFile" accept=".json" style="display:none" onchange="albumImportFile(this)">`;
if(!albums.length){
return `<div class="album-compact"><span class="album-compact-t">${icon("books",14)} 我的专辑</span>`
+ `<span class="album-compact-acts"><button type="button" class="btn ghost sm" onclick="albumCreate()">＋新建</button>`
+ `<button type="button" class="btn ghost sm" onclick="document.getElementById('albumFile').click()">导入</button></span></div>` + fileIn;
}
let h = `<h2 class="sec">${icon("books",15)} 我的专辑 <button class="btn ghost sm" style="margin-left:4px" onclick="albumCreate()">＋新建</button>`
+ `<button class="btn ghost sm" style="margin-left:4px" onclick="document.getElementById('albumFile').click()">导入</button></h2>`;
h += fileIn;
h += `<div class="rail" data-xfade>`;
h += albums.map(a=>{
const cards = acards(a);
const cover = cards.length ? esc(String(cards[0].name || "?")[0]) : icon("books", 20);
return `<div class="railcard" onclick="albumPage('${jq(a.id)}')">`
+ `<div class="avatar">${cover}</div><div class="rn">${esc(a.name)}</div>`
+ `<div class="rk">${cards.length} 张</div></div>`;
}).join("");
h += `<div class="railcard" onclick="albumCreate()"><div class="avatar">＋</div><div class="rn">新建专辑</div><div class="rk">&nbsp;</div></div>`;
return h + `</div>`;
}
window.albumCreate = async ()=>{
const name = await uiPrompt("新建专辑", "给专辑起个名字", "");
if(name == null) return;
let alb = null;
/* A2(2026-12-19 打磨): 旧版 create 抛错(如存储被禁/配额爆)直接静默 return,
 * 用户点了「＋新建」无任何反应; create 返回空时 alb.id 又二次 TypeError。
 * 失败必须可见: 统一 toast + 早退。 */
try{ alb = RP_ALBUM.create(name); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
if(!alb || !alb.id){
try{ rpToast("新建专辑失败：本地存储不可用"); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
return;
}
albumPage(alb.id);
};
window.albumPage = (id)=>{
__backAction = ()=>showChatPicker();
document.body.classList.remove("chatmode","immersive"); /* P2-1: 切页同时清 immersive, 不留残 */
let alb = null;
try{ alb = RP_ALBUM.get(id); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
if(!alb){ showChatPicker(); return; }
/* A4(2026-12-19 打磨): 同页重渲滚动保持——改名/导出后重进同页不再弹回顶部;
 * 换专辑(键变)仍视同首次进入归零。复用 app_core 的 __scrollKeep* 机制,
 * 与 showChatPicker("picker") 的页键互斥, 天然不误保。 */
const __kp = __scrollKeepBegin("album:" + id);
const cards = acards(alb);
titleEl.textContent = alb.name;
subEl.textContent = `共 ${cards.length} 张卡 · 纯本地`;
let grid = "";
if(cards.length){
grid = `<div class="chargrid">` + cards.map(c=>{
let sum = "";
try{ sum = charSumFor(c.runId, c.name) || ""; }catch(e){ console.warn('[fusheng]', e && e.message || e); }
return charCardHTML({name: c.name, tag: c.novel || "", img: charImg(c.novel, c.name), sum: sum,
oncard: `chatWith('${jq(c.runId)}','${jq(c.name)}')`,
ops: `<button class="go" onclick="event.stopPropagation();chatWith('${jq(c.runId)}','${jq(c.name)}')">开聊</button>`
+ `<button onclick="event.stopPropagation();chatWithScene('${jq(c.runId)}','${jq(c.name)}')">入戏</button>`
+ `<button onclick="event.stopPropagation();albumRemoveCard('${jq(id)}','${jq(c.runId)}','${jq(c.name)}')">移除</button>`});
}).join("") + `</div>`;
}else{
grid = `<div class="empty">还没有卡，点「加卡」装满它</div>`;
}
view.innerHTML = `<button class="back" onclick="showChatPicker()">${icon("back")} 返回发现</button>`
+ `<div class="btnrow"><button class="btn" onclick="albumPick('${jq(id)}')">＋ 加卡</button>`
+ `<button class="btn ghost" onclick="albumExport('${jq(id)}')">导出</button>`
+ `<button class="btn ghost" onclick="albumRename('${jq(id)}')">改名</button>`
+ `<button class="btn danger" onclick="albumDel('${jq(id)}')">删除</button></div>`
+ grid + `<div style="height:40px"></div>`;
try{ __scrollKeepEnd(__kp); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
};
window.albumPick = (id)=>{
__backAction = ()=>albumPage(id);
document.body.classList.remove("chatmode","immersive"); /* P2-1: 切页同时清 immersive, 不留残 */
let alb = null;
try{ alb = RP_ALBUM.get(id); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
if(!alb){ showChatPicker(); return; }
/* A4: 加卡页同样同页重渲保持(albumAdd 加完卡重渲不再弹顶); 与专辑页键分离,
 * 专辑页→加卡页互视为首次进入归零。 */
const __kp = __scrollKeepBegin("pick:" + id);
titleEl.textContent = "加卡到专辑"; subEl.textContent = `「${alb.name}」· 点 ＋ 加入`;
const cs = allChars();
const inMap = {};
acards(alb).forEach(c=>{ inMap[c.runId + "|" + c.name] = 1; });
view.innerHTML = `<button class="back" onclick="albumPage('${jq(id)}')">${icon("back")} 返回专辑</button>`
+ `<div class="chargrid">` + cs.map(c=>{
const has = inMap[c.runId + "|" + c.name];
let sum = "";
try{ sum = charSumFor(c.runId, c.name) || "点我直接开聊"; }catch(e){ console.warn('[fusheng]', e && e.message || e); }
return charCardHTML({name: c.name, tag: c.novel, img: charImg(c.novel, c.name),
sum: has ? "已在专辑中" : sum,
oncard: has ? "" : `albumAdd('${jq(id)}','${jq(c.runId)}','${jq(c.name)}')`,
ops: has ? `<button disabled>已加入</button>`
: `<button class="go" onclick="event.stopPropagation();albumAdd('${jq(id)}','${jq(c.runId)}','${jq(c.name)}')">＋ 加入</button>`});
}).join("") + `</div><div style="height:40px"></div>`;
try{ __scrollKeepEnd(__kp); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
};
window.albumAdd = (id, runId, name)=>{
let ok = false, failed = false;
/* A6/A7(2026-12-19 打磨): 旧版把「抛错」和「重复卡」混成 ok=false 一律报
 * 「已经在专辑里了」, 状态误报; 且 addCard 返回 true 只代表内存加成功,
 * setItem 抛错被 album 层吞掉(配额)时 toast 谎报「已加入」。失败路径逐一
 * 验盘, toast 与落盘事实一致。 */
try{ ok = RP_ALBUM.addCard(id, runId, name); }catch(e){ failed = true; console.warn('[fusheng]', e && e.message || e); }
if(ok == null) failed = true;
if(!failed){
try{
const chk = RP_ALBUM.get(id);
if(!(chk && acards(chk).some(c=>c.runId===runId && c.name===name))) failed = true;
}catch(e){ failed = true; console.warn('[fusheng]', e && e.message || e); }
}
try{ rpToast(failed ? "加卡失败：本地存储不可用" : (ok ? `已加入专辑` : `已经在专辑里了`)); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
if(!failed) albumPick(id);
};
function albumCommit(action){
try{ if(action()) return true; }catch(e){ console.warn('[album]',e); }
rpToast('专辑更新失败，请检查本地存储');
return false;
}
window.albumRemoveCard = (id, runId, name)=>{
if(!albumCommit(()=>RP_ALBUM.removeCard(id, runId, name))) return;
albumPage(id);
};
window.albumRename = async (id)=>{
let alb = null;
try{ alb = RP_ALBUM.get(id); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
if(!alb) return;
const name = await uiPrompt("重命名专辑", "专辑新名字", alb.name);
if(name == null) return;
if(!albumCommit(()=>RP_ALBUM.rename(id, name))) return;
albumPage(id);
};
window.albumDel = async (id)=>{
if(!(await uiConfirm("删除专辑", "删除这个专辑？（卡片本身不受影响）", "删除"))) return;
if(!albumCommit(()=>RP_ALBUM.remove(id))) return;
showChatPicker();
};
window.albumExport = (id)=>{
let data = null, alb = null;
try{ alb = RP_ALBUM.get(id); data = RP_ALBUM.exportData(id); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
/* A5(2026-12-19 打磨): get/exportData 抛错(坏 cards)时旧版静默 return, 点「导出」毫无反应。失败必须可见。 */
if(!data){ try{ rpToast("导出失败：专辑数据不可读"); }catch(e){ console.warn("[fusheng]", e && e.message || e); } return; }
downloadJson(`专辑-${alb.name}.json`, data);
try{ rpToast("专辑已导出"); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
};
window.albumImportFile = (input)=>{
const f = input.files && input.files[0];
if(!f) return;
const rd = new FileReader();
/* A3(2026-12-19 打磨): 旧版只挂 onload。文件读盘失败(权限/拔盘/坏文件)时
 * onload 永不触发——无提示、input.value 不复位, 同一文件重选不再触发
 * change, 导入入口直接死掉。补 onerror: 提示 + 复位。 */
rd.onerror = ()=>{
try{ rpToast("导入失败：无法读取文件"); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
try{ input.value = ""; }catch(e){ console.warn('[fusheng]', e && e.message || e); }
};
rd.onload = ()=>{
try{
const obj = JSON.parse(rd.result);
const r = RP_ALBUM.importData(obj);
/* A7(2026-12-19 打磨): 配额场景 importData 的落盘会被 album 层静默吞掉,
 * 旧版照样弹「已导入」——验盘后再定 toast。 */
let landed = false;
try{ landed = !!RP_ALBUM.get(r.albumId); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
try{ rpToast(landed ? `已导入专辑，收录 ${r.added} 张卡${r.skipped ? `（${r.skipped} 张跳过）` : ""}` : "导入失败：本地存储写入失败"); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
}catch(e){ rpToast("导入失败：不是有效的专辑文件"); }
input.value = "";
showChatPicker();
};
rd.readAsText(f);
};
/* 最近玩过：按最后活跃时间倒序，只取开过局的 */
function recentPlayed(cs, n){
try{
return cs.map(c=>{ let st = null; try{ st = RP_STATS.get(c.runId, c.name); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
return {c:c, last:(st && st.last) || 0, s:(st && st.s) || 0}; })
.filter(x=>x.s > 0).sort((a,b)=>b.last - a.last).slice(0, n || 8).map(x=>x.c);
}catch(e){ return []; }
}
/* 横滑轨道 */
function railHTML(title, cs){
return `<h2 class="sec">${title}</h2><div class="rail" data-xfade>` + cs.map(c=>{
return `<div class="railcard" onclick="chatWith('${jq(c.runId)}','${jq(c.name)}')">`
+ avatarHTML(c.runId, c.name)
+ `<div class="rn">${esc(c.name)}</div>`
+ `<div class="rk">${esc(c.novel || "")}</div></div>`;
}).join("") + `</div>`;
}
/* 角色标签（复用落地页 cardTags）：导入卡 novel/tags + role_tags */
function charTagsOf(runId, name){
try{
const card = (typeof RP !== "undefined" && RP.findCard) ? RP.findCard(runId, name) : null;
if(card) return cardTags(card);
}catch(e){ console.warn('[fusheng]', e && e.message || e); }
return [];
}
function tagCountsOf(cs){
const m = {};
cs.forEach(c=>{ charTagsOf(c.runId, c.name).forEach(t=>{ m[t] = (m[t] || 0) + 1; }); });
return Object.keys(m).map(k=>({tag:k, n:m[k]})).sort((a,b)=>b.n - a.n).slice(0, 12);
}
function chipsHTML(counts, active, total){
let h = `<div class="chiprow" data-xfade><button class="pickchip${!active ? " on" : ""}" onclick="pickTag('')">全部 ${total}</button>`;
counts.forEach(x=>{
h += `<button class="pickchip${active === x.tag ? " on" : ""}" onclick="pickTag('${jq(x.tag)}')">${esc(x.tag)} <span class="n">${x.n}</span></button>`;
});
return h + `</div>`;
}
window.PICKER_TAG = "";
window.pickTag = (t)=>{ window.PICKER_TAG = (window.PICKER_TAG === t ? "" : t); showChatPicker(); };
window.exitChat = ()=>{
/* 与 switchChat 同口径：退出前先停在飞的流。否则旧流在后台继续烧 token，
 * 且 STREAMING 残留会让重进任何聊天都看到假「生成中」并锁住输入框。 */
if(typeof abortStreaming === "function") abortStreaming();
if(typeof CHAT !== "undefined" && CHAT.mode === "group" && typeof RP_GROUP_HOST !== "undefined"){
  try{ RP_GROUP_HOST.stop(chatHistKey(), "离开群聊"); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
}
/* 大改1: 退聊天停位置采样器，别让它退到书架后继续空转 */
if(typeof stopBarSampler === "function") stopBarSampler();
SEARCH.active=false; SEARCH.q=""; SEARCH.hits=[]; SEARCH.cur=-1; showChatPicker(); };
window.exitChatTo = (n)=>{ if(typeof stopBarSampler === "function") stopBarSampler(); document.body.classList.remove("chatmode","immersive"); setNav(n); };
window.toggleDrawer = (on)=>{
document.getElementById("drawer").classList.toggle("on", !!on);
document.getElementById("scrim").classList.toggle("on", !!on);
};
/* 聊天是否在底部附近: 流式/打字机/重渲染只在用户本来就看底部时才跟随,
   用户上滑看历史时不强制拽回底部, 避免持续抖动 */
function chatNearBottom(px){
const l = document.getElementById("chatlog");
if(!l) return true;
return (l.scrollHeight - l.scrollTop - l.clientHeight) < (px || 140);
}
/* P2-1: 程序化滚动抑制 —— 流式 token / 打字机 / renderChat 的 scrollTop 赋值会触发
   #chatlog 的 scroll 监听，与用户滚动无法区分，刚呼出的栏会被立刻藏回去。
   程序滚动前 markProgScroll() 打标记，120ms 抑制窗口内的 scroll 不触发隐藏。 */
let __progScrollAt = 0;
function markProgScroll(){ __progScrollAt = Date.now(); }
/* 位置采样器（2026-12-04 四报定版）：呼出闸不再信 scroll 事件时间戳——真机
 * WebView 在惯性滚动时把 scroll 事件节流/合并，手指落下止滑时「最近一次 scroll
 * 事件」可以陈旧数百 ms，事件戳闸在真机必然失灵（无头不节流，所以历次测试全绿、
 * 真机一直闪）。改为聊天存活期间每 100ms 直接读 #chatlog.scrollTop：值变了就把
 * __barsLastMoveAt 记成现在。采样不依赖任何事件，真机把 scroll 事件吞干净也漏
 * 不过——这是构造性保证，不依赖事件投递的时序运气。开销克制：只在 body.chatmode
 * 且 #chatlog 在场时读一个数；页面隐藏时跳过（回来后首个 tick 会把隐藏期间的
 * 位移记成「刚刚动过」，是保守方向）。单例：window.__barSamplerOn 防多次
 * attachHeadHide 叠加。scroll 监听里也会顺手更新 __barsLastMoveAt（事件到了
 * 就是更早的信号，但闸的有效性只建立在采样这一路上）。 */
let barLastMoveAt = 0, __barSampledST = null;
function __barSamplerTick(){
  try{
    if(document.hidden) return;
    const l = document.getElementById("chatlog");
    if(!l || !document.body || !document.body.classList || !document.body.classList.contains("chatmode")){
      /* 大改1(2026-12-12): 离开聊天/日志不在场时把采样器本身停掉。旧版只把
       * __barSampledST 清空、100ms 定时器永远转，退到书架/设置后仍在空跑。 */
      __barSampledST = null; stopBarSampler(); return;
    }
    /* 转场治理（移植自主仓 feat/chat-transition-work）：进场首帧前 #chatlog 为空，
     * 此时读 scrollTop 会强制整页同步布局（CPU x6 实测 ~300ms）；空日志无可采样，跳过。 */
    if(l.children && l.children.length === 0) return;
    const st = l.scrollTop;
    if(__barSampledST === null){ __barSampledST = st; return; }
    if(st !== __barSampledST){ __barSampledST = st; barLastMoveAt = Date.now(); }
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
}
function ensureBarSampler(){
  try{
    if(window.__barSamplerOn || typeof setInterval !== "function") return;
    window.__barSamplerOn = true;
    window.__barSamplerId = setInterval(__barSamplerTick, 100);
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
}
/* 大改1: 采样器可停可续。退出聊天/切页时调用；再进聊天由 attachHeadHide 重开。 */
function stopBarSampler(){
  try{
    if(window.__barSamplerId && typeof clearInterval === "function") clearInterval(window.__barSamplerId);
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  window.__barSamplerId = 0;
  window.__barSamplerOn = false;
  __barSampledST = null;
}
window.__barSamplerStop = stopBarSampler;
window.__barsLastMoveAt = ()=>barLastMoveAt;
/* ===== 大改1: 沉浸显隐的同步 padding 补偿 =====
 * 栏位仍用 display 切换（既有单测/e2e/外部钩子的契约），但切换会让文档流少掉
 * 顶/底栏占位，#chatlog 长高、正文锚点跳一格。这里在「真实塌陷发生的同一帧」把
 * 被移除的流高度（含 margin）折算成 #chatlog 的 --imm-pad-top/bottom，内容盒的
 * 位置与高度完全不变 —— 等价于阅读器 .rd-bar 的浮层，但不改 DOM 结构。
 * 栏位 CSS 加了 transition-behavior:allow-discrete 时，display:none 会等 180ms
 * 淡出后才真正塌陷，所以补偿也推迟到那一刻；不支持 allow-discrete / 减动效时
 * 立即补偿。 */
let __immPadTimer = 0;
function __flowHeight(el){
  if(!el) return 0;
  try{
    if(el.style && el.style.display === "none") return 0;
    const r = el.getBoundingClientRect ? el.getBoundingClientRect() : null;
    const h = (r && r.height) || el.offsetHeight || 0;
    if(!h) return 0;
    let mt = 0, mb = 0;
    if(typeof getComputedStyle === "function"){
      const cs = getComputedStyle(el);
      mt = parseFloat(cs.marginTop) || 0;
      mb = parseFloat(cs.marginBottom) || 0;
    }
    return h + mt + mb;
  }catch(e){ return 0; }
}
function __barSlot(el){
  if(!el) return "top";
  if(el.id === "scenbar" || el.id === "sw_quick") return "bottom";
  if(el.classList && el.classList.contains && el.classList.contains("chatbar")) return "bottom";
  return "top";
}
function __immPadMeasure(els){
  let top = 0, bottom = 0;
  (els || []).forEach(el=>{
    const h = __flowHeight(el);
    if(!h) return;
    if(__barSlot(el) === "bottom") bottom += h; else top += h;
  });
  return {top, bottom};
}
function __immPadApply(log, top, bottom){
  if(!log || !log.style) return;
  try{
    if(typeof log.style.setProperty === "function"){
      log.style.setProperty("--imm-pad-top", Math.max(0, Math.round(top * 100) / 100) + "px");
      log.style.setProperty("--imm-pad-bottom", Math.max(0, Math.round(bottom * 100) / 100) + "px");
    }
    if(log.classList && log.classList.add) log.classList.add("imm-padded");
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
}
function __immPadClear(log){
  if(!log || !log.style) return;
  try{
    if(typeof log.style.removeProperty === "function"){
      log.style.removeProperty("--imm-pad-top");
      log.style.removeProperty("--imm-pad-bottom");
    }
    if(log.classList && log.classList.remove) log.classList.remove("imm-padded");
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
}
/* display、沉浸态和日志安全区在同一任务落地，避免正文先跳后补偿。 */
function __immPadSync(log, update){
  if(!log || typeof update !== "function") return;
  const cls = log.classList;
  const hadNoAnchor = !!(cls && cls.contains && cls.contains("noanchor"));
  try{
    if(cls && cls.add) cls.add("noanchor");
    update();
    /* 强制一次布局，让 display 与 padding 在本任务内成为同一个快照。 */
    void log.offsetHeight;
  }finally{
    if(!hadNoAnchor && cls && cls.remove) cls.remove("noanchor");
  }
}
window.__immPad = {measure:__immPadMeasure, apply:__immPadApply, clear:__immPadClear, flowHeight:__flowHeight, slot:__barSlot};
/* M3: 回到底部悬浮按钮（Talkie chat_page_with_bg_v2: 44x44dp, 右12/下20） */
function ensureToBottom(){
const wrap = document.querySelector(".chatwrap"); if(!wrap) return;
let b = document.getElementById("tobottom");
if(!b){
b = document.createElement("button");
b.id = "tobottom"; b.setAttribute("aria-label","回到底部"); b.textContent = "↓";
b.onclick = ()=>{ try{ if(typeof window.scrollChatToBottom === "function"){ window.scrollChatToBottom({all:true}); return; } }catch(e){} const l = document.getElementById("chatlog"); if(l){ try{ if(typeof streamFollowResume === "function") streamFollowResume(l); markProgScroll(); }catch(e){} if(typeof l.scrollTo === "function") l.scrollTo({top:l.scrollHeight, behavior:"auto"}); else l.scrollTop = l.scrollHeight; } };
wrap.appendChild(b);
}
/* 统一回到底部入口：可选先把整段历史一次性渲染完（不再受首屏 12 条/分批 prepend 影响），
 * 再在后续布局/历史批次的 2.5s 窗口内持续钉底，确保按钮到的是整段对话的真正末尾。 */
if(typeof window !== "undefined") window.scrollChatToBottom = function(opts){
  const l = document.getElementById("chatlog"); if(!l) return;
  window.__forceBottomUntil = Math.max(window.__forceBottomUntil || 0, Date.now() + 2500);
  try{ if(typeof streamFollowResume === "function") streamFollowResume(l); markProgScroll(); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  try{
    if(opts && opts.all && typeof renderChat === "function"){
      renderChat(true, {all:true, force:true, noAnim:true});
    }
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  const go = ()=>{
    const el = document.getElementById("chatlog"); if(!el) return;
    try{ markProgScroll(); if(typeof streamFollowMarkProgrammatic === "function") streamFollowMarkProgrammatic(el); }catch(e){}
    try{ if(typeof el.scrollTo === "function") el.scrollTo({top:el.scrollHeight, behavior:"auto"}); else el.scrollTop = el.scrollHeight; }catch(e){ try{ el.scrollTop = el.scrollHeight; }catch(e2){} }
  };
  go();
  try{ requestAnimationFrame(go); }catch(e){}
  setTimeout(go, 60); setTimeout(go, 300); setTimeout(go, 900); setTimeout(go, 1800);
};
/* P1-8: 回到底部锚点复用 CSS 高度变量；仅 ResizeObserver 量底栏。 */
}
function attachHeadHide(){
const log = document.getElementById("chatlog");
if(!log) return;
ensureBarSampler(); /* 四报：位置采样器随聊天装配启动（单例，重复 attach 不叠加） */
const head = document.getElementById("chathead");
const bar = document.querySelector(".chatbar");
/* 观察器只保留当前聊天一个实例，换页 attach 时断开旧实例。
 * 高度含底部安全区；变量扣除 safe-area，由 CSS 加回一次。 */
if(window.__chatbarRO){ window.__chatbarRO.disconnect(); window.__chatbarRO = null; }
let fixedBarH = 116;
let __fixedPadTop = 0, __fixedPadBottom = 0;
const fixedBarScope = log.parentElement || log; /* 日志与 #tobottom 共用 chatwrap 的变量。 */
if(bar && typeof ResizeObserver === "function"){
  let lastH = -1;
  const ro = new ResizeObserver(entries=>{
    if(!bar.isConnected) { ro.disconnect(); return; }
    const entry = entries.find(e=>e.target === bar); if(!entry) return;
    const box = entry.borderBoxSize;
    const fullH = box && (box[0] || box).blockSize || bar.getBoundingClientRect().height;
    const cs = getComputedStyle(bar);
    const safe = Math.max(0, (parseFloat(cs.paddingBottom) || 10) - 10);
    const h = Math.round(Math.max(0, fullH - safe) * 100) / 100;
    if(!h || h === lastH) return;
    lastH = fixedBarH = h;
    __immPadSync(log, ()=>{
      fixedBarScope.style.setProperty("--chatbar-fixed-h", h + "px");
      if(window.__barsVisible === false) __immPadApply(log, __fixedPadTop, __fixedPadBottom + h);
    });
  });
  ro.observe(bar); window.__chatbarRO = ro;
}
const sim = document.getElementById("simbar");
const scen = document.getElementById("scenbar");
const ctx = document.getElementById("ctxbar");
const ws = document.getElementById("wsbar");
/* 点按式沉浸 (2026-10-09 v52)：正文全屏，滑动隐藏；呼出走空白区点按
   （过采样闸）/底部细条/键盘三条显式路径（2026-12-04 四报收窄：正文点按
   不再 toggles，只弹本条工具条）。二态切换，无跟手进度，无闪烁。 */
const bars = [head, sim, ctx, ws, scen].filter(Boolean);
let barsVisible = true;
/* 沉浸态细输入条的回归口径（2026-12-14）：滑动时让路，但只有「滑到底 + 停稳」
 * 才放回。停稳防抖 400ms，离底阈值 48px；中途停住（看历史）保持隐藏，
 * 不再像旧版那样最后一次 scroll 后 650ms 无条件弹回。 */
const STRIP_RETURN_MS = 400, STRIP_BOTTOM_PX = 48;
/* 首次沉浸提示（nd_immhint，本机计数最多 2 次，满 2 次后永不再扰）：
 * 用户第一次把栏滑没时，居中靠下浮一条小胶囊交代唤回方法，约 2.6s 自消。
 * fixed 悬浮 + pointer-events:none + 不进 bars 显隐名单 —— 零布局影响，
 * 绝不参与 chatlog 高度与滚动补偿（「静默离底距离」血泪：任何占布局的
 * 新元素都会让显隐状态机误判）。退出沉浸（setBars(true)）立即消失。
 * 前身为一次性 maybeImmGuide（nd_immguide），本提示取而代之。 */
let __immHintEl = null, __immHintT = 0;
function __immHintDismiss(){
  clearTimeout(__immHintT);
  const el = __immHintEl;
  __immHintEl = null;
  if(el){
    try{ if(el.parentNode) el.parentNode.removeChild(el); else if(el.remove) el.remove(); }
    catch(e){ console.warn('[fusheng]', e && e.message || e); }
  }
}
function __immHintShow(){
  try{
    let n = 0;
    try{ n = parseInt(localStorage.getItem("nd_immhint") || "0", 10) || 0; }catch(_){ console.warn('[fusheng]', _ && _.message || _); }
    if(n >= 2) return; /* 满 2 次后永不再扰 */
    __immHintDismiss(); /* 防重入：常规只在可见→隐藏切换时触发 */
    const g = document.createElement("div");
    g.id = "immhint"; g.className = "immhint"; g.setAttribute("role","status");
    g.textContent = "顶栏和输入框已隐藏，点底部细条或轻点正文空白处就能唤回";
    document.body.appendChild(g);
    __immHintEl = g;
    try{ localStorage.setItem("nd_immhint", String(n + 1)); }catch(_){ console.warn('[fusheng]', _ && _.message || _); }
    clearTimeout(__immHintT);
    __immHintT = setTimeout(__immHintDismiss, 2600); /* 约 2.6s 自消 */
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
}
window.__immHintActive = ()=>!!__immHintEl; /* 测试钩子：提示是否在场 */
function setBars(v){
  const wasVisible = barsVisible;
  barsVisible = !!v;
  /* simbar 由 renderSimBar 在 attach 之后才创建(点名时还没出生), 每次现查收编,
   * 否则它永远不在显隐名单里: 沉浸时只能靠 CSS transform 滑走外壳、占位留下,
   * 消息区被顶下去一行、首行被切(2026-11-23 真机实报, 掷骰气泡)。 */
  /* 同理迟出生的还有 soul 头卡/快捷条(applySoulWarm 在 attach 之后才造)与
   * 聊天内搜索条，一并现查收编(2026-12-03 盘点: soul 两件套从未接入沉浸)。 */
  ["simbar", "sw_chead", "sw_quick", "chatsearch", "ctxbar"].forEach(function(id){
    const el = document.getElementById(id);
    if(el && bars.indexOf(el) < 0) bars.push(el);
  });
  /* 大改1: 藏栏前先量被移出文档流的栏位（含 margin）。必须在改 display 之前，
   * 否则量到的是 0。量完在真实塌陷的同一帧折算成 chatlog 的 padding 补偿。 */
  const allBars = bars;
  const pad = (wasVisible && !barsVisible) ? __immPadMeasure(allBars) : null;
  if(pad){ __fixedPadTop = pad.top; __fixedPadBottom = pad.bottom; pad.bottom += fixedBarH; }
  /* P1-1：display、沉浸态和日志安全区必须在同一任务同步落地。 */
  const logEl = log || document.getElementById("chatlog");
  __immPadSync(logEl, function(){
    bars.forEach(el=>{ el.style.display = barsVisible ? "" : "none"; });
    /* fixed 底栏永不 display:none，保持观察器高度与输入草稿；视觉由 immersive transform 移出。 */
    if(bar){ bar.style.transform = barsVisible ? "" : "translateY(110%)"; bar.style.pointerEvents = barsVisible ? "" : "none"; }
    if(document.body && document.body.classList)
      document.body.classList.toggle("immersive", !barsVisible);
    if(logEl){
      if(pad) __immPadApply(logEl, pad.top, pad.bottom);
      else if(barsVisible) __immPadClear(logEl);
    }
  });
  if(!barsVisible && chatNearBottom(STRIP_BOTTOM_PX)){
    /* 进沉浸且本来就在底部：细条直接可用（别把上一次滑动留下的 .away 带进来） */
    const _strip = document.getElementById("immstrip");
    if(_strip) _strip.classList.remove("away");
  }
  if(barsVisible && document.body && document.body.classList) document.body.classList.remove("bars-scrolling");
  /* 对外发布显隐态：P0-1 的键盘恢复要跨会话读它 */
  window.__barsVisible = barsVisible;
  try{ if(window.__immState) window.__immState.visible = barsVisible; }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  /* 首次沉浸提示：进沉浸时触发（计数满 2 后静默）；退出沉浸立即消失 */
  if(barsVisible) __immHintDismiss(); else __immHintShow();
}
/* v41 沉浸态细输入条：完整输入栏收起时，底部留一条半透明「说点什么…」，
   点它即唤回完整输入栏并聚焦输入框 —— 不再只能靠"点屏幕中间"这一条隐性路径。 */
try{
  const wrap = document.querySelector(".chatwrap");
  if(wrap && bar && !document.getElementById("immstrip")){
    const st = document.createElement("button");
    st.id = "immstrip"; st.className = "immstrip"; st.type = "button";
    st.setAttribute("aria-label", "展开输入栏");
    st.innerHTML = `<span class="immstrip-ph">说点什么…</span><span class="immstrip-go" aria-hidden="true">${icon("send",16)}</span>`;
    st.addEventListener("click", (e)=>{
      e.stopPropagation();
      /* P1-r：Android 真机点细条弹键盘但输入不进——旧实现只 setTimeout(0) focus，
       * 键盘 resize 触发的 scroll 又在 activeElement 还是 button 时把栏重新藏掉。 */
      window.__immRestoringUntil = Date.now() + 1500;
      try{ markProgScroll(); }catch(_){}
      setBars(true);
      const __focusChatIn = ()=>{
        try{
          const i = document.getElementById("chat_in");
          if(i && !i.disabled){
            i.focus({preventScroll:true});
            try{ i.click(); }catch(_2){}
          }
        }catch(_){}
      };
      setTimeout(__focusChatIn, 60);
      setTimeout(__focusChatIn, 220);
      setTimeout(()=>{ window.__immRestoringUntil = 0; }, 1600);
    });
    wrap.appendChild(st);
  }
}catch(e){ console.warn('[fusheng]', e && e.message || e); }
/* 初始：显示顶底栏（返回/输入都在手边）；沉浸改为滑动后才发生——
 * 旧版进场即 setBars(false) 全屏沉浸，顶栏（含返回按钮）进场即不在屏上，
 * 恢复只靠点中部/细条/键盘等隐性路径，真机实报「点进剧本后没法返回」。 */
setBars(true);
/* P1-6: 整个历史容器仅一次 120ms opacity，无逐条级联。 */
try{
  if(!log.dataset.historyEntered){
    log.dataset.historyEntered = "1";
    log.classList.add("entering");
    /* 仅容器淡入；摘除窗口与现有速度档保持一致。 */
    let _em = 1;
    try{ if(typeof RP_MOTION !== "undefined") _em = RP_MOTION.speedDef(RP_MOTION.get().speed).mult || 1; }catch(e){ console.warn('[fusheng]', e && e.message || e); }
    const _ew = Math.round(120 * _em);
    setTimeout(()=>{ try{ log.classList.remove("entering"); }catch(e){ console.warn('[fusheng]', e && e.message || e); } }, _ew);
  }
}catch(e){ console.warn('[fusheng]', e && e.message || e); }
/* 兼容旧测试钩子：__setHeadHidden(true)=隐藏，(false)=显示 */
window.__setHeadHidden = (hide)=>setBars(!hide);
/* P0-1 首屏死路（旧版进场即沉浸时）：进入聊天三栏全收起，输入框/顶栏都不在屏上，
   唯一的恢复入口是"点屏幕中间"——既没有任何提示，键盘用户更是完全走不通。补三条路：
   (1) window.__showBars 供键盘/外部调用；(2) document 级 Escape 与可打印键
       自动唤回（全局只挂一次，避免每次进聊天重复叠加）；(3) 首次沉浸提示
       （触发点已挪到「第一次把栏滑没时」，见上方 setBars 里的 __immHintShow）。*/
window.__showBars = ()=>{ if(!barsVisible) setBars(true); };
if(!window.__immKeysBound){
  window.__immKeysBound = true;
  try{ document.addEventListener("keydown", (e)=>{
    if(!document.body.classList.contains("chatmode")) return;   /* 不在聊天页就别插手 */
    if(window.__barsVisible !== false) return;                  /* 栏本来就看得见 */
    const ae = document.activeElement;
    if(ae && /^(INPUT|TEXTAREA)$/.test(ae.tagName||"")) return;   /* 已在输入框里打字：别抢 */
    const k = e.key || "";
    if(k !== "Escape" && k !== "Enter" && k !== " " && k.length !== 1) return;
    if(typeof window.__showBars === "function") window.__showBars();
    if(k.length === 1){ setTimeout(()=>{ const i=document.getElementById("chat_in"); if(i && !i.disabled) i.focus(); }, 0); }
  }); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
}
window.__immActive = true;
window.__barsVisible = barsVisible;
/* 点按呼出/隐藏（2026-12-04 四报重定）：呼出热区只剩日志空白区点按（且须过
   下方采样闸）；点在消息正文/气泡上不再呼出，只走 toggleTools 弹本条工具条
   （A 案——点正文的意图是操作这条消息，不是唤栏）。栏显示时点空白处隐藏栏。
   轻点判定：位移<12px、时长<400ms（isTap 通用口径）；呼出另有更严的 300ms
   时长上限，见 REVEAL_TAP_MS。中部区域为屏幕 20%~80%。 */
let tsX=0, tsY=0, tsT=0;
/* 显隐状态机的时间戳（进场宽限 + 停滑防线共用）：
 * lastScrollEvtAt = 最近一次 scroll 事件时刻（仅观测保留：四报起呼出闸已改走
 * 位置采样，不再读它）；tsScrollTop = 本次触摸开始那一刻的 scrollTop 快照；
 * tsMoveAt = 本次触摸开始那一刻的位置采样时钟快照（__barsLastMoveAt）；
 * armY = 本次触摸起点 Y（算 touchmove 位移用）。 */
let lastScrollEvtAt = 0, tsScrollTop = 0, tsMoveAt = 0, armY = null;
log.addEventListener("touchstart", (e)=>{
  const t = e.touches[0];
  tsX = t.clientX; tsY = t.clientY; tsT = Date.now();
  tsScrollTop = log.scrollTop;
  armY = t.clientY;
  /* 落指瞬间补一帧采样：把上个采样 tick 以来（≤100ms）的位移当场记账，
   * 免得刚动完几十 ms 的内容被误算成「已静止很久」——采样闸的盲区只剩
   * 「落指这一读与上一 tick 之间又动了」的不可能情形（同一读里已比对）。 */
  if(__barSampledST !== null && log.scrollTop !== __barSampledST){
    __barSampledST = log.scrollTop; barLastMoveAt = tsT;
  }
  tsMoveAt = barLastMoveAt;
}, {passive:true});
/* 进场宽限（2026-12-03 真机二报）：进场头几秒的滚动全是程序化的——吸底的
 * scroll 事件在长历史渲染长任务下迟发（实测 234ms，早过 120ms 抑制窗口）、
 * CG 图迟到落图触发滚动锚定调整、字体落定——bb48591 的进场 setBars(true)
 * 被它们逐个打掉，真机必现、无头偶发。语义：用户第一次真实滚动手势
 * （touchmove 累计位移 >10px，或 wheel）解除宽限；在此之前 scroll 一律
 * 不藏栏。点按不解除（点按有自己的切换语义）；桌面滚动条拖拽无手势信号，
 * 栏保持可见直到用户点按——误藏（没法返回）比晚藏代价大，取舍如此。 */
let barsArmed = false;
let __lastUserScrollAt = 0;
/* P1-s：用户真实滑动/滚轮意图时间戳（document 捕获，日志元素重建后也有效）。
 * 只有真实手势/滚轮才会进入沉浸；程序化吸底、CG 图迟到落图不触发。 */
try{
  document.addEventListener("touchmove", function(e){
    const l = document.getElementById("chatlog");
    if(!l || !(e.target === l || (l.contains && l.contains(e.target)))) return;
    __lastUserScrollAt = Date.now();
  }, {passive:true, capture:true});
  document.addEventListener("wheel", function(e){
    const l = document.getElementById("chatlog");
    if(!l || !(e.target === l || (l.contains && l.contains(e.target)))) return;
    __lastUserScrollAt = Date.now();
  }, {passive:true, capture:true});
}catch(e){}
/* P1-r：新进聊天/刚重建日志时重置进场宽限；旧聊天里滑过留下的 barsArmed=true
 * 会让新聊天的 CG 图迟到落图/自动吸底滚动误触发隐藏底栏（只剩细条）。 */
window.__chatEnterResetBars = function(){
  try{
    barsArmed = false;
    __lastUserScrollAt = 0;
    markProgScroll();
    setBars(true);
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
};
log.addEventListener("touchmove", (e)=>{
  if(barsArmed || armY == null) return;
  const t = e.touches[0];
  if(t && Math.abs(t.clientY - armY) > 10) barsArmed = true;
}, {passive:true});
log.addEventListener("wheel", ()=>{ barsArmed = true; }, {passive:true});
window.__barsArmed = ()=>barsArmed;
/* 停滑触摸判定（2026-12-03 二报 → 12-04 三报 → 12-04 四报定版）：看历史时
 * 伸手按住正在惯性滚动的内容止滑，这次触摸位移 <12px、时长短，会被 isTap
 * 误判成「点按呼出」——用户在滑，不是在点，栏却闪出来。
 * 二报（快照+250ms 窗）与三报（决策时刻读 lastScrollEvtAt + 600ms 窗）在真机
 * 仍漏，因为两代闸都建立在 scroll 事件时间戳上：真机 WebView 在惯性滚动时
 * 把 scroll 事件节流/合并，事件流本身就是稀的——手指落下时「最近一次 scroll
 * 事件」可以陈旧数百 ms，闸看到的世界是静止的，内容其实还在动；且手指按下
 * 即冻结惯性，触内位移信号也落空。无头里 scroll 事件不节流，两代闸历次
 * 测试全绿、真机一直闪——测量环境测不出投递节流，这不是断言写错，是信号
 * 选错。
 * 四报口径：判据换成位置采样（见文件上方 ensureBarSampler）。呼出须三条全
 * 满足，revealBlockedByScroll() 是其否定式：
 * (1) touchstart 时刻 tsT - tsMoveAt ≥ 800ms：落指之前，页面已被采样证明
 *     静止了至少 800ms（tsMoveAt 是落指瞬间的采样时钟快照，落指时还补读
 *     一帧防 ≤100ms 盲区）；
 * (2) 本次触摸期间 scrollTop 位移 ≤8px（残余惯性在本触摸内仍在滚 → 止滑）；
 * (3) 触摸时长 ≤300ms（在 touchend 判定处单独查，见 REVEAL_TAP_MS）。
 * 任一不满足 → 不是呼出点按，且不留给随后迟到的 click 复活（click 侧用同一
 * 份 touchstart 快照复核）。桌面 click 无触摸快照（tsT=0）不走本闸，行为
 * 不变；细输入条 immstrip 是显式呼出路径，也不走本闸。 */
const REVEAL_STILL_MS = 800;
const REVEAL_TAP_MS = 300;
function revealBlockedByScroll(){
  if(!tsT) return false;
  if(tsMoveAt && (tsT - tsMoveAt) < REVEAL_STILL_MS) return true;
  if(Math.abs(log.scrollTop - tsScrollTop) > 8) return true;
  return false;
}
function isTap(clientX, clientY){
  /* 移动端用 touchstart 记录的起点；桌面端直接视为 tap */
  if(tsT){
    const dx = clientX - tsX, dy = clientY - tsY;
    if(Math.hypot(dx, dy) > 12 || Date.now() - tsT > 400) return false;
  }
  const h = window.innerHeight;
  return clientY >= h*0.2 && clientY <= h*0.8;
}
/* 交互元素豁免（2026-11-28 真机实报「展开全文要点三次」）：沉浸时点消息里的
   按钮/链接/带 onclick 的元素，第一下被 touchend 呼出栏吃掉（布局位移让随后
   的 click 落空）、第二下又撞呼出后的回落，第三下才生效。点在交互元素上时
   呼出逻辑全程不介入，让 click 第一下就直达目标。向上走到消息根 .msg 即停
   （.msg 内部的非交互区域由 immTapInMsg 接管，见下）。 */
function immTapInteractive(t){
  let el = t, hops = 0;
  while(el && hops < 8){
    if(el === log) return false;
    if(el.classList && el.classList.contains && el.classList.contains("msg")) return false;
    const tag = el.tagName || "";
    if(tag === "BUTTON" || tag === "A" || tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return true;
    if(el.getAttribute && el.getAttribute("onclick")) return true;
    el = el.parentNode || el.parentElement || null;
    hops++;
  }
  return false;
}
window.__immTapInteractive = immTapInteractive;
/* 正文点按判定（2026-12-04 四报 A 案）：点在 .msg 内部（正文/气泡/旁白段）
 * 不是呼出热区——呼出逻辑全程不介入，click 放行给 .msg 上的 toggleTools
 * 弹本条工具条（与栏可见时的点按行为一致）。判定顺序：先 immTapInteractive
 * （交互元素豁免），再本判定（正文），剩下的才是日志空白区（呼出候选）。 */
function immTapInMsg(t){
  let el = t, hops = 0;
  while(el && hops < 8){
    if(el === log) return false;
    if(el.classList && el.classList.contains && el.classList.contains("msg")) return true;
    el = el.parentNode || el.parentElement || null;
    hops++;
  }
  return false;
}
window.__immTapInMsg = immTapInMsg;
/* 移动端：touchend 先行（仅空白区点按），呼出栏并立 flag 供 toggleTools
   吞掉随后到来的 click——flag 只在真呼出时立，正文点按不再被误吞。 */
log.addEventListener("touchend", (e)=>{
  if(immTapInteractive(e.target)) return;
  if(immTapInMsg(e.target)) return; /* A 案：正文点按只弹工具条，不呼出 */
  const t = e.changedTouches[0];
  if(!isTap(t.clientX, t.clientY)) return;
  if(tsT && (Date.now() - tsT) > REVEAL_TAP_MS) return; /* 呼出点按时长上限 300ms（四报判据 3） */
  if(revealBlockedByScroll()) return; /* 采样闸：止滑/停滑触摸，不是呼出点按 */
  if(!barsVisible){
    setBars(true);
    window.__barsRevealTs = Date.now();
  }
}, {passive:true});
/* 桌面端 + 兜底：capture 阶段拦截（仅空白区），栏隐藏时吞掉空白区 click 并呼出 */
log.addEventListener("click", (e)=>{
  if(immTapInteractive(e.target)) return;
  if(immTapInMsg(e.target)) return; /* A 案：正文 click 放行给 toggleTools，不吞不呼 */
  if(!isTap(e.clientX, e.clientY)) return;
  /* 避免 touchend 已处理后又触发一次 */
  if(Date.now() - tsT < 500 && tsT) return;
  if(!barsVisible){
    /* 止滑触摸的迟到 click（双击等待等可让 click 迟于 500ms 窗）：与 touchend
     * 同口径过采样闸（同一份 touchstart 快照复核），不许复活已被拦下的呼出。
     * 仅触摸来源（tsT 在 1500ms 内）适用，桌面鼠标 click 行为不变。 */
    if(tsT && (Date.now() - tsT) < 1500 && revealBlockedByScroll()) return;
    e.stopPropagation();
    e.preventDefault();
    setBars(true);
  }else if(e.target === log){
    setBars(false);
  }
}, true);
/* 滑动隐藏：栏显示时一旦滚动就藏（P2-1: 程序化滚动在抑制窗口内不触发隐藏；
 * 进场宽限未解除时一律不藏，见上方 barsArmed） */
/* 进聊天时 #chatlog 刚随 view.innerHTML 新建，scrollTop 必为 0；不要在这里读
 * log.scrollTop —— 读取会强制整页同步布局（手机档 x6 实测 ~294ms，首帧大头）。 */
let lastST = 0;
let __awayT = 0, __stripT = 0, __tbRaf = 0;
/* 细条放回：滚动停稳 400ms（scroll 事件防抖）后再看离底距离。
 * lastScrollEvtAt 复核防「旧的定时器在到达底部后才到点」——它只代表某次旧滚动，
 * 不能替底部这次滚动做决定（真机/迟发事件都可能出现这种错位）。
 * 中途停住（不在底部附近）就保持隐藏，不安排任何无条件回归。 */
function __stripSettle(){
  __stripT = 0;
  if(barsVisible) return; /* 完整输入栏在用，细条本来就不显示 */
  if(Date.now() - lastScrollEvtAt < STRIP_RETURN_MS - 20) return; /* 停在旧滚动上：让最新一次滚动的定时器决定 */
  const strip = document.getElementById("immstrip");
  if(!strip) return;
  if(!chatNearBottom(STRIP_BOTTOM_PX)) return;
  strip.classList.remove("away");
}
log.addEventListener("scroll", ()=>{
  if(typeof streamFollowObserveScroll === "function") streamFollowObserveScroll(log);
  const st = log.scrollTop;
  lastScrollEvtAt = Date.now();
  /* 事件到了就顺手记账（比下个采样 tick 更早）；闸的有效性只建立在采样上，
   * 这行缺席（事件被真机节流吞掉）时采样照样兜底，见 ensureBarSampler。 */
  if(st !== lastST) barLastMoveAt = lastScrollEvtAt;
  const progScroll = (Date.now() - __progScrollAt) < 120;
  const userScrolling = barsArmed || (__lastUserScrollAt && (Date.now() - __lastUserScrollAt) < 800);
  if(userScrolling && !progScroll && !(window.__immRestoringUntil && Date.now() < window.__immRestoringUntil) && Math.abs(st - lastST) > 8 && barsVisible){
    /* 输入框聚焦时不藏底栏（键盘弹起时） */
    const ae = document.activeElement;
    const typing = !!ae && /^(INPUT|TEXTAREA)$/.test(ae.tagName || "");
    if(!typing) setBars(false); /* 首次进沉浸的提示由 setBars 内部触发 */
  }
  /* 滑动让路(2026-11-23 用户实报): 沉浸态常驻的细输入条与小助手灯泡, 滚动中也得藏。
   * 灯泡的 .away 样式早就写好了, 却从来没人给它加这个类 —— 样式在、接线无, 灯泡纹丝不动;
   * 细条同理补 .away。灯泡停稳 650ms 后放回；细条另走「到底 + 停稳」口径，见 __stripSettle。
   * 大改2: 同时给 body 挂 bars-scrolling —— 滚动期间顶/底栏毛玻璃降级为半透明纸面,
   * 减少 blur 在 28s 呼吸背景上的逐帧重采样。 */
  const bodyCls = document.body && document.body.classList;
  if(barsArmed && Math.abs(st - lastST) > 2){
    const fab = document.getElementById("asst_fab");
    const strip = document.getElementById("immstrip");
    if(fab) fab.classList.add("away");
    if(strip) strip.classList.add("away");
    if(bodyCls) bodyCls.add("bars-scrolling");
    clearTimeout(__awayT);
    __awayT = setTimeout(()=>{
      if(fab) fab.classList.remove("away");
      if(bodyCls) bodyCls.remove("bars-scrolling");
    }, 650);
    clearTimeout(__stripT);
    __stripT = setTimeout(__stripSettle, STRIP_RETURN_MS);
  }
  lastST = st;
  /* 大改1: 回到底部按钮的几何读取（scrollHeight/clientHeight）合并到 rAF，
   * 滚动帧内最多算一次；栏位显隐判定仍同步，守住止滑/呼出闸的时序语义。 */
  if(__tbRaf) return;
  const tick = ()=>{
    __tbRaf = 0;
    const tb = document.getElementById("tobottom");
    if(tb){
      /* 帧内取最新 scrollTop（同一帧多个 scroll 事件只跑一次，别用首个事件的旧值） */
      const cur = log.scrollTop;
      const dist = Math.max(0, (log.scrollHeight - log.clientHeight) - cur);
      tb.classList.toggle("show", dist > 200);
    }
  };
  if(typeof requestAnimationFrame === "function") __tbRaf = requestAnimationFrame(tick);
  else tick();
}, {passive:true});
ensureToBottom(); /* M3: 注入回到底部按钮（单聊/群聊/穿越共用） */
} /* attachHeadHide end */
window.exportChat = ()=>{
const h = getHistSafe(chatHistKey());
const txt = h.map(m=>`${m.role==="user"?"我":(CHAT.mode==="group"?(m.speaker||"?"):CHAT.name)}：${m.content}`).join("\n\n");
copyText(txt);
rpToast(`已复制 ${h.length} 条消息到剪贴板`);
};

/* ===== 原 app_stream_ui.js（分段 09）并入：流式阅读层（P0-1/P0-2） =====
 * 只管理本轮跟随意图与流式气泡的增量 DOM。生成开始时锁定一次跟随意图；
 * 用户真实移动超过 8px 后，本轮永不自动恢复。完成段落才走 markdown，尾段
 * 保留一个纯文本节点，避免长回复每帧全文重排。
 */
(function(global){
  const STREAM_FOLLOW_BOTTOM_PX = 48;
  const STREAM_USER_DELTA_PX = 8;
  let follow = { active:false, intent:false, lastTop:0, userDistance:0, programmatic:false, programmaticTarget:null, raf:0, generation:0, log:null, removeInputGuards:null };

  function streamFollowBegin(log){
    if(!log) return;
    if(follow.active) return;
    const max = Math.max(0, (log.scrollHeight || 0) - (log.clientHeight || 0));
    const state = {
      active:true,
      intent:(max - (log.scrollTop || 0)) <= STREAM_FOLLOW_BOTTOM_PX,
      lastTop:log.scrollTop || 0,
      userDistance:0,
      programmatic:false,
      programmaticTarget:null,
      raf:0,
      generation:follow.generation + 1,
      log:log,
      removeInputGuards:null
    };
    const lockFromInput = function(){ state.intent = false; };
    let touchY = null;
    const touchStart = function(e){
      const t = e && e.touches && e.touches[0];
      touchY = t && typeof t.clientY === "number" ? t.clientY : null;
    };
    const touchMove = function(e){
      const t = e && e.touches && e.touches[0];
      if(touchY != null && t && Math.abs(t.clientY - touchY) > STREAM_USER_DELTA_PX) lockFromInput();
    };
    const wheel = function(e){
      if(e && Math.abs(e.deltaY || 0) > STREAM_USER_DELTA_PX) lockFromInput();
    };
    try{
      if(typeof log.addEventListener === "function"){
        log.addEventListener("touchstart", touchStart, {passive:true});
        log.addEventListener("touchmove", touchMove, {passive:true});
        log.addEventListener("wheel", wheel, {passive:true});
        state.removeInputGuards = function(){
          log.removeEventListener("touchstart", touchStart);
          log.removeEventListener("touchmove", touchMove);
          log.removeEventListener("wheel", wheel);
        };
      }
    }catch(e){ state.removeInputGuards = null; }
    follow = state;
  }
  function streamFollowEnd(){
    if(follow.raf) cancelAnimationFrame(follow.raf);
    if(follow.removeInputGuards) follow.removeInputGuards();
    follow = {active:false, intent:false, lastTop:0, userDistance:0, programmatic:false, programmaticTarget:null, raf:0, generation:follow.generation, log:null, removeInputGuards:null};
  }
  function streamFollowActive(){ return follow.active; }
  function streamFollowCanFollow(log){
    return !!(follow.active && follow.intent && log);
  }
  function streamFollowObserveScroll(log){
    if(!follow.active || !log) return;
    const top = log.scrollTop || 0;
    const userDelta = Math.abs(top - follow.lastTop);
    follow.lastTop = top;
    if(follow.programmatic){
      /* scrollTo 的事件可能和用户手势同一批次到达。只有事件落在本次
       * 预期目标上才吞掉；目标不同就按用户滚动处理，不能靠时间窗猜。 */
      if(follow.programmaticTarget == null || Math.abs(top - follow.programmaticTarget) <= 1){
        follow.userDistance = 0;
        follow.programmatic = false;
        follow.programmaticTarget = null;
        return;
      }
      follow.programmatic = false;
      follow.programmaticTarget = null;
    }
    follow.userDistance += userDelta;
    if(follow.userDistance > STREAM_USER_DELTA_PX) follow.intent = false;
  }
  function streamFollowMarkProgrammatic(log){
    if(!follow.active) return;
    const targetLog = log || follow.log;
    const target = targetLog ? Math.max(0, (targetLog.scrollHeight || 0) - (targetLog.clientHeight || 0)) : null;
    follow.programmatic = true;
    follow.programmaticTarget = target;
    const generation = follow.generation;
    if(follow.raf) cancelAnimationFrame(follow.raf);
    const clear = function(){
      follow.raf = 0;
      if(follow.generation === generation){
        follow.programmatic = false;
        follow.programmaticTarget = null;
      }
    };
    if(typeof requestAnimationFrame === "function") follow.raf = requestAnimationFrame(clear);
    else setTimeout(clear, 0);
  }
  function streamFollowResume(log){
    if(!log) return;
    if(!follow.active) streamFollowBegin(log);
    follow.intent = true;
    follow.lastTop = log.scrollTop || 0;
    follow.userDistance = 0;
    follow.programmatic = false;
    follow.programmaticTarget = null;
  }
  global.streamFollowBegin = streamFollowBegin;
  global.streamFollowEnd = streamFollowEnd;
  global.streamFollowActive = streamFollowActive;
  global.streamFollowCanFollow = streamFollowCanFollow;
  global.streamFollowObserveScroll = streamFollowObserveScroll;
  global.streamFollowMarkProgrammatic = streamFollowMarkProgrammatic;
  global.streamFollowResume = streamFollowResume;
  global.__streamFollowState = function(){ return Object.assign({}, follow); };

  const streamStates = new WeakMap();
  function streamFormat(raw){
    let html = raw;
    try{
      if(typeof hlSearchRaw === "function" && typeof hlRestore === "function") html = hlRestore(md(hlSearchRaw(raw)));
      else if(typeof md === "function") html = md(raw);
    }catch(e){ html = String(raw || ""); }
    try{ return typeof chatSegHTML === "function" ? chatSegHTML(html) : html; }
    catch(e){ return html; }
  }
  function streamMetric(name){
    try{
      const m = global.__streamMetrics || (global.__streamMetrics = {textWrites:0, markdownCalls:0, htmlAppends:0});
      if(name === "text") m.textWrites++;
      if(name === "markdown") m.markdownCalls++;
      if(name === "html") m.htmlAppends++;
    }catch(e){ /* metrics are diagnostic only */ }
  }
  function streamRenderIncremental(el, raw){
    if(!el) return;
    raw = String(raw || "");
    let state = streamStates.get(el);
    if(!state && typeof document.createTextNode !== "function"){ el.innerHTML = streamFormat(raw); return; }
    if(!state){
      const done = document.createElement("div");
      done.className = "stream-done";
      const tail = document.createTextNode("");
      const cursor = document.createElement("span");
      cursor.className = "twcur";
      const fragment = document.createDocumentFragment();
      fragment.appendChild(done);
      fragment.appendChild(tail);
      fragment.appendChild(cursor);
      if(typeof el.replaceChildren === "function") el.replaceChildren(fragment);
      else { el.innerHTML = ""; el.appendChild(fragment); }
      state = {raw:"", renderedAt:0, done:done, tail:tail};
      streamStates.set(el, state);
    }
    if(raw.length < state.raw.length){
      state = {raw:"", renderedAt:0, done:state.done, tail:state.tail};
      streamStates.set(el, state);
    }
    state.raw = raw;
    let boundary = -1, match;
    const re = /\n\s*\n/g;
    while((match = re.exec(raw))) boundary = match.index + match[0].length;
    if(boundary > state.renderedAt){
      const chunk = raw.slice(state.renderedAt, boundary);
      if(chunk.trim()){
        /* 已闭合段落才解析；尾段在同一帧同步推进到未闭合部分，避免闭合文案重复显示。 */
        state.done.insertAdjacentHTML("beforeend", streamFormat(chunk));
        streamMetric("html");
        streamMetric("markdown");
      }
      state.renderedAt = boundary;
      state.tail.textContent = raw.slice(boundary);
      streamMetric("text");
      return;
    }
    state.tail.textContent = raw.slice(state.renderedAt);
    streamMetric("text");
  }
  function streamRenderFinalize(el, raw, suffix){
    if(!el) return;
    raw = String(raw || "");
    let html = streamFormat(raw);
    el.innerHTML = html + (suffix || "");
    streamStates.delete(el);
    streamMetric("html");
    streamMetric("markdown");
  }
  global.streamRenderIncremental = streamRenderIncremental;
  global.streamRenderFinalize = streamRenderFinalize;
})(window);
