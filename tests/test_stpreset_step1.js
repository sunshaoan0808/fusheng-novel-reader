/* ST 预设追赶第一步（2026-12-06）回归测试：
 *  1) assemble 的 marker 分支也走宏替换（{{char}}/{{user}}）
 *  2) buildMessages 的 ST 分支补回 sysprompt（卡 systemPrompt/creatorNotes）与 flair（文风档）；
 *     卡上没有对应内容时不插入，行为不变
 *  3) 三套内置风格预设出现在 list()、可按 id 取到、且不可被删除/覆盖
 *  4) resolveStPreset 的本聊天覆盖（nd_stpreset_<chatId>）优先于全局；清除后回退全局
 */
const fs = require("fs"), vm = require("vm");
const WWW = fs.existsSync("assets/www") ? "assets/www" : "www";

function mkCtx(files){
  const store = {};
  const localStorage = {
    getItem: (k) => (k in store ? store[k] : null),
    setItem: (k, v) => { store[k] = String(v); },
    removeItem: (k) => { delete store[k]; },
  };
  const ctx = {console, localStorage, setTimeout, clearTimeout,
    setInterval: () => 0, clearInterval(){}};
  ctx.window = ctx; ctx.globalThis = ctx;
  vm.createContext(ctx);
  for(const f of files){
    vm.runInContext(fs.readFileSync(WWW + "/" + f, "utf8"), ctx, {filename: f});
  }
  return {ctx, store};
}
const run = (ctx, code) => vm.runInContext(code, ctx);
let pass = 0, fail = 0;
const t = (n, c) => { c ? pass++ : (fail++, console.log("FAIL:", n)); };

/* ---------- 1) marker 宏替换 ---------- */
(function(){
  const {ctx} = mkCtx(["rp/prompt.js", "rp/preset.js", "rp/preset_builtin.js", "rp/cardimport.js"]);
  const msgs = run(ctx, "RP_PRESET.assemble({prompts:[{name:'d',marker:true,identifier:'charDescription',enabled:true}]}, {charDesc:'{{char}}对{{user}}笑', charName:'阿茶', userName:'阿哲'})");
  t("marker 宏替换 char/user", msgs.length === 1 && msgs[0].content === "阿茶对阿哲笑");
  t("marker 宏替换不再泄漏字面宏", msgs[0].content.indexOf("{{") < 0);
  /* 大小写/空格容忍与系统 subMacros 同款 */
  const m2 = run(ctx, "RP_PRESET.assemble({prompts:[{name:'d',marker:true,identifier:'charDescription',enabled:true}]}, {charDesc:'{{ CHAR }} / {{ user }}', charName:'阿茶', userName:'阿哲'})");
  t("marker 宏大小写/空格容忍", m2[0].content === "阿茶 / 阿哲");
  /* history marker 不应被宏替换（玩家原话保持原样） */
  const m3 = run(ctx, "RP_PRESET.assemble({prompts:[{name:'h',marker:true,identifier:'chatHistory',enabled:true}]}, {history:[{role:'user',content:'{{char}}原话'}], charName:'阿茶', userName:'阿哲'})");
  t("history marker 不做宏替换", m3.length === 1 && m3[0].content === "{{char}}原话");
})();

