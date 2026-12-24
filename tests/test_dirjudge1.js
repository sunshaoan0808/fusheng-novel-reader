/* 导演判幕1：当前节点由导演 LLM 判定，证据必须来自本轮文本，结果落入剧情状态。 */
const fs = require("fs"), vm = require("vm"), assert = require("assert");
const WWW = fs.existsSync("assets/www") ? "assets/www" : "www";

function store(){
  const m = {};
  return { getItem:k => k in m ? m[k] : null, setItem:(k,v)=>{m[k]=String(v);},
    removeItem:k=>{delete m[k];}, key:i=>Object.keys(m)[i] || null,
    get length(){ return Object.keys(m).length; } };
}
const WC = { directorDefinitions: [{ stages:[{id:"s0",title:"第一幕"}], nodes:[
  {id:"e0",stageId:"s0",title:"开门",intent:"城门开启",execution:"background",conditions:[],dependsOn:[]},
  {id:"e1",stageId:"s0",title:"守住城门",intent:"守军阻止敌军入城",execution:"foreground",
    conditions:[{description:"敌军攻城"}],dependsOn:["e0"]}
], characters:[] }] };

function ctx(){
  const c = {console, JSON, Math, Date, localStorage:store(),
    getWorldcard:id=>id === "w" ? WC : null,
    getRpCfg:()=>({director:true,directorTier:"full",directorModel:"judge-model"}),
    RP_NET:{complete:async()=>"{}"}};
  vm.createContext(c);
  vm.runInContext(fs.readFileSync(WWW + "/rp/director.js","utf8"), c);
  vm.runInContext(fs.readFileSync(WWW + "/rp/plotrun.js","utf8"), c);
  return c;
}
const t = async (name, fn) => { await fn(); console.log("ok -", name); };

(async()=>{
  const c = ctx(), D = c.RP_DIRECTOR, P = c.RP_PLOTRUN;
  let calls = 0, reply = "{}";
  D._complete = async()=>{ calls++; return reply; };
  const st = P.start("w", "s0");
  P.completeNode(st, "e0");

  await t("每轮调用导演并阻断无关文本", async()=>{
    reply = JSON.stringify({achieved:false,evidence:"",reason:"本轮没有完成守城"});
    const r = await P.judgeAdvance(st, "e1", [{role:"user",content:"我想喝茶"},{role:"assistant",content:"城外仍然喧闹。"}], {cfg:{base:"x",key:"k"}});
    assert.strictEqual(calls, 2, "two-stage adjudication runs extraction and independent verification");
    assert.strictEqual(r.ok, false);
    assert.strictEqual(r.reason, "director");
    assert.strictEqual(st.currentNodeId, "e1");
  });

  await t("语义完成不依赖节点关键词且保存引文", async()=>{
    reply = JSON.stringify({achieved:true,evidence:"城门已经落锁，敌军无法进城。",reason:"守军完成防守"});
    const r = await P.judgeAdvance(st, "e1", [
      {role:"user",content:"我带人加固了城墙"},
      {role:"assistant",content:"城门已经落锁，敌军无法进城。"}
    ], {cfg:{base:"x",key:"k"}});
    assert.strictEqual(r.ok, true);
    assert.strictEqual(r.reason, "director");
    assert.strictEqual(r.evidence.quote, "城门已经落锁，敌军无法进城。");
    assert.strictEqual(st.nodeJudgments.length, 2);
    assert.strictEqual(st.nodeJudgments[1].evidence, "城门已经落锁，敌军无法进城。");
    assert.strictEqual(P.load(st.id).nodeJudgments[1].evidence, "城门已经落锁，敌军无法进城。");
  });

  await t("选项也经过导演判定", async()=>{
    const c4 = ctx(), D4 = c4.RP_DIRECTOR, P4 = c4.RP_PLOTRUN;
    let optionCalls = 0;
    D4._complete = async()=>{
      optionCalls++;
      return JSON.stringify({achieved:true,evidence:"我选择守住城门",reason:"玩家明确选择防守"});
    };
    const s4 = P4.start("w","s0"); P4.completeNode(s4,"e0");
    const r = await P4.judgeAdvance(s4,"e1",[
      {role:"user",content:"我选择守住城门"},
      {role:"assistant",content:"守军开始加固城门。"}
    ],{fromOption:true,cfg:{base:"x",key:"k"}});
    assert.strictEqual(optionCalls, 2, "option judgment also uses two stages");
    assert.strictEqual(r.ok, true);
    assert.strictEqual(r.evidence.source, "player");
  });

  await t("换行引文按原文校验", async()=>{
    const c5 = ctx(), D5 = c5.RP_DIRECTOR, P5 = c5.RP_PLOTRUN;
    D5._complete = async()=>JSON.stringify({achieved:true,evidence:"城门已经\n落锁",reason:"完成"});
    const s5 = P5.start("w","s0"); P5.completeNode(s5,"e0");
    const r = await P5.judgeAdvance(s5,"e1",[
      {role:"user",content:"我带人加固了城墙"},
      {role:"assistant",content:"城门已经\n落锁，敌军无法进城。"}
    ],{cfg:{base:"x",key:"k"}});
    assert.strictEqual(r.ok, true);
    assert.strictEqual(r.evidence.quote, "城门已经\n落锁");
  });

  await t("伪造引文被代码守卫拦截", async()=>{
    const c2 = ctx(), D2 = c2.RP_DIRECTOR, P2 = c2.RP_PLOTRUN;
    D2._complete = async()=>JSON.stringify({achieved:true,evidence:"不存在的城门证据",reason:"模型声称完成"});
    const s2 = P2.start("w","s0"); P2.completeNode(s2,"e0");
    const r = await P2.judgeAdvance(s2,"e1",[{role:"user",content:"闲聊"},{role:"assistant",content:"城外仍然喧闹。"}],{cfg:{base:"x",key:"k"}});
    assert.strictEqual(r.ok, false);
    assert.strictEqual(r.reason, "evidence_guard");
    assert.strictEqual(s2.currentNodeId, "e1");
    assert.strictEqual(s2.nodeJudgments[0].status, "blocked");
  });

  await t("模型异常按失败关闭并落判定", async()=>{
    const c3 = ctx(), D3 = c3.RP_DIRECTOR, P3 = c3.RP_PLOTRUN;
    D3._complete = async()=>{ throw new Error("offline"); };
    const s3 = P3.start("w","s0"); P3.completeNode(s3,"e0");
    const r = await P3.judgeAdvance(s3,"e1",[{role:"user",content:"继续"}],{cfg:{base:"x",key:"k"}});
    assert.strictEqual(r.ok, false);
    assert.strictEqual(r.reason, "director_error");
    assert.strictEqual(s3.nodeJudgments[0].error, true);
  });

  await t("发送链使用导演判定后才 completeNode", async()=>{
    const src = fs.readFileSync(WWW + "/js/app_plotline.js", "utf8");
    const i = src.indexOf("RP_PLOTRUN.judgeAdvance");
    const j = src.indexOf("RP_PLOTRUN.completeNode", i);
    assert.ok(i >= 0 && j > i);
    assert.ok(src.indexOf("const _adv = await RP_PLOTRUN.judgeAdvance") >= 0);
  });
  console.log("dirjudge1: pass");
})().catch(e=>{ console.error("FAIL:", e); process.exit(1); });
