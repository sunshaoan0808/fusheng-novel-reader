/* Q8 回归: 事件簿预算召回须按查询相关性选条，明确追问的早期事件不能被最近事件挤掉。 */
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

const events = [];
for(let i = 0; i < 35; i++){
  events.push({ id: i + 1, topic: i === 0 ? "苏清婉青铜钥匙三更北桥之约" : "库房清点第" + i + "批",
    t_anchor: "第" + i + "日",
    state: i === 0 ? "苏清婉把青铜钥匙交给凌清寒，约定三更北桥见" : "库房账册封存完毕，无异常",
    updatedAt: i + 1 });
}
RP_MEM.save("rc", "甲", { migrated3: true, mood: { state: "平静", filter: "" }, short: [], long: "",
  profile3: [], record3: [], event3: events });

let pass = 0, fail = 0;
const t = (n, c)=>{ c ? pass++ : (fail++, console.log("FAIL:", n)); };

const query = "之前苏清婉青铜钥匙三更北桥之约发生了什么？";
const res = RP_MEM.renderBudgeted("rc", "甲", 600, { query: query });
t("Q8: 事件池有预算丢弃", res.pools.recent.dropped > 0);
t("Q8: 明确追问的早期事件被召回", res.text.indexOf("青铜钥匙三更北桥之约") >= 0);
t("Q8: 相关事件排在事件段", res.text.indexOf("【事件】") >= 0 &&
  res.text.indexOf("苏清婉青铜钥匙") >= 0);
t("Q8: 事件不漏不重", res.pools.recent.items + res.pools.recent.dropped === 35);

/* 无查询时仍保持最近的优先（不因相关性逻辑打乱零查询路径） */
const res2 = RP_MEM.renderBudgeted("rc", "甲", 600, {});
t("Q8: 空查询仍可渲染最近事件", res2.text.indexOf("库房清点第34批") >= 0);

console.log(`qingan_recall_query: ${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
