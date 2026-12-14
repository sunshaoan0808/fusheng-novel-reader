/* 单聊 P2: ST marker/预算、选项提示、record 去重、指令文本行为回归。 */
const fs = require("fs"), vm = require("vm"), assert = require("assert");
const WWW = fs.existsSync("assets/www") ? "assets/www" : "www";

function mkCtx(){
  const store = {};
  const localStorage = {
    getItem: k => (k in store ? store[k] : null),
    setItem: (k, v) => { store[k] = String(v); },
    removeItem: k => { delete store[k]; },
  };
  const ctx = {console, JSON, Math, Date, Object, Array, String, Number, RegExp,
    parseInt, parseFloat, setTimeout, clearTimeout, localStorage};
  ctx.window = ctx; ctx.globalThis = ctx;
  vm.createContext(ctx);
  ["rp/lorebook.js", "rp/prompt.js", "rp/preset.js"].forEach(f =>
    vm.runInContext(fs.readFileSync(WWW + "/" + f, "utf8"), ctx, {filename: f}));
  vm.runInContext("globalThis.RP_PROMPT = RP_PROMPT;", ctx);
  return ctx;
}

function M(name, identifier){
  return {name, role: "system", content: "", marker: true, identifier,
    enabled: true, group: "定位标记", injection_position: "", injection_depth: null};
}
function E(name, content){
  return {name, role: "system", content, marker: false, identifier: "",
    enabled: true, group: "测试", injection_position: "", injection_depth: null};
}
const ST_PRESET = {name: "测试ST", prompts: [
  E("总则", "保持角色与时代。"),
  M("角色", "charDescription"),
  M("性格", "charPersonality"),
  M("场景", "scenario"),
  M("世界书前", "worldInfoBefore"),
  M("历史", "chatHistory"),
]};

const CARD = {name: "林远", fields: {
  core_identity: "旧梦村的年轻货郎", core_traits: "冷静寡言",
  speech_style: "说话简短", background: "自幼在旧梦村长大。",
}};
const WB = [{title: "旧铁戒指", trigger_keywords: ["戒指"], content: "林家有一枚传了三代的旧铁戒指。"}];
const CTX = {
  novel: "旧梦", personaName: "阿哲", memory: "玩家曾在祠堂里见过林远的父亲。",
  worldbook: WB, history: [{role: "user", content: "这枚戒指有什么来历？"}],
  relations: [{source_character: "林远", target_character: "林父", relationship_summary: "父子"}],
};

function build(ctx, ctxObj, budget){
  ctx.__card = CARD; ctx.__ctx = ctxObj; ctx.__budget = budget || {maxContext: 32768};
  return vm.runInContext("RP_PROMPT.buildMessages(__card, __ctx, __budget)", ctx);
}
const allText = b => b.messages.map(m => m.content || "").join("\n");


let count = 0;
function check(label, value){ assert(value, label); count++; }
const c = mkCtx();
const minimal = {name:"只有历史", prompts:[M("历史", "chatHistory")]};
let b = build(c, {...CTX, persona:"阿哲，游学书生"}, {maxContext:32768, stPreset:minimal});
check("P2-5 缺 marker 保留角色", allText(b).includes("你是林远"));
check("P2-5 缺 marker 保留玩家", allText(b).includes("游学书生"));
const longCard = {...CARD, fields:{...CARD.fields, background:"往事".repeat(6000)}};
c.__card = longCard; c.__ctx = {...CTX, persona:"游学书生", history:Array.from({length:20},()=>({role:"user",content:"你好吗？"}))};
c.__budget = {maxContext:4096,response:2000,stPreset:ST_PRESET};
b = vm.runInContext("RP_PROMPT.buildMessages(__card,__ctx,__budget)", c);
check("P2-6 系统段预算", b.stats.sysTokens <= b.stats.avail);
check("P2-6 保留历史", b.stats.histKept > 0);
check("P2-6 明确裁剪诊断", b.stats.stDropped.length > 0);
check("P2-6 实际总请求预算", b.messages.reduce((n,m)=>n+vm.runInContext("RP_PROMPT.estTokens",c)(m.content)+6,0) <= b.stats.avail);
b = build(c, CTX, {maxContext:8192,preset:"narr"});
check("P2-12 叙事者第8/9条真正换行", allText(b).includes("做了。\n9."));
check("P2-12 无字面反斜杠 n", !allText(b).includes("做了。\\n"));
check("P2-13 无回复简洁自然冲突", !allText(b).includes("回复简洁自然"));
vm.runInContext(fs.readFileSync(WWW+"/js/app_chat_hud.js","utf8"),c);
c.__opt = '<small>请选择\n1️⃣ 饮茶\n2️⃣ 开窗\n3️⃣ 告辞\n👌 tips: "雨小了"\n</small>';
const opt = vm.runInContext("parseOptCard(__opt)",c);
check("P2-8 最后一项干净", opt.options[2] === "告辞");
check("P2-8 保留提示", opt.tips === "雨小了");
vm.runInContext(fs.readFileSync(WWW+"/rp/memory.js","utf8"),c);
const mem = vm.runInContext("RP_MEM",c);
let st = {profile3:[],event3:[],record3:[],migrated3:true};
const raw = JSON.stringify({profile:[],event:[],record:["同一条记录","同一条记录"]});
st = mem.parseState3(raw,st,{from:"m1",to:"m2"});
st = mem.parseState3(raw,st,{from:"m3",to:"m4"});
check("P2-9 同周期和跨周期去重", st.record3.length === 1);
console.log(`singlechat_p2: ${count} pass`);
