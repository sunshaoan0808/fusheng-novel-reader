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
  assert(fs.readFileSync(WWW + "/js/app_plotline.js", "utf8").includes('achvUnlock("plotline_all")'), "终幕解锁");
  assert(fs.readFileSync(WWW + "/style.css", "utf8").includes(".cggrid{"), "图鉴样式");
});

console.log("PASS:", n, "项");
