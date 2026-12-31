/* 浮生 · app 分段 05：世界书编辑、编辑器 token 计数器、正则替换、任务管理
 * v41 从 app.js 原样迁出（原 app.js 第 937–1378 行，代码未改动）。经典脚本：顶层 function 仍是全局，
 * 顶层 const/let 进共享的全局词法作用域（其它脚本可按裸名访问，但不挂 window）。
 * 加载顺序见 index.html：js/app_*.js 按编号紧挨在 app.js 之前，顺序即原 app.js 内的先后。 */
/* ================= 世界书编辑 ================= */
/* ============ 编辑器 token 计数器 (对标 C.AI/Janitor: 实时用量条, 80%/100% 两档告警) ============ */
window.tokCount = (inputId, outId)=>{
const ids = Array.isArray(inputId) ? inputId : [inputId];
const out = document.getElementById(outId);
// 注意: RP_PROMPT 是顶层 const, 不挂 window, 用 typeof 判存在
if(!out || typeof RP_PROMPT === "undefined") return;
let txt = "";
ids.forEach(id=>{ const el = document.getElementById(id); if(el) txt += (el.value || "") + "\n"; });
const n = RP_PROMPT.estTokens(txt);
const max = (getRpCfg().maxContext || 8192);
const pct = Math.min(100, Math.round(n / max * 100));
const cls = pct >= 100 ? "over" : (pct >= 80 ? "warn" : "");
out.innerHTML = `<div class="tokbar"><div class="tokbar-fg ${cls}" style="transform:scaleX(${(pct)/100})"></div></div>`
+ `<span class="toknum ${cls}">约 ${n} / ${max} tokens${pct >= 100 ? " · 已超上下文窗口！" : (pct >= 80 ? " · 接近上限" : "")}</span>`;
};
/* 世界书管理器的存储键。导入卡全部共用 runId="imported", 必须按卡隔离, 否则 A 卡
   写的条目会串进 B 卡的 prompt(键规则见 rp/scope.js)。name 省略时退回当前聊天那张卡
   (loreEditor 的调用链上, 聊天抽屉传 CHAT.runId; 产物页传的是蒸馏 RUN.run_id, 天然按书隔离)。 */
const loreNameOf = (runId, name)=> name || ((typeof CHAT !== "undefined" && CHAT && CHAT.runId === runId) ? CHAT.name : null);
const loreKey = (runId, name)=> RP_SCOPE.key("nd_lore_", runId, loreNameOf(runId, name));
const getLore = (runId, name)=>{
  try{
    /* 坏数据守卫: 存储顶层可能是 JSON 对象/标量(历史脏数据/手改), RP_SCOPE.read
       只兜解析失败不兜类型, 直接外流会让 arr.map/length 崩整页 */
    const v = RP_SCOPE.read(loreKey(runId, name), RP_SCOPE.legacyKey("nd_lore_", runId));
    return Array.isArray(v) ? v : [];
  }
  catch(e){ return []; }
};
const loreForWrite = runId=>{
  try{ return RP_SCOPE.readStrict(loreKey(runId), RP_SCOPE.legacyKey("nd_lore_", runId)); }
  catch(e){ rpToastOnce("世界书读取失败，已取消修改"); return null; }
};
const saveLore = (runId, arr, name)=>{
  /* P1-8: 世界书增删改在 inline onclick 里调 saveLore，原先裸抛无提示且中断 renderLoreList */
  /* 返回写入是否成功；显式卡名使延迟操作与读侧使用同一存储键。 */
  try{ RP_SCOPE.write(loreKey(runId, name), arr); return true; }
  catch(e){ rpToastOnce(isQuotaErr(e) ? "存储空间已满，世界书保存失败" : "世界书保存失败"); return false; }
};
/* 世界书双层只读接口：个人层覆盖蒸馏/导入层同触发词条目。
 * 个人层对象仍按原样落盘；layer/overrides 只写在合并结果，便于 UI 展示且不污染来源。 */
