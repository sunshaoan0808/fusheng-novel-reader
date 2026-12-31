/* 书架模块打磨回归（polish/shelf 单）：app_shelf.js 真代码 vm 直测。
 * 做法同 test_shelf_rename.js：按标记切出源码段真跑，不复制实现。
 * 覆盖：
 *  A. tagline 坏档案（md 缺失/非字符串）不炸人物墙
 *  B. bookRenameReset 不吞 localStorage 写失败（失败必须报 ok:false）
 *  C. filterChars 迟到 debounce 回调：页面切走（#clist 消失）不炸、坏 name 不炸
 *  D. openChar 找不到人物（坏数据/迟到 onclick）回落人物页，不白屏
 *  E. 覆盖表被数组毒数据污染时改名不静默丢失
 *  F. loadWorldcard/loadEventCal/showStoryline 在途去重：同一 run 不重复插 script；
 *     失败后清在途标记，重试仍能重新拉；迟到回调不串页
 */
"use strict";
const fs = require("fs");
const path = require("path");
const vm = require("vm");
const WWW = fs.existsSync("assets/www") ? "assets/www" : "www";

let pass = 0, fail = 0;
/* t 同时收值与 thunk：thunk 抛异常按红计（旧代码真崩就是红证据） */
const t = (n, c) => {
  let v;
  try { v = typeof c === "function" ? c() : c; } catch (e) { v = false; console.log("  ↳ 抛异常: " + (e && e.message || e)); }
  v ? pass++ : (fail++, console.log("FAIL:", n));
};
const tNoThrow = (n, fn) => { try { fn(); pass++; } catch (e) { fail++; console.log("FAIL:", n, "→", e && e.message || e); } };

const SRC = fs.readFileSync(path.join(WWW, "js/app_shelf.js"), "utf8");
const nameStart = SRC.indexOf("/* ================= 书名显示名");
const openRunStart = SRC.indexOf("function openRun(runId){");
const tagStart = SRC.indexOf("function tagline(p){");
const dagStart = SRC.indexOf("/* 2026-10-07: 因果事件 DAG");
t("能定位改名段", nameStart >= 0 && openRunStart > nameStart);
t("能定位 tagline 段起点", tagStart > openRunStart);
t("能定位 DAG 段起点", dagStart > tagStart);
const nameSrc = SRC.slice(nameStart, openRunStart);
const charSrc = SRC.slice(tagStart, dagStart);
const dagSrc = SRC.slice(dagStart);

function mkLS(failAfter){
  const m = {};
  let writes = 0;
  return {
    getItem: k => (k in m ? m[k] : null),
    setItem: (k, v) => { writes++; if(failAfter != null && writes > failAfter) throw new Error("QuotaExceededError"); m[k] = String(v); },
    removeItem: k => { delete m[k]; },
    _dump: () => Object.assign({}, m),
    _allowWrites: () => { writes = 0; },
  };
}

/* ---------- 公共小夹具 ---------- */
const INDEX_DATA = [
  { run_id: "r1", novel: "红楼梦", characters: ["林黛玉", "贾宝玉"], has_plot: false, has_worldcard: true },
  { run_id: "r2", novel: "三国演义", characters: ["诸葛亮"], has_plot: true, has_worldcard: false },
];

function buildCharsEnv(extra){
  const ctx = { console, esc: s => String(s == null ? "" : s)
      .replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;").replace(/"/g,"&quot;").replace(/'/g,"&#39;"),
    jq: s => String(s == null ? "" : s).replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;").replace(/\\/g,"\\\\").replace(/'/g,"\\'").replace(/"/g,"&quot;"),
    titleEl: { textContent: "" }, subEl: { textContent: "" },
    view: { innerHTML: "" }, __backAction: null,
    RUN: { run_id: "r1", novel: "红楼梦", profiles: [] },
    md: s => String(s == null ? "" : s),
    icon: () => "", uiEmptyState: () => "<div class='empty'>空</div>",
    window: null, setTimeout: null, clearTimeout: null, scrollTo: () => {} };
  ctx.window = ctx; ctx.globalThis = ctx;
  vm.createContext(ctx);
  vm.runInContext(charSrc, ctx, { filename: "app_shelf.chars.js" });
  Object.assign(ctx, extra || {});
  return ctx;
}

