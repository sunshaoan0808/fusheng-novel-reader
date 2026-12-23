/* innerHTML 赋值点审计扫描器（只读，不改业务代码）
 * 用法：
 *   node tools/scan_innerhtml.js            摘要 + C 类逐条
 *   node tools/scan_innerhtml.js --full     额外列出 D 类（待人工判）
 *   node tools/scan_innerhtml.js --json     输出完整 JSON（含每点分类/表达式/行号）
 *
 * 扫描范围（GLM 体检 P0 拆分单口径）：
 *   www/js/**\/*.js、www/rp/**\/*.js、www/app.js、www/index.html（只取内联 <script>）
 *
 * 分类口径（赋值点 = `.innerHTML =` / `.innerHTML +=`；不含 outerHTML/insertAdjacentHTML）：
 *   A 纯静态字面量：右侧只有字符串/模板字面量，无任何插值或动态拼接。
 *   B 已转义/已审安全出口：动态部分全部经 escH/esc/jq/jqJ/escA/escHtml/encodeURIComponent
 *     等转义函数，或 icon()/md()/renderAnnotated 等已审安全 HTML 出口；纯数字/常量大白话
 *     表达式（比较、枚举、数值）也归 B（不会把自由文本直接写进 HTML）。
 *   C 裸插值：模板 `${x}` 或字符串拼接里存在未经转义/未登记安全出口的动态表达式。
 *     注意：`${已拼好的HTML变量}` 也归 C（变量来源由人工在清单里判）。
 *   D 待人工判：右侧是裸变量/未知函数调用/无 HTML 字面量结构的黑盒表达式（来源不明）。
 *
 * 对齐说明：tests/test_xss_guard.js 统计的是「插值表达式」（含 outerHTML 与
 * insertAdjacentHTML，且把 app 拆分段合并记到 app.js 名下）；本脚本统计的是
 * 「innerHTML 赋值点」，两者口径不同，详见 docs/innerhtml-audit.md。
 */
"use strict";
const fs = require("fs");
const path = require("path");

const ROOT = path.resolve(__dirname, "..");
const WWW = path.join(ROOT, "www");

