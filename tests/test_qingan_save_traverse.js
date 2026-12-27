/* Q2 回归: 穿越存档必须快照/恢复 记忆(三库)、plotrun 蓝图状态与穿越世界状态，
 * 读档不能再把早期历史配上后期时间线。 */
const fs = require("fs"), vm = require("vm");
const WWW = fs.existsSync("assets/www") ? "assets/www" : "www";
const SAVE_SRC = fs.readFileSync(WWW + "/js/app_saves.js", "utf8");

const store = {};
const localStorage = {
  getItem: (k)=> (k in store ? store[k] : null),
  setItem: (k, v)=>{ store[k] = String(v); },
  removeItem: (k)=>{ delete store[k]; },
};
const hist = {}, mem = {}, plotrun = {}, ws = {};
const ctx = {
  console, localStorage, JSON,
  CHAT: { mode: "traverse", travId: "t1", runId: "r1", name: "世界", members: [] },
  chatHistKey: ()=> "nd_travchat_t1",
  getHist: (k)=> hist[k] ? JSON.parse(JSON.stringify(hist[k])) : [],
  saveHist: (k, h)=>{ hist[k] = JSON.parse(JSON.stringify(h)); },
  RP_MEM: {
    get: (r, n)=> (r + "/" + n in mem) ? JSON.parse(JSON.stringify(mem[r + "/" + n])) : null,
    save: (r, n, v)=>{ mem[r + "/" + n] = JSON.parse(JSON.stringify(v)); },
    clear: (r, n)=>{ delete mem[r + "/" + n]; },
  },
  RP_TRAVERSE: {
    get: (id)=> id === "t1" ? { id: "t1", plotrunId: "pr1" } : null,
    getState: ()=> JSON.parse(JSON.stringify(ws.t1 || {})),
    saveState: (id, v)=>{ ws[id] = JSON.parse(JSON.stringify(v)); },
    defaultState: ()=>({ date: "", loc: "", favor: {}, items: [], progress: "", flags: {} }),
  },
  RP_PLOTRUN: {
    load: (id)=> plotrun[id] ? JSON.parse(JSON.stringify(plotrun[id])) : null,
    save: (st)=>{ plotrun[st.id] = JSON.parse(JSON.stringify(st)); },
    reset: (id)=>{ delete plotrun[id]; },
  },
  getPlot: ()=>null, savePlot: ()=>{},
  uiPrompt: async ()=> "旧时间线",
  uiConfirm: async ()=> true,
  confirmCheck: async ()=> true,
  confirm: ()=> true,
  uiMessage: (t2, b)=>{ throw new Error("unexpected uiMessage: " + t2 + " " + b); },
  rpToast: ()=>{}, rpToastOnce: ()=>{}, isQuotaErr: ()=>false,
  renderSaves: ()=>{}, showChat: ()=>{},
  esc: (x)=>String(x == null ? "" : x),
  achvUnlock: ()=>{},
  icon: ()=>"", jq: (x)=>x,
  LAST_STATS: null,
};
ctx.window = ctx;
vm.createContext(ctx);
vm.runInContext(SAVE_SRC, ctx);
/* app_saves.js 自身定义了 window.uiPrompt/uiConfirm 等 DOM 弹窗；本测试只需存档主体，
 * 运行后用无 DOM 的桩覆盖，避免依赖 document。 */
ctx.uiPrompt = async ()=> "旧时间线";
ctx.uiConfirm = async ()=> true;
ctx.confirmCheck = async ()=> true;
ctx.uiMessage = (t2, b)=>{ throw new Error("unexpected uiMessage: " + t2 + " " + b); };
/* renderSaves 依赖 DOM；存档主体测试不需要它，覆盖真实函数声明。 */
vm.runInContext("renderSaves = function(){};", ctx);
const E = (code)=>vm.runInContext(code, ctx);

let pass = 0, fail = 0;
const t = (n, c)=>{ c ? pass++ : (fail++, console.log("FAIL:", n)); };

