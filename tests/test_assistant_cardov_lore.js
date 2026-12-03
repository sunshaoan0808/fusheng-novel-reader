/* 小助手能力补缺 (2026-12-04): 世界书改/删工具 + 原著卡字段覆盖层
 * - edit/delete_lorebook_entry 走 getLore/saveLore 同一数据路径, 改动单+撤销
 * - edit_card_field 对原著卡走 RP_CARDOVERRIDE (nd_card_override_<runId>),
 *   findCard 出口合并消费, 原始卡对象零改动, 撤销还原
 * 用法: node tests/test_assistant_cardov_lore.js */
const fs = require("fs"), vm = require("vm");
const WWW = fs.existsSync("assets/www") ? "assets/www" : "www";

const lsData = {};
const localStorage = {
  getItem: k => (k in lsData ? lsData[k] : null),
  setItem: (k, v) => { lsData[k] = String(v); },
  removeItem: k => { delete lsData[k]; },
};
let loreStore = [
  {title: "老槐树规矩", keys: ["老槐树"], content: "槐树下不许大声说话"},
  {title: "圆坑禁忌", keys: ["圆坑"], content: "圆坑边不许久留"},
];
let customStore = [{name: "阿青", fields: {core_identity: "渔家女"}}];
/* 原著卡底本: 断言覆盖全程不被改动 */
const BASE_CARD = {name: "林冲", fields: {core_identity: "八十万禁军教头", ooc_redline: "旧红线：不可轻易饶恕高俅"}};
const DATA = {
  index: [{run_id: "r1", novel: "旧梦怪诞", characters: ["林远"], has_worldcard: true}],
  runs: {r1: {run_id: "r1", novel: "旧梦怪诞", n_chunks: 3, characters: ["林远"],
    worldbook: [{category: "geography", title: "村庄地理", trigger_keywords: ["老槐树"], rules: ["村口有老槐树"]}],
    relations: [], arcs: [], openings: {}}},
};
const ctx = {
  console, localStorage, setTimeout, clearTimeout,
  window: null,
  __DATA__: DATA,
  getWorldcard: () => null,
  getRpCfg: () => ({}), saveRpCfg: () => {},
  getLore: () => loreStore, saveLore: (r, arr) => { loreStore = arr; },
  RP_WRITER: {CARD_FIELDS: ["core_identity", "core_traits", "ooc_redline"],
    findCustom: (n) => customStore.find(c => c.name === n) || null,
    quickFinish: (name) => name,
    getCustomChars: () => customStore, saveCustomChars: (l) => { customStore = l; }},
  RP_PLOTRUN: {listStages: () => [], load: () => null},
  RP_DIRECTOR: {STYLES: {}},
};
ctx.window = ctx; ctx.globalThis = ctx;
vm.createContext(ctx);
vm.runInContext(fs.readFileSync(WWW + "/rp/cardoverride.js", "utf8"), ctx, {filename: "cardoverride.js"});
const CO = ctx.RP_CARDOVERRIDE;
/* findCard 桩: 复刻 chat.js 的合并出口 (真实集成由 e2e 验) */
ctx.RP = {findCard: (r, name) => name === "林冲" ? CO.apply(r, BASE_CARD) : null};
vm.runInContext(fs.readFileSync(WWW + "/rp/assistant.js", "utf8"), ctx, {filename: "assistant.js"});
const A = ctx.ASSISTANT;

let pass = 0, fail = 0;
const t = (n, c) => { c ? pass++ : (fail++, console.log("FAIL:", n)); };
let script = [];
const callChat = async (cfg, msgs) => script.shift() || "（脚本用完）";
const CFG = {key: "sk-test", base: "https://llm.test/v1", model: "m"};
const CTX = {runId: "r1", charName: "林远"};

