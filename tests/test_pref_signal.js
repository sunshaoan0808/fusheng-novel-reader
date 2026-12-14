/* 本地口味偏好引擎回归（2026-12-14）：
 * 标签词表 / 书目标签 / 共现边 / 14 天半衰期 / 排序与样本门槛 /
 * 跳过负信号 / 角色与课程去重 / 清除 / 坏 JSON / 事件上限 / 红线静态检查。 */
const fs = require("fs"), assert = require("assert");
const WWW = fs.existsSync("assets/www") ? "assets/www" : "www";
const SRC = fs.readFileSync(WWW + "/rp/prefsignal.js", "utf8");

function mkStore(){
  const m = {};
  return {
    getItem: k => (k in m ? m[k] : null),
    setItem: (k, v) => { m[k] = String(v); },
    removeItem: k => { delete m[k]; },
    clear: () => { for(const k in m) delete m[k]; },
    key: i => Object.keys(m)[i] || null,
    get length(){ return Object.keys(m).length; },
    _dump: () => m
  };
}
/* 与浏览器同 realm 执行。曾用 vm 沙箱加载：引擎里 [] 字面量属于沙箱 realm，
 * assert.deepStrictEqual 会比较数组原型，值相同也判「not reference-equal」而误红
 * （词表 / 书目标签两条即是）。改为同 realm 运行后断言值一字未改。 */
function loadEngine(storage){
  const store = storage || mkStore();
  const sandbox = { console, JSON, Math, Date, isFinite, String, Number, Object, Array,
    localStorage: store, module: { exports: {} } };
  sandbox.window = sandbox; sandbox.globalThis = sandbox;
  const run = new Function("window", "globalThis", "localStorage", "module",
    SRC + "\n;return RP_PREFSIG;");
  const P = run(sandbox, sandbox, store, sandbox.module);
  return { P, store };
}

let pass = 0, fail = 0;
const t = (name, fn) => {
  try{ fn(); pass++; console.log("  ok:", name); }
  catch(e){ fail++; console.log("  FAIL:", name, "—", e.message); }
};

const T0 = 1700000000000;
const DAY = 24 * 60 * 60 * 1000;

t("词表：情感 / 幽默 / 江湖 / 热血可识别", () => {
  const { P } = loadEngine();
  const a = P._tagText("她低头笑了笑，温柔地安慰他");
  assert(a.includes("情感"), "应含情感: " + a);
  assert(a.includes("幽默"), "应含笑/幽默: " + a);
  const b = P._tagText("拔剑冲进山寨");
  assert(b.includes("江湖"), "应含江湖: " + b);
  assert(b.includes("热血"), "应含热血: " + b);
  assert.deepStrictEqual(P._tagText(""), []);
});

t("书目标签：runId 与书名兜底", () => {
  const { P } = loadEngine();
  assert.deepStrictEqual(P._bookTags("honglou_full", ""), ["古典", "家族", "情感"]);
  assert.deepStrictEqual(P._bookTags("unknown", "宿醉"), ["现代", "家庭", "情感"]);
  assert.deepStrictEqual(P._bookTags("unknown", "旧梦怪诞"), ["悬疑", "怪诞", "冒险"]);
});

t("记录信号会建节点和共现边", () => {
  const { P } = loadEngine();
  P.record("option", { text: "在庭院灯下温柔地安慰她" }, T0);
  const d = P._load();
  assert(d.nodes["情感"] && d.nodes["情感"].w > 0, "应有情感节点");
  assert(d.nodes["古典"] && d.nodes["古典"].w > 0, "应有古典节点");
  const ek = Object.keys(d.edges);
  assert(ek.length >= 1, "应至少一条共现边");
  assert(ek.some(k => k.indexOf("情感") >= 0 && k.indexOf("古典") >= 0), "情感×古典应有边: " + ek);
});

t("14 天半衰期：亲和度约减半", () => {
  const { P } = loadEngine();
  P.record("option", { text: "喜欢" }, T0); /* 只命中情感，无边，比值干净 */
  const a0 = P._affinity(T0)["情感"];
  const a1 = P._affinity(T0 + P.HALF_LIFE_MS)["情感"];
  assert(a0 > 0, "初始亲和度应大于 0");
  assert(Math.abs(a1 / a0 - 0.5) < 1e-9, "半衰期后应约为一半，实际 " + (a1 / a0));
  const a2 = P._affinity(T0 + 2 * P.HALF_LIFE_MS)["情感"];
  assert(Math.abs(a2 / a0 - 0.25) < 1e-9, "两个半衰期后应约为四分之一");
});

t("共现边随时间衰减（边权重同样减半）", () => {
  const { P } = loadEngine();
  P.record("opening", { runId: "honglou_full", novel: "红楼梦", text: "夜话·灯下" }, T0);
  const d0 = P._load();
  const k = Object.keys(d0.edges)[0];
  const e0 = d0.edges[k].w;
  const snap0 = P._affinity(T0);
  const snap1 = P._affinity(T0 + P.HALF_LIFE_MS);
  assert(Math.abs(d0.edges[k].w - e0) < 1e-9, "原始边权重不被读取改写");
  /* 所有节点/边同步衰减，总亲和度应减半 */
  const sum0 = Object.keys(snap0).reduce((s, x) => s + snap0[x], 0);
  const sum1 = Object.keys(snap1).reduce((s, x) => s + snap1[x], 0);
  assert(Math.abs(sum1 / sum0 - 0.5) < 1e-9, "总亲和度应减半，实际 " + (sum1 / sum0));
});

