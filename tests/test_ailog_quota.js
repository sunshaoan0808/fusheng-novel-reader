/* AI 诊断日志配额硬化（W5）：`nd_ailog_v1` 的写入必须是"实际成功"而非
 * "尝试过"。覆盖四件事：
 *  ① 总预算按实际序列化字节/字符核算，stats() 报的口径与落盘一致；
 *  ② 单条记录有独立上限（超长单条被截断，不能一条顶掉整个环）；
 *  ③ save() 失败可被识别；ingest() 失败时先淘汰旧记录重试，仍失败返回 false；
 *  ④ 任何失败都不许抛到调用方（日志不能拖垮聊天）。
 * 走真代码（vm 载入 www/rp/ailog.js），不 grep 字符串。 */
const fs = require("fs"), vm = require("vm");
const WWW = fs.existsSync("assets/www") ? "assets/www" : "www";
let pass = 0, fail = 0;
const t = (n, c) => { c ? pass++ : (fail++, console.log("FAIL:", n)); };
const rd = p => fs.readFileSync(WWW + p, "utf8");

/* store.mock：可注入 setItem 抛错策略（模拟 QuotaExceeded） */
function mkCtx(opts){
  opts = opts || {};
  const store = {};
  let written = 0;
  const ctx = { console: { warn(){}, log(){}, error(){} }, Date, JSON, Math, Promise, Set, Array,
    Object, String, Number, isFinite, parseInt, parseFloat,
    localStorage: {
      getItem: k => (k in store ? store[k] : null),
      setItem: (k, v) => {
        if(opts.throwOn && opts.throwOn(k, String(v), written)) {
          const e = new Error("QuotaExceededError");
          e.name = "QuotaExceededError";
          throw e;
        }
        written++; store[k] = String(v);
      },
      removeItem: k => { delete store[k]; } },
    window: {} };
  ctx.window.localStorage = ctx.localStorage;
  ctx.__store = store;
  vm.createContext(ctx);
  vm.runInContext(rd("/rp/ailog.js"), ctx);
  return ctx;
}
const KEY = "nd_ailog_v1";
const big = (n, ch) => (ch || "字").repeat(n);

function statsOf(ctx){ return ctx.RP_AILOG.stats(); }
function rawLen(ctx){ const v = ctx.__store[KEY]; return v == null ? 0 : v.length; }

/* ---------- S1 单条记录上限 ---------- */
{
  const ctx = mkCtx(), A = ctx.RP_AILOG;
  t("S1.1 单条上限导出为 MAX_ENTRY", typeof A.MAX_ENTRY === "number" && A.MAX_ENTRY > 0 && A.MAX_ENTRY <= A.MAX_CHARS);
  A.clear();
  /* 单条 200k 提示词 + 200k 答复 + 200k 思考 = 600k 字，远超单条预算 */
  ctx.window.__aiLogHook({ ts: 1, ms: 1, model: "m",
    messages: [{ role: "user", content: big(200000) }], thinking: big(200000), reply: big(200000) });
  const st = statsOf(ctx);
  t("S1.2 单条被裁到预算内", st.n === 1 && st.chars <= A.MAX_ENTRY);
  t("S1.3 落盘体积不超单条预算（含 JSON 包装）", rawLen(ctx) <= A.MAX_ENTRY + 2000);
  const e = A.get(A.summaries()[0].id);
  t("S1.4 裁剪后字段结构仍完整", e && e.messages.length === 1 && typeof e.reply === "string" && e.reply.length > 0);
}

/* ---------- S2 总量预算与 stats 口径 ---------- */
{
  const ctx = mkCtx(), A = ctx.RP_AILOG;
  A.clear();
  t("S2.1 总预算 300k 级", A.MAX_CHARS <= 400000 && A.MAX_CHARS >= 100000);
  /* 灌 40 条各 20k 字 = 800k 字，必超 бюджет */
  for(let i = 0; i < 40; i++)
    ctx.window.__aiLogHook({ ts: 1000 + i, ms: 1, model: "m",
      messages: [{ role: "user", content: big(20000) }], reply: "r" + i });
  const st = statsOf(ctx);
  t("S2.2 总量不超预算", st.chars <= A.MAX_CHARS);
  t("S2.3 落盘真实体积与 stats 同量级（口径不自欺）", rawLen(ctx) <= A.MAX_CHARS * 1.2 + 4000);
  t("S2.4 最新一条仍在（淘汰最旧）", A.summaries()[0].reply === "r39");
}

