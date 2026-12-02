/* 自洽审计消费层单测：裁定口径按定性过滤、称谓按说话人过滤与去重 */
const fs = require("fs"), vm = require("vm"), assert = require("assert");
const sb = { console, window: {}, document: { createElement: () => ({}), head: { appendChild() {} } } };
sb.window.window = sb.window;
vm.createContext(sb);
vm.runInContext(fs.readFileSync(__dirname + "/../www/rp/audit.js", "utf8"), sb);
const A = sb.window.RP_AUDIT;
assert.ok(A, "RP_AUDIT 存在");

sb.window.__CONSISTENCY_honglou_full = { contradictions: [
  { subject: "林黛玉", predicate: "age", disposition: "hard", ruling: "以第三回「十岁」为准", claims: [] },
  { subject: "林黛玉", predicate: "duration", disposition: "loose", ruling: "取约数，不必精确", claims: [] },
  { subject: "贾宝玉", predicate: "identity", disposition: "benign", ruling: "不应出现", claims: [] },
  { subject: "贾宝玉", predicate: "count", disposition: "padding", ruling: "不应出现", claims: [] },
  { subject: "薛宝钗", predicate: "age", disposition: "hard", ruling: "", claims: [] },
]};
const lines = A.rulingLines("honglou_full", ["林黛玉"], 5);
assert.strictEqual(lines.length, 2, "hard+loose 入选，benign/padding/无裁定排除: " + lines.join("|"));
assert.ok(lines[0].includes("【口径裁定】") && lines[0].includes("十岁"));
assert.ok(lines[1].includes("【口径提示】"));
assert.strictEqual(A.rulingLines("honglou_full", ["王夫人"], 5).length, 0, "主体过滤");
assert.strictEqual(A.rulingLines("honglou_full", ["林黛玉"], 1).length, 1, "封顶");
assert.strictEqual(A.rulingLines("nope", [], 5).length, 0, "无数据空数组");

sb.window.__APPELLATIONS_honglou_full = [
  { speaker: "林黛玉", addressee: "贾宝玉", term: "宝哥哥", quote: "q" },
  { speaker: "林黛玉", addressee: "贾宝玉", term: "宝哥哥", quote: "q2" },
  { speaker: "林黛玉", addressee: "贾母", term: "老祖宗", quote: "q" },
  { speaker: "王熙凤", addressee: "贾母", term: "老祖宗", quote: "q" },
];
const al = A.appellationLines("honglou_full", ["林黛玉"], 5);
assert.strictEqual(al.length, 2, "去重+说话人过滤: " + al.join("|"));
assert.ok(al[0].includes("林黛玉称贾宝玉为「宝哥哥」"));
assert.strictEqual(A.appellationLines("nope", [], 5).length, 0);
console.log("test_audit ok");
