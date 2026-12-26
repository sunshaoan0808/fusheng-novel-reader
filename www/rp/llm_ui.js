/* 设置页「模型」节（llm-v2 W5 §4.2 ①②③⑤），仅 mode=on 时渲染；
 * legacy/shadow 由 app.js 继续走旧渲染（apiSecHTML + llm_roles_box + llm_adv），零改动。
 * 纪律：
 *   - 本文件只调 LLM.v2 API（state / saveChat·saveRole·saveConn / removeConn / fetchModels / mode / alerts），不碰本地存储（R-UI-1）；
 *   - Key 输入框恒为空 value，留空 = 不修改（R-UI-2）；Key 只经 LLM.v2.saveChat/ saveConn 落盘（securekey 加密）；
 *   - 动态内容一律 escH()，写文件外的 DOM 只有挂载点 innerHTML 一次；错误提示用 textContent（XSS 闸不抬）；
 *   - ⑤ 高级折叠区沿用 rp/llm_adv.js，本节只负责把它挂到同一节里。 */
var LLM_UI = (function(){
"use strict";
/* 收敛到 escutil.js 的 escH()；独立加载（测试 vm）无 escH 时回退同款实现 */
var escHtml = (typeof escH === "function") ? escH : function(s){
  return String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;")
    .replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
};
var ROLE_NAMES = {chat:"对话", distill:"小说整理", image:"生图", tts:"朗读", assist:"小助手",
  assistBackup:"小助手备用", summary:"记忆摘要", director:"导演", ppa:"剧情推进", heartbeat:"心跳", diag:"诊断"};
var ROLES = ["chat", "distill", "image", "tts", "assist", "assistBackup", "summary", "director", "ppa", "heartbeat", "diag"];
var SPECIAL_CONNS = {image:{id:"pollinations", name:"Pollinations 免费"}, tts:{id:"system", name:"系统朗读"}};
var TPL = {openai:"https://api.openai.com/v1", deepseek:"https://api.deepseek.com/v1",
  silicon:"https://api.siliconflow.cn/v1", openrouter:"https://openrouter.ai/api/v1"};
var editingId = null, boxEl = null;

function L(){ return (typeof LLM !== "undefined" && LLM.v2) ? LLM.v2 : null; }
function el(id){ try{ return document.getElementById(id); }catch(e){ return null; } }
function val(id){ var e = el(id); return e && e.value != null ? String(e.value) : ""; }
function setMsg(id, t){ var e = el(id); if(e) e.textContent = t || ""; }
function toast(t){ if(typeof rpToast === "function"){ rpToast(t); return; } if(typeof console !== "undefined") console.log("[llm-ui] " + t); }
function refresh(){ var b = el("llm_v2_box") || boxEl; if(b) mount(b); }
function state(){ var x = L(); return x ? x.state() : null; }
function connById(s, id){
  var cs = (s && Array.isArray(s.conns)) ? s.conns : [];
  for(var i = 0; i < cs.length; i++) if(cs[i] && cs[i].id === id) return cs[i];
  return null;
}
function chatRole(s){ return s && s.roles && s.roles.chat ? s.roles.chat : null; }
function normBase(b){
  var x = L();
  return x && typeof x.normBase === "function" ? x.normBase(b) : String(b || "").trim().replace(/\/+$/, "");
}
/* 引用统计（只读，给删除确认列回退目标）：返回 {roles:[], chats:[]}，不含 Key/base */
function refsOf(s, id){
  var out = {roles:[], chats:[]}, rs = s && s.roles ? s.roles : {};
  ROLES.forEach(function(r){ if(rs[r] && rs[r].conn === id) out.roles.push(r); });
  var bc = s && s.bindings && s.bindings.chat ? s.bindings.chat : {};
  Object.keys(bc).forEach(function(k){ if(bc[k] && bc[k].conn === id) out.chats.push(k); });
  return out;
}

/* ---------- 顶部状态条（含未配 Key 提示 + 一致性提示计数） ---------- */
function alertsHTML(x){
  var list = x.alerts ? x.alerts() : [];
  if(!list.length) return '<details id="lm_alerts"><summary>一致性提示 0 条</summary><div class="kv">模型设置一致。</div></details>';
  var rows = list.slice(-5).map(function(a){
    return '<div class="kv">' + escHtml(String(a.kind || "")) + (a.role ? " · " + escHtml(String(a.role)) : "") + '</div>';
  }).join("");
  return '<details id="lm_alerts"><summary>⚠ 一致性提示 ' + escHtml(String(list.length)) + ' 条</summary>' + rows
    + '<div class="hint">详情与回滚在下方「高级」里。</div></details>';
}
function statusHTML(s){
  var x = L(), cr = chatRole(s), c = cr && cr.conn ? connById(s, cr.conn) : null;
  var name = c ? String(c.name || "连接") : "未设置";
  var model = cr && cr.model ? String(cr.model) : "未选模型";
  var keyless = !(c && c.key);
  return '<div id="lm_status">'
    + '<div class="kv" id="lm_status_main">对话：<b>' + escHtml(name) + '</b> · ' + escHtml(model) + '</div>'
    + '<div class="hint" id="lm_status_hint">' + (keyless
      ? '⚠ 还没配可用 Key，先看下面的「快速配置」，配好就能聊天。'
      : '已配置好，可以正常聊天；改这里会同步到所有用途。') + '</div>'
    + alertsHTML(x)
    + '<div class="btnrow" style="margin-top:6px"><button class="btn ghost" onclick="LLM_UI.testChat()">测试连接</button></div>'
    + '</div>';
}

/* ---------- ① 快速配置（复用中改的字段与预设；写入走 LLM.v2.saveChat） ---------- */
function quickHTML(s){
  var cr = chatRole(s), c = cr && cr.conn ? connById(s, cr.conn) : null;
  var hasKey = !!(c && c.key);
  var tpl = (typeof QCFG_TEMPLATES === "object" && QCFG_TEMPLATES) ? QCFG_TEMPLATES : TPL;
  var opts = Object.keys(tpl).map(function(k){
    return '<option value="' + escHtml(k) + '">' + escHtml(k) + '</option>';
  }).join("");
  return '<h3>快速配置</h3>'
    + '<div class="kv">只填接口地址、模型和 API Key 三项。这里是对话用的主连接，其他用途默认跟着它。</div>'
    + '<div class="field"><label>预设网关</label><select id="lm_quick_tpl" onchange="LLM_UI.quickTpl()"><option value="">自定义</option>' + opts + '</select></div>'
    + '<div class="field"><label>接口地址</label><input id="lm_quick_base" type="url" inputmode="url" autocomplete="off" placeholder="https://…/v1" value="' + escHtml(c ? c.base : "") + '"></div>'
    + '<div class="field"><label>API Key</label><input id="lm_quick_key" type="password" autocomplete="off" value="" placeholder="' + (hasKey ? '已保存（留空 = 不修改）' : "sk-…") + '"></div>'
    + '<div class="field"><label>对话模型</label><input id="lm_quick_model" placeholder="比如 gpt-4o-mini" value="' + escHtml(cr ? cr.model : "") + '"></div>'
    + '<div class="btnrow"><button class="btn primary" onclick="LLM_UI.quickSave()">保存</button>'
    + '<button class="btn ghost" onclick="LLM_UI.quickFetch()">拉取模型</button></div>'
    + '<div class="hint" id="lm_quick_err" role="alert"></div>';
}
function quickTpl(){
  var id = val("lm_quick_tpl"), tpl = (typeof QCFG_TEMPLATES === "object" && QCFG_TEMPLATES) ? QCFG_TEMPLATES : TPL;
  if(!id || !tpl[id]) return;
  var b = el("lm_quick_base"); if(b) b.value = tpl[id];
  var k = el("lm_quick_key"); if(k && k.focus) k.focus();
}
async function quickSave(){
  var x = L(); if(!x){ toast("新版模型设置不可用"); return false; }
  var s = state(), cr = chatRole(s), c = cr && cr.conn ? connById(s, cr.conn) : null;
  var base = String(val("lm_quick_base") || "").trim(), model = String(val("lm_quick_model") || "").trim();
  var typed = val("lm_quick_key");
  setMsg("lm_quick_err", "");
  if(!base){ setMsg("lm_quick_err", "请填写接口地址。"); return false; }
  if(!/^https?:\/\/[^\s/?#]+(?:[/?#]\S*)?$/i.test(base)){ setMsg("lm_quick_err", "接口地址要完整的 http:// 或 https:// 链接。"); return false; }
  if(!model){ setMsg("lm_quick_err", "请填写对话模型名。"); return false; }
  var key = typed || (c && normBase(base) === normBase(c.base) ? String(c.key || "") : "");
  if(!key){ setMsg("lm_quick_err", "新地址需要填 API Key。"); return false; }
  var r = false;
  try{ r = x.saveChat({base:base, key:key, model:model, name:(c && c.name) || "对话连接"}); }catch(e){ r = false; }
  if(!r){ setMsg("lm_quick_err", "保存被拒绝，请检查地址与 Key。"); return false; }
  toast("已保存，接着聊吧");
  refresh();
  return true;
}
async function quickFetch(){
  var x = L(); if(!x){ toast("新版模型设置不可用"); return []; }
  var s = state(), cr = chatRole(s), c = cr && cr.conn ? connById(s, cr.conn) : null;
  if(!c){ setMsg("lm_quick_err", "先保存地址和 Key，再拉取模型列表。"); return []; }
  setMsg("lm_quick_err", "拉取中…");
  try{
    var list = await x.fetchModels(c.id);
    setMsg("lm_quick_err", "已拉取 " + list.length + " 个模型，可在用途里选择。");
    refresh();
    return list;
  }catch(e){ setMsg("lm_quick_err", "拉取失败：" + String(e && e.message || e)); return []; }
}

/* ---------- ② 连接（取代旧「厂家列表」；编辑/拉取/删除/新增，写走 saveConn/removeConn） ---------- */
function connRow(s, c){
  var refs = refsOf(s, c.id);
  var used = refs.roles.map(function(r){ return ROLE_NAMES[r] || r; }).join("、");
  var chatN = refs.chats.length ? ("，聊天覆盖 " + refs.chats.length + " 个") : "";
  return '<div style="padding:8px 0;border-bottom:1px solid var(--line)" class="lm-conn" data-conn="' + escHtml(c.id) + '">'
    + '<b>' + escHtml(c.name || "未命名连接") + '</b> '
    + '<span style="color:var(--ink-dim);font-size:12px">' + escHtml(c.base || "(未填地址)") + '</span>'
    + '<div class="kv">Key ' + (c.key ? "已保存" : "未填") + ' · 模型 ' + ((c.models || []).length) + ' 个'
    + (used ? ' · 被 ' + escHtml(used) + ' 使用' : " · 暂无用途单独指定") + escHtml(chatN) + '</div>'
    + (c.keyBroken ? '<div class="kv">⚠ Key 读不出（可能丢密钥），请在下方编辑里重填。</div>' : "")
    + '<div class="btnrow" style="margin-top:6px">'
    + '<button class="btn ghost" onclick="LLM_UI.connEdit(\'' + escHtml(c.id) + '\')">编辑</button>'
    + '<button class="btn ghost" onclick="LLM_UI.connFetch(\'' + escHtml(c.id) + '\')">拉取模型</button>'
    + '<button class="btn ghost" onclick="LLM_UI.connRemove(\'' + escHtml(c.id) + '\')">删除</button>'
    + '</div></div>';
}
function connsHTML(s){
  var cs = (s && Array.isArray(s.conns)) ? s.conns : [];
  return '<h3>连接</h3>'
    + '<div class="kv">连接只存地址和 Key；用途引用连接 id，不复制 Key。</div>'
    + (cs.length ? cs.map(function(c){ return connRow(s, c); }).join("") : '<div class="kv">还没有连接，用下面的表单添加第一个。</div>')
    + connFormHTML(s);
}
function connFormHTML(s){
  var ep = editingId ? connById(s, editingId) : null;
  return '<div style="margin-top:12px;font-weight:600">' + (ep ? "编辑连接" : "添加连接") + '</div>'
    + '<div class="field"><label>名称</label><input id="lm_name" placeholder="如：zen 网关 / 硅基流动" value="' + escHtml(ep ? ep.name : "") + '"></div>'
    + '<div class="field"><label>API 地址</label><input id="lm_base" placeholder="https://…/v1" value="' + escHtml(ep ? ep.base : "") + '"></div>'
    + '<div class="field"><label>API Key</label><input id="lm_key" type="password" autocomplete="off" value="" placeholder="' + (ep && ep.key ? "已保存（留空 = 不修改）" : "sk-…") + '"></div>'
    + '<div class="btnrow"><button class="btn" onclick="LLM_UI.connSave()">' + (ep ? "保存修改" : "添加连接") + '</button>'
    + (ep ? '<button class="btn ghost" onclick="LLM_UI.connCancel()">取消编辑</button>' : "") + '</div>'
    + '<div class="hint" id="lm_conn_err" role="alert"></div>';
}
function connEdit(id){ editingId = id || null; refresh(); }
function connCancel(){ editingId = null; refresh(); }
function connSave(){
  var x = L(); if(!x){ toast("新版模型设置不可用"); return false; }
  var s = state(), name = String(val("lm_name") || "").trim(), base = String(val("lm_base") || "").trim();
  var key = val("lm_key");
  setMsg("lm_conn_err", "");
  if(!base){ setMsg("lm_conn_err", "先填 API 地址"); return false; }
  if(!/^https?:\/\/[^\s/?#]+(?:[/?#]\S*)?$/i.test(base)){ setMsg("lm_conn_err", "接口地址要完整的 http:// 或 https:// 链接。"); return false; }
  var ep = editingId ? connById(s, editingId) : null;
  if(!ep && !key){ setMsg("lm_conn_err", "新连接需要填 Key"); return false; }
  var r = false;
  try{
    r = ep ? x.saveConn({id:ep.id, name:name || ep.name, base:base, key:key})
           : x.saveConn({name:name || "连接", base:base, key:key});
  }catch(e){ r = false; }
  if(!r){ setMsg("lm_conn_err", "保存被拒绝，请检查字段。"); return false; }
  editingId = null; toast("连接已保存"); refresh();
  return true;
}
async function connFetch(id){
  var x = L(); if(!x){ toast("新版模型设置不可用"); return []; }
  setMsg("lm_conn_err", "拉取中…");
  try{
    var list = await x.fetchModels(id);
    setMsg("lm_conn_err", "已拉取 " + list.length + " 个模型");
    refresh();
    return list;
  }catch(e){ setMsg("lm_conn_err", "拉取失败：" + String(e && e.message || e)); return []; }
}
async function connRemove(id){
  var x = L(); if(!x){ toast("新版模型设置不可用"); return false; }
  var s = state(), c = connById(s, id);
  var refs = refsOf(s, id);
  var isChat = chatRole(s) && chatRole(s).conn === id;
  var msg = "删除连接「" + escHtml(c ? c.name : "") + "」？";
  if(refs.roles.length) msg += "以下用途会回退成「跟随对话」：" + refs.roles.map(function(r){ return ROLE_NAMES[r] || r; }).join("、") + "。";
  if(refs.chats.length) msg += "有 " + refs.chats.length + " 个聊天覆盖会改回默认。";
  if(isChat) msg += "它正是对话主连接，删除后对话会变成未配置，需要重新填地址和 Key！";
  if(!refs.roles.length && !refs.chats.length && !isChat) msg += "它没有被任何用途引用。";
  function go(){
    var r = false;
    try{ r = x.removeConn(id); }catch(e){ r = false; }
    if(r && r.ok){
      toast("已删除连接" + (r.reverted.length ? "，" + r.reverted.length + " 个用途已回退为跟随对话" : ""));
      if(editingId === id) editingId = null;
      refresh();
    }else toast("删除失败");
  }
  if(typeof uiConfirm === "function"){ uiConfirm("删除连接", msg, "删除").then(function(ok){ if(ok) go(); }); return true; }
  toast("确认弹窗不可用，未删除"); /* P1-3：不走原生 confirm */
}
async function testChat(){
  var x = L(); if(!x){ toast("新版模型设置不可用"); return false; }
  var s = state(), cr = chatRole(s), c = cr && cr.conn ? connById(s, cr.conn) : null;
  if(!c){ toast("还没配好对话连接"); return false; }
  var r = false;
  try{ var list = await x.fetchModels(c.id); toast("连接正常，模型列表 " + list.length + " 个"); r = true; }
  catch(e){ toast("连接失败：" + String(e && e.message || e)); }
  refresh();
  return r;
}

/* ---------- ③ 用途（复用中改的用途折叠区；数据源换成 v2.roles，多一个「跟随对话」） ---------- */
function roleRow(s, role){
  var rs = s && s.roles ? s.roles : {}, v = rs[role];
  var cur = v && v.conn ? v.conn : "";
  var isChat = role === "chat";
  var c = cur && !SPECIAL_CONNS[role] ? connById(s, cur) : null;
  var models = c && Array.isArray(c.models) ? c.models : [];
  var modelOpts = models.slice(0, 60).map(function(m){
    return '<option value="' + escHtml(m) + '"' + (v && v.model === m ? " selected" : "") + '>' + escHtml(m) + '</option>';
  }).join("");
  var cr = chatRole(s), chatC = cr && cr.conn ? connById(s, cr.conn) : null;
  var followLabel = "跟随对话：" + String((cr && cr.model) || (chatC && chatC.name) || "未设置");
  var opts = (isChat ? "" : '<option value=""' + (v && v.conn ? "" : " selected") + '>' + escHtml(followLabel) + '</option>')
    + (SPECIAL_CONNS[role] ? '<option value="' + escHtml(SPECIAL_CONNS[role].id) + '"' + (cur === SPECIAL_CONNS[role].id ? " selected" : "") + '>' + escHtml(SPECIAL_CONNS[role].name) + '</option>' : "")
    + (s && Array.isArray(s.conns) ? s.conns : []).map(function(x){
      return '<option value="' + escHtml(x.id) + '"' + (x.id === cur ? " selected" : "") + '>' + escHtml(x.name || x.id) + '</option>';
    }).join("");
  return '<div class="field"><label>' + escHtml(ROLE_NAMES[role] || role) + '</label>'
    + '<div class="modelrow">'
    + '<select id="lm_role_c_' + escHtml(role) + '" onchange="LLM_UI.roleConn(\'' + escHtml(role) + '\')">' + opts + '</select>'
    + '<select id="lm_role_s_' + escHtml(role) + '" onchange="LLM_UI.roleApply(\'' + escHtml(role) + '\',true)">'
    + '<option value="">（选连接里的模型）</option>' + modelOpts + '</select></div>'
    + '<input id="lm_role_m_' + escHtml(role) + '" placeholder="或手动输入模型名；留空=连接默认" value="' + escHtml(v ? v.model : "") + '" style="margin-top:6px" onchange="LLM_UI.roleApply(\'' + escHtml(role) + '\')">'
    + (role === "tts" ? '<input id="lm_role_v_' + escHtml(role) + '" placeholder="音色，如 alloy" value="' + escHtml(v && v.voice ? v.voice : "") + '" style="margin-top:6px" onchange="LLM_UI.roleApply(\'tts\')">' : "")
    + '</div>';
}
function rolesHTML(s){
  var rs = s && s.roles ? s.roles : {};
  var n = ROLES.filter(function(r){ return rs[r] && rs[r].conn; }).length;
  return '<details id="lm_roles" open><summary>用途（' + escHtml(String(n)) + ' 个用途单独指定，其余跟随对话）</summary>'
    + '<div class="kv">默认全部跟随对话连接；需要单独模型时在这里改。留空模型名 = 用连接默认。</div>'
    + ROLES.map(function(r){ return roleRow(s, r); }).join("")
    + '</details>';
}
function roleConn(role){
  var x = L(); if(!x) return false;
  var cid = val("lm_role_c_" + role);
  var r = false;
  try{
    if(!cid) r = x.saveRole(role, null);
    else {
      var s = state(), c = connById(s, cid), cur = s && s.roles ? s.roles[role] : null;
      var model = (cur && cur.conn === cid && cur.model) || (c && c.models && c.models[0]) || "";
      var payload = {conn:cid, model:model};
      if(role === "tts" && cur && cur.voice) payload.voice = cur.voice;
      r = x.saveRole(role, payload);
    }
  }catch(e){ r = false; }
  if(!r) toast("保存被拒绝");
  refresh();
  return !!r;
}
function roleApply(role, fromSelect){
  if(fromSelect) document.getElementById("lm_role_m_" + role).value = "";
  var x = L(); if(!x) return false;
  var cid = val("lm_role_c_" + role), sel = val("lm_role_s_" + role), custom = String(val("lm_role_m_" + role) || "").trim();
  var model = custom || sel || "";
  var s = state(), cur = s && s.roles ? s.roles[role] : null;
  var r = false;
  try{
    if(!cid && !model) r = x.saveRole(role, null);
    else {
      var payload = {conn:cid || null, model:model};
      if(role === "tts"){ var voice = val("lm_role_v_tts"); if(voice) payload.voice = voice; else if(cur && cur.voice) payload.voice = cur.voice; }
      r = x.saveRole(role, payload);
    }
  }catch(e){ r = false; }
  if(!r) toast("保存被拒绝");
  else toast((ROLE_NAMES[role] || role) + " 已更新");
  refresh();
  return !!r;
}

/* ---------- 组装与挂载（R-UI-3：骨架与 hasKey 无关，位置由 app.js 唯一占位决定） ---------- */
function html(s){
  s = s || state();
  if(!s) return '<div class="kv">新版模型设置尚未初始化完成。</div>';
  var adv = (typeof LLM_ADV !== "undefined" && LLM_ADV && typeof LLM_ADV.cardHTML === "function") ? LLM_ADV.cardHTML() : "";
  return '<h2 class="sec setsec" id="llm_v2_sec">模型</h2>'
    + '<div class="setcard" id="llm_v2_statuscard">' + statusHTML(s) + '</div>'
    + '<div class="setcard" id="llm_v2_quickcard">' + quickHTML(s) + '</div>'
    + '<div class="setcard" id="llm_v2_conncard">' + connsHTML(s) + '</div>'
    + '<div class="setcard" id="llm_v2_rolecard">' + rolesHTML(s) + '</div>'
    + adv;
}
function mount(box){
  if(!box) return false;
  boxEl = box;
  box.innerHTML = html();
  return true;
}
function cardHTML(){ return html(); }

return {cardHTML:cardHTML, mount:mount, refresh:refresh, html:html, refs:refsOf,
  quickTpl:quickTpl, quickSave:quickSave, quickFetch:quickFetch,
  connEdit:connEdit, connCancel:connCancel, connSave:connSave, connFetch:connFetch, connRemove:connRemove,
  roleConn:roleConn, roleApply:roleApply, testChat:testChat,
  ROLES:ROLES.slice(), ROLE_NAMES:ROLE_NAMES};
})();
