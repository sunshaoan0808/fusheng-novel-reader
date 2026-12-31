const fs = require("fs"), vm = require("vm");
const WWW = fs.existsSync("assets/www") ? "assets/www" : "www";
const { APP_FILES: __APP_FILES, appSource: __appSource } = require("./lib_appsrc.js"); /* v41: app.js 拆分后按加载顺序取全部分段 */
let pass=0, fail=0; const t=(n,c)=>{c?pass++:(fail++,console.log("FAIL:",n));};

function takeDecl(src, name){
let i = src.indexOf("const "+name+" ");
if(i<0) i = src.indexOf("var "+name+" ");
let d=0, instr=null;
for(let k=i;k<src.length;k++){
const ch=src[k];
if(instr){ if(ch===instr && src[k-1]!=="\\") instr=null; continue;}
if(ch==="`"||ch==="\""||ch==="\x27"){ instr=ch; continue;}
if(ch==="{") d++; else if(ch==="}") d--;
else if(ch===";" && d===0) return src.slice(i,k+1);
}
throw new Error("unbalanced "+name);
}
function takeFn(src, name){
const re = new RegExp("function\\s+"+name+"\\s*\\(");
const m = src.match(re); if(!m) throw new Error("no fn "+name);
let d=0; const j=src.indexOf("{",m.index);
for(let k=j;k<src.length;k++){
if(src[k]==="{") d++; else if(src[k]==="}"){ d--; if(!d) return src.slice(m.index,k+1);}
}
throw new Error("unbalanced fn "+name);
}

// ---- data/char_plots.js: 原著剧情大纲数据 ----
const dsrc = fs.readFileSync(WWW+"/data/char_plots.js","utf8");
const dctx = {console, window:{}};
vm.createContext(dctx);
vm.runInContext(dsrc, dctx);
/* char_plots.js 按 runId 分层: CHAR_PLOTS[runId][人物名] */
const PLOTS = dctx.window.CHAR_PLOTS.honglou_full;
const CHARS = ["贾宝玉","林黛玉","薛宝钗","王熙凤","贾母","王夫人","袭人","晴雯","刘姥姥","秦钟"];
t("10 个人物全有", CHARS.every(n=>typeof PLOTS[n]==="string" && PLOTS[n].length>50));
t("每份含人物名", CHARS.every(n=>PLOTS[n].includes(n)));
t("每份长度受控(<=1600字)", CHARS.every(n=>PLOTS[n].length<=1600));
t("含原著剧情脉络标识", PLOTS["林黛玉"].includes("原著剧情脉络"));
t("黛玉有焚稿/南归级关键事件", /焚稿|南归|葬花/.test(PLOTS["林黛玉"]));

// ---- chat.js: plotRef 参考式注入(非指令) ----
const csrc = fs.readFileSync(WWW+"/rp/chat.js","utf8");
const cctx = {console}; vm.createContext(cctx);
vm.runInContext(takeFn(csrc,"plotRef"), cctx);
const ref = vm.runInContext('plotRef("测试大纲")', cctx);
t("plotRef 含大纲", ref.includes("测试大纲"));
t("plotRef 有参考标识", ref.includes("角色原著剧情"));
t("plotRef 无指令文案",!/目标|推进|达成/.test(ref));
t("plotInstr 已删除",!csrc.includes("plotInstr"));
t("单聊+群聊+重生都注入 plotRef", (csrc.match(/plotRef\(opts\.plotOutline\)/g)||[]).length===3);
t("无 plotGoal 残留",!csrc.includes("plotGoal"));

