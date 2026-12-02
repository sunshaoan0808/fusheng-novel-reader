// 三期生活模拟：日程分配 / 在场判定 / 扑空留痕（旧痕回收）。
const fs = require("fs"), vm = require("vm"), assert = require("assert");
const store = {};
const ctx = { localStorage: { getItem: k => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); }, removeItem: k => { delete store[k]; } },
  console };
vm.createContext(ctx);
vm.runInContext(fs.readFileSync(__dirname + "/../www/rp/lifesim.js", "utf8"), ctx);
const L = ctx.RP_LIFESIM;
assert.ok(L, "RP_LIFESIM 导出");

// 时段划分
assert.strictEqual(L.daypartOfMinutes(6 * 60), "清晨");
assert.strictEqual(L.daypartOfMinutes(12 * 60), "正午");
assert.strictEqual(L.daypartOfMinutes(22 * 60), "夜晚");
assert.strictEqual(L.daypartOfMinutes(2 * 60), "深夜");

// 身份关键词分配 + 哈希稳定
assert.strictEqual(L.archetypeFor("苏轼", "书生，读书人"), "study");
assert.strictEqual(L.archetypeFor("王二", "小商贩，摆摊做买卖"), "market");
assert.strictEqual(L.archetypeFor("老农", "农户，种地为生"), "labor");
assert.strictEqual(L.archetypeFor("无名氏", ""), L.archetypeFor("无名氏", ""));
assert.ok(["labor", "study", "market"].includes(L.archetypeFor("无名氏", "")));

// whereIs 随时段变
const w1 = L.whereIs("苏轼", "书生", "上午"), w2 = L.whereIs("苏轼", "书生", "黄昏");
assert.strictEqual(w1.place, "书房");
assert.notStrictEqual(w1.place, w2.place);

// 在场判定：只列不在场的人
const lines = L.presenceLines(["甲", "乙", "丙"], ["甲"], "上午", () => "");
assert.strictEqual(lines.length, 2);
assert.ok(lines.every(l => l.includes("不在场")));
assert.ok(!lines.some(l => l.startsWith("甲")));

// 扑空：找不在场的人 -> 指令 + 留痕
const idOf = () => "";
const note1 = L.seekNote("ck1", "我去找乙说说话", { names: ["甲", "乙"], present: ["甲"], daypart: "上午", identityOf: idOf });
assert.ok(note1.includes("【扑空】") && note1.includes("乙"), "扑空指令: " + note1);
// 在场的人不触发
assert.strictEqual(L.seekNote("ck1", "甲，你在吗", { names: ["甲"], present: ["甲"], daypart: "上午", identityOf: idOf }), "");
// 无关文本不触发
assert.strictEqual(L.seekNote("ck1", "今天天气不错", { names: ["甲", "乙"], present: ["甲"], daypart: "上午", identityOf: idOf }), "");
// 旧痕回收：乙回来后被提起，且只提一次
const note2 = L.seekNote("ck1", "你回来了", { names: ["甲", "乙"], present: ["甲", "乙"], daypart: "下午", identityOf: idOf });
assert.ok(note2.includes("【旧痕】") && note2.includes("乙"), "旧痕回收: " + note2);
assert.strictEqual(L.seekNote("ck1", "坐吧", { names: ["甲", "乙"], present: ["甲", "乙"], daypart: "下午", identityOf: idOf }), "");

console.log("test_lifesim ok");
