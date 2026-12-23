#!/usr/bin/env node
/* 生成 tsc checkJs 用的全局声明 www/types/globals.generated.d.ts（勿手改）。
 *
 * 为什么需要它：www/ 是不经打包、靠 <script> 顺序共享全局的浏览器脚本，几种跨文件共享方式
 * tsc 都推断不出「全局名」：
 *   1) `window.foo = function(){}` —— expando 只进 typeof globalThis（不进 Window 接口），裸名 `foo`
 *      在别的文件里仍是 TS2304；
 *   2) UMD 尾巴 `if(typeof module!=="undefined") module.exports = X;` —— tsc 据此把整个文件当成
 *      CommonJS 模块（module 设置 / moduleDetection 都拦不住），文件顶层 `var/function X` 不再进全局；
 *   3) IIFE 根别名 `(function(root){ root.X = api; })(window)` —— 同 1，且 tsc 连 expando 都看不到。
 * 零侵入做法：不改任何运行时代码，由本脚本扫描源码生成 `declare var` 声明。
 *
 * 类型来源优先级：
 *   a) UMD 导出：`module.exports = X` / `{a, b}` 速记 → `typeof import("<文件>")`，调用点照常有检查；
 *   b) 右值类型打印：`window.X = <expr>` / `root.X = <expr>` → 用 checker 把右值类型**打印**成结构化类型串。
 *      不能写 `typeof window.X`：window 是 `Window & typeof globalThis`，而本声明自己就在 globalThis 里，
 *      必然自引用（TS2502，且会被 skipLibCheck 静音成 any——前一轮就栽在这里）；
 *   c) 以上都解析不了 → 无类型 `declare var X;`（= any，至少名字可解析；核心模块再手写 JSDoc）。
 *
 * 自校验：生成后以 skipLibCheck=false 重新建 program，只看本文件的诊断；哪条声明报错就把那条退回 any
 * 重生成（最多 3 轮），仍有错则非零退出——生成物里的坏引用不允许静默存在。
 *
 * 用法：node tools/gen_tsc_globals.js        （typecheck.js 会先自动跑一遍）
 * 依赖：devDependency typescript（仅开发期；运行时零依赖不变）。 */
"use strict";
const fs = require("fs");
const path = require("path");
const ts = require("typescript");

const ROOT = path.join(__dirname, "..");
const OUT = path.join(ROOT, "www", "types", "globals.generated.d.ts");
const TYPES_DIR = path.join(ROOT, "www", "types");

function loadProgram(override) {
  const cfgPath = path.join(ROOT, "tsconfig.json");
  const cfg = ts.readConfigFile(cfgPath, ts.sys.readFile);
  if (cfg.error) throw new Error(ts.flattenDiagnosticMessageText(cfg.error.messageText, "\n"));
  const parsed = ts.parseJsonConfigFileContent(cfg.config, ts.sys, ROOT);
  return ts.createProgram({ rootNames: parsed.fileNames, options: { ...parsed.options, ...(override || {}) } });
}

