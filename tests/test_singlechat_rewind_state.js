/* 单聊审计 P1-9 回归：回溯只截历史，不回收记忆/好感/动态关系，角色会「记得未来」。
 * 修复：发送前按当前最后一条 AI 消息落状态快照（记忆/好感/动态关系），
 *       回溯时恢复到该节点，并裁掉快照之后的记录；无快照时明确提示用户。
 * 红：旧 rewindMsg 只 saveHist，记忆/好感/关系原地不动。
 */
const fs = require("fs"), vm = require("vm");
const WWW = fs.existsSync("assets/www") ? "assets/www" : "www";
const src = fs.readFileSync(WWW + "/js/app_saves.js", "utf8");

function extract(name){
  const pats = [
    "function\\s+" + name + "\\s*\\(",
    "(?:let|const|var)\\s+" + name + "\\s*=\\s*function\\s*\\(",
    name + "\\s*=\\s*\\([^)]*\\)\\s*=>",
    "window\\." + name + "\\s*=\\s*\\([^)]*\\)\\s*=>",
    name + "\\s*=\\s*async\\s*\\([^)]*\\)\\s*=>",
    "window\\." + name + "\\s*=\\s*async\\s*\\([^)]*\\)\\s*=>",
  ];
  for(const p of pats){
    const m = src.match(new RegExp(p));
    if(!m) continue;
    const j = src.indexOf("{", m.index);
    let depth = 0;
    for(let k = j; k < src.length; k++){
      if(src[k] === "{") depth++;
      else if(src[k] === "}"){ depth--; if(!depth) return src.slice(m.index, k + 1); }
    }
  }
  throw new Error("not found: " + name);
}

const clone = (v) => v == null ? v : JSON.parse(JSON.stringify(v));
const store = {};
const localStorage = {
  getItem: k => (k in store ? store[k] : null),
  setItem: (k, v) => { if(failOnKey && k === failOnKey) throw new Error("quota"); store[k] = String(v); },
  removeItem: k => { delete store[k]; },
};
const histDB = {};
const state = {mem: null, favor: 0, rels: []};
let failOnKey = null; /* 分片④: 精确注入某个键写失败，验回滚不留半状态 */
const toasts = [];
const ctx = {
  console, localStorage, JSON, Date, Math, Object, Array, String, Number, RegExp,
  CHAT: {mode: "single", runId: "r1", name: "阿绫"},
  chatHistKey: () => "nd_chat_r1_阿绫",
  getHist: k => clone(histDB[k] || []),
  saveHist: (k, h) => { histDB[k] = clone(h); },
  RP_MEM: {
    get: () => clone(state.mem),
    save: (r, n, s) => { state.mem = clone(s); },
    clear: () => { state.mem = null; },
  },
  RP_WIRING: {
    favorOf: () => state.favor,
    setFavor: (r, n, v) => { state.favor = v; },
  },
  AGENT_RELATIONS: {
    getDyn: () => clone(state.rels),
    setDyn: (r, n, v) => { state.rels = clone(v); },
  },
  getPlot: () => null,
  savePlot: () => {},
  uiConfirm: async () => true,
  rpToast: (m) => toasts.push(String(m)),
  uiMessage: (t, b) => toasts.push(String(t) + " " + String(b || "")),
  esc: x => String(x == null ? "" : x),
  renderChat: () => {},
  achvUnlock: () => {},
  BRANCH_KEY: "nd_branchsrc",
};
ctx.window = ctx;
vm.createContext(ctx);
vm.runInContext("var REWIND_MAX = 20, REWIND_DAYS = 7;", ctx);
for(const f of ["savesKey", "savesStoreGet", "savesStoreSet", "getSaves", "readSavesForUpdate", "undoSaveSnapshot", "notifySavesPruned", "getBranchSrc",
  "setBranchSrc", "rewindCheck", "snapRewindIdx", "stateJournalKey", "stateJournalRead",
  "stateJournalWrite", "cloneState","cloneSnap","currentSingleSnap", "captureStateSnapshot", "restoreStateForRewind",
  "wlHas", "lsTextRaw", "lsParseRaw", "lsWriteRaw", "wlSlotRead",
  "currentWorldlineSnap", "restoreWorldlineSnap", "wlSnippet", "wlWho", "wlMsgBrief"])
  vm.runInContext(extract(f), ctx);
