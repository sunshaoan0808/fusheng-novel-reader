/* P1-03：判分三类放水与中文数值回归。 */
const fs = require("fs"), vm = require("vm"), assert = require("assert");
const WWW = fs.existsSync("assets/www") ? "assets/www" : "www";
function loadEngine(){
  const m = {};
  const store = { getItem: k => (k in m ? m[k] : null), setItem: (k, v) => { m[k] = String(v); },
    removeItem: k => { delete m[k]; }, clear: () => { for(const k in m) delete m[k]; },
    key: i => Object.keys(m)[i] || null, get length(){ return Object.keys(m).length; } };
  const ctx = { console, JSON, Math, Date, Promise, setTimeout: () => 0, clearTimeout(){}, localStorage: store };
  ctx.window = ctx; ctx.globalThis = ctx;
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(WWW + "/rp/study.js", "utf8"), ctx, { filename: "rp/study.js" });
  return vm.runInContext("ND_STUDY", ctx);
}
const tests = []; const t = (n, f) => tests.push([n, f]);

t("关系题：裸字母/子串不放行，关系同分句才过", () => {
  const E = loadEngine();
  const rule = { type: "keywords", all: ["b"], relation: "b", negatives: ["无关", "不依赖"] };
  for(const bad of ["b", "abc", "B", "看 B 的取值", "xB 有关", "B2 有关"])
    assert.equal(E.judge(rule, bad).ok, false, bad);
  for(const good of ["依赖 B 的取值", "跟B有关", "A 的效果随 B 变", "取决于 B", "与 B 有关"])
    assert.equal(E.judge(rule, good).ok, true, good);
  /* 普通选择题不启用关系匹配 */
  assert.equal(E.judge({ type: "keywords", all: ["b"] }, "看 B 的取值").ok, true);
});

t("否定：不依赖/并不是随 B 变不过，正向不一样保留", () => {
  const E = loadEngine();
  const rule = { type: "keywords", all: ["b"], relation: "b", negatives: ["无关", "不依赖"] };
  for(const bad of ["不依赖", "不依赖 B", "并不是随 B 变", "并非取决于 B", "与 B 无关", "依赖 B，但也与 B 无关"])
    assert.equal(E.judge(rule, bad).ok, false, bad);
  const verify = { type: "keywords", any: ["依赖", "取决于", "随", "不一样", "条件"],
    negatives: ["不依赖", "不取决于", "并不是随", "并非随", "没有交互"] };
  assert.equal(E.judge(verify, "不依赖").ok, false);
  assert.equal(E.judge(verify, "并不是随 B 变").ok, false);
  assert.equal(E.judge(verify, "取决于另一个因素").ok, true);
  assert.equal(E.judge(verify, "条件变了，效果不一样").ok, true);
  assert.equal(E.judge({ type: "keywords", any: ["有交互"], negatives: ["没有交互"] }, "没有交互").ok, false);
});

t("数值并列候选：或/也可能两端都算，否定前项排除", () => {
  const E = loadEngine();
  const four = { type: "number", values: [4], tolerance: 0.1 };
  for(const bad of ["可能是 3 也可能是 4", "4 或 3", "3 或 4", "也许是 3，也许是 4"])
    assert.equal(E.judge(four, bad).ok, false, bad);
  assert.equal(E.judge(four, "不是3，是4").ok, true);
  assert.equal(E.judge(four, "4.05").ok, true);
  const neg4 = { type: "number", values: [-4], tolerance: 0.1 };
  assert.equal(E.judge(neg4, "-4 也可能是 +4").ok, false);
  assert.equal(E.judge(neg4, "6-10=-4").ok, true);
  assert.equal(E.judge(neg4, "从10到6，变化-4").ok, true);
  assert.equal(E.judge(four, "从4到9").ok, false, "过程数不得单独命中");
});

t("中文数值与方向词", () => {
  const E = loadEngine();
  const neg4 = { type: "number", values: [-4], tolerance: 0.1 };
  for(const good of ["负四", "负 4", "下降4", "减少了4", "降低了4", "少了4", "下降 4 个单位", "-4（下降4）", "下降四", "变化是负四"])
    assert.equal(E.judge(neg4, good).ok, true, good);
  assert.equal(E.judge({ type: "number", values: [4], tolerance: 0.1 }, "下降到4").ok, true, "下降到=终值");
  assert.equal(E.judge(neg4, "下降到4").ok, false);
  assert.equal(E.judge({ type: "number", values: [4], tolerance: 0.1 }, "上升4").ok, true);
  assert.equal(E.judge(neg4, "上升-4").ok, false, "方向与显式符号相反拒判");
  assert.equal(E.judge({ type: "number", values: [1], tolerance: 0.1 }, "效果不一样").ok, false, "不一样不是 1");
  assert.equal(E.judge({ type: "number", values: [4.05], tolerance: 0.01 }, "四点零五").ok, true);
  assert.equal(E.judge({ type: "number", values: [20], tolerance: 0.1 }, "是二十").ok, true);
});

t("numbersIn 保留小数、含过程数（泄漏检测口径）", () => {
  const E = loadEngine();
  assert.deepEqual(E.numbersIn("4.05"), [4.05]);
  assert.deepEqual(E.numbersIn("从10到6，变化-4"), [10, 6, -4]);
  assert.equal(E.revealsConclusion("不依赖 b", { expect: { type: "keywords", all: ["b"], negatives: ["不依赖"] } }, "ask"), false);
});

(async () => {
  let pass = 0;
  for(const [name, fn] of tests){
    try{ await fn(); pass++; console.log("ok - " + name); }
    catch(e){ console.log("FAIL - " + name + ": " + (e && e.message)); process.exitCode = 1; }
  }
  console.log((process.exitCode ? "FAIL" : "PASS") + ": " + pass + "/" + tests.length + " 项");
})();