/* ---------- 语法工具 ---------- */
function isGlobalObj(id) {
  return ts.isIdentifier(id) && (id.text === "window" || id.text === "globalThis");
}
/** UMD 尾巴里无全局时的空兜底：`typeof globalThis !== "undefined" ? globalThis : null / undefined / {}` */
function isNullishFallback(n) {
  if (ts.isParenthesizedExpression(n)) return isNullishFallback(n.expression);
  return n.kind === ts.SyntaxKind.NullKeyword
    || (ts.isIdentifier(n) && n.text === "undefined")
    || (ts.isObjectLiteralExpression(n) && n.properties.length === 0);
}
/** IIFE 实参是否指全局：window / globalThis / this / (typeof window!=="undefined" ? window : globalThis|null) */
function isGlobalExpr(n) {
  if (ts.isParenthesizedExpression(n) || ts.isAsExpression(n) || ts.isNonNullExpression(n)) return isGlobalExpr(n.expression);
  if (ts.isIdentifier(n)) return n.text === "window" || n.text === "globalThis" || n.text === "self";
  if (n.kind === ts.SyntaxKind.ThisKeyword) return true;
  if (ts.isConditionalExpression(n)) {
    return (isGlobalExpr(n.whenTrue) && (isGlobalExpr(n.whenFalse) || isNullishFallback(n.whenFalse)))
      || (isGlobalExpr(n.whenFalse) && isNullishFallback(n.whenTrue));
  }
  return false;
}
function isModuleExports(node) {
  return ts.isPropertyAccessExpression(node) && ts.isIdentifier(node.name) && node.name.text === "exports"
    && ts.isIdentifier(node.expression) && node.expression.text === "module";
}
function bindingNames(name) {
  if (ts.isIdentifier(name)) return [name.text];
  if (ts.isObjectBindingPattern(name) || ts.isArrayBindingPattern(name)) {
    return name.elements.map((e) => (ts.isBindingElement(e) ? bindingNames(e.name) : [])).flat();
  }
  return [];
}
/** 顶层已声明的名字（var/let/const/function/class）——全局脚本里这些本来就是全局的 */
function topLevelNames(sf) {
  const out = new Set();
  for (const st of sf.statements) {
    if (ts.isVariableStatement(st)) {
      for (const d of st.declarationList.declarations) bindingNames(d.name).forEach((n) => out.add(n));
    } else if ((ts.isFunctionDeclaration(st) || ts.isClassDeclaration(st)) && st.name) {
      out.add(st.name.text);
    }
  }
  return out;
}
/** interface Window { X: T } 里已声明的成员名（手写 ambient.d.ts），避免生成物与之重复定义 */
function windowMembers(sf) {
  const out = new Set();
  for (const st of sf.statements) {
    if (ts.isInterfaceDeclaration(st) && st.name.text === "Window") {
      for (const m of st.members) if (m.name && ts.isIdentifier(m.name)) out.add(m.name.text);
    }
  }
  return out;
}
/** 「指向全局对象的局部名」：IIFE `(function(root){...})(window)` 的形参、`var root = window;`。按符号身份收集 */
function collectGlobalAliases(sf, checker) {
  const syms = new Set();
  const add = (id) => { if (id) { const s = checker.getSymbolAtLocation(id); if (s) syms.add(s); } };
  const visit = (n) => {
    if (ts.isCallExpression(n) && n.arguments.length && isGlobalExpr(n.arguments[0])) {
      const callee = ts.isParenthesizedExpression(n.expression) ? n.expression.expression : n.expression;
      if ((ts.isFunctionExpression(callee) || ts.isArrowFunction(callee)) && callee.parameters.length) add(callee.parameters[0].name);
    }
    if (ts.isVariableDeclaration(n) && ts.isIdentifier(n.name) && n.initializer && isGlobalExpr(n.initializer)) add(n.name);
    ts.forEachChild(n, visit);
  };
  visit(sf);
  return syms;
}

/* ---------- 扫描 ---------- */
function scanFile(sf, rel, checker, aliases) {
  const info = { rel, isModule: !!sf.commonJsModuleIndicator, exportIdent: null, shorthand: new Set(),
    assigns: [], windowReads: new Set() };
  const isRoot = (id) => isGlobalObj(id) || (ts.isIdentifier(id) && aliases.has(checker.getSymbolAtLocation(id)));
  const visit = (n) => {
    if (ts.isBinaryExpression(n) && n.operatorToken.kind === ts.SyntaxKind.EqualsToken) {
      const lhs = n.left;
      if (isModuleExports(lhs)) {
        if (ts.isIdentifier(n.right)) info.exportIdent = n.right.text;
        else if (ts.isObjectLiteralExpression(n.right)) {
          for (const p of n.right.properties) if (ts.isShorthandPropertyAssignment(p)) info.shorthand.add(p.name.text);
        }
      } else if (ts.isPropertyAccessExpression(lhs) && isRoot(lhs.expression) && ts.isIdentifier(lhs.name)) {
        info.assigns.push({ name: lhs.name.text, rhs: ts.isIdentifier(n.right) ? n.right.text : null,
          viaAlias: !isGlobalObj(lhs.expression), rhsNode: n.right });
      }
    }
    if (ts.isPropertyAccessExpression(n) && isGlobalObj(n.expression) && ts.isIdentifier(n.name)
      && !(n.parent && ts.isBinaryExpression(n.parent) && n.parent.left === n)) {
      info.windowReads.add(n.name.text);
    }
    ts.forEachChild(n, visit);
  };
  visit(sf);
  return info;
}

/* ---------- 类型打印 ---------- */
const TYPE_FLAGS = ts.TypeFormatFlags.NoTruncation | ts.TypeFormatFlags.InTypeAlias
  | ts.TypeFormatFlags.WriteTypeArgumentsOfSignature;
/** 右值类型 → 可写进 d.ts 的类型串。字面量按 tsc 对 expando 的实际行为 widening（`window.X = true` 的
 *  X 是 boolean 不是 true，否则后续 `X = false` 会报 TS2322 假阳性）。不能落到文字的交给自校验兜底。 */
