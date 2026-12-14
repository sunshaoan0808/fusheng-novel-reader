/* 单聊审计 P1-7 回归(已由清安录 Q3 契约取代)：记忆摘要 8000 字上限。
 * 旧行为: 截断后仍把水位推进到最后一条, 未送进 prompt 的消息被永久跳过。
 * 现行契约: 从水位起按整条消息装入, 直到下一条会超 8000 字; 水位/record 指针
 *          只指向实际送入的最后一条, 剩余消息下个周期继续读, 不漏也不谎报已读。
 */
const fs = require("fs"), vm = require("vm");
const WWW = fs.existsSync("assets/www") ? "assets/www" : "www";
const store = {};
const localStorage = {
  getItem: k => (k in store ? store[k] : null),
  setItem: (k, v) => { store[k] = String(v); },
  removeItem: k => { delete store[k]; },
};
const ctx = {console, localStorage, getRpCfg: () => ({leanmem: true})};
vm.createContext(ctx);
vm.runInContext(fs.readFileSync(WWW + "/rp/memory.js", "utf8"), ctx);
const M = vm.runInContext("RP_MEM", ctx);

let pass = 0, fail = 0;
const t = (n, c) => { c ? pass++ : (fail++, console.log("FAIL:", n)); };
const midNums = s => (String(s).match(/M(\d+)-/g) || []).map(x => parseInt(x.slice(1), 10));

/* 60 条积压，每条约 300 字，带可识别前缀 M1..M60 */
function mkHist(n){
  const h = [];
  for(let i = 1; i <= n; i++){
    h.push({mid: "m" + i, role: i % 2 ? "user" : "assistant",
      content: "M" + i + "-" + "甲".repeat(297)});
  }
  return h;
}

(async () => {
  const h = mkHist(60);
  M.save("r1", "林黛玉", {mood: null, short: [], long: "", up_to: 0,
    migrated3: true, profile3: [], event3: [], record3: []});
  let captured = "";
  const reply = JSON.stringify({drop: false, mood: {state: "平静", filter: ""},
    profile: [], event: [], record: ["最新一段的要点"]});
  const call = async (cfg, msgs) => {
    captured = String(msgs[0] && msgs[0].content || "");
    return reply;
  };
  const r = await M.maybeAnalyze("r1", "林黛玉", h, {}, call, "");

  t("分析已执行", r && r.analyzed === true);
  const nums = midNums(captured);
  t("窗口从水位 m1 开始", nums[0] === 1);
  t("窗口是连续整条区间", nums.every((n, i) => i === 0 || n === nums[i - 1] + 1));
  t("窗口未把 60 条全部塞入（受 8000 字约束）", nums.length > 0 && nums.length < 60);
  t("未读消息 M60 不在本次 prompt", !nums.includes(60));

  const last = nums[nums.length - 1];
  const st = M.get("r1", "林黛玉");
  t("水位 m 指向实际送入的最后一条", st.up_to_msg_id === "m" + last);
  t("水位索引 = 实际读到的条数", st.up_to === last);
  t("record 入池", st.record3.length === 1);
  t("record 指针覆盖本次实际区间", st.record3[0].msg_from === "m1" && st.record3[0].msg_to === "m" + last);

  /* 下个周期续读：新窗口从上次水位之后开始，前后两段合并无缺口、无重复 */
  let cap2 = "";
  const r2 = await M.maybeAnalyze("r1", "林黛玉", h, {}, async (cfg, msgs) => {
    cap2 = String(msgs[0] && msgs[0].content || "");
    return reply.replace("最新一段的要点", "续读一段的新要点");
  }, "");
  t("积压足够时下周期继续分析", r2 && r2.analyzed === true);
  const nums2 = midNums(cap2);
  t("续读从上次水位下一条开始", nums2[0] === last + 1);
  t("续读区间同样连续", nums2.every((n, i) => i === 0 || n === nums2[i - 1] + 1));
  t("两段合并覆盖 m1..新水位且无缺口/重复",
    nums.concat(nums2).every((n, i, a) => n === i + 1));
  const st2 = M.get("r1", "林黛玉");
  const last2 = nums2[nums2.length - 1];
  t("水位推进到续读的最后一条", st2.up_to_msg_id === "m" + last2 && st2.up_to === last2);
  t("record 第二段起点接续第一段", st2.record3.length === 2 && st2.record3[1].msg_from === "m" + (last + 1));

  /* 小积压不回归：12 条时应完整送入 m1..m12，指针从 m1 开始 */
  M.save("r2", "苏清禾", {mood: null, short: [], long: "", up_to: 0,
    migrated3: true, profile3: [], event3: [], record3: []});
  let cap3 = "";
  const h2 = mkHist(12);
  await M.maybeAnalyze("r2", "苏清禾", h2, {}, async (cfg, msgs) => {
    cap3 = String(msgs[0] && msgs[0].content || "");
    return reply;
  }, "");
  const st3 = M.get("r2", "苏清禾");
  t("小积压仍从第一条开始", cap3.includes("M1-") && cap3.includes("M12-"));
  t("小积压指针 from=m1", st3.record3[0].msg_from === "m1");
  t("小积压水位到 m12", st3.up_to_msg_id === "m12");

  console.log(`\nsinglechat_memory: ${pass} pass, ${fail} fail`);
  process.exit(fail ? 1 : 0);
})().catch(e => { console.log("ERROR", e); process.exit(1); });
