/* 名称标签自动启停回归（纯 Node，零依赖）：
 *  - 【标签】/【A&B】/【A|B】/多条件组 解析与匹配；坏输入不抛错；clean name 去标签
 *  - activeTags 来源：实时绑定 ST 预设名（含 nd_stpreset_<chatId> 覆盖）、run/世界标题、并集
 *  - 预设提示词 / 预设正则 / 角色卡局部正则 / 世界书条目按 activeTags 自动启停
 *  - nd_stregex_off_<pid> 与 nd_cardregex_off_<cardId> 用户覆盖优先，互不串用
 *  - 自动结果不写回预设源/localStorage；切换预设/书/聊天后自动结果随之变化
 *  - 标签不进入 prompt 内容（作品标题/世界书标题用 clean name）
 */
const fs = require("fs"), vm = require("vm");
const WWW = fs.existsSync("assets/www") ? "assets/www" : "www";
let pass = 0, fail = 0;
const t = (n, c, d) => { c ? pass++ : (fail++, console.log("FAIL:", n, d === undefined ? "" : d)); };

function mkLS(){
  const m = {};
  return {
    getItem: k => (k in m ? m[k] : null),
    setItem: (k, v) => { m[k] = String(v); },
    removeItem: k => { delete m[k]; },
    key: i => Object.keys(m)[i] || null,
    get length(){ return Object.keys(m).length; },
    __m: m
  };
}
function mkCtx(files){
  const ls = mkLS();
  const ctx = { console, JSON, Math, Date, localStorage: ls,
    setTimeout, clearTimeout, setInterval: () => 0, clearInterval: () => {},
    fetch: () => Promise.reject(new Error("no net")),
    alert(){}, confirm(){ return true; }, prompt(){ return null; } };
  ctx.window = ctx; ctx.globalThis = ctx;
  ctx.__DATA__ = { runs: {}, rp_cards: {}, index: [] };
  vm.createContext(ctx);
  for (const f of files)
    vm.runInContext(fs.readFileSync(WWW + "/" + f, "utf8"), ctx, { filename: f });
  const run = (code) => vm.runInContext(code, ctx);
  return { ctx, store: ls.__m, run };
}

/* ================= 1. 标签语法与解析 ================= */
(function(){
  const { run } = mkCtx(["rp/prompt.js", "rp/preset.js"]);
  const p = run("RP_TAGS.parseName('众生相【甜宠】【现代】')");
  t("解析多个标签组并得到 clean name", p.clean === "众生相" && p.tags.length === 2
    && p.tags.indexOf("甜宠") >= 0 && p.tags.indexOf("现代") >= 0 && p.groups.length === 2,
    JSON.stringify(p));
  t("stripTags/parseTags 别名", run("RP_TAGS.stripTags('众生相【甜宠】')") === "众生相"
    && JSON.stringify(run("RP_TAGS.parseTags('众生相【甜宠】【现代】')")) === JSON.stringify(["甜宠", "现代"]));
  t("无标签不匹配返回 null", run("RP_TAGS.matchName('普通名称', ['甜宠'])") === null
    && run("RP_TAGS.isTagged('普通名称')") === false);
  t("单标签命中/不命中", run("RP_TAGS.matchName('标题【甜宠】', ['甜宠'])") === true
    && run("RP_TAGS.matchName('标题【甜宠】', ['现代'])") === false);
  t("AND 条件需全部命中", run("RP_TAGS.matchName('标题【A&B】', ['A'])") === false
    && run("RP_TAGS.matchName('标题【A&B】', ['A','B'])") === true
    && run("RP_TAGS.matchName('标题【A&B】', ['B','C'])") === false);
  t("OR 条件任一命中", run("RP_TAGS.matchName('标题【A|B】', ['A'])") === true
    && run("RP_TAGS.matchName('标题【A|B】', ['B'])") === true
    && run("RP_TAGS.matchName('标题【A|B】', ['C'])") === false);
  t("多个条件组任一组命中即匹配", run("RP_TAGS.matchName('标题【A&B】【C|D】', ['A'])") === false
    && run("RP_TAGS.matchName('标题【A&B】【C|D】', ['A','B'])") === true
    && run("RP_TAGS.matchName('标题【A&B】【C|D】', ['D'])") === true
    && run("RP_TAGS.matchName('标题【A&B】【C|D】', ['C'])") === true);
  t("全角分隔符兼容", run("RP_TAGS.matchName('标题【A＆B】', ['A','B'])") === true
    && run("RP_TAGS.matchName('标题【A｜B】', ['B'])") === true);
  const bad = run("['', null, undefined, 123, {}, [], '【】', '【A', '名称】', '【A|】', '【&】', '【A&&B】'].map(function(x){"
    + "try{ var p = RP_TAGS.parseName(x); return {ok:true, clean:p.clean, tags:p.tags}; }catch(e){ return {ok:false}; } })");
  t("坏输入不抛错", bad.every(x => x.ok));
  t("空括号/未闭合不产生标签", run("RP_TAGS.parseName('【】').tags.length") === 0
    && run("RP_TAGS.parseName('【A').tags.length") === 0
    && run("RP_TAGS.parseName(null).clean") === "");
})();