function loreLayerKeys(e){
  e = e || {};
  var raw = [];
  [e.key, e.keys, e.trigger_keywords].forEach(function(v){
    if(Array.isArray(v)) raw = raw.concat(v); else if(v != null) raw.push(v);
  });
  return raw.map(function(x){ return String(x == null ? "" : x).trim().toLowerCase(); }).filter(Boolean);
}
function loreLayerId(e, i){ return String((e && (e.id || e.uid)) || "lower-" + i); }
function loreLayerOverlap(a, b){
  var ak = loreLayerKeys(a), bk = loreLayerKeys(b), seen = {};
  ak.forEach(function(k){ seen[k] = 1; });
  return bk.some(function(k){ return !!seen[k]; });
}
function mergeLoreLayers(personal, lower){
  var top = (Array.isArray(personal) ? personal : []).filter(Boolean);
  var base = (Array.isArray(lower) ? lower : []).filter(Boolean);
  var covered = {};
  base.forEach(function(b, i){
    var bid = loreLayerId(b, i);
    if(top.some(function(u){ return loreLayerOverlap(u, b); })) covered[bid] = 1;
  });
  var out = top.map(function(e){
    var x = Object.assign({}, e); x.layer = "personal";
    x.overrides = base.filter(function(b, i){ return loreLayerOverlap(e, b); }).map(function(b, i){ return loreLayerId(b, i); });
    return x;
  });
  base.forEach(function(e, i){
    var id = loreLayerId(e, i);
    if(covered[id]) return;
    var x = Object.assign({}, e); x.layer = "distilled"; x.overrides = [];
    out.push(x);
  });
  return out;
}
function lowerLoreFor(runId){
  try{
    var run = (((window.__DATA__ || {}).runs || {})[runId]) || {};
    var out = [];
    [run.worldbook, run.worldBook, run.worldBookEntries].forEach(function(v){ if(Array.isArray(v)) out = out.concat(v); });
    var wc = window["__WORLDCARD_" + runId];
    if(wc && Array.isArray(wc.worldBookEntries)) out = out.concat(wc.worldBookEntries);
    return out.filter(Boolean);
  }catch(e){ return []; }
}
window.ND_LORE_LAYERS = {
  keys: loreLayerKeys,
  merge: mergeLoreLayers,
  lowerFor: lowerLoreFor,
  restore: function(personal, lowerId, lower){
    var base = Array.isArray(lower) ? lower : [];
    return (Array.isArray(personal) ? personal : []).filter(function(e){
      if(!e) return false;
      var explicit = Array.isArray(e.overrideOf) && e.overrideOf.indexOf(String(lowerId)) >= 0;
      return !(explicit || (base.some(function(b, i){ return loreLayerId(b, i) === String(lowerId) && loreLayerOverlap(e, b); })));
    });
  }
};
const loreBack = {to:null};
window.loreEditor = (runId, backTo)=>{
__backAction = ()=>loreGoBack();
document.body.classList.remove("chatmode","immersive"); /* P2-1: 切页同时清 immersive, 不留残 */
loreBack.to = backTo || "more";
const run = ((window.__DATA__||{}).runs||{})[runId]||{};
titleEl.textContent = "世界书管理"; subEl.textContent = (run.novel ? run.novel + " · " : "") + "自建条目进 prompt";
renderLoreList(runId);
};
/* 世界书条目归一化展示 (Janitor schema; 老条目缺字段给默认值) */
function normLore(e, i){
if(typeof RP_LOREBOOK !== "undefined") return RP_LOREBOOK.normalize(e, i);
return {name: e.title||"", key: e.keys||e.trigger_keywords||[], content: e.content||"", knowers: Array.isArray(e.knowers) ? e.knowers : [],
comment: "", keysecondary: [], selectiveLogic: 0, case_sensitive: false, matchWholeWords: true,
minMessages: 0, constant: !!e.constant, enabled: e.enabled!==false, probability: 100, priority: i+1,
inclusionGroup: [], groupWeight: 100, prioritizeInclusion: false, placement: "default",
placementPosition: "after", depth: null};
}
/* v41 空态：世界书条目没写标题时不再满屏「无标题」——依次取 备注 → 第一个触发词 → 正文开头 → 「条目 N」 */
function loreTitle(n, i){
  n = n || {};
  const t = String(n.name || n.title || n.comment || "").trim();
  if(t) return t;
  const k = (Array.isArray(n.key) ? n.key : (Array.isArray(n.keys) ? n.keys : [])).map(x=>String(x||"").trim()).filter(Boolean);
  if(k.length) return k[0];
  const c = String(n.content || "").replace(/\s+/g, " ").trim();
  if(c) return c.length > 14 ? c.slice(0, 14) + "…" : c;
  return "条目 " + ((i|0) + 1);
}
function renderLoreList(runId){
const __kp = __scrollKeepBegin("lore|" + runId);
__backAction = ()=>loreGoBack();
const arr = getLore(runId);
const lower = lowerLoreFor(runId);
const __ir = loreImportReportCache[runId] || null;
const __dr = loreDryrunCache[runId] || null;
const __lowerRows = lower.map((e, i)=>{
  const lowerId = String(e.id || e.uid || "lower-" + i);
  const n = normLore(e, i);
  const covered = arr.some(u=>loreLayerOverlap(u, e));
  return `<div class="card"><div class="row"><div style="flex:1"><div class="name">${esc(loreTitle(n,i))} <span class="badge">蒸馏层</span>${covered ? ' <span class="badge warn">已被个人覆盖</span>' : ""}</div><div class="meta">只读下层 · 触发词：${esc((n.key||[]).join("、")||"无")} · 约 ${RP_PROMPT.estTokens(n.content||"")} tok</div></div></div>${covered ? `<div class="btnrow" style="margin-top:8px"><button class="btn ghost" onclick="loreRestoreLower('${jq(runId)}','${jq(lowerId)}')">撤销覆盖，恢复这条下层</button></div>` : ""}</div>`;
}).join("");
view.innerHTML = `<button class="back" onclick="loreGoBack()">${icon("back")} 返回</button>
<div class="btnrow" style="margin-bottom:10px"><button class="btn" onclick="loreForm('${jq(runId)}')">${icon("plus")} 新增条目</button><button class="btn ghost" onclick="loreDryRun('${jq(runId)}')">${icon("chart")} 试跑 / 触发诊断</button><button class="btn" onclick="importStLore('${jq(runId)}')">导入 ST 世界书</button><button class="btn ghost" onclick="exportStLore('${jq(runId)}')">导出 ST 世界书</button></div>
<div class="hint">个人层优先覆盖蒸馏层同触发词条目；下层被覆盖时仍在这里可见，并可撤销覆盖。常驻条目会受单轮数量与总预算限制。</div>
${__ir ? `<div class="hint">最近导入报告：成功 ${__ir.success.length} 项 · 跳过 ${__ir.skipped.length} 项 · 降级 ${__ir.degraded.length} 项${__ir.skipped.concat(__ir.degraded).map(x=>" · " + esc(x.reason)).join("")}</div>` : ""}
${__dr ? `<div class="hint">上次试跑：<b>${esc(__dr.sample.replace(/\s+/g, " ").slice(0, 30) || "（空）")}${__dr.sample.length > 30 ? "…" : ""}</b> · 注入 ${__dr.selected.length}/${__dr.diagnostics.length} 条 · 约 ${__dr.used}/${__dr.budget} tok <button class="btn ghost" style="padding:2px 8px" onclick="loreDryRun('${jq(runId)}')">重跑</button></div>` : ""}
${arr.length ? "" : `<div class="empty">还没有世界书条目<br><button class="btn" style="margin-top:10px" onclick="loreForm('${jq(runId)}')">${icon("plus")} 去创建第一条</button></div>`}
${arr.map((e,i)=>{
const n = normLore(e,i);
const grp = (n.inclusionGroup||[]).join("、");
const __overTxt = lower.some(x=>loreLayerOverlap(e, x)) ? ' <span class="badge warn">覆盖蒸馏层</span>' : "";
/* AIRP C: 试跑结论按条目 id 回显（只读缓存, 不写存储） */
const __d = __dr && __dr.byId ? __dr.byId[n.id] : null;
const __dTxt = __d ? `<div class="meta" style="color:var(--warn)">试跑·${esc(LORE_REASON_LABEL[__d.reason] || __d.reason)}${__d.reason === "matched" ? (" · 约" + __d.tokens + " tok") : ""}${__d.primaryHits && __d.primaryHits.length ? " · 命中词：" + esc(__d.primaryHits.concat(__d.secondaryHits || []).join("、")) : ""}</div>` : "";
return `<div class="card"><div class="row"><div style="flex:1">
<div class="name">${esc(loreTitle(n,i))} ${n.constant?'<span class="badge warn">常驻</span>':""} ${!n.enabled?'<span class="badge">停用</span>':""}${grp?` <span class="badge">互斥组:${esc(grp)}</span>`:""}${__overTxt}</div>${__dTxt}
<div class="meta">${(n.knowers&&n.knowers.length)?`🔒 知情：${esc(n.knowers.join("、"))} · `:""}触发词：${esc((n.key||[]).join("、")||"无")} · P${n.priority} · 概率 ${n.probability}%${n.minMessages?` · ${n.minMessages}条后激活`:""}${n.placement!=="default"?` · 锚定:${esc(n.placement)}`:""} · 约 ${RP_PROMPT.estTokens(n.content||"")} tok</div>
</div></div>
<div class="btnrow" style="margin-top:8px">
<button class="btn ghost" onclick="loreMove('${jq(runId)}',${jq(i)},-1)"${i===0?" disabled":""}>↑</button>
<button class="btn ghost" onclick="loreMove('${jq(runId)}',${jq(i)},1)"${i===arr.length-1?" disabled":""}>↓</button>
<button class="btn ghost" onclick="loreForm('${jq(runId)}',${jq(i)})">编辑</button>
<button class="btn ghost" onclick="loreToggle('${jq(runId)}',${jq(i)})">${!n.enabled?"启用":"停用"}</button>
<button class="btn danger" onclick="loreDel('${jq(runId)}',${jq(i)})">删除</button>
</div></div>`;}).join("") || `<div class="empty">还没有自建条目<br><button class="btn" style="margin-top:10px" onclick="loreForm('${jq(runId)}')">新增第一条</button></div>`}${__lowerRows}`;
__scrollKeepEnd(__kp);
}
/* 上移/下移: 交换位置后重算 priority=index+1 (Janitor: priority 由排序派生, 无数字输入框) */
window.loreMove = (runId, i, dir)=>{
const a = loreForWrite(runId); if(!a) return;
const j = i + dir;
if(j < 0 || j >= a.length) return;
const t = a[i]; a[i] = a[j]; a[j] = t;
a.forEach((e, k)=>{ if(e) e.priority = k + 1; }); /* null 脏条目不崩 */
saveLore(runId, a); renderLoreList(runId);
};
window.loreGoBack = ()=>{ loreBack.to==="chat" ? showChat() : setTab("more"); };
window.loreToggle = (runId, i)=>{ const a = loreForWrite(runId); if(!a) return; const it = a[i]; if(!it) return; it.enabled = it.enabled===false ? true : false; saveLore(runId, a); renderLoreList(runId); };
window.loreRestoreLower = (runId, lowerId)=>{
  const a = loreForWrite(runId); if(!a) return;
  const next = window.ND_LORE_LAYERS.restore(a, lowerId, lowerLoreFor(runId));
  if(next.length === a.length){ rpToast("这条下层没有个人覆盖"); return; }
  if(!saveLore(runId, next)) return;
  renderLoreList(runId); rpToast("已撤销个人覆盖，下层条目恢复");
};
/* SillyTavern 世界书(JSON, entries 字典) -> 本机条目 (字段映射见 RP_LOREBOOK.importST, 规格 1.5) */
/* 老兜底: RP_LOREBOOK 未加载时用 */
function stLoreToEntries(d){
var raw = d && d.entries;
if(!raw) return null;
var list = Array.isArray(raw) ? raw : Object.keys(raw).map(function(k){ return raw[k]; });
var out = [];
list.forEach(function(e){
if(!e || !e.content) return;
var keys = (e.key||[]).concat(e.keysecondary||[]).map(function(x){ return String(x||"").trim(); }).filter(Boolean);
out.push({title: (e.comment||"").trim() || keys[0] || (String(e.content).replace(/\s+/g," ").trim().slice(0,14) || "无标题"), keys: keys,
content: String(e.content), priority: 60,
constant: !!e.constant, enabled: !e.disable, id: "st"+Date.now()+Math.floor(Math.random()*1e6)});
});
return out.length ? out : null;
}
const loreImportReportCache = {};
function convertStLoreWithReport(d){
  const raw = d && d.entries;
  const list = Array.isArray(raw) ? raw : (raw && typeof raw === "object" ? Object.keys(raw).map(k=>raw[k]) : []);
  const report = {success:[], skipped:[], degraded:[]};
  list.forEach((e, i)=>{
    if(!e || !String(e.content || e.entry || e.text || "").trim()) report.skipped.push({index:i, reason:"缺少正文，已跳过"});
    const p = e && e.position;
    if(p != null && !([0,1,2,3,4].indexOf(p) >= 0 || ["before_char","after_char","before_an","after_an"].indexOf(String(p).toLowerCase()) >= 0))
      report.degraded.push({index:i, reason:"插入位置无法映射，已降级为默认位置"});
    if(e && String(e.content || e.entry || e.text || "").trim()) report.success.push({index:i, reason:"已转换为本机世界书条目"});
  });
  let imported = null;
  try{ imported = (typeof RP_LOREBOOK !== "undefined") ? RP_LOREBOOK.importST(d) : stLoreToEntries(d); }catch(e){ imported = null; }
  return {imported: imported || [], report: report};
}
window.convertStLoreWithReport = convertStLoreWithReport;
window.importStLore = (runId)=>{
const inp = document.createElement("input"); inp.type = "file"; inp.accept = ".json,application/json";
inp.onchange = ()=>{
const f = inp.files[0]; if(!f) return;
const rd = new FileReader();
rd.onload = ()=>{
try{
const d = JSON.parse(rd.result);
const converted = convertStLoreWithReport(d);
const es = converted.imported;
if(!es || !es.length){ rpToast("解析失败: 不是 ST 世界书格式；已跳过 " + converted.report.skipped.length + " 条"); return; }
let a = loreForWrite(runId); if(!a) return; es.forEach(function(e){ a.push(e); });
if(typeof RP_LOREBOOK !== "undefined") a = RP_LOREBOOK.normalizeAll(a);
if(!saveLore(runId, a)) return; /* 写失败(配额等)不当报成功, saveLore 已弹失败提示 */
loreImportReportCache[runId] = converted.report;
renderLoreList(runId);
rpToast("已导入 " + es.length + " 条世界书；导入报告：成功 " + converted.report.success.length + " 条，跳过 " + converted.report.skipped.length + " 条，降级 " + converted.report.degraded.length + " 条");
}catch(e){ rpToast("解析失败: " + e.message); }
};
rd.readAsText(f);
};
inp.click();
};
/* ST 正则导出(JSON 数组): stRuleToScript, 与 stRegexToRules 互逆, 可导回 ST */
window.exportStRegex = ()=>{
const a = getRegexUI(RX_CTX.runId, RX_CTX.name).filter(Boolean); /* 脏 null 条目不导出成假脚本 */
if(!a.length){ rpToast("没有可导出的正则规则"); return; }
downloadJson("regex_st.json", a.map(stRuleToScript));
rpToast(`已导出 ${a.length} 条正则 (ST 格式)`);
};
window.loreDel = async (runId, i)=>{ if(!(await uiConfirm("删除世界书", "删除这条世界书？", "删除"))) return; const a = loreForWrite(runId); if(!a) return; a.splice(i,1); if(saveLore(runId, a)) renderLoreList(runId); };
/* ST 世界书导出(JSON): RP_LOREBOOK.exportST 的逆操作, 可导回 ST */
window.exportStLore = (runId)=>{
if(typeof RP_LOREBOOK === "undefined" || !RP_LOREBOOK.exportST){ rpToast("世界书模块未加载"); return; }
const a = getLore(runId);
if(!a.length){ rpToast("没有可导出的世界书条目"); return; }
if(!downloadJson("lorebook_st.json", RP_LOREBOOK.exportST(a))) return;
rpToast(`已导出 ${a.length} 条世界书 (ST 格式)`);
};
/* ================= AIRP C: 世界书试跑 / 触发诊断 =================
 * 同一个触发内核 (RP_LOREBOOK.dryRun) 跑一遍样例输入, 逐条给出“为什么进/为什么没进”,
 * 并预览真正会拼进 prompt 的正文与预算用量。纯只读: 不写 localStorage、不改条目。
 * 结论只缓存在内存 ({runId: result}), 供列表页回显, 关掉页面即失。 */
