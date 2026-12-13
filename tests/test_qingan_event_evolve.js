/* Q5/Q6/Q7 回归: 事件身份须看参与者，同批多次演化取最新版本，结构化状态随演化更新。 */
const fs = require("fs"), vm = require("vm");
const WWW = fs.existsSync("assets/www") ? "assets/www" : "www";
const store = {};
const localStorage = {
  getItem: (k)=> (k in store ? store[k] : null),
  setItem: (k, v)=>{ store[k] = String(v); },
  removeItem: (k)=>{ delete store[k]; },
};
let rpcfg = { leanmem: true, apex: false, memCycle: 10 };
const ctx = { console, localStorage, getRpCfg: ()=>Object.assign({}, rpcfg) };
vm.createContext(ctx);
vm.runInContext(fs.readFileSync(WWW + "/rp/memory.js", "utf8"), ctx);
vm.runInContext(fs.readFileSync(WWW + "/rp/apex.js", "utf8"), ctx);
const RP_MEM = vm.runInContext("RP_MEM", ctx);
const RP_APEX = vm.runInContext("RP_APEX", ctx);

const state = ()=> RP_MEM.save("ev", "甲", { mood: null, short: [], long: "", up_to: 0,
  up_to_msg_id: null, migrated3: true, profile3: [], event3: [], record3: [] });
const analyze = (events)=> RP_MEM.parseState3(JSON.stringify({ drop: false,
  mood: { state: "平静", filter: "" }, profile: [], event: events, record: [] }),
  RP_MEM.get("ev", "甲"), null);

let pass = 0, fail = 0;
const t = (n, c)=>{ c ? pass++ : (fail++, console.log("FAIL:", n)); };

/* ---- Q5: 参与者不同，相似 topic 不得合并 ---- */
rpcfg.apex = false; state();
let r5 = analyze([
  { topic: "凌清寒北桥交付钥匙", t_anchor: "三更", state: "凌清寒把钥匙交给苏清婉",
    participants: "凌清寒、苏清婉", status: "已交付" },
  { topic: "苏清源北桥交付钥匙", t_anchor: "三更", state: "苏清源把钥匙交给凌清寒",
    participants: "苏清源、凌清寒", status: "已交付" },
]);
t("Q5: 不同参与者是两条事件", r5.event3.length === 2 && r5.event3[0].id !== r5.event3[1].id);
t("Q5: 第二条参与者未被第一条覆盖", r5.event3[1].participants === "苏清源、凌清寒");
t("Q5: 第二条状态独立", r5.event3[1].state.indexOf("苏清源") >= 0 &&
  r5.event3[1].state.indexOf("苏清婉把钥匙") < 0);

/* 同参与者同 topic 仍应演化合并，不能过分裂 */
state();
let r5b = analyze([
  { topic: "凌清寒北桥交付钥匙", t_anchor: "三更", state: "第一次交付",
    participants: "凌清寒、苏清婉" },
  { topic: "凌清寒北桥交付钥匙", t_anchor: "四更", state: "又交付一把",
    participants: "苏清婉、凌清寒" },
]);
t("Q5: 同参与者仍合并", r5b.event3.length === 1 && (r5b.event3[0].merged || 0) === 2 &&
  r5b.event3[0].state.indexOf("又交付一把") >= 0);

/* ---- Q6: APEX 同批多次演化取最新版累计 ---- */
rpcfg.apex = true; state();
let r6 = analyze([
  { topic: "钥匙交付", t_anchor: "一更", state: "第一次已交付", participants: "凌清寒、苏清婉" },
  { topic: "钥匙交付", t_anchor: "二更", state: "第二次另交一把钥匙", participants: "凌清寒、苏清婉" },
  { topic: "钥匙交付", t_anchor: "三更", state: "第三次钥匙丢失", participants: "凌清寒、苏清婉" },
]);
const latest6 = RP_APEX.latestOf(r6.event3);
t("Q6: 同批演化只留一个逻辑事件", latest6.length === 1);
t("Q6: 最新版累计全部三阶段", latest6[0] && latest6[0].state.indexOf("第一次") >= 0 &&
  latest6[0].state.indexOf("第二次") >= 0 && latest6[0].state.indexOf("第三次") >= 0);
t("Q6: 版本链完整", RP_APEX.versionsOf(r6.event3, latest6[0].id).length === 3);

/* 跨周期继续演化也取最新版 */
rpcfg.apex = true; state();
r6 = analyze([{ topic: "钥匙交付", t_anchor: "一更", state: "第一次已交付", participants: "凌清寒、苏清婉" }]);
RP_MEM.save("ev", "甲", r6);
let r6b = analyze([
  { topic: "钥匙交付", t_anchor: "二更", state: "第二次另交一把", participants: "凌清寒、苏清婉" },
  { topic: "钥匙交付", t_anchor: "三更", state: "第三次丢失", participants: "凌清寒、苏清婉" },
]);
const latest6b = RP_APEX.latestOf(r6b.event3);
t("Q6: 跨周期最新版含第二次", latest6b.length === 1 &&
  latest6b[0].state.indexOf("第二次") >= 0 && latest6b[0].state.indexOf("第三次") >= 0);

/* ---- Q7: 结构化字段随事件演化更新 ---- */
rpcfg.apex = false; state();
let r7 = analyze([
  { topic: "北桥钥匙", t_anchor: "三更", state: "约定归还", participants: "凌清寒、苏清婉",
    status: "待归还", agreements: "三更归还" },
  { topic: "北桥钥匙", t_anchor: "四更", state: "已经归还", participants: "凌清寒、苏清婉",
    status: "已归还", agreements: "承诺取消" },
]);
t("Q7: status 随演化更新", r7.event3.length === 1 && r7.event3[0].status === "已归还");
t("Q7: agreements 随演化更新", r7.event3[0].agreements === "承诺取消");
t("Q7: state 文本仍累计", r7.event3[0].state.indexOf("约定归还") >= 0 &&
  r7.event3[0].state.indexOf("已经归还") >= 0);

console.log(`qingan_event_evolve: ${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