/* ================= 2. 主链路 ================= */
function mkPreset(id, name){
  return {
    id: id,
    name: name,
    prompts: [
      { name: "基线", role: "system", content: "BASE_PROMPT", enabled: true, marker: false },
      { name: "禁用的无标签", role: "system", content: "UNTAGGED_OFF", enabled: false, marker: false },
      { name: "甜宠提示【甜宠】", role: "system", content: "SWEET_PROMPT", enabled: false, marker: false },
      { name: "现代提示【现代】", role: "system", content: "MODERN_PROMPT", enabled: true, marker: false },
      { name: "双标签提示【甲&乙】", role: "system", content: "AB_PROMPT", enabled: true, marker: false },
      { name: "或标签提示【甲|乙】", role: "system", content: "A_OR_B_PROMPT", enabled: false, marker: false }
    ],
    regexScripts: [
      { scriptName: "普通脚本", findRegex: "/x/g", replaceString: "y", placement: [2], disabled: false },
      { scriptName: "停用普通", findRegex: "/off/g", replaceString: "z", placement: [2], disabled: true },
      { scriptName: "甜宠脚本【甜宠】", findRegex: "/sweet/g", replaceString: "S", placement: [2], disabled: true },
      { scriptName: "现代脚本【现代】", findRegex: "/modern/g", replaceString: "M", placement: [2], disabled: false },
      { scriptName: "双标签脚本【甲&乙】", findRegex: "/ab/g", replaceString: "AB", placement: [2], disabled: false },
      { scriptName: "或标签脚本【甲|乙】", findRegex: "/aorb/g", replaceString: "OR", placement: [2], disabled: true }
    ]
  };
}

const main = mkCtx(["rp/scope.js", "rp/lorebook.js", "rp/prompt.js", "rp/preset.js", "js/app_chat_core.js", "rp/chat.js"]);
const { ctx, store, run } = main;
const P_SWEET = mkPreset("t_sweet", "甜宠预设【甜宠】");
const P_PLAIN = mkPreset("t_plain", "无标签预设");
const P_CHAT = mkPreset("t_chat", "本聊天预设【乙】");
const CARD = {
  id: "card_tag_1", name: "阿茶",
  raw: { extensions: { regex_scripts: [
    { id: "c0", scriptName: "卡普通", findRegex: "/a/g", replaceString: "b", placement: [2], disabled: false },
    { id: "c1", scriptName: "卡停用普通", findRegex: "/c/g", replaceString: "d", placement: [2], disabled: true },
    { id: "c2", scriptName: "卡甜宠【甜宠】", findRegex: "/e/g", replaceString: "f", placement: [2], disabled: true },
    { id: "c3", scriptName: "卡现代【现代】", findRegex: "/g/g", replaceString: "h", placement: [2], disabled: false },
    { id: "c4", scriptName: "卡双标签【甲&乙】", findRegex: "/i/g", replaceString: "j", placement: [2], disabled: false },
    { id: "c5", scriptName: "卡或标签【甲|乙】", findRegex: "/k/g", replaceString: "l", placement: [2], disabled: true }
  ] } }
};
const CARD2 = {
  id: "card_tag_2", name: "阿茶2",
  raw: { extensions: { regex_scripts: [
    { id: "d0", scriptName: "卡2普通", findRegex: "/m/g", replaceString: "n", placement: [2], disabled: false },
    { id: "d1", scriptName: "卡2甜宠【甜宠】", findRegex: "/o/g", replaceString: "p", placement: [2], disabled: true }
  ] } }
};

run("RP_PRESET.save(" + JSON.stringify(P_SWEET) + ")");
run("RP_PRESET.save(" + JSON.stringify(P_PLAIN) + ")");
run("RP_PRESET.save(" + JSON.stringify(P_CHAT) + ")");
const sourceSnapshot = store.nd_stpresets;

