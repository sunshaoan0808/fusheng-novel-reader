/* 浮生 · app 分段 01：核心：DOM 句柄与全局状态、系统返回键、esc、极简 markdown、顶层导航
 * v41 从 app.js 原样迁出（原 app.js 第 1–106 行，代码未改动）。经典脚本：顶层 function 仍是全局，
 * 顶层 const/let 进共享的全局词法作用域（其它脚本可按裸名访问，但不挂 window）。
 * 加载顺序见 index.html：js/app_*.js 按编号紧挨在 app.js 之前，顺序即原 app.js 内的先后。 */
/* 浮生 v3: 产物浏览器 + 任务管理 + RP 聊天 (纯手机端, 数据内联) */
if(typeof window.openAnimated !== "function") window.openAnimated = (el, cls)=>{ if(el) el.classList.add(cls || "on"); };
if(typeof window.closeAnimated !== "function") window.closeAnimated = (el, cls)=>{ if(el) el.classList.remove(cls || "on"); };
if(typeof window.mountModal !== "function") window.mountModal = (el)=>{ if(!el.parentNode) document.body.appendChild(el); openAnimated(el); };
if(typeof window.unmountModal !== "function") window.unmountModal = (el, keep)=>{ if(!el) return; closeAnimated(el); if(!keep) el.remove(); };
const $ = (s) => document.querySelector(s);
const view = $("#view"), titleEl = $("#title"), subEl = $("#sub"),
tabs = $("#tabs"), mainnav = $("#mainnav");
/* 主题包招牌系统⑥（2026-12-19 一期）：data-brand 只落真品牌位（首页「浮生」）。
 * 其余功能页标题（设置/创作/书名等）不再吃 Logo 字效后缀——铁穹 ▞、素昼蓝点
 * 从此只出现在真招牌位；监听 textContent 变化自动摘/挂，免改 20 处赋值点。 */
try{
  if(typeof MutationObserver === "function" && titleEl && titleEl.setAttribute){
    if(titleEl.textContent === "浮生") titleEl.setAttribute("data-brand", "1");
    new MutationObserver(function(){
      if(titleEl.textContent === "浮生") titleEl.setAttribute("data-brand", "1");
      else titleEl.removeAttribute("data-brand");
    }).observe(titleEl, {childList:true, characterData:true, subtree:true});
  }
}catch(e){ console.warn('[fusheng]', e && e.message || e); }
let INDEX = [], RUN = null, TAB = "chars", NAV = "product";
/* 导航代次（2026-12-13 底栏串页修复）：每次 setNav 自增。
 * 按需拉 run 数据 / 等字体壁纸的异步页在每段 await 回来后用它确认自己仍是当前路由；
 * 否则慢加载完成后会把用户后来点的页（如「我的」）覆盖成聊天/选人页。
 * 只判「setNav 之后是否又切过页」，不判 NAV 值，因此同页重刷与页内子页不受影响。 */
let __navSeq = 0;
function __navToken(){ return __navSeq; }
function __navStale(tok){
  const stale = tok !== __navSeq;
  /* 诊断日志（默认关）：记录每一次过期守卫命中，便于复盘底栏串页。 */
  if(stale && window.RP_DIAG && window.RP_DIAG.stale){ try{ window.RP_DIAG.stale(tok, __navSeq); }catch(e){ console.warn('[fusheng]', e && e.message || e); } }
  return stale;
}
/* 把异步回调钉在发起时的导航代次：晚到的渲染/重放若已切过页则整段丢弃。
 * 书页 tab 懒加载只查 TAB 不够——TAB 不随 setNav 复位，用户点底栏走后
 * 「更多 / 世界 / 剧情线」的迟到回调仍会重放旧页，把新页盖掉（v135 真机复报）。 */
function __navGuard(fn){
  const tok = __navSeq;
  return function(){
    if(tok !== __navSeq){
      /* 诊断日志（默认关）：记录被守卫丢弃的迟到异步回调。 */
      if(window.RP_DIAG && window.RP_DIAG.guardDrop){ try{ window.RP_DIAG.guardDrop(tok, __navSeq, fn && fn.name); }catch(e){ console.warn('[fusheng]', e && e.message || e); } }
      return;
    }
    return fn.apply(this, arguments);
  };
}

