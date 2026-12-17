/* App 端蒸馏 LLM 直连客户端 (2026-10-07)。
 * 不走服务器, App 直接调在线 LLM 网关 (OpenAI 兼容接口)。
 * API Key 由用户在设置页填写, 存 localStorage (nd_llm_key)。
 */
var DISTILL_LLM = (function(){
"use strict";
function __hdr(base){ return (typeof window !== "undefined" && typeof window.__apiHdr === "function") ? window.__apiHdr(base) : {}; }
function __fetch(url, opts){ return (typeof window !== "undefined" && typeof window.__apiFetch === "function") ? window.__apiFetch(url, opts) : fetch(url, opts); }



/* 思考强度 (2026-12-15): 推理型模型可通过 reasoning_effort 压低思考 token。
 * 实测 deepseek-v4.1-flash: 默认 medium (17s / 961 reasoning tokens) → "low"
 * (3.7s / 172 tokens), 回答长度不变。由蒸馏配置页的「思考强度」下拉写这个键。 */
function effortCfg(){
  try{ return localStorage.getItem("nd_distill_effort") || ""; }catch(e){ return ""; }
}
function cfg(){
  if(typeof LLM !== "undefined"){ var r=LLM.resolve("distill"); return Object.assign({},r,{baseUrl:r.base}); }
  /* 多厂家用途分配优先 (2026-11-28): 「蒸馏」被指派时直接用指派的厂家+模型,
   * 不再走下方独立配置/继承逻辑。 */
  try{
    if(typeof LLM_ROLES !== "undefined"){
      var rr = LLM_ROLES.resolve("distill");
      if(rr) return {baseUrl: rr.base, key: rr.key, model: rr.model, _fromRole: true, _providerName: rr.provider || ""};
    }
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  /* v37 安全: 不再内置任何第三方默认网关。旧版本默认 baseUrl 指向第三方域名，
   * 且会继承主配置的 Key（用户主配置 base 为空时，Key 会被发往该域名）。
   * 现在 baseUrl 必须由用户显式配置，缺失时调用侧直接报错，绝不静默外发 Key。 */
  var c = {baseUrl: "", key: "", model: ""};
  var s = {};
  try{
    s = JSON.parse(localStorage.getItem("nd_distill_llm") || "{}");
    if(s.baseUrl) c.baseUrl = s.baseUrl;
    if(s.key) c.key = s.key;
    if(s.model) c.model = s.model;
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  /* 复用主设置页已配置的 LLM（用户投诉：蒸馏不应再填一遍 Key）。
     优先级：蒸馏独立配置 > 主设置 nd_api_cfg_v1。
     注意：只继承 main.base 时才算同一端点；main.base 为空则不继承 baseUrl。 */
  if(!s.baseUrl){
    try{
      var main = JSON.parse(localStorage.getItem("nd_api_cfg_v1") || "{}");
      c.key = main.key || ""; c._fromMain = true;
      if(!s.baseUrl && main.base) c.baseUrl = main.base;
      if(!s.model && main.model) c.model = main.model;
    }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  }
  return c;
}

function saveCfg(c){
  localStorage.setItem("nd_distill_llm", JSON.stringify(c));
}

// 调用统计
/* 审计 #17: 单次逻辑调用在传输层最多重试 3 次, 抽取/合成外层再各重试 2 次,
 * 单块最坏 6 次 HTTP。旧统计只有 calls/errors, UI 只报「调用 N 次」, 重试
 * 放大完全不可见。这里在原有计数结构上补 requests(实际 HTTP 次数) /
 * retries(重试次数) / byStage(分阶段 calls/requests/retries/errors), 不改
 * 重试策略本身。stage 由调用方经 opts.stage 传入, 缺省记 "misc"。 */
var _stats = {calls: 0, errors: 0, totalMs: 0, startTime: 0,
  requests: 0, retries: 0, byStage: {},
  /* 2026-12-15: 网关 usage 累加 (本次运行), reasoning 是输出的子集 */
  tokensIn: 0, tokensOut: 0, tokensReasoning: 0, tokensCached: 0};
var STAGE_LABELS = {extract: "抽取", synth: "合成", judge: "裁判", summary: "梗概",
  outline: "大纲", conflict: "冲突", arc: "弧光", worldbook: "世界书",
  openings: "开场白", relations: "关系", profile: "画像", alias: "别名", misc: "其它"};
function stageSlot(name){
  var k = name || "misc";
  var s = _stats.byStage[k];
  if(!s) s = _stats.byStage[k] = {calls: 0, requests: 0, retries: 0, errors: 0,
    tokensIn: 0, tokensOut: 0, tokensReasoning: 0, tokensCached: 0};
  return s;
}
/* 用量记账: 每次 HTTP 响应 (含被截断/空正文而最终失败的尝试) 的 usage 都计入;
 * 失败尝试同样烧 token, 不记会漏掉重试的真实成本。reasoning 单列 (推理模型占大头)。 */
function noteUsage(d, stg){
  var u = d && d.usage;
  if(!u) return;
  var pin = u.prompt_tokens || u.input_tokens || 0;
  var pout = u.completion_tokens || u.output_tokens || 0;
  var reas = (u.completion_tokens_details && u.completion_tokens_details.reasoning_tokens) || u.reasoning_tokens || 0;
  var cch = (u.prompt_tokens_details && u.prompt_tokens_details.cached_tokens) || u.cache_read_input_tokens || 0;
  _stats.tokensIn += pin; _stats.tokensOut += pout; _stats.tokensReasoning += reas; _stats.tokensCached += cch;
  if(stg){ stg.tokensIn += pin; stg.tokensOut += pout; stg.tokensReasoning += reas; stg.tokensCached += cch; }
}
function getStats(){
  var by = {};
  Object.keys(_stats.byStage).forEach(function(k){
    var s = _stats.byStage[k];
    by[k] = {calls: s.calls, requests: s.requests, retries: s.retries, errors: s.errors,
      tokensIn: s.tokensIn, tokensOut: s.tokensOut, tokensReasoning: s.tokensReasoning, tokensCached: s.tokensCached};
  });
  return {calls: _stats.calls, errors: _stats.errors, totalMs: _stats.totalMs,
    requests: _stats.requests, retries: _stats.retries, byStage: by,
    tokensIn: _stats.tokensIn, tokensOut: _stats.tokensOut,
    tokensReasoning: _stats.tokensReasoning, tokensCached: _stats.tokensCached};
}
function resetStats(){
  _stats.calls = 0; _stats.errors = 0; _stats.totalMs = 0; _stats.startTime = 0;
  _stats.requests = 0; _stats.retries = 0; _stats.byStage = {};
  _stats.tokensIn = 0; _stats.tokensOut = 0; _stats.tokensReasoning = 0; _stats.tokensCached = 0;
}
/* 宽松 JSON 解析 (2026-12-15): 模型输出常带小毛病 —— 代码围栏、弯引号、
 * 尾逗号、未加引号的裸词值 (实测 ch008 梗概被 `"location": lien ""` 搞断,
 * 整块 JSON.parse 失败 → 整块罢了)。逐级放宽: 严格 parse → 去围栏/换弯引号/
 * 尾逗号 → 裸词值补引号 → 都不行返回 null (调用方决定重试/跳过)。
 * 只在严格解析失败后走修复分支, 合法 JSON 行为完全不变。 */
function parseJsonLoose(text){
  var t = String(text == null ? "" : text).trim();
  if(!t) return null;
  t = t.replace(/^```[a-zA-Z]*\s*/, "").replace(/```\s*$/, "").trim();
  try{ return JSON.parse(t); }catch(e){}
  var s = t.replace(/[\u201C\u201D\u201E\u2033]/g, '"').replace(/[\u2018\u2019\u201A\u2032]/g, "'");
  s = s.replace(/,\s*([}\]])/g, "$1");
  try{ return JSON.parse(s); }catch(e){}
  /* 裸词紧跟一个空串 ( `"location": lien ""` → `"location": "lien"` ) */
  s = s.replace(/(:\s*)([A-Za-z_\u4e00-\u9fff][\w\u4e00-\u9fff\-]*)\s*""(\s*[,}\]])/g, '$1"$2"$3');
  /* 裸词值 ( `"location": 客厅` → `"location": "客厅"` ) */
  s = s.replace(/:\s*([A-Za-z_\u4e00-\u9fff][\w\u4e00-\u9fff\-]*)(\s*[,}\]])/g, function(m, w, r){
    return /^(true|false|null)$/.test(w) ? m : ': "' + w + '"' + r;
  });
  try{ return JSON.parse(s); }catch(e){}
  return null;
}
function fmtTokens(n){
  n = Number(n) || 0;
  if(n >= 1e8) return (n / 1e8).toFixed(2) + " 亿";
  if(n >= 1e4) return (n / 1e4).toFixed(1) + " 万";
  return String(Math.round(n));
}
function fmtStats(){
  var s = (_stats.totalMs / 1000).toFixed(0);
  return "调用 " + _stats.calls + " 次" +
    (_stats.requests > _stats.calls ? " (请求 " + _stats.requests + " 次, 重试 " + _stats.retries + ")" : "") +
    (_stats.errors ? " (失败 " + _stats.errors + ")" : "") +
    (_stats.tokensIn + _stats.tokensOut > 0 ? " · " + fmtTokens(_stats.tokensIn + _stats.tokensOut) + " token" : "") +
    " · 耗时 " + s + "s";
}
/* 分阶段摘要: 「抽取 3/5 · 合成 2/2」= 逻辑调用/实际请求; 有失败再带 ↓N。
 * max 控制最多显示几个阶段 (按请求数降序), 0/缺省显示全部。 */
