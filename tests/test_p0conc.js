/* P0 第二波第 13 条：并发与丢消息回归
 * 覆盖：发送入口防重锁 / 读档回溯清空导入与在飞流互斥（旧轮不落盘）/
 *       心跳单飞锁 / 心跳不与在飞流并发写历史。 */
const fs = require("fs"), vm = require("vm"), assert = require("assert");
const WWW = fs.existsSync("assets/www") ? "assets/www" : "www";

const clone = v => v == null ? v : JSON.parse(JSON.stringify(v));

function mkStore(){
  const m = {};
  return {
    getItem: k => (k in m ? m[k] : null),
    setItem: (k, v) => { m[k] = String(v); },
    removeItem: k => { delete m[k]; },
    key: i => Object.keys(m)[i] || null,
    get length(){ return Object.keys(m).length; },
    _raw: m,
  };
}

function makeEnv(opts){
  opts = opts || {};
  const store = mkStore();
  const hist = {};
  const k = "nd_chat_r1_阿绫";
  const toasts = [];
  const st = {sendCalls:0, pending:[], renderCalls:0, confirmValue:true, importMode:"replace"};
  let confirmGate = null;
  const ctx = {
    console, JSON, Math, Date, Object, Array, String, Number, RegExp, Promise,
    parseInt, parseFloat, isNaN, isFinite, AbortController,
    setTimeout: (fn)=>0, clearTimeout(){}, setInterval(){}, clearInterval(){},
    requestAnimationFrame: ()=>0,
    localStorage: store,
    SCENARIOS: [],
    CHAT: {mode:"single", runId:"r1", name:"阿绫", members:[], travId:"", scenario:null, narrMode:false, asSpeaker:null},
    chatHistKey: ()=>k,
    chatKey: (r,n)=>`nd_chat_${r}_${n}`,
    getCfg: ()=>({key:"k", base:"http://x/v1", model:"m"}),
    getRpCfg: ()=>({respTokens:300, maxContext:2000, temperature:0.7, ttsAuto:false, optCards:false}),
    getChatOpt: ()=>({concise:false}),
    getChapterIdx: ()=>-1,
    getSections: ()=>[],
    getHist: kk => clone(hist[kk] || []),
    getHistSafe: kk => clone(hist[kk] || []),
    saveHist: (kk, hh) => { hist[kk] = clone(hh); return {ok:true, durableSaved:true, kept:hh.length, dropped:0}; },
    renderChat: ()=>{ st.renderCalls++; },
    rpToast: m => toasts.push(String(m)),
    rpToastOnce: m => toasts.push(String(m)),
    esc: x => String(x == null ? "" : x),
    jq: x => JSON.stringify(String(x)),
    icon: ()=>"",
    achvUnlock: ()=>{},
    hbAfterSend: ()=>{},
    getSceneText: ()=>"",
    resolveStPreset: ()=>null,
    setStChatMeta: ()=>{},
    setSceneText: ()=>{},
    getPlot: ()=>null,
    savePlot: ()=>{},
    captureStateSnapshot: ()=>false,
    restoreStateForRewind: ()=>({restored:false, reason:"no-snapshot"}),
    revertMessageFavor: ()=>{},
    uiConfirm: async ()=>{ if(confirmGate) await confirmGate; return st.confirmValue; },
    confirmCheck: async ()=>[true,false],
    uiPrompt: async ()=>"测试",
    uiMessage: (t,b)=>toasts.push(String(t)+" "+String(b||"")),
    showChat: ()=>{},
    renderSaves: ()=>{},
    titleEl: {}, subEl: {}, view: {},
    BRANCH_KEY: "nd_branchsrc",
    RP_MEM: {get:()=>null, save:()=>{}, clear:()=>{}},
    RP_WIRING: {favorOf:()=>0, setFavor:()=>{}},
    RP: {send: (runId, name, text, so)=>{
      st.sendCalls++;
      so.history.push({role:"user", content:text, ts:Date.now()});
      return new Promise(resolve=>{
        st.pending.push(()=>{
          so.history.push({role:"assistant", content:"回复:"+text, ts:Date.now()});
          resolve({history:so.history});
        });
      });
    }},
    RP_LIMITS: undefined,
    document: {
      body: {classList:{toggle(){}, add(){}, remove(){}}, appendChild(){}},
      hidden: false,
      getElementById: ()=>null,
      querySelector: (sel)=>{
        if(sel && sel.indexOf("stchat_mode") >= 0) return {value: st.importMode};
        return null;
      },
      createElement: ()=>({style:{}, classList:{add(){},remove(){},toggle(){}}}),
    },
    $: ()=>({remove(){}, innerHTML:"", value:"", disabled:false}),
    debounce: (fn)=>fn,
    showPenWait: ()=>{}, hidePenWait: ()=>{},
    streamFollowBegin: ()=>{}, streamFollowEnd: ()=>{}, streamFollowCanFollow: ()=>true,
    streamFollowMarkProgrammatic: ()=>{}, markProgScroll: ()=>{},
    streamRenderIncremental: (el, txt)=>{ el.textContent = txt; },
    chatNearBottom: ()=>true,
    RP_GROUP_HOST: undefined,
    RP_STORE: undefined,
  };
  ctx.window = ctx; ctx.globalThis = ctx;
  vm.createContext(ctx);
  for(const f of ["js/app_plotline.js", "js/app_chapter.js", "js/app_saves.js", "js/app_foreshadow.js"]){
    vm.runInContext(fs.readFileSync(WWW + "/" + f, "utf8"), ctx, {filename: f});
  }
  /* 覆盖文件里自带的 DOM 弹窗/渲染桩（无 DOM 测试环境） */
  ctx.uiConfirm = async ()=>{ if(confirmGate) await confirmGate; return st.confirmValue; };
  ctx.uiPrompt = async ()=>"测试";
  ctx.confirmCheck = async ()=>[true,false];
  ctx.uiMessage = (t,b)=>toasts.push(String(t)+" "+String(b||""));
  ctx.renderSaves = ()=>{};
  ctx.showChat = ()=>{};
  ctx.esc = x => String(x == null ? "" : x);
  ctx.jq = x => JSON.stringify(String(x));
  ctx.RP_LIMITS = undefined;
  ctx.E = code => vm.runInContext(code, ctx);
  ctx.hist = hist;
  ctx.store = store;
  ctx.k = k;
  ctx.st = st;
  ctx.toasts = toasts;
  ctx.setConfirmGate = p => { confirmGate = p; };
  return ctx;
}

