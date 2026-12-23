// UI 美观第一批：触控目标 >=44px、主题说明与实际 12 套皮肤一致。
const fs = require("fs"), path = require("path");
const root = path.join(__dirname, "..");
const css = fs.readFileSync(path.join(root, "www/style.css"), "utf8");
const study = fs.readFileSync(path.join(root, "www/study.css"), "utf8");
const app = fs.readFileSync(path.join(root, "www/app.js"), "utf8");
let pass = 0, fail = 0;
const t = (name, ok) => { ok ? pass++ : (fail++, console.log("FAIL: " + name)); };
const block = (src, selector) => {
  const esc = selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const m = src.match(new RegExp("(?:^|\\n)\\s*" + esc + "\\s*\\{([^}]*)\\}", "m"));
  return m ? m[1] : "";
};
const has44 = (src, selector, prop) => {
  const b = block(src, selector);
  return new RegExp("(?:^|[;\\s])" + prop + "\\s*:\\s*44px\\s*(?:;|$)").test(b);
};
t("全站主要按钮至少 44px", has44(css, ".btn", "min-height"));
t("选角签到/成就快捷键至少 44px", has44(css, ".dailystrip .ds", "min-height"));
t("设置开关至少 44px", has44(css, ".pswitch", "min-height"));
t("选角/字号筛选胶囊至少 44px 宽", has44(css, ".pickchip", "min-width"));
t("设置搜索框至少 44px", has44(css, ".searchwrap input", "min-height"));
t("同修首页轻量链接命中高至少 44px", has44(study, ".study-dash-link", "min-height"));
t("外观说明准确列出 12 套主题（夜间 7 + 日间 5）", /中式意象色板（十二套：夜间 7 · 日间 5）/.test(app));
console.log(`ui_firstbatch: ${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
