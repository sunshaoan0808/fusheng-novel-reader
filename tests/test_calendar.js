/* RP_CALENDAR：历法/日期工具/卡片解析/日期锚/节日查询回归（纯 Node，假 localStorage）。 */
const store = {};
global.localStorage = {
  getItem: k => (k in store ? store[k] : null),
  setItem: (k, v) => { store[k] = String(v); },
  removeItem: k => { delete store[k]; }
};
const C = require("../www/rp/calendar.js");

let pass = 0, fail = 0;
const t = (n, ok) => { if(ok) pass++; else { fail++; console.log("FAIL:", n); } };
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);

/* ---------- defaultCalendar / normalizeCalendar ---------- */
const cal = C.defaultCalendar();
t("defaultCalendar 12 个月", cal.months.length === 12);
t("defaultCalendar 365 天", cal.months.reduce((s, m) => s + m.days, 0) === 365);
t("defaultCalendar 默认字段", cal.era === "" && cal.style === "numeric" && cal.yearStart === 1);
t("defaultCalendar 返回新对象", C.defaultCalendar() !== C.defaultCalendar());
t("normalizeCalendar 容错补全", (() => {
  const n = C.normalizeCalendar({era: "大燕", style: "classical", months: [{name: "正月", days: 30}]});
  return n.era === "大燕" && n.style === "classical" && n.months.length === 1 && n.months[0].days === 30 && n.yearStart === 1;
})());
t("normalizeCalendar null -> 默认", C.normalizeCalendar(null).months.length === 12);

/* ---------- parseEraWidget ---------- */
const eraRaw = `\`\`\`
<era_widget>
Era: 大燕
Style: classical
Month: 正月|31
Month: 二月|30
Month: 三月|31
Month: 四月|30
Month: 五月|31
Month: 六月|30
Month: 七月|31
Month: 八月|31
Month: 九月|30
Month: 十月|31
Month: 十一月|30
Month: 十二月|31
</era_widget>
\`\`\``;
const era = C.parseEraWidget(eraRaw);
t("parseEraWidget 正常", era && era.era === "大燕" && era.style === "classical" && era.months.length === 12);
t("parseEraWidget 月序保持", era && era.months[0].name === "正月" && era.months[11].name === "十二月");
t("parseEraWidget 自定义月长", era && era.months[5].days === 30 && era.months.reduce((s, m) => s + m.days, 0) === 366);
t("parseEraWidget 非法月长 0 -> null", C.parseEraWidget("<era_widget>\nEra: X\nStyle: numeric\nMonth: 正月|0\n</era_widget>") === null);
t("parseEraWidget 非法月长非数字 -> null", C.parseEraWidget("<era_widget>\nEra: X\nMonth: 正月|abc\n</era_widget>") === null);
t("parseEraWidget 无 Month -> null", C.parseEraWidget("<era_widget>\nEra: X\nStyle: numeric\n</era_widget>") === null);
t("parseEraWidget 无 widget -> null", C.parseEraWidget("普通文本") === null);
t("parseEraWidget 忽略空行与 Markdown 粗体", (() => {
  const w = C.parseEraWidget("<era_widget>\n\n**Era:** 云朝\n**Style:** numeric\n- Month: 一月|30\n</era_widget>");
  return w && w.era === "云朝" && w.months[0].days === 30;
})());

/* ---------- isValidDate：默认非闰年，二月固定 28 天 ---------- */
t("isValidDate 2月29日 默认非闰年 -> false", !C.isValidDate(cal, {year: 2024, month: 2, day: 29}));
t("isValidDate 2月30日 -> false", !C.isValidDate(cal, {year: 2024, month: 2, day: 30}));
t("isValidDate 2月28日 -> true", C.isValidDate(cal, {year: 2024, month: 2, day: 28}));
t("isValidDate 4月31日 -> false", !C.isValidDate(cal, {year: 2025, month: 4, day: 31}));
t("isValidDate 自定义二月30天", C.isValidDate(era, {year: 3, month: 2, day: 30}) && !C.isValidDate(era, {year: 3, month: 2, day: 31}));

