/* RP_SCENEIMG: 场景配图（2026-11-24 用户拍板双通道 MVP）
 * 通道 A「api」: 复用 RP_NET.generateImage（OpenAI 兼容 /images/generations，
 *   用设置里的 API 地址/Key + 生图模型）；通道 B「pollinations」: 免费 GET URL
 *   出图、无需 Key（限流与画质见设置页说明），返回图片 URL 直接存。
 * 触发两条：场景卡「配图」按钮（手动，界面层浮层）与 CG 定格自动落图
 *   （chat.js 在结算 notices 里见到 kind=cg 时调 autoCgImage，后台异步、
 *   失败静默，成功后由界面层按消息 mid 挂图落盘）。
 * prompt 程序拼装（场景卡字段 + 在场人物外貌 + 统一画风词），不额外花
 *   一次文本模型调用。开关：cfg.imgSrc 选通道（默认 pollinations），
 *   RP cfg.cgAuto 控自动落图（默认开），RP cfg.apex 无关。 */
var RP_SCENEIMG = (function(){
"use strict";
var PERIOD = {dawn: "清晨", morning: "上午", noon: "正午", afternoon: "午后", dusk: "黄昏", night: "夜晚", midnight: "深夜"};
var WX = {clear: "晴朗", cloudy: "多云", rain: "细雨", snow: "飘雪", fog: "薄雾", storm: "暴雨"};

function buildPrompt(scene, opts){
opts = opts || {};
scene = scene || {};
var parts = ["场景插画"];
if(scene.place) parts.push("地点：" + scene.place);
var per = PERIOD[scene.period] || scene.period || "";
var wx = scene.weatherName || WX[scene.weather] || scene.weather || "";
var meta = [per, wx].filter(Boolean).join("，");
if(meta) parts.push(meta);
if(scene.present && scene.present.length){
var pres = scene.present.map(function(nm){
var ap = opts.appearance && opts.appearance[nm];
return ap ? nm + "（" + String(ap).slice(0, 40) + "）" : nm;
}).join("、");
parts.push("在场：" + pres);
}
if(scene.diary) parts.push("画面：" + String(scene.diary).slice(0, 80));
else if(opts.excerpt) parts.push("画面：" + String(opts.excerpt).replace(/\s+/g, " ").slice(0, 60));
parts.push("细腻叙事插画，电影感构图，柔和光影，画面中不要出现文字");
return parts.join("。");
}

function channelOf(cfg, rpCfg){
var src = (cfg && cfg.imgSrc) || (rpCfg && rpCfg.imgSrc) || "pollinations";
if(src === "api"){
/* 生图地址/Key 可单独配（imgBase/imgKey），留空共用聊天网关 */
var eb = cfg && (cfg.imgBase || cfg.base), ek = cfg && (cfg.imgKey || cfg.key);
return (eb && ek && cfg.imgModel) ? "api" : null;
}
return "pollinations";
}

function pollinationsUrl(prompt, seed){
return "https://image.pollinations.ai/prompt/" + encodeURIComponent(String(prompt || ""))
+ "?width=1024&height=640&seed=" + (seed == null ? 42 : seed) + "&model=flux";
}

/* 免费通道的 sana 模型读不懂中文（2026-11-24 实测：中文 prompt 出的图
 * 与场景完全无关的风景；英文 prompt 则准确还原医院走廊+米色风衣回头）。
 * 故 pollinations 通道出图前先用摘要模型把中文 prompt 改写成英文
 * （ST 式两段：文本模型写 prompt、生图源只管画），失败回落原文。
 * api 通道（gpt-image 类）中文可直读，不翻译。结果按原文缓存。 */
var _trCache = {};
function _mostlyCjk(s){
var cjk = 0, total = 0;
for(var i = 0; i < s.length; i++){
var c = s.charCodeAt(i);
if(c > 127){ total++; if(c >= 0x4e00 && c <= 0x9fff) cjk++; }
}
return total > 0 && cjk / total > 0.3;
}
async function translatePrompt(cfg, zh){
if(!zh || !_mostlyCjk(zh)) return zh;
if(_trCache[zh]) return _trCache[zh];
var out = zh;
try{
if(typeof RP_NET !== "undefined" && RP_NET.complete){
var model = (cfg && (cfg.summaryModel || cfg.model)) || undefined;
var r = await RP_NET.complete(cfg,
[{role: "user", content: "Rewrite the following Chinese scene description as one English image-generation prompt. Output ONLY the English prompt, no explanation. Keep place, time of day, weather, characters and their appearance, and the key action.\n\n" + zh}],
0.3, model);
var en = String(r || "").trim().replace(/^["']|["']$/g, "");
if(en && !_mostlyCjk(en)) out = en;
}
}catch(e){ console.warn('[fusheng]', e && e.message || e); }
_trCache[zh] = out;
if(Object.keys(_trCache).length > 40) delete _trCache[Object.keys(_trCache)[0]];
return out;
}

/* 返回图片引用：api 通道是 data URL（b64），pollinations 是 https URL。
 * 界面层落盘前会把 data URL 压成 768 宽 JPEG（见 app_rundata shrinkImgForStore）。 */
async function generate(cfg, rpCfg, prompt, seed){
var ch = channelOf(cfg, rpCfg);
if(!ch) throw new Error("生图未配置：请在设置里选生图来源（自定义端点需填生图模型）");
if(ch === "api"){
if(typeof RP_NET === "undefined" || !RP_NET.generateImage) throw new Error("生图通道不可用");
return await RP_NET.generateImage(cfg, prompt, cfg.imgModel);
}
var en = await translatePrompt(cfg, prompt);
return pollinationsUrl(en, seed);
}

function cgAutoOn(){
try{
if(typeof getRpCfg !== "function") return true;
var c = getRpCfg();
return !c || c.cgAuto !== false;
}catch(e){ return true; }
}

/* 场景配图自动化（2026-12-15）：LLM 正文落定后自动为场景卡生成配图。
 * 设置页可开关（sceneAuto 默认开）与频率：mode=scene 每幕（每次出现场景卡），
 * mode=turns 每 N 轮（sceneAutoEvery，按该聊的 AI 回复轮数计数）。 */
function sceneAutoCfg(){
try{
var c = (typeof getRpCfg === "function") ? (getRpCfg() || {}) : {};
var mode = (c.sceneAutoMode === "turns") ? "turns" : "scene";
var every = parseInt(c.sceneAutoEvery, 10);
if(!(every >= 1)) every = 3;
if(every > 50) every = 50;
return {on: c.sceneAuto !== false, mode: mode, every: every};
}catch(e){ return {on: true, mode: "scene", every: 3}; }
}
function sceneAutoOn(){ return sceneAutoCfg().on; }

var AUTO_STATE_KEY = "nd_sceneauto_state_v1";
function _loadAutoState(){
try{ return JSON.parse(localStorage.getItem(AUTO_STATE_KEY) || "{}") || {}; }
catch(e){ return {}; }
}
function _saveAutoState(m){
try{ localStorage.setItem(AUTO_STATE_KEY, JSON.stringify(m)); }catch(e){}
}
/* 频率闸门：每次 AI 回复落定调用一次（scene 可空，轮数照计）。
 * 返回 true 表示本轮应自动生图（同时要求 scene 存在）。 */
function shouldAutoScene(chatKey, scene, opts){
try{
var cfg = sceneAutoCfg();
if(!cfg.on) return false;
opts = opts || {};
var st = _loadAutoState();
var k = String(chatKey || "");
var rec = st[k] || {turns: 0};
if(opts.countTurn !== false){
rec.turns = (parseInt(rec.turns, 10) || 0) + 1;
st[k] = rec;
_saveAutoState(st);
}
if(!scene || typeof scene !== "object") return false;
if(cfg.mode === "turns") return ((parseInt(rec.turns, 10) || 0) % cfg.every) === 0;
return true;
}catch(e){ return false; }
}

function _sleep(ms){
return new Promise(function(res){ setTimeout(res, ms); });
}
function _safeImgRef(u){
return typeof u === "string" && /^(data:image\/|https:\/\/)/i.test(u);
}
/* 免费通道返回的是远端 URL，503/限流时 <img> 只会裂图；浏览器里先预加载验活。
 * 无 Image（单测环境）直接放行。 */
function _probeImage(url, timeoutMs){
return new Promise(function(resolve){
if(typeof Image === "undefined"){ resolve(true); return; }
var done = false;
var finish = function(ok){
if(done) return;
done = true;
try{ clearTimeout(timer); }catch(e){}
resolve(ok);
};
var timer = setTimeout(function(){ finish(false); }, timeoutMs || 20000);
try{
var im = new Image();
im.onload = function(){ finish(true); };
im.onerror = function(){ finish(false); };
im.src = url;
}catch(e){ finish(false); }
});
}
/* 自动场景配图：失败静默重试（默认总共 3 次，退避递增），全部失败返回 null 不抛错。
 * 不阻塞阅读/输入：调用方 fire-and-forget。 */
async function autoSceneImage(args){
args = args || {};
var scene = args.scene || {};
var cfg = args.cfg || {};
var rpCfg = args.rpCfg || null;
var prompt = buildPrompt(scene, {appearance: args.appearance, excerpt: args.excerpt});
var retries = (args.retries == null) ? 2 : Math.max(0, parseInt(args.retries, 10) || 0);
var delay = (args.retryDelay == null) ? 1500 : Math.max(0, parseInt(args.retryDelay, 10) || 0);
var seedBase = (args.seed != null) ? (parseInt(args.seed, 10) || 0) : (Date.now() % 100000);
for(var attempt = 0; attempt <= retries; attempt++){
try{
var url = await generate(cfg, rpCfg, prompt, (seedBase + attempt) % 100000);
if(!_safeImgRef(url)) throw new Error("bad image ref");
var ok = await _probeImage(url, args.loadTimeout || 20000);
if(!ok) throw new Error("image load failed");
return url;
}catch(e){
if(attempt < retries && delay){
try{ await _sleep(delay * (attempt + 1)); }catch(_e){}
}
}
}
return null;
}

var lastAutoAt = 0;
/* CG 定格自动落图：节流（35 秒内最多一张，Pollinations 免费档限流更严，
 * 撞限流也只是这张不出）、失败返回 null 静默。成功返回图片引用字符串。 */
async function autoCgImage(args){
try{
args = args || {};
var now = Date.now();
if(now - lastAutoAt < 35000) return null;
lastAutoAt = now;
var prompt = buildPrompt(args.scene, {appearance: args.appearance, excerpt: args.excerpt});
return await generate(args.cfg, null, prompt, (now % 100000));
}catch(e){ return null; }
}

return {
buildPrompt: buildPrompt, channelOf: channelOf,
pollinationsUrl: pollinationsUrl, generate: generate,
translatePrompt: translatePrompt,
cgAutoOn: cgAutoOn, autoCgImage: autoCgImage,
sceneAutoCfg: sceneAutoCfg, sceneAutoOn: sceneAutoOn,
shouldAutoScene: shouldAutoScene, autoSceneImage: autoSceneImage,
AUTO_STATE_KEY: AUTO_STATE_KEY
};
})();
