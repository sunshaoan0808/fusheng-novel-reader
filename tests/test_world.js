/* 世界模块打磨回归（polish/world-qwen）：真问题先红后绿。
 * 组号对应报告：A 存储写失败吞掉假报 / B 坏日记条目崩 / C 坏剧情存档崩首页 /
 * D 独立加载环境裸用 esc 崩 / E 世界卡加载失败后永不重试。
 * 纯静态/桩 DOM：不联网，不碰真实存储。 */
const fs = require("fs"), vm = require("vm"), path = require("path");
const WWW = fs.existsSync("assets/www") ? "assets/www" : "www";
let pass = 0, fail = 0;
const t = (n, c) => { c ? pass++ : (fail++, console.log("FAIL:", n)); };
const read = f => fs.readFileSync(path.join(WWW, f), "utf8");

const ESC = s => String(s == null ? "" : s)
  .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
  .replace(/"/g, "&quot;").replace(/'/g, "&#39;");

function mkStore(init, throwOn){
  const m = Object.assign({}, init || {});
  return {
    getItem: k => (k in m ? m[k] : null),
    setItem: (k, v) => { if(throwOn && throwOn(k, v)) throw new Error("QuotaExceeded"); m[k] = String(v); },
    removeItem: k => { delete m[k]; },
    key: i => Object.keys(m)[i] || null,
    get length(){ return Object.keys(m).length; },
    _raw: m
  };
}
function mkClassList(){
  let set = [];
  return {
    add(c){ if(set.indexOf(c) < 0) set.push(c); },
    remove(c){ set = set.filter(x => x !== c); },
    contains(c){ return set.indexOf(c) >= 0; },
    toggle(c, v){ if(v === undefined) v = !this.contains(c); v ? this.add(c) : this.remove(c); return v; }
  };
}
function mkEl(){
  return { innerHTML: "", textContent: "", value: "", style: {}, dataset: {}, classList: mkClassList(),
    appendChild(){}, remove(){}, addEventListener(){}, setAttribute(){}, querySelector(){ return null; },
    querySelectorAll(){ return []; }, getAttribute(){ return null; } };
}

const INDEX = [{ run_id: "b1", novel: "书一", characters: ["甲", "乙"], has_plot: true, has_worldcard: true }];

function loadCtx(o){
  o = o || {};
  const store = o.store || mkStore({ nd_onboarded: "1" });
  const els = {};
  const quiet = { log(){}, warn(){}, error(){} };
  const document = {
    body: mkEl(), head: mkEl(),
    getElementById: id => (id in els ? els[id] : (els[id] = null)),
    createElement: () => mkEl(),
    querySelectorAll: () => [], addEventListener(){}
  };
  const ctx = {
    console: quiet, JSON, Math, Date, Promise, parseInt, parseFloat, String, Object, Array, RegExp, Number, Boolean,
    localStorage: store, document,
    INDEX: o.INDEX || JSON.parse(JSON.stringify(INDEX)),
    NAV: "product", RUN: null, TAB: "chars", __backAction: null,
    view: mkEl(), titleEl: mkEl(), subEl: mkEl(), tabs: mkEl(),
    mainnav: { querySelectorAll: () => [] },
    // 注意：故意不注入 esc —— 模块自身承诺 __worldEsc 兜底可独立加载
    rpToast: m => { ctx.__toasts.push(String(m)); },
    setNav: n => { ctx.NAV = n; },
    chatWith: (r, n) => { ctx.__chat = r + "|" + n; },
    chatAvatarHTML: (r, n) => `<span class="mav">${ESC(n)}</span>`,
    galleryData: o.diary ? () => ({ diary: o.diary }) : undefined,
    getWorldcard: () => null,
    loadWorldcard: o.loadWorldcard,
    RP_PLOTRUN: o.plotrun, ND_STUDY: o.study, ND_CLASSICS: undefined,
    __toasts: []
  };
  ctx.window = ctx; ctx.globalThis = ctx;
  vm.createContext(ctx);
  for(const f of ["rp/escutil.js", "js/app_world.js"])
    vm.runInContext(read(f), ctx, { filename: f });
  ctx.store = store; ctx.els = els;
  ctx.eval = code => vm.runInContext(code, ctx);
  return ctx;
}

/* ---------- A. 世界记录写失败：不许吞掉后假报“已立好” ---------- */
{
  // nd_world_v1 的 setItem 抛配额错
  const c = loadCtx({ store: mkStore({ nd_onboarded: "1" }, k => k === "nd_world_v1") });
  c.eval("__worldOb={step:3,bookId:'b1',charName:'',worldName:'我的园子'}; worldObFinish()");
  const toasts = c.__toasts.join(" | ");
  t("A1 写失败时不再假报「已经立好」", toasts.indexOf("已经立好") < 0);
  t("A2 写失败要给可见告警", /未能保存|保存失败|不会被记住/.test(toasts));
  t("A3 写失败不阻断流程（首页照常落地）", c.view.innerHTML.indexOf("wh-seg") >= 0);

  // 正向对照：写成功时旧报喜 toast 不变
  const c2 = loadCtx();
  c2.eval("__worldOb={step:3,bookId:'b1',charName:'',worldName:'我的园子'}; worldObFinish()");
  t("A4 写成功仍报「已经立好」（口径不变）", c2.__toasts.join("|").indexOf("已经立好") >= 0);
  t("A5 写成功记录落盘", (() => {
    try{ return JSON.parse(c2.store.getItem("nd_world_v1")).name === "我的园子"; }catch(e){ return false; }
  })());
}

/* ---------- B. 日记坏条目（null/非对象）不崩日记页 ---------- */
{
  const c = loadCtx({ store: mkStore({ nd_onboarded_v2: "skip",
    rp_wire_diary_v1: JSON.stringify({ entries: [null, { title: "正常篇", body: "正文", category: "study" }, "字符串条目"] }) }) });
  let ok = true;
  try{ c.eval("showWorldDiary()"); }catch(e){ ok = false; }
  t("B1 日记含 null 条目不崩", ok);
  t("B2 正常条目仍渲染", ok && c.view.innerHTML.indexOf("正常篇") >= 0);
  t("B3 坏条目不计数（共 1 篇）", ok && c.view.innerHTML.indexOf("共 1 篇") >= 0);

  const c2 = loadCtx({ diary: [null, { title: "G篇", body: "gb" }] });
  let ok2 = true;
  try{ c2.eval("showWorldDiary()"); }catch(e){ ok2 = false; }
  t("B4 gallery 路径含 null 也不崩", ok2 && c2.view.innerHTML.indexOf("G篇") >= 0);
}

/* ---------- C. 剧情存档坏数据不崩「现在」/首页 ---------- */
{
  const c = loadCtx({ plotrun: { allStates: () => ({}) } }); // 非数组
  let ok1 = true;
  try{ c.eval("worldNowData()"); }catch(e){ ok1 = false; }
  t("C1 allStates 返回非数组不崩", ok1);

  const c2 = loadCtx({ plotrun: { allStates: () => [null, { runId: "b1" }] } }); // 含 null
  let ok2 = true, d = null;
  try{ d = c2.eval("worldNowData()"); }catch(e){ ok2 = false; }
  t("C2 allStates 含 null 条目不崩", ok2);
  t("C3 null 条目被跳过、有效条目照常出待办", ok2 && !!d.plot && d.plot.runId === "b1");

  const c3 = loadCtx({ plotrun: { allStates: () => [null] } });
  let ok3 = true;
  try{ c3.eval("worldNowHTML()"); }catch(e){ ok3 = false; }
  t("C4 首页渲染不被坏存档拖崩", ok3);
}

/* ---------- D. 立世界页不得裸用 esc（模块承诺独立加载兜底） ---------- */
{
  const c = loadCtx(); // ctx 无 esc；jq 来自 escutil
  let ok = true, html = "";
  try{ html = c.eval("__worldOb={step:3,bookId:'b1',charName:'<b>尖</b>',worldName:'n'}; worldObWorldHTML()"); }
  catch(e){ ok = false; }
  t("D1 缺全局 esc 时立世界页不崩", ok);
  t("D2 角色名在起点行转义", ok && html.indexOf("&lt;b&gt;尖&lt;/b&gt;") >= 0 && html.indexOf("<b>尖</b>") < 0);
  t("D3 角色名在按钮文案转义", ok && (html.match(/&lt;b&gt;尖&lt;\/b&gt;/g) || []).length >= 2);
}

/* ---------- E. 世界卡加载失败后允许下次再试（成功仍只加载一次） ---------- */
{
  let calls = 0;
  const c = loadCtx({ loadWorldcard: () => { calls++; throw new Error("net"); } });
  c.eval("worldWarmWorld('b1')");
  c.eval("worldWarmWorld('b1')");
  t("E1 同步抛错后再次进入会重试加载", calls >= 2);

  calls = 0;
  const c2 = loadCtx({ loadWorldcard: () => {
    calls++;
    return { then: () => ({ catch: f => { if(f) f(new Error("net")); return this; } }) };
  } });
  c2.eval("worldWarmWorld('b1')");
  c2.eval("worldWarmWorld('b1')");
  t("E2 promise 拒绝后再次进入会重试加载", calls >= 2);

  calls = 0;
  const c3 = loadCtx({ loadWorldcard: () => {
    calls++;
    return { then: res => { if(res) res(); return { catch: () => {} }; } };
  } });
  c3.eval("worldWarmWorld('b1')");
  c3.eval("worldWarmWorld('b1')");
  t("E3 加载成功仍只拉一次（不重复取卡）", calls === 1);
}

console.log(`world_polish: ${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
