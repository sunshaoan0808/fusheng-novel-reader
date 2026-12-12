/* 书架改名回归（2026-12-12）：改名入口 / 显示名持久化 / id 不变 / 恢复原名 / 空名拒绝。
 *
 * 做法：从 www/js/app_shelf.js 抽出「书名显示名」整段与 shelfBodyHTML 真跑，
 * 用 vm + 假 localStorage / 假 DISTILL_PACKAGE / 假 INDEX 验证真实逻辑，
 * 不复制实现、不 mock 被测函数本身。
 * 覆盖：
 *   - bookRenameApply / bookRenameReset / bookDisplayName / bookNameOriginal
 *   - 重载后仍生效（新建 context，只共享 localStorage）
 *   - 改名只写覆盖表，不动 run_id / novel / BOOKCOVER 索引
 *   - 卡片渲染：改名入口、恢复入口、显示名、id 仍走原名、XSS 转义
 *   - bookRenameAsk / bookRenameResetAsk 入口（uiPrompt/uiConfirm 打桩）
 *   - 剧本包分支：pkg.displayName 持久化、novel 不变、恢复删 displayName
 */
"use strict";
const fs = require("fs");
const path = require("path");
const vm = require("vm");
const WWW = fs.existsSync("assets/www") ? "assets/www" : "www";

let pass = 0, fail = 0;
const t = (n, c) => { c ? pass++ : (fail++, console.log("FAIL:", n)); };

const SRC = fs.readFileSync(path.join(WWW, "js/app_shelf.js"), "utf8");
const bodyStart = SRC.indexOf("function shelfBodyHTML(){");
const nameStart = SRC.indexOf("/* ================= 书名显示名");
const openRunStart = SRC.indexOf("function openRun(runId){");
t("能定位 shelfBodyHTML", bodyStart >= 0);
t("能定位改名模块", nameStart > bodyStart);
t("能定位 openRun 边界", openRunStart > nameStart);
const bodySrc = SRC.slice(bodyStart, nameStart);
const nameSrc = SRC.slice(nameStart, openRunStart);
t("改名模块含 bookRenameApply", nameSrc.indexOf("function bookRenameApply") >= 0);
t("改名模块含 bookRenameReset", nameSrc.indexOf("function bookRenameReset") >= 0);

const INDEX_DATA = [
  { run_id: "r1", novel: "红楼梦", characters: ["林黛玉", "贾宝玉"], has_plot: false, has_worldcard: true },
  { run_id: "r2", novel: "三国演义", characters: ["诸葛亮"], has_plot: true, has_worldcard: false },
];

function mkLS(){
  const m = {};
  return {
    getItem: k => (k in m ? m[k] : null),
    setItem: (k, v) => { m[k] = String(v); },
    removeItem: k => { delete m[k]; },
    key: i => Object.keys(m)[i] || null,
    get length(){ return Object.keys(m).length; },
    _dump: () => Object.assign({}, m),
  };
}
/* 剧本包假实现：getPackage 每次返回克隆（与真实 JSON 解析一致），
 * 只有 updatePackage 才落盘 —— 能验出「忘了 updatePackage」这类 bug。 */
function mkPkgStore(){
  const store = {};
  return {
    _store: store,
    DISTILL_PACKAGE: {
      listPackages: () => Object.keys(store).map(id => ({ id, novel: store[id].novel })),
      getPackage: id => (store[id] ? JSON.parse(JSON.stringify(store[id])) : null),
      updatePackage: pkg => { store[pkg.id] = JSON.parse(JSON.stringify(pkg)); },
    },
    seed: pkg => { store[pkg.id] = JSON.parse(JSON.stringify(pkg)); },
  };
}

