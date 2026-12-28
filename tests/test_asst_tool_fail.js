"use strict";
/* P0-16 回归（先红后绿）：小助手工具执行失败不得显示“已执行”。
 * - 工具抛错：UI 走失败回调，标签含“执行失败”，绝不出现“已执行”；
 * - 工具返回“执行失败…”：同样走失败标签；
 * - 失败不写撤销栈；成功路径仍显示“已执行”并可撤销。
 * 运行：node tests/test_asst_tool_fail.js */
const fs = require("fs"), vm = require("vm");
const WWW = fs.existsSync("assets/www") ? "assets/www" : "www";
const SRC = fs.readFileSync(WWW + "/rp/assistant.js", "utf8");
let pass = 0, fail = 0;
const t = (n, c, extra) => { c ? pass++ : (fail++, console.log("FAIL:", n + (extra !== undefined ? " " + JSON.stringify(extra) : ""))); };

const store = {};
const localStorage = {
  getItem: k => (k in store ? store[k] : null),
  setItem: (k, v) => { store[k] = String(v); },
  removeItem: k => { delete store[k]; },
};
let rpCfg = { directorStyle: "a" };
const sb = {
  console, localStorage, setTimeout, clearTimeout,
  Date, Math, JSON, RegExp, Object, Array, String, Number, Boolean, Promise, Map, Set, Error,
  parseInt, parseFloat,
  __DATA__: { index: [{ run_id: "r1", novel: "测试书" }], runs: { r1: { run_id: "r1", novel: "测试书" } } },
  getRpCfg: () => rpCfg,
  saveRpCfg: c => { rpCfg = c; },
  RP_DIRECTOR: { STYLES: { a: { name: "甲" }, b: { name: "乙" } } },
};
sb.window = sb; sb.globalThis = sb;
vm.createContext(sb);
vm.runInContext(SRC, sb, { filename: "assistant.js" });
const A = sb.ASSISTANT;
const CFG = { key: "sk-test", base: "https://llm.test/v1", model: "m" };
const CTX = { runId: "r1", charName: "林远", chatId: "chat_r1_林远" };
function scripted(replies) {
  let i = 0;
  return async () => replies[Math.min(i++, replies.length - 1)];
}
const styleCall = '<tool>{"name":"director_set_style","args":{"style":"b"}}</tool>';
const tool = A._tools.director_set_style;
const origRun = tool.run;

