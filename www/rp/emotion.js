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
var TAG_COLORS = {
  knows: "var(--gold)",
  suspects: "var(--gold-deep)",
  believes: "#8b5cf6",
  unaware: "var(--muted)",
  concealing: "#ef4444"
};
var LIMIT = 40, BUDGET = 600, pending = Object.create(null), epoch = 0;
var api;
var __graphView = "list"; // "list" | "graph"
var esc = (typeof escH === "function") ? escH : function(v){ return String(v == null ? "" : v).replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;").replace(/"/g,"&quot;"); };
function shortFact(fact, max){
  var t = String(fact || "").replace(/[\r\n]/g, " ").trim();
  return t.length > max ? t.slice(0, max) + "…" : t;
}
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
  var subject=currentSubject();
  var html=viewBar()+listHTML(entries)+graphHTML(entries,subject);
  if(typeof uiMessage==="function") uiMessage("认知图",html);else if(typeof uiMsg==="function") uiMsg("认知图",plainText(entries));
}
/* 只读静态图：中心=当前角色，外圈按五标签分簇着色，concealing 红边指向 target。
 * 纯 SVG，不写回任何状态；节点自带 data-*，点击只把来源显示在 #epiSrc。 */
function currentSubject(){
  var c=context();
  return c.subject || ((typeof CHAT!=="undefined" && CHAT.name) || "当前角色");
}
function tabStyle(on){ return on ? ' style="border-color:var(--gold);color:var(--gold)"' : ''; }
function viewBar(){
  return '<div style="display:flex;gap:8px;margin:0 0 10px">'
    + '<button class="btn ghost" id="epiTabList"'+tabStyle(__graphView==="list")+' onclick="RP_EPISTEMIC.switchView(\'list\')">列表</button>'
    + '<button class="btn ghost" id="epiTabGraph"'+tabStyle(__graphView==="graph")+' onclick="RP_EPISTEMIC.switchView(\'graph\')">关系图</button>'
    + '</div>';
}
function listRows(entries){
  return TAGS.map(function(tag,i){return LABELS[i]+"（"+tag+"）\n"+(entries.filter(function(e){return e.tag===tag;}).map(function(e){return e.subject+"："+e.fact+(e.target?"（对"+e.target+"隐瞒）":"")+" ["+e.source+"]";}).join("\n")||"暂无");}).join("\n\n");
}
function plainText(entries){ return listRows(entries); }
function listHTML(entries){
  var rows=plainText(entries);
  var html=rows.replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;").replace(/"/g,"&quot;").replace(/\n/g,"<br>");
  return '<div id="epiList"'+(__graphView==="graph"?' style="display:none"':'')+'>'+html+'</div>';
}
function graphHTML(entries,subject){
  var W=320,H=320,C=160;
  var mine=(entries||[]).filter(function(e){ return e.subject===subject; });
  var items=[], byId={};
  TAGS.forEach(function(tag,i){
    var arr=mine.filter(function(e){ return e.tag===tag; });
    var base=-Math.PI/2+i*2*Math.PI/TAGS.length;
    var spread=arr.length>1 ? Math.min(0.9, 0.16*arr.length) : 0;
    arr.forEach(function(e,j){
      var a=base+(arr.length>1 ? -spread/2+spread*j/(arr.length-1) : 0);
      var r=88+(j%2)*14;
      var it={e:e,tag:tag,idx:i,angle:a,x:C+Math.cos(a)*r,y:C+Math.sin(a)*r};
      items.push(it); byId[e.id]=it;
    });
  });
  var targets=[], tmap={};
  items.forEach(function(it){
    if(it.tag!=="concealing" || !it.e.target) return;
    if(it.e.target===subject) return;
    if(!tmap[it.e.target]){ tmap[it.e.target]={name:it.e.target,angle:it.angle,x:0,y:0}; targets.push(tmap[it.e.target]); }
  });
  targets.forEach(function(t){ t.x=C+Math.cos(t.angle)*124; t.y=C+Math.sin(t.angle)*124; });
  var out='<div id="epiGraph"'+(__graphView==="list"?' style="display:none"':'')+'>'
    + '<svg viewBox="0 0 320 320" width="100%" role="img" aria-label="认知关系图：中心当前角色，外圈按五标签分簇">'
    + '<defs><marker id="epiArrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto"><path d="M0,0 L10,5 L0,10 z" fill="#ef4444"/></marker></defs>';
  TAGS.forEach(function(tag,i){
    var a=-Math.PI/2+i*2*Math.PI/TAGS.length, lx=C+Math.cos(a)*146, ly=C+Math.sin(a)*146;
    out+='<text x="'+lx.toFixed(1)+'" y="'+ly.toFixed(1)+'" fill="'+tagColor(tag)+'" font-size="10" text-anchor="middle">'+LABELS[i]+'</text>';
  });
  items.forEach(function(it){
    out+='<line x1="'+C+'" y1="'+C+'" x2="'+it.x.toFixed(1)+'" y2="'+it.y.toFixed(1)+'" stroke="var(--line)" stroke-width="0.6" opacity="0.55"/>';
  });
  items.forEach(function(it){
    if(it.tag!=="concealing" || !it.e.target) return;
    var tx=C,ty=C;
    if(it.e.target!==subject && tmap[it.e.target]){ tx=tmap[it.e.target].x; ty=tmap[it.e.target].y; }
    var dx=tx-it.x, dy=ty-it.y, len=Math.sqrt(dx*dx+dy*dy)||1, ux=dx/len, uy=dy/len;
    var sx=it.x+ux*9, sy=it.y+uy*9, ex=tx-ux*13, ey=ty-uy*13;
    out+='<line x1="'+sx.toFixed(1)+'" y1="'+sy.toFixed(1)+'" x2="'+ex.toFixed(1)+'" y2="'+ey.toFixed(1)+'" stroke="#ef4444" stroke-width="1.4" marker-end="url(#epiArrow)"/>';
  });
  targets.forEach(function(t){
    out+='<g class="epi-target"><title>'+esc("隐瞒对象："+t.name)+'</title>'
      + '<circle cx="'+t.x.toFixed(1)+'" cy="'+t.y.toFixed(1)+'" r="10" fill="none" stroke="#ef4444" stroke-width="1.2" stroke-dasharray="3 3"/>'
      + '<text x="'+t.x.toFixed(1)+'" y="'+(t.y+20).toFixed(1)+'" fill="#ef4444" font-size="8" text-anchor="middle">对'+esc(shortFact(t.name,4))+'</text></g>';
  });
  items.forEach(function(it){
    var e=it.e;
    out+='<g class="epi-node" role="button" tabindex="0" style="cursor:pointer"'
      + ' data-tag="'+esc(it.tag)+'" data-subject="'+esc(e.subject)+'" data-fact="'+esc(e.fact)+'"'
      + ' data-source="'+esc(e.source||"")+'" data-target="'+esc(e.target||"")+'"'
      + ' onclick="RP_EPISTEMIC.nodeSource(this)" onkeydown="if(event.key===&quot;Enter&quot;||event.key===&quot; &quot;){event.preventDefault();RP_EPISTEMIC.nodeSource(this);}">'
      + '<title>'+esc(LABELS[it.idx]+"："+e.fact+"（来源："+(e.source||"未记录")+"）")+'</title>'
      + '<circle cx="'+it.x.toFixed(1)+'" cy="'+it.y.toFixed(1)+'" r="14" fill="transparent"/>'
      + '<circle cx="'+it.x.toFixed(1)+'" cy="'+it.y.toFixed(1)+'" r="8" fill="'+tagColor(it.tag)+'" stroke="var(--card)" stroke-width="2"/>'
      + '</g>';
    if(items.length<=16) out+='<text x="'+it.x.toFixed(1)+'" y="'+(it.y+19).toFixed(1)+'" fill="var(--muted)" font-size="7" text-anchor="middle">'+esc(shortFact(e.fact,5))+'</text>';
  });
  out+='<circle cx="'+C+'" cy="'+C+'" r="24" fill="var(--gold-soft)" stroke="var(--gold-deep)" stroke-width="1.5"/>'
    + '<text x="'+C+'" y="'+(C+4)+'" fill="var(--on-gold)" font-size="10" text-anchor="middle">'+esc(shortFact(subject,6))+'</text>'
    + '<text x="'+C+'" y="'+(C+38)+'" fill="var(--muted)" font-size="8" text-anchor="middle">当前角色</text>';
  if(!mine.length) out+='<text x="'+C+'" y="'+(H-24)+'" fill="var(--muted)" font-size="9" text-anchor="middle">当前角色暂无认知记录</text>';
  out+='</svg>'
    + '<div style="display:flex;flex-wrap:wrap;gap:8px;justify-content:center;margin:6px 0 8px">'
    + TAGS.map(function(tag,i){return '<span style="font-size:11px;color:var(--muted)"><i style="display:inline-block;width:8px;height:8px;border-radius:50%;background:'+tagColor(tag)+';margin-right:4px"></i>'+LABELS[i]+'</span>';}).join("")
    + '</div>'
    + '<div id="epiSrc" style="min-height:36px;padding:8px 10px;border:1px solid var(--line);border-radius:8px;color:var(--ink-dim);font-size:12px;white-space:pre-wrap;overflow-wrap:anywhere">点击图中节点查看来源</div>'
    + '</div>';
  return out;
}
function tagColor(tag){ return TAG_COLORS[tag] || "var(--muted)"; }
function sourceLine(e){
  e=e||{};
  var idx=TAGS.indexOf(e.tag), label=idx>=0 ? LABELS[idx] : text(e.tag,20);
  var out=label+"｜"+text(e.subject,60)+"："+text(e.fact,180);
  if(e.tag==="concealing" && e.target) out+="（对"+text(e.target,60)+"隐瞒）";
  return out+"\n来源："+(text(e.source,120)||"未记录");
}
function nodeSource(el){
  var get=function(n){ return el && typeof el.getAttribute==="function" ? (el.getAttribute(n)||"") : ""; };
  var line=sourceLine({tag:get("data-tag"),subject:get("data-subject"),fact:get("data-fact"),source:get("data-source"),target:get("data-target")});
  try{ if(typeof document!=="undefined" && document.getElementById){ var box=document.getElementById("epiSrc"); if(box) box.textContent=line; } }catch(_){}
  return line;
}
function switchView(v){
  if(v!=="list" && v!=="graph") return __graphView;
  __graphView=v;
  try{
    if(typeof document==="undefined" || !document.getElementById) return v;
    var l=document.getElementById("epiList"), g=document.getElementById("epiGraph");
    if(l) l.style.display = v==="list" ? "" : "none";
    if(g) g.style.display = v==="graph" ? "" : "none";
    var bl=document.getElementById("epiTabList"), bg=document.getElementById("epiTabGraph");
    if(bl) bl.style.cssText = v==="list" ? "border-color:var(--gold);color:var(--gold)" : "";
    if(bg) bg.style.cssText = v==="graph" ? "border-color:var(--gold);color:var(--gold)" : "";
  }catch(_){}
  return v;
}
api={TAGS:TAGS,EVERY:12,LIMIT:LIMIT,BUDGET:BUDGET,TAG_COLORS:TAG_COLORS,enabled:enabled,setEnabled:setEnabled,clean:clean,load:load,save:save,merge:merge,inject:inject,parse:parse,extract:extract,prepare:prepare,afterReply:afterReply,context:context,schedule:schedule,settingsHTML:settingsHTML,show:show,switchView:switchView,nodeSource:nodeSource,sourceLine:sourceLine,graphHTML:graphHTML,listHTML:listHTML};
return api;
})();
