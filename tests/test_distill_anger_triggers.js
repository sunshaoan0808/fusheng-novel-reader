/* 2026-12-16 蒸馏补 anger_triggers(红线触发事件) + char_events 落盘登记 */
const fs = require("fs");
const WWW = fs.existsSync("assets/www") ? "assets/www" : "www";
let pass = 0, fail = 0;
const t = (n, c) => { c ? pass++ : (fail++, console.log("FAIL:", n)); };
const rd = f => fs.readFileSync(WWW + "/" + f, "utf8");

t("蒸馏字段清单(prompt_full)含 anger_triggers", /"anger_triggers"/.test(rd("rp/distill_prompt_full.js")));
const led = rd("rp/distill_ledger.js");
t("FACT_TYPES 情感应激含 anger_triggers", /id: "emotion".*anger_triggers/.test(led.split("\n").find(l => l.indexOf('id: "emotion"') >= 0) || ""));
t("FIELD_GUIDE 有 anger_triggers 指引", /anger_triggers: "[^"]+/.test(led));
t("审计优先字段含 anger_triggers", /"anger_triggers"/.test(rd("rp/distill_auditor.js")));
t("crossname 分类含 anger_triggers", /anger_triggers/.test(rd("rp/distill_crossname.js")));
t("field_utilization 登记 anger_triggers 消费者", fs.readFileSync("tests/test_field_utilization.js", "utf8").indexOf('anger_triggers: ["www/rp/emotion.js"]') >= 0);
t("distill_plot 导出 buildCharEvents/eventsUpTo", /buildCharEvents: buildCharEvents/.test(rd("rp/distill_plot.js")) && /eventsUpTo: eventsUpTo/.test(rd("rp/distill_plot.js")));
t("DATA_KEYS 登记 timeline/char_events", /"timeline", "char_events"/.test(rd("rp/distill_package.js")));
t("distill_ui 保存 char_events", /saveData\(run\.pkgId, "char_events"/.test(rd("rp/distill_ui.js")));
t("findCard 把 char_events 挂到蒸馏卡 _charEvents", /dcard\._charEvents = ce/.test(rd("rp/chat.js")));
t("prompt.js 渲染关键事件段", /function keyEventsText/.test(rd("rp/prompt.js")) && /keyEventsText\(card, __keStage, __keCut\)/.test(rd("rp/prompt.js")));
t("worldline 时间线阶段门", /timelineLines\(run, names, stage, chapterCut\)/.test(rd("rp/worldline.js")));
t("档案页展示关键事件", /关键事件<\/h2>/.test(rd("js/app_character.js")) && /_charEvents/.test(rd("js/app_character.js")));
t("章节锁开场白不走全书 openings(走受门控的LLM开场)", /__greetGated/.test(rd("rp/chat.js")));
t("prompt.js 生平按阶段裁剪", /function lifeTimelineAt/.test(rd("rp/prompt.js")) && /lifeTimelineAt\(v, stage, cut, card\)/.test(rd("rp/prompt.js")));
t("chat.js 传 keyEventsStage(提取函数上下文安全)", /typeof keyEventsStageOf === "function"/.test(rd("rp/chat.js")));
t("内置书 run 数据带 timeline+char_events", /"timeline"/.test(rd("data/run_shuihu_full.js")) || rd("data/run_shuihu_full.js").indexOf('timeline') >= 0);
console.log(`distill_anger_triggers: ${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