/* ---------- parseDateString / formatDate ---------- */
t("parseDateString YYYY-MM-DD", eq(C.parseDateString(cal, "2025-05-20"), {year: 2025, month: 5, day: 20}));
t("parseDateString YYYY/M/D", eq(C.parseDateString(cal, "2025/5/2"), {year: 2025, month: 5, day: 2}));
t("parseDateString M月D日 fallbackYear", eq(C.parseDateString(cal, "5月20日", 2026), {year: 2026, month: 5, day: 20}));
t("parseDateString 非法日期 -> null", C.parseDateString(cal, "2025-02-29") === null && C.parseDateString(cal, "13月1日", 2025) === null && C.parseDateString(cal, "bad") === null);
t("formatDate numeric", C.formatDate(cal, {year: 2025, month: 5, day: 20}) === "2025年5月20日");
t("formatDate classical 含 era", (() => {
  const s = C.formatDate(era, {year: 3, month: 5, day: 20}, {style: "classical"});
  return s === "大燕三年五月二十日";
})());
t("formatDate classical 可关中文数字/era", C.formatDate(era, {year: 3, month: 5, day: 20}, {style: "classical", chinese: false, era: false}) === "3年五月20日");

/* ---------- addDays / diffDays / weekday / compareDays ---------- */
t("addDays 跨月", eq(C.addDays(cal, {year: 2025, month: 1, day: 31}, 1), {year: 2025, month: 2, day: 1}));
t("addDays 跨年", eq(C.addDays(cal, {year: 2025, month: 12, day: 31}, 1), {year: 2026, month: 1, day: 1}));
t("addDays 负天数跨年", eq(C.addDays(cal, {year: 2025, month: 1, day: 1}, -1), {year: 2024, month: 12, day: 31}));
t("addDays 负天数跨月", eq(C.addDays(cal, {year: 2025, month: 3, day: 1}, -2), {year: 2025, month: 2, day: 27}));
t("addDays 0 不变", eq(C.addDays(cal, {year: 2025, month: 6, day: 15}, 0), {year: 2025, month: 6, day: 15}));
t("addDays 自定义月长", eq(C.addDays(era, {year: 1, month: 1, day: 31}, 1), {year: 1, month: 2, day: 1}));
t("diffDays b 晚于 a 为正", C.diffDays(cal, {year: 2025, month: 1, day: 1}, {year: 2025, month: 1, day: 11}) === 10);
t("diffDays 跨年/负向", C.diffDays(cal, {year: 2025, month: 12, day: 31}, {year: 2026, month: 1, day: 2}) === 2 &&
  C.diffDays(cal, {year: 2026, month: 1, day: 2}, {year: 2025, month: 12, day: 31}) === -2);
t("diffDays 与 addDays 互逆", C.diffDays(cal, {year: 2025, month: 3, day: 1}, C.addDays(cal, {year: 2025, month: 3, day: 1}, 45)) === 45);
t("compareDays", C.compareDays({year: 2025, month: 1, day: 2}, {year: 2025, month: 1, day: 3}) === -1 &&
  C.compareDays({year: 2025, month: 1, day: 2}, {year: 2025, month: 1, day: 2}) === 0 &&
  C.compareDays({year: 2026, month: 1, day: 1}, {year: 2025, month: 12, day: 31}) === 1);
t("weekday 周期 7", (() => {
  const seen = [];
  let d = {year: 2025, month: 1, day: 5}; // 星期日
  if(C.weekday(d) !== 0) return false;
  for(let i = 0; i < 7; i++){
    const w = C.weekday(d);
    if(w < 0 || w > 6) return false;
    seen.push(w);
    d = C.addDays(cal, d, 1);
  }
  return new Set(seen).size === 7 && C.weekday({year: 2025, month: 1, day: 12}) === C.weekday({year: 2025, month: 1, day: 5});
})());

