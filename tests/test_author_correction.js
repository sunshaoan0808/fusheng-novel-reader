/* 玩家场外控场标记（设计 3.1.3 第 3 顺位 / 3.1.4）：
 * [作者更正]/[纠正设定] 开头的消息在超长裁剪时受保护，发送时补场外说明；
 * [OOC]/[作者旁注] 只补说明、不享受保护。经典组装与 ST 预设组装两条路径都验。 */
const fs = require("fs"), vm = require("vm");
const WWW = fs.existsSync("assets/www") ? "assets/www" : "www";
const assert = require("assert");

function mkEnv(){
  const store = {};
  const localStorage = {
    getItem: k => (k in store ? store[k] : null),
    setItem: (k, v) => { store[k] = String(v); },
    removeItem: k => { delete store[k]; },
    clear: () => { for (const k in store) delete store[k]; }
  };
  const ctx = { console, JSON, Math, Date, localStorage, setTimeout, Promise,
    setInterval: () => 0, clearInterval: () => {} };
  ctx.window = ctx; ctx.globalThis = ctx;
  vm.createContext(ctx);
  ["rp/lorebook.js", "rp/preset.js", "rp/memory.js", "rp/prompt.js"].forEach(f => {
    try { vm.runInContext(fs.readFileSync(WWW + "/" + f, "utf8"), ctx, { filename: f }); }catch(e){ if(!/preset/.test(f)) throw e; }
  });
  return {
    P: vm.runInContext("RP_PROMPT", ctx),
    PRESET: vm.runInContext("typeof RP_PRESET !== 'undefined' ? RP_PRESET : null", ctx)
  };
}

let pass = 0, fail = 0;
const t = (name, fn) => {
  try { fn(); pass++; console.log("ok -", name); }
  catch (e) { fail++; console.log("FAIL -", name, "\n     ", e.message); }
};
const ST = { name: "测试ST", prompts: [{ name: "角色", role: "system", marker: true, identifier: "charDescription", enabled: true },
  { name: "历史", role: "system", marker: true, identifier: "chatHistory", enabled: true }] };
const CARD = { name: "林远", fields: { core_traits: "冷静" } };
const filler = n => ("闲聊填充。" + "字".repeat(60)).repeat(n);
/* 一长串普通问答，开头附近夹一条作者更正（位于下标 2） */
function longHist(correctionAt){
  const h = [];
  for(let i = 0; i < 14; i++){
    if(i === correctionAt) h.push({ role: "user", content: "[作者更正] 林远的左眼有疤，此前写错了。" });
    h.push({ role: "user", content: "第" + i + "轮 " + filler(2) });
    h.push({ role: "assistant", content: "回" + i + " " + filler(2) });
  }
  return h;
}
const opts = { novel: "旧梦", worldbook: [], relations: [], history: longHist(1) };
const small = { maxContext: 1600, response: 400 };

t("authorNoteKind 识别更正与旁注", () => {
  const { P } = mkEnv();
  assert.strictEqual(P.authorNoteKind("[作者更正] x"), "correction");
  assert.strictEqual(P.authorNoteKind("  [纠正设定] x"), "correction");
  assert.strictEqual(P.authorNoteKind("【作者更正】x"), "correction");
  assert.strictEqual(P.authorNoteKind("[ooc] 你能不能别用文言"), "note");
  assert.strictEqual(P.authorNoteKind("[作者旁注] 下一幕下雨"), "note");
  assert.strictEqual(P.authorNoteKind("他说[作者更正]不算"), "", "标记不在开头不算");
  assert.strictEqual(P.authorNoteKind(""), "");
  assert.strictEqual(P.authorNoteKind(null), "");
});

t("经典路径：早期普通历史被裁掉时，作者更正仍在请求里", () => {
  const { P } = mkEnv();
  const b = P.buildMessages(CARD, opts, small);
  const sent = b.messages.map(m => String(m.content || "")).join("\n");
  const A = b.lastAssembly;
  assert(A.historyDrop.some(d => d.reason !== "author-correction"), "基准：确有普通历史被裁");
  assert(sent.indexOf("林远的左眼有疤") >= 0, "更正没被裁掉");
  const kept = A.historyKeep.find(k => k.reason === "author-correction");
  assert(kept && kept.index === 2, "更正标 author-correction，原因码进诊断");
  assert(A.historyDrop.every(d => d.index !== 2), "更正不在裁剪名单里");
  assert(sent.indexOf("这是场外说明，不是剧情台词") >= 0, "发送时补了场外说明");
  assert(sent.indexOf("第13轮") >= 0 && sent.indexOf("第12轮") >= 0, "其余历史仍按新到旧保留");
});

t("经典路径：同一条历史去掉更正标记后会被裁掉（保护确由标记带来）", () => {
  const { P } = mkEnv();
  const h = longHist(-1);
  h.splice(1, 0, { role: "user", content: "林远的左眼有疤，此前写错了。" });
  const b = P.buildMessages(CARD, Object.assign({}, opts, { history: h }), small);
  const sent = b.messages.map(m => String(m.content || "")).join("\n");
  assert(sent.indexOf("左眼有疤") < 0, "无标记的早期消息按普通历史被裁");
  assert(b.lastAssembly.historyDrop.some(d => d.index === 1));
});

t("经典路径：旁注不享受保护，但保留时补场外说明", () => {
  const { P } = mkEnv();
  const h = [{ role: "user", content: "第0轮 " + filler(1) }, { role: "assistant", content: "回0" },
    { role: "user", content: "[OOC] 这段写得再细一点" }, { role: "assistant", content: "回1" }];
  const b = P.buildMessages(CARD, Object.assign({}, opts, { history: h }), {});
  const sent = b.messages.map(m => String(m.content || "")).join("\n");
  assert(sent.indexOf("场外旁注：仅供叙事参考") >= 0);
  assert(!b.lastAssembly.historyKeep.some(k => k.reason === "author-correction"));
});

t("更正很大时也不被拆，且不改变原历史对象", () => {
  const { P } = mkEnv();
  const h = longHist(-1);
  h.splice(1, 0, { role: "user", content: "[纠正设定] " + filler(30) });
  const before = JSON.stringify(h);
  const b = P.buildMessages(CARD, Object.assign({}, opts, { history: h }), small);
  assert(JSON.stringify(h) === before, "入参未被改写");
  assert(b.lastAssembly.historyKeep.some(k => k.index === 1 && k.reason === "author-correction"));
});

t("ST 预设路径：更正同样受保护并补说明", () => {
  const env = mkEnv();
  if(!env.PRESET){ console.log("  (无 RP_PRESET，跳过)"); return; }
  const b = env.P.buildMessages(CARD, opts, Object.assign({}, small, { stPreset: ST }));
  const sent = b.messages.map(m => String(m.content || "")).join("\n");
  assert(b.lastAssembly && b.lastAssembly.stPreset, "走了 ST 分支");
  assert(sent.indexOf("林远的左眼有疤") >= 0, "ST 路径下更正仍在");
  assert(sent.indexOf("这是场外说明，不是剧情台词") >= 0);
});
t("ST 预设路径：普通早期历史仍被裁（保护没有变成全量保留）", () => {
  const env = mkEnv();
  if(!env.PRESET){ console.log("  (无 RP_PRESET，跳过)"); return; }
  const b = env.P.buildMessages(CARD, opts, Object.assign({}, small, { stPreset: ST }));
  const sent = b.messages.map(m => String(m.content || "")).join("\n");
  assert(sent.indexOf("第2轮") < 0, "更正之后的早期普通轮次被裁");
});

console.log(`author_correction: ${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
