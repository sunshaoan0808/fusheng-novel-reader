// 四期 NPC 目标线：幕门控解锁 / 单聊只给目标驱动 / beat 一次性。
const fs = require("fs"), vm = require("vm"), assert = require("assert");
const store = {};
const ctx = { localStorage: { getItem: k => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); }, removeItem: k => { delete store[k]; } },
  window: {}, document: { head: { appendChild() {} }, createElement: () => ({}) }, console };
ctx.window = ctx;
vm.createContext(ctx);
vm.runInContext(fs.readFileSync(__dirname + "/../www/rp/scheme.js", "utf8"), ctx);
const S = ctx.RP_SCHEME;
assert.ok(S, "RP_SCHEME 导出");

ctx.window.__SCHEMES_r1 = {
  "黛玉": { goal: "求唯一知己", drives: ["自尊", "真情"],
    milestones: [ { stage: 0, text: "初入贾府，谨言慎行探人心" },
                  { stage: 5, text: "与宝玉试探心意，防金玉之说" },
                  { stage: 9, text: "焚稿断情，了却知己债" } ] },
  "宝玉": { goal: "护住女儿们的清净", drives: [], milestones: [] }
};

// 门控：第 2 幕只解锁 stage 0 的里程碑，绝不漏后面的
let sc = S.forActor("r1", "黛玉", 2);
assert.strictEqual(sc.milestones.length, 1);
assert.strictEqual(sc.current.text, "初入贾府，谨言慎行探人心");
let lines = S.linesFor("r1", ["黛玉"], 2);
assert.ok(lines[0].includes("求唯一知己") && lines[0].includes("初入贾府"));
assert.ok(!lines.join("").includes("焚稿"), "未来里程碑不得泄漏");

// 走到第 9 幕：三条全解锁，当前图谋是最新一条
sc = S.forActor("r1", "黛玉", 9);
assert.strictEqual(sc.milestones.length, 3);
assert.strictEqual(sc.current.text, "焚稿断情，了却知己债");

// 单聊（stageIdx=null）：给 goal/drives，不给里程碑
sc = S.forActor("r1", "黛玉", null);
assert.strictEqual(sc.goal, "求唯一知己");
assert.deepStrictEqual(JSON.parse(JSON.stringify(sc.drives)), ["自尊", "真情"]);
assert.strictEqual(sc.milestones.length, 0);

// 无数据的人/书 -> null
assert.strictEqual(S.forActor("r1", "路人", 3), null);
assert.strictEqual(S.forActor("nope", "黛玉", 3), null);

// beat：里程碑幕触发一次，同存档不重复；换存档可再触发
const b1 = S.beatFor("save1", "r1", 5, ["黛玉", "宝玉"]);
assert.ok(b1.includes("【图谋推进】") && b1.includes("金玉"), "beat 内容: " + b1);
assert.strictEqual(S.beatFor("save1", "r1", 5, ["黛玉"]), "");
assert.ok(S.beatFor("save2", "r1", 5, ["黛玉"]).includes("【图谋推进】"));
// 非里程碑幕不触发；演员不在场不触发
assert.strictEqual(S.beatFor("save3", "r1", 4, ["黛玉"]), "");
assert.strictEqual(S.beatFor("save3", "r1", 9, ["宝玉"]), "");

console.log("test_scheme ok");
