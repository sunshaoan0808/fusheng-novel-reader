const fs = require("fs"), vm = require("vm");
const WWW = fs.existsSync("assets/www") ? "assets/www" : "www";
const { APP_FILES: __APP_FILES, appSource: __appSource } = require("./lib_appsrc.js"); /* v41: app.js 拆分后按加载顺序取全部分段 */
// 回归: 聊天壁纸上传/优先级/按聊天隔离
function mkEl(){
return {innerHTML: "", textContent: "", value: "", checked: false,
classList: {add(){}, remove(){}, toggle(){}, contains(){ return false;}},
style: {}, dataset: {},
querySelector(){ return null;}, querySelectorAll(){ return [];},
addEventListener(){}, removeEventListener(){}, appendChild(){}, remove(){},
insertAdjacentHTML(){}, setAttribute(){}, getAttribute(){ return null;}, removeAttribute(){},
closest(){ return null;}, scrollTo(){}, focus(){}, click(){},
getBoundingClientRect(){ return {left:0,top:0,right:0,bottom:0,width:0,height:0};}};
}
const els = {};
const ls = (function(){ const m = {}; return {
getItem: k => (k in m? m[k]: null),
setItem: (k, v) => { m[k] = String(v);},
removeItem: k => { delete m[k];},
key: i => Object.keys(m)[i] || null,
get length(){ return Object.keys(m).length;}};})();
const idbData = {};
const RP_STORE = {
  getItemAsync: (k)=>Promise.resolve(k in idbData ? idbData[k] : null),
  setItemAsync: (k,v)=>{ idbData[k]=String(v); return Promise.resolve(); },
  removeItemAsync: (k)=>{ delete idbData[k]; return Promise.resolve(); },
};
const document = {
body: mkEl(),
activeElement: null,
getElementById: id => els[id] || (els[id] = mkEl()),
querySelector: sel => {
const mm = String(sel).match(/^#([\w-]+)$/);
if(!mm) return null;
return els[mm[1]] || (els[mm[1]] = mkEl());
},
querySelectorAll: () => [],
createElement: () => mkEl(),
};
const ctx = {localStorage: ls, document, console, RP_STORE,
alert(){}, confirm(){ return true;}, prompt(){ return null;},
setTimeout: () => 0, clearTimeout(){},
setInterval: ()=>0, clearInterval(){},
fetch: () => Promise.reject(new Error("no net")),
scrollTo(){}, devicePixelRatio: 2};
ctx.window = ctx; ctx.globalThis = ctx;
vm.createContext(ctx);
for(const f of ["data.js", "icons.js", "rp/prompt.js", "rp/persona.js",
"rp/memory.js", "rp/tasks.js", "rp/cardwriter.js", "rp/ooc.js", "rp/chat.js",
"rp/group.js", "rp/cardexport.js", "rp/cardimport.js", "rp/traverse.js", "rp/traverse2.js", "rp/escutil.js", "rp/theme.js", ...__APP_FILES(WWW)]){
vm.runInContext(fs.readFileSync(WWW+"/" + f, "utf8"), ctx, {filename: f});
}
let pass = 0, fail = 0;
const t = (n, c) => { c? pass++: (fail++, console.log("FAIL:", n)); };
const run = (code)=> vm.runInContext(code, ctx);
const runA = (code)=> vm.runInContext(`(async()=>{${code}})()`, ctx);

(async ()=>{
// ---------- wallStoreKey 按聊天隔离 ----------
run('CHAT={mode:"single",runId:"r1",name:"林黛玉"}');
const k1 = run("wallStoreKey()");
run('CHAT={mode:"single",runId:"r1",name:"贾宝玉"}');
const k2 = run("wallStoreKey()");
run('CHAT={mode:"group",runId:"r1",members:["林黛玉","贾宝玉"]}');
const k3 = run("wallStoreKey()");
t("wallpaper: 单聊各人 key 不同", k1 !== k2 && k1.indexOf("nd_wallpaper_") === 0);
t("wallpaper: 单聊/群聊 key 不同", k1 !== k3);

// ---------- pickChatBgURL 优先级 ----------
run('CHAT={mode:"single",runId:"r1",name:"林黛玉"}');
run("WALL_MEM={}");
const dflt = run("pickChatBgURL()");
t("wallpaper: 无壁纸无卡 bg 回退默认图", dflt === "bg/chat_night.jpg");
run('WALL_MEM[chatHistKey()]="data:image/jpeg;base64,AAA"');
t("wallpaper: 上传壁纸优先级最高", run("pickChatBgURL()") === "data:image/jpeg;base64,AAA");
run("WALL_MEM={}");

// ---------- warmWallpaper: IDB 回填内存（老版本纯字符串兼容） ----------
const wk = run("wallStoreKey()");
idbData[wk] = "data:image/jpeg;base64,BBB";
run("WALL_MEM={}");
await runA("await warmWallpaper()");
t("warmWallpaper: 老字符串兼容为对象", run("getWallOpts().url") === "data:image/jpeg;base64,BBB");
t("warmWallpaper: 回填后选中壁纸", run("pickChatBgURL()") === "data:image/jpeg;base64,BBB");

// ---------- saveWallpaper 双写（JSON 存 url+dim+blur） ----------
await runA('await saveWallpaper("data:image/jpeg;base64,CCC", {dim:30, blur:6})');
t("saveWallpaper: 内存即时生效", run("pickChatBgURL()") === "data:image/jpeg;base64,CCC");
const saved = JSON.parse(idbData[run("wallStoreKey()")]);
t("saveWallpaper: IDB 落盘带参数", saved.url === "data:image/jpeg;base64,CCC" && saved.dim === 30 && saved.blur === 6);

// ---------- wallFilterCSS ----------
t("filter: 暗度30+模糊6", run('wallFilterCSS({dim:30,blur:6})') === "brightness(0.70) blur(6px)");
t("filter: 全0返回空", run('wallFilterCSS({dim:0,blur:0})') === "");
t("filter: null 返回空", run('wallFilterCSS(null)') === "");
t("filter: 上限钳制", run('wallFilterCSS({dim:99,blur:99})') === "brightness(0.30) blur(12px)");

// ---------- clearWallpaperUI 清除 ----------
ctx.alert = ()=>{};
await runA("await clearWallpaperUI()");
t("clearWallpaper: 内存清除", run("getWallOpts()") === null);
t("clearWallpaper: IDB 清除", !(run("wallStoreKey()") in idbData));
t("clearWallpaper: 清除后回退默认", run("pickChatBgURL()") === "bg/chat_night.jpg");

// ---------- 全局壁纸 ----------
await runA("await saveGlobalWallpaper('data:image/jpeg;base64,GGG', {dim:20, blur:4})");
t("全局壁纸: 内存即时生效", run("pickChatBgURL()") === "data:image/jpeg;base64,GGG");
t("全局壁纸: IDB 落盘", (()=>{ const v = JSON.parse(idbData["nd_wallpaper_global"]||"null");
  return v && v.url === "data:image/jpeg;base64,GGG" && v.dim === 20 && v.blur === 4; })());
await runA("await saveWallpaper('data:image/jpeg;base64,CCC', {dim:0, blur:0})");
t("单聊优先于全局", run("pickChatBgURL()") === "data:image/jpeg;base64,CCC");
t("全局滤镜生效", run("wallFilterCSS(getGlobalWallOpts())") === "brightness(0.80) blur(4px)");
await runA("await clearWallpaperUI()");
t("清除单聊后回退全局", run("pickChatBgURL()") === "data:image/jpeg;base64,GGG");
await runA("await clearGlobalWallpaper()");
t("清除全局后回退默认", run("pickChatBgURL()") === "bg/chat_night.jpg");
await runA("await warmGlobalWall(); await warmGlobalWall();");
t("warmGlobalWall 幂等", run("getGlobalWallOpts()") === null);

/* ---------- 背景来源（2026-10-25 壁纸跟随主题） ---------- */
await runA("await saveGlobalWallpaper('data:image/jpeg;base64,GGG')");
t("保存全局图自动选用自定义", run("RP_THEME.getBgMode()") === "custom" && run("pickChatBgURL()") === "data:image/jpeg;base64,GGG");
t("跟随主题时全局图不压主题", run("RP_THEME.setBgMode('theme')") === "theme" && run("pickChatBgURL()") === "bg/chat_night.jpg");
t("切回自定义全局图再生效", run("RP_THEME.setBgMode('custom')") === "custom" && run("pickChatBgURL()") === "data:image/jpeg;base64,GGG");
await runA("await clearGlobalWallpaper()"); run("RP_THEME.setBgMode('theme')");

/* ---------- 单聊主题壁纸（2026-10-25：不上传图也能选主题壁纸） ---------- */
await runA("await saveGlobalWallpaper('data:image/jpeg;base64,GGG')"); /* 来源=自定义 */
await runA("await saveWallpaperTheme('songyan')");
t("单聊主题壁纸: 解析为黛青渐变", (()=>{ const r = run("resolveChatBg()"); return r && r.type === "gradient" && r.id === "daiqing"; })());
t("单聊主题壁纸: 图URL为空走渐变", run("pickChatBgURL()") === "");
await runA("await saveWallpaperTheme('moye')");
t("单聊墨夜壁纸: 跳过来源层回默认图", run("pickChatBgURL()") === "bg/chat_night.jpg");
await runA("await clearWallpaperUI()");
t("清除单聊主题壁纸: 回退全局自定义", run("pickChatBgURL()") === "data:image/jpeg;base64,GGG");
await runA("await clearGlobalWallpaper()"); run("RP_THEME.setBgMode('theme')");
run("globalWallpaperEditor()");
t("全局编辑器标题", /全局壁纸/.test(run("titleEl.innerHTML")));
run("wallpaperEditor()");
t("单聊编辑器标题不变", /聊天壁纸/.test(run("titleEl.innerHTML")) && !/全局/.test(run("titleEl.innerHTML")));

/* ---------- 内置图白名单严格化（2026-12-18 审计修正①：堵段内 .. 穿越） ----------
 * WALL_BUILTIN_RE / WP_URL_RE 旧段 [A-Za-z0-9._-]+ 会放行 `bg/../x`、
 * `assets/themes/../cfg`；收紧后段内禁段首点/连续点/尾点。 */
t("白名单: 现有 bg/ 资产仍放行", run("safeWallUrl('bg/chat_night.jpg')") === "bg/chat_night.jpg"
  && run("safeWallUrl('bg/splash.jpg')") === "bg/splash.jpg");
t("白名单: 主题包壁纸/头像/缩略图仍放行", run("safeWallUrl('assets/themes/nixiao/wall.webp')") === "assets/themes/nixiao/wall.webp"
  && run("safeWallUrl('assets/themes/suzhou/wall-thumb.webp')") === "assets/themes/suzhou/wall-thumb.webp");
t("白名单: bg 段内 .. 穿越拒绝", ["bg/../x", "bg/..", "bg/.", "bg/.hidden", "bg/a..b.jpg", "bg/x."].every(
  p => run("safeWallUrl('" + p + "')") === ""));
t("白名单: 主题包段内 .. 穿越拒绝", ["assets/themes/../cfg", "assets/themes/nixiao/../../theme.css",
  "assets/themes/.x/wall.webp", "assets/themes/nixiao/.webp", "assets/themes/a..b/wall.webp",
  "assets/themes/nixiao/wall.webp/"].every(p => run("safeWallUrl('" + p + "')") === ""));
t("白名单: theme.js safeWpUrl 同口径", run("RP_THEME.safeWpUrl('bg/../x')") === ""
  && run("RP_THEME.safeWpUrl('assets/themes/../cfg')") === ""
  && run("RP_THEME.safeWpUrl('assets/themes/nixiao/wall.webp')") === "assets/themes/nixiao/wall.webp");
t("白名单: 非法值进 sanitizeWp 回落 auto", (()=>{ const o = run("RP_THEME.sanitizeWp({kind:'image', url:'bg/../evil'})");
  return o && o.kind === "auto"; })());

/* Release timer, decoder and persistence independently, with real navigation tokens. */
const selectA = 'CHAT={mode:"single",runId:"wall",name:"A"}';
const selectB = 'CHAT={mode:"single",runId:"wall",name:"B"}';
const oldA = 'data:image/jpeg;base64,OLDa', oldB = 'data:image/jpeg;base64,OLDb';
const uploaded = 'data:image/jpeg;base64,NEW';
run(selectA);
const keyA = run('wallStoreKey()');
await ctx.saveWallpaper(oldA);
run(selectB);
const keyB = run('wallStoreKey()');
await ctx.saveWallpaper(oldB);
const globalKey = 'nd_wallpaper_global';
await ctx.saveGlobalWallpaper(oldB);
const originalWallEditor = ctx.wallpaperEditor;
const events = [];
ctx.wallpaperEditor = scope => { events.push('editor:' + (scope || 'chat')); return originalWallEditor(scope); };
ctx.rpToast = msg => events.push(msg);
run('paintChatBg = () => window.onWallPaint()');
ctx.onWallPaint = () => events.push('paint');
const enterA = () => { run(selectA); originalWallEditor('chat'); events.length = 0; };
const leaveForB = () => { run(selectB + '; __navSeq++'); originalWallEditor('chat'); };
const flush = () => new Promise(resolve => setImmediate(resolve));
let timer, reader, image;
ctx.setTimeout = (fn, ms) => { if (ms === 400) timer = fn; return 0; };
ctx.FileReader = function(){ reader = this; this.readAsDataURL = () => {}; };
ctx.Image = function(){ image = this; this.naturalWidth = this.naturalHeight = 100; };
const createElement = document.createElement;
document.createElement = tag => tag === 'canvas' ? {getContext: () => ({drawImage(){}}), toDataURL: () => uploaded} : createElement(tag);
const startUpload = () => ctx.uploadWallpaperUI({files: [{type: 'image/png'}], value: 'selected'});
const startSlider = () => {
  document.getElementById('wall_dim').value = '44';
  document.getElementById('wall_blur').value = '5';
  ctx.wallOptUI();
};
const disk = key => JSON.parse(idbData[key] || 'null');
enterA(); startSlider(); leaveForB(); timer(); await flush();
t('滑杆延迟提交只写 A，B 的内存与盘值不变', disk(keyA).dim === 44 && disk(keyA).blur === 5 && disk(keyB).dim === 0 && run('getWallOpts().dim') === 0);
enterA(); await ctx.saveWallpaper(oldA); startSlider(); originalWallEditor('global'); timer(); await flush();
t('切到全局编辑器不串写全局键', disk(keyA).dim === 44 && disk(globalKey).dim === 0);
enterA(); startUpload(); leaveForB(); reader.onload(); image.onload(); await flush();
t('上传读图晚到只写 A，不覆盖 B', disk(keyA).url === uploaded && disk(keyB).url === oldB && run('getWallOpts().url') === oldB);
t('上传离开后不提示不重绘', events.length === 0);
enterA(); startUpload(); reader.onload(); image.onload(); await flush();
t('不离开时上传照常提交并反馈', disk(keyA).url === uploaded && events.join(',') === '壁纸已更换,editor:chat');
enterA();
const setWall = RP_STORE.setItemAsync;
let release;
RP_STORE.setItemAsync = (k,v) => new Promise(resolve => { release = () => resolve(setWall(k,v)); });
const themePending = ctx.setChatWallThemeUI('songyan');
await flush(); leaveForB(); release(); await themePending;
RP_STORE.setItemAsync = setWall;
t('主题晚到只写 A，不重绘 B', disk(keyA).wpTheme === 'songyan' && disk(keyB).url === oldB && events.length === 0);

/* Rejection must leave the last committed wallpaper, and must not announce success. */
enterA(); await ctx.saveWallpaper(oldA);
RP_STORE.setItemAsync = async () => { throw new Error('write denied'); };
startUpload(); reader.onload(); image.onload(); await flush();
t('上传拒写：旧图内存与盘值一致，只提示失败', disk(keyA).url === oldA && run('getWallOpts().url') === oldA && events.join(',') === '壁纸保存失败，请重试');
RP_STORE.setItemAsync = setWall;
events.length = 0;
startUpload(); reader.onload(); image.onload(); await flush();
t('上传拒写后重试成功', disk(keyA).url === uploaded && events.includes('壁纸已更换'));

const removeWall = RP_STORE.removeItemAsync;
RP_STORE.removeItemAsync = async () => { throw new Error('remove denied'); };
events.length = 0;
await ctx.clearWallpaperUI();
t('清除拒绝：旧图内存与盘值一致，只提示失败', disk(keyA)?.url === uploaded && run('getWallOpts()?.url') === uploaded && events.join(',') === '壁纸清除失败，请重试');
RP_STORE.removeItemAsync = removeWall;
events.length = 0;
await ctx.clearWallpaperUI();
t('清除拒绝后重试成功', disk(keyA) === null && run('getWallOpts()') === null && events.includes('已恢复默认壁纸'));

enterA(); await ctx.saveWallpaper(oldA);
let rejectFirst, calls = 0;
RP_STORE.setItemAsync = (k, v) => ++calls === 1 ? new Promise((_, reject) => { rejectFirst = reject; }) : setWall(k, v);
const first = ctx.saveWallpaper(uploaded);
await flush();
const second = ctx.saveWallpaper(oldB);
await flush();
t('同键后写等待前写，未确认数据不入预览缓存', calls === 1 && run('getWallOpts().url') === oldA);
rejectFirst(new Error('old write denied'));
t('前写失败不回滚同键后写', await first === false && await second === true && disk(keyA).url === oldB && run('getWallOpts().url') === oldB);
RP_STORE.setItemAsync = setWall;

enterA();
RP_STORE.setItemAsync = async () => { throw new Error('adjust denied'); };
startSlider();
t('滑杆修改时先预览', document.getElementById('wall_preview').style.filter === 'brightness(0.56) blur(5px)');
timer(); await flush();
t('滑杆拒写后恢复已提交滤镜及输入', document.getElementById('wall_preview').style.filter === '' && +document.getElementById('wall_dim').value === 0 && disk(keyA).dim === 0 && events.includes('壁纸调整未保存，请重试'));
RP_STORE.setItemAsync = setWall;

originalWallEditor('global'); events.length = 0;
RP_STORE.setItemAsync = async () => { throw new Error('global write denied'); };
startUpload(); reader.onload(); image.onload(); await flush();
t('全局上传拒写也保留原图且只报失败', disk(globalKey).url === oldB && run('getGlobalWallOpts().url') === oldB && events.join(',') === '壁纸保存失败，请重试');
RP_STORE.setItemAsync = setWall;
RP_STORE.removeItemAsync = async () => {}; // 后端吞错且仍能读到旧图
events.length = 0;
await ctx.clearWallpaperUI();
t('删除兑现但旧值仍可读取时不宣告成功', disk(globalKey).url === oldB && run('getGlobalWallOpts().url') === oldB && events.join(',') === '壁纸清除失败，请重试');
RP_STORE.removeItemAsync = removeWall;

console.log(`wallpaper: ${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
})().catch(e=>{ console.log("ERROR:", e.message); process.exit(1); });