/* ---------- 系统返回键 ---------- */
/* 每个页面登记自己的"返回"动作; 顶层页面为 null(此时按返回键直接退出 App)。
   原生层 onBackPressed 调用此入口。 */
let __backAction = null;
/* body 级弹层（半屏/选择面板/抽屉/通用 mountModal 弹窗）统一由这里找最上层，
 * 优先于页面 __backAction 消费返回键；setNav 切页时也会全部收掉，避免弹层跨页残留。 */
function __navUiFn(name){
  try{ if(typeof window !== "undefined" && typeof window[name] === "function") return window[name]; }catch(e){ /* ignore */ }
  try{ if(typeof globalThis !== "undefined" && typeof globalThis[name] === "function") return globalThis[name]; }catch(e){ /* ignore */ }
  return null;
}
function __findTopOverlay(){
  const get = (id)=>{ try{ return document.getElementById(id); }catch(e){ return null; } };
  const hasOn = (el)=>!!(el && el.classList && (el.classList.contains("on") || el.classList.contains("show")));
  const closeVia = (el, fnName, keep)=>{
    if(fnName){ const f = __navUiFn(fnName); if(f){ f(); return; } }
    if(typeof el.__motionClose === "function"){ el.__motionClose(); return; }
    if(typeof unmountModal === "function"){ unmountModal(el, keep); return; }
    if(typeof closeAnimated === "function") closeAnimated(el, "on"); else if(el.classList) el.classList.remove("on");
  };

  const dr = get("drawer");
  if(hasOn(dr)) return { el: dr, close: ()=>closeVia(dr, "toggleDrawer") };
  const panel = (id, fnName, keep)=>{
    const el = get(id);
    if(hasOn(el)) return { el: el, close: ()=>closeVia(el, fnName, keep) };
    return null;
  };
  let t;
  if((t = panel("modelpick", "closeChatModelPicker"))) return t;
  if((t = panel("msgsheet", "msgSheet"))) return t;
  if((t = panel("opensheet", "openSheet"))) return t;
  if((t = panel("qcfg", "quickCfgClose", true))) return t;
  if((t = panel("asst_win", "closeAssistant"))) return t;
  if((t = panel("giftsheet", "closeGiftSheet"))) return t;
  if((t = panel("worldob", "worldObClose"))) return t;
  if((t = panel("onboard", "onboardDone"))) return t;
  const cand = get("aicandsheet");
  if(cand) return { el: cand, close: ()=>{ const f = __navUiFn("closeCandSheet"); if(f) f(); else if(cand.remove) cand.remove(); } };
  const letter = get("lettersheetsheet");
  if(letter) return { el: letter, close: ()=>{ if(letter.remove) letter.remove(); } };
  try{
    if(typeof document.querySelectorAll === "function"){
      const mods = document.querySelectorAll(".motion-modal.on");
      for(let i = mods.length - 1; i >= 0; i--){
        const el = mods[i];
        if(!hasOn(el)) continue;
        return { el: el, close: ()=>{ closeVia(el, null); } };
      }
    }
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  return null;
}
function __closeTopOverlay(){
  const t = __findTopOverlay();
  if(!t) return false;
  try{ t.close(); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  return true;
}
function __closeAllBodyOverlays(){
  const seen = [];
  for(let i = 0; i < 16; i++){
    const t = __findTopOverlay();
    if(!t || seen.indexOf(t.el) >= 0) break;
    seen.push(t.el);
    try{ t.close(); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  }
}
window.__onBackPressed = ()=>{
  try{
    if(__closeTopOverlay()) return true;
    if(typeof __backAction === "function"){ __backAction(); return true; }
    /* v42：蒸馏/穿越/写卡归到「创作」下，顶层态按返回先回创作页，而不是直接退出 App */
    if(NAV === "distill" || NAV === "traverse" || NAV === "writer"){ setNav("create"); return true; }
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  return false;
};

/* P2-11: 转义收敛到 rp/escutil.js 的 escH()（index.html 最先加载 escutil；测试 vm 里同样先加载）。
   独立加载场景无 escH 时回退同款实现。不用 jq()：那是"HTML属性+JS字符串"双上下文，
   会把正文换行变成字面 \n、反斜杠加倍，只适用于 onclick 模板。 */
const esc = (typeof escH !== "undefined") ? escH : function(s){return String(s??"").replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;").replace(/"/g,"&quot;").replace(/'/g,"&#39;");};

/* ---------- 极简 markdown ---------- */
function md(src){
const lines = String(src||"").split("\n");
let html = "", inList = false;
const inline = (t)=> esc(t)
.replace(/\*\*(.+?)\*\*/g,"<b>$1</b>")
.replace(/`(.+?)`/g,"<code>$1</code>");
for(const ln of lines){
const s = ln.trimEnd();
if(/^#{1,3}\s/.test(s)){
if(inList){html+="</ul>";inList=false;}
const lv = s.match(/^#+/)[0].length;
html += `<h${lv}>${inline(s.replace(/^#+\s*/,""))}</h${lv}>`;
}else if(/^>\s?/.test(s)){
if(inList){html+="</ul>";inList=false;}
html += `<blockquote>${inline(s.replace(/^>\s?/,""))}</blockquote>`;
}else if(/^[-*]\s/.test(s)){
if(!inList){html+="<ul>";inList=true;}
html += `<li>${inline(s.replace(/^[-*]\s/,""))}</li>`;
}else if(/^\d+[.)]\s/.test(s)){
if(!inList){html+="<ul>";inList=true;}
html += `<li>${inline(s.replace(/^\d+[.)]\s/,""))}</li>`;
}else if(s.trim()===""){
if(inList){html+="</ul>";inList=false;}
}else{
if(inList){html+="</ul>";inList=false;}
html += `<p>${inline(s)}</p>`;
}
}
if(inList) html+="</ul>";
return html;
}

/* ---------- 顶层导航 ---------- */
/* 同页重渲滚动保持（2026-11-28 全仓扫，源头是事件簿实报）：页内动作
 * （开关/删除/筛选/标签/收藏）触发整页重渲时保留滚动位置，首次进入仍归零。
 * 渲染函数开头 const __kp = __scrollKeepBegin("页键")，结尾 __scrollKeepEnd(__kp)
 * 替换原先写死的 window.scrollTo(0,0)。切页（setNav/showChat）时复位当前页键。 */
let __skCurrent = "";
window.__scrollKeepReset = ()=>{ __skCurrent = ""; };
window.__scrollKeepBegin = (key)=>{
  /* 首次进入/换页无需读几何：旧页 DOM 可能刚被路由改样式，scrollTop 会
   * 强制布局。只有确实同页重刷才取当前滚动位置。 */
  if(__skCurrent !== key) return {key, top:0};
  const live = Math.max(window.scrollY || 0, (typeof view !== "undefined" && view && view.scrollTop) || 0);
  return {key, top:live};
};
window.__scrollKeepEnd = (ctx)=>{
  if(!ctx) return;
  __skCurrent = ctx.key;
  if(ctx.top > 0){ window.scrollTo(0, ctx.top); try{ view.scrollTop = ctx.top; }catch(e){ console.warn('[fusheng]', e && e.message || e); } }
  else window.scrollTo(0, 0);
};
/* ===== 大改3: 路由退场双缓冲（只读影像） =====
 * 单容器 #view 每次路由直接覆写 innerHTML，旧页瞬灭。这里在 setNav 真实换页前
 * 把旧页克隆成一张 fixed 的只读影像盖在新页上淡出：影像 inert + aria-hidden +
 * 摘掉全部 id，不复制事件/定时器，读屏不会读到两页；新页仍由 ui42 的 inkin
 * 负责入场（唯一入场动画所有权不变）。快速连点用序号取消上一张影像。
 * 只对 setNav 生效（一级 Tab / 顶栏路由），不对 142 处 view.innerHTML 机械挂钩；
 * 聊天页含内部滚动与大量节点，退场交回既有 chatmode/inkin 路径，不做影像。 */
const __PAGE_ORDER = { product: 0, chat: 1, study: 2, create: 3, me: 4, settings: 4 };
let __pageGhostSeq = 0, __pageGhostEl = null, __pageGhostTimer = 0;
function __pageGhostCancel(){
  __pageGhostSeq++;
  clearTimeout(__pageGhostTimer); __pageGhostTimer = 0;
  const g = __pageGhostEl; __pageGhostEl = null;
  if(g){ try{ g.remove(); }catch(e){ console.warn('[fusheng]', e && e.message || e); } }
}
function __pageGhostDir(from, to){
  const a = __PAGE_ORDER[from], b = __PAGE_ORDER[to];
  if(a == null || b == null) return "fwd";
  return b < a ? "back" : "fwd";
}
function __pageGhost(from, to){
  try{
    if(!view || !view.children || !view.children.length) return;
    /* 聊天页有自己的入场（inkin/chatmode）且含 .chatbg 背景层与内部滚动：
     * 复制它会重造背景动画与上百条消息，收益不抵成本，两个方向都交回既有路径。 */
    if(from === "chat" || to === "chat") return;
    /* 重源页不克隆：>160 节点整树挂到 body 要重新样式匹配与布局。4x 实测
     * 865 节点「我的」退场首帧 190.2→31.1 ms、Layout 120→18.5 ms；轻页保留影像。 */
    if(view.querySelectorAll("*").length > 160) return;
    if(document.body && document.body.classList && document.body.classList.contains("chatmode")) return;
    if(typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    if(document.documentElement && document.documentElement.getAttribute && document.documentElement.getAttribute("data-motion") === "still") return;
    __pageGhostCancel();
    const rect = view.getBoundingClientRect();
    const g = document.createElement("div");
    g.className = "page-ghost";
    g.setAttribute("aria-hidden", "true");
    try{ g.inert = true; }catch(e){ console.warn('[fusheng]', e && e.message || e); }
    g.style.cssText = "position:fixed;left:" + rect.left + "px;top:" + rect.top +
      "px;width:" + rect.width + "px;height:" + rect.height +
      "px;overflow:hidden;pointer-events:none;z-index:calc(var(--z-nav) - 1);background:var(--bg);";
    const inner = document.createElement("div");
    /* #view 的内边距（14px 左右）不属于子节点，裸 div 承接子节点会整体上移
     * 一个 padding —— 实测 14px 错位。把 view 的计算内边距复制到影像内层，
     * 子节点即可与旧页逐像素对齐；box-sizing 保证宽度口径一致。 */
    let padCss = "14px";
    try{
      const cs = getComputedStyle(view);
      padCss = cs.paddingTop + " " + cs.paddingRight + " " + cs.paddingBottom + " " + cs.paddingLeft;
    }catch(e){ console.warn('[fusheng]', e && e.message || e); }
    inner.style.cssText = "position:absolute;left:0;top:0;width:100%;box-sizing:border-box;padding:" + padCss + ";";
    /* 影像定位已用 view 的视口矩形（rect.top 已含滚动位移），子节点按文档内
     * 相对 view 的偏移排布即可与旧页像素对齐；再叠加 scrollY 会重复补偿，
     * 滚动后切页的影像会整体上移错位。 */
    Array.from(view.children).forEach(ch=>{
      if(!ch || ch.tagName === "SCRIPT") return;
      if(ch.id === "scrim" || (ch.classList && ch.classList.contains("drawer"))) return;
      inner.appendChild(ch.cloneNode(true));
    });
    g.appendChild(inner);
    /* 只读影像：摘 id/tabindex，避免与新页重复 ID 与焦点落点 */
    g.querySelectorAll("[id]").forEach(n=>n.removeAttribute("id"));
    g.querySelectorAll("[tabindex]").forEach(n=>n.removeAttribute("tabindex"));
    document.body.appendChild(g);
    __pageGhostEl = g;
    const seq = ++__pageGhostSeq;
    const back = __pageGhostDir(from, to) === "back";
    g.style.opacity = "1";
    g.style.transform = "translateX(0)";
    g.style.transition = "opacity 160ms cubic-bezier(0.4,0,1,1), transform 160ms cubic-bezier(0.4,0,1,1)";
    const kick = ()=>{
      if(seq !== __pageGhostSeq || !g.isConnected) return;
      g.style.opacity = "0";
      g.style.transform = back ? "translateX(16px)" : "translateX(-16px)";
    };
    if(typeof requestAnimationFrame === "function") requestAnimationFrame(kick); else kick();
    const done = ()=>{
      if(__pageGhostEl === g) __pageGhostEl = null;
      try{ g.remove(); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
    };
    /* transitionend 会从克隆子树里冒泡（页内进度条/开关自带过渡），不能让它提前
     * 结束退场影像；只认影像自身那一条过渡，另有 240ms 兜底定时器。 */
    g.addEventListener("transitionend", (e)=>{ if(e.target === g) done(); });
    __pageGhostTimer = setTimeout(done, 240);
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
}
window.__pageGhost = __pageGhost;           /* 测试钩子 */
window.__pageGhostCancel = __pageGhostCancel;
function setNav(n, opt){
__navSeq++;  /* 让所有在飞的异步渲染在下一段 await 后自行作废 */
const previousNav = NAV;
/* 诊断日志（默认关）：记录路由调用与页面所有权代次变更，不改导航行为。 */
if(window.RP_DIAG){
  try{ if(window.RP_DIAG.nav) window.RP_DIAG.nav(previousNav, n, __navSeq, opt); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  try{ if(window.RP_DIAG.owner) window.RP_DIAG.owner("nav:" + n, __navSeq, { from: previousNav, to: n }); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
}
/* 左右滑切换（app_navswipe）：位移与入场由手势层负责，跳过路由退场影像与 page-enter，
 * 否则同一帧两套动画抢 #view（影像叠在旧页上、page-enter 又在子节点上重播）。 */
const __swipeSwap = !!(opt && opt.navSwipe);
/* 普通点按/路由换页会让在飞的滑动手势作废，避免 170ms 后手势层再 setNav 一次盖掉用户点选的页。 */
if(!__swipeSwap && typeof NAVSWIPE !== "undefined" && NAVSWIPE.cancel) NAVSWIPE.cancel();
/* 大改3: 真实换页前留一张旧页只读影像；同页刷新不生成（不重播） */
if(previousNav !== n && !__swipeSwap) __pageGhost(previousNav, n);
if(previousNav === "chat" && n !== "chat" && typeof window.twFinish === "function") window.twFinish();
NAV = n;
/* 离开同修根/深页时清掉它的返回栈；各页的 __backAction 由各自入口重新登记。 */
if(previousNav === "study" && n !== "study") __backAction = null;
if(window.__scrollKeepReset) window.__scrollKeepReset();
try{ msgSheet(false); }catch(e){ console.warn('[fusheng]', e && e.message || e); } /* L2: 切页时关消息菜单，背景压暗回 chat */
try{ __closeAllBodyOverlays(); }catch(e){ console.warn('[fusheng]', e && e.message || e); } /* p0nav: 其余 body 级弹层随切页清掉，不跨页残留 */
document.body.classList.remove("chatmode","immersive","studymode","studyreviewmode","readermode","rd-chrome-off"); /* P2-1: 切页清 immersive；同修课堂/单题复习整屏态一并复位 */
try{ document.body.classList.remove("bars-scrolling"); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
/* 大改1: 离开聊天页停位置采样器（app_picker 后加载，调用时已可用） */
try{ if(previousNav === "chat" && n !== "chat" && typeof window.__barSamplerStop === "function") window.__barSamplerStop(); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
/* v42 底栏 4 栏：蒸馏/穿越/写卡 归「创作」，设置归「我的 · 设置」；老路由名照常可用，只是高亮落到所属栏 */
const _navTab = ({distill:"create", traverse:"create", writer:"create", tasks:"create", settings:"me"})[n] || n;
mainnav.querySelectorAll("button").forEach(b=>
b.classList.toggle("active", b.dataset.nav===_navTab));
try{ document.body.classList.toggle("nav-sub", n==="distill" || n==="traverse" || n==="writer"); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
window.scrollTo(0,0);
if(n==="fspkpreview"){ tabs.classList.add("hidden"); if(typeof window.__fspkPreviewMount === "function") window.__fspkPreviewMount(); }
else if(n==="product"){ if(typeof showHomeRoute === "function"){ showHomeRoute(); } else { tabs.classList.toggle("hidden",!RUN); RUN? setTab(TAB,true): showRuns(); } }
else if(n==="tasks"){ setNav("distill"); }
else if(n==="chat"){ tabs.classList.add("hidden"); (CHAT.name||CHAT.mode==="traverse"||CHAT.mode==="group") ? showChat() : showChatPicker(); }
else if(n==="study"){
  /* P0-r1：同修升为一级入口。路由由 app_study_router.js 负责；引擎整组按需加载，
   * 加载失败留在骨架页可重试，迟到回调由导航代次丢弃，不会盖回聊天。 */
  tabs.classList.add("hidden");
  titleEl.textContent = "同修"; subEl.textContent = "";
  if(typeof studyRouteShow === "function") studyRouteShow();
  else if(typeof showStudy === "function") showStudy();
}
else if(n==="traverse"){ tabs.classList.add("hidden"); showTraverse(); }
else if(n==="settings" || n==="me"){ tabs.classList.add("hidden"); window.__meFreshNav = true; showMe(opt);}
else if(n==="create"){ tabs.classList.add("hidden"); showCreateHub();}
else if(n==="writer"){ tabs.classList.add("hidden"); showWriter();}
else if(n==="distill"){
  tabs.classList.add("hidden"); titleEl.textContent="蒸馏"; subEl.textContent="手机端独立蒸馏";
  /* 蒸馏模块按需加载（23 个文件）：首屏不再为它付下载与解析。
     重复进入时 ensureGroup 复用同一个 Promise，不会重复请求。 */
  if(typeof DISTILL_UI !== "undefined"){ DISTILL_UI.show(); }
  else{
    const __distillTok = __navSeq;
    view.innerHTML = `<div class="empty">正在加载蒸馏模块…</div>`;
    RP_LAZY.ensureGroup("distill").then(function(){
      if(!__navStale(__distillTok) && NAV === "distill") DISTILL_UI.show();
    }).catch(function(e){
      if(__navStale(__distillTok)) return;
      const msg = (e && e.message) || (e == null ? "" : String(e));
      view.innerHTML = `<div class="empty">蒸馏模块加载失败<br><span style="font-size:calc(12px * var(--fs))">${esc(msg)}</span><br><button class="btn" style="margin-top:12px" onclick="setNav('distill')">重试</button></div>`;
    });
  }
}
if(previousNav !== n && !__swipeSwap){ Array.from(view.children || []).forEach(el=>el.classList.add("page-enter")); }
}
mainnav.querySelectorAll("button").forEach(b=>
b.addEventListener("click", ()=>{
  /* 底栏「同修」永远回到根页「今天」，不保留上次课堂/详情路由。 */
  if(b.dataset.nav === "study" && typeof openStudy === "function"){ openStudy("today"); return; }
  setNav(b.dataset.nav);
}));

async function boot(){
const D = window.__DATA__;
if(!D || !Array.isArray(D.index)){
view.innerHTML = `<div class="empty">数据未生成<br><span style="font-size:calc(12px * var(--fs))">请先运行 snapshot.py</span></div>`;
return;
}
INDEX = D.index;
/* llm-v2 W4：启动时按模式跑迁移/影子比对/降级回流（默认 legacy ⇒ 直接 skip，零行为变化） */
try{ if(typeof LLM!=="undefined" && LLM.v2) LLM.v2.boot(); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
/* v11：默认落点是世界层首页（现在/世界/书架）。开关关掉或模块缺失时回旧书架。 */
if(typeof showHomeRoute === "function") showHomeRoute(); else showRuns();
/* 2026-12-13 PF-1: 撤掉「空闲预取第一个 run」。实测首屏多背 1.01MB，
 * 而点第一本书本来就只多等一次本地读盘（ensureRun 依旧在 openRun/chatWith 里保证）。
 * 预热留给用户手势之后，首屏只付真正要画的资源。 */
}

