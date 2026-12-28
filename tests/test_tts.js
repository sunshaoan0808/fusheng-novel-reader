const fs = require("fs"), vm = require("vm");
const WWW = fs.existsSync("assets/www") ? "assets/www" : "www";
const { APP_FILES: __APP_FILES, appSource: __appSource } = require("./lib_appsrc.js"); /* v41: app.js 拆分后按加载顺序取全部分段 */
// P1-1: TTS 语音气泡
function mkEl(){
return {innerHTML: "", textContent: "", value: "", checked: false, tagName: "",
classList: {add(){}, remove(){}, toggle(){}, contains(){ return false;}},
style: {}, dataset: {},
querySelector(){ return null;}, querySelectorAll(){ return [];},
addEventListener(){}, removeEventListener(){}, appendChild(){}, remove(){},
setAttribute(){}, getAttribute(){ return null;}, removeAttribute(){},
closest(){ return null;}, scrollTo(){}, focus(){}, click(){},
getBoundingClientRect(){ return {left:0,top:0,right:0,bottom:0,width:0,height:0};}};
}
const els = {};
const created = [];
const idReg = {};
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
createElement: tag => {
const e = mkEl(); e.tagName = tag; created.push(e);
let _id = "";
Object.defineProperty(e, "id", {get: ()=>_id, set: v=>{ _id = v; idReg[v] = e; }});
return e;
},
};
const DATA = {
index: [{run_id: "r1", novel: "红楼梦", characters: ["林黛玉"], n_chunks: 1}],
runs: {r1: {run_id: "r1", novel: "红楼梦", worldbook: [], relations: [], profiles: []}},
rp_cards: {r1: [{name: "林黛玉", fields: {}}]},
};
const alerts = [];
const ctx = {localStorage, document, console,
alert(m){ alerts.push(String(m)); }, rpToast(m){ alerts.push(String(m)); }, confirm(){ return true;}, prompt(){ return null;},
setTimeout: () => 0, clearTimeout(){}, setInterval: () => 0, clearInterval(){},
fetch: () => Promise.reject(new Error("no net")),
scrollTo(){}, devicePixelRatio: 2};
ctx.window = ctx; ctx.globalThis = ctx; ctx.__DATA__ = DATA;
vm.createContext(ctx);
for(const f of ["data.js", "icons.js", "rp/prompt.js", "rp/persona.js",
"rp/memory.js", "rp/tasks.js", "rp/cardwriter.js", "rp/ooc.js", "rp/chat.js",
"rp/group.js", "rp/traverse.js", "rp/escutil.js", ...__APP_FILES(WWW)]){
vm.runInContext(fs.readFileSync(WWW + "/" + f, "utf8"), ctx, {filename: f});
}
vm.runInContext("window.__DATA__=" + JSON.stringify(DATA), ctx);

let pass = 0, fail = 0;
const t = (n, c) => { c ? pass++ : (fail++, console.log("FAIL:", n)); };

