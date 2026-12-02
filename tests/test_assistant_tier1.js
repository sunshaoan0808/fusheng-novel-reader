"use strict";
// 一档补强: 纪律拦截/复核/快照撤销/diff/问题卡/现场工具 (vm 假 DOM)
const fs = require("fs"), vm = require("vm"), assert = require("assert");
const src = fs.readFileSync(__dirname + "/../www/rp/assistant.js", "utf8");
let fails = 0;
function ok(name, cond){ if(cond) console.log("  ok " + name); else { fails++; console.log("  FAIL " + name); } }

const store = {};
const localStorage = {
  getItem: k => (k in store ? store[k] : null),
  setItem: (k, v) => { store[k] = String(v); },
  removeItem: k => { delete store[k]; },
};
let lore = [{title: "旧条目", keys: ["旧"], content: "旧内容"}];
let rpcfg = {directorStyle: "slowburn"};
let hist = [
  {role: "user", content: "我们去码头"},
  {role: "assistant", content: "码头的风很大，林远站在那里。", name: "林远"},
  {role: "user", content: "提一提圆坑的事"},
  {role: "assistant", content: "圆坑在村西头。", name: "林远"},
];
const sb = {
  console, JSON, Math, Date, Promise, RegExp, String, Number, Array, Object, Set, Map,
  localStorage,
  __DATA__: {index: [{id: "jiumeng", title: "旧梦怪诞"}], runs: {}},
  RP_THEME: {THEMES: [{id: "ink", name: "墨夜"}, {id: "paper", name: "宣纸"}], apply(){}},
  RP_DIRECTOR: {STYLES: {slowburn: {name: "慢热"}, mystery: {name: "悬疑"}}},
  RP_WRITER: {
    CARD_FIELDS: ["core_identity"],
    getCustomChars: () => sb.__cards,
    saveCustomChars: l => { sb.__cards = l; },
    findCustom: n => sb.__cards.find(c => c.name === n) || null,
  },
  __cards: [{name: "阿青", fields: {core_identity: "渔家女"}}],
  getRpCfg: () => rpcfg, saveRpCfg: c => { rpcfg = c; },
  getLore: () => lore, saveLore: (rid, arr) => { lore = arr; },
  setThemeUI: id => { store["nd_theme_v1"] = id; },
  getHist: () => hist,
  chatKey: (r, n) => "nd_chat_" + r + "_" + n,
};
store["nd_theme_v1"] = "ink";
sb.window = sb; sb.globalThis = sb;
vm.createContext(sb);
vm.runInContext(src, sb);
const A = sb.ASSISTANT;
const cfg = {key: "sk-test"};
const CTX = {runId: "jiumeng", charName: "林远", chatId: "nd_chat_jiumeng_林远", snapshot: "测试上下文", hooks: {}};

