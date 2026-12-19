/* app_rundata.js 打磨回归（polish/rundata-qwen）
 * 覆盖问题清单 A/B/C/D：
 *  A: viewHasRealContent 必须认识 uiLoadBegin 自己写入的 .ui-load-shell 骨架（契约见模块 21-23 行注释）
 *  B: showWorldcard 的 then 链必须有 .catch——loadWorldcard reject / render 抛错时给错误页+重试，不许骨架挂死
 *  C: 坏数据（worldBookEntries truthy 但非数组）不许崩，按「暂无世界卡数据」处理，_wcData 不被坏值污染
 *  D: showMore 对 RUN.arcs/foreshadowing/conflicts 缺失字段不崩（同函数 336-337 行已有 ||[] 口径）
 * 另钉正向行为（P 组）：正常数据渲染路径不变。
 */
"use strict";
const fs = require("fs"), vm = require("vm"), path = require("path");
const WWW = fs.existsSync("assets/www") ? "assets/www" : "www";
const SRC = fs.readFileSync(path.join(WWW, "js", "app_rundata.js"), "utf8");
let pass = 0, fail = 0;
const t = (n, c, extra) => { c ? pass++ : (fail++, console.log("FAIL:", n, extra === undefined ? "" : JSON.stringify(extra))); };

/* 不崩即过的 unhandled 兜底：旧代码 render 抛错/reject 未处理会冒到进程级 */
const unhandled = [];
process.on("unhandledRejection", (e) => { unhandled.push(String(e && e.message || e)); });

function mkEl(cls) {
  const classes = String(cls || "").split(/\s+/).filter(Boolean);
  return { className: cls || "", classList: { contains: (c) => classes.indexOf(c) >= 0 } };
}
function boot(over) {
  over = over || {};
  const view = {
    innerHTML: "", children: [],
    querySelector: () => null,
    classList: { contains: () => false },
  };
  const ctx = {
    console, Promise, Math, JSON, Object, Array, String, Number, RegExp, Error, Boolean,
    setTimeout: () => 1, clearTimeout: () => {},   // 浮层计时器不进本测试主题,桩掉防悬挂
    esc: (s) => String(s == null ? "" : s),
    escH: (s) => String(s == null ? "" : s),
    md: (s) => String(s == null ? "" : s),
    icon: () => "",
    prependRunBanner: () => {},
    methodologyCard: () => "",
    foretellHtml: () => "",
    zhipiHtml: () => "",
    normLore: (e) => e,
    loreTitle: (e) => e.title || "",
    view,
    INDEX: over.INDEX || [],
    TAB: over.TAB,
    RUN: over.RUN,
    _wcFailed: {},
    document: {
      getElementById: () => null,
      createElement: () => ({ style: {}, appendChild() {}, remove() {}, setAttribute() {}, querySelector: () => null }),
      body: { appendChild() {}, contains: () => false },
    },
    window: { scrollTo: () => {}, __DATA__: over.__DATA__ || { index: [], runs: {} } },
  };
  ctx.window.window = ctx.window;
  if (over.RP_LAZY) ctx.RP_LAZY = over.RP_LAZY;
  if (over.loadWorldcard) ctx.loadWorldcard = over.loadWorldcard;
  const sandbox = vm.createContext(ctx);
  vm.runInContext(SRC, sandbox, { filename: "app_rundata.js" });
  return { ctx, view };
}
const tick = () => new Promise((r) => setImmediate(r));