function fmtStageStats(max){
  var rows = Object.keys(_stats.byStage).map(function(k){
    var s = _stats.byStage[k];
    return {k: k, s: s};
  }).filter(function(r){ return r.s.calls > 0; })
    .sort(function(a, b){ return b.s.requests - a.s.requests; });
  if(max > 0) rows = rows.slice(0, max);
  if(!rows.length) return "";
  return rows.map(function(r){
    var label = STAGE_LABELS[r.k] || r.k;
    return label + " " + r.s.calls + "/" + r.s.requests +
      (r.s.errors ? "↓" + r.s.errors : "");
  }).join(" · ");
}

/* F-H1（安全审计 P2）: 上游错误响应体此前原样拼进 Error.message —— 这段文本会走
 * onProgress 上屏、写进 probes.results[].reason 随剧本包导出。401/403 的响应体常回显
 * 掩码后的 Key 前缀、账户/组织信息，故这两种状态只留 hint、不附响应体；其余状态附体前
 * 先脱敏：①sk-/Bearer 开头的凭据串打码；②把当前配置里的 Key 原文字面替换打码。
 * 短 Key（<8 字符）不做字面替换——它会把整段正常文字拆碎。
 * 本函数导出给单测与其它模块（纯函数，不发网络请求）。 */
var MASK_MIN_KEY = 8;
function maskSecrets(s, key){
  var out = String(s == null ? "" : s);
  out = out.replace(/(sk-|Bearer\s+)[A-Za-z0-9_\-\*\.]{4,}/g, "$1***");
  var k = (key == null ? "" : String(key));
  if(k.length >= MASK_MIN_KEY) out = out.split(k).join("***");
  return out;
}

