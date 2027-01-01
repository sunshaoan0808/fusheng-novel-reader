/* 蒸馏 UI v2 (2026-10-07): 5 步向导。
 * Step 0 上传 → Step 1 发现角色(自动) → Step 2 配置 → Step 3 蒸馏 → Step 4 剧本包
 */
var DISTILL_UI = (function(){
"use strict";

var S = {
  step: 0,
  text: null, fileName: null, chunks: [],
  discovered: [],   // 发现的角色
  selected: {},     // 选中的角色名
  charModes: {},    // 分级蒸馏档位: {角色名: "full" 精蒸 | "batch" 速写 | "skeleton" 骨架}，选角步逐人可改
  manualFine: {},   // 用户手动改选为 full 的角色标记（绕过自动上限 3）
  plan: null,
  pkg: null,
  running: false,   // 镜像: 是否有任一 run 在跑 (syncRunning 维护)
  viewPkgId: null,  // 进度详情页正在看哪个包的 run
  pkgSelMode: false,
  pkgSel: {},
  restoredPrep: false   // 本次 render 是否要出「已恢复上次未完成的准备」提示
};

/* 多剧本并行蒸馏 (2026-11-28 用户拍板): 运行状态按剧本包拆成独立 run 上下文。
 * 向导状态 (S) 只负责"正在准备的那一本", 开跑即脱钩进 RUNS —— 两本书同时蒸
 * 互不踩状态 (此前全局单例: 第二本开跑会把第一本的卡落进错误的包)。
 * run = {pkgId, novel, fileName, chunks, depth, chars, paused, aborted,
 *        stageState, lastProg, arbAccum, doneChars, saveCkpt} */
var RUNS = {};
var planGenSeq = 0;   /* 计划书生成代次：返回/重生成/开跑均递增，防迟到 LLM 响应写回旧计划 */
/* F-P2（安全审计 P2）: 角色名一律来自导入包/落盘 JSON，直接作对象键会被
 * "__proto__" 等名字改写原型。统一用 null 原型字典：违禁名也只是普通键。 */
function dict(src){
  var o = Object.create(null);
  if(src && typeof src === "object") Object.keys(src).forEach(function(k){ o[k] = src[k]; });
  return o;
}
function syncRunning(){
  S.running = Object.keys(RUNS).length > 0;
  /* 手机长任务: 有 run 在跑就向原生要屏幕常亮 (锁屏/息屏≈WebView 定时器节流+断流),
   * 跑完/中止置回。原生桥不支持 (旧包/桌浏览器) 时静默跳过。 */
  try{ if(typeof window !== "undefined" && window.Android && typeof window.Android.setKeepScreen === "function") window.Android.setKeepScreen(S.running); }catch(e){}
  _syncProgTimer();
}
function viewedRun(){ return S.viewPkgId ? (RUNS[S.viewPkgId] || null) : null; }

/* P2-11: 收敛到 escutil.js 的 escH()（此前只转 & < >，现统一为全实体转义）；
   独立加载（测试 vm）无 escH 时回退同款实现 */
var esc = (typeof escH === "function") ? escH : function(s){ return String(s || "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;"); };

/* HTML 属性转义：esc 现已含双引号转义，escA 仅保留为语义别名（data-* 属性值专用）。
 * dataset 读出即原文，无 JS 解析层，只需 HTML 层转义（XSS 修复 2026-10-13）。 */
function escA(s){
  return esc(s);
}

/* 书名显示名解析（改名只改显示名，不动包内 novel / id）。
 * 真实 App 里 app_shelf.js 的 bookDisplayName 已在首屏加载；单测 vm 沙盒可能没加载它，
 * 缺省回落到包内原名，保证本文件可独立执行。 */
function pkgDisplayName(pkgId, novel){
  try{ if(typeof bookDisplayName === "function") return bookDisplayName("distill_" + pkgId, novel); }
  catch(e){ console.warn('[fusheng]', e && e.message || e); }
  return novel;
}

/* 断点续跑键: 按「书 + 角色集合 + 深度」指纹，与 pkg id 解耦。
 * 旧实现把这把键绑在 S.pkg.id 上，而每次发现角色都 createPackage 生成新 id，
 * 于是每个会话都得到新键 —— 旧断点永远读不到。 */
function ckptFingerprint(fileName, chars, depth){
  var s = String(fileName || "") + "|" + chars.slice().sort().join(",") + "|" + (depth || "");
  var h = 5381;
  for(var i = 0; i < s.length; i++){ h = ((h << 5) + h + s.charCodeAt(i)) | 0; }
  return (h >>> 0).toString(36) + "_" + s.length.toString(36);
}

/* 断点存储助手：nd_distill_ckpt_* 已入 RP_STORE 真搬家名单（落 IDB、删 LS 副本）。
 * 写：先落 LS 保底再 syncBig 搬家；读：先问 MEM 镜像（warmCache 预热）、未命中回落 LS；
 * 删：LS 与 IDB 一并清。nd_distill_ckpt_idx 是小映射键，不在此列、仍直存 LS。 */
function ckptStoreGet(k){
  var s = null;
  try{ if(typeof RP_STORE !== "undefined") s = RP_STORE.getSync(k); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  if(s == null){ try{ s = localStorage.getItem(k); }catch(e){ console.warn('[fusheng]', e && e.message || e); } }
  return s;
}
function ckptStoreSet(k, v){
  try{ localStorage.setItem(k, v); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  try{ if(typeof RP_STORE !== "undefined"){ RP_STORE.cacheSet(k, v); RP_STORE.syncBig(k, v); } }catch(e){ console.warn('[fusheng]', e && e.message || e); }
}
function ckptStoreDel(k){
  try{ localStorage.removeItem(k); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  try{ if(typeof RP_STORE !== "undefined" && RP_STORE.removeItemAsync) RP_STORE.removeItemAsync(k); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
}
function ckptExists(k){
  if(ckptStoreGet(k) != null) return true;
  try{ return !!(typeof RP_STORE !== "undefined" && RP_STORE.hasIdbMark && RP_STORE.hasIdbMark(k)); }catch(e){ return false; }
}

/* 断点键登记册: 一个包一生用过的全部断点键 (整本/单人重蒸/粗蒸升级各一把,
 * 指纹口径互不相同)。删除与整本重蒸时按登记册逐个清 —— 漏一把, 下次导入
 * 同一本书就会以「断点续跑」的形式还魂 (用户实报: 删了蒸馏内容再导入还有残余)。 */
var CKPT_ALL_KEY = "nd_distill_ckpt_all";
function registerCkptKey(pkgId, ckptKey){
  if(!pkgId || !ckptKey) return;
  try{
    var all = JSON.parse(localStorage.getItem(CKPT_ALL_KEY) || "{}");
    var arr = all[pkgId] || [];
    if(arr.indexOf(ckptKey) < 0){ arr.push(ckptKey); all[pkgId] = arr; localStorage.setItem(CKPT_ALL_KEY, JSON.stringify(all)); }
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
}
function collectPkgCkptKeys(pkgId){
  var set = {};
  try{
    var ci = JSON.parse(localStorage.getItem("nd_distill_ckpt_idx") || "{}");
    if(ci[pkgId]) set[ci[pkgId]] = 1;
    var all = JSON.parse(localStorage.getItem(CKPT_ALL_KEY) || "{}");
    (all[pkgId] || []).forEach(function(k){ set[k] = 1; });
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  /* 存量兜底: 登记册上线前写下的单人断点没有登记, 按指纹口径现场推导 */
  try{
    var pkg = DISTILL_PACKAGE.getPackage(pkgId);
    var sess = readSession(pkgId);
    var depths = {};
    depths[(sess && sess.depth) || "full"] = 1; depths["full"] = 1;
    if(pkg){
      var names = (pkg.characters || []).map(function(c){ return c.name; });
      Object.keys(depths).forEach(function(d){
        if(sess && sess.fileName && names.length)
          set["nd_distill_ckpt_" + ckptFingerprint(sess.fileName, names, d)] = 1;
        names.forEach(function(n){ set["nd_distill_ckpt_" + ckptFingerprint(pkg.novel, [n], d)] = 1; });
      });
    }
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  return Object.keys(set);
}
/* 彻底清掉一个包的全部运行态: 断点 (登记册+推导兜底)、向导准备、选角记忆、会话。
 * 删除包与整本重蒸共用; 包本体数据由调用方决定删 (deletePackage) 还是清 (wipeOutputs)。 */
function wipePkgRuntimeState(pkgId){
  collectPkgCkptKeys(pkgId).forEach(function(k){ ckptStoreDel(k); });
  try{
    var ci = JSON.parse(localStorage.getItem("nd_distill_ckpt_idx") || "{}");
    if(ci[pkgId]){ delete ci[pkgId]; localStorage.setItem("nd_distill_ckpt_idx", JSON.stringify(ci)); }
    var all = JSON.parse(localStorage.getItem(CKPT_ALL_KEY) || "{}");
    if(all[pkgId]){ delete all[pkgId]; localStorage.setItem(CKPT_ALL_KEY, JSON.stringify(all)); }
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  /* 向导准备/选角按书指纹存、与包脱钩: 从会话与落盘准备反查这本书的文件名再清 */
  var fileNames = {};
  try{
    var sess = readSession(pkgId);
    if(sess && sess.fileName) fileNames[sess.fileName] = 1;
    for(var i = 0; i < localStorage.length; i++){
      var k = localStorage.key(i);
      if(k && k.indexOf("nd_distill_prep_") === 0){
        var pp = JSON.parse(localStorage.getItem(k) || "null");
        if(pp && pp.pkgId === pkgId && pp.fileName) fileNames[pp.fileName] = 1;
      }
    }
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  Object.keys(fileNames).forEach(function(fn){
    clearPrep(fn);
    try{ localStorage.removeItem(pickKeyFor(fn)); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  });
  clearSession(pkgId);
  clearPendingRetryFor(pkgId);
  /* 经典收录连带失效: 包都删了/重蒸了, 收录与指向它的助手人设不能留 */
  try{ if(typeof ND_CLASSICS !== "undefined") ND_CLASSICS.removePackage(pkgId); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
}

/* 未完成蒸馏的会话记录: 与断点 (nd_distill_ckpt_*) 配套 —— 断点存块级进度,
 * 会话存"哪本书/哪些角色/哪个包/已完成几个", 让续蒸入口找得到、说得清。
 * 并行蒸馏后按包存多条 (nd_distill_sessions = {pkgId: sess});
 * 旧单条 nd_distill_session 首次读时自动迁入。 */
var SESSION_KEY = "nd_distill_session";
var SESSIONS_KEY = "nd_distill_sessions";
function readSessions(){
  var all = {};
  try{ all = JSON.parse(localStorage.getItem(SESSIONS_KEY) || "{}") || {}; }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  try{
    var legacy = JSON.parse(localStorage.getItem(SESSION_KEY) || "null");
    if(legacy && legacy.pkgId && !all[legacy.pkgId]){
      all[legacy.pkgId] = legacy;
      localStorage.setItem(SESSIONS_KEY, JSON.stringify(all));
      localStorage.removeItem(SESSION_KEY);
    }
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  return all;
}
function readSession(pkgId){
  var all = readSessions();
  if(pkgId) return all[pkgId] || null;
  var ks = Object.keys(all);
  return ks.length ? all[ks[0]] : null;
}
function writeSessionFor(sess){
  if(!sess || !sess.pkgId) return;
  var all = readSessions();
  all[sess.pkgId] = sess;
  try{ localStorage.setItem(SESSIONS_KEY, JSON.stringify(all)); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
}
function clearSession(pkgId){
  var all = readSessions();
  if(pkgId) delete all[pkgId]; else all = {};
  try{ localStorage.setItem(SESSIONS_KEY, JSON.stringify(all)); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  try{ localStorage.removeItem(SESSION_KEY); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
}
/* 「只重试失败块」待上传记录: 用户在包详情点了按钮但还没上传原文时记下目标包,
 * 回到上传页重新选择同一本书的文件后由 onFile 直接接续蒸 (跳过发现角色向导)。 */
var RETRY_PENDING_KEY = "nd_distill_retry_pending";
function readPendingRetry(){
  try{ var r = JSON.parse(localStorage.getItem(RETRY_PENDING_KEY) || "null"); return (r && r.pkgId) ? r : null; }
  catch(e){ console.warn('[fusheng]', e && e.message || e); return null; }
}
function writePendingRetry(pkgId, fileName){
  try{ localStorage.setItem(RETRY_PENDING_KEY, JSON.stringify({pkgId: pkgId, fileName: fileName || "", ts: Date.now()})); }
  catch(e){ console.warn('[fusheng]', e && e.message || e); }
}
function clearPendingRetry(){
  try{ localStorage.removeItem(RETRY_PENDING_KEY); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
}
function clearPendingRetryFor(pkgId){
  var r = readPendingRetry();
  if(r && r.pkgId === pkgId) clearPendingRetry();
}

/* 旧卡留底: 覆盖某角色的卡之前, 把它现有的卡存进包内 char_backups 分区
 * (与精蒸补蒸 :1717-1722 同一存储, 同一人只保留最近一版旧卡)。
 * 无旧卡 (首次蒸馏) 时静默跳过。审计发现 #4/#13: 整本重跑/重蒸/补蒸都会
 * 直接覆盖旧卡, 此前只有补蒸会备份, 且备份没有任何恢复入口。 */
function backupCharCard(pkgId, name){
  if(!pkgId || !name) return false;
  try{
    var old = DISTILL_PACKAGE.getCharacterCard(pkgId, name);
    if(!old) return false;
    /* F-P2: char_backups 以角色名为键，load 出来的老数据也转 null 原型 */
    var backups = dict(DISTILL_PACKAGE.getData(pkgId, "char_backups"));
    var pkg = DISTILL_PACKAGE.getPackage(pkgId);
    backups[name] = {card: old, mode: getPkgCharMode(pkg, name), ts: Date.now()};
    DISTILL_PACKAGE.saveData(pkgId, "char_backups", backups);
    return true;
  }catch(e){ console.warn('[fusheng]', e && e.message || e); return false; }
}

/* 分阶段保存: 一个角色蒸完就立刻把它的卡写进剧本包。
 * (此前卡要等全部角色跑完才批量生成, 中途切页/卡住/被杀 = 包里 0 张卡。)
 * saveCardFor 保持原签名 (test_distill_home 静态断言依赖它), 内部转调
 * _saveCardFor; skipBackup=true 用于同一轮已经备份过的二次兜底落卡。 */
function saveCardFor(pkgId, ch, entry){
  return _saveCardFor(pkgId, ch, entry, false);
}
/* 计数字段与派生字段不算实质内容 (审计发现 #11): 管线自动统计的
 * description/dialogue/thought/chunk_count 恒有值 (可能是字符串 "0"),
 * evidence_source 由账本事实块号确定性拼出 —— 只看它们会把"全空档案"
 * 误判成有内容, 建出一张 description 为空的卡。字符串 "0" 同样不算。 */
var CARD_COUNT_FIELDS = ["description_count", "dialogue_count", "thought_count", "chunk_count"];
var CARD_DERIVED_FIELDS = ["evidence_source"];
function hasSubstantiveField(fields){
  return Object.keys(fields || {}).some(function(k){
    if(k === "early" || k === "mid" || k === "late") return false;
    if(CARD_COUNT_FIELDS.indexOf(k) >= 0 || CARD_DERIVED_FIELDS.indexOf(k) >= 0) return false;
    var v = String(fields[k] == null ? "" : fields[k]).trim();
    return !!v && v !== "0";
  });
}
function _saveCardFor(pkgId, ch, entry, skipBackup){
  if(!entry || !pkgId) return false;
  if(!hasSubstantiveField(entry.fields)){
    /* 全空不建卡, 但要明确记一条蒸馏失败, 否则失败无声无息 (旧批量条目
     * 没有 gateFailures 字段, 这里补上让仲裁报告看得见)。 */
    if(!Array.isArray(entry.gateFailures)) entry.gateFailures = [];
    var marked = entry.gateFailures.some(function(g){ return g && g.kind === "empty_fields"; });
    if(!marked) entry.gateFailures.push({chunk: "", kind: "empty_fields", field: ""});
    return false;
  }
  /* 真正要覆盖时才备份: 全空条目上面已提前返回, 旧卡原样不动, 不必留底。 */
  if(!skipBackup) backupCharCard(pkgId, ch);
  var card = {
    name: ch,
    description: entry.fields.core_identity || "",
    personality: entry.fields.core_traits || "",
    first_mes: "",
    _distill: entry.fields
  };
  /* 审计 #10: 字段 -> 事实 seq 映射随卡持久化 (不可枚举挂在 entry 上,
   * 这里显式拷到卡里), 卡外仍可用 seq 反查账本事实。无映射不写空对象。 */
  if(entry._fieldFacts && Object.keys(entry._fieldFacts).length) card._fieldFacts = entry._fieldFacts;
  if(entry._fieldFactCoverage) card._fieldFactCoverage = entry._fieldFactCoverage;
  DISTILL_PACKAGE.saveCharacterCard(pkgId, ch, card);
  return true;
}
function saveArbFor(run, ch, entry){
  if(!entry || !run) return;
  if((entry.conflicts || []).length || (entry.gateFailures || []).length){
    run.arbAccum[ch] = {conflicts: entry.conflicts || [], gateFailures: entry.gateFailures || []};
    try{ DISTILL_PACKAGE.saveData(run.pkgId, "arbitration", run.arbAccum); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  }
}

/* 把本轮账本证据落进包内独立分区 "ledger" (审计发现 #2/#3):
 * 逐字事实 (ledgerFacts, 带 quote/来源块/类型/阶段)、拒收与裁判记录
 * (ledgerAudit)、串名清空/未核 (crossnameStripped/Unverified)、门禁失败与
 * 冲突。这些此前只挂在返回值上, 整轮成功后 checkpoint 一删就全没了。
 * 走 DISTILL_PACKAGE.saveData 的既有分区约定 (localStorage + RP_STORE 大包
 * 搬家), 重开 App 仍在。只在本阶段成功 (未中止) 时覆盖, 中止轮保留上一版
 * 快照, 不会用半截数据把完整证据冲掉。 */
/* 抽取失败汇总: 把账本审计里的 extract_failed 拒收按原因聚合, 供完成提示
 * 与包页横幅共用。此前失败原因只躺在蒸馏审计页的拒收列表里, 进度与完成
 * 提示一个字不提, 用户只看到「失败率高」却无从下手 (2026-12-06 实报)。 */
function extractFailSummary(audit){
  if(!audit) return null;
  var failed = (audit.rejected || []).filter(function(r){ return r.kind === "extract_failed"; });
  var skipped = (audit.stats && audit.stats.skippedChunks) || failed.length;
  if(!skipped && !failed.length) return null;
  var byReason = {};
  failed.forEach(function(r){
    var k = String(r.reason || "未知原因").slice(0, 60);
    byReason[k] = (byReason[k] || 0) + 1;
  });
  var top = Object.keys(byReason).sort(function(x, y){ return byReason[y] - byReason[x]; }).slice(0, 3)
    .map(function(k){ return k + (byReason[k] > 1 ? " ×" + byReason[k] : ""); });
  return {skipped: skipped, reasons: top};
}

function persistLedgerEvidence(pkgId, profiles, chars){
  if(!pkgId || !profiles) return false;
  try{
    var names = (chars && chars.length) ? chars : Object.keys(profiles);
    var facts = {}, gateFailures = {}, conflicts = {}, fieldFacts = {}, fieldCoverage = {};
    var factCount = 0;
    names.forEach(function(ch){
      var e = profiles[ch];
      if(!e) return;
      var lf = e.ledgerFacts;
      if(lf && lf.length){
        facts[ch] = lf.map(function(f){
          return {charId: f.charId, type: f.type, statement: f.statement,
            quote: f.quote, chunkId: f.chunkId, stage: f.stage, seq: f.seq,
            conflictFlag: !!f.conflictFlag, unverified: !!f.unverified};
        });
        factCount += lf.length;
      }
      /* 审计 #10: 字段->事实 seq 映射随证据快照持久化, 卡外可复核 */
      if(e._fieldFacts && Object.keys(e._fieldFacts).length) fieldFacts[ch] = e._fieldFacts;
      if(e._fieldFactCoverage) fieldCoverage[ch] = e._fieldFactCoverage;
      if(e.gateFailures && e.gateFailures.length) gateFailures[ch] = e.gateFailures;
      if(e.conflicts && e.conflicts.length) conflicts[ch] = e.conflicts;
    });
    var audit = profiles.ledgerAudit || null;
    var stripped = profiles.crossnameStripped || [];
    var unverified = profiles.crossnameUnverified || [];
    var hasAny = factCount || audit || stripped.length || unverified.length ||
      Object.keys(gateFailures).length || Object.keys(conflicts).length ||
      Object.keys(fieldFacts).length;
    if(!hasAny) return false;   /* 粗蒸/旧链无账本证据: 不写空快照, 保留上一版 */
    DISTILL_PACKAGE.saveData(pkgId, "ledger", {
      ts: Date.now(),
      chars: names.slice(),
      factCount: factCount,
      facts: facts,
      audit: audit,
      gateFailures: gateFailures,
      conflicts: conflicts,
      fieldFacts: fieldFacts,
      fieldCoverage: fieldCoverage,
      crossnameStripped: stripped,
      crossnameUnverified: unverified
    });
    return true;
  }catch(e){ console.warn('[fusheng]', e && e.message || e); return false; }
}

/* 恢复上一版 (纯数据操作, 不弹窗不渲染, 便于测试): 读 char_backups,
 * 先把当前版本另存一份 (让恢复可逆), 再写回旧卡并还原档位标记。 */
function restoreBackupCard(pkgId, name){
  if(!pkgId || !name) return false;
  try{
    var backups = DISTILL_PACKAGE.getData(pkgId, "char_backups") || {};
    var b = backups[name];
    if(!b || !b.card) return false;
    backupCharCard(pkgId, name);   /* 当前版本留底, 恢复本身也可撤销 */
    DISTILL_PACKAGE.saveCharacterCard(pkgId, name, b.card);
    if(b.mode) setPkgCharMode(pkgId, name, b.mode);
    return true;
  }catch(e){ console.warn('[fusheng]', e && e.message || e); return false; }
}

/* 角色页「恢复上一版」入口: 带二次确认, 成功后重绘角色页 (审计发现 #13)。 */
async function restoreBackup(pkgId, name){
  var backups = DISTILL_PACKAGE.getData(pkgId, "char_backups") || {};
  var b = backups[name];
  if(!b || !b.card){ rpToast("没有可恢复的旧版本"); return; }
  if(!(await uiConfirm("恢复上一版", "恢复 " + esc(name) + " 的上一版角色卡？<br><br>当前版本会先另存一份（仍可再恢复回来），然后替换为上一版。", "恢复"))) return;
  if(restoreBackupCard(pkgId, name)){
    openCharacter(pkgId, name);
    if(typeof rpToast === "function") rpToast("已恢复 " + name + " 的上一版");
  }else{
    rpToast("恢复失败：备份数据不可用");
  }
}

function showHome(){
  S.step = 0;
  render();
}

/* 书架已保存原文：按书名匹配（忽略 .txt 后缀与首尾空白），续蒸直接从书架取原文。 */
function sameBookName(a, b){
  var x = String(a == null ? "" : a).replace(/\.txt$/i, "").trim();
  var y = String(b == null ? "" : b).replace(/\.txt$/i, "").trim();
  return !!x && x === y;
}
function findShelfEntry(title){
  try{
    if(typeof RP_ORIG === "undefined" || !RP_ORIG || typeof RP_ORIG.registry !== "function") return null;
    var list = RP_ORIG.registry() || [];
    for(var i = 0; i < list.length; i++){
      if(sameBookName(list[i] && list[i].title, title)) return list[i];
    }
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  return null;
}
function shelfHasBook(title){ return !!findShelfEntry(title); }
async function loadShelfText(title){
  var e = findShelfEntry(title);
  if(!e || typeof RP_ORIG === "undefined" || typeof RP_ORIG.ensure !== "function") return null;
  var data = await RP_ORIG.ensure(e.id);
  if(!data || !Array.isArray(data.chapters) || !data.chapters.length) return null;
  var text = data.chapters.map(function(c){ return (c.t || "") + "\n" + (c.x || ""); }).join("\n\n");
  return { title: data.title || e.title || title, text: text };
}
async function resumeFromShelf(pkgId){
  var sess = readSession(pkgId);
  if(!sess) return;
  if(RUNS[sess.pkgId]){ openProgress(sess.pkgId); return; }
  rpToast("正在从书架读取原文…");
  var book = null;
  try{ book = await loadShelfText(sess.fileName); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  if(!book || !book.text){
    rpToast("书架上没有《" + sess.fileName + "》的原文；请先在书架上传这本书");
    return;
  }
  S.text = book.text; S.fileName = sess.fileName;
  S.chunks = DISTILL_CHUNK.chunkNovel(S.text);
  resumeDistill(pkgId);
}

function resumeBannerHtml(){
  var all = readSessions();
  var out = "";
  Object.keys(all).forEach(function(pkgId){
    var sess = all[pkgId];
    if(!sess || RUNS[pkgId]) return;   // 正在跑的包走进度条, 不出续蒸横幅
    var hasCkpt = false;
    hasCkpt = ckptExists(sess.ckptKey);
    if(!hasCkpt) return;
    var total = (sess.chars || []).length;
    var doneN = (sess.done || []).length;
    var retryMode = !!sess.completedWithFailures;
    var canNow = !!(S.text && sameBookName(S.fileName, sess.fileName) && S.chunks && S.chunks.length);
    var fromShelf = !canNow && shelfHasBook(sess.fileName);
    out += `<div class="card" style="border-color:var(--gold)">` +
      `<div style="font-size:calc(14px * var(--fs));font-weight:600;margin-bottom:6px">` +
      (retryMode ? `⏳ 上次蒸馏已完成，但有 ${sess.retryFailed || 0} 个块抽取失败：《${esc(sess.fileName)}》`
                 : `⏳ 上次蒸馏未完成：《${esc(sess.fileName)}》`) + `</div>` +
      `<div style="font-size:calc(12px * var(--fs));color:var(--ink-dim);margin-bottom:10px">` +
      (retryMode ? `成功块的断点已保留，重新上传同一本书后只重试失败块，已完成的部分不会重跑。`
                 : `已完成 ${doneN}/${total} 个角色，角色卡已逐个保存进剧本包；其余进度（断点）也保留着，不会白跑。`) + `</div>` +
      (canNow
        ? `<button class="btn primary" data-dact="resumeDistill" data-did="${esc(pkgId)}">${retryMode ? "↻ 只重试失败块" : "继续蒸馏 →"}</button>`
        : (fromShelf
          ? `<button class="btn primary" data-dact="resumeFromShelf" data-did="${esc(pkgId)}">${retryMode ? "↻ 从书架只重试失败块" : "从书架继续 →"}</button>`
          : `<div style="font-size:calc(12px * var(--fs));color:var(--ink-faint)">书架上没有《${esc(sess.fileName)}》的原文；${retryMode ? "重新上传同名文件后只重试失败块" : "请先在书架上传这本书，之后可直接从书架继续"}。</div>`)) +
      `</div>`;
  });
  return out;
}
function paintResumeBanner(){
  var slot = document.getElementById("d_resume_slot");
  if(slot) slot.innerHTML = resumeBannerHtml();
}

/* 续蒸: 复用会话记录里的包与角色名单, 断点按指纹自动接上已蒸的块。 */
function resumeDistill(pkgId){
  var sess = readSession(pkgId);
  if(!sess){
    /* 兼容修复前已完成即清会话的旧包: 包内失败横幅还在时, 用包内名单重建最小重试会话 */
    var oldPkg = pkgId ? DISTILL_PACKAGE.getPackage(pkgId) : null;
    if(!oldPkg) return;
    var oldChars = (oldPkg.characters || []).map(function(c){ return c && c.name; }).filter(Boolean);
    if(!oldChars.length){ rpToast("这个剧本包没有角色名单，无法重试失败块"); return; }
    var oldModes = dict(null);
    oldChars.forEach(function(n){ oldModes[n] = getPkgCharMode(oldPkg, n); });
    sess = {pkgId: pkgId, fileName: oldPkg.novel, chars: oldChars, depth: "full",
      charModes: oldModes, done: [], ts: Date.now(), completedWithFailures: true};
    writeSessionFor(sess);
  }
  if(RUNS[pkgId] || RUNS[sess.pkgId]){ openProgress(sess.pkgId || pkgId); return; }
  if(!(S.text && sameBookName(S.fileName, sess.fileName) && S.chunks && S.chunks.length)){
    if(sess.completedWithFailures){
      writePendingRetry(pkgId, sess.fileName);
      rpToast("请先重新上传《" + sess.fileName + "》的原文文件：上传后会自动只重试失败块，不用重新发现角色");
      S.step = 0; render();
    } else {
      rpToast("请先从书架打开《" + sess.fileName + "》的原文再继续蒸馏");
    }
    return;
  }
  var pkg = sess.pkgId ? DISTILL_PACKAGE.getPackage(sess.pkgId) : null;
  S.pkg = pkg || DISTILL_PACKAGE.createPackage(sess.fileName);
  if(!pkg){
    S.pkg.characters = (sess.chars || []).map(function(n){ return {name: n, aliases: [], importance: 5}; });
    DISTILL_PACKAGE.updatePackage(S.pkg);
  }
  S.selected = dict(null);
  (sess.chars || []).forEach(function(n){ S.selected[n] = true; });
  /* 续蒸跳过发现向导，S.discovered 为空时按包角色/会话名单补齐，
   * 避免 onStartDistill 内的 pyramidQuota(S.discovered, ...) 把所有角色判空。 */
  var _pkgByName = dict(null);
  ((S.pkg && S.pkg.characters) || []).forEach(function(c){ if(c && c.name) _pkgByName[c.name] = c; });
  S.discovered = (sess.chars || []).map(function(n){
    return _pkgByName[n] || {name: n, aliases: [], importance: 5};
  });
  /* 续蒸沿用上一轮的档位（会话里有就还原），免得粗蒸的人续蒸时被默默改成精蒸 */
  S.charModes = dict(sess.charModes);
  S.manualFine = dict(sess.manualFine);
  S.plan = null;
  S.depth = sess.depth || "full";
  onStartDistill();
}

/* 内置剧本包 seed 由 rp/distill_builtin.js 提供（与穿越页共用，避免两份实现）。 */
function seedBuiltinPackages(){
  try{ if(window.RP_DISTILL_BUILTIN && window.RP_DISTILL_BUILTIN.seed) window.RP_DISTILL_BUILTIN.seed(); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
}

function show(){
  /* 2026-11-28 用户口径改版: 点「蒸馏」先落主页(上传+剧本包, 已蒸的卡随时点开看),
   * 蒸馏中也不再被进度页劫持 —— 进度在主页下方成条(runStripHtml), 点条才进详情。
   * 上一版 show() 蒸馏中强制回 step4 进度页, 用户实报: 进不去正常页面、
   * 且切页回来进度展示像暂停了。跑批一直在后台跑, prog 双写两处元素(paintProg),
   * 人在哪一页进度都实时刷。向导中途(steps 1-3)与完成页(5)保持原样不打扰。 */
  if(S.running || S.step === 4) S.step = 0;
  maybeRestorePrep();   /* 书已在手且有落盘的未完成准备 → 先恢复再渲染 */
  render();
  /* 书架「蒸馏它」带来的待处理文本（2026-12-03）：等同于用户刚选了这个文件 */
  try{
    var pu = window.__PENDING_UPLOAD__;
    if(pu && S.step === 0 && document.getElementById("d_file")){
      window.__PENDING_UPLOAD__ = null;
      S.text = pu.text; S.fileName = pu.title;
      S.chunks = DISTILL_CHUNK.chunkNovel(S.text);
      S.discovered = []; S.selected = dict(null); S.charModes = dict(null); S.manualFine = dict(null); S.pkg = null;
      var __autoId = null;
      if(pu.autoResume){
        try{
          var __allS = readSessions();
          Object.keys(__allS).forEach(function(pid){
            var __ss = __allS[pid];
            if(!__ss || RUNS[pid]) return;
            if(sameBookName(__ss.fileName, pu.title) && ckptExists(__ss.ckptKey)) __autoId = pid;
          });
        }catch(e){ console.warn('[fusheng]', e && e.message || e); }
      }
      var fi = document.getElementById("d_fileinfo");
      if(fi) fi.textContent = pu.title + ".txt · " + S.text.length + " 字 · " + S.chunks.length + " 块（来自书架）";
      var nx = document.getElementById("d_next0"); if(nx) nx.disabled = false;
      var dz = document.getElementById("d_dropzone"); if(dz) dz.classList.add("has-file");
      var dzm = document.getElementById("d_dzmain"); if(dzm) dzm.textContent = pu.title;
      var dzs = document.getElementById("d_dzsub"); if(dzs) dzs.textContent = "来自书架 · 点这里换一个文件";
      if(typeof paintResumeBanner === "function") paintResumeBanner();
      if(__autoId){ resumeDistill(__autoId); return; }
      if(maybeRestorePrep()) render();
    }
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  _syncProgTimer();
}

/* 进度详情页: 从主页进度条点进来 (pkgId 指明看哪个包的 run)。
 * 重渲染后把该 run 的阶段与最新进度快照接回去, 后续 prog 按 run 现刷。 */
function openProgress(pkgId){
  if(pkgId) S.viewPkgId = pkgId;
  if(!viewedRun()){
    var ids = Object.keys(RUNS);
    if(ids.length) S.viewPkgId = ids[0];
  }
  S.step = 4;
  render();
  restoreStages();
  var r = viewedRun();
  if(r){ _renderRunProg(r); paintProg(r); }
}

/* 进度双写: 详情页在看这个 run 时刷 #d_msg/#d_bar; 主页上这个 run 的
 * 进度条 (#d_strip_msg_<pkgId>/#d_strip_bar_<pkgId>) 在就刷。两边都不落下。 */
function paintProg(run){
  if(!run || !run.lastProg) return;
  var t = run.lastProg.text, p = run.lastProg.pct || 0;
  if(S.viewPkgId === run.pkgId && S.step === 4){
    var m = document.getElementById("d_msg"); if(m) m.textContent = t;
    var b = document.getElementById("d_bar"); if(b && b.firstElementChild) b.firstElementChild.style.width = p + "%";
  }
  var sm = document.getElementById("d_strip_msg_" + run.pkgId); if(sm) sm.textContent = t;
  var sb = document.getElementById("d_strip_bar_" + run.pkgId); if(sb && sb.firstElementChild) sb.firstElementChild.style.width = p + "%";
}

/* 进度行定时重绘 (2026-12-20 真机): prog() 过去只在事件时拍一次 stats 快照,
 * 在飞调用期间「调用 0 次 · 耗时 0s」整块冻结。运行期间每秒重算分阶段/总计
 * 统计与墙钟耗时并重刷当前可见进度行; run 结束/暂停/中止/切页时清定时器。 */
var _progTimer = null;
var _progTimerMs = 1000;

function _elapsedSec(run){
  var now = Date.now();
  var start = (run && run.startedAt) ? run.startedAt : now;
  return Math.max(0, Math.floor((now - start) / 1000));
}
function _liveStatText(run, maxStages){
  var stat = "";
  if(typeof window !== "undefined" && window.DISTILL_LLM && DISTILL_LLM.fmtStageStats){
    try{ stat = DISTILL_LLM.fmtStageStats(maxStages != null ? maxStages : 4); }catch(e){ stat = ""; }
  }
  if(!stat && typeof window !== "undefined" && window.DISTILL_LLM && DISTILL_LLM.fmtStats){
    try{ stat = DISTILL_LLM.fmtStats(); }catch(e){ stat = ""; }
  }
  if(!stat) return "";
  var base = 0;
  var m = /耗时\s*(\d+)\s*s/.exec(stat);
  if(m) base = parseInt(m[1], 10) || 0;
  var sec = Math.max(base, _elapsedSec(run));
  if(m) return stat.replace(/耗时\s*\d+\s*s/, "耗时 " + sec + "s");
  return stat + " · 耗时 " + sec + "s";
}
function _renderRunProg(run, maxStages){
  if(!run) return;
  var msg = (run.lastMsg != null) ? run.lastMsg : (run.lastProg ? run.lastProg.text : "");
  var stat = _liveStatText(run, maxStages != null ? maxStages : run.statMax);
  var tl = "";
  try{ if(typeof run.tokLine === "function") tl = run.tokLine() || ""; }catch(e){ tl = ""; }
  var pct = (run.lastPct != null) ? run.lastPct : (run.lastProg ? run.lastProg.pct : 0);
  run.lastProg = {text: msg + (stat ? "  [" + stat + "]" : "") + (tl ? "  · " + tl : ""), pct: pct};
}
function _hasActiveRun(){
  var ids = Object.keys(RUNS);
  for(var i = 0; i < ids.length; i++){
    var r = RUNS[ids[i]];
    if(r && !r.paused && !r.aborted) return true;
  }
  return false;
}
function _stopProgTimer(){
  if(_progTimer != null){
    try{ clearInterval(_progTimer); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
    _progTimer = null;
  }
}
function _syncProgTimer(){
  if(typeof NAV !== "undefined" && NAV !== "distill"){ _stopProgTimer(); return; }
  if(_hasActiveRun()){
    if(_progTimer == null && typeof setInterval === "function"){
      _progTimer = setInterval(_progTick, _progTimerMs);
    }
  }else{
    _stopProgTimer();
  }
}
function _progTick(){
  if(typeof NAV !== "undefined" && NAV !== "distill"){ _stopProgTimer(); return; }
  if(!_hasActiveRun()){ _stopProgTimer(); return; }
  Object.keys(RUNS).forEach(function(id){
    var run = RUNS[id];
    if(!run || run.paused || run.aborted) return;
    var detailVisible = (S.step === 4 && S.viewPkgId === run.pkgId);
    var stripEl = null;
    try{ if(typeof document !== "undefined" && document && document.getElementById) stripEl = document.getElementById("d_strip_msg_" + run.pkgId); }catch(e){}
    if(!detailVisible && !stripEl) return;
    _renderRunProg(run);
    paintProg(run);
  });
}

/* 主页下方的蒸馏进度条: 每个在跑的包一条, 显示书名+最新进度, 整条可点进详情。 */
function runStripHtml(run){
  var p = run.lastProg || {text: "准备...", pct: 0};
  var doneN = (run.doneChars || []).length, total = (run.chars || []).length;
  return `<div class="card" data-dact="openProgress" data-did="${esc(run.pkgId)}" style="border-color:var(--gold);cursor:pointer;margin-bottom:8px">
    <div style="font-size:calc(12px * var(--fs));color:var(--ink-dim);margin-bottom:4px">《${esc(run.fileName || run.novel || "")}》${total ? ` · 已保存 ${doneN}/${total} 个角色` : ""}</div>
    <div id="d_strip_msg_${esc(run.pkgId)}" style="font-size:calc(13px * var(--fs))">${esc(p.text)}</div>
    <div id="d_strip_bar_${esc(run.pkgId)}" style="height:8px;background:var(--line);border-radius:4px;margin-top:10px"><i style="display:block;height:100%;width:${p.pct || 0}%;background:var(--gold);border-radius:4px"></i></div>
    <div style="font-size:calc(11px * var(--fs));color:var(--ink-faint);margin-top:8px">蒸馏在后台继续，点这里看进度详情 ›</div>
  </div>`;
}
function runStripsHtml(){
  var ids = Object.keys(RUNS);
  if(!ids.length) return "";
  return `<h2 class="sec">蒸馏进行中 (${ids.length})</h2>` + ids.map(function(id){ return runStripHtml(RUNS[id]); }).join("");
}

function stepDots(){
  /* 顺序：上传 → 配置LLM → 发现角色 → 计划书 → 蒸馏 → 剧本包
     LLM 必须在发现之前配好，否则发现时的 LLM 确认直接报错 */
  var labels = ["上传", "配置", "发现角色", "计划书", "蒸馏", "剧本包"];
  return `<div class="dsteps">` +
    labels.map(function(l, i){
      var st = i === S.step ? "cur" : i < S.step ? "done" : "";
      /* 圆圈/字号比 style.css 的 .ds-dot/.ds-label 略放大（内联覆盖，不动样式表）；
       * 当前步再加一圈光晕 + 标签加粗，更醒目 */
      var dotStyle = "width:34px;height:34px;font-size:calc(14px * var(--fs))" +
        (i === S.step ? ";box-shadow:0 0 0 3px var(--gold-a30)" : "");
      var labStyle = "font-size:calc(12px * var(--fs))" + (i === S.step ? ";font-weight:700" : "");
      return `<div class="dstep ${st}"><div class="ds-dot" style="${dotStyle}">${i < S.step ? "✓" : (i+1)}</div><div class="ds-label" style="${labStyle}">${l}</div></div>` +
        (i < labels.length - 1 ? `<div class="ds-line ${i < S.step ? "done" : ""}" style="margin-top:17px"></div>` : "");
    }).join("") + `</div>`;
}

/* 每一步下方的说明卡：这一步在做什么 / 接下来会发生什么（人话，不改变流程） */
var STEP_HINTS = [
  "选好小说文件（.txt）就可以开始。接下来：配好生成模型 → App 通读全文找出出场角色 → 你勾选要蒸的人 → 按计划逐个蒸馏 → 打包成能直接开聊的剧本包。",
  "把生成用的模型接口填好。后面发现角色、蒸馏都会调用它，没配好会在下一步直接报错。",
  "App 正在通读全文、找出出场角色并按出场多少排好。你只需勾选想蒸的人，再逐人定档位：主要角色默认精蒸（全套细蒸），其余默认粗蒸（快速简蒸），粗蒸的人之后可以单独补精蒸。",
  "先看一遍要蒸谁、每人大约调用多少次，确认无误再开始。途中可以离开，进度会留着。",
  "正在逐个角色蒸馏，这一步最花时间。可以切去别的页面或锁屏，回来进度还在。",
  "蒸好的剧本包都在这里：点开就能看角色、直接开聊，也可以导出备份。"
];
function stepHint(){
  var h = STEP_HINTS[S.step];
  if(!h) return "";
  var title = S.step === 0 ? "接下来会发生什么" : "这一步在做什么";
  return `<div class="card" style="margin-top:12px;padding:10px 12px">`
    + `<div style="font-size:calc(12px * var(--fs));color:var(--ink-faint);margin-bottom:4px">${title}</div>`
    + `<div style="font-size:calc(13px * var(--fs));color:var(--ink-dim);line-height:1.7">${h}</div></div>`;
}

function render(){
  /* 蒸完/续蒸的回调可能远晚于用户点底栏切页；不在蒸馏路由时绝不许重画 #view。
   * 进度本身仍写库，回到蒸馏页由 show() 重新渲染。 */
  if(typeof NAV !== "undefined" && NAV !== "distill"){ _stopProgTimer(); return; }
  var v = document.getElementById("view");
  var banner = "";
  try{
    if(typeof DISTILL_BACKUP !== "undefined" && S.step === 0 && DISTILL_BACKUP.shouldShow()){
      banner = DISTILL_BACKUP.renderBanner();
    }
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  var html = `<h2 class="sec">手机蒸馏</h2>` + stepDots() + banner
    + `<input type="file" id="d_import_pkg_home" accept=".json" style="display:none">`;
  if(S.restoredPrep && (S.step === 2 || S.step === 3)){
    html += `<div class="card" style="border-color:var(--gold);margin-bottom:8px"><div style="font-size:calc(13px * var(--fs))">↩️ 已恢复上次未完成的准备：《${esc(S.fileName)}》的发现结果、勾选和计划都在，不用重新发现。</div></div>`;
    S.restoredPrep = false;   /* 只提示一次 */
  }
  if(S.step === 0) html += renderUpload();
  else if(S.step === 1) html += renderConfig();
  else if(S.step === 2) html += renderDiscover();
  else if(S.step === 3) html += renderPlan();
  else if(S.step === 4) html += renderDistill();
  else if(S.step === 5) html += renderPackages();
  html += stepHint();
  v.innerHTML = html;
  wire();
}

// 旧任务历史 (从任务 tab 迁移)
function renderTaskHistory(){
  var ts = [];
  try{ ts = JSON.parse(localStorage.getItem("nd_tasks") || "[]"); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  if(!ts.length) return "";
  return `<h2 class="sec">历史任务 (${ts.length})</h2>` +
    ts.map(function(t){
      return `<div class="card" style="padding:10px;margin-bottom:8px">
        <div style="font-weight:600;font-size:calc(13px * var(--fs))">${esc(t.novel || t.id)}</div>
        <div style="font-size:calc(11px * var(--fs));color:var(--ink-faint)">${esc(t.created_at || "")} · ${esc(t.status || "排队中")}</div>
      </div>`;
    }).join("");
}

function renderUpload(){
  var pkgs = DISTILL_PACKAGE.listPackages();
  /* 书已在手 (刚选过/书架带入/恢复了落盘准备后回到第 0 步) 时, 上传区直接呈
   * 已选态且「下一步」点亮; 没书时按钮禁用 (CSS 已给 disabled 灰化, 不再假可点) */
  var hasFile = !!(S.text && S.fileName);
  var fileInfo = hasFile ? (S.fileName + ".txt · " + S.text.length + " 字 · " + (S.chunks ? S.chunks.length : 0) + " 块") : "";
  return `<div id="d_resume_slot">${resumeBannerHtml()}${redoBannerHtml()}</div><div class="card">
    <div style="font-size:calc(13px * var(--fs));color:var(--ink-dim);margin-bottom:12px">
      上传小说，自动发现角色，蒸馏成剧本包。生成走你在设置里配的模型接口。
    </div>
    <div class="btnrow" style="margin-bottom:10px">
      <button class="btn" data-dact="pickImport">📥 导入剧本包 JSON</button>
    </div>
    <div class="field">
      <label>小说文件 (.txt)</label>
      <!-- P0-22：原生 <input type=file> 在 WebView 里是浏览器默认外观 + 英文文案
           （"Choose File / No file chosen"），与全站墨金调完全脱节。改成自绘上传区：
           真 input 藏起来，label 当可点目标，未选文件时给中文空状态。 -->
      <input type="file" id="d_file" accept=".txt" class="d_fileinput">
      <label class="dropzone${hasFile ? " has-file" : ""}" for="d_file" id="d_dropzone">
        <span class="dz-ico" id="d_dzico">${typeof icon === "function" ? icon(hasFile ? "check" : "upload", 20) : ""}</span>
        <span class="dz-main" id="d_dzmain">${hasFile ? esc(S.fileName) : "选择小说文件"}</span>
        <span class="dz-sub" id="d_dzsub">${hasFile ? "点这里换一个文件" : "点这里从手机里挑一个 .txt"}</span>
      </label>
      <div id="d_fileinfo" class="dz-info">${esc(fileInfo)}</div>
    </div>
    <div class="btnrow">
      <button class="btn primary" id="d_next0"${hasFile ? "" : " disabled"}>下一步 →</button>
    </div>
  </div>
  ${renderTaskHistory()}
  ${pkgs.length ? `<h2 class="sec">已有剧本包 (${pkgs.length})</h2>` + pkgListHtml(pkgs, true) : ""}
  ${runStripsHtml()}`;
}

function selCount(){
  return Object.keys(S.selected).filter(function(k){ return S.selected[k]; }).length;
}

/* 选角页提示 (2026-12-12 审计 #20): 默认只勾 12 人、候选池上限 100,
 * 但页面上不提示"还有多少人没选/候选是否被截断", 用户以为全书角色就这些。
 * 只做文案+计数, 不改默认人数与上限逻辑。 */
var DISCOVER_CANDIDATE_CAP = 100;
function unselHintText(total, picked){
  total = Math.max(0, parseInt(total, 10) || 0);
  picked = Math.max(0, parseInt(picked, 10) || 0);
  var unsel = Math.max(0, total - picked);
  var parts = [];
  if(unsel > 0) parts.push("还有 " + unsel + " 个角色未选中，不会蒸馏");
  if(total >= DISCOVER_CANDIDATE_CAP)
    parts.push("候选已达 " + DISCOVER_CANDIDATE_CAP + " 个上限，可能还有更少出场的角色未列出");
  return parts.join("；");
}

/* ── 分级蒸馏档位（2026-12-22 配额对齐）────────────────────────
 * 精蒸 full = 全套逐人链（95 字段）；速写/粗蒸 batch = 批量（18 字段）；
 * 骨架 skeleton = 仅骨架+群像收纳（不进入自动精蒸/速写，事后可单独精细蒸馏）。
 * 默认按排序位次给：前 1-3 名 full / 第 4-15 名 batch / 第 16+ 名 skeleton；
 * 逐人可改，用户手动改选为 full 时打标 manualFine 且不受自动上限 3 拦截。 */
var MODE_FULL_MIN_IMPORTANCE = 7;
function defaultCharMode(c){
  return (c && (c.importance || 0) >= MODE_FULL_MIN_IMPORTANCE) ? "full" : "batch";
}
/* 金字塔配额与 novel-distill quota1 默认口径保持一致：自动主角 1-3 人，
 * 配角速写封顶 12 人，第 16+ 位默认骨架；手动精蒸 (manualFine) 绕过自动上限。 */
var PYRAMID_MAX_LEADS = 3;
var PYRAMID_SUPPORTING_CAP = 12;
function pyramidRank(discovered){
  return (discovered || []).map(function(c, i){
    return {c: c, i: i, importance: Number(c && c.importance) || 0, count: Number(c && c.count) || 0};
  }).sort(function(a, b){
    return b.importance - a.importance || b.count - a.count || a.i - b.i;
  });
}
/* 纯函数（同 selectionTop 口径，供 UI 与测试共用）：按排序位次生成全员默认档位表 */
function defaultCharModes(discovered){
  var out = dict(null);
  pyramidRank(discovered).forEach(function(r, i){
    if(!r.c || !r.c.name) return;
    if(i < PYRAMID_MAX_LEADS) out[r.c.name] = "full";
    else if(i < PYRAMID_MAX_LEADS + PYRAMID_SUPPORTING_CAP) out[r.c.name] = "batch";
    else out[r.c.name] = "skeleton";
  });
  return out;
}
/* 纯函数：按用户选择、档位与 manualFine 把候选分成 lead/supporting/skeleton/超额候选。
 * 自动 full 受 PYRAMID_MAX_LEADS(3) 上限约束；用户手动标记 manualFine 的 full 绕过上限。
 * skeleton 档位角色不进入本轮自动蒸馏，保留在候选/群像层。 */
function pyramidQuota(discovered, selected, modes, manualFine){
  var mf = dict(manualFine);
  var rows = pyramidRank(discovered).filter(function(r){
    return selected && selected[r.c.name] === true;
  });
  var full = rows.filter(function(r){
    var m = modes ? modes[r.c.name] : "full";
    return m !== "batch" && m !== "skeleton";
  });
  var autoLeadRows = full.slice(0, PYRAMID_MAX_LEADS);
  var manualRows = rows.filter(function(r){
    var n = r.c.name;
    var m = modes ? modes[n] : "full";
    return mf[n] === true && m !== "batch" && m !== "skeleton";
  });
  var leadSet = dict(null);
  autoLeadRows.forEach(function(r){ leadSet[r.c.name] = true; });
  manualRows.forEach(function(r){ leadSet[r.c.name] = true; });
  var leadRows = rows.filter(function(r){ return !!leadSet[r.c.name]; });
  var explicitSkeletonRows = rows.filter(function(r){
    return !leadSet[r.c.name] && modes && modes[r.c.name] === "skeleton";
  });
  var supportRows = rows.filter(function(r){
    return !leadSet[r.c.name] && (!modes || modes[r.c.name] !== "skeleton");
  });
  var sketchRows = supportRows.slice(0, PYRAMID_SUPPORTING_CAP);
  var overflowRows = supportRows.slice(PYRAMID_SUPPORTING_CAP);
  var omittedRows = overflowRows.concat(explicitSkeletonRows);
  var normalized = dict(null);
  leadRows.forEach(function(r){ normalized[r.c.name] = "full"; });
  sketchRows.forEach(function(r){ normalized[r.c.name] = "batch"; });
  omittedRows.forEach(function(r){
    normalized[r.c.name] = (modes && modes[r.c.name] === "skeleton") ? "skeleton" : "batch";
  });
  return {
    lead: leadRows.map(function(r){ return r.c.name; }),
    autoLead: autoLeadRows.map(function(r){ return r.c.name; }),
    manualFine: manualRows.map(function(r){ return r.c.name; }),
    supporting: sketchRows.map(function(r){ return r.c.name; }),
    skeleton: explicitSkeletonRows.map(function(r){ return r.c.name; }),
    omitted: omittedRows.map(function(r){ return r.c.name; }),
    run: leadRows.concat(sketchRows).map(function(r){ return r.c.name; }),
    modes: normalized,
    maxLeads: PYRAMID_MAX_LEADS,
    supportingCap: PYRAMID_SUPPORTING_CAP
  };
}
/* 全精/全粗一键按钮仍遵循自动配额，不绕过上限。 */
function pyramidModesFor(discovered, selected, mode){
  var out = dict(null);
  var ranked = pyramidRank(discovered);
  ranked.forEach(function(r){ out[r.c.name] = "skeleton"; });
  var picked = ranked.filter(function(r){ return selected && selected[r.c.name] === true; });
  if(mode === "full"){
    picked.slice(0, PYRAMID_MAX_LEADS).forEach(function(r){ out[r.c.name] = "full"; });
    picked.slice(PYRAMID_MAX_LEADS, PYRAMID_MAX_LEADS + PYRAMID_SUPPORTING_CAP).forEach(function(r){ out[r.c.name] = "batch"; });
  }else if(mode === "batch"){
    picked.slice(0, PYRAMID_SUPPORTING_CAP).forEach(function(r){ out[r.c.name] = "batch"; });
  }
  return out;
}
function pyramidHintText(discovered, selected, modes, manualFine){
  var q = pyramidQuota(discovered, selected, modes, manualFine);
  var picked = q.run.length + q.omitted.length;
  if(!picked) return "金字塔配额：默认前 3 人精蒸 + 最多 12 人配角速写，第 16+ 位骨架收纳（手动改精蒸不受上限 3 拦截）";
  var mfTxt = (q.manualFine && q.manualFine.length) ? "（含手动精蒸 " + q.manualFine.length + "）" : "";
  return "本轮将蒸馏：主角精蒸 " + q.lead.length + "/" + q.maxLeads + mfTxt + " · 配角速写 " + q.supporting.length + "/" + q.supportingCap +
    (q.omitted.length ? " · 超出配额 " + q.omitted.length + " 人（保留候选/骨架，不蒸馏）" : "");
}
/* 补齐 S.charModes：已有合法值保留，缺失/非法按排序位次默认口径填 */
function ensureCharModes(){
  var defs = defaultCharModes(S.discovered);
  (S.discovered || []).forEach(function(c){
    var m = S.charModes[c.name];
    if(m !== "full" && m !== "batch" && m !== "skeleton"){
      S.charModes[c.name] = defs[c.name] || "skeleton";
    }
  });
}
/* 已蒸角色的实际档位：读包 meta 的 distillModes；老包无此字段/无此人
 * 一律按 full（精蒸不标，老包打开零变化）。 */
function getPkgCharMode(pkg, name){
  var m = pkg && pkg.distillModes && pkg.distillModes[name];
  if(m === "batch" || m === "skeleton") return m;
  return "full";
}
/* 粗蒸小标（精蒸不标，不吵）；无卡的角色不标（还没蒸，标档位没意义） */
function modeBadgeHtml(pkg, name, hasCard){
  if(!hasCard || getPkgCharMode(pkg, name) !== "batch") return "";
  return ` <span class="dm-badge">粗蒸</span>`;
}
/* 把一轮的模式标记合并写进包 meta（本轮覆盖、未跑的人保留旧标记） */
function writeRunModes(pkgId, modes){
  if(!pkgId || !modes) return;
  var pkg = DISTILL_PACKAGE.getPackage(pkgId);
  if(!pkg) return;
  var cur = dict(pkg.distillModes);   /* F-P2: 角色名作键，null 原型字典 */
  var changed = false;
  Object.keys(modes).forEach(function(n){
    if(modes[n] === "full" || modes[n] === "batch" || modes[n] === "skeleton"){
      if(cur[n] !== modes[n]){ cur[n] = modes[n]; changed = true; }
    }
  });
  if(changed){ pkg.distillModes = cur; DISTILL_PACKAGE.updatePackage(pkg); }
}
function setPkgCharMode(pkgId, name, mode){
  var m = dict(null); m[name] = mode;
  writeRunModes(pkgId, m);
}
/* 手动精蒸标记读写：包级 pkg.manualFine[name]=true 与角色条目 c.manualFine=true 同步落盘。 */
function isPkgManualFine(pkg, name){
  if(!pkg || !name) return false;
  if(pkg.manualFine && pkg.manualFine[name] === true) return true;
  var cs = pkg.characters || [];
  for(var i = 0; i < cs.length; i++){
    if(cs[i] && cs[i].name === name && cs[i].manualFine === true) return true;
  }
  return false;
}
function setPkgManualFine(pkgId, name, on){
  if(!pkgId || !name) return false;
  var pkg = DISTILL_PACKAGE.getPackage(pkgId);
  if(!pkg) return false;
  var cur = dict(pkg.manualFine);
  var flag = on !== false;
  if(flag) cur[name] = true; else delete cur[name];
  pkg.manualFine = cur;
  var cs = pkg.characters || [];
  for(var i = 0; i < cs.length; i++){
    if(cs[i] && cs[i].name === name){
      if(flag) cs[i].manualFine = true; else delete cs[i].manualFine;
    }
  }
  DISTILL_PACKAGE.updatePackage(pkg);
  return true;
}
function writeManualFine(pkgId, names){
  if(!pkgId || !names || !names.length) return;
  var pkg = DISTILL_PACKAGE.getPackage(pkgId);
  if(!pkg) return;
  var cur = dict(pkg.manualFine);
  var set = dict(null);
  names.forEach(function(n){ if(n){ cur[n] = true; set[n] = true; } });
  pkg.manualFine = cur;
  (pkg.characters || []).forEach(function(c){
    if(c && c.name && set[c.name]) c.manualFine = true;
  });
  DISTILL_PACKAGE.updatePackage(pkg);
}

/* ── 收纳层级 lead/supporting (S5, 2026-12-12) ────────────────────
 * 重点角色独立成卡、可收录；配角进包内 cast 分区、只做群像 NPC。
 * 老包 / 无 tier 一律按 lead（打开零变化，不自动降级）。 */
function pkgCharTier(pkg, name){
  var cs = (pkg && pkg.characters) || [];
  for(var i = 0; i < cs.length; i++){
    if(cs[i] && cs[i].name === name)
      return cs[i].tier === "supporting" ? "supporting" : "lead";
  }
  return "lead";
}

/* 规则摘要（零 LLM）：从 _char_ 卡抽一张 cast 条目。字段过薄标 thin。 */
function summarizeCardToCast(card, meta){
  var d = (card && card._distill && Object.keys(card._distill).length) ? card._distill : (card || {});
  function cut(v, n){ return String(v == null ? "" : v).replace(/\s+/g, " ").trim().slice(0, n); }
  var brief = cut(d.core_identity || d.brief_intro || card && card.description, 80);
  var voice = cut(d.speech_style, 60);
  var traits = cut(d.core_traits || d.temperament_type, 60);
  var redline = cut(d.ooc_redline || d.moral_bottom_line, 40);
  var lines = [];
  [d.typical_lines, d.signature_phrases].forEach(function(v){
    if(!v) return;
    String(v).split(/[；;。\n]/).forEach(function(s){
      s = s.trim();
      if(s && lines.length < 3) lines.push(s.slice(0, 60));
    });
  });
  var bonds = [];
  if(d.key_bonds){
    String(d.key_bonds).split(/[；;\n]/).forEach(function(s){
      s = s.trim();
      if(!s || bonds.length >= 6) return;
      var m = s.match(/^(.+?)[:：是](.+)$/);
      if(m) bonds.push({to: m[1].trim().slice(0, 20), rel: m[2].trim().slice(0, 40)});
    });
  }
  return {
    name: (meta && meta.name) || (card && card.name) || "",
    aliases: (meta && Array.isArray(meta.aliases)) ? meta.aliases.slice(0, 8) : [],
    tier: "supporting", brief: brief, voice: voice, traits: traits,
    bonds: bonds, lines: lines, redline: redline,
    appears: {chunks: (meta && meta.count) || 0, mentions: 0},
    source: "card", evidence: (brief && voice) ? "ok" : "thin"
  };
}
function upsertCastMember(pkgId, member){
  var cast = DISTILL_PACKAGE.getCast(pkgId);
  var ms = cast.members || [];
  var hit = false;
  for(var i = 0; i < ms.length; i++){
    if(ms[i] && ms[i].name === member.name){ ms[i] = member; hit = true; break; }
  }
  if(!hit) ms.push(member);
  cast.members = ms; cast.v = cast.v || 1;
  DISTILL_PACKAGE.saveData(pkgId, "cast", cast);
  return cast;
}
function removeCastMember(pkgId, name){
  var cast = DISTILL_PACKAGE.getCast(pkgId);
  var before = (cast.members || []).length;
  cast.members = (cast.members || []).filter(function(m){ return !(m && m.name === name); });
  if(cast.members.length !== before) DISTILL_PACKAGE.saveData(pkgId, "cast", cast);
  return before - cast.members.length;
}
/* 确保角色存在于 pkg.characters（仅在 cast 分区的群像成员手动精蒸/升重点时补齐 meta 条目） */
function ensurePkgCharacter(pkgId, name){
  if(!pkgId || !name) return false;
  var pkg = DISTILL_PACKAGE.getPackage(pkgId);
  if(!pkg) return false;
  if(!Array.isArray(pkg.characters)) pkg.characters = [];
  for(var i = 0; i < pkg.characters.length; i++){
    if(pkg.characters[i] && pkg.characters[i].name === name) return true;
  }
  var cast = DISTILL_PACKAGE.getCast(pkgId);
  var cm = null;
  (cast.members || []).forEach(function(m){ if(m && m.name === name) cm = m; });
  if(!cm) return false;
  pkg.characters.push({
    name: cm.name,
    aliases: Array.isArray(cm.aliases) ? cm.aliases.slice() : [],
    importance: 5,
    count: (cm.appears && cm.appears.chunks) || 0,
    tier: "supporting"
  });
  DISTILL_PACKAGE.updatePackage(pkg);
  return true;
}
function logTierChange(pkgId, name, from, to, note){
  try{
    var hist = DISTILL_PACKAGE.getData(pkgId, "change_log") || [];
    hist.push({time: Date.now(), character: name, action: "tier", from: from, to: to, note: note || ""});
    DISTILL_PACKAGE.saveData(pkgId, "change_log", hist);
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
}
/* 降级（重点 → 配角）：规则摘要写 cast、删 _char_ 卡、meta 改 supporting、
 * 写 change_log。收录条目/人设快照由调用方先处理（人设快照与包解耦，保留）。 */
function demoteChar(pkgId, name, opts){
  opts = opts || {};
  var pkg = DISTILL_PACKAGE.getPackage(pkgId);
  if(!pkg) return {ok: false, err: "no_pkg"};
  if(pkgCharTier(pkg, name) === "supporting") return {ok: false, err: "already"};
  var card = DISTILL_PACKAGE.getCharacterCard(pkgId, name);
  if(!card) return {ok: false, err: "no_card"};
  var meta = null;
  (pkg.characters || []).forEach(function(c){ if(c && c.name === name) meta = c; });
  if(!meta) return {ok: false, err: "no_meta"};
  var member = summarizeCardToCast(card, meta);
  upsertCastMember(pkgId, member);
  if(typeof DISTILL_PACKAGE.deleteCharacterCard === "function") DISTILL_PACKAGE.deleteCharacterCard(pkgId, name);
  DISTILL_PACKAGE.setCharTier(pkgId, name, "supporting");
  logTierChange(pkgId, name, "lead", "supporting", opts.note || "");
  return {ok: true, member: member};
}
/* 整理角色（S7）建议口径（2.1 的保守版）：粗蒸档且戏份 < 7，
 * 且不在经典收录架、不是当前小助手、确有角色卡。只建议，不自动执行。 */
function suggestDemotions(pkg){
  if(!pkg) return [];
  var persona = (typeof ND_CLASSICS !== "undefined") ? ND_CLASSICS.persona() : null;
  var out = [];
  (pkg.characters || []).forEach(function(c){
    if(!c || !c.name) return;
    if(pkgCharTier(pkg, c.name) === "supporting") return;
    if(getPkgCharMode(pkg, c.name) !== "batch") return;
    if((c.importance || 0) >= MODE_FULL_MIN_IMPORTANCE) return;
    if(typeof ND_CLASSICS !== "undefined" && ND_CLASSICS.isClassic(pkg.id, c.name)) return;
    if(persona && persona.pkgId === pkg.id && persona.name === c.name) return;
    if(!DISTILL_PACKAGE.getCharacterCard(pkg.id, c.name)) return;
    out.push({name: c.name, importance: c.importance || 0,
      reason: "粗蒸档 · 戏份 " + (c.importance || 0) + " 分（低于 " + MODE_FULL_MIN_IMPORTANCE + "）"});
  });
  return out;
}

/* 按戏份取前 n 个（S.discovered 已按 importance/count 排序）。
 * 抽成纯函数是为了能脱离 DOM 测：返回新的选中表，不碰 S。 */
function selectionTop(discovered, n){
  var out = dict(null);
  n = Math.max(0, Math.min(parseInt(n, 10) || 0, (discovered || []).length));
  (discovered || []).forEach(function(c, i){ out[c.name] = i < n; });
  return out;
}

/* 按名字/别名指定：命中即选，其余取消。
 * terms 支持简称（"黛玉" 命中 "林黛玉"）和别名（"宝玉" 命中 贾宝玉 的别名 宝玉）。 */
function selectionMatch(discovered, terms){
  var out = dict(null);
  terms = (terms || []).filter(Boolean);
  (discovered || []).forEach(function(c){
    out[c.name] = terms.some(function(t){
      return c.name.indexOf(t) >= 0 ||
        (c.aliases || []).some(function(a){ return String(a).indexOf(t) >= 0; });
    });
  });
  return out;
}

/* ── 记住上次的选择 ───────────────────────────────────────────
 * 两层：①上次选了几个（跨书通用）②这本书上次具体选了谁（同名书重跑时精确还原）。
 * 存的都是名字，不存索引——角色列表顺序会随发现结果变。 */
var PICK_N_KEY = "nd_distill_pick_n";

function savedPickCount(){
  try{
    var n = parseInt(localStorage.getItem(PICK_N_KEY), 10);
    return n > 0 ? n : 0;
  }catch(e){ return 0; }
}

function pickKeyFor(fileName){
  var s = String(fileName || "");
  var h = 5381;
  for(var i = 0; i < s.length; i++){ h = ((h << 5) + h + s.charCodeAt(i)) | 0; }
  return "nd_distill_pick_" + (h >>> 0).toString(36);
}

/* 默认选几个：优上次的数量，夹在 [0, 总数] 之间；没有记录就 12 个 */
function defaultPickCount(total, saved, fallback){
  var n = parseInt(saved, 10);
  if(!(n > 0)) n = parseInt(fallback, 10);
  if(!(n > 0)) n = 12;
  return Math.max(0, Math.min(n, total || 0));
}

/* 还原这本书上次的选择；一条都对不上（角色表大变）就退回"取前 N 个" */
function selectionRestore(discovered, savedSel, fallbackN){
  if(!savedSel || typeof savedSel !== "object") return selectionTop(discovered, fallbackN);
  var out = dict(null), any = false;
  (discovered || []).forEach(function(c){
    var v = savedSel[c.name] === true;
    out[c.name] = v;
    if(v) any = true;
  });
  return any ? out : selectionTop(discovered, fallbackN);
}

function rememberPick(){
  try{
    var n = selCount();
    if(n > 0) localStorage.setItem(PICK_N_KEY, String(n));
    localStorage.setItem(pickKeyFor(S.fileName), JSON.stringify(S.selected));
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  savePrep();
}

/* 向导中间状态落盘 (2026-12-03): 发现结果/勾选/计划书此前纯内存, 在第 2/3 步
 * 杀 App 或 WebView 重载就全丢, 只能重跑发现 (真金白银的 LLM 费用)。
 * 按书指纹存 localStorage —— 指纹复用 pickKeyFor 的书名哈希, 与「这本书上次
 * 选了谁」同一口径, 不另造。开跑后由会话+断点体系接管, 开跑即清, 两套不打架。 */
function prepKeyFor(fileName){
  return pickKeyFor(fileName).replace("nd_distill_pick_", "nd_distill_prep_");
}
function savePrep(){
  try{
    if(!S.fileName || !S.discovered || !S.discovered.length) return;
    localStorage.setItem(prepKeyFor(S.fileName), JSON.stringify({
      fileName: S.fileName,
      textLen: S.text ? S.text.length : 0,
      step: S.plan ? 3 : 2,
      depth: S.depth || "full",
      discovered: S.discovered,
      selected: S.selected || {},
      charModes: S.charModes || {},
      manualFine: S.manualFine || {},
      plan: S.plan || null,
      pkgId: S.pkg ? S.pkg.id : null,
      ts: Date.now()
    }));
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
}
function readPrep(fileName){
  try{
    var p = JSON.parse(localStorage.getItem(prepKeyFor(fileName)) || "null");
    if(!p || p.fileName !== fileName || !p.discovered || !p.discovered.length) return null;
    return p;
  }catch(e){ return null; }
}
function clearPrep(fileName){
  try{ localStorage.removeItem(prepKeyFor(fileName || S.fileName)); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
}
/* 恢复落盘的准备状态: 仅当书已重新载入 (S.text 在手且长度对得上) 且向导
 * 本会话还没发现结果时才接管, 免得盖掉刚跑出来的新发现。返回 true = 已恢复。 */
function maybeRestorePrep(){
  if(!S.text || !S.fileName) return false;
  if(S.discovered && S.discovered.length) return false;
  var p = readPrep(S.fileName);
  if(!p) return false;
  if(p.textLen && p.textLen !== S.text.length) return false;   // 同名不同书, 不恢复
  if(p.pkgId && RUNS[p.pkgId]) return false;                    // 正在跑: run 体系接管
  if(p.pkgId && !DISTILL_PACKAGE.getPackage(p.pkgId) &&
     !DISTILL_PACKAGE.listPackages().some(function(x){ return x.id === p.pkgId; })){
    /* 准备所属的包已经不存在 = 那个包被删过, 这份落盘准备是旧版删除没清掉的
     * 残余。原地清掉 (连选角记忆), 不许再按它还魂 —— 旧逻辑在这里会直接
     * createPackage 新建一个包, 删过的书因此原样复活 (2026-12-06 真机实报)。 */
    clearPrep(p.fileName);
    try{ localStorage.removeItem(pickKeyFor(p.fileName)); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
    return false;
  }
  S.discovered = p.discovered;
  S.selected = dict(p.selected);
  S.charModes = dict(p.charModes);
  S.manualFine = dict(p.manualFine);
  ensureCharModes();   /* 老落盘无档位字段时按默认口径补齐，不丢已有选择 */
  S.plan = p.plan || null;
  S.depth = p.depth || S.depth || "full";
  var pkg = p.pkgId ? DISTILL_PACKAGE.getPackage(p.pkgId) : null;
  if(!pkg){
    pkg = DISTILL_PACKAGE.createPackage(S.fileName);
    pkg.characters = S.discovered;
    DISTILL_PACKAGE.updatePackage(pkg);
  }
  S.pkg = pkg;
  S.step = S.plan ? 3 : 2;
  S.restoredPrep = true;
  return true;
}

/* 把 S.selected 同步到勾选框与"已选 N"计数，不重渲染（保留滚动位置和筛选词） */
function syncSelection(){
  document.querySelectorAll("[data-char]").forEach(function(cb){
    cb.checked = S.selected[cb.getAttribute("data-char")] === true;
  });
  var el = document.getElementById("d_sel_count");
  if(el) el.textContent = selCount();
  var uh = document.getElementById("d_unsel_hint");
  if(uh) uh.textContent = unselHintText(S.discovered.length, selCount());
  syncPyramidQuota();
  rememberPick();
}

function syncPyramidQuota(){
  var el = document.getElementById("d_pyramid_hint");
  if(el) el.textContent = pyramidHintText(S.discovered, S.selected, S.charModes, S.manualFine);
}

function charFilterTerms(){
  var inp = document.getElementById("d_sel_filter");
  var q = inp ? String(inp.value || "").trim() : "";
  return q ? q.split(/[,，、\s]+/).filter(Boolean) : [];
}

function applyCharFilter(){
  var terms = charFilterTerms();
  document.querySelectorAll("[data-row]").forEach(function(row){
    var name = row.getAttribute("data-row");
    var hit = !terms.length || terms.some(function(t){ return name.indexOf(t) >= 0; });
    row.style.display = hit ? "" : "none";
  });
}

/* 选角步每行的精蒸/速写/骨架分段切换。放在 <label> 内，点击必须 preventDefault，
 * 否则 label 的默认激活会连带翻转该行勾选框。用户手动改选 full 时打标 manualFine，
 * 不受自动 3 人上限拦截。 */
function modeSegHtml(c){
  var raw = S.charModes[c.name];
  var m = (raw === "batch" || raw === "skeleton") ? raw : "full";
  return `<div class="dm-seg" role="group" aria-label="蒸馏档位">
    <span data-cmode="full" data-cname="${escA(c.name)}"${m === "full" ? ` class="on"` : ""}>精蒸</span><span data-cmode="batch" data-cname="${escA(c.name)}"${m === "batch" ? ` class="on"` : ""}>速写</span><span data-cmode="skeleton" data-cname="${escA(c.name)}"${m === "skeleton" ? ` class="on"` : ""}>骨架</span>
  </div>`;
}
/* 计划书同步刷新：逐人/助手改档时同步更新 plan.modes / plan.chars / manualFine / quota */
function _refreshPlanFromState(plan, discovered, selected, charModes, manualFine){
  if(!plan || typeof plan !== "object") return;
  var q = pyramidQuota(discovered, selected, charModes, manualFine);
  var oldByName = dict(null);
  (Array.isArray(plan.chars) ? plan.chars : []).forEach(function(ci){
    if(ci && ci.name) oldByName[ci.name] = ci;
  });
  var discByName = dict(null);
  (Array.isArray(discovered) ? discovered : []).forEach(function(d){
    if(d && d.name) discByName[d.name] = d;
  });
  plan.chars = q.run.map(function(n){
    var prev = oldByName[n];
    var d = discByName[n] || prev || {};
    return {
      name: n,
      importance: d.importance || 5,
      count: d.count || 0,
      aliases: d.aliases || [],
      mode: q.modes[n] === "batch" ? "batch" : "full",
      reason: (prev && prev.reason) || ("出现 " + (d.count || 0) + " 次，重要性 ★" + (d.importance || 5))
    };
  });
  plan.modes = q.modes;
  plan.manualFine = q.manualFine;
  plan.quota = {
    lead: q.lead.length,
    supporting: q.supporting.length,
    omitted: q.omitted.length,
    manualFine: q.manualFine.length
  };
}
function _matchesWizardTarget(target, name){
  if(!S.discovered || !S.discovered.length) return false;
  if(!S.discovered.some(function(c){ return c && c.name === name; })) return false;
  if(!target) return true;
  if(target.pkgId && S.pkg && S.pkg.id === target.pkgId) return true;
  if(target.fileName && S.fileName && S.fileName === target.fileName) return true;
  if(!target.pkgId && !target.fileName) return true;
  return false;
}
/* 逐人档位切换：手动改 full 打标 manualFine（不受上限 3 拦截）；改 batch/skeleton 清标 */
function setCharMode(name, mode){
  if(!name || (mode !== "full" && mode !== "batch" && mode !== "skeleton")) return false;
  if(!S.charModes || Object.getPrototypeOf(S.charModes) !== null) S.charModes = dict(S.charModes);
  if(!S.manualFine || Object.getPrototypeOf(S.manualFine) !== null) S.manualFine = dict(S.manualFine);
  S.charModes[name] = mode;
  if(mode === "full") S.manualFine[name] = true;
  else delete S.manualFine[name];
  if(S.plan) _refreshPlanFromState(S.plan, S.discovered, S.selected, S.charModes, S.manualFine);
  syncCharModes();
  return true;
}
/* 供助手命令同步当前内存向导 S（仅在目标书/包与内存 S 一致时更新），并返回配额读回 */
function readGrade(name, target){
  if(!name || !_matchesWizardTarget(target, name)) return {matched: false};
  var sel = dict(S.selected);
  var isSel = sel[name] === true;
  if(!isSel) sel[name] = true;
  var q = pyramidQuota(S.discovered, sel, S.charModes, S.manualFine);
  return {
    matched: true,
    selected: isSel,
    rawMode: (S.charModes && S.charModes[name]) || "full",
    effectiveMode: q.modes[name] || "full",
    manualFine: !!(S.manualFine && S.manualFine[name] === true),
    planMode: (S.plan && S.plan.modes && S.plan.modes[name]) || null
  };
}
function syncDiscovered(prep){
  if(!prep || !S.fileName || S.fileName !== prep.fileName) return {matched: false};
  S.discovered = (prep.discovered || []).map(function(c){ return Object.assign({}, c); });
  S.selected = dict(prep.selected);
  S.charModes = dict(prep.charModes);
  S.manualFine = dict(null);
  planGenSeq++;
  S.plan = null;
  S.pkg = DISTILL_PACKAGE.createPackage(S.fileName);
  S.pkg.characters = S.discovered;
  DISTILL_PACKAGE.updatePackage(S.pkg);
  S.step = 2;
  savePrep();
  render();
  return {matched: true};
}
function syncGrade(name, mode, target){
  if(!name || (mode !== "full" && mode !== "batch" && mode !== "skeleton")) return {matched: false};
  if(!_matchesWizardTarget(target, name)) return {matched: false};
  setCharMode(name, mode);
  if(S.step === 3 && S.plan) render();
  return readGrade(name, target);
}
/* 档位变更后只刷分段高亮不重渲染（保滚动位置，同 syncSelection 口径），并落盘 */
function syncCharModes(){
  document.querySelectorAll("[data-cmode]").forEach(function(el){
    var on = S.charModes[el.getAttribute("data-cname")] === el.getAttribute("data-cmode");
    el.classList.toggle("on", !!on);
  });
  syncPyramidQuota();
  savePrep();
}
function setAllCharModes(mode){
  /* 全精/全粗一键重置遵循金字塔自动配额，同时清空逐人手动精蒸标记。 */
  S.manualFine = dict(null);
  S.charModes = pyramidModesFor(S.discovered, S.selected, mode);
  syncCharModes();
}

function renderDiscover(){
  ensureCharModes();
  if(!S.discovered.length){
    return `<div class="card"><div id="d_disc_msg">正在发现角色...</div>
      <div id="d_disc_bar" style="height:8px;background:var(--line);border-radius:4px;margin-top:8px">
      <i style="display:block;height:100%;width:0;background:var(--gold);border-radius:4px"></i></div></div>`;
  }
  var warnHtml = "";
  if(S.discovered.warnings && S.discovered.warnings.length){
    warnHtml = `<div style="font-size:calc(12px * var(--fs));color:var(--warn);background:rgba(240,173,78,.1);border:1px solid var(--warn);border-radius:6px;padding:8px;margin-bottom:12px">⚠️ ${S.discovered.warnings.map(esc).join("<br>")}</div>`;
  }
  var total = S.discovered.length;
  var picked = selCount();
  var defN = defaultPickCount(total, savedPickCount(), 12);
  var inpStyle = "padding:6px;border:1px solid var(--line);border-radius:6px;background:var(--bg)";
  return `<div class="card">
    ${warnHtml}
    <div style="font-size:calc(13px * var(--fs));margin-bottom:4px">
      发现 <b>${total}</b> 个角色，已选 <b id="d_sel_count">${picked}</b> 个</div>
    <div id="d_unsel_hint" style="font-size:calc(11px * var(--fs));color:var(--ink-faint);margin-bottom:10px">${esc(unselHintText(total, picked))}</div>
    <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin-bottom:10px">
      <span style="font-size:calc(12px * var(--fs));color:var(--ink-faint)">按戏份取前</span>
      <input id="d_sel_n" type="number" min="1" max="${total}" value="${defN}" style="width:70px;${inpStyle}">
      <button class="btn" id="d_sel_top">选择</button>
      <button class="btn" id="d_sel_all">全选</button>
      <button class="btn" id="d_sel_none">清空</button>
    </div>
    <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin-bottom:10px">
      <span style="font-size:calc(12px * var(--fs));color:var(--ink-faint)">蒸馏档位</span>
      <button class="btn" id="d_mode_full">全部精蒸</button>
      <button class="btn" id="d_mode_batch">全部粗蒸</button>
      <span style="font-size:calc(11px * var(--fs));color:var(--ink-faint)">精蒸 = 全套细蒸，粗蒸 = 快速简蒸；粗蒸的人之后可以单独补精蒸</span>
    </div>
    <div id="d_pyramid_hint" style="font-size:calc(11px * var(--fs));color:var(--gold);margin:-4px 0 10px">${esc(pyramidHintText(S.discovered, S.selected, S.charModes, S.manualFine))}</div>
    <div style="display:flex;gap:8px;align-items:center;margin-bottom:10px">
      <input id="d_sel_filter" placeholder="指定角色：输入名字筛选，多个用逗号分隔（如 黛玉,宝玉）" style="flex:1;${inpStyle}">
      <button class="btn" id="d_sel_match">只选匹配</button>
    </div>
    <div style="max-height:380px;overflow-y:auto">
    ${S.discovered.map(function(c, i){
      var checked = S.selected[c.name] === true ? "checked" : "";
      return `<label class="dchar" data-row="${esc(c.name)}">
        <input type="checkbox" data-char="${esc(c.name)}" ${checked}>
        <img class="dchar-avatar" src="bg/avatar_default.jpg" alt="">
        <div style="flex:1;min-width:0">
          <div class="dchar-name">${esc(c.name)}
            <span class="dchar-star">★${c.importance}</span></div>
          <div class="dchar-meta">
            出现 ${c.count} 次${c.aliases.length ? " · 别名: " + c.aliases.map(esc).join("、") : ""}</div>
          ${c.reason ? `<div class="dchar-reason">💡 ${esc(c.reason)}</div>` : ""}
          ${modeSegHtml(c)}
        </div>
      </label>`;
    }).join("")}
    </div>
    <div class="btnrow" style="margin-top:12px">
      <button class="btn" id="d_back1">← 上一步</button>
      <button class="btn primary" id="d_plan">生成计划书 →</button>
    </div>
  </div>`;
}

// A1: 问答式配置 (Cardwright: 按轮提问替代表单)
var QA_QUESTIONS = [
  {id: "depth", q: "这次想蒸多深？", options: [
    {v: "quick", t: "快速", d: "只蒸画像+关系，更省用量", rec: false},
    {v: "full", t: "完整", d: "画像+关系+剧情+世界书，全都要", rec: true}
  ]},
  {id: "confirm", q: "确认开始？", options: [
    {v: "yes", t: "开始蒸馏", d: "", rec: true},
    {v: "back", t: "返回修改", d: "", rec: false}
  ]}
];
var QA_STATE = {step: 0, answers: {}};

function renderConfig(){
  var llmCfg = DISTILL_LLM.cfg();
  // 问答模式
  if(S.qaMode){
    return renderConfigQA();
  }
  /* LLM 配置 (2026-11-28 多厂家改造): 蒸馏用途在「我的 · 设置 → 模型厂家」里
   * 指派厂家+模型, 这里只展示当前生效配置, 不再在此填 Key/选模型。 */
  var llmBlock;
  if(llmCfg.key){
    var keySrc = llmCfg._fromRole ? "设置 · 模型用途分配" : (llmCfg._fromMain ? "设置页已配置" : "蒸馏独立配置");
    llmBlock = `<div class="field">
      <label>生成模型 <span style="font-size:calc(11px * var(--fs));color:var(--gold)">✓ ${keySrc}</span></label>
      <div style="font-size:calc(12px * var(--fs));color:var(--ink-faint)">模型: ${esc(llmCfg.model || "(未指定)")} · Key: 已配置</div>
      <div class="hint">换连接或模型：去「我的 · 设置 → 模型连接 · 模型用途」里改「蒸馏」一项。</div>
    </div>`;
  }else{
    llmBlock = `<div class="field">
      <label>生成模型未配置</label>
      <div class="hint">还没有可用的蒸馏配置：去「我的 · 设置」添加连接，并把一个模型分配给「蒸馏」用途，再回来开始。</div>
    </div>`;
  }
  return `<div class="card">
    <div style="font-size:calc(13px * var(--fs));margin-bottom:12px">先配置生成模型，再发现角色
      <a href="javascript:void(0)" onclick="DISTILL_UI.qaMode(true)" style="font-size:calc(12px * var(--fs));margin-left:8px">💬 换问答式</a></div>
    ${llmBlock}
    <div class="field">
      <label>兜底模型（可空）</label>
      <input id="d_fallback" placeholder="主模型名不存在时自动切换，如 deepseek-v4.1-flash-free" value="${esc(llmCfg.fallbackModel || "")}">
      <div class="hint">模型名与端点不匹配（model_not_found）时，本轮自动切到该模型一次并提示；未填或兜底也不可用时立即报错中止，不再逐块跳过。</div>
    </div>
    <div class="field">
      <label>蒸馏深度</label>
      <select id="d_depth" style="width:100%;padding:8px">
        <option value="quick">快速 (画像+关系)</option>
        <option value="full" selected>完整 (画像+关系+剧情+世界书)</option>
      </select>
    </div>
    <div class="field">
      <label>思考强度</label>
      <select id="d_effort" style="width:100%;padding:8px">
        <option value=""${(localStorage.getItem("nd_distill_effort") || "") === "" ? " selected" : ""}>默认</option>
        <option value="low"${(localStorage.getItem("nd_distill_effort") || "") === "low" ? " selected" : ""}>低 (更快 · 省 token)</option>
        <option value="high"${(localStorage.getItem("nd_distill_effort") || "") === "high" ? " selected" : ""}>高 (更慢 · 更细)</option>
      </select>
      <div class="hint">推理型模型（如 deepseek-v4.1-flash）默认会“想”很久；调低实测快 3~5 倍、省约 80% 输出 token。不支持的网关会忽略该参数。</div>
    </div>
    <div class="btnrow">
      <button class="btn" id="d_back2">← 上一步</button>
      <button class="btn primary" id="d_todiscover">开始发现角色 →</button>
    </div>
  </div>`;
}

function renderConfigQA(){
  var q = QA_QUESTIONS[QA_STATE.step];
  if(!q) return "";
  var html = `<div class="card">
    <div style="font-size:calc(13px * var(--fs));margin-bottom:12px">💬 ${esc(q.q)}
      <a href="javascript:void(0)" onclick="DISTILL_UI.qaMode(false)" style="font-size:calc(12px * var(--fs));margin-left:8px">切回表单</a></div>`;
  q.options.forEach(function(o){
    html += `<button class="btn" style="width:100%;margin-bottom:8px;text-align:left" data-dact="qaAnswer" data-dqid="${q.id}" data-dv="${o.v}">
      <b>${esc(o.t)}</b>${o.rec ? ' <span style="color:var(--gold);font-size:calc(11px * var(--fs))">推荐</span>' : ""}
      ${o.d ? `<div style="font-size:calc(12px * var(--fs));color:var(--ink-faint)">${esc(o.d)}</div>` : ""}
    </button>`;
  });
  html += `</div>`;
  return html;
}

function renderPlan(){
  var p = S.plan;
  if(!p) return `<div class="card"><div>正在生成计划书...</div></div>`;
  return `<div class="card">
    <div style="font-size:calc(15px * var(--fs));font-weight:600;margin-bottom:12px">蒸馏计划书</div>

    <div style="font-size:calc(13px * var(--fs));font-weight:600;margin:12px 0 6px">一、蒸馏角色 (${p.chars.length} 人)</div>
    ${p.chars.map(function(c){
      var cm = (c.mode || (p.modes && p.modes[c.name]) || S.charModes[c.name]) === "batch" ? "batch" : "full";
      return `<div style="font-size:calc(13px * var(--fs));padding:6px 0;border-bottom:1px solid var(--line)">
        <b>${esc(c.name)}</b> <span style="font-size:calc(11px * var(--fs));color:var(--gold)">★${c.importance}</span>${cm === "batch" ? ` <span class="dm-badge">粗蒸</span>` : ` <span style="font-size:calc(11px * var(--fs));color:var(--ink-faint)">精蒸</span>`}
        <div style="font-size:calc(12px * var(--fs));color:var(--ink-dim);margin-top:2px">推荐理由: ${esc(c.reason)}</div>
      </div>`;
    }).join("")}
    ${p.quota ? `<div style="font-size:calc(12px * var(--fs));color:var(--gold);margin-top:10px">金字塔配额：主角精蒸 ${p.quota.lead}/3${p.quota.manualFine ? "（含手动 " + p.quota.manualFine + "）" : ""} · 配角速写 ${p.quota.supporting}/12${p.quota.omitted ? " · 超出配额 " + p.quota.omitted + " 人保留候选/骨架" : ""}</div>` : ""}

    <div style="font-size:calc(13px * var(--fs));font-weight:600;margin:12px 0 6px">二、蒸馏深度</div>
    <div style="font-size:calc(13px * var(--fs))">${p.depth === "full" ? "完整 (画像+关系+剧情+世界书)" : "快速 (画像+关系)"}</div>

    <div style="font-size:calc(13px * var(--fs));font-weight:600;margin:12px 0 6px">三、预估成本</div>
    <div style="font-size:calc(13px * var(--fs));color:var(--ink-dim)">
      约 ${p.estCalls} 次模型调用 · 预计 ${p.estTime} · ${p.estChunks} 个文本块
    </div>

    <div style="font-size:calc(13px * var(--fs));font-weight:600;margin:12px 0 6px">四、不做清单</div>
    <div style="font-size:calc(13px * var(--fs));color:var(--ink-dim)">${p.excludes.map(esc).join("<br>")}</div>

    <div class="btnrow" style="margin-top:16px">
      <button class="btn" id="d_backplan">← 返回修改</button>
      <button class="btn primary" id="d_confirm">确认，开始蒸馏</button>
    </div>
  </div>`;
}

/* 配置校验（点"开始发现角色"时调用）。2026-11-28 多厂家改造后,
 * 蒸馏的厂家/模型在设置页指派, 这里只校验可用性并保存蒸馏深度。 */
function saveLlmChoice(){
  var c = DISTILL_LLM.cfg();
  if(!c.key || !c.baseUrl){
    llmNeedCfg("distill");
    return false;
  }
  var depthSel = document.getElementById("d_depth");
  if(depthSel) S.depth = depthSel.value;
  var effSel = document.getElementById("d_effort");
  if(effSel){ try{ localStorage.setItem("nd_distill_effort", effSel.value || ""); }catch(e){} }
  var fbEl = document.getElementById("d_fallback");
  if(fbEl){
    try{
      if(DISTILL_LLM.setFallbackModel) DISTILL_LLM.setFallbackModel(fbEl.value);
      else { var dObj = JSON.parse(localStorage.getItem("nd_distill_llm") || "{}"); dObj.fallbackModel = fbEl.value.trim(); localStorage.setItem("nd_distill_llm", JSON.stringify(dObj)); }
    }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  }
  return true;
}

async function onGenPlan(){
  /* 配置页已在"开始发现角色"时保存 LLM 选择，这里直接读 */
  var c = DISTILL_LLM.cfg();
  if(!c.key){ rpToast("还没配好生成模型的密钥，请返回上一步配置"); return; }
  var quota = pyramidQuota(S.discovered, S.selected, S.charModes, S.manualFine);
  var chars = quota.run;
  if(!chars.length){ rpToast("请至少选一个角色"); return; }
  /* 清掉旧计划再渲染加载态：等待 LLM 期间不暴露旧计划书和可点的 #d_confirm，
   * 落盘同步清 plan 防刷新还魂；用代次防返回/重生成后迟到响应覆盖新状态。 */
  var genSeq = ++planGenSeq;
  S.plan = null;
  savePrep();
  S.step = 3; render();

  // 生成推荐理由 (LLM)
  var charInfos = chars.map(function(n){
    var d = S.discovered.find(function(x){ return x.name === n; }) || {};
    return {name: n, importance: d.importance || 5, count: d.count || 0, aliases: d.aliases || [],
      mode: quota.modes[n] === "batch" ? "batch" : "full"};
  });

  try{
    var r = await DISTILL_LLM.chat([
      {role: "system", content: "你是蒸馏规划师。为每个角色写一句推荐理由(为什么值得蒸馏)。返回JSON，格式:{reasons:{角色名:理由}}"},
      {role: "user", content: JSON.stringify({characters: charInfos, novel: S.fileName})}
    ]);
    var m = r.content.match(/\{[\s\S]*\}/);
    var reasons = m ? JSON.parse(m[0]).reasons || {} : {};
    charInfos.forEach(function(ci){
      ci.reason = reasons[ci.name] || ("出现 " + ci.count + " 次，重要性 ★" + ci.importance);
    });
  }catch(e){
    charInfos.forEach(function(ci){
      ci.reason = "出现 " + ci.count + " 次，重要性 ★" + ci.importance;
    });
  }
  if(genSeq !== planGenSeq) return;

  // 预估
  /* 调用量估算 (2026-10-18 之后的口径):
   * 画像按块批量 → 每块 1 次（原来 块×角色 次）；剧情梗概已并入同一次调用；
   * 关系按批丰富(每批 8 条)、开场白 3 人一批、加各种合并，约 20 次上下。
   * 单次画像的耗时随角色数增长（输出变长），所以按 20s + 1.7s×角色数 估。 */
  var nChunks = S.chunks.length;
  var nChars = chars.length;
  var profileCalls = nChunks;
  var otherCalls = 18 + Math.ceil(nChars / 3);
  var estCalls = profileCalls + otherCalls;
  var estSec = profileCalls * (20 + 1.7 * nChars) + otherCalls * 6;
  var estMin = Math.max(1, Math.round(estSec / 3 / 60));

  var unselected = S.discovered.filter(function(d){ return !S.selected[d.name]; }).length;

  S.plan = {
    chars: charInfos,
    modes: quota.modes,
    manualFine: quota.manualFine,
    quota: {lead: quota.lead.length, supporting: quota.supporting.length, omitted: quota.omitted.length, manualFine: quota.manualFine.length},
    depth: S.depth,
    estCalls: estCalls,
    estTime: estMin > 60 ? Math.round(estMin / 60 * 10) / 10 + " 小时" : estMin + " 分钟",
    estChunks: nChunks,
    excludes: [
      "未选中的 " + unselected + " 个角色不蒸馏",
      quota.omitted.length ? "超出金字塔配额的 " + quota.omitted.length + " 个候选保留，但不进入本轮蒸馏" : "没有角色超出金字塔配额",
      S.depth === "quick" ? "快速模式: 不做剧情层 (大纲/冲突/弧光/伏笔) 和世界书" : "完整模式: 包含剧情层和世界书",
      "probe/judge/correction 质检环不做",
      "embedding 伏笔配对不做 (用关键词版)"
    ]
  };
  savePrep();
  render();
}

function renderDistill(){
  var run = viewedRun();
  if(!run){
    return `<div class="card">
    <div style="font-size:calc(13px * var(--fs));color:var(--ink-dim)">这个蒸馏已经结束了。</div>
    <div class="btnrow" style="margin-top:12px"><button class="btn" onclick="DISTILL_UI.showHome()">← 返回主页</button></div>
  </div><div id="d_results"></div>`;
  }
  var pauseBtn, abortBtn;
  if(run.aborted){
    pauseBtn = `<span style="flex:1;text-align:center;font-size:calc(12px * var(--fs));color:var(--ink-dim)">正在中止…</span>`;
    abortBtn = "";
  }else{
    pauseBtn = run.paused ?
      `<button class="btn primary" id="d_resume" style="flex:1">▶ 继续</button>` :
      `<button class="btn" id="d_pause" style="flex:1">⏸ 暂停</button>`;
    // 3600 次调用按 15s/次是 15 小时；只有"暂停"没有"中止"，误点一次就只能杀进程
    abortBtn = `<button class="btn" id="d_abort" style="flex:1;color:var(--danger)">■ 中止</button>`;
  }
  return `<div class="card">
    <div style="font-size:calc(13px * var(--fs));font-weight:600;margin-bottom:6px">《${esc(run.fileName || run.novel || "")}》</div>
    <div id="d_stages"></div>
    <div id="d_bar" style="height:8px;background:var(--line);border-radius:4px;margin-top:12px">
      <i style="display:block;height:100%;width:0;background:var(--gold);border-radius:4px"></i></div>
    <div id="d_msg" style="font-size:calc(12px * var(--fs));margin-top:8px">准备...</div>
    <div class="btnrow" style="margin-top:12px">${pauseBtn}${abortBtn}</div>
    <div class="btnrow" style="margin-top:12px"><button class="btn" onclick="DISTILL_UI.showHome()">← 返回主页（蒸馏继续在后台跑）</button></div>
  </div><div id="d_results"></div>`;
}

async function abortDistill(){
  var run = viewedRun();
  if(!run) return;
  if(!(await uiConfirm("中止蒸馏", "中止蒸馏？已完成的块会保留，下次同样的书+角色+深度可以从断点继续。", "中止"))) return;
  run.aborted = true;
  run.paused = false;   // 让 waitIfPaused 退出，跑到最近一个检查点停下
  /* 立刻掐断在飞的请求: 旧实现只立旗, 在飞调用要等 120s 超时×3 重试
   * 耗完才停, 点了中止像没点 (2026-11-28 真机实报)。 */
  if(run.ac){ try{ run.ac.abort(); }catch(e){ console.warn('[fusheng]', e && e.message || e); } }
  run.lastMsg = "正在中止…";
  run.lastPct = run.lastProg ? run.lastProg.pct : 0;
  run.lastProg = {text: "正在中止…", pct: run.lastPct};
  _syncProgTimer();
  paintProg(run);
  try{ if(run.saveCkpt) run.saveCkpt(true); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  if(S.viewPkgId === run.pkgId && S.step === 4) render();
}

/* 助手长任务可中断：命令层（小助手执行 distill_start / distill_upgrade）拿到
 * 停止信号时调用，不走 uiConfirm 弹窗（用户已在小助手点过「停止」），
 * 只中止本次新起的 run（ids 可限定范围，避免误伤后台已有蒸馏）。 */
function abortRunSilent(run){
  if(!run) return false;
  run.aborted = true;
  run.paused = false;
  if(run.ac){ try{ run.ac.abort(); }catch(e){ console.warn('[fusheng]', e && e.message || e); } }
  run.lastMsg = "正在中止…";
  run.lastPct = run.lastProg ? run.lastProg.pct : 0;
  run.lastProg = {text: "正在中止…", pct: run.lastPct};
  _syncProgTimer();
  try{ paintProg(run); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  try{ if(run.saveCkpt) run.saveCkpt(true); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  return true;
}
function runningIds(){ return Object.keys(RUNS); }
function abortRunning(ids){
  var list = (ids && ids.length) ? ids.slice() : Object.keys(RUNS);
  var n = 0;
  list.forEach(function(id){
    if(RUNS[id] && abortRunSilent(RUNS[id])) n++;
  });
  try{
    if(n && S.viewPkgId && RUNS[S.viewPkgId] && S.step === 4){
      render();
      restoreStages();
      paintProg(RUNS[S.viewPkgId]);
    }
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  return n;
}

function togglePause(){
  var run = viewedRun();
  if(!run) return;
  run.paused = !run.paused;
  if(run.paused && run.saveCkpt){ try{ run.saveCkpt(true); }catch(e){ console.warn('[fusheng]', e && e.message || e); } }
  render();
  // 恢复渲染后需要重建 stages 显示
  restoreStages();
  _syncProgTimer();
  paintProg(run);
}
// 暂停后重渲染会清空 stages，用当前查看的 run 的 stageState 恢复
function restoreStages(){
  var run = viewedRun();
  var stEl = document.getElementById("d_stages");
  if(!stEl || !run || !run.stageState) return;
  stEl.innerHTML = run.stageState;
}

function pkgDoneCount(p){
  try{
    var cards = DISTILL_PACKAGE.listCharacterCards(p.id);
    return {done: cards.filter(function(c){ return c.hasCard; }).length, total: cards.length};
  }catch(e){ return {done: 0, total: 0}; }
}

/* 剧本包列表（上传页与完成页共用）：未完成的包带「未完成 · 已蒸 X/Y」徽标；
 * 管理模式下可多选删除/全部删除（此前删除入口只在完成页，半成品包无处可删）。 */
function pkgListHtml(pkgs, withDate){
  if(!pkgs.length) return "";
  var selMode = !!S.pkgSelMode;
  var selN = Object.keys(S.pkgSel || {}).filter(function(k){ return S.pkgSel[k]; }).length;
  var bar = `<div class="btnrow" style="margin:8px 0">` +
    (selMode
      ? `<button class="btn" data-dact="pkgSelAll">全选</button>` +
        `<button class="btn" data-dact="pkgDelSel" style="color:var(--danger)">删除所选 (${selN})</button>` +
        `<button class="btn" data-dact="pkgDelAll" style="color:var(--danger)">删除全部</button>` +
        `<button class="btn primary" data-dact="pkgSelMode">完成</button>`
      : `<button class="btn" data-dact="backToUpload">＋ 蒸馏新书</button>` +
        `<button class="btn" data-dact="pickImport">📥 导入</button>` +
        `<button class="btn" data-dact="pkgSelMode">管理</button>`) +
    `</div>`;
  var rows = pkgs.map(function(p){
    var dc = pkgDoneCount(p);
    var badge = (dc.total > 0 && dc.done < dc.total) ? ` · <span style="color:var(--gold)">未完成 · 已蒸 ${dc.done}/${dc.total}</span>` : "";
    var meta = `${p.charCount} 个角色${withDate ? " · " + new Date(p.created).toLocaleDateString() : ""}${badge}`;
    if(selMode){
      var on = !!(S.pkgSel && S.pkgSel[p.id]);
      return `<div class="card" style="padding:12px" data-dact="togglePkgSel" data-did="${escA(p.id)}">
        <div style="display:flex;gap:10px;align-items:center">
          <span style="font-size:calc(18px * var(--fs));color:${on ? "var(--gold)" : "var(--ink-faint)"}">${on ? "☑" : "☐"}</span>
          <div><div style="font-weight:600">${esc(pkgDisplayName(p.id, p.novel))}</div>
          <div style="font-size:calc(12px * var(--fs));color:var(--ink-faint)">${meta}</div></div>
        </div></div>`;
    }
    return `<div class="card card--tap" style="padding:12px" data-dact="openPackage" data-did="${escA(p.id)}">
      <div style="display:flex;justify-content:space-between;align-items:center;gap:8px">
        <div><div style="font-weight:600">${esc(pkgDisplayName(p.id, p.novel))}</div>
        <div style="font-size:calc(12px * var(--fs));color:var(--ink-faint)">${meta}</div></div>
        <button class="btn" data-dact="deletePackage" data-did="${escA(p.id)}" style="color:var(--danger)">删除</button>
      </div></div>`;
  }).join("");
  return bar + rows;
}

/* 经典收录的按钮文案小包装: 只按状态返回固定字面量, 不插任何用户数据
 * (xss_guard 已登记为安全出口, 同 modeBadgeHtml 例) */
function classicBtnLabel(pkgId, name){
  return (typeof ND_CLASSICS !== "undefined" && ND_CLASSICS.isClassic(pkgId, name)) ? "⭐ 已收录" : "☆ 经典收录";
}
function classicCharLabel(pkgId, name){
  return (typeof ND_CLASSICS !== "undefined" && ND_CLASSICS.isClassic(pkgId, name)) ? "⭐ 已经典收录（取消）" : "☆ 经典收录";
}
function assistantBtnLabel(pkgId, name){
  var p = (typeof ND_CLASSICS !== "undefined") ? ND_CLASSICS.persona() : null;
  return (p && p.pkgId === pkgId && p.name === name) ? "🤖 当前小助手（取消）" : "🤖 设为小助手";
}
function personaBadgeHtml(isP){
  return isP ? ' <span style="color:var(--gold);font-size:calc(11px * var(--fs))">🤖 当前小助手</span>' : "";
}
function classicsShelfHtml(){
  if(typeof ND_CLASSICS === "undefined") return "";
  var list = ND_CLASSICS.list().filter(function(r){ return !!DISTILL_PACKAGE.getPackage(r.pkgId); });
  if(!list.length) return "";
  var persona = ND_CLASSICS.persona();
  var rows = list.map(function(r){
    var isP = persona && persona.pkgId === r.pkgId && persona.name === r.name;
    return `<div class="card card--tap" style="padding:12px" data-dact="openCharacter" data-did="${escA(r.pkgId)}" data-dname="${escA(r.name)}">
      <div style="font-weight:600">⭐ ${esc(r.name)}${personaBadgeHtml(isP)}</div>
      <div style="font-size:calc(12px * var(--fs));color:var(--ink-faint)">《${esc(pkgDisplayName(r.pkgId, r.novel))}》 · 经典收录</div>
      <button class="btn ghost" data-dact="crossBook" data-did="${escA(r.pkgId)}" data-dname="${escA(r.name)}" style="margin-top:6px">送TA串门</button>
      <button class="btn ghost" data-dact="relationArchive" data-did="${esc(r.pkgId)}" data-dname="${esc(r.name)}" style="margin-top:6px;font-size:calc(12px * var(--fs))">关系档案</button></div>`;
  }).join("");
  return `<h2 class="sec">⭐ 经典收录 (${list.length})</h2><div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-bottom:14px">${rows}</div>`;
}
function renderPackages(){
  var pkgs = DISTILL_PACKAGE.listPackages();
  if(!pkgs.length) return classicsShelfHtml() + `<div class="empty">还没有剧本包</div>`;
  var citeWarn = S.citationWarnings ? `<div style="font-size:calc(12px * var(--fs));color:var(--warn);margin:8px 0">⚠️ ${esc(S.citationWarnings)}</div>` : "";
  return classicsShelfHtml() + `<h2 class="sec">剧本包 (${pkgs.length})</h2>` + citeWarn + pkgListHtml(pkgs, false);
}

/* P1-3 修复：document 级委托监听只注册一次（模块加载时），wire() 每次 render 不再累加。
 * 旧实现 wire() 每 render +1 click +1 change 监听 → 点暂停翻转 N 次、选文件 import N 次。 */
function onPauseClick(e){
  if(!e.target) return;
  if(e.target.id === "d_pause" || e.target.id === "d_resume") togglePause();
  else if(e.target.id === "d_abort") abortDistill();
}
function onImportChange(e){
  if(e.target && (e.target.id === "d_import_pkg" || e.target.id === "d_import_pkg_home") && e.target.files && e.target.files[0]){
    importPkg(e.target.files[0]);
    e.target.value = "";
    return;
  }
  // 角色勾选框：即时更新"已选 N 个"，不用等点生成计划书
  if(e.target && e.target.hasAttribute && e.target.hasAttribute("data-char")){
    S.selected[e.target.getAttribute("data-char")] = !!e.target.checked;
    var el = document.getElementById("d_sel_count");
    if(el) el.textContent = selCount();
    var uh = document.getElementById("d_unsel_hint");
    if(uh) uh.textContent = unselHintText(S.discovered.length, selCount());
    rememberPick();
  }
}
function wire(){
  /* 暂停/恢复、导入文件选择均为一次性 document 委托（render 重建 DOM，无需重绑） */
  var f = document.getElementById("d_file");
  if(f) f.addEventListener("change", onFile);

  var n0 = document.getElementById("d_next0");
  if(n0) n0.addEventListener("click", function(){ S.step = 1; render(); });

  /* 配置页 → 发现页：先保存 LLM 选择，再跑发现 */
  var td = document.getElementById("d_todiscover");
  if(td) td.addEventListener("click", function(){
    if(!saveLlmChoice()) return;
    S.step = 2; render(); runDiscover();
  });

  var b2 = document.getElementById("d_back2");
  if(b2) b2.addEventListener("click", function(){ S.step = 0; render(); });

  var b1 = document.getElementById("d_back1");
  if(b1) b1.addEventListener("click", function(){ S.step = 1; render(); });

  /* 角色选择：数量 / 全选 / 清空 / 按名字指定 */
  var st = document.getElementById("d_sel_top");
  if(st) st.addEventListener("click", function(){
    var inp = document.getElementById("d_sel_n");
    var n = parseInt(inp && inp.value, 10);
    if(!(n > 0)) n = 12;
    S.selected = selectionTop(S.discovered, n);
    syncSelection();
  });
  var sa = document.getElementById("d_sel_all");
  if(sa) sa.addEventListener("click", function(){
    S.selected = selectionTop(S.discovered, S.discovered.length);
    syncSelection();
  });
  var sn = document.getElementById("d_sel_none");
  if(sn) sn.addEventListener("click", function(){
    S.selected = selectionTop(S.discovered, 0);
    syncSelection();
  });
  var sm = document.getElementById("d_sel_match");
  if(sm) sm.addEventListener("click", function(){
    var terms = charFilterTerms();
    if(!terms.length){ rpToast("先在上面的输入框里输入要蒸馏的角色名（多个用逗号分隔）"); return; }
    S.selected = selectionMatch(S.discovered, terms);
    syncSelection();
    applyCharFilter();
  });
  var sf = document.getElementById("d_sel_filter");
  if(sf) sf.addEventListener("input", applyCharFilter);

  /* 分级蒸馏档位：逐人分段切换 + 顶部全精/全粗。分段在 <label> 内，
   * click 里 preventDefault 拦下 label 对勾选框的默认激活，只改档位不改勾选。 */
  document.querySelectorAll("[data-cmode]").forEach(function(el){
    el.addEventListener("click", function(e){
      e.preventDefault(); e.stopPropagation();
      setCharMode(el.getAttribute("data-cname"), el.getAttribute("data-cmode"));
    });
  });
  var mf = document.getElementById("d_mode_full");
  if(mf) mf.addEventListener("click", function(){ setAllCharModes("full"); });
  var mb = document.getElementById("d_mode_batch");
  if(mb) mb.addEventListener("click", function(){ setAllCharModes("batch"); });

  var pl = document.getElementById("d_plan");
  if(pl) pl.addEventListener("click", function(){
    // 收集选中
    document.querySelectorAll("[data-char]").forEach(function(cb){
      S.selected[cb.getAttribute("data-char")] = cb.checked;
    });
    rememberPick();
    onGenPlan();
  });
  var cf = document.getElementById("d_confirm");
  if(cf) cf.addEventListener("click", onStartDistill);
  var bp = document.getElementById("d_backplan");
  if(bp) bp.addEventListener("click", function(){
    planGenSeq++;
    S.plan = null;
    S.step = 2;
    savePrep();
    render();
  });
}

/* 编码自适应：先按 UTF-8 严格解码，失败回退 GB18030（覆盖 GBK）。
 * 写死 utf-8 读 GBK 老书必乱码，乱码文本做分块/角色发现全是错的。 */
function decodeNovelText(buf){
  try{ return new TextDecoder("utf-8", {fatal: true}).decode(buf); }
  catch(e){ return new TextDecoder("gb18030").decode(buf); }
}

function onFile(e){
  var file = e.target.files[0];
  if(!file) return;
  var rd = new FileReader();
  rd.onload = function(){
    var text = decodeNovelText(rd.result);
    /* 原著留底（2026-12-03 书架一期）：蒸馏上传的原文顺手存进书架，可读、助手可查 */
    try{ if(typeof RP_ORIG !== "undefined") RP_ORIG.retainFileText(file.name, text); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
    S.text = text;
    S.fileName = file.name.replace(/\.txt$/i, "");
    S.chunks = DISTILL_CHUNK.chunkNovel(S.text);
    S.discovered = [];
    S.selected = dict(null);
    S.charModes = dict(null);
    S.manualFine = dict(null);
    planGenSeq++;
    S.plan = null;
    S.pkg = null;
    document.getElementById("d_fileinfo").textContent =
      file.name + " · " + S.text.length + " 字 · " + S.chunks.length + " 块";
    document.getElementById("d_next0").disabled = false;
    /* P0-22：选好后把上传区切到"已选"态（换图标 + 主副文案），
       状态写在用户看得到的地方，不是底部一行小字 */
    var dz = document.getElementById("d_dropzone");
    if(dz) dz.classList.add("has-file");
    var ico = document.getElementById("d_dzico");
    if(ico && typeof icon === "function") ico.innerHTML = icon("check", 20);
    var dzm = document.getElementById("d_dzmain");
    if(dzm) dzm.textContent = file.name.replace(/\.txt$/i, "");
    var dzs = document.getElementById("d_dzsub");
    if(dzs) dzs.textContent = "点这里换一个文件";
    paintResumeBanner();
    /* 「只重试失败块」引导上传闭环: 包详情点按钮时还没上传原文 → 记了待重试;
       上传同一本书后直接接续蒸(复用断点只补失败块), 不走发现角色向导。
       放在重蒸/恢复准备之前: 显式点过重试按钮的优先级最高。 */
    var pr = readPendingRetry();
    if(pr){
      var prPkg = DISTILL_PACKAGE.getPackage(pr.pkgId);
      if(pr.fileName === S.fileName || (prPkg && prPkg.novel === S.fileName)){
        clearPendingRetry();
        resumeDistill(pr.pkgId);
        return;
      }
    }
    /* 这本书若有上次没走完的准备 (发现/勾选/计划), 直接恢复到那一步,
     * 不用再花一次发现的钱。恢复成功会重渲染到对应步。 */
    if(tryAdoptRedo()){ render(); return; }
    if(maybeRestorePrep()) render();
  };
  rd.readAsArrayBuffer(file);
}

async function runDiscover(){
  var msgEl = function(){ return document.getElementById("d_disc_msg"); };
  var barEl = function(){ return document.getElementById("d_disc_bar"); };
  try{
    S.discovered = await DISTILL_DISCOVER.discover(S.text, {
      onProgress: function(d, t, m){
        var me = msgEl(); if(me) me.textContent = m;
        var be = barEl(); if(be && be.firstElementChild) be.firstElementChild.style.width = (d / t * 100) + "%";
      }
    });
    /* 默认选择：这本书上次选过就原样还原，否则按上次用的数量取前 N 个（默认 12）。
     * 别用固定 12 覆盖——用户上次只选了 5 个，这次不该又变回 12。 */
    var savedSel = null;
    try{ savedSel = JSON.parse(localStorage.getItem(pickKeyFor(S.fileName)) || "null"); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
    S.selected = selectionRestore(S.discovered,
      savedSel, defaultPickCount(S.discovered.length, savedPickCount(), 12));
    S.charModes = dict(null);
    S.manualFine = dict(null);
    planGenSeq++;
    S.plan = null;
    ensureCharModes();   /* 档位默认按排序位次分级，逐人可在选角步改 */
    // 创建剧本包
    S.pkg = DISTILL_PACKAGE.createPackage(S.fileName);
    S.pkg.characters = S.discovered;
    DISTILL_PACKAGE.updatePackage(S.pkg);
    render();
    savePrep();
  }catch(e){
    var me = msgEl(); if(me) me.textContent = "发现失败: " + e.message;
  }
}

async function onStartDistill(){
  /* 再算一次硬配额，防止旧的落盘计划或绕过计划页的入口带入超额角色。
   * 续蒸等跳过发现向导的入口若 S.discovered 为空，按计划/包角色/已选名单补候选池再算配额。 */
  var pool = (S.discovered && S.discovered.length) ? S.discovered : (function(){
    var byName = dict(null);
    ((S.pkg && S.pkg.characters) || []).forEach(function(c){ if(c && c.name) byName[c.name] = c; });
    var names = (S.plan && Array.isArray(S.plan.chars) && S.plan.chars.length)
      ? S.plan.chars.map(function(c){ return c && c.name; }).filter(Boolean)
      : Object.keys(S.selected || {}).filter(function(k){ return S.selected[k]; });
    return names.map(function(n){ return byName[n] || {name: n, aliases: [], importance: 5}; });
  })();
  planGenSeq++;
  var quota = pyramidQuota(pool, S.selected, S.charModes, S.manualFine);
  var chars = quota.run.slice();
  var plannedModes = quota.modes;
  var runManualFine = dict(null);
  (quota.manualFine || []).forEach(function(n){ runManualFine[n] = true; });
  /* 分级蒸馏：按最新配额结果组装 charModes（防残留旧 S.plan 覆盖刚修改的档位或名单）。
   * 传了 charModes 引擎即走分流路径。 */
  var charModes = dict(null);
  chars.forEach(function(n){ charModes[n] = plannedModes[n] === "batch" ? "batch" : "full"; });
  var depth = S.depth || "full";
  if(!chars.length){ rpToast("请至少选一个角色"); return {ok: false, reason: "请至少选一个角色"}; }
  if(!S.pkg){ rpToast("剧本包不存在，请重新走一遍发现流程"); return {ok: false, reason: "剧本包不存在，请重新走一遍发现流程"}; }
  if(RUNS[S.pkg.id]){ openProgress(S.pkg.id); return; }   // 同一个包已在跑: 去看它, 不重开

  /* 开跑即脱钩: 把这一本的全部运行状态装进 run, 注册进 RUNS。
   * 之后向导 (S) 可以立刻去准备下一本书, 两边互不干扰。 */
  var run = {
    pkgId: S.pkg.id, novel: S.pkg.novel || S.fileName, fileName: S.fileName,
    chunks: S.chunks, depth: depth, chars: chars.slice(),
    paused: false, aborted: false, stageState: "", lastProg: null, tokCommitted: false,
    arbAccum: {}, doneChars: [], saveCkpt: null, kind: "full", startedAt: Date.now()
  };
  run.ac = (typeof AbortController !== "undefined") ? new AbortController() : null;
  RUNS[run.pkgId] = run; syncRunning();
  S.viewPkgId = run.pkgId;
  S.step = 4; render();
  if(Object.keys(RUNS).length === 1 && window.DISTILL_LLM && DISTILL_LLM.resetStats) DISTILL_LLM.resetStats();
  else if(window.DISTILL_LLM && DISTILL_LLM.resetRun) DISTILL_LLM.resetRun();

  // 暂停检查: 在每个 await 前调用，暂停时阻塞；中止时不阻塞
  async function waitIfPaused(){
    while(run.paused && RUNS[run.pkgId] === run && !run.aborted){
      if(S.viewPkgId === run.pkgId && S.step === 4){
        var m = document.getElementById("d_msg");
        if(m) m.textContent = "已暂停，点击继续恢复…";
      }
      var sm = document.getElementById("d_strip_msg_" + run.pkgId);
      if(sm) sm.textContent = "已暂停，点击继续恢复…";
      await new Promise(function(r){ setTimeout(r, 500); });
    }
  }

  var stages = [
    {id: "alias", label: "别名消解"},
    {id: "profile", label: "人物画像"},
    {id: "relations", label: "关系抽取"}
  ];
  if(depth === "full") stages.push({id: "plot", label: "剧情+世界书"});

  /* 阶段状态由数据 (stageMap) 生成 HTML, 不再从 DOM 反读 —— 人不在详情页时状态照样准。 */
  var stageMap = {};
  function stageHtml(){
    return stages.map(function(s){
      var st = stageMap[s.id] || "";
      var icon = st === "run" ? "◉ " : st === "done" ? "● " : "○ ";
      var color = st === "run" ? "var(--gold)" : st === "done" ? "var(--ink)" : "var(--ink-faint)";
      return `<div id="d_stage_${s.id}" style="font-size:calc(13px * var(--fs));padding:4px 0;color:${color}">${icon}${s.label}</div>`;
    }).join("");
  }
  run.stageState = stageHtml();
  restoreStages();

  function setStage(id, st){
    stageMap[id] = st;
    run.stageState = stageHtml();
    if(S.viewPkgId === run.pkgId && S.step === 4){
      var stEl = document.getElementById("d_stages");
      if(stEl) stEl.innerHTML = run.stageState;
    }
  }
  /* 2026-12-15 token 记账: 本次 = resetStats 后网关 usage 累加; 累计 = 存 localStorage 的
   * 跨运行总数 (跑完一次提交一次; 正在跑时显示 = 已存 + 本次)。 */
  var TOK_KEY = "nd_distill_tok_total";
  function _tokFmt(n){
    n = Number(n) || 0;
    if(window.DISTILL_LLM && DISTILL_LLM.fmtTokens) return DISTILL_LLM.fmtTokens(n);
    return (n >= 1e4) ? (n / 1e4).toFixed(1) + " 万" : String(Math.round(n));
  }
  function _tokStored(){
    try{ var t = JSON.parse(localStorage.getItem(TOK_KEY) || "{}"); return (t.in || 0) + (t.out || 0); }catch(e){ return 0; }
  }
  function tokLine(){
    try{
      if(!window.DISTILL_LLM || !DISTILL_LLM.getStats) return "";
      var ts = DISTILL_LLM.getStats();
      var cur = (ts.tokensIn || 0) + (ts.tokensOut || 0);
      if(cur <= 0) return "";
      var tot = _tokStored() + (run.tokCommitted ? 0 : cur);
      return "本次 " + _tokFmt(cur) + " token · 累计 " + _tokFmt(tot);
    }catch(e){ return ""; }
  }
  function tokCommit(){
    try{
      if(!window.DISTILL_LLM || !DISTILL_LLM.getStats) return;
      var ts = DISTILL_LLM.getStats();
      var cur = (ts.tokensIn || 0) + (ts.tokensOut || 0);
      if(cur <= 0) return;
      var t = JSON.parse(localStorage.getItem(TOK_KEY) || "{}");
      t.in = (t.in || 0) + (ts.tokensIn || 0); t.out = (t.out || 0) + (ts.tokensOut || 0);
      t.reasoning = (t.reasoning || 0) + (ts.tokensReasoning || 0);
      t.cached = (t.cached || 0) + (ts.tokensCached || 0);
      t.runs = (t.runs || 0) + 1;
      localStorage.setItem(TOK_KEY, JSON.stringify(t));
    }catch(e){}
  }
  run.tokLine = tokLine;
  run.statMax = 4;
  function prog(msg, pct){
    /* 审计 #17: 旧文案只报总调用数, 传输重试 (单块最坏 6 次 HTTP) 不可见。
     * 有分阶段计数时优先展示「抽取 3/5 · 合成 2/2」, 无则回落原总计数。
     * 2026-12-20: 文案基线存 run.lastMsg, 定时器每秒经 _renderRunProg 重算
     * stats+耗时, 不再让「调用 0 次 · 耗时 0s」在飞期间冻结。 */
    run.lastMsg = msg;
    run.lastPct = pct || 0;
    _renderRunProg(run);
    paintProg(run);
  }
  if(window.DISTILL_LLM && DISTILL_LLM.setNoticeHook) DISTILL_LLM.setNoticeHook(function(m){ prog("[模型] " + m, run.lastProg ? run.lastProg.pct : 0); });

  var ckptKey = "nd_distill_ckpt_" + ckptFingerprint(S.fileName, chars, depth);
  // 记下「包 -> 断点键」，删除剧本包时才能把对应断点一起清掉
  try{
    var _ci = JSON.parse(localStorage.getItem("nd_distill_ckpt_idx") || "{}");
    _ci[run.pkgId] = ckptKey;
    localStorage.setItem("nd_distill_ckpt_idx", JSON.stringify(_ci));
  registerCkptKey(run.pkgId, ckptKey);
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  var checkpoint = {};
  try{ checkpoint = JSON.parse(ckptStoreGet(ckptKey) || "{}"); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  if(checkpoint.aliasMap) prog("发现上次未完成的断点，继续跑…", 0);
  /* 审计 #5: 账本精蒸轮不产 sum_ 断点, 剧情阶段会重新逐块调用梗概。
   * 粗蒸/混合轮或上次运行已产出的同书同块梗概存在独立缓存里 (按块文本
   * 哈希校验), 命中即填进本轮 checkpoint, summarizeChunks 原逻辑直接跳过
   * 逐块调用。缓存键与角色集合/深度解耦, 只按书指纹; 文本变化不复用。 */
  var sumCacheKey = "nd_distill_ckpt_sumcache_" + ckptFingerprint(run.fileName, [], "sum");
  try{ registerCkptKey(run.pkgId, sumCacheKey); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  var sumCache = null;
  try{ sumCache = JSON.parse(ckptStoreGet(sumCacheKey) || "null"); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  var sumCacheHits = 0;
  if(depth === "full" && typeof DISTILL_PLOT !== "undefined" && DISTILL_PLOT && DISTILL_PLOT.hydrateSummaryCache){
    try{ sumCacheHits = DISTILL_PLOT.hydrateSummaryCache(run.chunks, checkpoint, sumCache) || 0; }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  }
  function saveSummaryCache(){
    if(depth !== "full" || typeof DISTILL_PLOT === "undefined" || !DISTILL_PLOT || !DISTILL_PLOT.collectSummaryCache) return;
    try{
      sumCache = DISTILL_PLOT.collectSummaryCache(run.chunks, checkpoint, sumCache);
      ckptStoreSet(sumCacheKey, JSON.stringify(sumCache));
    }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  }
  if(sumCacheHits) prog("梗概复用缓存 " + sumCacheHits + "/" + run.chunks.length + " 块 (跳过逐块梗概调用)", 0);
  function writeSession(){
    writeSessionFor({
      fileName: run.fileName, chars: chars, depth: depth, pkgId: run.pkgId,
      ckptKey: ckptKey, done: run.doneChars.slice(), charModes: charModes, manualFine: runManualFine, ts: Date.now(),
      retryFailed: run.retryFailed || 0,
      completedWithFailures: !!run.completedWithFailures
    });
  }
  writeSession();
  clearPrep(run.fileName);   /* 开跑即脱钩: 准备状态由会话+断点接管, 中间状态落盘清除, 两套不打架 */
  /* checkpoint 每完成一块就全量重写一次 → 写入量随进度平方增长，真机上表现为进度条周期性卡顿。
   * 改为「每 5 条或每 5 秒」两者取先，阶段边界/暂停/中止时强制落盘。 */
  var _ckptSavedAt = 0, _ckptDirty = 0;
  function saveCkpt(force){
    if(!force && _ckptDirty < 5 && Date.now() - _ckptSavedAt < 5000) return;
    _ckptSavedAt = Date.now();
    _ckptDirty = 0;
    ckptStoreSet(ckptKey, JSON.stringify(checkpoint));
  }
  function onCkpt(){
    _ckptDirty++;
    saveCkpt(false);
  }
  run.saveCkpt = function(force){ saveCkpt(force); };
  function abortGuard(){
    if(run.aborted || RUNS[run.pkgId] !== run) throw new Error("__aborted__");
  }

  try{
    // 别名
    await waitIfPaused();
    setStage("alias", "run");
    var aliasMap = checkpoint.aliasMap || {};
    if(!checkpoint.aliasMap){
      var ar = DISTILL_ALIAS.booknlpCluster(run.chunks, chars, {}, []);
      aliasMap = Object.assign({}, ar.direct);
      if(Object.keys(ar.cands).length){
        var judged = await DISTILL_ALIAS.judgeAmbiguous(ar.cands, run.chunks, function(d, t, m){ prog(m, 10 + d / t * 10); }, {shouldAbort: function(){ return !!run.aborted || RUNS[run.pkgId] !== run; }, abortSignal: (run.ac || {}).signal});
        abortGuard();
        Object.assign(aliasMap, judged);
      }
      abortGuard();
      checkpoint.aliasMap = aliasMap;
      saveCkpt(true);
    }
    prog("别名: " + Object.keys(aliasMap).length + " 条", 20);
    setStage("alias", "done");
    abortGuard();

    // 画像
    await waitIfPaused();
    setStage("profile", "run");
    var profiles = await DISTILL_CORE.distillNovel(run.chunks, chars, {
      checkpoint: checkpoint,
      charModes: charModes,
      aliasMap: aliasMap,   // 上一段算出的 {别名: 正名}，缺了它正文用简称的章节会被整章跳过
      // 完整模式下顺带把每块梗概一起产出，剧情阶段的 summarizeChunks 直接复用这块缓存
      withPlotSummary: depth === "full",
      shouldPause: function(){ return run.paused; },
      shouldAbort: function(){ return !!run.aborted; },
      abortSignal: run.ac ? run.ac.signal : undefined,
      onProgress: function(d, t, m){ prog("[画像] " + m, 20 + d / t * 30); },
      onCheckpoint: function(){ onCkpt(); },
      onCharacterDone: function(ch, entry){
        /* 分阶段保存: 这个角色的卡立刻进它自己的剧本包, 不等整轮结束 */
        if(saveCardFor(run.pkgId, ch, entry)){
          if(run.doneChars.indexOf(ch) < 0) run.doneChars.push(ch);
          prog("✓ " + ch + " 已保存进剧本包（" + run.doneChars.length + "/" + chars.length + "）",
            20 + run.doneChars.length / chars.length * 30);
        }
        saveArbFor(run, ch, entry);
        checkpoint.doneChars = run.doneChars.slice();
        saveCkpt(true);
        writeSession();
      }
    });
    // 存角色卡进剧本包: 全套模式已在每个角色完成时分阶段落卡, 这里全量再补一遍兜底
    // (旧批量模式没有分人回调; 全空条目 = 被门禁全拦, 不建空卡, 只留仲裁报告)
    // 已在 onCharacterDone 落过卡 (并已留底) 的角色二次落卡时跳过备份, 否则会
    // 把刚写的「新卡」当成旧卡覆盖掉真正的上一版备份。
    chars.forEach(function(ch){
      _saveCardFor(run.pkgId, ch, profiles[ch], run.doneChars.indexOf(ch) >= 0);
    });
    /* 分级标记落盘：引擎回的 distillModes（只含已有成品的角色）写进包 meta，
     * 包详情/角色页据此给粗蒸角色挂标与补蒸入口。中止时 profiles 也带已完成
     * 组的标记，写在这里 abortGuard 之前，中止轮次的标记不丢。
     * 同时记录手动精蒸 manualFine:true，以及本轮未蒸的骨架角色 skeleton 标记。 */
    writeRunModes(run.pkgId, profiles && profiles.distillModes);
    if(quota.manualFine && quota.manualFine.length){
      writeManualFine(run.pkgId, quota.manualFine.filter(function(n){
        return !!DISTILL_PACKAGE.getCharacterCard(run.pkgId, n);
      }));
    }
    if(quota.omitted && quota.omitted.length){
      var skelModes = dict(null);
      quota.omitted.forEach(function(n){
        if(!DISTILL_PACKAGE.getCharacterCard(run.pkgId, n)) skelModes[n] = "skeleton";
      });
      writeRunModes(run.pkgId, skelModes);
    }
    // 全套模式: 仲裁冲突与门禁失败落盘, 供人工复核 (不静默吞)
    var arbReport = {};
    chars.forEach(function(ch){
      if(profiles[ch] && ((profiles[ch].conflicts || []).length || (profiles[ch].gateFailures || []).length)){
        arbReport[ch] = {conflicts: profiles[ch].conflicts || [], gateFailures: profiles[ch].gateFailures || []};
      }
    });
    if(Object.keys(arbReport).length) DISTILL_PACKAGE.saveData(run.pkgId, "arbitration", arbReport);
    setStage("profile", "done");
    saveCkpt(true);
    abortGuard();   // 已完成的角色卡已落盘，可以安全停下
    /* 审计证据落盘 (审计发现 #2): 逐字事实/拒收/裁判/串名/门禁记录写进包内
     * ledger 分区。放在 abortGuard 之后 = 只有画像阶段成功完成才覆盖, 中止轮
     * 保留上一版完整快照; 后续剧情/关系阶段即使失败, 这份证据也已耐久保存。 */
    persistLedgerEvidence(run.pkgId, profiles, chars);
    /* 粗蒸/混合轮在本阶段已产出 sum_ (batch withPlotSummary): 立即收进
     * 梗概缓存, 后续精蒸轮/重跑直接复用 (审计 #5)。 */
    saveSummaryCache();

    // 关系
    await waitIfPaused();
    setStage("relations", "run");
    var edges = DISTILL_RELATIONS.extractPairs(run.chunks, chars, aliasMap, {});
    await DISTILL_RELATIONS.enrichEdges(edges, function(d, t, m){ prog("[关系] " + m, 50 + d / t * 15); }, {shouldPause: function(){ return run.paused; }, shouldAbort: function(){ return !!run.aborted; }});
    DISTILL_PACKAGE.saveData(run.pkgId, "relations", edges);
    setStage("relations", "done");
    abortGuard();

    // 剧情 (完整模式)
    if(depth === "full"){
      await waitIfPaused();
      setStage("plot", "run");
      var summaries = await DISTILL_PLOT.summarizeChunks(run.chunks, chars, aliasMap, {
        checkpoint: checkpoint,
        shouldPause: function(){ return run.paused; },
        shouldAbort: function(){ return !!run.aborted; },
        onProgress: function(d, t, m){ prog("[剧情] " + m, 65 + d / t * 20); },
        onCheckpoint: function(){ onCkpt(); }
      });
      saveCkpt(true);   /* 梗概全部产出即强制落盘: 此后强杀, 续蒸也不重跑梗概 */
      saveSummaryCache();   /* 梗概收进跨轮缓存 (审计 #5), 下次精蒸轮直接复用 */
      abortGuard();
      var sections = await DISTILL_PLOT.buildOutline(summaries, {});
      var conflicts = await DISTILL_PLOT.extractConflicts(sections, {});
      abortGuard();
      var arcs = await DISTILL_PLOT.extractArcs(chars, summaries, {});
      var pairs = DISTILL_PLOT.pairForeshadowing(summaries, {});
      DISTILL_PACKAGE.saveData(run.pkgId, "plot", {sections: sections, conflicts: conflicts, arcs: arcs, pairs: pairs});
      var __timeline = DISTILL_PLOT.buildTimeline(summaries);
      DISTILL_PACKAGE.saveData(run.pkgId, "timeline", __timeline);
      DISTILL_PACKAGE.saveData(run.pkgId, "char_events", DISTILL_PLOT.buildCharEvents(__timeline));

      // 世界书
      prog("[世界书] 提取世界观...", 88);
      var worldbook = await DISTILL_WORLDBOOK.extractWorldbookFull(summaries, chars, run.chunks, {
        checkpoint: checkpoint,
        shouldPause: function(){ return run.paused; },
        shouldAbort: function(){ return !!run.aborted; },
        onProgress: function(m){ prog("[世界书] " + m, 88); }
      });
      DISTILL_PACKAGE.saveData(run.pkgId, "worldbook", worldbook);
      abortGuard();

      // 开场白
      prog("[开场白] 生成中...", 95);
      await DISTILL_OPENINGS.generateAll(run.pkgId, chars, {
        shouldPause: function(){ return run.paused; },
        shouldAbort: function(){ return !!run.aborted; },
        onProgress: function(d, t, m){ prog("[开场白] " + m, 95 + d / t * 4); }
      });
      setStage("plot", "done");
    }

    delete RUNS[run.pkgId]; syncRunning();
    /* 收尾分支 (2026-12-20 真机事故): 有 extract_failed 失败块时不能无条件删断点/
     * 清会话——失败块故意不落 checkpoint (distill_ledger.js:842), 全删会让「只重试
     * 失败块」失去可重试状态。保留 ckpt+session 并写入完成有失败标记; 无失败块
     * 维持"成功即删工作断点、清会话"的原语义。账本证据已在包内 ledger 分区持久化,
     * 与断点解耦。 */
    var _efsDone = extractFailSummary(profiles && profiles.ledgerAudit);
    if(_efsDone){
      run.retryFailed = _efsDone.skipped;
      run.completedWithFailures = true;
      saveCkpt(true);
      writeSession();
    }else{
      ckptStoreDel(ckptKey);
      clearSession(run.pkgId);
    }
    // 时序泄漏检测：在正文还在内存里时算好并落盘。
    /* 原来存 window._distillChunks（只存每块前 2000 字、永不清除）：
     * 截断导致漏报，全局恒存导致泄漏，而且重开 App 后质量门永远跳过这项。 */
    try{
      if(typeof DISTILL_TIMELEAK !== "undefined" && run.chunks && run.chunks.length){
        var leaks = DISTILL_TIMELEAK.detect(run.pkgId, run.chunks);
        DISTILL_PACKAGE.saveData(run.pkgId, "timeleak", leaks || []);
      }
    }catch(e){ console.warn('[fusheng]', e && e.message || e); }
    // 构建出处索引 + 引用校验 (存在性 + 内容真实性)
    try{
      /* 这里不能重新声明 chars：var 是函数作用域，会静默把外层的「实际蒸馏角色集」
       * 覆盖成「当前勾选集」，出处索引就按错的角色集构建。 */
      var idx = DISTILL_PROVENANCE.buildIndex(run.pkgId, chars);
      // B1: 补充来源哈希+字符位置
      try{ DISTILL_PROVENANCE.enrichSourceLocation(idx, run.chunks); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
      // B2: 证据确定性分级
      try{ DISTILL_PROVENANCE.gradeCertainty(idx); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
      var chunkIds = (run.chunks || []).map(function(c){ return c.id; });
      var badId = DISTILL_PROVENANCE.validateCitations(idx, chunkIds);
      var badContent = DISTILL_PROVENANCE.verifyCitationContent(idx, run.chunks);
      var warns = [];
      if(badId.length) warns.push(badId.length + " 条引用指向不存在的 chunk");
      if(badContent.length) warns.push(badContent.length + " 条引用内容在原文找不到 (无锚定)");
      S.citationWarnings = warns.length ? warns.join("；") + "，可能为模型臆造" : null;
      // 存无锚定引用供质量门使用
      try{ DISTILL_PACKAGE.saveData(run.pkgId, "unanchored", badContent.map(function(b){
        return {character: b.fact.character, field: b.fact.field, value: b.fact.value.slice(0, 50)};
      })); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
    }catch(e){ console.warn('[fusheng]', e && e.message || e); }
    var _efs = _efsDone;
    /* 完成文案带分阶段调用/请求/失败数 (审计 #17): 让重试放大在收尾时也看得见。 */
    var _stageStat = "";
    try{ if(window.DISTILL_LLM && DISTILL_LLM.fmtStageStats) _stageStat = DISTILL_LLM.fmtStageStats(6); }catch(e){ _stageStat = ""; }
    tokCommit(); run.tokCommitted = true;
    prog((_efs ? "完成! 剧本包已生成 (⚠️ " + _efs.skipped + " 个块抽取失败被跳过: " +
      _efs.reasons.join("；") + " —— 断点与会话已保留，可在剧本包详情点「↻ 只重试失败块」只补这些块)" : "完成! 剧本包已生成") +
      (_stageStat ? "  [" + _stageStat + "]" : ""), 100);
    // 文风抽取 (后台，不阻塞)
    try{
      if(run.chunks && run.chunks.length && typeof DISTILL_STYLE !== "undefined"){
        var samples = run.chunks.slice(0, 3).map(function(c){ return c.text; });
        DISTILL_STYLE.extract(run.pkgId, run.novel, samples, {}).then(function(card){
          console.warn("文风卡已生成:", card.name);
        }).catch(function(e){ console.warn("文风抽取跳过:", e.message); });
      }
    }catch(e){ console.warn('[fusheng]', e && e.message || e); }
    /* 完成落点: 在这个包的详情页看着的人去完成页; 在主页的人原地刷新
     * (这条进度条消失、包列表更新), 其他页面不打扰。 */
    setTimeout(function(){
      if(S.viewPkgId === run.pkgId && S.step === 4){ S.step = 5; render(); }
      else if(S.step === 0){ render(); }
    }, 1500);
    return {ok: true, runId: run.pkgId, done: true};
  }catch(e){
    delete RUNS[run.pkgId]; syncRunning();
    saveCkpt(true);   // 中止/出错时把已有进度落盘，下次能续
    /* 审计 #5: 中止/出错轮里已产出的梗概也收进跨轮缓存, 下次精蒸轮/重跑
     * 直接复用 (否则这批梗概随主断点删除而白跑)。缓存按块文本哈希校验,
     * 半截/脏数据不会被误用。 */
    saveSummaryCache();
    var msg;
    if(run.aborted || (e && e.message === "__aborted__")){
      msg = "已中止。已完成的块已保存，下次同样的书+角色+深度会从断点继续。";
    }else{
      msg = "出错: " + ((e && e.message) || e);
      /* 失败提示 (2026-12-03): 原先只有正看这个 run 的详情页或停在主页才
       * render 得出来, 人在聊天页/别的页时失败完全静默。现在无论在哪都先
       * 全局弹一声; 断点与会话都保留着, 回蒸馏页走续蒸横幅即可。 */
      var failMsg = "《" + (run.fileName || run.novel || "") + "》蒸馏失败，可回蒸馏页续蒸";
      if(typeof rpToastOnce === "function") rpToastOnce(failMsg);
      else if(typeof rpToast === "function") rpToast(failMsg);
    }
    run.lastProg = {text: msg, pct: 0};
    if(S.viewPkgId === run.pkgId && S.step === 4){
      render();
      restoreStages();
      paintProg(run);
    }else if(S.step === 0){
      render();   // 主页: 这个包的续蒸横幅会接住它 (会话+断点都保留着)
    }
    return {ok: false, reason: msg};
  }
}

function openPackage(id){
  var pkg = DISTILL_PACKAGE.getPackage(id);
  if(!pkg) return;
  var cards = DISTILL_PACKAGE.listCharacterCards(id);
  var sessHint = "";
  try{
    var _sess = readSession(id);
    if(((_sess && _sess.pkgId === id) || RUNS[id]) && !cards.some(function(c){ return c.hasCard; })){
      sessHint = `<div style="font-size:calc(12px * var(--fs));color:var(--gold);margin-bottom:12px">⏳ 这个包的蒸馏还没跑完，角色卡会在每个角色蒸完时逐个出现；断点已保留，回蒸馏页重新上传同一本书就能继续。</div>`;
    }
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  var v = document.getElementById("view");
  var qualityHtml = "";
  try{
    if(typeof DISTILL_QUALITY !== "undefined"){
      qualityHtml = DISTILL_QUALITY.renderReport(DISTILL_QUALITY.check(id));
    }
  }catch(e){
    // 不再静默: 渲染挂了也要让用户看见, 否则质量门等于不存在
    qualityHtml = '<div class="card" style="margin-bottom:12px">' +
      '<div style="font-size:calc(12px * var(--fs));color:var(--danger)">质量门渲染失败: ' +
      esc((e && e.message) || String(e)) + '</div></div>';
  }
  if(sessHint) qualityHtml = sessHint + qualityHtml;
  try{
    var _snap = DISTILL_PACKAGE.getData(id, "ledger");
    var _efs2 = extractFailSummary(_snap && _snap.audit);
    if(_efs2){
      var _failedIds = ((_snap.audit && _snap.audit.rejected) || [])
        .filter(function(r){ return r.kind === "extract_failed"; })
        .map(function(r){ return r.chunkId || "?"; });
      var _sess2 = null; try{ _sess2 = readSession(id); }catch(e){ _sess2 = null; }
      var _canRetryNow = !!(_sess2 && S.text && S.fileName === _sess2.fileName && S.chunks && S.chunks.length);
      qualityHtml += '<div class="card" style="margin-bottom:12px;border:1px solid var(--warn)">'
        + '<div style="font-size:calc(13px * var(--fs));font-weight:600;color:var(--warn)">⚠️ 上次蒸馏有 ' + _efs2.skipped + ' 个块抽取失败被跳过</div>'
        + '<div style="font-size:calc(12px * var(--fs));color:var(--ink-dim);margin-top:4px">'
        + esc(_efs2.reasons.join("；"))
        + (_failedIds.length ? '<br>失败块：' + esc(_failedIds.slice(0, 16).join("、")) + (_failedIds.length > 16 ? " 等" : "") : "")
        + '<br>这些块未落进断点，点下方按钮只重试失败块（已完成块复用断点不重跑）。逐块明细在下方「🧾 蒸馏审计」里。</div>'
        + '<div style="margin-top:8px"><button class="btn primary" data-dact="resumeDistill" data-did="' + escA(id) + '">↻ 只重试失败块</button></div>'
        + (_canRetryNow ? ''
            : '<div style="font-size:calc(12px * var(--fs));color:var(--ink-faint);margin-top:4px">还没上传《' + esc((_sess2 && _sess2.fileName) || pkg.novel) + '》的原文：点按钮会回上传页，重新上传同一本书后自动只重试失败块，不用再走发现角色向导。</div>')
        + '</div>';
    }
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  var wb = DISTILL_PACKAGE.getData(id, "worldbook");
  var wbCount = wb ? (wb.rules || []).length + (wb.locations || []).length + (wb.factions || []).length : 0;
  // M1: Memory Usage (Character.AI)
  var memHtml = "";
  try{
    if(typeof DISTILL_MEMORY !== "undefined"){
      memHtml = DISTILL_MEMORY.renderUsage(id);
    }
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  var cast = DISTILL_PACKAGE.getCast(id);
  var castMap = dict(null);
  (cast.members || []).forEach(function(m){ if(m && m.name) castMap[m.name] = m; });
  var leadCards = [], supCards = [], seenNames = dict(null);
  cards.forEach(function(c){
    seenNames[c.name] = 1;
    var isSkel = !c.hasCard && getPkgCharMode(pkg, c.name) === "skeleton";
    if(pkgCharTier(pkg, c.name) === "supporting" || isSkel) supCards.push(c);
    else leadCards.push(c);
  });
  /* cast 里可能有不在 meta.characters 的成员（管线支持/导入包），补进群像区 */
  (cast.members || []).forEach(function(m){
    if(m && m.name && !seenNames[m.name])
      supCards.push({name: m.name, aliases: m.aliases || [], importance: 0, hasCard: false});
  });
  function leadCardHtml(c){
    var canUpgrade = c.hasCard && getPkgCharMode(pkg, c.name) === "batch";
    return `<div class="card" style="padding:12px">
      <div class="card--tap" data-dact="openCharacter" data-did="${escA(id)}" data-dname="${escA(c.name)}">
        <div style="font-weight:600">${esc(c.name)}${modeBadgeHtml(pkg, c.name, c.hasCard)}</div>
        <div style="font-size:calc(11px * var(--fs));color:var(--ink-faint)">★${c.importance || 0}${c.hasCard ? " · 已蒸馏" : " · 骨架"}</div>
      </div>
      <div style="display:flex;flex-wrap:wrap;gap:6px;margin-top:6px">
        ${!c.hasCard ? `<button class="btn dm-upbtn" data-dact="promoteChar" data-did="${escA(id)}" data-dname="${escA(c.name)}">⬆ 精细蒸馏</button>` : ""}
        ${canUpgrade ? `<button class="btn dm-upbtn" data-dact="upgradeChar" data-did="${escA(id)}" data-dname="${escA(c.name)}">⬆ 精蒸补蒸</button>` : ""}
        ${c.hasCard ? `<button class="btn dm-upbtn" data-dact="toggleClassic" data-dfrom="pkg" data-did="${escA(id)}" data-dname="${escA(c.name)}">${classicBtnLabel(id, c.name)}</button>` : ""}
        ${c.hasCard ? `<button class="btn dm-upbtn" data-dact="demoteChar" data-did="${escA(id)}" data-dname="${escA(c.name)}">↓ 降为配角</button>` : ""}
      </div>
    </div>`;
  }
  function supCardHtml(c){
    var cm = castMap[c.name] || {};
    var thin = cm.evidence === "thin";
    var upLabel = (!c.hasCard || getPkgCharMode(pkg, c.name) !== "full") ? "⬆ 精细蒸馏" : "⬆ 升为重点";
    var subBrief = cm.brief || (getPkgCharMode(pkg, c.name) === "skeleton" ? "骨架角色 · 仅群像收纳" : "剧本群像");
    return `<div class="card" style="padding:12px">
      <div class="card--tap" data-dact="openCharacter" data-did="${escA(id)}" data-dname="${escA(c.name)}">
        <div style="font-weight:600">${esc(c.name)}${thin ? ` <span class="dm-badge">资料薄</span>` : ""}</div>
        <div style="font-size:calc(11px * var(--fs));color:var(--ink-faint)">${esc(subBrief)}</div>
      </div>
      <div style="display:flex;flex-wrap:wrap;gap:6px;margin-top:6px">
        <button class="btn dm-upbtn" data-dact="promoteChar" data-did="${escA(id)}" data-dname="${escA(c.name)}">${upLabel}</button>
        <button class="btn dm-upbtn" disabled title="配角不能收录，先升为重点">☆ 经典收录（先升重点）</button>
      </div>
    </div>`;
  }
  var leadSection = leadCards.length
    ? `<h2 class="sec">重点角色 (${leadCards.length})</h2><div style="display:grid;grid-template-columns:1fr 1fr;gap:8px">${leadCards.map(leadCardHtml).join("")}</div>`
    : "";
  var supSection = supCards.length
    ? `<h2 class="sec">剧本群像 (${supCards.length})</h2><div style="display:grid;grid-template-columns:1fr 1fr;gap:8px">${supCards.map(supCardHtml).join("")}</div>`
    : "";
  var _ic = function(name){ return (typeof icon === "function") ? icon(name, 14) + " " : ""; };
  var pkgBody = `<h2 class="sec dpkg-h1">${esc(pkgDisplayName(id, pkg.novel))}</h2>
    <div style="font-size:calc(12px * var(--fs));color:var(--ink-faint);margin-bottom:12px">剧本包 · ${cards.length} 个角色${wbCount ? " · " + wbCount + " 条世界书" : ""}</div>
    ${qualityHtml}
    ${memHtml}
    <div class="dpkg-acts">
      <button class="btn" data-dact="renamePackage" data-did="${escA(id)}">${_ic("edit")}改名</button>
      ${wbCount ? `<button class="btn" data-dact="showWorldbook" data-did="${escA(id)}">${_ic("book-open")}世界书 (${wbCount})</button>` : ""}
      <button class="btn" data-dact="runAudit" data-did="${escA(id)}">${_ic("search")}审计员</button>
      <button class="btn" data-dact="runProbes" data-did="${escA(id)}">${_ic("masks")}人格探针</button>
      <button class="btn" data-dact="showLedgerReport" data-did="${escA(id)}">${_ic("scroll")}蒸馏审计</button>
      <button class="btn" data-dact="organize" data-did="${escA(id)}">${_ic("users")}整理角色</button>
      <button class="btn" data-dact="redoPackage" data-did="${escA(id)}">${_ic("repeat")}重新蒸馏</button>
      <button class="btn" onclick="DISTILL_UI.showStyles()">${_ic("type")}文风库</button>
    </div>`;
  var pkgFoot = `<div class="btnrow" style="margin-top:16px">
      <button class="btn" onclick="DISTILL_UI.showHome()">← 返回</button>
      <button class="btn" data-dact="exportPkg" data-did="${escA(id)}" title="不含事实证据原文（体量小，隐私面也更小）">${_ic("upload")}导出</button>
      <button class="btn" data-dact="exportPkgFull" data-did="${escA(id)}" title="带上 ledger.facts 的证据原文，体积更大">${_ic("upload")}导出（含证据原文）</button>
      <button class="btn" onclick="document.getElementById('d_import_pkg').click()">${_ic("download")}导入</button>
      <input type="file" id="d_import_pkg" accept=".json" style="display:none">
    </div>`;
  v.innerHTML = pkgBody + leadSection + supSection + pkgFoot;
}

/* 包页「蒸馏审计」报告 (审计发现 #3): 从包内 ledger 分区读取, 渲染仲裁/拒收/
 * 串名处置的计数与明细。数据在成功蒸馏时已持久化 (审计发现 #2), 因此重开
 * App 后照样能看, 不依赖刚跑完的返回值。列表做上限截断, 避免大包撑爆 DOM。 */
function showLedgerReport(pkgId){
  var v = document.getElementById("view");
  var snap = DISTILL_PACKAGE.getData(pkgId, "ledger");
  var back = `<div class="btnrow" style="margin-top:16px"><button class="btn" data-dact="openPackage" data-did="${esc(pkgId)}">← 返回</button></div>`;
  if(!snap){
    v.innerHTML = `<h2 class="sec">🧾 蒸馏审计</h2>
      <div class="empty">这个剧本包还没有持久化的蒸馏审计记录。<br>跑一次精蒸（或重蒸）后，逐字证据、拒收原因、裁判与串名处置会保存在这里。</div>` + back;
    return;
  }
  function capList(arr, n){
    var a = arr || [];
    return {items: a.slice(0, n), more: Math.max(0, a.length - n)};
  }
  var kvCell = function(label, val, color){
    return `<div style="background:var(--line);border-radius:8px;padding:8px 10px">
      <div style="font-size:calc(11px * var(--fs));color:var(--ink-faint)">${esc(label)}</div>
      <div style="font-size:calc(18px * var(--fs));font-weight:600;color:${color || "var(--ink)"}">${esc(String(val))}</div></div>`;
  };
  var audit = snap.audit || {};
  var st = audit.stats || {};
  var rejected = audit.rejected || [];
  var conflicts = audit.conflicts || [];
  var stripped = snap.crossnameStripped || [];
  var unverified = snap.crossnameUnverified || [];
  var gateFailures = snap.gateFailures || {};
  var facts = snap.facts || {};

  var factChars = Object.keys(facts).map(function(c){
    return `<div style="font-size:calc(12px * var(--fs));padding:2px 0">${esc(c)}：${facts[c].length} 条</div>`;
  }).join("");

  var counts = `<div style="display:grid;grid-template-columns:repeat(3,1fr);gap:8px;margin-bottom:14px">
    ${kvCell("抽取事实", st.extracted || snap.factCount || 0)}
    ${kvCell("入账事实", st.booked || 0, "var(--gold)")}
    ${kvCell("拒收", rejected.length, rejected.length ? "var(--danger)" : "var(--ink)")}
    ${kvCell("裁判调用", st.judgeCalls || 0)}
    ${kvCell("裁判未核", st.judgeUnverified || 0, st.judgeUnverified ? "var(--warn)" : "var(--ink)")}
    ${kvCell("未核排除合成", st.unverifiedExcluded || 0, st.unverifiedExcluded ? "var(--warn)" : "var(--ink)")}
    ${kvCell("跳块", st.skippedChunks || 0, st.skippedChunks ? "var(--warn)" : "var(--ink)")}
    ${kvCell("补抽", st.topupCalls || 0)}
    ${kvCell("冲突标记", st.conflicts || 0)}
    ${kvCell("串名清空", stripped.length, stripped.length ? "var(--danger)" : "var(--ink)")}
  </div>`;

  var rejectedSec = "";
  if(rejected.length){
    var byKind = {};
    rejected.forEach(function(r){ byKind[r.kind] = (byKind[r.kind] || 0) + 1; });
    var kindLine = Object.keys(byKind).map(function(k){ return k + " × " + byKind[k]; }).join("，");
    var rc = capList(rejected, 200);
    rejectedSec = `<div class="card" style="margin-top:12px">
      <div style="font-size:calc(13px * var(--fs));font-weight:600;margin-bottom:6px">🚫 拒收事实 (${rejected.length})</div>
      <div style="font-size:calc(11px * var(--fs));color:var(--ink-faint);margin-bottom:8px">${esc(kindLine)}</div>
      ${rc.items.map(function(r){
        return `<div style="font-size:calc(12px * var(--fs));padding:5px 0;border-bottom:1px solid var(--line)">
          <span style="color:var(--danger)">[${esc(r.kind)}]</span>
          <b>${esc(r.charId || "?")}</b> · ${esc(r.type || "")}
          ${r.chunkId ? " · " + esc(r.chunkId) : ""}
          <div style="color:var(--ink-dim);margin-top:2px">${esc(r.statement || "")}</div>
          ${r.reason ? `<div style="color:var(--ink-faint);font-size:calc(11px * var(--fs));margin-top:1px">原因：${esc(r.reason)}</div>` : ""}
        </div>`;
      }).join("")}
      ${rc.more ? `<div style="font-size:calc(11px * var(--fs));color:var(--ink-faint);margin-top:6px">…另有 ${rc.more} 条未展示</div>` : ""}
    </div>`;
  }

  var arbSec = "";
  var gfNames = Object.keys(gateFailures);
  var conflictLine = conflicts.length ? conflicts.slice(0, 100).map(function(c){
    return `<div style="font-size:calc(12px * var(--fs));padding:4px 0;border-bottom:1px solid var(--line)">
      <b>${esc(c.charId || "?")}</b> · ${esc(c.type || "")}${c.chunkId ? " · " + esc(c.chunkId) : ""}
      <div style="color:var(--ink-dim);margin-top:2px">保留：${esc(c.kept || "")}<br>标记：${esc(c.flagged || "")}</div>
    </div>`;
  }).join("") : "";
  var gfHtml = gfNames.map(function(ch){
    return `<div style="font-size:calc(12px * var(--fs));padding:4px 0;border-bottom:1px solid var(--line)">
      <b>${esc(ch)}</b>：
      ${(gateFailures[ch] || []).slice(0, 20).map(function(g){
        return `${esc(g.kind || "")}${g.field ? "·" + esc(g.field) : ""}${g.reason ? "（" + esc(g.reason) + "）" : ""}`;
      }).join("；")}
    </div>`;
  }).join("");
  if(conflicts.length || gfNames.length){
    arbSec = `<div class="card" style="margin-top:12px">
      <div style="font-size:calc(13px * var(--fs));font-weight:600;margin-bottom:6px">⚖️ 仲裁 / 门禁</div>
      ${conflictLine}
      ${gfHtml}
      ${(conflicts.length > 100) ? `<div style="font-size:calc(11px * var(--fs));color:var(--ink-faint);margin-top:6px">…冲突另有 ${conflicts.length - 100} 条未展示</div>` : ""}
    </div>`;
  }

  var crossSec = "";
  if(stripped.length || unverified.length){
    crossSec = `<div class="card" style="margin-top:12px">
      <div style="font-size:calc(13px * var(--fs));font-weight:600;margin-bottom:6px">🎭 串名处置</div>
      ${stripped.length ? `<div style="font-size:calc(12px * var(--fs));margin-bottom:4px;color:var(--danger)">已清空 ${stripped.length} 个字段：</div>` : ""}
      ${stripped.map(function(s){
        return `<div style="font-size:calc(12px * var(--fs));padding:2px 0">• <b>${esc(s.character)}</b> · ${esc(s.field)}${(s.others && s.others.length) ? "（文中出现：" + esc(s.others.join("、")) + "）" : ""}</div>`;
      }).join("")}
      ${unverified.length ? `<div style="font-size:calc(12px * var(--fs));margin:8px 0 4px;color:var(--warn)">未核实 ${unverified.length} 个字段（裁判失败/未判，已原样保留）：</div>` : ""}
      ${unverified.map(function(s){
        return `<div style="font-size:calc(12px * var(--fs));padding:2px 0">• <b>${esc(s.character)}</b> · ${esc(s.field)}${s.error ? "（" + esc(s.error) + "）" : ""}</div>`;
      }).join("")}
    </div>`;
  }

  var head = `<h2 class="sec">🧾 蒸馏审计</h2>
    <div style="font-size:calc(12px * var(--fs));color:var(--ink-faint);margin-bottom:12px">
      快照时间：${snap.ts ? esc(new Date(snap.ts).toLocaleString()) : "未知"} · ${esc((snap.chars || []).join("、"))}
    </div>`;
  var factSec = `<div class="card" style="margin-top:12px">
    <div style="font-size:calc(13px * var(--fs));font-weight:600;margin-bottom:6px">📑 逐字证据 (${snap.factCount || 0} 条，按角色)</div>
    ${factChars || `<div style="font-size:calc(12px * var(--fs));color:var(--ink-faint)">本轮没有账本事实（可能走了粗蒸/旧链）。</div>`}
  </div>`;
  /* 审计 #10: 字段 -> 事实 seq 映射的覆盖率。映射随快照落盘 (fieldFacts/
   * fieldCoverage), 这里给人看, 卡外可复核。无映射 (旧链/粗蒸) 不出此段。 */
  var fieldCov = snap.fieldCoverage || {};
  var covNames = Object.keys(fieldCov);
  var covSec = "";
  if(covNames.length){
    covSec = `<div class="card" style="margin-top:12px">
      <div style="font-size:calc(13px * var(--fs));font-weight:600;margin-bottom:6px">🔗 字段事实映射</div>
      <div style="font-size:calc(12px * var(--fs));color:var(--ink-dim)">
        ${covNames.map(function(c){
          var v = fieldCov[c] || {};
          var pct = Math.round((v.ratio || 0) * 100);
          return esc(c) + "：" + (v.mapped || 0) + "/" + (v.fields || 0) + " 个字段可追到事实 seq" + (pct ? " (" + pct + "%)" : "");
        }).join("<br>")}
      </div>
    </div>`;
  }
  v.innerHTML = head + counts + factSec + covSec + rejectedSec + arbSec + crossSec + back;
}

var _charStage = "late"; // 当前查看阶段

function renderAnnotated(text){
  // 渲染带四态标注的文本
  if(!text) return "";
  return esc(text).replace(/\[(canon|ref|inference|unknown)(?::([a-z0-9_\-]+))?\]/gi,
    function(m, s, c){
      var label = DISTILL_PROVENANCE.SOURCE_LABEL[s.toLowerCase()] || s;
      var color = DISTILL_PROVENANCE.SOURCE_COLOR[s.toLowerCase()] || "var(--ink-faint)";
      var title = c ? "来源: " + c : label;
      return `<span style="font-size:calc(10px * var(--fs));color:${color};border:1px solid ${color};border-radius:3px;padding:0 4px;margin-left:4px" title="${esc(title)}">${label}</span>`;
    });
}

/* ── 指定重蒸（2026-11-28 用户要求：粒度要细）──────────────────────
 * 角色页可勾选具体字段 + 写不满意的理由重蒸：理由注入提示词压尾，
 * 回来只替换被勾的字段，其余字段保留旧值；也可整人重蒸（全量替换）。 */
function buildRedoGuidance(reason, fields){
  var g = "【重蒸要求】用户对上一版这个人物的档案不满意";
  if(reason) g += "，理由：" + reason;
  g += "。";
  if(fields && fields.length)
    g += "本次重点重做以下字段：" + fields.join("、") + "，请特别针对这些字段逐项修正；其余字段照常提取。";
  g += "修正必须只依据原文证据，不要为了迎合理由而编造原文没有的内容。";
  return g;
}

/* 字段级合并：被勾字段取新值（按 early/mid/late 分层替换后重导顶层），
 * 未勾字段一律保留旧值；新值为空的字段保留旧值，不拿空串覆盖。 */
function mergeRedoneFields(oldFields, newEntry, marked){
  var out = JSON.parse(JSON.stringify(oldFields || {}));
  var nf = (newEntry && newEntry.fields) || {};
  ["early", "mid", "late"].forEach(function(L){
    if(!nf[L]) return;
    if(!out[L]) out[L] = {};
    marked.forEach(function(k){
      if(String(nf[L][k] == null ? "" : nf[L][k]).trim()) out[L][k] = nf[L][k];
    });
  });
  marked.forEach(function(k){
    var v = (out.late && out.late[k]) || (out.mid && out.mid[k]) || (out.early && out.early[k]) || "";
    if(String(v).trim()) out[k] = v;
  });
  return out;
}

function fieldLabel(key){
  try{
    var spec = (typeof DISTILL_CORE !== "undefined" && DISTILL_CORE.FIELD_SPEC) || [];
    for(var i = 0; i < spec.length; i++) if(spec[i][0] === key) return spec[i][1];
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  return "";
}

function renderRedoPanel(pkgId, name){
  S._redo = {pkgId: pkgId, name: name};
  var pkg = DISTILL_PACKAGE.getPackage(pkgId);
  var card = DISTILL_PACKAGE.getCharacterCard(pkgId, name);
  var v = document.getElementById("view");
  var d = (card && card._distill) || {};
  var needText = !(S.chunks && S.chunks.length && pkg && S.fileName === pkg.novel);
  var groups = (typeof DISTILL_PROMPT_FULL !== "undefined" && DISTILL_PROMPT_FULL.groups) || [];
  var fieldRows = "";
  if(card){
    var seen = {};
    var rows = [];
    groups.forEach(function(g){
      (g.fields || []).forEach(function(k){
        if(k === "early" || k === "mid" || k === "late" || seen[k]) return;
        seen[k] = 1;
        var val = String(d[k] == null ? "" : d[k]).trim();
        if(!val) return;
        var lb = fieldLabel(k);
        rows.push(`<label style="display:flex;gap:8px;align-items:flex-start;padding:7px 0;border-bottom:1px solid var(--line)">
          <input type="checkbox" data-redofield="${k}" style="margin-top:3px">
          <span style="flex:1">
            <span style="font-size:calc(13px * var(--fs))">${esc(g.name)} · ${esc(k)}${lb ? ` <span style="color:var(--ink-faint);font-size:calc(11px * var(--fs))">${esc(lb)}</span>` : ""}</span>
            <span style="display:block;font-size:calc(12px * var(--fs));color:var(--ink-dim);margin-top:2px">${esc(val.slice(0, 80) + (val.length > 80 ? "…" : ""))}</span>
          </span></label>`);
      });
    });
    fieldRows = rows.length ? rows.join("") :
      `<div style="font-size:calc(12px * var(--fs));color:var(--ink-faint)">这张卡没有可勾选的字段内容，只能整个角色重蒸。</div>`;
  }
  var topHtml = `<div style="font-size:calc(13px * var(--fs));margin-bottom:8px">${card ? "勾选不满意的字段，只重做这些（其余保留旧值）；一个都不勾 = 整个角色重蒸。" : "这个角色还没有卡，这次会把它蒸出来。"}</div>` +
    (needText ? `<div style="font-size:calc(12px * var(--fs));color:var(--gold);margin-bottom:8px">⚠️ 重蒸要读原文：先回蒸馏页上传《${esc(pkg ? pkg.novel : "")}》的 .txt（只需上传，不用重新发现角色），再回来开始。</div>` : "") +
    (card ? `<div style="max-height:46vh;overflow:auto;margin-bottom:10px">${fieldRows}</div>` : "");
  /* 与本文件其他 render* 同款：HTML 先在 JS 里拼好再整体赋给 innerHTML */
  v.innerHTML = `<h2 class="sec">重蒸 · ${esc(name)}</h2>
    <div class="card">` + topHtml + `
      <div class="field"><label>不满意的理由（会原样告诉 AI，让它针对性修正）</label>
      <textarea id="d_redo_reason" rows="3" style="width:100%" placeholder="例如：性格写得太扁平，没写出他的自卑；背景里把别人的事记到他头上了"></textarea></div>
      <div class="btnrow" style="margin-top:10px">
        <button class="btn" data-dact="openCharacter" data-did="${esc(pkgId)}" data-dname="${escA(name)}">← 返回</button>
        <button class="btn primary" data-dact="startRedo">开始重蒸</button>
      </div>
    </div>`;
}

async function startRedo(){
  var R = S._redo;
  if(!R) return;
  var pkg = DISTILL_PACKAGE.getPackage(R.pkgId);
  if(!pkg){ rpToast("剧本包不存在"); return; }
  if(!(S.chunks && S.chunks.length && S.fileName === pkg.novel)){
    rpToast("先回蒸馏页上传《" + pkg.novel + "》的原文 .txt，再来重蒸（只需上传，不用重新发现）");
    return;
  }
  var c = DISTILL_LLM.cfg();
  if(!c.key || !c.baseUrl){ llmNeedCfg("distill"); return; }
  var marked = [];
  document.querySelectorAll("[data-redofield]").forEach(function(cb){
    if(cb.checked) marked.push(cb.getAttribute("data-redofield"));
  });
  var reasonEl = document.getElementById("d_redo_reason");
  var reason = reasonEl ? String(reasonEl.value || "").trim().slice(0, 500) : "";
  var oldCard = DISTILL_PACKAGE.getCharacterCard(R.pkgId, R.name);
  var fieldMode = !!(oldCard && marked.length);
  var aliasMap = {};
  try{
    var ci = JSON.parse(localStorage.getItem("nd_distill_ckpt_idx") || "{}");
    if(ci[R.pkgId]){
      var mainCkpt = JSON.parse(ckptStoreGet(ci[R.pkgId]) || "{}");
      if(mainCkpt.aliasMap) aliasMap = mainCkpt.aliasMap;
    }
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  var depth = (readSession(R.pkgId) || {}).depth || (S.depth || "full");
  var ckptKey = "nd_distill_ckpt_" + ckptFingerprint(pkg.novel, [R.name], depth);
  registerCkptKey(R.pkgId, ckptKey);
  var ckpt = {};
  try{ ckpt = JSON.parse(ckptStoreGet(ckptKey) || "{}"); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  /* 本人旧断点清掉，强制整条链按新要求重跑；别名表沿用主断点的。
   * 账本内核的抽取断点是 "ledger|<chunkId>" (按块存, 键里没有角色名),
   * 只按 "|角色名" 后缀清会全部漏掉, 重蒸会整轮命中旧事实 (审计发现 #15)。 */
  Object.keys(ckpt).forEach(function(k){
    if(k.endsWith("|" + R.name) || k.indexOf("ledger|") === 0) delete ckpt[k];
  });
  if(!ckpt.aliasMap && Object.keys(aliasMap).length) ckpt.aliasMap = aliasMap;

  if(RUNS[R.pkgId]){ rpToast("这个剧本包正在蒸馏中，等它跑完再来重蒸"); return; }
  S.pkg = pkg;
  /* 重蒸也注册成一个 run: 与整本蒸馏同包互斥, 与别的包并行不悖。 */
  var run = {
    pkgId: R.pkgId, novel: pkg.novel, fileName: pkg.novel, chunks: S.chunks,
    depth: depth, chars: [R.name], paused: false, aborted: false,
    stageState: "", lastProg: null, startedAt: Date.now(),
    arbAccum: DISTILL_PACKAGE.getData(R.pkgId, "arbitration") || {},
    doneChars: [], saveCkpt: null, kind: "redo"
  };
  run.ac = (typeof AbortController !== "undefined") ? new AbortController() : null;
  RUNS[run.pkgId] = run; syncRunning();
  S.viewPkgId = run.pkgId;
  S.step = 4; render();
  run.stageState = `<div style="font-size:calc(13px * var(--fs));padding:4px 0;color:var(--gold)">◉ 重蒸 ${esc(R.name)}${fieldMode ? "（字段：" + marked.map(esc).join("、") + "）" : "（整个角色）"}</div>`;
  restoreStages();
  function prog(msg, pct){
    run.lastMsg = msg;
    run.lastPct = pct || 0;
    _renderRunProg(run);
    paintProg(run);
  }
  if(window.DISTILL_LLM && DISTILL_LLM.resetRun) DISTILL_LLM.resetRun();
  if(window.DISTILL_LLM && DISTILL_LLM.setNoticeHook) DISTILL_LLM.setNoticeHook(function(m){ prog("[模型] " + m, run.lastProg ? run.lastProg.pct : 0); });
  function endRun(){ delete RUNS[run.pkgId]; syncRunning(); }
  try{
    var profiles = await DISTILL_CORE.distillNovel(S.chunks, [R.name], {
      checkpoint: ckpt,
      aliasMap: aliasMap,
      guidance: buildRedoGuidance(reason, fieldMode ? marked : null),
      shouldPause: function(){ return run.paused; },
      shouldAbort: function(){ return !!run.aborted; },
      abortSignal: run.ac ? run.ac.signal : undefined,
      onProgress: function(d2, t2, m2){ prog("[重蒸] " + m2, t2 ? d2 / t2 * 100 : 0); },
      onCheckpoint: function(){ ckptStoreSet(ckptKey, JSON.stringify(ckpt)); }
    });
    ckptStoreSet(ckptKey, JSON.stringify(ckpt));
    var entry = profiles[R.name];
    endRun();
    if(!entry){
      uiMessage("重蒸无产出", "重蒸没有产出可用内容（可能被门禁全拦或出场不足），原卡未动。");
      openCharacter(R.pkgId, R.name);
      return;
    }
    /* 模式标记落盘 (审计发现 #14): 重蒸走的是全套精蒸链, 成功后包 meta 的
     * 档位必须同步成 full; 此前不写, 粗蒸角色重蒸完仍挂「粗蒸」标和补蒸入口。
     * 与主流程 writeRunModes / 补蒸 setPkgCharMode 同一事实源, 只在落卡成功后写。 */
    if(fieldMode){
      var merged = mergeRedoneFields(oldCard._distill || {}, entry, marked);
      var anyNew = marked.some(function(k){ return String(merged[k] || "") !== String((oldCard._distill || {})[k] || ""); });
      var newCard = {
        name: R.name,
        description: merged.core_identity || "",
        personality: merged.core_traits || "",
        first_mes: oldCard.first_mes || "",
        _distill: merged
      };
      /* 字段级重蒸直接写卡, 覆盖前先把旧卡留底 (审计发现 #4) */
      backupCharCard(R.pkgId, R.name);
      DISTILL_PACKAGE.saveCharacterCard(R.pkgId, R.name, newCard);
      setPkgCharMode(R.pkgId, R.name,
        (profiles.distillModes && profiles.distillModes[R.name]) || "full");
      saveArbFor(run, R.name, entry);
      openCharacter(R.pkgId, R.name);
      if(typeof rpToast === "function") rpToast(anyNew ? "已按你的理由重蒸所选字段" : "重蒸完成，所选字段内容没有变化");
    }else{
      if(saveCardFor(R.pkgId, R.name, entry)){
        setPkgCharMode(R.pkgId, R.name,
          (profiles.distillModes && profiles.distillModes[R.name]) || "full");
        saveArbFor(run, R.name, entry);
        openCharacter(R.pkgId, R.name);
        if(typeof rpToast === "function") rpToast("已重蒸 " + R.name);
      }else{
        rpToast("重蒸产出的字段全空（被门禁拦下），原卡未动。");
        openCharacter(R.pkgId, R.name);
      }
    }
  }catch(e){
    endRun();
    rpToast("重蒸出错：" + ((e && e.message) || e) + "（原卡未动）");
    openCharacter(R.pkgId, R.name);
  }
}

/* ── 精蒸补蒸 / 手动精细蒸馏（2026-12-03 分级蒸馏；2026-12-22 兼容骨架/群像单人精蒸）──
 * 粗蒸（batch 18 字段）或骨架/群像（无独立卡）角色单独执行单人全套精蒸（full）：
 * 以 [该角色] + charModes:{该角色:"full"} 跑一轮单人全链，绕过自动 3 人精蒸上限。
 * 有旧卡时先存进包内 char_backups 分区留底；成功后写卡、档位改 full、记 manualFine:true，
 * 骨架/群像角色同时补齐 meta.characters、tier 升 lead、移除 cast 薄卡；失败/中止原样不动。 */
async function startUpgrade(pkgId, name, opts){
  opts = opts || {};
  var pkg = DISTILL_PACKAGE.getPackage(pkgId);
  if(!pkg){ rpToast("剧本包不存在"); return {ok: false, reason: "剧本包不存在"}; }
  var oldCard = DISTILL_PACKAGE.getCharacterCard(pkgId, name);
  var isSkeletonOrCast = !oldCard;
  if(isSkeletonOrCast){
    var inMeta = (pkg.characters || []).some(function(c){ return c && c.name === name; });
    var inCast = (DISTILL_PACKAGE.getCast(pkgId).members || []).some(function(m){ return m && m.name === name; });
    if(!inMeta && !inCast){
      rpToast("剧本包里找不到角色「" + name + "」");
      return {ok: false, reason: "剧本包里找不到角色「" + name + "」"};
    }
  }else if(getPkgCharMode(pkg, name) !== "batch"){
    rpToast(name + " 已经是精蒸档了，不用补蒸"); return {ok: false, reason: name + " 已经是精蒸档了，不用补蒸"};
  }
  if(RUNS[pkgId]){ rpToast("这个剧本包正在蒸馏中，等它跑完再来补蒸"); return {ok: false, reason: "这个剧本包正在蒸馏中，等它跑完再来补蒸"}; }
  if(!(S.chunks && S.chunks.length && sameBookName(S.fileName, pkg.novel))){
    var needTxt = "补蒸要读原文：先回蒸馏页上传《" + pkg.novel + "》的 .txt（只需上传，不用重新发现角色），再回来开始。";
    rpToast(needTxt);
    return {ok: false, reason: needTxt};
  }
  var c = DISTILL_LLM.cfg();
  if(!c.key || !c.baseUrl){ llmNeedCfg("distill"); return {ok: false, reason: "缺少蒸馏模型配置，请先在设置里配置"}; }
  var cfTitle = isSkeletonOrCast ? "精细蒸馏" : "精蒸补蒸";
  var cfMsg = isSkeletonOrCast
    ? ("给 " + esc(name) + " 执行单人精细蒸馏？<br><br>将单独为 TA 走一遍全套精蒸（逐块细读、全字段），不受自动 3 人精蒸上限拦截。<br>完成后生成完整角色卡并升为重点角色。")
    : ("给 " + esc(name) + " 精蒸补蒸？<br><br>会单独为他走一遍全套精蒸（逐块细读、全字段），耗时和模型调用都比粗蒸多不少。<br>完成后新档案替换现在的粗蒸档，旧档会留底备份，不会丢。");
  if(!(await uiConfirm(cfTitle, cfMsg, isSkeletonOrCast ? "开始精蒸" : "开始补蒸")))
    return {ok: false, reason: "用户取消了补蒸确认"};

  /* 旧档留底：仅已有旧卡时存备份，跑挂了旧卡本身也不会被动 */
  if(oldCard){
    try{
      var backups = dict(DISTILL_PACKAGE.getData(pkgId, "char_backups"));
      backups[name] = {card: oldCard, mode: "batch", ts: Date.now()};
      DISTILL_PACKAGE.saveData(pkgId, "char_backups", backups);
    }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  }

  var aliasMap = {};
  try{
    var ci = JSON.parse(localStorage.getItem("nd_distill_ckpt_idx") || "{}");
    if(ci[pkgId]){
      var mainCkpt = JSON.parse(ckptStoreGet(ci[pkgId]) || "{}");
      if(mainCkpt.aliasMap) aliasMap = mainCkpt.aliasMap;
    }
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  var depth = (readSession(pkgId) || {}).depth || (S.depth || "full");
  var ckptKey = "nd_distill_ckpt_" + ckptFingerprint(pkg.novel, [name], depth);
  registerCkptKey(pkgId, ckptKey);
  var ckpt = {};
  try{ ckpt = JSON.parse(ckptStoreGet(ckptKey) || "{}"); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  /* 本人旧断点清掉，强制整条精蒸链重跑（尤其防粗蒸 restore 条目被当精蒸收）；
   * 账本抽取断点是 "ledger|<chunkId>" (按块存, 键里没有角色名), 只按
   * "|角色名" 后缀清会全部漏掉 (审计发现 #15); 别名表沿用主断点的。 */
  Object.keys(ckpt).forEach(function(k){
    if(k.endsWith("|" + name) || k.indexOf("ledger|") === 0) delete ckpt[k];
  });
  if(!ckpt.aliasMap && Object.keys(aliasMap).length) ckpt.aliasMap = aliasMap;

  S.pkg = pkg;
  /* 与重蒸同制：注册成 run，与整本蒸馏同包互斥，进度走现行双写 UI */
  var modes = dict(null); modes[name] = "full";
  var run = {
    pkgId: pkgId, novel: pkg.novel, fileName: pkg.novel, chunks: S.chunks,
    depth: depth, chars: [name], paused: false, aborted: false,
    stageState: "", lastProg: null, startedAt: Date.now(),
    arbAccum: DISTILL_PACKAGE.getData(pkgId, "arbitration") || {},
    doneChars: [], saveCkpt: null, kind: "upgrade"
  };
  run.ac = (typeof AbortController !== "undefined") ? new AbortController() : null;
  RUNS[pkgId] = run; syncRunning();
  S.viewPkgId = pkgId;
  S.step = 4; render();
  run.stageState = `<div style="font-size:calc(13px * var(--fs));padding:4px 0;color:var(--gold)">◉ ${isSkeletonOrCast ? "精细蒸馏" : "精蒸补蒸"} ${esc(name)}（${isSkeletonOrCast ? "骨架/群像 → 精蒸" : "粗蒸 → 精蒸"}）</div>`;
  restoreStages();
  function prog(msg, pct){
    run.lastMsg = msg;
    run.lastPct = pct || 0;
    _renderRunProg(run);
    paintProg(run);
  }
  if(window.DISTILL_LLM && DISTILL_LLM.resetRun) DISTILL_LLM.resetRun();
  if(window.DISTILL_LLM && DISTILL_LLM.setNoticeHook) DISTILL_LLM.setNoticeHook(function(m){ prog("[模型] " + m, run.lastProg ? run.lastProg.pct : 0); });
  function endRun(){ delete RUNS[pkgId]; syncRunning(); }
  try{
    var profiles = await DISTILL_CORE.distillNovel(S.chunks, [name], {
      checkpoint: ckpt,
      aliasMap: aliasMap,
      charModes: modes,
      shouldPause: function(){ return run.paused; },
      shouldAbort: function(){ return !!run.aborted; },
      abortSignal: run.ac ? run.ac.signal : undefined,
      onProgress: function(d2, t2, m2){ prog((isSkeletonOrCast ? "[精细蒸馏] " : "[精蒸补蒸] ") + m2, t2 ? d2 / t2 * 100 : 0); },
      onCheckpoint: function(){ ckptStoreSet(ckptKey, JSON.stringify(ckpt)); }
    });
    ckptStoreSet(ckptKey, JSON.stringify(ckpt));
    var entry = profiles && profiles[name];
    endRun();
    if(run.aborted){
      rpToast("补蒸已中止，" + name + " 的原档未动。");
      openCharacter(pkgId, name);
      return {ok: false, aborted: true, reason: "补蒸已中止"};
    }
    /* 已有旧卡在开跑前已显式留底, 这里二次落卡跳过备份, 避免覆盖真正的开跑前快照。 */
    if(!entry || !_saveCardFor(pkgId, name, entry, !!oldCard)){
      uiMessage("补蒸无产出", "补蒸没有产出可用内容（可能被门禁全拦或出场不足），原档未动。");
      openCharacter(pkgId, name);
      return {ok: false, reason: "补蒸没有产出可用内容"};
    }
    saveArbFor(run, name, entry);
    /* 标记改精蒸并记录手动精蒸 manualFine:true（绕过自动上限 3） */
    setPkgCharMode(pkgId, name,
      (profiles.distillModes && profiles.distillModes[name]) || "full");
    ensurePkgCharacter(pkgId, name);
    setPkgManualFine(pkgId, name, true);
    var curPkg = DISTILL_PACKAGE.getPackage(pkgId) || pkg;
    if(!opts.fromFlow && (isSkeletonOrCast || pkgCharTier(curPkg, name) === "supporting")){
      DISTILL_PACKAGE.setCharTier(pkgId, name, "lead");
      logTierChange(pkgId, name, "supporting", "lead", "manual_fine");
      removeCastMember(pkgId, name);
    }
    openCharacter(pkgId, name);
    if(typeof rpToast === "function") rpToast(isSkeletonOrCast ? (name + " 已完成精细蒸馏并升为重点角色") : (name + " 已升级为精蒸（旧档已留底）"));
    return {ok: true, runId: pkgId, name: name, manualFine: true, tier: "lead"};
  }catch(e){
    endRun();
    if(run.aborted || (e && e.message === "__aborted__")){
      rpToast("补蒸已中止，" + name + " 的原档未动。");
      openCharacter(pkgId, name);
      return {ok: false, aborted: true, reason: "补蒸已中止"};
    }
    var errMsg = "补蒸出错：" + ((e && e.message) || e) + "（原档未动）";
    rpToast(errMsg);
    openCharacter(pkgId, name);
    return {ok: false, reason: errMsg};
  }
}

function openCharacter(pkgId, name, stage){
  stage = stage || _charStage;
  _charStage = stage;
  var card = DISTILL_PACKAGE.getCharacterCard(pkgId, name);
  var v = document.getElementById("view");
  if(!card){
    /* 配角没有独立卡: 角色页展示 cast 摘要 + 升为重点入口 (S5) */
    var cast = DISTILL_PACKAGE.getCast(pkgId);
    var cm = null;
    (cast.members || []).forEach(function(m){ if(m && m.name === name) cm = m; });
    if(cm){
      var cmHtml = `<h2 class="sec">${esc(name)} <span class="dm-badge">剧本群像</span></h2>
        <div class="card">
          ${cm.brief ? `<div class="kvline"><b>身份</b>：${esc(cm.brief)}</div>` : ""}
          ${cm.voice ? `<div class="kvline"><b>说话</b>：${esc(cm.voice)}</div>` : ""}
          ${cm.traits ? `<div class="kvline"><b>性格</b>：${esc(cm.traits)}</div>` : ""}
          ${cm.redline ? `<div class="kvline"><b>红线</b>：${esc(cm.redline)}</div>` : ""}
          ${(Array.isArray(cm.lines) && cm.lines.length) ? `<div class="kvline"><b>台词</b>：${esc(cm.lines.join(" / "))}</div>` : ""}
        </div>
        <div class="btnrow" style="margin-top:12px">
          <button class="btn" data-dact="openPackage" data-did="${escA(pkgId)}">← 返回</button>
          <button class="btn" data-dact="openRedo" data-did="${escA(pkgId)}" data-dname="${escA(name)}">按理由重蒸</button>
          <button class="btn primary" data-dact="promoteChar" data-did="${escA(pkgId)}" data-dname="${escA(name)}">⬆ 精细蒸馏</button>
        </div>`;
      v.innerHTML = cmHtml;
      return;
    }
    v.innerHTML = `<div class="empty">角色卡未生成（骨架/候选角色，尚未精细蒸馏或被门禁拦下）</div>
    <div class="btnrow"><button class="btn" data-dact="openPackage" data-did="${escA(pkgId)}">← 返回</button>
    <button class="btn" data-dact="openRedo" data-did="${escA(pkgId)}" data-dname="${escA(name)}">按理由重蒸</button>
    <button class="btn primary" data-dact="promoteChar" data-did="${escA(pkgId)}" data-dname="${escA(name)}">⬆ 精细蒸馏</button></div>`;
    return;
  }
  var d = card._distill || {};
  // 按阶段取 (防剧透: early 只看 early, mid 看 early+mid, late 全看)
  var stageData = d[stage] || {};
  if(stage === "mid"){
    /* 合并时必须跳过空值: mergeProfiles 会给每个字段都建键，缺失字段是空串，
     * 直接 Object.assign({}, d.early, d.mid) 会让空串反向覆盖掉 early 的值。 */
    stageData = {};
    var eLayer = d.early || {}, mLayer = d.mid || {};
    Object.keys(eLayer).forEach(function(k){ stageData[k] = eLayer[k]; });
    Object.keys(mLayer).forEach(function(k){
      if(String(mLayer[k] == null ? "" : mLayer[k]).trim()) stageData[k] = mLayer[k];
    });
  }
  if(stage === "late") stageData = d; // 顶层为全量

  var prov = DISTILL_PACKAGE.getData(pkgId, "provenance");
  var provStats = prov ? DISTILL_PROVENANCE.stats(prov) : null;
  var charPkg = DISTILL_PACKAGE.getPackage(pkgId);
  var isBatchChar = getPkgCharMode(charPkg, name) === "batch";
  var isSupChar = pkgCharTier(charPkg, name) === "supporting";
  var isClassicChar = (typeof ND_CLASSICS !== "undefined" && ND_CLASSICS.isClassic(pkgId, name));
  /* 有旧卡备份才出「恢复上一版」入口 (审计发现 #13: char_backups 此前只写不读) */
  var _backups = DISTILL_PACKAGE.getData(pkgId, "char_backups") || {};
  var hasBackup = !!(_backups[name] && _backups[name].card);

  v.innerHTML = `<h2 class="sec dpkg-h1">${esc(name)}${modeBadgeHtml(charPkg, name, true)}</h2>
    <div class="dpkg-seg" role="tablist" aria-label="角色成长阶段">
      ${["early","mid","late"].map(function(s){
        var label = s === "early" ? "前期" : s === "mid" ? "中期" : "后期";
        var on = s === stage;
        return `<button type="button" class="dpkg-seg-b${on ? " on" : ""}" role="tab" aria-selected="${on ? "true" : "false"}" data-dact="openCharacter" data-did="${escA(pkgId)}" data-dname="${escA(name)}" data-dstage="${s}">${label}</button>`;
      }).join("")}
    </div>
    <div style="font-size:calc(12px * var(--fs));color:var(--ink-faint);margin-bottom:8px">当前查看: ${stage === "early" ? "前期 (防剧透)" : stage === "mid" ? "中期" : "后期 (全量)"}</div>
    <div class="btnrow" style="margin-bottom:10px">${(isSupChar && !isClassicChar) ? `<button class="btn" disabled title="配角不能收录，先升为重点">☆ 经典收录（先升重点）</button>` : `<button class="btn" data-dact="toggleClassic" data-dfrom="char" data-did="${esc(pkgId)}" data-dname="${escA(name)}">${classicCharLabel(pkgId, name)}</button>`}${(typeof ND_CLASSICS !== "undefined" && ND_CLASSICS.isClassic(pkgId, name)) ? `<button class="btn" data-dact="setAssistant" data-did="${esc(pkgId)}" data-dname="${escA(name)}">${assistantBtnLabel(pkgId, name)}</button>` : ""}<button class="btn" data-dact="openRedo" data-did="${esc(pkgId)}" data-dname="${escA(name)}">↻ 重蒸这个角色（可按字段 + 写理由）</button>${isBatchChar ? `<button class="btn" data-dact="upgradeChar" data-did="${esc(pkgId)}" data-dname="${escA(name)}">⬆ 精蒸补蒸（升级为全套精蒸）</button>` : ""}${hasBackup ? `<button class="btn" data-dact="restoreBackup" data-did="${esc(pkgId)}" data-dname="${escA(name)}">↩ 恢复上一版</button>` : ""}<span id="d_tier_btn"></span></div>
    <div class="card">
      ${stageData.core_identity ? `<div class="kvline"><b>身份</b>：${renderAnnotated(stageData.core_identity)}</div>` : ""}
      ${stageData.brief_intro ? `<div class="kvline"><b>简介</b>：${renderAnnotated(stageData.brief_intro)}</div>` : ""}
      ${stageData.core_traits ? `<div class="kvline"><b>性格</b>：${renderAnnotated(stageData.core_traits)}</div>` : ""}
      ${stageData.speech_style ? `<div class="kvline"><b>说话</b>：${renderAnnotated(stageData.speech_style)}</div>` : ""}
      ${stageData.soul_goal ? `<div class="kvline"><b>追求</b>：${renderAnnotated(stageData.soul_goal)}</div>` : ""}
      ${stageData.background ? `<div class="kvline"><b>背景</b>：${renderAnnotated(stageData.background)}</div>` : ""}
      ${stageData.key_bonds ? `<div class="kvline"><b>关系</b>：${renderAnnotated(stageData.key_bonds)}</div>` : ""}
      ${(stageData.age || stageData.gender || stageData.height) ? `<div class="kvline"><b>人口</b>：${esc([stageData.age, stageData.gender, stageData.height].filter(Boolean).join(" · "))}</div>` : ""}
      ${(stageData.likes || stageData.dislikes) ? `<div class="kvline"><b>好恶</b>：${stageData.likes ? "喜 " + renderAnnotated(stageData.likes) : ""}${stageData.dislikes ? " / 厌 " + renderAnnotated(stageData.dislikes) : ""}</div>` : ""}
      ${(stageData.interests || stageData.fears) ? `<div class="kvline"><b>心理</b>：${stageData.interests ? "趣 " + renderAnnotated(stageData.interests) : ""}${stageData.fears ? " / 惧 " + renderAnnotated(stageData.fears) : ""}</div>` : ""}
      ${/* P2: 外在集群行。新口径(18 字段)的包才有这些键; 旧包没有, 条件渲染自然跳过。
            分阶段数据(d.early/mid/late)在此按当前查看阶段取, 与上面各行同一口径。 */
        (stageData.appearance_feature || stageData.visual_identity) ? `<div class="kvline"><b>外貌</b>：${renderAnnotated(stageData.appearance_feature || stageData.visual_identity)}</div>` : ""}
      ${(stageData.physical_marks || stageData.voice_dressing || stageData.signature_items) ? `<div class="kvline"><b>印记装束</b>：${[stageData.physical_marks ? "印记 " + renderAnnotated(stageData.physical_marks) : "", stageData.voice_dressing ? "装着 " + renderAnnotated(stageData.voice_dressing) : "", stageData.signature_items ? "随身 " + renderAnnotated(stageData.signature_items) : ""].filter(Boolean).join("；")}</div>` : ""}
      ${(stageData.habit_action || stageData.carry_style) ? `<div class="kvline"><b>举止</b>：${[stageData.habit_action ? "习惯动作 " + renderAnnotated(stageData.habit_action) : "", stageData.carry_style ? "风度 " + renderAnnotated(stageData.carry_style) : ""].filter(Boolean).join("；")}</div>` : ""}
      ${(stageData.others_impression || stageData.reputation || stageData.action_pattern) ? `<div class="kvline"><b>他人视角</b>：${[stageData.reputation ? "口碑 " + renderAnnotated(stageData.reputation) : "", stageData.others_impression ? "印象 " + renderAnnotated(stageData.others_impression) : "", stageData.action_pattern ? "行事 " + renderAnnotated(stageData.action_pattern) : ""].filter(Boolean).join("；")}</div>` : ""}
    </div>
    ${provStats ? `<div class="card" style="margin-top:12px">
      <div style="font-size:calc(13px * var(--fs));font-weight:600;margin-bottom:8px">出处统计</div>
      <div style="font-size:calc(12px * var(--fs))">
        <span style="color:${DISTILL_PROVENANCE.SOURCE_COLOR.canon}">●</span> 原文实证 ${provStats.canon || 0}
        <span style="color:${DISTILL_PROVENANCE.SOURCE_COLOR.ref};margin-left:8px">●</span> 间接旁证 ${provStats.ref || 0}
        <span style="color:${DISTILL_PROVENANCE.SOURCE_COLOR.inference};margin-left:8px">●</span> 合理推断 ${provStats.inference || 0}
      </div>
      <button class="btn" style="margin-top:8px" data-dact="showProvenance" data-did="${escA(pkgId)}" data-dname="${escA(name)}">查看出处索引</button>
    </div>` : ""}
    ${function(){
      var openings = [];
      try{
        var all = DISTILL_PACKAGE.getData(pkgId, "openings") || {};
        openings = all[name] || [];
      }catch(e){ console.warn('[fusheng]', e && e.message || e); }
      if(!openings.length) return "";
      return `<div class="card" style="margin-top:12px">
        <div style="font-size:calc(13px * var(--fs));font-weight:600;margin-bottom:8px">${typeof icon==="function"?icon("chat",14)+" ":""}开场白 (${openings.length})</div>
        ${openings.map(function(o, i){
          return `<div style="font-size:calc(12px * var(--fs));padding:6px 0;border-bottom:1px solid var(--line)">
            <div style="color:var(--gold);font-size:calc(11px * var(--fs))">${esc(o.situation || ("开场" + (i+1)))}</div>
            <div style="margin-top:2px">${esc(o.text.slice(0, 120))}${o.text.length > 120 ? "..." : ""}</div>
          </div>`;
        }).join("")}
        <button class="btn" style="margin-top:8px" data-dact="regenOpenings" data-did="${escA(pkgId)}" data-dname="${escA(name)}">${typeof icon==="function"?icon("repeat",14)+" ":""}重新生成</button>
      </div>`;
    }()}
    <div class="card" style="margin-top:12px">
      <div style="font-size:calc(13px * var(--fs));font-weight:600;margin-bottom:8px">${typeof icon==="function"?icon("settings",14)+" ":""}性格微调 (Tavo)</div>
      ${["rigor", "breadth", "style"].map(function(axis){
        var labels = {rigor: ["严谨", "想象"], breadth: ["单一", "多面"], style: ["固定", "多变"]};
        var val = 50;
        try{
          var prefs = JSON.parse(localStorage.getItem("distill_axis_" + pkgId + "_" + name) || "{}");
          val = prefs[axis] != null ? prefs[axis] : 50;
        }catch(e){ console.warn('[fusheng]', e && e.message || e); }
        return `<div style="margin-bottom:8px">
          <div style="font-size:calc(12px * var(--fs));display:flex;justify-content:space-between">
            <span>${labels[axis][0]}</span><span>${labels[axis][1]}</span>
          </div>
          <input type="range" min="0" max="100" value="${val}" data-axis="${axis}" data-pkg="${escA(pkgId)}" data-name="${esc(name)}"
            oninput="this.style.setProperty('--range-pct',this.value+'%')" onchange="DISTILL_UI.setAxis(this)" style="width:100%;--range-pct:${val}%">
        </div>`;
      }).join("")}
    </div>
    <div class="btnrow" style="margin-top:12px">
      <button class="btn" onclick="DISTILL_UI.showHome()">← 返回</button>
      <button class="btn" data-dact="requestChange" data-did="${escA(pkgId)}" data-dname="${escA(name)}">${typeof icon==="function"?icon("edit",14)+" ":""}改动</button>
      <button class="btn" data-dact="polishCard" data-did="${escA(pkgId)}" data-dname="${escA(name)}">${typeof icon==="function"?icon("sparkles",14)+" ":""}去AI腔</button>
      <button class="btn" data-dact="playground" data-did="${escA(pkgId)}" data-dname="${escA(name)}">${typeof icon==="function"?icon("play",14)+" ":""}试玩</button>
      <button class="btn" data-dact="dynamicGreeting" data-did="${escA(pkgId)}" data-dname="${escA(name)}">${typeof icon==="function"?icon("sparkles",14)+" ":""}动态开场</button>
      <button class="btn primary" data-dact="chat" data-did="${escA(pkgId)}" data-dname="${escA(name)}">开聊</button>
    </div>`;
  /* 收纳层级按钮: 重点可降级, 配角可升级 (S5)。单独填充, 避免在模板里做条件分支 */
  try{
    var tierBtn = document.getElementById("d_tier_btn");
    if(tierBtn){
      tierBtn.innerHTML = isSupChar
        ? `<button class="btn" data-dact="promoteChar" data-did="${escA(pkgId)}" data-dname="${escA(name)}">⬆ 精细蒸馏</button>`
        : `<button class="btn" data-dact="demoteChar" data-did="${escA(pkgId)}" data-dname="${escA(name)}">↓ 降为配角</button>`;
    }
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
}

function showProvenance(pkgId, name){
  var prov = DISTILL_PACKAGE.getData(pkgId, "provenance");
  var v = document.getElementById("view");
  if(!prov){
    v.innerHTML = `<div class="empty">暂无出处索引</div>`;
    return;
  }
  var facts = prov.facts.filter(function(f){ return !name || f.character === name; });
  /* 每条事实在「本角色事实列表」中的下标：编辑/删除按钮要用。
   * 原来对每一行都做一次 prov.facts.filter + indexOf → O(n²)（800 条事实约 64 万次遍历，
   * 手机上滚动时可见卡顿）。这里先建一次索引。 */
  var posByChar = {};
  prov.facts.forEach(function(f){
    var arr = posByChar[f.character] || (posByChar[f.character] = []);
    arr.push(f);
  });
  var posMap = (typeof Map === "function") ? new Map() : null;
  if(posMap){
    Object.keys(posByChar).forEach(function(c){
      posByChar[c].forEach(function(f, i){ posMap.set(f, i); });
    });
  }
  function factIndex(f){
    if(posMap) return posMap.get(f);
    return posByChar[f.character].indexOf(f);
  }
  var libStats = (typeof DISTILL_LIBRARY !== "undefined") ? DISTILL_LIBRARY.stats(pkgId) : null;
  v.innerHTML = `<h2 class="sec">📚 资料库 ${name ? "· " + esc(name) : ""}
    ${name ? `<button class="btn" style="font-size:calc(12px * var(--fs));margin-left:8px" data-dact="autoExtractFacts" data-did="${escA(pkgId)}" data-dname="${escA(name)}">⚡ 自动抽取</button>` : ""}</h2>
    <div style="font-size:calc(12px * var(--fs));color:var(--ink-faint);margin-bottom:12px">
      ${facts.length} 条事实${libStats && libStats.edited ? " · " + libStats.edited + " 条已编辑" : ""}
    </div>
    <div style="font-size:calc(11px * var(--fs));color:var(--ink-faint);background:var(--line);border-radius:6px;padding:8px;margin-bottom:12px">
      ℹ️ 引用核验只能证明原句在原文存在，不能证明结论正确。请结合上下文判断。
    </div>
    ${facts.map(function(f, i){
      var color = DISTILL_PROVENANCE.SOURCE_COLOR[f.source] || "var(--ink-faint)";
      var label = DISTILL_PROVENANCE.SOURCE_LABEL[f.source] || f.source;
      // 找到该角色事实列表中的 index
      var fidx = factIndex(f);
      return `<div class="card" style="padding:10px;margin-bottom:8px">
        <div style="font-size:calc(12px * var(--fs))"><b>${esc(f.field)}</b>:
          <span style="color:${color};font-size:calc(11px * var(--fs));margin-left:6px">${esc(label)}${f.chunk_id ? " · " + esc(f.chunk_id) : ""}${f.edited ? " · ✏️已编辑" : ""}</span>
          ${name ? `<span style="float:right">
            <a href="javascript:void(0)" data-dact="editFact" data-did="${escA(pkgId)}" data-dname="${escA(f.character)}" data-didx="${fidx}" style="font-size:calc(11px * var(--fs));color:var(--gold)">编辑</a>
            <a href="javascript:void(0)" data-dact="deleteFact" data-did="${escA(pkgId)}" data-dname="${escA(f.character)}" data-didx="${fidx}" style="font-size:calc(11px * var(--fs));color:var(--danger);margin-left:8px">删除</a>
          </span>` : ""}
        </div>
        <div style="font-size:calc(13px * var(--fs));margin-top:4px">${esc(f.value)}</div>
      </div>`;
    }).join("")}
    <div class="btnrow" style="margin-top:12px">
      <button class="btn" data-dact="openCharacter" data-did="${escA(pkgId)}" data-dname="${escA(name || "")}">← 返回</button>
      ${name ? `<button class="btn" data-dact="addFact" data-did="${escA(pkgId)}" data-dname="${escA(name)}">+ 新增事实</button>
      <button class="btn primary" data-dact="recompileCard" data-did="${escA(pkgId)}" data-dname="${escA(name)}">🔄 重新编译角色卡</button>` : ""}
    </div>`;
}

// 改动单 UI
var _pendingChange = null;

async function requestChange(pkgId, name){
  var v = document.getElementById("view");
  v.innerHTML = `<h2 class="sec">✏️ 申请改动 · ${esc(name)}</h2>
    <div class="card">
      <div style="font-size:calc(13px * var(--fs));margin-bottom:8px">一句话描述你想怎么改：</div>
      <textarea id="d_change_req" rows="3" style="width:100%;font-size:calc(14px * var(--fs));padding:8px;border:1px solid var(--line);border-radius:6px" placeholder="例如：把她改得更活泼一点，少一点忧郁"></textarea>
      <div class="btnrow" style="margin-top:12px">
        <button class="btn" data-dact="openCharacter" data-did="${escA(pkgId)}" data-dname="${escA(name)}">取消</button>
        <button class="btn primary" id="d_change_go">分析影响 →</button>
      </div>
      <div id="d_change_msg" style="font-size:calc(12px * var(--fs));margin-top:8px;color:var(--ink-faint)"></div>
    </div>`;
  document.getElementById("d_change_go").onclick = async function(){
    var req = document.getElementById("d_change_req").value.trim();
    if(!req){ rpToast("请先描述改动"); return; }
    var msg = document.getElementById("d_change_msg");
    msg.textContent = "AI 分析中...";
    try{
      var result = await DISTILL_CHANGE.proposeChange(pkgId, name, req, function(m){ msg.textContent = m; });
      _pendingChange = {pkgId: pkgId, name: name, result: result};
      showChangeImpacts();
    }catch(e){
      msg.textContent = "失败: " + e.message;
    }
  };
}

/* 审计问题一键转改动单：读包内存档的审计结果（auditor 落盘的 audits 数据，
 * 此前只有写没有读），组句走 proposeChange 生成提案，复用改动单确认/应用流程。 */
async function auditFix(pkgId, name, idx){
  var audits = DISTILL_PACKAGE.getData(pkgId, "audits") || {};
  var rec = audits[name];
  var iss = rec && rec.issues && rec.issues[idx];
  var v = document.getElementById("view");
  if(!iss){
    rpToast("这条审计记录已不存在（可能重跑过审计），请重新审计");
    return;
  }
  var req = DISTILL_AUDITOR.fixRequest(iss);
  v.innerHTML = `<h2 class="sec">✏️ 按审计修订 · ${esc(name)}</h2>
    <div class="card">
      <div style="font-size:calc(13px * var(--fs));margin-bottom:8px">审计问题：${esc(iss.desc)}</div>
      <div id="d_change_msg" style="font-size:calc(12px * var(--fs));color:var(--ink-faint)">AI 分析中...</div>
      <div class="btnrow" style="margin-top:12px">
        <button class="btn" data-dact="openPackage" data-did="${escA(pkgId)}">取消</button>
      </div>
    </div>`;
  var msg = document.getElementById("d_change_msg");
  try{
    var result = await DISTILL_CHANGE.proposeChange(pkgId, name, req, function(m){ msg.textContent = m; });
    if(!result.impacts.length){
      msg.textContent = "AI 认为无需改动字段（问题可能涉及不可改字段，或已不存在）。";
      return;
    }
    _pendingChange = {pkgId: pkgId, name: name, result: result};
    showChangeImpacts();
  }catch(e){
    msg.textContent = "失败: " + e.message;
  }
}

function showChangeImpacts(){
  var p = _pendingChange;
  if(!p) return;
  var v = document.getElementById("view");
  var r = p.result;
  v.innerHTML = `<h2 class="sec">改动影响清单 · ${esc(p.name)}</h2>
    <div class="card" style="margin-bottom:12px">
      <div style="font-size:calc(13px * var(--fs));margin-bottom:8px">${esc(r.summary)}</div>
      <div style="font-size:calc(12px * var(--fs));color:var(--ink-faint)">将修改 ${r.impacts.length} 个字段：</div>
    </div>
    ${r.impacts.map(function(im, i){
      return `<div class="card" style="margin-bottom:8px;padding:10px">
        <div style="font-weight:600;font-size:calc(13px * var(--fs));margin-bottom:4px">${esc(im.label)}</div>
        <div style="font-size:calc(11px * var(--fs));color:var(--ink-faint);margin-bottom:4px">💡 ${esc(im.reason)}</div>
        <div style="font-size:calc(12px * var(--fs));background:var(--line);border-radius:4px;padding:6px;margin-bottom:4px;max-height:80px;overflow-y:auto">
          <span style="color:var(--ink-faint)">原:</span> ${esc(im.old_value.slice(0, 200))}${im.old_value.length > 200 ? "..." : ""}
        </div>
        <div style="font-size:calc(12px * var(--fs));background:rgba(240,173,78,.1);border-radius:4px;padding:6px;max-height:80px;overflow-y:auto">
          <span style="color:var(--warn)">新:</span> ${esc(im.new_value.slice(0, 200))}${im.new_value.length > 200 ? "..." : ""}
        </div>
      </div>`;
    }).join("")}
    <div class="btnrow" style="margin-top:12px">
      <button class="btn" data-dact="openCharacter" data-did="${escA(p.pkgId)}" data-dname="${escA(p.name)}">取消</button>
      <button class="btn primary" onclick="DISTILL_UI.confirmChange()">确认改动</button>
    </div>
    <div style="font-size:calc(11px * var(--fs));color:var(--ink-faint);margin-top:8px">改动将标记为 [inference] 来源</div>`;
}

function confirmChange(){
  var p = _pendingChange;
  if(!p) return;
  try{
    DISTILL_CHANGE.applyChange(p.pkgId, p.name, p.result.impacts);
    _pendingChange = null;
    openCharacter(p.pkgId, p.name);
  }catch(e){
    rpToast("应用失败: " + e.message);
  }
}

// 导出分享
/* F-E5（安全审计 P2）: 默认导出不带 ledger.facts[].quote 的证据原文；
 * 「导出（含证据原文）」走 opts.includeQuotes=true，文件名也加后缀区分。 */
function exportPkg(pkgId, opts){
  try{
    var data = DISTILL_PACKAGE.exportPackage(pkgId, opts || {});
    if(!data){ rpToast("导出失败"); return; }
    var blob = new Blob([JSON.stringify(data, null, 2)], {type: "application/json"});
    var a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = "剧本包_" + (data.meta.novel || pkgId) + ((opts && opts.includeQuotes) ? "_含证据原文" : "") + ".json";
    a.click();
    setTimeout(function(){ URL.revokeObjectURL(a.href); }, 5000);
  }catch(e){
    rpToast("导出失败: " + e.message);
  }
}

function deleteOnePackage(pkgId){
  if(RUNS[pkgId]){ rpToast("这个剧本包正在蒸馏中，先在进度详情里中止它，再删除"); return; }
  /* 彻底删除: 全部断点 (整本+单人+升级, 登记册与指纹推导双路)、向导准备、
   * 选角记忆、会话, 再加包本体 —— 漏任何一处, 再导入同一本书都会还魂。 */
  wipePkgRuntimeState(pkgId);
  DISTILL_PACKAGE.deletePackage(pkgId);
}

async function deletePackageFlow(pkgId){
  var pkg = DISTILL_PACKAGE.getPackage(pkgId);
  if(!pkg) return;
  if(!(await uiConfirm("删除剧本包", "删除剧本包《" + esc(pkg.novel) + "》？<br>角色卡、关系、剧情、世界书、出处索引都会删除，无法恢复。", "删除"))) return;
  deleteOnePackage(pkgId);
  render();
}

async function deletePackagesFlow(ids){
  if(!ids.length){ rpToast("先勾选要删除的剧本包"); return; }
  var names = ids.map(function(id){
    var p = DISTILL_PACKAGE.getPackage(id);
    return p ? "《" + p.novel + "》" : id;
  });
  if(!(await uiConfirm("批量删除剧本包", "删除 " + ids.length + " 个剧本包？<br>" + esc(names.join("、")) + "<br>角色卡、关系、剧情、世界书、断点都会删除，无法恢复。", "删除"))) return;
  ids.forEach(deleteOnePackage);
  S.pkgSel = {};
  S.pkgSelMode = false;
  render();
}

/* 整本重新蒸馏 (2026-12-06 用户令): 清掉一个包的全部产物与运行态, 保留
 * 角色名单; 用户重新选一次这本书的文件, 向导跳过发现直接按名单重跑。
 * 待接管记录按包 id 存, onFile 时按文件名/书名认领。 */
/* 经典收录: 包详情/角色页共用的两个动作 */
function toggleClassicFlow(pkgId, name, from){
  var pkg = DISTILL_PACKAGE.getPackage(pkgId);
  /* 配角不可收录: 已在架上的允许取消, 未在架上的直接拒绝并提示 */
  if(!ND_CLASSICS.isClassic(pkgId, name) && !ND_CLASSICS.canCollect(pkgId, name)){
    rpToast("「" + name + "」是剧本群像里的配角，不能收录；先升为重点角色。");
    return;
  }
  var on = ND_CLASSICS.toggle(pkgId, name, pkg ? pkg.novel : "");
  if(!on){
    var p = ND_CLASSICS.persona();
    if(p && p.pkgId === pkgId && p.name === name) ND_CLASSICS.clearPersona();
  }
  if(from === "char") openCharacter(pkgId, name);
  else if(from === "pkg") openPackage(pkgId);
  else render();
}
function setAssistantFlow(pkgId, name){
  var cur = ND_CLASSICS.persona();
  if(cur && cur.pkgId === pkgId && cur.name === name){
    ND_CLASSICS.clearPersona();
    rpToast("已取消「" + name + "」的小助手人设，恢复默认浮生小助手。");
    openCharacter(pkgId, name);
    return;
  }
  var text = ND_CLASSICS.buildPersonaText(pkgId, name);
  if(!text){ rpToast("读不到这个角色的卡，设不了人设"); return; }
  var pkg = DISTILL_PACKAGE.getPackage(pkgId);
  ND_CLASSICS.setPersona({pkgId: pkgId, name: name, novel: pkg ? pkg.novel : "", text: text, ts: Date.now()});
  rpToast("已把小助手换成「" + name + "」: 去小助手聊天，就是 TA 在跟你说话 (能力与工具照旧)。\n角色卡重蒸后，回这里再点一次可刷新人设。");
  openCharacter(pkgId, name);
}

/* ── 升降级流程 (S5) ──────────────────────────────────────────── */
async function demoteCharFlow(pkgId, name){
  var pkg = DISTILL_PACKAGE.getPackage(pkgId);
  if(!pkg) return false;
  if(pkgCharTier(pkg, name) === "supporting"){ rpToast("「" + name + "」已经是配角了"); return false; }
  var classic = (typeof ND_CLASSICS !== "undefined" && ND_CLASSICS.isClassic(pkgId, name));
  var persona = (typeof ND_CLASSICS !== "undefined") ? ND_CLASSICS.persona() : null;
  var isPersona = !!(persona && persona.pkgId === pkgId && persona.name === name);
  var msg = "把「" + esc(name) + "」从重点角色降为剧本群像？<br><br>"
    + "会删除 TA 的独立角色卡，只留一句身份 / 说话方式等摘要；以后想单聊，需要升回重点并补蒸。";
  if(classic) msg += "<br><br>⚠️ TA 目前在经典收录架上，降级会同时移出收录。";
  if(isPersona) msg += "<br><br>小助手人设快照会保留（仍是 TA 的口吻），但角色本身降为配角。";
  if(!(await uiConfirm("降为配角", msg, "确认降级"))) return false;
  if(classic) ND_CLASSICS.toggle(pkgId, name, pkg.novel);
  var r = demoteChar(pkgId, name);
  if(!r.ok){
    rpToast("降级失败：" + (r.err === "no_card" ? "找不到角色卡" : r.err));
    return false;
  }
  rpToast("已把「" + name + "」降为剧本群像。");
  return true;
}
/* 升为重点 / 手动精细蒸馏：已有精蒸卡直接改层级；骨架/群像（无卡）或粗蒸卡统一复用
 * startUpgrade 跑单人 charModes full 精蒸（绕过自动 3 人上限），成功写卡后才改层级、
 * 记 manualFine:true 并移除 cast 薄卡；取消确认 / 中止 / 失败时保持原状。 */
async function upgradeCharFlow(pkgId, name){
  var pkg = DISTILL_PACKAGE.getPackage(pkgId);
  if(!pkg) return {ok: false, reason: "剧本包不存在"};
  var card = DISTILL_PACKAGE.getCharacterCard(pkgId, name);
  var mode = getPkgCharMode(pkg, name);
  if(card && mode === "full"){
    ensurePkgCharacter(pkgId, name);
    DISTILL_PACKAGE.setCharTier(pkgId, name, "lead");
    setPkgManualFine(pkgId, name, true);
    logTierChange(pkgId, name, "supporting", "lead", "upgrade");
    removeCastMember(pkgId, name);
    rpToast("「" + name + "」已升为重点角色。");
    openPackage(pkgId);
    return {ok: true, name: name, manualFine: true, tier: "lead"};
  }
  /* 骨架/群像单人精蒸或粗蒸卡补蒸均要读原文与蒸馏模型; 前置不满足就不改层级 */
  if(!(S.chunks && S.chunks.length && sameBookName(S.fileName, pkg.novel))){
    var needTxt = "精细蒸馏要读原文：先回蒸馏页上传《" + pkg.novel + "》的 .txt（只需上传，不用重新发现角色），再回来开始。";
    rpToast(needTxt);
    return {ok: false, reason: needTxt};
  }
  var lc = DISTILL_LLM.cfg();
  if(!lc.key || !lc.baseUrl){ llmNeedCfg("distill"); return {ok: false, reason: "缺少蒸馏模型配置"}; }
  /* 统一走既有单人精蒸入口 startUpgrade（charModes[name]="full"，绕过自动 3 人上限） */
  var res = await startUpgrade(pkgId, name, {fromFlow: true});
  var after = DISTILL_PACKAGE.getPackage(pkgId) || pkg;
  if(getPkgCharMode(after, name) === "full" && DISTILL_PACKAGE.getCharacterCard(pkgId, name)){
    ensurePkgCharacter(pkgId, name);
    DISTILL_PACKAGE.setCharTier(pkgId, name, "lead");
    setPkgManualFine(pkgId, name, true);
    logTierChange(pkgId, name, "supporting", "lead", "manual_fine");
    removeCastMember(pkgId, name);
    openCharacter(pkgId, name);
  }
  return res;
}

/* ── 手动整理角色 (S7) ────────────────────────────────────────── */
function renderOrganizePanel(pkgId){
  var pkg = DISTILL_PACKAGE.getPackage(pkgId);
  var v = document.getElementById("view");
  if(!pkg || !v) return;
  var list = suggestDemotions(pkg);
  var sel = S.orgSel || {};
  var head = `<h2 class="sec">🧹 整理角色 · ${esc(pkg.novel)}</h2>`;
  if(!list.length){
    v.innerHTML = head + `<div class="empty">没有可建议降级的角色（粗蒸且戏份低于 ${MODE_FULL_MIN_IMPORTANCE} 分的才会列在这里）。</div>
      <button class="btn" data-dact="openPackage" data-did="${escA(pkgId)}">← 返回</button>`;
    return;
  }
  var rows = list.map(function(it){
    var on = !!sel[it.name];
    return `<div class="card" style="padding:12px" data-dact="orgToggle" data-did="${escA(pkgId)}" data-dname="${escA(it.name)}">
      <div style="display:flex;gap:10px;align-items:center">
        <span style="font-size:calc(18px * var(--fs));color:${on ? "var(--gold)" : "var(--ink-faint)"}">${on ? "☑" : "☐"}</span>
        <div><div style="font-weight:600">${esc(it.name)}</div>
        <div style="font-size:calc(12px * var(--fs));color:var(--ink-faint)">${esc(it.reason)}</div></div>
      </div></div>`;
  }).join("");
  var n = Object.keys(sel).filter(function(k){ return sel[k]; }).length;
  v.innerHTML = head +
    `<div style="font-size:calc(12px * var(--fs));color:var(--ink-faint);margin-bottom:12px">按戏份与蒸馏档位给出的建议降级名单，勾选后确认执行。降级会删除独立角色卡，只保留群像摘要。</div>` +
    rows +
    `<div class="btnrow" style="margin-top:12px">
      <button class="btn" data-dact="orgCancel" data-did="${escA(pkgId)}">取消</button>
      <button class="btn primary" data-dact="orgRun" data-did="${escA(pkgId)}">整理选中的 ${n} 人</button>
    </div>`;
}
async function runOrganize(pkgId){
  var pkg = DISTILL_PACKAGE.getPackage(pkgId);
  if(!pkg) return;
  var sel = S.orgSel || {};
  var names = Object.keys(sel).filter(function(k){ return sel[k]; });
  if(!names.length){ rpToast("先勾选要降级的角色"); return; }
  var ok = await uiConfirm("整理角色", "把选中的 " + names.length + " 个角色降为剧本群像？<br>"
    + esc(names.join("、")) + "<br><br>会删除他们的独立角色卡，只保留群像摘要。", "确认整理");
  if(!ok) return;
  var done = 0;
  names.forEach(function(nm){
    if((typeof ND_CLASSICS !== "undefined") && ND_CLASSICS.isClassic(pkgId, nm))
      ND_CLASSICS.toggle(pkgId, nm, pkg.novel);
    var r = demoteChar(pkgId, nm, {note: "organize"});
    if(r.ok) done++;
  });
  S.orgSel = {};
  rpToast("已整理 " + done + " 个角色为剧本群像。");
  openPackage(pkgId);
}


var REDO_KEY = "nd_distill_redo";
function readRedoRec(){
  try{ return JSON.parse(localStorage.getItem(REDO_KEY) || "null"); }catch(e){ return null; }
}
async function redoPackageFlow(pkgId){
  if(RUNS[pkgId]){ rpToast("这个剧本包正在蒸馏中，等它跑完再来重蒸"); return; }
  var pkg = DISTILL_PACKAGE.getPackage(pkgId);
  if(!pkg) return;
  /* 整本重蒸会连带清收录（wipePkgRuntimeState → ND_CLASSICS.removePackage），
   * 先把会失效的条目列在确认弹窗里，别让用户点完才发现收藏没了。 */
  var classics = [];
  try{
    if(typeof ND_CLASSICS !== "undefined")
      classics = ND_CLASSICS.list().filter(function(r){ return r && r.pkgId === pkgId; });
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  var classicWarn = "";
  if(classics.length){
    classicWarn = "<br><br>⚠️ 以下 " + classics.length + " 个角色在经典收录架上，重蒸后收录会失效："
      + classics.map(function(r){ return "「" + esc(r.name) + "」"; }).join("、") + "。";
    try{
      var curPersona = ND_CLASSICS.persona();
      if(curPersona && curPersona.pkgId === pkgId)
        classicWarn += "<br>当前小助手人设「" + esc(curPersona.name) + "」也会一并失效。";
    }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  }
  if(!(await uiConfirm("重新蒸馏", "重新蒸馏《" + esc(pkg.novel) + "》？<br>将清掉该包现有的全部角色卡、关系、剧情、世界书与蒸馏断点，按当前模型设置从头重跑；角色名单保留。"
    + classicWarn + "<br>重新选择一次这本书的文件即可开始，无法恢复。", "重新蒸馏"))) return;
  var sess = readSession(pkgId);
  var rec = {pkgId: pkgId, novel: pkg.novel,
    fileName: (sess && sess.fileName) || pkg.novel,
    characters: pkg.characters || [],
    charModes: (sess && sess.charModes) || null,
    manualFine: (sess && sess.manualFine) || pkg.manualFine || null, ts: Date.now()};
  wipePkgRuntimeState(pkgId);
  DISTILL_PACKAGE.wipeOutputs(pkgId);
  try{ localStorage.setItem(REDO_KEY, JSON.stringify(rec)); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  S.step = 0;
  show();
  render();
}
/* onFile 认领重蒸: 名单已保留, 跳过发现直接落到选角步 (step 2) */
function tryAdoptRedo(){
  var rec = readRedoRec();
  if(!rec) return false;
  if(rec.fileName !== S.fileName && rec.novel !== S.fileName) return false;
  var pkg = DISTILL_PACKAGE.getPackage(rec.pkgId);
  if(!pkg) return false;
  S.pkg = pkg;
  S.discovered = rec.characters || [];
  S.selected = dict(null);
  S.discovered.forEach(function(c){ S.selected[c.name] = true; });
  S.charModes = dict(rec.charModes);
  S.manualFine = dict(rec.manualFine);
  ensureCharModes();
  try{ localStorage.removeItem(REDO_KEY); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  S.step = 2;
  return true;
}
function redoBannerHtml(){
  var rec = readRedoRec();
  if(!rec) return "";
  return '<div class="card" style="border-color:var(--gold);margin-bottom:10px"><b>🔁 重新蒸馏《' + esc(rec.novel) + "》</b>"
    + '<div style="font-size:calc(12px * var(--fs));color:var(--ink-dim);margin-top:4px">旧产物与断点已清。重新选择这本书的文件即可开始 —— 角色名单已保留 '
    + ((rec.characters || []).length) + " 个，将跳过发现直接重跑。</div></div>";
}

function importPkg(file){
  /* F-D1: 剧本包含全量备份/角色卡，32MB 上限（先看 size 再读，防 OOM） */
  readFileLimited(file, 32 * 1024 * 1024, "text").then(function(text){
    try{
      var data = JSON.parse(text);
      if(!data || typeof data !== "object" || !data.meta || typeof data.meta !== "object" || !data.meta.novel)
        throw new Error("格式错误");
      var novel = String(data.meta.novel).slice(0, 200);
      /* F-I2: 剧本包是外部文件 —— 角色名单按白名单重建（限长/过滤控制字符与
       * 路径分隔符/拒 _char_ 与保留名/限 200 人），违规条目跳过并计数，
       * 不再把导入对象原样塞进 meta。 */
      var san = DISTILL_PACKAGE.sanitizeImportCharacters(data.meta.characters);
      // 创建新包
      var pkg = DISTILL_PACKAGE.createPackage(novel + "(导入)");
      pkg.characters = san.characters;
      /* 回填蒸馏档位与手动精蒸标记（按 F-I2/F-P2 白名单清洗，避免粗蒸徽标丢失、补蒸被误锁死） */
      var safeName = typeof DISTILL_PACKAGE.safeCharName === "function"
        ? DISTILL_PACKAGE.safeCharName
        : function(x){ return (typeof x === "string" && x && x !== "__proto__" && x !== "constructor" && x !== "prototype") ? x : ""; };
      if(data.meta.distillModes && typeof data.meta.distillModes === "object" && !Array.isArray(data.meta.distillModes)){
        var impModes = dict(null), hasModes = false;
        Object.keys(data.meta.distillModes).forEach(function(k){
          var n = safeName(k);
          var m = data.meta.distillModes[k];
          if(n && (m === "full" || m === "batch" || m === "skeleton")){
            impModes[n] = m;
            hasModes = true;
          }
        });
        if(hasModes) pkg.distillModes = impModes;
      }
      if(data.meta.manualFine && typeof data.meta.manualFine === "object" && !Array.isArray(data.meta.manualFine)){
        var impMf = dict(null), hasMf = false;
        Object.keys(data.meta.manualFine).forEach(function(k){
          var n = safeName(k);
          if(n && data.meta.manualFine[k] === true){
            impMf[n] = true;
            hasMf = true;
          }
        });
        if(hasMf) pkg.manualFine = impMf;
      }
      /* 自传体/身份提示元数据：只接受短字符串白名单，不把外部 meta 原样塞入 */
      ["mode", "pov", "protagonist", "recommendedIdentityMode", "identityNote"].forEach(function(k){
        if(typeof data.meta[k] === "string" && data.meta[k]) pkg[k] = String(data.meta[k]).slice(0, 240);
      });
      DISTILL_PACKAGE.updatePackage(pkg);
      // 导入角色卡（名字由 saveCharacterCard 再校验一遍，非法名不落盘）
      var cardsIn = (data.characters && typeof data.characters === "object" && !Array.isArray(data.characters)) ? data.characters : {};
      Object.keys(cardsIn).forEach(function(name){
        var card = cardsIn[name];
        if(card && typeof card === "object") DISTILL_PACKAGE.saveCharacterCard(pkg.id, name, card);
      });
      // 导入数据分区: 以包模块的分区清单为准 (与导出/删除同源), 老包缺失
      // 的键直接跳过 —— 旧版只恢复 relations/plot/worldbook/provenance,
      // 新版全量备份里的 audits/probes/openings/ledger/cast 等在此一并恢复。
      var dataKeys = (DISTILL_PACKAGE.DATA_KEYS || ["relations", "plot", "worldbook", "provenance",
        "audits", "probes", "openings", "unanchored", "change_log", "char_backups", "ledger", "cast"]);
      dataKeys.forEach(function(k){
        if(data[k] != null) DISTILL_PACKAGE.saveData(pkg.id, k, data[k]);
      });
      rpToast("导入成功: " + novel + (san.skipped ? "（跳过 " + san.skipped + " 个不合规角色）" : ""));
      show();
    }catch(e){
      rpToast("导入失败: " + e.message);
    }
  }).catch(function(e){ rpToast("导入失败: " + ((e && e.message) || e)); });
}

// 世界书展示
function showWorldbook(pkgId){
  var wb = DISTILL_PACKAGE.getData(pkgId, "worldbook");
  var v = document.getElementById("view");
  if(!wb || (!(wb.rules || []).length && !(wb.locations || []).length && !(wb.factions || []).length)){
    v.innerHTML = `<div class="empty">暂无世界书</div><button class="btn" data-dact="openPackage" data-did="${escA(pkgId)}">← 返回</button>`;
    return;
  }
  function ruleCard(r){
    return `<div class="card" style="padding:10px;margin-bottom:8px">
      <div style="font-weight:600;font-size:calc(13px * var(--fs))">📜 ${esc(r.name)}${r.source ? ` <span style="font-size:calc(11px * var(--fs));color:var(--ink-faint)">[${esc(r.source)}]</span>` : ""}</div>
      <div style="font-size:calc(13px * var(--fs));margin-top:4px">${esc(r.rule)}</div>
      ${r.cost ? `<div style="font-size:calc(12px * var(--fs));margin-top:4px"><b>代价:</b> ${esc(r.cost)}</div>` : ""}
      ${r.limit ? `<div style="font-size:calc(12px * var(--fs))"><b>限制:</b> ${esc(r.limit)}</div>` : ""}
      ${r.exception ? `<div style="font-size:calc(12px * var(--fs))"><b>例外:</b> ${esc(r.exception)}</div>` : ""}
      ${r.conflict_hook ? `<div style="font-size:calc(12px * var(--fs));color:var(--warn)"><b>⚔️ 冲突钩子:</b> ${esc(r.conflict_hook)}</div>` : ""}
    </div>`;
  }
  v.innerHTML = `<h2 class="sec">📖 世界书</h2>
    ${(wb.rules || []).length ? `<div style="font-weight:600;margin:12px 0 8px">世界规则 (${wb.rules.length})</div>` + wb.rules.map(ruleCard).join("") : ""}
    ${(wb.locations || []).length ? `<div style="font-weight:600;margin:12px 0 8px">重要场景 (${wb.locations.length})</div>` + wb.locations.map(function(l){
      return `<div class="card" style="padding:10px;margin-bottom:8px">
        <div style="font-weight:600;font-size:calc(13px * var(--fs))">📍 ${esc(l.name)}</div>
        <div style="font-size:calc(13px * var(--fs));margin-top:4px">${esc(l.desc)}</div>
      </div>`;
    }).join("") : ""}
    ${(wb.factions || []).length ? `<div style="font-weight:600;margin:12px 0 8px">势力组织 (${wb.factions.length})</div>` + wb.factions.map(function(f){
      return `<div class="card" style="padding:10px;margin-bottom:8px">
        <div style="font-weight:600;font-size:calc(13px * var(--fs))">🏰 ${esc(f.name)}</div>
        <div style="font-size:calc(13px * var(--fs));margin-top:4px">${esc(f.desc)}</div>
        ${(f.members || []).length ? `<div style="font-size:calc(12px * var(--fs));color:var(--ink-faint)">成员: ${f.members.map(esc).join("、")}</div>` : ""}
      </div>`;
    }).join("") : ""}
    <div class="btnrow" style="margin-top:12px">
      <button class="btn" data-dact="openPackage" data-did="${escA(pkgId)}">← 返回</button>
    </div>`;
}

// 资料库操作
function editFact(pkgId, charName, factIndex){
  var facts = DISTILL_LIBRARY.getFacts(pkgId, charName);
  var f = facts[factIndex];
  if(!f) return;
  var v = document.getElementById("view");
  v.innerHTML = `<h2 class="sec">编辑事实 · ${esc(charName)}</h2>
    <div class="card">
      <div style="font-size:calc(12px * var(--fs));color:var(--ink-faint);margin-bottom:8px">${esc(f.field)} · ${esc(f.source)}${f.chunk_id ? " · " + esc(f.chunk_id) : ""}</div>
      <textarea id="d_fact_val" rows="4" style="width:100%;font-size:calc(14px * var(--fs));padding:8px;border:1px solid var(--line);border-radius:6px">${esc(f.value)}</textarea>
      <div class="btnrow" style="margin-top:12px">
        <button class="btn" data-dact="showProvenance" data-did="${escA(pkgId)}" data-dname="${escA(charName)}">取消</button>
        <button class="btn primary" data-dact="saveFact" data-did="${escA(pkgId)}" data-dname="${escA(charName)}" data-didx="${factIndex}">保存</button>
      </div>
    </div>`;
}

function saveFact(pkgId, charName, factIndex){
  var val = document.getElementById("d_fact_val").value.trim();
  if(!val){ rpToast("内容不能为空"); return; }
  DISTILL_LIBRARY.editFact(pkgId, charName, factIndex, val);
  showProvenance(pkgId, charName);
}

async function deleteFact(pkgId, charName, factIndex){
  if(!(await uiConfirm("删除事实", "确定删除这条事实吗？", "删除"))) return;
  DISTILL_LIBRARY.deleteFact(pkgId, charName, factIndex);
  showProvenance(pkgId, charName);
}

function addFact(pkgId, charName){
  var v = document.getElementById("view");
  v.innerHTML = `<h2 class="sec">新增事实 · ${esc(charName)}</h2>
    <div class="card">
      <div style="font-size:calc(13px * var(--fs));margin-bottom:8px">字段：</div>
      <select id="d_fact_field" style="width:100%;font-size:calc(14px * var(--fs));padding:8px;margin-bottom:12px;border:1px solid var(--line);border-radius:6px">
        ${DISTILL_CHANGE.EDITABLE_FIELDS.map(function(f){
          return `<option value="${f}">${DISTILL_CHANGE.FIELD_LABEL[f] || f}</option>`;
        }).join("")}
      </select>
      <div style="font-size:calc(13px * var(--fs));margin-bottom:8px">内容：</div>
      <textarea id="d_fact_val" rows="4" style="width:100%;font-size:calc(14px * var(--fs));padding:8px;border:1px solid var(--line);border-radius:6px"></textarea>
      <div class="btnrow" style="margin-top:12px">
        <button class="btn" data-dact="showProvenance" data-did="${escA(pkgId)}" data-dname="${escA(charName)}">取消</button>
        <button class="btn primary" id="d_fact_add_go">添加</button>
      </div>
    </div>`;
  document.getElementById("d_fact_add_go").onclick = function(){
    var field = document.getElementById("d_fact_field").value;
    var val = document.getElementById("d_fact_val").value.trim();
    if(!val){ rpToast("内容不能为空"); return; }
    DISTILL_LIBRARY.addFact(pkgId, charName, field, val, "inference");
    showProvenance(pkgId, charName);
  };
}

async function recompileCard(pkgId, charName){
  if(!(await uiConfirm("重新生成角色卡", "将根据当前资料库事实重新生成角色卡，确定吗？", "重新生成"))) return;
  try{
    DISTILL_LIBRARY.recompileCard(pkgId, charName);
    openCharacter(pkgId, charName);
  }catch(e){
    rpToast("重编译失败: " + e.message);
  }
}

async function regenOpenings(pkgId, charName){
  if(!(await uiConfirm("重新生成开场白", "重新生成开场白？", "重新生成"))) return;
  var card = DISTILL_PACKAGE.getCharacterCard(pkgId, charName);
  if(!card) return;
  try{
    var openings = await DISTILL_OPENINGS.generateOpenings(charName, card._distill, {});
    if(openings.length){
      var all = DISTILL_PACKAGE.getData(pkgId, "openings") || {};
      all[charName] = openings;
      DISTILL_PACKAGE.saveData(pkgId, "openings", all);
      card.first_mes = openings[0].text;
      card.alternate_greetings = openings.slice(1).map(function(o){ return o.text; });
      DISTILL_PACKAGE.saveCharacterCard(pkgId, charName, card);
    }
    openCharacter(pkgId, charName);
  }catch(e){
    rpToast("生成失败: " + e.message);
  }
}

/* 剧本包改名（只改显示名）：复用 app_shelf 的覆盖逻辑，pkg.novel / id / 数据键不动。
 * 剧本包不在书架上（书架只列内置 data index），入口放在包详情页。 */
async function renamePackageFlow(id){
  var pkg = DISTILL_PACKAGE.getPackage(id);
  if(!pkg) return;
  var cur = pkgDisplayName(id, pkg.novel);
  var name = null;
  try{ name = await uiPrompt("给书改名", "只改显示名，不影响角色、聊天记录和存档。", cur, {maxlength:30}); }
  catch(e){ return; }
  if(name == null) return;
  var r;
  try{ r = (typeof bookRenameApply === "function") ? bookRenameApply("distill_" + id, name, pkg.novel) : { ok: false, msg: "改名功能未就绪" }; }
  catch(e){ r = { ok: false, msg: "改名失败：" + (e && e.message || e) }; }
  if(!r.ok){ try{ rpToast(r.msg); }catch(e){ console.warn('[fusheng]', e && e.message || e); } return; }
  try{ rpToast("已改名为《" + r.name + "》"); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  openPackage(id);
}

var api = {show: show, showHome: showHome, openProgress: openProgress, resumeDistill: resumeDistill, openPackage: openPackage, openCharacter: openCharacter, showProvenance: showProvenance,
  // 纯函数，供 UI 与测试共用（不依赖 DOM）
  selectionTop: selectionTop, selectionMatch: selectionMatch,
  defaultCharModes: defaultCharModes, getPkgCharMode: getPkgCharMode,
  setCharMode: setCharMode, syncDiscovered: syncDiscovered, syncGrade: syncGrade, readGrade: readGrade,
  isPkgManualFine: isPkgManualFine, setPkgManualFine: setPkgManualFine,
  pyramidRank: pyramidRank, pyramidQuota: pyramidQuota,
  pyramidModesFor: pyramidModesFor, pyramidHintText: pyramidHintText,
  /* 收纳层级 (S5/S7): 纯函数供 UI 与测试共用 */
  pkgCharTier: pkgCharTier, summarizeCardToCast: summarizeCardToCast,
  demoteChar: demoteChar, suggestDemotions: suggestDemotions,
  upgradeCharFlow: upgradeCharFlow, demoteCharFlow: demoteCharFlow,
  renderOrganizePanel: renderOrganizePanel, runOrganize: runOrganize,
  buildRedoGuidance: buildRedoGuidance, mergeRedoneFields: mergeRedoneFields,
  /* 审计发现 #2/#3/#4/#13 的纯数据助手, 供 UI 与测试共用 */
  persistLedgerEvidence: persistLedgerEvidence, showLedgerReport: showLedgerReport,
  backupCharCard: backupCharCard, restoreBackupCard: restoreBackupCard,
  restoreBackup: restoreBackup, saveCardFor: saveCardFor,
  defaultPickCount: defaultPickCount, selectionRestore: selectionRestore,
  unselHintText: unselHintText,
  /* 命令层二期接通（2026-12-08）：蒸馏启动/单人补蒸的真入口。
   * 只加导出指向既有实现（onStartDistill / startUpgrade），不改行为、不改签名。 */
  startDistill: onStartDistill, startUpgrade: startUpgrade,
  abortRunning: abortRunning, runningIds: runningIds,
  requestChange: requestChange, confirmChange: confirmChange,
  editFact: editFact, saveFact: saveFact, deleteFact: deleteFact, addFact: addFact, recompileCard: recompileCard,
  showWorldbook: showWorldbook,
  showStyles: function(){
    var cards = DISTILL_STYLE.listCards();
    var v = document.getElementById("view");
    var html = `<h2 class="sec">✒️ 文风库 (${cards.length})</h2>
      <div style="font-size:calc(12px * var(--fs));color:var(--ink-faint);margin-bottom:12px">调用文风 = 对应作家执笔，可续写/创作</div>`;
    if(!cards.length){
      html += `<div class="card"><div style="font-size:calc(13px * var(--fs));color:var(--ink-faint)">暂无文风卡。蒸馏小说时会自动抽取。</div></div>`;
    }
    cards.forEach(function(c){
      var total = Object.keys(c.sheet || {}).reduce(function(n, k){ return n + (c.sheet[k] || []).length; }, 0);
      html += `<div class="card card--tap" style="margin-bottom:8px;padding:12px" data-dact="showStyleDetail" data-did="${escA(c.id)}">
        <div style="font-weight:600">${esc(c.name)}</div>
        <div style="font-size:calc(12px * var(--fs));color:var(--ink-faint)">${total} 条风格特征 · ${c.signature_lines.length} 句式</div>
      </div>`;
    });
    html += `<button class="btn" onclick="DISTILL_UI.showHome()">返回</button>`;
    v.innerHTML = html;
  },
  showStyleDetail: function(id){
    var c = DISTILL_STYLE.getCard(id);
    if(!c) return;
    var v = document.getElementById("view");
    var html = `<h2 class="sec">✒️ ${esc(c.name)}</h2>`;
    Object.keys(DISTILL_STYLE.CATEGORIES).forEach(function(cat){
      var items = (c.sheet[cat] || []);
      if(!items.length) return;
      html += `<div class="card" style="margin-bottom:8px"><div style="font-weight:600;font-size:calc(13px * var(--fs));margin-bottom:6px">${DISTILL_STYLE.CATEGORIES[cat]}</div>`;
      items.forEach(function(it){
        html += `<div style="font-size:calc(13px * var(--fs));margin-bottom:4px">• ${esc(it.claim)}</div>`;
        if(it.evidence) html += `<div style="font-size:calc(12px * var(--fs));color:var(--ink-faint);margin-left:12px;margin-bottom:6px">例：${esc(it.evidence.slice(0, 80))}</div>`;
      });
      html += `</div>`;
    });
    if(c.signature_lines.length){
      html += `<div class="card" style="margin-bottom:8px"><div style="font-weight:600;font-size:calc(13px * var(--fs));margin-bottom:6px">标志性句式</div>`;
      c.signature_lines.forEach(function(l){
        html += `<div style="font-size:calc(13px * var(--fs));margin-bottom:4px">“${esc(l.slice(0, 100))}”</div>`;
      });
      html += `</div>`;
    }
    html += `<div class="btnrow" style="margin-top:12px">
      <button class="btn" onclick="DISTILL_UI.showStyles()">← 返回</button>
      <button class="btn" style="color:var(--danger)" data-dact="deleteStyle" data-did="${escA(id)}">删除</button>
      <button class="btn primary" data-dact="useStyle" data-did="${escA(id)}">✍️ 用此文风续写</button>
    </div>`;
    v.innerHTML = html;
  },
  useStyle: async function(id){
    var c = DISTILL_STYLE.getCard(id);
    if(!c) return;
    var styleText = DISTILL_STYLE.toPrompt(c);
    var text = await uiPrompt("续写内容", "会按【" + esc(c.name) + "】文风生成", "");
    if(!text) return;
    // 存待用，下次聊天/写卡时注入
    try{ localStorage.setItem("distill_active_style", JSON.stringify({id: id, prompt: styleText})); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
    rpToast("已选用【" + c.name + "】文风，将在下次生成时应用");
    DISTILL_UI.showStyles();
  },
  dynamicGreeting: async function(pkgId, name){
    var stage = await uiPrompt("当前阶段", "early / mid / late，可空", "");
    var text = await DISTILL_OPENINGS.generateDynamic(pkgId, name, {stage: stage || undefined});
    if(text) rpToast("动态开场白：\n\n" + text);
    else rpToast("生成失败");
  },
  autoExtractFacts: async function(pkgId, name){
    if(!(await uiConfirm("自动抽取事实", "自动抽取 " + esc(name) + " 的事实？（1 次模型调用）", "抽取"))) return;
    var facts = await DISTILL_LIBRARY.autoExtract(pkgId, name, {
      onProgress: function(msg){ console.warn(msg); }
    });
    rpToast("抽取了 " + facts.length + " 条事实");
    DISTILL_UI.showProvenance(pkgId, name);
  },
  setAxis: function(el){
    var pkgId = el.getAttribute("data-pkg");
    var name = el.getAttribute("data-name");
    var axis = el.getAttribute("data-axis");
    var val = parseInt(el.value);
    try{
      var prefs = JSON.parse(localStorage.getItem("distill_axis_" + pkgId + "_" + name) || "{}");
      prefs[axis] = val;
      localStorage.setItem("distill_axis_" + pkgId + "_" + name, JSON.stringify(prefs));
    }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  },
  getAxisPrompt: function(pkgId, name){
    // 返回三轴对应的 prompt 补充
    var prefs = {};
    try{ prefs = JSON.parse(localStorage.getItem("distill_axis_" + pkgId + "_" + name) || "{}"); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
    var parts = [];
    var rigor = prefs.rigor != null ? prefs.rigor : 50;
    var breadth = prefs.breadth != null ? prefs.breadth : 50;
    var style = prefs.style != null ? prefs.style : 50;
    if(rigor < 30) parts.push("回答严谨克制，少发散");
    else if(rigor > 70) parts.push("回答富有想象力，可适当发散");
    if(breadth < 30) parts.push("性格表现单一集中");
    else if(breadth > 70) parts.push("性格表现多面立体");
    if(style < 30) parts.push("对话风格固定一致");
    else if(style > 70) parts.push("对话风格灵活多变");
    return parts.join("；");
  },
  runProbes: async function(id){
    var cards = DISTILL_PACKAGE.listCharacterCards(id);
    if(!cards.length){ rpToast("没有角色卡"); return; }
    // 选一个人
    var name = cards[0].name;
    if(cards.length > 1){
      var sel = await uiPrompt("探针哪个人物？", cards.map(function(c){ return esc(c.name); }).join("<br>"), name);
      if(!sel) return;
      name = sel;
    }
    if(!(await uiConfirm("人格探针", "对 " + esc(name) + " 运行 9 道人格探针？（约 18 次模型调用）", "运行"))) return;
    var v = document.getElementById("view");
    v.innerHTML = `<h2 class="sec">🎭 人格探针 · ${esc(name)}</h2><div id="probeProg" style="font-size:calc(14px * var(--fs))"></div><div id="probeLog"></div>`;
    var result = await DISTILL_PROBES.probe(id, name, {
      onProgress: function(i, n, msg){
        var el = document.getElementById("probeProg");
        if(el) el.textContent = msg;
      }
    });
    var probeHead = result.pass === null ? "⚪ 未完成"
      : result.pass ? "✅ 通过" : "⚠️ 存疑";
    var html = `<h2 class="sec">🎭 探针结果 · ${esc(name)}</h2>
      <div style="font-size:calc(13px * var(--fs));margin-bottom:12px">${probeHead} (${result.ooc_count}/${result.results.length} 题 OOC${result.error_count ? " · " + result.error_count + " 题失败" : ""})</div>`;
    result.results.forEach(function(r, i){
      var icon = r.ooc === null ? "⚪" : (r.ooc ? "🔴" : "🟢");
      html += `<div class="card" style="margin-bottom:8px">
        <div style="font-size:calc(13px * var(--fs));font-weight:600">${icon} Q${i+1}: ${esc(r.question)}</div>
        <div style="font-size:calc(13px * var(--fs));margin-top:4px">答：${esc(r.answer.slice(0, 100))}</div>
        ${r.ooc ? `<div style="font-size:calc(12px * var(--fs));color:var(--warn);margin-top:4px">OOC: ${esc(r.reason)}</div>` : ""}
        ${r.ooc === null ? `<div style="font-size:calc(12px * var(--fs));color:var(--danger);margin-top:4px">${esc(r.reason)}</div>` : ""}
      </div>`;
    });
    html += `<button class="btn" data-dact="openPackage" data-did="${escA(id)}">返回</button>`;
    v.innerHTML = html;
  },
  qaMode: function(on){
    S.qaMode = on;
    if(on){ QA_STATE.step = 0; QA_STATE.answers = {}; }
    render();
  },
  qaAnswer: function(qid, val){
    if(qid === "depth"){
      QA_STATE.answers.depth = val;
      // 直接设到 S
      S.depth = val;
      QA_STATE.step = 1;
      render();
    }else if(qid === "confirm"){
      if(val === "yes"){
        S.qaMode = false;
        onGenPlan();  // 生成计划书 (原写 onPlan, 该函数不存在)
      }else{
        QA_STATE.step = 0;
        render();
      }
    }
  },
  polishCard: function(pkgId, name){
    var card = DISTILL_PACKAGE.getCharacterCard(pkgId, name);
    if(!card || !card._distill) return;
    var total = 0;
    Object.keys(card._distill).forEach(function(k){
      var v = card._distill[k];
      if(typeof v !== "string") return;
      var r = DISTILL_QUALITY.polishAiCliche(v);
      if(r.fixed > 0){ card._distill[k] = r.text; total += r.fixed; }
    });
    if(total > 0){
      DISTILL_PACKAGE.saveCharacterCard(pkgId, name, card);
      rpToast("修复了 " + total + " 处 AI 腔表达");
      DISTILL_UI.openCharacter(pkgId, name);
    }else{
      rpToast("没有发现 AI 腔，无需修复");
    }
  },
  runAudit: async function(id){
    var cards = DISTILL_PACKAGE.listCharacterCards(id);
    if(!cards.length){ rpToast("没有角色卡"); return; }
    if(!(await uiConfirm("审计角色", "审计 " + cards.length + " 个角色？（每人 1 次模型调用）", "审计"))) return;
    var v = document.getElementById("view");
    v.innerHTML = `<h2 class="sec">🔍 审计中...</h2><div id="auditProg" style="font-size:calc(14px * var(--fs))"></div>`;
    var results = await DISTILL_AUDITOR.auditAll(id, cards.map(function(c){ return c.name; }), {
      onProgress: function(i, n, msg){
        var el = document.getElementById("auditProg");
        if(el) el.textContent = i + "/" + n + " " + msg;
      }
    });
    var html = `<h2 class="sec">🔍 审计结果</h2>`;
    Object.keys(results).forEach(function(name){
      var r = results[name];
      // pass 三态: null = 审计没跑完, 不能打 ✅
      var badge = r.pass === null ? "⚪" : (r.pass ? "✅" : "⚠️");
      html += `<div class="card" style="margin-bottom:8px"><div style="font-weight:600">${badge} ${esc(name)}</div>`;
      if(r.status && r.status !== "ok"){
        html += `<div style="font-size:calc(13px * var(--fs));color:var(--danger);margin-top:4px">未完成：${esc(r.error || r.status)}</div>`;
      }
      (r.issues || []).forEach(function(iss, ii){
        html += `<div style="font-size:calc(13px * var(--fs));color:var(--ink-faint);margin-top:4px">• [${esc(iss.severity)}] ${esc(iss.desc)}</div>`;
        html += `<div style="margin:2px 0 8px"><button class="btn" data-dact="auditFix" data-did="${escA(id)}" data-dname="${escA(name)}" data-didx="${ii}">按此修订</button></div>`;
      });
      if((r.pass !== null) && !(r.issues || []).length) html += `<div style="font-size:calc(13px * var(--fs));color:var(--ink-faint)">无问题</div>`;
      html += `</div>`;
    });
    html += `<button class="btn" data-dact="openPackage" data-did="${escA(id)}">返回</button>`;
    v.innerHTML = html;
  }, auditFix: auditFix, exportPkg: exportPkg, exportPkgFull: exportPkg, deletePackage: deletePackageFlow, redoPackage: redoPackageFlow, regenOpenings: regenOpenings};

/* 点击事件委托（XSS 修复 2026-10-13）：替代全部内联 onclick 字符串模板。
 * 动态值走 data-* 属性（escA 做 HTML 属性转义，含双引号）；dataset 读出即原文，
 * 不再经过 JS 字符串解析层，故反斜杠 / 引号 / 换行均无害。静态 onclick 保留。 */
/* 委托层的 catch 之前只 console.warn：任何"函数不存在/被覆盖"的调用都表现成
 * "点了没反应"，这是本模块 bug 长期潜伏的结构性原因。现在必须让用户看见。 */
function failNotice(act, err){
  var msg = (err && err.message) || String(err);
  try{ console.error("[distill_ui] " + act + " failed:", err); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  try{ if(typeof rpToast === "function") rpToast("操作失败（" + act + "）：" + msg); else alert("操作失败（" + act + "）：" + msg); }catch(e2){ console.warn('[fusheng]', e2 && e2.message || e2); }
}

/* 串门选择页复用蒸馏委托，不新增静态脚本/内联动态 JS。 */
var crossPick = null;
async function crossBookFlow(pkgId, name, targetId){
  if(!ND_CLASSICS.isClassic(pkgId, name)) throw new Error("收录角色已失效");
  var token = typeof __navToken === "function" ? __navToken() : null;
  if(typeof RP_LAZY !== "undefined") await RP_LAZY.ensureAllRuns();
  if(token !== null && typeof __navStale === "function" && __navStale(token)) return;
  var targets = ((window.__DATA__ || {}).index || []).map(function(r){ return {id:r.run_id, novel:r.novel}; });
  DISTILL_PACKAGE.listPackages().forEach(function(p){ targets.push({id:"distill_" + p.id, novel:p.novel}); });
  targets = targets.filter(function(r){ return r.id !== "distill_" + pkgId; });
  var v = document.getElementById("view");
  if(typeof tabs !== "undefined") tabs.classList.add("hidden");
  if(typeof __backAction !== "undefined") __backAction = window.distillBackToPackages;
  if(!targetId){
    crossPick = null;
    v.innerHTML = `<h2 class="sec">送${esc(name)}串门 · 选目标书</h2><div class="hint">仅群聊：1 位访客 + 目标书 1–2 位主角。世界规则、世界书与场景只取目标书。</div>` + targets.map(function(r){
      return `<button class="btn" data-dact="crossTarget" data-did="${escA(pkgId)}" data-dname="${escA(name)}" data-dtarget="${escA(r.id)}">《${esc(r.novel)}》</button>`;
    }).join("") + (targets.length ? "" : `<div class="empty">还没有其它书，请先导入或蒸馏一本。</div>`) + `<button class="btn ghost" data-dact="crossBack">返回收录架</button>`;
    return;
  }
  var target = targets.find(function(r){ return r.id === targetId; });
  if(!target) throw new Error("目标书已失效");
  var run = ((window.__DATA__ || {}).runs || {})[targetId];
  var pool;
  if(targetId.indexOf("distill_") === 0){
    var p = DISTILL_PACKAGE.getPackage(targetId.slice(8));
    pool = (p.characters || []).filter(function(c){ return c.tier !== "supporting" && !!DISTILL_PACKAGE.getCharacterCard(p.id, c.name); });
    var wb = DISTILL_PACKAGE.getData(p.id, "worldbook") || [];
    run = {run_id:targetId, novel:p.novel, profiles:pool,
      worldbook:Array.isArray(wb) ? wb : DISTILL_WORLDBOOK.toLorebook(wb),
      relations:DISTILL_PACKAGE.getData(p.id, "relations") || []};
    window.__DATA__.runs[targetId] = run;
  }else pool = ((run || {}).profiles || []).filter(function(c){
    return c && c.tier !== "supporting" && !!RP.findCard(targetId, c.name);
  });
  pool = pool.filter(function(c, i, a){ return c && c.name && a.findIndex(function(x){ return x.name === c.name; }) === i; });
  crossPick = {pkgId:pkgId, name:name, targetId:targetId, pool:pool.map(function(c){ return c.name; })};
  v.innerHTML = `<h2 class="sec">送${esc(name)}到《${esc(target.novel)}》</h2><div class="hint">选 1–2 位目标书主角。访客保留人格、不携带原书世界书；字段不全时按现有证据扮演。</div><div id="cross_hosts">` + pool.map(function(c){
    return `<label class="pickcard"><input type="checkbox" value="${escA(c.name)}"><span>${esc(c.name)}</span></label>`;
  }).join("") + `</div>${pool.length ? '<button class="btn" data-dact="crossStart">开始串门群聊</button>' : '<div class="empty">这本书还没有可组队的主角卡。</div>'}<button class="btn ghost" data-dact="crossBook" data-did="${escA(pkgId)}" data-dname="${escA(name)}">重选目标书</button>`;
}
function crossBookStart(){
  if(!crossPick) throw new Error("选择已失效，请重新选目标书");
  var hosts = Array.from(document.querySelectorAll("#cross_hosts input:checked")).map(function(i){ return i.value; });
  if(hosts.some(function(n){ return crossPick.pool.indexOf(n) < 0 || !RP.findCard(crossPick.targetId, n); })) throw new Error("目标成员已失效");
  var visit = ND_CLASSICS.bindVisitor(crossPick.pkgId, crossPick.name, crossPick.targetId, hosts);
  CHAT = {mode:"group", runId:visit.worldRunId, worldRunId:visit.worldRunId,
    name:null, members:visit.members, forcedSpeaker:null, hostEnabled:true, hostState:null};
  loadPov(); setNav("chat");
}

async function onDelegatedClick(e){
  var el = null;
  try{ el = (e.target && e.target.closest) ? e.target.closest("[data-dact]") : null; }
  catch(err){ el = null; }
  if(!el) return;
  var d = el.dataset || {}, act = d.dact, idx = parseInt(d.didx, 10);
  try{
    switch(act){
      case "pickImport": {
        var _imp = document.getElementById("d_import_pkg_home") || document.getElementById("d_import_pkg");
        if(_imp) _imp.click();
        break;
      }
      case "crossBook": await crossBookFlow(d.did, d.dname); break;
      case "crossTarget": await crossBookFlow(d.did, d.dname, d.dtarget); break;
      case "crossStart": crossBookStart(); break;
      case "crossBack": window.distillBackToPackages(); break;
      case "openPackage": api.openPackage(d.did); break;
      case "renamePackage": renamePackageFlow(d.did); break;
      case "deletePackage": api.deletePackage(d.did); break;
      case "redoPackage": redoPackageFlow(d.did); break;
      case "toggleClassic": toggleClassicFlow(d.did, d.dname, d.dfrom); break;
      case "setAssistant": setAssistantFlow(d.did, d.dname); break;
      case "pkgSelMode": S.pkgSelMode = !S.pkgSelMode; if(!S.pkgSelMode) S.pkgSel = {}; render(); break;
      case "togglePkgSel": S.pkgSel[d.did] = !S.pkgSel[d.did]; render(); break;
      case "pkgSelAll":
        DISTILL_PACKAGE.listPackages().forEach(function(p){ S.pkgSel[p.id] = true; });
        render(); break;
      case "pkgDelSel":
        deletePackagesFlow(Object.keys(S.pkgSel || {}).filter(function(k){ return S.pkgSel[k]; }));
        break;
      case "pkgDelAll":
        deletePackagesFlow(DISTILL_PACKAGE.listPackages().map(function(p){ return p.id; }));
        break;
      case "resumeDistill": api.resumeDistill(d.did); break;
      case "resumeFromShelf": await resumeFromShelf(d.did); break;
      case "openProgress": openProgress(d.did); break;
      case "openRedo": renderRedoPanel(d.did, d.dname); break;
      case "startRedo": startRedo(); break;
      case "upgradeChar": startUpgrade(d.did, d.dname); break;
      case "promoteChar": upgradeCharFlow(d.did, d.dname); break;
      case "demoteChar": demoteCharFlow(d.did, d.dname).then(function(ok){ if(ok) openPackage(d.did); }); break;
      case "organize": S.orgSel = {}; renderOrganizePanel(d.did); break;
      case "orgToggle": S.orgSel = S.orgSel || {}; S.orgSel[d.dname] = !S.orgSel[d.dname]; renderOrganizePanel(d.did); break;
      case "orgRun": runOrganize(d.did); break;
      case "orgCancel": S.orgSel = {}; openPackage(d.did); break;
      case "backToUpload": S.step = 0; render(); break;
      case "openCharacter": api.openCharacter(d.did, d.dname, d.dstage); break;
      case "relationArchive":
        if(typeof openRelationArchive === "function") openRelationArchive("distill_" + d.did, d.dname, "packages");
        break;
      case "showProvenance": api.showProvenance(d.did, d.dname); break;
      case "showWorldbook": api.showWorldbook(d.did); break;
      case "runAudit": api.runAudit(d.did); break;
      case "auditFix": api.auditFix(d.did, d.dname, idx); break;
      case "runProbes": api.runProbes(d.did); break;
      case "showLedgerReport": api.showLedgerReport(d.did); break;
      case "restoreBackup": api.restoreBackup(d.did, d.dname); break;
      case "exportPkg": api.exportPkg(d.did); break;
      case "exportPkgFull": api.exportPkg(d.did, {includeQuotes: true}); break;
      case "qaAnswer": api.qaAnswer(d.dqid, d.dv); break;
      case "requestChange": api.requestChange(d.did, d.dname); break;
      case "polishCard": api.polishCard(d.did, d.dname); break;
      case "playground":
        if(typeof DISTILL_PLAYGROUND !== "undefined") DISTILL_PLAYGROUND.open(d.did, d.dname);
        break;
      case "dynamicGreeting": api.dynamicGreeting(d.did, d.dname); break;
      case "chat":
        if(typeof chatWith === "function") chatWith("distill_" + d.did, d.dname);
        break;
      case "autoExtractFacts": api.autoExtractFacts(d.did, d.dname); break;
      case "editFact": api.editFact(d.did, d.dname, idx); break;
      case "deleteFact": api.deleteFact(d.did, d.dname, idx); break;
      case "saveFact": api.saveFact(d.did, d.dname, idx); break;
      case "addFact": api.addFact(d.did, d.dname); break;
      case "recompileCard": api.recompileCard(d.did, d.dname); break;
      case "showStyles": api.showStyles(); break;
      case "showStyleDetail": api.showStyleDetail(d.did); break;
      case "useStyle": api.useStyle(d.did); break;
      case "deleteStyle":
        if(await uiConfirm("删除文风卡", "删除这张文风卡？", "删除")){ DISTILL_STYLE.deleteCard(d.did); api.showStyles(); }
        break;
    }
  }catch(err){ failNotice(act, err); }
}
/* 关系档案从收录架打开后，返回键回到剧本包列表（不丢蒸馏页）。 */
window.distillBackToPackages = function(){ S.step = 5; render(); };
if(typeof document !== "undefined" && document && typeof document.addEventListener === "function"){
  document.addEventListener("click", onDelegatedClick);
  document.addEventListener("click", onPauseClick);
  document.addEventListener("change", onImportChange);
}

try{ seedBuiltinPackages(); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
return api;
})();