run(`
  __DATA__.runs.r1 = {run_id:'r1', title:'无标签作品', name:''};
  __DATA__.runs.r2 = {run_id:'r2', title:'甲乙世界【甲】【乙】', name:''};
  localStorage.setItem('nd_rp_cfg_v1', JSON.stringify({stPreset:'t_sweet'}));
  CHAT.mode='single'; CHAT.runId='r1'; CHAT.name='阿茶'; CHAT.members=[];
`);

/* ---- 2.1 预设名标签自动启停 ---- */
t("resolveStPreset 按全局配置取到预设", run("resolveStPreset().id") === "t_sweet");
const gSweet = run("RP_PRESET.get('t_sweet')");
t("预设名标签自动启用带标签提示词(源 enabled=false 也启用)",
  gSweet.prompts[2].enabled === true);
t("预设名标签自动停用不匹配提示词",
  gSweet.prompts[3].enabled === false && gSweet.prompts[4].enabled === false && gSweet.prompts[5].enabled === false);
t("无标签提示词保持原 enabled/disabled",
  gSweet.prompts[0].enabled === true && gSweet.prompts[1].enabled === false);
t("预设名标签自动启用/停用正则脚本",
  gSweet.regexScripts[2].disabled === false && gSweet.regexScripts[3].disabled === true
  && gSweet.regexScripts[4].disabled === true && gSweet.regexScripts[5].disabled === true);
t("无标签正则保持原 disabled",
  gSweet.regexScripts[0].disabled === false && gSweet.regexScripts[1].disabled === true);

const asmTexts = run("RP_PRESET.assemble(RP_PRESET.get('t_sweet'), {charName:'阿茶', userName:'阿哲', history:[]}).map(function(m){return m.content;}).join('\\n')");
t("assemble 使用自动启用提示词并跳过停用提示词",
  asmTexts.includes("BASE_PROMPT") && asmTexts.includes("SWEET_PROMPT")
  && !asmTexts.includes("MODERN_PROMPT") && !asmTexts.includes("UNTAGGED_OFF") && !asmTexts.includes("AB_PROMPT"));
const rawAsmTexts = run("RP_PRESET.assemble(" + JSON.stringify(P_SWEET) + ", {charName:'阿茶', userName:'阿哲', history:[]}).map(function(m){return m.content;}).join('\\n')");
t("assemble 对原始预设对象同样按标签过滤",
  rawAsmTexts.includes("SWEET_PROMPT") && !rawAsmTexts.includes("MODERN_PROMPT"));

const built = run("RP_PROMPT.buildMessages(" + JSON.stringify({ name: "阿茶", fields: {} })
  + ", {novel:'无标签作品', personaName:'阿哲', history:[], worldbook:[]}, {maxContext:32768, stPreset:"
  + JSON.stringify(P_SWEET) + "})");
const builtText = built.messages.map(m => m.content).join("\n");
t("buildMessages 按标签注入启用提示词/跳过停用提示词",
  builtText.includes("BASE_PROMPT") && builtText.includes("SWEET_PROMPT")
  && !builtText.includes("MODERN_PROMPT") && !builtText.includes("AB_PROMPT")
  && !builtText.includes("A_OR_B_PROMPT") && !builtText.includes("UNTAGGED_OFF"));

run("var __origApplyPrompt = RP_ST_REGEX.applyPrompt; var __capturedRegex = null;"
  + " RP_ST_REGEX.applyPrompt = function(msgs, scripts, opts){"
  + " __capturedRegex = scripts.map(function(r){ return {scriptName:r.scriptName, disabled:r.disabled}; });"
  + " return __origApplyPrompt(msgs, scripts, opts); };");
run("RP_PROMPT.buildMessages(" + JSON.stringify({ name: "阿茶", fields: {} })
  + ", {novel:'无标签作品', personaName:'阿哲', history:[], worldbook:[]}, {maxContext:32768, stPreset:"
  + JSON.stringify(P_SWEET) + "})");
const captured = run("__capturedRegex") || [];
const capNames = captured.map(r => r.scriptName);
t("applyPrompt 只收到启用的预设正则",
  capNames.includes("普通脚本") && capNames.includes("甜宠脚本【甜宠】")
  && !capNames.includes("停用普通") && !capNames.includes("现代脚本【现代】")
  && !capNames.includes("双标签脚本【甲&乙】") && !capNames.includes("或标签脚本【甲|乙】")
  && captured.every(r => !r.disabled), JSON.stringify(captured));
