/* B7 存储上限与失败可见 (2026-12-13)
 * 验收口径（施工单）：
 *   1. 造 30+ 份平行存档后自动裁剪到上限并提示（不是静默丢档）；
 *   2. nd_soulmem_bak_ 只留 3 份；
 *   3. 模拟配额满（setItem 抛 QuotaExceededError）：写点有 toast / 状态位，不再静默；
 *   4. 设置页显示 LS / IDB / FILE 三项占用（本用例断言接线与健康行）。
 * 零依赖：Node vm 载入 rp/warn.js + rp/limits.js；Storage 桩用 class + prototype.setItem，
 * 与浏览器同一条守卫路径（warn.js 给 Storage.prototype.setItem 套提示）。
 */
const fs = require("fs");
const vm = require("vm");
const WWW = fs.existsSync("assets/www") ? "assets/www" : "www";
let pass = 0, fail = 0;
const t = (n, c) => { c ? pass++ : (fail++, console.log("FAIL:", n)); };
const src = f => fs.readFileSync(WWW + "/" + f, "utf8");

function memStorage(quota) {
  class Storage {
    constructor() { this._m = new Map(); }
    get length() { return this._m.size; }
    key(i) { return Array.from(this._m.keys())[i] ?? null; }
    getItem(k) { return this._m.has(k) ? this._m.get(k) : null; }
    setItem(k, v) {
      if (quota) { const e = new Error("quota"); e.name = "QuotaExceededError"; throw e; }
      this._m.set(k, String(v));
    }
    removeItem(k) { this._m.delete(k); }
  }
  return new Storage();
}
/* 载入 warn.js/limits.js；日志里收集 rpToast */
function sandbox(opts) {
  opts = opts || {};
  const toasts = [];
  const sb = {
    console, Date, Math, JSON, Object, Array, String, Number, RegExp, Promise, Map, Set,
    parseInt, parseFloat, isFinite, module: undefined,
    window: null,
    Storage: null,
    localStorage: null,
    rpToast: m => toasts.push(m)
  };
  sb.window = sb;
  sb.globalThis = sb;
  sb.localStorage = memStorage(opts.quota);
  sb.Storage = sb.localStorage.constructor;
  if (opts.store) sb.RP_STORE = opts.store;
  const ctx = vm.createContext(sb);
  if (opts.warn !== false) vm.runInContext(src("rp/warn.js"), ctx, { filename: "warn.js" });
  if (opts.limits !== false) vm.runInContext(src("rp/limits.js"), ctx, { filename: "limits.js" });
  return { ctx, sb, toasts };
}
const run = (h, expr) => vm.runInContext(expr, h.ctx);

/* ---------- 1. 全局守卫：配额满不再静默 ---------- */
{
  const h = sandbox({ quota: true });
  t("B7: 守卫已装上（Storage.prototype.setItem 被包装）", run(h, "RP_WARN.status().guard") === true);
  let threw = false;
  try { run(h, 'localStorage.setItem("nd_probe_a", "x")'); } catch (e) { threw = true; }
  t("B7: 配额满仍按原控制流抛出（不吞异常）", threw === true);
  t("B7: 配额满给出「存储空间已满，保存失败」提示", h.toasts.indexOf("存储空间已满，保存失败") >= 0);
  const st = run(h, "RP_WARN.status()");
  t("B7: 状态位记录上次失败键", st.lastFail && st.lastFail.key === "nd_probe_a");
  t("B7: 状态位标记 quota=true", st.lastFail.quota === true);
  /* 节流：同键 10s 内再失败不重复刷屏 */
  const n0 = h.toasts.length;
  try { run(h, 'localStorage.setItem("nd_probe_a", "y")'); } catch (e) {}
  t("B7: 同键 10s 内不重复提示（防批量写刷屏）", h.toasts.length === n0);
  const n1 = h.toasts.length;
  try { run(h, 'localStorage.setItem("nd_probe_b", "y")'); } catch (e) {}
  t("B7: 换键仍然提示", h.toasts.length === n1 + 1);
  /* 幂等：重复安装不叠加包装 */
  run(h, "RP_WARN.installGuard()");
  t("B7: installGuard 幂等（重复安装不叠加）", run(h, "RP_WARN.status().guard") === true);
}
{
  const h = sandbox({});
  run(h, 'localStorage.setItem("nd_ok", "1")');
  t("B7: 正常写入不提示、无状态位", h.toasts.length === 0 && run(h, "RP_WARN.status().lastFail") === null);
  /* 非配额错误文案 */
  const h2 = sandbox({ quota: true });
  try { run(h2, 'localStorage.setItem("nd_probe_c", "x")'); } catch (e) {}
  t("B7: 配额错误被 isQuota 识别", run(h2, 'RP_WARN.isQuota({name:"QuotaExceededError"})') === true
    && run(h2, 'RP_WARN.isQuota({code:22})') === true && run(h2, 'RP_WARN.isQuota({name:"x"})') === false);
}

