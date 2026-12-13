const fs = require("fs"), vm = require("vm");
const WWW = fs.existsSync("assets/www") ? "assets/www" : "www";
/* v37 回归: 用户正则 ReDoS 防护。
 * 世界书触发键 / ST 正则脚本来自导入卡（不可信），灾难性回溯必须被静态拦截，
 * 且拦截要在毫秒级返回（不能先跑一遍再判断）。 */

function mkLoreCtx(){
  const store = {};
  const localStorage = {
    getItem: (k)=> (k in store ? store[k] : null),
    setItem: (k, v)=>{ store[k] = String(v); },
    removeItem: (k)=>{ delete store[k]; },
  };
  const ctx = {console, localStorage};
  ctx.window = ctx; ctx.globalThis = ctx;
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(WWW + "/rp/lorebook.js", "utf8"), ctx, {filename: "lorebook.js"});
  return ctx;
}

let pass = 0, fail = 0;
const t = (n, c)=>{ c ? pass++ : (fail++, console.log("FAIL:", n)); };
const ctx = mkLoreCtx();
const run = (code)=> vm.runInContext(code, ctx);

const longText = "a".repeat(30000) + "!";

let t0 = Date.now();
const evil1 = run(`RP_LOREBOOK.keyMatches(${JSON.stringify("/(a+)+$/")}, ${JSON.stringify(longText)}, {})`);
const ms1 = Date.now() - t0;
t("嵌套量词正则不生效", evil1 === false);
t("嵌套量词毫秒级返回 (<100ms)", ms1 < 100);

t0 = Date.now();
const evil2 = run(`RP_LOREBOOK.keyMatches(${JSON.stringify("/(a|aa)+$/")}, ${JSON.stringify(longText)}, {})`);
const ms2 = Date.now() - t0;
t("重叠分支正则不生效", evil2 === false);
t("重叠分支毫秒级返回 (<100ms)", ms2 < 100);

t("连续量词正则不生效", run(`RP_LOREBOOK.keyMatches("/a{1,9}{1,9}b/", "aaaaab", {})`) === false);
t("正常正则仍命中", run(`RP_LOREBOOK.keyMatches("/黛玉/", "林黛玉进贾府", {})`) === true);
t("正常字面词仍命中", run(`RP_LOREBOOK.keyMatches("大观园", "昨天去了大观园散步", {})`) === true);
t("恒真空正则 // 被拒绝", run(`RP_LOREBOOK.keyMatches("//", "abc", {})`) === false);
t("超长模式被拒绝", run(`RP_LOREBOOK.keyMatches("/" + "a".repeat(300) + "/", "aaa", {})`) === false);
t("正常惰性量词不禁用", run(`RP_LOREBOOK.keyMatches("/林.{0,4}玉/", "林黛玉", {})`) === true);

/* ST 正则脚本执行点（chat.js applyRegex）：同一条恶意规则必须被跳过且不改文本 */
function extract(src, name){
  const re = new RegExp("(?:function\\s+" + name + "|(?:let|const|var)\\s+" + name + "\\s*=\\s*function)\\s*\\(");
  const m = src.match(re);
  if(!m) throw new Error("not found: " + name);
  let j = src.indexOf("{", m.index), depth = 0;
  for(let k = j; k < src.length; k++){
    if(src[k] === "{") depth++;
    else if(src[k] === "}"){ depth--; if(!depth) return src.slice(m.index, k + 1); }
  }
  throw new Error("unbalanced: " + name);
}
const chatSrc = fs.readFileSync(WWW + "/rp/chat.js", "utf8");
const c2 = {console};
c2.window = c2; c2.globalThis = c2;
vm.createContext(c2);
vm.runInContext(extract(chatSrc, "getRegex"), c2);
vm.runInContext(extract(chatSrc, "applyRegex"), c2);

/* 分块处理：超过 20000 字符的输入按块送正则（成本有上界），但正文一个字都不能少。
 * 曾经的实现是 slice(-20000) 只留末段——那不是兜底，是把长回复的开头直接删掉。 */