function buildEnv(ls, pkgStore){
  const ctx = {
    console,
    localStorage: ls,
    DISTILL_PACKAGE: pkgStore.DISTILL_PACKAGE,
    INDEX: JSON.parse(JSON.stringify(INDEX_DATA)),
    NAV: "product",
    window: null,
    shelfTopHTML: () => "",
    shelfBookProgress: () => null,
  };
  ctx.window = ctx;
  ctx.globalThis = ctx;
  ctx.BOOKCOVER = { "红楼梦": "data/covers/honglou.jpg" };
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(path.join(WWW, "rp/escutil.js"), "utf8"), ctx, { filename: "escutil.js" });
  vm.runInContext("var esc = escH;", ctx);
  vm.runInContext(nameSrc, ctx, { filename: "app_shelf.names.js" });
  vm.runInContext(bodySrc, ctx, { filename: "app_shelf.body.js" });
  return ctx;
}

(async () => {
  const ls = mkLS();
  const pkgStore = mkPkgStore();
  let c = buildEnv(ls, pkgStore);
  const run = (code) => vm.runInContext(code, c);

  /* ---------- A. 纯逻辑 / 持久化 ---------- */
  t("无覆盖时显示 fallback", run("bookDisplayName('r1','红楼梦')") === "红楼梦");
  t("未知 id 显示 fallback", run("bookDisplayName('nope','某书')") === "某书");

  t("空名拒绝", run("bookRenameApply('r1','','红楼梦').ok") === false);
  t("空名给可读提示", /不能为空/.test(run("bookRenameApply('r1','','红楼梦').msg")));
  t("纯空格拒绝", run("bookRenameApply('r1','   ','红楼梦').ok") === false);
  t("超长拒绝", run("bookRenameApply('r1','" + "长".repeat(31) + "','红楼梦').ok") === false);

  const ok1 = run("bookRenameApply('r1','石头记','红楼梦')");
  t("改名成功", ok1.ok === true && ok1.name === "石头记");
  t("改名后显示新名", run("bookDisplayName('r1','红楼梦')") === "石头记");
  t("原名可追溯", run("bookNameOriginal('r1','红楼梦')") === "红楼梦");
  t("自定义标记为真", run("bookNameIsCustom('r1')") === true);

  const saved = JSON.parse(ls.getItem("nd_book_names_v1"));
  t("持久化到覆盖表", saved["run:r1"] && saved["run:r1"].name === "石头记" && saved["run:r1"].orig === "红楼梦");

  /* id 不变：INDEX 与封面索引原样 */
  t("run_id 不变", run("INDEX[0].run_id") === "r1");
  t("novel 不变", run("INDEX[0].novel") === "红楼梦");
  t("封面仍按原名取", run("(window.BOOKCOVER||{})[INDEX[0].novel]") === "data/covers/honglou.jpg");
  /* 只写了覆盖表一个键 */
  t("只写覆盖表一个键", Object.keys(ls._dump()).join(",") === "nd_book_names_v1");

  /* 重载：新 context，只共享 localStorage */
  let c2 = buildEnv(ls, pkgStore);
  t("重载后仍是新名", vm.runInContext("bookDisplayName('r1','红楼梦')", c2) === "石头记");

  /* 重名拒绝（r2 想叫 r1 的新名） */
  const dup = run("bookRenameApply('r2','石头记','三国演义')");
  t("重名拒绝", dup.ok === false && /同名/.test(dup.msg));

  /* 首尾空格被 trim */
  const tr = run("bookRenameApply('r2','  三国  ','三国演义')");
  t("首尾空格被 trim", tr.ok === true && tr.name === "三国");
  t("trim 后落盘", JSON.parse(ls.getItem("nd_book_names_v1"))["run:r2"].name === "三国");

  /* 改回原名 = 恢复，不残留覆盖 */
  const back = run("bookRenameApply('r2','三国演义','三国演义')");
  t("改回原名成功", back.ok === true);
  t("改回原名后不再是自定义", run("bookNameIsCustom('r2')") === false);
  t("改回原名后覆盖项删除", !JSON.parse(ls.getItem("nd_book_names_v1"))["run:r2"]);

  /* 不串：覆盖表按 id 键，不按书名键 —— 同名两本书、同修引用都不能被带跑 */
  const iso = buildEnv(mkLS(), pkgStore);
  vm.runInContext("INDEX = [{run_id:'a1',novel:'同名书',characters:[]},{run_id:'a2',novel:'同名书',characters:[]}]", iso);
  const isoOk = vm.runInContext("bookRenameApply('a1','甲版','同名书')", iso);
  t("同名书改一本成功", isoOk.ok === true);
  t("同名另一本不被带走", vm.runInContext("bookDisplayName('a2','同名书')", iso) === "同名书");
  t("同修/其它引用 id 不被带走", vm.runInContext("bookDisplayName('study_x','同名书')", iso) === "同名书");

  /* 恢复原名 */
  const rst = run("bookRenameReset('r1','红楼梦')");
  t("恢复原名成功", rst.ok === true && rst.name === "红楼梦");
  t("恢复后显示原名", run("bookDisplayName('r1','红楼梦')") === "红楼梦");
  t("恢复后覆盖表为空", Object.keys(JSON.parse(ls.getItem("nd_book_names_v1"))).length === 0);

  /* ---------- B. 卡片渲染 ---------- */
  let html = run("shelfBodyHTML()");
  t("未改名卡片有改名入口", html.indexOf("bookRenameAsk") >= 0 && html.indexOf(">改名<") >= 0);
  t("未改名卡片无恢复入口", html.indexOf("bookRenameResetAsk") < 0);
  t("未改名显示原名", html.indexOf(">红楼梦<") >= 0);

  /* 改名后重画 */
  run("bookRenameApply('r1','石头记','红楼梦')");
  html = run("shelfBodyHTML()");
  t("改名后卡片显示新名", html.indexOf(">石头记<") >= 0);
  t("改名后卡片有恢复入口", html.indexOf("bookRenameResetAsk") >= 0 && html.indexOf(">恢复原名<") >= 0);
  t("卡片 onclick 仍用原 run_id", html.indexOf("openRun('r1')") >= 0);
  t("卡片封面仍按原名解析", html.indexOf("data/covers/honglou.jpg") >= 0);
  t("卡片不再显示旧名文本", html.indexOf(">红楼梦<") < 0);

  /* XSS：显示名一律转义 */
  const payload = '<img src=x onerror=alert(1)>';
  const xr = run("bookRenameApply('r2'," + JSON.stringify(payload) + ",'三国演义')");
  t("恶意书名能存（由渲染层转义）", xr.ok === true);
  html = run("shelfBodyHTML()");
  t("显示名原始标签不落地", html.indexOf("<img src=x onerror=alert(1)>") < 0);
  t("显示名被实体转义", html.indexOf("&lt;img src=x onerror=alert(1)&gt;") >= 0);
  t("卡片 onclick 未混入恶意标签", html.indexOf("openRun('r2')") >= 0);

  /* ---------- C. 入口函数（uiPrompt / uiConfirm 打桩） ---------- */
  /* 空名入口：uiPrompt 回空串，不改名 */
  c = buildEnv(ls, pkgStore);
  vm.runInContext("bookRenameApply('r1','石头记','红楼梦')", c);
  c.uiPrompt = async () => "";
  c.rpToast = () => {};
  let asked = await vm.runInContext("bookRenameAsk('r1','红楼梦')", c);
  t("入口空名不改名", asked === false && vm.runInContext("bookDisplayName('r1','红楼梦')", c) === "石头记");

  /* 取消（null）不改名 */
  c.uiPrompt = async () => null;
  asked = await vm.runInContext("bookRenameAsk('r1','红楼梦')", c);
  t("入口取消不改名", asked === false && vm.runInContext("bookDisplayName('r1','红楼梦')", c) === "石头记");

  /* 正常改名 */
  c.uiPrompt = async () => "金陵十二钗";
  let toast = "";
  c.rpToast = (m) => { toast = m; };
  c.showRuns = () => { c.__refreshed = (c.__refreshed || 0) + 1; };
  asked = await vm.runInContext("bookRenameAsk('r1','红楼梦')", c);
  t("入口正常改名", asked === true && vm.runInContext("bookDisplayName('r1','红楼梦')", c) === "金陵十二钗");
  t("入口改名有 toast", /金陵十二钗/.test(toast));
  t("改名后刷新书架", (c.__refreshed || 0) === 1);

  /* 通用首页路由存在时，旧书架不能被残留 RUN 带回详情页。 */
  let homeRefresh = 0;
  c.showHomeRoute = () => { homeRefresh++; };
  c.document = { querySelector: () => null };
  c.__refreshed = 0;
  c.uiPrompt = async () => "旧书架新名";
  asked = await vm.runInContext("bookRenameAsk('r1','红楼梦')", c);
  t("旧书架保存成功后仍刷新书架", asked === true && c.__refreshed === 1 && homeRefresh === 0);
  c.document = { querySelector: sel => sel === "#whroot" ? {} : null };
  c.__refreshed = 0;
  c.uiPrompt = async () => "新首页新名";
  asked = await vm.runInContext("bookRenameAsk('r1','红楼梦')", c);
  t("新首页保存后刷新首页外壳", asked === true && homeRefresh === 1 && c.__refreshed === 0);

  /* 恢复入口 */
  c.uiConfirm = async () => true;
  toast = "";
  const resetOk = await vm.runInContext("bookRenameResetAsk('r1','红楼梦')", c);
  t("入口恢复原名", resetOk === true && vm.runInContext("bookDisplayName('r1','红楼梦')", c) === "红楼梦");

  /* 取消恢复 */
  vm.runInContext("bookRenameApply('r1','石头记','红楼梦')", c);
  c.uiConfirm = async () => null;
  const cancelReset = await vm.runInContext("bookRenameResetAsk('r1','红楼梦')", c);
  t("入口取消恢复不改名", cancelReset === false && vm.runInContext("bookDisplayName('r1','红楼梦')", c) === "石头记");

  /* ---------- D. 剧本包分支 ---------- */
  pkgStore.seed({ id: "pkg_a", novel: "旧梦", characters: [] });
  const pls = mkLS();
  const pc = buildEnv(pls, pkgStore);
  t("包未改名显示 novel", vm.runInContext("bookDisplayName('distill_pkg_a','旧梦')", pc) === "旧梦");
  const pOk = vm.runInContext("bookRenameApply('distill_pkg_a','新梦','旧梦')", pc);
  t("包改名成功", pOk.ok === true && pOk.name === "新梦");
  t("包显示新名", vm.runInContext("bookDisplayName('distill_pkg_a','旧梦')", pc) === "新梦");
  const pAfter = pkgStore.DISTILL_PACKAGE.getPackage("pkg_a");
  t("包 novel 不变", pAfter.novel === "旧梦");
  t("包 displayName 落盘", pAfter.displayName === "新梦");
  t("包自定义标记为真", vm.runInContext("bookNameIsCustom('distill_pkg_a')", pc) === true);
  t("包重载后保留", vm.runInContext("bookDisplayName('distill_pkg_a','旧梦')", buildEnv(pls, pkgStore)) === "新梦");
  const pRst = vm.runInContext("bookRenameReset('distill_pkg_a','旧梦')", pc);
  t("包恢复原名", pRst.ok === true && vm.runInContext("bookDisplayName('distill_pkg_a','旧梦')", pc) === "旧梦");
  t("包恢复删 displayName", !pkgStore.DISTILL_PACKAGE.getPackage("pkg_a").displayName);
  t("包恢复 novel 仍在", pkgStore.DISTILL_PACKAGE.getPackage("pkg_a").novel === "旧梦");

  /* ---------- E. 其它显示点（聊天顶栏 / 包详情 / 收录架） ---------- */
  /* 包/聊天显示名解析器：有 bookDisplayName 就转发，没有就回落原名（保证单测沙盒可跑） */
  const dui = fs.readFileSync(path.join(WWW, "rp/distill_ui.js"), "utf8");
  const pdStart = dui.indexOf("function pkgDisplayName");
  const pdEnd = dui.indexOf("function ckptFingerprint");
  t("能定位 pkgDisplayName", pdStart >= 0 && pdEnd > pdStart);
  const pctx = { console };
  vm.createContext(pctx);
  vm.runInContext(dui.slice(pdStart, pdEnd), pctx, { filename: "distill_ui.pkgDisplayName.js" });
  t("pkgDisplayName 无解析器时回落原名", pctx.pkgDisplayName("p1", "旧梦") === "旧梦");
  pctx.bookDisplayName = (id, fb) => (id === "distill_p1" ? "新梦" : fb);
  t("pkgDisplayName 以 distill_<id> 转发解析器", pctx.pkgDisplayName("p1", "旧梦") === "新梦");

  const cc = fs.readFileSync(path.join(WWW, "js/app_chat_core.js"), "utf8");
  const cbStart = cc.indexOf("function chatBookName");
  const cbEnd = cc.indexOf("const CFG_KEY");
  t("能定位 chatBookName", cbStart >= 0 && cbEnd > cbStart);
  const cctx = { console };
  vm.createContext(cctx);
  vm.runInContext(cc.slice(cbStart, cbEnd), cctx, { filename: "app_chat_core.chatBookName.js" });
  t("chatBookName 无解析器时回落原名", cctx.chatBookName("r1", "红楼梦") === "红楼梦");
  cctx.bookDisplayName = (id, fb) => (id === "r1" ? "石头记" : fb);
  t("chatBookName 转发 runId 给解析器", cctx.chatBookName("r1", "红楼梦") === "石头记");

  /* 真实链路：把 chatBookName 注入同一个含 app_shelf 解析器的环境，验跨文件联动 */
  vm.runInContext(cc.slice(cbStart, cbEnd), c, { filename: "app_chat_core.chatBookName.integrated.js" });
  vm.runInContext("bookRenameApply('r1','石头记','红楼梦')", c);
  t("真实链路：改名后聊天顶栏名同步", vm.runInContext("chatBookName('r1','红楼梦')", c) === "石头记");

  /* 静态接线：显示点确实调了解析器，且都在 esc() 内 */
  t("聊天顶栏走 chatBookName", /esc\(chatBookName\(CHAT\.runId, run\.novel\)\)/.test(cc));
  t("切换角色走 chatBookName", /esc\(chatBookName\(c\.runId, c\.novel\)\)/.test(cc));
  t("包列表走 pkgDisplayName", (dui.match(/pkgDisplayName\(p\.id, p\.novel\)/g) || []).length >= 2);
  t("包详情走 pkgDisplayName", /esc\(pkgDisplayName\(id, pkg\.novel\)\)/.test(dui));
  t("收录架走 pkgDisplayName", /esc\(pkgDisplayName\(r\.pkgId, r\.novel\)\)/.test(dui));
  t("包详情有改名入口", /data-dact="renamePackage"/.test(dui) && /case "renamePackage": renamePackageFlow/.test(dui));
  t("包改名复用 bookRenameApply", /bookRenameApply\("distill_" \+ id, name, pkg\.novel\)/.test(dui));

  /* ---------- F. 闸门 ---------- */
  const appLines = fs.readFileSync(path.join(WWW, "app.js"), "utf8").split("\n").length;
  t("app.js 仍在 3000 行以内（现 " + appLines + "）", appLines < 3000);
  /* 新增改名按钮的动态值必须走 jq()，不许裸插值 */
  const opsLine = bodySrc.slice(bodySrc.indexOf("const _ops"), bodySrc.indexOf("return `"));
  t("改名按钮动态值走 jq", /bookRenameAsk\('\$\{jq\(r\.run_id\)\}','\$\{jq\(r\.novel\)\}'\)/.test(opsLine));
  t("恢复按钮动态值走 jq", /bookRenameResetAsk\('\$\{jq\(r\.run_id\)\}','\$\{jq\(r\.novel\)\}'\)/.test(opsLine));

  console.log(`shelf_rename: ${pass} pass, ${fail} fail`);
  process.exit(fail ? 1 : 0);
})().catch(e => { console.log("FAIL: 异常 " + (e && e.stack || e)); process.exit(1); });
