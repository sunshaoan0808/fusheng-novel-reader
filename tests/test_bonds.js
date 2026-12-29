/* RP_BONDS 关系三层演化验收：羁绊簿/衰减/久别重逢（2026-12-02 二期） */
let pass = 0, fail = 0;
const t = (n, c, x) => { c ? pass++ : (fail++, console.log("FAIL:", n, x !== undefined ? JSON.stringify(x) : "")); };

function mkStore(){
  const m = {};
  return { getItem: k => (k in m ? m[k] : null), setItem: (k, v) => { m[k] = String(v); },
    removeItem: k => { delete m[k]; }, key: i => Object.keys(m)[i] || null,
    get length(){ return Object.keys(m).length; } };
}
global.localStorage = mkStore();
const B = require("../www/rp/bonds.js");

/* 羁绊簿：只增、去重、双向可查 */
{
  t("记一笔羁绊", B.add("wc", "甲", "乙", "定情", "甲乙廊下定情") === true);
  t("同笔不重复记", B.add("wc", "甲", "乙", "定情", "甲乙廊下定情") === false);
  t("自己和自己不记", B.add("wc", "甲", "甲", "羁绊", "x") === false);
  t("forPair 双向命中", B.forPair("wc", "乙", "甲").length === 1);
  t("forChar 命中", B.forChar("wc", "乙").length === 1 && B.forChar("wc", "丙").length === 0);
  t("kindForTitle 分类", B.kindForTitle("宝玉救黛玉于火海") === "救命"
    && B.kindForTitle("二人义结金兰") === "结义" && B.kindForTitle("寻常一幕") === null);
}

/* 衰减：跨天才动、缺席才降、单次封顶 -3、同日不重复 */
{
  const calls = [];
  const apply = (n, d) => { calls.push([n, d]); return {ok:true, delta:d}; };
  const base = { key: "chat1", names: ["甲", "乙", "丙"], present: ["甲"], apply };
  t("首日只登记不衰减", B.decayTick({ ...base, day: 10 }).length === 0 && calls.length === 0);
  const a1 = B.decayTick({ ...base, day: 12 });
  t("隔 2 天缺席者各 -2、在场不动", a1.length === 2 && calls.every(c => c[1] === -2) && !calls.some(c => c[0] === "甲"), calls);
  calls.length = 0;
  t("同日再 tick 不重复", B.decayTick({ ...base, day: 12 }).length === 0 && calls.length === 0);
  const a3 = B.decayTick({ ...base, day: 30 });
  t("隔 18 天封顶 -3", a3.length === 2 && calls.every(c => c[1] === -3), calls);
}

/* 久别重逢：间隔够才触发、带羁绊破冰、触发后登记不重复 */
{
  let saved = null;
  const st = { id: "pr1", runId: "wc", currentNodeId: "n9",
    completedNodeIds: ["a", "b", "c", "d", "e", "f", "g", "h"], actorSeen: { "乙": 2 } };
  global.RP_TRAVERSE = { get: () => ({ plotrunId: "pr1" }) };
  global.RP_PLOTRUN = { load: () => st, actorsOf: () => ["乙"], save: s => { saved = s; } };
  const note = B.reunionNote("trav1");
  t("久别重逢触发且带羁绊破冰", note.indexOf("久别重逢") >= 0 && note.indexOf("甲乙廊下定情") >= 0 && note.indexOf("不要一上来亲密如初") >= 0, note);
  t("触发后登记所见", saved && saved.actorSeen["乙"] === 8, saved && saved.actorSeen);
  t("紧接着不再重复触发", B.reunionNote("trav1") === "");
  st.actorSeen = { "丙": 1 };
  global.RP_PLOTRUN.actorsOf = () => ["丙"];
  const note2 = B.reunionNote("trav1");
  t("无羁绊也有生疏指令", note2.indexOf("生疏客气") >= 0 && note2.indexOf("破冰") < 0, note2);
  st.actorSeen = { "丙": 7 };
  t("间隔不够不触发", B.reunionNote("trav1") === "");
}

console.log("bonds:", pass + " pass,", fail + " fail");
process.exit(fail ? 1 : 0);