/* ---------- 2. 平行存档裁剪 ---------- */
{
  const h = sandbox({});
  const arr = [];
  for (let i = 0; i < 35; i++) arr.push({ id: 1000 + i, ts: 1000 + i, name: "s" + i });
  h.sb.__arr = arr;
  const r = run(h, "RP_LIMITS.pruneSaves(__arr, null, [1003])");
  t("B7: 35 份存档裁到上限", r.pruned === 5 && h.sb.__arr.length === 30);
  t("B7: 裁掉的是最旧的 5 份", r.removed.slice().sort().join(",") === "1000,1001,1002,1004,1005");
  t("B7: 点名的旧存档（当前分支源）不被裁", h.sb.__arr.some(x => x.id === 1003));
  t("B7: 最新一份保留", h.sb.__arr.some(x => x.id === 1034));
  const r2 = run(h, "RP_LIMITS.pruneSaves(__arr, null, [])");
  t("B7: 未超上限时零裁剪", r2.pruned === 0 && h.sb.__arr.length === 30);
  t("B7: 上限可配置（nd_limits_v1.savesMax）", (() => {
    run(h, 'localStorage.setItem("nd_limits_v1", JSON.stringify({savesMax:5}))');
    return run(h, "RP_LIMITS.savesMax()") === 5 && run(h, "RP_LIMITS.pruneSaves(__arr)").pruned === 25;
  })());
  t("B7: 非法 max 回退默认", run(h, "RP_LIMITS.pruneSaves(null)").pruned === 0
    && run(h, 'localStorage.setItem("nd_limits_v1", "{}"); RP_LIMITS.savesMax()') === 30);
}

/* ---------- 3. Soul 记忆备份只留 3 份 ---------- */
{
  const h = sandbox({});
  for (let i = 1; i <= 6; i++) run(h, `localStorage.setItem("nd_soulmem_bak_${1700000000000 + i}", "[]")`);
  run(h, 'localStorage.setItem("nd_soulmem_bak_manual", "[]")'); /* 未知格式：不冒险删 */
  t("B7: 备份键普查到 7 份", run(h, 'RP_LIMITS.listSoulBaks().length') === 7);
  const r = run(h, "RP_LIMITS.pruneSoulBaks()");
  t("B7: 6 份时间戳备份裁到 3 份", r.removed.length === 3 && r.kept === 4);
  t("B7: 留下的是最新的 3 份", run(h, 'RP_LIMITS.listSoulBaks().sort().join(",")')
    === ["nd_soulmem_bak_1700000000004", "nd_soulmem_bak_1700000000005", "nd_soulmem_bak_1700000000006", "nd_soulmem_bak_manual"].sort().join(","));
  t("B7: 再裁一次不动（幂等）", run(h, "RP_LIMITS.pruneSoulBaks()").pruned === 0);
}

/* ---------- 4. 三项占用口径 + 接线 ---------- */
{
  const h = sandbox({ store: { idbBytes: () => Promise.resolve(1234), fileBytes: () => 567, fileCount: () => 2 } });
  run(h, 'localStorage.setItem("nd_a", "12345")');
  const u = run(h, "RP_LIMITS.usage()");
  t("B7: LS 占用按 UTF-16 计字节", u.ls === ("nd_a".length + 5) * 2 && u.keys === 1);
  return (async () => {
    const ua = await run(h, "RP_LIMITS.usageAsync()");
    t("B7: IDB 占用来自 RP_STORE.idbBytes", ua.idb === 1234);
    t("B7: FILE 占用与计数来自 RP_STORE", ua.file === 567 && ua.fileCount === 2);

    const saves = src("js/app_saves.js");
    t("B7: 存档 4 个写点全部接裁剪", (saves.match(/savesPrune\(ss, (slot\.id|snapshotId)\)/g) || []).length === 4);
    t("B7: 裁剪后明确提示用户", /rpToast\("存档已达上限/.test(saves));
    t("B7: 裁剪在写盘之前（不裁就写会残留旧份）",
      saves.indexOf("savesPrune(ss, slot.id)") >= 0 && saves.indexOf("savesPrune(ss, slot.id)") < saves.indexOf("savesStoreSet(savesKey(), JSON.stringify(ss))"));
    const soulj = src("rp/soul_j.js");
    t("B7: Soul 备份写点接 pruneSoulBaks", /F\.backup=function[\s\S]{0,260}pruneSoulBaks/.test(soulj));
    const app = src("app.js");
    t("B7: 设置页存储卡展示保留策略与写入健康", /storageHealthRows\(\)/.test(app));
    const prefs = src("js/app_prefs.js");
    t("B7: 健康行含保留策略与上次失败时间", /保留策略/.test(prefs) && /写入健康/.test(prefs) && /lastFail/.test(prefs));
    const html = src("index.html");
    const iStore = html.indexOf('src="rp/store.js"'), iLim = html.indexOf('src="rp/limits.js"');
    t("B7: limits.js 在 store.js 之后加载", iLim > iStore && iLim > 0);
    t("B7: 存储卡仍展示 LS / IDB / FILE 三项", /idbline/.test(app) && /fileline/.test(app) && /lsTotal/.test(app));
    const census = fs.existsSync("tools/rp_warn_census.js");
    t("B7: 静默写点普查脚本落盘", census);
    if (census) {
      const r = require("child_process").spawnSync(process.execPath, ["tools/rp_warn_census.js"], { encoding: "utf8" });
      t("B7: 普查脚本可运行且报出覆盖数", r.status === 0 && /覆盖/.test(r.stdout || ""));
    }
    console.log("b7_limits: " + pass + " pass, " + fail + " fail");
    process.exit(fail ? 1 : 0);
  })();
}
