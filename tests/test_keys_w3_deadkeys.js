/* W3 死键清理静态守卫：nd_study_agreement_v1 / nd_possess_return
 * 两键全仓无读取点，源文件删除 setItem 后不应再出现；
 * 生成物 www/startup.js 由 W6 统一重建，不在本测试扫描范围。 */
"use strict";
const fs = require("fs"), path = require("path"), assert = require("assert");

const WWW = "www";
const KEYS = ["nd_study_agreement_v1", "nd_possess_return"];
const SOURCE_FILES = [
  "www/js/app_study_router.js",
  "www/rp/soul_config.js"
];

function walk(dir, out){
  for(const ent of fs.readdirSync(dir, { withFileTypes: true })){
    const p = path.join(dir, ent.name);
    if(ent.isDirectory()){ walk(p, out); continue; }
    if(!/\.(js|cjs|mjs|html|json)$/.test(ent.name)) continue;
    if(p === path.join("www", "startup.js")) continue; /* 生成物，W6 重建 */
    out.push(p);
  }
  return out;
}

const tests = [];
const t = (name, fn) => tests.push([name, fn]);

t("两个源文件不再含死键 setItem 写入", () => {
  for(const rel of SOURCE_FILES){
    const src = fs.readFileSync(rel, "utf8");
    for(const key of KEYS){
      const re = new RegExp("setItem\\s*\\(\\s*[\"']" + key + "[\"']");
      assert(!re.test(src), rel + " 仍含 setItem(" + key + ")");
    }
  }
});

t("全仓 www 源文件（排除 startup.js 生成物）无两键写入点", () => {
  const files = walk(WWW, []);
  const bad = [];
  for(const f of files){
    const src = fs.readFileSync(f, "utf8");
    for(const key of KEYS){
      const re = new RegExp("(?:setItem|getItem|removeItem)\\s*\\(\\s*[\"']" + key + "[\"']");
      if(re.test(src)) bad.push(f + " -> " + key);
    }
  }
  assert.deepEqual(bad, [], "发现残留 localStorage 操作: " + bad.join(", "));
});

t("两源文件不再出现死键字面量（避免死引用残留）", () => {
  for(const rel of SOURCE_FILES){
    const src = fs.readFileSync(rel, "utf8");
    for(const key of KEYS){
      assert(!src.includes(key), rel + " 仍含死键字面量 " + key);
    }
  }
});

let fail = 0;
for(const [name, fn] of tests){
  try{ fn(); console.log("ok - " + name); }
  catch(e){ fail++; console.log("FAIL - " + name + ": " + (e && e.message || e)); }
}
console.log((tests.length - fail) + " pass, " + fail + " fail");
process.exit(fail ? 1 : 0);