run("RP_ST_REGEX.applyPrompt = __origApplyPrompt;");

/* ---- 2.2 run/世界标题标签、并集、per-chat 覆盖 ---- */
run("localStorage.setItem('nd_rp_cfg_v1', JSON.stringify({stPreset:'t_plain'}));"
  + " __DATA__.runs.r1 = {run_id:'r1', title:'现代世界【现代】', name:''};");
const gRunTitle = run("RP_PRESET.get('t_plain')");
t("run 标题标签控制提示词与正则自动启停",
  gRunTitle.prompts[3].enabled === true && gRunTitle.prompts[2].enabled === false
  && gRunTitle.regexScripts[3].disabled === false && gRunTitle.regexScripts[2].disabled === true);

run("__DATA__.runs.r1 = {run_id:'r1', title:'', name:'双标签世界【甲&乙】'};");
const gRunName = run("RP_PRESET.get('t_plain')");
t("run name 字段同样参与标签解析(AND 全中/OR 命中)",
  gRunName.prompts[4].enabled === true && gRunName.prompts[5].enabled === true
  && gRunName.regexScripts[4].disabled === false && gRunName.regexScripts[5].disabled === false
  && gRunName.prompts[2].enabled === false && gRunName.prompts[3].enabled === false);

run("localStorage.setItem('nd_rp_cfg_v1', JSON.stringify({stPreset:'t_sweet'}));"
  + " __DATA__.runs.r1 = {run_id:'r1', title:'现代世界【现代】', name:''};");
const gUnion = run("RP_PRESET.get('t_sweet')");
t("预设名与 run 标题 activeTags 取并集",
  gUnion.prompts[2].enabled === true && gUnion.prompts[3].enabled === true
  && gUnion.prompts[4].enabled === false && gUnion.prompts[5].enabled === false
  && gUnion.regexScripts[2].disabled === false && gUnion.regexScripts[3].disabled === false
  && gUnion.regexScripts[4].disabled === true);

run("localStorage.setItem('nd_stpreset_' + chatKey('r1','阿茶'), 't_chat');"
  + " __DATA__.runs.r1 = {run_id:'r1', title:'无标签作品', name:''};");
t("per-chat 预设覆盖被 resolveStPreset 采用", run("resolveStPreset().id") === "t_chat");
const gChat = run("RP_PRESET.get('t_chat')");
t("per-chat 预设名标签(乙)自动启用 OR 条目并停用其他",
  gChat.prompts[5].enabled === true && gChat.regexScripts[5].disabled === false
  && gChat.prompts[4].enabled === false && gChat.regexScripts[4].disabled === true
  && gChat.prompts[2].enabled === false && gChat.prompts[3].enabled === false);

run("localStorage.removeItem('nd_stpreset_' + chatKey('r1','阿茶'));"
  + " localStorage.setItem('nd_rp_cfg_v1', JSON.stringify({stPreset:'t_plain'}));"
  + " __DATA__.runs.r1 = {run_id:'r1', title:'现代世界【现代】', name:''};");
const gNoResidue = run("RP_PRESET.get('t_plain')");
t("移除 per-chat 覆盖并切换预设/书名后自动结果不残留",
  gNoResidue.prompts[5].enabled === false && gNoResidue.prompts[3].enabled === true
  && gNoResidue.regexScripts[5].disabled === true && gNoResidue.regexScripts[3].disabled === false);

run("CHAT.runId='r2';");
const gBook2 = run("RP_PRESET.get('t_plain')");
t("切换书/聊天后按新 run 标题标签重新计算",
  gBook2.prompts[4].enabled === true && gBook2.prompts[5].enabled === true
  && gBook2.prompts[2].enabled === false && gBook2.prompts[3].enabled === false
  && gBook2.regexScripts[4].disabled === false && gBook2.regexScripts[5].disabled === false
  && gBook2.regexScripts[2].disabled === true && gBook2.regexScripts[3].disabled === true);
run("CHAT.runId='r1';");
const gBack1 = run("RP_PRESET.get('t_plain')");
t("切回原聊天恢复原自动结果",
  gBack1.prompts[3].enabled === true && gBack1.prompts[4].enabled === false
  && gBack1.regexScripts[3].disabled === false && gBack1.regexScripts[4].disabled === true);

t("自动启停不改写预设源 localStorage", store.nd_stpresets === sourceSnapshot);
t("自动启停不写入任何正则覆盖键",
  !("nd_stregex_off_t_sweet" in store) && !("nd_stregex_off_t_plain" in store)
  && !("nd_stregex_off_t_chat" in store) && !("nd_cardregex_off_card_tag_1" in store));

