/* 本地快捷指令 RP_SHORTCUTS 回归：解析/命中/未命中/时间推进/不写聊天。 */
"use strict";
const path = require("path");
let pass = 0, fail = 0;
const t = (n, ok, d) => { if(ok) pass++; else { fail++; console.log("FAIL:", n, d ? " :: " + d : ""); } };
const S = require(path.join(__dirname, "..", "www", "rp", "shortcuts.js"));
t("解析帮助", S.parse("/help").id === "help");
t("解析中文别名", S.parse("／状态").id === "status");
t("解析参数", S.parse("/time 3").id === "time" && S.parse("/time 3").arg === "3");
t("未知指令不拦截", S.parse("/notacommand") === null && S.parse("普通文本") === null);
let toast = "";
t("帮助执行", S.tryRun("/help", {}, m => { toast = m; }) === true && toast.includes("/status"));
toast = "";
const ctx = { mode: "traverse", name: "沈砚", trav: { id: "t1" } };
globalThis.RP_TRAVERSE = {
  advanceWorldDay(trav, n, reason){ ctx._called = [trav.id, n, reason]; return { changed: true }; },
  get(id){ return { id: id, worldTick: { clock: { day: 5 } } }; },
  worldTickFor(t){ return t.worldTick; }
};
t("推进命令调用世界推进", S.tryRun("/time 3", ctx, m => { toast = m; }) === true && ctx._called[0] === "t1" && ctx._called[1] === 3 && toast.includes("3 天"));
t("推进上限 30", (()=>{ ctx._called = null; S.tryRun("/推进 999", ctx, ()=>{}); return ctx._called[1] === 30; })());
t("状态命令输出", (()=>{ toast = ""; return S.tryRun("/status", ctx, m => { toast = m; }) === true && toast.includes("梦") === false && toast.includes("沈砚"); })());
t("无 trave 推进提示", (()=>{ toast=""; S.tryRun("/time", {}, m=>{toast=m;}); return toast.includes("不在穿越"); })());
t("列表包含内置", S.list().length >= 3 && S.list().some(x => x.id === "time"));
t("tryRun 未命中返回 false", S.tryRun("你好", {}, ()=>{}) === false);
console.log(`shortcuts: ${pass} pass, ${fail} fail`);
if(fail) process.exit(1);
