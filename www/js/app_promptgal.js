/* 浮生 · prompt-gallery 模板库：数据文件按入口点击后才加载，避免进入首屏 startup bundle。 */
"use strict";

var __PROMPT_GALLERY_STATE = null;
var __PROMPT_GALLERY_LOAD = null;

function promptGalleryEsc(value){
  var s = String(value == null ? "" : value);
  if(typeof esc === "function") return esc(s);
  if(typeof escH === "function") return escH(s);
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
    .replace(/\"/g, "&quot;").replace(/'/g, "&#39;");
}

function promptGalleryParsePlaceholders(prompt){
  var out = [], seen = {};
  var re = /\{argument\s+name=(\\?")(.*?)\1\s+default=\1(.*?)\1\s*\}/g, m;
  while((m = re.exec(String(prompt == null ? "" : prompt)))){
    var name = String(m[2] || "").replace(/\\\"/g, '\"').trim();
    var def = String(m[3] || "").replace(/\\\"/g, '\"');
    if(!name || seen[name]) continue;
    seen[name] = true;
    out.push({name:name, default:def});
  }
  return out;
}

function promptGalleryFill(prompt, values){
  var map = values && typeof values === "object" ? values : {};
  return String(prompt == null ? "" : prompt).replace(/\{argument\s+name=(\\?")(.*?)\1\s+default=\1(.*?)\1\s*\}/g, function(all, quote, name, def){
    name = String(name || "").replace(/\\\"/g, '\"').trim();
    def = String(def || "").replace(/\\\"/g, '\"');
    return Object.prototype.hasOwnProperty.call(map, name) ? String(map[name] == null ? "" : map[name]) : def;
  });
}

function promptGalleryLoad(){
  if(Array.isArray(window.__PROMPT_GALLERY_DATA__)) return Promise.resolve(window.__PROMPT_GALLERY_DATA__);
  if(__PROMPT_GALLERY_LOAD) return __PROMPT_GALLERY_LOAD;
  __PROMPT_GALLERY_LOAD = new Promise(function(resolve, reject){
    var script = document.createElement("script");
    script.src = "data/prompt_gallery.js";
    script.async = true;
    script.onload = function(){
      var data = window.__PROMPT_GALLERY_DATA__;
      if(Array.isArray(data)) resolve(data);
      else reject(new Error("模板库数据格式错误"));
    };
    script.onerror = function(){ reject(new Error("模板库数据加载失败")); };
    (document.head || document.documentElement).appendChild(script);
  });
  return __PROMPT_GALLERY_LOAD;
}

function promptGalleryContext(){
  var role = "", scene = "";
  try{
    if(typeof CHAT !== "undefined" && CHAT && CHAT.name){
      var card = (typeof portraitCardFor === "function") ? portraitCardFor(CHAT.runId, CHAT.name) : null;
      var fields = (card && card.fields) || {};
      role = [fields.appearance_feature, fields.visual_identity, fields.physical_marks, fields.voice_dressing]
        .map(function(x){ return String(x == null ? "" : x).trim(); }).filter(Boolean).join("；");
      if(!role) role = String(CHAT.name);
      var history = [];
      if(typeof getHistSafe === "function" && typeof chatHistKey === "function") history = getHistSafe(chatHistKey()) || [];
      var last = null;
      for(var i = history.length - 1; i >= 0; i--){
        if(history[i] && (history[i].scene || history[i].content)){ last = history[i]; break; }
      }
      if(last && last.scene){
        var sc = last.scene;
        scene = [sc.place, sc.period, sc.weatherName, sc.diary].map(function(x){ return String(x == null ? "" : x).trim(); }).filter(Boolean).join("，");
      }
      if(!scene && last && last.content) scene = String(last.content).replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim();
    }
  }catch(e){ console.warn("[fusheng]", e && e.message || e); }
  return {role:role, scene:scene.slice(0, 800)};
}

function promptGalleryAutoValues(placeholders){
  var ctx = promptGalleryContext(), values = {};
  (placeholders || []).forEach(function(p){
    var name = String(p.name || ""), lower = name.toLowerCase(), value = p.default || "";
    if(/character|subject|person|protagonist|main\s+subject|人物|角色|主角/.test(lower)){
      if(ctx.role) value = ctx.role;
    }else if(/scene|setting|location|place|background|environment|地点|场景|背景|环境|空间/.test(lower)){
      if(ctx.scene) value = ctx.scene;
    }
    values[name] = value;
  });
  return values;
}

function promptGalleryCurrent(){
  return __PROMPT_GALLERY_STATE && __PROMPT_GALLERY_STATE.selected;
}

function promptGalleryCategories(items){
  var seen = {}, out = [];
  (items || []).forEach(function(x){
    var c = String(x.category || "");
    if(c && !seen[c]){ seen[c] = true; out.push(c); }
  });
  return out.sort(function(a,b){ return a === "画风图鉴" ? -1 : b === "画风图鉴" ? 1 : a.localeCompare(b, "zh-CN"); });
}

function promptGalleryMatches(item, category, query){
  if(category && category !== "全部" && item.category !== category) return false;
  var q = String(query || "").trim().toLowerCase();
  if(!q) return true;
  return [item.title, item.category, item.subcategory, item.prompt].join(" ").toLowerCase().indexOf(q) >= 0;
}

function promptGalleryFiltered(){
  var s = __PROMPT_GALLERY_STATE;
  return s.all.map(function(item, index){ return {item:item, index:index}; })
    .filter(function(x){ return promptGalleryMatches(x.item, s.category, s.query); });
}

function promptGalleryRenderList(){
  var s = __PROMPT_GALLERY_STATE, rows = promptGalleryFiltered();
  if(!rows.length) return '<div class="empty">没有符合条件的模板</div>';
  var styles = rows.filter(function(x){ return x.item.category === "画风图鉴"; });
  var others = rows.filter(function(x){ return x.item.category !== "画风图鉴"; });
  function group(title, entries){
    if(!entries.length) return "";
    return '<h2 class="sec pg-group-title">' + promptGalleryEsc(title) + ' · ' + entries.length + '</h2>'
      + '<div class="pg-list">' + entries.map(function(x){
        var item = x.item, count = Array.isArray(item.placeholders) ? item.placeholders.length : 0;
        return '<button type="button" class="card pg-item" onclick="promptGalleryOpen(' + x.index + ')">'
          + '<span class="pg-item-title">' + promptGalleryEsc(item.title || "未命名模板") + '</span>'
          + '<span class="meta">' + promptGalleryEsc(item.category) + ' · ' + promptGalleryEsc(item.subcategory)
          + ' · ' + count + ' 个占位符 · ' + promptGalleryEsc(item.ratio || "") + '</span>'
          + '</button>';
      }).join("") + '</div>';
  }
  return group("画风图鉴", styles) + group("提示词模板", others);
}

function promptGalleryRender(){
  var s = __PROMPT_GALLERY_STATE;
  if(!s) return;
  var cats = promptGalleryCategories(s.all);
  var top = '<button class="back" onclick="showSettings()">' + icon("back") + ' 返回设置</button>'
    + '<div class="pg-head"><div class="hint">精选 ' + s.all.length + ' 条模板；点击条目查看完整提示词，可填写占位符后直接生图。</div>'
    + '<div class="field"><label for="pg_category">分类</label><select id="pg_category"><option value="全部">全部</option>'
    + cats.map(function(c){ return '<option value="' + promptGalleryEsc(c) + '"' + (s.category === c ? ' selected' : '') + '>' + promptGalleryEsc(c) + '</option>'; }).join("")
    + '</select></div><div class="field"><label for="pg_query">搜索标题、分类或提示词</label><input id="pg_query" type="search" value="' + promptGalleryEsc(s.query) + '" placeholder="例如：古风、电影封面、角色板"></div></div>';
  if(s.loading){ view.innerHTML = top + '<div class="empty">模板库加载中…</div>'; return; }
  if(s.error){ view.innerHTML = top + '<div class="empty">' + promptGalleryEsc(s.error) + '<br><button class="btn ghost" style="margin-top:10px" onclick="showPromptGallery()">重试</button></div>'; return; }
  if(s.selected){ view.innerHTML = top + promptGalleryDetailHTML(s.selected) + '<div style="height:40px"></div>'; }
  else view.innerHTML = top + promptGalleryRenderList() + '<div style="height:40px"></div>';
  var cat = document.getElementById("pg_category"), query = document.getElementById("pg_query");
  if(cat) cat.onchange = function(){ s.category = cat.value; s.selected = null; promptGalleryRender(); };
  if(query) query.oninput = function(){ s.query = query.value; s.selected = null; promptGalleryRender(); var q = document.getElementById("pg_query"); if(q){ q.focus(); q.setSelectionRange(q.value.length, q.value.length); } };
  document.querySelectorAll("#pg_form input[data-pg-name]").forEach(function(input){
    input.oninput = function(){ s.values[input.getAttribute("data-pg-name")] = input.value; };
  });
}

function promptGalleryDetailHTML(item){
  var s = __PROMPT_GALLERY_STATE;
  var placeholders = Array.isArray(item.placeholders) && item.placeholders.length ? item.placeholders : promptGalleryParsePlaceholders(item.prompt);
  if(!s.values || s.values.__id !== item.id){
    s.values = promptGalleryAutoValues(placeholders);
    s.values.__id = item.id;
  }
  var fields = placeholders.map(function(p){
    var value = Object.prototype.hasOwnProperty.call(s.values, p.name) ? s.values[p.name] : p.default;
    return '<div class="field"><label>' + promptGalleryEsc(p.name) + '</label><input data-pg-name="' + promptGalleryEsc(p.name) + '" value="' + promptGalleryEsc(value) + '" placeholder="' + promptGalleryEsc(p.default || "") + '"></div>';
  }).join("");
  return '<button class="back" onclick="promptGalleryBack()">' + icon("back") + ' 返回模板列表</button>'
    + '<div class="card pg-detail"><div class="name">' + promptGalleryEsc(item.title || "未命名模板") + '</div>'
    + '<div class="meta">' + promptGalleryEsc(item.category) + ' · ' + promptGalleryEsc(item.subcategory) + ' · ' + promptGalleryEsc(item.ratio || "") + '</div>'
    + '<div class="pg-prompt"><pre>' + promptGalleryEsc(item.prompt) + '</pre></div>'
    + (placeholders.length ? '<h3 class="pg-subtitle">填写占位符（' + placeholders.length + '）</h3><div id="pg_form">' + fields + '</div>' : '<div class="hint">这条模板没有可填占位符，可直接复制或生图。</div>')
    + '<div class="btnrow"><button type="button" class="btn ghost" onclick="promptGalleryApplyContext()">用当前角色/场景填充</button><button type="button" class="btn ghost" onclick="promptGalleryCopy()">复制最终 prompt</button><button type="button" class="btn" id="pg_generate" onclick="promptGalleryGenerate()">' + icon("palette") + ' 生成图片</button></div>'
    + '<div id="pg_result"></div></div>';
}

function promptGalleryOpen(index){
  var s = __PROMPT_GALLERY_STATE;
  if(!s || !s.all[index]) return;
  s.selected = s.all[index];
  s.values = null;
  promptGalleryRender();
}

function promptGalleryBack(){
  if(!__PROMPT_GALLERY_STATE) return;
  __PROMPT_GALLERY_STATE.selected = null;
  __PROMPT_GALLERY_STATE.values = null;
  promptGalleryRender();
}

function promptGalleryApplyContext(){
  var item = promptGalleryCurrent();
  if(!item) return;
  var placeholders = Array.isArray(item.placeholders) ? item.placeholders : promptGalleryParsePlaceholders(item.prompt);
  __PROMPT_GALLERY_STATE.values = promptGalleryAutoValues(placeholders);
  __PROMPT_GALLERY_STATE.values.__id = item.id;
  promptGalleryRender();
  if(typeof rpToast === "function") rpToast("已填入当前角色与场景，可继续修改");
}

function promptGalleryFinalPrompt(){
  var item = promptGalleryCurrent();
  if(!item) return "";
  return promptGalleryFill(item.prompt, __PROMPT_GALLERY_STATE.values || {});
}

function promptGalleryCopy(){
  var text = promptGalleryFinalPrompt();
  var done = function(){ if(typeof rpToast === "function") rpToast("prompt 已复制"); };
  try{
    if(navigator.clipboard && navigator.clipboard.writeText){ navigator.clipboard.writeText(text).then(done); return; }
  }catch(e){ /* Clipboard API unavailable; use the DOM fallback below. */ }
  try{
    var ta = document.createElement("textarea"); ta.value = text; ta.style.position = "fixed"; ta.style.opacity = "0";
    document.body.appendChild(ta); ta.select(); document.execCommand("copy"); ta.remove(); done();
  }catch(e){ if(typeof rpToast === "function") rpToast("复制失败，请长按文本复制"); }
}

async function promptGalleryGenerate(){
  var item = promptGalleryCurrent(), result = document.getElementById("pg_result");
  if(!item || !result) return;
  var prompt = promptGalleryFinalPrompt();
  result.innerHTML = '<div class="hint">生成中…（约十几秒）</div>';
  try{
    if(typeof RP_SCENEIMG === "undefined" || !RP_SCENEIMG || typeof RP_SCENEIMG.generate !== "function") throw new Error("生图模块未就绪");
    var cfg = (typeof getCfg === "function") ? getCfg() : {};
    var rpCfg = (typeof getRpCfg === "function") ? getRpCfg() : {};
    var url = await RP_SCENEIMG.generate(cfg, rpCfg, prompt, Date.now() % 1000000);
    var safe = typeof url === "string" && /^(data:image\/|https:\/\/)/i.test(url) ? url : "";
    if(!safe) throw new Error("图片地址不合法");
    result.innerHTML = '<div class="pg-result"><img src="' + promptGalleryEsc(safe) + '" alt="模板生成结果"></div>';
  }catch(e){ result.innerHTML = '<div class="hint warn">生成失败：' + promptGalleryEsc(e && e.message || e) + '</div>'; }
}

function showPromptGallery(){
  var token = {};
  __PROMPT_GALLERY_STATE = {all:[], category:"全部", query:"", selected:null, values:null, loading:true, error:"", token:token};
  __backAction = function(){ showSettings(); };
  document.body.classList.remove("chatmode", "immersive");
  titleEl.textContent = "🧩 提示词模板";
  subEl.textContent = "精选模板 · 填空生图";
  promptGalleryRender();
  promptGalleryLoad().then(function(data){
    if(!__PROMPT_GALLERY_STATE || __PROMPT_GALLERY_STATE.token !== token) return;
    __PROMPT_GALLERY_STATE.all = data.filter(function(x){ return x && typeof x.prompt === "string"; });
    __PROMPT_GALLERY_STATE.loading = false;
    promptGalleryRender();
  }).catch(function(e){
    if(!__PROMPT_GALLERY_STATE || __PROMPT_GALLERY_STATE.token !== token) return;
    __PROMPT_GALLERY_STATE.loading = false;
    __PROMPT_GALLERY_STATE.error = e && e.message || "模板库加载失败";
    promptGalleryRender();
  });
}

window.showPromptGallery = showPromptGallery;
window.promptGalleryOpen = promptGalleryOpen;
window.promptGalleryBack = promptGalleryBack;
window.promptGalleryApplyContext = promptGalleryApplyContext;
window.promptGalleryCopy = promptGalleryCopy;
window.promptGalleryGenerate = promptGalleryGenerate;
window.promptGalleryParsePlaceholders = promptGalleryParsePlaceholders;
window.promptGalleryFill = promptGalleryFill;