/* ---- 2.3 get->save / updateEntry 不把自动状态写回源 ---- */
run("localStorage.setItem('nd_rp_cfg_v1', JSON.stringify({stPreset:'t_sweet'}));"
  + " __DATA__.runs.r1 = {run_id:'r1', title:'无标签作品', name:''};");
run("RP_PRESET.save(RP_PRESET.get('t_sweet'));");
const saved = JSON.parse(store.nd_stpresets).find(p => p.id === "t_sweet");
t("get 后 save 不把自动启停结果写回源",
  saved.prompts[2].enabled === false && saved.prompts[3].enabled === true
  && saved.regexScripts[2].disabled === true && saved.regexScripts[3].disabled === false);
run("RP_PRESET.updateEntry('t_sweet', 0, {content:'BASE_PROMPT_EDITED'});");
const afterUpd = JSON.parse(store.nd_stpresets).find(p => p.id === "t_sweet");
t("updateEntry 保留源 enabled/disabled 不被自动状态污染",
  afterUpd.prompts[0].content === "BASE_PROMPT_EDITED"
  && afterUpd.prompts[2].enabled === false && afterUpd.prompts[3].enabled === true
  && afterUpd.regexScripts[2].disabled === true && afterUpd.regexScripts[3].disabled === false);

/* ---- 2.4 预设正则 override 优先且不被覆盖/清除 ---- */
run("localStorage.setItem('nd_stregex_off_t_sweet', JSON.stringify({'2':true,'3':false}));");
const gOv = run("RP_PRESET.get('t_sweet')");
t("用户 override 禁用优先于自动启用", gOv.regexScripts[2].disabled === true);
t("用户 override 启用优先于自动停用", gOv.regexScripts[3].disabled === false);
t("用户 override 不影响无标签脚本",
  gOv.regexScripts[0].disabled === false && gOv.regexScripts[1].disabled === true);
const ovRaw = store.nd_stregex_off_t_sweet;
run("RP_PRESET.get('t_sweet'); RP_PRESET.list(); RP_PRESET.effectiveRegexScripts(RP_PRESET.get('t_sweet'));");
t("读取/自动结果不覆盖或清除用户 override 键",
  store.nd_stregex_off_t_sweet === ovRaw
  && JSON.parse(store.nd_stregex_off_t_sweet)["2"] === true
  && JSON.parse(store.nd_stregex_off_t_sweet)["3"] === false);
const eff = run("RP_PRESET.effectiveRegexScripts(RP_PRESET.get('t_sweet')).map(function(r){ return r.disabled; })");
t("effectiveRegexScripts 应用 override", eff[2] === true && eff[3] === false && eff[0] === false);
run("RP_PRESET.regexResetDisabled('t_sweet');");
const gReset = run("RP_PRESET.get('t_sweet')");
t("恢复默认后回到自动启停状态",
  gReset.regexScripts[2].disabled === false && gReset.regexScripts[3].disabled === true);

/* ---- 2.5 角色卡局部正则按标签/override 生效，且与预设隔离 ---- */
const cardJson = JSON.stringify(CARD);
const csSweet = run("RP_CARD_REGEX.scriptsForCard(" + cardJson + ")");
t("角色卡局部正则按预设名标签自动启停",
  csSweet[0].disabled === false && csSweet[1].disabled === true
  && csSweet[2].disabled === false && csSweet[3].disabled === true
  && csSweet[4].disabled === true && csSweet[5].disabled === true);
const activeNames = run("RP_CARD_REGEX.activeScripts(" + cardJson + ").map(function(r){ return r.scriptName; })");
t("activeScripts 只返回启用后的角色卡正则",
  activeNames.length === 2 && activeNames.includes("卡普通") && activeNames.includes("卡甜宠【甜宠】"),
  JSON.stringify(activeNames));

run("localStorage.setItem('nd_stpreset_' + chatKey('r1','阿茶'), 't_chat');");
const csChat = run("RP_CARD_REGEX.scriptsForCard(" + cardJson + ")");
t("切换聊天/预设标签后角色卡正则自动结果随之变化",
  csChat[5].disabled === false && csChat[2].disabled === true
  && csChat[3].disabled === true && csChat[4].disabled === true);
