const fs = require("fs"), vm = require("vm");
const WWW = fs.existsSync("assets/www") ? "assets/www" : "www";
const { APP_FILES: __APP_FILES, appSource: __appSource } = require("./lib_appsrc.js"); /* v41: app.js 拆分后按加载顺序取全部分段 */
// app.js: 平行存档（新建/加载/改名/删除），localStorage + 函数桩
const src = __appSource(WWW);
function extract(src, name){
  const pats = [
    "function\\s+"+name+"\\s*\\(",
    "(?:let|const|var)\\s+"+name+"\\s*=\\s*function\\s*\\(",
    name+"\\s*=\\s*\\([^)]*\\)\\s*=>",
    "window\\."+name+"\\s*=\\s*\\([^)]*\\)\\s*=>",
    /* #9: newSaveSlot 改为 async 箭头函数 */
    name+"\\s*=\\s*async\\s*\\([^)]*\\)\\s*=>",
    "window\\."+name+"\\s*=\\s*async\\s*\\([^)]*\\)\\s*=>",
  ];
  for(const p of pats){
    const m = src.match(new RegExp(p));
    if(!m) continue;
    let j = src.indexOf("{", m.index), depth = 0;
    for(let k = j; k < src.length; k++){
      if(src[k] === "{") depth++;
      else if(src[k] === "}"){ depth--; if(!depth) return src.slice(m.index, k+1); }
    }
  }
  throw new Error("not found: " + name);
}
const store = {};
let denySaveWrites = false;
let failOnKey = null; /* 分片④: 精确注入某个键写失败，验读档失败回滚 */
let failRollbackKey = null, rollbackFailArmed = false;
const localStorage = {
  getItem: (k)=> (k in store ? store[k] : null),
  setItem: (k, v)=>{
    if(denySaveWrites && k.indexOf("nd_saves_") === 0) throw new Error("storage denied");
    if(failOnKey && k === failOnKey){ if(failRollbackKey) rollbackFailArmed = true; throw new Error("quota"); }
    if(rollbackFailArmed && failRollbackKey && k === failRollbackKey) throw new Error("rollback quota");
    store[k] = String(v);
  },
  removeItem: (k)=>{ delete store[k]; },
};
const histDB = {};
let savedPlot = "unset";
let confirmHook = null;
const promptCalls = [], uiPromptCalls = [], alerts = [], toasts = [];
const ctx = {
  console, localStorage,
  CHAT: {mode:"single", runId:"r1", name:"阿绫", members:[]},
  chatHistKey: ()=>"nd_chat_r1_阿绫",
  getHist: (k)=> histDB[k] ? JSON.parse(JSON.stringify(histDB[k])) : [],
  saveHist: (k, h)=>{ histDB[k] = JSON.parse(JSON.stringify(h)); },
  RP_MEM: {get: ()=>"MEMSTATE", save: ()=>{}, clear: ()=>{}},
  RP_WIRING: {favorOf: ()=>0, setFavor: ()=>{}},
  getPlot: ()=>null,
  savePlot: (p)=>{ savedPlot = p; },
  prompt: (msg, def)=>{ promptCalls.push([msg, def]); return "测试存档"; },
  uiPrompt: async (title, body, value)=>{ uiPromptCalls.push([title, body, value]); return "测试存档"; },
  confirm: (msg)=>confirmHook ? confirmHook(msg) : true,
  uiConfirm: async (t2, b)=>{ const msg = String(t2) + " " + String(b || ""); return confirmHook ? confirmHook(msg) : true; }, /* 加载/删除确认已走 uiConfirm */
  esc: (x)=>String(x == null ? "" : x), /* loadSaveSlot 的 uiConfirm 正文走 esc */
  confirmCheck: async ()=>true, /* #9: 存档确认弹窗在测试里自动勾选 */
  alert: (msg)=>alerts.push(String(msg)),
  uiMessage: (t2, b)=>alerts.push(String(t2) + " " + String(b)), /* 关键失败已走 uiMessage, 捕获口径并入 alerts */
  rpToast: (msg)=>toasts.push(String(msg)),
  renderSaves: ()=>{}, showChat: ()=>{},
  titleEl: {}, subEl: {}, view: {},
  BRANCH_KEY: "nd_branchsrc",
  achvUnlock: ()=>{},
};
vm.createContext(ctx);
for(const f of ["saveMemCtx","cloneSnap","currentMemSnap","currentTravSnap","currentSingleSnap","restoreSingleSnap","restoreSaveMemory","restoreSaveTrav",
  "wlHas","lsTextRaw","lsParseRaw","lsWriteRaw","wlSlotRead","currentWorldlineSnap","restoreWorldlineSnap",
  "wlSnippet","wlWho","wlMsgBrief","wlKeyMems","worldlineDiff","worldlineCardHtml",
  "savesKey","savesStoreGet","savesStoreSet","getSaves","readSavesForUpdate","savesListBroken","savesBrokenRefuse","nextSaveId","savesPrune","undoSaveSnapshot","notifySavesPruned","getBranchSrc","setBranchSrc","newSaveSlot","loadSaveSlot","delSaveSlot","renameSaveSlot","newChatSameRole"])
  vm.runInContext(extract(src, f), ctx);
// window.X 赋值需要挂到 ctx.window
ctx.window = ctx;
vm.runInContext("window.newSaveSlot = newSaveSlot; window.loadSaveSlot = loadSaveSlot; window.delSaveSlot = delSaveSlot; window.renameSaveSlot = renameSaveSlot;", ctx);
vm.runInContext(extract(src, "worldlineCompare"), ctx);
const E = (code)=>vm.runInContext(code, ctx);

let pass = 0, fail = 0;
const t = (n, c)=>{ c ? pass++ : (fail++, console.log("FAIL:", n)); };

