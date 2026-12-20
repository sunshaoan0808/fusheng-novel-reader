/* 同修 v11 回归（2026-12-11）：世界层首页三分区 + 首启仪式 + 老用户零打扰 + 空状态有路。
 * 纯静态/桩 DOM：不联网，不碰真实存储。 */
const fs = require("fs"), vm = require("vm"), path = require("path");
const WWW = fs.existsSync("assets/www") ? "assets/www" : "www";
let pass = 0, fail = 0;
const t = (n, c) => { c ? pass++ : (fail++, console.log("FAIL:", n)); };
const read = f => fs.readFileSync(path.join(WWW, f), "utf8");

function mkStore(init){
  const m = Object.assign({}, init || {});
  return {
    getItem: k => (k in m ? m[k] : null),
    setItem: (k, v) => { m[k] = String(v); },
    removeItem: k => { delete m[k]; },
    clear: () => { for(const k in m) delete m[k]; },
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
    toggle(c, v){ if(v === undefined) v = !this.contains(c); v ? this.add(c) : this.remove(c); return v; },
    _set: () => set.slice()
  };
}
function mkEl(){
  return { innerHTML: "", textContent: "", value: "", style: {}, dataset: {}, classList: mkClassList(),
    appendChild(){}, remove(){}, addEventListener(){}, setAttribute(){}, getAttribute(){ return null; },
    querySelector(){ return null; }, querySelectorAll(){ return []; }, scrollTo(){}, focus(){},
    insertAdjacentHTML(){} };
}

const INDEX = [
  { run_id: "honglou_full", novel: "红楼梦", characters: ["刘姥姥", "晴雯", "林黛玉", "贾宝玉"], has_plot: true, has_worldcard: true },
  { run_id: "shuihu_full", novel: "水浒传", characters: ["林冲", "武松"], has_plot: true, has_worldcard: true }
];
const ESC = s => String(s == null ? "" : s)
  .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
  .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
const JQ = s => String(s == null ? "" : s)
  .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
  .replace(/\\/g, "\\\\").replace(/'/g, "\\'").replace(/"/g, "&quot;");

function loadCtx(o){
  o = o || {};
  const store = o.store || mkStore();
  const els = {};
  const document = {
    body: mkEl(), head: mkEl(),
    getElementById: id => els[id] || (els[id] = mkEl()),
    createElement: () => mkEl(),
    querySelectorAll: () => [],
    addEventListener(){}
  };
  const ctx = {
    console, JSON, Math, Date, Promise, parseInt, parseFloat, String, Object, Array,
    localStorage: store, document,
    INDEX: o.INDEX || JSON.parse(JSON.stringify(INDEX)),
    BOOKCOVER: {}, NAV: "product", RUN: null, TAB: "chars", __backAction: null,
    view: mkEl(), titleEl: mkEl(), subEl: mkEl(), tabs: mkEl(),
    mainnav: { querySelectorAll: () => [] },
    esc: ESC, jq: JQ, icon: () => "<i></i>",
    rpToast: () => {},
    setNav: n => { ctx.NAV = n; },
    showRuns: () => { ctx.__showRuns = (ctx.__showRuns || 0) + 1; ctx.view.innerHTML = "OLD_SHELF"; },
    showStudy: () => { ctx.__study = (ctx.__study || 0) + 1; },
    studyGoalStart: () => { ctx.__goal = 1; },
    showStudyReview: () => { ctx.__review = 1; },
    studyOpenLesson: id => { ctx.__lesson = id; },
    showStudyCoRead: (b, tt) => { ctx.__coread = b; },
    plotlinePickStage: id => { ctx.__plot = id; },
    plotlinePickBook: () => { ctx.__plotbook = 1; },
    plotlinePickStageCalled: 0,
    charDetail: (r, n) => { ctx.__detail = r + "|" + n; },
    chatWith: (r, n) => { ctx.__chat = r + "|" + n; ctx.NAV = "chat"; ctx.view.innerHTML = "CHAT_PAGE"; },
    groupPicker: () => { ctx.__group = 1; },
    galleryData: () => ({ diary: o.diary || [] }),
    chatAvatarHTML: (r, n) => `<span class="mav">${ESC(n)}</span>`,
    getWorldcard: () => o.worldcard || null,
    loadWorldcard: o.loadWorldcard,
    ND_CLASSICS: o.classics === false ? undefined : { list: () => o.classics || [] },
    ND_STUDY: o.study,
    RP_PLOTRUN: o.plotrun,
    RP_ORIG: o.orig,
    shelfBodyHTML: o.shelf
  };
  ctx.window = ctx; ctx.globalThis = ctx;
  vm.createContext(ctx);
  for(const f of ["rp/escutil.js", "js/app_world.js"])
    vm.runInContext(read(f), ctx, { filename: f });
  ctx.store = store;
  ctx.els = els;
  ctx.eval = code => vm.runInContext(code, ctx);
  return ctx;
}
function closeOb(c){ return c.els.worldob ? !c.els.worldob.classList.contains("on") : true; }

