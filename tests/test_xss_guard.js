/* XSS 防线回归闸门（2026-10-18，审计建议 4 的固化部分；2026-10-19 补盲）
 *
 * 不追求「零裸插值」（605 处里大量是 icon()/md() 等已审安全出口与硬编码），
 * 而是钉住基线防劣化：总数、逐文件数、onclick 未用 jq 数、私复制转义函数
 * 都不允许增长。转义收敛后应只剩下降空间。
 *
 * 首次运行：node tests/test_xss_guard.js --update-baseline   （生成基线）
 * 之后运行：node tests/test_xss_guard.js                     （比对基线）
 *
 * 补盲记录（2026-10-19）: 旧 exprs() 把 ${} 内的反引号当普通字符串边界吞掉,
 * 嵌套模板字面量（`${cond ? `<b>${x}</b>` : ""}`）内层插值不计入 —— 计数低估
 * 且变异测试在嵌套里植入不触发。已修: skipTpl() 定位嵌套模板范围(自身递归),
 * exprs() 遇反引号递归收集内层插值。修复后 risky 185→274(+89 纯可见性增量),
 * 新增暴露的 70 处经逐条审计均为硬编码三元常量/数字/布尔/内部枚举/字段键,
 * 无用户自由文本, 基线已按新扫描器重钉(基线是防劣化下限, 不是质量分)。
 */
"use strict";
const fs = require("fs");
const path = require("path");

const WWW = fs.existsSync("assets/www") ? "assets/www" : "www";
const BASELINE = path.join(__dirname, "fixtures", "xss_baseline.json");
const UPDATE = process.argv.includes("--update-baseline");

/* ── 扫描逻辑（与 probe-frontend/probe.js 同源，SAFE 增强：icon()/md() 是已审安全出口） ── */
function walk(dir, acc) {
  fs.readdirSync(dir, { withFileTypes: true }).forEach(d => {
    const p = path.join(dir, d.name);
    if (d.isDirectory()) {
      if (d.name === "data" || d.name === "bg" || d.name === "fonts") return;
      walk(p, acc);
    } else if (/\.js$/.test(d.name)) acc.push(p);
  });
  return acc;
}
const files = walk(WWW, []).filter(f => path.basename(f) !== "data.js");
const read = f => fs.readFileSync(f, "utf8");
const rel = f => path.relative(WWW, f).replace(/\\/g, "/");
/* v41: app.js 按区段原样拆到 js/app_*.js（见 tests/lib_appsrc.js）。逐文件基线按「app 整体」计：
 * 拆出的分段与 app.js 合并记在 "app.js" 名下，基线上限不变（不放宽，只是同一批代码换了物理文件）。 */
const bucket = f => (/^js\/app_[a-z_]+\.js$/.test(rel(f)) ? "app.js" : rel(f));

/* 嵌套模板字面量扫描: s[from]==='`' 时返回配对反引号下标, 尊重其中的 ${}
 * (而 ${} 里又可含反引号 —— 所以自身也必须递归)。找不到返回 -1。
 * 2026-10-19 补盲: 旧版 exprs() 把 ${} 内的反引号当普通字符串边界吞掉,
 * 嵌套模板(`<b>${x}</b>` 形态)内层插值不计入 → 计数低估+变异测试失效。 */
