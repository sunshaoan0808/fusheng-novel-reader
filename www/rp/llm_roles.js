/* 多连接 LLM 配置层 (2026-11-28): 连接 (name/base/key/模型列表) 与模型用途分离。
 * 用途四种: chat 对话 / distill 小说整理 / image 生图 / tts 朗读。
 * 每个用途可选择 {连接, 模型}; 未选择时各消费方沿用旧配置 (全局 nd_api_cfg_v1、
 * 小说整理 nd_distill_llm、生图 imgBase/imgKey、TTS ttsModel), 行为不变。
 * 首次加载自动把旧配置迁移成连接与选择 (旧键保留不删, 可回滚)。 */
var LLM_ROLES = (function(){
"use strict";
function __hdr(base){ return (typeof window !== "undefined" && typeof window.__apiHdr === "function") ? window.__apiHdr(base) : {}; }
function __fetch(url, opts){ return (typeof window !== "undefined" && typeof window.__apiFetch === "function") ? window.__apiFetch(url, opts) : fetch(url, opts); }



var PKEY = "nd_llm_providers_v1";
var RKEY = "nd_llm_roles_v1";
var ROLES = ["chat", "distill", "image", "tts", "assist", "assistBackup", "summary", "director", "ppa", "heartbeat", "diag"];
var ROLE_NAMES = {chat: "对话", distill: "小说整理", image: "生图", tts: "朗读", assist:"小助手", assistBackup:"小助手备用", summary:"记忆摘要", director:"导演", ppa:"剧情推进", heartbeat:"心跳", diag:"诊断"};

function lsGet(k){ try{ return localStorage.getItem(k); }catch(e){ return null; } }
function lsRead(k){ try{ return {ok:true, value:localStorage.getItem(k)}; }catch(e){ return {ok:false, error:e}; } }
function lsSet(k, v){ try{ localStorage.setItem(k, v); return true; }catch(e){ console.warn('[fusheng]', e && e.message || e); return false; } }
function parse(k, dft){ try{ var v = JSON.parse(lsGet(k) || "null"); return v == null ? dft : v; }catch(e){ return dft; } }
function parseRaw(raw, dft){ try{ var v = JSON.parse(raw == null ? "null" : raw); return v == null ? dft : v; }catch(e){ return dft; } }
function strictJson(k, dft){
  var r = lsRead(k); if(!r.ok) return r;
  if(r.value == null) return {ok:true, value:dft};
  try{ var v = JSON.parse(r.value); return {ok:true, value:v == null ? dft : v}; }
  catch(e){ return {ok:false, error:e}; }
}

function getProviders(){ var a = parse(PKEY, null); return Array.isArray(a) ? a : []; }
function saveProviders(a){ return lsSet(PKEY, JSON.stringify(a || [])); }
function getRoles(){
  var r = parse(RKEY, null);
  if(!r || typeof r !== "object") r = {};
  ROLES.forEach(function(k){ if(!(k in r)) r[k] = null; });
  return r;
}
function saveRoles(r){ return lsSet(RKEY, JSON.stringify(r)); }
function providerById(id){
  var a = getProviders();
  for(var i = 0; i < a.length; i++) if(a[i].id === id) return a[i];
  return null;
}

var seq = 0;
function newId(){ return "p" + Date.now().toString(36) + (seq++).toString(36); }

function addProvider(p){
  var a = getProviders();
  var base = String((p && p.base) || "").trim(), key = String((p && p.key) || "");
  for(var i = 0; i < a.length; i++){
    if(a[i].base === base && a[i].key === key && base) return a[i].id; /* 同址同 Key 去重 */
  }
  var item = {id: newId(), name: String((p && p.name) || "未命名连接").trim() || "未命名连接",
    base: base, key: key, keyBase: key ? base : "", models: (p && Array.isArray(p.models)) ? p.models.slice() : []};
  a.push(item); saveProviders(a);
  return item.id;
}
function updateProvider(id, patch){
  var a = getProviders();
  for(var i = 0; i < a.length; i++){
    if(a[i].id !== id) continue;
    if(patch.name != null) a[i].name = String(patch.name).trim() || a[i].name;
    if(patch.base != null) a[i].base = String(patch.base).trim();
    if(patch.key != null && patch.key !== ""){ a[i].key = String(patch.key); a[i].keyBase = a[i].base; } /* 空 = 不修改 */
    /* T-3: 地址变了但没重填 Key => 旧 Key 不属于新地址，清空 */
    else if(patch.base != null && a[i].key && a[i].keyBase && String(a[i].keyBase).trim().replace(/\/+$/, "") !== String(a[i].base).trim().replace(/\/+$/, "")){
      a[i].key = ""; a[i].keyBase = "";
    }
    if(Array.isArray(patch.models)) a[i].models = patch.models.slice();
    saveProviders(a); return true;
  }
  return false;
}
function removeProvider(id){
  saveProviders(getProviders().filter(function(p){ return p.id !== id; }));
  var r = getRoles(), changed = false;
  ROLES.forEach(function(k){ if(r[k] && r[k].pid === id){ r[k] = null; changed = true; } });
  if(changed) saveRoles(r);
}
/* 写回选择并回读确认 (U7)：所有镜像键先严格读取，再逐键确认写入；
 * 任一读/写失败都不基于空对象覆盖旧配置，也不返回假 true。 */
function setRole(role, pid, model){
  if(ROLES.indexOf(role) < 0) return false;
  var modelName = String(model || "").trim(), roleRaw = lsRead(RKEY);
  if(!roleRaw.ok) return false;
  var r = roleRaw.value == null ? {} : parseRaw(roleRaw.value, null);
  if(!r || typeof r !== "object" || Array.isArray(r)) return false;
  ROLES.forEach(function(k){ if(!(k in r)) r[k] = null; });
  r[role] = pid ? {pid: pid, model: modelName} : null;
  var changes = [{key:RKEY, old:roleRaw.value, value:JSON.stringify(r)}];
  function addJsonMirror(key, field, value){
    var raw = lsRead(key); if(!raw.ok) return false;
    var obj = raw.value == null ? {} : parseRaw(raw.value, null);
    if(!obj || typeof obj !== "object" || Array.isArray(obj)) return false;
    obj[field] = value;
    changes.push({key:key, old:raw.value, value:JSON.stringify(obj)});
    return true;
  }
  if(role === "chat"){
    var cp = providerById(pid);
    if(cp && !addJsonMirror("nd_api_cfg_v1", "__chat_role_unused__", "")) return false;
    if(cp){
      var chatChange = changes.pop(), chatObj = parseRaw(chatChange.value, null);
      if(!chatObj || typeof chatObj !== "object" || Array.isArray(chatObj)) return false;
      chatObj.base = cp.base; chatObj.key = cp.key; chatObj.model = modelName;
      changes.push({key:chatChange.key, old:chatChange.old, value:JSON.stringify(chatObj)});
    }
  }
  var map={assist:["nd_api_cfg_v1","asstModel"],assistBackup:["nd_api_cfg_v1","asstBackup"],summary:["nd_rp_cfg_v1","summaryModel"],director:["nd_rp_cfg_v1","directorModel"],ppa:["nd_rp_cfg_v1","ppaModel"],heartbeat:["nd_hb_cfg","model"]};
  if(map[role]){
    var dest=map[role];
    /* 同一目标键若已被 chat 镜像加入，基于刚准备的新对象继续修改。 */
    var existing = null;
    for(var ci=0; ci<changes.length; ci++) if(changes[ci].key === dest[0]) existing = changes[ci];
    if(existing){
      var next = parseRaw(existing.value, null); if(!next || typeof next !== "object" || Array.isArray(next)) return false;
      next[dest[1]] = pid ? modelName : ""; existing.value = JSON.stringify(next);
    }else if(!addJsonMirror(dest[0], dest[1], pid ? modelName : "")) return false;
  }
  if(role === "diag"){
    var diag = lsRead("nd_ailog_model"); if(!diag.ok) return false;
    changes.push({key:"nd_ailog_model", old:diag.value, value:pid ? modelName : ""});
  }
  function restore(c){ try{ if(c.old == null) localStorage.removeItem(c.key); else localStorage.setItem(c.key, c.old); }catch(e){} }
  for(var i=0; i<changes.length; i++){
    var c = changes[i];
    if(!lsSet(c.key, c.value)){
      for(var j=i; j>=0; j--) restore(changes[j]);
      return false;
    }
    var check = lsRead(c.key);
    if(!check.ok || check.value !== c.value){
      for(var k=i; k>=0; k--) restore(changes[k]);
      return false;
    }
  }
  return true;
}

/* 解析某用途的有效配置: 选择优先; 无选择或连接缺失/无 Key 返回 null, 消费方走旧逻辑 */
function resolve(role){
  var r = getRoles()[role];
  if(!r || !r.pid) return null;
  var p = providerById(r.pid);
  if(!p || !p.base || !p.key) return null;
  /* T-3: 厂家记录的 Key 若仍绑定旧地址，不随新 base 发出 */
  if(p.keyBase && String(p.keyBase).trim().replace(/\/+$/, "") !== String(p.base).trim().replace(/\/+$/, "")) return null;
  return {base: p.base, key: p.key, keyBase: p.keyBase || p.base, model: r.model || "", provider: p.name, pid: p.id, source: "role"};
}

/* 拉取连接模型列表 (OpenAI 兼容 GET /models), 成功后存入连接记录 */
async function fetchModels(id){
  var p = providerById(id);
  if(!p) throw new Error("连接不存在");
  if(!p.base || !p.key) throw new Error("先填好接口地址与 Key");
  var resp = await __fetch(p.base.replace(/\/$/, "") + "/models",
    {headers: Object.assign({"Authorization": "Bearer " + p.key}, __hdr(p.base))});
  if(!resp.ok){
    var eb = ""; try{ eb = await resp.text(); }catch(_){ console.warn('[fusheng]', _ && _.message || _); }
    throw new Error("HTTP " + resp.status + (eb ? ": " + String(eb).replace(/\s+/g, " ").slice(0, 140) : ""));
  }
  var d = await resp.json();
  var models = ((d && d.data) || []).map(function(m){ return m && m.id; }).filter(Boolean);
  if(!models.length) throw new Error("接口未返回模型列表");
  updateProvider(id, {models: models});
  return models;
}

/* 旧配置迁移: 只在连接表不存在时执行一次; 旧键一律保留 */
function ensureMigrated(){
  /* 读取失败与键不存在必须区分；失败时禁止先落空表覆盖用户连接。 */
  var first = lsRead(PKEY);
  if(!first.ok) return false;
  if(first.value !== null) return true;
  var keys = ["nd_api_cfg_v1", "nd_models", "nd_api_profiles", "nd_distill_llm"], raw = {};
  for(var i = 0; i < keys.length; i++){
    var rr = lsRead(keys[i]); if(!rr.ok) return false;
    raw[keys[i]] = rr.value;
  }
  var main = parseRaw(raw.nd_api_cfg_v1, {}), modelCache = parseRaw(raw.nd_models, []);
  var profiles = parseRaw(raw.nd_api_profiles, []), d = parseRaw(raw.nd_distill_llm, {});
  if(!main || typeof main !== "object" || Array.isArray(main) || !Array.isArray(modelCache)
    || !Array.isArray(profiles) || !d || typeof d !== "object" || Array.isArray(d)) return false;
  var providers = [], roles = {chat: null, distill: null, image: null, tts: null};
  /* 先落空表只作为并发闸，但两个初始写入都必须成功。 */
  if(!saveProviders(providers) || !saveRoles(roles)) return false;
  function add(base, key, name, models){
    if(!base && !key) return null;
    return addProvider({base: base || "", key: key || "", name: name, models: models || []});
  }
  var pidMain = add(main.base, main.key, "主接口", modelCache);
  if(pidMain && main.model) roles.chat = {pid: pidMain, model: main.model};
  profiles.forEach(function(p){
    if(p && (p.base || p.key)) add(p.base, p.key, p.name || "聊天配置档");
  });
  if(d.baseUrl || d.key){
    var pidD = add(d.baseUrl, d.key, "小说整理接口");
    if(pidD && d.model) roles.distill = {pid: pidD, model: d.model};
  }else if(d.model && pidMain){
    roles.distill = {pid: pidMain, model: d.model};
  }
  if(main.imgBase || main.imgKey){
    var pidI = add(main.imgBase || main.base, main.imgBase ? (main.imgKey || "") : (main.key || ""), "生图接口");
    if(pidI && main.imgModel) roles.image = {pid: pidI, model: main.imgModel};
  }else if(main.imgModel && pidMain){
    roles.image = {pid: pidMain, model: main.imgModel};
  }
  if(main.ttsModel && pidMain) roles.tts = {pid: pidMain, model: main.ttsModel};
  return saveRoles(roles);
}
function migrateAuxModels(){
  var main=parse("nd_api_cfg_v1",{}), rp=parse("nd_rp_cfg_v1",{}), roles=getRoles();
  var pid=roles.chat && roles.chat.pid;
  if(!pid && main.base) pid=addProvider({base:main.base,key:main.key,name:"对话连接"});
  if(!pid) return;
  var models={assist:main.asstModel,assistBackup:main.asstBackup,summary:rp.summaryModel,director:rp.directorModel,ppa:rp.ppaModel,heartbeat:parse("nd_hb_cfg",{}).model,diag:lsGet("nd_ailog_model")};
  Object.keys(models).forEach(function(role){ if(!roles[role] && models[role]) setRole(role,pid,models[role]); });
}
/* 生图默认种子 (2026-12-14 打包带默认): 构建树注入 window.__IMG_SEED__ 时,
 * 首次启动把种子注册成连接并指派 image 用途 (已有指派不覆盖), 写一次性标记;
 * 用户之后改掉/删掉不再被覆盖回默认。仓库版种子为 null: 不做事、不写标记,
 * 这样覆盖安装带种子的包时仍能生效。 */
function seedImageDefault(){
  if(lsGet("nd_img_seed_v1")) return;
  var s = (typeof window !== "undefined" && window.__IMG_SEED__) || null;
  if(!s || !s.base || !s.key || !s.model) return;
  var pid = addProvider({name: s.name || "生图默认", base: s.base, key: s.key, models: [s.model]});
  if(pid && !getRoles().image) setRole("image", pid, s.model);
  lsSet("nd_img_seed_v1", "1");
}
try{
  var __rolesMigrationReady = ensureMigrated();
  if(__rolesMigrationReady){ migrateAuxModels(); seedImageDefault(); }
}catch(e){ console.warn('[fusheng]', e && e.message || e); }

return {
  ROLES: ROLES, ROLE_NAMES: ROLE_NAMES,
  getProviders: getProviders, getRoles: getRoles, providerById: providerById,
  addProvider: addProvider, updateProvider: updateProvider, removeProvider: removeProvider,
  setRole: setRole, resolve: resolve, fetchModels: fetchModels, ensureMigrated: ensureMigrated
};
})();

