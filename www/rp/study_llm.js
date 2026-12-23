/* 同修引擎拆分（Step 2）：LLM 配置 / 用途角色解析 / 预算计费 / 超时 / 调用。
 * 实现经 ND_STUDY._internal 桥接 rp/study.js 内部函数与常量；对外仍由
 * rp/study.js 的薄委托导出，导出键集合与加载顺序保持不变。 */
(function(root){
"use strict";
var ND = root && root.ND_STUDY;
if(!ND || !ND._internal || !ND._internal.ext) return;
var I = ND._internal;
var ext = I.ext;
var BUDGET = I.BUDGET;
var CFG_KEY = I.CFG_KEY;
var LLM_TIMEOUT_MS = I.LLM_TIMEOUT_MS;
var PRICE_KEY = I.PRICE_KEY;
var USAGE_KEY = I.USAGE_KEY;
var rawGetKey = I.rawGetKey;
var studyDayKey = I.studyDayKey;
var weekStartTs = I.weekStartTs;
var writeKey = I.writeKey;
var llmTransport = null;

/* 测试/高级调用可注入传输层；默认走 RP_NET（浏览器里已有超时/日志/清洗），
 * Node 或 RP_NET 缺失时直接 fetch OpenAI 兼容端点。 */
function setLLM(fn){ llmTransport = (typeof fn === "function") ? fn : null; }

/* 解析 chat 用途配置：LLM_ROLES.resolve("chat") 优先（与 getCfg 同一事实源），
 * 未指派时回退旧键 nd_api_cfg_v1；无 base/key/model 视为未配置。 */
function readChatCfg(){
  try{
    if(typeof LLM !== "undefined" && LLM && typeof LLM.resolve === "function"){
      var r = LLM.resolve("chat");
      if(r && r.base && r.key) return {base:r.base, key:r.key, model:r.model || "", provider:r.provider || r.connName || "", source:r.source || "legacy"};
      return null;
    }
    if(typeof LLM_ROLES !== "undefined" && LLM_ROLES && typeof LLM_ROLES.resolve === "function"){
      var r2 = LLM_ROLES.resolve("chat");
      if(r2 && r2.base && r2.key) return {base:r2.base, key:r2.key, model:r2.model || "", provider:r2.provider || "", source:"role"};
    }
    var raw = (typeof localStorage !== "undefined" && localStorage) ? localStorage.getItem(CFG_KEY) : null;
    var c = raw ? JSON.parse(raw) : null;
    if(c && c.base && c.key) return {base:c.base, key:c.key, model:c.model || "", provider:"", source:"legacy"};
  }catch(e){ /* 配置层异常按未配置处理 */ }
  return null;
}

/* P0-11：用途解析。P0 不把 studyTeach/studyJudge/studyExtract 注册进
 * llm_roles（P1 再连同设置 UI 一起做），未指派时回退 chat，行为不变。 */
function resolvePurposeCfg(purpose){
  purpose = String(purpose || "chat");
  if(purpose !== "chat"){
    try{
      if(typeof LLM_ROLES !== "undefined" && LLM_ROLES && typeof LLM_ROLES.resolve === "function"){
        var r = LLM_ROLES.resolve(purpose);
        if(r && r.base && r.key){
          return {base:r.base, key:r.key, model:r.model || "", provider:r.provider || "", source:"role", purpose:purpose};
        }
      }
    }catch(e){ /* 用途未注册按回退处理 */ }
  }
  var c = readChatCfg();
  if(c) c.purpose = purpose;
  return c;
}

/* ----- 用量账本：scope 是 lessonRunId（抽取另用 course+section） ----- */
function readUsageLedger(){
  var out = {version:1, scopes:{}, log:[], updatedAt:0};
  try{
    var raw = rawGetKey(USAGE_KEY);
    if(raw){
      var o = JSON.parse(raw);
      if(o && typeof o === "object"){
        out.scopes = (o.scopes && typeof o.scopes === "object") ? o.scopes : {};
        out.log = Array.isArray(o.log) ? o.log : [];
        out.updatedAt = parseInt(o.updatedAt, 10) || 0;
      }
    }
  }catch(e){ /* 坏账本按空处理，不阻断课堂 */ }
  return out;
}
function writeUsageLedger(l){
  l.updatedAt = Date.now();
  l.log = (l.log || []).slice(-40);
  return writeKey(USAGE_KEY, JSON.stringify(l));
}
function usageScopeOf(scope){ return String(scope == null || scope === "" ? "adhoc" : scope); }
function scopeUsageOf(l, scope){
  var k = usageScopeOf(scope);
  var s = l.scopes[k];
  if(!s || typeof s !== "object"){
    s = {judge:0, total:0, extract:0, requests:0, tokensIn:0, tokensOut:0, tokensKnown:0, updatedAt:0};
    l.scopes[k] = s;
  }
  ["judge", "total", "extract", "requests", "tokensIn", "tokensOut", "tokensKnown"].forEach(function(k2){
    s[k2] = Math.max(0, parseInt(s[k2], 10) || 0);
  });
  return s;
}
function budgetLimitsOf(kind, scope){
  var sc = String(scope || "");
  if(sc.indexOf("review:") === 0) return {judge:BUDGET.reviewJudgePerDay, total:BUDGET.reviewJudgePerDay};
  if(sc.indexOf("weekly:") === 0 || kind === "weekly") return {total:BUDGET.weeklyPerWeek};
  if(sc.indexOf("profile:") === 0 || kind === "profile") return {total:BUDGET.profilePerDay};
  if(kind === "judge") return {judge:BUDGET.judgePerRun, total:BUDGET.totalPerRun};
  if(kind === "extract") return {extract:BUDGET.extractPerChapter};
  return {total:BUDGET.totalPerRun};
}
/* 请求发出前先扣额度：失败/超时也计数（服务端可能已经收费）。 */
function spendStudyBudget(kind, scope, now, opts){
  opts = opts || {};
  var l = readUsageLedger();
  var s = scopeUsageOf(l, scope);
  var lim = budgetLimitsOf(kind, scope);
  var reason = "";
  if(lim.judge != null && s.judge >= lim.judge) reason = "judge";
  else if(lim.extract != null && s.extract >= lim.extract) reason = "extract";
  else if(lim.total != null && s.total >= lim.total) reason = "total";
  if(reason){
    return {ok:false, reason:reason, kind:kind, scope:usageScopeOf(scope),
      used:{judge:s.judge, total:s.total, extract:s.extract}, limits:lim};
  }
  if(lim.judge != null) s.judge++;
  if(lim.extract != null) s.extract++;
  if(lim.total != null) s.total++;
  s.updatedAt = now == null ? Date.now() : now;
  var w = writeUsageLedger(l);
  if(!w.ok){
    return {ok:false, reason:"persist", kind:kind, scope:usageScopeOf(scope),
      used:{judge:s.judge, total:s.total, extract:s.extract}, limits:lim,
      error:w.error || "用量账本写入失败"};
  }
  return {
    ok: true, kind:kind, scope:usageScopeOf(scope), durableSaved:!!w.durableSaved,
    used:{judge:s.judge, total:s.total, extract:s.extract}, limits:lim,
    purpose:opts.purpose || ""
  };
}
function tokenPairOf(u){
  if(!u || typeof u !== "object") return null;
  var i = u.prompt_tokens != null ? u.prompt_tokens
    : (u.input_tokens != null ? u.input_tokens : (u.tokens_in != null ? u.tokens_in : null));
  var o = u.completion_tokens != null ? u.completion_tokens
    : (u.output_tokens != null ? u.output_tokens : (u.tokens_out != null ? u.tokens_out : null));
  if(i == null && o == null) return null;
  return {in:Math.max(0, parseInt(i, 10) || 0), out:Math.max(0, parseInt(o, 10) || 0)};
}
/* 记录每次远程请求。有 usage 才写实值；没有就明确 usageKnown=false。 */
function noteStudyUsage(opts, cfg, usage, ok, err, ms){
  opts = opts || {};
  cfg = cfg || {};
  var l = readUsageLedger();
  var scope = usageScopeOf(opts.scopeId || opts.lessonRunId || "");
  var s = scopeUsageOf(l, scope);
  var pair = tokenPairOf(usage);
  var rec = {
    at: Date.now(),
    purpose: String(opts.purpose || "chat"),
    tag: String(opts.tag || ""),
    scope: scope,
    requestId: String(opts.requestId || ""),
    attemptId: String(opts.attemptId || ""),
    lessonRunId: String(opts.lessonRunId || ""),
    provider: String(cfg.provider || ""),
    model: String(cfg.model || ""),
    ok: !!ok,
    ms: Math.max(0, parseInt(ms, 10) || 0),
    retry: Math.max(0, parseInt(opts.retry, 10) || 0),
    usageKnown: !!pair,
    error: err ? String((err && err.message) || err).slice(0, 120) : ""
  };
  if(pair){ rec.tokensIn = pair.in; rec.tokensOut = pair.out; }
  l.log.push(rec);
  s.requests++;
  if(pair){
    s.tokensIn += pair.in;
    s.tokensOut += pair.out;
    s.tokensKnown++;
  }
  s.updatedAt = rec.at;
  writeUsageLedger(l);
  return rec;
}
function normalizePrice(price){
  if(!price || typeof price !== "object") return null;
  var inP = price.in != null ? price.in : (price.input != null ? price.input : price.prompt);
  var outP = price.out != null ? price.out : (price.output != null ? price.output : price.completion);
  inP = Number(inP); outP = Number(outP);
  if(!isFinite(inP) && !isFinite(outP)) return null;
  if(!isFinite(inP)) inP = 0;
  if(!isFinite(outP)) outP = 0;
  if(inP < 0 || outP < 0) return null;
  return {in:inP, out:outP, unit:"1M"};
}
function readStudyPricing(){
  try{ return normalizePrice(JSON.parse(rawGetKey(PRICE_KEY) || "null")); }
  catch(e){ return null; }
}
function setStudyPricing(price){
  var p = normalizePrice(price);
  if(!p) return {ok:false, error:"单价必须是非负数字（每百万 token）。"};
  var w = writeKey(PRICE_KEY, JSON.stringify(p));
  return {ok:w.ok, durableSaved:w.durableSaved, price:p, error:w.error || null};
}
/* 有 usage 且有单价才算得出费用；缺任一都返回 known=false，不猜余额。 */
function costOfUsage(rec, price){
  if(!rec || !rec.usageKnown || rec.tokensIn == null || rec.tokensOut == null)
    return {known:false, reason:"no-usage", cost:null};
  var p = normalizePrice(price);
  if(!p) return {known:false, reason:"no-price", cost:null};
  var cost = (Number(rec.tokensIn) || 0) / 1e6 * p.in + (Number(rec.tokensOut) || 0) / 1e6 * p.out;
  return {known:true, reason:"", cost:Math.round(cost * 1e6) / 1e6, currency:"CNY",
    tokensIn:Number(rec.tokensIn) || 0, tokensOut:Number(rec.tokensOut) || 0};
}
function usageSummary(scope, opts){
  opts = opts || {};
  var l = readUsageLedger();
  var key = usageScopeOf(scope);
  var s = l.scopes[key] || {};
  var recs = l.log.filter(function(r){ return r && r.scope === key; });
  var by = {}, tokensIn = 0, tokensOut = 0, allKnown = recs.length > 0;
  recs.forEach(function(r){
    by[r.purpose] = (by[r.purpose] || 0) + 1;
    if(r.usageKnown){ tokensIn += r.tokensIn || 0; tokensOut += r.tokensOut || 0; }
    else allKnown = false;
  });
  var price = opts.price || readStudyPricing();
  var cost = allKnown
    ? costOfUsage({usageKnown:true, tokensIn:tokensIn, tokensOut:tokensOut}, price)
    : {known:false, reason: recs.length ? "no-usage" : "no-requests", cost:null};
  return {
    scope: key,
    requests: recs.length || Math.max(0, parseInt(s.requests, 10) || 0),
    judge: Math.max(0, parseInt(s.judge, 10) || 0),
    total: Math.max(0, parseInt(s.total, 10) || 0),
    extract: Math.max(0, parseInt(s.extract, 10) || 0),
    tokensIn: tokensIn,
    tokensOut: tokensOut,
    usageKnown: allKnown,
    byPurpose: by,
    cost: cost,
    budget: budgetLimitsOf("", key)
  };
}
function usageLine(summary){
  if(!summary || !summary.requests) return "本次课堂没有远程请求（规则或脚本完成）。";
  var s = "本次远程请求 " + summary.requests + " 次（判分 " + summary.judge;
  var teach = (summary.byPurpose && summary.byPurpose.studyTeach) || 0;
  if(teach) s += " · 主讲 " + teach;
  s += "）";
  if(summary.cost && summary.cost.known)
    s += "，估算费用 " + summary.cost.cost.toFixed(4) + " 元（按配置单价估算）";
  else
    s += "，费用未知（" + (summary.usageKnown ? "未配置单价" : "模型未返回用量") + "）";
  return s + "。";
}

/* 页面展示用：只给模型名/来源，绝不返回 base/key。 */
function llmStatus(){
  var c = readChatCfg();
  if(!c || !c.model) return {ready:false, model:"", provider:"", source:""};
  return {ready:true, model:String(c.model), provider:String(c.provider || ""), source:c.source};
}

function defaultLLM(cfg, messages, opts){
  opts = opts || {};
  var maxTokens = Math.max(1, parseInt(opts.maxTokens, 10) || 500);
  var temperature = opts.temperature == null ? 0.2 : opts.temperature;
  if(typeof RP_NET !== "undefined" && RP_NET && typeof RP_NET.complete === "function")
    return RP_NET.complete(cfg, messages, temperature, cfg.model, {maxTokens: maxTokens, tag: opts.tag || "study"});
  if(typeof fetch !== "function") return Promise.reject(new Error("fetch unavailable"));
  var base = String(cfg.base || "").replace(/\/+$/, "");
  return fetch(base + "/chat/completions", {
    method: "POST",
    headers: {"Content-Type": "application/json", "Authorization": "Bearer " + cfg.key},
    body: JSON.stringify({model: cfg.model, messages: messages, temperature: temperature, max_tokens: maxTokens})
  }).then(function(r){
    if(!r || !r.ok) throw new Error("HTTP " + (r && r.status));
    return r.json();
  }).then(function(d){
    var m = d && d.choices && d.choices[0] && d.choices[0].message;
    var t = m && (m.content != null ? m.content : m.reasoning_content);
    if(!t) throw new Error("empty reply");
    /* 用量有就带回来；没有 usage 的兼容端点仍是纯文本，费用显示未知。 */
    return {text:String(t), usage:(d && d.usage) || null};
  });
}

/* 超时不是“取消收费”的承诺，只是保证课堂锁和页面不会无限等下去。 */
function withTimeout(promise, ms, label){
  if(!ms || typeof setTimeout !== "function") return Promise.resolve(promise);
  return new Promise(function(resolve, reject){
    var done = false;
    var timer = null;
    function finish(fn, v){
      if(done) return;
      done = true;
      if(timer != null && typeof clearTimeout === "function"){ try{ clearTimeout(timer); }catch(e){ /* ignore */ } }
      fn(v);
    }
    timer = setTimeout(function(){
      var e = new Error((label || "llm") + " timeout");
      e.name = "TimeoutError"; e.timeout = true;
      finish(reject, e);
    }, Math.max(1, ms));
    Promise.resolve(promise).then(function(v){ finish(resolve, v); }, function(e){ finish(reject, e); });
  });
}

/* P1-01：成本闸收口 callLLM。固定 tag 表解析 kind/scope，缺 tag 或缺合法
 * scope 拒发；确认将发才扣一次，已发失败/超时照扣，拒发不记 usage。 */
var STUDY_TAG_KIND = {
  "study-diary":"teach", "study-review-chat":"teach", "study-critique":"teach",
  "study-sparring":"teach", "study-exam":"teach", "study-tutor":"teach",
  "study-review-judge":"judge", "study-exam-judge":"judge", "study-judge":"judge",
  "study-review-card-judge":"judge", "study-extract":"extract",
  "study-teachback":"judge", "study-wrong-retry":"judge", "study-manual-judge":"judge",
  "study-weekly":"weekly", "study-profile":"profile"
};
function budgetGateOf(opts){
  var kind = STUDY_TAG_KIND[String(opts.tag || "")];
  if(!kind) return {ok:false, reason:"tag", kind:"", scope:"", used:{}, limits:{}};
  var now = opts.now == null ? Date.now() : opts.now;
  var scope = "";
  if(opts.tag === "study-review-card-judge") scope = "review:" + studyDayKey(now);
  else if(opts.tag === "study-weekly")
    scope = String(opts.scopeId || "").indexOf("weekly:") === 0 ? opts.scopeId
      : "weekly:" + studyDayKey(weekStartTs(now));
  else if(opts.tag === "study-profile")
    scope = String(opts.scopeId || "").indexOf("profile:") === 0 ? opts.scopeId
      : "profile:" + studyDayKey(now);
  else scope = String(opts.scopeId || opts.lessonRunId || "");
  if(!scope) return {ok:false, reason:"scope", kind:kind, scope:"", used:{}, limits:budgetLimitsOf(kind, "")};
  var spend = spendStudyBudget(kind, scope, now, {purpose:opts.purpose || ""});
  if(spend.ok) opts.scopeId = scope;
  return spend;
}
function callLLM(cfg, messages, opts){
  opts = opts || {};
  var gate = budgetGateOf(opts);
  if(!gate.ok){
    var be = new Error("study budget exhausted: " + gate.reason);
    be.budgetExhausted = true;
    be.budget = gate;
    return Promise.reject(be);
  }
  var f = llmTransport || defaultLLM;
  var started = Date.now();
  var p;
  try{ p = Promise.resolve(f(cfg, messages, opts)); }
  catch(e){
    noteStudyUsage(opts, cfg, null, false, e, 0);
    return Promise.reject(e);
  }
  return withTimeout(p, opts.timeoutMs || LLM_TIMEOUT_MS, opts.tag || "study").then(function(v){
    /* 兼容两条传输：RP_NET 返回纯文本；直连 fetch 返回 {text,usage}。 */
    var text = v, usage = null;
    if(v && typeof v === "object"){
      text = v.text == null ? "" : String(v.text);
      usage = v.usage || null;
    }
    noteStudyUsage(opts, cfg, usage, true, null, Date.now() - started);
    return text;
  }, function(e){
    noteStudyUsage(opts, cfg, null, false, e, Date.now() - started);
    throw e;
  });
}

function jsonObject(raw){
  var t = String(raw == null ? "" : raw).trim();
  t = t.replace(/^```(?:json)?\s*/i, "").replace(/```\s*$/i, "").trim();
  var a = t.indexOf("{"), b = t.lastIndexOf("}");
  if(a < 0 || b <= a) return null;
  try{
    var o = JSON.parse(t.slice(a, b + 1));
    return (o && typeof o === "object" && !Array.isArray(o)) ? o : null;
  }catch(e){ return null; }
}

/* 只认正确/部分/错误三种 verdict；坏 JSON、缺字段、未知 verdict 一律 null 交回规则判定。 */
function parseVerdict(raw){
  var o = jsonObject(raw);
  if(!o) return null;
  var v = String(o.verdict || "").trim().toLowerCase();
  if(["correct", "partial", "wrong"].indexOf(v) < 0) return null;
  var feedback = typeof o.feedback === "string" ? o.feedback.trim() : "";
  var hint = typeof o.hint === "string" ? o.hint.trim() : "";
  return {verdict:v, feedback:feedback.slice(0, 200), hint:hint.slice(0, 120)};
}


ext.setLLM = setLLM;
ext.readChatCfg = readChatCfg;
ext.resolvePurposeCfg = resolvePurposeCfg;
ext.readUsageLedger = readUsageLedger;
ext.writeUsageLedger = writeUsageLedger;
ext.usageScopeOf = usageScopeOf;
ext.scopeUsageOf = scopeUsageOf;
ext.budgetLimitsOf = budgetLimitsOf;
ext.spendStudyBudget = spendStudyBudget;
ext.tokenPairOf = tokenPairOf;
ext.noteStudyUsage = noteStudyUsage;
ext.normalizePrice = normalizePrice;
ext.readStudyPricing = readStudyPricing;
ext.setStudyPricing = setStudyPricing;
ext.costOfUsage = costOfUsage;
ext.usageSummary = usageSummary;
ext.usageLine = usageLine;
ext.llmStatus = llmStatus;
ext.defaultLLM = defaultLLM;
ext.withTimeout = withTimeout;
ext.budgetGateOf = budgetGateOf;
ext.callLLM = callLLM;
ext.jsonObject = jsonObject;
ext.parseVerdict = parseVerdict;
})(typeof window !== "undefined" ? window : this);