let pass = 0, fail = 0;
const tests = [];
function test(name, fn){ tests.push([name, fn]); }

async function deferred(){
  let resolve, reject;
  const promise = new Promise((res, rej)=>{ resolve = res; reject = rej; });
  return {promise, resolve, reject};
}

test("发送入口防重锁：流式中第二次 sendChatText 直接拒绝且只调一次 LLM", async ()=>{
  const ctx = makeEnv();
  const now = Date.now();
  ctx.hist[ctx.k] = [
    {mid:"u1", role:"user", content:"旧", ts:now-2000},
    {mid:"a1", role:"assistant", content:"旧答", ts:now-1000},
  ];
  const p1 = ctx.sendChatText("第一句");
  const p2 = ctx.sendChatText("第二句");
  assert.strictEqual(ctx.st.sendCalls, 1, "并发第二次发送不应发起 LLM 调用");
  assert.strictEqual(ctx.E("STREAMING"), true, "流式锁已置位");
  while(ctx.st.pending.length) ctx.st.pending.shift()();
  const second = await p2;
  await p1;
  assert.strictEqual(second, false, "在飞流时第二次发送应被拒绝");
  assert.strictEqual(ctx.E("STREAMING"), false, "轮次结束后锁释放");
  const h = ctx.hist[ctx.k];
  assert.ok(h.some(m => m.content === "第一句") && h.some(m => m.content === "回复:第一句"));
  assert.ok(!h.some(m => m.content === "第二句"), "被拒绝的第二句不落盘");
});

