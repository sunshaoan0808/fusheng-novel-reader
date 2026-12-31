/* 指定位置重生回归测试
 * 根因1: 重生按钮只在最后一条 AI 消息(lastAI)上, 之前的 AI 消息没有重试入口。
 * 根因2: 穿越模式下 regenMsg 走 RP.regenerate(CHAT.runId,...), CHAT.runId 为空,
 *         prompt 组装用的卡全错, 等于坏的。
 * 修法: 所有 AI 消息工具条加 ↻ 重生 → regenMsgAt(idx);
 *        穿越模式末尾也走 regenMsgAt; regenMsgAt 截断历史后走 sendChatText 重发。
 */
const fs = require("fs");
const vm = require("vm");
const { APP_FILES: __APP_FILES, appSource: __appSource } = require("./lib_appsrc.js"); /* v41: app.js 拆分后按加载顺序取全部分段 */
const path = require("path");

let pass = 0, fail = 0;
function ok(name, cond){ if(cond){ pass++; console.log("  PASS", name); } else { fail++; console.log("  FAIL", name); } }

const appSrc = __appSource(require("path").join(__dirname, "../www"));

// 1. 非末尾 AI 消息也有重生按钮
ok("非末尾有重生按钮",
  appSrc.indexOf('title="重生这条（会删掉它后面的消息）"') >= 0 &&
  appSrc.indexOf("regenMsgAt(${jq(idx)})") >= 0);

// 2. 穿越模式末尾走 regenMsgAt（不再调坏的 regenMsg）
const rbPos = appSrc.indexOf("const regenBtn");
ok("穿越分支存在", rbPos >= 0);
const branchSnippet = appSrc.slice(rbPos, rbPos + 300);
ok("穿越走regenMsgAt", branchSnippet.indexOf("regenMsgAt") >= 0 && branchSnippet.indexOf("traverse") >= 0);

// 3. regenMsgAt 函数存在且逻辑完整
ok("regenMsgAt定义", appSrc.indexOf("window.regenMsgAt = async (idx)=>") >= 0);
const fnStart = appSrc.indexOf("window.regenMsgAt");
const fnBody = appSrc.slice(fnStart, appSrc.indexOf("/* 2026-11-23", fnStart));
ok("截断历史", fnBody.indexOf("saveChangedTurns(k,h.slice(0,uidx),h.slice(uidx))") >= 0);
ok("走sendChatText重发", fnBody.indexOf("await sendChatText(userText)") >= 0);
ok("非末尾先确认", fnBody.indexOf("会删掉它后面的") >= 0);
ok("流式互斥", fnBody.indexOf("正在生成中") >= 0);
ok("找前一条用户消息", fnBody.indexOf('h[i].role === "user"') >= 0);

// 4. 逻辑单元测试：截断点计算
function truncateForRetry(h, idx){
  let uidx = -1;
  for(let i = idx - 1; i >= 0; i--){ if(h[i].role === "user"){ uidx = i; break; } }
  if(uidx < 0) return null;
  return { kept: h.slice(0, uidx), resend: h[uidx].content, after: h.length - 1 - idx };
}
const h = [
  {role:"user", content:"u1"},
  {role:"assistant", content:"a1"},
  {role:"user", content:"u2"},
  {role:"assistant", content:"a2"},
  {role:"user", content:"u3"},
  {role:"assistant", content:"a3"},
];
let r = truncateForRetry(h, 3); // 重生 a2
ok("中间重生截断正确", r.kept.length === 2 && r.resend === "u2" && r.after === 2);
r = truncateForRetry(h, 5); // 重生末尾 a3
ok("末尾重生截断正确", r.kept.length === 4 && r.resend === "u3" && r.after === 0);
r = truncateForRetry(h, 1); // 重生 a1
ok("首条重生截断正确", r.kept.length === 0 && r.resend === "u1" && r.after === 4);

/* 5. U2 行为回归：真实 regenMsgAt 函数 + 可控发送桩，验证失败回滚而非只看源码。 */
const regenFnSrc = appSrc.slice(appSrc.indexOf('async function replaceSingle'),fnStart)+fnBody;
async function runRegen(mode){
const initial = [
{role:"user", content:"u1"}, {role:"assistant", content:"a1"},
{role:"user", content:"u2"}, {role:"assistant", content:"a2"},
];
const state = {raw:JSON.stringify(initial), renders:0, toasts:[], confirms:[]};
const ctx = {console, STREAMING:false,
document:{getElementById:()=>null},
CHAT:{mode:"single", runId:"r1", name:"n"},
chatHistKey:()=>"k",
getHist:()=>JSON.parse(state.raw),
saveHist:(k,h)=>{ state.raw=JSON.stringify(h); },
renderChat:()=>{ state.renders++; },
rpToast:m=>{ state.toasts.push(String(m)); },
confirm:m=>{ state.confirms.push(String(m)); return true; }, uiConfirm: async (t2, b)=>{ state.confirms.push(String(t2) + " " + String(b || "")); return true; },
chatRevision:()=>()=>true,
sendChatText:async(text,stage)=>{
if(mode === "throw") throw new Error("mock request failure");
if(mode === "success"){
const h=stage.prefix; if(!stage.reuseUser) h.push({role:'user',content:text}); h.push({role:'assistant',content:'new-a'});
state.raw=JSON.stringify(h); return true;
}
return false;
},
};
ctx.window=ctx; vm.createContext(ctx); vm.runInContext(regenFnSrc, ctx);
await ctx.regenMsgAt(1);
return {state, history:JSON.parse(state.raw)};
}
(async()=>{
for(const mode of ["false", "throw"]){
const r=await runRegen(mode);
ok("重生" + mode + "失败恢复快照", r.history.length===4 && r.history.map(m=>m.content).join("|")==="u1|a1|u2|a2");
ok("重生" + mode + "失败重渲染并提示恢复", r.state.renders>=1 && r.state.toasts.some(m=>m.indexOf("已恢复重生前")>=0));
ok("重生确认写明后续条数", r.state.confirms.some(m=>m.indexOf("2 条消息")>=0));
}
const success=await runRegen("success");
ok("重生成功保留新历史", success.history.length===2 && success.history.map(m=>m.content).join("|")==="u1|new-a");
ok("重生成功无回滚提示", success.state.toasts.length===0);
console.log(`\n${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
})().catch(e=>{ console.log("ERROR", e && e.stack || e); process.exit(1); });