function skipTpl(s, from) {
  let i = from + 1;
  while (i < s.length) {
    const ch = s[i];
    if (ch === "\\") { i += 2; continue; }
    if (ch === "`") return i;
    if (ch === "$" && s[i + 1] === "{") {
      let d = 1; i += 2;
      while (i < s.length && d) {
        const c = s[i];
        if (c === "\\") { i += 2; continue; }
        if (c === "`") { const e = skipTpl(s, i); if (e < 0) return -1; i = e + 1; continue; }
        if (c === "{") d++;
        else if (c === "}") d--;
        i++;
      }
      continue;
    }
    i++;
  }
  return -1;
}
function exprs(tpl) {
  const res = [];
  let i = 0;
  while (i < tpl.length) {
    const at = tpl.indexOf("${", i);
    if (at < 0) break;
    let j = at + 2, depth = 1, str = null;
    for (; j < tpl.length; j++) {
      const ch = tpl[j];
      if (str) { if (ch === "\\") { j++; continue; } if (ch === str) str = null; continue; }
      if (ch === "'" || ch === '"') { str = ch; continue; }
      if (ch === "`") {
        /* 嵌套模板: 整段算外层插值的一部分(已由 slice 收入), 但其内部插值
         * 也要递归计入, 否则就是盲区。continue 时 j 停在嵌套段结束后。 */
        const end = skipTpl(tpl, j);
        if (end < 0) { j = tpl.length; break; }
        exprs(tpl.slice(j + 1, end)).forEach(e => res.push(e));
        j = end;
        continue;
      }
      if (ch === "{") depth++;
      else if (ch === "}") { depth--; if (!depth) break; }
    }
    res.push(tpl.slice(at + 2, j));
    i = j + 1;
  }
  return res;
}
function tplAt(src, from, opts) {
  let i = from;
  const lim = Math.min(src.length, from + 400);
  while (i < lim && /\s/.test(src[i])) i++;
  const strict = !(opts && opts.allowArg);
  if (src[i] !== "`") {
    if (strict) return null;
    const comma = src.indexOf(",", i);
    if (comma < 0 || comma > lim) return null;
    i = comma + 1;
    while (i < lim && /\s/.test(src[i])) i++;
    if (src[i] !== "`") return null;
  }
  const start = i;
  let j = start + 1, depth = 0;
  for (; j < src.length; j++) {
    const ch = src[j];
    if (ch === "\\") { j++; continue; }
    if (ch === "$" && src[j + 1] === "{") { depth++; j++; continue; }
    if (ch === "}" && depth) { depth--; continue; }
    if (ch === "`" && !depth) return src.slice(start + 1, j);
  }
  return null;
}
/* 已审安全出口：esc 系转义 + icon()（硬编码 SVG）+ md()（inline 首行 esc）
 * + renderAnnotated()（distill_ui.js: esc(text) 全量转义后再做四态标注替换,
 *   替换串的 label/color 来自固定映射或正则约束的 [a-z0-9_-]+, title 再过一道 esc）。
 *   2026-10 P2 补外在行时新增 4 处 renderAnnotated 插值触发闸门 —— 包装器本身
 *   可证明安全, 正确的修法是把出口登记进来, 不是抬基线(抬基线=闸门报废)。 */
/* + avatarHTML()/chatAvatarHTML()（app_ui.js，2026-10-25 头像接线时登记）：函数内
 *   全部插值只有 url 与首字，二者都过 esc()；cls 形参的全部调用点传字面量或
 *   charCoverCls 的哈希类名（cc0–cc3），无用户数据。可证明安全，同 renderAnnotated 例。 */
/* + modeBadgeHtml()（distill_ui.js，2026-12-03 分级蒸馏时登记）：函数体只按档位
 *   返回两个固定字面量之一（空串或写死的「粗蒸」小标 HTML），不插任何数据，
 *   形参只参与分支判断。可证明安全，同上例。 */
/* + prefBarsHTML()/prefCountsHTML()/prefRecentHTML()（app_prefrank.js，2026-12-14）
 *   三个函数只输出固定结构，用户内容经过 esc，数值只来自本地快照并已归一化；
 *   它们返回的是已组装 HTML。 */
/* + classicBtnLabel()/classicCharLabel()/assistantBtnLabel()/personaBadgeHtml()
 *   （distill_ui.js，2026-12-06 经典收录时登记）：函数体只按收录/人设状态返回
 *   固定字面量，不插任何数据，形参只参与分支判断。可证明安全，同 modeBadgeHtml 例。 */
/* 2026-12-13（T-5）：esc 判定从"含 esc 子串"改为"调用/引用形态"——`${card.description}`
 * 只因 description 里带 esc 三字母就判 SAFE 是假绿。豁免/放行只有两种：
 *   ① 调用形态：escXxx( / jq( / icon( / md( 等已审出口；
 *   ② 函数引用：.map(esc) / .forEach(escH)——真转义函数当值传给 map。
 * 其余（含裸标识符、字段名里带 esc）一律按裸插值计。 */