/* 错误分流: 4xx（除 429）是参数/鉴权问题, 重试 3 次只是让用户多等 6 秒;
 * 5xx、429、网络中断、超时才算可重试。 */
function mkHttpError(status, bodyText){
  var hint = status === 401 ? " 未授权(Key 无效)"
    : status === 403 ? " 无权限"
    : status === 404 ? " 接口不存在"
    : status === 429 ? " 请求过于频繁"
    : "";
  var msg = "HTTP " + status + hint;
  /* F-H1: 401/403 一律不附响应体 */
  if(bodyText && status !== 401 && status !== 403){
    var snip = String(bodyText).replace(/\s+/g, " ").trim().slice(0, 180);
    if(snip){
      var ck = "";
      try{ ck = (cfg() || {}).key || ""; }catch(_){ ck = ""; }
      msg += ": " + maskSecrets(snip, ck);
    }
  }
  var e = new Error(msg);
  e.status = status;
  e.retryable = (status === 429 || status >= 500);
  return e;
}

/* AI 诊断日志挂钩（2026-11-27 补：蒸馏线也纳入）：与 RP_NET 同契约，
 * 整轮（含内部重试）只落一条，tag=distill。思考/finish 由 inner 写进
 * 本次调用专属 sink，避免并发串话（与 RP_NET 同一课）。 */