(async () => {
  /* ---- 覆盖层模块本身 ---- */
  t("无覆盖时 apply 原样返回同一引用", CO.apply("r1", BASE_CARD) === BASE_CARD);
  CO.setField("r1", "林冲", "ooc_redline", "新红线");
  const merged = CO.apply("r1", BASE_CARD);
  t("有覆盖返回克隆且字段合并", merged !== BASE_CARD && merged.fields.ooc_redline === "新红线" && merged.fields.core_identity === "八十万禁军教头");
  t("底本零改动", BASE_CARD.fields.ooc_redline === "旧红线：不可轻易饶恕高俅" && !BASE_CARD.fieldOverrides);
  t("克隆挂 fieldOverrides", !!merged.fieldOverrides && merged.fieldOverrides.ooc_redline === "新红线");
  t("覆盖按 run 隔离", CO.apply("rX", BASE_CARD) === BASE_CARD);
  CO.clearField("r1", "林冲", "ooc_redline");
  t("clearField 后回到无覆盖", CO.apply("r1", BASE_CARD) === BASE_CARD && !lsData["nd_card_override_r1"].includes("ooc_redline"));

  /* ---- 世界书改: 改动单 → 执行 → 落盘 → 撤销 ---- */
  A.clearHistory();
  let r = await A.chat("把老槐树规矩的内容改一下", CFG, callChat, CTX, {});
  script = ['<tool>{"name":"search_worldbook","args":{"keyword":"老槐树"}}</tool>',
    '<tool>{"name":"edit_lorebook_entry","args":{"entry":"老槐树规矩","content":"槐树下不许点灯 REV"}}</tool>'];
  r = await A.chat("把老槐树规矩的内容改一下", CFG, callChat, CTX, {});
  t("改条目出改动单", !!r.pending && r.pending.name === "edit_lorebook_entry");
  t("diff 带旧内容与新内容", !!r.pending && r.pending.diffs.some(d => d.from.indexOf("不许大声说话") >= 0) && r.pending.diffs.some(d => d.to.indexOf("REV") >= 0));
  t("未确认不落盘", loreStore[0].content === "槐树下不许大声说话");
  script = ["改好了。"];
  r = await A.execPending(CFG, callChat, CTX, {});
  t("确认后落盘", loreStore[0].content === "槐树下不许点灯 REV");
  t("复核行确认", A.getHistory().some(m => /复核：已回读确认/.test(m.content || "")));
  const lbl1 = A.undoLast();
  t("撤销还原条目", !!lbl1 && loreStore[0].content === "槐树下不许大声说话");

  /* ---- 世界书改标题+触发词: 双拼写都写 (normalize 读侧兼容) ---- */
  const msg = A._tools.edit_lorebook_entry.run({entry: "2", title: "圆坑新规", keys: ["圆坑", "深坑"]}, CTX);
  t("按序号定位并改名", loreStore[1].title === "圆坑新规" && loreStore[1].name === "圆坑新规");
  t("触发词双拼写", Array.isArray(loreStore[1].keys) && loreStore[1].key === loreStore[1].keys && loreStore[1].keys.length === 2);
  t("回话报已更新", /已更新/.test(msg));

  /* ---- 世界书删: 改动单 → 执行 → 撤销 ---- */
  A.clearHistory();
  script = ['<tool>{"name":"search_worldbook","args":{"keyword":"圆坑"}}</tool>',
    '<tool>{"name":"delete_lorebook_entry","args":{"entry":"圆坑新规"}}</tool>'];
  r = await A.chat("把圆坑那条删了", CFG, callChat, CTX, {});
  t("删条目出改动单", !!r.pending && r.pending.name === "delete_lorebook_entry");
  script = ["删好了。"];
  r = await A.execPending(CFG, callChat, CTX, {});
  t("确认后删除", loreStore.length === 1 && loreStore[0].title === "老槐树规矩");
  A.undoLast();
  t("撤销恢复被删条目", loreStore.length === 2 && loreStore[1].title === "圆坑新规");

  /* ---- 蒸馏条目改/删: 如实拒绝, 不动数据 ---- */
  const m1 = A._tools.edit_lorebook_entry.run({entry: "村庄地理", content: "x"}, CTX);
  t("蒸馏条目改不了且说清", /蒸馏条目/.test(m1) && /改不了/.test(m1));
  const m2 = A._tools.delete_lorebook_entry.run({entry: "村庄地理"}, CTX);
  t("蒸馏条目删不了且说清", /蒸馏条目/.test(m2) && /删不了/.test(m2));
  const m3 = A._tools.edit_lorebook_entry.run({entry: "不存在的条目", content: "x"}, CTX);
  t("找不到时列出现有自建条目", /自建世界书里没有/.test(m3) && m3.indexOf("老槐树规矩") >= 0);
  t("拒绝后数据未动", loreStore.length === 2);

  /* ---- 原著卡改字段: 改动单 → 覆盖层 → findCard 生效 → 撤销 ---- */
  A.clearHistory();
  script = ['<tool>{"name":"get_character","args":{"name":"林冲"}}</tool>',
    '<tool>{"name":"edit_card_field","args":{"name":"林冲","field":"ooc_redline","value":"新红线REV：绝不向高俅低头"}}</tool>'];
  r = await A.chat("给林冲补一条红线", CFG, callChat, CTX, {});
  t("原著卡改字段出改动单", !!r.pending && r.pending.name === "edit_card_field");
  t("diff from 是原著旧值", !!r.pending && r.pending.diffs[0].from.indexOf("旧红线") >= 0);
  t("未确认不落覆盖", (lsData["nd_card_override_r1"] || "").indexOf("新红线REV") < 0);
  script = ["补好了。"];
  r = await A.execPending(CFG, callChat, CTX, {});
  t("覆盖层落盘", (lsData["nd_card_override_r1"] || "").indexOf("新红线REV") >= 0);
  t("findCard 读到新值 (消费)", ctx.RP.findCard("r1", "林冲").fields.ooc_redline === "新红线REV：绝不向高俅低头");
  t("原著底本仍是旧值 (零污染)", BASE_CARD.fields.ooc_redline.indexOf("旧红线") === 0);
  t("复核行确认覆盖生效", A.getHistory().some(m => /复核：已回读确认（本地覆盖生效）/.test(m.content || "")));
  const gc = A._tools.get_character.run({name: "林冲"}, CTX);
  t("get_character 标注本地改过", gc.indexOf("ooc_redline") >= 0 && /本地改过/.test(gc) && gc.indexOf("新红线REV") >= 0);
  A.undoLast();
  t("撤销后覆盖清除、回到原著值", ctx.RP.findCard("r1", "林冲").fields.ooc_redline.indexOf("旧红线") === 0
    && !((JSON.parse(lsData["nd_card_override_r1"] || "{}").fields || {})["林冲"]));

  /* ---- 自创卡路径不变 ---- */
  A.clearHistory();
  script = ['<tool>{"name":"get_character","args":{"name":"阿青"}}</tool>',
    '<tool>{"name":"edit_card_field","args":{"name":"阿青","field":"core_identity","value":"海商之女"}}</tool>'];
  r = await A.chat("改阿青的身份", CFG, callChat, CTX, {});
  script = ["改好了。"];
  r = await A.execPending(CFG, callChat, CTX, {});
  t("自创卡仍直改本体", customStore[0].fields.core_identity === "海商之女"
    && !((JSON.parse(lsData["nd_card_override_r1"] || "{}").fields || {})["阿青"]));
  A.undoLast();
  t("自创卡撤销恢复", customStore[0].fields.core_identity === "渔家女");

  console.log(fail ? ("CARDOV/LORE FAIL x" + fail + " (pass " + pass + ")") : ("CARDOV/LORE ALL PASS (" + pass + ")"));
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