run("localStorage.removeItem('nd_stpreset_' + chatKey('r1','阿茶'));");
run("localStorage.setItem('nd_rp_cfg_v1', JSON.stringify({stPreset:'t_plain'}));"
  + " __DATA__.runs.r1 = {run_id:'r1', title:'现代世界【现代】', name:''};");
const csRun = run("RP_CARD_REGEX.scriptsForCard(" + cardJson + ")");
t("角色卡正则使用 run 标题标签且切换后不残留",
  csRun[3].disabled === false && csRun[2].disabled === true && csRun[5].disabled === true);

run("localStorage.setItem('nd_rp_cfg_v1', JSON.stringify({stPreset:'t_sweet'}));"
  + " __DATA__.runs.r1 = {run_id:'r1', title:'无标签作品', name:''};"
  + " localStorage.setItem('nd_cardregex_off_card_tag_1', JSON.stringify({'2':true,'3':false}));");
const csOv = run("RP_CARD_REGEX.scriptsForCard(" + cardJson + ")");
t("角色卡 override 优先于标签自动状态",
  csOv[2].disabled === true && csOv[3].disabled === false);
t("角色卡 override 不影响无标签脚本",
  csOv[0].disabled === false && csOv[1].disabled === true);
const cardOvRaw = store.nd_cardregex_off_card_tag_1;
run("RP_CARD_REGEX._loadOff('card_tag_1'); RP_CARD_REGEX.currentScripts(); RP_PRESET.get('t_sweet');");
t("角色卡 override 键不被读取/自动结果改写",
  store.nd_cardregex_off_card_tag_1 === cardOvRaw);
const csCard2 = run("RP_CARD_REGEX.scriptsForCard(" + JSON.stringify(CARD2) + ")");
t("不同角色卡不串用 override（卡2按自身标签自动）",
  csCard2[0].disabled === false && csCard2[1].disabled === false);

run("localStorage.setItem('nd_stregex_off_t_sweet', JSON.stringify({'2':true}));");
const csPresetSep = run("RP_CARD_REGEX.scriptsForCard(" + cardJson + ")");
t("预设 override 与角色卡 override 隔离",
  csPresetSep[2].disabled === true);
run("RP_PRESET.regexResetDisabled('t_sweet'); RP_CARD_REGEX.regexResetDisabled('card_tag_1');");
const csReset = run("RP_CARD_REGEX.scriptsForCard(" + cardJson + ")");
t("恢复角色卡默认后回到标签自动状态",
  csReset[2].disabled === false && csReset[3].disabled === true);

/* ---- 2.6 世界书条目按标签过滤 ---- */
const WB = [
  { title: "普通条", trigger_keywords: ["测试"], rules: "WB_BASE", enabled: true, priority: 90, constant: true },
  { title: "停用普通条", key: ["测试"], content: "WB_OFF", enabled: false, priority: 91, constant: true },
  { title: "甜宠条【甜宠】", trigger_keywords: ["测试"], rules: "WB_SWEET", enabled: false, priority: 92, constant: true },
  { title: "现代条【现代】", trigger_keywords: ["测试"], rules: "WB_MODERN", enabled: true, priority: 93, constant: true },
  { title: "双标签条【甲&乙】", trigger_keywords: ["测试"], rules: "WB_AB", enabled: true, priority: 94, constant: true },
  { title: "或标签条【甲|乙】", trigger_keywords: ["测试"], rules: "WB_A_OR_B", enabled: true, priority: 95, constant: true }
];
run("localStorage.setItem('nd_rp_cfg_v1', JSON.stringify({stPreset:'t_sweet'}));"
  + " __DATA__.runs.r1 = {run_id:'r1', title:'无标签作品', name:''};");
const pwSweet = run("promptWorldbook(" + JSON.stringify({ title: "无标签作品", worldbook: WB })
  + ", 'r1', null, null)");
const titlesSweet = pwSweet.map(e => e.title);
t("世界书命中标签条目保留并自动启用",
  titlesSweet.includes("普通条") && titlesSweet.includes("甜宠条【甜宠】")
  && pwSweet.find(e => e.title === "甜宠条【甜宠】").enabled === true,
  JSON.stringify(titlesSweet));
t("世界书不命中标签条目跳过，无标签条目保持原形态",
  titlesSweet.includes("停用普通条") && !titlesSweet.includes("现代条【现代】")
  && !titlesSweet.includes("双标签条【甲&乙】") && !titlesSweet.includes("或标签条【甲|乙】"));
