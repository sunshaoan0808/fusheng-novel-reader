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
const localStorage = {
  getItem: (k)=> (k in store ? store[k] : null),
  setItem: (k, v)=>{
    if(denySaveWrites && k.indexOf("nd_saves_") === 0) throw new Error("storage denied");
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
  RP_MEM: {get: ()=>"MEMSTATE", save: ()=>{}},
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
  "savesKey","savesStoreGet","savesStoreSet","getSaves","getBranchSrc","setBranchSrc","newSaveSlot","loadSaveSlot","delSaveSlot","renameSaveSlot"])
  vm.runInContext(extract(src, f), ctx);
// window.X 赋值需要挂到 ctx.window
ctx.window = ctx;
vm.runInContext("window.newSaveSlot = newSaveSlot; window.loadSaveSlot = loadSaveSlot; window.delSaveSlot = delSaveSlot; window.renameSaveSlot = renameSaveSlot;", ctx);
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

console.log(`\nsaves: ${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
}
main().catch(e=>{ console.error(e); process.exit(1); });