const LORE_REASON_LABEL = {
  matched: "命中注入",
  disabled: "已停用",
  "condition-failed": "条件未满足",
  "knower-filtered": "知情人隔离",
  "no-primary-hit": "主词未命中",
  "secondary-failed": "次级词不符",
  "budget-exceeded": "超预算",
  "hit-limit": "超单轮上限",
  "probability-rejected": "概率 0% 不会触发",
  "group-filtered": "互斥组未选中"
};
const loreDryrunCache = {};
/* 默认预算与 prompt.js 同口径: min(900, 可用预算 * loreRatio)。取不到配置时用 900。 */
const loreDryrunBudget = ()=>{
  try{
    const cfg = (typeof getRpCfg === "function") ? getRpCfg() : {};
    const maxCtx = (cfg && cfg.maxContext) || 8192;
    const reserve = (cfg && cfg.respTokens) || 512;
    const avail = Math.max(1024, maxCtx - reserve - 200);
    const preset = (typeof RP_PROMPT !== "undefined" && RP_PROMPT.PRESETS &&
      RP_PROMPT.PRESETS[(cfg && cfg.preset) || "classic"]) || null;
    const ratio = (preset && preset.loreRatio) || 0.2;
    return Math.min(900, Math.floor(avail * ratio));
  }catch(e){ return 900; }
};
/* 当前对话里“会参与世界书扫描”的历史。扫描窗口由条目 depth 决定(默认末 4 条)。 */
const loreDryrunHistory = ()=>{
  try{
    const k = (typeof CHAT === "undefined" || !CHAT || !CHAT.runId) ? null
      : (CHAT.mode === "group" ? (typeof groupKey === "function" ? groupKey(CHAT.runId, CHAT.members || []) : null)
      : (CHAT.mode === "traverse" ? "nd_travchat_" + CHAT.travId : "nd_chat_" + CHAT.runId + "_" + CHAT.name));
    if(!k) return [];
    const h = (typeof getHistSafe === "function") ? getHistSafe(k)
      : (typeof getHist === "function" ? getHist(k) : []);
    return (Array.isArray(h) ? h : []).filter(m=>m && m.content).map(m=>({role: m.role, content: String(m.content)}));
  }catch(e){ return []; }
};
/* 标题旁的“真跑会不会擤骰”提示: 试跑不擤骰, 这里让用户知道真实触发还有概率門 */
const LORE_PROB_NOTE = (d)=>{
  if(!d || d.reason !== "matched" || d.probability == null || d.probability >= 100) return "";
  return `<span class="meta">（真跑有 ${d.probability}% 概率抽掷）</span>`;
};
window.loreDryRun = (runId, presetSample)=>{
  __backAction = ()=>renderLoreList(runId);
  const arr = getLore(runId);
  titleEl.textContent = "世界书试跑";
  subEl.textContent = "样例输入 → 逐条触发原因 → 注入预览";
  const cache = loreDryrunCache[runId] || null;
  /* presetSample: 从聊天诊断页带过来的本轮输入, 优先于上次试跑样例 */
  const sample = (presetSample != null && presetSample !== "") ? String(presetSample)
    : ((cache && cache.sample) || "");
  const budget = (cache && cache.budget) || loreDryrunBudget();
  view.innerHTML = `<button class="back" onclick="renderLoreList('${jq(runId)}')">${icon("back")} 返回列表</button>
<div class="card"><div class="name">样例输入</div>
<div class="meta">贴一段你可能会说的话，或点下面按钮拿最近聊天。试跑不会真发消息。</div>
<textarea id="lr_sample" style="width:100%;min-height:96px;margin-top:6px;background:var(--bg2);border:1px solid var(--line);color:var(--ink);border-radius:8px;padding:10px" placeholder="如：我们去大观园逛逛，顺便见见紫鹃">${esc(sample)}</textarea>
<div class="field" style="margin-top:8px"><label>世界书预算 tokens（真跑取 min(900, 可用预算×预设占比)，这里可临时改）</label><input id="lr_budget" type="number" min="0" step="50" value="${budget}"></div>
<div class="btnrow"><button class="btn" onclick="loreDryRunRun('${jq(runId)}')">${icon("chart")} 试跑</button><button class="btn ghost" onclick="loreDryRunFill('${jq(runId)}')">用最近聊天填充</button></div>
<div class="hint">共 ${arr.length} 条世界书条目参与试跑；知情人隔离按当前角色（${esc((typeof CHAT!=="undefined" && CHAT && CHAT.name) || "—")}）判定。</div>
</div>
<div id="lr_out">${cache ? loreDryrunResultHTML(cache, arr) : `<div class="empty">上面填好样例后点“试跑”，这里会逐条列出命中/未命中的原因，并预览真正会拼进 prompt 的正文。</div>`}</div>`;
  window.scrollTo(0,0);
};
window.loreDryRunFill = (runId)=>{
  const h = loreDryrunHistory();
  const txt = h.slice(-4).map(m=>m.content).join("\n");
  const el = document.getElementById("lr_sample");
  if(el){ el.value = txt; }
  if(!txt) rpToast("这个聊天还没有历史消息，先手动输入样例吧");
};
window.loreDryRunRun = (runId)=>{
  const arr = getLore(runId);
  const out = document.getElementById("lr_out");
  if(!out) return;
  if(!arr.length){ out.innerHTML = `<div class="card"><div class="empty">还没有世界书条目，先去新增几条再来试跑。</div></div>`; return; }
  if(typeof RP_LOREBOOK === "undefined" || typeof RP_LOREBOOK.dryRun !== "function"){
    out.innerHTML = `<div class="card"><div class="empty">世界书模块未加载，试跑不可用。</div></div>`; return;
  }
  const sampleEl = document.getElementById("lr_sample");
  const budgetEl = document.getElementById("lr_budget");
  const sample = sampleEl ? sampleEl.value : "";
  let budget = parseInt(budgetEl && budgetEl.value);
  if(!isFinite(budget) || budget < 0) budget = loreDryrunBudget();
  if(!String(sample).trim()){ rpToast("先填一段样例输入再试跑"); return; }
  const knower = (typeof CHAT !== "undefined" && CHAT && !CHAT.mode ? CHAT.name : (CHAT && CHAT.name)) || "";
  const hist = loreDryrunHistory();
  let res;
  try{
    /* 历史非空时用消息数组, 让条目的 depth 扫描窗口生效; 样例文本追加到最后一条 user。 */
    const msgs = hist.slice().concat([{role: "user", content: String(sample)}]);
    res = RP_LOREBOOK.dryRun(normalizeLoreAll(arr), msgs, {budget: budget, knower: knower, msgCount: msgs.length});
  }catch(e){
    out.innerHTML = `<div class="card"><div class="empty">试跑出错：${esc(e && e.message || e)}</div></div>`;
    return;
  }
  res.sample = String(sample);
  res.byId = {};
  res.diagnostics.forEach(d=>{ res.byId[d.id] = d; });
  loreDryrunCache[runId] = res;
  out.innerHTML = loreDryrunResultHTML(res, arr);
};
/* 条目归一化: 与真跑同一套 (RP_LOREBOOK.normalizeAll), 缺模块时退回 normLore */
function normalizeLoreAll(arr){
  if(typeof RP_LOREBOOK !== "undefined" && RP_LOREBOOK.normalizeAll) return RP_LOREBOOK.normalizeAll(arr);
  return arr.map((e,i)=>normLore(e,i));
}
function loreDryrunResultHTML(res, arr){
  if(!res) return "";
  /* 条目 id 回退: normalize 会给无 id 条目自动生成新 id, 回显时按标题索引兼容老数据 */
  const list = res.diagnostics.map((d, ix)=>{
    const label = d.name || d.title || (arr[ix] && loreTitle(normLore(arr[ix], ix), ix)) || "条目 " + (ix + 1);
    const hits = (d.primaryHits || []).concat(d.secondaryHits || []);
    const detail = d.reasonDetail ? `（${esc(d.reasonDetail)}）` : "";
    const hitTxt = hits.length ? `<div class="kv">命中词：${esc([...new Set(hits)].join("、"))}</div>` : "";
    return `<div class="storow"><span>${esc(label)}</span>`
      + `<span>${d.selected ? "✅ " : "⛔ "}${esc(LORE_REASON_LABEL[d.reason] || d.reason || "—")}${detail}`
      + `${d.selected ? " · 约" + (Number(d.tokens) || 0) + " tok" : ""}${LORE_PROB_NOTE(d)}</span></div>${hitTxt}`;
  }).join("");
  const selCount = res.diagnostics.filter(d=>d.selected).length;
  const segs = res.text ? res.text.split("\n").filter(Boolean) : [];
  const placedKeys = Object.keys(res.placed || {});
  const placedHTML = placedKeys.length
    ? placedKeys.map(k=>`<div class="kv">锚定到「${esc(k)}」段：<pre style="white-space:pre-wrap;margin:4px 0 0">${esc(res.placed[k])}</pre></div>`).join("")
    : "";
  const pct = res.budget > 0 ? Math.min(100, Math.round(res.used / res.budget * 100)) : 0;
  return `<div class="card"><div class="name">试跑结果</div>`
    + `<div class="meta">样例：${esc((res.sample || "").replace(/\s+/g, " ").slice(0, 60))}${(res.sample || "").length > 60 ? "…" : ""}</div>`
    + `<div class="storow"><span>注入 ${selCount} / ${res.diagnostics.length} 条（单轮上限 ${res.hitLimit}）</span><span>约 ${res.used} / ${res.budget} tok · ${pct}%</span></div>`
    + `<div class="tokbar"><div class="tokbar-fg ${pct >= 100 ? "over" : (pct >= 80 ? "warn" : "")}" style="transform:scaleX(${pct / 100})"></div></div>`
    + `<div class="name" style="font-size:calc(12px * var(--fs));margin-top:8px">逐条触发原因</div>`
    + (list || `<div class="empty">没有条目参与试跑</div>`)
    + `<div class="name" style="font-size:calc(12px * var(--fs));margin-top:10px">注入正文预览</div>`
    + (segs.length
      ? `<pre style="white-space:pre-wrap;font-size:calc(12px * var(--fs));background:var(--card2);color:var(--ink-dim);border:1px solid var(--line);border-radius:10px;padding:10px;margin:6px 0">${esc(res.text)}</pre>`
      : `<div class="empty">本轮没有条目进入世界书默认段（可能全部未命中或被预算裁掉）</div>`)
    + placedHTML
    + `<div class="meta" style="margin-top:6px">试跑不掷骰、不写存储；真正发送时概率与预算仍以当轮实际值为准。</div></div>`;
}

