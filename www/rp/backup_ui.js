/* 备份与恢复 UI (B4, 2026-12-13)
 * 审计 §5: B1 采集 / B2 打包校验 / B3 原生落地 都已完成，缺一个能让用户点到的地方。
 * 本层只做「把三层接起来 + 展示」，不重新实现采集、打包、写盘、恢复：
 *   立即备份   = RP_BACKUP.collect -> serialize -> RP_BACKUP_PKG.pack -> verify -> RP_BACKUP_BRIDGE.write
 *                （可选再走 exportSAF 导出到系统文件选择器）
 *   从文件恢复 = RP_BACKUP_BRIDGE.importSAF -> RP_BACKUP_PKG.verifyBackup -> 显示 manifest 摘要
 *                -> 用户再次确认 -> RP_BACKUP_RESTORE.restore（B6：快照 -> 按域合并写回 -> 回读）。
 *   自动备份   = 开关存 nd_backup_cfg（定时触发在 B5），本层只读写配置。
 *   上次成功   = nd_backup_health（lastOkAt/lastOkBytes/…），成功后落盘，失败也记一次 attempt。
 *
 * 红线：
 *  - 体积预估只读采集（collect），不写任何键。
 *  - 两个敏感勾选（API Key / 私有记忆）**每次打开都是关**，不记忆上次选择（默认最小集）。
 *  - 弹层 DOM 全部 createElement + textContent 构建，用户/备份数据不进 innerHTML；
 *    静态卡片文案是常量字符串，无插值。
 *  - 弹层是 fixed + var(--z-overlay/--z-modal)，不进聊天文档流，沉浸式显隐不受影响；
 *    开合走 motion.js 的 mountModal/unmountModal（与既有弹层同一套 focus/Esc 处理）。
 * Node 测试见 tests/test_b4_backup_ui.js（可注入 storage / 假桥，无 document 亦可跑纯函数）。 */
