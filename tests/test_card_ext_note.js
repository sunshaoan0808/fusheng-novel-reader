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

console.log(`card_ext_note: ${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