const SAFE = /(?:(?:^|[^\w$.])(?:esc[A-Za-z]*|jqJ?|icon|md|renderAnnotated|avatarHTML|chatAvatarHTML|modeBadgeHtml|prefBarsHTML|prefCountsHTML|prefRecentHTML|classicBtnLabel|classicCharLabel|assistantBtnLabel|personaBadgeHtml|encodeURIComponent|encodeURI|toFixed|Number|parseInt)\s*\(|\.(?:map|forEach)\(\s*(?:esc[A-Za-z]*|jqJ?)\s*\))/;

/* 2026-12-13 T-5：单条豁免登记（file + 表达式原文 + 理由）。只允许"已人工核实为
 * 非用户自由文本"的表达式；真转义请先加 SAFE 白名单，真风险必须改代码。 */
const EXEMPT = [
  {file: "app.js", expr: "m.desc", reason: "modes 为硬编码数组（app.js:1525-1530，审计 §6.4 已核）"},
  {file: "app.js", expr: "m.ok?`<div class=\"tm-go\">›</div>`:`<div class=\"tm-desc\">即将到来</div>`", reason: "同 modes 硬编码数组的分支文案"},
  {file: "js/app_memory.js", expr: "RP_APPEAR.MEMNOVEL_STYLES[k].desc", reason: "MEMNOVEL_STYLES 为硬编码风格表（rp/appearance.js），非用户输入"},
  {file: "js/app_saves.js", expr: 'RP_AIFILL.btn("p_desc","玩家自我描述","年龄、职业、性格、说话习惯，2~4句话，第一人称","RP 应用的玩家人设")', reason: "RP_AIFILL.btn 内部对 label/hint 走 esc，参数为硬编码文案"},
  /* 串接扫描新增命中（2026-12-13 T-5），逐条人工核实非用户自由文本 */
  {file: "js/app_ailog.js", expr: "scopeTxt", reason: "内部计数文案（audit §6.4 已核，同文件 :160 拼接）"},
  {file: "js/app_character.js", expr: "body", reason: "上方模板用 jq()/esc() 逐字段拼好的 HTML 片段"},
  {file: "js/app_character.js", expr: "_dock", reason: "同函数内模板，仅 jq(runId)/jq(nm) 与 esc(nm)"},
  {file: "js/app_chat_hud.js", expr: "scTx", reason: "内部场景文案，place 已 esc（本文件 :139）"},
  {file: "js/app_chat_hud.js", expr: "brief", reason: "RP_WORLDSIM.briefHTML 已审 HTML 出口（audit §6.4 已核）"},
  {file: "js/app_foreshadow.js", expr: "ch", reason: "章节序号数值参数（foreshadowChapter(ch)，仅参与数字与查表）"},
  {file: "rp/distill_ui.js", expr: "MODE_FULL_MIN_IMPORTANCE", reason: "数值常量（档位阈值），非文本"},
  {file: "js/app_memory.js", expr: "titles[store]", reason: "硬编码标题表 titles（同函数 :339），键为内部 store 枚举"},
];
function exemptOf(file, expr){
  for(let i = 0; i < EXEMPT.length; i++){
    if(EXEMPT[i].file === file && EXEMPT[i].expr === expr.trim()) return true;
  }
  return false;
}
/* 串接赋值：取 = 右侧表达式（到 ; 或同级 ) 为止，模板字面量交给 tplAt）。
 * allowArg: insertAdjacentHTML(位置, html) 跳过第一个实参。 */
function rhsAt(src, from, allowArg) {
  let i = from;
  const lim = Math.min(src.length, from + 400);
  if (allowArg) {
    const comma = src.indexOf(",", i);
    if (comma < 0 || comma > lim) return null;
    i = comma + 1;
  }
  while (i < lim && /\s/.test(src[i])) i++;
  if (src[i] === "`") return null;             /* 模板由 tplAt 处理 */
  const start = i;
  let d = 0, q = null;
  for (; i < lim; i++) {
    const c = src[i];
    if (q) { if (c === "\\") { i++; continue; } if (c === q) q = null; continue; }
    if (c === '"' || c === "'" || c === "`") { q = c; continue; }
    if (c === "(" || c === "[" || c === "{") d++;
    else if (c === ")" || c === "]" || c === "}") { if (!d) break; d--; }
    else if (c === ";" && !d) break;
  }
  return src.slice(start, i);
}
/* 按顶层 + 切串接项；不是串接（<2 项）返回 null，避免把整条裸变量赋值计入。 */
function concatTerms(expr) {
  const out = [];
  let start = 0, d = 0, q = null;
  for (let i = 0; i < expr.length; i++) {
    const c = expr[i];
    if (q) { if (c === "\\") { i++; continue; } if (c === q) q = null; continue; }
    if (c === '"' || c === "'" || c === "`") { q = c; continue; }
    if (c === "(" || c === "[" || c === "{") d++;
    else if (c === ")" || c === "]" || c === "}") d--;
    else if (c === "+" && !d && expr[i + 1] !== "+" && expr[i - 1] !== "+") { out.push(expr.slice(start, i)); start = i + 1; }
  }
  out.push(expr.slice(start));
  return out.length > 1 ? out.map(x => x.trim()).filter(Boolean) : null;
}
const STR_LIT = /^(?:"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*')$/;
const BARE_ID = /^[A-Za-z_$][\w$]*(?:\.[\w$]+|\[[^\]]+\])*$/;
function classifyExpr(e) {
  const isSafe = SAFE.test(e) || exemptOf(currentFile, e);
  const numOnly = !isSafe && (/(^|[^.\w])(i|j|k|idx|index|n|len|length|count|num)$/.test(e.trim()) ||
    /^(Math\.|.*\.length$|.*\+\s*\d+$|\d+$)/.test(e.trim())) && !/["']/.test(e);
  if (isSafe) return "safe";
  if (numOnly) return "numeric";
  return "risky";
}
let currentFile = "";
/* 单文件扫描（scanP1 与夹具回归共用）：返回计数 + 裸插值表达式清单。 */
function scanString(src, file) {
  const out = {totalExpr: 0, safe: 0, numeric: 0, risky: 0, riskyExprs: []};
  const saved = currentFile;
  currentFile = file;
  const re = /\.(innerHTML|outerHTML)\s*(\+?=)|insertAdjacentHTML\s*\(/g;
  let m;
  while ((m = re.exec(src))) {
    const allowArg = /insertAdjacentHTML/.test(m[0]);
    const tpl = tplAt(src, m.index + m[0].length, {allowArg: allowArg});
    let list = null;
    if (tpl) list = exprs(tpl);
    else {
      /* 非模板 innerHTML：只看串接表达式（含 +=），裸变量/整条函数调用维持旧口径跳过，
       * 避免把 renderXXX() 这类已审 HTML 出口全部打成风险。 */
      const rhs = rhsAt(src, m.index + m[0].length, allowArg);
      const terms = rhs ? concatTerms(rhs.replace(/\s+$/, "")) : null;
      if (!terms) continue;
      list = [];
      const hasStr = terms.some(e => STR_LIT.test(e));
      terms.forEach(e => {
        if (STR_LIT.test(e)) return;                 /* 字面量片段不是插值 */
        if (e[0] === "`") {                          /* 串接里的模板：拆出 ${} 插值 */
          const end = skipTpl(e, 0);
          if (end > 0) exprs(e.slice(1, end)).forEach(x => list.push(x));
          return;
        }
        /* 串接里的裸标识符/字段：只有同一表达式里还拼了字面量 HTML 时才计风险
         * （"<b>" + x + "</b>" 形态）；head + body 这类整段产物拼装无法静态定论，
         * 维持旧口径跳过，避免把已审 HTML 出口全部误伤。 */
        if (hasStr && BARE_ID.test(e)) list.push(e);
      });
    }
    list.forEach(e => {
      out.totalExpr++;
      const kind = classifyExpr(e);
      if (kind === "safe") out.safe++;
      else if (kind === "numeric") out.numeric++;
      else { out.risky++; out.riskyExprs.push(e); }
    });
  }
  currentFile = saved;
  return out;
}
function scanP1() {
  const total = {totalExpr: 0, safe: 0, numeric: 0, risky: 0, byFile: {}};
  files.forEach(f => {
    const r = scanString(read(f), rel(f));
    total.totalExpr += r.totalExpr; total.safe += r.safe; total.numeric += r.numeric; total.risky += r.risky;
    if (r.risky) total.byFile[bucket(f)] = (total.byFile[bucket(f)] || 0) + r.risky;
    if (process.env.XSS_DEBUG) r.riskyExprs.forEach(x => console.log("RISKY", rel(f), "::", x.replace(/\s+/g, " ").slice(0, 110)));
  });
  return total;
}
function scanP2() {
  let inline = 0, withTpl = 0, withJq = 0, withEsc = 0, noJq = 0;
  files.forEach(f => {
    const src = read(f);
    const re = /\bon(click|change|input|mouseover|blur|focus|keyup)\s*=\s*"/g;
    let m;
    while ((m = re.exec(src))) {
      inline++;
      const end = src.indexOf('"', m.index + m[0].length);
      const code = src.slice(m.index, end < 0 ? m.index + 200 : end);
      if (code.indexOf("${") < 0) continue;
      withTpl++;
      if (/jq\(|jqJ\(/.test(code)) withJq++;
      else if (/esc[H A]?\(/.test(code)) withEsc++;
      else noJq++;
    }
  });
  return { inline, withTpl, withJq, withEsc, noJq };
}
/* 私复制转义函数：无条件定义只允许在 escutil.js（唯一出口）。
 * 「全局优先 + 兜底」形态（var esc = (typeof escH...) ? escH : function...）
 * 是收敛后的标准写法，豁免——它浏览器里永远走全局，无分叉风险。
 * 注意：函数名与 var 之间必须有空白（function\s+ / var\s+），否则正则
 * 什么都匹配不到，闸门空转（2026-10-18 修复过这个坑）。 */
function scanPrivateEscape() {
  const allow = { "rp/escutil.js": 1 };
  const FALLBACK = /typeof[ \t]+(?:escH|jq|jqJ)|window\.(?:escH|jq|jqJ)/;
  const hits = [];
  files.forEach(f => {
    const src = read(f);
    const re = /^[ \t]*(?:function[ \t]+|(?:var|const|let)[ \t]+)(esc|escH|jq|jqJ|escapeHtml)[ \t]*[=(]/gm;
    let m;
    while ((m = re.exec(src))) {
      const line = src.slice(0, m.index).split("\n").length;
      const lineSrc = src.split("\n")[line - 1];
      if (FALLBACK.test(lineSrc)) continue;
      if (!allow[rel(f)]) hits.push(rel(f) + ":" + line);
    }
  });
  return hits;
}

const now = {
  P1: scanP1(),
  P2: scanP2(),
  privateEscape: scanPrivateEscape(),
};

if (UPDATE) {
  const base = {
    note: "XSS 防线基线 2026-10-18（审计建议4 固化）。数量只许降不许升。",
    P1: { totalExpr: now.P1.totalExpr, safe: now.P1.safe, numeric: now.P1.numeric, risky: now.P1.risky, byFile: now.P1.byFile },
    P2: { inline: now.P2.inline, withTpl: now.P2.withTpl, withJq: now.P2.withJq, withEsc: now.P2.withEsc, noJq: now.P2.noJq },
    privateEscape: now.privateEscape,
  };
  fs.mkdirSync(path.dirname(BASELINE), { recursive: true });
  fs.writeFileSync(BASELINE, JSON.stringify(base, null, 2) + "\n");
  console.log("baseline written:", path.relative(process.cwd(), BASELINE));
  console.log("  P1 risky =", now.P1.risky, " P2 noJq =", now.P2.noJq, " privateEscape =", now.privateEscape.length);
  process.exit(0);
}

let base;
try { base = JSON.parse(fs.readFileSync(BASELINE, "utf8")); }
catch (e) { console.log("FAIL: 基线缺失，先跑 --update-baseline"); process.exit(1); }

let pass = 0, fail = 0;
const t = (n, c, detail) => { c ? pass++ : (fail++, console.log("FAIL:", n, detail || "")); };

/* ===== 2026-12-13 T-5 回归夹具（审计 §6.4）：旧闸对同一份夹具是"绿"的 =====
 * 旧 SAFE 用裸子串 /(esc|...)/ 判转义，${card.description} 只因 description 里
 * 有 "esc" 三字母就判 SAFE；`innerHTML = "<b>" + x + "</b>"` 这种非模板串接
 * 整条被跳过。新闸必须两条都判红。 */
const OLD_SAFE = /(esc|jq\(|jqJ\(|icon\(|md\(|renderAnnotated\(|avatarHTML\(|chatAvatarHTML\(|modeBadgeHtml\(|classicBtnLabel\(|classicCharLabel\(|assistantBtnLabel\(|personaBadgeHtml\(|encodeURI|toFixed|Number\(|parseInt\()/;
const XSS_FIXTURE = [
  'p.innerHTML = `<b>${card.description}</b><i>${card.preset}</i>`;',
  "p.innerHTML = `<span onclick='f(${x})'>${x}</span>`;",
  'p.innerHTML = `<span onclick="g(${x})">ok</span>`;',
  'p.innerHTML = "<b>" + x + "</b>";',
].join("\n");
const fxScan = scanString(XSS_FIXTURE, "fixtures/xss_fixture.js");
t("夹具: 旧闸确实误判 card.description 为 SAFE（子串命中）", OLD_SAFE.test("card.description") === true);
t("夹具: 新闸不再把 card.description 判 SAFE", SAFE.test("card.description") === false);
t("夹具: ${card.description} 计入裸插值", fxScan.riskyExprs.some(e => /card\.description/.test(e)), JSON.stringify(fxScan.riskyExprs));
t("夹具: ${card.preset} 仍判裸插值", fxScan.riskyExprs.some(e => /card\.preset/.test(e)));
t('夹具: 非模板串接 "<b>" + x + "</b>" 被计入', fxScan.riskyExprs.some(e => e.trim() === "x"), JSON.stringify(fxScan.riskyExprs));
t("夹具: 模板内 ${x} 全部计入（3 处）", fxScan.riskyExprs.filter(e => e.trim() === "x").length >= 3, String(fxScan.riskyExprs.length));

/* P1：总量与逐文件都不许增长（基线没列的文件必须 0——新文件不许带入裸插值） */
t("P1 裸插值总数不增长", now.P1.risky <= base.P1.risky, `现在 ${now.P1.risky} / 基线 ${base.P1.risky}`);
for (const f of Object.keys(base.P1.byFile)) {
  const cur = now.P1.byFile[f] || 0;
  t("P1 " + f + " 不增长", cur <= base.P1.byFile[f], `现在 ${cur} / 基线 ${base.P1.byFile[f]}`);
}
const newRisky = Object.keys(now.P1.byFile).filter(f => !(f in base.P1.byFile) && now.P1.byFile[f] > 0);
t("P1 无新文件带入裸插值", newRisky.length === 0, newRisky.join(","));

/* P2：onclick 带插值未用 jq 的数不许增长 */
t("P2 未用 jq 的 onclick 插值不增长", now.P2.noJq <= base.P2.noJq, `现在 ${now.P2.noJq} / 基线 ${base.P2.noJq}`);

/* 私复制转义：收敛后只允许 0（escutil.js 是唯一出口；soul_warm 兜底形式已豁免） */
t("无私复制转义函数", now.privateEscape.length === 0, now.privateEscape.join(","));

/* escutil.js 三件套仍在（防被误删导致全盘退兜底） */
const eu = read(path.join(WWW, "rp", "escutil.js"));
t("escutil.js 导出 jq/jqJ/escH", /function jq\(/.test(eu) && /function jqJ\(/.test(eu) && /function escH\(/.test(eu));

console.log(`\nxss_guard: ${pass} pass, ${fail} fail`);
console.log(`  P1: 插值 ${now.P1.totalExpr}（转义 ${now.P1.safe} / 数字 ${now.P1.numeric} / 裸 ${now.P1.risky}，基线 ${base.P1.risky}）`);
console.log(`  P2: 内联 ${now.P2.inline}，带插值 ${now.P2.withTpl}，未用 jq ${now.P2.noJq}（基线 ${base.P2.noJq}）`);
process.exit(fail ? 1 : 0);