/* ---------- 2) ST 分支补回 sysprompt / flair ---------- */
const TEST_PRESET = {
  id: "t_step1", name: "第一步测试预设",
  prompts: [
    {name: "总则", role: "system", content: "总则内容", marker: false, enabled: true},
    {name: "角色", role: "system", content: "", marker: true, identifier: "charDescription", enabled: true},
    {name: "性格", role: "system", content: "", marker: true, identifier: "charPersonality", enabled: true},
    {name: "示例", role: "system", content: "", marker: true, identifier: "dialogueExamples", enabled: true},
    {name: "历史", role: "system", content: "", marker: true, identifier: "chatHistory", enabled: true}
  ]
};
(function(){
  const {ctx} = mkCtx(["rp/prompt.js", "rp/preset.js", "rp/preset_builtin.js", "rp/cardimport.js"]);
  ctx.__P = TEST_PRESET;
  ctx.__hist = [{role: "user", content: "来碗茶"}];

  const cardWith = {name: "阿茶", fields: {},
    systemPrompt: "卡片系统提示XYZ", creatorNotes: "作者注ABC", flair: "narrative",
    exampleBlocks: [{turns: [{who: "char", text: "客官请坐，茶马上来。"}]}]};
  ctx.__cardWith = cardWith;
  const b1 = run(ctx, "RP_PROMPT.buildMessages(__cardWith, {novel:'茶馆', personaName:'阿哲', history:__hist}, {maxContext:32768, stPreset:__P})");
  const all1 = b1.messages.map(m => m.content).join("\n");
  t("ST 分支包含卡 systemPrompt", all1.indexOf("卡片系统提示XYZ") >= 0);
  t("ST 分支包含 creatorNotes 作者注", all1.indexOf("【作者注】") >= 0 && all1.indexOf("作者注ABC") >= 0);
  t("ST 分支包含 flair 文风档", all1.indexOf(run(ctx, "RP_PROMPT.FLAIR.narrative.instr")) >= 0);
  t("sysprompt 在 charDescription 之前（经典相对位置）",
    all1.indexOf("卡片系统提示XYZ") < all1.indexOf("【核心人设】"));
  t("flair 在对话示例之前（经典相对位置）",
    all1.indexOf(run(ctx, "RP_PROMPT.FLAIR.narrative.instr")) < all1.indexOf("【对话示例】"));

  const cardWithout = {name: "阿茶", fields: {}};
  ctx.__cardWithout = cardWithout;
  const b2 = run(ctx, "RP_PROMPT.buildMessages(__cardWithout, {novel:'茶馆', personaName:'阿哲', history:__hist}, {maxContext:32768, stPreset:__P})");
  const all2 = b2.messages.map(m => m.content).join("\n");
  t("无 systemPrompt/creatorNotes 时不注入 sysprompt",
    all2.indexOf("【作者注】") < 0 && all2.indexOf("卡片系统提示") < 0);
  t("无 flair 时不注入文风档", all2.indexOf("【文风·") < 0);
  t("无对应内容时仍正常走 ST 预设", b2.stats.stPreset === "第一步测试预设" && b2.messages.length > 0);

  /* 预设已有同名 marker 时不重复插入 */
  const pDup = JSON.parse(JSON.stringify(TEST_PRESET));
  pDup.id = "t_step1_dup";
  pDup.prompts.splice(2, 0, {name: "卡片系统提示", role: "system", content: "", marker: true, identifier: "sysprompt", enabled: true});
  pDup.prompts.splice(4, 0, {name: "文风档", role: "system", content: "", marker: true, identifier: "flair", enabled: true});
  ctx.__PDup = pDup;
  const b3 = run(ctx, "RP_PROMPT.buildMessages(__cardWith, {novel:'茶馆', personaName:'阿哲', history:__hist}, {maxContext:32768, stPreset:__PDup})");
  const all3 = b3.messages.map(m => m.content).join("\n");
  const count = (all3.match(/卡片系统提示XYZ/g) || []).length;
  t("预设已有 sysprompt marker 时不重复注入", count === 1);
  const fcount = (all3.match(new RegExp(run(ctx, "RP_PROMPT.FLAIR.narrative.instr").replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "g")) || []).length;
  t("预设已有 flair marker 时不重复注入", fcount === 1);
})();