/* ---------- 1. 是否该弹：新用户弹，老用户/已有数据不弹 ---------- */
{
  let c = loadCtx();
  t("全新用户需要仪式", c.eval("worldOnboardNeeded()") === true);

  c = loadCtx({ store: mkStore({ nd_onboarded: "1" }) });
  t("老 nd_onboarded 用户视为已完成", c.eval("worldOnboardNeeded()") === false);

  c = loadCtx({ store: mkStore({ nd_onboarded_v2: "skip" }) });
  t("已记录 v2 跳过的不再弹", c.eval("worldOnboardNeeded()") === false);

  c = loadCtx({ store: mkStore({ nd_chat_last: "honglou_full|林黛玉" }) });
  t("已有对话数据的用户不弹", c.eval("worldMaybeOnboard()") === false);
  t("已有数据用户也会补写老键，压住旧三步引导", c.store.getItem("nd_onboarded") === "1");
  t("已有数据用户不写 v2 结果", c.store.getItem("nd_onboarded_v2") == null);

  c = loadCtx({ store: mkStore({ "nd_study_mode": "1" }) });
  t("已有同修存量的用户不弹", c.eval("worldOnboardNeeded()") === false);
}

/* ---------- 2. 仪式四步：理念（三线一核五卡）→ 选书 → 选角 → 立世界 ---------- */
{
  const c = loadCtx({ classics: [{ pkgId: "honglou_full", name: "贾宝玉", novel: "红楼梦" }] });
  t("仪式被拉起", c.eval("worldMaybeOnboard()") === true);
  const ob = c.els.worldob;
  t("遮罩已显示", !!ob && ob.classList.contains("on"));
  t("理念页一核", ob.innerHTML.indexOf("和书中人一起") >= 0 && ob.innerHTML.indexOf("把真事做成") >= 0);
  t("理念页三线", ["原著共读", "同修目标", "单聊/群聊/剧情"].every(s => ob.innerHTML.indexOf(s) >= 0));
  t("理念页五卡可展开", (ob.innerHTML.match(/<details class="wob-cardx"/g) || []).length === 5);
  t("理念页差异明说（本地/端点/PDF）", ["数据只存本机", "OpenAI 兼容端点", "PDF 暂不支持"].every(s => ob.innerHTML.indexOf(s) >= 0));
  t("每一步都能跳过", ob.innerHTML.indexOf("worldOnboardSkip()") >= 0);
  t("开始即写老键，避免旧三步叠加", c.store.getItem("nd_onboarded") === "1");

  c.eval("worldObStep(1)");
  t("选书步列出书包与角色数", ob.innerHTML.indexOf("红楼梦") >= 0 && ob.innerHTML.indexOf("4 位角色") >= 0);
  c.eval("worldObPickBook('honglou_full')");
  t("选书后到选角步", c.eval("__worldOb.step") === 2);
  t("列出该书角色", ["贾宝玉", "林黛玉", "刘姥姥"].every(s => ob.innerHTML.indexOf(s) >= 0));
  t("经典收录有标记", ob.innerHTML.indexOf("经典收录") >= 0);

  c.eval("worldObPickChar('林黛玉')");
  t("选角后到立世界确认", c.eval("__worldOb.step") === 3);
  t("世界名默认书名世界且可改", /id="wob_wname"[^>]*value="红楼梦世界"/.test(ob.innerHTML));
  t("确认页带书/邻居/起点", ["红楼梦", "林黛玉", "说第一句话"].every(s => ob.innerHTML.indexOf(s) >= 0));

  c.eval("worldObSetName('大观园');worldObFinish()");
  const rec = JSON.parse(c.store.getItem("nd_world_v1"));
  t("完成写入世界记录", rec.runId === "honglou_full" && rec.name === "大观园" && rec.char === "林黛玉");
  t("完成记 nd_onboarded_v2=1", c.store.getItem("nd_onboarded_v2") === "1");
  t("完成后关闭遮罩", closeOb(c));
  t("完成后直接进入所选角色的对话", c.__chat === "honglou_full|林黛玉" && c.view.innerHTML === "CHAT_PAGE");
  t("完成后不落世界导航页", c.view.innerHTML.indexOf("当前世界") < 0);
  c.NAV = "product";
  c.eval("__worldTab='world';view.innerHTML=worldHomeHTML()");
  t("世界卡带角色头像组", c.view.innerHTML.indexOf("林黛玉") >= 0 && c.view.innerHTML.indexOf("chatWith(") >= 0);
  t("世界卡四个房间", ["剧情", "同修", "群聊", "日记"].every(s => c.view.innerHTML.indexOf(s) >= 0));
  t("再进首页不再弹", c.eval("worldMaybeOnboard()") === false);
}