const huge = "a".repeat(50000) + "!";
const trunc = vm.runInContext(
  `applyRegex(${JSON.stringify(huge)}, [{find: "zzz", replace: ""}], 0)`, c2);
t("applyRegex 超长文本不被截断（长度守恒）", trunc.length === huge.length);
t("applyRegex 超长文本内容完全一致", trunc === huge);
t("applyRegex 超长文本首尾规则都生效",
  vm.runInContext(`(function(){
    var s = "HEAD" + "x".repeat(50000) + "TAIL";
    var o = applyRegex(s, [{find: "HEAD", replace: "H"}, {find: "TAIL", replace: "T"}], 0);
    return o.charAt(0) === "H" && o.charAt(o.length - 1) === "T" &&
      o.length === s.length - 6;
  })()`, c2) === true);

/* ST 正则脚本执行点（chat.js applyRegex）：同一条恶意规则必须被跳过且不改文本 */
const big = "a".repeat(9000) + "!";
t0 = Date.now();
const out = vm.runInContext(
  `applyRegex(${JSON.stringify(big)}, [{find: "(a+)+$", replace: ""}], 0)`, c2);
const ms3 = Date.now() - t0;
t("applyRegex 跳过 ReDoS 规则", out === big);
t("applyRegex 毫秒级返回 (<100ms)", ms3 < 100);

t("applyRegex 跳过重叠分支规则",
  vm.runInContext(`applyRegex(${JSON.stringify(big)}, [{find: "(a|aa)+$", replace: ""}], 0)`, c2) === big);

const okOut = vm.runInContext(
  `applyRegex("hello 世界", [{find: "世界", replace: "world"}], 0)`, c2);
t("applyRegex 正常替换仍工作", okOut === "hello world");



/* ===== 2026-12-13 审计 P0（T-1）：静态闸对"无分组/无分支"形态的绕过 =====
 * 旧闸三条正则要求分组/分支/相邻量词，`/`+`a?`×40+`$/` 全数放行，4000 字输入实测 12s
 * 不返回（~/workspace/your_files/opus-test-audit-20261213.md §6.1）。
 * 用例守住三点：①恶意形态在两条路径都被拒且不挂死测试进程；
 * ②lorebook 与 chat 两处闸实现不漂移；③正常 ST 形态不被误杀。 */
const { execFileSync } = require("child_process");

const EVIL = [
  ["a?×40", "a?".repeat(40) + "$"],
  [".?×40", "?".repeat(40).split("").join(".") + "$"],
  ["[a-z]?×20", "[a-z]?".repeat(20) + "$"],
  ["a{0,1}×10", "a{0,1}".repeat(10) + "$"],
  ["(a?){40}", "(a?){40}$"],
  ["(?:a?){40}", "(?:a?){40}$"],
  ["(a+)+", "(a+)+$"],
  ["((a+))+", "((a+))+$"],
  ["(a|aa)+", "(a|aa)+$"],
  ["a*a*a*", "a*a*a*$"],
  ["\\d+\\d+", "\\d+\\d+$"],
  [".*a.*b.*", ".*a.*b.*$"],
  ["a{1,9}{1,9}", "a{1,9}{1,9}b"],
];
/* 正常 ST 形态：仓库里没有内嵌 ST 卡正则样本（data 世界书键全是纯文本），
 * 这里取自仓库自身正则字面量与常见 ST 正则脚本形态；逐条须能命中。 */
