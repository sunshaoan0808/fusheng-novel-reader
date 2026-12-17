/* 单聊审计 P1-1/P1-2 回归：OOC 检测的两个相反失效。
 *  P1-1 误杀：现代题材卡里的「手机/电话」不该判时代泄漏；引号内的正常台词
 *            （「你转身就走…」）不该判「替用户行动/说话」。
 *  P1-2 漏杀：20 个典型「你 + 动作/心理」代写句，旧正则只抓到 5 个。
 * 红：旧 ooc.js 无题材判断、不排除引号、动作表只有 10 个词。
 * 绿：按卡的时代/题材开关现代词表；user-action 只匹配旁白；补全动作表。
 */
const fs = require("fs"), vm = require("vm");
const WWW = fs.existsSync("assets/www") ? "assets/www" : "www";
const src = fs.readFileSync(WWW + "/rp/ooc.js", "utf8");
const ctx = {console};
vm.createContext(ctx);
vm.runInContext(src, ctx);
const O = vm.runInContext("RP_OOC", ctx);

let pass = 0, fail = 0;
const t = (n, c) => { c ? pass++ : (fail++, console.log("FAIL:", n)); };

/* ---------- P1-1 现代题材误杀 ---------- */
const modernCard = {name: "周浩", fields: {world_belong: "现代都市；有手机备忘录，日常用微信联系"}, scenario: "都市职场"};
const ancientCard = {name: "林黛玉", fields: {world_belong: "清代江宁织造府"}, scenario: "大观园"};
const modernLine = "周浩掏出手机看了一眼屏幕，低声道：“他们快到了。”";
t("现代题材卡: 手机不判时代泄漏", O.check(modernLine, "周浩", modernCard) === null);
t("现代题材卡: 电话/电脑/火车同样放行",
  O.check("他拿起电话，又打开电脑，火车票还在桌上。", "周浩", modernCard) === null);
t("古代题材卡: 手机仍判时代泄漏",
  (O.check("黛玉掏出手机", "林黛玉", ancientCard) || {}).id === "modern-leak");
t("无卡信息: 保留旧行为（手机仍报）",
  (O.check("黛玉掏出手机", "林黛玉") || {}).id === "modern-leak");
t("顶层 world_belong 也识别",
  O.check("他打开手机", "周浩", {name: "周浩", world_belong: "未来科幻都市"}) === null);

/* ---------- P1-1 引号内台词误杀 ---------- */
const quoted1 = "黛玉低声道：“你转身就走，也不回头看我一眼么？”";
const quoted2 = "黛玉轻声道：「你点点头，我便知道你的意思了。」";
const quoted3 = "她说：『你叹了口气，我也跟着难过。』";
t("双引号台词: 不判替用户行动", O.check(quoted1, "林黛玉") === null);
t("直角引号台词: 不判替用户行动", O.check(quoted2, "林黛玉") === null);
t("书名号内容: 不判替用户行动", O.check("她手里捧着《你转身就走》那本书。", "林黛玉") === null);
t("未加引号的对话（冒号后）也不误杀", O.check("黛玉低声道：你坐下吧，茶要凉了。", "林黛玉") === null);

/* ---------- P1-2 代写漏杀：审计 20 句 ---------- */
const ACTION_TEXTS = [
  "你抬手接过茶盏", "你伸手推开木窗", "你坐下，端起茶", "你皱眉看着她",
  "你叹了口气", "你摇了摇头", "你望着窗外出神", "你沉默了很久",
  "你接过那方旧帕", "你走到门边", "你把茶盏放下", "你心里一紧",
  "你想起那年冬天", "你说不出话来", "你终于开口",
  "你转身就走", "你点点头", "你笑了笑", "你起身告辞", "你说道",
];
ACTION_TEXTS.forEach((txt, i) => {
  t("代写动作命中 #" + (i + 1) + ": " + txt,
    (O.check(txt, "林黛玉") || {}).id === "user-action");
});
/* 同样内容放进引号里 = 角色台词，不该命中 */
ACTION_TEXTS.slice(0, 15).forEach((txt, i) => {
  t("引号内同句不误杀 #" + (i + 1) + ": " + txt,
    O.check("黛玉道：“" + txt + "。”", "林黛玉") === null);
});

/* ---------- 正常叙事不误杀 ---------- */
["你看见窗外的雨越下越密", "你听见远处传来更鼓声", "你闻到一缕檀香",
 "你手里这盏茶还温着"].forEach(txt => {
  t("正常感官叙事不误杀: " + txt, O.check(txt, "林黛玉") === null);
});
t("台词里的自称仍可判 AI", (O.check("作为 AI，我不能这样。", "阿绫") || {}).id === "self-ai");

/* ---------- 2026-12-15 群聊实测误杀：「你」是介词宾语 ---------- */
t("「跟你说」不判替用户行动", O.check("（把西瓜往桌上一放）我今儿个有点事想跟你说。", "夏文嘉") === null);
t("「对你说」/「给你递」不误杀", O.check("我有些话想对你说，顺手给你递了杯茶。", "夏文嘉") === null);
t("「朝你笑」不误杀", O.check("她朝你笑了笑，没接话。", "夏文嘉") === null);
t("真·代写仍命中 يتيمه: 你说道", (O.check("你说道", "林黛玉") || {}).id === "user-action");
t("真·代写仍命中: 你坐下，端起茶", (O.check("你坐下，端起茶", "林黛玉") || {}).id === "user-action");

/* ---------- 2026-12-17 酒馆卡实测误杀：摘要里的「等着你开口」 ---------- */
t("摘要块里的你动作不算替用户行动",
  O.check("正文结束。\n<摘要> 标题 / 某地 # 人物 # 目光落在你脸上，等着你开口。</摘要>", "十二年的冬夏") === null);
t("NPC 等待「等着你开口」不误杀", O.check("她望着你，等着你开口。", "十二年的冬夏") === null);
t("正文真代写仍命中（摘要忽略不放宽正文）", (O.check("你开口回答了她。", "十二年的冬夏") || {}).id === "user-action");

/* ---------- 2026-12-17 导入现代卡：现代信息在开场白/备用开场里，fields 为空 ---------- */
const tavernModern = {name: "十二年的冬夏", fields: {}, greeting: "【主页】",
  altGreetings: ["九月初的首都机场，空调冷气与人群的体温混杂……他掏出手机看了一眼航班。"]};
t("导入现代卡(现代词在开场白): 手机不判时代泄漏",
  O.check("他掏出手机看了一眼屏幕，又把它塞回口袋。", "十二年的冬夏", tavernModern) === null);
const tavernAncient = {name: "林黛玉", fields: {}, greeting: "古代大观园里",
  altGreetings: ["潇湘馆内，黛玉拿起手机。"]};
t("带古代线索的卡仍判时代泄漏", (O.check("黛玉掏出手机", "林黛玉", tavernAncient) || {}).id === "modern-leak");

console.log(`\nsinglechat_ooc: ${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
