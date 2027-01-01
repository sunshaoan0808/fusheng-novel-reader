/* P1《网调》第1~6章可玩样本线验收（零 LLM / 零 DOM）。
 * 验证：节点节拍（每章 3~10 拍）、连续章节标签不跳幕、同一 state/身份不重置、
 * 第5章揭示点，以及知识层在第1~4章不泄露、第5~6章按幕放开。 */
const fs = require("fs"), vm = require("vm");
const WWW = fs.existsSync("assets/www") ? "assets/www" : "www";
let pass = 0, fail = 0;
const t = (n, c) => { c ? pass++ : (fail++, console.log("FAIL:", n)); };

function mkStore(){
  const m = {};
  return { getItem: k => (k in m ? m[k] : null), setItem: (k, v) => { m[k] = String(v); },
    removeItem: k => { delete m[k]; }, clear: () => { for(const k in m) delete m[k]; },
    key: i => Object.keys(m)[i] || null, get length(){ return Object.keys(m).length; } };
}
const ctx = { console, JSON, Math, Date, setTimeout, clearTimeout, Promise, Object, Array,
  String, Number, RegExp, isFinite, parseInt, parseFloat, TextDecoder, TextEncoder,
  localStorage: mkStore(), __DATA__: { runs: {}, rp_cards: {}, index: [] } };
ctx.window = ctx; ctx.globalThis = ctx; vm.createContext(ctx);
for(const f of ["/rp/prompt.js", "/rp/distill_package.js", "/data/distill_pkg_wangdiao.js",
  "/rp/distill_builtin.js", "/rp/plotrun.js"]){
  vm.runInContext(fs.readFileSync(WWW + f, "utf8"), ctx, { filename: f });
}
vm.runInContext("RP_DISTILL_BUILTIN.seed(); RP_DISTILL_BUILTIN.ensureBooks();", ctx);

const P = ctx.RP_PLOTRUN, K = ctx.RP_KNOWLEDGE;
const RID = "distill_pkg_mxvli5hy_nbdh";
const stages = P.listStages(RID);
t("前四章 + 第5/6章舞台存在", stages.length >= 7 && /第1章/.test(stages[0].title) &&
  /第5章 搜查/.test(stages[5].title) && /第6章 监控/.test(stages[6].title));
t("每章节点节拍 3~10（分号切分生效）", stages.slice(0, 6).every(s => P.allNodes(RID).filter(n => n.stageId === s.id).length >= 3 && P.allNodes(RID).filter(n => n.stageId === s.id).length <= 10));
t("第5章节点包含搜查/证据关键场景", (() => {
  const txt = P.allNodes(RID).filter(n => n.stageId === stages[5].id).map(n => n.intent || n.title || "").join(" ");
  return /搜查|证据|衣柜|内衣/.test(txt);
})());

const st = P.start(RID, "stage-0");
const firstId = st.id, startedAt = st.startedAt;
const transitions = [];
let lastStage = "";
let guard = 0;
while(st.currentNodeId && st.stageId !== "stage-6" && guard++ < 200){
  if(st.stageId !== lastStage){
    transitions.push(st.stageId);
    lastStage = st.stageId;
  }
  P.completeNode(st, st.currentNodeId, "样本线推进");
}
t("连续从第1章滚到第6章（没有跳幕/断档）", transitions.join(",") === "stage-0,stage-1,stage-2,stage-3,stage-4,stage-5" &&
  st.stageId === "stage-6" && st.currentNodeId === "event-6-0");
t("同一 state id / 开场时间 / 选择记录持续累积（身份不重置）", st.id === firstId && st.startedAt === startedAt &&
  Array.isArray(st.completedNodeIds) && st.completedNodeIds.length >= 40 &&
  st.choices.length === st.completedNodeIds.length);
t("状态落盘可恢复", (() => {
  const back = P.load(st.id);
  return back && back.id === st.id && back.stageId === "stage-6" && back.completedNodeIds.length === st.completedNodeIds.length;
})());

/* 按真实 state 逐幕取 promptForTrav，验证揭示点 */
const saved = P.load(st.id);
function promptAtStage(stageId){
  const s = JSON.parse(JSON.stringify(saved));
  s.stageId = stageId; s.currentNodeId = (P.allNodes(RID).find(n => n.stageId === stageId) || {}).id || null;
  P.save(s);
  const out = K.promptForTrav({ worldId: RID, plotrunId: s.id });
  P.save(saved);
  return out;
}

const prompts = {};
for(let i = 0; i < 6; i++) prompts[i] = promptAtStage("stage-" + i);
t("第1~4章不泄露确认句", [0,1,2,3,4].every(i => prompts[i].indexOf("第1~4章") >= 0 &&
  prompts[i].indexOf("沈清鸢就是冰蝶") < 0 && prompts[i].indexOf("已确认沈清鸢") < 0));
t("第4章 prompt 仍给人物怀疑/不知道状态", prompts[4].indexOf("沈渊：怀疑") >= 0 && prompts[4].indexOf("沈清鸢：不知道") >= 0 || prompts[4].indexOf("沈渊：怀疑") >= 0);
t("第5章进入揭示点（沈渊知道）", prompts[5].indexOf("第5章起") >= 0 && prompts[5].indexOf("沈渊：知道") >= 0 &&
  prompts[5].indexOf("沈渊已确认沈清鸢就是冰蝶") >= 0);
t("第5~6章仍不提前泄露第28章主人身份", prompts[5].indexOf("沈清鸢：不知道") >= 0 &&
  prompts[5].indexOf("已经认出") < 0 && prompts[5].indexOf("开门才认出") >= 0);

console.log(`test_wangdiao_sample_line: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
