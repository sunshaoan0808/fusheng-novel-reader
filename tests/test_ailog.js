/* AI 诊断日志验收（2026-11-26）：RP_AILOG 功能（落盘/思考拆分/环形淘汰/
 * 开关/分析拼装）+ 传输层挂钩静态断言。 */
const fs = require("fs"), vm = require("vm");
const WWW = fs.existsSync("assets/www") ? "assets/www" : "www";
let pass = 0, fail = 0;
const t = (n, c) => { c ? pass++ : (fail++, console.log("FAIL:", n)); };
const rd = p => fs.readFileSync(WWW + p, "utf8");

function mkCtx(){
  const store = {};
  const ctx = { console, Date, JSON, Math, Promise, Set, Array, Object, String, Number,
    localStorage: { getItem: k => (k in store ? store[k] : null),
      setItem: (k, v) => { store[k] = String(v); }, removeItem: k => { delete store[k]; } },
    window: {} };
  ctx.window.localStorage = ctx.localStorage;
  vm.createContext(ctx);
  vm.runInContext(rd("/rp/ailog.js"), ctx);
  return ctx;
}
const ctx = mkCtx();
const A = ctx.RP_AILOG;
t("模块与 hook 已注册", !!A && typeof ctx.window.__aiLogHook === "function");
const hook = ctx.window.__aiLogHook;

/* 基本落盘 + reasoning 字段 */
hook({ ts: 1000, ms: 500, model: "m1", stream: false, messages: [{role: "system", content: "SYS"}, {role: "user", content: "你好"}], thinking: "我想想", reply: "答复一" });
let sums = A.summaries();
t("记录落盘且摘要正确", sums.length === 1 && sums[0].promptChars === 5 && sums[0].thinkChars === 3 && sums[0].replyChars === 3);
const e1 = A.get(sums[0].id);
t("详情含完整提示词", e1.messages.length === 2 && e1.messages[0].content === "SYS" && e1.thinking === "我想想");

/* <think> 内嵌拆分 */
hook({ ts: 2000, ms: 1, model: "m1", messages: [{role: "user", content: "q"}], reply: "<think>内心戏</think>正文" });
const e2 = A.get(A.summaries()[0].id);
t("think 段拆进思考、答复存净文本", e2.thinking === "内心戏" && e2.reply === "正文");

/* 错误记录 */
hook({ ts: 3000, ms: 1, model: "m1", messages: [], reply: "", error: "接口返回 429" });
t("错误记录在案", A.summaries()[0].error === "接口返回 429");

/* 开关 */
A.setEnabled(false);
hook({ ts: 4000, ms: 1, model: "m1", messages: [], reply: "不该记" });
t("关记录时不落盘", A.summaries().length === 3);
A.setEnabled(true);

/* 条数淘汰：无 tag 的都算聊天类，灌到 45 条只留聊天环上限 30，最旧的被淘
 * （2026-11-27 分环后口径；分环细则在 test_ailog_flywheel 验） */
for(let i = 0; i < 45; i++) hook({ ts: 5000 + i, ms: 1, model: "m", messages: [{role: "user", content: "x" + i}], reply: "r" });
t("聊天环上限 30", A.summaries().length === 30);
t("最旧的已被淘汰", !A.get(e1.id));

/* 字数淘汰：单条巨型记录进来后总量不超上限 */
A.clear();
hook({ ts: 1, ms: 1, model: "m", messages: [{role: "user", content: "a".repeat(1000)}], reply: "r" });
hook({ ts: 2, ms: 1, model: "m", messages: [{role: "user", content: "b".repeat(A.MAX_CHARS)}], reply: "r" });
t("字数上限生效（总量不超限或只剩巨型条）", A.stats().chars <= A.MAX_CHARS || A.stats().n === 1);

