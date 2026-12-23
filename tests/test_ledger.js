/* RP_LEDGER 事件账本单测（纯 Node，自建 localStorage mock）。 */
const fs = require("fs"), path = require("path");
const rootDir = path.resolve(__dirname, "..");
const WWW = fs.existsSync(path.join(rootDir, "assets/www")) ? path.join(rootDir, "assets/www") : path.join(rootDir, "www");
const store = {};
globalThis.localStorage = {
  getItem: k => Object.prototype.hasOwnProperty.call(store, k) ? store[k] : null,
  setItem: (k, v) => { store[k] = String(v); },
  removeItem: k => { delete store[k]; },
  clear: () => { Object.keys(store).forEach(k => delete store[k]); }
};
const L = require(path.join(WWW, "rp", "ledger.js"));
let pass = 0, fail = 0;
const t = (n, c) => { c ? pass++ : (fail++, console.log("FAIL:", n)); };

/* ── parseCapture ── */
{
  const raw = [
    "事由|类型|牵扯|标签|现状",
    "|---|---|---|---|---|",
    "**照顾母亲**|持续状态|母亲、弟弟|家庭,照护|母亲住院",
    "- 周六回访｜约定待办｜母亲｜照护；回访｜待定",
    "每周复诊|周期|无|健康、复诊|已预约",
    "坏类型|随便|无|无|x",
    "缺一栏|持续状态|无"
  ].join("\n");
  const det = L.parseCaptureDetailed(raw);
  t("parseCapture 正常/全角解析出 3 条", det.records.length === 3);
  t("parseCapture 去粗体/列表前缀并拆数组",
    det.records[0].事由 === "照顾母亲" && det.records[0].类型 === "持续状态" &&
    det.records[0].牵扯.join("|") === "母亲|弟弟" && det.records[0].标签.join("|") === "家庭|照护" &&
    det.records[0].现状 === "母亲住院");
  t("parseCapture 全角竖线与 无 处理",
    det.records[1].事由 === "周六回访" && det.records[1].类型 === "约定待办" &&
    det.records[1].牵扯.join("|") === "母亲" && det.records[1].标签.join("|") === "照护|回访" &&
    det.records[2].牵扯.length === 0);
  t("parseCapture 非法行进 rejected（表头/分隔线忽略）", det.rejected.length === 2);
  t("parseCapture 简版只返回 records", L.parseCapture("甲|约定待办|无|无|待办中").length === 1);
  t("parseCapture 无 返回空", L.parseCapture("无").length === 0);
}

/* ── parseJudge ── */
{
  const ok = L.parseJudge([
    "L1|仍在住院|维持",
    "L2||了结",
    "L3|已续期|滚周期|2024/2/9"
  ].join("\n"));
  t("parseJudge 三种动作 + 可选到期", ok.status === "ok" && ok.changes.length === 3);
  t("parseJudge 字段解析",
    ok.changes[0].id === "L1" && ok.changes[0].现状 === "仍在住院" && ok.changes[0].动作 === "维持" &&
    ok.changes[1].动作 === "了结" && ok.changes[2].动作 === "滚周期" && ok.changes[2].到期 === "2024-02-09");
  t("parseJudge 无", L.parseJudge("无").status === "none" && L.parseJudge("无需更新").changes.length === 0);
  const bad = L.parseJudge("L1|x|乱动\nX9|x|维持\nL2|x|了结|2024-02-30\nL3|x|维持");
  t("parseJudge 非法行进 rejected 且混合仍 ok", bad.status === "ok" && bad.changes.length === 1 && bad.rejected.length === 3);
  const invalid = L.parseJudge("L1|x|乱动");
  t("parseJudge 全非法 status=invalid", invalid.status === "invalid" && invalid.rejected.length === 1 && invalid.changes.length === 0);
}

