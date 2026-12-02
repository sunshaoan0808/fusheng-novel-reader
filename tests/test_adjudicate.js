/* RP_ADJUDICATE 状态裁定层验收：一句话拉满必须被堵死（2026-12-02 一期） */
let pass = 0, fail = 0;
const t = (n, c) => { c ? pass++ : (fail++, console.log("FAIL:", n)); };
const A = require("../www/rp/adjudicate.js");

/* 阶段表 */
t("阶段边界", A.stageName(0) === "疏远" && A.stageName(19) === "疏远" && A.stageName(20) === "平淡"
  && A.stageName(40) === "友善" && A.stageName(60) === "亲近" && A.stageName(80) === "倾心" && A.stageName(100) === "倾心");

/* 文本通道：单轮封顶 ±5 */
{
  const led = A.createLedger();
  const r = led.propose({ name: "甲", current: 0, delta: 40, source: "text" });
  t("文本 +40 封顶 +5", r.delta === 5 && r.value === 5 && r.crossed === false);
  const r2 = led.propose({ name: "甲", current: 50, delta: -40, source: "text" });
  t("文本 -40 封顶 -5", r2.delta === -5 && r2.value === 45);
}

/* 文本通道：阶段门 + 待释放攒够越阶 */
{
  const led = A.createLedger();
  let r = led.propose({ name: "乙", current: 19, delta: 5, source: "text" });
  t("顶到阶段门不动、溢出入账", r.delta === 0 && r.value === 19 && r.banked === 5 && led.banked("乙") === 5);
  r = led.propose({ name: "乙", current: 19, delta: 5, source: "text" });
  t("再攒 5 点入账共 10", r.delta === 0 && led.banked("乙") === 10);
  r = led.propose({ name: "乙", current: 19, delta: 3, source: "text" });
  t("攒够 8 后正向提议越一阶", r.delta === 3 && r.value === 22 && r.crossed === true && r.usedBank === true && led.banked("乙") === 2);
}

/* 文本通道：负向不跌破阶段下限 */
{
  const led = A.createLedger();
  let r = led.propose({ name: "丙", current: 25, delta: -5, source: "text" });
  t("阶段内下跌到下限", r.delta === -5 && r.value === 20);
  r = led.propose({ name: "丙", current: 20, delta: -5, source: "text" });
  t("下限处纹丝不动（不降阶）", r.delta === 0 && r.value === 20);
}

/* 事件通道：封顶 ±15、无里程碑不越阶、里程碑越一阶（升/降） */
{
  const led = A.createLedger();
  let r = led.propose({ name: "丁", current: 0, delta: 45, source: "event" });
  t("事件 +45 封顶 +15", r.delta === 15 && r.value === 15);
  r = led.propose({ name: "丁", current: 15, delta: 15, source: "event" });
  t("事件无里程碑顶门入账", r.delta === 4 && r.value === 19 && r.banked === 11);
  r = led.propose({ name: "丁", current: 30, delta: 15, source: "event", milestone: true });
  t("里程碑升越一阶", r.delta === 15 && r.value === 45 && r.crossed === true);
  r = led.propose({ name: "丁", current: 45, delta: -15, source: "event", milestone: true });
  t("里程碑降越一阶", r.delta === -15 && r.value === 30 && r.crossed === true);
  r = led.propose({ name: "丁", current: 95, delta: 15, source: "event", milestone: true });
  t("里程碑在顶阶只到 100", r.delta === 5 && r.value === 100);
}

/* sanitizeZone：绝对值转增量、多键合并、非好感键忽略 */
{
  const vals = { "贾母": 0, "林黛玉": 10 };
  const led = A.createLedger();
  const z = A.sanitizeZone({ "贾母好感": "40", "地点": "潇湘馆" },
    { favorOf: n => vals[n] || 0, ledger: led });
  t("设定 40 被裁定为 +5 增量", z["贾母好感"] === "+5" && Object.keys(z).length === 1);
  const z2 = A.sanitizeZone({ "好感": "+3", "好感度": "+4" },
    { defaultTarget: "林黛玉", favorOf: n => vals[n] || 0, ledger: led });
  t("同人多键合并后封顶", z2["林黛玉好感"] === "+5" && Object.keys(z2).length === 1);
  const z3 = A.sanitizeZone({ "好感": "-9" },
    { defaultTarget: "林黛玉", favorOf: n => vals[n] || 0, ledger: led });
  t("负增量封顶 -5 且阶段下限保护", z3["林黛玉好感"] === "-5");
  const z4 = A.sanitizeZone({ "好感": "+0" },
    { defaultTarget: "林黛玉", favorOf: n => vals[n] || 0, ledger: led });
  t("零增量不产出键", Object.keys(z4).length === 0);
  const z5 = A.sanitizeZone(null, { favorOf: () => 0, ledger: led });
  t("空 zone 安全", Object.keys(z5).length === 0);
}

/* 账本快照/恢复 */
{
  const led = A.createLedger();
  led.propose({ name: "戊", current: 19, delta: 5, source: "text" });
  const snap = led.snapshot();
  const led2 = A.createLedger();
  led2.restore(snap);
  t("账本快照可恢复", led2.banked("戊") === 5);
}

console.log("adjudicate:", pass + " pass,", fail + " fail");
process.exit(fail ? 1 : 0);
