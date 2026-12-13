"use strict";
/* T-4（2026-12-13 审计 §2.2/§6.5）：恒真断言清零的元测试。
 * 禁止三种形态再入仓：
 *   1) x.includes("")        —— 对任何字符串恒为 true；
 *   2) x.indexOf("")         —— 对任何字符串恒为 0；
 *   3) t("名字", true)       —— 第二个参数恒真，断言与被测代码无关。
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
    out += c; i++;
  }
  return out;
}
const RULES = [
  [/\.includes\(\s*(["'])\1\s*\)/g, 'includes("")'],
  [/\.indexOf\(\s*(["'])\1\s*\)/g, 'indexOf("")'],
  [/(?:^|[^\w$.])t\s*\(\s*(["'`])[^"'`]*\1\s*,\s*true\s*\)/gm, 't("...", true)'],
];
function scan(src){
  const code = stripComments(src), hits = [];
  RULES.forEach(function(rule){
    const re = rule[0];
    re.lastIndex = 0;
    let m;
    while((m = re.exec(code))){
      const line = code.slice(0, m.index).split("\n").length;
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
t("夹具: 检出 t(..., true)", fx.some(h => h.kind === 't("...", true)'), JSON.stringify(fx));
t("夹具: 注释里的同形文本不误报", fx.length === 3, JSON.stringify(fx));

/* 2) 真实用例目录必须干净（本文件自身豁免） */
const files = fs.readdirSync(HERE).filter(f => /\.js$/.test(f) && f !== "test_no_vacuous.js");
const bad = [];
files.forEach(function(f){
  scan(fs.readFileSync(path.join(HERE, f), "utf8")).forEach(function(h){
    bad.push(f + ":" + h.line + " " + h.kind);
  });
});
t("tests/*.js 无恒真断言（includes(\"\")/indexOf(\"\")/t(..., true)）", bad.length === 0, bad.join(" | "));
t("扫描覆盖到用例（防目录读空）", files.length > 200, "文件数 " + files.length);

console.log("no_vacuous:", pass, "pass,", fail, "fail");
process.exit(fail ? 1 : 0);