// ---- app.js: 剧情线存取 v27 ----
const asrc = __appSource(WWW);
const store = {};
const actx = {console, CHAT:{mode:"single",runId:"r1",name:"林黛玉",members:[]},
window:{CHAR_PLOTS:{"r1":PLOTS}},
localStorage:{getItem:k=>store[k]??null, setItem:(k,v)=>{store[k]=String(v);}}};
vm.createContext(actx);
for(const f of ["bundledPlotFor","plotKey","getPlot","savePlot","bundledPlot","activePlotOutline"]) vm.runInContext(takeDecl(asrc,f), actx);
const E=c=>vm.runInContext(c,actx);
t("单聊 key 不变", E("plotKey()")==="nd_plot_r1_林黛玉");
t("未保存时用捆绑大纲", E("activePlotOutline()")===PLOTS["林黛玉"]);
E('savePlot({outline:"读者自编大纲",updatedAt:123})');
t("用户版优先于捆绑", E("activePlotOutline()")==="读者自编大纲");
E('savePlot({outline:"",updatedAt:124})');
t("清空后返回空(不回退捆绑)", E("activePlotOutline()")==="");
E('CHAT={mode:"group",runId:"r1",name:null,members:["林黛玉","贾宝玉"]}');
t("群聊 key 按成员排序", E("plotKey()")==="nd_plot_r1_g_"+["林黛玉","贾宝玉"].sort().join("_"));
const g = E("activePlotOutline()");
t("群聊拼接成员大纲", g.includes("林黛玉") && g.includes("贾宝玉"));
E('CHAT={mode:"single",runId:"r1",name:"原创角色",members:[]}');
t("无数据角色返回空", E("activePlotOutline()")==="");
t("activePlotGoal 已删除",!asrc.includes("activePlotGoal("));
t("达成结算弹窗已删除", !asrc.includes("目标达成") && !asrc.includes("要结算"));
t("plotEditor 存在", asrc.includes("window.plotEditor"));
t("编辑器是大纲语义", asrc.includes("原著剧情大纲") && asrc.includes("恢复原著大纲"));
t("编辑器无目标语义",!asrc.includes("保存目标") &&!asrc.includes("达成结算"));
t("发送透传 plotOutline", (asrc.match(/plotOutline: activePlotOutline\(\)/g)||[]).length===2);
t("正文区无 plotbar 入口", !asrc.includes('id="plotbar"') && !asrc.includes("原著剧情大纲 · 点击编辑"));
t("抽屉入口改名", asrc.includes('icon("book-open")') && asrc.includes("剧情线") &&!asrc.includes("🎯 剧情线"));
/* PF-1 (2026-12-13): char_plots.js 不再写死在 index.html（首屏 85KB 白背），
 * 改为 RP_LAZY.ensureData 按需拉；编辑器打开前 await，数据仍能拿到。 */
t("index.html 不再静态引入数据", !fs.readFileSync(WWW+"/index.html","utf8").includes('src="data/char_plots.js"'));
t("编辑器按需加载数据", asrc.includes('ensureData("char_plots")') && fs.readFileSync(WWW+"/rp/lazy.js","utf8").includes("char_plots"));

// ---- app_plotline.js 打磨(2026-12-16): 渲染卡容错/群聊 swipe 键/摘要落盘/aborter 泄漏 ----
function takeWin(src, name){ /* window.xxx = ()=>{...}; 抽取(结尾锚 \n};) */
const re = new RegExp("window\\."+name+"\\s*=");
const m = src.match(re); if(!m) throw new Error("no win "+name);
const end = src.indexOf("\n};", m.index);
if(end<0) throw new Error("unterminated "+name);
return src.slice(m.index, end+3);
}
const pctx = {console, window:{}, AbortController,
  CHAT:{mode:"group", runId:"r1", name:null, members:["林黛玉","贾宝玉"]},
  esc:s=>String(s??"").replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;").replace(/"/g,"&quot;").replace(/'/g,"&#39;"),
  jq:x=>JSON.stringify(x), icon:()=>"i"};
vm.createContext(pctx);
const E2=c=>vm.runInContext(c,pctx);
const noThrow=c=>{try{vm.runInContext(c,pctx);return true}catch(e){return false}};

