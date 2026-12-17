/* 浮生 · app 分段 31：本地口味偏好（只排序，不替选）
 *
 * 采集五类本机行为信号：开场选择 / 常聊角色 / 剧情分支 / 同修课题 / 跳过。
 * 推断与排序都在 rp/prefsignal.js（纯本地、14 天半衰期、共现边）。
 * 这里只做三件事：
 *   1) 在各交互点把信号交给 RP_PREFSIG.record；
 *   2) 给「开场选项」「代笔三候选」算排序（返回原下标，不改变既有索引语义）；
 *   3) 设置页的查看 / 清除入口。
 * 红线：不写角色记忆、不写聊天历史、不发网络请求、不参与任何生成提示词。
 */
function prefNovelOf(runId){
  try{
    const runs = (window.__DATA__ && window.__DATA__.runs) || {};
    if(runs[runId] && runs[runId].novel) return runs[runId].novel;
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  try{
    const idx = (window.__DATA__ && window.__DATA__.index) || [];
    for(let i = 0; i < idx.length; i++) if(idx[i] && idx[i].run_id === runId) return idx[i].novel || "";
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  return "";
}
/* 开场选择：只记「明确挑了某一个」；随机开场不是偏好信号，不记。 */
function prefRecordOpening(runId, name, idx, ops){
  try{
    if(typeof RP_PREFSIG === "undefined" || !RP_PREFSIG) return;
    const o = ops && ops[idx];
    if(!o) return;
    RP_PREFSIG.record("opening", {
      runId: runId, novel: prefNovelOf(runId), key: runId + "|" + name,
      text: String(o.label || "") + "\n" + String(o.text || "")
    });
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
}
/* 常聊角色：进单聊页时记一次（同角色 30 分钟内由引擎去重）。 */
function prefRecordChar(runId, name){
  try{
    if(typeof RP_PREFSIG === "undefined" || !RP_PREFSIG) return;
    if(!runId || !name) return;
    RP_PREFSIG.record("char", { runId: runId, name: name, novel: prefNovelOf(runId), key: runId + "|" + name });
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
}
/* 剧情分支：只记玩家实际点下的那一条选项。 */
function prefRecordOption(text, runId, name){
  try{
    if(typeof RP_PREFSIG === "undefined" || !RP_PREFSIG) return;
    const t = String(text || "").trim();
    if(!t) return;
    RP_PREFSIG.record("option", { text: t, runId: runId, novel: prefNovelOf(runId), key: String(runId || "") + "|" + String(name || "") });
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
}
/* 同修课题：课程标题 + 目标类型（prep 课业 / creative 创作 / habit 自律）。 */
function prefRecordStudy(L){
  try{
    if(typeof RP_PREFSIG === "undefined" || !RP_PREFSIG || !L) return;
    RP_PREFSIG.record("study", {
      id: L.id, goalType: L.goalType || "", key: String(L.id || ""),
      text: String(L.title || "") + " " + String(L.intro || "")
    });
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
}
/* 跳过：同修里「先跳过 / 先换下一问」或课程目录里的「顺延」都是负信号。 */
function prefRecordSkip(L, kpTitle){
  try{
    if(typeof RP_PREFSIG === "undefined" || !RP_PREFSIG) return;
    const title = String((L && L.title) || "") + " " + String(kpTitle || "");
    RP_PREFSIG.record("skip", {
      id: L && L.id, goalType: (L && L.goalType) || "", key: String((L && L.id) || ""),
      text: title.trim()
    });
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
}
/* 开场选项排序：返回原数组下标；样本不足时返回原顺序。 */
function prefRankOpeningOrder(ops){
  const order = (ops || []).map((_, i) => i);
  try{
    if(typeof RP_PREFSIG === "undefined" || !RP_PREFSIG) return order;
    return RP_PREFSIG.rankItems((ops || []).map(o => ({
      text: String((o && o.label) || "") + "\n" + String((o && o.text) || ""),
      tags: []
    })));
  }catch(e){ return order; }
}
/* 代笔三候选排序：只换展示顺序，点击后仍是用户自己挑；单条候选路径不经过这里。 */
function prefRankCands(cands){
  const order = (cands || []).map((_, i) => i);
  try{
    if(typeof RP_PREFSIG === "undefined" || !RP_PREFSIG || !cands || cands.length < 2) return order;
    return RP_PREFSIG.rankTexts(cands.map(c => String(c == null ? "" : c)));
  }catch(e){ return order; }
}

/* ---------- 设置页入口：可查看、可清除 ---------- */
function prefSettingsCardHTML(){
  let n = 0, ready = false;
  try{
    if(typeof RP_PREFSIG !== "undefined" && RP_PREFSIG){
      const st = RP_PREFSIG.stats();
      n = st.events || 0; ready = !!st.ready;
    }
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  return `<div class="setcard"><h3>${icon("sparkles",16)} 口味偏好（本机）</h3>`
    + `<div class="kv">按你在本机的选择（开场、常聊角色、剧情分支、同修课题、跳过）推断粗粒度口味，只用来给开场选项和代笔候选排序——不替你选，也不参与生成。已记录 ${n} 条信号${n && !ready ? "（样本还少，暂不排序）" : ""}。</div>`
    + `<div class="btnrow" style="margin-top:8px"><button class="btn ghost" onclick="showPrefPanel()">查看与清除</button></div></div>`;
}
function prefBarsHTML(top){
  if(!top || !top.length) return `<div class="empty">还没有足够信号<br><span style="font-size:calc(12px * var(--fs))">多聊几次、选几次开场，这里就会长出你的口味。</span></div>`;
  const max = Math.max.apply(null, top.map(x => x.score || 0)) || 1;
  return top.map(x => {
    const pct = Math.max(4, Math.round((x.score || 0) / max * 100));
    return `<div style="display:flex;align-items:center;gap:8px;margin:7px 0">`
      + `<span style="min-width:3.6em;font-size:calc(13px * var(--fs))">${esc(x.tag)}</span>`
      + `<span style="flex:1;height:8px;background:var(--line-soft);border-radius:4px;overflow:hidden"><span style="display:block;height:100%;width:${pct}%;background:var(--gold)"></span></span>`
      + `<span class="dim" style="min-width:2.6em;text-align:right">${Number(x.score || 0).toFixed(1)}</span></div>`;
  }).join("");
}
function prefCountsHTML(counts){
  const rows = [["opening","开场选择"],["char","常聊角色"],["option","剧情分支"],["study","同修课题"],["skip","跳过"]];
  return rows.map(r => `<div class="storow"><span>${r[1]}</span><span>${(counts && counts[r[0]]) || 0} 条</span></div>`).join("");
}
function prefRecentHTML(recent){
  if(!recent || !recent.length) return `<div class="hint">暂无信号。</div>`;
  return recent.map(ev => {
    const d = new Date(ev.t);
    const when = `${d.getMonth() + 1}/${d.getDate()} ${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
    const tags = (ev.tags || []).length ? (ev.tags || []).map(t => esc(t)).join(" · ") : "（未提取到标签）";
    return `<div class="kvline"><b>${esc(ev.label || ev.type)}</b> <span class="dim">${when}</span><br>${tags}</div>`;
  }).join("");
}
window.showPrefPanel = ()=>{
  let snap = null;
  try{ snap = (typeof RP_PREFSIG !== "undefined" && RP_PREFSIG) ? RP_PREFSIG.snapshot() : null; }
  catch(e){ snap = null; }
  __backAction = ()=>{ if(typeof showSettings === "function") showSettings(); };
  titleEl.textContent = "口味偏好";
  subEl.textContent = "本机 · 只排序不替选";
  document.body.classList.remove("chatmode", "immersive");
  const s = snap || { ready: false, evidence: 0, top: [], counts: {}, total: 0, recent: [] };
  view.innerHTML = `<button class="back" onclick="showSettings()">${icon("back")} 返回设置</button>
<div class="hint">全部数据只存在这台设备的浏览器里；不写角色记忆、不写聊天记录、不发网络请求、不参与生成。清除后不可恢复，也不影响聊天、记忆和存档。</div>
<div class="setcard"><h3>推断出的口味</h3>${prefBarsHTML(s.top)}
<div class="kv" style="margin-top:8px">证据量 ${Number(s.evidence || 0).toFixed(1)} · ${s.ready ? "已参与排序" : "样本不足，暂不排序"} · 共 ${Number(s.total || 0)} 条信号</div></div>
<div class="setcard"><h3>信号来源</h3>${prefCountsHTML(s.counts)}</div>
<div class="setcard"><h3>最近信号</h3>${prefRecentHTML(s.recent)}</div>
<div class="setcard"><h3>清除</h3><div class="kv">只清除本机推断出的偏好数据。</div>
<div class="btnrow" style="margin-top:8px"><button class="btn" onclick="prefClearUI()">清除全部偏好数据</button></div></div>
<div style="height:40px"></div>`;
  window.scrollTo(0, 0);
};
window.prefClearUI = async ()=>{
  try{
    if(typeof uiConfirm === "function" && !(await uiConfirm("清除口味偏好", "只清除本机推断出的偏好数据，不影响聊天记录、角色记忆与存档。", "清除"))) return;
    if(typeof RP_PREFSIG !== "undefined" && RP_PREFSIG) RP_PREFSIG.clear();
    if(typeof rpToast === "function") rpToast("已清除偏好数据");
    window.showPrefPanel();
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
};

/* ===== 原 app_settings_fold.js（分段 32）并入：设置页主题折叠 =====
 * 只搬运 showSettings 已生成的节点，不复制设置字段；字段 ID、保存函数与主题变量保持原样。 */
(function(){
  "use strict";
  var KEY = "nd_settings_fold_v1";
  var DEFAULT_OPEN = "appearance"; // 首次进入默认展开最常用组（2026-12-17 用户拍板）
  var GROUPS = [
    { id:"appearance", title:"外观与主题", summary:"主题、字号、字体与动效" },
    { id:"model", title:"模型与接口", summary:"接口、模型与用途分配" },
    { id:"story", title:"聊天与剧情", summary:"RP 引擎、记忆与世界模拟" },
    { id:"daily", title:"日常与通知", summary:"签到、成就与角色通知" },
    { id:"data", title:"数据与备份", summary:"本机存储、备份与数据管理" },
    { id:"advanced", title:"高级与诊断", summary:"诊断、安全与高级选项" }
  ];
  var HEADING_GROUP = {
    "本机":"data", "外观":"appearance", "游玩":"daily", "AI 诊断":"advanced",
    "安全":"advanced", "RP 引擎":"story", "通知":"daily", "数据":"data"
  };

  function memory(){
    var out = {};
    try{
      var raw = JSON.parse(localStorage.getItem(KEY) || "null");
      if(raw && typeof raw === "object") GROUPS.forEach(function(g){ if(typeof raw[g.id] === "boolean") out[g.id] = raw[g.id]; });
    }catch(e){ /* 设置页不能因存储损坏而阻断 */ }
    return out;
  }

  function save(group){
    var out = memory();
    GROUPS.forEach(function(g){
      var el = document.querySelector('.settings-fold[data-fold="' + g.id + '"]');
      out[g.id] = !!(el && el.classList.contains("open"));
    });
    try{ localStorage.setItem(KEY, JSON.stringify(out)); }catch(e){ /* 无持久化权限时仍可折叠 */ }
  }

  function rememberedOpen(id){
    var mem = memory();
    return (id in mem) ? mem[id] === true : id === DEFAULT_OPEN;
  }

  function settingsFoldSetOpen(group, open, remember){
    if(!group) return;
    group.classList.toggle("open", !!open);
    var button = group.querySelector(".settings-fold-toggle");
    var panel = group.querySelector(".settings-fold-panel");
    if(button) button.setAttribute("aria-expanded", open ? "true" : "false");
    if(panel) panel.setAttribute("aria-hidden", open ? "false" : "true");
    if(remember !== false) save(group);
  }

  function specialModelNode(node){
    if(node.id === "qcfg_setcard" || node.id === "api_cfg_card" || node.id === "llm_v2_box" ||
       node.id === "llm_roles_box" || node.id === "llm_adv_box") return true;
    var h = node.querySelector && node.querySelector(":scope > h3");
    return !!(h && /多模型配置/.test(h.textContent || ""));
  }

  function makeGroup(spec, nodes){
    var group = document.createElement("section");
    group.className = "settings-fold";
    group.dataset.fold = spec.id;

    var heading = document.createElement("h2");
    heading.className = "settings-fold-heading";
    var button = document.createElement("button");
    button.type = "button";
    button.className = "settings-fold-toggle";
    button.setAttribute("aria-controls", "settings-fold-panel-" + spec.id);
    button.addEventListener("click", function(){
      settingsFoldSetOpen(group, !group.classList.contains("open"), true);
    });
    var title = document.createElement("span");
    title.className = "settings-fold-title";
    title.textContent = spec.title;
    var summary = document.createElement("span");
    summary.className = "settings-fold-summary";
    summary.textContent = spec.summary;
    var count = document.createElement("span");
    count.className = "settings-fold-count";
    count.textContent = String(nodes.filter(function(n){
      return n.classList && n.classList.contains("setcard") || specialModelNode(n);
    }).length);
    var arrow = document.createElement("span");
    arrow.className = "settings-fold-arrow";
    arrow.setAttribute("aria-hidden", "true");
    arrow.textContent = "⌄";
    button.append(title, summary, count, arrow);
    heading.appendChild(button);

    var panel = document.createElement("div");
    panel.className = "settings-fold-panel";
    panel.id = "settings-fold-panel-" + spec.id;
    panel.setAttribute("role", "region");
    panel.setAttribute("aria-labelledby", button.id || (button.id = "settings-fold-toggle-" + spec.id));
    var inner = document.createElement("div");
    inner.className = "settings-fold-panel-inner";
    nodes.forEach(function(node){ inner.appendChild(node); });
    panel.appendChild(inner);
    group.append(heading, panel);
    settingsFoldSetOpen(group, rememberedOpen(spec.id), false);
    return group;
  }

  function mount(){
    var root = document.getElementById("view");
    if(!root || root.querySelector(":scope > .searchwrap") && root.querySelector(":scope > .settings-fold")) return;
    var search = root.querySelector(":scope > .searchwrap");
    if(!search) return;
    var nodes = Array.prototype.slice.call(root.children).filter(function(node){ return node !== search; });
    var buckets = {};
    GROUPS.forEach(function(g){ buckets[g.id] = []; });
    var active = "model";
    nodes.forEach(function(node){
      if(node.classList && node.classList.contains("setsec")){
        active = HEADING_GROUP[(node.textContent || "").trim()] || active;
        return;
      }
      if(specialModelNode(node)) active = "model";
      if(buckets[active]) buckets[active].push(node);
    });
    nodes.forEach(function(node){ node.remove(); });
    GROUPS.forEach(function(spec){ root.appendChild(makeGroup(spec, buckets[spec.id])); });
  }

  function focusCard(focus){
    var target = focus === "api"
      ? (document.getElementById("api_cfg_card") || document.getElementById("llm_v2_box"))
      : document.getElementById(focus);
    if(!target) return null;
    var group = target.closest(".settings-fold");
    if(group){
      group.classList.add("settings-fold-focus-open");
      settingsFoldSetOpen(group, true, false);
      setTimeout(function(){ group.classList.remove("settings-fold-focus-open"); }, 0);
    }
    return target.closest(".setcard") || target;
  }

  function filterSettings(q){
    q = (q || "").trim();
    var groups = document.querySelectorAll("#view .settings-fold");
    if(!groups.length){
      document.querySelectorAll("#view .setcard").forEach(function(card){
        card.style.display = (!q || card.textContent.indexOf(q) >= 0) ? "" : "none";
      });
      return;
    }
    var firstHit = null;
    groups.forEach(function(group){
      var cards = group.querySelectorAll(":scope > .settings-fold-panel .setcard"), hit = false;
      cards.forEach(function(card){
        var matched = !q || card.textContent.indexOf(q) >= 0;
        card.style.display = matched ? "" : "none";
        card.classList.toggle("setting-hit", !!q && matched);
        if(matched && q){ hit = true; if(!firstHit) firstHit = card; }
      });
      group.hidden = !!q && !hit;
      if(q && hit) settingsFoldSetOpen(group, true, false);
      if(!q) settingsFoldSetOpen(group, rememberedOpen(group.dataset.fold), false);
    });
    if(firstHit) setTimeout(function(){
      try{ firstHit.scrollIntoView({block:"nearest"}); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
    }, 0);
  }

  window.settingsFoldMemory = memory;
  window.settingsFoldSetOpen = settingsFoldSetOpen;
  window.settingsFoldMount = mount;
  window.settingsFoldFocusCard = focusCard;
  window.settingsFoldFilter = filterSettings;
})();