(async () => {
  /* ---------- A: viewHasRealContent 与 ui-load-shell ---------- */
  {
    const { ctx, view } = boot({});
    view.innerHTML = ""; view.children = [];
    t("A1 空页不算实质内容", ctx.viewHasRealContent() === false);
    view.innerHTML = '<div class="empty">x</div>'; view.children = [mkEl("empty")];
    t("A2 empty 占位不算实质内容", ctx.viewHasRealContent() === false);
    view.innerHTML = '<div class="card">真页面</div>'; view.children = [mkEl("card")];
    t("A3 真页面算实质内容", ctx.viewHasRealContent() === true);
    /* uiLoadBegin 冷启动写入的骨架外壳:单元素 .ui-load-shell(内含 .skelwrap)。
     * 模块 21-23 行注释契约:「骨架屏」不算实质内容。 */
    view.innerHTML = '<div class="ui-load-shell"><div class="skelwrap"></div></div>';
    view.children = [mkEl("ui-load-shell")];
    t("A4 ui-load-shell 骨架屏不算实质内容(契约:21-23行注释)", ctx.viewHasRealContent() === false);
  }

  /* ---------- B: showWorldcard 加载失败给错误页,不挂骨架 ---------- */
  {
    const { ctx, view } = boot({
      TAB: "world", RUN: { run_id: "r1" },
      __DATA__: { index: [{ run_id: "r1", novel: "测试书" }], runs: { r1: {} } },
      loadWorldcard: () => Promise.reject(new Error("boom")),
    });
    ctx.showWorldcard();
    await tick(); await tick();
    t("B1 加载 reject 时视图给「数据加载失败」+重试,不留骨架",
      /数据加载失败/.test(view.innerHTML) && /重试/.test(view.innerHTML), view.innerHTML.slice(0, 80));
    t("B2 reject 不留 unhandled rejection", unhandled.length === 0, unhandled.slice(0, 2));
  }

  /* ---------- C: 坏世界卡(entries 非数组)不崩 ---------- */
  {
    const before = unhandled.length;
    const { ctx, view } = boot({
      TAB: "world", RUN: { run_id: "r1" },
      __DATA__: { index: [], runs: { r1: {} } },
      loadWorldcard: () => Promise.resolve({ name: "坏卡", worldBookEntries: { not: "array" } }),
    });
    ctx.showWorldcard();
    await tick(); await tick();
    t("C1 坏数据按「暂无世界卡数据」渲染,不崩不挂骨架",
      /暂无世界卡数据/.test(view.innerHTML), view.innerHTML.slice(0, 80));
    t("C2 坏数据不污染 _wcData(wcSearch 不再连环崩)", ctx._wcData == null || ctx._wcData === undefined,
      !!ctx._wcData);
    t("C3 坏数据不冒 unhandled rejection", unhandled.length === before, unhandled.slice(before));
  }

  /* ---------- D: showMore 缺字段不崩 ---------- */
  {
    const { ctx, view } = boot({
      TAB: "more", RUN: { run_id: "r1", worldbook: [] },   // arcs/conflicts/foreshadowing 全缺
      RP_LAZY: undefined,                                    // 无懒加载器时守卫直通渲染路径
    });
    let threw = null;
    try { ctx.showMore(); } catch (e) { threw = e; }
    t("D1 RUN.arcs/foreshadowing/conflicts 缺失时 showMore 不抛", !threw, threw && String(threw.message || threw));
    t("D2 缺字段走空态合并行", /暂无/.test(view.innerHTML), view.innerHTML.slice(0, 80));
  }

  /* ---------- P: 正常路径行为钉死(修复不许弄坏好数据) ---------- */
  {
    const { ctx, view } = boot({
      TAB: "world", RUN: { run_id: "r1" },
      __DATA__: { index: [], runs: { r1: {} } },
      loadWorldcard: () => Promise.resolve({
        name: "测试世界卡", novelMaterialStatus: "complete",
        worldBookEntries: [{ entryType: "npcs", key: ["张三"], content: "路人甲", comment: "注" }],
        directorDefinitions: [],
      }),
    });
    ctx.showWorldcard();
    await tick(); await tick();
    t("P1 正常世界卡渲染世界书统计", /测试世界卡/.test(view.innerHTML) && /次要人物/.test(view.innerHTML));
    t("P2 正常世界卡后 _wcData 可用", ctx._wcData && Array.isArray(ctx._wcData.worldBookEntries));
  }
  {
    const { ctx, view } = boot({
      TAB: "more",
      RUN: {
        run_id: "r1", worldbook: [],
        arcs: [{ character: "甲", arc_type: "成长", summary: "s" }],
        foreshadowing: [{ hook: "h1", status: "未回收" }],
        conflicts: [{ title: "c1" }],
      },
    });
    ctx.showMore();
    t("P3 数据齐全时弧光/伏笔/冲突点三节照常渲染",
      /人物弧光/.test(view.innerHTML) && /伏笔/.test(view.innerHTML) && /冲突点/.test(view.innerHTML));
    t("P4 数据齐全时不出「暂无」合并行", !/本书暂无/.test(view.innerHTML));
  }

  console.log(`rundata: ${pass} pass, ${fail} fail`);
  process.exit(fail ? 1 : 0);
})();