vm.runInContext(extract("rewindMsg"), ctx);

let pass = 0, fail = 0;
const t = (n, c) => { c ? pass++ : (fail++, console.log("FAIL:", n)); };

(async () => {
  const k = "nd_chat_r1_阿绫";
  const now = Date.now();
  const h = [
    {mid: "u1", role: "user", content: "第1条", ts: now - 9000},
    {mid: "a1", role: "assistant", content: "第1答", ts: now - 8000},
    {mid: "u2", role: "user", content: "第2条", ts: now - 7000},
    {mid: "a2", role: "assistant", content: "第2答", ts: now - 6000},
    {mid: "u3", role: "user", content: "第3条", ts: now - 5000},
    {mid: "a3", role: "assistant", content: "第3答", ts: now - 4000},
  ];
  histDB[k] = clone(h);

  /* 分片④: 情绪/认知图/世界模拟/羁绊/生活痕迹五键也进锚点快照 */
  const EK = "nd_emotion_v1:" + k, PK = "nd_epistemic_v1:" + k, WK = "nd_worldsim_" + k;
  store[EK] = JSON.stringify({mood: "旧情绪"});
  store[PK] = JSON.stringify({entries: [{id: "e1", fact: "旧认知"}]});
  store[WK] = JSON.stringify({day: 1});
  store["nd_bonds_v1"] = JSON.stringify({r1: [{a: "阿绫", b: "你", kind: "救命", text: "旧羁绊"}], other: [{a: "X", b: "Y"}]});
  store["nd_lifesim_v1"] = JSON.stringify({[k]: {traces: {阿绫: {text: "旧扑空"}}}, other: {traces: {}}});

  /* 在 a1 结算后落快照（真实流程: 下一轮发送前捕获） */
  state.mem = {mood: {state: "回溯前心境"}, short: [], long: "回溯前的稳定事实"};
  state.favor = 10;
  state.rels = [{a: "阿绫", b: "林舟", summary: "旧关系", updated: 1}];
  ctx.__h = clone(h.slice(0, 2));
  const captured = vm.runInContext("captureStateSnapshot(__h)", ctx);
  t("发送前快照已写入", captured === true && vm.runInContext("stateJournalRead().length", ctx) === 1);
  const j0 = vm.runInContext("stateJournalRead()", ctx)[0];
  t("锚点快照含五键世界线状态(v:1)", !!(j0 && j0.wl && j0.wl.v === 1
    && j0.wl.emotion && j0.wl.emotion.mood === "旧情绪"
    && j0.wl.epistemic && j0.wl.epistemic.entries[0].fact === "旧认知"
    && j0.wl.worldsim && j0.wl.worldsim.day === 1
    && j0.wl.bonds && j0.wl.bonds[0].text === "旧羁绊"
    && j0.wl.lifesim && j0.wl.lifesim.traces["阿绫"].text === "旧扑空"));

  /* 之后剧情推进到未来状态（另一条线把五键也改了） */
  store[EK] = JSON.stringify({mood: "未来情绪"});
  store[PK] = JSON.stringify({entries: [{id: "e2", fact: "未来认知"}]});
  store[WK] = JSON.stringify({day: 9});
  store["nd_bonds_v1"] = JSON.stringify({r1: [{a: "阿绫", b: "你", kind: "结义", text: "未来羁绊"}], other: [{a: "X", b: "Y"}], keep: 1});
  store["nd_lifesim_v1"] = JSON.stringify({[k]: {traces: {阿绫: {text: "未来扑空"}}}, other: {traces: {z: 1}}});
  /* 之后剧情推进到未来状态 */
  state.mem = {mood: {state: "回溯前未来心境"}, short: [], long: "回溯前未来事实"};
  state.favor = 80;
  state.rels = [{a: "阿绫", b: "林舟", summary: "之后的关系", updated: 2}];

  await vm.runInContext("rewindMsg(3)", ctx);

  t("历史回溯到 user idx 2", (histDB[k] || []).length === 3 &&
    histDB[k][2].content === "第2条");
  t("记忆恢复到该节点快照", state.mem && state.mem.long === "回溯前的稳定事实");
  t("心境恢复到该节点快照", state.mem && state.mem.mood && state.mem.mood.state === "回溯前心境");
  t("好感回退到 10", state.favor === 10);
  t("动态关系回退到旧关系",
    Array.isArray(state.rels) && state.rels.length === 1 && state.rels[0].summary === "旧关系");
  t("回溯提示明确说明已回退",
    toasts.some(m => /已回退/.test(m) && /记忆/.test(m) && /好感/.test(m)));
  /* 分片④: 回溯一并恢复情绪/认知图/世界模拟/羁绊/生活痕迹，且只动本线槽 */
  const pj = (ks)=>JSON.parse(store[ks] || "null");
  t("回溯恢复情绪", pj(EK).mood === "旧情绪");
  t("回溯恢复认知图", pj(PK).entries[0].fact === "旧认知");
  t("回溯恢复世界模拟", pj(WK).day === 1);
  t("回溯恢复羁绊本线槽且保留他线", pj("nd_bonds_v1").r1[0].text === "旧羁绊"
    && JSON.stringify(pj("nd_bonds_v1").other) === JSON.stringify([{a: "X", b: "Y"}]));
  t("回溯恢复生活痕迹本线槽且保留他线", pj("nd_lifesim_v1")[k].traces["阿绫"].text === "旧扑空"
    && pj("nd_lifesim_v1").other.traces.z === 1);
  const brSlot = (JSON.parse(store["nd_saves_" + k] || "[]").find(x=>x.name.indexOf("回溯分支") === 0));
  t("回溯分支名带分叉点摘要", !!brSlot && brSlot.name.indexOf("「第2条」") > 0);

  /* 无快照节点：不得崩溃，并明确提示未回退 */
  histDB[k] = clone(h);
  state.mem = {long: "未来"};
  state.favor = 80;
  toasts.length = 0;
  await vm.runInContext("rewindMsg(4)", ctx);
  t("无快照时历史仍可回溯", (histDB[k] || []).length === 5);
  t("无快照时提示未回退", toasts.some(m => /没有状态快照|未回退/.test(m)));

  /* 分片④: 旧锚点快照无 wl 字段 -> 保留当前五键并明确提示 */
  histDB[k] = clone(h);
  state.mem = {long: "未来"};
  state.favor = 80;
  const curEmo = JSON.stringify({mood: "当前线情绪"});
  store[EK] = curEmo;
  const jr = vm.runInContext("stateJournalRead()", ctx).filter(e=>e.mid !== "a1");
  jr.push({mid: "a1", ts: Date.now(), mem: {long: "旧记忆"}, favor: 10, relations: []});
  store["nd_statejournal_" + k] = JSON.stringify(jr);
  toasts.length = 0;
  await vm.runInContext("rewindMsg(2)", ctx);
  t("旧快照无wl不崩且保留当前状态", store[EK] === curEmo);
  t("旧快照提示保留当前值", toasts.some(m=>/旧快照未含/.test(m) && /保留当前值/.test(m)));

  /* 分片④: 五键写入中途失败 -> 已写项回滚、不留半状态、记忆/关系不回退并明确提示 */
  histDB[k] = clone(h);
  state.mem = {long: "未来"};
  state.favor = 80;
  store[EK] = JSON.stringify({mood: "当前情绪"});
  store[PK] = JSON.stringify({entries: [{fact: "当前认知"}]});
  store[WK] = JSON.stringify({day: 5});
  store["nd_bonds_v1"] = JSON.stringify({r1: [{text: "当前羁绊"}], other: [{a: "X", b: "Y"}]});
  store["nd_lifesim_v1"] = JSON.stringify({[k]: {traces: {阿绫: {text: "当前扑空"}}}, other: {traces: {}}});
  const jf = vm.runInContext("stateJournalRead()", ctx).filter(e=>e.mid !== "a1");
  jf.push({mid: "a1", ts: Date.now(), mem: {long: "旧记忆"}, favor: 10, relations: [],
    wl: {v: 1, emotion: {mood: "旧情绪"}, epistemic: {entries: [{fact: "旧认知"}]},
      worldsim: {day: 1}, bonds: [{text: "旧羁绊"}], lifesim: {traces: {阿绫: {text: "旧扑空"}}}}});
  store["nd_statejournal_" + k] = JSON.stringify(jf);
  toasts.length = 0;
  failOnKey = "nd_bonds_v1"; /* 第4个键写失败，前面三个必须回滚 */
  const histBeforeFail = JSON.stringify(histDB[k]);
  const limits = require('../www/rp/limits.js');
  ctx.RP_LIMITS = {savesMax: ()=>2, pruneSaves: (a, _, keep)=>limits.pruneSaves(a, 2, keep)};
  vm.runInContext(extract('savesPrune'), ctx);
  const savesBeforeFail = store['nd_saves_' + k] = '[{"id":1}, {"id":2}]';
  const branchBefore = store.nd_branchsrc = JSON.stringify({[k]:2});
  await vm.runInContext("rewindMsg(2)", ctx);
  failOnKey = null;
  t("wl写失败时五键全部回滚到原值",
    store[EK] === JSON.stringify({mood: "当前情绪"})
    && store[PK] === JSON.stringify({entries: [{fact: "当前认知"}]})
    && store[WK] === JSON.stringify({day: 5})
    && store["nd_bonds_v1"] === JSON.stringify({r1: [{text: "当前羁绊"}], other: [{a: "X", b: "Y"}]})
    && store["nd_lifesim_v1"] === JSON.stringify({[k]: {traces: {阿绫: {text: "当前扑空"}}}, other: {traces: {}}}));
  t("wl写失败不留半状态且历史未动", JSON.stringify(histDB[k]) === histBeforeFail);
  t("wl写失败记忆/关系不回退", state.mem.long === "未来" && state.favor === 80);
  t("wl写失败撤销分支存档不留痕",
    store['nd_saves_' + k] === savesBeforeFail);
  t('满额回溯中止分支源原样', store.nd_branchsrc === branchBefore);
  t('中止不提前报告清理', !toasts.some(m=>m.includes('已清理')));
  t("wl写失败明确提示已回滚", toasts.some(m=>/世界线状态恢复失败/.test(m) && /已回滚/.test(m) && /未留下半状态/.test(m)));

  toasts.length = 0;
  const write = localStorage.setItem;
  localStorage.setItem = (key,v)=>{
    if(key === 'nd_saves_' + k && v === savesBeforeFail) return;
    write(key,v);
  };
  failOnKey = 'nd_bonds_v1';
  await vm.runInContext('rewindMsg(2)', ctx);
  failOnKey = null;
  localStorage.setItem = write;
  t('回溯补偿丢写须告警', toasts.some(m=>m.includes('存档列表回滚失败'))
    && !toasts.some(m=>/未留下半状态|分支存档均未改动|已清理/.test(m)));
  store['nd_saves_' + k] = savesBeforeFail;
  store.nd_branchsrc = JSON.stringify({[k]:1});
  toasts.length = 0;
  await vm.runInContext('rewindMsg(2)', ctx);
  const committed = JSON.parse(store['nd_saves_' + k]);
  t('满额回溯成功保护最旧源和新分支', committed.length===2 && committed[0].id===1
    && committed[1].parentId===1 && committed[1].id===JSON.parse(store.nd_branchsrc)[k]);
  t('回溯提交后提示清理一次', toasts.filter(m=>m.includes('已清理')).length===1);

  /* 静态守卫：发送前接线 + agent_relations 导出 setDyn */
  const relSrc = fs.readFileSync(WWW + "/rp/agent_relations.js", "utf8");
  const plotSrc = fs.readFileSync(WWW + "/js/app_plotline.js", "utf8");
  t("agent_relations 导出 setDyn", /setDyn\s*:\s*setDyn/.test(relSrc));
  t("发送前接线 captureStateSnapshot",
    /captureStateSnapshot\(h\)/.test(plotSrc) && /CHAT\.mode === "single"/.test(plotSrc));

  console.log(`\nsinglechat_rewind_state: ${pass} pass, ${fail} fail`);
  process.exit(fail ? 1 : 0);
})().catch(e => { console.log("ERROR", e && e.stack || e); process.exit(1); });
