/* 浮生 · app 分段 33：设置页主题折叠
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
