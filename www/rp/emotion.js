/* 情绪状态机 MVP：独立原创实现，仅借多层状态/轮后分类机制。
 * 存储：nd_emotion_v1:<chatKey>；nd_emotion_on（缺省开启）。 */
var RP_EMOTION = (function(){
"use strict";
var KEYS = ["平静","愉悦","兴奋","温柔","感激","怀念","忧虑","失落","悲伤","失望","愤怒","戒备","脆弱","羞赧"];
var GRUDGES = ["愤怒","失望","戒备"];
/* 表情档映射（A 档零素材）：14 键 -> 5 档，顶情绪强度不足 0.4 不换档。 */
var MOODS = ["neutral","joy","tender","sad","angry"];
var MOOD_MAP = {"平静":"neutral", "愉悦":"joy", "兴奋":"joy", "感激":"joy",
  "温柔":"tender", "羞赧":"tender",
  "悲伤":"sad", "失落":"sad", "失望":"sad", "忧虑":"sad", "怀念":"sad", "脆弱":"sad",
  "愤怒":"angry", "戒备":"angry"};
var MOOD_LABEL = {neutral:"平静", joy:"愉悦", tender:"温柔", sad:"低落", angry:"愠怒"};
var MOOD_MIN = 0.4;
var pending = {}, epoch = 0;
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
function moodOf(key){
  var t = load(key).layers[0];
  if(!t || !(t.intensity >= MOOD_MIN)) return "neutral";
  return MOOD_MAP[t.emotion] || "neutral";
}
function moodLabel(mood){ return MOOD_LABEL[mood] || MOOD_LABEL.neutral; }
function notify(key){
  try{ if(typeof window !== "undefined" && typeof window.__onEmotionChange === "function") window.__onEmotionChange(key); }catch(_){}
}
function load(key){
  try{
    var s = JSON.parse(localStorage.getItem("nd_emotion_v1:" + key) || "{}");
    return {layers:top(clean(s.layers)), updated_at:Number(s.updated_at) || 0, turn:Math.max(0, Math.floor(Number(s.turn) || 0))};
  }catch(_){ return {layers:[], updated_at:0, turn:0}; }
}
function save(key, s){
  s = {layers:top(clean(s.layers)), updated_at:Number(s.updated_at) || 0, turn:Math.max(0, Math.floor(Number(s.turn) || 0))};
  try{ localStorage.setItem("nd_emotion_v1:" + key, JSON.stringify(s)); }catch(_){}
  notify(key);
  return s;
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
function format(layers){
  var text = describe(layers);
  return text ? "【当前情绪】" + text + "。语气与行为须与情绪相符，不得若无其事；情绪消退须有剧情理由（道歉/澄清/时间），不得无故恢复亲昵。" : "";
}
function inject(key){ return enabled() ? format(load(key).layers) : ""; }
function prepare(key){
  if(!enabled()) return "";
  var s = load(key);
  s.layers = decay(s.layers); s.turn++; s.updated_at = Date.now(); save(key,s);
  return format(s.layers);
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
  if(!enabled()) return;
  options = options || {};
  var snapshot = load(key), generation = epoch, token = {};
  pending[key] = token;
  var timer, ac = typeof AbortController !== "undefined" ? new AbortController() : null;
  try{
    // 与小助手口径一致：整体 resolve assist，不能只换 model 而沿用另一厂家的 key。
    var c = typeof LLM !== "undefined" ? Object.assign({}, cfg || {}, LLM.resolve("assist"))
      : Object.assign({}, cfg || {}, {model:(cfg && (cfg.asstModel || cfg.model)) || ""});
    var recent = (history || []).filter(function(m){ return m && !m.ghost && !m.proactive && (m.role === "user" || m.role === "assistant"); }).slice(-4)
      .map(function(m){ return {role:m.role, content:String(m.content || "").slice(-4000)}; });
    var ms = [{role:"system", content:"你是角色情绪分类器，不续写正文。只返回 JSON {\"layers\":[{\"emotion\":\"情绪键\",\"intensity\":0.5,\"cause\":\"一句话成因\"}]}，最多3层，intensity为0到1。情绪键只能是：" + KEYS.join("/") + "。结合最近两轮与旧状态判断，不凭空恢复亲昵。只有剧情明确道歉/澄清/释怀才输出平静覆盖芥蒂；释怀须映射为平静，不能输出表外键。"},
      {role:"user", content:JSON.stringify({recent:recent, current:snapshot})}];
    var call = options.complete || function(){ return RP_NET.complete(c, ms, 0.1, null, {maxTokens:450, _noContinue:true, tag:"emotion", signal:ac ? ac.signal : undefined}); };
    var raw = await Promise.race([Promise.resolve().then(function(){ return call(c,ms); }), new Promise(function(resolve){
      timer = setTimeout(function(){ resolve(null); if(ac) ac.abort(); }, options.timeoutMs || 12000);
    })]);
    var layers = parse(raw);
    if(layers === null || !enabled() || epoch !== generation || pending[key] !== token) return;
    var current = load(key);
    // 下一轮已开始/另一次分类已发起：迟到结果不得覆盖新的轮次。
    if(current.turn !== snapshot.turn) return;
    current.layers = merge(current.layers,layers); current.updated_at = Date.now(); save(key,current);
  }catch(_){} finally{ clearTimeout(timer); if(pending[key] === token) delete pending[key]; }
}
function afterReply(key, history, cfg){
  if(!enabled()) return;
  // 不 await；网络分类的失败/超时完全静默。
  void classify(key, history, cfg);
}
function settingsHTML(){
  return '<div class="field"><label><input type="checkbox" style="width:auto" ' + (enabled() ? 'checked ' : '') + 'onchange="RP_EMOTION.setEnabled(this.checked)"> 情绪状态机</label><div class="hint">默认开；每轮后用小助手模型异步识别情绪，下一轮延续语气与芥蒂。关闭不分类、不注入，即时生效。</div></div>';
}
function show(){
  var key = typeof chatHistKey === "function" ? chatHistKey() : "";
  var s = load(key), text = describe(s.layers) || "尚无情绪记录";
  var html = text.replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;").replace(/"/g,"&quot;");
  if(typeof uiMessage === "function") uiMessage("当前情绪", html);
  else if(typeof uiMsg === "function") uiMsg("当前情绪", text);
  else if(typeof uiAlert === "function") uiAlert("当前情绪", text);
}
return {KEYS:KEYS, MOODS:MOODS, MOOD_MAP:MOOD_MAP, enabled:enabled, setEnabled:setEnabled, load:load, save:save, clean:clean, decay:decay, merge:merge,
  moodOf:moodOf, moodLabel:moodLabel, describe:describe, format:format, inject:inject, prepare:prepare, parse:parse, classify:classify, afterReply:afterReply, settingsHTML:settingsHTML, show:show};
})();


