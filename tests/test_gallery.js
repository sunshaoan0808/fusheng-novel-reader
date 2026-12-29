const fs = require("fs"), vm = require("vm"), assert = require("assert");
const WWW = fs.existsSync("assets/www") ? "assets/www" : "www";
// 图鉴与回忆墙回归 (2026-12-02 #14/#16): 数据装配 + 完本里程碑成就。
function mkStore(){
  const m = {};
  return { getItem: k => (k in m ? m[k] : null), setItem: (k, v) => { m[k] = String(v); },
    removeItem: k => { delete m[k]; }, clear: () => { for(const k in m) delete m[k]; },
    key: i => Object.keys(m)[i] || null, get length(){ return Object.keys(m).length; } };
}
const store = mkStore();
store.setItem("rp_wire_cg_v1", JSON.stringify({ unlocked: ["初见黛玉", "雨夜谈心"] }));
store.setItem("nd_cg_art_v1", JSON.stringify({ "初见黛玉": "data:image/png;base64,XXX" }));
store.setItem("rp_wire_diary_v1", JSON.stringify({ entries: [
  { id: 1, title: "入府", body: "黛玉初进贾府", category: "misc", round: 3, tags: [] },
  { id: 2, title: "结盟", body: "与宝玉定交", category: "misc", round: 9, tags: [] }], nextId: 3 }));
const ctx = { console, JSON, Math, Date, localStorage: store, setTimeout, Promise };
ctx.window = ctx;
vm.createContext(ctx);
vm.runInContext(fs.readFileSync(WWW + "/rp/achieve.js", "utf8"), ctx);
vm.runInContext(fs.readFileSync(WWW + "/js/app_gallery.js", "utf8"), ctx);
const GD = vm.runInContext("galleryData", ctx);
const ACHV = vm.runInContext("RP_ACHV", ctx);
let n = 0; const t = (name, fn)=>{ fn(); n++; console.log("ok -", name); };

t("galleryData: CG 名单与留底图对齐, 无图条目 img 为空", ()=>{
  const d = GD();
  assert.strictEqual(d.cgs.length, 2);
  assert.strictEqual(d.cgs[0].img, "data:image/png;base64,XXX");
  assert.strictEqual(d.cgs[1].img, "");
});

t("galleryData: 大事记倒序（新的在前）", ()=>{
  const d = GD();
  assert.strictEqual(d.diary.length, 2);
  assert.strictEqual(d.diary[0].title, "结盟");
});

t("成就: 完本者里程碑已登记, 总数+1", ()=>{
  const def = ACHV.DEFS.filter(x => x.id === "plotline_all")[0];
  assert(def && def.name === "完本者", "plotline_all 在 DEFS");
  const d = GD();
  assert.strictEqual(d.achv.total, ACHV.DEFS.length);
});

