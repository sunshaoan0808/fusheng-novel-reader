/* 预设样式组（A选一）..（F选一）互斥切换回归（纯 Node）。 */
const fs = require("fs"), vm = require("vm");
const WWW = fs.existsSync("assets/www") ? "assets/www" : "www";
const store = {};
const ctx = { console, setTimeout, clearTimeout,
  localStorage: { getItem: k => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); }, removeItem: k => { delete store[k]; } } };
ctx.window = ctx; ctx.globalThis = ctx; vm.createContext(ctx);
for (const f of ["rp/escutil.js", "rp/preset_zhongshengxiang.js", "rp/preset.js"])
  vm.runInContext(fs.readFileSync(WWW + "/" + f, "utf8"), ctx, { filename: f });
let pass = 0, fail = 0;
const t = (n, ok) => { if (ok) pass++; else { fail++; console.log("FAIL:", n); } };
const run = code => vm.runInContext(code, ctx);
const PID = "builtin_zhongshengxiang_claude43";
const disabledAt = i => run("RP_PRESET.get('" + PID + "').regexScripts[" + i + "].disabled");
const set = (i, d) => run("RP_PRESET.regexSetDisabled('" + PID + "'," + i + "," + (d ? "true" : "false") + ")");

/* 默认启用 A 组 32；启用靠后的 33 必须把 32 关掉，否则 33 永远不生效 */
t("默认 A32 启用", disabledAt(32) === false);
set(33, false);
t("启用 A33 自动停用 A32", disabledAt(33) === false && disabledAt(32) === true);
/* 启用靠前的 A8 同样互斥掉 A33 */
set(8, false);
t("启用 A8 自动停用 A33", disabledAt(8) === false && disabledAt(33) === true && disabledAt(32) === true);
/* 关闭后可恢复默认 */
run("RP_PRESET.regexResetDisabled('" + PID + "')");
t("恢复默认后 A32 启用且 A8/A33 停用", disabledAt(32) === false && disabledAt(8) === true && disabledAt(33) === true);

/* B/C/E 同组同理；不同组互不影响 */
set(52, false);
t("启用 B52 自动停用 B51 且不动 A32", disabledAt(52) === false && disabledAt(51) === true && disabledAt(32) === false);
run("RP_PRESET.regexResetDisabled('" + PID + "')");
set(56, false);
t("启用 C56 自动停用 C55", disabledAt(56) === false && disabledAt(55) === true);
run("RP_PRESET.regexResetDisabled('" + PID + "')");
set(61, false);
t("启用 E61 自动停用 E64", disabledAt(61) === false && disabledAt(64) === true);
run("RP_PRESET.regexResetDisabled('" + PID + "')");
/* 非样式脚本不受影响 */
set(0, false);
t("启用普通脚本不误关样式", disabledAt(0) === false && disabledAt(32) === false);

console.log(`preset_style_exclusive: ${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