/* ---------- S3 save 失败可识别 + ingest 淘汰重试 ---------- */
{
  /* 第一次写就抛（配额满），之后放行——模拟"淘汰几条后就能写进去" */
  let attempts = 0;
  const ctx = mkCtx({ throwOn: () => (attempts++ < 1) });
  const A = ctx.RP_AILOG;
  A.clear();
  ctx.window.__aiLogHook({ ts: 1, ms: 1, model: "m", messages: [{ role: "user", content: "a" }], reply: "r1" });
  t("S3.1 首次写失败后重试成功", A.summaries().length === 1);

  /* 永远抛：ingest 必须返回 false 且不抛 */
  const ctx2 = mkCtx({ throwOn: () => true });
  const A2 = ctx2.RP_AILOG;
  let threw = false, ok = null;
  try{ ok = ctx2.window.__aiLogHook({ ts: 2, ms: 1, model: "m", messages: [], reply: "x" }); }
  catch(e){ threw = true; }
  t("S3.2 写失败不抛到调用方", !threw);
  t("S3.3 hook 失败可观测（返回 false）", ctx2.window.__aiLogHook.__lastOk === false || ok === false);
  t("S3.4 写失败时 stats 不谎报已有记录", A2.stats().n === 0);
}

/* ---------- S4 落盘失败时旧记录优先淘汰、不破坏已有数据 ---------- */
{
  const ctx = mkCtx(), A = ctx.RP_AILOG;
  A.clear();
  ctx.window.__aiLogHook({ ts: 1, ms: 1, model: "m", messages: [{ role: "user", content: "keep" }], reply: "old" });
  const before = rawLen(ctx);
  t("S4.1 正常记录在盘上", before > 0 && A.summaries().length === 1);
  /* 换成"只允许不超过当前体积"的配额再塞大记录 */
  let budget = before;
  ctx.localStorage.setItem = (k, v) => {
    if(String(v).length > budget){ const e = new Error("QuotaExceededError"); e.name = "QuotaExceededError"; throw e; }
    ctx.__store[k] = String(v);
  };
  const okHook = ctx.window.__aiLogHook({ ts: 2, ms: 1, model: "m", messages: [{ role: "user", content: big(50000) }], reply: "huge" });
  const after = A.summaries();
  t("S4.2 超配额写入后盘上数据仍可解析", Array.isArray(after));
  t("S4.3 不会把旧记录写坏（旧记录或新记录至少留一条）", after.length >= 1);
}

/* ---------- S5 存量超限首写即裁剪 ---------- */
{
  const ctx = mkCtx(), A = ctx.RP_AILOG;
  /* 直接种一份远超新预算的存量（旧版本留下的 120 万字） */
  const legacy = [];
  for(let i = 0; i < 20; i++) legacy.push({ id: "old" + i, ts: 1 + i, at: Date.now(), ms: 1, model: "m",
    messages: [{ role: "user", content: big(40000) }], thinking: "", reply: "r" + i });
  ctx.__store[KEY] = JSON.stringify(legacy);
  t("S5.1 存量确实超限", A.stats().chars > A.MAX_CHARS);
  ctx.window.__aiLogHook({ ts: 9e12, ms: 1, model: "m", messages: [{ role: "user", content: "new" }], reply: "fresh" });
  const st = statsOf(ctx);
  t("S5.2 首写后压回预算", st.chars <= A.MAX_CHARS);
  t("S5.3 新记录保留、最旧被淘汰", A.summaries()[0].reply === "fresh" && !A.get("old0"));
}

/* ---------- S6 UI 文案与真实上限一致 ---------- */
{
  const ui = rd("/js/app_ailog.js");
  const A = mkCtx().RP_AILOG;
  t("S6.1 UI 不再写死 1200000 兜底", !/1200000/.test(ui));
  t("S6.2 UI 文案读 stats 上限", /maxChars/.test(ui));
}

console.log(`ailog_quota: ${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
