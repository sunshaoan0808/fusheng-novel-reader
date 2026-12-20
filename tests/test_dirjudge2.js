/* 导演判幕2：停滞事件、幕目标转场提示、剧情判定理由装配透视。 */
const fs = require("fs"), vm = require("vm"), assert = require("assert");
const WWW = fs.existsSync("assets/www") ? "assets/www" : "www";
const phase = process.argv[2] || "all";

function runDirectorTest(){
  const store = {};
  const ls = {getItem:k => k in store ? store[k] : null,
    setItem:(k,v) => { store[k] = String(v); }, removeItem:k => { delete store[k]; }};
  const calls = [];
  const ctx = {localStorage:ls, console, Math, Date, JSON,
    getRpCfg:() => ctx.__cfg || {},
    RP_NET:{complete:async (cfg, msgs) => { calls.push(msgs); return ctx.__reply || "{}"; }},
    RP_WORLDSIM:{get:()=>null, ensure:()=>({wx:0,places:[{name:"现场"}]}),
      fmtTime:()=>"现在", weatherName:()=>"晴", curPlace:()=>({name:"现场"})},
    icon:()=>""};
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(WWW + "/rp/director.js", "utf8"), ctx);
  ctx.__cfg = {directorEvery:100, directorStale:3};
  ctx.__reply = '{"pacing":"escalate","beat":"远处忽然传来急报"}';
  const o = {cfg:{base:"https://example.test",key:"k",model:"m"},history:[],cardBrief:"角色"};
  const D = ctx.RP_DIRECTOR;
  return (async () => {
    await D.onUserMessage("c1", o);
    await D.onUserMessage("c1", o);
    await D.onUserMessage("c1", o);
    const out = await D.onUserMessage("c1", o);
    assert(out.includes("【导演·事件】"), "停滞强制调用应发事件块推动剧情");
    assert(out.includes("远处忽然传来急报"), "事件块应带导演事件内容");
    assert(calls[0][0].content.includes("停滞警告"), "事件调用应带停滞警告");
  })();
}

function runPlotrunTest(){
  const m = {};
  const ls = {getItem:k => k in m ? m[k] : null, setItem:(k,v)=>{m[k]=String(v);},
    removeItem:k=>{delete m[k];}, key:i=>Object.keys(m)[i] || null,
    get length(){return Object.keys(m).length;}};
  const wc = {directorDefinitions:[{stages:[
    {id:"s0",title:"开端",description:"开端概要",goal:"拿到钥匙",nodeIds:["n0"]},
    {id:"s1",title:"转折",description:"转折概要",nodeIds:["n1"]}],
    nodes:[{id:"n0",stageId:"s0",title:"拿钥匙",execution:"foreground",conditions:[],dependsOn:[]},
      {id:"n1",stageId:"s1",title:"入门",execution:"foreground",conditions:[],dependsOn:[]}]}]};
  const ctx = {console, JSON, Math, Date, localStorage:ls, getWorldcard:()=>wc};
  ctx.window = ctx; vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(WWW + "/rp/plotrun.js", "utf8"), ctx);
  const P = ctx.RP_PLOTRUN, st = P.start("r1", "s0");
  P.completeNode(st, "n0", "拿到钥匙");
  const s = P.settlementFor(st);
  assert.strictEqual(s.goal, "拿到钥匙", "结算应保留已达成的幕目标");
  assert(s.next && s.next.id === "s1", "目标达成后应给出下一幕转场提示数据");
  const plot = fs.readFileSync(WWW + "/js/app_plotline.js", "utf8");
  assert(plot.includes("s.goal") && plot.includes("确认进入下一幕"), "结算卡应展示目标并保留用户确认按钮");
}

function runAssemblyTest(){
  const ctx = {console, JSON, Math, Date, localStorage:{getItem:()=>null,setItem(){},removeItem(){}}};
  ctx.window = ctx; vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(WWW + "/rp/prompt.js", "utf8"), ctx);
  const P = ctx.RP_PROMPT;
  P.setPlotDecision({ok:false, reason:"waiting", missing:["玩家行动与节点标题匹配"], evidence:{nodeId:"n0"}});
  const b = P.buildMessages({name:"甲", fields:{core_traits:"冷静"}},
    {history:[], worldbook:[], relations:[]}, {maxContext:2048});
  assert(b.lastAssembly.plotDecision, "装配快照应保留剧情判定");
  assert.strictEqual(b.lastAssembly.plotDecision.reason, "waiting");
  const settings = fs.readFileSync(WWW + "/js/app_chat_settings.js", "utf8");
  assert(settings.includes("plotDecision"), "装配透视应读取剧情判定");
  assert(settings.includes("剧情判定"), "装配透视应展示剧情判定标题");
}

(async()=>{
  if(phase === "director" || phase === "all") await runDirectorTest();
  if(phase === "plotrun" || phase === "all") runPlotrunTest();
  if(phase === "assembly" || phase === "all") runAssemblyTest();
  console.log("dirjudge2: " + (phase === "all" ? "3" : "1") + " pass, 0 fail");
})().catch(e=>{ console.error("FAIL:", e); process.exit(1); });
