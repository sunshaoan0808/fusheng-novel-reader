/* ST regex compatibility (feat/st-regex-compat) regression tests. */
const fs = require("fs"), vm = require("vm");
const WWW = fs.existsSync("assets/www") ? "assets/www" : "www";

function mkCtx(files) {
  const store = {};
  const localStorage = {
    getItem: (k) => (k in store ? store[k] : null),
    setItem: (k, v) => { store[k] = String(v); },
    removeItem: (k) => { delete store[k]; }
  };
  const ctx = { console, localStorage, setTimeout, clearTimeout };
  ctx.window = ctx;
  ctx.globalThis = ctx;
  vm.createContext(ctx);
  for (const f of files) {
    vm.runInContext(fs.readFileSync(WWW + "/" + f, "utf8"), ctx, { filename: f });
  }
  return { ctx, store };
}

const run = (ctx, code) => vm.runInContext(code, ctx);
let pass = 0, fail = 0;
const t = (n, ok) => { if (ok) pass++; else { fail++; console.log("FAIL:", n); } };

const scripts = [
  { scriptName: "wrap", findRegex: "^([\\s\\S]*)$", replaceString: "<user_input>\\n$1\\n</user_input>",
    placement: [1], disabled: false, markdownOnly: false, promptOnly: true,
    minDepth: null, maxDepth: 1 },
  { scriptName: "strip_think", findRegex: "/<thinking>[\\s\\S]*?<\\/thinking>\\n?/g", replaceString: "",
    placement: [2], disabled: false, markdownOnly: true, promptOnly: true,
    minDepth: null, maxDepth: null },
  { scriptName: "old_only", findRegex: "/[\\s\\S]*?<摘要>([\\s\\S]*?)<\\/摘要>[\\s\\S]*/gm", replaceString: "$1",
    placement: [2], disabled: false, markdownOnly: false, promptOnly: true,
    minDepth: 4, maxDepth: null },
  { scriptName: "strip_section", findRegex: "/<section>[\\s\\S]*?<\\/section>\\n?/g", replaceString: "",
    placement: [2], disabled: false, markdownOnly: false, promptOnly: true,
    minDepth: null, maxDepth: null },
  { scriptName: "strip_ending", findRegex: "/<片尾>[\\s\\S]*?<\\/片尾>\\n?/g", replaceString: "",
    placement: [2], disabled: false, markdownOnly: false, promptOnly: true,
    minDepth: null, maxDepth: null },
  { scriptName: "card", findRegex: "<摘要>([\\s\\S]*?)<\\/摘要>", replaceString: '<details class="sum-card-04"><summary>$1</summary>body</details>',
    placement: [2], disabled: false, markdownOnly: true, promptOnly: false,
    minDepth: null, maxDepth: null }
];

const { ctx } = mkCtx(["rp/preset.js"]);
const J = JSON.stringify(scripts);
const msgs = [
  { role: "user", content: "old question" },
  { role: "assistant", content: "a<thinking>hidden</thinking><section>scene</section>b<片尾>tail</片尾>c" },
  { role: "user", content: "new question" }
];
const out = run(ctx, "RP_ST_REGEX.applyPrompt(" + JSON.stringify(msgs) + "," + J + ",{})");
t("prompt: last user wrapped by placement1 promptOnly maxDepth1", out[2].content.indexOf("<user_input>") === 0);
t("prompt: old assistant untouched by placement1", out[1].content.indexOf("<user_input>") < 0);
t("prompt: assistant thinking stripped (promptOnly+markdownOnly)", out[1].content.indexOf("<thinking>") < 0);
t("prompt: assistant section and 片尾 stripped", out[1].content.indexOf("<section>") < 0 && out[1].content.indexOf("<片尾>") < 0);
t("prompt: old user not wrapped beyond maxDepth", out[0].content === "old question");
t("prompt: messages length preserved", out.length === msgs.length);

const d1 = run(ctx, "RP_ST_REGEX.applyDisplay(" + JSON.stringify("x<thinking>secret</thinking>y") + ",'assistant'," + J + ",{depth:0})");
t("display: markdownOnly+promptOnly strips thinking", d1.text === "xy" && d1.blocks.length === 0);
const d2 = run(ctx, "RP_ST_REGEX.applyDisplay(" + JSON.stringify("x<thinking>secret</thinking>y") + ",'user'," + J + ",{depth:0})");
t("display: placement2 not applied to user", d2.text.indexOf("<thinking>") >= 0);


