/* 时序检索日历加载回归（2026-12 真机：聊天报「事件日历加载失败，时序检索（往事注入）本次不可用」）。
 * 真机 WebView 走 file://，fetch("data/event_calendar.json") 恒定失败 → 往事注入整段不可用。
 * 现改为 <script> 懒加载 app 现成的 data/event_calendar_honglou_full.js（window.__EVENTCAL_honglou_full）。
 * 覆盖：完整日历字段归一（chapter/summary/characters/subject）参与检索与未来事件裁剪；
 *       加载失败只降级 + 一次 console.warn，不弹 rpToast、不重复发脚本。 */
const fs = require("fs"), vm = require("vm");
const WWW = fs.existsSync("assets/www") ? "assets/www" : "www";
const PAST_MARK = "【往事】";

let pass = 0, fail = 0;
const t = (n, c, extra) => { c ? pass++ : (fail++, console.log("FAIL:", n, extra === undefined ? "" : JSON.stringify(extra))); };

/* 38 回及之前：贾母；99 回：黛玉病逝（S 之后不许出现） */
const FULL_CAL = { events: [
  { chapter: 2, subject: "贾母", summary: "贾母在荣国府中照看宝玉黛玉，府里上下请安问候", characters: ["贾母", "贾宝玉"] },
  { chapter: 99, subject: "林黛玉", summary: "黛玉病逝，宝玉痛哭", characters: ["林黛玉", "贾宝玉"] },
] };

function makeCtx(mode) {
  const store = {};
  const warns = [], toasts = [], scripts = [];
  const ctx = {
    console: { log() {}, warning() {}, error() {}, warn: (...a) => warns.push(a.join(" ")) },
    localStorage: {
      getItem: (k) => (k in store ? store[k] : null),
      setItem: (k, v) => { store[k] = String(v); },
      removeItem: (k) => { delete store[k]; },
    },
    /* 真机 file:// 下 fetch 不可用；若实现退回 fetch，这里立即失败并让断言看见 */
    fetch: () => { throw new Error("fetch 不应被调用"); },
    rpToast: (msg) => toasts.push(String(msg)),
    document: {
      createElement: () => ({}),
      head: {
        appendChild: (s) => {
          scripts.push(s.src);
          if (mode === "ok") { ctx.__EVENTCAL_honglou_full = FULL_CAL; s.onload(); }
          else s.onerror();
        },
      },
    },
  };
  ctx.window = ctx;
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(WWW + "/rp/memory.js", "utf8"), ctx);
  vm.runInContext(fs.readFileSync(WWW + "/rp/prompt.js", "utf8"), ctx);
  vm.runInContext(fs.readFileSync(WWW + "/rp/temporal.js", "utf8"), ctx);
  vm.runInContext("function getRpCfg(){ return {temporal:true}; }", ctx);
  return { ctx, warns, toasts, scripts, T: vm.runInContext("RP_TEMPORAL", ctx), M: vm.runInContext("RP_MEM", ctx) };
}

(async () => {
/* ---------- 正常：script 懒加载 + 完整字段检索 ---------- */
{
  const { ctx, warns, toasts, scripts, T, M } = makeCtx("ok");
  t("非红楼不触发加载", (await T.calendarFor("水浒传")) === null && scripts.length === 0);
  const cal = await T.calendarFor("红楼梦");
  t("script 加载成功", Array.isArray(cal) && cal.length === 2, cal);
  t("用事件日历脚本而非 json fetch", scripts.length === 1 && scripts[0] === "data/event_calendar_honglou_full.js", scripts);
  t("成功加载无告警无提示", warns.length === 0 && toasts.length === 0, { warns, toasts });

  T.setS("c2", 3);
  const r = await T.retrieveTemporal("c2", null, "红楼梦", ["贾母", "宝玉", "请安"], 5);
  t("S=3 有往事块", !!r && r.items > 0 && r.text.indexOf(PAST_MARK) === 0, r && r.text);
  t("S=3 只注入 <=3 回事件", !!r && r.text.indexOf("第2回") >= 0 && r.text.indexOf("第99回") < 0, r && r.text);
  t("S=3 未来事件被裁剪", !!r && r.future === 1, r && r.future);
  t("persons 读 characters 字段", T.persons().indexOf("贾母") >= 0, T.persons());

  T.setS("c2", 99);
  const r99 = await T.retrieveTemporal("c2", null, "红楼梦", ["黛玉病逝"], 5);
  t("S=99 可见回目内事件", !!r99 && r99.text.indexOf("第99回") >= 0, r99 && r99.text);

  const mb = M.renderBudgeted("c2", "阿绫", 600, { temporal: r });
  t("往事块进 similar 池", mb.text.indexOf(PAST_MARK) >= 0 && mb.pools.similar.source === "时序切片", mb.pools.similar);
  t("复用已注入日历不再拉脚本", scripts.length === 1, scripts.length);
  t("全流程无用户提示", toasts.length === 0, toasts);
}

/* ---------- 失败降级：不弹提示、不重复拉、只告警一次 ---------- */
{
  const { warns, toasts, scripts, T } = makeCtx("err");
  t("脚本失败返回 null", (await T.calendarFor("红楼梦")) === null);
  t("失败不弹 rpToast（不刷屏）", toasts.length === 0, toasts);
  t("失败只 console.warn 一次", warns.length === 1 && /往事注入.*降级/.test(warns[0]), warns);
  const r1 = await T.retrieveTemporal("cf", null, "红楼梦", ["宝玉"], 5);
  const r2 = await T.retrieveTemporal("cf", null, "红楼梦", ["黛玉"], 5);
  t("降级后检索静默 null", r1 === null && r2 === null, { r1, r2 });
  t("失败后不重复拉脚本", scripts.length === 1, scripts.length);
  t("失败后仍不弹提示", toasts.length === 0, toasts);
}

/* ---------- 脚本已被其它模块载入：直接复用，不重复请求 ---------- */
{
  const { ctx, scripts, T } = makeCtx("err");
  ctx.__EVENTCAL_honglou_full = FULL_CAL;
  const cal = await T.calendarFor("红楼梦");
  t("已载入的日历直接复用", cal && cal.length === 2, cal);
  t("复用路径不发脚本", scripts.length === 0, scripts);
}

console.log(`\ntest_temporal_load: ${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
})();
