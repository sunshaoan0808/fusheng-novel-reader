/* AI 诊断日志（2026-11-26 用户立项：自主诊断飞轮）：
 * 传输层 RP_NET 每次调用（主聊天/导演/世界模拟/摘要等全部 complete/stream）
 * 把「发给 AI 的完整提示词 + 模型思考 + 答复」经 window.__aiLogHook 交到这里
 * 落盘。纯本地 localStorage，双层环形上限：分环条数（聊天 30 + 蒸馏 15）+
 * 实际序列化预算（总量 300k 字、单条 120k 字，见 MAX_CHARS/MAX_ENTRY），
 * 超限从最旧开始淘汰；写失败如实回报而不是静默。思考来源：reasoning_content 字段，或答复里内嵌的
 * <think> 段（落盘时拆出，答复存净文本；App 本身行为不变）。
 * 另带 AI 分析：buildDiagPrompt 把最近 N 条拼成诊断材料，analyze 交给
 * 调用方给的 complete 函数跑一遍，结论存 nd_ailog_analysis_v1（留 5 份）。 */
"use strict";
var RP_AILOG = (function(){
var KEY = "nd_ailog_v1", AKEY = "nd_ailog_analysis_v1", ASKEY = "nd_ailog_assembly_v1", ONKEY = "nd_ailog_on";
/* 分环配额（2026-11-27 审计修复）：聊天类与蒸馏类各占各的环——早期共用
 * 一个环时，一轮蒸馏几十次调用会把聊天记录全部冲走，诊断时证据已没。 */
var MAX_CHAT = 30, MAX_DISTILL = 15, MAX_N = MAX_CHAT + MAX_DISTILL, MAX_ASSEMBLIES = MAX_CHAT;
/* W5 配额硬化（2026-12-20）：旧值 120 万字≈2.4MB UTF-16，逼近 5MB 配额且
 * 单条无总上限，写失败还静默。改成按**实际序列化长度**核算的两级预算：
 *   总预算 MAX_CHARS（全部记录 JSON 合计，300k 字≈600KB），
 *   单条预算 MAX_ENTRY（一条记录 JSON ≤120k 字，超出按字段截断）。
 * 与下面的分环条数上限（MAX_CHAT/MAX_DISTILL）叠加生效。 */
var MAX_CHARS = 300000, MAX_ENTRY = 120000, REFUSE_ENTRY = 4000; /* < 此长度还写不进 = 真没空间 */
/* F-L2（安全审计 P1）：记录 TTL——按落盘时间 at（旧记录无 at 回退 ts）超 7 天即清，
 * 写入时与导出时顺带 prune；条数上限仍由上面的分环配额兜底。 */
var TTL_MS = 7 * 24 * 3600 * 1000;
function pruneTTL(list){
  var cut = Date.now() - TTL_MS;
  return list.filter(function(x){ return (x.at || x.ts || 0) > cut; });
}
/* 版本戳：每条记录盖上构建版本+commit，修完打包后新旧记录可分辨。
 * build-info.json 在 www 根，懒抓一次；抓不到（开发环境）就留空。 */
var BV = "";
try{
  if(typeof fetch === "function")
    fetch("build-info.json").then(function(r){ return r.json(); })
      .then(function(j){ if(j) BV = (j.vname || "") + "/" + (j.commit || ""); })
      .catch(function(e){ console.warn('[fusheng]', e && e.message || e); });
}catch(e){ console.warn('[fusheng]', e && e.message || e); }

function enabled(){
  try{ return localStorage.getItem(ONKEY) !== "0"; }catch(e){ return true; }
}
function setEnabled(on){
  try{ localStorage.setItem(ONKEY, on ? "1" : "0"); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
}
function load(){
  try{ var d = JSON.parse(localStorage.getItem(KEY) || "[]"); return Array.isArray(d) ? d : []; }
  catch(e){ return []; }
}
/* W5：save 只尝试写一次并如实回报成功与否，不再内部偷偷砍半（淘汰策略
 * 交给 ingest 显式控制，否则调用方无法知道到底存了什么）。 */
function save(list){
  try{ localStorage.setItem(KEY, JSON.stringify(list)); return true; }
  catch(e){ return false; }
}
/* 按实际序列化长度核算预算：淘汰最旧几条直到能塞进 MAX_CHARS。
 * 不用 entryChars 粗估——JSON 包装、字段名、转义都会让真实体积偏大。
 * 返回 { ok, list, json }。 */
function fitBudget(list){
  var json = "";
  while(true){
    json = JSON.stringify(list);
    if(json.length <= MAX_CHARS) break;
    if(list.length <= 1) break;          /* 只剩一条还超：交给单条截断兜底 */
    list.shift();
  }
  return { list: list, json: json, ok: json.length <= MAX_CHARS };
}
/* 单条记录瘦身：按「先砍最长的正文段」的顺序截断，直到序列化长度进预算。
 * 先 messages（提示词，最长且诊断价值可由 reply/thinking 补），再 thinking，
 * 最后 reply；每段保底 2000 字，避免把证据裁成碎片。 */
function fitEntry(e){
  var json;
  try{ json = JSON.stringify(e); }catch(err){ return { entry: e, ok: false }; }
  if(json.length <= MAX_ENTRY) return { entry: e, ok: true };
  var floor = 2000;
  /* 第一轮：从最长的 messages 段开始砍 */
  var cuts = [];
  (e.messages || []).forEach(function(m, i){ cuts.push({ get: function(){ return m.content || ""; }, set: function(v){ m.content = v; } }); });
  cuts.push({ get: function(){ return e.thinking || ""; }, set: function(v){ e.thinking = v; } });
  cuts.push({ get: function(){ return e.reply || ""; }, set: function(v){ e.reply = v; } });
  var guard = 0;
  while(json.length > MAX_ENTRY && guard++ < 40){
    /* 找当前最长、且还能砍的那一段 */
    var pick = null, pickLen = 0;
    cuts.forEach(function(c){ var n = c.get().length; if(n > floor && n > pickLen){ pick = c; pickLen = n; } });
    if(!pick) break;
    /* 超出多少就砍多少，最少砍一半 */
    var over = json.length - MAX_ENTRY;
    var target = Math.max(floor, pickLen - Math.max(over, Math.ceil(pickLen / 2)));
    if(target >= pickLen) target = floor;
    pick.set(pick.get().slice(0, target));
    e.truncated = true;
    try{ json = JSON.stringify(e); }catch(err){ break; }
  }
  return { entry: e, json: json, ok: json.length <= MAX_ENTRY };
}
function loadAssemblies(){
  try{ var d = JSON.parse(localStorage.getItem(ASKEY) || "[]"); return Array.isArray(d) ? d : []; }
  catch(e){ return []; }
}
function saveAssemblies(list){
  try{ localStorage.setItem(ASKEY, JSON.stringify(list)); return true; }
  catch(e){ return false; }
}
function storeAssembly(snapshot){
  if(!snapshot || typeof snapshot !== "object" || Array.isArray(snapshot)) return "";
  var id = typeof snapshot.id === "string" ? snapshot.id.slice(0, 120) : "";
  if(!id) return "";
  var copy;
  try{
    copy = JSON.parse(JSON.stringify(snapshot));
    if(JSON.stringify(copy).length > 250000) return "";
  }catch(e){ return ""; }
  var list = loadAssemblies().filter(function(x){ return x && x.id !== id; });
  list.push({ id: id, snapshot: copy, at: Date.now() });
  while(list.length > MAX_ASSEMBLIES) list.shift();
  saveAssemblies(list);
  return id;
}
function entryChars(e){
  var n = (e.reply || "").length + (e.thinking || "").length;
  (e.messages || []).forEach(function(m){ n += String(m.content || "").length; });
  return n;
}
/* 内嵌 <think>…</think> 拆分：返回 {thinking, reply} */
function splitThink(text){
  var s = String(text || "");
  var m = s.match(/<think>([\s\S]*?)<\/think>/);
  if(!m) return { thinking: "", reply: s };
  return { thinking: m[1].trim(), reply: s.replace(m[0], "").trim() };
}
var seq = 0, lastSaveOk = true;
/* F-L3（安全审计 P2）: 导入包里的 ts 是外部输入。未来时间戳能让记录/台账
 * 永远排在"最新"（顶掉本机新记录、也让"未诊断提醒"永远算不到），统一钳到 now。 */
function clampTs(ts, fallback){
  var n = Number(ts), now = Date.now();
  if(!isFinite(n) || n <= 0) return (fallback == null) ? now : fallback;
  return n > now ? now : n;
}
/* F-L3: params 只留扁平标量（导入对象里可能挂巨大嵌套结构占内存） */
function cleanParams(p){
  if(!p || typeof p !== "object" || Array.isArray(p)) return null;
  var out = {}, n = 0;
  Object.keys(p).slice(0, 40).forEach(function(k){
    var v = p[k];
    if(typeof v === "string") out[k] = v.slice(0, 200);
    else if(typeof v === "number" && isFinite(v)) out[k] = v;
    else if(typeof v === "boolean") out[k] = v;
    else return;
    n++;
  });
  return n ? out : null;
}
function ingest(rec){
  if(!enabled() || !rec || typeof rec !== "object" || Array.isArray(rec)) return false;
  try{
    var split = splitThink(rec.reply || "");
    var e = {
      id: "L" + Date.now().toString(36) + (seq++),
      ts: clampTs(rec.ts),
      at: Date.now(),
      ms: (typeof rec.ms === "number" && isFinite(rec.ms)) ? rec.ms : 0,
      model: typeof rec.model === "string" ? rec.model.slice(0, 100) : "",
      bv: BV || "",
      stream: !!rec.stream,
      tag: typeof rec.tag === "string" ? rec.tag.slice(0, 40) : "",
      finish: typeof rec.finish === "string" ? rec.finish.slice(0, 40) : "",
      params: cleanParams(rec.params),
      partial: !!rec.partial,
      error: typeof rec.error === "string" ? rec.error.slice(0, 500) : "",
      assemblyId: typeof rec.assemblyId === "string" ? rec.assemblyId.slice(0, 120) : "",
      messages: (Array.isArray(rec.messages) ? rec.messages : []).map(function(m){
        m = (m && typeof m === "object" && !Array.isArray(m)) ? m : {};
        var content = typeof m.content === "string" ? m.content : (m.content == null ? "" : JSON.stringify(m.content));
        return { role: typeof m.role === "string" ? m.role.slice(0, 20) : "", content: (content || "").slice(0, 200000) }; /* P2 F-L4 单段截断 */
      }),
      thinking: ((typeof rec.thinking === "string" && rec.thinking) || split.thinking || "").slice(0, 200000),
      reply: String(split.reply || "").slice(0, 200000)
    };
    if(rec.assemblySnapshot) e.assemblyId = storeAssembly(rec.assemblySnapshot) || e.assemblyId;
    /* W5：单条先瘦身，避免一条巨型记录顶掉整个环（也保证分环淘汰有东西可淘汰） */
    var fit = fitEntry(e);
    e = fit.entry;
    var list = pruneTTL(load());
    list.push(e);
    /* 先按类淘汰各自超额的（最旧优先），再按总字数淘汰最旧 */
    var evictClass = function(cls, max){
      var n = 0, i;
      for(i = 0; i < list.length; i++) if((list[i].tag === "distill" ? "d" : "c") === cls) n++;
      for(i = 0; i < list.length && n > max;){
        if((list[i].tag === "distill" ? "d" : "c") === cls){ list.splice(i, 1); n--; }
        else i++;
      }
    };
    evictClass("c", MAX_CHAT);
    evictClass("d", MAX_DISTILL);
    /* W5：总量按**实际序列化长度**淘汰最旧，直到进预算或只剩一条 */
    var fitted = fitBudget(list);
    list = fitted.list;
    /* 写盘 → 失败则逐个淘汰旧记录重试；单条也重试几次以吸收瞬时失败，
     * 仍失败返回 false 而不是静默。最多只会处理本次环里的记录数。 */
    var ok = save(list), retries = 0;
    while(!ok && retries++ < 6){
      if(list.length > 1) list.shift();
      ok = save(list);
    }
    while(!ok && list.length > 1){
      list.shift();
      ok = save(list);
    }
    if(!ok){
      /* 只剩一条还写不进：短到没参考价值就干脆不落盘，回报失败 */
      var lastLen = (function(){ try{ return JSON.stringify(list).length; }catch(err){ return 0; } })();
      if(ok === false && lastLen && lastLen < REFUSE_ENTRY){ try{ localStorage.removeItem(KEY); }catch(err){ } }
      lastSaveOk = false;
      return false;
    }
    lastSaveOk = true;
    var alive = {};
    list.forEach(function(x){ if(x && x.assemblyId) alive[x.assemblyId] = true; });
    saveAssemblies(loadAssemblies().filter(function(x){ return x && alive[x.id]; }));
    return true;
  }catch(err){ console.warn('[fusheng]', err && err.message || err); /* 日志失败绝不影响主流程 */ return false; }
}
function summaries(){
  return load().slice().reverse().map(function(e){
    var pc = 0;
    (e.messages || []).forEach(function(m){ pc += String(m.content || "").length; });
    return { id: e.id, ts: e.ts, ms: e.ms, model: e.model, stream: e.stream, tag: e.tag,
      finish: e.finish || "", bv: e.bv || "", assemblyId: e.assemblyId || "",
      error: e.error, reply: e.reply || "", promptChars: pc, replyChars: (e.reply || "").length,
      thinkChars: (e.thinking || "").length, msgs: (e.messages || []).length };
  });
}
function get(id){
  var list = load();
  for(var i = 0; i < list.length; i++) if(list[i].id === id) return list[i];
  return null;
}
function getAssembly(id){
  var list = loadAssemblies();
  for(var i = 0; i < list.length; i++) if(list[i].id === id) return list[i].snapshot || null;
  return null;
}
function clear(){
  try{ localStorage.removeItem(KEY); localStorage.removeItem(ASKEY); }
  catch(e){ console.warn('[fusheng]', e && e.message || e); }
}
function stats(){
  var list = load(), cn = 0, dn = 0, real = 0;
  list.forEach(function(x){ if(x.tag === "distill") dn++; else cn++; });
  /* W5：chars 报**真实序列化长度**（与 MAX_CHARS 同一口径），不再用字段粗估，
   * 否则 UI 显示的"共 N 字"和实际占盘能差 20% 以上。 */
  try{ real = JSON.stringify(list).length; }catch(e){ real = 0; }
  return { n: list.length, chars: real, chatN: cn, distillN: dn,
    maxN: MAX_N, maxChat: MAX_CHAT, maxDistill: MAX_DISTILL,
    maxChars: MAX_CHARS, maxEntry: MAX_ENTRY, lastSaveOk: lastSaveOk,
    enabled: enabled(), bv: BV };
}
/* F-L2：脱敏导出——去掉对话正文类字段（messages[].content/thinking/reply/error），
 * 只留结构元数据与字数，供分享排查而不外泄聊天原文。 */
function redactRecord(e){
  var r = {};
  Object.keys(e).forEach(function(k){ r[k] = e[k]; });
  r.messages = (e.messages || []).map(function(m){
    return { role: m.role || "", content: "[已脱敏 " + String(m.content || "").length + " 字]" };
  });
  r.thinking = e.thinking ? "[已脱敏 " + e.thinking.length + " 字]" : "";
  r.reply = "[已脱敏 " + (e.reply || "").length + " 字]";
  r.error = e.error ? "[已脱敏]" : "";
  r.redacted = true;
  return r;
}
function exportObj(opts){
  var redact = !!(opts && opts.redact);
  var recs = pruneTTL(load());
  return { app: "fusheng", kind: "ai-diag-log", exportedAt: new Date().toISOString(),
    build: BV || "", redacted: redact,
    records: redact ? recs.map(redactRecord) : recs,
    assemblySnapshots: redact ? [] : loadAssemblies().filter(function(x){
      return recs.some(function(r){ return r.assemblyId === x.id; });
    }),
    analyses: redact ? [] : loadAnalyses(), issues: loadIssues() };
}

/* 导入诊断包（2026-11-27 补全）：管线 trace 转出的包、或另一台设备/旧包
 * 导出的包，都能并进本机飞轮——记录走分环淘汰、台账保留状态、分析留 5。 */
function importObj(obj){
  if(!obj || obj.kind !== "ai-diag-log") throw new Error("不是浮生诊断包");
  /* F-L3: 记录按 ingest 实际落盘条数计数（自动记录关闭时导入 0 条就报 0，
   * 不拿输入数组长度虚报）；怪类型条目由 ingest 自己挡掉。 */
  var rn = 0;
  (Array.isArray(obj.records) ? obj.records : []).forEach(function(r){
    if(ingest(r) === true) rn++;
  });
  (Array.isArray(obj.assemblySnapshots) ? obj.assemblySnapshots : []).forEach(function(x){
    if(x && typeof x.id === "string" && x.snapshot && typeof x.snapshot === "object"){
      var s = x.snapshot;
      if(s.id === x.id) storeAssembly(s);
    }
  });
  var inN = importIssues(Array.isArray(obj.issues) ? obj.issues : []);
  /* F-L3: analyses 逐份校验（对象 / ts 钳 now / scope、text 限类型与长度），
   * 只留最近 5 份，计数按实际并入的份数。 */
  var an = 0, clean = [];
  (Array.isArray(obj.analyses) ? obj.analyses : []).forEach(function(a){
    if(!a || typeof a !== "object" || Array.isArray(a)) return;
    clean.push({ ts: clampTs(a.ts), scope: typeof a.scope === "string" ? a.scope.slice(0, 120) : "",
      text: typeof a.text === "string" ? a.text.slice(0, 20000) : "" });
  });
  if(clean.length){
    var merged = loadAnalyses().concat(clean).sort(function(a, b){
      return ((a && a.ts) || 0) - ((b && b.ts) || 0);
    }).slice(-5);
    try{ localStorage.setItem(AKEY, JSON.stringify(merged)); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
    an = clean.filter(function(a){ return merged.indexOf(a) >= 0; }).length;
  }
  return { records: rn, issues: inN, analyses: an };
}

/* 待诊断提醒：上次分析之后新增了多少条、台账还有多少未闭环/高危 */
function diagHint(){
  var ans = loadAnalyses();
  var lastTs = ans.length ? Math.max.apply(null, ans.map(function(a){ return a.ts || 0; })) : 0;
  var unseen = load().filter(function(e){ return (e.ts || 0) > lastTs; }).length;
  var open = openIssues();
  return { unseen: unseen, open: open.length,
    openHigh: open.filter(function(x){ return x.severity === "high" && x.status === "open"; }).length };
}
/* ---------- AI 分析 ---------- */
function loadAnalyses(){
  try{ var d = JSON.parse(localStorage.getItem(AKEY) || "[]"); return Array.isArray(d) ? d : []; }
  catch(e){ return []; }
}
function saveAnalysis(text, scope){
  var list = loadAnalyses();
  list.push({ ts: Date.now(), scope: scope || "", text: String(text || "") });
  while(list.length > 5) list.shift();
  try{ localStorage.setItem(AKEY, JSON.stringify(list)); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  return list[list.length - 1];
}
var DIAG_SYS = "你是浮生（一款 AI 角色扮演 App）的诊断工程师。下面是 App 最近几次调用大模型的完整记录：发给模型的提示词、模型的思考过程、最终答复。请逐条诊断并给出可执行的改进结论，重点检查："
  + "1) 人设一致性：答复是否 OOC、是否违背角色卡与反 OOC 红线；"
  + "2) 视角与代写：旁白是否代写了主角（用户）的动作/表情/心理——这是硬伤；"
  + "3) 提示词健康：有无自相矛盾的指令、重复段落、明显冗余（估算可删字数）、关键约束被淹没；"
  + "4) 思考链异常：思考与答复脱节、思考里已发现的问题答复没落实；"
  + "5) 质量问题：截断、空回复、协议标记泄漏（如场景协议原文出现在正文）、语气漂移。"
  + "输出格式：先给总评（飞轮结论：整体健康度 + 最值得先修的 3 件事），再逐条列问题（注明第几条记录、证据原句、修法建议）。没有问题的维度明确说无。不要复述全部记录，只引关键证据。"
  + "注意：每条记录都标注了产出模型，可能来自不同模型（交叉审核）；若同类问题在某个模型上反复出现，点名指出是哪个模型。"
  + "若附带了「未闭环问题台账」，逐条复查每个问题在本次记录里是否仍然存在，明确写已消失/仍存在；并在最后另起一个 ```verdicts 代码块输出 JSON 数组 [{\"n\":台账序号,\"verdict\":\"gone\"}]，verdict 只能是 gone（已消失）或 still（仍存在），序号与台账清单一一对应、不要遗漏（App 会据此自动推进台账状态）。"
  + "正文之后，另用一个 ```json 代码块输出问题清单（供 App 自动落台账）：数组元素为 {\"title\":\"一句话问题\",\"evidence\":\"证据原句\",\"severity\":\"high|mid|low\",\"fix\":\"给扮演AI的一句纠正指令\"}；fix 只写该怎么做（祈使句，不超过 60 字，不复述问题），App 会把未闭环问题的 fix 自动注入后续聊天提示词末尾做纠偏；没有发现问题就输出 []。";
function buildDiagMessages(records){
  var parts = [];
  records.forEach(function(e, i){
    var msgs = (e.messages || []).map(function(m){
      return "[" + (m.role || "?") + "] " + String(m.content || "");
    }).join("\n");
    parts.push("===== 记录 " + (i + 1) + "（" + new Date(e.ts).toLocaleString() + " · 模型 " + (e.model || "?")
      + (e.tag ? " · 场景 " + e.tag : "") + (e.finish ? " · 结束原因 " + e.finish : "")
      + (e.bv ? " · 版本 " + e.bv : "") + (e.error ? " · 出错：" + e.error : "") + "）=====\n"
      + "--- 提示词 ---\n" + msgs
      + "\n--- 思考 ---\n" + (e.thinking || "（无）")
      + "\n--- 答复 ---\n" + (e.reply || "（空）"));
  });
  return [ { role: "system", content: DIAG_SYS },
           { role: "user", content: parts.join("\n\n") } ];
}
/* 交叉审核（2026-11-27）：审核模型单独存，与聊天模型分开——
 * 用 A 模型审 B 模型的答复，避开自诊盲区。空 = 跟随当前聊天模型。 */
var MKEY = "nd_ailog_model";
function getDiagModel(){
  try{ return localStorage.getItem(MKEY) || ""; }catch(e){ return ""; }
}
function setDiagModel(m){
  try{
    if(m) localStorage.setItem(MKEY, String(m));
    else localStorage.removeItem(MKEY);
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
}
/* ---------- 问题台账（2026-11-27 第三档）：分析结论里的问题落成可追踪
 * 条目，状态 open（待修）→ fixed（已修待验）→ verified（已验证）；
 * 未闭环的会在下一次分析时被带上让审核模型复查，飞轮的「验证」齿。 */
var IKEY = "nd_ailog_issues_v1";
function loadIssues(){
  try{ var d = JSON.parse(localStorage.getItem(IKEY) || "[]"); return Array.isArray(d) ? d : []; }
  catch(e){ return []; }
}
function saveIssues(list){
  try{ localStorage.setItem(IKEY, JSON.stringify(list.slice(-60))); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
}
var issueSeq = 0;
/* 台账去重（2026-11-27 第二轮模拟实锤）：复查分析会把未闭环问题原样
 * 再列一遍，旧 addIssues 盲目追加导致同一标题翻倍（10 条变 20 条，
 * 7 个完全同名）。同名只留一条：刷新证据/来源，已验证的复发则重开。 */
function normIssueTitle(t){
  /* 去重归一（2026-11-27 第三轮强化）：原版只归一空白，于是「记录1/2/3
   * 英文泄漏」与「英文泄漏」这种同题异名永远合并不了。现：小写、剥
   * 标点符号与空白、再剥开头的记录号前缀（记录号不是标题本体）。 */
  var k = String(t || "").toLowerCase().replace(/[\s\p{P}\p{S}]+/gu, "").replace(/^记录\d+/, "");
  return k || String(t || "").replace(/\s+/g, " ").trim();
}
function addIssues(items, fromTs, srcIds){
  if(!items || !items.length) return 0;
  var list = loadIssues(), added = 0;
  items.forEach(function(it){
    if(!it || typeof it !== "object" || Array.isArray(it) || !it.title) return;
    var title = String(it.title).slice(0, 120);
    var key = normIssueTitle(title), ev = String(it.evidence || "").slice(0, 300);
    var sev = (it.severity === "high" || it.severity === "low") ? it.severity : "mid";
    var src = (srcIds || []).slice(0, 20);
    var old = null;
    list.forEach(function(x){ if(!old && normIssueTitle(x.title) === key) old = x; });
    if(old){
      if(ev) old.evidence = ev;
      if(it.fix) old.fix = String(it.fix).slice(0, 120);
      src.forEach(function(id){ if(old.srcIds.indexOf(id) < 0 && old.srcIds.length < 20) old.srcIds.push(id); });
      if(old.status === "verified") old.status = "open";
      return;
    }
    list.push({ id: "I" + Date.now().toString(36) + (issueSeq++), ts: fromTs || Date.now(),
      title: title, evidence: ev, severity: sev, status: "open", srcIds: src,
      fix: String(it.fix || "").slice(0, 120) });
    added++;
  });
  saveIssues(list);
  return added;
}
/* 导入诊断包时合并台账：保留对方的状态与来源，不重置成待修；
 * 同名已存在时跳过（同一包导两遍不再翻倍，与 addIssues 同口径）。 */
function importIssues(items){
  if(!items || !items.length) return 0;
  var list = loadIssues(), added = 0;
  items.forEach(function(it){
    if(!it || typeof it !== "object" || Array.isArray(it) || !it.title) return;
    var title = String(it.title).slice(0, 120);
    var dup = false;
    list.forEach(function(x){ if(normIssueTitle(x.title) === normIssueTitle(title)) dup = true; });
    if(dup) return;
    list.push({ id: "I" + Date.now().toString(36) + (issueSeq++), ts: clampTs(it.ts),
      title: title, evidence: String(it.evidence || "").slice(0, 300),
      severity: (it.severity === "high" || it.severity === "low") ? it.severity : "mid",
      status: (it.status === "fixed" || it.status === "verified") ? it.status : "open",
      fix: String(it.fix || "").slice(0, 120),
      /* F-L1：外来条目标记来源、默认不参与纠偏回注，须用户逐条显式启用 */
      origin: "import", enabled: false,
      /* F-L3: srcIds 逐项归一为字符串——字符串截断保留，null/undefined → ""，
       * 对象走 JSON 序列化，其余转 String；条数 20、单条 64 字上限。
       * 不做 Boolean 过滤：空串保留占位，编号下标与原包对得上。 */
      srcIds: Array.isArray(it.srcIds) ? it.srcIds.slice(0, 20).map(function(s){
        if(typeof s === "string") return s.slice(0, 64);
        if(s == null) return "";
        if(typeof s === "object"){ try{ return String(JSON.stringify(s)).slice(0, 64); }catch(e){ return ""; } }
        return String(s).slice(0, 64);
      }) : [] });
    added++;
  });
  saveIssues(list);
  return added;
}
function setIssueStatus(id, status){
  var list = loadIssues();
  list.forEach(function(x){ if(x.id === id) x.status = status; });
  saveIssues(list);
}
/* F-L1：导入条目的逐条注入许可（本机条目无此字段，恒参与） */
function setIssueEnabled(id, on){
  var list = loadIssues();
  list.forEach(function(x){ if(x.id === id) x.enabled = !!on; });
  saveIssues(list);
}
function delIssue(id){
  saveIssues(loadIssues().filter(function(x){ return x.id !== id; }));
}
function openIssues(){
  return loadIssues().filter(function(x){ return x.status !== "verified"; });
}
/* 取最后一个能解析成数组的 ```json 块：诊断正文里可能漏进模型思考，
 * 思考里会复述提示词（“正文之后，另用一个 ```json 代码块……”）甚至
 * 草稿 JSON——旧写法取第一个块，撞上就抓错。按提示词约定，真正的问题
 * 清单是正文之后的最后一个块；从后往前试，第一个解析成功的为准。 */
/* 复查结论（2026-11-27 用户拍板改契约）：审核模型在 ```verdicts 块里
 * 对台账逐条判 gone/still，代码据此自动推进状态——判 gone 的直接闭环
 * 为 verified 并记 lastVerdict，判 still 的只记结论不动状态。 */
var lastReview = null;
function parseVerdicts(text){
  text = String(text || "");
  var m = text.match(/```verdicts\s*([\s\S]*?)```/);
  if(m){ try{ var arr = JSON.parse(m[1]); if(Array.isArray(arr)) return arr; }catch(e){ console.warn('[fusheng]', e && e.message || e); } }
  var open = text.indexOf("```verdicts"), close = text.lastIndexOf("```");
  if(open >= 0 && close > open){
    try{ var arr2 = JSON.parse(text.slice(open + 11, close)); if(Array.isArray(arr2)) return arr2; }
    catch(e){ console.warn('[fusheng]', e && e.message || e); }
  }
  /* 容错（2026-11-27 第四轮实锤）：模型把 verdicts 写进 ```json 块
   * （跟着问题清单的样例学），内容分毫不差却因围栏名不同被整段丢弃。
   * 兜底扫所有 json 块，形状对得上（每项都有数字 n 与 gone/still）
   * 就认——问题清单是 title/evidence 形状，不会误认。 */
  var re = /```json\s*([\s\S]*?)```/g, mm;
  while((mm = re.exec(text)) !== null){
    try{
      var a = JSON.parse(mm[1]);
      if(Array.isArray(a) && a.length && a.every(function(v){
        return v && typeof v.n === "number" && (v.verdict === "gone" || v.verdict === "still");
      })) return a;
    }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  }
  return [];
}
function applyVerdicts(verdicts, openList){
  var closed = 0, still = 0;
  if(!verdicts || !verdicts.length || !openList || !openList.length){
    lastReview = { closed: 0, still: 0 };
    return lastReview;
  }
  var list = loadIssues();
  var byId = {};
  list.forEach(function(x){ byId[x.id] = x; });
  verdicts.forEach(function(v){
    if(!v || typeof v.n !== "number") return;
    var src = openList[v.n - 1];
    if(!src || !byId[src.id]) return;
    var it = byId[src.id];
    var vd = v.verdict === "gone" ? "gone" : (v.verdict === "still" ? "still" : "");
    if(!vd) return;
    it.lastVerdict = vd;
    it.lastVerdictTs = Date.now();
    if(vd === "gone"){
      if(it.status !== "verified"){ it.status = "verified"; closed++; }
    }else still++;
  });
  saveIssues(list);
  lastReview = { closed: closed, still: still };
  return lastReview;
}
/* 逐对象打捞（2026-11-27 第三轮模拟实锤）：审核模型会把 ``` 围栏漏进
 * evidence 字符串里，非贪婪匹配在内嵌围栏处提前收口 → 整块 JSON 解析
 * 失败、十来条问题全批静默丢失。打捞器按 JSON 字符串规则做括号配平，
 * 把能独立解析的 {...} 对象逐个救回来（坏的跳过），不再整批归零。 */
function salvageIssues(seg){
  var out = [], depth = 0, inStr = false, esc = false, start = -1;
  for(var i = 0; i < seg.length; i++){
    var ch = seg[i];
    if(inStr){
      if(esc) esc = false;
      else if(ch === "\\") esc = true;
      else if(ch === "\"") inStr = false;
      continue;
    }
    if(ch === "\""){ inStr = true; continue; }
    if(ch === "{"){ if(depth === 0) start = i; depth++; }
    else if(ch === "}"){
      depth--;
      if(depth === 0 && start >= 0){
        try{ var o = JSON.parse(seg.slice(start, i + 1));
          if(o && typeof o.title === "string" && o.title) out.push(o); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
        start = -1;
      }
      if(depth < 0) depth = 0;
    }
  }
  return out;
}
function parseIssues(text){
  text = String(text || "");
  var re = /```json\s*([\s\S]*?)```/g, m, blocks = [];
  while((m = re.exec(text)) !== null) blocks.push(m[1]);
  for(var i = blocks.length - 1; i >= 0; i--){
    try{ var arr = JSON.parse(blocks[i]); if(Array.isArray(arr)) return arr; }
    catch(e){ console.warn('[fusheng]', e && e.message || e); }
  }
  /* 贪婪跨度：第一个 ```json 到最后一个 ``` ——内嵌围栏只是字符串内容时可整段解析 */
  var open = text.indexOf("```json"), close = text.lastIndexOf("```");
  if(open >= 0 && close > open){
    var span = text.slice(open + 7, close);
    try{ var arr2 = JSON.parse(span); if(Array.isArray(arr2)) return arr2; }catch(e){ console.warn('[fusheng]', e && e.message || e); }
    return salvageIssues(span);
  }
  return [];
}

/* 首尾双截（2026-11-27 审计修复）：早期只留头部，把提示词末尾的压尾铁律
 * 和答复末尾的协议段全切了——审核最该看的两处恰恰在尾巴上。 */
function truncHT(s, head, tail){
  s = String(s || "");
  if(s.length <= head + tail) return s;
  return s.slice(0, head) + "\n…（中段省略 " + (s.length - head - tail) + " 字）…\n" + s.slice(s.length - tail);
}
function analyze(completeFn, cfg, n, ids){
  var all = load();
  var list, scope;
  if(ids && ids.length){
    list = all.filter(function(e){ return ids.indexOf(e.id) >= 0; });
    scope = "勾选 " + list.length + " 条";
  }else{
    list = all.slice(-(n || 10));
    scope = "最近 " + list.length + " 条";
  }
  if(!list.length) return Promise.reject(new Error("还没有记录，先去聊几句再来分析"));
  var trimmed = list.map(function(e){
    return { ts: e.ts, model: e.model, tag: e.tag, error: e.error, finish: e.finish || "", bv: e.bv || "",
      messages: (e.messages || []).map(function(m){
        return { role: m.role, content: truncHT(m.content, 4000, 2000) };
      }),
      thinking: truncHT(e.thinking, 1500, 500),
      reply: truncHT(e.reply, 2000, 1000) };
  });
  var msgs = buildDiagMessages(trimmed);
  var open = openIssues();
  if(open.length){
    msgs[1].content += "\n\n===== 未闭环问题台账（请逐条复查在本次记录中是否仍存在）=====\n"
      + open.map(function(x, i){ return (i + 1) + ". [" + x.status + "] " + x.title + (x.evidence ? "（证据：" + x.evidence + "）" : ""); }).join("\n")
      + "\n\n【复查输出要求（必做）】复查完上面每一条后，在答复最后另起一个代码块，输出 JSON 数组：[{\"n\":1,\"verdict\":\"gone\"}]——n 是台账序号（共 " + open.length + " 条，一条都不能漏），verdict 只能填 gone（已消失）或 still（仍存在）。代码块的语言标记必须写 verdicts（不要写成 json），也不要把 verdicts 混进问题清单的 json 块里。";
  }
  return Promise.resolve(completeFn(cfg, msgs, 0.3)).then(function(text){
    saveAnalysis(text, scope);
    var verdicts = parseVerdicts(text);
    applyVerdicts(verdicts, open);
    /* 第三轮模拟实锤：审核模型可能整段无视复查要求——不能静默，
     * 标 missing 让界面明示「台账未自动推进」，提醒手动处理。 */
    if(open.length && !verdicts.length) lastReview = { closed: 0, still: 0, missing: true };
    addIssues(parseIssues(text), Date.now(), list.map(function(e){ return e.id; }));
    return text;
  });
}

/* ---------- 纠偏回注（2026-12-02 飞轮闭环）：未闭环问题 → 运行时纠正指令。
 * 诊断发现问题后，扮演侧每轮把纠正指令压尾注入；下一次诊断复查判 gone
 * （条目 verified）后自动停止注入——监测→纠正→复检的闭环在此成立。 */
var JKEY = "nd_ailog_inject";
/* 安全审计 F-L1（2026-12-13）：默认关 + fail-closed——键缺失或读取异常一律视为关闭，须用户显式开启 */
function injectEnabled(){ try{ return localStorage.getItem(JKEY) === "1"; }catch(e){ return false; } }
function setInjectEnabled(on){ try{ localStorage.setItem(JKEY, on ? "1" : "0"); }catch(e){ console.warn('[fusheng]', e && e.message || e); } }
function directives(){
  var sevRank = { high: 0, mid: 1, low: 2 };
  var list = loadIssues().filter(function(x){
    if(x.status === "verified") return false;
    if(x.origin === "import" && x.enabled !== true) return false;  /* F-L1：导入条目未显式启用不注入 */
    return true;
  });
  list.sort(function(a, b){
    var ra = (sevRank[a.severity] != null ? sevRank[a.severity] : 1);
    var rb = (sevRank[b.severity] != null ? sevRank[b.severity] : 1);
    return ra !== rb ? ra - rb : (b.ts || 0) - (a.ts || 0);
  });
  var seen = {}, out = [];
  list.forEach(function(x){
    var key = normIssueTitle(x.title);
    if(seen[key]) return; seen[key] = 1;
    var t = String(x.fix || "").trim();
    if(!t) t = "避免重犯：" + String(x.title || "").replace(/^记录\d+\s*[:：]?\s*/, "").trim();
    t = t.slice(0, 90);
    if(t) out.push(t);
  });
  return out.slice(0, 5);
}
function directiveBlock(){
  if(!injectEnabled()) return "";
  var ds = directives();
  if(!ds.length) return "";
  return "【近期纠偏（来自诊断复查，务必避免重犯）】\n" + ds.map(function(d){ return "- " + d; }).join("\n");
}

try{
  window.__aiLogHook = function(rec){
    var ok = ingest(rec);
    window.__aiLogHook.__lastOk = ok;
    return ok;
  };
  window.__aiLogHook.__lastOk = true;
}catch(e){ console.warn('[fusheng]', e && e.message || e); }

return { enabled: enabled, setEnabled: setEnabled, summaries: summaries, get: get,
  clear: clear, stats: stats, exportObj: exportObj, analyze: analyze,
  loadAnalyses: loadAnalyses, splitThink: splitThink, _ingest: ingest,
  getDiagModel: getDiagModel, setDiagModel: setDiagModel,
  loadIssues: loadIssues, setIssueStatus: setIssueStatus, setIssueEnabled: setIssueEnabled, delIssue: delIssue,
  openIssues: openIssues, addIssues: addIssues, parseIssues: parseIssues,
  parseVerdicts: parseVerdicts, applyVerdicts: applyVerdicts,
  getLastReview: function(){ return lastReview; },
  importObj: importObj, diagHint: diagHint, getAssembly: getAssembly,
  directives: directives, directiveBlock: directiveBlock,
  injectEnabled: injectEnabled, setInjectEnabled: setInjectEnabled,
  MAX_N: MAX_N, MAX_CHARS: MAX_CHARS, MAX_ENTRY: MAX_ENTRY };
})();