/* ---------- 3. 跳过：记 skip、落首页、之后不重弹 ---------- */
{
  const c = loadCtx();
  c.eval("worldMaybeOnboard()");
  c.eval("worldObPickBook('shuihu_full');worldOnboardSkip()");
  t("跳过记 nd_onboarded_v2=skip", c.store.getItem("nd_onboarded_v2") === "skip");
  t("跳过关闭遮罩", closeOb(c));
  t("跳过落新首页（现在段）", c.view.innerHTML.indexOf("wh-seg") >= 0 && c.eval("__worldTab") === "now");
  t("跳过不写世界记录", c.store.getItem("nd_world_v1") == null);
  t("跳过后再进不弹", c.eval("worldMaybeOnboard()") === false);
}

/* ---------- 4. 三分区渲染与真实数据来源 ---------- */
{
  const study = {
    todayStudy: () => ({ due: 2, unfinished: { id: "u1", title: "未完课", done: 1, total: 4 },
      habit: { id: "h1", title: "晨读", streak: 3 }, courses: 2 }),
    lessons: () => []
  };
  const plotrun = {
    allStates: () => [{ runId: "honglou_full", stageId: "s1", completedNodeIds: ["n1"], currentNodeId: "n2", updatedAt: 9 }],
    isFinished: () => false,
    progress: () => ({ done: 1, total: 4 }),
    stageOf: () => ({ title: "第一幕 进府" }),
    allStages: () => []
  };
  const store = mkStore({ nd_onboarded_v2: "skip", nd_world_v1: JSON.stringify({ runId: "honglou_full", name: "大观园", char: "林黛玉" }) });
  const c = loadCtx({ store, study, plotrun, shelf: () => `<div class="bookwall">REAL_SHELF</div>` });

  c.eval("worldHomeTab('now')");
  const now = c.view.innerHTML;
  t("现在 = 三分区之一", now.indexOf("现在") >= 0);
  t("到期复习取 todayStudy().due", now.indexOf("到期复习 2 张") >= 0 && now.indexOf("openStudy('review')") >= 0);
  t("未完课取 todayStudy().unfinished", now.indexOf("未完课") >= 0 && now.indexOf("第 1/4 步") >= 0 && now.indexOf("studyOpenLesson") >= 0);
  t("剧情下一幕取 plotrun 存档", now.indexOf("继续剧情") >= 0 && now.indexOf("第一幕 进府") >= 0 && now.indexOf("plotlinePickStage('honglou_full')") >= 0);
  t("习惯打卡取 todayStudy().habit", now.indexOf("晨读") >= 0 && now.indexOf("连续 3 天") >= 0);

  c.eval("worldHomeTab('world')");
  const world = c.view.innerHTML;
  t("世界卡用记录名", world.indexOf("大观园") >= 0);
  t("世界卡列角色（记录角色在前）", world.indexOf("林黛玉") >= 0 && world.indexOf("贾宝玉") >= 0);
  t("角色头像直达聊天", world.indexOf("chatWith('honglou_full','林黛玉')") >= 0 && world.indexOf("charDetail('honglou_full','林黛玉')") < 0);
  t("房间入口复用现有路径", ["worldRoomGo('honglou_full',0)", "worldRoomGo('honglou_full',1)", "worldRoomGo('honglou_full',2)", "worldRoomGo('honglou_full',3)"].every(s => world.indexOf(s) >= 0));
  t("房间分发到旧路径", ["worldOpenPlot()", "openStudy(\"today\")", "worldOpenGroup(runId)", "showWorldDiary()"].every(s => c.eval("worldRoomGo.toString()").indexOf(s) >= 0));

  c.eval("worldHomeTab('shelf')");
  t("书架段直接复用 shelfBodyHTML", c.view.innerHTML.indexOf("REAL_SHELF") >= 0);
}

