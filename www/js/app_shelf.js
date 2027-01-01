/* 浮生 · app 分段 02：书架/产物浏览（书目、人物列表、标签页）+ 红学三项展示
 * v41 从 app.js 原样迁出（原 app.js 第 107–575 行，代码未改动）。经典脚本：顶层 function 仍是全局，
 * 顶层 const/let 进共享的全局词法作用域（其它脚本可按裸名访问，但不挂 window）。
 * 加载顺序见 index.html：js/app_*.js 按编号紧挨在 app.js 之前，顺序即原 app.js 内的先后。 */
/* ================= 产物浏览 (原有) ================= */
function showRuns(){
tabs.classList.add("hidden"); /* 页签收口：书架不是书籍页，从阅读器/置顶等路径直达也要藏 */
__backAction = null;
titleEl.textContent = "浮生";
subEl.textContent = `${INDEX.length} 个蒸馏任务 · 离线浏览`;
view.innerHTML = shelfBodyHTML();
}
/* 书架主体 HTML（v11：世界层首页的「书架」段直接复用这一份，不再重写一套书墙） */
function shelfBodyHTML(){
if(!INDEX.length){
  let _empty = "";
  try{ if(typeof studyShelfCardHTML === "function") _empty = studyShelfCardHTML(); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  /* 空书架不死胡同：主入口宽卡 + 导入并排（v11）。模块未加载时退回原来的空态。 */
  let _wide = "";
  try{ if(typeof worldEmptyShelfHTML === "function") _wide = worldEmptyShelfHTML(); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  return _empty + (_wide || `<div class="empty">暂无任务</div>`);
}
/* v42：书架顶部「继续上次」横幅 + 「最近聊过」头像条（无记录时给空态），书封下挂结识进度 */
let _top = "";
try{ _top = shelfTopHTML(); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
/* 同修 v1：书架顶部「今日同修」卡。页面在 js/app_study.js，晚于本段加载，运行时才调用。 */
try{ if(typeof studyShelfCardHTML === "function") _top += studyShelfCardHTML(); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
return _top + `<div class="bookwall">` + INDEX.map(r=>{
let _pg = null; try{ _pg = shelfBookProgress(r); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
/* 共读 v5：只有这本书确实拿得到原著时才挂入口；无原著不渲染、不报错。 */
let _av = null;
try{ _av = (typeof RP_ORIG !== "undefined") ? RP_ORIG.availFor(r.run_id, r.novel) : null; }catch(e){ console.warn('[fusheng]', e && e.message || e); }
const _coread = (_av && typeof studyCoreadEntryHTML === "function") ? studyCoreadEntryHTML(_av) : "";
/* 改名只影响显示：封面索引仍按数据里的原名取，展示统一走 bookDisplayName。 */
const _disp = bookDisplayName(r.run_id, r.novel);
/* 剧本包（M8）：封面优先取包内图（blob URL，不用小说名做键，同名书不串）；徽标与删除按钮只对导入书出现。 */
const _fspk = !!r.fspk;
const _fspkCover = _fspk && window.FSPK_BOOK && window.FSPK_BOOK.coverFor ? window.FSPK_BOOK.coverFor(r.run_id) : null;
const cover = _fspkCover || (window.BOOKCOVER||{})[r.novel];
const _fspkBadge = _fspk
  ? ` · <span class="badge">${r.fspk_corrupt ? "损坏" : "导入"}</span>`
  : "";
const _fspkDel = _fspk && window.FSPK_BOOK
  ? `<button type="button" class="bw-ren bw-del" data-fspk-del="${esc(r.pack_id || "")}" title="删除剧本包及其聊天/存档">删除</button>`
  : "";
const coverHtml = cover
  ? `<img class="bw-cover" src="${esc(cover)}" alt="${esc(_disp)}封面" width="300" height="400" loading="lazy" onerror="this.onerror=null;this.src='bg/book_cover_default.jpg'">`
  : `<div class="bw-cover-default"><img src="bg/book_cover_default.jpg" alt="" width="300" height="400" loading="lazy"><span>${esc(_disp)}</span></div>`;
const _ops = `<div class="bw-ops">`
  + `<button type="button" class="bw-ren" onclick="event.stopPropagation();bookRenameAsk('${jq(r.run_id)}','${jq(r.novel)}')">改名</button>`
  + (bookNameIsCustom(r.run_id) ? `<button type="button" class="bw-ren" onclick="event.stopPropagation();bookRenameResetAsk('${jq(r.run_id)}','${jq(r.novel)}')">恢复原名</button>` : "")
  /* 剧本包分享（M2）：只挂 data-*，点击走 fspk_export.js 的捕获阶段委托（不拼 onclick）。 */
  + `<button type="button" class="bw-ren" data-fspk-share="${esc(r.run_id)}" title="导出为剧本包（.fusheng.zip）">分享</button>`
  + _fspkDel
  + `</div>`;
return `
<div class="bw-card"${_fspk ? ` data-fspk-book="${esc(r.run_id)}"` : ""} onclick="openRun('${jq(r.run_id)}')">
${coverHtml}
<div class="bw-info">
<div class="bw-name">${esc(_disp)}</div>
<div class="bw-meta">${r.characters.length} 角色${r.has_plot?" · 剧情":""}${r.has_worldcard?" · 世界卡":""}${_fspkBadge}${_fspk && r.unofficial ? ` · 未验证作者` : ""}</div>
${_coread}
${_pg?`<div class="bw-prog" role="progressbar" aria-label="已结识 ${_pg.met}/${_pg.total} 人" aria-valuenow="${_pg.pct}" aria-valuemin="0" aria-valuemax="100"><i style="width:${_pg.pct}%"></i></div><div class="bw-progt">已结识 ${_pg.met}/${_pg.total} 人</div>`:""}
${_ops}
</div>
</div>`;}).join("") + `</div>`
  /* 剧本包导入（M5）：入口条由 fspk_entry.js 提供；与上传区并列，只挂 data-*，不拼 onclick。 */
  + (typeof fspkImportBarHTML === "function" ? fspkImportBarHTML() : "")
  + (typeof uploadShelfHTML === "function" ? uploadShelfHTML() : "");
}

/* ================= 书名显示名（改名只改显示名，不动 id / runId / 数据键） =================
 * 内置书（data index）：覆盖表 nd_book_names_v1，按 run_id 记 {name, orig}；
 * 导入剧本包（DISTILL_PACKAGE）：显示名写 pkg.displayName，原名始终是 pkg.novel。
 * 包内 novel / fileName / 断点指纹仍是原名，重蒸与续蒸匹配不受改名影响。
 * 所有展示点统一走 bookDisplayName(id, fallback)，id 可传 run_id / distill_<pkgId> / <pkgId>。 */
var BOOKNAME_KEY = "nd_book_names_v1";
function bookNameOverrides(){
  try{ var m = JSON.parse(localStorage.getItem(BOOKNAME_KEY) || "{}");
    /* P5 打磨：数组也是 typeof object —— 毒数据直通会让 bookNameSave
     * 把挂在数组上的覆盖属性 JSON.stringify 掉，改名谎报成功、重载即丢 */
    return (m && typeof m === "object" && !Array.isArray(m)) ? m : null; }
  catch(e){ return null; }
}
function bookNameSave(m){
  try{ localStorage.setItem(BOOKNAME_KEY, JSON.stringify(m)); return true; }
  catch(e){ console.warn('[fusheng]', e && e.message || e); return false; }
}
function bookNameKey(id){
  var s = String(id == null ? "" : id);
  if(s.indexOf("distill_") === 0) return "pkg:" + s.slice(8);
  if(s.indexOf("pkg_") === 0) return "pkg:" + s;
  try{
    if(typeof DISTILL_PACKAGE !== "undefined" && DISTILL_PACKAGE.getPackage && DISTILL_PACKAGE.getPackage(s))
      return "pkg:" + s;
  }catch(e){ /* 包模块未加载：按内置书处理 */ }
  return "run:" + s;
}
function bookNamePkg(id){
  try{
    var key = bookNameKey(id);
    if(key.indexOf("pkg:") !== 0) return null;
    if(typeof DISTILL_PACKAGE === "undefined" || !DISTILL_PACKAGE.getPackage) return null;
    return DISTILL_PACKAGE.getPackage(key.slice(4)) || null;
  }catch(e){ return null; }
}
/* 统一显示名：覆盖表 > 包 displayName > 包 novel > 调用方 fallback */
function bookDisplayName(id, fallback){
  fallback = String(fallback == null ? "" : fallback);
  try{
    var key = bookNameKey(id);
    var m = bookNameOverrides();
    if(m && m[key] && m[key].name) return String(m[key].name);
    if(key.indexOf("pkg:") === 0){
      var pkg = bookNamePkg(key.slice(4));
      if(pkg && pkg.displayName) return String(pkg.displayName);
      if(pkg && pkg.novel) return String(pkg.novel);
    }
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  return fallback;
}
function bookNameIsCustom(id){
  try{
    var key = bookNameKey(id);
    if(bookNameOverrides()[key]) return true;
    var pkg = bookNamePkg(key.slice(4));
    return !!(pkg && pkg.displayName);
  }catch(e){ return false; }
}
/* 原名：包取 pkg.novel；内置书取首次改名时记下的 orig，没记过就用 fallback */
function bookNameOriginal(id, fallback){
  fallback = String(fallback == null ? "" : fallback);
  var pkg = bookNamePkg(id);
  if(pkg && pkg.novel) return String(pkg.novel);
  try{
    var rec = bookNameOverrides()[bookNameKey(id)];
    if(rec && rec.orig) return String(rec.orig);
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  return fallback;
}
/* 重名校验的对照集：当前所有书的显示名（排除自己） */
function bookNameAll(excludeKey){
  var out = [];
  try{
    (typeof INDEX !== "undefined" ? INDEX : []).forEach(function(r){
      out.push({key: bookNameKey(r.run_id), name: bookDisplayName(r.run_id, r.novel)});
    });
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  try{
    if(typeof DISTILL_PACKAGE !== "undefined" && DISTILL_PACKAGE.listPackages){
      DISTILL_PACKAGE.listPackages().forEach(function(p){
        out.push({key: bookNameKey(p.id), name: bookDisplayName("distill_" + p.id, p.novel)});
      });
    }
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  return out.filter(function(x){ return x.key !== excludeKey; });
}
/* 改名：空名/超长/重名一律拒绝；同名于原名视为恢复。返回 {ok, name|msg} */
function bookRenameApply(id, name, fallback){
  var key = bookNameKey(id);
  var trimmed = String(name == null ? "" : name).trim();
  if(!trimmed) return {ok:false, msg:"书名不能为空"};
  if(trimmed.length > 30) return {ok:false, msg:"书名最多 30 个字"};
  var dup = bookNameAll(key).some(function(x){ return x.name === trimmed; });
  if(dup) return {ok:false, msg:"已经有同名书籍：" + trimmed};
  try{
    if(key.indexOf("pkg:") === 0){
      var pid = key.slice(4);
      var pkg = (typeof DISTILL_PACKAGE !== "undefined" && DISTILL_PACKAGE.getPackage) ? DISTILL_PACKAGE.getPackage(pid) : null;
      if(!pkg) return {ok:false, msg:"剧本包不存在"};
      if(trimmed === String(pkg.novel || "")) return bookRenameReset(id, fallback);
      pkg.displayName = trimmed;
      if(!DISTILL_PACKAGE.updatePackage || DISTILL_PACKAGE.updatePackage(pkg) === false) return {ok:false, msg:"改名保存失败"};
    }else{
      var orig = bookNameOriginal(id, fallback);
      if(trimmed === orig) return bookRenameReset(id, fallback);
      var m = bookNameOverrides();
      if(!m) return {ok:false, msg:"书名记录读取失败，未改写原记录"};
      m[key] = {name: trimmed, orig: orig, at: Date.now()};
      if(!bookNameSave(m)) return {ok:false, msg:"改名保存失败"};
    }
    return {ok:true, name: trimmed};
  }catch(e){ return {ok:false, msg:"改名失败：" + (e && e.message || e)}; }
}
/* 恢复原名：内置书删覆盖项，包删 displayName（包 meta 原样保留） */
function bookRenameReset(id, fallback){
  var key = bookNameKey(id);
  try{
    if(key.indexOf("pkg:") === 0){
      var pid = key.slice(4);
      var pkg = (typeof DISTILL_PACKAGE !== "undefined" && DISTILL_PACKAGE.getPackage) ? DISTILL_PACKAGE.getPackage(pid) : null;
      if(!pkg) return {ok:false, msg:"剧本包不存在"};
      if(pkg.displayName){
        delete pkg.displayName;
        if(!DISTILL_PACKAGE.updatePackage || DISTILL_PACKAGE.updatePackage(pkg) === false) return {ok:false, msg:"恢复原名保存失败"};
      }
      return {ok:true, name: String(pkg.novel || fallback || "")};
    }
    var m = bookNameOverrides();
    if(!m) return {ok:false, msg:"书名记录读取失败，未改写原记录"};
    /* P2 打磨：写失败（配额/异常）不能谎报恢复成功——之前删了内存副本就 return ok，
     * 库里覆盖还在，重载后名字回弹，与 bookRenameApply 的检查口径(:176)不一致 */
    if(m[key]){ delete m[key]; if(!bookNameSave(m)) return {ok:false, msg:"恢复失败：本地存储写入出错，请重试"}; }
    return {ok:true, name: bookNameOriginal(id, fallback)};
  }catch(e){ return {ok:false, msg:"恢复失败：" + (e && e.message || e)}; }
}
/* 改名后只重画当前书架（旧首页 / 世界层首页都覆盖） */
function bookRefreshShelf(){
  try{
    if(typeof NAV !== "undefined" && NAV === "product"){
      /* 按当前书架外壳刷新：旧书架可能留着上次打开的 RUN，
       * showHomeRoute 会据此跳回书页，导致保存成功却看不到新名。 */
      if(typeof document !== "undefined" && document.querySelector("#whroot") && typeof showHomeRoute === "function") showHomeRoute();
      else if(typeof showRuns === "function") showRuns();
    }
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
}
window.bookRenameAsk = async (id, fallback)=>{
  var cur = "";
  try{ cur = bookDisplayName(id, fallback); }catch(e){ cur = String(fallback == null ? "" : fallback); }
  var name = null;
  try{ name = await uiPrompt("给书改名", "只改显示名，不影响角色、聊天记录和存档。", cur, {maxlength:30}); }
  catch(e){ return false; }
  if(name == null) return false;
  var r = bookRenameApply(id, name, fallback);
  if(!r.ok){ try{ rpToast(r.msg); }catch(e){ console.warn('[fusheng]', e && e.message || e); } return false; }
  try{ rpToast("已改名为《" + r.name + "》"); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  bookRefreshShelf();
  return true;
};
window.bookRenameResetAsk = async (id, fallback)=>{
  var orig = bookNameOriginal(id, fallback);
  var ok = false;
  try{ ok = await uiConfirm("恢复原名", "把显示名恢复为《" + esc(orig) + "》？", "恢复"); }
  catch(e){ return false; }
  if(!ok) return false;
  var r = bookRenameReset(id, fallback);
  if(!r.ok){ try{ rpToast(r.msg); }catch(e){ console.warn('[fusheng]', e && e.message || e); } return false; }
  try{ rpToast("已恢复原名"); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  bookRefreshShelf();
  return true;
};

function openRun(runId){
/* P2-4: data.js 截断/损坏时给可读提示（与 boot 一致），不许 TypeError 白屏 */
const D = window.__DATA__;
if(!D || !D.runs){ view.innerHTML = `<div class="empty">数据未生成<br><span style="font-size:calc(12px * var(--fs))">请先运行 snapshot.py</span></div>`; return; }
RUN = D.runs[runId];
if(!RUN){
  /* run 数据按需加载：占位 → ensureRun → 重放本函数；仍缺失才是真缺失 */
  if(guardRun(runId, function(){ openRun(runId); })) return;
  view.innerHTML = `<div class="empty">该任务数据缺失</div>`; return;
}
tabs.classList.remove("hidden");
setTab("chars");
}

/* 书页副标题：人话元信息（角色数 / 有原著可读 / 剧情线 / 世界卡），
   不露内部 run_id 与分块数（那是管线黑话，用户看不懂）。 */
function runSubText(){
const parts = [];
try{
const idx = (typeof INDEX !== "undefined" ? INDEX : []).find(r=>r && r.run_id===RUN.run_id);
const n = (idx && idx.characters && idx.characters.length) || (RUN.profiles||[]).length;
if(n) parts.push(n + " 位角色");
let av = null;
try{ av = (typeof RP_ORIG !== "undefined") ? RP_ORIG.availFor(RUN.run_id, RUN.novel) : null; }catch(e){ console.warn('[fusheng]', e && e.message || e); }
if(av) parts.push("有原著可读");
if(idx && idx.has_plot) parts.push("有剧情线");
if(idx && idx.has_worldcard) parts.push("有世界卡");
}catch(e){ console.warn('[fusheng]', e && e.message || e); }
return parts.join(" · ");
}

function setTab(t, keep){
__backAction = null;
TAB = t;
tabs.querySelectorAll("button").forEach(b=>
b.classList.toggle("active", b.dataset.tab===t));
titleEl.textContent = bookDisplayName(RUN.run_id, RUN.novel);
subEl.textContent = runSubText();
if(t==="chars") showChars();
else if(t==="outline") showOutline();
else if(t==="relations") showRelations();
else if(t==="storyline") showStoryline();
else if(t==="world") showWorldcard();
else showMore();
prependRunBanner();
}
/* 书封面横幅：run 详情各 tab 顶部统一展示（无封面则不展示） */
function prependRunBanner(){
/* 原著入口（2026-12-03 书架一期）：这本书有可读原著（内置或同名上传）时挂「读原著」 */
try{
const av = (typeof RP_ORIG !== "undefined" && RUN) ? RP_ORIG.availFor(RUN.run_id, RUN.novel) : null;
if(av && view && !view.querySelector(".runread"))
  view.insertAdjacentHTML("afterbegin",
  `<div class="runread"><button class="btn ghost" onclick="openReaderFromRun('${jq(av.bookId)}','${jq(RUN.run_id)}')">${icon("books")} 读原著 · 《${esc(av.title)}》</button></div>`);
}catch(e){ console.warn('[fusheng]', e && e.message || e); }
try{
const cover = (window.BOOKCOVER||{})[RUN.novel];
if(!cover || !view) return;
if(view.firstElementChild && view.firstElementChild.classList.contains("runbanner")) return;
view.insertAdjacentHTML("afterbegin",
`<div class="runbanner"><img src="${esc(cover)}" alt="${esc(bookDisplayName(RUN.run_id, RUN.novel))}封面" width="1600" height="700" fetchpriority="high" decoding="async" onerror="this.onerror=null;this.src='bg/book_cover_default.jpg'"></div>`);
}catch(e){ console.warn('[fusheng]', e && e.message || e); }
}
tabs.querySelectorAll("button").forEach(b=>
b.addEventListener("click", ()=>setTab(b.dataset.tab)));

/* 横滑轨道两端渐隐（P0-12 顶部标签行 / P1-23 chips 轨道）。
   纯 CSS 不知道轨道还有没有内容，所以用一个轻量 scroll/resize 监听维护
   .xedge-l / .xedge-r 两个类，由 CSS 变量把 mask 的渐隐长度在 0↔28px 之间切。
   scroll-snap 让一格一格停，触屏不再"滑到一半不知道停哪"。 */
function bindEdgeFade(el, snap){
  if(!el || el.__edgeFadeBound) return;
  el.__edgeFadeBound = true;
  if(snap) el.classList.add("xsnap");
  const upd = ()=>{
    const over = el.scrollWidth - el.clientWidth;
    el.classList.toggle("xedge-l", over > 2 && el.scrollLeft > 2);
    el.classList.toggle("xedge-r", over > 2 && el.scrollLeft < over - 2);
  };
  el.addEventListener("scroll", upd, {passive:true});
  if(typeof ResizeObserver === "function") new ResizeObserver(upd).observe(el);
  setTimeout(upd, 0);
  el.__edgeFadeUpdate = upd;
}
window.bindEdgeFade = bindEdgeFade;
window.refreshEdgeFades = (root)=>{
  (root||document).querySelectorAll("[data-xfade]").forEach(el=>{
    if(!el.__edgeFadeBound) bindEdgeFade(el, false);
    else if(el.__edgeFadeUpdate) el.__edgeFadeUpdate();
  });
};
bindEdgeFade(tabs, true);   /* #tabs：6 个标签在 360px 下放不下，"更多"被硬切 */

function tagline(p){
/* 兼容两种档案格式: 红楼 `- **core_identity**: ...` / 水浒 `- core_identity: ...`
 * P1 打磨：坏档案（md 缺失/非字符串）返空串。charList 里裸调本函数，
 * 一个坏条目就能炸掉整面人物墙，这里收口。 */
const src = (p && typeof p.md === "string") ? p.md : "";
const m = src.match(/(?:\*\*)?core_identity(?:\*\*)?:\s*([^\n]+)/)
|| src.match(/(?:\*\*)?core_traits(?:\*\*)?:\s*([^\n]+)/);
if(!m) return "";
const s = m[1].trim();
if(s.length <= 46) return s;
/* 按标点截断，避免"门户的…"这种半截词；CSS line-clamp 负责补 … */
const cut = s.slice(0, 46);
const pm = cut.match(/.*[，。；、！？]/);
return pm ? pm[0] : cut;
}
/* Janitor 式角色卡片网格 (v24) */
function charCoverCls(name){ let h=0; const s2=String(name||"?"); for(let i=0;i<s2.length;i++) h=(h*31+s2.charCodeAt(i))>>>0; return "cc"+(h%4); }
/* P2-26：alt 原本一律空串，读屏只会念一串"图片"。有真画像就给名字；
   默认剪影（avatar_default.jpg）是纯装饰 —— 名字就在下方正文里，标 aria-hidden 不重复朗读。
   注：这段注释不能塞进下面 return 的 `+` 链中间 —— 注释两侧的 `+` 会被解析成一元正号。 */
/* 2026-11-03 图主导重排（用户看选角页截图拍板）：封面加高成主角，名字与统计
 * 压在封面底部渐变上（.covermeta），正文只留一行钩子 + 操作按钮；
 * 没有钩子也没有按钮时不渲染正文，卡片就是纯封面，不留空黑。 */
function charCardHTML(o){
return `<div class="charcard">`
+ (o.oncard?`<button type="button" class="charcard-hit" aria-label="${esc(o.name)}" onclick="${o.oncard}"></button>`:"")
+ `<div class="charcover ${charCoverCls(o.name)}">`
+ (o.tag?`<div class="tag">${esc(o.tag)}</div>`:"")
 + (o.img?`<img class="charimg" src="${esc(o.img)}" alt="${esc(o.name)}的画像" width="360" height="540" loading="lazy" decoding="async" onerror="this.onerror=null;this.src='bg/avatar_default.jpg'">`
        :`<img class="charimg" src="bg/avatar_default.jpg" alt="" aria-hidden="true" width="360" height="540" loading="lazy" decoding="async">`)
+ `<div class="covermeta"><div class="n">${esc(o.name)}</div>`
+ (o.stat?`<div class="statline">${esc(o.stat)}</div>`:"")
+ `</div></div>`
+ ((o.sum || o.ops) ? `<div class="charbody">`
+ (o.sum?`<div class="s" title="${esc(o.sum)}">${esc(o.sum)}</div>`:"")
+ (o.ops?`<div class="ops">${o.ops}</div>`:"")
+ `</div>` : "")
+ `</div>`;
}
// 角色卡画像: 查 window.CHARIMG (www/data/charimg.js), 无图返回 ""
function charImg(novel, name){
const m = window.CHARIMG||{};
return m[(novel||"")+"|"+(name||"")]||"";
}
function charSumFor(runId, name){
try{
if(runId==="custom"){
const c=(RP_WRITER.getCustomChars()||[]).find(x=>x.name===name);
if(c&&c.fields&&c.fields.core_identity) return String(c.fields.core_identity).slice(0,46);
}
const cards=((window.__DATA__&&window.__DATA__.rp_cards)||{})[runId]||[];
const cd=cards.find(x=>x.name===name);
if(cd){ const d=cd.description||cd.personality||""; if(d) return String(d).slice(0,46); }
const run=((window.__DATA__||{}).runs||{})[runId]||{};
const p=(run.profiles||[]).find(x=>x.name===name);
if(p) return tagline(p);
}catch(e){ console.warn('[fusheng]', e && e.message || e); }
return "";
}
function showChars(){
const q = `<div class="searchwrap"><input id="q" placeholder="搜索人物…" oninput="filterChars(this.value)"></div>`;
view.innerHTML = `<div class="btnrow" style="margin-bottom:10px"><button class="btn ghost" onclick="groupPicker()">${icon("users")} 发起群聊</button></div>`
+ q + `<div id="clist">` + charList(RUN.profiles) + `</div>`;
}
/* B8 群聊成员来源。蒸馏 run 走 RUN.profiles; 导入卡组队走 allChars() 里的 imported 卡。
 * 两个入口共用 GROUP_CTX + startGroupChat, 所以 CHAT.runId 不再硬取 RUN.run_id ——
 * 导入卡群聊压根没有 run, CHAT.runId 恒为 "imported", 而 RP.findCard("imported", name)
 * 有专门分支(rp/chat.js), 群聊 prompt / soul / 世界书都能照常解析到卡, 不需要真 run。
 * allChars() 里的其它 runId(蒸馏 runId / custom)不混进来: 群聊只有一个 CHAT.runId,
 * 混编会让 findCard 用错源去查名字。 */
let GROUP_CTX = {runId:null, members:[], label:"", back:null};
/* 群聊可选成员卡片(两个入口共用渲染): pool 已是 {name, novel} 列表 */
function groupPickCards(pool){
  return pool.map(p=>`<label class="pickcard"><input type="checkbox" value="${esc(p.name)}">
${avatarHTML(null, p.name, "sm")}<div class="name">${esc(p.name)}</div>
${p.novel?`<div class="meta">${esc(p.novel)}</div>`:""}</label>`).join("");
}
window.groupPicker = ()=>{
__backAction = ()=>setTab("chars");
GROUP_CTX = {runId: RUN.run_id, members: RUN.profiles.map(p=>p.name), label: RUN.novel, back: ()=>setTab("chars")};
titleEl.textContent = "选择群聊成员"; subEl.textContent = RUN.novel + " · 至少选 2 人";
view.innerHTML = `<button class="back" onclick="setTab('chars')">${icon("back")} 返回人物</button>
<div id="gpick">` + groupPickCards(RUN.profiles.map(p=>({name:p.name, novel:""}))) + `</div>
<div class="field"><label>角色关系（可选，每行一条，格式：A是B的C）${RP_AIFILL.btn("grel_in","群聊角色关系","每行一条，格式：A是B的C，3~6条","群聊成员："+RUN.profiles.map(p=>p.name).join("、")+"；小说《"+RUN.novel+"》")}</label>
<textarea id="grel_in" rows="2" placeholder="林黛玉是贾宝玉的表妹"></textarea></div>
<div class="hint" style="margin:0 0 6px">关系会注入每轮群聊 prompt；建群后也可在群聊抽屉 → 角色关系里增删。</div>
<div class="actionbar"><button class="btn" style="flex:1" onclick="startGroupChat()">开始群聊</button></div>
<div style="height:76px"></div>`;
window.scrollTo(0,0);
};
/* 与其它导入卡组队 (B8): 成员来自 allChars() 里的导入卡, 不依赖任何蒸馏 run。
 * 导入卡之间没有共用的原著产物(静态关系/章节/世界卡), 这里直说 —— 不编造, 也不假装是故障。 */
window.importedGroupPicker = ()=>{
const pool = (allChars() || []).filter(c => c.runId === "imported");
if(pool.length < 2){
__backAction = ()=>showChatPicker();
titleEl.textContent = "与其它导入卡组队"; subEl.textContent = "";
view.innerHTML = `<button class="back" onclick="showChatPicker()">${icon("back")} 返回</button>
<div class="empty">导入卡还不足 2 张<br>
<span style="font-size:calc(12px * var(--fs))">群聊至少需要 2 个角色。去「写卡 / 导入」再加一张。</span>
<br><button class="btn" style="margin-top:10px" onclick="setNav('writer')">去写卡</button></div>`;
window.scrollTo(0,0);
return;
}
__backAction = ()=>showChatPicker();
GROUP_CTX = {runId: "imported", members: pool.map(c=>c.name), label: "导入卡", back: ()=>showChatPicker()};
titleEl.textContent = "与其它导入卡组队"; subEl.textContent = "导入卡 · 至少选 2 张";
view.innerHTML = `<button class="back" onclick="showChatPicker()">${icon("back")} 返回</button>
<div id="gpick">` + groupPickCards(pool) + `</div>
<div class="field"><label>角色关系（可选，每行一条，格式：A是B的C）${RP_AIFILL.btn("grel_in","群聊角色关系","每行一条，格式：A是B的C，3~6条","群聊成员："+pool.map(c=>c.name).join("、")+"；均为导入卡，没有共同原著")}</label>
<textarea id="grel_in" rows="2" placeholder="A是B的师兄"></textarea></div>
<div class="hint" style="margin:0 0 6px">关系会注入每轮群聊 prompt；建群后也可在群聊抽屉 → 角色关系里增删。导入卡之间没有共用的静态人物关系，这里写什么就是什么，AI 不会替你补。</div>
<div class="actionbar"><button class="btn" style="flex:1" onclick="startGroupChat()">开始群聊</button></div>
<div style="height:76px"></div>`;
window.scrollTo(0,0);
};
window.startGroupChat = ()=>{
const sel = Array.from(document.querySelectorAll("#gpick input:checked")).map(i=>i.value);
/* 只认 GROUP_CTX.members 里有的名字: 页面上的复选框就是这些, 但仍做一次交集,
   避免 GROUP_CTX 与 DOM 不同步时把陌生名字写进群成员。 */
const ok = sel.filter(n => GROUP_CTX.members.indexOf(n) >= 0);
if(sel.length < 2){ rpToast("至少选 2 个人才能群聊"); return; }
if(ok.length !== sel.length){ rpToast("选中的成员已失效，请重新进入选择"); return; }
if(!GROUP_CTX.runId){ rpToast("群聊成员来源已失效，请重新进入"); return; }
/* runId 取自 GROUP_CTX（蒸馏 run 的 RUN.run_id, 或导入卡组的 "imported"），不再硬置 */
CHAT = {mode:"group", runId: GROUP_CTX.runId, name:null, members: ok, forcedSpeaker:null,
  hostEnabled:true, hostState:null};
/* v13：建群即登记，课后复盘可找到这本书的群。 */
try{ if(typeof ND_STUDY !== "undefined" && typeof ND_STUDY.registerGroupChat === "function") ND_STUDY.registerGroupChat(CHAT.runId, ok); }
catch(e){ console.warn('[fusheng]', e && e.message || e); }
/* Tier3-22: 建群时可选设定角色关系（"A是B的C" 每行一条），注入群聊 prompt */
try{
const gkey = ok.slice().sort().join("_");
const relText = ((document.getElementById("grel_in")||{}).value || "").trim();
if(relText && typeof RP_GROUP!=="undefined"){
const pr = RP_GROUP.parseRelLines(relText, ok);
pr.ok.forEach(r=>RP_GROUP.addRel(CHAT.runId, gkey, r.a, r.b, r.rel));
if(pr.bad) uiMessage("角色关系", "已设定 " + pr.ok.length + " 条角色关系，" + pr.bad + " 行格式不对被跳过（正确格式：A是B的C）。");
}
}catch(e){ console.warn('[fusheng]', e && e.message || e); }
loadPov();
setNav("chat");
};
function charList(ps){
if(!ps.length) return uiEmptyState({title:"暂无人物卡", reason:"这本书还没有可开聊的人物档案。", primaryLabel:"去写一张角色卡", primaryAction:"setNav('writer')", secondaryLabel:"回到书架", secondaryAction:"setNav('product')", icon:"人"});
return `<div class="chargrid">` + ps.map(p=>{let _st2="";
try{
if(typeof RP_STATS !== "undefined"){
const _s2 = RP_STATS.get(RUN.run_id, p.name);
if(_s2.s > 0) _st2 = "开局" + _s2.s + "次 · 平均" + RP_STATS.avgTurns(_s2).toFixed(0) + "轮/局";
}
}catch(e){ console.warn('[fusheng]', e && e.message || e); }
let _sp = false;
try{ _sp = typeof RP_SCENEPLAY !== "undefined" && RP_SCENEPLAY.isOn(RUN.run_id, p.name); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
return charCardHTML({
name:p.name, tag:RUN.novel, img:charImg(RUN.novel, p.name), sum:tagline(p)||"人物档案", stat:_st2,
oncard:`openChar('${jq(p.name)}')`,
ops:`<button class="go" onclick="event.stopPropagation();chatWith('${jq(RUN.run_id)}','${jq(p.name)}')">开聊</button>`
+`<button class="${_sp?"go":""}" onclick="event.stopPropagation();chatWithScene('${jq(RUN.run_id)}','${jq(p.name)}')">${_sp?"入戏中":"入戏"}</button>`
+`<button onclick="event.stopPropagation();openChar('${jq(p.name)}')">详情</button>`
});}).join("") + `</div>`;
}
/* v37: 轻量防抖（角色过滤 / 场景文本）。搜索框保持同步：test_chatsearch 依赖同步语义。 */
function debounce(fn, ms){
  var t = 0;
  return function(){
    var args = arguments, self = this;
    clearTimeout(t);
    t = setTimeout(function(){ fn.apply(self, args); }, ms);
  };
}
window.filterChars = (function(){
const refresh = debounce((kw, el, input, run)=>{
/* 输入时捕获页面归属；同名节点重建、换书或输入改变后，迟到任务必须失效。 */
if(!el || !input || el !== $("#clist") || input !== $("#q") ||
run !== RUN || input.value !== kw || !run || !Array.isArray(run.profiles)) return;
const items = run.profiles.filter(p=>p && String(p.name==null?"":p.name).includes(kw));
el.innerHTML = charList(items);
}, 150);
return (kw)=>refresh(kw, $("#clist"), $("#q"), RUN);
})();
window.openChar = (name)=>{
/* P4 打磨：查无此人（坏数据/迟到 onclick）回落人物页，不再 p.name 白屏 */
const p = (RUN && Array.isArray(RUN.profiles) ? RUN.profiles : []).find(x=>x && x.name===name);
if(!p){ try{ setTab("chars"); }catch(e){ console.warn('[fusheng]', e && e.message || e); } return; }
__backAction = ()=>setTab("chars");
titleEl.textContent = p.name; subEl.textContent = RUN.novel;
const cimg = charImg(RUN.novel, p.name);
view.innerHTML = `<button class="back" onclick="setTab('chars')">${icon("back")} 返回人物</button>
${cimg?`<a class="charhero-link" href="${esc(cimg)}" target="_blank" rel="noopener noreferrer" aria-label="查看${esc(p.name)}画像原图"><img class="charhero" src="${esc(cimg)}" alt="${esc(p.name)}画像" width="600" height="800" fetchpriority="high" decoding="async" onerror="this.onerror=null;this.src='bg/avatar_default.jpg'"><span>查看原图</span></a>`:""}
<div class="btnrow" style="margin-bottom:10px"><button class="btn ghost" onclick="genPortrait('${jq(RUN.run_id)}','${jq(p.name)}')">${icon("palette")} 生成立绘</button></div>
<div class="card md">${md(p.md)}</div>
${charForetell(p.name)}
<div style="height:76px"></div>
<div class="actionbar"><button class="btn" style="flex:1" onclick="chatWith('${jq(RUN.run_id)}','${jq(p.name)}')">和 ${esc(p.name)} 聊天</button></div>`;
window.scrollTo(0,0);
};

function showOutline(){
const secs = RUN.sections.map((s,i)=>`
<div class="sec-card"><div class="sec-num">${i+1}</div>
<div><div class="t">${esc(s.title)}</div>
<div class="r2">${esc(s.chunk_range||"")}</div></div></div>`).join("");
view.innerHTML = `
${RUN.outline_md?`<div class="card md">${md(RUN.outline_md)}</div>`:""}
<h2 class="sec">分段大纲 · ${RUN.sections.length} 段</h2>
${secs || `<div class="empty">暂无分段大纲</div>`}`;
}

/* 关系卡章节范围：数据里是 ch001 / ch133-1 这类内部编号，
   展示成人话「跨第 1–133 回」/「第 5 回」；解析不出数字就返回空串（不显示）。 */
function relChapterText(vc){
const num = (s)=>{ const m = String(s==null?"":s).match(/\d+/); return m ? parseInt(m[0], 10) : null; };
const a = num(vc[0]), b = num(vc[vc.length-1]);
if(a == null) return "";
if(b == null || b === a) return "第 " + a + " 回";
return "跨第 " + a + "–" + b + " 回";
}

function showRelations(){
view.innerHTML = RUN.relations.map(r=>{
const m = r.metrics||{};
const bar = (label,v,color)=> v==null?"":`
<div class="kv"><span>${label}</span><span style="color:${color}">${Math.round(v*100)}%</span></div>
<div class="meter"><i style="width:${Math.round(v*100)}%;background:${color}"></i></div>`;
const vcText = (r.valid_chapters&&r.valid_chapters.length) ? relChapterText(r.valid_chapters) : "";
const badges = [
r.co_occurrence_count?`<span class="badge">同现 ${r.co_occurrence_count} 次</span>`:"",
vcText?`<span class="badge">${esc(vcText)}</span>`:""
].join("");
return `<div class="rel">
<div class="rel-top">
${avatarHTML(null, r.source_character)}
<div style="flex:1"><div class="pair">${esc(r.source_character)} ↔ ${esc(r.target_character)}</div></div>
${avatarHTML(null, r.target_character)}
</div>
<div class="sum">${esc(r.relationship_summary||"")}</div>
${bar("信任",m.trust_level,"#5b9bb5")}${bar("好感",m.affection_level,"var(--gold)")}${bar("冲突",m.conflict_potential,"#c4573b")}
${badges?`<div class="rel-badges">${badges}</div>`:""}
</div>`;
}).join("") || `<div class="empty">暂无关系数据</div>`;
}

/* ============ P0 红学三项展示 (run 侧已蒸馏, App 只做展示, 不进 prompt) ============ */
function methodologyCard(){
if((RUN||{}).run_id !== "honglou_full") return ""; /* P0 红学三项红楼专属 */
const mo = RUN.methodology;
if(!mo) return "";
const layers = (mo.layers||[]).map(l=>`<div class="st">· ${esc(l)}</div>`).join("");
const unc = (mo.uncovered||[]).map(u=>`<span class="badge">${esc(u)}</span>`).join("");
const moFull = `<div class="kv"><span>文本边界</span></div><div class="st">${esc(mo.boundary||"")}</div>
<div class="kv"><span>学派站位</span></div><div class="st">${esc(mo.school||"")}</div>
<div class="kv"><span>三层隔离</span></div>${layers}
<div class="kv"><span>有意不做</span></div><div class="wb-keys">${unc}</div>
<div class="meta">后四十回相关内容一律标注版本边界，不采信情节。</div>`;
return `<div class="card"><div class="name">版本与方法论</div>
<div class="st">前八十回通行本为界，不采程高后四十回；只做人物与情节蒸馏；L1 实证 / L2 引用 / L3 推测三层隔离。</div>
<button class="foldtoggle" onclick="var d=this.nextElementSibling;var h=d.classList.toggle('hidden');this.textContent=h?'展开全文':'收起';return false;">展开全文</button>
<div class="hidden">${moFull}</div></div>`;
}
function foretellHtml(){
if((RUN||{}).run_id !== "honglou_full") return ""; /* P0 红学三项红楼专属 */
const ft = RUN.foretell;
if(!ft || !ft.items || !ft.items.length) return "";
/* 同文本合并展示（如黛玉/宝钗合用一首判词）：只做展示层合并，数据不动 */
const merged = []; const seen = {};
ft.items.forEach(it=>{
const k = (it.text||"").replace(/\s+/g,"");
if(seen[k]){
const m = seen[k];
(it.characters||[]).forEach(c=>{ if(m.characters.indexOf(c)<0) m.characters.push(c); });
m.merged = true;
}else{
const c = Object.assign({}, it, {characters:(it.characters||[]).slice(), merged:false});
seen[k] = c; merged.push(c);
}
});
const items = merged.map(it=>{
const links = (it.foreshadowing_links||[]).length;
const title = it.merged ? it.characters.join("、") + "判词" : (it.title||"");
const note = it.merged ? "" : it.note;
return `<div class="rel"><div class="pair">${esc(title)}</div>
<div class="wb-keys"><span class="badge">${esc(it.type||"")}</span><span class="badge">${esc(it.collection||"")}</span>${links?`<span class="badge">应验链接 ${links}</span>`:""}</div>
<div class="st">${esc(it.text||"").replace(/\n/g,"<br>")}</div>
${note?`<div class="meta">${esc(note)}</div>`:""}</div>`;
}).join("");
return `<h2 class="sec">判词·红楼梦曲 · ${ft.items.length}</h2>`
+ `<div class="meta">曹雪芹原文内置预告（L1 文本实证），判词原文以第五回为准；应验链接指向伏笔条目。</div>` + items;
}
function zhipiHtml(){
if((RUN||{}).run_id !== "honglou_full") return ""; /* P0 红学三项红楼专属 */
const zp = RUN.zhipi;
if(!zp || !zp.items || !zp.items.length) return "";
const items = zp.items.map(it=>{
const beyond = !!it.reveals_beyond_scope;
return `<div class="rel"><div class="st">“${esc(it.text||"")}”</div>
<div class="wb-keys"><span class="badge">${esc(it.edition||"")}</span><span class="badge">${esc(it.chapter_ref||"")}</span>${beyond?`<span class="badge">版本边界</span>`:""}</div>
${(!beyond && it.relates_to)?`<div class="meta">关联：${esc(it.relates_to)}</div>`:""}
${beyond?`<div class="meta">透露八十回后情节，仅收录批语原文，不采信情节。</div>`:""}
${it.note?`<div class="meta">${esc(it.note)}</div>`:""}</div>`;
}).join("");
return `<h2 class="sec">脂批 · ${zp.items.length}</h2>`
+ `<div class="meta">清代脂批原文（公有领域），仅引用，不代表立场；不做身份考证。</div>` + items;
}
/* 人物详情页关联判词 */
function charForetell(name){
if((RUN||{}).run_id !== "honglou_full") return ""; /* P0 红学三项红楼专属 */
const ft = RUN.foretell;
if(!ft || !ft.items) return "";
const mine = ft.items.filter(it=>(it.characters||[]).indexOf(name)>=0);
if(!mine.length) return "";
return `<h2 class="sec">判词·红楼梦曲</h2>` + mine.map(it=>
`<div class="card"><div class="name">${esc(it.title||"")}</div>`
+ `<div class="wb-keys"><span class="badge">${esc(it.type||"")}</span><span class="badge">${esc(it.collection||"")}</span></div>`
+ `<div class="st">${esc(it.text||"").replace(/\n/g,"<br>")}</div></div>`).join("");
}

/* 2026-10-07: 因果事件 DAG 剧情线 (蒸馏管线 event_dag.json, 启发式)。
 * 懒加载 www/data/event_dag_<run_id>.js, 主干路径渲染为时间线。 */
let _dagCache = {};
let _dagWait = {}; /* P6: runId → 等待同一份在途 script 的渲染回调 */
async function openStorySimulator(button){
  const runId=RUN.run_id;
  button.disabled=true;
  try{
    if(!window.RP_SIMULATOR) await new Promise((resolve,reject)=>{
      const script=document.createElement('script');
      script.src='rp/simulator.js'; script.onload=resolve; script.onerror=reject;
      document.head.appendChild(script);
    });
    const wc=await loadWorldcard(runId);
    if(button.isConnected) RP_SIMULATOR.open(wc.directorDefinitions[0],window.__DATA__.rp_cards[runId]);
  }catch(e){ rpToast('模拟器或原著加载失败，请重试'); }
  finally{ button.disabled=false; }
}
function showStoryline(){
  const runId = RUN.run_id;
  view.innerHTML = skeletonHTML(3);
  const render = (dag, failed)=>{
    if(!dag || !dag.nodes || !dag.nodes.length){
      /* P2-5: 加载失败 ≠ 确实没有数据，分开文案并给重试 */
      view.innerHTML = failed
        ? `<div class="empty">剧情线数据加载失败<br><span style="font-size:calc(12px * var(--fs))">文件缺失或读取出错</span><br><button class="btn ghost" style="margin-top:10px" onclick="showStoryline()">重试</button></div>`
        : `<div class="empty">暂无剧情线数据</div>`;
      return;
    }
    const byId = {};
    dag.nodes.forEach(n=>{ byId[n.id] = n; });
    const paths = (dag.main_paths || []).slice(0, 3);
    const head = `<div class="card"><div class="kvline"><b>事件节点</b>：${dag.nodes.length} 个</div>`
      + `<div class="kvline"><b>因果边</b>：${(dag.edges || []).length} 条</div>`
      + `<div class="kvline"><b>主干剧情线</b>：${paths.length} 条</div>`
      + `<div style="color:var(--muted,#888);font-size:calc(12px * var(--fs));margin-top:6px">启发式因果图（关键词重叠+转折点加成），非人工定稿</div></div>`;
    const body = paths.map((p, pi)=>{
      const items = p.node_ids.map((nid)=>{
        const n = byId[nid] || {};
        const tp = n.kind === "turning_point";
        return `<div class="tl-item${tp ? " tp" : ""}">`
          + `<div class="tl-dot">${tp ? "◆" : "●"}</div>`
          + `<div class="tl-body"><div class="tl-text">${esc(n.text || "")}</div>`
          + `<div class="tl-meta">${esc(n.chunk_id || "")}${tp ? ' <span class="badge">转折点</span>' : ""}</div>`
          + `</div></div>`;
      }).join("");
      return `<h2 class="sec">主干 ${["一","二","三"][pi] || (pi+1)} · ${p.length} 个事件</h2>`
        + `<div class="tl">${items}</div>`;
    }).join("");
    const pilot=['honglou_full','qinganlu'].includes(runId)?'<button class="btn" onclick="openStorySimulator(this)">单变量模拟器</button>':'';
    view.innerHTML = pilot + head + body;
    window.scrollTo(0, 0);
  };
  if(_dagCache[runId]){ render(_dagCache[runId]); return; }
  /* file:// 下 fetch 不可用, 用 script 标签动态加载 (export 写 window.__DAG_<run_id>) */
  var gk = "__DAG_" + runId;
  if(window[gk]){ _dagCache[runId] = window[gk]; render(window[gk]); return; }
  /* 迟到守卫：TAB 不随底栏切页复位，用户点「我的」后回调仍会重放剧情线页。
   * 导航代次 + 仍在本 tab 双条件；数据照旧入缓存，回到本 tab 直接命中缓存。 */
  var navTok = (typeof __navToken === "function") ? __navToken() : 0;
  var stillHere = function(){ return TAB === "storyline" && RUN && RUN.run_id === runId && !(typeof __navStale === "function" && __navStale(navTok)); };
  /* P6 打磨：同 run 在途时不重插 script（重插=重复拉同一文件+多组悬挂节点），
   * 本次调用的 render 排队等在途回调统一触发；失败/成功都要清在途登记，
   * 否则「重试」会被永久卡死。 */
  var waiter = function(dag, failed){ if(stillHere()) render(dag, failed); };
  if(_dagWait[runId]){ _dagWait[runId].push(waiter); return; }
  var waiters = _dagWait[runId] = [waiter];
  var s = document.createElement("script");
  s.src = "data/event_dag_" + encodeURIComponent(runId) + ".js";
  s.onload = function(){ var dag = window[gk] || null; _dagCache[runId] = dag; delete _dagWait[runId]; waiters.forEach(function(f){ f(dag, false); }); };
  s.onerror = function(){ delete _dagWait[runId]; waiters.forEach(function(f){ f(null, true); }); };
  document.head.appendChild(s);
}

/* 事件日历懒加载（file:// 下用 script 标签），穿越事件选择器用 */
let _calCache = {};
let _calFailed = {}; /* P2-5: 加载失败标记——区分"加载失败"与"确实没有日历" */
let _calPending = {}; /* P6: 在途 promise，同 run 并发只插一条 script */
function loadEventCal(runId){
  if(!runId) return Promise.resolve(null);
  if(_calCache[runId]) return Promise.resolve(_calCache[runId]);
  var gk = "__EVENTCAL_" + runId;
  if(window[gk]){ _calCache[runId] = window[gk]; return Promise.resolve(window[gk]); }
  if(_calPending[runId]) return _calPending[runId];
  var resolve, pr = new Promise(function(r){ resolve = r; });
  _calPending[runId] = pr;
  var s = document.createElement("script");
  s.src = "data/event_calendar_" + encodeURIComponent(runId) + ".js";
  s.onload = function(){ delete _calPending[runId]; var cal = window[gk] || null; _calCache[runId] = cal; _calFailed[runId] = false; resolve(cal); };
  s.onerror = function(){ delete _calPending[runId]; _calFailed[runId] = true; resolve(null); };
  document.head.appendChild(s);
  return pr;
}
/* 2026-10-07: 世界卡 (蒸馏管线 worldcard.json)。
 * 懒加载 www/data/worldcard_<run_id>.js, 渲染世界概览/导演蓝图/世界书检索/次要人物/道具。 */
let _wcCache = {};
let _wcData = null;
let _wcFailed = {}; /* P2-5: 加载失败标记——区分"加载失败"与"确实没有世界卡" */
let _wcPending = {}; /* P6: 在途 promise，同 run 并发只插一条 script */
/* 世界卡懒加载（file:// 下用 script 标签），世界 tab 与导演系统共用 */
function loadWorldcard(runId){
  if(!runId) return Promise.resolve(null);
  /* 导入卡共用 runId="imported", 蒸馏管线只给 __DATA__.runs 里的 run 出 worldcard_*.js,
     这里发请求必然 404。导演与世界 tab 已经走"无蓝图"分支(rp/director.js worldcardBrief),
     短路掉这一次注定失败的 script 加载; 调用点(聊天预热/世界 tab/魂穿开局)一并覆盖。 */
  if(runId === "imported") return Promise.resolve(null);
  /* 剧本包不生成 worldcard：走原著线由 RP_PLOTRUN 直接调用 RP_DISTILL_BUILTIN.director()
     读 plot.sections / characters 原生生成 stages/nodes。这里只保证 distillpkg 组和
     轻量 run（worldbook / 人物简报）就绪，然后返回 null（无世界卡，不是加载失败）。 */
  if(String(runId).indexOf("distill_") === 0){
    var finishDistill = function(){
      try{ if(typeof RP_DISTILL_BUILTIN !== "undefined"){ RP_DISTILL_BUILTIN.seed(); RP_DISTILL_BUILTIN.ensureBooks(); } }catch(e){ console.warn('[fusheng]', e && e.message || e); }
      try{ if(typeof _wcFailed !== "undefined") delete _wcFailed[runId]; }catch(e){}
      return null;
    };
    if(typeof RP_DISTILL_BUILTIN === "undefined" && typeof RP_LAZY !== "undefined" && RP_LAZY.ensureGroup && !RP_LAZY.groupReady("distillpkg")){
      return RP_LAZY.ensureGroup("distillpkg").then(finishDistill).catch(function(){ return null; });
    }
    return Promise.resolve(finishDistill());
  }
  try{ if(typeof RP_SCHEME !== "undefined") RP_SCHEME.ensure(runId); }catch(e){ console.warn('[fusheng]', e && e.message || e); } /* 四期目标线数据预热 */
  try{ if(typeof RP_AUDIT !== "undefined") RP_AUDIT.ensure(runId); }catch(e){ console.warn('[fusheng]', e && e.message || e); } /* 自洽审计数据预热 */
  var gk = "__WORLDCARD_" + runId;
  if(window[gk]){ _wcCache[runId] = window[gk]; try{ if(typeof _wcFailed!=="undefined") delete _wcFailed[runId]; }catch(e){} return Promise.resolve(window[gk]); }
  if(_wcPending[runId]) return _wcPending[runId];
  var res, pr = new Promise(function(r){ res = r; });
  _wcPending[runId] = pr;
  var s = document.createElement("script");
  s.src = "data/worldcard_" + encodeURIComponent(runId) + ".js";
  s.onload = function(){ delete _wcPending[runId]; var wc = window[gk] || null; _wcCache[runId] = wc; res(wc); };
  s.onerror = function(){ delete _wcPending[runId]; _wcFailed[runId] = true; res(null); };
  document.head.appendChild(s);
  return pr;
}
/* P2-5: 世界卡加载失败后的重试——清失败标记与缓存，重新拉一遍 */
window.retryWorldcard = ()=>{
  const runId = RUN && RUN.run_id;
  delete _wcFailed[runId]; delete _wcCache[runId];
  try{ delete window["__WORLDCARD_" + runId]; }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  showWorldcard();
};
function getWorldcard(runId){
  if(!runId) return null;
  var wc = _wcCache[runId] || window["__WORLDCARD_" + runId] || null;
  /* 自定义幕覆盖层 (2026-12-02): 有覆盖才合并, 原始世界卡永不被改 */
  if(wc && typeof RP_WCOVERRIDE !== "undefined") wc = RP_WCOVERRIDE.merged(runId, wc);
  return wc;
}

/* 世界卡加载失败态（aibox P1）: 与「确实没有数据」分开, 给重试。与 loadWorldcard 同文件。 */
function wcFailHTML(retryFn, retryArg, withBack){
  return (withBack ? `<button class="back" onclick="plotlinePickBook()">‹ 返回选书</button>` : "")
    + `<div class="empty">世界卡加载失败（网络或数据文件异常）。<br><button class="btn ghost" style="margin-top:10px" onclick="${retryFn}(${retryArg != null ? jq(retryArg) : ""})">重试</button></div>`;
}
window.travWorldCompleteGen = async (kind, id)=>{
  if(window.__wbGenBusy){ rpToast("正在补完，等一下"); return; }
  const cfg = getCfg();
  if(!cfg.key||!cfg.base||!cfg.model){ llmNeedCfg("chat"); return; }
  /* 迟到守卫：模型调用可能数十秒；期间点底栏切页后不许把补完结果页盖到新页上。 */
  const navTok = (typeof __navToken === "function") ? __navToken() : 0;
  const anchor = view.querySelector(".btnrow");
  window.__wbGenBusy = true;
  try{
    const card = (kind === "card" && typeof RP_CARDIMPORT !== "undefined") ? RP_CARDIMPORT.findById(id) : null;
    const bible = await RP_TRAVERSE2.genWorldBible(card, cfg, (c,m,t)=>RP_NET.complete(c,m,t));
    window._wbDraft = {kind, id, bg: bible.bg, anchors: bible.anchors};
    if(typeof __navStale === "function" && __navStale(navTok)) return;
    if(!anchor || !anchor.isConnected) return;
    travWorldCompleteView();
  }catch(e){ rpToast("补完失败："+e.message); }
  finally{ window.__wbGenBusy = false; }
};

/* 穿越入口与导入卡摘要：从 app.js 迁出以守住 3000 行闸。 */
function travPlayerName(){
  if(CHAT.mode === "traverse"){
    const trav = RP_TRAVERSE.get(CHAT.travId);
    if(trav) return RP_TRAVERSE.playerNameOf(trav);
  }
  return "我";
}
function travWorlds(){
  const out = [];
  (INDEX || []).forEach(r=>out.push({kind:"book", id:r.run_id,
    name:"《"+r.novel+"》", sub:"蒸馏世界 · "+((r.characters||[]).length)+" 位角色"}));
  try{ RP_CARDIMPORT.list().forEach(c=>out.push({kind:"card", id:c.id,
    name:"《"+c.name+"》的世界", sub:"导入角色卡"})); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  return out;
}
function showTraverse(){
/* 穿越家族（魂穿/走原著线/黄金路径/组团）都会读 runs：进穿越页先拉全量 */
if(guardAllRuns(function(){ showTraverse(); })) return;
try{ if(typeof window.RP_LAZY !== "undefined" && window.RP_LAZY && !window.RP_LAZY.groupReady("distillpkg")) window.RP_LAZY.ensureGroup("distillpkg").catch(function(){}); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
__backAction = null;
  document.body.classList.remove("chatmode","immersive"); /* P2-1: 切页同时清 immersive, 不留残 */
  titleEl.innerHTML = icon("book-open")+" 穿越"; subEl.textContent = "进入书里活";
  const hintTimeline = `<div class="hint" style="margin:0 0 10px">🕰️ 穿越是独立的时间线：这里发生的事，不会影响「聊天」里的对话和记忆。</div>`;
  const modes = [
    {id:"plotline", ic:"clapperboard", name:"走原著线", desc:"沿导演因果蓝图推进剧情，在决策点做选择", ok:true},
    {id:"soul", ic:"user", name:"魂穿", desc:"成为TA：扮演原著角色，走进TA的人生", ok:true},
    {id:"body", ic:"users", name:"肉身穿越", desc:"成为自己：现代人直穿，或捏一个古代身份", ok:true},
    {id:"isekai", ic:"repeat", name:"异世界穿越", desc:"把角色送进另一部作品（林黛玉去水浒）", ok:true},
    {id:"party", ic:"chat", name:"组团穿越", desc:"和多名角色组队一起穿", ok:true},
  ];
  const recents = RP_TRAVERSE.recent();
  view.innerHTML = `
  <div class="golden-hero" onclick="goldenPickBook()">
    <div><div class="gh-title">✨ 一键魂穿开局</div>
    <div class="gh-desc">选书 → 选人 → 选开场，3 步直入原著因果线</div></div>
    <div class="tm-go">›</div>
  </div>
  ${hintTimeline}
  <div class="travmodes travmodes-noseal">${modes.map(m=>`
    <div class="travmode${m.ok?"":" locked"}" ${m.ok?`onclick="travMode('${jq(m.id)}')"`:""}>
      <div class="tm-icon">${icon(m.ic,24)}</div>
      <div class="tm-body"><div class="tm-name">${m.name}</div>
      <div class="tm-desc">${m.desc}</div></div>
      ${m.ok?`<div class="tm-go">›</div>`:`<div class="tm-desc">即将到来</div>`}
    </div>`).join("")}</div>
  <h2 class="sec">酒馆角色卡</h2>
  <div class="card"><div class="kv">把 SillyTavern 角色卡（PNG/JSON）导进来，也能穿进 TA 的世界</div>
  <div class="btnrow" style="margin-top:8px"><button class="btn" onclick="travImport()">${icon("upload")} 导入角色卡</button>
  <button class="btn ghost" onclick="travVisionPick()">🖼️ 看图写卡</button></div>
  <div class="hint">看图写卡：选一张没有内嵌卡片数据的图片，AI 识别图中人物并写成角色卡（一图多人会自动拆成多张）。需要 vision 模型。</div>
  <div id="impList" style="margin-top:8px">${importedListHTML()}</div></div>
  <h2 class="sec">最近穿越</h2>
  <div>${recents.length ? recents.map(travRecentHTML).join("") : uiEmptyState({title:"还没有穿越记录", reason:"第一次穿越还没开始，选一本书就能进入角色和开场。", primaryLabel:"一键魂穿开局", primaryAction:"goldenPickBook()", secondaryLabel:"导入角色卡", secondaryAction:"travImport()", icon:"穿"})}</div>
  <input type="file" id="travFile" accept=".png,.json" style="display:none" onchange="travImportFile(this)">
  <input type="file" id="travVisionFile" accept="image/*" style="display:none" onchange="travVisionFile(this)">`;
  window.scrollTo(0,0);
}
function importedCardReportHTML(card){
  const r = card && card.conversionReport, ir = card && card.inputReport;
  if(!r && !ir) return "";
  /* path/source/reason 均由 RP_CARDREPORT 统一导出，逐项可定位输入路径 */
  if(typeof RP_CARDREPORT !== "undefined" && RP_CARDREPORT && typeof RP_CARDREPORT.buildCardReport === "function"){
    const rep = RP_CARDREPORT.buildCardReport(card), sum = RP_CARDREPORT.summarize(rep);
    const text = RP_CARDREPORT.exportReport(rep, {format:"text"});
    const cid = card.id || "";
    return `<details style="margin-top:8px"><summary class="meta">${esc(sum.text)}</summary><pre class="meta" style="white-space:pre-wrap;margin:8px 0 0">${esc(text)}</pre><div class="btnrow"><button class="btn ghost sm" onclick="event.stopPropagation();cardReportCopy('${jq(cid)}','json')">复制 JSON 报告</button><button class="btn ghost sm" onclick="event.stopPropagation();cardReportCopy('${jq(cid)}','markdown')">复制 Markdown 报告</button></div></details>`;
  }
  if(!r || typeof RP_CARDIMPORT === "undefined" || typeof RP_CARDIMPORT.conversionReportText !== "function") return "";
  const converted = Array.isArray(r.converted) ? r.converted.length : 0;
  const discarded = Array.isArray(r.discarded) ? r.discarded.length : 0;
  const warnings = Array.isArray(r.warnings) ? r.warnings.length : 0;
  const stripped = Array.isArray(r.templateStrips) ? r.templateStrips.length : 0;
  const missing = Array.isArray(r.missing) ? r.missing.filter(x=>!x.resolved).length : 0;
  const summary = `转换报告 · 已转 ${converted} · 已丢弃 ${discarded} · 警告 ${warnings} · 模板 ${stripped}${missing ? ` · 缺失 ${missing}` : ""}`;
  /* sapiB: 内容转换（世界书/提示槽位/多开场/宏/QuickReply）单独一行汇总, 明细同屏可查。 */
  let contentHTML = "";
  try{
    if(card && card.contentReport && typeof RP_CARDIMPORT.contentReportText === "function"){
      const cc = card.contentReport.counts || {};
      const contentSummary = `内容转换 · 已转 ${cc.converted || 0} · 降级 ${cc.degraded || 0} · 剥离 ${cc.stripped || 0} · 待人工 ${cc.manual || 0}`;
      contentHTML = `<details style="margin-top:6px"><summary class="meta">${esc(contentSummary)}</summary><pre class="meta" style="white-space:pre-wrap;margin:8px 0 0">${esc(RP_CARDIMPORT.contentReportText(card))}</pre></details>`;
    }
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  return `<details style="margin-top:8px"><summary class="meta">${esc(summary)}</summary><pre class="meta" style="white-space:pre-wrap;margin:8px 0 0">${esc(RP_CARDIMPORT.conversionReportText(card))}</pre></details>` + contentHTML;
}
window.cardReportCopy = function(id, format){
  try{
    const card = RP_CARDIMPORT.findById(id);
    if(!card || typeof RP_CARDREPORT === "undefined"){ rpToast("未找到转换报告"); return; }
    const out = RP_CARDREPORT.exportReport(RP_CARDREPORT.buildCardReport(card), {format: format || "json"});
    if(typeof copyText === "function") copyText(out, format === "markdown" ? "Markdown 报告已复制" : "JSON 报告已复制");
  }catch(e){ rpToast("导出失败：" + (e && e.message || e)); }
};
function importedListHTML(){
  let list = [];
  try{ list = RP_CARDIMPORT.list(); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  if(!list.length) return `<div class="meta">还没有导入过角色卡</div>`;
  /* 续玩口径统一（aibox P1）: 导入卡在 hub 原只有编辑/删除, 玩要去别处且穿越恒起新会话——
     现在单聊续玩（与书架同一 chatWith）与已有穿越会话的续玩（travResume）都在原地可达。 */
  let recents = [];
  try{ recents = RP_TRAVERSE.recent() || []; }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  return list.map(c=>{
  const lastTrav = recents.find(t=>t.worldKind === "card" && t.worldId === c.id);
  return `<div style="margin-bottom:10px"><div class="kvline" style="display:flex;align-items:center;gap:8px"><span>${esc(c.name)}</span>
  <span class="meta"> ${esc(c.novel)}</span><span style="flex:1"></span>
  <button class="btn ghost sm" onclick="event.stopPropagation();chatWith('imported','${jq(c.name)}')">聊天</button>
  ${lastTrav ? `<button class="btn ghost sm" onclick="event.stopPropagation();travResume('${jq(lastTrav.id)}')">继续穿越</button>` : ""}
  <button class="btn ghost sm" onclick="event.stopPropagation();importFlowPanel('${jq(c.id)}')">导入流水线</button>
  <button class="btn ghost sm" onclick="event.stopPropagation();editCard('imported','${jq(c.id)}')">编辑</button>
  <button class="btn ghost sm" onclick="event.stopPropagation();travDelImport('${jq(c.id)}')">删除</button></div>${importFlowSummaryHTML(c)}${importedCardReportHTML(c)}</div>`; }).join("");
}
/* 导入卡列表的单行摘要：链路状态 + 已登记脚本数 + 变量条数，未跑过链路的老卡返回空。 */
function importFlowSummaryHTML(card){
  const f = card && card.importFlow;
  if(!f || !f.report) return "";
  const c = f.report.counts || {};
  const stages = Array.isArray(f.stages) ? f.stages.length : 0;
  const plugins = (f.script && Array.isArray(f.script.manifests)) ? f.script.manifests.length : 0;
  const vars = countVars(f.vars && f.vars.initial);
  const text = `导入流水线 · ${stages} 段 · 状态 ${f.report.status} · 已转换 ${c.converted || 0} · 剥离 ${c.stripped || 0}` +
    (plugins ? ` · 脚本 ${plugins}` : "") + (vars ? ` · 变量 ${vars}` : "");
  return `<div class="meta" style="margin-top:4px">${esc(text)}</div>`;
}
function countVars(obj){
  if(!obj || typeof obj !== "object") return 0;
  let n = 0;
  Object.keys(obj).forEach(k=>{
    const v = obj[k];
    n += (v && typeof v === "object" && !Array.isArray(v)) ? countVars(v) : 1;
  });
  return n;
}
/* 导入流水线面板：报告全文 + 脚本授权（只渲染能力白名单，不执行自由 JS）+ 变量初值。
 * 授权只影响本次面板里的运行时，卡片本身不含可执行脚本入口。 */
/* 能力中文名。键就是白名单本身（RP_IMPORTFLOW.CAPABILITIES），渲染时只认这六项。 */
