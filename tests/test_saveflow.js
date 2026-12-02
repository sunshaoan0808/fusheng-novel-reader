const fs = require("fs"), assert = require("assert");
const WWW = fs.existsSync("assets/www") ? "assets/www" : "www";
// 故事树流程图回归 (2026-12-02 #2): 布局纯函数坐标 + SVG 结构 + 视图切换接线。
const src = fs.readFileSync(WWW + "/js/app_saves.js", "utf8");
function extract(name){
  const i = src.indexOf("function " + name);
  assert(i >= 0, name + " 存在");
  let depth = 0, j = src.indexOf("{", i);
  const start = j;
  for(; j < src.length; j++){
    if(src[j] === "{") depth++;
    else if(src[j] === "}"){ depth--; if(!depth) return src.slice(i, j + 1); }
  }
  throw new Error("unbalanced");
}
const esc = s => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const jq = v => JSON.stringify(String(v));
const loadSaveSlot = ()=>{};
eval(extract("saveFlowLayout") + "\n" + extract("saveFlowSVG") + "\nglobalThis.__L = saveFlowLayout; globalThis.__S = saveFlowSVG;");
const L = globalThis.__L, S = globalThis.__S;
let n = 0; const t = (name, fn)=>{ fn(); n++; console.log("ok -", name); };

const S1 = { id: 1, name: "起点", ts: 1000, history: [1, 2] };
const S2 = { id: 2, name: "分支甲", ts: 2000, history: [1], parentId: 1 };
const S3 = { id: 3, name: "分支乙", ts: 3000, history: [], parentId: 1 };
const S4 = { id: 4, name: "甲之续", ts: 4000, history: [1, 2, 3], parentId: 2 };
const tree = { roots: [S1], children: { 1: [S2, S3], 2: [S4] } };

t("布局: DFS 行序 + 代际列距 + 边数", ()=>{
  const lay = L(tree);
  assert.strictEqual(lay.nodes.length, 4);
  assert.strictEqual(lay.edges.length, 3);
  const byId = {}; lay.nodes.forEach(x => byId[x.id] = x);
  assert.strictEqual(byId[1].x, 0); assert.strictEqual(byId[1].y, 0);
  assert.strictEqual(byId[2].x, 210); assert.strictEqual(byId[2].y, 66);
  assert.strictEqual(byId[4].x, 420); assert.strictEqual(byId[4].y, 132);
  assert.strictEqual(byId[3].x, 210); assert.strictEqual(byId[3].y, 198);
  assert.strictEqual(lay.w, 638); assert.strictEqual(lay.h, 272);
});

t("SVG: 节点可点、边为曲线、名字超长截断", ()=>{
  const long = { roots: [{ id: 9, name: "这是一个非常非常长的存档名字", ts: 5000, history: [] }], children: {} };
  const svg = S(tree);
  assert.strictEqual((svg.match(/<g onclick=/g) || []).length, 4);
  assert.strictEqual((svg.match(/<path d="M/g) || []).length, 3);
  assert(S(long).includes("这是一个非常非常长…"));
  assert(svg.includes('onclick="loadSaveSlot('));
});

t("孤儿存档（parentId 失效）按根处理不崩", ()=>{
  const lay = L({ roots: [{ id: 5, name: "孤", ts: 1, history: [] }], children: {} });
  assert.strictEqual(lay.nodes.length, 1); assert.strictEqual(lay.edges.length, 0);
});

t("静态守卫: 切换按钮与 saveflow 样式在位", ()=>{
  assert(src.includes("toggleSavesView") && src.includes("saveFlowSVG(tree)"), "renderSaves 接线");
  assert(fs.readFileSync(WWW + "/style.css", "utf8").includes(".saveflow{"), "样式");
});

console.log("PASS:", n, "项");
