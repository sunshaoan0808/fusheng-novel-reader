/* Q3/Q4 回归: 分析输入被截断时水位只能推进到"实际完整读完"的消息；
 * 水位消息被删除后不得按旧数组索引跳过新分支首条消息。 */
const fs = require("fs"), vm = require("vm");
const WWW = fs.existsSync("assets/www") ? "assets/www" : "www";
const store = {};
const localStorage = {
  getItem: (k)=> (k in store ? store[k] : null),
  setItem: (k, v)=>{ store[k] = String(v); },
  removeItem: (k)=>{ delete store[k]; },
};
const ctx = { console, localStorage, getRpCfg: ()=>({ leanmem: true, apex: false, memCycle: 10 }) };
vm.createContext(ctx);
vm.runInContext(fs.readFileSync(WWW + "/rp/memory.js", "utf8"), ctx);
const RP_MEM = vm.runInContext("RP_MEM", ctx);

const prompts = [];
const reply = JSON.stringify({ drop: false, mood: { state: "平静", filter: "" },
  profile: [], event: [], record: ["本周期记录"] });
const callChat = async (cfg, msgs)=>{ prompts.push(msgs[0].content); return reply; };
const mkHist = (n, pre, pad)=>{
  const h = [];
  for(let i = 0; i < n; i++){
    h.push({ mid: pre + i, role: i % 2 ? "assistant" : "user",
      content: "第" + i + "条" + (pad ? pad : "") });
  }
  return h;
};
const fresh = ()=> RP_MEM.save("w", "甲", { mood: null, short: [], long: "", up_to: 0,
  up_to_msg_id: null, migrated3: true, profile3: [], event3: [], record3: [] });

let pass = 0, fail = 0;
const t = (n, c)=>{ c ? pass++ : (fail++, console.log("FAIL:", n)); };

(async ()=>{
  /* ---- Q3a: 单条 300 字后的事实必须进入请求，不能只截前 300 字 ---- */
  fresh(); prompts.length = 0;
  const h1 = mkHist(12, "m");
  h1[0].content = "开头".repeat(200) + "尾部承诺：三更北桥归还钥匙";
  const r1 = await RP_MEM.maybeAnalyze("w", "甲", h1, {}, callChat, "");
  const st1 = RP_MEM.get("w", "甲");
  t("Q3a: 分析成功", r1.analyzed === true);
  t("Q3a: 尾部承诺进入请求", prompts[0] && prompts[0].indexOf("尾部承诺：三更北桥归还钥匙") >= 0);
  t("Q3a: 未截断区间水位到末条", st1.up_to_msg_id === "m11");

  /* ---- Q3b: 总量 8000 字截断时水位不得提交到全文末尾 ---- */
  fresh(); prompts.length = 0;
  const h2 = mkHist(40, "b", "填充".repeat(100)); /* 每条约 210 字，累计超 8000 */
  h2[h2.length - 1].content += "最后伏笔蓝丝线已破解";
  const r2 = await RP_MEM.maybeAnalyze("w", "甲", h2, {}, callChat, "");
  const st2 = RP_MEM.get("w", "甲");
  t("Q3b: 分析成功", r2.analyzed === true);
  t("Q3b: 超预算末条未进入请求", prompts[0] && prompts[0].indexOf("最后伏笔蓝丝线已破解") < 0);
  t("Q3b: 水位未推进到全文末尾", st2.up_to_msg_id !== "b39");
  t("Q3b: 水位停在最后读完的消息", st2.up_to_msg_id === "b" + (st2.up_to - 1));
  t("Q3b: record 指针只覆盖实际读取区间", st2.record3.length === 1 &&
    st2.record3[0].msg_to === st2.up_to_msg_id && st2.record3[0].msg_to !== "b39");

  /* 追加消息后，被截断的尾部事实必须有机会被读到，而不是永久跳过 */
  prompts.length = 0;
  for(let i = 40; i < 50; i++) h2.push({ mid: "b" + i, role: i % 2 ? "assistant" : "user", content: "后续" + i });
  const r3 = await RP_MEM.maybeAnalyze("w", "甲", h2, {}, callChat, "");
  const st3 = RP_MEM.get("w", "甲");
  t("Q3b: 追加后继续整理", r3.analyzed === true);
  t("Q3b: 被截断事实最终进入请求", prompts[0] && prompts[0].indexOf("最后伏笔蓝丝线已破解") >= 0);
  t("Q3b: 水位最终推进", st3.up_to_msg_id === "b49");

  /* ---- Q4: 删除水位消息后不得跳过新分支首条 ---- */
  fresh(); prompts.length = 0;
  const h3 = mkHist(12, "m");
  await RP_MEM.maybeAnalyze("w", "甲", h3, {}, callChat, "");
  const st4 = RP_MEM.get("w", "甲");
  t("Q4: 首轮水位 m11", st4.up_to_msg_id === "m11");
  h3.splice(11, 1); /* 删掉水位消息 m11 */
  for(let i = 0; i < 12; i++) h3.push({ mid: "n" + i, role: i % 2 ? "assistant" : "user",
    content: "新分支事件" + i + "END" });
  prompts.length = 0;
  await RP_MEM.maybeAnalyze("w", "甲", h3, {}, callChat, "");
  const st5 = RP_MEM.get("w", "甲");
  t("Q4: 新分支首条进入分析", prompts[0] && prompts[0].indexOf("新分支事件0END") >= 0);
  t("Q4: 新分支后续也进入分析", prompts[0] && prompts[0].indexOf("新分支事件1END") >= 0);
  t("Q4: 水位推进到新分支末条", st5.up_to_msg_id === "n11");

  /* 没有 record 指针时也不得回退旧索引跳过首条 */
  fresh(); prompts.length = 0;
  const h4 = mkHist(12, "m");
  await RP_MEM.maybeAnalyze("w", "甲", h4, {}, callChat, "");
  const st6 = RP_MEM.get("w", "甲");
  st6.record3 = [];
  RP_MEM.save("w", "甲", st6);
  h4.splice(11, 1);
  for(let i = 0; i < 12; i++) h4.push({ mid: "n" + i, role: i % 2 ? "assistant" : "user",
    content: "无指针新事件" + i + "END" });
  prompts.length = 0;
  await RP_MEM.maybeAnalyze("w", "甲", h4, {}, callChat, "");
  t("Q4: 无 record 时也不跳首条", prompts[0] && prompts[0].indexOf("无指针新事件0END") >= 0);

  console.log(`qingan_watermark: ${pass} pass, ${fail} fail`);
  process.exit(fail ? 1 : 0);
})().catch(e=>{ console.error(e); process.exit(1); });