/* ---------- parseAlmanacWidget / parseCalendarResponse ---------- */
const almRaw = `<almanac_widget>
Item: 元旦|festival|1|1|0|正月初一|新年
Item: 母亲生日|birthday|3|6|10|三月初六|记得备礼
Item: 坏类型|holiday|5|1|0|五月初一|非法
Item: 缺字段|festival|5|1
Item: 自定义日|custom|12|31|0|腊月三十|守岁
</almanac_widget>`;
const alms = C.parseAlmanacWidget(almRaw);
t("parseAlmanacWidget 正常 3 条", alms.length === 3 && Array.isArray(alms));
t("parseAlmanacWidget 字段", alms[0].name === "元旦" && alms[0].type === "festival" && alms[0].month === 1 &&
  alms[0].day === 1 && alms[0].days === 0 && alms[0].displayDate === "正月初一" && alms[0].note === "新年");
t("parseAlmanacWidget 跳过非法 type 与缺字段", alms.every(x => x.type !== "holiday" && x.name !== "缺字段"));
t("parseAlmanacWidget invalid 计数", alms.invalid === 2 && alms.items === alms);
t("parseAlmanacWidget 无 widget -> 空", C.parseAlmanacWidget("hello").length === 0 && C.parseAlmanacWidget("hello").invalid === 0);
const bothRaw = eraRaw + "\n" + almRaw;
const parsedEraResp = C.parseCalendarResponse(eraRaw);
t("parseCalendarResponse era", parsedEraResp && parsedEraResp.calendar && parsedEraResp.calendar.era === "大燕" && parsedEraResp.almanacs === null);
const parsedAlmResp = C.parseCalendarResponse(almRaw);
t("parseCalendarResponse almanac", parsedAlmResp && parsedAlmResp.calendar === null && parsedAlmResp.almanacs.length === 3);
const parsedBoth = C.parseCalendarResponse(bothRaw);
t("parseCalendarResponse 两者", parsedBoth && parsedBoth.calendar && parsedBoth.almanacs && parsedBoth.almanacs.length === 3);
t("parseCalendarResponse 无 widget -> null", C.parseCalendarResponse("没有卡片") === null);

/* ---------- upcomingAlmanacs / almanacOn ---------- */
const events = C.parseAlmanacWidget(`<almanac_widget>
Item: 元旦|festival|1|2|0|1月2日|
Item: 小年|festival|2|1|0|2月1日|
Item: 除夕|festival|12|31|0|12月31日|
Item: 远节日|festival|8|1|0|8月1日|
</almanac_widget>`);
const anchor = {year: 2025, month: 12, day: 30};
const up = C.upcomingAlmanacs(cal, events, anchor, 5);
t("upcomingAlmanacs 跨年且含当天", up.length === 2 && up[0].name === "除夕" && up[0].days === 1 &&
  up[1].name === "元旦" && up[1].days === 3);
t("upcomingAlmanacs 按天排序", up[0].days <= up[1].days);
t("upcomingAlmanacs withinDays 过滤", C.upcomingAlmanacs(cal, events, anchor, 2).length === 1);
t("upcomingAlmanacs anchor 当天 diff=0", (() => {
  const on = C.upcomingAlmanacs(cal, events, {year: 2025, month: 12, day: 31}, 0);
  return on.length === 1 && on[0].name === "除夕" && on[0].days === 0;
})());
t("upcomingAlmanacs 非法 anchor -> []", C.upcomingAlmanacs(cal, events, null, 5).length === 0);
t("almanacOn 精确命中", (() => {
  const on = C.almanacOn(cal, events, {year: 2025, month: 1, day: 2});
  return on.length === 1 && on[0].name === "元旦";
})());
t("almanacOn 无命中 -> []", C.almanacOn(cal, events, {year: 2025, month: 3, day: 3}).length === 0);

