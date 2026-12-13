/* Q1 回归: 穿越 sendTraverse 的记忆注入必须读取 LeanMem 三库 (profile3/event3/record3),
 * 不能再只走旧 renderPrompt(short/long)。用真实 memory.js + 从 chat.js 抽出的真实
 * sendTraverse 函数体执行，捕获交给 RP_TRAVERSE.buildMessages 的 memory 文本。 */
const fs = require("fs"), vm = require("vm");
const WWW = fs.existsSync("assets/www") ? "assets/www" : "www";
const store = {};
const localStorage = {
  getItem: (k)=> (k in store ? store[k] : null),
  setItem: (k, v)=>{ store[k] = String(v); },
  removeItem: (k)=>{ delete store[k]; },
};
const ctx = { console, localStorage, getRpCfg: ()=>({leanmem: true, apex: false, memCycle: 10}) };
vm.createContext(ctx);
vm.runInContext(fs.readFileSync(WWW + "/rp/memory.js", "utf8"), ctx);
const RP_MEM = vm.runInContext("RP_MEM", ctx);

/* 从 chat.js 抽出真实 sendTraverse（不重写业务逻辑） */
const chatSrc = fs.readFileSync(WWW + "/rp/chat.js", "utf8");
function extractFn(src, name){
  const m = src.match(new RegExp("(?:async\\s+)?function\\s+" + name + "\\s*\\("));
  if(!m) throw new Error("not found: " + name);
  let j = src.indexOf("{", m.index), depth = 0;
  for(let k = j; k < src.length; k++){
    if(src[k] === "{") depth++;
    else if(src[k] === "}"){ depth--; if(!depth) return src.slice(m.index, k + 1); }
  }
  throw new Error("unclosed: " + name);
}
let capturedMemory = null;
const trav = { id: "t1", mode: "soul", worldKind: "book", worldId: "r1",
  worldName: "清安录", anchorTitle: "北桥", charName: "凌清寒" };
Object.assign(ctx, {
  RP_TRAVERSE: {
    get: (id)=> id === "t1" ? trav : null,
    travCard: ()=> null,
    buildMessages: (tv, c)=>{ capturedMemory = c.memory; return { messages: [{ role: "system", content: "" }], preview: "", stats: {} }; },
    parseWsBlock: (t)=>({ patch: null, clean: t }),
    getState: ()=>({}), saveState: ()=>{}, mergeState: (s)=> s,
  },
  RP_NET: { complete: async ()=>"夜风掠过北桥。", stream: async ()=>"夜风掠过北桥。" },
  userLore: ()=>[],
  mapHistory: (h)=>h,
  newMsg: (role, content)=>({ role: role, content: content, ts: Date.now() }),
  tagUserMsg: (m)=>m,
  RP_MEM: RP_MEM,
});
vm.createContext(ctx);
vm.runInContext(extractFn(chatSrc, "sendTraverse"), ctx);
const sendTraverse = vm.runInContext("sendTraverse", ctx);

let pass = 0, fail = 0;
const t = (n, c)=>{ c ? pass++ : (fail++, console.log("FAIL:", n)); };

(async ()=>{
  /* LeanMem 三库：short/long 为空，事实只在 profile3/event3/record3 */
  RP_MEM.save("trav", "t1", { mood: { state: "怅然", filter: "" }, short: [], long: "",
    migrated3: true,
    profile3: [{ id: 1, text: "苏清源是苏清婉的弟弟", updatedAt: 1 }],
    event3: [{ id: 1, topic: "北桥交付青铜钥匙", t_anchor: "三更",
      state: "苏清婉把青铜钥匙交给凌清寒", updatedAt: 1 },
    { id: 2, topic: "解除盟约", t_anchor: "那夜", state: "两家解除盟约", updatedAt: 2 }],
    record3: [{ id: 1, gist: "她说蓝色丝线出自北境", msg_from: "m1", msg_to: "m2" }] });

  /* 历史短于周期，不触发自动整理，确保测的是本轮记忆注入 */
  const h = [{ mid: "m1", role: "user", content: "我到了北桥。" },
    { mid: "m2", role: "assistant", content: "夜风很凉。", speaker: "世界" }];
  await sendTraverse("t1", "我去北桥赴约。", { history: h, cfg: {}, stream: false });

  t("Q1: memory 交给穿越组装", typeof capturedMemory === "string" && capturedMemory.length > 0);
  t("Q1: 三库人名召回", capturedMemory.indexOf("苏清源") >= 0);
  t("Q1: 三库事件召回", capturedMemory.indexOf("青铜钥匙") >= 0 && capturedMemory.indexOf("解除盟约") >= 0);
  t("Q1: 三库记录召回", capturedMemory.indexOf("蓝色丝线") >= 0);

  console.log(`qingan_trav_memory: ${pass} pass, ${fail} fail`);
  process.exit(fail ? 1 : 0);
})().catch(e=>{ console.error(e); process.exit(1); });