function __dEmit(rec){
  try{
    if(typeof window !== "undefined" && typeof window.__aiLogHook === "function")
      window.__aiLogHook(rec);
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
}
function __dSnap(messages){
  try{ return JSON.parse(JSON.stringify(messages || [])); }catch(e){ return []; }
}

async function chatInner(messages, opts, sink){
  opts = opts || {};
  var c = cfg();
  if(!c.key) throw new Error(typeof llmNeedCfg === "function" ? llmNeedCfg("distill") : "还没设置小说整理模型，请去设置补 Key");
  if(!c.baseUrl) throw new Error(typeof llmNeedCfg === "function" ? llmNeedCfg("distill") : "还没设置小说整理模型，请去设置补 Key");
  _stats.calls++;
  var stg = stageSlot(opts.stage);
  stg.calls++;
  var t0 = Date.now();
  var model = opts.model || c.model;
  if(!model){
    if(c._fromRole) throw new Error(typeof llmNeedCfg === "function" ? llmNeedCfg("distill") : "还没设置小说整理模型");
    throw new Error(typeof llmNeedCfg === "function" ? llmNeedCfg("distill") : "还没设置小说整理模型，请去设置补 Key");
  }
  var url = c.baseUrl.replace(/\/$/, "") + "/chat/completions";
  /* 本次调用的 max_tokens 预算 (会在截断重试时上调, 见下方 finish_reason=length) */
  var tokCur = parseInt(opts.maxTokens, 10);
  if(!(tokCur > 0)) tokCur = 0;
  // 60s 对"6000 字正文 + 8 字段输出"在慢模型/慢网下并不宽裕, 默认放宽到 120s
  var timeoutMs = parseInt(opts.timeoutMs, 10) || 0;
  if(!(timeoutMs > 0)){
    /* 超时跟输出预算走: 推理型模型 (deepseek-v4.1-flash 等) 会把 max_tokens 的
     * 很大一部分花在 reasoning 上, 6000–16000 预算的单次调用实测能跑 2–8 分钟;
     * 固定 120s 会把正在跑的请求掐死 (实测 ch010 连掐 3 次 → 整块跳过)。
     * 按 50ms/token 估 (≈20 tok/s 下限), 不低于 120s。 */
    timeoutMs = Math.max(120000, (tokCur || 0) > 0 ? tokCur * 50 : 0);
  }
  /* 外部中止信号 (蒸馏页「中止」按钮经 run 的 AbortController 传入):
   * 信号一到, 在飞的 fetch 立刻断, 且不许重试——旧实现只能等 120s 超时
   * ×3 次重试耗完才停, 用户点了中止像没点 (2026-11-28 真机实报)。 */
  var extSignal = opts.signal || null;
  if(extSignal && extSignal.aborted){
    var eA = new Error("已中止"); eA.retryable = false; throw eA;
  }
  var lastErr = null;
  var _eff = (opts && opts.reasoningEffort != null) ? opts.reasoningEffort : effortCfg();
  /* v37: 去掉硬编码的第三方 fallback 模型——它会让用户 Key 被发往非预期模型/渠道。 */
  var models = [model];
  var dropTemp = false;
  for(var mi = 0; mi < models.length; mi++){
    var fatal = false;
    for(var attempt = 0; attempt < 3; attempt++){
      _stats.requests++; stg.requests++;
      var ctrl = (typeof AbortController !== "undefined") ? new AbortController() : null;
      var timer = ctrl ? setTimeout(function(){ try{ ctrl.abort(); }catch(_){ console.warn('[fusheng]', _ && _.message || _); } }, timeoutMs) : null;
      var onExtAbort = null;
      if(ctrl && extSignal){
        onExtAbort = function(){ try{ ctrl.abort(); }catch(_){ console.warn('[fusheng]', _ && _.message || _); } };
        if(extSignal.aborted) onExtAbort();
        else if(extSignal.addEventListener) extSignal.addEventListener("abort", onExtAbort, {once: true});
      }
      try{
        // 批量画像一次要产出多个角色的档案，输出会明显变长；不显式给上限时
        // 部分网关按 4096 截断，JSON 会断在半途 → 解析失败 → 回退逐人（很慢）。
        var body = {model: models[mi], messages: messages};
        if(!dropTemp) body.temperature = opts.temp || 0.7;
        if(tokCur > 0) body.max_tokens = tokCur;
        if(_eff) body.reasoning_effort = _eff;
        var r = await __fetch(url, {
          method: "POST",
          headers: Object.assign({"Content-Type": "application/json", "Authorization": "Bearer " + c.key}, __hdr(c.baseUrl)),
          body: JSON.stringify(body),
          signal: ctrl ? ctrl.signal : undefined
        });
        if(!r.ok){
          var eb = "";
          try{ eb = await r.text(); }catch(_){ console.warn('[fusheng]', _ && _.message || _); }
          throw mkHttpError(r.status, eb);
        }
        var d = await r.json();
        noteUsage(d, stg);
        var msg0 = (((d.choices || [])[0] || {}).message || {});
        if(sink){ sink.reasoning = msg0.reasoning_content || msg0.reasoning || ""; sink.finish = ((d.choices || [])[0] || {}).finish_reason || ""; }
        var content = msg0.content || "";
        var fin = (sink && sink.finish) || "";
        /* 截断/预算耗尽检测 (finish_reason=length): 回复被 max_tokens 砍断, 结尾是半截 JSON。
         * 旧实现把截断当成功返回 → 上层 parse 失败 → 整块静默跳过 / 重试同长度。
         * 现在: 还有预算就抬 1.5 倍 (上限 32000) 重试。
         * 注意必须放在「空正文」判定之前: 推理模型会把 max_tokens 全花在
         * reasoning_content 上, content 为空且 finish=length —— 旧实现把它报成
         * 「空正文」并按同样预算重试, 永远救不回来 (实测 3/6 块如此失败)。 */
        if(fin === "length" && tokCur > 0 && tokCur < 32000 && attempt < 2){
          var nextTok = Math.min(32000, Math.round(tokCur * 1.5));
          if(nextTok > tokCur){
            lastErr = new Error("输出被截断 (finish_reason=length, max_tokens=" + tokCur + ")，放大到 " + nextTok + " 重试");
            lastErr.retryable = true;
            tokCur = nextTok;
            throw lastErr;
          }
        }
        if(!content.trim()) throw new Error("空正文");
        _stats.totalMs += Date.now() - t0;
        return {content: content, model: models[mi]};
      }catch(e){
        lastErr = e;
        if(e && e.name === "AbortError"){
          lastErr = new Error("请求超时 (" + Math.round(timeoutMs / 1000) + "s)");
          lastErr.retryable = true;
        }
        if(extSignal && extSignal.aborted){
          lastErr = new Error("已中止");
          lastErr.retryable = false;
        }
        /* 400 且本次带了 temperature: 可能是参数严格型模型拒收,
         * 去掉 temperature 再试一次 (只翻一次, 不无限重试)。 */
        if(lastErr && lastErr.status === 400 && !dropTemp){
          dropTemp = true;
          lastErr.retryable = true;
        }
        // 不可重试的错误直接冒泡, 不要拿 6 秒换同一个 401
        if(lastErr && lastErr.retryable === false){ fatal = true; break; }
        if(attempt < 2){
          _stats.retries++; stg.retries++;
          /* 429 (如 zen 免费池 "free tier temporarily throttled upstream") 通常要
           * 几秒~十几秒才恢复: 2s/4s 退避会白烧 3 次然后整块失败。429 改 10s/20s。 */
          var waitMs = 2000 * (attempt + 1);
          if(lastErr && lastErr.status === 429) waitMs = 10000 * (attempt + 1);
          await new Promise(res=>setTimeout(res, waitMs));
        }
      }finally{
        if(timer) clearTimeout(timer);
        if(onExtAbort && extSignal && extSignal.removeEventListener) extSignal.removeEventListener("abort", onExtAbort);
      }
    }
    if(fatal) break;
  }
  _stats.errors++;
  stg.errors++;
  _stats.totalMs += Date.now() - t0;
  throw lastErr || new Error("LLM 调用失败");
}

async function chat(messages, opts){
  var t0 = Date.now();
  var sink = {};
  var modelName = (opts && opts.model) || cfg().model || "";
  try{
    var out = await chatInner(messages, opts, sink);
    __dEmit({ts: t0, ms: Date.now() - t0, model: out.model || modelName, stream: false,
      tag: "distill", messages: __dSnap(messages), reply: out.content || "",
      params: (opts && (opts.temp != null || opts.maxTokens != null)) ? {t: opts.temp, max: opts.maxTokens} : null,
      thinking: sink.reasoning || "", finish: sink.finish || ""});
    return out;
  }catch(e){
    __dEmit({ts: t0, ms: Date.now() - t0, model: modelName, stream: false,
      tag: "distill", messages: __dSnap(messages), reply: "",
      params: (opts && (opts.temp != null || opts.maxTokens != null)) ? {t: opts.temp, max: opts.maxTokens} : null,
      thinking: sink.reasoning || "", finish: sink.finish || "",
      error: String((e && e.message) || e)});
    throw e;
  }
}

return {cfg: cfg, saveCfg: saveCfg, chat: chat, getStats: getStats, resetStats: resetStats, fmtStats: fmtStats, fmtStageStats: fmtStageStats, fmtTokens: fmtTokens, parseJsonLoose: parseJsonLoose,
  mkHttpError: mkHttpError, maskSecrets: maskSecrets};
})();