window.loreForm = (runId, i)=>{
__backAction = ()=>renderLoreList(runId);
const _ll = getLore(runId);
const _isNew = (i==null || !_ll[i]);
const n = normLore(_isNew ? {} : _ll[i], (i==null ? _ll.length : i));
const grpStr = (n.inclusionGroup||[]).join("、");
const logicOpts = [[0,"AND ANY（任一次级命中即纳入）"],[1,"NOT ALL（次级全命中才排除）"],[2,"NOT ANY（任一次级命中即排除）"],[3,"AND ALL（次级全命中才纳入）"]]
.map(o=>`<option value="${o[0]}"${n.selectiveLogic===o[0]?" selected":""}>${o[1]}</option>`).join("");
const placeOpts = [["default","默认（世界书段）"],["personality","人设段"],["scenario","场景段"],["exampleDialogs","示例对话段"]]
.map(o=>`<option value="${o[0]}"${n.placement===o[0]?" selected":""}>${o[1]}</option>`).join("");
titleEl.textContent = (_isNew?"新增":"编辑") + "世界书条目"; subEl.textContent = "";
/* AI 帮填上下文：小说名 */
const _loreNovel = ((((window.__DATA__||{}).runs||{})[runId]||{}).novel)||"";
const _loreCtx = "世界书条目" + (_loreNovel?("，出自小说《"+_loreNovel+"》"):"") + "；条目内容会被注入 AI 的 prompt";
view.innerHTML = `<button class="back" onclick="renderLoreList('${jq(runId)}')">${icon("back")} 返回列表</button>
<div class="field"><label>标题${RP_AIFILL.btn("l_title","世界书条目标题","2~8个字的人物名/地点名/势力名/物品名",_loreCtx)}</label><input id="l_title" value="${esc(n.name||"")}"></div>
<div class="field"><label>触发词（逗号/顿号分隔，消息里出现即触发；可用 /正则/flags 写法）${RP_AIFILL.btn("l_keys","世界书触发词","逗号/顿号分隔；根据标题联想读者聊天时可能提到的相关词，5~12个",_loreCtx)}</label><input id="l_keys" value="${esc((n.key||[]).join("、"))}" placeholder="如：大观园、贾府"></div>
<div class="field"><label>内容（进 prompt 的正文）${RP_AIFILL.btn("l_content","世界书内容","100~300字的设定正文，客观叙述、设定向",_loreCtx)}</label><textarea id="l_content" oninput="tokCount('l_content','l_tok')" style="width:100%;min-height:120px;background:var(--bg2);border:1px solid var(--line);color:var(--ink);border-radius:8px;padding:10px">${esc(n.content||"")}</textarea><div class="tokline" id="l_tok"></div></div>
<div class="field"><label>优先级：第 ${n.priority} 位（在列表用 ↑↓ 调整顺序，越靠上越强）</label></div>
<div class="field"><label><input type="checkbox" id="l_const" style="width:auto" ${n.constant?"checked":""}> 常驻条目（每轮必进 prompt）</label></div>
<div class="field"><label><input type="checkbox" id="l_en" style="width:auto" ${n.enabled?"":"checked"}> 启用</label></div>
<details class="card" style="margin-top:4px"><summary style="cursor:pointer;padding:4px">高级选项（触发概率 / 互斥组 / 次级关键词 / 插入位置…）</summary>
<div style="padding:6px 2px">
<div class="field"><label>触发概率 %（0-100，掷骰决定是否注入）</label><input id="l_prob" type="number" min="0" max="100" step="1" value="${n.probability}"></div>
<div class="field"><label>最小消息数（N 条消息后才激活，0=立即）</label><input id="l_minmsg" type="number" min="0" step="1" value="${n.minMessages||0}"></div>
<div class="field"><label><input type="checkbox" id="l_case" style="width:auto" ${n.case_sensitive?"checked":""}> 区分大小写（对正则键无效）</label></div>
<div class="field"><label><input type="checkbox" id="l_whole" style="width:auto" ${n.matchWholeWords?"checked":""}> 整词匹配（king 不匹配 liking）</label></div>
<div class="field"><label>次级关键词（逗号/顿号分隔；用于纳入或排除）${RP_AIFILL.btn("l_keys2","世界书次级关键词","逗号分隔；补充的精细控制关键词，5~10个",_loreCtx)}</label><input id="l_keys2" value="${esc((n.keysecondary||[]).join("、"))}"></div>
<div class="field"><label>次级关键词逻辑</label><select id="l_logic">${logicOpts}</select></div>
<div class="field"><label>互斥组（逗号分隔；同组每次只激活一条）</label><input id="l_group" value="${esc(grpStr)}" placeholder="如：combat、social"></div>
<div class="field"><label>知情人（逗号/顿号分隔；留空=人人可知。填了则这条只会注入给这些角色的聊天——秘密不漏给不知情的人）</label><input id="l_knowers" value="${esc((n.knowers||[]).join("、"))}" placeholder="如：苏清禾、老杨头"></div>
<div class="field"><label>组内权重（同组随机挑选时的权重）</label><input id="l_gweight" type="number" min="1" step="1" value="${n.groupWeight||100}"></div>
<div class="field"><label><input type="checkbox" id="l_prioin" style="width:auto" ${n.prioritizeInclusion?"checked":""}> 组内按插入顺序而非权重挑选</label></div>
<div class="field"><label>插入位置（锚定到对应 prompt 段）</label><select id="l_place">${placeOpts}</select>
<select id="l_placepos" style="margin-top:6px"><option value="after"${n.placementPosition!=="before"?" selected":""}>该段之后</option><option value="before"${n.placementPosition==="before"?" selected":""}>该段之前</option></select></div>
<div class="field"><label>扫描深度（检测最近 N 条消息，1-10，空=默认 4）</label><input id="l_depth" type="number" min="1" max="10" value="${n.depth||""}" placeholder="默认"></div>
<div class="field"><label>备注（不进 prompt，仅自己看）${RP_AIFILL.btn("l_comment","世界书备注","一句话说明这条条目的用途，仅自己看",_loreCtx)}</label><input id="l_comment" value="${esc(n.comment||"")}"></div>
</div></details>
<div class="btnrow"><button class="btn" onclick="loreSave('${jq(runId)}',${jq(i==null?"null":i)})">保存</button></div>`;
tokCount("l_content","l_tok");
window.scrollTo(0,0);
};
window.loreSave = (runId, i)=>{
const splitKeys = (v)=> v.split(/[，,、]/).map(x=>x.trim()).filter(Boolean);
const keys = splitKeys($("#l_keys").value);
const keys2 = splitKeys($("#l_keys2").value);
const grp = splitKeys($("#l_group").value);
let prob = parseInt($("#l_prob").value); if(!isFinite(prob)) prob = 100; prob = Math.min(100, Math.max(0, prob));
let minmsg = parseInt($("#l_minmsg").value); if(!isFinite(minmsg) || minmsg < 0) minmsg = 0;
let gw = parseInt($("#l_gweight").value); if(!isFinite(gw) || gw < 1) gw = 100;
let depth = parseInt($("#l_depth").value); if(!isFinite(depth)) depth = null; else depth = Math.min(10, Math.max(1, depth));
const a = loreForWrite(runId); if(!a) return;
/* 越界陈旧索引(列表被其他入口改过)按新增处理: 与 loreForm 的 _isNew 口径一致,
   不再 a[i]=e 写出洞数组(JSON 化后变一串 null 脏条目) */
const _ix = (i == null || i < 0 || i >= a.length) ? null : i;
const previous = _ix == null ? {} : a[_ix] || {};
const e = {...previous, id: previous.id || "u"+Date.now(),
name: $("#l_title").value.trim()||"无标题", key: keys, content: $("#l_content").value.trim(),
comment: $("#l_comment").value.trim(), enabled: $("#l_en").checked, constant: $("#l_const").checked,
probability: prob, minMessages: minmsg, case_sensitive: $("#l_case").checked,
matchWholeWords: $("#l_whole").checked, keysecondary: keys2,
selectiveLogic: parseInt($("#l_logic").value)||0, inclusionGroup: grp, groupWeight: gw,
knowers: splitKeys($("#l_knowers").value),
prioritizeInclusion: $("#l_prioin").checked, placement: $("#l_place").value,
placementPosition: $("#l_placepos").value, depth: depth,
priority: (_ix==null ? a.length+1 : _ix+1)};
if(!e.content){ rpToast("内容不能为空"); return; }
const _lower = lowerLoreFor(runId);
const _overrides = _lower.filter(x=>loreLayerOverlap(e, x)).map((x,k)=>loreLayerId(x, _lower.indexOf(x)));
if(previous.placement !== e.placement || previous.placementPosition !== e.placementPosition) delete e.stPosition;
if(previous.probability !== prob && e.useProbability === false){
  e.useProbability = true; delete e.disabledProbability;
}
delete e.overrideOf;
if(_overrides.length) e.overrideOf = _overrides;
if(_ix==null) a.push(e); else a[_ix] = e;
if(!saveLore(runId, a)) return;
renderLoreList(runId);
if(i==null) achvUnlock("lore_1");
};

