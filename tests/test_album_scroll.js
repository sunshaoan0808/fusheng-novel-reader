const fs = require("fs"), vm = require("vm");
const WWW = fs.existsSync("assets/www") ? "assets/www" : "www";
const { APP_FILES: __APP_FILES } = require("./lib_appsrc.js");
// 回归（2026-11-28 真机实报）：记忆事件簿里点事件（置顶/永久/删除/筛选）
// 会弹回页面最前面。根因：这些动作都调 renderAlbum() 全量重渲，而它结尾
// 无条件 window.scrollTo(0,0)。修法：同簿重渲保留滚动位置；从编辑表单
// 返回时恢复进表单前存的位置；首次打开/换一本仍从顶部开始。
function mkEl(){
return {innerHTML: "", textContent: "", value: "", checked: false, tagName: "", scrollTop: 0,
classList: {add(){}, remove(){}, toggle(){}, contains(){ return false; }},
style: {}, dataset: {},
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
const ctx = {localStorage, document, console,
alert(){}, confirm(){ return true; }, prompt(){ return null; },
setTimeout: () => 0, clearTimeout(){}, setInterval: () => 1, clearInterval(){},
fetch: () => Promise.reject(new Error("no net")),
scrollTo(x, y){ scrollCalls.push([x, y]); ctx.scrollY = y; }, scrollY: 0,
devicePixelRatio: 2, innerHeight: 800, location: {reload(){}}};
ctx.window = ctx; ctx.globalThis = ctx;
vm.createContext(ctx);
for(const f of ["data.js", "icons.js", "rp/prompt.js", "rp/persona.js",
"rp/memory.js", "rp/tasks.js", "rp/cardwriter.js", "rp/ooc.js", "rp/chat.js",
"rp/group.js", "rp/traverse.js", "rp/escutil.js", ...__APP_FILES(WWW)]){
vm.runInContext(fs.readFileSync(WWW + "/" + f, "utf8"), ctx, {filename: f});
}
let pass = 0, fail = 0;
const t = (n, c) => { c ? pass++ : (fail++, console.log("FAIL:", n)); };
const run = (code) => vm.runInContext(code, ctx);
const lastScroll = () => scrollCalls[scrollCalls.length - 1];

/* 首次打开：从顶部开始 */
run(`openAlbum("r1", "林黛玉")`);
t("首次打开滚到顶部", JSON.stringify(lastScroll()) === "[0,0]");

/* 用户滑到列表深处，点「置顶」等动作触发同簿重渲：位置保留 */
ctx.scrollY = 640; els["view"].scrollTop = 640;
run("renderAlbum()");
t("同簿重渲不弹回顶部", JSON.stringify(lastScroll()) === "[0,640]");
t("同簿重渲 view.scrollTop 恢复", els["view"].scrollTop === 640);

/* 再滑一段，再重渲：跟随新位置 */
ctx.scrollY = 900; els["view"].scrollTop = 900;
run("renderAlbum()");
t("重渲跟随最新位置", JSON.stringify(lastScroll()) === "[0,900]");

/* 进编辑表单前存位置（模拟 storeForm 存位）→ 表单页位置≈0 → 返回恢复 */
run("__albScrollPos = 900");
ctx.scrollY = 0; els["view"].scrollTop = 0;
run("renderAlbum()");
t("从表单返回恢复进表单前位置", JSON.stringify(lastScroll()) === "[0,900]");
/* 恢复只消费一次：下一次重渲按活位置 */
ctx.scrollY = 120; els["view"].scrollTop = 120;
run("renderAlbum()");
t("存位消费后按活位置", JSON.stringify(lastScroll()) === "[0,120]");

/* 换一本：重新从顶部 */
run(`openAlbum("r1", "贾宝玉")`);
t("换角色重新从顶部", JSON.stringify(lastScroll()) === "[0,0]");

console.log("test_album_scroll: " + pass + " passed, " + fail + " failed");
process.exit(fail ? 1 : 0);
