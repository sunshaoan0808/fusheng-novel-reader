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

/* 人物视觉锚点：从角色卡字段提取性别/年龄/外貌标志特征（发色、发型、耳钉、纹身位置等），
 * 去掉「原文引句」与证据编号，按标志性排序取关键条目，避免场景描述把人物设定冲掉。
 * 返回空字符串表示卡上无可锚定信息（不编造）。 */
function characterAnchor(fieldsOrCard, name){
var card = (fieldsOrCard && (fieldsOrCard.fields || fieldsOrCard.worldbook || fieldsOrCard.altGreetings || fieldsOrCard.greeting)) ? fieldsOrCard : null;
var fields = card ? (card.fields || {}) : (fieldsOrCard || {});
var g = String(fields.gender == null ? "" : fields.gender).trim();
if(!g && card) { var gt = _cardEntryText(card, name); var gm0 = gt.match(/性别\s*[:：]\s*(男|女)/); if(gm0) g = gm0[1]; }
var gender = "";
var gm = g.match(/^(男|女)/);
if(gm) gender = gm[1];
else if(/女性|女人|女子|女。/.test(g)) gender = "女";
else if(/男性|男人|男子|男。/.test(g)) gender = "男";
var ageRaw = String(fields.age_stage == null ? "" : fields.age_stage).trim();
if(!ageRaw && card){ var at = _cardEntryText(card, name); var am = at.match(/年龄\s*[:：]\s*([^\n；;，,]+)/); if(am) ageRaw = am[1].trim(); }
var age = ageRaw.split(/[。；;「（(—–-]/)[0].trim().slice(0, 24);
var look = _cleanAppearance(fields.appearance_feature || fields.visual_identity || fields.physical_marks || "");
if(!look && fields.voice_dressing) look = String(fields.voice_dressing).replace(/[「“][^」”]*[」”]/g, "").replace(/\s+/g, " ").trim().slice(0, 120);
if(!look && card) look = _lookFromCard(card, name);
var parts = [];
if(gender) parts.push("性别：" + gender);
if(age) parts.push("年龄：" + age);
if(look) parts.push("外貌：" + look);
return parts.join("；");
}
function _cleanAppearance(v){
var raw = String(v == null ? "" : v);
if(!raw.trim()) return "";
raw = raw.replace(/「[^」]*」/g, "").replace(/『[^』]*』/g, "")
  .replace(/\([^)]*\)/g, "").replace(/（[^）]*）/g, "");
var segs = raw.split(/[-•·]/).map(function(x){
return x.replace(/^[\s:：、，,]+|[\s:：、，,]+$/g, "").replace(/[：:]\s*$/, "").trim();
}).filter(function(x){ return x.length >= 2; });
if(!segs.length) return "";
var scored = segs.map(function(txt, i){
var sc = 0;
if(/纹身|刺青|胎记|疤痕|伤/.test(txt)) sc += 6;
if(/发色|红发|金发|白发|黑发|长发|短发|马尾|发髻|卷发|刘海|染发|染成/.test(txt)) sc += 4;
if(/耳钉|耳洞|耳环/.test(txt)) sc += 3;
if(/眼|眉|脸|唇|鼻|肤|肌/.test(txt)) sc += 2;
if(/裙|衣|裤|鞋|外套|风衣|衬衫|内衣/.test(txt)) sc += 2;
if(/体格|健壮|瘦弱|高|身材|手茧|手上|脖子|肩/.test(txt)) sc += 2;
if(i < 2) sc += 1;
return {txt: txt, i: i, sc: sc};
});
scored.sort(function(a, b){ return (b.sc - a.sc) || (a.i - b.i); });
var picked = [], len = 0;
for(var k = 0; k < scored.length; k++){
var it = scored[k];
if(picked.length && len + it.txt.length > 260) continue;
picked.push(it); len += it.txt.length;
if(len >= 240) break;
}
picked.sort(function(a, b){ return a.i - b.i; });
return picked.map(function(x){ return x.txt; }).join("，").slice(0, 280);
}
/* 2026-12-17 生图摘录清洗: 酒馆卡/预设回复常以 :::newspaper 状态栏、<summary>、<small>、
 * OOC 存档前缀开头, 取原文前 60 字会把协议元数据当画面。先剥外壳, 只留真正叙事。 */