const NORMAL = [
  ["\\*\\*(.+?)\\*\\*", "**加粗**"],
  ["【[^】]*?】", "【林黛玉】"],
  ["(A|B|C)", "B"],
  ["\\d{4}-\\d{2}-\\d{2}", "2026-12-13"],
  ["林.{0,4}玉", "林黛玉"],
  ["<a[^>]*>(.*?)</a>", "<a href=x>y</a>"],
  ["(?:http|https)://[^\\s]+", "https://x"],
  ["\\[.*?\\]", "[引用]"],
  ["(foo|bar)", "bar"],
  ["\\bword\\b", "a word b"],
  ["colou?r", "color"],
  ["^(?:- )?\\*?", "- item"],
];
const probeAsset = require("path").join(__dirname, "fixtures", "redos_probe.js");
let probeOut = null, probeErr = "";
try{
  probeOut = JSON.parse(execFileSync(process.execPath, [probeAsset, WWW], {
    timeout: 8000, stdio: ["ignore", "pipe", "pipe"],
    env: Object.assign({}, process.env, {REDOS_CASES: JSON.stringify({evil: EVIL, normal: NORMAL})}),
  }).toString());
}catch(e){ probeErr = String((e && e.message) || e); }
t("恶意形态：两条路径子进程 8s 内返回（旧闸会 timeout 被杀）", !!probeOut, probeErr.slice(0, 200));
t("恶意形态：lorebook 全部拒绝", !!probeOut && probeOut.bad.filter(x => x.indexOf("lorebook 放行") === 0).length === 0,
  probeOut ? probeOut.bad.join("; ") : "");
t("恶意形态：applyRegex 全部拒绝", !!probeOut && probeOut.bad.filter(x => x.indexOf("applyRegex 未拒绝") === 0).length === 0,
  probeOut ? probeOut.bad.join("; ") : "");
t("正常形态：0 条误杀（两条路径）", !!probeOut && probeOut.bad.filter(x => x.indexOf("正常形态被误杀") === 0).length === 0,
  probeOut ? probeOut.bad.join("; ") : "");
if(probeOut){
  const worst = Math.max.apply(null, Object.values(probeOut.lore).concat(Object.values(probeOut.chat)));
  t("恶意形态：单条最慢耗时 < 1000ms（实测 " + worst + "ms）", worst < 1000);
}

/* 两处闸实现不漂移：源码逐字一致（忽略缩进/空白） */
function grabFn(src, name){
  const at = src.indexOf("function " + name + "(p){");
  if(at < 0) throw new Error("not found: " + name);
  let d = 0;
  for(let k = src.indexOf("{", at); k < src.length; k++){
    if(src[k] === "{") d++;
    else if(src[k] === "}"){ d--; if(!d) return src.slice(at, k + 1); }
  }
  throw new Error("unbalanced: " + name);
}
const normWs = s => s.replace(/\s+/g, " ").trim();
const loreGate = grabFn(fs.readFileSync(WWW + "/rp/lorebook.js", "utf8"), "rxUnsafe");
const chatGate = grabFn(fs.readFileSync(WWW + "/rp/chat.js", "utf8"), "rxUnsafe");
t("两处 ReDoS 闸源码一致（防只修一处）", normWs(loreGate) === normWs(chatGate));

/* 仓库内真实 ST 正则样本（tests/fixtures/regex-ny-*.json，Ny 选项脚本）：不得被误杀。
 * 这类 \s*([\s\S]*?)\s* 的惰性通配是 ST 社区极常见写法，闸必须放行。 */
function fixtureRegex(file){
  const o = JSON.parse(fs.readFileSync("tests/fixtures/" + file, "utf8"));
  const m = /^\/([\s\S]*)\/([a-z]*)$/.exec(o.findRegex);
  return m ? m[1] : o.findRegex;
}
const nySample = '剧情正文……\n<small>接下来你会？\n1️⃣ 追上去问清楚\n2️⃣ 假装没看见\n3️⃣ 躲进茶馆\n4️⃣ 大声喊住他\ntips:"每个选项都会改变好感度"\n</small>\n尾声。';
t("真实 ST 样本 ny-options 未被误杀", run(`RP_LOREBOOK.keyMatches(${JSON.stringify("/" + fixtureRegex("regex-ny-options.json") + "/i")}, ${JSON.stringify(nySample)}, {})`) === true);
t("真实 ST 样本 ny-cleanup 未被误杀", run(`RP_LOREBOOK.keyMatches(${JSON.stringify("/" + fixtureRegex("regex-ny-cleanup.json") + "/i")}, '旧消息 <small>1️⃣ a</small> 结束', {})`) === true);

console.log(`redos: ${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