/* ---------- 5. 空状态有路 ---------- */
{
  const c = loadCtx({ INDEX: [] });
  const now = c.eval("worldNowHTML()");
  t("现在无待办不空转", now.indexOf("手头没有未完的事") >= 0);
  t("现在空态三条路", ["开新课", "共读", "去剧情"].every(s => now.indexOf(s) >= 0));

  const shelf = c.eval("worldShelfHTML()");
  t("空书架给宽卡主入口", shelf.indexOf("书架还空着") >= 0);
  t("空书架导入并排", shelf.indexOf("导入作品（.txt）") >= 0 && shelf.indexOf("wh_up_file") >= 0);
  t("空书架另有写卡/开课路", shelf.indexOf("写一张角色卡") >= 0 && shelf.indexOf("开一门课") >= 0);

  const world = c.eval("worldWorldHTML()");
  t("无书包时世界段给路", world.indexOf("还没有书包") >= 0);
  t("无角色时给写卡/导入路", world.indexOf("这个书包还没有角色") >= 0 && world.indexOf("导入作品") >= 0);

  const c2 = loadCtx({ INDEX: [] });
  c2.eval("worldMaybeOnboard();worldObStep(1)");
  t("仪式选书空态给导入/写卡", c2.els.worldob.innerHTML.indexOf("书架上还没有书") >= 0 && c2.els.worldob.innerHTML.indexOf("去写卡") >= 0);
}

/* ---------- 6. 唯一首页：旧配置不能复活旧首页 ---------- */
{
  for(const oldValue of [null, "0", "1"]){
    const c = loadCtx();
    if(oldValue !== null) c.store.setItem("nd_home_v11", oldValue);
    c.eval("showHomeRoute()");
    t("首页始终落点三分区（旧值 " + oldValue + "）", c.view.innerHTML.indexOf("wh-seg") >= 0);
    t("不走旧书架（旧值 " + oldValue + "）", !c.__showRuns);
    t("不写入旧首页配置（旧值 " + oldValue + "）", c.store.getItem("nd_home_v11") === oldValue);
    c.eval("RUN='honglou_full';showHomeRoute()");
    t("已选书返回仍是唯一首页（旧值 " + oldValue + "）", c.view.innerHTML.indexOf("wh-seg") >= 0 && !c.__showRuns);
    t("开关及导出均已删除（旧值 " + oldValue + "）", c.eval("typeof worldToggleHome === 'undefined' && typeof worldHomeSwitchHTML === 'undefined' && typeof worldHomeEnabled === 'undefined'"));
  }
}

