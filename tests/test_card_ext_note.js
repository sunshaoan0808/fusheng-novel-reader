/* 酒馆卡外部页面脚本占位回归（纯 Node）：script-only 替换不应变成空代码块。 */
const fs = require("fs"), vm = require("vm");
const WWW = fs.existsSync("assets/www") ? "assets/www" : "www";
const ctx = { console, localStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} } };
ctx.window = ctx; ctx.globalThis = ctx; vm.createContext(ctx);
for (const f of ["rp/escutil.js", "rp/preset.js"]) vm.runInContext(fs.readFileSync(WWW + "/" + f, "utf8"), ctx, { filename: f });
let pass = 0, fail = 0;
const t = (n, ok) => { if (ok) pass++; else { fail++; console.log("FAIL:", n); } };
const script = {
  scriptName: "[开场]主页",
  findRegex: "【主页】",
  replaceString: "```html\n<body>\n  <script>\n    $('body').load('https://testingcf.jsdelivr.net/gh/emo-lsp/SillyTavern@refs/heads/main/TwelveYears/主页.html')\n  </script>\n</body>\n```",
  placement: [2], markdownOnly: true, promptOnly: false, disabled: false
};
ctx.__s = [script];
const r = vm.runInContext('RP_ST_REGEX.applyDisplay("【主页】","assistant",__s,{depth:0})', ctx);
const html = r.blocks[0] || "";
t("替换为外链提示块而非空代码块", r.blocks.length === 1 && html.indexOf("st-ext-note") >= 0);
t("保留可读提示与被跳过说明", html.indexOf("酒馆扩展页面") >= 0 && html.indexOf("已跳过该占位") >= 0);
t("URL 以安全链接展示", html.indexOf("主页.html") >= 0 && html.indexOf('rel="noopener noreferrer"') >= 0);
t("不包含 script 标签", html.indexOf("<script") < 0);

/* 非外链的普通 HTML 替换不受影响（仍走原 sanitize） */
script.findRegex = "X"; script.replaceString = "<div class=\"plain\">hi</div>";
const r2 = vm.runInContext('RP_ST_REGEX.applyDisplay("X","assistant",__s,{depth:0})', ctx);
t("普通 HTML 卡片不被误判", r2.blocks.length === 1 && r2.blocks[0].indexOf('class="plain"') >= 0 && r2.blocks[0].indexOf("st-ext-note") < 0);

/* 非 http(s) URL 不生成可点链接，且仍被转义 */
script.findRegex = "Y"; script.replaceString = "```html<body><script>$('body').load('javascript:alert(1)')</script></body>```";
const r3 = vm.runInContext('RP_ST_REGEX.applyDisplay("Y","assistant",__s,{depth:0})', ctx);
const h3 = r3.blocks[0] || "";
t("非 http(s) URL 不出链接且无注入", r3.blocks.length === 1 && h3.indexOf("st-ext-note") >= 0 && h3.indexOf("javascript:") < 0 && h3.indexOf("<script") < 0);

/* 真实 MoM 2.4 状态栏（内含 MusicPlayerUI / React / Babel / 外部 Music.js）：
 * 安全策略剥掉 script/on* 后只剩空 #root + 全局 <style> + ```html 围栏，
 * 既没有播放器也污染整页样式；应改渲染成显式说明卡。 */
const mom = JSON.parse(fs.readFileSync("tests/fixtures/mom-2.4.json", "utf8"));
const st13 = mom.extensions.regex_scripts.find(r => r.scriptName === "小夜单人通用状态栏");
const sample = "<角色状态面板>\n<日期>2026年1月1日</日期>\n<坐标>x</坐标>\n<本地时间>12:00</本地时间>\n<位置描述>家</位置描述>\n<上装>衣</上装>\n<下装>裤</下装>\n<姿势>坐</姿势>\n<心情符号>😊</心情符号>\n<心情名称>开心</心情名称>\n<心情描述>好</心情描述>\n<搜索历史>无</搜索历史>\n<语录集>无</语录集>\n<当前播放>晴天 - 周杰伦</当前播放>\n</角色状态面板>";
ctx.__momS = [st13]; ctx.__sample = sample;
const r4 = vm.runInContext('RP_ST_REGEX.applyDisplay(__sample,"assistant",__momS,{depth:0})', ctx);
const h4 = r4.blocks[0] || "";
t("MoM 脚本状态栏改说明卡", h4.indexOf("st-ext-note") >= 0 && h4.indexOf("不执行") >= 0);
t("MoM 脚本状态栏不落空壳/围栏/全局样式", h4.indexOf("```") < 0 && h4.indexOf("<style") < 0 && h4.indexOf('<div id="root"') < 0);
t("MoM 说明卡标出外部脚本来源", h4.indexOf("drive.baibai.cv") >= 0 || h4.indexOf("unpkg.com") >= 0);
t("MoM 脚本面板不输出可执行/播放器逻辑", h4.indexOf("MusicPlayerUI") < 0 && h4.indexOf("<script") < 0 && h4.indexOf("<audio") < 0);

/* 含可见静态内容的脚本块不被误判成纯脚本壳（保留原静态渲染路径） */
script.findRegex = "Z"; script.replaceString = "```html<div><p>静态正文</p><script>var a=1;</script></div>```";
const r5 = vm.runInContext('RP_ST_REGEX.applyDisplay("Z","assistant",__s,{depth:0})', ctx);
const h5 = r5.blocks[0] || "";
t("脚本+可见静态文本不误判", h5.indexOf("静态正文") >= 0 && h5.indexOf("st-ext-note") < 0 && h5.indexOf("<script") < 0);

console.log(`card_ext_note: ${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