const wbLore = run("RP_PROMPT.buildLore(" + JSON.stringify(WB) + ", '测试', 5000, 1)");
const wbLoreText = wbLore.text || "";
t("世界书进入 prompt 时命中标签保留、不命中与无标签停用均不注入",
  wbLoreText.includes("WB_BASE") && wbLoreText.includes("WB_SWEET")
  && !wbLoreText.includes("WB_OFF") && !wbLoreText.includes("WB_MODERN")
  && !wbLoreText.includes("WB_AB") && !wbLoreText.includes("WB_A_OR_B"), wbLoreText);
const mutCheck = run("var __wbIn = " + JSON.stringify(WB)
  + "; var __pwIn = promptWorldbook({title:'无标签作品', worldbook:__wbIn}, 'r1', null, null); __wbIn[2].enabled");
t("promptWorldbook 过滤不修改源世界书条目", mutCheck === false);

run("localStorage.setItem('nd_rp_cfg_v1', JSON.stringify({stPreset:'t_plain'}));"
  + " __DATA__.runs.r1 = {run_id:'r1', title:'现代世界【现代】', name:''};");
const pwModern = run("promptWorldbook(" + JSON.stringify({ title: "现代世界【现代】", worldbook: WB })
  + ", 'r1', null, null)").map(e => e.title);
t("切换预设/书名后世界书按新 activeTags 过滤",
  pwModern.includes("普通条") && pwModern.includes("现代条【现代】")
  && !pwModern.includes("甜宠条【甜宠】") && !pwModern.includes("双标签条【甲&乙】"));

run("CHAT.runId='r2';");
const pwBook2 = run("promptWorldbook(" + JSON.stringify({ title: "甲乙世界【甲】【乙】", worldbook: WB })
  + ", 'r2', null, null)").map(e => e.title);
t("切换书后世界书按新 run 标题标签过滤",
  pwBook2.includes("普通条") && pwBook2.includes("双标签条【甲&乙】")
  && pwBook2.includes("或标签条【甲|乙】") && !pwBook2.includes("甜宠条【甜宠】")
  && !pwBook2.includes("现代条【现代】"));
run("CHAT.runId='r1';");

/* ---- 2.7 用户自建世界书 userLore 带标签的停用条目 ---- */
run("localStorage.setItem('nd_lore_r1', JSON.stringify(["
  + "{id:'u_sweet', name:'用户甜宠【甜宠】', key:['测试'], content:'USER_WB_SWEET', enabled:false, priority:1},"
  + "{id:'u_modern', name:'用户现代【现代】', key:['测试'], content:'USER_WB_MODERN', enabled:true, priority:2},"
  + "{id:'u_off', name:'用户停用', key:['测试'], content:'USER_OFF', enabled:false, priority:3}"
  + "]));");
run("localStorage.setItem('nd_rp_cfg_v1', JSON.stringify({stPreset:'t_sweet'}));"
  + " __DATA__.runs.r1 = {run_id:'r1', title:'无标签作品', name:''};");
const ul = run("userLore('r1')");
t("userLore 保留带标签的源停用条目交由自动启停判定",
  ul.some(e => e.title === "用户甜宠【甜宠】") && ul.some(e => e.title === "用户现代【现代】"));
t("userLore 仍过滤无标签停用条目", !ul.some(e => e.title === "用户停用"));
const loreSource = store.nd_lore_r1;
const pwUserSweet = run("promptWorldbook({title:'无标签作品', worldbook:[]}, 'r1', null, null)").map(e => e.title);
t("用户世界书带标签条目按 activeTags 自动启停",
  pwUserSweet.includes("用户甜宠【甜宠】") && !pwUserSweet.includes("用户现代【现代】")
  && !pwUserSweet.includes("用户停用"));
run("localStorage.setItem('nd_rp_cfg_v1', JSON.stringify({stPreset:'t_plain'}));"
  + " __DATA__.runs.r1 = {run_id:'r1', title:'现代世界【现代】', name:''};");
const pwUserModern = run("promptWorldbook({title:'现代世界【现代】', worldbook:[]}, 'r1', null, null)").map(e => e.title);
t("用户世界书切换 run 标题后自动结果变化",
  pwUserModern.includes("用户现代【现代】") && !pwUserModern.includes("用户甜宠【甜宠】"));
t("世界书自动过滤不改写用户世界书源 localStorage", store.nd_lore_r1 === loreSource);