function cleanExcerpt(text){
var s = String(text == null ? "" : text);
s = s.replace(/^\s*【OOC 存档·[^】]*】\s*/, "");
var cm = s.match(/<content>([\s\S]*?)<\/content>/i);
if(cm) s = cm[1];
s = s.replace(/:::\s*newspaper[\s\S]*?:::/gi, " ")
  .replace(/<摘要>[\s\S]*?<\/摘要>/gi, " ")
  .replace(/<small>[\s\S]*?<\/small>/gi, " ")
  .replace(/<roleplay_options[\s\S]*?<\/roleplay_options>/gi, " ")
  .replace(/<UpdateVariable>[\s\S]*?<\/UpdateVariable>/gi, " ")
  .replace(/<status_current_variables>[\s\S]*?<\/status_current_variables>/gi, " ")
  .replace(/<StatusPlaceHolderImpl\s*\/?>/gi, " ")
  .replace(/```[\s\S]*?```/g, " ")
  .replace(/<[^>]+>/g, " ")
  .replace(/&nbsp;/gi, " ").replace(/&amp;/gi, "&").replace(/&lt;/gi, "<").replace(/&gt;/gi, ">").replace(/&quot;/gi, "\"");
s = s.replace(/^[\s\u3000]+|[\s\u3000]+$/g, "").replace(/\s+/g, " ");
return s;
}

/* 从 :::newspaper 状态栏提取场景字段(导入酒馆卡没有 <scene> 协议时兜底):
 * :::newspaper 日期|星期|时间 / 角色 # 标题 # 诗句 # 地点 ✦ 天气 ::: */
