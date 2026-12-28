"use strict";
// 剧情计划: 模块存取/注入 + chat.js 双注入点接线 + 小助手钉计划全链 (vm+静态)
const fs = require("fs"), vm = require("vm");
const WWW = fs.existsSync("assets/www") ? "assets/www" : "www";
let fails = 0;
function ok(name, cond){ if(cond) console.log("  ok " + name); else { fails++; console.log("  FAIL " + name); } }
const store = {};
const localStorage = {
  getItem: k => (k in store ? store[k] : null),
  setItem: (k, v) => { store[k] = String(v); },
  removeItem: k => { delete store[k]; },
};
const sb = {console, JSON, Math, Date, Promise, RegExp, String, Number, Array, Object, Set, Map,
  localStorage, __DATA__: {index: [{id: "jiumeng", title: "旧梦怪诞"}], runs: {jiumeng: {rp_cards: [], relations: [], arcs: []}}}};
sb.window = sb; sb.globalThis = sb;
vm.createContext(sb);
vm.runInContext(fs.readFileSync(WWW + "/rp/plotplan.js", "utf8"), sb);
vm.runInContext(fs.readFileSync(WWW + "/rp/assistant.js", "utf8"), sb);
const PP = sb.RP_PLOTPLAN, A = sb.ASSISTANT;

/* 模块层 */
for(const raw of ["{", "", "null", "[]", "false", "42", '"str"']){
  store[PP.KEY] = raw;
  ok("坏表拒写 " + raw, PP.set("A", "new") === false && store[PP.KEY] === raw);
  store[PP.KEY] = raw;
  ok("坏表拒清 " + raw, PP.clear("A") === false && store[PP.KEY] === raw);
}
delete store[PP.KEY];
ok("首次建表", PP.set("B", "keep") && PP.get("B").text === "keep");
ok("合表保留 B", PP.set("A", "new") && PP.get("B").text === "keep");
ok("清除保留 B", PP.clear("A") && !PP.get("A") && PP.get("B").text === "keep");
ok("无计划注入为空", PP.injectPrompt("c1") === "");
PP.set("c1", "1. 林远先回村\n2. 圆坑只暗示不揭底");
ok("注入带计划与遵循语", /剧情计划/.test(PP.injectPrompt("c1")) && /圆坑只暗示/.test(PP.injectPrompt("c1")));
ok("按聊天隔离", PP.get("c2") === null);
PP.clear("c1");
ok("清除后为空", PP.get("c1") === null && PP.injectPrompt("c1") === "");

/* 接线层 (静态) */
const chatSrc = fs.readFileSync(WWW + "/rp/chat.js", "utf8");
ok("chat.js 双注入点", (chatSrc.match(/RP_PLOTPLAN\.injectPrompt/g) || []).length === 2);
const html = fs.readFileSync(WWW + "/index.html", "utf8");
ok("index.html 注册 plotplan", html.includes("rp/plotplan.js"));

/* 小助手全链 */
const cfg = {key: "sk-test"};
const CTX = {runId: "jiumeng", charName: "林远", chatId: "nd_chat_jiumeng_林远", snapshot: "测试", hooks: {}};
function scripted(replies){ let i = 0; return async () => replies[Math.min(i++, replies.length - 1)]; }
(async () => {
  // 没读先钉 → 纪律拦截
  A.clearHistory();
  let r = await A.chat("就按我说的钉计划", cfg, scripted([
    '<tool>{"name":"set_plot_plan","args":{"text":"林远直接摊牌"}}</tool>',
    '<tool>{"name":"get_plot_progress","args":{}}</tool>',
    '<tool>{"name":"set_plot_plan","args":{"text":"林远先回村稳住老杨头，圆坑只暗示不揭底"}}</tool>',
  ]), CTX, {});
  ok("先读后钉进改动单", !!r.pending && r.pending.name === "set_plot_plan");
  ok("diff 带旧计划(无)", !!r.pending.diffs && r.pending.diffs[0].from === "（无）");
  r = await A.execPending(cfg, scripted(["钉好了。"]), CTX, {});
  ok("计划落盘到本聊天", !!PP.get("nd_chat_jiumeng_林远") && /圆坑只暗示/.test(PP.get("nd_chat_jiumeng_林远").text));
  ok("复核行出现", A.getHistory().some(m => /复核：已回读确认计划在位/.test(m.content || "")));
  // 改版 + 撤销回旧版
  A.clearHistory();
  r = await A.chat("改计划", cfg, scripted([
    '<tool>{"name":"get_plot_progress","args":{}}</tool>',
    '<tool>{"name":"set_plot_plan","args":{"text":"改成连夜摊牌"}}</tool>',
  ]), CTX, {});
  r = await A.execPending(cfg, scripted(["改好了。"]), CTX, {});
  ok("改版生效", /连夜摊牌/.test(PP.get("nd_chat_jiumeng_林远").text));
  A.undoLast();
  ok("撤销回旧版计划", /圆坑只暗示/.test(PP.get("nd_chat_jiumeng_林远").text));
  // 清除
  A.clearHistory();
  r = await A.chat("清掉计划", cfg, scripted([
    '<tool>{"name":"clear_plot_plan","args":{}}</tool>',
  ]), CTX, {});
  r = await A.execPending(cfg, scripted(["清好了。"]), CTX, {});
  ok("清除生效", PP.get("nd_chat_jiumeng_林远") === null);

  console.log(fails ? ("PLOTPLAN FAIL x" + fails) : "PLOTPLAN ALL PASS");
  process.exit(fails ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