test("读档与在飞流互斥：读档中止旧流，旧流迟到不覆盖存档", async ()=>{
  const ctx = makeEnv();
  const now = Date.now();
  ctx.hist[ctx.k] = [
    {mid:"u1", role:"user", content:"当前线", ts:now-1000},
    {mid:"a1", role:"assistant", content:"当前答", ts:now-500},
  ];
  ctx.store.setItem("nd_saves_" + ctx.k, JSON.stringify([
    {id:101, name:"目标档", ts:now, parentId:null, history:[{mid:"su", role:"user", content:"存档线", ts:now}]},
  ]));
  const p = ctx.sendChatText("流中消息");
  assert.strictEqual(ctx.st.sendCalls, 1);
  await ctx.loadSaveSlot(101);
  assert.strictEqual(ctx.E("STREAMING"), false, "读档后流式锁应释放");
  assert.strictEqual(ctx.hist[ctx.k].length, 1, "读档立即恢复存档历史");
  assert.strictEqual(ctx.hist[ctx.k][0].content, "存档线");
  ctx.st.pending.shift()();
  const ret = await p;
  assert.strictEqual(ret, false, "被读档作废的旧轮应返回 false");
  assert.strictEqual(ctx.hist[ctx.k].length, 1, "旧流迟到不得覆盖读档结果");
  assert.strictEqual(ctx.hist[ctx.k][0].content, "存档线");
});

test("回溯与在飞流互斥：回溯中止旧流且迟到不写回；确认期间新消息留在分支", async ()=>{
  const ctx = makeEnv();
  const now = Date.now();
  ctx.hist[ctx.k] = [
    {mid:"u0", role:"user", content:"u0", ts:now-4000},
    {mid:"a1", role:"assistant", content:"a1", ts:now-3000},
    {mid:"u2", role:"user", content:"u2", ts:now-2000},
    {mid:"a3", role:"assistant", content:"a3", ts:now-1000},
  ];
  const p = ctx.sendChatText("流中消息");
  await ctx.rewindMsg(2);
  assert.strictEqual(ctx.E("STREAMING"), false, "回溯后流式锁释放");
  assert.strictEqual(ctx.hist[ctx.k].length, 3, "回溯保留到 u2");
  ctx.st.pending.shift()();
  assert.strictEqual(await p, false, "被回溯作废的旧轮返回 false");
  assert.strictEqual(ctx.hist[ctx.k].length, 3, "旧流迟到不覆盖回溯结果");
  assert.ok(!ctx.hist[ctx.k].some(m => m.content === "流中消息"));

  /* 确认期间新到达的消息不能被旧快照截掉：应进入分支快照 */
  ctx.hist[ctx.k] = [
    {mid:"u0", role:"user", content:"u0", ts:now-4000},
    {mid:"a1", role:"assistant", content:"a1", ts:now-3000},
    {mid:"u2", role:"user", content:"u2", ts:now-2000},
    {mid:"a3", role:"assistant", content:"a3", ts:now-1000},
  ];
  const gate = await deferred();
  ctx.setConfirmGate(gate.promise);
  const rp = ctx.rewindMsg(2);
  ctx.hist[ctx.k].push({mid:"new", role:"assistant", content:"确认期间新消息", ts:now});
  gate.resolve();
  await rp;
  ctx.setConfirmGate(null);
  assert.strictEqual(ctx.hist[ctx.k].length, 3, "当前线回溯到 u2");
  const saves = JSON.parse(ctx.store.getItem("nd_saves_" + ctx.k) || "[]");
  const branch = saves.filter(x => x.name && x.name.indexOf("回溯分支") === 0).slice(-1)[0];
  assert.ok(branch && branch.history.some(m => m.content === "确认期间新消息"), "确认期间新消息应进入分支而非丢失");
});

