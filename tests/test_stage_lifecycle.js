const fs = require("fs"), vm = require("vm"), assert = require("assert");
const WWW = fs.existsSync("assets/www") ? "assets/www" : "www";
// 幕生命周期套件回归 (2026-12-02): settlementFor / transitionFor 纯函数 + 接线静态守卫。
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
      {id:"stage-00", title:"开端", description:"主角出场上山，遇师父问话。", nodeIds:["event-e0","event-e1"], completion:false},
      {id:"stage-01", title:"高潮", description:"决战在即，风雨欲来。", nodeIds:["event-e3"], completion:false},
    ],
    nodes: [
      {id:"event-e0", stageId:"stage-00", title:"主角上山", intent:"主角A被逼上山。",
       actorIds:["actor-主角A"], execution:"background", conditions:[], dependsOn:[], constraints:[], sourceRefs:["ch001"]},
      {id:"event-e1", stageId:"stage-00", title:"师父问话", intent:"师父问主角A为何而来。",
       actorIds:["actor-主角A"], execution:"foreground", conditions:[], dependsOn:[], constraints:[], sourceRefs:["ch002"]},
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
const P = ctx.RP_PLOTRUN;
let n = 0;
const t = (name, fn)=>{ fn(); n++; console.log("ok -", name); };

t("settlementFor: 未走完返回 null", ()=>{
  const st = P.start("wctest", "stage-00");
  assert.strictEqual(P.settlementFor(st), null);
  P.completeNode(st, "event-e0");
  assert.strictEqual(P.settlementFor(st), null);
});

t("幕间不再结算：第一幕走完自动续到第二幕下一个节点", ()=>{
  const st = P.start("wctest", "stage-00");
  P.completeNode(st, "event-e0");
  P.completeNode(st, "event-e1", "如实相告");
  assert.strictEqual(P.isFinished(st), false);
  assert.strictEqual(st.stageId, "stage-01");
  assert.strictEqual(st.currentNodeId, "event-e3");
  assert.strictEqual(P.settlementFor(st), null);
});

t("settlementFor: 终幕走完才有结局结算", ()=>{
  const st = P.start("wctest", "stage-01");
  P.completeNode(st, "event-e3", "迎战");
  const s = P.settlementFor(st);
  assert(s);
  assert.strictEqual(s.next, null);
  assert.strictEqual(s.stageNo, 2);
});

t("transitionFor: 第一幕 null, 第二幕带前情提要", ()=>{
  assert.strictEqual(P.transitionFor("wctest", "stage-00"), null);
  const tr = P.transitionFor("wctest", "stage-01");
  assert.strictEqual(tr.stageNo, 2);
  assert.strictEqual(tr.stageTitle, "高潮");
  assert.strictEqual(tr.prevTitle, "开端");
  assert(tr.prevRecap.includes("主角出场上山"));
});

t("静态守卫: 渲染/接线都在", ()=>{
  const prefs = fs.readFileSync(WWW + "/js/app_prefs.js", "utf8");
  assert(prefs.includes("m.stageEnd") && prefs.includes("stageEndHTML(m.stageEnd)"), "renderChat 结算卡分支");
  assert(prefs.includes("m.stageDiv"), "renderChat 转场卡分支");
  const pl = fs.readFileSync(WWW + "/js/app_plotline.js", "utf8");
  assert(pl.includes("function stageEndHTML("), "stageEndHTML 定义");
  assert(pl.includes("RP_PLOTRUN.settlementFor(_st2)"), "走完一幕时生成结算");
  assert(pl.includes("function plotlineDivMsg("), "plotlineDivMsg 定义");
  const app = fs.readFileSync(WWW + "/app.js", "utf8");
  assert(app.includes("function plotlineNextStage("), "plotlineNextStage 定义");
  assert(app.includes("plotlineDivMsg(trav)"), "开场前垫转场卡");
  const css = fs.readFileSync(WWW + "/style.css", "utf8");
  assert(css.includes(".stageend") && css.includes(".stagediv"), "卡片样式");
});

console.log("PASS:", n, "项");