function parseNewspaperScene(content){
var m = String(content == null ? "" : content).match(/:::\s*newspaper\s+([\s\S]*?)\s*:::/i);
if(!m) return null;
var s = m[1].trim();
var slash = s.search(/[\/／]/);
if(slash < 0) return null;
var left = s.slice(0, slash), right = s.slice(slash + 1);
var time = "";
var tm = left.match(/(\d{1,2})\s*[:：]\s*(\d{2})/);
if(tm) time = tm[1] + ":" + tm[2];
var hour = tm ? parseInt(tm[1], 10) : -1;
var period = "";
if(hour >= 0){
if(hour < 5) period = "midnight";
else if(hour < 8) period = "dawn";
else if(hour < 12) period = "morning";
else if(hour < 14) period = "noon";
else if(hour < 18) period = "afternoon";
else if(hour < 21) period = "dusk";
else if(hour < 24) period = "night";
}
var parts = right.split(/[#＃]+/).map(function(x){ return x.trim(); }).filter(Boolean);
if(parts.length < 2) return null;
var person = parts.shift();
var last = parts.pop();
var place = last, weatherName = "";
var sp = last.split(/[✦✧]/);
if(sp.length >= 2){ place = sp.shift().trim(); weatherName = sp.join("✦").trim(); }
else {
var wm = last.match(/^(.*?)((?:今|令|转)?(?:晴|阴|雨|雪|云|风|雾|暖|凉|寒|热|湿|阴天).*)$/);
if(wm && wm[1].trim()){ place = wm[1].trim(); weatherName = wm[2].trim(); }
}
return {place:place || "", period:period, time:time, weatherName:weatherName || "", person:person || ""};
}

function _cardEntryText(card, name){
try{
var entries = Array.isArray(card && card.worldbook) ? card.worldbook : [];
var nm = String(name || "").trim();
for(var i = 0; i < entries.length; i++){
var e = entries[i] || {};
var comment = String(e.comment || e.name || e.title || "");
var keys = Array.isArray(e.keys) ? e.keys : (Array.isArray(e.key) ? e.key : []);
var hit = nm && (comment.indexOf(nm) >= 0 || keys.some(function(k){ return String(k).indexOf(nm) >= 0; })
  || String(e.content || "").indexOf(nm) >= 0);
if(hit) return String(e.content || "");
}
}catch(e){}
return "";
}
function _lookFromCard(card, name){
try{
var c = _cardEntryText(card, name);
if(c){
var out = [];
var m = c.match(/外貌描写\s*[:：]([\s\S]*?)(?=\n\s*(?:穿着风格|性格|背景|核心身份|$))/);
if(m) out.push(m[1]);
var m2 = c.match(/穿着风格\s*[:：]([\s\S]*?)(?=\n\s*(?:性格|背景|核心身份|外貌描写|$))/);
if(m2) out.push(m2[1]);
if(out.length) return out.join("；").replace(/[ \t]+/g, " ").replace(/\n+/g, "；").replace(/[；;]{2,}/g, "；").replace(/^[；;\s]+|[；;\s]+$/g, "").trim().slice(0, 360);
}
var txt = [card && card.description, card && card.greeting, card && (card.altGreetings || []).join(" ")].filter(Boolean).join("\n");
if(!txt) return "";
var sents = txt.replace(/<[^>]+>/g, " ").split(/[\n。！？]/).map(function(x){ return x.trim(); }).filter(function(x){
return x.length >= 8 && /(发|髪|发型|眼镜|针织|毛衣|外套|风衣|衬衫|裙|裤|鞋|围巾|耳钉|耳环|项链|手表|疤|胎记|纹身|皮肤|肤色|眉眼|眼睛|脸|唇|鼻|胖|瘦|高挑|身高|岁)/.test(x);
});
return sents.slice(0, 2).join("；").slice(0, 260);
}catch(e){ return ""; }
}
function buildPrompt(scene, opts){
opts = opts || {};
scene = scene || {};
var parts = ["场景插画"];
if(scene.place) parts.push("地点：" + scene.place);
var per = PERIOD[scene.period] || scene.period || "";
var wx = scene.weatherName || WX[scene.weather] || scene.weather || "";
var meta = [per, wx].filter(Boolean).join("，");
if(meta) parts.push(meta);
if(scene.diary) parts.push("画面：" + String(scene.diary).slice(0, 80));
else if(opts.excerpt){
var ex = cleanExcerpt(opts.excerpt);
if(ex) parts.push("画面：" + ex.slice(0, 160));
}
var names = (scene.present||[]).slice();
if(scene.present && scene.present.length){
var pres = scene.present.map(function(nm){
var ap = opts.appearance && opts.appearance[nm];
if(ap && typeof ap === "object") ap = ap.text || ap.anchor || "";
return ap ? nm + "（" + String(ap).slice(0, 320) + "）" : nm;
}).join("、");
/* 人物锚点放在场景画面之后并加硬约束，避免被画面/正文摘录冲掉 */
parts.push("在场：" + pres);
parts.push("人物设定优先于画面描述：严格保持每个人的性别、年龄、发型发色、纹身位置与图案等标志特征，不得更改或省略");
parts.push("人物比例：年龄、丰腴/丰满等体态描写不等于矮壮；所有成年人物保持正常成人的身高与人体比例，身形舒展匀称，不要五短身材、不要矮胖敦实、不要Q版短身、不要压缩腿长");
}
var sceneText = cleanExcerpt(opts.excerpt||"") + " " + String(scene.diary||"") + " " + String(scene.place||"");
if(typeof RP_IMGLOOK !== "undefined"){
var exLook = (typeof RP_IMGLOOK.promptConstraint==="function") ? RP_IMGLOOK.promptConstraint(names, opts.appearance||{}, sceneText, opts.exclusions||{}) : "";
if(exLook) parts.push(exLook);
}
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
[{role: "user", content: "Rewrite the following Chinese scene description as one English image-generation prompt. Output ONLY the English prompt, no explanation. Keep place, time of day, weather, characters and the key action. Preserve every character's gender, age, hair color and hairstyle, and every tattoo (exact body location and design) exactly as written; do not change or omit them.\n\n" + zh}],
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
if(opts.force) return true;
if(cfg.mode === "turns") return ((parseInt(rec.turns, 10) || 0) % cfg.every) === 0;
return true;
}catch(e){ return false; }
}

function hashSeed(str){
var s = String(str == null ? "" : str), h = 2166136261;
for(var i = 0; i < s.length; i++){ h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
return Math.abs(h >>> 0) % 100000;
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
var prompt = buildPrompt(scene, {appearance: args.appearance, excerpt: args.excerpt, exclusions: args.exclusions});
var retries = (args.retries == null) ? 2 : Math.max(0, parseInt(args.retries, 10) || 0);
var delay = (args.retryDelay == null) ? 1500 : Math.max(0, parseInt(args.retryDelay, 10) || 0);
var seedBase = (args.seed != null) ? (parseInt(args.seed, 10) || 0)
: (args.seedKey ? hashSeed(args.seedKey) : (Date.now() % 100000));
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
var prompt = buildPrompt(args.scene, {appearance: args.appearance, excerpt: args.excerpt, exclusions: args.exclusions});
return await generate(args.cfg, null, prompt, (now % 100000));
}catch(e){ return null; }
}

return {
buildPrompt: buildPrompt, characterAnchor: characterAnchor, cleanExcerpt: cleanExcerpt, parseNewspaperScene: parseNewspaperScene, hashSeed: hashSeed, channelOf: channelOf,
pollinationsUrl: pollinationsUrl, generate: generate, probeImage: _probeImage,
translatePrompt: translatePrompt,
cgAutoOn: cgAutoOn, autoCgImage: autoCgImage,
sceneAutoCfg: sceneAutoCfg, sceneAutoOn: sceneAutoOn,
shouldAutoScene: shouldAutoScene, autoSceneImage: autoSceneImage,
AUTO_STATE_KEY: AUTO_STATE_KEY
};
})();
