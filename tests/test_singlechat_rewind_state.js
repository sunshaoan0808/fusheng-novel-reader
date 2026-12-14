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
  setItem: (k, v) => { store[k] = String(v); },
  removeItem: k => { delete store[k]; },
};
const histDB = {};
const state = {mem: null, favor: 0, rels: []};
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
for(const f of ["savesKey", "savesStoreGet", "savesStoreSet", "getSaves", "getBranchSrc",
  "setBranchSrc", "rewindCheck", "snapRewindIdx", "stateJournalKey", "stateJournalRead",
  "stateJournalWrite", "cloneState","cloneSnap","currentSingleSnap", "captureStateSnapshot", "restoreStateForRewind"])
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

  /* 在 a1 结算后落快照（真实流程: 下一轮发送前捕获） */
  state.mem = {mood: {state: "回溯前心境"}, short: [], long: "回溯前的稳定事实"};
  state.favor = 10;
  state.rels = [{a: "阿绫", b: "林舟", summary: "旧关系", updated: 1}];
  ctx.__h = clone(h.slice(0, 2));
  const captured = vm.runInContext("captureStateSnapshot(__h)", ctx);
  t("发送前快照已写入", captured === true && vm.runInContext("stateJournalRead().length", ctx) === 1);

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

  /* 无快照节点：不得崩溃，并明确提示未回退 */
  histDB[k] = clone(h);
  state.mem = {long: "未来"};
  state.favor = 80;
  toasts.length = 0;
  await vm.runInContext("rewindMsg(4)", ctx);
  t("无快照时历史仍可回溯", (histDB[k] || []).length === 5);
  t("无快照时提示未回退", toasts.some(m => /没有状态快照|未回退/.test(m)));

  /* 静态守卫：发送前接线 + agent_relations 导出 setDyn */
  const relSrc = fs.readFileSync(WWW + "/rp/agent_relations.js", "utf8");
  const plotSrc = fs.readFileSync(WWW + "/js/app_plotline.js", "utf8");
  t("agent_relations 导出 setDyn", /setDyn\s*:\s*setDyn/.test(relSrc));
  t("发送前接线 captureStateSnapshot",
    /captureStateSnapshot\(h\)/.test(plotSrc) && /CHAT\.mode === "single"/.test(plotSrc));

  console.log(`\nsinglechat_rewind_state: ${pass} pass, ${fail} fail`);
  process.exit(fail ? 1 : 0);
})().catch(e => { console.log("ERROR", e && e.stack || e); process.exit(1); });