function scripted(replies){
  let i = 0;
  return async () => replies[Math.min(i++, replies.length - 1)];
}
(async () => {
  // 1) 纪律拦截: 没读就写世界书 → 被拦; 读后再提 → 进改动单
  A.clearHistory();
  let r = await A.chat("加条世界书", cfg, scripted([
    '<tool>{"name":"add_lorebook_entry","args":{"title":"新规矩","keys":["规矩"],"content":"内容"}}</tool>',
    '<tool>{"name":"search_worldbook","args":{"keyword":"规矩"}}</tool>',
    '<tool>{"name":"add_lorebook_entry","args":{"title":"新规矩","keys":["规矩"],"content":"内容"}}</tool>',
  ]), CTX, {});
  ok("纪律拦截后读再写进改动单", !!r.pending && r.pending.name === "add_lorebook_entry");
  ok("拦截语进了对话", A.getHistory().some(m => /纪律拦截/.test(m.content || "")));
  // 2) 执行 → 复核行 + 撤销
  r = await A.execPending(cfg, scripted(["已加好。"]), CTX, {});
  ok("复核行出现", A.getHistory().some(m => /复核：世界书现有 2 条/.test(m.content || "")));
  ok("世界书已加", lore.length === 2);
  ok("撤销标签返回", r.undoLabel && /新规矩/.test(r.undoLabel));
  const lbl = A.undoLast();
  ok("撤销成功且恢复", !!lbl && lore.length === 1);

  // 3) diff: 改自创卡字段, 先读后写
  A.clearHistory();
  r = await A.chat("改阿青的身份", cfg, scripted([
    '<tool>{"name":"get_character","args":{"name":"阿青"}}</tool>',
    '<tool>{"name":"edit_card_field","args":{"name":"阿青","field":"core_identity","value":"海商之女"}}</tool>',
  ]), CTX, {});
  ok("diff 带旧值新值", !!r.pending && r.pending.diffs && r.pending.diffs[0].from === "渔家女" && r.pending.diffs[0].to === "海商之女");
  r = await A.execPending(cfg, scripted(["改好了。"]), CTX, {});
  ok("字段已改", sb.__cards[0].fields.core_identity === "海商之女");
  A.undoLast();
  ok("字段撤销恢复", sb.__cards[0].fields.core_identity === "渔家女");

  // 4) 问题卡
  A.clearHistory();
  r = await A.chat("帮我处理一下", cfg, scripted([
    '<tool>{"name":"ask_user","args":{"question":"你想改哪本书？","options":["旧梦怪诞","红楼梦"],"recommend":"旧梦怪诞"}}</tool>',
  ]), CTX, {});
  ok("问题卡返回", !!r.ask && r.ask.options.length === 2 && r.ask.recommend === "旧梦怪诞" && !r.pending);

  // 4b) 问题卡回归（2026-12-03 真机实报）：options 发成字符串不能崩
  A.clearHistory();
  r = await A.chat("帮我处理一下", cfg, scripted([
    "<tool>" + JSON.stringify({name: "ask_user", args: {question: "改哪本？", options: JSON.stringify(["旧梦怪诞", "红楼梦"])}}) + "</tool>",
  ]), CTX, {});
  ok("问题卡 options 是 JSON 串也归一", !!r.ask && r.ask.options.length === 2 && r.ask.options[1] === "红楼梦");
  A.clearHistory();
  r = await A.chat("帮我处理一下", cfg, scripted([
    '<tool>{"name":"ask_user","args":{"question":"改哪本？","options":"旧梦怪诞|红楼梦"}}</tool>',
  ]), CTX, {});
  ok("问题卡 options 是分隔串也归一", !!r.ask && r.ask.options.length === 2 && r.ask.options[0] === "旧梦怪诞");

  // 5) 现场工具
  A.clearHistory();
  r = await A.chat("刚才聊到哪了", cfg, scripted([
    '<tool>{"name":"get_chat_transcript","args":{"limit":3}}</tool>',
    "你们刚聊到圆坑。",
  ]), CTX, {});
  ok("现场工具答复", /圆坑/.test(r.text || ""));
  ok("transcript 含消息", A.getHistory().some(m => /#4 林远：圆坑在村西头/.test(m.content || "")));
  A.clearHistory();
  r = await A.chat("圆坑提过吗", cfg, scripted([
    '<tool>{"name":"search_chat","args":{"keyword":"圆坑"}}</tool>',
    "提过两次。",
  ]), CTX, {});
  ok("search_chat 命中计数", A.getHistory().some(m => /出现 2 次/.test(m.content || "")));

  // 6) 主题切换 + 撤销 (无 READ_REQ 豁免)
  A.clearHistory();
  r = await A.chat("换宣纸主题", cfg, scripted([
    '<tool>{"name":"set_theme","args":{"theme":"宣纸"}}</tool>',
  ]), CTX, {});
  ok("主题改动单带 diff", !!r.pending && r.pending.diffs[0].from === "墨夜" && r.pending.diffs[0].to === "宣纸");
  r = await A.execPending(cfg, scripted(["换好了。"]), CTX, {});
  ok("主题已切", store["nd_theme_v1"] === "paper");
  A.undoLast();
  ok("主题撤销恢复", store["nd_theme_v1"] === "ink");

  console.log(fails ? ("TIER1 FAIL x" + fails) : "TIER1 ALL PASS");
  process.exit(fails ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