test("清空与在飞流互斥：清空后旧流迟到不得残留停止占位", async ()=>{
  const ctx = makeEnv();
  const now = Date.now();
  ctx.hist[ctx.k] = [
    {mid:"u1", role:"user", content:"旧", ts:now-1000},
    {mid:"a1", role:"assistant", content:"旧答", ts:now-500},
  ];
  ctx.store.setItem(ctx.k, JSON.stringify(ctx.hist[ctx.k]));
  const p = ctx.sendChatText("流中消息");
  await ctx.clearChat();
  assert.strictEqual(ctx.store.getItem(ctx.k), null, "clearChat 删除存储键");
  /* clearChat 走 removeItem(idb)，测试 hist 镜像不会自动清，显式同步为空 */
  ctx.hist[ctx.k] = [];
  ctx.st.pending.shift()();
  await p;
  assert.strictEqual(ctx.hist[ctx.k] && ctx.hist[ctx.k].length, 0, "旧流迟到不得往已清空会话追加占位");
});

test("导入与在飞流互斥：覆盖导入中止旧流，迟到旧流不覆盖导入结果", async ()=>{
  const ctx = makeEnv();
  const now = Date.now();
  ctx.hist[ctx.k] = [
    {mid:"u1", role:"user", content:"旧", ts:now-1000},
    {mid:"a1", role:"assistant", content:"旧答", ts:now-500},
  ];
  ctx.E('STCHAT_PENDING = {parsed:{meta:{}}, entries:[{role:"user",content:"导入甲",ts:1},{role:"assistant",content:"导入乙",ts:2}], file:"f"}');
  const p = ctx.sendChatText("流中消息");
  await ctx.doStChatImport();
  assert.ok(ctx.hist[ctx.k].some(m => m.content === "导入甲"), "导入已落盘");
  ctx.st.pending.shift()();
  await p;
  const h = ctx.hist[ctx.k];
  assert.ok(h.some(m => m.content === "导入甲") && h.some(m => m.content === "导入乙"), "旧流迟到不覆盖导入历史");
  assert.ok(!h.some(m => m.content === "流中消息"), "旧流消息不落盘");
});

test("心跳单飞锁：并发 ambientOnOpen 只调用一次 runCheck、只投递一条", async ()=>{
  const ctx = makeEnv();
  const now = Date.now();
  ctx.hist[ctx.k] = [{mid:"u1", role:"user", content:"在吗", ts:now}];
  const gate = await deferred();
  let runCalls = 0, sent = 0, skipped = 0;
  ctx.RP_AMBIENT = {
    enabled: ()=>true, openAbsence: ()=>0, digestDue: ()=>false,
    eligibility: ()=>({ok:true}), markSkipped: ()=>{ skipped++; },
    markSent: ()=>{ sent++; }, markDigest: ()=>{},
  };
  ctx.RP_HB = { runCheck: ()=>{ runCalls++; return gate.promise; } };
  ctx.RP_NET = { complete: ()=>Promise.resolve("") };
  const a1 = ctx.ambientOnOpen();
  const a2 = ctx.ambientOnOpen();
  assert.strictEqual(runCalls, 1, "并发第二次调用应被单飞锁挡住");
  gate.resolve({ok:true, need:true, message:"主动消息", type:"greeting", die:5});
  await Promise.all([a1, a2]);
  assert.strictEqual(sent, 1, "只 markSent 一次");
  const hbMsgs = ctx.hist[ctx.k].filter(m => m && m.proactive);
  assert.strictEqual(hbMsgs.length, 1, "只落一条主动消息");
  assert.strictEqual(hbMsgs[0].content, "主动消息");
});

