/* B19 伏笔面板串味 · 回归测试
 *
 * 根因: www/data/foreshadow_cal.js 是纯《红楼梦》蒸馏产物, 无 runId 隔离,
 *       rp/foreshadow.js 直接读 window.__CAL__; 抽屉两处"伏笔面板"入口
 *       (app.js 单聊/群聊 drawer) 与 window.showForeshadow 无任何小说门禁,
 *       renderForeshadow 还硬编码 runs["honglou_full"]。
 *       → 任何导入卡(夜行录/青灯录…)打开伏笔面板都看到红楼伏笔。
 *
 * 修法: 入口按当前聊天的小说世界门禁 (app.js foreRunFor/foreAvailable/foreEntryHTML/
 *       showForeshadow), 只有 novel==="红楼梦" 的聊天才显示并可打开面板。
 *
 * 覆盖:
 *   1. 两张不同导入卡(小说都不是红楼梦)抽屉都无入口, 直接调用 showForeshadow
 *      弹提示且不渲染任何伏笔 —— 互不串, 也不串到红楼。
 *   2. 导入卡与红楼同名人物(都叫"林黛玉"): 导入卡看不到面板, honglou_full 的
 *      林黛玉正常看到 —— 同名不构成放行条件。
 *   3. honglou_full 红楼卡: 单聊/群聊抽屉入口都在, 面板分组与条目渲染正常。
 *   4. 非红楼蒸馏 run(水浒传)群聊也不出现入口 (门禁按小说而非按 runId 白名单)。
 *
 * 沙箱写法参照 tests/test_imported_parity_phase23.js; 真实走 showChat()/showGroupChat()
 * 渲染抽屉 DOM, 不测假 helper。
 */
const fs = require("fs"), vm = require("vm");
const WWW = fs.existsSync("assets/www") ? "assets/www" : "www";
const { APP_FILES: __APP_FILES, appSource: __appSource } = require("./lib_appsrc.js"); /* v41: app.js 拆分后按加载顺序取全部分段 */

const vmEval = (c, code)=> vm.runInContext(code, c);
let pass = 0, fail = 0;
const t = (n, c, d)=>{ c ? pass++ : (fail++, console.log("FAIL:", n, d === undefined ? "" : d)); };