// F2: 结局/幕末/摘要卡对非数组字段不能炸屏(渲染链 app_prefs.js:1019 无 try/catch, 单条坏数据=整屏崩)
for(const f of ["endingHTML","stageEndHTML","fateHTML","digestHTML"]) vm.runInContext(takeFn(asrc,f), pctx);
t("endingHTML 坏 choices 不炸屏", noThrow('endingHTML({runId:"r1",totalStages:3,doneNodes:1,totalNodes:3,choices:"坏数据"})'));
t("endingHTML 正常 choices 仍渲染", E2('endingHTML({runId:"r1",totalStages:1,doneNodes:1,totalNodes:1,choices:[{stage:"s",choice:"mychoice"}]})').includes("mychoice"));
t("stageEndHTML 坏 keyEvents 不炸屏", noThrow('stageEndHTML({stageTitle:"a",stageNo:1,totalStages:2,done:1,total:2,runId:"r1",next:{no:2,title:"b",id:"s2"},keyEvents:"坏数据"})'));
t("stageEndHTML 坏 choices 不炸屏", noThrow('stageEndHTML({stageTitle:"a",stageNo:1,totalStages:2,done:1,total:2,runId:"r1",next:{no:2,title:"b",id:"s2"},keyEvents:["e"],choices:7})'));
t("stageEndHTML 正常仍渲染", E2('stageEndHTML({stageTitle:"a",stageNo:1,totalStages:2,done:1,total:2,runId:"r1",next:{no:2,title:"b",id:"s2"},keyEvents:["事件甲"]})').includes("事件甲"));
t("digestHTML 坏 lines 不炸屏", noThrow('digestHTML({lines:"坏数据"})'));
t("digestHTML lines 缺失不炸屏", noThrow('digestHTML({absenceH:13})'));
t("digestHTML 正常 lines 仍渲染", E2('digestHTML({lines:["甲","乙"]})').includes("甲") && E2('digestHTML({lines:["甲","乙"]})').includes("乙"));

// F1: swipeMsg/delCandidateMsg 必须用 chatHistKey()（群聊=群 key）。旧代码 chatKey(runId,null)
// 拼出 nd_chat_r1_null, 读到空历史, h[idx] undefined → RP.swipe(undefined) TypeError（chat.js:2193 无守卫）
const sctx = {console, window:{}, AbortController,
  CHAT:{mode:"group", runId:"r1", name:null, members:["林黛玉","贾宝玉"]},
  chatHistKey:()=>"nd_group_r1_贾宝玉_林黛玉",
  chatKey:(r,n)=>`nd_chat_${r}_${n}`,
  rpToast:()=>{}, renderChat:()=>{}, achvUnlock:()=>{}, esc:s=>String(s??"")};
vm.createContext(sctx);
const ES=c=>vm.runInContext(c,sctx);
const hist1=[{role:"assistant", content:"新版", candidates:["旧版","新版"], ci:1},{role:"user",content:"好"}];
let readKey=null, savedKey=null, savedHist1=null, swiped=null, delTarget=null;
sctx.getHist=(k)=>{readKey=k; return k==="nd_group_r1_贾宝玉_林黛玉" ? hist1 : [];};
sctx.saveHist=(k,h)=>{savedKey=k; savedHist1=h; return {ok:true};};
sctx.RP={swipe:(m,d)=>{if(!m||!m.candidates) throw new TypeError("swipe(undefined)"); swiped=[m,d]; m.ci=(m.ci+1)%m.candidates.length; return true;}, /* 轮换同 chat.js:2196 */
  delCandidate:(m)=>{if(!m||!m.candidates) return false; delTarget=m; return true;}};
vm.runInContext(takeWin(asrc,"swipeMsg"), sctx);
vm.runInContext(takeWin(asrc,"delCandidateMsg"), sctx);
const ESsafe=c=>{try{ES(c);return true}catch(e){return false}}; /* 旧代码点击即 TypeError, 不能让它炸测试进程 */
/* 注: vm 里 window.x=fn 只挂 window 属性(浏览器里 window===global 才等价), 调用走 window.x(...) */
let swipeCrashed = !ESsafe("window.swipeMsg(0,1)");
t("群聊 swipe 读对 key(群 key)", readKey==="nd_group_r1_贾宝玉_林黛玉");
t("群聊 swipe 不再 TypeError 且生效", !swipeCrashed && !!swiped && swiped[1]===1);
t("群聊 swipe 后存回群 key", savedKey==="nd_group_r1_贾宝玉_林黛玉" && savedHist1[0].ci===0);
ESsafe("window.delCandidateMsg(0)");
t("群聊 delCandidate 生效(旧代码静默无效)", !!delTarget);
swiped=null; readKey=null; savedKey=null;
ESsafe("window.swipeMsg(99,1)");
t("陈旧 idx 越界不炸不误存", swiped===null && savedKey===null);
ESsafe("window.swipeMsg(1,1)");
t("非 assistant 消息不进 swipe", swiped===null);