/* ---------- 7. XSS：世界名/书名/角色名/日记正文照旧转义 ---------- */
{
  const store = mkStore({ nd_onboarded_v2: "skip",
    nd_world_v1: JSON.stringify({ runId: "evil", name: "<img src=x onerror=alert(1)>", char: "<b>坏</b>" }) });
  const c = loadCtx({
    store,
    INDEX: [{ run_id: "evil", novel: "<script>alert(9)</script>", characters: ["<b>坏</b>"], has_plot: true, has_worldcard: true }],
    diary: [{ title: "<img onerror=alert(2)>", body: "<script>x</script>", category: "study" }]
  });
  const html = c.eval("__worldTab='world';worldHomeHTML()");
  t("世界名转义", html.indexOf("&lt;img src=x onerror=alert(1)&gt;") >= 0 && html.indexOf("<img src=x onerror=alert(1)>") < 0);
  t("书名转义", html.indexOf("<script>alert(9)</script>") < 0);
  t("角色名转义（含 onclick 双上下文）", html.indexOf("&lt;b&gt;坏&lt;/b&gt;") >= 0);
  const diary = c.eval("showWorldDiary(); view.innerHTML");
  t("日记正文转义", diary.indexOf("<img onerror=alert(2)>") < 0 && diary.indexOf("<script>x</script>") < 0);
  t("日记正文保留可见内容", diary.indexOf("&lt;img onerror=alert(2)&gt;") >= 0);
}

/* ---------- 8. 旧入口与导航可达性（静态锁） ---------- */
{
  const core = read("js/app_core.js");
  const world = read("js/app_world.js");
  const ui = read("js/app_ui.js");
  const html = read("index.html");
  const study = read("js/app_study.js");
  const gallery = read("js/app_gallery.js");
  const runner = read("js/app_reader.js");
  const character = read("js/app_character.js");

  t("启动默认走 showHomeRoute", /if\(typeof showHomeRoute === "function"\) showHomeRoute\(\); else showRuns\(\);/.test(core));
  t("底栏首页仍走唯一 showHomeRoute", /n==="product"\)\{ if\(typeof showHomeRoute === "function"\)\{ showHomeRoute\(\); \} else \{/.test(core));
  t("老路由全部保留", ["tasks", "chat", "traverse", "settings", "me", "create", "writer", "distill"].every(n => core.indexOf('n==="' + n + '"') >= 0));
  t("书架渲染抽成 shelfBodyHTML 且 showRuns 复用", /function shelfBodyHTML\(\)/.test(read("js/app_shelf.js")) && /view\.innerHTML = shelfBodyHTML\(\);/.test(read("js/app_shelf.js")));
  t("同修页、共读页、图鉴、写卡等旧入口仍在模块中",
    study.indexOf("function showStudy") >= 0 && study.indexOf("function showStudyCoRead") >= 0
    && gallery.indexOf("function showGallery") >= 0 && runner.indexOf("window.uploadShelfHTML") >= 0
    && character.indexOf("window.charDetail") >= 0);
  t("世界房间复用旧路径名", ["showStudy", "groupPicker", "galleryData", "plotlinePickStage"].every(n => world.indexOf(n) >= 0));
  t("「我的」不再拼入双首页开关", ui.indexOf("worldHomeSwitchHTML") < 0);
  t("app_world 在 index.html 挂载且位于 app.js 前", (() => {
    const a = html.indexOf('<script src="js/app_world.js"></script>');
    return a >= 0 && a < html.indexOf('<script src="app.js">');
  })());
  t("world.css 已挂载", /href="world\.css"/.test(html));
  t("新模块未写进 app.js", read("app.js").indexOf("worldHome") < 0 && read("app.js").indexOf("nd_world_v1") < 0);
  t("app.js 未新增（行数仍 under 3000）", read("app.js").split("\n").length < 3000);
}

console.log(`world_v11: ${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