function typeTextOf(node, checker) {
  const t = checker.getTypeAtLocation(node);
  if (t.flags & ts.TypeFlags.BooleanLiteral) return "boolean";
  if (t.flags & (ts.TypeFlags.StringLiteral | ts.TypeFlags.StringMapping)) return "string";
  if (t.flags & ts.TypeFlags.NumberLiteral) return "number";
  if (t.flags & ts.TypeFlags.BigIntLiteral) return "bigint";
  return checker.typeToString(t, node, TYPE_FLAGS).replace(/\s+/g, " ").trim();
}

/* ---------- 生成 ---------- */
function build(infos, files, checker, relOf, declared, declaredWin, fallback) {
  const lines = [], winLines = [];
  const seen = new Set(), seenWin = new Set(), typed = new Set();
  const emit = (name, type, src) => {
    if (seen.has(name)) return;
    seen.add(name);
    if (fallback.has(name)) type = null;
    if (type) typed.add(name);
    lines.push(`declare var ${name}${type ? ": " + type : ""};${src ? " // " + src : ""}`);
  };
  const emitWin = (name, type, src) => {
    if (seenWin.has(name) || declaredWin.has(name)) return;
    seenWin.add(name);
    winLines.push(`  ${name}: ${type};${src ? " // " + src : ""}`);
  };
  for (const info of infos) {
    const isMod = info.isModule;
    const T = isMod ? `typeof import("${info.rel}")` : null;
    const exported = [];
    if (isMod && info.exportIdent) exported.push(info.exportIdent);
    if (isMod) info.shorthand.forEach((s) => exported.push(s));
    const viaWindow = new Set();
    for (const a of info.assigns) {
      if (declared.has(a.name)) continue;
      if (!isMod && !a.viaAlias) {
        // 1) 直接 window.X = <expr>（全局脚本）：右值类型打印
        emit(a.name, typeTextOf(a.rhsNode, checker), `${info.rel}.js → ${a.name}`);
      } else if (T && a.rhs && a.rhs === info.exportIdent) { emit(a.name, T, `${info.rel}.js → ${a.name}`); viaWindow.add(a.name); }
      else if (T && a.rhs && info.shorthand.has(a.rhs)) { emit(a.name, `${T}.${a.rhs}`, `${info.rel}.js → ${a.name}`); viaWindow.add(a.rhs); }
      else if (exported.includes(a.name)) { viaWindow.add(a.name); }
      else if (!isMod && a.viaAlias) {
        // 3) IIFE 根别名 root.X = <expr>：同样打印右值类型（api 多为 IIFE 内局部对象，能落成结构化字面量）
        emit(a.name, typeTextOf(a.rhsNode, checker), `${info.rel}.js → ${a.name}（根别名）`);
      } else emit(a.name, null, `${a.name} (${info.rel}.js)`);
    }
    // 顶层 var X + module.exports = X、且没挂 window：浏览器里顶层 var 本来就是全局名。
    // IIFE 内的局部名（如 fspk_*.js 里的 API）不是浏览器全局，跳过。
    // 同理，UMD 文件里附带声明的顶层 `var RP_*/ND_*/FSPK_*/LLM_*`（如 ambient.js 里的 RP_LETTERS）在浏览器里也是全局。
    if (isMod) {
      const sf = files.find((f) => relOf(f) === info.rel);
      const tops = topLevelNames(sf);
      for (const name of exported) {
        if (viaWindow.has(name) || declared.has(name) || !tops.has(name)) continue;
        emit(name, info.shorthand.has(name) ? `${T}.${name}` : T, `${info.rel}.js (UMD 导出)`);
      }
      for (const st of sf.statements) {
        if (!ts.isVariableStatement(st) || (st.declarationList.flags & (ts.NodeFlags.Let | ts.NodeFlags.Const))) continue;
        for (const d of st.declarationList.declarations) {
          if (!ts.isIdentifier(d.name) || !/^(RP|ND|FSPK|LLM)_[A-Z0-9_]+$/.test(d.name.text)) continue;
          const nm = d.name.text;
          if (seen.has(nm) || declared.has(nm)) continue;
          emit(nm, d.initializer ? typeTextOf(d.initializer, checker) : null, `${info.rel}.js (UMD 顶层 var)`);
        }
      }
    }
    if (!isMod) {
      // window.X 读取的是全局脚本顶层 var：浏览器里 var 即 window 属性（let/const 不是，那种写法是运行时 bug，不替它圆）
      const globalVars = info.globalVars;
      for (const r of info.windowReads) {
        if (declared.has(r) || declaredWin.has(r)) continue;
        if (globalVars.has(r)) emitWin(r, `typeof ${r}`, `window.${r} ← 全局脚本顶层 var`);
        else if (seen.has(r)) emitWin(r, `typeof ${r}`, `window.${r} (${info.rel}.js)`);
      }
    }
  }
  lines.sort((a, b) => a.replace(/^declare var /, "").localeCompare(b.replace(/^declare var /, "")));
  winLines.sort((a, b) => a.trim().localeCompare(b.trim()));
  const header = `/* 自动生成，勿手改：node tools/gen_tsc_globals.js
 * 来源：window.X = … / globalThis.X = … / IIFE 根别名 root.X = … 的赋值，与 UMD 尾巴 module.exports = X。
 * 类型来源：typeof import("<文件>") 复用模块导出推断；其余为右值类型打印（不能写 typeof window.X，会自引用）；
 * 无类型 = any（名字可解析但不检查，多半是右值类型落不到文字，已由自校验退回）。
 * 手写的环境注入/幻影全局见 www/types/ambient.d.ts。内容只随源码变化。 */\n`;
  let out = header + lines.join("\n") + "\n";
  if (winLines.length) out += "\n/* window.X 读取的全局脚本顶层 var（var 即 window 属性；let/const 不是，故不收录） */\ninterface Window {\n" + winLines.join("\n") + "\n}\n";
  return { text: out, count: lines.length, typed: typed.size, win: winLines.length };
}

