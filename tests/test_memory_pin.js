const fs = require("fs"), vm = require("vm");
const WWW = fs.existsSync("assets/www") ? "assets/www" : "www";
// memory.js 的 pin / 删除 / parseState 保留 pin / renderPrompt 置顶区
const memSrc = fs.readFileSync(WWW+"/rp/memory.js", "utf8");
function extract(src, name){
const re = new RegExp("(?:function\\s+" + name + "|(?:let|const|var)\\s+" + name + "\\s*=\\s*function)\\s*\\(");
const m = src.match(re);
if(!m) throw new Error("not found: " + name);
let j = src.indexOf("{", m.index), depth = 0;
for(let k = j; k < src.length; k++){
if(src[k] === "{") depth++;
else if(src[k] === "}"){ depth--; if(!depth) return src.slice(m.index, k+1);}
}
throw new Error("unbalanced: " + name);
}
const store = {};
const localStorage = {
getItem: (k)=> (k in store? store[k]: null),
setItem: (k, v)=>{ store[k] = String(v);},
removeItem: (k)=>{ delete store[k];},
};
const ctx = {console, localStorage};
vm.createContext(ctx);
vm.runInContext(memSrc, ctx);
vm.runInContext("var SHORT_MAX = 30;", ctx);
vm.runInContext(extract(memSrc, "parseState"), ctx);
const RP_MEM = vm.runInContext("RP_MEM", ctx);
const E = (code)=>vm.runInContext(code, ctx);

let pass = 0, fail = 0;
const t = (n, c)=>{ c? pass++: (fail++, console.log("FAIL:", n));};

const seed = {mood: {state:"甜蜜", filter:""}, short: [
{id:1, time:"昨天", fact:"一起逛街", view:""},
{id:2, time:"今早", fact:"吵了一架", view:"其实是害羞"},
{id:3, time:"刚才", fact:"和好了", view:""},
], long:""};
RP_MEM.save("r1", "阿绫", seed);

t("togglePin on", RP_MEM.togglePin("r1", "阿绫", 2) === true);
let st = RP_MEM.get("r1", "阿绫");
t("pin persisted", st.short.find(m=>m.id===2).pin === true);

const prompt = RP_MEM.renderPrompt(st);
const pinIdx = prompt.indexOf("\u3010\u7f6e\u9876\u8bb0\u5fc6\u3011");
const recIdx = prompt.indexOf("\u3010\u8fd1\u671f\u8bb0\u5fc6\u3011");
t("pinned section first", pinIdx >= 0 && recIdx >= 0 && pinIdx < recIdx);
t("pinned fact in pin section",
prompt.slice(pinIdx, recIdx).indexOf("吵了一架") >= 0);
t("unpinned not in pin section",
prompt.slice(pinIdx, recIdx).indexOf("一起逛街") < 0);

t("togglePin off", RP_MEM.togglePin("r1", "阿绫", 2) === false);
t("unpin persisted", RP_MEM.get("r1", "阿绫").short.find(m=>m.id===2).pin!== true);

t("delItem ok", RP_MEM.delItem("r1", "阿绫", 1) === true);
t("delItem removed", RP_MEM.get("r1", "阿绫").short.length === 2);
t("delItem missing", RP_MEM.delItem("r1", "阿绫", 999) === false);

// parseState: 上一轮 pin 按 id 回填 (LLM 输出不带 pin 字段)
RP_MEM.save("r2", "小红", {mood:null, short:[{id:1, fact:"a", pin:true},{id:2, fact:"b"}], long:""});
const prev = RP_MEM.get("r2", "小红");
const raw = JSON.stringify({mood:{state:"平静", filter:""},
short:[{id:1, time:"t1", fact:"a2", view:""},{id:2, time:"t2", fact:"b2", view:""}],
long:""});
const next = E(`parseState(${JSON.stringify(raw)}, ${JSON.stringify(prev)})`);
t("parseState keeps pin by id",
next && next.short.find(m=>m.id===1).pin === true &&!next.short.find(m=>m.id===2).pin);
t("parseState updates facts", next.short.find(m=>m.id===1).fact === "a2");