// 读操作共享原引用，只有成功写入才替换历史，防止原地修改掩盖写失败。
function historyFixture(history, ok){
  const events=[], notices=[];
  return vm.createContext({console, window:{}, events, notices,
    chatHistKey:()=>"session", getHist:()=>history, getHistSafe:()=>history,
    saveHist:(k,next)=>{events.push("save"); if(ok) history=next; return {ok};},
    rpToast:text=>notices.push(text), renderChat:()=>events.push("render")});
}
for(const ok of [false,true]){
  const original=[{role:"assistant",content:"新版",candidates:["旧版","新版"],ci:1}];
  const ctx=historyFixture(original,ok);
  ctx.RP={delCandidate:vm.runInContext(`(${takeFn(csrc,"delCandidate")})`,ctx)};
  vm.runInContext(takeWin(asrc,"delCandidateMsg"),ctx);
  ctx.window.delCandidateMsg(0);
  const msg=ctx.getHist()[0];
  if(!ok){
    t("删除写失败保留原候选及当前版本",msg.candidates.join() === "旧版,新版" && msg.ci===1 && msg.content==="新版");
    t("删除写失败不刷新不报成功",ctx.events.join()==="save" && !ctx.notices.some(s=>s.includes("已删除")));
  }else{
    t("删除成功重读仅剩旧版",msg.candidates.join()==="旧版" && msg.ci===0 && msg.content==="旧版");
    t("删除保存后刷新并提示",ctx.events.join()==="save,render" && ctx.notices.includes("已删除这个版本"));
  }
}

// F3: 离线摘要写盘失败(durableSaved===false)时不能 markDigest, 否则下次不再生成 → 摘要永久丢
// (同文件主动消息路径已有 P0-10 范式, 摘要路径漏了)
const actx3 = {console, window:{}, AbortController,
  CHAT:{mode:"single", runId:"r1", name:"林黛玉"},
  chatHistKey:()=>"nd_chat_r1_林黛玉",
  getHist:()=>[{role:"user",content:"在吗"}],
  renderChat:()=>{}, RP:{findCard:()=>null}};
vm.createContext(actx3);
const EA=c=>vm.runInContext(c,actx3);
let markDigestCalls=0, failSave=false, savedHist2=null;
actx3.RP_AMBIENT={enabled:()=>true, openAbsence:()=>13*3600000, digestDue:()=>true,
  markDigest:()=>{markDigestCalls++;}, eligibility:()=>({ok:false})};
actx3.RP_LIFESIM={daypartOfWorld:()=>"午", whereIs:()=>({place:"亭子里",act:"喝茶"})};
actx3.saveHist=(k,h)=>{savedHist2=h; return failSave?{durableSaved:false}:{durableSaved:true};};
vm.runInContext(takeWin(asrc,"ambientOnOpen"), actx3);

