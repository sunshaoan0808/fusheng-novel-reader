/* P1-2 交互契约回归：按压曲线、44px 缺口、焦点环与状态提示语义。 */
const fs = require("fs"), path = require("path");
const root = path.join(__dirname, "..");
const css = fs.readFileSync(path.join(root, "www/style.css"), "utf8");
const prefs = fs.readFileSync(path.join(root, "www/js/app_prefs.js"), "utf8");
let pass = 0, fail = 0;
const t = (name, ok) => ok ? pass++ : (fail++, console.log("FAIL: " + name));

/* P1-2 2.4 校正：按压 90ms、无过冲、视觉缩放 .98。 */
t("按压曲线无过冲", /--ease-press:cubic-bezier\(\.2,\.8,\.2,1\)/.test(css));
t("小控件按压缩放 .98", /--press-sm:scale\(0\.98\)/.test(css));

/* 已有 44px 批次之外的两个高频文字动作也必须有实际命中盒。 */
for (const sel of [".obskip", ".linkbtn"]) {
  const m = css.match(new RegExp("\\" + sel.replace(/[.*+?^${}()|[\\]\\\\]/g, "\\\\$&") + "\\s*\\{([^}]*)\\}"));
  const block = m ? m[1] : "";
  t(sel + " 命中高至少 44px", /min-height\s*:\s*44px/.test(block));
  t(sel + " 命中宽至少 44px", /min-width\s*:\s*44px/.test(block));
  t(sel + " 使用触摸优化", /touch-action\s*:\s*manipulation/.test(block));
}

t("交互卡有可见焦点环", /\.card--tap:focus-visible[^}]*outline:2px solid var\(--gold\)/.test(css));
t("穿越模式卡有可见焦点环", /\.travmode:focus-visible[^}]*outline:2px solid var\(--gold\)/.test(css));
t("通用提示是 polite status", /el\.setAttribute\("role",\s*"status"\)[\s\S]*?el\.setAttribute\("aria-live",\s*"polite"\)/.test(prefs));
t("成就提示是 polite status", /el\.setAttribute\("role",\s*"status"\)[\s\S]*?el\.setAttribute\("aria-live",\s*"polite"\)/.test(prefs.slice(prefs.indexOf("function achvToast"))));

console.log(`test_ui_fix_p1_2: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