const bal1 = run(ctx, "RP_ST_REGEX.balanceTags('<content>正文没闭合')");
t("balance: unclosed custom tag closed at end", bal1 === "<content>正文没闭合</content>");
const bal2 = run(ctx, "RP_ST_REGEX.balanceTags('<thinking>a<content>b</content>')");
t("balance: outer unclosed closed after inner", bal2 === "<thinking>a<content>b</content></thinking>");
const bal3 = run(ctx, "RP_ST_REGEX.balanceTags('<section>foo')");
t("balance: section tracked like custom tag", bal3 === "<section>foo</section>");
const bal4 = run(ctx, "RP_ST_REGEX.balanceTags('<div>x</div><br><span>ok</span>')");
t("balance: normal html left untouched", bal4 === "<div>x</div><br><span>ok</span>");
const d4 = run(ctx, "RP_ST_REGEX.applyDisplay('<摘要>标题/人物#分类#正文没闭合', 'assistant'," + J + ",{depth:0})");
t("display: unclosed 摘要 auto-closed then card matched", d4.blocks.length === 1 && d4.blocks[0].indexOf("<details open") === 0);

const rawPreset = JSON.stringify({ prompts: [{ name: "p", role: "system", content: "hi", enabled: true }], extensions: { regex_scripts: scripts } });
const parsed = run(ctx, "RP_PRESET.parseFile(" + JSON.stringify(rawPreset) + ", 't.json')");
const d3 = run(ctx, "RP_ST_REGEX.applyDisplay('<摘要>标题</摘要>','assistant'," + J + ",{depth:0})");
t("display: details auto-open", d3.blocks.length === 1 && d3.blocks[0].indexOf("<details open") === 0);
t("parseFile: keeps regexScripts", parsed.ok && parsed.preset.regexScripts && parsed.preset.regexScripts.length === 6);
t("parseFile: normalized regex fields", parsed.preset.regexScripts[0].placement[0] === 1 && parsed.preset.regexScripts[1].markdownOnly === true);

const bal5 = run(ctx, "RP_ST_REGEX.balanceTags('<small>选项A')");
t("balance: html small auto-closed too", bal5 === "<small>选项A</small>");
const dispRaw = run(ctx, "RP_ST_REGEX.applyDisplay('<content>正文没闭</content><p><span style=\"color:#999\">尾</span></p>', 'assistant', [], {depth:0})");
t("display: content wrapper stripped, html block extracted", dispRaw.text === "正文没闭@@STREG0@@" && dispRaw.blocks.length === 1 && dispRaw.blocks[0].indexOf("<span") >= 0);
const dispUnclosed = run(ctx, "RP_ST_REGEX.applyDisplay('<content>正文未闭', 'assistant', [], {depth:0})");
t("display: unclosed content auto-closed then hidden", dispUnclosed.text === "正文未闭");
const bal6 = run(ctx, "RP_ST_REGEX.balanceTags('<content>正文<摘要')");
t("balance: truncated trailing tag removed and open closed", bal6 === "<content>正文</content>");
const dispOrphan = run(ctx, "RP_ST_REGEX.applyDisplay('</span>正文<content>', 'assistant', [], {depth:0})");
t("display: orphan closing tags stripped", dispOrphan.text === "正文");
const dispZh = run(ctx, "RP_ST_REGEX.applyDisplay('<摘要>标题 # 人 # 地 # 正文</摘要>', 'assistant', [], {depth:0})");
t("display: Chinese wrapper tags stripped even without regex", dispZh.text === "标题 # 人 # 地 # 正文");
const fence = run(ctx, "RP_ST_REGEX.balanceTags(':::newspaper 2024年11月3日|星期日|上午九点二十 / 夏文嘉 # 标题 # 副题 # 地点 ✦ 晴')");
t("balance: unclosed :::newspaper header closed", fence.slice(-3) === ":::" && fence.split(":::").length === 3);
const ov1 = run(ctx, "(function(){ var r=RP_PRESET.parseFile(" + JSON.stringify(rawPreset) + ",'t.json'); var p=r.preset; p.regexScripts[0].disabled=false; p.regexScripts[1].disabled=true; RP_PRESET.save(p); RP_PRESET.regexSetDisabled(p.id,0,true); RP_PRESET.regexSetDisabled(p.id,1,false); var g=RP_PRESET.get(p.id); return g.regexScripts[0].disabled===true && g.regexScripts[1].disabled===false; })()");
t("override: per-preset regex toggle persists", ov1 === true);
console.log("test_st_regex:", pass, "pass,", fail, "fail");
process.exit(fail ? 1 : 0);
