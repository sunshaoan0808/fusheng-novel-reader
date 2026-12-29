/* 剧情蓝图前台节点回归：发送链由导演 LLM 判定并在失败时停留。
 * canAdvance 的旧纯规则 API 仍保留给诊断与兼容测试，生产链使用 judgeAdvance。 */
const fs = require("fs"), vm = require("vm"), assert = require("assert");
const WWW = fs.existsSync("assets/www") ? "assets/www" : "www";

function mkStore(){
  const m = {};
  return {
    getItem: k => (k in m ? m[k] : null),
    setItem: (k, v) => { m[k] = String(v); },
    removeItem: k => { delete m[k]; },
    clear: () => { for(const k in m) delete m[k]; },
    key: i => Object.keys(m)[i] || null,
    get length(){ return Object.keys(m).length; },
  };
}
const WC = {
  name: "测试小说（小说世界）",
  directorDefinitions: [{
    title: "测试因果蓝图",
    stages: [
      {id: "stage-00", title: "开端", description: "主角出场。", nodeIds: ["e0", "e1", "e2"]},
    ],
    nodes: [
      {id: "e0", stageId: "stage-00", title: "主角上山", intent: "主角被逼上山。",
        actorIds: [], execution: "background", conditions: [], dependsOn: [], constraints: [], sourceRefs: []},
      {id: "e1", stageId: "stage-00", title: "夜袭官军", intent: "官军夜袭山寨，主角迎战。",
        actorIds: [], execution: "foreground",
        conditions: [{id: "c1", description: "官军已兵临山下"}],
        dependsOn: ["e0"], constraints: [], sourceRefs: []},
      {id: "e2", stageId: "stage-00", title: "庆功", intent: "大胜之后摆宴庆功。",
        actorIds: [], execution: "background", conditions: [], dependsOn: ["e1"], constraints: [], sourceRefs: []},
    ],
    characters: [], coverage: {complete: false, gaps: []},
  }],
};
function mkCtx(fixture = false){
  const ctx = {console, JSON, Math, Date, localStorage: mkStore(),
    getWorldcard: id => (id === "wctest" ? WC : null)};
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(WWW + "/rp/plotrun.js", "utf8"), ctx, {filename: "plotrun.js"});
  return fixture ? ctx : vm.runInContext("RP_PLOTRUN", ctx);
}

let pass = 0, fail = 0;
const t = (n, c) => { c ? pass++ : (fail++, console.log("FAIL:", n)); };

(async function storageFaults(){
  const c = mkCtx(true), P = c.RP_PLOTRUN;
  const st = P.start('wctest','stage-00'), key = 'nd_plotrun_'+st.id;
  let events=0;
  c.RP_RELATION_WIRE={node:()=>events++};
  const store = c.localStorage, write=store.setItem, before=store.getItem(key);
  store.setItem=(k,v)=>{if(k===key) throw Error('quota');write(k,v);};
  const denied=P.completeNode(st,'e0','选择');
  assert.strictEqual(st.currentNodeId,'e0');
  assert.strictEqual(events,0);
  assert.strictEqual(denied.ok,false);
  assert.strictEqual(store.getItem(key),before);
  const adv=await P.judgeAdvance(st,'e0',[],{});
  assert.strictEqual(adv.ok,false);
  assert.strictEqual(st.nodeJudgments,undefined);
  store.setItem=write;
  assert.strictEqual((await P.judgeAdvance(st,'e0',[],{})).ok,true);
  assert.strictEqual(P.completeNode(st,'e0','选择').ok,true);
  assert.strictEqual(P.completeNode(st,'e0','选择').ok,false);
  assert.strictEqual(P.load(st.id).choices.length,1);
  assert.strictEqual(events,1);
  console.log('plotfix_plotadv: storage fault and retry pass');
})().catch(e=>{console.error(e);process.exitCode=1;});

/* ---------- 纯规则判定 ---------- */
(function(){
  const P = mkCtx();
  t("模块导出 canAdvance", typeof P.canAdvance === "function");
  const st = P.start("wctest", "stage-00");
  t("首节点为后台事件", st.currentNodeId === "e0");
  t("后台节点直接可推进", P.canAdvance(st, "e0", "随便说点什么", {}).ok === true);
  P.completeNode(st, "e0");
  t("推进到前台决策点", st.currentNodeId === "e1");

  const r1 = P.canAdvance(st, "e1", "今天天气不错，我们先聊聊别的", {});
  t("前台节点闲聊不推进", r1.ok === false && r1.reason === "waiting");
  t("未完成时当前节点不前进", st.currentNodeId === "e1");

  const r2 = P.canAdvance(st, "e1", "官军已经兵临山下，我拔剑迎战", {});
  t("命中节点条件关键词可推进", r2.ok === true && r2.reason === "match");

  const r3 = P.canAdvance(st, "e1", "（点了选项卡）", {fromOption: true});
  t("选项点击直接可推进", r3.ok === true && r3.reason === "option");
  t("玩家选项具备关系奖励资格", typeof P.hasPlayerChoice === "function" && P.hasPlayerChoice(r3));
  t("文本命中具备关系奖励资格", typeof P.hasPlayerChoice === "function" && P.hasPlayerChoice(r2));
  t("后台自动推进不具备关系奖励资格", typeof P.hasPlayerChoice === "function" && !P.hasPlayerChoice(P.canAdvance(st, "e0", "闲聊", {})));

  const r4 = P.canAdvance(st, "e1", "我拒绝，转身就走", {});
  t("玩家明确拒绝且无关键词时仍停留", r4.ok === false);
})();

/* ---------- 死锁保险：连续停留达上限强制推进 ---------- */
(function(){
  const P = mkCtx();
  const st = P.start("wctest", "stage-00");
  P.completeNode(st, "e0");
  let last = null;
  for(let i = 1; i <= 3; i++) last = P.canAdvance(st, "e1", "无关闲聊第" + i + "轮", {});
  t("连续停留 3 轮后强制放行（不死锁）", last && last.ok === true && last.reason === "forced");
  t("强制放行不具备玩家参与关系奖励资格", typeof P.hasPlayerChoice === "function" && !P.hasPlayerChoice(last));
  t("强制放行后停留计数清零", !st.waitRounds || !st.waitRounds.e1);
})();

/* ---------- 素材侧提示 ---------- */
(function(){
  const P = mkCtx();
  const st = P.start("wctest", "stage-00");
  P.completeNode(st, "e0");
  P.canAdvance(st, "e1", "闲聊", {});
  const blk = P.directorBlock(st);
  t("停留时导演素材提示仍在等待玩家决定", blk.indexOf("尚未") >= 0 || blk.indexOf("等待") >= 0);
})();

/* ---------- 接线：app_plotline 必须先判定再 completeNode ---------- */
(function(){
  const src = fs.readFileSync(WWW + "/js/app_plotline.js", "utf8");
  const i = src.indexOf("RP_PLOTRUN.judgeAdvance");
  const j = src.indexOf("RP_PLOTRUN.completeNode", i);
  t("app_plotline 调用 judgeAdvance", i >= 0);
  t("judgeAdvance 在 completeNode 之前", i >= 0 && j > i);
  t("判定接线传递本轮历史与配置", src.indexOf("(r && r.history) || h") >= 0 && src.indexOf("cfg:cfg") >= 0);
  t("关系奖励按玩家参与判定门控", src.indexOf("hasPlayerChoice(_adv)") >= 0);
})();

console.log(`plotfix_plotadv: ${pass} pass, ${fail} fail`);
process.exitCode = fail ? 1 : 0;
