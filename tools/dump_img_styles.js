/* 生成 16+14+16+12 生图预设样例表（docs/reports/img-style-presets.md）。
 * 用法：node tools/dump_img_styles.js */
const fs = require("fs"), path = require("path"), vm = require("vm");
const root = path.join(__dirname, "..");
const ctx = vm.createContext({ console });
vm.runInContext(fs.readFileSync(path.join(root, "www/rp/sceneimg.js"), "utf8"), ctx);
const S = vm.runInContext("RP_SCENEIMG", ctx);
const groups = [["场景 · 古典", "scene", true], ["场景 · 现代", "scene", false],
  ["立绘 · 古典", "portrait", true], ["立绘 · 现代", "portrait", false]];
let out = "# 生图画风预设样例（16+14+16+12）\n\n";
out += "> 由 `tools/dump_img_styles.js` 从 `RP_SCENEIMG.styleCatalog` 生成；同卡同预设可用 id 显式选择。\n\n";
for(const [title, kind, classic] of groups){
  const cat = S.styleCatalog(kind, classic);
  out += `## ${title}（${cat.length}）\n\n`;
  out += "| id | 名称 | prompt 样例 |\n|---|---|---|\n";
  for(const x of cat) out += `| \`${x.id}\` | ${x.name} | ${x.prompt.replace(/\|/g, "\\|")} |\n`;
  out += "\n";
}
fs.writeFileSync(path.join(root, "docs/reports/img-style-presets.md"), out);
console.log("wrote docs/reports/img-style-presets.md", out.length, "bytes");
