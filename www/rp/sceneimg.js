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
 * 兼容传统 SillyTavern 卡（description/personality/scenario/worldbook/开场白）与结构化 fields。
 * 返回空字符串表示卡上无可锚定信息（不编造）。 */
function _textOf(v){
if(v == null) return "";
if(typeof v === "string") return v;
if(typeof v === "number" || typeof v === "boolean") return String(v);
if(typeof v === "object"){
  if(Array.isArray(v)) return v.map(_textOf).filter(Boolean).join("；");
  if(Array.isArray(v.items)) return v.items.map(_textOf).filter(Boolean).join("；");
  if(typeof v.v === "string" && v.v) return v.v;
  if(typeof v.text === "string" && v.text) return v.text;
  return "";
}
return String(v);
}
function _safeModuleCall(fn){
try{ return fn(); }catch(e){ return null; }
}
/* 复用既有模块的显示/协议清洗（RP_SELFCHECK / RP_VARBLOCK / RP_PCOMMENTS / RP_CHAT），
 * 单测或旧页面未加载时由下面的正则兜底，行为只剥协议不改正文。 */
function _stripServiceModules(s){
var out = String(s == null ? "" : s);
var scRes = _safeModuleCall(function(){
if(typeof RP_SELFCHECK !== "undefined" && RP_SELFCHECK && typeof RP_SELFCHECK.stripCheckBlock === "function") return RP_SELFCHECK.stripCheckBlock(out);
return null;
});
if(scRes && scRes.error === "" && typeof scRes.text === "string") out = scRes.text;
var vbRes = _safeModuleCall(function(){
if(typeof RP_VARBLOCK !== "undefined" && RP_VARBLOCK && typeof RP_VARBLOCK.stripBlocks === "function") return RP_VARBLOCK.stripBlocks(out);
return null;
});
if(typeof vbRes === "string") out = vbRes;
var pcRes = _safeModuleCall(function(){
if(typeof RP_PCOMMENTS !== "undefined" && RP_PCOMMENTS && typeof RP_PCOMMENTS.strip === "function") return RP_PCOMMENTS.strip(out);
return null;
});
if(pcRes && pcRes.changed && typeof pcRes.text === "string") out = pcRes.text;
var chatRes = _safeModuleCall(function(){
if(typeof RP_CHAT !== "undefined" && RP_CHAT && typeof RP_CHAT.cleanOut === "function") return RP_CHAT.cleanOut(out);
return null;
});
if(typeof chatRes === "string") out = chatRes;
return out;
}
function _stripProtocolBlocks(s){
var out = String(s == null ? "" : s);
out = out.replace(/<!--[\s\S]*?-->/g, " ");
out = out.replace(/<rp_check\b[^>]*>[\s\S]*?(?:<\/rp_check\s*>|$)/gi, " ");
out = out.replace(/<rp_previous_review\b[^>]*>[\s\S]*?(?:<\/rp_previous_review\s*>|$)/gi, " ");
out = out.replace(/<rppc-data\b[^>]*>[\s\S]*?(?:<\/rppc-data\s*>|$)/gi, " ");
out = out.replace(/<think(?:ing)?\b[^>]*>[\s\S]*?(?:<\/think(?:ing)?\s*>|$)/gi, " ");
out = out.replace(/<｜begin▁of▁thinking｜>[\s\S]*?(?:<｜end▁of▁thinking｜>|$)/g, " ");
out = out.replace(/<(?:UpdateVariable|updatevariable|update)\b[^>]*>[\s\S]*?(?:<\/(?:UpdateVariable|updatevariable|update)\s*>|$)/gi, " ");
out = out.replace(/<status_current_variables\b[^>]*>[\s\S]*?(?:<\/status_current_variables\s*>|$)/gi, " ");
out = out.replace(/<StatusPlaceHolderImpl\b[^>]*\/?>/gi, " ");
out = out.replace(/<roleplay_options\b[^>]*>[\s\S]*?(?:<\/roleplay_options\s*>|$)/gi, " ");
out = out.replace(/<options\b[^>]*>[\s\S]*?(?:<\/options\s*>|$)/gi, " ");
out = out.replace(/<option\b[^>]*>[\s\S]*?(?:<\/option\s*>|$)/gi, " ");
out = out.replace(/<small\b[^>]*>[\s\S]*?(?:<\/small\s*>|$)/gi, " ");
out = out.replace(/<SUOT\b[^>]*>[\s\S]*?(?:<\/SUOT\s*>|$)/gi, " ");
out = out.replace(/<(?:摘要|summary)\b[^>]*>[\s\S]*?(?:<\/(?:摘要|summary)\s*>|$)/gi, " ");
out = out.replace(/<scene\b[^>]*>[\s\S]*?(?:<\/scene\s*>|$)/gi, " ");
out = out.replace(/<diary\b[^>]*>[\s\S]*?(?:<\/diary\s*>|$)/gi, " ");
out = out.replace(/<fsbgm-data\b[^>]*>[\s\S]*?(?:<\/fsbgm-data\s*>|$)/gi, " ");
out = out.replace(/<(?:system|instructions|prompt_note|hidden)\b[^>]*>[\s\S]*?(?:<\/\1\s*>|$)/gi, " ");
out = out.replace(/<(details|template)\b[^>]*>[\s\S]*?(?:<\/\1\s*>|$)/gi, " ");
out = out.replace(/<(style|script)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, " ");
out = out.replace(/<([a-z][a-z0-9_-]*(?:-data|_data|_tag|_block))\b[^>]*>[\s\S]*?<\/\1\s*>/gi, " ");
/* 状态栏/面板协议块：:::newspaper / :::emotion_status / :::xxx ... ::: */
out = out.replace(/:::\s*[A-Za-z_\u4e00-\u9fff][\w\u4e00-\u9fff-]*[\s\S]*?:::/g, " ");
out = out.replace(/:::\s*newspaper\b[\s\S]*$/gi, " ");
/* 场景/时间增量/变量标记 */
out = out.replace(/[⟦〚][^⟧〛]*[⟧〛]/g, " ");
return out;
}
function _sanitizeExcerptText(text, keepLines){
var s = String(text == null ? "" : text);
s = _stripServiceModules(s);
var blocks = [];
s.replace(/<content\b[^>]*>([\s\S]*?)<\/content\s*>/gi, function(_m, inner){ blocks.push(inner); return " "; });
if(blocks.length) s = blocks.join(" ");
s = _stripProtocolBlocks(s);
/* OOC/系统提示/元话术：只剥括号/整行元数据，不碰正常叙事。 */
s = s.replace(/^\s*【\s*[^】]{0,24}(?:主页|开场|状态|系统|OOC|存档|选项|摘要|提示|面板|角色卡)[^】]{0,24}】\s*/gi, " ");
s = s.replace(/【\s*[^】]*(?:OOC|系统提示|作者注|选项|存档)[^】]*】/gi, " ");
s = s.replace(/\[(?:OOC|SYSTEM|系统|作者注|选项|提示)[^\]]*\]/gi, " ");
s = s.replace(/[（(]\s*(?:OOC|系统提示|作者注|PS|提示)\s*[:：]?[^)）]*[)）]/gi, " ");
s = s.replace(/(^|[\n\r])\s*(?:OOC|System|系统提示|作者注|模型备注|Prompt)\s*[:：][^\n\r]*/gi, "$1");
s = s.replace(/(^|[\n\r])\s*(?:好的|好|嗯|OK|Okay)[，,]?\s*这是(?:你|您)(?:所)?(?:需要|需求|要求)的(?:最终)?输出[：:]?[^\n\r]*/gi, "$1");
s = s.replace(/(^|[\n\r])\s*(?:以下是|这是)(?:你|您)(?:所)?(?:需要|需求|要求)?的?(?:最终)?输出[：:]?[^\n\r]*/gi, "$1");
s = s.replace(/(^|[\n\r])\s*最终输出[：:]?[^\n\r]*/gi, "$1");
/* 复用 app 端选项卡解析（若已加载），去掉尾部的 plain/SUOT/options 块。 */
if(typeof parseAnyOptCard === "function"){
try{ var oc = parseAnyOptCard(s); if(oc && oc.full) s = s.replace(oc.full, " "); }catch(e){}
}
/* 兜底：尾巴上的选择引导 + 连续编号选项（2-6 条，1..n）。 */
s = s.replace(/(?:^|\n)\s*(?:请选择|选择你的下一步行动|下一步行动|选项)[^\n]*\n(?:\s*(?:\d{1,2}\s*[.、．)）:：]|[①-⑥])[^\n]*\n?){2,6}\s*$/gi, "\n");
/* 代码围栏与残余 HTML/实体 */
s = s.replace(/```[\s\S]*?```/g, " ");
s = s.replace(/&nbsp;|&#160;/gi, " ").replace(/&emsp;|&#8195;/gi, " ")
  .replace(/&amp;/gi, "&").replace(/&lt;/gi, "<").replace(/&gt;/gi, ">")
  .replace(/&quot;/gi, "\"").replace(/&#0*39;|&apos;/gi, "'");
s = s.replace(/<[^>]*>/g, " ");
s = s.replace(/[\u200B-\u200D\uFEFF]/g, "");
if(keepLines){
s = s.replace(/[ \t\u3000]+/g, " ").replace(/ *\n */g, "\n").replace(/\n{2,}/g, "\n");
s = s.replace(/^[\s\u3000]+|[\s\u3000]+$/g, "");
}else{
s = s.replace(/^[\s\u3000]+|[\s\u3000]+$/g, "").replace(/\s+/g, " ");
}
return s;
}
/* 2026-12-17 生图摘录清洗: 酒馆卡/预设回复常以 :::newspaper 状态栏、<summary>、<small>、
 * OOC 存档前缀开头, 取原文前 60 字会把协议元数据当画面。先复用显示清洗并剥外壳,
 * 只留真正叙事；默认截断到 200 字内的干净场景摘录。 */
function cleanExcerpt(text, maxLen){
var s = _sanitizeExcerptText(text);
var lim = (maxLen == null) ? 200 : parseInt(maxLen, 10);
if(!(lim > 0)) lim = 200;
if(s.length > lim) s = s.slice(0, lim);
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
function _periodFromLabel(v){
var s = String(v == null ? "" : v).trim();
if(!s) return "";
if(/^(dawn|morning|noon|afternoon|dusk|night|midnight)$/i.test(s)) return s.toLowerCase();
if(/清晨|早晨|黎明|破晓/.test(s)) return "dawn";
if(/上午|早上/.test(s)) return "morning";
if(/正午|中午/.test(s)) return "noon";
if(/下午|午后/.test(s)) return "afternoon";
if(/黄昏|傍晚|日落/.test(s)) return "dusk";
if(/深夜|午夜|凌晨/.test(s)) return "midnight";
if(/夜晚|晚上|夜里/.test(s)) return "night";
return "";
}
/* <scene>/<diary>/[⟦地点=…⟧] 与 :::newspaper 字段兜底（导入卡没有协议时尽量取得到）。 */
function parseSceneFields(content){
var s = String(content == null ? "" : content);
var out = {place:"", period:"", weather:"", weatherName:"", diary:"", present:[], person:"", time:""};
var has = false;
var sceneM = s.match(/<scene\b[^>]*>([\s\S]*?)<\/scene\s*>/i);
if(sceneM){
var inner = sceneM[1];
var mp = inner.match(/地点\s*[:：]\s*([^\n]+)/); if(mp){ out.place = mp[1].trim(); has = true; }
var mt = inner.match(/时段\s*[:：]\s*([^\s，,；;。\n]+)/); if(mt){ out.period = _periodFromLabel(mt[1]); has = true; }
var mw = inner.match(/天气\s*[:：]\s*([^\n，,；;。]+)/); if(mw){ out.weatherName = mw[1].trim(); has = true; }
var mpr = inner.match(/在场\s*[:：]\s*([^\n]+)/); if(mpr){
out.present = mpr[1].split(/[,，、]/).map(function(x){ return x.trim(); }).filter(Boolean); has = true;
}
}
var dm = s.match(/<diary\b[^>]*>([\s\S]*?)<\/diary\s*>/i);
if(dm){ var dt = _sanitizeExcerptText(dm[1]).slice(0, 120); if(dt){ out.diary = dt; has = true; } }
var mkRe = /[⟦〚]([^⟧〛]*)[⟧〛]/g, mm;
while((mm = mkRe.exec(s))){
var tg = String(mm[1] || "").trim();
var m1 = tg.match(/^地点\s*=\s*(.+)$/); if(m1 && !out.place){ out.place = m1[1].trim(); has = true; continue; }
var m2 = tg.match(/^天气\s*=\s*(.+)$/); if(m2 && !out.weatherName){ out.weatherName = m2[1].trim(); has = true; continue; }
var m3 = tg.match(/^在场\s*=\s*(.+)$/); if(m3 && !out.present.length){ out.present = m3[1].split(/[,，、]/).map(function(x){ return x.trim(); }).filter(Boolean); has = true; continue; }
var m4 = tg.match(/^\+\s*(\d+)\s*(分钟|小时|天)$/); if(m4){ out.timeAdd = (out.timeAdd || 0) + (+m4[1]) * (m4[2] === "小时" ? 60 : m4[2] === "天" ? 1440 : 1); has = true; }
}
var np = parseNewspaperScene(s);
if(np){
if(!out.place) out.place = np.place;
if(!out.period) out.period = np.period;
if(!out.weatherName) out.weatherName = np.weatherName;
out.person = np.person || out.person;
if(np.time && !out.time) out.time = np.time;
has = true;
}
return has ? out : null;
}

function characterAnchor(fieldsOrCard, name){
var src = fieldsOrCard;
if(typeof src === "string") src = {description: src};
var isCard = !!(src && typeof src === "object" && (
src.fields || src.worldbook || src.altGreetings || src.greeting ||
src.description || src.personality || src.scenario || src.raw || src.first_mes
));
var card = isCard ? src : null;
var fields = card ? (card.fields || {}) : (src && typeof src === "object" ? src : {});
var g = String(fields.gender == null ? "" : fields.gender).trim();
if(!g && card){ var gt = _cardEntryText(card, name) || _cardSourceText(card, name); var gm0 = gt.match(/性别\s*[:：]\s*(男|女)/); if(gm0) g = gm0[1]; }
var gender = "";
var gm = g.match(/^(男|女)/);
if(gm) gender = gm[1];
else if(/女性|女人|女子|女。/.test(g)) gender = "女";
else if(/男性|男人|男子|男。/.test(g)) gender = "男";
var ageRaw = String(fields.age_stage == null ? "" : fields.age_stage).trim();
if(!ageRaw && card){ var at = _cardEntryText(card, name) || _cardSourceText(card, name); var am = at.match(/年龄\s*[:：]\s*([^\n；;，,]+)/); if(am) ageRaw = am[1].trim(); }
var age = ageRaw.split(/[。；;「（(—–-]/)[0].trim().slice(0, 24);
var look = _cleanAppearance(fields.appearance_feature || fields.visual_identity || fields.physical_marks || fields.appearance || fields.looks || "");
if(!look && fields.voice_dressing) look = _cleanAppearance(_textOf(fields.voice_dressing).replace(/[「“][^」”]*[」”]/g, ""));
if(!look){
var srcCard = card;
if(!srcCard && fields && (fields.core_identity || fields.core_traits || fields.description || fields.personality || fields.scenario)){
srcCard = {fields: fields, description: fields.description, personality: fields.personality, scenario: fields.scenario};
}
if(srcCard) look = _lookFromCard(srcCard, name);
}
var parts = [];
if(gender) parts.push("性别：" + gender);
if(age) parts.push("年龄：" + age);
if(look) parts.push("外貌：" + look);
return parts.join("；");
}
function _cleanAppearance(v){
var raw = String(v == null ? "" : v);
if(!raw.trim()) return "";
raw = raw.replace(/<[^>]+>/g, " ").replace(/「[^」]*」/g, "").replace(/『[^』]*』/g, "")
  .replace(/\([^)]*\)/g, "").replace(/（[^）]*）/g, "")
  .replace(/\s*\n+\s*/g, "；").replace(/[ \t]+/g, " ");
var segs = raw.split(/[-•·]/).map(function(x){
return x.replace(/^[\s:：、，,；;]+|[\s:：、，,；;]+$/g, "").replace(/[：:]\s*$/, "").trim();
}).filter(function(x){ return x.length >= 2; });
if(!segs.length) return "";
var scored = segs.map(function(txt, i){
var sc = 0;
if(/纹身|刺青|胎记|疤痕|伤/.test(txt)) sc += 6;
if(/发色|红发|金发|白发|黑发|长发|短发|马尾|发髻|卷发|刘海|染发|染成|发丝|发尾/.test(txt)) sc += 4;
if(/耳钉|耳洞|耳环/.test(txt)) sc += 3;
if(/眼|眉|脸|唇|鼻|肤|肌|瞳|睫毛/.test(txt)) sc += 2;
if(/裙|衣|裤|鞋|外套|风衣|衬衫|内衣|针织|毛衣|围巾|帽/.test(txt)) sc += 2;
if(/体格|健壮|瘦弱|高挑|身高|身材|手茧|手上|脖子|肩|锁骨|手指|腰|腿/.test(txt)) sc += 2;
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
return picked.map(function(x){ return x.txt; }).join("，").replace(/[；;]{2,}/g, "；").replace(/^[；;，,\s]+|[；;，,\s]+$/g, "").slice(0, 280);
}
function _cardEntries(card, name){
try{
var entries = Array.isArray(card && card.worldbook) ? card.worldbook : [];
var nm = String(name || "").trim();
var cardName = String((card && card.name) || "").trim();
var matched = [], loose = [];
for(var i = 0; i < entries.length; i++){
var e = entries[i] || {};
if(e.disabled === true) continue;
var comment = String(e.comment || e.name || e.title || "");
var keys = Array.isArray(e.keys) ? e.keys
  : Array.isArray(e.key) ? e.key
  : Array.isArray(e.trigger_keywords) ? e.trigger_keywords
  : (Array.isArray(e.keywords) ? e.keywords : []);
var content = String(e.content || "");
var hit = nm && (comment.indexOf(nm) >= 0
  || keys.some(function(k){ return String(k).indexOf(nm) >= 0 || nm.indexOf(String(k)) >= 0; })
  || content.indexOf(nm) >= 0);
if(hit){ matched.push(content); continue; }
var hitCard = cardName && !nm && (comment.indexOf(cardName) >= 0 || content.indexOf(cardName) >= 0);
if(hitCard){ matched.push(content); continue; }
if(!comment && keys.length === 0) loose.push(content);
}
if(!matched.length && entries.length === 1 && entries[0] && !entries[0].disabled) matched.push(String(entries[0].content || ""));
if(!matched.length) matched = loose;
return matched.filter(Boolean);
}catch(e){ return []; }
}
function _cardEntryText(card, name){
var arr = _cardEntries(card, name);
return arr.length ? arr.join("\n") : "";
}
function _cardSourceText(card, name){
try{
var f = (card && card.fields) || {};
var out = [];
function add(v){ var s = String(v == null ? "" : v).trim(); if(s) out.push(s); }
add(f.core_identity); add(card && card.description);
add(f.core_traits); add(card && card.personality);
add(card && card.scenario); add(f.scenario);
add(card && card.greeting); add(f.greeting);
if(card && Array.isArray(card.altGreetings)) add(card.altGreetings[0]);
if(card && card.raw && typeof card.raw === "object"){ add(card.raw.description); add(card.raw.personality); }
return out.join("\n");
}catch(e){ return ""; }
}
var _APPEAR_TOP_LABELS = ["外貌描写","外貌特征","外貌","外形","长相","容貌","形象","外观","身体特征","标记特征","显著特征","发型发色","发色发型","发型","发色","头发","眼睛","眼睛颜色","瞳色","眉毛","睫毛","五官","脸型","肤色","体型","身高","纹身","胎记","穿着风格","穿着打扮","穿着","着装","服饰","衣着","配饰"];
var _APPEAR_STOP_LABELS = ["性格","性格特征","背景","核心身份","核心信息","核心设定","经历","人生经历","人际关系","关系","能力","技能","说话方式","口癖","台词","喜好","爱好","讨厌","厌恶","目标","秘密","身份","姓名","名称","性别","年龄","职业","所在地","生命经历","世界规则","行为禁忌","社交状态","世界观","故事角色","立场稳定度","行为逻辑","生命轨迹"];
function _extractAppearanceSections(text){
var cleaned = _sanitizeExcerptText(text, true);
if(!cleaned) return "";
var lines = cleaned.replace(/\r/g, "").split(/\n/);
var sections = [], cur = null, buf = [];
function flush(){
if(cur){ var body = buf.join(" ").replace(/\s+/g, " ").trim(); if(body) sections.push(body); }
cur = null; buf = [];
}
for(var i = 0; i < lines.length; i++){
var line = String(lines[i] || "");
var trimmed = line.trim();
if(!trimmed){ if(cur && buf.length) buf.push(" "); continue; }
var m = trimmed.match(/^([^:：]{1,18})\s*[:：]\s*(.*)$/);
var label = m ? m[1].replace(/^[\s*#\-•·]+/, "").trim() : "";
if(m && _APPEAR_TOP_LABELS.indexOf(label) >= 0){
flush(); cur = label;
if(m[2].trim()) buf.push(m[2].trim());
continue;
}
if((m && _APPEAR_STOP_LABELS.indexOf(label) >= 0) || _APPEAR_STOP_LABELS.indexOf(trimmed) >= 0){
flush(); continue;
}
if(cur){
if(m && /^(?:整体印象|发型发色|发型|发色|眼睛|显著特征|外出着装|配饰|肤色|体型|身高|五官|面部|手部|腿部|纹身|备注)\s*$/.test(label)){
if(m[2].trim()) buf.push(m[2].trim());
}else{
buf.push(trimmed);
}
}
}
flush();
return sections.join("；").replace(/[；;]{2,}/g, "；").replace(/^[；;\s]+|[；;\s]+$/g, "").trim();
}
function _appearanceFromSentences(text){
var cleaned = _sanitizeExcerptText(text, true);
if(!cleaned) return "";
var sents = cleaned.split(/[\n。！？!?；;]/);
var picked = [];
var kw = /(?:头发|长发|短发|中长发|卷发|直发|黑发|白发|红发|金发|棕发|染发|发色|发型|马尾|发髻|刘海|鬓|胡须|胡子|眼镜|眸子|眼眸|瞳孔|瞳|眼睛|眼尾|睫毛|眉|皮肤|肤色|白皙|古铜|脸型|脸颊|脸蛋|面容|嘴唇|唇|鼻梁|鼻子|耳朵|耳钉|耳环|项链|手表|手链|戒指|围巾|风衣|毛衣|针织|衬衫|外套|西装|制服|夹克|裙|裤子|牛仔裤|鞋|靴子|帽子|纹身|刺青|胎记|疤痕|痣|高挑|身高|身材|体态|瘦弱|丰满|健壮|纤细|修长|肩膀|锁骨|脖子|手腕|手指|腰肢|大腿)/;
for(var i = 0; i < sents.length && picked.length < 3; i++){
var s = sents[i].replace(/^[\s，,、]+|[\s，,、]+$/g, "").trim();
if(s.length < 4) continue;
if(s.length > 140) s = s.slice(0, 140);
if(kw.test(s)) picked.push(s);
}
return picked.join("；").slice(0, 280);
}
function _lookFromCard(card, name){
try{
var sources = [];
var matched = _cardEntries(card, name);
for(var mi = 0; mi < matched.length; mi++) sources.push({t: matched[mi], wb: true});
var f = (card && card.fields) || {};
function push(v){ var s = String(v == null ? "" : v).trim(); if(s) sources.push({t: s, wb: false}); }
push(f.core_identity); push(card && card.description);
push(f.core_traits); push(card && card.personality);
push(card && card.scenario); push(f.scenario);
push(card && card.greeting); push(f.greeting);
if(card && Array.isArray(card.altGreetings)){ push(card.altGreetings[0]); }
if(card && card.raw && typeof card.raw === "object"){ push(card.raw.description); push(card.raw.personality); }
var pieces = [], seen = {};
for(var i = 0; i < sources.length && pieces.length < 4; i++){
var src = sources[i];
var txt = _sanitizeExcerptText(src.t, true);
if(!txt) continue;
var sec = _extractAppearanceSections(txt);
var add = sec || _appearanceFromSentences(txt);
if(!add) continue;
add = _cleanAppearance(add);
if(!add) continue;
if(seen[add]) continue;
seen[add] = true;
pieces.push(add);
}
return pieces.join("；").slice(0, 280);
}catch(e){ return ""; }
}

/* ===== 画风多样 + 年龄感校正（2026-12-20）=====
 * 旧版所有场景统一「细腻叙事插画，电影感构图，柔和光影」、所有立绘统一「工笔国风插画风格」，
 * 结果换书/换角色画风几乎一个样；且立绘 prompt 根本没带年龄，古风女性一律被画成中年相。
 * 现在按「主角色名」哈希挑一套画风（同一角色始终同一套，不同角色/书自然不同），
 * 并把人设年龄转成年龄感约束：少女/十几岁/二十几岁必须年轻清丽，年长角色保留年龄特征。 */
var SCENE_CLASSIC_STYLES = [
{id:"gongbi", name:"工笔重彩", prompt:"工笔重彩，设色明丽通透，暖金朱砂点缀，中景平视，前景花枝虚掩，柔和自然光，画面中不要出现文字", palette:["#B83C32", "#D6A74B", "#57352D", "#F2D58C", "#D5A58C", "#8EA69C", "#2F6F78"]},
{id:"ink", name:"水墨淡彩", prompt:"水墨淡彩，留白晕染，远景侧影构图，大面积留白，淡墨山影，柔和光影，画面中不要出现文字", palette:["#77766F", "#B8B1A0", "#393B3A", "#E9E4D8", "#C9A995", "#A9B8B2", "#758A87"]},
{id:"thick", name:"唯美厚涂古风", prompt:"唯美厚涂古风插画，柔光清透，近景半侧脸，背景光斑虚化，色调温润清雅，画面中不要出现文字", palette:["#9F6152", "#D0A36F", "#493A3B", "#E8C89D", "#D5A18C", "#8E9A8C", "#637E86"]},
{id:"qingya", name:"清雅工笔淡彩", prompt:"清雅工笔淡彩，浅色绢本，侧逆光，疏朗留白构图，氛围轻盈，画面中不要出现文字", palette:["#A5A88B", "#D6CBAE", "#54574A", "#F0E7D0", "#D8B29A", "#B9C4B4", "#9A7465"]},
{id:"dunhuang", name:"敦煌壁画", prompt:"敦煌壁画风，矿物颜料质感，平面装饰性轮廓，暖金朱砂与石青配色，斑驳壁画肌理，画面中不要出现文字", palette:["#C58A35", "#A53A30", "#4A342E", "#E8C875", "#D4A18A", "#557C83", "#386A83"]},
{id:"songyuan", name:"宋画院体", prompt:"宋代院体画，绢本设色，淡雅留白，细腻线描，庭园层次构图，古朴沉静，画面中不要出现文字", palette:["#8C927B", "#C6B58F", "#45483E", "#E7DCC1", "#CBA991", "#A9B6A8", "#876A55"]},
{id:"ming", name:"明代仕女工笔", prompt:"明代仕女工笔画，卷轴画质感，楼阁窗棂层次构图，雅致设色，细腻衣纹，画面中不要出现文字", palette:["#9B5549", "#B9A16A", "#443A39", "#E7D3A7", "#D2A18A", "#7D938C", "#3F5D64"]},
{id:"ukiyoe", name:"浮世绘木版", prompt:"浮世绘木版画风，平涂色块，装饰性线条，和风纹样，平面化构图，画面中不要出现文字", palette:["#385D72", "#C45C45", "#293847", "#F0D9A8", "#D3A18A", "#7B9B9B", "#D68B43"]},
{id:"tang", name:"盛唐绮丽", prompt:"盛唐绮丽风，浓郁朱青配色，金箔装饰，繁复纹样，低机位仰拍，画面中不要出现文字", palette:["#B63E36", "#D5A331", "#4D2E32", "#F0D47F", "#D7A189", "#557C83", "#315D77"]},
{id:"guochao", name:"国潮新中式", prompt:"新中式国潮插画，扁平装饰感，朱红黛青配色，几何纹样背景，现代构成，画面中不要出现文字", palette:["#B33C32", "#345B62", "#392F32", "#E8C986", "#D3A38B", "#83968D", "#D28B52"]},
{id:"xianxia", name:"仙侠水彩", prompt:"仙侠水彩插画，雾气缭绕，云海远景，柔光通透，淡雅仙气，画面中不要出现文字", palette:["#8E9A9D", "#B6A7C2", "#434653", "#E6D8D0", "#D8AD9C", "#B4C5C5", "#8B7895"]},
{id:"darkink", name:"暗黑水墨", prompt:"暗黑水墨风，浓墨泼洒，侧影留白构图，强烈明暗对比，冷调氛围，画面中不要出现文字", palette:["#33383C", "#59636A", "#171B20", "#AAB0A6", "#B88F7E", "#65716D", "#8B4B43"]},
{id:"cyber", name:"赛博国风", prompt:"赛博国风，霓虹与水墨融合，冷暖撞色，未来古建背景，夜景竖构图，画面中不要出现文字", palette:["#24A6A6", "#D14F72", "#17283F", "#F2CF7A", "#C78E82", "#3D7890", "#E1843E"]},
{id:"comic", name:"连环画白描", prompt:"八十年代连环画风，白描线稿，朴素平涂，纸本质感，横向叙事构图，画面中不要出现文字", palette:["#C5573D", "#D7B85F", "#473A32", "#F1E2B7", "#D5A68E", "#91A38C", "#42677A"]},
{id:"lighthovel", name:"日系轻小说", prompt:"日系轻小说插画风，干净线稿，明快色彩，通透光影，俯视构图，画面中不要出现文字", palette:["#82A6C3", "#E3BBA0", "#46505F", "#F2E2C8", "#D8AA93", "#B0C1B7", "#C87C72"]},
{id:"oil", name:"古典油画厚涂", prompt:"古典油画厚涂，伦勃朗光，浓郁色彩，明显笔触感，暗调背景，画面中不要出现文字", palette:["#73513F", "#A98650", "#282A2A", "#DCC99B", "#C8977D", "#60766B", "#914B3E"]},
{id:"dongfang", name:"东方古装柔雾实拍", prompt:"真人写实，低饱和暖灰东方叙事摄影，柔雾，柔和侧逆光，自然材质纹理，画面中不要出现文字", palette:["#C8B8A0", "#8C7558", "#2F2A24", "#EAD6AA", "#C7977D", "#B3C1B3", "#9B3E32"], manualOnly:true}];
var SCENE_MODERN_STYLES = [
{id:"fresh", name:"日系清新写真", prompt:"日系清新写真感，窗边侧身构图，自然柔光，浅景深，色调干净通透，画面中不要出现文字", palette:["#91B39D", "#D8C8AC", "#45534A", "#F2E6D0", "#D6A891", "#AFC8BE", "#D18070"]},
{id:"film", name:"都市胶片", prompt:"都市胶片摄影感，街头抓拍感，暖调颗粒，生活化场景，柔和自然光，画面中不要出现文字", palette:["#AA765F", "#C69B67", "#403833", "#E5C9A1", "#C9947E", "#777F70", "#9D4E42"]},
{id:"stills", name:"电影剧照", prompt:"电影剧照感，中景侧影构图，自然光层次，低饱和高级灰，真实肤质，画面中不要出现文字", palette:["#777F7C", "#A9A08D", "#353A3B", "#E2D9C8", "#C89B87", "#929D99", "#9A6658"]},
{id:"magazine", name:"时尚杂志", prompt:"时尚杂志人像摄影，棚拍半身构图，柔光质感，精致构图，干净背景，画面中不要出现文字", palette:["#B58D78", "#D7BBA2", "#49413F", "#F0E4D5", "#D3A28B", "#B0B8B2", "#895A54"]},
{id:"korean", name:"韩系极简棚拍", prompt:"韩系极简棚拍，正面半身构图，奶油色调，柔和漫射光，干净背景，画面中不要出现文字", palette:["#C4A995", "#E2D2BD", "#514943", "#F2E9DC", "#D5A58D", "#C1C5B8", "#A97870"]},
{id:"nordic", name:"北欧自然光", prompt:"北欧自然光摄影，窗边构图，清冷色调，柔和光影，极简空间，画面中不要出现文字", palette:["#8CA4A5", "#C3C9C1", "#394547", "#E5E7DD", "#D1A58F", "#A9C0BC", "#718C91"]},
{id:"neon", name:"赛博夜色霓虹", prompt:"赛博夜色霓虹摄影，侧影竖构图，冷暖撞色灯牌，潮湿街面反光，画面中不要出现文字", palette:["#2D7890", "#D94E66", "#202B42", "#F6C65B", "#C58D82", "#356F85", "#F08A43"]},
{id:"retro", name:"港风复古街拍", prompt:"港风复古胶片街拍，回眸构图，霓虹招牌，暖红与青绿撞色，颗粒质感，画面中不要出现文字", palette:["#B84F45", "#4A7B70", "#382E35", "#E7C58B", "#D3A087", "#78968A", "#D18B53"]},
{id:"anime", name:"日系动画电影", prompt:"日系动画电影感，远景构图，细腻背景美术，通透天空光，柔和色彩，画面中不要出现文字", palette:["#6E9FCC", "#A9C4D6", "#38465E", "#F2E8D3", "#D8A994", "#B5D1D2", "#E39D79"]},
{id:"moody", name:"暗调情绪摄影", prompt:"暗调情绪摄影，侧脸特写，低调光，强烈轮廓光，深色背景，画面中不要出现文字", palette:["#50525D", "#78716A", "#282B35", "#D9C8B4", "#C89580", "#68767B", "#9C5D52"]},
{id:"watercolor", name:"清新水彩手绘", prompt:"清新水彩手绘，透明水色，纸纹质感，轻盈留白，斜角构图，画面中不要出现文字", palette:["#7DA6A3", "#D5B9B0", "#4E6664", "#EFE3D4", "#D9AA95", "#AFC9C3", "#A87987"]},
{id:"render3d", name:"3D 写实渲染", prompt:"3D 写实渲染，半身景深构图，电影级材质，柔和全局光，细腻皮肤质感，画面中不要出现文字", palette:["#788C9E", "#B5A393", "#39434D", "#E8D9C7", "#D2A28A", "#A6B7B8", "#8C6A62"]},
{id:"comic", name:"漫画线稿", prompt:"漫画线稿，动态构图，清晰线条，网点阴影，速度线背景，画面中不要出现文字", palette:["#C5573D", "#D7B85F", "#473A32", "#F1E2B7", "#D5A68E", "#91A38C", "#42677A"]},
{id:"documentary", name:"纪实抓拍", prompt:"纪实摄影抓拍，生活化瞬间，真实生活感，自然光，轻微运动感，画面中不要出现文字", palette:["#75806D", "#A99B7E", "#3B4039", "#DDD3BA", "#C89981", "#9BAA9A", "#9B5D4C"]},
{id:"nuanwu", name:"暖雾柔光复古人像", prompt:"真人摄影，暖调奶油肤色，柔和侧向漫射光，低反差，浅景深，轻微柔焦与胶片颗粒，复古电影质感，画面中不要出现文字", palette:["#C19D8E", "#A58476", "#313127", "#E3BBA8", "#C19D8E", "#514538", "#C96F69"], manualOnly:true},
{id:"yingfen", name:"樱粉蓝珠光柔焦", prompt:"唯美梦幻真人摄影，高调柔光，低反差粉蓝色调，珍珠丝缎高光，浅景深，空气感薄雾，浪漫空灵，画面中不要出现文字", palette:["#83A5D2", "#EFB6C5", "#52647F", "#F8F1ED", "#E9B9A9", "#F8D9DF", "#B98E9D"], manualOnly:true},
{id:"skytransparent", name:"高透明天空动画", prompt:"2D 手绘动画，高透明天空光影，干净赛璐璐上色，蓝青大面积基调配暖色高光，逆光边缘透光，通透青春抒情，画面中不要出现文字", palette:["#7CB6E8", "#8AA0E3", "#1B2752", "#F6D98D", "#E0A28B", "#B3D8F2", "#F07F5A"], manualOnly:true}];
var PORTRAIT_CLASSIC_STYLES = [
{id:"gongbi", name:"工笔重彩", prompt:"工笔重彩，设色清丽，侧身半身像，执团扇微低头，暖米色素雅背景，高质量。", palette:["#B83C32", "#D6A74B", "#57352D", "#F2D58C", "#D5A58C", "#8EA69C", "#2F6F78"]},
{id:"ink", name:"水墨淡彩", prompt:"水墨淡彩，留白晕染，回眸半身像，衣袂轻扬，宣纸留白背景，高质量。", palette:["#77766F", "#B8B1A0", "#393B3A", "#E9E4D8", "#C9A995", "#A9B8B2", "#758A87"]},
{id:"thick", name:"唯美厚涂古风", prompt:"唯美厚涂，柔光清透，半侧脸近景，发丝衣纹细腻，虚化暖色背景，高质量。", palette:["#9F6152", "#D0A36F", "#493A3B", "#E8C89D", "#D5A18C", "#8E9A8C", "#637E86"]},
{id:"qingya", name:"清雅工笔淡彩", prompt:"清雅工笔淡彩，透明水色，倚栏半身像，明亮清丽，浅色绢本背景，高质量。", palette:["#A5A88B", "#D6CBAE", "#54574A", "#F0E7D0", "#D8B29A", "#B9C4B4", "#9A7465"]},
{id:"dunhuang", name:"敦煌壁画", prompt:"敦煌壁画风，矿物颜料质感，立姿半身像，装饰性轮廓，暖金朱砂与石青，壁画做旧背景，高质量。", palette:["#C58A35", "#A53A30", "#4A342E", "#E8C875", "#D4A18A", "#557C83", "#386A83"]},
{id:"songyuan", name:"宋画院体", prompt:"宋代院体画，绢本设色，坐姿半身像，淡雅线描，庭园花木虚景，高质量。", palette:["#8C927B", "#C6B58F", "#45483E", "#E7DCC1", "#CBA991", "#A9B6A8", "#876A55"]},
{id:"ming", name:"明代仕女工笔", prompt:"明代仕女工笔画，凭栏半身像，执卷回眸，雅致设色，楼阁窗棂背景，高质量。", palette:["#9B5549", "#B9A16A", "#443A39", "#E7D3A7", "#D2A18A", "#7D938C", "#3F5D64"]},
{id:"ukiyoe", name:"浮世绘木版", prompt:"浮世绘木版画风，侧身半身像，平涂色块，装饰线条，和风纹样背景，高质量。", palette:["#385D72", "#C45C45", "#293847", "#F0D9A8", "#D3A18A", "#7B9B9B", "#D68B43"]},
{id:"tang", name:"盛唐绮丽", prompt:"盛唐绮丽风，华丽宫装半身像，回身执披帛，浓郁朱青配色，金箔装饰背景，高质量。", palette:["#B63E36", "#D5A331", "#4D2E32", "#F0D47F", "#D7A189", "#557C83", "#315D77"]},
{id:"guochao", name:"国潮新中式", prompt:"新中式国潮插画，正面半身像，手执卷轴，扁平装饰感，朱红黛青几何纹样背景，高质量。", palette:["#B33C32", "#345B62", "#392F32", "#E8C986", "#D3A38B", "#83968D", "#D28B52"]},
{id:"xianxia", name:"仙侠水彩", prompt:"仙侠水彩插画，云海半身像，裙摆飘动，雾气柔光，淡雅仙气，高质量。", palette:["#8E9A9D", "#B6A7C2", "#434653", "#E6D8D0", "#D8AD9C", "#B4C5C5", "#8B7895"]},
{id:"darkink", name:"暗黑水墨", prompt:"暗黑水墨风，侧影半身像，浓墨泼洒，大面积留白，冷调，高质量。", palette:["#33383C", "#59636A", "#171B20", "#AAB0A6", "#B88F7E", "#65716D", "#8B4B43"]},
{id:"cyber", name:"赛博国风", prompt:"赛博国风，霓虹与水墨融合，未来感古装半身像，冷暖撞色，霓虹街巷背景，高质量。", palette:["#24A6A6", "#D14F72", "#17283F", "#F2CF7A", "#C78E82", "#3D7890", "#E1843E"]},
{id:"comic", name:"连环画白描", prompt:"八十年代连环画风，白描线稿，叙事半身像，朴素平涂，纸本质感，高质量。", palette:["#C5573D", "#D7B85F", "#473A32", "#F1E2B7", "#D5A68E", "#91A38C", "#42677A"]},
{id:"lighthovel", name:"日系轻小说", prompt:"日系轻小说插画风，侧坐翻书半身像，干净线稿，明快色彩，通透光影，高质量。", palette:["#82A6C3", "#E3BBA0", "#46505F", "#F2E2C8", "#D8AA93", "#B0C1B7", "#C87C72"]},
{id:"oil", name:"古典油画厚涂", prompt:"古典油画厚涂，伦勃朗光，半身微侧像，浓郁色彩，明显笔触感，深色背景，高质量。", palette:["#73513F", "#A98650", "#282A2A", "#DCC99B", "#C8977D", "#60766B", "#914B3E"]},
{id:"dongfang", name:"东方古装柔雾实拍", prompt:"真人写实古装人物立绘，低饱和暖灰东方叙事摄影，柔雾，柔和侧逆光，自然材质纹理，高质量。", palette:["#C8B8A0", "#8C7558", "#2F2A24", "#EAD6AA", "#C7977D", "#B3C1B3", "#9B3E32"], manualOnly:true}];
var PORTRAIT_MODERN_STYLES = [
{id:"natural", name:"自然光影", prompt:"现代写实人物立绘，自然光影，正面半身像，柔和边缘光，浅灰纯色背景，高质量。", palette:["#9BA89A", "#CBB9A4", "#414640", "#E8E1D2", "#D4A48C", "#B7C5BB", "#967162"]},
{id:"fresh", name:"日系清新写真", prompt:"现代写实人物立绘，日系清新写真，窗边侧身半身像，自然柔光，浅景深，高质量。", palette:["#91B39D", "#D8C8AC", "#45534A", "#F2E6D0", "#D6A891", "#AFC8BE", "#D18070"]},
{id:"film", name:"都市胶片", prompt:"现代写实人物立绘，都市胶片人像，街头抓拍半身像，暖调颗粒，背景虚化，高质量。", palette:["#AA765F", "#C69B67", "#403833", "#E5C9A1", "#C9947E", "#777F70", "#9D4E42"]},
{id:"magazine", name:"时尚杂志棚拍", prompt:"现代写实人物立绘，时尚杂志棚拍，半身正面像，柔光精致，干净影棚背景，高质量。", palette:["#B58D78", "#D7BBA2", "#49413F", "#F0E4D5", "#D3A28B", "#B0B8B2", "#895A54"]},
{id:"korean", name:"韩系极简", prompt:"现代写实人物立绘，韩系极简棚拍，奶油色调，正面半身像，柔和漫射光，干净背景，高质量。", palette:["#C4A995", "#E2D2BD", "#514943", "#F2E9DC", "#D5A58D", "#C1C5B8", "#A97870"]},
{id:"nordic", name:"北欧自然光", prompt:"现代写实人物立绘，北欧自然光，窗边坐姿半身像，清冷色调，极简背景，高质量。", palette:["#8CA4A5", "#C3C9C1", "#394547", "#E5E7DD", "#D1A58F", "#A9C0BC", "#718C91"]},
{id:"neon", name:"赛博霓虹", prompt:"现代写实人物立绘，赛博霓虹夜色，侧影半身像，冷暖撞色，霓虹虚化背景，高质量。", palette:["#2D7890", "#D94E66", "#202B42", "#F6C65B", "#C58D82", "#356F85", "#F08A43"]},
{id:"retro", name:"港风复古", prompt:"现代写实人物立绘，港风复古胶片，回眸半身像，暖红青绿撞色，霓虹招牌背景，高质量。", palette:["#B84F45", "#4A7B70", "#382E35", "#E7C58B", "#D3A087", "#78968A", "#D18B53"]},
{id:"anime", name:"日系动画电影", prompt:"现代写实人物立绘，日系动画电影感，天台远望半身像，通透天空光，高质量。", palette:["#6E9FCC", "#A9C4D6", "#38465E", "#F2E8D3", "#D8A994", "#B5D1D2", "#E39D79"]},
{id:"watercolor", name:"清新水彩手绘", prompt:"现代写实人物立绘，清新水彩手绘，靠窗半身像，透明水色，纸纹留白背景，高质量。", palette:["#7DA6A3", "#D5B9B0", "#4E6664", "#EFE3D4", "#D9AA95", "#AFC9C3", "#A87987"]},
{id:"render3d", name:"3D 写实渲染", prompt:"现代写实人物立绘，3D 写实渲染，正面半身像，细腻皮肤质感，电影级材质，高质量。", palette:["#788C9E", "#B5A393", "#39434D", "#E8D9C7", "#D2A28A", "#A6B7B8", "#8C6A62"]},
{id:"comic", name:"漫画线稿", prompt:"现代写实人物立绘，漫画线稿，动态半身像，清晰线条，网点阴影，高质量。", palette:["#C5573D", "#D7B85F", "#473A32", "#F1E2B7", "#D5A68E", "#91A38C", "#42677A"]},
{id:"nuanwu", name:"暖雾柔光复古人像", prompt:"现代写实人物立绘，暖雾柔光复古人像，暖调奶油肤色，柔和侧向漫射光，低反差，浅景深，轻微柔焦与胶片颗粒，复古电影质感，高质量。", palette:["#C19D8E", "#A58476", "#313127", "#E3BBA8", "#C19D8E", "#514538", "#C96F69"], manualOnly:true},
{id:"yingfen", name:"樱粉蓝珠光柔焦", prompt:"现代写实人物立绘，樱粉蓝珠光柔焦，唯美梦幻真人摄影，高调柔光，低反差粉蓝色调，珍珠丝缎高光，浅景深，空气感薄雾，浪漫空灵，高质量。", palette:["#83A5D2", "#EFB6C5", "#52647F", "#F8F1ED", "#E9B9A9", "#F8D9DF", "#B98E9D"], manualOnly:true},
{id:"skytransparent", name:"高透明天空动画", prompt:"2D 手绘动画人物立绘，高透明天空光影，干净赛璐璐上色，蓝青大面积基调配暖色高光，逆光边缘透光，通透青春抒情，高质量。", palette:["#7CB6E8", "#8AA0E3", "#1B2752", "#F6D98D", "#E0A28B", "#B3D8F2", "#F07F5A"], manualOnly:true}];
function _styleHash(str){
var h = 5381;
for(var i = 0; i < str.length; i++){ h = (((h << 5) + h) ^ str.charCodeAt(i)) >>> 0; }
h ^= h >>> 16; h = Math.imul(h, 0x7feb352d); h ^= h >>> 15; h = Math.imul(h, 0x846ca68b); h ^= h >>> 16;
return h >>> 0;
}
function _styleArr(kind, classic){
return (kind === "portrait")
? (classic ? PORTRAIT_CLASSIC_STYLES : PORTRAIT_MODERN_STYLES)
: (classic ? SCENE_CLASSIC_STYLES : SCENE_MODERN_STYLES);
}
function styleList(kind, classic){
return _styleArr(kind, !!classic).map(function(x){ return {id: x.id, name: x.name}; });
}
/* P2：完整预设样例（含实际 prompt 前缀），供 16+14+16+12 样例/测试/对照使用。 */
function styleCatalog(kind, classic){
var k = kind === "portrait" ? "portrait" : "scene";
var cl = !!classic;
var prefix = (k === "portrait") ? (cl ? "工笔国风插画风格，" : "") : "细腻叙事插画，";
return _styleArr(k, cl).map(function(x){ return {id:x.id, name:x.name, prefix:prefix, manualOnly:!!x.manualOnly,
  prompt:styleFor(k, cl, "", x.id)}; });
}
var STYLE_KEY = "nd_img_style_v1";
function selectedStyle(kind){
try{
  if(typeof localStorage === "undefined" || !localStorage) return "auto";
  var raw = JSON.parse(localStorage.getItem(STYLE_KEY) || "{}") || {};
  var v = raw[kind || "scene"];
  return v ? String(v) : "auto";
}catch(e){ return "auto"; }
}
function saveSelectedStyle(kind, id){
try{
  if(typeof localStorage === "undefined" || !localStorage) return false;
  var raw = JSON.parse(localStorage.getItem(STYLE_KEY) || "{}");
  if(!raw || typeof raw !== "object" || Array.isArray(raw)) return false;
  raw[kind || "scene"] = String(id || "auto");
  localStorage.setItem(STYLE_KEY, JSON.stringify(raw));
  return true;
}catch(e){ return false; }
}
function styleFor(kind, classic, key, styleId){
var arr = _styleArr(kind, classic);
var sid = String(styleId == null ? "" : styleId).trim();
var prefix = (kind === "portrait") ? (classic ? "工笔国风插画风格，" : "") : "细腻叙事插画，";
function withPalette(item){
  return prefix + item.prompt + "，色卡：" + ["主色", "辅助色", "暗部色", "高光色", "肤色区", "环境反射色", "点缀色"].map(function(label, i){ return label + " " + item.palette[i]; }).join("、");
}
if(sid && sid !== "auto"){
  for(var i = 0; i < arr.length; i++) if(arr[i].id === sid) return withPalette(arr[i]);
}
var k = String(key == null ? "" : key).trim();
var autoArr = arr.filter(function(x){ return !x.manualOnly; });
var item = autoArr[0];
if(k) item = autoArr[_styleHash(k) % autoArr.length];
return withPalette(item);
}
function _anchorMeta(anchor){
var s = String(anchor == null ? "" : anchor);
var gm = s.match(/性别：([^；]+)/), am = s.match(/年龄：([^；]+)/);
return { gender: gm ? gm[1].trim() : "", age: am ? am[1].trim() : "" };
}
/* 返回该人物需要的年龄感描述；年长角色返回空，不强行年轻化。 */
function ageCueFor(anchor){
var meta = _anchorMeta(anchor), a = meta.age;
if(!a) return /女/.test(meta.gender) ? "女性角色面容清秀自然，年龄感随人物设定，不要一律画成中年或老气" : "";
if(/老年|老妇|老妪|年迈|年老|银发|祖母|姥姥|奶奶|七十五|八十三|八十/.test(a)) return "";
if(/中年|中老年|母辈|阿姨|四十|五十|六十|七十/.test(a) && !/不老|外貌不老|看起来.*年轻/.test(a)) return "";
var young = /少女|姑娘|豆蔻|及笄|年轻|青年|新妇|少年|不老|外貌不老|十几岁|十来岁/.test(a);
var num = (a.match(/\d+/) || [])[0];
var n = num ? parseInt(num, 10) : NaN;
if(isNaN(n)){
  var cnm = a.match(/([一二三四五六七八九十]+)岁/);
  if(cnm){
    var cn = cnm[1], tens = 0, ones = 0, map = {"一":1,"二":2,"三":3,"四":4,"五":5,"六":6,"七":7,"八":8,"九":9};
    var ti = cn.indexOf("十");
    if(ti >= 0){
      tens = ti === 0 ? 1 : (map[cn.charAt(0)] || 1);
      ones = ti < cn.length - 1 ? (map[cn.charAt(ti + 1)] || 0) : 0;
      n = tens * 10 + ones;
    } else if(cn.length === 1){ n = map[cn] || NaN; }
  }
}
if(!isNaN(n) && n >= 12 && n <= 32) young = true;
var female = /女/.test(meta.gender);
if(young) return female ? "年轻女性，面容清丽年轻、年龄感准确，不要画成中年妇人、老态或老气妆容" : "面容年轻、年龄感准确，不要画成中年或老气";
return female ? "女性角色面容清秀自然，年龄感与人物设定一致，不要过度显老或老气妆容" : "";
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
var __ageCues = [];
if(scene.present && scene.present.length){
var pres = scene.present.map(function(nm){
var ap = opts.appearance && opts.appearance[nm];
if(ap && typeof ap === "object") ap = ap.text || ap.anchor || "";
var cue = ageCueFor(ap);
if(cue) __ageCues.push(nm + "：" + cue);
return ap ? nm + "（" + String(ap).slice(0, 320) + "）" : nm;
}).join("、");
/* 人物锚点放在场景画面之后并加硬约束，避免被画面/正文摘录冲掉 */
parts.push("在场：" + pres);
/* 配图人数/名单硬约束：正文摘录里出现「我/一家三口/他」等，模型容易自己加人（在场只有爸妈却画出三口）。 */
if(names.length){
  parts.push("画面人物只有以下" + names.length + "人：" + names.join("、") + "；只画这" + names.length + "人，不得添加任何未列出的角色、孩子、旁观者或第三人；即使正文摘录写了其他人或第一人称「我/我们」，不在名单里的也绝不画出来");
}
parts.push("人物设定优先于画面描述：严格保持每个人的性别、年龄、发型发色、纹身位置与图案等标志特征，不得更改或省略；括号里的「性别：男/女」是硬约束，严禁把男性画成女性或改变任何人的性别");
if(__ageCues.length) parts.push("人物年龄感：" + __ageCues.join("；"));
parts.push("人物比例：年龄、丰腴/丰满等体态描写不等于矮壮；所有成年人物保持正常成人的身高与人体比例，身形舒展匀称，不要五短身材、不要矮胖敦实、不要Q版短身、不要压缩腿长");
}else{
parts.push("画面中不要出现任何人物，只画场景");
}
var sceneText = cleanExcerpt(opts.excerpt||"") + " " + String(scene.diary||"") + " " + String(scene.place||"");
if(typeof RP_IMGLOOK !== "undefined"){
var exLook = (typeof RP_IMGLOOK.promptConstraint==="function") ? RP_IMGLOOK.promptConstraint(names, opts.appearance||{}, sceneText, opts.exclusions||{}) : "";
if(exLook) parts.push(exLook);
}
if(opts.viewContext){
var viewText = framingSummary(opts.viewContext);
if(viewText) parts.push("取景参考：" + viewText);
}
if(typeof RP_IMAGEPACK !== "undefined" && RP_IMAGEPACK && typeof RP_IMAGEPACK.promptFor === "function"){
var exDesign = RP_IMAGEPACK.promptFor(names, opts.runId);
if(exDesign) parts.push(exDesign);
}
var styleClassic = (opts.classic !== false);
var styleKey = opts.styleKey || names[0] || "";
parts.push(styleFor("scene", styleClassic, styleKey, opts.style || selectedStyle("scene")));
return parts.join("。");
}

function portraitPromptFor(card, name, opts){
opts = opts || {};
var f = (card && card.fields) || {};
var novel = opts.novel || (card && card.novel) || "";
var classic = !!opts.classic;
var anchor = "";
try{ anchor = characterAnchor(card, name); }catch(e){}
var meta = _anchorMeta(anchor);
var metaParts = [];
if(meta.gender) metaParts.push("性别：" + meta.gender);
if(meta.age) metaParts.push("年龄：" + meta.age);
var metaStr = metaParts.length ? (metaParts.join("；") + "。") : "";
var cue = ageCueFor(anchor);
var style = styleFor("portrait", classic, opts.styleKey || name || novel, opts.style || selectedStyle("portrait"));
var ratioLine = "人物比例：年龄、丰腴/丰满等体态描写不等于矮壮；保持正常成人的身高与人体比例，身形舒展匀称，不要五短身材、不要矮胖敦实、不要Q版短身、不要压缩腿长。";
return (classic ? "中国古典小说人物立绘" : "人物立绘") + "，" + name + "，" + (novel ? ("《" + novel + "》中的人物。") : "人物。") + metaStr + "外貌：" + (f.appearance_feature || f.visual_identity || "") + "。气质服饰：" + _textOf(f.voice_dressing) + "。" + (cue ? (cue + "。") : "") + "画面中不要出现任何文字、题字、印章或水印。" + ratioLine + style;
}

function channelOf(cfg, rpCfg){
var src = (cfg && cfg.imgSrc) || (rpCfg && rpCfg.imgSrc) || "pollinations";
if(src === "api"){
if(!cfg || !(cfg.imgBase || cfg.base) || !cfg.imgModel) return null;
if(cfg.imgKey) return "api";
/* sceneimg 先于 chat 加载，显式地址必须经共享判定才能借用主 Key。 */
var shared = !cfg.imgBase || (typeof RP_NET !== "undefined" && RP_NET.canShareImageKey && RP_NET.canShareImageKey(cfg));
return shared && cfg.key ? "api" : null;
}
return "pollinations";
}

/* P2 provider 决策：把「用哪个生图源」从 channelOf 的布尔式判断升级为可解释矩阵。
 * - 显式 imgSrc=api 且地址/Key/模型齐 → api；缺配置返回 null（保持旧 generate 抛错语义）
 * - imgSrc=auto：api 齐先用 api，否则 pollinations（allowPollinations=false 时不兜底）
 * - 默认/未知 → pollinations（兼容旧默认）；可传 fallback:"none" 禁止兜底
 * 返回 {provider, primary, fallback, configured, model, reason}，不触网。 */
function providerDecision(cfg, rpCfg, opts){
cfg = cfg || {}; rpCfg = rpCfg || {}; opts = opts || {};
var src = String((cfg.imgSrc || rpCfg.imgSrc || "pollinations"));
var allowPoll = opts.allowPollinations !== false;
var fallbackOn = opts.fallback !== "none" && opts.fallback !== false;
var eb = cfg.imgBase || cfg.base || "", ek = cfg.imgKey || cfg.key || "", em = cfg.imgModel || "";
var apiReady = !!(eb && ek && em);
var apiReason = apiReady ? "自定义生图端点地址/Key/模型已配齐" : "自定义生图端点缺少地址/Key/模型";
if(src === "api"){
  if(apiReady) return {provider:"api", primary:"api", fallback:allowPoll? "pollinations" : null, configured:true, model:em, reason:apiReason};
  return {provider:null, primary:"api", fallback:(allowPoll && fallbackOn)? "pollinations" : null, configured:false, model:em, reason:"imgSrc=api 但" + apiReason};
}
if(src === "auto"){
  if(apiReady) return {provider:"api", primary:"auto", fallback:allowPoll? "pollinations" : null, configured:true, model:em, reason:"auto：api 已配齐，优先 api"};
  return {provider:allowPoll? "pollinations" : null, primary:"auto", fallback:null, configured:false, model:em, reason:"auto：api 未配齐，走免费 pollinations"};
}
if(src === "pollinations"){
  return {provider:allowPoll? "pollinations" : null, primary:"pollinations", fallback:null, configured:true, model:"flux", reason:"显式选择 pollinations 免费通道"};
}
return {provider:allowPoll? "pollinations" : null, primary:String(src||"unknown"), fallback:null, configured:false, model:"flux", reason:"未知 imgSrc=" + String(src) + "，回落 pollinations"};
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
async function translatePrompt(cfg, zh, signal){
if(!zh || !_mostlyCjk(zh)) return zh;
if(_trCache[zh]) return _trCache[zh];
var out = zh;
try{
if(typeof RP_NET !== "undefined" && RP_NET.complete){
var model = (cfg && (cfg.summaryModel || cfg.model)) || undefined;
var r = await RP_NET.complete(cfg,
[{role: "user", content: "Rewrite the following Chinese scene description as one English image-generation prompt. Output ONLY the English prompt, no explanation. Keep place, time of day, weather, characters and the key action. Preserve every character's gender, age, hair color and hairstyle, and every tattoo (exact body location and design) exactly as written; do not change or omit them.\n\n" + zh}],
0.3, model, signal ? {signal: signal} : undefined);
var en = String(r || "").trim().replace(/^["']|["']$/g, "");
if(en && !_mostlyCjk(en)) out = en;
}
}catch(e){ console.warn('[fusheng]', e && e.message || e); }
if(signal && signal.aborted) return zh;
/* 网络失败/中文兜底不能固化为成功译文，否则后续永远不再重试。 */
if(out !== zh && out && !_mostlyCjk(out)) _trCache[zh] = out;
if(Object.keys(_trCache).length > 40) delete _trCache[Object.keys(_trCache)[0]];
return out;
}

/* 返回图片引用：api 通道是 data URL（b64），pollinations 是 https URL。
 * 界面层落盘前会把 data URL 压成 768 宽 JPEG（见 app_rundata shrinkImgForStore）。 */
async function generate(cfg, rpCfg, prompt, seed, opts){
/* 兼容既有第五参 AbortSignal 和新的 provider 选项。 */
var signal = opts && typeof opts.addEventListener === "function" ? opts : opts && opts.signal;
var dec = providerDecision(cfg, rpCfg, opts || {});
var ch = dec.provider;
if(!ch) throw new Error("生图未配置：请在设置里选生图来源（自定义端点需填生图模型）");
if(ch === "api"){
if(typeof RP_NET === "undefined" || !RP_NET.generateImage) throw new Error("生图通道不可用");
return await RP_NET.generateImage(cfg, prompt, dec.model || cfg.imgModel, signal ? {signal: signal} : undefined);
}
var en = await translatePrompt(cfg, prompt, signal);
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
/* 自动配图预算：独立存储键，绝不覆盖旧 AUTO_STATE_KEY（旧轮数/开关兼容）。
 * 每聊每日生成上限、全局每日上限、连续失败熔断（默认停用到手动重置）。
 * 手动「配图/重画」走 RP_SCENEIMG.generate，不经过这里。 */
var AUTO_BUDGET_KEY = "nd_sceneauto_budget_v1";
var AUTO_BUDGET_DEFAULTS = { perChat: 12, daily: 30, failLimit: 3, cooldownMs: 0 };
var _memBudgetState = null;
var _budgetReservations = 0;
var _budgetReservationAt = 0;
function _budgetNow(){
try{ var n = Date.now(); return isFinite(n) ? Number(n) : 0; }catch(e){ return 0; }
}
function _budgetDay(now){
var ms = (now == null) ? _budgetNow() : now;
return String(Math.floor(ms / 86400000));
}
function _budgetStorage(){
try{ if(typeof localStorage !== "undefined" && localStorage) return localStorage; }catch(e){}
return null;
}
function _budgetReadRaw(){
var ls = _budgetStorage();
if(!ls) return _memBudgetState;
try{ return ls.getItem(AUTO_BUDGET_KEY); }catch(e){ return _memBudgetState; }
}
function _budgetWriteRaw(str){
_memBudgetState = str;
var ls = _budgetStorage();
if(!ls) return;
try{ ls.setItem(AUTO_BUDGET_KEY, String(str)); }catch(e){}
}
function _budgetInt(v, dflt, min, max){
var n = parseInt(v, 10);
if(!isFinite(n)) n = dflt;
if(n < min) n = min;
if(max != null && n > max) n = max;
return n;
}
function _budgetPick(cfg, extra, keys){
var b = (extra && extra.budget && typeof extra.budget === "object") ? extra.budget : extra;
for(var i = 0; i < keys.length; i++){
var k = keys[i];
if(b && typeof b === "object" && b[k] != null && b[k] !== "") return b[k];
}
for(var j = 0; j < keys.length; j++){
var k2 = keys[j];
if(cfg && cfg[k2] != null && cfg[k2] !== "") return cfg[k2];
}
return undefined;
}
function autoBudgetCfg(extra){
var c = {};
try{ c = (typeof getRpCfg === "function") ? (getRpCfg() || {}) : {}; }catch(e){ c = {}; }
var perChat = _budgetInt(_budgetPick(c, extra, ["sceneAutoMaxChat","sceneAutoPerChat","sceneAutoMaxPerChat","sceneAutoChatMax","sceneAutoBudgetPerChat","perChat","maxChat"]), AUTO_BUDGET_DEFAULTS.perChat, 1, 1000);
var daily = _budgetInt(_budgetPick(c, extra, ["sceneAutoDailyMax","sceneAutoMaxDaily","sceneAutoDailyLimit","sceneAutoBudgetDaily","dailyMax","daily"]), AUTO_BUDGET_DEFAULTS.daily, 1, 10000);
var failLimit = _budgetInt(_budgetPick(c, extra, ["sceneAutoFailLimit","sceneAutoMaxFail","sceneAutoFailStreak","sceneAutoBreakerFail","failLimit"]), AUTO_BUDGET_DEFAULTS.failLimit, 1, 100);
var coolMsRaw = _budgetPick(c, extra, ["sceneAutoCooldownMs","cooldownMs"]);
var coolMinRaw = _budgetPick(c, extra, ["sceneAutoCooldownMin","cooldownMin"]);
var cooldownMs = AUTO_BUDGET_DEFAULTS.cooldownMs;
if(coolMsRaw != null && coolMsRaw !== "") cooldownMs = Math.max(0, parseInt(coolMsRaw, 10) || 0);
else if(coolMinRaw != null && coolMinRaw !== "") cooldownMs = Math.max(0, (parseFloat(coolMinRaw) || 0) * 60000);
return {perChat: perChat, daily: daily, failLimit: failLimit, cooldownMs: cooldownMs};
}
function _budgetEmptyState(){
return {v: 1, day: _budgetDay(), dailyUsed: 0, chats: {}, failStreak: 0, broken: false,
brokenAt: 0, lastError: "", stats: {attempts: 0, success: 0, fail: 0}, requests: []};
}
function _budgetNormalizeState(raw){
var st;
if(typeof raw === "string"){
try{ st = JSON.parse(raw || "{}"); }catch(e){ st = null; }
}else st = raw;
if(!st || typeof st !== "object" || Array.isArray(st)) st = _budgetEmptyState();
var day = _budgetDay();
if(st.day !== day){ st.day = day; st.dailyUsed = 0; st.chats = {}; }
if(!st.chats || typeof st.chats !== "object" || Array.isArray(st.chats)) st.chats = {};
var chatKeys = Object.keys(st.chats);
for(var i = 0; i < chatKeys.length; i++){
var ck = chatKeys[i], cv = st.chats[ck];
var n = (cv && typeof cv === "object") ? cv.used : cv;
st.chats[ck] = {used: Math.max(0, parseInt(n, 10) || 0)};
}
st.v = 1;
st.dailyUsed = Math.max(0, parseInt(st.dailyUsed, 10) || 0);
st.failStreak = Math.max(0, parseInt(st.failStreak, 10) || 0);
st.broken = !!st.broken;
st.brokenAt = Number(st.brokenAt) || 0;
st.lastError = typeof st.lastError === "string" ? st.lastError.slice(0, 80) : "";
var stats = (st.stats && typeof st.stats === "object") ? st.stats : {};
st.stats = {
attempts: Math.max(0, parseInt(stats.attempts, 10) || 0),
success: Math.max(0, parseInt(stats.success, 10) || 0),
fail: Math.max(0, parseInt(stats.fail, 10) || 0)
};
st.requests = Array.isArray(st.requests) ? st.requests.slice(-50) : [];
return st;
}
function _loadBudgetState(){
return _budgetNormalizeState(_budgetReadRaw());
}
function _saveBudgetState(st){
try{ _budgetWriteRaw(JSON.stringify(_budgetNormalizeState(st))); }catch(e){}
}
function _budgetChatUsed(st, k){
var rec = st.chats[String(k || "")];
return rec ? (parseInt(rec.used, 10) || 0) : 0;
}
function _budgetGate(chatKey, opts, consume){
var cfg = autoBudgetCfg(opts);
var st = _loadBudgetState();
var k = String(chatKey || "");
var now = _budgetNow();
if(st.broken){
if(cfg.cooldownMs > 0 && st.brokenAt && (now - st.brokenAt) >= cfg.cooldownMs){
st.broken = false; st.failStreak = 0; st.lastError = "";
}else{
return {ok: false, reason: "breaker", broken: true, failStreak: st.failStreak,
maxChat: cfg.perChat, maxDaily: cfg.daily, failLimit: cfg.failLimit,
usedChat: _budgetChatUsed(st, k), usedDaily: st.dailyUsed};
}
}
var usedChat = _budgetChatUsed(st, k);
if(st.dailyUsed >= cfg.daily){
_saveBudgetState(st);
return {ok: false, reason: "daily", broken: st.broken, failStreak: st.failStreak,
maxChat: cfg.perChat, maxDaily: cfg.daily, failLimit: cfg.failLimit,
usedChat: usedChat, usedDaily: st.dailyUsed};
}
if(usedChat >= cfg.perChat){
_saveBudgetState(st);
return {ok: false, reason: "chat", broken: st.broken, failStreak: st.failStreak,
maxChat: cfg.perChat, maxDaily: cfg.daily, failLimit: cfg.failLimit,
usedChat: usedChat, usedDaily: st.dailyUsed};
}
if(consume){
st.dailyUsed += 1;
st.chats[k] = {used: usedChat + 1};
st.stats.attempts += 1;
_saveBudgetState(st);
return {ok: true, reason: "", broken: st.broken, failStreak: st.failStreak,
maxChat: cfg.perChat, maxDaily: cfg.daily, failLimit: cfg.failLimit,
usedChat: usedChat + 1, usedDaily: st.dailyUsed};
}
return {ok: true, reason: "", broken: st.broken, failStreak: st.failStreak,
maxChat: cfg.perChat, maxDaily: cfg.daily, failLimit: cfg.failLimit,
usedChat: usedChat, usedDaily: st.dailyUsed};
}
function checkAutoBudget(chatKey, opts){ return _budgetGate(chatKey, opts, false); }
function consumeAutoBudget(chatKey, opts){ return _budgetGate(chatKey, opts, true); }
function _safeBudgetError(err){
try{
var s = (typeof err === "string") ? err : ((err && err.message) ? String(err.message) : "generate-failed");
s = s.replace(/https?:\/\/\S+/gi, "[url]").replace(/(?:key|token|authorization)\s*[=:]\s*\S+/gi, "[redacted]");
return s.replace(/\s+/g, " ").trim().slice(0, 80) || "generate-failed";
}catch(e){ return "generate-failed"; }
}
function _recordAutoOutcome(chatKey, ok, err, opts){
try{
var cfg = autoBudgetCfg(opts);
var st = _loadBudgetState();
var now = _budgetNow();
var k = String(chatKey || "");
if(ok){
st.failStreak = 0;
if(st.broken){ st.broken = false; st.brokenAt = 0; st.lastError = ""; }
st.stats.success += 1;
}else{
st.failStreak += 1;
st.stats.fail += 1;
st.lastError = _safeBudgetError(err);
if(st.failStreak >= cfg.failLimit){ st.broken = true; st.brokenAt = now; }
}
st.requests.push({at: now, chat: k.slice(0, 80), ok: !!ok, error: ok ? "" : st.lastError, failStreak: st.failStreak});
if(st.requests.length > 50) st.requests = st.requests.slice(-50);
_saveBudgetState(st);
return {failStreak: st.failStreak, broken: st.broken, brokenAt: st.brokenAt, lastError: st.lastError};
}catch(e){ return {failStreak: 0, broken: false, brokenAt: 0, lastError: ""}; }
}
function recordAutoBudgetSuccess(chatKey, opts){ return _recordAutoOutcome(chatKey, true, "", opts); }
function recordAutoBudgetFailure(chatKey, err, opts){ return _recordAutoOutcome(chatKey, false, err, opts); }
function getAutoBudgetState(){
try{ return JSON.parse(JSON.stringify(_loadBudgetState())); }catch(e){ return _budgetEmptyState(); }
}
function getAutoBudgetStats(){
try{ var st = getAutoBudgetState(); return {attempts: st.stats.attempts, success: st.stats.success, fail: st.stats.fail, failStreak: st.failStreak, broken: st.broken}; }
catch(e){ return {attempts: 0, success: 0, fail: 0, failStreak: 0, broken: false}; }
}
function getAutoBudgetLog(){
try{ return getAutoBudgetState().requests.slice(); }catch(e){ return []; }
}
function exportAutoBudget(){
try{
var st = getAutoBudgetState();
return JSON.stringify({v: st.v, day: st.day, dailyUsed: st.dailyUsed, chats: st.chats,
failStreak: st.failStreak, broken: st.broken, brokenAt: st.brokenAt, lastError: st.lastError,
stats: st.stats, requests: st.requests});
}catch(e){ return "{}"; }
}
function exportAutoBudgetLog(){ return JSON.stringify(getAutoBudgetLog()); }
function autoBudgetStatus(chatKey, opts){
var cfg = autoBudgetCfg(opts);
var st = getAutoBudgetState();
var k = String(chatKey || "");
var usedChat = _budgetChatUsed(st, k);
var gate = checkAutoBudget(k, opts);
return {ok: gate.ok, reason: gate.reason || "", usedChat: usedChat, maxChat: cfg.perChat,
usedDaily: st.dailyUsed, maxDaily: cfg.daily, failStreak: st.failStreak, failLimit: cfg.failLimit,
broken: st.broken, brokenAt: st.brokenAt, lastError: st.lastError,
stats: st.stats, requests: st.requests.length};
}
function resetAutoBreaker(){
var st = _loadBudgetState();
st.broken = false; st.failStreak = 0; st.brokenAt = 0; st.lastError = "";
_saveBudgetState(st);
return getAutoBudgetState();
}
function resetAutoBudget(chatKey, opts){
var st = _loadBudgetState();
st.broken = false; st.failStreak = 0; st.brokenAt = 0; st.lastError = "";
if(chatKey != null && String(chatKey) !== "") delete st.chats[String(chatKey)];
else { st.dailyUsed = 0; st.chats = {}; }
if(opts && opts.clearLog){ st.requests = []; st.stats = {attempts: 0, success: 0, fail: 0}; }
_saveBudgetState(st);
return getAutoBudgetState();
}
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
var due = false;
if(opts.force) due = true;
else if(cfg.mode === "turns") due = ((parseInt(rec.turns, 10) || 0) % cfg.every) === 0;
else due = true;
if(!due) return false;
if(opts.manual === true) return true;
var gate = consumeAutoBudget(k, opts);
if(!gate.ok) return false;
_budgetReservations++;
_budgetReservationAt = _budgetNow();
return true;
}catch(e){ return false; }
}

function hashSeed(str){
var s = String(str == null ? "" : str), h = 2166136261;
for(var i = 0; i < s.length; i++){ h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
return Math.abs(h >>> 0) % 100000;
}
/* 同一任务只有一个活动阶段。即使网络层忽略 signal，也能结束等待。 */
function _sceneRun(parent, deadline){
var controller = typeof AbortController !== "undefined" ? new AbortController() : null;
var timer, wake, stopped = false;
function stop(){
if(stopped) return;
stopped = true;
if(controller) controller.abort();
if(wake) wake();
}
function ended(){
if((parent && parent.aborted) || Date.now() >= deadline) stop();
return stopped;
}
if(parent && parent.addEventListener) parent.addEventListener("abort", stop);
if(isFinite(deadline)) timer = setTimeout(stop, Math.max(0, deadline - Date.now()));
return {
signal: controller ? controller.signal : parent,
ended: ended,
wait: async function(start){
if(ended()) return null;
var cancel = new Promise(function(resolve){ wake = function(){ resolve(null); }; });
try{ return await Promise.race([start(), cancel]); }
finally{ wake = null; }
},
close: function(){
if(timer != null) clearTimeout(timer);
if(parent && parent.removeEventListener) parent.removeEventListener("abort", stop);
}
};
}
async function _sleep(ms, run){
var timer;
try{
await run.wait(function(){ return new Promise(function(res){ timer = setTimeout(res, ms); }); });
}finally{ if(timer != null) clearTimeout(timer); }
}
function _safeImgRef(u){
return typeof u === "string" && /^(data:image\/|https:\/\/)/i.test(u);
}
/* 免费通道返回的是远端 URL，503/限流时 <img> 只会裂图；浏览器里先预加载验活。
 * 无 Image（单测环境）直接放行。 */
async function _probeImage(url, timeoutMs, run){
if(typeof Image === "undefined") return true;
var im, timer, done = false;
try{
return await run.wait(function(){
return new Promise(function(resolve){
im = new Image();
im.onload = function(){
done = true;
// 部分环境没有自然尺寸；仅拒绝明确退化的图片。
resolve(!(im.naturalWidth <= 1 || im.naturalHeight <= 1));
};
im.onerror = function(){ done = true; resolve(false); };
timer = setTimeout(function(){ resolve(false); }, timeoutMs);
im.src = url;
});
});
}finally{
if(timer != null) clearTimeout(timer);
if(im){
im.onload = im.onerror = null;
if(!done && im.removeAttribute) im.removeAttribute("src");
}
}
}
/* 自动场景配图：失败静默重试（默认总共 3 次，退避递增），全部失败返回 null 不抛错。
 * 不阻塞阅读/输入：调用方 fire-and-forget。 */
async function autoSceneImage(args){
args = args || {};
var scene = args.scene || {};
var cfg = args.cfg || {};
var rpCfg = args.rpCfg || null;
var chatKey = args.chatKey || args.chat || "";
var budgetReserved = (args.budgetReserved === true || args.reserved === true);
var deadline = args.timeoutMs != null && isFinite(args.timeoutMs) ? Date.now() + Number(args.timeoutMs) : Infinity;
var now0 = _budgetNow();
if(budgetReserved){
if(_budgetReservations > 0) _budgetReservations--;
}else if(_budgetReservations > 0 && (now0 - _budgetReservationAt) < 60000){
_budgetReservations--;
budgetReserved = true;
}
if(args.signal && args.signal.aborted) return null;
if(!budgetReserved){
var gate = consumeAutoBudget(chatKey, args);
if(!gate.ok) return null;
}
var prompt = buildPrompt(scene, {runId: args.runId, appearance: args.appearance, excerpt: args.excerpt, exclusions: args.exclusions, styleKey: args.styleKey, classic: args.classic});
var retries = (args.retries == null) ? 2 : Math.max(0, parseInt(args.retries, 10) || 0);
var delay = (args.retryDelay == null) ? 1500 : Math.max(0, parseInt(args.retryDelay, 10) || 0);
var seedBase = (args.seed != null) ? (parseInt(args.seed, 10) || 0)
: (args.seedKey ? hashSeed(args.seedKey) : (Date.now() % 100000));
var lastErr = null;
var run = _sceneRun(args.signal, deadline);
try{
for(var attempt = 0; attempt <= retries && !run.ended(); attempt++){
try{
var url = await run.wait(function(){
return generate(cfg, rpCfg, prompt, (seedBase + attempt) % 100000, run.signal);
});
if(run.ended()) break;
if(!_safeImgRef(url)) throw new Error("bad image ref");
var ok = await _probeImage(url, args.loadTimeout || 20000, run);
if(run.ended()) break;
if(!ok) throw new Error("image load failed");
_recordAutoOutcome(chatKey, true, "", args);
return url;
}catch(e){
lastErr = e;
if(attempt < retries && delay){
await _sleep(delay * (attempt + 1), run);
}
}
}
if(args.signal && args.signal.aborted) return null;
if(run.ended()) lastErr = new Error("scene image timeout");
_recordAutoOutcome(chatKey, false, lastErr, args);
return null;
}finally{ run.close(); }
}

var cgAutoAt = Object.create(null);
/* CG 定格自动落图：节流（35 秒内最多一张，Pollinations 免费档限流更严，
 * 撞限流也只是这张不出）、失败返回 null 静默。成功返回图片引用字符串。 */
async function autoCgImage(args){
try{
args = args || {};
var chatKey = String(args.chatKey || args.runId || "global");
var now = Date.now(), last = Number(cgAutoAt[chatKey] || 0);
if(now - last < 35000) return null;
var prompt = buildPrompt(args.scene, {runId: args.runId, appearance: args.appearance, excerpt: args.excerpt, exclusions: args.exclusions, styleKey: args.styleKey, classic: args.classic});
var task = generate(args.cfg, null, prompt, (now % 100000), args.signal);
var timeout = Number(args.timeoutMs);
if(!(timeout > 0)) timeout = 45000;
var timer;
var result = await Promise.race([task, new Promise(function(_, reject){ timer = setTimeout(function(){ reject(new Error("scene image timeout")); }, timeout); })]);
clearTimeout(timer);
if(args.signal && args.signal.aborted) return null;
cgAutoAt[chatKey] = Date.now();
return result;
}catch(e){ return null; }
}

function revisionIdOf(message){
var m = message && typeof message === "object" ? message : {};
var explicit = String(m.revisionId == null ? "" : m.revisionId).trim();
if(explicit) return explicit;
var mid = String(m.mid || m.id || "").trim();
if(!mid) return "";
var rev = parseInt(m.revision, 10); if(!(rev >= 1)) rev = 1;
return mid + ":r" + rev;
}
function ensureRevisionId(message){
if(!message || typeof message !== "object") return "";
var id = revisionIdOf(message); if(id) message.revisionId = id;
if(!(parseInt(message.revision, 10) >= 1)) message.revision = 1;
return id;
}
function invalidateMessageImages(message, reason){
if(!message || typeof message !== "object") return false;
var why = String(reason || "revision-changed"), changed = false;
if(message.scene && typeof message.scene === "object" && (message.scene.img || message.scene.imageBinding || message.scene.boundRevisionId)){
var old = message.scene.imageBinding || {};
message.scene.imageBinding = {boundRevisionId: String(old.boundRevisionId || message.scene.boundRevisionId || revisionIdOf(message)), status:"invalid", invalidReason:why};
message.scene.imageStatus = "invalid"; delete message.scene.img; changed = true;
}
if(message.cgImg || message.cgBinding || message.cgBoundRevisionId){
var cb = message.cgBinding || {};
message.cgBinding = {boundRevisionId:String(cb.boundRevisionId || message.cgBoundRevisionId || revisionIdOf(message)), status:"invalid", invalidReason:why};
message.cgImgStatus = "invalid"; delete message.cgImg; changed = true;
}
return changed;
}
function isBindingCurrent(message, boundRevisionId){
var want = String(boundRevisionId == null ? "" : boundRevisionId).trim();
return !!want && want === revisionIdOf(message);
}
function framingContext(scene, opts){
opts = opts || {};
var s = scene || {};
var appearance = opts.appearance && typeof opts.appearance === "object" ? opts.appearance : {};
var history = Array.isArray(opts.history) ? opts.history : [];
var idx = parseInt(opts.historyIndex, 10);
if(!(idx >= 0)) idx = history.length ? history.length - 1 : -1;
var nearby = [];
if(history.length){
var from = Math.max(0, idx - 2), to = Math.min(history.length, idx + 1);
for(var i = from; i < to; i++){
var m = history[i];
if(!m || i === idx) continue;
var text = cleanExcerpt(m.content || "");
nearby.push({role: String(m.role || ""), mid: String(m.mid || m.id || ""), excerpt: text.slice(-120)});
}
}
var refs = Object.keys(appearance).map(function(name){
var value = appearance[name];
if(value && typeof value === "object") value = value.text || value.anchor || "";
return {name: String(name), anchor: String(value || "").slice(0, 220)};
}).filter(function(x){ return x.name || x.anchor; });
var excerpt = cleanExcerpt(opts.excerpt || "", 320);
return {
place: String(s.place || ""), period: String(s.period || ""),
weather: String(s.weatherName || s.weather || ""),
present: Array.isArray(s.present) ? s.present.slice(0, 12) : [],
excerpt: excerpt, excerptTail: excerpt.slice(-320), nearbyMessages: nearby,
characterRefs: refs,
scene: {place: String(s.place || ""), present: Array.isArray(s.present) ? s.present.slice(0, 8) : []}
};
}
function framingSummary(ctx){
ctx = ctx || {};
var out = [];
var hasNeighbors = Array.isArray(ctx.nearbyMessages) && ctx.nearbyMessages.length;
var hasRefs = Array.isArray(ctx.characterRefs) && ctx.characterRefs.length;
if(ctx.excerptTail && (hasNeighbors || hasRefs)) out.push("正文末尾「" + ctx.excerptTail + "」");
if(hasNeighbors) out.push("近邻消息" + ctx.nearbyMessages.map(function(x){ return String(x.excerpt || ""); }).filter(Boolean).join("／"));
if(hasRefs) out.push("人物参考图" + ctx.characterRefs.map(function(x){ return x.name + (x.anchor ? "（" + x.anchor + "）" : ""); }).join("、"));
if(!out.length) out.push([ctx.place, ctx.period, ctx.weather, Array.isArray(ctx.present) ? ctx.present.join("、") : ""].filter(Boolean).join(" · "));
return out.join("；").slice(0, 900);
}
function bindingFor(message, ctx, kind){
return {boundRevisionId: revisionIdOf(message), status:"valid", kind:String(kind || "scene"), viewContext:ctx || {}};
}
function reviseMessage(message, content){
if(!message || typeof message !== "object") return message;
message.revision = (parseInt(message.revision, 10) || 1) + 1;
message.content = String(content == null ? "" : content); invalidateMessageImages(message, "message-revised");
delete message.revisionId; ensureRevisionId(message); return message;
}

return {
buildPrompt: buildPrompt, portraitPromptFor: portraitPromptFor, styleFor: styleFor, styleList: styleList, selectedStyle: selectedStyle, saveSelectedStyle: saveSelectedStyle, ageCueFor: ageCueFor, characterAnchor: characterAnchor, cleanExcerpt: cleanExcerpt,
parseNewspaperScene: parseNewspaperScene, parseSceneFields: parseSceneFields,
revisionIdOf: revisionIdOf, ensureRevisionId: ensureRevisionId, invalidateMessageImages: invalidateMessageImages, reviseMessage: reviseMessage,
isBindingCurrent: isBindingCurrent, framingContext: framingContext, framingSummary: framingSummary, bindingFor: bindingFor,
hashSeed: hashSeed, channelOf: channelOf, providerDecision: providerDecision, styleCatalog: styleCatalog,
pollinationsUrl: pollinationsUrl, generate: generate, probeImage: _probeImage,
translatePrompt: translatePrompt,
cgAutoOn: cgAutoOn, autoCgImage: autoCgImage,
sceneAutoCfg: sceneAutoCfg, sceneAutoOn: sceneAutoOn,
shouldAutoScene: shouldAutoScene, autoSceneImage: autoSceneImage,
AUTO_STATE_KEY: AUTO_STATE_KEY,
AUTO_BUDGET_KEY: AUTO_BUDGET_KEY, AUTO_BUDGET_DEFAULTS: AUTO_BUDGET_DEFAULTS,
autoBudgetCfg: autoBudgetCfg, checkAutoBudget: checkAutoBudget, consumeAutoBudget: consumeAutoBudget,
recordAutoBudgetSuccess: recordAutoBudgetSuccess, recordAutoBudgetFailure: recordAutoBudgetFailure,
getAutoBudgetState: getAutoBudgetState, getAutoBudgetStats: getAutoBudgetStats,
getAutoBudgetLog: getAutoBudgetLog, exportAutoBudget: exportAutoBudget,
exportAutoBudgetLog: exportAutoBudgetLog, autoBudgetStatus: autoBudgetStatus,
resetAutoBudget: resetAutoBudget, resetAutoBreaker: resetAutoBreaker,
getSceneAutoBudget: getAutoBudgetState, resetSceneAutoBudget: resetAutoBudget,
exportSceneAutoBudget: exportAutoBudget, sceneAutoBudgetStatus: autoBudgetStatus
};
})();
