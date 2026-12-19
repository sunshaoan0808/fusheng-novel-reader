const fs = require("fs"), vm = require("vm");
const WWW = fs.existsSync("assets/www") ? "assets/www" : "www";
const { APP_FILES: __APP_FILES } = require("./lib_appsrc.js");
/* picker 模块打磨回归（polish/picker-qwen, 基线 6cacdc3）：
 * A1 坏数据崩溃 / A2 创建失败静默 / A3 导入读败重选死 / A4 同页重渲弹回顶部。
 * 每条断言先对旧代码打红，修复后转绿；正常路径断言防修过头。 */
function mkEl(){
return {
innerHTML: "", textContent: "", value: "", checked: false, tagName: "", scrollTop: 0,
classList: {add(){}, remove(){}, toggle(){}, contains(){ return false; }},
style: {}, dataset: {}, children: [],
querySelector(){ return null; }, querySelectorAll(){ return []; },
addEventListener(){}, removeEventListener(){}, appendChild(){}, remove(){},
setAttribute(){}, getAttribute(){ return null; }, removeAttribute(){},
closest(){ return null; }, scrollTo(){}, focus(){}, click(){},
getBoundingClientRect(){ return {left:0, top:0, right:0, bottom:0, width:0, height:0}; }};
}
const els = {};
const store = {};
const localStorage = {
getItem: k => (k in store ? store[k] : null),
setItem: (k, v) => { store[k] = String(v); },
removeItem: k => { delete store[k]; },
key: i => Object.keys(store)[i] || null,
get length(){ return Object.keys(store).length; },
};
const document = {
body: mkEl(),
getElementById: id => els[id] || (els[id] = mkEl()),
querySelector: sel => {
const mm = String(sel).match(/^#([\w-]+)$/);
if(!mm) return null;
return els[mm[1]] || (els[mm[1]] = mkEl());
},
querySelectorAll: () => [],
createElement: () => mkEl(),
addEventListener(){},
};
const scrollCalls = [];
const toasts = [];
const ctx = {localStorage, document, console,
alert(){}, confirm(){ return true; }, prompt(){ return null; },
setTimeout: (fn) => { Promise.resolve().then(fn); return 1; }, clearTimeout(){},
setInterval: () => 1, clearInterval(){},
fetch: () => Promise.reject(new Error("no net")),
scrollTo(x, y){ scrollCalls.push([x, y]); ctx.scrollY = y; }, scrollY: 0,
devicePixelRatio: 2, innerHeight: 800, location: {reload(){}}};
ctx.window = ctx; ctx.globalThis = ctx;
ctx.addEventListener = ()=>{}; ctx.removeEventListener = ()=>{};
ctx.rpToast = (m)=>{ toasts.push(String(m)); };
ctx.navigator = {clipboard: null, userAgent: "test"};
/* A5 导出路径桩: 真浏览器有 Blob/URL, 给最小实现让 downloadJson 走真实主路而不是回退分支 */
ctx.Blob = class { constructor(parts){ this.text = String(parts ? parts.join("") : ""); } };
ctx.URL = { createObjectURL: () => "blob:test", revokeObjectURL(){} };
/* FileReader 桩：测试自行触发 onload/onerror */
const readers = [];
ctx.FileReader = class {
constructor(){ readers.push(this); }
readAsText(f){ this._f = f; }
};
vm.createContext(ctx);
for(const f of ["data.js", "icons.js", "rp/prompt.js", "rp/preset.js", "rp/preset_builtin.js", "rp/persona.js",
"rp/memory.js", "rp/tasks.js", "rp/cardwriter.js", "rp/ooc.js", "rp/chat.js",
"rp/group.js", "rp/traverse.js", "rp/escutil.js", "rp/playstats.js", "rp/cardimport.js", "rp/album.js", ...__APP_FILES(WWW)]){
vm.runInContext(fs.readFileSync(WWW + "/" + f, "utf8"), ctx, {filename: f});
}
/* app_prefs.js 在加载期覆盖了 window.rpToast——桩必须在全部模块加载后重挂,
 * 否则 toast 断言全是空记录(修不了也判不红)。 */
ctx.rpToast = (m)=>{ toasts.push(String(m)); };
let pass = 0, fail = 0;
const t = (n, c) => { c ? pass++ : (fail++, console.log("FAIL:", n)); };
const run = (code) => vm.runInContext(code, ctx);
const lastScroll = () => scrollCalls[scrollCalls.length - 1];
const settle = () => new Promise(r=>setImmediate(r));

(async ()=>{

/* ===== A1: 专辑数据缺 cards（坏 JSON/旧版残留/手改）不得崩整页 ===== */
store.nd_albums_v1 = JSON.stringify([{id:"a1", name:"坏册", createdAt:1, updatedAt:1}]); // 无 cards
let threw = null;
try{ run("albumRailHTML()"); }catch(e){ threw = e; }
t("A1 rail 缺 cards 不抛错", threw === null);
t("A1 rail 仍渲染专辑名", threw === null ? String(run("albumRailHTML()")).includes("坏册") : false);
threw = null;
try{ run("albumPage('a1')"); }catch(e){ threw = e; }
t("A1 albumPage 缺 cards 不抛错", threw === null);
threw = null;
try{ run("albumPick('a1')"); }catch(e){ threw = e; }
t("A1 albumPick 缺 cards 不抛错", threw === null);
store.nd_albums_v1 = JSON.stringify([{id:"a2", name:"空卡", cards:null, createdAt:1, updatedAt:1}]);
threw = null;
try{ run("albumRailHTML()"); }catch(e){ threw = e; }
t("A1 rail cards:null 不抛错", threw === null);
store.nd_albums_v1 = JSON.stringify([{id:"a3", name:"脏卡", cards:[null, {runId:"r1", name:null}], createdAt:1, updatedAt:1}]);
threw = null;
try{ run("albumRailHTML()"); }catch(e){ threw = e; }
t("A1 rail cards 含脏条目不抛错", threw === null);
store.nd_albums_v1 = JSON.stringify([{id:"ok", name:"好册", cards:[{runId:"r1", name:"林黛玉"}], createdAt:1, updatedAt:1}]);
t("A1 正常专辑卡数照常显示", String(run("albumRailHTML()")).includes("1 张"));

/* ===== A2: 创建专辑失败必须可见, 不得静默/二次崩 ===== */
const origCreate = run("RP_ALBUM.create");
ctx.__origCreate = origCreate;
run("RP_ALBUM.create = function(){ throw new Error('quota'); };");
run("uiPrompt = ()=>Promise.resolve('临时册');");
toasts.length = 0;
threw = null;
try{ await run("albumCreate()"); await settle(); }catch(e){ threw = e; }
t("A2 创建抛错不向外崩", threw === null);
t("A2 创建失败有可见 toast", toasts.some(x=>/失败/.test(x)));
run("RP_ALBUM.create = function(){ return null; };");
threw = null;
try{ await run("albumCreate()"); await settle(); }catch(e){ threw = e; }
t("A2 创建返回空不崩", threw === null);
run("RP_ALBUM.create = __origCreate;");

/* ===== A3: 导入文件读盘失败要提示并复位, 不许把按钮变死 ===== */
store.nd_albums_v1 = "[]";
readers.length = 0;
const inp = mkEl();
inp.files = [{name:"x.json"}];
ctx.document.__inp = inp;
run("albumImportFile(document.__inp)");
const rd = readers[readers.length - 1];
t("A3 导入挂了 onerror 兜底", !!(rd && typeof rd.onerror === "function"));
toasts.length = 0;
inp.value = "x.json";
if(rd && typeof rd.onerror === "function"){ try{ rd.onerror(); }catch(e){} }
await settle();
t("A3 读败有可见 toast", toasts.some(x=>/失败/.test(x)));
t("A3 读败后 input 复位可重选", inp.value === "");

/* ===== A3b: 正常导入成功路径不回归 ===== */
store.nd_albums_v1 = "[]";
readers.length = 0;
inp.files = [{name:"ok.json"}];
run("albumImportFile(document.__inp)");
const rd2 = readers[readers.length - 1];
rd2.result = JSON.stringify({app:"浮生", kind:"album", version:1, album:{name:"导入册"}, cards:[{runId:"r1", name:"林黛玉", ref:{runId:"r1", name:"林黛玉"}}]});
toasts.length = 0;
try{ rd2.onload(); }catch(e){}
await settle();
t("A3b 导入成功 toast 报张数", toasts.some(x=>/收录 1 张/.test(x)));
t("A3b 导入后专辑落盘", JSON.parse(store.nd_albums_v1).length === 1);

/* ===== A4: 同页重渲不弹回顶部（albumAdd 加卡 / removeCard / rename） ===== */
store.nd_albums_v1 = JSON.stringify([{id:"b1", name:"集卡册", cards:[], createdAt:1, updatedAt:1}]);
run("__scrollKeepReset()");
run("albumPick('b1')");
t("A4 首次进加卡页归零", JSON.stringify(lastScroll()) === "[0,0]");
ctx.scrollY = 500; els["view"] && (els["view"].scrollTop = 500);
run("albumAdd('b1','r1','林黛玉')");
t("A4 加卡重渲保持滚动位置", JSON.stringify(lastScroll()) === "[0,500]");
/* 进 albumPage 首次仍归零; 改名/移除后重渲保持 */
run("__scrollKeepReset()");
run("albumPage('b1')");
t("A4 首次进专辑页归零", JSON.stringify(lastScroll()) === "[0,0]");
ctx.scrollY = 300; els["view"] && (els["view"].scrollTop = 300);
run("RP_ALBUM.rename('b1','改名册'); albumPage('b1')");
t("A4 重渲后保持 300", JSON.stringify(lastScroll()) === "[0,300]");
ctx.scrollY = 120; els["view"] && (els["view"].scrollTop = 120);
run("albumRemoveCard('b1','r1','林黛玉')");
t("A4 移除卡后保持 120", JSON.stringify(lastScroll()) === "[0,120]");
/* 换专辑视同首次进入: 归零 */
store.nd_albums_v1 = JSON.stringify(JSON.parse(store.nd_albums_v1).concat([{id:"b2", name:"另一册", cards:[], createdAt:1, updatedAt:1}]));
run("albumPage('b2')");
t("A4 换专辑重新归零", JSON.stringify(lastScroll()) === "[0,0]");

/* ===== A5: 坏专辑导出不得静默无反馈; 正常导出不回归 ===== */
store.nd_albums_v1 = JSON.stringify([{id:"c1", name:"坏册", cards:null, createdAt:1, updatedAt:1}]);
threw = null; toasts.length = 0;
try{ run("albumExport('c1')"); }catch(e){ threw = e; }
t("A5 坏专辑导出不抛错", threw === null);
t("A5 坏专辑导出有失败提示", toasts.some(x=>/失败/.test(x)));
store.nd_albums_v1 = JSON.stringify([{id:"c2", name:"好册", cards:[{runId:"r1", name:"林黛玉"}], createdAt:1, updatedAt:1}]);
threw = null; toasts.length = 0;
try{ run("albumExport('c2')"); }catch(e){ threw = e; }
t("A5 正常导出不抛错", threw === null);
t("A5 正常导出有成功提示", toasts.some(x=>/已导出/.test(x)));

/* ===== A6: 加卡抛错不得谎报「已经在专辑里了」 ===== */
store.nd_albums_v1 = JSON.stringify([{id:"d1", name:"册", cards:[], createdAt:1, updatedAt:1}]);
const origAdd = run("RP_ALBUM.addCard");
ctx.__origAdd = origAdd;
run("RP_ALBUM.addCard = function(){ throw new Error('boom'); };");
threw = null; toasts.length = 0;
try{ run("albumAdd('d1','r9','路人')"); }catch(e){ threw = e; }
t("A6 加卡抛错不向外崩", threw === null);
t("A6 加卡抛错报失败而非谎报已在专辑", toasts.some(x=>/失败/.test(x)));
run("RP_ALBUM.addCard = __origAdd;");
store.nd_albums_v1 = JSON.stringify([{id:"d2", name:"册2", cards:[], createdAt:1, updatedAt:1}]);
toasts.length = 0; run("albumAdd('d2','r1','林黛玉')");
t("A6 正常加卡报已加入", toasts.some(x=>/已加入/.test(x)));
toasts.length = 0; run("albumAdd('d2','r1','林黛玉')");
t("A6 重复加卡报已在专辑里", toasts.some(x=>/已经在专辑里/.test(x)));

/* ===== A7: setItem 抛错被 album.js 吞掉(配额)时, toast 必须与落盘事实一致 ===== */
store.nd_albums_v1 = JSON.stringify([{id:"e1", name:"册3", cards:[], createdAt:1, updatedAt:1}]);
const origSetItem = localStorage.setItem;
localStorage.setItem = () => { throw new Error("quota"); };
toasts.length = 0; threw = null;
try{ run("albumAdd('e1','r7','写不进')"); }catch(e){ threw = e; }
localStorage.setItem = origSetItem;
t("A7 加卡写败不崩", threw === null);
t("A7 加卡写败不谎报已加入", !toasts.some(x=>/已加入/.test(x)));
t("A7 加卡写败有失败提示", toasts.some(x=>/失败/.test(x)));
/* 导入同题: 内存里建好专辑但落盘被吞 → 不得报「已导入」 */
store.nd_albums_v1 = "[]";
readers.length = 0;
inp.files = [{name:"z.json"}];
localStorage.setItem = () => { throw new Error("quota"); };
run("albumImportFile(document.__inp)");
const rd3 = readers[readers.length - 1];
rd3.result = JSON.stringify({app:"浮生", kind:"album", version:1, album:{name:"配额册"}, cards:[{runId:"r1", name:"甲", ref:{runId:"r1", name:"甲"}}]});
toasts.length = 0;
try{ rd3.onload(); }catch(e){}
localStorage.setItem = origSetItem;
t("A7 导入写败不谎报已导入", !toasts.some(x=>/已导入/.test(x)));
t("A7 导入写败有失败提示", toasts.some(x=>/失败/.test(x)));

console.log("test_picker: " + pass + " passed, " + fail + " failed");
process.exit(fail ? 1 : 0);
})().catch(e=>{ console.log("test_picker harness error:", e && e.stack || e); process.exit(2); });