// ---- 时长估算 ----
t("estDur空文本保底2s", vm.runInContext("ttsEstDur('')", ctx) === 2);
t("estDur短文本保底2s", vm.runInContext("ttsEstDur('你好')", ctx) === 2);
t("estDur 10字=3s", vm.runInContext("ttsEstDur('一二三四五六七八九十')", ctx) === 3);
t("estDur 40字=10s", vm.runInContext("ttsEstDur('一'.repeat(40))", ctx) === 10);
// ---- 时长格式化 ----
t("fmtDur 0", vm.runInContext("fmtDur(0)", ctx) === "0:00");
t("fmtDur 9", vm.runInContext("fmtDur(9)", ctx) === "0:09");
t("fmtDur 65", vm.runInContext("fmtDur(65)", ctx) === "1:05");
t("fmtDur 600", vm.runInContext("fmtDur(600)", ctx) === "10:00");
// ---- 图标存在 ----
t("play图标", vm.runInContext("icon('play',13)", ctx).indexOf("<svg") === 0);
t("pause图标", vm.runInContext("icon('pause',13)", ctx).indexOf("<svg") === 0);
// ---- ttsAuto 默认关, 可保存 ----
t("ttsAuto默认false", vm.runInContext("getRpCfg().ttsAuto", ctx) === false);
vm.runInContext("saveRpCfg(Object.assign(getRpCfg(),{ttsAuto:true}))", ctx);
t("ttsAuto保存后true", vm.runInContext("getRpCfg().ttsAuto", ctx) === true);
vm.runInContext("saveRpCfg(Object.assign(getRpCfg(),{ttsAuto:false}))", ctx);
// ---- ttsKey ----
vm.runInContext(`CHAT = {mode:"single", runId:"r1", name:"林黛玉", members:[]}`, ctx);
t("ttsKey格式", vm.runInContext("ttsKey(3)", ctx) === "nd_chat_r1_林黛玉#3");
// ---- P0 TTS 路由隔离：不得跨厂家回退聊天 Key ----
const routeCfg = o => vm.runInContext("ttsRouteCfg(" + JSON.stringify(o) + ")", ctx);
t("TTS路由: 不同地址有base无key不回退聊天Key", (()=>{
  const r = routeCfg({base:"https://chat.test/v1", key:"sk-chat", ttsBase:"https://tts.test/v1", ttsKey:"", ttsModel:"m"});
  return r.base === "https://tts.test/v1" && r.key === "";
})());
t("TTS路由: 有key无base不回退聊天Key", (()=>{
  const r = routeCfg({base:"https://chat.test/v1", key:"sk-chat", ttsKey:"sk-tts", ttsModel:"m"});
  return r.key === "sk-tts";
})());
t("TTS路由: 独立厂家使用自己的base/key", (()=>{
  const r = routeCfg({base:"https://chat.test/v1", key:"sk-chat", ttsBase:"https://tts.test/v1", ttsKey:"sk-tts", ttsModel:"m"});
  return r.base === "https://tts.test/v1" && r.key === "sk-tts";
})());
t("TTS路由: 未指定TTS路由沿用聊天base/key", (()=>{
  const r = routeCfg({base:"https://chat.test/v1", key:"sk-chat", ttsModel:"m"});
  return r.base === "https://chat.test/v1" && r.key === "sk-chat";
})());
// ---- 语音气泡 HTML ----
const bub = vm.runInContext(`voiceBubbleHTML(1, {role:"assistant", content:"你好世界"})`, ctx);
t("气泡有voicebub类", bub.indexOf("voicebub") >= 0);
t("气泡有进度条id", bub.indexOf('id="vbfg-1"') >= 0);
t("气泡有图标id", bub.indexOf('id="vbico-1"') >= 0);
t("气泡有时长", bub.indexOf("0:02") >= 0);
t("气泡调ttsMsg", bub.indexOf("ttsMsg(1)") >= 0);
// ---- L0 自动朗读（2026-11-24）：只念对白抽取 / 分段 / 范围设置 ----
t("ttsDialogText 抽引号对白", vm.runInContext(`ttsDialogText("她望着窗外。「你来了。」他点头，说：“坐吧。”")`, ctx) === "你来了。 坐吧。");
t("ttsDialogText 无引号回落全文", vm.runInContext(`ttsDialogText("她望着窗外，半晌没有说话。")`, ctx) === "她望着窗外，半晌没有说话。");
t("ttsChunkText 长文按句切且不超长", (()=>{ const cs = vm.runInContext(`ttsChunkText("第一句话很短。第二句话也很短！第三句呢？` + "长".repeat(200) + `。", 160)`, ctx); return cs.length >= 2 && cs.every(c => c.length <= 160) && cs.join("") === "第一句话很短。第二句话也很短！第三句呢？" + "长".repeat(200) + "。"; })());
t("ttsChunkText 短文单段", vm.runInContext(`ttsChunkText("就一句。", 160).length`, ctx) === 1);
t("ttsMode默认all", vm.runInContext("getRpCfg().ttsMode", ctx) === "all");
vm.runInContext("saveRpCfg(Object.assign(getRpCfg(),{ttsMode:'dialog'}))", ctx);
t("ttsMode保存后dialog", vm.runInContext("getRpCfg().ttsMode", ctx) === "dialog");
vm.runInContext("saveRpCfg(Object.assign(getRpCfg(),{ttsMode:'all'}))", ctx);
ctx.rpToast = (m)=>alerts.push(String(m)); /* 加载完全部 app 文件后重钉捕获桩（真 rpToast 在假 DOM 里不落 alerts） */
// ---- 无 TTS 配置、无本地语音: 提示去设置 ----
const HKEY = "nd_chat_r1_林黛玉";
store[HKEY] = JSON.stringify([{role:"user", content:"hi", ts:1},{role:"assistant", content:"姑娘好", ts:2}]);
(async ()=>{
await vm.runInContext("ttsMsg(1)", ctx);
t("无配置时提示（原 alert 已换 rpToast）", alerts.some(a=>a.indexOf("设置")>=0));
t("无配置时不进入播放态", vm.runInContext("TTS_PLAY===null", ctx) === true);
// 自动朗读静默性：开自动 + 无任何可用通道 → 不弹窗、不进播放态（防每条回复弹一次窗）
const alertsBefore = alerts.length;
vm.runInContext("saveRpCfg(Object.assign(getRpCfg(),{ttsAuto:true,ttsMode:'dialog'}))", ctx);
await vm.runInContext("autoTtsMsg(1)", ctx);
t("自动朗读无通道时静默", alerts.length === alertsBefore);
t("自动朗读无通道时不进播放态", vm.runInContext("TTS_PLAY===null", ctx) === true);
vm.runInContext("saveRpCfg(Object.assign(getRpCfg(),{ttsAuto:false,ttsMode:'all'}))", ctx);

/* ======== 打磨轮回归（P1 竞态：网络等待期停止/切条目后旧请求不得诈尸起播） ======== */
const flush = ()=> new Promise(r=>setTimeout(r,0));
/* 真环境同款定时器注册表：能断言 interval 是否泄漏 */
const __ivs = new Set(); let __ivSeq = 0;
ctx.setInterval = (fn)=>{ const it = {id: ++__ivSeq, fn}; __ivs.add(it); return it.id; };
ctx.clearInterval = (id)=>{ for(const it of __ivs){ if(it.id===id){ __ivs.delete(it); return; } } };
ctx.__revoked = [];
ctx.URL = {revokeObjectURL(u){ ctx.__revoked.push(u); }};
ctx.__audios = []; ctx.__playOk = true;
vm.runInContext(`Audio = function(url){ this.src=url; this.__paused=false;
  this.play=()=> __playOk ? Promise.resolve() : Promise.reject(new Error("play blocked"));
  this.pause=()=>{ this.__paused=true; };
  __audios.push(this); }`, ctx);
ctx.__ttsCalls = [];
vm.runInContext("RP_NET.tts = (cfg,text,model,voice)=>{ __ttsCalls.push({text,model,voice}); return __ttsStub(cfg,text,model,voice); }", ctx);
function stubTts(fn){ ctx.__ttsStub = fn; ctx.__ttsCalls = []; }
vm.runInContext(`function seededId(i){return ttsCacheId(ttsKey(i),ttsClean(getHistSafe(chatHistKey())[i]),getCfg());}`,ctx);
function seedCacheEmpty(){ vm.runInContext("for(const kk in ttsCache) delete ttsCache[kk]", ctx); ctx.__audios.length = 0; vm.runInContext("ttsStop()", ctx); }
const CFG_REMOTE = {base:"https://t.test/v1", key:"sk-1", ttsModel:"tts-x", ttsVoice:"nova"};
store["nd_api_cfg_v1"] = JSON.stringify(CFG_REMOTE);
store[HKEY] = JSON.stringify([
  {role:"user", content:"hi", ts:1},
  {role:"assistant", content:"姑娘好，今日天气不错。", ts:2},
  {role:"assistant", content:"第二条回复。", ts:3},
  {role:"assistant", content:"第三条回复。", ts:4},
]);

/* P1a 手动远端：网络等待期点停止 → 旧请求回来不得起播（但结果仍入缓存） */
seedCacheEmpty();
{
  let rA; stubTts(()=> new Promise(r=>{ rA = r; }));
  const prA = vm.runInContext("ttsMsg(1)", ctx);
  await flush();
  vm.runInContext("ttsStop()", ctx);
  rA("blob:late");
  await prA;
  t("P1a 远端请求期间停止后不诈尸播放态", vm.runInContext("TTS_PLAY===null", ctx) === true);
  t("P1a 过期结果不创建Audio", ctx.__audios.length === 0);
  t("P1a 过期结果仍入缓存可复用", vm.runInContext("ttsCache[seededId(1)]", ctx) === "blob:late");
}

/* P1b 手动远端：两条并发请求，先到先播，后到时旧音频必须被接管，不得双声道 */
seedCacheEmpty();
{
  let r1, r2, n = 0;
  stubTts(()=> new Promise(r=>{ (n++ === 0) ? (r1 = r) : (r2 = r); }));
  const p1 = vm.runInContext("ttsMsg(1)", ctx);
  await flush();
  const p2 = vm.runInContext("ttsMsg(2)", ctx);
  await flush();
  r1("blob:one"); await flush();
  r2("blob:two"); await flush();
  await p1; await p2;
  const active = ctx.__audios.filter(a=>!a.__paused).length;
  t("P1b 并发请求不起双声道(活跃Audio≤1)", active <= 1);
  t("P1b 当前播放是后点的条目", vm.runInContext("TTS_PLAY && TTS_PLAY.key===ttsKey(2)", ctx) === true);
  vm.runInContext("ttsStop()", ctx);
}

/* P1c 自动朗读远端：同族代际守卫 + 正常路径/ttsVoice 透传 */
seedCacheEmpty();
vm.runInContext("saveRpCfg(Object.assign(getRpCfg(),{ttsAuto:true}))", ctx);
{
  let rA; stubTts(()=> new Promise(r=>{ rA = r; }));
  vm.runInContext("autoTtsMsg(3)", ctx);
  await flush();
  vm.runInContext("ttsStop()", ctx);
  rA("blob:auto"); await flush();
  t("P1c 自动远端停止后不诈尸", vm.runInContext("TTS_PLAY===null", ctx) === true);
  t("P1c 自动远端过期不建Audio", ctx.__audios.length === 0);
  /* 清掉旧代码的诈尸播放态，再验正常路径 */
  vm.runInContext("ttsStop()", ctx); await flush();
  /* 正常路径：不被停止时应进播放态，且音色设置透传 */
  let rB; stubTts(()=> new Promise(r=>{ rB = r; }));
  vm.runInContext("autoTtsMsg(3)", ctx);
  await flush();
  rB("blob:auto2"); await flush();
  t("P1c 自动远端未停止时正常起播", vm.runInContext("TTS_PLAY && TTS_PLAY.key===ttsKey(3)", ctx) === true);
  t("P1c ttsVoice 设置透传", ctx.__ttsCalls.length > 0 && ctx.__ttsCalls[ctx.__ttsCalls.length-1].voice === "nova");
  vm.runInContext("ttsStop()", ctx);
}
vm.runInContext("saveRpCfg(Object.assign(getRpCfg(),{ttsAuto:false}))", ctx);

/* P2a 手动远端：旧请求失败时不得清掉已开始的新播放态/弹旧错 */
seedCacheEmpty();
ctx.__playOk = true;
{
  let rejA; stubTts(()=> new Promise((_, rej)=>{ rejA = rej; }));
  const pA = vm.runInContext("ttsMsg(1)", ctx);
  await flush();
  vm.runInContext('ttsCache[seededId(2)]="blob:two"', ctx);
  const pB = vm.runInContext("ttsMsg(2)", ctx);
  await flush(); await pB;
  t("P2a setup 新播放已开始", vm.runInContext("TTS_PLAY && TTS_PLAY.key===ttsKey(2)", ctx) === true);
  const alertsN = alerts.length;
  rejA(new Error("net down")); await pA; await flush();
  t("P2a 旧请求失败不清掉新播放态", vm.runInContext("TTS_PLAY && TTS_PLAY.key===ttsKey(2)", ctx) === true);
  t("P2a 旧请求失败不弹旧错误", alerts.length === alertsN);
  vm.runInContext("ttsStop()", ctx);
}

/* P2b 自动远端：旧 play() 拒绝不得掐掉已开始的新播放 */
seedCacheEmpty();
ctx.__playOk = true;
{
  const savedAudio = ctx.Audio;
  ctx.__playHandles = [];
  vm.runInContext(`Audio = function(url){ this.src=url; this.__paused=false;
    this.play=()=> new Promise((res,rej)=>{ __playHandles.push({audio:this,res,rej}); });
    this.pause=()=>{ this.__paused=true; }; __audios.push(this); }`, ctx);
  vm.runInContext("saveRpCfg(Object.assign(getRpCfg(),{ttsAuto:true}))", ctx);
  stubTts(()=> Promise.resolve("blob:auto-stale"));
  vm.runInContext("autoTtsMsg(3)", ctx);
  await flush(); await flush();
  t("P2b setup 自动播放等待中", ctx.__playHandles.length === 1 && vm.runInContext("TTS_PLAY && TTS_PLAY.key===ttsKey(3)", ctx) === true);
  vm.runInContext('ttsCache[seededId(2)]="blob:two"', ctx);
  const pB = vm.runInContext("ttsMsg(2)", ctx);
  await flush();
  t("P2b setup 新播放已接管", vm.runInContext("TTS_PLAY && TTS_PLAY.key===ttsKey(2)", ctx) === true);
  ctx.__playHandles[0].rej(new Error("play aborted")); await flush(); await flush();
  t("P2b 旧 play 拒绝不掐新播放", vm.runInContext("TTS_PLAY && TTS_PLAY.key===ttsKey(2)", ctx) === true);
  if(ctx.__playHandles[1]) ctx.__playHandles[1].res();
  await pB; await flush();
  vm.runInContext("ttsStop()", ctx);
  ctx.Audio = savedAudio;
  vm.runInContext("saveRpCfg(Object.assign(getRpCfg(),{ttsAuto:false}))", ctx);
}

/* P3 失败路径资源泄漏 + 气泡状态复位 */
function mkPaintEl(){
  const cls = new Set();
  return {innerHTML:"", textContent:"", style:{},
    classList:{add(c){cls.add(c);}, remove(c){cls.delete(c);}, contains(c){return cls.has(c);}, toggle(){}}};
}
function seedBubbleDom(idx){
  const b = mkPaintEl(), ic = mkPaintEl(), fg = mkPaintEl();
  els["vb-" + idx] = b; els["vbico-" + idx] = ic; els["vbfg-" + idx] = fg;
  return {b, ic, fg};
}
const ICON_PLAY = vm.runInContext("icon('play',14)", ctx);

/* P3a 远端 play() 拒绝：清 interval、气泡复位、仍提示错误 */
seedCacheEmpty();
ctx.__playOk = false;
{
  vm.runInContext('ttsCache[seededId(1)]="blob:reject"', ctx);
  const d = seedBubbleDom(1);
  const alertsN = alerts.length;
  await vm.runInContext("ttsMsg(1)", ctx);
  t("P3a play拒绝后interval不泄漏", __ivs.size === 0);
  t("P3a play拒绝后不残留播放态", vm.runInContext("TTS_PLAY===null", ctx) === true);
  t("P3a play拒绝后气泡复位", !d.b.classList.contains("playing") && d.ic.innerHTML === ICON_PLAY);
  t("P3a play拒绝仍有错误提示", alerts.length > alertsN);
  __ivs.clear();
  ctx.__playOk = true;
}

/* P3b 本地 speak 同步抛错：清 interval、气泡复位、仍提示错误 */
seedCacheEmpty();
store["nd_api_cfg_v1"] = JSON.stringify({});
{
  ctx.SpeechSynthesisUtterance = function(text){ this.text = text; };
  ctx.speechSynthesis = { getVoices(){ return []; }, speak(){ throw new Error("no voice"); }, cancel(){} };
  const d = seedBubbleDom(1);
  const alertsN = alerts.length;
  await vm.runInContext("ttsMsg(1)", ctx);
  t("P3b 本地speak抛错后interval不泄漏", __ivs.size === 0);
  t("P3b 本地speak抛错后不残留播放态", vm.runInContext("TTS_PLAY===null", ctx) === true);
  t("P3b 本地speak抛错后气泡复位", !d.b.classList.contains("playing") && d.ic.innerHTML === ICON_PLAY);
  t("P3b 本地speak抛错仍有错误提示", alerts.length > alertsN);
  __ivs.clear();
  delete ctx.speechSynthesis; delete ctx.SpeechSynthesisUtterance;
  store["nd_api_cfg_v1"] = JSON.stringify(CFG_REMOTE);
}

/* P4 切换条目/停止时旧气泡必须复位，不得残留 playing */
seedCacheEmpty();
ctx.__playOk = true;
{
  vm.runInContext('ttsCache[seededId(1)]="blob:one"; ttsCache[seededId(2)]="blob:two"', ctx);
  const d1 = seedBubbleDom(1), d2 = seedBubbleDom(2);
  const p1 = vm.runInContext("ttsMsg(1)", ctx); await flush(); await p1;
  t("P4 setup 第一条气泡在播放态", d1.b.classList.contains("playing"));
  const p2 = vm.runInContext("ttsMsg(2)", ctx); await flush(); await p2;
  t("P4 切条后当前播放为第二条", vm.runInContext("TTS_PLAY && TTS_PLAY.key===ttsKey(2)", ctx) === true);
  t("P4 旧气泡移出playing类", !d1.b.classList.contains("playing"));
  t("P4 旧气泡图标/进度复位", d1.ic.innerHTML === ICON_PLAY && d1.fg.style.transform === "scaleX(0)");
  t("P4 新气泡在播放态", d2.b.classList.contains("playing"));
  vm.runInContext("ttsStop()", ctx);
  t("P4 直接ttsStop也复位当前气泡", !d2.b.classList.contains("playing") && d2.ic.innerHTML === ICON_PLAY);
}

/* P5a 本地旧 utterance 迟到 onend/onerror 不得掐掉重播的新实例 */
seedCacheEmpty();
store["nd_api_cfg_v1"] = JSON.stringify({});
{
  ctx.__utters = [];
  ctx.SpeechSynthesisUtterance = function(text){ this.text = text; ctx.__utters.push(this); };
  ctx.speechSynthesis = { getVoices(){ return []; }, speak(u){ ctx.__lastSpoken = u; }, cancel(){} };
  await vm.runInContext("ttsMsg(1)", ctx);
  const oldU = ctx.__utters[0];
  t("P5a setup 本地首播有utterance", !!oldU && vm.runInContext("TTS_PLAY && TTS_PLAY.local", ctx) === true);
  vm.runInContext("ttsStop()", ctx);
  await vm.runInContext("ttsMsg(1)", ctx);
  t("P5a setup 重播进行中", vm.runInContext("TTS_PLAY && TTS_PLAY.key===ttsKey(1)", ctx) === true);
  if(oldU.onend) oldU.onend();
  t("P5a 旧utterance迟到onend不掐新播放", vm.runInContext("TTS_PLAY && TTS_PLAY.key===ttsKey(1)", ctx) === true);
  if(oldU.onerror) oldU.onerror();
  t("P5a 旧utterance迟到onerror不掐新播放", vm.runInContext("TTS_PLAY && TTS_PLAY.key===ttsKey(1)", ctx) === true);
  vm.runInContext("ttsStop()", ctx);
  delete ctx.speechSynthesis; delete ctx.SpeechSynthesisUtterance;
  store["nd_api_cfg_v1"] = JSON.stringify(CFG_REMOTE);
}

/* P5b 远端旧 Audio 迟到 onended 不得掐新播放，且 ttsStop 摘除事件处理器 */
seedCacheEmpty();
ctx.__playOk = true;
{
  vm.runInContext('ttsCache[seededId(1)]="blob:one"; ttsCache[seededId(2)]="blob:two"', ctx);
  const p1 = vm.runInContext("ttsMsg(1)", ctx); await flush(); await p1;
  const a1 = ctx.__audios[0];
  const oldEnded = a1.onended, oldTick = a1.ontimeupdate;
  const p2 = vm.runInContext("ttsMsg(2)", ctx); await flush(); await p2;
  const a2 = ctx.__audios[1];
  t("P5b setup 新音频主导播放", vm.runInContext("TTS_PLAY && TTS_PLAY.audio===__audios[1]", ctx) === true);
  if(oldEnded) oldEnded();
  t("P5b 旧音频迟到onended不掐新播放", vm.runInContext("TTS_PLAY && TTS_PLAY.audio===__audios[1]", ctx) === true && a2.__paused === false);
  t("P5b ttsStop摘除旧音频事件处理器", a1.onended === null && a1.ontimeupdate === null);
  vm.runInContext("ttsStop()", ctx);
}

/* P6 ttsChunkText 边界：纯空白不出空段、超长段不切坏代理对 */
t("P6 纯空白文本不分段", vm.runInContext('ttsChunkText([32,32,10,9,32].map(c=>String.fromCharCode(c)).join(""), 160).length', ctx) === 0);
t("P6 空文本不分段", vm.runInContext('ttsChunkText("", 160).length', ctx) === 0);
t("P6 超长emoji段不切坏代理对", (()=>{
  const src = "😀".repeat(20);
  const cs = vm.runInContext('ttsChunkText("' + "😀".repeat(20) + '", 5)', ctx);
  return cs.join("") === src
    && cs.every(c => c.length > 0 && c.length <= 6 && !/[\uD800-\uDBFF]$/.test(c) && !/^[\uDC00-\uDFFF]/.test(c));
})());

/* P7 自动远端 blob URL 不缓存，停止/播完必须 revoke，避免长聊天泄漏 */
seedCacheEmpty();
ctx.__playOk = true;
ctx.__revoked.length = 0;
vm.runInContext("saveRpCfg(Object.assign(getRpCfg(),{ttsAuto:true}))", ctx);
{
  stubTts(()=> Promise.resolve("blob:auto-stop"));
  vm.runInContext("autoTtsMsg(3)", ctx);
  await flush(); await flush();
  t("P7 setup 自动远端起播", vm.runInContext("TTS_PLAY && TTS_PLAY.key===ttsKey(3)", ctx) === true);
  vm.runInContext("ttsStop()", ctx);
  t("P7 自动远端停止后revoke blob URL", ctx.__revoked.indexOf("blob:auto-stop") >= 0);
  stubTts(()=> Promise.resolve("blob:auto-end"));
  vm.runInContext("autoTtsMsg(3)", ctx);
  await flush(); await flush();
  const lastAudio = ctx.__audios[ctx.__audios.length - 1];
  if(lastAudio && lastAudio.onended) lastAudio.onended();
  t("P7 自动远端播完后revoke blob URL", ctx.__revoked.indexOf("blob:auto-end") >= 0);
  vm.runInContext("ttsStop()", ctx);
  vm.runInContext("saveRpCfg(Object.assign(getRpCfg(),{ttsAuto:false}))", ctx);
}

/* P8 TTS 请求头隔离：空 key 不发 Authorization；跨厂家绝不携带聊天 Key */
{
  const calls = [];
  const chatCtx = {console, URL:{createObjectURL:()=> "blob:tts"}};
  chatCtx.window = chatCtx;
  chatCtx.fetch = (url, opts)=>{ calls.push({url, opts}); return Promise.resolve({ok:true, blob:()=>Promise.resolve({})}); };
  vm.createContext(chatCtx);
  vm.runInContext(fs.readFileSync(WWW + "/rp/chat.js", "utf8"), chatCtx);
  // chat 请求用独立上下文验证 chat.js 本身
  await vm.runInContext(`RP_NET.tts({base:"https://tts.test/v1", key:"", ttsModel:"m"}, "hi", "m", "alloy")`, chatCtx);
  t("P8 跨厂家无key不发Authorization", calls.length === 1
    && calls[0].url === "https://tts.test/v1/audio/speech"
    && !calls[0].opts.headers.Authorization);
  await vm.runInContext(`RP_NET.tts({base:"https://tts.test/v1", key:"sk-tts", ttsModel:"m"}, "hi", "m", "alloy")`, chatCtx);
  t("P8 跨厂家只用TTS自己的Key", calls.length === 2
    && calls[1].opts.headers.Authorization === "Bearer sk-tts");
  await vm.runInContext(`RP_NET.tts({base:"https://chat.test/v1", key:"sk-chat", ttsModel:"m"}, "hi", "m", "alloy")`, chatCtx);
  t("P8 未指定TTS路由沿用聊天Key", calls.length === 3
    && calls[2].opts.headers.Authorization === "Bearer sk-chat");
}

/* P9 无鉴权 TTS 端点（有 base/model、无 key）仍可发起远端请求，且不带聊天 Key */
seedCacheEmpty();
{
  vm.runInContext("RP_NET.tts = (cfg,text,model,voice)=>{ globalThis.__capCfg = cfg; return Promise.resolve('blob:noauth'); }", ctx);
  store["nd_api_cfg_v1"] = JSON.stringify({base:"https://chat.test/v1", key:"sk-chat", ttsBase:"https://tts.test/v1", ttsKey:"", ttsModel:"m"});
  const p = vm.runInContext("ttsMsg(1)", ctx); await flush(); await p;
  t("P9 无key的TTS端点仍走远端且不带聊天Key", vm.runInContext("__capCfg && __capCfg.base==='https://tts.test/v1' && __capCfg.key===''", ctx) === true);
  vm.runInContext("ttsStop()", ctx);
  store["nd_api_cfg_v1"] = JSON.stringify(CFG_REMOTE);
}

const v = vm.createContext({console,URL, icon:()=>'', document:{}, RP_NET:{tts:(...args)=>ctx.__ttsStub(...args)}, Audio:ctx.Audio});
v.window=v;
const voiceRun = code => vm.runInContext(code,v);
voiceRun(fs.readFileSync(WWW+'/js/app_tts.js','utf8'));
function clearVoice(){ voiceRun('ttsStop(); for(const k in ttsCache) delete ttsCache[k]'); ctx.__audios.length=0; }
const msg = {role:'assistant',content:'你好'};
let room='A', tick, awards=0, notices=0;
const writes=[];
const buttons = ['A','B'].map(id=>({classList:{add:()=>writes.push(id),remove:()=>writes.push(id)}}));
v.document.getElementById = id => id==='vb-0' ? buttons[room==='A'?0:1] : null;
Object.assign(v,{chatHistKey:()=>room,getHistSafe:()=>[msg],getCfg:()=>v.cfg,cfg:{...CFG_REMOTE},
  getRpCfg:()=>({ttsAuto:true}),achvUnlock:()=>awards++,rpToast:()=>notices++});
v.setInterval = fn => tick=fn;
v.clearInterval = ()=>tick=null;
const play = ()=>v.ttsMsg(0);
const stop = ()=>voiceRun('ttsStop()');
const state = ()=>voiceRun('TTS_PLAY');
clearVoice(); stubTts(async()=> 'blob:test');
await play(); room='B'; tick();
t('切历史不写新气泡且停旧音频',writes.includes('A') && !writes.includes('B') && ctx.__audios[0].__paused);
for(const launch of [play,()=>v.autoTtsMsg(0)]){
  clearVoice(); room='A'; let finish;
  stubTts(()=>new Promise(r=>finish=r));
  const pending=launch(); room='B'; finish('blob:late'); await pending; await flush();
  t('换角色后旧合成不创建播放器 '+launch.name,ctx.__audios.length===0);
}
room='A'; clearVoice(); stubTts(async()=> 'blob:test');
await play(); const lateError=state().audio.onerror;
notices=0; lateError?.();
t('媒体错误清状态和时钟且提示',!state() && !tick && notices===1);
stop(); await play(); const current=state(); lateError?.();
t('旧错误不影响新实例',!!lateError && state()===current);
stop(); awards=0; ctx.__playOk=false; await play();
t('拒播不发成就',awards===0); ctx.__playOk=true;
notices=0; v.autoTtsMsg(0); await flush(); state().audio.onerror?.();
t('自动媒体错误静默停止',!state() && !tick && !notices); stop();
let now=0, cancels=0, spoken=[];
v.Date={now:()=>now};
v.SpeechSynthesisUtterance=function(text){ this.text=text; };
v.speechSynthesis={speaking:true,speak:u=>spoken.push(u),cancel:()=>cancels++,getVoices:()=>[]};
v.autoTtsMsg(0); now+=2500; tick();
t('超过估时不截断',cancels===0 && state()?.prog===0.99);
spoken[0].onend(); t('end 正常结束',!state());
msg.content='长'.repeat(200); v.autoTtsMsg(0); now+=60000; tick();
spoken[1].onend(); t('慢读仍进入下一段',spoken.length===3);
const before=cancels; stop(); t('手动停止立即生效',!state() && cancels===before+1);
v.speechSynthesis.speaking=false; v.autoTtsMsg(0); now+=600000; tick();
t('失联超时释放',!state()); delete v.speechSynthesis;
clearVoice(); let calls=0; stubTts(async()=>`blob:${++calls}`);
msg.content='原文'; await play(); stop(); await play(); stop();
t('原文原配置复用',calls===1);
msg.content='改文'; await play(); stop();
t('改文重新合成',calls===2 && ctx.__audios[2].src!==ctx.__audios[0].src);
v.cfg.ttsVoice='other'; await play(); stop(); t('换音色重新合成',calls===3);
v.cfg.ttsModel='other'; await play(); stop(); t('换模型重新合成',calls===4);
v.cfg.base='https://other.test/v1'; await play(); stop(); t('换路由重新合成',calls===5);
console.log(`tts: ${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
})();