/* 设置页 UI: 连接管理 + 模型用途。挂载点为设置页的 #llm_roles_box。 */
var LLM_ROLES_UI = (function(){
"use strict";
/* 收敛到 escutil.js 的 escH()；独立加载（测试 vm）无 escH 时回退同款实现 */
var escHtml = (typeof escH === "function") ? escH : function(s){
  return String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;")
    .replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
};
var editingId = null;

function roleRow(role){
  var roles = LLM_ROLES.getRoles(), providers = LLM_ROLES.getProviders();
  var cur = roles[role];
  var pid = cur ? cur.pid : "";
  var prov = pid ? LLM_ROLES.providerById(pid) : null;
  var models = prov ? (prov.models || []) : [];
  var modelOpts = models.map(function(m){
    return '<option value="' + escHtml(m) + '"' + (cur && cur.model === m ? " selected" : "") + '>' + escHtml(m) + '</option>';
  }).join("");
  var follow = typeof LLM !== "undefined" ? LLM.resolve("chat").model : "";
  var provOpts = '<option value="">跟随对话：' + escHtml(follow || "未设置") + '</option>' + providers.map(function(p){
    return '<option value="' + escHtml(p.id) + '"' + (p.id === pid ? " selected" : "") + '>' + escHtml(p.name) + '</option>';
  }).join("");
  return '<div class="field"><label>' + LLM_ROLES.ROLE_NAMES[role] + '</label>'
    + '<div class="modelrow"><select id="lr_p_' + role + '" onchange="LLM_ROLES_UI.roleProvider(\'' + role + '\')">' + provOpts + '</select>'
    + '<select id="lr_m_' + role + '" onchange="LLM_ROLES_UI.roleApply(\'' + role + '\',true)">' + modelOpts + '</select></div>'
    + '<input id="lr_mc_' + role + '" placeholder="或手动输入模型名" value="' + escHtml(cur && models.indexOf(cur.model) < 0 ? cur.model : "") + '" style="margin-top:6px" onchange="LLM_ROLES_UI.roleApply(\'' + role + '\')">'
    + '</div>';
}

function providerRow(p){
  var usedBy = [];
  var roles = LLM_ROLES.getRoles();
  LLM_ROLES.ROLES.forEach(function(k){ if(roles[k] && roles[k].pid === p.id) usedBy.push(LLM_ROLES.ROLE_NAMES[k]); });
  var actionId = escHtml(JSON.stringify(String(p.id))).replace(/'/g, "&#39;");
  return '<div style="padding:8px 0;border-bottom:1px solid var(--line)">'
    + '<b>' + escHtml(p.name) + '</b> <span style="color:var(--ink-dim);font-size:12px">' + escHtml(p.base || "(未填地址)") + '</span>'
    + '<div style="font-size:12px;color:var(--ink-dim);margin-top:2px">Key ' + (p.key ? "已保存" : "未填")
    + ' · 模型 ' + ((p.models || []).length) + ' 个'
    + (usedBy.length ? ' · 用于：' + escHtml(usedBy.join("、")) : "") + '</div>'
    + '<div class="btnrow" style="margin-top:6px">'
    + '<button class="btn ghost" onclick="LLM_ROLES_UI.edit(' + actionId + ')">编辑</button>'
    + '<button class="btn ghost" onclick="LLM_ROLES_UI.fetchModels(' + actionId + ')">拉取模型列表</button>'
    + '<button class="btn ghost" onclick="LLM_ROLES_UI.remove(' + actionId + ')">删除</button>'
    + '</div></div>';
}

function html(){
  var providers = LLM_ROLES.getProviders();
  var ep = editingId ? LLM_ROLES.providerById(editingId) : null;
  var s = '<h3>模型连接 · 模型用途</h3>'
    + '<div class="kv">连接只需填写地址和 Key。其他用途默认跟随对话，也可选择自己的连接和模型。</div>'
    + '<div style="margin-top:10px;font-weight:600">模型用途</div>'
    + roleRow("chat") + '<details open><summary>其他用途</summary>' + LLM_ROLES.ROLES.filter(function(r){ return r !== "chat"; }).map(roleRow).join("") + '</details>'
    + '<div style="margin-top:12px;font-weight:600">连接列表</div>'
    + (providers.length ? providers.map(providerRow).join("") : '<div class="kv">还没有连接，用下方表单添加第一个。</div>')
    + '<div style="margin-top:12px;font-weight:600">' + (ep ? "编辑连接" : "添加连接") + '</div>'
    + '<div class="field"><label>连接名</label><input id="lr_name" placeholder="如：zen 网关 / OpenAI / 硅基流动" value="' + escHtml(ep ? ep.name : "") + '"></div>'
    + '<div class="field"><label>API 地址</label><input id="lr_base" placeholder="https://…/v1" value="' + escHtml(ep ? ep.base : "") + '"></div>'
    + '<div class="field"><label>API Key</label><input id="lr_key" type="password" placeholder="' + (ep && ep.key ? "已保存（留空 = 不修改）" : "sk-…") + '" value=""></div>'
    + '<div class="btnrow"><button class="btn" onclick="LLM_ROLES_UI.saveProvider()">' + (ep ? "保存修改" : "添加连接") + '</button>'
    + (ep ? '<button class="btn ghost" onclick="LLM_ROLES_UI.edit(null)">取消编辑</button>' : "") + '</div>'
    + '<div id="lr_msg" style="margin-top:6px"></div>';
  return s;
}
function mount(box){ if(box) box.innerHTML = html(); }
function refresh(){ var box = document.getElementById("llm_roles_box"); if(box) mount(box); }
function msg(t){ var m = document.getElementById("lr_msg"); if(m) m.innerHTML = '<span style="font-size:12px;color:var(--ink-dim)">' + escHtml(t) + '</span>'; }

return {
  mount: mount, refresh: refresh,
  edit: function(id){ editingId = id; refresh(); },
  saveProvider: function(){
    var name = document.getElementById("lr_name").value.trim();
    var base = document.getElementById("lr_base").value.trim();
    var key = document.getElementById("lr_key").value;
    if(!name){ msg("先给连接起个名"); return; }
    if(!base){ msg("先填 API 地址"); return; }
    if(editingId){ LLM_ROLES.updateProvider(editingId, {name: name, base: base, key: key}); editingId = null; msg("已保存"); }
    else{
      if(!key){ msg("新连接需要填 Key"); return; }
      LLM_ROLES.addProvider({name: name, base: base, key: key}); msg("已添加");
    }
    refresh();
  },
  remove: async function(id){
    var p = LLM_ROLES.providerById(id);
    /* P1-3: 原生 confirm 残留改走仓内 uiConfirm（异步，确认才删、取消不删） */
    if(typeof window.uiConfirm !== "function") return;
    var ok = await window.uiConfirm("删除连接",
      "删除连接「" + escHtml(p ? p.name : "") + "」？指向它的模型用途会一并清空（回退旧配置）。", "删除");
    if(!ok) return;
    if(editingId === id) editingId = null;
    LLM_ROLES.removeProvider(id); refresh();
  },
  fetchModels: async function(id){
    msg("拉取中…");
    try{
      var models = await LLM_ROLES.fetchModels(id);
      msg("已拉取 " + models.length + " 个模型，可在上方模型用途里选");
      refresh();
    }catch(e){ msg("拉取失败：" + e.message); }
  },
  roleProvider: function(role){
    var pid = document.getElementById("lr_p_" + role).value;
    var cur = LLM_ROLES.getRoles()[role];
    var model = "";
    if(pid){
      if(cur && cur.pid === pid) model = cur.model;
      else { var prov = LLM_ROLES.providerById(pid); model = (prov && prov.models && prov.models[0]) || ""; }
    }
    LLM_ROLES.setRole(role, pid || null, model);
    refresh();
  },
  roleApply: function(role, fromSelect){
    if(fromSelect) document.getElementById("lr_mc_" + role).value = "";
    var pid = document.getElementById("lr_p_" + role).value;
    var custom = document.getElementById("lr_mc_" + role).value.trim();
    var sel = document.getElementById("lr_m_" + role).value;
    var ok = LLM_ROLES.setRole(role, pid || null, custom || sel || "");
    if(!ok){ msg("保存失败，请重试"); refresh(); return false; }
    msg(LLM_ROLES.ROLE_NAMES[role] + " 已选择");
    refresh();
    return true;
  }
};
})();