/* ================= 正则替换 ================= */
const regexKey = (runId, name)=> `nd_regex_${runId}_${name}`;
const getRegexUI = (runId, name)=>{ try{ const v = JSON.parse(localStorage.getItem(regexKey(runId,name)))||[]; return Array.isArray(v)?v:[]; }catch(e){return[]}};
const saveRegexUI = (runId, name, arr)=>{ try{ localStorage.setItem(regexKey(runId,name), JSON.stringify(arr)); return true; }catch(e){ try{ rpToastOnce(isQuotaErr(e) ? "存储空间已满，正则替换未保存" : "正则替换保存失败"); }catch(_){ console.warn('[fusheng]', _ && _.message || _); } return false; } };
const regexBack = {to:null};
window.regexEditor = (runId, name, backTo)=>{
__backAction = ()=>regexGoBack();
RX_CTX.runId = runId; RX_CTX.name = name;
document.body.classList.remove("chatmode","immersive"); /* P2-1: 切页同时清 immersive, 不留残 */
regexBack.to = backTo || "chat";
const names = name ? [name] : [];
renderRegexList(runId, names[0]||"");
};
/* S 级补全: 穿越抽屉的正则入口。魂穿按被附身角色名, 肉身/异世界按世界名存规则 */
window.travRegexEditor = ()=>{
const trav = (typeof RP_TRAVERSE !== "undefined") ? RP_TRAVERSE.get(CHAT.travId) : null;
if(!trav){ rpToast("穿越会话不存在"); return; }
const name = (typeof travRegexName === "function") ? travRegexName(trav)
  : ((trav.mode === "soul" && trav.charName) ? trav.charName : (trav.worldName || "穿越"));
regexEditor("trav", name, "trav");
};
function regexCharSel(runId, cur){
if(regexBack.to === "trav") return ""; /* 穿越: 角色固定, 不显示角色选择 */
const ms = (CHAT.mode==="group") ? CHAT.members : (CHAT.name ? [CHAT.name] : []);
if(!ms.length) return "";
return `<div class="field"><label>角色</label><select id="rx_char" onchange="renderRegexList('${jq(runId)}',this.value)">`
+ ms.map(n=>`<option value="${esc(n)}" ${n===cur?"selected":""}>${esc(n)}</option>`).join("") + `</select></div>`;
}
window.renderRegexList = (runId, name)=>{
const __kp = __scrollKeepBegin("regex|" + runId + "|" + name);
__backAction = ()=>regexGoBack();
if(!name){ const ms=(CHAT.mode==="group")?CHAT.members:(CHAT.name?[CHAT.name]:[]); name = ms[0]||""; }
titleEl.textContent = "正则替换"; subEl.textContent = (name? name+" · ":"") + "只做查找替换，不执行代码";
const arr = name ? getRegexUI(runId, name) : [];
view.innerHTML = `<button class="back" onclick="regexGoBack()">${icon("back")} 返回</button>
${regexCharSel(runId, name)}
<div class="btnrow" style="margin-bottom:10px"><button class="btn" onclick="importStRegex()">${icon("download")} 导入 ST 脚本</button><button class="btn ghost" onclick="exportStRegex()">导出 ST 脚本</button><button class="btn" onclick="regexForm('${jq(runId)}','${jq(name)}')">${icon("plus")} 新增规则</button></div>
<div class="field"><label><input type="checkbox" id="rx_off_all" style="width:auto" ${(()=>{try{return localStorage.getItem("nd_regex_off")==="1"?"checked":"";}catch(e){return "";}})()} onchange="regexOffToggle(this.checked)"> 停用全部正则脚本（回复卡顿时用，立即生效）</label></div>
<div class="hint">AI 回复发出前按顺序执行：查找（正则）→ 替换为。如把"好的"替换成"好"，或统一口头禅。非法正则会被跳过。</div>
${arr.map((r,i)=>`
<div class="card">${r.name?`<div class="kv" style="color:var(--gold)">${esc(r.name)}${r.flags&&r.flags!=="g"?` <span style="color:var(--ink-faint)">/${esc(r.flags)}</span>`:""}</div>`:""}<div class="name" style="font-size:calc(13px * var(--fs))">${esc(r.find||"")} <span style="color:var(--ink-faint)">→</span> ${esc(String(r.replace||"")).slice(0,60)}</div>
<div class="meta">${r.enabled===false?"停用":"启用"}${r.markdownOnly?` · <span class="badge">markdown显示时</span>`:""}${r.promptOnly&&!r.markdownOnly?` · <span class="badge">纯prompt(不执行)</span>`:""}${r.minDepth!=null?` · 深度≥${r.minDepth}`:""}${r.maxDepth!=null?` · 深度≤${r.maxDepth}`:""}</div>
<div class="btnrow" style="margin-top:8px">
<button class="btn ghost" onclick="regexForm('${jq(runId)}','${jq(name)}',${jq(i)})">编辑</button>
<button class="btn ghost" onclick="regexToggle('${jq(runId)}','${jq(name)}',${jq(i)})">${r.enabled===false?"启用":"停用"}</button>
<button class="btn danger" onclick="regexDel('${jq(runId)}','${jq(name)}',${jq(i)})">删除</button>
</div></div>`).join("") || `<div class="empty">还没有规则</div>`}`;
__scrollKeepEnd(__kp);
};
window.regexGoBack = ()=>{ showChat(); };
window.regexOffToggle = (on)=>{ try{ localStorage.setItem("nd_regex_off", on?"1":"0"); }catch(e){ rpToast("保存失败"); const el=document.getElementById("rx_off_all"); if(el) el.checked = !on; /* 写失败回滚复选框,UI 不谎报 */ return; } rpToast(on?"已停用全部正则脚本":"已恢复正则脚本"); };
window.regexToggle = (runId, name, i)=>{ const a=getRegexUI(runId,name); const it=a[i]; if(!it) return; it.enabled = it.enabled===false?true:false; saveRegexUI(runId,name,a); renderRegexList(runId,name); };
window.regexDel = async (runId, name, i)=>{ if(!(await uiConfirm("删除规则", "删除这条规则？", "删除"))) return; const a=getRegexUI(runId,name); a.splice(i,1); saveRegexUI(runId,name,a); renderRegexList(runId,name); };
let RX_CTX = {runId:null, name:null};
/* SillyTavern 正则脚本 -> 本机规则。
 * ST 语义(源码 public/scripts/extensions/regex/engine.js 实证):
 * placement: 1=用户输入, 2=AI输出, 3=斜杠命令, 5=世界书, 6=推理块。
 * 本机只处理 AI 输出显示: 要求 placement 含 2。
 * markdownOnly: 只在 markdown 显示路径执行(本机气泡是 markdown 渲染, 视为显示路径);
 * promptOnly: 只在 prompt 构建时执行, 本机无此路径, 跳过并注明。
 * minDepth/maxDepth: 按 depth 过滤(新回复 depth=0), 字段保留。
 * 支持单个脚本对象或数组( ST 可导出多个)。 */
function stRegexToRule(d){
if(!d || typeof d.findRegex !== "string") return null;
const placement = d.placement || [2];
if(placement.indexOf(2) < 0) return null;
let find = d.findRegex, flags = "g";
const m = d.findRegex.match(/^\/(.*)\/([a-z]*)$/s);
if(m){ find = m[1]; flags = ((m[2]||"").replace(/g/g,"")) + "g"; }
try{ new RegExp(find, flags); }catch(e){ return null; }
return {name: d.scriptName || "ST 导入", find: find, flags: flags,
replace: d.replaceString != null ? d.replaceString : "", enabled: !d.disabled,
markdownOnly: !!d.markdownOnly, promptOnly: !!d.promptOnly,
minDepth: (d.minDepth == null ? null : +d.minDepth),
maxDepth: (d.maxDepth == null ? null : +d.maxDepth),
trimStrings: Array.isArray(d.trimStrings) ? d.trimStrings : [],
runOnEdit: !!d.runOnEdit};
}
function stRegexToRules(d){
const list = Array.isArray(d) ? d : [d];
const out = [];
list.forEach(function(x){ const r = stRegexToRule(x); if(r) out.push(r); });
return out;
}
/* 本机正则规则 -> ST 正则脚本 (stRegexToRule 的逆操作)。
 * findRegex 写成 /find/flags 形式(ST 经典写法); placement 固定 [2](AI 输出,
 * 本机正则只处理 AI 输出显示路径)。 */