/* ===== PF-6 首屏瘦身：原 rp/epistemic.js 整文件并入（2026-12-16 步骤1）=====
 * 认知图与情绪同属「角色内部状态」分段文件：纯函数库，加载期不碰 DOM/全局，
 * 原 index.html 中 emotion.js 紧邻 epistemic.js（前后一行），并入后加载位置与语义不变。
 * 依赖（RP_NET/LLM/CHAT/RP_TRAVERSE/RP_PLOTRUN/chatHistKey/uiMessage）全为调用期解析。 */
/* 原创认知图：只借五标签机制，不含第三方实现。subject 是认知所属角色。 */
var RP_EPISTEMIC = (function(){
"use strict";
var TAGS = ["knows","suspects","believes","unaware","concealing"];
var LABELS = ["知道","怀疑","误信","不知道","隐瞒"];
var LIMIT = 40, BUDGET = 600, pending = Object.create(null), epoch = 0;
var api;
function text(v, n){ return String(v == null ? "" : v).replace(/[\r\n]/g," ").slice(0,n); }
function enabled(){ try{ return localStorage.getItem("nd_epistemic_on") !== "0"; }catch(_){ return true; } }
function setEnabled(on){ epoch++; try{ localStorage.setItem("nd_epistemic_on",on ? "1" : "0"); }catch(_){} }
function clean(entries){
  if(!Array.isArray(entries)) return [];
  var out = [], ids = Object.create(null);
  entries.forEach(function(e){
    if(!e || TAGS.indexOf(e.tag)<0 || !text(e.subject,60).trim() || !text(e.fact,180).trim() || (e.tag === "concealing" && !text(e.target,60).trim())) return;
    var n = {id:text(e.id,80), tag:e.tag, subject:text(e.subject,60), fact:text(e.fact,180), source:text(e.source,120), turn:Math.max(0,Math.floor(Number(e.turn)||0)), retired:e.retired === true, importance:Math.max(0,Math.min(3,Number(e.importance)||0))};
    if(n.tag === "knows" && /传闻|听说|据说|谣言|道听途说|未经证实/.test(n.source)) n.tag = "suspects";
    if(e.tag === "concealing") n.target = text(e.target,60);
    // 稳定 id 供抽取退役；无 id 的导入条目也可被后续 retire 引用。
    if(!n.id) n.id = "e:" + [n.subject,n.tag,n.fact,n.target||""].join("|");
    if(!ids[n.id]){ ids[n.id]=true; out.push(n); }
  });
  return out;
}
function cap(entries){
  var list = clean(entries);
  if(list.length <= LIMIT) return list;
  // 先清退役记录，再淘汰低重要度中的旧条目（稳定排序）。
  return list.sort(function(a,b){ return Number(a.retired)-Number(b.retired) || b.importance-a.importance || b.turn-a.turn; }).slice(0,LIMIT);
}
function load(key){
  try{ var s = JSON.parse(localStorage.getItem("nd_epistemic_v1:"+key)||"{}");
    return {entries:cap(s.entries), cursor:Math.max(0,Number(s.cursor)||0), turn:Math.max(0,Number(s.turn)||0), scene:text(s.scene,500)};
  }catch(_){ return {entries:[],cursor:0,turn:0,scene:""}; }
}
function save(key,s){
  var n = {entries:cap(s.entries),cursor:Math.max(0,Number(s.cursor)||0),turn:Math.max(0,Number(s.turn)||0),scene:text(s.scene,500)};
  try{ localStorage.setItem("nd_epistemic_v1:"+key,JSON.stringify(n)); }catch(_){} return n;
}
function merge(entries, incoming, retire){
  var ids = Array.isArray(retire) ? retire : [];
  var out = clean(entries).map(function(e){ if(ids.indexOf(e.id)>=0) e.retired=true; return e; });
  clean(incoming).forEach(function(e,i){
    if(out.some(function(x){return !x.retired && x.subject===e.subject && x.tag===e.tag && x.fact===e.fact && (x.target||"")===(e.target||"");})) return;
    if(out.some(function(x){return x.id===e.id;})) e.id="e:new:"+Date.now().toString(36)+":"+i;
    e.retired=false; out.push(e);
  });
  return cap(out);
}
function inject(key, subject){
  if(!enabled() || !subject) return "";
  var entries = load(key).entries.filter(function(e){ return !e.retired && e.subject === subject; });
  if(!entries.length) return "";
  var head = "【当前角色认知："+text(subject,60)+"】仅约束该角色视角，不赋予旁人这些知识。怀疑≠定罪，传闻先怀疑；不知道的事不得表现出知道；隐瞒的事不得主动说破。误信只是角色的错误认知，不是真实事实。\n";
  var out = head;
  entries.sort(function(a,b){ return b.importance-a.importance || b.turn-a.turn; }).forEach(function(e){
    var line = LABELS[TAGS.indexOf(e.tag)] + "（"+e.tag+"）" + (e.target ? "对"+e.target+"：" : "：") + e.fact + "\n";
    if(out.length+line.length <= BUDGET) out+=line;
  });
  return out;
}
function parse(raw){
  var v = typeof raw === "string" ? raw : raw && raw.content;
  if(typeof v !== "string") return null;
  try{ var m=v.match(/\{[\s\S]*\}/), o=JSON.parse(m ? m[0] : v);
    if(!o || typeof o !== "object") return null;
    var r=o.retire || o["[retire]"] || [];
    if(!Array.isArray(o.entries) || !Array.isArray(r) || r.some(function(id){return typeof id!=="string";}) || clean(o.entries).length !== o.entries.length) return null;
    return {entries:clean(o.entries),retire:r};
  }catch(_){ return null; }
}
function dialogue(history){ return (history||[]).filter(function(m){return m && !m.ghost && !m.proactive && (m.role==="user" || m.role==="assistant");}); }
async function extract(key,history,cfg,options){
  if(!enabled() || pending[key]) return;
  options=options||{};
  var snapshot=load(key), all=dialogue(history), generation=epoch, token={}, timer;
  if(all.length <= snapshot.cursor) return;
  pending[key]=token;
  var ac=typeof AbortController!=="undefined" ? new AbortController() : null;
  try{
    var c=typeof LLM!=="undefined" ? Object.assign({},cfg||{},LLM.resolve("assist")) : Object.assign({},cfg||{});
    var ms=[{role:"system",content:'你是角色认知抽取器，不续写。subject必须是认知所属角色（不是事实涉及的人）。只从对话证据抽取五标签 knows/suspects/believes/unaware/concealing，concealing必须带target。传闻、指控、未证实背叛只能suspects，不能knows；believes是明确误信；不得用旁白全知推断角色知道。返回JSON {"entries":[{"tag":"suspects","subject":"角色名","fact":"事实","source":"对话证据","importance":1,"target":"隐瞒对象"}],"retire":["旧条目id"]}。新增非重复条目；矛盾或澄清时按id退役旧条目，不修改无关认知。importance为0到3，重大秘密/背叛为3。'},
      {role:"user",content:JSON.stringify({recent:all.slice(snapshot.cursor).map(function(m){return {role:m.role,speaker:m.speaker||"",content:String(m.content||"")};}),current:snapshot.entries.filter(function(e){return !e.retired;}),responder:context().subject,scene:options.scene == null ? snapshot.scene : text(options.scene,500)})}];
    var call=options.complete || function(){return RP_NET.complete(c,ms,0.1,null,{maxTokens:1800,_noContinue:true,tag:"epistemic",signal:ac ? ac.signal : undefined});};
    var raw=await Promise.race([Promise.resolve().then(function(){return call(c,ms);}),new Promise(function(resolve){timer=setTimeout(function(){resolve(null);if(ac) ac.abort();},options.timeoutMs||12000);})]);
    var parsed=parse(raw);
    if(!parsed || !enabled() || generation!==epoch || pending[key]!==token) return;
    var current=load(key);
    if(current.cursor!==snapshot.cursor) return;
    parsed.entries.forEach(function(e){e.turn=all.filter(function(m){return m.role==="user";}).length;});
    current.entries=merge(current.entries,parsed.entries,parsed.retire); current.cursor=all.length;
    current.turn=all.filter(function(m){return m.role==="user";}).length;
    current.scene=options.scene == null ? current.scene : text(options.scene,500); save(key,current);
  }catch(_){}finally{clearTimeout(timer);if(pending[key]===token) delete pending[key];}
}
function context(){
  var c=typeof CHAT!=="undefined" ? CHAT : {}, subject=c.name||"", scene="";
  if(c.mode==="group") return {subject:"",scene:""};
  try{
    scene=JSON.stringify([typeof getSceneText==="function" ? getSceneText() : "",typeof getChapterIdx==="function" ? getChapterIdx() : -1]);
    if(c.mode==="traverse" && typeof RP_TRAVERSE!=="undefined"){
      var trav=RP_TRAVERSE.get(c.travId), state=RP_TRAVERSE.getState(c.travId)||{};
      subject="";
      scene+=JSON.stringify([state.loc,state.date]);
      if(trav && trav.plotrunId && typeof RP_PLOTRUN!=="undefined"){
        var st=RP_PLOTRUN.load(trav.plotrunId);
        if(st){scene+=st.currentNodeId;var actors=(RP_PLOTRUN.actorsOf(st.runId,st.currentNodeId)||[]).filter(function(n){return !(trav.mode==="soul" && n===trav.charName);});if(actors.length===1) subject=actors[0];}
      }
    }
  }catch(_){}
  // 多角色旁白没有唯一回应角色时不注入，绝不泄漏全员认知。
  return {subject:subject,scene:scene};
}
function schedule(key,history,cfg,ctx){
  if(!enabled()) return;
  var s=load(key), turns=dialogue(history).filter(function(m){return m.role==="user";}).length;
  if((s.scene && s.scene!==ctx.scene) || turns-s.turn>=Math.max(1,Number(api.EVERY)||12)) void extract(key,history,cfg,{scene:ctx.scene});
  else if(!s.scene){s.scene=ctx.scene;save(key,s);}
}
function prepare(key,history,cfg){if(!enabled()) return "";var ctx=context();if(!ctx.scene) return "";schedule(key,history,cfg,ctx);return inject(key,ctx.subject);}
function afterReply(key,history,cfg){var ctx=context();if(ctx.scene) schedule(key,history,cfg,ctx);}
function settingsHTML(){return '<div class="field"><label><input type="checkbox" style="width:auto" '+(enabled()?'checked ':'')+'onchange="RP_EPISTEMIC.setEnabled(this.checked)"> 认知图</label><div class="hint">默认开；场景/章节切换或每12轮异步抽取，下一轮约束角色认知。关闭不抽取、不注入。</div></div>';}
function show(){
  var key=typeof chatHistKey==="function" ? chatHistKey() : "", entries=load(key).entries.filter(function(e){return !e.retired;});
  var rows=TAGS.map(function(tag,i){return LABELS[i]+"（"+tag+"）\n"+(entries.filter(function(e){return e.tag===tag;}).map(function(e){return e.subject+"："+e.fact+(e.target?"（对"+e.target+"隐瞒）":"")+" ["+e.source+"]";}).join("\n")||"暂无");}).join("\n\n");
  var html=rows.replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;").replace(/"/g,"&quot;").replace(/\n/g,"<br>");
  if(typeof uiMessage==="function") uiMessage("认知图",html);else if(typeof uiMsg==="function") uiMsg("认知图",rows);
}
api={TAGS:TAGS,EVERY:12,LIMIT:LIMIT,BUDGET:BUDGET,enabled:enabled,setEnabled:setEnabled,clean:clean,load:load,save:save,merge:merge,inject:inject,parse:parse,extract:extract,prepare:prepare,afterReply:afterReply,context:context,schedule:schedule,settingsHTML:settingsHTML,show:show};
return api;
})();