/* ---------- 3) 内置风格预设 ---------- */
(function(){
  const {ctx} = mkCtx(["rp/prompt.js", "rp/preset.js", "rp/preset_builtin.js", "rp/cardimport.js"]);
  const list = run(ctx, "RP_PRESET.list()");
  const built = list.filter(p => p && p.builtin);
  t("内置预设恰好 3 套", built.length === 3);
  const ids = built.map(p => p.id).sort().join(",");
  t("内置预设 id 正确", ids === "builtin_classical,builtin_immersive_first,builtin_webnovel");
  t("内置预设名称正确",
    built.map(p => p.name).sort().join(",") === "古典章回,沉浸第一人称,现代网文");

  t("get 可按 id 取内置(古典章回)", run(ctx, "RP_PRESET.get('builtin_classical').name") === "古典章回");
  t("get 可按 id 取内置(现代网文)", run(ctx, "RP_PRESET.get('builtin_webnovel').name") === "现代网文");
  t("get 可按 id 取内置(沉浸第一人称)", run(ctx, "RP_PRESET.get('builtin_immersive_first').name") === "沉浸第一人称");

  /* 语气/规则确实不同（不是只换顺序） */
  const c = run(ctx, "RP_PRESET.get('builtin_classical').prompts.map(function(p){return p.content}).join('\\n')");
  const w = run(ctx, "RP_PRESET.get('builtin_webnovel').prompts.map(function(p){return p.content}).join('\\n')");
  const i = run(ctx, "RP_PRESET.get('builtin_immersive_first').prompts.map(function(p){return p.content}).join('\\n')");
  t("古典章回含章回/回目语汇", c.indexOf("章回") >= 0 && c.indexOf("回目") >= 0);
  t("现代网文含快节奏/钩子语汇", w.indexOf("快") >= 0 && w.indexOf("钩子") >= 0);
  t("沉浸第一人称含第一人称/感官语汇", i.indexOf("第一人称") >= 0 && i.indexOf("感官") >= 0);
  t("三套内容互不相同", c !== w && w !== i && c !== i);
  t("内置预设带角色卡 marker", run(ctx, "RP_PRESET.get('builtin_classical').prompts.some(function(p){return p.marker && p.identifier==='charDescription'})"));

  /* 只读保护 */
  t("remove 内置返回 false", run(ctx, "RP_PRESET.remove('builtin_classical')") === false);
  t("remove 后内置仍在", run(ctx, "!!RP_PRESET.get('builtin_classical')"));
  t("save 覆盖内置返回 false", run(ctx, "RP_PRESET.save({id:'builtin_classical',name:'HACK',prompts:[]})") === false);
  t("save 覆盖后内置名称不变", run(ctx, "RP_PRESET.get('builtin_classical').name") === "古典章回");
  t("修改 get 返回值不污染注册表",
    run(ctx, "var _x=RP_PRESET.get('builtin_classical');_x.name='X';RP_PRESET.get('builtin_classical').name") === "古典章回");
  t("条目 CRUD 拒绝内置", run(ctx, "RP_PRESET.deleteEntry('builtin_classical',0)") === null);

  /* 用户预设与内置并存 */
  run(ctx, "RP_PRESET.save({id:'user_x',name:'用户预设',prompts:[{name:'a',content:'b',enabled:true}]})");
  const list2 = run(ctx, "RP_PRESET.list()");
  t("list 同时含内置与用户预设", list2.filter(p => p.builtin).length === 3 && list2.some(p => p.id === "user_x"));
})();

/* ---------- 4) 按聊天绑定 ---------- */
(function(){
  const {ctx} = mkCtx(["rp/prompt.js", "rp/preset.js", "rp/preset_builtin.js", "js/app_chat_core.js"]);
  run(ctx, "localStorage.setItem('nd_rp_cfg_v1', JSON.stringify({stPreset:'builtin_classical'}))");
  run(ctx, "CHAT.mode='single'; CHAT.runId='r1'; CHAT.name='阿茶'; CHAT.members=[];");
  t("无覆盖时走全局", run(ctx, "resolveStPreset().id") === "builtin_classical");

  const cid = run(ctx, "chatKey('r1','阿茶')");
  t("chatKey 口径", cid === "nd_chat_r1_阿茶");
  run(ctx, "localStorage.setItem('nd_stpreset_' + chatKey('r1','阿茶'), 'builtin_webnovel')");
  t("本聊天覆盖优先于全局", run(ctx, "resolveStPreset().id") === "builtin_webnovel");

  run(ctx, "localStorage.removeItem('nd_stpreset_' + chatKey('r1','阿茶'))");
  t("清除覆盖后回退全局", run(ctx, "resolveStPreset().id") === "builtin_classical");

  /* 无全局、无覆盖 → null */
  run(ctx, "localStorage.removeItem('nd_rp_cfg_v1')");
  t("全局与覆盖都为空时返回 null", run(ctx, "resolveStPreset()") === null);

  /* 别的聊天的覆盖不影响当前聊天 */
  run(ctx, "localStorage.setItem('nd_rp_cfg_v1', JSON.stringify({stPreset:'builtin_classical'}))");
  run(ctx, "localStorage.setItem('nd_stpreset_' + chatKey('r2','别人'), 'builtin_webnovel')");
  t("别的聊天的覆盖不串台", run(ctx, "resolveStPreset().id") === "builtin_classical");

  /* 群聊按成员拼 key，与 nd_temp_ 同口径 */
  run(ctx, "CHAT.mode='group'; CHAT.runId='r1'; CHAT.members=['阿茶','阿哲']; CHAT.name=null;");
  run(ctx, "localStorage.setItem('nd_stpreset_' + chatKey('r1','阿茶,阿哲'), 'builtin_immersive_first')");
  t("群聊覆盖按成员 key 生效", run(ctx, "resolveStPreset().id") === "builtin_immersive_first");
})();

console.log(`\nstpreset_step1: ${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
