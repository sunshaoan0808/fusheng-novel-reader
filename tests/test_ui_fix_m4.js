/* UI 审计 M4 回归（存在性断言）：长名字/长标题必须截断而非溢出容器。
 * 覆盖聊天顶栏角色名、角色页大名字、消息名牌、群聊成员名单。
 * 断言的是「截断声明存在」，旧代码缺这些声明必然失败。 */
const fs = require("fs"), path = require("path");
const WWW = fs.existsSync("assets/www") ? "assets/www" : "www";
let pass = 0, fail = 0;
const t = (n, c, msg) => { c ? pass++ : (fail++, console.log("FAIL:", n, msg || "")); };
const css = fs.readFileSync(path.join(WWW, "style.css"), "utf8");
const ui42 = fs.readFileSync(path.join(WWW, "ui42.css"), "utf8");
function rule(src, sel){
  const i = src.indexOf(sel);
  if(i < 0) return "";
  const j = src.indexOf("}", i);
  return j < 0 ? "" : src.slice(i, j);
}
const has = (src, sel, re) => new RegExp(re).test(rule(src, sel));

/* 聊天顶栏角色名（单聊 .chead-main > .cname / 群聊 .chathead > .cname） */
t(".chathead .cname 可收缩(min-width:0)", has(css, ".chathead .cname{", "min-width:0"));
t(".chathead .cname 省略号", has(css, ".chathead .cname{", "text-overflow:ellipsis"));
t(".chathead .cname 不换行", has(css, ".chathead .cname{", "white-space:nowrap"));
t(".chathead .cname small 省略号", has(css, ".chathead .cname small{", "text-overflow:ellipsis"));
t(".chathead .cname small 不换行", has(css, ".chathead .cname small{", "white-space:nowrap"));

/* 角色页大名字：两行截断 */
t(".chx-name line-clamp:2", has(ui42, ".chx-name{", "-webkit-line-clamp:2"));
t(".chx-name overflow:hidden", has(ui42, ".chx-name{", "overflow:hidden"));
t(".chx-name 长串可断行", has(ui42, ".chx-name{", "overflow-wrap:anywhere"));

/* 消息名牌 */
t(".msg .who 省略号", has(css, ".msg .who{", "text-overflow:ellipsis"));
t(".msg .who 不换行", has(css, ".msg .who{", "white-space:nowrap"));
t(".msg .who.whoav .mname 可收缩", has(ui42, ".msg .who.whoav .mname{", "min-width:0"));
t(".msg .who.whoav .mname 省略号", has(ui42, ".msg .who.whoav .mname{", "text-overflow:ellipsis"));

/* 群聊成员名单 */
t("群成员名容器 min-width:0", has(css, ".drawer .gmember .whoami > div{", "min-width:0"));
t("群成员名省略号", has(css, ".drawer .gmember .whoami .name{", "text-overflow:ellipsis"));

console.log(`test_ui_fix_m4: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