function mkEl(){
  return {innerHTML: "", textContent: "", value: "", checked: false, tagName: "", scrollTop: 0,
    classList: {add(){}, remove(){}, toggle(){}, contains(){ return false; }},
    style: {}, dataset: {}, children: [], childNodes: [],
    querySelector(){ return null; }, querySelectorAll(){ return []; },
    createElement: () => mkEl(), createTextNode: () => mkEl(),
    appendChild(){}, removeChild(){}, insertBefore(){}, replaceChild(){},
    cloneNode(){ return mkEl(); }, setAttribute(){}, getAttribute(){ return null; },
    removeAttribute(){}, closest(){ return null; }, focus(){}, blur(){}, click(){},
    scrollTo(){}, addEventListener(){}, removeEventListener(){},
    getBoundingClientRect(){ return {left:0,top:0,right:0,bottom:0,width:0,height:0}; }};
}
function mkCtx(files){
  const store = {};
  const ls = {getItem: k => (k in store ? store[k] : null),
    setItem: (k, v) => { store[k] = String(v); }, removeItem: k => { delete store[k]; },
    key: i => Object.keys(store)[i] || null, get length(){return Object.keys(store).length; }};
  const els = {};
  const doc = {body: mkEl(), head: mkEl(), documentElement: mkEl(),
    getElementById: id => els[id] || (els[id] = mkEl()),
    querySelector: sel => { const m = String(sel).match(/^#([\w-]+)$/);
      return m ? (els[m[1]] || (els[m[1]] = mkEl())) : null; },
    querySelectorAll: () => [], createElement: () => mkEl(), createTextNode: () => mkEl(),
    addEventListener(){}, removeEventListener(){}};
  const ctx = {localStorage: ls, document: doc, console, __store: store,
    alert(){}, confirm(){ return true; }, prompt(){ return null; },
    /* 2026-12 打磨修复: 原先 setTimeout 只回 id 从不执行回调, showChat(group) 里
     * warmChatMedia/warmFonts 的 Promise.race(…, setTimeout(race 兜底)) 永不 settle,
     * main() 卡在 gBtn 上 await → 事件循环抽干 → 进程带 exit 0 静默退出,
     * 第 4 节起的所有断言一条没跑(假绿)。回调延到微任务执行, 与浏览器语义近似。 */
    setTimeout: (fn, ms) => { if(typeof fn === "function") Promise.resolve().then(fn); return 0; },
    clearTimeout(){}, clearInterval(){}, setInterval: () => 0,
    fetch: () => Promise.reject(new Error("no net")),
    requestAnimationFrame: () => 0, scrollTo(){}, devicePixelRatio: 2,
    Image: function(){ this.src = ""; }, Blob: function(){},
    URL: {createObjectURL: () => "blob:x", revokeObjectURL(){}},
    navigator: {userAgent: "node", language: "zh", clipboard: {writeText(){}}},
    matchMedia: () => ({matches:false, addEventListener(){}, addListener(){}}),
    addEventListener(){}, removeEventListener(){}};
  ctx.window = ctx; ctx.globalThis = ctx;
  vm.createContext(ctx);
  for(const f of files) vm.runInContext(fs.readFileSync(WWW + "/" + f, "utf8"), ctx, {filename: f});
  return ctx;
}
const RP_FILES = ["data.js", "icons.js", "rp/escutil.js", "rp/scope.js", "rp/lorebook.js", "rp/prompt.js",
  "rp/preset.js", "rp/persona.js", "rp/memory.js", "rp/apex.js", "rp/tasks.js",
  "rp/cardwriter.js", "rp/ooc.js", "rp/playstats.js", "rp/portrait.js", "rp/chat.js",
  "rp/aifill.js", "rp/group.js", "rp/cardexport.js", "rp/cardimport.js", "rp/foreshadow.js",
  "rp/agent_lorekeeper.js", "rp/agent_relations.js", "rp/agent_cardevo.js", "rp/warn.js"];

/* 蒸馏基线: 一部红楼 + 一部水浒(用来验证门禁按小说走而不是按 runId 白名单) */
const BASE_RUNS = {honglou_full: {run_id: "honglou_full", novel: "红楼梦",
    worldbook: [{title: "红楼条目", content: "大观园的规矩", enabled: true}],
    relations: [{a: "林黛玉", b: "贾宝玉", summary: "两小无猜"}],
    foreshadowing: [], corrections: []},
  shuihu_full: {run_id: "shuihu_full", novel: "水浒传", worldbook: [], relations: [],
    foreshadowing: [], corrections: []}};
const BASE_CARDS = {honglou_full: [{name: "林黛玉", fields: {timeline_stage: "大观园时期"}},
    {name: "薛宝钗", fields: {}}], shuihu_full: [{name: "林冲", fields: {}}]};

/* 事件日历 fixture: schema {t:埋设, te:回收, ch:回目, c:人物[], s:文本, k:类型, sub} */
const CAL = [
  {t:1, te:214, ch:120, c:["贾宝玉","林黛玉"], s:"绛珠还泪之约, 是全书情缘总根", k:"foreshadowing", sub:"贾宝玉"},
  {t:5, te:null, ch:5, c:["王熙凤"], s:"凤姐初见黛玉时的伏笔, 待回收", k:"foreshadowing", sub:"王熙凤"},
  {t:1, te:1, ch:1, c:["贾宝玉"], s:"顽石入世", k:"event", sub:"贾宝玉"}];

function mkRaw(name, novel){
  return {name: name, tags: [novel], description: name + "其人。", personality: "寡言",
    scenario: "夜雨敲窗。", system_prompt: "扮演" + name + ", 语气克制。",
    post_history_instructions: "回复不超过三段。", creator_notes: "作者是个夜猫子。",
    creator: "作者甲", character_version: "2.1",
    first_mes: "……" + name + "抬眼。", alternate_greetings: ["……" + name + "搁下笔。"],
    mes_example: "{{user}}: 你来了？\n{{char}}: 嗯。",
    extensions: {example_dialogue: "你来了？<START>嗯。"},
    character_book: {name: novel + "志", entries: [
      {keys: ["银铃"], content: "银铃是当铺的镇店之物, 摇三声即有人来。", enabled: true}]}};
}
const seedCard = (ctx, raw)=>
  vmEval(ctx, "RP_CARDIMPORT.add(RP_CARDIMPORT.normalizeTavern(" + JSON.stringify(raw) + "));");

/* 真正走 showChat() 渲染抽屉 DOM, 返回抽屉里的伏笔面板入口片段 */
async function drawerHTML(ctx, mode, runId, name, members){
  vmEval(ctx, "CHAT.mode=" + JSON.stringify(mode) + "; CHAT.runId=" + JSON.stringify(runId) +
    "; CHAT.name=" + JSON.stringify(name) + "; CHAT.members=" + JSON.stringify(members || []) + ";");
  await vmEval(ctx, "showChat();");
  const html = vmEval(ctx, "document.getElementById('view').innerHTML");
  const m = html.match(/<button class="ditem"[^>]*>[\s\S]{0,400}?伏笔面板<\/button>/);
  return m ? m[0] : "";
}
/* 捕获 rpToast + 页面内容, 走真实 showForeshadow() */
function callShow(ctx){
  return vmEval(ctx, `(function(){
    window.__toasts = [];
    window.rpToast = (m)=>{ window.__toasts.push(m); };
    document.getElementById('view').innerHTML = 'KEEP';
    showForeshadow();
    return JSON.stringify({toasts: window.__toasts, html: document.getElementById('view').innerHTML});
  })()`);
}
const viewHTML = (ctx)=> vmEval(ctx, "document.getElementById('view').innerHTML");
const GATE_MSG = "伏笔面板仅支持《红楼梦》蒸馏剧本";

async function main(){
  const c = mkCtx(RP_FILES.concat(__APP_FILES(WWW)));
  vmEval(c, "window.__DATA__ = " + JSON.stringify({index: [], runs: BASE_RUNS, rp_cards: BASE_CARDS}) + ";");
  vmEval(c, "window.__CAL__ = " + JSON.stringify(CAL) + ";");
  /* 三张导入卡: 两张不同小说 + 一张与红楼同名人物 */
  seedCard(c, mkRaw("沈砚", "夜行录"));
  seedCard(c, mkRaw("白薇", "青灯录"));
  seedCard(c, mkRaw("林黛玉", "夜行录"));

  /* ---------- 1. 两张不同导入卡都看不到红楼伏笔 ---------- */
  for(const [name, novel] of [["沈砚", "夜行录"], ["白薇", "青灯录"]]){
    const btn = await drawerHTML(c, "single", "imported", name);
    t("B19 导入卡" + name + "(" + novel + ") 单聊抽屉无伏笔面板入口", btn === "", btn);
    const r = JSON.parse(callShow(c));
    t("B19 导入卡" + name + " showForeshadow 弹提示",
      r.toasts.some(m=>String(m).indexOf(GATE_MSG) >= 0), JSON.stringify(r.toasts));
    t("B19 导入卡" + name + " showForeshadow 不渲染任何伏笔",
      r.html === "KEEP", r.html);
    t("B19 导入卡" + name + " 渲染页无红楼伏笔文本",
      r.html.indexOf("绛珠还泪之约") < 0 && r.html.indexOf("凤姐初见黛玉") < 0, r.html);
  }

  /* ---------- 2. 与蒸馏书同名人物不串 ---------- */
  const sameBtn = await drawerHTML(c, "single", "imported", "林黛玉");
  t("B19 导入卡林黛玉(夜行录) 与红楼同名仍无入口", sameBtn === "", sameBtn);
  const sameR = JSON.parse(callShow(c));
  t("B19 导入卡林黛玉(夜行录) 直接调用被拦下",
    sameR.html === "KEEP" && sameR.toasts.some(m=>String(m).indexOf(GATE_MSG) >= 0),
    JSON.stringify(sameR));

  const hlBtn = await drawerHTML(c, "single", "honglou_full", "林黛玉");
  t("B19 蒸馏林黛玉(红楼梦) 入口照常存在", hlBtn.indexOf("showForeshadow()") >= 0, hlBtn);
  const hlR = JSON.parse(callShow(c));
  t("B19 蒸馏林黛玉 面板标题与条目正常渲染",
    vmEval(c, "document.getElementById('title').innerHTML").indexOf("伏笔面板") >= 0 &&
    hlR.html.indexOf("凤姐初见黛玉时的伏笔") >= 0 &&
    hlR.html.indexOf("未回收 · 1") >= 0, hlR.html.slice(0, 160));
  t("B19 蒸馏林黛玉 不弹门禁提示", !hlR.toasts.some(m=>String(m).indexOf(GATE_MSG) >= 0),
    JSON.stringify(hlR.toasts));

  /* ---------- 3. 红楼面板分组/渲染不受影响 ---------- */
  t("B19 红楼面板副标题带书名", /未回收 1 · 已回收 1/.test(
    vmEval(c, "document.getElementById('sub').textContent")),
    vmEval(c, "document.getElementById('sub').textContent"));
  t("B19 红楼面板未回收 tab 列出待回收伏笔",
    viewHTML(c).indexOf("凤姐初见黛玉时的伏笔") >= 0);
  vmEval(c, "window.fsTab('resolved');");
  const resHtml = viewHTML(c);
  t("B19 红楼面板已回收 tab 列出已回收伏笔",
    resHtml.indexOf("绛珠还泪之约") >= 0 && resHtml.indexOf("已回收 · 第 120 回兑现") >= 0,
    resHtml.slice(0, 200));
  t("B19 已回收 tab 不再出现未回收条目", resHtml.indexOf("凤姐初见黛玉时的伏笔") < 0);
  t("B19 红楼副标题按当前 run 取书名",
    vmEval(c, "document.getElementById('sub').textContent").indexOf("红楼梦") === 0,
    vmEval(c, "document.getElementById('sub').textContent"));
  /* 回目下钻仍可用 */
  vmEval(c, "window.fsTab('resolved'); window.foreshadowChapter(120);");
  t("B19 回目下钻渲染事件", viewHTML(c).indexOf("绛珠还泪之约") >= 0, viewHTML(c).slice(0, 160));

  /* ---------- 4. 群聊 + 非红楼蒸馏 run ---------- */
  const gBtn = await drawerHTML(c, "group", "honglou_full", null, ["林黛玉", "薛宝钗"]);
  t("B19 红楼群聊抽屉有伏笔面板入口", gBtn.indexOf("showForeshadow()") >= 0, gBtn);
  const shBtn = await drawerHTML(c, "group", "shuihu_full", null, ["林冲"]);
  t("B19 水浒群聊抽屉无伏笔面板入口(门禁按小说)", shBtn === "", shBtn);
  const shR = JSON.parse(callShow(c));
  t("B19 水浒群聊直接调用被拦下",
    shR.html === "KEEP" && shR.toasts.some(m=>String(m).indexOf(GATE_MSG) >= 0),
    JSON.stringify(shR));

  /* ---------- 5. 门禁 helper 自身语义 ---------- */
  const probe = (runId, name)=> vmEval(c, "(function(){CHAT.runId=" + JSON.stringify(runId) +
    ";CHAT.name=" + JSON.stringify(name) + ";return JSON.stringify(foreAvailable());})()");
  t("B19 foreAvailable: honglou_full=真", probe("honglou_full", "林黛玉") === "true");
  t("B19 foreAvailable: shuihu_full=假", probe("shuihu_full", "林冲") === "false");
  t("B19 foreAvailable: 导入卡(夜行录)=假", probe("imported", "沈砚") === "false");
  t("B19 foreAvailable: 找不到卡=假", probe("imported", "不存在的人") === "false");

  t("B19 foreAvailable: null runId=假",
      vmEval(c, "CHAT.runId=null; CHAT.name=null; JSON.stringify(foreAvailable())") === "false");

  /* ---------- 6. F1 慢网懒加载期间的并发调用 (2026-12 打磨) ----------
   * 现象: RP_FORE 未加载时连续两次 showForeshadow(), 第二次因 __foreLoading 布尔锁
   *       直接跳过等待分支, 在数据尚未就绪时误弹「伏笔数据未加载」。
   * 期望: 并发调用共享同一在途 ensureData, 都等加载完成后正常渲染面板。 */
  vmEval(c, "CHAT.mode='single'; CHAT.runId='honglou_full'; CHAT.name='林黛玉';");
  vmEval(c, "window.__CAL_SAVED = window.__CAL__; window.__CAL__ = []; /* 模拟 foreshadow_cal 未加载 */");
  vmEval(c, `RP_LAZY = { ensureData: function(){ return new Promise(function(r){ window.__lazyResolve = r; }); } };
    window.__toastsF1 = []; rpToast = function(m){ window.__toastsF1.push(String(m)); };
    document.getElementById('view').innerHTML = 'KEEPF1';`);
  const f1p1 = vmEval(c, "showForeshadow()");
  const f1p2 = vmEval(c, "showForeshadow()"); /* 第一单还在途中的并发调用 */
  t("F1 在途时 __CAL__ 仍空 (断言前置条件成立)",
      vmEval(c, "RP_FORE.items().length") === 0);
  vmEval(c, "window.__CAL__ = window.__CAL_SAVED; if(window.__lazyResolve) window.__lazyResolve();");
  await Promise.all([f1p1, f1p2]);
  const f1Toasts = vmEval(c, "JSON.stringify(window.__toastsF1)");
  t("F1 并发调用不误弹「伏笔数据未加载」", f1Toasts.indexOf("伏笔数据未加载") < 0, f1Toasts);
  t("F1 加载完成后面板正常渲染", viewHTML(c).indexOf("凤姐初见黛玉时的伏笔") >= 0,
      viewHTML(c).slice(0, 160));

  /* ---------- 7. F2 delMsg 索引边界 (2026-12 打磨) ----------
   * 现象: 菜单渲染后历史变短/索引异常时, h.splice(-1,1) 会删掉最后一条消息(数据丢失),
   *       越界索引则白白重写一次存储。修后: 非法索引中止并提示, 合法删除不受影响。 */
  vmEval(c, `CHAT.mode='single'; CHAT.runId='honglou_full'; CHAT.name='林黛玉';
    renderChat = function(){};
    window.__toastsF2 = []; rpToast = function(m){ window.__toastsF2.push(String(m)); };
    localStorage.setItem(chatHistKey(), JSON.stringify([{role:'user',content:'甲'},{role:'assistant',content:'乙'}]));`);
  vmEval(c, "delMsg(-1);");
  t("F2 delMsg(-1) 不删最后一条消息", vmEval(c, "JSON.parse(localStorage.getItem(chatHistKey())).length") === 2,
      "len=" + vmEval(c, "JSON.parse(localStorage.getItem(chatHistKey())).length"));
  vmEval(c, "delMsg(99);");
  t("F2 delMsg(99) 越界不删不改", vmEval(c, "JSON.parse(localStorage.getItem(chatHistKey())).length") === 2 &&
      vmEval(c, "JSON.parse(localStorage.getItem(chatHistKey())).map(function(m){return m.content;}).join(',')") === "甲,乙");
  t("F2 非法索引有可感知提示", vmEval(c, "window.__toastsF2.join('|')").indexOf("消息已变化") >= 0,
      vmEval(c, "window.__toastsF2.join('|')"));
  vmEval(c, "delMsg(0);");
  t("F2 合法删除行为不变", vmEval(c, "JSON.parse(localStorage.getItem(chatHistKey())).map(function(m){return m.content;}).join(',')") === "乙",
      vmEval(c, "localStorage.getItem(chatHistKey())"));

  /* ---------- 8. F4 下载失败时的 blob URL / <a> 泄漏 (2026-12 打磨) ----------
   * 现象: downloadTxt/downloadRaw 里 revoke+remove 的 setTimeout 排在 a.click() 之后,
   *       WebView 拦截下载使 click() 抛异常时清理永不执行, blob URL 与挂体 <a> 双泄漏。
   * 修后: click 抛错也必 revoke + 摘除临时节点。 */
  vmEval(c, `window.__revoked = []; window.__appended = []; window.__removed = [];
    URL = { createObjectURL: function(b){ return 'blob:fake-' + window.__revoked.length; },
            revokeObjectURL: function(u){ window.__revoked.push(u); } };
    var _mkEl = document.createElement.bind(document);
    document.createElement = function(tag){ var el = _mkEl(tag);
      if(tag === 'a'){ el.remove = function(){ window.__removed.push(el.href); };
        el.click = function(){ throw new Error('download blocked'); }; } return el; };
    var _app = document.body.appendChild.bind(document.body);
    document.body.appendChild = function(el){ if(el.tagName === undefined) window.__appended.push(el); return el; };
    window.__toastsF4 = []; rpToast = function(m){ window.__toastsF4.push(String(m)); };
    navigator.clipboard = { writeText: function(t){ window.__copiedF4 = t; return Promise.resolve(); } };
    downloadTxt('t.txt', 'hello'); downloadRaw('t.jsonl', 'x', 'application/jsonl');`);
  await new Promise(r=>setTimeout(r, 0)); /* 让清理排队的微任务/timer 落地 */
  t("F4 click 抛错仍 revoke blob URL", vmEval(c, "window.__revoked.length") >= 2,
      JSON.stringify(vmEval(c, "window.__revoked")));
  t("F4 click 抛错仍摘除临时 <a>", vmEval(c, "window.__removed.length") >= 2,
      JSON.stringify(vmEval(c, "window.__removed")));
  t("F4 click 抛错回落到复制+提示不静默", vmEval(c, "!!window.__copiedF4") === true &&
      vmEval(c, "window.__toastsF4.join('|')").indexOf("已复制") >= 0,
      vmEval(c, "window.__toastsF4.join('|')"));

  /* ---------- 9. F3 copyMsg 陈旧索引崩溃 (2026-12 打磨) ----------
   * 现象: 菜单渲染后历史变短(并发导入/80 条截断), copyMsg(idx) 对 h[idx]=undefined
   *       取 .content → 未捕获 TypeError, 剪贴板无内容也无任何反馈。
   * 修后: 越界中止+提示, 合法复制不变。 */
  vmEval(c, `localStorage.setItem(chatHistKey(), JSON.stringify([{role:'user',content:'甲'},{role:'assistant',content:'乙'}]));
    window.__copiedF3 = null;
    navigator.clipboard = { writeText: function(t){ window.__copiedF3 = t; return Promise.resolve(); } };
    window.__toastsF3 = []; rpToast = function(m){ window.__toastsF3.push(String(m)); };`);
  let f3Threw = "";
  try{ vmEval(c, "copyMsg(99);"); }catch(e){ f3Threw = String(e && e.message || e); }
  t("F3 copyMsg 越界不崩溃", f3Threw === "", f3Threw);
  t("F3 copyMsg 越界有可感知提示", vmEval(c, "window.__toastsF3.join('|')").indexOf("消息已变化") >= 0,
      vmEval(c, "window.__toastsF3.join('|')"));
  vmEval(c, "copyMsg(0);");
  await new Promise(r=>setTimeout(r, 0));
  t("F3 合法复制行为不变", vmEval(c, "window.__copiedF3") === "甲", String(vmEval(c, "window.__copiedF3")));

  /* ---------- 10. F5 导入落盘失败谎报成功 (2026-12 打磨) ----------
   * 现象: doStChatImport 不看 saveHist 落盘结果。配额满写入失败(ok=false)时仍 toast
   *       「已导入 N 条」并跳回聊天; 重启后导入内容消失(内存缓存与磁盘脱节),
   *       且 STCHAT_PENDING 被清无法重试。
   * 修后: ok=false 报失败不谎报、保留 pending 可重试; 成功路径不变。 */
  vmEval(c, `window.__origLS = localStorage;
    localStorage.setItem(chatHistKey(), JSON.stringify([{role:'user',content:'甲'},{role:'assistant',content:'乙'}]));
    STCHAT_PENDING = {parsed:{meta:{character_name:'林黛玉',user_name:'我'}}, entries:[
      {role:'user',content:'导入一',ts:1769500000000},
      {role:'assistant',content:'导入二',ts:1769500001000,speaker:'林黛玉'}], file:'x.jsonl'};
    window.__toastsF5 = []; rpToast = function(m){ window.__toastsF5.push(String(m)); };`);
  vmEval(c, `(function(){ var _ls = localStorage; localStorage = {
      getItem: function(k){ return _ls.getItem(k); },
      setItem: function(){ var e = new Error("quota"); e.code = 22; throw e; },
      removeItem: function(k){ try{ _ls.removeItem(k); }catch(_){} },
      key: function(i){ return _ls.key(i); } }; })();`);
  vmEval(c, "doStChatImport();");
  const f5Toasts = vmEval(c, "window.__toastsF5.join('|')");
  t("F5 落盘失败不谎报「已导入」", f5Toasts.indexOf("已导入") < 0, f5Toasts);
  t("F5 落盘失败有明确失败提示", f5Toasts.indexOf("导入未能保存") >= 0, f5Toasts);
  t("F5 失败后保留待导入数据可重试", vmEval(c, "!!STCHAT_PENDING") === true);
  vmEval(c, "localStorage = window.__origLS; window.__toastsF5 = [];");
  vmEval(c, "doStChatImport();");
  const f5Toasts2 = vmEval(c, "window.__toastsF5.join('|')");
  t("F5 恢复可写后重试成功(4 条入库+报数准确)",
      vmEval(c, "JSON.parse(localStorage.getItem(chatHistKey())).length") === 4 &&
      f5Toasts2.indexOf("已导入 2 条") >= 0 && vmEval(c, "!!STCHAT_PENDING") === false,
      f5Toasts2);

  /* ---------- 11. F6 文件读取失败静默吞掉 (2026-12 打磨) ----------
   * 现象: importStChat/importGouhua 的 FileReader 只挂 onload 不挂 onerror;
   *       文件被移走/权限问题时读失败无任何反馈, 按钮点了像失灵。
   * 修后: onerror 弹「文件读取失败」。 */
  vmEval(c, `window.__toastsF6 = []; rpToast = function(m){ window.__toastsF6.push(String(m)); };
    window.__FR = null;
    FileReader = function(){ this.readAsText = function(){ window.__FR = this; }; };
    window.__inpEl = null;
    var _ce2 = document.createElement.bind(document);
    document.createElement = function(tag){ var e = _ce2(tag);
      /* 沙箱修复: 真浏览器 inp.click() 选完文件会触发 onchange; mkEl.click 空转导致
       * onchange 从不执行, __FR 恒 null, F6 断言没红成而直接崩。这里让 click 同步投递 onchange。 */
      if(tag === 'input'){ e.files = [{ name: 't.jsonl' }];
        e.click = function(){ if(typeof e.onchange === 'function') e.onchange(); };
        window.__inpEl = e; } return e; };`);
  vmEval(c, "importStChat();");
  t("F6 ST 导入给 FileReader 挂了 onerror", vmEval(c, "typeof window.__FR.onerror") === "function");
  vmEval(c, "window.__FR.onerror && window.__FR.onerror();");
  t("F6 ST 导入读失败有反馈", vmEval(c, "window.__toastsF6.join('|')").indexOf("文件读取失败") >= 0,
      vmEval(c, "window.__toastsF6.join('|')"));
  vmEval(c, `RP_GOUHUA = { parsePortable: function(){ return { ok: true, pkg: { version: 1 } }; },
      summarize: function(){ return []; }, toLoreEntries: function(){ return []; }, toChatEntries: function(){ return []; } };
    window.__toastsF6 = [];`);
  vmEval(c, "importGouhua();");
  vmEval(c, "window.__FR.onerror && window.__FR.onerror();");
  t("F6 构画导入读失败有反馈", vmEval(c, "window.__toastsF6.join('|')").indexOf("文件读取失败") >= 0,
      vmEval(c, "window.__toastsF6.join('|')"));

  /* ---------- 12. F7 doGouhuaImport 不看 saveHist 落盘结果 (2026-12 打磨) ----------
   * 现象: 与 F5 同型——聊天写入失败(配额满)时仍 toast「已导入构画数据」并清
   *       GOUHUA_PENDING(断掉重试); 且旧代码先写世界书再写聊天, 失败重试会
   *       把世界书条目重复追加一遍。
   * 修后: 先写聊天, 失败即中止(报失败/保留 pending/世界书零写入), 成功后再写世界书。 */
  vmEval(c, `CHAT.mode='single'; CHAT.runId='honglou_full'; CHAT.name='林黛玉';
    localStorage.setItem(chatHistKey(), JSON.stringify([]));
    RP_GOUHUA = { parsePortable: function(){ return { ok: true, pkg: { version: 1 } }; },
      summarize: function(){ return []; },
      toLoreEntries: function(){ return [{keys:['构画线'],content:'线条目',enabled:true}]; },
      toChatEntries: function(){ return [{role:'user',content:'构画间话',ts:1769500000000}]; } };
    GOUHUA_PENDING = {pkg:{version:1}, file:'g.json'};
    window.__toastsF7 = []; rpToast = function(m){ window.__toastsF7.push(String(m)); };`);
  const loreKeysBefore = vmEval(c, "Object.keys(window.__store).filter(function(k){return k.indexOf('nd_lore_')===0;}).sort().join(',')");
  vmEval(c, `(function(){ var _ls = localStorage; localStorage = {
      getItem: function(k){ return _ls.getItem(k); },
      setItem: function(k, v){ if(k === chatHistKey()){ var e = new Error("quota"); e.code = 22; throw e; } _ls.setItem(k, v); },
      removeItem: function(k){ _ls.removeItem(k); },
      key: function(i){ return _ls.key(i); } }; })();`);
  vmEval(c, "doGouhuaImport();");
  const f7Toasts = vmEval(c, "window.__toastsF7.join('|')");
  t("F7 聊天落盘失败不谎报「已导入」", f7Toasts.indexOf("已导入") < 0, f7Toasts);
  t("F7 落盘失败有明确失败提示", f7Toasts.indexOf("导入未能保存") >= 0, f7Toasts);
  t("F7 失败后保留待导入数据可重试", vmEval(c, "!!GOUHUA_PENDING") === true);
  t("F7 落盘失败时世界书零写入(重试不双写)",
      vmEval(c, "Object.keys(window.__store).filter(function(k){return k.indexOf('nd_lore_')===0;}).sort().join(',')") === loreKeysBefore);
  vmEval(c, "localStorage = window.__origLS; window.__toastsF7 = [];");
  vmEval(c, "doGouhuaImport();");
  const f7Toasts2 = vmEval(c, "window.__toastsF7.join('|')");
  t("F7 恢复可写后重试成功(聊天1条+世界书1条不翻倍+报数)",
      vmEval(c, "JSON.parse(localStorage.getItem(chatHistKey())).length") === 1 &&
      vmEval(c, "!!GOUHUA_PENDING") === false &&
      f7Toasts2.indexOf("已导入构画数据：世界书 1 条，聊天 1 条") >= 0 &&
      vmEval(c, "(function(){ var n=0; Object.keys(window.__store).forEach(function(k){ if(k.indexOf('nd_lore_')===0){ try{ n += JSON.parse(window.__store[k]).length; }catch(e){} } }); return n; })()") === 1,
      f7Toasts2 + " | loreN=" + vmEval(c, "(function(){ var n=0; Object.keys(window.__store).forEach(function(k){ if(k.indexOf('nd_lore_')===0){ try{ n += JSON.parse(window.__store[k]).length; }catch(e){} } }); return n; })()"));

  /* ---------- 13. F8 importGouhua 的 onload 裸调 parsePortable 无 try/catch ----------
   * 现象: 构画解析函数抛错(或返回非对象)时是未捕获异常/静默死掉, 选完文件像没反应;
   *       同入口的 importStChat onload 有 try/catch, 构画没有。
   * 修后: 抛错/空返回都弹「解析失败」。 */
  vmEval(c, `window.__toastsF8 = []; rpToast = function(m){ window.__toastsF8.push(String(m)); };
    RP_GOUHUA = { parsePortable: function(){ throw new Error("boom"); },
      summarize: function(){ return []; }, toLoreEntries: function(){ return []; }, toChatEntries: function(){ return []; } };
    window.__FR = null; importGouhua();`);
  const f8err = vmEval(c, "(function(){ try{ window.__FR.onload(); return null; }catch(e){ return String(e && e.message); } })()");
  t("F8 parsePortable 抛错不再裸抛未捕获", f8err === null, f8err);
  t("F8 parsePortable 抛错有「解析失败」反馈",
      vmEval(c, "window.__toastsF8.join('|')").indexOf("解析失败") >= 0,
      vmEval(c, "window.__toastsF8.join('|')"));
  vmEval(c, `window.__toastsF8 = []; RP_GOUHUA.parsePortable = function(){ return null; }; window.__FR = null; importGouhua();`);
  const f8err2 = vmEval(c, "(function(){ try{ window.__FR.onload(); return null; }catch(e){ return String(e && e.message); } })()");
  t("F8 parsePortable 空返回不裸抛且有反馈", f8err2 === null &&
      vmEval(c, "window.__toastsF8.join('|')").indexOf("解析失败") >= 0,
      f8err2 + " | " + vmEval(c, "window.__toastsF8.join('|')"));

  /* ---------- 14. F9 delMsgAsk 陈旧索引静默返回且菜单不收 ----------
   * 现象: 菜单渲染后历史变短, 点删除 → h[idx] 空, 旧代码在 msgSheet(false) 前
   *       就 return——无提示且消息菜单挂着不关(与 F3 同型陈旧菜单)。 */
  vmEval(c, `localStorage.setItem(chatHistKey(), JSON.stringify([{role:'user',content:'甲'},{role:'assistant',content:'乙'}]));
    window.__toastsF9 = []; rpToast = function(m){ window.__toastsF9.push(String(m)); };
    window.__msCalls = []; var _ms9 = msgSheet; msgSheet = function(on){ window.__msCalls.push(on); try{ return _ms9(on); }catch(e){} };`);
  await vmEval(c, "delMsgAsk(99);");
  const f9Toasts = vmEval(c, "window.__toastsF9.join('|')");
  t("F9 越界索引有「消息已变化」提示", f9Toasts.indexOf("消息已变化") >= 0, f9Toasts);
  t("F9 越界索引时菜单被关闭", vmEval(c, "window.__msCalls.indexOf(false) >= 0") === true);
  t("F9 越界索引不动历史", vmEval(c, "JSON.parse(localStorage.getItem(chatHistKey())).length") === 2);
  vmEval(c, "msgSheet = _ms9;");

  console.log("B19: " + pass + " pass, " + fail + " fail");
  return fail === 0;
}
/* 完成哨兵: main 若因 await 悬挂没跑到底, 即使断言全绿也必须红 ——
 * 防的就是这次抓到的"进程空退 0、汇总行都没打"的假绿。 */
let __b19Finished = false;
main().then(ok=>{ __b19Finished = true; if(!ok) process.exit(1); });
process.on("exit", ()=>{
  if(!__b19Finished){ console.log("FAIL: B19 main() 未跑完(await 悬挂/断言空转), 结果不可信"); process.exitCode = 1; }
});