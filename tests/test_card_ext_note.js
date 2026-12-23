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
t("外链扩展页静默跳过（不再显示提示卡）", r.blocks.length === 1 && html === "");
t("不再出现酒馆扩展页面文案", !html.includes("酒馆扩展页面") && !html.includes("已跳过该占位"));
t("不输出外链 URL", !html.includes("主页.html") && !html.includes("jsdelivr"));
t("不包含 script 标签", html.indexOf("<script") < 0);

/* 非外链的普通 HTML 替换不受影响（仍走原 sanitize） */
script.findRegex = "X"; script.replaceString = "<div class=\"plain\">hi</div>";
const r2 = vm.runInContext('RP_ST_REGEX.applyDisplay("X","assistant",__s,{depth:0})', ctx);
t("普通 HTML 卡片不被误判", r2.blocks.length === 1 && r2.blocks[0].indexOf('class="plain"') >= 0 && r2.blocks[0].indexOf("st-ext-note") < 0);

/* 非 http(s) URL 不生成可点链接，且仍被转义 */
script.findRegex = "Y"; script.replaceString = "```html<body><script>$('body').load('javascript:alert(1)')</script></body>```";
const r3 = vm.runInContext('RP_ST_REGEX.applyDisplay("Y","assistant",__s,{depth:0})', ctx);
const h3 = r3.blocks[0] || "";
t("非 http(s) URL 同样静默跳过且无注入", r3.blocks.length === 1 && h3 === "" && h3.indexOf("javascript:") < 0 && h3.indexOf("<script") < 0);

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

/* R1 回归（收窄口径，对齐现 main sanitize 白名单：只保 img，其余媒体走占位说明）：
 * 1) 含 img 的块不算脚本壳（保留图片，仍剥 script/on* 事件属性）；
 * 2) audio/video/picture/canvas/svg 被 sanitize 白名单剥离，同块带 script 时须渲染占位说明，不得静默消失。 */
script.findRegex = "M1"; script.replaceString = '```html<div class="cg"><img src="https://example.com/a.png" onerror="alert(1)"></div><script>initCg()</script>```';
const rm1 = vm.runInContext('RP_ST_REGEX.applyDisplay("M1","assistant",__s,{depth:0})', ctx);
const hm1 = rm1.blocks[0] || "";
t("R1: 无文字图片+script 不误判脚本壳且仍剥脚本/事件", hm1.indexOf("<img") >= 0 && hm1.indexOf("https://example.com/a.png") >= 0 && hm1.indexOf("st-ext-note") < 0 && hm1.indexOf("<script") < 0 && hm1.indexOf("onerror") < 0);

script.findRegex = "M1B"; script.replaceString = '<picture><source srcset="https://example.com/a.webp" type="image/webp"><img src="https://example.com/a.png"></picture><script>p()</script>';
const rm1b = vm.runInContext('RP_ST_REGEX.applyDisplay("M1B","assistant",__s,{depth:0})', ctx);
const hm1b = rm1b.blocks[0] || "";
t("R1: picture 内含回退 img+script 保留图片不误判脚本壳", hm1b.indexOf("<img") >= 0 && hm1b.indexOf("https://example.com/a.png") >= 0 && hm1b.indexOf("st-ext-note") < 0 && hm1b.indexOf("<picture") < 0 && hm1b.indexOf("<script") < 0);

const hasNote = h => h.indexOf("st-ext-note") >= 0 && h.indexOf("酒馆脚本面板") >= 0 && h.indexOf("当前版本不执行") >= 0 && h.indexOf("<script") < 0;

script.findRegex = "M2"; script.replaceString = '<div><audio controls src="https://example.com/bgm.mp3"></audio><script>wireAudio()</script></div>';
const rm2 = vm.runInContext('RP_ST_REGEX.applyDisplay("M2","assistant",__s,{depth:0})', ctx);
const hm2 = rm2.blocks[0] || "";
t("R1: audio+script 走占位说明、不静默消失", hasNote(hm2) && hm2.indexOf("<audio") < 0);

script.findRegex = "M3"; script.replaceString = '<div><video controls><source src="https://example.com/clip.mp4" type="video/mp4"></video><script>v()</script></div>';
const rm3 = vm.runInContext('RP_ST_REGEX.applyDisplay("M3","assistant",__s,{depth:0})', ctx);
const hm3 = rm3.blocks[0] || "";
t("R1: video+source+script 走占位说明、不静默消失", hasNote(hm3) && hm3.indexOf("<video") < 0 && hm3.indexOf("<source") < 0);

script.findRegex = "M4"; script.replaceString = '<picture><source srcset="https://example.com/a.webp" type="image/webp"></picture><script>p()</script>';
const rm4 = vm.runInContext('RP_ST_REGEX.applyDisplay("M4","assistant",__s,{depth:0})', ctx);
const hm4 = rm4.blocks[0] || "";
t("R1: 无 img 的 picture+source+script 走占位说明、不静默消失", hasNote(hm4) && hm4.indexOf("<picture") < 0 && hm4.indexOf("<source") < 0);

script.findRegex = "M5"; script.replaceString = '<canvas width="120" height="60"></canvas><script>draw()</script>';
const rm5 = vm.runInContext('RP_ST_REGEX.applyDisplay("M5","assistant",__s,{depth:0})', ctx);
const hm5 = rm5.blocks[0] || "";
t("R1: canvas+script 走占位说明、不静默消失", hasNote(hm5) && hm5.indexOf("<canvas") < 0);

script.findRegex = "M6"; script.replaceString = '<svg viewBox="0 0 10 10"><circle cx="5" cy="5" r="4"/></svg><script>anim()</script>';
const rm6 = vm.runInContext('RP_ST_REGEX.applyDisplay("M6","assistant",__s,{depth:0})', ctx);
const hm6 = rm6.blocks[0] || "";
t("R1: svg+script 走占位说明、不静默消失", hasNote(hm6) && hm6.indexOf("<svg") < 0);

/* 反例边界：img 标签仅出现在 script/注释/style 内，或仅自定义元素前缀（<img-card>），仍判脚本壳 */
script.findRegex = "N1"; script.replaceString = '<div id="root"></div><script>document.write("<img src=x.png><audio src=a.mp3></audio>")</script>';
const rn1 = vm.runInContext('RP_ST_REGEX.applyDisplay("N1","assistant",__s,{depth:0})', ctx);
const hn1 = rn1.blocks[0] || "";
t("R1 反例: 仅 script 内含 img 仍判脚本壳", hasNote(hn1));

script.findRegex = "N2"; script.replaceString = '<!-- <img src="x.png"> --><style>/* <svg> */</style><div id="root"></div><script>boot()</script>';
const rn2 = vm.runInContext('RP_ST_REGEX.applyDisplay("N2","assistant",__s,{depth:0})', ctx);
const hn2 = rn2.blocks[0] || "";
t("R1 反例: 注释/style 内含 img 仍判脚本壳", hasNote(hn2));

script.findRegex = "N3"; script.replaceString = '<img-card></img-card><script>boot()</script>';
const rn3 = vm.runInContext('RP_ST_REGEX.applyDisplay("N3","assistant",__s,{depth:0})', ctx);
const hn3 = rn3.blocks[0] || "";
t("R1 反例: 自定义标签前缀 <img-card> 不误触发 img 守卫", hasNote(hn3));

console.log(`card_ext_note: ${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
