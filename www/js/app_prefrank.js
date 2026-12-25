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
  return recent.map(rawEv => {
    const ev = rawEv || {};
    const d = new Date(ev.t);
    /* 存储被改坏/缺 t 时 Invalid Date 会渲染成 NaN/NaN NaN:NaN，降级为占位 */
    const when = isNaN(d.getTime()) ? "--/-- --:--"
      : `${d.getMonth() + 1}/${d.getDate()} ${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
    const tagList = Array.isArray(ev.tags) ? ev.tags : [];
    const tags = tagList.length ? tagList.map(tt => esc(tt)).join(" · ") : "（未提取到标签）";
    return `<div class="kvline"><b>${esc(ev.label || ev.type || "信号")}</b> <span class="dim">${when}</span><br>${tags}</div>`;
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

/* ===== 原 app_settings_fold.js（分段 32）并入：设置页主题折叠 + 按需懒渲染 =====
 * 首屏只构建展开组（默认仅外观与主题，且视口外卡片 rAF 分片补全），其余折叠组仅挂标题与计数；
 * 展开、搜索或深链定位时按索引同步补水，保证设置项、搜索、状态记忆与深链 100% 一致。 */
(function(){
  "use strict";
  var KEY = "nd_settings_fold_v1";
  var DEFAULT_OPEN = "appearance"; // 首次进入默认展开最常用组（2026-12-17 用户拍板）
  var GROUPS = [
    { id:"appearance", title:"外观与主题", summary:"主题、字号、字体与动效",
      keywords:"外观 命名主题 主题 夜间 日间 墨夜 松烟 绛霞 青冥 竹影 紫微 宣纸 月白 霓宵 锈尘 铁穹 素昼 自定义主题 字号 小 标准 大 特大 字体 霞鹜文楷 思源宋体 马善政毛笔 得意黑 文字阴影 关 柔 浓 对话样式 无框 毛玻璃 气泡 无标记 旁白 台词 动效 风格 速度 手势 左右滑动 底栏 全局壁纸 背景来源" },
    { id:"model", title:"模型与接口", summary:"接口、模型与用途分配",
      keywords:"连接 模型 大模型接口 OpenAI API 地址 Key 拉取模型列表 测试连接 能力标签 推理 视觉 长上下文 请求超时 小助手 生图模型 生图来源 Pollinations 自定义端点 TTS 音色 快速配置 语音识别 ASR 麦克风 用途分配 多模型配置 角色模型 高级模型 v2 影子 切换" },
    { id:"story", title:"聊天与剧情", summary:"RP 引擎、记忆与世界模拟",
      keywords:"关系难度 原著 柔和 修复 底线 RP 引擎 基础 我的人设 全局人设 Prompt 预设 酒馆预设 ST 预设 SillyTavern 正则管理 上下文窗口 tokens 预留回复长度 温度 Top P 思考强度 采样参数 剧情选项卡 换一批 选项数量 选项氛围 选项风格 成人向 OOC 自动纠正 自动朗读 打字机效果 变量更新块 折叠 记忆整理周期 三池预算 记忆窗口 三库记忆 版本链 APEX-MEM CG 定格 情绪 认知 场景自动配图 二遍对齐 记忆说明 置顶 世界模拟 时间 天气 地理 时序感知 导演系统 剧情节奏 配角调度 导演档 自由档 原著档 介入档位 节奏哨兵 导演风格 停滞强制升级" },
    { id:"daily", title:"日常与通知", summary:"签到、成就与角色通知",
      keywords:"游玩 每日签到 连续签到 累计 日历 成就 图鉴与回忆 通知 角色召回 本地通知 文案模板 角色主动消息 日常心跳 掷一次骰子 问候 同修复习" },
    { id:"data", title:"数据与备份", summary:"本机存储、备份与数据管理",
      keywords:"本机 本地存储用量 浏览器本地存储 大文件存储 保留策略 写入健康 清空聊天记录 释放本地空间 清空全部数据 备份 恢复 导出 导入 自动备份 口味偏好 偏好数据 数据 新手引导 清空任务" },
    { id:"advanced", title:"高级与诊断", summary:"诊断、安全与高级选项",
      keywords:"AI 诊断 诊断日志 自主诊断飞轮 自动记录 导航 触摸 调试 安全 应用锁 PIN 忘记 PIN 清除全部数据" }
  ];
  var HEADING_GROUP = {
    "本机":"data", "外观":"appearance", "游玩":"daily", "AI 诊断":"advanced",
    "安全":"advanced", "RP 引擎":"story", "通知":"daily", "数据":"data"
  };
  var ID_TO_GROUP = {
    themecardsbox:"appearance", fontscalebox:"appearance", fontcardsbox:"appearance",
    tshadowbox:"appearance", chatstylebox:"appearance", segdefaultbox:"appearance",
    motionbox:"appearance", r_navswipe:"appearance",
    api:"model", api_cfg_sec:"model", api_cfg_card:"model", qcfg_setcard:"model",
    llm_v2_box:"model", llm_roles_box:"model", llm_adv_box:"model", asr_cfg_card:"model",
    asr_test_btn:"model", btn_save_cfg:"model", btn_save_asr:"model", conn_result:"model",
    modeltags_row:"model", modeltag_new:"model",
    relation_difficulty:"story", relation_difficulty_card:"story",
    persona_sum:"story", r_preset:"story", r_stpreset:"story", r_ctx:"story", r_resp:"story",
    r_summ:"story", r_temp:"story", r_topp:"story", r_reasoning:"story", r_sampling_hint:"story",
    r_optcards:"story", r_optcount:"story", r_optmood:"story", r_optpack:"story", r_opteviladult:"story",
    r_ooc:"story", r_ttsauto:"story", r_ttsmode:"story", r_typewriter:"story", r_vb_hide:"story",
    r_vb_fold:"story", r_memcycle:"story", r_mempool:"story", r_memwin:"story", r_leanmem_on:"story",
    r_apex_on:"story", r_cgauto:"story", r_sceneauto:"story", r_sceneautomode:"story", r_sceneautoevery:"story",
    r_ppa_mode:"story", r_ppa_model:"story", btn_save_rp_base:"story", btn_save_rp_ws:"story", btn_save_rp_dir:"story",
    btn_save_notify:"daily", btn_save_hb:"daily", hb_log:"daily",
    fileline:"data", idbline:"data", idbcopied:"data",
    diag_log_toggle:"advanced", pinset:"advanced", pin_new1:"advanced", pin_new2:"advanced", pinchange:"advanced"
  };
  var PREFIX_TO_GROUP = [
    ["c_", "model"], ["a_", "model"], ["lm_", "model"], ["asr_", "model"], ["qcfg_", "model"],
    ["r_ws_", "story"], ["r_dir_", "story"], ["r_temporal", "story"], ["r_emo", "story"], ["r_epi", "story"],
    ["r_notify_", "daily"], ["r_hb_", "daily"],
    ["diag_", "advanced"], ["pin_", "advanced"]
  ];
  var __lazyGen = 0;

  function resolveGroupByFocus(focus){
    if(!focus) return null;
    var k = String(focus);
    if(ID_TO_GROUP[k]) return ID_TO_GROUP[k];
    for(var i = 0; i < PREFIX_TO_GROUP.length; i++){
      if(k.indexOf(PREFIX_TO_GROUP[i][0]) === 0) return PREFIX_TO_GROUP[i][1];
    }
    return null;
  }

  function groupSpecById(id){
    for(var i = 0; i < GROUPS.length; i++) if(GROUPS[i].id === id) return GROUPS[i];
    return null;
  }

  function matchesGroupIndex(id, ql){
    var spec = groupSpecById(id);
    if(!spec) return true;
    var hay = (spec.title + " " + spec.summary + " " + (spec.keywords || "")).toLowerCase();
    return hay.indexOf(ql) >= 0;
  }

  function memory(){
    var out = {};
    try{
      var raw = JSON.parse(localStorage.getItem(KEY) || "null");
      if(raw && typeof raw === "object") GROUPS.forEach(function(g){ if(typeof raw[g.id] === "boolean") out[g.id] = raw[g.id]; });
    }catch(e){ /* 设置页不能因存储损坏而阻断 */ }
    return out;
  }

  function save(group){
    /* 只落盘用户真实操作过的那一组；搜索命中/深链 focusCard 的临时展开
     * 不得被顺带写成用户记忆（其余组沿用已存值）。无参兜底保留全量旧语义。 */
    var out = memory();
    var targets = group ? [group] : GROUPS.map(function(g){
      return document.querySelector('.settings-fold[data-fold="' + g.id + '"]');
    });
    targets.forEach(function(el){
      if(!el || !el.dataset || !groupSpecById(el.dataset.fold)) return;
      out[el.dataset.fold] = !!el.classList.contains("open");
    });
    try{ localStorage.setItem(KEY, JSON.stringify(out)); }catch(e){ /* 无持久化权限时仍可折叠 */ }
  }

  function rememberedOpen(id){
    var mem = memory();
    return (id in mem) ? mem[id] === true : id === DEFAULT_OPEN;
  }

  function specialModelNode(node){
    if(node.id === "qcfg_setcard" || node.id === "api_cfg_card" || node.id === "llm_v2_box" ||
       node.id === "llm_roles_box" || node.id === "llm_adv_box") return true;
    var h = node.querySelector && node.querySelector(":scope > h3");
    return !!(h && /多模型配置/.test(h.textContent || ""));
  }

  function updateCountBadge(group){
    if(!group || !group.__tailMounted) return;
    var inner = group.querySelector(".settings-fold-panel-inner");
    var badge = group.querySelector(".settings-fold-count");
    if(!inner || !badge) return;
    var n = 0;
    var kids = inner.children || [];
    for(var i = 0; i < kids.length; i++){
      if((kids[i].classList && kids[i].classList.contains("setcard")) || specialModelNode(kids[i])) n++;
    }
    if(n > 0) badge.textContent = String(n);
  }

  function flushTail(group){
    if(!group || !group.__lazyBuilder || group.__tailMounted) return;
    var b = group.__lazyBuilder;
    var inner = group.querySelector(".settings-fold-panel-inner");
    group.__tailMounted = true;
    if(inner && typeof b.tailHTML === "function"){
      /* 坏 builder（数据源读 localStorage 可能炸）不得沿 rAF 链/兑底循环冒泡：
       * 一个坏组只能丢自己的尾部，不能炸停其余组的补水。 */
      try{
        var tail = b.tailHTML();
        if(tail) inner.insertAdjacentHTML("beforeend", tail);
      }catch(e){ console.warn("[fusheng] flushTail", group.dataset && group.dataset.fold, e && e.message || e); }
    }
    try{ if(typeof b.initTail === "function") b.initTail(); }catch(e){ console.warn("[fusheng]", e && e.message || e); }
    updateCountBadge(group);
  }

  function materializeGroup(group, opts){
    if(!group || !group.__lazyBuilder) return;
    opts = opts || {};
    if(group.__mounted){
      if(!opts.deferTail && !group.__tailMounted) flushTail(group);
      return;
    }
    var b = group.__lazyBuilder;
    var inner = group.querySelector(".settings-fold-panel-inner");
    if(!inner) return;
    group.__mounted = true;
    if(opts.deferTail && typeof b.headHTML === "function" && typeof b.tailHTML === "function"){
      try{ inner.innerHTML = b.headHTML() || ""; }
      catch(e){ console.warn("[fusheng] head", group.dataset && group.dataset.fold, e && e.message || e); }
      group.__tailMounted = false;
      try{ if(typeof b.initHead === "function") b.initHead(); }catch(e){ console.warn("[fusheng]", e && e.message || e); }
      var gen = group.__lazyGen;
      var runTail = function(){
        if(gen !== __lazyGen || !group.isConnected || group.__tailMounted) return;
        flushTail(group);
      };
      if(typeof requestAnimationFrame === "function"){
        requestAnimationFrame(function(){ requestAnimationFrame(runTail); });
      }else{
        setTimeout(runTail, 0);
      }
      return;
    }
    try{ inner.innerHTML = typeof b.html === "function" ? (b.html() || "") : ""; }
    catch(e){ console.warn("[fusheng] html", group.dataset && group.dataset.fold, e && e.message || e); }
    group.__tailMounted = true;
    try{ if(typeof b.init === "function") b.init(); }catch(e){ console.warn("[fusheng]", e && e.message || e); }
    updateCountBadge(group);
  }

  function settingsFoldSetOpen(group, open, remember){
    if(!group) return;
    if(open && group.__lazyBuilder) materializeGroup(group, { deferTail: false });
    group.classList.toggle("open", !!open);
    var button = group.querySelector(".settings-fold-toggle");
    var panel = group.querySelector(".settings-fold-panel");
    if(button) button.setAttribute("aria-expanded", open ? "true" : "false");
    if(panel) panel.setAttribute("aria-hidden", open ? "false" : "true");
    if(remember !== false) save(group);
  }

  function makeShell(spec, countNum){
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
    count.textContent = String(countNum || 0);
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
    panel.appendChild(inner);
    group.append(heading, panel);
    return { group: group, inner: inner };
  }

  function makeGroup(spec, nodes){
    var countNum = nodes.filter(function(n){
      return n.classList && n.classList.contains("setcard") || specialModelNode(n);
    }).length;
    var sh = makeShell(spec, countNum);
    nodes.forEach(function(node){ sh.inner.appendChild(node); });
    settingsFoldSetOpen(sh.group, rememberedOpen(spec.id), false);
    return sh.group;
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

  /* 懒渲染入口（真实浏览器 DOM 使用）：未展开组零 DOM、零初始化；首开展开组视口外卡片 rAF 分片；
   * 多组同时记住展开时，首组同步上屏，其余展开组按 rAF 逐组补水，压平首帧长任务。 */
  function renderLazy(root, builders, opts){
    opts = opts || {};
    var gen = ++__lazyGen;
    var keepOpen = null;
    if(opts.preserveOpen){
      var prev = root.querySelectorAll(":scope > .settings-fold.open");
      if(prev && prev.length){
        keepOpen = {};
        for(var k = 0; k < prev.length; k++) keepOpen[prev[k].dataset.fold] = true;
      }
    }
    var frag = document.createDocumentFragment();
    var sw = document.createElement("div");
    sw.className = "searchwrap";
    sw.innerHTML = '<input id="set_q" placeholder="搜索设置…" oninput="filterSettings(this.value)">';
    frag.appendChild(sw);

    var deferredOpen = [];
    var syncOpened = 0;
    GROUPS.forEach(function(spec){
      var b = builders[spec.id] || { count: 0, html: function(){ return ""; } };
      var sh = makeShell(spec, b.count);
      var group = sh.group;
      group.__lazyBuilder = b;
      group.__mounted = false;
      group.__tailMounted = false;
      group.__lazyGen = gen;

      var wantOpen = keepOpen ? !!keepOpen[spec.id] : rememberedOpen(spec.id);
      if(wantOpen){
        if(syncOpened === 0 || keepOpen){
          materializeGroup(group, { deferTail: !keepOpen && !opts.focus && typeof b.headHTML === "function" });
          group.classList.add("open");
          var btn = group.querySelector(".settings-fold-toggle");
          var pan = group.querySelector(".settings-fold-panel");
          if(btn) btn.setAttribute("aria-expanded", "true");
          if(pan) pan.setAttribute("aria-hidden", "false");
          syncOpened++;
        }else{
          group.classList.add("open");
          var btn2 = group.querySelector(".settings-fold-toggle");
          var pan2 = group.querySelector(".settings-fold-panel");
          if(btn2) btn2.setAttribute("aria-expanded", "true");
          if(pan2) pan2.setAttribute("aria-hidden", "false");
          deferredOpen.push(group);
        }
      }else{
        settingsFoldSetOpen(group, false, false);
      }
      frag.appendChild(group);
    });

    root.textContent = "";
    root.appendChild(frag);

    if(deferredOpen.length){
      var idx = 0;
      var stepOpen = function(){
        if(gen !== __lazyGen) return;
        while(idx < deferredOpen.length && deferredOpen[idx].__mounted) idx++;
        if(idx >= deferredOpen.length) return;
        var g = deferredOpen[idx++];
        if(g.isConnected && g.classList.contains("open")) materializeGroup(g, { deferTail: false });
        if(idx < deferredOpen.length && typeof requestAnimationFrame === "function") requestAnimationFrame(stepOpen);
      };
      if(typeof requestAnimationFrame === "function"){
        requestAnimationFrame(function(){ requestAnimationFrame(stepOpen); });
      }else{
        while(idx < deferredOpen.length) materializeGroup(deferredOpen[idx++], { deferTail: false });
      }
    }
  }

  function ensureGroup(id){
    var g = document.querySelector('#view .settings-fold[data-fold="' + id + '"]');
    if(g) materializeGroup(g, { deferTail: false });
    return g;
  }

  function findFocusTarget(focus){
    return focus === "api"
      ? (document.getElementById("api_cfg_card") || document.getElementById("llm_v2_box"))
      : document.getElementById(focus);
  }

  function focusCard(focus){
    var target = findFocusTarget(focus);
    if(!target){
      var gid = resolveGroupByFocus(focus);
      if(gid){
        ensureGroup(gid);
        target = findFocusTarget(focus);
      }
    }
    if(!target){
      var all = document.querySelectorAll("#view .settings-fold");
      for(var i = 0; i < all.length; i++){
        if(all[i].__lazyBuilder && (!all[i].__mounted || !all[i].__tailMounted)){
          materializeGroup(all[i], { deferTail: false });
          target = findFocusTarget(focus);
          if(target) break;
        }
      }
    }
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
    var ql = q.toLowerCase();
    var groups = document.querySelectorAll("#view .settings-fold");
    if(!groups.length){
      document.querySelectorAll("#view .setcard").forEach(function(card){
        var txt = card.textContent || "";
        card.style.display = (!q || txt.indexOf(q) >= 0 || txt.toLowerCase().indexOf(ql) >= 0) ? "" : "none";
      });
      return;
    }
    var firstHit = null;
    var skipped = [];
    function filterOneGroup(group){
      var cards = group.querySelectorAll(":scope > .settings-fold-panel .setcard"), hit = false;
      cards.forEach(function(card){
        var txt = card.textContent || "";
        var matched = !q || txt.indexOf(q) >= 0 || txt.toLowerCase().indexOf(ql) >= 0;
        card.style.display = matched ? "" : "none";
        card.classList.toggle("setting-hit", !!q && matched);
        if(matched && q){ hit = true; if(!firstHit) firstHit = card; }
      });
      group.hidden = !!q && !hit;
      if(q && hit) settingsFoldSetOpen(group, true, false);
      if(!q) settingsFoldSetOpen(group, rememberedOpen(group.dataset.fold), false);
    }
    groups.forEach(function(group){
      if(!q){
        if(group.__mounted){
          group.querySelectorAll(":scope > .settings-fold-panel .setcard").forEach(function(card){
            card.style.display = "";
            card.classList.remove("setting-hit");
          });
        }
        group.hidden = false;
        settingsFoldSetOpen(group, rememberedOpen(group.dataset.fold), false);
        return;
      }
      if(group.__lazyBuilder && (!group.__mounted || !group.__tailMounted)){
        if(group.__mounted || matchesGroupIndex(group.dataset.fold, ql)){
          materializeGroup(group, { deferTail: false });
          filterOneGroup(group);
        }else{
          group.hidden = true;
          settingsFoldSetOpen(group, false, false);
          skipped.push(group);
        }
        return;
      }
      filterOneGroup(group);
    });
    /* 兜底：若用户搜的是动态自定义值（如自定义模型名/主题名）未落静态索引，补水剩余组再查一次 */
    if(q && !firstHit && skipped.length){
      skipped.forEach(function(group){
        materializeGroup(group, { deferTail: false });
        filterOneGroup(group);
      });
    }
    if(firstHit) setTimeout(function(){
      try{ firstHit.scrollIntoView({block:"nearest"}); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
    }, 0);
  }

  window.settingsFoldMemory = memory;
  window.settingsFoldSetOpen = settingsFoldSetOpen;
  window.settingsFoldMount = mount;
  window.settingsFoldRenderLazy = renderLazy;
  window.settingsFoldEnsureGroup = ensureGroup;
  window.settingsFoldFocusCard = focusCard;
  window.settingsFoldFilter = filterSettings;
  window.settingsFoldIndex = {
    groups: GROUPS,
    resolveGroupByFocus: resolveGroupByFocus,
    matchesGroupIndex: matchesGroupIndex
  };
})();