/* newSaveSlot 的命名与记忆确认均为异步，测试体包进 async main */
async function main(){
t("empty at first", E("getSaves()").length === 0);
E("var __now = 1000000; Date.now = ()=>__now += 1000;");

E(`saveHist("nd_chat_r1_阿绫", [{role:"user",content:"hi"},{role:"assistant",content:"你好"}])`);
await E("newSaveSlot()");
let ss = E("getSaves()");
const target = ss[0];
t("new slot saved", ss.length === 1 && target.name === "测试存档");
t("slot captures history", target.history.length === 2);
t("slot captures mem", target.mem === "MEMSTATE");
t("slot has ts", typeof target.ts === "number");
t("new slot uses uiPrompt", uiPromptCalls.length === 1 && uiPromptCalls[0][0] === "存档名称" && uiPromptCalls[0][2].indexOf("存档 ") === 0);
t("new slot avoids native prompt", promptCalls.length === 0);

// 改历史后再加载：先快照 changed，再确认并恢复目标存档。
E(`saveHist("nd_chat_r1_阿绫", [{role:"user",content:"changed"}])`);
t("history changed", E(`getHist("nd_chat_r1_阿绫")`).length === 1);
let snapshotAtConfirm = false, confirmText = "";
confirmHook = (msg)=>{
  confirmText = msg;
  const currentSaves = JSON.parse(store["nd_saves_nd_chat_r1_阿绫"] || "[]");
  snapshotAtConfirm = currentSaves.some(x=>x.name.indexOf("读档前自动备份 ") === 0);
  return true;
};
await E(`loadSaveSlot(${target.id})`);
confirmHook = null;
const restored = E(`getHist("nd_chat_r1_阿绫")`);
ss = E("getSaves()");
const backup = ss.find(x=>x.id !== target.id);
t("load restores history", restored.length === 2 && restored[1].content === "你好");
t("load clears plot", savedPlot === null || JSON.stringify(savedPlot) === "{}");
t("load creates named snapshot", !!backup && backup.name.indexOf("读档前自动备份 ") === 0);
t("snapshot captures pre-load history", !!backup && backup.history.length === 1 && backup.history[0].content === "changed");
t("snapshot has complete slot shape", !!backup && ["id","name","ts","parentId","history","mem","plot"].every(k=>Object.prototype.hasOwnProperty.call(backup, k)));
t("snapshot captures mem plot and parent", backup.mem === "MEMSTATE" && backup.plot === null && backup.parentId === target.id);
t("snapshot written before confirmation", snapshotAtConfirm);
t("load confirmation reflects backup", confirmText.indexOf("已自动备份") >= 0 && confirmText.indexOf("建议先新建存档") < 0);

// 改名（已走 uiPrompt，aibox P1）
ctx.uiPrompt = async ()=>"新名字";
await E(`renameSaveSlot(${target.id})`);
t("rename works", E("getSaves()").find(x=>x.id === target.id).name === "新名字");

// 删除目标与自动快照，恢复空存档列表。
await E(`delSaveSlot(${target.id})`);
await E(`delSaveSlot(${backup.id})`);
t("delete works", E("getSaves()").length === 0);

// uiPrompt 取消不建档
ctx.uiPrompt = async ()=>null;
await E("newSaveSlot()");
t("uiPrompt cancel no slot", E("getSaves()").length === 0);

// savesKey 按聊天隔离
t("savesKey scoped", E("savesKey()") === "nd_saves_nd_chat_r1_阿绫");

// P1-5: parentId 分支链
ctx.uiPrompt = async ()=>"分支存档";
await E("newSaveSlot()");
await E("newSaveSlot()");
const chain = E("getSaves()");
t("首存档parentId null", chain[0].parentId === null);
t("次存档parentId指向上一个", chain[1].parentId === chain[0].id);
// 删除分支源 -> 分支源记录被清理
await E(`delSaveSlot(${chain[1].id})`);
t("删分支源后清理记录", E("getBranchSrc()['nd_chat_r1_阿绫']") === undefined);

// 快照写入失败：不弹加载确认、不改历史、不新增存档，并明确提示。
E(`saveHist("nd_chat_r1_阿绫", [{role:"user",content:"keep-on-failure"}])`);
const savesBeforeFailure = JSON.stringify(E("getSaves()"));
let confirmOnFailure = false;
alerts.length = 0;
confirmHook = ()=>{ confirmOnFailure = true; return true; };
denySaveWrites = true;
await E(`loadSaveSlot(${chain[0].id})`);
denySaveWrites = false;
confirmHook = null;
t("snapshot failure aborts before confirmation", !confirmOnFailure);
t("snapshot failure keeps current history", E(`getHist("nd_chat_r1_阿绫")`)[0].content === "keep-on-failure");
t("snapshot failure adds no partial slot", JSON.stringify(E("getSaves()")) === savesBeforeFailure);
t("snapshot failure explains abort", alerts.some(x=>x.indexOf("自动备份失败") >= 0 && x.indexOf("中止加载") >= 0));

// 空历史不生成空快照，但仍照常确认并加载。
E(`saveHist("nd_chat_r1_阿绫", [])`);
const countBeforeEmptyLoad = E("getSaves()").length;
await E(`loadSaveSlot(${chain[0].id})`);
t("empty history skips empty snapshot", E("getSaves()").length === countBeforeEmptyLoad);
t("empty history still loads target", E(`getHist("nd_chat_r1_阿绫")`).length === 2);

// 当前历史读取失败同样中止，并走既有 rpToast。
const readHist = ctx.getHist;
let confirmOnReadFailure = false;
ctx.getHist = ()=>{ throw new Error("read denied"); };
confirmHook = ()=>{ confirmOnReadFailure = true; return true; };
await E(`loadSaveSlot(${chain[0].id})`);
confirmHook = null;
ctx.getHist = readHist;
t("snapshot read failure aborts before confirmation", !confirmOnReadFailure);
t("snapshot read failure uses toast", toasts.some(x=>x.indexOf("聊天记录读取失败") >= 0 && x.indexOf("自动备份已中止") >= 0));

/* ===== 分片④: 平行世界线状态随存档恢复 + 旧档回落提示 + 写失败回滚 ===== */
const K = "nd_chat_r1_阿绫";
const EK = "nd_emotion_v1:" + K, PK = "nd_epistemic_v1:" + K, WK = "nd_worldsim_" + K;
/* 情绪主体键是 chatKey|subject，快照必须命中对话角色自己的槽。 */
store[EK + "|阿绫"] = JSON.stringify({mood:"主体情绪"});
const subjectSnap = E("currentWorldlineSnap()");
t("情绪快照保留 subject 并读取主体键", subjectSnap && subjectSnap.emotionSubject === "阿绫" && subjectSnap.emotion.mood === "主体情绪");
store[EK] = JSON.stringify({mood:"无主体槽"});
const subjectRestore = E("restoreWorldlineSnap({v:1, emotionSubject:'阿绫', emotion:{mood:'恢复主体槽'}})");
t("情绪恢复写回 subject 专属键并保留无主体键", subjectRestore.ok && JSON.parse(store[EK + "|阿绫"]).mood === "恢复主体槽" && JSON.parse(store[EK]).mood === "无主体槽");
delete store[EK + "|阿绫"];
const setWl = (emo, epi, ws, bond, life)=>{
  store[EK] = JSON.stringify(emo);
  store[EK + "|阿绫"] = JSON.stringify(emo);
  store[PK] = JSON.stringify(epi);
  store[WK] = JSON.stringify(ws);
  store["nd_bonds_v1"] = JSON.stringify({r1: bond, other: [{a:"X",b:"Y"}]});
  store["nd_lifesim_v1"] = JSON.stringify({[K]: life, other: {traces:{z:1}}});
};
const readWl = ()=>({
  emo: JSON.parse(store[EK + "|阿绫"] || store[EK] || "null"), epi: JSON.parse(store[PK] || "null"),
  ws: JSON.parse(store[WK] || "null"), bonds: JSON.parse(store["nd_bonds_v1"] || "null"),
  life: JSON.parse(store["nd_lifesim_v1"] || "null")
});

E(`saveHist("${K}", [{role:"user",content:"存档线消息"}])`);
setWl({mood:"旧情绪"}, {entries:[{fact:"旧认知"}]}, {day:1}, [{text:"旧羁绊"}], {traces:{阿绫:{text:"旧扑空"}}});
ctx.uiPrompt = async ()=>"含世界线存档";
await E("newSaveSlot()");
const wlSlot = E("getSaves()").find(x=>x.name === "含世界线存档");
t("新存档含五键世界线快照(v:1)", !!(wlSlot && wlSlot.single && wlSlot.single.wl
  && wlSlot.single.wl.v === 1 && wlSlot.single.wl.emotion.mood === "旧情绪"
  && wlSlot.single.wl.epistemic.entries[0].fact === "旧认知"
  && wlSlot.single.wl.worldsim.day === 1
  && wlSlot.single.wl.bonds[0].text === "旧羁绊"
  && wlSlot.single.wl.lifesim.traces["阿绫"].text === "旧扑空"));

/* 当前线推进到未来：读档应把五键一并拉回存档点，且保留他线槽 */
setWl({mood:"未来情绪"}, {entries:[{fact:"未来认知"}]}, {day:9}, [{text:"未来羁绊"}], {traces:{阿绫:{text:"未来扑空"}}});
E(`saveHist("${K}", [{role:"user",content:"当前未来消息"}])`);
confirmHook = ()=>true;
await E(`loadSaveSlot(${wlSlot.id})`);
confirmHook = null;
let cur = readWl();
t("读档恢复情绪/认知/世界模拟", cur.emo.mood === "旧情绪" && cur.epi.entries[0].fact === "旧认知" && cur.ws.day === 1);
t("读档恢复羁绊/生活痕迹本线槽并保留他线",
  cur.bonds.r1[0].text === "旧羁绊" && cur.bonds.other[0].a === "X"
  && cur.life[K].traces["阿绫"].text === "旧扑空" && cur.life.other.traces.z === 1);
t("读档恢复历史", E(`getHist("${K}")`)[0].content === "存档线消息");

/* 旧存档无 single.wl：保留当前五键，确认文案仿 legacyNote 明确提示 */
const savesNow = E("getSaves()");
savesNow.push({id: 777777, name: "旧世界线存档", ts: 777777, parentId: null,
  history: [{role:"user",content:"旧档消息"}],
  single: {favor: 5, relations: [], world: null, scene: "", stage: null}, plot: null});
store["nd_saves_" + K] = JSON.stringify(savesNow);
setWl({mood:"当前线情绪"}, {entries:[{fact:"当前认知"}]}, {day:5}, [{text:"当前羁绊"}], {traces:{阿绫:{text:"当前扑空"}}});
confirmText = "";
confirmHook = (msg)=>{ confirmText = msg; return true; };
await E("loadSaveSlot(777777)");
confirmHook = null;
cur = readWl();
t("旧存档缺wl保留当前五键", cur.emo.mood === "当前线情绪" && cur.ws.day === 5
  && cur.bonds.r1[0].text === "当前羁绊" && cur.life[K].traces["阿绫"].text === "当前扑空");
t("旧存档确认文案提示保留当前值", confirmText.indexOf("旧存档未包含情绪") >= 0 && confirmText.indexOf("保留当前值") >= 0);

/* 五键写入中途失败：全部回滚、历史未动、撤销自动备份、明确提示不留半状态 */
const savesNow2 = E("getSaves()");
savesNow2.push({id: 888888, name: "带世界线存档", ts: 888888, parentId: null,
  history: [{role:"user",content:"不应加载"}],
  single: {favor: 9, relations: [], world: null, scene: "", stage: null,
    wl: {v:1, emotion:{mood:"旧情绪"}, epistemic:{entries:[{fact:"旧认知"}]},
      worldsim:{day:1}, bonds:[{text:"旧羁绊"}], lifesim:{traces:{阿绫:{text:"旧扑空"}}}}}, plot: null});
store["nd_saves_" + K] = JSON.stringify(savesNow2);
const savesBeforeFail = JSON.stringify(E("getSaves()"));
const histBeforeFail = JSON.stringify(E(`getHist("${K}")`));
alerts.length = 0;
failOnKey = "nd_bonds_v1";
confirmHook = ()=>true;
await E("loadSaveSlot(888888)");
confirmHook = null;
failOnKey = null;
cur = readWl();
t("读档wl写失败五键回滚到当前值", cur.emo.mood === "当前线情绪" && cur.epi.entries[0].fact === "当前认知"
  && cur.ws.day === 5 && cur.bonds.r1[0].text === "当前羁绊" && cur.life[K].traces["阿绫"].text === "当前扑空");
t("读档wl写失败历史未动", JSON.stringify(E(`getHist("${K}")`)) === histBeforeFail);
t("读档wl写失败撤销本次自动备份", JSON.stringify(E("getSaves()")) === savesBeforeFail);
t("读档wl写失败明确提示已回滚不留半状态",
  alerts.some(x=>x.indexOf("世界线状态恢复失败") >= 0 && x.indexOf("已回滚") >= 0 && x.indexOf("未留下半状态") >= 0));

/* 任一键写失败且补偿键也拒写时，结果必须报告回滚不完整，不能假称事务成功。 */
setWl({mood:"回滚前情绪"}, {entries:[{fact:"回滚前认知"}]}, {day:5}, [{text:"回滚前羁绊"}], {traces:{阿绫:{text:"回滚前痕迹"}}});
failOnKey = "nd_bonds_v1";
failRollbackKey = EK + "|阿绫";
const partialRollback = E("restoreWorldlineSnap({v:1, emotionSubject:'阿绫', emotion:{mood:'目标'}, epistemic:{entries:[]}, worldsim:{day:1}, bonds:[{text:'目标'}], lifesim:null})");
failOnKey = null; failRollbackKey = null; rollbackFailArmed = false;
t("多键写入补偿失败明确标记半状态", partialRollback && partialRollback.ok === false && partialRollback.rollbackComplete === false);

/* 世界线对比卡（纯规则）：分叉点/消息条数差/好感差/关键记忆差异 */
ctx.__s = {id: 999999, name: "对比样本", history: [
  {role:"user",content:"共同第一条"},{role:"assistant",content:"旧分支回答"}],
  single: {favor: 30}, mem: {short: [{pin:true, fact:"旧约定"}]}};
ctx.__curH = [{role:"user",content:"共同第一条"},{role:"assistant",content:"当前分支回答"},{role:"user",content:"多出来一条"}];
ctx.__curMem = {short: [{pin:true, fact:"新约定"}]};
const d = E("worldlineDiff(__s, __curH, 60, __curMem)");
t("对比卡分叉点摘要", d.fork.diverged && d.fork.index === 1
  && d.fork.saveMsg.indexOf("旧分支回答") >= 0 && d.fork.curMsg.indexOf("当前分支回答") >= 0);
t("对比卡消息条数差", d.count.save === 2 && d.count.cur === 3 && d.count.diff === 1);
t("对比卡好感差", d.favor.save === 30 && d.favor.cur === 60 && d.favor.diff === 30);
t("对比卡关键记忆差异", d.mem.onlySave.indexOf("旧约定") >= 0 && d.mem.onlyCur.indexOf("新约定") >= 0);
const cardHtml = E("worldlineCardHtml(__s, worldlineDiff(__s, __curH, 60, __curMem))");
t("对比卡渲染包含四项", ["分叉点", "消息条数", "好感", "关键记忆差异"].every(x=>cardHtml.indexOf(x) >= 0));
t("存档列表有对比当前线入口", /onclick="worldlineCompare\(/.test(src) && /对比当前线/.test(src));
alerts.length = 0;
const cmpSaves = E("getSaves()");
cmpSaves.push({id: 999999, name: "对比样本", ts: 1, parentId: null, history: ctx.__s.history,
  single: ctx.__s.single, mem: ctx.__s.mem, plot: null});
store["nd_saves_" + K] = JSON.stringify(cmpSaves);
ctx.getHist = ()=>ctx.__curH;
await E("worldlineCompare(999999)");
ctx.getHist = (k)=> histDB[k] ? JSON.parse(JSON.stringify(histDB[k])) : [];
t("worldlineCompare 打开对比卡", alerts.some(x=>x.indexOf("世界线对比") >= 0 && x.indexOf("分叉点") >= 0));

/* ===== 打磨#1: savesStoreSet 吞写错 → P2-14 失败提示全是死代码 =====
 * 旧代码: localStorage.setItem 抛错被 savesStoreSet 内部 catch 吞掉,
 * rename/del/newSaveSlot 外层的 quota 分支永远走不到, 用户以为存了其实没存;
 * app_character.chatWithOpening 还依赖它抛错来"备份失败=中止", 被吞后直接清史。 */
ctx.isQuotaErr = (e)=> !!(e && /quota|denied/.test(String((e && e.message) || e)));
ctx.rpToastOnce = (msg)=>toasts.push("[once]" + msg);
E(`saveHist("${K}", [{role:"user",content:"写失败样本"}])`);
store["nd_saves_" + K] = JSON.stringify([{id: 41001, name: "写失败样本", ts: 41001, parentId: null,
  history: [{role:"user",content:"x"}], mem: null, plot: null}]);
store["nd_branchsrc"] = JSON.stringify({[K]: 41001});
toasts.length = 0; alerts.length = 0;
const bsBefore = store["nd_branchsrc"];
denySaveWrites = true;
ctx.uiPrompt = async ()=>"写失败新建";
await E("newSaveSlot()");
t("#1 新建存档写失败必须 uiMessage 提示", alerts.some(x=>x.indexOf("存档失败") >= 0));
t("#1 新建存档写失败不更新分支源", (store["nd_branchsrc"] || "") === bsBefore);
denySaveWrites = false;
/* 重开 rename/del 的失败提示: 恢复一条存档并再次禁写 */
store["nd_saves_" + K] = JSON.stringify([{id: 41002, name: "改名目标", ts: 41002, parentId: null,
  history: [{role:"user",content:"y"}], mem: null, plot: null}]);
toasts.length = 0;
denySaveWrites = true;
ctx.uiPrompt = async ()=>"改名应失败";
await E("renameSaveSlot(41002)");
t("#1 改名写失败必须提示(旧: 静默假成功)", toasts.some(x=>x.indexOf("存档名未保存") >= 0 || x.indexOf("存档名保存失败") >= 0));
alerts.length = 0; toasts.length = 0;
await E("delSaveSlot(41002)");
t("#1 删除写失败必须提示(旧: 静默假成功)", toasts.some(x=>x.indexOf("存档未删除") >= 0 || x.indexOf("存档删除失败") >= 0));
t("#1 删除写失败后存档仍在", (JSON.parse(store["nd_saves_" + K] || "[]")).some(x=>x.id === 41002));
denySaveWrites = false;
/* 恢复正常后 rename 成功且不弹错 */
toasts.length = 0; alerts.length = 0;
await E("renameSaveSlot(41002)");
t("#1 写通后改名成功且不误报", (JSON.parse(store["nd_saves_" + K])).find(x=>x.id === 41002).name === "改名应失败" && alerts.length === 0 && !toasts.some(x=>x.indexOf("未保存") >= 0));

/* 语义约定: LS 写失败必须抛出, 且不得把未落盘的值写进 RP_STORE 镜像缓存
 * (否则 savesStoreGet 读到幻影新值, 读回校验形同虚设) */
t("#1 LS写失败招出且不污染镜像缓存", (function(){
  let threw = false, cacheTouched = false;
  ctx.RP_STORE = { getSync: ()=>null, cacheSet: ()=>{ cacheTouched = true; }, syncBig: ()=>{ cacheTouched = true; } };
  denySaveWrites = true;
  try{ E('savesStoreSet("nd_saves_mirror_test", "v")'); }catch(e){ threw = true; }
  denySaveWrites = false;
  delete ctx.RP_STORE;
  return threw && !cacheTouched;
})());

/* ===== 打磨#2: loadSaveSlot 读档前备份 id 无碰撞检查 =====
 * newSaveSlot/rewindMsg 都有 while 递增防同 id，但 loadSaveSlot 的 snapshotId
 * 与 newChatSameRole 的 slot.id 直接 Date.now()。同 id 后果: delSaveSlot 的
 * filter(x.id!=id) 一删俩（误删用户存档），saveTree byId 互遮、find 拿错档。 */
store["nd_saves_" + K] = JSON.stringify([
  {id: 42001, name: "撞id占位", ts: 42001, parentId: null, history: [{role:"user",content:"占位"}], mem: null, plot: null},
  {id: 42002, name: "要加载的", ts: 42002, parentId: null, history: [{role:"user",content:"加载我"}], mem: null, plot: null}
]);
E(`saveHist("${K}", [{role:"user",content:"当前进度"}])`);
E("Date.now = ()=>42001");
confirmHook = ()=>true;
await E("loadSaveSlot(42002)");
confirmHook = null;
const ids2 = E("getSaves()").map(x=>String(x.id));
t("#2 读档前自动备份 id 不与既有存档碰撞(旧: 同id副本)", new Set(ids2).size === ids2.length);
t("#2 加载内容正确", E(`getHist("${K}")`)[0].content === "加载我");
/* 护栏: id 唯一后, 按 id 删除不误伤其它存档 */
await E("delSaveSlot(42001)");
t("#2 按 id 删除不误伤同序列其它存档", E("getSaves()").length === 2 && E("getSaves()").every(x=>String(x.id)!=="42001"));
E("var __now2 = 1000000; Date.now = ()=>__now2 += 1000;");

/* ===== 打磨#3: B7 裁剪不得误删被加载的档/当前分支源 =====
 * 旧代码 savesPrune 只保护 keepId(新档),注释声称"当前分支源由 setBranchSrc
 * 另行保护"却从未实现:读档时备份 push 后裁最旧,被加载的档(常是最旧一条)
 * 直接从故事树消失;新建存档同理把正踩的分支源裁掉→新档 parentId 悬空。 */
let __bmax = 999;
const _pts = (x)=> (x && typeof x.ts === "number" && isFinite(x.ts)) ? x.ts : 0;
ctx.RP_LIMITS = {
  savesMax: ()=>__bmax,
  /* 镜像 www/rp/limits.js pruneSaves 同口径:按(ts,id)从旧到新删,keepIds 豁免 */
  pruneSaves: (arr, max, keepIds)=>{
    const out = {pruned:0, removed:[], kept:arr.length};
    const cap = (typeof max === "number" && max > 0) ? Math.floor(max) : __bmax;
    if(arr.length <= cap) return out;
    const keep = new Set((keepIds||[]).filter(x=>x!=null).map(String));
    const order = arr.map((x,i)=>i).sort((a,b)=>(_pts(arr[a])-_pts(arr[b]))
      || ((Number(arr[a] && arr[a].id)||0)-(Number(arr[b] && arr[b].id)||0)));
    let total = arr.length; const drop = [];
    for(const i of order){ if(total <= cap) break; const it = arr[i];
      if(!it || keep.has(String(it.id))) continue; drop.push(i); total--; }
    drop.sort((a,b)=>b-a).forEach(i=>{ out.removed.push(arr[i].id); arr.splice(i,1); });
    out.pruned = out.removed.length; out.kept = arr.length;
    return out;
  }
};
const fullKey = 'nd_saves_' + K;
const fullRaw = JSON.stringify([{id:1}, {...wlSlot,id:2}], null, 1);
const fullBranch = JSON.stringify({[K]:2});
__bmax = 2;
for(const accept of [false,true]){
  for(const fault of ['none','quota','silent']){
    const label = (accept ? '读档世界线失败' : '取消加载') + '/' + fault;
    store[fullKey] = fullRaw;
    store.nd_branchsrc = fullBranch;
    E(`saveHist("${K}", [{role:"user",content:"旧进度"}])`);
    const beforeHist = JSON.stringify(E(`getHist("${K}")`));
    const write = localStorage.setItem;
    alerts.length = toasts.length = 0;
    confirmHook = ()=>{
      t(label+' 确认前已发生裁剪', !JSON.parse(store[fullKey]).some(x=>x.id===1));
      localStorage.setItem = (key,v)=>{
        if(key===fullKey && fault==='quota') throw new Error('rollback quota');
        if(key===fullKey && fault==='silent') return;
        write(key,v);
      };
      if(accept) failOnKey = 'nd_bonds_v1';
      return accept;
    };
    await E('loadSaveSlot(2)');
    localStorage.setItem = write;
    confirmHook = failOnKey = null;
    t(label+' 历史和分支源原样', JSON.stringify(E(`getHist("${K}")`))===beforeHist && store.nd_branchsrc===fullBranch);
    t(label+' 不报清理', !toasts.some(x=>x.includes('已清理')));
    if(fault==='none') t(label+' 列表逐字恢复', store[fullKey]===fullRaw);
    else t(label+' 补偿异常明确告警', alerts.some(x=>/存档列表.*失败/.test(x)) && !alerts.some(x=>/未留下半状态/.test(x)));
  }
}
__bmax = 3;
store["nd_saves_" + K] = JSON.stringify([
  {id: 43001, name: "最旧要被加载", ts: 43001, parentId: null, history: [{role:"user",content:"加载我别消失"}], mem: null, plot: null},
  {id: 43002, name: "中档", ts: 43002, parentId: null, history: [{role:"user",content:"b"}], mem: null, plot: null},
  {id: 43003, name: "当前分支源", ts: 43003, parentId: null, history: [{role:"user",content:"c"}], mem: null, plot: null}
]);
store["nd_branchsrc"] = JSON.stringify({[K]: 43003});
E(`saveHist("${K}", [{role:"user",content:"当前进度要备份"}])`);
confirmHook = ()=>true;
await E("loadSaveSlot(43001)");
confirmHook = null;
const g3 = E("getSaves()");
t("#3 被加载档不被备份裁剪误删(旧:最旧档直接消失)", g3.some(x=>String(x.id)==="43001"));
t("#3 读档后分支源不悬空(目标档仍在列表)", String(E(`getBranchSrc()["${K}"]`))==="43001" && g3.some(x=>String(x.id)==="43001"));
t('提交后报告清理一次', toasts.filter(x=>x.includes('已清理')).length===1);
t('提交保留原分支源', g3.some(x=>x.id===43003));
t("#3 裁剪仍守上限", g3.length <= 3);
/* 分支源保护:满上限新建时,当前分支源(最旧档)不得被裁,新档 parentId 不悬空 */
store["nd_saves_" + K] = JSON.stringify([
  {id: 44001, name: "分支源最旧档", ts: 44001, parentId: null, history: [{role:"user",content:"p"}], mem: null, plot: null},
  {id: 44002, name: "中档", ts: 44002, parentId: null, history: [{role:"user",content:"q"}], mem: null, plot: null},
  {id: 44003, name: "最新档", ts: 44003, parentId: null, history: [{role:"user",content:"r"}], mem: null, plot: null}
]);
store["nd_branchsrc"] = JSON.stringify({[K]: 44001});
ctx.uiPrompt = async ()=>"满上限新建";
await E("newSaveSlot()");
const g4 = E("getSaves()");
t("#3 新建存档时当前分支源不被裁(旧:只保新档)", g4.some(x=>String(x.id)==="44001"));
const nslot = g4[g4.length-1];
t("#3 新档 parentId 指向仍存在的档", !!nslot && g4.some(x=>String(x.id)===String(nslot.parentId)));
__bmax = 999;
delete ctx.RP_LIMITS;

/* ===== 打磨#4: renameSaveSlot 拿列表在弹窗之前,确认后用陈旧列表整体回写 =====
 * 弹窗挂起期间并发写者(退后台自动备份/其它入口)新增或删除的档,会被旧列表
 * 盖回:新增档消失,已删档复活。修法:确认后重读列表按 id 定位再写。 */
store["nd_saves_" + K] = JSON.stringify([{id:45001, name:"待改名", ts:45001, parentId:null, history:[{role:"user",content:"m"}], mem:null, plot:null}]);
ctx.uiPrompt = async ()=>{
  const cur = JSON.parse(store["nd_saves_"+K]);
  cur.push({id:45002, name:"弹窗期间写入的档", ts:45002, parentId:null, history:[], mem:null, plot:null});
  store["nd_saves_"+K] = JSON.stringify(cur);
  return "改好了";
};
await E("renameSaveSlot(45001)");
let g5 = JSON.parse(store["nd_saves_"+K]);
t("#4 改名不得盖掉弹窗期间新增的档(旧:陈旧列表回写吞掉)", g5.some(x=>String(x.id)==="45002"));
t("#4 改名本身生效", (g5.find(x=>String(x.id)==="45001")||{}).name === "改好了");
/* 目标在弹窗期间被删:旧代码会把已删档连同新名字复活 */
store["nd_saves_" + K] = JSON.stringify([{id:46001, name:"无关档", ts:46001, parentId:null, history:[], mem:null, plot:null}]);
ctx.uiPrompt = async ()=>{ store["nd_saves_"+K] = "[]"; return "复活尝试"; };
toasts.length = 0;
await E("renameSaveSlot(46001)");
g5 = JSON.parse(store["nd_saves_"+K]);
t("#4 目标已被并发删除时不复活旧档", g5.length === 0);
t("#4 目标已删有提示", toasts.some(x=>x.indexOf("存档已不存在") >= 0));
ctx.uiPrompt = async ()=>"测试存档";

/* ===== 打磨#6: restoreSaveTrav 吞写失败仍报成功→半状态读档 =====
 * 旧代码 try 包住蓝图+世界状态两步写,saveState 抛错被吞、返回 ok:true,
 * loadSaveSlot 继续覆盖聊天记录:蓝图已回退而世界状态留在未来,用户被告知成功。 */
const prWrites = [], wsWrites = [];
let wsFail = false, prRollbackFail = false;
ctx.RP_PLOTRUN = {
  load: (id)=>({id: id, node: "未来节点"}),
  save: (p)=>{ prWrites.push(JSON.stringify(p)); if(prRollbackFail && prWrites.length > 1) throw new Error("plotrun rollback quota"); },
  reset: ()=>{ prWrites.push("RESET"); },
};
ctx.RP_TRAVERSE = {
  get: ()=>({plotrunId: "pr1"}),
  getState: ()=>({day: 9, inv: "未来背包"}),
  saveState: (id, st)=>{ if(wsFail) throw new Error("quota"); wsWrites.push(JSON.stringify(st)); },
  defaultState: ()=>({day: 1}),
};
const travModeSave = {trav: {plotrunId: "pr1", plotrun: {id: "pr1", node: "存档节点"}, ws: {day: 2}}};
const CHAT0 = {mode: ctx.CHAT.mode, runId: ctx.CHAT.runId, name: ctx.CHAT.name};
ctx.CHAT.mode = "traverse"; ctx.CHAT.travId = "t1";
prWrites.length = 0; wsWrites.length = 0; wsFail = false;
let r6 = E("restoreSaveTrav(" + JSON.stringify(travModeSave) + ")");
t("#6 两步都成功时 ok:true 且各写一次", r6.ok === true && prWrites.length === 1 && wsWrites.length === 1);
prWrites.length = 0; wsWrites.length = 0; wsFail = true;
r6 = E("restoreSaveTrav(" + JSON.stringify(travModeSave) + ")");
t("#6 世界状态写失败必须报 ok:false(旧:吞错报成功)", r6.ok === false);
t("#6 已写的蓝图必须按原值回滚", prWrites.length === 2 && JSON.parse(prWrites[1]).node === "未来节点");
/* 蓝图成功写入后世界状态失败：前置世界线五键也必须回滚。 */
const travEK = "nd_emotion_v1:" + K;
store[travEK] = JSON.stringify({mood:"穿越当前情绪"});
ctx.RP_TRAVERSE.saveState = ()=>{ throw new Error("world state quota"); };
const r6b = E("restoreSaveTrav(" + JSON.stringify({trav:{plotrunId:"pr1", plotrun:{id:"pr1",node:"目标"}, ws:{day:2}, wl:{v:1,emotion:{mood:"存档情绪"}}}}) + ")");
t("#6 后段失败回滚前置世界线五键", r6b.ok === false && JSON.parse(store[travEK]).mood === "穿越当前情绪");
prWrites.length = 0; wsFail = true; prRollbackFail = true;
const r6c = E("restoreSaveTrav(" + JSON.stringify({trav:{plotrunId:"pr1", plotrun:{id:"pr1",node:"目标"}, ws:{day:2}, wl:{v:1,emotion:{mood:"存档情绪"}}}}) + ")");
t("#6 蓝图/世界状态补偿失败如实报告半状态", r6c.ok === false && r6c.rollbackComplete === false && r6c.rollbackErrors.includes("plotrun") && r6c.rollbackErrors.includes("travws"));
prRollbackFail = false; wsFail = false;
ctx.CHAT.mode = CHAT0.mode; ctx.CHAT.travId = undefined;
delete ctx.RP_PLOTRUN; delete ctx.RP_TRAVERSE;

/* ===== 打磨#7: 取消加载仍遗留「读档前自动备份」幽灵存档 =====
 * 历史非空时备份先于确认弹窗写入(防确认期间进程被杀丢进度,既有测试
 * snapshot written before confirmation 锁死该顺序)。但旧代码点「取消」直接
 * return——备份永久留在列表:每取消一次多一条幽灵档,占 B7 上限把真实旧档
 * 挤掉(数据丢失)、故事树被污染。修法:取消时撤销本次备份(best effort)。 */
store["nd_saves_"+K] = JSON.stringify([
  {id:47001,name:"真档A",ts:47001,parentId:null,history:[{role:"user",content:"a"}],mem:null,plot:null},
  {id:47002,name:"真档B",ts:47002,parentId:null,history:[{role:"user",content:"b"}],mem:null,plot:null}]);
store["nd_branchsrc"] = JSON.stringify({[K]:47002});
E(`saveHist("${K}", [{role:"user",content:"当前进度"}])`);
const histBefore7 = JSON.stringify(E(`getHist("${K}")`));
confirmHook = ()=>false; /* 用户在加载确认点取消 */
await E("loadSaveSlot(47001)");
confirmHook = null;
const g7 = E("getSaves()");
t("#7 取消加载不留自动备份幽灵档(旧:多出一条)", g7.length === 2 && !g7.some(x=>String(x.name).indexOf("读档前自动备份") === 0));
t("#7 取消加载聊天记录不动", JSON.stringify(E(`getHist("${K}")`)) === histBefore7);
t("#7 取消加载分支源不改指向", String(E(`getBranchSrc()["${K}"]`)) === "47002");
/* 护栏:确认加载时备份仍然保留(#2/#3 口径不回归) */
store["nd_saves_"+K] = JSON.stringify([
  {id:47101,name:"目标档",ts:47101,parentId:null,history:[{role:"user",content:"加载我"}],mem:null,plot:null},
  {id:47102,name:"别的档",ts:47102,parentId:null,history:[{role:"user",content:"b"}],mem:null,plot:null}]);
E(`saveHist("${K}", [{role:"user",content:"要备份的进度"}])`);
confirmHook = ()=>true;
await E("loadSaveSlot(47101)");
confirmHook = null;
const g7b = E("getSaves()");
t("#7 确认加载仍保留自动备份(防矫枉过正)", g7b.length === 3 && !!g7b.find(x=>String(x.name).indexOf("读档前自动备份") === 0));

/* ===== 打磨#8: RP_STORE 镜像坏值遮蔽 LS 有效列表 → getSaves 空判,任意写点全清存档 =====
 * 存档大键走 warmCache 预热镜像;镜像里若是截断坏 JSON(getSync 返回非 null),
 * savesStoreGet 不回退 LS,getSaves 的 catch 静默给 []。此后任何一次
 * del/rename/newSaveSlot 都会把「[] 过滤/追加」整体写回 LS——用户全部存档被抹。 */
const goodRaw8 = JSON.stringify([{id:48001,name:"LS有效档",ts:48001,parentId:null,
  history:[{role:"user",content:"g"}],mem:null,plot:null}]);
let mirrorSet8 = [];
ctx.RP_STORE = { getSync: (k)=> k === "nd_saves_"+K ? "{\"broken\": [截断" : null,
  cacheSet: (k,v)=>mirrorSet8.push([k,v]), syncBig: (k,v)=>mirrorSet8.push(["big",k,v]) };
store["nd_saves_"+K] = goodRaw8;
const g8a = E("getSaves()");
t("#8 镜像坏值回退LS读到有效列表(旧:空数组)", g8a.length === 1 && g8a[0].id === 48001);
t("#8 回退采纳后回写修复镜像", mirrorSet8.some(x=>x[0] === "nd_saves_"+K && String(x[1]).indexOf("LS有效档") >= 0));
mirrorSet8.length = 0;
confirmHook = ()=>true;
await E("delSaveSlot(48999)"); /* 删不存在的 id: 旧代码 getSaves()=[] → 把「[]」写回 LS,全清 */
confirmHook = null;
let lsAfter8 = null;
try{ lsAfter8 = JSON.parse(store["nd_saves_"+K]); }catch(e){ lsAfter8 = null; }
t("#8 镜像损坏期间无关删除不抹掉LS有效存档(旧:写回空列表)", Array.isArray(lsAfter8) && lsAfter8.length === 1 && lsAfter8[0].id === 48001);
/* 双层皆坏:解析不出任何有效列表时,拒绝整体回写而不是抹掉现场 */
store["nd_saves_"+K] = "{\"LS也坏\"";
toasts.length = 0;
confirmHook = ()=>true;
await E("delSaveSlot(1)");
confirmHook = null;
t("#8 双层皆坏时删除中止并明确提示(旧:静默写[]毁现场)",
  store["nd_saves_"+K] === "{\"LS也坏\"" && toasts.some(x=>x.indexOf("损坏") >= 0 || x.indexOf("读取异常") >= 0));
delete ctx.RP_STORE;

/* ===== 打磨#10: LS 本无数据 + 镜像残坏值 → savesListBroken 误判,首档永远建不了的自锁死 =====
 * 场景:首次建档时 LS 写失败(quota)但 RP_STORE.cacheSet 已落幻影坏值;或 LS 条目被
 * 其它途径清理而镜像未过期。此时 LS 无任何可丢数据(键不存在/空串),列表是「还没建」
 * 而不是「读不了」——旧 #8 闸把这种情况也拒写,用户永远无法新建第一条存档,
 * 提示又指向「清理存储空间」的死胡同(现场根本没数据可护)。 */
const brokenMirror10 = { getSync: (k)=> k === "nd_saves_"+K ? "{\"镜像残坏\"" : null,
  cacheSet: ()=>{}, syncBig: ()=>{} };
ctx.RP_STORE = brokenMirror10;
delete store["nd_saves_"+K];
toasts.length = 0;
await E("newSaveSlot()");
t("#10 LS无数据+镜像坏值时仍可建首档(旧:闸误判永远拒写)",
  Array.isArray(JSON.parse(store["nd_saves_"+K] || "null")) &&
  JSON.parse(store["nd_saves_"+K]).length === 1 &&
  !toasts.some(x=>x.indexOf("读取异常") >= 0));
/* LS 空串同样视为无数据 */
delete store["nd_saves_"+K];
store["nd_saves_"+K] = "";
toasts.length = 0;
await E("delSaveSlot(99999)"); /* 旧:拒写+异常提示;新:空列表无目标,确认后回写空不阻断 */
t("#10 LS空串不触发损坏闸", !toasts.some(x=>x.indexOf("读取异常") >= 0));
/* 负护栏:LS 有真数据(有效列表)时闸绝不误伤(#8 口径不回归) */
store["nd_saves_"+K] = JSON.stringify([{id:49001,name:"有效",ts:49001,parentId:null,history:[],mem:null,plot:null}]);
toasts.length = 0;
confirmHook = ()=>true;
await E("delSaveSlot(49001)");
confirmHook = null;
t("#10 LS有效+镜像坏:回退后正常删(闸不误伤)",
  JSON.parse(store["nd_saves_"+K]).length === 0 && !toasts.some(x=>x.indexOf("读取异常") >= 0));
delete ctx.RP_STORE;

/* 删除确认后的快照才是写入依据。直接改 store 模拟弹窗期间外部更新。 */
{
  const key = "nd_saves_" + K, original = '[ {"id":1}, {"id":2} ]';
  const {getItem, setItem} = localStorage;
  for(const [scenario, raw] of [
    ["读失败", original], ["截断", '[{"id":1}'], ["非列表", '{}'],
    ["缺少编号", '[{"id":1},{}]'], ["目标消失", '[ {"id":2} ]'],
    ["新增", '[{"id":1},{"id":2},{"id":3}]']
  ]){
    store[key] = original;
    const branch = store.nd_branchsrc = JSON.stringify({[K]:1});
    let reads = 0, writes = 0;
    toasts.length = 0;
    localStorage.setItem = (k,v)=>{ if(k === key) writes++; setItem(k,v); };
    confirmHook = ()=>{
      store[key] = raw;
      localStorage.getItem = k=>{
        if(k === key){
          reads++;
          if(scenario === "读失败") throw new Error("read");
        }
        return getItem(k);
      };
      return true;
    };
    try{ await E("delSaveSlot(1)"); }
    finally{ Object.assign(localStorage, {getItem, setItem}); confirmHook = null; }
    t(`删除确认后${scenario}: 只读一次`, reads === 1);
    if(scenario === "新增"){
      t("删除保留弹窗期间新增档和原有档", writes === 1 && store[key] === '[{"id":2},{"id":3}]');
      t("删除成功清理分支源", JSON.parse(store.nd_branchsrc)[K] == null);
    }else{
      t(`${scenario}: 列表零写入`, writes === 0);
      t(`${scenario}: 原串逐字不变`, store[key] === raw);
      t(`${scenario}: 分支源不变`, store.nd_branchsrc === branch);
      t(`${scenario}: 提示中止`, toasts.some(x=>x.includes("中止")));
    }
  }
}

/* ===== 打磨#5: newChatSameRole 清记忆不清世界线五键——新开局带旧线情绪 =====
 * 开新聊天清历史+清 RP_MEM,但情绪/认知图/世界模拟/羁绊簿/生活痕迹仍留在同一
 * chatHistKey 下——新开场白配旧线情绪(分片④「串味」同源病,读档侧已修,开新聊侧漏)。
 * 修法:备份落盘后用空快照清本线五槽(restoreWorldlineSnap 自带回滚);
 * 清失败则撤销本次备份并中止,聊天记录/记忆原样。 */
store["nd_saves_"+K] = "[]";
delete store["nd_branchsrc"];
E(`saveHist("${K}", [{role:"user",content:"旧线进度"}])`);
setWl({mood:"旧线情绪"}, {entries:[{fact:"旧线认知"}]}, {day:7}, [{text:"旧线羁绊"}], {traces:{阿绫:"旧线痕迹"}});
ctx.confirmCheck2 = async ()=>[false,false];
toasts.length = 0; alerts.length = 0;
await E("newChatSameRole()");
let cur5 = readWl();
t("#5 开新聊天清空本线世界线五键(旧:带旧线情绪开局)",
  cur5.emo === null && cur5.epi === null && cur5.ws === null);
t("#5 开新聊天只清本线槽,保留他线羁绊/痕迹",
  cur5.bonds && cur5.bonds.r1 === undefined && cur5.bonds.other[0].a === "X"
  && cur5.life && cur5.life[K] === undefined && cur5.life.other.traces.z === 1);
t("#5 成功路径仍清历史并落自动备份(护栏)",
  E(`getHist("${K}")`).length === 0 && E("getSaves()").some(x=>String(x.name).indexOf("自动备份") === 0));
/* 五键重置中途写失败(羁绊键拒写):撤销本次备份、中止开新聊,聊天记录与五键原样 */
store["nd_saves_"+K] = "[]";
E(`saveHist("${K}", [{role:"user",content:"别动我的进度"}])`);
setWl({mood:"旧线情绪"}, {entries:[{fact:"旧线认知"}]}, {day:7}, [{text:"旧线羁绊"}], {traces:{阿绫:"旧线痕迹"}});
const savesBefore5 = store["nd_saves_"+K];
alerts.length = 0;
failOnKey = "nd_bonds_v1";
await E("newChatSameRole()");
failOnKey = null;
cur5 = readWl();
const h5 = E(`getHist("${K}")`);
t("#5 五键重置失败中止开新聊:历史与五键原样(旧:根本没有重置,历史被清)",
  h5.length === 1 && h5[0].content === "别动我的进度"
  && (cur5.emo||{}).mood === "旧线情绪" && ((cur5.epi||{}).entries||[{}])[0].fact === "旧线认知" && (cur5.ws||{}).day === 7
  && ((cur5.bonds||{}).r1||[{}])[0].text === "旧线羁绊" && !!((cur5.life||{})[K]||{}).traces
  && ((cur5.life||{})[K]||{traces:{}}).traces["阿绫"] !== undefined);
t("#5 五键重置失败撤销幽灵备份并提示",
  JSON.stringify(E("getSaves()")) === savesBefore5
  && alerts.some(x=>x.indexOf("开新聊天失败") >= 0 && x.indexOf("未清空") >= 0));

/* ===== 打磨#11: restoreSingleSnap 字段写异常炸掉整个读档(未处理 rejection + 半状态) =====
 * 好感/关系/场景/舞台的 set 全部裸调用;任一改状态字段抛错(存储配额),异常冒出
 * restoreSingleSnap → loadSaveSlot 不 catch → async reject:世界线五键已恢复为存档值,
 * 聊天记录却留在旧线,用户既看不到报错也等不到结果。修法:逐字段 try 收集失败项,
 * 其余照常恢复,读档完成后如实提示哪些字段保留当前值。 */
store["nd_saves_"+K] = JSON.stringify([{id:51001,name:"#11目标",ts:51001,parentId:null,
  history:[{role:"user",content:"#11加载我"}],
  single:{favor:88, relations:[], world:null, scene:"", stage:null, wl:null}, mem:null, plot:null}]);
E(`saveHist("${K}", [{role:"user",content:"当前旧线"}])`);
const RW0 = ctx.RP_WIRING;
ctx.RP_WIRING = {favorOf: ()=>0, setFavor: ()=>{ throw new Error("quota"); }};
let rejected11 = false;
toasts.length = 0; alerts.length = 0;
confirmHook = ()=>true;
try{ await E("loadSaveSlot(51001)"); }catch(e){ rejected11 = true; }
confirmHook = null;
ctx.RP_WIRING = RW0;
t("#11 单字段恢复失败不再炸掉读档(旧:reject 半途而废)", !rejected11);
t("#11 字段失败后聊天记录仍完成加载", (function(){ const h=E(`getHist("${K}")`); return h.length===1 && h[0].content==="#11加载我"; })());
t("#11 明确提示哪个字段保留当前值", toasts.some(x=>x.indexOf("好感") >= 0 && x.indexOf("保留当前") >= 0));

console.log(`\nsaves: ${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
}
main().catch(e=>{ console.error(e); process.exit(1); });