/** 以 skipLibCheck=false 重建 program，只取本文件诊断，返回报错的声明名 */
function validate() {
  const prog = loadProgram({ skipLibCheck: false });
  const diags = ts.getPreEmitDiagnostics(prog).filter((d) => d.file && d.file.fileName === OUT);
  const names = new Set();
  for (const d of diags) {
    const line = d.file.getText().split(/\r?\n/)[d.file.getLineAndCharacterOfPosition(d.start).line] || "";
    const m = line.match(/^declare var ([A-Za-z_$][\w$]*)/);
    names.add(m ? m[1] : "__header__");
  }
  return { count: diags.length, names, sample: diags.slice(0, 5).map((d) => ts.flattenDiagnosticMessageText(d.messageText, " ")) };
}

function main() {
  const program = loadProgram();
  const checker = program.getTypeChecker(); // 绑定全部源文件：commonJsModuleIndicator 在绑定期才落上
  const www = path.join(ROOT, "www") + path.sep;
  const files = program.getSourceFiles().filter((f) => !f.isDeclarationFile && f.fileName.startsWith(www));
  const declared = new Set(); // 全局脚本顶层 + 手写 d.ts 里已声明的名字（不含上一轮生成物，避免自我反馈）
  const declaredWin = new Set();
  for (const f of program.getSourceFiles()) {
    if (f.isDeclarationFile && f.fileName.startsWith(www) && f.fileName !== OUT) {
      topLevelNames(f).forEach((n) => declared.add(n));
      windowMembers(f).forEach((n) => declaredWin.add(n));
    }
  }
  for (const f of files) if (!f.commonJsModuleIndicator) topLevelNames(f).forEach((n) => declared.add(n));
  const relOf = (f) => path.relative(TYPES_DIR, f.fileName).replace(/\\/g, "/").replace(/\.js$/, "");
  const infos = files.map((f) => {
    const info = scanFile(f, relOf(f), checker, collectGlobalAliases(f, checker));
    info.globalVars = new Set();
    if (!info.isModule) {
      for (const st of f.statements) {
        if (!ts.isVariableStatement(st) || (st.declarationList.flags & (ts.NodeFlags.Let | ts.NodeFlags.Const))) continue;
        for (const d of st.declarationList.declarations) bindingNames(d.name).forEach((n) => info.globalVars.add(n));
      }
    }
    return info;
  });

  let fallback = new Set(), result, last;
  for (let round = 1; round <= 3; round++) {
    result = build(infos, files, checker, relOf, declared, declaredWin, fallback);
    fs.writeFileSync(OUT, result.text);
    last = validate();
    if (last.count === 0) break;
    const bad = [...last.names].filter((n) => n !== "__header__");
    console.warn(`[gen_tsc_globals] 第 ${round} 轮自校验：生成物 ${last.count} 条诊断，${bad.length} 个名字退回 any`);
    if (!bad.length || bad.every((n) => fallback.has(n))) break; // 无新名字可退：剩下的是结构性问题，交出去报错
    bad.forEach((n) => fallback.add(n));
  }
  if (last.count) {
    console.error(`[gen_tsc_globals] 生成物自校验失败（skipLibCheck=false）：${last.count} 条`);
    last.sample.forEach((s) => console.error("  - " + s));
    process.exit(1);
  }
  const untyped = result.count - result.typed;
  console.log(`[gen_tsc_globals] ${result.count} 条声明 → ${path.relative(ROOT, OUT)}（带类型 ${result.typed}，any ${untyped}，Window 增强 ${result.win}，退回 any ${fallback.size}）`);
}

main();
