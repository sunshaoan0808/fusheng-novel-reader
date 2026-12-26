/* 用户自由行动跑过节点时，节点指针同步到匹配的后序节点，避免场景卡/在场人物停在旧节点。 */
const fs = require("fs"), vm = require("vm"), assert = require("assert");
const WWW = fs.existsSync("assets/www") ? "assets/www" : "www";
function mkStore(){ const m={}; return {getItem:k=>k in m?m[k]:null,setItem:(k,v)=>{m[k]=String(v);},removeItem:k=>{delete m[k];}}; }
const WC = {
  name: "测试小说",
  directorDefinitions: [{
    title: "测试蓝图",
    stages: [{ id: "stage-00", title: "第一幕", nodeIds: ["e0", "e1", "e2"] }],
    nodes: [
      { id:"e0", stageId:"stage-00", title:"两人在沙发上抢一只橘子", intent:"抢橘子，手指碰到一起", actorIds:["actor-江柏","actor-石望舒"], execution:"foreground", conditions:[], dependsOn:[] },
      { id:"e1", stageId:"stage-00", title:"江柏夜里跟踪石望舒到酒吧", intent:"跟踪到酒吧", actorIds:["actor-江柏","actor-石望舒"], execution:"foreground", conditions:[], dependsOn:["e0"] },
      { id:"e2", stageId:"stage-00", title:"江柏被绑架，绑匪逼他拨通石望舒的电话", intent:"放学后在路口被绑架，废弃楼灌药", actorIds:["actor-江柏","actor-石望舒"], execution:"foreground", conditions:[], dependsOn:["e1"] }
    ],
    characters: [{ id:"actor-江柏", name:"江柏" }, { id:"actor-石望舒", name:"石望舒" }]
  }]
};
const ctx = { console, JSON, Math, Date, localStorage: mkStore(), getWorldcard: id => id === "wctest" ? WC : null };
vm.createContext(ctx);
vm.runInContext(fs.readFileSync(WWW + "/rp/plotrun.js", "utf8"), ctx);
const P = ctx.RP_PLOTRUN;
const st = P.start("wctest", "stage-00");
const r = P.syncNodeToText(st, "放学后我被两个人架上面包车，带到废弃楼，他们逼我给石望舒打电话");
assert.ok(r && r.to === "e2", "应跳到绑架节点");
assert.strictEqual(st.currentNodeId, "e2");
assert.ok((st.completedNodeIds || []).includes("e0") && (st.completedNodeIds || []).includes("e1"));
assert.strictEqual(P.currentNode(st).id, "e2");
const st2 = P.start("wctest", "stage-00");
assert.strictEqual(P.syncNodeToText(st2, "童叶换鞋崴了脚"), null);
assert.strictEqual(st2.currentNodeId, "e0");
console.log("test_plotrun_node_sync: 5 passed, 0 failed");