t("静态守卫: 入口与注册在位", ()=>{
  assert(fs.readFileSync(WWW + "/app.js", "utf8").includes('onclick="showGallery()"'), "设置页入口");
  assert(fs.readFileSync(WWW + "/index.html", "utf8").includes("js/app_gallery.js"), "index 注册");
  assert(/achvUnlock\(['"]plotline_all['"]\)/.test(fs.readFileSync(WWW + "/js/app_plotline.js", "utf8")), "确认收束解锁(K16:确认才解锁,非终幕自动)");
  assert(fs.readFileSync(WWW + "/style.css", "utf8").includes(".cggrid{"), "图鉴样式");
});

/* ---------- 2026-12 polish: showGallery 渲染 + 坏数据容错回归 ---------- */
// showGallery 依赖的全局: esc/jq/icon/titleEl/subEl/view/document/__backAction, 按 app 实际口径注入。
vm.runInContext(fs.readFileSync(WWW + "/rp/escutil.js", "utf8"), ctx);
vm.runInContext('var esc = window.escH; var icon = function(n,s){ return "<svg data-i=" + JSON.stringify(String(n)) + "></svg>"; }; var __backAction = null; window.showSettings = window.showSettings || function(){};', ctx);
ctx.document = { body: { classList: { remove(){}, add(){}, toggle(){} } }, getElementById(){ return null; } };
ctx.titleEl = { textContent: "" }; ctx.subEl = { textContent: "" }; ctx.view = { innerHTML: "" };
ctx.window.scrollTo = ()=>{};
function decodeAttr(a){
  return a.replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");
}
function tileZoomCalls(html){
  const out = []; const re = /onclick="([^"]*)"/g; let m;
  while((m = re.exec(html))) { const c = decodeAttr(m[1]); if (c.indexOf("galleryZoom(") === 0) out.push(c); }
  return out;
}
function runOnclick(code){ vm.runInContext("(function(){" + code + "\n})", ctx)(); }

const ORIG = {
  cg: store.getItem("rp_wire_cg_v1"), art: store.getItem("nd_cg_art_v1"), diary: store.getItem("rp_wire_diary_v1")
};

// G1: 点 cgtile 必须真的把字符串 id 交给 galleryZoom 并展开大图。旧代码 onclick 是
// galleryZoom(初见黛玉) —— 无引号裸标识符, 执行即 ReferenceError; 数字 id 则塞进 number,
// 与 String 化的 c.id 严格相等恒假, 大图永不展开。
t("showGallery: 点 CG 磁贴 → __galleryZoom 收到字符串 id, 大图展开", ()=>{
  ctx.view.innerHTML = "";
  vm.runInContext("showGallery()", ctx);
  const calls = tileZoomCalls(ctx.view.innerHTML).filter(c => c !== "galleryZoom('')");
  assert(calls.length >= 1, "存在 cgtile onclick");
  ctx.window.__galleryZoom = "";
  runOnclick(calls[0]);
  assert.strictEqual(ctx.window.__galleryZoom, "初见黛玉", "onclick 实参是字符串 id");
  assert(ctx.view.innerHTML.indexOf("收起") >= 0, "重渲染后大图卡片在");
  assert(ctx.view.innerHTML.indexOf("data:image/png;base64,XXX") >= 0, "大图 src 挂上");
});

t("showGallery: 数字 id 点击后也能匹配展开(严格相等口径一致)", ()=>{
  store.setItem("rp_wire_cg_v1", JSON.stringify({ unlocked: [7] }));
  store.setItem("nd_cg_art_v1", JSON.stringify({ "7": "data:image/png;base64,NUM" }));
  ctx.window.__galleryZoom = "";
  ctx.view.innerHTML = "";
  vm.runInContext("showGallery()", ctx);
  const calls = tileZoomCalls(ctx.view.innerHTML).filter(c => c !== "galleryZoom('')");
  assert.strictEqual(calls.length, 1);
  runOnclick(calls[0]);
  assert.strictEqual(String(ctx.window.__galleryZoom), "7");
  assert(ctx.view.innerHTML.indexOf("base64,NUM") >= 0, "数字 id 也能展开大图");
});

// G2: 坏 JSON 形状不炸页。三处键值都可能被写坏(截断/手抖/旧版本), galleryData 必须降级成空而不抛。
t("galleryData: unlocked/entries 非数组、art 非对象时降级空数据, 不抛", ()=>{
  store.setItem("rp_wire_cg_v1", JSON.stringify({ unlocked: "abc" }));   // 字符串伪装名单
  store.setItem("nd_cg_art_v1", "null");                                  // 整值 null
  store.setItem("rp_wire_diary_v1", JSON.stringify({ entries: {} }));     // 对象伪装名单
  const d = GD();                                                          // 旧代码此处 TypeError
  assert(Array.isArray(d.cgs) && d.cgs.length === 0, "cgs 降级空数组");
  assert(Array.isArray(d.diary) && d.diary.length === 0, "diary 降级空数组");
});

t("galleryData: diary 里混入 null/非对象条目被剔除, 其余照常", ()=>{
  store.setItem("rp_wire_cg_v1", ORIG.cg);
  store.setItem("nd_cg_art_v1", ORIG.art);
  store.setItem("rp_wire_diary_v1", JSON.stringify({ entries: [
    { title: "甲", body: "a", round: 1 }, null, "坏条目", { title: "乙", body: "b", round: 2 }] }));
  const d = GD();                                                          // 旧代码 e.title 炸 null
  assert.strictEqual(d.diary.length, 2, "只剩两条正常条目");
  assert.strictEqual(d.diary[0].title, "乙", "倒序仍生效");
});

t("galleryData: art 值非字符串时 img 降级空串(不把对象渲染进 src)", ()=>{
  store.setItem("rp_wire_cg_v1", JSON.stringify({ unlocked: ["cgA"] }));
  store.setItem("nd_cg_art_v1", JSON.stringify({ cgA: { url: "x" } }));
  const d = GD();
  assert.strictEqual(typeof d.cgs[0].img, "string", "img 必须是字符串");
  assert.strictEqual(d.cgs[0].img, "", "坏 art 值降级空串");
});

t("showGallery: 坏数据下整页仍可渲染(空态文案在, 不抛)", ()=>{
  store.setItem("rp_wire_cg_v1", JSON.stringify({ unlocked: "abc" }));
  store.setItem("nd_cg_art_v1", "null");
  store.setItem("rp_wire_diary_v1", JSON.stringify({ entries: {} }));
  ctx.window.__galleryZoom = "";
  ctx.view.innerHTML = "";
  vm.runInContext("showGallery()", ctx);                                    // 旧代码直接抛穿
  assert(ctx.view.innerHTML.indexOf("还没有解锁 CG") >= 0, "CG 空态在");
  assert(ctx.view.innerHTML.indexOf("还没有大事记") >= 0, "大事记空态在");
});

// 还原夹具, 后续若再跑前面的用例不受污染。
store.setItem("rp_wire_cg_v1", ORIG.cg);
store.setItem("nd_cg_art_v1", ORIG.art);
store.setItem("rp_wire_diary_v1", ORIG.diary);

console.log("PASS:", n, "项");
