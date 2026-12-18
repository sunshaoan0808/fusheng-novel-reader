/* CSS 顶层规则回归：防止少一个 } 把后半文件（背景音乐/段评/小剧场样式）吞进 @media。 */
"use strict";
const assert = require("assert");
const fs = require("fs");
const path = require("path");
const ROOT = path.join(__dirname, "..");
const files = ["www/style.css", "www/ui42.css", "www/world.css", "www/study.css", "www/motion.css", "www/rp/soul_warm.css"];

function stripComments(s){
  return s.replace(/\/\*[\s\S]*?\*\//g, "");
}
function depthSignature(css, needle){
  const src = stripComments(css);
  let depth = 0, i = 0;
  const idx = src.indexOf(needle);
  if(idx < 0) return null;
  for(; i < idx; i++){
    if(src[i] === "{") depth++;
    else if(src[i] === "}") depth--;
  }
  return depth;
}
let pass = 0, fail = 0;
function t(name, fn){
  try{ fn(); pass++; }catch(e){ fail++; console.log("FAIL:", name, "-", (e && e.message) || e); }
}
for(const f of files){
  t(f + " 花括号成对", () => {
    const css = stripComments(fs.readFileSync(path.join(ROOT, f), "utf8"));
    const open = (css.match(/\{/g) || []).length, close = (css.match(/\}/g) || []).length;
    assert.strictEqual(open, close, f + " {=" + open + " }=" + close);
  });
}
t("style.css 的 .bgm-overlay 处于顶层（不嵌套媒体查询）", () => {
  const css = fs.readFileSync(path.join(ROOT, "www/style.css"), "utf8");
  assert.strictEqual(depthSignature(css, ".bgm-overlay{"), 0);
});
t("style.css 的 .pc-panel 处于顶层", () => {
  const css = fs.readFileSync(path.join(ROOT, "www/style.css"), "utf8");
  assert.strictEqual(depthSignature(css, ".pc-panel{"), 0);
});
t("style.css 的 .tface-overlay 处于顶层", () => {
  const css = fs.readFileSync(path.join(ROOT, "www/style.css"), "utf8");
  assert.strictEqual(depthSignature(css, ".tface-overlay{"), 0);
});
console.log("css_toplevel: " + pass + " pass, " + fail + " fail");
process.exit(fail ? 1 : 0);