test("心跳与流式互斥：流式中不发起/不落盘，等待期间开流后也不写入", async ()=>{
  const ctx = makeEnv();
  const now = Date.now();
  ctx.hist[ctx.k] = [{mid:"u1", role:"user", content:"在吗", ts:now}];
  let runCalls = 0, sent = 0;
  ctx.RP_AMBIENT = {
    enabled: ()=>true, openAbsence: ()=>0, digestDue: ()=>false,
    eligibility: ()=>({ok:true}), markSkipped: ()=>{}, markSent: ()=>{ sent++; }, markDigest: ()=>{},
  };
  const gate1 = await deferred();
  ctx.RP_HB = { runCheck: ()=>{ runCalls++; return gate1.promise; } };
  ctx.RP_NET = { complete: ()=>Promise.resolve("") };

  ctx.E("STREAMING = true");
  const aStream = ctx.ambientOnOpen();
  assert.strictEqual(runCalls, 0, "流式中直接跳过，不调用 LLM");
  assert.strictEqual(ctx.hist[ctx.k].length, 1);
  gate1.resolve({ok:true, need:true, message:"不该发", type:"greeting", die:1});
  await aStream;

  ctx.E("STREAMING = false");
  runCalls = 0;
  const gate2 = await deferred();
  ctx.RP_HB = { runCheck: ()=>{ runCalls++; return gate2.promise; } };
  const a = ctx.ambientOnOpen();
  assert.strictEqual(runCalls, 1, "非流式时正常发起心跳");
  ctx.E("STREAMING = true");
  ctx.hist[ctx.k].push({role:"assistant", content:"流式回复中"});
  gate2.resolve({ok:true, need:true, message:"迟到主动消息", type:"greeting", die:7});
  await a;
  assert.strictEqual(sent, 0, "等待期间进入流式：不 markSent");
  assert.ok(!ctx.hist[ctx.k].some(m => m && m.proactive), "等待期间进入流式：不写入历史");
  assert.ok(ctx.hist[ctx.k].some(m => m.content === "流式回复中"), "流式消息不被覆盖");
});

test("心跳投递 hbDeliver 与流式互斥：当前会话流式中拒绝写入", async ()=>{
  const store = mkStore();
  const hist = { orig: [{role:"user", content:"我出门了", ts:1}] };
  let currentKey = "orig";
  let streaming = true;
  const ctx = {
    console, JSON, Math, Date, Promise, setTimeout: ()=>0, clearTimeout(){},
    localStorage: store, getHistSafe: k => clone(hist[k] || []),
    saveHist: (k, h) => { hist[k] = clone(h); },
    chatHistKey: () => currentKey,
    renderChat: ()=>{}, rpToast: ()=>{},
    document: { body:{classList:{remove(){}},appendChild(){}}, addEventListener(){},
      getElementById:()=>null, querySelector:()=>null, createElement:()=>({}) },
    navigator: { userAgent: "node" },
  };
  ctx.window = ctx; ctx.globalThis = ctx;
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(WWW + "/rp/escutil.js", "utf8"), ctx, {filename:"rp/escutil.js"});
  vm.runInContext(fs.readFileSync(WWW + "/js/app_chat_settings.js", "utf8"), ctx, {filename:"js/app_chat_settings.js"});
  vm.runInContext("STREAMING = true;", ctx);
  const ok = ctx.hbDeliver({key:"orig", name:"阿绫"}, {ok:true, need:true, message:"流式中心跳", type:"greeting", die:5});
  assert.strictEqual(ok, false, "流式中 hbDeliver 不投递");
  assert.strictEqual(hist.orig.length, 1, "历史不被写入");
  vm.runInContext("STREAMING = false;", ctx);
  const ok2 = ctx.hbDeliver({key:"orig", name:"阿绫"}, {ok:true, need:true, message:"流式结束后心跳", type:"greeting", die:5});
  assert.strictEqual(ok2, true, "流式结束后可正常投递");
  assert.strictEqual(hist.orig.length, 2);
});

(async ()=>{
  for(const [name, fn] of tests){
    try{ await fn(); pass++; console.log("ok -", name); }
    catch(e){ fail++; console.log("FAIL -", name, "::", e && e.message || e); }
  }
  console.log(`p0conc: ${pass} pass, ${fail} fail`);
  process.exit(fail ? 1 : 0);
})();
