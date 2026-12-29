const fs = require("fs"), vm = require("vm");
const WWW = fs.existsSync("assets/www") ? "assets/www" : "www";
const { APP_FILES: __APP_FILES, appSource: __appSource } = require("./lib_appsrc.js"); /* v41: app.js 拆分后按加载顺序取全部分段 */
// P0-2: 消息编辑 (editMsg/editMsgSave)
function mkEl(){
return {innerHTML: "", textContent: "", value: "", checked: false,
classList: {add(){}, remove(){}, toggle(){}, contains(){ return false;}},
style: {}, dataset: {},
querySelector(){ return null;}, querySelectorAll(){ return [];},
addEventListener(){}, removeEventListener(){}, appendChild(){}, remove(){},
setAttribute(){}, getAttribute(){ return null;}, removeAttribute(){},
closest(){ return null;}, scrollTo(){}, focus(){}, click(){}, insertAdjacentHTML(){},
getBoundingClientRect(){ return {left:0,top:0,right:0,bottom:0,width:0,height:0};}};
}
const els = {};
const store = {};
const localStorage = {
getItem: k => (k in store ? store[k] : null),
setItem: (k, v) => { store[k] = String(v); },
removeItem: k => { delete store[k]; },
key: i => Object.keys(store)[i] || null,
get length(){ return Object.keys(store).length; },
};
let msgMocks = [];
const confirmMsgs = [];
let confirmResult = true;
const document = {
body: mkEl(),
getElementById: id => {
if(id === "live") return null; // 未在流式生成
return els[id] || (els[id] = mkEl());
},
querySelector: sel => {
const mm = String(sel).match(/^#([\w-]+)$/);
if(!mm) return null;
if(mm[1] === "live") return null;
return els[mm[1]] || (els[mm[1]] = mkEl());
},
querySelectorAll: sel => (sel === "#chatlog .msg" ? msgMocks : []),
createElement: () => mkEl(),
};
const DATA = {
index: [{run_id: "r1", novel: "红楼梦", characters: ["林黛玉"], n_chunks: 1}],
runs: {r1: {run_id: "r1", novel: "红楼梦", worldbook: [], relations: [], profiles: []}},
rp_cards: {r1: [{name: "林黛玉", fields: {}}]},
};
const ctx = {localStorage, document, console,
alert(){}, confirm(msg){ confirmMsgs.push(String(msg)); return confirmResult;}, uiConfirm: async (t2, b)=>{ confirmMsgs.push(String(t2) + " " + String(b || "")); return confirmResult; }, prompt(){ return null;},
setTimeout: () => 0, clearTimeout(){}, fetch: () => Promise.reject(new Error("no net")),
scrollTo(){}, devicePixelRatio: 2, AbortController};
ctx.window = ctx; ctx.globalThis = ctx; ctx.__DATA__ = DATA;
vm.createContext(ctx);
for(const f of ["data.js", "icons.js", "rp/prompt.js", "rp/persona.js",
"rp/memory.js", "rp/tasks.js", "rp/cardwriter.js", "rp/ooc.js", "rp/chat.js",
"rp/group.js", "rp/traverse.js", "rp/escutil.js", "rp/llm.js", ...__APP_FILES(WWW)]){
vm.runInContext(fs.readFileSync(WWW + "/" + f, "utf8"), ctx, {filename: f});
}
vm.runInContext("window.__DATA__=" + JSON.stringify(DATA), ctx);
vm.runInContext("window.__realSendChatText = sendChatText;", ctx);
ctx.uiConfirm = async (t2, b)=>{ confirmMsgs.push(String(t2) + " " + String(b || "")); return confirmResult; }; /* 全量加载后重钉: 真 uiConfirm 在假 DOM 里崩 */

let pass = 0, fail = 0;
const t = (n, c) => { c ? pass++ : (fail++, console.log("FAIL:", n)); };

(async ()=>{
// 准备: 单聊历史 user,ai,user,ai
vm.runInContext(`CHAT = {mode:"single", runId:"r1", name:"林黛玉", members:[], narrMode:false, asSpeaker:null}`, ctx);
const HKEY = "nd_chat_r1_林黛玉";
const mk = (role, content, extra) => Object.assign({role, content, ts: Date.now()}, extra||{});
store[HKEY] = JSON.stringify([
mk("user", "你好"),
mk("assistant", "你好呀", {candidates: ["你好呀", "您好"], ci: 0, rating: 1}),
mk("user", "今天天气如何"),
mk("assistant", "晴空万里"),
]);
// 配好 key, 桩掉 sendChatText (只记录调用)
store["nd_api_cfg_v1"] = JSON.stringify({key: "k", base: "https://x", model: "m"});
vm.runInContext(`sendChatText = async function(tx,replacement){ window.__sent = tx;
const k = chatHistKey(); const h = replacement.prefix;
h.push({role:"user", content: tx, ts: Date.now()});
h.push({role:"assistant", content: "AI重生成回复", ts: Date.now()});
saveHist(k, h); renderChat(); return true; };`, ctx);

const run=code=>vm.runInContext(code,ctx);
run('getHist(chatHistKey())');
const confirm0=ctx.uiConfirm, initial=store[HKEY], B='nd_chat_r1_B';
els.editbox=mkEl(); els.editbox.value='edited';
for(const op of ['editMsgSave(0)','delMsgAsk(0)']) for(const change of ['switch','return','replace']){
  store[B]=initial;
  let expected=initial;
  ctx.uiConfirm=async()=>{
    if(change==='switch') run('CHAT.name="B"');
    if(change==='return') run('__navSeq+=2');
    if(change==='replace') expected=store[HKEY]=initial.replace('你好','替换');
    return true;
  };
  await run(op);
  t(op+change, !ctx.__sent && store[B]===initial && store[HKEY]===expected);
  run('CHAT.name="林黛玉"'); store[HKEY]=initial; ctx.__sent=null;
}
ctx.uiConfirm=confirm0;
run('STREAMING=true; delMsg(0); STREAMING=false');
t('在飞拒删',store[HKEY]===initial); store[HKEY]=initial;
// ---- AI 消息编辑: 只改文本, 不重生成, 保留 swipe 变体 ----
els["editbox"] = mkEl(); els["editbox"].value = "改后的AI回复";
await vm.runInContext("editMsgSave(1)", ctx);
let h = JSON.parse(store[HKEY]);
t("AI编辑改文本", h[1].content === "改后的AI回复");
t("AI编辑保留swipe变体", h[1].candidates.length === 2 && h[1].ci === 0);
t("AI编辑保留评分", h[1].rating === 1);
t("AI编辑不重生成", h.length === 4 && !ctx.__sent);

// ---- 用户消息编辑: 截断其后消息并重生成 ----
delete ctx.__sent;
els["editbox"].value = "改后的用户问";
await vm.runInContext("editMsgSave(2)", ctx);
h = JSON.parse(store[HKEY]);
t("用户编辑截断后续", h.length === 4 && h[0].content === "你好" && h[1].content === "改后的AI回复");
t("用户编辑调重生成", ctx.__sent === "改后的用户问");
t("重生成接在截断后", h[2].content === "改后的用户问" && h[3].content === "AI重生成回复");
t("编辑确认写明后续条数", confirmMsgs.some(m => m.indexOf("其后的 1 条消息") >= 0));

// ---- 未配 key: 不截断历史 ----
delete store["nd_api_cfg_v1"];
store[HKEY] = JSON.stringify([mk("user","q1"), mk("assistant","a1")]);
delete ctx.__sent;
els["editbox"].value = "q1改";
await vm.runInContext("editMsgSave(0)", ctx);
h = JSON.parse(store[HKEY]);
t("无key不截断", h.length === 2 && h[0].content === "q1" && !ctx.__sent);
store["nd_api_cfg_v1"] = JSON.stringify({key: "k", base: "https://x", model: "m"});

// ---- U2: 确认取消不动历史；请求失败恢复完整快照 ----
store[HKEY] = JSON.stringify([mk("user","q1"), mk("assistant","a1"), mk("user","q2"), mk("assistant","a2")]);
confirmResult = false;
delete ctx.__sent;
els["editbox"].value = "取消的编辑";
await vm.runInContext("editMsgSave(0)", ctx);
confirmResult = true;
h = JSON.parse(store[HKEY]);
t("编辑确认取消不截断", h.length === 4 && h.map(m=>m.content).join("|") === "q1|a1|q2|a2" && !ctx.__sent);

vm.runInContext(`window.__toastLog=[]; window.__renderCount=0;
renderChat = function(){ window.__renderCount++; };
rpToast = function(msg){ window.__toastLog.push(String(msg)); };`, ctx);
store[HKEY] = JSON.stringify([mk("user","old-u"), mk("assistant","old-a"), mk("user","later-u"), mk("assistant","later-a")]);
vm.runInContext("sendChatText = async function(){ return false; };", ctx);
els["editbox"].value = "失败编辑";
await vm.runInContext("editMsgSave(0)", ctx);
h = JSON.parse(store[HKEY]);
t("编辑失败恢复快照", h.length === 4 && h.map(m=>m.content).join("|") === "old-u|old-a|later-u|later-a");
t("编辑失败重渲染并提示恢复", ctx.__renderCount >= 1 && ctx.__toastLog.some(m => m.indexOf("已恢复编辑前") >= 0));

// 走真实 sendChatText 的 ghost resolve 分支，确认失败状态确实传回编辑路径。
store[HKEY] = JSON.stringify([mk("user","old-u"), mk("assistant","old-a"), mk("user","later-u"), mk("assistant","later-a")]);
ctx.__toastLog.length = 0; ctx.__renderCount = 0;
vm.runInContext(`sendChatText = window.__realSendChatText;
window.__rpSendCalled = 0;
RP.send = async function(runId, name, text, opts){
window.__rpSendCalled++;
opts.history.push({role:"user", content:text});
opts.history.push({role:"assistant", ghost:true, content:"⚠️ mock failure"});
return {history:opts.history, aborted:false};
};`, ctx);
els["editbox"].value = "ghost失败编辑";
await vm.runInContext("editMsgSave(0)", ctx);
h = JSON.parse(store[HKEY]);
t("真实ghost请求进入发送管线", ctx.__rpSendCalled === 1);
t("真实ghost结果触发编辑回滚", h.length === 4 && h.map(m=>m.content).join("|") === "old-u|old-a|later-u|later-a");
t("真实ghost恢复提示", ctx.__toastLog.some(m => m.indexOf("已恢复编辑前") >= 0));

await require('./test_singlechat_commit')({run,t,ctx,store,HKEY,els,localStorage,mkEl});
// ---- U3: 配置/历史前置失败不能清掉输入框 ----
for(const missing of ["key", "base", "model"]){
const cfg = {key:"k", base:"https://x", model:"m"}; cfg[missing] = "";
store["nd_api_cfg_v1"] = JSON.stringify(cfg);
els["chat_in"].value = "draft-" + missing;
delete ctx.__sent;
vm.runInContext("sendChat()", ctx);
t("U3 缺" + missing + "保留草稿", els["chat_in"].value === "draft-" + missing && !ctx.__sent);
}
store["nd_api_cfg_v1"] = JSON.stringify({key:"k", base:"https://x", model:"m"});
store[HKEY] = "{bad json";
els["chat_in"].value = "draft-history";
delete ctx.__sent;
vm.runInContext("sendChat()", ctx);
t("U3历史读失败保留草稿", els["chat_in"].value === "draft-history" && !ctx.__sent);
store[HKEY] = JSON.stringify([mk("user","旧")]);
els["chat_in"].value = "正常草稿";
delete ctx.__sent;
// 真实管线已由上面的 ghost 用例验证；这里用轻量桩检查成功入口仍清草稿。
vm.runInContext(`sendChatText = async function(tx){ window.__sent = tx; };`, ctx);
vm.runInContext("sendChat()", ctx);
t("U3前置通过仍清空并发送", els["chat_in"].value === "" && ctx.__sent === "正常草稿");

// ---- editMsg UI: 气泡变 textarea ----
const bub = mkEl(); bub.dataset = {};
bub.querySelector = sel => (sel === ".bubble" ? bub : (sel === "textarea" ? null : null));
const msgEl = mkEl();
msgEl.querySelector = sel => (sel === ".bubble" ? bub : null);
msgMocks = [msgEl];
store[HKEY] = JSON.stringify([mk("assistant","原文内容")]);
vm.runInContext("editMsg(0)", ctx);
t("editMsg注入textarea", bub.innerHTML.indexOf('id="editbox"') >= 0);
t("editMsg带原内容", bub.innerHTML.indexOf("原文内容") >= 0);
t("editMsg有保存取消", bub.innerHTML.indexOf("editMsgSave(0)") >= 0 && bub.innerHTML.indexOf("editMsgCancel(0)") >= 0);
vm.runInContext("editMsgCancel(0)", ctx);
t("editMsgCancel恢复", bub.innerHTML.indexOf('id="editbox"') < 0);

// ---- 模板里有编辑按钮 ----
const src = __appSource(WWW);
t("renderChat有编辑按钮", (src.match(/editMsg\(\$\{jq\(idx\)\}\)">编辑/g) || []).length >= 2); /* P0-1: 已改 jq() 转义 */

console.log(`editmsg: ${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
})().catch(e=>{ console.log("ERROR", e); process.exit(1); });
