/* 浮生 · app 分段 04：TTS 朗读 + 语音气泡
 * v41 从 app.js 原样迁出（原 app.js 第 830–936 行，代码未改动）。经典脚本：顶层 function 仍是全局，
 * 顶层 const/let 进共享的全局词法作用域（其它脚本可按裸名访问，但不挂 window）。
 * 加载顺序见 index.html：js/app_*.js 按编号紧挨在 app.js 之前，顺序即原 app.js 内的先后。 */
/* ============ TTS 朗读 + 语音气泡 (对标商业 App: 可播放的气泡, 含时长/进度; 默认不存音频进历史) ============ */
const ttsCache = Object.create(null);
function ttsCacheId(k, text, cfg){
  const route = String(ttsRouteCfg(cfg).base).split(/[?#]/)[0].replace(/^(https?:\/\/)[^/]*@/i, '$1');
  return JSON.stringify([k, text, cfg.ttsModel, cfg.ttsVoice || 'alloy', route]);
}
let TTS_PLAY = null; // {key, idx, audio, local, startTs, estDur, prog, timer}
const AUTOQ = {gen: 0}; // 自动朗读分段队列代际：ttsStop/新一轮自动朗读都会 ++，旧队列自灭
window.ttsEstDur = (text)=>{ // 中文约 4 字/秒, 保底 2 秒
const n = String(text||"").replace(/\s/g,"").length;
return Math.max(2, Math.ceil(n/4));
};
window.fmtDur = (s)=>{ s = Math.max(0, Math.round(s)); return Math.floor(s/60) + ":" + String(s%60).padStart(2,"0"); };
window.ttsKey = (idx)=> chatHistKey() + "#" + idx;
/* 背景音乐互斥（P1 BGM 联动，最小侵入）：TTS 开始前若 BGM 在播则暂停并记录；
 * TTS 结束/停止/出错后，仅当用户期间没有手动操作过 BGM 才恢复。 */
let TTS_BGM_HOLD = {active:false, epoch:0};
function ttsBgmHoldStart(){
  try{
    if(TTS_BGM_HOLD.active) return;
    if(typeof RP_BGM === "undefined" || !RP_BGM || typeof RP_BGM.pause !== "function") return;
    var info = typeof RP_BGM.getPlaybackInfo === "function" ? RP_BGM.getPlaybackInfo() : null;
    if(!info || !info.playing) return;
    TTS_BGM_HOLD.active = true;
    TTS_BGM_HOLD.epoch = Number(window.__bgmUserEpoch || 0);
    try{ RP_BGM.pause(); }
    catch(e){ TTS_BGM_HOLD.active = false; console.warn('[fusheng]', e && e.message || e); }
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
}
function ttsBgmHoldRelease(){
  try{
    if(!TTS_BGM_HOLD.active) return;
    var wasEpoch = TTS_BGM_HOLD.epoch;
    TTS_BGM_HOLD.active = false;
    if(typeof RP_BGM === "undefined" || !RP_BGM || typeof RP_BGM.resume !== "function") return;
    /* 用户在 TTS 期间手动操作过 BGM（暂停/停止/切歌/调音量）：不自动恢复 */
    if(Number(window.__bgmUserEpoch || 0) !== wasEpoch) return;
    var info = typeof RP_BGM.getPlaybackInfo === "function" ? RP_BGM.getPlaybackInfo() : null;
    if(info && info.playing) return;
    try{ RP_BGM.resume(); }
    catch(e){ console.warn('[fusheng]', e && e.message || e); }
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
}
/* TTS 用途被指派到独立厂家时, 用该厂家的地址/Key 发起朗读请求。
 * 安全 (2026-12-20): 一旦指定了 TTS 路由, key 只取 ttsKey (允许为空),
 * 绝不回退到聊天 key——地址不一致时把聊天 Key 发给 TTS 厂家即跨厂家凭证泄漏。 */
function ttsRouteCfg(cfg){
  if(!(cfg.ttsBase||cfg.ttsKey)) return cfg;
  return Object.assign({}, cfg, {base: cfg.ttsBase||cfg.base, key: cfg.ttsKey||""});
}
function ttsClean(m){ return String((m&&m.content)||"").replace(/[*#`>\-\[\]()]/g,"").slice(0,800); }
/* 只念对白：抽引号内文字（「」/“”/『』/""）；全文无引号时按分段器口径
 * （无标记 = 整段对白）回落全文，绝不让一整条无引号回复静默。 */
window.ttsDialogText = (text)=>{
const qs = [];
const re = /「([^」]*)」|“([^“”]*)”|『([^』]*)』|"([^"\n]*)"/g;
let mm;
while((mm = re.exec(String(text || "")))) qs.push(mm[1] || mm[2] || mm[3] || mm[4] || "");
const dlg = qs.filter(s => s && s.trim()).join(" ");
return dlg || String(text || "");
};
/* 长文本按句切段（本地语音引擎对超长 utterance 容易截断/卡死） */
window.ttsChunkText = (text, max)=>{
max = max || 160;
const parts = String(text || "").split(/(?<=[。！？；…])\s*/);
const out = [];
let cur = "";
for(const p of parts){
if(!p || !p.trim()) continue;
if(cur && (cur + p).length > max){ out.push(cur); cur = p; }
else cur += p;
while(cur.length > max){
let cut = max;
const _hi = cur.charCodeAt(cut - 1);
if(_hi >= 0xD800 && _hi <= 0xDBFF){ cut = cut > 1 ? cut - 1 : Math.min(2, cur.length); }
out.push(cur.slice(0, cut)); cur = cur.slice(cut);
}
}
if(cur) out.push(cur);
return out;
};
function pickZhVoice(){
try{
const vs = speechSynthesis.getVoices() || [];
const zh = vs.filter(v => /^zh/i.test(v.lang || ""));
if(!zh.length) return null;
return zh.find(v => /xiaoxiao|tingting|huihui|yaoyao|female|女/i.test(v.name || "")) || zh[0];
}catch(e){ return null; }
}
function ttsCurrent(){
if(!TTS_PLAY) return false;
if(TTS_PLAY.key === window.ttsKey(TTS_PLAY.idx)) return true;
ttsStop();
return false;
}
function ttsPaint(){ // 只更新气泡 DOM, 不整页重绘(避免滚动跳动)
if(!ttsCurrent()) return;
const fg = document.getElementById("vbfg-"+TTS_PLAY.idx);
if(fg) fg.style.transform = "scaleX(" + (TTS_PLAY.prog||0) + ")";
const ic = document.getElementById("vbico-"+TTS_PLAY.idx);
if(ic) ic.innerHTML = icon("pause",14);
const b = document.getElementById("vb-"+TTS_PLAY.idx);
if(b) b.classList.add("playing");
}
function ttsPaintStopped(idx){
const fg = document.getElementById("vbfg-"+idx);
if(fg) fg.style.transform = "scaleX(0)";
const ic = document.getElementById("vbico-"+idx);
if(ic) ic.innerHTML = icon("play",14);
const b = document.getElementById("vb-"+idx);
if(b) b.classList.remove("playing");
}
function ttsWatchLocal(u){
  const owner = TTS_PLAY;
  owner.lastActivity = Date.now();
  u.onstart = u.onboundary = () => { owner.lastActivity = Date.now(); };
}
function ttsTickStart(){ // 本地语音用计时器推进进度; 远端走 audio.timeupdate
if(TTS_PLAY && TTS_PLAY.timer) clearInterval(TTS_PLAY.timer);
if(!TTS_PLAY) return;
const owner = TTS_PLAY;
TTS_PLAY.timer = setInterval(()=>{
if(owner !== TTS_PLAY || !ttsCurrent()) return;
if(TTS_PLAY.local){
const el = (Date.now()-TTS_PLAY.startTs)/1000/TTS_PLAY.estDur;
TTS_PLAY.prog = Math.min(0.99, el);
if(speechSynthesis.speaking) owner.lastActivity = Date.now();
else if(Date.now() - owner.lastActivity > 90000){ ttsStop(); return; }
}
ttsPaint();
}, 500);
}
async function ttsRemote(url, k, idx, estDur, gen, auto){
  if(gen !== AUTOQ.gen || k !== window.ttsKey(idx)){
    if(auto) URL.revokeObjectURL(url);
    return;
  }
  const a = new Audio(url);
  TTS_PLAY = {key:k, idx, audio:a, local:false, startTs:Date.now(), estDur, prog:0, revokeUrl:auto ? url : null};
  const active = () => TTS_PLAY && TTS_PLAY.audio === a && ttsCurrent();
  const fail = () => {
    if(!active()) return;
    ttsStop();
    if(!auto) rpToast('TTS 失败：音频播放失败');
  };
  ttsBgmHoldStart();
  a.onended = () => { if(active()) ttsStop(); };
  a.onerror = fail;
  a.ontimeupdate = () => {
    if(!active() || !a.duration) return;
    TTS_PLAY.prog = a.currentTime/a.duration;
    ttsPaint();
  };
  ttsPaint(); ttsTickStart();
  try{ await a.play(); }catch(e){ fail(); return; }
  if(!active()){ a.pause(); return; }
  if(!auto) achvUnlock('tts_1');
}
window.ttsMsg = async (idx)=>{
const k = window.ttsKey(idx);
if(TTS_PLAY && TTS_PLAY.key===k){ ttsStop(); return; }
ttsStop();
/* P1: 代际快照——任何 ttsStop/新播放都会 ++AUTOQ.gen，网络等待期间状态一变，
 * 本请求回来只能作废，不得覆盖新播放态/双声道起播。 */
const gen = AUTOQ.gen;
const h = getHistSafe(chatHistKey());
const m = h[idx]; if(!m || m.role!=="assistant") return;
const cfg = getCfg();
const text = ttsClean(m);
const estDur = window.ttsEstDur(text);
const rc1 = ttsRouteCfg(cfg);
if(rc1.base && cfg.ttsModel){
try{
const id = ttsCacheId(k,text,cfg);
let url = ttsCache[id];
if(!url){
url = await RP_NET.tts(rc1, text, cfg.ttsModel, cfg.ttsVoice||"alloy");
if(ttsCache[id]){
  if(url !== ttsCache[id]) URL.revokeObjectURL(url);
  url = ttsCache[id];
}else{
/* v37: 缓存上限 20 条，淘汰时 revoke blob URL，避免长聊天持续泄漏内存 */
try{
  const _ks = Object.keys(ttsCache);
  if(_ks.length >= 20){
    const _old = _ks[0];
    try{ URL.revokeObjectURL(ttsCache[_old]); }catch(_){ console.warn('[fusheng]', _ && _.message || _); }
    delete ttsCache[_old];
  }
}catch(_){ console.warn('[fusheng]', _ && _.message || _); }
ttsCache[id] = url;
}
}
await ttsRemote(url,k,idx,estDur,gen,false);
}catch(e){ if(AUTOQ.gen !== gen || k !== window.ttsKey(idx)) return; ttsStop(); rpToast("TTS 失败：" + (e && e.message || e)); }
return;
}
/* 无远端 TTS 配置: 用手机自带免费语音兜底（对标猫箱端侧语音参考） */
if(!("speechSynthesis" in window)){ rpToast("这台设备不支持系统朗读，可在设置中选择在线朗读模型"); return; }
try{
const u = new SpeechSynthesisUtterance(text);
u.lang = "zh-CN";
window._localTtsOn = true;
TTS_PLAY = {key:k, idx:idx, audio:null, local:true, startTs:Date.now(), estDur:estDur, prog:0};
ttsBgmHoldStart();
u.onend = u.onerror = ()=>{ if(AUTOQ.gen === gen) ttsStop(); };
ttsPaint(); ttsTickStart();
ttsWatchLocal(u);
u.onstart = ()=>{ if(AUTOQ.gen === gen && ttsCurrent()) achvUnlock('tts_1'); };
speechSynthesis.speak(u);
}catch(e){ if(AUTOQ.gen !== gen){ if(!TTS_PLAY) ttsBgmHoldRelease(); return; } ttsStop(); rpToast("本地语音失败：" + (e && e.message || e)); }
};
function ttsStop(){
AUTOQ.gen++;
if(TTS_PLAY){
const _stopIdx = TTS_PLAY.idx;
const sameRoom = TTS_PLAY.key === window.ttsKey(_stopIdx);
const _revokeUrl = TTS_PLAY.revokeUrl;
if(TTS_PLAY.timer){ try{clearInterval(TTS_PLAY.timer);}catch(e){ console.warn('[fusheng]', e && e.message || e); } }
if(TTS_PLAY.audio){ const _a = TTS_PLAY.audio; try{_a.pause();}catch(e){ console.warn('[fusheng]', e && e.message || e); } try{ _a.onerror = null; _a.onended = null; _a.ontimeupdate = null; }catch(e){ console.warn('[fusheng]', e && e.message || e); } }
TTS_PLAY = null;
if(_revokeUrl){ try{ URL.revokeObjectURL(_revokeUrl); }catch(e){ console.warn('[fusheng]', e && e.message || e); } }
try{ if(sameRoom) ttsPaintStopped(_stopIdx); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
}
if(window._localTtsOn && ("speechSynthesis" in window)){ try{speechSynthesis.cancel();}catch(e){ console.warn('[fusheng]', e && e.message || e); } window._localTtsOn = false; }
ttsBgmHoldRelease();
}
/* 语音气泡: 替代原来的小喇叭按钮, 含播放/暂停、进度条、预估时长 */
window.voiceBubbleHTML = (idx, m)=>{
const k = window.ttsKey(idx);
const playing = !!(TTS_PLAY && TTS_PLAY.key===k);
const dur = window.ttsEstDur(ttsClean(m));
return `<button class="voicebub${playing?" playing":""}" id="vb-${idx}" onclick="event.stopPropagation();ttsMsg(${jq(idx)})" title="点击播放/暂停">`
+ `<span class="vb-ico" id="vbico-${idx}">${icon(playing?"pause":"play",14)}</span>`
+ `<span class="vb-bar"><span class="vb-fg" id="vbfg-${idx}" style="transform:scaleX(${(playing?Math.round((TTS_PLAY.prog||0)*100):0)/100})"></span></span>`
+ `<span class="vb-dur">${window.fmtDur(dur)}</span></button>`;
};


/* L0 自动朗读（2026-11-24 用户拍板：不做通话，只做新回复自动朗读）：
 * 发送完成钩子调用。与手动 ttsMsg 的区别：全程静默（失败不 alert，
 * 否则远端 TTS 没配好会每条回复弹一次窗）、本地语音优先、长文分段排队、
 * 支持只念对白（RP cfg.ttsMode = all/dialog，主开关仍是 ttsAuto）。
 * 播放态复用 TTS_PLAY + 气泡进度/暂停（点语音气泡即可停）。 */
window.autoTtsMsg = (idx)=>{
try{
const rc = (typeof getRpCfg === "function") ? getRpCfg() : {};
if(!rc.ttsAuto) return;
const mode = rc.ttsMode || "all";
const k = window.ttsKey(idx);
if(TTS_PLAY && TTS_PLAY.key === k){ ttsStop(); return; }
ttsStop();
const h = getHistSafe(chatHistKey());
const m = h[idx];
if(!m || m.role !== "assistant") return;
let raw = String(m.content || "");
if(typeof parseSceneTail === "function"){ const stl = parseSceneTail(raw); if(stl && stl.card) raw = stl.rest; }
if(typeof parseOocTag === "function"){ const oc = parseOocTag(raw); if(oc) raw = oc.rest; }
let text = raw.replace(/[*#`>\-\[\]()]/g, "").replace(/\s+/g, " ").trim();
if(mode === "dialog") text = window.ttsDialogText(text);
text = text.slice(0, 2400);
if(!text) return;
const estDur = window.ttsEstDur(text);
if("speechSynthesis" in window){
const gen = ++AUTOQ.gen;
const chunks = window.ttsChunkText(text, 160);
const voice = pickZhVoice();
window._localTtsOn = true;
TTS_PLAY = {key: k, idx: idx, audio: null, local: true, startTs: Date.now(), estDur: estDur, prog: 0};
let ci = 0;
const speakNext = ()=>{
if(AUTOQ.gen !== gen || !ttsCurrent()) return;
if(ci >= chunks.length){ ttsStop(); return; }
try{
const u = new SpeechSynthesisUtterance(chunks[ci++]);
u.lang = "zh-CN";
if(voice) u.voice = voice;
ttsWatchLocal(u);
u.onend = speakNext;
u.onerror = speakNext;
speechSynthesis.speak(u);
}catch(e){ speakNext(); }
};
ttsPaint(); ttsTickStart();
ttsBgmHoldStart();
speakNext();
return;
}
const cfg = getCfg();
const rc2 = ttsRouteCfg(cfg);
if(rc2.base && cfg.ttsModel){
const gen2 = AUTOQ.gen; /* P1: 同 ttsMsg 的代际守卫，旧请求不得覆盖新播放态 */
RP_NET.tts(rc2, text.slice(0, 800), cfg.ttsModel, cfg.ttsVoice || "alloy").then((url)=>{
return ttsRemote(url,k,idx,estDur,gen2,true);
}).catch(()=>{ if(AUTOQ.gen === gen2) ttsStop(); });
}
}catch(e){ ttsBgmHoldRelease(); console.warn('[fusheng]', e && e.message || e); }
};

/* ============ ASR 语音输入（原生识别桥 / 硅基流动云端转写） ============
 * 配置存 nd_api_cfg_v1：asrBase / asrKey / asrModel / asrEngine(auto|native|cloud)。
 * 原生桥：Android.asrAvailable() / asrStart(lang, preferOffline) / asrStop() / asrCancel() /
 *         recStart() / recStop()；事件由原生 evaluateJavascript 回调 window.__asrEvent(obj)。
 * 本文件不新增 script，不碰静态 chatbar 结构：麦克风由 JS 动态注入 .cb-inputrow。 */
const ASR_DEFAULTS = { base: "https://api.siliconflow.cn/v1", model: "FunAudioLLM/SenseVoiceSmall", engine: "auto" };
const ASR_EMOTION_TAGS = { NEUTRAL:1, HAPPY:1, SAD:1, ANGRY:1, FEARFUL:1, DISGUSTED:1, SURPRISED:1, OTHER:1 };
const ASR_STATE = { mode: "idle", engine: "", lastValue: '', start: 0, target: null, wavHandled: false, waitTimer: 0 };
window.__asrLastEmotion = "";

window.asrCfg = function(cfg){
  var c = cfg || {};
  if(!cfg && typeof getCfg === "function"){ try{ c = getCfg() || {}; }catch(e){ c = {}; } }
  var eng = (c.asrEngine === "native" || c.asrEngine === "cloud" || c.asrEngine === "auto") ? c.asrEngine : ASR_DEFAULTS.engine;
  var base = String(c.asrBase == null ? "" : c.asrBase).trim() || ASR_DEFAULTS.base;
  var key = String(c.asrKey == null ? "" : c.asrKey).trim();
  var model = String(c.asrModel == null ? "" : c.asrModel).trim() || ASR_DEFAULTS.model;
  return { engine: eng, base: base, key: key, model: model };
};

window.asrStripTags = function(raw){
  var tags = [];
  var text = String(raw == null ? "" : raw).replace(/<\|([^|>]*)\|>/g, function(_m, name){
    tags.push(String(name || "").trim().toUpperCase());
    return "";
  }).trim();
  var emotion = "";
  for(var i = 0; i < tags.length; i++){
    if(ASR_EMOTION_TAGS[tags[i]]){ emotion = tags[i]; break; }
  }
  window.__asrLastEmotion = emotion;
  return { text: text, emotion: emotion };
};

window.asrResolveEngine = function(probe, cfg){
  var c = window.asrCfg(cfg);
  var nativeOk = !!(probe && probe.recognition);
  var cloudOk = !!c.key;
  if(c.engine === "native") return nativeOk ? "native" : "none";
  if(c.engine === "cloud") return cloudOk ? "cloud" : "none";
  if(nativeOk) return "native";
  if(cloudOk) return "cloud";
  return "none";
};

window.asrProbeSentence = function(probe){
  if(probe && probe.recognition && probe.onDevice) return "可用：原生系统识别与离线识别均就绪";
  if(probe && probe.recognition) return "可用：原生系统识别就绪（离线识别不可用，走系统在线识别）";
  return "不可用：当前环境没有原生语音识别（桌面浏览器或系统未装识别服务）";
};

window.asrNoEngineHint = function(probe, cfg){
  var c = window.asrCfg(cfg);
  var nativeOff = !(probe && probe.recognition);
  if(c.engine === "native") return "当前环境无原生识别（recognition=false）；请在「我的→设置→语音识别」切到云端并填写硅基流动 API Key。";
  if(c.engine === "cloud") return "云端识别缺少硅基流动 API Key；请在「我的→设置→语音识别」填写 Key。";
  if(nativeOff && !c.key) return "当前环境无原生识别（recognition=false），且未配置硅基流动 API Key；请在「我的→设置→语音识别」填写 Key，或换到支持语音识别的手机 App 使用。";
  if(nativeOff) return "当前环境无原生识别；请在「我的→设置→语音识别」检查云端配置。";
  return "语音识别不可用；请检查「我的→设置→语音识别」。";
};

window.asrProbe = function(){
  var recognition = false, onDevice = false, hasBridge = false;
  try{
    var A = (typeof Android !== "undefined") ? Android : (typeof window !== "undefined" ? window.Android : null);
    if(A && typeof A.asrAvailable === "function"){
      hasBridge = true;
      var raw = A.asrAvailable();
      var o = raw;
      if(typeof raw === "string"){ try{ o = JSON.parse(raw); }catch(e){ o = null; } }
      if(o && typeof o === "object"){
        recognition = !!o.recognition;
        onDevice = !!o.onDevice;
      }
    }
  }catch(e){ recognition = false; onDevice = false; }
  return Promise.resolve({ recognition: recognition, onDevice: onDevice, bridge: hasBridge });
};

window.asrB64ToBlob = function(b64, type){
  var s = String(b64 == null ? "" : b64);
  var bin = (typeof atob === "function") ? atob(s) : "";
  var arr = new Uint8Array(bin.length);
  for(var i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
  return new Blob([arr], { type: type || "audio/wav" });
};

window.asrCloudTranscribe = async function(blob, cfg){
  var c = window.asrCfg(cfg);
  if(!c.key) throw new Error("缺少硅基流动 API Key");
  var base = c.base.replace(/\/+$/, "");
  var fd = new FormData();
  fd.append("file", blob, "asr.wav");
  fd.append("model", c.model);
  var f = (typeof fetch === "function") ? fetch : (typeof window !== "undefined" ? window.fetch : null);
  if(typeof f !== "function") throw new Error("当前环境不支持网络请求");
  var r = await f(base + "/audio/transcriptions", {
    method: "POST",
    headers: { "Authorization": "Bearer " + c.key },
    body: fd
  });
  var raw = await r.text();
  if(!r.ok){
    var tail = String(raw || "").slice(-300);
    throw new Error("HTTP " + r.status + (tail ? "：" + tail : ""));
  }
  var data = null;
  try{ data = JSON.parse(raw); }catch(e){ throw new Error("云端返回非 JSON：" + String(raw || "").slice(-200)); }
  if(!data || typeof data.text !== "string") throw new Error("云端返回缺少 text 字段：" + String(raw || "").slice(-200));
  return data.text;
};

function asrToast(msg){
  try{ if(typeof rpToast === "function"){ rpToast(msg); return; } }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  console.warn('[fusheng]', msg);
}
function asrResultEl(){ try{ return document.getElementById("a_test_result"); }catch(e){ return null; } }
function asrSetTestResult(txt){ var el = asrResultEl(); if(el) el.textContent = String(txt || ""); }

function asrPaintBtn(btn){
  if(!btn) return;
  try{
    btn.style.width = "44px"; btn.style.height = "44px"; btn.style.minWidth = "44px";
    btn.style.padding = "0"; btn.style.borderRadius = "50%"; btn.style.flex = "none";
    btn.style.display = "inline-flex"; btn.style.alignItems = "center"; btn.style.justifyContent = "center";
    btn.style.fontSize = "20px"; btn.style.lineHeight = "1";
    btn.setAttribute("data-asr-state", ASR_STATE.mode);
    if(ASR_STATE.mode === "listening"){
      btn.textContent = "⏹";
      btn.title = "正在聆听，点击停止";
      btn.setAttribute("aria-label", "正在聆听，点击停止");
      btn.style.background = "#c94a4a"; btn.style.color = "#fff"; btn.style.borderColor = "#c94a4a";
    }else if(ASR_STATE.mode === "transcribing"){
      btn.textContent = "…";
      btn.title = "转写中…";
      btn.setAttribute("aria-label", "转写中");
      btn.style.background = "var(--gold)"; btn.style.color = "var(--on-gold)"; btn.style.borderColor = "var(--gold)";
    }else{
      /* 主题包十件套④（2026-12-19）：🎤 emoji 换 SVG 麦；测试/无 icons.js 环境回退原字符 */
      btn.innerHTML = (typeof icon === "function") ? icon("mic", 20) : "🎤";
      btn.title = "语音输入";
      btn.setAttribute("aria-label", "开始语音输入");
      btn.style.background = ""; btn.style.color = ""; btn.style.borderColor = "";
    }
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
}

function asrSetMode(mode){
  if(mode === 'idle') asrClearWaitTimer();
  ASR_STATE.mode = (mode === "listening" || mode === "transcribing") ? mode : "idle";
  try{ var b = document.getElementById("asrbtn"); if(b) asrPaintBtn(b); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
}
window.asrState = function(){ return ASR_STATE.mode; };

function asrClearWaitTimer(){
  if(ASR_STATE.waitTimer){ try{ clearTimeout(ASR_STATE.waitTimer); }catch(e){} ASR_STATE.waitTimer = 0; }
}

function asrAppendToTarget(text){
  var t = ASR_STATE.target;
  if(!t) return;
  if(typeof t === "string"){ asrSetTestResult("识别结果：" + text); return; }
  try{
    const current = String(t.value || '');
    // Only replace our own suffix. After an edit the whole draft belongs to the user.
    const start = current === ASR_STATE.lastValue ? ASR_STATE.start : current.length;
    t.value = current.slice(0, start) + text;
    ASR_STATE.start = start;
    ASR_STATE.lastValue = t.value;
    if(t.dispatchEvent && typeof Event === "function") t.dispatchEvent(new Event("input", { bubbles: true }));
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
}

window.asrHandleWav = async function(b64){
  if(ASR_STATE.wavHandled) return;
  if(!b64 || !String(b64)) return;
  ASR_STATE.wavHandled = true;
  asrClearWaitTimer();
  asrSetMode("transcribing");
  var target = ASR_STATE.target;
  try{
    var blob = window.asrB64ToBlob(String(b64), "audio/wav");
    var rawText = await window.asrCloudTranscribe(blob);
    var parsed = window.asrStripTags(rawText);
    ASR_STATE.target = target;
    asrAppendToTarget(parsed.text);
    ASR_STATE.target = null;
    asrSetMode("idle");
  }catch(e){
    ASR_STATE.target = null;
    asrSetMode("idle");
    var msg = (e && e.message) ? e.message : String(e);
    if(target === "settings-test") asrSetTestResult("云端转写失败：" + msg);
    asrToast("云端转写失败：" + msg);
  }
};

window.__asrEvent = function(raw){
  var ev = raw;
  if(typeof ev === "string"){ try{ ev = JSON.parse(ev); }catch(e){ return; } }
  if(!ev || !ev.type || ASR_STATE.mode === 'idle') return;
  var type = String(ev.type);
  var text = ev.text == null ? "" : String(ev.text);
  if(type === "partial"){
    if(ASR_STATE.mode !== "listening") return;
    if(ASR_STATE.engine === "native"){
      var parsedP = window.asrStripTags(text);
      if(typeof ASR_STATE.target === "string") asrSetTestResult("识别中：" + parsedP.text);
      else asrAppendToTarget(parsedP.text);
    }
    return;
  }
  if(type === "final"){
    if(ASR_STATE.engine === "native" && ASR_STATE.target){
      var parsedF = window.asrStripTags(text);
      if(ASR_STATE.mode === "listening" || ASR_STATE.target) asrAppendToTarget(parsedF.text);
      ASR_STATE.target = null;
      asrSetMode("idle");
    }
    return;
  }
  if(type === "error"){
    asrClearWaitTimer();
    var code = (ev.code == null) ? null : ev.code;
    var emsg = String(ev.error == null ? "" : ev.error);
    var human;
    if(emsg.indexOf("permission:") === 0) human = "需要麦克风权限：" + emsg.slice("permission:".length).trim();
    else human = "语音识别失败：" + (emsg || "未知错误") + (code != null && emsg.indexOf("错误码") < 0 ? "（错误码 " + code + "）" : "");
    if(ASR_STATE.target === "settings-test") asrSetTestResult(human);
    ASR_STATE.target = null;
    ASR_STATE.wavHandled = false;
    asrSetMode("idle");
    asrToast(human);
    return;
  }
  if(type === "end"){
    if(ASR_STATE.mode !== "idle" && ASR_STATE.engine === "native"){
      ASR_STATE.target = null;
      asrSetMode("idle");
    }
    return;
  }
  if(type === "recorded"){
    if(ASR_STATE.engine === "cloud" && ASR_STATE.target && ASR_STATE.mode !== "idle"){ window.asrHandleWav(text); }
    return;
  }
  if(type === "processing"){
    if(ASR_STATE.mode !== "idle"){
      if(typeof ASR_STATE.target === "string") asrSetTestResult("识别中…");
      asrSetMode("transcribing");
    }
    return;
  }
};

window.asrMountMic = function(){
  try{
    if(typeof document === "undefined" || !document.querySelector) return;
    var row = document.querySelector(".chatbar .cb-inputrow");
    if(!row) return;
    var inp = document.getElementById ? document.getElementById("chat_in") : null;
    var old = document.getElementById ? document.getElementById("asrbtn") : null;
    if(!inp || inp.disabled){ if(old && old.parentNode && old.remove) old.remove(); return; }
    if(old) { if(old.parentNode === row || !old.parentNode) { asrPaintBtn(old); return; } }
    var btn = document.createElement("button");
    btn.id = "asrbtn";
    btn.type = "button";
    btn.className = "cb-tool asrbtn";
    btn.onclick = function(ev){
      if(ev && ev.stopPropagation) ev.stopPropagation();
      if(ev && ev.preventDefault) ev.preventDefault();
      window.asrMicClick();
    };
    asrPaintBtn(btn);
    var send = row.querySelector ? row.querySelector(".cbsend") : null;
    if(send && row.insertBefore) row.insertBefore(btn, send);
    else if(row.appendChild) row.appendChild(btn);
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
};

function asrStopNative(A){
  asrSetMode('transcribing');
  asrClearWaitTimer();
  const timer = setTimeout(() => {
    if(ASR_STATE.waitTimer !== timer) return;
    const msg = '识别超时，请重试';
    if(ASR_STATE.target === 'settings-test') asrSetTestResult(msg);
    ASR_STATE.target = null;
    asrSetMode('idle');
    asrToast(msg);
  }, 8000);
  ASR_STATE.waitTimer = timer;
  try{ A.asrStop(); }
  catch(e){ ASR_STATE.target = null; asrSetMode('idle'); asrToast('停止识别失败：' + (e && e.message || e)); }
}

window.asrMicClick = async function(){
  var inp = null;
  try{ inp = document.getElementById("chat_in"); }catch(e){ inp = null; }
  if(ASR_STATE.mode === "listening"){
    var A = (typeof Android !== "undefined") ? Android : (typeof window !== "undefined" ? window.Android : null);
    if(ASR_STATE.engine === "native"){
      asrStopNative(A);
      return;
    }
    if(ASR_STATE.engine === "cloud"){
      asrSetMode("transcribing");
      var b64 = "";
      try{ if(A && typeof A.recStop === "function") b64 = A.recStop(); }catch(e){ asrSetMode("idle"); asrToast("停止录音失败：" + (e && e.message || e)); return; }
      if(b64 && String(b64).length > 16){ await window.asrHandleWav(String(b64)); }
      else {
        asrClearWaitTimer();
        ASR_STATE.waitTimer = setTimeout(function(){
          ASR_STATE.waitTimer = 0;
          if(ASR_STATE.mode === "transcribing" && !ASR_STATE.wavHandled){
            ASR_STATE.target = null;
            asrSetMode("idle");
            asrToast("录音未返回数据，请重试");
          }
        }, 3000);
      }
      return;
    }
    return;
  }
  if(ASR_STATE.mode === "transcribing"){ asrToast("正在转写，请稍候…"); return; }
  if(!inp || inp.disabled){ asrToast("当前输入框不可用（生成中）"); return; }
  var probe = await window.asrProbe();
  var pick = window.asrResolveEngine(probe);
  if(pick === "none"){ asrToast(window.asrNoEngineHint(probe)); return; }
  var A2 = (typeof Android !== "undefined") ? Android : (typeof window !== "undefined" ? window.Android : null);
  ASR_STATE.engine = pick;
  ASR_STATE.lastValue = String(inp.value || '');
  ASR_STATE.start = ASR_STATE.lastValue.length;
  ASR_STATE.target = inp;
  ASR_STATE.wavHandled = false;
  asrClearWaitTimer();
  if(pick === "native"){
    if(!A2 || typeof A2.asrStart !== "function"){
      ASR_STATE.target = null;
      asrToast("当前环境无原生识别桥");
      return;
    }
    asrSetMode("listening");
    try{ A2.asrStart("zh-CN", !!probe.onDevice); }
    catch(e){ ASR_STATE.target = null; asrSetMode("idle"); asrToast("启动原生识别失败：" + (e && e.message || e)); }
    return;
  }
  if(!A2 || typeof A2.recStart !== "function"){
    ASR_STATE.target = null;
    asrToast("当前环境没有原生录音桥，云端识别需在 App 内使用");
    return;
  }
  asrSetMode("listening");
  try{ A2.recStart(); }
  catch(e){ ASR_STATE.target = null; asrSetMode("idle"); asrToast("启动录音失败：" + (e && e.message || e)); }
};

window.asrTestNative = async function(){
  var probe = await window.asrProbe();
  var line = "recognition=" + String(probe.recognition) + " · onDevice=" + String(probe.onDevice) + " — " + window.asrProbeSentence(probe);
  asrSetTestResult(line);
  var A = (typeof Android !== "undefined") ? Android : (typeof window !== "undefined" ? window.Android : null);
  if(!A || typeof A.asrStart !== "function" || !probe.recognition){ asrToast("当前环境无原生识别（recognition=" + String(probe.recognition) + "）"); return; }
  if(ASR_STATE.mode === "transcribing"){ asrToast("正在转写，请稍候…"); return; }
  if(ASR_STATE.mode === "listening"){
    if(ASR_STATE.engine !== "native"){ asrToast("请先停止聊天栏中的云端录音"); return; }
    asrStopNative(A);
    return;
  }
  ASR_STATE.engine = "native";
  ASR_STATE.target = "settings-test";
  ASR_STATE.wavHandled = false;
  asrSetMode("listening");
  asrSetTestResult("正在聆听…（再点一次测试识别可停止）");
  try{ A.asrStart("zh-CN", !!probe.onDevice); }
  catch(e){ ASR_STATE.target = null; asrSetMode("idle"); asrSetTestResult("启动识别失败：" + (e && e.message || e)); asrToast("启动原生识别失败：" + (e && e.message || e)); }
};

function asrReadRawCfg(){
  var raw = localStorage.getItem("nd_api_cfg_v1");
  if(raw == null || raw === "") return {};
  var cfg = JSON.parse(raw);
  if(!cfg || typeof cfg !== "object" || Array.isArray(cfg)) throw new Error("语音识别配置读取失败：配置格式损坏");
  return cfg;
}

window.asrSettingsCardHTML = function(){
  return '<div class="setcard" id="asr_cfg_card">'
    + '<h3>🎙 语音识别（ASR）</h3>'
    + '<div class="kv">说话转文字填进输入栏。自动：原生系统识别可用时走原生；否则有硅基流动 Key 走云端。Key 只存本机。</div>'
    + '<div class="field"><label>识别引擎</label><select id="a_engine">'
    + '<option value="auto">自动（优先原生，其次云端）</option>'
    + '<option value="native">原生系统识别（设备自带）</option>'
    + '<option value="cloud">云端 · 硅基流动（SenseVoice）</option>'
    + '</select></div>'
    + '<div class="field"><label>云端音频接口地址（base）</label><input id="a_base" placeholder="https://api.siliconflow.cn/v1" value=""></div>'
    + '<div class="field"><label>硅基流动 API Key（可空；免费额度）</label><input id="a_key" type="password" placeholder="sk-…（填写后启用云端识别）" value=""></div>'
    + '<div class="field"><label>云端转写模型</label><input id="a_model" placeholder="FunAudioLLM/SenseVoiceSmall" value=""></div>'
    + '<div class="field"><label>原生识别可用性探针</label><div class="hint" id="a_probe">检测中…</div></div>'
    + '<div class="field"><label>测试识别</label><div class="btnrow"><button class="btn ghost" id="asr_test_btn" type="button" onclick="asrTestNative()">测试识别（真机探针）</button></div>'
    + '<div class="hint" id="a_test_result">点一下测试：有原生识别时会开始聆听并把结果写在这里。</div></div>'
    + '<div class="btnrow"><button class="btn" id="btn_save_asr" data-label="保存语音识别设置" type="button" onclick="asrSaveSettings()">保存语音识别设置</button></div>'
    + '</div>';
};

window.asrSettingsInit = function(){
  try{
    var raw = asrReadRawCfg();
    var c = window.asrCfg(raw);
    var eng = document.getElementById("a_engine"); if(eng) eng.value = c.engine;
    var base = document.getElementById("a_base"); if(base){ base.value = raw.asrBase || ""; base.placeholder = ASR_DEFAULTS.base; }
    var key = document.getElementById("a_key"); if(key){ key.value = ""; key.placeholder = raw.asrKey ? "已保存（留空 = 不修改）" : "sk-…（填写后启用云端识别）"; }
    var model = document.getElementById("a_model"); if(model){ model.value = raw.asrModel || ""; model.placeholder = ASR_DEFAULTS.model; }
    var pr = document.getElementById("a_probe"); if(pr) pr.textContent = "检测中…";
    asrSetTestResult("点一下测试：有原生识别时会开始聆听并把结果写在这里。");
    window.asrProbe().then(function(p){
      var el = document.getElementById("a_probe");
      if(el) el.textContent = "recognition=" + String(p.recognition) + " · onDevice=" + String(p.onDevice) + " — " + window.asrProbeSentence(p);
    }).catch(function(e){ console.warn('[fusheng]', e && e.message || e); });
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
};

window.asrSaveSettings = function(){
  try{
    var raw = asrReadRawCfg();
    var prev = {};
    try{ if(typeof getCfg === "function") prev = getCfg() || {}; }catch(e){ prev = {}; }
    var engEl = document.getElementById("a_engine");
    var baseEl = document.getElementById("a_base");
    var keyEl = document.getElementById("a_key");
    var modelEl = document.getElementById("a_model");
    var eng = (engEl && (engEl.value === "native" || engEl.value === "cloud" || engEl.value === "auto")) ? engEl.value : "auto";
    var base = baseEl ? String(baseEl.value || "").trim() : "";
    if(base && !/^https?:\/\/[^\s/?#]+(?:[/?#]\S*)?$/i.test(base)){ asrToast("语音识别 base 地址需是完整的 http:// 或 https:// URL"); return false; }
    var typed = keyEl ? String(keyEl.value || "").trim() : "";
    var key = typed || String(raw.asrKey || prev.asrKey || "");
    var model = modelEl ? String(modelEl.value || "").trim() : "";
    raw.asrEngine = eng; raw.asrBase = base; raw.asrKey = key; raw.asrModel = model;
    try{ localStorage.setItem("nd_api_cfg_v1", JSON.stringify(raw)); }
    catch(e){ asrToast((typeof isQuotaErr === "function" && isQuotaErr(e)) ? "存储空间已满，语音识别设置未保存" : "语音识别设置保存失败"); return false; }
    if(keyEl){ keyEl.value = ""; keyEl.placeholder = key ? "已保存（留空 = 不修改）" : "sk-…（填写后启用云端识别）"; }
    if(typeof settingsClearDirty === "function") settingsClearDirty("btn_save_asr");
    if(typeof settingsToast === "function") settingsToast("已保存"); else asrToast("已保存");
    return true;
  }catch(e){ asrToast("语音识别设置读取或保存失败：" + (e && e.message || e)); return false; }
};

(function(){
  function startAsrObserver(){
    try{ window.asrMountMic(); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
    if(typeof MutationObserver !== "function" || typeof document === "undefined" || !document.body) return;
    if(window.__asrMO) return;
    try{
      window.__asrMO = new MutationObserver(function(muts){
        for(var i = 0; i < muts.length; i++){
          var added = muts[i].addedNodes || [];
          for(var j = 0; j < added.length; j++){
            var n = added[j];
            if(!n || n.nodeType !== 1) continue;
            if((n.classList && (n.classList.contains("cb-inputrow") || n.classList.contains("chatbar"))) || (n.querySelector && n.querySelector(".cb-inputrow"))){ window.asrMountMic(); return; }
          }
        }
      });
      window.__asrMO.observe(document.body, { childList: true, subtree: true });
    }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  }
  if(typeof document === "undefined") return;
  if(document.readyState === "loading" && document.addEventListener){
    document.addEventListener("DOMContentLoaded", startAsrObserver);
  }else{
    startAsrObserver();
  }
})();