/* ── parseDate / diffDays / addDays ── */
{
  t("parseDate 多种格式", L.parseDate("2024-02-29") === "2024-02-29" &&
    L.parseDate("2024/2/9") === "2024-02-09" && L.parseDate("2月29日", 2024) === "2024-02-29");
  t("parseDate 闰年/非法日期拒绝", L.parseDate("2月29日", 2023) === null &&
    L.parseDate("2024-02-30") === null && L.parseDate("2024-13-01") === null);
  t("diffDays 跨月与闰年", L.diffDays("2024-01-31", "2024-02-02") === 2 &&
    L.diffDays("2024-02-28", "2024-03-01") === 2 && L.diffDays("2023-02-28", "2023-03-01") === 1);
  t("addDays 跨月/闰年/跨年", L.addDays("2024-01-31", 1) === "2024-02-01" &&
    L.addDays("2024-02-28", 1) === "2024-02-29" && L.addDays("2023-02-28", 1) === "2023-03-01" &&
    L.addDays("2024-12-31", 1) === "2025-01-01");
}

/* ── applyCapture + 持久化 ── */
{
  const today = "2024-01-10";
  const raw = "甲|持续状态|乙|家庭|观察中\n丙|约定待办|无|工作|周五前";
  const led0 = { version: 1, items: [], updatedAt: "" };
  const led1 = L.applyCapture(led0, L.parseCapture(raw), { today });
  t("applyCapture id 从 L1 递增", led1.items.length === 2 && led1.items[0].id === "L1" && led1.items[1].id === "L2");
  t("applyCapture 不原地改输入", led0.items.length === 0 && led1.items[0].状态 === "active" && led1.items[0].createdAt === today);
  const led2 = L.applyCapture(led1, L.parseCapture("甲|持续状态|丙|其他|重复"), { today });
  t("applyCapture 去重 active 同事由+类型", led2.items.length === 2);
  const led3 = L.applyCapture(led2, L.parseCapture("甲|约定待办|无|无|不同类型可加"), { today });
  t("applyCapture 新条目继续递增编号", led3.items.length === 3 && led3.items[2].id === "L3");
  const closedLed = { version: 1, items: led1.items.map(it => Object.assign({}, it, {状态: "closed"})), updatedAt: "" };
  t("applyCapture 已关闭同事项可重新收录", L.applyCapture(closedLed, L.parseCapture("甲|持续状态"), { today }).items.length === 2);

  const scope = L.scopeKey("run1", "默认");
  t("scopeKey 前缀与格式", scope === "nd_rp_ledger_v1::run1::默认");
  L.save(scope, led1);
  const loaded = L.load(scope);
  t("save/load 往返", loaded.items.length === 2 && loaded.items[0].事由 === "甲" && loaded.items[1].现状 === "周五前");
  L.clear(scope);
  t("clear 后 load 空账本", L.load(scope).items.length === 0 && L.load(scope).version === 1);
}

/* ── applyJudge ── */
{
  const base = {
    version: 1, updatedAt: "",
    items: [
      {id: "L1", 事由: "照顾母亲", 类型: "持续状态", 牵扯: [], 标签: [], 现状: "住院中", 周期长度: null, 到期锚: "", 状态: "active", createdAt: "2024-01-01", updatedAt: "2024-01-01"},
      {id: "L2", 事由: "周六回访", 类型: "约定待办", 牵扯: [], 标签: [], 现状: "待定", 周期长度: null, 到期锚: "2024-01-13", 状态: "active", createdAt: "2024-01-01", updatedAt: "2024-01-01"},
      {id: "L3", 事由: "每周复诊", 类型: "周期", 牵扯: [], 标签: [], 现状: "已预约", 周期长度: 7, 到期锚: "2024-01-10", 状态: "active", createdAt: "2024-01-01", updatedAt: "2024-01-01"},
      {id: "L4", 事由: "无周期", 类型: "周期", 牵扯: [], 标签: [], 现状: "x", 周期长度: null, 到期锚: "2024-01-10", 状态: "active", createdAt: "2024-01-01", updatedAt: "2024-01-01"}
    ]
  };
  const today = "2024-01-11";
  const j = L.applyJudge(base, L.parseJudge("L1|已出院|维持\nL2||了结\nL3|续期|滚周期\nL4|x|滚周期"), today);
  t("applyJudge 维持改现状", j.items[0].现状 === "已出院" && j.items[0].状态 === "active");
  t("applyJudge 了结置 closed", j.items[1].状态 === "closed");
  t("applyJudge 滚周期到期锚 +7 天", j.items[2].到期锚 === "2024-01-17");
  t("applyJudge 无周期长度不动到期锚", j.items[3].到期锚 === "2024-01-10");
  t("applyJudge 不原地改输入", base.items[0].现状 === "住院中" && base.items[1].状态 === "active" && base.items[2].到期锚 === "2024-01-10");
  const none = L.applyJudge(j, {status: "none", changes: [], rejected: []}, today);
  t("applyJudge none 不变", JSON.stringify(none) === JSON.stringify(j));
  const noAnchor = { version: 1, items: [{id: "L1", 事由: "x", 类型: "周期", 牵扯: [], 标签: [], 现状: "", 周期长度: 7, 到期锚: "", 状态: "active", createdAt: today, updatedAt: today}], updatedAt: "" };
  t("applyJudge 无到期锚不动", L.applyJudge(noAnchor, L.parseJudge("L1|x|滚周期"), today).items[0].到期锚 === "");
}