/* =====================================================================
 * polish/memory-qwen (2026-12-16): app_memory.js 页面层竞态/串写/劫持回归
 * 夹具口径同 test_album_scroll（整仓 VM 载入），补载 rp/novel.js、rp/aifill.js。
 * 每个断言对应模块里一个真实缺陷：长 await 后用「活变量」(ALBUM/NOV/重取键)
 * 收尾导致 ①fail 状态记到别人头上 ②A 书的规划/正文写到 B 书键下、A 书丢数据
 * ③完成时无条件重渲把用户劫持回事件簿/工坊、冲掉正在编辑的表单。
 * ===================================================================== */
const main = async ()=>{
function mkEl(){
return {innerHTML: "", textContent: "", value: "", checked: false, tagName: "", scrollTop: 0,
 get innerText(){ /* P7 夹具: 真 DOM 里 innerText 反映 innerHTML 渲染文本(去标签); novelPolish 用它取素材、用占位写回它, 没有这个 getter 双跑污染链在夹具里无法成立 */
  return String(this.innerHTML).replace(/<[^>]*>/g, "")
   .replace(/&quot;/g, '"').replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&"); },
classList: {add(){}, remove(){}, toggle(){}, contains(){ return false; }},
style: {}, dataset: {},
querySelector(){ return null; }, querySelectorAll(){ return []; },
addEventListener(){}, removeEventListener(){}, appendChild(){}, remove(){},
setAttribute(){}, getAttribute(){ return null; }, removeAttribute(){},
closest(){ return null; }, scrollTo(){}, focus(){}, click(){},
getBoundingClientRect(){ return {left:0, top:0, right:0, bottom:0, width:0, height:0}; }};
}
const { APP_FILES } = require("./lib_appsrc.js");
const els2 = {};
const store2 = {};
const localStorage2 = {
getItem: k => (k in store2 ? store2[k] : null),
setItem: (k, v)=>{ store2[k] = String(v);},
removeItem: k =>{ delete store2[k];},
key: i => Object.keys(store2)[i] || null,
get length(){ return Object.keys(store2).length; },
};
const document2 = {
body: mkEl(),
getElementById: id => els2[id] || (els2[id] = mkEl()),
querySelector: sel => {
const mm = String(sel).match(/^[#.]([\w-]+)$/);
if(!mm) return null;
return els2[mm[1]] || (els2[mm[1]] = mkEl());
},
querySelectorAll: () => [],
createElement: () => mkEl(),
addEventListener(){},
};
const ctx2 = {localStorage: localStorage2, document: document2, console,
alert(){}, confirm(){ return true; }, prompt(){ return null; },
setTimeout: () => 0, clearTimeout(){}, setInterval: () => 1, clearInterval(){},
fetch: () => Promise.reject(new Error("no net")),
scrollTo(){}, scrollY: 0, devicePixelRatio: 2, innerHeight: 800, location: {reload(){}}};
ctx2.window = ctx2; ctx2.globalThis = ctx2;
vm.createContext(ctx2);
for(const f of ["data.js", "icons.js", "rp/prompt.js", "rp/persona.js",
"rp/memory.js", "rp/tasks.js", "rp/cardwriter.js", "rp/ooc.js", "rp/chat.js",
"rp/group.js", "rp/traverse.js", "rp/escutil.js", "rp/novel.js", "rp/aifill.js",
"rp/appearance.js",
...APP_FILES(WWW)]){
vm.runInContext(fs.readFileSync(WWW + "/" + f, "utf8"), ctx2, {filename: f});
}
const E2 = code => vm.runInContext(code, ctx2);
const tick = ()=> new Promise(r=> setTimeout(r, 0));
const TITLE = ()=> String(els2.title ? els2.title.innerHTML : "");
const VIEW = ()=> String(els2.view ? els2.view.innerHTML : "");
const openAlbum1 = `openAlbum("r1","林黛玉", function(){ view.innerHTML="<div>CHATPAGE</div>"; titleEl.innerHTML="聊天"; })`;

/* ---- A(P1): retryMemAnalyze 失败状态必须记在发起时的角色 ---- */
E2(`RP_MEM.save("r1","林黛玉",{mood:null,short:[{id:1,time:"t",fact:"f",view:""}],long:""})`);
E2(`RP_MEM.save("r2","贾宝玉",{mood:null,short:[],long:""})`);
E2(`saveHist("nd_chat_r1_林黛玉",[{role:"user",content:"嗨"}])`);
E2(`window.__D={}; RP_MEM.maybeAnalyze=function(){ return new Promise(function(res,rej){ __D.res=res; __D.rej=rej; }); }`);
E2(openAlbum1);
E2(`retryMemAnalyze()`);
t("A0 前置: 重试 Promise 确实挂起(未同步失败)", E2(`typeof __D.rej`) === "function");
E2(`openAlbum("r2","贾宝玉", function(){ view.innerHTML="<div>CHATPAGE</div>"; titleEl.innerHTML="聊天"; })`); /* 重试期间用户换开另一角色 */
E2(`__D.rej(new Error("boom"))`);
await tick();
t("A1 fail 状态记在发起时的角色(林黛玉)", E2(`RP_MEM.getMemStatus("r1","林黛玉").state`) === "fail");
t("A2 fail 状态不殃及当时打开的角色(贾宝玉)", E2(`RP_MEM.getMemStatus("r2","贾宝玉").state`) !== "fail");

/* ---- B(P2): 重试完成后不得劫持页面 ---- */
/* B1: 用户已返回聊天页 */
E2(`window.__D={}`);
E2(openAlbum1);
E2(`retryMemAnalyze()`);
E2(`albumBack()`);
E2(`__D.res({analyzed:true})`);
await tick();
t("B1 离开事件簿后完成不劫持回事件簿(标题仍为聊天)", TITLE().indexOf("记忆事件簿") < 0);
/* B2: 用户正在编辑表单，重渲会把表单冲掉（输入丢失） */
E2(`window.__D={}`);
E2(openAlbum1);
E2(`retryMemAnalyze()`);
E2(`memEditForm(1)`);
t("B2前置: 编辑表单已渲染", VIEW().indexOf("me_fact") >= 0);
E2(`__D.res({analyzed:true})`);
await tick();
t("B2 重试完成不冲掉编辑表单", VIEW().indexOf("me_fact") >= 0);

/* ---- C(P3/P4): novelPlan 长 await 后用活键存书 → 串书覆盖 + 劫持 ---- */
E2(`CHAT.runId="zzz"; CHAT.name="zzz"; CHAT.mode="single";`); /* 强制 novelChatId 走 NOV 兜底键 */
E2(`localStorage.setItem("nd_api_cfg_v1", JSON.stringify({base:"b",key:"k",model:"m"}))`);
E2(`RP_MEM.save("r3","史湘云",{mood:null,short:[{id:1,time:"t",fact:"f",view:""}],long:""})`);
E2(`saveHist("nd_chat_r3_史湘云",[{role:"user",content:"聊"}])`);
E2(`RP_NOVEL.saveNovel("nd_chat_r4_薛宝钗",{title:"旧作",charName:"薛宝钗",chapters:[{title:"守",overview:"o",content:"KEEPME",status:RP_NOVEL.ST_DONE}]})`);
E2(`window.__D2={}; RP_NOVEL.planChapters=function(){ return new Promise(function(res,rej){ __D2.res=res; __D2.rej=rej; }); }`);
E2(openAlbum1); /* ALBUM 挂上 r1, 下面手工改 ALBUM 到 r3 */
E2(`openAlbum("r3","史湘云", function(){ view.innerHTML="<div>CHATPAGE</div>"; titleEl.innerHTML="聊天"; })`);
E2(`showNovel3()`);
E2(`novelPlan()`);
t("C0 前置: planChapters 挂起", E2(`typeof __D2.res`) === "function");
E2(`NOV={runId:"r4",name:"薛宝钗"}`); /* 规划等待期间用户切到另一角色的工坊 */
E2(`__D2.res([{title:"新章",overview:"o",content:"",status:RP_NOVEL.ST_PLANNED}])`);
await tick();
t("C1 他角色小说不被串写覆盖",
E2(`(RP_NOVEL.getNovel("nd_chat_r4_薛宝钗")||{}).title`) === "旧作" &&
E2(`((RP_NOVEL.getNovel("nd_chat_r4_薛宝钗")||{}).chapters[0]||{}).content`) === "KEEPME");
t("C2 规划结果存回发起时的键",
E2(`(((RP_NOVEL.getNovel("nd_chat_r3_史湘云")||{}).chapters||[])[0]||{}).title`) === "新章");
/* C3: 用户已离开小说页(返回事件簿)，完成时不得劫持回工坊 */
E2(`window.__D2={}`);
E2(`openAlbum("r3","史湘云", function(){ view.innerHTML="<div>CHATPAGE</div>"; titleEl.innerHTML="聊天"; })`);
E2(`showNovel3()`);
E2(`novelPlan()`);
E2(`renderAlbum()`); /* 用户返回事件簿 */
E2(`__D2.res([{title:"再章",overview:"o",content:"",status:RP_NOVEL.ST_PLANNED}])`);
await tick();
t("C3 完成后不劫持回小说工坊(标题仍为事件簿)", TITLE().indexOf("记忆事件簿") >= 0);

/* ---- D(P5/P6): novelRewriteDo 成功丢正文/串书/失败翻他书状态 ---- */
E2(`RP_MEM.save("r5","妙玉",{mood:null,short:[{id:1,time:"t",fact:"f",view:""}],long:""})`);
E2(`saveHist("nd_chat_r5_妙玉",[{role:"user",content:"聊"}])`);
E2(`RP_NOVEL.saveNovel("nd_chat_r5_妙玉",{title:"玉记",charName:"妙玉",chapters:[{title:"一",overview:"o",content:"",status:RP_NOVEL.ST_PLANNED}]})`);
E2(`window.__D3={}; RP_NOVEL.rewriteChapter=function(novel,i){ return new Promise(function(res,rej){ __D3.res=function(){ novel.chapters[i].status=RP_NOVEL.ST_DONE; novel.chapters[i].content="正文"; res(); }; __D3.rej=rej; }); }`);
E2(`openAlbum("r5","妙玉", function(){ view.innerHTML="<div>CHATPAGE</div>"; titleEl.innerHTML="聊天"; })`);
E2(`showNovel3()`);
E2(`novelRewriteDo(0)`);
/* D1: 不切书也要能把 rewriteChapter 原地改好的对象存回(旧代码重新解析 await 前的陈旧快照再存回 → 正文永远丢失、状态卡 writing) */
E2(`__D3.res()`);
await tick();
t("D1 改写成功正文落盘",
E2(`((RP_NOVEL.getNovel("nd_chat_r5_妙玉")||{}).chapters[0]||{}).content`) === "正文");
t("D2 改写成功状态落 done",
E2(`((RP_NOVEL.getNovel("nd_chat_r5_妙玉")||{}).chapters[0]||{}).status`) === E2(`RP_NOVEL.ST_DONE`));
/* D3/D4: 等待期间切到没有小说的另一书键 → 不得凭空造出他书小说 */
E2(`RP_MEM.save("r6","巧姐",{mood:null,short:[{id:1,time:"t",fact:"f",view:""}],long:""})`);
E2(`saveHist("nd_chat_r6_巧姐",[{role:"user",content:"聊"}])`);
E2(`RP_NOVEL.saveNovel("nd_chat_r7_迎春",{title:"七",charName:"迎春",chapters:[{title:"改",overview:"o",content:"",status:RP_NOVEL.ST_PLANNED}]})`);
E2(`window.__D3={}`);
E2(`openAlbum("r7","迎春", function(){ view.innerHTML="<div>CHATPAGE</div>"; titleEl.innerHTML="聊天"; })`);
E2(`showNovel3()`);
E2(`novelRewriteDo(0)`);
E2(`NOV={runId:"r6",name:"巧姐"}`); /* 改写等待期间切书 */
E2(`__D3.res()`);
await tick();
t("D3 切书后正文仍存回发起书",
E2(`((RP_NOVEL.getNovel("nd_chat_r7_迎春")||{}).chapters[0]||{}).content`) === "正文");
t("D4 不在他书键下凭空造书", E2(`RP_NOVEL.getNovel("nd_chat_r6_巧姐")`) === null);
/* D5: 失败回滚只碰发起书，不得翻他书章节状态 */
E2(`RP_NOVEL.saveNovel("nd_chat_r7_迎春",{title:"七",charName:"迎春",chapters:[{title:"改",overview:"o",content:"",status:RP_NOVEL.ST_PLANNED}]})`); /* 重种: 无正文, 失败应回 planned */
E2(`RP_NOVEL.saveNovel("nd_chat_r8_惜春",{title:"八",charName:"惜春",chapters:[{title:"写",overview:"o",content:"abc",status:RP_NOVEL.ST_WRITING}]})`);
E2(`RP_MEM.save("r8","惜春",{mood:null,short:[{id:1,time:"t",fact:"f",view:""}],long:""})`);
E2(`window.__D3={}`);
E2(`openAlbum("r7","迎春", function(){ view.innerHTML="<div>CHATPAGE</div>"; titleEl.innerHTML="聊天"; })`);
E2(`showNovel3()`);
E2(`novelRewriteDo(0)`);
E2(`NOV={runId:"r8",name:"惜春"}`);
E2(`__D3.rej(new Error("net"))`);
await tick();
t("D5 失败回滚只碰发起书(迎春章回 planned)",
E2(`((RP_NOVEL.getNovel("nd_chat_r7_迎春")||{}).chapters[0]||{}).status`) === E2(`RP_NOVEL.ST_PLANNED`));
t("D6 失败回滚不动他书(惜春仍 writing)",
E2(`((RP_NOVEL.getNovel("nd_chat_r8_惜春")||{}).chapters[0]||{}).status`) === E2(`RP_NOVEL.ST_WRITING`));

/* ---- E(P7): novelPolish 无在途守卫——润色等待期再点, 把「AI 正在润色…」占位文本当素材发出去, 原稿丢失 ---- */
E2(`window.__NP=[]; window.uiConfirm=async function(){ return true; };`);
E2(`RP_NET.complete=function(c,ms,t){ window.__NP.push(String(ms[0].content)); return new Promise(function(res,rej){ window.__NRES=res; window.__NREJ=rej; }); }`);
E2(`RP_MEM.save("r9","紫鹃",{mood:null,short:[{id:1,time:"t",fact:"f",view:""}],long:""})`);
E2(`openAlbum("r9","紫鹃", function(){ view.innerHTML="<div>CHATPAGE</div>"; titleEl.innerHTML="聊天"; })`);
E2(`memoryNovel()`);
E2(`document.querySelector(".novel").innerHTML="<div>原文甲段落</div>"`);
E2(`novelPolish()`);
await tick();
t("E0 前置: 首次润色请求带的是原稿素材", E2(`__NP.length`)===1 && E2(`__NP[0].indexOf("原文甲段落")`)>=0);
E2(`novelPolish()`); /* 等待期间再点一次(按钮在 .novel 外, 未被占位替换掉) */
await tick();
t("E1 润色在途时不发第二次请求", E2(`__NP.length`)===1);
t("E2 不把「AI 正在润色」占位文本当素材发送", E2(`__NP.every(function(p){return p.indexOf("AI 正在")<0;})`)===true);
E2(`__NRES("润色后甲段")`); await tick();
E2(`novelPolish()`); await tick();
t("E3 完成后可再次发起润色(busy 已清除)", E2(`__NP.length`)===2);

/* ---- F(P8): novelPolish 完成/失败时无条件 memoryNovel() 把已离开的用户劫持回小说页 ---- */
E2(`__NRES("")`); await tick(); /* 收掉 E3 的在途请求(empty → 重渲当前页, busy 清除) */
E2(`window.__NP=[]`);
E2(`memoryNovel()`);
E2(`document.querySelector(".novel").innerHTML="<div>原文丙</div>"`);
E2(`novelPolish()`); await tick();
E2(`albumBack()`); /* 用户在润色等待期间返回聊天页 */
E2(`__NREJ(new Error("net"))`); await tick();
t("F1 失败时用户已离开→不劫持回记忆小说页", TITLE().indexOf("记忆小说")<0);
E2(`memoryNovel()`);
E2(`document.querySelector(".novel").innerHTML="<div>原文丁</div>"`);
E2(`novelPolish()`); await tick();
E2(`albumBack()`);
E2(`__NRES("")`); await tick(); /* 空结果分支 */
t("F2 空结果分支同样不劫持", TITLE().indexOf("记忆小说")<0);
E2(`memoryNovel()`);
E2(`document.querySelector(".novel").innerHTML="<div>原文戊</div>"`);
E2(`novelPolish()`); await tick();
E2(`__NREJ(new Error("net2"))`); await tick();
t("F3 仍在记忆小说页时失败照常恢复原页(防过度收敛)", TITLE().indexOf("记忆小说")>=0);

/* ---- G(P9): 两章并发改写, 各自持整本快照, 成功分支整本 saveNovel 覆盖 → 后完成者抹掉先完成章节的正文(lost update) ---- */
E2(`RP_MEM.save("r10","雪雁",{mood:null,short:[{id:1,time:"t",fact:"f",view:""}],long:""})`);
E2(`saveHist("nd_chat_r10_雪雁",[{role:"user",content:"聊"}])`);
E2(`RP_NOVEL.saveNovel("nd_chat_r10_雪雁",{title:"雁书",charName:"雪雁",chapters:[{title:"一",overview:"o",content:"",status:RP_NOVEL.ST_PLANNED},{title:"二",overview:"o",content:"",status:RP_NOVEL.ST_PLANNED}]})`);
E2(`window.__G={}; RP_NOVEL.rewriteChapter=function(novel,i){ return new Promise(function(res,rej){ window.__G["f"+i]=function(){ novel.chapters[i].content="正文"+i; novel.chapters[i].status=RP_NOVEL.ST_DONE; res(); }; }); }`);
E2(`openAlbum("r10","雪雁", function(){ view.innerHTML="<div>CHATPAGE</div>"; titleEl.innerHTML="聊天"; })`);
E2(`showNovel3()`);
E2(`novelRewriteDo(0)`);
E2(`novelRewriteDo(1)`); /* 两章同时在途 */
t("G0 前置: 两个改写 Promise 均在途", E2("typeof __G.f0")==="function" && E2("typeof __G.f1")==="function");
E2(`__G.f0()`); await tick();
E2(`__G.f1()`); await tick();
t("G1 先完成章节的正文不被后完成者整本覆盖抹掉",
E2(`((RP_NOVEL.getNovel("nd_chat_r10_雪雁")||{}).chapters[0]||{}).content`) === "正文0" &&
E2(`((RP_NOVEL.getNovel("nd_chat_r10_雪雁")||{}).chapters[0]||{}).status`) === E2(`RP_NOVEL.ST_DONE`));
t("G2 后完成章节的正文照常落盘",
E2(`((RP_NOVEL.getNovel("nd_chat_r10_雪雁")||{}).chapters[1]||{}).content`) === "正文1");

/* ---- H(P10): openAlbum 不重置 ALBUM_KIND——上一册的分型筛选泄漏到新角色, 事件库被隐性过滤成「暂无」 ---- */
E2(`RP_MEM.save("r11","沁香",{mood:null,short:[],long:"",migrated3:true,profile3:[],event3:[{id:1,kind:"心情",topic:"甲册心事",state:""}],record3:[]})`);
E2(`RP_MEM.save("r12","入麝",{mood:null,short:[],long:"",migrated3:true,profile3:[],event3:[{id:1,topic:"乙册共读西厢",state:""}],record3:[]})`);
E2(`openAlbum("r11","沁香", function(){ view.innerHTML="<div>CHATPAGE</div>"; titleEl.innerHTML="聊天"; })`);
E2(`albumKindFilter("心情")`);
t("H0 前置: 本册筛选生效(甲册心事可见)", VIEW().indexOf("甲册心事")>=0);
E2(`openAlbum("r12","入麝", function(){ view.innerHTML="<div>CHATPAGE</div>"; titleEl.innerHTML="聊天"; })`);
t("H1 新角色不被上一册筛选隐性过滤(乙册事件可见)", VIEW().indexOf("乙册共读西厢")>=0);
t("H2 新角色筛选态重置为全部(「心情」chip 不再高亮)", VIEW().indexOf("kindchip on\" onclick=\"albumKindFilter('心情')") < 0);
};
main().catch(e=>{ fail++; console.log("FAIL: async harness crashed:", e && e.stack || e); })
.then(()=>{
console.log(`\nmemory pin: ${pass} pass, ${fail} fail`);
process.exit(fail? 1: 0);
});
