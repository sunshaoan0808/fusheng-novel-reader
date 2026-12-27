/* 小助手命令层三期 B1（备份域）回归 (2026-12-09)
 * 覆盖：backup_overview 盘点（包数/名单/收录数/配置只报有无）；
 * export_package 走 DISTILL_PACKAGE.exportPackage 真组装（体量/计数回执、
 * 指定方式与报错）。DISTILL_PACKAGE 打桩，exportPackage 形状仿真实实现。
 * 运行：node tests/test_commands_phase3b.js
 */
const fs = require("fs");
const vm = require("vm");
const WWW = fs.existsSync("assets/www") ? "assets/www" : "www";
const rp = f => fs.readFileSync(WWW + "/rp/" + f, "utf8");

let pass = 0, fail = 0;
const t = (name, cond) => { cond ? pass++ : (fail++, console.log("FAIL:", name)); };

const store = {};
const localStorage = {
  getItem: k => (k in store ? store[k] : null),
  setItem: (k, v) => { store[k] = String(v); },
  removeItem: k => { delete store[k]; },
  key: i => Object.keys(store)[i] || null,
  get length(){ return Object.keys(store).length; },
};
function mkEl(){
  return {innerHTML: "", textContent: "", value: "",
    style: {setProperty(){}, removeProperty(){}, getPropertyValue(){ return ""; }}, dataset: {},
    classList: {add(){}, remove(){}, toggle(){}, contains(){ return false; }},
    querySelector(){ return null; }, querySelectorAll(){ return []; },
    addEventListener(){}, removeEventListener(){}, appendChild(){}, remove(){},
    setAttribute(){}, getAttribute(){ return null; }, closest(){ return null; },
    scrollTo(){}, focus(){}};
}
const els = {};
const document = {
  body: mkEl(), head: mkEl(), documentElement: mkEl(),
  getElementById: id => els[id] || (els[id] = mkEl()),
  querySelector: sel => { const m = String(sel).match(/^#([\w-]+)$/); return m ? (els[m[1]] || (els[m[1]] = mkEl())) : null; },
  querySelectorAll: () => [],
  createElement: () => mkEl(),
  addEventListener(){}, removeEventListener(){},
};
const ctx = {
  localStorage, document,
  console: {log(){}, warn(){}, error(){}, info(){}},
  alert(){}, confirm(){ return true; }, prompt(){ return null; },
  setTimeout: () => 0, clearTimeout(){}, setInterval: () => 0, clearInterval(){},
  requestAnimationFrame: () => 0,
  fetch: () => Promise.reject(new Error("no net")),
  navigator: {userAgent: "node"},
  addEventListener(){}, scrollTo(){},
  Date, Math, JSON, RegExp, Object, Array, String, Number, Boolean,
  parseInt, parseFloat, Promise, Map, Set, Error,
};
ctx.window = ctx; ctx.globalThis = ctx; ctx.self = ctx;
vm.createContext(ctx);
ctx.RP_LAZY = { ensureGroup: () => Promise.resolve(), groupReady: () => true };

/* ---------- B2：行囊/任务域 ----------
 * RP_BAGQ 载入真实 bagquest.js（桩环境只依赖 localStorage/console）：
 * 真实现按 chatHistKey 分桶、addQuest/setQuestDone/delItem 真改状态并落盘。
 * 当前聊天上下文同 phase1 桩口径：CHAT + chatHistKey()。 */
ctx.CHAT = {mode: "single", runId: "r1", name: "林黛玉", members: []};
ctx.chatHistKey = () => "nd_chat_" + ctx.CHAT.runId + "_" + ctx.CHAT.name;
vm.runInContext(rp("bagquest.js"), ctx, {filename: "bagquest.js"});
const BQ = ctx.RP_BAGQ;
const bqKey = () => ctx.chatHistKey();
const bqBucket = k => { try{ return JSON.parse(store["nd_bagq_v1"] || "{}")[k] || {bag: [], quests: []}; }catch(e){ return {bag: [], quests: []}; } };

const PKGS = {
  pkg_honglou: {id: "pkg_honglou", novel: "红楼梦测试", created: 1,
    characters: [{name: "林黛玉", aliases: [], importance: 9, count: 10},
                 {name: "薛宝钗", aliases: [], importance: 7, count: 5}],
    distillModes: {林黛玉: "full", 薛宝钗: "batch"}},
  pkg_shuihu: {id: "pkg_shuihu", novel: "水浒测试", created: 2,
    characters: [{name: "鲁智深", aliases: [], importance: 8, count: 8}],
    distillModes: {鲁智深: "full"}},
};
let exportCalls = [];
ctx.DISTILL_PACKAGE = {
  listPackages: () => Object.keys(PKGS).map(id => ({id: id, novel: PKGS[id].novel, created: PKGS[id].created})),
  getPackage: id => PKGS[id] || null,
  updatePackage: p => { PKGS[p.id] = p; },
  getCharacterCard: (pkgId, name) => (PKGS[pkgId] && PKGS[pkgId].characters.some(c => c.name === name))
    ? {name: name, _distill: {core_identity: name + "的身份"}} : null,
  listCharacterCards: pkgId => (PKGS[pkgId] ? PKGS[pkgId].characters.map(c =>
    ({name: c.name, hasCard: true})) : []),
  exportPackage: id => {
    exportCalls.push(id);
    const p = PKGS[id]; if(!p) return null;
    const chars = {};
    p.characters.forEach(c => { chars[c.name] = ctx.DISTILL_PACKAGE.getCharacterCard(id, c.name); });
    return {app: "fusheng", version: 1, pkg: {id: p.id, novel: p.novel}, characters: chars};
  },
};

/* ---------- B3：世界数值域 ----------
 * RP_WORLDSIM 载入真实 worldsim.js（桩环境只依赖 localStorage/console/Math/Date）：
 * 真实现按 nd_worldsim_<chatId> 落盘，setWeather/adjustTime 真改状态。
 * 当前聊天上下文同 B2 口径：CHAT + chatHistKey()。 */
vm.runInContext(rp("worldsim.js"), ctx, {filename: "worldsim.js"});
const WS = ctx.RP_WORLDSIM;
const wsKey = () => ctx.chatHistKey();
const wsState = k => { try{ return JSON.parse(store[WS.keyOf(k)] || "null"); }catch(e){ return null; } };
const wsWeatherName = id => (WS.WEATHER.filter(w => w.id === id)[0] || {}).name || String(id);
const fmtMin = st => String(Math.floor(st.min / 60)).padStart(2, "0") + ":" + String(st.min % 60).padStart(2, "0");

["theme.js", "classics.js", "commands.js", "assistant.js"]
  .forEach(f => vm.runInContext(rp(f), ctx, {filename: f}));

const CMD = ctx.RP_COMMANDS;
const ASST = ctx.ASSISTANT;
async function callA(id, args){
  const c = CMD.get(id);
  if(!c) throw new Error("命令不存在: " + id);
  return await c.run(args || {}, {});
}

(async () => {
  t("注册表含 backup_overview/export_package",
    !!CMD.get("backup_overview") && !!CMD.get("export_package"));
  t("backup_overview 只读", CMD.get("backup_overview").ro === 1);
  t("export_package 写命令有 summary",
    !CMD.get("export_package").ro && typeof CMD.get("export_package").summary === "function");
  t("工具总数 46 旧 + 11 一期 + 6 二期 + 15 三期(含 B3) = 81", Object.keys(ASST._tools).length === 81);

  let out = await callA("backup_overview");
  t("overview 报包数", typeof out === "string" && out.indexOf("剧本包：2 个") >= 0);
  t("overview 列书名与人数", out.indexOf("红楼梦测试") >= 0 && out.indexOf("2 位角色") >= 0);
  t("overview 报收录数", out.indexOf("经典收录：0 位") >= 0);
  t("overview 配置只报有无", out.indexOf("未配 Key") >= 0);
  t("overview 不回显 Key 明文", out.indexOf("nd_api_cfg") < 0);

  out = await callA("export_package", {novel: "红楼"});
  t("export 按 novel 命中", typeof out === "string" && out.indexOf("红楼梦测试") >= 0);
  t("export 调到真组装入口", exportCalls.length === 1 && exportCalls[0] === "pkg_honglou");
  t("export 回执带体量与计数", out.indexOf("完整备份 JSON") >= 0 && out.indexOf("2 位角色（2 位有完整卡）") >= 0);
  t("export 如实说明不贴全文", out.indexOf("不贴进聊天") >= 0);

  out = await callA("export_package", {});
  t("export 无参取最近的包", typeof out === "string" && out.indexOf("水浒测试") >= 0);
  out = await callA("export_package", {pkgId: "pkg_nope"});
  t("export 未知 pkgId 返回 {err}", !!out && typeof out.err === "string");
  out = await callA("export_package", {novel: "不存在的书"});
  t("export 未知书名返回 {err}", !!out && typeof out.err === "string");

  /* ================= 三期 B2：行囊/任务域 ================= */
  t("注册表含 list_bag_quests/add_quest/complete_quest/drop_bag_item",
    !!CMD.get("list_bag_quests") && !!CMD.get("add_quest") &&
    !!CMD.get("complete_quest") && !!CMD.get("drop_bag_item"));
  t("list_bag_quests 只读", CMD.get("list_bag_quests").ro === 1);
  t("B2 三条写命令均非只读且有 summary",
    ["add_quest", "complete_quest", "drop_bag_item"].every(id =>
      !CMD.get(id).ro && typeof CMD.get(id).summary === "function"));

  const savedChat = ctx.CHAT;
  ctx.CHAT = null;
  out = await callA("list_bag_quests");
  t("不在聊天里 list 返回 {err}", !!out && typeof out.err === "string" && out.err.indexOf("不在聊天里") >= 0);
  out = await callA("add_quest", {text: "x"});
  t("不在聊天里 add 返回 {err}", !!out && typeof out.err === "string" && out.err.indexOf("不在聊天里") >= 0);
  out = await callA("complete_quest", {text: "x"});
  t("不在聊天里 complete 返回 {err}", !!out && typeof out.err === "string" && out.err.indexOf("不在聊天里") >= 0);
  out = await callA("drop_bag_item", {name: "x"});
  t("不在聊天里 drop 返回 {err}", !!out && typeof out.err === "string" && out.err.indexOf("不在聊天里") >= 0);
  ctx.CHAT = savedChat;

  out = await callA("list_bag_quests");
  t("空行囊空任务如实说明", typeof out === "string" && out.indexOf("都是空的") >= 0);

  /* add_quest：真走 RP_BAGQ.addQuest，按当前 chatHistKey 分桶落盘 */
  out = await callA("add_quest", {text: "帮黛玉寻药"});
  t("add_quest 返回任务名与 id", typeof out === "string" && out.indexOf("帮黛玉寻药") >= 0 && out.indexOf("id=q") >= 0);
  const q1 = bqBucket(bqKey()).quests[0];
  t("add_quest 真落当前会话桶（未完成）", !!q1 && q1.title === "帮黛玉寻药" && q1.done === false);
  out = await callA("add_quest", {text: ""});
  t("add_quest 空文本拒绝", !!out && typeof out.err === "string");
  out = await callA("add_quest", {text: "夜探潇湘馆"});
  const q2 = bqBucket(bqKey()).quests[1];
  t("add_quest 第二条同桶追加", !!q2 && q2.title === "夜探潇湘馆");
  t("任务桶只落当前 key 一个分桶", Object.keys(JSON.parse(store["nd_bagq_v1"])).length === 1);

  out = await callA("list_bag_quests");
  t("列表报两条未完成在前", typeof out === "string" &&
    out.indexOf("[未完成] 帮黛玉寻药") >= 0 && out.indexOf("[未完成] 夜探潇湘馆") >= 0);
  t("列表带 id 可回查", out.indexOf("id=" + q1.id) >= 0 && out.indexOf("id=" + q2.id) >= 0);

  /* complete_quest：按 id / 按文本片段 / 歧义 / 幂等，setQuestDone 真改状态 */
  out = await callA("complete_quest", {id: q1.id});
  t("complete 按 id 完成", typeof out === "string" && out.indexOf("标为完成") >= 0 && out.indexOf("帮黛玉寻药") >= 0);
  t("complete 后 setQuestDone 真改状态", bqBucket(bqKey()).quests[0].done === true);
  out = await callA("complete_quest", {id: q1.id});
  t("complete 已完成任务如实说", !!out && typeof out.err === "string" && out.err.indexOf("已经是完成状态") >= 0);
  out = await callA("complete_quest", {text: "潇湘"});
  t("complete 按文本片段命中", typeof out === "string" && out.indexOf("夜探潇湘馆") >= 0);
  t("片段完成后真落盘", bqBucket(bqKey()).quests[1].done === true);
  out = await callA("complete_quest", {text: "不存在的片段"});
  t("complete 无命中报错", !!out && typeof out.err === "string" && out.err.indexOf("找不到文本含") >= 0);
  out = await callA("complete_quest", {});
  t("complete 缺参提示给 id/text", !!out && typeof out.err === "string" && out.err.indexOf("id") >= 0);

  /* 歧义：补两条同片段任务，再按片段完成必须报歧义 */
  await callA("add_quest", {text: "去衙门打听"});
  await callA("add_quest", {text: "去城西卖药"});
  out = await callA("complete_quest", {text: "去"});
  t("complete 多命中报歧义并列 id", !!out && typeof out.err === "string" && out.err.indexOf("2 条任务") >= 0 &&
    out.err.indexOf("「去衙门打听」") >= 0 && out.err.indexOf("「去城西卖药」") >= 0);

  /* 行囊：addItem 打底（走真实模块），drop 按 id / 按名 / 歧义 */
  const it1 = BQ.addItem(bqKey(), "桂花糖", 2, "甜的");
  const it2 = BQ.addItem(bqKey(), "伤药");
  t("行囊打底真落盘", bqBucket(bqKey()).bag.length === 2);
  out = await callA("drop_bag_item", {id: it1.id});
  t("drop 按 id 移除", typeof out === "string" && out.indexOf("桂花糖") >= 0 && out.indexOf("剩 1 件") >= 0);
  t("drop 后 delItem 真改状态", bqBucket(bqKey()).bag.length === 1 && bqBucket(bqKey()).bag[0].id === it2.id);
  out = await callA("drop_bag_item", {name: "伤药"});
  t("drop 按名定位后走 delItem", typeof out === "string" && out.indexOf("伤药") >= 0);
  t("drop 后行囊空", bqBucket(bqKey()).bag.length === 0);
  BQ.addItem(bqKey(), "铜钱", 1, "");
  out = await callA("drop_bag_item", {name: "不存在"});
  t("drop 无命中报错", !!out && typeof out.err === "string" && out.err.indexOf("没有名字含") >= 0);
  BQ.addItem(bqKey(), "铜镜", 1, "");
  out = await callA("drop_bag_item", {name: "铜"});
  t("drop 按名多命中报歧义并列 id", !!out && typeof out.err === "string" && out.err.indexOf("2 件物品") >= 0 &&
    out.err.indexOf("「铜钱」") >= 0 && out.err.indexOf("「铜镜」") >= 0);
  out = await callA("drop_bag_item", {});
  t("drop 缺参提示给 id/name", !!out && typeof out.err === "string" && out.err.indexOf("id") >= 0);

  out = await callA("list_bag_quests");
  t("列表行囊与状态齐全", typeof out === "string" && out.indexOf("【行囊】") >= 0 &&
    out.indexOf("铜钱") >= 0 && out.indexOf("未完成 2 / 已完成 2") >= 0);

  /* ================= 三期 B3：世界数值域 ================= */
  t("注册表含 world_state/set_weather/adjust_world_time",
    !!CMD.get("world_state") && !!CMD.get("set_weather") && !!CMD.get("adjust_world_time"));
  t("assistant.TOOLS 已合并 B3 三条", !!ASST._tools["world_state"] &&
    !!ASST._tools["set_weather"] && !!ASST._tools["adjust_world_time"]);
  t("工具总数 46 旧 + 11 一期 + 6 二期 + 18 三期 = 81（与 B3 段互证）", Object.keys(ASST._tools).length === 81);
  t("world_state 只读", CMD.get("world_state").ro === 1);
  t("B3 两条写命令均非只读且有 summary",
    ["set_weather", "adjust_world_time"].every(id =>
      !CMD.get(id).ro && typeof CMD.get(id).summary === "function"));

  /* 不在聊天里：三条都如实 {err}，不落到别的键上 */
  ctx.CHAT = null;
  out = await callA("world_state");
  t("不在聊天里 world_state 返回 {err}", !!out && typeof out.err === "string" && out.err.indexOf("不在聊天里") >= 0);
  out = await callA("set_weather", {weather: "雨"});
  t("不在聊天里 set_weather 返回 {err}", !!out && typeof out.err === "string" && out.err.indexOf("不在聊天里") >= 0);
  out = await callA("adjust_world_time", {minutes: 30});
  t("不在聊天里 adjust_world_time 返回 {err}", !!out && typeof out.err === "string" && out.err.indexOf("不在聊天里") >= 0);
  ctx.CHAT = savedChat;

  /* 世界状态键按当前 chatHistKey 落 nd_worldsim_<chatId>；测试直接用真实 ensure 初始化 */
  const wk = wsKey();
  WS.ensure(wk, {novel: "红楼梦测试"});
  t("ensure 按当前聊天键落盘 nd_worldsim_<chatId>", !!wsState(wk) && store[WS.keyOf(wk)].indexOf("nd_worldsim") < 0);
  t("状态字段齐全（v/tpl/mode/wx/m/d/min/cur/places）",
    ["v", "tpl", "mode", "wx", "m", "d", "min", "cur", "places"].every(f => f in wsState(wk)));

  out = await callA("world_state");
  t("world_state 输出时间/天气/地点摘要", typeof out === "string" &&
    out.indexOf("【世界状态】") >= 0 && out.indexOf("时间：") >= 0 &&
    out.indexOf("天气：") >= 0 && out.indexOf("地点：") >= 0);
  t("摘要天气与实际 wx 一致", out.indexOf("天气：" + wsWeatherName(wsState(wk).wx)) >= 0);
  t("红楼梦模板带年号", out.indexOf("年号：乾隆") >= 0);

  /* set_weather：按名走真 setWeather，写后读回核对 */
  out = await callA("set_weather", {weather: "雷阵雨"});
  t("set_weather 回执带新天气名", typeof out === "string" && out.indexOf("雷阵雨") >= 0);
  t("set_weather 真落 nd_worldsim_<chatId>", wsState(wk).wx === 6);
  out = await callA("set_weather", {weather: 3});
  t("set_weather 支持数字 id", typeof out === "string" && out.indexOf("雨") >= 0 && wsState(wk).wx === 3);
  out = await callA("set_weather", {});
  t("set_weather 缺参提示可选值", !!out && typeof out.err === "string" && out.err.indexOf("要给 weather") >= 0);
  out = await callA("set_weather", {weather: "台风"});
  t("set_weather 未知天气 {err} 并列可选", !!out && typeof out.err === "string" &&
    out.err.indexOf("台风") >= 0 && out.err.indexOf("雷阵雨") >= 0);

  /* adjust_world_time：走真 adjustTime，推进/回拨/跨天，写后读回核对 */
  const t0 = wsState(wk);
  out = await callA("adjust_world_time", {minutes: 90});
  const t1 = wsState(wk);
  t("adjust 回执带分钟数与新时间", typeof out === "string" && out.indexOf("90 分钟") >= 0 && out.indexOf("现在：") >= 0);
  t("adjust 同日推进真落盘", t1.d === t0.d && (t1.min - t0.min + 1440) % 1440 === 90);
  /* 古风模式回执带时辰（shichenOf），不含 HH:MM；现代模式才是 fmtMin */
  t("adjust 读回时辰与状态一致",
    t1.mode === "ancient" ? out.indexOf(ctx.RP_WORLDSIM.shichenOf(t1.min)) >= 0 : out.indexOf(fmtMin(t1)) >= 0);
  out = await callA("adjust_world_time", {minutes: -240});
  const t2 = wsState(wk);
  t("adjust 负数回拨真落盘", t2.d === t1.d && t2.min === (t1.min - 240 + 1440) % 1440);
  t("adjust 回拨回执说回拨", out.indexOf("回拨") >= 0);
  /* 跨天：再推 1500 分钟 → 过 30 天历法的次日 */
  out = await callA("adjust_world_time", {minutes: 1500});
  const t3 = wsState(wk);
  t("adjust 跨天换日", t3.d === t2.d + 1 && t3.min === (t2.min + 1500) % 1440);
  out = await callA("adjust_world_time", {});
  t("adjust 缺参提示给 minutes", !!out && typeof out.err === "string" && out.err.indexOf("minutes") >= 0);
  out = await callA("adjust_world_time", {minutes: "abc"});
  t("adjust 非数字拒绝", !!out && typeof out.err === "string" && out.err.indexOf("数字") >= 0);
  out = await callA("adjust_world_time", {minutes: 0});
  t("adjust 0 如实拒绝", !!out && typeof out.err === "string" && out.err.indexOf("0") >= 0);

  const freshKey = "fixture_fresh_time";
  const oldHistKey = ctx.chatHistKey, adjust = WS.adjustTime;
  const initial = WS.ensure("fixture_time_reference", {});
  ctx.chatHistKey = () => freshKey;
  t("新会话无初始时间", !WS.get(freshKey));
  out = await callA("adjust_world_time", {minutes: 30});
  t("新会话推进成功且仅落盘 +30", typeof out === "string" && /30 分钟/.test(out) &&
    WS.get(freshKey).min === (initial.min + 30) % 1440);
  for(const [label, stub] of [["未落盘", () => {}], ["错误增量", (key, n, hint) => adjust(key, n + 1, hint)]]){
    WS.adjustTime = stub;
    out = await callA("adjust_world_time", {minutes: 30});
    t(label + "报告读回不一致", !!out && /读回不一致/.test(out.err));
  }
  WS.adjustTime = adjust;
  ctx.chatHistKey = oldHistKey;

  console.log("commands_phase3b: " + pass + " pass, " + fail + " fail");
  process.exit(fail ? 1 : 0);
})().catch(e => { console.log("ERROR:", e && e.stack || e); process.exit(1); });
