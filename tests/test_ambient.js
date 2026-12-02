// 三期 NPC 主动门控：关系门 / 阶梯退避 / 每日上限 / 静默时段 / 回复清零。
const fs = require("fs"), vm = require("vm"), assert = require("assert");
const store = {};
const ctx = { localStorage: { getItem: k => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); }, removeItem: k => { delete store[k]; } },
  console };
vm.createContext(ctx);
vm.runInContext(fs.readFileSync(__dirname + "/../www/rp/ambient.js", "utf8"), ctx);
const A = ctx.RP_AMBIENT;
assert.ok(A, "RP_AMBIENT 导出");

const H = 3600 * 1000;
const T0 = new Date("2026-06-01T10:00:00").getTime(); // 周一上午，非静默
const CK = "run|甲", K = "chat1";

// 缺席时长：首次打开 0，之后按间隔
assert.strictEqual(A.openAbsence(K, T0), 0);
assert.strictEqual(A.openAbsence(K, T0 + 7 * H), 7 * H);

// 关系不够深 -> favor 门
assert.strictEqual(A.eligibility(K, CK, T0 + 7 * H, 59, 7 * H).why, "favor");
// 关系够、缺席够（u=0 需 6h） -> ok
assert.strictEqual(A.eligibility(K, CK, T0 + 7 * H, 60, 7 * H).ok, true);
// 缺席不够 -> soon
assert.strictEqual(A.eligibility(K, CK, T0 + 7 * H, 80, 3 * H).why, "soon");

// 发出一条：当日全局上限生效
A.markSent(CK, T0 + 7 * H);
assert.strictEqual(A.eligibility(K, "run|乙", T0 + 8 * H, 90, 30 * H).why, "daily");

// 次日：u=1 需 2 天缺席
const T1 = T0 + 24 * H;
assert.strictEqual(A.eligibility(K, CK, T1, 80, 30 * H).why, "soon");
assert.strictEqual(A.eligibility(K, CK, T1 + 24 * H, 80, 49 * H).ok, true);

// 连发到 3 条未回 -> stopped；玩家回复清零
A.markSent(CK, T1 + 24 * H);
A.markSent(CK, T1 + 4 * 24 * H);
assert.strictEqual(A.eligibility(K, CK, T1 + 12 * 24 * H, 80, 8 * 24 * H).why, "stopped");
A.markAnswered(CK);
assert.strictEqual(A.eligibility(K, CK, T1 + 12 * 24 * H, 80, 8 * 24 * H).ok, true);

// 静默时段（23:30）-> quiet（先于每日上限判断，用另一天验证）
const TQ = new Date("2026-06-05T23:30:00").getTime();
assert.strictEqual(A.isQuiet(TQ), true);
assert.strictEqual(A.eligibility(K, CK, TQ, 90, 99 * H).why, "quiet");

// 总开关
A.setEnabled(false);
assert.strictEqual(A.eligibility(K, CK, T1, 90, 99 * H).why, "off");
A.setEnabled(true);

// 离线摘要到期：缺席 >= 12h 且间隔已到
assert.strictEqual(A.digestDue(K, T0, 11 * H), false);
assert.strictEqual(A.digestDue(K, T0, 13 * H), true);
A.markDigest(K, T0);
assert.strictEqual(A.digestDue(K, T0 + H, 13 * H), false);

console.log("test_ambient ok");
