"use strict";
/* T-4（2026-12-13 审计 §2.2/§6.5）：恒真断言清零的元测试。
 * 2026-12-20 p0gate 补盲：除原有三种形态外，补上 || true / && false /
 * assert(.ok)(true) / t(..., 1) 等确定恒真写法；扫描面从 tests/test_*.js
 * 扩到 tests/*.js（含 lib_* 辅助文件）与 e2e/*.mjs。
 * 注释中的同形文本豁免（先剥注释再扫）；本文件自身豁免（规则字面量会自我命中）。 */
const fs = require("fs"), path = require("path");
const HERE = __dirname;

/* 剥掉 // 与 /* *\/ 注释，保留字符串/模板里的内容与换行（行号可对齐）。
 * 简单状态机：遇引号进入字符串态，转义跳过下一个字符。 */
function stripComments(src){
  let out = "", i = 0, q = null;
  while(i < src.length){
    const c = src[i], n = src[i + 1];
    if(q){
      out += c; i++;
      if(c === "\\"){ out += src[i] || ""; i++; continue; }
      if(c === q) q = null;
      continue;
    }
    if(c === '"' || c === "'" || c === "`"){ q = c; out += c; i++; continue; }
    if(c === "/" && n === "/"){ while(i < src.length && src[i] !== "\n") i++; continue; }
    if(c === "/" && n === "*"){ i += 2; while(i < src.length && !(src[i] === "*" && src[i + 1] === "/")){ if(src[i] === "\n") out += "\n"; i++; } i += 2; continue; }
    if(c === "/"){
      /* 正则字面量：其中可能有裸引号（如 /"/g），不先遮掉会让后续字符串状态错位。 */
      const before = out.replace(/\s+$/, "");
      const prev = before.slice(-1);
      const kw = /(?:^|[^\w$])(return|typeof|case|in|of|void|delete|new|throw|else|do)$/.test(before.slice(-24));
      if(before === "" || /[(,=:\[!&|?{};+\-*%~^<>]$/.test(prev) || kw){
        out += " "; i++;
        let cls = false;
        while(i < src.length){
          const e = src[i];
          if(e === "\\"){ out += "  "; i += 2; continue; }
          if(e === "\n"){ out += "\n"; i++; break; }
          if(e === "[") cls = true;
          else if(e === "]") cls = false;
          else if(e === "/" && !cls){ out += " "; i++; break; }
          out += " "; i++;
        }
        continue;
      }
    }
    out += c; i++;
  }
  return out;
}
/* 把字符串/模板字面量的内容抹成空格（保留引号与换行），用于只该在代码区匹配的规则，
 * 避免断言名/正则字面量里的 "|| true" 文本被误报。 */
function maskStrings(src){
  let out = "", i = 0, q = null;
  while(i < src.length){
    const c = src[i];
    if(q){
      if(c === "\\"){ out += "  "; i += 2; continue; }
      if(c === q){ out += c; q = null; i++; continue; }
      out += c === "\n" ? "\n" : " ";
      i++;
      continue;
    }
    if(c === '"' || c === "'" || c === "`"){ q = c; out += c; i++; continue; }
    out += c; i++;
  }
  return out;
}
const RULES = [
  [/\.includes\(\s*(["'])\1\s*\)/g, 'includes("")', false],
  [/\.indexOf\(\s*(["'])\1\s*\)/g, 'indexOf("")', false],
  [/(?:^|[^\w$.])(?:t|T)\s*\(\s*(["'`])[^"'`]*\1\s*,\s*(?:true|1)\s*\)/gm, 't("...", true|1)', false],
  [/\|\|\s*true\b/g, 'cond || true', true],
  [/&&\s*false\b/g, 'cond && false', true],
  [/\bassert\s*(?:\.\s*[A-Za-z_$][\w$]*)?\s*\(\s*(?:true|1)\b/g, 'assert(true)', false],
];
function scan(src){
  const code = stripComments(src), masked = maskStrings(code), hits = [];
  RULES.forEach(function(rule){
    const re = rule[0], hay = rule[2] ? masked : code;
    re.lastIndex = 0;
    let m;
    while((m = re.exec(hay))){
      const line = hay.slice(0, m.index).split("\n").length;
      hits.push({line: line, kind: rule[1], text: m[0].replace(/\s+/g, " ").trim()});
    }
  });
  return hits;
}

let pass = 0, fail = 0;
const t = (n, c, detail)=>{ c ? pass++ : (fail++, console.log("FAIL:", n, detail || "")); };

/* 1) 夹具必须被检出（三种形态各一条，注释里的不计） */
const fixture = fs.readFileSync(path.join(HERE, "fixtures", "vacuous_cases.txt"), "utf8");
const fx = scan(fixture);
t("夹具: 检出 includes(\"\")", fx.some(h => h.kind === 'includes("")'), JSON.stringify(fx));
t("夹具: 检出 indexOf(\"\")", fx.some(h => h.kind === 'indexOf("")'), JSON.stringify(fx));
t("夹具: 检出 t(..., true)", fx.some(h => h.kind === 't("...", true|1)'), JSON.stringify(fx));
t("夹具: 检出 cond || true", fx.some(h => h.kind === 'cond || true'), JSON.stringify(fx));
t("夹具: 检出 cond && false", fx.some(h => h.kind === 'cond && false'), JSON.stringify(fx));
t("夹具: 检出 assert.ok(true)", fx.some(h => h.kind === 'assert(true)'), JSON.stringify(fx));
t("夹具: 检出 t(..., 1)", fx.some(h => h.kind === 't("...", true|1)'), JSON.stringify(fx));
t("夹具: 注释里的同形文本不误报", fx.length === 7, JSON.stringify(fx));

/* 2) 真实用例目录必须干净（本文件自身豁免）。扫描面含 tests/lib_* 与 e2e/。 */
const targets = fs.readdirSync(HERE).filter(f => /\.js$/.test(f) && f !== "test_no_vacuous.js")
  .map(f => ({name: f, file: path.join(HERE, f), root: "tests"}));
const E2E = path.join(HERE, "..", "e2e");
if (fs.existsSync(E2E)) {
  fs.readdirSync(E2E).filter(f => /\.mjs$/.test(f)).forEach(f => {
    targets.push({name: f, file: path.join(E2E, f), root: "e2e"});
  });
}
const bad = [];
targets.forEach(function(tg){
  scan(fs.readFileSync(tg.file, "utf8")).forEach(function(h){
    bad.push(tg.root + "/" + tg.name + ":" + h.line + " " + h.kind);
  });
});
t("tests/*.js + e2e/*.mjs 无恒真断言", bad.length === 0, bad.join(" | "));
t("扫描覆盖到用例（防目录读空）", targets.filter(x => x.root === "tests").length > 200, "文件数 " + targets.length);

/* 3) run_tests 零断言门禁：空断言文件必须被识别为不合格 */
const { hasAssertionCall } = require("../tools/run_tests.js");
const zeroSrc = fs.readFileSync(path.join(HERE, "fixtures", "zero_assert.js"), "utf8");
t("夹具: 零断言文件被判不合格", hasAssertionCall(zeroSrc) === false);
t("夹具: 真实断言调用被判合格", hasAssertionCall('const t=(n,c)=>{}; t("x", 1 > 0);') === true);
t("夹具: 只定义 t 不调用仍不合格", hasAssertionCall('function t(n,c){ return c; } const x=1;') === false);

console.log("no_vacuous:", pass, "pass,", fail, "fail");
process.exit(fail ? 1 : 0);