(async()=>{
for(const ok of [false,true]){
  const card={role:"assistant",content:"过桥还是绕行？"};
  const original=[card,{role:"user",content:"过桥"},{role:"assistant",mid:'reply',content:"你走上桥。"}];
  const before=JSON.stringify(original);
  const ctx=historyFixture(original,ok);
  Object.assign(ctx,{CHAT:{travId:"t"},uiConfirm:async()=>true,
    parseAnyOptCard:text=>text===card.content ? {options:["过桥","绕行"]} : null,
    RP_TRAVERSE:{get:()=>({plotrunId:"p"})},
    RP_PLOTRUN:{load:()=>({choices:[{mid:'reply'}]}),revertLast:()=>ctx.events.push("revert"),saveCurrent:()=>ctx.events.push('restore')}});
  vm.runInContext(takeFn(asrc,"repickInfo"),ctx);
  vm.runInContext(takeWin(asrc,"repickOption"),ctx);
  await ctx.window.repickOption();
  if(!ok){
    t("重选写失败原历史不变",JSON.stringify(original)===before);
    t("重选写失败补偿进度不刷新",ctx.events.join()==="revert,save,restore");
    t("重选写失败不报成功",!ctx.notices.some(s=>s.includes("已回到决策点")));
  }else{
    t("重选成功仅留下决策卡",JSON.stringify(ctx.getHist())===JSON.stringify([card]));
    t("重选先撤销一次再保存并刷新提示",ctx.events.join()==="revert,save,render" && ctx.notices.some(s=>s.includes("已回到决策点")));
  }
}
await EA("window.ambientOnOpen()");
t("摘要落盘成功时 markDigest", markDigestCalls===1);
t("落盘的摘要卡带 digest 字段", !!savedHist2 && savedHist2.some(m=>m.digest));
failSave=true; markDigestCalls=0; savedHist2=null;
await EA("window.ambientOnOpen()");
t("摘要落盘失败不 markDigest(下次可重试, 不永久丢)", markDigestCalls===0);

// F4: streamSignal 每轮新建 AbortController 存入 __genAborters, 只有停止按钮才删;
// 正常完成的轮次永远留在 map → 会话级累积泄漏。新轮开始应清掉旧轮残留。
vm.runInContext(asrc.slice(asrc.indexOf("let __genSeq"), asrc.indexOf(";", asrc.indexOf("let __genSeq"))+1), pctx); /* let __genSeq=0, __curGen=0; */
vm.runInContext(takeDecl(asrc,"__genAborters"), pctx);
vm.runInContext(takeFn(asrc,"streamSignal"), pctx);
vm.runInContext(takeFn(asrc,"__abortGen"), pctx);
E2("window.__s1 = streamSignal();");
E2("window.__s2 = streamSignal();");
t("开新轮清掉旧轮 aborter(无泄漏)", E2("Object.keys(__genAborters).length")===1);
t("新 signal 携最新代数", E2("__curGen")===2 && E2("window.__s2.__gen")===2);
E2("__abortGen(__curGen)");
t("停止后 aborter 表清空", E2("Object.keys(__genAborters).length")===0);

// F5: setStreaming 里 tw-active 的 toggle 在 if(!bar) return 之后 —— 聊天页已切走
// (.chatbar 不在 DOM)时流式结束, 冻结呼吸的类永远不摘, 泄漏到 App 全局。
vm.runInContext(takeFn(asrc,"setStreaming"), pctx);
const toggles=[];
pctx.document={querySelector:()=>null, getElementById:()=>null, hidden:false,
  body:{classList:{toggle:(k,v)=>toggles.push([k,v])}}};
pctx.__captureBarDraft=()=>{}; /* 桩: 与本测无关 */
E2("setStreaming(true)");
E2("setStreaming(false)");
t("无 .chatbar 时 setStreaming 仍同步 tw-active(true/false)",
  toggles.some(x=>x[0]==="tw-active"&&x[1]===true) && toggles.some(x=>x[0]==="tw-active"&&x[1]===false));

// F6: toggleNarr 退旁白时 placeholder 直插 CHAT.name, 含引号的自定义角色名会注入
// 原始双引号(同模块 chatbarInner 都 esc 了, 这里漏了)。
vm.runInContext(takeWin(asrc,"toggleNarr"), pctx);
const inp6={value:"",disabled:false,placeholder:""};
pctx.document.getElementById=(id)=>id==="chat_in"?inp6:null;
pctx.CHAT={mode:"single", runId:"r1", name:'他说"你好"', narrMode:true};
ES2safe(()=>E2("window.toggleNarr()"));
function ES2safe(fn){try{fn();return true}catch(e){return false}}
t("toggleNarr placeholder 对角色名 esc(无原始引号注入)",
  inp6.placeholder.includes("&quot;") && !inp6.placeholder.includes('"你好"'));
})().catch(e=>{fail++; console.log("FAIL: ambientOnOpen 测试异常:", e&&e.message);})
.then(()=>{ console.log(`plotline: ${pass} pass, ${fail} fail`); process.exit(fail?1:0); });
