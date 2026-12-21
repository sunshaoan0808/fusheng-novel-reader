/* 浮生 · app 分段 26：首次十分钟 · 对话页原地配置大模型（2026-12-12 新增，非迁移）
 *
 * 产品口径（评审 first-ten-minutes.md P0-1/P0-2）：
 *   没有 API Key 的新用户不该在第一条消息被 toast 踢去设置页。
 *   发送时缺配置 → 在当前对话上弹出「接口地址 / 模型 / Key」三项，保存后
 *   关掉面板仍在这段对话里，草稿原样留在输入框；只有点「更多设置」才离开，
 *   离开前把 {runId,name,draft} 写进 nd_resume_chat，设置页保存后自动回来。
 *   Key 与设置页同源（nd_api_cfg_v1，经 saveCfg 落盘），设置页顶部同时保留
 *   「快速配置」入口，两处不会分成两套配置。
 */
"use strict";

var QCFG_RESUME = "nd_resume_chat";
var __qcfgState = null;
var __qcfgSaving = false; /* 重入锁：uiConfirm 挂起期间拦住二次保存 */

function quickCfgSetErr(id, msg){
  var el = null;
  try{ el = document.getElementById(id); }catch(e){ el = null; }
  if(el) el.textContent = msg || "";
}
function quickCfgVal(id){
  var el = null;
  try{ el = document.getElementById(id); }catch(e){ el = null; }
  return el ? String(el.value == null ? "" : el.value).trim() : "";
}
function quickCfgHTML(cfg){
  cfg = cfg || {};
  var hasKey = !!cfg.key;
  return `<div class="qcfg-scrim" onclick="quickCfgClose()"></div>`
    + `<div class="qcfg-card" role="dialog" aria-modal="true" aria-label="配置大模型">`
    + `<div class="qcfg-k">还差一步就能聊</div>`
    + `<h2 class="qcfg-t">配好接口，听 TA 回话</h2>`
    + `<p class="qcfg-d">只填地址、模型和 Key。保存后回到现在这段对话，不用去设置页；Key 只存在这台设备上。</p>`
    + `<label class="qcfg-label">服务商</label><select class="qcfg-input" onchange="quickCfgTemplate(this.value)"><option value="">自定义</option><option value="openai">OpenAI</option><option value="deepseek">DeepSeek</option><option value="silicon">硅基流动</option><option value="openrouter">OpenRouter</option></select>`
    + `<label class="qcfg-label" for="qc_base">接口地址</label>`
    + `<input id="qc_base" class="qcfg-input" type="url" inputmode="url" autocomplete="off" placeholder="https://api.openai.com/v1" value="${(typeof esc === "function") ? esc(cfg.base || "") : ""}">`
    + `<div class="qcfg-err" id="qc_base_err" role="alert"></div>`
    + `<label class="qcfg-label" for="qc_model">模型</label>`
    + `<input id="qc_model" class="qcfg-input" type="text" autocomplete="off" placeholder="比如 gpt-4o-mini" value="${(typeof esc === "function") ? esc(cfg.model || "") : ""}">`
    + `<select id="qc_models" class="qcfg-input" aria-label="已获取模型" onchange="document.getElementById('qc_model').value=this.value"><option value="">获取模型后在这里选择</option></select>`
    + `<div class="qcfg-err" id="qc_model_err" role="alert"></div>`
    + `<label class="qcfg-label" for="qc_key">API Key</label>`
    + `<input id="qc_key" oninput="quickCfgScheduleDiscover()" class="qcfg-input" type="password" autocomplete="off" placeholder="${hasKey ? "已保存（留空 = 不改）" : "sk-…"}" value="">`
    + `<div class="qcfg-err" id="qc_key_err" role="alert"></div>`
    + `<div class="qcfg-acts"><button type="button" class="btn" onclick="quickCfgSave()">保存，继续聊</button>`
    + `<button type="button" class="btn ghost" onclick="quickCfgClose()">先不配</button></div>`
    + `<button type="button" class="qcfg-more" onclick="quickCfgToSettings()">更多设置（生图、朗读、超时）›</button>`
    + `</div>`;
}
function quickCfgOpen(opts){
  opts = opts || {};
  /* 重开即新会话：作废在途 discover 与防抖定时器，旧响应不得写进新面板 */
  __qcfgProbe++; if(__qcfgDiscoverTimer) clearTimeout(__qcfgDiscoverTimer);
  var cfg = {};
  try{ cfg = (typeof getCfg === "function") ? (getCfg() || {}) : {}; }catch(e){ cfg = {}; }
  var chat = (typeof CHAT !== "undefined" && CHAT) ? CHAT : {};
  var draft = String(opts.draft == null ? "" : opts.draft);
  if(!draft){
    try{ var inp = document.getElementById("chat_in"); if(inp) draft = String(inp.value || ""); }catch(e){ /* 无输入框 */ }
  }
  __qcfgState = { from: opts.from || "chat", draft: draft,
    runId: String(opts.runId || chat.runId || ""), name: String(opts.name || chat.name || ""),
    prevKey: String(cfg.key || "") };
  var el = null;
  try{ el = document.getElementById("qcfg"); }catch(e){ el = null; }
  if(!el){
    el = document.createElement("div");
    el.id = "qcfg";
    el.className = "qcfg";
    document.body.appendChild(el);
  }
  el.innerHTML = quickCfgHTML(cfg);
  el.__motionClose = quickCfgClose;
  mountModal(el);
  try{ var first = document.getElementById("qc_base"); if(first && first.focus) first.focus(); }catch(e){ /* 焦点失败不挡配置 */ }
  return el;
}
function quickCfgClose(){
  __qcfgProbe++; if(__qcfgDiscoverTimer) clearTimeout(__qcfgDiscoverTimer);
  __qcfgState = null; /* 关闭即面板态终结，不留 stale 状态 */
  try{
    var el = document.getElementById("qcfg");
    if(el) unmountModal(el, true);
  }catch(e){ console.warn("[fusheng]", e && e.message || e); }
}
window.quickCfgSave = async function(){
  var st = __qcfgState || { from: "chat", draft: "", runId: "", name: "" };
  var base = quickCfgNormalize(quickCfgVal("qc_base"));
  var model = quickCfgVal("qc_model");
  var typed = quickCfgVal("qc_key");
  var prev = {};
  try{ prev = (typeof getCfg === "function") ? (getCfg() || {}) : {}; }catch(e){ prev = {}; }
  /* T-3: 改地址且未重填 Key 时不复用旧地址的 Key */
  var key = (typeof RP_KEYBIND !== "undefined") ? RP_KEYBIND.resolveKey(prev, base, typed) : (typed || String(prev.key || ""));
  var issues = [];
  if(!base) issues.push({ id: "qc_base", msg: "请填写接口地址。" });
  else if(!/^https?:\/\/[^\s/?#]+(?:[/?#]\S*)?$/i.test(base)) issues.push({ id: "qc_base", msg: "接口地址要完整的 http:// 或 https:// 链接。" });
  if(!model) issues.push({ id: "qc_model", msg: "请填写模型名。" });
  if(!key) issues.push({ id: "qc_key", msg: "请填写 API Key。" });
  ["qc_base_err", "qc_model_err", "qc_key_err"].forEach(function(id){ quickCfgSetErr(id, ""); });
  if(issues.length){
    issues.forEach(function(it){ quickCfgSetErr(it.id + "_err", it.msg); });
    return false;
  }
  if(/^http:\/\//i.test(base) && typeof uiConfirm === "function"){
    if(__qcfgSaving) return false; /* 确认框挂起中的二次点击直接拦下 */
    __qcfgSaving = true;
    var ok = false;
    try{ ok = await uiConfirm("接口地址不安全", "当前是 http://，API Key 会以明文传输；正式包只放行 https 接口，仅可调试包可用 http。仍要保存吗？", "仍要保存"); }
    finally{ __qcfgSaving = false; }
    if(!ok) return false;
  }
  var next = Object.assign({}, prev, { base: base, key: key, keyBase: key ? base : "", model: model });
  var saved = false;
  try{ saved = (typeof saveCfg === "function") ? (saveCfg(next) === true) : false; }catch(e){ saved = false; }
  /* 写失败不再静默：saveCfg 内部的 rpToastOnce 会被去重抑制/被弹层遮挡，这里补字段级红字 */
  if(!saved){
    quickCfgSetErr("qc_key_err", "保存失败：设备存储可能已满或写入异常，配置未生效。请清理存储后重试，或点「更多设置」检查。");
    return false;
  }
  var after = {};
  try{ after = (typeof getCfg === "function") ? (getCfg() || {}) : {}; }catch(e){ after = {}; }
  if(!(after.base && after.key && after.model)){
    quickCfgSetErr("qc_key_err", "保存后仍读不到完整配置，请点「更多设置」检查。");
    return false;
  }
  var resumeFromSettings = false;
  try{
    if(st.from === "chat") localStorage.removeItem(QCFG_RESUME);
    else resumeFromSettings = !!localStorage.getItem(QCFG_RESUME);
  }catch(e){ /* 无恢复任务 */ }
  quickCfgClose();
  try{ if(typeof rpToast === "function") rpToast("配好了，接着聊吧"); }catch(e){ console.warn("[fusheng]", e && e.message || e); }
  try{
    var inp = document.getElementById("chat_in");
    if(inp){ if(st.draft) inp.value = st.draft; if(inp.focus) inp.focus(); }
  }catch(e){ console.warn("[fusheng]", e && e.message || e); }
  __qcfgState = null;
  /* 从设置页的快速配置入口保存、且原本是从对话页「更多设置」过来的：也回原对话。 */
  if(resumeFromSettings) quickCfgAfterSave();
  return true;
};
function quickCfgToSettings(){
  var st = __qcfgState || {};
  if(st.from === "chat" && st.runId && st.name){
    try{
      localStorage.setItem(QCFG_RESUME, JSON.stringify({ runId: st.runId, name: st.name, draft: String(st.draft || ""), at: Date.now() }));
    }catch(e){
      console.warn("[fusheng]", e && e.message || e);
      /* 配额满/隐私模式写不进去时不能静默：不提示的话用户到设置页保存后才发现回不了原对话 */
      try{ if(typeof rpToast === "function") rpToast("存储写入失败，保存设置后可能无法自动回到这段对话；草稿请先留在这页"); }catch(_e){ console.warn("[fusheng]", _e && _e.message || _e); }
    }
  }
  quickCfgClose();
  try{ if(typeof setNav === "function") setNav("settings", "api"); }catch(e){ console.warn("[fusheng]", e && e.message || e); }
}
/* 设置页保存成功后由 app.js 调用：有 nd_resume_chat 就回原角色并回填草稿。
 * 返回 true 表示已接管跳转；旧引导的 resumeOnboard 仍按原逻辑走。 */
function quickCfgAfterSave(){
  var rec = null;
  try{ rec = JSON.parse(localStorage.getItem(QCFG_RESUME) || "null"); }catch(e){ rec = null; }
  if(!rec || !rec.runId || !rec.name){
    /* 坏 JSON、或可解析但缺字段的记录（[]/"abc"/null/{}）：不删就会卡在恢复链路上，
     * 每次设置页保存都白撞一次；无记录时 removeItem 是空操作，无需区分。 */
    try{ localStorage.removeItem(QCFG_RESUME); }catch(_e){ console.warn("[fusheng]", _e && _e.message || _e); }
    return false;
  }
  try{ localStorage.removeItem(QCFG_RESUME); }catch(e){ console.warn("[fusheng]", e && e.message || e); }
  window.__qcfgResumeDraft = String(rec.draft || "");
  if(typeof chatWith === "function") chatWith(rec.runId, rec.name);
  quickCfgRestoreDraft(); /* 单开场直接渲染时立即回填；多开场等用户选完、showChat 渲染后再回填 */
  return true;
}
/* 有恢复草稿且聊天输入框已经渲染时回填。showChat 末尾也会调用一次，覆盖多开场路径。 */
function quickCfgRestoreDraft(){
  var draft = window.__qcfgResumeDraft;
  if(!draft) return false;
  var inp = null;
  try{ inp = document.getElementById("chat_in"); }catch(e){ inp = null; }
  if(!inp) return false;
  try{
    inp.value = draft;
    if(inp.focus) inp.focus();
    window.__qcfgResumeDraft = "";
    return true;
  }catch(e){ return false; }
}
/* 设置页顶部的入口卡：和对话页弹层同一套字段与落盘路径，不另做一套配置。 */
function quickCfgSetCardHTML(){
  /* P2 F-K2: Key 加密状态明示，不再静默回退明文 */
  var sec = (typeof RP_SECURE !== "undefined" && RP_SECURE.status) ? RP_SECURE.status() : {enabled:false, reason:"no-bridge"};
  var secLine = sec.enabled ? "Key 已加密保存（Android Keystore）"
    : "Key 未加密保存（明文 localStorage，原因：" + sec.reason + "）";
  return `<div class="setcard qcfg-setcard" id="qcfg_setcard">`
    + `<h3>快速配置</h3>`
    + `<div class="kv" id="qcfg_secure_status">${secLine}</div>`
    + `<div class="kv">只填接口地址、模型和 Key 三项。保存后回到刚才的对话，不会丢掉正在打的那句话。</div>`
    + `<button type="button" class="btn" onclick="quickCfgOpen({from:'settings'})">打开快速配置</button></div>`;
}

window.quickCfgOpen = quickCfgOpen;
window.quickCfgClose = quickCfgClose;
window.quickCfgToSettings = quickCfgToSettings;
window.quickCfgAfterSave = quickCfgAfterSave;
window.quickCfgRestoreDraft = quickCfgRestoreDraft;
window.quickCfgSetCardHTML = quickCfgSetCardHTML;
/* Connection shortcuts and automatic discovery; manual model entry remains available. */
var QCFG_TEMPLATES = {openai:"https://api.openai.com/v1",deepseek:"https://api.deepseek.com/v1",silicon:"https://api.siliconflow.cn/v1",openrouter:"https://openrouter.ai/api/v1"};
function quickCfgNormalize(base){
  base=String(base || "").trim().replace(/\/+$/, "");
  try{ var u=new URL(base); if(!u.pathname || u.pathname === "/") base += "/v1"; }catch(e){ /* validation occurs on save */ }
  return base;
}
function quickCfgTemplate(id){
  var el=document.getElementById("qc_base"); if(el && QCFG_TEMPLATES[id]) el.value=QCFG_TEMPLATES[id];
  var k=document.getElementById("qc_key"); if(k) k.focus();
}
var __qcfgProbe=0;
async function quickCfgDiscover(){
  var base=quickCfgNormalize(quickCfgVal("qc_base")), key=quickCfgVal("qc_key");
  if(!base || !key) return;
  var seq=++__qcfgProbe;
  var input=document.getElementById("qc_base"); if(input) input.value=base;
  quickCfgSetErr("qc_key_err","正在测试连接并获取模型…");
  try{
    var headers=Object.assign({Authorization:"Bearer " + key}, typeof window.__apiHdr === "function" ? window.__apiHdr(base) : {});
    var resp=await (typeof window.__apiFetch === "function" ? window.__apiFetch(base + "/models",{headers:headers}) : fetch(base + "/models",{headers:headers}));
    if(!resp.ok) throw new Error(resp.status === 401 || resp.status === 403 ? "Key 无效或无权限" : "连接返回 " + resp.status);
    var body=await resp.json(), models=((body && Array.isArray(body.data)) ? body.data : []).map(function(m){return m && m.id;}).filter(Boolean);
    if(seq !== __qcfgProbe || key !== quickCfgVal("qc_key") || base !== quickCfgNormalize(quickCfgVal("qc_base"))) return;
    var sel=document.getElementById("qc_models");
    if(sel){ sel.textContent=""; models.forEach(function(m){var o=document.createElement("option");o.value=m;o.textContent=m;sel.appendChild(o);}); }
    var model=document.getElementById("qc_model"); if(model && !model.value && models.length) model.value=models[0];
    quickCfgSetErr("qc_key_err",models.length ? "连接成功，已获取 " + models.length + " 个模型" : "连接成功，可手动填写模型名");
  }catch(e){ if(seq === __qcfgProbe) quickCfgSetErr("qc_key_err",String(e.message || e) + "；也可手动填写模型名后保存"); }
}

var __qcfgDiscoverTimer=null;
function quickCfgScheduleDiscover(){
  if(__qcfgDiscoverTimer) clearTimeout(__qcfgDiscoverTimer);
  __qcfgDiscoverTimer=setTimeout(quickCfgDiscover,400);
}
