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

console.log(`hit_exception: ${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