function stRuleToScript(r){
r = r || {};
return {scriptName: r.name || "novel-reader",
findRegex: "/" + (r.find || "") + "/" + (r.flags || "g"),
replaceString: r.replace != null ? r.replace : "",
disabled: r.enabled === false,
placement: [2],
markdownOnly: !!r.markdownOnly,
promptOnly: !!r.promptOnly,
minDepth: (r.minDepth == null ? null : +r.minDepth),
maxDepth: (r.maxDepth == null ? null : +r.maxDepth),
trimStrings: Array.isArray(r.trimStrings) ? r.trimStrings : [],
runOnEdit: !!r.runOnEdit};
}
window.importStRegex = ()=>{
const inp = document.createElement("input"); inp.type = "file"; inp.accept = ".json,application/json";
inp.onchange = ()=>{
const f = inp.files[0]; if(!f) return;
const rd = new FileReader();
rd.onload = ()=>{
try{
const d = JSON.parse(rd.result);
const rs = stRegexToRules(d);
if(!rs.length){ rpToast("解析失败: 不是 ST 正则脚本, 或没有作用于 AI 输出的脚本(本机正则只处理 AI 输出显示)"); return; }
const purePrompt = rs.filter(r=>r.promptOnly && !r.markdownOnly).length;
const a = getRegexUI(RX_CTX.runId, RX_CTX.name);
rs.forEach(function(r){ a.push(r); });
if(!saveRegexUI(RX_CTX.runId, RX_CTX.name, a)) return; /* 写失败不当报成功, saveRegexUI 已弹失败提示 */
renderRegexList(RX_CTX.runId, RX_CTX.name);
rpToast("已导入 " + rs.length + " 条正则" + (purePrompt ? "；其中 " + purePrompt + " 条为纯 promptOnly(只在 prompt 构建时执行)，本机无此路径，已保留但不执行" : ""));
}catch(e){ rpToast("解析失败: " + e.message); }
};
rd.readAsText(f);
};
inp.click();
};
window.regexForm = (runId, name, i)=>{
__backAction = ()=>renderRegexList(runId, name);
const _rl = getRegexUI(runId, name);
const r = (i==null || !_rl[i]) ? {find:"", replace:"", enabled:true} : _rl[i];
titleEl.textContent = (i==null?"新增":"编辑")+"正则规则"; subEl.textContent = name;
view.innerHTML = `<button class="back" onclick="renderRegexList('${jq(runId)}','${jq(name)}')">${icon("back")} 返回列表</button>
<div class="field"><label>查找（正则表达式）${RP_AIFILL.btn("x_find","正则查找式","用自然语言描述想匹配的文本，只输出正则表达式本身，不要解释","文本替换规则")}</label><input id="x_find" value="${esc(r.find||"")}" placeholder="如：好的|嗯嗯"></div>
<div class="field"><label>替换为（可用 $1 引用分组）${RP_AIFILL.btn("x_rep","正则替换文本","写替换后的文本，可用 $1 $2 引用分组，只输出替换文本","文本替换规则；查找式："+(r.find||"（未填）"))}</label><input id="x_rep" value="${esc(r.replace||"")}" oninput="tokCount('x_rep','x_tok')"><div class="tokline" id="x_tok"></div></div>
<div class="field"><label><input type="checkbox" id="x_en" style="width:auto" ${r.enabled===false?"":"checked"}> 启用</label></div>
<div class="btnrow"><button class="btn" onclick="regexSave('${jq(runId)}','${jq(name)}',${jq(i==null?"null":i)})">保存</button></div>`;
tokCount("x_rep","x_tok");
window.scrollTo(0,0);
};
window.regexSave = (runId, name, i)=>{
const find = $("#x_find").value;
if(!find){ rpToast("查找不能为空"); return; }
try{ new RegExp(find); }catch(e){ rpToast("正则写错了："+e.message); return; }
const r = {find, replace: $("#x_rep").value, enabled: $("#x_en").checked};
const a = getRegexUI(runId, name);
/* 越界陈旧索引按新增处理, 与 loreSave 同口径, 不写出洞数组 */
const _ix = (i == null || i < 0 || i >= a.length) ? null : i;
if(_ix==null) a.push(r); else a[_ix] = r;
saveRegexUI(runId, name, a); renderRegexList(runId, name);
};
/* ================= 任务管理 ================= */
const TASKS_KEY = "nd_tasks_v1";
const getTasks = ()=>{ try{ const v = JSON.parse(localStorage.getItem(TASKS_KEY))||[]; return Array.isArray(v)?v:[]; }catch(e){return[]}};
const saveTasks = (t)=>{ try{ localStorage.setItem(TASKS_KEY, JSON.stringify(t)); }catch(e){ try{ rpToastOnce(isQuotaErr(e) ? "存储空间已满，任务未保存" : "任务保存失败"); }catch(_){ console.warn('[fusheng]', _ && _.message || _); } } };

function showTasks(){
__backAction = null;
titleEl.textContent = "蒸馏任务";
subEl.textContent = "手机上排队, 发给 Muse 去跑";
const ts = getTasks();
view.innerHTML = `
<div class="btnrow"><button class="btn" onclick="taskForm()">＋ 新建任务</button></div>
<div class="hint">手机跑不了蒸馏 (要调大模型)。在这里把"想跑什么"记下来,
一键复制发给 Muse, 跑完后新版 App 会带上产物。</div>
<div id="tlist">${taskList(ts)}</div>`;
}
function taskList(ts){
return ts.map(t=>`
<div class="card task">
<div class="name">${esc(t.novel)}<span class="st">排队中</span></div>
<div class="meta">${esc(t.id)} · ${esc(t.created_at)}</div>
<div style="margin-top:6px">${(t.characters||[]).map(c=>`<span class="badge">${esc(c)}</span>`).join("")}</div>
${t.scope_chapters?`<div class="meta">章节: ${esc(t.scope_chapters)}</div>`:""}
${t.scope_scenes?`<div class="meta">场景: ${esc(t.scope_scenes)}</div>`:""}
${t.note?`<div class="meta">备注: ${esc(t.note)}</div>`:""}
<div class="btnrow">
<button class="btn ghost" onclick="copyTask('${jq(t.id)}')">复制发给 Muse</button>
<button class="btn danger" onclick="delTask('${jq(t.id)}')">删除</button>
</div>
</div>`).join("") || `<div class="empty">还没有任务, 点上面新建一个</div>`;
}
window.taskForm = ()=>{
__backAction = ()=>showTasks();
titleEl.textContent = "新建蒸馏任务"; subEl.textContent = "";
view.innerHTML = `
<div class="field"><label>小说名</label><input id="f_novel" placeholder="如: 红楼梦"></div>
<div class="field"><label>人物 (逗号分隔)</label><input id="f_chars" placeholder="如: 贾宝玉,林黛玉"></div>
<div class="field"><label>章节范围 (可选, 如 1-10)</label><input id="f_chapters" placeholder="留空=全书"></div>
<div class="field"><label>场景关键词 (可选)</label><input id="f_scenes" placeholder="如: 大观园"></div>
<div class="field"><label>备注 (可选)</label><textarea id="f_note" placeholder="其他要求…"></textarea></div>
<div class="btnrow">
<button class="btn" onclick="saveTask()">保存到队列</button>
<button class="btn ghost" onclick="showTasks()">取消</button>
</div>`;
};
window.saveTask = ()=>{
const v = (id)=> $(id).value.trim();
const novel = v("#f_novel");
if(!novel){ rpToast("请填小说名"); return;}
const ts = getTasks();
const t = {
id: "task-" + Date.now().toString(36),
novel,
characters: v("#f_chars").split(/[,，、]/).map(s=>s.trim()).filter(Boolean),
scope_chapters: v("#f_chapters"),
scope_scenes: v("#f_scenes"),
note: v("#f_note"),
status: "queued",
created_at: new Date().toLocaleString("zh-CN",{hour12:false}),
};
ts.unshift(t); saveTasks(ts); showTasks();
};
window.delTask = async (id)=>{
if(!(await uiConfirm("删除任务", "删除这个任务？", "删除"))) return;
saveTasks(getTasks().filter(t=>t.id!==id)); showTasks();
};
window.copyTask = (id)=>{
const t = getTasks().find(x=>x.id===id);
if(!t) return;
const lines = [`帮我跑个蒸馏任务:`, `小说: ${t.novel}`];
const _chs = Array.isArray(t.characters) ? t.characters : []; /* 老任务/脏数据缺 characters 不崩 */
if(_chs.length) lines.push(`人物: ${_chs.join(",")}`);
if(t.scope_chapters) lines.push(`章节范围: ${t.scope_chapters}`);
if(t.scope_scenes) lines.push(`场景: ${t.scope_scenes}`);
if(t.note) lines.push(`备注: ${t.note}`);
copyText(lines.join("\n"), "已复制, 去聊天里发给 Muse 吧");
};
function copyText(text, okMsg){
const done = ()=>rpToast(okMsg||"已复制");
if(navigator.clipboard && navigator.clipboard.writeText){
navigator.clipboard.writeText(text).then(done).catch(()=>fallbackCopy(text, done));
}else fallbackCopy(text, done);
}
function fallbackCopy(text, done){
const ta = document.createElement("textarea");
ta.value = text; ta.style.position="fixed"; ta.style.opacity="0";
document.body.appendChild(ta); ta.select();
try{ document.execCommand("copy"); done();}catch(e){ rpToast("复制失败, 请手动长按复制");}
document.body.removeChild(ta);
}

