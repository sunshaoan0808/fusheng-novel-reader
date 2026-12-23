const fs = require("fs"), vm = require("vm"), assert = require("assert");
const WWW = fs.existsSync("assets/www") ? "assets/www" : "www";
// 结局与 NG+ 回归 (2026-12-02 #15): 全书结局汇总 + 前世记忆记录/注入块。
function mkStore(){
  const m = {};
  return { getItem: k => (k in m ? m[k] : null), setItem: (k, v) => { m[k] = String(v); },
    removeItem: k => { delete m[k]; }, clear: () => { for(const k in m) delete m[k]; },
    key: i => Object.keys(m)[i] || null, get length(){ return Object.keys(m).length; } };
}
const WC = { directorDefinitions: [{ coreConflict: "测试冲突", anchors: [], stages: [
  { id: "stage-00", title: "第一幕", description: "起", nodeIds: ["n1", "n2"], completion: "" },
  { id: "stage-01", title: "第二幕", description: "终", nodeIds: ["n3"], completion: "" }],
  nodes: [
  { id: "n1", stageId: "stage-00", title: "起事", execution: "foreground", dependsOn: [], conditions: [] },
  { id: "n2", stageId: "stage-00", title: "转折", execution: "foreground", dependsOn: ["n1"], conditions: [] },
  { id: "n3", stageId: "stage-01", title: "落幕", execution: "foreground", dependsOn: [], conditions: [] }] }] };
const ctx = { console, JSON, Math, Date, localStorage: mkStore(), setTimeout, Promise };
ctx.window = ctx;
ctx.getWorldcard = () => WC;
vm.createContext(ctx);
vm.runInContext(fs.readFileSync(WWW + "/rp/plotrun.js", "utf8"), ctx);
const PR = vm.runInContext("RP_PLOTRUN", ctx);
let n = 0; const t = (name, fn)=>{ fn(); n++; console.log("ok -", name); };

function finishStage(stageId){
  const st = PR.start("testbook", stageId);
  let guard = 0;
  while(!PR.isFinished(st) && guard++ < 10){
    PR.completeNode(st, st.currentNodeId, "我选择迎难而上");
  }
  return st;
}

t("没走完时 bookEnding 为 null", ()=>{
  const st = PR.start("testbook", "stage-00");
  PR.completeNode(st, st.currentNodeId, "我选择迎难而上");
  PR.completeNode(st, st.currentNodeId, "我选择迎难而上");
  assert.strictEqual(st.stageId, "stage-01");
  assert.strictEqual(PR.bookEnding("testbook"), null);
});

t("全书走完: 结局汇总含幕数/节点/关键选择", ()=>{
  const st = PR.start("testbook", "stage-00");
  /* 连续章节：自动从 stage-00 续到 stage-01，把整本走完 */
  const p = PR.load(st.id);
  let guard = 0;
  while(!PR.isFinished(p) && guard++ < 20) PR.completeNode(p, p.currentNodeId, "我选择迎难而上");
  const e = PR.bookEnding("testbook");
  assert(e, "ending 非空");
  assert.strictEqual(e.totalStages, 2);
  assert.strictEqual(e.doneNodes, 3);
  assert(e.choices.length >= 1 && e.choices[0].choice.includes("迎难而上"), JSON.stringify(e.choices));
});

t("NG+: 记录周目递增, 前世记忆块含选择与轮回说明", ()=>{
  const e = PR.bookEnding("testbook");
  const r1 = PR.recordNgPlus("testbook", e, "测试之书");
  assert.strictEqual(r1.cycle, 1);
  const block = PR.ngPlusBlock("testbook");
  assert(block.includes("第 2 周目") && block.includes("迎难而上") && block.includes("新的轮回"), block);
  const r2 = PR.recordNgPlus("testbook", e, "测试之书");
  assert.strictEqual(r2.cycle, 2);
  assert(PR.ngPlusBlock("testbook").includes("第 3 周目"));
});

t("静态守卫: 结局卡渲染/重开/注入三处接线", ()=>{
  const pl = fs.readFileSync(WWW + "/js/app_plotline.js", "utf8");
  assert(pl.includes("endingHTML") && pl.includes("ngPlusRestart") && pl.includes("__ngBlock"), "app_plotline");
  const pf = fs.readFileSync(WWW + "/js/app_prefs.js", "utf8");
  assert(pf.includes("m.ending"), "renderChat 结局分支");
  const ac = fs.readFileSync(WWW + "/rp/achieve.js", "utf8");
  assert(ac.includes("ngplus_1"), "轮回者成就");
});

console.log("PASS:", n, "项");