/* 分析拼装 + 留存 */
A.clear();
hook({ ts: 9000, ms: 1, model: "m9", messages: [{role: "system", content: "人设"}, {role: "user", content: "在吗"}], thinking: "思考X", reply: "答复Y" });
let captured = null;
A.analyze((cfg, msgs) => { captured = msgs; return Promise.resolve("诊断结论Z"); }, {}, 10).then(text => {
  t("分析返回结论", text === "诊断结论Z");
  t("诊断材料含三段", captured && captured[1].content.includes("人设") && captured[1].content.includes("思考X") && captured[1].content.includes("答复Y"));
  t("诊断系统词含代写检查", captured[0].content.includes("代写"));
  t("结论已留存", A.loadAnalyses().length === 1);
  /* 导出包 */
  const ex = A.exportObj();
  t("导出包含记录与分析", ex.records.length === 1 && ex.analyses.length === 1 && ex.kind === "ai-diag-log");
  /* 传输层挂钩静态断言 */
  const chat = rd("/rp/chat.js");
  t("传输层三包装齐全", chat.includes("completeInner") && chat.includes("streamInner") && chat.includes("visionCompleteInner") && chat.includes("__aiEmit"));
  t("reasoning 双路捕获（局部 sink 防串话）", chat.includes("reasoning_content") && chat.includes("sink.reasoning = (sink.reasoning || \"\") + rk") && chat.includes("thinking: sink.reasoning"));
  const appjs = rd("/app.js");
  t("设置页有诊断入口", appjs.includes("showAiLog()") && appjs.includes("AI 诊断"));
  const idx = rd("/index.html");
  t("index 引入两个新文件", idx.includes("rp/ailog.js") && idx.includes("js/app_ailog.js"));
}).then(() => uiTests())
.catch(e => { console.log("FAIL: 异常", e); process.exit(1); });

/* ================= UI 层行为验收（2026-12 打磨新增） =================
 * 在 vm 里真加载 rp/ailog.js + js/app_ailog.js，mock 页面全局（titleEl/
 * subEl/view/document/rpToast…），验 aiLogAnalyze 的三个真问题：
 * U1 分析成功后页面不刷新 → 台账/历次分析/提醒全旧（状态不一致）;
 * U2 分析进行中可重复发起 → 双份模型调用 + 结果竞态（竞态）;
 * U3 complete 以 null 拒绝时 catch 里 e.message 直接炸穿（空值崩溃）。 */