/* ================= 预设 ST 正则管理 ================= */
window.stRegexMgr = ()=>{
  if(typeof RP_PRESET === "undefined") return;
  const sel = document.getElementById("r_stpreset");
  const id = sel ? sel.value : "";
  if(!id){
    let card = null;
    try{ if(typeof RP_CARD_REGEX !== "undefined" && RP_CARD_REGEX.currentCard) card = RP_CARD_REGEX.currentCard(); }
    catch(e){ console.warn('[fusheng]', e && e.message || e); }
    if(card){ renderCardRegexOnly(); return; }
    rpToast("请先在下拉框选择一个预设。"); return;
  }
  renderStRegexList(id);
};
window.stRegexToggle = (pid, i)=>{
  const p = RP_PRESET.get(pid);
  if(!p || !p.regexScripts || !p.regexScripts[i]) return;
  const cur = p.regexScripts[i].disabled === true;
  RP_PRESET.regexSetDisabled(pid, i, !cur);
  renderStRegexList(pid);
};
window.stRegexReset = async (pid)=>{
  if(!(await uiConfirm("恢复默认", "清除这个预设的全部正则开关覆盖，恢复预设原始启用状态？", "恢复"))) return;
  RP_PRESET.regexResetDisabled(pid);
  renderStRegexList(pid);
  rpToast("已恢复预设默认正则开关");
};
/* ---- 角色卡局部正则（extensions.regex_scripts）管理 ---- */
function cardRegexFindCard(cid){
  try{
    if(typeof RP_CARDIMPORT !== "undefined" && RP_CARDIMPORT.findById){
      const c = RP_CARDIMPORT.findById(cid); if(c) return c;
    }
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  try{
    if(typeof RP_CARD_REGEX !== "undefined" && RP_CARD_REGEX.currentCard){
      const cur = RP_CARD_REGEX.currentCard();
      if(cur && String(cur.id || cur.cardId || "") === String(cid || "")) return cur;
    }
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  return null;
}
function rerenderStRegexMgrPage(){
  const sel = document.getElementById("r_stpreset");
  const pid = sel ? sel.value : "";
  if(pid && typeof RP_PRESET !== "undefined" && RP_PRESET.get && RP_PRESET.get(pid)){
    renderStRegexList(pid);
  }else{
    renderCardRegexOnly();
  }
}
window.cardRegexToggle = (cid, i)=>{
  if(typeof RP_CARD_REGEX === "undefined") return;
  const card = cardRegexFindCard(cid);
  if(!card) return;
  const list = RP_CARD_REGEX.scriptsForCard(card) || [];
  const cur = !!(list[i] && list[i].disabled === true);
  RP_CARD_REGEX.regexSetDisabled(cid, i, !cur);
  rerenderStRegexMgrPage();
};
window.cardRegexReset = async (cid)=>{
  if(typeof RP_CARD_REGEX === "undefined") return;
  if(!(await uiConfirm("恢复默认", "清除这张角色卡的全部局部正则开关覆盖，恢复角色卡原始启用状态？", "恢复"))) return;
  RP_CARD_REGEX.regexResetDisabled(cid);
  rerenderStRegexMgrPage();
  rpToast("已恢复角色卡默认正则开关");
};
/* 名称标签展示：去掉标签后的名称用于显示/搜索，标签与自动状态单独用徽标显示。 */
function regexTagMeta(rawName, overrideMap, i, activeTags){
  const T = (typeof RP_TAGS !== "undefined" && RP_TAGS) ||
    (typeof window !== "undefined" && window.RP_TAGS) || null;
  const raw = String(rawName || "");
  let parsed = {clean: raw, tags: []};
  try{ if(T && T.parseName) parsed = T.parseName(raw); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  let active = activeTags;
  if(!Array.isArray(active)){
    active = [];
    try{ if(T && T.resolveActiveTags) active = T.resolveActiveTags(); }catch(e){ active = []; }
  }
  let m = null;
  try{ if(T && T.matchName) m = T.matchName(raw, active); }catch(e){ m = null; }
  const hasOverride = !!(overrideMap && Object.prototype.hasOwnProperty.call(overrideMap, String(i)));
  const autoLabel = hasOverride ? "用户覆盖" : (m === null ? "" : (m ? "自动启用" : "自动停用"));
  return {raw: raw, clean: parsed.clean || raw, tags: parsed.tags || [],
    autoState: m === null ? "none" : (m ? "on" : "off"), autoLabel: autoLabel,
    hasOverride: hasOverride};
}
function regexTagBadgesHTML(meta){
  let s = "";
  if(meta && meta.tags && meta.tags.length){
    s += meta.tags.map(function(t){ return ' <span class="badge">🏷 ' + esc(t) + '</span>'; }).join("");
  }
  if(meta && meta.autoLabel) s += ' <span class="badge">' + esc(meta.autoLabel) + '</span>';
  return s;
}
function cardRegexSectionHTML(){
  let html = '<h2 class="sec">角色卡局部正则</h2>';
  let card = null;
  try{ if(typeof RP_CARD_REGEX !== "undefined" && RP_CARD_REGEX.currentCard) card = RP_CARD_REGEX.currentCard(); }
  catch(e){ console.warn('[fusheng]', e && e.message || e); }
  if(!card){
    return html + '<div class="hint">当前聊天未绑定导入角色卡；角色卡局部正则只在绑定该卡的聊天中生效。</div>';
  }
  const cid = String(card.id || card.cardId || "");
  const cname = String(card.name || "未命名角色卡");
  let list = [];
  try{ if(typeof RP_CARD_REGEX !== "undefined" && RP_CARD_REGEX.scriptsForCard) list = RP_CARD_REGEX.scriptsForCard(card) || []; }
  catch(e){ console.warn('[fusheng]', e && e.message || e); }
  let activeTags = [];
  try{
    const T = (typeof RP_TAGS !== "undefined" && RP_TAGS) ||
      (typeof window !== "undefined" && window.RP_TAGS) || null;
    if(T && T.resolveActiveTags) activeTags = T.resolveActiveTags();
  }catch(e){ activeTags = []; }
  let ovMap = {};
  try{ if(typeof RP_CARD_REGEX !== "undefined" && RP_CARD_REGEX._loadOff) ovMap = RP_CARD_REGEX._loadOff(cid) || {}; }
  catch(e){ ovMap = {}; }
  let on = 0;
  list.forEach(function(r){ if(r && !r.disabled) on++; });
  const off = list.length - on;
  html += '<div class="card" style="padding:10px;margin-bottom:8px">'
    + '<div class="name">' + esc(cname) + ' <span class="badge">角色卡局部</span></div>'
    + '<div class="meta">角色卡 id：' + esc(cid || "（无）") + ' · 共 ' + list.length + ' 条 · 启用 ' + on + ' 条 · 停用 ' + off + ' 条</div>'
    + '<div class="hint">来源：当前聊天绑定角色卡自带的 regex_scripts。开关以本地覆盖保存，不改原卡；切到其他角色卡/离开聊天后自动失效。</div>'
    + '<div class="btnrow" style="margin-top:8px"><button class="btn ghost" onclick="cardRegexReset(' + jq(cid) + ')">恢复角色卡默认开关</button></div>'
    + '</div>';
  if(!list.length) html += '<div class="empty">这张角色卡没有局部正则脚本</div>';
  list.forEach(function(r, i){
    if(!r) return;
    const rawName = r.scriptName || r.id || ("角色卡脚本" + (i + 1));
    const tagMeta = regexTagMeta(rawName, ovMap, i, activeTags);
    const rawFind = r.findRegex == null ? "" : String(r.findRegex);
    const rawRep = r.replaceString == null ? "" : String(r.replaceString);
    const prevFind = rawFind.length > 240 ? rawFind.slice(0, 240) + "…" : rawFind;
    const prevRep = rawRep.length > 240 ? rawRep.slice(0, 240) + "…" : rawRep;
    const pkRaw = (Array.isArray(r.placement) ? r.placement : [2]).map(function(x){
      const s = String(x);
      return s === "1" ? "用户输入" : (s === "2" ? "AI输出" : s);
    }).join("/");
    const fl = [];
    if(r.promptOnly) fl.push("promptOnly");
    if(r.markdownOnly) fl.push("markdownOnly");
    if(r.minDepth != null) fl.push("depth≥" + r.minDepth);
    if(r.maxDepth != null) fl.push("depth≤" + r.maxDepth);
    html += '<div class="card cardregex-card" data-card-id="' + esc(cid) + '" data-si="' + i + '" data-disabled="' + (r.disabled ? "1" : "0") + '" data-auto="' + esc(tagMeta.autoState) + '" data-override="' + (tagMeta.hasOverride ? "1" : "0") + '" style="padding:10px;margin-bottom:8px">'
      + '<div style="display:flex;gap:8px;align-items:center;justify-content:space-between">'
      + '<details style="flex:1;min-width:0">'
      + '<summary style="cursor:pointer;list-style:none;min-width:0">'
      + '<div style="font-size:calc(13px * var(--fs));color:var(--gold);word-break:break-all">' + esc(tagMeta.clean) + regexTagBadgesHTML(tagMeta) + ' <span class="badge">来源：角色卡局部</span></div>'
      + '<div class="meta">' + esc(r.disabled ? "停用" : "启用") + (tagMeta.autoLabel ? ' · ' + esc(tagMeta.autoLabel) : '') + ' · 位置 ' + esc(pkRaw) + (fl.length ? ' · ' + esc(fl.join(" · ")) : '') + ' · 展开/收起</div>'
      + '</summary>'
      + '<div class="meta" style="margin-top:8px;line-height:1.6;white-space:pre-wrap;word-break:break-all">'
      + '来源：角色卡局部（' + esc(cname) + ' / ' + esc(cid || "无 id") + '）<br>'
      + '状态：' + esc(r.disabled ? "停用" : "启用") + (tagMeta.autoLabel ? ' · ' + esc(tagMeta.autoLabel) : '') + '<br>'
      + 'placement：' + esc(pkRaw) + '<br>'
      + 'minDepth / maxDepth：' + esc(r.minDepth == null ? "不限" : String(r.minDepth)) + ' / ' + esc(r.maxDepth == null ? "不限" : String(r.maxDepth)) + '<br>'
      + 'promptOnly / markdownOnly：' + esc((r.promptOnly ? "是" : "否") + " / " + (r.markdownOnly ? "是" : "否")) + '<br>'
      + 'findRegex（前 240 字符）：<br>' + esc(prevFind || "（空）") + '<br>'
      + 'replaceString（前 240 字符）：<br>' + esc(prevRep || "（空）")
      + '</div></details>'
      + '<button class="btn ghost" style="flex:none" onclick="cardRegexToggle(' + jq(cid) + ',' + i + ')">' + esc(r.disabled ? "启用" : "停用") + '</button>'
      + '</div></div>';
  });
  return html;
}
function renderCardRegexOnly(){
  __backAction = ()=>setNav("settings");
  titleEl.textContent = "预设正则管理";
  subEl.textContent = "角色卡局部正则";
  const html = '<button class="back" onclick="setNav(\'settings\')">' + icon("back") + ' 返回设置</button>'
    + '<h2 style="margin:6px 0">角色卡局部正则</h2>'
    + cardRegexSectionHTML();
  view.innerHTML = html;
  window.scrollTo(0, 0);
}
window.stRegexFilter = ()=>{
  const st = window.__stRegFilter || (window.__stRegFilter = {pid:"", q:"", f:"all"});
  const qEl = document.getElementById("streg_q");
  const fEl = document.getElementById("streg_filter");
  if(qEl) st.q = qEl.value || "";
  if(fEl) st.f = fEl.value || "all";
  if(st.f !== "on" && st.f !== "off") st.f = "all";
  const q = String(st.q || "").trim().toLowerCase();
  const meta = (window.__stRegSearch && window.__stRegSearch.pid === st.pid) ? window.__stRegSearch : null;
  const texts = meta ? meta.texts : [];
  const box = document.getElementById("streg_list");
  const cards = box ? box.querySelectorAll(".streg-card") : [];
  let shown = 0;
  for(let c = 0; c < cards.length; c++){
    const card = cards[c];
    const si = parseInt(card.getAttribute("data-si"), 10);
    const text = String(texts[si] || "").toLowerCase();
    const disabled = card.getAttribute("data-disabled") === "1";
    const matchQ = !q || text.indexOf(q) >= 0;
    const matchF = st.f === "all" || (st.f === "on" ? !disabled : disabled);
    const ok = matchQ && matchF;
    card.style.display = ok ? "" : "none";
    if(ok) shown++;
  }
  const emptyEl = document.getElementById("streg_empty");
  if(emptyEl) emptyEl.style.display = shown ? "none" : "";
  const statsEl = document.getElementById("streg_stats");
  if(statsEl && meta){
    const active = !!q || st.f !== "all";
    statsEl.textContent = "共 " + meta.total + " 条 · 启用 " + meta.on + " 条 · 停用 " + meta.off + " 条"
      + (active ? " · 匹配 " + shown + " 条" : "");
  }
};
function renderStRegexList(pid){
  __backAction = ()=>setNav("settings");
  const p = RP_PRESET.get(pid);
  if(!p){ setNav("settings"); return; }
  const list = p.regexScripts || [];
  let on = 0, md = 0, prompt = 0;
  list.forEach(function(r){ if(r && !r.disabled) on++; if(r && r.markdownOnly) md++; if(r && r.promptOnly) prompt++; });
  const off = list.length - on;
  titleEl.textContent = "预设正则管理";
  subEl.textContent = (p.name || "") + " · 正则脚本";
  const nameEsc = esc(p.name || "");
  const pidKey = String(pid);
  const prev = window.__stRegFilter || {};
  let fq = prev.pid === pidKey ? (prev.q || "") : "";
  let ff = prev.pid === pidKey ? (prev.f || "all") : "all";
  if(prev.pid === pidKey){
    const qEl = document.getElementById("streg_q");
    const fEl = document.getElementById("streg_filter");
    if(qEl) fq = qEl.value || "";
    if(fEl) ff = fEl.value || "all";
  }
  if(ff !== "on" && ff !== "off") ff = "all";
  window.__stRegFilter = {pid: pidKey, q: fq, f: ff};
  const searchTexts = [];
  let html = '<button class="back" onclick="setNav(\'settings\')">' + icon("back") + ' 返回设置</button>'
    + '<h2 style="margin:6px 0">' + nameEsc + '</h2>'
    + '<div class="hint" id="streg_stats">共 ' + list.length + ' 条 · 启用 ' + on + ' 条 · 停用 ' + off + ' 条</div>'
    + '<div class="hint">点击右侧逐条开关；点击名称展开正则详情。内置预设的开关以本地覆盖保存，不改内置源；markdownOnly 只作用于显示渲染，promptOnly 只作用于发给模型的消息。</div>'
    + '<div class="btnrow" style="margin-bottom:10px"><button class="btn ghost" onclick="stRegexReset(' + jq(pid) + ')">恢复预设默认开关</button></div>'
    + '<div class="btnrow" style="margin-bottom:10px;gap:8px;flex-wrap:wrap;align-items:center">'
    + '<input id="streg_q" type="search" placeholder="搜索名称 / findRegex / replaceString" value="' + esc(fq) + '" style="flex:1;min-width:160px;padding:8px 10px;border-radius:8px;border:1px solid var(--line,#444);background:transparent;color:inherit">'
    + '<select id="streg_filter" style="padding:8px 10px;border-radius:8px;border:1px solid var(--line,#444);background:transparent;color:inherit">'
    + '<option value="all"' + (ff === "all" ? ' selected' : '') + '>全部</option>'
    + '<option value="on"' + (ff === "on" ? ' selected' : '') + '>仅启用</option>'
    + '<option value="off"' + (ff === "off" ? ' selected' : '') + '>仅停用</option>'
    + '</select>'
    + '</div>';
  if(!list.length) html += '<div class="empty">该预设没有正则脚本</div>';
  if(list.length) html += '<div id="streg_list">';
  let activeTags = [];
  try{
    const T = (typeof RP_TAGS !== "undefined" && RP_TAGS) ||
      (typeof window !== "undefined" && window.RP_TAGS) || null;
    if(T && T.resolveActiveTags) activeTags = T.resolveActiveTags();
  }catch(e){ activeTags = []; }
  let ovMap = {};
  try{
    if(typeof RP_PRESET !== "undefined" && RP_PRESET.regexOverrides) ovMap = RP_PRESET.regexOverrides(pid) || {};
    else ovMap = JSON.parse(localStorage.getItem("nd_stregex_off_" + String(pid || "")) || "{}") || {};
  }catch(e){ ovMap = {}; }
  list.forEach(function(r, i){
    if(!r) return;
    const rawName = r.scriptName || ("脚本" + (i + 1));
    const tagMeta = regexTagMeta(rawName, ovMap, i, activeTags);
    const rawFind = r.findRegex == null ? "" : String(r.findRegex);
    const rawRep = r.replaceString == null ? "" : String(r.replaceString);
    const prevFind = rawFind.length > 240 ? rawFind.slice(0, 240) + "…" : rawFind;
    const prevRep = rawRep.length > 240 ? rawRep.slice(0, 240) + "…" : rawRep;
    searchTexts[i] = (String(tagMeta.clean) + "\n" + rawFind + "\n" + rawRep).toLowerCase();
    const pkRaw = (Array.isArray(r.placement) ? r.placement : [2]).map(function(x){
      const s = String(x);
      return s === "1" ? "用户输入" : (s === "2" ? "AI输出" : s);
    }).join("/");
    const fl = [];
    if(r.promptOnly) fl.push("promptOnly");
    if(r.markdownOnly) fl.push("markdownOnly");
    if(r.minDepth != null) fl.push("depth≥" + r.minDepth);
    if(r.maxDepth != null) fl.push("depth≤" + r.maxDepth);
    html += '<div class="card streg-card" data-si="' + i + '" data-disabled="' + (r.disabled ? "1" : "0") + '" data-auto="' + esc(tagMeta.autoState) + '" data-override="' + (tagMeta.hasOverride ? "1" : "0") + '" style="padding:10px;margin-bottom:8px">'
      + '<div style="display:flex;gap:8px;align-items:center;justify-content:space-between">'
      + '<details style="flex:1;min-width:0">'
      + '<summary style="cursor:pointer;list-style:none;min-width:0">'
      + '<div style="font-size:calc(13px * var(--fs));color:var(--gold);word-break:break-all">' + esc(tagMeta.clean) + regexTagBadgesHTML(tagMeta) + '</div>'
      + '<div class="meta">' + esc(r.disabled ? "停用" : "启用") + (tagMeta.autoLabel ? ' · ' + esc(tagMeta.autoLabel) : '') + ' · 位置 ' + esc(pkRaw) + (fl.length ? ' · ' + esc(fl.join(" · ")) : '') + ' · 展开/收起</div>'
      + '</summary>'
      + '<div class="meta" style="margin-top:8px;line-height:1.6;white-space:pre-wrap;word-break:break-all">'
      + '状态：' + esc(r.disabled ? "停用" : "启用") + (tagMeta.autoLabel ? ' · ' + esc(tagMeta.autoLabel) : '') + '<br>'
      + 'placement：' + esc(pkRaw) + '<br>'
      + 'minDepth / maxDepth：' + esc(r.minDepth == null ? "不限" : String(r.minDepth)) + ' / ' + esc(r.maxDepth == null ? "不限" : String(r.maxDepth)) + '<br>'
      + 'promptOnly / markdownOnly：' + esc((r.promptOnly ? "是" : "否") + " / " + (r.markdownOnly ? "是" : "否")) + '<br>'
      + 'findRegex（前 240 字符）：<br>' + esc(prevFind || "（空）") + '<br>'
      + 'replaceString（前 240 字符）：<br>' + esc(prevRep || "（空）")
      + '</div></details>'
      + '<button class="btn ghost" style="flex:none" onclick="stRegexToggle(' + jq(pid) + ',' + i + ')">' + esc(r.disabled ? "启用" : "停用") + '</button>'
      + '</div></div>';
  });
  if(list.length) html += '</div><div class="empty" id="streg_empty" style="display:none">没有匹配的正则脚本</div>';
  html += cardRegexSectionHTML();
  window.__stRegSearch = {pid: pidKey, texts: searchTexts, total: list.length, on: on, off: off};
  view.innerHTML = html;
  const qEl = document.getElementById("streg_q");
  const fEl = document.getElementById("streg_filter");
  if(qEl && qEl.addEventListener) qEl.addEventListener("input", window.stRegexFilter);
  if(fEl && fEl.addEventListener) fEl.addEventListener("change", window.stRegexFilter);
  window.stRegexFilter();
  window.scrollTo(0, 0);
}