t("排序：有情感偏好时安慰类选项排第一", () => {
  const { P } = loadEngine();
  for(let i = 0; i < 3; i++) P.record("option", { text: "温柔地喜欢她" }, T0 + i);
  const order = P.rankTexts(["拔剑冲上去", "低声安慰她", "转身离开"], T0 + 10);
  assert.deepStrictEqual(order, [1, 0, 2], "应把安慰项排第一，实际 " + JSON.stringify(order));
});

t("排序：空数据 / 样本不足时保持原顺序", () => {
  const { P } = loadEngine();
  assert.deepStrictEqual(P.rankTexts(["甲", "乙", "丙"], T0), [0, 1, 2], "空数据应原序");
  P.record("opening", { text: "庭院诗社" }, T0); /* 权重 1.0 < 门槛 1.2 */
  assert.deepStrictEqual(P.rankTexts(["庭院诗社", "现代咖啡", "拔剑"], T0), [0, 1, 2], "样本不足应原序");
});

t("排序：同分时保持稳定（不无谓打乱）", () => {
  const { P } = loadEngine();
  P.record("option", { text: "温柔喜欢" }, T0);
  P.record("option", { text: "温柔喜欢" }, T0 + 1);
  const order = P.rankTexts(["安慰她", "陪她坐", "守护她"], T0 + 2);
  assert.deepStrictEqual(order, [0, 1, 2], "同分应保持原序，实际 " + JSON.stringify(order));
});

t("rankItems：开场标签+正文一起参与排序", () => {
  const { P } = loadEngine();
  for(let i = 0; i < 3; i++) P.record("opening", { text: "诗社 限韵 提笔" }, T0 + i);
  const order = P.rankItems([{ text: "现代 咖啡 办公室" }, { text: "诗社·限韵 众人沉吟" }], T0 + 5);
  assert.deepStrictEqual(order, [1, 0], "诗社开场应排前，实际 " + JSON.stringify(order));
});

t("跳过是负信号：同内容多次跳过后亲和度下降", () => {
  const { P } = loadEngine();
  for(let i = 0; i < 3; i++) P.record("study", { text: "学习 课题 推导", goalType: "prep", id: "l1" }, T0 + i * 7 * 60 * 60 * 1000);
  const before = P._affinity(T0 + 20 * 60 * 60 * 1000)["成长"];
  for(let i = 0; i < 3; i++) P.record("skip", { text: "学习 课题 推导", goalType: "prep", id: "l1" }, T0 + 30 * 60 * 60 * 1000 + i);
  const after = P._affinity(T0 + 31 * 60 * 60 * 1000)["成长"];
  assert(before > 0, "跳过前应为正");
  assert(after < before, "跳过后应下降: " + before + " -> " + after);
});

t("角色去重：30 分钟内重复进聊只记一次，31 分钟后记第二次", () => {
  const { P } = loadEngine();
  P.record("char", { runId: "honglou_full", name: "林黛玉" }, T0);
  P.record("char", { runId: "honglou_full", name: "林黛玉" }, T0 + 10 * 60 * 1000);
  assert.strictEqual(P._load().events.length, 1, "30 分钟内应去重");
  P.record("char", { runId: "honglou_full", name: "林黛玉" }, T0 + 31 * 60 * 1000);
  assert.strictEqual(P._load().events.length, 2, "31 分钟后应再记");
});

t("课程去重：6 小时内重复渲染只记一次", () => {
  const { P } = loadEngine();
  P.record("study", { id: "doe", text: "学习 课题" }, T0);
  P.record("study", { id: "doe", text: "学习 课题" }, T0 + 60 * 60 * 1000);
  assert.strictEqual(P._load().events.length, 1, "6 小时内应去重");
  P.record("study", { id: "doe", text: "学习 课题" }, T0 + 7 * 60 * 60 * 1000);
  assert.strictEqual(P._load().events.length, 2, "7 小时后应再记");
});

t("清除：删掉存储键并回到空快照", () => {
  const { P, store } = loadEngine();
  P.record("option", { text: "喜欢" }, T0);
  assert(store.getItem(P.KEY), "应有数据");
  P.clear();
  assert.strictEqual(store.getItem(P.KEY), null, "键应被删除");
  const s = P.snapshot(T0);
  assert.strictEqual(s.total, 0, "应无事件");
  assert.strictEqual(s.ready, false, "应回到样本不足");
});

t("坏 JSON 不抛错，随后还能正常记录", () => {
  const { P, store } = loadEngine();
  store.setItem(P.KEY, "{not json");
  const s = P.snapshot(T0);
  assert.strictEqual(s.total, 0, "坏数据按空处理");
  P.record("option", { text: "喜欢" }, T0);
  assert.strictEqual(P._load().events.length, 1, "坏数据后可重新开始");
});

t("事件上限 240 条", () => {
  const { P } = loadEngine();
  for(let i = 0; i < 260; i++) P.record("option", { text: "选项" + i }, T0 + i);
  assert.strictEqual(P._load().events.length, 240, "应截到 240 条");
});

t("rankTexts 不修改输入数组", () => {
  const { P } = loadEngine();
  P.record("option", { text: "喜欢" }, T0);
  const input = ["甲", "乙", "丙"];
  const copy = input.slice();
  P.rankTexts(input, T0);
  assert.deepStrictEqual(input, copy, "输入数组应保持原样");
});

t("红线：引擎无网络 / 无角色记忆 / 无聊天历史写入", () => {
  const banned = ["fetch(", "XMLHttpRequest", "sendBeacon", "WebSocket", "RP_MEM", "saveHist", "getHist", "nd_mem2_", "nd_chat_"];
  banned.forEach(x => assert(SRC.indexOf(x) < 0, "引擎不应出现 " + x));
});

console.log(`pref_signal: ${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
