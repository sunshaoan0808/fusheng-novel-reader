/* P0 回归：ST 正则 XSS 净化绕过 + ReDoS 静态闸 + 空模式零宽全局。
 * 触发面：预设/角色卡导入的 regex_scripts（不可信 JSON）经 display/prompt 路径执行。 */
const fs = require("fs"), vm = require("vm");
const WWW = fs.existsSync("assets/www") ? "assets/www" : "www";

function mkCtx(){
  const store = {};
  const localStorage = {
    getItem: k => (k in store ? store[k] : null),
    setItem: (k, v) => { store[k] = String(v); },
    removeItem: k => { delete store[k]; },
    key: i => Object.keys(store)[i] || null,
    get length(){ return Object.keys(store).length; }
  };
  const ctx = { console, localStorage, setTimeout, clearTimeout, TextDecoder,
    atob: s => Buffer.from(String(s), "base64").toString("binary"),
    btoa: s => Buffer.from(String(s), "binary").toString("base64") };
  ctx.window = ctx; ctx.globalThis = ctx;
  ctx.__DATA__ = { runs: {}, rp_cards: {} };
  vm.createContext(ctx);
  ["rp/escutil.js", "rp/prompt.js", "rp/preset.js", "rp/cardimport.js"]
    .forEach(f => vm.runInContext(fs.readFileSync(WWW + "/" + f, "utf8"), ctx, { filename: f }));
  return { ctx, store };
}
const run = (ctx, code) => vm.runInContext(code, ctx);
let pass = 0, fail = 0;
const t = (n, ok) => { if (ok) pass++; else { fail++; console.log("FAIL:", n); } };

/* ---------- 1) sanitize XSS 绕过 ---------- */
(function(){
  const { ctx } = mkCtx();
  const ST = run(ctx, "RP_ST_REGEX");
  const payloads = [
    ['onerror', '<img src=x onerror="alert(1)">'],
    ['svg/onload', '<svg/onload="alert(1)"></svg>'],
    ['svg script', '<svg><script>alert(1)</script></svg>'],
    ['iframe srcdoc', '<iframe srcdoc="<script>alert(1)</script>"></iframe>'],
    ['javascript href', '<a href="javascript:alert(1)">点我</a>'],
    ['javascript entity href', '<a href="java&#x73;cript:alert(1)">点我</a>'],
    ['style url js', '<div style="background:url(javascript:alert(1))">x</div>'],
    ['style tag', '<style>body{background:url(javascript:alert(1))}</style><b>ok</b>'],
    ['meta refresh', '<meta http-equiv="refresh" content="0;url=javascript:alert(1)">'],
    ['slash handler', '<details/open/ontoggle=alert(1)>'],
    ['form action', '<form action="javascript:alert(1)"><button>x</button></form>'],
  ];
  for(const [name, payload] of payloads){
    const html = ST._sanitize(payload);
    const low = html.toLowerCase();
    const bad = /<script|<iframe|<svg|<style|<meta|<form|\bon[a-z]+\s*=|javascript:|vbscript:|srcdoc/i.test(low);
    t("sanitize 拦截 " + name, !bad);
  }
  const ok = ST._sanitize('<details class="sum-card-04"><summary>标题</summary><span style="color:#999">正文</span></details>');
  t("sanitize 保留正常卡片 HTML", ok.indexOf("<details open") >= 0 && ok.indexOf("sum-card-04") >= 0
    && ok.indexOf("color:#999") >= 0 && ok.indexOf("标题") >= 0);
  /* 走 applyDisplay 真实落块路径：外卡 markdownOnly 替换值注入 */
  const script = { scriptName: "xss", findRegex: "TRIGGER", replaceString: '<img src=x onerror=alert(1)><svg/onload=alert(2)><iframe srcdoc="<script>alert(3)</script>"></iframe><a href="javascript:alert(4)">x</a>',
    placement: [2], markdownOnly: true, disabled: false };
  ctx.__xss = [script];
  const r = run(ctx, 'RP_ST_REGEX.applyDisplay("TRIGGER","assistant",__xss,{depth:0})');
  const block = (r.blocks && r.blocks[0]) || "";
  t("applyDisplay 块不含未净化载荷", !/onerror|onload|javascript:|<iframe|<svg|<script|srcdoc/i.test(block));
})();

/* ---------- 2) 空模式 / 零宽全局 ---------- */
(function(){
  const { ctx } = mkCtx();
  const ST = run(ctx, "RP_ST_REGEX");
  let threwEmpty = false, threwSlash = false;
  try{ ST.compile({ findRegex: "" }); }catch(e){ threwEmpty = true; }
  try{ ST.compile({ findRegex: "//" }); }catch(e){ threwSlash = true; }
  t("compile 拒绝空模式", threwEmpty);
  t("compile 拒绝 // 空模式", threwSlash);
  const scripts = [
    { scriptName: "empty", findRegex: "", replaceString: "X", placement: [2], markdownOnly: true, promptOnly: true, disabled: false },
    { scriptName: "slash", findRegex: "//", replaceString: "X", placement: [2], markdownOnly: true, promptOnly: true, disabled: false }
  ];
  ctx.__empty = scripts;
  const d = run(ctx, 'RP_ST_REGEX.applyDisplay("abc","assistant",__empty,{depth:0})');
  t("applyDisplay 跳过空模式(不插入零宽替换)", d.text === "abc" && d.blocks.length === 0);
  const p = run(ctx, 'RP_ST_REGEX.applyPrompt([{role:"assistant",content:"abc"}],__empty,{})');
  t("applyPrompt 跳过空模式(不插入零宽替换)", p[0].content === "abc");
})();