/* ---- 2.8 buildLore 标签过滤且 clean title 不把标签拼进 prompt ---- */
const LORE = [
  { title: "常驻普通", name: "常驻普通", key: [], trigger_keywords: [], rules: "LORE_BASE",
    content: "LORE_BASE", constant: true, enabled: true, priority: 90 },
  { title: "常驻甜宠【甜宠】", name: "常驻甜宠【甜宠】", key: [], trigger_keywords: [], rules: "LORE_SWEET",
    content: "LORE_SWEET", constant: true, enabled: false, priority: 91 },
  { title: "常驻现代【现代】", name: "常驻现代【现代】", key: [], trigger_keywords: [], rules: "LORE_MODERN",
    content: "LORE_MODERN", constant: true, enabled: true, priority: 92 }
];
run("localStorage.setItem('nd_rp_cfg_v1', JSON.stringify({stPreset:'t_sweet'}));"
  + " __DATA__.runs.r1 = {run_id:'r1', title:'无标签作品', name:''};");
const loreRes = run("RP_PROMPT.buildLore(" + JSON.stringify(LORE) + ", '测试', 5000, 1)");
const loreText = loreRes.text || "";
t("buildLore 按标签只注入命中条目", loreText.includes("LORE_BASE")
  && loreText.includes("LORE_SWEET") && !loreText.includes("LORE_MODERN"), loreText);
t("buildLore 注入的世界书标题使用 clean name（标签不拼进 prompt）",
  loreText.includes("《常驻甜宠》：") && !loreText.includes("【甜宠】") && !loreText.includes("【现代】"),
  loreText);

/* ---- 2.9 作品标题标签只参与匹配，不进入 prompt 内容 ---- */
const builtClean = run("RP_PROMPT.buildMessages(" + JSON.stringify({ name: "阿茶", fields: {} })
  + ", {novel:'甜宠世界【甜宠】', personaName:'阿哲', history:[], worldbook:[]}, {maxContext:32768, stPreset:"
  + JSON.stringify(P_SWEET) + "})");
const cleanSys = builtClean.messages.map(m => m.content).join("\n");
t("作品标题中的标签不拼进 prompt 内容", cleanSys.includes("《甜宠世界》")
  && !cleanSys.includes("甜宠世界【甜宠】"));

/* ---- 2.10 穿越场景按对应世界/run 标题解析 activeTags ---- */
run(`
  __DATA__.runs.r3 = {run_id:'r3', title:'穿越之书【甲】【乙】', name:''};
  RP_TRAVERSE = { get: function(id){
    if(id === 'trav_book') return {id:id, worldKind:'book', worldId:'r3', worldName:'穿越世界'};
    if(id === 'trav_card') return {id:id, worldKind:'card', worldId:'card_x', worldName:'卡面世界【甜宠】'};
    return null;
  } };
`);
run("localStorage.setItem('nd_rp_cfg_v1', JSON.stringify({stPreset:'t_plain'}));"
  + " CHAT.mode='traverse'; CHAT.travId='trav_book'; CHAT.runId='r1';");
const gTravBook = run("RP_PRESET.get('t_plain')");
t("穿越(书世界)取对应 run 标题标签",
  gTravBook.prompts[4].enabled === true && gTravBook.prompts[5].enabled === true
  && gTravBook.prompts[2].enabled === false && gTravBook.prompts[3].enabled === false);
run("CHAT.travId='trav_card';");
const gTravCard = run("RP_PRESET.get('t_plain')");
t("穿越(卡世界)取世界/卡名称标签",
  gTravCard.prompts[2].enabled === true && gTravCard.prompts[3].enabled === false
  && gTravCard.prompts[4].enabled === false);
run("CHAT.mode='single'; CHAT.travId=null; CHAT.runId='r1';");

/* ================= 3. 正则管理页 UI 约定 ================= */
(function(){
  const src = fs.readFileSync(WWW + "/js/app_lore.js", "utf8");
  t("正则管理页显示标签与自动状态",
    src.includes("自动启用") && src.includes("自动停用") && src.includes("用户覆盖")
    && src.includes("regexTagMeta") && src.includes("regexTagBadgesHTML")
    && src.includes("data-auto=") && src.includes("data-override="));
  t("正则管理页保留既有角色卡/筛选/恢复默认入口",
    src.includes("角色卡局部正则") && src.includes("cardRegexSectionHTML")
    && src.includes("来源：角色卡局部") && src.includes("window.cardRegexToggle")
    && src.includes("window.cardRegexReset") && src.includes("恢复角色卡默认开关")
    && src.includes("停用全部正则脚本") && src.includes("regexOffToggle"));
})();

console.log("tag_auto: " + pass + " pass, " + fail + " fail");
process.exit(fail ? 1 : 0);
