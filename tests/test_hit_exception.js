/* 2026-12-16 挨打例外：NPC 被激怒可动手，玩家被击中的客观反应可写、OOC 不误杀 */
const fs = require("fs"), vm = require("vm");
const WWW = fs.existsSync("assets/www") ? "assets/www" : "www";
let pass = 0, fail = 0;
const t = (n, c) => { c ? pass++ : (fail++, console.log("FAIL:", n)); };

const src = f => fs.readFileSync(WWW + "/" + f, "utf8");
t("prompt.js 带挨打例外", src("rp/prompt.js").includes("挨打例外"));
t("traverse.js 带挨打例外", src("rp/traverse.js").includes("挨打例外"));
t("preset_builtin.js 带挨打例外", src("rp/preset_builtin.js").includes("挨打例外"));
t("traverse2.js 带挨打例外", src("rp/traverse2.js").includes("挨打"));
t("emotion.js 负向允许动手", src("rp/emotion.js").includes("可以动手"));

const ctx = {console, localStorage:{getItem:()=>null,setItem:()=>{},removeItem:()=>{}}};
vm.createContext(ctx);
vm.runInContext(src("rp/ooc.js"), ctx);
const O = vm.runInContext("RP_OOC", ctx);
t("被动挨打不误杀: 被扇", O.check("你被扇了一巴掌，踉跄着退了一步。", "母亲") === null);
t("被动挨打不误杀: 被推撞", O.check("你被推得撞到桌角，疼得眼前发黑。", "母亲") === null);
t("被动挨打不误杀: 挨了一巴掌", O.check("你挨了一巴掌，脸上火辣辣的。", "母亲") === null);
t("主动代写仍命中: 你抬手接过茶盏", (O.check("你抬手接过茶盏", "母亲") || {}).id === "user-action");

const ectx = {console, localStorage:{getItem:()=>null,setItem:()=>{},removeItem:()=>{}}, window: {}};
ectx.window.market = null; vm.createContext(ectx);
vm.runInContext(src("rp/emotion.js"), ectx);
const E = vm.runInContext("RP_EMOTION", ectx);
const f = E.format([{emotion:"愤怒", intensity:.8, cause:"被顶撞"}]);
t("情绪注入含动手许可", f.includes("可以动手") && f.includes("掌掴") && f.includes("留给他下一句"));

t("选项块里的你拿/你打不误杀", O.check("他抬手一掌落在你脸侧，一声脆响。\n\n<small>\n请选择你的下一步行动\n1️⃣ 忍着脸上火辣，把信往回一夺\n2️⃣ 冷笑回他：你打完了，这信我更不会松\n3️⃣ 信你拿走，可休书、银钱，一样不能少\ntips: \"他这一掌打的是你的脸\"\n</small>", "宋江") === null);
t("正文代写仍在选项剥离后被抓", (O.check("你抬手接过茶盏。\n\n<small>\n1️⃣ 你走了出去\n</small>", "宋江") || {}).id === "user-action");

t("宋江卡带解腕尖刀", src("data/rp_cards_shuihu_full.json").includes("解腕尖刀"));
console.log(`hit_exception: ${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
