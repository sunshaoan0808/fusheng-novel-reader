const fs = require("fs"), vm = require("vm"), assert = require("assert");
const WWW = fs.existsSync("assets/www") ? "assets/www" : "www";
// 分幕开场回归 (2026-12-02): 预生成开场优先 / stageBrief / 离线模板填幕字段。
function mkStore(){
  const m = {};
  return { getItem: k => (k in m ? m[k] : null), setItem: (k, v) => { m[k] = String(v); },
    removeItem: k => { delete m[k]; }, clear: () => { for(const k in m) delete m[k]; },
    key: i => Object.keys(m)[i] || null, get length(){ return Object.keys(m).length; } };
}
const WC = {
  name: "测试小说（小说世界）",
  directorDefinitions: [{
    title: "测试因果蓝图",
    stages: [
      {id:"stage-00", title:"开端", description:"主角出场上山。", nodeIds:["event-e0"], completion:false,
       opening:{text:"预生成开场：你站在山脚下。", date:"清晨", loc:"山下", progress:"主角抵达山脚"}},
      {id:"stage-01", title:"高潮", description:"决战在即，风雨欲来。", nodeIds:["event-e3"], completion:false},
    ],
    nodes: [
      {id:"event-e0", stageId:"stage-00", title:"主角上山", intent:"主角A被逼上山。",
       actorIds:["actor-主角A"], execution:"background", conditions:[], dependsOn:[], constraints:[], sourceRefs:["ch001"]},
      {id:"event-e3", stageId:"stage-01", title:"决战", intent:"最终决战。",
       actorIds:["actor-主角A"], execution:"foreground", conditions:[], dependsOn:[], constraints:[], sourceRefs:["ch004"]},
    ],
    characters: [{id:"actor-主角A", name:"主角A", aliases:[]}],
    coverage: {complete:false, gaps:[]},
  }],
};
const ls = mkStore();
const ctx = { console, JSON, Math, Date, localStorage: ls, setTimeout, Promise };
ctx.window = ctx;
ctx.__WORLDCARD_wctest = WC;
ctx.__DATA__ = { runs: {}, index: [] };
ctx.getWorldcard = (id) => (id === "wctest" ? WC : null);
vm.createContext(ctx);
vm.runInContext(fs.readFileSync(WWW + "/rp/plotrun.js", "utf8"), ctx);
vm.runInContext(fs.readFileSync(WWW + "/rp/traverse.js", "utf8"), ctx);
const P = ctx.RP_PLOTRUN, T = vm.runInContext("RP_TRAVERSE", ctx);
let n = 0;
const t = async (name, fn)=>{ await fn(); n++; console.log("ok -", name); };

(async ()=>{
await t("stageOpening: 有预生成则返回, 无则 null", ()=>{
  const st0 = P.start("wctest", "stage-00");
  const op = P.stageOpening(st0);
  assert(op && op.text.includes("预生成开场"), "stage-00 opening");
  const st1 = P.start("wctest", "stage-01");
  assert.strictEqual(P.stageOpening(st1), null);
});
await t("stageBrief: 幕标题/描述/首节点/在场人物", ()=>{
  const st1 = P.start("wctest", "stage-01");
  const b = P.stageBrief(st1);
  assert.strictEqual(b.title, "高潮");
  assert.strictEqual(b.firstTitle, "决战");
  assert(b.actors.join("").includes("主角A"));
});
await t("genOpening: 预生成开场优先, 不调 LLM, 带 ws 块", async ()=>{
  const st0 = P.start("wctest", "stage-00");
  const trav = { mode:"plotline", plotrunId: st0.id, worldKind:"book", worldId:"wctest", anchorTitle:"开端" };
  let called = false;
  const out = await T.genOpening(trav, {}, async ()=>{ called = true; return "不应被调用"; });
  assert(!called, "callChat 不应被调用");
  assert(out.includes("预生成开场"), "正文是预生成开场");
  const parsed = T.parseWsBlock(out);
  assert(parsed.patch && parsed.patch.loc === "山下", "ws loc 落位: " + JSON.stringify(parsed.patch));
});
await t("offlineOpening: 无预生成时用幕字段填模板, 不再是通用套话", ()=>{
  const st1 = P.start("wctest", "stage-01");
  const trav = { mode:"plotline", plotrunId: st1.id, worldKind:"book", worldId:"wctest", anchorTitle:"高潮" };
  const out = T.offlineOpening(trav);
  assert(out.includes("高潮") && out.includes("决战在即"), "含幕标题与描述");
  assert(out.includes("第一件事正在发生：决战"), "含首节点");
  assert(!out.includes("睁开眼，周围的一切既陌生又真实"), "不再是旧套话");
});
await t("静态守卫: plotlineStart 锚点取幕标题; traverse 接了 stageOpening", ()=>{
  const app = fs.readFileSync(WWW + "/app.js", "utf8");
  assert(!app.includes('anchorTitle:"走原著线", plotrunId:st.id'), "写死锚点已除");
  const tr = fs.readFileSync(WWW + "/rp/traverse.js", "utf8");
  assert(tr.includes("RP_PLOTRUN.stageOpening") || tr.includes("stageOpening(st)"), "genOpening 接预生成");
});
console.log("test_plotline_opening: " + n + " pass");
})().catch(e=>{ console.error("FAIL", e); process.exit(1); });