/* ── activeItems / dueItems / ageDays / summarize ── */
{
  const led = {
    version: 1, updatedAt: "",
    items: [
      {id: "L1", 事由: "晚到期", 类型: "约定待办", 牵扯: [], 标签: [], 现状: "a", 周期长度: null, 到期锚: "2024-01-12", 状态: "active", createdAt: "2024-01-01", updatedAt: "2024-01-01"},
      {id: "L2", 事由: "早到期", 类型: "约定待办", 牵扯: [], 标签: [], 现状: "b", 周期长度: null, 到期锚: "2024-01-05", 状态: "active", createdAt: "2024-01-01", updatedAt: "2024-01-01"},
      {id: "L3", 事由: "边界到期", 类型: "约定待办", 牵扯: [], 标签: [], 现状: "c", 周期长度: null, 到期锚: "2024-01-17", 状态: "active", createdAt: "2024-01-01", updatedAt: "2024-01-01"},
      {id: "L4", 事由: "超窗", 类型: "约定待办", 牵扯: [], 标签: [], 现状: "d", 周期长度: null, 到期锚: "2024-02-01", 状态: "active", createdAt: "2024-01-01", updatedAt: "2024-01-01"},
      {id: "L5", 事由: "无锚", 类型: "持续状态", 牵扯: [], 标签: [], 现状: "e", 周期长度: null, 到期锚: "", 状态: "active", createdAt: "2024-01-01", updatedAt: "2024-01-01"},
      {id: "L6", 事由: "已了结", 类型: "约定待办", 牵扯: [], 标签: [], 现状: "f", 周期长度: null, 到期锚: "2024-01-06", 状态: "closed", createdAt: "2024-01-01", updatedAt: "2024-01-01"}
    ]
  };
  const today = "2024-01-10";
  const act = L.activeItems(led);
  t("activeItems 排除 closed", act.length === 5 && act.every(x => x.id !== "L6"));
  const due = L.dueItems(led, today, 7);
  t("dueItems 过滤窗口并含逾期、按到期升序", due.length === 3 &&
    due[0].id === "L2" && due[1].id === "L1" && due[2].id === "L3");
  t("dueItems 窄窗口只留逾期项", L.dueItems(led, today, 1).length === 1 && L.dueItems(led, today, 1)[0].id === "L2");
  t("ageDays 按 createdAt 计算", L.ageDays(led.items[0], "2024-01-11") === 10 && L.ageDays(null, today) === 0);
  const sum = L.summarize(led, today);
  t("summarize 格式含编号/类型/天数/到期/现状",
    sum.indexOf("[L1] 晚到期（约定待办；已过9天；到期2024-01-12）：a") >= 0 && sum.indexOf("已了结") < 0);
  const cut = L.summarize(led, today, 30);
  t("summarize 超长截断", cut.length <= 30 && cut.charAt(cut.length - 1) === "…");
  t("summarize 空账本返回空串", L.summarize({version: 1, items: [], updatedAt: ""}, today, 20) === "");
}

/* ── 损坏 JSON ── */
{
  const scope = L.scopeKey("runX", "损坏");
  localStorage.setItem(scope, "{bad json");
  let threw = false, loaded;
  try{ loaded = L.load(scope); }catch(e){ threw = true; }
  t("损坏 JSON load 不抛异常且返回空账本", !threw && loaded && loaded.version === 1 && Array.isArray(loaded.items) && loaded.items.length === 0);
  localStorage.setItem(scope, "[]");
  t("非对象账本 load 返回空账本", L.load(scope).items.length === 0);
}

console.log(`ledger: ${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