var RP_BACKUP_UI = (function(){
"use strict";
var CFG_KEY = "nd_backup_cfg";
var HEALTH_KEY = "nd_backup_health";

/* ---------- 依赖解析（浏览器全局 / node 测试注入同名全局均可） ---------- */
function _global(name){
  try{ if(typeof window !== "undefined" && window && window[name]) return window[name]; }catch(e){ }
  try{ if(typeof globalThis !== "undefined" && globalThis[name]) return globalThis[name]; }catch(e){ }
  return null;
}
function _b1(){ try{ if(typeof RP_BACKUP !== "undefined" && RP_BACKUP) return RP_BACKUP; }catch(e){ } return _global("RP_BACKUP"); }
function _pkg(){ try{ if(typeof RP_BACKUP_PKG !== "undefined" && RP_BACKUP_PKG) return RP_BACKUP_PKG; }catch(e){ } return _global("RP_BACKUP_PKG"); }
function _bridge(){ try{ if(typeof RP_BACKUP_BRIDGE !== "undefined" && RP_BACKUP_BRIDGE) return RP_BACKUP_BRIDGE; }catch(e){ } return _global("RP_BACKUP_BRIDGE"); }
function _restore(){ try{ if(typeof RP_BACKUP_RESTORE !== "undefined" && RP_BACKUP_RESTORE) return RP_BACKUP_RESTORE; }catch(e){ /* 未加载时走全局兜底 */ } return _global("RP_BACKUP_RESTORE"); }

/* ---------- 小工具 ---------- */
function fail(msg, code){ var e = new Error(msg); if(code) e.code = code; return e; }
function pad2(n){ return n < 10 ? "0" + n : "" + n; }
function fmtTime(ms){
  var d;
  try{ d = new Date(ms); }catch(e){ return ""; }
  if(!d || isNaN(d.getTime())) return "";
  return d.getFullYear() + "-" + pad2(d.getMonth() + 1) + "-" + pad2(d.getDate())
    + " " + pad2(d.getHours()) + ":" + pad2(d.getMinutes());
}
function fmtLocalStamp(ms){
  var d = new Date(ms);
  return d.getFullYear() + pad2(d.getMonth() + 1) + pad2(d.getDate())
    + "-" + pad2(d.getHours()) + pad2(d.getMinutes());
}
/* UTF-8 字节数：优先 TextEncoder，退化为逐字符计数（含代理对） */
function utf8Len(str){
  var s = String(str == null ? "" : str);
  try{ if(typeof TextEncoder !== "undefined") return new TextEncoder().encode(s).length; }catch(e){ }
  var n = 0, i, c;
  for(i = 0; i < s.length; i++){
    c = s.charCodeAt(i);
    if(c < 0x80) n += 1;
    else if(c < 0x800) n += 2;
    else if(c >= 0xd800 && c <= 0xdbff && i + 1 < s.length){
      var c2 = s.charCodeAt(i + 1);
      if(c2 >= 0xdc00 && c2 <= 0xdfff){ n += 4; i++; }
      else n += 3;
    }else n += 3;
  }
  return n;
}
function humanBytes(n){
  n = Number(n) || 0;
  if(n < 1024) return n + " B";
  var units = ["KB", "MB", "GB"], i = -1;
  do{ n /= 1024; i++; }while(n >= 1024 && i < units.length - 1);
  return (n >= 10 ? Math.round(n) : Math.round(n * 10) / 10) + " " + units[i];
}

/* ---------- 存储（配置 / 健康） ---------- */
function _ls(){ try{ return (typeof localStorage !== "undefined") ? localStorage : null; }catch(e){ return null; } }
function _store(){ try{ return (typeof RP_STORE !== "undefined" && RP_STORE) ? RP_STORE : null; }catch(e){ return null; } }
function readRaw(k, opts){
  var st = (opts && opts.store) || _store();
  try{ if(st && st.getSync){ var v = st.getSync(k); if(v != null) return v; } }catch(e){ }
  var s = (opts && opts.storage) || _ls();
  try{ if(s){ var lv = s.getItem(k); if(lv != null) return lv; } }catch(e){ }
  return null;
}
function writeRaw(k, v, opts){
  var st = (opts && opts.store) || _store(), s = (opts && opts.storage) || _ls(), ok = false;
  try{
    if(st && st.setItemAsync){
      var p = st.setItemAsync(k, v);
      if(p && p.then) p.then(null, function(){ });
      ok = true;
    }
  }catch(e){ }
  try{ if(s){ s.setItem(k, v); ok = true; } }catch(e){ }
  return ok;
}
function readCfg(opts){
  var raw = readRaw(CFG_KEY, opts), obj = null;
  try{ obj = raw ? JSON.parse(raw) : null; }catch(e){ obj = null; }
  if(!obj || typeof obj !== "object") obj = {};
  return { auto: obj.auto === true, safExport: obj.safExport === true, updatedAt: Number(obj.updatedAt) || 0 };
}
function saveCfg(patch, opts){
  var cfg = readCfg(opts);
  if(patch && typeof patch === "object"){
    if("auto" in patch) cfg.auto = patch.auto === true;
    if("safExport" in patch) cfg.safExport = patch.safExport === true;
  }
  cfg.updatedAt = Date.now();
  writeRaw(CFG_KEY, JSON.stringify(cfg), opts);
  return cfg;
}
function readHealth(opts){
  var raw = readRaw(HEALTH_KEY, opts), obj = null;
  try{ obj = raw ? JSON.parse(raw) : null; }catch(e){ obj = null; }
  return (obj && typeof obj === "object") ? obj : {};
}
function saveHealth(patch, opts){
  var h = readHealth(opts);
  if(patch && typeof patch === "object") Object.keys(patch).forEach(function(k){ h[k] = patch[k]; });
  writeRaw(HEALTH_KEY, JSON.stringify(h), opts);
  return h;
}

/* ---------- 纯函数（单测口径） ---------- */
/* checkbox 状态 -> B1 collect 的 includes / B2 manifest.includes 口径。
 * 只有显式 true 才算勾上；缺省/未传 = 最小集（Key 置空、私有记忆剥离）。 */
function buildBackupOptions(state){
  var st = (state && typeof state === "object") ? state : {};
  var pick = function(v){ return (v && typeof v === "object" && "checked" in v) ? v.checked === true : v === true; };
  return {
    apiKeys: pick(st.apiKeys) === true,
    privateMemory: pick(st.privateMemory) === true,
    uploads: pick(st.uploads) === true
  };
}
/* 跳过项必须可见；仅输出计数，不泄露未知键名/值。 */
function formatDroppedNotice(dropped){
  var d = dropped || {}, parts = [];
  if(Number(d.unknown) > 0) parts.push("未知键 " + Number(d.unknown) + " 项未备份");
  if(Number(d.packs) > 0) parts.push("剧本包 blob " + Number(d.packs) + " 项未备份（需另行导出剧本包）");
  return parts.join("；");
}
/* 采集结果 -> JSON 体积估算（与 B1 的 bytes 同口径：分域 keys 的序列化长度）。
 * 返回 {bytes, text, byDomain, dropped, notice}；不做 IO，也不改 col。 */
function estimateSize(col){
  var total = 0, byDomain = {};
  var domains = (col && col.domains && typeof col.domains === "object") ? col.domains : {};
  Object.keys(domains).forEach(function(id){
    var d = domains[id] || {}, n = 0;
    try{ n = utf8Len(JSON.stringify(d.keys || {})); }catch(e){ n = 0; }
    byDomain[id] = n;
    total += n;
  });
  var d = (col && col.dropped) || {};
  var dropped = { unknown: Number(d.unknown) || 0, packs: Number(d.packs) || 0, soulbak: Number(d.soulbak) || 0 };
  return { bytes: total, text: humanBytes(total), byDomain: byDomain,
    dropped: dropped, notice: formatDroppedNotice(dropped) };
}
/* 健康记录 -> 一行人话。空/无 lastOkAt 一律"从未备份成功"，
 * 最近一次失败比上次成功更新时追加失败时间与原因（不掩盖问题）。 */
function formatHealth(h){
  if(!h || typeof h !== "object" || !h.lastOkAt) return "从未备份成功";
  var s = "上次成功：" + fmtTime(h.lastOkAt);
  if(h.lastOkBytes) s += " · " + humanBytes(h.lastOkBytes);
  if(h.lastOkName) s += " · " + String(h.lastOkName);
  if(h.ok === false && h.lastAttemptAt && Number(h.lastAttemptAt) > Number(h.lastOkAt)){
    s += "；最近一次失败：" + fmtTime(h.lastAttemptAt);
    if(h.error) s += "（" + String(h.error).slice(0, 80) + "）";
  }
  var notice = formatDroppedNotice({ unknown: h.droppedUnknown, packs: h.droppedPacks });
  if(notice) s += "；" + notice;
  return s;
}
/* 备份包 manifest -> 恢复预览的多行摘要（纯文本，供 textContent 展示） */
function formatManifest(m){
  if(!m || typeof m !== "object") return ["备份包信息不可用（manifest 缺失）"];
  var inc = (m.includes && typeof m.includes === "object") ? m.includes : {};
  var counts = (m.counts && typeof m.counts === "object") ? m.counts : {};
  var bytes = (m.bytes && typeof m.bytes === "object") ? m.bytes : {};
  var entries = Array.isArray(m.entries) ? m.entries : [];
  var lines = [];
  lines.push("格式：" + String(m.app || "?") + " / " + String(m.kind || "?") + " / schema " + String(m.schema == null ? "?" : m.schema));
  lines.push("创建时间：" + String(m.createdAt || "未知") + (m.appVersion ? "（应用 " + String(m.appVersion) + "）" : ""));
  lines.push("体积：" + humanBytes(bytes.total || 0) + "（数据 " + humanBytes(bytes.data || 0)
    + " · 附件 " + humanBytes(bytes.blobs || 0) + " · " + entries.length + " 个文件）");
  lines.push("包含 API Key：" + (inc.apiKeys ? "是（明文，注意外泄）" : "否")
    + " · 包含私有记忆：" + (inc.privateMemory ? "是" : "否"));
  var ds = Object.keys(counts).filter(function(k){ return counts[k]; })
    .sort(function(a, b){ return counts[b] - counts[a]; })
    .slice(0, 8)
    .map(function(k){ return k + " " + counts[k]; });
  if(ds.length) lines.push("数据域：" + ds.join(" · "));
  return lines;
}
/* 备份文件名：fusheng-backup-YYYYMMDD-HHmm.zip（B3 白名单 [A-Za-z0-9._-] 内） */
function backupName(ms){
  return "fusheng-backup-" + fmtLocalStamp(Number(ms) || Date.now()) + ".zip";
}

/* ---------- 采集 + 打包（B1 -> B2），不写盘 ---------- */
function collectAndPack(opts){
  opts = opts || {};
  var b1 = _b1(), pkg = _pkg();
  if(!b1 || !pkg) return Promise.reject(fail("备份组件未加载（缺少 B1 采集或 B2 打包层）。", "nolib"));
  var inc = opts.includes ? buildBackupOptions(opts.includes) : buildBackupOptions(opts);
  return b1.collect({
    storage: opts.storage || null,
    store: opts.store || null,
    extraKeys: opts.extraKeys || null,
    apiKeys: inc.apiKeys,
    privateMemory: inc.privateMemory,
    uploads: inc.uploads,
    raw: opts.raw
  }).then(function(col){
    var ser = b1.serialize(col);
    var est = estimateSize(col);
    var packOpts = { includes: inc, compress: opts.compress };
    if(opts.now != null) packOpts.now = opts.now;
    if(opts.createdAt != null) packOpts.createdAt = opts.createdAt;
    return Promise.resolve(pkg.packBackup(ser, packOpts)).then(function(bytes){
      /* 落盘前先验一遍：包是自己打的，也要走同一套校验，不给自己开后门 */
      return Promise.resolve(pkg.verifyBackup(bytes)).then(function(v){
        return {
          name: opts.name || backupName(opts.now != null ? opts.now : Date.now()),
          bytes: bytes, bytesLen: bytes.length, estimate: est,
          manifest: v.manifest, counts: v.counts, includes: v.includes,
          collected: col, serialized: ser, dropped: est.dropped
        };
      });
    });
  });
}

/* ---------- 立即备份：采集 -> 打包 -> 校验 -> 私有目录写盘（+可选 SAF 导出） ---------- */
function runBackup(opts){
  opts = opts || {};
  var br = _bridge();
  var startedAt = Date.now();
  return collectAndPack(opts).then(function(r){
    if(!br || typeof br.write !== "function" || (typeof br.hasBridge === "function" && !br.hasBridge()))
      throw fail("当前环境没有原生备份桥（浏览器预览不支持写入 App 私有目录），请在 App 内使用。", "no-bridge");
    return Promise.resolve(br.write(r.name, r.bytes)).then(function(w){
      var out = { name: (w && w.name) || r.name, size: (w && w.size) || r.bytesLen,
        bytes: r.bytes, bytesLen: r.bytesLen, manifest: r.manifest, estimate: r.estimate,
        dropped: r.dropped, saf: null };
      if(!opts.saf || typeof br.exportSAF !== "function" || (typeof br.hasSAF === "function" && !br.hasSAF()))
        return out;
      /* 导出是附加动作：用户取消/超时不该把"已成功写入私有目录"判为失败 */
      return Promise.resolve(br.exportSAF(out.name, r.bytes, opts.safOpts)).then(function(s){
        out.saf = s || null; return out;
      }, function(e){
        out.saf = { ok: false, error: (e && e.message) || String(e) }; return out;
      });
    });
  }).then(function(out){
    saveHealth({ lastOkAt: Date.now(), lastOkBytes: out.size, lastOkName: out.name,
      lastAttemptAt: Date.now(), ok: true, error: "",
      droppedUnknown: out.dropped.unknown, droppedPacks: out.dropped.packs }, opts);
    return out;
  }, function(e){
    saveHealth({ lastAttemptAt: Date.now(), ok: false, error: (e && e.message) || String(e) }, opts);
    throw e;
  });
}

/* ---------- 从文件恢复（校验预览 + B6 真写入） ---------- */
function inspectFile(opts){
  opts = opts || {};
  var pkg = _pkg();
  if(!pkg) return Promise.reject(fail("校验组件未加载（缺少 B2 打包层）。", "nolib"));
  var toResult = function(bytes, name, size){
    return Promise.resolve(pkg.verifyBackup(bytes)).then(function(v){
      return { ok: true, name: name || "", size: Number(size) || (bytes && bytes.length) || 0,
        bytes: bytes, manifest: v.manifest, counts: v.counts, includes: v.includes,
        entries: (v.entries || []).map(function(e){ return e.path; }) };
    });
  };
  if(opts.bytes) return toResult(opts.bytes, opts.name, opts.size);
  var br = _bridge();
  if(!br || typeof br.importSAF !== "function" || (typeof br.hasSAF === "function" && !br.hasSAF()))
    return Promise.reject(fail("当前环境不支持从系统文件导入（没有 SAF 桥），请在 App 内使用。", "no-saf"));
  return Promise.resolve(br.importSAF(opts)).then(function(r){
    if(!r || !r.bytes) throw fail("导入未拿到文件内容。", "empty");
    return toResult(r.bytes, r.name, r.size);
  });
}

/* ---------- 设置页入口卡片（静态文案，零插值） ---------- */
function backupUiCardHTML(){
  /* showSettings 是同步拼字符串后一次性 innerHTML；这里 setTimeout(0) 等节点进 DOM 再回填健康行，
   * 避免把 nd_backup_health 的内容拼进 HTML（XSS 面不抬）。 */
  try{ setTimeout(function(){ try{ backupUiSyncCard(); }catch(e){ } }, 0); }catch(e){ }
  return '<div class="setcard" id="bku_setcard"><h3>备份与恢复</h3>'
    + '<div class="kv">把聊天、角色卡、剧本包、设置等本机数据打成一个包，存到 App 私有目录，或导出到你选的文件夹。'
    + '<span id="bku_health_line">尚未备份</span></div>'
    + '<div class="btnrow" style="margin-top:8px"><button class="btn ghost" onclick="backupUiOpen()">打开备份与恢复</button></div></div>';
}
function backupUiSyncCard(){
  if(typeof document === "undefined" || !document.getElementById) return;
  var n = document.getElementById("bku_health_line");
  if(n) n.textContent = formatHealth(readHealth());
}

/* ---------- 弹层 ---------- */
var UI_STYLE_ID = "bku_style";
var UI_CSS = ".bku-scrim{position:fixed;inset:0;z-index:var(--z-overlay);background:rgba(0,0,0,.55)}"
  + ".bku-panel{position:fixed;left:50%;top:50%;transform:translate(-50%,-50%);"
  + "width:min(92vw,520px);max-height:84vh;overflow:auto;z-index:var(--z-modal);"
  + "background:var(--bg2,#1c1a19);color:var(--ink,#eee);border-radius:16px;padding:16px 16px 12px;"
  + "box-shadow:0 14px 44px rgba(0,0,0,.5);-webkit-overflow-scrolling:touch}"
  + ".bku-panel h3{margin:14px 0 6px;font-size:calc(15px * var(--fs))}"
  + ".bku-panel .bku-row{display:flex;align-items:flex-start;gap:8px;margin:8px 0;line-height:1.5}"
  + ".bku-panel .bku-row input{width:auto;margin-top:3px;flex:none}"
  + ".bku-panel .bku-sub{color:var(--ink-faint,#9a9188);font-size:calc(12px * var(--fs));line-height:1.55}"
  + ".bku-panel .bku-risk{color:#e0a33a;font-size:calc(12px * var(--fs));line-height:1.55;margin:6px 0}"
  + ".bku-panel .bku-status{font-size:calc(12.5px * var(--fs));line-height:1.55;margin:8px 0;white-space:pre-wrap;word-break:break-word}"
  + ".bku-panel .bku-summary{font-size:calc(12px * var(--fs));line-height:1.6;margin:8px 0;white-space:pre-wrap;word-break:break-word;"
  + "background:rgba(255,255,255,.04);border-radius:10px;padding:10px}"
  + ".bku-panel .bku-head{display:flex;align-items:center;justify-content:space-between;gap:8px}"
  + ".bku-panel .bku-sep{height:1px;background:rgba(255,255,255,.09);margin:12px 0}";
function _ensureStyle(){
  if(typeof document === "undefined" || !document.createElement) return;
  try{ if(document.getElementById(UI_STYLE_ID)) return; }catch(e){ }
  var s = document.createElement("style");
  s.id = UI_STYLE_ID;
  s.textContent = UI_CSS;
  try{ (document.head || document.body).appendChild(s); }catch(e){ }
}
function _el(tag, cls, text){
  var n = document.createElement(tag);
  if(cls) n.className = cls;
  if(text != null) n.textContent = String(text);
  return n;
}
function _mount(node){ try{ if(typeof mountModal === "function") mountModal(node); }catch(e){ } }
function _unmount(node){
  if(!node) return;
  try{ if(typeof unmountModal === "function"){ unmountModal(node); return; } }catch(e){ }
  try{ if(node.remove) node.remove(); }catch(e){ }
}
function _hasBridgeWrite(){
  var br = _bridge();
  try{ return !!(br && typeof br.write === "function" && (typeof br.hasBridge !== "function" || br.hasBridge())); }
  catch(e){ return false; }
}

function close(){
  _unmount(document.getElementById("bku_panel"));
  _unmount(document.getElementById("bku_scrim"));
}

function backupUiOpen(){
  if(typeof document === "undefined" || !document.body) return;
  _ensureStyle();
  if(document.getElementById("bku_panel")) return;

  var scrim = _el("div", "bku-scrim");
  scrim.id = "bku_scrim";
  scrim.__motionClose = close;
  scrim.onclick = close;
  document.body.appendChild(scrim); _mount(scrim);

  var panel = _el("div", "bku-panel");
  panel.id = "bku_panel";
  panel.setAttribute("role", "dialog");
  panel.setAttribute("aria-modal", "true");
  panel.setAttribute("aria-label", "备份与恢复");
  panel.__motionClose = close;

  var head = _el("div", "bku-head");
  head.appendChild(_el("strong", null, "备份与恢复"));
  var btnX = _el("button", "btn ghost", "✕");
  btnX.setAttribute("aria-label", "关闭备份与恢复");
  btnX.onclick = close;
  head.appendChild(btnX);
  panel.appendChild(head);

  /* --- 立即备份 --- */
  panel.appendChild(_el("h3", null, "立即备份"));
  var ui = { busy: false };
  function checkRow(label, hint){
    var row = _el("label", "bku-row");
    var cb = _el("input");
    cb.type = "checkbox";
    cb.checked = false;                     /* 默认关：每次打开都要显式勾 */
    var box = _el("span");
    box.appendChild(_el("span", null, label));
    if(hint) box.appendChild(_el("div", "bku-sub", hint));
    row.appendChild(cb); row.appendChild(box);
    panel.appendChild(row);
    return cb;
  }
  ui.chkKeys = checkRow("包含 API Key", "把接口密钥原样写进备份包（默认不含）。");
  ui.chkMem = checkRow("包含私有记忆", "角色卡的私有记忆 / 关系与 Soul 记忆备份（默认剥离）。");
  ui.chkSaf = checkRow("备份后同时导出到系统文件", "存好后再弹系统文件选择器，让你另存一份到下载目录/网盘。");
  ui.est = _el("div", "bku-sub", "预估体积：计算中…");
  panel.appendChild(ui.est);
  panel.appendChild(_el("div", "bku-risk",
    "⚠️ 勾选「包含 API Key」后，备份包里是明文密钥——任何拿到这个文件的人都能读出并盗用；"
    + "勾选「包含私有记忆」后，角色的私密记忆与关系也会可读。不确定就先都不勾，需要完整迁移时再勾。"));

  var refreshEstimate = function(){
    var token = (ui.estToken = (ui.estToken || 0) + 1);
    var b1 = _b1();
    ui.est.textContent = "预估体积：计算中…";
    if(!b1){ ui.est.textContent = "预估体积：无法估算（采集组件未加载）"; return; }
    var inc = buildBackupOptions({ apiKeys: ui.chkKeys.checked, privateMemory: ui.chkMem.checked });
    Promise.resolve(b1.collect({ apiKeys: inc.apiKeys, privateMemory: inc.privateMemory, uploads: inc.uploads }))
      .then(function(col){
        if(token !== ui.estToken) return;
        var est = estimateSize(col);
        ui.est.textContent = "预估体积：" + est.text + (est.bytes ? "" : "（本机暂无可备份数据）")
          + (est.notice ? "；⚠️ " + est.notice : "");
      }, function(e){
        if(token !== ui.estToken) return;
        ui.est.textContent = "预估体积：无法估算（" + ((e && e.message) || e) + "）";
      });
  };
  ui.chkKeys.onchange = refreshEstimate;
  ui.chkMem.onchange = refreshEstimate;

  var btnRun = _el("button", "btn", "立即备份");
  var btnRow = _el("div", "btnrow");
  btnRow.appendChild(btnRun);
  panel.appendChild(btnRow);
  ui.status = _el("div", "bku-status", "");
  panel.appendChild(ui.status);

  if(!_hasBridgeWrite()){
    ui.status.textContent = "当前环境没有原生备份桥：可以预览体积与校验备份包，但写入/导出需在 App 内进行。";
  }

  btnRun.onclick = function(){
    if(ui.busy) return;
    ui.busy = true; btnRun.disabled = true;
    ui.status.textContent = "采集中…";
    var inc = buildBackupOptions({ apiKeys: ui.chkKeys.checked, privateMemory: ui.chkMem.checked });
    runBackup({ includes: inc, saf: ui.chkSaf.checked }).then(function(r){
      ui.status.textContent = "✅ 已备份：" + r.name + " · " + humanBytes(r.bytesLen)
        + (r.saf && r.saf.ok ? " · 已导出到系统文件" : "")
        + (r.saf && r.saf.ok === false ? "（导出未完成：" + (r.saf.error || "已取消") + "）" : "")
        + (formatDroppedNotice(r.dropped) ? "\n⚠️ " + formatDroppedNotice(r.dropped) : "");
      backupUiSyncCard();
      refreshEstimate();
    }, function(e){
      ui.status.textContent = "❌ 备份失败：" + ((e && e.message) || e);
      backupUiSyncCard();
    }).then(function(){ ui.busy = false; btnRun.disabled = false; });
  };

  panel.appendChild(_el("div", "bku-sep"));

  /* --- 自动备份 --- */
  panel.appendChild(_el("h3", null, "自动备份"));
  var cfg = readCfg();
  var autoRow = _el("label", "bku-row");
  var chkAuto = _el("input"); chkAuto.type = "checkbox"; chkAuto.checked = cfg.auto === true;
  var autoBox = _el("span");
  autoBox.appendChild(_el("span", null, "自动备份"));
  autoBox.appendChild(_el("div", "bku-sub", "开关本身存 nd_backup_cfg；定时触发在 B5 接入后生效，现在打开也不会自动跑。"));
  autoRow.appendChild(chkAuto); autoRow.appendChild(autoBox);
  panel.appendChild(autoRow);
  chkAuto.onchange = function(){
    saveCfg({ auto: chkAuto.checked === true });
    ui.status.textContent = chkAuto.checked ? "自动备份已开（等 B5 定时触发接入）。" : "自动备份已关。";
  };
  ui.health = _el("div", "bku-sub", formatHealth(readHealth()));
  panel.appendChild(ui.health);

  panel.appendChild(_el("div", "bku-sep"));

  /* --- 从文件恢复 --- */
  panel.appendChild(_el("h3", null, "从文件恢复"));
  panel.appendChild(_el("div", "bku-sub",
    "选中一个备份包，先做完整校验（schema / 逐文件 SHA-256 / manifestDigest）并显示摘要；"
    + "确认恢复后先自动写一份 pre-restore 快照并读回校验，通过才按域合并写入（每域回读比对）。"));
  var btnRestore = _el("button", "btn ghost", "选择备份包并校验");
  var restoreRow = _el("div", "btnrow");
  restoreRow.appendChild(btnRestore);
  panel.appendChild(restoreRow);
  ui.summary = _el("div", "bku-summary", "");
  ui.summary.style.display = "none";
  panel.appendChild(ui.summary);

  /* 二次确认区：校验通过才出现。keepBoth 只影响聊天同 key 冲突。 */
  var keepRow = _el("label", "bku-row");
  var chkKeep = _el("input"); chkKeep.type = "checkbox"; chkKeep.checked = false;
  var keepBox = _el("span");
  keepBox.appendChild(_el("span", null, "聊天冲突保留两者"));
  keepBox.appendChild(_el("div", "bku-sub", "同 key 聊天不覆盖，导入的一份改名为 …__restored_<时间>；不勾则同 key 以包内为准。"));
  keepRow.appendChild(chkKeep); keepRow.appendChild(keepBox);
  keepRow.style.display = "none";
  panel.appendChild(keepRow);
  var btnDo = _el("button", "btn", "确认恢复（先自动快照）");
  var doRow = _el("div", "btnrow");
  doRow.appendChild(btnDo);
  doRow.style.display = "none";
  panel.appendChild(doRow);
  var btnRollback = _el("button", "btn ghost", "从恢复前快照回滚");
  var rollRow = _el("div", "btnrow");
  rollRow.appendChild(btnRollback);
  rollRow.style.display = "none";
  panel.appendChild(rollRow);
  ui.pending = null;

  function showRestoreResult(r){
    var lines = [];
    if(r && r.ok){
      lines.push("✅ 恢复完成（范围：" + String(r.scope || "full") + "）");
      var ws = Object.keys(r.written || {}).map(function(k){ return k + " " + r.written[k]; });
      if(ws.length) lines.push("写入域：" + ws.join(" · "));
      if(r.snapshot && r.snapshot.name) lines.push("恢复前快照：" + r.snapshot.name
        + (r.snapshot.verified ? "（读回校验通过）" : ""));
      else lines.push("恢复前快照：无（原数据为空，没有可覆盖内容）");
      (r.notes || []).forEach(function(n){ lines.push("· " + n); });
      lines.push("建议刷新页面或重开聊天，让界面重新读取恢复后的数据。");
    }else{
      lines.push("❌ 恢复中止：" + String((r && r.error) || "未知错误"));
      if(r && r.domain) lines.push("失败域：" + r.domain);
      lines.push("（已停止后续域；可点下方按钮从恢复前快照回滚，或重试恢复）");
      (r && r.notes || []).forEach(function(n){ lines.push("· " + n); });
    }
    ui.summary.textContent = lines.join("\n");
  }

  btnRestore.onclick = function(){
    if(ui.busy) return;
    ui.busy = true; btnRestore.disabled = true;
    ui.summary.style.display = "block";
    ui.summary.textContent = "等待选择文件…";
    keepRow.style.display = "none"; doRow.style.display = "none"; rollRow.style.display = "none";
    ui.pending = null;
    inspectFile({}).then(function(r){
      ui.pending = { bytes: r.bytes, name: r.name };
      var lines = formatManifest(r.manifest);
      lines.push("");
      lines.push("✅ 校验通过。点「确认恢复」才会写入；写入前会先做本机快照并读回校验。");
      ui.summary.textContent = lines.join("\n");
      keepRow.style.display = "flex"; doRow.style.display = "flex";
    }, function(e){
      ui.summary.textContent = "❌ 校验失败：" + ((e && e.message) || e) + "\n（未写入任何数据）";
    }).then(function(){ ui.busy = false; btnRestore.disabled = false; });
  };

  /* 仓内禁止裸 confirm（test_auditfix_confirms4）：走 app.js 的异步 uiConfirm。 */
  function askConfirm(title, body, okLabel){
    try{ if(typeof uiConfirm === "function") return Promise.resolve(uiConfirm(title, body, okLabel)); }catch(e){ /* 降级：直接确认 */ }
    return Promise.resolve(true);
  }

  btnDo.onclick = function(){
    if(ui.busy || !ui.pending) return;
    var rst = _restore();
    if(!rst || typeof rst.restore !== "function"){
      ui.summary.textContent = "❌ 恢复组件未加载（缺少 RP_BACKUP_RESTORE），未写入任何数据。";
      return;
    }
    var keep = chkKeep.checked === true;
    askConfirm("确认恢复", "会先自动写一份恢复前快照并读回校验，再按域合并写入本机数据。确定恢复？", "恢复").then(function(okGo){
      if(!okGo) return;
      ui.busy = true; btnDo.disabled = true;
      ui.summary.textContent = "恢复中：校验 -> 快照 -> 按域写入 -> 回读比对…";
      return rst.restore(ui.pending.bytes, { scope: "full", keepBoth: keep }).then(function(r){
        ui.pending.rollback = (r && r.rollback) || null;
        showRestoreResult(r);
        rollRow.style.display = (ui.pending.rollback) ? "flex" : "none";
        backupUiSyncCard();
      }, function(e){
        /* 校验/选择/快照在写入前失败：零写入，直接抛到这里 */
        ui.summary.textContent = "❌ 恢复中止（未写入任何数据）：" + ((e && e.message) || e);
      }).then(function(){ ui.busy = false; btnDo.disabled = false; });
    });
  };

  btnRollback.onclick = function(){
    if(ui.busy || !ui.pending || !ui.pending.rollback) return;
    askConfirm("从快照回滚", "从恢复前快照回滚？本次恢复期间新增的数据会被清除。", "回滚").then(function(okGo){
      if(!okGo) return;
      ui.busy = true; btnRollback.disabled = true;
      ui.summary.textContent = "回滚中：读回快照 -> 覆盖 -> 校验…";
      return Promise.resolve(ui.pending.rollback()).then(function(r){
        showRestoreResult(r);
        rollRow.style.display = "none";
      }, function(e){
        ui.summary.textContent = "❌ 回滚失败：" + ((e && e.message) || e);
      }).then(function(){ ui.busy = false; btnRollback.disabled = false; });
    });
  };

  document.body.appendChild(panel); _mount(panel);
  refreshEstimate();
}
function backupUiClose(){ if(typeof document !== "undefined") close(); }

var api = {
  CFG_KEY: CFG_KEY, HEALTH_KEY: HEALTH_KEY,
  buildBackupOptions: buildBackupOptions, estimateSize: estimateSize,
  formatHealth: formatHealth, formatManifest: formatManifest, formatDroppedNotice: formatDroppedNotice,
  backupName: backupName, humanBytes: humanBytes, utf8Len: utf8Len,
  readCfg: readCfg, saveCfg: saveCfg, readHealth: readHealth, saveHealth: saveHealth,
  collectAndPack: collectAndPack, runBackup: runBackup, inspectFile: inspectFile,
  backupUiCardHTML: backupUiCardHTML, backupUiSyncCard: backupUiSyncCard,
  backupUiOpen: backupUiOpen, backupUiClose: backupUiClose
};
if(typeof window !== "undefined" && window){
  if(!window.RP_BACKUP_UI) window.RP_BACKUP_UI = api;
  if(!window.backupUiOpen) window.backupUiOpen = backupUiOpen;
  if(!window.backupUiClose) window.backupUiClose = backupUiClose;
  if(!window.backupUiCardHTML) window.backupUiCardHTML = backupUiCardHTML;
  if(!window.backupUiSyncCard) window.backupUiSyncCard = backupUiSyncCard;
}
if(typeof module !== "undefined" && module.exports) module.exports = api;
return api;
})();