/* ---------- 存储 / 日期锚 ---------- */
const scope = C.scopeKey("run1", "黛玉");
t("scopeKey 前缀", scope === "nd_rp_calendar_v1::run1::黛玉");
t("setAnchor/getAnchor", (() => {
  C.setAnchor(scope, {year: 2025, month: 12, day: 30});
  return eq(C.getAnchor(scope), {year: 2025, month: 12, day: 30});
})());
t("advanceAnchor 跨年并落盘", (() => {
  const next = C.advanceAnchor(scope, 3);
  return eq(next, {year: 2026, month: 1, day: 2}) && eq(C.getAnchor(scope), {year: 2026, month: 1, day: 2});
})());
t("advanceAnchor 负天数", eq(C.advanceAnchor(scope, -3), {year: 2025, month: 12, day: 30}));
t("save/load 往返", (() => {
  const s2 = C.scopeKey("run2", "宝玉");
  C.save(s2, {calendar: era, anchor: {year: 2, month: 2, day: 30}, almanacs: alms, updatedAt: "2025-01-01T00:00:00.000Z"});
  const ld = C.load(s2);
  return ld.calendar.era === "大燕" && ld.calendar.months[1].days === 30 &&
    eq(ld.anchor, {year: 2, month: 2, day: 30}) && ld.almanacs.length === 3 &&
    ld.updatedAt === "2025-01-01T00:00:00.000Z";
})());
t("clear 后回到默认", (() => {
  const s3 = C.scopeKey("run3", "宝钗");
  C.setAnchor(s3, {year: 2025, month: 1, day: 1});
  C.clear(s3);
  const ld = C.load(s3);
  return ld.anchor === null && ld.calendar.months.length === 12 && ld.almanacs.length === 0 && ld.updatedAt === "";
})());
t("损坏 JSON load 不抛且返回默认", (() => {
  const bad = C.scopeKey("bad", "x");
  store[bad] = "{broken json";
  let ld = null;
  try { ld = C.load(bad); } catch(e) { return false; }
  return ld && ld.calendar.months.length === 12 && ld.calendar.months.reduce((s, m) => s + m.days, 0) === 365 &&
    ld.anchor === null && Array.isArray(ld.almanacs) && ld.almanacs.length === 0 && ld.updatedAt === "";
})());
t("无 anchor advanceAnchor -> null", C.advanceAnchor(C.scopeKey("empty", "x"), 1) === null);
t("全局导出 RP_CALENDAR", globalThis.RP_CALENDAR && globalThis.RP_CALENDAR === C);

/* ---------- injectionText ---------- */
t("injectionText 无 anchor -> 空串", C.injectionText(cal, null, events, 7) === "" && C.injectionText(cal, undefined, events, 7) === "");
t("injectionText 含日期/星期/纪年/节日", (() => {
  const txt = C.injectionText(era, {year: 3, month: 5, day: 20}, alms, 365);
  return txt.indexOf("【当前日期】") >= 0 && txt.indexOf("大燕") >= 0 && txt.indexOf("星期") >= 0 &&
    txt.indexOf("【临近节日】") >= 0 && txt.indexOf("元旦") >= 0;
})());
t("injectionText 最多 5 条节日", (() => {
  const many = C.parseAlmanacWidget(`<almanac_widget>
Item: A|festival|1|2|0|1月2日|
Item: B|festival|1|3|0|1月3日|
Item: C|festival|1|4|0|1月4日|
Item: D|festival|1|5|0|1月5日|
Item: E|festival|1|6|0|1月6日|
Item: F|festival|1|7|0|1月7日|
</almanac_widget>`);
  const txt = C.injectionText(cal, {year: 2025, month: 1, day: 1}, many, 30);
  return (txt.match(/^- /gm) || []).length === 5 && txt.indexOf("F（") < 0;
})());
t("injectionText 无节日时仍给当前日期", (() => {
  const txt = C.injectionText(cal, {year: 2025, month: 1, day: 1}, [], 7);
  return txt.indexOf("【当前日期】2025年1月1日") >= 0 && txt.indexOf("星期三") >= 0;
})());

console.log(`calendar: ${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