(async () => {
  /* 安全网：若有 promise 永远不被 settle（旧代码在途重复调用无人回调），
   * 进程会静默 exit 0 —— 这里强制按红计。 */
  let finished = false;
  process.on("beforeExit", () => { if(!finished){ console.log("FAIL: 异步任务未 settle（悬挂）"); process.exitCode = 1; } });

  /* ================= A. tagline 坏档案 ================= */
  {
    const c = buildCharsEnv();
    t("tagline 正常抽取", () => vm.runInContext("tagline({md:'- core_identity: 军师'})", c) === "军师");
    tNoThrow("tagline 无 md 字段不抛", () => vm.runInContext("tagline({})", c));
    t("tagline 无 md 返回空串", () => vm.runInContext("tagline({})", c) === "");
    tNoThrow("tagline md 非字符串不抛", () => vm.runInContext("tagline({md:123})", c));
    tNoThrow("tagline null 档案不抛", () => vm.runInContext("tagline(null)", c));
    tNoThrow("charList 带坏档案整墙可渲染", () => vm.runInContext("charList([{name:'甲'},{name:'乙',md:'- core_identity: 乙'}])", c));
    t("charList 坏档案卡仍出名字", () => /甲/.test(vm.runInContext("charList([{name:'甲'},{name:'乙',md:'- core_identity: 乙'}])", c)));
  }

  /* ================= B. bookRenameReset 吞写失败 ================= */
  {
    const ls = mkLS(null);
    const env = { console, localStorage: ls, INDEX: JSON.parse(JSON.stringify(INDEX_DATA)), window: null };
    env.window = env; env.globalThis = env;
    vm.createContext(env);
    vm.runInContext(nameSrc, env, { filename: "shelf.names.js" });
    const R = code => vm.runInContext(code, env);
    t("前置：改名成功落盘", R("bookRenameApply('r1','石头记','红楼梦').ok") === true);
    ls._allowWrites(); // 让下一次 setItem 即失败
    ls.__x = 0;
    // 重新设 failAfter: 换掉 setItem
    const realSet = ls.setItem;
    ls.setItem = (k, v) => { throw new Error("QuotaExceededError"); };
    const rst = R("bookRenameReset('r1','红楼梦')");
    t("恢复遇存储写失败必须报 ok:false（不再谎报成功）", rst.ok === false);
    t("失败给可读提示", /失败|出错|存/.test(rst.msg || ""));
    t("失败后库中覆盖原样保留（不出现'显示恢复、重载回弹'）",
      JSON.parse(ls.getItem("nd_book_names_v1"))["run:r1"] && JSON.parse(ls.getItem("nd_book_names_v1"))["run:r1"].name === "石头记");
    ls.setItem = realSet;
    const rst2 = R("bookRenameReset('r1','红楼梦')");
    t("存储恢复后重试可成功", rst2.ok === true && rst2.name === "红楼梦");
  }

  /* ================= C. filterChars 迟到回调 ================= */
  {
    const state = { timerFn: null };
    const c = buildCharsEnv({
      setTimeout: fn => { state.timerFn = fn; return 1; },
      clearTimeout: () => {},
      $: sel => (sel === "#clist" ? (c.__clist || null) : sel === "#q" ? c.__q : null),
      RUN: { run_id: "r1", novel: "红楼梦",
        profiles: [{ name: "林黛玉", md: "- core_identity: 林姑嫂之亲" }, { name: "贾宝玉", md: "- core_identity: 通灵宝玉" }] },
    });
    c.__q = { value: "宝玉" };
    c.__clist = { innerHTML: "" };
    c.filterChars("宝玉");
    tNoThrow("页面切走(#clist 没了)后迟到回调不炸", () => { c.__clist = null; state.timerFn(); });
    c.__clist = { innerHTML: "" };
    c.filterChars("宝玉");
    state.timerFn();
    t("正常过滤仍生效", /贾宝玉/.test(c.__clist.innerHTML) && !/林黛玉/.test(c.__clist.innerHTML));
    c.RUN.profiles.push({ md: "- core_identity: 无名人" }); // 坏数据: 没有 name
    c.__q.value = "通灵";
    c.filterChars("通灵");
    tNoThrow("档案缺 name 不炸过滤", () => state.timerFn());
    tNoThrow("RUN 未就绪时迟到回调不炸", () => { c.RUN = null; state.timerFn(); c.RUN = { run_id: "r1", novel: "x", profiles: [] }; });
  }

  /* ================= D. openChar 找不到人 ================= */
  {
    const c = buildCharsEnv({
      RUN: { run_id: "r1", novel: "红楼梦", profiles: [{ name: "林黛玉", md: "- core_identity: 姑嫂" }] },
      setTab: tab => { c.__tabbed = tab; },
      rpToast: () => {},
    });
    c.openChar("林黛玉");
    t("正常进人物页", c.titleEl.textContent === "林黛玉");
    tNoThrow("查无此人不再白屏炸掉", () => c.openChar("早已不存在的人"));
    t("查无此人回落人物列表", c.__tabbed === "chars");
    t("查无此人不覆盖顶栏", c.titleEl.textContent === "林黛玉");
    tNoThrow("RUN 缺 profiles 时不炸", () => { c.RUN = {}; c.openChar("甲"); c.RUN = { run_id: "r1", novel: "红楼梦", profiles: [] }; });
  }

  /* ================= E. 覆盖表毒数据(数组) ================= */
  {
    const ls = mkLS(null);
    ls.setItem("nd_book_names_v1", "[1,2]"); // 毒数据：数组也是 typeof object
    const env = { console, localStorage: ls, INDEX: JSON.parse(JSON.stringify(INDEX_DATA)), window: null };
    env.window = env; env.globalThis = env;
    vm.createContext(env);
    vm.runInContext(nameSrc, env, { filename: "shelf.names.poison.js" });
    const R = code => vm.runInContext(code, env);
    t("毒数组下改名报成功", () => R("bookRenameApply('r1','新名','红楼梦')").ok === true);
    const saved = JSON.parse(ls.getItem("nd_book_names_v1"));
    t("毒数组污染被自愈为对象", saved && !Array.isArray(saved) && saved["run:r1"] && saved["run:r1"].name === "新名");
    const env2 = { console, localStorage: ls, INDEX: JSON.parse(JSON.stringify(INDEX_DATA)), window: null };
    env2.window = env2; vm.createContext(env2);
    vm.runInContext(nameSrc, env2, { filename: "shelf.names.poison.reload.js" });
    t("重载后新名仍在（不静默丢）", vm.runInContext("bookDisplayName('r1','红楼梦')", env2) === "新名");
  }

  /* ================= F. 懒加载在途去重 ================= */
  {
    const scripts = [];
    const ctx = {
      console, esc: s => String(s == null ? "" : s), jq: s => String(s == null ? "" : s),
      window: null, document: {
        createElement: () => ({ tagName: "SCRIPT", src: "", onload: null, onerror: null }),
        head: { appendChild: s => { scripts.push(s); if (/event_calendar_/.test(s.src) && ctx.__calAuto !== false) { ctx["__EVENTCAL_" + s.src.replace(/.*event_calendar_/, "").replace(/\.js$/, "")] = { days: [] }; s.onload && s.onload(); } } },
        querySelector: () => null,
      },
      view: { innerHTML: "", firstElementChild: null, querySelector: () => null, insertAdjacentHTML: () => {} },
      TAB: "storyline", RUN: { run_id: "rX", novel: "红楼" },
      skeletonHTML: () => "<skel>", scrollTo: () => {},
      Promise, encodeURIComponent,
    };
    ctx.window = ctx; ctx.globalThis = ctx;
    vm.createContext(ctx);
    vm.runInContext(dagSrc, ctx, { filename: "app_shelf.dag.js" });
    const R = code => vm.runInContext(code, ctx);

    // F1: loadWorldcard 并发两次 → 只插一条 script
    const p1 = R("loadWorldcard('r1')");
    const p2 = R("loadWorldcard('r1')");
    const wcScripts = scripts.filter(s => /worldcard_r1\.js/.test(s.src));
    t("worldcard 在途去重：两次调用只插一条 script", wcScripts.length === 1);
    ctx["__WORLDCARD_r1"] = { world: "ok" };
    wcScripts.forEach(s => s.onload && s.onload());
    const [a, b] = await Promise.all([p1, p2]);
    t("去重后两个调用都拿到同一份数据", a === b && a && a.world === "ok");
    R("loadWorldcard('r1')");
    t("已缓存后不再插 script", scripts.filter(s => /worldcard_r1\.js/.test(s.src)).length === 1);

    // F2: worldcard 失败后清在途标记，重试能重新拉
    const q1 = R("loadWorldcard('r2')");
    const wc2 = scripts.filter(s => /worldcard_r2\.js/.test(s.src));
    t("失败重试前置：r2 一条 script", wc2.length === 1);
    R("loadWorldcard('r2')"); // 在途重复调用不再插
    t("r2 在途期间不重复插", scripts.filter(s => /worldcard_r2\.js/.test(s.src)).length === 1);
    wc2.forEach(s => s.onerror && s.onerror());
    await q1;
    R("loadWorldcard('r2')");
    t("失败后在途标记已清：重试重新插 script", scripts.filter(s => /worldcard_r2\.js/.test(s.src)).length === 2);

    // F3: loadEventCal 同口径
    ctx.__calAuto = false;
    const e1 = R("loadEventCal('r9')");
    R("loadEventCal('r9')");
    t("eventCal 在途去重", scripts.filter(s => /event_calendar_r9\.js/.test(s.src)).length === 1);
    const eScript = scripts.filter(s => /event_calendar_r9\.js/.test(s.src))[0];
    ctx["__EVENTCAL_r9"] = { months: 12 };
    eScript.onload();
    t("eventCal 在途调用拿到数据", (await e1) === ctx["__EVENTCAL_r9"]);
    R("loadEventCal('r9')");
    t("eventCal 缓存后不再插 script", scripts.filter(s => /event_calendar_r9\.js/.test(s.src)).length === 1);

    // F4: showStoryline 并发去重 + 失败清标记
    R("showStoryline()");
    const d1 = scripts.filter(s => /event_dag_rX\.js/.test(s.src)).length;
    R("showStoryline()");
    const d2 = scripts.filter(s => /event_dag_rX\.js/.test(s.src)).length;
    t("storyline 在途去重", d1 === 1 && d2 === 1);
    const dScript = scripts.filter(s => /event_dag_rX\.js/.test(s.src));
    dScript.forEach(s => s.onerror && s.onerror());
    t("storyline 失败给可重试文案", /加载失败/.test(ctx.view.innerHTML));
    R("showStoryline()");
    t("失败后重试可重新插 script", scripts.filter(s => /event_dag_rX\.js/.test(s.src)).length === 2);
    const dScript2 = scripts.filter(s => /event_dag_rX\.js/.test(s.src))[1];
    ctx["__DAG_rX"] = { nodes: [{ id: "e1", text: "金陵旧事", kind: "turning_point", chunk_id: "ch001-1" }], edges: [], main_paths: [{ node_ids: ["e1"], length: 1, chunks: ["ch001"] }] };
    dScript2.onload();
    t("重试成功后渲染出内容", /金陵旧事/.test(ctx.view.innerHTML) && /转折点/.test(ctx.view.innerHTML));
    // 在途时后到者也要在数据到手后渲染（不卡骨架屏）
    R("TAB='storyline'; view.innerHTML=''; showStoryline(); showStoryline();");
    const dScript3 = scripts.filter(s => /event_dag_rX\.js/.test(s.src)).slice(-1)[0];
    t("已缓存后不再重复拉", dScript3 === scripts.filter(s => /event_dag_rX\.js/.test(s.src))[1]);
    ctx["__DAG_rX"] = { nodes: [], edges: [], main_paths: [] };
    R("delete window.__DAG_rX");
    R("delete _dagCache['rX']"); /* 连数据缓存一起清，模拟真正无缓存冷路径 */
    R("showStoryline(); showStoryline();");
    const newDags = scripts.filter(s => /event_dag_rX\.js/.test(s.src));
    t("无缓存并发两次仍只补一条", newDags.length === 3);
    ctx.view.innerHTML = "";
    newDags[2].onload();
    t("并发第二次的回调也要完成渲染", /暂无剧情线数据/.test(ctx.view.innerHTML));
  }

  console.log(`shelf: ${pass} pass, ${fail} fail`);
  finished = true;
  process.exit(fail ? 1 : 0);
})().catch(e => { console.log("FAIL: 异常 " + (e && e.stack || e)); process.exit(1); });
