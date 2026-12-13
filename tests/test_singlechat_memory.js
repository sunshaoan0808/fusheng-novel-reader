/* 单聊审计 P1-7 回归：记忆摘要 8000 字截断保留最旧、丢弃最新，但水位仍推进到最后一条。
 * 红：60 条 × 300 字积压时，分析 prompt 只有 m1..m27，m28..m60 永不进记忆，水位写成 m60。
 * 绿：从后往前保留最新窗口（仍受 8000 字上限），水位指向实际送入的最后一条，
 *     record 指针从窗口首条消息开始（不再指向没进 prompt 的 m1）。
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

/* 60 条积压，每条 300 字（代码单条上限），带可识别前缀 M1..M60 */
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
  const r = await M.maybeAnalyze("r1", "林黛玉", h, {}, async (cfg, msgs) => {
    captured = String(msgs[0] && msgs[0].content || "");
    return reply;
  }, "");

  t("分析已执行", r && r.analyzed === true);
  t("最新消息 M60 进入分析 prompt", captured.includes("M60-"));
  t("最新消息 M59 进入分析 prompt", captured.includes("M59-"));
  t("最旧消息 M1 不再占满窗口", captured.indexOf("M1-") < 0);
  t("窗口不是把 60 条全部塞入（受 8000 字约束）",
    (captured.match(/M\d+-/g) || []).length < 60);

  const st = M.get("r1", "林黛玉");
  t("水位推进到最后一条", st.up_to_msg_id === "m60");
  t("水位索引 = 实际历史长度", st.up_to === 60);
  t("record 入池", st.record3.length === 1);
  t("record 指针终点 = 最后一条", st.record3[0].msg_to === "m60");
  t("record 指针起点不是被截掉的 m1", st.record3[0].msg_from !== "m1");
  t("record 指针起点是窗口内的一条真实消息",
    /^m\d+$/.test(String(st.record3[0].msg_from || "")) &&
    parseInt(st.record3[0].msg_from.slice(1), 10) > 1);

  /* 小积压不回归：12 条时应完整送入 m1..m12，指针仍从 m1 开始 */
  M.save("r2", "苏清禾", {mood: null, short: [], long: "", up_to: 0,
    migrated3: true, profile3: [], event3: [], record3: []});
  let cap2 = "";
  const h2 = mkHist(12);
  await M.maybeAnalyze("r2", "苏清禾", h2, {}, async (cfg, msgs) => {
    cap2 = String(msgs[0] && msgs[0].content || "");
    return reply;
  }, "");
  const st2 = M.get("r2", "苏清禾");
  t("小积压仍从第一条开始", cap2.includes("M1-") && cap2.includes("M12-"));
  t("小积压指针 from=m1", st2.record3[0].msg_from === "m1");

  console.log(`\nsinglechat_memory: ${pass} pass, ${fail} fail`);
  process.exit(fail ? 1 : 0);
})().catch(e => { console.log("ERROR", e); process.exit(1); });
