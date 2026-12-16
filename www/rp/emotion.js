/* 情绪状态机 MVP：独立原创实现，仅借多层状态/轮后分类机制。
 * 存储：nd_emotion_v1:<chatKey>；nd_emotion_on（缺省开启）。 */
var RP_EMOTION = (function(){
"use strict";
var KEYS = ["平静","愉悦","兴奋","温柔","感激","怀念","忧虑","失落","悲伤","失望","愤怒","戒备","脆弱","羞赧"];
var GRUDGES = ["愤怒","失望","戒备"];
var pending = {}, epoch = 0;
/* 2026-12-16 按主体(角色)分开存: 魂穿里情绪要记的是 NPC(母亲), 不是玩家扮演的角色;
 * 单聊 subject 传 CHAT.name, 状态键是 nd_emotion_v1:<chatKey>|<subject>; 不传=旧键。 */
function sk(key, subject){ return subject ? (key + "|" + subject) : key; }
function enabled(){ try{ return localStorage.getItem("nd_emotion_on") !== "0"; }catch(_){ return true; } }
function setEnabled(on){ epoch++; try{ localStorage.setItem("nd_emotion_on", on ? "1" : "0"); }catch(_){} }
function clean(layers){
  if(!Array.isArray(layers)) return [];
  var out = [];
  layers.forEach(function(l){
    if(!l || KEYS.indexOf(l.emotion) < 0 || typeof l.intensity !== "number" || !isFinite(l.intensity)) return;
    var n = {emotion:l.emotion, intensity:Math.max(0, Math.min(1, l.intensity)), cause:String(l.cause || "").replace(/[\r\n]/g," ").slice(0,120)};
    var old = out.find(function(x){ return x.emotion === n.emotion; });
    if(!old) out.push(n); else if(n.intensity >= old.intensity) Object.assign(old, n);
  });
  return out;
}
function top(layers){ return layers.sort(function(a,b){ return b.intensity - a.intensity; }).slice(0,3); }
function load(key, subject){
  try{
    var s = JSON.parse(localStorage.getItem("nd_emotion_v1:" + sk(key, subject)) || "{}");
    return {layers:top(clean(s.layers)), updated_at:Number(s.updated_at) || 0, turn:Math.max(0, Math.floor(Number(s.turn) || 0)),
      grudge:Math.max(0, Math.min(1, Number(s.grudge) || 0))};
  }catch(_){ return {layers:[], updated_at:0, turn:0, grudge:0}; }
}
function save(key, s, subject){
  s = {layers:top(clean(s.layers)), updated_at:Number(s.updated_at) || 0, turn:Math.max(0, Math.floor(Number(s.turn) || 0)),
    grudge:Math.max(0, Math.min(1, Number(s.grudge) || 0))};
  try{ localStorage.setItem("nd_emotion_v1:" + sk(key, subject), JSON.stringify(s)); }catch(_){} return s;
}
/* 仇怨印记: 玩家踩到角色底线/仇敌时留下的"死仇"值(0~1), 不随每轮情绪衰减;
 * 只有明确平静(释怀)才减半。用来让林冲这类"强抑"的人攒够仇后终于抄枪。 */
function parseGrudge(raw){
  try{
    var text = typeof raw === "string" ? raw : raw && raw.content;
    if(typeof text !== "string") return 0;
    var m = text.match(/\{[\s\S]*\}/), obj = JSON.parse(m ? m[0] : text);
    var g = Number(obj && obj.grudge);
    return isFinite(g) ? Math.max(0, Math.min(1, g)) : 0;
  }catch(_){ return 0; }
}
function decay(layers){
  return top(clean(layers).map(function(l){
    l.intensity *= 0.85;
    if(GRUDGES.indexOf(l.emotion) >= 0) l.intensity = Math.max(0.15, l.intensity);
    return l;
  }).filter(function(l){ return l.intensity >= 0.15; }));
}
function merge(oldLayers, newLayers){
  var incoming = clean(newLayers);
  // 固定表中只有「平静」代表明确恢复；表外「释怀」不作隐式别名。
  var calm = incoming.some(function(l){ return l.emotion === "平静" && l.intensity >= 0.15; });
  var old = clean(oldLayers).filter(function(l){ return !calm || GRUDGES.indexOf(l.emotion) < 0; });
  return top(clean(old.concat(incoming)).filter(function(l){ return l.intensity >= 0.15; }));
}
function describe(layers){
  return clean(layers).filter(function(l){ return l.intensity >= 0.15; }).map(function(l){
    var tier = l.intensity >= 0.7 ? "强烈" : l.intensity >= 0.4 ? "明显" : "淡淡";
    return l.emotion + "（" + tier + (l.cause ? "，因：" + l.cause : "") + "）";
  }).join("、");
}
function format(layers, subject){
  var text = describe(layers);
  if(!text) return "";
  var out = "【" + (subject ? subject + "当前情绪" : "当前情绪") + "】" + text + "。语气与行为须与情绪相符，不得若无其事；情绪消退须有剧情理由（道歉/澄清/时间），不得无故恢复亲昵。";
  /* 2026-12-16 负向情绪必须落到行为: 否则模型会把"愤怒"继续写成温柔打圆场 */
  var neg = clean(layers).some(function(l){ return (l.emotion === "愤怒" || l.emotion === "失望" || l.emotion === "戒备") && l.intensity >= 0.15; });
  if(neg) out += "当前有愤怒/失望/戒备：须有明确的不满表示——可冷脸、回绝、下逐客令或转身离开；不得主动圆场、讨好，也不得用温柔语气把话轻轻带过；玩家未道歉/补救前不得自行消气。怒到极处可以动手（拍桌摔物、推搡、掌掴、赶人）：NPC 被激怒时动手是允许的，打了之后玩家吃痛、踉跄、脸红的客观后果可照实写，但玩家还不还手留给他下一句。";
  return out;
}
/* 角色卡里情绪最相关的字段: 给分类器当“踩雷判据”(立场/底线/逆鳞/厌恶/羁绊), 否则它只会跟着
 * 上一条回复的温柔语气走, 不会把“玩家踩到底线”判成愤怒/戒备。 */
function cardBrief(card){
  if(!card) return "";
  var f = card.fields || {};
  var rows = [];
  [["core_traits",120],["stance_stability",90],["moral_bottom_line",120],["restraint_threshold",90],
   ["dislike_hate",120],["plot_restriction",90],["key_bonds",140],["anger_triggers",170]].forEach(function(p){
    var v = f[p[0]];
    if(v) rows.push(p[0] + "：" + String(v).replace(/\s+/g, " ").slice(0, p[1]));
  });
  return (card.name || "") + (rows.length ? "\n" + rows.join("\n") : "");
}
/* 2026-12-16 愤怒行为档: 情绪强度 × 角色性格(暴力倾向) × 有无兵器 →
 * 决定"只是冷脸/动手/抄家伙"的档位, 避免所有角色同一个反应(母亲扇巴掌 vs 李逵抄板斧)。
 * 例: 李逵(嗜杀好斗/暴烈莽直/板斧) 愤怒→直接砍; 母亲(温柔) 愤怒→掌掴/推搡, 不抄家伙。 */
var VIOLENT_HOT = ["嗜杀","好斗","暴烈","暴躁","凶悍","凶狠","狠辣","残忍","蛮横","泼辣","莽直","鲁莽","脾气大","性子烈","易怒","亡命","凶恶","嗜血"];
var VIOLENT_MILD = ["倔","冲动","硬气","强硬","嘴硬","刚烈","勇猛","烈"];
var WEAPON_RE = /板斧|朴刀|哨棒|长枪|戒刀|钢叉|禅杖|双刀|腰刀|短刀|大刀|尖刀|钢刀|匕首|宝剑|刀|枪|斧|剑|鞭/;
function violenceProfile(card){
  var f = (card && card.fields) || {};
  /* 注: 水浒卡把兵器/怒相放在 anger_style / signature_items / strengths / story_role / arc_start */
  var txt = [card && card.name, f.core_identity, f.core_traits, f.temperament_type, f.story_role,
             f.anger_style, f.signature_items, f.strengths, f.arc_start, f.habit_action, f.dislike_hate, f.restraint_threshold, f.moral_bottom_line, f.values, f.key_bonds]
    .filter(Boolean).join(" ");
  var hot = 0;
  VIOLENT_HOT.forEach(function(w){ if(txt.indexOf(w) >= 0) hot += 0.2; });
  VIOLENT_MILD.forEach(function(w){ if(txt.indexOf(w) >= 0) hot += 0.06; });
  return {hot: Math.min(1, hot), armed: WEAPON_RE.test(txt)};
}
function aggressionGuide(layers, card, grudge){
  var anger = 0;
  clean(layers).forEach(function(l){
    if(l.emotion === "愤怒") anger = Math.max(anger, l.intensity);
    else if(l.emotion === "失望" || l.emotion === "戒备") anger = Math.max(anger, l.intensity * 0.65);
  });
  if(anger < 0.35) return "";
  var p = violenceProfile(card);
  var g = Math.max(0, Math.min(1, Number(grudge) || 0));
  var tier = anger >= 0.78 ? 3 : anger >= 0.55 ? 2 : 1;
  if(p.hot >= 0.4 && anger >= 0.55) tier = Math.min(3, Math.max(tier, 2));
  if(p.hot >= 0.6 && anger >= 0.7) tier = 3;
  /* 仇怨印记不随衰减, 攒够 0.5 直接升一档; >=0.7 破除"温和者不抄兵器"的限制 */
  if(g >= 0.5 && tier < 3) tier = Math.min(3, tier + 1);
  if(p.hot <= 0.15 && tier > 2 && anger < 0.85 && g < 0.7) tier = 2;
  var nm = (card && card.name) || "该角色";
  var out = "【愤怒行为档】" + nm + " 愤怒 " + anger.toFixed(2) + " 档位=" + (tier === 1 ? "低压" : tier === 2 ? "动手" : "爆发") +
    " 性格烈度=" + p.hot.toFixed(1) + (p.armed ? " 佩械=有" : " 佩械=无") +
    (g >= 0.5 ? " 仇怨印记=" + g.toFixed(1) : "") + "。";
  if(tier === 1){
    out += "行为要求：只到言辞与声势——冷脸、回绝、下逐客令、拍桌摔门；不要动手伤人。";
  }else if(tier === 2){
    out += "行为要求：必须动手——掌掴、推搡、揪拽、泼酒、摔打物件；可写玩家挨打后的客观身体后果（泛红、踉跄、疼）；不要出兵器、不见血。";
  }else if(p.armed && (p.hot >= 0.4 || anger >= 0.85 || g >= 0.7)){
    out += "行为要求：爆发——可直接抄兵器动手（" + (p.armed ? "照角色卡上的兵器, 如板斧/朴刀/枪/刀" : "") + "）：砍、劈、刺、砸的过程与见血、伤口都可写，不得只骂不动手；玩家生死与后续交给玩家下一句决定。";
  }else{
    out += "行为要求：爆发——必须大打出手：拳脚、掌掴、揪打、摔砸，可写玩家受击、见血；不要只冷脸说狠话。";
  }
  if(p.hot >= 0.6 && tier < 3) out += "（此人暴烈好斗, 火了就下手重。）";
  if(g >= 0.5) out += "（仇怨印记：这笔账已记死, 不随情绪衰退；出手不会留手, 手边有兵器就用。）";
  /* 2026-12-16 死仇 + 被人喊破/告官/断了活路: 允许下死手(原著宋江怒杀阎婆惜那一刀) */
  if(g >= 0.8 && tier >= 2) out += "【杀意】仇怨印记已达死仇：若对方还要喊人、告官、当众揭破你的生路，可下死手——扼颈、捂口鼻、刀刺、割喉都可写（窒息、失声、见血乃至毙命），不要只掴一掌就松手。";
  /* 2026-12-16 关键事件: 每张卡显式写 anger_triggers(红线事件), 让"当前局面是否踩到致命触发"
   * 不靠玩家逐字复述原著(宋江-怒杀阎婆惜/李逵-辱兄/林冲-亡妻)也能被识别与授权。 */
  try{
    var trig = card && card.fields && card.fields.anger_triggers;
    if(trig && g >= 0.5) out += "【红线事件·" + nm + "的致命触发】" + String(trig).replace(/\s+/g, " ").slice(0, 170) + " → 局面已走到这一步，可按此路线直接动手/下死手，不必再压着；没走到这只按上面的档位。";
  }catch(e){}
  try{
    var ang = card && card.fields && card.fields.anger_style;
    if(ang) out += "【角色发怒风格】" + String(ang).replace(/\s+/g, " ").slice(0, 120);
  }catch(e){}
  return out;
}
function inject(key, subject){ return enabled() ? format(load(key, subject).layers, subject) : ""; }
function prepare(key, subject){
  if(!enabled()) return "";
  var s = load(key, subject);
  s.layers = decay(s.layers); s.turn++; s.updated_at = Date.now(); save(key, s, subject);
  return format(s.layers, subject);
}
function parse(raw){
  var text = typeof raw === "string" ? raw : raw && raw.content;
  if(typeof text !== "string") return null;
  try{
    var m = text.match(/\{[\s\S]*\}/), obj = JSON.parse(m ? m[0] : text);
    if(!obj || !Array.isArray(obj.layers)) return null;
    return clean(obj.layers);
  }catch(_){ return null; }
}
async function classify(key, history, cfg, options){
  if(!enabled()) return false;
  options = options || {};
  var subject = options.subject || "";
  var pk = sk(key, subject);
  var snapshot = load(key, subject), generation = epoch, token = {};
  pending[pk] = token;
  var timer, ac = typeof AbortController !== "undefined" ? new AbortController() : null;
  try{
    // 与小助手口径一致：整体 resolve assist，不能只换 model 而沿用另一厂家的 key。
    var c = typeof LLM !== "undefined" ? Object.assign({}, cfg || {}, LLM.resolve("assist"))
      : Object.assign({}, cfg || {}, {model:(cfg && (cfg.asstModel || cfg.model)) || ""});
    var recent = (history || []).filter(function(m){ return m && !m.ghost && !m.proactive && (m.role === "user" || m.role === "assistant"); }).slice(-4)
      .map(function(m){ return {role:m.role, content:String(m.content || "").slice(-4000)}; });
    var _emoSys = "你是角色情绪分类器，不续写正文。只返回 JSON {\"layers\":[{\"emotion\":\"情绪键\",\"intensity\":0.5,\"cause\":\"一句话成因\"}],\"grudge\":0}，最多3层，intensity为0到1。情绪键只能是：" + KEYS.join("/") + "。grudge 为可选仇怨印记(0~1)：当玩家本轮踩到角色的 moral_bottom_line、dislike_hate，或是其仇敌/辱其至亲时给 0.5~1（0.7以上=结下死仇，不会随情绪衰退，之后动手更狠更重），否则给 0 或省略。若玩家本轮举动命中角色设定里的 anger_triggers（该角色的红线/致命触发事件），grudge 直接给 0.8~1。结合最近两轮与旧状态判断，不凭空恢复亲昵。只有剧情明确道歉/澄清/释怀才输出平静覆盖芥蒂；释怀须映射为平静，不能输出表外键。";
    if(subject) _emoSys += "\n本次只判断「" + subject + "」这一个角色（与玩家互动的 NPC）此刻的情绪与态度；只输出 TA 的情绪，不要把玩家的情绪算进来。";
    if(options.cardBrief) _emoSys += "\n当前角色设定（判断情绪时参照其立场/底线/厌恶/羁绊；玩家若踩到这些底线或厌恶，应给愤怒/戒备/失望等对应情绪，不要因为对方是玩家就写成温柔纵容）：\n" + String(options.cardBrief).slice(0, 700);
    var ms = [{role:"system", content:_emoSys},
      {role:"user", content:JSON.stringify({recent:recent, current:snapshot})}];
    var call = options.complete || function(){ return RP_NET.complete(c, ms, 0.1, null, {maxTokens:450, _noContinue:true, tag:"emotion", signal:ac ? ac.signal : undefined}); };
    var raw = await Promise.race([Promise.resolve().then(function(){ return call(c,ms); }), new Promise(function(resolve){
      timer = setTimeout(function(){ resolve(null); if(ac) ac.abort(); }, options.timeoutMs || 20000);
    })]);
    var layers = parse(raw), gNew = parseGrudge(raw);
    if(layers === null || !enabled() || epoch !== generation || pending[pk] !== token) return false;
    var current = load(key, subject);
    // 下一轮已开始/另一次分类已发起：迟到结果不得覆盖新的轮次。
    if(current.turn !== snapshot.turn) return false;
    current.layers = merge(current.layers, layers);
    if(gNew > 0) current.grudge = Math.max(current.grudge || 0, gNew);
    /* 只有明确的"平静"高值(释怀)才把仇怨减半, 其余只记不减 */
    if(clean(layers).some(function(l){ return l.emotion === "平静" && l.intensity >= 0.5; })) current.grudge = Math.max(0, (current.grudge || 0) * 0.5);
    current.updated_at = Date.now(); save(key, current, subject);
    return true;
  }catch(_){ return false; } finally{ clearTimeout(timer); if(pending[pk] === token) delete pending[pk]; }
}
/* 2026-12-16: 延迟 2s 再分类(避开与场景配图请求挤网关) + 失败重试 1 次; 完全异步不阻塞。 */
function afterReply(key, history, cfg, options){
  if(!enabled()) return;
  options = options || {};
  var left = (options.retries == null) ? 1 : options.retries;
  var wait = (options.delayMs == null) ? 2000 : options.delayMs;
  var retryWait = (options.retryDelayMs == null) ? 2500 : options.retryDelayMs;
  function attempt(n, ms){
    setTimeout(function(){
      if(!enabled()) return;
      Promise.resolve(classify(key, history, cfg, options)).then(function(ok){
        if(!ok && n > 0) attempt(n - 1, retryWait);
      }).catch(function(){ if(n > 0) attempt(n - 1, retryWait); });
    }, ms);
  }
  attempt(left, wait);
}
function settingsHTML(){
  return '<div class="field"><label><input type="checkbox" style="width:auto" ' + (enabled() ? 'checked ' : '') + 'onchange="RP_EMOTION.setEnabled(this.checked)"> 情绪状态机</label><div class="hint">默认开；每轮后用小助手模型异步识别情绪，下一轮延续语气与芥蒂。关闭不分类、不注入，即时生效。</div></div>';
}
function show(){
  var key = typeof chatHistKey === "function" ? chatHistKey() : "";
  var subj = "";
  try{ subj = localStorage.getItem("nd_emotion_subj_" + key) || ""; }catch(_){}
  var s = load(key, subj), text = (subj ? subj + " · " : "") + (describe(s.layers) || "尚无情绪记录");
  var html = text.replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;").replace(/"/g,"&quot;");
  if(typeof uiMessage === "function") uiMessage("当前情绪", html);
  else if(typeof uiMsg === "function") uiMsg("当前情绪", text);
  else if(typeof uiAlert === "function") uiAlert("当前情绪", text);
}
return {KEYS:KEYS, enabled:enabled, setEnabled:setEnabled, load:load, save:save, clean:clean, decay:decay, merge:merge,
  describe:describe, format:format, cardBrief:cardBrief, violenceProfile:violenceProfile, aggressionGuide:aggressionGuide, parseGrudge:parseGrudge, inject:inject, prepare:prepare, parse:parse, classify:classify, afterReply:afterReply, settingsHTML:settingsHTML, show:show};
})();
