/* S6 群聊配角点名 + NPC 注入接线回归（2026-12-12）。
 * 负例先红：改动前 group.js 无 findMentionedNpc；chat.js 无 _npcList/npcSpeaker；
 * memory.js 不剥 NPC 段；getRpCfg 的 npcCast 现默认开。 */
const fs = require("fs"), vm = require("vm");
const WWW = fs.existsSync("assets/www") ? "assets/www" : "www";
let pass = 0, fail = 0;
const t = (n, c) => { c ? pass++ : (fail++, console.log("FAIL:", n)); };

/* ---- group.findMentionedNpc ---- */
const gctx = { console };
vm.createContext(gctx);
vm.runInContext(fs.readFileSync(WWW + "/rp/group.js", "utf8"), gctx);
const G = vm.runInContext("RP_GROUP", gctx);
t("findMentionedNpc 已导出", typeof G.findMentionedNpc === "function");
t("全名点名", G.findMentionedNpc("张三你怎么看", ["张三", "李四"]).join() === "张三");
t("去姓简称点名", G.findMentionedNpc("黛玉来了", ["林黛玉", "李四"]).join() === "林黛玉");
t("未点名返回空", G.findMentionedNpc("今天天气不错", ["张三"]).length === 0);
t("空名单稳", G.findMentionedNpc("张三", null).length === 0);
t("不误点群成员", G.findMentionedNpc("黛玉来了", ["张三"]).length === 0);

/* ---- memory.stripNpcSegments ---- */
const store = {};
const mctx = { console, localStorage: {
  getItem: k => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); },
  removeItem: k => { delete store[k]; } } };
vm.createContext(mctx);
vm.runInContext(fs.readFileSync(WWW + "/rp/memory.js", "utf8"), mctx);
const M = vm.runInContext("RP_MEM", mctx);
t("stripNpcSegments 已导出", typeof M.stripNpcSegments === "function");
const raw = "黛玉低头笑了笑。\n【NPC 张三】账目没错。\n她把茶递过去。\n【NPC·李四】门外有人。";
const cleaned = M.stripNpcSegments(raw);
t("剥掉【NPC 名】整行", cleaned.indexOf("账目没错") < 0 && cleaned.indexOf("门外有人") < 0);
t("保留发言人正常叙事", cleaned.indexOf("黛玉低头") >= 0 && cleaned.indexOf("把茶递过去") >= 0);
t("普通方括号不被误剥", M.stripNpcSegments("【场景】雨夜").indexOf("雨夜") >= 0);
t("空值稳", M.stripNpcSegments(null) === "");

/* ---- chat.js 接线（静态） ---- */
const chat = fs.readFileSync(WWW + "/rp/chat.js", "utf8");
t("sendGroup 传导演可调度名单", /castNames: castSched\.map/.test(chat) && /castList: castSched/.test(chat));
t("sendGroup 汇总导演/用户点名", /RP_DIRECTOR\.getNpc/.test(chat) && /findMentionedNpc/.test(chat));
t("NPC 只注入首位发言人", /si === 0 && npcList\.length/.test(chat));
t("genOneSpeaker 注入 NPC 卡", /本轮出场的配角（NPC）/.test(chat));
t("消息记录 npcSpeaker", /msg\.npcSpeaker = npcSpoke/.test(chat) && /npcInjected\.filter/.test(chat));
t("castMembersFor 兼容两种来源", /function castMembersFor/.test(chat));
t("thin 配角不进调度", /m\.evidence === "thin"\) return false/.test(chat));
t("NPC 链路受 npcCast 开关控制", /var castSched = cfg\.npcCast \?/.test(chat));
t("群成员不重复进配角名单", /members\.indexOf\(m\.name\) >= 0\) return false/.test(chat));

/* ---- 配置默认开 + UI 发送链路透传 ---- */
const core = fs.readFileSync(WWW + "/js/app_chat_core.js", "utf8");
t("getRpCfg 有 npcCast 且默认 true", /npcCast:true/.test(core));
const plot = fs.readFileSync(WWW + "/js/app_plotline.js", "utf8");
t("发送 opts 把 npcCast 透传给 sendGroup", /npcCast: rcfg\.npcCast/.test(plot));

console.log(`npc_inject: ${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
