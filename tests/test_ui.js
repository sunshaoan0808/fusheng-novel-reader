/* app_ui 统计存储边界回归：坏 JSON/空值/数组不得被当作游玩统计字典。 */
const fs = require("fs"), vm = require("vm");
const ui = fs.readFileSync("www/js/app_ui.js", "utf8");
const m = ui.match(/function shelfStatsAll\(\)\{[\s\S]*?\n\}/);
let pass = 0, fail = 0;
const t = (name, ok) => { if(ok) pass++; else { fail++; console.log("FAIL:", name); } };
t("统计读取函数可抽取", !!m);
if(m){
  let raw = null;
  const ctx = { localStorage: { getItem: () => raw }, console };
  vm.createContext(ctx);
  vm.runInContext(m[0], ctx);
  const read = () => ctx.shelfStatsAll();
  raw = null;
  t("缺失统计返回空字典", Object.keys(read()).length === 0 && !Array.isArray(read()));
  raw = "{bad json";
  t("坏 JSON 返回空字典", Object.keys(read()).length === 0 && !Array.isArray(read()));
  raw = "null";
  t("JSON null 返回空字典", Object.keys(read()).length === 0 && !Array.isArray(read()));
  raw = "[1,2]";
  t("JSON 数组不是统计字典", Object.keys(read()).length === 0 && !Array.isArray(read()));
  raw = '{"book|角色":{"s":1}}';
  const d = read();
  t("合法对象统计原样保留", d["book|角色"].s === 1);
}
console.log(`test_ui: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
