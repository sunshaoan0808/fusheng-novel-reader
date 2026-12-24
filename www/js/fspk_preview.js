/* fspk_preview.js — 剧本包导入预览卡（剧本包传播 MVP · M6）
 * 依据：opus-scriptpack-share-20261213.md §4.3 预览卡 / §5.3 防剧透 / §5.4 角色终局态 / §6.2.1 XSS
 * 双环境：浏览器挂 window.FSPK_PREVIEW；Node 下 module.exports（渲染串单测直接 require）。
 *
 * XSS 铁律（本文件所有插值都必须过 esc）：
 *   1) 包里的一切字符串（书名/原著/作者/简介/角色名/身份标签/警告详情）一律 esc 后入 DOM；
 *   2) 禁止把包字段拼进 onclick——按钮只挂 data-fspk-act，点击走 document 委托；
 *   3) 封面图只接受 parsePack 已校验过的 png/jpeg/webp 字节，转 blob: URL 后入 src（再过 esc）；
 *   4) 只读 early 身份标签：角色墙只从 cards[].fields.core_identity / faction_position 取
 *      第一个短句（≤24 字），arc_end / timeline_stage / late 等终局态字段**根本不读**，
 *      测试断言这些字符串在渲染结果里零出现。
 */
(function(){
"use strict";

var M = (typeof window !== "undefined" && window.FSPK_MANIFEST) ? window.FSPK_MANIFEST
  : ((typeof require === "function") ? require("./fspk_manifest.js") : null);
if(!M) throw new Error("fspk_preview.js 需先加载 fspk_manifest.js");

/* 统一走全局 escH（escutil.js 唯一出口）；Node 测试环境没有全局时本地兜底。
 * 这一行带 typeof escH 守卫，是 xss_guard「私复制转义」扫描的豁免形态（浏览器里恒走全局）。 */
var esc = (typeof escH === "function") ? escH : function(s){
  return String(s == null ? "" : s)
    .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
};

var COVER_CANDIDATES = ["cover.webp", "cover.png", "cover.jpg", "cover.jpeg"];
var COVER_MIME = { webp: "image/webp", png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg" };
var MAX_WALL = 24;
var RISK_LABEL = {
  author_unverified: false,   /* false = 跳过：顶部固定徽标已展示，风险行不重复 */
  mature: "分级 mature（作者自报，未验证）",
  app_outdated: "部分功能需要更新版浮生",
  reserved_id: "id 与内置书相同，导入时只能另存副本",
  unknown_enum: "含无法识别的枚举值（已按最严处理）",
  missing_json: "包内缺少必要 JSON（老包兼容，功能可能不完整）",
  proto_key: "已丢弃可疑字段键（__proto__ 等）"
  /* 其余 code（external_urls / instruction_text / long_field / size_declared_mismatch…）
   * 没有固定文案，直接用 warnings[].detail（已由 parsePack 清洗，这里再过一次 ctlFree）。 */
};
var CTL_RE = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g;

function cut(s, max){ var a = Array.from(String(s)); return a.length > max ? a.slice(0, max).join("") : String(s); }
function ctlFree(s){ return String(s == null ? "" : s).replace(CTL_RE, ""); }
function isObj(v){ return !!v && typeof v === "object" && !Array.isArray(v); }
function own(o, k){ return Object.prototype.hasOwnProperty.call(o, k); }
function fmtBytes(n){
  n = Number(n);
  if(!isFinite(n) || n < 0) n = 0;
  if(n >= 1024 * 1024) return (n / (1024 * 1024)).toFixed(1) + " MB";
  if(n >= 1024) return (n / 1024).toFixed(0) + " KB";
  return n + " B";
}
function safeCoverUrl(u){
  if(typeof u !== "string") return "";
  var s = ctlFree(u).trim();
  return /^blob:/i.test(s) ? s : "";
}

var RATING_LABEL = { all: "全年龄", teen: "青少年", mature: "成人（17+）" };
var POLICY_LABEL = { open: "明文（未封存）", sealed: "含封存幕（L1 混淆，非保密）" };

/* early 身份标签：只从身份式字段取第一个短句，绝不碰终局态字段 */
var EARLY_KEYS = ["core_identity", "faction_position", "world_belong"];
function earlyLabel(card){
  if(!isObj(card) || !isObj(card.fields)) return "";
  for(var i = 0; i < EARLY_KEYS.length; i++){
    var v = card.fields[EARLY_KEYS[i]];
    if(typeof v === "string"){
      var clean = ctlFree(v);
      if(!clean.trim()) continue;
      var first = clean.split(/[，,。；;\n]/)[0].trim();
      if(first) return cut(first, 24);
    }
  }
  return "";
}

/* 角色墙：名字来自 manifest.characters（已校验），标签只取 early 字段 */
function characterWall(result){
  var rawChars = (result && result.manifest && Array.isArray(result.manifest.characters)) ? result.manifest.characters : [];
  var chars = [];
  for(var i = 0; i < rawChars.length; i++){
    if(typeof rawChars[i] !== "string") continue;
    var cleanName = ctlFree(rawChars[i]).trim();
    if(cleanName) chars.push(cleanName);
  }
  var cards = (result && result.data && Array.isArray(result.data.cards)) ? result.data.cards : [];
  var byName = Object.create(null);
  cards.forEach(function(c){
    if(isObj(c) && typeof c.name === "string"){
      var cn = ctlFree(c.name).trim();
      if(cn) byName[cn] = c;
    }
  });
  var shown = chars.slice(0, MAX_WALL).map(function(name){
    return { name: name, label: earlyLabel(byName[name]) };
  });
  return { items: shown, more: Math.max(0, chars.length - shown.length) };
}

/* 风险提示行：来自 parsePack warnings（只提示不阻断） */
function riskLines(result){
  var out = [];
  var seen = Object.create(null);
  var list = (result && Array.isArray(result.warnings)) ? result.warnings : [];
  list.forEach(function(w){
    if(!w || typeof w.code !== "string" || !w.code || seen[w.code]) return;
    var label = own(RISK_LABEL, w.code) ? RISK_LABEL[w.code] : undefined;
    if(label === false) return;
    if(label === undefined) label = ctlFree(w.detail || "").trim();
    if(!label) return;
    seen[w.code] = 1;
    out.push(label);
  });
  return out;
}

function coverOf(result){
  var files = (result && result.files) || null;
  if(!files || typeof files.has !== "function" || typeof files.get !== "function") return null;
  for(var i = 0; i < COVER_CANDIDATES.length; i++){
    var p = COVER_CANDIDATES[i];
    if(files.has(p)){
      var bytes = files.get(p);
      var len = bytes && (typeof bytes.byteLength === "number" ? bytes.byteLength : bytes.length);
      if(!bytes || !(len > 0)) continue;
      var ext = p.split(".").pop();
      return { path: p, bytes: bytes, mime: COVER_MIME[ext] || "application/octet-stream" };
    }
  }
  return null;
}

/* 纯函数：返回预览卡 HTML 串（所有动态值已转义）。opts: {coverUrl} */
function renderPreviewHTML(result, opts){
  opts = opts || {};
  if(!result || !isObj(result.manifest)) throw new Error("renderPreviewHTML 需要 parsePack 结果");
  var m = result.manifest;
  var stats = isObj(result.stats) ? result.stats : {};
  var rawTitle = ctlFree(m.title || "").trim();
  var novel = ctlFree(m.novel || "").trim();
  var title = rawTitle || novel || "未命名剧本包";
  var author = (isObj(m.author) && ctlFree(m.author.name || "").trim()) || "未署名";
  var summary = ctlFree(m.summary || "");
  var version = ctlFree(m.version || "").trim() || "?";
  var rating = own(RATING_LABEL, m.rating) ? RATING_LABEL[m.rating] : RATING_LABEL.mature;
  var ratingCls = rating === RATING_LABEL.mature ? "fspk-badge-mature" : "fspk-badge-plain";
  var policy = own(POLICY_LABEL, m.spoiler_policy) ? POLICY_LABEL[m.spoiler_policy] : POLICY_LABEL.sealed;
  var wall = characterWall(result);
  var risks = riskLines(result);
  var ir = isObj(result.importReport) ? result.importReport : null;
  var reportLines = [];
  if(ir){
    (Array.isArray(ir.success) ? ir.success : []).forEach(function(x){ reportLines.push("成功：" + (x.reason || x.kind)); });
    (Array.isArray(ir.skipped) ? ir.skipped : []).forEach(function(x){ reportLines.push("跳过：" + (x.reason || x.kind)); });
    (Array.isArray(ir.degraded) ? ir.degraded : []).forEach(function(x){ reportLines.push("降级：" + (x.reason || x.kind)); });
  }
  var reportHtml = reportLines.length ? `<div class="fspk-section"><div class="fspk-sect">导入转换报告</div><ul class="fspk-risks">${reportLines.map(function(x){ return `<li>${esc(x)}</li>`; }).join("")}</ul></div>` : "";

  var coverUrl = safeCoverUrl(opts.coverUrl);
  var coverHtml = coverUrl
    ? `<img class="fspk-cover-img" src="${esc(coverUrl)}" alt="${esc(title)}封面">`
    : `<div class="fspk-cover-ph"><span>无封面</span></div>`;
  var chipsHtml = wall.items.map(function(c){
    return `<span class="fspk-chip" title="${esc(c.label || "身份未标注")}"><b>${esc(c.name)}</b>`
      + (c.label ? `<i>${esc(c.label)}</i>` : "")
      + `</span>`;
  }).join("");
  if(wall.more > 0) chipsHtml += `<span class="fspk-chip fspk-chip-more">+${esc(String(wall.more))} 位</span>`;
  if(!wall.items.length) chipsHtml = `<div class="fspk-empty">没有角色信息</div>`;
  var riskHtml = risks.map(function(line){
    return `<li>${esc(line)}</li>`;
  }).join("");
  if(!riskHtml) riskHtml = `<li>未发现明显风险项（作者仍未验证）</li>`;

  return `<div class="fspk-preview">
  <div class="fspk-top">
    <div class="fspk-cover">${coverHtml}</div>
    <div class="fspk-head">
      <div class="fspk-title">${esc(title)}</div>
      <div class="fspk-novel">原著：${esc(novel || "未标注")}</div>
      <div class="fspk-author">作者：${esc(author)}
        <span class="fspk-badge fspk-badge-warn" title="名字只是作者自报，MVP 无签名">未验证作者</span></div>
      <div class="fspk-badges">
        <span class="fspk-badge ${esc(ratingCls)}">分级：${esc(rating)}</span>
        <span class="fspk-badge fspk-badge-plain">防剧透：${esc(policy)}</span>
        <span class="fspk-badge fspk-badge-plain">v${esc(version)}</span>
        <span class="fspk-badge fspk-badge-plain">${esc(fmtBytes(stats.packBytes))}</span>
      </div>
      ${summary ? `<div class="fspk-summary">${esc(summary)}</div>` : ""}
    </div>
  </div>
  <div class="fspk-section">
    <div class="fspk-sect">角色（只显示前期身份标签）</div>
    <div class="fspk-wall">${chipsHtml}</div>
  </div>
  <div class="fspk-section">
    <div class="fspk-sect">风险提示</div>
    <ul class="fspk-risks">${riskHtml}</ul>
  </div>
  ${reportHtml}
  <div class="fspk-note">防剧透≠保密：剧本包在本机以明文存放，会解包的人能看到后续剧情；
    ${esc(policy)} 只能防误扫和手滑，不防逆向。作者未验证——包里的一切内容都按陌生人发来的网页对待。</div>
  <div class="fspk-actions">
    <button type="button" class="btn" data-fspk-act="import">导入</button>
    <button type="button" class="btn ghost" data-fspk-act="cancel">取消</button>
  </div>
  <div style="height:76px"></div>
</div>`;
}

/* 当前预览的解析结果（按钮委托读它） */
var _current = null;
var _importing = false;
var _coverUrl = null;
var _boundDoc = null;

function revokeCoverUrl(u){
  if(u && typeof URL !== "undefined" && URL && typeof URL.revokeObjectURL === "function"){
    try{ URL.revokeObjectURL(u); }catch(e){ /* ignore */ }
  }
}

function revokeCover(){
  var u = _coverUrl || (typeof window !== "undefined" ? window.__fspkCoverUrl : null);
  _coverUrl = null;
  if(typeof window !== "undefined") window.__fspkCoverUrl = null;
  revokeCoverUrl(u);
}

function uninstallPreviewDelegation(doc){
  var target = doc || _boundDoc || (typeof document !== "undefined" ? document : null);
  if(target && target.__fspkPreviewHandler){
    try{
      if(typeof target.removeEventListener === "function")
        target.removeEventListener("click", target.__fspkPreviewHandler, true);
    }catch(e){ /* ignore */ }
    target.__fspkPreviewHandler = null;
  }
  if(!doc || doc === _boundDoc) _boundDoc = null;
}

function cleanupPreview(doc){
  _current = null;
  revokeCover();
  uninstallPreviewDelegation(doc);
}

function shouldCleanupAfterImport(val){
  return !!(val && (val.action === "add" || val.action === "update" || val.action === "copy" || val.action === "already"));
}

function reportImportError(e){
  var detail = ctlFree(e && e.message ? e.message : String(e || "未知错误"));
  if(typeof console !== "undefined") console.warn("[fspk] import handler failed", detail);
  var msg = "导入失败：" + detail;
  if(typeof uiMessage === "function"){
    try{ uiMessage("导入失败", esc(msg)); return; }catch(ignore){ /* 回落 toast */ }
  }
  if(typeof toast === "function"){
    try{ toast(msg); }catch(ignore){ /* ignore */ }
  }
}

/* 缺省导入回调：M7/M8 已接入 → 交给 FSPK_BOOK.importParsed（staging→提交→冲突→书库）；
 * 模块未加载（老页面/裁剪包）时退回「只解析不落盘」的明确提示。 */
function defaultImportHandler(result, meta){
  if(!result || !isObj(result.manifest)){
    var emptyMsg = "没有可导入的剧本包数据。";
    if(typeof toast === "function"){ try{ toast(emptyMsg); }catch(ignore){ /* ignore */ } }
    return null;
  }
  var hasBook = (typeof window !== "undefined" && window.FSPK_BOOK && typeof window.FSPK_BOOK.importParsed === "function");
  if(hasBook){
    if(_importing) return null;
    _importing = true;
    var ret;
    try{
      ret = window.FSPK_BOOK.importParsed(result, isObj(meta) ? meta : {});
    }catch(e){
      _importing = false;
      reportImportError(e);
      return null;
    }
    if(ret && typeof ret.then === "function"){
      return ret.then(function(val){
        _importing = false;
        if(shouldCleanupAfterImport(val) && _current === result) cleanupPreview();
        return val;
      }, function(e){
        _importing = false;
        reportImportError(e);
        return null;
      });
    }
    _importing = false;
    if(shouldCleanupAfterImport(ret) && _current === result) cleanupPreview();
    return ret;
  }
  var msg = "已解析《" + ctlFree(result.manifest.title || "") +
    "》，导入提交模块（fspk_book.js）未加载；当前没有写入任何文件。";
  if(typeof uiMessage === "function"){
    try{ uiMessage("导入尚未接入", esc(msg)); return; }catch(e){ /* 回落 toast */ }
  }
  if(typeof toast === "function") toast(msg);
}
function defaultCancelHandler(){
  cleanupPreview();
  var nav = null;
  try{
    if(typeof setNav === "function") nav = setNav;
    else if(typeof window !== "undefined" && typeof window.setNav === "function") nav = window.setNav;
  }catch(ignore){ /* ignore */ }
  if(nav){ try{ nav("product"); return; }catch(e){ console.warn("[fspk] cancel route failed", e); } }
  if(typeof showRuns === "function"){ showRuns(); return; }
  if(typeof window !== "undefined" && typeof window.showRuns === "function") window.showRuns();
}

/* 按钮委托：只读 data-fspk-act，不拼 onclick。handlers: {onImport(result, meta), onCancel(result)} */
function installPreviewDelegation(doc, handlers){
  doc = doc || (typeof document !== "undefined" ? document : null);
  if(!doc || typeof doc.addEventListener !== "function") return false;
  handlers = handlers || {};
  var hasExplicitPayload = isObj(handlers.payload);
  var explicitPayload = hasExplicitPayload ? handlers.payload : null;
  function fire(e){
    var el = e && e.target;
    while(el && el !== doc){
      var act = el.getAttribute ? el.getAttribute("data-fspk-act") : null;
      if(act === "import" || act === "cancel"){
        if(e.preventDefault) e.preventDefault();
        if(e.stopPropagation) e.stopPropagation();
        var result = (explicitPayload && explicitPayload.result !== undefined) ? explicitPayload.result : _current;
        var meta = (explicitPayload && isObj(explicitPayload.meta)) ? explicitPayload.meta : {};
        if(act === "import"){
          if(typeof handlers.onImport === "function"){
            if(_importing) return;
            _importing = true;
            var customRet;
            try{
              customRet = handlers.onImport(result, meta);
            }catch(err){
              _importing = false;
              reportImportError(err);
              return;
            }
            if(customRet && typeof customRet.then === "function"){
              customRet.then(function(){ _importing = false; }, function(err){ _importing = false; reportImportError(err); });
            } else {
              _importing = false;
            }
          } else {
            defaultImportHandler(result, meta);
          }
        } else {
          if(typeof handlers.onCancel === "function") handlers.onCancel(result);
          else defaultCancelHandler();
        }
        return;
      }
      el = el.parentNode;
    }
  }
  if(doc.__fspkPreviewHandler && typeof doc.removeEventListener === "function")
    doc.removeEventListener("click", doc.__fspkPreviewHandler, true);
  doc.__fspkPreviewHandler = fire;
  doc.addEventListener("click", fire, true);
  _boundDoc = doc;
  return true;
}

/* 预览视图挂载：DOM 写入独立成函数，供 setNav("fspkpreview") 回调与无路由兜底复用 */
var _pendingView = null;
var _navMounted = false;
function hasCancelTarget(){
  return (typeof showRuns === "function") || (typeof window !== "undefined" && typeof window.showRuns === "function")
    || (typeof setNav === "function") || (typeof window !== "undefined" && typeof window.setNav === "function");
}
function mountPreviewView(){
  var p = _pendingView;
  if(!p) return false;
  _navMounted = true;
  try{
    if(typeof document !== "undefined"){
      var view = document.getElementById("view");
      if(view) view.innerHTML = p.html;
      if(typeof titleEl !== "undefined" && titleEl) titleEl.textContent = "剧本包预览";
      if(typeof subEl !== "undefined" && subEl) subEl.textContent = ctlFree(p.result.manifest.novel || "");
      try{
        if(typeof __backAction !== "undefined") __backAction = hasCancelTarget() ? defaultCancelHandler : null;
      }catch(ignore){ /* 分段/测试环境无全局 __backAction */ }
      if(typeof window !== "undefined" && typeof window.scrollTo === "function") window.scrollTo(0, 0);
    }
  }catch(e){ if(typeof console !== "undefined") console.warn("[fspk] preview render failed", e); }
  return true;
}
function __fspkMountPending(){ return mountPreviewView(); }

/* 浏览器入口：渲染到 #view（与 showRuns 同一容器约定），封面转 blob URL。
 * p0nav：外部 Intent 热启动必须走 setNav("fspkpreview") 收口，清掉 chatmode/immersive
 * 与旧路由高亮；setNav 不存在（Node 单测/裁剪环境）时退回直接挂载。 */
function showFspkPreview(result, meta){
  if(!result || !isObj(result.manifest)) throw new Error("showFspkPreview 需要 parsePack 结果");
  meta = isObj(meta) ? meta : {};
  var cover = coverOf(result);
  var url = null;
  if(cover && typeof Blob !== "undefined" && typeof URL !== "undefined" && URL && typeof URL.createObjectURL === "function"){
    try{ url = URL.createObjectURL(new Blob([cover.bytes], { type: cover.mime })); }catch(e){ url = null; }
  }
  var html;
  try{
    html = renderPreviewHTML(result, { coverUrl: url });
  }catch(e){
    revokeCoverUrl(url);
    throw e;
  }
  revokeCover();
  _current = result;
  _coverUrl = url;
  if(typeof window !== "undefined"){
    window.__fspkCoverUrl = url;
    window.__fspkPreviewMount = __fspkMountPending;
  }
  _pendingView = { result: result, html: html };
  _navMounted = false;
  var nav = null;
  try{
    if(typeof setNav === "function") nav = setNav;
    else if(typeof window !== "undefined" && typeof window.setNav === "function") nav = window.setNav;
  }catch(ignore){ /* ignore */ }
  if(nav){
    try{ nav("fspkpreview"); }catch(e){ console.warn("[fspk] preview route failed", e); }
    if(!_navMounted) mountPreviewView();
  } else {
    mountPreviewView();
  }
  _pendingView = null;
  try{ installPreviewDelegation(document, { payload: { result: result, meta: meta } }); }catch(e){ /* ignore */ }
  return result;
}

var API = {
  RATING_LABEL: RATING_LABEL, POLICY_LABEL: POLICY_LABEL, MAX_WALL: MAX_WALL,
  earlyLabel: earlyLabel, characterWall: characterWall, riskLines: riskLines, coverOf: coverOf,
  renderPreviewHTML: renderPreviewHTML, showFspkPreview: showFspkPreview,
  installPreviewDelegation: installPreviewDelegation,
  defaultImportHandler: defaultImportHandler, defaultCancelHandler: defaultCancelHandler,
  current: function(){ return _current; }
};
if(typeof window !== "undefined"){
  window.FSPK_PREVIEW = API;
  window.showFspkPreview = showFspkPreview;   /* M5 的 importBytes 按全局名调用 */
}
if(typeof module !== "undefined" && module.exports) module.exports = API;
})();