function planCase(name = 'set_plot_plan') {
  const data = new Map();
  const storage = {getItem:k=>data.get(k)??null, setItem:(k,v)=>data.set(k,v), removeItem:k=>data.delete(k)};
  const c = vm.createContext({console, localStorage:storage, __DATA__:sb.__DATA__});
  c.window = c;
  vm.runInContext(fs.readFileSync(WWW + '/rp/plotplan.js','utf8'), c);
  vm.runInContext(SRC.replace('var p = pendingAction, actionId', `pendingAction={name:'${name}',args:{text:'NEW'},summary:'changeA'}; var p = pendingAction, actionId`), c);
  const pp = c.RP_PLOTPLAN, api = c.ASSISTANT, events = [];
  pp.set('B','keep');
  const exec = () => api.execPending(null,null,{chatId:'A'},{onTool:()=>events.push('ok'),onToolFail:()=>events.push('fail')});
  return {pp,api,storage,events,exec};
}
(async () => {
  for(const [name,n] of [['set_plot_plan',1],['set_plot_plan',2],['clear_plot_plan',3],['clear_plot_plan',4]]){
    const {pp,api,storage,events,exec} = planCase(name);
    if(name==='clear_plot_plan') pp.set('A','old');
    const read = storage.getItem, before = read(pp.KEY), tag = name+' read '+n;
    let count = 0;
    storage.getItem = k => { if(k===pp.KEY && ++count===n) throw Error('read'); return read(k); };
    const res = await exec();
    storage.getItem = read;
    if(n!==4) t(tag+' unchanged',read(pp.KEY)===before);
    t(tag+' retains B',pp.get('B')?.text==='keep');
    t(tag+' failure only',events.join()==='fail');
    t(tag+' no undo',!res.undoLabel && api.undoDepth()===0);
  }
  /* 1) 工具抛错 */
  A.clearHistory();
  for(const old of [null, 'OLD']){
    const {pp,api,storage,exec} = planCase();
    if(old) pp.set('A',old);
    await exec();
    const write = storage.setItem;
    storage.setItem = (k,v) => { if(k===pp.KEY) throw Error('quota'); write(k,v); };
    t('undo rejected '+old,api.undoLast()===null);
    t('undo retained '+old,api.undoDepth()===1 && pp.get('A')?.text==='NEW');
    storage.setItem = (k,v) => { if(k!==pp.KEY) write(k,v); };
    t('silent drop detected '+old,api.undoLast()===null && api.undoDepth()===1);
    storage.setItem = write;
    t('retry '+old,api.undoLast()==='changeA' && api.undoDepth()===0);
    t('restored '+old,(pp.get('A')?.text??null)===old && pp.get('B')?.text==='keep');
  }
  tool.run = async function(){ throw new Error("磁盘写满了"); };
  let r = await A.chat("切乙", CFG, scripted([styleCall]), CTX, {});
  t("抛错前提案成功", !!r.pending && r.pending.name === "director_set_style");
  const undoBefore = A.undoDepth();
  const calls = [];
  let res = await A.execPending(CFG, scripted(["执行失败，未改动。"]), CTX, {
    onTool: (n, l) => calls.push({ kind: "ok", n, l }),
    onToolFail: (n, l) => calls.push({ kind: "fail", n, l }),
  }, { actionId: r.pending.id });
  t("抛错走失败回调", calls.length === 1 && calls[0].kind === "fail");
  t("失败标签含执行失败", calls.length === 1 && /执行失败/.test(calls[0].l));
  t("失败标签不含已执行", calls.every(c => !/已执行/.test(String(c.l || ""))));
  t("工具未生效", rpCfg.directorStyle === "a");
  t("失败不写撤销栈", A.undoDepth() === undoBefore && !res.undoLabel);

  /* 2) 工具返回“执行失败…”（旧 hooks 只有 onTool 的兼容路径也不许显示已执行）*/
  A.clearHistory();
  tool.run = async function(){ return "执行失败：配额不足"; };
  r = await A.chat("切乙", CFG, scripted([styleCall]), CTX, {});
  const calls2 = [];
  res = await A.execPending(CFG, scripted(["执行失败：配额不足"]), CTX, {
    onTool: (n, l) => calls2.push({ n, l }),
  }, { actionId: r.pending.id });
  t("返回失败文案被识别", calls2.length === 1 && /执行失败/.test(calls2[0].l));
  t("返回失败文案不显示已执行", calls2.every(c => !/已执行/.test(String(c.l || ""))));
  t("返回失败不写撤销栈", A.undoDepth() === undoBefore && !res.undoLabel);

  /* 3) 成功路径保持原行为：显示已执行并写撤销栈 */
  A.clearHistory();
  tool.run = origRun;
  r = await A.chat("切乙", CFG, scripted([styleCall]), CTX, {});
  const calls3 = [];
  res = await A.execPending(CFG, scripted(["切好了。"]), CTX, {
    onTool: (n, l) => calls3.push({ n, l }),
    onToolFail: (n, l) => calls3.push({ kind: "fail", n, l }),
  }, { actionId: r.pending.id });
  t("成功走 onTool 且标签含已执行", calls3.length === 1 && !calls3[0].kind && /已执行/.test(calls3[0].l));
  t("成功生效并写撤销栈", rpCfg.directorStyle === "b" && A.undoDepth() === undoBefore + 1 && !!res.undoLabel);

  for(const [label, output] of [["旧删除失败文案", "删除失败：包仍在。"], ["读回复核告警", "已切换"]]){
    A.clearHistory();
    rpCfg.directorStyle = "a";
    tool.run = () => output;
    const before = A.undoDepth(), results = [];
    r = await A.chat("切乙", CFG, scripted([styleCall]), CTX, {});
    res = await A.execPending({}, null, CTX, {onToolFail: () => results.push("fail"), onTool: () => results.push("ok")}, {actionId: r.pending.id});
    t(label + "走失败回调且不入撤销栈", results.join() === "fail" && A.undoDepth() === before && !res.undoLabel);
  }
  tool.run = origRun;
  A.clearHistory();
  sb.getWorldcard = () => ({directorDefinitions: [{stages: [{id:"original", title:"原著幕"}], nodes: []}]});
  sb.RP_WCOVERRIDE = {isCustomStage: () => false, load: () => ({})};
  const stageTools = scripted(['<tool>{"name":"list_custom_stages","args":{}}</tool>', '<tool>{"name":"delete_stage","args":{"stage":"原著幕"}}</tool>']);
  r = await A.chat("删除这幕", CFG, stageTools, CTX, {});
  const stageBefore = A.undoDepth(), stageResults = [];
  res = await A.execPending({}, null, CTX, {onToolFail: () => stageResults.push("fail")}, {actionId: r.pending.id, double: true});
  t("原著幕不能删且不入撤销栈", /原著幕，不能删/.test(res.text) && stageResults.join() === "fail" && A.undoDepth() === stageBefore && !res.undoLabel);

  /* UI 接线：asstHooks 必须接失败回调，失败行文本不含“已执行”（静态核验） */
  const uiSrc = fs.readFileSync(WWW + "/js/app_chat_settings.js", "utf8");
  t("UI hooks 接 onToolFail", /onToolFail:\s*function\(name, label\)\{\s*asstToolLine\(name, label, true\)/.test(uiSrc));

  console.log(fail ? ("TOOL_FAIL FAIL x" + fail) : "TOOL_FAIL ALL PASS (" + pass + ")");
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