(async ()=>{
  E("var __now = 500000; Date.now = ()=>__now += 1000;");
  const key = "nd_travchat_t1";

  /* 第 12 轮：早期历史 + 早期记忆/蓝图/世界状态 */
  hist[key] = [{ role: "user", content: "初到北桥" }, { role: "assistant", content: "夜风起" }];
  mem["trav/t1"] = { migrated3: true, mood: { state: "初来乍到", filter: "" }, short: [], long: "",
    profile3: [{ id: 1, text: "只知道青铜钥匙" }],
    event3: [{ id: 1, topic: "初到北桥", t_anchor: "那夜", state: "刚到", merged: 1 }],
    record3: [], up_to: 2, up_to_msg_id: "m2" };
  plotrun.pr1 = { v: 1, id: "pr1", runId: "r1", stageId: "stage-04", currentNodeId: "n2",
    completedNodeIds: ["n1", "n2"], choices: [], fate: {}, fateStreak: 0, risky: {}, actorSeen: {} };
  ws.t1 = { date: "第一夜", loc: "北桥", favor: {}, items: [], progress: "入城", flags: {} };

  await E("newSaveSlot()");
  const slots = E("getSaves()");
  const early = slots[0];
  t("Q2: 穿越存档含记忆快照", !!early.mem && early.mem.profile3[0].text === "只知道青铜钥匙");
  t("Q2: 穿越存档含蓝图快照", !!early.trav && !!early.trav.plotrun &&
    early.trav.plotrun.completedNodeIds.length === 2);
  t("Q2: 穿越存档含世界状态", !!early.trav && early.trav.ws && early.trav.ws.loc === "北桥");

  /* 继续到后期：历史变长、记忆/蓝图/世界状态都推进 */
  hist[key] = Array.from({ length: 24 }, (_, i)=>({ role: i % 2 ? "assistant" : "user", content: "第" + i + "轮" }));
  mem["trav/t1"] = { migrated3: true, mood: { state: "洞悉", filter: "" }, short: [], long: "",
    profile3: [{ id: 1, text: "已知苏清源是弟弟" }],
    event3: [{ id: 1, topic: "后期揭谜", t_anchor: "后来", state: "丝线来源揭晓", merged: 3 }],
    record3: [], up_to: 24, up_to_msg_id: "m24" };
  plotrun.pr1.completedNodeIds = Array.from({ length: 20 }, (_, i)=>"n" + i);
  plotrun.pr1.currentNodeId = "n20";
  ws.t1 = { date: "三年后", loc: "京城", favor: {}, items: [], progress: "终局", flags: {} };

  await E("loadSaveSlot(" + early.id + ")");

  t("Q2: 读档恢复早期历史", E(`getHist("${key}")`).length === 2);
  t("Q2: 读档恢复早期记忆", mem["trav/t1"].profile3[0].text === "只知道青铜钥匙" &&
    mem["trav/t1"].event3[0].topic === "初到北桥");
  t("Q2: 读档恢复早期蓝图", plotrun.pr1.completedNodeIds.length === 2 &&
    plotrun.pr1.currentNodeId === "n2");
  t("Q2: 读档恢复早期世界状态", ws.t1.loc === "北桥" && ws.t1.progress === "入城");

  const backup = E("getSaves()").find(x=>x.name && x.name.indexOf("读档前自动备份 ") === 0);
  t("Q2: 读档前备份含后期记忆", !!backup && !!backup.mem &&
    backup.mem.profile3[0].text === "已知苏清源是弟弟");
  t("Q2: 读档前备份含后期蓝图", !!backup && !!backup.trav && backup.trav.plotrun &&
    backup.trav.plotrun.completedNodeIds.length === 20);

  /* 旧存档（无快照）读取时不得沿用后期记忆/蓝图 */
  hist[key] = [{ role: "user", content: "初到北桥" }];
  E("getSaves()");
  const legacy = E("getSaves()[0]");
  delete legacy.mem; delete legacy.trav;
  const all = E("getSaves()").filter(x=>x.id !== legacy.id);
  all.unshift(legacy);
  E(`savesStoreSet(savesKey(), ${JSON.stringify(JSON.stringify(all))})`);
  mem["trav/t1"] = { migrated3: true, profile3: [{ id: 1, text: "后期剧透" }], event3: [], record3: [] };
  plotrun.pr1.completedNodeIds = Array.from({ length: 20 }, (_, i)=>"n" + i);
  await E("loadSaveSlot(" + legacy.id + ")");
  t("Q2: 旧存档不沿用后期记忆", !mem["trav/t1"] || mem["trav/t1"].profile3[0].text !== "后期剧透");
  t("Q2: 旧存档不沿用后期蓝图", !plotrun.pr1 || plotrun.pr1.completedNodeIds.length < 20);
  const loadedLegacy = E("getSaves()").find(x=>x.id === legacy.id);
  t("Q2: 旧档兼容不篡改原档 mem 字段", !!loadedLegacy && !Object.prototype.hasOwnProperty.call(loadedLegacy, "mem"));
  t("Q2: 清旧档记忆前已备份未来记忆", E("getSaves()").some(x=>x.name &&
    x.name.indexOf("读档前自动备份 ") === 0 && x.mem && x.mem.profile3[0].text === "后期剧透"));

  /* Q18-6 边界：仅完整旧穿越档重建记忆，不能把所有缺 mem 都当 null。 */
  let caseId = early.id + 100000;
  async function loadMemoryCase(field, withTrav){
    const slot = JSON.parse(JSON.stringify(early));
    slot.id = ++caseId;
    delete slot.mem;
    if(field !== undefined) slot.mem = field;
    if(!withTrav) delete slot.trav;
    const list = E("getSaves()");
    list.push(slot);
    E(`savesStoreSet(savesKey(), ${JSON.stringify(JSON.stringify(list))})`);
    mem["trav/t1"] = {profile3: [{text: "当前记忆"}], event3: [], record3: []};
    await E("loadSaveSlot(" + slot.id + ")");
    return E("getSaves()").find(x=>x.id === slot.id);
  }
  const partial = await loadMemoryCase(undefined, true);
  t("Q18-6: 有穿越快照的缺 mem 档保留当前记忆", mem["trav/t1"].profile3[0].text === "当前记忆");
  t("Q18-6: 缺 mem 档读后仍无该字段", !Object.prototype.hasOwnProperty.call(partial, "mem"));
  await loadMemoryCase(null, true);
  t("Q18-6: 显式 mem:null 清除穿越记忆", !mem["trav/t1"]);
  await loadMemoryCase(early.mem, false);
  t("Q2: 无 trav 但有 mem 的旧档仍恢复早期记忆", mem["trav/t1"].profile3[0].text === "只知道青铜钥匙");

  console.log(`qingan_save_traverse: ${pass} pass, ${fail} fail`);
  process.exit(fail ? 1 : 0);
})().catch(e=>{ console.error(e); process.exit(1); });