function mkUI(over){
  const store = {}, els = {}, toasts = [], downloads = [];
  const esc = s => String(s == null ? "" : s).replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;").replace(/"/g,"&quot;").replace(/'/g,"&#39;");
  const jq = x => String(x == null ? "" : x).replace(/\\/g,"\\\\").replace(/'/g,"\\'").replace(/"/g,"&quot;");
  const view = {};
  Object.defineProperty(view, "innerHTML", {
    get(){ return view._h; },
    set(h){ view._h = h; els["ailog_result"] = { innerHTML: "" }; }  /* 每次重渲染都换新的结果框，贴近真实 DOM */
  });
  const ctx = {
    console, Date, JSON, Math, Promise, Set, Map, Array, Object, String, Number, Boolean, RegExp, Error,
    localStorage: { getItem: k => (k in store ? store[k] : null),
      setItem: (k, v) => { store[k] = String(v); }, removeItem: k => { delete store[k]; } },
    document: { body: { classList: { remove(){}, add(){} } }, getElementById: id => els[id] || null },
    titleEl: { textContent: "" }, subEl: { textContent: "" }, view,
    esc, jq, icon: s => "<i>" + s + "</i>",
    rpToast: m => toasts.push(String(m)),
    uiConfirm: async () => true,
    downloadJson: (name, obj) => downloads.push({ name, obj }),
    readFileLimited: async () => "",
    getCfg: () => ({ base: "https://api.test/v1", model: "m1" }),
    llmNeedCfg: tag => "需要配置(" + tag + ")",
    showSettings: () => {},
    __scrollKeepBegin: k => k, __scrollKeepEnd: () => {},
    __backAction: null,
    RP_NET: { complete: async () => "默认结论" },
    _store: store, _els: els, _toasts: toasts, _downloads: downloads,
  };
  Object.assign(ctx, over || {});
  ctx.window = ctx;   /* window === globalThis，贴近浏览器：裸 showAiLog()/window.showAiLog= 同源 */
  vm.createContext(ctx);
  vm.runInContext(rd("/rp/ailog.js"), ctx);
  vm.runInContext(rd("/js/app_ailog.js"), ctx);
  return ctx;
}
async function uiTests(){
  /* 防挂死看门狗：旧代码里未完成的 await 会让进程空转退出而不报 FAIL */
  const guard = setTimeout(()=>{ console.log("FAIL: uiTests 超时挂起"); console.log("ailog: " + pass + " pass, " + (fail + 1) + " fail"); process.exit(1); }, 8000);
  /* ---- 页面基本渲染冒烟 ---- */
  let u = mkUI();
  u.window.__aiLogHook({ ts: Date.now(), ms: 5000, model: "m9", messages: [{role: "user", content: "在吗"}], reply: "答复" });
  u.showAiLog();
  t("UI: 页面渲染出记录与按钮", u.view._h.includes("AI 分析最近 10 条") && u.view._h.includes("提示词 2 字"));

  /* ---- U1: 分析成功后必须刷新台账并把结论放回结果框 ---- */
  u = mkUI();
  u.window.__aiLogHook({ ts: Date.now(), ms: 1, model: "m", messages: [{role: "user", content: "q"}], reply: "r" });
  u.RP_NET.complete = async () => "结论全文\n```json\n[{\"title\":\"UI新台账问题\",\"evidence\":\"证据\",\"severity\":\"mid\"}]\n```";
  u.showAiLog();
  t("UI: 基线页面不含新台账", !u.view._h.includes("UI新台账问题"));
  await u.aiLogAnalyze({ disabled: false });
  t("UI: 分析成功后页面刷新，新台账立即可见", u.view._h.includes("UI新台账问题"));
  t("UI: 刷新后结论仍在结果框", (u._els["ailog_result"] || {}).innerHTML.includes("诊断完成") && (u._els["ailog_result"] || {}).innerHTML.includes("结论全文"));
  t("UI: 分析成功后历次分析列表刷新", u.view._h.includes("历次分析"));

  /* ---- U2: 分析进行中不得重复发起（双份模型调用/结果竞态） ---- */
  u = mkUI();
  u.window.__aiLogHook({ ts: Date.now(), ms: 1, model: "m", messages: [{role: "user", content: "q"}], reply: "r" });
  let calls = 0;
  const releases = [];
  u.RP_NET.complete = () => { calls++; return new Promise(r => { releases.push(r); }); };
  u.showAiLog();
  const p1 = u.aiLogAnalyze({ disabled: false });
  const p2 = u.aiLogAnalyze({ disabled: false });
  t("UI: 进行中重复点击不再发起第二次模型调用", calls === 1);
  releases.forEach(r => r("ok"));
  await Promise.all([p1, p2]);
  t("UI: 第二次点击给出进行中提示", u._toasts.some(x => x.includes("进行中")));
  const n2 = releases.length;
  const p3 = u.aiLogAnalyze({ disabled: false });
  await Promise.resolve();
  releases.slice(n2).forEach(r => r("ok2"));
  await p3;
  t("UI: 完成后可再次发起分析", calls === 2);

  /* ---- U3: complete 以 null 拒绝不得炸穿调用方 ---- */
  u = mkUI();
  u.window.__aiLogHook({ ts: Date.now(), ms: 1, model: "m", messages: [{role: "user", content: "q"}], reply: "r" });
  u.RP_NET.complete = async () => { throw null; };
  u.showAiLog();
  let rejected = false;
  try{ await u.aiLogAnalyze({ disabled: false }); }catch(e){ rejected = true; }
  t("UI: null 拒绝不产生未捕获异常", !rejected);
  t("UI: null 拒绝时失败提示可见", (u._els["ailog_result"] || {}).innerHTML.includes("分析失败"));

  clearTimeout(guard);
  console.log("ailog: " + pass + " pass, " + fail + " fail");
  process.exit(fail ? 1 : 0);
}