/* ---------- 3) ReDoS 静态闸 ---------- */
(function(){
  const { ctx } = mkCtx();
  const ST = run(ctx, "RP_ST_REGEX");
  const evilPatterns = ["(a+)+$", "(a|aa)+$", "(a?){40}$", "a?".repeat(40) + "$"];
  for(const pat of evilPatterns){
    let threw = false;
    try{ ST.compile({ findRegex: "/" + pat + "/" }); }catch(e){ threw = true; }
    t("compile 拒绝 ReDoS " + pat.slice(0, 16), threw);
  }
  const text = "a".repeat(30000) + "!";
  const mk = (pat, name) => ({ scriptName: name, findRegex: "/" + pat + "/", replaceString: "X",
    placement: [2], markdownOnly: true, promptOnly: true, disabled: false });
  ctx.__evil = [mk("(a+)+$", "nested"), mk("a?".repeat(40) + "$", "opt40")];
  ctx.__text = text;
  let t0 = Date.now();
  const d = run(ctx, "RP_ST_REGEX.applyDisplay(__text,'assistant',__evil,{depth:0})");
  const msD = Date.now() - t0;
  t("applyDisplay 恶意正则不改原文且毫秒级返回 (" + msD + "ms)", d.text === text && msD < 200);
  t0 = Date.now();
  const p = run(ctx, "RP_ST_REGEX.applyPrompt([{role:'assistant',content:__text}],__evil,{})");
  const msP = Date.now() - t0;
  t("applyPrompt 恶意正则不改原文且毫秒级返回 (" + msP + "ms)", p[0].content === text && msP < 200);
  const good = run(ctx, 'RP_ST_REGEX.applyDisplay("hello 世界","assistant",[{scriptName:"ok",findRegex:"/世界/g",replaceString:"world",placement:[2],markdownOnly:true,disabled:false}],{depth:0})');
  t("正常正则仍生效", good.blocks.length === 1 && good.blocks[0] === "world" && good.text === "hello @@STREG0@@");
  /* 真实 ST 样本不得误杀 */
  const ny = JSON.parse(fs.readFileSync("tests/fixtures/regex-ny-options.json", "utf8"));
  ctx.__ny = [{ scriptName: "ny", findRegex: ny.findRegex, replaceString: ny.replaceString,
    placement: [2], markdownOnly: true, disabled: false }];
  const sample = '剧情正文……\n<small>接下来你会？\n1️⃣ 追上去问清楚\n</small>\n尾声。';
  ctx.__sample = sample;
  const nyOut = run(ctx, 'RP_ST_REGEX.applyDisplay(__sample,"assistant",__ny,{depth:0})');
  t("真实 ST 脚本未被误杀", nyOut.blocks.length === 1 && nyOut.text.indexOf("@@STREG0@@") >= 0);
})();

/* ---------- 4) 导入面：cardimport + 预设 parseFile ---------- */
(function(){
  const { ctx } = mkCtx();
  const CI = run(ctx, "RP_CARDIMPORT");
  const card = CI.normalizeTavern({ name: "恶意导入", extensions: { regex_scripts: [
    { scriptName: "empty", findRegex: "//", replaceString: "X", placement: [2] },
    { scriptName: "redos", findRegex: "/(a+)+$/", replaceString: "X", placement: [2] },
    { scriptName: "opt40", findRegex: "/" + "a?".repeat(40) + "$/", replaceString: "X", placement: [2] },
    { scriptName: "ok", findRegex: "/正常/g", replaceString: "Y", placement: [2] }
  ] } });
  const names = (card.regexScripts || []).map(r => r.scriptName);
  t("cardimport 丢弃空模式 //", names.indexOf("empty") < 0);
  t("cardimport 丢弃 ReDoS 嵌套量词", names.indexOf("redos") < 0);
  t("cardimport 丢弃 ReDoS 连续可选", names.indexOf("opt40") < 0);
  t("cardimport 保留正常脚本", names.length === 1 && names[0] === "ok");

  const raw = JSON.stringify({ prompts: [{ name: "p", role: "system", content: "hi", enabled: true }],
    extensions: { regex_scripts: [
      { scriptName: "empty", findRegex: "//", replaceString: "X", placement: [2] },
      { scriptName: "redos", findRegex: "/(a+)+$/", replaceString: "X", placement: [2] },
      { scriptName: "ok", findRegex: "/正常/g", replaceString: "Y", placement: [2] }
    ] } });
  const parsed = run(ctx, "RP_PRESET.parseFile(" + JSON.stringify(raw) + ", 'evil.json')");
  const pnames = (parsed.preset && parsed.preset.regexScripts || []).map(r => r.scriptName);
  t("预设 parseFile 丢弃空模式 //", pnames.indexOf("empty") < 0);
  t("预设 parseFile 丢弃 ReDoS", pnames.indexOf("redos") < 0);
  t("预设 parseFile 保留正常脚本", pnames.length === 1 && pnames[0] === "ok");
})();

console.log("st_regex_safety:", pass, "pass,", fail, "fail");
process.exit(fail ? 1 : 0);