/* ── 词法遮罩：把注释/字符串/模板文本抹成空格，保留长度与换行（含模板 ${} 内代码） ── */
function maskCode(src) {
  let out = "", i = 0;
  const n = src.length;
  const stack = [{ m: "code", depth: 0 }];
  const blank = c => (c === "\n" ? "\n" : " ");
  while (i < n) {
    const top = stack[stack.length - 1];
    const c = src[i], d = src[i + 1];
    if (top.m === "code") {
      if (c === "/" && d === "/") {
        while (i < n && src[i] !== "\n") { out += " "; i++; }
        continue;
      }
      if (c === "/" && d === "*") {
        while (i < n && !(src[i] === "*" && src[i + 1] === "/")) { out += blank(src[i]); i++; }
        out += "  "; i += 2;
        continue;
      }
      if (c === "/") {
        let j = out.length - 1;
        while (j >= 0 && /\s/.test(out[j])) j--;
        const prev = j >= 0 ? out[j] : "";
        const before = out.slice(Math.max(0, j - 10), j + 1);
        const kw = /(?:^|[^\w$])(return|typeof|case|in|of|void|delete|new|throw|else|do)$/.test(before);
        if (prev === "" || /[(,=:\[!&|?{};+\-*%~^<>]/.test(prev) || kw) {
          out += " "; i++;
          let cls = false;
          while (i < n) {
            const e = src[i];
            if (e === "\\") { out += "  "; i += 2; continue; }
            if (e === "\n") break;
            if (e === "[") cls = true;
            else if (e === "]") cls = false;
            else if (e === "/" && !cls) { out += " "; i++; break; }
            out += " "; i++;
          }
          continue;
        }
      }
      if (c === "'" || c === '"' || c === "`") {
        stack.push({ m: c });
        out += c; i++;
        continue;
      }
      if (c === "{") { top.depth++; out += c; i++; continue; }
      if (c === "}") {
        if (top.depth === 0 && stack.length > 1) { stack.pop(); out += c; i++; continue; }
        top.depth--; out += c; i++; continue;
      }
      out += c; i++;
      continue;
    }
    if (c === "\\") { out += "  "; i += 2; continue; }
    if (top.m === "`" && c === "$" && d === "{") {
      stack.push({ m: "code", depth: 0 });
      out += "${"; i += 2;
      continue;
    }
    if (c === top.m) { stack.pop(); out += c; i++; continue; }
    if ((top.m === "'" || top.m === '"') && c === "\n") { stack.pop(); out += c; i++; continue; }
    out += blank(c); i++;
  }
  return out;
}

/* ── 词法辅助 ── */
function skipString(src, i) {
  const q = src[i];
  i++;
  while (i < src.length) {
    const c = src[i];
    if (c === "\\") { i += 2; continue; }
    if (c === q) return i + 1;
    if (c === "\n") return i;
    i++;
  }
  return i;
}
function skipTemplate(src, i) {
  /* src[i] === '`'，返回闭合反引号后一位 */
  i++;
  while (i < src.length) {
    const c = src[i];
    if (c === "\\") { i += 2; continue; }
    if (c === "`") return i + 1;
    if (c === "$" && src[i + 1] === "{") {
      i += 2;
      let depth = 1;
      while (i < src.length && depth) {
        const e = src[i];
        if (e === "\\") { i += 2; continue; }
        if (e === "'" || e === '"') { i = skipString(src, i); continue; }
        if (e === "`") { i = skipTemplate(src, i); continue; }
        if (e === "/" && src[i + 1] === "/") { while (i < src.length && src[i] !== "\n") i++; continue; }
        if (e === "/" && src[i + 1] === "*") { i += 2; while (i < src.length && !(src[i] === "*" && src[i + 1] === "/")) i++; i += 2; continue; }
        if (e === "{") depth++;
        else if (e === "}") depth--;
        i++;
      }
      continue;
    }
    i++;
  }
  return i;
}
function skipRegex(src, i, prevSig, before) {
  /* 返回 {end, ok}；/ 开头。prevSig 为上一有效字符，before 为最近少量代码文本 */
  const kw = /(?:^|[^\w$])(return|typeof|case|in|of|void|delete|new|throw|else|do)$/.test(before || "");
  const can = prevSig === "" || /[(,=:\[!&|?{};+\-*%~^<>]/.test(prevSig) || kw;
  if (!can) return { end: i + 1, ok: false };
  let j = i + 1, cls = false;
  while (j < src.length) {
    const c = src[j];
    if (c === "\\") { j += 2; continue; }
    if (c === "\n") return { end: j, ok: false };
    if (c === "[") cls = true;
    else if (c === "]") cls = false;
    else if (c === "/" && !cls) {
      j++;
      while (j < src.length && /[a-z]/i.test(src[j])) j++;
      return { end: j, ok: true };
    }
    j++;
  }
  return { end: src.length, ok: false };
}

/* 从 `=` 后提取赋值右侧表达式（到顶层 ; 或 ASI 换行结束） */
function extractRhs(src, start) {
  let i = start;
  const n = src.length;
  while (i < n) {
    const c = src[i];
    if (c === " " || c === "\t" || c === "\r" || c === "\n") { i++; continue; }
    if (c === "/" && src[i + 1] === "/") { while (i < n && src[i] !== "\n") i++; continue; }
    if (c === "/" && src[i + 1] === "*") { i += 2; while (i < n && !(src[i] === "*" && src[i + 1] === "/")) i++; i += 2; continue; }
    break;
  }
  const rhsStart = i;
  let depth = 0, prevSig = "", before = "";
  while (i < n) {
    const c = src[i];
    if (c === "'" || c === '"') { i = skipString(src, i); prevSig = c; before = (before + c).slice(-12); continue; }
    if (c === "`") { i = skipTemplate(src, i); prevSig = "`"; before = (before + "`").slice(-12); continue; }
    if (c === "/" && src[i + 1] === "/") { while (i < n && src[i] !== "\n") i++; continue; }
    if (c === "/" && src[i + 1] === "*") { i += 2; while (i < n && !(src[i] === "*" && src[i + 1] === "/")) i++; i += 2; continue; }
    if (c === "/") {
      const r = skipRegex(src, i, prevSig, before);
      if (r.ok) { i = r.end; prevSig = "/"; before = (before + "/").slice(-12); continue; }
    }
    if (c === "(" || c === "[" || c === "{") { depth++; prevSig = c; before = (before + c).slice(-12); i++; continue; }
    if (c === ")" || c === "]" || c === "}") {
      if (depth === 0) break;
      depth--; prevSig = c; before = (before + c).slice(-12); i++; continue;
    }
    if (depth === 0 && c === ";") break;
    if (depth === 0 && c === ",") break; /* 赋值作为实参时 */
    if (depth === 0 && c === "\n") {
      /* ASI：上一行像完整表达式，且下一行不是续接运算符则结束 */
      const prev = prevSig;
      let k = i + 1;
      while (k < n && /\s/.test(src[k])) k++;
      const next = src[k] || "";
      const contPrev = /[=+\-*/%&|^!?:<>,.([{]/.test(prev);
      const contNext = /[.+?:|&)\],}]/.test(next) || /^(?:\?\.|=>)/.test(src.slice(k, k + 2));
      if (!contPrev && !contNext) break;
      i++;
      continue;
    }
    if (!/\s/.test(c)) { prevSig = c; before = (before + c).slice(-12); }
    i++;
  }
  let rhs = src.slice(rhsStart, i).trim();
  if (rhs.endsWith(";")) rhs = rhs.slice(0, -1).trim();
  return { rhs, end: i };
}

/* 顶层按二元 + 切串接项（尊重括号/字符串/模板/注释/正则） */
function splitTopPlus(expr) {
  const out = [];
  let start = 0, depth = 0, i = 0, prevSig = "", before = "";
  while (i < expr.length) {
    const c = expr[i];
    if (c === "'" || c === '"') { i = skipString(expr, i); prevSig = c; before = (before + c).slice(-12); continue; }
    if (c === "`") { i = skipTemplate(expr, i); prevSig = "`"; before = (before + "`").slice(-12); continue; }
    if (c === "/" && expr[i + 1] === "/") { while (i < expr.length && expr[i] !== "\n") i++; continue; }
    if (c === "/" && expr[i + 1] === "*") { i += 2; while (i < expr.length && !(expr[i] === "*" && expr[i + 1] === "/")) i++; i += 2; continue; }
    if (c === "/") {
      const r = skipRegex(expr, i, prevSig, before);
      if (r.ok) { i = r.end; prevSig = "/"; before = (before + "/").slice(-12); continue; }
    }
    if (c === "(" || c === "[" || c === "{") { depth++; prevSig = c; i++; before = (before + c).slice(-12); continue; }
    if (c === ")" || c === "]" || c === "}") { depth--; prevSig = c; i++; before = (before + c).slice(-12); continue; }
    if (depth === 0 && c === "+" && expr[i + 1] !== "+" && expr[i - 1] !== "+") {
      out.push(expr.slice(start, i));
      start = i + 1; i++; prevSig = "+"; before = (before + "+").slice(-12); continue;
    }
    if (!/\s/.test(c)) { prevSig = c; before = (before + c).slice(-12); }
    i++;
  }
  out.push(expr.slice(start));
  return out.map(s => s.trim()).filter(Boolean);
}

/* 顶层按多字符分隔切（用于 || / && / ??） */
function splitTopOps(expr, ops) {
  const out = [];
  let start = 0, depth = 0, i = 0, prevSig = "", before = "";
  while (i < expr.length) {
    const c = expr[i];
    if (c === "'" || c === '"') { i = skipString(expr, i); continue; }
    if (c === "`") { i = skipTemplate(expr, i); continue; }
    if (c === "/" && expr[i + 1] === "/") { while (i < expr.length && expr[i] !== "\n") i++; continue; }
    if (c === "/" && expr[i + 1] === "*") { i += 2; while (i < expr.length && !(expr[i] === "*" && expr[i + 1] === "/")) i++; i += 2; continue; }
    if (c === "/") {
      const r = skipRegex(expr, i, prevSig, before);
      if (r.ok) { i = r.end; continue; }
    }
    if (c === "(" || c === "[" || c === "{") { depth++; i++; continue; }
    if (c === ")" || c === "]" || c === "}") { depth--; i++; continue; }
    if (depth === 0) {
      let matched = null;
      for (const op of ops) {
        if (expr.startsWith(op, i)) { matched = op; break; }
      }
      if (matched) {
        out.push(expr.slice(start, i));
        i += matched.length; start = i;
        continue;
      }
    }
    if (!/\s/.test(c)) { prevSig = c; before = (before + c).slice(-12); }
    i++;
  }
  out.push(expr.slice(start));
  return out.map(s => s.trim()).filter(Boolean);
}

/* 顶层三元拆解：返回 {cond, yes, no} 或 null */
function splitTernary(expr) {
  let depth = 0, i = 0, qIdx = -1, prevSig = "", before = "";
  while (i < expr.length) {
    const c = expr[i];
    if (c === "'" || c === '"') { i = skipString(expr, i); continue; }
    if (c === "`") { i = skipTemplate(expr, i); continue; }
    if (c === "/" && expr[i + 1] === "/") { while (i < expr.length && expr[i] !== "\n") i++; continue; }
    if (c === "/" && expr[i + 1] === "*") { i += 2; while (i < expr.length && !(expr[i] === "*" && expr[i + 1] === "/")) i++; i += 2; continue; }
    if (c === "/") {
      const r = skipRegex(expr, i, prevSig, before);
      if (r.ok) { i = r.end; continue; }
    }
    if (c === "(" || c === "[" || c === "{") { depth++; i++; continue; }
    if (c === ")" || c === "]" || c === "}") { depth--; i++; continue; }
    if (depth === 0 && c === "?" && expr[i + 1] !== "?" && expr[i + 1] !== "." && expr[i - 1] !== "?") {
      if (qIdx < 0) qIdx = i; /* 嵌套三元由后续配对循环按 ? : 计数处理 */
    }
    if (!/\s/.test(c)) { prevSig = c; before = (before + c).slice(-12); }
    i++;
  }
  if (qIdx < 0) return null;
  /* 从 qIdx 后找顶层配对 :（跳过嵌套 ? :） */
  let depth2 = 0, tern = 0, j = qIdx + 1;
  while (j < expr.length) {
    const c = expr[j];
    if (c === "'" || c === '"') { j = skipString(expr, j); continue; }
    if (c === "`") { j = skipTemplate(expr, j); continue; }
    if (c === "/" && expr[j + 1] === "/") { while (j < expr.length && expr[j] !== "\n") j++; continue; }
    if (c === "/" && expr[j + 1] === "*") { j += 2; while (j < expr.length && !(expr[j] === "*" && expr[j + 1] === "/")) j++; j += 2; continue; }
    if (c === "(" || c === "[" || c === "{") { depth2++; j++; continue; }
    if (c === ")" || c === "]" || c === "}") { depth2--; j++; continue; }
    if (depth2 === 0) {
      if (c === "?" && expr[j + 1] !== "?" && expr[j + 1] !== ".") tern++;
      else if (c === ":") {
        if (tern === 0) {
          return { cond: expr.slice(0, qIdx).trim(), yes: expr.slice(qIdx + 1, j).trim(), no: expr.slice(j + 1).trim() };
        }
        tern--;
      }
    }
    j++;
  }
  return null;
}

/* 提取表达式里所有模板字面量的 ${} 内部表达式（含嵌套模板） */
function collectTemplateInterps(expr) {
  const out = [];
  function scan(s) {
    let i = 0;
    while (i < s.length) {
      const c = s[i];
      if (c === "'" || c === '"') { i = skipString(s, i); continue; }
      if (c === "/" && s[i + 1] === "/") { while (i < s.length && s[i] !== "\n") i++; continue; }
      if (c === "/" && s[i + 1] === "*") { i += 2; while (i < s.length && !(s[i] === "*" && s[i + 1] === "/")) i++; i += 2; continue; }
      if (c === "`") {
        const r = parseTemplate(s, i);
        r.interps.forEach(x => out.push(x));
        i = r.end;
        continue;
      }
      i++;
    }
  }
  scan(expr);
  return out;
}
function parseTemplate(s, start) {
  /* s[start] === '`'，返回 {end, interps} */
  const interps = [];
  let i = start + 1;
  while (i < s.length) {
    const c = s[i];
    if (c === "\\") { i += 2; continue; }
    if (c === "`") return { end: i + 1, interps };
    if (c === "$" && s[i + 1] === "{") {
      let j = i + 2, depth = 1;
      while (j < s.length && depth) {
        const e = s[j];
        if (e === "\\") { j += 2; continue; }
        if (e === "'" || e === '"') { j = skipString(s, j); continue; }
        if (e === "`") { j = skipTemplate(s, j); continue; }
        if (e === "/" && s[j + 1] === "/") { while (j < s.length && s[j] !== "\n") j++; continue; }
        if (e === "/" && s[j + 1] === "*") { j += 2; while (j < s.length && !(s[j] === "*" && s[j + 1] === "/")) j++; j += 2; continue; }
        if (e === "{") depth++;
        else if (e === "}") depth--;
        j++;
      }
      const ex = s.slice(i + 2, depth === 0 ? j - 1 : j);
      interps.push(ex.trim());
      /* 嵌套模板里的插值也计入 */
      collectTemplateInterps(ex).forEach(x => interps.push(x));
      i = j;
      continue;
    }
    i++;
  }
  return { end: i, interps };
}

/* 是否为纯字符串/模板字面量（无插值），是则 return "static" */
function isStaticLiteral(term) {
  const t = term.trim();
  if (/^"(?:[^"\\]|\\.)*"$/.test(t) || /^'(?:[^'\\]|\\.)*'$/.test(t)) return true;
  if (t[0] === "`") {
    const r = parseTemplate(t, 0);
    if (r.end === t.length && r.interps.length === 0) return true;
  }
  return false;
}
function hasTemplateLiteral(term) {
  let i = 0, depth = 0;
  while (i < term.length) {
    const c = term[i];
    if (c === "'" || c === '"') { i = skipString(term, i); continue; }
    if (c === "/" && term[i + 1] === "/") { while (i < term.length && term[i] !== "\n") i++; continue; }
    if (c === "/" && term[i + 1] === "*") { i += 2; while (i < term.length && !(term[i] === "*" && term[i + 1] === "/")) i++; i += 2; continue; }
    if (c === "`") return true;
    i++;
  }
  return false;
}

/* 已审安全出口（函数调用形态） */
/* 已审安全 HTML 出口；promptDiag*（app_chat_settings.js）内部逐字段 esc（含属性/文本/空态文案），
 * 作为完整 HTML 面板拼进容器，登记后避免预拼 HTML 变量/调用误归 C 类。
 * chatHistReadErrorText（app_group.js）只按固定枚举返回固定中文提示，不含用户输入。 */
const SAFE_CALL = /^(?:esc|escH|escHtml|escA|escQ|escText|escT|jq|jqJ|jqT|icon|md|renderAnnotated|avatarHTML|chatAvatarHTML|modeBadgeHtml|prefBarsHTML|prefCountsHTML|prefRecentHTML|classicBtnLabel|classicCharLabel|assistantBtnLabel|personaBadgeHtml|encodeURIComponent|encodeURI|Number|parseInt|parseFloat|promptDiagOverview|promptDiagSegments|promptDiagWorldbook|promptDiagMemory|promptDiagHistory|promptDiagEmpty|chatHistReadErrorText)\s*\(/;
const NUM_EXPR = /^(?:Math\.|[\w$.]*\.length$|[\d\s+\-*/%().]+$|(?:i|j|k|idx|index|n|len|length|count|num|pct|step|ch)(?:\s*[+\-*/%]\s*\d+)?$|(?:i|j|k|idx|index|n|len|length|count|num|pct|step|ch)\s*[+\-*/%]\s*\w+$)/;

function balancedParenEnd(s, openIdx) {
  /* s[openIdx] === '(' */
  let depth = 0, i = openIdx, prevSig = "", before = "";
  while (i < s.length) {
    const c = s[i];
    if (c === "'" || c === '"') { i = skipString(s, i); continue; }
    if (c === "`") { i = skipTemplate(s, i); continue; }
    if (c === "/" && s[i + 1] === "/") { while (i < s.length && s[i] !== "\n") i++; continue; }
    if (c === "/" && s[i + 1] === "*") { i += 2; while (i < s.length && !(s[i] === "*" && s[i + 1] === "/")) i++; i += 2; continue; }
    if (c === "/") {
      const r = skipRegex(s, i, prevSig, before);
      if (r.ok) { i = r.end; continue; }
    }
    if (c === "(") depth++;
    else if (c === ")") { depth--; if (depth === 0) return i + 1; }
    if (!/\s/.test(c)) { prevSig = c; before = (before + c).slice(-12); }
    i++;
  }
  return -1;
}
function stripOuterParens(e) {
  let t = e.trim();
  while (t[0] === "(") {
    const end = balancedParenEnd(t, 0);
    if (end !== t.length) break;
    t = t.slice(1, -1).trim();
  }
  return t;
}

/* 安全 map 链：base.map(cb).join(...)，回调体只拼静态字面量与已转义/安全出口。
 * 识别回调体（箭头函数或 function(){ return ...; }）后递归走 classifyExpr。 */
function mapChainBody(e) {
  let idx = -1;
  let search = 0;
  while (true) {
    const at = e.indexOf(".map(", search);
    if (at < 0) break;
    idx = at; search = at + 5;
  }
  if (idx < 0) return null;
  const open = idx + 4;
  const end = balancedParenEnd(e, open);
  if (end < 0) return null;
  let tail = e.slice(end).trim();
  /* 允许 .join("...") / .join('') 尾部（不能有其他运算） */
  if (tail) {
    if (!/^\.join\s*\(/.test(tail)) return null;
    const jop = tail.indexOf("(");
    const jend = balancedParenEnd(tail, jop);
    if (jend !== tail.length) return null;
  }
  let cb = e.slice(open + 1, end - 1).trim();
  if (/^(?:esc[A-Za-z0-9_]*|jq[A-Za-z0-9_]*)$/.test(cb)) return { body: null, escapedRef: true };
  const arrow = cb.indexOf("=>");
  if (arrow >= 0) {
    let body = cb.slice(arrow + 2).trim();
    if (body[0] === "{" && body[body.length - 1] === "}") {
      const rm = /\breturn\b([\s\S]*?)\s*;?\s*}$/.exec(body);
      if (!rm) return null;
      body = rm[1].trim();
    }
    return { body, escapedRef: false };
  }
  if (/^function\b/.test(cb)) {
    const rm = /\breturn\b([\s\S]*?)\s*;?\s*}$/.exec(cb);
    if (!rm) return null;
    return { body: rm[1].trim(), escapedRef: false };
  }
  /* 裸回调函数名（如 .map(ruleCard)）未知，交给调用方判 raw */
  return null;
}

/* 分类单个表达式（用于 ${...} 内部/拼接项）：返回 {safe, raw:[]} */
function classifyExpr(expr, depth) {
  depth = depth || 0;
  if (depth > 8) return { safe: false, raw: [String(expr).trim()], kind: "raw" };
  const e = stripOuterParens(String(expr));
  if (!e) return { safe: true, raw: [], kind: "constant" };

  /* 纯字面量 */
  if (isStaticLiteral(e)) return { safe: true, raw: [], kind: "constant" };
  if (/^(?:true|false|null|undefined|NaN|Infinity)$/.test(e)) return { safe: true, raw: [], kind: "constant" };
  if (/^[+-]?(?:\d+\.?\d*|\.\d+)$/.test(e)) return { safe: true, raw: [], kind: "numeric" };

  /* 运算符优先级：三元最低 → 逻辑 → 串接。三元必须先判，否则 a?b+c:d 会被 + 劈开。 */
  const tern = splitTernary(e);
  if (tern) {
    const a = classifyExpr(tern.yes, depth + 1), b = classifyExpr(tern.no, depth + 1);
    if (a.safe && b.safe) return { safe: true, raw: [], kind: "constant" };
    return { safe: false, raw: [...a.raw, ...b.raw], kind: "raw" };
  }

  /* 顶层逻辑或/与/空值合并：两端都要安全 */
  for (const group of [["??"], ["||"], ["&&"]]) {
    const parts = splitTopOps(e, group);
    if (parts.length > 1) {
      const raws = [];
      for (const t of parts) {
        const r = classifyExpr(t, depth + 1);
        if (!r.safe) raws.push(...r.raw);
      }
      if (raws.length) return { safe: false, raw: raws, kind: "raw" };
      return { safe: true, raw: [], kind: "safe" };
    }
  }

  /* 顶层串接 */
  const plus = splitTopPlus(e);
  if (plus.length > 1) {
    const raws = [];
    let kind = "safe";
    for (const t of plus) {
      const r = classifyExpr(t, depth + 1);
      if (!r.safe) raws.push(...r.raw);
      else if (r.kind === "numeric" && kind === "safe") kind = "numeric";
    }
    if (raws.length) return { safe: false, raw: raws, kind: "raw" };
    return { safe: true, raw: [], kind };
  }

  /* 安全 map 链：.map(esc) / .map(x=>"<b>"+esc(x)+"</b>").join("") 等 */
  if (/\.map\s*\(/.test(e)) {
    const mc = mapChainBody(e);
    if (mc && mc.escapedRef) return { safe: true, raw: [], kind: "safe" };
    if (mc && mc.body != null) {
      const r = classifyExpr(mc.body, depth + 1);
      if (r.safe) return { safe: true, raw: [], kind: "safe" };
      return { safe: false, raw: r.raw, kind: "raw" };
    }
  }

  /* 已审安全出口调用（整个表达式就是该调用，允许结尾空白/数值尾链） */
  const m = SAFE_CALL.exec(e);
  if (m) {
    const paren = e.indexOf("(", m[0].length - 1);
    const end = balancedParenEnd(e, paren);
    if (end === e.length) return { safe: true, raw: [], kind: "safe" };
    const tail = e.slice(end).trim();
    if (/^\.(?:trim|toString)\(\s*\)$/.test(tail) || /^\.toFixed\([^)]*\)$/.test(tail)) return { safe: true, raw: [], kind: "safe" };
  }

  /* 纯模板字面量表达式：只检查其插值（其他调用的参数里带模板不算已转义） */
  if (e[0] === "`") {
    const pr = parseTemplate(e, 0);
    if (pr.end === e.length) {
      const raws = [];
      for (const iv of pr.interps) {
        const r = classifyExpr(iv, depth + 1);
        if (!r.safe) raws.push(...r.raw);
      }
      if (raws.length) return { safe: false, raw: raws, kind: "raw" };
      return { safe: true, raw: [], kind: "safe" };
    }
  }

  /* 纯数字/常量表达式（.length / toFixed 必为数值） */
  if (!/["'`]/.test(e) && (NUM_EXPR.test(e) || /\.length\s*$/.test(e) || /\.toFixed\s*\(/.test(e))) {
    return { safe: true, raw: [], kind: "numeric" };
  }

  return { safe: false, raw: [e], kind: "raw" };
}

/* 分析整个 RHS，返回分类与明细 */
function classifyRhs(rhs) {
  const t = rhs.trim();
  if (!t) return { category: "A", reason: "空赋值", exprs: [], terms: 0 };

  const terms = splitTopPlus(t);
  const hasLiteralStructure = terms.some(x => isStaticLiteral(x) || hasTemplateLiteral(x) ||
    /^["']/.test(x.trim()));

  /* 单黑盒项：裸变量/未知函数调用/三元黑盒 → D；已审安全出口 → B */
  if (terms.length === 1 && !hasLiteralStructure) {
    const c = classifyExpr(t, 0);
    if (c.safe) return { category: "B", reason: "已审安全出口/常量表达式", exprs: [], terms: 1 };
    return { category: "D", reason: "右侧为裸变量/未知函数调用，来源不明", exprs: [t], terms: 1 };
  }

  const rawExprs = [];
  let dynamicSafe = false;
  let allStatic = true;

  for (const term of terms) {
    const tr = term.trim();
    if (isStaticLiteral(tr)) continue;
    allStatic = false;
    const c = classifyExpr(tr, 0);
    if (c.safe) { dynamicSafe = true; continue; }
    if (!hasLiteralStructure) {
      /* 无 HTML 字面量结构的多项拼接：整点按来源不明 D */
      rawExprs.push(...c.raw);
      continue;
    }
    /* 有 HTML 字面量结构时，裸变量/未知调用拼接/模板裸插值 = C 裸插值 */
    rawExprs.push(...c.raw);
  }

  if (rawExprs.length) {
    if (!hasLiteralStructure) return { category: "D", reason: "无字面量结构的动态拼接，来源不明", exprs: unique(rawExprs), terms: terms.length };
    return { category: "C", reason: "存在未转义动态拼接/插值", exprs: unique(rawExprs), terms: terms.length };
  }
  if (allStatic) return { category: "A", reason: "纯静态字面量", exprs: [], terms: terms.length };
  return { category: "B", reason: "动态部分均经转义/安全出口", exprs: [], terms: terms.length, dynamicSafe };
}
function unique(arr) {
  const seen = new Set(), out = [];
  for (const x of arr) {
    const k = x.replace(/\s+/g, " ").trim();
    if (k && !seen.has(k)) { seen.add(k); out.push(k); }
  }
  return out;
}

/* ── 文件枚举 ── */
function walkJs(dir, acc) {
  if (!fs.existsSync(dir)) return acc;
  fs.readdirSync(dir, { withFileTypes: true }).forEach(d => {
    const p = path.join(dir, d.name);
    if (d.isDirectory()) walkJs(p, acc);
    else if (/\.js$/.test(d.name)) acc.push(p);
  });
  return acc;
}
function scanFiles() {
  const list = [];
  list.push(path.join(WWW, "app.js"));
  list.push(path.join(WWW, "index.html"));
  list.push(...walkJs(path.join(WWW, "js"), []));
  list.push(...walkJs(path.join(WWW, "rp"), []));
  return list.filter(f => fs.existsSync(f));
}
function rel(f) {
  return path.relative(ROOT, f).replace(/\\/g, "/");
}

/* 扫描一段 JS 源码（提供行号偏移），返回记录 */
function scanJsSource(src, file, baseLine, acc) {
  const masked = maskCode(src);
  const re = /\.innerHTML\s*(\+?=)/g;
  let m;
  while ((m = re.exec(masked))) {
    const rhsStart = m.index + m[0].length;
    const { rhs } = extractRhs(src, rhsStart);
    const line = baseLine + src.slice(0, m.index).split("\n").length - 1;
    const cls = classifyRhs(rhs);
    const rec = {
      file,
      line,
      op: "innerHTML" + m[1],
      rhs: rhs.replace(/\s+/g, " ").slice(0, 240),
      category: cls.category,
      reason: cls.reason,
      exprs: cls.exprs,
    };
    acc.push(rec);
  }
}

function scanHtmlSource(src, file, acc) {
  const re = /<script\b[^>]*>([\s\S]*?)<\/script>/gi;
  let m;
  while ((m = re.exec(src))) {
    const body = m[1];
    if (!body.trim()) continue;
    const start = m.index + m[0].indexOf(body);
    const baseLine = src.slice(0, start).split("\n").length;
    scanJsSource(body, file, baseLine, acc);
  }
}

/* 扫描入口（可被 tests/test_innerhtml_guard.js require 复用分类结果） */
function scanAll() {
  const files = scanFiles();
  const records = [];
  for (const f of files) {
    const src = fs.readFileSync(f, "utf8");
    const r = rel(f);
    if (f.endsWith(".html")) scanHtmlSource(src, r, records);
    else scanJsSource(src, r, 1, records);
  }
  records.sort((a, b) => a.file.localeCompare(b.file) || a.line - b.line);
  const counts = { A: 0, B: 0, C: 0, D: 0 };
  records.forEach(r => { counts[r.category] = (counts[r.category] || 0) + 1; });
  return { files: files.length, total: records.length, counts, records };
}

if (require.main === module) {
  const result = scanAll();
  const files = result.files, records = result.records, counts = result.counts;

  if (process.argv.includes("--json")) {
    console.log(JSON.stringify({
      note: "innerHTML 赋值点审计扫描（只读）",
      files: files,
      total: records.length,
      counts,
      records,
    }, null, 2));
    process.exit(0);
  }

  const pct = n => (n ? (n / records.length * 100).toFixed(1) : "0.0") + "%";
  console.log("== innerHTML 赋值点扫描 ==");
  console.log(`扫描文件 ${files} 个，赋值点 ${records.length} 个`);
  console.log(`  A 纯静态字面量        ${counts.A} (${pct(counts.A)})`);
  console.log(`  B 已转义/安全出口     ${counts.B} (${pct(counts.B)})`);
  console.log(`  C 裸插值              ${counts.C} (${pct(counts.C)})`);
  console.log(`  D 待人工判（来源不明）${counts.D} (${pct(counts.D)})`);
  console.log("");
  console.log("-- C 类（裸插值）逐条 --");
  records.filter(r => r.category === "C").forEach(r => {
    console.log(`${r.file}:${r.line} [${r.op}] ${r.exprs.join(" | ") || r.rhs}`);
  });
  if (process.argv.includes("--full")) {
    console.log("");
    console.log("-- D 类（待人工判）逐条 --");
    records.filter(r => r.category === "D").forEach(r => {
      console.log(`${r.file}:${r.line} [${r.op}] ${r.rhs}`);
    });
  }
}

module.exports = {
  scanAll,
  classifyExpr,
  classifyRhs,
  maskCode,
  extractRhs,
  scanJsSource,
  scanHtmlSource,
  scanFiles,
};
